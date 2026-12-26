# 04 · Kontrak API dan integrasi pembayaran

Draf 0.1 · [Arsitektur](03_arsitektur_erd_ppob.md) · [Uji dan SOP](05_pengujian_sop_ppob.md) · [PRD](prd_web_ppob_v1.1.md)

Kontrak target untuk pilot. Rute berikut belum diimplementasikan. Nama atribut eksternal QRIS menunggu pemilihan penyedia. Contoh memakai data sintetis.

## 1. Aturan bersama

- Awalan /api/v1, HTTPS, JSON UTF-8, waktu RFC 3339 UTC, nilai IDR berupa integer positif untuk nominal transaksi. Nomor tujuan, SKU, token dan semua ID berupa string.
- Sesi berbasis cookie Secure, HttpOnly dan SameSite. Perubahan dari browser memerlukan token CSRF. Server menentukan pemilik dan peran. Objek privat di luar hak akses memberi respons 404 yang sama dengan objek tak ditemukan. Kirim Cache-Control: no-store untuk hasil privat.
- POST yang menciptakan efek bisnis memerlukan Idempotency-Key unik per niat. Simpan pemilik, operasi, fingerprint isi bisnis dan ID hasil. Kunci sama dan isi sama mengembalikan objek yang sama. Isi berubah menghasilkan 409 KEY_REUSED. Jangan menyimpan OTP, PIN atau kata sandi untuk replay. Pertahankan kunci sepanjang jendela pemulihan yang disepakati dan pertahankan batas unik efek keuangan setelahnya.
- X-Request-Id dibuat server untuk korelasi. Daftar memakai limit default 20, maksimum 100 dan cursor buram dengan urutan waktu serta ID yang stabil. Respons daftar berisi items dan next_cursor.
- 200 dibaca atau selesai, 201 dibuat, 202 diterima untuk diproses, 400 format salah, 401 sesi diperlukan, 403 izin ditolak, 404 tidak ditemukan, 409 konflik, 422 data tidak layak, 429 batas laju, 503 layanan belum siap. Patuhi Retry-After. Setelah timeout cari hasil dengan kunci sama sebelum niat baru.

~~~json
{
  "error": {
    "code": "QUOTE_CHANGED",
    "message": "Harga berubah. Periksa kembali total sebelum melanjutkan.",
    "retryable": false
  },
  "request_id": "req_024"
}
~~~

## 2. Rute web

Kolom masukan menyebut field wajib kecuali ditandai opsional. Semua POST internal memeriksa izin di server.

| Metode dan jalur | Hak dan masukan | Hasil utama |
|---|---|---|
| GET /products | Publik, category, brand, q opsional | sku, name, benefits, price, availability menurut sesi |
| POST /quotes | Guest atau reseller, sku, destination, operator opsional | quote_id, destination_display, total, expires_at, warning |
| POST /guest/challenges | purpose checkout dengan email atau recovery dengan invoice | 202 challenge_id, resend_at. Respons generik termasuk saat tidak cocok |
| POST /guest/verify | challenge_id, otp | Sesi Guest terbatas pada tujuan verifikasi. Pemulihan dibatasi ke invoice terkait |
| POST /auth/register | email, password, invite_code untuk pilot | 202 verifikasi akun |
| POST /auth/login | email, password | Sesi atau challenge perangkat baru. Staf wajib MFA |
| POST /auth/step-up | purpose, target_id, factor sesuai kebijakan | proof_id sekali pakai terikat sesi, aksi, target dan masa berlaku |
| POST /auth/recovery | email, purpose | 202 generik, kirim instruksi ke pemilik |
| POST /auth/reset | proof_id, credential_type, new_value | Cabut sesi lama dan beri notifikasi |
| POST /auth/logout-all | Sesi aktif | 200 semua sesi dicabut |
| POST /orders | quote_id, channel, proof_id untuk wallet | 202 checkout, invoice dan status |
| GET /checkouts/{id} | Pemilik | Ringkasan status, tindakan yang diizinkan dan waktu pembaruan |
| GET /checkouts/{id}/qr | Pemilik, tagihan aktif | QR milik merchant, total, expires_at. 409 bila tidak aktif |
| POST /checkouts/{id}/refresh | Pemilik, dibatasi laju | 202 jadwalkan cek bila perlu, tidak mengirim produk |
| GET /orders/{id}/receipt | Pemilik, format json atau pdf | Bukti dan SN sesuai SKU hanya setelah sukses |
| GET /wallet | Reseller | available, held, min_deposit, max_deposit, remaining_daily_limit |
| GET /wallet/mutations | Reseller, type opsional | delta, balance_after, reference, created_at |
| POST /deposits | Reseller, amount | 202 checkout deposit dengan kredit yang dijanjikan |
| GET /checkouts | Reseller, kind dan status opsional | Riwayat pembelian dan deposit sendiri |
| POST /cases | Pemilik, checkout_id, reason, message | case_id, owner_team, next_update_at |
| GET /cases/{id} | Pemilik atau CS berizin | Status dan riwayat publik tanpa catatan internal |
| POST /cases/{id}/messages | Pemilik atau CS, message | Balasan bertanda waktu dan aktor |

