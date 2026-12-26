# 03 · Arsitektur sistem dan ERD Web PPOB

Draf 0.1 untuk tinjauan bersama · [PRD](prd_web_ppob_v1.1.md) · [Alur layar](02_user_flow_sitemap_ppob.md) · [Kontrak API](04_kontrak_api_ppob.md) · [Pengujian dan SOP](05_pengujian_sop_ppob.md)

## 1. Batas sistem

Usulan pilot memakai satu aplikasi modular Node.js + Hono dan satu PostgreSQL. Proses HTTP dan pekerja latar memakai modul domain yang sama, dijalankan terpisah agar gangguan pemasok tidak menahan halaman status. Antrean awal menggunakan tabel outbox PostgreSQL. Belum diperlukan layanan antrean tambahan.

~~~mermaid
flowchart LR
  Web[Web pelanggan] --> API[Hono API]
  Staff[Panel staf + MFA] --> API
  API --> DB[(PostgreSQL)]
  DB <--> Worker[Pekerja dan rekonsiliasi]
  Worker --> PG[Gateway QRIS]
  Worker --> DF[VIPayment dan PremiumKita]
  Worker --> Mail[OTP email]
  PG --> Hook[Webhook tervalidasi]
  DF --> Hook
  Hook --> DB
  Worker --> Alert[Notifikasi petugas]
~~~

| Modul | Tanggung jawab | Larangan |
|---|---|---|
| Identitas | Sesi Guest, OTP, akun, PIN, peran dan autentikasi ulang | Mengambil identitas pemilik dari body |
| Katalog | Sinkronisasi, aturan harga dua peran, margin minimum dan batas modal | Mengubah harga pesanan yang telah disetujui |
| Checkout | Niat unik, snapshot, reservasi dan transisi pesanan | Memanggil penyedia saat kunci saldo dipegang |
| Pembayaran | QR, penerimaan aktual, deposit, refund dan settlement | Menganggap redirect browser sebagai bukti bayar |
| Pemenuhan | Pengiriman, cek hasil dan bukti produk | Membuat referensi baru ketika hasil belum pasti |
| Keuangan | Jurnal, saldo, mutasi dan pencocokan | Mengedit atau menghapus entri yang sudah dibukukan |
| Dukungan | Kasus, SLA, eskalasi dan audit | Menampilkan token, OTP atau PIN ke petugas |

## 2. ERD logis

Gunakan UUID sebagai ID baru, pertahankan tipe kunci lama selama migrasi. Diagram memperlihatkan relasi inti. Simbol o berarti opsional, kaki bercabang berarti banyak.

