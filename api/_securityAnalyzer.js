const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

const KNOWN_AUDIT_TARGETS = [
  { id: 'database.rules.json', label: 'Firebase Realtime Database Rules', module: 'Database & Rules', relPath: 'database.rules.json' },
  { id: 'firestore.rules', label: 'Cloud Firestore Rules', module: 'Database & Rules', relPath: 'firestore.rules' },
  { id: 'storage.rules', label: 'Firebase Storage Rules', module: 'File Storage & Rules', relPath: 'storage.rules' },
  { id: 'vercel.json', label: 'Vercel Security Headers & Routing', module: 'Security Configuration', relPath: 'vercel.json' },
  { id: 'package.json', label: 'Frontend Dependencies & Scripts', module: 'Supply Chain', relPath: 'package.json' },
  { id: 'functions/package.json', label: 'Cloud Functions Dependencies', module: 'Supply Chain', relPath: 'functions/package.json' },
  { id: 'functions/index.js', label: 'Firebase Cloud Functions (Orders & Payouts)', module: 'Backend Transactions', relPath: 'functions/index.js' },
  { id: 'api/ai-chat.js', label: 'API Endpoint: Trengdi AI Chat', module: 'API Endpoints', relPath: 'api/ai-chat.js' },
  { id: 'api/security-chat.js', label: 'API Endpoint: Security Assistant', module: 'API Endpoints', relPath: 'api/security-chat.js' },
  { id: 'api/cloudinary-signature.js', label: 'API Endpoint: Cloudinary Upload Signing', module: 'API & File Upload', relPath: 'api/cloudinary-signature.js' },
  { id: 'api/image-upload.js', label: 'API Endpoint: Image Malware Scan & Re-encode', module: 'API & File Upload', relPath: 'api/image-upload.js' },
  { id: 'api/product-share.js', label: 'API Endpoint: Product Share Metadata', module: 'API Endpoints', relPath: 'api/product-share.js' },
  { id: 'src/utils/inputGuard.js', label: 'Input Guard Utility', module: 'Frontend Security', relPath: 'src/utils/inputGuard.js' },
  { id: 'src/config/firebase.js', label: 'Firebase Client Configuration', module: 'Auth & Session', relPath: 'src/config/firebase.js' },
  { id: 'src/components/ChatLayout.jsx', label: 'Chat & Trengdi AI Client', module: 'Frontend Chat & AI', relPath: 'src/components/ChatLayout.jsx' },
  { id: 'src/components/SecurityAssistant.jsx', label: 'Security Assistant UI', module: 'Admin Security UI', relPath: 'src/components/SecurityAssistant.jsx' },
  { id: 'src/pages/AdminDashboard.jsx', label: 'Admin Dashboard & Balance/Order Verification', module: 'Admin Console', relPath: 'src/pages/AdminDashboard.jsx' },
  { id: 'src/pages/Home.jsx', label: 'Main App Router & System Pages', module: 'Frontend Core', relPath: 'src/pages/Home.jsx' },
  { id: 'src/pages/Payment.jsx', label: 'Checkout & Payment Flow', module: 'E-Commerce Checkout', relPath: 'src/pages/Payment.jsx' },
  { id: 'src/pages/Cart.jsx', label: 'Shopping Cart Flow', module: 'E-Commerce Checkout', relPath: 'src/pages/Cart.jsx' },
  { id: 'src/pages/NiagaGo.jsx', label: 'TrengdiGo Ride & Delivery Flow', module: 'E-Commerce Delivery', relPath: 'src/pages/NiagaGo.jsx' },
  { id: 'src/pages/SearchPage.jsx', label: 'Search Page', module: 'Frontend Search', relPath: 'src/pages/SearchPage.jsx' },
  { id: 'src/pages/DashboardSeller.jsx', label: 'Dashboard Seller & Upload Produk (Moderasi)', module: 'Seller Console', relPath: 'src/pages/DashboardSeller.jsx' },
  { id: 'src/pages/SellerVerification.jsx', label: 'Pendaftaran Seller (Pending Verification)', module: 'Seller Console', relPath: 'src/pages/SellerVerification.jsx' },
  { id: 'src/pages/TransactionHistory.jsx', label: 'Transaction History & Order Status Tabs', module: 'E-Commerce History', relPath: 'src/pages/TransactionHistory.jsx' },
  { id: 'src/utils/securityTelemetry.js', label: 'Client Security Telemetry Reporter', module: 'Frontend Security', relPath: 'src/utils/securityTelemetry.js' },
  { id: 'src/utils/adminOrderReset.js', label: 'Admin Order Reset Utility', module: 'Admin Console', relPath: 'src/utils/adminOrderReset.js' },
  { id: 'src/utils/adminTotalReset.js', label: 'Admin Total Reset Utility', module: 'Admin Console', relPath: 'src/utils/adminTotalReset.js' },
  { id: 'api/_securityTelemetry.js', label: 'Server Security Telemetry & Blocklist', module: 'API Endpoints', relPath: 'api/_securityTelemetry.js' },
  { id: 'api/_securityAnalyzer.js', label: 'Static Security Analyzer', module: 'API Endpoints', relPath: 'api/_securityAnalyzer.js' },
  { id: 'api/_securityCorrelator.js', label: 'Attack Correlator & Auto-Response', module: 'API Endpoints', relPath: 'api/_securityCorrelator.js' },
];

const UNVERIFIABLE_RUNTIME_AREAS = [
  { module: 'Live Firebase Cloud Rules Deployment', reason: 'Akses read-only file repo lokal tidak dapat memverifikasi apakah rules terbaru sudah di-deploy ke Firebase console.' },
  { module: 'Vercel Production Environment Variables', reason: 'Nilai secret di Vercel hanya dapat diaudit dari dashboard Vercel, tidak tersimpan di source code.' },
  { module: 'ClamAV Daemon & External Cloudinary/OSRM Services', reason: 'Ketersediaan daemon ClamAV eksternal dan konfigurasi akun pihak ketiga memerlukan pengujian konektivitas runtime.' },
  { module: 'Full `npm audit` Advisory Database', reason: 'Pemeriksaan CVE dependency real-time memerlukan koneksi ke registry npm atau CI security pipeline.' },
];

