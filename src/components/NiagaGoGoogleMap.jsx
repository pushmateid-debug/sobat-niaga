import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadGoogleMapsApi, onGoogleMapsAuthFailure } from '../utils/googleMaps';

const MOTOR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1986/1986937.png';
const CAR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1048/1048314.png';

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
  const nearbyMarkersRef = useRef([]);
  const circleRef = useRef(null);
  const polylineRef = useRef(null);
  const infoWindowRef = useRef(null);
  const onCenterChangeRef = useRef(onCenterChange);
  const onErrorRef = useRef(onError);
  const onReadyRef = useRef(onReady);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    onCenterChangeRef.current = onCenterChange;
  }, [onCenterChange]);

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

        emitCenter();
        centerChangedListener = map.addListener('center_changed', emitCenter);
        idleListener = map.addListener('idle', emitCenter);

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

  // Sync primary markers
  useEffect(() => {
    const map = mapRef.current;
    const gMaps = window.google?.maps;
    if (!map || !gMaps || status !== 'ready') return;

    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    markers.forEach((markerSpec) => {
      const position = toLatLngLiteral(markerSpec.position);
      if (!position) return;

      const options = {
        position,
        map,
        title: markerSpec.title || ''
      };

      if (markerSpec.type === 'radar') {
        options.icon = {
          path: gMaps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#0ea5e9',
          fillOpacity: 0.95,
          strokeColor: '#ffffff',
          strokeWeight: 3
        };
      } else if (markerSpec.type === 'motor' || markerSpec.type === 'mobil') {
        options.icon = {
          url: markerSpec.type === 'mobil' ? CAR_ICON_URL : MOTOR_ICON_URL,
          scaledSize: new gMaps.Size(40, 40),
          anchor: new gMaps.Point(20, 20)
        };
      } else if (markerSpec.iconUrl) {
        options.icon = {
          url: markerSpec.iconUrl,
          scaledSize: new gMaps.Size(44, 44),
          anchor: new gMaps.Point(22, 22)
        };
      }

      if (markerSpec.label) {
        options.label = {
          text: String(markerSpec.label),
          color: '#0f172a',
          fontWeight: '700',
          fontSize: '11px',
          className: 'bg-white px-1.5 py-0.5 rounded shadow'
        };
      }

      const gMarker = new gMaps.Marker(options);
      if (markerSpec.popup) {
        gMarker.addListener('click', () => {
          infoWindowRef.current?.setContent(
            `<div style="font-size:12px;font-weight:600;color:#0f172a;padding:2px 4px">${String(markerSpec.popup)}</div>`
          );
          infoWindowRef.current?.open(map, gMarker);
        });
      }
      markersRef.current.push(gMarker);
    });
  }, [markers, status]);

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
          strokeColor: '#0ea5e9',
          strokeOpacity: 0.7,
          strokeWeight: 1.5,
          fillColor: '#0ea5e9',
          fillOpacity: 0.12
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
