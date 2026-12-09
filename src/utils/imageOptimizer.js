export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_IMAGE_EXT_REGEX = /\.(jpe?g|png|webp)$/i;

export const SUPPORTED_IMAGE_FORMAT_MESSAGE =
  'Format tidak didukung. Gunakan gambar JPG, JPEG, PNG, atau WEBP.';

export const MAX_IMAGE_WIDTH = 1200;
export const DEFAULT_WEBP_QUALITY = 0.8;

let activeOptimizationCount = 0;
const listeners = new Set();

const notifyListeners = () => {
  const isOptimizing = activeOptimizationCount > 0;
  listeners.forEach((listener) => {
    try {
      listener(isOptimizing, activeOptimizationCount);
    } catch {
      // Ignore subscriber errors
    }
  });
};

export const subscribeImageOptimization = (listener) => {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  listener(activeOptimizationCount > 0, activeOptimizationCount);
  return () => {
    listeners.delete(listener);
  };
};

export const isSupportedImageFile = (file) => {
  if (!file) return false;
  const mime = String(file.type || '').toLowerCase().trim();
  if (mime) {
    return ALLOWED_IMAGE_MIME_TYPES.has(mime);
  }
  return ALLOWED_IMAGE_EXT_REGEX.test(file.name || '');
};

const getWebpFilename = (originalName) => {
  const base = String(originalName || 'image')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  return `${base || 'image'}.webp`;
};

const loadImageElement = (objectUrl) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('File gambar rusak atau tidak dapat dibaca.'));
    img.src = objectUrl;
  });

const canvasToWebpBlob = (canvas, quality) =>
  new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), 'image/webp', quality);
  });

/**
 * Mengonversi dan mengecilkan gambar (JPG, JPEG, PNG, WEBP) ke format .webp
 * di sisi browser menggunakan HTML5 Canvas sebelum dikirim ke server/storage.
 */
export const optimizeImageToWebp = async (
  file,
  { maxWidth = MAX_IMAGE_WIDTH, quality = DEFAULT_WEBP_QUALITY, onStatusChange } = {}
) => {
  if (!isSupportedImageFile(file)) {
    throw new Error(SUPPORTED_IMAGE_FORMAT_MESSAGE);
  }

  // Fallback aman untuk lingkungan non-browser (mis. unit test jsdom tanpa createObjectURL)
  if (
    typeof document === 'undefined'
    || typeof URL === 'undefined'
    || typeof URL.createObjectURL !== 'function'
  ) {
    return file;
  }

  activeOptimizationCount += 1;
  notifyListeners();
  if (typeof onStatusChange === 'function') onStatusChange('optimizing');

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;

    if (!naturalWidth || !naturalHeight) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    const targetWidth = naturalWidth > maxWidth ? maxWidth : naturalWidth;
    const targetHeight = Math.max(1, Math.round((naturalHeight * targetWidth) / naturalWidth));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return file;
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const webpBlob = await canvasToWebpBlob(canvas, quality);
    if (!webpBlob) {
      return file;
    }

    return new File([webpBlob], getWebpFilename(file.name), {
      type: 'image/webp',
      lastModified: Date.now(),
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
    activeOptimizationCount = Math.max(0, activeOptimizationCount - 1);
    notifyListeners();
    if (typeof onStatusChange === 'function') onStatusChange('idle');
  }
};
