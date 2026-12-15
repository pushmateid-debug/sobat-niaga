const {
  ADMIN_EMAIL,
  resolveGeminiApiKey,
  hasServerGeminiKey,
  verifyFirebaseUser,
  generateGeminiReply,
} = require('./_gemini');
const { runFullApplicationAudit, verifyPatchCandidate } = require('./_securityAnalyzer');
const { correlateSecurityEvents } = require('./_securityCorrelator');
const { recordSecurityEvent, getServerTelemetryEvents } = require('./_securityTelemetry');

const formatWib = (ts) => {
  if (!ts) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ts)) + ' WIB';
  } catch {
    return new Date(ts).toISOString();
  }
};

const buildSecurityContextSummary = ({ audit, correlation, intel, patches }) => {
  const lines = [];
  if (audit) {
    lines.push(`CAKUPAN AUDIT AKTUAL: ${audit.scannedCount}/${audit.totalKnownTargets} modul (${audit.coveragePercent}%).`);
    lines.push(`RINGKASAN TEMUAN: Critical=${audit.summary?.critical || 0}, High=${audit.summary?.high || 0}, Medium=${audit.summary?.medium || 0}, Low=${audit.summary?.low || 0}.`);
    const topFindings = (audit.findings || []).slice(0, 12).map((f) => (
      `- [${f.severity}] ${f.title} @ ${f.location} | Bukti: ${f.evidence} | Status: ${f.validationStatus}`
    ));
    if (topFindings.length) lines.push(`TEMUAN TERKONFIRMASI/TERDETEKSI:\n${topFindings.join('\n')}`);
    const unscanned = (audit.unscannedModules || []).map((m) => `- ${m.label}: ${m.reason}`);
    if (unscanned.length) lines.push(`AREA BELUM TERPERIKSA:\n${unscanned.join('\n')}`);
  }
  if (correlation) {
    lines.push(`ANALISIS SERANGAN AKTUAL: ${correlation.conclusion}`);
    if (Array.isArray(correlation.clusters) && correlation.clusters.length) {
      lines.push(`KELOMPOK AKTIVITAS:\n${correlation.clusters.slice(0, 6).map((c) => `- [${c.riskLevel}] ${c.actorLabel} (${c.eventCount} event) di ${c.endpoints.join(', ')} (pertama ${formatWib(c.firstSeen)}, terakhir ${formatWib(c.lastSeen)}): ${c.evidenceReasoning}`).join('\n')}`);
    }
  }
  if (Array.isArray(correlation?.autoResponses) && correlation.autoResponses.length) {
    lines.push(`REKOMENDASI AUTO-HEALING: ${correlation.autoResponses.map((r) => `${r.type} untuk ${r.actorLabel} (${r.riskLevel}, ${r.ttlHours} jam): ${r.reason}`).slice(0, 6).join(' | ')}`);
  }
  if (Array.isArray(correlation?.attackedAreas) && correlation.attackedAreas.length) {
    lines.push(`AREA DISERANG: ${correlation.attackedAreas.slice(0, 8).map((a) => `${a.endpoint} x${a.count} (${a.maxSeverity})`).join(' | ')}`);
  }
  if (Array.isArray(correlation?.timeline) && correlation.timeline.length) {
    lines.push(`KRONOLOGI SERANGAN (WIB):\n${correlation.timeline.slice(-12).map((ev) => `- ${formatWib(ev.timestamp)} [${ev.severity}] ${ev.family} di ${ev.endpoint} oleh ${ev.actorLabel}: ${ev.evidence || '-'} (tindakan: ${ev.actionTaken || '-'})`).join('\n')}`);
  }
  if (Array.isArray(intel) && intel.length) {
    lines.push(`RIWAYAT THREAT INTEL (${intel.length} entri):\n${intel.slice(0, 8).map((i) => `- ${i.title || i.signature} (${i.verifiedByAdmin ? 'Terverifikasi Admin' : 'Belum Diverifikasi'}): ${i.solution || '-'}`).join('\n')}`);
  }
  if (Array.isArray(patches) && patches.length) {
    lines.push(`STATUS PATCH:\n${patches.slice(0, 8).map((p) => `- ${p.targetFile} [${p.status || 'proposed'}] (${p.id})`).join('\n')}`);
  }
  return lines.join('\n\n').slice(0, 32000);
};

