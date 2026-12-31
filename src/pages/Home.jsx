import LoadingIndicator from '../components/LoadingIndicator';
import React, { useState, useEffect, useRef, useMemo, Suspense, useTransition, useCallback } from 'react';
import { Link, useNavigate, useLocation, useParams } from 'react-router-dom';
import { Search, Bell, ShoppingCart, User, Utensils, Sparkles, ShoppingBag, ChevronRight, Wrench, Package, CheckCircle, ArrowLeft, Info, AlertTriangle, XCircle, Trash2, Gamepad2, Instagram, HelpCircle, MessageCircle, Bike, Smartphone, Star, Home as HomeIcon, Store, MapPin, LogOut, LayoutDashboard, Send, ChevronLeft, MoreVertical, Mail, X, Grid, HeartHandshake, PlayCircle, ShieldCheck, ArrowRight } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Autoplay, Pagination, Navigation } from 'swiper/modules';
import Swal from 'sweetalert2';
import 'swiper/css';
import 'swiper/css/navigation';
import 'swiper/css/pagination';
import ProductCard from '../components/ProductCard';
import BottomNavigation from '../components/BottomNavigation';
import TrengdiIcon from '../components/TrengdiIcons';
import { BellRing, Contact } from 'lucide-react';
import { BrandWordmark, FoxMark } from '../components/TrengdiBrand';
import { getFlashPrice } from '../utils/flashSalePricing';
import { ChatLayout } from '../components/ChatLayout'; // Import ChatLayout
import { TopUpModal } from '../components/TopUpModal'; // Import modal baru
import { auth, db, dbFirestore, messaging } from '../config/firebase';
import { ref, onValue, push, update, serverTimestamp, get, child, onChildAdded, query as dbQuery, orderByChild, equalTo, remove } from 'firebase/database';
import { doc, getDoc, collection, query, where, onSnapshot, updateDoc, deleteDoc, orderBy, setDoc } from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { getToken, onMessage } from 'firebase/messaging';
import { useTheme } from '../context/ThemeContext'; // Import Context
import ImageWithFallback from '../components/ImageWithFallback';
import TrengdiRichText, { extractRichTextHeadings } from '../utils/trengdiRichText';
import { DEFAULT_GLOSSARY, mergeGlossary } from '../utils/trengdiGlossary';
import { DEFAULT_INFO_PAGES } from '../utils/defaultInfoPages';

// Lazy Load Pages untuk Optimasi Bundle Size
const TopUp = React.lazy(() => import('./TopUp'));
const FoodOrder = React.lazy(() => import('./FoodOrder'));
const SkinCare = React.lazy(() => import('./SkinCare'));
const Fashion = React.lazy(() => import('./Fashion'));
const Jasa = React.lazy(() => import('./Jasa'));
const Cart = React.lazy(() => import('./Cart'));
const Profile = React.lazy(() => import('./Profile'));
const DashboardSeller = React.lazy(() => import('./DashboardSeller'));
const Address = React.lazy(() => import('./Address'));
const ProductDetail = React.lazy(() => import('./ProductDetail'));
const Payment = React.lazy(() => import('./Payment'));
const TransactionHistory = React.lazy(() => import('./TransactionHistory'));
const AdminDashboard = React.lazy(() => import('./AdminDashboard'));
const StoreProfile = React.lazy(() => import('./StoreProfile'));
const DigitalCenter = React.lazy(() => import('./DigitalCenter'));
const NiagaGo = React.lazy(() => import('./NiagaGo'));
const SearchResults = React.lazy(() => import('./SearchResults'));
const SearchPage = React.lazy(() => import('./SearchPage'));
const AllCategories = React.lazy(() => import('./AllCategories'));
const TrengdiBerbagi = React.lazy(() => import('./TrengdiBerbagi'));

const optimizeCloudinaryImage = (imageData, width) => {
  const rawUrl = typeof imageData === 'object' && imageData !== null ? imageData.url : imageData;
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  if (!rawUrl.includes('res.cloudinary.com') || !rawUrl.includes('/upload/')) return rawUrl;
  if (width) return cloudinaryImageAtWidth(rawUrl, width);
  return rawUrl.replace('/upload/', '/upload/f_auto,q_auto/');
};

const cloudinaryImageAtWidth = (imageUrl, width) => {
  if (typeof imageUrl !== 'string' || !imageUrl.includes('res.cloudinary.com') || !imageUrl.includes('/upload/')) return imageUrl;
  return imageUrl.replace('/upload/', `/upload/c_limit,w_${width},f_auto,q_auto/`);
};

const cloudinaryImageSet = (imageUrl, widths) => widths
  .map(width => `${cloudinaryImageAtWidth(imageUrl, width)} ${width}w`)
  .join(', ');

// Cloudinary can deliver WebP variants without changing stored URLs.
const homeImageUrl = (url, width) => typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes('/upload/')
  ? url.replace('/upload/', `/upload/c_limit,w_${width},f_webp,q_auto/`) : url;
const homeImageSet = (url) => {
  if (homeImageUrl(url, 480) === url) return undefined;
  return [360, 720, 1080].map(width => `${homeImageUrl(url, width)} ${width}w`).join(', ');
};

const getCachedHomeProduct = (product) => ({
  id: product.id,
  name: product.name || '',
  price: product.price || 0,
  originalPrice: product.originalPrice || 0,
  image: product.image || product.mediaUrl || '',
  mediaUrl: product.mediaUrl || product.image || '',
  category: product.category || '',
  sellerId: product.sellerId || '',
  storeName: product.storeName || '',
  storeAddress: product.storeAddress || '',
  location: product.location || '',
  rating: product.rating || '',
  reviewCount: product.reviewCount || 0,
  isRecommended: product.isRecommended,
  reviewSearchWeight: product.reviewSearchWeight,
  reviewRecommendationEligible: product.reviewRecommendationEligible,
  sold: product.sold || product.soldCount || 0,
  stock: product.stock,
  createdAt: product.createdAt,
  isActive: product.isActive,
  moderationStatus: product.moderationStatus,
  sellerFlashSale: product.sellerFlashSale || null,
  flashSaleUsage: product.flashSaleUsage || null,
});

const FlashSaleCountdown = React.memo(({ endTime }) => {
  const getLeft = () => {
    const distance = new Date(endTime).getTime() - Date.now();
    if (!Number.isFinite(distance) || distance <= 0) return '00:00:00';
    const hours = Math.floor(distance / 3600000);
    const minutes = Math.floor((distance % 3600000) / 60000);
    const seconds = Math.floor((distance % 60000) / 1000);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  };
  const [left, setLeft] = useState(getLeft);
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(getLeft()), 1000);
    return () => window.clearInterval(timer);
  }, [endTime]);
  return <p className="text-xs text-sky-100">Berakhir dalam {left}</p>;
});

const ProductCardSkeleton = () => (
  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" aria-hidden="true">
    <div className="aspect-square animate-pulse bg-slate-100" />
    <div className="space-y-2 p-3"><div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" /><div className="h-3 w-2/5 animate-pulse rounded bg-slate-100" /></div>
  </div>
);
const NiagaVideo = React.lazy(() => import('./NiagaVideo'));
const UserPublicProfile = React.lazy(() => import('./UserPublicProfile'));
const SellerInbox = React.lazy(() => import('./SellerInbox'));
const PRODUCTS_CACHE_KEY = 'sobat-niaga:home-products:v2';
const BANNERS_CACHE_KEY = 'sobat-niaga:home-banners:v1';
const FLASH_DEAL_CACHE_KEY = 'sobat-niaga:home-flashdeal:v1';
// Cache auth di memori: bertahan saat Home unmount/remount dalam satu sesi SPA
// (mis. kembali dari halaman detail produk) agar navbar tidak berkedip
// menampilkan tombol Daftar/Login sebelum Firebase Auth selesai restore sesi.
let cachedAuthUser = null;
let cachedAuthResolved = false;

