import { deleteDoc, doc, writeBatch } from 'firebase/firestore';
import { ref, update } from 'firebase/database';

export const ORDER_RESET_STAGES = {
  UNPROCESSED: 'unprocessed',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed'
};

export const ORDER_STAGE_META = {
  [ORDER_RESET_STAGES.UNPROCESSED]: {
    id: ORDER_RESET_STAGES.UNPROCESSED,
    title: 'Belum Diproses',
    subtitle: 'Menunggu driver / pembayaran / verifikasi awal',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  [ORDER_RESET_STAGES.IN_PROGRESS]: {
    id: ORDER_RESET_STAGES.IN_PROGRESS,
    title: 'Diproses / Berjalan',
    subtitle: 'Sudah diambil driver, diverifikasi, atau sedang diantar',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200'
  },
  [ORDER_RESET_STAGES.COMPLETED]: {
    id: ORDER_RESET_STAGES.COMPLETED,
    title: 'Sudah Diterima / Selesai',
    subtitle: 'Pesanan selesai, dibatalkan, ditolak, atau kedaluwarsa',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  }
};

const NIAGAGO_UNPROCESSED = new Set(['pending', 'accepting']);
const NIAGAGO_IN_PROGRESS = new Set(['accepted', 'paid', 'verified', 'ongoing']);
const NIAGAGO_COMPLETED = new Set(['completed', 'cancelled', 'payment_rejected', 'expired']);

const MARKETPLACE_UNPROCESSED = new Set(['waiting_payment', 'waiting_verification', 'pending']);
const MARKETPLACE_IN_PROGRESS = new Set([
  'processed',
  'being_prepared',
  'ready_for_pickup',
  'delivering',
  'completing',
  'ongoing'
]);
const MARKETPLACE_COMPLETED = new Set(['completed', 'cancelled', 'payment_rejected', 'expired']);

export const classifyOrderStage = (order, source = 'niagago') => {
  if (source === 'food_pool') {
    return ORDER_RESET_STAGES.UNPROCESSED;
  }

  const status = String(order?.status || '').toLowerCase().trim();

  if (source === 'niagago') {
    if (NIAGAGO_UNPROCESSED.has(status)) return ORDER_RESET_STAGES.UNPROCESSED;
    if (NIAGAGO_IN_PROGRESS.has(status)) return ORDER_RESET_STAGES.IN_PROGRESS;
    if (NIAGAGO_COMPLETED.has(status)) return ORDER_RESET_STAGES.COMPLETED;
    return order?.driverId ? ORDER_RESET_STAGES.IN_PROGRESS : ORDER_RESET_STAGES.UNPROCESSED;
  }

  if (MARKETPLACE_UNPROCESSED.has(status)) return ORDER_RESET_STAGES.UNPROCESSED;
  if (MARKETPLACE_IN_PROGRESS.has(status)) return ORDER_RESET_STAGES.IN_PROGRESS;
  if (MARKETPLACE_COMPLETED.has(status)) return ORDER_RESET_STAGES.COMPLETED;
  return order?.driverId ? ORDER_RESET_STAGES.IN_PROGRESS : ORDER_RESET_STAGES.UNPROCESSED;
};

export const normalizeAdminOrderRecord = (raw, source) => {
  const stage = classifyOrderStage(raw, source);
  const createdMs = raw?.createdAt?.toMillis
    ? raw.createdAt.toMillis()
    : typeof raw?.createdAt === 'number'
      ? raw.createdAt
      : Number.isFinite(new Date(raw?.createdAt).getTime())
        ? new Date(raw.createdAt).getTime()
        : 0;

  const title =
    source === 'niagago'
      ? `${raw?.pickup || 'Titik Jemput'} -> ${raw?.destination || 'Tujuan'}`
      : source === 'food_pool'
        ? `${raw?.storeName || 'Resto'} -> ${raw?.buyerLocation || 'Pembeli'}`
        : raw?.items
          ? (Array.isArray(raw.items) ? raw.items[0]?.name : Object.values(raw.items)[0]?.name) || 'Pesanan Marketplace'
          : 'Pesanan Marketplace';

  const customerName =
    raw?.userName ||
    raw?.buyerName ||
    raw?.customerName ||
    (raw?.userId || raw?.buyerId ? 'User (Tanpa Nama)' : 'User Tidak Ada');

  const driverName = raw?.driverName || (raw?.driverId ? 'Driver Terkait' : '-');
  const amount = Number(raw?.agreedPrice ?? raw?.price ?? raw?.totalPrice ?? raw?.deliveryFee ?? 0) || 0;

  return {
    id: raw.id,
    source,
    stage,
    status: raw?.status || (source === 'food_pool' ? 'pool_pending' : 'unknown'),
    title,
    customerName,
    customerId: raw?.userId || raw?.buyerId || null,
    customerEmail: raw?.userEmail || raw?.buyerEmail || raw?.email || '',
    driverName,
    driverId: raw?.driverId || null,
    amount,
    createdMs,
    isHiddenByUser: Boolean(raw?.hiddenForUser || raw?.hiddenForBuyer),
    isHiddenByDriver: Boolean(raw?.hiddenForDriver),
    raw
  };
};

const commitFirestoreDeletesInChunks = async (dbFirestore, ids) => {
  const CHUNK_SIZE = 400;
  let deletedCount = 0;

  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(dbFirestore);
    chunk.forEach((orderId) => {
      batch.delete(doc(dbFirestore, 'ojek_orders', orderId));
    });
    await batch.commit();
    deletedCount += chunk.length;
  }

  return deletedCount;
};

