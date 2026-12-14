import { calculateDistanceMeters, formatDistanceLabel } from './googleMaps';

const areaCache = new Map();
const nearbyCache = new Map();

const getGridKey = (lat, lng, precision = 3) =>
  `${Number(lat).toFixed(precision)},${Number(lng).toFixed(precision)}`;

const pickFirstNonEmpty = (...values) =>
  values.find((val) => typeof val === 'string' && val.trim().length > 0)?.trim() || '';

// Gabung nama tempat + alamat menjadi format patokan yang mudah dikenali
// driver, mis. "Tahu Kocek Chubby — Jl. Mastrip No. 73, Sumbersari".
// Nama yang sudah menjadi segmen pertama alamat tidak diduplikasi.
export const shortenAddress = (address, segmentCount = 3) => {
  const clean = typeof address === 'string' ? address.trim() : '';
  if (!clean) return '';
  return clean.split(',').map((part) => part.trim()).filter(Boolean).slice(0, segmentCount).join(', ');
};

export const formatPlaceLabel = (name, address) => {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanAddress = typeof address === 'string' ? address.trim() : '';

  if (cleanName && cleanAddress) {
    const segments = cleanAddress.split(',').map((part) => part.trim()).filter(Boolean);
    if (segments[0]?.toLowerCase() === cleanName.toLowerCase() && segments.length > 1) {
      return `${cleanName} — ${segments.slice(1, 4).join(', ')}`;
    }
    if (segments.some((seg) => seg.toLowerCase() === cleanName.toLowerCase())) {
      return shortenAddress(cleanAddress);
    }
    if (cleanAddress.toLowerCase().startsWith(cleanName.toLowerCase())) {
      return shortenAddress(cleanAddress);
    }
    return `${cleanName} — ${shortenAddress(cleanAddress)}`;
  }
  return cleanName || shortenAddress(cleanAddress);
};

const buildAreaContextFromComponents = ({ subDistrict, district, city, state, shortAddress }) => {
  const cleanSub = pickFirstNonEmpty(subDistrict);
  const cleanDistrict = pickFirstNonEmpty(district);
  const cleanCity = pickFirstNonEmpty(city).replace(/^(Kota|Kabupaten)\s+/i, '').trim() || pickFirstNonEmpty(city);
  const cleanState = pickFirstNonEmpty(state);

  const primaryLocality = cleanSub || cleanDistrict;
  const secondaryLocality = cleanDistrict && cleanDistrict !== primaryLocality
    ? cleanDistrict
    : cleanCity;

  let areaLabel = '';
  if (primaryLocality && cleanCity && primaryLocality.toLowerCase() !== cleanCity.toLowerCase()) {
    areaLabel = `${primaryLocality}, ${cleanCity}`;
  } else {
    areaLabel = primaryLocality || cleanCity || cleanState || 'Sekitar Anda';
  }

  const keywords = Array.from(
    new Set(
      [cleanSub, cleanDistrict, cleanCity, secondaryLocality, areaLabel]
        .map((item) => item?.trim())
        .filter(Boolean)
    )
  );

  return {
    subDistrict: cleanSub,
    district: cleanDistrict,
    city: cleanCity,
    state: cleanState,
    shortAddress: shortAddress || areaLabel,
    areaLabel,
    keywords
  };
};

const extractGoogleAddressComponent = (components, types) => {
  const match = components?.find((component) =>
    types.some((type) => component.types?.includes(type))
  );
  return match?.long_name || '';
};

const reverseGeocodeWithGoogle = (lat, lng) =>
  new Promise((resolve, reject) => {
    if (!window.google?.maps?.Geocoder) {
      reject(new Error('Google Geocoder belum tersedia'));
      return;
    }
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ location: { lat, lng }, language: 'id' }, (results, status) => {
      if (status !== 'OK' || !Array.isArray(results) || results.length === 0) {
        reject(new Error(`Google Geocoder status: ${status}`));
        return;
      }
      const primary = results[0];
      const comps = primary.address_components || [];
      const subDistrict = extractGoogleAddressComponent(comps, [
        'administrative_area_level_4',
        'sublocality_level_2',
        'sublocality',
        'neighborhood'
      ]);
      const district = extractGoogleAddressComponent(comps, [
        'administrative_area_level_3',
        'sublocality_level_1'
      ]);
      const city = extractGoogleAddressComponent(comps, [
        'administrative_area_level_2',
        'locality'
      ]);
      const state = extractGoogleAddressComponent(comps, ['administrative_area_level_1']);
      const shortAddress = primary.formatted_address
        ? primary.formatted_address.split(',').slice(0, 3).join(',').trim()
        : '';

      resolve(
        buildAreaContextFromComponents({
          subDistrict,
          district,
          city,
          state,
          shortAddress
        })
      );
    });
  });