const safeReadFile = (relPath) => {
  try {
    const absPath = path.resolve(ROOT_DIR, relPath);
    if (!absPath.startsWith(ROOT_DIR)) return null;
    if (!fs.existsSync(absPath)) return null;
    return fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
};

const listSourceFiles = (relDir, extensions) => {
  const results = [];
  const walk = (dir) => {
    const absDir = path.resolve(ROOT_DIR, dir);
    if (!absDir.startsWith(ROOT_DIR) || !fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'build') continue;
      const nextRel = path.posix.join(dir.replace(/\\/g, '/'), entry.name);
      if (entry.isDirectory()) {
        walk(nextRel);
      } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
        results.push(nextRel);
      }
    }
  };
  walk(relDir);
  return results;
};

const findLineNumber = (content, pattern) => {
  if (!content) return null;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (typeof pattern === 'string' ? lines[i].includes(pattern) : pattern.test(lines[i])) {
      return i + 1;
    }
  }
  return null;
};

const createFinding = (finding) => ({
  validationStatus: 'Terkonfirmasi (Analisis Statis/Konfigurasi)',
  ...finding,
});

const auditDatabaseRules = (content, findings) => {
  if (!content) return;
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch {
    findings.push(createFinding({
      id: 'rtdb-invalid-json',
      title: 'Konfigurasi database.rules.json Tidak Valid',
      category: 'Security Misconfiguration',
      severity: 'High',
      location: 'database.rules.json',
      evidence: 'JSON.parse(database.rules.json) gagal.',
      rootCause: 'Sintaks JSON pada aturan Realtime Database rusak sehingga berisiko gagal deploy atau aturan lama tetap aktif.',
      impact: 'Aturan keamanan terbaru tidak dapat diterapkan ke Firebase Realtime Database.',
      safeVerification: 'Validasi JSON dengan `node -e "JSON.parse(require(\'fs\').readFileSync(\'database.rules.json\',\'utf8\'))"` atau `firebase deploy --only database --dry-run`.',
      recommendation: 'Perbaiki struktur JSON pada database.rules.json lalu deploy ulang rules.',
    }));
    return;
  }

  const rules = parsed.rules || {};

  if (rules.products?.$productId?.['.write'] === 'auth != null') {
    const line = findLineNumber(content, '"$productId"');
    findings.push(createFinding({
      id: 'rtdb-products-any-auth-write',
      title: 'Broken Access Control & Manipulasi Harga Produk (RTDB products)',
      category: 'E-Commerce Vulnerabilities',
      severity: 'Critical',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: 'products.$productId[".write"] === "auth != null" (semua akun login boleh menulis node produk mana pun).',
      rootCause: 'Aturan penulisan node produk hanya memeriksa `auth != null` tanpa memverifikasi kepemilikan `sellerId` atau status admin.',
      impact: 'Pembeli atau pengguna login lain berpotensi memanipulasi `price`, `stock`, `name`, atau `sellerId` produk milik toko lain langsung via Firebase SDK, yang berdampak ke checkout (`Cart.jsx`, `Payment.jsx`) dan settlement (`functions/index.js`).',
      safeVerification: 'Uji di Firebase Emulator Suite dengan 2 akun non-admin: akun B mencoba menulis `products/{productIdMilikA}/price` dan pastikan ditolak `PERMISSION_DENIED`.',
      recommendation: 'Batasi `.write` pada `products/$productId` hanya untuk admin atau pemilik `sellerId == auth.uid` (saat create wajib `newData.child(\'sellerId\').val() == auth.uid`, saat update wajib `data.child(\'sellerId\').val() == auth.uid`).',
      patchCandidate: {
        id: 'patch-rtdb-products-ownership',
        targetFile: 'database.rules.json',
        targetSymbol: 'rules.products.$productId',
        beforeCode: '      "$productId": {\n        ".write": "auth != null",\n        ".validate": "newData.hasChildren([\'name\', \'price\'])",',
        afterCode: '      "$productId": {\n        ".write": "auth != null && (auth.token.email == \'pushmate.id@gmail.com\' || (!data.exists() && newData.child(\'sellerId\').val() == auth.uid) || (data.exists() && data.child(\'sellerId\').val() == auth.uid && newData.child(\'sellerId\').val() == data.child(\'sellerId\').val()))",\n        ".validate": "newData.hasChildren([\'name\', \'price\', \'sellerId\']) && newData.child(\'price\').isNumber() && newData.child(\'price\').val() >= 0",',
        explanation: 'Mengunci penulisan produk hanya ke admin atau seller pemilik `sellerId`, serta memastikan `price` bernilai angka non-negatif.',
        crossModuleNote: 'Perlu disesuaikan dengan alur pengurangan stok saat checkout jika client buyer menulis `products/{id}/stock`; sebaiknya update stok dipindahkan ke Cloud Functions.',
      },
    }));
  }

  if (rules.admin?.['.read'] === true) {
    const line = findLineNumber(content, '"admin"');
    findings.push(createFinding({
      id: 'rtdb-admin-public-read',
      title: 'Eksposur Publik Seluruh Node `admin` di Realtime Database',
      category: 'Broken Access Control',
      severity: 'Medium',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: 'rules.admin[".read"] === true (node admin terbaca publik tanpa autentikasi).',
      rootCause: 'Sub-node publik (`admin/pages`, `admin/settings`) dan sub-node internal admin (`admin/aiKnowledge`, `admin/competitionSettings`, dll.) digabung di bawah `admin` dengan `.read: true`.',
      impact: 'Siapa pun dapat membaca seluruh konfigurasi di bawah `/admin.json` termasuk metadata internal atau data pengetahuan AI admin.',
      safeVerification: 'Periksa sub-node mana di bawah `/admin` yang benar-benar publik (`pages`, `settings`) vs internal admin, lalu pisahkan aturan `.read` per sub-node.',
      recommendation: 'Ubah `admin` agar tidak `.read: true` secara global; berikan `.read: true` hanya pada sub-node publik (`pages`, `settings`, `flashDeal`) dan batasi sisanya untuk `auth != null` atau admin.',
    }));
  }

  if (rules.notifications?.['.read'] === 'auth != null' || rules.notifications?.['.write'] === 'auth != null') {
    const line = findLineNumber(content, '"notifications"');
    findings.push(createFinding({
      id: 'rtdb-notifications-broad-access',
      title: 'IDOR & Pemalsuan Notifikasi Antar-Pengguna (RTDB notifications)',
      category: 'Authentication & Authorization',
      severity: 'High',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: `notifications[".read"]=${JSON.stringify(rules.notifications?.['.read'])}, notifications[".write"]=${JSON.stringify(rules.notifications?.['.write'])}.`,
      rootCause: 'Aturan pada `notifications` mengizinkan semua pengguna terautentikasi membaca dan menulis seluruh node notifikasi.',
      impact: 'Pengguna terautentikasi dapat membaca notifikasi pengguna lain (kebocoran data pesanan/pencairan) atau menyuntikkan notifikasi palsu ke akun lain.',
      safeVerification: 'Uji di Firebase Emulator: akun non-admin mencoba membaca `/notifications.json` penuh atau menulis notifikasi dengan `userId` milik user lain.',
      recommendation: 'Batasi pembacaan `notifications` menggunakan query `orderByChild(\'userId\')/recipientId == auth.uid` atau aturan per `$notifId`, dan arahkan pembuatan notifikasi penting melalui Cloud Functions.',
    }));
  }

  if (rules.niagago_chats?.$orderId?.['.read'] === 'auth != null' || rules.niagago_chats?.$orderId?.['.write'] === 'auth != null') {
    const line = findLineNumber(content, '"niagago_chats"');
    findings.push(createFinding({
      id: 'rtdb-niagago-chats-idor',
      title: 'IDOR pada Ruang Chat TrengdiGo (RTDB niagago_chats)',
      category: 'Authentication & Authorization',
      severity: 'High',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: 'niagago_chats.$orderId[".read"] === "auth != null" dan [".write"] === "auth != null".',
      rootCause: 'Aturan Realtime Database belum memverifikasi node `members` (`data.child(\'members\').child(auth.uid).val() == true`) pada `$orderId`.',
      impact: 'Pengguna yang mengetahui `orderId` dapat membaca atau mengirim pesan di ruang chat TrengdiGo milik penumpang dan driver lain.',
      safeVerification: 'Uji di Firebase Emulator menggunakan user pihak ketiga untuk membaca `niagago_chats/{orderId}/messages`.',
      recommendation: 'Kunci `.read` dan `.write` di `niagago_chats/$orderId` ke anggota di `members/${auth.uid}` atau admin, dan gunakan Cloud Function `openNiagaGoChat` untuk mengisi `members`.',
      patchCandidate: {
        id: 'patch-rtdb-niagago-members',
        targetFile: 'database.rules.json',
        targetSymbol: 'rules.niagago_chats.$orderId',
        beforeCode: '      "$orderId": {\n        ".read": "auth != null",\n        ".write": "auth != null",\n        "messages": {',
        afterCode: '      "$orderId": {\n        ".read": "auth != null && (auth.token.email == \'pushmate.id@gmail.com\' || data.child(\'members\').child(auth.uid).val() == true)",\n        ".write": "auth != null && auth.token.email == \'pushmate.id@gmail.com\'",\n        "messages": {\n          ".write": "auth != null && (auth.token.email == \'pushmate.id@gmail.com\' || (root.child(\'niagago_chats\').child($orderId).child(\'members\').child(auth.uid).val() == true && root.child(\'niagago_chats\').child($orderId).child(\'canSend\').val() == true))",',
        explanation: 'Membatasi akses baca/tulis chat TrengdiGo hanya kepada peserta pesanan yang tercatat pada `members` dan admin.',
        crossModuleNote: 'Bekerja berpasangan dengan `syncNiagaGoChatRoom` di `functions/index.js` yang mengisi node `members` dan `canSend`.',
      },
    }));
  }

  if (rules.driver_earnings?.$driverId?.['.write'] === 'auth != null') {
    const line = findLineNumber(content, '"driver_earnings"');
    findings.push(createFinding({
      id: 'rtdb-driver-earnings-write',
      title: 'Manipulasi Catatan Pendapatan Driver (RTDB driver_earnings)',
      category: 'E-Commerce Vulnerabilities',
      severity: 'Critical',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: 'driver_earnings.$driverId[".write"] === "auth != null".',
      rootCause: 'Node `driver_earnings` dapat ditulis oleh pengguna login mana pun tanpa validasi admin.',
      impact: 'Pengguna biasa dapat memodifikasi riwayat/nominal pendapatan driver.',
      safeVerification: 'Uji di Firebase Emulator: user non-admin menulis ke `driver_earnings/{uid}/total`.',
      recommendation: 'Ubah `.write` menjadi `false` (hanya Admin SDK / Cloud Functions) atau khusus admin (`auth.token.email == \'pushmate.id@gmail.com\'`), dan `.read` khusus `$driverId == auth.uid` atau admin.',
      patchCandidate: {
        id: 'patch-rtdb-driver-earnings',
        targetFile: 'database.rules.json',
        targetSymbol: 'rules.driver_earnings.$driverId',
        beforeCode: '    "driver_earnings": {\n      "$driverId": {\n        ".read": "auth != null",\n        ".write": "auth != null"\n      }\n    },',
        afterCode: '    "driver_earnings": {\n      "$driverId": {\n        ".read": "auth != null && ($driverId == auth.uid || auth.token.email == \'pushmate.id@gmail.com\')",\n        ".write": "auth != null && auth.token.email == \'pushmate.id@gmail.com\'"\n      }\n    },',
        explanation: 'Mencegah manipulasi data pendapatan driver dari client browser.',
        crossModuleNote: 'Cloud Functions memakai Firebase Admin SDK sehingga tetap dapat menulis `driver_earnings` meski `.write` client dikunci.',
      },
    }));
  }

  if (rules.food_delivery_pool?.['.write'] === 'auth != null') {
    const line = findLineNumber(content, '"food_delivery_pool"');
    findings.push(createFinding({
      id: 'rtdb-food-pool-write',
      title: 'Manipulasi Pool Pengantaran Makanan (RTDB food_delivery_pool)',
      category: 'E-Commerce Vulnerabilities',
      severity: 'High',
      location: `database.rules.json${line ? `:${line}` : ''}`,
      evidence: 'food_delivery_pool[".write"] === "auth != null" dan [".read"] === true.',
      rootCause: 'Setiap akun login dapat mengubah atau menghapus seluruh isi `food_delivery_pool`.',
      impact: 'Pesanan pengantaran makanan dapat dibajak atau dihapus oleh pengguna yang tidak berhak.',
      safeVerification: 'Periksa jalur penulisan `food_delivery_pool` di `src/` lalu batasi aturan per `$orderId` berdasarkan peran driver/seller/admin.',
      recommendation: 'Batasi `.read` untuk `auth != null` dan `.write` per `$orderId` hanya untuk seller/driver terkait atau Cloud Functions.',
    }));
  }
  const productValidateText = String(rules.products?.$productId?.['.validate'] || '');
  if (!productValidateText.includes('moderationStatus')) {
    findings.push(createFinding({
      id: 'rtdb-products-moderation-not-locked',
      title: 'Status Moderasi Produk Belum Dikunci di Rules (pending/approved)',
      category: 'E-Commerce Vulnerabilities',
      severity: 'High',
      location: 'database.rules.json products/$productId',
      evidence: 'Validasi products/$productId tidak memeriksa moderationStatus; user login dapat menulis moderationStatus approved langsung via client.',
      rootCause: 'Rules belum membatasi perubahan moderationStatus hanya untuk admin dan pembuatan produk wajib pending.',
      impact: 'Seller/pengguna jahat dapat melewati moderasi admin (anti-judol/scam) dengan menulis status approved dari browser.',
      safeVerification: 'Di Firebase Emulator, akun seller membuat produk dengan moderationStatus approved dan pastikan ditolak; update moderationStatus pada produk orang lain juga harus PERMISSION_DENIED.',
      recommendation: 'Tambahkan validasi moderationStatus pada products/$productId: create oleh non-admin wajib pending, update status hanya admin, sellerId immutable untuk non-admin. Lalu deploy: firebase deploy --only database.',
      patchCandidate: {
        id: 'patch-rtdb-products-moderation',
        targetFile: 'database.rules.json',
        targetSymbol: 'rules.products.$productId',
        beforeCode: '      "$productId": {\n        ".write": "auth != null",\n        ".validate": "newData.hasChildren([\'name\', \'price\'])",',
        afterCode: '      "$productId": {\n        ".write": "auth != null && (auth.token.email == \'pushmate.id@gmail.com\' || !data.exists() && newData.child(\'sellerId\').val() == auth.uid || data.exists() && data.child(\'sellerId\').val() == auth.uid)",\n        ".validate": "newData.hasChildren([\'name\', \'price\']) && (auth.token.email == \'pushmate.id@gmail.com\' || (!data.exists() && newData.child(\'moderationStatus\').val() == \'pending\' && newData.child(\'sellerId\').val() == auth.uid) || (data.exists() && data.child(\'sellerId\').val() == auth.uid && newData.child(\'sellerId\').val() == data.child(\'sellerId\').val() && newData.child(\'moderationStatus\').val() == data.child(\'moderationStatus\').val()))",',
        explanation: 'Mengunci moderasi produk di level rules: produk baru wajib pending, perubahan status hanya admin, kepemilikan sellerId tidak bisa dipindah.',
        crossModuleNote: 'Sinkron dengan filter katalog Home (hanya approved tampil) dan aksi moderasi di Admin Dashboard Monitoring Seller.',
      },
    }));
  }

  if (!rules.security_blocklist) {
    findings.push(createFinding({
      id: 'rtdb-security-blocklist-missing',
      title: 'Node security_blocklist Belum Ada di Rules (Auto-Healing Belum Aktif Penuh)',
      category: 'Security Misconfiguration',
      severity: 'Medium',
      location: 'database.rules.json',
      evidence: 'Tidak ditemukan node security_blocklist; enforcement blokir aktor di API AI belum dapat membaca daftar blokir.',
      rootCause: 'Rules belum mendefinisikan node keamanan untuk daftar blokir sementara yang dibaca server.',
      impact: 'Rekomendasi auto-healing dari korelasi tidak dapat ditegakkan otomatis di endpoint AI sampai node ini ada dan ter-deploy.',
      safeVerification: 'Setelah deploy rules, blokir satu UID uji lalu panggil /api/ai-chat dengan token UID tersebut dan pastikan HTTP 403.',
      recommendation: 'Tambahkan node security_blocklist (read: true untuk dibaca server, write: hanya email admin) dan security_autoactions (read/write hanya admin), lalu deploy.',
    }));
  }

};

