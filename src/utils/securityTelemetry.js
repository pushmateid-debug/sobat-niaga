import { auth, db } from '../config/firebase';
import { push, ref } from 'firebase/database';

const sanitizeSnippet = (text) => String(text || '')
  .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
  .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 180);

const recentReports = new Map();

export const reportClientSecurityEvent = async ({
  type,
  severity = 'Medium',
  endpoint = '/app',
  evidence = '',
  actionTaken = 'Diblokir oleh validasi client',
}) => {
  try {
    const dedupeKey = `${type}|${endpoint}|${sanitizeSnippet(evidence).slice(0, 80)}`;
    const nowTs = Date.now();
    if (recentReports.has(dedupeKey) && nowTs - recentReports.get(dedupeKey) < 30000) return false;
    recentReports.set(dedupeKey, nowTs);
    const user = auth.currentUser;
    if (!user?.uid) return false;
    await push(ref(db, 'security_event_reports'), {
      type: String(type || 'client_security_event').slice(0, 80),
      severity: ['Critical', 'High', 'Medium', 'Low'].includes(severity) ? severity : 'Medium',
      endpoint: String(endpoint || '/app').slice(0, 120),
      actorUid: user.uid,
      actorLabel: user.email ? String(user.email).slice(0, 80) : `uid:${user.uid.slice(0, 10)}`,
      evidence: sanitizeSnippet(evidence),
      actionTaken: String(actionTaken).slice(0, 120),
      source: 'client-guard',
      timestamp: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
};

// Telemetri global: error runtime & promise rejection di seluruh aplikasi
// dilaporkan ke pusat keamanan agar korelator dapat mengenali pola yang
// sama lintas halaman (bukan hanya dari satu fitur). Dedupe 30 detik per
// jenis+bukti yang sama mencegah banjir laporan saat satu error berulang.
export const initGlobalSecurityTelemetry = () => {
  if (typeof window === 'undefined' || window.__sobatniagaSecurityTelemetryInit) return;
  window.__sobatniagaSecurityTelemetryInit = true;
  window.addEventListener('error', (event) => {
    const message = event?.message || '';
    if (!message || /ResizeObserver|Script error/i.test(message)) return;
    reportClientSecurityEvent({
      type: 'runtime_client_error',
      severity: 'Low',
      endpoint: window.location.pathname,
      evidence: `${message} @ ${event.filename || ''}:${event.lineno || ''}`,
      actionTaken: 'Dicatat telemetri global client',
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason?.message || String(event?.reason || '');
    if (!reason || /ResizeObserver/i.test(reason)) return;
    reportClientSecurityEvent({
      type: 'unhandled_promise_rejection',
      severity: 'Low',
      endpoint: window.location.pathname,
      evidence: reason,
      actionTaken: 'Dicatat telemetri global client',
    });
  });
};
