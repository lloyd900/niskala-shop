# PRD v1.1 — Web PPOB Hybrid

**Status** · Usulan revisi untuk tinjauan produk dan teknis  
**Acuan** · PRD v1.0, 24 Desember 2026  
**Cakupan** · Web mobile-first, VIPayment dan PremiumKita, QRIS dinamis dan saldo reseller dalam rupiah

Versi dokumen dan nomor rilis produk berdiri sendiri. Revisi ini mempertahankan dua jalur pembelian dan mengusulkan peluncuran bertahap. Nominal batas, target waktu dan ambang operasional di bawah adalah usulan internal. Pemilik produk harus menyetujuinya sebelum peluncuran.

## 1. Janji kepada pelanggan

Pelanggan dapat memeriksa tujuan dan total sebelum membayar, menemukan transaksi kembali, memahami posisi dananya, serta meminta bantuan tanpa membagikan PIN, OTP atau token produk. Setiap pembayaran yang diterima harus berujung pada produk yang terpenuhi, pengembalian yang terbukti, atau kasus terbuka dengan penanggung jawab dan jadwal pembaruan.

| Pengguna | Kebutuhan utama | Ukuran keberhasilan |
|---|---|---|
| Guest | Beli tanpa akun dari satu ponsel | Bisa kembali dari aplikasi bank dan membuka struk |
| Reseller | Menjual berulang dengan saldo yang dapat diaudit | Setiap debit, kredit dan koreksi bisa ditelusuri ke bukti |
| CS | Menjawab keluhan dengan cepat | Mengetahui kejadian terakhir dan tindakan berikut tanpa melihat rahasia |
| Keuangan dan operasional | Menjaga dana dan kelangsungan layanan | Selisih terdeteksi, ada pemilik kasus dan tindak lanjut |

## 2. Tahapan rilis

| Tahap | Fitur yang tersedia | Syarat aktivasi |
|---|---|---|
| Pilot terbatas | Pulsa, data, token PLN, Guest QRIS, reseller undangan dengan deposit QRIS, struk, CS dan panel operasional | Seluruh kontrol dana dan akses lulus uji, batas volume pilot disetujui |
| MVP publik | Fitur pilot dan pendaftaran reseller mandiri | Rekonsiliasi pilot bersih selama 7 hari berturut-turut, tanpa insiden dana terbuka yang melewati SLA |
| Perluasan | E-wallet, game, PLN pascabayar, PDAM, BPJS dan internet per kategori, struk berlogo toko dan laporan laba reseller | Uji tiap kategori, persetujuan penyedia, aturan biaya dan kegagalan tervalidasi |
| Lanjutan | Multi-provider, VA, WhatsApp, Bluetooth, tier, referral, H2H | PRD terpisah |

Fitur dapat dinonaktifkan per kategori, SKU, jalur bayar dan peran. Selama pemeliharaan, status, struk, bantuan, webhook dan penyelesaian dana tetap berjalan. Jika izin atau kontrak deposit belum jelas, luncurkan Guest saja setelah jalurnya lolos verifikasi.

## 3. Pengalaman bertransaksi

### FR-01 · Katalog dan harga

- Sinkronkan daftar harga pemasok secara terjadwal dan manual sesuai batas API. Catat waktu sukses, jumlah perubahan dan kegagalan. Respons kosong atau rusak tidak boleh menghapus katalog terakhir.
- Cari dan filter berdasarkan produk, kategori, operator dan nominal. Tampilkan isi paket, masa aktif, syarat wilayah, nominal yang diterima dan total harga sesuai peran. Tandai gangguan dan nonaktifkan pembelian.
- SKU hanya dijual jika aktif di sisi buyer, seller dan admin, data harga masih layak, margin cukup dan dana tersedia. Sinkronisasi tidak boleh membatalkan penonaktifan manual. Jika data melewati batas usia yang disetujui, hentikan checkout terkait.
- Server menghitung harga saat konfirmasi. Jika harga atau detail berubah sejak layar pilihan, tampilkan perbedaan dan minta persetujuan ulang sebelum membuat tagihan.

