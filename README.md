# Niskala Shop · PPOB

VIPayment dapat dipakai sebagai pemasok prabayar dan game melalui endpoint `/api/prepaid`, `/api/game-feature`, sinkronisasi katalog, cek status, serta webhook `X-Client-Signature`.

## Toko

Gunakan APP_MODE di server dan Vercel. Jalankan npm run setup untuk menonaktifkan produk pemasok lama dan menandai pesanan berbayar yang masih diproses untuk pemeriksaan manual. Riwayat tetap disimpan.

Jalankan server, lalu buka `http://localhost:3000`. Pembeli tamu bisa memilih produk dari katalog API, memesan prabayar, membayar dengan QRIS MeldaPay, dan melihat status serta SN. Pembayaran dikonfirmasi server melalui webhook atau pemeriksaan status MeldaPay. Alamat `/index.html` mengarah ke beranda.

Berkas yang sama bersifat simulasi bila dibuka [langsung dari folder](public/desain/index.html) atau lewat toko uji (`npm run sandbox`). OTP, saldo reseller dan panel staf hanya ada di simulasi itu, karena belum punya backend. Toko sungguhan punya [dashboard admin](#dashboard-admin) sendiri.

Kode React dan petunjuk pengujian ada di [frontend](frontend/README.md).

## Cara Menjalankan di Lokal

1. **Install dependensi**
   ```bash
   npm install
   ```

2. **Atur environment**
   Salin `.env.example` menjadi `.env`, lalu isi kredensial dari VIPayment, PremiumKita dan MeldaPay:
   ```bash
   cp .env.example .env
   ```
   Pastikan `APP_MODE=development` selama tahap pengujian untuk QRIS sandbox. Gunakan pemasok tiruan untuk pengujian VIPayment.

3. **Siapkan database PostgreSQL**
   Pasang PostgreSQL 17, lalu jalankan:
   ```bash
   npm run setup
   ```
   Selama `DATABASE_URL` masih contoh, perintah ini meminta kata sandi pengguna `postgres`, membuat database `ppob_db` dengan pengguna sendiri, lalu mengisi `DATABASE_URL`. Token admin contoh juga diganti dengan yang acak. Bila `DATABASE_URL` sudah diisi, perintah ini hanya memasang atau memperbarui tabel, tanpa menghapus data.

4. **Jalankan server**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000` di browser.

5. **Sinkronisasi katalog pertama kali**
   Jalankan:
   ```bash
   curl -X POST http://localhost:3000/api/products/sync/vipayment \
     -H "x-admin-token: ADMIN_API_TOKEN-ANDA"
   ```
   Token contoh dari `.env.example` ditolak. Ganti dulu dengan minimal 20 huruf acak.

## Vercel: demo dan uji admin

Deployment Production saat ini adalah demo statis: katalog memakai snapshot dan checkout hanya simulasi. Dashboard admin sungguhan memerlukan backend Hono dan PostgreSQL online; token admin tidak boleh ditanam di frontend.

Mode uji admin-only menggunakan `ADMIN_ONLY_MODE=true`. Mode ini tetap menyajikan halaman login admin, tetapi menolak semua endpoint pesanan dan webhook. Atur variabel berikut di Vercel:

- `ADMIN_ONLY_MODE=true`
- `APP_MODE=development`
- `ADMIN_API_TOKEN` sebagai secret acak minimal 20 karakter
- `DATABASE_URL` dan `DATABASE_URL_POOLED` dari integrasi PostgreSQL

Untuk menyiapkan tabel pada database baru, tarik environment Vercel ke `.env.local`, lalu jalankan `npm run setup` dengan `ENV_FILE=.env.local`. Berkas environment lokal dikecualikan dari deployment. Uji login pada Preview sebelum mengganti Production:

```bash
npx vercel deploy
npx vercel deploy --prod
```

Mode admin-only tidak memerlukan cron dan tidak mengirim pesanan ke supplier. Aktifkan checkout live hanya setelah database, pembayaran, jadwal pemulihan pesanan, dan whitelist IP siap.

## Early Access

Aktifkan `EARLY_ACCESS_MODE=true` untuk membatasi katalog, transaksi, dan halaman toko ke akun tester. Pengunjung tanpa sesi hanya melihat halaman **Early Access**; login admin di `#admin` tetap terpisah.

- Admin membuat tautan undangan sekali pakai dari dashboard. Setiap tautan berlaku 7 hari dan hanya dapat membuat satu akun. Jumlah akun tidak dibatasi; admin mengatur akses dengan membuat undangan, mencabut undangan, atau mencabut akun.
- Tester membuka undangan, mendaftarkan email dan kata sandi sendiri (minimal 12 karakter), lalu masuk. Kata sandi disimpan dengan hash scrypt.
- Gunakan `APP_MODE=development` dan kunci sandbox MeldaPay saat uji. Dalam mode ini VIPayment maupun PremiumKita tidak menerima pesanan sungguhan; invoice hanya menampilkan hasil contoh.
- Untuk uji checkout, set `ADMIN_ONLY_MODE=false`. Mode `ADMIN_ONLY_MODE=true` tetap memblokir semua endpoint pesanan.

Jalankan `npm run setup` pada database target setelah menambahkan Early Access agar tabel akun dan undangan dibuat. Tes login admin secara terpisah sebelum membagikan tautan tester.

## Menyambungkan VIPayment

1. Isi `VIPAYMENT_API_ID` dan `VIPAYMENT_API_KEY` di `.env` dari halaman **Pengaturan API** akun VIPayment.
2. Daftarkan IP server pada **Whitelist IP** dan endpoint publik pada `VIPAYMENT_CALLBACK_URL`, misalnya `https://domain-anda/api/webhooks/vipayment`.
3. Sinkronkan katalog melalui `POST /api/products/sync/vipayment` atau endpoint admin yang terdaftar.
4. VIPayment menyediakan katalog prabayar dan game. Webhook membandingkan tanda tangan MD5 pada header `X-Client-Signature` dan hanya mengubah transaksi yang sudah terbayar serta mencocokkan `trxid`.

## Pindah ke Database Online

1. Buat database PostgreSQL kosong di layanan online, versi 17 atau lebih baru, lalu hentikan server toko.
2. Salin seluruh isi database lokal. Kedua alat ini ada di folder `bin` PostgreSQL:
   ```bash
   pg_dump --no-owner --no-privileges -Fc -f niskala.dump "DATABASE_URL-LOKAL"
   pg_restore --no-owner --no-privileges -d "DATABASE_URL-ONLINE" niskala.dump
   ```
3. Ganti `DATABASE_URL` di `.env` dengan alamat online, lalu jalankan `npm run setup` untuk memastikan tabelnya lengkap.
4. Jalankan server, lalu cocokkan jumlah produk dan pesanan. Simpan database lokal sampai semuanya terbukti cocok.

`niskala.dump` berisi data pesanan dan akun pembeli. Hapus setelah pemindahan selesai.

## Dashboard Admin

Buka `http://localhost:3000/#admin`, lalu masuk dengan `ADMIN_API_TOKEN` dari `.env`. Alamat ini tidak ditautkan dari halaman pembeli.

- **Pesanan bermasalah:** siapa yang perlu dikembalikan uangnya, dan pesanan yang hasilnya perlu dipastikan. Toko tidak mengirim uang. Transfer sendiri ke pembeli, lalu catat buktinya, dan invoice pembeli berubah menjadi "Dana dikembalikan". Semua keputusan tersimpan di tab Riwayat (tabel `order_resolutions`).
- **Kontak toko:** nomor WhatsApp yang tampil di halaman Bantuan dan invoice.
- **Produk PremiumKita:** margin semua paket, dan tombol untuk memperbarui stok dari PremiumKita.
- **Produk:** margin dan tampil/sembunyi per produk dari kedua pemasok. Daftar dikelompokkan ke kategori yang bisa dibuka/tutup. Pilihan disimpan di kolom `shop_active` dan `markup_price`, dan tidak ditimpa sinkronisasi.

Perubahan harga berlaku untuk pesanan baru. Sesi login berakhir setelah 8 jam, atau langsung saat token diganti. Kunci API, database dan mode uji/production tetap diatur di `.env`. Daftar semua pesanan dan pengiriman uang belum ada di dashboard.

## Alur Pembayaran dan Akses Invoice

- Order dengan `payment_method: "direct"` hanya membuat tagihan berstatus `unpaid`. Produk baru dikirim setelah MeldaPay memastikan uang masuk.
- Pembeli membayar dengan QRIS MeldaPay dari jendela konfirmasi pesanan atau halaman invoice. Lihat [Menyambungkan MeldaPay](#menyambungkan-meldapay).
- `payment_method: "wallet"` ditolak dengan HTTP 403 di API publik sampai login reseller dan PIN tersedia. `user_id` di body diabaikan.
- Invoice hanya bisa dibuka dari browser yang memesan, melalui cookie `ppob_sid` (HttpOnly, 30 hari). Pemulihan dari perangkat lain lewat OTP belum tersedia.
- Server mengecek ulang pesanan berbayar yang belum pasti: pertama setelah 2 menit, lalu dengan jeda makin panjang selama sekitar 2 jam. VIPayment hanya dicek lewat trxid. Bila ID belum diterima, periksa manual tanpa mengirim ulang. Hasil yang belum pasti tidak pernah memicu refund otomatis.
- Status akhir (`success`, `failed`, `refunded`) tidak ditimpa oleh respons atau webhook yang terlambat.
- Pesanan yang perlu ditangani petugas ditandai di kolom `review_at`: belum pasti lebih dari 15 menit, hasil pemasok bertentangan, atau sudah dibayar langsung tetapi gagal sehingga dana harus dikembalikan. Semuanya tampil di [dashboard admin](#dashboard-admin). Bila pemasok memberi kabar baru yang bertentangan, pesanan yang sudah ditangani muncul lagi.
- Untuk database yang sudah ada, jalankan `npm run setup` sebelum memakai versi ini. Transaksi lama tidak punya pemilik, jadi tidak bisa dibuka lewat halaman invoice, dan tidak ikut dicek ulang otomatis.
- Jalankan `npm run test:orders` untuk menguji aturan di atas dengan database sementara, serta VIPayment dan MeldaPay tiruan.

## Menyambungkan MeldaPay

1. Jalankan `npm run setup` supaya tabel `payments` tersedia.
2. Isi `MELDAPAY_API_KEY` di `.env` dari dashboard MeldaPay. Kunci sandbox berawalan `SBX_`; kunci ini hanya diterima saat `APP_MODE=development`. Kunci live hanya diterima saat `APP_MODE=production`.
3. Untuk pembayaran live, isi `MELDAPAY_WEBHOOK_SECRET` dengan secret webhook dari dashboard MeldaPay, lalu daftarkan endpoint `https://domain-anda/api/webhooks/meldapay` untuk event `deposit.paid`. Webhook memverifikasi HMAC-SHA256 pada header `X-Signature`. Endpoint publik HTTPS diperlukan agar MeldaPay dapat menghubunginya; status juga diperiksa melalui API sebagai cadangan.
4. Atur merchant MeldaPay agar biaya QRIS ditanggung merchant. Aplikasi menolak tagihan bila biaya justru dibebankan ke pembeli.

Aturan yang dijaga:

- Kunci sandbox `SBX_` tidak bisa dipakai saat mode production, dan kunci live tidak bisa dipakai saat mode development. Dengan begitu pembayaran uji tidak bisa membeli produk nyata. Pesanan yang dibayar sebelum mode diganti ditahan dan masuk daftar pesanan bermasalah.
- Data pribadi pembeli tidak dikirim ke MeldaPay; pembuatan QRIS hanya mengirim nominal tagihan.
- Tagihan baru hanya dibuat setelah MeldaPay memastikan tagihan sebelumnya berakhir. Pesanan yang lebih tua dari 1 jam harus dibuat ulang.
- Nominal pembayaran dibatasi Rp1.000 sampai Rp10.000.000.
- Uang yang masuk tetapi tidak bisa dipakai, misalnya karena pembeli membayar dua kali, ditandai untuk dikembalikan dan tampil di [dashboard admin](#dashboard-admin).
- Refund dilakukan manual melalui transfer bank ke pembeli sesuai prosedur operasional dan ketentuan MeldaPay; catat keputusan di dashboard admin.
- `DEFAULT_MARKUP_IDR` dan `MIN_MARGIN_IDR` belum memperhitungkan biaya gateway. Periksa tarif dan margin aktual dalam kontrak merchant MeldaPay.

## Menyambungkan PremiumKita (aplikasi premium dan e-book)

1. Jalankan `npm run setup` supaya kolom `supplier`, `shop_active` dan tabel `settings` tersedia.
2. Isi `PREMIUMKITA_ID_USER` dan `PREMIUMKITA_KEY_USER` di `.env` dari menu Profil VIP Reseller ([dokumentasi API](https://premiumkita.com/docs/api)). Margin diatur di [dashboard admin](#dashboard-admin). `PREMIUMKITA_MARKUP_IDR` hanya nilai awal sebelum margin pertama kali disimpan di sana.
3. Jalankan server. Katalog disamakan saat server mulai dan setiap 10 menit. Untuk langsung menyamakan, tekan **Perbarui stok** di dashboard.

Aturan yang dijaga:

- PremiumKita tidak punya mode uji, dan setiap order memotong saldo reseller. Karena itu order hanya dikirim saat `APP_MODE=production`. Di mode development produk bisa dibayar dengan uang uji MeldaPay, lalu invoice berisi data contoh. Stok dan harganya tetap dibaca dari PremiumKita.
- API PremiumKita hanya punya dua kategori: "Aplikasi Premium", dikelompokkan menurut nama aplikasi, dan "E-Book". Pulsa, token PLN dan game di situs mereka tidak ada di API ini, jadi produk itu tetap dari VIPayment.
- E-book baru masuk sebagai tersembunyi. Pastikan ke PremiumKita bahwa bukunya boleh dijual ulang, lalu tampilkan dari dashboard.
- Paket yang meminta kata sandi akun pembeli atau catatan khusus dilewati, karena toko hanya mengirim email. Aturannya ada di `src/services/premiumService.js`.
- Stok dan harga dicek ke PremiumKita tepat sebelum QRIS dibuat. Stok terakhir tidak ditagihkan ke dua pembeli sekaligus.
- Bila jawaban order tidak jelas, server mencari `ref_id` di riwayat PremiumKita dulu. Order hanya dikirim ulang, dengan `ref_id` yang sama, bila riwayat membuktikan pesanan itu belum ada.
- Pesanan baru dianggap berhasil setelah data akunnya diterima. Paket yang dikerjakan admin dicek tiap jam selama 3 hari.
- Bila stok habis atau harga naik setelah pembeli membayar, pesanan menjadi `failed` dan dana harus dikembalikan manual.
- Saldo reseller yang kurang membuat pesanan berbayar tertahan di `processing` sampai saldo diisi. API PremiumKita tidak punya cek saldo, jadi pantau lewat dashboard mereka.
- Untuk berhenti menjual satu paket, sembunyikan dari dashboard.

## Catatan Keamanan Produksi

- Isi `APP_BASE_URL` dengan alamat `https://` agar cookie sesi hanya dikirim lewat koneksi aman.
- Token admin yang salah 10 kali dari satu alamat ditolak selama 15 menit. Dengan alamat `https://`, alamat pengunjung dibaca dari entri terakhir `X-Forwarded-For`, jadi proxy di depan toko harus mengisi header itu.
- Baca ulang halaman Syarat Layanan, Kebijakan Privasi, dan Pengembalian Dana (`frontend/src/LivePolicies.tsx`) sebelum toko dibuka, terutama batas waktu pengembalian 1 hari kerja.
