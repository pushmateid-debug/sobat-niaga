import { ref, update } from 'firebase/database';

// Field per-user yang dihapus (di-null-kan) saat reset total.
// Akun, profil, dan data toko (sellerInfo selain saldonya) TIDAK disentuh.
const USER_NULL_FIELDS = [
  'cart',
  'likedProducts',
  'savedProducts',
  'niagaGoPayouts',
  'settledOrders',
  'settledDeliveryOrders',
  'foodDeliveryPayouts'
];

/**
 * Bangun daftar update RTDB untuk reset total data semua pengguna.
 *
 * Yang di-reset:
 * - Saldo (users/{uid}/balance, sellerInfo/balance) dan poin event menjadi 0
 * - Keranjang, produk disukai/tersimpan, payout TrengdiGo, riwayat settlement
 * - Earnings driver, ulasan driver, status lokasi driver kembali standby
 * - Semua pengajuan penarikan (withdrawals & withdrawal_requests)
 *
 * Yang TIDAK disentuh sama sekali:
 * - Akun & profil pengguna
 * - Data toko penjual (sellerInfo selain saldo/poinnya)
 * - Produk penjual beserta gambar/galeri-nya. Satu-satunya sentuhan ke node
 *   products adalah menolkan counter `soldOrders` JIKA field itu sudah ada.
 *   Tidak ada path `products/{id}` yang di-null-kan dalam kondisi apa pun.
 */
export const buildTotalUserResetUpdates = ({
  users = {},
  products = {},
  withdrawals = {},
  withdrawalRequests = {},
  driverEarnings = {},
  driverReviews = {},
  driversLocations = {}
} = {}) => {
  const updates = {};
  const counts = {
    usersReset: 0,
    balancesReset: 0,
    cartsCleared: 0,
    productsPreserved: 0,
    productCountersReset: 0,
    withdrawalsDeleted: 0,
    driverEarningsDeleted: 0,
    driverReviewsDeleted: 0,
    driversStandby: 0
  };

  Object.entries(users || {}).forEach(([uid, user]) => {
    if (!uid || !user || typeof user !== 'object') return;
    counts.usersReset += 1;

    if ('balance' in user) {
      updates[`users/${uid}/balance`] = 0;
      counts.balancesReset += 1;
    }

    const sellerInfo =
      user.sellerInfo && typeof user.sellerInfo === 'object' ? user.sellerInfo : null;
    if (sellerInfo && 'balance' in sellerInfo) {
      updates[`users/${uid}/sellerInfo/balance`] = 0;
    }
    if (sellerInfo && 'points_event' in sellerInfo) {
      updates[`users/${uid}/sellerInfo/points_event`] = 0;
    }

    USER_NULL_FIELDS.forEach((field) => {
      if (field in user) {
        updates[`users/${uid}/${field}`] = null;
        if (field === 'cart') counts.cartsCleared += 1;
      }
    });
  });

  // Produk penjual dipertahankan utuh (termasuk gambar). Hanya counter
  // terjual yang sudah ada di data produk yang di-nol-kan.
  Object.entries(products || {}).forEach(([productId, product]) => {
    if (!productId) return;
    counts.productsPreserved += 1;
    if (product && typeof product === 'object' && 'soldOrders' in product) {
      updates[`products/${productId}/soldOrders`] = 0;
      counts.productCountersReset += 1;
    }
  });

  Object.keys(withdrawals || {}).forEach((withdrawalId) => {
    if (!withdrawalId) return;
    updates[`withdrawals/${withdrawalId}`] = null;
    counts.withdrawalsDeleted += 1;
  });

  Object.keys(withdrawalRequests || {}).forEach((requestId) => {
    if (!requestId) return;
    updates[`withdrawal_requests/${requestId}`] = null;
    counts.withdrawalsDeleted += 1;
  });

  Object.keys(driverEarnings || {}).forEach((uid) => {
    if (!uid) return;
    updates[`driver_earnings/${uid}`] = null;
    counts.driverEarningsDeleted += 1;
  });

  Object.keys(driverReviews || {}).forEach((uid) => {
    if (!uid) return;
    updates[`driver_reviews/${uid}`] = null;
    counts.driverReviewsDeleted += 1;
  });

  Object.entries(driversLocations || {}).forEach(([uid, loc]) => {
    if (!uid || !loc || typeof loc !== 'object') return;
    updates[`drivers_locations/${uid}/status`] = 'standby';
    counts.driversStandby += 1;
  });

  return { updates, counts };
};

/**
 * Terapkan update reset total ke Realtime Database dalam beberapa chunk
 * multi-path update agar payload per request tetap aman.
 */
export const applyTotalUserReset = async ({ realDb, updates }) => {
  const entries = Object.entries(updates || {});
  const CHUNK_SIZE = 400;

  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = {};
    entries.slice(i, i + CHUNK_SIZE).forEach(([path, value]) => {
      chunk[path] = value;
    });
    await update(ref(realDb), chunk);
  }

  return { appliedPaths: entries.length };
};
