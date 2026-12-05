import { auth } from '../config/firebase';

export const uploadToCloudinary = async (file, folder, resourceType) => {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan login kembali sebelum mengunggah gambar.');
  }

  const isVideo = Boolean(file?.type?.startsWith('video/'))
    || (!file?.type && /\.(mp4|webm|mov|avi)$/i.test(file?.name || ''));
  const resolvedResourceType = resourceType || (isVideo ? 'video' : 'image');
  const token = await user.getIdToken();

  if (resolvedResourceType === 'image') {
    const formData = new FormData();
    formData.append('file', file, file?.name || 'image');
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
    return uploadData.secure_url;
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

  return uploadData.secure_url;
};
