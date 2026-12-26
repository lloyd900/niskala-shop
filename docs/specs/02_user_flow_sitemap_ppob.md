# 02 · User flow, sitemap dan wireframe Web PPOB

**Dasar** [PRD v1.1](prd_web_ppob_v1.1.md) · **Status** Usulan desain MVP · [Buka simulasi interaktif](02_wireframe_ppob.html)

Gunakan simulasi tanpa data pribadi. Pilih peran di atas, lalu klik aksi dalam layar. Panel skenario di bawah layar menggantikan kejadian dari bank atau pemasok. Semua nominal, nama, waktu dan nomor adalah contoh. Kode layar di bawah menghubungkan simulasi dengan peta navigasi. Layar bertanda *pendukung* dijelaskan dalam dokumen saja.

## 1. Sitemap dan navigasi

| Area | Halaman utama → turunan | Akses |
|---|---|---|
| Publik | G1 Beranda → Pulsa, Data, Token PLN → G2 Konfirmasi → G3 Verifikasi → G4 QRIS | Guest. Lewati G3 jika sesi sudah terverifikasi |
| Transaksi | G5 Status → G6 Struk atau G7 Pemeriksaan → G8 Refund → G9 Bukti refund | Sesi pemilik. Nomor invoice saja tidak memberi akses |
| Bantuan | H1 Temukan transaksi → H2 Verifikasi → status terkini. H3 Tiket → riwayat balasan dan eskalasi | Pencarian umum, hasil privat |
| Informasi | *Pendukung* Identitas usaha, kontak dan jam CS, privasi, syarat, salah tujuan, refund, pengumuman gangguan | Publik dari footer dan checkout |
| Akun | *Pendukung* Masuk, undangan pilot atau daftar publik → verifikasi email → buat PIN → R1 | Pendaftaran mandiri setelah pilot |
| Reseller | R1 Ringkasan → R2 Beli → R3 PIN → G5 atau R4 Deposit → R5 QR → R6 Bukti kredit | Reseller aktif |
| Riwayat | R7 Mutasi → filter pembelian, deposit, koreksi → bukti terkait | Hanya milik sendiri |
| Pengaturan | *Pendukung* Profil, perangkat, ganti atau pulihkan PIN, logout semua sesi, tutup akun | Verifikasi ulang untuk tindakan sensitif |
| Internal | *Pendukung* Login + MFA → A1 Operasi → A2 Detail kasus → A3 Pengajuan → A4 Persetujuan → A5 Verifikasi hasil | Menu dan aksi mengikuti izin masing-masing petugas |
| Pengelolaan | *Pendukung* Katalog dan margin, rekonsiliasi, laporan, log audit, staf dan peran | Hak terpisah per fungsi |

**Navigasi ponsel.** Beranda, Transaksi, Bantuan dan Akun. Reseller mendapat pintasan Deposit dan Mutasi di ringkasan. Pada langkah bayar, prioritaskan satu tombol utama dan akses bantuan. Kembali dari aplikasi bank harus membuka invoice aktif. Memuat ulang halaman mengambil keadaan server tanpa mengulangi POST.

## 2. Alur dan keputusan

### Guest · FR-01, 02, 04, 07–08

1. **G1** Pilih kategori, isi tujuan, periksa operator atau nama tersamarkan, pilih nominal. SKU gangguan tidak bisa dipilih. Jika operator tidak cocok, izinkan koreksi. Produk serupa yang masih diproses memunculkan tautan ke transaksi lama.
2. **G2** Baca tujuan lengkap, manfaat produk, harga akhir dan konsekuensi salah tujuan. Edit kembali ke G1 tanpa kehilangan pilihan. Jika harga berubah, tampilkan harga lama dan baru lalu minta persetujuan ulang.
3. **G3** Verifikasi kontak pemulihan dengan OTP terbatas. Pada produksi, tampilkan kontak tersamarkan, waktu kirim ulang dan opsi koreksi. Cek kapasitas lagi sebelum menerbitkan QR. Jika gagal, jangan buat tagihan baru tanpa memeriksa hasil sebelumnya.
4. **G4** Tampilkan merchant, total, QR, kedaluwarsa WIB, unduh dan petunjuk satu ponsel. Tombol cek hanya membaca status. Jika waktu habis, sembunyikan QR dan periksa pembayaran. Izinkan buat ulang hanya setelah tagihan lama dipastikan tidak dibayar.
5. **G5** Dana sudah masuk. Tampilkan pembaruan terakhir dan larangan bayar ulang. Sukses → G6. Timeout → G7. Gagal definitif → G8. Pembayaran terlambat atau ganda masuk G7 untuk dana yang belum terselesaikan.
6. **G6** Tampilkan bukti sesuai SKU, token hanya untuk pemilik, salin, cetak atau simpan PDF. Jika produk belum diterima, buka sengketa H3 dengan invoice terhubung. Jangan kirim ulang otomatis.

**Kembali tanpa sesi.** H1 menerima nomor invoice → H2 memberi pesan generik terlepas dari keberadaan invoice → OTP valid untuk kontak tersimpan membuka posisi aktual. Kontak hilang → H3 dengan prosedur verifikasi CS. Jangan ungkap kontak, produk atau tujuan sebelum verifikasi.

