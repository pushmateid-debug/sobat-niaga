import React, { useState, useEffect, useRef, useLayoutEffect, memo, useMemo, useCallback } from 'react';
import { Heart, MessageCircle, Share2, Store, Search, X, Radio, Volume2, VolumeX, Play, UserPlus, Send, ArrowLeft, Users, Sparkles, ShoppingBag, ChevronRight, Check, Maximize2 } from 'lucide-react';
import Loader2 from '../components/LoadingIndicator';
import TrengdiIcon from '../components/TrengdiIcons';
import { useTheme } from '../context/ThemeContext';
import { dbFirestore, db, auth } from '../config/firebase';
import { collection, onSnapshot, query, orderBy, doc, updateDoc, increment, addDoc, serverTimestamp, setDoc, where, getDoc, writeBatch, arrayUnion, arrayRemove } from 'firebase/firestore';
import { ref, get, push } from 'firebase/database';
import Swal from 'sweetalert2';

const CommentSheet = ({ videoId, onClose, isDarkMode, focusCommentId }) => {
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState('');
  const [replyTarget, setReplyTarget] = useState(null);
  const [expandedReplies, setExpandedReplies] = useState({});
  const commentElementsRef = useRef({});
  const [isSending, setIsSubmitting] = useState(false);
  const scrollRef = useRef(null);
  const user = auth.currentUser;

  // Real-time Fetch Comments
  useEffect(() => {
    const q = query(
      collection(dbFirestore, 'niaga_reels', videoId, 'comments'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(q, (snap) => {
      try {
        const loadedComments = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setComments(loadedComments);
      } catch (err) {
        console.error("Error parsing comments:", err);
      }
    }, (error) => {
      console.error("Error listening to comments:", error);
      // Jika muncul error "The query requires an index", klik link yang ada di console browser!
    });
    
    return () => unsub();
  }, [videoId]);

  // Auto Scroll ke bawah tiap ada komen baru
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [comments]);

  useEffect(() => {
    if (!focusCommentId || !comments.length) return;
    const ancestors = new Set();
    let current = comments.find((comment) => comment.id === focusCommentId);
    while (current?.parentCommentId) {
      ancestors.add(current.parentCommentId);
      current = comments.find((comment) => comment.id === current.parentCommentId);
    }
    setExpandedReplies((previous) => ({ ...previous, ...Object.fromEntries([...ancestors].map((id) => [id, true])) }));
    const timer = setTimeout(() => commentElementsRef.current[focusCommentId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    return () => clearTimeout(timer);
  }, [comments, focusCommentId]);

  const handleSend = async (e) => {
    e.preventDefault();
    
    if (!user) {
      Swal.fire('Login Dulu', 'Kamu harus login untuk memberi komentar, Bro!', 'warning');
      return;
    }

    const commentText = newComment.trim();
    if (!commentText || isSending) return;

    setIsSubmitting(true);
    try {
      // 1. Simpan komentar ke sub-koleksi 'comments' di dalam dokumen video
      const savedComment = await addDoc(collection(dbFirestore, 'niaga_reels', videoId, 'comments'), {
        videoId: videoId, // Tambahin videoId sesuai request
        userId: user.uid,
        userName: user.displayName || 'User',
        userPhoto: user.photoURL || '', // Ini userProfile/foto
        text: commentText,
        replyToUserId: replyTarget?.userId || '',
        replyToUserName: replyTarget?.userName || '',
        parentCommentId: replyTarget?.commentId || '',
        createdAt: serverTimestamp()
      });

      if (replyTarget?.userId && replyTarget.userId !== user.uid) {
        try {
          await push(ref(db, 'notifications'), {
            recipientId: replyTarget.userId,
            userId: replyTarget.userId,
            type: 'comment-reply',
            title: 'Komentar dibalas',
            message: `${user.displayName || 'Seseorang'} membalas komentarmu di Niaga Video: ${commentText.slice(0, 140)}`,
            status: 'unread',
            createdAt: Date.now(),
            videoId,
            commentId: savedComment.id
          });
        } catch (notificationError) {
          console.warn('Komentar tersimpan, tetapi notifikasi balasan gagal dikirim:', notificationError);
        }
      }

      // 2. Update counter (Gunakan setDoc merge agar aman jika videoId adalah placeholder)
      const videoRef = doc(dbFirestore, 'niaga_reels', videoId);
      await setDoc(videoRef, {
        commentsCount: increment(1)
      }, { merge: true });

      // 3. Reset input field
      setNewComment('');
      setReplyTarget(null);
    } catch (err) { 
      console.error("Gagal kirim komentar:", err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Kirim',
        text: `Waduh, ada error: ${err.message}. Cek koneksi atau rules database lo, Bro!`,
      });
    }
    finally { setIsSubmitting(false); }
  };

  const repliesByParent = useMemo(() => comments.reduce((groups, comment) => {
    if (comment.parentCommentId) (groups[comment.parentCommentId] ||= []).push(comment);
    return groups;
  }, {}), [comments]);
  const rootComments = comments.filter((comment) => !comment.parentCommentId);
  const quickEmojis = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];
  const inputRef = useRef(null);
  const avatarUrl = user?.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(user?.displayName || 'U')}&background=0284c7&color=fff`;

  const renderComment = (c, isReply = false) => {
    const mentionMatch = c.text?.match(/^(@[^\s]+)(\s*)/);
    return <div key={c.id} ref={(element) => { commentElementsRef.current[c.id] = element; }} className={isReply ? `ml-9 border-l-2 pl-3 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}` : ''}>
      <div className="flex gap-3 animate-in slide-in-from-bottom-2">
        <div className="w-8 h-8 rounded-full overflow-hidden bg-gray-200 flex-shrink-0">
          <img src={c.userPhoto || `https://ui-avatars.com/api/?name=${encodeURIComponent(c.userName || 'U')}&background=random`} alt="" className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[11px] font-bold mb-0.5 ${isDarkMode ? 'text-slate-400' : 'text-gray-500'}`}>@{c.userName?.replace(/\s+/g, '').toLowerCase() || 'user'}</p>
            {user && c.userId !== user.uid && <button type="button" onClick={() => {
              const name = (c.userName || 'user').replace(/\s+/g, '').toLowerCase();
              setReplyTarget({ userId: c.userId, userName: c.userName || 'User', commentId: c.id });
              setNewComment((current) => current.startsWith('@') ? `@${name} ` : `@${name} ${current}`);
              inputRef.current?.focus();
            }} className={`text-[11px] font-semibold ${isDarkMode ? 'text-sky-400' : 'text-sky-600'}`}>Balas</button>}
          </div>
          <p className="text-xs leading-relaxed break-words">{mentionMatch ? <><span className="font-semibold text-sky-500">{mentionMatch[1]}</span>{mentionMatch[2]}{c.text.slice(mentionMatch[0].length)}</> : c.text}</p>
        </div>
      </div>
    </div>;
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`relative z-20 flex-1 w-full min-h-0 rounded-t-3xl flex flex-col shadow-2xl transition-colors animate-in slide-in-from-bottom-6 duration-200 ${isDarkMode ? 'bg-[#12161f] text-white' : 'bg-white text-slate-900'}`}
    >
      {/* Bar Kecil Atas */}
      <div className="w-10 h-1 bg-gray-400/50 rounded-full mx-auto mt-2.5 mb-1.5 shrink-0"></div>

      <div className={`flex items-center justify-between px-5 py-2 border-b shrink-0 ${isDarkMode ? 'border-slate-800' : 'border-gray-100'}`}>
        <h3 className="font-bold text-sm">Komentar ({comments.length})</h3>
        <button type="button" onClick={onClose} aria-label="Tutup komentar" className="p-1 hover:bg-gray-500/10 rounded-full"><X size={20}/></button>
      </div>

      {/* List Komentar */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-4 scroll-smooth">
        {rootComments.map((rootComment) => {
          const allReplies = [];
          const collectReplies = (parentId) => (repliesByParent[parentId] || []).forEach((reply) => {
            allReplies.push(reply);
            collectReplies(reply.id);
          });
          collectReplies(rootComment.id);
          const visibleReplies = expandedReplies[rootComment.id] ? allReplies : allReplies.slice(0, 1);
          return <div key={rootComment.id} className="space-y-3">
            {renderComment(rootComment)}
            {visibleReplies.map((reply) => renderComment(reply, true))}
            {allReplies.length > 1 && <button type="button" onClick={() => setExpandedReplies((previous) => ({ ...previous, [rootComment.id]: !previous[rootComment.id] }))} className={`ml-11 text-[11px] font-bold ${isDarkMode ? 'text-sky-400' : 'text-sky-600'}`}>
              {expandedReplies[rootComment.id] ? 'Sembunyikan balasan' : `Lihat ${allReplies.length - 1} balasan lainnya`}
            </button>}
          </div>;
        })}
        {comments.length === 0 && (
          <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center px-6">
            <MessageCircle size={40} className={`mb-2.5 ${isDarkMode ? 'text-slate-600' : 'text-slate-300'}`} />
            <p className={`text-sm font-bold ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>Jadilah komentar pertama untuk video ini</p>
            <p className={`text-xs mt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Tulis pendapat atau pertanyaanmu di bawah.</p>
          </div>
        )}
      </div>

      {/* Quick Emoji Bar (di atas kolom ketik) */}
      <div className={`flex items-center justify-between px-4 py-2 border-t shrink-0 ${isDarkMode ? 'border-slate-800 bg-[#12161f]' : 'border-gray-100 bg-white'}`}>
        {quickEmojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              setNewComment((prev) => prev + emoji);
              inputRef.current?.focus();
            }}
            className="text-xl leading-none p-1 rounded-lg hover:bg-slate-500/10 active:scale-125 transition-transform"
          >
            {emoji}
          </button>
        ))}
      </div>

      {/* Input Field (Sticky di atas keyboard) */}
      <form onSubmit={handleSend} className={`px-4 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] flex gap-2.5 items-center shrink-0 ${isDarkMode ? 'bg-[#12161f]' : 'bg-white'}`}>
        <img src={avatarUrl} alt="Profil" className="w-8 h-8 rounded-full object-cover shrink-0 border border-white/10" />
        <input
          ref={inputRef}
          value={newComment}
          onChange={e => setNewComment(e.target.value)}
          placeholder="Apa pendapat Anda tentang ini?"
          className={`flex-1 py-2.5 px-4 rounded-full text-xs outline-none border transition-all ${isDarkMode ? 'bg-slate-800/90 border-slate-700 text-white placeholder:text-slate-400 focus:border-sky-500' : 'bg-gray-100 border-gray-200 text-slate-900 placeholder:text-gray-400 focus:border-sky-500'}`}
        />
        {newComment.trim() && (
          <button
            type="submit"
            disabled={isSending}
            aria-label="Kirim komentar"
            className="p-2.5 bg-sky-600 text-white rounded-full active:scale-90 transition-transform disabled:opacity-50 shrink-0"
          >
            {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16}/>}
          </button>
        )}
      </form>
    </div>
  );
};