const reverseGeocodeWithNominatim = async (lat, lng) => {
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=id`
  );
  if (!response.ok) {
    throw new Error('Nominatim reverse geocode gagal');
  }
  const data = await response.json();
  const addr = data.address || {};
  const subDistrict = pickFirstNonEmpty(
    addr.village,
    addr.suburb,
    addr.neighbourhood,
    addr.quarter,
    addr.hamlet
  );
  const district = pickFirstNonEmpty(
    addr.city_district,
    addr.district,
    addr.subdistrict
  );
  const city = pickFirstNonEmpty(addr.city, addr.town, addr.county, addr.municipality);
  const state = pickFirstNonEmpty(addr.state);
  const shortAddress = data.display_name
    ? data.display_name.split(',').slice(0, 3).join(',').trim()
    : '';

  return buildAreaContextFromComponents({
    subDistrict,
    district,
    city,
    state,
    shortAddress
  });
};

export const reverseGeocodeArea = async (lat, lng, preferGoogle = false) => {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return null;

  const cacheKey = `${preferGoogle ? 'g' : 'o'}:${getGridKey(numLat, numLng, 3)}`;
  if (areaCache.has(cacheKey)) {
    return areaCache.get(cacheKey);
  }

  let result = null;
  if (preferGoogle && typeof window !== 'undefined' && window.google?.maps?.Geocoder) {
    try {
      result = await reverseGeocodeWithGoogle(numLat, numLng);
    } catch {
      result = null;
    }
  }

  if (!result) {
    try {
      result = await reverseGeocodeWithNominatim(numLat, numLng);
    } catch {
      result = buildAreaContextFromComponents({
        shortAddress: `${numLat.toFixed(5)}, ${numLng.toFixed(5)}`
      });
    }
  }

  areaCache.set(cacheKey, result);
  return result;
};

export const buildAreaKeywordChips = (areaContext) => {
  const localArea = pickFirstNonEmpty(areaContext?.subDistrict, areaContext?.district);
  const city = pickFirstNonEmpty(areaContext?.city);
  const suffix = [localArea, city].filter(Boolean).join(' ').trim();

  if (!suffix) {
    return [
      { label: 'Kampus terdekat', query: 'Kampus' },
      { label: 'Minimarket sekitar', query: 'Minimarket' },
      { label: 'Masjid terdekat', query: 'Masjid' },
      { label: 'Pasar sekitar', query: 'Pasar' },
      { label: 'Rumah Sakit', query: 'Rumah Sakit' }
    ];
  }

  const chips = [
    { label: `Sekitar ${localArea || city}`, query: suffix },
    { label: `Kampus ${localArea || city}`, query: `Kampus ${suffix}` },
    { label: `Minimarket ${localArea || city}`, query: `Minimarket ${suffix}` },
    { label: `Masjid ${localArea || city}`, query: `Masjid ${suffix}` },
    { label: `Pasar ${localArea || city}`, query: `Pasar ${suffix}` },
    { label: `Stasiun / Terminal ${city || localArea}`, query: `Stasiun ${city || localArea}` },
    { label: `RS / Klinik ${localArea || city}`, query: `Klinik Rumah Sakit ${suffix}` }
  ];

  return chips;
};

export const buildTypingKeywordSuggestions = (query, areaContext) => {
  const trimmed = (query || '').trim();
  if (trimmed.length < 2 || !areaContext) return [];

  const lower = trimmed.toLowerCase();
  const candidates = [];
  const primary = pickFirstNonEmpty(areaContext.subDistrict, areaContext.district);
  const city = pickFirstNonEmpty(areaContext.city);

  if (primary && !lower.includes(primary.toLowerCase())) {
    candidates.push({
      label: `${trimmed} di ${primary}`,
      query: `${trimmed} ${primary}${city && city !== primary ? ` ${city}` : ''}`,
      badge: 'Sekitar Anda'
    });
  }
  if (city && !lower.includes(city.toLowerCase())) {
    candidates.push({
      label: `${trimmed} area ${city}`,
      query: `${trimmed} ${city}`,
      badge: 'Kota saat ini'
    });
  }

  return candidates.slice(0, 2);
};

const getPlacesServiceContainer = () => {
  if (typeof document === 'undefined') return null;
  return document.createElement('div');
};

const fetchGoogleNearbyPlaces = (lat, lng) =>
  new Promise((resolve, reject) => {
    const places = window.google?.maps?.places;
    if (!places?.PlacesService) {
      reject(new Error('Google PlacesService tidak tersedia'));
      return;
    }

    const container = getPlacesServiceContainer();
    if (!container) {
      reject(new Error('DOM tidak tersedia'));
      return;
    }

    const service = new places.PlacesService(container);
    service.nearbySearch(
      {
        location: { lat, lng },
        radius: 1800,
        language: 'id'
      },
      (results, status) => {
        if (status !== places.PlacesServiceStatus.OK || !Array.isArray(results)) {
          reject(new Error(`Google nearbySearch status: ${status}`));
          return;
        }

        const filtered = results
          .filter((item) => item?.geometry?.location && !item.types?.includes('political'))
          .slice(0, 8)
          .map((item) => {
            const pLat = item.geometry.location.lat();
            const pLng = item.geometry.location.lng();
            const distanceMeters = calculateDistanceMeters({ lat, lng }, { lat: pLat, lng: pLng });
            return {
              id: `gplace:${item.place_id}`,
              placeId: item.place_id,
              name: item.name || item.vicinity || 'Lokasi Sekitar',
              subtitle: item.vicinity || '',
              lat: pLat,
              lng: pLng,
              distanceMeters,
              distanceLabel: formatDistanceLabel(distanceMeters),
              source: 'google'
            };
          })
          .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity))
          .slice(0, 6);

        resolve(filtered);
      }
    );
  });

const normalizeNominatimResult = (item, userPos) => {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const parts = String(item.display_name || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const name = pickFirstNonEmpty(item.name, parts[0], item.display_name);
  const subtitle = parts.slice(1, 4).join(', ') || item.display_name || '';
  const shortLabel = parts.slice(0, 3).join(', ') || name;
  const distanceMeters = userPos ? calculateDistanceMeters(userPos, { lat, lng }) : null;

  return {
    id: `osm:${item.place_id || `${lat.toFixed(5)},${lng.toFixed(5)}`}`,
    name,
    subtitle,
    shortLabel,
    displayName: item.display_name,
    lat,
    lng,
    distanceMeters,
    distanceLabel: formatDistanceLabel(distanceMeters),
    source: 'osm'
  };
};

const fetchNominatimSearch = async (queryText, { userPos, bounded = false, delta = 0.08, limit = 6 } = {}) => {
  const params = new URLSearchParams({
    format: 'json',
    q: queryText,
    limit: String(limit),
    countrycodes: 'id',
    addressdetails: '1',
    'accept-language': 'id'
  });

  if (userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)) {
    const minLng = (userPos.lng - delta).toFixed(5);
    const maxLat = (userPos.lat + delta).toFixed(5);
    const maxLng = (userPos.lng + delta).toFixed(5);
    const minLat = (userPos.lat - delta).toFixed(5);
    params.set('viewbox', `${minLng},${maxLat},${maxLng},${minLat}`);
    if (bounded) params.set('bounded', '1');
  }

  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error('Gagal mengambil data lokasi');
  }
  const data = await response.json();
  return Array.isArray(data)
    ? data.map((item) => normalizeNominatimResult(item, userPos)).filter(Boolean)
    : [];
};

const normalizePhotonFeature = (feature, userPos) => {
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const lng = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const props = feature.properties || {};
  const streetLine = [props.housenumber, props.street].filter(Boolean).join(' ').trim();
  const subtitle = [streetLine, props.district, props.city, props.state]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join(', ');
  const name = pickFirstNonEmpty(props.name, props.street, subtitle);
  if (!name) return null;

  const distanceMeters = userPos ? calculateDistanceMeters(userPos, { lat, lng }) : null;
  return {
    id: `photon:${props.osm_type || 'feature'}:${props.osm_id || `${lat.toFixed(5)},${lng.toFixed(5)}`}`,
    name,
    subtitle,
    shortLabel: formatPlaceLabel(name, subtitle),
    displayName: pickFirstNonEmpty(props.display_name, formatPlaceLabel(name, subtitle)),
    lat,
    lng,
    distanceMeters,
    distanceLabel: formatDistanceLabel(distanceMeters),
    source: 'photon'
  };
};

// Photon (Komoot) — fallback pencarian bebas ala Google Maps untuk mode
// OpenStreetMap: toleran terhadap nama tempat santai ("kos citra gang 9"),
// dengan bias lokasi di sekitar user (default Jember bila GPS belum ada).
const fetchPhotonSearch = async (queryText, { userPos, limit = 6 } = {}) => {
  const bias = userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)
    ? userPos
    : { lat: -8.172, lng: 113.7 };
  const params = new URLSearchParams({
    q: queryText,
    limit: String(limit),
    lang: 'id',
    lat: String(bias.lat),
    lon: String(bias.lng)
  });
  if (userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)) {
    params.set(
      'bbox',
      `${(bias.lng - 1.5).toFixed(5)},${(bias.lat - 1.5).toFixed(5)},${(bias.lng + 1.5).toFixed(5)},${(bias.lat + 1.5).toFixed(5)}`
    );
  } else {
    params.set('bbox', '95,-11,141,6'); // Indonesia
  }

  const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`);
  if (!response.ok) {
    throw new Error('Photon search gagal');
  }
  const data = await response.json();
  return Array.isArray(data?.features)
    ? data.features.map((feature) => normalizePhotonFeature(feature, userPos)).filter(Boolean)
    : [];
};

