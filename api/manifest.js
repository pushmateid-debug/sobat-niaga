const MANIFEST = {
  id: '/',
  short_name: 'SobatNiaga',
  name: 'SobatNiaga',
  icons: [
    {
      src: '/api/favicon?size=192',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/api/favicon?size=512',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/api/favicon?size=512',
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
};

module.exports = async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).end();
  }

  response.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-cache, must-revalidate');
  return response.status(200).send(JSON.stringify(MANIFEST, null, 2));
};
