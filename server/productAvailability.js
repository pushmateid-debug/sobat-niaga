const isAvailableProduct = product => Boolean(product) && product.isActive !== false &&
  !product.reviewSuspended && (!product.moderationStatus || product.moderationStatus === 'approved');

module.exports = { isAvailableProduct };
