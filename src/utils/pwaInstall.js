// State global PWA install (beforeinstallprompt, standalone mode, appinstalled)
// Dijaga agar bisa dipakai dari root App.jsx dan komponen lain (mis. halaman Profil).

let deferredPrompt = null;
let isStandalone = false;
let isAppInstalled = false;
let listenersInitialized = false;
const listeners = new Set();

const notify = () => {
  listeners.forEach((listener) => {
    try { listener(); } catch { /* listener error tidak kritis */ }
  });
};

export const pwaInstall = {
  initialize() {
    if (listenersInitialized || typeof window === 'undefined') return;
    listenersInitialized = true;
    window.addEventListener('beforeinstallprompt', (event) => pwaInstall.capturePrompt(event));
    window.addEventListener('appinstalled', () => pwaInstall.markInstalled());
  },
  getDeferredPrompt() {
    return deferredPrompt;
  },
  getIsStandalone() {
    return isStandalone;
  },
  getIsAppInstalled() {
    return isAppInstalled;
  },
  onChange(listener) {
    listeners.add(listener);
    listener();
    return () => { listeners.delete(listener); };
  },
  capturePrompt(event) {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  },
  markInstalled() {
    deferredPrompt = null;
    isAppInstalled = true;
    notify();
  },
  setStandalone(value) {
    isStandalone = value;
    notify();
  },
  async triggerInstall() {
    if (!deferredPrompt) return null;
    const prompt = deferredPrompt;
    deferredPrompt = null;
    notify();
    await prompt.prompt();
    return prompt.userChoice || null;
  },
};

// Deteksi perangkat iOS (iPhone/iPad Safari)
export const isIOSDevice = () => {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
};

// Deteksi apakah sedang berjalan di mode standalone (PWA terpasang)
export const isStandaloneMode = () => {
  if (typeof window === 'undefined') return false;
  return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
};

// Deteksi apakah sedang dibuka di in-app browser (WhatsApp, Instagram, dsb)
export const isInAppBrowser = () => {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  if (isStandaloneMode()) return false;
  const ua = navigator.userAgent;
  return /WhatsApp|instagram|FBAN|FBAV|Line\//.test(ua);
};
