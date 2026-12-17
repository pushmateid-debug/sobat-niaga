const { fetchLatestFaviconParts, buildCloudinaryFaviconUrl } = require('./_faviconConfig');

const FALLBACK_FAVICON = '/icon-192x192.png';

const redirectFavicon = (response, location) => {
  response.statusCode = 302;
  response.setHeader('Location', location);
  response.setHeader('Cache-Control', 'no-cache, must-revalidate');
  return response.end();
};

module.exports = async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).end();
  }

  try {
    const parts = await fetchLatestFaviconParts();
    if (!parts) {
      return redirectFavicon(response, FALLBACK_FAVICON);
    }

    return redirectFavicon(response, buildCloudinaryFaviconUrl(parts, 192));
  } catch (error) {
    console.error('Favicon lookup failed:', error.message);
    return redirectFavicon(response, FALLBACK_FAVICON);
  }
};
