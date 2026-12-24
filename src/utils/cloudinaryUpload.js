import { auth } from '../config/firebase';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DIRECT_IMAGE_TYPES = new Set([...ALLOWED_IMAGE_TYPES, 'image/heic', 'image/heif', 'image/avif']);
const MAX_DIRECT_UPLOAD_BYTES = 9 * 1024 * 1024;
const MAX_SERVER_UPLOAD_BYTES = 10 * 1024 * 1024;

const assertHttpsUrlString = (value) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('Server upload mengembalikan URL yang tidak valid.');
  }
  const url = value.trim();
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Server upload mengembalikan URL yang tidak valid.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new Error('Server upload mengembalikan URL yang tidak valid.');
  }
  return url;
};

const validateImageFile = (file, allowExtendedFormats = false) => {
  const allowedTypes = allowExtendedFormats ? ALLOWED_DIRECT_IMAGE_TYPES : ALLOWED_IMAGE_TYPES;
  const extensionAllowed = allowExtendedFormats && /\.(heic|heif|avif)$/i.test(file?.name || '');
  if (!allowedTypes.has(String(file?.type || '').toLowerCase()) && !extensionAllowed) {
    throw new Error(allowExtendedFormats
      ? 'Pilih gambar JPG, PNG, WebP, HEIC, HEIF, atau AVIF.'
      : 'Pilih gambar JPG, JPEG, PNG, atau WebP.');
  }
  return file;
};

const resizeOversizedImage = (file) => new Promise((resolve, reject) => {
  const image = new Image();
  const objectUrl = URL.createObjectURL(file);
  image.onload = () => {
    URL.revokeObjectURL(objectUrl);
    if (image.width * image.height > 25_000_000) {
      return reject(new Error('Resolusi gambar melebihi batas aman 25 megapiksel.'));
    }
    const scale = Math.min(1, 1920 / image.width, 1920 / image.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return reject(new Error('Browser tidak dapat menyiapkan gambar berukuran besar.'));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encodeAtQuality = (qualities, index = 0) => {
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('Gambar berukuran besar gagal disiapkan.'));
        const preparedFile = new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'image'}.webp`, { type: 'image/webp' });
        if (preparedFile.size > MAX_SERVER_UPLOAD_BYTES && index < qualities.length - 1) {
          encodeAtQuality(qualities, index + 1);
          return;
        }
        if (preparedFile.size > MAX_SERVER_UPLOAD_BYTES) {
          return reject(new Error('Gambar terlalu besar untuk dikirim. Coba pilih foto dengan resolusi lebih rendah.'));
        }
        resolve(preparedFile);
      }, 'image/webp', qualities[index]);
    };
    encodeAtQuality([0.95, 0.9, 0.85]);
  };
  image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('File gambar tidak dapat dibuka.')); };
  image.src = objectUrl;
});

export const uploadToCloudinary = async (file, folder, resourceType, options = {}) => {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan login kembali sebelum mengunggah gambar.');
  }

  const isVideo = Boolean(file?.type?.startsWith('video/'))
    || (!file?.type && /\.(mp4|webm|mov|avi)$/i.test(file?.name || ''));
  const resolvedResourceType = resourceType || (isVideo ? 'video' : 'image');
  const token = await user.getIdToken();

  if (resolvedResourceType === 'image' && !options.directUpload) {
    // Kirim sumber asli tanpa kompresi canvas. Server memvalidasi byte lalu
    // mengubahnya satu kali dengan sharp agar detail tidak hilang akibat
    // kompresi WebP berulang di browser dan server.
    options.onOptimizing?.(true);
    try {
      const validatedFile = options.skipOptimize ? file : validateImageFile(file);
      // Keep normal uploads untouched so Sharp performs the only lossy encode.
      // Very large originals are resized at high quality to stay within the API
      // request limit while retaining enough pixels for product detail images.
      const sourceFile = !options.skipOptimize && validatedFile.size > MAX_DIRECT_UPLOAD_BYTES
        ? await resizeOversizedImage(validatedFile)
        : validatedFile;
      const formData = new FormData();
      formData.append('file', sourceFile, sourceFile.name);
      formData.append('folder', folder);
      const uploadResponse = await fetch('/api/image-upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const uploadData = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok) {
        throw new Error(uploadData.error || 'Tidak dapat mengunggah gambar.');
      }
      if (!uploadData.secure_url || uploadData.format !== 'webp') {
        throw new Error('Server tidak mengembalikan gambar WebP yang valid.');
      }
      // URL langsung dari server disimpan ke database dan digunakan oleh UI.
      return assertHttpsUrlString(uploadData.secure_url);
    } finally {
      options.onOptimizing?.(false);
    }
  }

  const uploadFile = resolvedResourceType === 'image' ? validateImageFile(file, options.directUpload) : file;

  const signatureResponse = await fetch('/api/cloudinary-signature', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ folder, resourceType: resolvedResourceType }),
  });
  const signatureData = await signatureResponse.json().catch(() => ({}));

  if (!signatureResponse.ok) {
    throw new Error(signatureData.error || 'Tidak dapat menyiapkan upload gambar.');
  }

  const formData = new FormData();
  formData.append('file', uploadFile, uploadFile.name || 'image');
  formData.append('api_key', signatureData.apiKey);
  formData.append('timestamp', signatureData.timestamp);
  formData.append('signature', signatureData.signature);
  formData.append('folder', signatureData.folder);

  const uploadResponse = await fetch(
    `https://api.cloudinary.com/v1_1/${signatureData.cloudName}/${resolvedResourceType}/upload`,
    { method: 'POST', body: formData }
  );
  const uploadData = await uploadResponse.json().catch(() => ({}));

  if (!uploadResponse.ok) {
    throw new Error(uploadData.error?.message || 'Cloudinary gagal menerima gambar.');
  }
  if (!uploadData.secure_url) {
    throw new Error('Cloudinary tidak mengembalikan URL gambar.');
  }

  const secureUrl = assertHttpsUrlString(uploadData.secure_url);
  return options.autoFormat && resolvedResourceType === 'image'
    ? secureUrl.replace('/image/upload/', '/image/upload/f_auto,q_auto/')
    : secureUrl;
};
