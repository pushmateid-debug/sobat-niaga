import React, { useEffect, useState } from 'react';
import { ref, onValue, get, query, orderByChild, equalTo } from 'firebase/database';
import { marketplaceApi } from '../utils/marketplaceApi';
import { db } from '../config/firebase';

export default function SellerProductReviews({ sellerId, products = [], focusProductId, focusReviewId }) {
  const [reviews, setReviews] = useState([]);
  const [legacyReviews, setLegacyReviews] = useState([]);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState('');
  const [showAll, setShowAll] = useState(false);
  const productKeys = JSON.stringify(products.filter(p => p.sellerId === sellerId).map(p => String(p.id)).sort());
  useEffect(() => {
    let active = true;
    Promise.all(JSON.parse(productKeys).map(async id => {
      const snapshot = await get(query(ref(db, 'reviews'), orderByChild('productId'), equalTo(id)));
      return Object.entries(snapshot.val() || {}).filter(([, r]) => !r.sellerId)
        .map(([key, r]) => ({ id: key, ...r }));
    })).then(groups => { if (active) setLegacyReviews(groups.flat()); })
      .catch(() => { if (active) setError('Ulasan lama belum dapat dimuat.'); });
    return () => { active = false; };
  }, [productKeys]);
  useEffect(() => {
    if (!sellerId) return undefined;
    return onValue(query(ref(db, 'reviews'), orderByChild('sellerId'), equalTo(sellerId)), snapshot => {
      setReviews(Object.entries(snapshot.val() || {}).map(([id, review]) => ({ id, ...review })));
    }, () => setError('Ulasan belum dapat dimuat.'));
  }, [sellerId]);
  const reply = async id => {
    if (busy || !drafts[id]?.trim()) return;
    setBusy(id);
    setError('');
    try {
      await marketplaceApi('updateProductReview', { reviewId: id, mode: 'reply', reply: drafts[id] });
      setDrafts(prev => ({ ...prev, [id]: '' }));
    } catch (err) { setError(err.message || 'Balasan belum tersimpan.'); }
    finally { setBusy(''); }
  };
  return <section className="space-y-3 p-4">
    <h2 className="text-xl font-bold">Ulasan Produk</h2>
    {focusProductId && !showAll && <button className="text-sm text-sky-500 underline" onClick={() => setShowAll(true)}>Lihat semua ulasan</button>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
    {!reviews.length && !legacyReviews.length && <p className="text-sm text-slate-500">Belum ada ulasan yang dapat dibalas.</p>}
    {[...new Map([...legacyReviews, ...reviews].map(r => [r.id, r])).values()]
      .filter(r => !focusProductId || showAll || String(r.productId) === String(focusProductId))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(review => <article key={review.id} className="rounded-xl border border-slate-400/40 p-4">
      {review.id === focusReviewId && <p className="text-xs font-bold text-sky-500">Ulasan dari notifikasi</p>}
      <p className="font-bold">{review.productName}</p>
      <p className="text-sm">{review.buyerName} · {review.rating}/5</p>
      <p className="my-2 whitespace-pre-wrap text-sm">{review.comment}</p>
      {review.reply ? <p className="rounded-lg bg-slate-500/10 p-2 text-sm">Balasan Anda: {review.reply}</p> : <>
        <textarea value={drafts[review.id] || ''} maxLength={4000} placeholder="Tulis satu balasan"
          onChange={e => setDrafts(prev => ({ ...prev, [review.id]: e.target.value }))}
          className="w-full rounded-lg border border-slate-400 bg-transparent p-2 text-sm" />
        <button disabled={!!busy || !drafts[review.id]?.trim()} onClick={() => reply(review.id)}
          className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Kirim balasan</button>
      </>}
    </article>)}
  </section>;
}
