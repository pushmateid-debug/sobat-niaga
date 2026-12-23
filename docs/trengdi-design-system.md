# Trengdi — Arctic Fox Identity

## Warna

| Token | Warna | Penggunaan |
| --- | --- | --- |
| `--trengdi-orange` | `#FF7A00` | Tombol utama, diskon, aksen |
| `--trengdi-navy` | `#0B1F44` | Teks utama, tombol sekunder, footer |
| `--trengdi-snow` | `#F8FAFC` | Latar halaman dan permukaan terang |
| `--trengdi-cool-gray` | `#CBD5E1` | Border dan pemisah |
| `--trengdi-peach` | `#FFF1E0` | Hero dan promosi |

Gunakan putih sebagai permukaan dominan, navy untuk hierarki teks, dan oranye untuk tindakan utama. Teks navy pada tombol oranye menjaga keterbacaan.

## Tipografi dan komponen

- Gunakan font sistem dengan Inter jika tersedia. Judul memakai bobot tebal dan jarak huruf rapat.
- Tombol menggunakan sudut membulat dan fokus keyboard yang terlihat.
- Kartu produk memakai border abu-abu, bayangan lembut, dan harga navy.
- Gunakan ikon Lucide dengan ukuran dan ketebalan konsisten.
- Gunakan `FoxMark` untuk logo ringkas dan `BrandWordmark` untuk logo lengkap. Ilustrasi hero tersedia di `public/arctic-fox.svg`.
- Mulai dari tata letak mobile, lalu gunakan breakpoint 768 px untuk hero horizontal.

Token dan kelas bersama berada di `src/styles/trengdi-design-system.css`. Komponen merek berada di `src/components/TrengdiBrand.jsx`.