### FR-02 · Guest

1. Pilih produk dan masukkan tujuan. Normalisasi nomor Indonesia tanpa menghilangkan nol awal ID lain. Sarankan operator bila dikenali dan izinkan koreksi. Validasi sesuai SKU di server. Untuk PLN tampilkan nama tersamarkan bila verifikasi tersedia.
2. Tampilkan tujuan lengkap untuk diperiksa pemesan, produk, total akhir, masa berlaku, serta risiko salah tujuan. Pelanggan dapat kembali mengedit. Beri peringatan jika ada pesanan serupa yang belum selesai.
3. Verifikasi satu kontak pemulihan melalui OTP email untuk sesi Guest sebelum QR diterbitkan. Jelaskan kegunaannya. Pelanggan tetap tanpa akun. Simpan sesi aman agar pengguna tidak perlu mengulang OTP pada setiap pembelian dalam sesi yang sama.
4. Setelah konfirmasi, simpan pesanan, harga dan reservasi dana pemasok. Terbitkan QR dinamis dengan nominal, nama merchant yang seharusnya terlihat di aplikasi pembayaran, nomor invoice dan waktu berakhir berdasarkan jam server. Jika pembuatan QR timeout, cari tagihan lama dahulu.
5. Sediakan unduh QR, petunjuk impor gambar bila aplikasi bank mendukungnya dan alternatif pindai dari perangkat lain. Pengguna dapat menyalin nomor invoice. Tampilkan cara menemukan transaksi kembali sebelum meninggalkan web.
6. Saat kembali dari aplikasi pembayaran, muat status dari server. Perbarui otomatis dengan interval bertahap dan sediakan tombol cek manual. Tombol “Saya sudah bayar” hanya memicu pemeriksaan. Jangan meminta pembayaran kedua saat hasil belum pasti.
7. Setelah sukses, tampilkan bukti sesuai produk, tombol salin token bila ada, cetak atau simpan PDF, dan bantuan. Jangan mensyaratkan adanya SN untuk semua SKU. Jika token wajib belum tersedia, buka kasus pemenuhan dan cegah pengiriman ulang.

### FR-03 · Reseller dan deposit

- Registrasi, verifikasi email, login, pemulihan akun, pengaturan PIN transaksi, riwayat sesi dan keluar dari semua perangkat. Terapkan verifikasi tambahan pada perangkat baru, reset PIN dan aktivitas berisiko. Batasi percobaan dengan jeda bertahap dan beri tahu pemilik saat kredensial berubah.
- Tampilkan saldo tersedia, dana tertahan bila ada, serta riwayat order, deposit dan mutasi terpisah. Setiap mutasi memuat waktu, jenis, referensi, jumlah dan saldo sesudahnya.
- Untuk deposit, tampilkan batas minimum, maksimum, limit harian, nominal bayar dan saldo yang akan masuk. Kredit sebesar nominal terkonfirmasi tepat sekali ke pemilik tagihan. Deposit tidak memicu order pemasok. Pembayaran yang tidak cocok masuk pemeriksaan.
- Untuk pembelian, tampilkan saldo sebelum dan sesudah, minta PIN, cek ulang status akun, harga, limit dan saldo secara atomik. Jika saldo kurang, tolak tanpa debit dan tawarkan deposit. Setelah deposit, pelanggan harus mengonfirmasi kembali pembelian.
- Saldo MVP hanya untuk belanja di platform. Transfer antaranggota dan tarik tunai tidak tersedia. Syarat penutupan akun, pengembalian sisa dana dan penanganan akun dibekukan wajib disahkan sebelum deposit dibuka.

### FR-04 · Invoice, bantuan dan kenyamanan

Nomor invoice hanya untuk pencarian. Detail, struk PDF dan SN memerlukan sesi Guest yang berhak atau akun pemilik. Pemulihan Guest memakai nomor invoice dan OTP ke kontak terverifikasi yang tersimpan. Gunakan respons umum untuk pencarian gagal, batasi percobaan dan sediakan prosedur CS bila kontak hilang. Jangan menampilkan rahasia di URL, analitik, cache publik atau notifikasi.