const deduplicateLocations = (items) => {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const hasCoords = item.lat != null && item.lng != null &&
      Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng));
    const coordKey = hasCoords
      ? `${Number(item.lat).toFixed(4)},${Number(item.lng).toFixed(4)}`
      : item.placeId || item.id;
    const nameKey = `${(item.name || '').toLowerCase()}::${coordKey}`;
    // Kunci kasar nama+3dp (~110m) menyatukan hasil Photon/Nominatim/Google
    // yang sama walau koordinatnya bergeser beberapa meter antar-sumber.
    const coarseKey = hasCoords
      ? `${(item.name || '').toLowerCase()}::${Number(item.lat).toFixed(3)},${Number(item.lng).toFixed(3)}`
      : null;
    if (seen.has(nameKey) || seen.has(coordKey) || (coarseKey && seen.has(coarseKey))) continue;
    seen.add(nameKey);
    seen.add(coordKey);
    if (coarseKey) seen.add(coarseKey);
    result.push(item);
  }
  return result;
};

export const getNearbyRecommendations = async (lat, lng, areaContext, preferGoogle = false) => {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return [];

  const areaKey = areaContext?.areaLabel || '';
  const cacheKey = `${preferGoogle ? 'g' : 'o'}:${getGridKey(numLat, numLng, 3)}:${areaKey}`;
  if (nearbyCache.has(cacheKey)) {
    return nearbyCache.get(cacheKey);
  }

  let items = [];
  if (preferGoogle && typeof window !== 'undefined' && window.google?.maps?.places?.PlacesService) {
    try {
      items = await fetchGoogleNearbyPlaces(numLat, numLng);
    } catch {
      items = [];
    }
  }

  if (items.length === 0) {
    const userPos = { lat: numLat, lng: numLng };
    const areaQuery = pickFirstNonEmpty(areaContext?.subDistrict, areaContext?.district, areaContext?.city);
    try {
      const queries = [
        fetchNominatimSearch('jalan', { userPos, bounded: true, delta: 0.015, limit: 5 })
      ];
      if (areaQuery) {
        queries.push(
          fetchNominatimSearch(areaQuery, { userPos, bounded: true, delta: 0.025, limit: 5 })
        );
      }
      const batches = await Promise.allSettled(queries);
      const merged = batches
        .filter((res) => res.status === 'fulfilled')
        .flatMap((res) => res.value);

      items = deduplicateLocations(merged)
        .sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity))
        .slice(0, 6);
    } catch {
      items = [];
    }
  }

  nearbyCache.set(cacheKey, items);
  return items;
};

