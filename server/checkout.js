const { getDatabase } = require('firebase-admin/database');
const { AppError: HttpsError } = require('./firebase');
const { getFlashPrice, reservedFlashStock } = require('./flashSalePricing');
const { reserveProduct } = require('./checkoutInventory');
const { isAvailableProduct } = require('./productAvailability');

function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out;
  }
  return value;
}

function getProductBlockReason(product, { uid, quantity = 1, event, productId, fallbackName = 'Produk' } = {}) {
  const name = product?.name || fallbackName;
  if (!product) {
    return { code: 'failed-precondition', status: 'missing', message: `${name} tidak ditemukan atau telah dihapus.` };
  }
  if (product.reviewSuspended || product.moderationStatus === 'suspended') {
    return { code: 'failed-precondition', status: 'suspended', message: `${name} sedang ditangguhkan (suspended) dan tidak dapat dibeli.` };
  }
  if (product.isActive === false || (product.moderationStatus && product.moderationStatus !== 'approved')) {
    return { code: 'failed-precondition', status: 'inactive', message: `${name} sedang tidak aktif atau belum disetujui.` };
  }
  if (!product.sellerId) {
    return { code: 'failed-precondition', status: 'invalid-seller', message: `Data penjual untuk ${name} tidak valid.` };
  }
  if (uid && product.sellerId === uid) {
    return { code: 'invalid-argument', status: 'own-product', message: `Anda tidak dapat membeli produk milik toko Anda sendiri (${name}).` };
  }
  const stock = Number(product.stock);
  if (!Number.isSafeInteger(stock) || stock < quantity) {
    return { code: 'failed-precondition', status: 'out-of-stock', message: `Stok ${name} habis atau tidak mencukupi.` };
  }
  if (event !== undefined && productId) {
    const quote = getFlashPrice({ ...product, id: productId }, event);
    const unreserved = stock - reservedFlashStock({ ...product, id: productId }, event);
    if (quote.sale ? quote.remaining < quantity : unreserved < quantity) {
      return { code: 'failed-precondition', status: 'out-of-stock', message: `Stok atau kuota Flash Sale ${name} tidak mencukupi.` };
    }
  }
  return null;
}
async function releaseFlashReservations(database, orderId, items) {
  const productIds = [...new Set(items.filter(i => i.inventoryReserved).map(i => i.productId))];
  await Promise.all(productIds.map(id => database.ref('products/' + id).transaction(product => {
    const reservation = product?.flashSaleReservations?.[orderId];
    if (!reservation) return product;
    const reservations = { ...product.flashSaleReservations };
    delete reservations[orderId];
    return {
      ...product,
      stock: Number(product.stock || 0) + reservation.quantity,
      flashSaleReservations: reservations,
      flashSaleUsage: {
        ...(product.flashSaleUsage || {}),
        ...(reservation.saleId ? { [reservation.saleId]: Math.max(0, Number(product.flashSaleUsage?.[reservation.saleId] || 0) - reservation.quantity) } : {})
      }
    };
  })));
}

