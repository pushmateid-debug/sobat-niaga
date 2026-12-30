const { handleApi, AppError } = require('../server/firebase');
const checkout = require('../server/checkout');
const reviews = require('../server/productReviews');
const { retryReviewNotices } = require('../server/reviewNotices');

const actions = {
  createOrder: checkout.createFlashAwareOrder,
  checkCartAvailability: checkout.checkCartProductAvailability,
  checkOrderAvailability: checkout.checkOrderProductAvailability,
  submitProductReviews: reviews.submitProductReviews,
  updateProductReview: reviews.updateProductReview,
  requestReviewReactivation: reviews.requestReviewReactivation
};

module.exports = (req, res) => handleApi(req, res, async request => {
  const action = actions[request.data?.action];
  if (typeof action !== 'function') throw new AppError('invalid-argument', 'Tindakan tidak tersedia.');
  const result = await action(request);
  if (['submitProductReviews', 'updateProductReview'].includes(request.data.action) && process.env.BREVO_API_KEY) {
    await retryReviewNotices().catch(error => console.error('Notice retry:', error.message));
  }
  return result;
});
