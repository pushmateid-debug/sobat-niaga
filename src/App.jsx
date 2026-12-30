import React, { Component, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Home from './pages/Home';
import ProductDetailPage from './pages/ProductDetailPage';
import PublicPreview from './pages/PublicPreview';
import Login from './pages/Login';
import { db } from './config/firebase';
import { initGlobalSecurityTelemetry } from './utils/securityTelemetry';
import { ref, onValue } from 'firebase/database';
import { WifiOff } from 'lucide-react';
import { pwaInstall, isIOSDevice, isStandaloneMode, isInAppBrowser } from './utils/pwaInstall';

const FALLBACK_FAVICON = '/favicon.png';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: String(error?.message || '').slice(0, 180) };
  }

  componentDidCatch(error) {
    console.error('Trengdi rendering error:', error);
    const msg = String(error?.message || '');
    const isChunkError = error?.name === 'ChunkLoadError' || /Loading chunk .* failed|Failed to fetch dynamically imported module/i.test(msg);
    if (isChunkError && typeof window !== 'undefined') {
      const key = 'trengdi_chunk_reload_at';
      const lastReload = Number(window.sessionStorage.getItem(key) || 0);
      if (Date.now() - lastReload > 15000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#f8fafc', color: '#334155', fontFamily: 'sans-serif' }}>
          <div style={{ maxWidth: 440, textAlign: 'center' }}>
            <h2 style={{ marginBottom: 8 }}>Halaman tidak dapat ditampilkan</h2>
            <p style={{ marginBottom: 12, color: '#64748b' }}>Terjadi kendala saat memuat tampilan. Silakan muat ulang halaman atau kembali ke beranda.</p>
            {this.state.errorMessage && (
              <p style={{ marginBottom: 18, fontSize: 12, color: '#94a3b8', wordBreak: 'break-word' }}>{this.state.errorMessage}</p>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button type="button" onClick={() => window.location.reload()} style={{ border: '1px solid #cbd5e1', borderRadius: 12, padding: '12px 18px', background: 'white', color: '#334155', fontWeight: 700, cursor: 'pointer' }}>Muat Ulang</button>
              <button type="button" onClick={() => window.location.assign('/')} style={{ border: 0, borderRadius: 12, padding: '12px 18px', background: '#0284c7', color: 'white', fontWeight: 700, cursor: 'pointer' }}>Ke Beranda</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Setup PWA Install (root level): tangkap beforeinstallprompt & appinstalled
  useEffect(() => {
    // Inisialisasi state awal (standalone mode saat ini)
    pwaInstall.setStandalone(isStandaloneMode());

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e) => pwaInstall.setStandalone(e.matches);
    if (typeof standaloneQuery.addEventListener === 'function') {
      standaloneQuery.addEventListener('change', handleDisplayModeChange);
    } else if (typeof standaloneQuery.addListener === 'function') {
      standaloneQuery.addListener(handleDisplayModeChange);
    }

    return () => {
      if (typeof standaloneQuery.removeEventListener === 'function') {
        standaloneQuery.removeEventListener('change', handleDisplayModeChange);
      } else if (typeof standaloneQuery.removeListener === 'function') {
        standaloneQuery.removeListener(handleDisplayModeChange);
      }
    };
  }, []);

  // Logic untuk update Favicon Browser secara Realtime dari admin/masterSettings
  useEffect(() => {
    const applyFaviconLinks = (finalUrl, { isFallback = false } = {}) => {
      document
        .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]')
        .forEach((existingLink) => existingLink.remove());

      const link = document.createElement('link');
      link.id = 'app-favicon';
      link.rel = 'icon';
      link.type = 'image/png';
      link.href = finalUrl;
      link.onerror = () => {
        console.error('Gagal memuat favicon di browser:', finalUrl);
        if (!isFallback) {
          setFallbackFavicon();
        }
      };

      const shortcutLink = document.createElement('link');
      shortcutLink.id = 'app-favicon-shortcut';
      shortcutLink.rel = 'shortcut icon';
      shortcutLink.type = 'image/png';
      shortcutLink.href = finalUrl;

      const appleLink = document.createElement('link');
      appleLink.id = 'app-favicon-apple';
      appleLink.rel = 'apple-touch-icon';
      appleLink.href = finalUrl;

      document.head.appendChild(link);
      document.head.appendChild(shortcutLink);
      document.head.appendChild(appleLink);
    };

    const updateFaviconLinks = (urlString) => {
      const cacheBust = '?v=' + Date.now();
      applyFaviconLinks(urlString + cacheBust, { isFallback: false });
    };

    const setFallbackFavicon = () => {
      const cacheBust = '?v=' + Date.now();
      applyFaviconLinks(FALLBACK_FAVICON + cacheBust, { isFallback: true });
    };

    // Real-time listener ke admin/masterSettings (Realtime Database, BUKAN Firestore)
    const faviconRef = ref(db, 'admin/masterSettings');
    const unsubscribe = onValue(faviconRef, (snapshot) => {
      const data = snapshot.exists() ? snapshot.val() : null;
      const faviconUrl = typeof data === 'object' && data !== null ? data.faviconUrl : data;
      if (!faviconUrl || typeof faviconUrl !== 'string') {
        setFallbackFavicon();
        return;
      }
      try {
        const parsedUrl = new URL(faviconUrl);
        if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.startsWith('res.cloudinary.com')) {
          console.error('URL favicon bukan domain Cloudinary HTTPS yang valid:', faviconUrl);
          setFallbackFavicon();
          return;
        }
        const cloudinaryPath = parsedUrl.pathname.match(/^\/([^/]+)\/image\/upload\/(.+)$/);
        if (cloudinaryPath) {
          const [, cloudName, publicId] = cloudinaryPath;
          const assetPath = publicId
            .replace(/^\/+/, '')
            .replace(/^(?:q_auto,f_auto|c_fill,w_256,h_256,r_max,f_png)\//, '');
          const newUrl = `https://res.cloudinary.com/${cloudName}/image/upload/c_fill,w_256,h_256,r_max,f_png/${assetPath}`;
          updateFaviconLinks(newUrl);
        } else {
          console.error('Path Cloudinary favicon tidak sesuai format:', parsedUrl.pathname);
          setFallbackFavicon();
        }
      } catch (err) {
        console.error('Gagal mem-parsing URL favicon:', faviconUrl, err);
        setFallbackFavicon();
      }
    }, (error) => {
      console.error('Gagal memuat favicon dari Firebase Realtime Database:', error);
      setFallbackFavicon();
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // Telemetri keamanan global: error runtime & promise rejection dilaporkan
  // ke security_event_reports untuk dikorelasikan di Admin Security Assistant.
  useEffect(() => {
    initGlobalSecurityTelemetry();
  }, []);

  // Monitor Status Internet (Realtime)
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <AppErrorBoundary>
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {isOffline && (
          <div className="fixed top-0 left-0 right-0 z-[9999] bg-red-500 text-white text-xs font-bold text-center py-2 flex items-center justify-center gap-2 shadow-md animate-in slide-in-from-top-2">
            <WifiOff size={16} /> Koneksi Terputus. Cek internet kamu ya!
          </div>
        )}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/product/:id" element={<ProductDetailPage />} />
          <Route path="/demo" element={<PublicPreview />} />
          <Route path="/demo/dashboard" element={<PublicPreview />} />
          <Route path="/fitur" element={<PublicPreview />} />
          <Route path="/tentang" element={<PublicPreview />} />
          <Route path="/topup" element={<Home initialView="topup" />} />
          <Route path="/food" element={<Home initialView="food" />} />
          <Route path="/skincare" element={<Home initialView="skincare" />} />
          <Route path="/fashion" element={<Home initialView="fashion" />} />
          <Route path="/jasa" element={<Home initialView="jasa" />} />
          <Route path="/cart" element={<Home initialView="cart" />} />
          <Route path="/profile" element={<Home initialView="profile" />} />
          <Route path="/dashboard-seller" element={<Home initialView="dashboard-seller" />} />
          <Route path="/address" element={<Home initialView="address" />} />
          <Route path="/payment" element={<Home initialView="payment" />} />
          <Route path="/history" element={<Home initialView="history" />} />
          <Route path="/admin" element={<Home initialView="admin-dashboard" />} />
          <Route path="/admin-dashboard" element={<Home initialView="admin-dashboard" />} />
          <Route path="/store-profile/:sellerId" element={<Home initialView="store-profile" />} />
          <Route path="/digital-center" element={<Home initialView="digital-center" />} />
          <Route path="/niagago" element={<Home initialView="niagago" />} />
          <Route path="/search-results" element={<Home initialView="search-results" />} />
          <Route path="/search" element={<Home initialView="search-page" />} />
          <Route path="/search-page" element={<Home initialView="search-page" />} />
          <Route path="/all-categories" element={<Home initialView="all-categories" />} />
          <Route path="/sobat-berbagi" element={<Home initialView="sobat-berbagi" />} />
          <Route path="/niaga-video" element={<Home initialView="niaga-video" />} />
          <Route path="/user-public-profile/:id" element={<Home initialView="user-public-profile" />} />
          <Route path="/seller-inbox" element={<Home initialView="seller-inbox" />} />
          <Route path="/chat" element={<Home initialView="chat" />} />
          <Route path="/account-menu" element={<Home initialView="account-menu" />} />
          <Route path="/about" element={<Home initialView="about" />} />
          <Route path="/terms" element={<Home initialView="terms" />} />
          <Route path="/privacy" element={<Home initialView="privacy" />} />
          <Route path="/refund" element={<Home initialView="refund" />} />
          <Route path="/help" element={<Home initialView="help" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AppErrorBoundary>
  );
}

export default App;
