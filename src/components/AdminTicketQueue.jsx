import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
} from 'firebase/firestore';
import { push, ref as dbRef, set as dbSet, update as dbUpdate } from 'firebase/database';
import { auth, db, dbFirestore } from '../config/firebase';
import { Brain, Send, Sparkles, Ticket } from 'lucide-react';

const statusLabels = { open: 'Baru', in_progress: 'Sedang dikerjakan', done: 'Selesai' };
const categoryLabels = { bug: 'Bug / kendala', suggestion: 'Saran fitur', complaint: 'Keluhan', refund: 'Refund', other: 'Lainnya' };
const localTime = (value) => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Baru saja';
};

const AdminTicketQueue = ({ isDarkMode }) => {
  const [tickets, setTickets] = useState([]);
  const [olderTickets, setOlderTickets] = useState([]);
  const olderTicketsRef = useRef([]);
  const hasLoadedOlderRef = useRef(false);
  const [ticketCursor, setTicketCursor] = useState(null);
  const [hasMoreTickets, setHasMoreTickets] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState('all');
  const [status, setStatus] = useState('open');
  const [adminNote, setAdminNote] = useState('');
  const [events, setEvents] = useState([]);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [knowledgeDraft, setKnowledgeDraft] = useState('');
  const [knowledgeTest, setKnowledgeTest] = useState('');
  const [knowledgePassed, setKnowledgePassed] = useState(false);
  const [knowledgeStatus, setKnowledgeStatus] = useState('');
  const [draftSaved, setDraftSaved] = useState(false);
  const [draftStatus, setDraftStatus] = useState('');

  useEffect(() => {
    const ticketsQuery = query(collection(dbFirestore, 'ai_tickets'), orderBy('createdAt', 'desc'), limit(100));
    return onSnapshot(ticketsQuery, (snapshot) => {
      const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      setTickets([...rows, ...olderTicketsRef.current]);
      if (!hasLoadedOlderRef.current) setTicketCursor(snapshot.docs[snapshot.docs.length - 1] || null);
      setHasMoreTickets(snapshot.docs.length === 100);
      setSelectedId((current) => current && (rows.some((row) => row.id === current) || olderTicketsRef.current.some((row) => row.id === current)) ? current : rows[0]?.id || '');
    }, (error) => setNotice(error.message || 'Daftar laporan belum bisa dimuat.'));
  }, []);

  const selectedTicket = tickets.find((ticket) => ticket.id === selectedId) || null;

  useEffect(() => {
    if (!selectedTicket) { setEvents([]); return undefined; }
    const eventsQuery = query(collection(dbFirestore, 'admin_ai_memory', selectedTicket.id, 'events'), orderBy('createdAt', 'desc'), limit(24));
    return onSnapshot(eventsQuery, (snapshot) => {
      setEvents(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).reverse());
    }, () => setEvents([]));
  }, [selectedTicket?.id]);

  useEffect(() => {
    if (!selectedTicket) return;
    setStatus(selectedTicket.status || 'open');
    setAdminNote(selectedTicket.adminNote || '');
    setKnowledgeDraft(selectedTicket.resolutionNote || selectedTicket.adminNote || selectedTicket.description || '');
    setKnowledgeTest('');
    setKnowledgePassed(false);
    setDraftSaved(false);
    setKnowledgeStatus('');
  }, [selectedTicket?.id, selectedTicket?.version]);

  useEffect(() => {
    if (!selectedTicket) return undefined;
    return onSnapshot(doc(dbFirestore, 'ai_knowledge_drafts', selectedTicket.id), (snapshot) => {
      const draft = snapshot.exists() ? snapshot.data() : null;
      if (!draft) { setDraftSaved(false); setDraftStatus(''); return; }
      setKnowledgeDraft(draft.text || '');
      setDraftSaved(draft.status === 'draft' || draft.status === 'published');
      setDraftStatus(draft.status || '');
      if (draft.status === 'published') setKnowledgeStatus('Draft ini sudah diterbitkan ke Database Pengetahuan AI.');
    }, () => {});
  }, [selectedTicket?.id]);

  const visibleTickets = useMemo(() => filter === 'all' ? tickets : tickets.filter((ticket) => ticket.status === filter), [tickets, filter]);

  const loadMoreTickets = async () => {
    if (!ticketCursor || loadingMore || !hasMoreTickets) return;
    setLoadingMore(true);
    try {
      const nextQuery = query(collection(dbFirestore, 'ai_tickets'), orderBy('createdAt', 'desc'), startAfter(ticketCursor), limit(100));
      const snapshot = await getDocs(nextQuery);
      const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      setOlderTickets((current) => {
        const combined = [...current, ...rows];
        olderTicketsRef.current = combined;
        return combined;
      });
      hasLoadedOlderRef.current = true;
      setTicketCursor(snapshot.docs[snapshot.docs.length - 1] || ticketCursor);
      setHasMoreTickets(snapshot.docs.length === 100);
    } catch (error) { setNotice(error.message || 'Laporan lama belum bisa dimuat.'); }
    finally { setLoadingMore(false); }
  };

  const writeTicketUpdate = async ({ ticketId, nextStatus, note, expectedVersion }) => {
    const adminUser = auth.currentUser;
    if (!adminUser) throw new Error('Sesi admin berakhir. Login kembali untuk melanjutkan.');
    const cleanNote = String(note || '').trim().slice(0, 2000);
    const ticketRef = doc(dbFirestore, 'ai_tickets', ticketId);
    const memoryRef = doc(dbFirestore, 'admin_ai_memory', ticketId);
    const eventsCol = collection(dbFirestore, 'admin_ai_memory', ticketId, 'events');
    return runTransaction(dbFirestore, async (transaction) => {
      const snapshot = await transaction.get(ticketRef);
      if (!snapshot.exists()) throw new Error('Laporan tidak ditemukan.');
      const ticket = snapshot.data();
      const currentVersion = Number(ticket.version) || 1;
      if (expectedVersion && currentVersion !== Number(expectedVersion)) {
        throw new Error('Laporan sudah diperbarui admin lain. Muat ulang sebelum mengubahnya lagi.');
      }
      const nextVersion = currentVersion + 1;
      const updatedAt = serverTimestamp();
      const resolutionNote = nextStatus === 'done' ? (cleanNote || ticket.resolutionNote || '') : '';
      transaction.update(ticketRef, {
        status: nextStatus,
        adminNote: cleanNote || ticket.adminNote || '',
        resolutionNote,
        updatedAt,
        updatedAtMs: Date.now(),
        updatedBy: adminUser.uid,
        version: nextVersion,
      });
      transaction.set(memoryRef, {
        ticketId,
        status: nextStatus,
        summary: ticket.summary || '',
        category: ticket.category || 'other',
        userId: ticket.userId || '',
        updatedAt,
        updatedBy: adminUser.uid,
        latestAdminNote: cleanNote || ticket.adminNote || '',
        version: nextVersion,
      }, { merge: true });
      transaction.set(doc(eventsCol), {
        action: 'ticket_updated',
        actorUid: adminUser.uid,
        status: nextStatus,
        note: cleanNote,
        createdAt: updatedAt,
        version: nextVersion,
      });
      return { status: nextStatus, version: nextVersion };
    });
  };

  const appendMemoryEvent = async ({ ticketId, role, text }) => {
    const adminUser = auth.currentUser;
    if (!adminUser) throw new Error('Sesi admin berakhir. Login kembali untuk melanjutkan.');
    const cleanRole = role === 'assistant' ? 'assistant' : 'admin';
    const cleanText = String(text || '').trim().slice(0, 2000);
    if (!cleanText) return;
    await addDoc(collection(dbFirestore, 'admin_ai_memory', ticketId, 'events'), {
      action: cleanRole === 'admin' ? 'admin_assistant_input' : 'admin_assistant_reply',
      actorUid: adminUser.uid,
      role: cleanRole,
      note: cleanText,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(dbFirestore, 'admin_ai_memory', ticketId), {
      ticketId,
      status: selectedTicket?.status || 'open',
      summary: selectedTicket?.summary || '',
      category: selectedTicket?.category || 'other',
      userId: selectedTicket?.userId || '',
      updatedAt: serverTimestamp(),
      updatedBy: adminUser.uid,
      assistantSummary: cleanRole === 'assistant' ? cleanText.slice(0, 1000) : deleteField(),
    }, { merge: true });
  };

  const updateTicket = async (nextStatus = status, note = adminNote) => {
    if (!selectedTicket) return;
    setBusy(true);
    setNotice('');
    try {
      await writeTicketUpdate({ ticketId: selectedTicket.id, nextStatus, note, expectedVersion: selectedTicket.version });
      setNotice('Laporan dan memori kerja admin sudah diperbarui.');
    } catch (error) {
      setNotice(error?.message || 'Laporan belum berhasil diperbarui.');
    } finally { setBusy(false); }
  };

  const sendAssistantMessage = async (event) => {
    event.preventDefault();
    const text = assistantInput.trim();
    if (!text || !selectedTicket || busy) return;
    setBusy(true);
    setNotice('');
    setAssistantInput('');
    try {
      await appendMemoryEvent({ ticketId: selectedTicket.id, role: 'admin', text });
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi admin berakhir. Login kembali untuk melanjutkan.');
      const context = JSON.stringify({
        report: { id: selectedTicket.id, category: selectedTicket.category, summary: selectedTicket.summary, description: selectedTicket.description, status: selectedTicket.status, adminNote: selectedTicket.adminNote, resolutionNote: selectedTicket.resolutionNote },
        workMemory: events.slice(-16).map((item) => ({ role: item.role || item.action, note: item.note, status: item.status, createdAt: item.createdAt?.toDate?.().toISOString?.() || null })),
      });
      const response = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode: 'admin-ticket-assistant', message: text, context }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Asisten admin belum bisa menjawab.');
      const reply = String(data.reply || 'Asisten admin belum memberi jawaban.');
      setAssistantReply(reply);
      await appendMemoryEvent({ ticketId: selectedTicket.id, role: 'assistant', text: reply });
      if (data.action?.status) {
        await writeTicketUpdate({ ticketId: selectedTicket.id, nextStatus: data.action.status, note: data.action.note || text, expectedVersion: selectedTicket.version });
        setNotice(`Asisten mencatat status laporan sebagai ${statusLabels[data.action.status] || data.action.status}.`);
      }
    } catch (error) {
      setNotice(error?.message || 'Asisten admin belum bisa memproses pesan.');
    } finally { setBusy(false); }
  };

  const saveDraft = async () => {
    if (!selectedTicket || !knowledgeDraft.trim()) return;
    const adminUser = auth.currentUser;
    if (!adminUser) return;
    const text = knowledgeDraft.trim();
    if (text.length < 20 || text.length > 4000) {
      setKnowledgeStatus('Isi draft pengetahuan harus 20–4.000 karakter.');
      return;
    }
    setBusy(true);
    try {
      const draftRef = doc(dbFirestore, 'ai_knowledge_drafts', selectedTicket.id);
      const ticketRef = doc(dbFirestore, 'ai_tickets', selectedTicket.id);
      await runTransaction(dbFirestore, async (transaction) => {
        const ticketSnap = await transaction.get(ticketRef);
        if (!ticketSnap.exists() || ticketSnap.data().status !== 'done') {
          throw new Error('Tandai laporan selesai sebelum mengusulkan pengetahuan AI.');
        }
        transaction.set(draftRef, {
          sourceTicketId: selectedTicket.id,
          text,
          status: 'draft',
          testPassed: false,
          createdBy: adminUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }, { merge: true });
        transaction.set(doc(collection(dbFirestore, 'admin_ai_memory', selectedTicket.id, 'events')), {
          action: 'knowledge_draft_created',
          actorUid: adminUser.uid,
          note: text.slice(0, 300),
          createdAt: serverTimestamp(),
        });
      });
      setDraftSaved(true);
      setDraftStatus('draft');
      setKnowledgePassed(false);
      setKnowledgeStatus('Draft tersimpan. Jalankan uji jawaban sebelum menerbitkannya.');
    } catch (error) { setKnowledgeStatus(error.message || 'Draft belum tersimpan.'); }
    finally { setBusy(false); }
  };

  const testDraft = async () => {
    if (!selectedTicket || !knowledgeDraft.trim()) return;
    setBusy(true);
    setKnowledgePassed(false);
    try {
      const token = await auth.currentUser?.getIdToken();
      const response = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode: 'admin-kb-test', message: selectedTicket.summary, context: JSON.stringify({ question: selectedTicket.summary, report: selectedTicket.description, draft: knowledgeDraft.trim() }) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Uji jawaban gagal.');
      const output = String(data.reply || 'FAIL: AI tidak memberi hasil uji.');
      const passed = /^PASS\b/i.test(output);
      setKnowledgeTest(output);
      setKnowledgePassed(passed && draftSaved);
      setKnowledgeStatus(passed ? (draftSaved ? 'Uji lulus. Draft siap diterbitkan.' : 'Uji lulus. Simpan draft sebelum menerbitkan.') : 'Uji belum lulus. Perbaiki draft lalu uji ulang.');
    } catch (error) { setKnowledgeStatus(error.message || 'Uji jawaban gagal.'); }
    finally { setBusy(false); }
  };

  const publishDraft = async () => {
    if (!selectedTicket || !draftSaved || !knowledgePassed) return;
    const adminUser = auth.currentUser;
    if (!adminUser) return;
    setBusy(true);
    try {
      const draftRef = doc(dbFirestore, 'ai_knowledge_drafts', selectedTicket.id);
      const ticketRef = doc(dbFirestore, 'ai_tickets', selectedTicket.id);
      const draft = await runTransaction(dbFirestore, async (transaction) => {
        const [draftSnap, ticketSnap] = await Promise.all([transaction.get(draftRef), transaction.get(ticketRef)]);
        if (!draftSnap.exists() || !ticketSnap.exists() || ticketSnap.data().status !== 'done') {
          throw new Error('Draft atau laporan selesai tidak ditemukan.');
        }
        const currentDraft = draftSnap.data();
        if (currentDraft.status === 'published') return { alreadyPublished: true, text: currentDraft.text };
        transaction.update(draftRef, { status: 'publishing', testPassed: true, updatedAt: serverTimestamp() });
        return { alreadyPublished: false, text: currentDraft.text };
      });
      if (!draft.alreadyPublished) {
        const knowledgeRef = push(dbRef(db, 'admin/aiKnowledge/entries'));
        try {
          await dbSet(knowledgeRef, {
            text: draft.text,
            sourceTicketId: selectedTicket.id,
            createdAt: Date.now(),
            createdBy: adminUser.uid,
          });
          await updateDoc(draftRef, {
            status: 'published',
            publishedAt: serverTimestamp(),
            publishedBy: adminUser.uid,
          });
          await addDoc(collection(dbFirestore, 'admin_ai_memory', selectedTicket.id, 'events'), {
            action: 'knowledge_published',
            actorUid: adminUser.uid,
            note: draft.text.slice(0, 300),
            createdAt: serverTimestamp(),
          });
        } catch (publishError) {
          await updateDoc(draftRef, { status: 'draft', testPassed: false, updatedAt: serverTimestamp() }).catch(() => {});
          throw publishError;
        }
      }
      await dbUpdate(dbRef(db, 'admin/aiKnowledge'), {
        updatedAt: Date.now(),
        updatedBy: adminUser.email || 'Administrator',
      });
      setKnowledgeStatus('Draft sudah diterbitkan ke Database Pengetahuan AI.');
      setDraftStatus('published');
    } catch (error) { setKnowledgeStatus(error.message || 'Draft belum bisa diterbitkan.'); }
    finally { setBusy(false); }
  };

  const panelClass = `rounded-2xl border ${isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-900'}`;
  const inputClass = `w-full rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-sky-500 ${isDarkMode ? 'border-slate-700 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-900'}`;
  return (
    <div className="flex h-[calc(100dvh-100px)] min-h-[520px] flex-col gap-3 md:flex-row">
      <section className={`${panelClass} flex w-full flex-col overflow-hidden md:w-[34%]`}>
        <div className="border-b border-inherit p-3">
          <div className="flex items-center gap-2"><Ticket size={16} className="text-sky-500"/><h2 className="text-sm font-bold">Laporan & Saran</h2></div>
          <div className="mt-3 flex gap-1 overflow-x-auto">
            {[['all', 'Semua'], ['open', 'Baru'], ['in_progress', 'Dikerjakan'], ['done', 'Selesai']].map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)} className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${filter === value ? 'bg-sky-600 text-white' : 'bg-slate-500/10 text-current'}`}>{label}</button>)}
          </div>
          {hasMoreTickets && <button type="button" disabled={loadingMore} onClick={loadMoreTickets} className="m-3 rounded-lg bg-slate-500/10 px-3 py-2 text-[10px] font-bold disabled:opacity-50">{loadingMore ? 'Memuat…' : 'Muat 100 laporan berikutnya'}</button>}
        </div>
        <div className="flex-1 overflow-y-auto">
          {visibleTickets.length === 0 ? <p className="p-5 text-center text-xs opacity-60">Belum ada laporan di filter ini.</p> : visibleTickets.map((ticket) => (
            <button type="button" key={ticket.id} onClick={() => { setSelectedId(ticket.id); setAssistantReply(''); }} className={`w-full border-b border-inherit p-3 text-left ${selectedId === ticket.id ? 'bg-sky-500/10' : 'hover:bg-slate-500/5'}`}>
              <div className="flex items-center justify-between gap-2"><span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[9px] font-bold">{categoryLabels[ticket.category] || 'Laporan'}</span><span className="text-[9px] opacity-60">{localTime(ticket.updatedAt)}</span></div>
              <p className="mt-1.5 line-clamp-2 text-xs font-bold">{ticket.summary}</p>
              <p className="mt-1 text-[10px] text-sky-600">{statusLabels[ticket.status] || ticket.status}</p>
            </button>
          ))}
        </div>
      </section>

      <section className={`${panelClass} flex min-h-0 flex-1 flex-col overflow-y-auto p-4`}>
        {!selectedTicket ? <div className="m-auto text-center opacity-60"><Ticket className="mx-auto mb-2"/><p className="text-sm">Pilih laporan untuk mulai meninjau.</p></div> : <>
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-wide text-sky-600">{categoryLabels[selectedTicket.category] || 'Laporan'} · {selectedTicket.userName || 'Pengguna'}</p><h2 className="mt-1 text-lg font-extrabold">{selectedTicket.summary}</h2><p className="mt-1 text-[10px] opacity-60">Dikirim {localTime(selectedTicket.createdAt)} · tiket {selectedTicket.id.slice(0, 8)}</p></div>
            <span className="rounded-full bg-slate-500/10 px-3 py-1 text-[10px] font-bold">{statusLabels[selectedTicket.status] || selectedTicket.status}</span>
          </div>
          <div className={`mt-4 whitespace-pre-wrap rounded-xl p-3 text-xs leading-relaxed ${isDarkMode ? 'bg-slate-800' : 'bg-slate-50'}`}>{selectedTicket.description}</div>

          <div className="mt-4 grid gap-2 sm:grid-cols-[180px_1fr_auto]">
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}><option value="open">Baru</option><option value="in_progress">Sedang dikerjakan</option><option value="done">Selesai</option></select>
            <input value={adminNote} onChange={(event) => setAdminNote(event.target.value)} placeholder="Catatan progres atau hasil" className={inputClass}/>
            <button type="button" disabled={busy} onClick={() => updateTicket()} className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Simpan progres</button>
          </div>

          <div className={`mt-5 rounded-2xl border p-3 ${isDarkMode ? 'border-violet-900 bg-violet-950/20' : 'border-violet-200 bg-violet-50/60'}`}>
            <h3 className="flex items-center gap-2 text-xs font-extrabold"><Brain size={15} className="text-violet-500"/> Asisten Trengdi AI · Admin</h3>
            <p className="mt-1 text-[10px] opacity-70">Asisten membaca laporan dan riwayat kerja tiket ini. Perubahan status tetap tercatat pada tiket.</p>
            {events.length > 0 && <div className="mt-2 max-h-24 space-y-1 overflow-y-auto">{events.slice(-5).map((item) => <p key={item.id} className="text-[10px] opacity-70"><b>{item.role === 'assistant' ? 'AI' : item.role === 'admin' ? 'Admin' : item.action}:</b> {item.note}</p>)}</div>}
            {assistantReply && <div className="mt-2 whitespace-pre-wrap rounded-xl bg-white/70 p-2 text-xs dark:bg-slate-900/60">{assistantReply}</div>}
            <form onSubmit={sendAssistantMessage} className="mt-2 flex gap-2">
              <input value={assistantInput} onChange={(event) => setAssistantInput(event.target.value)} placeholder="Contoh: live chat sudah aman" className={inputClass}/>
              <button type="submit" disabled={busy || !assistantInput.trim()} aria-label="Tanya Asisten Admin" className="rounded-xl bg-violet-600 px-3 text-white disabled:opacity-50"><Send size={15}/></button>
            </form>
          </div>

          <details className={`mt-4 rounded-2xl border p-3 ${isDarkMode ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'}`}>
            <summary className="cursor-pointer text-xs font-bold">Usulkan ke Database Pengetahuan AI</summary>
            <p className="mt-2 text-[10px] opacity-70">Hanya laporan selesai yang bisa diusulkan. Draft perlu lolos uji jawaban sebelum diterbitkan.</p>
            <textarea value={knowledgeDraft} onChange={(event) => { setKnowledgeDraft(event.target.value); setKnowledgePassed(false); setDraftSaved(false); }} rows={4} className={`${inputClass} mt-2`} placeholder="Tulis fakta atau panduan yang sudah diverifikasi admin"/>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busy || selectedTicket.status !== 'done' || knowledgeDraft.trim().length < 20} onClick={saveDraft} className="rounded-lg bg-slate-600 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-40">{draftSaved ? 'Draft tersimpan' : 'Simpan draft'}</button>
              <button type="button" disabled={busy || !knowledgeDraft.trim()} onClick={testDraft} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-40"><Sparkles size={12}/>Uji Jawaban</button>
              <button type="button" disabled={busy || !draftSaved || !knowledgePassed || draftStatus === 'published'} onClick={publishDraft} className="rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-40">{draftStatus === 'published' ? 'Sudah terbit' : 'Terbitkan'}</button>
            </div>
            {knowledgeTest && <p className="mt-2 text-xs">{knowledgeTest}</p>}
            {knowledgeStatus && <p role="status" className="mt-2 text-[10px]">{knowledgeStatus}</p>}
          </details>
        </>}
        {notice && <p role="status" className={`mt-3 rounded-xl p-2 text-xs ${notice.includes('gagal') || notice.includes('Gagal') ? 'bg-rose-500/10 text-rose-600' : 'bg-emerald-500/10 text-emerald-600'}`}>{notice}</p>}
      </section>
    </div>
  );
};

export default AdminTicketQueue;
