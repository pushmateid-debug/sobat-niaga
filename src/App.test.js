import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { onValue } from 'firebase/database';
import App from './App';
import { auth, db, messaging } from './config/firebase';

jest.mock('firebase/database', () => ({
  getDatabase: jest.fn(() => ({})),
  ref: jest.fn(() => ({})),
  onValue: jest.fn(() => () => {}),
}));

jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(() => ({})),
  GoogleAuthProvider: jest.fn(),
  setPersistence: jest.fn(() => Promise.resolve()),
  browserLocalPersistence: {},
}));

jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(() => ({})),
}));

jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(() => ({})),
}));

jest.mock('firebase/storage', () => ({
  getStorage: jest.fn(() => ({})),
}));

jest.mock('firebase/messaging', () => ({
  getMessaging: jest.fn(() => {
    throw new Error('messaging/unsupported-browser');
  }),
}));

jest.mock('./pages/Home', () => function MockHome({ initialView = 'home' }) {
  return <div data-testid="home-view">{initialView}</div>;
});

jest.mock('./pages/Login', () => function MockLogin() {
  return <div data-testid="login-view">login</div>;
});

jest.mock('./pages/ProductDetailPage', () => function MockProductDetailPage() {
  return <div data-testid="product-detail-view">product</div>;
});

jest.mock('./pages/PublicPreview', () => function MockPublicPreview() {
  return <div data-testid="public-preview-view">preview</div>;
});

describe('Firebase config and App routing integrity', () => {
  let container = null;
  let root = null;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    onValue.mockImplementation(() => () => {});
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

  test('initializes firebase safely when messaging is unsupported in browser', () => {
    expect(auth).toBeDefined();
    expect(db).toBeDefined();
    expect(messaging).toBeNull();
  });

  test.each([
    ['/', 'home-view', 'home'],
    ['/all-categories', 'home-view', 'all-categories'],
    ['/profile', 'home-view', 'profile'],
    ['/user-public-profile/uid123', 'home-view', 'user-public-profile'],
    ['/store-profile/seller123', 'home-view', 'store-profile'],
    ['/food', 'home-view', 'food'],
    ['/niagago', 'home-view', 'niagago'],
    ['/admin', 'home-view', 'admin-dashboard'],
    ['/admin-dashboard', 'home-view', 'admin-dashboard'],
    ['/cart', 'home-view', 'cart'],
    ['/login', 'login-view', 'login'],
    ['/product/prod-1', 'product-detail-view', 'product'],
    ['/demo', 'public-preview-view', 'preview'],
    ['/route-tidak-dikenal', 'home-view', 'home'],
  ])('renders %s without blank screen', (route, testId, expectedText) => {
    window.history.pushState({}, '', route);
    act(() => {
      root.render(<App />);
    });
    const el = container.querySelector(`[data-testid="${testId}"]`);
    expect(el).not.toBeNull();
    expect(el.textContent).toBe(expectedText);
  });
});