const fetchGoogleAutocomplete = (queryText, userPos) =>
  new Promise((resolve, reject) => {
    const places = window.google?.maps?.places;
    if (!places?.AutocompleteService) {
      reject(new Error('Google AutocompleteService tidak tersedia'));
      return;
    }

    const service = new places.AutocompleteService();
    const request = {
      input: queryText,
      componentRestrictions: { country: 'id' },
      language: 'id'
    };

    if (userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)) {
      const center = new window.google.maps.LatLng(userPos.lat, userPos.lng);
      request.location = center;
      request.radius = 5000;
      request.origin = center;
    }

    service.getPlacePredictions(request, (predictions, status) => {
      if (status === places.PlacesServiceStatus.ZERO_RESULTS) {
        resolve([]);
        return;
      }
      if (status !== places.PlacesServiceStatus.OK || !Array.isArray(predictions)) {
        reject(new Error(`Google Autocomplete status: ${status}`));
        return;
      }

      const mapped = predictions.slice(0, 6).map((prediction) => {
        const distanceMeters = Number.isFinite(prediction.distance_meters)
          ? prediction.distance_meters
          : null;
        return {
          id: `gpred:${prediction.place_id}`,
          placeId: prediction.place_id,
          name: prediction.structured_formatting?.main_text || prediction.description,
          subtitle: prediction.structured_formatting?.secondary_text || '',
          shortLabel: prediction.structured_formatting?.main_text
            ? `${prediction.structured_formatting.main_text}${prediction.structured_formatting?.secondary_text ? `, ${prediction.structured_formatting.secondary_text.split(',').slice(0, 2).join(',')}` : ''}`
            : prediction.description,
          distanceMeters,
          distanceLabel: formatDistanceLabel(distanceMeters),
          source: 'google'
        };
      });
      resolve(mapped);
    });
  });

