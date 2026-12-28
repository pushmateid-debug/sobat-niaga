import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin, Navigation, Sparkles, X } from 'lucide-react';
import Loader2 from './LoadingIndicator';
import { MAP_PROVIDERS } from '../utils/googleMaps';
import {
  buildAreaKeywordChips,
  buildTypingKeywordSuggestions,
  resolveSearchSelection,
  searchSmartLocations
} from '../utils/smartLocationSearch';

export const MapModeToggle = ({ mapProvider, onChangeProvider, className = '' }) => (
  <div
    className={`inline-flex items-center rounded-full bg-white/95 p-0.5 shadow-lg border border-gray-200 backdrop-blur-sm ${className}`}
    role="group"
    aria-label="Pilih mode peta"
  >
    <button
      type="button"
      onClick={() => onChangeProvider(MAP_PROVIDERS.OSM)}
      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
        mapProvider === MAP_PROVIDERS.OSM
          ? 'bg-sky-600 text-white shadow-sm'
          : 'text-gray-600 hover:text-gray-900'
      }`}
    >
      OpenStreetMap
    </button>
    <button
      type="button"
      onClick={() => onChangeProvider(MAP_PROVIDERS.GOOGLE)}
      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
        mapProvider === MAP_PROVIDERS.GOOGLE
          ? 'bg-emerald-600 text-white shadow-sm'
          : 'text-gray-600 hover:text-gray-900'
      }`}
    >
      Google Maps
    </button>
  </div>
);

const useSmartLocationSuggestions = ({
  query,
  userLocation,
  mapCenter,
  areaContext,
  mapProvider
}) => {
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  const biasPos = userLocation || mapCenter;
  const biasLat = biasPos?.lat;
  const biasLng = biasPos?.lng;
  const areaLabel = areaContext?.areaLabel || '';
  const areaContextRef = useRef(areaContext);
  areaContextRef.current = areaContext;

  useEffect(() => {
    const trimmed = (query || '').trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsSearching(false);
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const userPos = Number.isFinite(biasLat) && Number.isFinite(biasLng)
          ? { lat: biasLat, lng: biasLng }
          : null;
        const items = await searchSmartLocations({
          query: trimmed,
          userPos,
          areaContext: areaContextRef.current,
          preferGooglePlaces: mapProvider === MAP_PROVIDERS.GOOGLE
        });
        if (!cancelled) setResults(items);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, biasLat, biasLng, areaLabel, mapProvider]);

  return { results, setResults, isSearching };
};

