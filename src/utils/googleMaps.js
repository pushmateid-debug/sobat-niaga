const DEFAULT_GOOGLE_MAPS_API_KEY = 'AIzaSyCE_d5j3PUbOxuOhqvaaJ90Zm7Qk_eXlIY';

export const GOOGLE_MAPS_API_KEY =
  (typeof process !== 'undefined' && process.env?.REACT_APP_GOOGLE_MAPS_API_KEY) ||
  DEFAULT_GOOGLE_MAPS_API_KEY;

export const MAP_PROVIDER_STORAGE_KEY = 'niagaGoMapProvider';
export const MAP_PROVIDERS = {
  OSM: 'osm',
  GOOGLE: 'google'
};

let googleMapsLoadPromise = null;
let googleMapsAuthFailed = false;
const authFailureListeners = new Set();

export const getSavedMapProvider = () => {
  try {
    const saved = localStorage.getItem(MAP_PROVIDER_STORAGE_KEY);
    return saved === MAP_PROVIDERS.GOOGLE ? MAP_PROVIDERS.GOOGLE : MAP_PROVIDERS.OSM;
  } catch {
    return MAP_PROVIDERS.OSM;
  }
};

export const saveMapProvider = (provider) => {
  try {
    const normalized = provider === MAP_PROVIDERS.GOOGLE ? MAP_PROVIDERS.GOOGLE : MAP_PROVIDERS.OSM;
    localStorage.setItem(MAP_PROVIDER_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
};

export const isGoogleMapsAuthFailed = () => googleMapsAuthFailed;

export const onGoogleMapsAuthFailure = (listener) => {
  authFailureListeners.add(listener);
  return () => authFailureListeners.delete(listener);
};

export const loadGoogleMapsApi = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Maps hanya tersedia di browser.'));
  }

  if (googleMapsAuthFailed) {
    return Promise.reject(new Error('API Key Google Maps ditolak atau belum aktif.'));
  }

  if (window.google?.maps?.Map) {
    return Promise.resolve(window.google.maps);
  }

  if (googleMapsLoadPromise) {
    return googleMapsLoadPromise;
  }

  googleMapsLoadPromise = new Promise((resolve, reject) => {
    const previousAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      googleMapsAuthFailed = true;
      googleMapsLoadPromise = null;
      if (typeof previousAuthFailure === 'function') {
        try {
          previousAuthFailure();
        } catch {
          // Ignore upstream handler error
        }
      }
      authFailureListeners.forEach((listener) => {
        try {
          listener();
        } catch {
          // Ignore listener error
        }
      });
      reject(new Error('Autentikasi Google Maps API gagal. Periksa API key atau izin domain.'));
    };

    const callbackName = '__niagaGoInitGoogleMaps';
    window[callbackName] = () => {
      delete window[callbackName];
      if (window.google?.maps?.Map) {
        resolve(window.google.maps);
      } else {
        googleMapsLoadPromise = null;
        reject(new Error('Google Maps API gagal diinisialisasi.'));
      }
    };

    const existingScript = document.querySelector('script[data-niagago-gmaps="true"]');
    if (existingScript) {
      existingScript.addEventListener('error', () => {
        googleMapsLoadPromise = null;
        reject(new Error('Gagal memuat script Google Maps.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.dataset.niagagoGmaps = 'true';
    script.async = true;
    script.defer = true;
    script.src =
      `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}` +
      `&libraries=places&language=id&region=ID&callback=${callbackName}`;
    script.onerror = () => {
      delete window[callbackName];
      googleMapsLoadPromise = null;
      reject(new Error('Gagal mengunduh Google Maps API. Periksa koneksi internet Anda.'));
    };
    document.head.appendChild(script);
  });

  return googleMapsLoadPromise;
};

export const calculateDistanceMeters = (pointA, pointB) => {
  if (!pointA || !pointB) return null;
  const lat1 = Number(pointA.lat);
  const lng1 = Number(pointA.lng);
  const lat2 = Number(pointB.lat);
  const lng2 = Number(pointB.lng);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;

  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const formatDistanceLabel = (meters) => {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
};
