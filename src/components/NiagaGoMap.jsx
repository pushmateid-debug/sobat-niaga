import React, { useState, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ref, onValue } from 'firebase/database';
import { db as realDb } from '../config/firebase';
import { User, Phone, Clock } from 'lucide-react';
import Loader2 from './LoadingIndicator';
import NiagaGoGoogleMap from './NiagaGoGoogleMap';
import SmoothDriverMarker from './SmoothDriverMarker';
import { MapModeToggle } from './NiagaGoMapControls';
import { MAP_PROVIDERS, getSavedMapProvider, saveMapProvider } from '../utils/googleMaps';
import { useSmoothDriverPosition } from '../utils/driverMovement';
import { fetchDriverRoutePath } from '../utils/driverRoute';

// Helper: Laporkan zoom Leaflet ke parent agar zoom yang sama dipakai
// sebagai zoom awal saat berpindah ke Google Maps (dan sebaliknya).
const MapZoomReporter = ({ onZoomChange }) => {
  const map = useMap();
  useEffect(() => {
    if (!onZoomChange) return undefined;
    const emitZoom = () => onZoomChange(map.getZoom());
    emitZoom();
    map.on('zoom', emitZoom);
    map.on('zoomend', emitZoom);
    return () => {
      map.off('zoom', emitZoom);
      map.off('zoomend', emitZoom);
    };
  }, [map, onZoomChange]);
  return null;
};

// Helper: kamera mengikuti posisi animasi driver setiap frame (tanpa
// animasi pan tambahan yang akan tertinggal dari marker yang halus).
const MapAutoPan = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.panTo(center, { animate: false });
    }
  }, [center, map]);
  return null;
};

const NiagaGoMap = ({ driverId, vehicleType = 'motor' }) => {
  const [driverData, setDriverData] = useState(null);
  const [location, setLocation] = useState(null);
  const [mapZoom, setMapZoom] = useState(18);
  const [mapProvider, setMapProvider] = useState(() => getSavedMapProvider());
  
  const iconUrl = vehicleType === 'mobil' 
    ? 'https://cdn-icons-png.flaticon.com/512/1048/1048314.png' 
    : 'https://cdn-icons-png.flaticon.com/512/1986/1986937.png';

  const handleChangeMapProvider = (nextProvider) => {
    setMapProvider(nextProvider);
    saveMapProvider(nextProvider);
  };

  useEffect(() => {
    if (!driverId) return;

    // Hubungkan ke path Realtime DB sesuai request
    const driverLocRef = ref(realDb, `drivers/${driverId}/location`);
    const unsubscribe = onValue(driverLocRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.lat && data.lng) {
        setLocation([data.lat, data.lng]);
        setDriverData(data);
      }
    });

    return () => unsubscribe();
  }, [driverId]);

  // Komponen ini tidak menerima titik tujuan, jadi snap-to-road dilakukan
  // per segmen antar-fix GPS: rute jalan (OSRM untuk OSM / Google Directions
  // untuk Google) di antara fix sebelumnya dan fix terbaru, lalu marker
  // dianimasikan menyusuri rute itu dengan requestAnimationFrame.
  const fetchSegmentRoute = useCallback(
    (from, to) => fetchDriverRoutePath(from, to, mapProvider),
    [mapProvider]
  );
  const animatedLocation = useSmoothDriverPosition(location, {
    segmentRouteFetcher: fetchSegmentRoute
  });

  return (
    <div className="relative w-full h-full overflow-hidden rounded-[3rem] shadow-2xl bg-slate-950 niagago-3d-map-frame">
      <style>{`
        .niagago-3d-map-frame { perspective: 1500px; }
        .niagago-3d-map-frame .leaflet-container { 
          transform: rotateX(25deg); 
          transform-origin: bottom; 
          background: #0f172a;
        }
        .niagago-3d-map-frame .leaflet-tile-pane { 
          filter: grayscale(25%) contrast(110%) brightness(80%) saturate(130%) hue-rotate(10deg);
        }
      `}</style>

      {location ? (
        mapProvider === MAP_PROVIDERS.GOOGLE ? (
          <NiagaGoGoogleMap
            center={{ lat: location[0], lng: location[1] }}
            zoom={mapZoom}
            onZoomChange={setMapZoom}
            autoPanCenter={animatedLocation || { lat: location[0], lng: location[1] }}
            markers={[
              {
                position: animatedLocation || { lat: location[0], lng: location[1] },
                heading: animatedLocation?.heading ?? undefined,
                type: vehicleType === 'mobil' ? 'mobil' : 'motor',
                iconUrl,
                popup: driverData?.name || 'Driver TrengdiGo'
              }
            ]}
            onError={() => handleChangeMapProvider(MAP_PROVIDERS.OSM)}
          />
        ) : (
          <MapContainer center={location} zoom={mapZoom} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl={false}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <MapZoomReporter onZoomChange={setMapZoom} />
            <SmoothDriverMarker
              position={animatedLocation || location}
              heading={animatedLocation?.heading}
              iconUrl={iconUrl}
            />
            <MapAutoPan center={animatedLocation || location} />
          </MapContainer>
        )
      ) : (
        <div className="flex flex-col items-center justify-center h-full text-white gap-4 bg-slate-900">
          <Loader2 className="animate-spin text-sky-500" size={48} />
          <p className="text-xs font-black tracking-[0.2em] uppercase opacity-40">Connecting to Driver GPS...</p>
        </div>
      )}

      <div className="absolute top-6 right-6 z-[1000]">
        <MapModeToggle mapProvider={mapProvider} onChangeProvider={handleChangeMapProvider} />
      </div>

      {/* UI OVERLAY: INFORMASI DRIVER (GLASSMORPHISM) */}
      <div className="absolute bottom-10 left-6 right-6 z-[1000] flex items-center gap-5 bg-white/10 dark:bg-slate-900/40 backdrop-blur-3xl p-6 rounded-[2.5rem] border border-white/20 shadow-[0_30px_60px_rgba(0,0,0,0.5)] animate-in slide-in-from-bottom-12 duration-1000">
        <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-sky-500 to-blue-700 flex items-center justify-center text-white shadow-2xl shadow-sky-500/50">
          <User size={36} strokeWidth={2.5} />
        </div>
        <div className="flex-1">
          <h4 className="font-black text-white text-lg leading-none uppercase tracking-tighter">
            {driverData?.name || 'Driver TrengdiGo'}
          </h4>
          <div className="flex items-center gap-3 mt-3">
            <span className="bg-white/10 px-3 py-1 rounded-xl text-xs font-black font-mono tracking-widest text-sky-200 border border-white/10">
              {driverData?.plate || 'P 1234 SN'}
            </span>
            <div className="flex items-center gap-1.5 text-emerald-400 font-bold text-xs bg-emerald-500/10 px-3 py-1 rounded-xl border border-emerald-500/20">
              <Clock size={14} />
              <span>3 Mnt</span>
            </div>
          </div>
        </div>
        <button className="w-16 h-16 flex items-center justify-center bg-green-500 text-white rounded-3xl shadow-xl shadow-green-500/40 active:scale-90 transition-all hover:bg-green-400">
          <Phone size={30} fill="currentColor" />
        </button>
      </div>
    </div>
  );
};

export default NiagaGoMap;
