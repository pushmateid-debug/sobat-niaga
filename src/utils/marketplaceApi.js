import { auth } from '../config/firebase';

export async function marketplaceApi(action, data = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan login terlebih dahulu.');
  const callApi = async (forceRefresh = false) => {
    const token = await user.getIdToken(forceRefresh);
    return fetch('/api/marketplace', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer ' + token
      },
      body: JSON.stringify({ ...data, action })
    });
  };
  let response = await callApi(false);
  if (response.status === 401) {
    response = await callApi(true);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || result.message || 'Layanan belum tersedia. Coba lagi.');
  }
  return result;
}
