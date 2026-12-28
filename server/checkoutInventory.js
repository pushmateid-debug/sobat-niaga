const { getFlashPrice, reservedFlashStock } = require('./flashSalePricing');
const { isAvailableProduct } = require('./productAvailability');

function reserveProduct(current, { id, quantity, quote, event, orderId }) {
  // A Realtime Database transaction may first run with an empty local cache.
  // Returning null lets the server retry with the current remote value.
  if (current === null) return null;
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
      [orderId]: {
        saleId: currentQuote.sale?.id || null,
        quantity: Number(current.flashSaleReservations?.[orderId]?.quantity || 0) + quantity
      }
    }
  };
}

module.exports = { reserveProduct };
