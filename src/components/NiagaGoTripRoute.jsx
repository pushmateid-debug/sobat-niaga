import React, { useEffect, useMemo, useState } from 'react';
import NiagaGoGoogleMap from './NiagaGoGoogleMap';
import { getOsrmRoute } from '../utils/niagaGoPricing';
import { ChevronDown } from 'lucide-react';

export function formatTripDistance(km) {
  if (km == null || km === '' || !Number.isFinite(Number(km)) || Number(km) < 0) return '—';
  const value = Number(km);
  return value < 1
    ? `${Math.round(value * 1000).toLocaleString('id-ID')} m`
    : `${value.toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`;
}

function formatTripTime(minutes) {
  return minutes != null && Number.isFinite(Number(minutes)) && Number(minutes) > 0 ? `${Math.ceil(Number(minutes))} menit` : '—';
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
        if (result.coordinates?.length > 1) setRoute(result);
        else setFailed(true);
      }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [startLat, startLng, endLat, endLng, attempt]);

  const endpoints = useMemo(() => [
    { lat: Number(startLat), lng: Number(startLng) },
    { lat: Number(endLat), lng: Number(endLng) }
  ], [startLat, startLng, endLat, endLng]);
  const markers = useMemo(() => endpoints.map((position, i) => ({
    position, type: 'red-pin', popup: i ? order.destination : order.pickup
  })), [endpoints, order.destination, order.pickup]);
  const valid = [startLat, startLng, endLat, endLng].every(v => v != null && v !== '' && Number.isFinite(Number(v)));
  if (!valid) return <p className="p-3 text-sm">Koordinat rute belum tersedia.</p>;
  return <div className="relative isolate">
    <NiagaGoGoogleMap bounds={endpoints} markers={markers} polyline={route?.coordinates || null} style={{ height: 260, width: '100%' }} scrollWheelZoom={false} />
    <div className="flex flex-wrap gap-3 p-3 text-xs">
      <span>Jarak rute: <strong>{formatTripDistance(route?.distanceKm ?? order.routeDistanceKm ?? order.distance)}</strong></span>
      <span>Estimasi waktu: <strong>{formatTripTime(route?.durationMinutes ?? order.duration)}</strong></span>
    </div>
    {!route && <div className="bg-slate-100 text-slate-700 p-2 text-xs">
      {failed ? <>Rute jalan belum tersedia. <button type="button" className="underline font-bold" onClick={() => setAttempt(n => n + 1)}>Coba lagi</button></> : 'Memuat rute jalan…'}
    </div>}
  </div>;
}

export default function NiagaGoTripRoute({ order }) {
  const [open, setOpen] = useState(false);
  return <details className="rounded-xl border border-slate-500/30 overflow-hidden" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer list-none flex items-center justify-between px-3 py-2 text-sm font-semibold">
      <span>Lihat peta Google Maps</span><ChevronDown size={17} className={open ? 'rotate-180' : ''} />
    </summary>
    {open && <NiagaGoTripRouteMap order={order} />}
  </details>;
}
