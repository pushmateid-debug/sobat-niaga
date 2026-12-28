const test = require('node:test');
const assert = require('node:assert/strict');
const { isAvailableProduct } = require('./productAvailability');
const { buildNotice } = require('./reviewNotices');

test('checkout availability follows product status', () => {
  assert.equal(isAvailableProduct(null), false);
  assert.equal(isAvailableProduct({ moderationStatus: 'suspended' }), false);
  assert.equal(isAvailableProduct({ reviewSuspended: true }), false);
  assert.equal(isAvailableProduct({ moderationStatus: 'pending' }), false);
  assert.equal(isAvailableProduct({ isActive: false }), false);
  assert.equal(isAvailableProduct({ moderationStatus: 'approved' }), true);
  assert.equal(isAvailableProduct({}), true);
});

test('seller notices include dynamic review information and actions', () => {
  const data = { sellerName: 'Dewi', productName: 'Kopi', rawAverageScore: 3.9, reviewCount: 12, buyerName: 'Rani', rating: 2 };
  const warning = buildNotice('below4', data);
  assert.match(warning.message, /Dewi/);
  assert.match(warning.message, /Kopi/);
  assert.match(warning.message, /3,9/);
  assert.match(warning.message, /12 ulasan/);
  assert.equal(buildNotice('suspended', data).targetTab, 'product_list');
  assert.match(buildNotice('low', data).message, /Rani.*2 bintang/);
});
