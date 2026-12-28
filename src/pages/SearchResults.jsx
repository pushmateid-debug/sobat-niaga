import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Frown, SlidersHorizontal, Star, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import ProductCard from '../components/ProductCard';
import { db } from '../config/firebase';
import { get, ref } from 'firebase/database';
import { findUnsafeInput, UNSAFE_INPUT_MESSAGE } from '../utils/inputGuard';
import { reportClientSecurityEvent } from '../utils/securityTelemetry';

const LOCATION_REGIONS = [
  { name: 'Bali', cities: ['Kota Denpasar', 'Kabupaten Badung', 'Kabupaten Gianyar', 'Kabupaten Buleleng', 'Kabupaten Tabanan'] },
  { name: 'Bangka Belitung', aliases: ['Kepulauan Bangka Belitung'], cities: ['Kota Pangkal Pinang', 'Kabupaten Bangka', 'Kabupaten Belitung'] },
  { name: 'Banten', cities: ['Kota Serang', 'Kota Cilegon', 'Kota Tangerang', 'Kota Tangerang Selatan', 'Kabupaten Tangerang', 'Kabupaten Serang', 'Kabupaten Lebak', 'Kabupaten Pandeglang'] },
  { name: 'Bengkulu', cities: ['Kota Bengkulu', 'Kabupaten Rejang Lebong'] },
  { name: 'DI Yogyakarta', aliases: ['Daerah Istimewa Yogyakarta', 'Yogyakarta', 'DIY'], cities: ['Kota Yogyakarta', 'Kabupaten Sleman', 'Kabupaten Bantul', 'Kabupaten Kulon Progo', 'Kabupaten Gunungkidul'] },
  { name: 'DKI Jakarta', aliases: ['Jakarta'], cities: ['Jakarta Barat', 'Jakarta Pusat', 'Jakarta Selatan', 'Jakarta Timur', 'Jakarta Utara', 'Kepulauan Seribu'] },
  { name: 'Gorontalo', cities: ['Kota Gorontalo', 'Kabupaten Gorontalo'] },
  { name: 'Jambi', cities: ['Kota Jambi', 'Kabupaten Muaro Jambi', 'Kabupaten Bungo'] },
  { name: 'Jawa Barat', aliases: ['Jabar'], cities: ['Kota Bandung', 'Kota Bekasi', 'Kabupaten Bekasi', 'Kota Bogor', 'Kabupaten Bogor', 'Kota Depok', 'Kabupaten Karawang', 'Kota Cirebon', 'Kota Sukabumi', 'Kota Tasikmalaya', 'Kota Cimahi', 'Kabupaten Bandung', 'Kabupaten Bandung Barat', 'Kabupaten Purwakarta', 'Kabupaten Subang', 'Kabupaten Garut'] },
  { name: 'Jawa Tengah', aliases: ['Jateng'], cities: ['Kota Semarang', 'Kota Surakarta', 'Kota Solo', 'Kota Salatiga', 'Kota Tegal', 'Kota Magelang', 'Kota Pekalongan', 'Kabupaten Banyumas', 'Kabupaten Cilacap', 'Kabupaten Kudus', 'Kabupaten Jepara', 'Kabupaten Klaten', 'Kabupaten Sukoharjo'] },
  { name: 'Jawa Timur', aliases: ['Jatim'], cities: ['Kota Surabaya', 'Kota Malang', 'Kabupaten Malang', 'Kota Batu', 'Kota Kediri', 'Kabupaten Kediri', 'Kota Madiun', 'Kabupaten Madiun', 'Kota Blitar', 'Kabupaten Blitar', 'Kota Mojokerto', 'Kabupaten Mojokerto', 'Kota Pasuruan', 'Kabupaten Pasuruan', 'Kota Probolinggo', 'Kabupaten Probolinggo', 'Kabupaten Sidoarjo', 'Kabupaten Gresik', 'Kabupaten Jember', 'Kabupaten Banyuwangi', 'Kabupaten Lamongan', 'Kabupaten Tuban', 'Kabupaten Bojonegoro', 'Kabupaten Lumajang', 'Kabupaten Ponorogo', 'Kabupaten Ngawi'] },
  { name: 'Kalimantan Barat', aliases: ['Kalbar'], cities: ['Kota Pontianak', 'Kota Singkawang', 'Kabupaten Kubu Raya', 'Kabupaten Ketapang'] },
  { name: 'Kalimantan Selatan', aliases: ['Kalsel'], cities: ['Kota Banjarmasin', 'Kota Banjarbaru', 'Kabupaten Banjar', 'Kabupaten Tanah Laut'] },
  { name: 'Kalimantan Tengah', aliases: ['Kalteng'], cities: ['Kota Palangka Raya', 'Kabupaten Kotawaringin Timur', 'Kabupaten Kotawaringin Barat'] },
  { name: 'Kalimantan Timur', aliases: ['Kaltim'], cities: ['Kota Samarinda', 'Kota Balikpapan', 'Kota Bontang', 'Kabupaten Kutai Kartanegara'] },
  { name: 'Kalimantan Utara', aliases: ['Kaltara'], cities: ['Kota Tarakan', 'Kabupaten Bulungan'] },
  { name: 'Lampung', cities: ['Kota Bandar Lampung', 'Kota Metro', 'Kabupaten Lampung Selatan'] },
  { name: 'Maluku', cities: ['Kota Ambon', 'Kabupaten Maluku Tengah'] },
  { name: 'Maluku Utara', cities: ['Kota Ternate', 'Kota Tidore Kepulauan'] },
  { name: 'NAD', aliases: ['Nanggroe Aceh Darussalam', 'Nanggroe Aceh', 'Aceh'], cities: ['Kota Banda Aceh', 'Kota Lhokseumawe', 'Kota Langsa', 'Kabupaten Aceh Besar'] },
  { name: 'Nusa Tenggara Barat', aliases: ['NTB'], cities: ['Kota Mataram', 'Kabupaten Lombok Barat', 'Kabupaten Lombok Tengah', 'Kabupaten Lombok Timur', 'Kabupaten Sumbawa'] },
  { name: 'Nusa Tenggara Timur', aliases: ['NTT'], cities: ['Kota Kupang', 'Kabupaten Ende', 'Kabupaten Manggarai Barat'] },
  { name: 'Papua', cities: ['Kota Jayapura', 'Kabupaten Jayapura', 'Kabupaten Keerom'] },
  { name: 'Papua Barat', cities: ['Kabupaten Manokwari', 'Kabupaten Fakfak'] },
  { name: 'Riau', aliases: ['Kabupaten Riau'], cities: ['Kota Pekanbaru', 'Kota Dumai', 'Kabupaten Kampar', 'Kabupaten Siak'] },
  { name: 'Sulawesi Barat', aliases: ['Sulbar'], cities: ['Kabupaten Mamuju', 'Kabupaten Polewali Mandar'] },
  { name: 'Sulawesi Selatan', aliases: ['Sulsel'], cities: ['Kota Makassar', 'Kota Parepare', 'Kota Palopo', 'Kabupaten Gowa', 'Kabupaten Maros', 'Kabupaten Bone'] },
  { name: 'Sulawesi Tengah', aliases: ['Sulteng'], cities: ['Kota Palu', 'Kabupaten Donggala'] },
  { name: 'Sulawesi Tenggara', aliases: ['Sultra'], cities: ['Kota Kendari', 'Kota Baubau', 'Kabupaten Konawe'] },
  { name: 'Sulawesi Utara', aliases: ['Sulut'], cities: ['Kota Manado', 'Kota Bitung', 'Kota Tomohon', 'Kabupaten Minahasa'] },
  { name: 'Sumatera Barat', aliases: ['Sumbar'], cities: ['Kota Padang', 'Kota Bukittinggi', 'Kota Payakumbuh', 'Kabupaten Agam'] },
  { name: 'Sumatera Selatan', aliases: ['Sumsel'], cities: ['Kota Palembang', 'Kota Prabumulih', 'Kota Lubuklinggau', 'Kabupaten Ogan Ilir'] },
  { name: 'Sumatera Utara', aliases: ['Sumut'], cities: ['Kota Medan', 'Kota Binjai', 'Kota Pematangsiantar', 'Kota Sibolga', 'Kabupaten Deli Serdang'] },
];

