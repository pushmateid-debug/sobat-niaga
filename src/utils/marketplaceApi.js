import { auth } from '../config/firebase';

export async function marketplaceApi(action, data = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan login terlebih dahulu.');
  const token = await user.getIdToken();
  const response = await fetch('/api/marketplace', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ ...data, action })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Layanan belum tersedia. Coba lagi.');
  return result;
}