const LocationSuggestionsDropdown = ({
  query,
  areaContext,
  nearbyRecommendations,
  isRefreshingArea,
  isSearching,
  results,
  selectingId,
  onSelectItem,
  onSelectKeyword,
  isDarkMode = false
}) => {
  const keywordChips = buildAreaKeywordChips(areaContext);
  const typingSuggestions = buildTypingKeywordSuggestions(query, areaContext);
  const trimmed = (query || '').trim();

  return (
    <div
      className={`rounded-xl shadow-xl overflow-hidden max-h-72 overflow-y-auto border divide-y ${
        isDarkMode
          ? 'bg-slate-800 border-slate-700 divide-slate-700'
          : 'bg-white border-gray-100 divide-gray-100'
      }`}
    >
      <div
        className={`px-3 py-2 flex items-center justify-between gap-2 ${
          isDarkMode ? 'bg-slate-700/80' : 'bg-sky-50/80'
        }`}
      >
        <div
          className={`flex items-center gap-1.5 text-[11px] font-bold min-w-0 ${
            isDarkMode ? 'text-sky-300' : 'text-sky-700'
          }`}
        >
          <Navigation size={12} className="shrink-0 text-sky-500" />
          <span className="truncate">
            {areaContext?.areaLabel
              ? `Sekitar Anda: ${areaContext.areaLabel}`
              : 'Mendeteksi daerah sekitar Anda...'}
          </span>
        </div>
        {isRefreshingArea && (
          <Loader2 size={12} className="animate-spin text-sky-500 shrink-0" />
        )}
      </div>

      {trimmed.length < 2 ? (
        <div className="p-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5 flex items-center gap-1">
            <Sparkles size={10} className="text-amber-500" /> Kata Kunci Daerah Sekitar
          </p>
          <div className="flex flex-wrap gap-1.5">
            {keywordChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => onSelectKeyword(chip.query)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors border ${
                  isDarkMode
                    ? 'bg-slate-700 hover:bg-slate-600 text-gray-200 border-slate-600'
                    : 'bg-gray-100 hover:bg-sky-50 text-gray-700 hover:text-sky-700 border-gray-200/70'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        typingSuggestions.length > 0 && (
          <div
            className={`px-3 py-2 flex flex-wrap gap-1.5 ${
              isDarkMode ? 'bg-slate-800/70' : 'bg-gray-50/70'
            }`}
          >
            {typingSuggestions.map((sug) => (
              <button
                key={sug.label}
                type="button"
                onClick={() => onSelectKeyword(sug.query)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 border ${
                  isDarkMode
                    ? 'bg-sky-900/40 hover:bg-sky-900/60 text-sky-300 border-sky-700/60'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-200/70'
                }`}
              >
                <Sparkles size={10} />
                <span>{sug.label}</span>
              </button>
            ))}
          </div>
        )
      )}

      {trimmed.length >= 2 ? (
        results.length > 0 ? (
          results.map((res) => (
            <button
              key={res.id}
              type="button"
              onClick={() => onSelectItem(res)}
              disabled={selectingId === res.id}
              className={`w-full text-left p-3 cursor-pointer text-xs flex items-start justify-between gap-2 transition-colors ${
                isDarkMode
                  ? 'text-gray-200 hover:bg-slate-700'
                  : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <MapPin size={14} className="text-red-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className={`font-bold truncate ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>
                    {res.name}
                  </p>
                  {res.subtitle && (
                    <p className="text-[11px] text-gray-400 line-clamp-2">{res.subtitle}</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {res.distanceLabel && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 font-bold text-[10px]">
                    {res.distanceLabel}
                  </span>
                )}
                {selectingId === res.id && (
                  <Loader2 size={12} className="animate-spin text-sky-500" />
                )}
              </div>
            </button>
          ))
        ) : (
          !isSearching && (
            <div className="p-3 text-xs text-gray-400 text-center">
              Lokasi belum ditemukan. Coba kata kunci daerah di atas.
            </div>
          )
        )
      ) : (
        nearbyRecommendations.length > 0 && (
          <div>
            <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Rekomendasi Lokasi Sekitar
            </p>
            {nearbyRecommendations.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className={`w-full text-left px-3 py-2.5 cursor-pointer text-xs flex items-center justify-between gap-2 transition-colors ${
                  isDarkMode
                    ? 'text-gray-200 hover:bg-slate-700'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <MapPin size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className={`font-semibold truncate ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>
                      {item.name}
                    </p>
                    {item.subtitle && (
                      <p className="text-[11px] text-gray-400 truncate">{item.subtitle}</p>
                    )}
                  </div>
                </div>
                {item.distanceLabel && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px] shrink-0">
                    {item.distanceLabel}
                  </span>
                )}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
};

export const SmartMapSearchBar = ({
  userLocation = null,
  mapCenter = null,
  areaContext = null,
  nearbyRecommendations = [],
  isRefreshingArea = false,
  mapProvider = MAP_PROVIDERS.OSM,
  onSelectLocation,
  placeholder = 'Cari lokasi sekitar Anda...'
}) => {
  const [query, setQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [selectingId, setSelectingId] = useState(null);
  const wrapperRef = useRef(null);

  const { results, setResults, isSearching } = useSmartLocationSuggestions({
    query,
    userLocation,
    mapCenter,
    areaContext,
    mapProvider
  });

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handlePickItem = async (item) => {
    try {
      setSelectingId(item.id);
      const resolved = await resolveSearchSelection(item);
      if (onSelectLocation) {
        onSelectLocation(resolved);
      }
      setResults([]);
      setQuery('');
      setIsFocused(false);
    } catch (err) {
      console.debug('Gagal memilih lokasi:', err?.message);
    } finally {
      setSelectingId(null);
    }
  };

  const showDropdown = isFocused && (
    query.trim().length >= 2 ||
    nearbyRecommendations.length > 0 ||
    buildAreaKeywordChips(areaContext).length > 0
  );

  return (
    <div ref={wrapperRef} className="absolute top-4 left-4 right-4 z-[1000] flex flex-col gap-2">
      <div className="relative shadow-lg rounded-xl bg-white border border-gray-100">
        <input
          type="text"
          value={query}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsFocused(true);
          }}
          placeholder={
            areaContext?.areaLabel
              ? `Cari di sekitar ${areaContext.areaLabel}...`
              : placeholder
          }
          className="w-full py-2.5 pl-10 pr-10 rounded-xl border-none outline-none text-sm font-medium bg-transparent focus:bg-white transition-all text-gray-800 placeholder:text-gray-400"
        />
        <div className="absolute left-3 top-2.5 text-gray-400">
          {isSearching ? (
            <Loader2 size={18} className="animate-spin text-sky-500" />
          ) : (
            <LocateFixed size={18} className="text-sky-500" />
          )}
        </div>
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
            }}
            className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600"
            aria-label="Hapus pencarian"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {showDropdown && (
        <LocationSuggestionsDropdown
          query={query}
          areaContext={areaContext}
          nearbyRecommendations={nearbyRecommendations}
          isRefreshingArea={isRefreshingArea}
          isSearching={isSearching}
          results={results}
          selectingId={selectingId}
          onSelectItem={handlePickItem}
          onSelectKeyword={(kw) => {
            setQuery(kw);
            setIsFocused(true);
          }}
        />
      )}
    </div>
  );
};

export const SmartOrderLocationInput = ({
  icon: Icon = MapPin,
  placeholder,
  value,
  onChangeText,
  onSelectResolved,
  onOpenMapPicker,
  userLocation = null,
  areaContext = null,
  nearbyRecommendations = [],
  isRefreshingArea = false,
  mapProvider = MAP_PROVIDERS.OSM,
  isDarkMode = false
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [selectingId, setSelectingId] = useState(null);
  const wrapperRef = useRef(null);

  const { results, setResults, isSearching } = useSmartLocationSuggestions({
    query: isFocused ? value : '',
    userLocation,
    mapCenter: null,
    areaContext,
    mapProvider
  });

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handlePickItem = async (item) => {
    try {
      setSelectingId(item.id);
      const resolved = await resolveSearchSelection(item);
      onSelectResolved(resolved);
      setResults([]);
      setIsFocused(false);
    } catch (err) {
      console.debug('Gagal memilih lokasi:', err?.message);
    } finally {
      setSelectingId(null);
    }
  };

  const showDropdown = isFocused && (
    (value || '').trim().length >= 2 ||
    nearbyRecommendations.length > 0 ||
    Boolean(areaContext?.areaLabel)
  );

  return (
    <div ref={wrapperRef} className="relative">
      <Icon className="absolute left-3 top-3 text-gray-400" size={16} />
      <input
        type="text"
        placeholder={
          areaContext?.areaLabel
            ? `${placeholder} • Sekitar ${areaContext.areaLabel}`
            : placeholder
        }
        value={value}
        onFocus={() => setIsFocused(true)}
        onChange={(e) => {
          onChangeText(e.target.value);
          setIsFocused(true);
        }}
        className={`w-full pl-9 pr-9 py-2 rounded-xl border text-sm outline-none ${
          isDarkMode
            ? 'bg-slate-700 border-slate-600 text-white'
            : 'bg-gray-50 border-gray-200'
        }`}
      />
      <button
        type="button"
        onClick={onOpenMapPicker}
        className="absolute right-2 top-1.5 p-1 bg-sky-100 text-sky-600 rounded-lg hover:bg-sky-200 transition-colors"
        title="Pilih di Peta"
      >
        {isSearching ? (
          <Loader2 size={16} className="animate-spin" />
        ) : (
          <LocateFixed size={16} />
        )}
      </button>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40">
          <LocationSuggestionsDropdown
            query={value}
            areaContext={areaContext}
            nearbyRecommendations={nearbyRecommendations}
            isRefreshingArea={isRefreshingArea}
            isSearching={isSearching}
            results={results}
            selectingId={selectingId}
            onSelectItem={handlePickItem}
            onSelectKeyword={(kw) => {
              onChangeText(kw);
              setIsFocused(true);
            }}
            isDarkMode={isDarkMode}
          />
        </div>
      )}
    </div>
  );
};
