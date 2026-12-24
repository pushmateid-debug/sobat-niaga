/**
 * Utilitas batching pesanan TrengdiFood per seller & slot waktu (window 30 menit)
 * serta builder tautan navigasi Google Maps berbasis koordinat eksak.
 */

const FOOD_CATEGORY_NAMES = new Set(['niaga food', 'trengdi food']);

export const isFoodOrderItem = (item) =>
  FOOD_CATEGORY_NAMES.has(String(item?.category || '').trim().toLowerCase());

export const isFoodOrder = (order) => {
  if (!order) return false;
  if (order.orderType === 'food' || order.type === 'food') return true;
  const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
  return items.some(isFoodOrderItem);
};

export const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Menghasilkan slot jam pengiriman deterministik (default window 30 menit).
 * Contoh: "2026-12-25_12:00-12:30"
 */
export const getDeliverySlot = (dateInput = new Date(), windowMinutes = 30) => {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return getDeliverySlot(new Date(), windowMinutes);
  }
  const safeWindow = windowMinutes > 0 ? windowMinutes : 30;
  const totalMinutes = date.getHours() * 60 + date.getMinutes();
  const slotStartMin = Math.floor(totalMinutes / safeWindow) * safeWindow;
  const slotEndMin = slotStartMin + safeWindow;

  const fmtTime = (mins) => `${pad2(Math.floor(mins / 60) % 24)}:${pad2(mins % 60)}`;
  const dateKey = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  return `${dateKey}_${fmtTime(slotStartMin)}-${fmtTime(slotEndMin)}`;
};

export const getUpcomingDeliverySlots = (from = new Date(), count = 8, windowMinutes = 30) => {
  const start = from instanceof Date ? new Date(from) : new Date(from);
  const safeWindow = windowMinutes > 0 ? windowMinutes : 30;
  const rounded = new Date(start);
  rounded.setSeconds(0, 0);
  const remainder = rounded.getMinutes() % safeWindow;
  rounded.setMinutes(rounded.getMinutes() + (remainder ? safeWindow - remainder : 0));
  return Array.from({ length: count }, (_, index) => {
    const slotStart = new Date(rounded.getTime() + index * safeWindow * 60000);
    const slotEnd = new Date(slotStart.getTime() + safeWindow * 60000);
    return { value: getDeliverySlot(slotStart, safeWindow), label: `${slotStart.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}–${slotEnd.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`, date: slotStart.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) };
  });
};

/**
 * Format label slot jam ramah pengguna: "12:00–12:30"
 */
export const formatDeliverySlotLabel = (slot) => {
  if (!slot || typeof slot !== 'string') return '';
  const parts = slot.split('_');
  const range = parts.length > 1 ? parts[1] : parts[0];
  return range.replace('-', '–');
};

/**
 * Membangun batchId unik per resto + slot jam pengiriman.
 */
export const buildBatchKey = (sellerId, deliverySlot) => {
  const safeSeller = String(sellerId || 'unknown').replace(/[.#$/[\]]/g, '_');
  const safeSlot = String(deliverySlot || getDeliverySlot()).replace(/[.#$/[\]]/g, '_');
  return `${safeSeller}__${safeSlot}`;
};

/**
 * Mengelompokkan order TrengdiFood yang masih dalam fase persiapan (processed / being_prepared)
 * berdasarkan sellerId + deliverySlot yang SAMA.
 * Order dengan slot jam BERBEDA tidak akan digabung.
 */
export const groupFoodOrdersByBatch = (orders = [], fallbackSellerId = '') => {
  const batches = new Map();
  for (const order of orders) {
    if (!order || !order.id) continue;
    const slot = order.deliverySlot || getDeliverySlot(order.createdAt || Date.now());
    const sellerId =
      order.sellerId ||
      fallbackSellerId ||
      (Array.isArray(order.involvedSellerIds) && order.involvedSellerIds[0]) ||
      '';
    if (!['processed', 'being_prepared'].includes(order.status)) continue;
    const sellerBatchPrefix = `${String(sellerId || 'unknown').replace(/[.#$/[\]]/g, '_')}__`;
    const batchKey = order.batchId?.startsWith(sellerBatchPrefix) ? order.batchId : buildBatchKey(sellerId, slot);
    if (!batches.has(batchKey)) {
      batches.set(batchKey, {
        batchId: batchKey,
        sellerId,
        deliverySlot: slot,
        orders: [],
      });
    }
    batches.get(batchKey).orders.push({ ...order, deliverySlot: slot, batchId: batchKey });
  }
  return [...batches.values()];
};

/**
 * Mengubah lokasi menjadi string parameter Google Maps (memprioritaskan lat,lng eksak).
 */
export const formatLocationForMaps = (locationObj, fallbackText = '') => {
  const lat = Number(locationObj?.lat);
  const lng = Number(locationObj?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
    return `${lat},${lng}`;
  }
  const detail = String(locationObj?.detail || fallbackText || '').trim();
  return detail;
};

/**
 * Membangun URL Google Maps Directions untuk 1 atau multi-drop titik pengantaran.
 */
export const buildGoogleMapsDirectionsUrl = (pickupPoint, deliveryPoints = []) => {
  const origin = typeof pickupPoint === 'string'
    ? pickupPoint.trim()
    : formatLocationForMaps(pickupPoint, pickupPoint?.address || '');
  const formattedDrops = (Array.isArray(deliveryPoints) ? deliveryPoints : [deliveryPoints])
    .map((pt) => (typeof pt === 'string' ? pt.trim() : formatLocationForMaps(pt, pt?.deliveryAddress || pt?.buyerLocation || '')))
    .filter(Boolean);

  if (formattedDrops.length === 0 && !origin) return '';

  const destination = formattedDrops.length > 0
    ? formattedDrops[formattedDrops.length - 1]
    : origin;
  const waypoints = formattedDrops.length > 1
    ? formattedDrops.slice(0, -1).join('|')
    : '';

  const params = new URLSearchParams({ api: '1', destination });
  if (origin && origin !== destination) params.set('origin', origin);
  if (waypoints) params.set('waypoints', waypoints);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
};
