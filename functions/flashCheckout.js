const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onValueWritten } = require('firebase-functions/v2/database');
const { getDatabase } = require('firebase-admin/database');
const { getFlashPrice, reservedFlashStock } = require('./flashSalePricing');
const isAvailableProduct = product => Boolean(product) && product.isActive !== false &&
  !product.reviewSuspended && (!product.moderationStatus || product.moderationStatus === 'approved');

const region = 'asia-southeast1';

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

const createFlashAwareOrder = onCall({ region }, async request => {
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
      if (!isAvailableProduct(product) || !product.sellerId || product.sellerId === uid) {
        throw new HttpsError('failed-precondition', 'Produk tidak tersedia untuk checkout.');
      }
      const quote = getFlashPrice({ ...product, id }, event);
      const result = await productRef.transaction(current => {
          if (!isAvailableProduct(current)) return;
          const currentQuote = getFlashPrice({ ...current, id }, event);
          const stock = Number(current.stock);
          if (!Number.isSafeInteger(stock) || stock < quantity ||
              currentQuote.sale?.id !== quote.sale?.id || currentQuote.price !== quote.price ||
              stock < reservedFlashStock({ ...current, id }, event) ||
              (quote.sale ? currentQuote.remaining < quantity : stock - reservedFlashStock({ ...current, id }, event) < quantity)) return;
          return {
            ...current,
            stock: stock - quantity,
            flashSaleUsage: {
              ...(current.flashSaleUsage || {}),
              ...(currentQuote.sale ? { [currentQuote.sale.id]: Number(current.flashSaleUsage?.[currentQuote.sale.id] || 0) + quantity } : {})
            },
            flashSaleReservations: {
              ...(current.flashSaleReservations || {}),
              [orderRef.key]: {
                saleId: currentQuote.sale?.id || null,
                quantity: Number(current.flashSaleReservations?.[orderRef.key]?.quantity || 0) + quantity
              }
            }
          };
      });
      if (!result.committed) throw new HttpsError('failed-precondition', 'Stok atau kuota Flash Sale berubah. Periksa keranjang kembali.');
      reserved.push({ productId: id, inventoryReserved: true });
      items.push({
        ...row, id: cartId, productId: id, sellerId: product.sellerId,
        name: product.name || row.name || '', category: product.category || '',
        voucherCode: product.voucherCode || '', voucherAmount: Number(product.voucherAmount) || 0,
        quantity, price: quote.price, originalPrice: quote.basePrice,
        sellerUnitPrice: quote.sellerPrice, platformSubsidy: quote.subsidy * quantity,
        flashSaleId: quote.sale?.id || null, discountSource: quote.sale?.type || null, inventoryReserved: true
      });
    }
    const deliveryFee = items.some(i => i.category === 'Niaga Food') ? 3000 : 0;
    const voucherItem = voucherCode && items.find(i => i.voucherCode === voucherCode);
    const voucherAmount = voucherItem ? Math.max(0, Math.min(Number(voucherItem.voucherAmount) || 0, items.reduce((s, i) => s + i.price * i.quantity, 0))) : 0;
    const totalPrice = items.reduce((sum, i) => sum + i.price * i.quantity, 0) + deliveryFee - voucherAmount;
    if (totalPrice !== Number(expectedTotal)) {
      throw new HttpsError('failed-precondition', 'Harga berubah. Periksa total terbaru sebelum checkout.');
    }
    const sellerIds = [...new Set(items.map(i => i.sellerId))];
    await orderRef.set({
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
    });
    return { orderId: orderRef.key, sellerIds };
  } catch (error) {
    await releaseFlashReservations(database, orderRef.key, reserved);
    throw error;
  }
});

const checkOrderProductAvailability = onCall({ region }, async request => {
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
      throw new HttpsError('failed-precondition', (item.name || 'Produk') + ' sedang tidak tersedia untuk pembayaran.');
    }
  }
  return { available: true };
});

const releaseCancelledFlashOrder = onValueWritten({ ref: '/orders/{orderId}', region, retry: true }, async event => {
  const before = event.data.before.val();
  const after = event.data.after.val();
  if (!before || before.status === 'completed' || before.status === 'cancelled') return;
  if (after && !['cancelled', 'expired'].includes(after.status)) return;
  const items = Array.isArray(before.items) ? before.items : Object.values(before.items || {});
  await releaseFlashReservations(getDatabase(), event.params.orderId, items);
});

module.exports = { createFlashAwareOrder, releaseCancelledFlashOrder, checkOrderProductAvailability };
