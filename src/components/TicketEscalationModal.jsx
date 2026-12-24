import React, { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../config/firebase';
import { Loader2, X } from 'lucide-react';

const TicketEscalationModal = ({ user, suggestion, isDarkMode, onClose, onCreated }) => {
  const [category, setCategory] = useState(suggestion?.category || 'bug');
  const [summary, setSummary] = useState(suggestion?.summary || '');
  const [description, setDescription] = useState(suggestion?.description || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!user?.uid || busy) return;
    setBusy(true);
    setError('');
    try {
      const createTicket = httpsCallable(functions, 'createAiTicket');
      const result = await createTicket({ category, summary, description, userName: user.displayName || 'Pengguna', sourceChatId: `ai:${user.uid}` });
      onCreated(result.data);
    } catch (submitError) {
      console.error('Gagal mengirim laporan ke admin:', submitError);
      const code = String(submitError?.code || '').replace(/^functions\//, '');
      const messages = {
        unauthenticated: 'Sesi login kamu sudah berakhir. Masuk kembali lalu coba kirim lagi.',
        'permission-denied': 'Akun ini belum diizinkan mengirim laporan. Hubungi admin melalui Chat Admin.',
        'invalid-argument': submitError?.message || 'Periksa kembali kategori, ringkasan, dan detail laporan.',
        unavailable: 'Layanan laporan sedang tidak terhubung. Coba lagi beberapa saat.',
        'not-found': 'Layanan laporan admin belum aktif. Admin perlu mengaktifkan fungsi pengiriman laporan.',
        internal: 'Server laporan admin sedang bermasalah. Laporan belum terkirim; coba lagi nanti atau hubungi admin lewat Chat Admin.'
      };
      setError(messages[code] || submitError?.message || 'Laporan belum terkirim. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const fieldClass = `mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-500 ${isDarkMode ? 'border-slate-700 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-900'}`;
  return (
    <div className="fixed inset-0 z-[1400] flex items-end justify-center bg-black/55 p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="ticket-title">
      <form onSubmit={submit} className={`w-full max-w-lg rounded-2xl border p-4 shadow-2xl ${isDarkMode ? 'border-slate-700 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-900'}`}>
        <div className="mb-3 flex items-start justify-between">
          <div><h2 id="ticket-title" className="font-bold">Teruskan ke Admin</h2><p className="mt-1 text-xs opacity-70">Cek ringkasan ini sebelum masuk ke antrean admin.</p></div>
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