// PlacesService.textSearch: pencarian bebas ala Google Maps untuk nama
// tempat santai ("kos citra gang 9", "mts gunung pandak malang") yang
// sering tidak tertangkap AutocompleteService.
const fetchGoogleTextSearch = (queryText, userPos) =>
  new Promise((resolve, reject) => {
    const places = window.google?.maps?.places;
    if (!places?.PlacesService) {
      reject(new Error('Google PlacesService tidak tersedia'));
      return;
    }
    const container = getPlacesServiceContainer();
    if (!container) {
      reject(new Error('DOM tidak tersedia'));
      return;
    }
    const service = new places.PlacesService(container);
    const request = { query: queryText, language: 'id' };
    if (userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)) {
      request.location = { lat: userPos.lat, lng: userPos.lng };
      request.radius = 20000;
    }
    service.textSearch(request, (results, status) => {
      if (status === places.PlacesServiceStatus.ZERO_RESULTS) {
        resolve([]);
        return;
      }
      if (status !== places.PlacesServiceStatus.OK || !Array.isArray(results)) {
        reject(new Error(`Google textSearch status: ${status}`));
        return;
      }
      resolve(
        results.slice(0, 8)
          .filter((item) => item?.geometry?.location)
          .map((item) => {
            const lat = item.geometry.location.lat();
            const lng = item.geometry.location.lng();
            const distanceMeters = userPos ? calculateDistanceMeters(userPos, { lat, lng }) : null;
            return {
              id: `gtext:${item.place_id}`,
              placeId: item.place_id,
              name: item.name || item.formatted_address || 'Lokasi',
              subtitle: item.formatted_address || '',
              shortLabel: formatPlaceLabel(item.name, item.formatted_address),
              lat,
              lng,
              distanceMeters,
              distanceLabel: formatDistanceLabel(distanceMeters),
              source: 'google-text'
            };
          })
      );
    });
  });

