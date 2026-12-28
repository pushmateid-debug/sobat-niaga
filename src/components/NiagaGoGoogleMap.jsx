import React, { useEffect, useRef, useState } from 'react';

import Loader2 from './LoadingIndicator';
import { loadGoogleMapsApi, onGoogleMapsAuthFailure } from '../utils/googleMaps';
import { getRedPinGoogleIcon } from '../utils/mapPin';

const MOTOR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1986/1986937.png';
const CAR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1048/1048314.png';

// Ikon kendaraan Google Maps tidak bisa dirotasi langsung, jadi gambar
// diputar di canvas (bucket 5°) dan dipakai sebagai url ikon. Hasil putaran
// di-cache per URL+bucket; bila gambar gagal dimuat/tertaint CORS, dipakai
// ikon polos tanpa rotasi sebagai fallback.
const ROTATED_VEHICLE_CANVAS_SIZE = 64;
const vehicleImageCache = new Map();
const rotatedVehicleIconUrlCache = new Map();

const loadVehicleImage = (url) => {
  if (vehicleImageCache.has(url)) return vehicleImageCache.get(url).promise;
  const entry = { img: null, loaded: false, promise: null };
  entry.promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.img = img;
      entry.loaded = true;
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });
  vehicleImageCache.set(url, entry);
  return entry.promise;
};

const getRotatedVehicleIconUrl = (url, headingDegrees) => {
  const entry = vehicleImageCache.get(url);
  if (!entry?.loaded || !entry.img) return null;

  const bucket = ((Math.round((((headingDegrees % 360) + 360) % 360) / 5) * 5) % 360);
  const key = `${url}|${bucket}`;
  if (rotatedVehicleIconUrlCache.has(key)) return rotatedVehicleIconUrlCache.get(key);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = ROTATED_VEHICLE_CANVAS_SIZE;
    canvas.height = ROTATED_VEHICLE_CANVAS_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const drawSize = 40;
    ctx.translate(ROTATED_VEHICLE_CANVAS_SIZE / 2, ROTATED_VEHICLE_CANVAS_SIZE / 2);
    ctx.rotate((bucket * Math.PI) / 180);
    ctx.drawImage(entry.img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    const dataUrl = canvas.toDataURL('image/png');
    rotatedVehicleIconUrlCache.set(key, dataUrl);
    return dataUrl;
  } catch {
    return null; // canvas tertaint CORS -> fallback ikon tanpa rotasi
  }
};

