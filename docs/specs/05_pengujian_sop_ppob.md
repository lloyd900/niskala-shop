# 05 · Rencana pengujian dan SOP operasional PPOB

Draf 0.1 · [PRD](prd_web_ppob_v1.1.md) · [Layar](02_user_flow_sitemap_ppob.md) · [ERD](03_arsitektur_erd_ppob.md) · [API](04_kontrak_api_ppob.md)

**Status awal seluruh uji sistem di bawah adalah belum dijalankan.** Simulasi wireframe hanya membantu meninjau urutan layar. Kelulusan pilot membutuhkan bukti dari implementasi dan lingkungan uji penyedia.

## 1. Persiapan

1. QA mencatat versi aplikasi, migrasi, konfigurasi fitur, zona waktu, versi pemetaan kode dan ID pengujian. Pakai basis data terisolasi, email uji, merchant sandbox dan kredensial pengembangan. Blokir koneksi produksi.
2. Buat dua Guest, dua reseller, CS, operator, pengaju keuangan, penyetuju terpisah dan admin akses. Gunakan ID baru untuk tiap uji. Siapkan saldo reseller Rp100.000, harga Guest Rp52.000, reseller Rp51.000, modal Rp50.000 kecuali disebut lain.
3. Gunakan simulator untuk urutan event, jam, timeout dan kegagalan proses yang tidak disediakan sandbox. Tandai bukti simulator secara terpisah. Ulangi kontrak penting pada sandbox resmi.
4. Simpan request_id, invoice, ID internal, urutan event, jumlah eksekusi bisnis, mutasi sebelum dan sesudah, jurnal serta tangkapan layar tersamarkan. Jangan menyimpan OTP, rahasia, token atau kontak asli dalam laporan.
5. Setelah setiap kasus, periksa saldo tidak negatif, debit = kredit per jurnal, tidak ada efek ganda, dan setiap dana masuk terkait order, kredit, refund atau kasus aktif. Pulihkan fixture sebelum kasus berikut.

## 2. Matriks penerimaan

P0 memblokir rilis jalur terkait. P1 harus diperbaiki atau diberi keputusan risiko tertulis dengan pemilik dan tenggat. U14 memblokir pembukaan pascabayar. Uji keamanan akses dan integritas dana tidak dapat dikecualikan.

| ID | Prioritas · layar | Langkah pengujian | Bukti lulus |
|---|---|---|---|
| U01 | P0 G2 | Kirim dua POST dengan kunci sama, putus koneksi lalu ulangi. Ubah quote dengan kunci lama | Satu checkout dan tagihan, replay menunjuk ID sama, perubahan mendapat 409 |
| U02 | P0 R3 | Dua niat berbeda Rp80.000 bersamaan dari Rp100.000 | Satu debit, satu penolakan, saldo Rp20.000 dan satu tugas produk |
| U03 | P0 R5 | Kirim 10 event berbeda atas penerimaan deposit sama Rp100.000 | Satu kredit, saldo akhir Rp200.000, tanpa fulfilment |
| U04 | P0 G4 | Uji terpisah signature tidak sah, merchant lain dan nominal keliru | Tidak ada pemenuhan. Dana sah tidak cocok masuk kasus dan akun sementara |
| U05 | P0 G4 | Hilangkan callback, tunda callback pembayaran tepat waktu dan lakukan pembayaran setelah batas | Rekonsiliasi menemukan dana. Waktu bayar menentukan hasil, dana terlambat ditinjau |
| U06 | P0 R3 | Matikan pekerja setelah commit debit lalu ulangi saat respons pemasok hilang | Debit sekali, pekerjaan pulih, referensi sama, satu produk |
| U07 | P0 G5 | Timeout, pending 15 menit lalu sukses dan event pending lama | Tiket terbentuk, hasil akhir sukses, tanpa refund atau regresi status |
| U08 | P0 G5 | Kirim gagal final serentak dari respons dan webhook pada kedua peran | Reseller kembali Rp100.000, Guest satu kasus Rp52.000, masing-masing dalam 1 menit |
| U09 | P0 G2 | Naikkan modal sebelum konfirmasi dan sesudah QR. Sisakan kapasitas untuk satu dari dua order | Persetujuan ulang sebelum QR, batas modal sesudah QR, reservasi tidak berlebih |
| U10 | P0 H1 | Buka detail dan PDF milik Guest lain, uji OTP kedaluwarsa dan sesi dicabut | Data privat tidak terlihat, respons generik, percobaan dibatasi |
| U11 | P0 A4 | Pengaju mencoba menyetujui sendiri. Lalu penyetuju sah menyetujui dan transfer timeout | Aksi pertama ditolak, satu transfer belum pasti, tidak ada status selesai prematur |
| U12 | P1 H2 | Tinggalkan browser saat bayar, tutup tab dan pulihkan dari perangkat lain | OTP valid membuka posisi terkini tanpa QR atau debit baru |
| U13 | P0 A1 | Pulihkan cadangan sebelum pembayaran terakhir. Jalankan pencocokan dengan pekerja berhenti | Dana yang hilang lokal ditemukan, bukti pemulihan tercatat dan tidak ada pengiriman ulang |
| U14 | P0 perluasan | Inquiry kedaluwarsa atau sudah dibayar di kanal lain, uji dua periode | Tidak ada bayar ganda, admin dihitung sekali, dana lama ditelusuri |
| U15 | P0 G7 | Dua receipt berbeda masing-masing Rp52.000 untuk tagihan sama | Dua penerimaan tercatat, satu produk, Rp52.000 berlebih masuk jalur refund |
| U16 | P1 semua | Uji lebar 320, 375 dan 768 piksel, keyboard, koneksi lambat dan gagal muat | Total, tujuan, tenggat, fokus dan bantuan terbaca, tanpa gulir horizontal |

