export const DEFAULT_GLOSSARY = {
  'TrengdiGo': {
    term: 'TrengdiGo',
    category: 'Layanan Transportasi',
    definition: 'Layanan ojek online dan pengantaran lokal Trengdi dengan tarif transparan, pelacakan GPS real-time, dan chat langsung dengan driver.',
    actionLabel: 'Buka TrengdiGo',
    actionView: 'niagago'
  },
  'Trengdi Food': {
    term: 'Trengdi Food',
    category: 'Kuliner & Pengantaran',
    definition: 'Layanan pesan antar makanan dan minuman lokal dengan sistem slot pengantaran terjadwal (batching) dan ongkos kirim hemat.',
    actionLabel: 'Lihat Trengdi Food',
    actionView: 'food'
  },
  'Sistem Rating': {
    term: 'Sistem Rating',
    category: 'Kualitas & Kepercayaan',
    definition: 'Sistem ulasan terverifikasi yang memisahkan rating produk dan rating kurir, mewajibkan bukti foto/video untuk bintang 1–3, serta menonaktifkan produk otomatis jika skor di bawah 3,0.',
    actionLabel: 'Pelajari Syarat & Ketentuan',
    actionView: 'terms'
  },
  'Rekening Bersama': {
    term: 'Rekening Bersama',
    category: 'Keamanan Transaksi',
    definition: 'Sistem penahanan dana pembeli oleh Trengdi hingga pesanan dikonfirmasi selesai diterima, sehingga transaksi aman bagi pembeli dan penjual.',
    actionLabel: 'Lihat Kebijakan Refund',
    actionView: 'refund'
  },
  'Flash Sale': {
    term: 'Flash Sale',
    category: 'Promo Terbatas',
    definition: 'Program diskon kilat dengan kuota stok dan batas waktu tertentu yang diverifikasi langsung oleh server saat checkout.',
    actionLabel: 'Cek Flash Sale',
    actionView: 'flash-sale'
  },
  'Trengdi AI': {
    term: 'Trengdi AI',
    category: 'Asisten Pintar',
    definition: 'Asisten belanja dan bantuan otomatis Trengdi yang membantu mencari produk, menjawab pertanyaan layanan, dan meneruskan kendala ke tim Admin.',
    actionLabel: 'Buka Chat',
    actionView: 'chat'
  }
};

export function mergeGlossary(customGlossary) {
  const merged = { ...DEFAULT_GLOSSARY };
  if (customGlossary && typeof customGlossary === 'object') {
    Object.values(customGlossary).forEach((entry) => {
      if (!entry || typeof entry !== 'object') return;
      const term = String(entry.term || '').trim();
      const definition = String(entry.definition || '').trim();
      if (!term || !definition) return;
      merged[term] = {
        term,
        category: String(entry.category || 'Istilah Trengdi').trim(),
        definition,
        actionLabel: String(entry.actionLabel || '').trim(),
        actionView: String(entry.actionView || '').trim(),
        actionUrl: String(entry.actionUrl || '').trim()
      };
    });
  }
  return merged;
}

export function findGlossaryEntry(glossary, keyword) {
  if (!keyword || !glossary) return null;
  if (glossary[keyword]) return glossary[keyword];
  const lower = String(keyword).trim().toLowerCase();
  return Object.values(glossary).find(
    (entry) => String(entry.term || '').trim().toLowerCase() === lower
  ) || null;
}
