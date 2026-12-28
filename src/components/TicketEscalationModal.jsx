import React, { useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { X } from 'lucide-react';
import Loader2 from './LoadingIndicator';
import { dbFirestore } from '../config/firebase';

const TicketEscalationModal = ({ user, suggestion, isDarkMode, onClose, onCreated }) => {
  const [category, setCategory] = useState(suggestion?.category || 'bug');
  const [summary, setSummary] = useState(suggestion?.summary || '');
  const [description, setDescription] = useState(suggestion?.description || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!user?.uid || busy) return;
    const cleanSummary = summary.trim();
    const cleanDescription = description.trim();
    if (cleanSummary.length < 6 || cleanSummary.length > 180) {
      setError('Ringkasan laporan harus 6–180 karakter.');
      return;
    }
    if (cleanDescription.length < 10 || cleanDescription.length > 4000) {
      setError('Detail laporan harus 10–4.000 karakter.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const now = Date.now();
      const ticketRef = await addDoc(collection(dbFirestore, 'ai_tickets'), {
        userId: user.uid,
        userEmail: user.email || '',
        userName: String(user.displayName || 'Pengguna').slice(0, 120),
        category,
        summary: cleanSummary,
        description: cleanDescription,
        status: 'open',
        source: 'ai_handoff',
        sourceChatId: String(suggestion?.sourceChatId || `chats/${user.uid}`).slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdAtMs: now,
        updatedBy: 'user',
        adminNote: '',
        resolutionNote: '',
        knowledgeDraft: null,
        version: 1,
      });
      await onCreated({
        ticketId: ticketRef.id,
        duplicate: false,
        category,
        summary: cleanSummary,
        description: cleanDescription,
      });
    } catch (submitError) {
      console.error('Gagal mengirim laporan ke admin:', submitError);
      setError(submitError?.code === 'permission-denied'
        ? 'Izin penyimpanan laporan ditolak. Pastikan aturan Firestore terbaru sudah dipublikasikan.'
        : 'Pesan belum terkirim. Periksa koneksi lalu coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const fieldClass = `mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-500 ${isDarkMode ? 'border-slate-700 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-900'}`;
  return (
    <div className="fixed inset-0 z-[1400] flex items-end justify-center bg-black/55 p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="ticket-title">
      <form onSubmit={submit} className={`w-full max-w-lg rounded-2xl border p-4 shadow-2xl ${isDarkMode ? 'border-slate-700 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-900'}`}>
        <div className="mb-3 flex items-start justify-between">
          <div><h2 id="ticket-title" className="font-bold">Teruskan ke Admin</h2><p className="mt-1 text-xs opacity-70">Laporan akan masuk ke antrean admin & diteruskan ke Chat Admin.</p></div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="rounded-full p-1 hover:bg-slate-500/10"><X size={18}/></button>
        </div>
        <label className="block text-xs font-bold">Kategori
          <select value={category} onChange={(event) => setCategory(event.target.value)} className={fieldClass}>
            <option value="bug">Bug / kendala</option><option value="suggestion">Saran fitur</option><option value="complaint">Keluhan</option><option value="refund">Refund</option><option value="other">Lainnya</option>
          </select>
        </label>
        <label className="mt-3 block text-xs font-bold">Ringkasan
          <input value={summary} onChange={(event) => setSummary(event.target.value)} required maxLength={180} minLength={6} className={fieldClass}/>
        </label>
        <label className="mt-3 block text-xs font-bold">Detail
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={4000} minLength={10} rows={5} className={fieldClass}/>
        </label>
        {error && <p role="alert" className="mt-3 text-xs text-rose-500">{error}</p>}
        <button disabled={busy} type="submit" className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
          {busy && <Loader2 className="animate-spin" size={16}/>} {busy ? 'Mengirim laporan…' : 'Kirim ke Admin'}
        </button>
      </form>
    </div>
  );
};

export default TicketEscalationModal;