const SPECIAL_LOCATIONS = [
  { name: 'Jabodetabek', aliases: ['Jakarta', 'Bogor', 'Depok', 'Tangerang', 'Bekasi'] },
  { name: 'Dalam Negeri', aliases: [] },
];

const normalizeLocation = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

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

const matchesLocation = (product, sellerLocations, selection) => {
  if (!selection) return true;
  const [type, regionName, cityName] = selection.split('|');
  const normalizedAddress = normalizeLocation(getLocation(product, sellerLocations));
  if (type === 'special' && regionName === 'Dalam Negeri') return true;

  let candidates = [];
  if (type === 'region') {
    const region = LOCATION_REGIONS.find((item) => item.name === regionName);
    candidates = [region?.name, ...(region?.aliases || []), ...(region?.cities || [])];
  } else if (type === 'city') {
    candidates = [cityName];
  } else if (type === 'special') {
    const special = SPECIAL_LOCATIONS.find((item) => item.name === regionName);
    candidates = [special?.name, ...(special?.aliases || [])];
  }
  return candidates.some((candidate) => {
    const normalizedCandidate = normalizeLocation(candidate);
    if (!normalizedCandidate) return false;
    if (normalizedAddress.includes(normalizedCandidate)) return true;
    // Cocokkan nama kota meskipun alamat profil hanya menulis nama kota tanpa awalan "Kota"/"Kabupaten".
    const shortName = normalizedCandidate.replace(/^(kota|kabupaten|kab)\s+/, '');
    return shortName.length > 2 && normalizedAddress.includes(shortName);
  });
};

