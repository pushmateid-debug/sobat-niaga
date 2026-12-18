import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Frown, MapPin, SlidersHorizontal, Star } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import ProductCard from '../components/ProductCard';
import { db } from '../config/firebase';
import { get, ref } from 'firebase/database';
import { findUnsafeInput, UNSAFE_INPUT_MESSAGE } from '../utils/inputGuard';
import { reportClientSecurityEvent } from '../utils/securityTelemetry';

const sellerLocationRequests = new Map();

const loadSellerLocation = (sellerId) => {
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

const getLocation = (product, sellerLocations) => String(
  product.storeAddress || product.storeLocation || product.location || sellerLocations[product.sellerId] || ''
).trim();

const getProductBrand = (product) => String(product.brand || product.brandName || product.manufacturer || '').trim();
const getProductPrice = (product) => Number(product.price) || 0;
const hasDiscount = (product) => Number(product.originalPrice) > getProductPrice(product)
  || Number(product.discountPercent || product.discount) > 0
  || Boolean(product.voucherCode)
  || Number(product.voucherAmount) > 0;

const FilterChoice = ({ label, checked, onChange, icon }) => (
  <label className="flex cursor-pointer items-center gap-2 py-1.5 text-xs">
    <input type="checkbox" checked={checked} onChange={onChange} className="h-3.5 w-3.5 accent-[#EE4D2D]" />
    {icon}
    <span className="min-w-0 truncate">{label}</span>
  </label>
);

const FilterPanel = ({
  isDarkMode, locations, brands, selectedLocation, setSelectedLocation,
  minimumRating, setMinimumRating, selectedBrand, setSelectedBrand,
  discountOnly, setDiscountOnly, condition, setCondition,
  minPrice, setMinPrice, maxPrice, setMaxPrice, sortOrder, setSortOrder,
}) => {
  const sectionClass = `border-b py-3 last:border-0 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`;
  const headingClass = `mb-1 text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-800'}`;
  const inputClass = `w-full rounded-md border px-2 py-1.5 text-xs outline-none focus:border-[#EE4D2D] ${isDarkMode ? 'border-slate-600 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-800'}`;
  const quietClass = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="space-y-0">
      <section className={sectionClass}>
        <h2 className={headingClass}>Lokasi</h2>
        {locations.length ? locations.map((location) => (
          <FilterChoice key={location} label={location} checked={selectedLocation === location} onChange={() => setSelectedLocation(selectedLocation === location ? '' : location)} icon={<MapPin size={12} className={quietClass} />} />
        )) : <p className={`py-1 text-xs ${quietClass}`}>Lokasi belum tersedia</p>}
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Rating</h2>
        <FilterChoice label="Rating 4 ke atas" checked={minimumRating} onChange={() => setMinimumRating(!minimumRating)} icon={<Star size={12} className="fill-yellow-400 text-yellow-400" />} />
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Brand</h2>
        {brands.length ? brands.map((brand) => (
          <FilterChoice key={brand} label={brand} checked={selectedBrand === brand} onChange={() => setSelectedBrand(selectedBrand === brand ? '' : brand)} />
        )) : <p className={`py-1 text-xs ${quietClass}`}>Brand belum tersedia</p>}
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Penawaran</h2>
        <FilterChoice label="Diskon" checked={discountOnly} onChange={() => setDiscountOnly(!discountOnly)} />
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Kondisi</h2>
        {['Baru', 'Bekas'].map((item) => (
          <FilterChoice key={item} label={item} checked={condition === item} onChange={() => setCondition(condition === item ? '' : item)} />
        ))}
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Harga</h2>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Harga minimum" type="number" min="0" placeholder="Minimum" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} className={inputClass} />
          <input aria-label="Harga maksimum" type="number" min="0" placeholder="Maksimum" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} className={inputClass} />
        </div>
        <select aria-label="Urutkan harga" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} className={`${inputClass} mt-2`}>
          <option value="price-asc">Harga terendah</option>
          <option value="price-desc">Harga tertinggi</option>
          <option value="relevance">Rekomendasi</option>
        </select>
      </section>
    </div>
  );
};

