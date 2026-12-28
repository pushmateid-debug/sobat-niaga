const { getDatabase } = require('firebase-admin/database');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { getMessaging } = require('firebase-admin/messaging');
const noticeKey = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const scoreText = score => Number(score).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 6 });

function buildNotice(kind, { sellerName, productName, rawAverageScore, reviewCount, buyerName, rating }) {
  const score = scoreText(rawAverageScore || 0);
  const intro = 'Halo ' + sellerName + ',\n\n';
  if (kind === 'below4') return {
    title: '⚠️ Perhatian: Skor Rating Produk Anda Turun di Bawah 4,0',
    message: intro + 'Rating rata-rata untuk produk ' + productName + ' saat ini turun menjadi ' + score +
      ' / 5,0 berdasarkan ' + reviewCount + ' ulasan.\n\nSesuai standar kualitas Trengdi, produk dengan skor di bawah 4,0 mengalami penyesuaian berikut:\n' +
      '• Label rekomendasi produk dicabut sementara.\n• Peringkat tampilan produk diturunkan pada hasil pencarian pembeli.\n\n' +
      'Langkah perbaikan yang disarankan:\n1. Periksa ulasan terbaru untuk mengetahui keluhan utama, seperti kesesuaian foto, ukuran, atau kemasan.\n' +
      '2. Gunakan fitur Balas Ulasan untuk memberikan solusi secara sopan dan profesional.\n' +
      '3. Tingkatkan kualitas produk dan pengemasan agar skor kembali naik di atas 4,0.',
    actionLabel: 'Cek Ulasan Produk', targetTab: 'reviews'
  };
  if (kind === 'suspended') return {
    title: '🚫 Produk Ditangguhkan Sementara: Rating di Bawah 3,0',
    message: intro + 'Produk ' + productName + ' telah ditangguhkan sementara (Suspended) dan tidak tampil di halaman pencarian pembeli karena skor rata-rata ulasan turun menjadi ' +
      score + ' / 5,0 dari ' + reviewCount + ' ulasan.\n\nLangkah ini dilakukan untuk menjaga kepercayaan pembeli dan mencegah komplain berulang pada toko Anda.\n\n' +
      'Cara mengaktifkan kembali produk:\n1. Buka menu Produk Saya di dashboard penjual.\n' +
      '2. Evaluasi keluhan pembeli dan perbarui foto, deskripsi, atau variasi produk agar sesuai dengan barang asli yang dikirim.\n' +
      '3. Simpan perubahan untuk mengajukan peninjauan ulang aktivasi produk.\n\n' +
      'Jika produk kembali mendapatkan ulasan buruk setelah diaktifkan ulang, akun toko dapat dikenai pembatasan lebih lanjut.',
    actionLabel: 'Perbaiki Produk Sekarang', targetTab: 'product_list'
  };
  return {
    title: '💬 Ulasan Baru (Bintang ' + rating + ') pada Produk Anda',
    message: intro + 'Pembeli ' + buyerName + ' baru saja memberikan rating ' + rating +
      ' bintang beserta bukti foto/video untuk produk ' + productName + '.\n\n' +
      'Segera tanggapi ulasan ini untuk menjaga reputasi toko Anda. Jika kendala berhasil diselesaikan, pembeli memiliki kesempatan 1 kali untuk memperbarui rating yang telah diberikan.',
    actionLabel: 'Balas Ulasan Pembeli', targetTab: 'reviews'
  };
}


async function deliverNotice(id) {
  const ref = getFirestore().collection('seller_review_notice_outbox').doc(id);
  const claim = await getFirestore().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data();
    if (data.emailStatus === 'sent' && data.pushStatus !== 'pending') return null;
    if (data.leaseUntil && data.leaseUntil > Date.now()) return null;
    tx.update(ref, { leaseUntil: Date.now() + 60000 });
    return data;
  });
  if (!claim) return;
  const updates = {};
  try {
    const seller = (await getDatabase().ref('users/' + claim.recipientId).get()).val() || {};
    const link = new URL(process.env.APP_PUBLIC_URL || 'https://trengdi.vercel.app');
    link.searchParams.set('sellerReviewTab', claim.targetTab);
    link.searchParams.set('productId', claim.productId);
    if (claim.reviewId) link.searchParams.set('reviewId', claim.reviewId);
    if (claim.emailStatus !== 'sent' && process.env.BREVO_API_KEY) {
      const email = seller.email || (await getAuth().getUser(claim.recipientId)).email;
      if (email) {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', signal: AbortSignal.timeout(15000),
          headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json' },
          body: JSON.stringify({
            sender: { email: process.env.BREVO_SENDER_EMAIL || 'Pushmate.id@gmail.com', name: 'Trengdi' },
            to: [{ email }], subject: claim.title,
            textContent: claim.message + '\n\n' + claim.actionLabel + ': ' + link.toString()
          })
        });
        if (!response.ok) throw new Error('Brevo delivery failed (' + response.status + ')');
        updates.emailStatus = 'sent';
      } else updates.emailStatus = 'no-address';
    }
    if (claim.pushStatus !== 'sent') {
      if (seller.fcmToken) {
        try {
          await getMessaging().send({ token: seller.fcmToken,
            notification: { title: claim.title, body: claim.message },
            data: { targetView: 'dashboard-seller', productId: claim.productId, targetTab: claim.targetTab },
            webpush: { fcmOptions: { link: link.toString() } } });
          updates.pushStatus = 'sent';
        } catch (error) {
          if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(error.code)) {
            updates.pushStatus = 'unavailable';
          } else throw error;
        }
      } else updates.pushStatus = 'unavailable';
    }
  } catch (error) {
    updates.lastError = String(error.message || 'Delivery failed').slice(0, 200);
  } finally {
    const emailStatus = updates.emailStatus || claim.emailStatus;
    const pushStatus = updates.pushStatus || claim.pushStatus;
    await ref.update({ ...updates, leaseUntil: 0,
      deliveryPending: emailStatus === 'pending' || pushStatus === 'pending' });
  }
}
async function writeReviewNotice(kind, unique, data) {
  const db = getDatabase();
  const product = (await db.ref('products/' + data.productId).get()).val();
  const sellerId = product?.sellerId || data.sellerId;
  if (!sellerId) return;
  const seller = (await db.ref('users/' + sellerId).get()).val() || {};
  const notice = buildNotice(kind, { ...data,
    sellerName: seller.sellerInfo?.storeName || seller.storeName || seller.displayName || 'Penjual',
    productName: product?.name || data.productName || 'Produk' });
  const id = noticeKey([kind, unique]);
  const payload = { ...notice, recipientId: sellerId, productId: data.productId,
    ...(kind === 'low' ? { reviewId: unique } : {}),
    type: 'product-review', targetView: 'dashboard-seller', status: 'unread', createdAt: Date.now() };
  await db.ref('notifications/review_' + id).transaction(current => current ? undefined : payload);
  const outbox = getFirestore().collection('seller_review_notice_outbox').doc(id);
  await getFirestore().runTransaction(async tx => {
    if (!(await tx.get(outbox)).exists) tx.set(outbox, { ...payload, emailStatus: 'pending', pushStatus: 'pending', deliveryPending: true });
  });
  await deliverNotice(id);
}
async function retryReviewNotices() {
  const pending = await getFirestore().collection('seller_review_notice_outbox').where('deliveryPending', '==', true).limit(5).get();
  await Promise.allSettled(pending.docs.map(doc => deliverNotice(doc.id)));
}
module.exports = { writeReviewNotice, retryReviewNotices, buildNotice };
