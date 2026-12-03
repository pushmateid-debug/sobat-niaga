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

module.exports = {
  getClientIp,
  sanitizeSnippet,
  recordSecurityEvent,
  getServerTelemetryEvents,
};