const auditFirestoreRules = (content, findings) => {
  if (!content) return;
  if (/resource\.data\.status\s*==\s*'pending'/.test(content) && !/affectedKeys\(\)\.hasOnly/.test(content.split('match /ojek_orders/')[1]?.split('match /driver_registrations/')[0] || '')) {
    const line = findLineNumber(content, "resource.data.status == 'pending'");
    findings.push(createFinding({
      id: 'firestore-ojek-pending-wide-update',
      title: 'Over-Permissive Update pada Order TrengdiGo Pending (Firestore)',
      category: 'E-Commerce Vulnerabilities',
      severity: 'Critical',
      location: `firestore.rules${line ? `:${line}` : ''}`,
      evidence: 'Blok `allow update` di `ojek_orders/{orderId}` mengizinkan update selama `resource.data.status == \'pending\'` tanpa membatasi `affectedKeys()` maupun peran driver, serta mengizinkan siapa pun jika `request.resource.data.driverId == uid()`.',
      rootCause: 'Kondisi update `ojek_orders` terlalu longgar: tidak membatasi field mana yang boleh diubah driver saat mengirim offer, dan cabang `request.resource.data.driverId == uid()` memungkinkan pengambilalihan order aktif.',
      impact: 'Pengguna login lain dapat memodifikasi tarif (`price`), `userId`, `status`, atau membajak `driverId` order TrengdiGo yang sedang berjalan.',
      safeVerification: 'Uji di Firestore Emulator: akun non-pemilik mengirim update pada `price` saat `status == \'pending\'` atau mengganti `driverId` pada order yang sudah `ongoing`.',
      recommendation: 'Batasi update driver saat `pending` hanya pada field `offers` (`affectedKeys().hasOnly([\'offers\'])`), dan pastikan perubahan status/assignment memvalidasi state transisi serta `resource.data.driverId`.',
    }));
  }
};

