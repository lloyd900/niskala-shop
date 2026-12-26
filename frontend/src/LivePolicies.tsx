// Halaman kebijakan toko. Isinya harus sesuai dengan yang benar-benar dilakukan server dan petugas toko.
import { useSupport } from './support'

/** Ganti tanggal ini setiap kali isi kebijakan berubah. */
const since='26 Desember 2026'

type Policy={name:string, intro:string, parts:[title:string,points:string[]][]}
export const policies:Record<string,Policy>={
  syarat:{name:'Syarat Layanan',intro:'Dengan memesan di Niskala Shop, kamu menyetujui ketentuan berikut.',parts:[
    ['Tentang toko',[
      'Niskala Shop menjual produk digital dari pemasok pihak ketiga, seperti paket aplikasi dan e-book.',
      'Nama dan logo merek adalah milik pemiliknya masing-masing. Niskala Shop bukan perwakilan resmi merek tersebut.']],
    ['Memesan',[
      'Kamu bisa membeli tanpa membuat akun.',
      'Periksa email, nomor, atau ID tujuan sebelum membayar. Produk dikirim ke tujuan yang kamu isi.',
      'Harga yang berlaku adalah harga saat pesanan dikonfirmasi. Pesanan yang belum dibayar hanya berlaku 1 jam.']],
    ['Pembayaran',[
      'Pembayaran memakai QRIS dan diproses oleh MeldaPay. Batas waktu bayar tertera di invoice.',
      'Pesanan diproses setelah sistem memastikan uang diterima. Tangkapan layar saja belum menjadi bukti pembayaran.']],
    ['Pengiriman',[
      'Hasil pesanan tampil di invoice. Sebagian paket dikerjakan oleh admin penyedia, jadi tidak selalu langsung terkirim.',
      'Invoice hanya bisa dibuka dari browser yang dipakai memesan, paling lama 30 hari. Simpan datanya setelah diterima.']],
    ['Pemakaian dan garansi',[
      'Masa aktif, batas pemakaian, dan garansi mengikuti keterangan di setiap paket.',
      'Garansi bisa hangus jika ketentuan paket dilanggar, misalnya mengganti kata sandi atau profil akun berbagi.']]
  ]},
  privasi:{name:'Kebijakan Privasi',intro:'Kami hanya meminta data yang diperlukan untuk memproses pesananmu.',parts:[
    ['Data yang kami terima',[
      'Tujuan pesanan, misalnya email, nomor HP, ID pemain, atau nomor pelanggan.',
      'Rincian pesanan dan pembayaran.',
      'Rekening atau dompet digital, hanya jika ada dana yang perlu dikembalikan.']],
    ['Penggunaan dan penerima data',[
      'MeldaPay menerima jumlah tagihan untuk membuat QRIS. Tujuan pesananmu tidak kami kirim ke MeldaPay.',
      'Tujuan pesanan diteruskan ke penyedia produk supaya pesanan bisa dikirim.',
      'Kami tidak menjual data pembeli dan tidak memakai cookie iklan atau pelacak.']],
    ['Live chat',[
      'Jika tersedia, chat baru terhubung ke tawk.to setelah kamu menekan Chat admin. tawk.to memproses pesan serta data koneksi dan dapat menyimpan cookie untuk menjalankan layanan.',
      'Kami tidak menyertakan nomor invoice secara otomatis. Jika diperlukan, salin nomor invoice saja. Jangan kirim PIN, kode OTP, kata sandi, atau kode voucher lewat chat.']],
    ['Cookie dan penyimpanan browser',[
      'Satu cookie sesi dipakai supaya hanya browsermu yang bisa membuka invoice. Cookie ini berlaku 30 hari.',
      'Nomor invoice juga dicatat di browsermu untuk menampilkan daftar transaksi.']],
    ['Penyimpanan dan hakmu',[
      'Data pesanan, termasuk isi invoice, disimpan untuk layanan bantuan, garansi, dan pembukuan.',
      'Nomor rekening untuk pengembalian dana dihapus setelah dananya dikirim. Yang tersisa hanya nama bank dan 4 angka terakhir.',
      'Kamu bisa meminta salinan, perbaikan, atau penghapusan datamu dengan menyebutkan nomor invoice. Data yang wajib disimpan menurut hukum tetap kami simpan.']]
  ]},
  pengembalian:{name:'Pengembalian Dana',intro:'Jika produk gagal dikirim setelah kamu membayar, uangmu dikembalikan penuh.',parts:[
    ['Dana dikembalikan jika',[
      'Pembayaran sudah diterima, tetapi produk gagal dikirim atau stoknya habis.',
      'Pesanan yang sama terbayar lebih dari satu kali. Kelebihannya dikembalikan.']],
    ['Dana tidak bisa dikembalikan jika',[
      'Produk sudah terkirim sesuai pesanan.',
      'Email, nomor, atau ID tujuan yang diisi pembeli salah dan produk sudah terkirim. Segera hubungi kami. Kami bantu menanyakannya ke penyedia, tetapi hasilnya tidak bisa dijanjikan.',
      'Akun bermasalah karena ketentuan paket dilanggar.']],
    ['Akun bermasalah',[
      'Selama masa garansi, perbaikan atau penggantian mengikuti keterangan paket. Kirim nomor invoice dan tangkapan layar masalahnya.',
      'Jika akun tidak bisa diperbaiki atau diganti, pengembalian dana kami tinjau satu per satu.']],
    ['Cara dan waktu',[
      'Pembayaran QRIS tidak bisa ditarik kembali otomatis, jadi dana ditransfer ke rekening atau dompet digital milikmu.',
      'Buka invoice pesanan itu di browser yang dipakai memesan, lalu isi rekening tujuan. Jika invoice tidak bisa dibuka, hubungi kami. Kami tidak pernah meminta PIN atau kode OTP.',
      'Dana ditransfer paling lambat 1 hari kerja setelah rekening diisi. Waktu masuknya mengikuti bank atau dompet digitalmu.',
      'Jumlah dan bukti pengembalian tampil di invoice.']]
  ]}
}

export function PolicyLinks(){
  return <>{Object.entries(policies).map(([id,{name}])=><a key={id} href={'#'+id}>{name}</a>)}</>
}

export function LivePolicy({id}:{id:string}){
  const support=useSupport()
  const {name,intro,parts}=policies[id]
  return <article className="narrow box policy">
    <h2>{name}</h2>
    <small>Berlaku sejak {since}</small>
    <p>{intro}</p>
    {parts.map(([title,points])=><section key={title}><h3>{title}</h3><ul>{points.map(point=><li key={point}>{point}</li>)}</ul></section>)}
    <section><h3>Hubungi kami</h3>
      <p>{support?<>Hubungi <a className="lime" href={support.href}>{support.label}</a> dan sebutkan nomor invoice jika ada.</>:<>Lihat kontak toko di halaman <a className="lime" href="#bantuan">Bantuan</a>.</>}</p></section>
  </article>
}