export const deleteSingleAdminOrder = async ({
  dbFirestore,
  realDb,
  record,
  remainingNiagaOrders = [],
  driversLocations = {}
}) => {
  if (!record?.id) throw new Error('ID pesanan tidak valid.');

  const rtdbUpdates = {};

  if (record.source === 'niagago') {
    await deleteDoc(doc(dbFirestore, 'ojek_orders', record.id));
    rtdbUpdates[`niagago_chats/${record.id}`] = null;

    if (record.driverId && driversLocations?.[record.driverId]?.status === 'busy') {
      const stillHasActiveOrder = remainingNiagaOrders.some(
        (other) =>
          other.id !== record.id &&
          other.driverId === record.driverId &&
          classifyOrderStage(other, 'niagago') === ORDER_RESET_STAGES.IN_PROGRESS
      );
      if (!stillHasActiveOrder) {
        rtdbUpdates[`drivers_locations/${record.driverId}/status`] = 'standby';
      }
    }
  } else if (record.source === 'marketplace') {
    rtdbUpdates[`orders/${record.id}`] = null;
    rtdbUpdates[`food_delivery_pool/${record.id}`] = null;
    rtdbUpdates[`niagago_chats/${record.id}`] = null;
  } else if (record.source === 'food_pool') {
    rtdbUpdates[`food_delivery_pool/${record.id}`] = null;
  }

  if (Object.keys(rtdbUpdates).length > 0) {
    await update(ref(realDb), rtdbUpdates);
  }
};

export const resetOrdersByScope = async ({
  dbFirestore,
  realDb,
  scope,
  niagaOrders = [],
  marketplaceOrders = [],
  foodPoolOrders = [],
  niagaChatIds = [],
  driversLocations = {}
}) => {
  const isAll = scope === 'all';
  const matchesScope = (item, source) =>
    isAll || classifyOrderStage(item, source) === scope;

  const targetNiagaIds = niagaOrders
    .filter((order) => matchesScope(order, 'niagago'))
    .map((order) => order.id)
    .filter(Boolean);

  const targetMarketplaceIds = marketplaceOrders
    .filter((order) => matchesScope(order, 'marketplace'))
    .map((order) => order.id)
    .filter(Boolean);

  const targetFoodPoolIds = foodPoolOrders
    .filter((item) => matchesScope(item, 'food_pool'))
    .map((item) => item.id)
    .filter(Boolean);

  const deletedFirestoreCount = await commitFirestoreDeletesInChunks(
    dbFirestore,
    targetNiagaIds
  );

  const rtdbUpdates = {};

  targetMarketplaceIds.forEach((orderId) => {
    rtdbUpdates[`orders/${orderId}`] = null;
    rtdbUpdates[`food_delivery_pool/${orderId}`] = null;
    rtdbUpdates[`niagago_chats/${orderId}`] = null;
  });

  targetFoodPoolIds.forEach((poolId) => {
    rtdbUpdates[`food_delivery_pool/${poolId}`] = null;
  });

  targetNiagaIds.forEach((orderId) => {
    rtdbUpdates[`niagago_chats/${orderId}`] = null;
  });

  let deletedOrphanChatsCount = 0;
  if (isAll) {
    niagaChatIds.forEach((chatId) => {
      if (!rtdbUpdates[`niagago_chats/${chatId}`]) {
        deletedOrphanChatsCount += 1;
      }
      rtdbUpdates[`niagago_chats/${chatId}`] = null;
    });
  }

  let resetDriversCount = 0;
  if (isAll || scope === ORDER_RESET_STAGES.IN_PROGRESS) {
    const deletedSet = new Set(targetNiagaIds);
    const remainingActiveDriverIds = new Set(
      niagaOrders
        .filter(
          (order) =>
            !deletedSet.has(order.id) &&
            order.driverId &&
            classifyOrderStage(order, 'niagago') === ORDER_RESET_STAGES.IN_PROGRESS
        )
        .map((order) => order.driverId)
    );

    Object.entries(driversLocations || {}).forEach(([driverUid, loc]) => {
      if (loc?.status === 'busy' && !remainingActiveDriverIds.has(driverUid)) {
        rtdbUpdates[`drivers_locations/${driverUid}/status`] = 'standby';
        resetDriversCount += 1;
      }
    });
  }

  if (Object.keys(rtdbUpdates).length > 0) {
    await update(ref(realDb), rtdbUpdates);
  }

  return {
    deletedFirestoreCount,
    deletedRtdbOrdersCount: targetMarketplaceIds.length,
    deletedFoodPoolCount: targetFoodPoolIds.length,
    deletedChatsCount: targetNiagaIds.length + targetMarketplaceIds.length + deletedOrphanChatsCount,
    resetDriversCount
  };
};
