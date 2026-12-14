import { writeBatch, deleteDoc, doc } from 'firebase/firestore';
import { ref, update } from 'firebase/database';
import {
  ORDER_RESET_STAGES,
  classifyOrderStage,
  deleteSingleAdminOrder,
  normalizeAdminOrderRecord,
  resetOrdersByScope
} from './adminOrderReset';

jest.mock('firebase/firestore', () => ({
  writeBatch: jest.fn(),
  deleteDoc: jest.fn(() => Promise.resolve()),
  doc: jest.fn((_db, col, id) => ({ col, id }))
}));

jest.mock('firebase/database', () => ({
  ref: jest.fn(() => ({})),
  update: jest.fn(() => Promise.resolve())
}));

describe('adminOrderReset', () => {
  let mockBatch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockBatch = {
      delete: jest.fn(),
      commit: jest.fn(() => Promise.resolve())
    };
    writeBatch.mockReturnValue(mockBatch);
    doc.mockImplementation((_db, col, id) => ({ col, id }));
    deleteDoc.mockImplementation(() => Promise.resolve());
    ref.mockImplementation(() => ({}));
    update.mockImplementation(() => Promise.resolve());
  });

  test('classifies NiagaGo, Marketplace, and Food Pool orders into the 3 stages', () => {
    expect(classifyOrderStage({ status: 'pending' }, 'niagago')).toBe(ORDER_RESET_STAGES.UNPROCESSED);
    expect(classifyOrderStage({ status: 'accepting' }, 'niagago')).toBe(ORDER_RESET_STAGES.UNPROCESSED);
    expect(classifyOrderStage({ status: 'accepted' }, 'niagago')).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
    expect(classifyOrderStage({ status: 'paid' }, 'niagago')).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
    expect(classifyOrderStage({ status: 'verified' }, 'niagago')).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
    expect(classifyOrderStage({ status: 'ongoing' }, 'niagago')).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
    expect(classifyOrderStage({ status: 'completed' }, 'niagago')).toBe(ORDER_RESET_STAGES.COMPLETED);
    expect(classifyOrderStage({ status: 'expired' }, 'niagago')).toBe(ORDER_RESET_STAGES.COMPLETED);

    expect(classifyOrderStage({ status: 'waiting_payment' }, 'marketplace')).toBe(ORDER_RESET_STAGES.UNPROCESSED);
    expect(classifyOrderStage({ status: 'waiting_verification' }, 'marketplace')).toBe(ORDER_RESET_STAGES.UNPROCESSED);
    expect(classifyOrderStage({ status: 'delivering' }, 'marketplace')).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
    expect(classifyOrderStage({ status: 'completed' }, 'marketplace')).toBe(ORDER_RESET_STAGES.COMPLETED);

    expect(classifyOrderStage({ storeName: 'Warung' }, 'food_pool')).toBe(ORDER_RESET_STAGES.UNPROCESSED);
  });

  test('normalizes hidden and orphan orders cleanly', () => {
    const rec = normalizeAdminOrderRecord(
      { id: 'ord-1', status: 'ongoing', hiddenForUser: true, hiddenForDriver: true, price: 15000 },
      'niagago'
    );
    expect(rec.customerName).toBe('User Tidak Ada');
    expect(rec.isHiddenByUser).toBe(true);
    expect(rec.isHiddenByDriver).toBe(true);
    expect(rec.stage).toBe(ORDER_RESET_STAGES.IN_PROGRESS);
  });

  test('resets only the selected stage while keeping other stages intact', async () => {
    const niagaOrders = [
      { id: 'n1', status: 'pending' },
      { id: 'n2', status: 'ongoing', driverId: 'drv1' },
      { id: 'n3', status: 'completed', driverId: 'drv2' }
    ];
    const marketplaceOrders = [
      { id: 'm1', status: 'waiting_verification' },
      { id: 'm2', status: 'delivering' }
    ];

    const res = await resetOrdersByScope({
      dbFirestore: {},
      realDb: {},
      scope: ORDER_RESET_STAGES.IN_PROGRESS,
      niagaOrders,
      marketplaceOrders,
      foodPoolOrders: [{ id: 'f1' }],
      niagaChatIds: ['n1', 'n2', 'orphan-chat'],
      driversLocations: {
        drv1: { status: 'busy' },
        drv2: { status: 'standby' }
      }
    });

    expect(mockBatch.delete).toHaveBeenCalledTimes(1);
    expect(doc).toHaveBeenCalledWith({}, 'ojek_orders', 'n2');
    expect(update).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        'orders/m2': null,
        'food_delivery_pool/m2': null,
        'niagago_chats/m2': null,
        'niagago_chats/n2': null,
        'drivers_locations/drv1/status': 'standby'
      })
    );
    expect(res).toEqual({
      deletedFirestoreCount: 1,
      deletedRtdbOrdersCount: 1,
      deletedFoodPoolCount: 0,
      deletedChatsCount: 2,
      resetDriversCount: 1
    });
  });

  test('resets all orders, food pool, orphan chats, and busy drivers when scope is all', async () => {
    const res = await resetOrdersByScope({
      dbFirestore: {},
      realDb: {},
      scope: 'all',
      niagaOrders: [{ id: 'n1', status: 'pending' }, { id: 'n2', status: 'verified', driverId: 'drv1' }],
      marketplaceOrders: [{ id: 'm1', status: 'completed' }],
      foodPoolOrders: [{ id: 'f1' }],
      niagaChatIds: ['n1', 'orphan-1'],
      driversLocations: { drv1: { status: 'busy' } }
    });

    expect(mockBatch.delete).toHaveBeenCalledTimes(2);
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        'orders/m1': null,
        'food_delivery_pool/m1': null,
        'food_delivery_pool/f1': null,
        'niagago_chats/n1': null,
        'niagago_chats/n2': null,
        'niagago_chats/m1': null,
        'niagago_chats/orphan-1': null,
        'drivers_locations/drv1/status': 'standby'
      })
    );
    expect(res.deletedFirestoreCount).toBe(2);
    expect(res.deletedRtdbOrdersCount).toBe(1);
    expect(res.deletedFoodPoolCount).toBe(1);
    expect(res.resetDriversCount).toBe(1);
  });

  test('deletes single NiagaGo order and resets driver standby if no active order remains', async () => {
    await deleteSingleAdminOrder({
      dbFirestore: {},
      realDb: {},
      record: { id: 'n2', source: 'niagago', driverId: 'drv1' },
      remainingNiagaOrders: [{ id: 'n2', status: 'ongoing', driverId: 'drv1' }],
      driversLocations: { drv1: { status: 'busy' } }
    });

    expect(deleteDoc).toHaveBeenCalledWith({ col: 'ojek_orders', id: 'n2' });
    expect(update).toHaveBeenCalledWith(
      {},
      {
        'niagago_chats/n2': null,
        'drivers_locations/drv1/status': 'standby'
      }
    );
  });
});