const createFlashAwareOrder = async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Silakan masuk terlebih dahulu.');
  const { cartIds, voucherCode, deliveryAddress, note, expectedTotal, deliverySlot, batchId, deliveryLocation, foodDeliveryAddress } = request.data || {};
  if (!Array.isArray(cartIds) || !cartIds.length || cartIds.length > 100 ||
      cartIds.some(id => typeof id !== 'string' || !id || /[.#$\[\]\/]/.test(id)) ||
      new Set(cartIds).size !== cartIds.length) {
    throw new HttpsError('invalid-argument', 'Keranjang tidak valid.');
  }
  const database = getDatabase();
  const uid = request.auth.uid;
  const [cartSnapshot, eventSnapshot] = await Promise.all([
    database.ref('users/' + uid + '/cart').get(),
    database.ref('admin/flashDeal').get()
  ]);
  const cart = cartSnapshot.val() || {};
  const event = eventSnapshot.val();
  const orderRef = database.ref('orders').push();
  const items = [];
  const reserved = [];
  try {
    for (const cartId of cartIds) {
      const row = cart[cartId];
      const id = row?.productId;
      const quantity = Number(row?.quantity);
      if (!id || typeof id !== 'string' || /[.#$\[\]\/]/.test(id) ||
          row.selected === false || !Number.isSafeInteger(quantity) || quantity < 1) {
        throw new HttpsError('failed-precondition', 'Keranjang berubah. Muat ulang dan coba lagi.');
      }
      const productRef = database.ref('products/' + id);
      const productSnapshot = await productRef.get();
      const product = productSnapshot.val();
      const blockReason = getProductBlockReason(product, {
        uid,
        quantity,
        event,
        productId: id,
        fallbackName: row.name || 'Produk'
      });
      if (blockReason) {
        throw new HttpsError(blockReason.code, blockReason.message);
      }
      const quote = getFlashPrice({ ...product, id }, event);
      const result = await productRef.transaction(current =>
        reserveProduct(current, { id, quantity, quote, event, orderId: orderRef.key }));
      if (!result.committed || !result.snapshot.exists()) {
        const latest = result.snapshot?.val?.() || product;
        const latestReason = getProductBlockReason(latest, {
          uid,
          quantity,
          event,
          productId: id,
          fallbackName: row.name || 'Produk'
        });
        throw new HttpsError(
          latestReason?.code || 'failed-precondition',
          latestReason?.message || 'Stok atau kuota Flash Sale berubah. Periksa keranjang kembali.'
        );
      }
      reserved.push({ productId: id, inventoryReserved: true });
      items.push(stripUndefined({
        ...row, id: cartId, productId: id, sellerId: product.sellerId,
        name: product.name || row.name || '', category: product.category || '',
        voucherCode: product.voucherCode || '', voucherAmount: Number(product.voucherAmount) || 0,
        quantity, price: quote.price, originalPrice: quote.basePrice,
        sellerUnitPrice: quote.sellerPrice, platformSubsidy: quote.subsidy * quantity,
        flashSaleId: quote.sale?.id || null, discountSource: quote.sale?.type || null, inventoryReserved: true
      }));
    }
    const deliveryFee = items.some(i => i.category === 'Niaga Food') ? 3000 : 0;
    const voucherItem = voucherCode && items.find(i => i.voucherCode === voucherCode);
    const voucherAmount = voucherItem ? Math.max(0, Math.min(Number(voucherItem.voucherAmount) || 0, items.reduce((s, i) => s + i.price * i.quantity, 0))) : 0;
    const totalPrice = items.reduce((sum, i) => sum + i.price * i.quantity, 0) + deliveryFee - voucherAmount;
    if (totalPrice !== Number(expectedTotal)) {
      throw new HttpsError('failed-precondition', 'Harga berubah. Periksa total terbaru sebelum checkout.');
    }
    const sellerIds = [...new Set(items.map(i => i.sellerId))];
    await orderRef.set(stripUndefined({
      buyerId: uid, buyerName: request.auth.token.name || '', items, deliveryFee,
      orderType: items.some(i => i.category === 'Niaga Food') ? 'food' : 'product',
      ...(items.some(i => i.category === 'Niaga Food') ? {
        deliverySlot: deliverySlot || null, batchId: batchId || null,
        deliveryLocation: deliveryLocation || null, foodDeliveryAddress: foodDeliveryAddress || null
      } : {}),
      deliveryAddress: deliveryAddress || null, note: note || '', totalPrice,
      appliedVoucher: voucherAmount ? { code: voucherCode, amount: voucherAmount, itemId: voucherItem.id } : null,
      involvedSellerIds: sellerIds, sellerAccess: Object.fromEntries(sellerIds.map(id => [id, true])),
      sellerId: sellerIds.length === 1 ? sellerIds[0] : null,
      platformSubsidy: items.reduce((sum, i) => sum + i.platformSubsidy, 0),
      status: 'waiting_payment', createdAt: new Date().toISOString()
    }));
    return { orderId: orderRef.key, sellerIds };
  } catch (error) {
    await releaseFlashReservations(database, orderRef.key, reserved)
      .catch(releaseError => console.error('Gagal melepas reservasi stok:', releaseError.message));
    throw error;
  }
};

const checkCartProductAvailability = async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Silakan masuk terlebih dahulu.');
  const uid = request.auth.uid;
  const database = getDatabase();
  const [cartSnapshot, eventSnapshot] = await Promise.all([
    database.ref('users/' + uid + '/cart').get(),
    database.ref('admin/flashDeal').get()
  ]);
  const cart = cartSnapshot.val() || {};
  const event = eventSnapshot.val();
  const requestedIds = Array.isArray(request.data?.cartIds)
    ? request.data.cartIds.filter(id => typeof id === 'string' && id && !/[.#$\[\]\/]/.test(id))
    : Object.keys(cart);
  const unavailableItems = [];
  for (const cartId of requestedIds) {
    const row = cart[cartId];
    if (!row) continue;
    const productId = row.productId;
    const quantity = Number(row.quantity) || 1;
    if (typeof productId !== 'string' || !productId || /[.#$\[\]\/]/.test(productId)) {
      unavailableItems.push({ cartId, productId: productId || '', name: row.name || 'Produk', status: 'invalid', message: 'Data produk pada keranjang tidak valid.' });
      continue;
    }
    const product = (await database.ref('products/' + productId).get()).val();
    const blockReason = getProductBlockReason(product, {
      uid,
      quantity,
      event,
      productId,
      fallbackName: row.name || 'Produk'
    });
    if (blockReason) {
      unavailableItems.push({
        cartId,
        productId,
        name: product?.name || row.name || 'Produk',
        status: blockReason.status,
        message: blockReason.message
      });
    }
  }
  return { available: unavailableItems.length === 0, unavailableItems };
};

const checkOrderProductAvailability = async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Silakan masuk terlebih dahulu.');
  const orderId = request.data?.orderId;
  if (typeof orderId !== 'string' || !orderId || /[.#$\[\]\/]/.test(orderId)) {
    throw new HttpsError('invalid-argument', 'Pesanan tidak valid.');
  }
  const database = getDatabase();
  const order = (await database.ref('orders/' + orderId).get()).val();
  if (!order || order.buyerId !== request.auth.uid) throw new HttpsError('not-found', 'Pesanan tidak ditemukan.');
  const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
  for (const item of items) {
    const id = item.productId || item.id;
    if (typeof id !== 'string' || !id || /[.#$\[\]\/]/.test(id)) {
      throw new HttpsError('failed-precondition', 'Produk pada pesanan tidak tersedia.');
    }
    const product = (await database.ref('products/' + id).get()).val();
    if (!isAvailableProduct(product)) {
      const isSuspended = product?.reviewSuspended || product?.moderationStatus === 'suspended';
      throw new HttpsError(
        'failed-precondition',
        isSuspended
          ? (item.name || product?.name || 'Produk') + ' sedang ditangguhkan (suspended) dan tidak dapat dibayar.'
          : (item.name || product?.name || 'Produk') + ' sedang tidak tersedia untuk pembayaran.'
      );
    }
  }
  return { available: true };
};

module.exports = { createFlashAwareOrder, checkCartProductAvailability, checkOrderProductAvailability, releaseFlashReservations };
