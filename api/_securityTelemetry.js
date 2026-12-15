const crypto = require('crypto');

const MAX_IN_MEMORY_EVENTS = 200;
const eventBuffer = [];

const getClientIp = (request) => {
  const forwarded = request?.headers?.['x-forwarded-for'] || request?.headers?.['x-real-ip'] || '';
  const raw = Array.isArray(forwarded) ? forwarded[0] : String(forwarded).split(',')[0].trim();
  return raw || request?.socket?.remoteAddress || 'unknown';
};

const hashIdentifier = (value) => {
  if (!value || value === 'unknown') return 'unknown';
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
};

const sanitizeSnippet = (text) => String(text || '')
  .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
  .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 220);

const recordSecurityEvent = ({
  request,
  type,
  severity = 'Medium',
  endpoint,
  actorUid = null,
  actorEmail = null,
  evidence = '',
  actionTaken = 'Diblokir oleh validasi server',
}) => {
  const ip = getClientIp(request);
  const entry = {
    id: `srv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    source: 'server-api',
    type: String(type || 'security_event'),
    severity,
    endpoint: String(endpoint || '/api'),
    actorUid: actorUid || null,
    actorLabel: actorEmail ? String(actorEmail).slice(0, 80) : (actorUid ? `uid:${actorUid.slice(0, 10)}` : `ip:${hashIdentifier(ip)}`),
    sourceIpHash: hashIdentifier(ip),
    sourceIpMasked: ip === 'unknown' ? 'tidak tersedia' : ip.replace(/(\d+\.\d+)\.\d+\.\d+/, '$1.x.x'),
    evidence: sanitizeSnippet(evidence),
    actionTaken: String(actionTaken),
    timestamp: Date.now(),
    verified: true,
  };
  eventBuffer.unshift(entry);
  if (eventBuffer.length > MAX_IN_MEMORY_EVENTS) {
    eventBuffer.length = MAX_IN_MEMORY_EVENTS;
  }
  return entry;
};

const getServerTelemetryEvents = () => [...eventBuffer];

const FIREBASE_DATABASE_URL = 'https://sobatniaga-default-rtdb.asia-southeast1.firebasedatabase.app';
let blocklistCache = { at: 0, map: new Map() };

// Daftar blokir dibaca server dari RTDB (node security_blocklist,
// read publik untuk server, tulis hanya admin). Di-cache 60 detik;
// jika rules belum ter-deploy / fetch gagal, cache terakhir dipakai
// (fail-open) agar layanan AI tidak ikut mati saat database bermasalah.
const getActiveBlocklist = async () => {
  const now = Date.now();
  if (blocklistCache.map.size && now - blocklistCache.at < 60000) return blocklistCache.map;
  try {
    const res = await fetch(`${FIREBASE_DATABASE_URL}/security_blocklist.json`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const map = new Map();
    if (data && typeof data === 'object') {
      Object.entries(data).forEach(([uid, entry]) => {
        if (entry && (!entry.expiresAt || entry.expiresAt > now)) map.set(uid, entry);
      });
    }
    blocklistCache = { at: now, map };
    return map;
  } catch {
    return blocklistCache.map;
  }
};

const isActorBlocked = async (uid) => {
  if (!uid) return null;
  const map = await getActiveBlocklist();
  return map.get(uid) || null;
};

module.exports = {
  getClientIp,
  sanitizeSnippet,
  recordSecurityEvent,
  getServerTelemetryEvents,
  getActiveBlocklist,
  isActorBlocked,
};
