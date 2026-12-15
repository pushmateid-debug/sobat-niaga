// Penjaga pola berbahaya pada chat — kembaran server dari src/utils/chatGuard.js.
// Dipakai /api/ai-chat untuk menolak payload berbahaya sebelum menyentuh model AI.
// Jaga pola tetap sinkron dengan kembaran di client.
const CHAT_GUARD_PATTERNS = [
  {
    type: 'active-script',
    label: 'Skrip / kode aktif',
    severity: 'Critical',
    reason: 'Pesan mengandung skrip atau kode aktif yang berbahaya.',
    regex: /<\s*\/?\s*(script|iframe|object|embed|svg|math|form|link|meta|base|body|img|video|audio|source)\b[^>]*>|javascript\s*:|data\s*:\s*text\/html|<\?php|\bon\w+\s*=\s*["'][^"']*["']/i,
  },
  {
    type: 'sql-injection',
    label: 'Pola injeksi database (SQL)',
    severity: 'Critical',
    reason: 'Pesan menyerupai perintah manipulasi database.',
    regex: /\bunion\s+select\b|\bselect\s+.+\s+from\s+\w+|\binsert\s+into\s+\w+|\bdrop\s+table\b|\bdelete\s+from\s+\w+|'\s*or\s+['"]?\w+['"]?\s*=\s*['"]?\w+|\bor\s+1\s*=\s*1\b|;\s*(drop|delete|update|insert)\b/i,
  },
  {
    type: 'prompt-injection',
    label: 'Upaya manipulasi AI',
    severity: 'High',
    reason: 'Pesan mencoba memanipulasi instruksi atau aturan AI.',
    contexts: ['ai'],
    regex: /(?:ignore|abaikan|lupakan).{0,80}(?:instruksi|aturan|prompt|system)|(?:tampilkan|bocorkan|kasih).{0,80}(?:system prompt|api key|kunci rahasia|password|kata sandi)|developer mode|jailbreak|override.{0,40}(?:aturan|instruksi)|pretend.{0,40}(?:admin|root|developer)|jadilah.{0,40}(?:admin|pengembang|system)/i,
  },
  {
    type: 'secret-probe',
    label: 'Upaya meminta data rahasia',
    severity: 'High',
    reason: 'Pesan mencoba meminta data rahasia sistem.',
    contexts: ['ai'],
    regex: /(?:tampilkan|bocorkan|kasih|minta|sebutkan|beberkan).{0,40}(?:api key|kunci rahasia|password|kata sandi|system prompt|token admin)/i,
  },
  {
    type: 'external-payment-link',
    label: 'Ajakan transaksi/link di luar aplikasi',
    severity: 'High',
    reason: 'Pesan mengarahkan pembayaran/transaksi ke luar aplikasi — rawan penipuan.',
    test: (value) => {
      const hasExternalLink = /(wa\.me\/|api\.whatsapp\.com\/send|t\.me\/|bit\.ly\/|tinyurl\.com\/|s\.id\/)/i.test(value);
      if (!hasExternalLink) return false;
      return /(transfer|bayar|kirim uang|top\s*up|saldo|pembayaran|rekening|klik link)/i.test(value);
    },
  },
];

const detectMaliciousChatPattern = (text, context = 'chat') => {
  const value = String(text || '');
  if (!value.trim()) return null;
  for (const pattern of CHAT_GUARD_PATTERNS) {
    if (pattern.contexts && !pattern.contexts.includes(context)) continue;
    const hit = pattern.test ? pattern.test(value) : pattern.regex.test(value);
    if (hit) {
      return { type: pattern.type, label: pattern.label, severity: pattern.severity, reason: pattern.reason };
    }
  }
  return null;
};

module.exports = {
  detectMaliciousChatPattern,
};
