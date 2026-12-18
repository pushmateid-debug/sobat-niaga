import React, { useEffect, useState } from 'react';
import { onValue, ref, update } from 'firebase/database';
import Swal from 'sweetalert2';
import { db } from '../config/firebase';
import { reservedFlashStock } from '../utils/flashSalePricing';

const localDate = value => {
  const date = new Date(value || 0);
  return value && Number.isFinite(date.getTime())
    ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
};

export default function FlashSaleAdmin({ products }) {
  const [event, setEvent] = useState(null);
  const [form, setForm] = useState({ start: '', end: '', max: 20, share: 0, active: false });
  const [newEvent, setNewEvent] = useState(false);
  useEffect(() => onValue(ref(db, 'admin/flashDeal'), snapshot => {
    const data = snapshot.val();
    setEvent(data);
    setForm({ start: localDate(data?.startTime), end: localDate(data?.endTime),
      max: data?.maxProducts || 20, share: data?.platformShare || 0, active: !!data?.isActive });
  }), []);
  const change = (key, value) => setForm(current => ({ ...current, [key]: value }));
  async function save(e) {
    e.preventDefault();
    if (!form.start || !form.end || new Date(form.end) <= new Date(form.start) ||
        !Number.isInteger(Number(form.max)) || Number(form.max) < 1 ||
        Number(form.share) < 0 || Number(form.share) > 100) {
      Swal.fire('Data belum valid', 'Periksa jadwal, jumlah produk, dan subsidi.', 'warning'); return;
    }
    if (!newEvent && Object.values(event?.selectedProducts || {}).filter(v => v && typeof v === 'object').length > Number(form.max)) {
      Swal.fire('Kuota terlalu kecil', 'Jumlah produk yang disetujui melebihi batas.', 'warning'); return;
    }
    if (form.active && !newEvent && event?.id) {
      const saleKey = 'platform_' + event.id;
      const draft = { ...event, isActive: true, endTime: new Date(form.end).toISOString() };
      const unavailable = products.some(p => {
        const entry = event.selectedProducts?.[p.id];
        if (!entry || typeof entry !== 'object') return false;
        const remaining = Number(entry.stock) - Number(p.flashSaleUsage?.[saleKey] || 0);
        return remaining > Number(p.stock) - reservedFlashStock(p, draft, Date.now(), saleKey);
      });
      if (unavailable) {
        Swal.fire('Stok tidak cukup', 'Ada produk dengan kuota yang sudah dialokasikan ke promosi lain.', 'warning'); return;
      }
    }
    try {
      const id = newEvent || !event?.id ? 'event_' + Date.now() : event.id;
      await update(ref(db, 'admin/flashDeal'), {
        id, startTime: new Date(form.start).toISOString(), endTime: new Date(form.end).toISOString(),
        maxProducts: Number(form.max), platformShare: Number(form.share), isActive: form.active,
        ...(newEvent || !event?.id ? { selectedProducts: null } : {})
      });
      setNewEvent(false);
      Swal.fire('Tersimpan', 'Event Flash Sale diperbarui.', 'success');
    } catch (error) { Swal.fire('Gagal', error.message, 'error'); }
  }
  async function moderate(product, approve) {
    const proposal = product.flashSaleProposal;
    if (!event?.id || proposal?.eventId !== event.id) {
      Swal.fire('Event berubah', 'Pengajuan bukan untuk event saat ini.', 'warning'); return;
    }
    const selected = { ...(event.selectedProducts || {}) };
    if (approve && !selected[product.id] && Object.values(selected).filter(v => v && typeof v === 'object').length >= Number(event.maxProducts || 0)) {
      Swal.fire('Kuota penuh', 'Batas produk event sudah tercapai.', 'warning'); return;
    }
    if (approve && (!(proposal.discountPercent > 0 && proposal.discountPercent < 100) ||
        !Number.isInteger(Number(proposal.stock)) || proposal.stock < 1 || proposal.stock > Number(product.stock))) {
      Swal.fire('Pengajuan tidak valid', 'Diskon atau stok perlu diperiksa.', 'warning'); return;
    }
    const saleKey = 'platform_' + event.id;
    const used = Number(product.flashSaleUsage?.[saleKey] || 0);
    if (approve && (Number(proposal.stock) < used || Number(proposal.stock) - used >
        Number(product.stock) - reservedFlashStock(product, { ...event, isActive: true }, Date.now(), saleKey))) {
      Swal.fire('Kuota tidak tersedia', 'Sebagian stok sudah dialokasikan ke Flash Sale lain.', 'warning'); return;
    }
    try {
      await update(ref(db), {
        ['admin/flashDeal/selectedProducts/' + product.id]: approve ? {
          discountPercent: Number(proposal.discountPercent), stock: Number(proposal.stock)
        } : null,
        ['products/' + product.id + '/flashSaleProposal/status']: approve ? 'approved' : 'rejected'
      });
    } catch (error) { Swal.fire('Gagal', error.message, 'error'); }
  }
  const pending = products.filter(p => p.flashSaleProposal?.eventId === event?.id && p.flashSaleProposal?.status === 'pending');
  const approved = products.filter(p => typeof event?.selectedProducts?.[p.id] === 'object' && event.selectedProducts[p.id]);
  return <section className="space-y-5 rounded-2xl border border-slate-300/40 p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-xl font-bold">Event Flash Sale</h3>
      <button type="button" onClick={() => { setNewEvent(true); setForm({ start: '', end: '', max: 20, share: 0, active: false }); }} className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white">Buat event baru</button>
    </div>
    {newEvent && <p className="text-sm text-amber-600">Menyimpan event baru mengganti event platform saat ini.</p>}
    <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
      <label className="grid gap-1 text-sm">Mulai<input required type="datetime-local" className="rounded border bg-transparent p-2" value={form.start} onChange={e => change('start', e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Berakhir<input required type="datetime-local" className="rounded border bg-transparent p-2" value={form.end} onChange={e => change('end', e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Maksimal produk<input required type="number" min="1" className="rounded border bg-transparent p-2" value={form.max} onChange={e => change('max', e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Bagian diskon platform (%)<input required type="number" min="0" max="100" className="rounded border bg-transparent p-2" value={form.share} onChange={e => change('share', e.target.value)} /></label>
      <p className="text-xs text-slate-500">0% ditanggung seller, 100% ditanggung platform. Nilai di antaranya membagi diskon.</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={e => change('active', e.target.checked)} /> Aktifkan sesuai jadwal</label>
      <button className="rounded-xl bg-sky-600 p-3 font-bold text-white md:col-span-2">Simpan event</button>
    </form>
    <h4 className="font-bold">Pengajuan seller ({pending.length})</h4>
    {!pending.length && <p className="text-sm text-slate-500">Belum ada pengajuan untuk event ini.</p>}
    {pending.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-300/40 p-3">
      <div><p className="font-bold">{p.name}</p><p className="text-xs">Diskon {p.flashSaleProposal.discountPercent}% · Kuota {p.flashSaleProposal.stock}</p></div>
      <div className="flex gap-2"><button onClick={() => moderate(p, true)} className="rounded bg-green-600 px-3 py-2 text-white">Setujui</button><button onClick={() => moderate(p, false)} className="rounded bg-red-600 px-3 py-2 text-white">Tolak</button></div>
    </div>)}
    <h4 className="font-bold">Produk disetujui ({approved.length})</h4>
    {approved.map(p => <div key={p.id} className="flex justify-between gap-2 rounded-xl border border-slate-300/40 p-3 text-sm">
      <span>{p.name} · {event.selectedProducts[p.id].discountPercent}%</span>
      <button onClick={() => moderate(p, false)} className="text-red-600">Keluarkan</button>
    </div>)}
  </section>;
}
