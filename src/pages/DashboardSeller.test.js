import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { onValue } from 'firebase/database';
import { onSnapshot } from 'firebase/firestore';
import DashboardSeller from './DashboardSeller';
import { ThemeProvider } from '../context/ThemeContext';

jest.mock('firebase/database', () => ({
  getDatabase: jest.fn(() => ({})),
  ref: jest.fn(() => ({})),
  query: jest.fn((r) => r),
  orderByChild: jest.fn(() => ({})),
  equalTo: jest.fn(() => ({})),
  onValue: jest.fn(() => () => {}),
  get: jest.fn(() => Promise.resolve({ exists: () => false })),
  set: jest.fn(() => Promise.resolve()),
  push: jest.fn(() => Promise.resolve()),
  remove: jest.fn(() => Promise.resolve()),
  update: jest.fn(() => Promise.resolve()),
  serverTimestamp: jest.fn(() => 0),
}));

jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(() => ({})),
  doc: jest.fn(() => ({})),
  getDoc: jest.fn(() => Promise.resolve({ exists: () => false })),
  updateDoc: jest.fn(() => Promise.resolve()),
  collection: jest.fn(() => ({})),
  query: jest.fn(() => ({})),
  where: jest.fn(() => ({})),
  onSnapshot: jest.fn(() => () => {}),
  addDoc: jest.fn(() => Promise.resolve()),
  serverTimestamp: jest.fn(() => 0),
}));

jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(() => ({})),
  httpsCallable: jest.fn(() => jest.fn()),
}));

jest.mock('../config/firebase', () => ({
  db: {},
  dbFirestore: {},
  functions: {},
  auth: {},
}));

jest.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="mock-chart" />,
}));

jest.mock('html5-qrcode', () => ({
  Html5QrcodeScanner: jest.fn(),
}));

jest.mock('canvas-confetti', () => jest.fn());
jest.mock('sweetalert2', () => ({ fire: jest.fn() }));

jest.mock('../components/NiagaLiveStudio', () => function MockLiveStudio() {
  return <div data-testid="mock-live-studio" />;
});

describe('DashboardSeller rendering safety', () => {
  let container = null;
  let root = null;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    onValue.mockImplementation(() => () => {});
    onSnapshot.mockImplementation(() => () => {});
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    container = null;
    root = null;
  });

  test('renders safely when user is null without throwing TypeError', () => {
    act(() => {
      root.render(
        <ThemeProvider>
          <DashboardSeller user={null} onBack={jest.fn()} onViewInbox={jest.fn()} />
        </ThemeProvider>
      );
    });

    expect(container.textContent).toContain('Verifikasi Data Seller');
  });

  test('renders pending verification view without crashing on Clock or broken JSX', () => {
    onValue.mockImplementation((_ref, cb) => {
      cb({
        exists: () => true,
        val: () => ({
          balance: 0,
          sellerInfo: {
            isVerifiedSeller: false,
            verificationStatus: 'pending',
            storeName: 'Toko Uji',
          },
        }),
      });
      return () => {};
    });

    act(() => {
      root.render(
        <ThemeProvider>
          <DashboardSeller user={{ uid: 'seller-1' }} onBack={jest.fn()} onViewInbox={jest.fn()} />
        </ThemeProvider>
      );
    });

    expect(container.textContent).toContain('Menunggu Verifikasi Admin');
    expect(container.textContent).not.toContain('verificationStatus');
  });

  test('renders verified seller dashboard safely even with sparse null order items', () => {
    let callIndex = 0;
    onValue.mockImplementation((_ref, cb) => {
      const idx = callIndex++;
      if (idx === 0) {
        cb({
          exists: () => true,
          val: () => ({
            balance: 50000,
            sellerInfo: {
              isVerifiedSeller: true,
              storeName: 'Toko Sukses',
            },
          }),
        });
      } else if (idx === 4) {
        cb({
          exists: () => true,
          val: () => ({
            order1: {
              buyerId: 'buyer-1',
              buyerName: 'Budi',
              status: 'processed',
              createdAt: '2026-12-18T10:00:00Z',
              items: [null, { sellerId: 'seller-1', name: 'Produk A', price: 15000, quantity: 2 }],
            },
          }),
        });
      }
      return () => {};
    });

    act(() => {
      root.render(
        <ThemeProvider>
          <DashboardSeller user={{ uid: 'seller-1' }} onBack={jest.fn()} onViewInbox={jest.fn()} />
        </ThemeProvider>
      );
    });

    expect(container.textContent).toContain('Toko Sukses');
    expect(container.textContent).toContain('Saldo Virtual (Rekber)');
  });
});
