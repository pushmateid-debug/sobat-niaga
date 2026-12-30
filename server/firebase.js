const { getApps, initializeApp, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

function parseServiceAccount(raw) {
  let text = String(raw || '').trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim();
  }
  if (text && !text.startsWith('{')) {
    try {
      text = Buffer.from(text, 'base64').toString('utf8').trim();
    } catch {
      // Keep original text for JSON.parse error reporting.
    }
  }
  const parsed = JSON.parse(text);
  if (parsed && typeof parsed.private_key === 'string') {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  return parsed;
}

function initializeFirebase() {
  if (getApps().length) return;
  const account = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!account || !databaseURL) throw new Error('Firebase server configuration is missing.');
  initializeApp({ credential: cert(parseServiceAccount(account)), databaseURL: String(databaseURL).trim() });
}

class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function parseRequestBody(body) {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      throw new AppError('invalid-argument', 'Format permintaan tidak valid.');
    }
  }
  return typeof body === 'object' ? body : {};
}

async function handleApi(req, res, action) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak tersedia.' });
  try {
    initializeFirebase();
    const authHeader = String(req.headers.authorization || req.headers.Authorization || '');
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = tokenMatch ? tokenMatch[1].trim() : '';
    if (!token) throw new AppError('unauthenticated', 'Silakan login terlebih dahulu.');
    const decoded = await getAuth().verifyIdToken(token);
    const data = await action({ auth: { uid: decoded.uid, token: decoded }, data: parseRequestBody(req.body) });
    return res.status(200).json(data);
  } catch (error) {
    const statuses = {
      'invalid-argument': 400,
      'failed-precondition': 409,
      unauthenticated: 401,
      'permission-denied': 403,
      'not-found': 404,
      aborted: 409
    };
    const code = String(error?.code || '');
    const status = statuses[code] || (code.startsWith('auth/') ? 401 : 500);
    if (status === 500) console.error('API request failed:', code, error?.message || error);
    const detail = code ? ` [${code}]` : (error?.message ? `: ${String(error.message).slice(0, 120)}` : '');
    return res.status(status).json({ error: status === 500 ? `Layanan belum tersedia${detail}. Coba lagi.` : error.message });
  }
}

module.exports = { initializeFirebase, db: getDatabase, store: getFirestore, AppError, handleApi };