### Pengujian tambahan sebelum pilot

| ID | Percobaan dan keluaran wajib |
|---|---|
| T01 | Tarik katalog kosong dan data kedaluwarsa. Pertahankan katalog terakhir dan hentikan penjualan SKU berisiko |
| T02 | Uji harga Rp501.500, modal Rp500.000 dan biaya Rp3.511. Kontribusi minus Rp2.011 harus diblokir |
| T03 | Sukses token tanpa token wajib. Buat kasus pemenuhan, cegah kirim ulang dan jangan tampilkan bukti palsu |
| T04 | Nonaktifkan penjualan saat callback masuk. Status, bantuan dan penyelesaian dana tetap berfungsi |
| T05 | Simulasikan settlement Rp52.000 dikurangi biaya Rp364. Bank menerima Rp51.636. Kurangi lagi Rp1 untuk memastikan selisih membuka kasus |
| T06 | Uji staf lintas peran, sesi setelah reset, masking log dan ekspor bukti. Semua tindakan terlarang ditolak dan diaudit |
| T07 | Jalankan beban sesuai puncak pilot yang disetujui selama 30 menit, lalu dua kali puncak selama 5 menit. Periksa antrean pulih, tidak ada dana ganda dan p95 normal memenuhi target |
| T08 | Uji gateway timeout saat membuat QR dan basis data gagal menerima callback. Pulihkan lewat referensi sebelumnya dan rekonsiliasi tanpa tagihan kedua |

Format catatan per eksekusi:

~~~text
ID uji / build / waktu WIB / pelaksana / lingkungan:
Fixture dan saldo awal:
Langkah dan hasil aktual:
Referensi transaksi dan tautan bukti tersamarkan:
Saldo akhir / selisih jurnal / jumlah efek bisnis:
Keputusan: BELUM DIUJI | LULUS | GAGAL | TERBLOKIR
Tiket perbaikan / pemilik / tenggat / hasil uji ulang:
~~~

## 3. SOP per shift

| Waktu | Pelaksana | Checklist dan bukti |
|---|---|---|
| Awal shift | Operasional | Cek kesehatan API, umur antrean, dana pemasok, kapasitas, callback, tiket lama dan jadwal petugas. Catat serah terima |
| Setiap 5 menit | Pekerja otomatis | Cari tagihan belum pasti, pembayaran tanpa tugas, deposit tertunda, lease habis dan refund macet. Patuhi interval provider |
| Saat kasus mencapai 15 menit tanpa kepastian | Operasional | Buat atau perbarui satu tiket, tetapkan pemilik dan tampilkan waktu pembaruan |
| Setiap hari kerja | CS dan keuangan | Perbarui kasus Guest terbuka, eskalasi tenggat terlewati, verifikasi bukti transfer |
| Tutup hari WIB | Keuangan dan pemeriksa kedua | Cocokkan laporan, saldo, settlement dan kasus. Catat pemilik setiap selisih |
| Akhir shift | Ketua shift | Serahkan kasus terbuka, tindakan terakhir, larangan tindakan dan jadwal berikutnya |
| Harian dan kuartalan | Teknik | Verifikasi cadangan harian. Uji restore sebelum pilot dan tiap kuartal |

### SOP A · Dana terpotong, status belum pasti

1. CS memverifikasi pemilik melalui sesi aman. Catat invoice dan waktu. Minta pelanggan menunggu tanpa membayar ulang.
2. Operator membaca receipt, callback dan hasil pencarian resmi gateway berdasarkan merchant_ref. Jangan mengakui pembayaran hanya dari tangkapan layar.
3. Jika pembayaran cocok, periksa outbox dan status pemasok dengan referensi lama. Jika terlambat, ganda, nominal salah atau tidak teridentifikasi, pisahkan dana terkait dan buka kasus.
4. Bila pemasok masih pending, tetap pantau. Jika diketahui sukses, periksa bukti produk. Gagal definitif masuk SOP B. Tutup tiket hanya setelah hasil terbukti dan pelanggan mendapat pembaruan.

### SOP B · Pengembalian

