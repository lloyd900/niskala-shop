# Niskala Shop · Frontend

Hasil build adalah satu berkas, [public/desain/index.html](../public/desain/index.html), dengan gambar, ikon, font dan kode di dalamnya. Perilakunya bergantung pada cara membukanya:

| Cara membuka | Perilaku |
|---|---|
| Dari server toko, `/` atau `/desain/index.html` | Toko sungguhan. Katalog, pesanan dan status berasal dari API |
| Langsung dari folder (`file://`) | Simulasi tanpa jaringan. Memuat ulang halaman menghapus riwayat |
| Lewat `npm run sandbox` atau `test/fintar.mjs` (meta `niskala-test`) | Simulasi; perekam Fintar adalah alat historis terpisah dan bukan gateway toko live, yang memakai MeldaPay |

## Toko sungguhan

- Kode ada di `Live.tsx`, `LiveCheckout.tsx`, `LiveInvoice.tsx`, `PayForm.tsx`, `products.ts` dan `api.ts`. Simulasi ada di `main.tsx` dan `Checkout.tsx`.
- Browser hanya menyimpan daftar nomor invoice dan batas bayarnya. Isi invoice selalu diambil dari server, yang memeriksa cookie pemesan. Nama dan kontak pembeli tidak disimpan.
- Halaman invoice memperbarui diri tiap 5 detik selama 5 menit, lalu tiap 20 detik sampai sekitar 1 jam. Status pembayaran dikonfirmasi oleh backend dari webhook atau API MeldaPay, bukan dari parameter URL.
- Kontak layanan pelanggan diisi dari dashboard admin (`#admin`, kodenya di `src/LiveAdmin.tsx` dan `src/LiveIssues.tsx`). Selama kosong, pesan gagal hanya menulis "Hubungi toko".
- Aset produk disimpan di `src/art/logo/`. Sumber aset baru tercantum di [daftar sumber](src/art/sources.json). Nama berkas mengikuti nama merek yang dinormalisasi. Tambahkan alias di `src/logos.ts` hanya jika diperlukan. Varian regional memakai logo merek yang sama dengan label wilayah.
- Isi email bantuan dan profil resmi di **Dashboard Admin → Footer toko**. Kolom kosong disembunyikan dari pembeli. Nomor WhatsApp tetap dikelola di **Kontak toko**.
- Logo bergerak di halaman Tentang Kami ada di `src/LogoMotion.tsx`, geraknya di `src/style.css` mulai dari `.motion`. Satu putaran 5 detik, berhenti saat tidak terlihat, dan diam bila perangkat meminta animasi dikurangi.
- `GET /api/products` mengirim paling banyak 250 SKU per permintaan. Katalog prabayar yang lebih besar diminta per kategori. Satu kategori prabayar yang melebihi 250 SKU aktif masih terpotong.

## Mencoba simulasi

- Pilih Mobile Legends, isi dua ID contoh seperti 1020304 dan 1002, pilih nominal dan konfirmasi. Ikuti simulasi OTP serta QRIS sampai struk muncul.
- Pilih Masuk dan gunakan akun demo, lalu isi saldo atau beli produk langsung. Rekap mutasi tersedia di Akun.
- Buka Demo staf dari footer untuk meninjau contoh refund manual. Ini simulasi kasus terpisah.
- Buka katalog dari kategori atau pencarian. Pada ponsel, geser baris kategori untuk melihat pilihan lainnya.

## Pengembangan

Jalankan dari folder frontend menggunakan Node.js dan npm.

~~~sh
npm ci
npm run dev
npm run build
npm run test:ui
npm run test:live
~~~

Build memeriksa TypeScript dan menghasilkan satu HTML di folder public/desain. `npm run dev` meneruskan `/api` ke server toko di port 3000. QRIS MeldaPay ditampilkan di toko dan statusnya diperbarui dari backend, jadi alur lengkap lebih mudah dicoba lewat server toko.

`test:ui` menguji simulasi. `test:live` menguji alur pembeli dengan backend asli, database di memori, serta MeldaPay, VIPayment dan PremiumKita tiruan. Jalankan bergantian, karena dua Chrome sekaligus bisa melewati batas waktu. Uji Playwright memakai Chrome lokal dalam mode headless. Untuk Edge, gunakan variabel lingkungan CHROME_CHANNEL=msedge. Screenshot uji tersimpan di .checks.

Logo asli ada di src/art/niskala-simpul-112.webp. Empat referensi desain digunakan sebagai sumber ilustrasi lewat posisi latar CSS pada komponen Art. Sebelum publikasi, ganti visual contoh dengan aset final berizin. Merek tanpa gambar memakai nama produk dan ikon kategorinya.
