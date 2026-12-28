import React, { useState, useEffect, useRef } from 'react';
import TrengdiIcon from '../components/TrengdiIcons';
import { ArrowLeft, CreditCard, Upload, CheckCircle, Copy, Clock, ShieldCheck, ZoomIn, X, Banknote, Timer, ShieldAlert, Download, Sparkles, Wallet, AlertCircle, Truck, Instagram, MessageCircle } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import { db, auth } from '../config/firebase';
import { marketplaceApi } from '../utils/marketplaceApi';
import { ref, get, update, onValue, push, serverTimestamp, runTransaction } from 'firebase/database';
import Swal from 'sweetalert2';
import { useTheme } from '../context/ThemeContext';
import { onAuthStateChanged } from 'firebase/auth';
import { toPng } from 'html-to-image';
import { uploadToCloudinary as uploadCloudinaryFile } from '../utils/cloudinaryUpload';
import { formatRupiah } from '../utils/formatIdNumber';

const calculateAdminFee = (amount) => {
  if (amount < 15000) return 500;
  return 2000;
};

// Kumpulan kata-kata motivasi random khusus Trengdi
// 10 Rekomendasi Kata-Kata Hangat Struk Trengdi (System Random Array)
const motivations = [
  "Terima kasih sudah berbelanja, Kak! Kehadiranmu adalah energi berharga bagi pertumbuhan langkah usaha kami.",
  "Setiap transaksi darimu adalah bentuk kepercayaan yang sangat kami jaga. Terima kasih ya, Trengdi!",
  "Makasih banyak ya, Kak! Semoga produk yang kamu beli hari ini membawa manfaat, keberkahan, dan senyuman.",
  "Belanjaanmu sudah aman, sekarang giliran harimu yang harus penuh semangat! Terima kasih telah memilih Trengdi.",
  "Bukan sekadar transaksi biasa, bagis kami kamu adalah sahabat terbaik. Terima kasih atas dukungan luar biasamu hari ini!",
  "Terima kasih sudah setia bersama Trengdi. Kepercayaanmu adalah alasan utama kami untuk terus memberikan yang terbaik.",
  "Satu ulasan senyum darimu berharga sejuta semangat buat kami. Terima kasih banyak sudah berbelanja hari ini, Kak!",
  "Senang bisa menjadi bagian dari pemenuh kebutuhanmu hari ini. Semoga harimu menyenangkan dan berkah selalu, Kak!",
  "Terima kasih ya sudah meluangkan waktu belanja di sini. Ditunggu kedatangan dan cerita serumu berikutnya di Trengdi!",
  "Kepercayaanmu adalah amanah, kepuasanmu adalah kebahagiaan kami. Terima kasih banyak telah menjadi pelanggan setia Trengdi!"
];

// Helper: Generate Nomor Resi Internal Otomatis (Booking Resi)
// Format: SN-DDMMYY-XXXXXYY (Contoh: SN-050626-K9X2B7Z)
const generateInstantResi = () => {
  const date = new Date();
  const dateString = ('0' + date.getDate()).slice(-2) +
                     ('0' + (date.getMonth() + 1)).slice(-2) +
                     date.getFullYear().toString().slice(-2);
  const uniqueTime = Date.now().toString(36).toUpperCase().slice(-5);
  const randomPart = Math.random().toString(36).substring(2, 4).toUpperCase();
  return `SN-${dateString}-${uniqueTime}${randomPart}`;
};

