import { useEffect, useRef, useState } from 'react';

// Utilitas gerak marker driver: interpolasi `requestAnimationFrame` antar
// fix GPS, snap-to-road mengikuti polyline rute (OSRM / Google Directions),
// dan heading/bearing mengikuti arah segmen jalan yang sedang dilalui.

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// Aman dari berbagai bentuk koordinat: {lat,lng}, [lat,lng], Leaflet LatLng.
export const normalizeLatLng = (pos) => {
  if (!pos) return null;
  const lat = Number(Array.isArray(pos) ? pos[0] : pos.lat);
  const lng = Number(Array.isArray(pos) ? pos[1] : pos.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
};

export const haversineMeters = (a, b) => {
  const from = normalizeLatLng(a);
  const to = normalizeLatLng(b);
  if (!from || !to) return 0;
  const dLat = (to.lat - from.lat) * DEG_TO_RAD;
  const dLng = (to.lng - from.lng) * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat +
    Math.cos(from.lat * DEG_TO_RAD) * Math.cos(to.lat * DEG_TO_RAD) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
};

// Bearing awal (derajat, 0 = utara, searah jarum jam) dari `from` ke `to`.
export const bearingDegrees = (from, to) => {
  const a = normalizeLatLng(from);
  const b = normalizeLatLng(to);
  if (!a || !b) return 0;
  const phi1 = a.lat * DEG_TO_RAD;
  const phi2 = b.lat * DEG_TO_RAD;
  const dLambda = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * dLambda;
  return (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360;
};

// Selisih sudut terpendek dari `from` ke `to`, dalam (-180, 180].
export const shortestAngleDelta = (from, to) => {
  const delta = ((Number(to) - Number(from) + 540) % 360) - 180;
  return delta;
};

// Interpolasi sudut melewati jalur terpendek (mis. 350° -> 10° lewat 0°).
export const lerpAngle = (from, to, t) => {
  const start = Number(from);
  if (!Number.isFinite(start)) return ((Number(to) % 360) + 360) % 360;
  return (((start + shortestAngleDelta(start, to) * t) % 360) + 360) % 360;
};

// Bangun representasi rute: titik ternormalisasi + jarak kumulatif (meter).
export const createRoutePath = (points) => {
  const normalized = (Array.isArray(points) ? points : [])
    .map(normalizeLatLng)
    .filter(Boolean)
    .filter((pt, i, arr) => i === 0 || pt.lat !== arr[i - 1].lat || pt.lng !== arr[i - 1].lng);
  if (normalized.length < 2) return null;

  const cumulative = [0];
  for (let i = 1; i < normalized.length; i += 1) {
    cumulative.push(cumulative[i - 1] + haversineMeters(normalized[i - 1], normalized[i]));
  }
  return {
    points: normalized,
    cumulative,
    totalLength: cumulative[cumulative.length - 1]
  };
};

const asRoutePath = (route) => {
  if (!route) return null;
  if (Array.isArray(route)) return createRoutePath(route);
  return route.points && route.cumulative ? route : createRoutePath(route.points);
};

// Titik pada jarak `distance` meter menyusuri rute, plus heading segmennya.
export const pointAtDistance = (route, distance) => {
  const path = asRoutePath(route);
  if (!path) return null;
  const target = Math.min(Math.max(Number(distance) || 0, 0), path.totalLength);

  let segmentIndex = path.points.length - 2;
  for (let i = 1; i < path.cumulative.length; i += 1) {
    if (path.cumulative[i] >= target) {
      segmentIndex = i - 1;
      break;
    }
  }
  const segFrom = path.points[segmentIndex];
  const segTo = path.points[segmentIndex + 1];
  const segStart = path.cumulative[segmentIndex];
  const segLength = path.cumulative[segmentIndex + 1] - segStart;
  const t = segLength > 0 ? (target - segStart) / segLength : 0;

  return {
    lat: segFrom.lat + (segTo.lat - segFrom.lat) * t,
    lng: segFrom.lng + (segTo.lng - segFrom.lng) * t,
    heading: bearingDegrees(segFrom, segTo),
    segmentIndex
  };
};

// Proyeksikan `pos` ke polyline rute. Mengembalikan titik hasil snap,
// jarak menyusuri rute (distanceAlong), dan jarak tegak ke rute.
export const snapToRoute = (route, pos) => {
  const path = asRoutePath(route);
  const point = normalizeLatLng(pos);
  if (!path || !point) return null;

  const latRef = point.lat * DEG_TO_RAD;
  const metersPerDegLat = EARTH_RADIUS_M * DEG_TO_RAD;
  const metersPerDegLng = EARTH_RADIUS_M * DEG_TO_RAD * Math.cos(latRef);
  const toXY = (p) => ({
    x: (p.lng - point.lng) * metersPerDegLng,
    y: (p.lat - point.lat) * metersPerDegLat
  });

  let best = null;
  for (let i = 0; i < path.points.length - 1; i += 1) {
    const a = path.points[i];
    const b = path.points[i + 1];
    const ax = toXY(a);
    const bx = toXY(b);
    const dx = bx.x - ax.x;
    const dy = bx.y - ax.y;
    const segLenSq = dx * dx + dy * dy;
    const t = segLenSq > 0
      ? Math.min(1, Math.max(0, ((0 - ax.x) * dx + (0 - ax.y) * dy) / segLenSq))
      : 0;
    const projX = ax.x + dx * t;
    const projY = ax.y + dy * t;
    const snapDistance = Math.hypot(projX, projY);
    const segLength = path.cumulative[i + 1] - path.cumulative[i];

    if (!best || snapDistance < best.snapDistanceMeters) {
      best = {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        heading: bearingDegrees(a, b),
        distanceAlong: path.cumulative[i] + segLength * t,
        snapDistanceMeters: snapDistance,
        segmentIndex: i
      };
    }
  }
  return best;
};

// Jalur yang benar-benar dilalui motor dari `from` ke `to`:
// bila keduanya dekat rute (<= maxSnapMeters), pakai sub-polyline rute
// di antara keduanya (termasuk vertex tikungan di antaranya) sehingga
// motor mengikuti alur jalan; selain itu garis lurus `from -> to`.
export const buildTravelPath = (from, to, routePoints, maxSnapMeters = 120) => {
  const fromPos = normalizeLatLng(from);
  const toPos = normalizeLatLng(to);
  if (!fromPos || !toPos) return null;

  const fallback = { points: [fromPos, toPos], snapped: false };
  const path = asRoutePath(routePoints);
  if (!path) return fallback;

  const snapFrom = snapToRoute(path, fromPos);
  const snapTo = snapToRoute(path, toPos);
  if (!snapFrom || !snapTo ||
      snapFrom.snapDistanceMeters > maxSnapMeters ||
      snapTo.snapDistanceMeters > maxSnapMeters) {
    return fallback;
  }

  const forward = snapTo.distanceAlong >= snapFrom.distanceAlong;
  const lo = Math.min(snapFrom.distanceAlong, snapTo.distanceAlong);
  const hi = Math.max(snapFrom.distanceAlong, snapTo.distanceAlong);
  const intermediates = path.points
    .filter((_, i) => path.cumulative[i] > lo + 0.01 && path.cumulative[i] < hi - 0.01);
  if (!forward) intermediates.reverse();

  const points = [];
  // Konektor kecil dari posisi animasi saat ini ke titik snap di jalan.
  if (haversineMeters(fromPos, snapFrom) > 1) points.push(fromPos);
  points.push({ lat: snapFrom.lat, lng: snapFrom.lng }, ...intermediates, { lat: snapTo.lat, lng: snapTo.lng });

  return { points, snapped: true };
};

// Durasi animasi dari jarak tempuh: kecepatan wajar motor kota (~30 km/jam),
// dibatasi agar fix berdekatan tetap terasa halus dan fix jauh tidak kelamaan.
const animationDurationMs = (distanceMeters) => {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0;
  return Math.min(4500, Math.max(700, (distanceMeters / 9) * 1000));
};

/**
 * Hook posisi marker driver yang halus.
 *
 * Setiap fix GPS baru dianimasikan dari posisi tampil saat ini (bukan dari
 * fix sebelumnya) menuju fix tersebut dengan `requestAnimationFrame`:
 * menyusuri sub-polyline rute bila `routePath` tersedia, atau rute segmen
 * hasil `segmentRouteFetcher(from, to)` bila diberikan, atau garis lurus.
 * Heading mengikuti bearing segmen jalan dan dihaluskan melewati tikungan.
 *
 * @returns {{lat:number, lng:number, heading:number|null}|null} posisi tampil
 */
export const useSmoothDriverPosition = (rawPosition, options = {}) => {
  const { routePath = null, segmentRouteFetcher = null } = options || {};
  const raw = normalizeLatLng(rawPosition);
  const rawKey = raw ? `${raw.lat},${raw.lng}` : null;

  const [animated, setAnimated] = useState(null);

  const animatedRef = useRef(null);
  const headingRef = useRef(null);
  const lastRawKeyRef = useRef(null);
  const rafRef = useRef(null);
  const animTokenRef = useRef(0);
  const routePathRef = useRef(routePath);
  routePathRef.current = routePath;
  const segmentFetcherRef = useRef(segmentRouteFetcher);
  segmentFetcherRef.current = segmentRouteFetcher;

  useEffect(() => () => {
    animTokenRef.current += 1;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  useEffect(() => {
    if (!raw || rawKey === lastRawKeyRef.current) return;
    const isFirstFix = lastRawKeyRef.current === null;
    lastRawKeyRef.current = rawKey;
    if (isFirstFix || !animatedRef.current) {
      animatedRef.current = raw;
      setAnimated({ lat: raw.lat, lng: raw.lng, heading: headingRef.current });
      return undefined;
    }

    const token = (animTokenRef.current += 1);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    let cancelled = false;

    const startAnimation = (points) => {
      if (cancelled || token !== animTokenRef.current) return;
      const fromPos = animatedRef.current || points[0];
      const travelInput = [fromPos, ...points.slice(1)];
      const travel = createRoutePath(travelInput);
      if (!travel || travel.totalLength < 2) {
        // Hampir tidak bergerak: pindahkan saja, pertahankan heading.
        animatedRef.current = raw;
        const heading = travel ? pointAtDistance(travel, 0)?.heading : headingRef.current;
        if (Number.isFinite(heading)) headingRef.current = heading;
        setAnimated({ lat: raw.lat, lng: raw.lng, heading: headingRef.current });
        return;
      }

      const duration = animationDurationMs(travel.totalLength);
      const startTime = performance.now();

      const tick = (now) => {
        if (cancelled || token !== animTokenRef.current) return;
        const progress = Math.min((now - startTime) / duration, 1);
        // Kecepatan konstan menyusuri jarak rute (bukan easing waktu per sumbu).
        const at = pointAtDistance(travel, progress * travel.totalLength);
        const targetHeading = at.heading;
        headingRef.current = headingRef.current === null
          ? targetHeading
          : lerpAngle(headingRef.current, targetHeading, progress >= 1 ? 1 : 0.35);
        animatedRef.current = { lat: at.lat, lng: at.lng };
        setAnimated({ lat: at.lat, lng: at.lng, heading: headingRef.current });

        if (progress < 1) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    };

    const route = routePathRef.current;
    if (route) {
      const travelPath = buildTravelPath(animatedRef.current, raw, route);
      startAnimation(travelPath ? travelPath.points : [animatedRef.current, raw]);
    } else if (segmentFetcherRef.current) {
      // Tanpa rute tujuan: snap ke jalan via rute antar-fix (OSRM/Directions).
      const fromPos = animatedRef.current;
      segmentFetcherRef.current({ ...fromPos }, { ...raw })
        .then((segmentPath) => {
          if (cancelled || token !== animTokenRef.current) return;
          if (Array.isArray(segmentPath) && segmentPath.length >= 2) {
            startAnimation(segmentPath);
          } else {
            startAnimation([animatedRef.current, raw]);
          }
        })
        .catch(() => {
          if (!cancelled && token === animTokenRef.current) {
            startAnimation([animatedRef.current, raw]);
          }
        });
    } else {
      startAnimation([animatedRef.current, raw]);
    }

    return () => {
      cancelled = true;
    };
  }, [rawKey]); // Sengaja hanya bergantung pada fix GPS terbaru

  return animated;
};
