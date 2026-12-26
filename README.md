

## Menyiapkan Early Access di Vercel

Untuk uji Early Access pada environment Production:

- Hubungkan PostgreSQL Neon ke proyek Vercel; integrasi akan mengisi `DATABASE_URL` secara otomatis. Terapkan skema dengan `npm run setup` sebelum aplikasi dipakai.
- Atur `APP_MODE=development`, `EARLY_ACCESS_MODE=true`, dan `ADMIN_ONLY_MODE=false` pada environment yang dipakai tester.
- Gunakan kunci sandbox MeldaPay berawalan `SBX_`. Jangan aktifkan pesanan PremiumKita sungguhan selama pengujian.
- Simpan `ADMIN_API_TOKEN`, `MELDAPAY_API_KEY`, dan `MELDAPAY_WEBHOOK_SECRET` sebagai environment variables bertipe Secret di Vercel. Jangan commit nilai rahasia atau berkas `.env`.
- Pengunjung dapat membuat akun lewat menu **Masuk ke akun**; tester tetap harus memakai undangan Early Access. Akun hanya melihat saldo dan riwayat transaksinya sendiri; pesanan lama sebagai tamu tidak dipindahkan ke akun.
- `npm run setup` memperbarui skema dan memindahkan akun Early Access lama ke sistem akun terpadu. Saldo akun tetap hanya-baca dan tidak tersedia untuk pembayaran.

Setelah mengubah environment variables, buat deployment baru agar nilainya diterapkan.

### Menampilkan katalog pemasok

- Isi `VIPAYMENT_API_ID`, `VIPAYMENT_API_KEY`, `PREMIUMKITA_ID_USER`, dan `PREMIUMKITA_KEY_USER` sebagai Secret di Vercel. `.env` lokal tidak otomatis dikirim ke Vercel.
- Masuk ke dashboard admin pada `/#admin`, lalu gunakan **Sinkronkan VIPayment** dan **Perbarui stok** untuk memuat katalog. Pada Vercel, sinkronisasi PremiumKita dilakukan manual dari dashboard.
- Semua produk tersinkron yang diaktifkan untuk toko tampil bagi tester, termasuk yang sedang tidak tersedia; pilihan pembeliannya dinonaktifkan. Produk yang disembunyikan admin tetap tersembunyi.