const NiagaLiveViewer = ({ stream, onClose }) => {
  const videoRef = useRef(null);
  const peerRef = useRef(null);
  const viewerRef = useRef(null);
  const unsubscribersRef = useRef([]);
  const [connecting, setConnecting] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const queuedCandidates = [];
    let remoteReady = false;
    peerRef.current = pc;
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (event) => {
      if (videoRef.current && event.streams[0]) videoRef.current.srcObject = event.streams[0];
    };
    const connect = async () => {
      if (!auth.currentUser) throw new Error('Login dulu untuk menonton live.');
      const streamRef = doc(dbFirestore, 'live_streams', stream.id);
      const candidateRef = collection(streamRef, 'viewers');
      const viewerDoc = doc(candidateRef);
      viewerRef.current = viewerDoc;
      const callerCandidates = collection(viewerDoc, 'callerCandidates');
      const calleeCandidates = collection(viewerDoc, 'calleeCandidates');
      const queuedCallerCandidates = [];
      let viewerDocReady = false;
      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const candidate = event.candidate.toJSON();
        if (viewerDocReady) addDoc(callerCandidates, candidate).catch((candidateError) => setError(candidateError.message));
        else queuedCallerCandidates.push(candidate);
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') setConnecting(false);
        if (['failed', 'disconnected'].includes(pc.connectionState)) setError('Koneksi video terputus. Coba gabung lagi atau gunakan jaringan lain.');
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await setDoc(viewerDoc, {
        userId: auth.currentUser.uid,
        userName: auth.currentUser.displayName || 'Penonton',
        status: 'waiting',
        offer: { type: offer.type, sdp: offer.sdp },
        createdAt: serverTimestamp()
      });
      viewerDocReady = true;
      await Promise.all(queuedCallerCandidates.splice(0).map((candidate) => addDoc(callerCandidates, candidate)));
      unsubscribersRef.current.push(onSnapshot(viewerDoc, async (snapshot) => {
        const data = snapshot.data();
        if (!snapshot.exists() || !data) return;
        if (data.status === 'full') setError('Live sedang penuh. Maksimal dua penonton untuk uji coba ini.');
        if (data.status === 'ended') setError('Siaran sudah berakhir.');
        if (data.answer && !pc.currentRemoteDescription) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          remoteReady = true;
          await Promise.all(queuedCandidates.splice(0).map((candidate) => pc.addIceCandidate(candidate)));
        }
      }));
      unsubscribersRef.current.push(onSnapshot(calleeCandidates, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const candidate = new RTCIceCandidate(change.doc.data());
            if (remoteReady) pc.addIceCandidate(candidate).catch(console.error);
            else queuedCandidates.push(candidate);
          }
        });
      }));
    };
    connect().catch((connectError) => {
      console.error('Gagal bergabung live:', connectError);
      if (!cancelled) {
        setConnecting(false);
        setError(connectError.code === 'permission-denied'
          ? 'Akses live ditolak oleh aturan Firestore. Aturan live perlu dipublikasikan dulu.'
          : connectError.message || 'Tidak bisa bergabung ke live.');
      }
    });
    return () => {
      cancelled = true;
      unsubscribersRef.current.forEach((unsub) => unsub());
      unsubscribersRef.current = [];
      peerRef.current?.close();
      const currentViewerRef = viewerRef.current;
      if (currentViewerRef) updateDoc(currentViewerRef, { status: 'left' }).catch(() => {});
    };
  }, [stream.id]);

  const leave = async () => {
    if (viewerRef.current) {
      try { await updateDoc(viewerRef.current, { status: 'left', leftAt: serverTimestamp() }); } catch (_) {}
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[300] bg-black/95 flex flex-col items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl flex items-center justify-between text-white py-3">
        <div><p className="font-black">{stream.sellerName} <span className="ml-2 bg-red-600 px-2 py-0.5 rounded text-[10px]">LIVE</span></p><p className="text-xs text-white/60">{stream.description || 'Siaran langsung toko'}</p></div>
        <button onClick={leave} className="p-2 rounded-full bg-white/10" aria-label="Keluar dari live"><X size={22}/></button>
      </div>
      <div className="relative w-full max-w-4xl aspect-video bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center">
        <video ref={videoRef} autoPlay playsInline controls className="w-full h-full object-contain" />
        {connecting && !error && <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-white"><Loader2 className="animate-spin"/><p className="text-sm">Menghubungkan ke siaran…</p></div>}
        {error && <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75 text-white p-6 text-center"><Radio size={32} className="text-red-500"/><p className="text-sm">{error}</p><button onClick={leave} className="rounded-lg bg-white px-5 py-2 text-sm font-bold text-black">Tutup</button></div>}
      </div>
      <p className="max-w-4xl w-full text-left text-xs text-white/50 mt-3">Mode uji langsung antar-browser. Jika perangkat/jaringan tidak dapat terhubung langsung, video mungkin tidak tampil.</p>
    </div>
  );
};

const NiagaLiveCard = ({ stream, onProfileClick, onStoreClick }) => {
  const [joining, setJoining] = useState(false);
  return (
    <div className="h-screen w-screen video-slide relative bg-slate-900 flex items-center justify-center overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60 z-0"></div>
      
      <div className="flex flex-col items-center justify-center z-10 text-white text-center px-10">
        <div className="relative mb-4">
          <div className="w-24 h-24 rounded-full border-4 border-red-500 p-1 animate-pulse">
            <img src={`https://ui-avatars.com/api/?name=${stream.sellerName}&background=random`} className="w-full h-full object-cover rounded-full" alt="" />
          </div>
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 bg-red-600 text-white text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-tighter">LIVE</span>
        </div>
        <h2 className="text-2xl font-black uppercase tracking-tighter mb-2">{stream.sellerName} Sedang Live!</h2>
        <p className="text-white/70 text-sm mb-8">{stream.description || 'Yuk gabung sekarang dan serbu promonya!'}</p>
        <button onClick={() => setJoining(true)} className="px-10 py-3 bg-white text-black font-black rounded-full hover:scale-105 transition-transform active:scale-95">GABUNG LIVE</button>
      </div>
      {joining && <NiagaLiveViewer stream={stream} onClose={() => setJoining(false)} />}

      {/* Live Stats Overlay */}
      <div className="absolute top-24 left-4 z-10 flex items-center gap-2">
        <div className="bg-red-600 text-white text-[10px] font-black px-2 py-1 rounded flex items-center gap-1">
          <Radio size={12} className="animate-pulse" /> LIVE
        </div>
        <div className="bg-black/40 backdrop-blur-md text-white text-[10px] font-bold px-2 py-1 rounded flex items-center gap-1">
          <Users size={12} /> {stream.viewers || 0}
        </div>
      </div>
    </div>
  );
};

const TaggedProductSheet = ({ productIds, onClose, isDarkMode, onProductClick }) => {
  const [taggedProducts, setTaggedProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDetails = async () => {
      if (!productIds || productIds.length === 0) {
        setLoading(false);
        return;
      }
      try {
        const results = [];
        for (const id of productIds) {
          const snap = await get(ref(db, `products/${id}`));
          if (snap.exists()) {
            results.push({ id, ...snap.val() });
          }
        }
        setTaggedProducts(results);
      } catch (err) {
        console.error("Gagal ambil detail produk:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchDetails();
  }, [productIds]);

  return (
    <div className="absolute inset-0 z-[210] flex flex-col justify-end animate-in fade-in duration-200">
      <div className="absolute inset-0 bg-black/40" onClick={onClose}></div>
      <div className={`relative w-full h-[50vh] rounded-t-3xl flex flex-col shadow-2xl transition-colors ${isDarkMode ? 'bg-slate-900' : 'bg-white'}`}>
        <div className="w-12 h-1.5 bg-gray-300 rounded-full mx-auto mt-3 mb-2 opacity-50"></div>
        <div className="flex items-center justify-between px-5 py-2 border-b dark:border-slate-800">
          <h3 className="font-bold text-sm flex items-center gap-2 text-yellow-600"><span>🛍️</span> Produk Dalam Video</h3>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full"><X size={20}/></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="h-full flex items-center justify-center"><Loader2 className="animate-spin text-sky-500" /></div>
          ) : taggedProducts.map(p => (
            <div 
              key={p.id} 
              onClick={() => onProductClick(p)}
              className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer hover:scale-[1.02] transition-all ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-gray-50 border-gray-100'}`}
            >
              <img src={p.mediaUrl || p.image} className="w-16 h-16 rounded-xl object-cover" alt="" />
              <div className="flex-1">
                <h4 className="font-bold text-sm line-clamp-1">{p.name}</h4>
                <p className="text-sky-600 font-bold text-sm">Rp {parseInt(p.price).toLocaleString('id-ID')}</p>
              </div>
              <ChevronRight size={18} className="text-gray-400" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const VideoItem = memo(({ video, onProfileClick, onStoreClick, onProductClick, isGlobalMuted, setIsGlobalMuted, hasInteracted, setHasInteracted, isFollowing, onCommentOpenChange, commentTarget }) => {
  const videoRef = useRef(null);
  const touchStartYRef = useRef(null);
  const didSwipeRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [showHeartAnim, setShowHeartAnim] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [isCommentOpen, setIsCommentOpen] = useState(false);
  useEffect(() => {
    onCommentOpenChange?.(isCommentOpen);
  }, [isCommentOpen, onCommentOpenChange]);
  const [isProductSheetOpen, setIsProductSheetOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const { theme } = useTheme();

  useEffect(() => {
    if (commentTarget?.videoId === video.id) setIsCommentOpen(true);
  }, [commentTarget?.videoId, video.id]);

  // Sinkronkan refs untuk menghindari stale closure di Intersection Observer
  const isGlobalMutedRef = useRef(isGlobalMuted);
  const hasInteractedRef = useRef(hasInteracted);
  useEffect(() => {
    isGlobalMutedRef.current = isGlobalMuted;
    hasInteractedRef.current = hasInteracted;
  }, [isGlobalMuted, hasInteracted]);

  // 1. FORCE SYNC: Pastikan properti DOM .muted selalu sinkron dengan Global State
  // Ini solusi ampuh buat ngilangin bug 'Ghost Muted'
  useEffect(() => {
    if (videoRef.current) {
      // 🛡️ ANTI-TABRAKAN SUARA: Video hanya boleh un-mute jika Global un-mute DAN video sedang terlihat di layar
      const targetMuteStatus = isGlobalMuted || !isVisible;
      videoRef.current.muted = targetMuteStatus;
      
      if (!targetMuteStatus && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    }
  }, [isGlobalMuted, isVisible]);

  // Menangani pemutaran video menggunakan Intersection Observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(async (entry) => {
          setIsVisible(entry.isIntersecting);
          if (entry.isIntersecting && videoRef.current) {
            try {
              videoRef.current.muted = isGlobalMutedRef.current;
              await videoRef.current.play();
            } catch (err) {
              // Autoplay error umum terjadi jika koneksi lambat, ditangani ulang di onCanPlay
            }
          } else if (videoRef.current) {
            videoRef.current.pause();
          }
        });
      },
      { threshold: 0.55 }
    );

    if (videoRef.current) observer.observe(videoRef.current);
    return () => observer.disconnect();
  }, [video.videoUrl]);

  const handleLoadedMetadata = useCallback((e) => {
    const { videoWidth, videoHeight } = e.currentTarget;
    if (videoWidth && videoHeight) {
      setIsLandscape(videoWidth > videoHeight);
    }
  }, []);

  const handleCanPlay = useCallback(() => {
    if (isVisible && videoRef.current && videoRef.current.paused) {
      videoRef.current.muted = isGlobalMutedRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isVisible]);

  const handleFullscreen = useCallback((e) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el) return;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen();
  }, []);

  const togglePlayMute = useCallback(async () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else { 
        // Safety check: Jangan paksa putar kalau source bermasalah
        if (!video?.videoUrl) {
          console.warn("Gagal putar: URL video kosong.");
          return;
        }
        try {
          // Paksa sinkron properti sebelum play
          videoRef.current.muted = isGlobalMuted;
          await videoRef.current.play(); 
          
          // Jika user klik Play, ini adalah Interaksi!
          if (isGlobalMuted) {
            setIsGlobalMuted(false);
            setHasInteracted(true);
          }
          
        } catch (error) {
          console.warn("Pemutaran terinterupsi:", error.message);
        }
      }
    }
  }, [isPlaying, isGlobalMuted, setIsGlobalMuted, setHasInteracted]);

  const handleFollowVideo = useCallback(async (e) => {
    if (e) e.stopPropagation();
    const currentUser = auth.currentUser;
    
    if (!currentUser) {
      return Swal.fire('Login Dulu', 'Silakan login untuk mengikuti seller ini, Bro!', 'warning');
    }
    
    if (!video?.userId || currentUser.uid === video.userId || followLoading) return;

    setFollowLoading(true);
    const batch = writeBatch(dbFirestore);
    const targetUserRef = doc(dbFirestore, 'users', video.userId);
    const currentUserRef = doc(dbFirestore, 'users', currentUser.uid);

    try {
      if (isFollowing) {
        batch.set(targetUserRef, {
          followersList: arrayRemove(currentUser.uid),
          followersCount: increment(-1)
        }, { merge: true });
        batch.set(currentUserRef, {
          followingList: arrayRemove(video.userId),
          followingCount: increment(-1)
        }, { merge: true });
      } else {
        batch.set(targetUserRef, {
          followersList: arrayUnion(currentUser.uid),
          followersCount: increment(1)
        }, { merge: true });
        batch.set(currentUserRef, {
          followingList: arrayUnion(video.userId),
          followingCount: increment(1)
        }, { merge: true });
      }
      await batch.commit();
      // UI akan terupdate otomatis via props isFollowing dari parent listener
      console.log("Firebase Follow/Unfollow Video Success");
    } catch (err) {
      // DEBUG LOG: Cek di console log browser buat liat penyakitnya
      console.error("DEBUG_VIDEO_FOLLOW_ERROR:", {
        code: err.code,
        message: err.message,
        path: `users/${video.userId}`
      });

      let errorTitle = 'Gagal';
      let errorText = 'Ada masalah pas mau follow nih, Bro. Cek koneksi ya!';

      if (err.code === 'permission-denied') {
        errorTitle = 'Izin Ditolak';
        errorText = 'Firestore Rules menolak akses. Pastikan lo udah allow write di koleksi "users".';
      }

      Swal.fire(errorTitle, errorText, 'error');
    } finally {
      setFollowLoading(false);
    }
  }, [video?.userId, isFollowing, followLoading]);

  const handleLike = async (e) => {
    e.stopPropagation();
    const newLikeStatus = !isLiked;
    setIsLiked(newLikeStatus);
    
    if (newLikeStatus) {
      setShowHeartAnim(true);
      setTimeout(() => setShowHeartAnim(null), 1000);
    }

    try {
      const videoRef = doc(dbFirestore, 'niaga_reels', video.id);
      await updateDoc(videoRef, {
        likes: increment(newLikeStatus ? 1 : -1)
      });
    } catch (error) {
      console.error("Gagal update like:", error);
    }
  };

  const handleShare = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(window.location.href);
    Swal.fire({
      icon: 'success',
      title: 'Link Video Disalin!',
      toast: true,
      position: 'top',
      showConfirmButton: false,
      timer: 1500
    });
  };

  const handleVideoError = (e) => {
    console.error(`Video ID ${video.id} Error:`, e.target.error);
    console.warn(`Tips:
    1. Matikan 'Tracking Prevention' (Incognito Mode biasanya lebih ketat).
    2. Pastikan koneksi internet stabil (detected slow network).
    3. Gunakan URL Cloudinary yang sudah diproses (q_auto,f_auto).
    4. Link video saat ini: ${video.videoUrl}
    `);
  };

  return (
    <div
      data-video-id={video.id}
      className={`h-[100dvh] w-screen video-slide relative bg-black flex flex-col overflow-hidden ${isCommentOpen ? 'justify-start pt-2' : 'items-center justify-center'}`}
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
        didSwipeRef.current = false;
      }}
      onTouchMove={(e) => {
        if (touchStartYRef.current !== null && e.touches?.[0]) {
          if (Math.abs(e.touches[0].clientY - touchStartYRef.current) > 10) {
            didSwipeRef.current = true;
          }
        }
      }}
      onClick={() => {
        if (didSwipeRef.current) {
          didSwipeRef.current = false;
          return;
        }
        if (isCommentOpen) {
          setIsCommentOpen(false);
          return;
        }
        togglePlayMute();
      }}
    >
      <div className={isCommentOpen ? 'relative h-[34dvh] w-full shrink-0 flex items-center justify-center px-4 pb-2' : 'contents'}>
        <video 
          ref={videoRef}
          src={video.videoUrl} 
          className={isCommentOpen
            ? (isLandscape ? 'max-h-full w-auto max-w-full rounded-2xl object-contain shadow-2xl cursor-pointer' : 'h-full w-auto max-w-[56vw] rounded-2xl object-cover shadow-2xl cursor-pointer')
            : (isLandscape ? 'w-full max-h-[68dvh] object-contain bg-black' : 'absolute inset-0 w-full h-full object-cover')}
          loop
          muted={isGlobalMuted}
          playsInline
          autoPlay
          onLoadedMetadata={handleLoadedMetadata}
          onCanPlay={handleCanPlay}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={handleVideoError}
          onEnded={() => { if(videoRef.current) videoRef.current.play(); }}
        />
        {isCommentOpen && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const nextMuteState = !isGlobalMuted;
              setIsGlobalMuted(nextMuteState);
              if (videoRef.current) videoRef.current.muted = nextMuteState;
              setHasInteracted(true);
            }}
            aria-label={isGlobalMuted ? 'Aktifkan suara' : 'Bisukan suara'}
            className="absolute bottom-3 right-5 z-10 p-1.5 rounded-full bg-black/50 text-white"
          >
            {isGlobalMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        )}
      </div>

      {!isCommentOpen && isLandscape && (
        <button
          type="button"
          onClick={handleFullscreen}
          className="relative z-10 mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 active:scale-95"
        >
          <Maximize2 size={13} /> Layar penuh
        </button>
      )}

      {/* Status Indicators Overlay (hanya saat full screen) */}
      {!isCommentOpen && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {!isPlaying && <Play size={64} className="text-white opacity-50" />}
          {showHeartAnim && <Heart size={100} className="text-red-500 fill-red-500 animate-ping opacity-75" />}
        </div>
      )}

      {/* Bottom Sheet Komentar (Instagram Reels style) */}
      {isCommentOpen && <CommentSheet videoId={video.id} onClose={() => setIsCommentOpen(false)} isDarkMode={theme === 'dark'} focusCommentId={commentTarget?.videoId === video.id ? commentTarget.commentId : null} />}

      {/* Keranjang Kuning (Rounded Shopping Bag - Modern Style) */}
      {!isCommentOpen && video.taggedProducts && video.taggedProducts.length > 0 && (
        <button 
          onClick={(e) => { e.stopPropagation(); setIsProductSheetOpen(true); }}
          className="absolute left-4 bottom-44 z-10 w-11 h-11 bg-[#FFD700] backdrop-blur-sm rounded-full shadow-xl flex items-center justify-center border-2 border-white/20 active:scale-95 transition-all"
        >
          <span className="text-2xl drop-shadow-sm">🛍️</span>
          {video.taggedProducts.length > 1 && (
            <div className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-black w-5 h-5 flex items-center justify-center rounded-full border-2 border-white shadow-md animate-in zoom-in duration-300">
              {video.taggedProducts.length}
            </div>
          )}
        </button>
      )}

      {/* Bottom Sheet Produk */}
      {isProductSheetOpen && (
        <TaggedProductSheet 
          productIds={video.taggedProducts} 
          onClose={() => setIsProductSheetOpen(false)} 
          isDarkMode={theme === 'dark'}
          onProductClick={onProductClick}
        />
      )}

      {/* Side Action Buttons (Kanan) */}
      {!isCommentOpen && (
        <div className="absolute right-3.5 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] flex flex-col items-center gap-5 z-10 animate-in fade-in slide-in-from-right-4 duration-500">
          <button onClick={handleLike} aria-label="Suka" className="flex flex-col items-center gap-1 group text-white transition-transform active:scale-125">
            <TrengdiIcon name="videoLike" size={30} className={`drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${isLiked ? 'text-red-500' : 'text-white'}`} />
            <span className="text-white text-xs font-bold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{(video.likes || 0).toLocaleString()}</span>
          </button>
          <button onClick={(e) => { e.stopPropagation(); setIsCommentOpen(true); }} aria-label="Komentar" className="flex flex-col items-center gap-1 text-white transition-transform active:scale-110">
            <TrengdiIcon name="videoComment" size={30} className="text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
            <span className="text-white text-xs font-bold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{video.commentsCount || video.comments || '0'}</span>
          </button>
          <button onClick={handleShare} aria-label="Bagikan" className="flex flex-col items-center gap-1 text-white transition-transform active:scale-110">
            <TrengdiIcon name="videoShare" size={30} className="text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
            <span className="text-white text-xs font-bold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{video.shares || '0'}</span>
          </button>
          <button onClick={(e) => { e.stopPropagation(); onStoreClick(video.userId); }} aria-label="Kunjungi Toko" className="flex flex-col items-center gap-1 text-white transition-transform active:scale-110">
            <TrengdiIcon name="store" size={28} className="text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
            <span className="text-[11px] text-white font-extrabold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">Toko</span>
          </button>
        </div>
      )}

      {/* Video Info Section (Kiri Bawah) */}
      {!isCommentOpen && (
        <div className="absolute left-4 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 max-w-[74%] pointer-events-none animate-in fade-in slide-in-from-left-4 duration-500">
          <div 
            className="flex items-center gap-2.5 mb-2 pointer-events-auto cursor-pointer"
            onClick={(e) => { e.stopPropagation(); onProfileClick(video.userId); }}
          >
            <div className="w-10 h-10 rounded-full border-2 border-white overflow-hidden shadow-xl shrink-0">
              <img src={`https://ui-avatars.com/api/?name=${encodeURIComponent(video.sellerName || 'S')}&background=random`} alt="" className="w-full h-full object-cover" />
            </div>
            <h3 className="text-white font-bold text-sm truncate drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">@{String(video.sellerName || 'seller').replace(/\s+/g, '').toLowerCase()}</h3>
            
            {auth.currentUser?.uid !== video.userId && (
              <button 
                onClick={handleFollowVideo}
                disabled={followLoading}
                className={`px-3 py-1 rounded-lg text-[10px] font-bold transition-all duration-300 border flex items-center gap-1 active:scale-90 ${
                  isFollowing 
                    ? 'bg-white text-gray-500 border-gray-300' 
                    : 'bg-blue-600 text-white border-blue-500 shadow-lg shadow-blue-600/20'
                } ${followLoading ? 'opacity-70 cursor-wait' : ''}`}
              >
                {followLoading ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : isFollowing ? (
                  <><Check size={12}/> Mengikuti</>
                ) : (
                  <><UserPlus size={12}/> Ikuti</>
                )}
              </button>
            )}
          </div>
          <p className="text-white text-sm line-clamp-3 leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,1)] font-medium">
            {video.description}
          </p>
        </div>
      )}

      {/* Mute/Unmute Label Overlay */}
      {!isCommentOpen && (
        <button 
          onClick={(e) => { 
            e.stopPropagation(); 
            const nextMuteState = !isGlobalMuted;
            setIsGlobalMuted(nextMuteState); 
            if (videoRef.current) videoRef.current.muted = nextMuteState;
            setHasInteracted(true); 
          }}
          aria-label={isGlobalMuted ? 'Aktifkan suara' : 'Bisukan suara'}
          className="absolute top-24 right-4 z-10 p-1 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] active:scale-90 transition-all"
        >
          {isGlobalMuted ? <VolumeX size={22} /> : <Volume2 size={22} />}
        </button>
      )}
    </div>
  );
});

