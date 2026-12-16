import { auth } from '../config/firebase';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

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

const optimizeImage = (file, onOptimizing) => new Promise((resolve, reject) => {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    reject(new Error('Pilih gambar JPG, JPEG, PNG, atau WebP.'));
    return;
  }
  const image = new Image();
  onOptimizing?.(true);
  const objectUrl = URL.createObjectURL(file);
  image.onload = () => {
    URL.revokeObjectURL(objectUrl);
    const scale = Math.min(1, 1200 / image.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      onOptimizing?.(false);
      reject(new Error('Browser tidak dapat mengoptimasi gambar ini.'));
      return;
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      onOptimizing?.(false);
      if (!blob) return reject(new Error('Gambar gagal dioptimasi.'));
      const sourceName = typeof file.name === 'string' ? file.name : 'image';
      resolve(new File([blob], `${sourceName.replace(/\.[^.]+$/, '') || 'image'}.webp`, { type: 'image/webp' }));
    }, 'image/webp', 0.8);
  };
  image.onerror = () => { URL.revokeObjectURL(objectUrl); onOptimizing?.(false); reject(new Error('File gambar tidak dapat dibuka.')); };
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

  if (resolvedResourceType === 'image') {
    // skipOptimize: file animasi (GIF/WebP animasi/APNG) dikirim apa adanya
    // agar semua frame & transparansinya utuh — canvas hanya mengambil
    // satu frame diam dan akan membunuh animasinya.
    const optimizedFile = options.skipOptimize ? file : await optimizeImage(file, options.onOptimizing);
    const formData = new FormData();
    formData.append('file', optimizedFile, optimizedFile.name);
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
    // Kembalikan string URL HTTPS penuh persis dari server — bukan objek,
    // bukan path relatif. URL inilah yang disimpan ke database dan dibaca
    // apa adanya oleh <img> di Admin/Home/Login/avatar.
    return assertHttpsUrlString(uploadData.secure_url);
  }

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
  formData.append('file', file);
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

  return assertHttpsUrlString(uploadData.secure_url);
};
