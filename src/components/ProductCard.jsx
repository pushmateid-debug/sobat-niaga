import React, { useEffect, useState } from 'react';
import { MapPin, Star, ImageOff } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { db } from '../config/firebase';
import { get, ref } from 'firebase/database';

const sellerLocationRequests = new Map();

const getSellerLocation = (sellerId) => {
  if (!sellerId) return Promise.resolve('');
  if (!sellerLocationRequests.has(sellerId)) {
    sellerLocationRequests.set(
      sellerId,
      get(ref(db, `users/${sellerId}/sellerInfo/storeAddress`))
        .then((snapshot) => String(snapshot.val() || '').trim())
        .catch(() => '')
    );
  }
  return sellerLocationRequests.get(sellerId);
};

const ProductCard = ({ product, onClick, onPrefetch, className, home = false }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const [imageError, setImageError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [storeLocation, setStoreLocation] = useState(
    product.storeAddress || product.storeLocation || product.location || ''
  );
  const currentPrice = product.flashQuote?.sale ? product.flashQuote.price : Number(String(product.price || '').replace(/[^\d]/g, '')) || 0;
  const originalPrice = product.flashQuote?.sale ? product.flashQuote.basePrice : Number(product.originalPrice) || 0;
  const discountPercent = originalPrice > currentPrice && currentPrice > 0
    ? Math.round((1 - currentPrice / originalPrice) * 100)
    : 0;

  useEffect(() => {
    const savedLocation = product.storeAddress || product.storeLocation || product.location;
    if (savedLocation) {
      setStoreLocation(savedLocation);
      return undefined;
    }

    let isCurrent = true;
    setStoreLocation('');
    getSellerLocation(product.sellerId).then((location) => {
      if (isCurrent) setStoreLocation(location);
    });
    return () => { isCurrent = false; };
  }, [product.location, product.sellerId, product.storeAddress, product.storeLocation]);

  return (
    <div
      onClick={onClick} 
      onPointerEnter={onPrefetch ? () => onPrefetch(product) : undefined}
      onTouchStart={onPrefetch ? () => onPrefetch(product) : undefined}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick(event); } } : undefined}
      className={`trengdi-product-card rounded-xl border overflow-hidden transition-[transform,opacity] duration-300 cursor-pointer group ${className || ''} ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white'}`}
    >
      <div className={`relative aspect-square overflow-hidden flex items-center justify-center ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
        {discountPercent > 0 && <span className="trengdi-discount absolute left-2 top-2 z-10 rounded-md px-1.5 py-1 text-[10px] font-bold">-{discountPercent}%</span>}
        {product.isRecommended && product.reviewRecommendationEligible !== false && (
          <span className="absolute right-2 top-2 z-10 rounded-md bg-sky-600 px-1.5 py-1 text-[10px] font-bold text-white">Rekomendasi</span>
        )}
        {!isLoaded && !imageError && (
          <div className="absolute inset-0 bg-gray-200/50 dark:bg-slate-700 animate-pulse pointer-events-none" />
        )}
        
        {imageError ? (
          <div className="flex flex-col items-center justify-center p-2 text-center text-gray-400">
            <ImageOff size={24} className="mb-1 opacity-60" />
            <span className="text-[10px]">Gambar offline</span>
          </div>
        ) : (
          <img 
            src={product.image?.includes('res.cloudinary.com') ? product.image.replace('/upload/', `/upload/c_limit,w_480,${home ? 'f_webp' : 'f_auto'},q_auto/`) : product.image}
            srcSet={product.image?.includes('res.cloudinary.com') && product.image.includes('/upload/')
              ? (home ? [160, 320, 480] : [320, 480, 640]).map(width => `${product.image.replace('/upload/', `/upload/c_limit,w_${width},${home ? 'f_webp' : 'f_auto'},q_auto/`)} ${width}w`).join(', ')
              : undefined}
            sizes={home ? "(max-width: 767px) 46vw, (max-width: 1279px) 22vw, 16vw" : "(max-width: 767px) 46vw, (max-width: 1279px) 22vw, 16vw"}
            alt={product.name || 'Produk'} 
            loading="lazy"
            decoding="async"
            width="480"
            height="480"
            onLoad={() => setIsLoaded(true)}
            onError={() => setImageError(true)}
            className={`w-full h-full object-cover group-hover:scale-105 transition-[transform,opacity] duration-300 ${isLoaded ? 'opacity-100' : 'opacity-0'}`} 
          />
        )}
      </div>
      <div className="p-3">
        <h3 className={`text-sm font-bold line-clamp-2 mb-1 h-10 ${isDarkMode ? 'text-gray-100' : 'trengdi-ink'}`}>{product.name}</h3>
        <div className="mb-2 flex items-center">
          <span className={`inline-flex items-center gap-1 rounded border border-amber-300/80 px-1.5 py-0.5 text-[10px] font-semibold dark:border-amber-400/40 ${isDarkMode ? 'text-white' : 'text-slate-800'}`}>
            <Star size={11} className="fill-yellow-400 text-yellow-400" />
            {Number(product.reviewCount) > 0 && Number(product.rating) > 0 ? Number(product.rating).toFixed(1).replace('.', ',') : '—'}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <p className={`font-price min-w-0 truncate text-sm font-black tracking-wide ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>{product.flashQuote?.sale ? 'Rp ' + currentPrice.toLocaleString('id-ID') : product.price}</p>
          <span className={`shrink-0 text-[10px] ${isDarkMode ? 'text-white' : 'text-slate-600'}`}>Terjual {product.sold ?? product.soldCount ?? '0'}</span>
        </div>
        {originalPrice > currentPrice && <p className="text-xs text-slate-400 line-through">Rp {originalPrice.toLocaleString('id-ID')}</p>}
        <div className={`mt-1 flex min-w-0 items-center gap-1 text-[10px] ${isDarkMode ? 'text-white' : 'text-slate-600'}`}>
          <MapPin size={10} className="shrink-0" />
          <span className="truncate">{storeLocation || 'Lokasi belum diatur'}</span>
        </div>
      </div>
    </div>
  );
};

export default ProductCard;
