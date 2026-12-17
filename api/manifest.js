const { fetchLatestFaviconParts, buildCloudinaryFaviconUrl } = require('./_faviconConfig');

const FALLBACK_ICON_192 = '/icon-192x192.png';
const FALLBACK_ICON_512 = '/icon-512x512.png';

const buildManifest = (icon192, icon512) => ({
  short_name: 'SobatNiaga',
  name: 'SobatNiaga',
  icons: [
    {
      src: icon192,
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: icon192,
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: icon512,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: icon512,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#ffffff',
  theme_color: '#0284c7',
});

module.exports = async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).end();
  }

  let icon192 = FALLBACK_ICON_192;
  let icon512 = FALLBACK_ICON_512;

  try {
    const parts = await fetchLatestFaviconParts();
    if (parts) {
      icon192 = buildCloudinaryFaviconUrl(parts, 192);
      icon512 = buildCloudinaryFaviconUrl(parts, 512);
    }
  } catch (error) {
    console.error('Dynamic manifest lookup failed:', error.message);
  }

  const manifest = buildManifest(icon192, icon512);
  response.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-cache, must-revalidate');
  return response.status(200).send(JSON.stringify(manifest, null, 2));
};
