import { auth, db } from '../config/firebase';
import { push, ref } from 'firebase/database';

const sanitizeSnippet = (text) => String(text || '')
  .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
  .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 180);

export const reportClientSecurityEvent = async ({
  type,
  severity = 'Medium',
  endpoint = '/app',
  evidence = '',
  actionTaken = 'Diblokir oleh validasi client',
}) => {
  try {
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
