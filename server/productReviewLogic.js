const validRating = value => Number.isInteger(value) && value >= 1 && value <= 5;

function hasRecentBuyerReview(reviews, buyerId, currentOrderId, now = Date.now(), windowMs = 30 * 24 * 60 * 60 * 1000) {
  if (!buyerId || !Array.isArray(reviews)) return false;
  return reviews.some(review => {
    if (!review || review.buyerId !== buyerId) return false;
    if (currentOrderId && review.orderId === currentOrderId) return false;
    const createdAt = typeof review.createdAt === 'number'
      ? review.createdAt
      : new Date(review.createdAt || '').getTime();
    return Number.isFinite(createdAt) && createdAt > 0 && now - createdAt < windowMs;
  });
}

function withRating(stats, deltaSum, deltaCount) {
  const count = stats.count + deltaCount;
  const sum = stats.sum + deltaSum;
  const rawAverage = count ? sum / count : 0;
  return { ...stats, count, sum, rawAverage, previousCount: stats.count,
    previousRawAverage: stats.count ? stats.sum / stats.count : 0, version: (stats.version || 0) + 1,
    recommendationEligible: !(count >= 10 && rawAverage < 4),
    searchWeight: count >= 10 && rawAverage < 4 ? 0.5 : 1,
    shouldSuspend: count >= 10 && rawAverage < 3 };
}

module.exports = { validRating, withRating, hasRecentBuyerReview };
