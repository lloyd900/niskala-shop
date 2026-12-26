# Audit backend Niskala Shop · 24 Desember 2026

**Keputusan sementara — NO-GO untuk menerima dana nyata.** Toko dapat melanjutkan pengujian internal. Cakupan audit adalah kode backend utama, konfigurasi lokal dan pengujian otomatis. Tidak ada perubahan konfigurasi, transaksi baru, pengujian infrastruktur eksternal atau akses data pembeli.

## Bukti

Seluruh path kode relatif ke folder ppob-digiflazz-starter. Perintah `node --test --test-concurrency=2 test/*.test.js` menjalankan 81 pengujian, semua lulus, tanpa skip. [Log hasil](audit-tests.log). Pengujian mencakup pemisahan mode, validasi pembayaran, pembatasan akses invoice, pengulangan event, pemulihan pesanan, admin dan penanganan kasus. Perangkat uji test/support/shop.js menggunakan PGlite satu koneksi dan respons pemasok tiruan. Ini belum membuktikan konkurensi PostgreSQL produksi, pencairan dana atau pengiriman nyata.

## Urutan perbaikan sebelum menerima dana

| Prioritas | Bukti dan dampak | Kriteria lulus |
|---|---|---|
| 1 · Pembayaran | Backend memakai `src/services/meldapay.js`, `src/services/paymentService.js`, dan endpoint `src/routes/webhooks.js`. Tes otomatis mencakup kunci sandbox/live, signature webhook, nominal, status API cadangan, dan pengiriman sekali. Bukti lokal tidak mencakup transaksi MeldaPay nyata atau callback dari internet. | Dengan kredensial sandbox MeldaPay, buktikan checkout aplikasi utama, callback HTTPS bertanda tangan, status API cadangan, dan satu pengiriman contoh. Sebelum production, cocokkan konfigurasi kunci live dan secret webhook; jangan melakukan transaksi nyata untuk pengujian ini. |
| 2 · Stok | src/services/paymentService.js, checkPremiumStock dan openAttempt. Hitungan tagihan pending dilakukan sebelum transaksi dan tidak mencakup creating. Kunci pesanan berbeda tidak melindungi satu SKU. Dua pembeli berpotensi menagih satu stok terakhir. Ini temuan kode, belum direproduksi. | Kunci kapasitas per SKU dan reservasi dalam satu transaksi sebelum membuat QR. Uji dengan dua koneksi PostgreSQL, dua invoice, satu stok. Hanya satu tagihan baru boleh terbit. Uji pelepasan setelah kedaluwarsa dan pembayaran terlambat. |
| 3 · Tagihan tidak pasti | src/services/paymentService.js, createBill dan checkPendingPayments. Timeout dapat meninggalkan creating tanpa provider_id. Pemeriksa berkala hanya mengambil baris yang sudah punya provider_id. Percobaan pengguna memakai kunci yang sama, tetapi pengguna dapat menutup tab. | Simulasikan koneksi putus setelah gateway mencatat pesanan lalu tutup browser. Pulihkan transaksi dengan kunci awal dalam jendela idempotensi atau eskalasi ke admin. Pastikan tidak ada tagihan kedua. |
| 4 · Margin | database/schema.sql dan src/services/orderService.js baris 269–271. Harga jual berasal dari modal ditambah markup. Batas modal belum menjamin margin minimum setelah biaya gateway. | Keuangan menetapkan biaya per kontrak dan batas kontribusi. Uji SKU termurah, termahal dan kondisi kenaikan modal. Blokir penjualan jika hasil bersih di bawah batas. |
| 5 · Refund dan akses staf | src/utils/adminSession.js, src/routes/admin.js, src/services/issueService.js. Ada token admin, pembatasan percobaan dan catatan keputusan. Catatan keputusan belum menunjukkan transfer terbukti, identitas dua petugas atau persetujuan independen. | Terapkan identitas staf, MFA, hak terpisah dan bukti transfer yang dicocokkan. Uji penolakan persetujuan sendiri, transfer timeout dan duplikasi pengembalian. |
| 6 · Akses pembeli | src/utils/session.js dan src/routes/orders.js. Invoice dilindungi cookie pemilik 30 hari. Belum terlihat pemulihan mandiri saat cookie hilang. | Uji pemulihan terverifikasi dari perangkat lain tanpa membocorkan isi pesanan. Siapkan SOP bantuan untuk kontak hilang. |

## Bukti operasional yang masih diperlukan

- Bisnis memverifikasi persetujuan merchant dan izin distribusi tiap kategori aplikasi serta e-book. Konfirmasi kecocokan katalog aktual dengan dokumen pengajuan.
- Operasional menguji saldo pemasok, cadangan refund, batas transaksi pilot dan penghentian checkout tanpa menghentikan webhook. Mode uji PremiumKita menggunakan hasil contoh di src/services/premiumService.js.
- Teknik membuktikan HTTPS publik, pengelolaan rahasia, backup dan restore terisolasi, alert antrean dan prosedur pemulihan. Ketiadaan bukti lokal tidak berarti fasilitas tersebut tidak ada di server.
- Keuangan mencocokkan tagihan, biaya, mutasi pemasok, refund dan settlement bank. Mulai pilot terbatas setelah kontrol dana lulus. Untuk pembukaan publik gunakan target PRD tujuh hari rekonsiliasi bersih berturut-turut tanpa kasus dana lewat SLA.

**Langkah pertama** — rotasi kunci tes yang pernah dibagikan melalui chat. Konfigurasikan kunci pengganti di penyimpanan rahasia backend dan gunakan secret webhook Sandbox dari endpoint yang benar. Catat satu bukti dari pembelian produk katalog saat ini sampai hasil uji tersedia di invoice. Jangan simpan nilai rahasia dalam laporan.