~~~mermaid
erDiagram
  USERS ||--o| WALLETS : memiliki
  USERS o|--o{ CHECKOUTS : memesan
  GUESTS o|--o{ CHECKOUTS : memesan
  CHECKOUTS ||--o| ORDERS : pembelian
  CHECKOUTS ||--o| DEPOSITS : pengisian
  PRODUCTS ||--o{ ORDERS : dipilih
  ORDERS ||--|| RESERVATIONS : kapasitas
  ORDERS ||--o| FULFILLMENTS : pemenuhan
  CHECKOUTS ||--o{ PAYMENTS : tagihan
  PAYMENTS ||--o{ RECEIPTS : penerimaan
  RECEIPTS ||--o| REFUNDS : pengembalian
  CHECKOUTS ||--o{ CASES : masalah
  CHECKOUTS ||--o{ JOURNALS : pencatatan
  JOURNALS ||--|{ ENTRIES : rincian
  WALLETS ||--o{ WALLET_MUTATIONS : riwayat
  ENTRIES ||--o| WALLET_MUTATIONS : proyeksi
~~~

### Kamus data minimum

Semua tabel baru memiliki id dan created_at. Objek yang berubah memiliki updated_at dan version. Nominal IDR menggunakan BIGINT rupiah, waktu TIMESTAMPTZ UTC. Validasi pecahan sebelum konversi data lama. API membatasi angka ke rentang integer aman.

| Tabel | Kolom penting dan kendala |
|---|---|
| users, guests, sessions | email terenkripsi, indeks pencarian terlindungi, verified_at, status, expires_at, revoked_at. Guest terverifikasi tetap dapat memulihkan pesanan setelah sesi habis |
| challenges, staff_roles | purpose, pemilik, verifier, expiry, attempts, used_at. Izin staf dipisah dari akun reseller |
| products, price_rules | buyer_sku_code unik, kategori, buyer_active, seller_active, manual_active, synced_at. Aturan berversi menurut peran dan cakupan |
| checkouts | invoice unik, user_id XOR guest_id, kind order/deposit, currency, total, expires_at. Tepat satu subtype sesuai kind saat commit |
| orders | checkout_id unik, SKU, tujuan terenkripsi, snapshot harga dan biaya, max_cost, status, completed_at |
| deposits | checkout_id unik, wallet_id, amount, status, credited_at. Hanya pemilik wallet tersebut |
| reservations | order_id unik, amount, status held/consumed/released, supplier_snapshot_id. Perubahan satu arah |
| fulfillments | order_id unik, ref_id unik, request_snapshot, first_sent_at, next_check_at, rc, actual_cost, bukti terenkripsi |
| payments | checkout_id, channel, merchant_ref unik, provider_id, amount, status, expires_at. Satu tagihan pending per checkout melalui indeks unik parsial |
| receipts | payment_id, source, external_id, amount, paid_at, received_at, disposition. Unik per sumber dan ID dana aktual. Maksimal satu penerimaan applied per checkout melalui checkout_id dengan FK gabungan ke payments |
| refunds | receipt_id unik untuk refund penuh MVP, amount, status, requested_by, approved_by, completed_at. Pembuat dan penyetuju manual wajib berbeda |
| refund_attempts | refund_id, attempt_ref unik, provider_ref, result, evidence_id. Satu upaya belum pasti memblokir upaya berikut |
| wallets, wallet_mutations | saldo tersedia dan tertahan nonnegatif, entry_id unik, delta, balance_after, sequence unik per wallet |
| accounts, journals, entries | kode akun, business_key unik, checkout_id, reversal_of, account_id, debit, credit. Satu sisi positif per baris, minimum dua baris dan jumlah debit = kredit per jurnal saat commit |
| cases, audit_events | checkout_id, reason, owner, due_at, status, evidence_id. Audit append-only dengan aktor, alasan, perubahan tersamarkan dan request_id |
| idempotency_keys, inbox, outbox | unik per pemilik + operasi + kunci, fingerprint, resource_id. Event unik per penyedia + event_key. Tugas memiliki business_key unik, available_at, lease_until, attempts |
| supplier_snapshots, settlements, reconciliation_items | sumber, periode, saldo, posisi mutasi terakhir, referensi eksternal, gross, fee, net, selisih dan case_id |

Indeks kerja pada outbox(status, available_at), orders(status, updated_at), cases(status, due_at), payments(status, expires_at), checkouts(user_id, created_at) dan mutasi(wallet_id, sequence). Gunakan FK RESTRICT untuk riwayat keuangan. Nonaktifkan akun tanpa menghapus jurnal.

## 3. Urutan transaksi

### Guest G1–G6

1. Verifikasi sesi dan persetujuan harga. Dalam satu commit kunci kapasitas pemasok, validasi usia snapshot, simpan checkout, order, reservasi, payment pending dan tugas pembuatan QR. Jika kapasitas kurang, batalkan semuanya.
2. Pekerja membuat QR dengan merchant_ref tetap. Jika respons hilang, cari referensi tersebut sebelum mencoba lagi. Browser membaca status lokal.
3. Webhook sah masuk inbox tahan gangguan. Pekerja mengunci checkout dan payment, mencatat penerimaan aktual, jurnal serta tugas fulfilment dalam satu commit. Nominal salah atau pembayaran ekstra dicatat sebagai dana belum dialokasikan dan membuka kasus.
4. Pekerja mengirim parameter tersimpan. Hasil sukses membukukan biaya aktual dan bukti, mengonsumsi reservasi dan menyelesaikan order. Hasil meragukan tetap diperiksa. Kegagalan definitif melepas reservasi dan membuat refund required dalam commit yang sama.

### Reseller R1–R7

Deposit memakai jalur QR tanpa reservasi pemasok. Setelah dana valid, catat penerimaan, jurnal dan kredit wallet secara atomik. Pembelian dengan PIN mengunci kapasitas dan wallet, menguji saldo serta limit, lalu mencatat payment paid, receipt internal, debit, order queued dan outbox bersamaan. Gagal definitif memicu kredit balik tepat satu kali, termasuk bila webhook dan respons sinkron datang bersamaan.

### Konsistensi saat gangguan

- Gunakan urutan kunci konsisten untuk baris yang diperlukan, mulai dari checkout, pembayaran, kapasitas lalu wallet. Ulang transaksi basis data yang batal karena konflik dengan kunci niat yang sama.
- Pekerja mengambil tugas dengan FOR UPDATE SKIP LOCKED dan masa sewa. Commit sebelum I/O. Bila pekerja mati setelah pengiriman, pulihkan dengan pemeriksaan status atau prosedur resmi menggunakan referensi lama. Jangan menjanjikan pengiriman jaringan tepat sekali.
- Pertahankan satu sumber kebenaran untuk kapasitas. Saat mengganti snapshot, cocokkan debit yang sudah tercermin sebelum melepas komitmen. Jika meragukan, tahan penjualan terkait.
- QR kedaluwarsa hanya melepas kapasitas setelah kepastian belum dibayar. Jika uang masuk setelah pelepasan, periksa waktu bayar dan kapasitas kembali. Jangan menimpa transaksi sukses karena event lama.

## 4. Contoh jurnal pilot

Contoh mengabaikan pajak dan memakai biaya ilustratif. Keuangan perlu mengesahkan pemetaan akun dan kebijakan pengakuan pendapatan.

| Kejadian | Debit | Kredit |
|---|---|---|
| QR Guest diterima | Piutang gateway 52.000 | Titipan order 52.000 |
| Produk terkirim | Titipan order 52.000 | Penjualan 52.000 |
| Biaya produk | Harga pokok 50.000 | Deposit pemasok 50.000 |
| Settlement | Bank 51.636 + biaya 364 | Piutang gateway 52.000 |
| Deposit reseller masuk | Piutang gateway 100.000 | Kewajiban wallet 100.000 |
| Reseller membeli | Kewajiban wallet 51.000 | Titipan order 51.000 |
| Reseller gagal definitif | Titipan order 51.000 | Kewajiban wallet 51.000 |
| Guest gagal definitif | Titipan order 52.000 | Utang refund 52.000 |
| Transfer manual terbukti | Utang refund 52.000 | Bank 52.000 |

Bila refund dipotong langsung dari settlement, gunakan akun perantara yang sesuai laporan gateway. Dana belum teridentifikasi masuk kewajiban sementara dan tetap direkonsiliasi.

## 5. Migrasi dan pemulihan

Acuan [schema starter](../../database/schema.sql). Skema lama memiliki satu sell_price terhitung, transactions.status tunggal dan relasi wallet dengan penghapusan berantai.

1. Cadangkan dan uji pemulihan di lingkungan terisolasi. Inventarisasi duplikasi, pecahan rupiah, saldo awal dan transaksi berjalan.
2. Tambah tabel baru berdampingan. Pertahankan ref_id lama dan hubungan legacy_id unik. Salin harga historis apa adanya. Jangan menganggap status pending sebagai bukti uang masuk.
3. Rekonstruksi hanya dari bukti yang tersedia. Pisahkan saldo awal dari mutasi historis agar tidak dijumlah dua kali. Karantina selisih dengan tiket.
4. Saat perpindahan, hentikan penulisan lama, tampung callback secara tahan gangguan, terapkan perubahan terakhir, cocokkan jumlah order, saldo dan jurnal per akun. Aktifkan satu jalur penulis dan satu kelompok pekerja.
5. Jika gagal sebelum ada efek eksternal, kembali ke versi lama setelah verifikasi. Bila dana sudah bergerak, hentikan penerimaan baru, pertahankan inbox, rekonsiliasi dan perbaiki maju. Jangan memulihkan snapshot lama di atas pembayaran baru.

**Untuk ditinjau bersama** · Pilihan antrean PostgreSQL, refund penuh per penerimaan, pemetaan jurnal, dan strategi migrasi data nyata. Dokumen ini belum menjalankan migrasi.
