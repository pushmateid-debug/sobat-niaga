import { calculateDistanceMeters, formatDistanceLabel } from './googleMaps';

const areaCache = new Map();
const nearbyCache = new Map();

const getGridKey = (lat, lng, precision = 3) =>
  `${Number(lat).toFixed(precision)},${Number(lng).toFixed(precision)}`;

const pickFirstNonEmpty = (...values) =>
  values.find((val) => typeof val === 'string' && val.trim().length > 0)?.trim() || '';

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
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=id`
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

const deduplicateLocations = (items) => {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const coordKey =
      item.lat != null && item.lng != null
        ? `${Number(item.lat).toFixed(4)},${Number(item.lng).toFixed(4)}`
        : item.placeId || item.id;
    const nameKey = `${(item.name || '').toLowerCase()}::${coordKey}`;
    if (seen.has(nameKey) || seen.has(coordKey)) continue;
    seen.add(nameKey);
    seen.add(coordKey);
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

export const searchSmartLocations = async ({
  query,
  userPos = null,
  areaContext = null,
  preferGooglePlaces = false
}) => {
  const trimmed = (query || '').trim();
  if (trimmed.length < 2) return [];

  if (preferGooglePlaces && typeof window !== 'undefined' && window.google?.maps?.places?.AutocompleteService) {
    try {
      const googleResults = await fetchGoogleAutocomplete(trimmed, userPos);
      if (googleResults.length > 0) {
        return googleResults;
      }
    } catch {
      // Fall through cleanly to Nominatim biased search
    }
  }

  const lower = trimmed.toLowerCase();
  const areaHint = pickFirstNonEmpty(areaContext?.subDistrict, areaContext?.district, areaContext?.city);
  const shouldAlsoQueryArea =
    Boolean(areaHint) && !lower.includes(areaHint.toLowerCase());

  const tasks = [
    fetchNominatimSearch(trimmed, { userPos, bounded: false, delta: 0.08, limit: 6 })
  ];
  if (shouldAlsoQueryArea) {
    tasks.push(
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

  return unique
    .sort((a, b) => {
      const distA = a.distanceMeters ?? Infinity;
      const distB = b.distanceMeters ?? Infinity;
      const aNear = distA <= 15000 ? 0 : 1;
      const bNear = distB <= 15000 ? 0 : 1;
      if (aNear !== bNear) return aNear - bNear;
      return distA - distB;
    })
    .slice(0, 6);
};

export const resolveSearchSelection = (item) => {
  if (!item) return Promise.reject(new Error('Lokasi tidak valid'));

  if (Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))) {
    return Promise.resolve({
      lat: Number(item.lat),
      lng: Number(item.lng),
      label: item.shortLabel || item.name || `${item.lat}, ${item.lng}`
    });
  }

  if (item.placeId && typeof window !== 'undefined' && window.google?.maps?.places?.PlacesService) {
    return new Promise((resolve, reject) => {
      const container = getPlacesServiceContainer();
      if (!container) {
        reject(new Error('DOM tidak tersedia untuk PlacesService'));
        return;
      }
      const service = new window.google.maps.places.PlacesService(container);
      service.getDetails(
        {
          placeId: item.placeId,
          fields: ['geometry', 'name', 'formatted_address'],
          language: 'id'
        },
        (place, status) => {
          if (
            status !== window.google.maps.places.PlacesServiceStatus.OK ||
            !place?.geometry?.location
          ) {
            reject(new Error('Detail lokasi Google Maps gagal dimuat'));
            return;
          }
          const lat = place.geometry.location.lat();
          const lng = place.geometry.location.lng();
          const label =
            item.shortLabel ||
            place.name ||
            (place.formatted_address
              ? place.formatted_address.split(',').slice(0, 3).join(',').trim()
              : `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
          resolve({ lat, lng, label });
        }
      );
    });
  }

  return Promise.reject(new Error('Koordinat lokasi tidak ditemukan'));
};