- **Reseller.** Dalam 1 menit setelah gagal definitif, periksa kredit harga jual ke wallet asal dan jurnal yang terhubung. Jika tidak ada, eskalasi segera. Periksa kunci bisnis sebelum pemulihan, hindari kredit manual paralel.
- **Guest.** Buat kasus dalam 1 menit, tinjau dalam 4 jam layanan dan ajukan maksimal 1 hari kerja sejak data lengkap. Utamakan kanal asal. Jika manual, pengaju memverifikasi pemilik dan tujuan melalui kanal aman. Penyetuju berbeda memeriksa bukti dan autentikasi ulang.
- **Hasil transfer.** Jika timeout, tahan upaya baru. Telusuri attempt_ref dan mutasi bank. Bila gagal definitif, dokumentasikan dan minta otorisasi upaya berikutnya. Setelah terbukti, rekam referensi, waktu, jumlah dan bukti tersamarkan. Beri tahu pelanggan dan cocokkan saat tutup hari.

### SOP C · Rekonsiliasi

1. Tetapkan batas hari WIB dan simpan waktu cut-off tiap penyedia. Ambil penerimaan bruto, biaya, penyesuaian, refund, settlement, bank, laporan pemasok, jurnal dan mutasi.
2. Cocokkan per referensi dan jumlah. Saldo akhir wallet = saldo awal + kredit − debit. Saldo pemasok akhir = awal + pengisian + koreksi bersih − debit produk. Piutang gateway akhir = awal + dana diterima − biaya − refund via gateway − pencairan bersih ± penyesuaian.
3. Pisahkan transaksi beda periode dari selisih yang tidak terjelaskan. Jangan kurangi refund bank manual dari piutang gateway. Telusuri kasus selisih sampai bukti tersedia. Koreksi melalui entri kompensasi yang disetujui.
4. Pemeriksa kedua menandatangani ringkasan jumlah dan nilai transaksi, daftar selisih, tiket, pemilik dan tenggat. Hari dengan selisih tak terjelaskan tidak dihitung sebagai hari pilot bersih.

### SOP D · Insiden dan pemulihan

| Tingkat usulan | Contoh | Tindakan dan syarat pulih |
|---|---|---|
| Kritis | Debit ganda, akses lintas pemilik, jurnal tidak seimbang | Hentikan jalur terdampak segera, amankan bukti dan akses, tunjuk koordinator. Aktifkan kembali setelah penyebab diperbaiki, transaksi cocok dan uji terkait lulus |
| Tinggi | Gateway terganggu, saldo pemasok rendah, antrean membesar | Batasi checkout terkait, pertahankan webhook dan bantuan. Pulihkan setelah kapasitas, bukti pembayaran dan antrean tervalidasi |
| Normal | Kendala satu pelanggan tanpa indikasi sistemik | Buat tiket, tetapkan tenggat, eskalasi jika berulang atau melampaui target |

Saat pemulihan basis data, isolasi penulis lama dan pekerja eksternal. Pulihkan ke instans terpisah, ukur selisih titik pemulihan terhadap insiden (target maksimal 5 menit) dan waktu layanan pulih (target 2 jam). Cocokkan event yang hilang dengan sumber eksternal sebelum membuka pekerja. Uji satu jalur terbatas, pantau efek ganda dan minta persetujuan teknik serta keuangan. Catat kronologi, dampak, kewajiban pemberitahuan yang perlu diperiksa dan tindak lanjut.

**Contoh pesan CS**  
“Pembayaran untuk invoice [nomor] sedang kami periksa. Mohon jangan membayar ulang. Tiket Anda [tiket]. Kami akan memberi kabar paling lambat [tanggal dan waktu WIB]. Petugas tidak akan meminta PIN, OTP atau token produk.”

## 4. Keputusan rilis

- [ ] Bisnis mengesahkan cakupan kontrak, ketentuan saldo, privasi, tarif, limit, cadangan dan kanal resmi. Deposit tetap mati bila persetujuan belum ada.
- [ ] Teknik menguji sandbox, migrasi dan pemulihan, memeriksa IP produksi, rahasia, MFA, alert dan kemampuan mematikan tiap jalur.
- [ ] QA melampirkan bukti seluruh uji yang berlaku. Setiap kegagalan dana atau akses memblokir jalur terkait.
- [ ] Keuangan dan CS memastikan dua petugas untuk refund manual, jadwal piket, kalender kerja, laporan dan prosedur eskalasi tersedia.
- [ ] Pemilik produk menyetujui batas volume dan nilai pilot, kriteria berhenti serta kontak koordinator. Mulai terbatas dengan reseller undangan bila disetujui.
- [ ] Buka pendaftaran publik setelah 7 hari berturut-turut rekonsiliasi bersih, tanpa kasus dana terbuka melewati SLA, serta persetujuan bisnis, teknik dan keuangan.

Pantau p95 dari paid_at ke produk tersedia (target maksimal 15 detik untuk prabayar sukses), umur pending, jumlah gagal dan cakupan pemetaan dana 100%. Ukur ketersediaan checkout, status dan webhook terpisah per bulan dengan target 99,5%. Durasi pilot singkat belum membuktikan target bulanan.

**Agenda tinjauan bersama** · Pilih gateway dan minta kontrak sandbox, sepakati batas dana pilot, tentukan jam CS dan penanggung jawab, kemudian putuskan apakah deposit reseller siap dibuka bersama Guest.