| Keadaan | Pesan yang ditampilkan | Tindakan |
|---|---|---|
| Menunggu konfirmasi | “Sudah bayar? Kami sedang memeriksa pembayaran. Jangan bayar lagi.” | Cek status, bantuan |
| Dana diterima | “Pembayaran diterima. Produk sedang diproses.” | Lihat pembaruan terakhir |
| QR berakhir | “QR sudah berakhir. Jika dana terpotong, cek pembayaran dulu.” | Cek pembayaran, buat ulang setelah aman |
| Perlu pemeriksaan | “Kami sedang menelusuri transaksi ini.” | Nomor tiket dan waktu pembaruan berikutnya |
| Refund berjalan | “Pengembalian Rp… sedang diproses.” | Metode tersamarkan, estimasi, tiket |
| Selesai | “Transaksi berhasil.” | Lihat bukti, salin token atau laporkan kendala |

Desain untuk lebar 320 piksel ke atas, koneksi lambat dan navigasi keyboard. Gunakan label jelas, status berbentuk teks, fokus terlihat, kontras memadai dan target sentuh minimal 44 × 44 piksel. Pertahankan input nonrahasia saat jaringan putus. Tampilkan waktu dalam WIB dan simpan di sistem dalam UTC.

Footer dan halaman bantuan memuat identitas pengelola, kanal CS resmi, jam layanan, privasi, syarat layanan, kebijakan salah tujuan, refund dan jalur eskalasi. Tampilkan versi kebijakan yang disetujui saat transaksi. CS tidak pernah meminta OTP, PIN atau token PLN.

## 4. Harga dan perlindungan dana

### FR-05 · Harga dan laba