// Detail satu tempat dari PlacesService.getDetails (dipakai untuk hasil
// pencarian bertipe placeId maupun klik POI pada peta Google).
export const fetchGooglePlaceDetails = (placeId) =>
  new Promise((resolve, reject) => {
    const places = window.google?.maps?.places;
    if (!places?.PlacesService) {
      reject(new Error('Google PlacesService tidak tersedia'));
      return;
    }
    const container = getPlacesServiceContainer();
    if (!container) {
      reject(new Error('DOM tidak tersedia'));
      return;
    }
    const service = new places.PlacesService(container);
    service.getDetails(
      {
        placeId,
        fields: ['place_id', 'name', 'formatted_address', 'geometry', 'types'],
        language: 'id'
      },
      (place, status) => {
        if (status !== places.PlacesServiceStatus.OK || !place?.geometry?.location) {
          reject(new Error(`Google getDetails status: ${status}`));
          return;
        }
        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();
        resolve({
          placeId: place.place_id || placeId,
          name: place.name || '',
          formattedAddress: place.formatted_address || '',
          lat,
          lng,
          label: formatPlaceLabel(place.name, place.formatted_address) ||
            `${lat.toFixed(5)}, ${lng.toFixed(5)}`
        });
      }
    );
  });

// POI terdekat dalam radius kecil (default 25 m) sebagai patokan titik.
const fetchNearestGooglePoi = (lat, lng, radiusMeters = 25) =>
  new Promise((resolve, reject) => {
    const places = window.google?.maps?.places;
    if (!places?.PlacesService) {
      reject(new Error('Google PlacesService tidak tersedia'));
      return;
    }
    const container = getPlacesServiceContainer();
    if (!container) {
      reject(new Error('DOM tidak tersedia'));
      return;
    }
    const service = new places.PlacesService(container);
    service.nearbySearch(
      { location: { lat, lng }, radius: radiusMeters, language: 'id' },
      (results, status) => {
        if (status !== places.PlacesServiceStatus.OK || !Array.isArray(results)) {
          resolve(null);
          return;
        }
        const candidates = results
          .filter((item) => item?.geometry?.location && !item.types?.includes('political'))
          .map((item) => ({
            item,
            distanceMeters: calculateDistanceMeters(
              { lat, lng },
              { lat: item.geometry.location.lat(), lng: item.geometry.location.lng() }
            )
          }))
          .filter((entry) => entry.distanceMeters <= radiusMeters)
          .sort((a, b) => a.distanceMeters - b.distanceMeters);
        const nearest = candidates[0]?.item;
        resolve(
          nearest
            ? formatPlaceLabel(nearest.name, nearest.vicinity || nearest.formatted_address)
            : null
        );
      }
    );
  });

// Nama bangunan/tempat terdekat via Photon reverse (≤25 m, bukan ruas jalan).
const fetchPhotonReverseLabel = async (lat, lng, radiusMeters = 25) => {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), limit: '3', lang: 'id' });
  const response = await fetch(`https://photon.komoot.io/reverse/?${params.toString()}`);
  if (!response.ok) throw new Error('Photon reverse gagal');
  const data = await response.json();
  const features = Array.isArray(data?.features) ? data.features : [];

  for (const feature of features) {
    const normalized = normalizePhotonFeature(feature, { lat, lng });
    if (!normalized) continue;
    if (feature.properties?.osm_key === 'highway') continue;
    if (normalized.distanceMeters != null && normalized.distanceMeters <= radiusMeters) {
      return formatPlaceLabel(normalized.name, normalized.subtitle) || null;
    }
  }
  return null;
};

// Label spesifik dari Google Geocoder: utamakan hasil premise/POI/
// establishment/street_address, susun dari komponen street_number + route
// + sublocality, bukan sekadar nama jalan umum dari formatted_address.

