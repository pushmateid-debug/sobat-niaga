import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ArrowLeft, Upload, Plus, Edit, Trash2, Package, DollarSign, Award, TrendingUp, Image as ImageIcon, Video, MoreHorizontal, Users, Calendar, Tag, Sparkles, Lock, CheckCircle, CreditCard, X, Trophy, Timer, Save, Info, Gamepad2, Menu, ChevronDown, ChevronUp, Settings, HelpCircle, Megaphone, Eye, ListOrdered, Wallet, BarChart2, Grid, PlusSquare, RotateCcw, ShoppingBag, Store, ChevronRight, XCircle, QrCode, HeartHandshake, Radio, Check, MessageCircle, LayoutDashboard, Send, Clock } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import { db, dbFirestore } from '../config/firebase';
import { uploadToCloudinary as uploadCloudinaryFile } from '../utils/cloudinaryUpload';
import { doc, getDoc, updateDoc, collection, query, where, onSnapshot, addDoc, serverTimestamp as firestoreTimestamp } from 'firebase/firestore';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { useTheme } from '../context/ThemeContext';
import { ref, get, set, push, remove, onValue, query as realQuery, orderByChild, equalTo, update, serverTimestamp } from 'firebase/database';
import confetti from 'canvas-confetti';
import SellerVerification from './SellerVerification';
import FlashSaleSeller from '../components/FlashSaleSeller';
import NiagaLiveStudio from '../components/NiagaLiveStudio';
import SellerProductReviews from '../components/SellerProductReviews';
import { marketplaceApi } from '../utils/marketplaceApi';
import Swal from 'sweetalert2';
import { Line } from 'react-chartjs-2';
import { normalizeCompetitionSettings, isCompetitionVisible } from '../utils/competitionUtils';
import { formatRupiah } from '../utils/formatIdNumber';
import { buildBatchKey, getDeliverySlot, groupFoodOrdersByBatch } from '../utils/foodBatching';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';

// Registrasi Chart.js
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

const calculateAdminFee = (amount) => { // This is for marketplace, not TrengdiGo
  if (amount < 15000) return 500;
  return 2000;
};

const isFoodOrderGroup = (items = []) => items.some((item) =>
  ['niaga food', 'trengdi food'].includes(String(item?.category || '').trim().toLowerCase())
);