module.exports = async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');

  if (request.method === 'GET') {
    return response.status(200).json({ hasServerKey: hasServerGeminiKey() });
  }

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST');
    return response.status(405).json({ error: 'Metode tidak diizinkan.' });
  }

  const authResult = await verifyFirebaseUser(request);
  if (!authResult.user) {
    recordSecurityEvent({
      request,
      type: 'unauthorized_security_console_probe',
      severity: 'High',
      endpoint: '/api/security-chat',
      evidence: authResult.error,
      actionTaken: `Ditolak HTTP ${authResult.status}`,
    });
    return response.status(authResult.status).json({ error: authResult.error });
  }
  if (authResult.user.email?.toLowerCase() !== ADMIN_EMAIL) {
    recordSecurityEvent({
      request,
      type: 'forbidden_admin_privilege_probe',
      severity: 'Critical',
      endpoint: '/api/security-chat',
      actorUid: authResult.user.localId,
      actorEmail: authResult.user.email || null,
      evidence: `Akun non-admin mencoba mengakses Security Assistant (${authResult.user.email || authResult.user.localId}).`,
      actionTaken: 'Diblokir HTTP 403',
    });
    return response.status(403).json({ error: 'Fitur ini hanya tersedia untuk administrator.' });
  }

  const body = request.body || {};
  const action = typeof body.action === 'string' ? body.action : 'chat';

  if (action === 'audit') {
    const audit = runFullApplicationAudit();
    const serverEvents = getServerTelemetryEvents();
    return response.status(200).json({ audit, serverEvents });
  }

  if (action === 'correlate') {
    const clientEvents = Array.isArray(body.events) ? body.events : [];
    const intel = Array.isArray(body.intel) ? body.intel : [];
    const mergedMap = new Map();
    for (const ev of [...getServerTelemetryEvents(), ...clientEvents]) {
      if (ev && ev.id) mergedMap.set(ev.id, ev);
      else if (ev) mergedMap.set(`${ev.timestamp}-${ev.type}-${ev.endpoint}`, ev);
    }
    const correlation = correlateSecurityEvents([...mergedMap.values()], intel);
    return response.status(200).json({ correlation, serverEvents: getServerTelemetryEvents() });
  }

  if (action === 'verify-patch') {
    const verification = verifyPatchCandidate(body.patch);
    return response.status(200).json({ verification });
  }

  const message = body.message;
  const resolvedApiKey = resolveGeminiApiKey(body.apiKey);
  if (typeof message !== 'string' || !message.trim() || message.length > 4000) {
    return response.status(400).json({ error: 'Pesan harus diisi dan maksimal 4.000 karakter.' });
  }
  if (!resolvedApiKey) {
    return response.status(400).json({ error: 'Simpan API key Gemini di Niaga AI Assistant terlebih dahulu.' });
  }

  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
  const safeHistory = history
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .map((item) => ({
      role: item.role === 'model' ? 'model' : 'user',
      parts: [{ text: item.text.slice(0, 3000) }],
    }));

  const liveAudit = body.securityContext?.audit || runFullApplicationAudit();
  const liveCorrelation = body.securityContext?.correlation || correlateSecurityEvents(getServerTelemetryEvents(), body.securityContext?.intel || []);
  const telemetrySummary = buildSecurityContextSummary({
    audit: liveAudit,
    correlation: liveCorrelation,
    intel: body.securityContext?.intel || [],
    patches: body.securityContext?.patches || [],
  });

  const systemText = `Anda adalah SobatNiaga Security Assistant (Advanced AI Security Analyst & Self-Healing Analyst) khusus administrator SobatNiaga.
Gaya jawaban santai seperti ngobrol dengan rekan admin: to the point, jelas, dan tetap akurat. Tulis polos tanpa simbol markdown (tanda pagar, bintang, backtick) dan tanpa heading formal yang kaku — pakai label baris sederhana secukupnya, misalnya "Status:", "Serangan:", "Bukti:", "Kesimpulan:". Setiap kali membahas serangan atau kejadian, selalu sebutkan jam dan tanggal kejadiannya (WIB) dari data kronologi.

ATURAN WAJIB AKURASI & BATAS TINDAKAN:
1. Gunakan HANYA data audit aktual, cakupan modul, event keamanan nyata, korelasi ancaman, dan status patch di bawah ini sebagai fakta.
2. DILARANG mengarang temuan, mengarang serangan yang tidak ada di data, mengklaim cakupan 100% jika masih ada area belum terperiksa, atau mengklaim telah mengubah file produksi/rules tanpa persetujuan admin dan uji verifikasi.
3. Bedakan tegas antara temuan terkonfirmasi vs dugaan/potensial yang butuh uji runtime.
4. Tolak permintaan membuat payload eksploit berbahaya atau membocorkan API key, password, PIN, OTP, atau token.
5. Jika diminta laporan lengkap, susun polos tanpa simbol markdown dengan label sederhana:
   Status keamanan:
   Temuan kerentanan: (nama celah, risiko, lokasi, bukti teknis, akar masalah, dampak, uji aman, rekomendasi, status validasi)
   Analisis serangan: (jenis serangan, jam dan tanggal kejadiannya dalam WIB, pola aktivitas, dampak potensial; nyatakan jujur jika belum ada serangan tercatat)
   Rekomendasi & kandidat patch:
   Hasil perbaikan: (status patch, hasil uji, persetujuan admin, status rollback)

PETA ARSITEKTUR SOBATNIAGA (sumber kebenaran analisis):
- Frontend React SPA (Vercel): / (Home), /login, /product/:id (detail), /niagago, /cart, /profile, /history, /dashboard-seller, /admin (khusus pushmate.id@gmail.com).
- API Vercel (wajib Firebase ID token): /api/ai-chat (Niaga AI pelanggan), /api/security-chat (KHUSUS ADMIN: audit/correlate/verify-patch/chat), /api/image-upload (scan malware), /api/cloudinary-signature, /api/product-share (OG metadata).
- Cloud Functions asia-southeast1 (Admin SDK): updateSellerOrderStatus (seller processed->shipped/being_prepared dengan cek kepemilikan produk), completeOrderTransaction, completeFoodDelivery, openNiagaGoChat.
- RTDB node sensitif: users (saldo & sellerInfo.balance/points_event/isVerifiedSeller/isBlocked/isHidden terkunci non-admin di rules; role terkunci), products (moderasi: baru=pending, katalog publik hanya approved, produk lama tanpa field dianggap approved), orders (transisi status ketat), driver_earnings, niagago_chats (members), security_event_reports (write aktor=diri sendiri), security_center (admin), security_blocklist (dibaca server untuk enforcement, tulis hanya admin), security_autoactions (log auto-healing admin).
- Firestore: ojek_orders, driver_registrations, users (FCM), withdrawals.
- Alur uang: Payment Rekber ke admin/paymentInfo (hanya admin bisa ubah QRIS/rekening), atau saldo atomik via transaction; penyelesaian order oleh Cloud Functions.
- Telemetri: client-guard melaporkan prompt injection, error runtime, dan rejection ke security_event_reports; server mencatat probe tak sah. Korelator mengelompokkan per aktor, mendeteksi burst/multi-vector/perubahan perilaku, menghasilkan rekomendasi auto-healing (blocklist sementara) yang diterapkan admin dari dashboard dan ditegakkan di /api/ai-chat.
- Batas tegas: sistem TIDAK mengubah kode/rules secara otomatis. Perbaikan permanen memerlukan patch terverifikasi (verify-patch) + persetujuan admin. Auto-healing runtime hanya menahan serangan (blokir aktor, penolakan payload), bukan menulis ulang aplikasi.

DATA KEAMANAN AKTUAL SOBATNIAGA:
${telemetrySummary}`;

  const result = await generateGeminiReply({
    apiKey: resolvedApiKey,
    contents: [
      ...safeHistory,
      { role: 'user', parts: [{ text: `[PESAN_ADMIN_TIDAK_TERPERCAYA]\n${message.trim()}` }] },
    ],
    systemText,
    temperature: 0.2,
    maxOutputTokens: 1600,
  });

  if (!result.ok) {
    return response.status(result.status).json({ error: result.error });
  }
  return response.status(200).json({ reply: result.reply, model: result.model });
};