### Contoh G2 → G4

POST /orders dengan header Idempotency-Key bernilai demo-024-a. Harga dan nomor tujuan diambil dari quote yang terikat ke sesi pemesan. Pertahankan ikatan ini saat sesi diperbarui setelah OTP.

~~~json
{"quote_id":"qt_024","channel":"qris"}
~~~

~~~json
{
  "checkout_id":"ck_024",
  "order_id":"ord_024",
  "invoice":"INV-024",
  "total":52000,
  "currency":"IDR",
  "payment_status":"pending",
  "order_status":"waiting_payment",
  "refund_status":"none",
  "next_action":"poll",
  "status_url":"/api/v1/checkouts/ck_024"
}
~~~

Saat QR siap, next_action menjadi show_qr. Bila pembuatan QR belum pasti, tetap poll. Untuk R3 gunakan channel wallet serta proof_id terikat quote, harga dan pemilik. Periksa replay sebelum mengonsumsi proof kedua kali. Untuk deposit, order_status bernilai null dan deposit_status menggantikannya.

### Contoh G5 setelah konfirmasi dana

~~~json
{
  "checkout_id":"ck_024",
  "order_id":"ord_024",
  "invoice":"INV-024",
  "total":52000,
  "currency":"IDR",
  "payment_status":"paid",
  "order_status":"processing",
  "refund_status":"none",
  "paid_at":"2026-12-24T07:05:00Z",
  "updated_at":"2026-12-24T07:06:00Z",
  "next_action":"wait_for_product",
  "case_id":null
}
~~~

| Kondisi | Respons atau tindakan antarmuka |
|---|---|
| QUOTE_CHANGED atau QUOTE_EXPIRED | 409, kembali G2 dengan quote baru dan persetujuan ulang |
| INSUFFICIENT_BALANCE | 409, tawarkan R4 tanpa debit |
| CAPACITY_UNAVAILABLE | 503, jangan terbitkan QR atau debit |
| PAYMENT_UNCERTAIN | 202, tampilkan instruksi tunggu dan cegah pembayaran kedua |
| Pembayaran tambahan | Pertahankan hasil order utama. Tambahkan daftar kasus dana ekstra dan refund per penerimaan |
| Bukti belum tersedia | 409 RECEIPT_NOT_READY, tampilkan status dan bantuan |
| Laju polling tinggi | 429, beri jeda. Pembacaan status lokal tidak selalu memanggil penyedia |

## 3. Rute internal

