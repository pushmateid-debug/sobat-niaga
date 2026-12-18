# Flash Sale Trengdi

## Alur

1. Admin membuka Pengaturan → Flash Deal, membuat event, mengisi waktu mulai dan berakhir, batas produk, serta persentase bagian diskon platform.
2. Seller membuka Promosi / Flash Sale, memilih produk dan mengajukan diskon serta kuota. Admin menyetujui atau menolak pengajuan di halaman event.
3. Seller juga dapat membuat Flash Sale toko dengan jadwal dan kuota sendiri. Diskon toko ditanggung seller.
4. Beranda menampilkan produk aktif dalam carousel. Lihat Semua membuka daftar lengkap. Harga dan kuota diperbarui dari data produk dan jadwal.

Harga dasar Rp100.000 dengan diskon 20% dan bagian platform 50% menghasilkan harga pembeli Rp80.000, subsidi Rp10.000, dan nilai barang seller Rp90.000 sebelum biaya admin. Subsidi disimpan per item dan pada total pesanan. Pencairan memakai nilai barang seller yang tercatat saat checkout.

## Data dan stok

- Event disimpan di `admin/flashDeal`. Pengajuan disimpan di `products/{id}/flashSaleProposal` dan promosi toko di `products/{id}/sellerFlashSale`.
- Stok produk adalah jumlah fisik tersisa. Kuota promosi yang masih berlaku dialokasikan dari jumlah tersebut sehingga pembelian normal menggunakan sisa di luar kuota. Checkout mengurangi stok fisik dan mencatat pemakaian kuota.
- Pesanan yang dibatalkan atau kedaluwarsa mengembalikan reservasi. Pesanan yang masih menunggu pembayaran tetap menahan stok hingga statusnya dibatalkan atau kedaluwarsa.
- Jika promosi platform dan toko aktif bersamaan pada produk yang sama, promosi platform diprioritaskan.

## Penerapan

Rilis frontend dan Firebase Functions bersama. Checkout menggunakan callable `createFlashAwareOrder` dan pengembalian stok menggunakan `releaseCancelledFlashOrder`. Event Flash Deal lama yang hanya berisi label dan pilihan produk perlu dibuat ulang, lalu seller mengajukan produk untuk event baru.

Jalankan pengujian alur lengkap di lingkungan uji sebelum rilis, termasuk checkout bersamaan, pembatalan, dan penyelesaian pesanan bersubsidi.
