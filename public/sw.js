// Service Worker untuk Sobat Niaga - Offline-First & Aggressive Caching (Spotify-style)
// PENTING: naikkan CACHE_NAME setiap rilis agar cache lama terhapus saat SW
// baru aktif. Tanpa bump versi, user terjebak di JS/HTML lama selamanya.
const CACHE_NAME = 'sobatniaga-cache-v8';
const IMAGE_CACHE_NAME = 'sobatniaga-images-v4';

// Aset statis inti yang dicache saat install
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/favicon.png',
  '/icon-192x192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('Gagal cache beberapa aset statis saat install:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME && name !== IMAGE_CACHE_NAME) {
            return caches.delete(name);
          }
          return undefined;
        })
      );
    })
  );
  self.clients.claim();
});

// Real-time Firestore listener for favicon/branding updates
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'FAVICON_UPDATED') {
    const newUrl = event.data.url;
    const cacheBust = '?v=' + Date.now();
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      clients.forEach((client) => {
        client.postMessage({ type: 'UPDATE_FAVICON', url: newUrl + cacheBust });
      });
    });
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Jangan intercept request lintas domain (mis. gambar Cloudinary / avatar
  // Google di lh3.googleusercontent.com). fetch() dari Service Worker tunduk
  // pada directive CSP connect-src, bukan img-src — kalau dicegat di sini,
  // request akan ditolak CSP dan gambar tampil broken. Biarkan browser
  // memuat gambar eksternal langsung secara native lewat <img> (img-src).
  if (url.origin !== self.location.origin) return;

  // Jangan intercept endpoint API serverless, manifest dinamis, Firebase RTDB/Firestore, atau alur Auth/OAuth
  if (
    (url.origin === self.location.origin && (url.pathname.startsWith('/api/') || url.pathname === '/manifest.json' || url.pathname === '/favicon.ico')) ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('firebasedatabase.app') ||
    url.hostname.includes('firebaseapp.com') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('apis.google.com') ||
    url.hostname.includes('accounts.google.com')
  ) {
    return;
  }

  // Strategi Cache First untuk Gambar (Cloudinary, Firebase Storage, Placeholder, Unsplash)
  const isImage = 
    request.destination === 'image' || 
    url.pathname.match(/\.(png|jpg|jpeg|svg|webp|gif|ico)$/i) ||
    url.hostname.includes('cloudinary.com') ||
    url.hostname.includes('firebasestorage.app') ||
    url.hostname.includes('firebasestorage.googleapis.com');

  if (isImage) {
    event.respondWith(
      caches.open(IMAGE_CACHE_NAME).then(async (cache) => {
        const cachedResponse = await cache.match(request);
        if (cachedResponse) {
          // Sajikan dari cache segera (Instant display seperti Spotify)
          // Sekaligus coba revalidate di background bila online
          fetch(request).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(request, networkResponse.clone());
            }
          }).catch(() => {});
          return cachedResponse;
        }

        // Jika belum ada di cache, ambil dari network dan simpan
        return fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => {
            // Jika offline dan gambar gagal, fallback ke cached response jika ada
            return cachedResponse || new Response('', { status: 408, headers: { 'Content-Type': 'image/svg+xml' } });
          });
      })
    );
    return;
  }

  // Navigasi (memuat halaman/index.html): NETWORK-FIRST agar deploy baru
  // langsung kepakai. Cache hanya fallback saat offline — stale-while-
  // revalidate untuk HTML membuat user melihat build lama berulang kali.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', responseClone));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('/index.html')) || (await cache.match(request));
        })
    );
    return;
  }

  // Strategi Stale-While-Revalidate untuk berkas app (JS, CSS, HTML)
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(request);
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      // Kembalikan versi cache instan jika tersedia, atau tunggu network
      return cachedResponse || fetchPromise;
    })
  );
});
