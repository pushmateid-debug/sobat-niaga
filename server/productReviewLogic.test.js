const test = require('node:test');
const assert = require('node:assert/strict');
const { validRating, withRating, hasRecentBuyerReview } = require('./productReviewLogic');

test('uses raw averages and the minimum review count', () => {
  assert.equal(withRating({ count: 8, sum: 20 }, 1, 1).shouldSuspend, false);
  const low = withRating({ count: 9, sum: 28 }, 1, 1);
  assert.equal(low.rawAverage, 2.9);
  assert.equal(low.shouldSuspend, true);
  assert.equal(low.recommendationEligible, false);
  assert.equal(low.searchWeight, 0.5);
  const boundary = withRating({ count: 9, sum: 35 }, 5, 1);
  assert.equal(boundary.rawAverage, 4);
  assert.equal(boundary.recommendationEligible, true);
  assert.equal(boundary.shouldSuspend, false);
});

test('editing changes the sum without increasing the count', () => {
  const result = withRating({ count: 10, sum: 39, version: 2 }, 1, 0);
  assert.equal(result.count, 10);
  assert.equal(result.rawAverage, 4);
  assert.equal(result.version, 3);
  assert.equal(validRating(3), true);
  assert.equal(validRating(3.5), false);
});

test('enforces 30-day per-buyer-per-product review cooldown', () => {
  const now = Date.parse('2026-12-30T00:00:00.000Z');
  const recent = [{ buyerId: 'u1', orderId: 'o1', createdAt: '2026-12-15T00:00:00.000Z' }];
  assert.equal(hasRecentBuyerReview(recent, 'u1', 'o2', now), true);
  assert.equal(hasRecentBuyerReview(recent, 'u1', 'o1', now), false);
  assert.equal(hasRecentBuyerReview(recent, 'u2', 'o2', now), false);
  const old = [{ buyerId: 'u1', orderId: 'o1', createdAt: '2026-11-20T00:00:00.000Z' }];
  assert.equal(hasRecentBuyerReview(old, 'u1', 'o2', now), false);
});
