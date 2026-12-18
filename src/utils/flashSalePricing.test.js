import { getFlashPrice, reservedFlashStock } from './flashSalePricing';

const now = Date.parse('2026-12-18T12:00:00Z');
const product = { id: 'p', price: 100000, stock: 20 };
const event = {
  id: 'e', isActive: true, startTime: '2026-12-18T10:00:00Z', endTime: '2026-12-18T14:00:00Z',
  platformShare: 50, selectedProducts: { p: { discountPercent: 20, stock: 5 } }
};

test('splits the discount between seller and platform', () => {
  const quote = getFlashPrice(product, event, now);
  expect(quote).toMatchObject({ basePrice: 100000, price: 80000, subsidy: 10000, sellerPrice: 90000, remaining: 5 });
});

test('respects the time window and exhausted quota', () => {
  expect(getFlashPrice(product, event, Date.parse(event.endTime)).sale).toBeNull();
  expect(getFlashPrice({ ...product, flashSaleUsage: { platform_e: 5 } }, event, now).price).toBe(100000);
});

test('seller sales are fully seller-funded and reserve separate stock', () => {
  const p = { ...product, sellerFlashSale: { id: 's', startTime: event.startTime, endTime: event.endTime, discountPercent: 10, stock: 3 } };
  expect(getFlashPrice(p, null, now)).toMatchObject({ price: 90000, subsidy: 0, sellerPrice: 90000 });
  expect(reservedFlashStock(p, event, now)).toBe(8);
});

test('limits platform entries to the event product cap', () => {
  const limited = { ...event, maxProducts: 1, selectedProducts: {
    p: { discountPercent: 20, stock: 5 }, q: { discountPercent: 30, stock: 2 }
  } };
  expect(getFlashPrice(product, limited, now).price).toBe(80000);
  expect(getFlashPrice({ ...product, id: 'q' }, limited, now).sale).toBeNull();
});

test('tracks consumed quota separately from stock reserved for other sales', () => {
  const p = { ...product, flashSaleUsage: { platform_e: 2 } };
  expect(getFlashPrice(p, event, now).remaining).toBe(3);
  expect(reservedFlashStock(p, event, now, 'platform_e')).toBe(0);
  expect(reservedFlashStock(p, event, now)).toBe(3);
});
