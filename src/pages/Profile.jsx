import React, { useState, useEffect } from 'react';
import TrengdiIcon from '../components/TrengdiIcons';
import { ArrowLeft, Camera, Save, User, Mail, Phone, AtSign, ShoppingBag, Moon, Sun, Wallet, PlusCircle, Info, ChevronRight, Store, AlertCircle, Star, Bike, MapPin, Smartphone, Download } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import { auth, db } from '../config/firebase';
import { uploadToCloudinary as uploadCloudinaryFile } from '../utils/cloudinaryUpload';
import { updateProfile, signOut } from 'firebase/auth';
import { ref as dbRef, set, get, update, onValue, query as dbQuery, orderByChild, equalTo } from 'firebase/database';
import Swal from 'sweetalert2';
import { useTheme } from '../context/ThemeContext'; // Import Context
import { addIntegerValues, formatRupiah } from '../utils/formatIdNumber';
import { pwaInstall, isIOSDevice, isStandaloneMode, isInAppBrowser } from '../utils/pwaInstall';

const PHONE_REGEX = /^(08|\+628)[0-9]{8,11}$/;

const normalizePhoneNumber = (value) => {
  const cleanedNumber = value.trim().replace(/[^0-9+]/g, '');
  if (cleanedNumber.startsWith('0062')) return `+${cleanedNumber.slice(2)}`;
  if (cleanedNumber.startsWith('62')) return `+${cleanedNumber}`;
  return cleanedNumber;
};

