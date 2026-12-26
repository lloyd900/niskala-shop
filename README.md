

## Menyiapkan Early Access di Vercel

Untuk uji Early Access pada environment Production:

- Hubungkan PostgreSQL Neon ke proyek Vercel; integrasi akan mengisi `DATABASE_URL` secara otomatis. Terapkan skema dengan `npm run setup` sebelum aplikasi dipakai.
- Atur `APP_MODE=development`, `EARLY_ACCESS_MODE=true`, dan `ADMIN_ONLY_MODE=false` pada environment yang dipakai tester.
- Gunakan kunci sandbox MeldaPay berawalan `SBX_`. Jangan aktifkan pesanan PremiumKita sungguhan selama pengujian.
- Simpan `ADMIN_API_TOKEN`, `MELDAPAY_API_KEY`, dan `MELDAPAY_WEBHOOK_SECRET` sebagai environment variables bertipe Secret di Vercel. Jangan commit nilai rahasia atau berkas `.env`.

Setelah mengubah environment variables, buat deployment baru agar nilainya diterapkan.