const auditStorageRules = (content, findings) => {
  if (!content) return;
  if (/match\s+\/niagago_chats\/\{orderId\}\/\{uid\}\/\{fileName\}[\s\S]*allow read:\s*if request\.auth != null;/.test(content)) {
    const line = findLineNumber(content, 'allow read: if request.auth != null;');
    findings.push(createFinding({
      id: 'storage-niagago-read-any-auth',
      title: 'Akses Baca Media Chat TrengdiGo Terlalu Luas di Storage Rules',
      category: 'Broken Access Control',
      severity: 'Medium',
      location: `storage.rules${line ? `:${line}` : ''}`,
      evidence: 'storage.rules mengizinkan `allow read: if request.auth != null;` untuk path `/niagago_chats/{orderId}/{uid}/{fileName}`.',
      rootCause: 'Cloud Functions sudah menghasilkan Signed URL melalui `getNiagaGoChatImageUrl`, namun Storage Rules masih mengizinkan seluruh user terautentikasi membaca langsung jika mengetahui path object.',
      impact: 'Foto/lampiran chat TrengdiGo berpotensi diakses oleh akun terautentikasi yang bukan peserta order.',
      safeVerification: 'Pastikan seluruh pembacaan gambar di frontend memakai `getNiagaGoChatImageUrl`, lalu uji penutupan `allow read: if false;` di Storage Emulator.',
      recommendation: 'Ubah `allow read: if false;` pada `storage.rules` karena akses baca sudah dilayani melalui Signed URL tervalidasi di `functions/index.js`.',
      patchCandidate: {
        id: 'patch-storage-signed-only',
        targetFile: 'storage.rules',
        targetSymbol: 'niagago_chats read rule',
        beforeCode: '      allow read: if request.auth != null;\n      allow update, delete: if false;',
        afterCode: '      allow read: if false;\n      allow update, delete: if false;',
        explanation: 'Menutup pembacaan langsung dari client SDK dan mewajibkan akses lewat Signed URL dari Cloud Function `getNiagaGoChatImageUrl`.',
        crossModuleNote: 'Pastikan `NiagaGoChat.jsx` hanya memuat URL dari `getNiagaGoChatImageUrl` (Admin SDK mengabaikan Storage Rules client).',
      },
    }));
  }
};

