import React, { useState } from 'react';
import { Star, X } from 'lucide-react';
import { uploadToCloudinary } from '../utils/cloudinaryUpload';

const fresh = (review = {}) => ({
  rating: Number(review.rating) || 5,
  comment: review.comment || '',
  evidenceUrl: review.evidenceUrl || review.imageUrl || review.videoUrl || '',
  evidenceType: review.evidenceType || (review.videoUrl ? 'video' : 'image'),
  file: null
});

export default function ProductReviewEditor({ items, initialReview, onClose, onSubmit }) {
  const [forms, setForms] = useState(() => items.map(() => fresh(initialReview)));
  const [courierRating, setCourierRating] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (index, patch) => setForms(prev => prev.map((form, i) => i === index ? { ...form, ...patch } : form));
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    for (const form of forms) {
      if (form.rating <= 3 && (form.comment.trim().length < 20 || (!form.file && !form.evidenceUrl))) {
        setError('Rating 1–3 memerlukan komentar minimal 20 karakter dan satu foto atau video.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      const reviews = await Promise.all(forms.map(async form => {
        let { evidenceUrl, evidenceType } = form;
        if (form.file) {
          evidenceType = form.file.type.startsWith('video/') ? 'video' : 'image';
          evidenceUrl = await uploadToCloudinary(form.file, 'sobatniaga/reviews', evidenceType);
        }
        return { rating: form.rating, comment: form.comment.trim(), evidenceUrl, evidenceType };
      }));
      await onSubmit(reviews, courierRating);
    } catch (err) {
      setError(err.message || 'Ulasan belum berhasil disimpan.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
    <form role="dialog" aria-modal="true" aria-label="Form ulasan produk" onSubmit={submit}
      className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-slate-800 shadow-xl dark:bg-slate-800 dark:text-slate-100">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-bold">{initialReview ? 'Edit ulasan' : 'Beri ulasan produk'}</h2>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Tutup"><X size={22} /></button>
      </div>
      {forms.map((form, index) => <section key={index} className="mb-5 space-y-3 rounded-xl border border-slate-300/50 p-3">
        <h3 className="font-bold">{items[index]?.name || 'Produk ' + (index + 1)}</h3>
        <p className="text-sm">Rating kualitas produk</p>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map(star => <button type="button" key={star} aria-label={star + ' bintang produk'}
            aria-pressed={form.rating === star} onClick={() => change(index, { rating: star })}>
            <Star size={27} className={star <= form.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'} />
          </button>)}
        </div>
        <textarea value={form.comment} maxLength={4000} onChange={e => change(index, { comment: e.target.value })}
          placeholder="Ceritakan kualitas produk" className="w-full rounded-lg border border-slate-400 bg-transparent p-2 text-sm" />
        <label className="block text-sm font-semibold">Foto/video {form.rating <= 3 ? '(wajib)' : '(opsional)'}
          <input type="file" accept="image/*,video/*" className="mt-1 block w-full text-xs"
            onChange={e => change(index, { file: e.target.files[0] || null })} />
        </label>
        {form.evidenceUrl && !form.file && <button type="button" className="text-xs underline"
          onClick={() => change(index, { evidenceUrl: '', evidenceType: '' })}>Hapus lampiran lama</button>}
      </section>)}
      {!initialReview && <section className="mb-4">
        <p className="mb-2 text-sm font-semibold">Rating layanan pengiriman/kurir</p>
        <div className="flex gap-1">{[1, 2, 3, 4, 5].map(star => <button type="button" key={star}
          aria-label={star + ' bintang kurir'} aria-pressed={courierRating === star} onClick={() => setCourierRating(star)}>
          <Star size={27} className={star <= courierRating ? 'fill-amber-400 text-amber-400' : 'text-slate-400'} />
        </button>)}</div>
      </section>}
      {error && <p role="alert" className="mb-3 text-sm text-red-500">{error}</p>}
      <button disabled={busy} className="w-full rounded-xl bg-sky-600 py-3 font-bold text-white disabled:opacity-50">
        {busy ? 'Menyimpan…' : initialReview ? 'Simpan edit satu kali' : 'Kirim ulasan'}
      </button>
    </form>
  </div>;
}