const readCachedProducts = () => {
  try {
    const cached = localStorage.getItem(PRODUCTS_CACHE_KEY);
    const parsed = cached ? JSON.parse(cached) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const readCachedBanners = () => {
  try {
    const cached = localStorage.getItem(BANNERS_CACHE_KEY);
    return cached ? JSON.parse(cached) : {};
  } catch {
    return {};
  }
};

const readCachedFlashDeal = () => {
  try {
    const cached = localStorage.getItem(FLASH_DEAL_CACHE_KEY);
    return cached ? JSON.parse(cached) : null;
  } catch {
    return null;
  }
};

// Swiper owns its slide state so autoplay does not update the catalog.
const HomeBannerSlider = React.memo(({ banners }) => (
          <Swiper
            effect={'slide'}
            modules={[Autoplay, Pagination]}
            grabCursor={true}
            centeredSlides={true}
            loop={banners.length > 2}
            slidesPerView={'auto'}
            speed={800}
            autoplay={{ delay: 3000, disableOnInteraction: false }}
            slideToClickedSlide={true}
            pagination={{ clickable: true, dynamicBullets: true }}
          className="w-full py-1 md:py-8"
          >
            {banners.map((banner, index) => (
            <SwiperSlide key={banner.id} className="!w-[75%] md:!w-[700px] lg:!w-[900px] aspect-[21/9] transition-[transform,opacity] duration-500 [&:not(.swiper-slide-active)]:scale-90 [&:not(.swiper-slide-active)]:opacity-70">
                {banner.link ? (
                  banner.link.startsWith('http') ? (
                    <a 
                      href={banner.link} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="block w-full h-full cursor-pointer"
                    >
                      <img 
                        src={homeImageUrl(banner.image, 720)}
                        srcSet={homeImageSet(banner.image)}
                        sizes="(max-width: 767px) 75vw, 900px"
                        width="900" height="386" 
                        alt={banner.alt} 
                        className="w-full h-full object-cover rounded-xl shadow-2xl border border-white/20 dark:border-slate-600"
                        loading={index === 0 ? "eager" : "lazy"}
                        fetchPriority={index === 0 ? "high" : "auto"}
                        decoding={index === 0 ? "sync" : "async"}
                      />
                    </a>
                  ) : (
                    <Link 
                      to={banner.link}
                      className="block w-full h-full cursor-pointer"
                    >
                      <img 
                        src={homeImageUrl(banner.image, 720)}
                        srcSet={homeImageSet(banner.image)}
                        sizes="(max-width: 767px) 75vw, 900px"
                        width="900" height="386" 
                        alt={banner.alt} 
                        className="w-full h-full object-cover rounded-xl shadow-2xl border border-white/20 dark:border-slate-600"
                        loading={index === 0 ? "eager" : "lazy"}
                        fetchPriority={index === 0 ? "high" : "auto"}
                        decoding={index === 0 ? "sync" : "async"}
                      />
                    </Link>
                  )
                ) : (
                  <img 
                    src={homeImageUrl(banner.image, 720)}
                        srcSet={homeImageSet(banner.image)}
                        sizes="(max-width: 767px) 75vw, 900px"
                        width="900" height="386" 
                    alt={banner.alt} 
                    className="w-full h-full object-cover rounded-xl shadow-2xl border border-white/20 dark:border-slate-600"
                    loading={index === 0 ? "eager" : "lazy"}
                        fetchPriority={index === 0 ? "high" : "auto"}
                        decoding={index === 0 ? "sync" : "async"}
                  />
                )}
              </SwiperSlide>
            ))}
          </Swiper>
));

const Home = ({ initialView = 'home' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const routeParams = useParams();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [user, setUser] = useState(() => cachedAuthUser);
  const [isLoading, setIsLoading] = useState(() => !cachedAuthResolved);

  // Sinkronkan cache memori setiap kali state auth berubah, supaya remount
  // berikutnya (client-side navigation) langsung memakai user terakhir.
  useEffect(() => {
    cachedAuthUser = user;
    if (!isLoading) cachedAuthResolved = true;
  }, [user, isLoading]);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const dropdownRef = useRef(null);
  const notificationRef = useRef(null);
  const searchRef = useRef(null);
  const chatMenuRef = useRef(null);
  const lastMessagingUidRef = useRef(null);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [currentView, setCurrentViewState] = useState(initialView || 'home'); // 'home' | 'topup' | 'food'
  const [videoCommentTarget, setVideoCommentTarget] = useState(null);
  const [previousView, setPreviousView] = useState('home');
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [products, setProducts] = useState(readCachedProducts); // Tampilkan katalog tersimpan sebelum jaringan merespons
  const [hasLoadedProducts, setHasLoadedProducts] = useState(() => readCachedProducts().length > 0);
  const [cartCount, setCartCount] = useState(0);
  const [currentOrder, setCurrentOrder] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [historyTab, setHistoryTab] = useState('waiting_payment');
  const [historyMainTab, setHistoryMainTab] = useState('products');
  const [highlightOrderId, setHighlightOrderId] = useState(null);
  const [sellerReviewAction, setSellerReviewAction] = useState(null);
  useEffect(() => {
    if (!user?.uid) return;
    const url = new URL(window.location.href);
    const tab = url.searchParams.get('sellerReviewTab');
    if (!['reviews', 'product_list'].includes(tab)) return;
    setSellerReviewAction({ tab, productId: url.searchParams.get('productId'), reviewId: url.searchParams.get('reviewId') });
    setCurrentViewState('dashboard-seller');
    ['sellerReviewTab', 'productId', 'reviewId'].forEach(key => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, '', url.toString());
  }, [user?.uid]);
  const [bannerImages, setBannerImages] = useState(readCachedBanners); // State buat nampung URL banner dari database
  const [hasLoadedBanners, setHasLoadedBanners] = useState(() => Object.keys(readCachedBanners()).length > 0);
  const niagaGoMascotUrl = optimizeCloudinaryImage(bannerImages?.niagago_mascot);
  const [showPromoPopup, setShowPromoPopup] = useState(false);
  const [promoClosing, setPromoClosing] = useState(false);
  const promoCloseTimer = useRef(null);
  const [selectedSellerId, setSelectedSellerId] = useState(routeParams.sellerId || null); // ID Toko yang sedang dilihat
  const [searchQuery, setSearchQuery] = useState(''); // State untuk input pencarian
  const [activeSearchQuery, setActiveSearchQuery] = useState(''); // State untuk query yang aktif dicari
  const [selectedGame, setSelectedGame] = useState(null); // State untuk modal top up game
  const [activeCategoryIndex, setActiveCategoryIndex] = useState(0);
  const [capsuleStyle, setCapsuleStyle] = useState({ left: 0, width: 0, opacity: 0 });
  const tabsRef = useRef([]);
  const [selectedUserProfileId, setSelectedUserProfileId] = useState(routeParams.id || null); // State baru

  const setCurrentView = useCallback((nextView) => {
    setCurrentViewState(nextView);
    if (nextView === 'home' && location.pathname !== '/') {
      navigate('/', { replace: true });
    }
  }, [location.pathname, navigate]);

  useEffect(() => {
    setCurrentViewState(initialView || 'home');
    if (routeParams.id) setSelectedUserProfileId(routeParams.id);
    if (routeParams.sellerId) setSelectedSellerId(routeParams.sellerId);
  }, [initialView, routeParams.id, routeParams.sellerId]);
  const { theme } = useTheme() || { theme: 'light' }; // 🛡️ Safety check biar gak crash pas toggle theme
  const isDarkMode = theme === 'dark';
  const [flashDeal, setFlashDeal] = useState(readCachedFlashDeal);
  const [flashRevision, setFlashRevision] = useState(0);
  const flashProducts = useMemo(() => products.map(product => ({
    ...product, flashQuote: getFlashPrice(product, flashDeal)
  })).filter(product => product.flashQuote.sale), [products, flashDeal, flashRevision]);
  const [pagesContent, setPagesContent] = useState({}); // Konten Halaman Statis
  const [glossaryMap, setGlossaryMap] = useState(DEFAULT_GLOSSARY);
  const [chatTab, setChatTab] = useState('admin'); // 'admin' | 'seller'
  const [isChatMenuOpen, setIsChatMenuOpen] = useState(false); // State menu titik tiga di chat
  const [isDesktopChatOpen, setIsDesktopChatOpen] = useState(false); // State Pop-up Chat Desktop (Floating)
  const [chatSellerId, setChatSellerId] = useState(null); // ID Seller untuk chat aktif
  const [activeChatBuyerId, setActiveChatBuyerId] = useState(null); // ID Buyer untuk chat aktif (Sisi Seller)

  // --- LAYANAN CHATBOT ADMIN (BOT RESPONSE LOGIC) ---
  const chatbotMenu = [
    { label: "💸 Saldo Top Up belum masuk" },
    { label: "📦 Cek status transaksi Rekber" },
    { label: "🛡️ Laporkan kendala transaksi / penipuan" },
    { label: "🤝 Cara daftar menjadi penjual (Seller)" }
  ];

  const [isInstantMenuOpen, setIsInstantMenuOpen] = useState(false);

  const handleChatBotClick = (option) => {
    if (!requireLogin()) return;
    setIsInstantMenuOpen(false); // Otomatis tutup menu setelah pilih
    // Kirim lewat ChatLayout (tab Admin = Trengdi AI): pesan opsi langsung
    // muncul di chat dan dibalas AI asli, sama seperti mengetik manual.
    // (Menulis langsung ke RTDB chats/{uid}/messages tidak akan terlihat
    // karena tab Admin membaca riwayat AI, bukan path tersebut.)
    window.dispatchEvent(new CustomEvent('sobatniaga:instant-chat', { detail: { text: option.label } }));
  };

  useEffect(() => {
    if ((currentView === 'chat' || isDesktopChatOpen) && chatTab === 'admin') {
      setIsInstantMenuOpen(true);
    }
  }, [currentView, isDesktopChatOpen, chatTab]);

  // --- WEB PUSH NOTIFICATION (FCM) LOGIC ---
  const requestPermission = useCallback(async (userId) => {
    if (!userId || !messaging || typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        const token = await getToken(messaging, { 
          vapidKey: 'BIBHwt4wNcjkNxMT0KmI_babges5K0R7GQS9AcEMP61_6XXHFUfvUlAPIQ3bCR93mbELRgzWaySglN-QCYVlDcE' 
        });
        
        if (token) {
          // Simpan ke Realtime DB (utama, selalu berhasil untuk user login)
          const userRtdbRef = ref(db, `users/${userId}`);
          await update(userRtdbRef, { fcmToken: token });

          // Simpan ke Firestore juga (untuk push background) — tangkap error secara terpisah
          // agar kegagalan Firestore tidak membatalkan penyimpanan ke Realtime DB
          try {
            const userFirestoreRef = doc(dbFirestore, 'users', userId);
            await setDoc(userFirestoreRef, { fcmToken: token, lastTokenUpdate: serverTimestamp() }, { merge: true });
          } catch (firestoreError) {
            // Tidak kritis — FCM token sudah tersimpan di Realtime DB
            console.warn('FCM token tidak tersimpan ke Firestore (akan dicoba ulang berikutnya):', firestoreError.code);
          }
        }
      } else {
        console.warn('Izin notifikasi ditolak oleh user.');
      }
    } catch (error) {
      console.error('Error saat setup messaging:', error);
    }
  }, []);

  // Listener untuk pesan masuk saat App sedang terbuka (Foreground)
  useEffect(() => {
    if (!messaging) return;
    const unsubscribe = onMessage(messaging, (payload) => {
      console.log('Pesan diterima di foreground:', payload);
      // Tampilkan toast notifikasi manual jika user sedang tidak di halaman chat
      if (currentView !== 'chat') {
        Swal.fire({
          title: payload.notification.title,
          text: payload.notification.body,
          icon: 'info',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 4000
        });
      }
    });
    return () => unsubscribe();
  }, [currentView]);

  const [pendingProduct, setPendingProduct] = useState(null); // Produk yang akan ditanyakan
  const desktopChatRef = useRef(null);
  const [isPending, startTransition] = useTransition(); // Ini baris yang ditambahkan

  const openOrderHistory = (sourceView = currentView) => {
    setHistoryMainTab(sourceView === 'food' ? 'food' : 'products');
    startTransition(() => setCurrentView('history'));
  };
  const openLogin = useCallback((mode = 'login') => {
    navigate(`/login?mode=${mode}`, { state: { from: location.pathname } });
  }, [location.pathname, navigate]);
  const requireLogin = useCallback(() => {
    if (user?.uid) return true;
    openLogin();
    return false;
  }, [openLogin, user?.uid]);
  const openCart = useCallback(() => {
    if (!requireLogin()) return;
    startTransition(() => setCurrentView('cart'));
  }, [requireLogin, startTransition]);

  // State Global Config dari DB
  const [globalNotifSound, setGlobalNotifSound] = useState('');
  useEffect(() => {
    // Get dari dokumen global settings di Realtime/Firestore (Saya buat di Firestore sesuai request)
    // Menggunakan getDoc sekali saja di awal home mount
    const fetchGlobalConfig = async () => {
        const snap = await get(child(ref(db), 'app_config/settings'));
        if (snap.exists()) setGlobalNotifSound(snap.val().notificationSoundUrl);
    };
    fetchGlobalConfig();
  }, []);

  // --- GLOBAL CUSTOM NOTIFICATION SOUND ---
  const playCustomNotificationSound = useCallback(async () => {
    try {
      // Update: Ambil dari Realtime Database sesuai instruksi Dani
      const dbRef = ref(db);
      const snapshot = await get(child(dbRef, "app_config/settings"));
      let targetUrl = 'https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3';

      if (snapshot.exists() && snapshot.val().notificationSoundUrl) {
        targetUrl = snapshot.val().notificationSoundUrl;
      }

      const audio = new Audio(`${targetUrl}${targetUrl.includes('?') ? '&' : '?'}v=${new Date().getTime()}`);
      audio.crossOrigin = "anonymous";
      await audio.play();
    } catch (error) {
      console.error("Gagal putar audio:", error);
    }
  }, []);

  // --- CLEANUP LOCALSTORAGE ---
  useEffect(() => {
    // Hapus sisa-sisa key lama agar tidak mengganggu logika baru
    localStorage.removeItem('notif_sound');
    localStorage.removeItem('custom_notif_sound');
  }, []);

  // Refs for Auto-Scroll Sections
  const populerRef = useRef(null);
  const pulsaRef = useRef(null);
  const makanRef = useRef(null);
  const skincareRef = useRef(null);
  const fashionRef = useRef(null);
  const jasaRef = useRef(null);
  const gameRef = useRef(null);
  const niagaGoRef = useRef(null);

  // Helper: validasi URL gambar agar tidak memicu 404 di konsol
  const isValidImageUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  // Logic Banner Dinamis (Database > Lokal)
  const banners = useMemo(() => {
    const slots = [
      { id: 1, key: 'home_slider_1', alt: "Slide 1" },
      { id: 2, key: 'home_slider_2', alt: "Slide 2" },
      { id: 3, key: 'home_slider_3', alt: "Slide 3" },
      { id: 4, key: 'home_slider_4', alt: "Slide 4" },
      { id: 5, key: 'home_slider_5', alt: "Slide 5" },
    ];

    return slots.map(slot => {
      const data = bannerImages[slot.key];
      if (!data) return null;
      
      const image = (typeof data === 'object' && data !== null) ? data.url : data;
      const link = (typeof data === 'object' && data !== null) ? data.link : null;
      
      // Lewati slot dengan URL tidak valid agar tidak muncul error 404
      if (!isValidImageUrl(image)) return null;

      return { ...slot, image, link };
    }).filter(b => b && b.image);
  }, [bannerImages]);

  useEffect(() => {
    if (banners.length < 2) return undefined;
    let idle;
    const frame = requestAnimationFrame(() => {
      const preload = () => {
        const image = new Image();
        image.srcset = homeImageSet(banners[1].image) || '';
        image.sizes = '(max-width: 767px) 75vw, 900px';
        image.src = homeImageUrl(banners[1].image, 720);
      };
      idle = window.requestIdleCallback ? window.requestIdleCallback(preload, { timeout: 2000 }) : window.setTimeout(preload, 800);
    });
    return () => { cancelAnimationFrame(frame); if (idle !== undefined) { window.cancelIdleCallback?.(idle); clearTimeout(idle); } };
  }, [banners]);

  const footerBg = useMemo(() => {
    const data = bannerImages.footer_bg;
    return (typeof data === 'object' && data !== null) ? data?.url : data;
  }, [bannerImages]);

  const chatIcon = useMemo(() => {
    const data = bannerImages.chat_icon;
    return (typeof data === 'object' && data !== null) ? data?.url : data;
  }, [bannerImages]);

  const promoPopupData = useMemo(() => {
    const promo = bannerImages?.promoPopup;
    return promo && typeof promo === 'object' && promo.isActive !== false && typeof promo.imageUrl === 'string' && promo.imageUrl ? promo : null;
  }, [bannerImages]);

  const homeBgStatic = useMemo(() => {
    const data = bannerImages.home_bg_static;
    return (typeof data === 'object' && data !== null) ? data?.url : data;
  }, [bannerImages]);

  // Kategori Navigasi Baru (Sticky)
  const navCategories = [
    { name: 'Populer', icon: <Star size={20} />, color: 'shadow-orange-500/50', key: 'icon_populer' },
    { name: 'Trengdi Berbagi', icon: <HeartHandshake size={20} />, color: 'shadow-orange-100/50', key: 'icon_sharing' },
    { name: 'Trengdi Food', icon: <Utensils size={20} />, color: 'shadow-red-500/50', key: 'icon_makanan' },
    { name: 'Skin Care', icon: <Sparkles size={20} />, color: 'shadow-pink-500/50', key: 'icon_skincare' },
    { name: 'Fashion', icon: <ShoppingBag size={20} />, color: 'shadow-purple-500/50', key: 'icon_fashion' },
    { name: 'Jasa', icon: <Wrench size={20} />, color: 'shadow-indigo-500/50', key: 'icon_jasa' },
    { name: 'Top Up Game', icon: <Gamepad2 size={20} />, color: 'shadow-green-500/50', key: 'icon_game' },
    { name: 'Lainnya', icon: <Grid size={20} />, color: 'shadow-slate-500/50', key: 'icon_lainnya' },
  ];

  // Fetch Real Products from Firebase
  useEffect(() => {
    const productsRef = ref(db, 'products');
    let active = true;
    get(productsRef).then((snapshot) => {
      if (!active) return;
      const data = snapshot.val();
      const loadedProducts = data ? Object.keys(data).map(key => ({ id: key, ...data[key] })) : [];
      // Hanya tampilkan produk aktif yang sudah approved admin. Produk lama
      // tanpa moderationStatus dianggap approved agar katalog lama tetap tampil.
      const activeProducts = loadedProducts.filter(p => p.isActive !== false && (!p.moderationStatus || p.moderationStatus === 'approved'));
      // Sort by createdAt descending (Terbaru paling atas/kiri)
      const sortedProducts = activeProducts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setProducts(sortedProducts);
      setHasLoadedProducts(true);
      try {
        localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(sortedProducts.slice(0, 24).map(getCachedHomeProduct)));
      } catch (error) {
        // Cache hanya akselerasi; katalog realtime tetap berfungsi bila penyimpanan penuh/dinonaktifkan.
        console.warn('Katalog home tidak dapat disimpan ke cache lokal:', error);
      }
    }).catch(error => { if (active) { setHasLoadedProducts(true); console.warn('Katalog Home tidak tersedia', error); } });
    return () => { active = false; };
  }, []);

  // Effect untuk Sliding Capsule Animation
  useEffect(() => {
    const updateCapsule = () => {
      const currentTab = tabsRef.current[activeCategoryIndex];
      if (currentTab) {
        setCapsuleStyle({
          left: currentTab.offsetLeft,
          width: currentTab.offsetWidth,
          opacity: 1
        });
      }
    };
    updateCapsule();
    window.addEventListener('resize', updateCapsule);
    return () => window.removeEventListener('resize', updateCapsule);
  }, [activeCategoryIndex]);

  // Fetch Banner Realtime dengan Local Persistence
  useEffect(() => {
    const bannersRef = ref(db, 'admin/banners');
    let active = true;
    get(bannersRef).then((snapshot) => {
      if (!active) return;
      const data = snapshot.exists() ? snapshot.val() : {};
      setBannerImages(data);
      setHasLoadedBanners(true);
      try {
        const homeData = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith('home_') || ['promoPopup', 'niagago_mascot', 'footer_bg', 'chat_icon'].includes(key)));
        localStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify(homeData));
      } catch (err) {
        console.warn('Gagal menyimpan cache banner:', err);
      }
    }).catch(error => { if (active) { setHasLoadedBanners(true); console.warn('Banner Home tidak tersedia', error); } });
    return () => { active = false; };
  }, []);

  // Decode the promo image after Home's first paint and only show it when ready.
  const closePromoPopup = () => {
    if (promoCloseTimer.current !== null) return;
    setPromoClosing(true);
    promoCloseTimer.current = window.setTimeout(() => {
      setShowPromoPopup(false);
      setPromoClosing(false);
      promoCloseTimer.current = null;
    }, 180);
    const promo = bannerImages?.promoPopup;
    if (promo) {
      try { localStorage.setItem(`sobatniaga-promo-dismissed-${promo.updatedAt || promo.imageUrl}`, String(Date.now())); } catch {}
    }
  };

  useEffect(() => () => window.clearTimeout(promoCloseTimer.current), []);

  const handlePromoPopupClick = () => {
    const link = String(bannerImages?.promoPopup?.linkUrl || '').trim();
    closePromoPopup();
    if (!link) return;
    if (/^https?:\/\//i.test(link)) {
      window.open(link, '_blank', 'noopener,noreferrer');
    } else {
      navigate(link.startsWith('/') ? link : `/${link}`);
    }
  };

  useEffect(() => {
    if (!promoPopupData || currentView !== 'home' || location.pathname !== '/') return undefined;
    const dismissedKey = `sobatniaga-promo-dismissed-${promoPopupData.updatedAt || promoPopupData.imageUrl}`;
    try {
      const shownAt = Number(localStorage.getItem(dismissedKey));
      if (shownAt && Date.now() - shownAt < 86400000) return undefined;
    } catch {}
    let cancelled = false;
    let idleId;
    let timerId;
    setShowPromoPopup(false);

    const warmAndShow = async () => {
      const image = new Image();
      image.src = promoPopupData.imageUrl;
      try {
        if (typeof image.decode === 'function') await image.decode();
        else await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
        });
      } catch { return; }
      if (cancelled) return;

      try { localStorage.setItem(dismissedKey, String(Date.now())); } catch {}
      setShowPromoPopup(true);
    };
    const afterPaint = () => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(warmAndShow, { timeout: 1800 });
      } else {
        timerId = window.setTimeout(warmAndShow, 900);
      }
    };
    const frameId = window.requestAnimationFrame(() => window.requestAnimationFrame(afterPaint));
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [promoPopupData, currentView, location.pathname]);

  // Fetch Flash Deal Data dengan Local Persistence
  useEffect(() => {
    const fdRef = ref(db, 'admin/flashDeal');
    const unsubscribe = onValue(fdRef, (snap) => {
        if (snap.exists()) {
          const val = snap.val();
          setFlashDeal(val);
          try {
            localStorage.setItem(FLASH_DEAL_CACHE_KEY, JSON.stringify(val));
          } catch (err) {
            console.warn('Gagal menyimpan cache flash deal:', err);
          }
        }
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // Fetch Pages Content (Tentang Kami, dll)
  useEffect(() => {
    const pagesRef = ref(db, 'admin/pages');
    const glossaryRef = ref(db, 'admin/glossary');
    const unsubGlossary = onValue(glossaryRef, (snap) => {
      setGlossaryMap(mergeGlossary(snap.exists() ? snap.val() : null));
    });
    const unsubscribe = onValue(pagesRef, (snap) => {
      if (snap.exists()) setPagesContent(snap.val());
    });
    return () => { unsubscribe(); unsubGlossary(); };
  }, []);

  // Refresh the catalogue only when a sale starts or ends. Its visible
  // second-by-second countdown lives in FlashSaleCountdown instead of Home.
  useEffect(() => {
    const now = Date.now();
    const boundaries = [flashDeal?.startTime, flashDeal?.endTime];
    products.forEach(product => {
      boundaries.push(product.sellerFlashSale?.startTime, product.sellerFlashSale?.endTime);
    });
    const nextBoundary = boundaries.map(value => new Date(value || 0).getTime())
      .filter(value => value > now).sort((a, b) => a - b)[0];
    if (!nextBoundary) return undefined;
    const timer = window.setTimeout(() => setFlashRevision(Date.now()), Math.max(0, nextBoundary - now + 25));
    return () => window.clearTimeout(timer);
  }, [products, flashDeal]);

  // Listen to Cart Count
  useEffect(() => {
    if (!user?.uid) {
      setCartCount(0);
      return undefined;
    }
    const cartRef = ref(db, `users/${user.uid}/cart`);
    return onValue(cartRef, (snapshot) => {
      const data = snapshot.val();
      setCartCount(data ? Object.keys(data).length : 0);
    });
  }, [user?.uid]);

  // Fetch Notifications Realtime
  const prevNotifCount = useRef(0);
  const isFirstLoadNotif = useRef(true);

  // --- GLOBAL REAL-TIME NOTIFICATION LISTENER (REALTIME DATABASE) ---
  useEffect(() => {
    if (!user?.uid) {
      setNotifications([]);
      isFirstLoadNotif.current = true;
      return undefined;
    }

    // 1. Tentukan apakah user ini admin atau user biasa
    const isAdmin = user.email === 'pushmate.id@gmail.com'; // Admin Global
    const notifRef = ref(db, 'notifications');
    let notifQuery;

    if (isAdmin) {
      // Jalur Admin: Dengerin seluruh notifikasi unread global
      notifQuery = dbQuery(notifRef, orderByChild('status'), equalTo('unread'));
    } else {
      // Jalur User Biasa: Cuma dengerin notifikasi yang ditujukan buat UID dia (pake recipientId sesuai Rules)
      notifQuery = dbQuery(notifRef, orderByChild('recipientId'), equalTo(user.uid));
    }

    // Sync UI (Daftar di Lonceng) via onValue
    const unsubscribeValue = onValue(notifQuery, (snapshot) => {
      const data = snapshot.val();
      const loadedNotifs = data ? Object.keys(data).map(key => ({ id: key, ...data[key] })) : [];
      
      // Filter manual unread untuk user biasa karena query RTDB terbatas 1 filter field
      const finalNotifs = isAdmin ? loadedNotifs : loadedNotifs.filter(n => n.status === 'unread');

      setNotifications(finalNotifs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      
      // Tandai batch awal selesai diproses (sync burst)
      isFirstLoadNotif.current = false;
    });

    // 2. Mainkan suara HANYA saat ada DATA ANAK BARU masuk (realtime)
    const unsubscribeAdded = onChildAdded(notifQuery, (snapshot) => {
      // Skip bunyi untuk data lama saat aplikasi baru dibuka
      if (isFirstLoadNotif.current) return;
      
      const data = snapshot.val();
      if (data && data.status === 'unread') {
        playCustomNotificationSound();
      }
    });

    return () => {
      unsubscribeValue();
      unsubscribeAdded();
    };
  }, [user?.uid, user?.email, playCustomNotificationSound]);

  // Click Outside & Escape Key Functionality
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsProfileOpen(false);
      }
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setIsNotificationOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
      if (chatMenuRef.current && !chatMenuRef.current.contains(event.target)) {
        setIsChatMenuOpen(false);
      }
      if (desktopChatRef.current && !desktopChatRef.current.contains(event.target)) {
        setIsDesktopChatOpen(false);
      }
    };

    const handleEscapeKey = (event) => {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
        setIsNotificationOpen(false);
        setShowSuggestions(false);
        setIsChatMenuOpen(false);
        setIsDesktopChatOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscapeKey);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, []);

  // Auth Persistence Listener: Cek status login saat refresh
  useEffect(() => {
    let dbUnsubscribe; // Simpan fungsi unsubscribe DB

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      // Bersihkan listener DB sebelumnya jika ada (misal ganti akun)
      if (dbUnsubscribe) {
        dbUnsubscribe();
        dbUnsubscribe = null;
      }

      if (currentUser) {
        if (lastMessagingUidRef.current !== currentUser.uid) {
          lastMessagingUidRef.current = currentUser.uid;
          requestPermission(currentUser.uid);
        }

        // Jika user login, ambil data lengkap dari Realtime DB
        const userRef = ref(db, `users/${currentUser.uid}`);
        
        // Gunakan onValue agar data user (saldo, dll) selalu realtime
        dbUnsubscribe = onValue(userRef, (snapshot) => {
          if (snapshot.exists()) {
            const dbUser = snapshot.val() || {};
            // Gabungkan data DB dan Auth sambil menjaga identitas akun Auth
            setUser({
              ...dbUser,
              uid: currentUser.uid,
              email: currentUser.email,
              displayName: dbUser.displayName || currentUser.displayName,
              photoURL: dbUser.photoURL || currentUser.photoURL,
            });
          } else {
            // User baru, belum ada data di DB
            setUser(currentUser);
          }

          // PENTING: Matikan loading HANYA setelah data user siap
          setIsLoading(false);
        }, (error) => {
          console.error('Gagal memuat profil pengguna dari Realtime DB:', error);
          setUser(currentUser);
          setIsLoading(false);
        });
      } else {
        lastMessagingUidRef.current = null;
        setUser(null);
        setIsLoading(false);
      }
    });
    
    // Cleanup saat unmount
    return () => {
      unsubscribe();
      if (dbUnsubscribe) dbUnsubscribe();
    };
  }, [requestPermission]);

  useEffect(() => {
    const privateViews = new Set([
      'cart', 'payment', 'topup', 'chat', 'seller-chat', 'seller-inbox',
      'profile', 'history', 'address', 'dashboard-seller', 'admin-dashboard',
      'niagago', 'sobat-berbagi', 'user-public-profile'
    ]);
    if (!isLoading && !user?.uid && privateViews.has(currentView)) {
      openLogin();
    }
  }, [currentView, isLoading, openLogin, user?.uid]);

  // Protected View "Redirect"
  useEffect(() => {
    // Jika user mencoba mengakses halaman admin tanpa hak, tendang ke home.
    if (currentView === 'admin-dashboard' && user?.email !== 'pushmate.id@gmail.com') {
      console.warn("Access Denied: You are not authorized to view this page. Redirecting to home.");
      setCurrentView('home');
    }
  }, [currentView, user]); // Dijalankan setiap kali view atau user berubah

  const toggleProfileDropdown = () => {
    setIsProfileOpen(!isProfileOpen);
  };

  const closeProfileDropdown = () => {
    setIsProfileOpen(false);
  };

  const warmProductDetail = (product) => {
    import('./ProductDetail').catch(() => {});
    const imageUrl = product?.mediaUrl || product?.image;
    if (imageUrl) {
      const image = new Image();
      image.src = optimizeCloudinaryImage(imageUrl, 1280);
    }
  };

  const handleProductClick = (product) => {
    if (!product?.id) return;
    if (window.matchMedia('(max-width: 767px)').matches) {
      const from = `${location.pathname}${location.search}`;
      sessionStorage.setItem('sobatniaga-product-return-scroll', String(window.scrollY));
      navigate(`/product/${encodeURIComponent(product.id)}`, { state: { from, product } });
      return;
    }
    setSelectedProductId(String(product.id));
  };

  useEffect(() => {
    if (location.pathname !== '/') return;
    const savedScroll = sessionStorage.getItem('sobatniaga-product-return-scroll');
    if (savedScroll === null) return;
    sessionStorage.removeItem('sobatniaga-product-return-scroll');
    const restoreFrame = window.requestAnimationFrame(() => window.scrollTo(0, Number(savedScroll) || 0));
    return () => window.cancelAnimationFrame(restoreFrame);
  }, [location.pathname]);

  // Direct link fallback (mis. dari api/product-share saat template gagal dimuat):
  // /?product={id} membuka template Detail Produk yang sama seperti /product/{id}.
  useEffect(() => {
    if (location.pathname !== '/') return;
    const directProductId = new URLSearchParams(location.search).get('product');
    if (!directProductId) return;
    if (window.matchMedia('(max-width: 767px)').matches) {
      navigate(`/product/${encodeURIComponent(directProductId)}`, { replace: true, state: { from: '/' } });
    } else {
      setSelectedProductId(String(directProductId));
      navigate('/', { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  const handleCheckout = (orderId) => {
    if (!requireLogin()) return;
    startTransition(() => { setCurrentOrder({ id: orderId }); setCurrentView('payment'); });
  };

  const handleVisitStore = (sellerId) => {
    startTransition(() => { setSelectedSellerId(sellerId); setPreviousView(currentView); setCurrentView('store-profile'); });
  };

  // --- LOGIKA PEMISAH CHAT RESPONSIVE (DESKTOP MODAL VS MOBILE PAGE) ---
  const handleChatClick = (sellerId, storeName = null, storePhoto = null, storeEmail = null) => {
    if (!requireLogin()) return;
    setChatSellerId(sellerId);
    // Simpan info toko sementara untuk inisialisasi metadata chat
    if (storeName) {
      const roomId = user.uid < sellerId ? `${user.uid}_${sellerId}` : `${sellerId}_${user.uid}`;
      update(ref(db, `seller_chats/${roomId}`), {
        buyerId: user.uid,
        userName: user.displayName || '', // Inisialisasi info buyer di room
        sellerId: sellerId,
        storeName: storeName,
        storePhoto: storePhoto || '',
        storeEmail: storeEmail || ''
      });
      // Daftarkan di riwayat chat pembeli (Inbox Index) agar riwayat muncul di tab 'Chat Penjual'
      update(ref(db, `users/${user.uid}/chat_partners/${sellerId}`), {
        partnerId: sellerId,
        partnerName: storeName,
        partnerPhoto: storePhoto || '',
        partnerEmail: storeEmail || '',
        lastMessage: 'Memulai chat...',
        timestamp: Date.now()
      });
    }
    setChatTab(sellerId ? 'seller' : 'admin'); // Jika ada sellerId, chat seller. Jika tidak, chat admin.

    if (window.innerWidth >= 768) {
      setIsDesktopChatOpen(true); // Buka floating chat di desktop
    } else {
      startTransition(() => {
        setCurrentView('chat');
      });
    }
  };

  // --- LOGIKA CHAT BAWA PRODUK (ATTACH PRODUCT TO CHAT) ---
  const handleChatWithProduct = (productData) => {
    if (!requireLogin()) return;

    const sellerId = productData.sellerId;
    
    // Siapkan data produk untuk context chat (Sebagai Draft)
    const attachedProduct = {
      id: productData.id,
      name: productData.name,
      price: productData.price,
      image: productData.mediaUrl || productData.image || 'https://via.placeholder.com/150'
    };

    setPendingProduct(attachedProduct);
    setChatSellerId(sellerId);
    setChatTab('seller');
    
    if (window.innerWidth >= 768) {
      setIsDesktopChatOpen(true);
    } else {
      startTransition(() => setCurrentView('chat'));
    }
  };

  const scrollToSection = (name) => {
    if (name === 'Lainnya') {
      startTransition(() => { setCurrentView('all-categories'); });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (name === 'Trengdi Berbagi') {
      startTransition(() => { setCurrentView('sobat-berbagi'); });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (name === 'TrengdiGo') { // Ini ada di kategori juga
      startTransition(() => { setCurrentView('niagago'); });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    let ref = null;
    switch (name) {
      case 'Populer': ref = populerRef; break;
      case 'Isi Pulsa': ref = pulsaRef; break;
      case 'Trengdi Food': ref = makanRef; break;
      case 'Skin Care': ref = skincareRef; break;
      case 'Fashion': ref = fashionRef; break;
      case 'Jasa': ref = jasaRef; break;
      case 'Top Up Game': ref = gameRef; break;
      case 'TrengdiGo': ref = niagaGoRef; break;
      default: ref = null;
    }
    if (ref && ref.current) {
      const offset = 140; // Navbar + Sticky Menu height
      const top = ref.current.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  };

  const handleGameSelect = (game) => {
    if (!requireLogin()) return;
    startTransition(() => { setSelectedGame(game); });
  };

  useEffect(() => {
    const action = location.state?.productDetailAction;
    if (!action || isLoading) return;

    if ((action.type === 'cart' || action.type === 'chat') && !user?.uid) {
      openLogin();
      return;
    }

    if (action.type === 'cart') {
      setCurrentView('cart');
    } else if (action.type === 'store' && action.sellerId) {
      setSelectedSellerId(action.sellerId);
      setPreviousView('home');
      setCurrentView('store-profile');
    } else if (action.type === 'chat' && action.product?.id) {
      const product = action.product;
      setPendingProduct({
        id: product.id,
        name: product.name,
        price: product.price,
        image: product.mediaUrl || product.image || 'https://via.placeholder.com/150'
      });
      setChatSellerId(product.sellerId);
      setChatTab('seller');
      if (window.innerWidth >= 768) {
        setIsDesktopChatOpen(true);
      } else {
        setCurrentView('chat');
      }
    } else {
      return;
    }

    navigate('/', { replace: true, state: null });
  }, [isLoading, location.state, navigate, openLogin, user?.uid]);

  // Handle Search Input & Auto-Suggestions
  const handleSearchInput = (e) => {
    const query = e.target.value;
    setSearchQuery(query);

    if (query.trim().length > 0) {
      const filtered = products.filter(p => 
        (p.name || "").toLowerCase().includes(query.toLowerCase())
      ).slice(0, 5); // Limit to 5 suggestions
      setSuggestions(filtered);
      setShowSuggestions(true);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const handleSuggestionClick = (productName) => {
    startTransition(() => {
      setSearchQuery(productName); setActiveSearchQuery(productName); setPreviousView(currentView);
      setCurrentView('search-results'); setShowSuggestions(false);
    });
  };

  // Notification Helpers
  const unreadCount = notifications.length; // Karena query sudah difilter 'unread'

  const handleNotificationClick = (notif) => {
    if (notif.status === 'unread') {
      update(ref(db, `notifications/${notif.id}`), { status: 'read' });
    }

    if (notif.type === 'comment-reply' && notif.videoId && notif.commentId) {
      setVideoCommentTarget({ videoId: notif.videoId, commentId: notif.commentId, nonce: Date.now() });
      setCurrentView('niaga-video');
      setIsNotificationOpen(false);
      return;
    }

    if (notif.type === 'product-review') {
      setIsNotificationOpen(false);
      Swal.fire({
        title: notif.title, text: notif.message, confirmButtonText: notif.actionLabel || 'Buka dashboard',
        showCancelButton: true, cancelButtonText: 'Tutup',
        didOpen: () => { const content = Swal.getHtmlContainer(); if (content) content.style.whiteSpace = 'pre-line'; }
      }).then(result => {
        if (result.isConfirmed) {
          setSellerReviewAction({ tab: notif.targetTab, productId: notif.productId, reviewId: notif.reviewId });
          startTransition(() => setCurrentView('dashboard-seller'));
        }
      });
      return;
    }

    if (notif.adminTab) {
      try { localStorage.setItem('adminDashboardInitialTab', notif.adminTab); } catch (error) { /* tab selection is a convenience only */ }
    }
    
    // Reset Highlight
    setHighlightOrderId(null);

    // Handle Deep Link Order (Untuk Payment Rejected dll)
    if (notif.orderId) {
      startTransition(() => { setCurrentOrder({ id: notif.orderId }); });
      setHighlightOrderId(notif.orderId);
    }

    startTransition(() => { // Logic Dynamic Tab untuk TransactionHistory
    if (notif.targetView) {
      setCurrentView(notif.targetView);
    }

    if (notif.targetView === 'history') {
      if (notif.targetTab) {
        setHistoryTab(notif.targetTab);
      } else if (notif.title.toLowerCase().includes('dikirim')) {
        setHistoryTab('shipped');
      } else if (notif.title.toLowerCase().includes('selesai')) {
        setHistoryTab('completed');
      }
    }
    setIsNotificationOpen(false);
    });
  };

  const handleMarkAllRead = () => {
    notifications.forEach(async (n) => {
      if (n.status === 'unread') {
        try {
          await update(ref(db, `notifications/${n.id}`), { status: 'read' });
        } catch (e) { console.error("Gagal mark read:", e); }
      }
    });
  };

  const handleClearAllNotifications = () => {
    notifications.forEach(async (n) => {
      try {
        await remove(ref(db, `notifications/${n.id}`));
      } catch (e) { console.error("Gagal hapus notif:", e); }
    });
  };

  const getTimeAgo = (dateString) => {
    const diff = Math.floor((new Date() - new Date(dateString)) / 1000);
    if (diff < 60) return 'Baru saja';
    if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
    return `${Math.floor(diff / 86400)} hari lalu`;
  };

  const getNotifStyle = (type) => {
    switch(type) {
      case 'success': return { icon: <CheckCircle size={16} className="text-white" />, color: 'bg-green-500' };
      case 'warning': return { icon: <AlertTriangle size={16} className="text-white" />, color: 'bg-yellow-500' };
      case 'error': return { icon: <XCircle size={16} className="text-white" />, color: 'bg-red-500' };
      default: return { icon: <Info size={16} className="text-white" />, color: 'bg-blue-500' };
    }
  };

  // Render Halaman Statis (Tentang Kami, dll)
  const renderStaticPage = (pageKey, title) => {
    const content = (pagesContent[pageKey] && String(pagesContent[pageKey]).trim()) || DEFAULT_INFO_PAGES[pageKey] || '';
    const headings = extractRichTextHeadings(content);
    const jumpToHeading = (id) => {
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    
    return (
        <div className={`min-h-screen pb-20 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-slate-50'}`}>
            {/* Header Sticky */}
            <div className={`sticky top-0 z-50 backdrop-blur-md border-b transition-colors ${isDarkMode ? 'bg-slate-900/80 border-slate-800' : 'bg-white/80 border-slate-200'}`}>
                <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-4">
                    <button onClick={() => startTransition(() => setCurrentView('home'))} className={`p-2 rounded-full transition-colors ${isDarkMode ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'}`}>
                        <ArrowLeft size={24} />
                    </button>
                    <h1 className={`text-lg font-bold ${isDarkMode ? 'text-slate-100' : 'text-slate-800'}`}>{title}</h1>
                </div>
            </div>

            {/* Content Container */}
            <div className="max-w-6xl mx-auto px-4 py-6 md:py-10">
                <div className={`rounded-3xl shadow-xl overflow-hidden border transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'}`}>
                    
                    {/* Decorative Header inside Card */}
                    <div className={`h-32 md:h-48 relative overflow-hidden ${isDarkMode ? 'bg-slate-900' : 'bg-slate-50'}`}>
                        <div className="absolute inset-0 opacity-10 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')]"></div>
                        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/5"></div>
                        <div className="absolute bottom-0 left-0 p-8">
                             <h2 className={`text-3xl md:text-4xl font-extrabold tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-800'}`}>
                                {title}
                             </h2>
                             <div className={`h-1.5 w-20 mt-4 rounded-full ${
                                 pageKey === 'about' ? 'bg-sky-500' :
                                 pageKey === 'terms' ? 'bg-orange-500' :
                                 pageKey === 'privacy' ? 'bg-green-500' : pageKey === 'refund' ? 'bg-rose-500' : 'bg-purple-500'
                             }`}></div>
                        </div>
                    </div>

                    {/* Body Content */}
                    <div className="p-6 md:p-10 flex flex-col lg:flex-row gap-8 items-start">
                        {headings.length > 0 && (
                          <aside className={`w-full lg:w-72 shrink-0 rounded-2xl border p-4 lg:sticky lg:top-24 ${isDarkMode ? 'bg-slate-900/70 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'}`}>
                            <p className="text-xs font-extrabold uppercase tracking-wider text-sky-500 mb-3">Daftar Isi</p>
                            <nav aria-label="Daftar isi halaman">
                              <ul className="space-y-1.5 text-xs md:text-sm">
                                {headings.map((h) => (
                                  <li key={h.id} className={h.level === 3 ? 'pl-3' : ''}>
                                    <button type="button" onClick={() => jumpToHeading(h.id)} className={`w-full text-left rounded-lg px-2.5 py-1.5 font-medium transition-colors ${isDarkMode ? 'text-slate-300 hover:bg-slate-800 hover:text-sky-400' : 'text-slate-700 hover:bg-white hover:text-sky-600'}`}>{h.text}</button>
                                  </li>
                                ))}
                              </ul>
                            </nav>
                          </aside>
                        )}
                        <article className={`flex-1 min-w-0 ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>





                            {content ? <TrengdiRichText content={content} glossary={glossaryMap} variant="article" isDarkMode={isDarkMode} onNavigate={(view) => { startTransition(() => setCurrentView(view)); window.scrollTo(0, 0); }} /> : <p className="text-sm text-slate-400">Konten belum tersedia.</p>}
                        </article>
                    </div>

                    {/* Footer of Document */}
                    <div className={`px-8 py-6 border-t flex flex-col md:flex-row justify-between items-center gap-4 text-sm ${isDarkMode ? 'border-slate-700 text-slate-500' : 'border-slate-100 text-slate-400'}`}>
                        <span>&copy; {new Date().getFullYear()} Trengdi. {title}.</span>
                        {pageKey === 'help' && (
                            <button 
                                onClick={() => window.open('https://wa.me/6289517587498', '_blank')}
                                className="px-4 py-2 bg-green-500 text-white rounded-lg font-bold hover:bg-green-600 transition-colors flex items-center gap-2"
                            >
                                <MessageCircle size={16} /> Hubungi CS
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
  };

  // --- FITUR SYNC BACK BUTTON HP (HISTORY SINKRONISASI) ---
  useEffect(() => {
    const handleBackButton = () => {
      // Jika user sedang tidak di home (misal: di cart, detail produk, atau video)
      if (currentView !== 'home') {
        // Logika mundur internal: Balik ke state sebelumnya atau paksa ke home
        if (currentView === 'search-results') {
          startTransition(() => setCurrentView(previousView || 'home'));
        } else {
          startTransition(() => setCurrentView('home'));
        }
      }
    };

    // 'PushState' setiap kali view berubah (kecuali home) agar ada tumpukan history palsu
    if (currentView !== 'home' && location.pathname === '/') {
      window.history.pushState(null, '', location.pathname);
    }

    window.addEventListener('popstate', handleBackButton);
    return () => window.removeEventListener('popstate', handleBackButton);
  }, [currentView, previousView, location.pathname, setCurrentView]);

  // Keep the public homepage visible while Firebase restores the user's session.
  if (isLoading && currentView !== 'home') {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center transition-colors duration-300 ${isDarkMode ? 'bg-slate-950 text-white' : 'bg-white text-slate-900'}`}>
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            <LoadingIndicator size={64} />
            <div className="absolute inset-0 flex items-center justify-center">
               <ShoppingBag size={24} className="text-sky-500" />
            </div>
          </div>
          <div className="text-center">
            <p className="text-lg font-black tracking-tighter text-sky-600">Trengdi</p>
            <p className="text-[10px] font-bold uppercase tracking-widest opacity-50 animate-pulse">Memuat Sistem...</p>
          </div>
        </div>
      </div>
    );
  }

  // Render Content Helper
  const renderContent = () => {
    switch (currentView) {
      case 'topup': return <TopUp onBack={() => setCurrentView('home')} />;
      case 'food': return <FoodOrder onBack={() => setCurrentView('home')} onViewOrders={() => openOrderHistory('food')} products={products} onProductClick={handleProductClick} />;
      case 'skincare': return <SkinCare onBack={() => setCurrentView('home')} products={products} onProductClick={handleProductClick} />;
      case 'fashion': return <Fashion onBack={() => setCurrentView('home')} products={products} onProductClick={handleProductClick} />;
      case 'jasa': return <Jasa onBack={() => setCurrentView('home')} products={products} onProductClick={handleProductClick} />;
      case 'cart': return <Cart 
        onBack={() => startTransition(() => setCurrentView('home'))} 
        user={user} 
        onCheckout={handleCheckout}
        onGoToAddress={() => { setPreviousView('cart'); startTransition(() => setCurrentView('address')); }}
      />;
      case 'niaga-video': return (
        <NiagaVideo 
          commentTarget={videoCommentTarget}
          onBack={() => { setVideoCommentTarget(null); startTransition(() => setCurrentView('home')); }} 
          onProfileClick={(id) => { 
            startTransition(() => {
              setSelectedUserProfileId(id); 
              setCurrentView('user-public-profile'); 
            });
          }} 
          onStoreClick={(id) => handleVisitStore(id)} 
          onProductClick={handleProductClick}
        />
      );
      case 'user-public-profile': return (
        <UserPublicProfile 
          userId={selectedUserProfileId} 
          currentUserId={user?.uid}
          onBack={() => startTransition(() => setCurrentView('niaga-video'))} 
          onVideoClick={() => startTransition(() => setCurrentView('niaga-video'))} 
          onProductClick={handleProductClick} 
          onChatClick={handleChatClick} 
          // Prop baru untuk navigasi ke profil user sendiri (jika ini toko user)
          onViewMyProfile={() => {
            startTransition(() => {
              setCurrentView('profile');
            });
          }}
        />
      );
      case 'profile': return (
        <Profile 
          user={user} 
          onBack={() => startTransition(() => setCurrentView('home'))} 
          onUpdateUser={(updatedUser) => setUser({ ...user, ...updatedUser })}
          onViewHistory={() => openOrderHistory('products')}
          onViewSellerDashboard={() => startTransition(() => setCurrentView('dashboard-seller'))}
          onOpenAddress={() => { setPreviousView('profile'); startTransition(() => setCurrentView('address')); }}
        />
      );
      case 'address': return <Address user={user} onBack={() => startTransition(() => setCurrentView(previousView && previousView !== 'address' ? previousView : 'home'))} />;
      case 'dashboard-seller': return user?.uid ? <DashboardSeller reviewAction={sellerReviewAction} user={user} onBack={() => startTransition(() => { setSellerReviewAction(null); setCurrentView('home'); })} playCustomNotificationSound={playCustomNotificationSound} onViewInbox={() => startTransition(() => setCurrentView('seller-inbox'))} /> : null;
      case 'search-page': return (
        <SearchPage 
          onBack={() => startTransition(() => setCurrentView('home'))} 
          products={products} 
          onProductClick={handleProductClick} 
          onSearch={(q) => {
            startTransition(() => {
              setSearchQuery(q);
              setActiveSearchQuery(q);
              setPreviousView(currentView);
              setCurrentView('search-results');
            });
          }}
        />
      );
      case 'payment': return <Payment order={currentOrder} onBack={openCart} onPaymentSuccess={(paidOrder) => {
        const items = Array.isArray(paidOrder?.items) ? paidOrder.items : Object.values(paidOrder?.items || {});
        setHistoryMainTab(items.some(item => ['niaga food', 'trengdi food'].includes(String(item?.category || '').trim().toLowerCase())) ? 'food' : 'products');
        startTransition(() => setCurrentView('history'));
      }} />;
      case 'history': return <TransactionHistory user={user} onBack={() => startTransition(() => setCurrentView('home'))} onPay={(order) => startTransition(() => { setCurrentOrder(order); setCurrentView('payment'); })} initialTab={historyTab} initialMainTab={historyMainTab} highlightOrderId={highlightOrderId} playCustomNotificationSound={playCustomNotificationSound} />;
      case 'admin-dashboard': return <AdminDashboard user={user} onBack={() => startTransition(() => setCurrentView('home'))} />;
      case 'store-profile': return (
        <StoreProfile 
          sellerId={selectedSellerId} 
          currentUserId={user?.uid} 
          onBack={() => startTransition(() => setCurrentView(previousView))} 
          onProductClick={handleProductClick} 
          onChatClick={handleChatClick} 
        />
      );
      case 'digital-center': return <DigitalCenter onBack={() => startTransition(() => setCurrentView('home'))} onGameSelect={handleGameSelect} />;
      case 'flash-sale': return (
        <div className="mx-auto max-w-7xl space-y-4 p-4">
          <button type="button" onClick={() => setCurrentView('home')} className="flex items-center gap-2 font-bold"><ArrowLeft size={18} /> Kembali</button>
          <h1 className="text-2xl font-black">Flash Sale</h1>
          {flashProducts.length === 0 && <p>Belum ada Flash Sale aktif.</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
            {flashProducts.map(product => <ProductCard home key={product.id} product={product} onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />)}
          </div>
        </div>
      );
      case 'search-results': return <SearchResults onBack={() => startTransition(() => setCurrentView(previousView))} products={products} query={activeSearchQuery} onProductClick={handleProductClick} />;
      case 'about': return renderStaticPage('about', 'Tentang Kami');
      case 'terms': return renderStaticPage('terms', 'Syarat & Ketentuan');
      case 'privacy': return renderStaticPage('privacy', 'Kebijakan Privasi');
      case 'refund': return renderStaticPage('refund', 'Kebijakan Pengembalian Dana & Komplain');
      case 'help': return renderStaticPage('help', 'Pusat Bantuan');
      case 'niagago': return <NiagaGo user={user} onBack={() => startTransition(() => setCurrentView('home'))} onOpenProfile={() => startTransition(() => setCurrentView('profile'))} playCustomNotificationSound={playCustomNotificationSound} />;
      case 'all-categories': return <AllCategories onBack={() => startTransition(() => setCurrentView('home'))} onNavigate={(view) => startTransition(() => setCurrentView(view))} />;
      case 'sobat-berbagi': return <TrengdiBerbagi user={user} onBack={() => startTransition(() => setCurrentView('all-categories'))} />;
      
      // --- HALAMAN KOTAK MASUK PENJUAL ---
      case 'seller-inbox': return (
        <SellerInbox 
            user={user} 
            onBack={() => startTransition(() => setCurrentView('dashboard-seller'))} 
            onChatClick={(buyerId) => {
                setActiveChatBuyerId(buyerId);
                startTransition(() => setCurrentView('seller-chat'));
            }}
        />
      );

      // --- HALAMAN LIVE CHAT INTERNAL ---
      case 'chat':
        return (
          <div className="trengdi-chat-with-dock fixed inset-0 z-[200] flex flex-col h-[100dvh] bg-white dark:bg-slate-900 overflow-hidden">
              <ChatLayout
                  isMobile={true}
                  onClose={() => setCurrentView('home')}
                  user={user}
                  isDarkMode={isDarkMode}
                  chatTab={chatTab}
                  setChatTab={setChatTab}
                  chatSellerId={chatSellerId}
                  setChatSellerId={setChatSellerId}
                  isChatMenuOpen={isChatMenuOpen}
                  setIsChatMenuOpen={setIsChatMenuOpen}
                  playCustomNotificationSound={playCustomNotificationSound}
                  onViewProfile={(id) => {
                    startTransition(() => {
                      setSelectedUserProfileId(id);
                      setCurrentView('user-public-profile');
                      setIsChatMenuOpen(false);
                    });
                  }}
              pendingProduct={pendingProduct}
              setPendingProduct={setPendingProduct}
              onOpenInstantMenu={() => setIsInstantMenuOpen(true)}
              onOpenProductDetail={(productId) => handleProductClick({ id: productId })}
              />

              {/* Bottom Sheet Pesan Instan (Mobile) */}
              {isInstantMenuOpen && chatTab === 'admin' && (
                <div className="absolute inset-0 z-[210] flex flex-col justify-end animate-in fade-in duration-300">
                    <div className="absolute inset-0 bg-black/40" onClick={() => setIsInstantMenuOpen(false)}></div>
                    <div className={`relative w-full rounded-t-[2.5rem] p-6 shadow-2xl transition-colors animate-in slide-in-from-bottom-6 duration-300 ${isDarkMode ? 'bg-slate-800 border-t border-slate-700' : 'bg-white border-t border-gray-100'}`}>
                        <div className="w-12 h-1.5 bg-gray-300 dark:bg-slate-700 rounded-full mx-auto mb-6"></div>
                        
                        <div className="mb-6">
                            <h3 className={`text-lg font-black mb-2 ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>Pesan Instan 🤖</h3>
                            <p className={`text-sm leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-gray-600'}`}>
                                Hai <span className="font-bold text-sky-500">{user?.displayName || 'Kak'}</span>, saya dari Customer Service Trengdi siap bantuin kamu. Kamu ada kendala apa?
                            </p>
                        </div>

                        <div className="space-y-3">
                            {chatbotMenu.map((option, i) => (
                                <button 
                                    key={i} 
                                    onClick={() => handleChatBotClick(option)}
                                    className={`w-full text-left p-4 rounded-2xl border font-bold text-sm transition-all active:scale-[0.98] flex items-center justify-between group ${isDarkMode ? 'bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600' : 'bg-gray-50 border-gray-100 text-gray-700 hover:bg-sky-50 hover:border-sky-100'}`}
                                >
                                    <span>{option.label}</span>
                                    <ChevronRight size={18} className="text-gray-400 group-hover:text-sky-500 transition-colors" />
                                </button>
                            ))}
                        </div>
                        
                        <button 
                            onClick={() => setIsInstantMenuOpen(false)}
                            className="w-full mt-6 py-4 rounded-2xl font-bold text-gray-400 dark:text-slate-500 text-xs uppercase tracking-widest hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors"
                        >
                            Tutup
                        </button>
                    </div>
                </div>
              )}
          </div>
        );
      
      // --- HALAMAN CHAT SISI PENJUAL (MOBILE) ---
      case 'seller-chat':
        return (
          <div className="fixed inset-0 z-[200] flex flex-col h-[100dvh] bg-white dark:bg-slate-900 overflow-hidden">
              <ChatLayout
                  isMobile={true}
                  onClose={() => startTransition(() => setCurrentView('seller-inbox'))}
                  user={user}
                  isDarkMode={isDarkMode}
                  chatTab="seller"
                  chatBuyerId={activeChatBuyerId}
                  isSellerView={true}
                  setChatSellerId={() => {}}
                  isChatMenuOpen={isChatMenuOpen}
                  setIsChatMenuOpen={setIsChatMenuOpen}
                  playCustomNotificationSound={playCustomNotificationSound}
                  onViewProfile={(id) => {
                    startTransition(() => {
                      setSelectedUserProfileId(id);
                      setCurrentView('user-public-profile');
                      setIsChatMenuOpen(false);
                    });
                  }}
                  onOpenProductDetail={(productId) => handleProductClick({ id: productId })}
              />
          </div>
        );

      // --- HALAMAN MENU PROFIL (MOBILE) ---
      case 'account-menu': return (
        <div className={`min-h-screen pb-24 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
          {/* Header Profil */}
          <div className={`p-6 mb-4 ${isDarkMode ? 'bg-slate-800 border-b border-slate-700' : 'bg-white border-b border-gray-100'}`}>
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-gray-200 overflow-hidden border-2 border-sky-500 p-0.5">
                <img src={user?.photoURL || 'https://via.placeholder.com/150'} alt="Profile" className="w-full h-full object-cover rounded-full" />
              </div>
              <div>
                <h2 className={`font-bold text-lg ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{user?.displayName || 'Pengguna'}</h2>
                <p className={`text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>{user?.email}</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="px-2 py-0.5 bg-sky-100 text-sky-700 text-[10px] font-bold rounded-full">Member</span>
                  {user?.role === 'driver' && <span className="px-2 py-0.5 bg-green-100 text-green-700 text-[10px] font-bold rounded-full">Driver</span>}
                </div>
              </div>
            </div>
          </div>

          {/* Menu List */}
          <div className={`mx-4 rounded-2xl overflow-hidden shadow-sm border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
            {[
              { label: 'Profil Saya', icon: <Contact size={20} />, action: () => startTransition(() => setCurrentView('profile')) },
              { label: user?.sellerInfo?.isVerifiedSeller ? 'Toko Saya (Dashboard)' : 'Mulai Jualan', icon: <TrengdiIcon name="store" />, action: () => startTransition(() => setCurrentView('dashboard-seller')) },
              { label: 'Chat Pelanggan', icon: <TrengdiIcon name="chat" />, action: () => startTransition(() => setCurrentView('seller-inbox')), hidden: !user?.sellerInfo?.isVerifiedSeller },
              { label: 'Pesanan Saya', icon: <TrengdiIcon name="orders" />, action: () => openOrderHistory(previousView) },
              { label: 'Alamat & Lokasi', icon: <TrengdiIcon name="location" />, action: () => { setPreviousView('account-menu'); startTransition(() => setCurrentView('address')); } },
              { label: 'Admin Panel', icon: <LayoutDashboard size={20} />, action: () => startTransition(() => setCurrentView('admin-dashboard')), hidden: user?.email !== 'pushmate.id@gmail.com' },
              { label: 'Pusat Bantuan', icon: <TrengdiIcon name="support" />, action: () => startTransition(() => setCurrentView('help')) },
            ].map((item, idx) => (
              !item.hidden && (
                <button 
                  key={idx} 
                  onClick={item.action}
                  className={`w-full flex items-center justify-between p-4 border-b last:border-0 transition-colors ${isDarkMode ? 'border-slate-700 hover:bg-slate-700 text-gray-200' : 'border-gray-50 hover:bg-gray-50 text-gray-700'}`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg ${isDarkMode ? 'bg-slate-700 text-gray-400' : 'bg-gray-100 text-gray-500'}`}>{item.icon}</div>
                    <span className="font-medium text-sm">{item.label}</span>
                  </div>
                  <ChevronRight size={16} className="text-gray-400" />
                </button>
              )
            ))}
          </div>

          {/* Logout Button */}
          <div className="mx-4 mt-6">
            <button onClick={() => signOut(auth)} className="w-full py-3 rounded-xl bg-red-50 text-red-600 font-bold text-sm flex items-center justify-center gap-2 hover:bg-red-100 transition-colors">
              <LogOut size={18} /> Keluar Akun
            </button>
          </div>
        </div>
      );

      default: return ( 
        <>
      {/* 1. Hero Section (Coverflow Effect) */}
      {!hasLoadedBanners && banners.length === 0 && <div className="mx-auto w-3/4 aspect-[21/9] rounded-xl bg-slate-200 animate-pulse" role="status" aria-label="Memuat banner" />}
      {banners.length > 0 && <div
        className="trengdi-promos relative w-full overflow-hidden bg-cover bg-center"
        style={{ backgroundImage: homeBgStatic ? `url(${homeBgStatic})` : undefined }}
      >
        {/* Overlay Gelap biar konten tetap terbaca di atas background */}
        {homeBgStatic && <div className="absolute inset-0 bg-black/40 pointer-events-none"></div>}

        <div className="max-w-6xl mx-auto px-4 relative z-10">
          <HomeBannerSlider banners={banners} />
        </div>
        
        {/* Wave SVG Separator */}
        {homeBgStatic && <div className="absolute -bottom-[1px] left-0 w-full overflow-hidden leading-[0] z-20">
          <svg 
            viewBox="0 0 1200 120" 
            preserveAspectRatio="none" 
            className="relative block w-full h-[20px] md:h-[100px]"
          >
            {/* LAYER 1 (HIJAU): Tetap di atas sebagai frame belakang */}
            <path 
              d="M0,30 C200,30 400,110 600,110 C800,110 1000,30 1200,30 L1200,120 L0,120 Z" 
              className="fill-emerald-500/30" 
            />
            
            {/* LAYER 2 (PUTIH): REVISI - Tengah diturunin, Pinggir dibikin lebih bawah */}
            <path 
              d="M0,100 C300,110 400,45 600,45 C800,45 900,110 1200,100 L1200,120 L0,120 Z" 
              style={{ fill: 'var(--bg-main)' }}
            />
          </svg>
        </div>}
      </div>}

      {/* 3. Category Menu (Mobile Grid & Desktop Sticky) */}
      
      {/* MOBILE: TrengdiGo Banner (Tetap di Atas Kategori) */}
      <div className="md:hidden mt-8 mb-6 w-full">
        <div className="max-w-7xl mx-auto px-4">
          <div className="relative isolate flex min-h-[66px] w-full items-center gap-1.5 overflow-visible rounded-[18px] bg-gradient-to-r from-[#002B5B] via-[#004A8F] to-[#0077C2] py-2.5 pl-2.5 pr-[3.15rem] text-white shadow-lg">
            <div className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-500"><ShieldCheck className="h-4 w-4 text-white" strokeWidth={2.5} /></span>
              <div className="min-w-0">
                <h2 className="whitespace-nowrap text-[11px] font-extrabold leading-tight">Butuh Tebengan?</h2>
                <p className="mt-0.5 whitespace-nowrap text-[8px] leading-tight text-blue-100">Ojek mahasiswa hemat &amp; aman!</p>
              </div>
            </div>
            <button onClick={() => startTransition(() => setCurrentView('niagago'))} className="relative z-10 mr-2 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white px-2 py-1.5 text-[9px] font-extrabold text-[#002B5B] shadow-md transition hover:bg-blue-50 active:scale-95">
              Buka TrengdiGo <ArrowRight size={11} className="shrink-0 text-orange-500" />
            </button>
            {niagaGoMascotUrl && <img src={niagaGoMascotUrl} alt="Maskot TrengdiGo naik motor" loading="lazy" className="pointer-events-none absolute right-0.5 bottom-1.5 z-20 h-[130%] w-14 object-contain object-bottom" />}
          </div>
        </div>
      </div>

      {/* MOBILE: Grid Menu (4 Columns) */}
      <div className="trengdi-mobile-categories md:hidden px-4 mt-6 mb-6">
        <div className="grid grid-cols-4 gap-4">
          {navCategories.map((cat, index) => (
            <button
              key={cat.name}
              onClick={() => {
                setActiveCategoryIndex(index);
                scrollToSection(cat.name);
              }}
              className="flex flex-col items-center gap-2 group"
            >
            <div className={`trengdi-category-icon p-2 rounded-2xl overflow-hidden shadow-sm transition-transform group-active:scale-95 ${isDarkMode ? 'bg-slate-800 text-white border border-slate-700' : 'bg-white border'}`}>
                <ImageWithFallback
                  src={typeof bannerImages[cat.key] === 'object' ? bannerImages[cat.key]?.url : bannerImages[cat.key]}
                  alt={cat.name}
                  className="w-12 h-12 object-contain bg-transparent"
                  style={{ backgroundColor: 'transparent' }}
                  fallback={cat.icon}
                />
              </div>
              <span className={`text-[10px] font-medium text-center leading-tight ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>{cat.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* DESKTOP: Sticky Horizontal Nav */}
      <div className="hidden md:block sticky top-[68px] z-40 py-2 mt-6 mb-6">
        <div className="max-w-7xl mx-auto px-4">
          <div className={`trengdi-category-bar p-2 rounded-2xl border transition-all ${isDarkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-white border-slate-200 shadow-sm'}`}>
            <div 
              className="relative flex items-center justify-start gap-4 overflow-x-auto p-1 no-scrollbar"
              style={{ msOverflowStyle: 'none', scrollbarWidth: 'none' }}
            >
              <style dangerouslySetInnerHTML={{__html: `
                .no-scrollbar::-webkit-scrollbar {
                  display: none;
                }
              `}} />
              {/* Sliding Capsule Background */}
              <div
                className={`absolute top-1 bottom-1 rounded-full transition-all duration-300 ease-out shadow-lg ${isDarkMode ? 'bg-slate-700' : 'bg-white'} ${navCategories[activeCategoryIndex].color}`}
                style={{
                  left: capsuleStyle.left,
                  width: capsuleStyle.width,
                  opacity: capsuleStyle.opacity,
                  border: isDarkMode ? '1px solid #334155' : '1px solid #e2e8f0'
                }}
              />
              
              {navCategories.map((cat, index) => (
                <button
                  key={cat.name}
                  ref={el => tabsRef.current[index] = el}
                  onClick={() => {
                    setActiveCategoryIndex(index);
                    scrollToSection(cat.name);
                  }}
                  className={`trengdi-category-tab relative z-10 px-4 py-2 md:px-6 md:py-3 text-xs md:text-base font-bold whitespace-nowrap transition-colors ${
                    activeCategoryIndex === index
                      ? (isDarkMode ? 'text-white' : 'text-[#a34300]')
                      : (isDarkMode ? 'text-gray-400 hover:text-gray-200' : 'text-gray-500 hover:text-gray-700')
                  }`}
                >
              <div className="flex items-center gap-2">
                <ImageWithFallback
                  src={typeof bannerImages[cat.key] === 'object' ? bannerImages[cat.key]?.url : bannerImages[cat.key]}
                  alt=""
                  className="w-5 h-5 object-contain bg-transparent"
                  style={{ backgroundColor: 'transparent' }}
                  fallback={cat.icon}
                />
                {cat.name}
              </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* DESKTOP: TrengdiGo Banner (Pindah ke Bawah Kategori & Full Width) */}
      <div ref={niagaGoRef} className="hidden md:block scroll-mt-40 mt-8 w-full">
        <div className="max-w-7xl mx-auto px-4">
          <div className="relative isolate flex min-h-[112px] w-full items-center gap-5 overflow-visible rounded-[20px] bg-gradient-to-r from-[#002B5B] via-[#004A8F] to-[#0077C2] px-6 py-5 pr-48 text-white shadow-lg">
            <div className="relative z-10 flex min-w-0 flex-1 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500"><ShieldCheck className="h-7 w-7 text-white" strokeWidth={2.5} /></span>
              <div>
                <h2 className="text-2xl font-extrabold">Butuh Tebengan?</h2>
                <p className="mt-1 text-sm text-blue-100">Ojek mahasiswa hemat &amp; aman!</p>
              </div>
            </div>
            <button onClick={() => startTransition(() => setCurrentView('niagago'))} className="relative z-10 inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-extrabold text-[#002B5B] shadow-lg transition hover:bg-blue-50 active:scale-95">
              Buka TrengdiGo <ArrowRight size={17} className="text-orange-500" />
            </button>
            {niagaGoMascotUrl && <img src={niagaGoMascotUrl} alt="Maskot TrengdiGo naik motor" loading="lazy" className="pointer-events-none absolute -right-1 bottom-0 z-20 h-[130%] w-44 object-contain object-bottom" />}
          </div>
        </div>
      </div>

      {flashProducts.length > 0 && (
        <section className="mx-auto mb-6 mt-4 max-w-7xl px-4">
          <div className="rounded-2xl bg-gradient-to-r from-blue-900 to-sky-600 p-4 text-white shadow-lg md:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-black italic md:text-3xl">⚡ Flash Sale</h2>
                {flashDeal?.isActive && <FlashSaleCountdown endTime={flashDeal.endTime} />}
              </div>
              <button type="button" onClick={() => setCurrentView('flash-sale')} className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-blue-800">Lihat Semua</button>
            </div>
            <div className="flex snap-x gap-3 overflow-x-auto pb-2">
              {flashProducts.map(product => (
                <div key={product.id} className="w-36 shrink-0 snap-start md:w-44">
                  <ProductCard home product={product} onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 3. Content Sections */}
      <div className="trengdi-catalog max-w-7xl mx-auto px-4 space-y-10 pb-10 mt-6 text-left">
        
        {/* SECTION: Populer */}
        <div ref={populerRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Populer & Rekomendasi</h2>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {!hasLoadedProducts && products.length === 0 ? Array.from({ length: 6 }, (_, i) => <ProductCardSkeleton key={i} />) : products && products.length > 0 ? products.map((product) => (
              <ProductCard home 
                key={product.id} 
                product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl || 'https://via.placeholder.com/150', price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}}
                className="product-card-home"
                onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)}
              />
            )) : (
               <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Isi Pulsa */}
        <div ref={pulsaRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('topup')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Isi Pulsa & Paket Data
            </h2>
            <button onClick={() => setCurrentView('topup')} className="text-sky-600 text-sm font-bold hover:underline">Buka Menu</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Isi Pulsa').slice(0, 6).map((product) => (
              <ProductCard home key={product.id} product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl, price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}} className="product-card-home" onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
            ))}
            {products.filter(p => p.category === 'Isi Pulsa').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Makan */}
        <div ref={makanRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('food')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Trengdi Food
            </h2>
            <button onClick={() => setCurrentView('food')} className="text-sky-600 text-sm font-bold hover:underline">Lihat Semua</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Niaga Food').slice(0, 6).map((product) => (
              <ProductCard home key={product.id} product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl, price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}} className="product-card-home" onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
            ))}
            {products.filter(p => p.category === 'Niaga Food').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Skin Care */}
        <div ref={skincareRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('skincare')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Skin Care Glowing
            </h2>
            <button onClick={() => setCurrentView('skincare')} className="text-sky-600 text-sm font-bold hover:underline">Lihat Semua</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Skin Care').slice(0, 6).map((product) => (
              <ProductCard home key={product.id} product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl, price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}} className="product-card-home" onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
            ))}
            {products.filter(p => p.category === 'Skin Care').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Fashion */}
        <div ref={fashionRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('fashion')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Fashion Terkini
            </h2>
            <button onClick={() => setCurrentView('fashion')} className="text-sky-600 text-sm font-bold hover:underline">Lihat Semua</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Fashion').slice(0, 6).map((product) => (
              <ProductCard home key={product.id} product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl, price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}} className="product-card-home" onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
            ))}
            {products.filter(p => p.category === 'Fashion').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Jasa */}
        <div ref={jasaRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('jasa')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Jasa Mahasiswa
            </h2>
            <button onClick={() => setCurrentView('jasa')} className="text-sky-600 text-sm font-bold hover:underline">Lihat Semua</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Jasa').slice(0, 6).map((product) => (
              <ProductCard home key={product.id} product={{...product, flashQuote: getFlashPrice(product, flashDeal), image: product.mediaUrl, price: `Rp ${(parseInt(product.price) || 0).toLocaleString('id-ID')}`}} className="product-card-home" onClick={() => handleProductClick(product)} onPrefetch={() => warmProductDetail(product)} />
            ))}
            {products.filter(p => p.category === 'Jasa').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

        {/* SECTION: Top Up Game */}
        <div ref={gameRef} className="scroll-mt-40 home-lazy-section">
          <div className="flex items-start justify-between mb-6">
            <h2 
              onClick={() => setCurrentView('digital-center')}
              className={`text-sm md:text-xl font-azonix font-bold uppercase tracking-wider cursor-pointer hover:text-sky-500 transition-colors ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}
            >
              Top Up Game
            </h2>
            <button onClick={() => setCurrentView('digital-center')} className="text-sky-600 text-sm font-bold hover:underline">Lihat Semua</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {products.filter(p => p.category === 'Game').slice(0, 6).map((product) => (
              <div 
                key={product.id}
                onClick={() => handleGameSelect({ ...product, fields: product.inputFields })}
                className={`rounded-xl border p-3 flex flex-col items-center justify-center gap-3 cursor-pointer transition-all hover:-translate-y-1 hover:shadow-lg ${isDarkMode ? 'bg-slate-800 border-slate-700 hover:border-sky-500' : 'bg-white border-gray-100 hover:border-sky-200'}`}
              >
                <div className={`w-full aspect-square rounded-lg overflow-hidden ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                  <img src={product.mediaUrl || 'https://via.placeholder.com/150'} alt={product.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                </div>
                <div className="text-center w-full">
                  <p className={`text-sm font-bold line-clamp-1 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{product.name}</p>
                  <div className={`font-black text-sm md:text-base mt-1 ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>
                    <span className="text-xs font-medium mr-0.5">Rp</span>
                    <span>{parseInt(product.price).toLocaleString('id-ID')}</span>
                  </div>
                </div>
              </div>
            ))}
            {products.filter(p => p.category === 'Game').length === 0 && (
                <p className={`col-span-full text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Produk belum tersedia</p>
            )}
          </div>
        </div>

      </div>

      {/* FOOTER */}
      <footer className="trengdi-footer text-white pt-16 pb-8 mt-auto border-t border-slate-800 relative overflow-hidden">
        {/* Background Image Layer (Saturated) */}
        {footerBg && (
            <div 
                className="absolute inset-0 bg-cover bg-center z-0"
                style={{ 
                    backgroundImage: `url(${footerBg})`,
                    filter: 'saturate(1.5) contrast(1.1)' // Boost warna biar seger
                }}
            ></div>
        )}
        
        {/* Gradient Overlay (Premium Look) */}
        {footerBg && (
            <div className="absolute inset-0 bg-gradient-to-t from-[#0f172a] via-[#0f172a]/80 to-transparent z-0"></div>
        )}

        <div className="max-w-7xl mx-auto px-4 relative z-10" style={{ textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mb-12">
            {/* Kolom 1: Brand */}
            <div>
              <h3 className="mb-4 trengdi-footer-brand">
                <BrandWordmark />
              </h3>
              <p className="text-slate-200 text-sm leading-relaxed font-medium">
                Trengdi - Solusi Top Up Game, Voucher, dan Fashion Terlengkap & Terpercaya di Indonesia.
              </p>
            </div>

            {/* Kolom 2: Layanan */}
            <div className="border-b border-slate-800 md:border-none pb-4 md:pb-0">
              <h4 className="font-bold text-lg mb-4 text-sky-400 drop-shadow-md">Layanan Kami</h4>
              <ul className="space-y-3 text-sm text-slate-200 font-medium">
                <li><button onClick={() => { startTransition(() => setCurrentView('digital-center')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Top Up Game</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('topup')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Pulsa & Data</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('fashion')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Fashion Pria & Wanita</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('food')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Makan Hemat</button></li>
              </ul>
            </div>

            {/* Kolom 3: Informasi */}
            <div className="border-b border-slate-800 md:border-none pb-4 md:pb-0">
              <h4 className="font-bold text-lg mb-4 text-sky-400 drop-shadow-md">Informasi</h4>
              <ul className="space-y-3 text-sm text-slate-200 font-medium">
                <li><button onClick={() => { startTransition(() => setCurrentView('about')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Tentang Kami</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('terms')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Syarat & Ketentuan</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('privacy')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Kebijakan Privasi</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('refund')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Kebijakan Pengembalian Dana</button></li>
                <li><button onClick={() => { startTransition(() => setCurrentView('help')); window.scrollTo(0,0); }} className="hover:text-sky-300 transition-colors text-left">Pusat Bantuan</button></li>
              </ul>
            </div>

            {/* Kolom 4: Sosmed */}
            <div className="pb-4 md:pb-0">
              <h4 className="font-bold text-lg mb-4 text-sky-400 drop-shadow-md">Ikuti Kami</h4>
              <div className="flex gap-4">
                <a href="https://www.instagram.com/sobatniaga_offic?igsh=cWJrcTNkaXN2dGRx" target="_blank" rel="noreferrer" className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white hover:bg-pink-600 hover:border-pink-600 transition-all shadow-lg">
                  <Instagram size={20} />
                </a>
                <a href="https://wa.me/6289517587498" target="_blank" rel="noreferrer" className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white hover:bg-green-600 hover:border-green-600 transition-all shadow-lg">
                  <MessageCircle size={20} />
                </a>
                <a href="#" className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center text-white hover:bg-red-600 hover:border-red-600 transition-all shadow-lg">
                  <Mail size={20} />
                </a>
              </div>
            </div>
          </div>

          <div className="border-t border-white/10 pt-8 text-center">
            <p className="text-slate-300 text-sm font-medium">© 2026 Trengdi. All Rights Reserved.</p>
          </div>
        </div>
      </footer>
        </>
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col transition-colors duration-300" style={{ backgroundColor: 'var(--bg-main)' }}>
      {/* Global Header (Sticky) */}
      <nav className={`trengdi-header sticky top-0 z-[100] backdrop-blur-md transition-all duration-300 border-b ${isDarkMode ? 'bg-slate-900/90 border-white/5' : 'bg-white/95 border-slate-200'}`}>
        <div className="max-w-7xl mx-auto px-3 md:px-4 py-2 md:py-3 flex items-center justify-between gap-2 md:gap-8">
          {/* Left: Brand or Back Button */}
          <div className="hidden md:flex flex-shrink-0 items-center gap-2 md:gap-3">
            <button type="button" aria-label="Trengdi, ke beranda" onClick={() => startTransition(() => setCurrentView('home'))}><BrandWordmark /></button>
          </div>
          <button type="button" className="shrink-0 md:hidden" aria-label="Trengdi, ke beranda" onClick={() => startTransition(() => setCurrentView('home'))}><FoxMark className="h-9 w-9" /></button>

          {/* Center: Search Bar (Hidden on mobile if needed, or simplified) */}
          <form 
            className="flex-1 relative" 
            ref={searchRef}
            onSubmit={(e) => {
              e.preventDefault(); // Penahan agar tidak reload!
              if (searchQuery.trim() !== '') {
                startTransition(() => {
                  setActiveSearchQuery(searchQuery.trim());
                  setPreviousView(currentView);
                  setCurrentView('search-results');
                  setShowSuggestions(false);
                });
                if (e.target.querySelector('input')) e.target.querySelector('input').blur();
              }
            }}
          >
            <div className="absolute inset-y-0 left-0 pl-2 md:pl-3 flex items-center pointer-events-none">
              <Search size={16} className="text-gray-400 md:w-[18px] md:h-[18px]" />
            </div>
            <input
              type="text"
              enterKeyHint="search" // Ganti tombol Enter di HP jadi ikon Search
              className="trengdi-search block w-full pl-8 md:pl-10 pr-2 md:pr-3 py-2 md:py-2.5 border rounded-full text-xs md:text-sm focus:ring-2 focus:ring-orange-500 transition-all theme-card theme-text placeholder:text-gray-400"
              placeholder="Cari di Trengdi..."
              value={searchQuery}
              onChange={handleSearchInput}
              onFocus={(e) => {
                if (window.innerWidth < 768) {
                  e.target.blur(); // Cegah keyboard muncul di halaman home
                  startTransition(() => { setCurrentView('search-page'); });
                } else if (searchQuery.trim().length > 0) {
                  setShowSuggestions(true);
                }
              }}
            />
            
            {/* Auto-Suggestions Dropdown */}
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 rounded-xl shadow-lg border z-50 overflow-hidden theme-card">
                {suggestions.map((product) => (
                  <div
                    key={product.id}
                    onClick={() => handleSuggestionClick(product.name)}
                    className="px-4 py-3 hover:bg-gray-100 dark:hover:bg-slate-700 cursor-pointer flex items-center gap-3 transition-colors border-b border-gray-50 dark:border-slate-700 last:border-0"
                  >
                    <Search size={14} className="text-gray-400" />
                    <span className="text-sm theme-text line-clamp-1 font-medium">{product.name}</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Right: Icons */}
          <div className="flex items-center gap-1.5 md:gap-3 theme-text">
            {isLoading ? (
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-[30px] w-[64px] animate-pulse rounded-full bg-slate-200 md:h-[38px] md:w-[80px] dark:bg-slate-700" />
                <span className="h-[30px] w-[64px] animate-pulse rounded-full bg-sky-200 md:h-[38px] md:w-[80px] dark:bg-slate-700" />
              </div>
            ) : !user ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openLogin('register')}
                  className="trengdi-header-outline rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition-colors md:px-4 md:text-sm"
                >
                  Daftar
                </button>
                <button
                  type="button"
                  onClick={() => openLogin('login')}
                  className="trengdi-button-primary rounded-full px-2.5 py-1.5 text-[11px] font-bold transition-colors md:px-4 md:text-sm"
                >
                  Login
                </button>
              </div>
            ) : (
            <>
            {/* Notifikasi Dropdown */}
            <div className="relative">
              <button 
                onClick={() => {
                  setIsNotificationOpen(!isNotificationOpen);
                  setIsProfileOpen(false);
                }}
                className={`relative flex items-center p-1.5 md:p-2 rounded-full transition-all active:text-orange-500 active:bg-orange-500/10 ${isNotificationOpen ? 'text-orange-500 bg-orange-500/10' : 'hover:text-orange-500 hover:bg-orange-500/10'}`}
              >
                <BellRing size={22} aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold w-4 h-4 flex items-center justify-center rounded-full ring-2 ring-white animate-in zoom-in">
                    {unreadCount}
                  </span>
                )}
              </button>

              {isNotificationOpen && (
                <div ref={notificationRef} className="absolute right-0 mt-2 w-60 md:w-80 rounded-xl shadow-lg border z-50 overflow-hidden theme-card origin-top-right">
                  <div className="px-4 py-3 border-b border-gray-100 flex justify-between items-center bg-white">
                    <h3 className="font-bold theme-text text-sm">Notifikasi</h3>
                    <div className="flex gap-2">
                      <button onClick={handleMarkAllRead} className="text-xs text-sky-600 font-medium hover:underline">Baca Semua</button>
                      <button onClick={handleClearAllNotifications} className="text-xs text-red-500 font-medium hover:underline"><Trash2 size={12}/></button>
                    </div>
                  </div>
                  
                  <div className="max-h-[400px] overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-gray-400 text-sm">Belum ada notifikasi</div>
                    ) : (
                      notifications.map((notif) => {
                        const style = getNotifStyle(notif.type);
                        return (
                        <div 
                          key={notif.id} 
                          onClick={() => handleNotificationClick(notif)}
                          className={`px-4 py-3 flex gap-3 border-b hover:opacity-90 transition-colors cursor-pointer ${!notif.isRead ? 'bg-blue-50/10' : 'theme-card'}`}
                        >
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 shadow-sm ${style.color}`}>
                            {style.icon}
                          </div>
                          <div className="flex-1">
                            <div className="flex justify-between items-start">
                              <h4 className={`text-sm ${notif.status === 'unread' ? 'font-bold theme-text' : 'font-medium theme-text-muted'}`}>{notif.title}</h4>
                              {notif.status === 'unread' && <div className="w-2 h-2 bg-red-500 rounded-full mt-1.5"></div>}
                            </div>
                            <p className="text-xs theme-text-muted line-clamp-2 mt-0.5 leading-relaxed">{notif.message}</p>
                            <p className="text-[10px] text-gray-400 mt-1">{getTimeAgo(notif.createdAt)}</p>
                          </div>
                        </div>
                      )})
                    )}
                  </div>

                  <button className="w-full py-3 text-center text-sm font-bold text-sky-600 hover:bg-opacity-10 hover:bg-sky-500 transition-colors border-t theme-card">
                    Lihat Semua Notifikasi
                  </button>
                </div>
              )}
            </div>

            {/* Cart Icon with Badge */}
            <button 
              onClick={openCart}
              className={`relative p-1.5 md:p-2 rounded-full transition-all active:text-orange-500 active:bg-orange-500/10 ${currentView === 'cart' ? 'text-orange-500 bg-orange-500/10' : 'hover:text-orange-500 hover:bg-orange-500/10'}`}
            >
              <TrengdiIcon name="basket" size={22} />
              {cartCount > 0 && (
                <span className="absolute top-0 right-0 bg-red-500 text-white text-[10px] font-bold w-4 h-4 flex items-center justify-center rounded-full ring-2 ring-white">
                  {cartCount}
                </span>
              )}
            </button>
            
            {/* Profil Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsProfileOpen(!isProfileOpen)}
                className={`flex items-center focus:outline-none p-0.5 md:p-1 rounded-full transition-all active:text-orange-500 active:bg-orange-500/10 ${isProfileOpen ? 'text-orange-500 bg-orange-500/10' : 'hover:text-orange-500 hover:bg-orange-500/10'}`}
              >
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="Profile" className="w-7 h-7 md:w-8 md:h-8 rounded-full border border-gray-200 object-cover" />
                ) : (
                  <User size={20} className="md:w-[22px] md:h-[22px]" />
                )}
              </button>

              {isProfileOpen && (
                <div ref={dropdownRef} className="absolute right-0 mt-2 w-48 rounded-xl shadow-lg border py-2 z-50 theme-card">
                  <div className="px-4 py-2 border-b border-gray-100 mb-1 ">
                    <p className="text-sm font-bold theme-text">Halo, {user.displayName || 'User'}!</p>
                  </div>
                  <button onClick={() => startTransition(() => { setCurrentView('profile'); setIsProfileOpen(false); })} className="block w-full text-left px-4 py-2 text-sm theme-text hover:text-sky-600">Profil Saya</button>
                  <button onClick={() => { openOrderHistory(currentView); setIsProfileOpen(false); }} className="block w-full text-left px-4 py-2 text-sm theme-text hover:text-sky-600">Pesanan Saya</button>
                  {user?.email === 'pushmate.id@gmail.com' && ( // Admin Dashboard
                    <button onClick={() => startTransition(() => { setCurrentView('admin-dashboard'); setIsProfileOpen(false); })} className="block w-full text-left px-4 py-2 text-sm theme-text hover:text-sky-600">Admin Dashboard</button>
                  )}
                  <button onClick={() => startTransition(() => { setPreviousView(currentView); setCurrentView('address'); setIsProfileOpen(false); })} className="block w-full text-left px-4 py-2 text-sm theme-text hover:text-sky-600">Alamat Lokasi</button>
                  <div className="border-t border-gray-100 my-1"></div>
                  <button onClick={() => signOut(auth)} className="block w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 font-medium">Log Out</button>
                </div>
              )}
            </div>
            </>
            )}
          </div>
        </div>
      </nav>

      {/* MAIN CONTENT AREA - INI YANG TADI ILANG BRO! */}
      <main className="flex-1">
        <Suspense fallback={<div className="flex flex-col items-center justify-center py-20 opacity-50"><Loader2 size={40} className="animate-spin text-sky-500 mb-2" /><p className="text-sm">Memuat...</p></div>}>
          {renderContent()}
        </Suspense>
      </main>

      {selectedProductId && (
        <Suspense fallback={<div className="fixed inset-0 z-[2500] bg-white p-4" role="status" aria-label="Memuat detail"><div className="mx-auto max-w-xl"><ProductCardSkeleton /></div></div>}>
          <ProductDetail
            product={products.find((item) => String(item.id) === selectedProductId) || null}
            productId={selectedProductId}
            isModal
            onBack={() => setSelectedProductId(null)}
            onRequireLogin={openLogin}
            onGoToCart={() => {
              setSelectedProductId(null);
              openCart();
            }}
            onVisitStore={(sellerId) => {
              setSelectedProductId(null);
              handleVisitStore(sellerId);
            }}
            onChatWithProduct={(product) => {
              setSelectedProductId(null);
              handleChatWithProduct(product);
            }}
          />
        </Suspense>
      )}

      {/* Modal Top Up Game (Global) */}
      {selectedGame && TopUpModal && (
        <TopUpModal 
          game={selectedGame} 
          user={user} 
          onClose={() => setSelectedGame(null)} />
      )}

      {/* Customer Service Chat Widget */}
      {currentView !== 'chat' && !isDesktopChatOpen && (
        <DraggableChatWidget
            onClick={() => {
              if (!requireLogin()) return;
              if (window.innerWidth >= 768) setIsDesktopChatOpen(true);
              else startTransition(() => setCurrentView('chat'));
            }}
            icon={chatIcon}
        />
      )}

      {/* Desktop Chat Popup */}
      {isDesktopChatOpen && (
        <div ref={desktopChatRef} className="hidden md:flex fixed bottom-5 right-5 z-[1100] w-[320px] h-[450px] bg-white dark:bg-slate-900 rounded-none shadow-2xl border border-gray-200 dark:border-slate-700 flex-col overflow-hidden animate-in slide-in-from-bottom-4 fade-in">
            <ChatLayout 
                isMobile={false} 
                onClose={() => setIsDesktopChatOpen(false)} 
                user={user}
                isDarkMode={isDarkMode} 
                chatTab={chatTab} 
                setChatTab={setChatTab}
                chatSellerId={chatSellerId}
                setChatSellerId={setChatSellerId}
                isChatMenuOpen={isChatMenuOpen} 
                setIsChatMenuOpen={setIsChatMenuOpen} 
                playCustomNotificationSound={playCustomNotificationSound}
                onViewProfile={(id) => {
                  startTransition(() => {
                    setSelectedUserProfileId(id);
                    setCurrentView('user-public-profile');
                    setIsChatMenuOpen(false);
                  });
                }}
              pendingProduct={pendingProduct}
              setPendingProduct={setPendingProduct}
              onOpenInstantMenu={() => setIsInstantMenuOpen(true)}
              onOpenProductDetail={(productId) => handleProductClick({ id: productId })}
            />

            {/* Desktop Quick Menu Overlay */}
            {isInstantMenuOpen && chatTab === 'admin' && (
                <div className="absolute inset-0 z-[10] flex flex-col justify-end animate-in fade-in duration-300">
                    <div className="absolute inset-0 bg-black/20" onClick={() => setIsInstantMenuOpen(false)}></div>
                    <div className={`relative w-full rounded-t-2xl p-4 shadow-2xl transition-colors animate-in slide-in-from-bottom-6 duration-300 ${isDarkMode ? 'bg-slate-800 border-t border-slate-700' : 'bg-white border-t border-gray-100'}`}>
                        <div className="w-10 h-1 bg-gray-300 dark:bg-slate-700 rounded-full mx-auto mb-4"></div>
                        
                        <div className="mb-4">
                            <h3 className={`text-sm font-black mb-1 ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>Pesan Instan</h3>
                            <p className={`text-[10px] leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-gray-600'}`}>
                                Hai <span className="font-bold text-sky-500">{user?.displayName || 'Kak'}</span>, ada kendala apa?
                            </p>
                        </div>

                        <div className="space-y-2">
                            {chatbotMenu.map((option, i) => (
                                <button 
                                    key={i} 
                                    onClick={() => handleChatBotClick(option)}
                                    className={`w-full text-left p-2.5 rounded-xl border font-bold text-[10px] transition-all active:scale-[0.98] flex items-center justify-between group ${isDarkMode ? 'bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600' : 'bg-gray-50 border-gray-100 text-gray-700 hover:bg-sky-50 hover:border-sky-100'}`}
                                >
                                    <span className="truncate pr-2">{option.label}</span>
                                    <ChevronRight size={14} className="text-gray-400 shrink-0" />
                                </button>
                            ))}
                        </div>
                        <button 
                            onClick={() => setIsInstantMenuOpen(false)}
                            className="w-full mt-4 py-2 text-[10px] font-black text-gray-400 uppercase tracking-widest"
                        >
                            Tutup
                        </button>
                    </div>
                </div>
            )}
        </div>
      )}

      {/* Custom Pop-up Promo: gambar transparan melayang, overlay redup, bayangan mengikuti objek */}
      {showPromoPopup && promoPopupData && currentView === 'home' && (
        <div className={`fixed inset-0 z-[2600] flex items-center justify-center p-4 home-promo ${promoClosing ? "home-promo-closing" : ""}`} role="dialog" aria-modal="true" aria-label="Promo Trengdi">
          <div className="absolute inset-0 bg-black/50 home-promo-overlay" onClick={closePromoPopup} />
          <div className="relative home-promo-panel">
            <img
              src={promoPopupData.imageUrl}
              alt="Promo Trengdi"
              onClick={handlePromoPopupClick}
              draggable={false}
              className={`max-h-[76dvh] w-auto max-w-[88vw] object-contain bg-transparent drop-shadow-[0px_10px_25px_rgba(0,0,0,0.45)] cursor-pointer select-none`}
            />
            <button
              type="button"
              onClick={closePromoPopup}
              aria-label="Tutup promo"
              className="absolute -top-3 -right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-800 shadow-xl transition-transform hover:scale-105 active:scale-90"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* Mobile navigation */} 
      {!['cart', 'payment', 'niagago', 'admin-dashboard', 'chat', 'seller-inbox'].includes(currentView) && (
        <BottomNavigation
          dark={isDarkMode}
          activeTab={{ home: 'home', 'niaga-video': 'video', chat: 'chat', profile: 'profile', 'account-menu': 'profile' }[currentView]}
          onChange={tab => {
            if (tab === 'chat') {
              if (!requireLogin()) return;
              startTransition(() => {
                setChatSellerId(null);
                setChatTab('admin');
                setCurrentView('chat');
              });
            } else if (tab === 'profile') {
              if (!user) { openLogin('login'); return; }
              startTransition(() => { setPreviousView(currentView); setCurrentView('account-menu'); });
            } else {
              startTransition(() => setCurrentView(tab === 'video' ? 'niaga-video' : 'home'));
            }
          }}
        />
      )}
    </div>
  );
};

// --- DRAGGABLE CHAT WIDGET ---
const DraggableChatWidget = ({ onClick, icon }) => {
  const [position, setPosition] = useState({ x: window.innerWidth - 80, y: window.innerHeight - 160 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef(null);
  const offset = useRef({ x: 0, y: 0 });
  const isMouseDown = useRef(false); // Track mouse state

  const handleStart = (clientX, clientY) => {
    isMouseDown.current = true;
    if (dragRef.current) {
        const rect = dragRef.current.getBoundingClientRect();
        offset.current = { x: clientX - rect.left, y: clientY - rect.top };
    }
  };

  const handleMove = (clientX, clientY) => {
    if (!isMouseDown.current) return;
    setIsDragging(true);
    setPosition({
        x: clientX - offset.current.x,
        y: clientY - offset.current.y
    });
  };

  const handleEnd = () => {
    isMouseDown.current = false;
    // Delay reset biar onClick ke-trigger duluan (kalau cuma klik) atau ke-block (kalau abis drag)
    setTimeout(() => setIsDragging(false), 100);
  };

  // Global Event Listeners untuk Mouse (Desktop)
  useEffect(() => {
    const onMouseMove = (e) => {
        if (isMouseDown.current) {
            e.preventDefault(); // Prevent text selection
            handleMove(e.clientX, e.clientY);
        }
    };
    const onMouseUp = () => {
        if (isMouseDown.current) {
            handleEnd();
        }
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  return (
    <div
        ref={dragRef}
        style={{ left: position.x, top: position.y, touchAction: 'none' }}
        className="hidden md:block fixed z-[1100] cursor-move"
        onTouchStart={(e) => handleStart(e.touches[0].clientX, e.touches[0].clientY)}
        onTouchMove={(e) => handleMove(e.touches[0].clientX, e.touches[0].clientY)}
        onTouchEnd={handleEnd}
        onMouseDown={(e) => handleStart(e.clientX, e.clientY)}
        onClick={() => { if (!isDragging) onClick(); }}
    >
        <div className="w-14 h-14 rounded-full bg-sky-600 text-white flex items-center justify-center shadow-lg hover:bg-sky-700 transition-colors border-2 border-white overflow-hidden">
            {icon ? <img src={icon} className="w-full h-full object-cover" alt="Chat" /> : <MessageCircle size={28} />}
        </div>
    </div>
  );
};
export default Home;