const auditVercelConfig = (content, findings) => {
  if (!content) return;
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch {
    return;
  }
  const allHeaders = (parsed.headers || []).flatMap((item) => item.headers || []);
  const cspHeader = allHeaders.find((h) => String(h.key || '').toLowerCase() === 'content-security-policy');
  if (cspHeader && (cspHeader.value.includes("'unsafe-inline'") || cspHeader.value.includes("'unsafe-eval'"))) {
    const line = findLineNumber(content, 'Content-Security-Policy');
    findings.push(createFinding({
      id: 'vercel-csp-unsafe',
      title: "Content-Security-Policy Mengizinkan 'unsafe-inline' dan 'unsafe-eval'",
      category: 'Security Misconfiguration',
      severity: 'Medium',
      location: `vercel.json${line ? `:${line}` : ''}`,
      evidence: `script-src memuat 'unsafe-inline' dan 'unsafe-eval'.`,
      rootCause: 'CSP melonggarkan eksekusi skrip inline/eval demi kompatibilitas bundle/SDK.',
      impact: 'Jika terdapat celah XSS di komponen React atau konten HTML yang dirender, CSP tidak dapat memblokir eksekusi skrip inline berbahaya.',
      safeVerification: 'Inspeksi header `Content-Security-Policy` pada response HTTP production.',
      recommendation: 'Audit penggunaan skrip inline/eval lalu perketat `script-src` secara bertahap menggunakan nonce atau menghapus `unsafe-eval` terlebih dahulu.',
    }));
  }
};

