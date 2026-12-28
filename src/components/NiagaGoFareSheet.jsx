import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import Loader2 from './LoadingIndicator';
import { formatRupiah } from '../utils/formatIdNumber';
import './NiagaGoFareSheet.css';

export default function NiagaGoFareSheet({ order, onClose, onConfirm }) {
  const [amount, setAmount] = useState('3000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const busyRef = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const value = Number(amount);
  const valid = Number.isSafeInteger(value) && value > 0 && Number.isSafeInteger(Number(order.price) + value);
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === 'Escape' && !busyRef.current) closeRef.current();
      if (event.key === 'Tab') {
        const items = [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled])') || [])];
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', handleKey);
      previous?.focus?.();
    };
  }, []);
  const step = (delta) => setAmount(String(Math.max(0, Math.min(Number.MAX_SAFE_INTEGER - Number(order.price), (Number(amount) || 0) + delta))));
  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try { await onConfirm(order, value); }
    catch (err) { setError(err?.message || 'Gagal menambahkan argo. Coba lagi.'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return createPortal(
    <div className="ng-fare-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="ng-fare-title" className="ng-fare-sheet">
        <div className="ng-fare-handle" />
        <div className="flex items-start justify-between gap-3">
          <div><h2 id="ng-fare-title" className="text-xl font-bold">Tambahkan argo</h2><p className="mt-1 text-sm text-slate-500">Isi tambahan harga agar driver melihat tawaran baru.</p></div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Tutup" className="rounded-full p-2 bg-slate-100 text-slate-700"><X size={19} /></button>
        </div>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label htmlFor="ng-fare-amount" className="block text-sm font-semibold">Tambahan argo</label>
          <div className="flex items-center gap-2 rounded-xl border border-slate-300 p-2">
            <span className="pl-2 font-bold text-slate-500">Rp</span>
            <input id="ng-fare-amount" ref={inputRef} inputMode="numeric" value={amount ? Number(amount).toLocaleString('id-ID') : ''} onChange={e => { const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 10); setAmount(digits); }} className="min-w-0 flex-1 bg-transparent text-lg font-bold outline-none" />
            <div className="flex flex-col">
              <button type="button" aria-label="Tambah seribu rupiah" onClick={() => step(1000)} className="rounded bg-slate-100 p-1"><ChevronUp size={18} /></button>
              <button type="button" aria-label="Kurangi seribu rupiah" onClick={() => step(-1000)} className="rounded bg-slate-100 p-1"><ChevronDown size={18} /></button>
            </div>
          </div>
          <div className="rounded-xl bg-sky-50 p-3 text-sm text-slate-700">
            <div className="flex justify-between"><span>Harga sekarang</span><strong>{formatRupiah(order.price)}</strong></div>
            <div className="mt-2 flex justify-between text-sky-700"><span>Total tawaran baru</span><strong>{formatRupiah(Number(order.price) + (valid ? value : 0))}</strong></div>
          </div>
          <p className="text-xs text-slate-500">Penawaran driver sebelumnya akan diperbarui setelah harga berubah.</p>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={!valid || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-3 font-bold text-white disabled:opacity-50">{busy && <Loader2 size={17} className="animate-spin" />} Simpan argo</button>
        </form>
      </section>
    </div>, document.body
  );
}