### Reseller · FR-03, 06, 10

- **Beli** R1 → R2 konfirmasi tujuan, harga reseller dan saldo proyeksi → R3 PIN → debit atomik → G5. PIN salah tetap di R3 dengan batas percobaan. Saldo tidak cukup → R4 tanpa debit. Sukses → G6. Gagal definitif → G9 dengan referensi kredit di R7.
- **Deposit** R4 tampilkan minimum, maksimum, sisa limit dan kredit bersih → R5 bayar → R6 setelah verifikasi nominal dan pemilik → R7. Ketidakcocokan → G7. Deposit tidak memulai pembelian. Kembali ke R2 untuk menyetujui harga terbaru dan memasukkan PIN lagi.
- **Pemulihan akun** Verifikasi tambahan → reset → cabut sesi lama → notifikasi pemilik. Akun dibekukan masih memiliki jalur bantuan dan penjelasan akses dana.

### Staf · FR-10–11

| Petugas | Urutan kerja | Batas |
|---|---|---|
| CS | Cari tiket → lihat kronologi tersamarkan → beri pembaruan dan tenggat berikutnya → eskalasi | Tidak meminta OTP, PIN atau SN |
| Operasional | A1 urutkan berdasarkan umur dan risiko → A2 periksa bukti pembayaran dan hasil pemasok → teruskan kasus | Timeout tetap diperiksa. Tidak ada tombol kirim ulang bebas |
| Keuangan | A3 cocokkan jumlah, identitas pemilik, tujuan dan bukti → ajukan refund dengan alasan | Prioritaskan kanal asal. Manual hanya jika diperlukan |
| Penyetuju | A4 tinjau independen → autentikasi ulang → setujui atau kembalikan untuk koreksi | Tolak pengaju yang sama, termasuk lewat API |
| Keuangan | A5 cek hasil transfer → simpan referensi dan bukti → G9 | Hasil tidak pasti tetap terbuka. Jangan transfer ulang |
| Admin akses | *Pendukung* Pilih staf → tinjau perubahan izin → MFA → audit | Tidak otomatis memperoleh kewenangan dana |

**Target kasus.** Buat tiket otomatis setelah 15 menit tanpa kepastian. Untuk kegagalan definitif berbayar, kredit reseller atau buat kasus Guest dalam 1 menit. Tinjau Guest dalam 4 jam layanan dan ajukan dalam 1 hari kerja setelah data lengkap. Tampilkan tenggat nyata sesuai jam layanan dan kalender kerja.

## 3. Wireframe pendukung

| Layar | Atas | Isi utama | Aksi dan umpan balik |
|---|---|---|---|
| Login dan keamanan | Judul, kanal resmi | Email, sandi, perangkat dan sesi | Masuk, lupa sandi, cabut sesi. Pesan gagal generik |
| Katalog internal | Waktu sinkronisasi, status pemasok | Filter SKU, modal, margin dua peran, kontribusi dan status manual | Pratinjau perubahan → blokir rugi → konfirmasi dan audit |
| Rekonsiliasi | Hari dan status pencocokan | Gateway, bank, jurnal, pemasok, selisih per referensi | Buka tiket, tetapkan pemilik. Tidak mengubah saldo otomatis |
| Bantuan | Nomor tiket dan status | Kronologi, bukti tersamarkan, jam CS dan pembaruan berikut | Balas, eskalasi. Rahasia dilarang dalam lampiran |
| Gangguan | Cakupan dan waktu mulai | Pesanan terdampak dan estimasi pembaruan | Nonaktifkan penjualan terdampak. Status dan bantuan tetap terbuka |

## 4. Uji jalan prototipe

| Mulai | Jalur yang dicoba | Yang diperiksa saat tinjauan |
|---|---|---|
| Guest | G1 → G2 → G3 → G4 → G5 → G6 | Tujuan dan harga konsisten, bukti mudah ditemukan |
| Guest | G4 → QR berakhir → pembayaran terlambat → G7 | Tidak ada ajakan bayar lagi |
| Guest | G5 → gagal definitif → G8 → G9 | Nominal, pemilik kasus dan status pengembalian jelas |
| Reseller | R1 → R4 → R5 → R6 → R7 | Kredit deposit terpisah dari pembelian |
| Reseller | R1 → R2 → R3 → G5 → gagal → G9 → R7 | Saldo kembali dan kedua mutasi terlihat |
| Internal | A1 → A2 → A3 → A4 → A5 | Pengusul dan penyetuju berbeda, bukti diperlukan sebelum selesai |

**Batas simulasi.** Pergantian peran dan hasil provider adalah kontrol tinjauan desain. Tidak ada autentikasi nyata, QR aktif, penyimpanan permanen atau perpindahan dana. Uji penerimaan U01–U16 pada PRD tetap harus dijalankan terhadap implementasi. Nama merchant, batas deposit dan waktu contoh perlu diganti dengan konfigurasi yang disahkan.