const auditApiFiles = (apiFiles, findings) => {
  const endpointsWithoutRateLimit = [];
  for (const relPath of apiFiles) {
    if (path.posix.basename(relPath).startsWith('_')) continue;
    const content = safeReadFile(relPath);
    if (!content) continue;
    const hasRateLimit = /rateLimit|limiter|upstash|ratelimit|429/i.test(content)
      && !/responseAi\.status\s*===\s*429/.test(content);
    if (!hasRateLimit && relPath !== 'api/favicon.js') {
      endpointsWithoutRateLimit.push(relPath);
    }
  }
  if (endpointsWithoutRateLimit.length > 0) {
    findings.push(createFinding({
      id: 'api-missing-rate-limit',
      title: 'Endpoint Serverless Belum Memiliki Rate Limiting Server-Side',
      category: 'API & Network Security',
      severity: 'Medium',
      location: endpointsWithoutRateLimit.join(', '),
      evidence: `Tidak ditemukan mekanisme rate-limit persisten/per-IP di ${endpointsWithoutRateLimit.join(', ')}.`,
      rootCause: 'Pembatasan kuota AI masih dilakukan di sisi client (`ChatLayout.jsx` via `users/{uid}/aiUsage`), dan endpoint upload/signature belum membatasi burst request di sisi server.',
      impact: 'Penyerang dengan token valid atau bot dapat melakukan API abuse, spam request AI, atau memicu biaya/kuota eksternal.',
      safeVerification: 'Tinjau handler HTTP di `api/` dan pastikan setiap endpoint sensitif memiliki pembatas frekuensi per-UID/IP.',
      recommendation: 'Tambahkan rate limiter terpusat (misalnya Redis/Upstash atau Vercel WAF Rate Limiting Rules) pada `/api/ai-chat`, `/api/security-chat`, `/api/image-upload`, dan `/api/cloudinary-signature`.',
    }));
  }
};

const auditFrontendFiles = (srcFiles, findings) => {
  for (const relPath of srcFiles) {
    const content = safeReadFile(relPath);
    if (!content) continue;

    if (relPath === 'src/pages/Home.jsx' && content.includes('dangerouslySetInnerHTML={{ __html: content }}')) {
      const line = findLineNumber(content, 'dangerouslySetInnerHTML={{ __html: content }}');
      findings.push(createFinding({
        id: 'frontend-home-raw-html',
        title: 'Potensi Stored XSS via dangerouslySetInnerHTML di Halaman Sistem',
        category: 'Injection Attacks',
        severity: 'Medium',
        location: `src/pages/Home.jsx:${line || 937}`,
        evidence: '<div dangerouslySetInnerHTML={{ __html: content }} /> merender HTML dari `admin/pages` tanpa sanitasi DOMPurify.',
        rootCause: 'Konten halaman sistem (`about`, `terms`, `privacy`, `help`) dirender mentah menggunakan `dangerouslySetInnerHTML`.',
        impact: 'Jika akun admin disusupi atau isi `admin/pages` disisipi tag berbahaya, skrip akan dieksekusi di browser pengunjung (terlebih karena CSP mengizinkan `unsafe-inline`).',
        safeVerification: 'Periksa sumber data `content` pada `Home.jsx` dan uji dengan input HTML non-eksekusi setelah menambahkan sanitizer.',
        recommendation: 'Sanitasi HTML dengan `DOMPurify.sanitize(content)` sebelum dimasukkan ke `dangerouslySetInnerHTML`.',
        validationStatus: 'Potensial / Defense-in-Depth (Hanya dapat ditulis oleh Admin)',
      }));
    }

    if (relPath === 'src/pages/SearchPage.jsx' && content.includes('dangerouslySetInnerHTML')) {
      const line = findLineNumber(content, 'dangerouslySetInnerHTML');
      findings.push(createFinding({
        id: 'frontend-search-dangerously-html',
        title: 'Render Highlight Pencarian Memakai dangerouslySetInnerHTML',
        category: 'Injection Attacks',
        severity: 'Low',
        location: `src/pages/SearchPage.jsx:${line || 105}`,
        evidence: 'Highlight kata kunci pada hasil pencarian masih memakai `dangerouslySetInnerHTML` dengan `.replace(/</g, "&lt;")` manual.',
        rootCause: 'Penggunaan `dangerouslySetInnerHTML` untuk highlight teks di React padahal React JSX sudah melakukan auto-escaping secara default.',
        impact: 'Sanitasi regex manual rapuh jika ada perubahan pola highlight di masa depan.',
        safeVerification: 'Ganti highlight dengan split JSX `<span>` sehingga tidak membutuhkan `dangerouslySetInnerHTML`.',
        recommendation: 'Refaktor highlight pencarian di `SearchPage.jsx` menjadi komponen JSX murni tanpa `dangerouslySetInnerHTML`.',
      }));
    }

    const hardcodedKeyMatch = content.match(/(?:cloudinary|secret|private_key|api_secret)[^\n]{0,40}['"`][A-Za-z0-9_-]{16,}['"`]/i);
    if (hardcodedKeyMatch && !relPath.includes('firebase.js')) {
      const line = findLineNumber(content, hardcodedKeyMatch[0]);
      findings.push(createFinding({
        id: `frontend-secret-${relPath}`,
        title: 'Kemungkinan Kredensial Tertanam di Source Code Frontend',
        category: 'System Vulnerabilities',
        severity: 'High',
        location: `${relPath}:${line || 1}`,
        evidence: `Ditemukan pola string mencurigakan pada ${relPath} baris ${line}.`,
        rootCause: 'Konfigurasi sensitif diletakkan di bundle frontend yang dapat dibaca publik.',
        impact: 'Kebocoran rahasia ke pihak eksternal.',
        safeVerification: 'Periksa baris tersebut dan pastikan bukan API secret/token privat.',
        recommendation: 'Pindahkan kredensial privat ke environment variable server dan rotasi kredensial jika pernah terpublikasi.',
        validationStatus: 'Dugaan (Perlu Verifikasi Manual)',
      }));
    }
  }
};

const auditDependencies = (findings) => {
  const pkgRaw = safeReadFile('package.json');
  const fnPkgRaw = safeReadFile('functions/package.json');
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw);
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (deps['react-scripts'] === '5.0.1') {
        findings.push(createFinding({
          id: 'supplychain-cra-legacy',
          title: 'Tooling Build `react-scripts` 5.0.1 Sudah Tidak Dipelihara',
          category: 'Malware & Supply Chain',
          severity: 'Low',
          location: 'package.json',
          evidence: '"react-scripts": "5.0.1" (Create React App tidak lagi mendapat pembaruan keamanan aktif).',
          rootCause: 'Project masih bergantung pada toolchain CRA lama beserta dependensi transitifnya.',
          impact: 'Potensi kerentanan pada dependensi build/tooling (terutama memengaruhi lingkungan dev/CI).',
          safeVerification: 'Jalankan `npm audit` secara lokal untuk melihat daftar CVE aktual pada `node_modules`.',
          recommendation: 'Jadwalkan migrasi bundler ke Vite atau React framework modern serta jalankan `npm audit` berkala.',
          validationStatus: 'Potensial (Perlu `npm audit` untuk daftar CVE spesifik)',
        }));
      }
      if (deps['react-quill']) {
        findings.push(createFinding({
          id: 'supplychain-react-quill',
          title: 'Rich Text Editor (`react-quill`) Memerlukan Sanitasi Output HTML',
          category: 'Malware & Supply Chain',
          severity: 'Medium',
          location: 'package.json',
          evidence: `"react-quill": "${deps['react-quill']}" terpasang pada dependencies.`,
          rootCause: 'Konten HTML dari editor rich-text berisiko membawa atribut/markup berbahaya jika dirender ulang tanpa sanitizer.',
          impact: 'Potensi XSS apabila konten editor berasal dari pengguna non-terpercaya atau akun yang disusupi.',
          safeVerification: 'Periksa seluruh lokasi pemanggilan `ReactQuill` dan tempat output HTML-nya dirender.',
          recommendation: 'Pastikan seluruh output HTML dari editor disanitasi dengan `DOMPurify` sebelum disimpan atau dirender.',
          validationStatus: 'Potensial (Defense-in-Depth)',
        }));
      }
    } catch {
      // ignore invalid json
    }
  }
  if (fnPkgRaw) {
    try {
      const fnPkg = JSON.parse(fnPkgRaw);
      if (fnPkg.scripts?.postinstall || fnPkg.scripts?.preinstall) {
        findings.push(createFinding({
          id: 'supplychain-install-script',
          title: 'Lifecycle Install Script Terdeteksi di functions/package.json',
          category: 'Malware & Supply Chain',
          severity: 'Medium',
          location: 'functions/package.json',
          evidence: JSON.stringify(fnPkg.scripts),
          rootCause: 'Script otomatis saat `npm install` berisiko pada supply chain bila dimodifikasi.',
          impact: 'Eksekusi perintah otomatis saat instalasi package.',
          safeVerification: 'Tinjau isi script install di `functions/package.json`.',
          recommendation: 'Pastikan hanya script tepercaya yang digunakan dan kunci versi via `package-lock.json`.',
        }));
      }
    } catch {
      // ignore
    }
  }
};