const toLatLngLiteral = (pos) => {
  if (!pos) return null;
  if (Array.isArray(pos) && pos.length >= 2) {
    const lat = Number(pos[0]);
    const lng = Number(pos[1]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  const lat = Number(pos.lat);
  const lng = Number(pos.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

const NiagaGoGoogleMap = ({
  center,
  zoom = 15,
  bounds = null,
  isSatellite = false,
  onCenterChange = null,
  onZoomChange = null,
  onMapClick = null,
  flyToTarget = null,
  autoPanCenter = null,
  markers = [],
  circle = null,
  polyline = null,
  nearbyDrivers = [],
  scrollWheelZoom = true,
  dragging = true,
  className = '',
  style = { height: '100%', width: '100%' },
  onReady = null,
  onError = null,
  children = null
}) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const markerSpecsRef = useRef([]);
  const nearbyMarkersRef = useRef([]);
  const circleRef = useRef(null);
  const polylineRef = useRef(null);
  const infoWindowRef = useRef(null);
  const onCenterChangeRef = useRef(onCenterChange);
  const onZoomChangeRef = useRef(onZoomChange);
  const onMapClickRef = useRef(onMapClick);
  const onErrorRef = useRef(onError);
  const onReadyRef = useRef(onReady);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [errorMessage, setErrorMessage] = useState('');
  // Naik setelah gambar kendaraan selesai dimuat agar ikon berotasi bisa dipakai.
  const [vehicleIconVersion, setVehicleIconVersion] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.allSettled([loadVehicleImage(MOTOR_ICON_URL), loadVehicleImage(CAR_ICON_URL)])
      .then(() => {
        if (active) setVehicleIconVersion((v) => v + 1);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    onCenterChangeRef.current = onCenterChange;
  }, [onCenterChange]);

  useEffect(() => {
    onZoomChangeRef.current = onZoomChange;
  }, [onZoomChange]);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    let active = true;
    let centerChangedListener = null;
    let idleListener = null;
    let zoomChangedListener = null;
    let mapClickListener = null;

    const unsubscribeAuth = onGoogleMapsAuthFailure(() => {
      if (!active) return;
      const msg = 'Google Maps API gagal terautentikasi. Beralih ke OpenStreetMap...';
      setStatus('error');
      setErrorMessage(msg);
      if (onErrorRef.current) onErrorRef.current(msg);
    });

    loadGoogleMapsApi()
      .then((gMaps) => {
        if (!active || !containerRef.current) return;

        const initialCenter = toLatLngLiteral(center) || { lat: -8.172, lng: 113.7 };
        const map = new gMaps.Map(containerRef.current, {
          center: initialCenter,
          zoom,
          mapTypeId: isSatellite ? 'hybrid' : 'roadmap',
          disableDefaultUI: true,
          clickableIcons: true,
          gestureHandling: dragging ? (scrollWheelZoom ? 'greedy' : 'cooperative') : 'none',
          draggable: dragging,
          scrollwheel: scrollWheelZoom
        });

        mapRef.current = map;
        infoWindowRef.current = new gMaps.InfoWindow();

        if (Array.isArray(bounds) && bounds.length >= 2) {
          const latLngBounds = new gMaps.LatLngBounds();
          bounds.forEach((pt) => {
            const literal = toLatLngLiteral(pt);
            if (literal) latLngBounds.extend(literal);
          });
          if (!latLngBounds.isEmpty()) {
            map.fitBounds(latLngBounds, 40);
          }
        }

        const emitCenter = () => {
          const current = map.getCenter();
          if (current && onCenterChangeRef.current) {
            onCenterChangeRef.current({ lat: current.lat(), lng: current.lng() });
          }
        };

        const emitZoom = () => {
          const currentZoom = map.getZoom();
          if (Number.isFinite(currentZoom) && onZoomChangeRef.current) {
            onZoomChangeRef.current(currentZoom);
          }
        };

        emitCenter();
        emitZoom();
        centerChangedListener = map.addListener('center_changed', emitCenter);
        idleListener = map.addListener('idle', emitCenter);
        zoomChangedListener = map.addListener('zoom_changed', emitZoom);
        // Klik eksplisit pada peta (bukan drag/pan) — dipakai map picker
        // untuk memindahkan marker titik pilihan. Klik pada ikon POI
        // membawa placeId: info window bawaan Google dicegah (event.stop)
        // dan placeId diteruskan ke pemanggil untuk diambil detailnya
        // (nama tempat + alamat) via PlacesService.getDetails.
        mapClickListener = map.addListener('click', (event) => {
          const latLng = event?.latLng;
          if (!latLng) return;
          const placeId = event.placeId || null;
          if (placeId && typeof event.stop === 'function') {
            event.stop();
          }
          if (onMapClickRef.current) {
            onMapClickRef.current({ lat: latLng.lat(), lng: latLng.lng(), placeId });
          }
        });

        setStatus('ready');
        if (onReadyRef.current) onReadyRef.current(map);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err?.message || 'Gagal memuat Google Maps.';
        setStatus('error');
        setErrorMessage(msg);
        if (onErrorRef.current) onErrorRef.current(msg);
      });

    return () => {
      active = false;
      unsubscribeAuth();
      if (centerChangedListener) centerChangedListener.remove();
      if (idleListener) idleListener.remove();
      if (zoomChangedListener) zoomChangedListener.remove();
      if (mapClickListener) mapClickListener.remove();
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current = [];
      nearbyMarkersRef.current.forEach((m) => m.setMap(null));
      nearbyMarkersRef.current = [];
      if (circleRef.current) circleRef.current.setMap(null);
      if (polylineRef.current) polylineRef.current.setMap(null);
      mapRef.current = null;
    };
    // Intentionally initialize map once on mount; dynamic updates handled in dedicated effects below.
  }, []);

  // Update mapTypeId when Satellite toggle changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    map.setMapTypeId(isSatellite ? 'hybrid' : 'roadmap');
  }, [isSatellite, status]);

  // Handle explicit flyTo requests (from search results / My Location button)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready' || !flyToTarget) return;
    const target = toLatLngLiteral(flyToTarget);
    if (!target) return;
    map.panTo(target);
    if (Number.isFinite(flyToTarget.zoom)) {
      map.setZoom(flyToTarget.zoom);
    }
  }, [flyToTarget, status]);

  // Handle smooth auto-panning (for driver live tracking)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready' || !autoPanCenter) return;
    const target = toLatLngLiteral(autoPanCenter);
    if (!target) return;
    map.panTo(target);
  }, [autoPanCenter, status]);

  // Fit bounds if bounds prop updates
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready' || !Array.isArray(bounds) || bounds.length < 2) return;
    const latLngBounds = new gMaps.LatLngBounds();
    bounds.forEach((pt) => {
      const literal = toLatLngLiteral(pt);
      if (literal) latLngBounds.extend(literal);
    });
    if (!latLngBounds.isEmpty()) {
      map.fitBounds(latLngBounds, 40);
    }
  }, [bounds, status]);

  // Sync primary markers. Marker yang sudah ada dipakai ulang dan hanya
  // diperbarui posisinya (setPosition), tidak dibuat ulang — penting agar
  // animasi rAF marker driver yang bergerak tidak berkedip/melompat dan
  // listener tidak menumpuk. Pembuatan ulang hanya bila jenis ikon berubah.
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready') return;

    const buildIcon = (markerSpec) => {
      if (markerSpec.type === 'radar') {
        return {
          icon: {
            path: gMaps.SymbolPath.CIRCLE,
            scale: 9,
            fillColor: '#0ea5e9',
            fillOpacity: 0.95,
            strokeColor: '#ffffff',
            strokeWeight: 3
          },
          iconKey: 'radar'
        };
      }

      const vehicleUrl = markerSpec.type === 'mobil'
        ? CAR_ICON_URL
        : markerSpec.type === 'motor'
          ? MOTOR_ICON_URL
          : markerSpec.iconUrl;
      const isVehicle = markerSpec.type === 'motor' || markerSpec.type === 'mobil' ||
        (Boolean(markerSpec.iconUrl) && Number.isFinite(Number(markerSpec.heading)));

      if (isVehicle && vehicleUrl) {
        const heading = Number(markerSpec.heading);
        const rotatedUrl = Number.isFinite(heading)
          ? getRotatedVehicleIconUrl(vehicleUrl, heading)
          : null;
        if (rotatedUrl) {
          const half = ROTATED_VEHICLE_CANVAS_SIZE / 2;
          return {
            icon: {
              url: rotatedUrl,
              scaledSize: new gMaps.Size(ROTATED_VEHICLE_CANVAS_SIZE, ROTATED_VEHICLE_CANVAS_SIZE),
              anchor: new gMaps.Point(half, half)
            },
            iconKey: `vehicle-rot|${vehicleUrl}|${Math.round((((heading % 360) + 360) % 360) / 5) * 5 % 360}|${vehicleIconVersion}`
          };
        }
        return {
          icon: {
            url: vehicleUrl,
            scaledSize: new gMaps.Size(40, 40),
            anchor: new gMaps.Point(20, 20)
          },
          iconKey: `vehicle-plain|${vehicleUrl}|${vehicleIconVersion}`
        };
      }

      if (markerSpec.iconUrl) {
        return {
          icon: {
            url: markerSpec.iconUrl,
            scaledSize: new gMaps.Size(44, 44),
            anchor: new gMaps.Point(22, 22)
          },
          iconKey: `url|${markerSpec.iconUrl}`
        };
      }

      if (markerSpec.type === 'gps-dot') {
        // Posisi GPS user: titik lingkaran biru kecil standar, BUKAN pin
        // kedua — pin merah utama tetap satu-satunya ikon pin di peta.
        return {
          icon: {
            path: gMaps.SymbolPath.CIRCLE,
            scale: 7,
            fillColor: '#2563eb',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2
          },
          iconKey: 'gps-dot'
        };
      }

      // Pin merah (default & type 'red-pin'): ujung runcing bawah pin
      // dikunci tepat pada koordinat marker via anchor bottom-center.
      return { icon: getRedPinGoogleIcon(gMaps), iconKey: 'red-pin' };
    };

    const previousMarkers = markersRef.current;
    const nextMarkers = [];
    markerSpecsRef.current = markers;

    markers.forEach((markerSpec, index) => {
      const position = toLatLngLiteral(markerSpec.position);
      if (!position) return;

      const kindKey = `${markerSpec.type || ''}|${markerSpec.iconUrl || ''}`;
      const { icon, iconKey } = buildIcon(markerSpec);
      const existing = previousMarkers[index];
      let gMarker;

      if (existing && existing.__niagaKind === kindKey) {
        gMarker = existing;
        gMarker.setPosition(position);
        if (gMarker.__niagaDraggable !== Boolean(markerSpec.draggable)) {
          gMarker.setDraggable(Boolean(markerSpec.draggable));
          gMarker.__niagaDraggable = Boolean(markerSpec.draggable);
        }
        if (gMarker.__niagaIconKey !== iconKey) {
          gMarker.setIcon(icon);
          gMarker.__niagaIconKey = iconKey;
        }
        if (gMarker.__niagaTitle !== (markerSpec.title || '')) {
          gMarker.setTitle(markerSpec.title || '');
          gMarker.__niagaTitle = markerSpec.title || '';
        }
      } else {
        if (existing) existing.setMap(null);
        gMarker = new gMaps.Marker({
          position,
          map,
          title: markerSpec.title || '',
          icon,
          draggable: Boolean(markerSpec.draggable)
        });
        gMarker.__niagaKind = kindKey;
        gMarker.__niagaIconKey = iconKey;
        gMarker.__niagaTitle = markerSpec.title || '';
        gMarker.__niagaDraggable = Boolean(markerSpec.draggable);
        // Drag pin selesai: laporkan koordinat baru ke pemilik marker
        // (spec dibaca dari ref terbaru, bukan closure lama).
        gMarker.addListener('dragend', () => {
          const currentSpec = markerSpecsRef.current[index];
          const pos = gMarker.getPosition();
          if (currentSpec?.onDragEnd && pos) {
            currentSpec.onDragEnd({ lat: pos.lat(), lng: pos.lng() });
          }
        });
        gMarker.addListener('click', () => {
          const currentSpec = markerSpecsRef.current[index];
          if (!currentSpec?.popup) return;
          infoWindowRef.current?.setContent(
            `<div style="font-size:12px;font-weight:600;color:#0f172a;padding:2px 4px">${String(currentSpec.popup)}</div>`
          );
          infoWindowRef.current?.open(map, gMarker);
        });
      }

      const labelText = markerSpec.label ? String(markerSpec.label) : '';
      if (gMarker.__niagaLabel !== labelText) {
        gMarker.setLabel(labelText ? {
          text: labelText,
          color: '#0f172a',
          fontWeight: '700',
          fontSize: '11px',
          className: 'bg-white px-1.5 py-0.5 rounded shadow'
        } : null);
        gMarker.__niagaLabel = labelText;
      }

      nextMarkers[index] = gMarker;
    });

    previousMarkers.forEach((m, index) => {
      if (m && !nextMarkers[index]) m.setMap(null);
    });
    // Jangan difilter: index harus tetap sejajar dengan urutan `markers`
    // agar pembaruan berikutnya mengambil marker yang benar.
    markersRef.current = nextMarkers;
  }, [markers, status, vehicleIconVersion]);

  // Sync nearby drivers markers
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready') return;

    nearbyMarkersRef.current.forEach((m) => m.setMap(null));
    nearbyMarkersRef.current = [];

    nearbyDrivers.forEach((driver) => {
      const position = toLatLngLiteral(driver);
      if (!position) return;

      const gMarker = new gMaps.Marker({
        position,
        map,
        title: `${driver.name || 'Driver'} • ${driver.status === 'busy' ? 'Sedang Mengantar' : 'Siap (Standby)'}`,
        icon: {
          url: driver.vehicleType === 'mobil' ? CAR_ICON_URL : MOTOR_ICON_URL,
          scaledSize: new gMaps.Size(38, 38),
          anchor: new gMaps.Point(19, 19)
        }
      });

      gMarker.addListener('click', () => {
        const statusText = driver.status === 'busy' ? 'Driver Sedang Mengantar' : 'Driver Siap (Standby)';
        infoWindowRef.current?.setContent(
          `<div style="font-size:12px;color:#0f172a;padding:2px 4px"><strong>${driver.name || 'Driver'}</strong><br/>${statusText}</div>`
        );
        infoWindowRef.current?.open(map, gMarker);
      });

      nearbyMarkersRef.current.push(gMarker);
    });
  }, [nearbyDrivers, status]);

  // Sync circle overlay
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready') return;

    if (circleRef.current) {
      circleRef.current.setMap(null);
      circleRef.current = null;
    }

    if (circle?.center && Number.isFinite(circle.radius)) {
      const centerLiteral = toLatLngLiteral(circle.center);
      if (centerLiteral) {
        circleRef.current = new gMaps.Circle({
          map,
          center: centerLiteral,
          radius: circle.radius,
          strokeColor: circle.strokeColor || '#0ea5e9',
          strokeOpacity: circle.strokeOpacity ?? 0.7,
          strokeWeight: circle.strokeWeight ?? 1.5,
          fillColor: circle.fillColor || circle.strokeColor || '#0ea5e9',
          fillOpacity: circle.fillOpacity ?? 0.12
        });
      }
    }
  }, [circle, status]);

  // Sync polyline overlay
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready') return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    if (Array.isArray(polyline) && polyline.length >= 2) {
      const path = polyline.map(toLatLngLiteral).filter(Boolean);
      if (path.length >= 2) {
        polylineRef.current = new gMaps.Polyline({
          map,
          path,
          geodesic: true,
          strokeColor: '#0284c7',
          strokeOpacity: 0.85,
          strokeWeight: 4
        });
      }
    }
  }, [polyline, status]);

  return (
    <div className={`relative overflow-hidden ${className}`} style={style}>
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
      {status === 'loading' && (
        <div className="absolute inset-0 z-[500] flex flex-col items-center justify-center bg-slate-100/90 text-slate-600 gap-2">
          <Loader2 className="animate-spin text-sky-500" size={28} />
          <span className="text-xs font-bold">Memuat Google Maps...</span>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 z-[500] flex flex-col items-center justify-center bg-slate-100 text-slate-700 p-4 text-center">
          <p className="text-xs font-bold text-red-600">{errorMessage}</p>
        </div>
      )}
      {children}
    </div>
  );
};

export default NiagaGoGoogleMap;
