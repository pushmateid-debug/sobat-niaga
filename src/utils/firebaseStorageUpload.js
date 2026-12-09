import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { optimizeImageToWebp } from './imageOptimizer';

export const MAX_STORAGE_IMAGE_BYTES = 2 * 1024 * 1024;

const generateUuidFilename = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${crypto.randomUUID()}.webp`;
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `${Date.now()}-${randomPart}.webp`;
};

/**
 * Mengoptimasi gambar ke WebP di browser lalu mengunggahnya ke Firebase Storage
 * dengan metadata contentType yang dipaksa menjadi image/webp dan batas ukuran 2 MB.
 */
export const uploadImageToFirebaseStorage = async ({
  storage,
  folderPath,
  file,
  customMetadata = {},
  onStatusChange,
}) => {
  if (!storage) throw new Error('Firebase Storage belum tersedia.');
  if (!folderPath) throw new Error('Path folder penyimpanan tidak boleh kosong.');

  const optimizedFile = await optimizeImageToWebp(file, {
    maxWidth: 1200,
    quality: 0.8,
    onStatusChange,
  });

  if (optimizedFile.type !== 'image/webp') {
    throw new Error('Browser tidak mendukung konversi ke WebP. Coba browser lain.');
  }
  if (optimizedFile.size > MAX_STORAGE_IMAGE_BYTES) {
    throw new Error('Ukuran gambar setelah optimasi masih melebihi batas 2 MB.');
  }

  const normalizedFolder = String(folderPath).replace(/^\/+|\/+$/g, '');
  const storagePath = `${normalizedFolder}/${generateUuidFilename()}`;
  const targetRef = storageRef(storage, storagePath);

  if (typeof onStatusChange === 'function') onStatusChange('uploading');
  try {
    await uploadBytes(targetRef, optimizedFile, {
      contentType: 'image/webp',
      customMetadata,
    });
    const url = await getDownloadURL(targetRef);
    return { url, path: storagePath, contentType: 'image/webp' };
  } finally {
    if (typeof onStatusChange === 'function') onStatusChange('idle');
  }
};