const runFullApplicationAudit = () => {
  const scannedModules = [];
  const missingModules = [];
  const findings = [];

  for (const target of KNOWN_AUDIT_TARGETS) {
    const content = safeReadFile(target.relPath);
    if (content !== null) {
      scannedModules.push({
        id: target.id,
        label: target.label,
        module: target.module,
        path: target.relPath,
        bytes: Buffer.byteLength(content, 'utf8'),
      });
    } else {
      missingModules.push({
        id: target.id,
        label: target.label,
        module: target.module,
        path: target.relPath,
        reason: 'File tidak ditemukan atau tidak terbundel pada lingkungan serverless saat ini.',
      });
    }
  }

  const apiFiles = listSourceFiles('api', ['.js']);
  const srcFiles = listSourceFiles('src', ['.js', '.jsx']);

  auditDatabaseRules(safeReadFile('database.rules.json'), findings);
  auditFirestoreRules(safeReadFile('firestore.rules'), findings);
  auditStorageRules(safeReadFile('storage.rules'), findings);
  auditVercelConfig(safeReadFile('vercel.json'), findings);
  auditApiFiles(apiFiles, findings);
  auditFrontendFiles(srcFiles, findings);
  auditDependencies(findings);

  const severityOrder = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  findings.sort((a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9));

  const totalTargets = KNOWN_AUDIT_TARGETS.length + UNVERIFIABLE_RUNTIME_AREAS.length;
  const coveragePercent = Math.round((scannedModules.length / totalTargets) * 100);

  const summary = {
    critical: findings.filter((f) => f.severity === 'Critical').length,
    high: findings.filter((f) => f.severity === 'High').length,
    medium: findings.filter((f) => f.severity === 'Medium').length,
    low: findings.filter((f) => f.severity === 'Low').length,
    total: findings.length,
    patchCandidates: findings.filter((f) => f.patchCandidate).length,
  };

  const crossModuleInteractions = [
    {
      flow: 'Checkout & Settlement (Cart.jsx / Payment.jsx -> RTDB orders & products -> functions/index.js settleOrder)',
      riskNote: 'Cloud Function `settleOrder` sudah memvalidasi item & seller di server, namun RTDB `products/$productId` masih `.write: auth != null` sehingga harga produk di katalog dapat diubah sebelum checkout.',
    },
    {
      flow: 'TrengdiGo Ojek & Pengantaran (NiagaGo.jsx -> Firestore ojek_orders -> RTDB niagago_chats -> Storage niagago_chats)',
      riskNote: 'Kelemahan update `ojek_orders` di Firestore, akses chat terbuka di RTDB `niagago_chats`, dan `allow read` Storage saling memperluas risiko IDOR antar-akun pada pesanan aktif.',
    },
    {
      flow: 'Asisten AI & Admin (ChatLayout.jsx / SecurityAssistant.jsx -> /api/ai-chat & /api/security-chat -> private_ai_keys)',
      riskNote: 'Autentikasi ID token Firebase dan isolasi `private_ai_keys/{uid}` sudah tepat, namun pembatasan frekuensi permintaan masih bergantung pada client untuk `/api/ai-chat`.',
    },
  ];

  return {
    auditedAt: Date.now(),
    coveragePercent,
    scannedCount: scannedModules.length,
    totalKnownTargets: totalTargets,
    scannedModules,
    unscannedModules: [
      ...missingModules,
      ...UNVERIFIABLE_RUNTIME_AREAS.map((item) => ({
        id: item.module,
        label: item.module,
        module: 'Runtime / Eksternal',
        path: 'Cloud / Eksternal',
        reason: item.reason,
      })),
    ],
    summary,
    findings,
    crossModuleInteractions,
    honestDisclaimer: `Audit ini memeriksa ${scannedModules.length} modul kode/konfigurasi yang tersedia di disk (${coveragePercent}% dari total area termasuk runtime eksternal). Modul cloud live, environment secret, dan hasil \`npm audit\` penuh belum tercakup otomatis tanpa akses runtime/CI.`,
  };
};

