const { getApps, initializeApp, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

function initializeFirebase() {
  if (getApps().length) return;
  const account = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!account || !databaseURL) throw new Error('Firebase server configuration is missing.');
  initializeApp({ credential: cert(JSON.parse(account)), databaseURL });
}

class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function handleApi(req, res, action) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak tersedia.' });
  try {
    initializeFirebase();
    const token = String(req.headers.authorization || '').replace(/^Bearer /i, '');
    if (!token) throw new AppError('unauthenticated', 'Silakan login terlebih dahulu.');
    const decoded = await getAuth().verifyIdToken(token);
    const data = await action({ auth: { uid: decoded.uid, token: decoded }, data: req.body || {} });
    return res.status(200).json(data);
  } catch (error) {
    const statuses = { 'invalid-argument': 400, 'failed-precondition': 409, unauthenticated: 401,
      'permission-denied': 403, 'not-found': 404, aborted: 409 };
    const status = statuses[error.code] || (String(error.code || '').startsWith('auth/') ? 401 : 500);
    if (status === 500) console.error('API request failed:', error.message);
    return res.status(status).json({ error: status === 500 ? 'Layanan belum tersedia. Coba lagi.' : error.message });
  }
}

module.exports = { initializeFirebase, db: getDatabase, store: getFirestore, AppError, handleApi };
