import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Bike, MapPin, Navigation, Phone, User, Clock, Wallet, AlertCircle, Upload, Shield, CheckSquare, DollarSign, Star, FileText, X, MessageCircle,
  Image as ImageIcon, LocateFixed, Globe, Layers, Loader2, Car, Download, Camera, Trash2, ArrowLeft, Eye, Utensils,
  Share2, ChevronRight, ChevronDown, Award, TrendingUp, Calendar
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import Swal from 'sweetalert2';
import { toPng } from 'html-to-image';
import { auth, db as realDb, dbFirestore, functions } from '../config/firebase';
import { uploadToCloudinary as uploadCloudinaryFile } from '../utils/cloudinaryUpload';
import { ref, onValue, update, set as setDbValue, get, push, runTransaction, query as realQuery, orderByChild, equalTo } from 'firebase/database';
import { collection, addDoc, query, where, onSnapshot, updateDoc, getDoc, getDocs, writeBatch, doc, orderBy, serverTimestamp, arrayUnion, runTransaction as runFirestoreTransaction } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import NiagaGoChat from '../components/NiagaGoChat';
import NiagaGoGoogleMap from '../components/NiagaGoGoogleMap';
import SmoothDriverMarker from '../components/SmoothDriverMarker';
import { useSmoothDriverPosition, normalizeLatLng } from '../utils/driverMovement';
import { useDriverRoutePath } from '../utils/driverRoute';
import { MapModeToggle, SmartMapSearchBar, SmartOrderLocationInput } from '../components/NiagaGoMapControls';
import { getNiagaGoFare, getOsrmRoute } from '../utils/niagaGoPricing';
import { formatRupiah } from '../utils/formatIdNumber';
import { MAP_PROVIDERS, calculateDistanceMeters, getSavedMapProvider, saveMapProvider } from '../utils/googleMaps';
import { RED_PIN_ICON_URL, RED_PIN_WIDTH, RED_PIN_HEIGHT } from '../utils/mapPin';
import { buildGoogleMapsDirectionsUrl, formatLocationForMaps } from '../utils/foodBatching';
import { getNearbyRecommendations, reverseGeocodeArea, resolveSpecificPlaceLabel, fetchGooglePlaceDetails } from '../utils/smartLocationSearch';
// import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents, Polyline, Circle, CircleMarker, Tooltip } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Opsi GPS akurat tinggi untuk semua pembacaan geolocation: tanpa cache
// posisi lama (maximumAge 0) agar koordinat di perangkat mobile akurat
// hingga ke dalam gang, bukan meleset ke jalan raya utama.
const HIGH_ACCURACY_GPS_OPTIONS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 };

const OFFER_DURATION_MS = 60 * 1000;
const INITIAL_SEARCH_DURATION_MS = 2 * 60 * 1000;
const SEARCH_EXPANSION_STEP_MS = 60 * 1000;
const DEFAULT_SEARCH_EXPIRY_MS = 10 * 60 * 1000;
const DRIVER_LOCATION_MAX_AGE_MS = 2 * 60 * 1000;
const TRIP_COMPLETION_RADIUS_METERS = 150;
const INITIAL_SEARCH_RADIUS_METERS = 2000;
const MAX_SEARCH_RADIUS_METERS = 4000;
const ZONE_RADIUS = MAX_SEARCH_RADIUS_METERS;

const getTimestampMillis = (value) => {
  if (typeof value === 'number') return value;
  if (value?.toMillis) return value.toMillis();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const getOfferExpiry = (offer, order) => {
  if (typeof offer.expiresAt === 'number') return offer.expiresAt;
  const createdAt = getTimestampMillis(offer.createdAt) || getTimestampMillis(order.createdAt);
  return createdAt ? createdAt + OFFER_DURATION_MS : 0;
};

const getActiveOffers = (order, now = Date.now()) => (
  (Array.isArray(order.offers) ? order.offers : []).filter((offer) =>
    offer.status !== 'rejected' && getOfferExpiry(offer, order) > now
  )
);

const normalizeGpsCoordinates = (coordinates) => {
  if (!coordinates || coordinates.lat == null || coordinates.lng == null ||
      coordinates.lat === '' || coordinates.lng === '') return null;

  const lat = Number(coordinates.lat);
  const lng = Number(coordinates.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  return { lat, lng };
};

const getGoogleMapsDirectionsUrl = (coordinates) => (
  `https://www.google.com/maps/dir/?api=1&destination=${coordinates.lat},${coordinates.lng}&travelmode=two-wheeler&dir_action=navigate`
);

// DISABLED: Aturan jarak dinonaktifkan sesuai permintaan user
// Semua driver dapat melihat dan mengirim penawaran ke semua pesanan tanpa batas jarak
const getSearchRadius = (order, now = Date.now()) => {
  return Infinity;
};

// --- KONFIGURASI PETA & ICON ---

// Fix bug icon default Leaflet di React
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Helper: Hitung Biaya Admin
const calculateAdminFee = (amount) => {
  if (amount < 15000) return 500;
  return 2000;
};

const summarizeReviews = (reviews) => {
  const entries = Object.values(reviews || {}).filter((review) => Number.isFinite(Number(review?.rating)));
  if (!entries.length) return { average: null, count: 0 };
  const total = entries.reduce((sum, review) => sum + Number(review.rating), 0);
  return { average: Number((total / entries.length).toFixed(2)), count: entries.length };
};

// Custom Icon Motor (Biar Keren!)
const motorIcon = new L.Icon({
  iconUrl: 'https://cdn-icons-png.flaticon.com/512/1986/1986937.png', 
  iconSize: [40, 40],
  iconAnchor: [20, 20],
  popupAnchor: [0, -20]
});

const carIcon = new L.Icon({
  iconUrl: 'https://cdn-icons-png.flaticon.com/512/1048/1048314.png', 
  iconSize: [40, 40],
  iconAnchor: [20, 20],
  popupAnchor: [0, -20]
});

// SATU pin merah utama penanda titik lokasi aktif/terpilih pada map picker.
// Marker GEOGRAFIS dengan iconAnchor bottom-center ([width/2, height])
// sehingga ujung runcing bawah pin tepat di koordinat (lat, lng) terpilih —
// pin diam di situ saat peta di-pan/di-zoom, dan hanya berpindah dari klik
// peta, drag pin, hasil pencarian, atau tombol lokasi. Posisi GPS user
// ditampilkan terpisah sebagai titik lingkaran biru kecil (CircleMarker/gps-dot).
const redPinIcon = new L.Icon({
  iconUrl: RED_PIN_ICON_URL,
  iconSize: [RED_PIN_WIDTH, RED_PIN_HEIGHT],
  iconAnchor: [RED_PIN_WIDTH / 2, RED_PIN_HEIGHT],
  popupAnchor: [0, -RED_PIN_HEIGHT]
});

// Custom Radar Icon (CSS Animation)
const radarIcon = L.divIcon({
  className: 'custom-radar',
  html: '<div class="radar-pin"></div>',
  iconSize: [20, 20],
  iconAnchor: [10, 10]
});

// Inject CSS for Radar
const RadarStyle = () => (
  <style>{`
    @keyframes pulse-ring {
      0% { transform: scale(0.33); opacity: 0.8; }
      80%, 100% { opacity: 0; transform: scale(2.5); }
    }
    .radar-pin {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #0ea5e9;
      position: relative;
      box-shadow: 0 0 0 10px rgba(14, 165, 233, 0.2);
    }
    .radar-pin::after {
      content: '';
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background: #0ea5e9;
      animation: pulse-ring 1.5s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
    }
    /* Sengaja TIDAK ada transition pada .leaflet-marker-icon: Leaflet
       memposisikan marker lewat transform, jadi transition membuat pin
       tertinggal 0.5s dari peta saat di-pan/di-zoom (ujung pin bergeser
       dari koordinatnya). Marker harus selalu tepat menempel pada lat,lng. */
  `}</style>
);

// Helper: Format Duration (Menit -> Jam Menit)
const formatDuration = (minutes) => {
  if (!minutes) return '-';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return `${h} Jam ${m} Menit`;
  return `${m} Menit`;
};

// Helper to identify Trengdi Food orders
const isNiagaFood = (order) => (Array.isArray(order.items) ? order.items : Object.values(order.items || {})).some(i => i.category === 'Niaga Food');

// Helper: Auto Recenter Peta pas Driver Gerak
const RecenterMap = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    // Center berupa posisi animasi rAF (berubah tiap frame saat driver
    // bergerak): pan instan mengikutinya tanpa animasi yang tertinggal.
    if (center) map.panTo(center, { animate: false });
  }, [center, map]);
  return null;
};

// Helper: Klik eksplisit pada peta Leaflet memindahkan pin merah utama
// (titik terpilih) ke titik yang diklik — termasuk area bangunan/gang.
// Drag/pan tidak memicu klik ini, jadi pin tidak pernah berubah posisi
// hanya karena peta digeser.
const MapClickSelector = ({ onSelect }) => {
  useMapEvents({
    click(event) {
      if (onSelect) onSelect({ lat: event.latlng.lat, lng: event.latlng.lng });
    }
  });
  return null;
};

// Helper: Laporkan CENTER KAMERA + zoom saat digeser (Picker Mode) HANYA
// untuk menyelaraskan tampilan saat berpindah provider (Google <-> OSM).
// Nilai ini sengaja TIDAK dipakai sebagai koordinat pin mana pun.
const MapPickerCenter = ({ onChange, onZoomChange = null }) => {
  const map = useMap();
  useEffect(() => {
    const emitView = () => {
      if (onChange) onChange(map.getCenter()); // Init center saat map dibuka
      if (onZoomChange) onZoomChange(map.getZoom());
    };
    emitView();
    map.on('move', emitView);
    map.on('zoom', emitView);
    map.on('zoomend', emitView);
    return () => {
      map.off('move', emitView);
      map.off('zoom', emitView);
      map.off('zoomend', emitView);
    };
  }, [map, onChange, onZoomChange]);
  return null;
};

// Helper: Laporkan zoom Leaflet ke state parent (sinkron antar-provider)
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

// Helper: Layer Control (Satellite/Street)
const MapLayerControl = ({ isSatellite: controlledSatellite, onToggleSatellite }) => {
  const [internalSatellite, setInternalSatellite] = useState(false);
  const isSatellite = typeof controlledSatellite === 'boolean' ? controlledSatellite : internalSatellite;
  const handleToggle = onToggleSatellite || (() => setInternalSatellite((prev) => !prev));

  return (
    <>
      <TileLayer
        attribution={isSatellite ? '&copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community' : '&copy; OpenStreetMap'}
        url={isSatellite 
          ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        }
      />
      <button 
        type="button"
        onClick={handleToggle}
        className="absolute bottom-20 right-4 z-[1000] bg-white p-3 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
        title={isSatellite ? "Mode Jalan" : "Mode Satelit"}
      >
        {isSatellite ? <Layers size={24} /> : <Globe size={24} />}
      </button>
    </>
  );
};

// Helper: Fly Leaflet map smoothly when a location is chosen from search/GPS
const FlyToLocation = ({ target }) => {
  const map = useMap();
  useEffect(() => {
    if (target && Number.isFinite(target.lat) && Number.isFinite(target.lng)) {
      map.flyTo([target.lat, target.lng], target.zoom || 16);
    }
  }, [target, map]);
  return null;
};

// Helper: My Location Button
const MyLocationControl = ({ onLocateRequest }) => {
  const map = useMap();
  
  const handleLocate = () => {
    if (onLocateRequest) {
      onLocateRequest();
      return;
    }
    map.locate({ setView: true, maxZoom: 16, ...HIGH_ACCURACY_GPS_OPTIONS });
  };

  return (
    <button 
      type="button"
      onClick={handleLocate}
      className="absolute bottom-6 right-4 z-[1000] bg-white p-3 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
      title="Lokasi Saya"
    >
      <Navigation size={24} className="fill-sky-600 text-sky-600" />
    </button>
  );
};

// Helper: Auto Locate on Mount (If Permission Granted)
const AutoLocate = () => {
  const map = useMap();
  useEffect(() => {
    if ("geolocation" in navigator && "permissions" in navigator) {
        navigator.permissions.query({ name: 'geolocation' }).then((result) => {
            if (result.state === 'granted') {
                map.locate({ setView: true, maxZoom: 16, ...HIGH_ACCURACY_GPS_OPTIONS });
            }
        });
    }
  }, [map]);
  return null;
};

// Helper: Filter Active Standby/Busy Drivers
const getActiveNearbyDrivers = (driversLocations, center, filterType) => {
  if (!driversLocations || !center) return [];

  return Object.keys(driversLocations).map(key => ({
    id: key,
    ...driversLocations[key]
  })).filter(d => {
      const lastUpdate = d.updatedAt || 0;
      const isActive = (Date.now() - lastUpdate) < 15 * 60 * 1000; 
      if (!isActive) return false;
      if (!d.lat || !d.lng) return false;
      if (filterType && d.vehicleType !== filterType) return false;
      return true;
  });
};

// Helper: Nearby Drivers Layer (Live Standby Drivers)
const NearbyDrivers = ({ driversLocations, center, filterType }) => {
  const activeDrivers = getActiveNearbyDrivers(driversLocations, center, filterType);
  if (activeDrivers.length === 0) return null;

  return (
    <>
      {activeDrivers.map(driver => (
        <Marker 
            key={driver.id} 
            position={[driver.lat, driver.lng]} 
            icon={driver.vehicleType === 'mobil' ? carIcon : motorIcon}
        >
            <Tooltip direction="top" offset={[0, -30]} opacity={1} permanent>
               <span className="font-bold text-xs">{driver.name || 'Driver'}</span>
            </Tooltip>
            <Popup>{driver.status === 'busy' ? 'Driver Sedang Mengantar' : 'Driver Siap (Standby)'}</Popup>
        </Marker>
      ))}
    </>
  );
};

// URL ikon kendaraan untuk SmoothDriverMarker (Leaflet)
const MOTOR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1986/1986937.png';
const CAR_ICON_URL = 'https://cdn-icons-png.flaticon.com/512/1048/1048314.png';

// --- KOMPONEN LIVE TRACKING MAP ---
const TrackingMap = ({
  driverId,
  pickupCoords,
  destCoords = null,
  status,
  driversLocations,
  passengerVehicleType,
  mapProvider = MAP_PROVIDERS.OSM,
  onChangeMapProvider = null,
  onGoogleMapError = null
}) => {
  const [driverPos, setDriverPos] = useState(null);
  const [driverInfo, setDriverInfo] = useState(null);
  const [userPos, setUserPos] = useState(null);
  const [showNearby, setShowNearby] = useState(false);
  const [isSatellite, setIsSatellite] = useState(false);
  // Zoom bersama: dipakai ulang sebagai zoom awal saat ganti provider,
  // jadi tampilan tidak meloncat balik ke zoom default.
  const [trackingZoom, setTrackingZoom] = useState(15);

  useEffect(() => {
    // 1. Ambil Lokasi User (Sekali aja buat patokan)
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setUserPos([pos.coords.latitude, pos.coords.longitude]),
        (err) => {
            if (err.code !== 1 && err.code !== 2 && err.code !== 3) console.debug("Gagal ambil lokasi user:", err.message);
        },
        HIGH_ACCURACY_GPS_OPTIONS
      );
    }

    // 2. Listen Lokasi Driver Realtime dari Firebase
    if (!driverId) return undefined;
    const driverLocRef = ref(realDb, `drivers_locations/${driverId}`);
    const unsubscribe = onValue(driverLocRef, (snapshot) => {
      const data = snapshot.val();
      if (data && data.lat && data.lng) {
        setDriverPos([data.lat, data.lng]);
        setDriverInfo(data);
      }
    });
    return () => unsubscribe();
  }, [driverId]);

  // Snap-to-road: rute jalan driver menuju titik jemput (verified) atau
  // menuju tujuan penumpang (ongoing). Polyline diambil dari Google
  // Directions pada mode Google dan dari OSRM pada mode OpenStreetMap,
  // dan diambil ulang hanya bila driver menyimpang jauh dari rute.
  const routeTargetCoords = normalizeLatLng(status === 'ongoing' ? destCoords : pickupCoords);
  const driverRoutePath = useDriverRoutePath({
    fromPosition: driverPos,
    targetPosition: routeTargetCoords,
    provider: mapProvider,
    enabled: Boolean(driverId && routeTargetCoords)
  });

  // Gerakan halus: setiap fix GPS dianimasikan dengan requestAnimationFrame
  // menyusuri sub-polyline rute di atas, dengan heading mengikuti tikungan.
  const animatedDriverPos = useSmoothDriverPosition(driverPos, { routePath: driverRoutePath });
  const displayDriverPos = animatedDriverPos || normalizeLatLng(driverPos);

  // Center logic
  const center = driverPos || pickupCoords || userPos;
  if (!center) return <div className="p-4 text-center text-xs text-gray-500 bg-gray-100 rounded-lg animate-pulse">📡 Memuat Peta...</div>;

  const anchorPoint = pickupCoords || userPos;
  const shouldShowNearby = (status === 'pending' && anchorPoint) || showNearby;
  const nearbyList = shouldShowNearby
    ? getActiveNearbyDrivers(driversLocations, anchorPoint || center, passengerVehicleType)
    : [];

  const googleMarkers = [];
  if (anchorPoint) {
    googleMarkers.push({
      position: anchorPoint,
      type: 'red-pin',
      popup: 'Titik Jemput'
    });
  }
  if (status === 'pending' && anchorPoint) {
    googleMarkers.push({
      position: anchorPoint,
      type: 'radar',
      popup: 'Mencari Driver Sekitar'
    });
  }
  if (driverPos) {
    googleMarkers.push({
      position: displayDriverPos || driverPos,
      heading: animatedDriverPos?.heading ?? undefined,
      type: driverInfo?.vehicleType === 'mobil' ? 'mobil' : 'motor',
      label: driverInfo?.name || 'Driver Anda',
      popup: 'Driver TrengdiGo'
    });
  }

  return (
    <div className="h-56 w-full rounded-xl overflow-hidden mt-3 border border-gray-200 shadow-inner relative z-0">
       <RadarStyle />
       {mapProvider === MAP_PROVIDERS.GOOGLE ? (
        <NiagaGoGoogleMap
          center={center}
          zoom={trackingZoom}
          onZoomChange={setTrackingZoom}
          isSatellite={isSatellite}
          autoPanCenter={displayDriverPos || (status === 'pending' ? anchorPoint : null)}
          markers={googleMarkers}
          polyline={driverRoutePath}
          circle={status === 'pending' && anchorPoint ? { center: anchorPoint, radius: 2000 } : null}
          nearbyDrivers={nearbyList}
          scrollWheelZoom={false}
          dragging={true}
          onError={onGoogleMapError}
        />
       ) : (
        <MapContainer center={center} zoom={trackingZoom} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false} dragging={true}>
          <MapLayerControl isSatellite={isSatellite} onToggleSatellite={() => setIsSatellite((prev) => !prev)} />
          <MapZoomReporter onZoomChange={setTrackingZoom} />

          {/* Pickup Marker — pin merah, ujung bawah tepat di anchorPoint */}
          {anchorPoint && <Marker position={anchorPoint} icon={redPinIcon}><Popup>Titik Jemput</Popup></Marker>}

          {/* Radar & Nearby Drivers for Pending Status */}
          {shouldShowNearby && (
              <>
                  {status === 'pending' && (
                    <>
                      <Marker position={anchorPoint} icon={radarIcon} />
                      <Circle center={anchorPoint} radius={2000} pathOptions={{ color: '#0ea5e9', fillColor: '#0ea5e9', fillOpacity: 0.1, weight: 1 }} />
                    </>
                  )}
                  <NearbyDrivers driversLocations={driversLocations} center={anchorPoint || center} filterType={passengerVehicleType} />
              </>
          )}

          {/* Rute jalan driver -> titik jemput/tujuan (snap-to-road) */}
          {driverRoutePath && (
            <Polyline positions={driverRoutePath} pathOptions={{ color: '#0284c7', weight: 4, opacity: 0.85 }} />
          )}

          {/* Assigned Driver — halus (rAF + snap-to-road + rotasi heading) */}
          {driverPos && (
            <SmoothDriverMarker
              position={displayDriverPos || driverPos}
              heading={animatedDriverPos?.heading}
              iconUrl={driverInfo?.vehicleType === 'mobil' ? CAR_ICON_URL : MOTOR_ICON_URL}
              size={40}
            >
               <Tooltip direction="top" offset={[0, -30]} opacity={1} permanent>
                  <span className="font-bold text-xs">{driverInfo?.name || 'Driver Anda'}</span>
               </Tooltip>
               <Popup>Driver TrengdiGo</Popup>
            </SmoothDriverMarker>
          )}

          <RecenterMap center={displayDriverPos || (status === 'pending' ? anchorPoint : null)} />
        </MapContainer>
       )}

      {onChangeMapProvider && (
        <div className="absolute top-3 left-3 z-[1000]">
          <MapModeToggle mapProvider={mapProvider} onChangeProvider={onChangeMapProvider} />
        </div>
      )}

      {mapProvider === MAP_PROVIDERS.GOOGLE && (
        <button
          type="button"
          onClick={() => setIsSatellite((prev) => !prev)}
          className="absolute bottom-4 right-4 z-[1000] bg-white p-2.5 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
          title={isSatellite ? 'Mode Jalan' : 'Mode Satelit'}
        >
          {isSatellite ? <Layers size={20} /> : <Globe size={20} />}
        </button>
      )}

      {/* Tombol Lihat Driver Sekitar (Fitur Baru) */}
      <button 
        type="button"
        onClick={() => setShowNearby(!showNearby)}
        className="absolute top-3 right-3 z-[1000] bg-white/90 backdrop-blur-sm p-2 rounded-lg shadow-md text-xs font-bold text-gray-700 flex items-center gap-1 hover:bg-white border border-gray-200"
      >
        <Eye size={14} className={showNearby ? "text-sky-500" : "text-gray-500"} />
        {showNearby ? 'Sembunyikan Driver' : 'Lihat Driver Sekitar'}
      </button>
    </div>
  );
};

