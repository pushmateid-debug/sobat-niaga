import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  History,
  Loader2,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  User,
  Wrench,
  XCircle,
} from 'lucide-react';
import { auth, db } from '../config/firebase';
import { get, onValue, push, ref, set, update } from 'firebase/database';

const SEVERITY_BADGE = {
  Critical: 'bg-rose-600 text-white',
  High: 'bg-orange-500 text-white',
  Medium: 'bg-amber-500 text-slate-900',
  Low: 'bg-sky-600 text-white',
};

const TABS = [
  { id: 'analyst', label: 'Analis AI & Laporan', icon: Bot },
  { id: 'audit', label: 'Audit & Cakupan', icon: ShieldCheck },
  { id: 'threats', label: 'Pola Serangan & Intel', icon: Radar },
  { id: 'alerts', label: 'Alert Real-Time', icon: ShieldAlert },
  { id: 'patches', label: 'Self-Healing & Patch', icon: Wrench },
];

const formatTime = (ts) => {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
};

// Balasan AI ditulis polos: bersihkan sisa simbol markdown (#, **, *, backtick,
// penanda bullet) agar tampilan chat bersih dan santai dibaca.
const cleanAssistantText = (text) => String(text || '')
  .replace(/^#{1,6}\s*/gm, '')
  .replace(/\*\*([^*]+)\*\*/g, '$1')
  .replace(/(^|\s)\*([^*]+)\*/g, '$1$2')
  .replace(/`{1,3}/g, '')
  .replace(/^[ \t]*[-*•]\s+/gm, '')
  .replace(/[ \t]+$/gm, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const SecurityAssistant = ({ isDarkMode }) => {
  const [activeSubTab, setActiveSubTab] = useState('analyst');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const [audit, setAudit] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [severityFilter, setSeverityFilter] = useState('Semua');

  const [serverEvents, setServerEvents] = useState([]);
  const [clientEvents, setClientEvents] = useState([]);
  const [resolvedEvents, setResolvedEvents] = useState({});
  const [correlation, setCorrelation] = useState(null);
  const [correlating, setCorrelating] = useState(false);

  const [intelList, setIntelList] = useState([]);
  const [intelForm, setIntelForm] = useState({ title: '', signature: '', endpoint: '', solution: '', verifiedByAdmin: true });

  const [patchStates, setPatchStates] = useState({});
  const [blocklistEntries, setBlocklistEntries] = useState({});
  const [autoActions, setAutoActions] = useState([]);
  const [applyingBlockUid, setApplyingBlockUid] = useState('');
  const [actionFeedback, setActionFeedback] = useState('');
  const [patchVerifications, setPatchVerifications] = useState({});
  const [verifyingPatchId, setVerifyingPatchId] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const shell = isDarkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-gray-200 text-slate-800';
  const cardBg = isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-gray-50 border-gray-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-gray-500';

  const getTokenAndKey = useCallback(async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sesi admin sudah berakhir. Silakan masuk kembali.');
    const uid = auth.currentUser.uid;
    const [settings, privateKey] = await Promise.all([
      get(ref(db, `users/${uid}/aiSettings`)).catch(() => null),
      get(ref(db, `private_ai_keys/${uid}`)).catch(() => null),
    ]);
    const legacyKey = settings?.val()?.apiKey || '';
    const apiKey = (privateKey?.val()?.apiKey || localStorage.getItem(`sobatniaga_gemini_${uid}`) || legacyKey || '').trim();
    if (legacyKey) {
      await update(ref(db, `private_ai_keys/${uid}`), { apiKey }).catch(() => {});
      await update(ref(db, `users/${uid}/aiSettings`), { apiKey: null }).catch(() => {});
    }
    return { token, apiKey };
  }, []);

  const runAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi admin tidak valid.');
      const res = await fetch('/api/security-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'audit' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menjalankan audit keamanan.');
      setAudit(data.audit || null);
      if (Array.isArray(data.serverEvents)) setServerEvents(data.serverEvents);
      if (data.audit) {
        set(ref(db, 'security_center/lastAuditSummary'), {
          auditedAt: data.audit.auditedAt,
          coveragePercent: data.audit.coveragePercent,
          summary: data.audit.summary,
        }).catch(() => {});
      }
    } catch (err) {
      setAuditError(err.message || 'Gagal memuat audit.');
    } finally {
      setAuditLoading(false);
    }
  }, []);

  const allMergedEvents = useMemo(() => {
    const map = new Map();
    for (const ev of [...serverEvents, ...clientEvents]) {
      if (ev?.id) map.set(ev.id, ev);
    }
    return [...map.values()].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [serverEvents, clientEvents]);

  const flashActionFeedback = useCallback((msg) => {
    setActionFeedback(msg);
    window.setTimeout(() => setActionFeedback(''), 4000);
  }, []);

  const logAutoAction = useCallback(async (payload) => {
    try {
      await push(ref(db, 'security_autoactions'), { ...payload, appliedAt: Date.now(), appliedBy: auth.currentUser?.email || 'admin' });
    } catch {}
  }, []);

  const applyAutoResponse = useCallback(async (response) => {
    if (!response?.actorUid || applyingBlockUid) return;
    setApplyingBlockUid(response.actorUid);
    try {
      const expiresAt = Date.now() + (Number(response.ttlHours) || 24) * 3600 * 1000;
      await set(ref(db, `security_blocklist/${response.actorUid}`), {
        uid: response.actorUid,
        email: String(response.actorLabel || '').includes('@') ? response.actorLabel : '',
        reason: response.reason || 'Korelasi otomatis Security Assistant',
        riskLevel: response.riskLevel || 'High',
        expiresAt,
        createdAt: Date.now(),
      });
      await logAutoAction({ type: 'blocklist', actorUid: response.actorUid, actorLabel: response.actorLabel || '', reason: response.reason || '', ttlHours: response.ttlHours || 24, expiresAt, status: 'applied' });
      flashActionFeedback(`Auto-healing diterapkan: ${response.actorLabel || response.actorUid} diblokir ${response.ttlHours || 24} jam di endpoint AI.`);
    } catch (err) {
      flashActionFeedback(err?.message || 'Gagal menerapkan blokir.');
    } finally {
      setApplyingBlockUid('');
    }
  }, [applyingBlockUid, logAutoAction, flashActionFeedback]);

  const liftBlocklist = useCallback(async (uid) => {
    if (!uid) return;
    try {
      await set(ref(db, `security_blocklist/${uid}`), null);
      await logAutoAction({ type: 'unblock', actorUid: uid, reason: 'Blokir dibuka manual oleh admin', status: 'applied' });
      flashActionFeedback('Blokir dibuka untuk UID tersebut.');
    } catch (err) {
      flashActionFeedback(err?.message || 'Gagal membuka blokir.');
    }
  }, [logAutoAction, flashActionFeedback]);

  const learnClusterPattern = useCallback(async (cluster) => {
    const family = cluster.families?.[0] || 'Pola Baru';
    const endpoint = cluster.endpoints?.[0] || '-';
    try {
      await push(ref(db, 'security_center/intel'), {
        title: `${family} @ ${endpoint}`,
        signature: `${String(family).toLowerCase()} ${String(endpoint).toLowerCase()}`,
        endpoint,
        solution: `Pola dipelajari dari korelasi otomatis: ${cluster.evidenceReasoning || '-'} Tujuan kemungkinan: ${cluster.likelyIntent || '-'}`,
        verifiedByAdmin: false,
        autoLearned: true,
        createdAt: Date.now(),
      });
      flashActionFeedback('Pola serangan disimpan ke Threat Intel dan akan dicocokkan pada korelasi berikutnya.');
    } catch (err) {
      flashActionFeedback(err?.message || 'Gagal mempelajari pola.');
    }
  }, [flashActionFeedback]);

  const runCorrelation = useCallback(async (eventsOverride, intelOverride) => {
    setCorrelating(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/security-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: 'correlate',
          events: eventsOverride ?? allMergedEvents,
          intel: intelOverride ?? intelList,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCorrelation(data.correlation || null);
        if (Array.isArray(data.serverEvents)) setServerEvents(data.serverEvents);
      }
    } finally {
      setCorrelating(false);
    }
  }, [allMergedEvents, intelList]);

  useEffect(() => {
    runAudit();
  }, [runAudit]);

  useEffect(() => {
    const reportsRef = ref(db, 'security_event_reports');
    const resolvedRef = ref(db, 'security_center/resolvedEvents');
    const intelRef = ref(db, 'security_center/intel');
    const patchesRef = ref(db, 'security_center/patches');
    const blocklistRef = ref(db, 'security_blocklist');
    const autoActionsRef = ref(db, 'security_autoactions');

    const unsubReports = onValue(reportsRef, (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val).map((id) => ({ id, ...val[id] }));
      setClientEvents(list);
    }, () => {});

    const unsubResolved = onValue(resolvedRef, (snap) => {
      setResolvedEvents(snap.val() || {});
    }, () => {});

    const unsubIntel = onValue(intelRef, (snap) => {
      const val = snap.val() || {};
      setIntelList(Object.keys(val).map((id) => ({ id, ...val[id] })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    }, () => {});

    const unsubPatches = onValue(patchesRef, (snap) => {
      setPatchStates(snap.val() || {});
    }, () => {});

    const unsubBlocklist = onValue(blocklistRef, (snap) => {
      setBlocklistEntries(snap.val() || {});
    }, () => {});

    const unsubAutoActions = onValue(autoActionsRef, (snap) => {
      const val = snap.val() || {};
      setAutoActions(Object.keys(val).map((id) => ({ id, ...val[id] })).sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0)));
    }, () => {});

    return () => {
      unsubReports();
      unsubResolved();
      unsubIntel();
      unsubPatches();
      unsubBlocklist();
      unsubAutoActions();
    };
  }, []);

  useEffect(() => {
    if (activeSubTab === 'threats' || activeSubTab === 'alerts') {
      runCorrelation();
    }
  }, [activeSubTab, allMergedEvents.length, intelList.length]);

  const sendPrompt = async (promptText) => {
    const message = String(promptText ?? input).trim();
    if (!message || loading) return;
    const next = [...messages, { role: 'user', text: message }];
    setMessages(next);
    if (promptText === undefined) setInput('');
    setLoading(true);
    setActiveSubTab('analyst');
    try {
      const { token, apiKey } = await getTokenAndKey();
      const patchSummary = (audit?.findings || [])
        .filter((f) => f.patchCandidate)
        .map((f) => ({
          id: f.patchCandidate.id,
          targetFile: f.patchCandidate.targetFile,
          status: patchStates[f.patchCandidate.id]?.status || 'proposed',
        }));
      const response = await fetch('/api/security-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: 'chat',
          message,
          apiKey,
          history: messages
            .filter((item) => !item.isError)
            .slice(-12)
            .map(({ role, text }) => ({ role: role === 'assistant' ? 'model' : 'user', text })),
          securityContext: {
            audit,
            correlation,
            intel: intelList,
            patches: patchSummary,
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'AI keamanan belum dapat menjawab.');
      setMessages([...next, { role: 'assistant', text: cleanAssistantText(data.reply) }]);
    } catch (error) {
      setMessages([...next, { role: 'assistant', isError: true, text: error.message || 'AI keamanan belum dapat menjawab.' }]);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPatch = async (patch) => {
    setVerifyingPatchId(patch.id);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/security-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'verify-patch', patch }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.verification) {
        setPatchVerifications((prev) => ({ ...prev, [patch.id]: data.verification }));
        await update(ref(db, `security_center/patches/${patch.id}`), {
          lastVerification: data.verification,
          status: patchStates[patch.id]?.status === 'applied' ? 'applied' : (data.verification.passed ? 'tested' : 'proposed'),
        }).catch(() => {});
      }
    } finally {
      setVerifyingPatchId('');
    }
  };

  const updatePatchStatus = async (patch, status) => {
    await update(ref(db, `security_center/patches/${patch.id}`), {
      id: patch.id,
      targetFile: patch.targetFile,
      beforeCode: patch.beforeCode,
      afterCode: patch.afterCode,
      status,
      updatedBy: auth.currentUser?.email || 'admin',
      updatedAt: Date.now(),
    });
  };

  const handleCopy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveIntel = async (e) => {
    e.preventDefault();
    if (!intelForm.title.trim() || !intelForm.signature.trim()) return;
    await push(ref(db, 'security_center/intel'), {
      title: intelForm.title.trim(),
      signature: intelForm.signature.trim(),
      endpoint: intelForm.endpoint.trim() || '-',
      solution: intelForm.solution.trim() || '-',
      verifiedByAdmin: Boolean(intelForm.verifiedByAdmin),
      createdBy: auth.currentUser?.email || 'admin',
      createdAt: Date.now(),
    });
    setIntelForm({ title: '', signature: '', endpoint: '', solution: '', verifiedByAdmin: true });
  };

  const unresolvedAlerts = useMemo(() => (
    allMergedEvents
      .filter((ev) => !resolvedEvents[ev.id]?.resolved)
      .sort((a, b) => {
        const w = (s) => (s === 'Critical' ? 4 : s === 'High' ? 3 : s === 'Medium' ? 2 : 1);
        return w(b.severity) - w(a.severity) || (b.timestamp || 0) - (a.timestamp || 0);
      })
  ), [allMergedEvents, resolvedEvents]);

  const filteredFindings = useMemo(() => {
    const list = audit?.findings || [];
    if (severityFilter === 'Semua') return list;
    return list.filter((item) => item.severity === severityFilter);
  }, [audit, severityFilter]);

  const patchCandidates = useMemo(() => (
    (audit?.findings || []).filter((f) => f.patchCandidate).map((f) => ({ finding: f, patch: f.patchCandidate }))
  ), [audit]);

  const buildMarkdownReport = () => {
    const cov = audit ? `${audit.scannedCount}/${audit.totalKnownTargets} (${audit.coveragePercent}%)` : 'Belum diaudit';
    const findingsMd = (audit?.findings || []).map((f, idx) => (
      `### ${idx + 1}. [${f.severity}] ${f.title}\n- **Lokasi**: ${f.location}\n- **Bukti Teknis**: ${f.evidence}\n- **Akar Masalah**: ${f.rootCause}\n- **Dampak**: ${f.impact}\n- **Uji Aman**: ${f.safeVerification}\n- **Rekomendasi**: ${f.recommendation}\n- **Status Validasi**: ${f.validationStatus}`
    )).join('\n\n') || '- Belum ada temuan.';
    const attackMd = correlation?.totalEvents
      ? `- Total Event: ${correlation.totalEvents}\n- ${correlation.conclusion}`
      : '- Belum ada serangan atau event mencurigakan yang tercatat.';
    const patchMd = patchCandidates.map(({ patch }) => (
      `- **${patch.targetFile}** (${patch.id}): status \`${patchStates[patch.id]?.status || 'proposed'}\``
    )).join('\n') || '- Tidak ada kandidat patch.';
    return `# Laporan Keamanan SobatNiaga\n\n## A. Status Keamanan\n- Cakupan Pemeriksaan: ${cov}\n- Ringkasan Risiko: Critical=${audit?.summary?.critical || 0}, High=${audit?.summary?.high || 0}, Medium=${audit?.summary?.medium || 0}, Low=${audit?.summary?.low || 0}\n\n## B. Temuan Kerentanan\n${findingsMd}\n\n## C. Analisis Serangan\n${attackMd}\n\n## D. Rekomendasi Prioritas\n- Prioritaskan perbaikan temuan Critical dan High pada aturan akses database & otorisasi transaksi.\n\n## E. Hasil Perbaikan\n${patchMd}\n`;
  };

  const downloadReport = () => {
    const blob = new Blob([buildMarkdownReport()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-keamanan-sobatniaga-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className={`h-[calc(100dvh-100px)] max-w-6xl mx-auto rounded-2xl border flex flex-col overflow-hidden ${shell}`}>
      {/* Header */}
      <header className={`p-4 border-b flex flex-wrap gap-3 items-center justify-between ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-emerald-600 text-white"><ShieldCheck size={22} /></span>
          <div>
            <h2 className="font-black text-base leading-tight">SobatNiaga Security Assistant</h2>
            <p className={`text-xs ${subtleText}`}>
              AI Security Analyst &amp; Self-Healing Console • Cakupan Audit: {audit ? `${audit.coveragePercent}% (${audit.scannedCount}/${audit.totalKnownTargets} modul)` : 'Memuat...'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {audit && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <span className="px-2 py-1 rounded-lg bg-rose-600/15 text-rose-500">Critical: {audit.summary.critical}</span>
              <span className="px-2 py-1 rounded-lg bg-orange-500/15 text-orange-500">High: {audit.summary.high}</span>
              <span className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-500">Medium: {audit.summary.medium}</span>
            </div>
          )}
          <button
            type="button"
            onClick={runAudit}
            disabled={auditLoading}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            {auditLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Audit Penuh
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className={`px-3 pt-2 border-b flex gap-1 overflow-x-auto ${isDarkMode ? 'border-slate-700 bg-slate-900/40' : 'border-gray-100 bg-gray-50'}`}>
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          const badgeCount = tab.id === 'alerts'
            ? unresolvedAlerts.filter((a) => a.severity === 'Critical' || a.severity === 'High').length
            : (tab.id === 'audit' ? audit?.summary?.total : 0);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? 'border-emerald-500 text-emerald-500 bg-emerald-500/10'
                  : `border-transparent ${subtleText} hover:text-emerald-400`
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
              {badgeCount > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${tab.id === 'alerts' ? 'bg-rose-600 text-white' : 'bg-slate-600 text-white'}`}>
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ANALIS AI & LAPORAN */}
      {activeSubTab === 'analyst' && (
        <>
          <div className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${isDarkMode ? 'border-slate-700 bg-amber-500/10 text-amber-300' : 'border-gray-100 bg-amber-50 text-amber-800'}`}>
            <span>Analisis didasarkan pada hasil audit kode aktual, event keamanan tercatat, dan status patch. AI tidak mengarang temuan atau mengubah produksi tanpa persetujuan.</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => sendPrompt('Susun Laporan Keamanan Lengkap SobatNiaga dengan format A. Status Keamanan, B. Temuan Kerentanan, C. Analisis Serangan, D. Rekomendasi, E. Hasil Perbaikan berdasarkan data audit dan event aktual.')}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] flex items-center gap-1"
              >
                <FileText size={12} /> Laporan A–E
              </button>
              <button
                type="button"
                onClick={downloadReport}
                className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold text-[11px] flex items-center gap-1"
              >
                <Copy size={12} /> Unduh .MD
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {!messages.length && (
              <div className="h-full min-h-48 flex flex-col items-center justify-center text-center max-w-xl mx-auto">
                <Bot size={40} className="mb-3 text-emerald-500" />
                <p className="font-bold text-sm">Siap menganalisis kerentanan, pola serangan, &amp; rencana perbaikan SobatNiaga.</p>
                <p className={`text-xs mt-1 mb-4 ${subtleText}`}>
                  {audit ? `Audit terakhir mendeteksi ${audit.summary.total} temuan pada ${audit.coveragePercent}% cakupan modul.` : 'Menjalankan pemindaian awal modul SobatNiaga...'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    'Jelaskan temuan Critical & dampak lintas modulnya',
                    'Susun Laporan Keamanan Lengkap (A-E)',
                    'Bagaimana cara menutup celah manipulasi harga di RTDB & Firestore?',
                    'Analisis pola event keamanan terbaru saat ini',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendPrompt(q)}
                      className={`px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${isDarkMode ? 'border-slate-700 bg-slate-900 hover:border-emerald-500' : 'border-gray-200 bg-gray-50 hover:border-emerald-500'}`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((item, index) => (
              <div key={index} className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] flex gap-2 rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${item.role === 'user' ? 'bg-sky-600 text-white' : (isDarkMode ? 'bg-slate-900' : 'bg-gray-100')}`}>
                  {item.role === 'assistant' ? <Bot size={16} className="mt-0.5 shrink-0 text-emerald-500" /> : <User size={16} className="mt-0.5 shrink-0" />}
                  <span className="leading-relaxed">{item.role === 'assistant' ? cleanAssistantText(item.text) : item.text}</span>
                </div>
              </div>
            ))}
            {loading && <p className="text-xs opacity-70 animate-pulse">AI Security Analyst sedang menganalisis konteks kode &amp; telemetri...</p>}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); sendPrompt(); }} className={`p-3 border-t flex gap-2 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={4000}
              placeholder="Tanyakan analisis kerentanan, dampak lintas modul, korelasi serangan, atau patch..."
              className={`flex-1 rounded-full border px-4 py-2.5 outline-none text-sm ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-gray-50 border-gray-200'}`}
            />
            <button disabled={!input.trim() || loading} className="p-2.5 rounded-full bg-emerald-600 text-white disabled:opacity-40" aria-label="Kirim">
              <Send size={18} />
            </button>
          </form>
        </>
      )}

      {/* TAB 2: AUDIT & CAKUPAN */}
      {activeSubTab === 'audit' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {auditError && <div className="p-3 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-bold">{auditError}</div>}
          {audit && (
            <>
              <div className={`p-4 rounded-xl border space-y-2 ${cardBg}`}>
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="font-bold text-sm">Cakupan Pemeriksaan Aktual: {audit.coveragePercent}% ({audit.scannedCount} / {audit.totalKnownTargets} area)</span>
                  <span className={`text-xs ${subtleText}`}>Diperbarui: {formatTime(audit.auditedAt)}</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-700/30 overflow-hidden">
                  <div className="h-full bg-emerald-500" style={{ width: `${audit.coveragePercent}%` }} />
                </div>
                <p className={`text-xs ${subtleText}`}>{audit.honestDisclaimer}</p>
              </div>

              {/* Cross-module impacts */}
              <div className={`p-4 rounded-xl border space-y-2 ${cardBg}`}>
                <h3 className="font-bold text-sm flex items-center gap-2"><Activity size={16} className="text-sky-500" /> Dampak Lintas Modul</h3>
                <div className="grid md:grid-cols-3 gap-2">
                  {(audit.crossModuleInteractions || []).map((item, i) => (
                    <div key={i} className={`p-3 rounded-xl border text-xs ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                      <p className="font-bold mb-1">{item.flow}</p>
                      <p className={subtleText}>{item.riskNote}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Severity Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm">Temuan Kerentanan ({filteredFindings.length})</h3>
                <div className="flex gap-1.5 flex-wrap">
                  {['Semua', 'Critical', 'High', 'Medium', 'Low'].map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${severityFilter === sev ? 'bg-emerald-600 text-white border-emerald-600' : `${cardBg}`}`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {filteredFindings.map((f) => (
                  <div key={f.id} className={`p-4 rounded-xl border space-y-2 text-xs ${cardBg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-black ${SEVERITY_BADGE[f.severity] || 'bg-slate-600 text-white'}`}>{f.severity}</span>
                        <span className="font-bold text-sm">{f.title}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${isDarkMode ? 'border-slate-700' : 'border-gray-300'}`}>{f.validationStatus}</span>
                    </div>
                    <p><span className="font-bold">Lokasi:</span> <code className="text-emerald-500">{f.location}</code></p>
                    <p><span className="font-bold">Bukti Teknis:</span> {f.evidence}</p>
                    <p><span className="font-bold">Akar Masalah:</span> {f.rootCause}</p>
                    <p><span className="font-bold">Dampak:</span> {f.impact}</p>
                    <p><span className="font-bold">Pengujian Aman:</span> {f.safeVerification}</p>
                    <p><span className="font-bold">Rekomendasi:</span> {f.recommendation}</p>
                    <div className="pt-1 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => sendPrompt(`Analisis detail temuan "${f.title}" di ${f.location}, jelaskan skenario penyalahgunaan yang mungkin terjadi dan langkah perbaikan menyeluruhnya.`)}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold"
                      >
                        Analisis AI
                      </button>
                      {f.patchCandidate && (
                        <button
                          type="button"
                          onClick={() => setActiveSubTab('patches')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Lihat Kandidat Patch
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Scanned vs Unscanned Modules */}
              <div className="grid md:grid-cols-2 gap-3 text-xs">
                <div className={`p-3 rounded-xl border ${cardBg}`}>
                  <h4 className="font-bold mb-2 text-emerald-500">Modul Sudah Diperiksa ({audit.scannedModules.length})</h4>
                  <ul className="space-y-1 max-h-48 overflow-y-auto">
                    {audit.scannedModules.map((m) => (
                      <li key={m.id} className="flex justify-between gap-2">
                        <span>{m.label}</span>
                        <code className={subtleText}>{m.path}</code>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={`p-3 rounded-xl border ${cardBg}`}>
                  <h4 className="font-bold mb-2 text-amber-500">Area Belum Dapat Diperiksa Otomatis ({audit.unscannedModules.length})</h4>
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                    {audit.unscannedModules.map((m) => (
                      <li key={m.id}>
                        <span className="font-semibold">{m.label}:</span> <span className={subtleText}>{m.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: POLA SERANGAN & THREAT INTEL */}
      {activeSubTab === 'threats' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
            <div>
              <h3 className="font-bold text-sm">Korelasi Serangan &amp; Analisis Perilaku</h3>
              <p className={subtleText}>{correlation?.conclusion || 'Memeriksa event keamanan tercatat...'}</p>
            </div>
            <button type="button" onClick={() => runCorrelation()} disabled={correlating} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-bold flex items-center gap-1">
              {correlating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              Korelasi Ulang
            </button>
          </div>

          {correlation?.attackedAreas?.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-1.5 ${cardBg}`}>
              <h4 className="font-bold text-sm flex items-center gap-1.5"><Radar size={15} className="text-rose-500" /> Area yang Diserang</h4>
              {correlation.attackedAreas.map((area) => (
                <div key={area.endpoint} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/20 pb-1">
                  <span><code className="font-bold">{area.endpoint}</code> <span className={subtleText}>• {area.count} event • {area.families.join(', ')}</span></span>
                  <span className={`px-2 py-0.5 rounded font-black ${SEVERITY_BADGE[area.maxSeverity] || SEVERITY_BADGE.Low}`}>{area.maxSeverity}</span>
                </div>
              ))}
            </div>
          )}

          <div className={`p-4 rounded-xl border space-y-3 ${cardBg}`}>
            <h4 className="font-bold text-sm flex items-center gap-1.5"><ShieldCheck size={15} className="text-emerald-500" /> Self-Healing: Blokir Otomatis &amp; Riwayat Tindakan</h4>
            <p className={subtleText}>Rekomendasi dari korelasi (aktor Critical/High) dapat diterapkan satu klik: UID masuk security_blocklist dan langsung ditolak di /api/ai-chat sampai masa blokir habis. Setiap tindakan tercatat di security_autoactions.</p>
            {actionFeedback && <p className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 font-bold">{actionFeedback}</p>}
            {correlation?.autoResponses?.length > 0 ? (
              <div className="space-y-2">
                {correlation.autoResponses.map((resp) => {
                  const alreadyBlocked = Boolean(blocklistEntries[resp.actorUid]);
                  return (
                    <div key={resp.actorUid} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10">
                      <div className="min-w-0">
                        <p className="font-bold">Blokir {resp.actorLabel} ({resp.riskLevel}, {resp.ttlHours} jam)</p>
                        <p className={subtleText}>{resp.reason}</p>
                      </div>
                      <button type="button" disabled={alreadyBlocked || applyingBlockUid === resp.actorUid} onClick={() => applyAutoResponse(resp)} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-40 shrink-0">
                        {alreadyBlocked ? 'Sudah Terblokir' : applyingBlockUid === resp.actorUid ? 'Memblokir...' : 'Terapkan Blokir'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className={subtleText}>Tidak ada rekomendasi blokir aktif dari korelasi terakhir.</p>
            )}
            {Object.keys(blocklistEntries).length > 0 && (
              <div className="space-y-1.5">
                <p className="font-bold">Blokir Aktif ({Object.keys(blocklistEntries).length})</p>
                {Object.entries(blocklistEntries).map(([uid, entry]) => (
                  <div key={uid} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border border-slate-700/40">
                    <span className="min-w-0 truncate"><strong>{entry.email || entry.uid || uid}</strong> <span className={subtleText}>• sampai {formatTime(entry.expiresAt)} • {entry.reason || '-'}</span></span>
                    <button type="button" onClick={() => liftBlocklist(uid)} className="px-2.5 py-1 rounded-lg border border-emerald-600 text-emerald-600 font-bold shrink-0">Buka Blokir</button>
                  </div>
                ))}
              </div>
            )}
            {autoActions.length > 0 && (
              <div className="space-y-1">
                <p className="font-bold">Riwayat Auto-Healing Terakhir</p>
                {autoActions.slice(0, 8).map((action) => (
                  <p key={action.id} className={subtleText}>• [{formatTime(action.appliedAt)}] {action.type === 'unblock' ? 'Buka blokir' : 'Blokir'}: {action.actorLabel || action.actorUid} — {action.reason || '-'}</p>
                ))}
              </div>
            )}
          </div>

          {correlation?.clusters?.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-bold text-sm">Kelompok Aktivitas Mencurigakan ({correlation.clusters.length})</h4>
              {correlation.clusters.map((c) => (
                <div key={c.id} className={`p-3 rounded-xl border space-y-1 ${cardBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded font-black ${SEVERITY_BADGE[c.riskLevel]}`}>{c.riskLevel}</span>
                      <span className="font-bold">{c.actorLabel}</span>
                      <span className={subtleText}>IP: {c.sourceIpMasked}</span>
                    </div>
                    <span className={subtleText}>{c.eventCount} event • {formatTime(c.lastSeen)}</span>
                  </div>
                  <p><span className="font-bold">Endpoint Sasaran:</span> {c.endpoints.join(', ')}</p>
                  <p><span className="font-bold">Pola &amp; Bukti:</span> {c.evidenceReasoning}</p>
                  <p><span className="font-bold">Kemungkinan Tujuan:</span> {c.likelyIntent}</p>
                  <button type="button" onClick={() => learnClusterPattern(c)} className="mt-1 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-900 font-bold">Pelajari Pola Ini ke Threat Intel</button>
                </div>
              ))}
            </div>
          )}

          {correlation?.behavioralShifts?.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-1.5 ${cardBg}`}>
              <h4 className="font-bold text-sm">Perubahan Perilaku Teramati</h4>
              {correlation.behavioralShifts.map((s, idx) => (
                <p key={idx}>• <span className="font-bold">{s.actorLabel}:</span> {s.detail}</p>
              ))}
            </div>
          )}

          {correlation?.likelyNextTargets?.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-1.5 ${cardBg}`}>
              <h4 className="font-bold text-sm">Endpoint Berpotensi Menjadi Sasaran Berikutnya (Indikatif)</h4>
              {correlation.likelyNextTargets.map((t, idx) => (
                <p key={idx}>• <code className="font-bold text-amber-500">{t.target}</code> — {t.basis}</p>
              ))}
            </div>
          )}

          {correlation?.timeline?.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-1.5 ${cardBg}`}>
              <h4 className="font-bold text-sm flex items-center gap-1.5"><History size={15} /> Kronologi Aktivitas</h4>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {correlation.timeline.map((ev) => (
                  <div key={ev.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-700/20 pb-1">
                    <span>[{formatTime(ev.timestamp)}] <strong>{ev.severity}</strong> • {ev.family} di <code>{ev.endpoint}</code> ({ev.actorLabel})</span>
                    <span className={subtleText}>{ev.actionTaken}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Threat Intelligence */}
          <div className={`p-4 rounded-xl border space-y-3 ${cardBg}`}>
            <h4 className="font-bold text-sm">Attack Learning &amp; Threat Intelligence ({intelList.length})</h4>
            {correlation?.intelMatches?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 space-y-1">
                <p className="font-bold text-amber-500">Kecocokan dengan Riwayat Threat Intel:</p>
                {correlation.intelMatches.map((m, idx) => (
                  <p key={idx}>• <strong>{m.title}</strong>: {m.similarityNote} {m.differenceNote}</p>
                ))}
              </div>
            )}
            <form onSubmit={handleSaveIntel} className="grid md:grid-cols-2 gap-2">
              <input value={intelForm.title} onChange={(e) => setIntelForm({ ...intelForm, title: e.target.value })} placeholder="Nama pola/insiden (mis. Script probe di chat)" className={`px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`} />
              <input value={intelForm.signature} onChange={(e) => setIntelForm({ ...intelForm, signature: e.target.value })} placeholder="Signature / kata kunci IOC (mis. xss_or_script)" className={`px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`} />
              <input value={intelForm.endpoint} onChange={(e) => setIntelForm({ ...intelForm, endpoint: e.target.value })} placeholder="Endpoint sasaran (mis. /api/ai-chat)" className={`px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`} />
              <input value={intelForm.solution} onChange={(e) => setIntelForm({ ...intelForm, solution: e.target.value })} placeholder="Solusi terverifikasi" className={`px-3 py-2 rounded-lg border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`} />
              <label className="flex items-center gap-2 text-[11px]">
                <input type="checkbox" checked={intelForm.verifiedByAdmin} onChange={(e) => setIntelForm({ ...intelForm, verifiedByAdmin: e.target.checked })} />
                Sumber &amp; bukti sudah diverifikasi admin sebelum menjadi aturan aktif
              </label>
              <button type="submit" disabled={!intelForm.title.trim() || !intelForm.signature.trim()} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">
                Simpan ke Threat Intel
              </button>
            </form>
            {intelList.length > 0 && (
              <div className="space-y-1.5">
                {intelList.map((item) => (
                  <div key={item.id} className={`p-2.5 rounded-lg border flex justify-between gap-2 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                    <div>
                      <p className="font-bold">{item.title} <span className={`text-[10px] px-1.5 py-0.5 rounded ${item.verifiedByAdmin ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'}`}>{item.verifiedByAdmin ? 'Terverifikasi Admin' : 'Belum Diverifikasi'}</span></p>
                      <p className={subtleText}>Signature: <code>{item.signature}</code> • Endpoint: {item.endpoint} • Solusi: {item.solution}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ALERT REAL-TIME */}
      {activeSubTab === 'alerts' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {unresolvedAlerts.length === 0 ? (
            <div className={`p-8 rounded-xl border text-center ${cardBg}`}>
              <ShieldCheck size={36} className="mx-auto mb-2 text-emerald-500" />
              <p className="font-bold text-sm">Tidak Ada Alert Ancaman Aktif</p>
              <p className={`mt-1 ${subtleText}`}>
                Sistem hanya menampilkan alert dari aktivitas keamanan yang benar-benar tercatat (tidak membuat alert palsu).
              </p>
            </div>
          ) : unresolvedAlerts.map((ev) => (
            <div key={ev.id} className={`p-4 rounded-xl border space-y-1.5 ${cardBg}`}>
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded font-black ${SEVERITY_BADGE[ev.severity]}`}>{ev.severity}</span>
                  <span className="font-bold text-sm">{ev.type}</span>
                </div>
                <span className={subtleText}>{formatTime(ev.timestamp)}</span>
              </div>
              <p><span className="font-bold">Endpoint Terdampak:</span> <code>{ev.endpoint}</code></p>
              <p><span className="font-bold">Sumber Aktivitas:</span> {ev.actorLabel || ev.actorUid || 'anon'} {ev.sourceIpMasked ? `(IP: ${ev.sourceIpMasked})` : ''}</p>
              <p><span className="font-bold">Bukti Aktivitas:</span> {ev.evidence || '-'}</p>
              <p><span className="font-bold">Tindakan Sistem:</span> {ev.actionTaken || 'Dicatat oleh telemetri'}</p>
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => sendPrompt(`Analisis insiden alert [${ev.severity}] "${ev.type}" pada ${ev.endpoint} dari ${ev.actorLabel || 'pengguna'} dengan bukti "${ev.evidence}". Berikan rekomendasi penanganan spesifik.`)}
                  className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold"
                >
                  Investigasi AI
                </button>
                <button
                  type="button"
                  onClick={() => update(ref(db, `security_center/resolvedEvents/${ev.id}`), { resolved: true, resolvedBy: auth.currentUser?.email || 'admin', resolvedAt: Date.now() })}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  Tandai Ditangani
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 5: SELF-HEALING & PATCH */}
      {activeSubTab === 'patches' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div className={`p-3 rounded-xl border flex items-center gap-2 ${isDarkMode ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
            <AlertTriangle size={16} className="shrink-0" />
            <span>Kandidat patch harus melewati uji verifikasi dan persetujuan administrator sebelum diterapkan. Snapshot kode lama disimpan untuk rollback.</span>
          </div>

          {patchCandidates.length === 0 ? (
            <div className={`p-6 rounded-xl border text-center ${cardBg}`}>
              <p className={subtleText}>Jalankan Audit Penuh terlebih dahulu untuk melihat kandidat patch.</p>
            </div>
          ) : patchCandidates.map(({ finding, patch }) => {
            const state = patchStates[patch.id]?.status || 'proposed';
            const verification = patchVerifications[patch.id] || patchStates[patch.id]?.lastVerification;
            return (
              <div key={patch.id} className={`p-4 rounded-xl border space-y-3 ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className={`px-2 py-0.5 rounded font-black mr-2 ${SEVERITY_BADGE[finding.severity]}`}>{finding.severity}</span>
                    <span className="font-bold text-sm">{finding.title}</span>
                    <p className={subtleText}>Target: <code>{patch.targetFile}</code> ({patch.targetSymbol})</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-slate-700 text-white font-bold uppercase text-[10px]">
                    Status: {state}
                  </span>
                </div>

                <p>{patch.explanation}</p>
                {patch.crossModuleNote && (
                  <p className="text-amber-500 font-semibold">Catatan Lintas Modul: {patch.crossModuleNote}</p>
                )}

                <div className="grid md:grid-cols-2 gap-2">
                  <div>
                    <p className="font-bold mb-1 text-rose-500">Sebelum (Before)</p>
                    <pre className={`p-2.5 rounded-lg border overflow-x-auto text-[11px] ${isDarkMode ? 'bg-slate-950 border-slate-700' : 'bg-white border-gray-200'}`}>{patch.beforeCode}</pre>
                  </div>
                  <div>
                    <p className="font-bold mb-1 text-emerald-500">Sesudah (After)</p>
                    <pre className={`p-2.5 rounded-lg border overflow-x-auto text-[11px] ${isDarkMode ? 'bg-slate-950 border-slate-700' : 'bg-white border-gray-200'}`}>{patch.afterCode}</pre>
                  </div>
                </div>

                {verification && (
                  <div className={`p-3 rounded-lg border space-y-1 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                    <p className={`font-bold flex items-center gap-1.5 ${verification.passed ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {verification.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                      Hasil Pengujian Otomatis: {verification.passed ? 'LOLOS' : 'PERLU PENINJAUAN'}
                    </p>
                    {(verification.checks || []).map((c, idx) => (
                      <p key={idx} className="flex items-start gap-1.5">
                        <span>{c.passed ? '✅' : '⚠️'}</span>
                        <span><strong>{c.name}:</strong> {c.detail}</span>
                      </p>
                    ))}
                    <p className={subtleText}>{verification.note}</p>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={verifyingPatchId === patch.id}
                    onClick={() => handleVerifyPatch(patch)}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    {verifyingPatchId === patch.id ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                    Uji Verifikasi Patch
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(patch.id, `// File: ${patch.targetFile}\n// BEFORE:\n${patch.beforeCode}\n\n// AFTER:\n${patch.afterCode}`)}
                    className="px-3 py-1.5 rounded-lg bg-slate-600 text-white font-bold flex items-center gap-1"
                  >
                    <Copy size={13} /> {copiedKey === patch.id ? 'Tersalin!' : 'Salin Patch'}
                  </button>
                  <button
                    type="button"
                    disabled={!verification?.passed}
                    onClick={() => updatePatchStatus(patch, 'approved')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 disabled:opacity-40"
                    title="Jalankan uji verifikasi patch terlebih dahulu"
                  >
                    <ClipboardCheck size={13} /> Setujui Admin
                  </button>
                  {state === 'approved' && (
                    <button
                      type="button"
                      onClick={() => updatePatchStatus(patch, 'applied')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
                    >
                      Tandai Diterapkan
                    </button>
                  )}
                  {(state === 'applied' || state === 'approved') && (
                    <button
                      type="button"
                      onClick={() => updatePatchStatus(patch, 'rolled_back')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1"
                    >
                      <RotateCcw size={13} /> Rollback
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default SecurityAssistant;
