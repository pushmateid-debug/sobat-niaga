const { onCall } = require('firebase-functions/v2/https');
const { onValueWritten } = require('firebase-functions/v2/database');
const { getDatabase } = require('firebase-admin/database');
const checkout = require('./checkoutService');

const options = { region: 'asia-southeast1' };
module.exports = {
  createMarketplaceOrder: onCall(options, checkout.createFlashAwareOrder),
  checkMarketplaceOrder: onCall(options, checkout.checkOrderProductAvailability),
  releaseCancelledMarketplaceOrder: onValueWritten({
    ...options, ref: '/orders/{orderId}', retry: true
  }, async event => {
    const before = event.data.before.val();
    const after = event.data.after.val();
    if (!before || ['completed', 'cancelled', 'expired'].includes(before.status)) return;
    if (after && !['cancelled', 'expired'].includes(after.status)) return;
    const items = Array.isArray(before.items) ? before.items : Object.values(before.items || {});
    await checkout.releaseFlashReservations(getDatabase(), event.params.orderId, items);
  })
};
