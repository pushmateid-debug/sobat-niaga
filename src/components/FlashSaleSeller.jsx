import React, { useState } from 'react';
import { ref, update } from 'firebase/database';
import Swal from 'sweetalert2';
import { db } from '../config/firebase';
import { useFlashSale } from '../hooks/useFlashSale';
import { reservedFlashStock } from '../utils/flashSalePricing';

const localDate = value => {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function FlashSaleSeller({ products, user }) {
  const { event } = useFlashSale();
  const [productId, setProductId] = useState('');
  const [mode, setMode] = useState('platform');
  const [percent, setPercent] = useState('');
  const [stock, setStock] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const product = products.find(p => p.id === productId);

  function choose(id) {
    setProductId(id);
    const p = products.find(item => item.id === id);
    const sale = mode === 'seller' ? p?.sellerFlashSale : p?.flashSaleProposal;
    setPercent(sale?.discountPercent || '');
    setStock(sale?.stock || '');
    setStart(localDate(sale?.startTime));
    setEnd(localDate(sale?.endTime));
  }

  async function save(e) {
    e.preventDefault();
    const discountPercent = Number(percent), quota = Number(stock);
    if (!user?.uid || !product || discountPercent <= 0 || discountPercent >= 100 ||
        !Number.isInteger(quota) || quota < 1 || quota > Number(product.stock)) {
      Swal.fire('Periksa data', 'Diskon harus 1–99% dan kuota tidak boleh melebihi stok produk.', 'warning');
      return;
    }
    if (mode === 'platform' && !event?.id) {
      Swal.fire('Campaign belum tersedia', 'Tunggu admin membuat event Flash Sale.', 'info');
      return;
    }
    if (mode === 'seller' && (!start || !end || new Date(end) <= new Date(start))) {
      Swal.fire('Jadwal tidak valid', 'Waktu berakhir harus setelah waktu mulai.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const data = { discountPercent, stock: quota };
      if (mode === 'platform') {
        await update(ref(db, 'products/' + productId), {
          flashSaleProposal: { ...data, eventId: event.id, status: 'pending', submittedAt: new Date().toISOString() }
        });
      } else {
        const previous = product.sellerFlashSale;
        const id = previous?.id && new Date(previous.endTime).getTime() > Date.now()
          ? previous.id : 'sale_' + Date.now();
        const saleKey = 'seller_' + id;
        const used = Number(product.flashSaleUsage?.[saleKey] || 0);
        if (quota < used || quota - used > Number(product.stock) - reservedFlashStock(product, event, Date.now(), saleKey)) {
          Swal.fire('Kuota tidak tersedia', 'Sebagian stok sudah dialokasikan ke Flash Sale lain.', 'warning');
          return;
        }
        await update(ref(db, 'products/' + productId), {
          sellerFlashSale: { ...data, id, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString() }
        });
      }
      Swal.fire('Tersimpan', mode === 'platform' ? 'Pengajuan menunggu persetujuan admin.' : 'Flash Sale toko diperbarui.', 'success');
    } catch (error) {
      Swal.fire('Gagal', error.message, 'error');
    } finally { setSaving(false); }
  }

  return <section className="space-y-5 rounded-2xl border border-slate-300/40 p-4">
    <h2 className="text-xl font-bold">Promosi / Flash Sale</h2>
    <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
      <label className="grid gap-1 text-sm">Jenis promosi
        <select className="rounded border bg-transparent p-2" value={mode} onChange={e => { setMode(e.target.value); setProductId(''); setPercent(''); setStock(''); }}>
          <option value="platform">Ajukan ke campaign platform</option><option value="seller">Flash Sale toko</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">Produk
        <select required className="rounded border bg-transparent p-2" value={productId} onChange={e => choose(e.target.value)}>
          <option value="">Pilih produk</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Diskon (%)<input required type="number" min="1" max="99" className="rounded border bg-transparent p-2" value={percent} onChange={e => setPercent(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Kuota Flash Sale<input required type="number" min="1" max={product?.stock || 1} className="rounded border bg-transparent p-2" value={stock} onChange={e => setStock(e.target.value)} /></label>
      {mode === 'seller' && <>
        <label className="grid gap-1 text-sm">Mulai<input required type="datetime-local" className="rounded border bg-transparent p-2" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="grid gap-1 text-sm">Berakhir<input required type="datetime-local" className="rounded border bg-transparent p-2" value={end} onChange={e => setEnd(e.target.value)} /></label>
      </>}
      <p className="text-xs text-slate-500">{mode === 'seller' ? 'Diskon ditanggung penuh oleh seller.' : 'Sumber subsidi ditentukan admin saat event disetujui.'}</p>
      <button disabled={saving} className="rounded-xl bg-sky-600 p-3 font-bold text-white disabled:opacity-50">Simpan promosi</button>
    </form>
    <div className="space-y-2">
      <h3 className="font-bold">Status produk</h3>
      {products.filter(p => p.flashSaleProposal || p.sellerFlashSale).map(p => <div key={p.id} className="rounded-xl border border-slate-300/40 p-3 text-sm">
        <p className="font-bold">{p.name}</p>
        {p.flashSaleProposal && <p>Campaign platform · {p.flashSaleProposal.status === 'approved' ? 'Disetujui' : p.flashSaleProposal.status === 'rejected' ? 'Ditolak' : 'Menunggu persetujuan'}
          {p.flashSaleProposal.status === 'approved' && p.flashSaleProposal.eventId === event?.id && ` · Platform menanggung ${event.platformShare || 0}% dari diskon`}
        </p>}
        {p.sellerFlashSale && <p>Flash Sale toko · Diskon seller {p.sellerFlashSale.discountPercent}%</p>}
      </div>)}
    </div>
  </section>;
}
