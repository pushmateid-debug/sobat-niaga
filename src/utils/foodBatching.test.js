import {
  buildBatchKey,
  buildGoogleMapsDirectionsUrl,
  formatDeliverySlotLabel,
  getDeliverySlot,
  groupFoodOrdersByBatch,
} from './foodBatching';

describe('foodBatching utils', () => {
  test('getDeliverySlot groups times in the same 30-minute window', () => {
    const slotA = getDeliverySlot(new Date(2026, 11, 25, 12, 5));
    const slotB = getDeliverySlot(new Date(2026, 11, 25, 12, 29));
    const slotC = getDeliverySlot(new Date(2026, 11, 25, 12, 30));

    expect(slotA).toBe('2026-12-25_12:00-12:30');
    expect(slotB).toBe('2026-12-25_12:00-12:30');
    expect(slotC).toBe('2026-12-25_12:30-13:00');
    expect(formatDeliverySlotLabel(slotA)).toBe('12:00–12:30');
  });

  test('groupFoodOrdersByBatch groups same seller & same slot, separates different slots', () => {
    const orders = [
      { id: 'o1', sellerId: 's1', deliverySlot: '2026-12-25_12:00-12:30' },
      { id: 'o2', sellerId: 's1', deliverySlot: '2026-12-25_12:00-12:30' },
      { id: 'o3', sellerId: 's1', deliverySlot: '2026-12-25_12:30-13:00' },
      { id: 'o4', sellerId: 's2', deliverySlot: '2026-12-25_12:00-12:30' },
    ];
    const batches = groupFoodOrdersByBatch(orders);
    expect(batches).toHaveLength(3);
    const s1Morning = batches.find((b) => b.batchId === buildBatchKey('s1', '2026-12-25_12:00-12:30'));
    expect(s1Morning.orders.map((o) => o.id)).toEqual(['o1', 'o2']);
  });

  test('buildGoogleMapsDirectionsUrl prioritizes exact lat,lng and includes waypoints for multi-drop', () => {
    const url = buildGoogleMapsDirectionsUrl(
      { lat: -8.17, lng: 113.7, detail: 'Resto A' },
      [
        { lat: -8.18, lng: 113.71, detail: 'Rumah B' },
        { lat: -8.19, lng: 113.72, detail: 'Kos C' },
      ]
    );
    expect(url).toContain('origin=-8.17%2C113.7');
    expect(url).toContain('waypoints=-8.18%2C113.71');
    expect(url).toContain('destination=-8.19%2C113.72');
  });
});