const Payment = ({ order, onBack, onPaymentSuccess }) => {
  const { theme } = useTheme();
  const isDarkMode = theme === 'dark';
  const [orderData, setOrderData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [proofFile, setProofFile] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [proofPreview, setProofPreview] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('transfer'); // 'transfer' | 'qris'
  const [isZoomed, setIsZoomed] = useState(false);
  const [countdown, setCountdown] = useState("");
  const [adminPaymentInfo, setAdminPaymentInfo] = useState(null);
  const [showCopyToast, setShowCopyToast] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [randomMotivation] = useState(() => motivations[Math.floor(Math.random() * motivations.length)]);
  const [receiptLogo, setReceiptLogo] = useState(null);
  const receiptRef = useRef(null);
  const [sellerContact, setSellerContact] = useState({ name: '-', phone: '-', address: '-' });

  // MENGGUNAKAN onValue AGAR DATA SELALU REAL-TIME (SINKRON DENGAN RESI PENJUAL)
  useEffect(() => {
    if (order?.id) {
      const orderRef = ref(db, `orders/${order.id}`);
      const unsubscribe = onValue(orderRef, (snapshot) => {
        if (snapshot.exists()) {
          setOrderData(snapshot.val());
        }
        setIsLoading(false);
      }, (error) => {
        console.error("Error fetching order:", error);
        setIsLoading(false);
      });
      return () => unsubscribe();
    }
  }, [order?.id]);

  // Ambil Data Profil Pembeli (Saldo) secara Real-time.
  // Sengaja memakai onAuthStateChanged (bukan auth.currentUser sekali cek) agar
  // saldo tidak tampil 0 saat session Firebase belum selesai ter-restore.
  useEffect(() => {
    let unsubscribeProfile = () => {};
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubscribeProfile();
      if (!currentUser) {
        setUserProfile(null);
        return;
      }
      unsubscribeProfile = onValue(ref(db, `users/${currentUser.uid}`), (snap) => {
        if (snap.exists()) setUserProfile(snap.val());
      });
    });
    return () => {
      unsubscribeAuth();
      unsubscribeProfile();
    };
  }, []);

  // Ambil Logo Struk dari Manajemen Gambar Admin
  useEffect(() => {
    const logoRef = ref(db, 'admin/banners/receipt_logo');
    const unsubscribe = onValue(logoRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.val();
        setReceiptLogo(typeof data === 'object' ? data.url : data);
      } else {
        setReceiptLogo(null);
      }
    });
    return () => unsubscribe();
  }, []);

  // Ambil Data Kontak Seller untuk Struk
  useEffect(() => {
    const sId = orderData?.sellerId || (orderData?.involvedSellerIds ? orderData.involvedSellerIds[0] : null);
    if (sId) {
      get(ref(db, `users/${sId}`)).then(snap => {
        if (snap.exists()) {
          const data = snap.val();
          setSellerContact({
            name: data.sellerInfo?.storeName || data.displayName || '-',
            phone: data.phoneNumber || data.sellerInfo?.phone || '-',
            address: data.sellerInfo?.storeAddress || '-'
          });
        }
      });
    }
  }, [orderData]);

  // Fetch Data Rekening Pusat (Admin Rekber) dari Firebase
  useEffect(() => {
    // Gunakan onValue agar data QRIS/Rekening update Real-time saat Admin ganti
    const infoRef = ref(db, 'admin/paymentInfo');
    const unsubscribe = onValue(infoRef, (snapshot) => {
      if (snapshot.exists()) {
        setAdminPaymentInfo(snapshot.val());
      } else {
        setAdminPaymentInfo({}); // Inisialisasi object kosong jika data belum diset Admin
      }
    });
    return () => unsubscribe();
  }, []);

  // Logic Timer 24 Jam
  useEffect(() => {
    // Timer hanya jalan jika status masih 'waiting_payment' atau 'payment_rejected'
    if (!orderData?.createdAt || !['waiting_payment', 'payment_rejected'].includes(orderData?.status)) {
      setCountdown("");
      return;
    }

    // Target: Jam 23:59:59 hari ini (Sesuai instruksi tampilan)
    const targetDate = new Date();
    targetDate.setHours(23, 59, 59, 999);
    
    const interval = setInterval(() => {
      const now = new Date().getTime();
      const distance = targetDate - now;

      if (distance < 0) {
        setCountdown("EXPIRED");
        clearInterval(interval);
      } else {
        const h = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const m = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const s = Math.floor((distance % (1000 * 60)) / 1000);
        setCountdown(`${h}j ${m}m`); // Hapus 'd' dan fokus ke Jam & Menit saja sesuai request
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [orderData]);

  const handleCopyBankAccount = async () => {
    const accountNumber = adminPaymentInfo?.bankAccount || '';
    if (!accountNumber) return;
    try {
      await navigator.clipboard.writeText(accountNumber);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = accountNumber;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setShowCopyToast(true);
    window.setTimeout(() => setShowCopyToast(false), 2500);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setProofFile(file);
      setProofPreview(URL.createObjectURL(file));
    }
  };

  const uploadToCloudinary = async (file) => {
    const secureUrl = await uploadCloudinaryFile(file, 'sobatniaga/payments', 'image', { directUpload: true, autoFormat: true });
    return secureUrl;
  };

  const handleConfirmPayment = async () => {
    setIsUploading(true);
    try {
      await marketplaceApi('checkOrderAvailability', { orderId: order.id });
    } catch (error) {
      setIsUploading(false);
      Swal.fire('Pembayaran belum tersedia', error.message || 'Periksa ketersediaan produk.', 'warning');
      return;
    }
    setIsUploading(false);
    // --- LOGIKA PEMBAYARAN VIA SALDO (INSTAN) ---
    if (paymentMethod === 'saldo') {
      const totalToPay = parseInt(orderData?.totalPrice || 0);
      if (totalToPay <= 0) {
        Swal.fire('Error', 'Total tagihan pembayaran tidak valid.', 'error');
        return;
      }

      setIsUploading(true);
      const balanceRef = ref(db, `users/${auth.currentUser.uid}/balance`);
      let balanceDebited = false;
      let saldoStage = 'memotong saldo';
      try {
        // Hanya transaksi pada node saldo agar tidak menulis ulang seluruh profil.
        const txResult = await runTransaction(balanceRef, (balance) => {
          const currentBal = parseInt(balance || 0, 10);
          if (currentBal < totalToPay) {
            return undefined;
          }
          return currentBal - totalToPay;
        });

        if (!txResult.committed) {
          Swal.fire({
            title: 'Saldo Tidak Cukup',
            text: 'Pembayaran ditolak karena saldo Anda tidak mencukupi untuk menyelesaikan transaksi ini. Silakan top up saldo terlebih dahulu.',
            icon: 'error',
            confirmButtonText: 'Oke',
            buttonsStyling: false,
            customClass: {
              popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
              confirmButton: 'px-6 py-2.5 rounded-xl font-bold text-white bg-red-500 hover:bg-red-600 shadow-lg'
            }
          });
          setIsUploading(false);
          return;
        }
        balanceDebited = true;

        const instantResi = generateInstantResi();
        
        // 2. Update Status Order: Langsung 'processed' (Bypass Admin)
        saldoStage = 'memperbarui pesanan';
        await update(ref(db, `orders/${order.id}`), {
          status: 'processed',
          paymentMethod: 'saldo',
          resi: instantResi, // Langsung kasih No. Resi booking agar struk tidak kosong
          paidAt: new Date().toISOString()
        });
        balanceDebited = false;

        // 3. Notifikasi ke Seller (Agar langsung di-ACC/Kirim)
        saldoStage = 'mengirim notifikasi';
        const sellers = orderData.involvedSellerIds || (orderData.sellerId ? [orderData.sellerId] : []);
        await Promise.allSettled(sellers.map((sid) => push(ref(db, 'notifications'), {
            recipientId: sid,
            title: 'Pesanan Terbayar (Saldo)!',
            message: `Pembayaran pesanan #${order.id.slice(-6)} berhasil via saldo. Silakan langsung proses kirim!`,
            status: 'unread',
            createdAt: serverTimestamp(),
            type: 'success',
            targetView: 'dashboard-seller'
          })));

        setShowReceipt(true);
        Swal.fire('Pembayaran Berhasil!', 'Saldo terpotong dan pesanan langsung diteruskan ke penjual, Bro.', 'success');
        return;
      } catch (error) {
        console.error("Saldo payment error:", error);
        let refundFailed = false;
        if (balanceDebited) {
          try {
            await runTransaction(balanceRef, (balance) => Number(balance || 0) + totalToPay);
          } catch (refundError) {
            console.error('Gagal mengembalikan saldo setelah pembayaran gagal:', refundError);
            refundFailed = true;
          }
        }
        const errorMessage = error?.code === 'PERMISSION_DENIED'
          ? `Firebase menolak izin saat ${saldoStage}.${refundFailed ? ' Pengembalian saldo otomatis juga gagal, jadi hubungi admin sebelum mencoba lagi.' : balanceDebited ? ' Saldo sudah dikembalikan.' : ''}`
          : error?.message || `Gagal saat ${saldoStage}.`;
        Swal.fire('Terjadi Kesalahan', errorMessage, 'error');
      } finally { setIsUploading(false); return; }
    }

    if (!proofFile) {
      Swal.fire({
        title: 'Bukti Transfer Kosong',
        text: 'Mohon upload screenshot bukti transfer dulu ya.',
        icon: 'warning',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });
      return;
    }

    setIsUploading(true);
    let proofStage = 'mengunggah file bukti';
    try {
      const instantResi = generateInstantResi();
      
      // 1. Upload Bukti
      const proofUrl = await uploadToCloudinary(proofFile);

      // 2. Update Status ke 'waiting_verification'
      proofStage = 'menyimpan bukti ke pesanan';
      await marketplaceApi('checkOrderAvailability', { orderId: order.id });
      await update(ref(db, `orders/${order.id}`), {
        status: 'waiting_verification',
        proofUrl: proofUrl,
        resi: instantResi, // Tetap kasih resi booking biar struk jernih ada angkanya
        paidAt: new Date().toISOString()
      });

      // --- TRIGGER NOTIFICATION UNTUK ADMIN ---
      await Promise.allSettled([push(ref(db, 'notifications'), {
        recipientId: 'ADMIN_GLOBAL',
        title: 'Bukti Pembayaran Baru!',
        message: `User ${orderData.buyerName} mengunggah bukti transfer untuk pesanan #${order.id.slice(-6)}.`,
        status: 'unread',
        createdAt: serverTimestamp(),
        orderId: order.id,
        targetView: 'admin-dashboard'
      })]);

      // Langsung munculkan struk untuk di download
      setShowReceipt(true);
      
      Swal.fire({
        icon: 'success',
        title: 'Pembayaran Berhasil Dikirim!',
        text: 'Silakan simpan struk belanja kamu, Bro.',
        confirmButtonText: 'Lihat Struk',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-3xl w-auto p-5 ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          title: `text-base font-bold ${isDarkMode ? 'text-white' : 'text-gray-800'}`,
          htmlContainer: `text-sm ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`,
          confirmButton: 'px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });

    } catch (error) {
      console.error("Payment error:", error);
      const permissionDenied = error?.code === 'PERMISSION_DENIED' || /PERMISSION_DENIED|permission denied/i.test(error?.message || '');
      Swal.fire({
        title: 'Upload bukti gagal',
        text: permissionDenied
          ? `Firebase menolak izin saat ${proofStage}. Pastikan aturan Realtime Database terbaru sudah dipublikasikan. Jangan bayar ulang dulu; cek status pesanan di Pesanan Saya.`
          : error?.message || `Gagal saat ${proofStage}. Periksa koneksi internet lalu coba lagi.`,
        icon: 'error',
        buttonsStyling: false,
        customClass: {
          popup: `rounded-[2rem] ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-gray-800 shadow-2xl'}`,
          confirmButton: 'px-10 py-3 rounded-xl text-sm font-black text-white bg-sky-600 hover:bg-sky-700 shadow-lg shadow-sky-200 transition-all !opacity-100 active:scale-95'
        }
      });
    } finally {
      setIsUploading(false);
    }
  };

  const downloadReceiptImage = async () => {
    if (receiptRef.current === null) return;
    
    try {
      // Kita tambahkan pixelRatio: 3 biar hasilnya super tajam (HD)
      const dataUrl = await toPng(receiptRef.current, { 
        cacheBust: true,
        pixelRatio: 3, // Meningkatkan kepadatan pixel agar gambar jernih
        style: {
          transform: 'scale(1)', // Memastikan tidak ada distorsi saat pengambilan gambar
        }
      });
      const link = document.createElement('a');
      link.download = `Struk-Trengdi-${order.id.slice(-6)}.png`;
      link.href = dataUrl;
      link.click();
      
      Swal.fire({
        icon: 'success',
        title: 'Struk Tersimpan!',
        text: 'Gambar struk berhasil di-download.',
        toast: true,
        position: 'top',
        showConfirmButton: false,
        timer: 3000
      });
    } catch (err) {
      console.error('Gagal generate struk:', err);
    }
  };

  if (isLoading) return <div className={`min-h-screen flex items-center justify-center ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}><Loader2 className="animate-spin text-sky-600" /></div>;
  if (!orderData) return null;

  // TAMPILAN HALAMAN STRUK SETELAH BAYAR
  if (showReceipt) {
    const subtotal = (orderData.totalPrice || 0) - (orderData.deliveryFee || 0) - (paymentMethod === 'saldo' ? 0 : calculateAdminFee(orderData.totalPrice || 0)) + (orderData.appliedVoucher?.amount || 0);
    const totalBarang = Array.isArray(orderData.items) ? orderData.items.reduce((acc, item) => acc + (item.quantity || 1), 0) : 1;

    // Map Status Pengiriman Sesuai Request
    const getShippingStatus = (status) => {
      if (status === 'waiting_payment' || status === 'waiting_verification') return 'PENDING';
      if (status === 'processed' || status === 'being_prepared' || status === 'ready_for_pickup') return 'DIPROSES';
      if (status === 'shipped' || status === 'delivering' || status === 'completed') return 'DIKIRIM';
      return 'PENDING';
    };

    return (
      <div className={`min-h-screen flex flex-col items-center px-4 pt-4 pb-28 transition-colors ${isDarkMode ? 'bg-slate-950' : 'bg-gray-100'}`}>
        <div className="w-full max-w-sm animate-in zoom-in duration-300">
          
          {/* KOMPONEN STRUK YANG AKAN DI-CONVERT JADI GAMBAR */}
          <div className="max-h-[62dvh] overflow-y-auto rounded-sm shadow-2xl">
          <div 
            ref={receiptRef}
            className="bg-white text-slate-800 p-5 rounded-sm border-t-[10px] border-sky-600 relative overflow-hidden"
            style={{ fontFamily: "'Inter', sans-serif" }}
          >
            {/* Watermark Background */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-[0.03] rotate-[-35deg] pointer-events-none whitespace-nowrap text-6xl font-black">
              TRENGDI OFFICIAL
            </div>

            {/* Header Struk */}
            <div className="text-center border-b-2 border-dashed border-slate-200 pb-4 mb-4">
              {receiptLogo ? (
                <img src={receiptLogo} alt="Logo" className="h-12 mx-auto mb-1.5 object-contain" />
              ) : (
                <h2 className="text-xl font-black tracking-tighter text-sky-600 mb-1">TRENGDI</h2>
              )}
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Kantin & Marketplace Mahasiswa</p>

              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-left">
                <div>
                  <p className="text-[9px] font-black text-slate-400 uppercase">No. Resi Otomatis</p>
                  <p className="text-xs font-mono font-bold text-sky-600">{orderData.resi || '-'}</p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Status Pengiriman</p>
                  <p className="text-xs font-black text-slate-800">{getShippingStatus(orderData.status)}</p>
                </div>
                <div className="mt-1">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Tanggal Transaksi</p>
                  <p className="text-[10px] font-bold text-slate-700">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                </div>
                <div className="mt-1 text-right">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Waktu</p>
                  <p className="text-[10px] font-bold text-slate-700">{new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</p>
                </div>
              </div>
            </div>

            {/* Data Alamat (Grid 2 Kolom) */}
            <div className="grid grid-cols-2 gap-4 mb-4 pb-4 border-b border-dashed border-slate-100">
              <div className="space-y-2">
                <h4 className="text-[10px] font-black text-sky-600 uppercase border-b border-sky-100 pb-1">Pengirim (Seller)</h4>
                <p className="text-[11px] font-bold text-slate-800">{sellerContact.name}</p>
                <p className="text-[10px] text-slate-500 font-medium">{sellerContact.phone}</p>
                <p className="text-[9px] text-slate-400 leading-tight italic">{sellerContact.address}</p>
              </div>
              <div className="space-y-2 text-right">
                <h4 className="text-[10px] font-black text-sky-600 uppercase border-b border-sky-100 pb-1 text-right">Penerima (Pembeli)</h4>
                <p className="text-[11px] font-bold text-slate-800">{orderData.buyerName}</p>
                <p className="text-[10px] text-slate-500 font-medium">{userProfile?.phoneNumber || '-'}</p>
                <p className="text-[9px] text-slate-400 leading-tight italic">{orderData.deliveryAddress || 'Ambil di Toko'}</p>
              </div>
            </div>

            {/* Informasi Transaksi */}
            <div className="bg-slate-50 p-2.5 rounded-lg mb-4 flex justify-between items-center">
              <div>
                <p className="text-[9px] font-black text-slate-400 uppercase">ID Pemesanan</p>
                <p className="text-xs font-mono font-bold text-slate-700 uppercase tracking-tighter">#{order.id.toUpperCase()}</p>
              </div>
              <div className="text-right">
                <p className="text-[9px] font-black text-slate-400 uppercase">Ongkos Kirim</p>
                <p className="text-xs font-bold text-slate-800">Rp {(orderData.deliveryFee || 0).toLocaleString('id-ID')}</p>
              </div>
            </div>

            {/* Isi Struk Utama */}
            <div className="space-y-3">
              <div className="flex justify-between items-start">
                <h4 className="text-[10px] font-black text-slate-400 uppercase">Detail Produk (Isi Paket)</h4>
                <span className="text-[9px] font-bold text-slate-400">Berat Total: ~1.0kg</span>
              </div>

              <div className="space-y-2">
                {Array.isArray(orderData.items) && orderData.items.map((item, i) => (
                  <div key={i} className="flex justify-between items-center">
                    <div className="flex-1 min-w-0 pr-4">
                      <p className="text-[11px] font-bold text-slate-800 truncate">{item.name}</p>
                      <p className="text-[9px] text-slate-400">Kuantitas: {item.quantity} pcs</p>
                    </div>
                    <p className="text-[11px] font-black text-slate-800 shrink-0">Rp {(item.price * item.quantity).toLocaleString('id-ID')}</p>
                  </div>
                ))}
              </div>

              {orderData.note && (
                <div className="bg-yellow-50 p-2 rounded border border-yellow-100">
                   <p className="text-[9px] font-black text-yellow-700 uppercase mb-0.5">Catatan Khusus:</p>
                   <p className="text-[10px] text-yellow-800 italic">"{orderData.note}"</p>
                </div>
              )}

              <div className="pt-3 border-t-2 border-slate-100 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-500">Subtotal</span>
                  <span className="text-xs font-bold text-slate-800">Rp {subtotal.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-500">Diskon</span>
                  <span className="text-xs font-bold text-green-600">-Rp {(orderData.appliedVoucher?.amount || 0).toLocaleString('id-ID')}</span>
                </div>
                <div className="text-right">
                  <span className="text-[9px] text-slate-400">(Sudah termasuk biaya layanan)</span>
                </div>
              </div>

              {/* Total Final */}
              <div className="pt-3 border-t-2 border-sky-600 flex justify-between items-center">
                <span className="text-sm font-black uppercase">Total Belanja</span>
                <span className="text-lg font-black text-sky-600 tracking-tight">Rp {orderData.totalPrice.toLocaleString('id-ID')}</span>
              </div>
            </div>

            {/* Footer Struk: Motivasi & QR Code Palsu buat estetik */}
            <div className="mt-5 pt-4 border-t-2 border-dashed border-slate-200">
              <div className="flex flex-col items-center text-center mb-4">
                <CheckCircle className="text-green-600 mb-1.5" size={24} />
                <p className="text-[10px] text-slate-500 leading-relaxed px-4">
                  Terima kasih telah berbelanja! Pembayaran Anda aman dalam sistem Rekber Trengdi.
                </p>
              </div>

              <div className="mb-4 space-y-1.5 border-l-2 border-sky-500 pl-3">
                <p className="text-[10px] font-black text-slate-600 uppercase mb-1">Trengdi Support:</p>
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <MessageCircle size={12} className="text-green-600 fill-green-50" />
                  <span className="font-bold">089517587498</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <Instagram size={12} className="text-pink-600" />
                  <span className="font-bold">sobatniaga.id</span>
                </div>
                <p className="text-[9px] text-slate-400 mt-1 italic">Kampus Pusat - Trengdi Center</p>
              </div>
              
              {/* RANDOM MOTIVASI SECTION */}
              <div className="p-3 bg-sky-50 rounded-xl border border-sky-100 relative text-center">
                <h4 className="text-[10px] font-black text-sky-600 mb-1 uppercase tracking-tighter flex items-center justify-center gap-1"><Sparkles size={12}/> Pesan Hangat Trengdi</h4>
                <p className="text-[11px] font-bold text-sky-700 italic">"{randomMotivation}"</p>
              </div>
            </div>
          </div>

          </div>

          <p className="text-center text-[10px] text-gray-500 mt-3 font-medium uppercase tracking-widest opacity-50">Trengdi Digital Receipt System v1.0</p>
        </div>

        <div className={`fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-md ${isDarkMode ? 'border-slate-800 bg-slate-950/95' : 'border-gray-200 bg-white/95'}`}>
          <div className="mx-auto flex w-full max-w-sm gap-2.5">
            <button
              onClick={downloadReceiptImage}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 py-2.5 text-sm font-bold text-white shadow-lg shadow-sky-600/25 active:scale-95 transition-all"
            >
              <TrengdiIcon name="download" size={17} /> Simpan Gambar
            </button>
            <button
              onClick={() => {
                onPaymentSuccess(orderData);
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2.5 text-sm font-bold transition-all active:scale-95 ${isDarkMode ? 'border-slate-700 bg-slate-800 text-gray-200' : 'border-gray-300 bg-white text-gray-700'}`}
            >
              Selesai <ArrowLeft size={16} className="rotate-180" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen pb-28 transition-colors duration-300 ${isDarkMode ? 'bg-slate-900' : 'bg-gray-50'}`}>
      {/* Header */}
      <div className={`shadow-sm sticky top-0 z-50 transition-colors ${isDarkMode ? 'bg-slate-800 border-b border-slate-700' : 'bg-white border-gray-100'}`}>
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center gap-4">
          <button onClick={onBack} className={`transition-colors ${isDarkMode ? 'text-gray-300 hover:text-sky-400' : 'text-gray-600 hover:text-sky-600'}`}>
            <ArrowLeft size={24} />
          </button>
          <h1 className={`text-xl font-bold ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Pembayaran Aman (Rekber)</h1>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-4 lg:p-8 space-y-6">
        
        {/* Info Rekening Trengdi */}
        <div className={`p-6 rounded-2xl shadow-sm border transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
          <div className={`flex items-center gap-2 mb-4 p-3 rounded-xl ${isDarkMode ? 'bg-sky-900/30 text-sky-400' : 'bg-sky-50 text-sky-600'}`}>
            <ShieldCheck size={24} />
            <p className="text-xs font-bold">Pembayaran aman melalui Rekening Bersama Trengdi.</p>
          </div>

          {/* CYBERSECURITY WARNING - HARDCODED */}
          <div className="mb-4 p-3 rounded-xl border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 flex gap-3 items-start">
            <ShieldAlert className="text-red-600 shrink-0" size={18} />
            <p className="text-[10px] font-extrabold text-red-700 dark:text-red-400 leading-tight uppercase">
              PENTING: Pastikan nama tujuan transfer adalah "{adminPaymentInfo?.accountHolder || 'TRENGDI'}". Jika berbeda, JANGAN LANJUTKAN PEMBAYARAN!
            </p>
          </div>
          
          {showCopyToast && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-lg copy-toast-anim">
              <CheckCircle size={14} className="shrink-0" /> Nomor rekening disalin
            </div>
          )}

          <p className={`text-sm mb-4 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Transfer ke Rekening Pusat:</p>

          {/* Pilihan Metode Bayar */}
          <p className={`text-xs font-bold mb-2 ${isDarkMode ? 'text-gray-300' : 'text-gray-700'}`}>Pilih Metode Pembayaran</p>
          <div className="space-y-2 mb-4" role="radiogroup" aria-label="Metode pembayaran">
            {[
              { id: 'saldo', label: 'Saldo Profil', Icon: Wallet, hint: 'Bayar instan dari saldo' },
              { id: 'transfer', label: 'Transfer Bank', Icon: Banknote, hint: 'Ke rekening pusat Trengdi' },
              { id: 'qris', label: 'Scan QRIS', Icon: CreditCard, hint: 'Semua e-wallet & m-banking' }
            ].map(({ id, label, hint }) => (
              <button key={id} type="button" role="radio" aria-checked={paymentMethod === id} onClick={() => setPaymentMethod(id)} className={`w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all ${paymentMethod === id ? (isDarkMode ? 'border-sky-500 bg-sky-900/30 text-sky-400' : 'border-sky-600 bg-sky-50 text-sky-700') : (isDarkMode ? 'border-slate-700 bg-slate-900/60 text-gray-400 hover:border-slate-600' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')}`}>
                <TrengdiIcon name="payment" size={18} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold leading-tight">{label}</span>
                  <span className="block text-[10px] opacity-70 leading-tight">{hint}</span>
                </span>
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${paymentMethod === id ? 'border-sky-500 bg-sky-500' : 'border-gray-400'}`}>{paymentMethod === id && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span>
              </button>
            ))}
          </div>




          {/* Detail Pembayaran Dinamis */}
          <div className={`rounded-xl p-3 border min-h-[120px] flex items-center justify-center transition-colors ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-gray-50 border-gray-200'}`}>
            {orderData?.status === 'waiting_verification' ? (
              <div className="text-center py-4">
                <div className="w-12 h-12 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-3 animate-bounce">
                  <CheckCircle size={24} />
                </div>
                <p className="font-bold text-sm text-green-600">Bukti Sudah Terkirim!</p>
                <p className="text-[10px] text-gray-500 mt-1">Pembayaranmu sedang diverifikasi admin.</p>
              </div>
            ) : !adminPaymentInfo ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="animate-spin text-sky-500" />
                <p className="text-[10px] text-gray-400">Memuat data pembayaran...</p>
              </div>
            ) : paymentMethod === 'saldo' ? (
              <div className="text-center animate-in zoom-in duration-300 w-full">
                <div className={`p-4 rounded-2xl border-2 border-dashed ${isDarkMode ? 'bg-slate-800 border-slate-600' : 'bg-white border-sky-100 shadow-inner'}`}>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Saldo Kamu Saat Ini</p>
                  <h3 className={`text-xl sm:text-2xl font-black tabular-nums [overflow-wrap:anywhere] ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>
                    {formatRupiah(userProfile?.balance || 0)}
                  </h3>
                </div>
                {parseInt(userProfile?.balance || 0) < parseInt(orderData?.totalPrice || 0) ? (
                  <p className="text-[10px] text-red-500 font-bold mt-3 flex items-center justify-center gap-1">
                    <AlertCircle size={12} /> Saldo tidak cukup untuk membayar tagihan ini.
                  </p>
                ) : (
                  <p className="text-[10px] text-green-500 font-bold mt-3 flex items-center justify-center gap-1">
                    <CheckCircle size={12} /> Saldo cukup. Pembayaran akan langsung diverifikasi!
                  </p>
                )}
              </div>
            ) : paymentMethod === 'transfer' ? (
              <div className="flex justify-between items-center w-full animate-in fade-in duration-300">
                <div>
                  <p className={`text-xs mb-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Transfer ke Bank {adminPaymentInfo?.bankName || '...'}</p>
                  <p className={`text-lg sm:text-xl font-mono font-bold tracking-wide ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>
                    {adminPaymentInfo?.bankAccount || 'Loading...'}
                  </p>
                  <p className={`text-xs mt-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>a.n {adminPaymentInfo?.accountHolder || '...'}</p>
                </div>
                <button 
                  onClick={handleCopyBankAccount}
                  className={`p-2 rounded-lg shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 text-sky-400 hover:bg-slate-600' : 'bg-white text-sky-600 hover:bg-sky-50'}`}
                >
                  <Copy size={20} />
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center animate-in fade-in duration-300">
                {adminPaymentInfo?.qrisUrl ? (
                  <div className="relative group cursor-pointer" onClick={() => setIsZoomed(true)}>
                    <img
                      src={adminPaymentInfo.qrisUrl} 
                      alt="QRIS Seller" 
                      className="w-48 h-48 object-contain bg-white rounded-lg border border-gray-200" 
                    />
                    <div className="absolute inset-0 bg-black/10 group-hover:bg-black/20 transition-all rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100">
                      <ZoomIn className="text-white drop-shadow-md" />
                    </div>
                  </div>
                ) : (
                  <div className={`w-48 h-48 rounded-lg flex items-center justify-center text-xs text-center p-4 ${isDarkMode ? 'bg-slate-600 text-gray-300' : 'bg-gray-200 text-gray-400'}`}>
                    QRIS belum tersedia.<br/>Gunakan Transfer Bank.
                  </div>
                )}
                <p className={`text-xs mt-3 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>Scan menggunakan GoPay, OVO, Dana, dll</p>
              </div>
            )}
          </div>

          <div className="mt-5 text-center flex flex-col items-center gap-1.5">
            <p className={`text-sm mb-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
              {orderData?.status === 'waiting_verification' ? 'Total Pembayaran' : 'Total Tagihan'}
            </p>
            <h2 className={`font-price text-2xl sm:text-3xl font-black leading-tight tracking-tight [overflow-wrap:anywhere] ${isDarkMode ? 'text-orange-400' : 'text-orange-500'}`}>Rp {(orderData?.totalPrice || 0).toLocaleString('id-ID')}</h2>
            <div className={`text-xs font-medium ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
              Harga: Rp {((orderData?.totalPrice || 0) - calculateAdminFee(orderData?.totalPrice || 0)).toLocaleString('id-ID')} +
              Admin: Rp {calculateAdminFee(orderData?.totalPrice || 0).toLocaleString('id-ID')}
            </div>
            {['waiting_payment', 'payment_rejected'].includes(orderData?.status) && (
              <div className={`flex items-center justify-center gap-2 mt-2 text-xs py-1 px-3 rounded-full inline-flex ${isDarkMode ? 'bg-orange-900/30 text-orange-300' : 'bg-orange-50 text-orange-600'}`}>
                <Clock size={12} /> Bayar sebelum 23:59 WIB
              </div>
            )}
          </div>
        </div>

        {/* Upload Bukti */}
        {['waiting_payment', 'payment_rejected'].includes(orderData?.status) && paymentMethod !== 'saldo' && (
        <div className={`p-5 rounded-2xl shadow-sm border transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
          <h3 className={`font-bold mb-3 ${isDarkMode ? 'text-gray-100' : 'text-gray-800'}`}>Upload Bukti Transfer</h3>
          
          <div className={`border-2 border-dashed rounded-xl px-4 py-6 flex flex-col items-center justify-center text-center transition-all relative ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-gray-300 hover:bg-gray-50'}`}>
            <input 
              type="file" 
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
              onChange={handleFileChange} 
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            {proofPreview ? (
              <div className="relative w-full h-48">
                <img src={proofPreview} alt="Preview" className="w-full h-full object-contain rounded-lg" />
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white font-bold opacity-0 hover:opacity-100 transition-opacity rounded-lg">
                  Ganti Foto
                </div>
              </div>
            ) : (
              <>
                <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-3 ${isDarkMode ? 'bg-sky-900/30 text-sky-400' : 'bg-sky-100 text-sky-600'}`}>
                  <Upload size={24} />
                </div>
                <p className={`text-sm font-bold ${isDarkMode ? 'text-gray-200' : 'text-gray-700'}`}>Klik untuk upload foto</p>
                <p className={`text-xs mt-1 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>JPG, PNG, WebP, HEIC/HEIF, atau AVIF · kirim langsung tanpa batas ukuran dari aplikasi</p>
              </>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Bottom Action */}
      <div className={`fixed bottom-20 left-0 right-0 z-30 flex justify-center pointer-events-none`}>
          <div className={`px-4 py-2 rounded-full shadow-2xl flex items-center gap-2 text-xs font-bold animate-bounce pointer-events-auto ${isDarkMode ? 'bg-slate-800 text-yellow-400 border border-slate-700' : 'bg-white text-orange-600 border border-orange-100'}`}>
              <Timer size={14}/>
              <span>Selesaikan dalam:</span>
              <span className="font-mono text-sm">{countdown}</span>
          </div>
      </div>

      {['waiting_payment', 'payment_rejected'].includes(orderData?.status) && (
      <div className={`fixed bottom-0 left-0 right-0 border-t p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-40 transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-100'}`}>
        <div className="max-w-3xl mx-auto">
          <button onClick={handleConfirmPayment} disabled={isUploading} className={`w-full py-3.5 rounded-xl font-bold text-white flex items-center justify-center gap-2 transition-all shadow-lg ${isUploading ? (isDarkMode ? 'bg-sky-800 cursor-wait' : 'bg-sky-400 cursor-wait') : (isDarkMode ? 'bg-sky-500 hover:bg-sky-600 shadow-none' : 'bg-sky-600 hover:bg-sky-700 shadow-sky-200')}`}>
            {isUploading ? <><Loader2 size={20} className="animate-spin" /> {paymentMethod === 'saldo' ? 'Memproses...' : 'Mengirim Bukti...'}</> : 
             paymentMethod === 'saldo' ? 'Bayar Sekarang' : 'Konfirmasi Pembayaran'
            }
          </button>
        </div>
      </div>
      )}

      {/* Modal Zoom QRIS */}
      {isZoomed && adminPaymentInfo?.qrisUrl && (
        <div className="fixed inset-0 bg-black/90 z-[60] flex items-center justify-center p-4" onClick={() => setIsZoomed(false)}>
          <button className="absolute top-4 right-4 text-white p-2"><X size={32} /></button>
          <img src={adminPaymentInfo.qrisUrl} alt="QRIS Fullscreen" className="max-w-full max-h-[80vh] rounded-lg shadow-2xl" />
        </div>
      )}
    </div>
  );
};

export default Payment;
