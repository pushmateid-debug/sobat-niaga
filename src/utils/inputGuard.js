// Lightweight input screening for common executable payloads. This is a
// defense-in-depth check; database rules and server-side validation remain primary.
const UNSAFE_INPUT_PATTERNS = [
  /<\s*\/?\s*(?:script|iframe|object|embed|svg|math|link|meta|base)\b/i,
  /\bon\w+\s*=\s*(?:["']?\s*(?:javascript:|data:)|["'][^"']*["'])/i,
  /(?:javascript|vbscript)\s*:/i,
  /data\s*:\s*text\/html/i,
  /<\s*\?php\b|<%\s*@?\s*import\b/i,
];

export function findUnsafeInput(value) {
  if (typeof value !== 'string') return false;
  return UNSAFE_INPUT_PATTERNS.some((pattern) => pattern.test(value));
}

export const UNSAFE_INPUT_MESSAGE = 'Permintaan ditolak demi keamanan. Hapus skrip atau kode aktif dari teks lalu coba lagi.';
