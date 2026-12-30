const { getDatabase } = require('firebase-admin/database');
const { getFirestore } = require('firebase-admin/firestore');
const { AppError: HttpsError } = require('./firebase');
const { validRating, withRating, hasRecentBuyerReview } = require('./productReviewLogic');
const { writeReviewNotice } = require('./reviewNotices');
const productFingerprint = product => JSON.stringify(['description', 'stock', 'image', 'mediaUrl', 'images', 'gallery', 'variants', 'variations'].map(field => product[field] ?? null));
async function notifyReview(id, review) {
  try {
    if (review.revision === 1 && !review.editedAt && !review.repliedAt && review.rating <= 3) {
      await writeReviewNotice('low', id, review);
    }
  } catch (error) {
    console.error('Review notice failed:', error?.message || error);
  }
}
async function notifyStats(stats) {
  try {
    const crossed = threshold => stats.count >= 10 && stats.rawAverage < threshold &&
      (stats.previousCount < 10 || stats.previousRawAverage >= threshold);
    const data = { productId: stats.productId, rawAverageScore: stats.rawAverage, reviewCount: stats.count };
    const unique = stats.productId + '_' + stats.version;
    if (crossed(4)) await writeReviewNotice('below4', unique, data);
    if (crossed(3)) {
      const product = (await getDatabase().ref('products/' + stats.productId).get()).val();
      if (product?.reviewSuspended) await writeReviewNotice('suspended', unique, data);
    }
  } catch (error) {
    console.error('Stats notice failed:', error?.message || error);
  }
}
const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const db = () => getDatabase();
const store = () => getFirestore();
const key = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const timestamp = value => typeof value === 'number' ? value : new Date(value || '').getTime();
const fail = message => { throw new HttpsError('failed-precondition', message); };
const requireUser = request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Silakan login terlebih dahulu.');
  return request.auth.uid;
};
const idValue = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[.#$\[\]/]/.test(value);

async function legacyStats(productId) {
  const snap = await db().ref('reviews').orderByChild('productId').equalTo(productId).get();
  const rows = Object.values(snap.val() || {});
  const ratings = rows.map(r => Number(r.rating)).filter(validRating);
  return { count: ratings.length, sum: ratings.reduce((a, b) => a + b, 0), version: 0, rows };
}

function readInput(input) {
  if (!input || !validRating(input.rating)) throw new HttpsError('invalid-argument', 'Rating harus 1–5.');
  const comment = String(input.comment || '').trim();
  const evidenceUrl = String(input.evidenceUrl || '').trim();
  const evidenceType = String(input.evidenceType || '');
  if (comment.length > 4000 || evidenceUrl.length > 2048 ||
      (evidenceUrl && !['image', 'video'].includes(evidenceType))) {
    throw new HttpsError('invalid-argument', 'Isi atau lampiran ulasan tidak valid.');
  }
  if (input.rating <= 3 && (comment.length < 20 || !evidenceUrl)) {
    fail('Rating 1–3 memerlukan bukti dan komentar minimal 20 karakter.');
  }
  return { rating: input.rating, comment, evidenceUrl, evidenceType };
}

async function publishReview(reviewId, review) {
  const target = db().ref('reviews/' + reviewId);
  await target.transaction(current => {
    if (current && (current.revision || 0) >= review.revision) return;
    return { ...review, imageUrl: review.evidenceType === 'image' ? review.evidenceUrl : '',
      videoUrl: review.evidenceType === 'video' ? review.evidenceUrl : '' };
  });
}

async function publishStats(stats) {
  const projection = await db().ref('products/' + stats.productId).transaction(product => {
    if (!product || (product.reviewStatsVersion || 0) >= stats.version) return;
    const next = { ...product, rating: stats.rawAverage, reviewCount: stats.count,
      reviewRawAverage: stats.rawAverage, reviewStatsVersion: stats.version,
      reviewRecommendationEligible: stats.recommendationEligible, reviewSearchWeight: stats.searchWeight };
    if (stats.shouldSuspend && !product.reviewSuspended &&
        (!product.moderationStatus || product.moderationStatus === 'approved')) {
      next.reviewSuspended = true;
      next.reviewPreviousModerationStatus = product.moderationStatus || 'approved';
      next.reviewSuspensionFingerprint = productFingerprint(product);
      next.moderationStatus = 'suspended';
    }
    return next;
  });
  const sellerId = projection.snapshot.val()?.sellerId;
  if (!sellerId || !idValue(sellerId)) return;
  const dbStore = store();
  const sellerRef = dbStore.collection('seller_review_stats').doc(sellerId);
  const contributionRef = sellerRef.collection('products').doc(stats.productId);
  const sellerStats = await dbStore.runTransaction(async tx => {
    const [seller, contribution] = await tx.getAll(sellerRef, contributionRef);
    const old = contribution.exists ? contribution.data() : { count: 0, sum: 0, version: 0 };
    const total = seller.exists ? seller.data() : { count: 0, sum: 0, version: 0 };
    if (old.version >= stats.version) return total;
    const count = total.count + stats.count - old.count;
    const sum = total.sum + stats.sum - old.sum;
    const next = { count, sum, rawAverage: count ? sum / count : 0, version: total.version + 1 };
    tx.set(contributionRef, { count: stats.count, sum: stats.sum, version: stats.version });
    tx.set(sellerRef, next);
    return next;
  });
  await db().ref('users/' + sellerId).transaction(user => {
    if (!user || (user.sellerReviewStatsVersion || 0) >= sellerStats.version) return;
    return { ...user, sellerReviewStatsVersion: sellerStats.version, storeRating: sellerStats.rawAverage,
      sellerInfo: { ...(user.sellerInfo || {}), rating: sellerStats.rawAverage, reviewCount: sellerStats.count } };
  });
}

const submitProductReviews = async request => {
  const uid = requireUser(request);
  const orderId = request.data?.orderId;
  if (!idValue(orderId)) throw new HttpsError('invalid-argument', 'Pesanan tidak valid.');
  const order = (await db().ref('orders/' + orderId).get()).val();
  if (!order || order.buyerId !== uid) throw new HttpsError('permission-denied', 'Pesanan bukan milik Anda.');
  const completedAt = timestamp(order.completedAt);
  const now = Date.now();
  if (order.status !== 'completed' || order.settlementStatus !== 'completed' ||
      !Number.isFinite(completedAt) || completedAt <= 0 || completedAt > now || now - completedAt > WINDOW_MS) {
    fail('Ulasan tersedia sampai 14 hari setelah pesanan selesai.');
  }
  const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
  const inputs = request.data?.reviews;
  if (!items.length || !Array.isArray(inputs) || inputs.length !== items.length) {
    throw new HttpsError('invalid-argument', 'Isi ulasan untuk setiap item.');
  }
  const entries = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const productId = String(item.productId || item.id || '');
    if (!idValue(productId)) fail('ID produk pada pesanan belum tersedia.');
    const product = (await db().ref('products/' + productId).get()).val();
    if (!product) fail('Produk pada pesanan tidak ditemukan.');
    entries.push({ id: key([orderId, index]), productId, sellerId: product.sellerId || item.sellerId || '',
      productName: item.name || product.name || '', ...readInput(inputs[index]) });
  }
  const courierRating = request.data?.courierRating;
  if (!validRating(courierRating)) throw new HttpsError('invalid-argument', 'Rating kurir harus 1–5.');
  const productIds = [...new Set(entries.map(e => e.productId))];
  const seeds = new Map(await Promise.all(productIds.map(async id => [id, await legacyStats(id)])));
  for (const id of productIds) {
    if (hasRecentBuyerReview(seeds.get(id)?.rows, uid, orderId, now, COOLDOWN_MS)) {
      fail('Anda hanya dapat mengirim maksimal 1 ulasan per produk dalam rentang 30 hari.');
    }
  }
  const dbStore = store();
  const manifest = dbStore.collection('order_review_submissions').doc(key(orderId));
  const statRefs = productIds.map(id => dbStore.collection('product_review_stats').doc(id));
  const reviewRefs = entries.map(e => dbStore.collection('product_reviews').doc(e.id));
  const result = await dbStore.runTransaction(async tx => {
    const snapshots = await tx.getAll(manifest, ...statRefs);
    if (snapshots[0].exists) {
      const prior = snapshots[0].data();
      if (prior.buyerId !== uid) fail('Pesanan sudah diulas.');
      const existing = await tx.getAll(...prior.reviewIds.map(id => dbStore.collection('product_reviews').doc(id)));
      return { stats: [], reviews: existing.map(s => s.data()), existingIds: prior.reviewIds, courierRating: prior.courierRating };
    }
    if (order.isReviewed) fail('Pesanan sudah diulas.');
    const stats = productIds.map((id, i) => {
      const seed = seeds.get(id);
      const prior = snapshots[i + 1].exists ? snapshots[i + 1].data() : { count: seed.count, sum: seed.sum, version: seed.version };
      const group = entries.filter(e => e.productId === id);
      return { productId: id, ...withRating(prior, group.reduce((n, e) => n + e.rating, 0), group.length) };
    });
    const reviews = entries.map(e => ({ ...e, orderId, buyerId: uid,
      buyerName: request.auth.token.name || 'Pembeli', createdAt: new Date(now).toISOString(),
      editCount: 0, revision: 1 }));
    stats.forEach((s, i) => tx.set(statRefs[i], s));
    reviews.forEach((r, i) => tx.set(reviewRefs[i], r));
    tx.set(manifest, { orderId, buyerId: uid, reviewIds: entries.map(e => e.id), createdAt: now, courierRating });
    return { stats, reviews, courierRating };
  });
  await Promise.all([
    ...result.reviews.map((r, i) => publishReview(result.existingIds?.[i] || entries[i].id, r)),
    ...result.stats.map(publishStats),
    db().ref('orders/' + orderId + '/isReviewed').set(true),
    db().ref('courierRatings/' + orderId).set({ orderId, rating: result.courierRating, createdAt: result.reviews[0].createdAt })
  ]);
  if (result.reviews.some(review => review.evidenceType === 'video' && review.evidenceUrl)) {
    await db().ref('users/' + uid).transaction(user => {
      if (!user || user.reviewVideoBonusOrders?.[orderId]) return;
      return { ...user, points: (Number(user.points) || 0) + 5,
        reviewVideoBonusOrders: { ...(user.reviewVideoBonusOrders || {}), [orderId]: true } };
    });
  }
  await Promise.allSettled([
    ...result.stats.map(notifyStats),
    ...result.reviews.map((review, i) => notifyReview(result.existingIds?.[i] || entries[i].id, review))
  ]);
  return { reviewIds: result.existingIds || entries.map(e => e.id) };
};