const NiagaVideo = ({ onBack, onProfileClick, onStoreClick, onProductClick, initialVideos = null, initialIndex = 0, commentTarget = null }) => {
  const [activeTab, setActiveTab] = useState('foryou'); // 'foryou' | 'reels' | 'live'
  const [videos, setVideos] = useState(initialVideos || []);
  const [liveStreams, setLiveStreams] = useState([]);
  const [loading, setLoading] = useState(!initialVideos);
  const [followingList, setFollowingList] = useState([]);
  const [isGlobalMuted, setIsGlobalMuted] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(true); // Klik icon video dari home sudah termasuk interaksi user
  const [anyCommentOpen, setAnyCommentOpen] = useState(false);

  // Algoritma Campuran: Merge Video & Live untuk Tab "Untuk Anda"
  const forYouFeed = useMemo(() => {
    // Guard Clause: Pastikan data adalah array sebelum di-map
    if (!Array.isArray(videos) || !Array.isArray(liveStreams)) return [];

    const combined = [
      ...videos.map(v => ({ ...v, type: 'video' })),
      ...liveStreams.map(l => ({ ...l, type: 'live' }))
    ];
    
    // FIX: Hapus Math.random dari sort karena bisa menyebabkan Infinite Loop/Crash di beberapa browser HP
    return combined.sort((a, b) => {
      const timeA = a.timestamp?.seconds || 0;
      const timeB = b.timestamp?.seconds || 0;
      return timeB - timeA; 
    });
  }, [videos, liveStreams]);

  const handleGlobalInteraction = () => {
    if (!hasInteracted) setHasInteracted(true);
  };

  const videoContainerRef = useRef(null);

  useEffect(() => {
    if (!commentTarget?.videoId || loading) return;
    setActiveTab('foryou');
    const timer = setTimeout(() => {
      videoContainerRef.current?.querySelector(`[data-video-id="${commentTarget.videoId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
    return () => clearTimeout(timer);
  }, [commentTarget?.videoId, loading, forYouFeed]);

  // Fetch Videos from Firestore secara Real-time
  useEffect(() => {
    const currentUid = auth.currentUser?.uid;
    let unsubFollowing = () => {};

    // 0. Listen to current user's following list (Global Source of Truth)
    // FIX: Listener ini harus selalu aktif & dibersihkan dengan benar di HP
    if (currentUid) {
      const userRef = doc(dbFirestore, 'users', currentUid);
      unsubFollowing = onSnapshot(userRef, (docSnap) => {
        try {
          if (docSnap.exists()) {
            setFollowingList(docSnap.data().followingList || []);
          }
        } catch (err) {
          console.error("Error setting following list:", err);
        }
      }, (err) => console.error("Gagal listen following list:", err));
    }

    // Jika initialVideos ada, skip fetch video tapi tetep return cleanup buat listener di atas
    if (initialVideos) {
      return () => unsubFollowing();
    }

    // 1. Fetch Niaga Reels (Video)
    const q = query(collection(dbFirestore, 'niaga_reels'), orderBy('timestamp', 'desc'));
    const unsubVideos = onSnapshot(q, (snapshot) => {
      const videoData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setVideos(videoData);
      setLoading(false);
    }, (error) => { 
      console.error("Gagal ambil video:", error); 
      setLoading(false); 
    });

    // 2. Fetch Live Streams (Hanya yang statusnya 'live')
    const qLive = query(collection(dbFirestore, 'live_streams'), where('status', '==', 'live'));
    const unsubLive = onSnapshot(qLive, (snapshot) => {
      const liveData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLiveStreams(liveData);
    }, (error) => {
      if (error.code === 'permission-denied') {
        console.warn("Firestore Rules Error: Akses ke 'live_streams' ditolak. Cek tab Rules di Firestore Console!");
      } else {
        console.error("Gagal ambil live streams:", error);
      }
    });

    return () => {
      unsubVideos();
      unsubLive();
      unsubFollowing();
    };
  }, [initialVideos]);

  // Auto Scroll ke index yang diklik dari profil
  useLayoutEffect(() => {
    if (initialIndex > 0 && videoContainerRef.current) {
      // Beri sedikit delay agar DOM siap
      const timer = setTimeout(() => {
        if (videoContainerRef.current) {
          videoContainerRef.current.scrollTop = initialIndex * videoContainerRef.current.clientHeight;
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [initialIndex, videos]);

  return (
    <div 
      onClick={handleGlobalInteraction}
      onScroll={handleGlobalInteraction}
      className={`fixed inset-0 ${anyCommentOpen ? "z-[300]" : "z-[150]"} bg-black overflow-hidden flex flex-col w-screen h-[100dvh]`}
    >
      {/* CSS Khusus untuk Snap Scrolling & Hidden Bar */}
      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .video-container { scroll-snap-type: y mandatory; height: 100dvh; width: 100vw; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch; }
        .video-slide { scroll-snap-align: start; scroll-snap-stop: always; height: 100dvh; width: 100vw; }
      `}</style>

      {/* User Interaction Bridge Overlay */}
      {!hasInteracted && !initialVideos && (
        <div 
          onClick={() => { 
            // Sekali klik di awal, buka 'pintu' audio buat semua video
            setIsGlobalMuted(false); 
            setHasInteracted(true); 
            // Berikan sedikit feedback suara biar user tau audio sudah aktif
            console.debug("Audio gate opened by user interaction.");
          }}
          className="absolute inset-0 z-[250] bg-transparent cursor-pointer"
        />
      )}

      {/* Transparent Header Over Video */}
      {!anyCommentOpen && <div className="absolute top-0 left-0 right-0 z-50 flex items-center justify-between px-6 pt-12 pb-10 bg-gradient-to-b from-black/80 to-transparent pointer-events-none">
        {!initialVideos ? (
          <div className="flex items-center gap-5 pointer-events-auto">
            <button onClick={() => setActiveTab('foryou')} className={`text-sm font-black transition-all ${activeTab === 'foryou' ? 'text-white border-b-2 border-white' : 'text-white/50'}`}>
              Untuk Anda
            </button>
            <button onClick={() => setActiveTab('reels')} className={`text-sm font-black transition-all ${activeTab === 'reels' ? 'text-white border-b-2 border-white' : 'text-white/50'}`}>
              Video
            </button>
            <button onClick={() => setActiveTab('live')} className={`text-lg font-bold transition-all ${activeTab === 'live' ? 'text-white border-b-2 border-white' : 'text-white/50'}`}>
              LIVE
            </button>
          </div>
        ) : (
          <div className="pointer-events-auto"><button onClick={onBack} className="text-white p-2 bg-black/20 backdrop-blur-md rounded-full"><ArrowLeft size={24}/></button></div>
        )}
        <div className="flex items-center gap-5 text-white pointer-events-auto">
          {!initialVideos && <Search size={24} className="cursor-pointer" />}
          <X size={28} className="cursor-pointer" onClick={onBack} />
        </div>
      </div>}

      {/* Video Content with Snap Scroll */}
      <div ref={videoContainerRef} className="flex-1 w-full overflow-y-scroll video-container no-scrollbar">
        {loading ? (
          <div className="h-full w-full flex items-center justify-center bg-black">
            <Loader2 size={40} className="text-sky-500 animate-spin" />
          </div>
        ) : activeTab === 'foryou' ? (
          forYouFeed && forYouFeed.length > 0 ? (
            forYouFeed.map((item, index) => (
              item.type === 'live' ? (
                <NiagaLiveCard key={item.id} stream={item} onProfileClick={onProfileClick} onStoreClick={onStoreClick} />
              ) : (
                <VideoItem 
                  key={item?.id || index} 
                  video={item} 
                  onProfileClick={onProfileClick} 
                  onStoreClick={onStoreClick}
                  onProductClick={onProductClick}
                  isGlobalMuted={isGlobalMuted}
                  setIsGlobalMuted={setIsGlobalMuted}
                  hasInteracted={hasInteracted}
                  setHasInteracted={setHasInteracted}
                  isFollowing={Array.isArray(followingList) && item.userId ? followingList.includes(item.userId) : false}
                  onCommentOpenChange={setAnyCommentOpen}
                  commentTarget={commentTarget}
                />
              )
            ))
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center text-white bg-black px-10 text-center">
              <p className="text-white/60 text-sm mt-2">Belum ada konten nih, Bro!</p>
            </div>
          )
        ) : activeTab === 'reels' ? (
          videos && videos.length > 0 ? (
            videos.map((video, index) => (
              <VideoItem 
                key={video?.id || index} 
                video={video} 
                onProfileClick={onProfileClick} 
                onStoreClick={onStoreClick} 
                onProductClick={onProductClick}
                isGlobalMuted={isGlobalMuted} 
                setIsGlobalMuted={setIsGlobalMuted} 
                hasInteracted={hasInteracted} 
                setHasInteracted={setHasInteracted} 
                isFollowing={Array.isArray(followingList) && video.userId ? followingList.includes(video.userId) : false}
                onCommentOpenChange={setAnyCommentOpen}
                commentTarget={commentTarget}
              />
            ))
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center text-white bg-black px-10 text-center">
              <p className="text-white/60 text-sm mt-2">Belum ada video nih, yuk jadi yang pertama upload!</p>
              <button onClick={onBack} className="mt-8 px-8 py-3 bg-white text-black font-black rounded-full text-sm">Kembali Ke Home</button>
            </div>
          )
        ) : (
          liveStreams.length > 0 ? (
            liveStreams.map((stream) => (
              <NiagaLiveCard key={stream.id} stream={stream} onProfileClick={onProfileClick} onStoreClick={onStoreClick} />
            ))
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center text-white bg-slate-900 px-10 text-center">
              <Radio size={64} className="mb-4 text-red-500" />
              <h2 className="text-2xl font-black italic uppercase tracking-tighter">Live Shopping 📡</h2>
              <p className="text-white/60 text-sm mt-2">Belum ada toko yang sedang live. Coba cek lagi nanti.</p>
              <button onClick={onBack} className="mt-8 px-8 py-3 bg-white text-black font-black rounded-full text-sm">Kembali Ke Home</button>
            </div>
          )
        )}
      </div>
    </div>
  );
};

export default NiagaVideo;
