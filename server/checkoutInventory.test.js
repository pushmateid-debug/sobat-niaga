const test = require('node:test');
const assert = require('node:assert/strict');
const { reserveProduct } = require('./checkoutInventory');
const { getFlashPrice } = require('./flashSalePricing');

test('empty local transaction cache permits a retry with the product', () => {
  const product = { id: 'p1', price: 12000, stock: 5 };
  const options = { id: 'p1', quantity: 2, quote: getFlashPrice(product), orderId: 'o1' };
  assert.equal(reserveProduct(null, options), null);
  const reserved = reserveProduct(product, options);
  assert.equal(reserved.stock, 3);
  assert.equal(reserved.flashSaleReservations.o1.quantity, 2);
  assert.equal(product.stock, 5);
});

test('reservation still stops when stock or price has changed', () => {
  const product = { id: 'p1', price: 12000, stock: 5 };
  const options = { id: 'p1', quantity: 2, quote: getFlashPrice(product), orderId: 'o1' };
  assert.equal(reserveProduct({ ...product, stock: 1 }, options), undefined);
  assert.equal(reserveProduct({ ...product, price: 13000 }, options), undefined);
});
