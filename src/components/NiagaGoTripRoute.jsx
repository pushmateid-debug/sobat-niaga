import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, Popup, useMap } from 'react-leaflet';
import { getOsrmRoute } from '../utils/niagaGoPricing';
import { ChevronDown } from 'lucide-react';

function RouteBounds({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length > 1) map.fitBounds(points, { padding: [24, 24], maxZoom: 16 });
  }, [map, points]);
  return null;
}

export function NiagaGoTripRouteMap({ order }) {
  const startLat = order.pickupCoords?.lat;
  const startLng = order.pickupCoords?.lng;
  const endLat = order.destCoords?.lat;
  const endLng = order.destCoords?.lng;
  const [route, setRoute] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setRoute(null);
    setFailed(false);
    if ([startLat, startLng, endLat, endLng].some(v => v == null || v === '')) {
      setFailed(true);
      return () => { active = false; };
    }
    getOsrmRoute({ lat: startLat, lng: startLng }, { lat: endLat, lng: endLng }, { geometry: true })
      .then(result => {
        if (!active) return;
        if (result.coordinates?.length > 1) setRoute(result.coordinates);
        else setFailed(true);
      }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [startLat, startLng, endLat, endLng, attempt]);

  const valid = [startLat, startLng, endLat, endLng].every(v => v != null && v !== '' && Number.isFinite(Number(v)));
  if (!valid) return <p className="p-3 text-sm">Koordinat rute belum tersedia.</p>;
  const endpoints = [[Number(startLat), Number(startLng)], [Number(endLat), Number(endLng)]];
  return <div className="relative isolate">
    <MapContainer bounds={endpoints} style={{ height: 260, width: '100%' }} scrollWheelZoom={false}>
      <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <CircleMarker center={endpoints[0]} radius={7} color="#16a34a" fillOpacity={1}><Popup>Penjemputan: {order.pickup}</Popup></CircleMarker>
      <CircleMarker center={endpoints[1]} radius={7} color="#e11d48" fillOpacity={1}><Popup>Tujuan: {order.destination}</Popup></CircleMarker>
      {route && <><Polyline positions={route} color="#0ea5e9" weight={5} /><RouteBounds points={route} /></>}
    </MapContainer>
    {!route && <div className="bg-slate-100 text-slate-700 p-2 text-xs">
      {failed ? <>Rute jalan belum tersedia. <button type="button" className="underline font-bold" onClick={() => setAttempt(n => n + 1)}>Coba lagi</button></> : 'Memuat rute jalan…'}
    </div>}
  </div>;
}

export default function NiagaGoTripRoute({ order }) {
  const [open, setOpen] = useState(false);
  return <details className="rounded-xl border border-slate-500/30 overflow-hidden" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer list-none flex items-center justify-between px-3 py-2 text-sm font-semibold">
      <span>Lihat peta rute</span><ChevronDown size={17} className={open ? 'rotate-180' : ''} />
    </summary>
    {open && <NiagaGoTripRouteMap order={order} />}
  </details>;
}
