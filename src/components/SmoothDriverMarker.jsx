import React, { useEffect, useMemo, useRef } from 'react';
import { Marker } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { normalizeLatLng } from '../utils/driverMovement';

// Marker kendaraan Leaflet yang posisinya digerakkan `useSmoothDriverPosition`
// (requestAnimationFrame + snap-to-road di parent). Komponen ini presentational:
// ikon dibuat sekali per URL/ukuran, dan rotasi heading diterapkan langsung
// ke elemen DOM bagian dalam sehingga tidak ada lag transisi CSS dan tidak
// perlu membuat ulang ikon setiap frame.

const SmoothDriverMarker = ({
  position,
  heading = null,
  iconUrl,
  size = 50,
  zIndexOffset = 1000,
  children = null
}) => {
  const markerRef = useRef(null);
  const normalized = normalizeLatLng(position);

  const icon = useMemo(() => L.divIcon({
    className: 'smooth-driver-marker',
    html: `<div class="smooth-driver-icon-inner" style="filter: drop-shadow(0 10px 15px rgba(0,0,0,0.4)); will-change: transform;">
             <img src="${iconUrl}" alt="" draggable="false" style="width: ${size}px; height: ${size}px; display: block;" />
           </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2]
  }), [iconUrl, size]);

  useEffect(() => {
    if (!Number.isFinite(heading)) return;
    const inner = markerRef.current?.getElement?.()?.querySelector('.smooth-driver-icon-inner');
    if (inner) {
      inner.style.transform = `rotate(${heading}deg)`;
    }
  }, [heading, icon]);

  if (!normalized) return null;

  return (
    <Marker
      ref={markerRef}
      position={[normalized.lat, normalized.lng]}
      icon={icon}
      zIndexOffset={zIndexOffset}
    >
      {children}
    </Marker>
  );
};

export default SmoothDriverMarker;
