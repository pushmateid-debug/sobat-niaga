import React, { useState, useEffect } from 'react';
import { Trash2, Minus, Plus, ShoppingBag, TicketPercent, ChevronLeft, ChevronRight, MapPin, NotebookPen } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import { db } from '../config/firebase';
import { marketplaceApi } from '../utils/marketplaceApi';
import { useFlashSale } from '../hooks/useFlashSale';
import { getFlashPrice } from '../utils/flashSalePricing';
import { buildBatchKey, getDeliverySlot, getUpcomingDeliverySlots } from '../utils/foodBatching';
import { ref, onValue, remove, update, push, serverTimestamp, get } from 'firebase/database';
import Swal from 'sweetalert2';
import { useTheme } from '../context/ThemeContext';
import { detectMaliciousChatPattern } from '../utils/chatGuard';
import { reportClientSecurityEvent } from '../utils/securityTelemetry';

const SummaryComponent = ({ 
  isDarkMode, 
  promoCode, 
  setPromoCode, 
  handleApplyVoucher, 
  totalItems, 
  totalPrice, 
  appliedVoucher, 
  orderNote, 
  setOrderNote, 
  handleFinalCheckout,
  isNiagaFoodInCart, // Prop baru
  deliveryAddress,    // Prop baru
  setDeliveryAddress,  // Prop baru
  onBackToStep1,
  onGoToAddress,      // Prop baru
  selectedItems,
  foodDeliveryAddress,
  setFoodDeliveryAddress,
  foodCoords,
  setFoodCoords,
  foodDeliverySlot,
  setFoodDeliverySlot,
  foodSlots,
  onUseFoodGps,
  locatingFoodGps
}) => (
  <>
      <h3 className={`font-bold mb-4 ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Ringkasan Belanja</h3>
      
      {/* Promo Code */}
      <div className="flex gap-2 mb-4">
          <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <TicketPercent size={16} className="text-gray-400" />
              </div>
              <input 
                  type="text" 
                  placeholder="Kode Promo" 
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-gray-200 focus:border-indigo-400' : 'border-gray-200 focus:border-indigo-500'}`}
              />
          </div>
          <button onClick={handleApplyVoucher} className={`px-3 py-2 text-white text-sm font-medium rounded-lg ${isDarkMode ? 'bg-slate-600 hover:bg-slate-500' : 'bg-gray-800 hover:bg-gray-900'}`}>
              Pakai
          </button>
      </div>

      {/* Alamat Pengiriman — otomatis dari profil tersimpan, bisa diganti saat checkout */}
      {(
        <div className="mb-4">
          {isNiagaFoodInCart ? (
            <div className={`mb-3 rounded-xl border p-2.5 ${isDarkMode ? 'border-orange-700/50 bg-orange-950/20' : 'border-orange-200 bg-orange-50/60'}`}>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className={`text-xs font-bold flex items-center gap-1 ${isDarkMode ? 'text-orange-300' : 'text-orange-700'}`}><MapPin size={13}/> Alamat Pengantaran Food</label>
                <button type="button" onClick={onUseFoodGps} disabled={locatingFoodGps} className={`text-[10px] font-bold px-2 py-1 rounded-lg ${isDarkMode ? 'bg-sky-900/60 text-sky-300' : 'bg-sky-100 text-sky-700'} disabled:opacity-50`}>
                  {locatingFoodGps ? 'Mencari GPS...' : (foodCoords ? 'Perbarui GPS' : 'Pakai GPS')}
                </button>
              </div>
              <textarea value={foodDeliveryAddress} onChange={(e) => setFoodDeliveryAddress(e.target.value)} placeholder="Alamat Food: patokan, nomor rumah, warna pagar..." className={`w-full px-3 py-2 text-xs border rounded-lg focus:outline-none h-20 resize-none leading-relaxed ${isDarkMode ? 'bg-slate-800 border-slate-600 text-gray-200' : 'bg-white border-orange-200 text-slate-800'}`} />
              <div className="mt-1 flex items-center justify-between text-[10px]">
                <span className={foodCoords ? 'text-emerald-500 font-bold' : 'text-red-500 font-bold'}>{foodCoords ? `Pin aktif (${foodCoords.lat.toFixed(4)}, ${foodCoords.lng.toFixed(4)})` : 'Pin lokasi wajib dipilih'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <input aria-label="Latitude lokasi Food" type="number" step="any" placeholder="Latitude pin" value={foodCoords?.lat ?? ''} onChange={(e) => setFoodCoords(e.target.value === '' ? null : { ...(foodCoords || {}), lat: Number(e.target.value) })} className={`min-w-0 px-2 py-2 text-xs border rounded-lg ${isDarkMode ? 'bg-slate-800 border-slate-600 text-gray-200' : 'bg-white border-orange-200 text-slate-800'}`} />
                <input aria-label="Longitude lokasi Food" type="number" step="any" placeholder="Longitude pin" value={foodCoords?.lng ?? ''} onChange={(e) => setFoodCoords(e.target.value === '' ? null : { ...(foodCoords || {}), lng: Number(e.target.value) })} className={`min-w-0 px-2 py-2 text-xs border rounded-lg ${isDarkMode ? 'bg-slate-800 border-slate-600 text-gray-200' : 'bg-white border-orange-200 text-slate-800'}`} />
              </div>
              <label className={`block mt-2 text-[10px] font-bold ${isDarkMode ? 'text-orange-300' : 'text-orange-700'}`}>Pilih slot pengantaran (30 menit)</label>
              <select value={foodDeliverySlot} onChange={(e) => setFoodDeliverySlot(e.target.value)} className={`w-full mt-1 px-2 py-2 text-xs border rounded-lg ${isDarkMode ? 'bg-slate-800 border-slate-600 text-gray-200' : 'bg-white border-orange-200 text-slate-800'}`}>
                {foodSlots.map((slot) => <option key={slot.value} value={slot.value}>{slot.date}, {slot.label}</option>)}
              </select>
              <p className={`mt-1 text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Terpisah dari alamat profil utama & pengiriman produk.</p>
            </div>
          ) : null}
          <label className={`block text-xs font-bold mb-2 flex items-center gap-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}><MapPin size={14}/> {isNiagaFoodInCart ? 'Alamat Profil Utama (Cadangan)' : 'Alamat Pengiriman'}</label>
          {deliveryAddress ? (
            <>
            <textarea 
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              className={`w-full px-3 py-2 text-xs border rounded-lg focus:outline-none h-20 resize-none leading-relaxed ${isDarkMode ? 'bg-slate-700 border-slate-600 text-gray-200 focus:border-indigo-400' : 'border-gray-200 focus:border-indigo-500'}`}
              required
            />
            <button type="button" onClick={onGoToAddress} className={`mt-1.5 inline-flex items-center gap-1 text-xs font-bold ${isDarkMode ? 'text-sky-400' : 'text-sky-600'}`}><MapPin size={12} /> Ganti Alamat</button>
            </>
          ) : (
            <button 
              onClick={onGoToAddress}
              className={`w-full p-4 border-2 border-dashed rounded-xl text-xs font-bold flex flex-col items-center gap-2 transition-all ${isDarkMode ? 'bg-slate-800 border-slate-700 text-gray-400 hover:border-sky-500 hover:text-sky-400' : 'bg-gray-50 border-gray-200 text-gray-500 hover:border-sky-500 hover:text-sky-600'}`}
            >
              <MapPin size={20} />
              <span>Alamat belum diatur. Klik untuk melengkapi profil.</span>
            </button>
          )}
        </div>
      )}
      <div className="space-y-2 mb-4 text-sm">
          <div className={`flex justify-between ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              <span>Produk Selektif</span>
              <span className={`font-bold ${isDarkMode ? 'text-gray-100' : ''}`}>{totalItems} Barang</span>
          </div>
          <div className={`flex justify-between ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              <span>Total Harga ({totalItems} barang)</span>
              <span className={`font-price font-bold ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(totalPrice || 0).toLocaleString('id-ID')}</span>
          </div>
          <div className={`flex justify-between ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              <span className="flex items-center gap-1"><NotebookPen size={14}/> Catatan</span>
              <div className="w-full max-w-[150px] text-right">
                  <input 
                      type="text" 
                      placeholder="Contoh: Pedas ya.." 
                      value={orderNote}
                      onChange={(e) => setOrderNote(e.target.value)}
                      className={`w-full text-right text-xs border-b focus:border-indigo-500 outline-none bg-transparent ${isDarkMode ? 'border-slate-600' : 'border-gray-300'}`}
                  />
              </div>
          </div>
          <div className={`flex justify-between ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              <span>Ongkos Kirim</span>
              <span className={`font-price font-bold ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>
                Rp {(isNiagaFoodInCart ? 3000 : 0).toLocaleString('id-ID')}
              </span>
          </div>
          <div className={`flex justify-between ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              <span>Total Diskon Barang</span>
              <span className={`${isDarkMode ? 'text-green-400' : 'text-green-600'}`}>-Rp {(appliedVoucher?.amount || 0).toLocaleString('id-ID')}</span>
          </div>
      </div>

      <div className={`border-t pt-4 mb-6 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
          <div className="flex justify-between items-center">
              <span className={`font-bold ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Total Belanja</span>
              <span className={`font-price font-black text-lg tracking-tight ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(totalPrice || 0).toLocaleString('id-ID')}</span>
          </div>
      </div>

      <div className="hidden md:flex gap-3">
          <button 
              onClick={onBackToStep1}
              className={`flex-1 py-3 rounded-xl font-bold border transition-all ${isDarkMode ? 'border-slate-600 text-gray-300 hover:bg-slate-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
              Kembali
          </button>
          <button 
              className={`flex-[2] py-3 rounded-xl font-bold text-white transition-all shadow-lg ${
                  totalItems > 0 
                  ? (isDarkMode ? 'bg-indigo-500 hover:bg-indigo-600 shadow-none' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200') 
                  : (isDarkMode ? 'bg-slate-700 text-gray-500 cursor-not-allowed shadow-none' : 'bg-gray-300 cursor-not-allowed shadow-none')
              }`}
              disabled={totalItems === 0}
              onClick={handleFinalCheckout}
          >
              Beli Sekarang
          </button>
      </div>
  </>
);

const Cart = ({ onBack, user, onCheckout, onGoToAddress }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const [cartItems, setCartItems] = useState([]);
  const [liveProducts, setLiveProducts] = useState({});
  const [serverUnavailableMap, setServerUnavailableMap] = useState({});
  const [checkingOut, setCheckingOut] = useState(false);
  const { event: flashEvent, now: flashNow } = useFlashSale();
  const productIds = [...new Set(cartItems.map(item => item.productId).filter(Boolean))].sort().join('|');
  const cartValidationKey = cartItems.map(item => `${item.id}:${item.productId}:${item.quantity}`).sort().join('|');
  useEffect(() => {
    const ids = productIds ? productIds.split('|') : [];
    const subscriptions = ids.map(id => onValue(ref(db, 'products/' + id), snapshot => {
      setLiveProducts(current => ({ ...current, [id]: snapshot.exists() ? { id, ...snapshot.val() } : null }));
    }));
    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, [productIds]);
  useEffect(() => {
    if (!user?.uid || !cartItems.length) {
      setServerUnavailableMap({});
      return undefined;
    }
    let active = true;
    marketplaceApi('checkCartAvailability', { cartIds: cartItems.map(item => item.id) })
      .then((res) => {
        if (!active) return;
        const map = {};
        (res?.unavailableItems || []).forEach((entry) => {
          if (entry?.cartId) map[entry.cartId] = entry;
        });
        setServerUnavailableMap(map);
      })
      .catch(() => {
        // Fallback ke validasi realtime RTDB jika API sementara tidak terjangkau.
      });
    return () => { active = false; };
  }, [user?.uid, cartValidationKey]);
  const pricedItems = cartItems.map(item => {
    const product = liveProducts[item.productId];
    const loaded = Object.prototype.hasOwnProperty.call(liveProducts, item.productId);
    const serverBlock = serverUnavailableMap[item.id];
    const isSuspended = Boolean(
      serverBlock?.status === 'suspended' ||
      product?.reviewSuspended ||
      product?.moderationStatus === 'suspended'
    );
    const isOutOfStock = Boolean(
      serverBlock?.status === 'out-of-stock' ||
      (loaded && product && Number(product.stock) < Number(item.quantity || 1))
    );
    const unavailable = Boolean(serverBlock) || (loaded && (!product || product.isActive === false || isSuspended || isOutOfStock ||
      (product.moderationStatus && product.moderationStatus !== 'approved')));
    if (unavailable) {
      const unavailableReason = serverBlock?.message ||
        (isSuspended ? 'Produk ditangguhkan (suspended) dan tidak dapat dibeli' :
          isOutOfStock ? 'Stok produk habis atau tidak mencukupi' : 'Produk sedang tidak tersedia');
      return { ...item, unavailable: true, unavailableReason, selected: false };
    }
    if (!product) return item;
    const quote = getFlashPrice(product, flashEvent, flashNow);
    return { ...item, price: quote.price, originalPrice: quote.sale ? quote.basePrice : Number(product.originalPrice) || 0,
      flashQuote: quote, category: product.category, voucherCode: product.voucherCode || '', voucherAmount: product.voucherAmount || 0 };
  });
  const [checkoutStep, setCheckoutStep] = useState(1); // 1: List, 2: Summary
  const [isLoading, setIsLoading] = useState(true);
  const [promoCode, setPromoCode] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState(null);
  const [orderNote, setOrderNote] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(''); // Alamat pengiriman produk utama
  const [foodDeliveryAddress, setFoodDeliveryAddress] = useState(''); // Alamat khusus TrengdiFood
  const [foodCoords, setFoodCoords] = useState(null); // { lat, lng } khusus TrengdiFood
  const [foodSlots] = useState(() => getUpcomingDeliverySlots(new Date(), 12));
  const [foodDeliverySlot, setFoodDeliverySlot] = useState(() => getUpcomingDeliverySlots(new Date(), 12)[0]?.value || getDeliverySlot(new Date()));
  const [locatingFoodGps, setLocatingFoodGps] = useState(false);

  // Fetch cart data from Firebase
  useEffect(() => {
    if (!user?.uid) {
      setIsLoading(false);
      return;
    }

    const cartRef = ref(db, `users/${user.uid}/cart`);
    const unsubscribe = onValue(cartRef, (snapshot) => {
      const data = snapshot.val();
      const loadedItems = data ? Object.keys(data).map(key => ({
        id: key,
        ...data[key],
        selected: data[key].selected !== undefined ? data[key].selected : true,
      })) : [];
      setCartItems(loadedItems.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [user]);

  // --- NEW: AUTO-FILL ADDRESS FROM PROFILE ---
  useEffect(() => {
    if (user?.uid) {
      const addressRef = ref(db, `users/${user.uid}/addresses`);
      get(ref(db, `users/${user.uid}/savedFoodAddress`)).then((snap) => {
        if (snap.exists()) {
          const saved = snap.val() || {};
          if (saved.detail) setFoodDeliveryAddress(saved.detail);
          if (Number.isFinite(Number(saved.lat)) && Number.isFinite(Number(saved.lng))) {
            setFoodCoords({ lat: Number(saved.lat), lng: Number(saved.lng) });
          }
        }
      }).catch(() => {});
      get(addressRef).then((snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.val();
          const keys = Object.keys(data);
          // Ambil alamat terbaru (paling terakhir di-push)
          const lastAddress = data[keys[keys.length - 1]];
          
          if (lastAddress) {
            const formatted = [
              lastAddress.fullAddress,
              lastAddress.districtName,
              lastAddress.cityName,
              lastAddress.provinceName,
              lastAddress.postalCode
            ].filter(Boolean).join(', ');
            setDeliveryAddress(formatted);
          }
        }
      });
    }
  }, [user?.uid]);

  // Handle Select All
  const handleSelectAll = () => {
    const available = pricedItems.filter(item => !item.unavailable);
    const newSelectAll = !(available.length && available.every(item => item.selected));
    const updates = {};
    available.forEach(item => {
      updates[`users/${user.uid}/cart/${item.id}/selected`] = newSelectAll;
    });
    if (Object.keys(updates).length > 0) {
      update(ref(db), updates);
    }
  };

  // Handle Single Select
  const handleSelect = (id, currentSelectedState) => {
    const updates = {};
    updates[`users/${user.uid}/cart/${id}/selected`] = !currentSelectedState;
    update(ref(db), updates);
  };

  // Handle Quantity Change
  const updateQuantity = (id, change) => {
    const item = cartItems.find(i => i.id === id);
    if (!item) return;
    
    const newQuantity = Math.max(1, item.quantity + change);
    if (newQuantity === item.quantity) return;

    const updates = {};
    updates[`users/${user.uid}/cart/${id}/quantity`] = newQuantity;
    update(ref(db), updates);
  };

  // Handle Remove Item
  const removeItem = (id) => {
    remove(ref(db, `users/${user.uid}/cart/${id}`));
  };

  // Handle Clear Cart (Hapus Semua)
  const handleClearCart = () => {
    Swal.fire({
      title: 'Kosongkan Keranjang?',
      text: 'Apakah Anda yakin ingin menghapus semua produk dari keranjang?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Semua',
      cancelButtonText: 'Batal',
      buttonsStyling: false,
      customClass: {
        confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-red-500 hover:bg-red-600 shadow-lg shadow-red-500/30 transition-all !opacity-100',
        cancelButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-all mr-3 !opacity-100'
      }
    }).then((result) => {
      if (result.isConfirmed) {
        remove(ref(db, `users/${user.uid}/cart`));
        Swal.fire({
          icon: 'success',
          title: 'Keranjang Dikosongkan',
          timer: 1500,
          showConfirmButton: false,
          toast: true,
          position: 'top'
        });
      }
    });
  };

  const showInputPatternWarning = (hit, fieldLabel, rawText) => {
    Swal.fire({
      icon: 'warning',
      title: 'Input Ditolak — Pola Berbahaya Terdeteksi',
      html: `Kolom ${fieldLabel} terdeteksi sebagai <b>${hit.label}</b>.<br/>${hit.reason}<br/><span style="font-size:12px;opacity:.75">Input tidak digunakan. Aktivitas ini dicatat di Security Assistant admin.</span>`,
      confirmButtonText: 'Mengerti',
      buttonsStyling: false,
      customClass: {
        popup: `rounded-3xl w-auto p-5 ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
        title: `text-base font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`,
        htmlContainer: `text-sm ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`,
        confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-amber-500 hover:bg-amber-600 shadow-lg transition-all !opacity-100 active:scale-95'
      }
    });
    reportClientSecurityEvent({
      type: `input_pattern_${hit.type}_blocked`,
      severity: hit.severity,
      endpoint: '/cart-checkout',
      evidence: `${fieldLabel}: ${rawText || ''}`.slice(0, 180),
      actionTaken: 'Input ringkasan belanja ditolak + popup peringatan pola serangan',
    });
  };

  const findInputPatternHit = (entries) => {
    for (const [fieldLabel, value] of entries) {
      const hit = detectMaliciousChatPattern(value, 'seller');
      if (hit) return { hit, fieldLabel, value };
    }
    return null;
  };

  // Handle Apply Voucher
  const handleApplyVoucher = () => {
    const promoGuardHit = detectMaliciousChatPattern(promoCode, 'seller');
    if (promoGuardHit) {
      showInputPatternWarning(promoGuardHit, 'Kode Voucher', promoCode);
      return;
    }
    // Cek apakah ada produk di keranjang yang punya kode voucher ini
    const validItem = cartItems?.find(item => item.voucherCode === promoCode && item.selected);
    
    if (validItem) {
      setAppliedVoucher({
        code: promoCode,
        amount: parseInt(validItem.voucherAmount),
        itemId: validItem.id
      });
      Swal.fire({
        icon: 'success',
        title: 'Berhasil!',
        text: `Voucher ${promoCode} berhasil digunakan.`,
        timer: 1500,
        showConfirmButton: false,
        toast: true,
        position: 'top'
      });
    } else {
      Swal.fire({
        icon: 'error',
        title: 'Gagal',
        text: 'Kode voucher tidak valid atau produk belum dicentang.',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });
      setAppliedVoucher(null);
    }
  };

  // Calculate Total
  const isNiagaFoodInCart = pricedItems.some(item => item.selected && item?.category === 'Niaga Food');
  const deliveryFee = isNiagaFoodInCart ? 3000 : 0; // Ongkir flat 3rb jika ada Trengdi Food

  const totalItems = pricedItems.filter(item => item?.selected).reduce((acc, item) => acc + (Number(item?.quantity) || 0), 0);
  let subtotal = pricedItems.filter(item => item?.selected).reduce((acc, item) => acc + (Number(item?.price || 0) * Number(item?.quantity || 0)), 0);
  let totalPrice = totalItems > 0 ? subtotal + deliveryFee : 0;
  
  // Kurangi total dengan voucher jika ada
  if (appliedVoucher && totalItems > 0) {
    // Pastikan item yang punya voucher masih ada dan dipilih
    const isVoucherItemStillValid = cartItems.some(item => item.id === appliedVoucher.itemId && item.selected);
    if (isVoucherItemStillValid) {
      totalPrice -= appliedVoucher.amount;
    }
  }

  const handleUseFoodGps = () => {
    if (!navigator.geolocation) {
      Swal.fire('GPS Tidak Tersedia', 'Browser ini tidak mendukung lokasi otomatis.', 'info');
      return;
    }
    setLocatingFoodGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setFoodCoords({ lat, lng });
        setLocatingFoodGps(false);
        Swal.fire({ icon: 'success', title: 'Titik GPS Tersimpan', text: `Koordinat (${lat.toFixed(5)}, ${lng.toFixed(5)}) siap dipakai driver.`, timer: 2000, showConfirmButton: false });
      },
      () => {
        setLocatingFoodGps(false);
        Swal.fire('Gagal Ambil GPS', 'Izinkan akses lokasi pada browser lalu coba lagi.', 'warning');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleFinalCheckout = async () => {
    if (checkingOut) return;
    const selectedItems = pricedItems.filter(item => item?.selected);
    if (!selectedItems.length) {
      Swal.fire('Keranjang', 'Pilih produk yang masih tersedia.', 'info');
      return;
    }
    const checkoutGuardHit = findInputPatternHit([
      ['Catatan Pesanan', orderNote],
      ['Alamat Pengiriman', deliveryAddress]
    ]);
    if (checkoutGuardHit) {
      showInputPatternWarning(checkoutGuardHit.hit, checkoutGuardHit.fieldLabel, checkoutGuardHit.value);
      return;
    }
    if (selectedItems.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Keranjang Kosong',
        text: 'Pilih minimal satu barang untuk dibeli.',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });
      return;
    }
    if (isNiagaFoodInCart && !foodDeliveryAddress.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Alamat Kosong',
        text: 'Mohon isi alamat pengiriman untuk pesanan Trengdi Food.',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });
      return;
    }
    if (isNiagaFoodInCart && (!Number.isFinite(Number(foodCoords?.lat)) || !Number.isFinite(Number(foodCoords?.lng)))) {
      Swal.fire({ icon: 'warning', title: 'Pin Lokasi Food Belum Dipilih', text: 'Gunakan GPS atau isi koordinat pin pengantaran agar driver mendapat titik yang tepat.' });
      return;
    }

    // --- LAYER PROTEKSI: Cegah beli barang sendiri ---
    const hasMyOwnProduct = selectedItems.some(item => item.sellerId === user.uid);
    if (hasMyOwnProduct) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Checkout',
        text: 'Waduh, lo nggak bisa beli barang dagangan lo sendiri, Bro! Fokus jualan aja yuk.',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-red-600 hover:bg-red-700 shadow-lg shadow-red-500/30 transition-all !opacity-100 active:scale-95'
        }
      });
      return;
    }

    setCheckingOut(true);
    let newOrderRef;
    try {
      const sellerIds = [...new Set(selectedItems.map(item => item.sellerId).filter(Boolean))];
      const hasFoodItem = isNiagaFoodInCart;
      const deliverySlot = hasFoodItem ? foodDeliverySlot : null;
      const batchId = hasFoodItem && sellerIds.length === 1 ? buildBatchKey(sellerIds[0], deliverySlot) : null;
      const resolvedFoodAddress = (foodDeliveryAddress || '').trim();
      const deliveryLocation = hasFoodItem ? {
        detail: resolvedFoodAddress,
        ...(foodCoords ? { lat: foodCoords.lat, lng: foodCoords.lng } : {})
      } : null;
      if (hasFoodItem && resolvedFoodAddress && user?.uid) {
        update(ref(db, 'users/' + user.uid + '/savedFoodAddress'), {
          detail: resolvedFoodAddress, ...(foodCoords || {}), updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
      const response = await marketplaceApi('createOrder', {
        cartIds: selectedItems.map(item => item.id),
        voucherCode: appliedVoucher?.code || '',
        deliveryAddress: hasFoodItem ? resolvedFoodAddress : deliveryAddress,
        note: orderNote || '', expectedTotal: totalPrice,
        deliverySlot, batchId, deliveryLocation, foodDeliveryAddress: resolvedFoodAddress || null
      });
      newOrderRef = { key: response.orderId };
    } catch (error) {
      console.error('Gagal membuat pesanan di Realtime Database:', error);
      Swal.fire('Checkout belum berhasil', error.message || 'Periksa ketersediaan produk dan coba lagi.', 'warning');
      setCheckingOut(false);
      return;
    }

    const involvedSellerIds = [...new Set(selectedItems.map(item => item.sellerId).filter(Boolean))];
    const notifications = involvedSellerIds.map(sellerId => push(ref(db, 'notifications'), {
      recipientId: sellerId, title: 'Pesanan Baru Masuk!',
      message: 'Ada pesanan baru #' + newOrderRef.key.slice(-6) + ' dari ' + (user.displayName || 'pembeli') + '.',
      status: 'unread', createdAt: serverTimestamp(), type: 'info', targetView: 'dashboard-seller'
    }));
    notifications.push(push(ref(db, 'notifications'), {
      recipientId: 'ADMIN_GLOBAL', title: 'Checkout Baru',
      message: 'Checkout baru untuk pesanan #' + newOrderRef.key.slice(-6) + '.',
      status: 'unread', createdAt: serverTimestamp(), type: 'warning'
    }));
    // Pesanan sudah dibuat. Pengiriman notifikasi tidak menahan halaman pembayaran.
    void Promise.allSettled(notifications);

    // Pindah ke halaman pembayaran
    setCheckingOut(false);
    onCheckout(newOrderRef.key);
  };

  // Loading State
  if (isLoading) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
        <Loader2 size={48} className="text-sky-600 animate-spin mb-4" />
        <p className={`${isDarkMode ? 'text-gray-400' : 'text-gray-500'} font-medium`}>Memuat Keranjang...</p>
      </div>
    );
  }

  // Empty State
  if (!cartItems || cartItems.length === 0) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center p-4 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
        <div className={`p-8 rounded-2xl shadow-sm text-center max-w-md w-full border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
            <div className={`w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-6 ${isDarkMode ? 'bg-blue-900/30' : 'bg-blue-50'}`}>
                <ShoppingBag size={48} className={isDarkMode ? 'text-blue-400' : 'text-blue-500'} />
            </div>
            <h2 className={`text-2xl font-bold mb-2 ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Keranjangmu Kosong</h2>
            <p className={`${isDarkMode ? 'text-gray-400' : 'text-gray-500'} mb-8`}>Wah, keranjangmu masih sepi nih. Yuk isi dengan barang-barang impianmu!</p>
            <button
                onClick={onBack}
                className={`w-full text-white py-3 rounded-xl font-bold transition-colors shadow-lg ${isDarkMode ? 'bg-indigo-500 hover:bg-indigo-600 shadow-none' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200'}`}
            >
                Mulai Belanja
            </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen pb-80 lg:pb-6 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
      <div className="max-w-5xl mx-auto p-4 lg:p-6">
        
        {/* Breadcrumbs Header */}
        <div className="flex items-center gap-2 mb-6 overflow-x-auto whitespace-nowrap py-2 scrollbar-hide">
            <button onClick={onBack} className={`p-2 rounded-full ${isDarkMode ? 'hover:bg-slate-800 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}><ChevronLeft size={24}/></button>
            <h1 className={`text-xl font-bold flex items-center gap-2 ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>
                <span className={checkoutStep === 1 ? 'text-sky-600' : 'text-gray-400'}>Keranjang</span>
                <ChevronRight size={16} className="text-gray-300" />
                <span className={checkoutStep === 2 ? 'text-sky-600' : 'text-gray-400'}>Konfirmasi</span>
            </h1>
        </div>

        {checkoutStep === 1 ? (
            /* STEP 1: FULL LIST KERANJANG */
            <div className="space-y-4 animate-in fade-in slide-in-from-left-4 duration-300">
                {/* Info Bar */}
                <div className={`p-4 rounded-2xl flex items-center justify-between border ${isDarkMode ? 'bg-blue-900/20 border-blue-800 text-blue-300' : 'bg-blue-50 border-blue-100 text-blue-700'}`}>
                    <div className="flex items-center gap-2 text-sm font-bold">
                        <ShoppingBag size={18}/>
                        <span>{totalItems} barang terpilih</span>
                    </div>
                    <div className={`text-sm font-bold ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>
                        Total: Rp {(totalPrice || 0).toLocaleString('id-ID')}
                    </div>
                </div>

                {/* Select All Header */}
                <div className={`p-4 rounded-xl shadow-sm border flex items-center justify-between ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <div className="flex items-center gap-3">
                        <input
                            type="checkbox"
                            checked={pricedItems.some(item => !item.unavailable) && pricedItems.filter(item => !item.unavailable).every(item => item.selected)}
                            onChange={handleSelectAll}
                            className={`w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'border-gray-300'}`}
                        />
                        <span className={`font-medium ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Pilih Semua ({cartItems.length})</span>
                    </div>
                    {cartItems.length > 0 && (
                        <button 
                            onClick={handleClearCart}
                            className="text-xs font-bold text-red-500 hover:text-red-600 flex items-center gap-1 transition-colors"
                        >
                            <Trash2 size={14} /> Hapus Semua
                        </button>
                    )}
                </div>

                {/* Items List */}
                {pricedItems.map((item) => (
                    <div key={item.id} className={`p-4 rounded-xl shadow-sm border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                        {/* Store Name */}
                        <div className={`flex items-center gap-2 mb-3 pb-3 border-b ${isDarkMode ? 'border-slate-700' : 'border-gray-50'}`}>
                            <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${isDarkMode ? 'bg-slate-700 text-gray-300' : 'bg-gray-200 text-gray-600'}`}>
                                {item.storeName?.charAt(0) || 'T'}
                            </div>
                            <span className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>{item.storeName || 'Toko'}</span>
                        </div>

                        <div className="flex gap-4">
                            <div className="flex items-center">
                                <input
                                    type="checkbox"
                                    checked={item.selected}
                                    disabled={item.unavailable}
                                    onChange={() => handleSelect(item.id, item.selected)}
                                    className={`w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'border-gray-300'}`}
                                />
                            </div>
                            
                            {/* Product Image */}
                            <div className={`w-20 h-20 rounded-lg overflow-hidden flex-shrink-0 ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                                <img src={item.image || 'https://via.placeholder.com/150'} alt={item.name} className="w-full h-full object-cover" />
                            </div>

                            {/* Product Details */}
                            <div className="flex-1">
                                <h3 className={`text-sm font-medium line-clamp-2 mb-1 ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>{item.name}</h3>
                                {item.unavailable && <p className="mb-2 text-xs font-bold text-red-500">{item.unavailableReason || 'Produk sedang tidak tersedia'}</p>}
                                {item.variant && <p className={`text-xs mb-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Varian: {item.variant}</p>}
                                <div className="flex items-center gap-2 mb-2">
                                    <span className={`font-price font-black tracking-tight ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {parseInt(item.price || 0).toLocaleString('id-ID')}</span>
                                    {item.originalPrice && (
                                        <span className={`font-price text-xs line-through ${isDarkMode ? 'text-gray-500' : 'text-gray-400'}`}>Rp {parseInt(item.originalPrice || 0).toLocaleString('id-ID')}</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Actions (Mobile Friendly Layout) */}
                        <div className={`flex justify-end items-center gap-4 mt-3 pt-3 border-t ${isDarkMode ? 'border-slate-700' : 'border-gray-50'}`}>
                            <button 
                                onClick={() => removeItem(item.id)}
                                className={`transition-colors ${isDarkMode ? 'text-gray-500 hover:text-red-400' : 'text-gray-400 hover:text-red-500'}`}
                            >
                                <Trash2 size={18} />
                            </button>
                            
                            <div className={`flex items-center border rounded-lg ${isDarkMode ? 'border-slate-600' : 'border-gray-200'}`}>
                                <button 
                                    onClick={() => updateQuantity(item.id, -1)}
                                    className={`p-1.5 transition-colors ${item.quantity <= 1 ? (isDarkMode ? 'text-slate-500' : 'text-gray-300') : (isDarkMode ? 'text-gray-300 hover:bg-slate-700' : 'text-gray-600 hover:bg-gray-50')}`}
                                    disabled={item.quantity <= 1}
                                >
                                    <Minus size={16} />
                                </button>
                                <span className={`w-8 text-center text-sm font-medium ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{item.quantity}</span>
                                <button 
                                    onClick={() => updateQuantity(item.id, 1)}
                                    className={`p-1.5 transition-colors ${isDarkMode ? 'text-gray-300 hover:bg-slate-700' : 'text-gray-600 hover:bg-gray-50'}`}
                                >
                                    <Plus size={16} />
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
                
                {/* Bottom Sticky Action Step 1 */}
                <div className={`fixed bottom-0 left-0 right-0 p-4 border-t z-50 transition-colors ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-gray-200 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]'}`}>
                    <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
                        <div className="hidden md:block">
                            <p className="text-xs text-gray-400">Total Harga</p>
                            <p className={`text-lg font-black tracking-tight ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(totalPrice || 0).toLocaleString('id-ID')}</p>
                        </div>
                        <button 
                            onClick={() => setCheckoutStep(2)}
                            disabled={totalItems === 0}
                            className="flex-1 md:flex-none md:px-12 py-3 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl shadow-lg shadow-sky-200 transition-all disabled:opacity-50 disabled:grayscale"
                        >
                            Lanjut ke Ringkasan
                        </button>
                    </div>
                </div>
            </div>
        ) : (
            /* STEP 2: SUMMARY & DETAIL */
            <div className="flex flex-col lg:flex-row gap-6 animate-in fade-in slide-in-from-right-4 duration-300">
                <div className="flex-1 space-y-4">
                    <h3 className={`font-bold px-1 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Produk yang dibeli:</h3>
                    {pricedItems.filter(i => i?.selected).map(item => (
                        <div key={item.id} className={`flex items-center gap-4 p-3 rounded-xl border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                            <img src={item.image} className="w-12 h-12 rounded-lg object-cover" alt="" />
                            <div className="flex-1 min-w-0">
                                <p className={`text-sm font-bold truncate ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{item.name}</p>
                                <p className={`text-xs ${isDarkMode ? 'text-orange-300' : 'text-gray-500'}`}>{item.quantity} x Rp {item.price.toLocaleString('id-ID')}</p>
                            </div>
                            <div className="text-right">
                                <p className={`text-sm font-black tracking-tight ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(item.price * item.quantity).toLocaleString('id-ID')}</p>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="lg:w-96">
                    <div className={`p-5 rounded-2xl shadow-sm border sticky top-24 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                        <SummaryComponent 
                            {...{ 
                                isDarkMode, promoCode, setPromoCode, handleApplyVoucher, 
                                totalItems, totalPrice, appliedVoucher, orderNote, 
                                setOrderNote, handleFinalCheckout, isNiagaFoodInCart, 
                                deliveryAddress, setDeliveryAddress, 
                                foodDeliveryAddress, setFoodDeliveryAddress, foodCoords, setFoodCoords,
                                foodDeliverySlot, setFoodDeliverySlot, foodSlots,
                                onUseFoodGps: handleUseFoodGps, locatingFoodGps,
                                onBackToStep1: () => setCheckoutStep(1),
                                onGoToAddress
                            }} 
                        />
                    </div>
                </div>

                {/* Bottom Sticky Action Step 2 (Mobile Only) */}
                <div className={`md:hidden fixed bottom-0 left-0 right-0 p-4 border-t z-50 transition-colors ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-gray-200 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]'}`}>
                    <div className="max-w-5xl mx-auto flex flex-col gap-3">
                        <div className="flex justify-between items-center">
                            <span className={`text-sm font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Total Belanja</span>
                            <span className={`font-price font-black text-lg tracking-tight ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(totalPrice || 0).toLocaleString('id-ID')}</span>
                        </div>
                        <div className="flex gap-3">
                            <button 
                                onClick={() => setCheckoutStep(1)}
                                className={`flex-1 py-3 rounded-xl font-bold border transition-all ${isDarkMode ? 'border-slate-600 text-gray-300 hover:bg-slate-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                            >
                                Kembali
                            </button>
                            <button 
                                className={`flex-[2] py-3 rounded-xl font-bold text-white transition-all shadow-lg ${
                                    totalItems > 0 
                                    ? (isDarkMode ? 'bg-indigo-500 hover:bg-indigo-600 shadow-none' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200') 
                                    : (isDarkMode ? 'bg-slate-700 text-gray-500 cursor-not-allowed shadow-none' : 'bg-gray-300 cursor-not-allowed shadow-none')
                                }`}
                                disabled={totalItems === 0}
                                onClick={handleFinalCheckout}
                            >
                                Beli Sekarang
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        )}
      </div>
    </div>
  );
};

export default Cart;