const Profile = ({ user, onBack, onUpdateUser, onViewHistory, onViewSellerDashboard, onOpenAddress }) => {
  const [showSettings, setShowSettings] = useState(false);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [photoURL, setPhotoURL] = useState(user?.photoURL || '');
  const [imageFile, setImageFile] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [saldo, setSaldo] = useState(0); // State untuk saldo
  const [niagaSaldo, setNiagaSaldo] = useState(0);
  const [sellerBalance, setSellerBalance] = useState(0);
  const [driverMetrics, setDriverMetrics] = useState({ rating: 5, totalTrips: 0, isDriver: false });
  const [passengerMetrics, setPassengerMetrics] = useState({ rating: 5, totalTrips: 0 });
  const [savedAddress, setSavedAddress] = useState(null);
  const [installStatus, setInstallStatus] = useState({
    canInstall: Boolean(pwaInstall.getDeferredPrompt()),
    isInstalled: pwaInstall.getIsStandalone() || pwaInstall.getIsAppInstalled(),
  });
  const { theme, toggleTheme } = useTheme() || { theme: 'light', toggleTheme: () => {} }; // 🛡️ Safety check context
  const isDarkMode = theme === 'dark'; // Helper variable biar kodingan lebih bersih
  const normalizedPhoneNumber = normalizePhoneNumber(phoneNumber);
  const isPhoneNumberValid = !normalizedPhoneNumber || PHONE_REGEX.test(normalizedPhoneNumber);
  // Load data tambahan dari Realtime Database (Real-time Sync)
  useEffect(() => {
    if (user?.uid) {
      const userRef = dbRef(db, `users/${user.uid}`);
      const unsubscribe = onValue(userRef, (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.val();
          if (data.username) setUsername(data.username);
          if (data.phoneNumber) setPhoneNumber(data.phoneNumber);
          
          const nSaldo = data.balance ?? 0;
          const sBalance = data.sellerInfo?.balance ?? 0;
          
          setNiagaSaldo(nSaldo);
          setSellerBalance(sBalance);
          setSaldo(addIntegerValues(nSaldo, sBalance));

          // Metrik Performa Driver & Penumpang
          setDriverMetrics({
            rating: Number(data.driverRating || 5),
            totalTrips: Number(data.totalDriverTrips || 0),
            isDriver: data.role === 'driver'
          });
          setPassengerMetrics({
            rating: Number(data.passengerRating || 5),
            totalTrips: Number(data.totalPassengerTrips || 0)
          });
          if (data.addresses) {
            const addressKeys = Object.keys(data.addresses).sort();
            const latestAddress = data.addresses[addressKeys[addressKeys.length - 1]];
            if (latestAddress) setSavedAddress(latestAddress);
          }
        }
      });
      return () => unsubscribe();
    }
  }, [user?.uid]); // FIX: Dependency changed from [user] to [user?.uid] to prevent memory leak/re-render loop

  const handleImageChange = (e) => {
    if (e.target.files[0]) {
      const file = e.target.files[0];
      setImageFile(file);
      setPhotoURL(URL.createObjectURL(file)); // Preview lokal
    }
  };

  // Sinkronisasi status instalasi PWA secara real-time
  useEffect(() => {
    return pwaInstall.onChange(() => {
      setInstallStatus({
        canInstall: Boolean(pwaInstall.getDeferredPrompt()),
        isInstalled: pwaInstall.getIsStandalone() || pwaInstall.getIsAppInstalled(),
      });
    });
  }, []);

  // Fungsi Jadikan Aplikasi (PWA Install)
  const handleInstallApp = async () => {
    const deferredPrompt = pwaInstall.getDeferredPrompt();
    const isStandalone = pwaInstall.getIsStandalone();
    const isAppInstalled = pwaInstall.getIsAppInstalled();

    if (deferredPrompt) {
      try {
        await pwaInstall.triggerInstall();
        return;
      } catch {
        // Browser dapat menolak prompt yang sudah tidak tersedia.
      }
    }

    if (isIOSDevice() && !isStandalone && !isAppInstalled) {
      // iOS (Safari): panduan 2 langkah via Share menu
      Swal.fire({
        title: 'Cara Install di iPhone/iPad',
        html: `
          <div class="text-left space-y-3 mt-2">
            <div class="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <p class="text-sm font-bold text-blue-800 flex items-center gap-2"><span class="text-lg">1️⃣</span> Tekan ikon <b>Bagikan (Share)</b> di browser Safari (kotak dengan panah ke atas)</p>
            </div>
            <div class="p-3 rounded-xl bg-green-50 border border-green-200">
              <p class="text-sm font-bold text-green-800 flex items-center gap-2"><span class="text-lg">2️⃣</span> Gulir & pilih <b>"Tambah ke Layar Utama"</b> → <b>Tambah</b></p>
            </div>
          </div>
        `,
        icon: 'info',
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#0284c7'
      });
    } else if (isInAppBrowser() && !isAppInstalled) {
      // In-app browser (WhatsApp, Instagram, etc.): panduan buka di Chrome
      Swal.fire({
        title: 'Buka di Chrome / Browser Utama',
        html: `
          <div class="text-left space-y-3 mt-2">
            <p class="text-sm">Anda membuka via browser dalam aplikasi (WhatsApp, Instagram, dsb). Install PWA tidak tersedia di sini.</p>
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p class="text-sm font-bold text-amber-800 flex items-center gap-2"><span class="text-lg">💡</span> Buka link ini di <b>Chrome</b> atau browser utama HP → klik menu <b>⋮</b> → <b>"Install aplikasi"</b> atau <b>"Tambahkan ke layar utama"</b></p>
            </div>
          </div>
        `,
        icon: 'warning',
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#0284c7'
      });
    } else if (isStandalone || isAppInstalled) {
      // Sudah terpasang / mode standalone
      Swal.fire({
        title: 'Aplikasi Sudah Terpasang ✓',
        html: `
          <div class="text-left space-y-2.5 mt-2 text-sm">
            <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
              <p class="font-bold">Trengdi sudah ada di perangkat Anda.</p>
              <p class="mt-1 text-emerald-800">Untuk memasang ulang atau memperbarui secara permanen, hapus (uninstall) aplikasi lama terlebih dahulu lalu install kembali.</p>
            </div>
          </div>
        `,
        icon: 'success',
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#0284c7',
        showConfirmButton: true
      });
    } else {
      // Fallback: prompt otomatis tidak muncul (sering karena app sudah terinstal di perangkat)
      Swal.fire({
        title: 'Aplikasi Sudah Ada?',
        html: `
          <div class="text-left space-y-2.5 mt-2 text-sm">
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <p class="font-bold">Sudah pernah install di perangkat ini?</p>
              <p class="mt-1 text-amber-800">Hapus (uninstall) aplikasi <b>Trengdi</b> yang lama terlebih dahulu agar bisa memasang ulang versi terbaru secara permanen.</p>
            </div>
            <div class="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900">
              <p class="font-bold">Belum terpasang?</p>
              <p class="mt-1 text-sky-800">Klik ikon <b>Install (⊕)</b> di ujung kanan address bar (Chrome/Edge) atau menu <b>⋮ → "Install Trengdi"</b>.</p>
            </div>
          </div>
        `,
        icon: 'info',
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#0284c7'
      });
    }
  };

  // Fungsi Upload ke Cloudinary
  const uploadToCloudinary = async (file) => {
    const secureUrl = await uploadCloudinaryFile(file, 'sobatniaga/profiles');

    // Optimization: Auto-crop (Face detection) & Auto-quality
    // Inject parameter transformasi ke URL
    // Simpan URL persis dari server (tanpa transformasi g_face yang bisa ditolak Cloudinary).
    return secureUrl;
  };

  const handleSave = async (e) => {
    e.preventDefault();

    const savedPhoneNumber = normalizePhoneNumber(phoneNumber);
    if (savedPhoneNumber && !PHONE_REGEX.test(savedPhoneNumber)) {
      Swal.fire('Format Salah', 'Gunakan nomor HP Indonesia yang diawali 08 atau +628.', 'error');
      return;
    }

    try {
      setIsLoading(true);

      // 2. Validasi Keunikan (Pengecekan di Database)
      if (savedPhoneNumber && savedPhoneNumber !== (user?.phoneNumber || '')) {
        const usersRef = dbRef(db, 'users');
        const q = dbQuery(usersRef, orderByChild('phoneNumber'), equalTo(savedPhoneNumber));
        const snapshot = await get(q);
        
        if (snapshot.exists()) {
          const data = snapshot.val();
          const existingUids = Object.keys(data);
          // Jika ada UID lain yang sudah pakai nomor ini
          if (existingUids.some(uid => uid !== user.uid)) {
            throw new Error('Nomor telepon sudah terdaftar pada akun lain!');
          }
        }
      }

      // Paksa selalu string URL murni (bukan objek {url} dari data lama).
      let newPhotoURL = (user.photoURL && typeof user.photoURL === 'object'
        ? user.photoURL.url || ''
        : user.photoURL) || '';

      // 1. Upload Foto ke Cloudinary (jika ada perubahan)
      if (imageFile) {
        try {
          newPhotoURL = await uploadToCloudinary(imageFile);
        } catch (uploadErr) {
          throw new Error(`Gagal upload foto: ${uploadErr.message}`);
        }
      }

      // 2. Update Auth Profile (Nama & Foto di sistem Auth)
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, {
          displayName: displayName,
          photoURL: newPhotoURL
        });
      }

      // 3. Simpan Data Lengkap ke Realtime Database
      // FIX: Sanitasi data agar tidak ada 'undefined' yang bikin error palsu
      const userData = {
        displayName: displayName || '',
        email: user.email || '',
        photoURL: newPhotoURL || '',
        username: username || '',
        phoneNumber: savedPhoneNumber,
        updatedAt: new Date().toISOString()
      };

      await update(dbRef(db, `users/${user.uid}`), userData);

      // 4. Update State di Home biar langsung berubah tanpa refresh
      const updatedUser = {
        ...user,
        displayName,
        photoURL: newPhotoURL,
        phoneNumber: savedPhoneNumber,
      };
      
      onUpdateUser(updatedUser);
      
      // 5. Update Local State (Visual Feedback & Reset)
      setPhotoURL(newPhotoURL);
      setPhoneNumber(savedPhoneNumber);
      setImageFile(null); // Reset input file biar gak upload ulang kalau klik simpan lagi
      
      Swal.fire({
        icon: 'success',
        title: 'Berhasil!',
        text: 'Profil berhasil diperbarui.',
        timer: 1500,
        showConfirmButton: false
      });
    } catch (error) {
      console.error("Error saving profile:", error);
      
      let errorMsg = 'Waduh, koneksi lagi bermasalah nih';
      let iconType = 'error';

      if (error.message.includes('API key')) {
        errorMsg = '⚠️ Kabel Cloudinary Putus, Bro! Cek API Key.';
        iconType = 'warning';
      } else if (error.message) {
        errorMsg = error.message;
      }

      Swal.fire({
        icon: iconType,
        title: 'Gagal!',
        text: errorMsg,
        confirmButtonColor: '#0284c7'
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleTopUpSaldo = () => {
    Swal.fire({
      title: 'Top Up Saldo',
      text: 'Untuk top up saldo, silakan hubungi Admin Trengdi melalui WhatsApp.',
      icon: 'info',
      confirmButtonText: 'Hubungi Admin',
    }).then((result) => { if (result.isConfirmed) window.open('https://wa.me/6289517587498', '_blank'); });
  };

  const handleShowBalanceDetail = () => {
    Swal.fire({
      title: 'Rincian Saldo Utama',
      html: `
        <div class="text-left space-y-3 mt-2">
          <div class="flex justify-between items-center p-3 bg-blue-50 rounded-xl border border-blue-100">
            <div class="flex items-center gap-2">
                <span class="text-lg">🏪</span>
                <span class="text-sm font-bold text-gray-700">Hasil Penjualan</span>
            </div>
            <span class="text-sm font-bold text-blue-600">${formatRupiah(sellerBalance)}</span>
          </div>
          <div class="flex justify-between items-center p-3 bg-green-50 rounded-xl border border-green-100">
            <div class="flex items-center gap-2">
                <span class="text-lg">🛵</span>
                <span class="text-sm font-bold text-gray-700">Saldo Trengdi Go</span>
            </div>
            <span class="text-sm font-bold text-green-600">${formatRupiah(niagaSaldo)}</span>
          </div>
          <div class="border-t border-dashed border-gray-300 pt-3 mt-2 flex justify-between items-center">
            <span class="text-sm font-bold text-gray-800">Total Aset</span>
            <span class="text-xl font-extrabold text-gray-900">${formatRupiah(addIntegerValues(sellerBalance, niagaSaldo))}</span>
          </div>
        </div>
      `,
      confirmButtonText: 'Tutup',
      confirmButtonColor: '#0ea5e9',
      showCloseButton: true
    });
  };

  return (
    <div className="min-h-screen pb-20 transition-colors duration-300 relative" style={{ backgroundColor: 'var(--bg-main)' }}>
      {/* Loading Overlay - Fix Blank Screen Issue */}
      {isLoading && (
        <div className="fixed inset-0 z-[9999] bg-black/20 backdrop-blur-[2px] flex items-center justify-center">
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-2xl flex flex-col items-center animate-in fade-in zoom-in duration-200">
                <Loader2 size={36} className="text-sky-500 animate-spin mb-3" />
                <p className="text-sm font-bold text-gray-700 dark:text-gray-200">Menyimpan...</p>
            </div>
        </div>
      )}

      {/* Header Biru Muda - Konsisten */}
      <div className={`shadow-sm sticky top-0 z-50 border-b transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center gap-4">
          <button onClick={onBack} className={`transition-colors ${isDarkMode ? 'text-gray-300 hover:text-sky-400' : 'text-gray-600 hover:text-sky-600'}`}>
            <ArrowLeft size={24} />
          </button>
          <h1 className={`text-xl font-bold ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Profil Saya</h1>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-4 lg:p-8">
        <div className={`rounded-2xl shadow-sm border overflow-hidden ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
          
          {/* Foto Profil Section */}
          <div className={`flex flex-col items-center justify-center p-6 bg-gradient-to-b ${isDarkMode ? 'from-slate-800 to-slate-900' : 'from-sky-50 to-white'}`}>
            <div className="relative group">
              <div className={`w-24 h-24 rounded-full border-4 shadow-md overflow-hidden ${isDarkMode ? 'border-slate-800 bg-slate-700' : 'border-white bg-gray-200'}`}>
                {photoURL ? (
                  <img src={photoURL} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  <div className={`w-full h-full flex items-center justify-center ${isDarkMode ? 'text-slate-500' : 'text-gray-400'}`}>
                    <User size={36} />
                  </div>
                )}
              </div>
              <label className={`absolute bottom-0 right-0 text-white p-1.5 rounded-full cursor-pointer transition-colors shadow-sm z-10 ${isDarkMode ? 'bg-sky-500 hover:bg-sky-600' : 'bg-sky-600 hover:bg-sky-700'}`}>
                <Camera size={14} />
                <input type="file" className="hidden" accept="image/jpeg,image/png,image/webp" onChange={handleImageChange} />
              </label>
            </div>
            <h2 className={`mt-3 text-lg font-bold ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>{displayName || 'User Trengdi'}</h2>
            <p className={`text-xs ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>{user?.email}</p>

            {/* Metrik Performa: Rating & Jumlah Perjalanan */}
            <div className="flex items-center gap-4 mt-3 pt-3 border-t border-gray-100 dark:border-slate-700/60 w-full max-w-xs justify-center">
              <div className="text-center px-3">
                <p className="text-[10px] uppercase font-bold text-gray-400">Penumpang</p>
                <div className="flex items-center justify-center gap-1 mt-0.5">
                  <Star size={13} className="text-yellow-400 fill-yellow-400" />
                  <span className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{passengerMetrics.rating.toFixed(1)}</span>
                </div>
                <p className="text-[10px] text-gray-500">{passengerMetrics.totalTrips} trip</p>
              </div>
              {driverMetrics.isDriver && (
                <div className="text-center px-3 border-l border-gray-200 dark:border-slate-700">
                  <p className="text-[10px] uppercase font-bold text-sky-500 flex items-center justify-center gap-1"><Bike size={11} /> Driver</p>
                  <div className="flex items-center justify-center gap-1 mt-0.5">
                    <Star size={13} className="text-yellow-400 fill-yellow-400" />
                    <span className={`text-xs font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{driverMetrics.rating.toFixed(1)}</span>
                  </div>
                  <p className="text-[10px] text-gray-500">{driverMetrics.totalTrips} trip</p>
                </div>
              )}
            </div>
          </div>

          {/* Menu Tambahan */}
          <div className={`px-4 pt-4 space-y-3 ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            {/* Saldo Card */}
            <div 
                onClick={handleShowBalanceDetail}
                className={`p-3 rounded-xl border flex items-center justify-between gap-4 cursor-pointer transition-all active:scale-[0.98] ${isDarkMode ? 'bg-slate-700 border-slate-600 hover:bg-slate-600' : 'bg-green-50 border-green-200 hover:bg-green-100'}`}
            >
              <div className="flex items-center gap-3 flex-1 overflow-hidden">
                <div className={`p-2 rounded-lg flex-shrink-0 ${isDarkMode ? 'bg-green-900/50 text-green-300' : 'bg-green-100 text-green-600'}`}><Wallet size={20} /></div>
                <div className="min-w-0">
                  <p className={`text-[10px] font-bold flex items-center gap-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                    Saldo Trengdi <Info size={10} />
                  </p>
                  <p className={`min-w-0 flex-1 text-right text-sm sm:text-base font-bold font-price leading-tight [overflow-wrap:anywhere] ${isDarkMode ? 'text-white' : 'text-gray-800'}`} title={formatRupiah(saldo)}>{formatRupiah(saldo)}</p>
                </div>
              </div>
              <button 
                onClick={(e) => { e.stopPropagation(); handleTopUpSaldo(); }} 
                className={`flex-shrink-0 flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-lg transition-colors ${isDarkMode ? 'bg-sky-500 text-white hover:bg-sky-600' : 'bg-sky-600 text-white hover:bg-sky-700'}`}
              >
                <PlusCircle size={14} /> Top Up
              </button>
            </div>

            {/* Jadikan Aplikasi (Install App) */}
            <button
              type="button"
              onClick={handleInstallApp}
              className={`w-full flex items-center justify-between gap-4 py-3 border rounded-xl px-4 transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600 hover:bg-slate-600' : 'bg-white border-gray-200 hover:bg-gray-50'}`}
            >
              <div className="flex items-center gap-3">
                <Smartphone size={18} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'} />
                <span className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>
                  Jadikan Aplikasi{' '}
                  <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                    installStatus.isInstalled
                      ? (isDarkMode ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-700')
                      : (isDarkMode ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-100 text-sky-700')
                  }`}>
                    {installStatus.isInstalled ? 'Terpasang' : installStatus.canInstall ? 'Siap Install' : 'Install App'}
                  </span>
                </span>
              </div>
              <ChevronRight size={16} className="text-gray-400" />
            </button>

            {/* Dashboard Seller / Mulai Jualan (Baris Menu) */}
            <button onClick={onViewSellerDashboard} className={`w-full py-3 border rounded-xl flex items-center justify-between px-4 transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600 hover:bg-slate-600' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
                <span className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>
                  <TrengdiIcon name="store" size={18} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'}/>
                  {user?.sellerInfo?.isVerifiedSeller ? 'Dashboard Seller' : 'Mulai Jualan (Toko Saya)'}
                </span>
                <ChevronRight size={16} className="text-gray-400" />
            </button>

            <button type="button" onClick={() => setShowSettings(value => !value)} aria-expanded={showSettings}
              className={`w-full py-3 mb-3 border rounded-xl flex items-center justify-between px-4 ${isDarkMode ? 'bg-slate-700 border-slate-600 text-gray-200' : 'bg-white border-gray-200 text-gray-700'}`}>
              <span className="flex items-center gap-2 text-sm font-bold"><TrengdiIcon name="settings" size={18} className="text-sky-500" /> Pengaturan</span>
              <ChevronRight size={16} className={showSettings ? 'rotate-90' : ''} />
            </button>
            {showSettings && <>
            {/* Tombol Dark Mode */}
            <button onClick={toggleTheme} className={`w-full py-3 mb-3 border rounded-xl flex items-center justify-between px-4 transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600 hover:bg-slate-600' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
                <span className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>
                  {theme === 'dark' ? <Moon size={18} className="text-yellow-400"/> : <Sun size={18} className="text-orange-500"/>}
                  Mode Tampilan
                </span>
                <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${isDarkMode ? 'bg-slate-600 text-slate-200' : 'bg-gray-200 text-gray-700'}`}>
                  {theme === 'dark' ? 'Gelap' : 'Terang'}
                </span>
            </button>

            </>}
            <button onClick={onViewHistory} className={`w-full py-3 border rounded-xl flex items-center justify-between px-4 transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600 hover:bg-slate-600' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
                <span className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}><ShoppingBag size={18} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'}/> Riwayat Transaksi</span>
            </button>

            {/* Alamat Pengiriman Utama (tersimpan di profil) */}
            <div className={`w-full py-3 border rounded-xl px-4 ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-white border-gray-200'}`}>
              <div className="flex items-start justify-between gap-3">
                <span className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}><TrengdiIcon name="location" size={18} className={isDarkMode ? 'text-sky-400 shrink-0' : 'text-sky-600 shrink-0'} /> Alamat Pengiriman</span>
                <button type="button" onClick={onOpenAddress} className="text-xs font-bold text-sky-500 shrink-0">{savedAddress ? 'Ubah Alamat' : 'Tambah Alamat'}</button>
              </div>
              {savedAddress ? (
                <div className={`text-xs mt-2 leading-relaxed ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                  <p className="font-bold">{savedAddress.recipientName || user?.displayName}{savedAddress.phoneNumber ? ` • ${savedAddress.phoneNumber}` : ''}</p>
                  <p>{[savedAddress.fullAddress, savedAddress.districtName, savedAddress.cityName, savedAddress.provinceName, savedAddress.postalCode].filter(Boolean).join(', ')}</p>
                  {savedAddress.label && <p className="mt-0.5 opacity-70">Label: {savedAddress.label}</p>}
                </div>
              ) : (
                <p className={`text-xs mt-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Belum ada alamat tersimpan. Tambahkan alamat pengiriman utama agar checkout lebih cepat.</p>
              )}
            </div>
          </div>

          {/* Form Edit Data */}
          <form onSubmit={handleSave} className={`p-4 space-y-4 ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <div className="space-y-2">
              <label className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}><User size={16} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'} /> Nama Lengkap</label>
              <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={`w-full px-4 py-2.5 rounded-xl border outline-none transition-all ${isDarkMode ? 'bg-slate-900 border-slate-600 text-gray-100 focus:border-sky-400 focus:ring-2 focus:ring-sky-900/20' : 'bg-white border-gray-200 text-gray-800 focus:border-sky-500 focus:ring-2 focus:ring-sky-100'}`} placeholder="Nama Lengkap Anda" />
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}><AtSign size={16} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'} /> Username</label>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} className={`w-full px-4 py-2.5 rounded-xl border outline-none transition-all ${isDarkMode ? 'bg-slate-900 border-slate-600 text-gray-100 focus:border-sky-400 focus:ring-2 focus:ring-sky-900/20' : 'bg-white border-gray-200 text-gray-800 focus:border-sky-500 focus:ring-2 focus:ring-sky-100'}`} placeholder="Buat username unik" />
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}><Mail size={16} className="text-gray-400" /> Email</label>
              <input type="email" value={user?.email} disabled className={`w-full px-4 py-2.5 rounded-xl border cursor-not-allowed ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-400' : 'bg-slate-100 border-gray-200 text-slate-500'}`} />
              <p className={`text-xs ml-1 ${isDarkMode ? 'text-slate-500' : 'text-gray-400'}`}>*Email tidak dapat diubah karena terhubung dengan Google.</p>
            </div>

            <div className="space-y-2">
              <label className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}><Phone size={16} className={isDarkMode ? 'text-sky-400' : 'text-sky-600'} /> Nomor HP</label>
              <input 
                type="tel" 
                value={phoneNumber} 
                onChange={(e) => setPhoneNumber(e.target.value.replace(/[^0-9+]/g, ''))} 
                className={`w-full px-4 py-2.5 rounded-xl border outline-none transition-all ${isDarkMode ? 'bg-slate-900 border-slate-600 text-gray-100 focus:border-sky-400 focus:ring-2 focus:ring-sky-900/20' : 'bg-white border-gray-200 text-gray-800 focus:border-sky-500 focus:ring-2 focus:ring-sky-100'}`} 
                placeholder="08xx-xxxx-xxxx" 
              />
              {phoneNumber && !isPhoneNumberValid && (
                <p className="text-[10px] text-red-500 font-bold flex items-center gap-1 animate-pulse">
                  <AlertCircle size={12} /> Format tidak valid! Gunakan 08..., 62..., atau +62...
                </p>
              )}
            </div>

            <div className="pt-4">
              <button 
                type="submit" 
                disabled={isLoading || !isPhoneNumberValid}
                className={`w-full py-3.5 rounded-xl font-bold text-white flex items-center justify-center gap-2 transition-all shadow-lg ${(isLoading || !isPhoneNumberValid) ? (isDarkMode ? 'bg-slate-700 cursor-not-allowed text-gray-500' : 'bg-gray-300 cursor-not-allowed text-gray-500') : (isDarkMode ? 'bg-sky-500 hover:bg-sky-600 shadow-none' : 'bg-sky-600 hover:bg-sky-700 shadow-sky-200')}`}
              >
                {isLoading ? <><Loader2 size={20} className="animate-spin" /> Menyimpan...</> : <><Save size={20} /> Simpan Perubahan</>}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Profile;
