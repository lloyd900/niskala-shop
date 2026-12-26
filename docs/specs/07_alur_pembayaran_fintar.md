# Niskala Shop · Arsip alur transaksi dan verifikasi Fintar

[Tonton rekaman Fintar Sandbox](08_niskala_fintar_sandbox.mp4) · [Tonton latihan lokal](alur%20transaksi.mp4) · [Coba antarmuka](06_niskala_shop.html) · [Syarat verifikasi Fintar](https://fintar.id/docs/verification)

> Arsip ini mendokumentasikan rekaman dan alat uji Fintar yang terpisah. Backend toko aktif menggunakan MeldaPay; panduan konfigurasinya ada di [README utama](../../README.md#menyambungkan-meldapay).

**Status per 24 Desember 2026** — Satu pembayaran tes Rp21.000 berhasil di Fintar Sandbox dan sudah direkam. Belum ada transaksi nyata, pengiriman pulsa, video yang diunggah, atau pengajuan yang dikirim.

| Video | Isi | Kegunaan |
|---|---|---|
| `08_niskala_fintar_sandbox.mp4` | Pembelian tamu melalui halaman Fintar Sandbox sampai lunas | Calon bukti integrasi. Tinjau dulu catatan di bawah |
| `alur transaksi.mp4` | Prototipe lokal untuk pembeli tamu dan reseller | Latihan saja. Jangan kirim sebagai bukti integrasi Fintar |

## Hasil rekaman Sandbox

| Hal | Hasil |
|---|---|
| Invoice | `NS-A467927F` |
| Produk dan tujuan | Pulsa Telkomsel Rp20.000, nomor uji 081200000000 |
| Total | Rp21.000 melalui QRIS, sama di toko, halaman Fintar dan halaman hasil |
| Pembayaran | Dipicu lewat simulasi resmi Sandbox, lalu dikonfirmasi lunas oleh API Fintar |
| Video | 36 detik, 1440 × 1000, tanpa suara |

Pemeriksaan memakai cuplikan setiap 2 detik. Label mode tes dan nama merchant NISKALA SHOP terlihat jelas. Data pribadi dan kunci API tidak terlihat pada cuplikan. Pemilik tetap perlu menonton video sampai selesai sebelum membagikannya.

**Selesaikan atau pertimbangkan sebelum mengirim**

- [ ] Sediakan situs usaha aktif berisi produk dan harga. Situs ini belum ada.
- [ ] Tinjau label "Demo" dan tulisan "Harga, akun, dan transaksi hanya simulasi" yang masih terlihat di toko dalam video. Peninjau bisa mempertanyakannya.
- [ ] Tinjau halaman sukses Fintar yang sempat menampilkan tautan kembali ke 127.0.0.1 dan ID transaksi tes. Ini bukan rahasia, tetapi menunjukkan toko belum online.

Rekaman ini hanya membuktikan jalur sukses. Webhook dari Fintar, QR kedaluwarsa, deposit reseller, dan pengiriman lewat Digiflazz belum diuji dengan layanan aslinya.

## Draf penjelasan untuk kolom penggunaan Fintar

> Niskala Shop berencana memakai QRIS Fintar untuk menerima pembayaran pembelian produk digital seperti pulsa, paket data, dan token listrik. Pelanggan memilih produk, memasukkan nomor tujuan, memeriksa harga, lalu membayar melalui halaman Fintar. Setelah server kami memverifikasi pembayaran, pesanan diteruskan ke pemasok dan pelanggan dapat memeriksa hasilnya melalui invoice.

Jika deposit reseller ikut diajukan, jelaskan juga rencana berikut dan konfirmasikan kesesuaiannya kepada Fintar sebelum mengaktifkannya.

> Kami juga merencanakan pengisian saldo belanja reseller melalui QRIS. Saldo digunakan untuk pembelian produk di Niskala Shop, tanpa fitur transfer antarpengguna atau tarik tunai.

## Apa yang dilihat pembeli

| Tahap | Tindakan dan hasil |
|---|---|
| Pilih produk | Guest memilih pulsa Telkomsel Rp20.000 dan memasukkan nomor tujuan uji. |
| Konfirmasi | Pembeli meninjau nomor, nominal pulsa dan total harga jual Rp21.000. Nilai ini tetap sama di halaman pembayaran. |
| Tagihan | Server membuat satu permintaan pembayaran Sandbox dengan satu referensi pesanan dan kunci idempotensi. Browser membuka halaman resmi Fintar. |
| Pembayaran | Hasil uji dipicu melalui fasilitas simulasi resmi. Server memeriksa status transaksi langsung dari API Fintar. Kembali ke situs saja belum membuktikan pembayaran. |
| Lunas | Tampilkan Lunas jika transaksi Sandbox berstatus succeeded serta ID, nomor pesanan, mata uang, metode dan jumlah cocok. Rekaman uji berhenti di sini. Tidak ada pulsa yang dikirim. |
| Pemenuhan saat produksi | Rencana produksi memakai webhook tervalidasi dan cek status cadangan. Order berbayar masuk antrean Digiflazz satu kali. Tampilkan struk setelah sukses. Jika hasil belum pasti, cek ulang tanpa memesan atau membayar lagi. Gagal final memicu proses pengembalian dana. |

Untuk reseller, deposit dan pembelian terpisah. Contoh di video latihan lokal memakai saldo awal Rp75.000, ditambah deposit Rp50.000 menjadi Rp125.000. Pembelian token Rp51.500 setelah PIN menghasilkan saldo Rp73.500. Deposit tidak memicu pengiriman produk.

## Merekam ulang Sandbox

Ulangi hanya jika tampilan toko atau alurnya berubah. Setiap rekaman membuat transaksi tes baru dan menimpa `08_niskala_fintar_sandbox.mp4`, jadi salin video lama dahulu jika masih diperlukan.

1. Jika kunci tes belum terisi atau sudah diganti, masuk ke [dashboard Fintar](https://app.fintar.id/) sebagai pemilik akun dengan email terverifikasi. Pilih merchant yang benar, mode Sandbox, lalu Pengaturan → Developer. Gunakan kunci tes berawalan ft_test_. Jangan mengirim kunci lewat chat, merekam dashboard kunci, atau memakai kunci Live.
2. Isi FINTAR_TEST_KEY di file lokal `ppob-digiflazz-starter/frontend/.env.fintar.local`. File ini sudah dikecualikan dari Git. Jangan membagikan folder yang memuat rahasia.
3. Dari folder utama workspace di PowerShell, jalankan perintah berikut. Perintah terakhir membuat satu pembayaran **tes** di akun merchant dan menjalankan simulasi sukses resmi. Pastikan kamu mengizinkan transaksi tes itu sebelum menjalankannya.

~~~powershell
Set-Location .\ppob-digiflazz-starter\frontend
$env:FFMPEG_PATH = 'C:\Users\akunt\Documents\Codex\2026-12-12\capcut-0-3-7-is-already\work\ffmpeg.exe'
node test/fintar.mjs --check
node test/fintar.mjs
~~~

Perekam menggunakan Chrome dan FFmpeg lokal. Jika lokasi FFmpeg berubah, sesuaikan FFMPEG_PATH. Jika kode frontend berubah, jalankan npm run build dahulu. Perintah --check mengirim formulir checkout di Chrome dengan Fintar tiruan dan menguji aturan pencocokan, tanpa menghubungi Fintar. Tulisan "Tagihan Fintar Sandbox diterima" pada mode ini berasal dari tiruan tersebut. Rekaman sebenarnya membutuhkan koneksi internet dan kunci tes. Skrip terbatas pada satu SKU contoh dan tidak memanggil Digiflazz. Jika muncul kesalahan, cek transaksi di Sandbox sebelum mencoba lagi.

4. Jika alur berhasil, periksa file `08_niskala_fintar_sandbox.mp4` di folder utama. Pastikan produk, tujuan contoh, harga, halaman Fintar bertanda tes dan status lunas terlihat utuh. Pastikan tidak ada data pribadi atau kredensial.
5. Sediakan situs usaha aktif yang dapat diperiksa, berisi produk dan harga. File HTML lokal tidak dapat dibuka peninjau dari luar. Setelah ditinjau pemilik, unggah video Sandbox ke tempat yang bisa dibuka peninjau, uji akses tautan tanpa login, lalu tempel tautan HTTPS di formulir.

Rujukan teknis resmi untuk [membuat transaksi](https://fintar.id/docs/api/transactions/create), [menjalankan simulasi Sandbox](https://fintar.id/docs/api/test-mode), serta [integrasi QRIS di website](https://fintar.id/panduan/integrasi-qris-website).