const SearchResults = ({ products = [], query, onProductClick }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const isBlockedQuery = findUnsafeInput(query || '');
  const lastReportedRef = useRef('');
  const [sellerLocations, setSellerLocations] = useState({});
  const [selectedLocation, setSelectedLocation] = useState('');
  const [minimumRating, setMinimumRating] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState('');
  const [discountOnly, setDiscountOnly] = useState(false);
  const [condition, setCondition] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortOrder, setSortOrder] = useState('price-asc');

  useEffect(() => {
    if (isBlockedQuery && query && lastReportedRef.current !== query) {
      lastReportedRef.current = query;
      reportClientSecurityEvent({
        type: 'unsafe_search_results_query_blocked',
        severity: 'High',
        endpoint: '/search-results',
        evidence: query,
        actionTaken: 'Diblokir oleh inputGuard SearchResults',
      });
    }
  }, [isBlockedQuery, query]);

  useEffect(() => {
    let isCurrent = true;
    const sellerIds = [...new Set(products
      .filter((product) => product.sellerId && !product.storeAddress && !product.storeLocation && !product.location)
      .map((product) => product.sellerId))];
    Promise.all(sellerIds.map(async (sellerId) => [sellerId, await loadSellerLocation(sellerId)]))
      .then((entries) => {
        if (isCurrent) setSellerLocations((current) => ({ ...current, ...Object.fromEntries(entries) }));
      });
    return () => { isCurrent = false; };
  }, [products]);

  const searchTerms = (query || '').toLowerCase().split(' ').filter(Boolean);
  const searchMatches = isBlockedQuery ? [] : (products || []).filter((product) => {
    const productName = (product.name || '').toLowerCase();
    return searchTerms.some((term) => productName.includes(term));
  });

  const locations = useMemo(() => [...new Set(searchMatches
    .map((product) => getLocation(product, sellerLocations))
    .filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id')),
  [searchMatches, sellerLocations]);
  const brands = useMemo(() => [...new Set(searchMatches.map(getProductBrand).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'id')), [searchMatches]);

  const filteredProducts = useMemo(() => {
    const min = minPrice === '' ? null : Number(minPrice);
    const max = maxPrice === '' ? null : Number(maxPrice);
    const result = searchMatches.filter((product) => {
      const productPrice = getProductPrice(product);
      const productCondition = String(product.condition || product.productCondition || 'Baru').toLowerCase();
      const wantedCondition = condition.toLowerCase();
      return (!selectedLocation || getLocation(product, sellerLocations) === selectedLocation)
        && (!minimumRating || Number(product.rating || 0) >= 4)
        && (!selectedBrand || getProductBrand(product) === selectedBrand)
        && (!discountOnly || hasDiscount(product))
        && (!condition || productCondition === wantedCondition || (wantedCondition === 'baru' && productCondition === 'new') || (wantedCondition === 'bekas' && productCondition === 'used'))
        && (min === null || productPrice >= min)
        && (max === null || productPrice <= max);
    });

    if (sortOrder === 'price-asc') result.sort((a, b) => getProductPrice(a) - getProductPrice(b));
    if (sortOrder === 'price-desc') result.sort((a, b) => getProductPrice(b) - getProductPrice(a));
    return result;
  }, [searchMatches, selectedLocation, minimumRating, selectedBrand, discountOnly, condition, minPrice, maxPrice, sortOrder, sellerLocations]);

  const filterPanelProps = {
    isDarkMode, locations, brands, selectedLocation, setSelectedLocation,
    minimumRating, setMinimumRating, selectedBrand, setSelectedBrand,
    discountOnly, setDiscountOnly, condition, setCondition,
    minPrice, setMinPrice, maxPrice, setMaxPrice, sortOrder, setSortOrder,
  };

  return (
    <div className={`min-h-screen pb-20 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
      <div className="mx-auto max-w-[1400px] p-4 lg:p-6">
        {isBlockedQuery ? (
          <div role="alert" className="py-20 text-center text-red-600"><h3 className="text-xl font-bold">Pencarian ditolak demi keamanan</h3><p className="mt-2">{UNSAFE_INPUT_MESSAGE}</p></div>
        ) : searchMatches.length === 0 ? (
          <div className={`py-20 text-center ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
            <Frown size={48} className="mx-auto mb-4 text-gray-400" />
            <h3 className="text-xl font-bold">Yah, produk tidak ditemukan</h3>
            <p className="mt-2">Coba gunakan kata kunci lain yang lebih umum.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
            <details className={`rounded-xl border p-3 md:hidden ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold"><SlidersHorizontal size={16} /> Filter</summary>
              <div className="mt-3"><FilterPanel {...filterPanelProps} /></div>
            </details>

            <aside className={`hidden w-56 flex-none rounded-xl border p-4 md:block ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
              <h1 className={`mb-2 flex items-center gap-2 text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}><SlidersHorizontal size={16} /> Filter</h1>
              <FilterPanel {...filterPanelProps} />
            </aside>

            <section aria-label="Produk hasil pencarian" className="min-w-0 flex-1">
              {filteredProducts.length === 0 ? (
                <div className={`rounded-xl py-20 text-center ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                  <Frown size={48} className="mx-auto mb-4 text-gray-400" />
                  <h2 className="text-lg font-bold">Produk tidak ditemukan</h2>
                  <p className="mt-2">Coba ubah atau hapus beberapa filter.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={{
                        ...product,
                        image: product.mediaUrl || 'https://via.placeholder.com/150',
                        price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`,
                        storeAddress: getLocation(product, sellerLocations),
                      }}
                      className="product-card-home"
                      onClick={() => onProductClick(product)}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default SearchResults;
