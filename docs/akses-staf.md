# Akses dan operasi Niskala Shop

## Menyiapkan Owner

Buka `/#admin` pada lingkungan yang dituju. Gunakan **Aktifkan Owner** dengan token admin server, email pribadi dan kata sandi. Untuk email yang sudah terdaftar gunakan kata sandi akun tersebut. Gunakan akun terpisah dari akun pelanggan. Aktivasi menjadikan akun itu akun tim dan menutup login pelanggan biasa untuk akun tersebut.

Semua role staf login hanya dengan email dan kata sandi. Tidak ada QR autentikator atau kode pemulihan.

Login token lama tersedia di development sebelum aktivasi pertama. Mode produksi hanya menerima token untuk aktivasi Owner pertama. Setelah aktivasi, API lama yang menggunakan header token juga ditutup. Kunci pemasok tetap dikelola di konfigurasi server.

## Memberi dan mencabut akses

1. Buat akun biasa untuk setiap calon staf. Verifikasi identitas pemiliknya di luar aplikasi sebelum memberi akses. Alamat email belum diverifikasi otomatis.
2. Owner membuka **Pengguna & akses**, mencari akun, memilih **Kelola**, menetapkan peran, lalu mengonfirmasi. Akun Owner tidak dapat dipromosikan atau dihapus dari menu ini.
3. Salin kode undangan yang hanya muncul sekali dan sampaikan secara pribadi kepada staf. Kode berlaku 24 jam. Jika toko dibatasi untuk penguji, Owner juga memilih **Beri Early Access** untuk staf tersebut. Mode admin-only hanya mengizinkan Owner.
4. Staf membuka `/#admin` lalu **Aktivasi staf**. Gunakan email, kata sandi dan kode undangan. Masuk berikutnya memakai email dan kata sandi.
5. **Cabut sesi** mengakhiri sesi. Ubah peran menjadi Pelanggan untuk mencabut akses staf secara permanen. Cabut Early Access secara terpisah jika diperlukan. Perubahan peran staf memerlukan aktivasi ulang dengan kode undangan baru.

Hak ditentukan oleh peran di server dan sesi tim. Label peran database saja tidak membuka dashboard. Perubahan peran dan kata sandi mencabut sesi lama. Sesi tim berakhir setelah delapan jam atau 30 menit tanpa permintaan. Logout tim mengakhiri sesi tim akun tersebut di semua perangkat.

| Peran | Akses |
| --- | --- |
| Owner | Toko, tim, audit, harga, pesanan, pemeliharaan, keputusan koreksi saldo dan refund |
| Admin | Produk, harga satuan, pencarian pesanan, pengajuan refund |
| Customer Service (mod) | Pencarian invoice lengkap, nomor tujuan disamarkan, pengajuan refund |
| Finance | Ringkasan transaksi, margin kotor, pesanan, pengajuan koreksi saldo dan pemeriksaan refund |
| Developer | Antrean, log teknis terbatas dan usulan pemeliharaan |
| Reseller | Katalog pelanggan dengan diskon berdasarkan pengaturan Owner |
| Pelanggan | Katalog dan data pribadi sendiri |

Akses agen tawk.to dikelola terpisah di tawk.to. Tautan dashboard tidak memberikan izin di sana. Riwayat aktivitas menampilkan 100 kejadian terakhir. Data sensitif seperti token, kata sandi dan kode tidak dicatat di log aktivitas.

## Keputusan keuangan

- Pesanan sukses yang memenuhi syarat bisa diajukan untuk refund. Owner atau Finance lain memeriksa dan menyetujui atau menolak. Pengaju tidak bisa memutuskan permintaannya sendiri. Jika Owner satu-satunya staf, tunjuk Finance untuk pemeriksaan kedua. Persetujuan belum mentransfer uang. Pengembalian aktual tetap manual dan diselesaikan Owner melalui Pesanan bermasalah. Pesanan gagal dan pembayaran ganda tetap mengikuti alur penanganan masalah yang sudah ada.
- Koreksi saldo internal hanya diajukan Finance dan diputuskan Owner. Cocokkan ID, nominal dan bukti terlebih dahulu. Jika saldo berubah sebelum disetujui, tolak lalu ajukan kembali. Saldo dan mutasi dicatat dalam satu transaksi. Deposit mandiri dan pembayaran saldo pelanggan tetap ditutup.
- Diskon reseller dimulai dari nol dan dibatasi oleh sisa margin di atas minimum. Jeda pemeliharaan menutup pesanan baru saja. Tagihan dan webhook yang sedang berjalan tetap dilayani.

## Sebelum penerapan

Jalankan pemasangan dependensi dari lockfile, cadangkan database, lalu periksa dan jalankan migrasi `database/schema.sql` di staging terlebih dahulu. Gunakan kunci acak unik minimal 32 byte untuk ADMIN_SESSION_SECRET dan CUSTOMER_SESSION_SECRET. Jangan memasukkan kunci ke repositori. Gunakan kunci yang konsisten di semua instans lingkungan yang sama. Atur APP_BASE_URL yang menggunakan HTTPS dan PROXY_HOPS sesuai topologi proxy. Pastikan server asal tidak dapat diakses langsung dari internet.

Uji dengan `node --test --test-force-exit --test-concurrency=2 test/*.test.js` dan setelah build frontend jalankan `node --test --test-force-exit frontend/test/live.mjs`. Pengujian menggunakan PostgreSQL sementara dan pemasok tiruan. Jalankan server lokal dengan `npm start`. Jangan gunakan kredensial pengujian di produksi.