const updateProductReview = async request => {
  const uid = requireUser(request);
  const reviewId = request.data?.reviewId;
  if (!idValue(reviewId)) throw new HttpsError('invalid-argument', 'Ulasan tidak valid.');
  const mode = request.data?.mode;
  if (!['edit', 'reply'].includes(mode)) throw new HttpsError('invalid-argument', 'Tindakan tidak valid.');
  const input = mode === 'edit' ? readInput(request.data?.review) : null;
  const reply = String(request.data?.reply || '').trim();
  if (mode === 'reply' && (!reply || reply.length > 4000)) {
    throw new HttpsError('invalid-argument', 'Balasan harus 1–4.000 karakter.');
  }
  const dbStore = store();
  const reviewRef = dbStore.collection('product_reviews').doc(reviewId);
  const legacy = (await db().ref('reviews/' + reviewId).get()).val();
  let legacyReview = null;
  let seed = null;
  if (legacy && idValue(String(legacy.productId || ''))) {
    const productId = String(legacy.productId);
    const product = (await db().ref('products/' + productId).get()).val();
    legacyReview = { ...legacy, productId, sellerId: legacy.sellerId || product?.sellerId || '',
      evidenceUrl: legacy.evidenceUrl || legacy.imageUrl || legacy.videoUrl || '',
      evidenceType: legacy.evidenceType || (legacy.videoUrl ? 'video' : 'image'),
      editCount: Number(legacy.editCount) || 0, revision: Number(legacy.revision) || 0 };
    const rawSeed = await legacyStats(productId);
    seed = { count: rawSeed.count, sum: rawSeed.sum, version: rawSeed.version };
  }
  const result = await dbStore.runTransaction(async tx => {
    const snapshot = await tx.get(reviewRef);
    const prior = snapshot.exists ? snapshot.data() : legacyReview;
    if (!prior) fail('Ulasan tidak ditemukan.');
    const statRef = dbStore.collection('product_review_stats').doc(prior.productId);
    const statSnap = await tx.get(statRef);
    if (!statSnap.exists && !seed) fail('Ringkasan produk belum tersedia.');
    const priorStats = statSnap.exists ? statSnap.data() : seed;
    let review, stats;
    if (mode === 'edit') {
      if (prior.buyerId !== uid) throw new HttpsError('permission-denied', 'Ulasan bukan milik Anda.');
      if (prior.editCount >= 1) fail('Ulasan sudah pernah diedit.');
      review = { ...prior, ...input, editCount: 1, revision: prior.revision + 1, editedAt: new Date().toISOString() };
      stats = withRating({ ...priorStats, productId: prior.productId }, input.rating - Number(prior.rating), 0);
      tx.set(statRef, stats);
    } else {
      if (prior.sellerId !== uid) throw new HttpsError('permission-denied', 'Ulasan bukan untuk toko Anda.');
      if (prior.reply) fail('Penjual sudah membalas ulasan ini.');
      review = { ...prior, reply, repliedAt: new Date().toISOString(), revision: prior.revision + 1 };
      if (!statSnap.exists) tx.set(statRef, { ...priorStats, productId: prior.productId,
        rawAverage: priorStats.count ? priorStats.sum / priorStats.count : 0 });
    }
    tx.set(reviewRef, review);
    return { review, stats };
  });
  await publishReview(reviewId, result.review);
  if (result.stats) { await publishStats(result.stats); await Promise.allSettled([notifyStats(result.stats)]); }
  return { ok: true }
};

const requestReviewReactivation = async request => {
  const uid = requireUser(request);
  const id = request.data?.productId;
  if (!idValue(id)) throw new HttpsError('invalid-argument', 'Produk tidak valid.');
  const ref = db().ref('products/' + id);
  const result = await ref.transaction(product => {
    if (!product || product.sellerId !== uid || !product.reviewSuspended ||
        !product.reviewSuspensionFingerprint || product.reviewSuspensionFingerprint === productFingerprint(product)) return;
    return { ...product, reviewSuspended: false, reviewSuspensionFingerprint: null,
      moderationStatus: 'pending', moderationSubmittedAt: new Date().toISOString() };
  });
  return { submitted: result.committed };
};
module.exports = { submitProductReviews, updateProductReview, requestReviewReactivation };
