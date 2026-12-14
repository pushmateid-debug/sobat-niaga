import { useEffect, useRef, useState } from 'react';
import { loadGoogleMapsApi, MAP_PROVIDERS } from './googleMaps';
import {
  createRoutePath,
  haversineMeters,
  normalizeLatLng,
  snapToRoute
} from './driverMovement';

// Pengambilan polyline rute jalan untuk snap-to-road marker driver:
// OSRM (`overview=full`, geometri GeoJSON) untuk OpenStreetMap dan
// Google Directions (`overview_path`) untuk Google Maps.

const OSRM_ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving';

export const fetchOsrmRoutePath = async (start, end) => {
  const from = normalizeLatLng(start);
  const to = normalizeLatLng(end);
  if (!from || !to) throw new Error('Koordinat rute tidak valid.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `${OSRM_ROUTE_URL}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=false`;
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) throw new Error('OSRM tidak merespon dengan baik.');

    const result = await response.json();
    const coordinates = result.code === 'Ok' ? result.routes?.[0]?.geometry?.coordinates : null;
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      throw new Error('Rute OSRM tidak ditemukan.');
    }
    // OSRM GeoJSON berbentuk [lng, lat].
    return coordinates
      .map(([lng, lat]) => normalizeLatLng({ lat, lng }))
      .filter(Boolean);
  } finally {
    clearTimeout(timeout);
  }
};

export const fetchGoogleRoutePath = async (start, end) => {
  const from = normalizeLatLng(start);
  const to = normalizeLatLng(end);
  if (!from || !to) throw new Error('Koordinat rute tidak valid.');

  const gMaps = await loadGoogleMapsApi();
  const service = new gMaps.DirectionsService();
  const result = await new Promise((resolve, reject) => {
    service.route(
      {
        origin: from,
        destination: to,
        travelMode: gMaps.TravelMode.DRIVING
      },
      (response, status) => {
        if (status === 'OK' && response?.routes?.[0]) {
          resolve(response);
        } else {
          reject(new Error(`Google Directions gagal: ${status}`));
        }
      }
    );
  });

  const overviewPath = result.routes[0].overview_path || [];
  return overviewPath
    .map((pt) => normalizeLatLng({
      lat: typeof pt.lat === 'function' ? pt.lat() : pt.lat,
      lng: typeof pt.lng === 'function' ? pt.lng() : pt.lng
    }))
    .filter(Boolean);
};

export const fetchDriverRoutePath = (start, end, provider) => (
  provider === MAP_PROVIDERS.GOOGLE
    ? fetchGoogleRoutePath(start, end)
    : fetchOsrmRoutePath(start, end)
);

/**
 * Jaga polyline rute driver -> target selalu segar:
 * diambil sekali saat belum ada / target atau provider berubah, dan
 * diambil ulang hanya bila posisi driver menyimpang > `maxDeviationMeters`
 * dari rute (mis. driver mengambil jalan lain). Mengembalikan array
 * [{lat,lng}] atau null bila rute belum tersedia/gagal dimuat — pemanggil
 * tetap bisa menganimasikan garis lurus antar-fix sebagai fallback.
 */
export const useDriverRoutePath = ({
  fromPosition,
  targetPosition,
  provider,
  enabled = true,
  maxDeviationMeters = 120
} = {}) => {
  const from = normalizeLatLng(fromPosition);
  const to = normalizeLatLng(targetPosition);
  const fromKey = from ? `${from.lat},${from.lng}` : null;
  const toKey = to ? `${to.lat},${to.lng}` : null;

  const [routePath, setRoutePath] = useState(null);
  const routeStateRef = useRef(null); // { path, toKey, provider }
  const fetchingRef = useRef(false);
  const lastFailureRef = useRef(null); // { at, from, toKey, provider }

  useEffect(() => {
    if (!enabled || !from || !to) {
      routeStateRef.current = null;
      setRoutePath((prev) => (prev === null ? prev : null));
      return undefined;
    }

    const current = routeStateRef.current;
    if (current && current.provider === provider && current.toKey === toKey) {
      const built = createRoutePath(current.path);
      const snap = snapToRoute(built, from);
      if (snap && snap.snapDistanceMeters <= maxDeviationMeters) return undefined;
      // Menyimpang jauh dari rute: ambil rute baru dari posisi terkini.
    }

    if (fetchingRef.current) return undefined;

    const failure = lastFailureRef.current;
    if (failure &&
        failure.toKey === toKey &&
        failure.provider === provider &&
        Date.now() - failure.at < 10000 &&
        haversineMeters(failure.from, from) < 200) {
      return undefined; // beri jeda sebelum mencoba lagi
    }

    let cancelled = false;
    fetchingRef.current = true;
    fetchDriverRoutePath(from, to, provider)
      .then((path) => {
        if (cancelled || !Array.isArray(path) || path.length < 2) return;
        routeStateRef.current = { path, toKey, provider };
        lastFailureRef.current = null;
        setRoutePath(path);
      })
      .catch(() => {
        if (!cancelled) {
          lastFailureRef.current = { at: Date.now(), from, toKey, provider };
        }
      })
      .finally(() => {
        if (!cancelled) fetchingRef.current = false;
      });

    return () => {
      cancelled = true;
      fetchingRef.current = false;
    };
  }, [enabled, fromKey, toKey, provider, maxDeviationMeters]); // from/to dibaca dari key

  return routePath;
};