const FilterChoice = ({ label, checked, onChange, icon }) => (
  <label className="flex cursor-pointer items-center gap-2 py-1.5 text-xs">
    <input type="checkbox" checked={checked} onChange={onChange} className="h-3.5 w-3.5 accent-[#EE4D2D]" />
    {icon}
    <span className="min-w-0 truncate">{label}</span>
  </label>
);

const FilterPanel = ({
  isDarkMode, brands, selectedLocation, setSelectedLocation, minimumRating, setMinimumRating,
  selectedBrand, setSelectedBrand, discountOnly, setDiscountOnly, condition, setCondition,
  minPrice, setMinPrice, maxPrice, setMaxPrice, sortOrder, setSortOrder,
}) => {
  const [locationQuery, setLocationQuery] = useState('');
  const [showAllBrands, setShowAllBrands] = useState(false);
  const sectionClass = `border-b py-3 last:border-0 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`;
  const headingClass = `mb-1 text-xs font-bold ${isDarkMode ? 'text-white' : 'text-slate-800'}`;
  const inputClass = `w-full rounded-md border px-2 py-1.5 text-xs outline-none focus:border-[#EE4D2D] ${isDarkMode ? 'border-slate-600 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-800'}`;
  const quietClass = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const selectedParts = selectedLocation.split('|');
  const selectedRegion = selectedParts[0] === 'city' ? selectedParts[1] : selectedParts[0] === 'region' ? selectedParts[1] : '';
  const activeRegion = LOCATION_REGIONS.find((region) => region.name === selectedRegion);
  const query = normalizeLocation(locationQuery);
  const filteredRegions = LOCATION_REGIONS.filter((region) => !query
    || normalizeLocation(region.name).includes(query)
    || (region.aliases || []).some((alias) => normalizeLocation(alias).includes(query))
    || region.cities.some((city) => normalizeLocation(city).includes(query)));
  const filteredSpecialLocations = SPECIAL_LOCATIONS.filter((item) => !query || normalizeLocation(item.name).includes(query));
  const filteredCities = (activeRegion?.cities || []).filter((city) => !query || normalizeLocation(city).includes(query));
  const locationTileClass = (active) => `min-h-9 rounded-md border px-2 py-1.5 text-left text-[11px] leading-tight transition-colors ${active ? 'border-[#EE4D2D] bg-[#EE4D2D]/10 font-bold text-[#EE4D2D]' : isDarkMode ? 'border-slate-600 text-slate-200 hover:border-slate-400' : 'border-slate-200 text-slate-700 hover:border-slate-400'}`;

  return (
    <div className="space-y-0">
      <section className={sectionClass}>
        <h2 className={headingClass}>Lokasi</h2>
        <input value={locationQuery} onChange={(event) => setLocationQuery(event.target.value)} placeholder="Cari kota/provinsi" aria-label="Cari lokasi" className={`${inputClass} mb-2`} />
        <div className="grid max-h-52 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
          {filteredSpecialLocations.map((item) => {
            const key = `special|${item.name}`;
            return <button type="button" key={key} className={locationTileClass(selectedLocation === key)} onClick={() => setSelectedLocation(selectedLocation === key ? '' : key)}>{item.name}</button>;
          })}
          {filteredRegions.map((region) => {
            const key = `region|${region.name}`;
            return <button type="button" key={key} className={locationTileClass(selectedRegion === region.name && selectedParts[0] === 'region')} onClick={() => setSelectedLocation(selectedRegion === region.name && selectedParts[0] === 'region' ? '' : key)}>{region.name}</button>;
          })}
        </div>
        {activeRegion && (
          <div className="mt-2">
            <p className={`mb-1 text-[10px] font-semibold ${quietClass}`}>Kota/kabupaten di {activeRegion.name}</p>
            <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
              {filteredCities.map((city) => {
                const key = `city|${activeRegion.name}|${city}`;
                return <button type="button" key={city} className={locationTileClass(selectedLocation === key)} onClick={() => setSelectedLocation(selectedLocation === key ? `region|${activeRegion.name}` : key)}>{city}</button>;
              })}
            </div>
          </div>
        )}
        {selectedLocation && <button type="button" onClick={() => setSelectedLocation('')} className="mt-2 text-[10px] font-semibold text-[#EE4D2D]">Hapus pilihan lokasi</button>}
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Rating</h2>
        <FilterChoice label="Rating 4 ke atas" checked={minimumRating} onChange={() => setMinimumRating(!minimumRating)} icon={<Star size={12} className="fill-yellow-400 text-yellow-400" />} />
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Brand</h2>
        {brands.length ? <>
          {(showAllBrands ? brands : brands.slice(0, 6)).map((brand) => (
            <FilterChoice key={brand} label={brand} checked={selectedBrand === brand} onChange={() => setSelectedBrand(selectedBrand === brand ? '' : brand)} />
          ))}
          {brands.length > 6 && <button type="button" onClick={() => setShowAllBrands(!showAllBrands)} className="mt-1 text-[10px] font-semibold text-[#EE4D2D]">{showAllBrands ? 'Lihat lebih sedikit' : 'Lihat selengkapnya'}</button>}
        </> : <p className={`py-1 text-xs ${quietClass}`}>Brand belum tersedia</p>}
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Penawaran</h2>
        <FilterChoice label="Diskon" checked={discountOnly} onChange={() => setDiscountOnly(!discountOnly)} />
      </section>

      <section className={sectionClass}>
        <h2 className={headingClass}>Kondisi</h2>
        {['Baru', 'Bekas'].map((item) => <FilterChoice key={item} label={item} checked={condition === item} onChange={() => setCondition(condition === item ? '' : item)} />)}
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

const DEFAULT_FILTERS = {
  selectedLocation: '', minimumRating: false, selectedBrand: '', discountOnly: false,
  condition: '', minPrice: '', maxPrice: '', sortOrder: 'relevance',
};

const SearchResults = ({ products = [], query, onProductClick }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const isBlockedQuery = findUnsafeInput(query || '');
  const lastReportedRef = useRef('');
  const [sellerLocations, setSellerLocations] = useState({});
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters] = useState(DEFAULT_FILTERS);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  useEffect(() => {
    if (isBlockedQuery && query && lastReportedRef.current !== query) {
      lastReportedRef.current = query;
      reportClientSecurityEvent({ type: 'unsafe_search_results_query_blocked', severity: 'High', endpoint: '/search-results', evidence: query, actionTaken: 'Diblokir oleh inputGuard SearchResults' });
    }
  }, [isBlockedQuery, query]);

  useEffect(() => {
    let isCurrent = true;
    const sellerIds = [...new Set(products.filter((product) => product.sellerId && !product.storeAddress && !product.storeLocation && !product.location).map((product) => product.sellerId))];
    Promise.all(sellerIds.map(async (sellerId) => [sellerId, await loadSellerLocation(sellerId)]))
      .then((entries) => { if (isCurrent) setSellerLocations((current) => ({ ...current, ...Object.fromEntries(entries) })); });
    return () => { isCurrent = false; };
  }, [products]);

  const searchTerms = (query || '').toLowerCase().split(' ').filter(Boolean);
  const searchMatches = isBlockedQuery ? [] : (products || []).filter((product) => {
    if (product.moderationStatus === 'suspended' || product.reviewSuspended || product.isActive === false) return false;
    const productName = (product.name || '').toLowerCase();
    return searchTerms.some((term) => productName.includes(term));
  });
  const brands = useMemo(() => [...new Set(searchMatches.map(getProductBrand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id')), [searchMatches]);

  const filteredProducts = useMemo(() => {
    const min = filters.minPrice === '' ? null : Number(filters.minPrice);
    const max = filters.maxPrice === '' ? null : Number(filters.maxPrice);
    const result = searchMatches.filter((product) => {
      const price = Number(product.price) || 0;
      const productCondition = String(product.condition || product.productCondition || 'Baru').toLowerCase();
      const wantedCondition = filters.condition.toLowerCase();
      return matchesLocation(product, sellerLocations, filters.selectedLocation)
        && (!filters.minimumRating || Number(product.rating || 0) >= 4)
        && (!filters.selectedBrand || getProductBrand(product) === filters.selectedBrand)
        && (!filters.discountOnly || hasDiscount(product))
        && (!filters.condition || productCondition === wantedCondition || (wantedCondition === 'baru' && productCondition === 'new') || (wantedCondition === 'bekas' && productCondition === 'used'))
        && (min === null || price >= min)
        && (max === null || price <= max);
    });
    if (filters.sortOrder === 'price-asc') result.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    if (filters.sortOrder === 'price-desc') result.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    if (filters.sortOrder === 'relevance') result.sort((a, b) => (Number(b.reviewSearchWeight) || 1) - (Number(a.reviewSearchWeight) || 1));
    return result;
  }, [searchMatches, sellerLocations, filters]);

  const resetFilters = () => setFilters(DEFAULT_FILTERS);
  const openMobileFilters = () => { setDraftFilters(filters); setIsMobileFilterOpen(true); };
  const resetDraftFilters = () => setDraftFilters(DEFAULT_FILTERS);
  const applyDraftFilters = () => { setFilters(draftFilters); setIsMobileFilterOpen(false); };
  const hasDraftChanges = JSON.stringify(draftFilters) !== JSON.stringify(filters);
  const filterPanelProps = (values, setValues) => ({
    isDarkMode, brands, ...values,
    setSelectedLocation: (selectedLocation) => setValues((current) => ({ ...current, selectedLocation })),
    setMinimumRating: (minimumRating) => setValues((current) => ({ ...current, minimumRating })),
    setSelectedBrand: (selectedBrand) => setValues((current) => ({ ...current, selectedBrand })),
    setDiscountOnly: (discountOnly) => setValues((current) => ({ ...current, discountOnly })),
    setCondition: (condition) => setValues((current) => ({ ...current, condition })),
    setMinPrice: (minPrice) => setValues((current) => ({ ...current, minPrice })),
    setMaxPrice: (maxPrice) => setValues((current) => ({ ...current, maxPrice })),
    setSortOrder: (sortOrder) => setValues((current) => ({ ...current, sortOrder })),
  });

  return (
    <div className={`min-h-screen pb-20 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
      <div className="mx-auto max-w-[1400px] p-4 lg:p-6">
        {isBlockedQuery ? (
          <div role="alert" className="py-20 text-center text-red-600"><h3 className="text-xl font-bold">Pencarian ditolak demi keamanan</h3><p className="mt-2">{UNSAFE_INPUT_MESSAGE}</p></div>
        ) : searchMatches.length === 0 ? (
          <div className={`py-20 text-center ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><Frown size={48} className="mx-auto mb-4 text-gray-400" /><h3 className="text-xl font-bold">Yah, produk tidak ditemukan</h3><p className="mt-2">Coba gunakan kata kunci lain yang lebih umum.</p></div>
        ) : (
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
            <aside className={`hidden w-60 flex-none rounded-xl border p-4 md:block ${isDarkMode ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
              <div className="mb-2 flex items-center justify-between"><h1 className={`flex items-center gap-2 text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}><SlidersHorizontal size={16} /> Filter</h1><button type="button" onClick={resetFilters} className="text-[10px] font-semibold text-[#EE4D2D]">Atur ulang</button></div>
              <FilterPanel {...filterPanelProps(filters, setFilters)} />
            </aside>

            <section aria-label="Produk hasil pencarian" className="min-w-0 flex-1">
              <div className="mb-3 flex items-center justify-between md:hidden">
                <button type="button" onClick={openMobileFilters} aria-label="Buka filter" className={`relative flex h-9 w-9 items-center justify-center rounded-lg border ${isDarkMode ? 'border-slate-700 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-800'}`}><SlidersHorizontal size={17} />{JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS) && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#EE4D2D]" />}</button>
              </div>
              {filteredProducts.length === 0 ? (
                <div className={`rounded-xl py-20 text-center ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><Frown size={48} className="mx-auto mb-4 text-gray-400" /><h2 className="text-lg font-bold">Produk tidak ditemukan</h2><p className="mt-2">Coba ubah atau hapus beberapa filter.</p></div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {filteredProducts.map((product) => <ProductCard key={product.id} product={{ ...product, image: product.mediaUrl || 'https://via.placeholder.com/150', price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`, storeAddress: getLocation(product, sellerLocations) }} className="product-card-home" onClick={() => onProductClick(product)} />)}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {isMobileFilterOpen && (
        <div className="fixed inset-0 z-[120] md:hidden">
          <button type="button" aria-label="Tutup filter" onClick={() => setIsMobileFilterOpen(false)} className="absolute inset-0 bg-black/50" />
          <section className={`absolute inset-x-0 bottom-0 flex max-h-[88vh] flex-col rounded-t-2xl border-t shadow-2xl animate-in slide-in-from-bottom duration-300 ${isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
            <header className={`flex items-center justify-between border-b px-4 py-3 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}><h2 className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Filter</h2><button type="button" aria-label="Tutup filter" onClick={() => setIsMobileFilterOpen(false)} className="rounded-full p-1"><X size={20} /></button></header>
            <div className="overflow-y-auto px-4"><FilterPanel {...filterPanelProps(draftFilters, setDraftFilters)} /></div>
            {hasDraftChanges && <footer className={`grid grid-cols-2 gap-3 border-t p-4 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}><button type="button" onClick={resetDraftFilters} className={`rounded-lg border py-2.5 text-sm font-bold ${isDarkMode ? 'border-slate-600 text-white' : 'border-slate-300 text-slate-700'}`}>Atur ulang</button><button type="button" onClick={applyDraftFilters} className="rounded-lg bg-[#EE4D2D] py-2.5 text-sm font-bold text-white">Terapkan</button></footer>}
          </section>
        </div>
      )}
    </div>
  );
};

export default SearchResults;