const reverseLabelWithGoogle = (lat, lng) =>
  new Promise((resolve, reject) => {
    if (!window.google?.maps?.Geocoder) {
      reject(new Error('Google Geocoder belum tersedia'));
      return;
    }
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ location: { lat, lng }, language: 'id' }, (results, status) => {
      if (status !== 'OK' || !Array.isArray(results) || results.length === 0) {
        reject(new Error(`Google Geocoder status: ${status}`));
        return;
      }
      const preferredTypes = ['premise', 'point_of_interest', 'establishment', 'street_address', 'street_number'];
      const primary = results.find((result) =>
        preferredTypes.some((type) => result.types?.includes(type))
      ) || results[0];
      const comps = primary.address_components || [];

      const streetNumber = extractGoogleAddressComponent(comps, ['street_number']);
      const route = extractGoogleAddressComponent(comps, ['route']);
      const sublocality = extractGoogleAddressComponent(comps, [
        'sublocality_level_2', 'sublocality_level_1', 'sublocality', 'neighborhood'
      ]);
      const city = extractGoogleAddressComponent(comps, ['administrative_area_level_2', 'locality']);

      const streetPart = [route, streetNumber ? `No. ${streetNumber}` : '']
        .filter(Boolean).join(' ').trim();
      const areaPart = [sublocality, city].filter(Boolean).join(', ');

      let placeName = '';
      if (preferredTypes.slice(0, 3).some((type) => primary.types?.includes(type))) {
        const firstSegment = (primary.formatted_address || '').split(',')[0]?.trim() || '';
        if (firstSegment && firstSegment.toLowerCase() !== streetPart.toLowerCase()) {
          placeName = firstSegment;
        }
      }

      resolve(
        formatPlaceLabel(placeName, [streetPart, areaPart].filter(Boolean).join(', ')) ||
        shortenAddress(primary.formatted_address)
      );
    });
  });