MDR ditanggung merchant sesuai [ketentuan Bank Indonesia](https://www.bi.go.id/id/publikasi/ruang-media/cerita-bi/Pages/mdr-QRIS.aspx). Jangan menambahkan biaya khusus QRIS atau memotong kredit deposit untuk membebankan MDR kepada pelanggan. Gunakan tarif aktual sesuai kategori merchant dan kontrak. Hindari pencatatan ganda bila tarif gateway sudah mencakup MDR.

| Komponen | Aturan |
|---|---|
| Harga prabayar | Modal katalog + margin komersial per peran. Prioritas konfigurasi SKU, kategori, lalu default |
| Kontribusi estimasi Guest | Harga jual − modal − biaya pembayaran − biaya variabel lain |
| Kontribusi estimasi reseller | Harga jual − modal − alokasi biaya penerimaan deposit − biaya variabel lain |
| Hasil aktual | Rekonsiliasi dengan debit pemasok, refund dan biaya aktual. Pisahkan laba kontribusi dari laba bersih setelah biaya operasional |

Simpan uang dalam rupiah bulat atau desimal tetap tanpa float. Tetapkan pembulatan sesuai penyedia. Simpan versi aturan harga, modal, total, estimasi biaya, batas modal dan waktu kedaluwarsa pada order. Blokir publikasi jika kontribusi di bawah minimum positif yang disetujui. Admin melihat simulasi sebelum menerapkan perubahan massal.

Contoh uji dengan tarif ilustratif 0,7% dan pembulatan ke rupiah terdekat. Harga Rp501.500 dikurangi modal Rp500.000 dan biaya Rp3.511 menghasilkan rugi Rp2.011 sebelum biaya lain. Sistem menolak harga ini.

Setelah QR terbit, total pelanggan tetap. Periksa modal sebelum menerbitkan QR. Bila biaya berubah, jangan menagih selisih. Pastikan transaksi belum terpenuhi sebelum memulai refund.

### FR-06 · Likuiditas dan pembukuan

- Pantau terpisah saldo pemasok, dana gateway belum cair, kas tersedia, kewajiban saldo reseller, kewajiban refund dan dana pelanggan yang menunggu pemenuhan. Deposit reseller dicatat sebagai kewajiban saat diterima. Jangan menghitungnya sebagai omzet penjualan.
- Kapasitas jual = saldo pemasok terkonfirmasi dikurangi cadangan minimum dan komitmen yang belum tercermin pada saldo tersebut. Reservasi per order dibuat atomik sebelum QR atau debit. Batasi jumlah QR aktif per sesi dan tujuan untuk mencegah penahanan kapasitas.
- Lepaskan reservasi sekali saat tagihan dipastikan tidak dibayar atau order batal tanpa eksekusi. Saat pemasok mendebit, cocokkan reservasi dengan debit agar tidak dihitung dua kali. Jika saldo kedaluwarsa atau kapasitas kurang, tahan penjualan baru dan beri tahu operator.
- Gunakan jurnal berpasangan yang seimbang per kejadian keuangan. Mutasi saldo bersifat append-only. Koreksi melalui entri kompensasi beralasan dengan referensi entri asli. Kunci baris saldo, cegah saldo negatif dan pastikan satu efek keuangan per referensi bisnis.

## 5. Siklus transaksi dan integrasi

### FR-07 · Status yang terpisah

| Objek | Jalur normal | Pengecualian |
|---|---|---|
| Pembayaran | pending → paid | pending → expired atau failed. Dana terkonfirmasi setelah batas waktu masuk late_payment |
| Order | waiting_payment → queued → processing → success | waiting_payment → cancelled jika belum dibayar. Gagal definitif → failed. Hasil meragukan → manual_review |
| Deposit | waiting_payment → credited | cancelled atau manual_review. Kredit hanya setelah verifikasi |
| Refund | none → required → processing → completed | processing → failed jika gagal definitif. Hasil tidak pasti tetap dalam pemeriksaan |

Pembayaran saldo langsung tercatat paid bersama debit dan order queued. Pembayaran yang telah diterima tetap tercatat paid meski refund selesai. Status final tidak mundur karena event lama. Konflik bukti membuka kasus terpisah dengan riwayat lengkap. Perubahan manual memerlukan hak akses dan alasan.

Bedakan waktu bayar penyedia dan waktu webhook tiba. Bila dibayar tepat waktu tetapi webhook terlambat, validasi ulang status, kapasitas dan kelayakan order sebelum melanjutkan. Bila benar-benar terlambat, jangan otomatis membeli produk atau mengkredit saldo. Buka kasus dan kembalikan dana jika tidak bisa dipenuhi. Pembayaran ganda yang benar-benar masuk dicatat terpisah dan kelebihannya dikembalikan.

### FR-08 · Pemrosesan tepat sekali dari sisi pelanggan

1. Satu niat checkout memiliki kunci idempotensi terikat sesi atau akun dan isi permintaan. Pengulangan mengembalikan hasil lama. Kunci sama dengan isi berbeda ditolak. Pisahkan nomor invoice, ID pembayaran, ID event dan ref_id pemasok.
2. Verifikasi webhook sesuai penyedia pada body asli. Cocokkan merchant, lingkungan, referensi, mata uang, nominal dan status. Jika data kurang, verifikasi melalui API resmi sebelum mengakui pembayaran.
3. Simpan event tervalidasi secara tahan gangguan sebelum memberi respons sukses. Deduplicate berdasarkan ID event dan kendala unik efek bisnis. Event berbeda untuk pembayaran yang sama tetap hanya menghasilkan satu kredit atau order.
4. Catat perubahan keuangan, status dan tugas antrean dalam satu transaksi basis data melalui transactional outbox. Pekerja mengambil tugas dengan penguncian. Jangan menahan kunci saldo selama panggilan jaringan.
5. Jika pengiriman VIPayment belum pasti, cek status dengan trxid asli. Tanpa trxid, lakukan pemeriksaan manual. Jangan mengirim ulang pesanan atau mengembalikan dana secara otomatis.
6. Setiap 5 menit, cari QR belum terkonfirmasi, pembayaran tanpa tugas, antrean macet, order pending, deposit belum dikreditkan dan refund tertunda. Pemeriksaan eksternal mengikuti batas API. Setelah 15 menit tanpa kepastian, buat tiket dan tampilkan waktu pembaruan berikutnya.

### FR-09 · Pascabayar pada tahap perluasan

Fitur pascabayar dinonaktifkan. Pengaktifan kembali memerlukan pemasok dan kontrak API baru.

Tampilkan nama tersamarkan, periode, rincian dan total. Ikat inquiry ke pemilik, tujuan, SKU dan ref_id. Cegah dua pembayaran aktif untuk tagihan dan periode sama. Masa QR harus lebih pendek dari sisa validitas inquiry dengan jeda aman. Jangan mengasumsikan 15 menit berlaku untuk semua produk. Gunakan referensi inquiry saat membayar. Jika kedaluwarsa atau total berubah setelah dana diterima, tahan eksekusi dan selesaikan dana lama sebelum menawarkan transaksi baru.

## 6. Refund dan pengaduan

### FR-10 · Penyelesaian dana

| Kasus | Tindakan wajib |
|---|---|
| Reseller didebit, gagal definitif | Kembalikan seluruh harga jual ke saldo asal dalam satu transaksi dengan jurnal refund dan status completed |
| Guest sudah bayar, gagal definitif | Buat kasus otomatis tanpa menunggu klaim. Prioritaskan kanal asal jika didukung. Tampilkan jumlah penuh, tiket dan estimasi |
| Refund manual | Verifikasi pemilik dan bukti pembayaran melalui kanal aman. Periksa tujuan, pisahkan pembuat dan penyetuju, simpan referensi transfer serta bukti tersamarkan |
| Refund timeout | Cek hasil transfer sebelumnya sebelum mencoba lagi. Jangan tandai selesai hanya karena permintaan terkirim |
| Sukses tetapi produk belum diterima | Buka sengketa pemasok dengan bukti dan waktu kejadian. Cegah pembelian ulang otomatis |
| Salah tujuan atau pembayaran dibalik penyedia | Tinjau bukti, eskalasi ke penyedia dan sampaikan hasil. Jangan menjanjikan pembatalan produk terkirim atau mendebit saldo sepihak |

Target pilot dihitung sejak kegagalan definitif. Refund saldo maksimal 1 menit. Kasus Guest tercipta dalam 1 menit, ditinjau manusia dalam 4 jam layanan dan diajukan maksimal 1 hari kerja setelah data lengkap. Tampilkan estimasi dana masuk sesuai penyedia dan perbarui kasus terbuka sekurangnya setiap hari kerja. Eskalasi otomatis bila target terlewati. Semua keputusan menyertakan alasan, waktu dan pihak yang bertanggung jawab.

## 7. Panel internal dan keamanan

### FR-11 · Hak akses minimum

| Peran | Wewenang | Pembatasan |
|---|---|---|
| CS | Cari transaksi tersamarkan, kelola tiket | Tidak dapat melihat PIN, OTP, token atau memindahkan dana |
| Operasional | Sinkronisasi SKU, margin, pemeliharaan, cek status | Tidak dapat mengirim ulang produk secara bebas |
| Keuangan | Rekonsiliasi, ajukan refund dan koreksi | Tidak dapat menyetujui pengajuan sendiri |
| Penyetuju | Periksa bukti dan otorisasi tindakan sensitif | Wajib autentikasi ulang dan alasan |
| Administrator akses | Kelola akun staf dan peran | Tidak otomatis memperoleh akses ke dana |

Dashboard menampilkan omzet sukses, kontribusi, biaya, refund, saldo pemasok, kewajiban, transaksi tertua, antrean dan selisih. Tindakan sensitif dicatat bersama aktor, waktu, nilai sebelum dan sesudah, alasan dan ID kasus. Larang akun staf bersama. Jika dua petugas belum tersedia, nonaktifkan jalur manual yang memerlukan persetujuan ganda sampai tersedia prosedur yang disahkan.

### NFR-01 · Perlindungan akun dan data

- MFA wajib untuk staf. Hash kata sandi dan PIN dengan algoritme adaptif melalui pustaka teruji. OTP sekali pakai, berumur pendek dan dibatasi percobaannya. Rotasi sesi setelah login dan cabut sesi setelah pemulihan akun.
- Wajib HTTPS, cookie Secure, HttpOnly dan SameSite, perlindungan CSRF, validasi server serta pemeriksaan kepemilikan pada setiap akses termasuk PDF. Batasi login, OTP, invoice, inquiry dan checkout per akun, sesi, tujuan dan IP.
- Pisahkan lingkungan uji dan produksi, gunakan IP keluar terdaftar sesuai konfigurasi pemasok, simpan rahasia di luar repositori, rotasi saat insiden. Tolak webhook tanpa verifikasi di produksi.
- Simpan hanya data yang diperlukan. Enkripsi data sensitif dan cadangan. Panel rutin hanya menampilkan log tersamarkan. Jika payload asli diperlukan untuk sengketa, batasi akses, enkripsi, catat pembukaan dan hapus sesuai jadwal retensi. Jangan catat OTP, PIN, kunci API atau token akses.
- Sebelum produksi, sahkan peta data, dasar penggunaan, jadwal retensi per jenis data, kanal permintaan akses atau penghapusan dan prosedur insiden. Selaraskan penghapusan dengan kewajiban penyimpanan catatan keuangan.

## 8. Operasi dan pengukuran

### NFR-02 · Pemantauan dan pemulihan

- Rekonsiliasi harian per referensi antara gateway, settlement bank, jurnal internal, mutasi reseller dan laporan pemasok. Pisahkan dana belum cair dari selisih tak terjelaskan. Buat tiket per selisih, tetapkan pemilik dan waktu penyelesaian. Jangan mengubah saldo otomatis untuk menutup selisih.
- Peringatkan petugas saat saldo rendah, lonjakan kegagalan, antrean tertahan, webhook gagal, jurnal tidak seimbang atau refund melewati target. Insiden debit ganda atau akses data lintas pelanggan menghentikan jalur terdampak segera. Pertahankan bukti, umumkan gangguan dan rekonsiliasi sebelum membuka kembali.
- Cadangan terenkripsi harian dan pemulihan ke titik waktu. Target kehilangan data maksimal 5 menit dan pemulihan layanan 2 jam. Uji pemulihan sebelum pilot dan tiap kuartal. Setelah pemulihan, cocokkan transaksi eksternal sebelum mengaktifkan pekerja pengiriman.

| KPI pilot | Target dan cara ukur |
|---|---|
| Kecepatan prabayar | Persentil ke-95 maksimal 15 detik dari paid_at hingga produk tersedia untuk transaksi sukses. Laporkan juga jumlah pending, gagal dan durasi gangguan |
| Integritas dana | Nol saldo negatif, debit, kredit, pengiriman atau refund ganda. Audit harian per referensi dan saldo |
| Dana tertelusur | 100% pembayaran terkonfirmasi terkait order, deposit atau kasus terbuka. Semua kegagalan berbayar memiliki catatan refund |
| Ketersediaan | Minimal 99,5% per bulan untuk checkout, status dan webhook, diukur terpisah melalui pemantauan eksternal |
| Dukungan | Ukur persentase respons dan refund sesuai target serta umur kasus tertua tiap hari |

## 9. Uji penerimaan wajib

Jalankan di lingkungan uji dengan data sintetis. Simpan bukti status, jumlah panggilan pemasok, jurnal, saldo akhir dan tampilan pelanggan. Kegagalan kontrol dana atau akses memblokir rilis terkait.

| ID | Skenario | Hasil yang harus terbukti |
|---|---|---|
| U01 | Klik bayar dua kali dan ulangi setelah koneksi putus | Satu invoice dan satu permintaan pembayaran untuk niat yang sama |
| U02 | Dua pembelian Rp80.000 serentak dengan saldo Rp100.000 | Satu berhasil didebit, saldo Rp20.000, satu ditolak |
| U03 | Event deposit Rp100.000 dikirim 10 kali dengan ID berbeda | Saldo bertambah Rp100.000 dan satu jurnal kredit |
| U04 | Signature salah, nominal berbeda atau merchant berbeda | Tidak ada kredit atau pengiriman, anomali tercatat |
| U05 | Webhook hilang atau datang setelah QR berakhir | Pemeriksaan menemukan dana dan membedakan waktu bayar dari waktu notifikasi |
| U06 | Server mati setelah debit sebelum pengiriman | Tugas pulih, tidak ada debit kedua |
| U07 | Pemasok timeout lalu mengirim sukses | Satu produk, tanpa refund dan tanpa referensi baru |
| U08 | Respons gagal definitif dan webhook gagal bersamaan | Satu refund saldo atau satu kasus Guest |
| U09 | Harga naik atau saldo pemasok habis | Tidak ada tagihan tambahan, tidak ada QR baru tanpa kapasitas, dana lama ditelusuri |
| U10 | Guest lain mengetahui nomor invoice atau URL PDF | Detail, kontak, SN dan PDF tetap terlindungi |
| U11 | Refund timeout atau petugas menyetujui pengajuan sendiri | Transfer kedua dicegah dan persetujuan sendiri ditolak |
| U12 | Pengguna pindah aplikasi, menutup tab dan memulihkan invoice | Bisa kembali melalui verifikasi tanpa membuat order baru |
| U13 | Cadangan dipulihkan dengan pembayaran yang belum tercatat lokal | Rekonsiliasi menemukan selisih sebelum pekerja diaktifkan |
| U14 | Inquiry kedaluwarsa atau tagihan sudah dibayar di kanal lain | Tidak ada pembayaran ganda, dana yang diterima ditangani melalui kasus |
| U15 | Dua pembayaran riil masuk untuk pesanan sama | Hanya satu pemenuhan, kelebihan masuk jalur pengembalian |
| U16 | Uji layar kecil dan jaringan lambat | Total, tujuan, waktu tersisa dan bantuan terbaca tanpa gulir horizontal |

## 10. Keputusan sebelum menerima dana nyata

| Penanggung jawab | Bukti yang harus tersedia |
|---|---|
| Pemilik bisnis dan kepatuhan | Konfirmasi tertulis cakupan PPOB, deposit reseller, ketentuan saldo, verifikasi pelanggan, kewajiban perizinan, privasi dan perlindungan konsumen yang berlaku |
| Bisnis dan keuangan | Gateway terpilih, tarif aktual, jadwal cair, limit, dukungan refund, pembayaran terlambat, sengketa, serta cadangan dana |
| Produk dan CS | Kanal OTP dan pemulihan, jam layanan, petugas eskalasi, teks kebijakan, waktu respons dan uji dari satu ponsel |
| Operasional | Batas deposit dan transaksi, kapasitas pilot, usia maksimum data harga dan saldo, margin minimum, ambang peringatan serta penanggung jawab tiap shift |
| Teknik | Kontrak API, pemetaan kode status resmi, batas retry, diagram data, migrasi, uji konkurensi, pemulihan, rekonsiliasi dan prosedur penghentian |

**Kesesuaian dengan starter.** Pertahankan Node.js, Hono dan PostgreSQL selama memenuhi uji. Skema awal memiliki satu harga jual produk dan satu status transaksi. Rancang migrasi untuk harga per peran, snapshot order, pembayaran, deposit, refund, reservasi, jurnal, event, outbox, tiket serta audit akses. Cocokkan saldo awal dan transaksi lama sebelum perpindahan. Hindari menganggap status lama yang ambigu sebagai bukti dana diterima.

**Urutan kerja berikutnya.** Tetapkan kontrak pembayaran dan batas bisnis, susun alur layar termasuk kondisi gagal, finalkan ERD dan API, lalu jalankan uji penerimaan dan simulasi operasi. Dokumen ini mendefinisikan kebutuhan produk. Kesiapan produksi memerlukan bukti uji dan persetujuan pada tabel di atas.
