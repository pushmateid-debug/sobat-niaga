// Kept in sync with functions/flashSalePricing.js for checkout calculations.
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const timestamp = (value) => {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

function activeWindow(sale, now) {
  return Boolean(sale && timestamp(sale.startTime) && timestamp(sale.endTime) &&
    now >= timestamp(sale.startTime) && now < timestamp(sale.endTime));
}

function platformEntry(event, productId) {
  const entries = Object.entries(event?.selectedProducts || {})
    .filter(([, value]) => value && typeof value === 'object')
    .sort(([a], [b]) => a.localeCompare(b));
  const limit = Math.max(0, Math.floor(number(event?.maxProducts || 20)));
  return entries.slice(0, limit).find(([id]) => id === productId)?.[1];
}

function getFlashPrice(product, event, now = Date.now()) {
  const basePrice = Math.max(0, Math.round(number(product?.price)));
  let sale = null;
  const entry = platformEntry(event, product?.id);
  if (event?.isActive && event.id && entry && typeof entry === 'object' && activeWindow(event, now)) {
    sale = { ...entry, id: 'platform_' + event.id, type: 'platform', platformShare: number(event.platformShare) };
  } else if (product?.sellerFlashSale?.id && activeWindow(product.sellerFlashSale, now)) {
    sale = { ...product.sellerFlashSale, id: 'seller_' + product.sellerFlashSale.id, type: 'seller', platformShare: 0 };
  }
  const percent = number(sale?.discountPercent);
  const quota = Math.max(0, Math.floor(number(sale?.stock)));
  const used = number(product?.flashSaleUsage?.[sale?.id]);
  const remaining = Math.max(0, Math.min(quota - used, number(product?.stock)));
  if (!sale || percent <= 0 || percent >= 100 || !remaining || !basePrice) {
    return { basePrice, price: basePrice, subsidy: 0, sellerPrice: basePrice, sale: null, remaining: 0 };
  }
  const price = Math.round(basePrice * (100 - percent) / 100);
  const subsidy = Math.round((basePrice - price) * Math.min(100, Math.max(0, number(sale.platformShare))) / 100);
  return { basePrice, price, subsidy, sellerPrice: price + subsidy, sale, remaining };
}

function reservedFlashStock(product, event, now = Date.now(), ignoreId = '') {
  const sales = [];
  const entry = platformEntry(event, product?.id);
  if (event?.isActive && event.id && entry && typeof entry === 'object' && timestamp(event.endTime) > now) {
    sales.push({ id: 'platform_' + event.id, stock: entry.stock });
  }
  const own = product?.sellerFlashSale;
  if (own?.id && timestamp(own.endTime) > now) sales.push({ id: 'seller_' + own.id, stock: own.stock });
  return sales.filter(sale => sale.id !== ignoreId).reduce((sum, sale) =>
    sum + Math.max(0, Math.floor(number(sale.stock)) - number(product?.flashSaleUsage?.[sale.id])), 0);
}

module.exports = { getFlashPrice, activeWindow, timestamp, reservedFlashStock };
