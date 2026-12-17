const FIREBASE_DATABASE_URL = (
  process.env.REACT_APP_FIREBASE_DATABASE_URL
  || process.env.FIREBASE_DATABASE_URL
  || 'https://sobatniaga-default-rtdb.asia-southeast1.firebasedatabase.app'
).replace(/\/+$/, '');

const fetchLatestFaviconParts = async () => {
  const response = await fetch(`${FIREBASE_DATABASE_URL}/admin/masterSettings/faviconUrl.json`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`Firebase RTDB status ${response.status}`);
  }

  const data = await response.json();
  const rawUrl = typeof data === 'object' && data !== null ? data.url || data.faviconUrl : data;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }

  const parsedUrl = new URL(rawUrl.trim());
  const cloudinaryPath = parsedUrl.pathname.match(/^\/([^/]+)\/image\/upload\/(.+)$/);
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'res.cloudinary.com' || !cloudinaryPath) {
    return null;
  }

  const [, cloudName, publicId] = cloudinaryPath;
  const assetPath = publicId
    .replace(/^\/+/, '')
    .replace(/^(?:q_auto,f_auto|c_fill,[^/]+)\//, '');

  if (!assetPath) {
    return null;
  }

  return { cloudName, assetPath };
};

const buildCloudinaryFaviconUrl = ({ cloudName, assetPath }, size) => (
  `https://res.cloudinary.com/${cloudName}/image/upload/c_fill,w_${size},h_${size},f_png/${assetPath}`
);

module.exports = {
  FIREBASE_DATABASE_URL,
  fetchLatestFaviconParts,
  buildCloudinaryFaviconUrl,
};