// --- KOMPONEN KARTU PENAWARAN DRIVER (InDrive Style) ---
const OfferCard = ({ offer, expiresAt: offerExpiresAt, onAccept, onReject, onTimeout, isRetry = false }) => {
  const [now, setNow] = useState(Date.now());
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const createdAt = getTimestampMillis(offer.createdAt);
  const expiresAt = offerExpiresAt || offer.expiresAt || (createdAt + OFFER_DURATION_MS);
  const duration = Math.max(1, expiresAt - createdAt);
  const progress = Math.min(100, Math.max(0, ((duration - Math.max(0, expiresAt - now)) / duration) * 100));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (now >= expiresAt && onTimeout) onTimeout();
  }, [expiresAt, now, onTimeout]);

  if (now >= expiresAt && !isRetry) return null;

  return (
    <div className={`p-3 rounded-xl border shadow-sm mb-2 relative overflow-hidden animate-in slide-in-from-bottom-2 ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-white border-gray-100'}`}>
      <div className="flex items-center gap-3 relative z-10">
        <div className="w-10 h-10 rounded-full bg-gray-200 overflow-hidden border border-gray-300">
           <img src={offer.driverPhoto || 'https://via.placeholder.com/150'} className="w-full h-full object-cover" alt="Driver" />
        </div>
        <div className="flex-1">
           <h4 className={`font-bold text-sm ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{offer.driverName}</h4>
           <div className="flex items-center gap-1 text-xs text-yellow-500">
              <Star size={10} fill="currentColor" /> {offer.rating ? Number(offer.rating).toFixed(1) : 'Baru'}
              <span className="text-gray-400">• {Number(offer.completedTrips) || 0} perjalanan • {offer.vehicleType === 'mobil' ? 'Mobil' : 'Motor'}</span>
           </div>
           {offer.pickupDistance != null && <p className="text-[11px] text-gray-500">Jarak jemput {Number(offer.pickupDistance).toFixed(1)} km</p>}
           {offer.vehiclePlate && <p className="text-[11px] text-gray-500">Plat terverifikasi: {offer.vehiclePlate}</p>}
        </div>
        <div className="text-right">
           <p className="font-bold text-sky-600">Rp {(offer.price || 0).toLocaleString('id-ID')}</p>
           <p className="text-[11px] text-gray-500">Berlaku {Math.max(0, Math.ceil((expiresAt - now) / 1000))} dtk</p>
        </div>
      </div>
      
      <button 
        onClick={onAccept}
        disabled={now >= expiresAt && !isRetry}
        className="mt-3 w-full relative h-9 bg-gray-100 dark:bg-slate-800 rounded-lg overflow-hidden group"
      >
        {/* Progress Bar Animation */}
        <div 
            className="absolute top-0 left-0 h-full bg-sky-500/20 dark:bg-sky-500/40 transition-all ease-linear"
            style={{ width: `${progress}%`, transitionDuration: '100ms' }}
        ></div>
        <span className="relative z-10 text-xs font-bold text-sky-600 dark:text-sky-400 group-hover:text-sky-700">{isRetry ? 'Lanjutkan Persetujuan' : 'Terima Tawaran'}</span>
      </button>
      {onReject && !isRetry && (
        <button onClick={onReject} className="w-full mt-2 py-2 text-xs font-bold text-gray-500 hover:text-red-500">
          Tolak Penawaran
        </button>
      )}
    </div>
  );
};

const NiagaGo = ({ onOpenProfile, playCustomNotificationSound }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const navigate = useNavigate();
  
  // State User & Role
  const [userProfile, setUserProfile] = useState(null);
  const [isDriverMode, setIsDriverMode] = useState(() => {
    try {
      const uid = auth.currentUser?.uid;
      return Boolean(uid && localStorage.getItem(`niagaGoDriverMode:${uid}`) === 'true');
    } catch {
      return false;
    }
  });
  const [activeVehicle, setActiveVehicle] = useState(() => {
    try {
      const uid = auth.currentUser?.uid;
      const savedVehicle = uid && localStorage.getItem(`niagaGoVehicle:${uid}`);
      return savedVehicle === 'mobil' ? 'mobil' : 'motor';
    } catch {
      return 'motor';
    }
  }); // 'motor' | 'mobil' (Status Driver saat ini)
  const [driverService, setDriverService] = useState('ojek'); // 'ojek' | 'food'
  const [userLocation, setUserLocation] = useState(null); // Lokasi GPS User (Untuk proteksi order jauh)

  // State Form Order
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [price, setPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const createOrderInProgressRef = useRef(false);
  const [searchClock, setSearchClock] = useState(Date.now());
  const [isLocating, setIsLocating] = useState(false); // State loading GPS
  const [vehicleType, setVehicleType] = useState('motor'); // 'motor' | 'mobil'
  const [estDistance, setEstDistance] = useState(null);
  const [estDuration, setEstDuration] = useState(null);
  const [routeDistanceKm, setRouteDistanceKm] = useState(null);
  const [routeEstimateError, setRouteEstimateError] = useState('');
  const [isEstimatingRoute, setIsEstimatingRoute] = useState(false);
  const routeEstimateRequestRef = useRef(0);
  
  // State Map Picker & Coordinates
  const [pickupCoords, setPickupCoords] = useState(null); // {lat, lng}
  const [destCoords, setDestCoords] = useState(null); // {lat, lng}
  const [mapPickerMode, setMapPickerMode] = useState(null); // 'pickup' | 'destination'
  // Titik terpilih picker = posisi SATU pin merah utama. Hanya berubah dari
  // sumber eksplisit: klik peta, drag pin, hasil pencarian, tombol "Lokasi
  // Saya"/"Gunakan Lokasi Saat Ini", koordinat tersimpan saat modal dibuka,
  // atau isi awal dari GPS — TIDAK PERNAH dari pan/zoom kamera. Posisi GPS
  // user sendiri ditampilkan sebagai titik lingkaran biru kecil.
  const [pickerSelectedCoords, setPickerSelectedCoords] = useState(null); // {lat, lng}
  // Label patokan titik terpilih ("Nama Tempat — Alamat"). Diisi dari
  // detail POI/pencarian atau resolusi spesifik per koordinat, dan
  // dipertahankan saat konfirmasi — tidak ditimpa reverse-geocode jalan
  // umum. Dikosongkan setiap kali titik berubah ke koordinat baru.
  const [pickerSelectedLabel, setPickerSelectedLabel] = useState(null);
  const pickerLabelTokenRef = useRef(0);
  // Penanda pilihan eksplisit user (klik/drag pin/pencarian/tombol GPS).
  // Selama false, pin merah masih boleh mengikuti perbaikan fix GPS
  // (akurasi makin baik) — sesudah true, GPS tidak pernah menggeser pin.
  const pickerPinExplicitRef = useRef(false);
  // Akurasi fix GPS terbaik yang sudah dipakai untuk pin (meter). Fix
  // pertama GPS mobile sering kasar (puluhan meter, bisa meleset ke jalan
  // raya); pin hanya mengikuti fix yang akurasinya membaik dari ini.
  const pickerBestGpsAccuracyRef = useRef(Infinity);
  // Token pembatalan penyempurnaan GPS tombol "Lokasi Saya": interaksi
  // eksplisit (klik/drag/cari) menaikkannya agar watch GPS berhenti
  // menggeser pin.
  const pickerGpsTokenRef = useRef(0);
  // Center KAMERA picker — hanya untuk menyelaraskan tampilan (view) saat
  // berpindah provider Google <-> OSM. Bukan koordinat pin.
  const [pickerCameraCenter, setPickerCameraCenter] = useState(null); // {lat, lng} | Leaflet LatLng
  const [mapProvider, setMapProvider] = useState(() => getSavedMapProvider());
  const [isSatelliteMap, setIsSatelliteMap] = useState(false);
  const [pickerFlyTarget, setPickerFlyTarget] = useState(null);
  // Zoom picker bersama — diisi event zoom kedua provider, lalu dipakai
  // sebagai zoom awal provider berikutnya saat tab peta diganti.
  const [pickerZoom, setPickerZoom] = useState(15);
  const [areaContext, setAreaContext] = useState(null);
  const [nearbyRecommendations, setNearbyRecommendations] = useState([]);
  const [isRefreshingArea, setIsRefreshingArea] = useState(false);
  const lastAreaPosRef = useRef(null);
  const lastAreaRefreshAtRef = useRef(0);

  // State Data
  const [orders, setOrders] = useState([]);
  const [driversLocations, setDriversLocations] = useState({});
  const [foodDeliveries, setFoodDeliveries] = useState([]); // State untuk orderan Trengdi Food
  const [activeFoodOrders, setActiveFoodOrders] = useState([]); // State untuk orderan Food yang SEDANG diambil driver

  // State Withdrawal
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawData, setWithdrawData] = useState({ bank: '', number: '', name: '', amount: '' });
  const [withdrawReceipt, setWithdrawReceipt] = useState(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [driverWithdrawals, setDriverWithdrawals] = useState([]);
  const pendingDriverWithdrawalTotal = driverWithdrawals
    .filter((item) => ['pending', 'processing'].includes(item.status))
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const currentDriverBalance = Number(userProfile?.balance || 0);
  const availableForWithdrawal = Math.max(0, currentDriverBalance - pendingDriverWithdrawalTotal);
  const [receiptLogo, setReceiptLogo] = useState(null);
  const withdrawReceiptRef = useRef(null);

  useEffect(() => {
    const loadReceiptLogo = async () => {
      try {
        const snapshot = await get(ref(realDb, 'admin/banners/receipt_logo'));
        const value = snapshot.val();
        setReceiptLogo(typeof value === 'string' ? value : value?.url || null);
      } catch (error) {
        console.warn('Logo struk tidak dapat dimuat:', error);
      }
    };
    loadReceiptLogo();
  }, []);

  useEffect(() => {
    if (!userProfile?.uid) {
      setDriverWithdrawals([]);
      return undefined;
    }
    const requestsQuery = query(collection(dbFirestore, 'withdrawals'), where('userId', '==', userProfile.uid));
    const unsubscribe = onSnapshot(requestsQuery, (snapshot) => {
      const requests = snapshot.docs
        .map((withdrawalDoc) => ({ id: withdrawalDoc.id, ...withdrawalDoc.data() }))
        .filter((request) => request.source === 'trengdi_go_driver')
        .sort((a, b) => (getTimestampMillis(b.createdAt) || getTimestampMillis(b.createdAtClient)) - (getTimestampMillis(a.createdAt) || getTimestampMillis(a.createdAtClient)));
      setDriverWithdrawals(requests);
    }, (error) => console.error('Gagal memuat riwayat penarikan driver:', error));
    return () => unsubscribe();
  }, [userProfile?.uid]);

  // State Registration Driver
  const [viewMode, setViewMode] = useState('main'); // 'main' | 'register' | 'performa'
  const [regForm, setRegForm] = useState({ 
    name: '', 
    email: '', 
    phone: '', 
    plateNumber: '', // Plat nomor
    vehicles: {
      motor: { active: true, plate: '' },
      mobil: { active: false, plate: '' }
    },
    services: { niagaGo: true, niagaFood: false } // Default TrengdiGo dicentang
  });
  const [ktmFile, setKtmFile] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [latestReg, setLatestReg] = useState(null);
  const [viewingRouteOrder, setViewingRouteOrder] = useState(null); // State untuk Driver lihat rute
  const [adminPaymentInfo, setAdminPaymentInfo] = useState(null); // Info Rekber Admin
  
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [selectedOrderForPayment, setSelectedOrderForPayment] = useState(null);
  const [actionLoading, setActionLoading] = useState(null); // State untuk loading tombol aksi driver
  const [takingOrderId, setTakingOrderId] = useState(null); // State untuk loading ambil order
  const [paymentProofFile, setPaymentProofFile] = useState(null);
  const [paymentProofPreview, setPaymentProofPreview] = useState(null);
  const [showQrisModal, setShowQrisModal] = useState(false);
  const [searchExpiryMs, setSearchExpiryMs] = useState(DEFAULT_SEARCH_EXPIRY_MS);
  const [searchExpiryLoaded, setSearchExpiryLoaded] = useState(false);
  const [allowRemoteTripCompletionForTesting, setAllowRemoteTripCompletionForTesting] = useState(false);
  const expiringOrderIdsRef = useRef(new Set());
  const [activeChat, setActiveChat] = useState(null);
  const [openingChatOrderId, setOpeningChatOrderId] = useState(null);
  const [unreadChatCounts, setUnreadChatCounts] = useState({});
  const activeChatRef = useRef(null);
  const seenNiagaGoMessagesRef = useRef(new Map());

  useEffect(() => {
    activeChatRef.current = activeChat;
  }, [activeChat]);

  // Restore each account's mode and vehicle after reopening TrengdiGo.
  useEffect(() => {
    if (!userProfile?.uid) return;
    try {
      setIsDriverMode(localStorage.getItem(`niagaGoDriverMode:${userProfile.uid}`) === 'true');
      const savedVehicle = localStorage.getItem(`niagaGoVehicle:${userProfile.uid}`);
      if (savedVehicle === 'motor' || savedVehicle === 'mobil') setActiveVehicle(savedVehicle);
    } catch (error) {
      console.warn('Preferensi mode TrengdiGo tidak dapat dipulihkan:', error);
    }
  }, [userProfile?.uid]);

  // --- STATE PERFORMA DRIVER ---
  const [driverEarnings, setDriverEarnings] = useState({}); // { orderId: {...} }
  const [driverReviews, setDriverReviews] = useState({}); // { orderId: {...} }
  const [passengerReviews, setPassengerReviews] = useState({});
  const [passengerReviewSummaries, setPassengerReviewSummaries] = useState({});
  const passengerReviewRequestsRef = useRef(new Set());
  const passengerRatingPromptedRef = useRef(new Set());
  const passengerRatingPromptInFlightRef = useRef(false);
  const driverRatingPromptedRef = useRef(new Set());
  const driverRatingPromptInFlightRef = useRef(false);
  const [performaTab, setPerformaTab] = useState('hari'); // 'hari' | 'minggu' | 'bulan'
  const [showEarningsDetail, setShowEarningsDetail] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const [selectedTripDetail, setSelectedTripDetail] = useState(null); // order untuk detail trip

  const getAuthorizedDriverOrder = async (orderId, allowedStatuses) => {
    if (!isDriverMode || !userProfile?.uid) {
      throw new Error('Navigasi hanya tersedia dalam mode driver.');
    }

    const orderSnapshot = await getDoc(doc(dbFirestore, 'ojek_orders', orderId));
    if (!orderSnapshot.exists()) throw new Error('Pesanan tidak ditemukan.');

    const order = orderSnapshot.data();
    if (order.driverId !== userProfile.uid) {
      throw new Error('Anda tidak berwenang mengakses perjalanan ini.');
    }
    if (!allowedStatuses.includes(order.status)) {
      throw new Error('Status pesanan tidak mengizinkan tindakan ini.');
    }

    return order;
  };

  const handleOpenDriverNavigation = async (order, target) => {
    let mapsWindow = null;
    try {
      // Open immediately during the click so mobile popup blockers allow the
      // Maps handoff and keep the TrengdiGo order screen mounted in its tab.
      mapsWindow = window.open('about:blank', '_blank');
      if (order.driverId !== userProfile?.uid) {
        throw new Error('Navigasi hanya tersedia untuk pesanan milik Anda.');
      }

      const currentOrder = await getAuthorizedDriverOrder(
        order.id,
        target === 'pickup'
          ? ['verified', 'ongoing']
          : ['ongoing']
      );
      const coordinates = normalizeGpsCoordinates(
        target === 'pickup' ? currentOrder.pickupCoords : currentOrder.destCoords
      );
      if (!coordinates) {
        throw new Error(target === 'pickup'
          ? 'Koordinat penjemputan tidak tersedia pada pesanan ini.'
          : 'Koordinat tujuan tidak tersedia pada pesanan ini.');
      }

      const mapsUrl = getGoogleMapsDirectionsUrl(coordinates);
      if (!mapsWindow) {
        // If the browser blocks a new tab, keep the current app usable and offer
        // the URL through a normal link opened by the user.
        await Swal.fire({
          title: 'Izinkan Google Maps',
          text: 'Browser memblokir tab baru. Izinkan pop-up lalu tekan navigasi lagi.',
          icon: 'info'
        });
        return;
      }
      mapsWindow.opener = null;
      mapsWindow.location.replace(mapsUrl);
    } catch (error) {
      if (mapsWindow && !mapsWindow.closed) mapsWindow.close();
      console.error('Gagal membuka navigasi TrengdiGo:', error);
      Swal.fire('Navigasi Tidak Tersedia', error.message || 'Gagal membuka navigasi.', 'error');
    }
  };

  const handleSharePickupLocation = async (order) => {
    try {
      if (order.driverId !== userProfile?.uid) {
        throw new Error('Lokasi hanya dapat dibagikan oleh driver pemilik pesanan.');
      }

      const currentOrder = await getAuthorizedDriverOrder(order.id, ['verified', 'ongoing']);
      const coordinates = normalizeGpsCoordinates(currentOrder.pickupCoords);
      if (!coordinates) throw new Error('Koordinat penjemputan tidak tersedia pada pesanan ini.');

      const mapsUrl = getGoogleMapsDirectionsUrl(coordinates);
      const pickupLabel = currentOrder.pickup || 'Lokasi penjemputan';
      const shareText = [
        'TrengdiGo - lokasi penjemputan',
        pickupLabel,
        `Koordinat GPS: ${coordinates.lat}, ${coordinates.lng}`,
        `Google Maps: ${mapsUrl}`
      ].join('\n');

      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Lokasi Penjemputan TrengdiGo',
          text: shareText,
          url: mapsUrl
        });
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(mapsUrl);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = mapsUrl;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textArea);
        if (!copied) throw new Error('Browser tidak dapat menyalin tautan.');
      }
      await Swal.fire('Tautan Disalin', 'Tautan lokasi penjemputan siap dibagikan.', 'success');
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('Gagal membagikan lokasi penjemputan TrengdiGo:', error);
      Swal.fire('Gagal Membagikan Lokasi', error.message || 'Periksa izin berbagi atau clipboard browser.', 'error');
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setSearchClock(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubscribe = onValue(ref(realDb, 'admin/settings'), (snapshot) => {
      const settings = snapshot.val() || {};
      setAllowRemoteTripCompletionForTesting(settings.allowRemoteTripCompletionForTesting === true);
      if (settings.autoExpireOjekOrders === false) {
        setSearchExpiryMs(Infinity);
        setSearchExpiryLoaded(true);
        return;
      }

      const value = Number(settings.niagaGoOrderExpiryValue ?? 10);
      const multiplier = settings.niagaGoOrderExpiryUnit === 'seconds' ? 1000 : 60 * 1000;
      const configuredExpiry = value * multiplier;
      setSearchExpiryMs(Number.isFinite(configuredExpiry) && configuredExpiry > 0
        ? Math.min(configuredExpiry, 7 * 24 * 60 * 60 * 1000)
        : DEFAULT_SEARCH_EXPIRY_MS);
      setSearchExpiryLoaded(true);
    }, (error) => {
      console.error('Gagal memuat pengaturan masa aktif TrengdiGo:', error);
      setSearchExpiryMs(DEFAULT_SEARCH_EXPIRY_MS);
      setSearchExpiryLoaded(true);
    });
    return () => unsubscribe();
  }, []);

  // Prefill Form Pendaftaran saat User Profile dimuat
  useEffect(() => {
    if (userProfile) {
      setRegForm(prev => ({
        ...prev,
        name: userProfile.displayName || '',
        email: userProfile.email || '',
        phone: userProfile.phoneNumber || ''
      }));
    }

    // Cek Status Pendaftaran Terakhir
    if (userProfile?.uid) {
      const q = query(collection(dbFirestore, 'driver_registrations'), where('userId', '==', userProfile.uid));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const docs = snapshot.docs.map(doc => doc.data());
        if (docs.length > 0) {
          // Ambil yang paling baru
          docs.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
          setLatestReg(docs[0]);
        }
      });
      return () => unsubscribe();
    }
  }, [userProfile]);

  // Fetch Admin Payment Info (Rekber)
  useEffect(() => {
    const infoRef = ref(realDb, 'admin/paymentInfo'); // Sync dengan Marketplace path
    const unsubscribe = onValue(infoRef, (snap) => {
      if (snap.exists()) setAdminPaymentInfo(snap.val());
    });
    return () => unsubscribe();
  }, []);

  const handleChangeMapProvider = (nextProvider) => {
    setMapProvider(nextProvider);
    saveMapProvider(nextProvider);
  };

  // Buka picker dari koordinat tersimpan (bukan sisa center sesi sebelumnya)
  // dengan zoom default, agar begin/end state kedua provider identik.
  const handleOpenMapPicker = (mode) => {
    setPickerFlyTarget(null);
    setPickerZoom(15);
    const savedCoords = mode === 'pickup' ? pickupCoords : destCoords;
    // Titik pilihan awal = koordinat tersimpan; bila belum ada, diisi
    // pembacaan GPS lewat effect di bawah (mengikuti fix yang makin akurat).
    pickerPinExplicitRef.current = Boolean(savedCoords);
    pickerBestGpsAccuracyRef.current = Infinity;
    pickerGpsTokenRef.current += 1;
    pickerLabelTokenRef.current += 1;
    setPickerSelectedCoords(savedCoords);
    setPickerSelectedLabel(savedCoords ? ((mode === 'pickup' ? pickup : destination) || null) : null);
    setPickerCameraCenter(savedCoords || userLocation);
    setMapPickerMode(mode);
  };

  // Tandai titik sebagai pilihan eksplisit user: pin merah berhenti
  // mengikuti GPS dan penyempurnaan GPS yang sedang berjalan dibatalkan.
  // Label patokan ikut disetel (null bila belum diketahui untuk titik ini).
  const markPickerPointExplicit = (coords, label = null) => {
    pickerPinExplicitRef.current = true;
    pickerGpsTokenRef.current += 1;
    pickerLabelTokenRef.current += 1;
    setPickerSelectedCoords(coords);
    setPickerSelectedLabel(label);
  };

  // Ambil label patokan paling spesifik untuk titik baru (POI terdekat
  // ≤25 m / bangunan / nomor rumah + jalan + wilayah) tanpa memblokir UI.
  const applyPickerLabelForCoords = (coords) => {
    const token = pickerLabelTokenRef.current;
    resolveSpecificPlaceLabel(coords.lat, coords.lng, {
      preferGoogle: mapProvider === MAP_PROVIDERS.GOOGLE
    })
      .then((label) => {
        if (label && pickerLabelTokenRef.current === token) {
          setPickerSelectedLabel(label);
        }
      })
      .catch(() => {});
  };

  // Klik peta (Google: payload bisa membawa placeId POI; Leaflet: polos).
  // POI: ambil detail resmi Google (nama + alamat + geometri) dan pakai
  // sebagai patokan. Titik sembarang: resolusi label spesifik per titik.
  const handlePickerMapClick = (payload) => {
    const coords = normalizeLatLng(payload);
    if (!coords) return;
    markPickerPointExplicit(coords);

    if (payload?.placeId) {
      const token = pickerLabelTokenRef.current;
      fetchGooglePlaceDetails(payload.placeId)
        .then((detail) => {
          if (pickerLabelTokenRef.current !== token) return;
          const placeCoords = { lat: detail.lat, lng: detail.lng };
          setPickerSelectedCoords(placeCoords);
          setPickerSelectedLabel(detail.label || null);
          setPickerCameraCenter(placeCoords);
        })
        .catch(() => applyPickerLabelForCoords(coords));
      return;
    }
    applyPickerLabelForCoords(coords);
  };

  // Pin selesai di-drag ke titik baru: titik itu pilihan eksplisit,
  // labelnya dicari dari detail paling spesifik pada koordinat akhir.
  const handlePickerPinDragged = (coords) => {
    const normalized = normalizeLatLng(coords);
    if (!normalized) return;
    markPickerPointExplicit(normalized);
    applyPickerLabelForCoords(normalized);
  };

  // Selama user belum memilih titik secara eksplisit, pin merah mengikuti
  // fix GPS yang akurasinya membaik (best-fix-wins). Fix kasar pertama
  // (sering meleset ke jalan raya) ditimpa fix berikutnya yang lebih
  // akurat (mis. masuk gang) — bukan diam di fix pertama. Pilihan
  // eksplisit (klik/drag/cari) tidak pernah ditimpa effect ini.
  useEffect(() => {
    if (!mapPickerMode || pickerPinExplicitRef.current || !userLocation) return;
    const accuracy = Number(userLocation.accuracy);
    const accuracyValue = Number.isFinite(accuracy) ? accuracy : Infinity;
    if (accuracyValue <= pickerBestGpsAccuracyRef.current) {
      pickerBestGpsAccuracyRef.current = accuracyValue;
      pickerLabelTokenRef.current += 1;
      setPickerSelectedCoords({ lat: userLocation.lat, lng: userLocation.lng });
      setPickerSelectedLabel(null);
    }
  }, [mapPickerMode, userLocation]);

  const handleGoogleMapError = (errorMessage) => {
    setMapProvider(MAP_PROVIDERS.OSM);
    saveMapProvider(MAP_PROVIDERS.OSM);
    Swal.fire({
      toast: true,
      position: 'top',
      icon: 'warning',
      title: errorMessage || 'Google Maps belum siap, beralih ke OpenStreetMap',
      showConfirmButton: false,
      timer: 3500
    });
  };

  const mapProviderRef = useRef(mapProvider);
  mapProviderRef.current = mapProvider;

  const refreshAreaRecommendations = async (lat, lng, force = false) => {
    const movedMeters = lastAreaPosRef.current
      ? calculateDistanceMeters(lastAreaPosRef.current, { lat, lng })
      : Infinity;
    const elapsedMs = Date.now() - lastAreaRefreshAtRef.current;

    if (!force && movedMeters < 150 && elapsedMs < 15000) return;

    lastAreaPosRef.current = { lat, lng };
    lastAreaRefreshAtRef.current = Date.now();
    setIsRefreshingArea(true);
    try {
      const preferGoogle = mapProviderRef.current === MAP_PROVIDERS.GOOGLE;
      const nextArea = await reverseGeocodeArea(lat, lng, preferGoogle);
      setAreaContext(nextArea);
      const recs = await getNearbyRecommendations(lat, lng, nextArea, preferGoogle);
      setNearbyRecommendations(recs);
    } catch (err) {
      console.debug('Gagal memperbarui rekomendasi sekitar:', err?.message);
    } finally {
      setIsRefreshingArea(false);
    }
  };

  // --- GET & WATCH USER LOCATION (GPS) ---
  useEffect(() => {
    if (!('geolocation' in navigator)) return undefined;

    const handlePosition = (pos) => {
      const nextLoc = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      };
      setUserLocation(nextLoc);
      refreshAreaRecommendations(nextLoc.lat, nextLoc.lng);
    };

    navigator.geolocation.getCurrentPosition(
      handlePosition,
      (err) => console.debug('GPS User Error:', err.message),
      HIGH_ACCURACY_GPS_OPTIONS
    );

    const watchId = navigator.geolocation.watchPosition(
      handlePosition,
      (err) => {
        if (err.code !== 1 && err.code !== 2 && err.code !== 3) {
          console.debug('GPS Watch User Error:', err.message);
        }
      },
      HIGH_ACCURACY_GPS_OPTIONS
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (userLocation?.lat != null && userLocation?.lng != null) {
      refreshAreaRecommendations(userLocation.lat, userLocation.lng, true);
    }
  }, [mapProvider]);

  // --- 1. FETCH USER DATA (REALTIME DB) ---
  useEffect(() => {
    let unsubscribeUser = null;
    const unsubscribeAuth = auth.onAuthStateChanged((user) => {
      if (unsubscribeUser) {
        unsubscribeUser();
        unsubscribeUser = null;
      }
      if (user) {
        // Ganti ke onValue agar saldo update realtime
        const userRef = ref(realDb, `users/${user.uid}`);
        unsubscribeUser = onValue(userRef, (snapshot) => {
          if (snapshot.exists()) {
            setUserProfile({ uid: user.uid, ...snapshot.val() });
          } else {
            // Fallback jika data belum lengkap di DB
            setUserProfile({ uid: user.uid, displayName: user.displayName, phoneNumber: user.phoneNumber });
          }
        }, (error) => {
          console.error('Gagal memuat profil pengguna TrengdiGo:', error);
          setUserProfile({ uid: user.uid, displayName: user.displayName, phoneNumber: user.phoneNumber });
        });
      } else {
        setUserProfile(null);
      }
    });
    return () => {
      unsubscribeAuth();
      if (unsubscribeUser) unsubscribeUser();
    };
  }, []);

  // --- FETCH DRIVERS LOCATIONS (GLOBAL) ---
  useEffect(() => {
    const driversRef = ref(realDb, 'drivers_locations');
    const unsubscribe = onValue(driversRef, (snapshot) => {
      if (snapshot.exists()) {
        setDriversLocations(snapshot.val());
      } else {
        setDriversLocations({});
      }
    });
    return () => unsubscribe();
  }, []);

  // --- FETCH FOOD DELIVERIES (REALTIME DB) ---
  useEffect(() => {
    if (isDriverMode) {
      const poolRef = ref(realDb, 'food_delivery_pool');
      const unsubscribe = onValue(poolRef, (snapshot) => {
        const data = snapshot.val();
        const availableDeliveries = data ? Object.keys(data).map(key => ({ id: key, ...data[key] })) : [];
        setFoodDeliveries(availableDeliveries.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      });
      return () => unsubscribe();
    }
  }, [isDriverMode]);

  // --- FETCH ACTIVE FOOD ORDERS (DRIVER) ---
  useEffect(() => {
    if (isDriverMode && userProfile?.uid) {
      // FIX: Gunakan realQuery (alias) untuk Realtime DB, bukan query (Firestore)
      const ordersRef = realQuery(ref(realDb, 'orders'), orderByChild('driverId'), equalTo(userProfile.uid));
      const unsubscribe = onValue(ordersRef, (snapshot) => {
        const data = snapshot.val();
        if (data) {
            const myOrders = Object.keys(data).map(key => ({ id: key, ...data[key], type: 'food' }));
            setActiveFoodOrders(myOrders.filter(o => !o.hiddenForDriver));
        } else {
            setActiveFoodOrders([]);
        }
      });
      return () => unsubscribe();
    }
  }, [isDriverMode, driverService, userProfile?.uid]);

  // --- FETCH ULASAN PENUMPANG UNTUK PERFORMA PRIBADI ---
  useEffect(() => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    if (!uid) {
      setPassengerReviews({});
      return undefined;
    }
    const passengerReviewsRef = ref(realDb, `passenger_reviews/${uid}`);
    return onValue(passengerReviewsRef, (snapshot) => {
      setPassengerReviews(snapshot.exists() ? snapshot.val() : {});
    }, (error) => {
      console.warn('Gagal memuat ulasan penumpang pribadi:', error);
    });
  }, [userProfile?.uid]);

  // Driver dapat melihat rating penumpang pada order yang masuk.
  useEffect(() => {
    if (!isDriverMode) {
      passengerReviewRequestsRef.current.clear();
      setPassengerReviewSummaries({});
      return;
    }
    const passengerIds = [...new Set(orders.filter((order) => order.type !== 'food' && order.userId).map((order) => order.userId))];
    passengerIds.forEach((passengerId) => {
      if (passengerReviewRequestsRef.current.has(passengerId)) return;
      passengerReviewRequestsRef.current.add(passengerId);
      get(ref(realDb, `passenger_reviews/${passengerId}`))
        .then((snapshot) => {
          const summary = summarizeReviews(snapshot.exists() ? snapshot.val() : {});
          setPassengerReviewSummaries((current) => ({ ...current, [passengerId]: summary }));
        })
        .catch((error) => {
          console.warn('Rating penumpang tidak dapat dimuat:', error);
          setPassengerReviewSummaries((current) => ({ ...current, [passengerId]: { average: null, count: 0 } }));
        });
    });
  }, [isDriverMode, orders]);

  // --- FETCH DRIVER EARNINGS & REVIEWS (REALTIME DB) ---
  useEffect(() => {
    if (!isDriverMode || !userProfile?.uid) return;
    const earningsRef = ref(realDb, `driver_earnings/${userProfile.uid}`);
    const unsubEarnings = onValue(earningsRef, (snap) => {
      setDriverEarnings(snap.exists() ? snap.val() : {});
    });
    const reviewsRef = ref(realDb, `driver_reviews/${userProfile.uid}`);
    const unsubReviews = onValue(reviewsRef, (snap) => {
      setDriverReviews(snap.exists() ? snap.val() : {});
    });
    return () => { unsubEarnings(); unsubReviews(); };
  }, [isDriverMode, userProfile?.uid]);

  // --- REALTIME DATA FETCHING ---
  useEffect(() => {
    if (!dbFirestore || !userProfile?.uid) {
      return;
    }

    const ordersRef = collection(dbFirestore, 'ojek_orders');
    const subscriptions = [];
    let pendingDriverOrders = [];
    let assignedDriverOrders = [];
    let hasShownListenerError = false;

    const publishDriverOrders = () => {
      const byId = new Map([...pendingDriverOrders, ...assignedDriverOrders].map((order) => [order.id, order]));
      const visible = Array.from(byId.values()).filter((order) => !order.hiddenForDriver);
      setOrders(visible);
    };

    const listenTo = (ordersQuery, onData) => subscriptions.push(onSnapshot(ordersQuery, (snapshot) => {
      onData(snapshot.docs.map((snapshotDoc) => ({ id: snapshotDoc.id, ...snapshotDoc.data() })));
    }, (error) => {
      console.error('Gagal ambil data order:', error);
      if (!hasShownListenerError) {
        hasShownListenerError = true;
        Swal.fire('Gagal Memuat Pesanan', error.message || 'Periksa koneksi dan izin database.', 'error');
      }
    }));

    if (isDriverMode) {
      listenTo(query(ordersRef, where('status', '==', 'pending')), (data) => {
        pendingDriverOrders = data;
        publishDriverOrders();
      });
      listenTo(query(ordersRef, where('driverId', '==', userProfile.uid)), (data) => {
        assignedDriverOrders = data;
        publishDriverOrders();

        // Pulihkan riwayat order selesai yang belum sempat tercatat, termasuk order cash lama.
        data.forEach(async (orderItem) => {
          if (orderItem.status !== 'completed') return;

          const completedAt = getTimestampMillis(orderItem.completedAt) || Date.now();
          const price = Number(orderItem.agreedPrice ?? orderItem.price ?? orderItem.fareAmount);
          if (!Number.isSafeInteger(price) || price <= 0) return;
          const appFee = calculateAdminFee(price);
          const netIncome = Math.max(0, price - appFee);
          const nowMs = completedAt;
          const earningsRef = ref(realDb, `driver_earnings/${userProfile.uid}/${orderItem.id}`);
          const earningsSnapshot = await get(earningsRef).catch(() => null);

          try {
            if (orderItem.paymentMethod === 'saldo' && orderItem.driverCredited !== true) {
              const driverRef = ref(realDb, `users/${userProfile.uid}`);
              const payoutResult = await runTransaction(driverRef, (current) => {
                if (!current) return current;
                const payouts = current.niagaGoPayouts || {};
                if (payouts[orderItem.id]) return current;
                return {
                  ...current,
                  balance: (parseInt(current.balance) || 0) + netIncome,
                  niagaGoPayouts: { ...payouts, [orderItem.id]: { amount: netIncome, paidAt: nowMs } }
                };
              });
              if (!payoutResult.committed && !payoutResult.snapshot.child(`niagaGoPayouts/${orderItem.id}`).exists()) {
                throw new Error('Pencairan saldo driver belum dapat dipastikan.');
              }
            }

            if (!earningsSnapshot?.exists()) {
              await update(earningsRef, {
                orderId: orderItem.id,
                date: new Date(completedAt).toISOString().split('T')[0],
                completedAt,
                price,
                netIncome,
                appFee,
                paymentMethod: orderItem.paymentMethod || 'cash',
                pickup: orderItem.pickup || '',
                destination: orderItem.destination || '',
                distance: orderItem.distance || orderItem.routeDistanceKm || 0,
                duration: orderItem.duration || 0,
                pickupTime: orderItem.pickupStartedAt || null,
                driverCredited: true
              });
            }

            if (orderItem.paymentMethod === 'saldo' && orderItem.driverCredited !== true) {
              await updateDoc(doc(dbFirestore, 'ojek_orders', orderItem.id), { driverCredited: true });
            }
          } catch (autoCreditErr) {
            console.warn('Driver earnings recovery error:', autoCreditErr);
          }
        });
      });
    } else {
      listenTo(query(ordersRef, where('userId', '==', userProfile.uid)), (data) => {
        setOrders(data.filter((order) => !order.hiddenForUser));
      });
    }

    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [isDriverMode, userProfile?.uid]);

  // Listen to the signed-in participant's active TrengdiGo chats. The unread
  // badge is derived from incoming messages still marked unread; sound plays
  // only for newly added messages, never for the initial history snapshot.
  useEffect(() => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    if (!uid) {
      setUnreadChatCounts({});
      seenNiagaGoMessagesRef.current.clear();
      return undefined;
    }

    const activeStatuses = new Set(['accepted', 'paid', 'verified', 'ongoing']);
    const chatOrders = orders.filter((order) =>
      activeStatuses.has(order.status)
      && order.driverId
      && (isDriverMode ? order.driverId === uid : order.userId === uid)
    );
    const orderIds = new Set(chatOrders.map((order) => order.id));
    setUnreadChatCounts((current) => Object.fromEntries(
      Object.entries(current).filter(([orderId]) => orderIds.has(orderId))
    ));

    const unsubscribers = chatOrders.map((order) => {
      const roomKey = `${uid}:${order.id}`;
      return onValue(ref(realDb, `niagago_chats/${order.id}/messages`), (snapshot) => {
        const messages = snapshot.val() || {};
        const entries = Object.entries(messages);
        const previousIds = seenNiagaGoMessagesRef.current.get(roomKey);

        if (previousIds) {
          const hasNewIncomingMessage = entries.some(([messageId, message]) =>
            !previousIds.has(messageId) && message?.senderId && message.senderId !== uid
          );
          if (hasNewIncomingMessage && playCustomNotificationSound) {
            Promise.resolve(playCustomNotificationSound()).catch((soundError) => {
              console.debug('Suara notifikasi chat TrengdiGo tidak dapat diputar:', soundError);
            });
          }
        }

        seenNiagaGoMessagesRef.current.set(roomKey, new Set(entries.map(([messageId]) => messageId)));
        const isChatOpen = activeChatRef.current?.orderId === order.id;
        const unreadCount = isChatOpen ? 0 : entries.filter(([, message]) =>
          message?.senderId !== uid && message?.status !== 'read'
        ).length;
        setUnreadChatCounts((current) => ({ ...current, [order.id]: unreadCount }));
      }, (listenerError) => {
        console.warn('Gagal memantau pesan TrengdiGo:', listenerError);
      });
    });

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [orders, isDriverMode, userProfile?.uid, playCustomNotificationSound]);

  useEffect(() => {
    if (!searchExpiryLoaded || isDriverMode || !dbFirestore || !userProfile?.uid || !Number.isFinite(searchExpiryMs)) return undefined;

    const expireOwnInactiveOrders = () => {
      orders.forEach((order) => {
        // Search expiry applies only while a driver is still being searched.
        // Accepted, paid, verified and ongoing orders must remain recoverable
        // no matter how long the passenger or driver is away from the app.
        if (order.status !== 'pending') return;
        if (expiringOrderIdsRef.current.has(order.id)) return;
        const createdAt = getTimestampMillis(order.createdAt);
        if (!createdAt || Date.now() - createdAt < searchExpiryMs) return;

        expiringOrderIdsRef.current.add(order.id);
        updateDoc(doc(dbFirestore, 'ojek_orders', order.id), {
          status: 'expired',
          expiredAt: Date.now(),
          expirationReason: 'inactive_timeout'
        }).catch((error) => {
          expiringOrderIdsRef.current.delete(order.id);
          console.error(`Gagal meng-expire pesanan TrengdiGo ${order.id}:`, error);
        });
      });
    };

    expireOwnInactiveOrders();
    const timer = setInterval(expireOwnInactiveOrders, 10000);
    return () => clearInterval(timer);
  }, [isDriverMode, orders, searchExpiryLoaded, searchExpiryMs, userProfile?.uid]);

  // --- COMBINED ORDERS (OJEK + FOOD) ---
  // Gabungin orderan Ojek (Firestore) dan Food (Realtime DB) buat ditampilin di list
  const combinedOrders = useMemo(() => {
    const normalizedOjek = orders.map(o => ({...o, type: 'ojek'}));
    const allOrders = [...normalizedOjek, ...activeFoodOrders];
    const driverLocation = driversLocations[userProfile?.uid];
    const hasFreshDriverLocation = driverLocation &&
      driverLocation.status === 'standby' &&
      searchClock - Number(driverLocation.updatedAt || 0) <= DRIVER_LOCATION_MAX_AGE_MS;
    const visibleOrders = isDriverMode
      ? allOrders.filter((order) => {
          if (order.type === 'food') return true;
          if (order.driverId === userProfile?.uid && order.status !== 'pending') return true;
          if (driverService !== 'ojek' || order.status !== 'pending') return false;
          const createdAt = getTimestampMillis(order.createdAt);
          const expiresAt = createdAt ? createdAt + searchExpiryMs : order.searchExpiresAt;
          if (Number.isFinite(searchExpiryMs) && expiresAt && expiresAt <= searchClock) return false;
          // ATURAN JARAK DINONAKTIFKAN - Semua driver bisa lihat semua pesanan
          // if (!hasFreshDriverLocation || order.vehicleType !== activeVehicle) return false;
          // if (!order.pickupCoords) return true;
          // const pickupDistance = L.latLng(driverLocation.lat, driverLocation.lng)
          //   .distanceTo(L.latLng(order.pickupCoords.lat, order.pickupCoords.lng));
          // return pickupDistance <= getSearchRadius(order, searchClock);
          return true;
        })
      : allOrders;

    return visibleOrders.sort((a, b) => {
        const timeA = a.createdAt?.seconds ? a.createdAt.seconds * 1000 : new Date(a.createdAt).getTime();
        const timeB = b.createdAt?.seconds ? b.createdAt.seconds * 1000 : new Date(b.createdAt).getTime();
        return timeB - timeA;
    });
  }, [orders, activeFoodOrders, isDriverMode, driverService, activeVehicle, driversLocations, userProfile?.uid, searchClock, searchExpiryMs]);

  // --- DRIVER GPS BROADCASTER (Kirim Lokasi ke DB) ---
  useEffect(() => {
    let watchId;
    if (isDriverMode && userProfile?.uid) {
      // Cek status driver (Busy jika ada order aktif)
      const activeOrder = orders.find(o => 
        o.driverId === userProfile.uid && 
        ['accepting', 'accepted', 'paid', 'verified', 'ongoing'].includes(o.status)
      );
      const isBusy = !!activeOrder;

      if ("geolocation" in navigator) {
        // Kirim koordinat tiap kali HP Driver bergerak (Broadcast Location)
        watchId = navigator.geolocation.watchPosition(
          (position) => {
            const { latitude, longitude } = position.coords;
            update(ref(realDb, `drivers_locations/${userProfile.uid}`), {
              lat: latitude,
              lng: longitude,
              status: isBusy ? 'busy' : 'standby', // Kirim status driver
              updatedAt: Date.now(),
              name: userProfile.displayName || 'Driver',
              vehicleType: activeVehicle // Kirim tipe kendaraan aktif
            });
          }, 
          (err) => { 
            if (err.code !== 1 && err.code !== 2 && err.code !== 3) console.debug("GPS Error:", err.message); 
          }, 
          HIGH_ACCURACY_GPS_OPTIONS
        );
      }
    }
    return () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
    };
  }, [isDriverMode, orders, userProfile, activeVehicle]);

  // Helper: Upload ke Cloudinary (Optimasi Upload Gambar)
  const uploadToCloudinary = async (file, folder = 'sobatniaga/drivers') => {
    const secureUrl = await uploadCloudinaryFile(file, folder);
    return secureUrl;
  };

  // Helper: Reverse Geocoding (Koordinat -> Alamat)
  const fetchAddress = async (lat, lng) => {
    try {
      const area = await reverseGeocodeArea(lat, lng, mapProvider === MAP_PROVIDERS.GOOGLE);
      return area?.shortAddress || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    } catch (e) {
      return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    }
  };

  // Helper: Center active map picker to user's live GPS coordinates.
  // Tombol ini eksplisit meminta "lokasi saya", jadi pin merah mengikuti
  // GPS — tetapi hanya fix yang akurasinya membaik: fix pertama sering
  // masih kasar (bisa meleset ke jalan raya), lalu watchPosition
  // menyempurnakannya hingga yang paling akurat dalam ±10 detik.
  // Interaksi titik lain (klik/drag/cari) membatalkan penyempurnaan ini.
  const handleCenterPickerToMyLocation = () => {
    if (!('geolocation' in navigator)) return;
    const token = (pickerGpsTokenRef.current += 1);
    let bestAccuracy = Infinity;

    const applyPosition = (pos) => {
      const nextPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      };
      setUserLocation(nextPos);
      if (pickerGpsTokenRef.current !== token) return;
      const accuracy = Number(pos.coords.accuracy);
      if (Number.isFinite(accuracy) && accuracy >= bestAccuracy) return;
      bestAccuracy = Number.isFinite(accuracy) ? accuracy : bestAccuracy;
      pickerBestGpsAccuracyRef.current = bestAccuracy;
      pickerLabelTokenRef.current += 1;
      setPickerSelectedCoords(nextPos);
      setPickerSelectedLabel(null);
      setPickerCameraCenter(nextPos);
      setPickerZoom(16);
      setPickerFlyTarget({ ...nextPos, zoom: 16, ts: Date.now() });
      refreshAreaRecommendations(nextPos.lat, nextPos.lng, true);
    };

    navigator.geolocation.getCurrentPosition(
      applyPosition,
      (err) => console.debug('GPS Center Error:', err.message),
      HIGH_ACCURACY_GPS_OPTIONS
    );
    const watchId = navigator.geolocation.watchPosition(
      applyPosition,
      (err) => console.debug('GPS Center Watch Error:', err.message),
      HIGH_ACCURACY_GPS_OPTIONS
    );
    setTimeout(() => navigator.geolocation.clearWatch(watchId), 10000);
  };

  // Route distance comes from OSRM; the public endpoint receives the selected coordinates.
  const calculateEstimatedPrice = async (start, end) => {
    const requestId = ++routeEstimateRequestRef.current;
    if (!start || !end) {
      setRouteDistanceKm(null);
      setEstDistance(null);
      setEstDuration(null);
      setPrice('');
      setRouteEstimateError('');
      setIsEstimatingRoute(false);
      return;
    }

    setIsEstimatingRoute(true);
    setRouteEstimateError('');
    setRouteDistanceKm(null);
    setPrice('');
    try {
      const route = await getOsrmRoute(start, end);
      if (requestId !== routeEstimateRequestRef.current) return;
      const fare = getNiagaGoFare(route.distanceKm);
      setRouteDistanceKm(route.distanceKm);
      setEstDistance(route.distanceKm.toFixed(1));
      setEstDuration(route.durationMinutes);
      setPrice(fare == null ? '' : String(fare));
    } catch (error) {
      if (requestId !== routeEstimateRequestRef.current) return;
      console.error('Gagal menghitung rute perjalanan TrengdiGo:', error);
      setRouteEstimateError(error.message || 'Rute tidak dapat dihitung. Coba lagi.');
      setEstDistance(null);
      setEstDuration(null);
      setRouteDistanceKm(null);
    } finally {
      if (requestId === routeEstimateRequestRef.current) setIsEstimatingRoute(false);
    }
  };

  // Handle Konfirmasi Lokasi dari Map Picker. Yang dikonfirmasi adalah
  // titik terpilih (pin merah utama) — bukan center kamera. Fallback
  // terakhir ke GPS user bila belum ada pilihan sama sekali.
  const handleConfirmLocation = async () => {
    const confirmedCoords = normalizeLatLng(pickerSelectedCoords) || normalizeLatLng(userLocation);
    if (!confirmedCoords) return;
    const { lat, lng } = confirmedCoords;
    // Pertahankan nama tempat/patokan yang sudah melekat pada titik ini
    // (dari POI/pencarian/klik/drag). Hanya bila belum ada, ambil label
    // paling spesifik untuk koordinatnya — jangan sampai tertimpa
    // reverse-geocode jalan umum seperti "Jalan Mastrip, Jember".
    const address =
      pickerSelectedLabel ||
      (await resolveSpecificPlaceLabel(lat, lng, {
        preferGoogle: mapProvider === MAP_PROVIDERS.GOOGLE
      }).catch(() => null)) ||
      (await fetchAddress(lat, lng));

    if (mapPickerMode === 'pickup') {
      setPickup(address);
      setPickupCoords({ lat, lng });
      if (destCoords) calculateEstimatedPrice({ lat, lng }, destCoords);
    } else {
      setDestination(address);
      setDestCoords({ lat, lng });
      if (pickupCoords) calculateEstimatedPrice(pickupCoords, { lat, lng });
    }
    setMapPickerMode(null);
  };

  // Handle Gunakan Lokasi Saat Ini (GPS)
  const handleUseCurrentLocation = () => {
    setIsLocating(true);
    
    // Cek HTTPS (Wajib untuk produksi)
    if (window.location.protocol !== 'https:') {
        Swal.fire({
            title: 'Keamanan Browser',
            text: 'Fitur lokasi butuh koneksi aman (HTTPS). Coba refresh atau gunakan browser lain.',
            icon: 'warning',
            confirmButtonText: 'Oke',
            buttonsStyling: false,
            customClass: {
                popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
                title: 'text-lg font-bold text-gray-800',
                htmlContainer: 'text-sm text-gray-600',
                confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
            }
        });
        setIsLocating(false);
        return;
    }

    if (!("geolocation" in navigator)) {
        Swal.fire({
            title: 'Error',
            text: 'Browser tidak mendukung Geolocation.',
            icon: 'error',
            confirmButtonText: 'Oke',
            buttonsStyling: false,
            customClass: {
                popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
                title: 'text-lg font-bold text-gray-800',
                htmlContainer: 'text-sm text-gray-600',
                confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
            }
        });
        setIsLocating(false);
        return;
    }

    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            try {
                const { latitude, longitude } = pos.coords;
                // Sumber GPS eksplisit: perbarui pin merah ke posisi ini juga.
                setUserLocation({ lat: latitude, lng: longitude, accuracy: pos.coords.accuracy });
                markPickerPointExplicit({ lat: latitude, lng: longitude });
                setPickerCameraCenter({ lat: latitude, lng: longitude });
                const address =
                  (await resolveSpecificPlaceLabel(latitude, longitude, {
                    preferGoogle: mapProvider === MAP_PROVIDERS.GOOGLE
                  }).catch(() => null)) ||
                  (await fetchAddress(latitude, longitude));
                setPickerSelectedLabel(address);
                
                if (mapPickerMode === 'pickup') {
                    setPickup(address);
                    setPickupCoords({ lat: latitude, lng: longitude });
                    if (destCoords) calculateEstimatedPrice({ lat: latitude, lng: longitude }, destCoords);
                } else {
                    setDestination(address);
                    setDestCoords({ lat: latitude, lng: longitude });
                    if (pickupCoords) calculateEstimatedPrice(pickupCoords, { lat: latitude, lng: longitude });
                }
                setMapPickerMode(null);
            } catch (error) {
                console.error("Error processing location:", error);
                Swal.fire({
                    title: 'Gagal',
                    text: 'Terjadi kesalahan saat memproses lokasi.',
                    icon: 'error',
                    confirmButtonText: 'Oke',
                    buttonsStyling: false,
                    customClass: {
                        popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
                        title: 'text-lg font-bold text-gray-800',
                        htmlContainer: 'text-sm text-gray-600',
                        confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
                    }
                });
            } finally {
                setIsLocating(false);
            }
        },
        (err) => {
            setIsLocating(false);
            console.error(err);
            let msg = 'Gagal mengambil lokasi.';
            if (err.code === 1) msg = 'Izin lokasi ditolak. Aktifkan di pengaturan browser.';
            else if (err.code === 2) msg = 'Sinyal GPS tidak tersedia.';
            else if (err.code === 3) msg = 'Waktu permintaan habis (Timeout).';
            
            Swal.fire({
                title: 'Gagal Ambil Lokasi',
                text: msg,
                icon: 'warning',
                confirmButtonText: 'Oke',
                buttonsStyling: false,
                customClass: {
                    popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
                    title: 'text-lg font-bold text-gray-800',
                    htmlContainer: 'text-sm text-gray-600',
                    confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
                }
            });
        },
        HIGH_ACCURACY_GPS_OPTIONS
    );
  };

  // Recalculate price when vehicle type changes
  useEffect(() => {
    if (pickupCoords && destCoords) {
      calculateEstimatedPrice(pickupCoords, destCoords);
    }
  }, [vehicleType]);

  // --- ACTIONS ---
  
  // 0. Handle Toggle Driver Mode (Dengan Pilihan Armada)
  const handleToggleDriverMode = async () => {
    if (isDriverMode) {
      setIsDriverMode(false);
      if (userProfile?.uid) {
        try {
          localStorage.setItem(`niagaGoDriverMode:${userProfile.uid}`, 'false');
        } catch (error) {
          console.warn('Preferensi mode pelanggan tidak dapat disimpan:', error);
        }
      }
      // Set offline di DB
      if (userProfile?.uid) {
        update(ref(realDb, `drivers_locations/${userProfile.uid}`), { status: 'offline' });
      }
      return;
    }

    // Data kendaraan normalnya tersimpan di profil RTDB. Untuk profil lama yang kosong,
    // pulihkan dari pendaftaran driver yang sudah disetujui di Firestore.
    let vehicles = userProfile?.vehicles || {};
    let legacyPlateNumber = userProfile?.plateNumber || '';
    let hasMotor = Boolean(vehicles.motor?.active);
    let hasMobil = Boolean(vehicles.mobil?.active);

    if (!hasMotor && !hasMobil && !legacyPlateNumber && userProfile?.uid) {
      try {
        const registrationsQuery = query(
          collection(dbFirestore, 'driver_registrations'),
          where('userId', '==', userProfile.uid)
        );
        const registrationsSnapshot = await getDocs(registrationsQuery);
        const approvedRegistration = registrationsSnapshot.docs
          .map((registrationDoc) => registrationDoc.data())
          .filter((registration) => registration.status === 'approved')
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
          .find((registration) =>
            registration.vehicles?.motor?.active ||
            registration.vehicles?.mobil?.active ||
            registration.plateNumber
          );

        if (approvedRegistration) {
          vehicles = approvedRegistration.vehicles || {};
          legacyPlateNumber = approvedRegistration.plateNumber || '';
          hasMotor = Boolean(vehicles.motor?.active);
          hasMobil = Boolean(vehicles.mobil?.active);
        }
      } catch (error) {
        console.error('Gagal memulihkan data kendaraan driver:', error);
      }
    }

    const inputOptions = {};
    if (hasMotor) inputOptions.motor = `Motor (${vehicles.motor.plate || legacyPlateNumber || 'Terdaftar'})`;
    if (hasMobil) inputOptions.mobil = `Mobil (${vehicles.mobil.plate || legacyPlateNumber || 'Terdaftar'})`;

    // Kompatibilitas untuk pendaftaran versi lama yang hanya menyimpan plat nomor.
    if (!hasMotor && !hasMobil) {
      if (legacyPlateNumber) {
        inputOptions.motor = `Kendaraan (${legacyPlateNumber})`;
      } else {
        Swal.fire('Data Kendaraan Tidak Ditemukan', 'Data kendaraan pada pendaftaran driver belum tersedia. Silakan lengkapi pendaftaran atau hubungi admin.', 'error');
        return;
      }
    }

    let preferredVehicle = activeVehicle;
    try {
      const savedVehicle = userProfile?.uid && localStorage.getItem(`niagaGoVehicle:${userProfile.uid}`);
      if (savedVehicle === 'motor' || savedVehicle === 'mobil') preferredVehicle = savedVehicle;
    } catch {}
    const defaultVehicle = inputOptions[preferredVehicle]
      ? preferredVehicle
      : (hasMotor ? 'motor' : (hasMobil ? 'mobil' : 'motor'));

    const { value } = await Swal.fire({
      title: 'Hari ini narik pakai apa?',
      text: 'Pilih kendaraan yang kamu gunakan hari ini.',
      input: 'radio',
      inputOptions: inputOptions,
      inputValue: defaultVehicle,
      confirmButtonText: 'Lanjut On-Bid',
      showCancelButton: true,
      cancelButtonText: 'Batal',
      confirmButtonColor: '#0ea5e9',
      buttonsStyling: false,
      customClass: {
        actions: 'flex w-full flex-row justify-center gap-3',
        confirmButton: '!visible !opacity-100 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-sky-700',
        cancelButton: '!visible !opacity-100 rounded-xl bg-slate-100 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200'
      }
    });

    if (value) {
      setActiveVehicle(value);
      setIsDriverMode(true);
      if (userProfile?.uid) {
        try {
          localStorage.setItem(`niagaGoDriverMode:${userProfile.uid}`, 'true');
          localStorage.setItem(`niagaGoVehicle:${userProfile.uid}`, value);
        } catch (error) {
          console.warn('Preferensi driver tidak dapat disimpan:', error);
        }
      }
    }
  };

  // 1. User Membuat Order
  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (createOrderInProgressRef.current) return;
    const requiresManualQuote = Number.isFinite(routeDistanceKm) && routeDistanceKm > 30;
    const routeFare = Number.isFinite(routeDistanceKm) ? getNiagaGoFare(routeDistanceKm) : null;
    if (!pickup.trim() || !destination.trim() || !pickupCoords || !destCoords ||
        isEstimatingRoute || !Number.isFinite(routeDistanceKm) ||
        (!requiresManualQuote && (!routeFare || Number(price) !== routeFare))) {
      Swal.fire('Data Rute Belum Siap', 'Pilih koordinat penjemputan dan tujuan, lalu tunggu estimasi rute jalan selesai.', 'warning');
      return;
    }

    createOrderInProgressRef.current = true;
    setIsLoading(true);
    try {
      const activeStatuses = ['pending', 'accepting', 'accepted', 'paid', 'verified', 'ongoing'];
      const hasActiveOrder = orders.some((order) =>
        activeStatuses.includes(order.status) &&
        (order.status !== 'pending' || !Number.isFinite(searchExpiryMs) ||
          (getTimestampMillis(order.createdAt) ? getTimestampMillis(order.createdAt) + searchExpiryMs > Date.now() : !order.searchExpiresAt || order.searchExpiresAt > Date.now()))
      );
      if (hasActiveOrder) {
        await Swal.fire('Pesanan Masih Aktif', 'Selesaikan atau batalkan pesanan yang sedang berjalan sebelum membuat pesanan baru.', 'info');
        return;
      }

      if (!userProfile?.phoneNumber) {
        const result = await Swal.fire({
          title: 'Nomor HP Kosong',
          text: 'Isi nomor HP di Profil agar driver dapat menghubungi kamu setelah dipilih.',
          icon: 'warning',
          showCancelButton: true,
          confirmButtonText: 'Isi Profil Sekarang',
          cancelButtonText: 'Nanti'
        });
        if (result.isConfirmed && onOpenProfile) onOpenProfile();
        return;
      }

      if (pickupCoords && userLocation) {
        const distanceFromUser = L.latLng(userLocation.lat, userLocation.lng).distanceTo(L.latLng(pickupCoords.lat, pickupCoords.lng));
        if (distanceFromUser > 10000) {
          const confirm = await Swal.fire({
            title: 'Pesan untuk Orang Lain?',
            text: 'Lokasi jemput lebih dari 10 km dari posisimu. Pastikan titik jemput sudah benar.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Ya, Lanjut',
            cancelButtonText: 'Cek Lagi',
            confirmButtonColor: '#0ea5e9'
          });
          if (!confirm.isConfirmed) return;
        }
      }

      const numericPrice = requiresManualQuote ? null : routeFare;
      const { value: selectedPaymentMethod } = await Swal.fire({
        title: 'Metode Pembayaran',
        html: requiresManualQuote
          ? `<div class="text-left"><p class="text-sm text-gray-600 mb-3">Rute ${routeDistanceKm.toFixed(1)} km melebihi 30 km. Tarif tidak dihitung otomatis; driver akan mengajukan tarif untuk kamu setujui sebelum pesanan diterima.</p></div>`
          : `<div class="text-left"><p class="text-sm text-gray-600 mb-3">Tarif rute ${routeDistanceKm.toFixed(1)} km: <b class="text-gray-800">Rp ${numericPrice.toLocaleString('id-ID')}</b>. Driver mengonfirmasi tarif yang sama saat mengirim penawaran.</p></div>`,
        input: 'radio',
        inputOptions: {
          saldo: `Saldo Trengdi (Sisa: ${formatRupiah(userProfile?.balance || 0)})`,
          cash: 'Tunai / Cash (Bayar ke Driver)'
        },
        inputValue: 'saldo',
        confirmButtonText: 'Lanjut Cari Driver',
        confirmButtonColor: '#0ea5e9',
        showCancelButton: true,
        cancelButtonText: 'Batal'
      });
      if (!selectedPaymentMethod) return;

      if (selectedPaymentMethod === 'saldo' && numericPrice !== null) {
        const userBalance = parseInt(userProfile?.balance || 0);
        if (userBalance < numericPrice) {
          Swal.fire({
            title: 'Saldo Tidak Cukup',
            text: `Saldo Anda (${formatRupiah(userBalance)}) tidak mencukupi untuk tarif perjalanan ${formatRupiah(numericPrice)}. Silakan isi saldo atau pilih metode tunai.`,
            icon: 'error',
            confirmButtonText: 'Mengerti'
          });
          return;
        }
      }

      if (!dbFirestore) {
        throw new Error('Database belum terhubung.');
      }

      await addDoc(collection(dbFirestore, 'ojek_orders'), {
        userId: userProfile.uid,
        userName: userProfile.displayName || userProfile.username || 'Mahasiswa',
        userPhotoURL: userProfile.photoURL || null,
        pickup: pickup.trim(),
        destination: destination.trim(),
        pickupCoords: pickupCoords || null,
        destCoords: destCoords || null,
        vehicleType,
        distance: Number(routeDistanceKm.toFixed(1)),
        routeDistanceKm,
        duration: estDuration,
        price: numericPrice,
        fareAmount: numericPrice,
        notes: notes.trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
        searchExpiresAt: Number.isFinite(searchExpiryMs) ? Date.now() + searchExpiryMs : null,
        offers: [],
        driverId: null,
        paymentMethod: selectedPaymentMethod
      });
      
      Swal.fire({
        title: 'Mencari Driver',
        text: 'Pesananmu dibuat. Driver dapat mengirim penawaran selama pencarian aktif.',
        icon: 'success',
        confirmButtonText: 'Oke',
        buttonsStyling: false,
        customClass: {
          popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
          title: 'text-lg font-bold text-gray-800',
          htmlContainer: 'text-sm text-gray-600',
          confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
        }
      });
      setPickup('');
      setDestination('');
      setPrice('');
      setNotes('');
      setPickupCoords(null);
      setDestCoords(null);
      routeEstimateRequestRef.current += 1;
      setRouteDistanceKm(null);
      setEstDistance(null);
      setEstDuration(null);
      setRouteEstimateError('');
    } catch (error) {
      console.error(error);
      Swal.fire('Error', error.message || 'Gagal membuat pesanan.', 'error');
    } finally {
      createOrderInProgressRef.current = false;
      setIsLoading(false);
    }
  };

  // 2. Driver Mengirim Penawaran (Offer)
  const handleTakeOrder = async (order) => {
    if (takingOrderId) return;
    setTakingOrderId(order.id);
    try {
      const location = driversLocations[userProfile?.uid];
      const now = Date.now();
      const locationAge = now - Number(location?.updatedAt || 0);
      if (!location || location.status !== 'standby' || locationAge > DRIVER_LOCATION_MAX_AGE_MS) {
        throw new Error('Lokasi GPS driver belum aktif atau sudah kedaluwarsa. Aktifkan lokasi lalu coba lagi.');
      }

      // Hitung jarak untuk ditampilkan di offer (tidak digunakan untuk validasi)
      const pickupDistance = order.pickupCoords
        ? L.latLng(location.lat, location.lng).distanceTo(L.latLng(order.pickupCoords.lat, order.pickupCoords.lng))
        : null;
      
      // ATURAN JARAK DINONAKTIFKAN - Driver bisa kirim penawaran ke semua pesanan tanpa batas jarak
      // (Tidak ada validasi pickupDistance > getSearchRadius)

      const routeDistanceKm = Number(order.routeDistanceKm ?? order.distance);
      const requiresManualQuote = !Number.isFinite(routeDistanceKm) || routeDistanceKm > 30;
      let priceValue = getNiagaGoFare(routeDistanceKm);
      if (requiresManualQuote) {
        const { value: offeredPrice } = await Swal.fire({
          title: 'Konfirmasi Tarif Manual',
          text: `Rute ${Number.isFinite(routeDistanceKm) ? `${routeDistanceKm.toFixed(1)} km` : ''} tidak memiliki tarif otomatis. Ajukan tarif yang perlu disetujui penumpang.`,
          input: 'number',
          inputAttributes: { min: '1', step: '1000', inputmode: 'numeric' },
          inputValidator: (value) => {
            if (!Number.isInteger(Number(value)) || Number(value) <= 0) return 'Masukkan tarif yang valid.';
            return undefined;
          },
          showCancelButton: true,
          confirmButtonText: 'Ajukan Tarif',
          cancelButtonText: 'Batal'
        });
        if (!offeredPrice) return;
        priceValue = Number(offeredPrice);
      } else if (!priceValue || Number(order.price) !== priceValue) {
        throw new Error('Tarif pesanan tidak cocok dengan jarak rute. Muat ulang pesanan.');
      }

      const [driverReviewsSnapshot, driverEarningsSnapshot] = await Promise.all([
        get(ref(realDb, `driver_reviews/${userProfile.uid}`)),
        get(ref(realDb, `driver_earnings/${userProfile.uid}`))
      ]);
      const driverStats = summarizeReviews(driverReviewsSnapshot.exists() ? driverReviewsSnapshot.val() : {});
      const completedTrips = Object.keys(driverEarningsSnapshot.exists() ? driverEarningsSnapshot.val() : {}).length;
      const offerId = `${userProfile.uid}_${now}`;
      const vehicle = latestReg?.status === 'approved'
        ? latestReg.vehicles?.[activeVehicle]
        : null;
      const offerData = {
        offerId,
        driverId: userProfile.uid,
        driverName: userProfile.displayName || 'Driver TrengdiGo',
        driverPhoto: userProfile.photoURL || null,
        vehicleType: activeVehicle,
        vehiclePlate: vehicle?.plate || '',
        rating: driverStats.average,
        ratingCount: driverStats.count,
        completedTrips,
        pickupDistance: pickupDistance == null ? null : Number((pickupDistance / 1000).toFixed(1)),
        price: priceValue,
        status: 'pending',
        createdAt: now,
        expiresAt: now + OFFER_DURATION_MS
      };

      const orderRef = doc(dbFirestore, 'ojek_orders', order.id);
      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) throw new Error('Pesanan sudah tidak tersedia.');
        const currentOrder = orderSnapshot.data();
        if (currentOrder.status !== 'pending') throw new Error('Pesanan sudah tidak mencari driver.');
        if (currentOrder.searchExpiresAt && currentOrder.searchExpiresAt <= Date.now()) {
          throw new Error('Waktu pencarian pesanan sudah habis.');
        }
        const currentDistanceKm = Number(currentOrder.routeDistanceKm ?? currentOrder.distance);
        const expectedFare = getNiagaGoFare(currentDistanceKm);
        const currentNeedsManualQuote = !Number.isFinite(currentDistanceKm) || currentDistanceKm > 30;
        if (!currentNeedsManualQuote && (expectedFare !== priceValue || currentOrder.price !== expectedFare)) {
          throw new Error('Tarif tetap pesanan berubah. Muat ulang sebelum mengirim penawaran.');
        }
        if (currentNeedsManualQuote !== requiresManualQuote) {
          throw new Error('Jenis tarif pesanan berubah. Muat ulang sebelum mengirim penawaran.');
        }
        const existingOffer = getActiveOffers(currentOrder).some((offer) => offer.driverId === userProfile.uid);
        if (existingOffer) throw new Error('Kamu sudah mengirim penawaran untuk pesanan ini.');
        if ((currentOrder.rejectedOfferIds || []).includes(offerId)) {
          throw new Error('Penawaran ini sudah ditutup.');
        }
        transaction.update(orderRef, { offers: arrayUnion(offerData) });
      });

      await Swal.fire('Terkirim!', 'Penawaran berlaku selama 60 detik dan menunggu persetujuan penumpang.', 'success');
    } catch (error) {
      console.error('Gagal mengirim penawaran TrengdiGo:', error);
      Swal.fire('Gagal', error.message || 'Terjadi kesalahan saat mengirim penawaran.', 'error');
    } finally {
      setTakingOrderId(null);
    }
  };

  // 2. Driver Mengambil Orderan Trengdi Food
  const handleTakeFoodDelivery = async (delivery) => {
    // Prevent double-click
    if (takingOrderId) return;

    // --- FIX: Validasi Nama Driver ---
    const driverName = userProfile?.displayName || auth.currentUser?.displayName;
    if (!driverName) {
        Swal.fire('Profil Belum Lengkap', 'Nama driver tidak ditemukan. Silakan lengkapi profil Anda terlebih dahulu.', 'error');
        return;
    }

    setTakingOrderId(delivery.id);

    const result = await Swal.fire({
      title: 'Ambil Orderan Makanan?',
      html: `Ambil pengantaran dari <b>${delivery.storeName}</b> ke <b>${delivery.buyerName}</b>?<br/>Ongkir: <b>Rp ${delivery.deliveryFee.toLocaleString()}</b>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Ambil!',
      cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      const deliveryPoolRef = ref(realDb, `food_delivery_pool/${delivery.id}`);
      
      // Gunakan Transaction untuk mencegah race condition
      runTransaction(deliveryPoolRef, (currentData) => {
        if (currentData === null) {
          return; // Abort transaction, order sudah diambil
        }
        return null; // Ambil order dengan set data jadi null
      }).then(async (transactionResult) => {
        if (!transactionResult.committed) {
          Swal.fire('Gagal', 'Orderan ini sudah diambil driver lain!', 'warning');
        } else {
          // Jika transaksi berhasil, ambil seluruh pesanan di batch yang sama.
          try {
            const batchOrderIds = [...new Set(delivery.orderIds?.length ? delivery.orderIds : [delivery.orderId])];
            const orderUpdates = {};
            batchOrderIds.forEach((orderId) => {
              orderUpdates[`orders/${orderId}/driverId`] = userProfile.uid;
              orderUpdates[`orders/${orderId}/driverName`] = driverName;
              orderUpdates[`orders/${orderId}/driverPlate`] = userProfile.plateNumber || 'N/A';
              orderUpdates[`orders/${orderId}/status`] = 'ready_for_pickup';
              orderUpdates[`orders/${orderId}/storeName`] = delivery.storeName;
              orderUpdates[`orders/${orderId}/storeLocation`] = delivery.storeLocation;
              orderUpdates[`orders/${orderId}/pickupLocation`] = delivery.pickupLocation || { detail: delivery.storeLocation };
              orderUpdates[`orders/${orderId}/batchId`] = delivery.batchId || delivery.id;
              orderUpdates[`orders/${orderId}/batchOrderIds`] = batchOrderIds;
            });
            await update(ref(realDb), orderUpdates);

            // Kirim notifikasi ke Seller & Pembeli
            const orderSnap = await get(ref(realDb, `orders/${delivery.orderId}`));
            if (orderSnap.exists()) {
              const orderData = orderSnap.val();
              const itemsArray = orderData.items ? (Array.isArray(orderData.items) ? orderData.items : Object.values(orderData.items)) : [];

              if (itemsArray.length > 0 && itemsArray[0].sellerId) {
                await push(ref(realDb, 'notifications'), {
                  recipientId: itemsArray[0].sellerId,
                  title: 'Driver Ditemukan!',
                  message: `Driver ${userProfile.displayName} sedang menuju ke tokomu untuk mengambil pesanan #${delivery.orderId.slice(-6)}.`,
                  type: 'info',
                  targetView: 'dashboard-seller',
                  createdAt: serverTimestamp(),
                  status: 'unread'
                });
              }

              await push(ref(realDb, 'notifications'), {
                recipientId: orderData.buyerId,
                title: 'Driver OTW ke Resto!',
                message: `Driver ${userProfile.displayName} (${userProfile.plateNumber}) sedang dalam perjalanan mengambil pesananmu.`,
                type: 'info',
                targetView: 'history',
                targetTab: 'ready_for_pickup',
                orderId: delivery.orderId,
                createdAt: serverTimestamp(),
                status: 'unread'
              });
            }

            Swal.fire('Berhasil!', 'Segera menuju ke resto untuk mengambil pesanan.', 'success').then(() => {
              setDriverService('ojek'); // Pindah ke tab pesanan aktif
            });
          } catch (updateError) {
            console.error("Error updating order after transaction:", updateError);
            try { await setDbValue(ref(realDb, `food_delivery_pool/${delivery.id}`), { ...delivery, status: 'available' }); } catch (restoreError) { console.warn('Gagal mengembalikan batch ke antrean:', restoreError); }
            Swal.fire('Error', `Gagal memproses order: ${updateError.message}`, 'error');
          }
        }
      }).catch((error) => {
        console.error("Food delivery transaction failed: ", error);
        Swal.fire('Error', `Gagal mengambil orderan: ${error.message}`, 'error');
      }).finally(() => {
        setTakingOrderId(null); // Reset loading state
      });
    } else {
      setTakingOrderId(null); // Reset jika user batal
    }
  };

  // 2.1 Driver Update Status Pengantaran Makanan
  const handleUpdateFoodDeliveryStatus = async (orderId, newStatus) => {
    if (newStatus === 'completed') {
        const result = await Swal.fire({
            title: 'Pesanan Sampai?',
            text: "Konfirmasi pesanan sudah diterima pembeli? Ongkos kirim akan dimasukkan ke saldo driver.",
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Ya, Selesai',
            confirmButtonColor: '#10b981'
        });

        if (result.isConfirmed) {
            try {
                const orderRef = ref(realDb, `orders/${orderId}`);
                const orderSnap = await get(orderRef);
                if (!orderSnap.exists()) throw new Error('Pesanan tidak ditemukan.');
                const currentOrder = orderSnap.val();
                if (currentOrder.driverId !== userProfile.uid) throw new Error('Hanya driver pesanan ini yang dapat menyelesaikan pengantaran.');
                const alreadyPaid = currentOrder.status === 'completed' && currentOrder.driverPayoutStatus === 'paid';
                if (!alreadyPaid && !['delivering', 'completing'].includes(currentOrder.status)) {
                    throw new Error('Pesanan tidak lagi dalam status pengantaran.');
                }
                const deliveryFee = Math.max(0, Number.parseInt(currentOrder.driverPayoutAmount ?? currentOrder.deliveryFee ?? 0, 10) || 0);
                const timestamp = new Date().toISOString();
                if (!alreadyPaid) {
                    const payoutRef = ref(realDb, `users/${userProfile.uid}/foodDeliveryPayouts/${orderId}`);
                    const payoutSnap = await get(payoutRef);
                    if (!payoutSnap.exists() && deliveryFee > 0) {
                        await runTransaction(ref(realDb, `users/${userProfile.uid}/balance`), (bal) => (Number.parseInt(bal || 0, 10) || 0) + deliveryFee);
                        await setDbValue(payoutRef, { amount: deliveryFee, paidAt: timestamp });
                    }
                    await update(orderRef, {
                        status: 'completed',
                        completedAt: currentOrder.completedAt || timestamp,
                        driverPayoutStatus: 'paid',
                        driverPayoutAmount: deliveryFee,
                        settlementStatus: currentOrder.settlementStatus || 'pending',
                    });
                }
                let notificationWarning = false;
                if (!alreadyPaid && currentOrder.buyerId) {
                    try {
                        await push(ref(realDb, 'notifications'), {
                            recipientId: currentOrder.buyerId,
                            title: 'Pesanan Selesai',
                            message: 'Pesanan Trengdi Food kamu sudah diantar.',
                            type: 'success',
                            targetView: 'history',
                            orderId,
                            createdAt: timestamp,
                            status: 'unread',
                        });
                    } catch (notifError) {
                        console.warn('Gagal kirim notif selesai:', notifError);
                        notificationWarning = true;
                    }
                }
                const completedFoodOrder = activeFoodOrders.find((item) => item.id === orderId);
                await Swal.fire(
                    notificationWarning ? 'Pesanan Selesai' : 'Selesai!',
                    notificationWarning
                        ? `Ongkir Rp ${deliveryFee.toLocaleString('id-ID')} sudah masuk ke saldo, tetapi notifikasi pembeli gagal dikirim.`
                        : `Pesanan selesai. Ongkir Rp ${deliveryFee.toLocaleString('id-ID')} masuk ke saldo driver.`,
                    notificationWarning ? 'warning' : 'success'
                );
                if (completedFoodOrder) {
                    await promptDriverToRatePassenger({ ...completedFoodOrder, type: 'food' });
                }
            } catch (error) {
                console.error("Error finishing order:", error);
                Swal.fire('Gagal Menyelesaikan', error.message || 'Periksa koneksi dan izin Firebase, lalu coba lagi.', 'error');
            }
        }
    } else {
        // Status: Delivering (Mulai Antar)
        try {
            const selectedOrder = activeFoodOrders.find((item) => item.id === orderId);
            const batchOrders = selectedOrder?.batchId
              ? activeFoodOrders.filter((item) => item.batchId === selectedOrder.batchId)
              : [selectedOrder].filter(Boolean);
            const updates = {};
            batchOrders.forEach((item) => { updates[`orders/${item.id}/status`] = newStatus; });
            if (Object.keys(updates).length) await update(ref(realDb), updates);
            
            // Notifikasi Pembeli: Driver OTW
            if (newStatus === 'delivering') {
                 await Promise.all(batchOrders.map(async (item) => {
                     await push(ref(realDb, 'notifications'), {
                        userId: item.buyerId,
                        title: 'Driver Menuju Lokasi!',
                        message: `Driver sedang mengantarkan pesanan Food dari batch ${selectedOrder?.deliverySlot?.split('_')[1] || ''}. Siap-siap ya!`,
                        type: 'info',
                        targetView: 'history',
                        targetTab: 'delivering',
                        orderId: item.id,
                        createdAt: new Date().toISOString(),
                        isRead: false
                    });
                 }));
            }
            Swal.fire('Status Updated', 'Status berubah jadi Diantar.', 'success');
        } catch (error) {
            console.error("Update status failed:", error);
            Swal.fire('Error', 'Gagal update status.', 'error');
        }
    }
  };

  // 2.5 User Menerima Tawaran Driver
  const handleAcceptOffer = async (order, offer) => {
    const agreedPrice = Number(offer.price);
    if (!Number.isInteger(agreedPrice) || agreedPrice <= 0) {
      Swal.fire('Penawaran Tidak Valid', 'Harga penawaran driver tidak valid.', 'error');
      return;
    }

    let paymentMethod = order.paymentMethod;
    let claimed = false;
    let balancePaymentRecorded = false;
    let selectedDriverPhone = '';
    const selectedOfferId = offer.offerId || `${offer.driverId}_${getTimestampMillis(offer.createdAt)}`;
    const orderRef = doc(dbFirestore, 'ojek_orders', order.id);

    try {
      if (!paymentMethod) {
        const currentBalance = Number(userProfile?.balance || 0);
        const inputOptions = {};
        if (currentBalance >= agreedPrice) inputOptions.saldo = `Saldo (${formatRupiah(currentBalance)})`;
        inputOptions.manual = 'Transfer Manual';
        const { value: selected } = await Swal.fire({
          title: 'Pilih Pembayaran',
          input: 'radio',
          inputOptions,
          inputValue: currentBalance >= agreedPrice ? 'saldo' : 'manual',
          confirmButtonText: 'Lanjut',
          showCancelButton: true
        });
        if (!selected) return;
        paymentMethod = selected;
      }

      if (paymentMethod === 'cash') {
        const confirm = await Swal.fire({
          title: 'Konfirmasi Harga',
          text: `Setujui harga Rp ${agreedPrice.toLocaleString('id-ID')} dan pilih driver ${offer.driverName}?`,
          icon: 'question',
          showCancelButton: true,
          confirmButtonText: 'Setujui Penawaran',
          cancelButtonText: 'Batal'
        });
        if (!confirm.isConfirmed) return;
      }

      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) throw new Error('Pesanan tidak ditemukan.');
        const currentOrder = orderSnapshot.data();
        if (currentOrder.userId !== userProfile.uid) throw new Error('Kamu tidak memiliki akses ke pesanan ini.');

        const selectedOffer = (Array.isArray(currentOrder.offers) ? currentOrder.offers : []).find((item) =>
          item.offerId
            ? item.offerId === selectedOfferId
            : item.driverId === offer.driverId && Number(item.price) === agreedPrice
        );
        const isRetry = currentOrder.status === 'accepting' &&
          currentOrder.selectedOfferId === selectedOfferId &&
          currentOrder.driverId === offer.driverId;
        if (!selectedOffer || (!isRetry && getOfferExpiry(selectedOffer, currentOrder) <= Date.now())) {
          throw new Error('Penawaran driver sudah kedaluwarsa. Minta penawaran baru.');
        }
        if (currentOrder.status !== 'pending' && !isRetry) {
          throw new Error('Pesanan sudah dipilih atau tidak tersedia.');
        }
        if (Number(selectedOffer.price) !== agreedPrice) {
          throw new Error('Tarif penawaran berubah. Pilih kembali penawaran terbaru.');
        }
        const routeDistanceKm = Number(currentOrder.routeDistanceKm ?? currentOrder.distance);
        const requiresManualQuote = !Number.isFinite(routeDistanceKm) || routeDistanceKm > 30;
        const fixedFare = getNiagaGoFare(routeDistanceKm);
        if (!requiresManualQuote && agreedPrice !== fixedFare) {
          throw new Error('Tarif tidak sesuai dengan jarak rute pesanan.');
        }

        transaction.update(orderRef, {
          status: 'accepting',
          selectedOfferId,
          driverId: offer.driverId,
          driverName: offer.driverName,
          driverPhoto: offer.driverPhoto || null,
          driverRating: Number(offer.rating) || null,
          driverRatingCount: Number(offer.ratingCount) || 0,
          driverCompletedTrips: Number(offer.completedTrips) || 0,
          price: agreedPrice,
          agreedPrice,
          fareAmount: agreedPrice,
          acceptingAt: Date.now(),
          paymentMethod
        });
      });
      claimed = true;

      try {
        const driverSnapshot = await get(ref(realDb, `users/${offer.driverId}`));
        selectedDriverPhone = driverSnapshot.val()?.phoneNumber || '';
      } catch (contactError) {
        console.error('Nomor kontak driver tidak dapat dimuat setelah dipilih:', contactError);
      }

      if (paymentMethod === 'saldo') {
        const paymentResult = await runTransaction(ref(realDb, `users/${userProfile.uid}`), (currentUser) => {
          if (!currentUser) return;
          const payments = currentUser.niagaGoPayments || {};
          const existingPayment = payments[order.id];
          if (existingPayment) {
            if (existingPayment.offerId !== selectedOfferId || Number(existingPayment.amount) !== agreedPrice) return;
            return {
              ...currentUser,
              niagaGoPayments: {
                ...payments,
                [order.id]: { ...existingPayment, lastConfirmedAt: Date.now() }
              }
            };
          }

          const balance = Number(currentUser.balance || 0);
          if (!Number.isFinite(balance) || balance < agreedPrice) return;
          return {
            ...currentUser,
            balance: balance - agreedPrice,
            niagaGoPayments: {
              ...payments,
              [order.id]: {
                offerId: selectedOfferId,
                amount: agreedPrice,
                paymentMethod: 'saldo',
                paidAt: Date.now()
              }
            }
          };
        });
        if (!paymentResult.committed) throw new Error('Saldo tidak cukup untuk harga penawaran. Pesanan dikembalikan ke pencarian.');
        balancePaymentRecorded = true;
      }

      const shouldStartMatching = paymentMethod === 'saldo' || paymentMethod === 'cash';
      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) throw new Error('Pesanan tidak ditemukan saat menyelesaikan persetujuan.');
        const currentOrder = orderSnapshot.data();
        if (currentOrder.status !== 'accepting' || currentOrder.selectedOfferId !== selectedOfferId) {
          throw new Error('Persetujuan berubah sebelum dapat diselesaikan.');
        }
        transaction.update(orderRef, {
          status: shouldStartMatching ? 'verified' : 'accepted',
          isPaid: paymentMethod === 'saldo',
          paymentStatus: paymentMethod === 'saldo' || paymentMethod === 'cash' ? 'paid' : 'pending',
          acceptedAt: Date.now(),
          driverPhone: selectedDriverPhone,
          userPhone: userProfile.phoneNumber || ''
        });
      });

      let notificationsDelivered = true;
      try {
        const notifications = [push(ref(realDb, 'notifications'), {
          userId: offer.driverId,
          title: 'Penawaran Diterima',
          message: `Penumpang menyetujui harga Rp ${agreedPrice.toLocaleString('id-ID')}.`,
          type: 'success',
          createdAt: new Date().toISOString()
        })];
        if (paymentMethod === 'saldo') {
          notifications.push(push(ref(realDb, 'notifications'), {
            userId: userProfile.uid,
            title: 'Pembayaran Berhasil',
            message: `Saldo terpotong ${formatRupiah(agreedPrice)} untuk pembayaran TrengdiGo.`,
            type: 'success',
            createdAt: new Date().toISOString()
          }));
        }
        await Promise.all(notifications);
      } catch (notificationError) {
        notificationsDelivered = false;
        console.error('Persetujuan tersimpan, tetapi notifikasi tidak terkirim:', notificationError);
      }

      await Swal.fire({
        title: shouldStartMatching ? 'Driver Dipilih!' : 'Penawaran Disetujui!',
        text: `${shouldStartMatching ? `${offer.driverName} menerima harga Rp ${agreedPrice.toLocaleString('id-ID')} dan dapat menuju lokasi.` : 'Silakan selesaikan pembayaran untuk melanjutkan.'}${notificationsDelivered ? '' : ' Pemberitahuan mungkin terlambat.'}`,
        icon: notificationsDelivered ? 'success' : 'warning',
        confirmButtonText: 'Oke'
      });
    } catch (error) {
      console.error('Gagal menerima penawaran TrengdiGo:', error);
      if (claimed && !balancePaymentRecorded) {
        try {
          await runFirestoreTransaction(dbFirestore, async (transaction) => {
            const orderSnapshot = await transaction.get(orderRef);
            if (!orderSnapshot.exists()) return;
            const currentOrder = orderSnapshot.data();
            if (currentOrder.status === 'accepting' && currentOrder.selectedOfferId === selectedOfferId) {
              const routeDistanceKm = Number(currentOrder.routeDistanceKm ?? currentOrder.distance);
              const requiresManualQuote = !Number.isFinite(routeDistanceKm) || routeDistanceKm > 30;
              const fixedFare = getNiagaGoFare(routeDistanceKm);
              transaction.update(orderRef, {
                status: 'pending',
                selectedOfferId: null,
                driverId: null,
                driverName: null,
                driverPhoto: null,
                driverPhone: null,
                price: requiresManualQuote ? null : fixedFare,
                fareAmount: requiresManualQuote ? null : fixedFare,
                agreedPrice: null,
                paymentStatus: 'pending'
              });
            }
          });
        } catch (releaseError) {
          console.error('Gagal melepas kunci persetujuan pesanan:', releaseError);
        }
      }
      Swal.fire('Gagal', error.message || 'Gagal memilih driver.', 'error');
    }
  };

  const handleRejectOffer = async (order, offer) => {
    const offerId = offer.offerId || `${offer.driverId}_${getTimestampMillis(offer.createdAt)}`;
    try {
      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderRef = doc(dbFirestore, 'ojek_orders', order.id);
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) throw new Error('Pesanan tidak ditemukan.');
        const currentOrder = orderSnapshot.data();
        if (currentOrder.userId !== userProfile.uid || currentOrder.status !== 'pending') {
          throw new Error('Penawaran ini sudah tidak dapat ditolak.');
        }
        const remainingOffers = (Array.isArray(currentOrder.offers) ? currentOrder.offers : [])
          .filter((item) => (item.offerId || `${item.driverId}_${getTimestampMillis(item.createdAt)}`) !== offerId);
        transaction.update(orderRef, {
          offers: remainingOffers,
          rejectedOfferIds: arrayUnion(offerId)
        });
      });

      try {
        await push(ref(realDb, 'notifications'), {
          userId: offer.driverId,
          title: 'Penawaran Ditolak',
          message: 'Penumpang memilih untuk tidak melanjutkan penawaran ini.',
          type: 'info',
          createdAt: new Date().toISOString()
        });
      } catch (notificationError) {
        console.error('Penawaran ditolak, tetapi notifikasi driver gagal dikirim:', notificationError);
      }
      await Swal.fire('Penawaran Ditolak', 'Penawaran sudah ditutup.', 'success');
    } catch (error) {
      console.error('Gagal menolak penawaran TrengdiGo:', error);
      Swal.fire('Gagal', error.message || 'Penawaran tidak dapat ditolak.', 'error');
    }
  };

  // Handle Open Payment Modal
  const handleOpenPayment = (order) => {
    setSelectedOrderForPayment(order);
    setPaymentModalOpen(true);
    setPaymentProofFile(null);
    setPaymentProofPreview(null);
  };

  // Handle File Change in Modal
  const handlePaymentFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
        setPaymentProofFile(file);
        setPaymentProofPreview(URL.createObjectURL(file));
    }
  };

  // 3. Submit Payment from Modal
  const handleSubmitPayment = async () => {
    if (!paymentProofFile || !selectedOrderForPayment) {
         Swal.fire('Bukti Kosong', 'Mohon upload bukti transfer.', 'warning');
         return;
    }
    
    setIsLoading(true);
    try {
        const url = await uploadToCloudinary(paymentProofFile, 'sobatniaga/payment_proofs');
        await updateDoc(doc(dbFirestore, 'ojek_orders', selectedOrderForPayment.id), {
            paymentProof: url,
            status: 'paid'
        });
        Swal.fire({
            title: 'Berhasil',
            text: 'Bukti pembayaran terkirim. Tunggu verifikasi Admin ya!',
            icon: 'success',
            confirmButtonText: 'Oke',
            buttonsStyling: false,
            customClass: {
                popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
                title: 'text-lg font-bold text-gray-800',
                htmlContainer: 'text-sm text-gray-600',
                confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
            }
        });
        setPaymentModalOpen(false);
    } catch (error) {
        console.error(error);
        Swal.fire('Error', 'Gagal upload bukti.', 'error');
    } finally {
        setIsLoading(false);
    }
  };

  // 4. Driver Mulai Perjalanan
  const handleStartTrip = async (orderId) => {
    try {
      if (!isDriverMode || !userProfile?.uid) {
        throw new Error('Hanya driver yang dapat memulai perjalanan.');
      }

      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderRef = doc(dbFirestore, 'ojek_orders', orderId);
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) throw new Error('Pesanan tidak ditemukan.');

        const order = orderSnapshot.data();
        if (order.driverId !== userProfile.uid || order.status !== 'verified') {
          throw new Error('Pesanan ini tidak dapat dimulai oleh akun Anda.');
        }
        transaction.update(orderRef, { status: 'ongoing' });
      });
    } catch (error) {
      console.error('Gagal memulai perjalanan TrengdiGo:', error);
      Swal.fire('Tidak Dapat Memulai', error.message || 'Gagal memperbarui status perjalanan.', 'error');
    }
  };

  const handleOpenNiagaGoChat = (order) => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    const isOrderParticipant = Boolean(
      uid && (isDriverMode ? order.driverId === uid : order.userId === uid)
    );
    if (!isOrderParticipant) {
      Swal.fire('Chat Tidak Tersedia', 'Chat hanya dapat dibuka oleh driver dan penumpang pada pesanan ini.', 'error');
      return;
    }

    const offer = (Array.isArray(order.offers) ? order.offers : [])
      .find((item) => item.driverId === order.driverId);
    const partner = isDriverMode
      ? {
          uid: order.userId,
          name: order.userName || 'Penumpang',
          photoURL: order.userPhotoURL || ''
        }
      : {
          uid: order.driverId,
          name: order.driverName || offer?.driverName || 'Driver TrengdiGo',
          photoURL: order.driverPhoto || offer?.driverPhoto || ''
        };

    const isOrderActive = ['accepted', 'paid', 'verified', 'ongoing'].includes(order.status);

    // Langsung buka halaman/modal chat tanpa delay dan tanpa blocking error
    setActiveChat({
      orderId: order.id,
      partner,
      canSend: isOrderActive
    });

    // Inisialisasi metadata room di Realtime DB di background (non-blocking)
    try {
      const roomRef = ref(realDb, `niagago_chats/${order.id}`);
      update(roomRef, {
        [`members/${order.userId}`]: true,
        [`members/${order.driverId}`]: true,
        canSend: isOrderActive
      }).catch((e) => console.debug('Sync room non-blocking error:', e));
    } catch (err) {
      console.debug('Init room silent error:', err);
    }

    // Optional sync jika Cloud Functions aktif
    try {
      const openChat = httpsCallable(functions, 'openNiagaGoChat');
      openChat({ orderId: order.id }).catch(() => {});
    } catch (err) {
      // ignore
    }
  };

  const promptPassengerToRateDriver = async (order) => {
    if (!order?.driverId || !order?.id || !userProfile?.uid || order.userId !== userProfile.uid) return;

    const safeDriverName = String(order.driverName || 'driver').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
    const reviewRef = ref(realDb, `driver_reviews/${order.driverId}/${order.id}`);
    const existingReview = await get(reviewRef).catch(() => null);
    if (existingReview?.exists()) {
      await updateDoc(doc(dbFirestore, 'ojek_orders', order.id), { passengerRatingSubmitted: true });
      return;
    }

    const { value: review } = await Swal.fire({
      title: 'Perjalanan selesai! 🎉',
      html: `
        <div style="text-align:center">
          <p style="font-size:14px;color:#64748b;margin:0 0 8px">Terima kasih sudah naik TrengdiGo.</p>
          <p style="font-size:14px;color:#334155;margin:0 0 14px">Bagaimana perjalananmu bersama <b>${safeDriverName}?</b></p>
          <div id="passenger-driver-stars" style="display:flex;justify-content:center;gap:9px;font-size:38px;cursor:pointer;color:#f59e0b">
            ${[1,2,3,4,5].map((star) => `<span data-value="${star}" style="opacity:.28;transition:opacity .15s">★</span>`).join('')}
          </div>
          <p style="font-size:11px;color:#94a3b8;margin:4px 0 0">Pilih bintang, lalu ceritakan pengalamanmu</p>
          <input id="passenger-driver-rating" type="hidden" value="0" />
          <textarea id="passenger-driver-comment" placeholder="Tulis komentar untuk driver (opsional)" rows="3" style="box-sizing:border-box;margin-top:14px;width:100%;padding:11px 12px;border:1px solid #e2e8f0;border-radius:12px;font-size:13px;resize:vertical"></textarea>
        </div>
      `,
      confirmButtonText: 'Kirim Rating ⭐',
      showCancelButton: true,
      cancelButtonText: 'Nanti saja',
      buttonsStyling: false,
      customClass: {
        popup: 'rounded-3xl w-auto max-w-sm p-6 bg-white',
        title: 'text-xl font-black text-gray-900',
        htmlContainer: 'text-sm text-gray-600',
        confirmButton: 'px-6 py-3 rounded-xl text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-lg transition-all !opacity-100',
        cancelButton: 'px-5 py-3 rounded-xl text-sm font-bold text-gray-500 bg-gray-100 hover:bg-gray-200 transition-all ml-2 !opacity-100'
      },
      didOpen: () => {
        const stars = document.querySelectorAll('#passenger-driver-stars span');
        const ratingInput = document.getElementById('passenger-driver-rating');
        stars.forEach((star) => star.addEventListener('click', () => {
          const selected = Number(star.dataset.value);
          ratingInput.value = selected;
          stars.forEach((item) => { item.style.opacity = Number(item.dataset.value) <= selected ? '1' : '.28'; });
        }));
      },
      preConfirm: () => {
        const rating = Number(document.getElementById('passenger-driver-rating')?.value);
        if (!rating) { Swal.showValidationMessage('Pilih jumlah bintang dulu ya!'); return false; }
        return { rating, comment: document.getElementById('passenger-driver-comment')?.value.trim() || '' };
      }
    });

    if (!review) return;
    try {
      await update(reviewRef, {
        orderId: order.id,
        rating: review.rating,
        comment: review.comment,
        passengerName: userProfile.displayName || 'Penumpang',
        passengerUid: userProfile.uid,
        createdAt: Date.now()
      });
      await updateDoc(doc(dbFirestore, 'ojek_orders', order.id), {
        passengerRatingSubmitted: true,
        passengerRatingSubmittedAt: Date.now()
      });
      await Swal.fire({
        toast: true,
        position: 'top',
        icon: 'success',
        title: 'Terima kasih! Ratingmu membantu driver berkembang 💙',
        showConfirmButton: false,
        timer: 2600
      });
    } catch (error) {
      console.error('Gagal menyimpan rating perjalanan:', error);
      Swal.fire('Rating belum terkirim', error.message || 'Coba kirim rating sekali lagi.', 'error');
    }
  };

  useEffect(() => {
    if (isDriverMode || !userProfile?.uid || passengerRatingPromptInFlightRef.current) return;
    const completedOrder = orders
      .filter((order) => order.status === 'completed' && order.userId === userProfile.uid && order.driverId && !order.passengerRatingSubmitted && !passengerRatingPromptedRef.current.has(order.id))
      .sort((a, b) => getTimestampMillis(b.completedAt) - getTimestampMillis(a.completedAt))[0];
    if (!completedOrder) return;

    passengerRatingPromptedRef.current.add(completedOrder.id);
    passengerRatingPromptInFlightRef.current = true;
    promptPassengerToRateDriver(completedOrder).finally(() => {
      passengerRatingPromptInFlightRef.current = false;
    });
  }, [isDriverMode, orders, userProfile?.uid]);

  const promptDriverToRatePassenger = async (order) => {
    const currentDriverUid = userProfile?.uid || auth.currentUser?.uid;
    const targetPassengerId = order?.userId || order?.buyerId;
    if (!order?.id || !currentDriverUid || !targetPassengerId) return false;
    if (order.driverId && order.driverId !== currentDriverUid) return false;

    const isFoodOrder = order.type === 'food';
    const pReviewRef = ref(realDb, `passenger_reviews/${targetPassengerId}/${order.id}`);
    const existingReview = await get(pReviewRef).catch(() => null);
    if (existingReview?.exists()) {
      try {
        if (isFoodOrder) {
          await update(ref(realDb, `orders/${order.id}`), { driverRatingSubmitted: true });
        } else {
          await updateDoc(doc(dbFirestore, 'ojek_orders', order.id), { driverRatingSubmitted: true });
        }
      } catch {
        // Non-blocking flag sync
      }
      return true;
    }

    const rawPassengerName = order.buyerName || order.userName || 'Penumpang';
    const safePassengerName = String(rawPassengerName).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);

    const { value: passengerRating } = await Swal.fire({
      title: '⭐ Beri Rating Penumpang',
      html: `
        <p class="text-sm text-gray-600 mb-4">Bagaimana sikap dan pengalaman dengan <b>${safePassengerName}</b>?</p>
        <div id="passenger-star-rating" style="display:flex;justify-content:center;gap:12px;font-size:36px;cursor:pointer;color:#f59e0b;">
          ${[1, 2, 3, 4, 5].map((s) => `<span data-val="${s}" style="opacity:0.3;transition:all 0.15s;">★</span>`).join('')}
        </div>
        <input id="passenger-rating-val" type="hidden" value="0"/>
        <textarea id="passenger-rating-comment" placeholder="Tulis komentar untuk penumpang (opsional)..." style="margin-top:12px;width:100%;padding:10px;border:1px solid #e5e7eb;border-radius:10px;font-size:13px;resize:none;" rows="3"></textarea>
      `,
      confirmButtonText: 'Kirim Rating ⭐',
      showCancelButton: true,
      cancelButtonText: 'Nanti saja',
      allowOutsideClick: false,
      buttonsStyling: false,
      customClass: {
        popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
        title: 'text-lg font-bold text-gray-800',
        confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-yellow-500 hover:bg-yellow-600 transition-all !opacity-100',
        cancelButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-all mr-3 !opacity-100'
      },
      didOpen: () => {
        const stars = document.querySelectorAll('#passenger-star-rating span');
        const input = document.getElementById('passenger-rating-val');
        stars.forEach((star) => {
          star.addEventListener('click', () => {
            const val = parseInt(star.dataset.val, 10);
            input.value = val;
            stars.forEach((s, i) => { s.style.opacity = i < val ? '1' : '0.3'; });
          });
        });
      },
      preConfirm: () => {
        const val = parseInt(document.getElementById('passenger-rating-val')?.value, 10);
        if (!val) { Swal.showValidationMessage('Pilih bintang dulu ya!'); return false; }
        const comment = document.getElementById('passenger-rating-comment')?.value.trim() || '';
        return { rating: val, comment };
      }
    });

    if (!passengerRating) return false;

    const nowMs = Date.now();
    try {
      await setDbValue(pReviewRef, {
        orderId: order.id,
        orderType: isFoodOrder ? 'food' : 'ojek',
        rating: Number(passengerRating.rating),
        comment: passengerRating.comment || '',
        driverName: userProfile?.displayName || 'Driver TrengdiGo',
        driverUid: currentDriverUid,
        passengerUid: targetPassengerId,
        passengerName: rawPassengerName,
        createdAt: nowMs
      });

      if (isFoodOrder) {
        await update(ref(realDb, `orders/${order.id}`), {
          driverRatingSubmitted: true,
          driverRatingSubmittedAt: nowMs
        }).catch(() => {});
      } else {
        await updateDoc(doc(dbFirestore, 'ojek_orders', order.id), {
          driverRatingSubmitted: true,
          driverRatingSubmittedAt: nowMs
        }).catch(() => {});
      }

      // Refresh summary cache for driver view
      const updatedSnap = await get(ref(realDb, `passenger_reviews/${targetPassengerId}`)).catch(() => null);
      if (updatedSnap) {
        setPassengerReviewSummaries((current) => ({
          ...current,
          [targetPassengerId]: summarizeReviews(updatedSnap.exists() ? updatedSnap.val() : {})
        }));
      }

      // Notify passenger that driver submitted a rating to their Performa
      await update(ref(realDb, `notifications/niagago_passenger_rated_${order.id}`), {
        recipientId: targetPassengerId,
        userId: targetPassengerId,
        title: 'Penilaian Baru dari Driver ⭐',
        message: `${userProfile?.displayName || 'Driver TrengdiGo'} memberi ${passengerRating.rating} bintang${passengerRating.comment ? `: "${passengerRating.comment}"` : ' untuk perjalananmu.'}`,
        type: 'info',
        targetView: 'niagago',
        orderId: order.id,
        createdAt: nowMs,
        status: 'unread',
        isRead: false
      }).catch(() => {});

      await Swal.fire({
        toast: true,
        position: 'top',
        icon: 'success',
        title: 'Rating & komentar masuk ke Performa Penumpang ⭐',
        showConfirmButton: false,
        timer: 2600
      });
      return true;
    } catch (pReviewErr) {
      console.error('Gagal menyimpan rating penumpang:', pReviewErr);
      const isPermissionDenied = /PERMISSION_DENIED|permission denied/i.test(pReviewErr?.message || '');
      await Swal.fire(
        'Rating Penumpang Gagal Terkirim',
        isPermissionDenied
          ? 'Izin database (passenger_reviews) belum aktif di Firebase. Admin perlu deploy database.rules.json lewat `firebase deploy --only database`, lalu coba kirim ulang lewat tombol Beri Rating di riwayat pesanan.'
          : (pReviewErr.message || 'Coba kirim ulang melalui tombol Beri Rating di riwayat pesanan.'),
        'error'
      );
      return 'failed';
    }
  };

  useEffect(() => {
    const uid = userProfile?.uid || auth.currentUser?.uid;
    if (!isDriverMode || !uid || driverRatingPromptInFlightRef.current) return;
    const completedOrder = orders
      .filter((order) =>
        order.status === 'completed' &&
        order.driverId === uid &&
        (order.userId || order.buyerId) &&
        !order.driverRatingSubmitted &&
        !driverRatingPromptedRef.current.has(order.id)
      )
      .sort((a, b) => getTimestampMillis(b.completedAt) - getTimestampMillis(a.completedAt))[0];
    if (!completedOrder) return;

    driverRatingPromptedRef.current.add(completedOrder.id);
    driverRatingPromptInFlightRef.current = true;
    promptDriverToRatePassenger(completedOrder).finally(() => {
      driverRatingPromptInFlightRef.current = false;
    });
  }, [isDriverMode, orders, userProfile?.uid]);

  // 5. User Konfirmasi Selesai (Dana Cair ke Driver jika digital)
  const handleFinishTrip = async (order, { remoteTesting = false } = {}) => {
    const currentUid = userProfile?.uid || auth.currentUser?.uid;
    const isDriver = order.driverId === currentUid;
    if (!isDriver) {
      await Swal.fire('Menunggu Driver', 'Perjalanan akan otomatis selesai saat driver tiba di tujuan.', 'info');
      return;
    }

    if (remoteTesting && !allowRemoteTripCompletionForTesting) {
      await Swal.fire('Mode Testing Nonaktif', 'Minta admin mengaktifkan penyelesaian jarak jauh di pengaturan TrengdiGo.', 'warning');
      return;
    }
    if (!remoteTesting) {
      const driverLocation = driversLocations[currentUid];
      const currentCoordinates = normalizeGpsCoordinates(driverLocation);
      const destinationCoordinates = normalizeGpsCoordinates(order.destCoords);
      const locationIsFresh = driverLocation?.updatedAt && Date.now() - Number(driverLocation.updatedAt) <= DRIVER_LOCATION_MAX_AGE_MS;
      if (!currentCoordinates || !destinationCoordinates || !locationIsFresh) {
        await Swal.fire('Lokasi Driver Belum Siap', 'Pastikan GPS aktif dan tunggu lokasi terbaru sebelum menyelesaikan perjalanan.', 'warning');
        return;
      }
      const distanceToDestination = L.latLng(currentCoordinates.lat, currentCoordinates.lng)
        .distanceTo(L.latLng(destinationCoordinates.lat, destinationCoordinates.lng));
      if (distanceToDestination > TRIP_COMPLETION_RADIUS_METERS) {
        await Swal.fire({
          title: 'Sedikit lagi sampai! 📍',
          text: 'Tombol selesai aktif saat kamu berada maksimal ' + TRIP_COMPLETION_RADIUS_METERS + ' meter dari tujuan. Jarak saat ini ' + Math.round(distanceToDestination) + ' meter.',
          icon: 'info',
          confirmButtonText: 'Lanjutkan Perjalanan'
        });
        return;
      }
    }

    const result = await Swal.fire({
      title: 'Sudah sampai?',
      text: remoteTesting
        ? 'Mode testing: pesanan akan ditandai selesai tanpa pemeriksaan jarak GPS.'
        : order.paymentMethod === 'saldo'
        ? 'Dana akan otomatis masuk ke dompet driver.'
        : 'Pastikan kamu sudah membayar tunai ke driver.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Selesai',
      cancelButtonText: 'Belum',
      buttonsStyling: false,
      customClass: {
        popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
        title: 'text-lg font-bold text-gray-800',
        htmlContainer: 'text-sm text-gray-600',
        confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-green-500 hover:bg-green-600 shadow-lg shadow-green-500/30 transition-all !opacity-100',
        cancelButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-all mr-3 !opacity-100'
      }
    });

    if (!result.isConfirmed) return;

    try {
      const appFee = calculateAdminFee(order.price);
      const netIncome = Math.max(0, order.price - appFee);
      const isDigital = order.paymentMethod === 'saldo';
      const nowMs = Date.now();
      driverRatingPromptedRef.current.add(order.id);

      // 1. Update status order di Firestore (atomic)
      await runFirestoreTransaction(dbFirestore, async (transaction) => {
        const orderRef = doc(dbFirestore, 'ojek_orders', order.id);
        const snap = await transaction.get(orderRef);
        if (!snap.exists()) throw new Error('Pesanan tidak ditemukan.');
        const data = snap.data();
        if (data.status === 'completed') return; // sudah selesai, skip
        if (data.status !== 'ongoing') throw new Error('Status pesanan tidak memungkinkan diselesaikan saat ini.');
        const isOrderDriver = data.driverId === currentUid;
        if (!isOrderDriver) throw new Error('Hanya driver yang ditugaskan yang dapat menyelesaikan perjalanan.');
        transaction.update(orderRef, {
          status: 'completed',
          completedAt: serverTimestamp(),
          completionMethod: remoteTesting ? 'development_override' : 'gps',
          netIncome,
          appFee,
          driverCredited: isDigital ? isOrderDriver : true
        });
      });

      // 2. Jika digital dan yang menyelesaikan adalah DRIVER: transfer saldo ke dompet driver
      // Catatan: Penumpang tidak boleh menulis ke users/${driverId} karena Realtime Database
      // membatasi auth.uid == $uid (akan menimbulkan PERMISSION_DENIED).
      // Bila penumpang yang menyelesaikan, listener driver akan mengkreditkannya secara otomatis.
      if (isDigital && order.driverId && isDriver) {
        try {
          const driverRef = ref(realDb, `users/${order.driverId}`);
          await runTransaction(driverRef, (current) => {
            if (!current) return current;
            const payouts = current.niagaGoPayouts || {};
            if (payouts[order.id]) return current; // sudah dikreditkan
            return {
              ...current,
              balance: (parseInt(current.balance) || 0) + netIncome,
              niagaGoPayouts: { ...payouts, [order.id]: { amount: netIncome, paidAt: nowMs } }
            };
          });
        } catch (credErr) {
          console.warn('Driver saldo direct credit warning (non-blocking):', credErr);
        }
      }

      // 3. Simpan riwayat pendapatan driver (non-blocking agar tidak menggagalkan order)
      if (order.driverId) {
        try {
          const earningsRef = ref(realDb, `driver_earnings/${order.driverId}/${order.id}`);
          await update(earningsRef, {
            orderId: order.id,
            date: new Date(nowMs).toISOString().split('T')[0],
            completedAt: nowMs,
            completionMethod: remoteTesting ? 'development_override' : 'gps',
            price: order.price,
            netIncome,
            appFee,
            paymentMethod: order.paymentMethod || 'cash',
            pickup: order.pickup || '',
            destination: order.destination || '',
            distance: order.distance || 0,
            duration: order.duration || 0,
            pickupTime: order.pickupStartedAt || null,
            driverCredited: isDigital ? isDriver : true
          });
        } catch (earningsErr) {
          console.warn('Driver earnings save warning (non-blocking):', earningsErr);
        }
      }

      // 4. Minta rating dari penumpang (jika yang menyelesaikan adalah penumpang)
      if (!isDriver) {
        const { value: rating } = await Swal.fire({
          title: '⭐ Beri Rating Driver',
          html: `
            <p class="text-sm text-gray-600 mb-4">Bagaimana pengalaman perjalananmu bersama driver?</p>
            <div id="star-rating" style="display:flex;justify-content:center;gap:12px;font-size:36px;cursor:pointer;">
              ${[1,2,3,4,5].map(s => `<span data-val="${s}" style="opacity:0.3;transition:all 0.15s;">★</span>`).join('')}
            </div>
            <input id="rating-val" type="hidden" value="0"/>
            <textarea id="rating-comment" placeholder="Tulis komentar untuk driver (opsional)..." style="margin-top:12px;width:100%;padding:8px;border:1px solid #e5e7eb;border-radius:8px;font-size:13px;resize:none;" rows="2"></textarea>
          `,
          confirmButtonText: 'Kirim Rating',
          showCancelButton: true,
          cancelButtonText: 'Lewati',
          buttonsStyling: false,
          customClass: {
            popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
            title: 'text-lg font-bold text-gray-800',
            confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-yellow-500 hover:bg-yellow-600 transition-all !opacity-100',
            cancelButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-all mr-3 !opacity-100'
          },
          didOpen: () => {
            const stars = document.querySelectorAll('#star-rating span');
            const input = document.getElementById('rating-val');
            stars.forEach((star) => {
              star.addEventListener('click', () => {
                const val = parseInt(star.dataset.val);
                input.value = val;
                stars.forEach((s, i) => { s.style.opacity = i < val ? '1' : '0.3'; });
              });
            });
          },
          preConfirm: () => {
            const val = parseInt(document.getElementById('rating-val').value);
            if (!val) { Swal.showValidationMessage('Pilih bintang dulu ya!'); return false; }
            const comment = document.getElementById('rating-comment').value.trim();
            return { rating: val, comment };
          }
        });

        // 5. Simpan rating ke Realtime DB (driver_reviews)
        if (rating && order.driverId) {
          try {
            const reviewRef = ref(realDb, `driver_reviews/${order.driverId}/${order.id}`);
            await update(reviewRef, {
              orderId: order.id,
              rating: rating.rating,
              comment: rating.comment || '',
              passengerName: userProfile?.displayName || 'Penumpang',
              passengerUid: userProfile?.uid || '',
              createdAt: nowMs
            });

          } catch (reviewErr) {
            console.warn('Driver review save warning (non-blocking):', reviewErr);
          }
        }
      } else {
        // Driver menilai penumpang (Sistem Penilaian Dua Arah)
        // Effect otomatis juga bisa membuka prompt yang sama saat status order
        // berubah menjadi completed; jangan sampai dua modal rating bertumpuk
        // atau modal rating tertimpa popup "Terima kasih" di bawah.
        if (driverRatingPromptInFlightRef.current) return;
        driverRatingPromptInFlightRef.current = true;
        let rated = false;
        try {
          rated = await promptDriverToRatePassenger(order);
        } finally {
          driverRatingPromptInFlightRef.current = false;
        }
        if (rated === 'failed') {
          // Kirim rating gagal (mis. izin database belum deploy): jangan timpa
          // popup error dengan "Terima kasih", dan jangan kunci order ini —
          // hapus dari daftar "sudah ditanya" agar bisa dicoba lagi dari
          // tombol Beri Rating Penumpang / prompt otomatis berikutnya.
          driverRatingPromptedRef.current.delete(order.id);
          return;
        }
        if (rated) return;
      }

      Swal.fire({
        title: 'Terima kasih!',
        text: 'Perjalanan selesai. Semoga harimu menyenangkan!',
        icon: 'success',
        confirmButtonText: 'Oke',
        buttonsStyling: false,
        customClass: {
          popup: 'rounded-2xl w-auto max-w-sm p-6 bg-white',
          title: 'text-lg font-bold text-gray-800',
          htmlContainer: 'text-sm text-gray-600',
          confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-lg shadow-sky-500/30 transition-all !opacity-100'
        }
      });
    } catch (error) {
      console.error('handleFinishTrip error:', error);
      Swal.fire('Error', error.message || 'Gagal menyelesaikan order. Coba lagi.', 'error');
    }
  };

  // 6. Driver Tarik Saldo
  const handleWithdraw = async (e) => {
    e.preventDefault();
    const amount = Number(withdrawData.amount);
    if (currentDriverBalance <= 0) {
      setShowWithdraw(false);
      Swal.fire('Saldo masih kosong', 'Saldo Trengdi Go kamu belum tersedia untuk ditarik.', 'info');
      return;
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      Swal.fire('Nominal belum benar', 'Masukkan jumlah penarikan yang valid.', 'warning');
      return;
    }
    if (!withdrawData.bank.trim() || !withdrawData.number.trim() || !withdrawData.name.trim()) {
      Swal.fire('Data tujuan belum lengkap', 'Lengkapi bank atau e-wallet, nomor tujuan, dan nama pemilik.', 'warning');
      return;
    }
    if (availableForWithdrawal < amount) {
      Swal.fire('Saldo tersedia tidak cukup', 'Kurangi nominal atau tunggu pengajuan sebelumnya selesai. Saldo yang sedang diproses tidak bisa diajukan dua kali.', 'error');
      return;
    }
    
    setIsWithdrawing(true);
    try {
      const createdAt = new Date();
      const withdrawalDoc = await addDoc(collection(dbFirestore, 'withdrawals'), {
        userId: userProfile.uid,
        driverId: userProfile.uid,
        userName: userProfile.displayName,
        bank: withdrawData.bank.trim(),
        number: withdrawData.number.trim(),
        name: withdrawData.name.trim(),
        amount,
        status: 'pending',
        createdAt: serverTimestamp(),
        createdAtClient: createdAt.toISOString(),
        source: 'trengdi_go_driver'
      });

      // Pengajuan hanya masuk antrean; saldo tersedia tetap utuh sampai admin
      // mengonfirmasi transfer dan menyelesaikan pencairan.
      const notice = {
        status: 'unread',
        createdAt: createdAt.getTime(),
        withdrawalId: withdrawalDoc.id,
        targetView: 'niagago',
        type: 'info'
      };
      await Promise.allSettled([
        push(ref(realDb, 'notifications'), {
          ...notice,
          recipientId: userProfile.uid,
          title: 'Penarikan sedang diproses',
          message: `Pengajuan ${formatRupiah(amount)} sudah masuk antrean admin. Saldo kamu belum dipotong.`
        }),
        push(ref(realDb, 'notifications'), {
          ...notice,
          recipientId: 'admin',
          targetView: 'admin-dashboard',
          adminTab: 'drivers',
          title: 'Pengajuan tarik saldo driver',
          message: `${userProfile.displayName || 'Driver'} (${userProfile.uid}) mengajukan ${formatRupiah(amount)}. Periksa Verifikasi Driver.`
        })
      ]);

      setWithdrawReceipt({
        id: withdrawalDoc.id,
        amount,
        bank: withdrawData.bank.trim(),
        number: withdrawData.number.trim(),
        name: withdrawData.name.trim(),
        availableBalance: currentDriverBalance,
        createdAt: createdAt.toISOString(),
        status: 'Menunggu diproses'
      });
      setShowWithdraw(false);
      setWithdrawData({ bank: '', number: '', name: '', amount: '' });
    } catch (error) {
      console.error('Gagal memproses penarikan saldo driver:', error);
      Swal.fire('Error', 'Gagal request withdraw.', 'error');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const downloadWithdrawReceipt = async () => {
    if (!withdrawReceiptRef.current || !withdrawReceipt) return;
    try {
      const dataUrl = await toPng(withdrawReceiptRef.current, { cacheBust: true, pixelRatio: 3 });
      const link = document.createElement('a');
      link.download = `Struk-Tarik-Saldo-TrengdiGo-${withdrawReceipt.id.slice(-6).toUpperCase()}.png`;
      link.href = dataUrl;
      link.click();
    } catch (error) {
      console.error('Gagal menyimpan struk penarikan:', error);
      Swal.fire('Belum berhasil', 'Struk belum dapat disimpan sebagai gambar. Coba lagi.', 'error');
    }
  };

  const sendWithdrawReceiptToWhatsApp = () => {
    if (!withdrawReceipt) return;
    const message = [
      'Halo Trengdi, saya ingin mengirim bukti penarikan saldo Trengdi Go.',
      `No. transaksi: ${withdrawReceipt.id}`,
      `Jumlah: ${formatRupiah(withdrawReceipt.amount)}`,
      `Tujuan: ${withdrawReceipt.bank} • ${withdrawReceipt.number}`,
      `Nama: ${withdrawReceipt.name}`,
      'Status: Menunggu diproses',
      'Saya akan melampirkan gambar struk setelah chat terbuka.'
    ].join('\n');
    window.open(`https://wa.me/6289571587498?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  };

  // 7. Handle Register Driver (Submit Form)
  const handleRegisterDriver = async (e) => {
    e.preventDefault();
    
    // Cek Koneksi Database
    if (!dbFirestore) {
      Swal.fire('System Error', 'Koneksi ke database terputus. Coba refresh halaman.', 'error');
      return;
    }

    if (!ktmFile) {
      Swal.fire('Foto KTM Wajib', 'Mohon upload foto KTM kamu untuk verifikasi.', 'warning');
      return;
    }

    // Validasi Ukuran File (Max 5MB)
    if (ktmFile.size > 5 * 1024 * 1024) {
      Swal.fire('File Terlalu Besar', 'Ukuran foto maksimal 5MB. Mohon kompres atau pilih foto lain.', 'warning');
      return;
    }

    if (!regForm.phone) {
       Swal.fire('Nomor HP Wajib', 'Mohon isi nomor HP yang aktif (WhatsApp).', 'warning');
       return;
    }

    // --- VALIDASI NOMOR HP (REGEX & UNIQUENESS) ---
    const phoneRegex = /^(08|\+628)[0-9]{8,11}$/;
    if (!phoneRegex.test(regForm.phone)) {
      Swal.fire('Format Salah', 'Format nomor HP tidak valid! (Gunakan 08/628, 10-13 digit)', 'error');
      return;
    }

    // Cek Keunikan Nomor di Database
    const usersRef = ref(realDb, 'users');
    const phoneQuery = realQuery(usersRef, orderByChild('phoneNumber'), equalTo(regForm.phone));
    const phoneSnap = await get(phoneQuery);
    
    if (phoneSnap.exists()) {
      const existingUids = Object.keys(phoneSnap.val());
      if (existingUids.some(uid => uid !== userProfile.uid)) {
        Swal.fire('Gagal Daftar', 'Nomor telepon sudah terdaftar pada akun lain!', 'error');
        return;
      }
    }

    // Validasi Layanan
    if (!regForm.services.niagaGo && !regForm.services.niagaFood) {
      Swal.fire('Pilih Layanan', 'Mohon pilih minimal satu layanan yang ingin diambil (Trengdi Go / Trengdi Food).', 'warning');
      return;
    }

    // Validasi Kendaraan untuk TrengdiGo
    if (regForm.services.niagaGo) {
        if (!regForm.vehicles.motor.active && !regForm.vehicles.mobil.active) {
            Swal.fire('Pilih Kendaraan', 'Untuk layanan Trengdi Go, wajib pilih minimal satu kendaraan (Motor/Mobil).', 'warning');
            return;
        }
        if ((regForm.vehicles.motor.active && !regForm.vehicles.motor.plate) || (regForm.vehicles.mobil.active && !regForm.vehicles.mobil.plate)) {
            Swal.fire('Plat Nomor Wajib', 'Mohon isi plat nomor kendaraan yang dipilih.', 'warning');
            return;
        }
    }

    setIsRegistering(true);
    try {
      console.log("Memulai proses pendaftaran...");
      
      // 1. Upload KTM ke Cloudinary (Optimasi Kompresi Otomatis)
      const ktmUrl = await uploadToCloudinary(ktmFile);
      console.log("Upload KTM Berhasil:", ktmUrl);

      // Simpan Data Pendaftaran ke Firestore
      await addDoc(collection(dbFirestore, 'driver_registrations'), {
        userId: userProfile.uid,
        name: regForm.name,
        email: regForm.email,
        phone: regForm.phone,
        plateNumber: regForm.vehicles.motor.active ? regForm.vehicles.motor.plate : regForm.vehicles.mobil.plate, // Legacy fallback
        vehicles: {
          motor: regForm.vehicles.motor.active ? { active: true, plate: regForm.vehicles.motor.plate } : { active: false },
          mobil: regForm.vehicles.mobil.active ? { active: true, plate: regForm.vehicles.mobil.plate } : { active: false }
        },
        services: regForm.services, // Simpan layanan yang dipilih
        ktmUrl: ktmUrl,
        status: 'pending',
        createdAt: serverTimestamp()
      });

      Swal.fire({
        title: 'Pendaftaran Berhasil!',
        text: 'Data kamu sudah masuk. Tunggu verifikasi Admin ya (1x24 Jam).',
        icon: 'success',
        confirmButtonText: 'OK',
        buttonsStyling: false,
        customClass: {
            popup: `rounded-2xl w-auto max-w-sm p-6 bg-white`,
            title: `text-lg font-bold text-gray-900`,
            htmlContainer: `text-sm text-gray-600`,
            confirmButton: 'px-8 py-2.5 rounded-xl text-sm font-bold text-white bg-purple-600 hover:bg-purple-700 shadow-lg shadow-purple-500/30 transition-all !opacity-100'
        }
      });
      setViewMode('main');
      setKtmFile(null);
    } catch (error) {
      console.error("Error Register Driver:", error);
      Swal.fire('Gagal Daftar', `Terjadi kesalahan: ${error.message}`, 'error');
    } finally {
      setIsRegistering(false);
    }
  };

  // 8. Cancel Order (User)
  const handleCancelOrder = async (order) => {
    const result = await Swal.fire({
      title: 'Batalkan Pesanan?',
      text: order.status === 'accepted' ? 'Driver sudah menuju lokasi. Yakin batalkan?' : 'Pesanan akan dihapus dari antrian.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Batalkan',
      confirmButtonColor: '#ef4444',
      cancelButtonText: 'Tidak'
    });

    if (result.isConfirmed) {
      try {
        await updateDoc(doc(dbFirestore, 'ojek_orders', order.id), {
          status: 'cancelled',
          cancelledAt: serverTimestamp()
        });
        Swal.fire('Dibatalkan', 'Pesanan berhasil dibatalkan.', 'success');
      } catch (error) {
        Swal.fire('Error', 'Gagal membatalkan pesanan.', 'error');
      }
    }
  };

  // Helper: Alur Kontak Darurat WhatsApp Bertahap
  // Mengarahkan ke chat in-app terlebih dahulu, lalu verifikasi konfirmasi sebelum membuka WA
  const handleEmergencyContact = async (order, targetRole) => {
    const isTargetDriver = targetRole === 'driver';
    const targetName = isTargetDriver
      ? (order.driverName || 'Driver')
      : (order.type === 'food' ? (order.buyerName || order.userName || 'Pembeli') : (order.userName || 'Penumpang'));
    const targetPhone = isTargetDriver ? order.driverPhone : order.userPhone;

    // Langkah 1: Arahkan ke obrolan dalam aplikasi terlebih dahulu
    const step1 = await Swal.fire({
      title: '🛡️ Hubungi Lawan Bicara',
      html: `
        <div class="text-left text-sm space-y-2">
          <p>Demi privasi dan keamanan bersama, gunakan <b>Chat Dalam Aplikasi</b> terlebih dahulu untuk komunikasi perjalanan.</p>
          <p class="text-xs text-gray-500">Nomor WhatsApp hanya disediakan untuk keadaan mendesak atau darurat.</p>
        </div>
      `,
      icon: 'info',
      showCancelButton: true,
      confirmButtonText: '💬 Buka Chat Aplikasi',
      cancelButtonText: '⚠️ Kontak Darurat WhatsApp',
      buttonsStyling: false,
      customClass: {
        popup: 'rounded-2xl max-w-md p-6 bg-white dark:bg-slate-800 dark:text-white',
        title: 'text-lg font-bold text-gray-800 dark:text-white',
        confirmButton: 'px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-md transition-all mr-2',
        cancelButton: 'px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 transition-all'
      }
    });

    if (step1.isConfirmed) {
      handleOpenNiagaGoChat(order);
      return;
    }

    // Jika memilih opsi kontak darurat WhatsApp, lakukan Langkah 2: Verifikasi
    if (step1.dismiss === Swal.DismissReason.cancel) {
      if (!targetPhone) {
        Swal.fire('Nomor Tidak Tersedia', 'Nomor kontak darurat belum terdaftar pada pesanan ini.', 'warning');
        return;
      }

      const step2 = await Swal.fire({
        title: '⚠️ Verifikasi Kontak Darurat',
        text: `Apakah Anda benar-benar memerlukan kontak darurat langsung dengan ${targetName}? Tindakan ini akan membuka aplikasi WhatsApp.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Ya, Tampilkan & Hubungi WA',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#22c55e',
        cancelButtonColor: '#64748b'
      });

      if (step2.isConfirmed) {
        const text = isDriverMode
          ? `Halo ${targetName}, saya Driver TrengdiGo untuk pesanan #${(order.id || '').slice(-6)}. Saya menghubungi Anda untuk keperluan mendesak perjalanan.`
          : `Halo ${targetName}, saya Penumpang TrengdiGo untuk pesanan #${(order.id || '').slice(-6)}. Saya menghubungi Anda untuk keperluan mendesak perjalanan.`;
        const cleanedPhone = targetPhone.replace(/[^0-9]/g, '');
        const formattedPhone = cleanedPhone.startsWith('0') ? `62${cleanedPhone.slice(1)}` : cleanedPhone;
        window.open(`https://wa.me/${formattedPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      }
    }
  };

  // Helper: WA Link Generator
  const getWALink = (phone, role) => {
    const text = role === 'driver' 
      ? "Halo, saya Driver TrengdiGo. Mohon kirimkan Live Location (15-30 Menit) via WA ini agar saya bisa menuju posisi Anda."
      : "Halo, saya Penumpang TrengdiGo. Posisi saya sesuai map, mohon segera jemput.";
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  // Hide completed history only from the current participant's history.
  const handleDeleteSingleHistory = async (order) => {
    const isFinished = ['completed', 'cancelled', 'payment_rejected', 'expired'].includes(order.status);
    if (!isFinished) {
      Swal.fire('Belum Selesai', 'Pesanan aktif tidak dapat dihapus dari riwayat.', 'info');
      return;
    }

    const result = await Swal.fire({
      title: 'Hapus dari Riwayat?',
      text: 'Riwayat ini disembunyikan hanya untuk akun dan mode yang sedang digunakan. Riwayat pihak lain dan catatan admin tetap aman.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Hapus dari Riwayat',
      confirmButtonColor: '#ef4444',
      cancelButtonText: 'Batal'
    });

    if (result.isConfirmed) {
      try {
        if (order.type === 'food') {
          const foodOrderRef = ref(realDb, `orders/${order.id}`);
          const foodOrderSnapshot = await get(foodOrderRef);
          const foodOrder = foodOrderSnapshot.val();
          const ownerId = isDriverMode ? foodOrder?.driverId : (foodOrder?.buyerId || foodOrder?.userId);
          if (!foodOrder || ownerId !== userProfile.uid || !['completed', 'cancelled', 'payment_rejected', 'expired'].includes(foodOrder.status)) {
            throw new Error('Pesanan tidak ditemukan, bukan milik akun ini, atau belum selesai.');
          }
          await update(foodOrderRef, { [isDriverMode ? 'hiddenForDriver' : 'hiddenForUser']: true });
        } else {
            const orderRef = doc(dbFirestore, 'ojek_orders', order.id);
            const orderSnapshot = await getDoc(orderRef);
            const ownedOrder = orderSnapshot.data();
            if (!ownedOrder ||
              ownedOrder[isDriverMode ? 'driverId' : 'userId'] !== userProfile.uid ||
              !['completed', 'cancelled', 'payment_rejected', 'expired'].includes(ownedOrder.status)) {
              throw new Error('Pesanan tidak ditemukan, bukan milik akun ini, atau belum selesai.');
            }
            await updateDoc(orderRef, { [isDriverMode ? 'hiddenForDriver' : 'hiddenForUser']: true });
        }
        Swal.fire('Terhapus', 'Riwayat disembunyikan dari mode ini saja.', 'success');
      } catch (error) {
        console.error('Error deleting history:', error);
        Swal.fire('Gagal Menghapus', error.message || 'Database menolak penghapusan riwayat.', 'error');
      }
    }
  };

  // Hide all completed history for the current participant without deleting shared order records.
  const handleClearHistory = async () => {
    if (!userProfile?.uid || !dbFirestore) {
      Swal.fire('Tidak Dapat Menghapus', 'Akun atau koneksi database tidak tersedia.', 'error');
      return;
    }

    try {
      const ownerField = isDriverMode ? 'driverId' : 'userId';
      const snapshot = await getDocs(query(
        collection(dbFirestore, 'ojek_orders'),
        where(ownerField, '==', userProfile.uid)
      ));
      const finishedOrders = snapshot.docs.filter((orderDoc) =>
        ['completed', 'cancelled', 'payment_rejected', 'expired'].includes(orderDoc.data().status) &&
        !orderDoc.data()[isDriverMode ? 'hiddenForDriver' : 'hiddenForUser']
      );
      const finishedFoodOrders = combinedOrders.filter((order) =>
        order.type === 'food' &&
        ['completed', 'cancelled', 'payment_rejected', 'expired'].includes(order.status) &&
        !order[isDriverMode ? 'hiddenForDriver' : 'hiddenForUser'] &&
        (isDriverMode ? order.driverId === userProfile.uid : (order.buyerId || order.userId) === userProfile.uid)
      );
      const totalFinishedOrders = finishedOrders.length + finishedFoodOrders.length;
      if (totalFinishedOrders === 0) {
        Swal.fire('Tidak Ada Riwayat', 'Tidak ada riwayat TrengdiGo selesai yang bisa dihapus.', 'info');
        return;
      }

      const result = await Swal.fire({
        title: `Hapus Riwayat ${isDriverMode ? 'Driver' : 'Penumpang'}?`,
        text: `${totalFinishedOrders} riwayat selesai/batal akan disembunyikan hanya dari mode ${isDriverMode ? 'driver' : 'penumpang'} akun ini. Pihak lain dan admin tetap dapat melihat catatannya.`,
        icon: 'warning',
        input: 'checkbox',
        inputValue: 0,
        inputPlaceholder: 'Saya paham riwayat hanya dihapus dari tampilan saya',
        inputValidator: (value) => value ? undefined : 'Centang konfirmasi untuk melanjutkan.',
        showCancelButton: true,
        confirmButtonText: 'Hapus dari Riwayat',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#dc2626'
      });

      if (!result.isConfirmed) return;

      for (let offset = 0; offset < finishedOrders.length; offset += 450) {
        const batch = writeBatch(dbFirestore);
        finishedOrders.slice(offset, offset + 450).forEach((orderDoc) => {
          batch.update(orderDoc.ref, { [isDriverMode ? 'hiddenForDriver' : 'hiddenForUser']: true });
        });
        await batch.commit();
      }

      if (finishedFoodOrders.length > 0) {
        const updates = {};
        finishedFoodOrders.forEach((order) => {
          updates[`orders/${order.id}/${isDriverMode ? 'hiddenForDriver' : 'hiddenForUser'}`] = true;
        });
        await update(ref(realDb), updates);
      }

      await Swal.fire('Riwayat Dibersihkan', `${totalFinishedOrders} riwayat selesai/batal disembunyikan dari mode ${isDriverMode ? 'driver' : 'penumpang'} ini.`, 'success');
    } catch (error) {
      console.error('Error clearing TrengdiGo history:', error);
      Swal.fire('Gagal Menghapus', error.message || 'Periksa izin Firestore dan coba lagi.', 'error');
    }
  };

  // --- HITUNGAN PERFORMA DRIVER ---
  const earningsList = useMemo(() => {
    return Object.values(driverEarnings || {}).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  }, [driverEarnings]);

  const reviewsList = useMemo(() => {
    return Object.values(driverReviews || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [driverReviews]);

  const passengerReviewsList = useMemo(() => {
    return Object.values(passengerReviews || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [passengerReviews]);

  const passengerAverageRating = useMemo(() => {
    const summary = summarizeReviews(passengerReviews);
    return summary.average == null ? null : summary.average.toFixed(2);
  }, [passengerReviews]);

  // Rata-rata rating driver dari ulasan yang benar-benar tersimpan
  const averageRating = useMemo(() => {
    if (!reviewsList.length) return null;
    const sum = reviewsList.reduce((acc, r) => acc + (Number(r.rating) || 5), 0);
    return (sum / reviewsList.length).toFixed(2);
  }, [reviewsList]);

  // Filter pendapatan berdasarkan tab: 'hari' | 'minggu' | 'bulan'
  const filteredEarnings = useMemo(() => {
    const now = new Date();
    return earningsList.filter((item) => {
      const itemDate = new Date(item.completedAt || item.date || 0);
      if (performaTab === 'hari') {
        return itemDate.toDateString() === now.toDateString();
      } else if (performaTab === 'minggu') {
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(now.getDate() - 7);
        return itemDate >= oneWeekAgo;
      } else if (performaTab === 'bulan') {
        return itemDate.getMonth() === now.getMonth() && itemDate.getFullYear() === now.getFullYear();
      }
      return true;
    });
  }, [earningsList, performaTab]);

  // Ringkasan pendapatan terfilter
  const performanceSummary = useMemo(() => {
    const totalOrders = filteredEarnings.length;
    // Total uang yang dirangkum (digital + cash)
    const totalGross = filteredEarnings.reduce((acc, item) => acc + (Number(item.price) || 0), 0);
    // Total pendapatan bersih setelah potongan admin
    const totalNet = filteredEarnings.reduce((acc, item) => acc + (Number(item.netIncome) || 0), 0);
    // Total jarak yang ditempuh (km)
    const totalDistance = filteredEarnings.reduce((acc, item) => acc + (Number(item.distance) || 0), 0);

    return { totalOrders, totalGross, totalNet, totalDistance: totalDistance.toFixed(1) };
  }, [filteredEarnings]);

  if (viewMode === 'withdrawal-history' && isDriverMode) {
    return (
      <div className={`min-h-screen p-4 pb-24 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-gray-50 text-gray-800'}`}>
        <div className="mx-auto max-w-lg space-y-4">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Kembali" onClick={() => setViewMode('main')} className={`rounded-full p-2 ${isDarkMode ? 'bg-slate-800' : 'bg-white shadow-sm'}`}><ArrowLeft size={22} /></button>
            <h1 className="text-xl font-bold">Riwayat Penarikan</h1>
          </div>
          {driverWithdrawals.length === 0 && <p className="rounded-xl p-4 text-sm text-gray-500">Belum ada riwayat penarikan.</p>}
          {driverWithdrawals.map((request) => {
            const time = getTimestampMillis(request.createdAt) || getTimestampMillis(request.createdAtClient);
            const status = request.status === 'approved' ? 'Disetujui & ditransfer' : request.status === 'rejected' ? 'Ditolak' : request.status === 'processing' ? 'Sedang diproses admin' : 'Menunggu admin';
            return (
              <article key={request.id} className={`space-y-2 rounded-2xl border p-4 ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-white'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold">{formatRupiah(request.amount)}</h2>
                  <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800">{status}</span>
                </div>
                <p className="text-sm">Tanggal dan jam · {time ? new Date(time).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Belum tersedia'}</p>
                <p className="break-all text-sm">ID transaksi · <span className="font-mono">{request.id}</span></p>
                <p className="text-sm">Tujuan · {request.bank || '-'} {request.number || ''}</p>
                {request.proofUrl ? <a href={request.proofUrl} target="_blank" rel="noreferrer" className="inline-block rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white">Lihat bukti transfer</a> : <p className="text-xs text-gray-500">Bukti transfer belum tersedia.</p>}
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // --- RENDER PERFORMA PENUMPANG (RATING & KOMENTAR SAJA) ---
  if (viewMode === 'performa' && !isDriverMode) {
    return (
      <div className={`min-h-screen p-4 pb-24 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-gray-50 text-gray-800'}`}>
        <div className="max-w-md mx-auto space-y-4">
          <div className="flex items-center gap-3 mb-2">
            <button onClick={() => setViewMode('main')} className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700' : 'bg-white hover:bg-gray-100'} shadow-sm`}>
              <ArrowLeft size={22} />
            </button>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2"><Award className="text-yellow-500" size={24} /> Performa Penumpang</h1>
              <p className="text-xs text-gray-500">Rating dan komentar dari driver</p>
            </div>
          </div>

          <div className={`p-5 rounded-2xl border shadow-sm text-center ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
            <Star size={28} className="mx-auto text-yellow-500 mb-2" fill="currentColor" />
            <p className="text-4xl font-black text-yellow-500">{passengerAverageRating || '—'}</p>
            <p className="text-xs text-gray-500 mt-1">{passengerReviewsList.length} ulasan dari driver</p>
          </div>

          <div className="space-y-3">
            <h2 className="font-bold text-sm text-gray-700 dark:text-gray-300">Komentar Driver</h2>
            {passengerReviewsList.length === 0 ? (
              <div className={`p-8 text-center rounded-2xl border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} text-gray-400`}>
                <p className="text-xs">Belum ada rating atau komentar dari driver.</p>
              </div>
            ) : passengerReviewsList.map((review, idx) => (
              <div key={review.orderId || idx} className={`p-4 rounded-2xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-bold text-sm">{review.driverName || 'Driver TrengdiGo'}</span>
                  <span className="flex items-center gap-1 text-yellow-500 text-xs font-bold"><Star size={13} fill="currentColor" /> {Number(review.rating) || 0}/5</span>
                </div>
                {review.comment && <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">“{review.comment}”</p>}
                <p className="mt-2 text-[10px] text-gray-400">{new Date(review.createdAt || Date.now()).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // --- RENDER PERFORMA DRIVER PAGE (FULL PAGE) ---
  if (viewMode === 'performa' && isDriverMode) {
    return (
      <div className={`min-h-screen p-4 pb-24 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-gray-50 text-gray-800'}`}>
        <div className="max-w-md mx-auto space-y-4">
          {/* Header */}
          <div className="flex items-center gap-3 mb-2">
            <button
              onClick={() => { setViewMode('main'); setShowReviews(false); setSelectedTripDetail(null); }}
              className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700' : 'bg-white hover:bg-gray-100'} shadow-sm`}
            >
              <ArrowLeft size={22} />
            </button>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2">
                <Award className="text-yellow-500" size={24} /> Performa Driver
              </h1>
              <p className="text-xs text-gray-500">Pantau performa & ringkasan pendapatanmu</p>
            </div>
          </div>

          {/* 1. KARTU PERINGKAT / RATING */}
          <div
            onClick={() => setShowReviews(!showReviews)}
            className={`p-4 rounded-2xl border shadow-sm cursor-pointer transition-all ${
              isDarkMode ? 'bg-slate-800 border-slate-700 hover:border-yellow-500/50' : 'bg-white border-gray-100 hover:border-yellow-400'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-yellow-500/10 text-yellow-500 rounded-xl">
                  <Star size={26} fill="currentColor" />
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-black text-yellow-500">{averageRating || '—'}</span>
                    <span className="text-xs font-bold text-gray-400">/ 5.00</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Berdasarkan {reviewsList.length} ulasan
                  </p>
                </div>
              </div>
              <ChevronRight
                size={20}
                className={`text-gray-400 transition-transform ${showReviews ? 'rotate-90 text-yellow-500' : ''}`}
              />
            </div>

            {/* List Ulasan Penumpang (Saat Kartu Peringkat Diklik) */}
            {showReviews && (
              <div className="mt-4 pt-4 border-t border-dashed border-gray-200 dark:border-slate-700 space-y-3 animate-in fade-in">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400">Ulasan dari Penumpang</h4>
                {reviewsList.length === 0 ? (
                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700/50 text-center text-xs text-gray-500">
                    Belum ada ulasan tertulis. Terus berikan pelayanan terbaik untuk mendapatkan bintang 5!
                  </div>
                ) : (
                  reviewsList.map((rev, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700/50 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs">{rev.passengerName || 'Penumpang'}</span>
                        <div className="flex items-center text-yellow-500 text-xs gap-0.5">
                          {[...Array(Number(rev.rating) || 5)].map((_, i) => (
                            <Star key={i} size={11} fill="currentColor" />
                          ))}
                        </div>
                      </div>
                      {rev.comment && <p className="text-xs text-gray-600 dark:text-gray-300 italic">"{rev.comment}"</p>}
                      <p className="text-[10px] text-gray-400">
                        {new Date(rev.createdAt || Date.now()).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* 2. KARTU PENDAPATAN & FILTER (HARI / MINGGU / BULAN) */}
          <div className={`p-4 rounded-2xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
            {/* Filter Tab: Hari / Minggu / Bulan */}
            <div className="flex p-1 bg-gray-100 dark:bg-slate-700/60 rounded-xl mb-4">
              {[
                { id: 'hari', label: 'Hari Ini' },
                { id: 'minggu', label: 'Minggu Ini' },
                { id: 'bulan', label: 'Bulan Ini' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setPerformaTab(tab.id)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    performaTab === tab.id
                      ? 'bg-white dark:bg-slate-800 text-sky-600 shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Total Pendapatan Merangkum Digital + Cash */}
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-xs text-gray-500 font-medium">
                  Pendapatan {performaTab === 'hari' ? 'Hari Ini' : performaTab === 'minggu' ? 'Minggu Ini' : 'Bulan Ini'} (Digital + Cash)
                </p>
                <h2 className="text-2xl font-black text-sky-600 mt-0.5">
                  Rp {performanceSummary.totalGross.toLocaleString('id-ID')}
                </h2>
              </div>
              <button
                onClick={() => setShowEarningsDetail(!showEarningsDetail)}
                className={`p-2 rounded-xl transition-all ${
                  showEarningsDetail ? 'bg-sky-500 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300'
                }`}
                title="Lihat Detail Pendapatan Bersih"
              >
                <ChevronDown size={20} className={`transition-transform ${showEarningsDetail ? 'rotate-180' : ''}`} />
              </button>
            </div>

            {/* Detail Pendapatan Bersih (Muncul saat tombol panah diklik) */}
            {showEarningsDetail && (
              <div className="pt-3 border-t border-dashed border-gray-200 dark:border-slate-700 space-y-3 animate-in fade-in">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-slate-700/50">
                    <p className="text-[10px] text-gray-500">Pendapatan Bersih</p>
                    <p className="text-xs font-bold text-green-600">
                      Rp {performanceSummary.totalNet.toLocaleString('id-ID')}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-50 dark:bg-slate-700/50">
                    <p className="text-[10px] text-gray-500">Jumlah Order</p>
                    <p className="text-sm font-black text-purple-600">
                      {performanceSummary.totalOrders}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-slate-700/50">
                    <p className="text-[10px] text-gray-500">Jarak Tempuh</p>
                    <p className="text-sm font-black text-blue-600">
                      {performanceSummary.totalDistance} <span className="text-[10px] font-normal">km</span>
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. RIWAYAT PERMINTAAN */}
          <div className="space-y-3">
            <h3 className="font-bold text-sm text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
              <Clock size={16} className="text-sky-500" /> Riwayat Permintaan
            </h3>

            {filteredEarnings.length === 0 ? (
              <div className={`p-8 text-center rounded-2xl border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} text-gray-400`}>
                <Bike size={36} className="mx-auto mb-2 opacity-30" />
                <p className="text-xs">Belum ada riwayat pesanan selesai pada periode ini.</p>
              </div>
            ) : (
              filteredEarnings.map((item, index) => {
                const itemTime = item.completedAt
                  ? new Date(item.completedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                  : '--:--';
                // Ambil nama jalan singkat jika terlalu panjang
                const shortPickup = (item.pickup || 'Jemput').split(',')[0];
                const shortDest = (item.destination || 'Tujuan').split(',')[0];

                return (
                  <div
                    key={item.orderId || index}
                    onClick={() => setSelectedTripDetail(selectedTripDetail?.orderId === item.orderId ? null : item)}
                    className={`p-3.5 rounded-xl border shadow-sm cursor-pointer transition-all ${
                      isDarkMode ? 'bg-slate-800 border-slate-700 hover:border-sky-500/50' : 'bg-white border-gray-100 hover:border-sky-400'
                    }`}
                  >
                    {/* Ringkasan Item: Nama jalan jemput & antar, jam, harga */}
                    <div className="flex items-center justify-between">
                      <div className="flex-1 pr-3">
                        <div className="flex items-center gap-1.5 text-xs font-bold line-clamp-1">
                          <span className="text-gray-800 dark:text-gray-100">{shortPickup}</span>
                          <span className="text-gray-400">→</span>
                          <span className="text-sky-600">{shortDest}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-400">
                          <span>{itemTime}</span>
                          <span>•</span>
                          <span className={`font-semibold ${item.paymentMethod === 'saldo' ? 'text-indigo-500' : 'text-emerald-500'}`}>
                            {item.paymentMethod === 'saldo' ? 'Digital' : 'Cash'}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-sm text-green-600">
                          Rp {Number(item.price || 0).toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>

                    {/* Detail Modal / Expand saat diklik */}
                    {selectedTripDetail?.orderId === item.orderId && (
                      <div className="mt-3 pt-3 border-t border-dashed border-gray-200 dark:border-slate-700 space-y-2 text-xs animate-in fade-in">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-gray-400">Durasi: </span>
                            <span className="font-bold">{item.duration ? `${item.duration} Menit` : '-'}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-gray-400">Jarak: </span>
                            <span className="font-bold">{item.distance || '-'} km</span>
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-gray-50 dark:bg-slate-700/40 space-y-1.5 text-[11px]">
                          <div className="flex items-start gap-2">
                            <MapPin size={12} className="text-red-500 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-gray-400">Penjemputan:</p>
                              <p className="font-medium text-gray-700 dark:text-gray-200">{item.pickup || '-'}</p>
                              {item.pickupTime && (
                                <p className="text-[10px] text-gray-400">Jam jemput: {new Date(item.pickupTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-start gap-2 pt-1 border-t border-gray-200 dark:border-slate-600">
                            <Navigation size={12} className="text-sky-500 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-gray-400">Pengantaran:</p>
                              <p className="font-medium text-gray-700 dark:text-gray-200">{item.destination || '-'}</p>
                              <p className="text-[10px] text-gray-400">Tiba jam: {itemTime}</p>
                            </div>
                          </div>
                        </div>

                        <div className="flex justify-between items-center pt-1 font-bold">
                          <span className="text-gray-500 text-xs">Pendapatan Bersih:</span>
                          <span className="text-sm text-green-600">Rp {Number(item.netIncome || item.price || 0).toLocaleString('id-ID')}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- RENDER REGISTRATION PAGE (FULL PAGE) ---
  if (viewMode === 'register') {
    return (
      <div className={`min-h-screen p-4 pb-24 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-gray-50 text-gray-800'}`}>
        <div className="max-w-md mx-auto">
          <div className="flex items-center gap-3 mb-6">
            <button onClick={() => setViewMode('main')} className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-800 hover:bg-slate-700' : 'bg-white hover:bg-gray-100'} shadow-sm`}>
              <ArrowLeft size={24} />
            </button>
            <h1 className="text-xl font-bold">Pendaftaran Driver</h1>
          </div>

          <div className={`rounded-2xl shadow-lg overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <div className="bg-gradient-to-r from-sky-600 to-blue-700 p-6 text-white">
              <h2 className="text-2xl font-bold flex items-center gap-2">
                <Bike size={28} /> Gabung TrengdiGo
              </h2>
              <p className="text-sky-100 text-sm mt-1">Nambah uang jajan sambil kuliah!</p>
            </div>

            <div className="p-6">
              <form onSubmit={handleRegisterDriver} className="space-y-4">
                <div className="space-y-1">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Nama Lengkap</label>
                  <input type="text" value={regForm.name} onChange={(e) => setRegForm({...regForm, name: e.target.value})} className={`w-full p-3 rounded-xl border outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} placeholder="Nama sesuai KTM" required />
                </div>

                <div className="space-y-1">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Email Kampus/Pribadi</label>
                  <input type="email" value={regForm.email} onChange={(e) => setRegForm({...regForm, email: e.target.value})} className={`w-full p-3 rounded-xl border outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} placeholder="email@student.ac.id" required />
                </div>

                <div className="space-y-1">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Nomor WhatsApp</label>
                  <input type="tel" value={regForm.phone} onChange={(e) => setRegForm({...regForm, phone: e.target.value.replace(/[^0-9+]/g, '')})} className={`w-full p-3 rounded-xl border outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} placeholder="08xxxxxxxxxx" required />
                  {regForm.phone && !/^(08|\+628)[0-9]{8,11}$/.test(regForm.phone) && (
                    <p className="text-[10px] text-red-500 font-bold flex items-center gap-1">
                      <AlertCircle size={12} /> Format tidak valid (08... / +628...)
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Jenis Armada & Plat Nomor</label>
                  
                  {/* Motor */}
                  <div className={`p-2.5 rounded-xl border transition-all shadow-sm ${regForm.vehicles.motor.active ? 'border-green-500 bg-white ring-1 ring-green-500 dark:bg-slate-800' : 'border-gray-200 bg-white dark:bg-slate-800 dark:border-slate-700'}`}>
                    <label className="flex items-center gap-3 mb-1 cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={regForm.vehicles.motor.active} 
                        onChange={e => setRegForm({...regForm, vehicles: {...regForm.vehicles, motor: {...regForm.vehicles.motor, active: e.target.checked}}})} 
                        className="w-4 h-4 text-green-600 rounded focus:ring-green-500 accent-green-600" 
                      />
                      <span className={`font-bold text-sm ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Motor</span>
                    </label>
                    {regForm.vehicles.motor.active && (
                      <input 
                        type="text" 
                        placeholder="Plat Nomor Motor (P 1234 AB)" 
                        value={regForm.vehicles.motor.plate} 
                        onChange={e => setRegForm({...regForm, vehicles: {...regForm.vehicles, motor: {...regForm.vehicles.motor, plate: e.target.value.toUpperCase()}}})} 
                        className={`w-full py-1.5 px-3 rounded-lg border text-xs mt-1 ${isDarkMode ? 'bg-slate-900 border-slate-600 text-white' : 'bg-white border-gray-300 text-gray-800'}`} 
                      />
                    )}
                  </div>

                  {/* Mobil */}
                  <div className={`p-2.5 rounded-xl border transition-all shadow-sm ${regForm.vehicles.mobil.active ? 'border-green-500 bg-white ring-1 ring-green-500 dark:bg-slate-800' : 'border-gray-200 bg-white dark:bg-slate-800 dark:border-slate-700'}`}>
                    <label className="flex items-center gap-3 mb-1 cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={regForm.vehicles.mobil.active} 
                        onChange={e => setRegForm({...regForm, vehicles: {...regForm.vehicles, mobil: {...regForm.vehicles.mobil, active: e.target.checked}}})} 
                        className="w-4 h-4 text-green-600 rounded focus:ring-green-500 accent-green-600" 
                      />
                      <span className={`font-bold text-sm ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Mobil</span>
                    </label>
                    {regForm.vehicles.mobil.active && (
                      <input 
                        type="text" 
                        placeholder="Plat Nomor Mobil (P 1234 AB)" 
                        value={regForm.vehicles.mobil.plate} 
                        onChange={e => setRegForm({...regForm, vehicles: {...regForm.vehicles, mobil: {...regForm.vehicles.mobil, plate: e.target.value.toUpperCase()}}})} 
                        className={`w-full py-1.5 px-3 rounded-lg border text-xs mt-1 ${isDarkMode ? 'bg-slate-900 border-slate-600 text-white' : 'bg-white border-gray-300 text-gray-800'}`} 
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Layanan yang Diambil</label>
                  <div className="space-y-2 pt-2">
                    <label className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all shadow-sm ${regForm.services.niagaGo ? 'border-green-500 bg-white ring-1 ring-green-500 dark:bg-slate-800' : 'border-gray-200 bg-white dark:bg-slate-800 dark:border-slate-700'}`}>
                      <input 
                        type="checkbox" 
                        checked={regForm.services.niagaGo}
                        onChange={(e) => setRegForm({...regForm, services: {...regForm.services, niagaGo: e.target.checked}})}
                        className="w-4 h-4 text-green-600 rounded focus:ring-green-500 accent-green-600"
                      />
                      <span className={`font-medium text-sm ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Trengdi Go (Antar Penumpang)</span>
                    </label>
                    <label className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all shadow-sm ${regForm.services.niagaFood ? 'border-green-500 bg-white ring-1 ring-green-500 dark:bg-slate-800' : 'border-gray-200 bg-white dark:bg-slate-800 dark:border-slate-700'}`}>
                      <input 
                        type="checkbox" 
                        checked={regForm.services.niagaFood}
                        onChange={(e) => setRegForm({...regForm, services: {...regForm.services, niagaFood: e.target.checked}})}
                        className="w-4 h-4 text-green-600 rounded focus:ring-green-500 accent-green-600"
                      />
                      <span className={`font-medium text-sm ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Trengdi Food (Antar Makanan)</span>
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Upload Foto KTM</label>
                  <div className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${isDarkMode ? 'border-slate-600 hover:border-sky-500 bg-slate-700/50' : 'border-sky-200 hover:border-sky-500 bg-sky-50'}`}>
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setKtmFile(e.target.files[0])} className="hidden" id="ktm-upload" />
                    <label htmlFor="ktm-upload" className="cursor-pointer w-full flex flex-col items-center">
                      {ktmFile ? (
                        <div className="flex items-center gap-2 text-sky-600 font-bold"><CheckSquare size={24} /> {ktmFile.name}</div>
                      ) : (
                        <><ImageIcon size={32} className="text-sky-500 mb-2" /><span className="text-sm text-gray-500">Klik untuk upload foto KTM</span></>
                      )}
                    </label>
                  </div>
                </div>

                <button type="submit" disabled={isRegistering || (regForm.phone && !/^(08|\+628)[0-9]{8,11}$/.test(regForm.phone))} className="w-full py-3.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl shadow-lg shadow-sky-200 transition-all mt-4 flex justify-center items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                  {isRegistering ? 'Mengirim Data...' : 'Kirim Pendaftaran 🚀'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen p-4 pb-24 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-gray-50 text-gray-800'}`}>
      <div className="max-w-md mx-auto">
        
        {/* Header Section */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="flex min-w-0 items-center gap-2 text-xl font-bold sm:text-2xl">
              <Bike className="shrink-0 text-sky-500" size={26} />
              <span className="bg-gradient-to-r from-sky-500 to-blue-600 bg-clip-text text-transparent">TrengdiGo</span>
            </h1>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${isDriverMode ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${isDriverMode ? 'bg-sky-500' : 'bg-slate-400'}`} />
              {isDriverMode ? 'Mode Driver' : 'Mode Pelanggan'}
            </span>
          </div>
          
          <div className="flex w-full shrink-0 items-center justify-end gap-1.5 sm:w-auto">
            {/* Performa Driver atau Penumpang */}
            <button
              onClick={() => setViewMode('performa')}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-bold transition-all shadow-sm ${
                isDarkMode
                  ? 'bg-slate-800 text-yellow-400 border border-slate-700 hover:bg-slate-700'
                  : 'bg-white text-yellow-600 border border-yellow-200 hover:bg-yellow-50'
              }`}
              title={`Buka Performa ${isDriverMode ? 'Driver' : 'Penumpang'}`}
            >
              <Award size={15} className="text-yellow-500" />
              <span>Performa</span>
            </button>

            {/* Toggle Role Button (Hanya jika user adalah Driver) */}
            {userProfile?.role === 'driver' ? (
              <button 
                onClick={handleToggleDriverMode}
                aria-pressed={isDriverMode}
                title={isDriverMode ? 'Pindah ke mode pelanggan' : 'Masuk ke mode driver'}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition-all ${isDriverMode ? 'bg-sky-500 text-white border-sky-500 shadow-md shadow-sky-500/20' : (isDarkMode ? 'border-slate-600 text-gray-400' : 'border-gray-300 text-gray-500 hover:bg-gray-100')}`}
              >
                {isDriverMode ? 'Masuk Mode Pelanggan' : 'Masuk Mode Driver'}
              </button>
            ) : (
            // Tombol Daftar Driver
            latestReg?.status === 'approved' ? (
              <button 
                onClick={handleToggleDriverMode}
                aria-pressed={isDriverMode}
                title={isDriverMode ? 'Pindah ke mode pelanggan' : 'Masuk ke mode driver'}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition-all ${isDarkMode ? 'border-slate-600 text-gray-400' : 'border-gray-300 text-gray-500 hover:bg-gray-100'}`}
              >
                {isDriverMode ? 'Masuk Mode Pelanggan' : 'Masuk Mode Driver'}
              </button>
            ) :
            latestReg?.status === 'pending' ? (
              <button 
                disabled
                className="text-xs px-4 py-2 rounded-full font-bold border border-yellow-500 text-yellow-600 bg-yellow-50 cursor-not-allowed"
              >
                Menunggu Verifikasi
              </button>
            ) : (
            <button 
              onClick={() => {
                if (latestReg?.status === 'rejected') Swal.fire('Pendaftaran Ditolak', `Alasan: ${latestReg.rejectionReason}. Silakan perbaiki data.`, 'info');
                setViewMode('register');
              }}
              className="rounded-full border border-sky-500 px-3 py-1.5 text-[11px] font-bold text-sky-600 transition-all hover:bg-sky-50"
            >
              {latestReg?.status === 'rejected' ? 'Daftar Ulang' : 'Daftar Driver'}
            </button>
            )
          )}
          </div>
        </div>

        {/* --- DRIVER DASHBOARD (SALDO & WITHDRAW) --- */}
        {isDriverMode && (
          <div className="mb-6">
            {/* Service Toggle */}
            <div className={`mb-3 flex gap-1 rounded-lg border p-1 shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
              <button
                onClick={() => setDriverService('ojek')}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  driverService === 'ojek' ? (isDarkMode ? 'bg-sky-900/50 text-sky-300' : 'bg-sky-100 text-sky-600') : (isDarkMode ? 'text-gray-400 hover:bg-slate-700' : 'text-gray-500 hover:bg-gray-50')
                }`}
              >
                {activeVehicle === 'mobil' ? <Car size={14} /> : <Bike size={14} />}
                Ojek <span className="text-[10px] font-medium opacity-75">({activeVehicle === 'mobil' ? 'Mobil' : 'Motor'})</span>
              </button>
              <button
                onClick={() => setDriverService('food')}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  driverService === 'food' ? (isDarkMode ? 'bg-green-900/50 text-green-300' : 'bg-green-100 text-green-600') : (isDarkMode ? 'text-gray-400 hover:bg-slate-700' : 'text-gray-500 hover:bg-gray-50')
                }`}
              >
                <Utensils size={14} /> Food
              </button>
            </div>
            <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-700 text-white shadow-lg">
            <div className="flex justify-between items-center mb-4">
              <div>
                <p className="text-sky-100 text-xs font-medium">Saldo Trengdi (Virtual)</p>
                <h2 className="text-2xl font-bold tabular-nums [overflow-wrap:anywhere]">{formatRupiah(userProfile?.balance || 0)}</h2>
              </div>
              <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                <Wallet size={24} className="text-white" />
              </div>
            </div>

            <div className="mb-3 rounded-xl border border-white/20 bg-white/10 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-medium text-sky-100">Dana sedang diproses</p>
                <p className="text-lg font-extrabold tabular-nums">{formatRupiah(pendingDriverWithdrawalTotal)}</p>
                </div>
                <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold">{driverWithdrawals.filter(item => ['pending', 'processing'].includes(item.status)).length} pengajuan</span>
              </div>
            </div>
            
            {!showWithdraw ? (
              <button onClick={() => {
                if (Number(userProfile?.balance || 0) <= 0) {
                  Swal.fire('Saldo masih kosong', 'Saldo Trengdi Go kamu belum tersedia untuk ditarik.', 'info');
                  return;
                }
                if (availableForWithdrawal <= 0) {
                  Swal.fire('Saldo sedang diproses', 'Semua saldo kamu saat ini masih berada di antrean penarikan.', 'info');
                  return;
                }
                setWithdrawData({ bank: '', number: '', name: '', amount: '' });
                setShowWithdraw(true);
              }} className="w-full py-2 bg-white text-sky-700 font-bold rounded-xl text-sm hover:bg-sky-50 transition-colors">
                Tarik Saldo (Cash Out)
              </button>
            ) : (
              <form onSubmit={handleWithdraw} className="bg-white/10 p-3 rounded-xl space-y-3 animate-in fade-in slide-in-from-top-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">Ajukan tarik saldo</p>
                  <button type="button" aria-label="Tutup form tarik saldo" onClick={() => setShowWithdraw(false)} className="rounded-full p-1 hover:bg-white/15"><X size={16} /></button>
                </div>
                <p className="text-[11px] text-sky-100">Saldo saat ini: <b>{formatRupiah(currentDriverBalance)}</b> · Maksimal pengajuan baru: <b>{formatRupiah(availableForWithdrawal)}</b></p>
                <input placeholder="Nama Bank / E-Wallet" value={withdrawData.bank} onChange={e => setWithdrawData({...withdrawData, bank: e.target.value})} className="w-full p-2.5 rounded-lg text-sm text-gray-800 outline-none" required />
                <input placeholder="Nomor Rekening / E-Wallet" value={withdrawData.number} onChange={e => setWithdrawData({...withdrawData, number: e.target.value})} className="w-full p-2.5 rounded-lg text-sm text-gray-800 outline-none" required />
                <input placeholder="Nama pemilik rekening" value={withdrawData.name} onChange={e => setWithdrawData({...withdrawData, name: e.target.value})} className="w-full p-2.5 rounded-lg text-sm text-gray-800 outline-none" required />
                <div>
                  <label htmlFor="trengdiGoWithdrawAmount" className="mb-1 block text-[11px] font-semibold text-sky-100">Jumlah penarikan</label>
                  <input id="trengdiGoWithdrawAmount" type="number" inputMode="numeric" min="1" max={availableForWithdrawal} step="1" placeholder="Masukkan nominal" value={withdrawData.amount} onChange={e => setWithdrawData({...withdrawData, amount: e.target.value})} className="w-full p-2.5 rounded-lg text-sm text-gray-800 outline-none" required />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setWithdrawData(data => ({ ...data, amount: String(availableForWithdrawal) }))} className="rounded-lg border border-white/40 bg-white/10 py-2 text-xs font-bold text-white hover:bg-white/20">Tarik semua</button>
                  <button type="button" onClick={() => document.getElementById('trengdiGoWithdrawAmount')?.focus()} className="rounded-lg border border-white/40 bg-white/10 py-2 text-xs font-bold text-white hover:bg-white/20">Tarik sebagian</button>
                </div>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => setShowWithdraw(false)} className="flex-1 rounded-lg bg-white/20 py-2.5 text-xs font-bold text-white">Batal</button>
                  <button type="submit" disabled={isWithdrawing} className="flex-1 rounded-lg bg-green-500 py-2.5 text-xs font-bold text-white hover:bg-green-600 disabled:cursor-wait disabled:opacity-70">{isWithdrawing ? 'Memproses...' : 'Tarik saldo'}</button>
                </div>
              </form>
            )}
            <button type="button" onClick={() => setViewMode('withdrawal-history')} className="mt-3 flex w-full items-center justify-between rounded-lg px-1 py-2 text-xs font-bold text-sky-100 hover:text-white">
              <span className="flex items-center gap-2"><Clock size={16} /> Riwayat penarikan</span><ChevronRight size={16} />
            </button>
            </div>
          </div>
        )}

        {/* --- TAMPILAN USER: FORM ORDER --- */}
        {!isDriverMode && (
          <div className={`p-4 rounded-2xl shadow-lg mb-8 ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            {/* Balance Display (Saldo Anda) */}
            <div className={`flex justify-between items-center mb-4 p-3 rounded-xl border ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-sky-50 border-sky-100'}`}>
               <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-600' : 'bg-white'}`}>
                    <Wallet className="text-sky-500" size={20} />
                  </div>
                  <div>
                     <p className={`text-xs ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Saldo Anda</p>
                     <p className={`font-bold text-lg tabular-nums [overflow-wrap:anywhere] ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{formatRupiah(userProfile?.balance || 0)}</p>
                  </div>
               </div>
            </div>

            <h2 className="font-bold text-lg mb-4 flex items-center gap-2"><Navigation size={20} className="text-sky-500"/> Mau kemana hari ini?</h2>
            <form onSubmit={handleCreateOrder} className="space-y-4">
              <SmartOrderLocationInput
                icon={MapPin}
                placeholder="Lokasi Jemput (cth: Gerbang Depan)"
                value={pickup}
                onChangeText={(text) => {
                  setPickup(text);
                  setPickupCoords(null);
                  calculateEstimatedPrice(null, null);
                }}
                onSelectResolved={(resolved) => {
                  const coords = { lat: resolved.lat, lng: resolved.lng };
                  setPickup(resolved.label);
                  setPickupCoords(coords);
                  if (destCoords) calculateEstimatedPrice(coords, destCoords);
                }}
                onOpenMapPicker={() => handleOpenMapPicker('pickup')}
                userLocation={userLocation}
                areaContext={areaContext}
                nearbyRecommendations={nearbyRecommendations}
                isRefreshingArea={isRefreshingArea}
                mapProvider={mapProvider}
                isDarkMode={isDarkMode}
              />
              <SmartOrderLocationInput
                icon={Navigation}
                placeholder="Tujuan (cth: Kost Putri)"
                value={destination}
                onChangeText={(text) => {
                  setDestination(text);
                  setDestCoords(null);
                  calculateEstimatedPrice(null, null);
                }}
                onSelectResolved={(resolved) => {
                  const coords = { lat: resolved.lat, lng: resolved.lng };
                  setDestination(resolved.label);
                  setDestCoords(coords);
                  if (pickupCoords) calculateEstimatedPrice(pickupCoords, coords);
                }}
                onOpenMapPicker={() => handleOpenMapPicker('destination')}
                userLocation={userLocation}
                areaContext={areaContext}
                nearbyRecommendations={nearbyRecommendations}
                isRefreshingArea={isRefreshingArea}
                mapProvider={mapProvider}
                isDarkMode={isDarkMode}
              />
              
              {/* Vehicle Selector */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setVehicleType('motor')}
                  className={`p-2 rounded-xl border flex flex-row justify-center items-center gap-2 transition-all ${vehicleType === 'motor' ? 'bg-sky-50 border-sky-500 text-sky-600 ring-1 ring-sky-500' : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                >
                  <Bike size={20} />
                  <span className="text-xs font-bold">Motor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVehicleType('mobil')}
                  className={`p-2 rounded-xl border flex flex-row justify-center items-center gap-2 transition-all ${vehicleType === 'mobil' ? 'bg-sky-50 border-sky-500 text-sky-600 ring-1 ring-sky-500' : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}
                >
                  <Car size={20} />
                  <span className="text-xs font-bold">Mobil</span>
                </button>
              </div>

              {/* Estimation Info */}
              {isEstimatingRoute && (
                <p className="text-xs text-sky-600 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Menghitung jarak melalui rute jalan...</p>
              )}
              {routeEstimateError && (
                <p role="alert" className="text-xs text-red-500">{routeEstimateError}</p>
              )}
              {estDistance != null && estDuration != null && (
                <div className={`p-3 rounded-xl border ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-sky-50 border-sky-100'}`}>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className={`text-xs ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Jarak rute</p>
                      <p className={`font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{estDistance} km</p>
                    </div>
                    <div className="text-right">
                      <p className={`text-xs ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Estimasi Waktu</p>
                      <p className={`font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{formatDuration(estDuration)}</p>
                    </div>
                  </div>
                  {routeDistanceKm > 30 ? (
                    <p className="mt-3 text-sm font-bold text-amber-600">Tarif rute &gt;30 km perlu dikonfirmasi melalui penawaran driver.</p>
                  ) : (
                    <p className="mt-3 text-sm font-bold text-sky-600">
                      Tarif TrengdiGo: Rp {Number(price || 0).toLocaleString('id-ID')}
                    </p>
                  )}
                  <p className="text-[10px] text-gray-500">Tarif memakai pembulatan jarak ke kilometer penuh berikutnya.</p>
                  <p className="mt-2 text-[10px] text-gray-500">Jarak jalan dihitung oleh OSRM publik; koordinat rute dikirim ke layanan routing.</p>
                </div>
              )}

              <input type="text" placeholder="Catatan (Cth: Jemput Ibu saya, baju kuning...)" value={notes} onChange={(e) => setNotes(e.target.value)} className={`w-full py-2 px-3 rounded-xl border text-sm outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} />
              <button type="submit" disabled={isLoading || isEstimatingRoute || !Number.isFinite(routeDistanceKm)} className="w-full bg-sky-500 hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-sky-500/30">
                {isLoading ? 'Memproses...' : 'Cari Driver Sekarang 🚀'}
              </button>
            </form>
          </div>
        )}

        {/* --- LIST ORDER (DRIVER & USER HISTORY) --- */}
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className={`font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>
              {isDriverMode ? 'Antrian & Riwayat' : 'Riwayat Perjalanan'}
            </h3>
            <button
              onClick={handleClearHistory}
              className="text-xs font-bold text-red-500 hover:text-red-600 flex items-center gap-1 transition-colors"
            >
              <Trash2 size={14}/> Hapus Riwayat {isDriverMode ? 'Driver' : 'Penumpang'}
            </button>
          </div>

          {/* --- TAMPILAN DRIVER: NIAGA FOOD DELIVERY POOL --- */}
          {isDriverMode && driverService === 'food' && (
            foodDeliveries.length === 0 ? (
              <div className="text-center py-10 text-gray-500">
                <Utensils size={48} className="mx-auto mb-2 opacity-20" />
                <p>Belum ada orderan makanan tersedia.</p>
              </div>
            ) : (
              foodDeliveries.map((delivery) => (
                <div key={delivery.id} className={`p-4 rounded-xl border relative overflow-hidden ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                  <div className="flex items-start gap-3 mb-3">
                    <div className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                      <Utensils size={20} className="text-green-500" />
                    </div>
                    <div>
                      <h4 className="font-bold">{delivery.storeName}</h4>
                      <p className="text-xs text-gray-500 flex items-center gap-1"><Clock size={12}/> Slot {delivery.deliverySlot?.split('_')[1]?.replace('-', '–') || new Date(delivery.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} · {delivery.orderIds?.length || 1} pesanan</p>
                    </div>
                  </div>
                  <div className="space-y-2 mb-4">
                    <div className="flex items-center gap-2 text-sm">
                      <MapPin size={16} className="text-red-500" />
                      <span className={isDarkMode ? 'text-gray-300' : 'text-gray-700'}>{delivery.storeLocation}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <Navigation size={16} className="text-blue-500 shrink-0" />
                      <span className={isDarkMode ? 'text-gray-300' : 'text-gray-700'}>{delivery.buyerLocation}</span>
                    </div>
                    {delivery.deliveryPoints?.length > 1 && delivery.deliveryPoints.map((point, index) => (
                      <div key={point.orderId} className={`ml-6 text-xs ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>{index + 1}. {point.buyerName}: {point.buyerLocation}</div>
                    ))}
                    {delivery.itemsSummary && (
                      <p className={`text-xs ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>Menu: {delivery.itemsSummary}</p>
                    )}
                    {delivery.note && (
                      <div className={`rounded-lg border px-2.5 py-2 text-xs ${isDarkMode ? 'border-amber-700/60 bg-amber-900/20 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                        <span className="font-bold">Catatan:</span> {delivery.note}
                      </div>
                    )}
                    {(delivery.buyerLocation || delivery.storeLocation) && (
                      <a
                        href={buildGoogleMapsDirectionsUrl(delivery.pickupLocation || delivery.storeLocation, delivery.deliveryPoints?.length ? delivery.deliveryPoints.map(point => point.deliveryLocation || point.buyerLocation) : [delivery.buyerLocation || delivery.storeLocation])}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${isDarkMode ? 'bg-sky-900/40 text-sky-300 hover:bg-sky-900/60' : 'bg-sky-50 text-sky-700 hover:bg-sky-100'}`}
                      >
                        <Navigation size={13} /> Petunjuk Google Maps
                      </a>
                    )}
                  </div>
                  <div className="flex justify-between items-center pt-3 border-t border-dashed border-gray-300 dark:border-slate-600">
                    <div>
                      <p className="text-xs text-gray-400">Ongkir</p>
                      <div className="font-bold text-lg text-green-500">
                        Rp {(delivery.deliveryFee || 0).toLocaleString('id-ID')}
                      </div>
                    </div>
                    <button 
                      onClick={() => handleTakeFoodDelivery(delivery)}
                      disabled={takingOrderId === delivery.id}
                      className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-2 w-24 h-10 transition-all"
                    >
                      {takingOrderId === delivery.id ? <Loader2 size={16} className="animate-spin"/> : <><Bike size={16} /> Ambil</>}
                    </button>
                  </div>
                </div>
              ))
            )
          )}

          {/* --- TAMPILAN DRIVER: OJEK & USER: HISTORY --- */}
          {!(isDriverMode && driverService === 'food') && (combinedOrders.length === 0 ? (
            <div className="text-center py-10 text-gray-500">
              <Bike size={48} className="mx-auto mb-2 opacity-20" />
              <p>Belum ada orderan nih.</p>
            </div>
          ) : (
            combinedOrders.map((order) => (
              <div key={order.id} className={`p-4 rounded-xl border relative overflow-hidden ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                {/* Status Badge */}
                <div className={`absolute top-0 right-0 px-3 py-1 text-xs font-bold rounded-bl-xl ${
                  order.status === 'pending' ? 'bg-yellow-500/20 text-yellow-600' : 
                  order.status === 'accepted' ? 'bg-blue-500/20 text-blue-600' :
                  order.status === 'accepting' ? 'bg-blue-500/20 text-blue-600' :
                  order.status === 'paid' ? 'bg-purple-500/20 text-purple-600' :
                  order.status === 'verified' ? 'bg-indigo-500/20 text-indigo-600' :
                  order.status === 'ready_for_pickup' ? 'bg-teal-500/20 text-teal-600' :
                  order.status === 'delivering' ? 'bg-cyan-500/20 text-cyan-600' :
                  order.status === 'ongoing' ? 'bg-orange-500/20 text-orange-600' :
                  'bg-green-500/20 text-green-600'
                }`}>
                  {order.status === 'pending' ? 'Mencari Driver...' : 
                   order.status === 'accepted' ? 'Menunggu Pembayaran' :
                   order.status === 'accepting' ? 'Mengunci Penawaran...' :
                   order.status === 'paid' ? 'Verifikasi Admin' :
                   order.status === 'verified' ? (order.paymentMethod === 'saldo' ? 'Sudah Terbayar via Saldo' : 'Siap Jemput') :
                   order.status === 'ready_for_pickup' ? 'Driver OTW Resto' :
                   order.status === 'delivering' ? 'Diantar ke Kamu' :
                   order.status === 'ongoing' ? 'Dalam Perjalanan' :
                   order.status === 'expired' ? 'Kedaluwarsa' :
                   'Selesai'}
                </div>

                <div className="flex items-start gap-3 mb-3">
                  <div className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                    <User size={20} className="text-sky-500" />
                  </div>
                  <div>
                    <h4 className="font-bold">{order.type === 'food' ? (order.buyerName || order.userName) : order.userName}</h4>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs text-gray-500 flex items-center gap-1"><Clock size={12}/> Baru saja</p>
                      {/* Kode Referensi Pesanan untuk Pelacakan Transaksi */}
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400 font-semibold" title="Kode Referensi Pesanan">
                        Ref: #{String(order.id || '').slice(-6).toUpperCase()}
                      </span>
                      {!isDriverMode && order.driverId && (
                        <p className="mt-1 text-[11px] text-gray-500 flex items-center gap-1.5">
                          <Star size={11} className="text-yellow-500" fill="currentColor" />
                          Driver {order.driverRating ? Number(order.driverRating).toFixed(1) : 'Baru'}
                          <span>• {Number(order.driverCompletedTrips) || 0} perjalanan</span>
                        </p>
                      )}
                      {isDriverMode && order.type !== 'food' && (() => {
                        const stats = passengerReviewSummaries[order.userId];
                        return (
                          <p className="mt-1 text-[11px] text-gray-500 flex items-center gap-1.5">
                            <Star size={11} className="text-yellow-500" fill="currentColor" />
                            Penumpang {stats?.average ? stats.average.toFixed(1) : 'Belum ada rating'}
                            {stats?.count > 0 && <span>• {stats.count} ulasan</span>}
                          </p>
                        );
                      })()}
                    </div>
                  </div>
                  {/* Vehicle Icon Badge */}
                  <div className={`ml-auto p-1.5 rounded-lg ${isDarkMode ? 'bg-slate-700 text-gray-300' : 'bg-gray-100 text-gray-600'}`}>
                    {order.vehicleType === 'mobil' ? <Car size={16} /> : <Bike size={16} />}
                  </div>
                </div>

                <div className="space-y-2 mb-4">
                  <div className="flex items-center gap-2 text-sm">
                    <MapPin size={16} className="text-red-500" />
                    <span className={isDarkMode ? 'text-gray-300' : 'text-gray-700'}>{order.type === 'food' ? (order.storeName || 'Restoran') : order.pickup}</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <Navigation size={16} className="text-blue-500" />
                    <span className={isDarkMode ? 'text-gray-300' : 'text-gray-700'}>{order.type === 'food' ? (order.deliveryAddress || 'Lokasi Pembeli') : order.destination}</span>
                  </div>
                  {isDriverMode && order.status === 'pending' && order.type !== 'food' && (
                    (() => {
                      const location = driversLocations[userProfile?.uid];
                      const pickupDistance = order.pickupCoords && location
                        ? L.latLng(location.lat, location.lng).distanceTo(L.latLng(order.pickupCoords.lat, order.pickupCoords.lng)) / 1000
                        : null;
                      const pickupMinutes = pickupDistance == null ? null : Math.max(1, Math.ceil((pickupDistance / 20) * 60));
                      return (
                        <div className="text-xs text-gray-500 pl-6">
                          Jemput: {pickupDistance == null ? 'jarak tidak tersedia' : `${pickupDistance.toFixed(1)} km · sekitar ${pickupMinutes} menit`}
                          {order.distance != null && <span> · Rute penumpang: {order.distance} km</span>}
                        </div>
                      );
                    })()
                  )}
                </div>

                {isDriverMode && order.type !== 'food' &&
                  order.driverId === userProfile?.uid &&
                  ['verified', 'ongoing'].includes(order.status) && (
                    <div className="mb-4 space-y-2">
                      <div className="grid gap-2 sm:grid-cols-2">
                        {order.status === 'ongoing' ? (
                          <>
                            <button
                              onClick={() => handleOpenDriverNavigation(order, 'destination')}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2"
                            >
                              <Navigation size={16} /> Navigasi ke Tujuan
                            </button>
                            <button
                              onClick={() => handleOpenDriverNavigation(order, 'pickup')}
                              className="bg-sky-500 hover:bg-sky-600 text-white px-3 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2"
                            >
                              <MapPin size={16} /> Navigasi ke Penjemputan
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => handleOpenDriverNavigation(order, 'pickup')}
                              className="bg-sky-500 hover:bg-sky-600 text-white px-3 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2"
                            >
                              <MapPin size={16} /> Navigasi ke Penjemputan
                            </button>
                            <button
                              type="button"
                              disabled
                              title="Navigasi ke tujuan tersedia setelah perjalanan dimulai."
                              className="bg-gray-200 dark:bg-slate-700 text-gray-500 px-3 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 cursor-not-allowed"
                            >
                              <Navigation size={16} /> Navigasi ke Tujuan
                            </button>
                          </>
                        )}
                      </div>
                      <button
                        onClick={() => handleSharePickupLocation(order)}
                        className="w-full border border-sky-500 text-sky-600 hover:bg-sky-50 dark:hover:bg-slate-700 px-3 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-2"
                      >
                        <Share2 size={16} /> Bagikan Lokasi Penjemputan
                      </button>
                    </div>
                  )}
                
                <div className="flex items-center gap-2 mb-3 text-xs font-medium text-gray-500 bg-gray-100 dark:bg-slate-700 w-fit px-2 py-1 rounded-lg">
                  <Shield size={12} className="text-green-500" /> Rekber Aman (Admin)
                  {order.paymentMethod === 'saldo' && <span className="text-sky-600 font-bold">• Lunas via Saldo</span>}
                </div>

                {order.type !== 'food' &&
                  order.driverId &&
                  ['accepted', 'paid', 'verified', 'ongoing', 'completed', 'cancelled', 'expired', 'payment_rejected'].includes(order.status) &&
                  (isDriverMode ? order.driverId === (userProfile?.uid || auth.currentUser?.uid) : order.userId === (userProfile?.uid || auth.currentUser?.uid)) && (
                    <button
                      type="button"
                      onClick={() => handleOpenNiagaGoChat(order)}
                      aria-label={`Chat${unreadChatCounts[order.id] ? `, ${unreadChatCounts[order.id]} pesan belum dibaca` : ''}`}
                      className="mb-3 w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95"
                    >
                      <span className="relative inline-flex">
                        <MessageCircle size={16} />
                        {unreadChatCounts[order.id] > 0 && (
                          <span className="absolute -right-3 -top-2 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[9px] leading-[17px] text-center font-black shadow">
                            {unreadChatCounts[order.id] > 99 ? '99+' : unreadChatCounts[order.id]}
                          </span>
                        )}
                      </span>
                      Chat
                    </button>
                  )}

                {/* 0. STATUS PENDING: User Cari Driver */}
                {!isDriverMode && ['pending', 'accepting'].includes(order.status) && order.type !== 'food' && (
                    <div className="flex flex-col gap-3 w-full mb-3">
                        <TrackingMap
                          driverId={null}
                          pickupCoords={order.pickupCoords}
                          status="pending"
                          driversLocations={driversLocations}
                          passengerVehicleType={order.vehicleType}
                          mapProvider={mapProvider}
                          onChangeMapProvider={handleChangeMapProvider}
                          onGoogleMapError={handleGoogleMapError}
                        />
                        {order.status === 'pending' ? (
                          <p className="text-xs text-center text-gray-500 animate-pulse">
                            {order.searchExpiresAt && order.searchExpiresAt <= searchClock
                              ? 'Waktu pencarian habis. Batalkan pesanan lalu coba cari kembali.'
                              : 'Mencari driver di semua jarak. Penawaran berlaku 60 detik.'}
                          </p>
                        ) : (
                          <p className="text-xs text-center text-sky-600">Menyelesaikan persetujuan harga dan pembayaran dengan aman...</p>
                        )}
                    </div>
                )}

                {/* 0.5 STATUS PENDING: List Penawaran Driver (Fitur Killer) */}
                {(() => {
                  const filteredOffers = !isDriverMode && ['pending', 'accepting'].includes(order.status)
                    ? (order.status === 'accepting'
                      ? (order.offers || []).filter((offer) => offer.offerId === order.selectedOfferId || offer.driverId === order.driverId)
                      : getActiveOffers(order, searchClock))
                    : [];

                  return filteredOffers.length > 0 && (
                    <div className="mt-3 border-t pt-3 border-dashed border-gray-200 dark:border-slate-700">
                      <p className="text-xs font-bold mb-2 text-sky-600">⚡ {filteredOffers.length} Penawaran Driver:</p>
                      <div className="space-y-2">
                        {filteredOffers.slice(0, 5).map((offer, idx) => (
                          <OfferCard
                            key={offer.offerId || `${offer.driverId}-${idx}`}
                            offer={offer}
                            expiresAt={getOfferExpiry(offer, order)}
                            isRetry={order.status === 'accepting'}
                            onAccept={() => handleAcceptOffer(order, offer)}
                            onReject={order.status === 'pending' ? () => handleRejectOffer(order, offer) : null}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* User Cancel Button */}
                {!isDriverMode && ['pending', 'accepted'].includes(order.status) && (
                  <div className="flex justify-end mb-2">
                    <button onClick={() => handleCancelOrder(order)} className="text-red-500 hover:text-red-600 text-xs font-bold underline flex items-center gap-1">
                      <X size={12} /> Batalkan Pesanan
                    </button>
                  </div>
                )}

                <div className="flex flex-col items-stretch gap-3 pt-3 border-t border-dashed border-gray-300 dark:border-slate-600">
                  <div className="font-bold text-lg text-sky-500">
                    {Number.isFinite(Number(order.price ?? order.totalPrice))
                      ? `Rp ${Number(order.price ?? order.totalPrice).toLocaleString('id-ID')}`
                      : 'Menunggu konfirmasi tarif'}
                  </div>
                  
                  {/* --- LOGIKA TOMBOL BERDASARKAN STATUS --- */}
                  
                  {/* 1. STATUS PENDING: Driver bisa ambil */}
                  {isDriverMode && order.status === 'pending' && (
                    <button 
                      onClick={() => handleTakeOrder(order)}
                      disabled={takingOrderId === order.id}
                      className="bg-sky-500 hover:bg-sky-600 disabled:opacity-50 disabled:cursor-wait text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2"
                    >
                      {takingOrderId === order.id ? <Loader2 size={16} className="animate-spin" /> : <><Bike size={16} /> Kirim Penawaran</>}
                    </button>
                  )}
                  
                  {/* Driver: Lihat Rute (Jika ada koordinat) */}
                  {isDriverMode && order.status === 'pending' && order.pickupCoords && order.destCoords && (
                    <button 
                      onClick={() => setViewingRouteOrder(order)}
                      className="text-sky-500 hover:text-sky-600 text-xs font-bold underline ml-2"
                    >
                      Lihat Rute
                    </button>
                  )}

                  {/* 2. STATUS ACCEPTED: User Upload Bukti */}
                  {!isDriverMode && order.status === 'accepted' && (
                    <button 
                        onClick={() => handleOpenPayment(order)}
                        className="w-full mt-3 py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-sky-200 transition-all flex items-center justify-center gap-2"
                    >
                        <Wallet size={18} /> Bayar Sekarang
                    </button>
                  )}
                  {isDriverMode && order.status === 'accepted' && (
                    <span className="text-xs text-gray-500 italic">Menunggu user bayar...</span>
                  )}

                  {/* 3. STATUS PAID: Menunggu Admin (Bisa disimulasikan approve di sini untuk dev) */}
                  {order.status === 'paid' && order.type !== 'food' && (
                    <div className="flex flex-col items-end">
                      <span className="text-xs text-orange-500 font-bold flex items-center gap-1"><Clock size={12}/> Verifikasi Admin</span>
                      {/* Tombol Rahasia Dev untuk Approve (Biar flow jalan) */}
                      <button 
                        onClick={() => updateDoc(doc(dbFirestore, 'ojek_orders', order.id), { status: 'verified' })}
                        className="text-[10px] text-gray-400 underline mt-1"
                      >
                        (Dev: Approve)
                      </button>
                    </div>
                  )}

                  {/* 4. STATUS VERIFIED: Driver Jemput & Chat In-App / Kontak Darurat */}
                  {order.status === 'verified' && (
                    <div className="flex flex-col gap-3 w-full">
                      {/* Tampilkan Peta Live Tracking (User & Driver) */}
                      <TrackingMap
                        driverId={order.driverId}
                        pickupCoords={order.pickupCoords}
                        destCoords={order.destCoords}
                        status="verified"
                        driversLocations={driversLocations}
                        mapProvider={mapProvider}
                        onChangeMapProvider={handleChangeMapProvider}
                        onGoogleMapError={handleGoogleMapError}
                      />

                      <div className="flex flex-wrap gap-2 justify-end">
                      <button 
                        type="button"
                        onClick={() => handleEmergencyContact(order, isDriverMode ? 'user' : 'driver')}
                        className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm transition-all"
                        title="Kontak Darurat Bertahap"
                      >
                        <Phone size={16} /> Kontak Darurat
                      </button>
                      {isDriverMode && (
                        <button 
                          onClick={() => handleStartTrip(order.id)}
                          className="bg-sky-500 hover:bg-sky-600 text-white px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-2"
                        >
                          <Bike size={16} /> Mulai
                        </button>
                      )}
                      </div>
                    </div>
                  )}

                  {/* 4.5 STATUS PENGANTARAN MAKANAN (DRIVER) */}
                  {isDriverMode && order.type === 'food' && ['ready_for_pickup', 'delivering', 'completing'].includes(order.status) && (
                    <div className="flex flex-col gap-3 w-full">
                      <div className={`rounded-xl border p-3 space-y-2 text-xs ${isDarkMode ? 'border-slate-700 bg-slate-900/60 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                        {order.storeLocation && (
                          <p className="flex items-start gap-2"><MapPin size={14} className="text-red-500 shrink-0 mt-0.5" /><span><b>Ambil di Resto:</b> {order.storeName ? `${order.storeName} · ` : ''}{order.storeLocation}</span></p>
                        )}
                        {order.deliveryAddress && (
                          <p className="flex items-start gap-2"><Navigation size={14} className="text-sky-500 shrink-0 mt-0.5" /><span><b>Antar ke:</b> {order.deliveryAddress}</span></p>
                        )}
                        {order.note && (
                          <div className={`rounded-lg border px-2.5 py-1.5 ${isDarkMode ? 'border-amber-700/60 bg-amber-900/20 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                            <b>Catatan Pembeli:</b> {order.note}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 justify-end">
                        {(order.status === 'ready_for_pickup' ? order.storeLocation : order.deliveryAddress) && (
                          <a
                            href={order.status === 'ready_for_pickup'
                              ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(formatLocationForMaps(order.pickupLocation, order.storeLocation))}`
                              : buildGoogleMapsDirectionsUrl(order.pickupLocation || order.storeLocation, activeFoodOrders.filter(item => item.batchId && item.batchId === order.batchId).sort((a, b) => (order.batchOrderIds || []).indexOf(a.id) - (order.batchOrderIds || []).indexOf(b.id)).map(item => item.deliveryLocation || item.deliveryAddress))}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5"
                          >
                            <Navigation size={15} /> {order.status === 'ready_for_pickup' ? 'Rute ke Resto' : 'Rute ke Pembeli'}
                          </a>
                        )}
                        <button 
                          type="button"
                          onClick={() => handleEmergencyContact(order, 'user')}
                          className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5"
                        >
                          <Phone size={16} /> Kontak Darurat
                        </button>
                        {order.status === 'ready_for_pickup' && (
                          <button onClick={() => handleUpdateFoodDeliveryStatus(order.id, 'delivering')} className="bg-sky-500 hover:bg-sky-600 text-white px-3 py-2 rounded-lg text-sm font-bold">
                            Mulai Antar
                          </button>
                        )}
                        {['delivering', 'completing'].includes(order.status) && (
                          <button 
                            onClick={() => handleUpdateFoodDeliveryStatus(order.id, 'completed')}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 rounded-lg text-sm font-bold flex items-center gap-2"
                          >
                            <CheckSquare size={16} /> {order.status === 'completing' ? 'Lanjutkan Selesai' : 'Selesai'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 5. STATUS ONGOING: Driver completes after reaching destination */}
                  {order.status === 'ongoing' && (
                    <div className="flex flex-col gap-3 w-full">
                      <TrackingMap
                        driverId={order.driverId}
                        pickupCoords={order.pickupCoords}
                        destCoords={order.destCoords}
                        status="ongoing"
                        driversLocations={driversLocations}
                        mapProvider={mapProvider}
                        onChangeMapProvider={handleChangeMapProvider}
                        onGoogleMapError={handleGoogleMapError}
                      />
                      {isDriverMode ? (() => {
                        const location = driversLocations[userProfile?.uid];
                        const driverCoordinates = normalizeGpsCoordinates(location);
                        const destinationCoordinates = normalizeGpsCoordinates(order.destCoords);
                        const isFresh = location?.updatedAt && Date.now() - Number(location.updatedAt) <= DRIVER_LOCATION_MAX_AGE_MS;
                        const distance = driverCoordinates && destinationCoordinates
                          ? L.latLng(driverCoordinates.lat, driverCoordinates.lng).distanceTo(L.latLng(destinationCoordinates.lat, destinationCoordinates.lng))
                          : null;
                        const canFinish = Boolean(isFresh && distance !== null && distance <= TRIP_COMPLETION_RADIUS_METERS);
                        return (
                          <div className="flex flex-col items-stretch gap-2">
                            <button
                              type="button"
                              onClick={() => handleFinishTrip(order)}
                              disabled={!canFinish}
                              title={canFinish ? 'Selesaikan perjalanan' : 'Tombol aktif saat GPS berada dalam radius 150 meter dari tujuan'}
                              className="w-full bg-green-600 hover:bg-green-700 disabled:bg-slate-400 disabled:hover:bg-slate-400 disabled:cursor-not-allowed text-white px-4 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                            >
                              <CheckSquare size={17} /> {canFinish ? 'Selesaikan Perjalanan' : 'Selesaikan saat Tiba'}
                            </button>
                            {allowRemoteTripCompletionForTesting && (
                              <button
                                type="button"
                                onClick={() => handleFinishTrip(order, { remoteTesting: true })}
                                className="w-full rounded-xl border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-300"
                              >
                                Selesaikan untuk Testing (tanpa GPS)
                              </button>
                            )}
                            <p className="text-[11px] text-center text-gray-500">
                              {distance === null || !isFresh
                                ? 'Aktifkan GPS agar jarak ke tujuan bisa diperiksa.'
                                : canFinish
                                  ? 'Kamu sudah dekat tujuan. Perjalanan siap diselesaikan.'
                                  : 'Tombol aktif dalam jarak 150 m. Jarak saat ini ' + Math.round(distance) + ' m.'}
                            </p>
                          </div>
                        );
                      })() : (
                        <p className="text-xs text-center text-sky-600 bg-sky-50 dark:bg-slate-700/60 rounded-xl p-3">
                          Menunggu driver menyelesaikan perjalanan. Setelah selesai, kamu bisa memberi rating dan komentar.
                        </p>
                      )}
                    </div>
                  )}
                  {/* 6. STATUS COMPLETED */}
                  {['completed', 'cancelled', 'payment_rejected', 'expired'].includes(order.status) && (
                    <div className="flex flex-col gap-2 w-full mt-2 pt-2 border-t border-dashed border-gray-200 dark:border-slate-700">
                      {order.status === 'completed' && isDriverMode && !order.driverRatingSubmitted && (order.userId || order.buyerId) && (
                        <button
                          type="button"
                          onClick={() => promptDriverToRatePassenger(order)}
                          className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Star size={13} className="text-amber-500" fill="currentColor" /> Beri Rating Penumpang
                        </button>
                      )}
                      {order.status === 'completed' && !isDriverMode && !order.passengerRatingSubmitted && order.driverId && (
                        <button
                          type="button"
                          onClick={() => promptPassengerToRateDriver(order)}
                          className="w-full py-2 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Star size={13} className="text-sky-500" fill="currentColor" /> Beri Rating Driver
                        </button>
                      )}
                      <div className="flex justify-between items-center w-full">
                          <span className={`text-xs font-bold flex items-center gap-1 ${order.status === 'completed' ? 'text-green-600' : 'text-red-500'}`}>
                            {order.status === 'completed' ? <Star size={12} fill="currentColor" /> : <X size={12} />} 
                            {order.status === 'completed' ? 'Selesai' : (order.status === 'expired' ? 'Kedaluwarsa' : (order.status === 'payment_rejected' ? 'Ditolak' : 'Dibatalkan'))}
                          </span>
                          <button 
                              onClick={() => handleDeleteSingleHistory(order)}
                              className="p-1.5 text-gray-400 hover:text-red-500 transition-colors rounded-full hover:bg-red-50 dark:hover:bg-red-900/20"
                              title="Hapus Riwayat Ini"
                          >
                              <Trash2 size={14} />
                          </button>
                      </div>
                    </div>
                  )}

                  {/* Fallback Chat untuk status lama */}
                  {!isDriverMode && order.status === 'accepted_legacy' && (
                    <button 
                      type="button"
                      onClick={() => handleEmergencyContact(order, 'driver')}
                      className="bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2"
                    >
                      <Phone size={16} /> Kontak Driver
                    </button>
                  )}
                </div>
              </div>
            ))
          ))}
        </div>
      </div>

      {/* --- MODAL MAP PICKER (PENUMPANG) --- */}
      {mapPickerMode && (() => {
        const pickerInitialCenter =
          (mapPickerMode === 'pickup' ? pickupCoords : destCoords) ||
          userLocation ||
          { lat: -8.172, lng: 113.700 };
        // View kamera untuk init peta (sinkron antar-provider): center
        // terakhir yang dilihat user, bukan koordinat pin mana pun.
        const pickerViewCenter = pickerCameraCenter || pickerSelectedCoords || pickerInitialCenter;
        // SATU pin merah utama = titik terpilih (pickerSelectedCoords).
        // Posisi GPS user (userLocation) hanya titik lingkaran biru kecil.
        // Keduanya marker geografis: pan/zoom kamera tidak mengubahnya;
        // pin merah hanya berpindah dari klik peta, drag pin, pencarian,
        // atau tombol lokasi.
        const currentGpsCoords = normalizeLatLng(userLocation);
        const selectedPointCoords = normalizeLatLng(pickerSelectedCoords);
        const pickerNearby = getActiveNearbyDrivers(
          driversLocations,
          selectedPointCoords || pickerInitialCenter,
          vehicleType
        );
        const pickerGoogleMarkers = [];
        if (selectedPointCoords) {
          pickerGoogleMarkers.push({
            position: selectedPointCoords,
            type: 'red-pin',
            draggable: true,
            onDragEnd: (coords) => handlePickerPinDragged(coords),
            popup: mapPickerMode === 'pickup' ? 'Titik Jemput' : 'Titik Tujuan'
          });
        }
        if (currentGpsCoords) {
          pickerGoogleMarkers.push({
            position: currentGpsCoords,
            type: 'gps-dot',
            popup: 'Lokasi Saat Ini'
          });
        }

        return (
        <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg h-[80vh] rounded-2xl overflow-hidden flex flex-col relative">
            <div className="relative flex-1 min-h-0">
              {mapProvider === MAP_PROVIDERS.GOOGLE ? (
                <NiagaGoGoogleMap
                  center={pickerViewCenter}
                  zoom={pickerZoom}
                  isSatellite={isSatelliteMap}
                  onCenterChange={setPickerCameraCenter}
                  onZoomChange={setPickerZoom}
                  onMapClick={handlePickerMapClick}
                  flyToTarget={pickerFlyTarget}
                  markers={pickerGoogleMarkers}
                  circle={currentGpsCoords && Number.isFinite(Number(userLocation?.accuracy))
                    ? {
                        center: currentGpsCoords,
                        radius: Number(userLocation.accuracy),
                        strokeColor: '#2563eb',
                        strokeOpacity: 0.5,
                        fillColor: '#2563eb',
                        fillOpacity: 0.08
                      }
                    : null}
                  nearbyDrivers={pickerNearby}
                  onError={handleGoogleMapError}
                />
              ) : (
                <MapContainer center={[pickerViewCenter.lat, pickerViewCenter.lng]} zoom={pickerZoom} style={{ height: '100%', width: '100%' }}>
                  <MapLayerControl isSatellite={isSatelliteMap} onToggleSatellite={() => setIsSatelliteMap((prev) => !prev)} />
                  <MapPickerCenter onChange={setPickerCameraCenter} onZoomChange={setPickerZoom} />
                  <MapClickSelector onSelect={handlePickerMapClick} />
                  <AutoLocate />
                  <FlyToLocation target={pickerFlyTarget} />
                  <MyLocationControl onLocateRequest={handleCenterPickerToMyLocation} />
                  {/* Titik biru kecil = posisi GPS user (geografis; hanya
                      berubah dari pembacaan GPS, bukan ikon pin kedua). */}
                  {currentGpsCoords && (
                    <>
                      {/* Lingkaran radius ketidakpastian GPS (accuracy):
                          bila masih besar, titik GPS memang bisa meleset
                          sejauh itu — caranya tunggu fix membaik, klik
                          titik persisnya, atau seret pin merah. */}
                      {Number.isFinite(Number(userLocation?.accuracy)) && (
                        <Circle
                          center={[currentGpsCoords.lat, currentGpsCoords.lng]}
                          radius={Number(userLocation.accuracy)}
                          pathOptions={{ color: '#2563eb', weight: 1, fillColor: '#2563eb', fillOpacity: 0.08 }}
                        />
                      )}
                      <CircleMarker
                        center={[currentGpsCoords.lat, currentGpsCoords.lng]}
                        radius={7}
                        pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }}
                      >
                        <Popup>Lokasi Saat Ini</Popup>
                      </CircleMarker>
                    </>
                  )}
                  {/* SATU pin merah utama = titik terpilih. Diam saat peta
                      di-pan/di-zoom; berpindah hanya dari klik peta, drag
                      pin ini, hasil pencarian, atau tombol lokasi. */}
                  {selectedPointCoords && (
                    <Marker
                      position={[selectedPointCoords.lat, selectedPointCoords.lng]}
                      icon={redPinIcon}
                      draggable
                      zIndexOffset={1000}
                      eventHandlers={{
                        dragend: (event) => {
                          const latLng = event.target.getLatLng();
                          handlePickerPinDragged({ lat: latLng.lat, lng: latLng.lng });
                        }
                      }}
                    >
                      <Popup>{mapPickerMode === 'pickup' ? 'Titik Jemput' : 'Titik Tujuan'}</Popup>
                    </Marker>
                  )}
                  {/* Scan Driver di Lokasi Pilihan (Visual Feedback) */}
                  {selectedPointCoords && <NearbyDrivers driversLocations={driversLocations} center={selectedPointCoords} />}
                  {selectedPointCoords && <NearbyDrivers driversLocations={driversLocations} center={selectedPointCoords} filterType={vehicleType} />}
                </MapContainer>
              )}

              {/* Smart Search Overlay (Works in both OpenStreetMap & Google Maps) */}
              <SmartMapSearchBar
                userLocation={userLocation}
                mapCenter={pickerViewCenter}
                areaContext={areaContext}
                nearbyRecommendations={nearbyRecommendations}
                isRefreshingArea={isRefreshingArea}
                mapProvider={mapProvider}
                onSelectLocation={(resolved) => {
                  const nextPoint = { lat: resolved.lat, lng: resolved.lng };
                  // Pilihan eksplisit dari pencarian: pin merah pindah ke sini
                  // dan label patokannya ("Nama Tempat — Alamat") dipertahankan.
                  markPickerPointExplicit(nextPoint, resolved.label || null);
                  setPickerCameraCenter(nextPoint);
                  setPickerZoom(16);
                  setPickerFlyTarget({ ...nextPoint, zoom: 16, ts: Date.now() });
                }}
              />

              {/* Mode Switcher (OpenStreetMap / Google Maps) */}
              <div className="absolute bottom-4 left-4 z-[950]">
                <MapModeToggle mapProvider={mapProvider} onChangeProvider={handleChangeMapProvider} />
              </div>

              {mapProvider === MAP_PROVIDERS.GOOGLE && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsSatelliteMap((prev) => !prev)}
                    className="absolute bottom-20 right-4 z-[950] bg-white p-3 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
                    title={isSatelliteMap ? 'Mode Jalan' : 'Mode Satelit'}
                  >
                    {isSatelliteMap ? <Layers size={24} /> : <Globe size={24} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleCenterPickerToMyLocation}
                    className="absolute bottom-6 right-4 z-[950] bg-white p-3 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
                    title="Lokasi Saya"
                  >
                    <Navigation size={24} className="fill-sky-600 text-sky-600" />
                  </button>
                </>
              )}

              {/* Tidak ada pin overlay fixed-center dan tidak ada pin kedua:
                  satu pin merah utama (titik terpilih, bisa di-drag) plus
                  titik lingkaran biru kecil untuk GPS — keduanya marker
                  geografis yang diam di koordinatnya saat peta di-pan. */}
            </div>

            <div className="p-3 border-t bg-white flex flex-col gap-2">
              <button
                onClick={handleUseCurrentLocation}
                disabled={isLocating}
                className={`w-full py-2 bg-white border border-sky-600 text-sky-600 rounded-lg font-bold shadow-sm flex items-center justify-center gap-2 hover:bg-sky-50 transition-all !opacity-100 ${isLocating ? 'cursor-wait' : ''}`}
              >
                {isLocating ? <Loader2 size={16} className="animate-spin" /> : <LocateFixed size={16} />} 
                <span className="text-xs">{isLocating ? 'Mencari Lokasi...' : 'Gunakan Lokasi Saat Ini'}</span>
              </button>
              <div className="flex gap-2">
                <button onClick={() => setMapPickerMode(null)} className="flex-1 py-2 border rounded-lg font-bold text-gray-600 hover:bg-gray-50 text-xs !opacity-100">Batal</button>
                <button onClick={handleConfirmLocation} className="flex-1 py-2 bg-sky-600 text-white rounded-lg font-bold shadow-lg hover:bg-sky-700 text-xs !opacity-100">Konfirmasi Lokasi Ini</button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* --- MODAL LIHAT RUTE (DRIVER) --- */}
      {viewingRouteOrder && (
        <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg h-[60vh] rounded-2xl overflow-hidden flex flex-col relative">
            <div className="absolute top-4 left-4 z-[1000]">
              <MapModeToggle mapProvider={mapProvider} onChangeProvider={handleChangeMapProvider} />
            </div>
            <button onClick={() => setViewingRouteOrder(null)} className="absolute top-4 right-4 z-[1000] bg-white text-gray-800 p-2 rounded-full shadow-lg hover:bg-gray-100"><X size={20}/></button>
            
            {mapProvider === MAP_PROVIDERS.GOOGLE ? (
              <>
                <NiagaGoGoogleMap
                  bounds={[viewingRouteOrder.pickupCoords, viewingRouteOrder.destCoords]}
                  isSatellite={isSatelliteMap}
                  markers={[
                    { position: viewingRouteOrder.pickupCoords, type: 'red-pin', popup: `Titik Jemput: ${viewingRouteOrder.pickup}` },
                    { position: viewingRouteOrder.destCoords, type: 'red-pin', popup: `Tujuan: ${viewingRouteOrder.destination}` }
                  ]}
                  polyline={[viewingRouteOrder.pickupCoords, viewingRouteOrder.destCoords]}
                  onError={handleGoogleMapError}
                />
                <button
                  type="button"
                  onClick={() => setIsSatelliteMap((prev) => !prev)}
                  className="absolute top-16 right-4 z-[1000] bg-white p-2.5 rounded-full shadow-lg text-gray-600 hover:text-sky-600 hover:bg-gray-50 transition-all border border-gray-100"
                  title={isSatelliteMap ? 'Mode Jalan' : 'Mode Satelit'}
                >
                  {isSatelliteMap ? <Layers size={20} /> : <Globe size={20} />}
                </button>
              </>
            ) : (
              <MapContainer 
                bounds={L.latLngBounds([viewingRouteOrder.pickupCoords, viewingRouteOrder.destCoords])} 
                style={{ height: '100%', width: '100%' }}
              >
                <MapLayerControl isSatellite={isSatelliteMap} onToggleSatellite={() => setIsSatelliteMap((prev) => !prev)} />
                
                {/* Marker Jemput — pin merah, ujung bawah tepat pada koordinat */}
                <Marker position={viewingRouteOrder.pickupCoords} icon={redPinIcon}>
                  <Popup>Titik Jemput: {viewingRouteOrder.pickup}</Popup>
                </Marker>

                {/* Marker Tujuan — pin merah, ujung bawah tepat pada koordinat */}
                <Marker position={viewingRouteOrder.destCoords} icon={redPinIcon}>
                  <Popup>Tujuan: {viewingRouteOrder.destination}</Popup>
                </Marker>

                {/* Garis Rute (Lurus) */}
                <Polyline positions={[viewingRouteOrder.pickupCoords, viewingRouteOrder.destCoords]} color="blue" dashArray="10, 10" />
              </MapContainer>
            )}
            
            {/* Route Summary Card (Floating Bottom) */}
            <div className="absolute bottom-6 left-4 right-4 z-[900] bg-white/95 backdrop-blur-md p-4 rounded-2xl shadow-xl border border-gray-100 flex justify-between items-center">
              <div>
                <p className="text-[10px] text-gray-500 font-bold uppercase mb-1 flex items-center gap-1"><Navigation size={10}/> Estimasi Rute</p>
                <div className="flex items-center gap-4">
                    <div><p className="text-xs text-gray-400">Jarak</p><p className="text-sm font-bold text-gray-800">{viewingRouteOrder.distance || '-'} km</p></div>
                    <div className="w-px h-6 bg-gray-200"></div>
                    <div><p className="text-xs text-gray-400">Waktu</p><p className="text-sm font-bold text-sky-600">{formatDuration(viewingRouteOrder.duration)}</p></div>
                </div>
              </div>
              <div className="text-right">
                 <p className="text-xs text-gray-400">Tarif {viewingRouteOrder.vehicleType === 'mobil' ? 'Mobil' : 'Motor'}</p>
                 <p className="text-lg font-bold text-green-600">
                   {viewingRouteOrder.price != null && Number.isFinite(Number(viewingRouteOrder.price))
                     ? `Rp ${Number(viewingRouteOrder.price).toLocaleString('id-ID')}`
                     : 'Perlu konfirmasi'}
                 </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL CHAT NIAGAGO --- */}
      {activeChat && (userProfile?.uid || auth.currentUser?.uid) && (
        <NiagaGoChat
          orderId={activeChat.orderId}
          currentUser={{
            uid: userProfile?.uid || auth.currentUser?.uid,
            displayName: userProfile?.displayName || auth.currentUser?.displayName || 'Pengguna TrengdiGo',
            username: userProfile?.username || '',
            photoURL: userProfile?.photoURL || auth.currentUser?.photoURL || ''
          }}
          partner={activeChat.partner}
          canSend={activeChat.canSend}
          onClose={() => setActiveChat(null)}
        />
      )}

      {paymentModalOpen && selectedOrderForPayment && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className={`w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
                {/* Header */}
                <div className="p-5 border-b dark:border-slate-700 bg-gradient-to-r from-sky-600 to-blue-600 text-white relative">
                    <button onClick={() => setPaymentModalOpen(false)} className="absolute top-4 right-4 p-1 hover:bg-white/20 rounded-full transition-colors"><X size={24}/></button>
                    <h3 className="font-bold text-lg flex items-center gap-2"><Wallet size={20}/> Konfirmasi Pembayaran</h3>
                    <div className="mt-4 flex justify-between items-end">
                        <div>
                            <p className="text-sky-100 text-xs">Total Tagihan</p>
                            <p className="text-3xl font-extrabold">Rp {selectedOrderForPayment.price.toLocaleString('id-ID')}</p>
                        </div>
                        <div className="text-right">
                            <p className="text-sky-100 text-xs">{selectedOrderForPayment.distance} km • {selectedOrderForPayment.vehicleType === 'mobil' ? 'Mobil' : 'Motor'}</p>
                        </div>
                    </div>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto space-y-6">
                    {/* Rute Summary */}
                    <div className={`p-3 rounded-xl border flex items-center gap-3 ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50 border-gray-100'}`}>
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-2 h-2 rounded-full bg-sky-500"></div>
                            <div className="w-0.5 h-6 bg-gray-300 dark:bg-slate-500"></div>
                            <div className="w-2 h-2 rounded-full bg-red-500"></div>
                        </div>
                        <div className="flex-1 text-sm">
                            <p className={`font-bold line-clamp-1 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{selectedOrderForPayment.pickup}</p>
                            <p className="text-xs text-gray-400 my-1">ke</p>
                            <p className={`font-bold line-clamp-1 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{selectedOrderForPayment.destination}</p>
                        </div>
                    </div>

                    {/* QRIS Section */}
                    {adminPaymentInfo && (
                        <div className="text-center space-y-3">
                            <p className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Scan QRIS atau Transfer Bank</p>
                            
                            {adminPaymentInfo.qrisUrl ? (
                                <button 
                                    onClick={() => setShowQrisModal(true)}
                                    className={`w-full py-3 border rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-sky-400 hover:bg-slate-600' : 'bg-white border-gray-200 text-sky-600 hover:bg-sky-50'}`}
                                >
                                    <ImageIcon size={18} /> Lihat QRIS / Detail Pembayaran
                                </button>
                            ) : (
                                <div className="w-48 h-48 mx-auto bg-gray-100 rounded-xl flex items-center justify-center text-gray-400 text-xs">QRIS Tidak Tersedia</div>
                            )}

                            <div className={`p-3 rounded-xl text-sm ${isDarkMode ? 'bg-slate-700 text-gray-300' : 'bg-blue-50 text-blue-800'}`}>
                                <p className="font-bold">{adminPaymentInfo.bankName} - {adminPaymentInfo.bankAccount}</p>
                                <p className="text-xs opacity-80">a.n {adminPaymentInfo.accountHolder}</p>
                                <button onClick={() => navigator.clipboard.writeText(adminPaymentInfo.bankAccount)} className="text-xs underline mt-1 hover:text-blue-600">Salin No. Rekening</button>
                            </div>
                        </div>
                    )}

                    {/* Upload Proof */}
                    <div>
                        <label className={`block text-sm font-bold mb-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Upload Bukti Transfer</label>
                        <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-all relative h-32 ${isDarkMode ? 'border-slate-600 hover:border-sky-500 bg-slate-700/50' : 'border-gray-300 hover:border-sky-500 bg-gray-50'}`}>
                            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePaymentFileChange} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                            {paymentProofPreview ? (
                                <img src={paymentProofPreview} alt="Preview" className="h-full object-contain rounded-lg" />
                            ) : (
                                <><div className="p-3 bg-sky-100 text-sky-600 rounded-full mb-2 dark:bg-sky-900/30 dark:text-sky-400"><Camera size={20} /></div><p className="text-xs text-gray-500">Ketuk untuk ambil foto / upload</p></>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className={`p-5 border-t ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-100 bg-gray-50'}`}>
                    <button onClick={handleSubmitPayment} disabled={isLoading} className="w-full py-3.5 bg-green-500 hover:bg-green-600 text-white font-bold rounded-xl shadow-lg shadow-green-500/30 transition-all flex items-center justify-center gap-2">
                        {isLoading ? <Loader2 size={20} className="animate-spin"/> : <><CheckSquare size={20}/> Konfirmasi Pembayaran</>}
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* --- MODAL QRIS POPUP --- */}
      {showQrisModal && adminPaymentInfo?.qrisUrl && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShowQrisModal(false)}>
            <div className={`p-4 rounded-2xl max-w-sm w-full relative shadow-2xl ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
                <button onClick={() => setShowQrisModal(false)} className={`absolute top-2 right-2 p-1 rounded-full transition-colors ${isDarkMode ? 'bg-slate-700 text-gray-300 hover:bg-slate-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}><X size={20}/></button>
                <h3 className={`text-center font-bold mb-4 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Scan QRIS</h3>
                <div className="bg-white p-2 rounded-xl">
                    <img src={adminPaymentInfo.qrisUrl} alt="QRIS" className="w-full h-auto rounded-lg" />
                </div>
                <div className="mt-4 text-center">
                    <a href={adminPaymentInfo.qrisUrl} download="QRIS_Trengdi.jpg" className="text-sky-500 text-sm font-bold hover:underline flex items-center justify-center gap-1">
                        <Download size={16}/> Download Gambar
                    </a>
                </div>
            </div>
        </div>
      )}

      {withdrawReceipt && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setWithdrawReceipt(null)}>
          <div className="my-auto w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div ref={withdrawReceiptRef} className="relative overflow-hidden rounded-2xl border-t-[7px] border-sky-600 bg-white p-5 text-slate-800 shadow-2xl" style={{ fontFamily: "'Inter', sans-serif" }}>
              <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-sky-50" />
              <div className="relative border-b border-dashed border-slate-200 pb-4 text-center">
                {receiptLogo ? <img src={receiptLogo} alt="Logo Trengdi" className="mx-auto mb-2 h-11 max-w-36 object-contain" /> : <h2 className="mb-1 text-xl font-black tracking-tight text-sky-600">TRENGDI</h2>}
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Trengdi Go · Bukti Penarikan</p>
                <div className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[10px] font-bold text-amber-700"><Clock size={12} /> {withdrawReceipt.status}</div>
              </div>
              <div className="py-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Jumlah penarikan</p>
                <p className="mt-1 text-3xl font-black tracking-tight text-sky-700">{formatRupiah(withdrawReceipt.amount)}</p>
              </div>
              <div className="space-y-3 border-y border-dashed border-slate-200 py-4 text-xs">
                <div className="flex justify-between gap-4"><span className="text-slate-500">Nomor transaksi</span><span className="max-w-[62%] break-all text-right font-mono font-bold">{withdrawReceipt.id}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Waktu pengajuan</span><span className="text-right font-semibold">{new Date(withdrawReceipt.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Tujuan pencairan</span><span className="text-right font-bold">{withdrawReceipt.bank}<br />{withdrawReceipt.number}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Atas nama</span><span className="text-right font-bold">{withdrawReceipt.name}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Saldo tersedia</span><span className="text-right font-bold">{formatRupiah(withdrawReceipt.availableBalance)}</span></div>
              </div>
              <div className="pt-4 text-center">
                <p className="text-[10px] leading-relaxed text-slate-400">Permintaan penarikan sudah dicatat. Dana akan diproses oleh admin sesuai antrean.</p>
                <p className="mt-2 text-[9px] font-bold uppercase tracking-widest text-slate-300">Simpan struk ini sebagai bukti pengajuan</p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={downloadWithdrawReceipt} className="flex items-center justify-center gap-2 rounded-xl bg-white px-3 py-3 text-xs font-bold text-slate-700 shadow-lg transition hover:bg-slate-100"><Download size={16} /> Simpan gambar</button>
              <button onClick={sendWithdrawReceiptToWhatsApp} className="flex items-center justify-center gap-2 rounded-xl bg-green-500 px-3 py-3 text-xs font-bold text-white shadow-lg transition hover:bg-green-600"><MessageCircle size={16} /> Kirim WhatsApp</button>
            </div>
            <button onClick={() => setWithdrawReceipt(null)} className="mt-2 w-full rounded-xl bg-slate-900/80 py-2.5 text-xs font-bold text-white hover:bg-slate-900">Tutup</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NiagaGo;
