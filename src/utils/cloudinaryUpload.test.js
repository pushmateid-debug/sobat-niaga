import { uploadToCloudinary } from './cloudinaryUpload';
import { auth } from '../config/firebase';

jest.mock('../config/firebase', () => ({
  auth: {
    currentUser: null,
  },
}));

describe('uploadToCloudinary', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
    auth.currentUser = {
      uid: 'user-123',
      getIdToken: jest.fn().mockResolvedValue('firebase-id-token'),
    };
  });

  afterEach(() => {
    if (originalFetch) global.fetch = originalFetch;
    else delete global.fetch;
    jest.clearAllMocks();
  });

  test('uploads images through /api/image-upload with Firebase ID token and returns WebP URL', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/sobatniaga/products/abc.webp',
        format: 'webp',
      }),
    });

    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
    const url = await uploadToCloudinary(file, 'sobatniaga/products');

    expect(url).toBe('https://res.cloudinary.com/demo/image/upload/v1/sobatniaga/products/abc.webp');
    expect(auth.currentUser.getIdToken).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/image-upload',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer firebase-id-token' },
      })
    );
  });

  test('handles image files with empty MIME type (e.g., HEIC/AVIF blobs) without crashing', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/sobatniaga/profiles/avatar.webp',
        format: 'webp',
      }),
    });

    const file = new File([new Uint8Array([1, 2, 3])], 'avatar.heic', { type: '' });
    const url = await uploadToCloudinary(file, 'sobatniaga/profiles');

    expect(url).toContain('.webp');
    expect(global.fetch).toHaveBeenCalledWith('/api/image-upload', expect.any(Object));
  });

  test('rejects when server does not confirm webp output', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/sobatniaga/products/abc.png',
        format: 'png',
      }),
    });

    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
    await expect(uploadToCloudinary(file, 'sobatniaga/products')).rejects.toThrow('WebP');
  });

  test('requires an authenticated Firebase user before uploading', async () => {
    auth.currentUser = null;
    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });

    await expect(uploadToCloudinary(file, 'sobatniaga/products')).rejects.toThrow('login');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('routes video uploads through /api/cloudinary-signature', async () => {
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          cloudName: 'demo',
          apiKey: 'key',
          timestamp: 123456,
          signature: 'sig',
          folder: 'sobatniaga/products',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          secure_url: 'https://res.cloudinary.com/demo/video/upload/v1/sobatniaga/products/clip.mp4',
        }),
      });

    const videoFile = new File([new Uint8Array([1, 2, 3])], 'clip.mp4', { type: 'video/mp4' });
    const url = await uploadToCloudinary(videoFile, 'sobatniaga/products');

    expect(url).toBe('https://res.cloudinary.com/demo/video/upload/v1/sobatniaga/products/clip.mp4');
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      '/api/cloudinary-signature',
      expect.objectContaining({ method: 'POST' })
    );
  });
});