| Rute | Izin | Aturan |
|---|---|---|
| GET /staff/dashboard | Operasional, keuangan | Agregat sesuai peran, usia data dan antrean tertua |
| GET /staff/cases/{id} | Petugas berizin | Kronologi tersamarkan, bukti sesuai hak dan tenggat |
| POST /staff/cases/{id}/assign | Supervisor | owner_id, reason, due_at |
| POST /staff/orders/{id}/check | Operasional | reason. Hanya cek hasil, deduplikasi tugas |
| POST /staff/products/sync | Operasional | type prepaid atau pasca, catat hasil sinkronisasi |
| POST /staff/prices/preview | Operasional | scope, role, margin, tampilkan kontribusi terendah dan SKU ditolak |
| POST /staff/prices/apply | Operasional | preview_id, version, reason, tolak pratinjau usang |
| POST /staff/refunds/{id}/submit | Keuangan | evidence_id, destination_id, reason. Jumlah dari receipt |
| POST /staff/refunds/{id}/decision | Penyetuju berbeda | decision approve/return, version, proof_id, reason |
| POST /staff/refunds/{id}/verify | Keuangan | attempt_ref, evidence_id. Harus cocok dengan sumber dana independen |
| GET /staff/reconciliation | Keuangan | date, source, selisih dan daftar kasus |
| POST /staff/sales-controls | Operasional berizin | scope, enabled, reason, proof_id. Tidak mematikan callback |
| POST /staff/roles | Admin akses | staff_id, role, reason, proof_id. Cegah eskalasi diri |

## 4. Adapter QRIS

Kontrak internal berikut wajib dipetakan ke dokumentasi dan sandbox gateway terpilih. Jangan menggunakan contoh internal sebagai payload resmi.

| Fungsi | Masukan → hasil normalisasi |
|---|---|
| createCharge | merchant_ref, total, IDR, expires_at → provider_id, qr, merchant_name, actual_expiry |
| getCharge | merchant_ref atau provider_id → status, paid_at, daftar penerimaan aktual |
| verifyEvent | byte asli dan header → validitas, identitas merchant, lingkungan dan event |
| refund / getRefund | receipt_ref, attempt_ref, amount → status dan bukti bila didukung. Jika tidak, jalur manual dengan persetujuan |
| fetchSettlement | periode dan cursor → gross, fee, adjustment, net, bank_ref, settled_at |

POST /webhooks/qris menerima format resmi gateway. Contoh **setelah** verifikasi dan normalisasi:

~~~json
{
  "event_id":"evt_demo_024",
  "merchant_ref":"pay_024",
  "provider_id":"charge_024",
  "receipt_ref":"funds_024",
  "merchant_id":"merchant_demo",
  "environment":"sandbox",
  "status":"paid",
  "currency":"IDR",
  "amount":52000,
  "paid_at":"2026-12-24T07:05:00Z"
}
~~~

Validasi signature, akun, lingkungan, referensi, data waktu dan nominal. Jika suatu field tidak tersedia, cari bukti melalui API penyedia. Signature gagal tidak mengubah dana. Event sah yang belum cocok disimpan untuk ditelusuri. Beri ACK sesuai kontrak setelah inbox commit. Saat database gagal, gunakan respons yang memicu retry sesuai kontrak dan pulihkan lewat rekonsiliasi. Bedakan ID pengiriman event dari ID uang aktual.

**Syarat pemilihan gateway.** Minta bukti tertulis penerimaan bisnis PPOB dan deposit, tarif lengkap, ketentuan pencairan, pencarian saat create timeout, expiry, ID dana, verifikasi callback, pembayaran ganda, pembalikan, refund, laporan dan jalur eskalasi. Uji setiap kemampuan sebelum mengaktifkan jalur terkait. MDR menjadi biaya merchant sesuai [Bank Indonesia](https://www.bi.go.id/id/publikasi/ruang-media/cerita-bi/Pages/mdr-QRIS.aspx).

## 5. Pemasok aktif

- VIPayment melayani prabayar dan game. Staf menyinkronkan produk melalui POST /api/products/sync/vipayment dan memeriksa saldo melalui GET /api/products/balance/vipayment.
- POST /api/webhooks/vipayment memeriksa X-Client-Signature lalu mencari transaksi VIPayment berdasarkan trxid. Cek ulang memakai type=status. Jika trxid tidak tersedia, eskalasikan tanpa pembelian ulang.
- PremiumKita melayani produk premium melalui POST /api/products/sync/premium. Riwayat pemasok lama tetap disimpan dan tidak diteruskan ke pemasok aktif.