// Label spesifik dari Nominatim reverse (addressdetails): nama bangunan
// bila ada, lalu nomor rumah + jalan + kelurahan/kota.
const reverseLabelWithNominatim = async (lat, lng) => {
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=id`
  );
  if (!response.ok) throw new Error('Nominatim reverse gagal');
  const data = await response.json();
  const addr = data.address || {};

  const placeName = pickFirstNonEmpty(data.name, addr.building);
  const streetPart = addr.road
    ? (addr.house_number ? `${addr.road} No. ${addr.house_number}` : addr.road)
    : '';
  const areaPart = [
    pickFirstNonEmpty(addr.suburb, addr.village, addr.neighbourhood, addr.quarter),
    pickFirstNonEmpty(addr.city, addr.town, addr.county)
  ].filter(Boolean).join(', ');

  return (
    formatPlaceLabel(placeName, [streetPart, areaPart].filter(Boolean).join(', ')) ||
    shortenAddress(data.display_name)
  );
};

const specificLabelCache = new Map();

// Label patokan paling spesifik untuk satu koordinat: POI ≤25 m lebih dulu,
// lalu bangunan/tempat (Photon/Google), terakhir susunan nomor rumah +
// jalan + wilayah dari reverse geocoding. Dipakai saat klik titik sembarang,
// drag pin, dan konfirmasi — bukan nama jalan umum dari formatted_address.
export const resolveSpecificPlaceLabel = async (lat, lng, { preferGoogle = false } = {}) => {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return null;

  const cacheKey = `${preferGoogle ? 'g' : 'o'}:${getGridKey(numLat, numLng, 5)}`;
  if (specificLabelCache.has(cacheKey)) return specificLabelCache.get(cacheKey);

  let label = null;

  if (preferGoogle && typeof window !== 'undefined' && window.google?.maps?.places?.PlacesService) {
    try {
      label = await fetchNearestGooglePoi(numLat, numLng, 25);
    } catch {
      label = null;
    }
  }

  if (!label) {
    try {
      label = await fetchPhotonReverseLabel(numLat, numLng, 25);
    } catch {
      label = null;
    }
  }

  if (!label && preferGoogle && typeof window !== 'undefined' && window.google?.maps?.Geocoder) {
    try {
      label = await reverseLabelWithGoogle(numLat, numLng);
    } catch {
      label = null;
    }
  }

  if (!label) {
    try {
      label = await reverseLabelWithNominatim(numLat, numLng);
    } catch {
      label = null;
    }
  }

  if (label) specificLabelCache.set(cacheKey, label);
  return label;
};

const sortByDistance = (items) =>
  [...items].sort((a, b) => {
    const distA = a.distanceMeters ?? Infinity;
    const distB = b.distanceMeters ?? Infinity;
    const aNear = distA <= 15000 ? 0 : 1;
    const bNear = distB <= 15000 ? 0 : 1;
    if (aNear !== bNear) return aNear - bNear;
    return distA - distB;
  });

export const searchSmartLocations = async ({
  query,
  userPos = null,
  areaContext = null,
  preferGooglePlaces = false
}) => {
  const trimmed = (query || '').trim();
  if (trimmed.length < 2) return [];

  const lower = trimmed.toLowerCase();
  const areaHint = pickFirstNonEmpty(areaContext?.subDistrict, areaContext?.district, areaContext?.city);
  const shouldAlsoQueryArea =
    Boolean(areaHint) && !lower.includes(areaHint.toLowerCase());

  // Mode Google Maps: gabungkan Autocomplete (prediksi cepat berkategori)
  // dengan textSearch (nama tempat santai seperti "kos citra gang 9").
  // Keduanya memakai bias di sekitar lokasi user.
  if (preferGooglePlaces && typeof window !== 'undefined' && window.google?.maps?.places) {
    const googleTasks = [];
    if (window.google.maps.places.AutocompleteService) {
      googleTasks.push(fetchGoogleAutocomplete(trimmed, userPos));
    }
    if (window.google.maps.places.PlacesService) {
      googleTasks.push(fetchGoogleTextSearch(trimmed, userPos));
    }

    const googleSettled = await Promise.allSettled(googleTasks);
    const googleCombined = googleSettled
      .filter((entry) => entry.status === 'fulfilled')
      .flatMap((entry) => entry.value);
    const googleUnique = deduplicateLocations(googleCombined);
    if (googleUnique.length > 0) {
      return (userPos ? sortByDistance(googleUnique) : googleUnique).slice(0, 8);
    }
    // Places API tidak mengembalikan hasil -> lanjut ke fallback di bawah.
  }

  // Mode OpenStreetMap / fallback: Photon + Nominatim secara paralel,
  // keduanya bias di sekitar lokasi user (atau Jember/Indonesia).
  const tasks = [
    fetchPhotonSearch(trimmed, { userPos, limit: 6 }),
    fetchNominatimSearch(trimmed, { userPos, bounded: false, delta: 0.08, limit: 6 })
  ];
  if (shouldAlsoQueryArea) {
    tasks.push(
      fetchPhotonSearch(`${trimmed} ${areaHint}`, { userPos, limit: 5 }),
      fetchNominatimSearch(`${trimmed} ${areaHint}`, {
        userPos,
        bounded: false,
        delta: 0.08,
        limit: 5
      })
    );
  }

  const settled = await Promise.allSettled(tasks);
  const combined = settled
    .filter((entry) => entry.status === 'fulfilled')
    .flatMap((entry) => entry.value);

  const unique = deduplicateLocations(combined);
  if (!userPos) return unique.slice(0, 6);
  return sortByDistance(unique).slice(0, 6);
};

export const resolveSearchSelection = (item) => {
  if (!item) return Promise.reject(new Error('Lokasi tidak valid'));

  // Hasil yang sudah punya koordinat (Photon/Nominatim/textSearch/nearby):
  // pertahankan nama tempat + alamatnya sebagai satu label patokan.
  if (Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)) &&
      item.lat !== '' && item.lng !== '') {
    const addressPart = item.subtitle || item.displayName || item.shortLabel || '';
    return Promise.resolve({
      lat: Number(item.lat),
      lng: Number(item.lng),
      label: formatPlaceLabel(item.name, addressPart) ||
        item.shortLabel ||
        `${item.lat}, ${item.lng}`
    });
  }

  // Hasil Autocomplete Google: ambil detail tempatnya agar label memuat
  // nama tempat resmi + alamat, bukan sekadar prediksi singkat.
  if (item.placeId && typeof window !== 'undefined' && window.google?.maps?.places?.PlacesService) {
    return fetchGooglePlaceDetails(item.placeId)
      .then((detail) => ({
        lat: detail.lat,
        lng: detail.lng,
        label: detail.label || item.shortLabel || item.name
      }))
      .catch(() => Promise.reject(new Error('Detail lokasi Google Maps gagal dimuat')));
  }

  return Promise.reject(new Error('Koordinat lokasi tidak ditemukan'));
};
