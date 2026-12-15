import { ref, update } from 'firebase/database';
import { buildTotalUserResetUpdates, applyTotalUserReset } from './adminTotalReset';

jest.mock('firebase/database', () => ({
  ref: jest.fn(() => ({})),
  update: jest.fn(() => Promise.resolve())
}));

describe('adminTotalReset', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ref.mockImplementation(() => ({}));
    update.mockImplementation(() => Promise.resolve());
  });

  const sampleUsers = {
    userA: {
      displayName: 'Asep',
      balance: 50000,
      cart: { prod1: { quantity: 2 } },
      likedProducts: { prod1: true },
      niagaGoPayouts: { order1: { amount: 10000 } },
      settledOrders: { order1: true },
      sellerInfo: {
        storeName: 'Toko Asep',
        balance: 75000,
        points_event: 42
      }
    },
    userB: {
      displayName: 'Budi',
      balance: 0,
      sellerInfo: { storeName: 'Toko Budi' }
    }
  };

  test('zeroes balances and seller balances without touching store/profile data', () => {
    const { updates, counts } = buildTotalUserResetUpdates({ users: sampleUsers });

    expect(updates['users/userA/balance']).toBe(0);
    expect(updates['users/userA/sellerInfo/balance']).toBe(0);
    expect(updates['users/userA/sellerInfo/points_event']).toBe(0);
    expect(updates['users/userB/sellerInfo/balance']).toBeUndefined();
    expect(updates['users/userA/displayName']).toBeUndefined();
    expect(updates['users/userA/sellerInfo/storeName']).toBeUndefined();

    expect(updates['users/userA/cart']).toBeNull();
    expect(updates['users/userA/likedProducts']).toBeNull();
    expect(updates['users/userA/niagaGoPayouts']).toBeNull();
    expect(updates['users/userA/settledOrders']).toBeNull();

    expect(counts.usersReset).toBe(2);
    expect(counts.balancesReset).toBe(2);
    expect(counts.cartsCleared).toBe(1);
  });

  test('never deletes seller products or their images, only zeroes existing sold counters', () => {
    const products = {
      prod1: {
        name: 'Kopi Sanger',
        mediaUrl: 'https://res.cloudinary.com/demo/kopi.jpg',
        image: 'https://res.cloudinary.com/demo/kopi.jpg',
        gallery: ['https://res.cloudinary.com/demo/kopi-2.jpg'],
        soldOrders: 17
      },
      prod2: {
        name: 'Teh Manis',
        mediaUrl: 'https://res.cloudinary.com/demo/teh.jpg'
      }
    };

    const { updates, counts } = buildTotalUserResetUpdates({ users: sampleUsers, products });

    expect(counts.productsPreserved).toBe(2);
    expect(counts.productCountersReset).toBe(1);
    expect(updates['products/prod1/soldOrders']).toBe(0);
    expect(updates['products/prod1']).toBeUndefined();
    expect(updates['products/prod2']).toBeUndefined();

    const productPaths = Object.keys(updates).filter((path) => path.startsWith('products/'));
    expect(productPaths).toEqual(['products/prod1/soldOrders']);
    expect(productPaths.some((path) => /mediaUrl|image|gallery/.test(path))).toBe(false);
  });

  test('clears withdrawals, driver earnings/reviews, and sets drivers to standby', () => {
    const { updates, counts } = buildTotalUserResetUpdates({
      users: sampleUsers,
      withdrawals: { wd1: { sellerId: 'userA', amount: 10000 } },
      withdrawalRequests: { wr1: { sellerId: 'userB', amount: 5000 } },
      driverEarnings: { userA: { order1: { netIncome: 9000 } } },
      driverReviews: { userA: { order1: { rating: 5 } } },
      driversLocations: {
        userA: { status: 'busy', lat: -3.3, lng: 114.8 },
        userB: { status: 'standby', lat: -3.3, lng: 114.8 }
      }
    });

    expect(updates['withdrawals/wd1']).toBeNull();
    expect(updates['withdrawal_requests/wr1']).toBeNull();
    expect(updates['driver_earnings/userA']).toBeNull();
    expect(updates['driver_reviews/userA']).toBeNull();
    expect(updates['drivers_locations/userA/status']).toBe('standby');
    expect(updates['drivers_locations/userA/lat']).toBeUndefined();

    expect(counts.withdrawalsDeleted).toBe(2);
    expect(counts.driverEarningsDeleted).toBe(1);
    expect(counts.driverReviewsDeleted).toBe(1);
    expect(counts.driversStandby).toBe(2);
  });

  test('applies updates in chunks of at most 400 paths', async () => {
    const updates = {};
    for (let i = 0; i < 450; i += 1) {
      updates[`users/user${i}/balance`] = 0;
    }

    const summary = await applyTotalUserReset({ realDb: {}, updates });

    expect(summary.appliedPaths).toBe(450);
    expect(update).toHaveBeenCalledTimes(2);
    const firstChunk = update.mock.calls[0][1];
    const secondChunk = update.mock.calls[1][1];
    expect(Object.keys(firstChunk)).toHaveLength(400);
    expect(Object.keys(secondChunk)).toHaveLength(50);
  });
});