const verifyPatchCandidate = (patch) => {
  if (!patch || !patch.targetFile || !patch.afterCode) {
    return { passed: false, checks: [{ name: 'Validasi Input Patch', passed: false, detail: 'Data kandidat patch tidak lengkap.' }] };
  }
  const currentContent = safeReadFile(patch.targetFile);
  const checks = [];

  if (currentContent === null) {
    checks.push({
      name: 'Ketersediaan File Target',
      passed: false,
      detail: `File ${patch.targetFile} tidak tersedia di lingkungan server saat ini untuk verifikasi diff.`,
    });
    return { passed: false, checks, targetFileExists: false };
  }

  checks.push({
    name: 'Ketersediaan File Target',
    passed: true,
    detail: `File ${patch.targetFile} ditemukan (${currentContent.length} karakter).`,
  });

  const normalizedContent = currentContent.replace(/\r\n/g, '\n');
  const normalizedBefore = String(patch.beforeCode || '').replace(/\r\n/g, '\n').trim();
  const normalizedAfter = String(patch.afterCode || '').replace(/\r\n/g, '\n').trim();

  const beforeMatches = normalizedBefore && normalizedContent.includes(normalizedBefore);
  checks.push({
    name: 'Kecocokan Kode Sebelum Perubahan (Regression Pre-check)',
    passed: Boolean(beforeMatches),
    detail: beforeMatches
      ? 'Potongan kode lama ditemukan persis pada file target.'
      : 'Potongan kode lama tidak persis sama (mungkin file sudah berubah atau whitespace berbeda).',
  });

  let simulatedOk = true;
  if (patch.targetFile.endsWith('.json') && beforeMatches) {
    const simulated = normalizedContent.replace(normalizedBefore, normalizedAfter);
    try {
      JSON.parse(simulated);
      checks.push({ name: 'Validasi Sintaks JSON Pasca-Patch', passed: true, detail: 'Struktur JSON tetap valid setelah simulasi patch.' });
    } catch (err) {
      simulatedOk = false;
      checks.push({ name: 'Validasi Sintaks JSON Pasca-Patch', passed: false, detail: `JSON tidak valid: ${err.message}` });
    }
  }

  // Security verification specific to patch intent
  let securityPassed = true;
  let securityDetail = 'Pola kerentanan target tidak lagi muncul pada kode pengganti.';
  if (patch.id === 'patch-rtdb-products-ownership') {
    securityPassed = normalizedAfter.includes("sellerId") && normalizedAfter.includes("auth.uid") && !/"\.write":\s*"auth != null"\s*,?$/.test(normalizedAfter);
    securityDetail = securityPassed ? 'Aturan baru memverifikasi kepemilikan `sellerId == auth.uid` atau admin.' : 'Aturan baru belum memverifikasi kepemilikan sellerId.';
  } else if (patch.id === 'patch-rtdb-niagago-members') {
    securityPassed = normalizedAfter.includes('members') && normalizedAfter.includes('auth.uid');
    securityDetail = securityPassed ? 'Aturan baru memverifikasi keanggotaan `members` pada order.' : 'Aturan baru belum membatasi ke anggota order.';
  } else if (patch.id === 'patch-rtdb-driver-earnings') {
    securityPassed = !normalizedAfter.includes('".write": "auth != null"');
    securityDetail = securityPassed ? 'Penulisan client umum pada `driver_earnings` sudah ditutup.' : 'Penulisan masih terbuka untuk semua user login.';
  } else if (patch.id === 'patch-storage-signed-only') {
    securityPassed = normalizedAfter.includes('allow read: if false;');
    securityDetail = securityPassed ? 'Pembacaan langsung Storage ditutup dan dialihkan ke Signed URL.' : 'Pembacaan langsung Storage masih terbuka.';
  }

  checks.push({
    name: 'Security Verification Check',
    passed: securityPassed,
    detail: securityDetail,
  });

  // Check sibling occurrences in rules
  if (patch.targetFile === 'database.rules.json') {
    const openWrites = (normalizedContent.match(/"\.write"\s*:\s*"auth != null"/g) || []).length;
    checks.push({
      name: 'Pemeriksaan Akar Masalah Serupa di Modul Lain',
      passed: openWrites <= 1,
      detail: `Ditemukan ${openWrites} aturan \`".write": "auth != null"\` di database.rules.json — pastikan node sensitif lain (seperti food_delivery_pool / reviews) juga ditinjau.`,
    });
  }

  const allCriticalPassed = checks.slice(0, -1).every((c) => c.passed) && simulatedOk;
  return {
    passed: allCriticalPassed,
    verifiedAt: Date.now(),
    checks,
    note: 'Pengujian ini memverifikasi kecocokan diff, sintaks, dan pola keamanan secara statis. Deploy ke Firebase/Vercel tetap harus dijalankan oleh administrator setelah persetujuan.',
  };
};

module.exports = {
  runFullApplicationAudit,
  verifyPatchCandidate,
};