const DashboardSeller = ({ user, onBack, playCustomNotificationSound, onViewInbox, reviewAction }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const [isVerifiedSeller, setIsVerifiedSeller] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard'); // State untuk Sidebar Desktop
  const [sellerInfo, setSellerInfo] = useState(null);
  
  // State Produk & Form
  const [products, setProducts] = useState([]); // State untuk menyimpan daftar produk
  const [productForm, setProductForm] = useState({
    name: '',
    brand: '',
    condition: 'Baru',
    originalPrice: '',
    description: '',
    price: '',
        fieldInputType: 'ID Only', // nilai default
    stock: '',
    category: 'Niaga Food', // Default Category
    subCategory: '', // Sub-Kategori Dinamis
    skinProblem: '', // Masalah Kulit (Skin Care)
    estimation: '', // Estimasi Pengerjaan (Jasa)
    serviceType: '', // Metode Pengiriman Jasa
    voucherCode: '', // Kode Voucher Penjual
    voucherAmount: '', // Nominal Potongan
    isActive: true, // Status Produk (Aktif/Arsip)
  });
  const [storeForm, setStoreForm] = useState({
    storeName: '',
    storeAddress: '',
    storeLat: '',
    storeLng: '',
  });
  const [mediaFile, setMediaFile] = useState(null);
  const [selectedImages, setSelectedImages] = useState([]); // Array untuk menampung {file, url, isNew}
  const [mediaPreview, setMediaPreview] = useState(null);
  const [mediaType, setMediaType] = useState('image');
  const [isUploading, setIsUploading] = useState(false);
  const [dateRange, setDateRange] = useState(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 6);
    const toLocalISO = (d) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().split('T')[0];
    };
    return { startDate: toLocalISO(start), endDate: toLocalISO(end) };
  });
  const [sellerOrders, setSellerOrders] = useState([]);
  const [foodDispatchBatches, setFoodDispatchBatches] = useState({});
  const [withdrawals, setWithdrawals] = useState([]); // State Riwayat Penarikan
  const [pendingWithdrawals, setPendingWithdrawals] = useState([]); // State Penarikan Pending
  const [incomingOrdersCount, setIncomingOrdersCount] = useState(0);
  const [saldoTertahan, setSaldoTertahan] = useState(0);
  const [saldoSiapCair, setSaldoSiapCair] = useState(0);
  const [monthlyRevenue, setMonthlyRevenue] = useState(0);
  const [monthlySalesCount, setMonthlySalesCount] = useState(0);
  const [monthlyQty, setMonthlyQty] = useState(0); // Track Total Barang Terjual
  const [leaderboard, setLeaderboard] = useState([]);
  const [daysLeft, setDaysLeft] = useState(0);
  const [compSettings, setCompSettings] = useState({ isActive: false, startDate: '', endDate: '' });
  const [eventDismissed, setEventDismissed] = useState(false);
  const prevIncomingCountRef = useRef(0);

  // Handler: seller joins competition -> write participant record and mark user as competitor
  const joinCompetition = async () => {
    if (!user?.uid) return Swal.fire('Gagal', 'User tidak terdeteksi', 'error');
    try {
      const participantRef = ref(db, `admin/competitionParticipants/${user.uid}`);
      await set(participantRef, {
        storeId: user.uid,
        storeName: sellerInfo?.storeName || '',
        joinedAt: serverTimestamp(),
        status: 'registered'
      });

      const userSellerRef = ref(db, `users/${user.uid}/sellerInfo`);
      await update(userSellerRef, { isCompetitor: true, competitionJoinedAt: serverTimestamp(), competitionRevenue: sellerInfo?.competitionRevenue || 0, competitionQty: sellerInfo?.competitionQty || 0, points_event: sellerInfo?.points_event || 0 });

      Swal.fire('Terdaftar', 'Kamu telah terdaftar di event. Semoga beruntung!', 'success');
    } catch (error) {
      console.error('Join competition error:', error);
      Swal.fire('Gagal', 'Gagal mendaftar event. Coba lagi nanti.', 'error');
    }
  };
  const isFirstLoad = useRef(true);
  const isCompetitorRef = useRef(false); // Ref untuk akses status di dalam listener

  // LOGIKA GABUNG RIWAYAT PENARIKAN (PENDING + SUKSES)
  const combinedWithdrawals = useMemo(() => {
    const pending = pendingWithdrawals.map(p => ({ ...p, status: 'pending' }));
    const success = withdrawals.map(w => ({ ...w, status: 'success' }));
    return [...pending, ...success].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [pendingWithdrawals, withdrawals]);

  // LOGIKA GABUNG PESANAN (AUTO-GROUP)
  const groupedOrders = useMemo(() => {
    const uid = user?.uid;
    if (!uid) return [];
    const foodOrders = [];
    const regularOrders = [];
    sellerOrders.forEach(order => {
      const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
      const sellerItems = items.filter(item => item && item.sellerId === uid);
      const foodOrder = isFoodOrderGroup(sellerItems);
      if (foodOrder && ['processed', 'being_prepared'].includes(order.status)) {
        const queuedBatch = Object.values(foodDispatchBatches || {}).find((batch) => batch?.orderIds?.includes(order.id));
        if (queuedBatch) return;
        const generatedBatchId = buildBatchKey(order.sellerId || uid, order.deliverySlot || getDeliverySlot(order.createdAt || Date.now()));
        const sellerBatchPrefix = `${String(order.sellerId || uid).replace(/[.#$/[\]]/g, '_')}__`;
        const baseBatchId = order.batchId?.startsWith(sellerBatchPrefix) ? order.batchId : generatedBatchId;
        let nextBatchId = baseBatchId;
        while (foodDispatchBatches?.[nextBatchId]) nextBatchId = `${nextBatchId}__next`;
        foodOrders.push({ ...order, batchId: nextBatchId, items: sellerItems, sellerId: order.sellerId || uid });
        return;
      }
      regularOrders.push({
        ...order,
        foodOrder: false,
        orderIds: [order.id],
        mergedItems: sellerItems.map(i => ({ ...i, quantity: parseInt(i.quantity, 10) || 0 }))
      });
    });
    const foodGroups = groupFoodOrdersByBatch(foodOrders, uid).map(batch => {
      const orders = batch.orders;
      const mergedItems = orders.flatMap(order => (order.items || []).map(item => ({ ...item, quantity: parseInt(item.quantity, 10) || 0 })));
      return {
        ...orders[0],
        id: batch.batchId,
        batchId: batch.batchId,
        orderIds: orders.map(order => order.id),
        foodOrder: true,
        status: orders.every(order => order.status === 'being_prepared') ? 'being_prepared' : 'processed',
        buyerName: orders.length > 1 ? `${orders.length} penerima • ${orders.map(order => order.buyerName || 'Pembeli').join(', ')}` : orders[0].buyerName,
        mergedItems,
        totalPrice: orders.reduce((sum, order) => sum + (Number(order.totalPrice) || 0), 0),
      };
    });
    return [...foodGroups, ...regularOrders];
  }, [sellerOrders, user?.uid, foodDispatchBatches]);
  
  // State Pembayaran Toko
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    bankName: '', bankAccount: '', accountHolder: '', qrisUrl: ''
  });
  const [qrisFile, setQrisFile] = useState(null);
  const [qrisPreview, setQrisPreview] = useState(null);
  const [editingProductId, setEditingProductId] = useState(null); // State Mode Edit
  const [orderFilter, setOrderFilter] = useState('processed'); // 'all' | 'processed'
  const [orderKindFilter, setOrderKindFilter] = useState('all'); // 'all' | 'products' | 'food'
  const categoryFilteredOrders = groupedOrders.filter(order =>
    orderKindFilter === 'all' || (orderKindFilter === 'food' ? order.foodOrder : !order.foodOrder)
  );
  const visibleSellerOrders = orderFilter === 'processed'
    ? categoryFilteredOrders.filter(order => order.status === 'processed' || (order.foodOrder && order.status === 'being_prepared'))
    : categoryFilteredOrders;
  const [selectedWithdrawalProof, setSelectedWithdrawalProof] = useState(null); // State Modal Bukti Transfer
  const [mobileView, setMobileView] = useState('menu'); // 'menu', 'add_product', 'product_list', 'finance', 'stats', 'orders'
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isChartExpanded, setIsChartExpanded] = useState(false); // Default collapsed di HP
  const [chartFilter, setChartFilter] = useState('1W'); // '1D', '1W', '1M', 'ALL'
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [sharingHistory, setSharingHistory] = useState([]);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [isLiveStudioOpen, setIsLiveStudioOpen] = useState(false);
  const [chatRooms, setChatRooms] = useState([]); // State List Chat Pelanggan
  const [selectedBuyer, setSelectedBuyer] = useState(null); // Chat yang sedang dibuka
  const [chatMessages, setChatMessages] = useState([]); // Isi pesan room
  const [replyText, setReplyText] = useState(''); // Input balesan seller
  const chatMessagesEndRef = useRef(null);
  const [videoFile, setVideoFile] = useState(null);
  const [videoDesc, setVideoDesc] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [selectedTaggedProducts, setSelectedTaggedProducts] = useState([]);
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // --- LOGIKA FETCH LIST CHAT PELANGGAN (REALTIME) ---
  useEffect(() => {
    if (activeTab === 'messages' && user?.uid) {
      const chatsRef = realQuery(ref(db, 'seller_chats'), orderByChild('sellerId'), equalTo(user.uid));
      const unsubscribe = onValue(chatsRef, (snapshot) => {
        const data = snapshot.val();
        if (data) {
          const loaded = Object.keys(data).map(key => {
            const parts = key.split('_');
            // buyerId adalah salah satu UID yang bukan UID seller saat ini
            const bId = parts[0] === user.uid ? parts[1] : parts[0];
            return {
              id: key,
              buyerId: bId,
              ...data[key]
            };
          });
          setChatRooms(loaded.sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0)));
        } else {
          setChatRooms([]);
        }
      });
      return () => unsubscribe();
    }
  }, [activeTab, user?.uid]);

  // --- LOGIKA FETCH PESAN DALAM ROOM ---
  useEffect(() => {
    if (selectedBuyer && user?.uid) {
      const msgsRef = ref(db, `seller_chats/${selectedBuyer.id}/messages`);
      const unsubscribe = onValue(msgsRef, (snapshot) => {
        const data = snapshot.val();
        if (data) {
          setChatMessages(Object.values(data).sort((a, b) => a.timestamp - b.timestamp));
        } else {
          setChatMessages([]);
        }
      });

      // Mark as Read (Seller side)
      update(ref(db, `seller_chats/${selectedBuyer.id}`), { hasUnreadSeller: false });

      return () => unsubscribe();
    }
  }, [selectedBuyer, user?.uid]);

  // Auto Scroll Chat
  useEffect(() => {
    if (chatMessagesEndRef.current) {
      chatMessagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages]);


  // Load data seller saat komponen di-mount
  useEffect(() => {
    if (user?.uid) {
      // 1. Cek Status Seller (REALTIME LISTENER)
      const userRef = ref(db, `users/${user.uid}`); // Listen to root user for balance
      const compRef = ref(db, 'admin/competitionSettings');

      const unsubscribeSeller = onValue(userRef, (snapshot) => {
        if (snapshot.exists()) {
          const userData = snapshot.val();
          const data = userData.sellerInfo || {};
          setIsVerifiedSeller(data.isVerifiedSeller || false);
          setSellerInfo(data);
          isCompetitorRef.current = data.isCompetitor || false; // Sync Ref
          setSaldoSiapCair(userData.balance || 0); // Real-time Unified Balance
          
          // Sync Progress Bar & Stats dari Database (Bukan Hitung Manual)
          setMonthlyRevenue(data.competitionRevenue || 0);
          setMonthlyQty(data.competitionQty || 0);

          setStoreForm({
            storeName: data.storeName || '',
            storeAddress: data.storeAddress || '',
            storeLat: data.storeLat ?? data.pickupLocation?.lat ?? '',
            storeLng: data.storeLng ?? data.pickupLocation?.lng ?? '',
          });

          // Load Payment Details jika ada
          if (data.paymentDetails) {
            setPaymentForm({
              bankName: data.paymentDetails.bankName || '',
              bankAccount: data.paymentDetails.bankAccount || '',
              accountHolder: data.paymentDetails.accountHolder || '',
              qrisUrl: data.paymentDetails.qrisUrl || ''
            });
            setQrisPreview(data.paymentDetails.qrisUrl || null);
          }
        }
      });

      const unsubscribeComp = onValue(compRef, (snapshot) => {
        if (snapshot.exists()) {
          setCompSettings(normalizeCompetitionSettings(snapshot.val()));
        }
      });

      // 1.5 Load Leaderboard dari Users (Biar Sinkron sama Reset)
      // OPTIMASI: Gunakan realQuery untuk hanya ambil user yang ikut kompetisi, jangan download semua user!
      const usersRef = realQuery(ref(db, 'users'), orderByChild('sellerInfo/isCompetitor'), equalTo(true));
      const unsubscribeUsers = onValue(usersRef, (snap) => {
        const usersData = snap.val();
        if (usersData) {
            const sellers = Object.values(usersData).filter(u => u.sellerInfo && u.sellerInfo.isCompetitor).map(u => u.sellerInfo);
            // Sort by points_event (Poin Kompetisi)
            const sorted = sellers.sort((a, b) => (b.points_event || 0) - (a.points_event || 0)).slice(0, 5);
            setLeaderboard(sorted.map(s => ({ name: s.storeName, revenue: s.competitionRevenue || 0, qty: s.competitionQty || 0, points: s.points_event || 0 })));
        }
      });

      // 2. Load Produk Realtime (Query dari Global Products by sellerId)
      const productsRef = realQuery(ref(db, 'products'), orderByChild('sellerId'), equalTo(user.uid));
      const unsubscribeProducts = onValue(productsRef, (snap) => {
        const prodData = snap.val();
        const loadedProducts = prodData ? Object.keys(prodData).map(key => ({ id: key, ...prodData[key] })) : [];
        // Sort by createdAt descending (Terbaru paling atas)
        setProducts(loadedProducts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      });

      // 3. Load Pesanan Masuk (Filter client-side sederhana)
      const ordersRef = ref(db, 'orders');
      const unsubscribeOrders = onValue(ordersRef, (snap) => {
        const orderData = snap.val();
        if (orderData) {
            const myOrders = Object.keys(orderData)
                .map(key => ({ id: key, ...orderData[key] }))
                // Cek apakah order mengandung item dari seller ini
                .filter(order => {
                    if (!order.items) return false;
                    const itemsArray = Array.isArray(order.items) ? order.items : Object.values(order.items);
                    return itemsArray.some(item => item && item.sellerId === user.uid);
                });
            
            // Sort: Prioritaskan 'processed' (Perlu Dikirim), lalu tanggal terbaru
            myOrders.sort((a, b) => {
                if (a.status === 'processed' && b.status !== 'processed') return -1;
                if (a.status !== 'processed' && b.status === 'processed') return 1;
                return new Date(b.createdAt) - new Date(a.createdAt);
            });
            setSellerOrders(myOrders);

            // Hitung Pesanan yang "Perlu Dikirim" (Processed)
            const processedCount = myOrders.filter(o => o.status === 'processed').length;

            // Hitung Saldo Virtual (Rekber Logic)
            // Saldo Tertahan: Pesanan 'Proses', 'Dikirim', atau 'Selesai' (tapi belum dicairkan Admin)
            // UPDATE: Hanya 'processed' dan 'shipped'. Kalau 'completed', masuk ke Siap Cair (Balance).
            const pendingAmount = myOrders
              .filter(o => ['processed', 'shipped'].includes(o.status))
              .reduce((acc, curr) => acc + (curr.totalPrice || 0), 0);
            setSaldoTertahan(pendingAmount);

            // --- LOGIKA MONTHLY CHALLENGE ---
            if (compSettings.isActive && compSettings.startDate && compSettings.endDate) {
              const start = new Date(compSettings.startDate);
              const end = new Date(compSettings.endDate);
              const now = new Date();
              
              // 1. Hitung Sisa Hari
              const diffTime = end - now;
              const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
              setDaysLeft(diffDays > 0 ? diffDays : 0);

              // 2. Hitung Pendapatan (Sekarang ambil dari sellerInfo di atas, jadi blok ini bisa dihapus atau dikosongkan)
              const thisMonthOrders = myOrders.filter(o => {
                const d = new Date(o.createdAt);
                return d >= start && d <= end && ['processed', 'shipped', 'completed'].includes(o.status);
              });
              setMonthlySalesCount(thisMonthOrders.length); // Sales Count tetap dari order history lokal
            }
            
            // Notifikasi Real-time (Bunyi Ting!)
            if (!isFirstLoad.current && processedCount > prevIncomingCountRef.current) {
                if (playCustomNotificationSound) playCustomNotificationSound();
                
                Swal.fire({
                    title: 'Ting! Pesanan Baru Masuk 📦',
                    text: 'Ada pesanan yang sudah diverifikasi admin. Segera kirim ya!',
                    icon: 'success',
                    toast: true,
                    position: 'top-end',
                    showConfirmButton: false,
                    timer: 4000,
                    background: '#f0fdf4',
                    color: '#166534'
                });
            }

            setIncomingOrdersCount(processedCount);
            prevIncomingCountRef.current = processedCount;
            isFirstLoad.current = false;
        } else {
            setSellerOrders([]);
            setIncomingOrdersCount(0);
        }
      });

      const foodPoolUnsubscribe = onValue(ref(db, 'food_delivery_pool'), (snap) => {
        setFoodDispatchBatches(snap.exists() ? snap.val() : {});
      }, (error) => console.warn('Gagal memuat status antrean driver Food:', error));

      // 4. Load Riwayat Penarikan (Withdrawals)
      const withdrawalsRef = realQuery(ref(db, 'withdrawals'), orderByChild('sellerId'), equalTo(user.uid));
      const unsubscribeWithdrawals = onValue(withdrawalsRef, (snap) => {
        const data = snap.val();
        const loaded = data ? Object.keys(data).map(key => ({ id: key, ...data[key] })) : [];
        setWithdrawals(loaded.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      });

      // 5. Load Pending Withdrawals (Request)
      const pendingWithdrawalsRef = realQuery(ref(db, 'withdrawal_requests'), orderByChild('sellerId'), equalTo(user.uid));
      const unsubscribePendingWithdrawals = onValue(pendingWithdrawalsRef, (snap) => {
        const data = snap.val();
        const loaded = data ? Object.keys(data).map(key => ({ id: key, ...data[key] })) : [];
        setPendingWithdrawals(loaded);
      });

      // 6. Load Rekap Trengdi Berbagi (Hari Ini)
      const today = new Date().toISOString().split('T')[0];
      const sharingRef = collection(dbFirestore, 'sobat_berbagi');
      const qSharing = query(
        sharingRef, 
        where('storeId', '==', user.uid),
        where('status', '==', 'used')
      );

      const unsubscribeSharing = onSnapshot(qSharing, (snapshot) => {
        const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        const todayItems = items.filter(item => {
          if (!item.usedAt) return false;
          const usedDate = item.usedAt.toDate ? item.usedAt.toDate().toISOString().split('T')[0] : new Date(item.usedAt).toISOString().split('T')[0];
          return usedDate === today;
        });
        setSharingHistory(todayItems);
      });

      return () => {
        unsubscribeSeller();
        unsubscribeProducts();
        unsubscribeOrders();
        foodPoolUnsubscribe();
        unsubscribeComp();
        unsubscribeWithdrawals();
        unsubscribeUsers();
        unsubscribePendingWithdrawals();
        unsubscribeSharing();
      };
    }
  }, [user, compSettings.isActive, compSettings.startDate, compSettings.endDate]);

  // Restore dismissed flag from localStorage (per seller)
  useEffect(() => {
    try {
      const key = `eventDismissed_${user?.uid}`;
      const v = localStorage.getItem(key);
      if (v === '1') setEventDismissed(true);
    } catch (e) { /* ignore */ }
  }, [user?.uid]);

  // Fungsi Upload ke Cloudinary
  const uploadToCloudinary = async (file) => {
    const type = file.type.startsWith('video/') ? 'video' : 'image';
    const uploadedUrl = await uploadCloudinaryFile(file, 'sobatniaga/products', type);
    
    // Simpan URL persis seperti dikembalikan server.
    const videoUrl = uploadedUrl;
    let thumbnailUrl = null;
    if (type === 'video') {
      // Generate thumbnail URL dari Cloudinary (ambil frame pertama sebagai JPG)
      thumbnailUrl = uploadedUrl.replace('/upload/', '/upload/f_jpg,vc_auto,w_300,h_500,c_fill/').replace(/\.(mp4|mov|avi|webm)$/i, '.jpg');
    }
    return { url: videoUrl, type: type, thumbnailUrl: thumbnailUrl };
  };

  // Callback function dari SellerVerification
  const handleVerificationSuccess = (sellerData) => {
    setIsVerifiedSeller(sellerData.isVerifiedSeller === true);
    setSellerInfo(sellerData);
  };

  // Handle File Select (Image Picker Estetik)
  const handleMediaChange = (e, type = 'image') => {
    if (type === 'video') {
        const file = e.target.files[0];
        if (file) {
            setMediaFile(file);
            setMediaPreview(URL.createObjectURL(file));
            setMediaType('video');
            setSelectedImages([]); // Reset foto kalau upload video
        }
        return;
    }

    const files = Array.from(e.target.files);
    if (selectedImages.length + files.length > 3) {
        Swal.fire('Limit Foto', 'Maksimal hanya bisa mengunggah 3 foto produk, Bro!', 'warning');
        return;
    }

    const newImages = files.map(file => ({
        file,
        url: URL.createObjectURL(file),
        isNew: true
    }));

    setSelectedImages(prev => [...prev, ...newImages]);
    setMediaType('image');
    setMediaFile(null); // Reset video kalau upload foto
  };

  // Handle Simpan / Update Produk
  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setIsUploading(true);

    if (parseInt(productForm.price) < 10000) {
        Swal.fire({ icon: 'warning', title: 'Harga Terlalu Rendah', text: 'Minimal harga produk adalah Rp 10.000 agar sesuai dengan kebijakan biaya admin.' });
        setIsUploading(false);
        return;
    }

    try {
      // 1. Upload semua gambar baru ke Cloudinary secara paralel
      const imageUploadPromises = selectedImages.map(img => {
        if (img.isNew && img.file) return uploadToCloudinary(img.file);
        return { url: img.url, type: 'image' }; // Keep existing URL
      });

      const uploadedImagesResults = await Promise.all(imageUploadPromises);
      const imageUrls = uploadedImagesResults.map(res => res.url);

      // 2. Upload Video (Jika ada dan tipe media adalah video)
      let videoData = null;
      if (mediaType === 'video') {
          if (mediaFile) videoData = await uploadToCloudinary(mediaFile);
          else if (productForm.mediaUrl && productForm.mediaType === 'video') videoData = { url: productForm.mediaUrl };
      }

      const productData = {
        ...productForm,
        // mediaUrl adalah foto utama atau video URL
        mediaUrl: videoData ? videoData.url : (imageUrls[0] || ''),
        mediaType: videoData ? 'video' : 'image',
        gallery: imageUrls, // Simpan array semua foto
        voucherAmount: productForm.voucherAmount ? parseInt(productForm.voucherAmount) : 0, // Ensure number
        originalPrice: Number(productForm.originalPrice) > Number(productForm.price) ? Number(productForm.originalPrice) : null,
        // --- LOGIKA INPUT FIELDS GAME ---
        fieldInputType: productForm.fieldInputType || 'ID Only', // Tambahkan tipe input
        inputFields: (() => {
          if (productForm.category === 'Game') {
            switch (productForm.subCategory) {
              case 'Mobile Legends': return ['userId', 'zoneId'];
              case 'Free Fire': return ['userId']; // Label: Player ID
              case 'Valorant': return ['riotId']; // Label: Riot ID
              case 'PUBG Mobile': return ['userId']; // Label: Character ID
              case 'Genshin Impact': return ['userId', 'server'];
              case 'Arena of Valor': return ['userId'];
              default: return ['userId'];
            }
          }
          return null;
        })(),
        sellerId: user.uid, // Penting buat query
        ...(editingProductId ? {} : { moderationStatus: 'pending', moderationSubmittedAt: new Date().toISOString() }),
        storeName: sellerInfo?.storeName || 'Toko',
        storeAddress: sellerInfo?.storeAddress || products.find((item) => item.id === editingProductId)?.storeAddress || '',
        updatedAt: new Date().toISOString(),
        isActive: productForm.isActive !== undefined ? productForm.isActive : true
      };

      if (editingProductId) {
        // Mode Update
        await update(ref(db, `products/${editingProductId}`), productData);
        if (products.find(item => item.id === editingProductId)?.reviewSuspended) {
          try { await marketplaceApi('requestReviewReactivation', { productId: editingProductId }); }
          catch (error) { Swal.fire('Produk tersimpan', 'Permintaan peninjauan ulang belum berhasil. Coba simpan kembali.', 'warning'); }
        }
        Swal.fire({ icon: 'success', title: 'Produk Diperbarui!', timer: 1500, showConfirmButton: false });
        setEditingProductId(null);
      } else {
        // Mode Create
        productData.createdAt = new Date().toISOString();
        await push(ref(db, 'products'), productData);
        Swal.fire({ icon: 'success', title: 'Produk Ditambahkan!', timer: 1500, showConfirmButton: false });
      }

      // Reset Form & Kembalikan ke List Produk
      setProductForm({ name: '', brand: '', condition: 'Baru', originalPrice: '', description: '', price: '', stock: '', category: 'Niaga Food', subCategory: '', skinProblem: '', estimation: '', serviceType: '', voucherCode: '', voucherAmount: '', isActive: true });
      setMediaFile(null);
      setMediaPreview(null);
      setSelectedImages([]);
      setMediaType('image');
      
      setActiveTab('product_list');
      setMobileView('product_list');

    } catch (error) {
      Swal.fire({ icon: 'error', title: 'Gagal', text: error.message });
    } finally {
      setIsUploading(false);
    }
  };

  // Handle Klik Tombol Edit (Isi Form)
  const handleEditClick = (product) => {
    setEditingProductId(product.id);
    setProductForm({
        name: product.name,
        brand: product.brand || '',
        condition: product.condition || 'Baru',
        originalPrice: product.originalPrice || '',
        description: product.description,
        price: product.price,
        stock: product.stock,
        category: product.category,
        subCategory: product.subCategory || '',
        skinProblem: product.skinProblem || '',
        estimation: product.estimation || '',
        fieldInputType: product.fieldInputType || 'ID Only', // penting
        serviceType: product.serviceType || '',
        voucherCode: product.voucherCode || '',
        voucherAmount: product.voucherAmount || '',
        isActive: product.isActive !== undefined ? product.isActive : true,
        mediaUrl: product.mediaUrl,
        mediaType: product.mediaType
    });

    // Inisialisasi Galeri Foto
    if (product.mediaType === 'video') {
        setMediaPreview(product.mediaUrl);
        setSelectedImages([]);
    } else {
        const initialGallery = product.gallery || (product.mediaUrl ? [product.mediaUrl] : []);
        setSelectedImages(initialGallery.map(url => ({ url, isNew: false })));
        setMediaPreview(null);
    }

    setMediaType(product.mediaType || 'image');
    setMediaFile(null);

    // Otomatis Alihkan ke Menu Tambah Produk (Form)
    setActiveTab('add_product');
    setMobileView('add_product');

    // Scroll ke atas biar user sadar form sudah terisi
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const noticeHandled = useRef(false);
  const noticeEdit = useRef(handleEditClick);
  noticeEdit.current = handleEditClick;
  useEffect(() => {
    if (!reviewAction || noticeHandled.current) return;
    if (reviewAction.tab === 'reviews') {
      noticeHandled.current = true;
      setActiveTab('reviews');
      setMobileView('reviews');
    } else if (reviewAction.tab === 'product_list') {
      const product = products.find(item => String(item.id) === String(reviewAction.productId));
      if (product) {
        noticeHandled.current = true;
        noticeEdit.current(product);
      }
    }
  }, [reviewAction, products]);

  // Handle Batal Edit
  const handleCancelEdit = () => {
    setEditingProductId(null);
    setProductForm({ name: '', brand: '', condition: 'Baru', originalPrice: '', description: '', price: '', stock: '', category: 'Niaga Food', subCategory: '', skinProblem: '', estimation: '', serviceType: '', voucherCode: '', voucherAmount: '', isActive: true });
    setMediaFile(null);
    setMediaPreview(null);
    setSelectedImages([]);
    setMediaType('image');
  };

  const handleRemoveImage = (indexToRemove) => {
    setSelectedImages(prev => prev.filter((_, index) => index !== indexToRemove));
  };

  // Handle Redeem Fitur Video
  const handleRedeemVideo = async () => {
    const currentPoints = sellerInfo?.points_loyalty || 0;
    if (currentPoints < 50) return;

    // Animasi Confetti
    confetti({
      particleCount: 150,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#0ea5e9', '#fbbf24', '#ffffff']
    });

    try {
      await update(ref(db, `users/${user.uid}/sellerInfo`), {
        canUploadVideo: true
      });
      
      Swal.fire({
        icon: 'success',
        title: 'Selamat! Fitur Video Terbuka! 🎥',
        text: 'Sekarang kamu bisa upload video produk untuk menarik pembeli.',
        confirmButtonColor: '#0ea5e9'
      });
    } catch (error) {
      console.error("Error redeeming:", error);
    }
  };

  // Handle Redeem Badge
  const handleRedeemBadge = async () => {
    const currentPoints = sellerInfo?.points_loyalty || 0;
    if (currentPoints < 100) return;

    // Animasi Confetti
    confetti({
      particleCount: 200,
      spread: 100,
      origin: { y: 0.6 },
      colors: ['#3b82f6', '#60a5fa', '#ffffff']
    });

    try {
      await update(ref(db, `users/${user.uid}/sellerInfo`), {
        isTrustedSeller: true
      });
      
      Swal.fire({
        icon: 'success',
        title: 'Selamat! Toko Terpercaya! 🏅',
        text: 'Badge centang biru telah ditambahkan ke profil tokomu.',
        confirmButtonColor: '#3b82f6'
      });
    } catch (error) {
      console.error("Error redeeming badge:", error);
    }
  };

  // Handle Join Competition
  const handleJoinCompetition = async () => {
    const result = await Swal.fire({
      title: '', // Header kita custom di HTML
      width: '600px',
      padding: '0', // Reset padding biar layout full
      showConfirmButton: false, // Kita pakai tombol custom
      showCancelButton: false, // Kita pakai tombol custom
      html: `
        <div class="flex flex-col h-[85vh] md:h-auto md:max-h-[85vh] text-left font-sans bg-white rounded-2xl overflow-hidden">
            <!-- Scrollable Content -->
            <div class="flex-1 overflow-y-auto px-6 py-5 space-y-5 custom-scrollbar bg-gray-50">
            
            <!-- Header Keren -->
            <div class="bg-gradient-to-r from-yellow-100 to-orange-100 p-4 rounded-xl text-center border border-yellow-200 relative overflow-hidden shadow-sm">
                <div class="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/confetti.png')] opacity-30"></div>
                <h3 class="relative z-10 font-extrabold text-lg text-orange-800 uppercase tracking-wider drop-shadow-sm flex items-center justify-center gap-2">
                    🏆 Jadilah Trengdi Juara! 🏆
                </h3>
            </div>

            <p class="text-sm text-gray-600 leading-relaxed px-1">
            Halo Seller Hebat! Siap meningkatkan penjualanmu berkali-kali lipat? Bergabunglah dalam Event Bulanan Trengdi dan rebut total hadiah uang tunai serta fitur eksklusif untuk tokomu!
            </p>

            <!-- Keuntungan Langsung -->
            <div class="bg-blue-50 p-4 rounded-xl border border-blue-100 shadow-sm">
            <h4 class="font-bold text-blue-800 flex items-center gap-2 mb-2 text-sm">🚀 Keuntungan Langsung:</h4>
            <ul class="list-disc pl-5 space-y-1 text-xs text-blue-800">
                <li><b>Potongan Biaya Admin:</b> Transaksi jadi lebih hemat (Hanya Rp1.000 atau bahkan Rp500!).</li>
                <li><b>Prioritas Pencarian:</b> Produkmu akan tampil lebih atas dibanding seller reguler.</li>
                <li><b>Badge "Trengdi Juara":</b> Logo khusus di tokomu agar pembeli lebih percaya (Trust).</li>
                <li><b>Fitur Sundul Produk:</b> Akses khusus untuk menampilkan 3 produk jagoanmu di halaman depan.</li>
            </ul>
            </div>

            <!-- Poin Kompetisi -->
            <div class="px-1">
            <h4 class="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm">🎮 Poin Event Trengdi Juara:</h4>
            <ul class="list-disc pl-5 space-y-1 text-xs text-gray-700">
                <li>Poin event berbeda dari Poin Seller yang dipakai untuk membuka reward toko.</li>
                <li>Selama event aktif, poin event dihitung dari omzet dan jumlah produk pada pesanan yang sudah selesai.</li>
                <li>Hanya pesanan yang selesai diproses selama periode event yang dihitung.</li>
            </ul>
            </div>

            <!-- Syarat & Ketentuan -->
            <div class="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
            <h4 class="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm">📜 Syarat & Ketentuan Penting:</h4>
            <ul class="list-disc pl-5 space-y-1 text-xs text-gray-600">
                <li><b>Biaya Kepesertaan:</b> Rp25.000/bulan (Berlaku untuk 30 hari periode event).</li>
                <li><b>Status Transaksi:</b> Poin event dihitung setelah pesanan selesai diproses saat event aktif.</li>
                <li><b>Sportivitas:</b> Dilarang keras melakukan manipulasi transaksi (Fake Order). Pelanggaran berakibat diskualifikasi.</li>
            </ul>
            </div>

            <!-- Total Hadiah -->
            <div class="bg-yellow-50 p-4 rounded-xl border border-yellow-200 shadow-sm">
            <h4 class="font-bold text-yellow-800 flex items-center gap-2 mb-2 text-sm">💰 Total Hadiah Bulanan:</h4>
            <ul class="space-y-1 text-xs text-yellow-900 font-medium">
                <li>🥇 <b>Juara 1:</b> Rp150.000 + E-Sertifikat Juara.</li>
                <li>🥈 <b>Juara 2:</b> Rp100.000.</li>
                <li>🥉 <b>Juara 3:</b> Rp50.000.</li>
            </ul>
            <p class="text-[10px] text-yellow-700 mt-2 italic">(Psst.. Seller yang belum juara bulan ini jangan sedih, kamu akan dapat Diskon Biaya Admin Spesial untuk bulan berikutnya!)</p>
            </div>
            </div>

            <!-- Sticky Footer (Checkbox & Buttons) -->
            <div class="flex-none p-4 border-t border-gray-100 bg-white z-20 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
                <!-- Checkbox -->
                <div class="flex items-center gap-3 mb-3 cursor-pointer p-2 rounded-lg hover:bg-gray-50 transition-colors" id="checkboxContainer">
                    <input type="checkbox" id="agreeCheckbox" class="w-4 h-4 text-sky-600 rounded focus:ring-sky-500 cursor-pointer">
                    <label for="agreeCheckbox" class="text-xs font-bold text-gray-700 cursor-pointer select-none flex-1">Saya setuju dengan syarat & ketentuan di atas</label>
                </div>

                <!-- Buttons -->
                <div class="flex gap-3">
                    <button id="btnCancel" class="flex-1 py-2.5 rounded-xl font-bold text-gray-500 bg-white border border-gray-200 hover:bg-gray-50 transition-colors text-xs">
                        Batal
                    </button>
                    <button id="btnRegister" disabled class="flex-[2] py-2.5 rounded-xl font-bold text-white bg-gray-300 cursor-not-allowed transition-all text-xs shadow-none flex items-center justify-center gap-2">
                        YA, SAYA MAU DAFTAR
                    </button>
                </div>
            </div>
        </div>
      `,
      didOpen: () => {
        const checkbox = document.getElementById('agreeCheckbox');
        const btnRegister = document.getElementById('btnRegister');
        const btnCancel = document.getElementById('btnCancel');
        const checkboxContainer = document.getElementById('checkboxContainer');

        // Handle klik di container checkbox (biar area klik luas)
        checkboxContainer.addEventListener('click', (e) => {
            if (e.target.id !== 'agreeCheckbox' && e.target.tagName !== 'LABEL') {
                checkbox.checked = !checkbox.checked;
                checkbox.dispatchEvent(new Event('change'));
            }
        });

        checkbox.addEventListener('change', (e) => {
            if (e.target.checked) {
                btnRegister.disabled = false;
                btnRegister.classList.remove('bg-gray-300', 'cursor-not-allowed', 'shadow-none', 'text-gray-500');
                btnRegister.classList.add('bg-green-500', 'hover:bg-green-600', 'shadow-lg', 'shadow-green-500/30', 'text-white', 'cursor-pointer');
            } else {
                btnRegister.disabled = true;
                btnRegister.classList.add('bg-gray-300', 'cursor-not-allowed', 'shadow-none', 'text-gray-500');
                btnRegister.classList.remove('bg-green-500', 'hover:bg-green-600', 'shadow-lg', 'shadow-green-500/30', 'text-white', 'cursor-pointer');
            }
        });

        btnCancel.addEventListener('click', () => Swal.close());
        btnRegister.addEventListener('click', () => Swal.clickConfirm());
      }
    });

    if (result.isConfirmed) {
        // Cek Saldo Seller
        const currentBalance = saldoSiapCair; // Use unified balance
        const ticketPrice = 25000;

        if (currentBalance >= ticketPrice) {
            try {
                // Potong Saldo & Join
                await update(ref(db, `users/${user.uid}`), { 
                    balance: currentBalance - ticketPrice
                });
                await update(ref(db, `users/${user.uid}/sellerInfo`), { 
                    isCompetitor: true,
                    hasPaidTicket: true,
                    competitionJoinedAt: new Date().toISOString()
                });
                
                Swal.fire({
                    title: 'Selamat Bergabung!',
                    text: 'Biaya pendaftaran Rp25.000 berhasil dibayarkan. Semangat jadi Juara!',
                    icon: 'success',
                    confirmButtonColor: '#0ea5e9'
                });
            } catch (error) {
                Swal.fire('Error', 'Gagal memproses pendaftaran.', 'error');
            }
        } else {
            // Saldo Kurang -> Arahkan Top Up
            Swal.fire({
                title: 'Saldo Tidak Cukup',
                text: `Saldo tokomu kurang (${formatRupiah(currentBalance)}). Biaya pendaftaran ${formatRupiah(ticketPrice)}.`,
                icon: 'warning',
                showCancelButton: true,
                confirmButtonText: 'Top Up Saldo',
                cancelButtonText: 'Batal',
                confirmButtonColor: '#0ea5e9'
            }).then((res) => {
                if (res.isConfirmed) {
                    // Redirect ke WA Admin untuk Top Up
                    const storeName = sellerInfo?.storeName || 'Toko Saya';
                    const message = `Halo Admin, saya Seller ${storeName} ingin Top Up saldo untuk daftar Kompetisi Trengdi Juara.`;
                    window.open(`https://wa.me/6289517587498?text=${encodeURIComponent(message)}`, '_blank');
                }
            });
        }
    }
  };

  // Fungsi Upload Video ke Cloudinary & Metadata ke Firestore
  const handleUploadVideo = async () => {
    if (!videoFile) return Swal.fire('Pilih Video', 'Harap pilih file video rekaman produk.', 'warning');
    if (!videoDesc) return Swal.fire('Deskripsi', 'Kasih deskripsi video dikit dong, Bro.', 'warning');

    setIsUploadingVideo(true);
    setUploadProgress(20); // Fake progress awal

    try {
      // Gunakan helper Cloudinary yang sudah kita buat di bawah
      const uploadData = await uploadToCloudinary(videoFile);
      setUploadProgress(80);

      await addDoc(collection(dbFirestore, 'niaga_reels'), {
        userId: user.uid,
        sellerName: sellerInfo?.storeName || 'Seller',
        videoUrl: uploadData.url, // URL Cloudinary dengan q_auto,f_auto
        thumbnailUrl: uploadData.thumbnailUrl, // Simpan URL thumbnail
        description: videoDesc,
        likes: 0,
        comments: 0,
        shares: 0,
        timestamp: firestoreTimestamp(),
        taggedProducts: selectedTaggedProducts // Simpan array ID produk
      });

      setUploadProgress(100);
      Swal.fire('Berhasil!', 'Video produk kamu sudah live di Trengdi Video.', 'success');
      setIsVideoModalOpen(false);
      setVideoFile(null);
      setVideoDesc('');
      setUploadProgress(0);
      setSelectedTaggedProducts([]);
    } catch (error) {
      console.error(error);
      Swal.fire('Gagal Upload', error.message, 'error');
    } finally {
      setIsUploadingVideo(false);
    }
  };

  // Fungsi Balas Chat
  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedBuyer) return;

    const roomId = selectedBuyer.id;
    const msgData = {
      text: replyText,
      sender: 'seller',
      timestamp: serverTimestamp(),
      status: 'sent'
    };

    try {
      await push(ref(db, `seller_chats/${roomId}/messages`), msgData);
      await update(ref(db, `seller_chats/${roomId}`), {
        lastMessageText: replyText,
        lastMessageTime: serverTimestamp(),
        hasUnreadUser: true // Kasih tau buyer ada pesan
      });
      setReplyText('');
    } catch (err) { console.error(err); }
  };

  // --- LOGIKA UPDATE PROFIL TOKO ---
  const handleUpdateStore = async (e) => {
    e.preventDefault();
    setIsUploading(true);
    try {
      // 1. Update di node user/sellerInfo
      await update(ref(db, `users/${user.uid}/sellerInfo`), {
        storeName: storeForm.storeName,
        storeAddress: storeForm.storeAddress,
        storeLat: storeForm.storeLat === '' ? null : Number(storeForm.storeLat),
        storeLng: storeForm.storeLng === '' ? null : Number(storeForm.storeLng),
        pickupLocation: {
          detail: storeForm.storeAddress,
          lat: Number(storeForm.storeLat),
          lng: Number(storeForm.storeLng),
        },
      });
      setSellerInfo((current) => ({
        ...(current || {}),
        storeName: storeForm.storeName,
        storeAddress: storeForm.storeAddress,
        storeLat: storeForm.storeLat === '' ? null : Number(storeForm.storeLat),
        storeLng: storeForm.storeLng === '' ? null : Number(storeForm.storeLng),
        pickupLocation: { detail: storeForm.storeAddress, lat: Number(storeForm.storeLat), lng: Number(storeForm.storeLng) },
      }));

      // 2. Sync nama toko ke semua produk milik seller ini agar sinkron di halaman pembeli
      const pRef = realQuery(ref(db, 'products'), orderByChild('sellerId'), equalTo(user.uid));
      const snap = await get(pRef);
      if (snap.exists()) {
        const updates = {};
        Object.keys(snap.val()).forEach(key => {
          updates[`products/${key}/storeName`] = storeForm.storeName;
        });
        await update(ref(db), updates);
      }

      Swal.fire({ icon: 'success', title: 'Berhasil!', text: 'Profil Toko berhasil diperbarui.', timer: 1500, showConfirmButton: false });
    } catch (error) {
      Swal.fire('Gagal', error.message, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUseStoreGps = () => {
    if (!navigator.geolocation) return Swal.fire('GPS tidak tersedia', 'Isi latitude dan longitude pin resto secara manual.', 'warning');
    navigator.geolocation.getCurrentPosition((position) => {
      setStoreForm((current) => ({ ...current, storeLat: position.coords.latitude, storeLng: position.coords.longitude }));
      Swal.fire({ icon: 'success', title: 'Pin resto tersimpan', timer: 1400, showConfirmButton: false });
    }, () => Swal.fire('Lokasi tidak terbaca', 'Izinkan akses lokasi atau isi koordinat pin secara manual.', 'warning'), { enableHighAccuracy: true, timeout: 10000 });
  };

  // Handle Hapus Produk
  const handleDeleteProduct = async (id) => {
    Swal.fire({
      title: 'Hapus Produk?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus!',
      cancelButtonText: 'Batal',
      buttonsStyling: false,
      customClass: {
        popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
        confirmButton: 'px-8 py-3 rounded-xl text-sm font-black text-white bg-red-600 hover:bg-red-700 shadow-lg shadow-red-200 transition-all !opacity-100 mx-2 active:scale-95',
        cancelButton: `px-8 py-3 rounded-xl text-sm font-black !opacity-100 mx-2 transition-all ${isDarkMode ? 'bg-slate-700 text-gray-300 hover:bg-slate-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        await remove(ref(db, `products/${id}`));
        Swal.fire('Terhapus!', '', 'success');
      }
    });
  };

  // Helper: Generate Resi Internal
  const generateResi = () => {
      const date = new Date();
      const dateString = ('0' + date.getDate()).slice(-2) +
                         ('0' + (date.getMonth() + 1)).slice(-2) +
                         date.getFullYear().toString().slice(-2);
      const uniqueTime = Date.now().toString(36).toUpperCase().slice(-5);
      const randomPart = Math.random().toString(36).substring(2, 4).toUpperCase();
      return `SN-${dateString}-${uniqueTime}${randomPart}`;
  };

  // Handle Proses Pesanan & Generate Resi
  const handleProcessOrder = async (orderIds, isJasa = false) => {
    const ids = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean);
    
    // Ambil resi yang sudah ada dari order pertama di batch ini (jika ada)
    const firstOrder = sellerOrders.find(o => o.id === ids[0]);
    const resiToUse = isJasa ? 'JASA-INTERNAL' : (firstOrder?.resi || generateResi());

    Swal.fire({
      title: isJasa ? 'Tandai Jasa Selesai?' : 'Proses & Kirim Pesanan?',
      html: isJasa 
        ? "Status akan diubah menjadi 'Menunggu Konfirmasi Pembeli'."
        : `Menggunakan No. Resi Internal: <br/><b class="font-mono text-lg text-sky-600">${resiToUse}</b><br/><p class="text-sm mt-2">Pastikan barang sudah siap dikirim.</p>`,
      icon: 'info',
      showCancelButton: true,
      confirmButtonText: 'Ya, Lanjutkan',
      cancelButtonText: 'Batal',
      buttonsStyling: false,
      customClass: {
        popup: `rounded-[2.5rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
        confirmButton: 'px-8 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 mx-2 active:scale-95',
        cancelButton: `px-8 py-3 rounded-xl text-sm font-black !opacity-100 mx-2 transition-all ${isDarkMode ? 'bg-slate-700 text-gray-300 hover:bg-slate-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          const promises = ids.map(async (orderId) => {
            // Cari data order spesifik untuk mengambil resi-nya
            const currentOrder = sellerOrders.find(o => o.id === orderId);
            const finalResi = isJasa ? 'JASA-INTERNAL' : (currentOrder?.resi || generateResi());

            if (currentOrder?.status !== 'shipped') {
              await update(ref(db, `orders/${orderId}`), {
                status: 'shipped',
                resi: finalResi,
                shippedAt: currentOrder?.shippedAt || new Date().toISOString(),
              });
            }

            const order = sellerOrders.find(o => o.id === orderId);
            if (order) {
              await push(ref(db, 'notifications'), {
                userId: order.buyerId,
                title: isJasa ? 'Jasa Selesai Dikerjakan' : 'Paket Dikirim',
                message: isJasa ? `Seller menandai jasa selesai. Silakan cek hasil dan konfirmasi pesanan!` : `Paketmu sudah diserahkan ke kurir. Lacak dengan resi internal: ${finalResi}`,
                type: 'info',
                targetView: 'history',
                targetTab: 'shipped',
                orderId: orderId,
                createdAt: new Date().toISOString(),
                isRead: false
              });
            }
          });
          await Promise.all(promises);
          Swal.fire('Berhasil!', 'Status pesanan telah diupdate.', 'success');
        } catch (error) {
          console.error("Error processing order:", error);
          Swal.fire('Error', `Gagal mengupdate status pesanan. ${error?.message || 'Coba lagi.'}`, 'error');
        }
      }
    });
  };

  // Handle Request Withdrawal (Tarik Saldo)
  const handleRequestWithdrawal = () => {
    const currentBalance = saldoSiapCair; // Use unified balance
    
    if (currentBalance < 10000) {
        Swal.fire('Saldo Kurang', 'Minimal penarikan Rp 10.000', 'warning');
        return;
    }

    Swal.fire({
      title: 'Tarik Saldo',
      html: `
        <div class="text-left font-sans">
            <p class="text-xs text-gray-500 mb-2">Saldo Tersedia: <span class="font-bold text-green-600">${formatRupiah(currentBalance)}</span></p>
            <label class="text-xs font-bold text-gray-700">Nominal Penarikan</label>
            <div class="relative mt-1">
                <span class="absolute left-3 top-2.5 text-gray-500 text-xs font-bold">Rp</span>
                <input type="number" id="withdrawAmount" class="w-full pl-8 pr-3 py-2 border rounded-lg text-sm focus:border-sky-500 outline-none" placeholder="0">
            </div>
            <div class="mt-2 flex justify-end">
                <button type="button" id="btnWithdrawAll" class="px-3 py-1.5 bg-sky-50 text-sky-600 rounded-lg text-xs font-bold hover:bg-sky-100 transition-colors">
                    Tarik Semua Saldo
                </button>
            </div>
            <div class="mt-4 p-3 bg-blue-50 rounded-lg border border-blue-100">
                <p class="text-[10px] text-blue-800 leading-tight">
                    ⚠️ Pastikan Nomor Rekening di "Pengaturan" sudah benar.
                </p>
            </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Konfirmasi',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#0ea5e9',
      cancelButtonColor: '#64748b',
      customClass: {
          confirmButton: 'px-4 py-2 rounded-lg text-xs font-bold', // Slim button
          cancelButton: 'px-4 py-2 rounded-lg text-xs font-bold',
          popup: 'rounded-2xl'
      },
      didOpen: () => {
          const input = document.getElementById('withdrawAmount');
          const btnAll = document.getElementById('btnWithdrawAll');
          if(btnAll && input) {
            btnAll.addEventListener('click', () => {
                input.value = currentBalance;
            });
          }
      },
      preConfirm: () => {
          const amount = document.getElementById('withdrawAmount').value;
          if (!amount || amount < 10000) {
              Swal.showValidationMessage('Minimal penarikan Rp 10.000');
              return false;
          }
          if (amount > currentBalance) {
              Swal.showValidationMessage('Saldo tidak mencukupi');
              return false;
          }
          return amount;
      }
    }).then(async (result) => {
        if (result.isConfirmed) {
            const amount = parseInt(result.value);
            try {
                await push(ref(db, 'withdrawal_requests'), {
                    sellerId: user.uid,
                    storeName: sellerInfo?.storeName || 'Toko',
                    amount: amount,
                    bankDetails: sellerInfo?.paymentDetails || {},
                    status: 'pending',
                    createdAt: serverTimestamp()
                });
                Swal.fire({
                    icon: 'success',
                    title: 'Permintaan Terkirim',
                    text: 'Admin akan memproses pencairanmu.',
                    timer: 2000,
                    showConfirmButton: false
                });
            } catch (error) {
                Swal.fire('Error', error.message, 'error');
            }
        }
    });
  };

  // Handle Lihat Riwayat Saldo
  const handleShowHistory = () => {
    const historyOrders = sellerOrders.filter(o => o.payoutCompleted);
    
    const listItems = historyOrders.length > 0 
        ? historyOrders.map(o => {
            const items = Array.isArray(o.items) ? o.items : Object.values(o.items || {});
            const revenue = items.filter(i => i && i.sellerId === user?.uid).reduce((sum, item) => sum + ((item.price || 0) * (item.quantity || 0)), 0);
            const net = revenue - calculateAdminFee(revenue);
            return `
                <div class="flex justify-between items-center border-b border-gray-100 pb-2 mb-2 last:border-0">
                    <div class="text-left">
                        <p class="text-xs text-gray-500">${new Date(o.payoutAt || Date.now()).toLocaleDateString('id-ID')}</p>
                    </div>
                    <div class="text-right">
                        <p class="text-sm font-bold text-green-600">+ Rp ${net.toLocaleString('id-ID')}</p>
                        <p class="text-[10px] text-gray-400">Sudah Cair</p>
                    </div>
                </div>
            `;
        }).join('')
        : '<div class="text-center py-6 text-gray-400 text-sm">Belum ada riwayat pencairan dana.</div>';

    Swal.fire({
        title: '',
        html: `
            <div class="flex flex-col text-left font-sans">
                <h3 class="text-lg font-bold text-gray-800 mb-3 text-center">Riwayat Saldo Cair</h3>
                
                <div class="bg-gray-50 rounded-xl p-3 border border-gray-200 mb-3 max-h-60 overflow-y-auto custom-scrollbar">
                    ${listItems}
                </div>

                <div class="text-center mb-4">
                    <p class="text-xs text-gray-400 mb-1">Dana "Siap Cair" adalah total yang sudah ditransfer Admin.</p>
                    <p class="text-[10px] text-orange-500 font-bold bg-orange-50 p-2 rounded-lg border border-orange-100">
                        ⚠️ Pencairan saldo menggunakan kurs nasional. Biaya admin pihak ketiga (Bank/E-Wallet) ditanggung oleh Seller.
                    </p>
                </div>

                <div class="flex gap-2 mt-1">
                    <button id="btnCloseHistory" class="flex-1 py-2 rounded-lg font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors text-xs">
                        Tutup
                    </button>
                    <button id="btnContactAdmin" class="flex-1 py-2 rounded-lg font-bold text-white bg-sky-500 hover:bg-sky-600 shadow-md shadow-sky-200 transition-colors text-xs flex items-center justify-center gap-2">
                        Hubungi Admin (WA)
                    </button>
                </div>
            </div>
        `,
        showConfirmButton: false,
        showCancelButton: false,
        width: '400px',
        padding: '1rem',
        didOpen: () => {
            const btnClose = document.getElementById('btnCloseHistory');
            const btnContact = document.getElementById('btnContactAdmin');

            if (btnClose) {
                btnClose.addEventListener('click', () => Swal.close());
            }

            if (btnContact) {
                btnContact.addEventListener('click', () => {
                    const storeName = sellerInfo?.storeName || 'Toko Saya';
                    const message = `Halo Admin Trengdi, saya Seller ${storeName} ingin mencairkan saldo Rp________.\n\n(Saya memahami bahwa biaya admin transfer antar bank/e-wallet ditanggung sepenuhnya oleh Seller dan akan dipotong langsung oleh pihak penyedia layanan).`;
                    window.open(`https://wa.me/6289517587498?text=${encodeURIComponent(message)}`, '_blank');
                    Swal.close();
                });
            }
        }
    });
  };

  // Handle Terima Pesanan Makanan (Trengdi Food)
  const handleAcceptFoodOrder = async (orderIds) => {
    const ids = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean);
    Swal.fire({
      title: 'Terima Pesanan Ini?',
      text: "Status akan diubah menjadi 'Dimasak'. Pastikan Anda siap menyiapkannya.",
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Terima & Masak',
      cancelButtonText: 'Batal',
      buttonsStyling: false,
      customClass: {
        popup: `rounded-[2.5rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
        confirmButton: 'px-8 py-3 rounded-xl text-sm font-black text-white bg-green-600 hover:bg-green-700 shadow-lg shadow-green-200 transition-all !opacity-100 mx-2 active:scale-95',
        cancelButton: `px-8 py-3 rounded-xl text-sm font-black !opacity-100 mx-2 transition-all ${isDarkMode ? 'bg-slate-700 text-gray-300 hover:bg-slate-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`
      }
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          const promises = ids.map(async (orderId) => {
            // Update status order langsung di Realtime Database (diamankan oleh database.rules.json)
            const order = sellerOrders.find(o => o.id === orderId);
            if (order?.status !== 'being_prepared') {
              await update(ref(db, `orders/${orderId}`), { status: 'being_prepared' });
            }

            // Kirim notifikasi ke pembeli
            if (order) {
              await push(ref(db, 'notifications'), {
                userId: order.buyerId,
                title: 'Pesananmu sedang dimasak! 🍳',
                message: `Restoran ${sellerInfo?.storeName || 'Toko'} sedang menyiapkan pesananmu. Mohon ditunggu ya.`,
                type: 'info',
                targetView: 'history',
                targetTab: 'being_prepared', // Arahkan ke tab yang benar
                orderId: orderId,
                createdAt: new Date().toISOString(),
                isRead: false
              });
            }
          });
          await Promise.all(promises);
          Swal.fire('Pesanan Diterima!', 'Segera siapkan pesanan untuk pelanggan.', 'success');
        } catch (error) {
          console.error("Error accepting food order:", error);
          Swal.fire('Error', `Gagal menerima pesanan. ${error?.message || 'Coba lagi.'}`, 'error');
        }
      }
    });
  };

  const handleReadyFoodBatch = async (orderIds) => {
    const ids = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean);
    const orders = ids.map((id) => sellerOrders.find((order) => order.id === id)).filter((order) => order?.status === 'being_prepared');
    if (!orders.length) return;
    const slot = orders[0].deliverySlot || getDeliverySlot(orders[0].createdAt || Date.now());
    const sellerUid = user?.uid;
    const effectiveGroup = groupedOrders.find((group) => group.foodOrder && group.orderIds?.length === ids.length && ids.every((id) => group.orderIds.includes(id)));
    const baseBatchId = effectiveGroup?.batchId || buildBatchKey(sellerUid, slot);
    const pickupLocation = sellerInfo?.pickupLocation || {
      detail: sellerInfo?.storeAddress || '',
      lat: Number(sellerInfo?.storeLat),
      lng: Number(sellerInfo?.storeLng),
    };
    if (!pickupLocation.detail?.trim() || storeForm.storeLat === '' || storeForm.storeLng === '' || !Number.isFinite(pickupLocation.lat) || !Number.isFinite(pickupLocation.lng)) {
      Swal.fire('Lokasi resto belum lengkap', 'Simpan alamat resto dan koordinat pin pada Profil Toko sebelum memanggil driver.', 'warning');
      return;
    }
    const invalidDrop = orders.find((order) => !order.deliveryLocation || !Number.isFinite(Number(order.deliveryLocation.lat)) || !Number.isFinite(Number(order.deliveryLocation.lng)));
    if (invalidDrop) {
      Swal.fire('Titik pembeli belum lengkap', 'Batch ini punya pesanan tanpa koordinat pengantaran. Minta pembeli memperbarui pin lalu checkout kembali.', 'warning');
      return;
    }
    try {
      const basePoolRef = ref(db, `food_delivery_pool/${baseBatchId}`);
      const existingBatchSnap = await get(basePoolRef);
      const batchId = existingBatchSnap.exists() ? `${baseBatchId}__next_${orders[0].id}` : baseBatchId;
      const points = orders.map((order) => {
        const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
        return {
          orderId: order.id,
          buyerId: order.buyerId,
          buyerName: order.buyerName || 'Pembeli',
          deliveryLocation: order.deliveryLocation,
          buyerLocation: order.foodDeliveryAddress || order.deliveryAddress || order.deliveryLocation.detail || '',
          deliveryFee: Number(order.deliveryFee) || 0,
          note: order.note || '',
          itemsSummary: items.map((item) => `${item?.quantity || 1}x ${item?.name || 'Menu'}`).join(', '),
        };
      });
      if (batchId !== baseBatchId) {
        const updates = {};
        orders.forEach((order) => { updates[`orders/${order.id}/batchId`] = batchId; });
        await update(ref(db), updates);
      }
      await set(ref(db, `food_delivery_pool/${batchId}`), {
        batchId,
        orderId: points[0].orderId,
        orderIds: points.map((point) => point.orderId),
        isBatch: points.length > 1,
        status: 'available',
        deliverySlot: slot,
        sellerId: sellerUid,
        storeName: sellerInfo?.storeName || 'Resto',
        storeLocation: pickupLocation.detail,
        pickupLocation,
        buyerName: points.length > 1 ? `${points.length} titik pengantaran` : points[0].buyerName,
        buyerLocation: points[0].buyerLocation,
        deliveryPoints: points,
        deliveryFee: points.reduce((sum, point) => sum + point.deliveryFee, 0),
        itemsSummary: points.map((point) => `${point.buyerName}: ${point.itemsSummary}`).join(' • '),
        createdAt: new Date().toISOString(),
      });
      await Promise.all(points.map((point) => push(ref(db, 'notifications'), {
        userId: point.buyerId,
        title: 'Pesanan siap dicari driver 🚴',
        message: `${sellerInfo?.storeName || 'Resto'} sudah menyiapkan pesananmu untuk slot ${slot.split('_')[1] || ''}.`,
        type: 'info', targetView: 'history', targetTab: 'being_prepared', orderId: point.orderId, createdAt: new Date().toISOString(), isRead: false,
      })));
      Swal.fire('Batch siap!', `Driver TrengdiGo dapat mengambil ${points.length} pesanan pada slot yang sama.`, 'success');
    } catch (error) {
      console.error('Gagal menyiapkan batch Food:', error);
      Swal.fire('Belum berhasil', `Batch belum masuk antrean driver. ${error?.message || ''}`, 'error');
    }
  };

  // Handle Save Payment Settings
  const handleSavePaymentSettings = async (e) => {
    e.preventDefault();
    setIsUploading(true);
    try {
      let finalQrisUrl = paymentForm.qrisUrl;

      if (qrisFile) {
        const uploadData = await uploadToCloudinary(qrisFile);
        finalQrisUrl = uploadData.url;
      }

      const updatedPaymentDetails = {
        bankName: paymentForm.bankName,
        bankAccount: paymentForm.bankAccount,
        accountHolder: paymentForm.accountHolder,
        qrisUrl: finalQrisUrl
      };

      await update(ref(db, `users/${user.uid}/sellerInfo/paymentDetails`), updatedPaymentDetails);
      
      setSellerInfo(prev => ({ ...prev, paymentDetails: updatedPaymentDetails }));
      setIsPaymentModalOpen(false);
      Swal.fire('Berhasil', 'Info pencairan dana berhasil disimpan!', 'success');
    } catch (error) {
      Swal.fire('Gagal', error.message, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleQrisChange = (e) => {
    const file = e.target.files[0];
    if (file) { setQrisFile(file); setQrisPreview(URL.createObjectURL(file)); }
  };

  // Logic Grafik Real-time (Zeroing Data + Smart Date Filter)
  const chartData = useMemo(() => {
    const labels = [];
    const dataPoints = [];
    
    // Gunakan dateRange sebagai sumber kebenaran (Single Source of Truth)
    const start = new Date(dateRange.startDate);
    const end = new Date(dateRange.endDate);
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    // Cek apakah rentang waktu cuma 1 hari (Mode Harian/1D)
    const isSingleDay = start.getTime() >= new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();

    if (isSingleDay) {
        // Hourly Loop
        for(let i=0; i<24; i++) {
            labels.push(`${i}:00`);
            const hStart = new Date(start); hStart.setHours(i);
            const hEnd = new Date(start); hEnd.setHours(i, 59, 59, 999);
            
            const monthlySalesCheck = sellerOrders.filter(o => {
                const d = new Date(o.createdAt);
                return d >= hStart && d <= hEnd && ['processed', 'shipped', 'completed'].includes(o.status);
            });
            const hourlyRevenue = monthlySalesCheck.reduce((acc, order) => {
                const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
                const rev = items.filter(item => item && item.sellerId === user?.uid).reduce((sum, i) => sum + ((i.price || 0) * (i.quantity || 0)), 0);
                return acc + rev;
            }, 0);
            dataPoints.push(hourlyRevenue);
        }
    } else {
        // Daily Loop
        const current = new Date(start);
    
        while (current <= end) {
            // Format Label Sumbu X (Mobile Optimized)
            let label = current.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
            if (isMobile && chartFilter === '1W') {
                label = current.toLocaleDateString('id-ID', { weekday: 'short' }); // Sen, Sel, Rab
            }
            labels.push(label);

            const dayStart = new Date(current); dayStart.setHours(0,0,0,0);
            const dayEnd = new Date(current); dayEnd.setHours(23,59,59,999);

            const dailyRevenue = sellerOrders.filter(o => {
                const d = new Date(o.createdAt);
                return d >= dayStart && d <= dayEnd && ['processed', 'shipped', 'completed'].includes(o.status);
            }).reduce((acc, order) => {
                const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
                const rev = items.filter(item => item && item.sellerId === user?.uid).reduce((sum, i) => sum + ((i.price || 0) * (i.quantity || 0)), 0);
                return acc + rev;
            }, 0);
            dataPoints.push(dailyRevenue);
            current.setDate(current.getDate() + 1);
        }
    }

    // Tentukan Warna Tren (Hari Ini vs Kemarin)
    const lastValue = dataPoints[dataPoints.length - 1];
    const prevValue = dataPoints[dataPoints.length - 2] || 0;
    const isUp = lastValue >= prevValue;
    // Warna Hijau (Cuan) Default
    const mainColor = isMobile ? '#10b981' : '#0ea5e9'; // Hijau di HP, Biru di Web
    const gradientStart = isMobile ? 'rgba(16, 185, 129, 0.15)' : 'rgba(14, 165, 233, 0.2)';
    const gradientEnd = isMobile ? 'rgba(16, 185, 129, 0.01)' : 'rgba(14, 165, 233, 0)';

    return {
      labels,
      datasets: [{
        label: 'Pendapatan Toko',
        data: dataPoints,
        fill: true,
        backgroundColor: (context) => {
          const ctx = context.chart.ctx;
          const gradient = ctx.createLinearGradient(0, 0, 0, 300);
          gradient.addColorStop(0, gradientStart);
          gradient.addColorStop(1, gradientEnd);
          return gradient;
        },
        borderColor: mainColor,
        borderWidth: 1.5, // Garis lebih tipis & elegan
        tension: 0.4, // Smooth curve (Stockbit style)
        pointRadius: 0, // Titik data sembunyi (hanya muncul hover)
        pointHoverRadius: 4, // Muncul putih saat hover/tap
        pointHoverBackgroundColor: '#ffffff',
        pointHoverBorderColor: mainColor,
        pointHoverBorderWidth: 2,
        pointHitRadius: 20, // Area tap lebih besar
      }],
    };
  }, [sellerOrders, dateRange, user?.uid, isMobile, chartFilter]);

  // Handle Filter Desktop (Minggu Ini / Bulan Ini)
  const handleDatePreset = (type) => {
    const now = new Date();
    let start = new Date();
    let end = new Date();
    const toLocalISO = (d) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().split('T')[0];
    };

    if (type === 'week') {
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Senin
        start.setDate(diff);
    } else if (type === 'month') {
        start = new Date(now.getFullYear(), now.getMonth(), 1);
    }
    setDateRange({ startDate: toLocalISO(start), endDate: toLocalISO(end) });
    setChartFilter(type === 'week' ? '1W' : '1M'); // Sync visual mobile filter
  };

  // Handle Filter Mobile (1D, 1W, 1M, ALL)
  const handleMobileFilter = (f) => {
    setChartFilter(f);
    const now = new Date();
    let start = new Date();
    let end = new Date();
    const toLocalISO = (d) => {
         const offset = d.getTimezoneOffset() * 60000;
         return new Date(d.getTime() - offset).toISOString().split('T')[0];
    };

    if (f === '1D') {
        // Start = End = Today
    } else if (f === '1W') {
        start.setDate(now.getDate() - 6);
    } else if (f === '1M') {
        start.setDate(now.getDate() - 29);
    } else if (f === 'ALL') {
        start.setFullYear(now.getFullYear() - 1);
    }
    setDateRange({ startDate: toLocalISO(start), endDate: toLocalISO(end) });
  };

  const totalRevenueForPeriod = useMemo(() => {
      if (!chartData?.datasets?.[0]?.data) return 0;
      return chartData.datasets[0].data.reduce((a, b) => a + b, 0);
  }, [chartData]);

  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        mode: 'index',
        intersect: false,
        backgroundColor: isDarkMode ? 'rgba(17, 24, 39, 0.9)' : 'rgba(255, 255, 255, 0.9)',
        titleColor: isDarkMode ? '#f3f4f6' : '#1f2937',
        bodyColor: isDarkMode ? '#f3f4f6' : '#1f2937',
        borderColor: isDarkMode ? '#374151' : '#e5e7eb',
        borderWidth: 1,
        callbacks: {
          label: (context) => `Rp ${context.raw.toLocaleString('id-ID')}`
        }
      }
    },
    scales: {
      x: {
        grid: { display: false, drawBorder: false },
        ticks: { font: { size: 10 }, color: isDarkMode ? '#64748b' : '#94a3b8', maxTicksLimit: 6, maxRotation: 0 }
      },
      y: {
        display: true, // Tampilkan Sumbu Y di Desktop & Mobile
        grid: { display: !isMobile, drawBorder: false, color: isDarkMode ? '#334155' : '#f1f5f9', borderDash: [4, 4] },
        ticks: { 
          font: { size: 9 }, 
          color: isDarkMode ? '#64748b' : '#94a3b8',
          callback: (value) => value >= 1000 ? (value/1000).toFixed(0) + 'k' : value,
          maxTicksLimit: 5
        },
        beginAtZero: true
      }
    },
    interaction: {
      mode: 'nearest',
      axis: 'x',
      intersect: false,
    },
    onClick: () => {
        // Fitur Auto-Rotate Landscape saat grafik diklik (HP Only)
        if (isMobile) {
            try {
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().then(() => {
                        if (screen.orientation && screen.orientation.lock) {
                            screen.orientation.lock('landscape').catch(err => console.log("Orientation lock failed:", err));
                        }
                    }).catch(err => console.log("Fullscreen failed:", err));
                } else {
                    document.exitFullscreen().then(() => {
                        if (screen.orientation && screen.orientation.unlock) {
                            screen.orientation.unlock();
                        }
                    }).catch(err => console.log("Exit fullscreen failed:", err));
                }
            } catch (e) { console.log("Landscape mode not supported", e); }
        }
    }
  }), [isDarkMode, isMobile]);

  // Helper untuk format tanggal di HP
  const getMobileDateDisplay = () => {
    const now = new Date();
    const options = { day: 'numeric', month: 'long', year: 'numeric' };
    
    if (chartFilter === '1D') {
        return now.toLocaleDateString('id-ID', options);
    } else if (chartFilter === '1W') {
        const start = new Date();
        start.setDate(now.getDate() - 6);
        return `${start.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} - ${now.toLocaleDateString('id-ID', options)}`;
    } else if (chartFilter === '1M') {
        return now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    } else {
        return now.getFullYear();
    }
  };

  const points = sellerInfo?.points_loyalty || 0; // Poin Seller (Loyalitas)

  // Logic Saklar Otomatis (Date Range + Active Status)
  const statusKompetisi = useMemo(() => isCompetitionVisible(compSettings), [compSettings]);

  // Helper Status Badge (Biar warna-warni sesuai status)
  const getOrderStatusBadge = (status) => {
    switch (status) {
      case 'waiting_payment': return <span className="bg-orange-100 text-orange-700 px-2 py-1 rounded-full text-xs font-bold">Belum Bayar</span>;
      case 'being_prepared': return <span className="bg-yellow-100 text-yellow-700 px-2 py-1 rounded-full text-xs font-bold">Sedang Disiapkan</span>;
      case 'waiting_verification': return <span className="bg-yellow-100 text-yellow-700 px-2 py-1 rounded-full text-xs font-bold">Verifikasi Admin</span>;
      case 'processed': return <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-full text-xs font-bold">Perlu Dikirim</span>;
      case 'shipped': return <span className="bg-purple-100 text-purple-700 px-2 py-1 rounded-full text-xs font-bold">Dikirim</span>;
      case 'completed': return <span className="bg-green-100 text-green-700 px-2 py-1 rounded-full text-xs font-bold">Selesai</span>;
      case 'cancelled': return <span className="bg-red-100 text-red-700 px-2 py-1 rounded-full text-xs font-bold">Batal</span>;
      default: return <span className="bg-gray-100 text-gray-600 px-2 py-1 rounded-full text-xs font-bold">{status}</span>;
    }
  };

  // Handle Back Button di Mobile
  const handleMobileBack = () => {
    if (mobileView === 'add_product' && editingProductId) {
      handleCancelEdit(); // Clear form if editing
      setMobileView('product_list'); // Go to product list after cancelling edit
    } else if (mobileView !== 'menu') {
      setMobileView('menu');
      setEditingProductId(null); // Pastikan clear state edit juga jika ada
    } else {
      onBack();
    }
  };

  // LOGIKA SCANNER UI
  useEffect(() => {
    if (isScannerOpen) {
      const scanner = new Html5QrcodeScanner("reader", { 
        fps: 10, 
        qrbox: { width: 250, height: 250 },
        rememberLastUsedCamera: true,
        aspectRatio: 1.0
      });

      scanner.render((result) => {
        scanner.clear();
        setIsScannerOpen(false);
        handleScanVoucher(result);
      }, (error) => {
        // Silent error while scanning
      });
    }
  }, [isScannerOpen]);

  // LOGIKA SCAN VOUCHER TRENGDI BERBAGI
  const handleScanVoucher = async (scanResult) => {
    try {
      // Parsing data QR (ID|Type)
      const voucherId = scanResult.includes('|') ? scanResult.split('|')[0] : scanResult;
      const voucherRef = doc(dbFirestore, 'sobat_berbagi', voucherId);
      const vSnap = await getDoc(voucherRef);

      if (!vSnap.exists()) throw new Error("Voucher tidak valid!");
      const vData = vSnap.data();

      if (vData.status === 'used') throw new Error("Voucher sudah pernah digunakan!");

      // 1. Update status voucher di Firestore
      await updateDoc(voucherRef, {
        status: 'used',
        usedAt: firestoreTimestamp(),
        storeId: user.uid, // Catat otomatis toko yang men-scan
        storeName: sellerInfo?.storeName || 'Mitra Trengdi'
      });

      // 2. Tambah Saldo Pending Payout Seller di Realtime DB
      const sellerRef = ref(db, `users/${user.uid}/sellerInfo`);
      const currentPayout = sellerInfo?.sharingPayout || 0;
      await update(sellerRef, {
        sharingPayout: currentPayout + vData.price
      });

      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
      Swal.fire({
        title: 'Voucher Valid! ✅',
        text: `Paket ${vData.packageType} berhasil diklaim. Saldo Anda bertambah ${formatRupiah(vData.price)}`,
        icon: 'success'
      });

    } catch (error) {
      Swal.fire('Scan Gagal', error.message, 'error');
    }
  };

  // Sidebar Menu Items Configuration
  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={20} /> },
    { id: 'messages', label: 'Pesan Pelanggan', icon: <MessageCircle size={20} /> },
    { id: 'store_settings', label: 'Profil Toko', icon: <Store size={20} /> },
    { id: 'add_product', label: 'Tambah Produk', icon: <PlusSquare size={20} /> },
    { id: 'promotions', label: 'Promosi / Flash Sale', icon: <Megaphone size={20} /> },
    { id: 'product_list', label: 'Produk Saya', icon: <Package size={20} /> },
    { id: 'reviews', label: 'Ulasan Produk', icon: <MessageCircle size={20} /> },
    { id: 'orders', label: 'Pesanan Masuk', icon: <ShoppingBag size={20} />, badge: incomingOrdersCount },
    { id: 'finance', label: 'Rekening Pencairan', icon: <CreditCard size={20} /> },
    { id: 'withdrawals', label: 'Riwayat Penarikan', icon: <Wallet size={20} /> },
  ];

  return (
    <div className={`h-[100dvh] flex overflow-hidden font-sans transition-colors duration-300 ${isDarkMode ? 'bg-slate-900 text-white' : 'bg-[#F8FAFC] text-slate-800'}`}>
      
      {/* --- SIDEBAR DESKTOP --- */}
      <aside className={`hidden md:flex flex-col w-72 h-full border-r transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
        {/* Logo & Store Name Area */}
        <div className="p-6 border-b border-gray-100 dark:border-slate-700">
          <h1 className="text-2xl font-black text-sky-600 tracking-tighter">Trengdi</h1>
          <div className="mt-4 flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-gray-100 dark:border-slate-700">
            <div className="w-10 h-10 rounded-full bg-sky-100 flex items-center justify-center text-sky-600 font-bold">
              {sellerInfo?.storeName?.charAt(0) || 'S'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold opacity-50 uppercase tracking-wider">Toko Saya</p>
              <h3 className="font-bold text-sm truncate">{sellerInfo?.storeName || 'Store'}</h3>
            </div>
          </div>
        </div>

        {/* Menu List Area */}
        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
          {menuItems.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                if (item.action) {
                  item.action();
                } else {
                  // Jika klik 'Tambah Produk' secara manual dari sidebar, bersihkan form edit agar bersih
                  if (item.id === 'add_product' && editingProductId) handleCancelEdit();
                  setActiveTab(item.id);
                }
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-bold transition-all group ${
                activeTab === item.id 
                  ? 'bg-sky-600 text-white shadow-lg shadow-sky-200 dark:shadow-none' 
                  : (isDarkMode ? 'text-slate-400 hover:bg-slate-700 hover:text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-sky-600')
              }`}
            >
              <div className="flex items-center gap-3">
                {item.icon}
                <span>{item.label}</span>
              </div>
              {item.badge > 0 && (
                <span className="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-4 border-t border-gray-100 dark:border-slate-700">
          <button onClick={onBack} className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all">
            <ArrowLeft size={20} />
            <span>Keluar Dashboard</span>
          </button>
        </div>
      </aside>

      {/* --- MAIN CONTENT AREA --- */}
      <div className="hidden md:flex flex-1 flex-col h-full overflow-hidden">
        
        {/* Content Header (Mobile Friendly Header) */}
        <header className={`flex items-center justify-between px-6 py-4 border-b md:bg-transparent ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
           <div className="flex items-center gap-4">
              <button onClick={onBack} className="md:hidden p-2 rounded-lg bg-gray-100 dark:bg-slate-700">
                <ArrowLeft size={20} />
              </button>
              <h2 className="text-xl font-bold">
                {menuItems.find(m => m.id === activeTab)?.label || 'Seller Panel'}
              </h2>
           </div>
           <div className="flex items-center gap-3">
              {sellerInfo?.isTrustedSeller && <div className="hidden md:flex items-center gap-1.5 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full border border-blue-100 dark:border-blue-800 text-[10px] font-black uppercase tracking-wider"><CheckCircle size={14}/> Verified Seller</div>}
           </div>
        </header>

        {/* Dynamic Content Switcher */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8">
          {!isVerifiedSeller ? (
            (sellerInfo?.verificationStatus === 'pending' ? (
            <div className={`rounded-2xl border p-6 text-center ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
              <Clock size={32} className="mx-auto text-amber-500 mb-3" />
              <h3 className="font-bold text-base mb-1">Menunggu Verifikasi Admin</h3>
              <p className="text-sm text-gray-500">Data toko kamu sudah terkirim dan sedang ditinjau admin. Setelah disetujui, dashboard seller akan terbuka otomatis di sini.</p>
            </div>
          ) : (
            <SellerVerification user={user} onVerificationSuccess={handleVerificationSuccess} />
          ))
          ) : (
            <div className="max-w-6xl mx-auto space-y-8">
              
              {/* 1. DASHBOARD VIEW */}
              {activeTab === 'dashboard' && (
                <div className="space-y-8 animate-in fade-in duration-500">
                    {statusKompetisi && !eventDismissed && (() => {
                    return (
                      <div className={`p-4 rounded-2xl border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                        <div className="min-w-0">
                          <h3 className="font-bold text-lg">Trengdi Juara — Event</h3>
                          <p className="text-sm text-gray-500 mt-1">Kompetisi ini opsional dan tidak memengaruhi akses Upload Video atau Poin Seller.</p>
                          <p className="text-xs text-gray-500 mt-1">Biaya tiket: {compSettings.ticketPrice ? `Rp ${parseInt(compSettings.ticketPrice).toLocaleString('id-ID')}` : '-'} • Kuota: {compSettings.quota || '-'}</p>
                          <p className="text-sm text-gray-500">Hadiah: 1) {compSettings.prizes?.first ? `Rp ${parseInt(compSettings.prizes.first).toLocaleString('id-ID')}` : '-'} • 2) {compSettings.prizes?.second ? `Rp ${parseInt(compSettings.prizes.second).toLocaleString('id-ID')}` : '-'} • 3) {compSettings.prizes?.third ? `Rp ${parseInt(compSettings.prizes.third).toLocaleString('id-ID')}` : '-'}</p>
                          <p className="text-xs text-gray-400 mt-2">Periode: {compSettings.startDate} — {compSettings.endDate}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          {!sellerInfo?.isCompetitor && (
                            <button onClick={joinCompetition} className="px-4 py-2 bg-sky-600 text-white rounded-lg font-bold">Ikuti Event</button>
                          )}
                          <button onClick={() => { setEventDismissed(true); try { localStorage.setItem(`eventDismissed_${user?.uid}`, '1'); } catch(e){} }} className="px-3 py-2 text-sm text-gray-500">Tutup</button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Video & Live tools are available from the desktop dashboard too. */}
                  <section className={`rounded-2xl border p-5 shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <div className="mb-4">
                      <h3 className="font-bold text-lg">Konten Toko</h3>
                      <p className="mt-1 text-sm text-gray-500">Upload video ke Trengdi Video atau lihat informasi fitur Live.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setIsVideoModalOpen(true)}
                        className="min-h-14 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-700 px-4 py-3 text-white font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-110 transition-all"
                      >
                        <Video size={19} /> Upload Video
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLiveStudioOpen(true)}
                        className="min-h-14 rounded-xl bg-gradient-to-r from-red-600 to-rose-700 px-4 py-3 text-white font-bold flex items-center justify-center gap-2 hover:brightness-110 transition-all"
                      >
                        <Radio size={19} /> Mulai Live
                      </button>
                    </div>
                  </section>

                  {/* Row 1: Ringkasan Hari Ini */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {/* Card Saldo */}
                    <div className={`p-6 rounded-2xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                       <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-4">Saldo Virtual (Rekber)</p>
                       <div className="space-y-2">
                          <div className="flex justify-between items-center gap-2"><span className="shrink-0 text-xs text-gray-500">Tertahan:</span> <span className="min-w-0 break-words text-right font-bold text-orange-500 text-sm [overflow-wrap:anywhere]">{formatRupiah(saldoTertahan)}</span></div>
                          <div className="flex justify-between items-end gap-2"><span className="shrink-0 text-xs text-gray-500">Siap Cair:</span> <span className="min-w-0 break-words text-right font-black text-green-600 text-xl [overflow-wrap:anywhere]">{formatRupiah(saldoSiapCair)}</span></div>
                       </div>
                       <button onClick={handleRequestWithdrawal} className="w-full mt-4 py-2 bg-sky-600 text-white text-xs font-bold rounded-lg hover:bg-sky-700 shadow-lg shadow-sky-200 dark:shadow-none">Tarik Saldo</button>
                    </div>
                    {/* Card Pesanan */}
                    <div className={`p-6 rounded-2xl border shadow-sm flex flex-col justify-between ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                       <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Pesanan Masuk</p>
                       <h3 className="text-3xl font-black mt-2">{incomingOrdersCount}</h3>
                       <p className="text-xs text-gray-500 font-medium">Perlu dikirimkan segera</p>
                    </div>
                    {/* Card Poin */}
                    <div className={`p-6 rounded-2xl border shadow-sm flex flex-col justify-between ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                       <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Poin Seller</p>
                       <h3 className="text-3xl font-black text-sky-500 mt-2">{points}</h3>
                       <div className="w-full bg-gray-100 dark:bg-slate-700 h-1.5 rounded-full mt-2 overflow-hidden"><div className="bg-yellow-400 h-full" style={{width: `${Math.min(points, 100)}%`}}></div></div>
                       <p className="text-[11px] leading-relaxed text-gray-500 mt-3">+10 poin setiap pesanan toko selesai diproses. 50 poin membuka video produk; tukarkan di sini. Poin tidak berkurang.</p>
                       {!sellerInfo?.canUploadVideo ? (
                         <button
                           type="button"
                           onClick={handleRedeemVideo}
                           disabled={points < 50}
                           className={`mt-3 w-full rounded-lg px-3 py-2 text-xs font-bold transition-colors ${points >= 50 ? 'bg-sky-600 text-white hover:bg-sky-700' : 'bg-gray-100 text-gray-400 cursor-not-allowed dark:bg-slate-700'}`}
                         >
                           {points >= 50 ? 'Tukarkan Fitur Video' : `Butuh ${Math.max(0, 50 - points)} poin lagi`}
                         </button>
                       ) : (
                         <p className="mt-3 flex items-center justify-center gap-1 rounded-lg bg-green-50 py-2 text-xs font-bold text-green-700 dark:bg-green-900/30 dark:text-green-300"><CheckCircle size={14} /> Video produk terbuka</p>
                       )}
                    </div>
                    {/* Card Pengunjung */}
                    <div className={`p-6 rounded-2xl border shadow-sm flex flex-col justify-between ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                       <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Pengunjung Toko</p>
                       <h3 className="text-3xl font-black mt-2">0</h3>
                       <p className="text-xs text-gray-500 font-medium">Statistik kunjungan toko</p>
                    </div>
                  </div>

                  {/* Row 2: Grafik Penjualan */}
                  <div className={`p-6 rounded-3xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <div className="flex justify-between items-center mb-6">
                       <h3 className="font-bold text-lg flex items-center gap-2"><TrendingUp size={20} className="text-sky-500"/> Tren Penjualan</h3>
                       <div className="flex gap-2">
                          <button onClick={() => handleDatePreset('week')} className="px-3 py-1 text-[10px] font-bold rounded-lg bg-gray-100 dark:bg-slate-700">Minggu Ini</button>
                          <button onClick={() => handleDatePreset('month')} className="px-3 py-1 text-[10px] font-bold rounded-lg bg-gray-100 dark:bg-slate-700">Bulan Ini</button>
                       </div>
                    </div>
                    <div className="h-80 w-full">
                      <Line options={chartOptions} data={chartData} />
                    </div>
                  </div>
                </div>
              )}

              {/* 2. TAMBAH PRODUK VIEW */}
              {activeTab === 'add_product' && (
                <div className="max-w-3xl animate-in slide-in-from-right-4 duration-300">
                  <div className={`p-6 md:p-8 rounded-3xl border shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <div className="flex justify-between items-center mb-4">
                        <h3 className={`text-xl font-bold flex items-center gap-2 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>
                            {editingProductId ? <Edit size={22} className="text-orange-500" /> : <PlusSquare size={22} className="text-sky-600" />} 
                            {editingProductId ? `Edit: ${productForm.name}` : 'Tambah Produk Baru'}
                        </h3>
                        {editingProductId && <button onClick={handleCancelEdit} className="text-xs text-red-500 font-bold hover:underline">Batal Edit</button>}
                    </div>
                    
                    <div className="bg-amber-50 dark:bg-amber-900/20 p-4 rounded-2xl border border-amber-100 dark:border-amber-800 mb-6 flex gap-3">
                        <Info className="text-amber-600 shrink-0" size={20} />
                        <p className="text-xs text-amber-800 dark:text-amber-300">Minimal harga Rp10.000 untuk menutupi biaya admin marketplace.</p>
                    </div>

                    <form onSubmit={handleSaveProduct} className="space-y-6">
                      {/* 1. SEKTOR MEDIA (SIDE BY SIDE) */}
                      <div className="grid grid-cols-2 gap-4">
                        {selectedImages.length < 3 ? (
                          <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-400 hover:border-sky-500 transition-all cursor-pointer relative h-36 ${isDarkMode ? 'border-slate-600 bg-slate-700/50 hover:bg-slate-700' : 'border-gray-200 bg-gray-50 hover:bg-sky-50'}`}>
                            <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => handleMediaChange(e, 'image')} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                            <ImageIcon size={28} className="mb-2 text-sky-600" />
                            <span className="text-xs font-bold">Tambah Foto ({selectedImages.length}/3)</span>
                          </div>
                        ) : (
                          <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-300 h-36 ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-gray-50'}`}>
                            <CheckCircle size={28} className="mb-2 text-green-500" />
                            <span className="text-xs font-bold text-green-500">Maksimal (3/3)</span>
                          </div>
                        )}

                        {sellerInfo?.canUploadVideo ? (
                          <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-400 hover:border-purple-500 transition-all cursor-pointer relative h-36 ${isDarkMode ? 'border-slate-600 bg-slate-700/50 hover:bg-slate-700' : 'border-gray-200 bg-gray-50 hover:bg-purple-50'}`}>
                            <input type="file" accept="video/*" onChange={(e) => handleMediaChange(e, 'video')} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                            {mediaType === 'video' && mediaPreview ? (
                              <video src={mediaPreview} className="w-full h-full object-cover rounded-lg" controls />
                            ) : (
                              <>
                                <Video size={28} className="mb-2 text-purple-600" />
                                <span className="text-xs font-bold">Upload Video</span>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-300 h-36 cursor-not-allowed ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-gray-50'}`}>
                            <Lock size={28} className="mb-2" />
                            <span className="text-xs font-bold">Video Terkunci</span>
                            <span className="mt-1 text-center text-[10px]">Perlu 50 Poin Seller. Tukarkan di kartu Poin Seller.</span>
                          </div>
                        )}
                      </div>

                      {/* Thumbnail Preview Row */}
                      {mediaType === 'image' && selectedImages.length > 0 && (
                        <div className="flex gap-2 mt-3 overflow-x-auto pb-2 scrollbar-hide">
                          {selectedImages.map((img, index) => (
                            <div key={index} className="relative w-20 h-20 md:w-24 md:h-24 rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700 group shrink-0 shadow-sm">
                              <img src={img.url} alt={`preview-${index}`} className="w-full h-full object-cover" />
                              <button 
                                type="button"
                                onClick={() => handleRemoveImage(index)}
                                className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-white text-[10px] font-bold"
                              >
                                HAPUS
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 2. LOGIKA KATEGORI & SUB-KATEGORI */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Kategori Utama</label>
                          <select 
                            value={productForm.category} 
                            onChange={e => setProductForm({...productForm, category: e.target.value, subCategory: '', skinProblem: ''})}
                            className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}
                          >
                            <option value="Niaga Food">Trengdi Food</option>
                            <option value="Skin Care">Skin Care</option>
                            <option value="Fashion">Fashion</option>
                            <option value="Isi Pulsa">Isi Pulsa</option>
                            <option value="Game">Top Up Game</option>
                            <option value="Jasa">Jasa</option>
                          </select>
                        </div>

                        {/* Dynamic Sub-Category based on Category Selection */}
                        {productForm.category === 'Niaga Food' && (
                          <div className="space-y-1 animate-in fade-in duration-300">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Sub-Kategori Makanan</label>
                            <select value={productForm.subCategory} onChange={e => setProductForm({...productForm, subCategory: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}>
                              <option value="">Pilih...</option>
                              <option value="Ayam">Ayam</option><option value="Minuman">Minuman</option><option value="Snack">Snack</option><option value="Mie">Mie</option>
                            </select>
                          </div>
                        )}

                        {productForm.category === 'Skin Care' && (
                          <div className="space-y-1 animate-in fade-in duration-300">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Jenis Produk Skincare</label>
                            <select value={productForm.subCategory} onChange={e => setProductForm({...productForm, subCategory: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}>
                              <option value="">Pilih...</option>
                              <option value="Face Wash / Sabun">Face Wash / Sabun</option><option value="Serum / Essence">Serum / Essence</option><option value="Moisturizer / Cream">Moisturizer / Cream</option><option value="Sunscreen">Sunscreen</option><option value="Kosmetik / Makeup">Kosmetik / Makeup</option>
                            </select>
                          </div>
                        )}

                        {productForm.category === 'Fashion' && (
                          <div className="space-y-1 animate-in fade-in duration-300">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Sub-Kategori Fashion</label>
                            <select value={productForm.subCategory} onChange={e => setProductForm({...productForm, subCategory: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}>
                              <option value="">Pilih...</option>
                              <option value="Pria">Pria</option><option value="Wanita">Wanita</option><option value="Hijab">Hijab</option><option value="Sepatu">Sepatu</option><option value="Aksesoris">Aksesoris</option>
                            </select>
                          </div>
                        )}

                        {productForm.category === 'Game' && (
                          <div className="space-y-1 animate-in fade-in duration-300">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Pilih Game</label>
                            <select value={productForm.subCategory} onChange={e => setProductForm({...productForm, subCategory: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}>
                              <option value="">Pilih...</option>
                              <option value="Mobile Legends">Mobile Legends</option><option value="Free Fire">Free Fire</option><option value="Valorant">Valorant</option><option value="PUBG Mobile">PUBG Mobile</option><option value="Genshin Impact">Genshin Impact</option><option value="Arena of Valor">Arena of Valor</option>
                            </select>
                          </div>
                        )}
                      </div>

                      {/* 3. DETAIL INFORMASI PRODUK */}
                      <div className="space-y-4">
                        <div className="space-y-1"><label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Nama Produk</label><input required type="text" placeholder="Nama Produk" value={productForm.name} onChange={e => setProductForm({...productForm, name: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} /></div>
                        <div className="grid grid-cols-2 gap-4">
                          <input type="text" aria-label="Brand produk" placeholder="Brand (opsional)" value={productForm.brand} onChange={e => setProductForm({...productForm, brand: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} />
                          <select value={productForm.condition} onChange={e => setProductForm({...productForm, condition: e.target.value})} aria-label="Kondisi produk" className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`}><option value="Baru">Kondisi: Baru</option><option value="Bekas">Kondisi: Bekas</option></select>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-1"><label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Harga (Rp)</label><input required type="number" placeholder="0" value={productForm.price} onChange={e => setProductForm({...productForm, price: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} /></div>
                          <div className="space-y-1"><label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>{productForm.category === 'Jasa' ? "Kuota Antrean" : "Stok"}</label><input required type="number" placeholder="0" value={productForm.stock} onChange={e => setProductForm({...productForm, stock: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} /></div>
                        </div>
                        <div className={`rounded-xl border p-3 ${isDarkMode ? 'border-orange-900/50 bg-orange-900/10' : 'border-orange-100 bg-orange-50/60'}`}>
                          <label className="mb-1 block text-xs font-bold text-[#EE4D2D]">Penawaran Diskon (opsional)</label>
                          <input type="number" min="0" placeholder="Harga sebelum diskon (Rp)" value={productForm.originalPrice} onChange={e => setProductForm({...productForm, originalPrice: e.target.value})} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[#EE4D2D] ${isDarkMode ? 'border-slate-600 bg-slate-700 text-white' : 'border-gray-200 bg-white'}`} />
                          <p className={`mt-1 text-[10px] ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Isi harga normal yang lebih tinggi dari harga jual agar produk masuk filter Diskon.</p>
                        </div>
                        <div className="space-y-1"><label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Deskripsi Singkat</label><textarea required placeholder="Jelaskan produkmu..." value={productForm.description} onChange={e => setProductForm({...productForm, description: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none resize-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} rows="3"></textarea></div>
                      </div>

                      {/* VOUCHER DISKON SECTION */}
                      <div className={`p-5 rounded-2xl border space-y-4 ${isDarkMode ? 'bg-orange-900/10 border-orange-900/30' : 'bg-orange-50/50 border-orange-100'}`}>
                        <p className="text-sm font-bold text-orange-700 flex items-center gap-2"><Tag size={18}/> Buat Voucher Diskon (Opsional)</p>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-1"><label className="text-[10px] font-bold text-orange-600 uppercase">Kode Voucher</label><input type="text" placeholder="MISAL: DISKON5RB" value={productForm.voucherCode} onChange={e => setProductForm({...productForm, voucherCode: e.target.value.toUpperCase()})} className={`w-full px-4 py-2.5 rounded-lg border text-sm uppercase focus:border-orange-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-orange-200'}`} /></div>
                          <div className="space-y-1"><label className="text-[10px] font-bold text-orange-600 uppercase">Potongan (Rp)</label><input type="number" placeholder="0" value={productForm.voucherAmount} onChange={e => setProductForm({...productForm, voucherAmount: e.target.value})} className={`w-full px-4 py-2.5 rounded-lg border text-sm focus:border-orange-500 outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-orange-200'}`} /></div>
                        </div>
                      </div>

                      {/* 4. STATUS PENGONTROL & AKSI UTAMA */}
                      <div className={`flex items-center justify-between p-4 rounded-2xl border transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50 border-gray-200'}`}>
                        <div><p className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Status Produk</p><p className="text-[10px] text-gray-500">{productForm.isActive ? 'Produk Tampil di Toko' : 'Produk Disembunyikan'}</p></div>
                        <button type="button" onClick={() => setProductForm({...productForm, isActive: !productForm.isActive})} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 ${productForm.isActive ? 'bg-green-500' : 'bg-gray-300'}`}><span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-300 ${productForm.isActive ? 'translate-x-6' : 'translate-x-1'}`} /></button>
                      </div>

                      <button disabled={isUploading} type="submit" className={`w-full py-4 rounded-2xl font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-xl shadow-sky-200/50 transition-all flex items-center justify-center gap-2 active:scale-[0.98] ${isUploading ? 'opacity-70 cursor-wait' : ''}`}>
                        {isUploading ? <Loader2 size={24} className="animate-spin" /> : <><Plus size={24} /> {editingProductId ? 'Update Produk' : 'Simpan Produk'}</>}
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* 3. PRODUK ANDA VIEW */}
              {activeTab === 'reviews' && <SellerProductReviews sellerId={user?.uid} products={products} focusProductId={reviewAction?.productId} focusReviewId={reviewAction?.reviewId} />}
              {activeTab === 'promotions' && <FlashSaleSeller products={products} user={user} />}
              {activeTab === 'product_list' && (
                <div className="animate-in slide-in-from-right-4 duration-300">
                   {/* Render Kolom Kanan (List Produk) kesini */}
                   <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {products.map(prod => (
                        <div key={prod.id} className={`p-4 rounded-2xl border flex gap-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100 shadow-sm'}`}>
                           <img src={prod.mediaUrl} className="w-20 h-20 rounded-xl object-cover" alt="" />
                           <div className="flex-1">
                              <h4 className="font-bold text-sm line-clamp-1">{prod.name}</h4>
                              <p className={`font-bold ${isDarkMode ? 'text-orange-400' : 'text-sky-600'}`}>Rp {parseInt(prod.price).toLocaleString()}</p>
                              <p className="text-xs text-gray-400">Stok: {prod.stock}</p>
                              <div className="flex gap-2 mt-2">
                                 <button onClick={() => handleEditClick(prod)} className="p-1.5 rounded-lg bg-gray-100 dark:bg-slate-700"><Edit size={14}/></button>
                                 <button onClick={() => handleDeleteProduct(prod.id)} className="p-1.5 rounded-lg bg-red-50 text-red-500"><Trash2 size={14}/></button>
                              </div>
                           </div>
                        </div>
                      ))}
                   </div>
                </div>
              )}

              {/* 4. PESANAN MASUK VIEW */}
              {activeTab === 'orders' && (
                <div className="animate-in slide-in-from-bottom-4 duration-300">
                  <div className={`rounded-3xl border shadow-sm overflow-hidden ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <div className="p-6 border-b flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                       <h3 className="font-bold text-lg">Manajemen Order</h3>
                       <div className="flex flex-wrap items-center gap-2">
                       <div className={`flex p-1 rounded-xl ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                          {[
                            { id: 'all', label: 'Semua Jenis' },
                            { id: 'products', label: 'Produk & Paket' },
                            { id: 'food', label: 'Trengdi Food' },
                          ].map((kind) => (
                            <button key={kind.id} type="button" onClick={() => setOrderKindFilter(kind.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${orderKindFilter === kind.id ? (kind.id === 'food' ? 'bg-orange-500 text-white shadow-sm' : 'bg-sky-600 text-white shadow-sm') : 'text-gray-500 hover:text-gray-700'}`}>
                              {kind.label}
                            </button>
                          ))}
                       </div>
                       <div className={`flex p-1 rounded-xl ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
                          <button 
                            onClick={() => setOrderFilter('processed')}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${orderFilter === 'processed' ? 'bg-sky-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                          >
                            Perlu Diproses ({incomingOrdersCount})
                          </button>
                          <button 
                            onClick={() => setOrderFilter('all')}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${orderFilter === 'all' ? 'bg-sky-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                          >
                            Semua Pesanan
                          </button>
                       </div>
                       </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left relative">
                            <thead className={`font-bold sticky top-0 z-10 shadow-sm ${isDarkMode ? 'bg-slate-700 text-gray-200' : 'bg-gray-50 text-gray-600'}`}>
                                <tr>
                                    <th className="px-6 py-4">ID Pemesanan</th>
                                    <th className="px-6 py-4">Pembeli</th>
                                    <th className="px-6 py-4">Produk</th>
                                    <th className="px-6 py-4">Status</th>
                                    <th className="px-6 py-4">Total</th>
                                    <th className="px-6 py-4">Aksi</th>
                                </tr>
                            </thead>
                            <tbody className={`divide-y ${isDarkMode ? 'divide-slate-700 text-gray-300' : 'divide-gray-100'}`}>
                                {(() => {
                                    const displayOrders = visibleSellerOrders;
                                    
                                    if (displayOrders.length === 0) {
                                        return (
                                            <tr>
                                                <td colSpan="6" className="px-6 py-12 text-center text-gray-500">
                                                    <div className="flex flex-col items-center justify-center opacity-40">
                                                        <Package size={48} className="mb-2" />
                                                    <p className="font-bold">Belum ada pesanan {orderKindFilter === 'food' ? 'Trengdi Food' : orderKindFilter === 'products' ? 'produk atau paket' : ''}{orderFilter === 'processed' ? ' yang perlu diproses' : ''}.</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    }

                                    return displayOrders.map(order => {
                                        const isJasa = order.mergedItems.some(i => i.category === 'Jasa');
                                        const isNiagaFoodOrder = order.foodOrder || isFoodOrderGroup(order.mergedItems);
                                        return (
                                            <tr key={order.id} className={`hover:transition-colors ${isDarkMode ? 'hover:bg-slate-700/50' : 'hover:bg-gray-50'}`}>
                                                <td className="px-6 py-4 font-medium text-xs">#{order.id.slice(-6).toUpperCase()}</td>
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-7 h-7 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center text-[10px] font-bold">
                                                            {order.buyerName?.charAt(0) || 'U'}
                                                        </div>
                                                        <span className="font-bold">{order.buyerName}</span>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="space-y-1">
                                                        {order.mergedItems.map((item, idx) => (
                                                            <div key={idx} className="text-xs">
                                                                <span className={`font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>{item.name}</span>
                                                                <span className="text-sky-500 font-black ml-1">(x{item.quantity})</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    {getOrderStatusBadge(order.status)}
                                                </td>
                                                <td className={`px-6 py-4 font-bold ${isDarkMode ? 'text-orange-400' : 'text-sky-600'}`}>
                                                    Rp {(order.totalPrice || 0).toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex gap-2">
                                                        {order.status === 'processed' ? (
                                                            isNiagaFoodOrder ? (
                                                                <button onClick={() => handleAcceptFoodOrder(order.orderIds || order.id)} className="text-white bg-green-600 px-3 py-1.5 rounded-lg text-[10px] font-bold hover:bg-green-700 transition-colors shadow-sm">Terima & Masak</button>
                                                            ) : (
                                                                <button onClick={() => handleProcessOrder(order.orderIds || order.id, isJasa)} className="text-white bg-sky-600 px-3 py-1.5 rounded-lg text-[10px] font-bold hover:bg-sky-700 transition-colors shadow-sm">{isJasa ? 'Tandai Selesai' : 'Proses & Kirim'}</button>
                                                            )
                                                        ) : (isNiagaFoodOrder && order.status === 'being_prepared' ? (
                                                            <button onClick={() => handleReadyFoodBatch(order.orderIds || order.id)} className="text-white bg-orange-500 px-3 py-1.5 rounded-lg text-[10px] font-bold hover:bg-orange-600 transition-colors shadow-sm">Pesanan Siap Diambil</button>
                                                        ) : (
                                                            <button className="p-1.5 rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-500 hover:text-sky-600 transition-colors">
                                                                <Eye size={14}/>
                                                            </button>
                                                        ))}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    });
                                })()}
                            </tbody>
                        </table>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. REKENING & FINANSIAL */}
              {activeTab === 'finance' && (
                <div className="max-w-2xl animate-in slide-in-from-right-4 duration-300">
                   <div className={`p-8 rounded-3xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                      <h3 className="text-2xl font-bold mb-2">Info Pencairan Dana</h3>
                      <p className="text-sm text-gray-500 mb-8 leading-relaxed">Admin Trengdi akan mentransfer hasil jualan Anda ke rekening di bawah ini setiap Anda melakukan penarikan saldo.</p>
                      
                      <form onSubmit={handleSavePaymentSettings} className="space-y-5">
                         <div className="space-y-2">
                            <label className={`text-xs font-bold uppercase tracking-wider ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Upload QRIS Toko (Opsional)</label>
                            <div className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer relative h-48 transition-all ${isDarkMode ? 'border-slate-600 bg-slate-900/50 hover:bg-slate-700' : 'border-gray-200 bg-gray-50 hover:bg-white hover:border-sky-400'}`}>
                              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleQrisChange} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                              {qrisPreview ? (
                                <img src={qrisPreview} alt="QRIS Preview" className="h-full object-contain drop-shadow-md" />
                              ) : (
                                <div className="text-gray-400 flex flex-col items-center">
                                  <QrCode size={48} className="mb-3 opacity-20" />
                                  <span className="text-xs font-bold">Ketuk untuk upload file QRIS</span>
                                </div>
                              )}
                            </div>
                         </div>
                         <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1"><label className="text-xs font-bold opacity-50 uppercase">Nama Bank/E-Wallet</label><input type="text" placeholder="BCA/Dana/Gopay" value={paymentForm.bankName} onChange={e => setPaymentForm({...paymentForm, bankName: e.target.value})} className={`w-full p-3 rounded-xl border outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-white border-gray-200 focus:border-sky-500'}`} required /></div>
                            <div className="space-y-1"><label className="text-xs font-bold opacity-50 uppercase">Atas Nama</label><input type="text" placeholder="Sesuai Buku Tabungan" value={paymentForm.accountHolder} onChange={e => setPaymentForm({...paymentForm, accountHolder: e.target.value})} className={`w-full p-3 rounded-xl border outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-white border-gray-200 focus:border-sky-500'}`} required /></div>
                         </div>
                         <div className="space-y-1"><label className="text-xs font-bold opacity-50 uppercase">Nomor Rekening/HP</label><input type="number" placeholder="123456789" value={paymentForm.bankAccount} onChange={e => setPaymentForm({...paymentForm, bankAccount: e.target.value})} className={`w-full p-3 rounded-xl border outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-white border-gray-200 focus:border-sky-500'}`} required /></div>
                         <button disabled={isUploading} type="submit" className={`w-full py-4 bg-sky-600 text-white font-bold rounded-2xl shadow-xl shadow-sky-200 transition-all hover:bg-sky-700 active:scale-[0.98] ${isDarkMode ? 'shadow-none' : ''}`}>
                            {isUploading ? <Loader2 size={24} className="animate-spin mx-auto" /> : 'Simpan Info Pembayaran'}
                         </button>
                      </form>
                   </div>
                </div>
              )}

              {/* 6. RIWAYAT PENARIKAN */}
              {activeTab === 'withdrawals' && (
                 <div className="animate-in slide-in-from-right-4 duration-300">
                    <div className={`rounded-3xl border shadow-sm overflow-hidden ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                        <div className="p-6 border-b flex justify-between items-center">
                           <h3 className="font-bold text-lg">Log Penarikan Dana</h3>
                           <div className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-[10px] font-black uppercase tracking-wider">
                              Total Cair: Rp {withdrawals.reduce((acc, curr) => acc + parseInt(curr.amount || 0), 0).toLocaleString('id-ID')}
                           </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left relative">
                                <thead className={`font-bold sticky top-0 z-10 shadow-sm ${isDarkMode ? 'bg-slate-700 text-gray-200' : 'bg-gray-50 text-gray-600'}`}>
                                    <tr>
                                        <th className="px-6 py-4">Tanggal</th>
                                        <th className="px-6 py-4">Nominal</th>
                                        <th className="px-6 py-4">Metode</th>
                                        <th className="px-6 py-4">Status</th>
                                        <th className="px-6 py-4 text-right">Bukti Transfer</th>
                                    </tr>
                                </thead>
                                <tbody className={`divide-y ${isDarkMode ? 'divide-slate-700 text-gray-300' : 'divide-gray-100'}`}>
                                    {combinedWithdrawals.length === 0 ? (
                                        <tr>
                                            <td colSpan="5" className="px-6 py-12 text-center text-gray-500">
                                                <div className="flex flex-col items-center justify-center opacity-40">
                                                    <Wallet size={48} className="mb-2" />
                                                    <p className="font-bold">Belum ada riwayat penarikan dana.</p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        combinedWithdrawals.map((wd) => (
                                            <tr key={wd.id} className={`hover:transition-colors ${isDarkMode ? 'hover:bg-slate-700/50' : 'hover:bg-gray-50'}`}>
                                                <td className="px-6 py-4">
                                                    <div className={`text-xs font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>
                                                        {new Date(wd.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
                                                    </div>
                                                    <div className="text-[10px] text-gray-400">
                                                        {new Date(wd.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 font-bold text-green-600 whitespace-nowrap">
                                                    Rp {parseInt(wd.amount || 0).toLocaleString('id-ID')}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="text-xs font-medium">
                                                        {wd.bankDetails?.bankName || wd.note || 'Transfer Bank'}
                                                    </div>
                                                    <div className="text-[10px] text-gray-400 truncate max-w-[120px]">
                                                        {wd.bankDetails?.bankAccount}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    {wd.status === 'pending' ? (
                                                        <span className="bg-yellow-100 text-yellow-700 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Pending</span>
                                                    ) : wd.status === 'success' ? (
                                                        <span className="bg-green-100 text-green-700 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Berhasil</span>
                                                    ) : (
                                                        <span className="bg-red-100 text-red-700 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Ditolak</span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    {wd.status === 'success' && wd.proofUrl ? (
                                                        <button 
                                                            onClick={() => setSelectedWithdrawalProof(wd)}
                                                            className="text-sky-600 hover:text-sky-700 text-xs font-bold flex items-center justify-end gap-1 w-full"
                                                        >
                                                            <ImageIcon size={14}/> Lihat Bukti
                                                        </button>
                                                    ) : (
                                                        <span className="text-[10px] text-gray-400 italic">Belum Ada</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                 </div>
              )}

              {/* 7. PESAN PELANGGAN VIEW (SPLIT PANEL) */}
              {activeTab === 'messages' && (
                <div className={`flex flex-col md:flex-row h-[calc(100dvh-160px)] rounded-3xl border overflow-hidden shadow-sm animate-in fade-in duration-300 ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-100'}`}>
                  
                  {/* PANEL KIRI: LIST PELANGGAN (35%) */}
                  <div className={`w-full md:w-[35%] border-r flex flex-col ${selectedBuyer ? 'hidden md:flex' : 'flex'} ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                    <div className={`p-5 border-b font-bold text-sm uppercase tracking-widest opacity-70 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                      Daftar Pesan Pelanggan
                    </div>
                    <div className="flex-1 overflow-y-auto">
                      {chatRooms.length === 0 ? (
                        <div className="p-10 text-center opacity-30">
                          <MessageCircle size={48} className="mx-auto mb-2" />
                          <p className="text-xs font-bold">Belum ada chat.</p>
                        </div>
                      ) : (
                        chatRooms.map(room => (
                          <div 
                            key={room.id} 
                            onClick={() => setSelectedBuyer(room)}
                            className={`p-4 flex items-center gap-3 cursor-pointer border-b transition-all ${selectedBuyer?.id === room.id ? (isDarkMode ? 'bg-slate-800' : 'bg-sky-50') : (isDarkMode ? 'hover:bg-slate-800/50 border-slate-800' : 'hover:bg-gray-50 border-gray-50')}`}
                          >
                            <div className="w-11 h-11 rounded-full bg-gray-200 overflow-hidden flex-shrink-0 border-2 border-white shadow-sm">
                               {room.userPhoto ? <img src={room.userPhoto} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center bg-sky-100 text-sky-600 font-bold">{room.userName?.charAt(0)}</div>}
                            </div>
                            <div className="flex-1 min-w-0">
                               <div className="flex justify-between items-start">
                                <h4 className={`text-sm font-bold truncate ${isDarkMode ? 'text-white' : 'text-slate-800'}`}>{room.userName || room.userEmail || 'Pengguna Trengdi'}</h4>
                                  {room.hasUnreadSeller && <div className="w-2.5 h-2.5 bg-sky-500 rounded-full shadow-lg shadow-sky-300 animate-pulse"></div>}
                               </div>
                               <p className={`text-xs truncate mt-0.5 ${room.hasUnreadSeller ? 'font-black text-sky-600' : 'text-gray-400'}`}>{room.lastMessageText || 'Klik untuk membalas'}</p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* PANEL KANAN: CONVERSATION ROOM (65%) */}
                  <div className={`flex-1 flex flex-col ${selectedBuyer ? 'flex' : 'hidden md:flex'} ${isDarkMode ? 'bg-slate-800/50' : 'bg-slate-50/50'}`}>
                    {selectedBuyer ? (
                      <>
                        {/* Room Header */}
                        <div className={`p-4 border-b flex items-center gap-3 bg-white dark:bg-slate-800 shadow-sm z-10 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                           <button onClick={() => setSelectedBuyer(null)} className="md:hidden p-2 -ml-2"><ArrowLeft size={20}/></button>
                           <div className="w-9 h-9 rounded-full bg-gray-200 overflow-hidden flex-shrink-0">
                             {selectedBuyer.userPhoto ? <img src={selectedBuyer.userPhoto} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center font-bold">{selectedBuyer.userName?.charAt(0)}</div>}
                           </div>
                           <div>
                              <h3 className="font-bold text-sm">{selectedBuyer.userName}</h3>
                              <p className="text-[10px] text-green-500 font-bold">Pelanggan</p>
                           </div>
                        </div>

                        {/* Messages Area */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-4">
                          {chatMessages.map((msg, idx) => (
                            <div key={idx} className={`flex ${msg.sender === 'seller' ? 'justify-end' : 'justify-start'}`}>
                               <div className={`max-w-[85%] p-3 rounded-2xl text-sm shadow-sm ${msg.sender === 'seller' ? 'bg-sky-600 text-white rounded-tr-none' : (isDarkMode ? 'bg-slate-800 text-white border border-slate-700' : 'bg-white text-slate-800 border border-gray-100') + ' rounded-tl-none'}`}>
                                   {/* ATTACHED PRODUCT CARD */}
                                  {msg.attachedProduct && (
                                    <div className={`mb-2 p-2 rounded-xl border flex gap-3 ${isDarkMode ? 'bg-slate-900/50 border-slate-700' : 'bg-gray-50 border-gray-200'}`}>
                                      <img src={msg.attachedProduct.image} className="w-12 h-12 rounded-lg object-cover flex-shrink-0" alt="" />
                                      <div className="flex-1 min-w-0 text-left">
                                        <p className={`text-[10px] font-bold truncate ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>{msg.attachedProduct.name}</p>
                                        <p className="text-[10px] text-sky-500 font-bold mt-1">Rp {parseInt(msg.attachedProduct.price).toLocaleString('id-ID')}</p>
                                      </div>
                                    </div>
                                  )}
                                  {/* END ATTACHED PRODUCT CARD */}

                                  {msg.text}
                                  <p className={`text-[9px] mt-1 text-right ${msg.sender === 'seller' ? 'text-sky-100' : 'text-gray-400'}`}>
                                    {msg.timestamp ? new Date(msg.timestamp.seconds ? msg.timestamp.seconds * 1000 : msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : ''}
                                  </p>
                               </div>
                            </div>
                          ))}
                          <div ref={chatMessagesEndRef} />
                        </div>

                        {/* Reply Input */}
                        <form onSubmit={handleSendReply} className={`p-4 bg-white dark:bg-slate-800 border-t flex gap-2 items-center ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                          <input 
                            type="text" 
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Ketik balasan..."
                            className={`flex-1 px-5 py-2.5 rounded-full text-sm outline-none border transition-all ${isDarkMode ? 'bg-slate-900 border-slate-700 text-white focus:border-sky-500' : 'bg-gray-100 border-gray-200 focus:border-sky-500'}`}
                          />
                          <button 
                            type="submit" 
                            disabled={!replyText.trim()}
                            className="p-2.5 bg-sky-600 text-white rounded-full hover:bg-sky-700 transition-all shadow-md active:scale-90 disabled:opacity-50 disabled:scale-100"
                          >
                            <Send size={18} />
                          </button>
                        </form>
                      </>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center p-10">
                        <div className={`w-20 h-20 rounded-full flex items-center justify-center mb-4 ${isDarkMode ? 'bg-slate-800 text-slate-600' : 'bg-gray-100 text-gray-300'}`}>
                           <MessageCircle size={40} />
                        </div>
                        <h3 className={`text-lg font-bold ${isDarkMode ? 'text-slate-400' : 'text-gray-400'}`}>Belum Ada Pesan Terpilih</h3>
                        <p className={`text-sm max-w-xs ${isDarkMode ? 'text-slate-600' : 'text-gray-400'}`}>
                          Pilih salah satu pelanggan di panel kiri untuk mulai membalas pesan mereka.
                        </p>
                      </div>
                    )}
                  </div>

                </div>
              )}

              {/* 8. EDIT PROFIL TOKO VIEW (DESKTOP) */}
              {activeTab === 'store_settings' && (
                <div className="max-w-2xl animate-in slide-in-from-right-4 duration-300">
                  <div className={`p-8 rounded-3xl border shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                    <h3 className="text-2xl font-bold mb-6 flex items-center gap-2"><Store className="text-sky-50" /> Profil Toko</h3>
                    <form onSubmit={handleUpdateStore} className="space-y-6">
                      <div className="space-y-1">
                        <label className={`block text-xs font-bold mb-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Nama Toko</label>
                        <input 
                          type="text" 
                          value={storeForm.storeName} 
                          onChange={e => setStoreForm({...storeForm, storeName: e.target.value})} 
                          className={`w-full p-3 rounded-xl border outline-none transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white focus:border-sky-500' : 'bg-white border-gray-200 focus:border-sky-500'}`} 
                          required 
                        />
                      </div>
                      <div className="space-y-1">
                        <label className={`block text-xs font-bold mb-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Alamat Toko / Lokasi Pengiriman</label>
                        <textarea 
                          value={storeForm.storeAddress} 
                          onChange={e => setStoreForm({...storeForm, storeAddress: e.target.value})} 
                          className={`w-full p-3 rounded-xl border outline-none transition-colors min-h-[100px] ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white focus:border-sky-500' : 'bg-white border-gray-200 focus:border-sky-500'}`} 
                          required 
                        />
                      </div>
                      <div className="space-y-2">
                        <label className={`block text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Pin penjemputan TrengdiGo (wajib untuk Food)</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" step="any" placeholder="Latitude" value={storeForm.storeLat} onChange={e => setStoreForm({...storeForm, storeLat: e.target.value})} className={`w-full p-3 rounded-xl border text-xs ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`} />
                          <input type="number" step="any" placeholder="Longitude" value={storeForm.storeLng} onChange={e => setStoreForm({...storeForm, storeLng: e.target.value})} className={`w-full p-3 rounded-xl border text-xs ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`} />
                        </div>
                        <button type="button" onClick={handleUseStoreGps} className="text-xs font-bold text-sky-500">Gunakan lokasi GPS resto</button>
                      </div>
                      <button disabled={isUploading} type="submit" className={`w-full py-4 bg-sky-600 text-white font-bold rounded-2xl shadow-xl shadow-sky-200 transition-all hover:bg-sky-700 active:scale-[0.98] ${isDarkMode ? 'shadow-none' : ''}`}>
                        {isUploading ? <Loader2 size={24} className="animate-spin mx-auto" /> : 'Simpan Perubahan Profil'}
                      </button>
                    </form>
                  </div>
                </div>
              )}

            </div>
          )}
        </main>
      </div>

      {/* --- MOBILE (Shopee Style Grid) --- */}
      {/* Bagian ini tetap dipertahankan untuk responsivitas HP (Hidden di md) */}
      <div className={`md:hidden flex-1 overflow-y-auto w-full md:flex-1 pb-24`}>
          {!isVerifiedSeller ? (
            <div className="p-4">
              <div className="flex items-center gap-3 mb-4">
                <button type="button" onClick={onBack} className={`p-2 rounded-full transition-colors ${isDarkMode ? 'bg-slate-800 text-gray-300 hover:bg-slate-700' : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'}`}>
                  <ArrowLeft size={20} />
                </button>
                <h1 className={`text-lg font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Dashboard Seller</h1>
              </div>
              {sellerInfo?.verificationStatus === 'pending' ? (
                <div className={`rounded-2xl border p-6 text-center ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                  <Clock size={32} className="mx-auto text-amber-500 mb-3" />
                  <h3 className="font-bold text-base mb-1">Menunggu Verifikasi Admin</h3>
                  <p className="text-sm text-gray-500">Data toko kamu sudah terkirim dan sedang ditinjau admin. Setelah disetujui, dashboard seller akan terbuka otomatis di sini.</p>
                </div>
              ) : (
                <SellerVerification user={user} onVerificationSuccess={handleVerificationSuccess} />
              )}
            </div>
          ) : (
            <>
          {/* Header Mobile dengan Tombol Kembali */}
          <div className={`sticky top-0 z-50 p-4 border-b flex items-center gap-4 transition-colors ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-gray-100'} ${mobileView === 'menu' ? 'hidden' : 'flex'}`}>
              <button onClick={handleMobileBack} className={`p-2 rounded-full transition-colors ${isDarkMode ? 'hover:bg-slate-800 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}>
                  <ArrowLeft size={24} />
              </button>
              <h1 className={`text-xl font-bold ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>{menuItems.find(item => item.id === mobileView)?.label || 'Dashboard Seller'}</h1>
          </div>

          {/* ... (Seluruh UI Mobile Anda yang lama taruh di sini agar tidak hilang saat di buka di HP) ... */}
          {/* Gue tambahin pengecekan agar mobile tetap dapet Shopee-style lo yang keren */}
          <div className="max-w-7xl mx-auto px-6 py-4 space-y-6">
            {/* Banner Join Competition (Jika Belum Join) */}
            {statusKompetisi && !sellerInfo?.isCompetitor && (
              <div className="bg-gradient-to-r from-indigo-900 to-blue-900 rounded-2xl p-4 text-white shadow-lg relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-4 animate-in fade-in duration-700">
                <div className="relative z-10">
                  <h2 className="text-lg font-bold mb-1 flex items-center gap-2"><Trophy className="text-yellow-400" size={20} /> TrengdiJuara Event Aktif</h2>
                  <p className="text-indigo-200 text-xs md:text-sm">Event ini opsional dan terpisah dari reward Poin Seller atau fitur Upload Video.</p>
                </div>
                <button onClick={handleJoinCompetition} className="relative z-10 bg-yellow-400 text-indigo-900 px-5 py-2 rounded-xl font-bold text-sm hover:bg-yellow-300 transition-all shadow-lg shadow-yellow-400/20 whitespace-nowrap active:scale-95">
                  Join Kompetisi
                </button>
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl -mr-16 -mt-16"></div>
              </div>
            )}

            {/* 0. Event Card (Competition Banner) */}
            {statusKompetisi && sellerInfo?.isCompetitor && (
            <div className="bg-gradient-to-r from-indigo-600 to-purple-600 rounded-2xl p-6 text-white shadow-lg relative overflow-hidden animate-in fade-in duration-700">
              <div className="absolute top-0 right-0 -mr-10 -mt-10 w-40 h-40 bg-white/10 rounded-full blur-3xl"></div>
              <div className="relative z-10 flex flex-col md:flex-row justify-between items-center gap-6">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <Trophy className="text-yellow-300" size={24} />
                    <h2 className="text-xl font-bold">🔥 EVENT SEDANG BERLANGSUNG! 🔥</h2>
                  </div>
                  <p className="text-indigo-100 text-sm mb-4">
                    Rumus Skor: <b>(Omzet / 10rb) + (Qty x 5)</b>. Kejar target <b>Rp 500.000</b> & 10 Transaksi!
                  </p>
                  
                  {/* Progress Bar */}
                  <div className="w-full max-w-md">
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Progress Anda</span>
                      <span>{Math.min((monthlyRevenue / 500000) * 100, 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full bg-black/20 rounded-full h-3 overflow-hidden">
                      <div 
                        className="bg-yellow-400 h-full rounded-full transition-all duration-1000" 
                        style={{ width: `${Math.min((monthlyRevenue / 500000) * 100, 100)}%` }}
                      ></div>
                    </div>
                    <div className="flex justify-between text-xs mt-1 text-indigo-200">
                      <span>Rp {monthlyRevenue.toLocaleString('id-ID')}</span>
                      <span>Target: Rp 500.000</span>
                    </div>
                    {monthlyRevenue >= 500000 && monthlySalesCount >= 10 && (
                      <div className="mt-2 bg-green-500/20 border border-green-400/50 text-green-100 px-3 py-1 rounded-lg text-xs font-bold inline-block">
                        🎉 Selamat! Anda masuk kualifikasi reward!
                      </div>
                    )}
                  </div>
                </div>

                {/* Countdown & Leaderboard Mini */}
                <div className="bg-white/10 backdrop-blur-sm p-4 rounded-xl border border-white/20 min-w-[200px]">
                  <div className="flex items-center gap-2 text-sm font-bold mb-3"><Timer size={16}/> Sisa Waktu: {daysLeft} Hari</div>
                  <div className="text-xs space-y-2">
                    <p className="font-bold text-yellow-300 border-b border-white/10 pb-1">🏆 Live Leaderboard</p>
                    {leaderboard.map((l, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{idx + 1}. {l.name}</span>
                        <span className="font-mono font-bold text-yellow-200">{Math.floor(l.points)} Poin</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            )}

            <div className={`${mobileView === 'menu' ? 'block' : 'hidden'}`}>
                {/* 1. Header Card */}
                <div className="bg-gradient-to-r from-sky-600 to-blue-600 rounded-xl p-4 text-white mb-4 shadow-lg relative overflow-hidden">
                    <div className="flex items-center gap-3 relative z-10">
                        <div className="w-12 h-12 bg-white/20 rounded-full flex items-center justify-center border border-white/30">
                            <Store size={24} className="text-white" />
                        </div>
                        <div>
                            <h2 className="font-bold text-lg leading-tight">{sellerInfo?.storeName}</h2>
                            <p className="text-xs text-sky-100 flex items-center gap-1"><Users size={10}/> {points} Pengikut</p>
                        </div>
                    </div>
                    <div className="absolute right-0 top-0 bottom-0 w-24 bg-white/5 skew-x-12 transform translate-x-8"></div>
                </div>

                {/* 1.5 Video & Live Center (NEW) */}
                <div className="flex gap-3 mb-4">
                    <button 
                        onClick={() => setIsVideoModalOpen(true)}
                        className="flex-1 py-4 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-700 text-white shadow-lg flex flex-col items-center justify-center gap-1 active:scale-95 transition-all"
                    >
                        <Video size={24} />
                        <span className="text-[10px] font-bold uppercase tracking-tight">Upload Video</span>
                    </button>
                    <button 
                        onClick={() => setIsLiveStudioOpen(true)}
                        className="flex-1 py-4 rounded-xl bg-gradient-to-br from-red-600 to-rose-700 text-white shadow-lg flex flex-col items-center justify-center gap-1 active:scale-95 transition-all"
                    >
                        <Radio size={24} />
                        <span className="text-[10px] font-bold uppercase tracking-tight">Mulai Live</span>
                    </button>
                </div>

                {/* 2. Order Status Row */}
                <div className={`rounded-xl p-4 shadow-sm border mb-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'menu' ? 'block' : 'hidden'}`}>
                    <div className="flex justify-between items-center mb-3">
                        <h3 className={`text-xs font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Status Pesanan</h3>
                        <button onClick={() => setMobileView('orders')} className="text-[10px] text-gray-500 flex items-center gap-1">Riwayat <ChevronRight size={12}/></button>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-center">
                        <div onClick={() => setMobileView('orders')} className="flex flex-col items-center gap-1 cursor-pointer">
                            <div className="relative p-2 bg-blue-50 dark:bg-blue-900/20 rounded-full text-blue-600 dark:text-blue-400">
                                <Package size={18} />
                                {incomingOrdersCount > 0 && <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full">{incomingOrdersCount}</span>}
                            </div>
                            <span className="text-[10px] font-medium text-gray-600 dark:text-gray-400">Perlu Dikirim</span>
                        </div>
                        <div className="flex flex-col items-center gap-1">
                            <div className="p-2 bg-red-50 dark:bg-red-900/20 rounded-full text-red-600 dark:text-red-400"><XCircle size={18} /></div>
                            <span className="text-[10px] font-medium text-gray-600 dark:text-gray-400">Dibatalkan</span>
                        </div>
                        <div className="flex flex-col items-center gap-1">
                            <div className="p-2 bg-orange-50 dark:bg-orange-900/20 rounded-full text-orange-600 dark:text-orange-400"><RotateCcw size={18} /></div>
                            <span className="text-[10px] font-medium text-gray-600 dark:text-gray-400">Pengembalian</span>
                        </div>
                        <div className="flex flex-col items-center gap-1">
                            <div className="p-2 bg-green-50 dark:bg-green-900/20 rounded-full text-green-600 dark:text-green-400"><CheckCircle size={18} /></div>
                            <span className="text-[10px] font-medium text-gray-600 dark:text-gray-400">Selesai</span>
                        </div>
                    </div>
                </div>

                {/* 3. Main Menu Grid */}
                <div className={`rounded-xl p-4 shadow-sm border ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'menu' ? 'block' : 'hidden'}`}>
                    <h3 className={`text-xs font-bold mb-4 ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Menu Toko</h3>
                    <div className="grid grid-cols-4 gap-y-6 gap-x-2">
                        <button onClick={() => {
                            if (editingProductId) handleCancelEdit();
                            setMobileView('add_product');
                        }} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><PlusSquare size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Tambah Produk</span></button>
                        <button onClick={() => setMobileView('product_list')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><Package size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Produk Saya</span></button>
                        <button onClick={() => setMobileView('reviews')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300"><MessageCircle size={20}/></div><span className="text-[10px] font-medium text-center">Ulasan Produk</span></button>
                        <button onClick={() => setMobileView('finance')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><Wallet size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Keuangan</span></button>
                        <button onClick={() => setMobileView('stats')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><BarChart2 size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Statistik</span></button>
                        <button onClick={() => setMobileView('store_settings')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><Store size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Profil Toko</span></button>
                        <button onClick={() => setIsScannerOpen(true)} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 group-active:scale-95 transition-transform"><QrCode size={20}/></div><span className="text-[10px] font-bold text-center leading-tight text-emerald-600">Scan Bantuan</span></button>
                        <button onClick={onViewInbox} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-slate-700 text-white group-active:scale-95 transition-transform shadow-md"><MessageCircle size={20}/></div><span className="text-[10px] font-bold text-center leading-tight">Pesan</span></button>
                        <button onClick={() => setMobileView('sharing_recap')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><RotateCcw size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Rekap Bantuan</span></button>
                        <button onClick={() => setMobileView('stats')} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><Award size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Poin Seller</span></button>
                        <button onClick={() => setMobileView("promotions")} className="flex flex-col items-center gap-2"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300"><Megaphone size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Promosi</span></button>
                        <button onClick={() => setIsPaymentModalOpen(true)} className="flex flex-col items-center gap-2 group"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-700 dark:text-gray-300 group-active:scale-95 transition-transform"><Settings size={20}/></div><span className="text-[10px] font-medium text-center leading-tight">Pengaturan</span></button>
                        <button className="flex flex-col items-center gap-2 cursor-default opacity-80"><div className="p-3 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-400 dark:text-gray-500"><HelpCircle size={20}/></div><span className="text-[10px] font-medium text-center leading-tight text-gray-400">Bantuan</span></button>
                    </div>
                </div>
          </div>
          {mobileView === 'reviews' && <SellerProductReviews sellerId={user?.uid} products={products} focusProductId={reviewAction?.productId} focusReviewId={reviewAction?.reviewId} />}
          {mobileView === "promotions" && <FlashSaleSeller products={products} user={user} />}
          {/* Konten Mobile Dinamis (Bukan Menu Utama) */}
            {/* --- MOBILE STORE EDIT VIEW --- */}
            <div className={`p-4 md:p-6 rounded-2xl shadow-sm border transition-colors animate-in fade-in duration-300 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'store_settings' ? 'block' : 'hidden'}`}>
                <h3 className="text-lg font-bold mb-6 flex items-center gap-2"><Store className="text-sky-500" /> Profil Toko</h3>
                <form onSubmit={handleUpdateStore} className="space-y-6">
                    <div className="space-y-1">
                        <label className={`block text-xs font-bold mb-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Nama Toko</label>
                        <input 
                            type="text" 
                            value={storeForm.storeName} 
                            onChange={e => setStoreForm({...storeForm, storeName: e.target.value})} 
                            className={`w-full p-3 rounded-xl border outline-none transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white focus:border-sky-500' : 'bg-gray-50 border-gray-200 focus:border-sky-500'}`} 
                            required 
                        />
                    </div>
                    <div className="space-y-1">
                        <label className={`block text-xs font-bold mb-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Alamat Toko</label>
                        <textarea 
                            value={storeForm.storeAddress} 
                            onChange={e => setStoreForm({...storeForm, storeAddress: e.target.value})} 
                            className={`w-full p-3 rounded-xl border outline-none transition-all min-h-[100px] ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white focus:border-sky-500' : 'bg-gray-50 border-gray-200 focus:border-sky-500'}`} 
                            required 
                        />
                    </div>
                    <div className="space-y-2">
                      <label className={`block text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Pin penjemputan TrengdiGo (wajib untuk Food)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="number" step="any" placeholder="Latitude" value={storeForm.storeLat} onChange={e => setStoreForm({...storeForm, storeLat: e.target.value})} className={`w-full p-3 rounded-xl border text-xs ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} />
                        <input type="number" step="any" placeholder="Longitude" value={storeForm.storeLng} onChange={e => setStoreForm({...storeForm, storeLng: e.target.value})} className={`w-full p-3 rounded-xl border text-xs ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-gray-50 border-gray-200'}`} />
                      </div>
                      <button type="button" onClick={handleUseStoreGps} className="text-xs font-bold text-sky-500">Gunakan lokasi GPS resto</button>
                    </div>
                    <button disabled={isUploading} type="submit" className={`w-full py-4 bg-sky-600 text-white font-bold rounded-2xl shadow-lg transition-all active:scale-[0.98] ${isUploading ? 'opacity-50' : ''}`}>
                        {isUploading ? <Loader2 size={24} className="animate-spin mx-auto" /> : 'Update Profil Toko'}
                    </button>
                </form>
            </div>

            {/* --- SHARING RECAP VIEW (MOBILE) --- */}
            <div className={`space-y-4 ${mobileView === 'sharing_recap' ? 'block' : 'hidden'}`}>
              <div className="bg-emerald-600 rounded-2xl p-5 text-white shadow-lg"> <p className="text-xs opacity-80 uppercase font-bold">Total Klaim Hari Ini</p>
                <h3 className="text-3xl font-black mt-1">Rp {sharingHistory.reduce((acc, curr) => acc + (curr.price || 0), 0).toLocaleString()}</h3>
                <p className="text-[10px] mt-2 bg-white/20 inline-block px-2 py-1 rounded-lg">Total {sharingHistory.length} Voucher</p>
              </div>

              <div className={`rounded-2xl border p-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                <h4 className="font-bold text-sm mb-4">Daftar Voucher Hari Ini</h4>
                <div className="space-y-3">
                  {sharingHistory.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                      <HeartHandshake size={40} className="mx-auto mb-2 opacity-20" />
                      <p className="text-xs">Belum ada bantuan yang di-scan hari ini.</p>
                    </div>
                  ) : (
                    sharingHistory.map((item) => (
                      <div key={item.id} className="flex justify-between items-center border-b border-dashed pb-2 last:border-0">
                        <div>
                          <p className="text-xs font-bold">Paket {item.packageType}</p>
                          <p className="text-[10px] text-gray-500">{item.userName}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-bold text-emerald-600">+Rp {item.price.toLocaleString()}</p>
                          <p className="text-[10px] text-gray-400">
                            {item.usedAt?.toDate ? item.usedAt.toDate().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : 'Baru saja'}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <p className="text-[10px] text-gray-400 text-center px-4 italic">Dana bantuan akan dicairkan otomatis oleh Admin bersamaan dengan dana penjualan reguler.</p>
            </div>

            {/* 1. Mobile Finance View */}
            <div className={`flex flex-col gap-4 animate-in fade-in duration-300 ${mobileView === 'finance' ? 'block' : 'hidden'}`}>
              {/* Card 1: Total Pendapatan */}
              <div className={`p-4 md:p-5 rounded-2xl shadow-sm border flex flex-col justify-between transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
                <div>
                  <p className="text-gray-500 text-[10px] md:text-xs font-bold uppercase tracking-wider">Saldo Virtual (Rekber)</p>
                  <div className="flex flex-col mt-4 space-y-4">
                    <div className="flex justify-between items-center border-b border-dashed border-gray-100 dark:border-slate-700 pb-2">
                        <span className="text-xs font-bold text-gray-400">Tertahan</span>
                        <span className="min-w-0 font-price text-sm md:text-lg font-bold text-orange-500 tracking-wide [overflow-wrap:anywhere]">{formatRupiah(saldoTertahan)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                        <span className="text-xs font-bold text-gray-400">Siap Cair</span>
                        <span className="min-w-0 font-price text-lg md:text-2xl font-bold text-green-600 tracking-wide [overflow-wrap:anywhere]">{formatRupiah(saldoSiapCair)}</span>
                    </div>
                    {/* Pending Withdrawal Indicator */}
                    {pendingWithdrawals.length > 0 && (
                        <div className="flex justify-between items-center mt-2 pt-2 border-t border-dashed border-gray-200 dark:border-slate-700">
                            <span className="text-[10px] font-bold text-yellow-600 dark:text-yellow-500 flex items-center gap-1"><Timer size={12}/> Proses Cair</span>
                            <span className="font-price text-sm font-bold text-yellow-600 dark:text-yellow-500 tracking-wide whitespace-nowrap">Rp {pendingWithdrawals.reduce((acc, curr) => acc + parseInt(curr.amount || 0), 0).toLocaleString('id-ID')}</span>
                        </div>
                    )}
                  </div>
                </div>
                <button 
                    onClick={handleRequestWithdrawal}
                    className="mt-3 w-full py-2 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700 transition-colors shadow-sm flex items-center justify-center gap-1"
                >
                    <DollarSign size={14} /> Tarik Saldo
                </button>
              </div>

              {/* Card 2: Pesanan Masuk */}
              <div className={`p-4 md:p-5 rounded-2xl shadow-sm border flex items-center justify-between transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'stats' ? 'block' : 'hidden md:flex animate-in fade-in duration-300'}`}>
                <div>
                  <p className="text-gray-500 text-[10px] md:text-xs font-bold uppercase tracking-wider">Pesanan Masuk</p>
                  <h3 className={`text-xl md:text-3xl font-extrabold mt-1 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{incomingOrdersCount} <span className="text-xs md:text-sm font-medium text-gray-400">Perlu Dikirim</span></h3>
                </div>
                <div className="p-3 bg-orange-50 text-orange-600 rounded-xl"><Package size={24} /></div>
              </div>

              {/* Card 3: Pengunjung Toko (Slot Kosong Diisi) */}
              <div className={`p-4 md:p-5 rounded-2xl shadow-sm border flex items-center justify-between transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'stats' ? 'block' : 'hidden md:flex animate-in fade-in duration-300'}`}>
                <div>
                  <p className="text-gray-500 text-[10px] md:text-xs font-bold uppercase tracking-wider">Pengunjung Toko</p>
                  <h3 className={`text-xl md:text-3xl font-extrabold mt-1 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>0 <span className="text-xs md:text-sm font-medium text-gray-400">Orang</span></h3>
                </div>
                <div className="p-3 bg-blue-50 text-blue-600 rounded-xl"><Users size={24} /></div>
              </div>

              {/* Card 4: Poin Seller */}
              <div className={`p-4 md:p-5 rounded-2xl shadow-md border-2 flex flex-col justify-between relative overflow-hidden transition-colors ${isDarkMode ? 'bg-slate-800 border-sky-900' : 'bg-white border-sky-100'} ${mobileView === 'stats' ? 'block' : 'hidden md:flex animate-in fade-in duration-300'}`}>
                <div className="flex justify-between items-start w-full mb-3">
                  <div>
                    <p className="text-gray-500 text-[10px] md:text-xs font-bold uppercase tracking-wider">Poin Seller</p>
                    <h3 className="font-price text-xl md:text-3xl font-extrabold text-sky-600 mt-1">{points} <span className="text-xs md:text-sm font-medium text-gray-400">Poin</span></h3>
                  </div>
                  <div className="p-3 bg-sky-50 text-sky-600 rounded-xl"><Award size={24} /></div>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-gray-100 rounded-full h-2 mb-2 overflow-hidden">
                  <div 
                    className="bg-yellow-400 h-full rounded-full transition-all duration-1000 ease-out shadow-sm"
                    style={{ width: `${Math.min(points, 100)}%` }}
                  ></div>
                </div>

                {/* Reward Text */}
                <div className="space-y-1">
                  <p className={`text-[10px] font-bold flex items-center gap-1 ${points >= 50 ? 'text-sky-600' : 'text-gray-400'}`}>
                    {points >= 50 ? <CheckCircle size={10} /> : <Lock size={10} />} 50 Poin: Buka Fitur Video
                  </p>
                  <p className={`text-[10px] font-bold flex items-center gap-1 ${points >= 100 ? 'text-sky-600' : 'text-gray-400'}`}>
                    {points >= 100 ? <CheckCircle size={10} /> : <Lock size={10} />} 100 Poin: Badge Toko Terpercaya
                  </p>
                </div>

                <div className={`mt-3 rounded-xl border p-3 text-[11px] leading-relaxed ${isDarkMode ? 'border-slate-700 bg-slate-900/60 text-gray-300' : 'border-sky-100 bg-sky-50 text-slate-600'}`}>
                  <p className={`mb-1 flex items-center gap-1.5 font-bold ${isDarkMode ? 'text-sky-300' : 'text-sky-700'}`}>
                    <Info size={13} /> Cara kerja Poin Seller
                  </p>
                  <p>Setiap pesanan tokomu yang selesai diproses memberi <b>+10 Poin Seller</b> (satu kali per pesanan, bukan per barang).</p>
                  <p className="mt-1">Capai 50 poin lalu tekan <b>Tukarkan Fitur Video</b>. Poin tidak berkurang. 100 poin membuka pilihan tukar Badge Terpercaya.</p>
                  <p className={`mt-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Poin Seller ini berbeda dari poin Event Trengdi Juara.</p>
                </div>

                {/* Tombol Redeem */}
                <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                  {!sellerInfo?.canUploadVideo ? (
                    <button 
                      onClick={handleRedeemVideo}
                      disabled={points < 50}
                      className={`w-full py-2 rounded-lg text-sm font-bold transition-all ${points >= 50 ? 'bg-sky-600 text-white hover:bg-sky-700 shadow-md shadow-sky-200' : 'bg-gray-100 text-gray-400 cursor-not-allowed'}`}
                    >
                      {points >= 50 ? 'Tukarkan Fitur Video' : 'Butuh 50 Poin'}
                    </button>
                  ) : (
                    <div className="w-full py-2 rounded-lg bg-green-50 text-green-600 text-sm font-bold text-center flex items-center justify-center gap-2">
                      <CheckCircle size={16} /> Fitur Video Aktif
                    </div>
                  )}

                  {/* Redeem Badge */}
                  {!sellerInfo?.isTrustedSeller ? (
                     <button 
                      onClick={handleRedeemBadge}
                      disabled={points < 100}
                      className={`w-full py-2 rounded-lg text-sm font-bold transition-all ${points >= 100 ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-200' : 'bg-gray-100 text-gray-400 cursor-not-allowed'}`}
                    >
                      {points >= 100 ? 'Tukarkan Badge Terpercaya' : 'Butuh 100 Poin (Badge)'}
                    </button>
                  ) : (
                    <div className="w-full py-2 rounded-lg bg-blue-50 text-blue-600 text-sm font-bold text-center flex items-center justify-center gap-2">
                      <CheckCircle size={16} /> Badge Terpercaya Aktif
                    </div>
                  )}
                </div>
              </div>

              {/* Card 5: Informasi Pembayaran Toko (New) */}
              <div className={`p-4 md:p-5 rounded-2xl shadow-sm border flex flex-col justify-between transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'finance' ? 'block' : 'hidden md:flex animate-in fade-in duration-300'}`}>
                <div>
                  <div className="flex justify-between items-start">
                    <p className="text-gray-500 text-[10px] md:text-xs font-bold uppercase tracking-wider">Rekening Pencairan</p>
                    <div className="p-2 bg-green-50 text-green-600 rounded-lg"><CreditCard size={20} /></div>
                  </div>
                  <h3 className={`font-bold mt-2 text-base md:text-lg ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>
                    {sellerInfo?.paymentDetails?.bankName ? `${sellerInfo.paymentDetails.bankName} & QRIS` : 'Belum Diatur'}
                  </h3>
                  <p className="text-xs text-gray-400 mt-1">Rekening tujuan transfer dana dari Admin.</p>
                </div>
                <button onClick={() => setIsPaymentModalOpen(true)} className={`mt-4 w-full py-3 text-sm font-bold rounded-xl transition-colors border shadow-sm ${isDarkMode ? 'bg-slate-700 text-white border-slate-600 hover:bg-slate-600' : 'bg-white text-sky-600 border-sky-200 hover:bg-sky-50'}`}>
                  Atur Info Pencairan
                </button>
              </div>
            </div>
          </div>

            {/* 2. Mobile Stats View */}
            <div className={`p-4 md:p-6 rounded-2xl shadow-sm border transition-colors animate-in fade-in duration-300 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'stats' ? 'block' : 'hidden'}`}>
              {/* Mobile Header for Stats (Visible only on Mobile) */}
              {mobileView === 'stats' && (
                <div className="flex flex-col items-center mb-6 md:hidden">
                    {/* Header Dinamis & Total Omzet */}
                    <div className="flex items-center justify-between w-full mb-4">
                        <button onClick={handleMobileBack} className={`p-2 rounded-full ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-gray-100 text-gray-600'}`}>
                            <ArrowLeft size={20} />
                        </button>
                        <div className="text-center">
                            <h2 className={`font-bold text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>{getMobileDateDisplay()}</h2>
                            <p className={`text-lg font-extrabold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Rp {totalRevenueForPeriod.toLocaleString('id-ID')}</p>
                        </div>
                        <div className="w-9"></div> {/* Spacer */}
                    </div>

                    {/* Stockbit Style Filter (Sleek) */}
                    <div className={`flex p-1 rounded-xl ${isDarkMode ? 'bg-slate-800' : 'bg-gray-100'}`}>
                        {['1D', '1W', '1M', 'ALL'].map(f => (
                            <button 
                                key={f} 
                                onClick={() => handleMobileFilter(f)}
                                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${chartFilter === f ? (isDarkMode ? 'bg-slate-700 text-white shadow-sm' : 'bg-white text-gray-800 shadow-sm') : (isDarkMode ? 'text-gray-500 hover:text-gray-300' : 'text-gray-400 hover:text-gray-600')}`}
                            >
                                {f}
                            </button>
                        ))}
                    </div>
                </div>
              )}

              <div className={`h-64 w-full`}>
                <Line options={chartOptions} data={chartData} />
              </div>
            </div>

          {/* MOBILE CONTENT FOR OTHER VIEWS */}
          <div className="md:hidden space-y-4">
            {/* (Halaman tambah produk mobile, dll diposisikan di sini sesuai mobileView) */}

            {/* 3. Split Screen: Input Produk & List Produk */}
            <div className={`grid grid-cols-1 lg:grid-cols-2 gap-6`}>
              
              {/* Kolom Kiri: Tambah Produk */}
              <div className={`p-4 md:p-6 rounded-2xl shadow-sm border h-fit transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'add_product' ? 'block' : 'hidden md:block'}`}>
                <div className="flex justify-between items-center mb-4">
                    <h3 className={`font-bold flex items-center gap-2 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>
                        {editingProductId ? <Edit size={18} className="text-orange-500" /> : <Plus size={18} />} 
                        {editingProductId ? `Edit: ${productForm.name}` : 'Tambah Produk Baru'}
                    </h3>
                    {editingProductId && <button onClick={handleCancelEdit} className="text-xs text-red-500 font-bold hover:underline">Batal Edit</button>}
                </div>
                <form onSubmit={handleSaveProduct} className="space-y-4">
                  
                  {/* Split Media Input */}
                  <div className="grid grid-cols-2 gap-4">
                    {/* Input Foto */}
                    {selectedImages.length < 3 ? (
                      <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-400 hover:border-sky-500 transition-all cursor-pointer relative h-32 ${isDarkMode ? 'border-slate-600 bg-slate-700/50 hover:bg-slate-700' : 'border-gray-300 bg-gray-50 hover:bg-sky-50'}`}>
                        <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => handleMediaChange(e, 'image')} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                        <ImageIcon size={24} className="mb-2 text-sky-600" />
                        <span className="text-xs font-bold">Tambah Foto ({selectedImages.length}/3)</span>
                      </div>
                    ) : (
                      <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-300 h-32 ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-gray-50'}`}>
                        <CheckCircle size={24} className="mb-2 text-green-500" />
                        <span className="text-xs font-bold text-green-500">Maksimal (3/3)</span>
                      </div>
                    )}

                    {/* Input Video (Locked/Unlocked) */}
                    {sellerInfo?.canUploadVideo ? (
                      <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-400 hover:border-purple-500 transition-all cursor-pointer relative h-32 ${isDarkMode ? 'border-slate-600 bg-slate-700/50 hover:bg-slate-700' : 'border-gray-300 bg-gray-50 hover:bg-purple-50'}`}>
                        <input type="file" accept="video/*" onChange={(e) => handleMediaChange(e, 'video')} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                        {mediaType === 'video' && mediaPreview ? (
                          <video src={mediaPreview} className="w-full h-full object-cover rounded-lg" controls />
                        ) : (
                          <>
                            <Video size={24} className="mb-2 text-purple-600" />
                            <span className="text-xs font-bold">Upload Video</span>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-gray-300 h-32 cursor-not-allowed ${isDarkMode ? 'border-slate-700 bg-slate-800' : 'border-gray-200 bg-gray-50'}`}>
                        <Lock size={24} className="mb-2" />
                        <span className="text-xs font-bold">Video Terkunci</span>
                        <span className="mt-1 text-center text-[10px]">Perlu 50 Poin Seller. Tukarkan di kartu Poin Seller.</span>
                      </div>
                    )}
                  </div>

                  {/* Mobile Thumbnail Row */}
                  {mediaType === 'image' && selectedImages.length > 0 && (
                    <div className="flex gap-2 mt-2 overflow-x-auto pb-1 scrollbar-hide">
                      {selectedImages.map((img, index) => (
                        <div key={index} className="relative w-16 h-16 rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700 shrink-0 shadow-sm">
                          <img src={img.url} alt={`preview-${index}`} className="w-full h-full object-cover" />
                          <button 
                            type="button"
                            onClick={() => handleRemoveImage(index)}
                            className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 active:opacity-100 transition-opacity text-white text-[10px] font-bold"
                          >
                            HAPUS
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Dropdown Kategori */}
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Tag size={18} className="text-gray-400" />
                    </div>
                    <select 
                      value={productForm.category} 
                      onChange={e => setProductForm({...productForm, category: e.target.value, subCategory: '', skinProblem: ''})}
                      className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                    >
                        <option value="Niaga Food">Trengdi Food</option>
                      <option value="Skin Care">Skin Care</option>
                      <option value="Fashion">Fashion</option>
                      <option value="Isi Pulsa">Isi Pulsa</option>
                      <option value="Game">Top Up Game</option>
                      <option value="Jasa">Jasa</option>
                    </select>
                  </div>

                  {/* Dropdown Sub-Kategori (Khusus Makan) */}
                  {productForm.category === 'Niaga Food' && (
                    <div className="relative animate-pulse">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Tag size={18} className="text-gray-400" />
                      </div>
                      <select 
                        value={productForm.subCategory} 
                        onChange={e => setProductForm({...productForm, subCategory: e.target.value})}
                        className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                      >
                        <option value="">Pilih Sub-Kategori Makanan</option>
                        <option value="Ayam">Ayam</option>
                        <option value="Minuman">Minuman</option>
                        <option value="Snack">Snack</option>
                        <option value="Mie">Mie</option>
                      </select>
                    </div>
                  )}

                  {/* Dropdown Sub-Kategori & Masalah Kulit (Khusus Skin Care) */}
                  {productForm.category === 'Skin Care' && (
                    <div className="space-y-4">
                      <div className="relative animate-pulse">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <Tag size={18} className="text-gray-400" />
                        </div>
                        <select 
                          value={productForm.subCategory} 
                          onChange={e => setProductForm({...productForm, subCategory: e.target.value})}
                          className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                        >
                          <option value="">Pilih Jenis Produk</option>
                          <option value="Face Wash / Sabun">Face Wash / Sabun</option>
                          <option value="Serum / Essence">Serum / Essence</option>
                          <option value="Moisturizer / Cream">Moisturizer / Cream</option>
                          <option value="Sunscreen">Sunscreen</option>
                          <option value="Kosmetik / Makeup">Kosmetik / Makeup</option>
                        </select>
                      </div>

                      <div className="relative animate-pulse">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <Sparkles size={18} className="text-gray-400" />
                        </div>
                        <select 
                          value={productForm.skinProblem} 
                          onChange={e => setProductForm({...productForm, skinProblem: e.target.value})}
                          className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                        >
                          <option value="">Pilih Masalah Kulit</option>
                          <option value="Berjerawat">Berjerawat</option>
                          <option value="Kusam">Kusam</option>
                          <option value="Kering">Kering</option>
                          <option value="Berminyak">Berminyak</option>
                          <option value="Sensitif / Lainnya">Sensitif / Lainnya</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Dropdown Sub-Kategori (Khusus Fashion) */}
                  {productForm.category === 'Fashion' && (
                    <div className="relative animate-pulse">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Tag size={18} className="text-gray-400" />
                      </div>
                      <select 
                        value={productForm.subCategory} 
                        onChange={e => setProductForm({...productForm, subCategory: e.target.value})}
                        className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                      >
                        <option value="">Pilih Sub-Kategori Fashion</option>
                        <option value="Pria">Pria</option>
                        <option value="Wanita">Wanita</option>
                        <option value="Hijab">Hijab</option>
                        <option value="Sepatu">Sepatu</option>
                        <option value="Aksesoris">Aksesoris</option>
                      </select>
                    </div>
                  )}

                  {/* Dropdown Sub-Kategori (Khusus Game) */}
                  {productForm.category === 'Game' && (
                    <div className="relative animate-pulse">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Gamepad2 size={18} className="text-gray-400" />
                      </div>
                      <select 
                        value={productForm.subCategory} 
                        onChange={e => setProductForm({...productForm, subCategory: e.target.value})}
                        className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                      >
                        <option value="">Pilih Game</option>
                        <option value="Mobile Legends">Mobile Legends</option>
                        <option value="Free Fire">Free Fire</option>
                        <option value="Valorant">Valorant</option>
                        <option value="PUBG Mobile">PUBG Mobile</option>
                        <option value="Genshin Impact">Genshin Impact</option>
                        <option value="Arena of Valor">Arena of Valor</option>
                      </select>
                    </div>
                  )}

                  {/* Tipe Input (Khusus Game) */}
                  {productForm.category === 'Game' && (
                    <div className="relative animate-pulse">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Tag size={18} className="text-gray-400" />
                      </div>
                      <select 
                        value={productForm.fieldInputType} 
                        onChange={e => setProductForm({...productForm, fieldInputType: e.target.value})}
                        className={`w-full pl-10 pr-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                      >
                        <option value="ID Only">ID Only</option>
                        <option value="ID + Zone">ID + Zone</option>
                        <option value="Riot ID">Riot ID</option>
                        <option value="UID + Server">UID + Server</option>
                      </select>
                    </div>
                  )}



                  {/* Input Estimasi (Khusus Jasa) */}
                  {productForm.category === 'Jasa' && (
                    <div className="space-y-4 animate-pulse">
                        <div className="space-y-1">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Estimasi Pengerjaan</label>
                            <input type="text" placeholder="Contoh: 3 Hari" value={productForm.estimation} onChange={e => setProductForm({...productForm, estimation: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} />
                        </div>
                        <div className="space-y-1">
                            <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>Metode Pengiriman Jasa</label>
                            <select 
                                value={productForm.serviceType} 
                                onChange={e => setProductForm({...productForm, serviceType: e.target.value})}
                                className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none appearance-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'bg-white border-gray-200'}`}
                            >
                                <option value="">Pilih Metode</option>
                                <option value="Online/WhatsApp">Online / WhatsApp</option>
                                <option value="COD/Ketemu">COD / Ketemu Langsung</option>
                            </select>
                        </div>
                    </div>
                  )}

                  <input required type="text" placeholder="Nama Produk" value={productForm.name} onChange={e => setProductForm({...productForm, name: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} />
                  <div className="grid grid-cols-2 gap-4">
                    <input type="text" aria-label="Brand produk" placeholder="Brand (opsional)" value={productForm.brand} onChange={e => setProductForm({...productForm, brand: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} />
                    <select value={productForm.condition} onChange={e => setProductForm({...productForm, condition: e.target.value})} aria-label="Kondisi produk" className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`}><option value="Baru">Kondisi: Baru</option><option value="Bekas">Kondisi: Bekas</option></select>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <input required type="number" placeholder="Harga (Rp)" value={productForm.price} onChange={e => setProductForm({...productForm, price: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} />
                    <input required type="number" placeholder={productForm.category === 'Jasa' ? "Kuota Antrean" : "Stok"} value={productForm.stock} onChange={e => setProductForm({...productForm, stock: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} />
                  </div>
                  <div className={`rounded-xl border p-3 ${isDarkMode ? 'border-orange-900/50 bg-orange-900/10' : 'border-orange-100 bg-orange-50/60'}`}>
                    <label className="mb-1 block text-xs font-bold text-[#EE4D2D]">Penawaran Diskon (opsional)</label>
                    <input type="number" min="0" placeholder="Harga sebelum diskon (Rp)" value={productForm.originalPrice} onChange={e => setProductForm({...productForm, originalPrice: e.target.value})} className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[#EE4D2D] ${isDarkMode ? 'border-slate-600 bg-slate-700 text-white' : 'border-gray-200 bg-white'}`} />
                    <p className={`mt-1 text-[10px] ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Isi harga normal yang lebih tinggi dari harga jual agar produk masuk filter Diskon.</p>
                  </div>
                  <textarea required placeholder="Deskripsi Singkat" value={productForm.description} onChange={e => setProductForm({...productForm, description: e.target.value})} className={`w-full px-4 py-3 rounded-xl border text-sm focus:border-sky-500 outline-none resize-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} rows="3"></textarea>
                  
                  {/* Voucher Penjual */}
                  <div className={`p-4 rounded-xl border space-y-3 ${isDarkMode ? 'bg-orange-900/20 border-orange-800' : 'bg-orange-50 border-orange-100'}`}>
                    <p className="text-xs font-bold text-orange-800 flex items-center gap-1"><Tag size={14}/> Buat Voucher Diskon (Opsional)</p>
                    <div className="grid grid-cols-2 gap-4">
                      <input type="text" placeholder="Kode (Misal: DISKON5RB)" value={productForm.voucherCode} onChange={e => setProductForm({...productForm, voucherCode: e.target.value.toUpperCase()})} className={`w-full px-4 py-2 rounded-lg border text-sm uppercase focus:border-orange-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-orange-200'}`} />
                      <input type="number" placeholder="Nominal Potongan (Rp)" value={productForm.voucherAmount} onChange={e => setProductForm({...productForm, voucherAmount: e.target.value})} className={`w-full px-4 py-2 rounded-lg border text-sm focus:border-orange-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-orange-200'}`} />
                    </div>
                  </div>
                  
                  {/* Toggle Status Produk (Arsip) */}
                  <div className={`flex items-center justify-between p-3 rounded-xl border ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50 border-gray-200'}`}>
                    <div>
                        <p className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Status Produk</p>
                        <p className="text-[10px] text-gray-500">{productForm.isActive ? 'Produk Tampil di Toko' : 'Produk Disembunyikan (Arsip)'}</p>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setProductForm({...productForm, isActive: !productForm.isActive})}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${productForm.isActive ? 'bg-green-500' : 'bg-gray-300'}`}
                    >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${productForm.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <button disabled={isUploading} type="submit" className={`w-full py-3 rounded-xl font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all flex items-center justify-center gap-2 ${isDarkMode ? 'shadow-none' : ''}`}>
                    {isUploading ? <Loader2 size={20} className="animate-spin" /> : <>{editingProductId ? <Save size={20} /> : <Plus size={20} />} {editingProductId ? 'Update Produk' : 'Simpan Produk'}</>}
                  </button>
                </form>
              </div>

              {/* Kolom Kanan: Produk Anda */}
              <div className={`p-4 md:p-6 rounded-2xl shadow-sm border h-[600px] overflow-y-auto transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'product_list' ? 'block' : 'hidden md:block'}`}>
                <h3 className={`font-bold mb-4 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Produk Anda ({products.length})</h3>
                <div className="space-y-3">
                  {products.map((prod) => (
                    <div key={prod.id} className={`flex gap-3 p-3 rounded-xl border transition-all ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50 border-gray-100'} ${!prod.isActive ? 'opacity-60 grayscale' : 'hover:border-sky-200'}`}>
                      <div className="w-16 h-16 bg-gray-200 rounded-lg overflow-hidden flex-shrink-0">
                        {prod.mediaType === 'video' ? <video src={prod.mediaUrl} className="w-full h-full object-cover" /> : <img src={prod.mediaUrl} className="w-full h-full object-cover" />}
                      </div>
                      <div className="flex-1">
                        <h4 className={`font-bold text-sm line-clamp-1 ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{prod.name}</h4>
                        <p className={`font-price font-bold text-xs tracking-wide ${isDarkMode ? 'text-orange-400' : 'text-sky-600'}`}>Rp {parseInt(prod.price).toLocaleString('id-ID')}</p>
                        <p className="text-xs text-gray-500">Stok: {prod.stock}</p>
                        {!prod.isActive && <span className="text-[10px] bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full font-bold">Diarsipkan</span>}
                         {prod.reviewSuspended && <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">Suspended · Perbarui deskripsi atau stok</span>}
                        {prod.moderationStatus === 'pending' && <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-bold">Menunggu Moderasi Admin</span>}
                        {prod.moderationStatus === 'hidden' && <span className="text-[10px] bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full font-bold">Disembunyikan Admin</span>}
                        {prod.moderationStatus === 'blocked' && <span className="text-[10px] bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-bold">Diblokir</span>}
                      </div>
                      <div className="flex flex-col gap-1 justify-center">
                        <button onClick={() => handleEditClick(prod)} className={`p-1.5 rounded-lg shadow-sm border ${isDarkMode ? 'bg-slate-600 border-slate-500 text-gray-300 hover:text-blue-400' : 'bg-white border-gray-100 text-gray-400 hover:text-blue-500'}`}><Edit size={14} /></button>
                        <button onClick={() => handleDeleteProduct(prod.id)} className={`p-1.5 rounded-lg shadow-sm border ${isDarkMode ? 'bg-slate-600 border-slate-500 text-gray-300 hover:text-red-400' : 'bg-white border-gray-100 text-gray-400 hover:text-red-500'}`}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 4. Mobile Orders Table */}
            <div className={`rounded-2xl shadow-sm border overflow-hidden transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'orders' ? 'block' : 'hidden'}`}>
              <div className={`p-4 border-b flex justify-between items-center ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                <h3 className={`font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>{orderKindFilter === 'food' ? 'Pesanan Trengdi Food' : orderKindFilter === 'products' ? 'Pesanan Produk & Paket' : 'Semua Pesanan'}</h3>
                <button onClick={() => setOrderFilter('all')} className="text-sm text-sky-600 font-bold hover:underline">Lihat Semua</button>
              </div>
              <div className="flex gap-2 overflow-x-auto p-3">
                {[
                  { id: 'all', label: 'Semua' },
                  { id: 'products', label: 'Produk & Paket' },
                  { id: 'food', label: 'Trengdi Food' },
                ].map((kind) => (
                  <button key={kind.id} type="button" onClick={() => setOrderKindFilter(kind.id)}
                    className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold ${orderKindFilter === kind.id ? (kind.id === 'food' ? 'bg-orange-500 text-white' : 'bg-sky-600 text-white') : (isDarkMode ? 'bg-slate-700 text-gray-300' : 'bg-gray-100 text-gray-600')}`}>
                    {kind.label}
                  </button>
                ))}
              </div>
              <div className="overflow-x-auto max-h-[400px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-200">
                <table className="w-full text-sm text-left relative">
                  <thead className={`font-bold sticky top-0 z-10 shadow-sm ${isDarkMode ? 'bg-slate-700 text-gray-200' : 'bg-gray-50 text-gray-600'}`}>
                    <tr>
                      <th className="px-6 py-4">ID Pesanan</th>
                      <th className="px-6 py-4">Pembeli</th>
                      <th className="px-6 py-4">Produk</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4">Total</th>
                      <th className="px-6 py-4">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDarkMode ? 'divide-slate-700 text-gray-300' : 'divide-gray-100'}`}>
                    {visibleSellerOrders.length === 0 ? (
                        <tr>
                            <td colSpan="5" className="px-6 py-12 text-center text-gray-500">
                                <div className="flex flex-col items-center justify-center">
                                    <Package size={48} className="text-gray-300 mb-2" />
                                    <p>Belum ada pesanan masuk.</p>
                                </div>
                            </td>
                        </tr>
                    ) : (
                        visibleSellerOrders.map(order => (
                            <tr key={order.id} className={`hover:transition-colors ${isDarkMode ? 'hover:bg-slate-700/50' : 'hover:bg-gray-50'}`}>
                                {(() => {
                                    const isJasa = order.mergedItems.some(i => i.category === 'Jasa');
                                    const isNiagaFoodOrder = order.foodOrder || isFoodOrderGroup(order.mergedItems);
                                    return (
                                <>
                                <td className="px-6 py-4 font-medium text-xs">#{order.id.slice(-6)}</td>
                                <td className="px-6 py-4">{order.buyerName}</td>
                                <td className="px-6 py-4">
                                  <div className="space-y-1">
                                    {order.mergedItems.map((item, idx) => (
                                        <div key={idx} className={`text-xs border-b pb-1 last:border-0 ${isDarkMode ? 'border-slate-600' : 'border-gray-100'}`}>
                                            <p className={`font-bold line-clamp-1 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>
                                                {item.name} <span className="text-sky-500 font-black">(x{item.quantity})</span>
                                            </p>
                                            <p className={isDarkMode ? 'text-orange-300' : 'text-gray-500'}>Rp {parseInt(item.price).toLocaleString('id-ID')}</p>
                                        </div>
                                    ))}
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                    {isJasa && order.status === 'processed' ? (
                                        <div className="flex flex-col gap-1">
                                            <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-full text-xs font-bold w-fit">Perlu Dikerjakan</span>
                                            {order.verifiedAt && (
                                                <span className="text-[10px] text-red-500 font-bold flex items-center gap-1">
                                                    <Timer size={10} /> Deadline: {(() => {
                                                        const item = order.mergedItems.find(i => i.category === 'Jasa');
                                                        const days = parseInt(item?.estimation) || 3;
                                                        const deadline = new Date(new Date(order.verifiedAt).getTime() + (days * 24 * 60 * 60 * 1000));
                                                        return deadline.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
                                                    })()}
                                                </span>
                                            )}
                                        </div>
                                    ) : (isJasa && order.status === 'shipped' ? <span className="bg-purple-100 text-purple-700 px-2 py-1 rounded-full text-xs font-bold">Menunggu Konfirmasi</span> : getOrderStatusBadge(order.status))}
                                </td>
                                <td className={`px-6 py-4 font-price font-bold ${isDarkMode ? 'text-orange-400' : 'text-sky-600'}`}>Rp {(order.totalPrice || 0).toLocaleString('id-ID')}</td>
                                <td className="px-6 py-4">
                                    {order.status === 'processed' && (
                                        isNiagaFoodOrder ? (
                                            <button onClick={() => handleAcceptFoodOrder(order.orderIds || order.id)} className="text-white bg-green-600 px-4 py-2 rounded-lg text-xs font-bold hover:bg-green-700 shadow-sm transition-colors">Terima & Siapkan</button>
                                        ) : (
                                            <button onClick={() => handleProcessOrder(order.orderIds || order.id, isJasa)} className="text-white bg-sky-600 px-4 py-2 rounded-lg text-xs font-bold hover:bg-sky-700 shadow-sm transition-colors">{isJasa ? 'Tandai Selesai' : 'Proses & Kirim'}</button>
                                        )
                                    )}
                                    {isNiagaFoodOrder && order.status === 'being_prepared' && (
                                        <button onClick={() => handleReadyFoodBatch(order.orderIds || order.id)} className="text-white bg-orange-500 px-4 py-2 rounded-lg text-xs font-bold hover:bg-orange-600 shadow-sm transition-colors">Pesanan Siap Diambil</button>
                                    )}
                                    {order.status === 'waiting_verification' && <span className="text-xs text-gray-400 italic">Menunggu Admin</span>}
                                </td>
                                </>
                                )})()}
                            </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 5. Mobile Withdrawal History */}
            <div className={`rounded-2xl shadow-sm border overflow-hidden mt-6 transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'} ${mobileView === 'finance' ? 'block' : 'hidden'}`}>
              <div className={`p-4 border-b flex justify-between items-center ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                <h3 className={`font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Log Penarikan</h3>

              </div> 
              <div className="overflow-x-auto max-h-[400px] overflow-y-auto scrollbar-thin scrollbar-thumb-gray-200">
                <table className="w-full text-sm text-left relative">
                  <thead className={`font-bold sticky top-0 z-10 shadow-sm ${isDarkMode ? 'bg-slate-700 text-gray-200' : 'bg-gray-50 text-gray-600'}`}>
                    <tr>
                      <th className="px-6 py-4">Tanggal</th>
                      <th className="px-6 py-4">Nominal</th>
                      <th className="px-6 py-4">Metode</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4">Bukti Transfer</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDarkMode ? 'divide-slate-700 text-gray-300' : 'divide-gray-100'}`}>
                    {combinedWithdrawals.length === 0 ? (
                        <tr><td colSpan="5" className="px-6 py-8 text-center text-gray-500">Belum ada riwayat penarikan.</td></tr>
                    ) : (
                        combinedWithdrawals.map(wd => (
                            <tr key={wd.id} className={`hover:transition-colors ${isDarkMode ? 'hover:bg-slate-700/50' : 'hover:bg-gray-50'}`}>
                                <td className="px-6 py-4">
                                  <div className="text-xs font-bold">{new Date(wd.createdAt).toLocaleDateString('id-ID')}</div>
                                  <div className="text-[10px] text-gray-400">{new Date(wd.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div>
                                </td>
                                <td className="px-6 py-4 font-bold text-green-600">Rp {(wd.amount || 0).toLocaleString('id-ID')}</td>
                                <td className="px-6 py-4">
                                  <span className={`px-2 py-1 rounded border text-xs font-bold ${isDarkMode ? 'bg-slate-600 border-slate-500 text-gray-300' : 'bg-gray-100 border-gray-200 text-gray-600'}`}>
                                    {wd.bankDetails?.bankName || wd.note || 'Otomatis'}
                                  </span>
                                </td>
                                <td className="px-6 py-4">
                                  {wd.status === 'pending' ? (
                                      <span className="bg-yellow-100 text-yellow-700 px-2 py-1 rounded-full text-[10px] font-bold">Pending</span>
                                  ) : wd.status === 'success' ? (
                                      <span className="bg-green-100 text-green-700 px-2 py-1 rounded-full text-[10px] font-bold">Berhasil</span>
                                  ) : (
                                      <span className="bg-red-100 text-red-700 px-2 py-1 rounded-full text-[10px] font-bold">Ditolak</span>
                                  )}
                                </td>
                                <td className="px-6 py-4">
                                    {wd.status === 'success' && wd.proofUrl ? (
                                      <button onClick={() => setSelectedWithdrawalProof(wd)} className="text-sky-600 hover:underline text-xs font-bold flex items-center gap-1">
                                        <ImageIcon size={14}/> Lihat Bukti
                                      </button>
                                    ) : (
                                      <span className="text-[10px] text-gray-400 italic">Belum Ada</span>
                                    )}
                                </td>
                            </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          </>
          )}
        </div>
      {/* Modal Pengaturan Pembayaran */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className={`rounded-2xl w-full max-w-md p-6 relative shadow-2xl animate-in fade-in zoom-in duration-200 max-h-[90vh] overflow-y-auto custom-scrollbar ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <button onClick={() => setIsPaymentModalOpen(false)} className={`absolute top-4 right-4 ${isDarkMode ? 'text-gray-400 hover:text-gray-200' : 'text-gray-400 hover:text-gray-600'}`}><X size={24} /></button>
            
            <h2 className={`text-xl font-bold mb-1 ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Atur Info Pencairan</h2>
            <p className={`text-sm mb-6 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Dana penjualan akan ditransfer Admin ke sini.</p>

            <form onSubmit={handleSavePaymentSettings} className="space-y-4">
              {/* Upload QRIS */}
              <div className="space-y-2">
                <label className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Upload QRIS (Opsional)</label>
                <div className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer relative h-40 ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-gray-300 hover:bg-gray-50'}`}>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleQrisChange} className="absolute inset-0 opacity-0 cursor-pointer z-10" />
                  {qrisPreview ? (
                    <img src={qrisPreview} alt="QRIS Preview" className="h-full object-contain" />
                  ) : (
                    <div className="text-gray-400">
                      <ImageIcon size={32} className="mx-auto mb-2" />
                      <span className="text-xs">Klik untuk upload QRIS</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Data Bank */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Nama Bank</label>
                  <input type="text" placeholder="Contoh: BCA" value={paymentForm.bankName} onChange={e => setPaymentForm({...paymentForm, bankName: e.target.value})} className={`w-full px-3 py-2 rounded-lg border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} required />
                </div>
                <div className="space-y-1">
                  <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Atas Nama</label>
                  <input type="text" placeholder="Nama Pemilik" value={paymentForm.accountHolder} onChange={e => setPaymentForm({...paymentForm, accountHolder: e.target.value})} className={`w-full px-3 py-2 rounded-lg border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} required />
                </div>
              </div>
              <div className="space-y-1">
                <label className={`text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>Nomor Rekening</label>
                <input type="number" placeholder="Contoh: 1234567890" value={paymentForm.bankAccount} onChange={e => setPaymentForm({...paymentForm, bankAccount: e.target.value})} className={`w-full px-3 py-2 rounded-lg border text-sm focus:border-sky-500 outline-none ${isDarkMode ? 'bg-slate-700 border-slate-600 text-white' : 'border-gray-200'}`} required />
              </div>

              <button disabled={isUploading} type="submit" className="w-full py-2.5 rounded-xl font-bold text-sm text-white bg-sky-600 hover:bg-sky-700 mt-6 flex items-center justify-center gap-2 shadow-lg shadow-sky-200/50 transition-all active:scale-[0.98]">
                {isUploading ? <Loader2 size={18} className="animate-spin" /> : 'Simpan Pengaturan'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Bukti Transfer Penarikan */}
      {selectedWithdrawalProof && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className={`rounded-2xl w-full max-w-md p-6 shadow-2xl relative flex flex-col max-h-[90vh] ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <button onClick={() => setSelectedWithdrawalProof(null)} className={`absolute top-4 right-4 ${isDarkMode ? 'text-gray-400 hover:text-gray-200' : 'text-gray-400 hover:text-gray-600'}`}><X size={24} /></button>
            
            <h3 className={`text-lg font-bold mb-4 text-center ${isDarkMode ? 'text-white' : 'text-gray-800'}`}>Bukti Transfer Penarikan</h3>
            
            {/* FIX: Tampilkan gambar jika URL valid, jika tidak, tampilkan sebagai teks/catatan */}
            {selectedWithdrawalProof.proofUrl && selectedWithdrawalProof.proofUrl.startsWith('http') ? (
              <div className="bg-gray-100 rounded-xl overflow-hidden mb-4 flex-shrink-0 relative h-64 border border-gray-200">
                <img 
                  src={selectedWithdrawalProof.proofUrl} 
                  alt="Bukti Transfer" 
                  className="w-full h-full object-contain" 
                />
              </div>
            ) : (
              <div className={`p-4 rounded-xl mb-4 border text-center ${isDarkMode ? 'bg-slate-700 border-slate-600 text-gray-300' : 'bg-blue-50 border-blue-100 text-blue-800'}`}>
                <Info size={20} className="mx-auto mb-2" />
                <p className="text-sm font-bold">Catatan dari Admin:</p>
                <p className="text-xs mt-1">{selectedWithdrawalProof.proofUrl || 'Tidak ada bukti/catatan.'}</p>
              </div>
            )}

            <div className="space-y-3 overflow-y-auto">
              <div className={`flex justify-between items-center border-b pb-2 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                <span className={`text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Nominal</span>
                <span className="text-lg font-bold text-green-600">Rp {(selectedWithdrawalProof.amount || 0).toLocaleString('id-ID')}</span>
              </div>
              <div className={`flex justify-between items-center border-b pb-2 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
                <span className={`text-sm ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Tanggal</span>
                <span className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-800'}`}>{new Date(selectedWithdrawalProof.createdAt).toLocaleDateString('id-ID')}</span>
              </div>
              
              <div className={`p-3 rounded-lg text-xs border ${isDarkMode ? 'bg-blue-900/30 text-blue-200 border-blue-800/50' : 'bg-blue-50 text-blue-800 border-blue-100'}`}>
                <p className="font-bold mb-1">Info Transfer:</p>
                <p>Uang ditransfer ke Rekening <b>{sellerInfo?.paymentDetails?.bankName || 'Bank'}</b> a.n <b>{sellerInfo?.paymentDetails?.accountHolder || 'Seller'}</b></p>
              </div>
            </div>

            <button 
              onClick={() => setSelectedWithdrawalProof(null)} 
              className={`w-full mt-6 py-3 font-bold rounded-xl transition-colors ${isDarkMode ? 'bg-slate-700 text-gray-200 hover:bg-slate-600' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
            >
              Tutup
            </button>
          </div>
        </div>
      )}
      {/* MODAL SCANNER QR */}
      {isScannerOpen && (
        <div className="fixed inset-0 bg-black/90 z-[100] flex flex-col items-center justify-center p-6 backdrop-blur-md">
          <div className="w-full max-w-sm bg-white rounded-3xl overflow-hidden shadow-2xl relative">
            <button 
              onClick={() => setIsScannerOpen(false)} 
              className="absolute top-4 right-4 z-50 p-2 bg-gray-100 rounded-full text-gray-600 hover:bg-gray-200 transition-colors"
            >
              <X size={24} />
            </button>
            <div className="p-6 text-center">
              <h3 className="font-bold text-gray-800 mb-1">Scan Voucher Bantuan</h3>
              <p className="text-xs text-gray-500 mb-4">Arahkan kamera ke QR Code Mahasiswa</p>
              <div id="reader" className="overflow-hidden rounded-2xl border-4 border-emerald-100"></div>
            </div>
          </div>
          <p className="text-white/60 text-xs mt-6">Pastikan pencahayaan cukup untuk scan yang cepat.</p>
        </div>
      )}

      {/* MODAL UPLOAD VIDEO */}
      {isVideoModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className={`rounded-2xl w-full max-w-md p-6 relative shadow-2xl ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <button onClick={() => setIsVideoModalOpen(false)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"><X size={24} /></button>
            <h2 className="text-xl font-bold mb-4 flex items-center gap-2"><Video className="text-purple-500" /> Upload Video Produk</h2>
            
            <div className="space-y-4">
              <div className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${videoFile ? 'border-green-500 bg-green-50 dark:bg-green-900/20' : 'border-gray-300 hover:border-sky-500'}`}>
                <input type="file" accept="video/*" onChange={(e) => setVideoFile(e.target.files[0])} className="hidden" id="video-input" />
                <label htmlFor="video-input" className="cursor-pointer">
                  {videoFile ? (
                    <div className="text-green-600 font-bold text-sm truncate">{videoFile.name}</div>
                  ) : (
                    <div className="flex flex-col items-center text-gray-400">
                      <Upload size={32} className="mb-2" />
                      <p className="text-xs">Klik untuk pilih video rekaman produk</p>
                    </div>
                  )}
                </label>
              </div>
              <textarea 
                placeholder="Tulis deskripsi video kamu (max 100 karakter)..." 
                className={`w-full p-3 rounded-xl border outline-none text-sm ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50'}`}
                rows="2"
                value={videoDesc}
                onChange={(e) => setVideoDesc(e.target.value)}
              />

              {/* Tombol Pilih Produk (Keranjang Kuning) */}
              <button 
                onClick={() => setIsTagModalOpen(true)}
                className={`w-full p-3 rounded-xl border-2 border-dashed flex items-center justify-between hover:border-sky-500 transition-all ${selectedTaggedProducts.length > 0 ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/20' : 'border-gray-200'}`}
              >
                <div className="flex items-center gap-2">
                  <span>🛍️</span>
                  <span className="text-xs font-bold text-gray-600 dark:text-gray-300">
                    {selectedTaggedProducts.length > 0 ? `${selectedTaggedProducts.length} Produk Ditandai` : 'Pilih Produk Jualan (Optional)'}
                  </span>
                </div>
                <Plus size={16} className="text-sky-600" />
              </button>

              {isUploadingVideo && (
                <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                  <div className="bg-sky-500 h-full transition-all" style={{ width: `${uploadProgress}%` }}></div>
                </div>
              )}
              <button onClick={handleUploadVideo} disabled={isUploadingVideo} className="w-full py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-all flex items-center justify-center gap-2">
                {isUploadingVideo ? <Loader2 className="animate-spin" /> : 'Mulai Upload'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isLiveStudioOpen && (
        <NiagaLiveStudio
          user={user}
          storeName={sellerInfo?.storeName || storeForm.storeName}
          onClose={() => setIsLiveStudioOpen(false)}
        />
      )}

      {/* Modal Pemilihan Produk untuk Tagging */}
      {isTagModalOpen && (
        <div className="fixed inset-0 z-[300] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-2xl shadow-2xl p-6 ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold">Pilih Produk untuk Video</h3>
              <button onClick={() => setIsTagModalOpen(false)}><X size={20}/></button>
            </div>
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
              {products.map(p => (
                <div 
                  key={p.id} 
                  onClick={() => {
                    const isSelected = selectedTaggedProducts.includes(p.id);
                    if (isSelected) setSelectedTaggedProducts(prev => prev.filter(id => id !== p.id));
                    else setSelectedTaggedProducts(prev => [...prev, p.id]);
                  }}
                  className={`flex items-center gap-3 p-2 rounded-xl border cursor-pointer transition-all ${selectedTaggedProducts.includes(p.id) ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/20' : 'border-gray-100'}`}
                >
                  <img src={p.mediaUrl} className="w-12 h-12 rounded-lg object-cover" alt="" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold truncate">{p.name}</p>
                    <p className={`text-[10px] font-bold ${isDarkMode ? 'text-orange-400' : 'text-sky-600'}`}>Rp {parseInt(p.price).toLocaleString()}</p>
                  </div>
                  <div className={`w-5 h-5 rounded-md border flex items-center justify-center ${selectedTaggedProducts.includes(p.id) ? 'bg-sky-500 border-sky-500 text-white' : 'border-gray-300'}`}>
                    {selectedTaggedProducts.includes(p.id) && <Check size={14} />}
                  </div>
                </div>
              ))}
            </div>
            <button 
              onClick={() => setIsTagModalOpen(false)}
              className="w-full mt-6 py-3 bg-sky-600 text-white font-bold rounded-xl"
            >
              Selesai ({selectedTaggedProducts.length})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardSeller;
