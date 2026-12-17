const fs = require('fs');
const path = require('path');
const { fetchLatestFaviconParts, buildCloudinaryFaviconUrl } = require('./_faviconConfig');

const ALLOWED_SIZES = new Set([192, 512]);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const resolveSize = (request) => {
  let rawSize = request.query?.size;
  if (rawSize === undefined && typeof request.url === 'string') {
    try {
      rawSize = new URL(request.url, 'http://localhost').searchParams.get('size');
    } catch {
      rawSize = null;
    }
  }
  const parsed = Number.parseInt(String(rawSize || '192'), 10);
  return ALLOWED_SIZES.has(parsed) ? parsed : 192;
};

const sendPngBuffer = (request, response, buffer) => {
  response.statusCode = 200;
  response.setHeader('Content-Type', 'image/png');
  response.setHeader('Content-Length', String(buffer.length));
  response.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  if (request.method === 'HEAD') {
    return response.end();
  }
  return response.end(buffer);
};

const sendFallback = (request, response, size) => {
  const fallbackName = `icon-${size}x${size}.png`;
  const localPaths = [
    path.join(process.cwd(), 'public', fallbackName),
    path.join(process.cwd(), 'build', fallbackName),
  ];

  for (const filePath of localPaths) {
    try {
      if (fs.existsSync(filePath)) {
        const buffer = fs.readFileSync(filePath);
        if (buffer.length > 0) {
          return sendPngBuffer(request, response, buffer);
        }
      }
    } catch {
      // Lanjut ke fallback redirect jika file lokal tidak dapat dibaca
    }
  }

  response.statusCode = 302;
  response.setHeader('Location', `/${fallbackName}`);
  response.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  return response.end();
};

module.exports = async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).end();
  }

  const size = resolveSize(request);

  try {
    const parts = await fetchLatestFaviconParts();
    if (!parts) {
      return sendFallback(request, response, size);
    }

    const imageUrl = buildCloudinaryFaviconUrl(parts, size);
    const imageResponse = await fetch(imageUrl, {
      signal: AbortSignal.timeout(8000),
    });

    if (!imageResponse.ok) {
      console.error('Cloudinary favicon fetch failed with status:', imageResponse.status);
      return sendFallback(request, response, size);
    }

    const buffer = Buffer.from(await imageResponse.arrayBuffer());
    if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_MAGIC)) {
      console.error('Cloudinary favicon response was not a valid PNG');
      return sendFallback(request, response, size);
    }

    return sendPngBuffer(request, response, buffer);
  } catch (error) {
    console.error('Favicon proxy failed:', error.message);
    return sendFallback(request, response, size);
  }
};
