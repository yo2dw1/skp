/**
 * © 2026 Yoyok Dwi Kurniarahman. Seluruh hak dilindungi.
 *
 * SKP Harian — laporan kinerja bulanan siap unggah ke e-kinerja BKN.
 *
 * Data tersimpan di Google Spreadsheet (tab Config, Tugas, Libur, Hari, Log).
 * Hasil: 1 PDF per laporan di folder Google Drive + link yang bisa langsung disalin.
 *
 * Pasang sebagai skrip terikat: Google Sheet > Extensions > Apps Script
 *   tempel Code.gs, Index.html, dan (opsional) Ttd.gs, lalu Deploy > Manage deployments >
 *   ikon pensil > Version: New version > Deploy (WAJIB tiap kali kode diganti).
 */

var TZ = 'Asia/Makassar';

var TAB = { CONFIG: 'Config', TUGAS: 'Tugas', LIBUR: 'Libur', HARI: 'Hari', LOG: 'Log', BUKTI: 'Bukti' };
var KEPALA_BUKTI = ['TANGGAL', 'LAPORAN', 'NO', 'JUDUL', 'URL', 'ID', 'ID_KECIL', 'KB', 'DIUNGGAH'];
var HARI_SINGKAT = ['Mgg', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
var BULAN_NAMA = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

var STATUS = {
  KERJA: 'KERJA', AKHIR_PEKAN: 'AKHIR_PEKAN', NASIONAL: 'NASIONAL',
  CUTI_BERSAMA: 'CUTI_BERSAMA', CUTI: 'CUTI', DINAS_LUAR: 'DINAS_LUAR'
};
var KODE_HARI = { KERJA: '', AKHIR_PEKAN: 'L', NASIONAL: 'L', CUTI_BERSAMA: 'C', CUTI: 'C', DINAS_LUAR: 'D' };
/** Isi kolom STATUS tab Libur: dari mana tanggal itu diketahui. */
var STATUS_LIBUR = {
  RESMI: 'RESMI', PRAKIRAAN: 'PRAKIRAAN',
  SUNTINGAN: 'SUNTINGAN ANDA', DIHAPUS: 'DIHAPUS ANDA'
};
var LABEL_STATUS = {
  KERJA: 'Hari Kerja', AKHIR_PEKAN: 'Sabtu / Minggu', NASIONAL: 'Libur Nasional',
  CUTI_BERSAMA: 'Cuti Bersama', CUTI: 'Cuti / Izin Pribadi', DINAS_LUAR: 'Dinas Luar'
};

/** Ukuran kertas landscape yang bisa dipilih di tab Pengaturan. */
var KERTAS = {
  FOLIO: { w: 1008, h: 612 },   // 14 x 8,5 inci — sama seperti lembar Excel contoh
  A4: { w: 842, h: 595 }
};

/** Warna baku laporan, diambil dari PDF contoh. */
var WARNA = {
  teks: '#000000', putih: '#ffffff', garis: '#000000',
  header1: '#fff2cc',   // sel "Uraian Tugas" laporan 1 (krem)
  header2: '#c6e0b4',   // laporan 2 (hijau muda)
  /* pita informasi di bawah tabel */
  pita: '#f4f4f4',      // latar panel
  grafik: '#4472c4',    // bulan yang sedang dicetak
  grafikLain: '#a6c0e8',// bulan lain yang sudah terisi
  grafikKosong: '#d9d9d9', // bulan tanpa isian
  rata: '#808080',      // garis rata-rata + sumbu
  saran: '#70ad47'      // batang capaian vs usulan
};

/**
 * Dua belas warna bulan — satu hue per bulan supaya grafik setahun tidak
 * monoton dan bulan mana pun bisa ditunjuk langsung dari warnanya. Diminta
 * user: "utk grafik tiap bulan bedakan warnanya ya, jangan monoton sama semua".
 * Hue disusun 30° per bulan (putaran penuh), saturasi/lightness dijaga agar
 * tetap terbaca saat dicetak hitam-putih (lightness berselang-seling).
 */
var WARNA_BULAN = (function () {
  var keluaran = [];
  for (var i = 0; i < 12; i++) {
    var h = (i * 30 + 205) % 360;                 // mulai biru, lalu berputar
    var s = 0.52 + (i % 3) * 0.06;                // 52/58/64%
    var l = i % 2 === 0 ? 0.42 : 0.55;            // gelap-terang berselang-seling
    keluaran.push(hslKeHex_(h, s, l));
  }
  return keluaran;
})();

/** Konversi HSL (h dalam derajat, s & l 0..1) ke '#rrggbb' huruf kecil. */
function hslKeHex_(h, s, l) {
  var c = (1 - Math.abs(2 * l - 1)) * s;
  var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  var m = l - c / 2;
  var t = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] :
    h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + t.map(function (v) {
    return Math.round((v + m) * 255).toString(16).replace(/^([\da-f])$/, '0$1');
  }).join('');
}

/**
 * Warna batang satu bulan. `tipis` = versi terang untuk lapisan laporan 2 pada
 * grafik tumpuk, jadi warna bulan tetap beda sekaligus kedua laporan terbedakan.
 */
function warnaBulan_(nomorBulan, tipis) {
  var h = ((Number(nomorBulan) - 1) * 30 + 205) % 360;
  var i = (Number(nomorBulan) - 1 + 12) % 12;
  var s = 0.52 + (i % 3) * 0.06;
  return hslKeHex_(h, tipis ? s * 0.82 : s, tipis ? 0.72 : (i % 2 === 0 ? 0.42 : 0.55));
}
/**
 * Blok warna kolom tanggal per status hari, sama seperti lembar Excel contoh:
 * merah = akhir pekan, merah muda = libur nasional, jingga = cuti, hijau = dinas luar.
 * Nilai yang sama dipakai Index.html supaya pratinjau = hasil PDF.
 */
var WARNA_BLOK = {
  AKHIR_PEKAN: { bg: '#ff0000', teks: '#ffffff' },
  NASIONAL: { bg: '#ff6699', teks: '#000000' },
  CUTI_BERSAMA: { bg: '#ffcc99', teks: '#000000' },
  CUTI: { bg: '#ffcc99', teks: '#000000' },
  DINAS_LUAR: { bg: '#00b050', teks: '#000000' }
};

/**
 * Tanda tangan pegawai & atasan: JPEG berlatar putih.
 * Sumber utama = berkas di Google Drive yang diunggah lewat Pengaturan > Tanda Tangan
 * (ID berkasnya disimpan di tab Config: TTD_PEGAWAI_FILE / TTD_ATASAN_FILE).
 * Cadangan = konstanta TTD_BASE64 / TTD_ATASAN_BASE64 di Ttd.gs (bila ada).
 */
/**
 * Versi yang tampil di pojok layar (getAppInfo().versi) — dipakai untuk memastikan
 * deployment user benar-benar sudah kode terbaru.
 * 2026.11.01-b : pengingat WhatsApp + skala (harian/mingguan/akhir bulan/tagihan bulan lalu)
 *                dan LINK PDF TETAP saat data direvisi (isi berkas Drive ditimpa di
 *                tempat, tidak lagi buang berkas lama + buat berkas baru).
 * 2026.11.01-c : revisi data benar-benar membuat PDF baru:
 *                - antrean permintaan di layar jadi FIFO (dulu permintaan ke-2 dan
 *                  ke-3 dibuang setelah 2 detik -> "Masih memproses permintaan
 *                  sebelumnya", PDF revisi tidak pernah terbentuk);
 *                - folder PDF dipatok lewat ID (dulu dicari berdasarkan nama saja ->
 *                  PDF masuk folder A, daftar file membaca folder B -> "0 file
 *                  ditemukan di folder SKP Laporan");
 *                - daftar file sekarang menjelaskan ALASAN kalau kosong, dan satu
 *                  laporan yang gagal tidak membatalkan laporan lainnya.
 * 2026.11.01-d : daftar file bisa dibaca & dirapikan:
 *                - tiap berkas membawa waktu DIBUAT dan waktu DIUBAH (revisi) +
 *                  ukurannya, diurutkan paling baru di atas, dan diberi tanda
 *                  "BARU" / "PERNAH DIREVISI";
 *                - ada daftar SEMUA PDF di folder + total kapasitasnya, supaya
 *                  berkas bulan lama bisa dilihat dan dibersihkan;
 *                - fungsi gantiNamaLaporan / hapusLaporan / hapusBanyakLaporan
 *                  (hapus = pindah ke Trash, masih bisa dipulihkan di Drive).
 * 2026.11.01-e : PDF hanya berisi bulan yang dicetak + hitungan bisa diperiksa:
 *                - angka yang diketik di hari libur TETAP dihitung dan TETAP
 *                  tercetak (dulu hilang dari kotak tapi sudah masuk JUMLAH,
 *                  jadi JUMLAH terlihat lebih besar daripada angka yang dilihat);
 *                - baris tanggal yang jatuh di bulan lain tidak lagi ikut bulan
 *                  yang diminta (tanggal dibaca dengan zona waktu spreadsheet,
 *                  bukan zona tetap);
 *                - nomor tugas yang dobel tidak dihitung dua kali;
 *                - pita "setahun" di PDF bisa dimatikan (PITA_SETAHUN = TIDAK)
 *                  supaya lembar Januari benar-benar hanya bicara Januari;
 *                - fungsi periksaHitungan() + tombol "Periksa Hitungan" di layar
 *                  untuk melacak selisih pada spreadsheet sendiri;
 *                - grafik bulanan diberi satu warna per bulan (bukan monoton).
 * 2026.11.01-f : surat & pesan WhatsApp pengingat membawa TAUTAN APLIKASI sehingga
 *                satu sentuhan langsung membuka isian bulan ini (URL Deploy dikenali
 *                otomatis; boleh ditimpa lewat URL_APLIKASI di tab Pengaturan), dan
 *                email dikirim dengan versi HTML supaya tautannya bisa ditekan;
 *                - perbaikan penting: menghapus angka di layar (nilai 0) sekarang
 *                  benar-benar menghapus barisnya di tab Log. Dulu kunci baris
 *                  disusun ulang ikut nilainya, jadi baris lama tertinggal dan
 *                  angka yang sudah dihapus tetap terhitung di JUMLAH (94 vs 96).
 * 2026.11.01-g : menu Pengingat tidak lagi error "t.getFunctionName is not a function":
 *                - daftar trigger dibaca lewat lapisan tahan-banting (objek biasa,
 *                  daftar yang melempar, atau trigger yang tidak bisa dihapus tidak
 *                  lagi membuat tab Pengingat mati — status memakai penanda yang
 *                  disimpan saat "Pasang Pengingat", dan layar menyebut jelas:
 *                  cek Apps Script > Triggers bila perlu);
 *                - pasangPengingat sekarang mengembalikan ok:false + alasan kalau
 *                  Apps Script menolak membuat trigger, dan tidak meninggalkan
 *                  penanda palsu; sama halnya untuk jadwal sinkronisasi libur
 *                  (pasangTriggerLibur, dan tombol Jadwalkan menampilkan alasannya);
 *                - kalimat "Email & pesan WhatsApp membawa tautan ..." sekarang
 *                  tampil baik saat pengingat terpasang maupun belum;
 *                - ringkasan di bawah grid menyebut TANGGAL libur yang terisi
 *                  (beserta jumlah tugasnya), bukan jumlah kotak, supaya angkanya
 *                  tidak terbaca ganda.
 *
 * 2026.12.06-a - Tanda tangan:
 *                - "Lepas tanda tangan" kini benar-benar melepas: cadangan Ttd.gs
 *                  ikut dimatikan lewat penanda TTD_PEGAWAI_OFF / TTD_ATASAN_OFF
 *                  (Config). Mengunggah / membubuhi tanda tangan baru otomatis
 *                  menghidupkannya lagi;
 *                - tanda tangan bisa digambar langsung di layar (jari / Apple
 *                  Pencil) lewat tombol "Bubuhi tanda tangan" (Index.html),
 *                  disimpan lewat simpanTtd yang sama.
 *
 * 2026.12.07-a - Ukuran & letak tanda tangan diseragamkan: pegawai dan atasan memakai
 *                kotak yang sama (115 x 56 pt), rasio asli terjaga, rata tengah, dasarnya
 *                tepat di atas nama; tidak lagi menimpa "Pegawai Ybs," walau gambarnya
 *                dipangkas rapat. Pratinjau layar mengikuti ukuran yang sama.
 *
 * 2026.12.07-b - Kotak tanda tangan: pilihan WARNA (hitam, biru tua, biru, merah tua,
 *                atau warna bebas) dan KETEBALAN garis; keduanya bisa diubah sesudah
 *                menulis dan diingat untuk lain waktu. Tidak ada perubahan di server.
 *
 * 2026.12.07-c - Kotak tanda tangan: pilihan JENIS PENA (pulpen, pena tinta, pena gel,
 *                spidol, kuas) di samping warna & ketebalan. Pena tinta dan kuas tebal-
 *                tipisnya mengikuti kecepatan goresan dan tekanan Apple Pencil. Semua
 *                bisa diganti sesudah menulis. Tidak ada perubahan di server.
 *
 * 2026.12.07-d - Susunan blok tanda tangan dirapikan: nama & NIP rata kiri, lurus di bawah
 *                "Mengetahui" dan "Pegawai Ybs," (sebelumnya terpusat sehingga tampak
 *                menjorok); gambar tanda tangan di tengah kotak tepat di atas nama.
 *                Pratinjau layar disamakan.
 *
 * 2026.12.07-e - Rencana Hasil Kerja (RHK) diganti mengikuti revisi di e-Kinerja BKN:
 *                Laporan 1 = RHK nomor 1 (pelayanan pemeriksaan radiologi bermutu...),
 *                Laporan 2 = RHK nomor 2 (kualitas pelayanan radiologi yang meningkat...).
 *                Teks ada di LAPORAN_META (RHK). JUDUL dan AKSI tidak diubah.
 */
var VERSI = '2026.12.07-e';

/* Kotak tanda tangan di PDF (pt) — sama untuk pegawai dan atasan. Ruang kosong di antara
   baris "Pegawai Ybs," dan nama sekitar 73 pt, jadi tingginya dijaga di bawah itu. */
var TTD_KOTAK_W = 115, TTD_KOTAK_H = 56;

/* Tanda tangan atasan (blok "Mengetahui"). Sama seperti TTD_BASE64: kosong = tanpa gambar. */

/* Lebar huruf (per 1000 em) Helvetica & Helvetica-Bold untuk karakter 32..126. */
var HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
var HELV_B = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];


/**
 * Daftar hari libur nasional + cuti bersama Indonesia 2026-2032.
 *
 * Tahun yang sudah punya SKB 3 Menteri ditandai RESMI (isinya persis ketetapan
 * pemerintah); tahun berikutnya PRAKIRAAN hasil hisab (hijriah tabuler, fase
 * bulan Meeus, komputus Gregorian) dan bisa meleset 1-2 hari. Cuti bersama
 * prakiraan memakai aturan yang dikalibrasi pada SKB 2026 & 2027: blok tiga hari
 * di sekitar Idul Fitri, lalu Imlek / Nyepi / Idul Adha / Waisak / Natal /
 * Kenaikan / Wafatnya Isa Al Masih masing-masing satu hari jembatan, maksimal
 * 8 hari (uji aturan: 8/8 tepat untuk 2026, 7/8 untuk 2027). Begitu SKB tahun
 * itu terbit, jalankan "Sinkronkan libur" di aplikasi atau tempel daftarnya —
 * baris prakiraan otomatis diganti yang resmi, baris suntingan Anda tidak disentuh.
 *
 * Dibangkitkan ulang dengan: node dev/bangkit-libur.js  (lalu node dev/tanam-libur.js --terapkan)
 */
var LIBUR = {
  '2026': {
    status: 'RESMI',
    sumber: 'SKB 3 Menteri (Menag, Menaker, Menpan-RB) No. 1/2025, 2/2025, 3/2025 — diumumkan 19 Sep 2025',
    hari: [
      { tanggal: '2026-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2026 Masehi' },
      { tanggal: '2026-01-16', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW' },
      { tanggal: '2026-02-16', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2026-02-17', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2577 Kongzili' },
      { tanggal: '2026-03-18', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Suci Nyepi' },
      { tanggal: '2026-03-19', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1948)' },
      { tanggal: '2026-03-20', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1447 H' },
      { tanggal: '2026-03-21', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1447 H' },
      { tanggal: '2026-03-22', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1447 H (hari kedua)' },
      { tanggal: '2026-03-23', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1447 H' },
      { tanggal: '2026-03-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1447 H' },
      { tanggal: '2026-04-03', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2026-04-05', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2026-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2026-05-14', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2026-05-15', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Kenaikan Isa Al Masih' },
      { tanggal: '2026-05-27', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1447 H' },
      { tanggal: '2026-05-28', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Adha 1447 H' },
      { tanggal: '2026-05-31', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2570 BE' },
      { tanggal: '2026-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2026-06-16', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1448 H' },
      { tanggal: '2026-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2026-08-25', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW' },
      { tanggal: '2026-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2026-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  },
  '2027': {
    status: 'RESMI',
    sumber: 'SKB 3 Menteri — diumumkan 15 Sep 2026 (18 libur nasional + 8 cuti bersama)',
    hari: [
      { tanggal: '2027-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2027 Masehi' },
      { tanggal: '2027-01-05', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1448 H' },
      { tanggal: '2027-02-05', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2027-02-06', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2578 Kongzili' },
      { tanggal: '2027-03-08', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1949)' },
      { tanggal: '2027-03-09', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1448 H' },
      { tanggal: '2027-03-10', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1448 H' },
      { tanggal: '2027-03-11', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1448 H (hari kedua)' },
      { tanggal: '2027-03-12', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1448 H' },
      { tanggal: '2027-03-15', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Fitri 1448 H' },
      { tanggal: '2027-03-25', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Wafatnya Isa Al Masih' },
      { tanggal: '2027-03-26', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2027-03-28', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2027-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2027-05-06', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2027-05-17', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1448 H' },
      { tanggal: '2027-05-18', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Idul Adha 1448 H' },
      { tanggal: '2027-05-19', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Waisak' },
      { tanggal: '2027-05-20', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2571 BE' },
      { tanggal: '2027-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2027-06-06', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1449 H' },
      { tanggal: '2027-08-15', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1449 H' },
      { tanggal: '2027-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2027-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2027-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' },
      { tanggal: '2027-12-26', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1449 H' }
    ]
  },
  '2028': {
    status: 'PRAKIRAAN',
    sumber: 'prakiraan hisab (SKB belum terbit), dibuat 2026-10-23',
    hari: [
      { tanggal: '2028-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2028 Masehi' },
      { tanggal: '2028-01-25', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2028-01-26', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2579 Kongzili' },
      { tanggal: '2028-02-25', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2028-02-27', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1449 H' },
      { tanggal: '2028-02-28', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1449 H (hari kedua)' },
      { tanggal: '2028-02-29', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2028-03-01', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2028-03-26', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1950)' },
      { tanggal: '2028-04-13', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Wafatnya Isa Al Masih' },
      { tanggal: '2028-04-14', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2028-04-16', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2028-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2028-05-05', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1449 H' },
      { tanggal: '2028-05-08', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Adha' },
      { tanggal: '2028-05-09', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2572 BE' },
      { tanggal: '2028-05-25', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih dan Tahun Baru Islam 1450 H' },
      { tanggal: '2028-05-26', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Kenaikan Isa Al Masih' },
      { tanggal: '2028-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2028-08-03', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1450 H' },
      { tanggal: '2028-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2028-12-14', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1450 H' },
      { tanggal: '2028-12-22', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2028-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  },
  '2029': {
    status: 'PRAKIRAAN',
    sumber: 'prakiraan hisab (SKB belum terbit), dibuat 2026-10-23',
    hari: [
      { tanggal: '2029-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2029 Masehi' },
      { tanggal: '2029-02-12', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2029-02-13', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2580 Kongzili' },
      { tanggal: '2029-02-14', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2029-02-15', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1450 H' },
      { tanggal: '2029-02-16', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1450 H (hari kedua)' },
      { tanggal: '2029-02-19', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2029-02-20', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2029-03-14', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Suci Nyepi' },
      { tanggal: '2029-03-15', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1951)' },
      { tanggal: '2029-03-30', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2029-04-01', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2029-04-24', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1450 H' },
      { tanggal: '2029-04-25', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Adha' },
      { tanggal: '2029-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2029-05-10', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2029-05-11', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Kenaikan Isa Al Masih' },
      { tanggal: '2029-05-15', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1451 H' },
      { tanggal: '2029-05-27', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2573 BE' },
      { tanggal: '2029-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2029-07-24', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1451 H' },
      { tanggal: '2029-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2029-12-04', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1451 H' },
      { tanggal: '2029-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2029-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  },
  '2030': {
    status: 'PRAKIRAAN',
    sumber: 'prakiraan hisab (SKB belum terbit), dibuat 2026-10-23',
    hari: [
      { tanggal: '2030-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2030 Masehi' },
      { tanggal: '2030-02-03', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2581 Kongzili' },
      { tanggal: '2030-02-04', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2030-02-05', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1451 H' },
      { tanggal: '2030-02-06', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1451 H (hari kedua)' },
      { tanggal: '2030-02-07', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2030-02-08', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2030-03-01', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Suci Nyepi' },
      { tanggal: '2030-03-04', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1952)' },
      { tanggal: '2030-04-14', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1451 H' },
      { tanggal: '2030-04-18', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Wafatnya Isa Al Masih' },
      { tanggal: '2030-04-19', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2030-04-21', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2030-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2030-05-04', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1452 H' },
      { tanggal: '2030-05-16', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Waisak' },
      { tanggal: '2030-05-17', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2574 BE' },
      { tanggal: '2030-05-30', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2030-05-31', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Kenaikan Isa Al Masih' },
      { tanggal: '2030-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2030-07-13', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1452 H' },
      { tanggal: '2030-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2030-11-23', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1452 H' },
      { tanggal: '2030-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2030-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  },
  '2031': {
    status: 'PRAKIRAAN',
    sumber: 'prakiraan hisab (SKB belum terbit), dibuat 2026-10-23',
    hari: [
      { tanggal: '2031-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2031 Masehi' },
      { tanggal: '2031-01-22', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2031-01-23', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2582 Kongzili' },
      { tanggal: '2031-01-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2031-01-25', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1452 H' },
      { tanggal: '2031-01-26', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1452 H (hari kedua)' },
      { tanggal: '2031-01-27', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2031-01-28', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2031-03-23', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1953)' },
      { tanggal: '2031-04-03', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1452 H' },
      { tanggal: '2031-04-04', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Adha' },
      { tanggal: '2031-04-11', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2031-04-13', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2031-04-23', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1453 H' },
      { tanggal: '2031-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2031-05-06', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Waisak' },
      { tanggal: '2031-05-07', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2575 BE' },
      { tanggal: '2031-05-22', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2031-05-23', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Kenaikan Isa Al Masih' },
      { tanggal: '2031-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2031-07-02', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1453 H' },
      { tanggal: '2031-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2031-11-12', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1453 H' },
      { tanggal: '2031-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2031-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  },
  '2032': {
    status: 'PRAKIRAAN',
    sumber: 'prakiraan hisab (SKB belum terbit), dibuat 2026-10-23',
    hari: [
      { tanggal: '2032-01-01', jenis: 'NASIONAL', nama: 'Tahun Baru 2032 Masehi' },
      { tanggal: '2032-01-13', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2032-01-14', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1453 H' },
      { tanggal: '2032-01-15', jenis: 'NASIONAL', nama: 'Hari Raya Idul Fitri 1453 H (hari kedua)' },
      { tanggal: '2032-01-16', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2032-01-19', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Fitri' },
      { tanggal: '2032-02-10', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Tahun Baru Imlek' },
      { tanggal: '2032-02-11', jenis: 'NASIONAL', nama: 'Tahun Baru Imlek 2583 Kongzili' },
      { tanggal: '2032-03-10', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Suci Nyepi' },
      { tanggal: '2032-03-11', jenis: 'NASIONAL', nama: 'Hari Suci Nyepi (Tahun Baru Saka 1954)' },
      { tanggal: '2032-03-22', jenis: 'NASIONAL', nama: 'Hari Raya Idul Adha 1453 H' },
      { tanggal: '2032-03-23', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Idul Adha' },
      { tanggal: '2032-03-26', jenis: 'NASIONAL', nama: 'Wafatnya Isa Al Masih' },
      { tanggal: '2032-03-28', jenis: 'NASIONAL', nama: 'Paskah' },
      { tanggal: '2032-04-12', jenis: 'NASIONAL', nama: 'Tahun Baru Islam 1454 H' },
      { tanggal: '2032-05-01', jenis: 'NASIONAL', nama: 'Hari Buruh Internasional' },
      { tanggal: '2032-05-06', jenis: 'NASIONAL', nama: 'Kenaikan Isa Al Masih' },
      { tanggal: '2032-05-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Hari Raya Waisak' },
      { tanggal: '2032-05-25', jenis: 'NASIONAL', nama: 'Hari Raya Waisak 2576 BE' },
      { tanggal: '2032-06-01', jenis: 'NASIONAL', nama: 'Hari Lahir Pancasila' },
      { tanggal: '2032-06-21', jenis: 'NASIONAL', nama: 'Maulid Nabi Muhammad SAW 1454 H' },
      { tanggal: '2032-08-17', jenis: 'NASIONAL', nama: 'Hari Kemerdekaan Republik Indonesia' },
      { tanggal: '2032-11-01', jenis: 'NASIONAL', nama: 'Isra Mikraj Nabi Muhammad SAW 1454 H' },
      { tanggal: '2032-12-24', jenis: 'CUTI_BERSAMA', nama: 'Cuti Bersama Natal' },
      { tanggal: '2032-12-25', jenis: 'NASIONAL', nama: 'Kelahiran Yesus Kristus (Natal)' }
    ]
  }
};

var DEFAULT_CONFIG = {
  NAMA: '',
  NIP: '',
  UNIT_KERJA: '',
  PANGKAT: '',
  JABATAN: '',
  UNIT_ORGANISASI: '',
  KOTA: '',
  CETAK_ATASAN: 'YA',
  ATASAN_JABATAN: '',
  ATASAN_NAMA: '',
  ATASAN_NIP: '',
  FOLDER: 'SKP Laporan',
  LINK_PUBLIK: 'YA',
  UKURAN_KERTAS: 'FOLIO',
  LAMPIRAN_BUKTI: 'YA',
  PITA_SETAHUN: 'YA',
  SUMBER_LIBUR_URL: '',
  SINKRON_LIBUR: 'TIDAK',
  PENGINGAT: 'TIDAK',
  PENGINGAT_JAM: '19',
  PENGINGAT_EMAIL: '',
  PENGINGAT_WA: '',
  PENGINGAT_SKALA: 'HARIAN,BULANAN',
  PENGINGAT_HARI: 'Jum',
  URL_APLIKASI: '',
  TTD_PEGAWAI_FILE: '', TTD_PEGAWAI_W: '', TTD_PEGAWAI_H: '',
  TTD_ATASAN_FILE: '', TTD_ATASAN_W: '', TTD_ATASAN_H: '',
  TTD_PEGAWAI_OFF: '', TTD_ATASAN_OFF: ''
};

/** [laporan, no, uraian, target bulanan, aktif] */
var DEFAULT_TUGAS = [
  [1, 1, 'Melakukan catatan pelayanan radiologi, upload hasil pada komputer/SIMRS/Buku', 167, 'YA'],
  [1, 2, 'Melakukan pemeriksaan CT scan non kontras', '', 'YA'],
  [1, 3, 'Mengolah citra pemeriksaan radiodiagnostik CT Scan', '', 'YA'],
  [1, 4, 'Mengolah film radiologi CT Scan', '', 'YA'],
  [1, 5, 'Melakukan pemeriksaan CT scan kontras', '', 'YA'],
  [2, 1, 'Menyusun laporan 5 tahunan sebagai Ketua', '', 'YA'],
  [2, 2, 'Menyusun laporan kinerja pelayanan radiologi sebagai Ketua', '', 'YA'],
  [2, 3, 'Menyusun program kerja pelayanan radiologi sebagai Ketua', '', 'YA'],
  [2, 4, 'Merencanakan penyelenggaraan pelayanan radiologi sebagai Ketua', '', 'YA'],
  [2, 5, 'Menyusun evaluasi 5 tahunan sebagai Ketua', '', 'YA'],
  [2, 6, 'Menyusun laporan tahunan sebagai Ketua', '', 'YA'],
  [2, 7, 'Menyusun evaluasi kinerja pelayanan radiologi sebagai Ketua', '', 'YA'],
  [2, 8, 'Mengevaluasi pemeliharaan alat-alat prosesing', '', 'YA'],
  [2, 9, 'Melakukan pemeliharaan dan perawatan peralatan radiodiagnostik', '', 'YA']
];

var LAPORAN_META = {
  1: {
    JUDUL: 'Daftar Kegiatan Laporan Capaian SPM Pelayanan Radiodiagnostik Canggih dan Imejing Diagnostik',
    RHK: 'Terwujudnya pelayanan pemeriksaan radiologi yang bermutu, tepat waktu, akurat, dan aman sesuai standar pelayanan rumah sakit',
    AKSI: 'Menyiapkan rekapan laporan kegiatan pelayanan penunjang medik'
  },
  2: {
    JUDUL: 'Daftar Kegiatan Laporan Pemeliharaan dan Perawatan Peralatan Radiodiagnostik',
    RHK: 'Terwujudnya kualitas pelayanan radiologi yang meningkat melalui evaluasi kualitas citra, ketepatan prosedur pemeriksaan, dan pengendalian pengulangan pemeriksaan',
    AKSI: 'Menyiapkan rekapan laporan pemeliharaan dan perawatan peralatan pelayanan penunjang'
  }
};

/* ==================================================================== */
/* Web app                                                              */
/* ==================================================================== */

function doGet() {
  ensureSetup();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('SKP Harian')
    /* viewport-fit=cover membuat aplikasi memakai layar penuh (termasuk area aman
       poni iPad/HP) dan dua meta "web app" di bawah membuat halaman dibuka tanpa
       bar browser setelah dipasang di layar utama.
       PENTING: Apps Script hanya mengizinkan empat nama addMetaTag —
       'viewport', 'apple-mobile-web-app-capable', 'mobile-web-app-capable' dan
       'google-site-verification'. Nama lain (theme-color, apple-mobile-web-app-title,
       description, ...) melempar "Tag meta yang Anda tentukan tidak diperbolehkan
       dalam konteks ini" dan web app tidak bisa dibuka. Meta yang tidak diizinkan
       itu tetap ada di Index.html (aman, hanya berlaku di dokumen aplikasi). */
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .addMetaTag('apple-mobile-web-app-capable', 'yes')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) {
    throw new Error('Jalankan skrip dari dalam Google Sheet (menu Extension > Apps Script), ' +
      'atau simpan ID spreadsheet pada File properties dengan kunci SPREADSHEET_ID.');
  }
  return SpreadsheetApp.openById(id);
}

function getTab_(ss, name) {
  var sh = ss.getSheetByName(name);
  return sh ? sh : ss.insertSheet(name);
}

function pad2_(v) { return ('0' + v).slice(-2); }

/** Tanggal lokal menjadi 'YYYY-MM-DD' (satu-satunya format yang dipakai aplikasi). */
function isoHari_(d) {
  return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
}

/**
 * Zona waktu spreadsheet — DIPAKAI untuk membaca sel tanggal.
 * Google menyimpan sel tanggal sebagai titik waktu, jadi tanggal "1-2-2026"
 * ditulis pada tengah malam menurut ZONA WAKTU SPREADSHEET. Kalau dibaca dengan
 * zona lain (mis. TZ='Asia/Makassar' sementara spreadsheet 'Australia/Sydney'),
 * tanggalnya bergeser satu hari dan baris 1 Februari bisa terbaca sebagai
 * 31 Januari — itulah cara isian bulan lain sempat masuk ke laporan Januari.
 * Karena itu sel tanggal SELALU dibaca memakai zona spreadsheet itu sendiri.
 */
var zonaSheetCache_ = null;
function zonaSheet_() {
  if (zonaSheetCache_) return zonaSheetCache_;
  try {
    var z = String(getSpreadsheet_().getSpreadsheetTimeZone() || '').trim();
    if (z) zonaSheetCache_ = z;
  } catch (e) { /* spreadsheet belum terpilih (mis. uji): pakai TZ skrip */ }
  return zonaSheetCache_ || TZ;
}

function isoOf_(value) {
  if (value === '' || value === null || value === undefined) return '';
  /* Date: komponen tanggal yang DILIHAT user di sel, bukan komponen UTC/jam skrip */
  if (value instanceof Date) return Utilities.formatDate(value, zonaSheet_(), 'yyyy-MM-dd');
  var s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  /* yyyy-M-D (tanpa nol) — bentuk yang sering muncul kalau kolomnya teks bebas */
  var iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return iso[1] + '-' + pad2_(iso[2]) + '-' + pad2_(iso[3]);
  var id = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (id) return id[3] + '-' + pad2_(id[2]) + '-' + pad2_(id[1]);
  return '';
}

/* ==================================================================== */
/* Setup & pembacaan data                                               */
/* ==================================================================== */

/** Penanda: cek kelengkapan tab Libur cukup sekali per eksekusi skrip. */
var sudahCekAcuan_ = false;
var sudahCekConfig_ = false;

function ensureSetup() {
  var ss = getSpreadsheet_();
  var cfg = getTab_(ss, TAB.CONFIG);
  if (cfg.getLastRow() === 0) {
    var rows = Object.keys(DEFAULT_CONFIG).map(function (k) { return [k, DEFAULT_CONFIG[k]]; });
    cfg.getRange(1, 1, 1, 2).setValues([['KUNCI', 'NILAI']]).setFontWeight('bold');
    cfg.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  else if (!sudahCekConfig_) {
    // Config lama belum punya kunci baru (mis. CETAK_ATASAN, TTD_*): tambahkan supaya terlihat & terbaca.
    sudahCekConfig_ = true;
    var sudahAda = {};
    cfg.getRange(2, 1, cfg.getLastRow() - 1, 1).getValues().forEach(function (r) {
      sudahAda[String(r[0]).trim().toUpperCase()] = true;
    });
    var kurang = Object.keys(DEFAULT_CONFIG).filter(function (k) { return !sudahAda[k]; })
      .map(function (k) { return [k, DEFAULT_CONFIG[k]]; });
    if (kurang.length) cfg.getRange(cfg.getLastRow() + 1, 1, kurang.length, 2).setValues(kurang);
  }
  var tg = getTab_(ss, TAB.TUGAS);
  if (tg.getLastRow() === 0) {
    tg.getRange(1, 1, 1, 5).setValues([['LAPORAN', 'NO', 'URAIAN TUGAS / LANGKAH KERJA', 'TARGET BULANAN', 'AKTIF']])
      .setFontWeight('bold');
    tg.getRange(2, 1, DEFAULT_TUGAS.length, 5).setValues(DEFAULT_TUGAS);
    tg.setColumnWidth(3, 420);
  }
  var lb = getTab_(ss, TAB.LIBUR);
  pastikanKolomLibur_(lb);
  if (lb.getLastRow() < 2) tanamLibur_(lb);
  else if (!sudahCekAcuan_) {
    // spreadsheet yang sudah pernah diisi tidak ikut mendapat tahun baru secara otomatis,
    // jadi cek sekali saja per pembukaan halaman: kalau ada tanggal acuan yang belum ada
    // di tab, sinkronkan (baris suntingan/hapus Anda tetap tidak disentuh).
    sudahCekAcuan_ = true;
    if (adaAcuanKurang_(lb)) sinkronLibur({ ss: ss, sh: lb });
  }
  var hr = getTab_(ss, TAB.HARI);
  if (hr.getLastRow() === 0) {
    hr.getRange(1, 1, 1, 3).setValues([['TANGGAL', 'STATUS', 'CATATAN']]).setFontWeight('bold');
  }
  var lg = getTab_(ss, TAB.LOG);
  if (lg.getLastRow() === 0) {
    lg.getRange(1, 1, 1, 4).setValues([['TANGGAL', 'LAPORAN', 'NO', 'JUMLAH']]).setFontWeight('bold');
  }
  var bk = getTab_(ss, TAB.BUKTI);
  if (bk.getLastRow() === 0) {
    bk.getRange(1, 1, 1, KEPALA_BUKTI.length).setValues([KEPALA_BUKTI]).setFontWeight('bold');
    bk.setColumnWidth(4, 260);
    bk.setColumnWidth(5, 320);
  }
  return true;
}

function readConfig_(ss) {
  var sh = getTab_(ss, TAB.CONFIG);
  var out = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      if (r[0]) out[String(r[0]).trim().toUpperCase()] = r[1];
    });
  }
  Object.keys(DEFAULT_CONFIG).forEach(function (k) {
    if (out[k] === undefined || String(out[k]).trim() === '') out[k] = DEFAULT_CONFIG[k];
  });
  return out;
}

function saveConfig(obj) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var sh = getTab_(ss, TAB.CONFIG);
  var where = {};
  for (var r = 2; r <= sh.getLastRow(); r++) {
    where[String(sh.getRange(r, 1).getValue()).trim().toUpperCase()] = r;
  }
  Object.keys(obj).forEach(function (k) {
    var key = String(k).trim().toUpperCase();
    if (!key) return;
    if (where[key]) sh.getRange(where[key], 2).setValue(obj[k]);
    else sh.appendRow([key, obj[k]]);
  });
  return readConfig_(ss);
}

function readTasks_(ss) {
  var map = { 1: [], 2: [] };
  var sh = getTab_(ss, TAB.TUGAS);
  if (sh.getLastRow() < 2) return map;
  /* NO adalah kunci di tab Log: dua baris tugas dengan NO sama akan membaca sel
     yang sama, jadi nilainya terhitung DUA kali di kolom JUMLAH. Baris kembar
     digabung (uraian pertama yang dipertahankan) dan dilaporkan ke audit. */
  var kembar = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) {
    var lap = parseInt(r[0], 10);
    if (!map[lap]) return;
    if (String(r[4]).trim().toUpperCase() === 'TIDAK') return;
    var no = parseInt(r[1], 10) || (map[lap].length + 1);
    var ada = null;
    map[lap].forEach(function (t) { if (t.no === no) ada = t; });
    if (ada) {
      if (!ada.uraian) ada.uraian = String(r[2] || '').trim();
      var tg = r[3] === '' ? null : Number(r[3]);
      if (tg && (!ada.target || tg > ada.target)) ada.target = tg;
      var kk = lap + '|' + no;
      kembar[kk] = (kembar[kk] || 1) + 1;
      return;
    }
    map[lap].push({
      no: no,
      uraian: String(r[2] || '').trim(),
      target: r[3] === '' ? null : Number(r[3])
    });
  });
  [1, 2].forEach(function (k) {
    map[k].sort(function (a, b) { return a.no - b.no; });
  });
  map.kembar = Object.keys(kembar).map(function (kk) {
    var p = kk.split('|');
    return { laporan: Number(p[0]), no: Number(p[1]), jumlah: kembar[kk] };
  });
  return map;
}

function getTasks() {
  ensureSetup();
  return readTasksRaw_(getSpreadsheet_());
}

/** Semua baris tugas, termasuk yang dinonaktifkan (untuk editor). */
function readTasksRaw_(ss) {
  var sh = getTab_(ss, TAB.TUGAS);
  var out = [];
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) {
    var lap = parseInt(r[0], 10);
    if (!lap || (lap !== 1 && lap !== 2)) return;
    out.push({
      laporan: lap,
      no: parseInt(r[1], 10) || 1,
      uraian: String(r[2] || '').trim(),
      target: r[3] === '' ? '' : Number(r[3]),
      aktif: String(r[4]).trim().toUpperCase() !== 'TIDAK'
    });
  });
  return out;
}

function saveTasks(rows) {
  ensureSetup();
  var sh = getTab_(getSpreadsheet_(), TAB.TUGAS);
  var body = (rows || []).map(function (r) {
    return [Number(r.laporan), Number(r.no), r.uraian || '',
      (r.target === '' || r.target === null) ? '' : Number(r.target), r.aktif ? 'YA' : 'TIDAK'];
  });
  sh.clearContents();
  sh.getRange(1, 1, 1, 5).setValues([['LAPORAN', 'NO', 'URAIAN TUGAS / LANGKAH KERJA', 'TARGET BULANAN', 'AKTIF']])
    .setFontWeight('bold');
  if (body.length) sh.getRange(2, 1, body.length, 5).setValues(body);
  return readTasks_(getSpreadsheet_());
}

/**
 * Peta hari libur untuk satu tahun: isi tab "Libur" (kolom D = STATUS, E = SUMBER)
 * yang ditambal dengan daftar acuan di dalam skrip ini.
 *  - Baris terakhir untuk satu tanggal yang menentukan, jadi bila tanggal yang sama
 *    pernah tersalin dua kali, penanda DIHAPUS ANDA tetap berarti (hari itu kembali
 *    jadi kerja/akhir pekan) selama tidak Anda isi ulang di bawahnya.
 *  - Tanggal acuan yang belum tersentuh di tab (mis. spreadsheet lama yang isinya masih
 *    daftar tahun sebelumnya) tetap dihitung libur — tab hanya memutuskan bila Anda
 *    benar-benar menyentuh tanggal itu.
 */
function readLibur_(ss, year) {
  var sh = getTab_(ss, TAB.LIBUR);
  var out = {}, disentuh = {}, baris = {};
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) {
      var iso = isoOf_(r[0]);
      if (iso) baris[iso] = r;
    });
  }
  Object.keys(baris).forEach(function (iso) {
    var r = baris[iso];
    var status = String(r[3] || '').trim().toUpperCase();
    disentuh[iso] = true;
    if (status === STATUS_LIBUR.DIHAPUS) return;
    if (year && Number(iso.slice(0, 4)) !== Number(year)) return;
    var jenis = String(r[1] || STATUS.NASIONAL).trim().toUpperCase();
    if (!LABEL_STATUS[jenis] || jenis === STATUS.KERJA) return;
    out[iso] = {
      jenis: jenis,
      nama: String(r[2] || '').trim(),
      status: status || STATUS_LIBUR.RESMI,
      sumber: String(r[4] || '').trim()
    };
  });
  var acuan = liburAcuan_();
  Object.keys(acuan).forEach(function (y) {
    if (year && Number(y) !== Number(year)) return;
    acuan[y].hari.forEach(function (h) {
      if (disentuh[h.tanggal]) return;
      out[h.tanggal] = {
        jenis: h.jenis, nama: h.nama,
        status: acuan[y].status, sumber: acuan[y].sumber
      };
    });
  });
  return out;
}

function readHariMap_(ss) {
  var sh = getTab_(ss, TAB.HARI);
  var out = {};
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (iso) out[iso] = { status: String(r[1] || '').trim().toUpperCase(), catatan: String(r[2] || '') };
  });
  return out;
}

function readLog_(ss, year, month) {
  var sh = getTab_(ss, TAB.LOG);
  var out = {};
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (!iso) return;
    if (Number(iso.slice(0, 4)) !== Number(year) || Number(iso.slice(5, 7)) !== Number(month)) return;
    out[iso + '|' + r[1] + '|' + r[2]] = Number(r[3]) || 0;
  });
  return out;
}

/* ==================================================================== */
/* Model satu bulan                                                     */
/* ==================================================================== */

function resolveStatus_(iso, dow, hariMap, libur) {
  var manual = hariMap[iso];
  if (manual && manual.status && LABEL_STATUS[manual.status]) {
    return { status: manual.status, catatan: manual.catatan, sumber: 'Diubah manual' };
  }
  if (libur[iso]) {
    return {
      status: libur[iso].jenis, catatan: libur[iso].nama,
      sumber: 'Daftar libur', prakiraan: libur[iso].status === STATUS_LIBUR.PRAKIRAAN
    };
  }
  if (dow === 0 || dow === 6) return { status: STATUS.AKHIR_PEKAN, catatan: '', sumber: 'Akhir pekan' };
  return { status: STATUS.KERJA, catatan: '', sumber: 'Hari kerja' };
}

function getMonth(year, month) {
  ensureSetup();
  var y = Number(year), m = Number(month);
  if (!y || !m || m < 1 || m > 12) throw new Error('Silakan pilih bulan dan tahun.');
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var tasks = readTasks_(ss);
  var log = readLog_(ss, y, m);
  var hariMap = readHariMap_(ss);
  var libur = readLibur_(ss, y);

  var jumlahHari = new Date(y, m, 0).getDate();
  var hari = [];
  var bukti = bacaBukti_(ss, y, m);
  var tandaBukti = petaBukti_(bukti);
  for (var d = 1; d <= jumlahHari; d++) {
    var iso = y + '-' + pad2_(m) + '-' + pad2_(d);
    var dow = new Date(y, m - 1, d).getDay();
    var st = resolveStatus_(iso, dow, hariMap, libur);
    var values = {};
    [1, 2].forEach(function (L) {
      tasks[L].forEach(function (t) {
        values[L + '|' + t.no] = log[iso + '|' + L + '|' + t.no] || 0;
      });
    });
    hari.push({
      tanggal: iso, nomor: d, hari: HARI_SINGKAT[dow], dow: dow,
      status: st.status, label: LABEL_STATUS[st.status], catatan: st.catatan, sumber: st.sumber,
      prakiraan: !!st.prakiraan,
      kode: KODE_HARI[st.status] || '-',
      libur: st.status !== STATUS.KERJA,
      editable: st.status === STATUS.KERJA || st.status === STATUS.DINAS_LUAR,
      bukti: (tandaBukti[iso] || {}).jumlah || 0,
      values: values
    });
  }

  var laporan = [1, 2].map(function (L) {
    var total = {}, grand = 0, tercetak = 0, liburBernilai = [];
    tasks[L].forEach(function (t) {
      var s = 0;
      hari.forEach(function (h) { s += (h.values[L + '|' + t.no] || 0); });
      total[t.no] = s;
      grand += s;
    });
    /* total per-tugas DIJUMLAH ULANG dari kotak yang tercetak, bukan dari
       calculations yang terpisah — kalau keduanya beda, angkanya salah hitung
       dan uji 30 menuntut keduanya selalu sama */
    hari.forEach(function (h) {
      tasks[L].forEach(function (t) {
        var v = h.values[L + '|' + t.no] || 0;
        tercetak += (Number(kodeSel_(h, v)) || 0);
        if (v > 0 && h.libur) liburBernilai.push({ tanggal: h.tanggal, hari: h.hari, status: h.status, no: t.no, nilai: v });
      });
    });
    var penjumlah = 0;
    Object.keys(total).forEach(function (kk) { penjumlah += total[kk]; });
    return {
      id: L, nama: LAPORAN_META[L].JUDUL, rhk: LAPORAN_META[L].RHK, aksi: LAPORAN_META[L].AKSI,
      tasks: tasks[L], total: total, grand: grand,
      /* tercetak = jumlah angka yang benar-benar tampil di kotak; selalu == grand.
         liburBernilai = hari yang tidak layak kerja tapi ada angkanya. */
      tercetak: tercetak, penjumlahTugas: penjumlah, liburBernilai: liburBernilai,
      hariKerja: hari.filter(function (h) { return !h.libur; }).length
    };
  });

  var rekap = hitungRekap_(ss, y, { tasks: tasks, hariMap: hariMap, libur: libur });
  var kertas = KERTAS[String(cfg.UKURAN_KERTAS || 'FOLIO').toUpperCase()] || KERTAS.FOLIO;
  var model = {
    year: y, month: m, monthName: BULAN_NAMA[m - 1],
    hari: hari, laporan: laporan, config: cfg,
    ukuranKertas: kertas,
    prakiraan: hari.filter(function (h) { return h.prakiraan; }).length,
    liburTahun: statusLibur_(libur),
    rekap: rekap,
    bukti: bukti,
    tasksRaw: readTasksRaw_(ss),
    statusList: Object.keys(STATUS).map(function (k) {
      return { value: STATUS[k], label: LABEL_STATUS[k] };
    })
  };
  /* rencana pita informasi per laporan — sumber yang sama dengan PDF */
  laporan.forEach(function (l) { l.pita = hitungPita_(kertas, model, l); });
  return model;
}

/* ==================================================================== */
/* Rekap setahun                                                        */
/* ==================================================================== */

/** Nilai Log untuk seluruh bulan pada satu tahun; kunci 'tanggal|laporan|no'. */
function readLogTahun_(ss, year) {
  var sh = getTab_(ss, TAB.LOG);
  var out = {};
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (!iso || Number(iso.slice(0, 4)) !== Number(year)) return;
    out[iso + '|' + r[1] + '|' + r[2]] = Number(r[3]) || 0;
  });
  return out;
}

/** Rata-rata satu desimal; daftar kosong = 0, tidak pernah NaN. */
function rata_(daftar) {
  if (!daftar.length) return 0;
  var j = 0;
  daftar.forEach(function (v) { j += Number(v) || 0; });
  return Math.round(j / daftar.length * 10) / 10;
}

/**
 * Ringkasan satu laporan selama satu tahun: total, rata-rata per bulan, tren,
 * dan usulan rencana tahun berikutnya. Usulan memakai tiga bulan terakhir yang
 * sudah terisi; kalau hasilnya di bawah rata-rata setahun, rata-rata setahun
 * yang dipakai supaya target tidak pernah turun.
 */
function rekapLaporan_(bulan, id) {
  var nilai = function (b) { return b.grand[id] || 0; };
  var terisi = bulan.filter(function (b) { return b.grand[id] > 0; });
  var total = 0;
  bulan.forEach(function (b) { total += nilai(b); });
  var tiga = terisi.slice(-3);
  var sisa = terisi.slice(0, Math.max(0, terisi.length - 3));
  var rataSetahun = rata_(terisi.map(nilai));
  var rataTiga = rata_(tiga.map(nilai));
  var rataSebelum = rata_(sisa.map(nilai));
  var tren = 'TIDAK';
  if (terisi.length >= 2 && rataSebelum > 0) {
    if (rataTiga > rataSebelum * 1.15) tren = 'NAIK';
    else if (rataTiga < rataSebelum * 0.85) tren = 'TURUN';
    else tren = 'SETARA';
  }
  var puncak = { jumlah: 0, bulan: '-' };
  terisi.forEach(function (b) {
    if (nilai(b) > puncak.jumlah) puncak = { jumlah: nilai(b), bulan: b.pendek };
  });
  var dasar = Math.max(rataTiga || 0, rataSetahun || 0);
  var kerja = 0, hariIsi = 0, hariBolong = 0;
  bulan.forEach(function (b) {
    kerja += b.hariKerja; hariIsi += b.terisi; hariBolong += b.bolong;
  });
  var rencana = dasar ? Math.ceil(dasar) : 0;
  return {
    id: id, total: total, bulanTerisi: terisi.length,
    bulanKosong: bulan.filter(function (b) { return b.lewat && !b.grand[id]; }).length,
    rataPerBulan: rataSetahun, rataTigaTerakhir: rataTiga, rataSebelumnya: rataSebelum,
    tren: tren, puncak: puncak,
    hariKerja: kerja, hariTerisi: hariIsi, hariBolong: hariBolong,
    persenTerisi: kerja ? Math.round(hariIsi / kerja * 100) : 0,
    saranPerBulan: rencana, saranSetahun: rencana * 12,
    persenRencana: rencana * 12 ? Math.min(100, Math.round(total / (rencana * 12) * 100)) : 0
  };
}

/**
 * Rekap dua belas bulan satu tahun. Dipakai bersama oleh pita informasi di PDF,
 * tab Rekap Tahunan, dan ekspor arsip, jadi angka di mana pun selalu sama.
 * `opts` boleh berisi hasil bacaan yang sudah ada supaya tidak mengulang
 * pembacaan spreadsheet saat satu bulan dibuka.
 */
function hitungRekap_(ss, year, opts) {
  opts = opts || {};
  var y = Number(year);
  var tasks = opts.tasks || readTasks_(ss);
  var hariMap = opts.hariMap || readHariMap_(ss);
  var libur = opts.libur || readLibur_(ss, y);
  var log = opts.log || readLogTahun_(ss, y);
  var kini = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var bulan = [];
  var jumlah = {};
  Object.keys(STATUS).forEach(function (s) { jumlah[s] = 0; });
  for (var m = 1; m <= 12; m++) {
    var kode = y + '-' + pad2_(m);
    var n = new Date(y, m, 0).getDate();
    var b = {
      id: m, nama: BULAN_NAMA[m - 1], pendek: String(BULAN_NAMA[m - 1]).substr(0, 3),
      hari: n, hariKerja: 0, libur: 0, terisi: 0, bolong: 0,
      grand: { 1: 0, 2: 0 }, status: {}, prakiraan: 0,
      berjalan: kini.slice(0, 7) === kode, lewat: kini.slice(0, 7) > kode
    };
    b.mendatang = !b.berjalan && !b.lewat;
    for (var d = 1; d <= n; d++) {
      var iso = kode + '-' + pad2_(d);
      var dow = new Date(y, m - 1, d).getDay();
      var st = resolveStatus_(iso, dow, hariMap, libur);
      jumlah[st.status] = (jumlah[st.status] || 0) + 1;
      b.status[st.status] = (b.status[st.status] || 0) + 1;
      if (st.prakiraan) b.prakiraan++;
      var bolehIsi = st.status === STATUS.KERJA || st.status === STATUS.DINAS_LUAR;
      if (bolehIsi) b.hariKerja++; else b.libur++;
      var ada = false;
      [1, 2].forEach(function (L) {
        tasks[L].forEach(function (t) {
          var v = log[iso + '|' + L + '|' + t.no] || 0;
          if (v > 0) { b.grand[L] += v; ada = true; }
        });
      });
      if (bolehIsi) {
        if (ada) b.terisi++;
        else if (iso <= kini) b.bolong++;
      }
    }
    bulan.push(b);
  }
  var lap = { 1: rekapLaporan_(bulan, 1), 2: rekapLaporan_(bulan, 2) };
  var liburSetahun = 0, hariKerjaSetahun = 0;
  bulan.forEach(function (b) { liburSetahun += b.libur; hariKerjaSetahun += b.hariKerja; });
  return {
    year: y, bulan: bulan, lap: lap, hari: jumlah,
    total: { 1: lap[1].total, 2: lap[2].total, semua: lap[1].total + lap[2].total },
    hariKerja: hariKerjaSetahun, libur: liburSetahun,
    bulanTerisi: bulan.filter(function (b) { return b.grand[1] + b.grand[2] > 0; }).length,
    bulanIni: String(y) === kini.slice(0, 4) ? Number(kini.slice(5, 7)) : 0,
    kini: kini, statusLibur: statusLibur_(libur), tahunBerikut: y + 1
  };
}

/** Rekap setahun untuk tab Rekap Tahunan dan ekspor arsip. */
function rekapTahun(year) {
  ensureSetup();
  var y = Number(year);
  if (!y || y < 1900 || y > 2600) throw new Error('Silakan pilih tahun.');
  return hitungRekap_(getSpreadsheet_(), y);
}

function saveData(payload) {
  ensureSetup();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var entries = (payload.entries || []).map(function (e) {
      return [isoOf_(e.tanggal), Number(e.laporan), Number(e.no), Number(e.nilai) || 0];
    }).filter(function (r) { return r[0]; });
    var hari = {};
    (payload.hari || []).forEach(function (h) {
      var iso = isoOf_(h.tanggal);
      if (iso) hari[iso] = h;
    });
    var diLog = writeLog_(ss, entries);
    var diHari = writeHari_(ss, hari);
    return {
      ok: true, tersimpan: entries.length,
      terisi: entries.filter(function (r) { return r[3] > 0; }).length,
      status: Object.keys(hari).length,
      log: diLog, hari: diHari
    };
  } finally {
    lock.releaseLock();
  }
}

function writeLog_(ss, baru) {
  var sh = getTab_(ss, TAB.LOG);
  var all = {};
  /* Kunci satu baris Log = tanggal + laporan + NO tugas. Dulu baris baru
     dipetakan dengan r.join('|') yang ikut NILAI, jadi menghapus angka
     (nilai 0) membuat kunci baru yang tidak pernah menimpa baris lama —
     angka yang sudah dihapus tetap tersimpan dan terhitung lagi. */
  var kunci = function (iso, laporan, no) {
    return iso + '|' + Number(laporan) + '|' + Number(no);
  };
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
      var iso = isoOf_(r[0]);
      if (iso) all[kunci(iso, r[1], r[2])] = [iso, Number(r[1]), Number(r[2]), Number(r[3]) || 0];
    });
  }
  baru.forEach(function (r) { all[kunci(r[0], r[1], r[2])] = r; });
  var rows = Object.keys(all).sort().map(function (k) { return all[k]; })
    .filter(function (r) { return r[3] > 0; });
  sh.clearContents();
  sh.getRange(1, 1, 1, 4).setValues([['TANGGAL', 'LAPORAN', 'NO', 'JUMLAH']]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 4).setValues(rows);
  return rows.length;
}

function writeHari_(ss, ubah) {
  var sh = getTab_(ss, TAB.HARI);
  var all = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
      var iso = isoOf_(r[0]);
      if (iso) all[iso] = [iso, String(r[1]).toUpperCase(), String(r[2] || '')];
    });
  }
  Object.keys(ubah).forEach(function (iso) {
    var h = ubah[iso];
    var st = String(h.status || '').toUpperCase();
    if (!st || st === STATUS.KERJA) { delete all[iso]; return; }
    all[iso] = [iso, st, h.catatan || ''];
  });
  var rows = Object.keys(all).sort().map(function (k) { return all[k]; });
  sh.clearContents();
  sh.getRange(1, 1, 1, 3).setValues([['TANGGAL', 'STATUS', 'CATATAN']]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
  return rows.length;
}

function hapusBulan(year, month) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var sh = getTab_(ss, TAB.LOG);
  if (sh.getLastRow() < 2) return { ok: true, terhapus: 0 };
  var keep = [];
  var deleted = 0;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (iso && iso.slice(0, 4) === String(year) && Number(iso.slice(5, 7)) === Number(month)) { deleted++; return; }
    keep.push([iso, r[1], r[2], r[3]]);
  });
  sh.clearContents();
  sh.getRange(1, 1, 1, 4).setValues([['TANGGAL', 'LAPORAN', 'NO', 'JUMLAH']]).setFontWeight('bold');
  if (keep.length) sh.getRange(2, 1, keep.length, 4).setValues(keep);
  return { ok: true, terhapus: deleted };
}

/* ==================================================================== */
/* Bukti kegiatan — foto per tanggal, tersimpan di Drive                */
/* ==================================================================== */

/**
 * Foto bukti bukan pengganti laporan: ia penguat. Karena itu berkas aslinya
 * disimpan di subfolder "Bukti Kegiatan" di dalam folder laporan (jangan
 * terhapus saat PDF lama dibersihkan) dan link-nya ikut tercetak di lampiran.
 */
var BUKTI_MAKS_KB = 5000;      // batas ketat agar unggah dari ponsel tidak gagal
var BUKTI_PER_BULAN = 40;      // penjaga ukuran lampiran PDF

function folderBukti_(cfg, buat) {
  var induk = ensureFolder_(String(cfg.FOLDER || 'SKP Laporan'));
  var it = induk.getFoldersByName('Bukti Kegiatan');
  if (it.hasNext()) return it.next();
  return buat ? induk.createFolder('Bukti Kegiatan') : induk;
}

/** Semua baris bukti satu bulan; dipakai getMonth, lampiran PDF, dan tab Bukti. */
function bacaBukti_(ss, year, month) {
  var sh = getTab_(ss, TAB.BUKTI);
  var out = [];
  if (sh.getLastRow() < 2) return out;
  var awalan = String(year) + '-' + pad2_(month);
  sh.getRange(2, 1, sh.getLastRow() - 1, KEPALA_BUKTI.length).getValues().forEach(function (r, i) {
    var iso = isoOf_(r[0]);
    if (!iso || iso.slice(0, 7) !== awalan) return;
    out.push({
      baris: i + 2, tanggal: iso, laporan: Number(r[1]) || 0, no: Number(r[2]) || 0,
      judul: String(r[3] || ''), url: String(r[4] || ''), id: String(r[5] || ''),
      kecil: String(r[6] || ''), kb: Number(r[7]) || 0, diunggah: String(r[8] || '')
    });
  });
  out.sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : (a.tanggal > b.tanggal ? 1 : a.baris - b.baris); });
  return out;
}

/** Ringkasan per tanggal: jumlah foto + tautan pertama (untuk penanda di grid). */
function petaBukti_(bukti) {
  var m = {};
  bukti.forEach(function (b) {
    var x = m[b.tanggal] || { jumlah: 0, url: b.url, id: b.id };
    x.jumlah++;
    m[b.tanggal] = x;
  });
  return m;
}

/** Nama berkas aman: tanpa karakter yang bermasalah di Drive, tetap terbaca manusia. */
function namaBerkasBukti_(iso, laporan, no, judul) {
  var bersih = String(judul || '').replace(/[^\w\s\-.]/g, '').replace(/\s+/g, ' ').trim().substr(0, 46);
  return 'Bukti ' + iso + ' L' + (laporan || 0) + '.' + (no || 0) + (bersih ? ' ' + bersih : '') +
    '-' + Utilities.formatDate(new Date(), TZ, 'HHmmss');
}

/**
 * Unggah satu foto bukti. dataUrl dikirim browser sebagai JPEG hasil kompresi
 * (kanvas), jadi berkas Apps Script tidak pernah menerima HEIC/PNG raksasa.
 */
function unggahBukti(payload) {
  ensureSetup();
  var p = payload || {};
  var iso = isoOf_(p.tanggal);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error('Tanggal bukti tidak terbaca.');
  var L = Number(p.laporan) || 0, no = Number(p.no) || 0;
  var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);

  var semua = bacaBukti_(ss, Number(m[1]), Number(m[2]));
  if (semua.length >= BUKTI_PER_BULAN) {
    throw new Error('Bulan ini sudah ' + semua.length + ' foto bukti (batas ' + BUKTI_PER_BULAN +
      '). Hapus dulu yang tidak perlu lewat tab Bukti.');
  }

  var mm = String(p.dataUrl || '').match(/^data:image\/jpe?g;base64,([A-Za-z0-9+\/=\s]+)$/);
  if (!mm) throw new Error('Foto harus JPEG. Kamera ponsel biasanya sudah JPEG — pilih ulang fotonya.');
  var bytes = Utilities.base64Decode(mm[1]);
  if (!jpegValid_(bytes)) throw new Error('File foto terpotong saat dikirim. Ulangi unggah (jaringan ponsel sering putus di tengah).');
  if (Math.round(bytes.length / 1024) > BUKTI_MAKS_KB) {
    throw new Error('Ukuran foto ' + Math.round(bytes.length / 1024) + ' KB, batas ' + BUKTI_MAKS_KB +
      ' KB. Potong/perkecil dulu, atau ambil ulang dengan kamera.');
  }

  var folder = folderBukti_(cfg, true);
  var nama = namaBerkasBukti_(iso, L, no, p.judul);
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', nama + '.jpg'));
  var publik = String(cfg.LINK_PUBLIK).toUpperCase() === 'YA';
  try {
    file.setSharing(publik ? DriveApp.Access.ANYONE_WITH_LINK : DriveApp.Access.PRIVATE,
      publik ? DriveApp.Permission.VIEW : DriveApp.Permission.NONE);
  } catch (eBagi) { }
  /* gambar kecil (dikompresi browser, ±240 px) khusus untuk lampiran PDF */
  var kecil = '';
  var tm = String(p.thumbUrl || '').match(/^data:image\/jpe?g;base64,([A-Za-z0-9+\/=\s]+)$/);
  if (tm) {
    var bytesKecil = Utilities.base64Decode(tm[1]);
    if (jpegValid_(bytesKecil) && bytesKecil.length < 400 * 1024) {
      try {
        var fk = folder.createFile(Utilities.newBlob(bytesKecil, 'image/jpeg', nama + '-kecil.jpg'));
        try {
          fk.setSharing(publik ? DriveApp.Access.ANYONE_WITH_LINK : DriveApp.Access.PRIVATE,
            publik ? DriveApp.Permission.VIEW : DriveApp.Permission.NONE);
        } catch (eK) { }
        kecil = fk.getId();
      } catch (eKecil) { }
    }
  }

  getTab_(ss, TAB.BUKTI).appendRow([iso, L, no, String(p.judul || '').trim(),
    file.getUrl(), file.getId(), kecil, Math.round(bytes.length / 1024),
    Utilities.formatDate(new Date(), TZ, 'dd-MM-yyyy HH:mm')]);

  return {
    ok: true, id: file.getId(), url: file.getUrl(), nama: file.getName(),
    bulan: BULAN_NAMA[Number(m[2]) - 1] + ' ' + m[1], folderUrl: folder.getUrl(),
    bukti: bacaBukti_(ss, Number(m[1]), Number(m[2])), info: getAppInfo()
  };
}

/** Lepas satu foto: baris Bukti dihapus, berkas aslinya pindah ke Trash (tidak hilang permanen). */
function hapusBukti(id) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var sh = getTab_(ss, TAB.BUKTI);
  if (sh.getLastRow() < 2) return { ok: true, terhapus: 0 };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, KEPALA_BUKTI.length).getValues();
  var dikit = [];
  var terhapus = 0;
  rows.forEach(function (r, i) {
    var cocok = String(r[5]) === String(id) || ('b' + (i + 2)) === String(id);
    if (!cocok) { dikit.push(r); return; }
    terhapus++;
    [r[5], r[6]].forEach(function (fid) {
      if (!fid) return;
      try { DriveApp.getFileById(String(fid)).setTrashed(true); } catch (e) { }
    });
  });
  if (!terhapus) return { ok: false, terhapus: 0, pesan: 'Foto tidak ditemukan — muat ulang tab Bukti.' };
  sh.clearContents();
  sh.getRange(1, 1, 1, KEPALA_BUKTI.length).setValues([KEPALA_BUKTI]).setFontWeight('bold');
  if (dikit.length) sh.getRange(2, 1, dikit.length, KEPALA_BUKTI.length).setValues(dikit);
  return { ok: true, terhapus: terhapus };
}

/** Daftar bukti satu bulan untuk tab Bukti + pratinjau. */
function listBukti(year, month) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var bukti = bacaBukti_(ss, Number(year), Number(month));
  return {
    ok: true, tahun: Number(year), bulan: Number(month), namaBulan: BULAN_NAMA[Number(month) - 1],
    bukti: bukti, folderUrl: folderBukti_(cfg).getUrl(), lampiran: String(cfg.LAMPIRAN_BUKTI || 'YA').toUpperCase() === 'YA',
    maks: BUKTI_PER_BULAN
  };
}

/* ---------- Libur nasional / cuti bersama (multi-tahun + bisa disinkronkan) ---------- */

var LIBUR_HEADER = ['TANGGAL', 'JENIS', 'NAMA', 'STATUS', 'SUMBER'];
var KUNCI_IMPOR = 'LIBUR_IMPOR';
var KUNCI_JADWAL = 'LIBUR_JADWAL_HARI';

function statusLibur_(libur) {
  var iso = Object.keys(libur);
  return {
    jumlah: iso.length,
    resmi: iso.filter(function (k) { return libur[k].status !== STATUS_LIBUR.PRAKIRAAN; }).length,
    prakiraan: iso.filter(function (k) { return libur[k].status === STATUS_LIBUR.PRAKIRAAN; }).length
  };
}

/** Bersihkan & urutkan daftar hari; terima array atau {hari:[...]} atau {tanggal,jenis,nama}. */
function normalisasiHari_(masukan) {
  var arr = masukan;
  if (!Array.isArray(masukan)) {
    if (masukan && Array.isArray(masukan.hari)) arr = masukan.hari;
    else if (masukan && masukan.tanggal) arr = [masukan];
    else arr = [];
  }
  var peta = {};
  (arr || []).forEach(function (h) {
    if (!h) return;
    var iso = isoOf_(h.tanggal || h.TANGGAL || h.tgl);
    if (!iso) return;
    var jenis = String(h.jenis || h.JENIS || STATUS.NASIONAL).trim().toUpperCase();
    if (jenis === 'LIBUR' || jenis === 'HARI LIBUR' || jenis === 'NASIONAL') jenis = STATUS.NASIONAL;
    if (jenis === 'CUTI' && /bersama/i.test(String(h.nama || h.NAMA || ''))) jenis = STATUS.CUTI_BERSAMA;
    if (!LABEL_STATUS[jenis]) jenis = STATUS.NASIONAL;
    peta[iso] = { tanggal: iso, jenis: jenis, nama: String(h.nama || h.NAMA || LABEL_STATUS[jenis]).trim() };
  });
  return Object.keys(peta).sort().map(function (k) { return peta[k]; });
}

/**
 * Daftar libur yang jadi acuan sinkronisasi = tabel tertanam LIBUR + hasil impor
 * (Script Properties). Imporan berstatus RESMI selalu menang; impor PRAKIRAAN
 * hanya dipakai untuk tahun yang belum ada di tabel tertanam.
 */
function liburAcuan_() {
  var out = {};
  Object.keys(LIBUR).forEach(function (y) {
    out[String(y)] = {
      status: LIBUR[y].status, sumber: LIBUR[y].sumber,
      hari: LIBUR[y].hari.map(function (h) { return { tanggal: h.tanggal, jenis: h.jenis, nama: h.nama }; })
    };
  });
  var imp = {};
  try { imp = JSON.parse(PropertiesService.getScriptProperties().getProperty(KUNCI_IMPOR) || '{}'); }
  catch (e) { imp = {}; }
  Object.keys(imp).forEach(function (b) {
    var y = String(Number(b));
    if (!y || y === 'NaN') return;
    var baru = {
      status: String(imp[b].status || STATUS_LIBUR.RESMI).toUpperCase(),
      sumber: String(imp[b].sumber || 'impor manual ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy')),
      hari: normalisasiHari_(imp[b])
    };
    if (!baru.hari.length) return;
    var lama = out[y];
    if (!lama || baru.status === STATUS_LIBUR.RESMI || lama.status === STATUS_LIBUR.PRAKIRAAN) out[y] = baru;
  });
  return out;
}

function daftarTahunLibur_() {
  return Object.keys(liburAcuan_()).map(Number).sort(function (a, b) { return a - b; });
}

/** Header 5 kolom; sheet versi lama (3 kolom) dinaikkan tanpa membuang isinya. */
function pastikanKolomLibur_(sh) {
  var header = [];
  if (sh.getLastRow() > 0) header = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 5)).getValues()[0];
  if (String(header[3] || '').toUpperCase() === 'STATUS') return false;
  var acuan = liburAcuan_(), body = [];
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r) {
      var iso = isoOf_(r[0]);
      if (!iso) return;
      var jenis = String(r[1] || STATUS.NASIONAL).trim().toUpperCase();
      var sumber = '';
      Object.keys(acuan).forEach(function (y) {
        acuan[y].hari.forEach(function (h) {
          if (h.tanggal === iso) sumber = acuan[y].sumber;
        });
      });
      body.push([iso, jenis, String(r[2] || ''),
      sumber ? STATUS_LIBUR.RESMI : STATUS_LIBUR.SUNTINGAN, sumber || 'suntingan Anda']);
    });
  }
  sh.clearContents();
  sh.getRange(1, 1, 1, 5).setValues([LIBUR_HEADER]).setFontWeight('bold');
  if (body.length) sh.getRange(2, 1, body.length, 5).setValues(body);
  sh.setColumnWidth(3, 340);
  sh.setColumnWidth(5, 260);
  return true;
}

function bacaBarisLibur_(sh) {
  var out = {};
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (!iso) return;
    out[iso] = {
      tanggal: iso,
      jenis: String(r[1] || '').trim().toUpperCase(),
      nama: String(r[2] || '').trim(),
      status: String(r[3] || '').trim().toUpperCase() || STATUS_LIBUR.RESMI,
      sumber: String(r[4] || '').trim()
    };
  });
  return out;
}

function tulisBarisLibur_(sh, baris) {
  var rows = Object.keys(baris).sort().map(function (k) {
    var r = baris[k];
    return [r.tanggal, r.jenis, r.nama, r.status, r.sumber];
  });
  sh.clearContents();
  sh.getRange(1, 1, 1, 5).setValues([LIBUR_HEADER]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, 5).setValues(rows);
  sh.setColumnWidth(3, 340);
  sh.setColumnWidth(5, 260);
  return rows.length;
}

/** Salin seluruh daftar acuan ke tab Libur (dipakai saat setup pertama kali). */
function tanamLibur_(sh) {
  return sinkronLibur({ ss: getSpreadsheet_(), sh: sh });
}

/**
 * True bila ada tanggal acuan yang belum tercatat di tab Libur — terjadi begitu daftar
 * libur di dalam skrip ditambah (tahun baru / SKB resmi masuk) sementara spreadsheet masih
 * berisi salinan lama. Baris berstatus DIHAPUS ANDA dihitung "sudah ada" sehingga tidak
 * dihidupkan lagi.
 */
function adaAcuanKurang_(sh) {
  if (sh.getLastRow() < 2) return true;
  var punya = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (iso) punya[iso] = true;
  });
  var acuan = liburAcuan_(), kurang = 0;
  Object.keys(acuan).forEach(function (y) {
    acuan[y].hari.forEach(function (h) { if (!punya[h.tanggal]) kurang++; });
  });
  return kurang > 0;
}

/**
 * Perbarui tab Libur dari daftar acuan.
 *  - tanggal baru            → ditambah
 *  - prakiraan jadi resmi    → diganti + naik status
 *  - baris SUNTINGAN ANDA    → tidak disentuh (kecuali opts.paksa)
 *  - prakiraan yang hilang
 *    saat tahun jadi resmi   → dihapus
 */
function sinkronLibur(opts) {
  var o = opts || {};
  var ss = o.ss || getSpreadsheet_();
  var sh = o.sh || getTab_(ss, TAB.LIBUR);
  pastikanKolomLibur_(sh);
  var baris = bacaBarisLibur_(sh);
  var acuan = liburAcuan_();
  var hasil = { tambah: 0, ubah: 0, hapus: 0, diam: 0, naikResmi: 0, tahun: [] };

  Object.keys(acuan).forEach(function (y) {
    var entri = acuan[y], resmi = entri.status === STATUS_LIBUR.RESMI;
    var punya = {};
    entri.hari.forEach(function (h) { punya[h.tanggal] = h; });

    Object.keys(baris).forEach(function (iso) {
      if (iso.slice(0, 4) !== String(y) || punya[iso]) return;
      var r = baris[iso];
      if (r.status === STATUS_LIBUR.PRAKIRAAN && (resmi || o.paksa)) { delete baris[iso]; hasil.hapus++; }
      else hasil.diam++;
    });

    entri.hari.forEach(function (h) {
      var lama = baris[h.tanggal];
      if (!lama) {
        baris[h.tanggal] = {
          tanggal: h.tanggal, jenis: h.jenis, nama: h.nama,
          status: entri.status, sumber: entri.sumber
        };
        hasil.tambah++;
        return;
      }
      if (lama.status === STATUS_LIBUR.SUNTINGAN && !o.paksa) { hasil.diam++; return; }
      if (lama.status === STATUS_LIBUR.DIHAPUS && !o.paksa) { hasil.diam++; return; }
      var naik = lama.status === STATUS_LIBUR.PRAKIRAAN && resmi;
      var beda = lama.jenis !== h.jenis || lama.nama !== h.nama || lama.status !== entri.status;
      if (!beda && lama.sumber === entri.sumber) { hasil.diam++; return; }
      baris[h.tanggal] = {
        tanggal: h.tanggal, jenis: h.jenis, nama: h.nama,
        status: entri.status, sumber: entri.sumber
      };
      hasil.ubah++;
      if (naik) hasil.naikResmi++;
    });

    hasil.tahun.push({
      tahun: Number(y), status: entri.status, sumber: entri.sumber,
      jumlah: entri.hari.length,
      nasional: entri.hari.filter(function (h) { return h.jenis === STATUS.NASIONAL; }).length,
      cuti: entri.hari.filter(function (h) { return h.jenis === STATUS.CUTI_BERSAMA; }).length
    });
  });

  hasil.baris = tulisBarisLibur_(sh, baris);
  hasil.ok = true;
  return hasil;
}

/**
 * Teks biasa -> daftar hari. Satu baris satu tanggal; pemisah spasi, tab, titik-koma,
 * atau koma. Jenis dikenali dari kata "cuti" (CUTI_BERSAMA) selain itu NASIONAL.
 */
function uraikanTeksLibur_(teks) {
  var hari = [];
  String(teks).split(/\r?\n/).forEach(function (baris) {
    var b = baris.replace(/["']/g, '').trim();
    if (!b || /^(TANGGAL|No\.?|#)/i.test(b)) return;
    var m = b.match(/^(\d{4}-\d{1,2}-\d{1,2})[\s;,\t-]+(.*)$/) ||
      b.match(/^(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4})[\s;,\t-]+(.*)$/);
    if (!m) return;
    var sisa = String(m[2] || '').replace(/^[\s;,\t-]+/, '');
    var jenis = /bersama/i.test(sisa) ? STATUS.CUTI_BERSAMA : STATUS.NASIONAL;
    var nama = sisa.replace(/^(NASIONAL|CUTI_BERSAMA|LIBUR\s*NASIONAL|HARI\s*LIBUR|CUTI\s*BERSAMA)\s*[;,\t-]?\s*/i, '').trim();
    if (/^[-–—]/.test(nama)) nama = nama.slice(1).trim();
    hari.push({ tanggal: m[1], jenis: jenis, nama: nama || LABEL_STATUS[jenis] });
  });
  if (!hari.length) throw new Error('Tidak ada tanggal terbaca. Contoh baris: 2028-01-01 NASIONAL Tahun Baru 2028 Masehi');
  return hari;
}

/** Salinan JSON daftar acuan (untuk cadangan atau dibagikan). */
function exportLiburJson(tahun) {
  var acuan = liburAcuan_();
  var out = {};
  Object.keys(acuan).sort().forEach(function (y) {
    if (tahun && Number(y) !== Number(tahun)) return;
    out[y] = { status: acuan[y].status, sumber: acuan[y].sumber, hari: acuan[y].hari };
  });
  return JSON.stringify(out, null, 2);
}

/**
 * Terima daftar libur baru (kalau SKB resmi sudah terbit).
 * Bentuk yang diterima: {"2028":{"status":"RESMI","sumber":"SKB ...","hari":[...]}}
 * atau [{"tahun":2028,"hari":[...]}] atau [{"tanggal":"2028-04-05","jenis":"NASIONAL","nama":"..."}].
 * Boleh juga teks biasa, satu tanggal per baris, contoh:
 *   2028-01-01  NASIONAL  Tahun Baru 2028 Masehi
 *   17/08/2028  CUTI_BERSAMA  Cuti Bersama HUT RI
 */
function importLiburJson(teks, opts) {
  var o = opts || {};
  var data = typeof teks === 'string' ? teks.replace(/^\s+|\s+$/g, '') : teks;
  if (typeof data === 'string' && /^[{[]/.test(data)) {
    try { data = JSON.parse(data); }
    catch (e) { throw new Error('JSON-nya tidak lengkap / ada tanda yang kurang. Periksa kurung dan koma.'); }
  } else if (typeof data === 'string') {
    data = uraikanTeksLibur_(data);
  }

  var perTahun = {};
  function masuk(tahun, status, sumber, hari) {
    var y = String(Number(tahun));
    if (!y || y === 'NaN') return;
    perTahun[y] = {
      status: String(status || STATUS_LIBUR.RESMI).toUpperCase() === STATUS_LIBUR.PRAKIRAAN
        ? STATUS_LIBUR.PRAKIRAAN : STATUS_LIBUR.RESMI,
      sumber: String(sumber || 'impor manual'),
      hari: normalisasiHari_(hari)
    };
  }
  if (Array.isArray(data)) {
    if (data.length && data[0] && data[0].hari) {
      data.forEach(function (b) { masuk(b.tahun || b.Tahun, b.status, b.sumber, b.hari); });
    } else {
      var kelompok = {};
      normalisasiHari_(data).forEach(function (h) {
        var y = h.tanggal.slice(0, 4);
        (kelompok[y] = kelompok[y] || []).push(h);
      });
      Object.keys(kelompok).forEach(function (y) { masuk(y, STATUS_LIBUR.RESMI, 'impor manual', kelompok[y]); });
    }
  } else {
    Object.keys(data || {}).forEach(function (y) {
      var b = data[y];
      if (b && typeof b === 'object') masuk(y, b.status, b.sumber, b.hari || b);
    });
  }
  if (!Object.keys(perTahun).length) throw new Error('Tidak ada tanggal libur yang terbaca dari tempelan.');

  var simpanan = {};
  if (!o.gantiSemua) {
    try { simpanan = JSON.parse(PropertiesService.getScriptProperties().getProperty(KUNCI_IMPOR) || '{}'); }
    catch (e) { simpanan = {}; }
  }
  Object.keys(perTahun).forEach(function (y) { simpanan[y] = perTahun[y]; });
  PropertiesService.getScriptProperties().setProperty(KUNCI_IMPOR, JSON.stringify(simpanan));

  var r = sinkronLibur({ paksa: o.paksa });
  r.untuk = Object.keys(perTahun).map(Number).sort().join(', ');
  return r;
}

/** Buang semua impor; daftar acuan kembali ke tabel tertanam di Code.gs. */
function hapusImporLibur() {
  PropertiesService.getScriptProperties().deleteProperty(KUNCI_IMPOR);
  return sinkronLibur({ paksa: true });
}

/** Ambil daftar libur dari tautan JSON publik (mis. berkas yang Anda taruh di Drive). */
function ambilLiburDariUrl(url) {
  var u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) throw new Error('Masukkan tautan http(s) yang lengkap.');
  var teks;
  try {
    teks = UrlFetchApp.fetch(u, { muteHttpExceptions: true, followRedirects: true }).getContentText();
  } catch (e) {
    throw new Error('Tautan tidak bisa dibuka: ' + e.message);
  }
  if (!teks || teks.length > 400000) throw new Error('Isi tautan kosong atau terlalu besar.');
  var r = importLiburJson(teks);
  r.sumber = u;
  return r;
}

/** Ringkasan untuk layar Hari Libur: status per tahun + isi tab. */
function listHolidays(year) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var th = year ? Number(year) : new Date().getFullYear();
  var map = readLibur_(ss, th);
  var acuan = liburAcuan_()[String(th)] || null;
  var baris = Object.keys(map).sort().map(function (iso) {
    var r = map[iso];
    return {
      tanggal: iso, jenis: r.jenis, nama: r.nama, status: r.status, sumber: r.sumber,
      label: LABEL_STATUS[r.jenis] || r.jenis
    };
  });
  /* tanggal yang Anda hapus tidak dipakai laporan, tapi tetap ditampilkan
     supaya bisa dipulihkan kembali. */
  var semua = bacaBarisLibur_(getTab_(ss, TAB.LIBUR));
  var buangan = Object.keys(semua).filter(function (iso) {
    return iso.slice(0, 4) === String(th) && semua[iso].status === STATUS_LIBUR.DIHAPUS;
  }).sort().map(function (iso) {
    return {
      tanggal: iso, jenis: '', nama: '', status: semua[iso].status,
      sumber: semua[iso].sumber, label: 'Tidak dipakai'
    };
  });
  return {
    tahun: th,
    daftar: baris,
    buangan: buangan,
    acuan: acuan ? { status: acuan.status, sumber: acuan.sumber, jumlah: acuan.hari.length } : null,
    tahunTersedia: daftarTahunLibur_(),
    ringkas: statusLibur_(map)
  };
}

/** Isi yang dipakai panel Hari Libur: sumber URL, jadwal, status trigger. */
function infoSinkronLibur() {
  var cfg = readConfig_(getSpreadsheet_());
  var t = statusTriggerLibur();
  return {
    url: String(cfg.SUMBER_LIBUR_URL || ''),
    otomatis: String(cfg.SINKRON_LIBUR || 'TIDAK'),
    aktif: t.aktif, setiapHari: t.setiapHari
  };
}

/** Simpan / hapus satu tanggal. Suntingan Anda ditandai supaya tidak tertimpa sinkronisasi. */
function saveHoliday(item) {
  ensureSetup();
  var iso = isoOf_(item.tanggal);
  if (!iso) throw new Error('Tanggal tidak valid. Contoh: 2026-12-24 atau 24/12/2026.');
  var sh = getTab_(getSpreadsheet_(), TAB.LIBUR);
  pastikanKolomLibur_(sh);
  var status = item.hapus ? STATUS_LIBUR.DIHAPUS : STATUS_LIBUR.SUNTINGAN;
  var sumber = item.hapus ? 'dihapus Anda ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy')
    : 'suntingan Anda ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy');
  for (var r = 2; r <= sh.getLastRow(); r++) {
    if (isoOf_(sh.getRange(r, 1).getValue()) === iso) {
      sh.getRange(r, 2, 1, 4).setValues([[
        item.hapus ? '' : item.jenis, item.nama || '', status, sumber
      ]]);
      return listHolidays(iso.slice(0, 4));
    }
  }
  if (item.hapus) {
    // tanggal yang belum pernah ada di tab (mis. baru masuk daftar acuan) tetap harus
    // dicatat sebagai DIHAPUS ANDA, kalau tidak ia akan muncul lagi sebagai hari libur.
    var acuan = liburAcuan_()[iso.slice(0, 4)];
    var asal = acuan ? acuan.hari.filter(function (h) { return h.tanggal === iso; })[0] : null;
    sh.appendRow([iso, asal ? asal.jenis : '', asal ? asal.nama : '', STATUS_LIBUR.DIHAPUS, sumber]);
    return listHolidays(iso.slice(0, 4));
  }
  sh.appendRow([iso, item.jenis, item.nama || '', status, sumber]);
  return listHolidays(iso.slice(0, 4));
}

function deleteHoliday(iso) {
  return saveHoliday({ tanggal: iso, hapus: true });
}

/** Kembalikan satu tanggal ke kondisi semula (mengikuti daftar acuan). */
function pulihkanLibur(iso) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var sh = getTab_(ss, TAB.LIBUR);
  var target = isoOf_(iso);
  for (var r = sh.getLastRow(); r >= 2; r--) {
    if (isoOf_(sh.getRange(r, 1).getValue()) === target) sh.deleteRow(r);
  }
  sinkronLibur({ ss: ss, sh: sh });
  return listHolidays(target.slice(0, 4));
}

/* ---------- pembaruan terjadwal ---------- */

/**
 * Semua pemeriksaan jadwal lewat tiga helper di bawah.
 *
 * Alasan: objek trigger yang dikembalikan ScriptApp.getProjectTriggers() tidak
 * selalu berbentuk sama — di sebagian deployment (terutama web app yang berjalan
 * sebagai "siapa saja") anggotanya bisa berupa objek biasa tanpa metode
 * getFunctionName, dan itu membuat layar pengingat mati dengan
 * "TypeError: t.getFunctionName is not a function". Padahal isiannya aman;
 * hanya pembacaan jadwalnya yang gagal. Jadi nama fungsi dibaca seadanya, dan
 * kalau daftar trigger sama sekali tidak bisa diambil, status dipakai dari flag
 * Script Properties lalu masalahnya dilaporkan apa adanya ke layar.
 */

/** Nama fungsi satu objek trigger, tanpa pernah melempar. */
function namaPemicu_(t) {
  try {
    if (t && typeof t.getFunctionName === 'function') return String(t.getFunctionName());
  } catch (err) { /* bentuk lain dicoba di bawah */ }
  if (t && typeof t === 'object') {
    var lain = t.fungsi || t.functionName || t.fn;
    if (lain) return String(lain);
  }
  return '';
}

/** { bisaDibaca: boolean, alasan: string, daftar: [{pemicu, fungsi}] } */
function pemicuProyek_() {
  var out = { bisaDibaca: true, alasan: '', daftar: [] };
  var mentah;
  try {
    mentah = ScriptApp.getProjectTriggers();
  } catch (err) {
    out.bisaDibaca = false;
    out.alasan = String((err && err.message) || err);
    return out;
  }
  if (!mentah || typeof mentah.length !== 'number') {
    out.bisaDibaca = false;
    out.alasan = 'ScriptApp.getProjectTriggers() tidak mengembalikan daftar.';
    return out;
  }
  for (var i = 0; i < mentah.length; i++) {
    out.daftar.push({ pemicu: mentah[i], fungsi: namaPemicu_(mentah[i]) });
  }
  return out;
}

/** Jumlah + hapus trigger milik satu fungsi names. */
function bersihkanPemicu_(pm, nama) {
  var hasil = { terhapus: 0, gagal: '' };
  pm.daftar.forEach(function (x) {
    if (x.fungsi !== nama) return;
    try {
      ScriptApp.deleteTrigger(x.pemicu);
      hasil.terhapus++;
    } catch (err) {
      hasil.gagal = String((err && err.message) || err);
    }
  });
  if (!pm.bisaDibaca) {
    hasil.gagal = (hasil.gagal ? hasil.gagal + '; ' : '') +
      'Daftar trigger tidak bisa dibaca (' + pm.alasan + ') — hapus manual di Apps Script > Triggers.';
  }
  return hasil;
}

function adaPemicu_(pm, nama) {
  return pm.daftar.some(function (x) { return x.fungsi === nama; });
}

function pasangTriggerLibur(hari) {
  var jam = Number(hari) > 0 ? Math.min(Number(hari), 30) : 1;
  hapusTriggerLibur();
  var prop = PropertiesService.getScriptProperties();
  try {
    ScriptApp.newTrigger('sinkronLiburTerjadwal').timeBased().everyDays(jam)
      .atHour(7).create();
  } catch (err) {
    /* sama seperti pasangPengingat: kalau Apps Script menolak (mis. izin belum
       diberi), jangan tinggalkan penanda palsu — layar harus jujur */
    prop.deleteProperty(KUNCI_JADWAL);
    return {
      ok: false,
      alasan: 'Jadwal sinkronisasi libur tidak bisa dipasang: ' +
        String((err && err.message) || err) +
        '. Pasang manual di Apps Script > Triggers (fungsi sinkronLiburTerjadwal, ' +
        'time-based, tiap ' + jam + ' hari) atau memakai tombol Sinkronkan/manual saja.'
    };
  }
  prop.setProperty(KUNCI_JADWAL, String(jam));
  var pm = pemicuProyek_();
  return {
    ok: true, setiapHari: jam, bisaDibaca: pm.bisaDibaca,
    catatan: 'Sinkronisasi libur otomatis berjalan tiap ' + jam + ' hari (pagi).' +
      (pm.bisaDibaca ? '' : ' (Daftar trigger tidak bisa dibaca dari web app ini; jadwal ' +
        'dipercaya dari penanda yang baru disimpan — cek Apps Script > Triggers bila perlu.)')
  };
}

function hapusTriggerLibur() {
  var pm = pemicuProyek_();
  var bersih = bersihkanPemicu_(pm, 'sinkronLiburTerjadwal');
  if (bersih.terhapus) PropertiesService.getScriptProperties().deleteProperty(KUNCI_JADWAL);
  return { ok: true, terhapus: bersih.terhapus, catatan: bersih.gagal };
}

function statusTriggerLibur() {
  var pm = pemicuProyek_();
  var hari = Number(PropertiesService.getScriptProperties().getProperty(KUNCI_JADWAL) || 1);
  var flag = PropertiesService.getScriptProperties().getProperty(KUNCI_JADWAL);
  var aktif = pm.bisaDibaca ? adaPemicu_(pm, 'sinkronLiburTerjadwal') : !!flag;
  return {
    aktif: aktif, setiapHari: aktif ? hari : 0,
    bisaDibaca: pm.bisaDibaca, alasan: pm.alasan
  };
}

/** Dipanggil trigger: pakai URL resmi (kalau diisi) lalu sinkron ke tab Libur. */
function sinkronLiburTerjadwal(e) {
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var hasil = { dicoba: false, dariUrl: null, sinkron: null };
  var u = String(cfg.SUMBER_LIBUR_URL || '').trim();
  if (u) {
    hasil.dicoba = true;
    try { hasil.dariUrl = ambilLiburDariUrl(u); }
    catch (err) { hasil.error = err.message; }
  }
  hasil.sinkron = sinkronLibur();
  hasil.ok = true;
  return hasil;
}

/* ==================================================================== */
/* Pengingat: harian, mingguan, akhir bulan + tagihan bulan lalu         */
/* ==================================================================== */

var KUNCI_PENGINGAT = 'PENGINGAT_JAM';
/** Web App URL terakhir yang dikenali otomatis (lihat tautanAplikasi()). */
var KUNCI_URL_APLIKASI = 'URL_APLIKASI_AUTO';
/** Daftar tanggal di surat dibatasi supaya email tetap enak dibaca. */
var BATAS_DAFTAR_PENGINGAT = 20;
/** WhatsApp: daftar tanggal dipangkas lebih ketat, layar HP tidak muat banyak. */
var BATAS_DAFTAR_WA = 8;

/**
 * Skala yang bisa dicentang. Urutan array = prioritas bila beberapa skala
 * jatuh pada hari yang sama — satu hari maksimal satu surat.
 */
var SKALA_PENGINGAT = ['AKHIR_BULAN', 'BULANAN', 'MINGGUAN', 'HARIAN'];
var LABEL_SKALA = {
  AKHIR_BULAN: 'Akhir bulan', BULANAN: 'Tagihan bulan lalu',
  MINGGUAN: 'Mingguan', HARIAN: 'Harian'
};
/** Sama seperti perilaku lama: harian + tagih bulan lalu setiap tanggal 1. */
var SKALA_BAWAAN = 'HARIAN,BULANAN';

/**
 * Skala yang aktif dari Config. Selalu disusun ulang mengikuti SKALA_PENGINGAT
 * supaya urutan fungsi ini = urutan prioritas, apa pun cara usernya mencentang.
 */
function skalaPengingat_(cfg) {
  var mentah = String(cfg.PENGINGAT_SKALA || '').toUpperCase();
  var pilih = mentah.split(/[,; ]+/).filter(function (s) {
    return SKALA_PENGINGAT.indexOf(s) >= 0;
  });
  if (!pilih.length) pilih = SKALA_BAWAAN.split(',');
  return SKALA_PENGINGAT.filter(function (kode) { return pilih.indexOf(kode) >= 0; });
}

/**
 * Nomor WhatsApp -> format internasional '628...'.
 * Menerima apa pun yang biasa diketik di HP: 0812-3456-7890, +62 812 3456 7890,
 * 81234567890, 6281234567890. Yang ditolak: kosong, huruf saja, terlalu pendek,
 * awalan 00 (kode negara ditulis '00'), dan nomor kantor 021/6221 — bukan HP.
 */
function nomorWa_(mentah) {
  var angka = String(mentah || '').replace(/[^0-9]/g, '');
  if (!angka) return '';
  if (angka.indexOf('00') === 0) return '';
  if (angka.charAt(0) === '0') {
    if (angka.charAt(1) !== '8') return '';           // 021 555 1234 = telepon kantor
    angka = '62' + angka.slice(1);
  } else if (angka.indexOf('62') === 0) {
    if (angka.charAt(2) !== '8') return '';           // +62 21 ... juga kantor
  } else {
    angka = '62' + angka;                             // 81234567890 -> 6281234567890
  }
  return /^\d{9,15}$/.test(angka) ? angka : '';
}

/** Tautan wa.me dengan pesan sudah terisi — user tinggal tekan kirim. */
function waTautan_(nomor, teks) {
  var n = nomorWa_(nomor);
  return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(teks) : '';
}

/**
 * Tautan web app yang dipakai surat & pesan WhatsApp pengingat, supaya satu
 * sentuhan langsung membuka isian SKP di ponsel.
 *
 * Diisi dari Web App URL Deploy (ScriptApp.getService().getUrl) sehingga user
 * tidak perlu menyalin apa pun; nilai URL_APLIKASI di tab Pengaturan tetap
 * menang bila diisi manual (mis. memakai tautan pendek sendiri). Hasil terakhir
 * disimpan di Script Properties karena getUrl() tidak selalu tersedia saat
 * dijalankan dari trigger.
 */
function tautanAplikasi(cfg) {
  var prop = PropertiesService.getScriptProperties();
  var manual = String((cfg || {}).URL_APLIKASI || '').trim();
  if (/^https?:\/\//i.test(manual)) return manual;
  var auto = '';
  try { auto = String(ScriptApp.getService().getUrl() || '').trim(); } catch (err) { auto = ''; }
  if (/^https?:\/\//i.test(auto)) {
    if (prop.getProperty(KUNCI_URL_APLIKASI) !== auto) {
      try { prop.setProperty(KUNCI_URL_APLIKASI, auto); } catch (err) { /* dibaca saja */ }
    }
    return auto;
  }
  var tersimpan = String(prop.getProperty(KUNCI_URL_APLIKASI) || '').trim();
  return /^https?:\/\//i.test(tersimpan) ? tersimpan : '';
}

/** Dipakai layar: dari mana tautan itu datang, supaya bisa dijelaskan ke user. */
function sumberTautanAplikasi_(cfg, tautan) {
  var manual = String((cfg || {}).URL_APLIKASI || '').trim();
  if (/^https?:\/\//i.test(manual)) return 'Diisi sendiri di tab Pengaturan';
  if (!tautan) return 'Belum diketahui — jalankan aplikasi lewat URL Deploy, atau isi URL_APLIKASI di Pengaturan';
  return 'Dikenali otomatis dari URL Deploy web app';
}

/**
 * Tanggal yang SEHARUSNYA punya isian tetapi masih kosong sampai `sampaiIso`.
 * Hanya hari kerja dan dinas luar; Sabtu/Minggu/libur nasional dilewati.
 * `dariIso` (opsional) membatasi ke satu periode, dipakai skala mingguan.
 */
function hariBolong_(ss, year, month, sampaiIso, dariIso) {
  var tasks = readTasks_(ss);
  var log = readLog_(ss, year, month);
  var hariMap = readHariMap_(ss), libur = readLibur_(ss, year);
  var jumlahHari = new Date(year, month, 0).getDate();
  var sampai = Number(String(sampaiIso).slice(8, 10)) || jumlahHari;
  var mulai = Number(String(dariIso || '').slice(8, 10)) || 1;
  if (String(dariIso || '').slice(0, 7) !== String(year) + '-' + pad2_(month)) mulai = 1;
  var bolong = [];
  for (var d = mulai; d <= Math.min(jumlahHari, sampai); d++) {
    var iso = year + '-' + pad2_(month) + '-' + pad2_(d);
    var dow = new Date(year, month - 1, d).getDay();
    var st = resolveStatus_(iso, dow, hariMap, libur);
    var bolehIsi = st.status === STATUS.KERJA || st.status === STATUS.DINAS_LUAR;
    if (!bolehIsi) continue;
    var ada = false;
    [1, 2].forEach(function (L) {
      tasks[L].forEach(function (t) { if ((log[iso + '|' + L + '|' + t.no] || 0) > 0) ada = true; });
    });
    if (!ada) {
      bolong.push({ tanggal: iso, hari: HARI_SINGKAT[dow], nomor: d, status: LABEL_STATUS[st.status] });
    }
  }
  return bolong;
}

/** Hari kerja (atau dinas luar) TERAKHIR bulan itu — patokan skala akhir bulan. */
function hariKerjaTerakhir_(ss, year, month) {
  var hariMap = readHariMap_(ss), libur = readLibur_(ss, year);
  var jumlahHari = new Date(year, month, 0).getDate();
  for (var d = jumlahHari; d >= 1; d--) {
    var iso = year + '-' + pad2_(month) + '-' + pad2_(d);
    var st = resolveStatus_(iso, new Date(year, month - 1, d).getDay(), hariMap, libur);
    if (st.status === STATUS.KERJA || st.status === STATUS.DINAS_LUAR) return iso;
  }
  return '';
}

/** Senin..Minggu (indeks 0..6) dari minggu yang memuat `kini`. */
function rentangMinggu_(kini) {
  var dow = kini.getDay();                       // 0 = Minggu
  var mundur = dow === 0 ? 6 : dow - 1;          // Senin sebagai awal minggu
  var sen = new Date(kini.getFullYear(), kini.getMonth(), kini.getDate() - mundur);
  var min = new Date(sen.getFullYear(), sen.getMonth(), sen.getDate() + 6);
  return { dari: isoHari_(sen), sampai: isoHari_(min), dariTanggal: sen };
}

/** Nama hari singkat yang dipilih untuk skala mingguan (bawaan Jumat). */
function hariMingguan_(cfg) {
  var h = String(cfg.PENGINGAT_HARI || 'Jum').replace(/^\w/, function (c) { return c.toUpperCase(); });
  return HARI_SINGKAT.indexOf(h) >= 0 ? h : 'Jum';
}

/**
 * Skala apa saja yang jatuh pada hari `kini`. Tanggal 1 khusus: yang ditagih
 * bulan sebelumnya, jadi skala lain tidak ikut kirim (satu surat satu hari).
 */
function skalaHariIni_(ss, cfg, kini) {
  var aktif = skalaPengingat_(cfg);
  var y = kini.getFullYear(), m = kini.getMonth() + 1;
  if (aktif.indexOf('BULANAN') >= 0 && kini.getDate() === 1) return ['BULANAN'];
  var out = [];
  if (aktif.indexOf('AKHIR_BULAN') >= 0 &&
    hariKerjaTerakhir_(ss, y, m) === isoHari_(kini)) out.push('AKHIR_BULAN');
  if (aktif.indexOf('MINGGUAN') >= 0 &&
    HARI_SINGKAT[kini.getDay()] === hariMingguan_(cfg)) out.push('MINGGUAN');
  if (aktif.indexOf('HARIAN') >= 0) out.push('HARIAN');
  return SKALA_PENGINGAT.filter(function (kode) { return out.indexOf(kode) >= 0; });
}

/** Periode + judul untuk satu skala; dipakai surat email, pesan WA, dan pratinjau. */
function konteksSkala_(cfg, skala, y, m, kini) {
  var akhirBulan = y + '-' + pad2_(m) + '-' + pad2_(new Date(y, m, 0).getDate());
  if (skala === 'BULANAN') {
    var pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
    return {
      skala: 'BULANAN', label: LABEL_SKALA.BULANAN, tahun: py, bulan: pm,
      sampai: py + '-' + pad2_(pm) + '-' + pad2_(new Date(py, pm, 0).getDate()), dari: '',
      periode: 'laporan bulan lalu masih harus diselesaikan'
    };
  }
  if (skala === 'AKHIR_BULAN') {
    return {
      skala: 'AKHIR_BULAN', label: LABEL_SKALA.AKHIR_BULAN, tahun: y, bulan: m,
      sampai: akhirBulan, dari: '',
      periode: 'bulan ini akan ditutup — hari kerja terakhir bulan ' +
        BULAN_NAMA[m - 1] + ' adalah ' + akhirBulan
    };
  }
  if (skala === 'MINGGUAN') {
    var r = rentangMinggu_(kini);
    var mulai = r.dari.slice(0, 7) === y + '-' + pad2_(m) ? r.dari : '';
    return {
      skala: 'MINGGUAN', label: LABEL_SKALA.MINGGUAN, tahun: y, bulan: m,
      sampai: isoHari_(kini), dari: mulai,
      periode: 'seminggu ini (' + r.dari + ' s.d. ' + r.sampai + ')'
    };
  }
  return {
    skala: 'HARIAN', label: LABEL_SKALA.HARIAN, tahun: y, bulan: m,
    sampai: isoHari_(kini), dari: '',
    periode: 'sampai hari ini'
  };
}

/**
 * Isi surat pengingat: satu fungsi, dipakai pratinjau, email, maupun pesan WA.
 * `konteks` (opsional) dari konteksSkala_(); tanpa itu = harian bulan tsb.
 */
function isiPengingat_(ss, cfg, year, month, sampaiIso, konteks) {
  var k = konteks || { skala: 'HARIAN', label: LABEL_SKALA.HARIAN, dari: '', periode: 'sampai ' + sampaiIso };
  var bolong = hariBolong_(ss, k.tahun || year, k.bulan || month, sampaiIso, k.dari);
  var tahun = k.tahun || Number(year), bulan = k.bulan || Number(month);
  var namaBulan = BULAN_NAMA[bulan - 1] + ' ' + tahun;
  var perlu = bolong.length > 0;
  var baris = bolong.slice(0, BATAS_DAFTAR_PENGINGAT).map(function (b) {
    return '  - ' + b.tanggal + ' (' + b.hari + ')';
  });
  if (bolong.length > BATAS_DAFTAR_PENGINGAT) {
    baris.push('  - ... dan ' + (bolong.length - BATAS_DAFTAR_PENGINGAT) + ' hari lainnya.');
  }
  var wa = nomorWa_(cfg.PENGINGAT_WA);
  var tautan = tautanAplikasi(cfg);
  var waTeks = ringkasPengingatWa_(tautan, k, namaBulan, bolong, perlu);
  var subjek = (perlu ? '[SKP ' + k.label + '] ' + bolong.length + ' hari belum terisi — '
    : '[SKP ' + k.label + '] Lengkap — ') + namaBulan;
  var tubuh = 'Halo ' + (cfg.NAMA || 'Pegawai') + ',\n\n' +
    'Pengingat ' + k.label + ' — ' + namaBulan + ' (' + k.periode + ')\n\n' +
    (perlu
      ? 'Isian SKP masih ada yang kosong — ' + bolong.length + ' hari kerja belum diisi:\n' +
        baris.join('\n') + '\n\n'
      : 'Semua hari kerja sudah terisi. Terima kasih.\n\n') +
    /* Tautan selalu dipakai dua kali: satu baris "isi sekarang" yang bisa
       ditekan, satu lagi sebagai teks kalau client tidak menautkannya. */
    (tautan
      ? 'Isi sekarang (tekan tautan ini dari ponsel atau komputer):\n' + tautan + '\n\n' +
        'Setelah terisi, klik "Buat PDF" bila laporan ' + namaBulan + ' belum dibuat.\n'
      : 'Buka aplikasi SKP, isi nilainya, lalu klik Buat PDF ke Drive bila laporan bulan ini belum dibuat.\n' +
        '(Tautan aplikasi belum dikenali — lihat kartu Pengingat di layar atau URL_APLIKASI di tab Pengaturan.)\n') +
    (wa ? 'Lewat WhatsApp (sekali sentuh, tinggal tekan kirim): ' + waTautan_(wa, waTeks) + '\n' : '') +
    '\n— Pengingat otomatis SKP Harian v' + VERSI + ' · © Yoyok Dwi Kurniarahman';
  return {
    ok: true, perlu: perlu, tahun: tahun, bulan: bulan,
    namaBulan: namaBulan, sampai: sampaiIso, jumlah: bolong.length, bolong: bolong,
    skala: k.skala, labelSkala: k.label, periode: k.periode,
    subjek: subjek, tubuh: tubuh, html: htmlSurat_(tubuh),
    ke: String(cfg.PENGINGAT_EMAIL || '').trim(),
    tautan: tautan, tautanDari: sumberTautanAplikasi_(cfg, tautan),
    wa: wa, waUrl: wa ? waTautan_(wa, waTeks) : '', waTeks: waTeks,
    aktif: String(cfg.PENGINGAT || 'TIDAK').toUpperCase() === 'YA'
  };
}

/** Versi HTML surat: teks yang sama, tapi tautannya bisa langsung ditekan. */
function htmlSurat_(teks) {
  var aman = String(teks).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;' +
    'font-size:14px;line-height:1.55;color:#22304a">' +
    aman.replace(/\n/g, '<br>')
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>') +
    '</div>';
}

/** Versi pendek untuk WhatsApp: max BATAS_DAFTAR_WA tanggal + tautan aplikasi. */
function ringkasPengingatWa_(tautan, k, namaBulan, bolong, perlu) {
  var baris = (perlu ? bolong.slice(0, BATAS_DAFTAR_WA).map(function (b) {
    return '• ' + b.tanggal + ' (' + b.hari + ')';
  }) : []);
  return '[SKP ' + k.label + '] ' + namaBulan + '\n' +
    (perlu
      ? bolong.length + ' hari kerja belum diisi — ' + k.periode + ':\n' + baris.join('\n') +
        (bolong.length > BATAS_DAFTAR_WA ? '\n' + (bolong.length - BATAS_DAFTAR_WA) +
          ' hari lainnya juga belum terisi.' : '')
      : 'Semua hari kerja sudah terisi. Mantap.') +
    '\n' + (tautan ? 'Isi di sini: ' + tautan + '\n'
      : 'Isi lewat aplikasi SKP (tautan belum tersimpan di Pengaturan).') +
    '\n— SKP Harian v' + VERSI + ' · © Yoyok Dwi Kurniarahman';
}

/**
 * Dipanggil trigger setiap hari. Skala yang jatuh hari ini dipilih lewat
 * skalaHariIni_(); tanggal 1 menagih bulan sebelumnya. Satu hari satu surat.
 */
function pengingatHarian(e) {
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  /* e.tanggal hanya untuk pengujian/manual: 'YYYY-MM-DD' dianggap tengah hari */
  var kini = (e && e.tanggal)
    ? new Date(String(e.tanggal) + (String(e.tanggal).length === 10 ? 'T12:00:00' : ''))
    : new Date();
  var jam = Number(cfg.PENGINGAT_JAM || 19);
  var daftar = skalaHariIni_(ss, cfg, kini);
  if (!daftar.length) return { ok: true, dikirim: false, alasan: 'bukan hari pengingat', skala: [] };
  var hasil = [];
  for (var i = 0; i < daftar.length; i++) {
    var k = konteksSkala_(cfg, daftar[i], kini.getFullYear(), kini.getMonth() + 1, kini);
    var isi = isiPengingat_(ss, cfg, k.tahun, k.bulan, k.sampai, k);
    hasil.push({ skala: k.skala, perlu: isi.perlu, jumlah: isi.jumlah });
    if (!isi.perlu) continue;
    if (String(cfg.PENGINGAT || 'TIDAK').toUpperCase() !== 'YA') {
      return { ok: true, dikirim: false, alasan: 'pengingat mati', skala: daftar, info: isi };
    }
    if (!isi.ke) {
      return {
        ok: true, dikirim: false, alasan: 'email belum diisi', skala: daftar, info: isi,
        waUrl: isi.waUrl, catatan: isi.wa ? 'Nomor WhatsApp tersimpan; buka tautannya dari ' +
          'tab Pengaturan atau kirim sendiri.' : 'Isi email dan/atau nomor WhatsApp di Pengaturan.'
      };
    }
    /* tanggal 1 (BULANAN) langsung jalan; skala lain menunggu jam pilihan */
    if (kini.getDate() !== 1 && kini.getHours() < jam) {
      return { ok: true, dikirim: false, alasan: 'belum pukul ' + jam, skala: daftar, info: isi };
    }
    MailApp.sendEmail({ to: isi.ke, subject: isi.subjek, body: isi.tubuh, htmlBody: isi.html });
    return {
      ok: true, dikirim: true, ke: isi.ke, jumlah: isi.jumlah, skala: [k.skala],
      label: k.label, waUrl: isi.waUrl, info: isi, cek: hasil
    };
  }
  return { ok: true, dikirim: false, alasan: 'lengkap', skala: daftar, cek: hasil, info: isi };
}

/** Pratinjau di layar: tidak mengirim apa pun. `skala` opsional. */
function pratinjauPengingat(year, month, skala) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var kini = new Date();
  var y = Number(year) || kini.getFullYear();
  var m = Number(month) || kini.getMonth() + 1;
  var k = skala && LABEL_SKALA[String(skala).toUpperCase()]
    ? konteksSkala_(cfg, String(skala).toUpperCase(), y, m, kini)
    : {
      skala: 'HARIAN', label: LABEL_SKALA.HARIAN, tahun: y, bulan: m, dari: '',
      sampai: (y === kini.getFullYear() && m === kini.getMonth() + 1)
        ? isoHari_(kini)
        : y + '-' + pad2_(m) + '-' + pad2_(new Date(y, m, 0).getDate()),
      periode: 'sampai ' + ((y === kini.getFullYear() && m === kini.getMonth() + 1)
        ? isoHari_(kini) : 'akhir bulan')
    };
  return isiPengingat_(ss, cfg, k.tahun, k.bulan, k.sampai, k);
}

/** Kirim sekarang juga (tombol uji) — satu-satunya jalan mengirim di luar jadwal. */
function kirimPengingatSekarang(year, month, skala) {
  var p = pratinjauPengingat(year, month, skala);
  if (!p.ke) {
    return {
      ok: false, alasan: 'Alamat email pengingat belum diisi di tab Pengaturan.',
      info: p, waUrl: p.waUrl
    };
  }
  MailApp.sendEmail({ to: p.ke, subject: p.subjek, body: p.tubuh, htmlBody: p.html });
  return { ok: true, dikirim: true, ke: p.ke, jumlah: p.jumlah, info: p, waUrl: p.waUrl };
}

/**
 * Tautan WhatsApp siap kirim, dibuat tanpa mengirim apa pun (tombol "Buka
 * WhatsApp"). Nomor boleh dipakai sesekali tanpa dipasang sebagai jadwal.
 */
function tautanPengingatWa(year, month, skala, nomor) {
  var p = pratinjauPengingat(year, month, skala);
  if (nomor) {
    var n = nomorWa_(nomor);
    if (!n) return { ok: false, alasan: 'Nomor WhatsApp belum benar (contoh: 0812-3456-7890).' };
    return {
      ok: true, url: waTautan_(n, p.waTeks), teks: p.waTeks, nomor: n,
      jumlah: p.jumlah, namaBulan: p.namaBulan, label: p.labelSkala,
      tautan: p.tautan, tautanDari: p.tautanDari
    };
  }
  return {
    ok: !!p.waUrl, url: p.waUrl, teks: p.waTeks, nomor: p.wa, jumlah: p.jumlah,
    namaBulan: p.namaBulan, label: p.labelSkala,
    tautan: p.tautan, tautanDari: p.tautanDari,
    alasan: p.waUrl ? '' : 'Nomor WhatsApp belum diisi di tab Pengaturan.'
  };
}

/** Pasang jadwal. Argumen ke-3..5 opsional supaya panggilan lama tetap bekerja. */
function pasangPengingat(jam, email, wa, skala, hari) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var h = Math.max(0, Math.min(23, Number(jam) >= 0 ? Number(jam) : 19));
  var cfg = { PENGINGAT: 'YA', PENGINGAT_JAM: String(h) };
  if (email !== undefined && email !== null) cfg.PENGINGAT_EMAIL = String(email).trim();
  if (wa !== undefined && wa !== null) {
    var n = nomorWa_(wa);
    if (String(wa).trim() && !n) {
      return { ok: false, alasan: 'Nomor WhatsApp belum benar (contoh: 0812-3456-7890).' };
    }
    cfg.PENGINGAT_WA = n;
  }
  if (skala !== undefined && skala !== null) {
    var daftar = (Array.isArray(skala) ? skala.join(',') : String(skala))
      .split(/[,; ]+/).filter(function (s) { return SKALA_PENGINGAT.indexOf(s.toUpperCase()) >= 0; })
      .map(function (s) { return s.toUpperCase(); });
    if (!daftar.length) return { ok: false, alasan: 'Pilih minimal satu skala pengingat.' };
    cfg.PENGINGAT_SKALA = SKALA_PENGINGAT.filter(function (kode) {
      return daftar.indexOf(kode) >= 0;
    }).join(',');
  }
  if (hari !== undefined && hari !== null) {
    var hh = String(hari).replace(/^\w/, function (c) { return c.toUpperCase(); });
    if (HARI_SINGKAT.indexOf(hh) < 0) return { ok: false, alasan: 'Hari mingguan tidak dikenal: ' + hari };
    cfg.PENGINGAT_HARI = hh;
  }
  saveConfig(cfg);
  hapusPengingat(true);
  PropertiesService.getScriptProperties().setProperty(KUNCI_PENGINGAT, String(h));
  var gagalPasang = '';
  try {
    ScriptApp.newTrigger('pengingatHarian').timeBased().everyDays(1).atHour(h).create();
  } catch (err) {
    /* trigger tidak terpasang (mis. belum memberi izin saat Deploy): flag di
       atas sudah terlanjur ada, jadi hapus lagi supaya layarnya jujur */
    gagalPasang = String((err && err.message) || err);
    PropertiesService.getScriptProperties().deleteProperty(KUNCI_PENGINGAT);
    return {
      ok: false,
      alasan: 'Jadwal pengingat tidak bisa dipasang: ' + gagalPasang +
        '. Buka aplikasi lewat URL Deploy Anda sendiri, lalu jalankan Deploy > Manage deployments > ' +
        'Authorization, atau pasang trigger manual di Apps Script > Triggers (fungsi pengingatHarian).',
      catatan: gagalPasang
    };
  }
  var pm = pemicuProyek_();
  var baru = readConfig_(ss);
  var pilih = skalaPengingat_(baru);
  return {
    ok: true, jam: h, email: String(baru.PENGINGAT_EMAIL || '').trim(),
    wa: String(baru.PENGINGAT_WA || ''), skala: pilih,
    hari: hariMingguan_(baru),
    pemicuBisaDibaca: pm.bisaDibaca, pemicuAlasan: pm.alasan,
    tercatat: pm.bisaDibaca ? adaPemicu_(pm, 'pengingatHarian') : true,
    catatan: 'Pengingat ' + pilih.map(function (s) { return LABEL_SKALA[s]; }).join(' + ') +
      ' diperiksa setiap hari sekitar pukul ' + pad2_(h) + '.00 (WITA).' +
      (pm.bisaDibaca ? '' : ' (Daftar trigger tidak bisa dibaca dari web app ini; jadwal dipercaya dari ' +
        'penanda yang baru disimpan. Hentikan jadwal lewat tombol Hentikan, atau periksa di ' +
        'Apps Script > Triggers.)')
  };
}

/** `senyap` = true dipakai saat memasang ulang: jangan hapus sifatnya di Config. */
function hapusPengingat(senyap) {
  var pm = pemicuProyek_();
  var bersih = bersihkanPemicu_(pm, 'pengingatHarian');
  PropertiesService.getScriptProperties().deleteProperty(KUNCI_PENGINGAT);
  if (!senyap) saveConfig({ PENGINGAT: 'TIDAK' });
  return {
    ok: true, terhapus: bersih.terhapus, bisaDibaca: pm.bisaDibaca,
    catatan: bersih.gagal || 'Jadwal pengingat dihentikan.'
  };
}

function statusPengingat() {
  var cfg = readConfig_(getSpreadsheet_());
  var prop = PropertiesService.getScriptProperties();
  var pm = pemicuProyek_();
  /* Apps Script kadang tidak memberi daftar trigger ke web app; flag yang
     dipasang saat "Pasang Pengingat" tetap menjadi bukti terbaik yang ada. */
  var terjadwal = pm.bisaDibaca ? adaPemicu_(pm, 'pengingatHarian') : !!prop.getProperty(KUNCI_PENGINGAT);
  var tautan = tautanAplikasi(cfg);
  return {
    terjadwal: terjadwal,
    jam: terjadwal ? Number(prop.getProperty(KUNCI_PENGINGAT) ||
      cfg.PENGINGAT_JAM || 19) : 0,
    pemicuBisaDibaca: pm.bisaDibaca,
    pemicuAlasan: pm.alasan,
    email: String(cfg.PENGINGAT_EMAIL || '').trim(),
    wa: String(cfg.PENGINGAT_WA || '').trim(),
    tautan: tautan,
    tautanDari: sumberTautanAplikasi_(cfg, tautan),
    skala: skalaPengingat_(cfg),
    hari: hariMingguan_(cfg),
    skalaSemua: SKALA_PENGINGAT.map(function (kode) {
      return { kode: kode, label: LABEL_SKALA[kode] };
    }),
    hariSemua: HARI_SINGKAT.slice(1),
    diizinkan: String(cfg.PENGINGAT || 'TIDAK').toUpperCase() === 'YA'
  };
}

/* ==================================================================== */
/* PDF — kertas, warna, dan gambar dibuat sendiri (tanpa Google Docs) */
/* ==================================================================== */

/**
 * Folder Drive tempat PDF disimpan.
 *
 * ID-nya dipatok di Script Properties supaya SEMUA fungsi (buat PDF, daftar
 * file, arsip, bukti) selalu memakai folder yang sama. Dulu pencarian berdasarkan
 * nama saja: kalau ada dua folder bernama "SKP Laporan" (mis. satu warisan versi
 * lama atau satu di Trash lalu dibuat lagi), PDF bisa masuk folder A sedangkan
 * daftar file membaca folder B -> user melihat "0 file ditemukan di folder
 * SKP Laporan" padahal PDF-nya ada.
 */
var PROP_FOLDER_ID = 'FOLDER_DRIVE_ID';
var PROP_FOLDER_NAMA = 'FOLDER_DRIVE_NAMA';

function pastikanFolderPdf_(folder, nama, props) {
  try {
    props.setProperty(PROP_FOLDER_ID, folder.getId());
    props.setProperty(PROP_FOLDER_NAMA, nama);
  } catch (eSimpan) { }
  return folder;
}

function ensureFolder_(name) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP_FOLDER_ID);
  if (id && props.getProperty(PROP_FOLDER_NAMA) === name) {
    try { return DriveApp.getFolderById(id); }
    catch (eHilang) {
      /* folder dipindah ke Trash / dihapus: lupa ID-nya, cari ulang berdasarkan nama */
      props.deleteProperty(PROP_FOLDER_ID);
      props.deleteProperty(PROP_FOLDER_NAMA);
    }
  }
  var kandidat = [];
  var it = DriveApp.getFoldersByName(name);
  while (it.hasNext()) kandidat.push(it.next());
  if (!kandidat.length) return pastikanFolderPdf_(DriveApp.createFolder(name), name, props);
  /* lebih dari satu folder bernama sama: pakai yang sudah berisi PDF laporan */
  var penuh = kandidat.filter(function (f) {
    try { return f.getFilesByType(MimeType.PDF).hasNext(); } catch (e) { return false; }
  });
  return pastikanFolderPdf_((penuh.length ? penuh[0] : kandidat[0]), name, props);
}

/**
 * Tulis teks ke kanvas PDF. (x, y) = sudut kiri atas kotak, (w, h) = kotak
 * tempat teks diletakkan; align 'l' | 'c' | 'r'. Garis dasar dihitung dari
 * tinggi kotak supaya teks selalu vertikal tengah.
 */
function pdfTeks_(k, teks, x, y, w, h, ukuran, opts) {
  opts = opts || {};
  var bold = !!opts.bold;
  var s = String(teks === null || teks === undefined ? '' : teks);
  var align = opts.align || 'l';
  var selebar = pdfLebarTeks_(s, ukuran, bold);
  if (opts.paksa && selebar > w && selebar > 0) {
    ukuran = Math.max(opts.paksaMin || 5, ukuran * w / selebar);
    selebar = pdfLebarTeks_(s, ukuran, bold);
  }
  if (align === 'none') align = 'l';
  var tx = align === 'c' ? x + (w - selebar) / 2 : (align === 'r' ? x + w - selebar : x);
  if (tx < x) tx = x;
  var by = y + h / 2 + ukuran * 0.35;
  pdfOp_(k, 'BT /' + (bold ? 'F2 ' : 'F1 ') + ukuran.toFixed(2) + ' Tf ' +
    pdfNilaiWarna_(opts.warna || WARNA.teks) + ' rg ' +
    tx.toFixed(2) + ' ' + (k.h - by).toFixed(2) + ' Td ' + pdfLepasTeks_(s) + ' Tj ET');
  if (opts.garisBawah) {
    var gg = y + h / 2 + ukuran * 0.35 + 1.6;
    pdfOp_(k, '0.6 w ' + pdfNilaiWarna_(opts.warna || WARNA.teks) + ' RG ' +
      tx.toFixed(2) + ' ' + (k.h - gg).toFixed(2) + ' m ' + (tx + selebar).toFixed(2) +
      ' ' + (k.h - gg).toFixed(2) + ' l S');
  }
  return selebar;
}

/** Lebar teks dalam poin memakai metrik huruf Helvetica asli. */
function pdfLebarTeks_(s, ukuran, bold) {
  var tabel = bold ? HELV_B : HELV;
  var t = 0;
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    var isti = c > 255 && PDF_ISTIMEWA[c] ? PDF_ISTIMEWA[c][1] : 0;
    t += isti ? isti : (c >= 32 && c <= 126) ? tabel[c - 32]
      : c === 183 ? 278                     /* titik tengah '·' */
        : (c === 178 || c === 176 ? 400 : 556);
  }
  return t * ukuran / 1000;
}

/** Persegi panjang (terisi dan/atau bergaris). y dihitung dari atas kertas. */
function pdfKotak_(k, x, y, w, h, isi, garis, tebal) {
  var op = x.toFixed(2) + ' ' + (k.h - y - h).toFixed(2) + ' ' + w.toFixed(2) + ' ' + h.toFixed(2) + ' re';
  if (isi) {
    pdfOp_(k, pdfNilaiWarna_(isi) + ' rg ' + op + ' f');
  }
  if (garis) {
    pdfOp_(k, (tebal || 0.5) + ' w ' + pdfNilaiWarna_(garis) + ' RG ' + op + ' S');
  }
}

/** Garis lurus; y dihitung dari atas kertas. */
function pdfGaris_(k, x1, y1, x2, y2, tebal, warna) {
  pdfOp_(k, (tebal || 0.5) + ' w ' + pdfNilaiWarna_(warna || WARNA.garis) + ' RG ' +
    x1.toFixed(2) + ' ' + (k.h - y1).toFixed(2) + ' m ' +
    x2.toFixed(2) + ' ' + (k.h - y2).toFixed(2) + ' l S');
}

function pdfBaru_(lebar, tinggi) { return { w: lebar, h: tinggi, ops: [], gambar: [] }; }
function pdfOp_(k, op) { k.ops.push(op); }

/**
 * Daftarkan gambar JPEG (array byte 0..255) ke halaman; mengembalikan nama
 * objeknya, mis. '/Im0', untuk dipakai pdfGambar_.
 */
function pdfGambarSiapkan_(k, bytes, lebar, tinggi, komponen) {
  var n = k.gambar.length;
  k.gambar.push({ bytes: bytes, w: lebar, h: tinggi, komp: komponen || 3 });
  return '/Im' + n;
}

/** Tempel gambar ke kotak (x, y, w, h); y dihitung dari atas kertas. */
function pdfGambar_(k, nama, x, y, w, h) {
  pdfOp_(k, 'q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + x.toFixed(2) + ' ' +
    (k.h - y - h).toFixed(2) + ' cm ' + nama + ' Do Q');
}

function pdfNilaiWarna_(heks) {
  var v = String(heks).replace('#', '');
  var r = parseInt(v.substr(0, 2), 16) / 255;
  var g = parseInt(v.substr(2, 2), 16) / 255;
  var b = parseInt(v.substr(4, 2), 16) / 255;
  return r.toFixed(3) + ' ' + g.toFixed(3) + ' ' + b.toFixed(3);
}

/**
 * Karakter yang tidak punya padanan di WinAnsi: ditulis apa adanya dalam ASCII.
 */
var PDF_TUKAR = {
  8722: '-', 8730: 'akar', 8804: '<=', 8805: '>=', 8776: '~=', 8734: 'tak hingga',
  8853: '(+)', 8593: '^', 8595: 'v', 8596: '<->', 8594: '->', 8800: '!=', 8773: '~'
};

/**
 * Karakter yang ADA di WinAnsi tapi nomornya bukan nomor Unicode-nya:
 * [byte WinAnsi, lebar per 1000 em]. Tanpa tabel ini, tanda — dan “ ” tercetak
 * sebagai '?' dan lebarnya salah sehingga teks bisa keluar kotaknya.
 */
var PDF_ISTIMEWA = {
  8212: [151, 1000], 8211: [150, 556], 8220: [147, 333], 8221: [148, 333],
  8216: [145, 333], 8217: [146, 333], 8230: [133, 889], 8226: [149, 350],
  8482: [153, 980], 8364: [128, 556], 8249: [139, 333], 8250: [155, 333],
  8240: [137, 889], 8224: [134, 556], 8225: [135, 556], 8254: [166, 556],
  8213: [172, 1000], 8218: [154, 333], 8222: [150, 333], 8243: [152, 500], 8242: [144, 500]
};

/** Bungkus teks jadi string PDF (WinAnsi: huruf Indonesia aman, kurung di-escape). */
function pdfLepasTeks_(s) {
  var out = '';
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c === 40 || c === 41 || c === 92) out += '\\' + s.charAt(i);
    else if (c < 32) out += ' ';
    else if (c > 255) out += PDF_ISTIMEWA[c] ? String.fromCharCode(PDF_ISTIMEWA[c][0]) : (PDF_TUKAR[c] || '?');
    else out += s.charAt(i);
  }
  return '(' + out + ')';
}

/** Susun berkas PDF utuh dari kanvas; hasilnya string byte-per-byte (Latin-1). */
/**
 * Susun berkas PDF utuh. Hasilnya array byte (0..255) siap Utilities.newBlob,
 * karena gambar tanda tangan disimpan apa adanya sebagai stream JPEG.
 */
/**
 * Susun berkas PDF utuh. `k` satu kanvas (satu halaman) atau daftar kanvas.
 * Hasilnya array byte (0..255) siap Utilities.newBlob, karena gambar tanda
 * tangan dan foto bukti disimpan apa adanya sebagai stream JPEG.
 *
 * Nomor objek dijaga agar PDF satu halaman tetap persis seperti sebelumnya:
 * 1 katalog, 2 daftar halaman, 3 halaman-1, 4 isinya, 5-6 huruf, 7 dst gambar.
 * Halaman tambahan memakai 7,8 / 9,10 ... lalu gambar mulai setelahnya.
 */
function pdfRakit_(k) {
  var halaman = (k instanceof Array) ? k : [k];
  var lebih = halaman.length - 1;
  var dasarGambar = 7 + 2 * lebih;
  /* nomor objek gambar per halaman: halaman pertama dulu, lalu berikutnya */
  var nomor = dasarGambar;
  halaman.forEach(function (h) {
    h.dasar = nomor;
    nomor += (h.gambar || []).length;
  });
  var kepala = [
    '',
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + halaman.map(function (_, i) {
      return (i === 0 ? 3 : 7 + 2 * (i - 1)) + ' 0 R';
    }).join(' ') + '] /Count ' + halaman.length + ' >>',
    pdfObjekHalaman_(halaman[0], 4),
    '<< /Length ' + halaman[0].ops.join('\n').length + ' >>\nstream\n' + halaman[0].ops.join('\n') + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  /* halaman ke-2 dst: pasangan (objek halaman, objek isi) mulai nomor 7 */
  var ekstra = [];
  halaman.slice(1).forEach(function (h, i) {
    var nn = 7 + 2 * i;
    var isi = h.ops.join('\n');
    ekstra.push([nn, pdfObjekHalaman_(h, nn + 1)]);
    ekstra.push([nn + 1, '<< /Length ' + isi.length + ' >>\nstream\n' + isi + '\nendstream']);
  });

  var gambar = [];
  halaman.forEach(function (h) {
    (h.gambar || []).forEach(function (g, j) { g._obj = h.dasar + j; });
    gambar = gambar.concat(h.gambar || []);
  });

  var jumlah = dasarGambar + gambar.length - 1;
  var out = [];
  function tulis(s) {
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255);
  }
  tulis('%PDF-1.4\n');
  var offset = [];
  for (var n = 1; n <= 6; n++) {
    offset[n] = out.length;
    tulis(n + ' 0 obj\n' + kepala[n] + '\nendobj\n');
  }
  ekstra.forEach(function (p) {
    offset[p[0]] = out.length;
    tulis(p[0] + ' 0 obj\n' + p[1] + '\nendobj\n');
  });
  gambar.forEach(function (g) {
    var nn = g._obj;
    offset[nn] = out.length;
    tulis(nn + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + g.w + ' /Height ' + g.h +
      ' /ColorSpace ' + (g.komp === 1 ? '/DeviceGray' : '/DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + g.bytes.length +
      ' >>\nstream\n');
    for (var b = 0; b < g.bytes.length; b++) out.push(g.bytes[b] & 255);
    tulis('\nendstream\nendobj\n');
  });
  var xref = out.length;
  tulis('xref\n0 ' + (jumlah + 1) + '\n0000000000 65535 f \n');
  for (n = 1; n <= jumlah; n++) {
    var o = String(offset[n]);
    while (o.length < 10) o = '0' + o;
    tulis(o + ' 00000 n \n');
  }
  tulis('trailer\n<< /Size ' + (jumlah + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return out;
}

/** Objek /Page satu halaman; nomor gambar diambil dari h.dasar tiap halaman. */
function pdfObjekHalaman_(h, isi) {
  var punya = h.gambar || [];
  var xobj = punya.length
    ? ' /XObject << ' + punya.map(function (g, j) { return '/Im' + j + ' ' + (h.dasar + j) + ' 0 R'; }).join(' ') + ' >>'
    : '';
  return '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + h.w + ' ' + h.h + '] ' +
    '/Resources << /Font << /F1 5 0 R /F2 6 0 R >>' + xobj + ' >> /Contents ' + isi + ' 0 R >>';
}

/** Kode yang tercetak pada sel harian. */
/**
 * Isi satu kotak tanggal.
 * ATURAN PENTING (penyebab "JUMLAH 96 padahal yang terlihat 94"): angka tidak
 * pernah boleh tertutup huruf kode. Kalau sebuah hari — termasuk Sabtu/Minggu,
 * libur nasional, cuti, atau dinas luar — punya nilai, ANGKA ITU yang dicetak;
 * huruf L/C/D hanya dipakai untuk hari yang memang tidak ada kegiatan.
 * Dengan begitu jumlah yang dibaca mata di tabel SAMA dengan JUMLAH dan total.
 */
function kodeSel_(hari, nilai) {
  var v = Number(nilai) || 0;
  if (v > 0) return v;
  var libur = ['AKHIR_PEKAN', 'NASIONAL', 'CUTI', 'CUTI_BERSAMA'];
  if (libur.indexOf(hari.status) >= 0) return KODE_HARI[hari.status] || 'L';
  return hari.status === STATUS.DINAS_LUAR ? 'D' : '';
}

/** Warna blok untuk satu hari; hari kerja biasa tanpa blok. */
function warnaBlok_(hari) {
  return WARNA_BLOK[hari.status] || null;
}

/** 'Okt-26' seperti pada lembar contoh. */
function bulanPendek_(model) {
  return String(model.monthName).substr(0, 3) + '-' + String(model.year).substr(2);
}

/* ---------------- tanda tangan: baca, cek, dan pasang ---------------- */

function ttdKunci_(jenis) { return jenis === 'ATASAN' ? 'TTD_ATASAN' : 'TTD_PEGAWAI'; }
function ttdNama_(jenis) { return jenis === 'ATASAN' ? 'atasan' : 'pegawai'; }

/** JPEG utuh = diawali FFD8 dan diakhiri FFD9 (menangkap string base64 yang terpotong). */
function jpegValid_(b) {
  return !!b && b.length > 200 && (b[0] & 255) === 0xFF && (b[1] & 255) === 0xD8 &&
    (b[b.length - 2] & 255) === 0xFF && (b[b.length - 1] & 255) === 0xD9;
}

/** Baca lebar, tinggi, dan jumlah komponen warna dari penanda SOF JPEG; null bila gagal. */
function ukuranJpeg_(b) {
  var i = 2;
  while (i + 9 < b.length) {
    if ((b[i] & 255) !== 0xFF) { i++; continue; }
    var m = b[i + 1] & 255;
    if (m === 0xFF) { i++; continue; }
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return {
        h: ((b[i + 5] & 255) << 8) | (b[i + 6] & 255),
        w: ((b[i + 7] & 255) << 8) | (b[i + 8] & 255),
        komp: b[i + 9] & 255
      };
    }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    i += 2 + (((b[i + 2] & 255) << 8) | (b[i + 3] & 255));
  }
  return null;
}

/**
 * Ambil byte tanda tangan: Drive dulu, lalu cadangan di Ttd.gs.
 * Mengembalikan {bytes, w, h, komp, asal} atau null. Setiap kegagalan dicatat
 * ke daftar `catatan` supaya tampil di layar — tidak ada lagi yang hilang diam-diam.
 */
function ambilTtd_(jenis, cfg, catatan) {
  var nama = ttdNama_(jenis), kunci = ttdKunci_(jenis);
  function periksa(bytes, asal) {
    if (!jpegValid_(bytes)) throw new Error('berkas bukan JPEG utuh / terpotong');
    var u = ukuranJpeg_(bytes);
    if (!u || !u.w || !u.h) throw new Error('ukuran gambar tidak terbaca');
    if (u.komp !== 1 && u.komp !== 3) throw new Error('mode warna JPEG tidak didukung (pakai RGB)');
    return { bytes: bytes, w: u.w, h: u.h, komp: u.komp, asal: asal };
  }
  var id = String((cfg && cfg[kunci + '_FILE']) || '').trim();
  if (id) {
    try {
      return periksa(DriveApp.getFileById(id).getBlob().getBytes(), 'Drive');
    } catch (e) {
      catatan.push('Tanda tangan ' + nama + ' di Drive tidak bisa dipakai (' + e.message +
        '). Unggah ulang di Pengaturan > Tanda Tangan.');
    }
  }
  /* "Lepas tanda tangan" memasang penanda OFF=YA: cadangan Ttd.gs tidak dipakai lagi. */
  var off = String((cfg && cfg[kunci + '_OFF']) || '').trim().toUpperCase() === 'YA';
  var b64 = '';
  if (!off) try { b64 = String(jenis === 'ATASAN' ? TTD_ATASAN_BASE64 : TTD_BASE64).replace(/\s+/g, ''); }
  catch (e2) { b64 = ''; }
  if (b64) {
    try {
      return periksa(Utilities.base64Decode(b64), 'Ttd.gs');
    } catch (e3) {
      catatan.push('Cadangan tanda tangan ' + nama + ' di Ttd.gs rusak (' + e3.message +
        ') — kemungkinan terpotong saat ditempel. Unggah gambar lewat Pengaturan.');
    }
  }
  return null;
}

/** Daftarkan tanda tangan ke halaman PDF; null bila tidak ada. */
function gambarTtd_(k, jenis, cfg, catatan) {
  var t = ambilTtd_(jenis, cfg, catatan);
  if (!t) {
    catatan.push('Tanda tangan ' + ttdNama_(jenis) + ' belum dipasang — ruangnya dikosongkan untuk tanda tangan basah.');
    return null;
  }
  return { nama: pdfGambarSiapkan_(k, t.bytes, t.w, t.h, t.komp), px: [t.w, t.h], asal: t.asal };
}

/**
 * Gambar gambar tanda tangan (bila ada) tepat di atas nama + NIP satu blok tanda tangan.
 * Gambar ditekan supaya tidak lebih lebar dari blok dan selalu mendarat tepat di atas
 * garis nama, jadi blok "Mengetahui" dan blok pegawai tetap sejajar walaupun bentuk
 * tanda tangannya berbeda.
 */
function pdfBlokNama_(k, kiri, lebar, yNama, nama, nip, ttd) {
  if (ttd) {
    /* Kotak tanda tangan SERAGAM untuk pegawai & atasan (TTD_KOTAK_W x TTD_KOTAK_H pt):
       gambar dimuat utuh dalam kotak, rasio asli terjaga, rata tengah, dan dasarnya
       menempel di atas nama. Jadi tanda tangan hasil gambar di layar (dipangkas rapat)
       maupun foto/scan berukuran lain tampil sama besar dan tidak menimpa teks "Pegawai Ybs,". */
    var px = ttd.px;
    var s = Math.min(TTD_KOTAK_W / px[0], TTD_KOTAK_H / px[1]);
    var lebarG = px[0] * s, tinggi = px[1] * s;
    pdfGambar_(k, ttd.nama, kiri + (TTD_KOTAK_W - lebarG) / 2, yNama - 4 - tinggi, lebarG, tinggi);
  }
  /* Nama & NIP rata kiri pada garis yang sama dengan "Mengetahui" / "Pegawai Ybs," di atasnya,
     jadi satu blok tersusun lurus ke bawah (tidak menjorok ke tengah). */
  pdfTeks_(k, nama, kiri, yNama, lebar, 11, 8.5, {});
  pdfTeks_(k, nip, kiri, yNama + 11, lebar, 11, 8.5, {});
}

/**
 * Pita informasi: memakai ruang kosong antara tabel dan blok tanda tangan supaya
 * satu lembar benar-benar penuh dan berguna, bukan kosong. Tiga panel: ringkasan
 * bulan berjalan, grafik dua belas bulan, dan indikator rencana tahun berikutnya.
 * Semua angkanya berasal dari rekapTahun()/hitungRekap_ — sama dengan yang
 * tampil di tab Rekap Tahunan.
 */
function pdfPitaInfo_(k, x, y, w, h, model, laporan, cfg) {
  var r = model.rekap, id = laporan.id;
  var lap = r.lap[id] || { total: 0, bulanTerisi: 0, bulanKosong: 0, rataPerBulan: 0,
    rataTigaTerakhir: 0, tren: 'TIDAK', puncak: { jumlah: 0, bulan: '-' },
    hariKerja: 0, hariTerisi: 0, persenTerisi: 0, saranPerBulan: 0, saranSetahun: 0,
    persenRencana: 0 };
  var pad = 7, teksLebar = w - pad * 2;

  /* ---- ruang sempit: satu baris angka penting saja ---- */
  if (h < 104) {
    pdfKotak_(k, x, y, w, Math.min(h, 26), WARNA.pita, WARNA.garis, 0.5);
    var hitung = {};
    model.hari.forEach(function (hh) { hitung[hh.status] = (hitung[hh.status] || 0) + 1; });
    var hkS = (hitung[STATUS.KERJA] || 0) + (hitung[STATUS.DINAS_LUAR] || 0);
    var teksStrip = model.monthName + ' ' + model.year + ': ' + hkS + ' hari kerja, ' +
      (model.hari.length - hkS) + ' libur | kegiatan ' + String(model.monthName).toLowerCase() +
      ' ini ' + laporan.grand;
    if (String(cfg.PITA_SETAHUN || 'YA').trim().toUpperCase() !== 'TIDAK') {
      teksStrip += ' | rata-rata ' + lap.rataPerBulan + '/bulan | usulan ' + r.tahunBerikut + ': ' +
        (lap.saranPerBulan || '-') + '/bulan';
    }
    pdfTeks_(k, teksStrip, x + pad, y + 8, teksLebar, 11, 7.5, { paksa: true, paksaMin: 5 });
    return;
  }

  var w1 = Math.round(w * 0.21), w3 = Math.round(w * 0.25);
  var w2 = w - w1 - w3 - 16;
  var x1 = x, x2 = x + w1 + 8, x3 = x2 + w2 + 8;
  var hanyaBulan = String(cfg.PITA_SETAHUN || 'YA').trim().toUpperCase() === 'TIDAK';
  var penunjuk = String(model.monthName) + ' ' + model.year;

  /* ---------------- panel 1: ringkasan bulan ---------------- */
  var c = {};
  model.hari.forEach(function (hh) { c[hh.status] = (c[hh.status] || 0) + 1; });
  var kerja = (c[STATUS.KERJA] || 0) + (c[STATUS.DINAS_LUAR] || 0);
  var belum = 0;
  model.hari.forEach(function (hh) {
    if (!hh.editable || hh.tanggal > r.kini) return;
    var ada = Object.keys(hh.values).some(function (kk) { return (hh.values[kk] || 0) > 0; });
    if (!ada) belum++;
  });
  var liburBernilai = (laporan.liburBernilai || []).reduce(function (s, x) { return s + x.nilai; }, 0);
  /* laporan saja boleh selebar kertas kalau angka setahun tidak dicetak */
  var lebar1 = hanyaBulan ? w : w1;
  var y1 = pdfPanel_(k, x1, y, lebar1, h, 'RINGKASAN ' + String(model.monthName).toUpperCase() +
    ' ' + model.year + ' — HANYA BULAN INI');
  var baris1 = [
    ['Kegiatan ' + penunjuk, laporan.grand],
    ['Hari kerja', kerja],
    ['Sabtu / Minggu', c[STATUS.AKHIR_PEKAN] || 0],
    ['Libur nasional', c[STATUS.NASIONAL] || 0],
    ['Cuti bersama', c[STATUS.CUTI_BERSAMA] || 0],
    ['Cuti / izin Anda', c[STATUS.CUTI] || 0],
    ['Dinas luar', c[STATUS.DINAS_LUAR] || 0],
    ['Hari kalender', model.hari.length],
    ['Rata-rata per hari kerja', kerja ? Math.round(laporan.grand / kerja * 10) / 10 : 0],
    ['Tanggal belum terisi', belum]
  ];
  if (liburBernilai > 0) baris1.push(['Kegiatan pada hari libur', liburBernilai]);
  if (hanyaBulan) {
    baris1.push(['Perintah', 'Bulan lain tidak ikut tercetak — angka setahun dimatikan di Pengaturan.']);
  }
  baris1.forEach(function (b) { y1 = pdfBaris_(k, x1 + pad, y1, lebar1 - pad * 2, b[0], b[1]); });
  if (hanyaBulan) {
    /* panel 2 & 3 (grafik setahun + rencana tahun depan) sengaja tidak digambar */
    return;
  }

  /* ---------------- panel 2: grafik dua belas bulan ---------------- */
  pdfPanel_(k, x2, y, w2, h, 'GRAFIK 12 BULAN ' + r.year + ' | LAPORAN ' + id + ' (PEMANDANG)');
  pdfGrafikBulan_(k, x2 + pad, y + 20, w2 - pad * 2, h - 20 - 10, r.bulan, id, model.month,
    lap.rataPerBulan);

  /* ---------------- panel 3: indikator rencana tahun depan ---------------- */
  var y3 = pdfPanel_(k, x3, y, w3, h, 'INDIKATOR RENCANA ' + r.tahunBerikut);
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Kegiatan ' + penunjuk, laporan.grand);
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Total 12 bulan ' + r.year, lap.total || 0);
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Rata-rata per bulan', lap.rataPerBulan);
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Tren tiga bulan', LABEL_TREN[lap.tren] || '-');
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Bulan terbanyak', lap.puncak.jumlah + ' (' + lap.puncak.bulan + ')');
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Hari kerja terisi', lap.hariTerisi + '/' + lap.hariKerja);
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Usulan per bulan ' + r.tahunBerikut, lap.saranPerBulan || '-');
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Usulan setahun ' + r.tahunBerikut, lap.saranSetahun || '-');
  var foto = hitungBukti_(model, id);
  var lampiran = String(cfg.LAMPIRAN_BUKTI || 'YA').toUpperCase() === 'YA';
  y3 = pdfBaris_(k, x3 + pad, y3, w3 - pad * 2, 'Foto bukti kegiatan',
    foto ? foto + (lampiran ? ' (lampiran)' : ' (di Drive)') : '0');
  /* batang capaian tahun ini dibanding usulan satu tahun penuh */
  var lebarBar = w3 - pad * 2;
  pdfTeks_(k, 'Capaian ' + r.year + ': ' + (lap.total || 0) + ' dari ' + (lap.saranSetahun || 0) +
    ' (' + lap.persenRencana + '%)', x3 + pad, y3 + 2, lebarBar, 9, 6.5, { paksa: true, paksaMin: 5 });
  pdfKotak_(k, x3 + pad, y3 + 11, lebarBar, 7, WARNA.grafikKosong, WARNA.garis, 0.4);
  if (lap.persenRencana > 0) {
    pdfKotak_(k, x3 + pad, y3 + 11, Math.max(2, lebarBar * lap.persenRencana / 100), 7, WARNA.saran, null);
  }
}

var LABEL_TREN = { NAIK: 'NAIK', SETARA: 'SETARA', TURUN: 'TURUN', TIDAK: 'belum cukup data' };

/**
 * Rencana pita informasi: sisa ruang antara akhir tabel dan dasar kertas.
 * Fungsi ini menghitung ulang geometri yang sama dipakai gambarLaporanPdf_,
 * dan hasil yang sama dikembalikan lewat getMonth() (laporan.pita) supaya
 * pratinjau di layar persis sama dengan hasil cetak.
 *   mode 'panel' -> tiga panel lengkap (tinggi 118 poin)
 *   mode 'strip' -> satu baris angka ringkas
 *   mode 'tiada' -> tabel sudah penuh, tanda tangan rapat ke bawah tabel
 */
function hitungPita_(kertas, model, laporan) {
  var yTabel = 54 + 10 * 10.6 + 7;                                  // judul + identitas
  var yBawah = yTabel + (12 + 11 + 11) + 11.4 * laporan.tasks.length;
  var yKaki = kertas.h - 20 - 124;                                  // puncak blok tanda tangan
  var ruang = yKaki - 10 - (yBawah + 14);
  var pita = !model.rekap || ruang < 44
    ? { mode: 'tiada', tinggi: 0 }
    : ruang >= 118 ? { mode: 'panel', tinggi: 118 } : { mode: 'strip', tinggi: Math.min(ruang, 26) };
  pita.ruang = Math.round(ruang);
  /* bulan saja (tanpa grafik setahun + rencana tahun depan) bila user mematikannya;
     layar membacanya lewat bendera ini supaya pratinjau = PDF */
  pita.hanyaBulan = !model.rekap ? false :
    String((model.config || {}).PITA_SETAHUN || 'YA').trim().toUpperCase() === 'TIDAK';
  pita.yPitaAtas = yBawah + 14;
  pita.ySig = pita.mode === 'tiada' ? yBawah + 18 : yKaki;
  return pita;
}

/** Kotak panel + judul; mengembalikan posisi y baris pertama isinya. */
function pdfPanel_(k, x, y, w, h, judul) {
  pdfKotak_(k, x, y, w, h, WARNA.pita, WARNA.garis, 0.5);
  pdfTeks_(k, judul, x + 6, y + 4, w - 12, 11, 7, { bold: true, paksa: true, paksaMin: 4.5 });
  return y + 18;
}

/** Satu baris "label .... nilai" di dalam panel. */
function pdfBaris_(k, x, y, w, label, nilai) {
  var tinggi = 9.4;
  pdfTeks_(k, String(label), x, y, w * 0.66, tinggi, 6.8, { paksa: true, paksaMin: 5 });
  pdfTeks_(k, String(nilai), x + w * 0.66, y, w * 0.34, tinggi, 7,
    { align: 'r', bold: true, paksa: true, paksaMin: 5 });
  return y + tinggi;
}

/**
 * Batang dua belas bulan. Bulan yang sedang dicetak ditandai biru tua, bulan
 * kosong tetap digambar (stub abu-abu) supaya yang bolong kelihatan, dan garis
 * putus-putus menandai rata-rata — pembanding visual untuk rencana tahun depan.
 */
function pdfGrafikBulan_(k, x, y, w, h, bulan, id, bulanAktif, rata) {
  var dasar = y + h, kiri = x, kanan = x + w;
  var slot = w / bulan.length, lebarBar = Math.min(slot * 0.62, 26);
  var maks = 1;
  bulan.forEach(function (b) { maks = Math.max(maks, b.grand[id] || 0); });
  var skala = h / maks;
  /* nilai terbesar di sudut kiri atas */
  pdfTeks_(k, 'maks ' + maks, kiri, y - 1, 60, 8, 6, { warna: WARNA.rata });
  bulan.forEach(function (b, i) {
    var v = b.grand[id] || 0;
    var cx = kiri + i * slot + (slot - lebarBar) / 2;
    /* satu warna per bulan — bukan satu warna untuk semua batang */
    var warna = v <= 0 ? WARNA.grafikKosong : warnaBulan_(b.id);
    var tinggi = v <= 0 ? 1.6 : Math.max(2.2, v * skala);
    pdfKotak_(k, cx, dasar - tinggi, lebarBar, tinggi, warna, b.id === bulanAktif ? WARNA.garis : null,
      b.id === bulanAktif ? 1 : 0.5);
    if (v > 0 && slot >= 18 && h >= 34) {
      pdfTeks_(k, v, cx - 6, dasar - tinggi - 8.5, lebarBar + 12, 7.5, 5.6,
        { align: 'c', warna: b.id === bulanAktif ? WARNA.grafik : WARNA.teks, bold: b.id === bulanAktif });
    }
    pdfTeks_(k, b.pendek, cx - 6, dasar + 1.5, lebarBar + 12, 8, 5.4,
      { align: 'c', warna: WARNA.teks, paksa: true, paksaMin: 4 });
  });
  pdfGaris_(k, kiri, dasar, kanan, dasar, 0.7, WARNA.rata);
  if (rata > 0 && rata <= maks) {
    var yr = dasar - rata * skala;
    pdfOp_(k, '[2 2] 0 d 0.5 w ' + pdfNilaiWarna_(WARNA.rata) + ' RG ' +
      kiri.toFixed(2) + ' ' + (k.h - yr).toFixed(2) + ' m ' + kanan.toFixed(2) + ' ' +
      (k.h - yr).toFixed(2) + ' l S [] 0 d');
    pdfTeks_(k, 'rata ' + rata, kanan - 62, yr - 8, 62, 7, 5.6, { align: 'r', warna: WARNA.rata });
  }
}

/**
 * Halaman lampiran bukti kegiatan: foto + tanggal + tautan Drive.
 * Dipakai hanya bila Pengaturan LAMPIRAN_BUKTI = YA dan bulan itu ada fotonya,
 * jadi laporan tanpa bukti tetap satu halaman (hemat kertas seperti diminta).
 * Mengembalikan daftar kanvas; tiap kanvas satu halaman PDF.
 */
function halamanLampiranBukti_(kertas, model, laporan, cfg, catatan) {
  var punya = (model.bukti || []).filter(function (b) {
    return b.url && (!b.laporan || b.laporan === laporan.id);
  });
  if (!punya.length) return [];

  var mar = 36, isiLebar = kertas.w - mar * 2;
  var kolom = 4, gap = 8;
  var lebarSel = (isiLebar - gap * (kolom - 1)) / kolom;
  var tinggiFoto = 92, tinggiKaki = 34, tinggiSel = tinggiFoto + tinggiKaki + 10;
  var atas = 58, bawah = kertas.h - 26;
  var baris = Math.max(1, Math.floor((bawah - atas) / tinggiSel));
  var seHalaman = kolom * baris;

  var halaman = [];
  for (var mulai = 0; mulai < punya.length; mulai += seHalaman) {
    var isi = punya.slice(mulai, mulai + seHalaman);
    var k = pdfBaru_(kertas.w, kertas.h);

    pdfTeks_(k, 'LAMPIRAN BUKTI KEGIATAN — ' + String(model.monthName).toUpperCase() + ' ' +
      model.year + ' — ' + laporan.nama, mar, 26, isiLebar, 13, 9.5,
      { align: 'c', bold: true, paksa: true, paksaMin: 7 });
    pdfTeks_(k, cfg.NAMA + ' · NIP ' + cfg.NIP + ' · ' + laporan.id + ' — foto ' +
      (mulai + 1) + '-' + (mulai + isi.length) + ' dari ' + punya.length +
      ' (tautan aslinya ada di Google Drive, folder "' + cfg.FOLDER + '/Bukti Kegiatan")',
      mar, 40, isiLebar, 10, 6.8, { align: 'c', paksa: true, paksaMin: 5 });
    pdfGaris_(k, mar, 52, mar + isiLebar, 52, 0.6, WARNA.garis);

    isi.forEach(function (b, i) {
      var x = mar + (i % kolom) * (lebarSel + gap);
      var yy = atas + Math.floor(i / kolom) * tinggiSel;
      pdfKotak_(k, x, yy, lebarSel, tinggiFoto, WARNA.pita, WARNA.garis, 0.5);
      var foto = ambilFotoPdf_(b, catatan);
      if (foto) {
        var ruangW = lebarSel - 6, ruangH = tinggiFoto - 6;
        var skala = Math.min(ruangW / foto.w, ruangH / foto.h, 1);
        var gw = foto.w * skala, gh = foto.h * skala;
        var nama = pdfGambarSiapkan_(k, foto.bytes, foto.w, foto.h, foto.komp);
        pdfGambar_(k, nama, x + (lebarSel - gw) / 2, yy + 3 + (tinggiFoto - gh) / 2, gw, gh);
      } else {
        pdfTeks_(k, 'foto tersimpan di Drive, tidak bisa ditempel di PDF', x + 6, yy + tinggiFoto / 2 - 6,
          lebarSel - 12, 12, 6.4, { align: 'c', paksa: true, paksaMin: 5 });
      }
      pdfTeks_(k, formatTanggal_(b.tanggal) + (b.laporan ? ' · Laporan ' + b.laporan + (b.no ? ' tugas ' + b.no : '') : ''),
        x, yy + tinggiFoto + 2, lebarSel, 9, 6.8, { bold: true, paksa: true, paksaMin: 5 });
      var urai = pdfBungkus_(b.judul || 'Bukti kegiatan', 6.2, false, lebarSel, 2);
      urai.forEach(function (s, j) {
        pdfTeks_(k, s, x, yy + tinggiFoto + 11 + j * 8, lebarSel, 8, 6.2, { paksa: true, paksaMin: 4.6 });
      });
      pdfTeks_(k, pendekkanTautan_(b.url), x, yy + tinggiFoto + tinggiKaki - 2, lebarSel, 8, 5.6,
        { paksa: true, paksaMin: 4, warna: '#1f4e9d' });
    });

    pdfTeks_(k, 'Halaman ' + (halaman.length + 1) + ' dari ' +
      Math.ceil(punya.length / seHalaman) + ' lampiran · ' + punya.length + ' foto bukti ' +
      String(model.monthName) + ' ' + model.year + ' · dicetak ' +
      Utilities.formatDate(new Date(), TZ, 'dd-MM-yyyy HH:mm'),
      mar, bawah - 10, isiLebar, 9, 6, { align: 'c', paksa: true, paksaMin: 4.5 });
    halaman.push(k);
  }
  return halaman;
}

/** Ambil JPEG untuk ditempel; gagal = tidak apa-apa, cukup dicatat. */
function ambilFotoPdf_(b, catatan) {
  var id = String(b.kecil || b.id || '');
  if (!id) return null;
  try {
    var bytes = DriveApp.getFileById(id).getBlob().getBytes();
    if (!jpegValid_(bytes)) throw new Error('bukan JPEG utuh');
    var u = ukuranJpeg_(bytes);
    if (!u || !u.w || !u.h) throw new Error('ukuran tidak terbaca');
    if (u.komp !== 1 && u.komp !== 3) throw new Error('mode warna tidak didukung');
    return { bytes: bytes, w: u.w, h: u.h, komp: u.komp };
  } catch (e) {
    catatan.push('Foto ' + b.tanggal + ' (' + b.judul + ') tidak bisa ditempel di lampiran: ' + e.message +
      ' — tautannya tetap tercetak.');
    return null;
  }
}

/** 'https://drive.google.com/file/d/ID/view?usp=x' -> 'drive.google.com/file/d/ID/view' */
function pendekkanTautan_(url) {
  return String(url || '').replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
}

/** Potong teks jadi beberapa baris agar muat selebar w (metrik Helvetica asli). */
function pdfBungkus_(teks, ukuran, bold, w, maksBaris) {
  var kata = String(teks || '').replace(/\s+/g, ' ').trim().split(' ');
  var baris = [], i = 0;
  while (i < kata.length) {
    var jalan = kata[i]; i++;
    while (i < kata.length && pdfLebarTeks_(jalan + ' ' + kata[i], ukuran, bold) <= w) {
      jalan += ' ' + kata[i]; i++;
    }
    if (baris.length === maksBaris - 1 && i < kata.length) {
      var tambah = '';
      while (i < kata.length && pdfLebarTeks_(jalan + tambah + ' ' + kata[i] + ' ...', ukuran, bold) <= w) {
        tambah += ' ' + kata[i]; i++;
      }
      jalan += tambah + (i < kata.length || tambah ? ' ...' : '');
      i = kata.length;
    }
    baris.push(jalan);
  }
  return baris;
}

/** Jumlah foto yang ikut dilaporkan pada satu laporan bulan ini. */
function hitungBukti_(model, idLaporan) {
  var n = 0;
  (model.bukti || []).forEach(function (b) {
    if (b.url && (!b.laporan || b.laporan === idLaporan)) n++;
  });
  return n;
}

/**
 * Nilai setiap tugas pada setiap bulan selama satu tahun. Angka per bulan
 * diambil dari Log yang sama dengan rekap bulanan, jadi matriks arsip tidak
 * pernah berbeda dengan laporan bulanan.
 */
function matriksTahun_(ss, year) {
  var y = Number(year);
  var tasks = readTasks_(ss);
  var log = readLogTahun_(ss, y);
  var r = hitungRekap_(ss, y, { tasks: tasks, log: log });
  var out = { tahun: y, rekap: r, config: readConfig_(ss), lap: {} };
  [1, 2].forEach(function (L) {
    var daftar = (tasks[L] || []).map(function (t) {
      return {
        no: t.no, uraian: t.uraian, target: t.target || 0,
        bulan: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], jumlah: 0
      };
    });
    for (var m = 1; m <= 12; m++) {
      var jumlahHari = new Date(y, m, 0).getDate();
      for (var d = 1; d <= jumlahHari; d++) {
        var iso = y + '-' + pad2_(m) + '-' + pad2_(d);
        daftar.forEach(function (b) {
          var v = log[iso + '|' + L + '|' + b.no] || 0;
          if (v) { b.bulan[m - 1] += v; b.jumlah += v; }
        });
      }
    }
    var perBulan = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], total = 0;
    daftar.forEach(function (b) {
      b.bulan.forEach(function (v, i) { perBulan[i] += v; });
      total += b.jumlah;
    });
    out.lap[L] = {
      id: L, nama: LAPORAN_META[L].JUDUL, daftar: daftar,
      perBulan: perBulan, total: total, rekap: r.lap[L]
    };
  });
  return out;
}

/** Satu nilai CSV: diberi tanda kutip bila perlu, baris baru jadi spasi. */
function csvNilai_(teks, pemisah) {
  var s = String(teks === null || teks === undefined ? '' : teks).replace(/[\r\n]+/g, ' ');
  if (s.indexOf(pemisah) < 0 && s.indexOf('"') < 0 && !/^[ ,]|[, ]$/.test(s)) return s;
  return '"' + s.replace(/"/g, '""') + '"';
}

/**
 * Rincian satu tahun sebagai CSV (satu baris per tanggal + tugas yang terisi).
 * Berkasnya diunduh dari browser, jadi tidak ada file baru yang menumpuk di
 * Drive dan server tidak berubah sedikit pun.
 */
function arsipTahunCsv(year, pemisah) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var y = Number(year);
  if (!y || y < 1900 || y > 2600) throw new Error('Silakan pilih tahun.');
  var pisah = String(pemisah) === ';' ? ';' : ',';
  var tasks = readTasks_(ss), log = readLogTahun_(ss, y);
  var hariMap = readHariMap_(ss), libur = readLibur_(ss, y);
  var header = ['TANGGAL', 'HARI', 'STATUS', 'KETERANGAN', 'LAPORAN', 'NO', 'URAIAN TUGAS', 'NILAI'];
  var baris = [header], jumlah = { 1: 0, 2: 0 }, hitungStatus = {};
  for (var m = 1; m <= 12; m++) {
    var jumlahHari = new Date(y, m, 0).getDate();
    for (var d = 1; d <= jumlahHari; d++) {
      var iso = y + '-' + pad2_(m) + '-' + pad2_(d);
      var dow = new Date(y, m - 1, d).getDay();
      var st = resolveStatus_(iso, dow, hariMap, libur);
      hitungStatus[st.status] = (hitungStatus[st.status] || 0) + 1;
      [1, 2].forEach(function (L) {
        (tasks[L] || []).forEach(function (t) {
          var v = log[iso + '|' + L + '|' + t.no] || 0;
          if (!v) return;
          jumlah[L] += v;
          baris.push([iso, HARI_SINGKAT[dow], LABEL_STATUS[st.status] || st.status, st.catatan || '',
            'Laporan ' + L, 'T' + t.no, t.uraian, v]);
        });
      });
    }
  }
  var csv = '\uFEFF' + baris.map(function (r) {
    return r.map(function (v) { return csvNilai_(v, pisah); }).join(pisah);
  }).join('\r\n');
  return {
    ok: true, tahun: y, pemisah: pisah, baris: baris.length - 1, jumlah: jumlah,
    nama: 'SKP Arsip ' + y + '.csv', csv: csv, status: hitungStatus,
    bulanKosong: hitungRekap_(ss, y, { tasks: tasks, log: log, hariMap: hariMap, libur: libur })
      .bulan.filter(function (b) { return b.lewat && !(b.grand[1] + b.grand[2]); })
      .map(function (b) { return b.nama; })
  };
}

/**
 * Halaman pertama arsip: tabel dua belas bulan melebar penuh, grafik kedua
 * laporan berdampingan, indikator rencana tahun depan, dan catatan tahun —
 * semuanya satu halaman Folio landscape supaya arsip tahunan hemat kertas
 * tetapi tetap informatif.
 */
function halamanRekapTahunPdf_(kertas, arsip, cfg, catatan) {
  var r = arsip.rekap, k = pdfBaru_(kertas.w, kertas.h);
  var mar = 36, isi = kertas.w - mar * 2, p = 7;

  pdfTeks_(k, 'ARSIP REKAP KINERJA TAHUNAN ' + arsip.tahun, mar, 24, isi, 15, 12.5,
    { align: 'c', bold: true, paksa: true, paksaMin: 8 });
  pdfTeks_(k, [cfg.NAMA, 'NIP ' + cfg.NIP, cfg.JABATAN, cfg.UNIT_KERJA]
    .filter(function (s) { return s; }).join('  ·  '),
    mar, 40, isi, 10, 7.5, { align: 'c', paksa: true, paksaMin: 5.5 });
  pdfGaris_(k, mar, 52, mar + isi, 52, 0.8, WARNA.garis);

  /* ---------------- tabel dua belas bulan: baris = ukuran ---------------- */
  var wLabel = 138, wJumlah = 60;
  var wBulan = (isi - wLabel - wJumlah) / 12;
  var tinggi = 16, teksW = 8.4, y = 60;
  var baris = [
    ['Hari kerja', function (b) { return b.hariKerja; }],
    ['Hari libur', function (b) { return b.libur; }],
    ['Laporan 1', function (b) { return b.grand[1] || 0; }],
    ['Laporan 2', function (b) { return b.grand[2] || 0; }],
    ['Total kegiatan', function (b) { return (b.grand[1] || 0) + (b.grand[2] || 0); }],
    ['Tanggal terisi', function (b) { return b.terisi; }],
    ['Belum terisi', function (b) { return b.lewat ? b.bolong : ''; }]
  ];
  pdfKotak_(k, mar, y, isi, tinggi, WARNA.header1, WARNA.garis, 0.6);
  pdfTeks_(k, 'BULAN ' + arsip.tahun, mar + 4, y, wLabel - 8, tinggi, teksW,
    { bold: true, paksa: true, paksaMin: 5.5 });
  r.bulan.forEach(function (b, i) {
    pdfTeks_(k, b.pendek, mar + wLabel + i * wBulan, y, wBulan, tinggi, 7.6,
      { align: 'c', bold: true, paksa: true, paksaMin: 5 });
  });
  pdfTeks_(k, 'JUMLAH', mar + wLabel + 12 * wBulan + 3, y, wJumlah - 6, tinggi, teksW,
    { align: 'c', bold: true, paksa: true, paksaMin: 5.5 });
  y += tinggi;
  baris.forEach(function (b, i) {
    pdfKotak_(k, mar, y, isi, tinggi, i % 2 ? '#f7f9fc' : '#ffffff', WARNA.garis, 0.35);
    pdfTeks_(k, b[0], mar + 4, y, wLabel - 8, tinggi, teksW, { paksa: true, paksaMin: 5.5 });
    var jumlah = 0;
    r.bulan.forEach(function (bl, j) {
      var v = b[1](bl);
      if (Number(v)) jumlah += Number(v);
      if (bl.id === r.bulanIni) pdfKotak_(k, mar + wLabel + j * wBulan, y, wBulan, tinggi, '#eaf1fb', null, 0);
      pdfTeks_(k, v === '' ? '-' : v, mar + wLabel + j * wBulan, y, wBulan, tinggi, teksW,
        { align: 'c', bold: bl.id === r.bulanIni });
    });
    pdfKotak_(k, mar + wLabel + 12 * wBulan, y, wJumlah, tinggi, WARNA.header2, null, 0);
    pdfTeks_(k, jumlah, mar + wLabel + 12 * wBulan + 3, y, wJumlah - 6, tinggi, teksW,
      { align: 'c', bold: true });
    y += tinggi;
  });

  /* ---------------- dua grafik berdampingan ---------------- */
  var yGrafik = y + 10, tGrafik = 146, wGrafik = (isi - 8) / 2;
  [1, 2].forEach(function (L, i) {
    var x = mar + i * (wGrafik + 8), l = r.lap[L] || {};
    pdfPanel_(k, x, yGrafik, wGrafik, tGrafik, 'GRAFIK 12 BULAN — LAPORAN ' + L +
      ' · TOTAL ' + (l.total || 0) + ' · RATA-RATA ' + (l.rataPerBulan || 0) + '/BULAN');
    pdfGrafikBulan_(k, x + p, yGrafik + 20, wGrafik - p * 2, tGrafik - 32, r.bulan, L,
      r.bulanIni, l.rataPerBulan);
  });

  /* ---------------- bawah: indikator + catatan ---------------- */
  var yBawah = yGrafik + tGrafik + 8, tBawah = kertas.h - 26 - yBawah;
  var wInd = Math.round(isi * 0.56), wCat = isi - wInd - 8;

  var yI = pdfPanel_(k, mar, yBawah, wInd, tBawah,
    'INDIKATOR ' + arsip.tahun + ' & RENCANA ' + r.tahunBerikut);
  var kolomI = [[wInd * 0.42], [(wInd - wInd * 0.42) / 2], [(wInd - wInd * 0.42) / 2]];
  var xI = mar + p, tinggiI = 12.6;
  ['Indikator', 'Laporan 1', 'Laporan 2'].forEach(function (judul, i) {
    pdfTeks_(k, judul, xI, yI, kolomI[i][0] - p, 11, 7, { bold: true, align: i ? 'c' : 'l' });
    xI += kolomI[i][0];
  });
  yI += 12;
  var indikator = [
    ['Total kegiatan', function (l) { return l.total || 0; }],
    ['Bulan terisi', function (l) { return (l.bulanTerisi || 0) + '/12'; }],
    ['Rata-rata per bulan', function (l) { return l.rataPerBulan; }],
    ['Rata-rata 3 bulan terakhir', function (l) { return l.rataTigaTerakhir; }],
    ['Tren', function (l) { return LABEL_TREN[l.tren] || '-'; }],
    ['Bulan terbanyak', function (l) { return (l.puncak || {}).jumlah + ' (' + (l.puncak || {}).bulan + ')'; }],
    ['Hari kerja terisi', function (l) { return (l.hariTerisi || 0) + '/' + (l.hariKerja || 0) + ' (' + (l.persenTerisi || 0) + '%)'; }],
    ['Bulan lewat tanpa isian', function (l) { return l.bulanKosong; }],
    ['Usulan per bulan ' + r.tahunBerikut, function (l) { return l.saranPerBulan || '-'; }],
    ['Usulan setahun ' + r.tahunBerikut, function (l) { return l.saranSetahun || '-'; }],
    ['Capaian dari usulan', function (l) { return (l.persenRencana || 0) + '%'; }]
  ];
  indikator.forEach(function (b, i) {
    if (i % 2) pdfKotak_(k, mar + 3, yI, wInd - 6, tinggiI, '#f7f9fc', null, 0);
    var x = mar + p;
    pdfTeks_(k, b[0], x, yI, kolomI[0][0] - p, tinggiI, 6.8, { paksa: true, paksaMin: 5 });
    x += kolomI[0][0];
    [1, 2].forEach(function (L) {
      pdfTeks_(k, b[1](r.lap[L] || {}), x, yI, kolomI[1][0] - p, tinggiI, 7,
        { align: 'c', bold: true, paksa: true, paksaMin: 5 });
      x += kolomI[1][0];
    });
    yI += tinggiI;
  });
  var l1 = r.lap[1] || {}, l2 = r.lap[2] || {};
  var usulan = (l1.saranSetahun || 0) + (l2.saranSetahun || 0);
  var cap = usulan ? Math.min(100, Math.round((r.total.semua || 0) / usulan * 100)) : 0;
  if (yI + 30 < kertas.h - 26) {
    var lebarBar = wInd - p * 2, tinggiBar = 11;
    pdfTeks_(k, 'Capaian ' + arsip.tahun + ': ' + (r.total.semua || 0) + ' dari usulan ' + usulan +
      ' kegiatan ' + r.tahunBerikut + ' (' + cap + '%)', mar + p, yI + 2, lebarBar, 10, 6.8,
      { paksa: true, paksaMin: 5 });
    pdfKotak_(k, mar + p, yI + 14, lebarBar, tinggiBar, '#eef2f8', WARNA.garis, 0.4);
    pdfKotak_(k, mar + p, yI + 14, Math.max(2, lebarBar * cap / 100), tinggiBar, WARNA.saran, null, 0);
  }

  var kosong = r.bulan.filter(function (b) { return b.lewat && !(b.grand[1] + b.grand[2]); })
    .map(function (b) { return b.pendek; });
  var yC = pdfPanel_(k, mar + wInd + 8, yBawah, wCat, tBawah, 'CATATAN TAHUN ' + arsip.tahun);
  var catatanTahun = [
    'Dihitung per ' + r.kini + ' — ' + r.bulanTerisi + ' dari 12 bulan terisi, ' +
      r.hariKerja + ' hari kerja dan ' + r.libur + ' hari libur setahun.',
    kosong.length ? 'Bulan lewat tanpa isian: ' + kosong.join(', ') + '.' :
      'Semua bulan yang sudah lewat punya isian.',
    'Daftar libur: ' + ((r.statusLibur || {}).jumlah || 0) + ' tanggal (' +
      ((r.statusLibur || {}).resmi || 0) + ' resmi SKB, ' + ((r.statusLibur || {}).prakiraan || 0) +
      ' prakiraan hisab) — ' + r.bulan.reduce(function (s, b) { return s + b.prakiraan; }, 0) +
      ' tanggal pada bulan berjalan masih prakiraan.',
    'Rincian status setahun: akhir pekan ' + (r.hari.AKHIR_PEKAN || 0) + ', libur nasional ' +
      (r.hari.NASIONAL || 0) + ', cuti bersama ' + (r.hari.CUTI_BERSAMA || 0) + ', cuti ' +
      (r.hari.CUTI || 0) + ', dinas luar ' + (r.hari.DINAS_LUAR || 0) + '.'
  ];
  catatanTahun.forEach(function (t) {
    var barisTeks = pdfBungkus_(t, 6.8, false, wCat - p * 2, 6);
    barisTeks.forEach(function (s, j) {
      pdfTeks_(k, (j ? '' : '· ') + s, mar + wInd + 8 + p + (j ? 7 : 0), yC, wCat - p * 2 - (j ? 7 : 0),
        9, 6.8, {});
      yC += 9.4;
    });
    yC += 3.4;
  });

  /* tabel per kuartal — sisa ruang catatan dipakai untuk dasar rencana triwulan */
  var ruangCat = kertas.h - 26 - 8 - yC;
  if (ruangCat > 62) {
    var xC = mar + wInd + 8 + p, wKC = 78, wLebar = wCat - p * 2 - wKC;
    var kolomK = [wLebar * 0.28, wLebar * 0.22, wLebar * 0.24, wLebar * 0.26];
    var totalSetahun = r.bulan.reduce(function (s, b) { return s + (b.grand[1] + b.grand[2]); }, 0);
    pdfTeks_(k, 'Per kuartal ' + arsip.tahun + ' — dasar rencana triwulan ' + r.tahunBerikut,
      xC, yC + 2, wLebar + wKC, 10, 7, { bold: true, paksa: true, paksaMin: 5 });
    yC += 13;
    var kepala = ['Kuartal', 'Kegiatan', 'Rata/bulan', 'Hari kerja terisi', '% setahun'];
    var xK = xC;
    kepala.forEach(function (judul, i) {
      var w = i ? kolomK[i - 1] : wKC;
      pdfTeks_(k, judul, xK, yC, w - 3, 10, 6.4, { bold: true, align: i ? 'c' : 'l',
        paksa: true, paksaMin: 4.6 });
      xK += w;
    });
    yC += 11;
    [0, 1, 2, 3].forEach(function (q, i) {
      var bagian = r.bulan.slice(q * 3, q * 3 + 3);
      var keg = bagian.reduce(function (s, b) { return s + b.grand[1] + b.grand[2]; }, 0);
      var kerja = bagian.reduce(function (s, b) { return s + b.hariKerja; }, 0);
      var terisi = bagian.reduce(function (s, b) { return s + b.terisi; }, 0);
      var isiBulan = bagian.filter(function (b) { return b.grand[1] + b.grand[2]; }).length;
      if (i % 2) pdfKotak_(k, xC, yC - 1, wCat - p * 2, 11.5, '#f7f9fc', null, 0);
      var nilai = ['Kuartal ' + ['I', 'II', 'III', 'IV'][q] + ' · ' +
        bagian[0].pendek + '-' + bagian[2].pendek,
        keg, isiBulan ? Math.round(keg / isiBulan * 10) / 10 : '-',
        terisi + '/' + kerja,
        totalSetahun ? Math.round(keg / totalSetahun * 100) + '%' : '-'];
      var xv = xC;
      nilai.forEach(function (v, j) {
        var w = j ? kolomK[j - 1] : wKC;
        pdfTeks_(k, v, xv, yC, w - 3, 11, 6.8, { align: j ? 'c' : 'l', bold: j === 1,
          paksa: true, paksaMin: 4.6 });
        xv += w;
      });
      yC += 12.5;
    });
  }

  pdfTeks_(k, 'Halaman ringkasan arsip ' + arsip.tahun + ' — bukan pengganti laporan bulanan ' +
    'yang bertanda tangan. Dicetak ' + r.kini + '.', mar, kertas.h - 20, isi, 10, 6.2,
    { align: 'c', warna: WARNA.rata, paksa: true, paksaMin: 5 });
  return k;
}

/**
 * Halaman matriks satu laporan: baris = tugas, kolom = Januari..Desember.
 * Lebih dari <maks baris> tugas otomatis menyambung ke halaman berikutnya.
 */
function halamanMatriksPdf_(kertas, arsip, cfg, id, catatan) {
  var lap = arsip.lap[id], r = arsip.rekap;
  var mar = 36, isi = kertas.w - mar * 2;
  var wNo = 22, wUraian = Math.round(isi * 0.34), wJumlah = 46;
  var wBulan = (isi - wNo - wUraian - wJumlah) / 12;
  var tinggiHeader = 24, tinggiBaris = 20, teksW = 8;
  var atas = 58, bawah = kertas.h - 30;
  var perHalaman = Math.max(4, Math.floor((bawah - atas - tinggiHeader - tinggiBaris) / tinggiBaris));
  var halaman = [];
  for (var mulai = 0; mulai < Math.max(1, lap.daftar.length); mulai += perHalaman) {
    var bagian = lap.daftar.slice(mulai, mulai + perHalaman);
    var k = pdfBaru_(kertas.w, kertas.h);
    pdfTeks_(k, 'MATRIKS REALISASI TUGAS PER BULAN ' + arsip.tahun + ' — ' + lap.nama,
      mar, 28, isi, 14, 11, { align: 'c', bold: true, paksa: true, paksaMin: 7 });
    pdfTeks_(k, [cfg.NAMA, 'NIP ' + cfg.NIP, 'Laporan ' + id,
      mulai > 0 ? 'sambungan halaman ' + (halaman.length + 1) : 'ringkasan tugas T' +
        (bagian[0] ? bagian[0].no : '-') + '-' + (bagian[bagian.length - 1] ? bagian[bagian.length - 1].no : '-')].
      filter(function (s) { return s; }).join('  ·  '),
      mar, 44, isi, 10, 7, { align: 'c', paksa: true, paksaMin: 5 });

    /* header dua baris: No | Uraian | 12 bulan | Jumlah */
    pdfKotak_(k, mar, atas, isi, tinggiHeader, id === 1 ? WARNA.header1 : WARNA.header2, WARNA.garis, 0.6);
    pdfTeks_(k, 'No', mar + 2, atas + 6, wNo - 4, 12, teksW, { align: 'c', bold: true });
    pdfTeks_(k, 'Uraian tugas', mar + wNo + 3, atas + 6, wUraian - 6, 12, teksW, { bold: true });
    var xB = mar + wNo + wUraian;
    r.bulan.forEach(function (b, i) {
      pdfTeks_(k, b.pendek, xB + i * wBulan, atas + 6, wBulan, 12, 6.6, { align: 'c', bold: true, paksa: true, paksaMin: 4.6 });
    });
    pdfTeks_(k, 'Jumlah', xB + 12 * wBulan + 2, atas + 6, wJumlah - 4, 12, teksW,
      { align: 'c', bold: true, paksa: true, paksaMin: 5 });

    var y = atas + tinggiHeader;
    if (!bagian.length) {
      pdfKotak_(k, mar, y, isi, tinggiBaris, '#ffffff', WARNA.garis, 0.35);
      pdfTeks_(k, 'Belum ada tugas aktif untuk laporan ini.', mar + 4, y, isi - 8, tinggiBaris, 7.5, {});
      y += tinggiBaris;
    }
    var totalHalaman = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], jmlHalaman = 0;
    bagian.forEach(function (t, i) {
      pdfKotak_(k, mar, y, isi, tinggiBaris, i % 2 ? '#f7f9fc' : '#ffffff', WARNA.garis, 0.35);
      pdfTeks_(k, 'T' + t.no, mar + 2, y + 4, wNo - 4, 12, teksW, { align: 'c' });
      var baris = pdfBungkus_(t.uraian, 7.2, false, wUraian - 8, 2);
      baris.forEach(function (s, j) {
        pdfTeks_(k, s, mar + wNo + 3, y + 3 + j * 8.4, wUraian - 6, 8.4, 7.2, {});
      });
      var xk = mar + wNo + wUraian;
      t.bulan.forEach(function (v, j) {
        if (v) { totalHalaman[j] += v; }
        pdfTeks_(k, v || '', xk + j * wBulan, y + 4, wBulan, 12, teksW, { align: 'c', bold: !!v });
      });
      jmlHalaman += t.jumlah;
      pdfTeks_(k, t.jumlah, xk + 12 * wBulan + 2, y + 4, wJumlah - 4, 12, teksW,
        { align: 'c', bold: true });
      y += tinggiBaris;
    });
    pdfKotak_(k, mar, y, isi, tinggiBaris, WARNA.pita, WARNA.garis, 0.6);
    pdfTeks_(k, 'JUMLAH HALAMAN INI', mar + 2, y + 4, wNo + wUraian - 6, 12, teksW, { bold: true });
    var xx = mar + wNo + wUraian;
    totalHalaman.forEach(function (v, j) {
      pdfTeks_(k, v || '', xx + j * wBulan, y + 4, wBulan, 12, teksW, { align: 'c', bold: true });
    });
    pdfTeks_(k, jmlHalaman, xx + 12 * wBulan + 2, y + 4, wJumlah - 4, 12, teksW,
      { align: 'c', bold: true });
    y += tinggiBaris;

    if (mulai === 0 || mulai + perHalaman >= lap.daftar.length) {
      pdfTeks_(k, 'Total ' + lap.nama + ' setahun: ' + lap.total + ' kegiatan · rata-rata ' +
        ((lap.rekap || {}).rataPerBulan || 0) + '/bulan · usulan ' + r.tahunBerikut + ': ' +
        ((lap.rekap || {}).saranPerBulan || '-') + '/bulan.', mar, y + 6, isi, 10, 7,
        { paksa: true, paksaMin: 5.5 });
    }
    /* halaman terakhir laporan ini: capaian tiap tugas dibanding target setahun
       + grafik bulanan, supaya ruang kertas tidak terbuang dan rencana tahun
       depan punya dasar per tugas */
    if (mulai + perHalaman >= lap.daftar.length) {
      var ruang = kertas.h - 30 - (y + 30);
      if (ruang > 120) {
        var xTarget = mar + wNo + wUraian + 6, wTarget = 78, wReal = 78, wPct = 56;
        var xReal = xTarget + wTarget, xPct = xReal + wReal, xBar = xPct + wPct;
        var wBar = Math.max(0, mar + isi - xBar - 4), tCap = 15.5;
        var tinggiPanel = Math.min(ruang - 6, 34 + lap.daftar.length * tCap);
        var yCap = pdfPanel_(k, mar, y + 24, isi, tinggiPanel,
          'CAPAIAN TUGAS vs TARGET SETAHUN ' + arsip.tahun + ' — LAPORAN ' + id);
        [['Target/tahun', xTarget, wTarget], ['Realisasi', xReal, wReal], ['Capaian', xPct, wPct]]
          .forEach(function (c) {
            pdfTeks_(k, c[0], c[1], yCap - 3, c[2], 10, 6.4,
              { align: 'c', bold: true, paksa: true, paksaMin: 4.6 });
          });
        var yv = yCap + 9;
        lap.daftar.forEach(function (t, i) {
          var target = (t.target || 0) * 12;
          var pct = target ? Math.round(t.jumlah / target * 100) : 0;
          if (i % 2) pdfKotak_(k, mar + 3, yv, isi - 6, tCap, '#f7f9fc', null, 0);
          pdfTeks_(k, 'T' + t.no, mar + 2, yv, wNo - 2, tCap, 7.4, { align: 'c' });
          pdfTeks_(k, t.uraian, mar + wNo + 3, yv, wUraian - 8, tCap, 7,
            { paksa: true, paksaMin: 5 });
          pdfTeks_(k, target || '-', xTarget, yv, wTarget, tCap, 7.4, { align: 'c' });
          pdfTeks_(k, t.jumlah, xReal, yv, wReal, tCap, 7.4, { align: 'c', bold: true });
          pdfTeks_(k, target ? pct + '%' : '-', xPct, yv, wPct, tCap, 7.4,
            { align: 'c', bold: true });
          if (wBar > 40) {
            pdfKotak_(k, xBar, yv + 3.5, wBar, tCap - 7, '#eef2f8', WARNA.garis, 0.35);
            if (target) pdfKotak_(k, xBar, yv + 3.5, Math.max(2, Math.min(1, pct / 100) * wBar),
              tCap - 7, pct >= 100 ? WARNA.saran : (pct >= 70 ? '#a6c0e8' : '#e8a6a6'), null, 0);
          }
          yv += tCap;
        });
        var sisa = kertas.h - 30 - (yv + 10);
        if (sisa > 62) {
          /* grafik + lajur rencana bulanan memakai seluruh ruang supaya
             halaman tidak kosong dan tahun depan punya angka per bulan */
          var tRencana = sisa > 168 ? 74 : 0;
          var tG = Math.min(sisa - (tRencana ? tRencana + 8 : 0), 168);
          pdfPanel_(k, mar, yv + 8, isi, tG, 'GRAFIK BULANAN LAPORAN ' + id +
            ' — pembanding untuk menyusun rencana ' + r.tahunBerikut);
          pdfGrafikBulan_(k, mar + 7, yv + 8 + 22, isi - 14, tG - 34, r.bulan, id,
            r.bulanIni, (lap.rekap || {}).rataPerBulan);
          if (tRencana) {
            var yR = pdfPanel_(k, mar, yv + 8 + tG + 8, isi, tRencana,
              'RENCANA BULANAN ' + r.tahunBerikut + ' — LAPORAN ' + id + ' · usulan ' +
              ((lap.rekap || {}).saranPerBulan || '-') + '/bulan');
            var wSel = (isi - 92) / 12;
            pdfTeks_(k, 'Bulan', mar + 7, yR + 1, 84, 11, 7, { bold: true });
            pdfTeks_(k, 'Realisasi ' + arsip.tahun, mar + 7, yR + 14, 84, 11, 7, { bold: true, paksa: true, paksaMin: 5 });
            pdfTeks_(k, 'Rencana ' + r.tahunBerikut, mar + 7, yR + 27, 84, 11, 7, { bold: true, paksa: true, paksaMin: 5 });
            var saran = (lap.rekap || {}).saranPerBulan || 0;
            r.bulan.forEach(function (b, i) {
              var x = mar + 92 + i * wSel;
              pdfTeks_(k, b.pendek, x, yR + 1, wSel, 11, 6.6, { align: 'c', bold: true, paksa: true, paksaMin: 4.6 });
              pdfTeks_(k, b.grand[id] || '-', x, yR + 14, wSel, 11, 7, { align: 'c' });
              pdfTeks_(k, saran || '-', x, yR + 27, wSel, 11, 7, { align: 'c', bold: true, warna: WARNA.grafik });
            });
            pdfGaris_(k, mar + 7, yR + 12, mar + isi - 7, yR + 12, 0.35, WARNA.garis);
            pdfGaris_(k, mar + 7, yR + 25, mar + isi - 7, yR + 25, 0.35, WARNA.garis);
            pdfTeks_(k, 'Angka rencana menjadi target isian ' + r.tahunBerikut + ' — bandingkan dengan ' +
              'realisasi tiap bulan; bulan kosong di atas berarti belum terisi.',
              mar + 7, yR + 41, isi - 14, 12, 6.4, { warna: WARNA.rata, paksa: true, paksaMin: 5 });
          }
        }
      }
    }
    pdfTeks_(k, 'Halaman ' + (halaman.length + 1) + ' arsip ' + arsip.tahun + ' — angka per bulan sama ' +
      'dengan laporan bulanan ' + arsip.tahun + '.', mar, kertas.h - 20, isi, 10, 6.2,
      { align: 'c', warna: WARNA.rata, paksa: true, paksaMin: 5 });
    halaman.push(k);
  }
  return halaman;
}

/**
 * Arsip satu tahun menjadi SATU berkas PDF (halaman ringkasan + matriks tugas),
 * disimpan di folder laporan yang sama. Berkas lama dengan nama sama dimasukkan
 * Trash supaya link tidak bercabang.
 */
function cetakArsipTahun(year) {
  ensureSetup();
  var ss = getSpreadsheet_();
  var y = Number(year);
  if (!y || y < 1900 || y > 2600) throw new Error('Silakan pilih tahun.');
  var cfg = readConfig_(ss);
  var kertas = KERTAS[String(cfg.UKURAN_KERTAS || 'FOLIO').toUpperCase()] || KERTAS.FOLIO;
  var arsip = matriksTahun_(ss, y);
  var catatan = [];
  var halaman = [halamanRekapTahunPdf_(kertas, arsip, cfg, catatan)];
  [1, 2].forEach(function (L) {
    if (!(arsip.lap[L].daftar || []).length) {
      catatan.push('Laporan ' + L + ' tidak punya tugas aktif, jadi tidak ikut dibuatkan matriks.');
      return;
    }
    halaman = halaman.concat(halamanMatriksPdf_(kertas, arsip, cfg, L, catatan));
  });
  var pdf = pdfRakit_(halaman);
  var folder = ensureFolder_(String(cfg.FOLDER || 'SKP Laporan'));
  var nama = 'SKP Arsip ' + y;
  var publik = String(cfg.LINK_PUBLIK).toUpperCase() === 'YA';
  /* berkas arsip tahun yang sama dipakai lagi supaya link yang sudah dibagikan
     tidak mati setiap kali arsip diperbarui */
  var dit = simpanPdfDrive_(folder, nama + '.pdf', pdf, publik, catatan);
  var hasil = dit.file;
  var unik = [];
  catatan.forEach(function (c) { if (unik.indexOf(c) < 0) unik.push(c); });
  return {
    ok: true, tahun: y, nama: namaAman_(hasil), url: hasil.getUrl(), id: hasil.getId(),
    halaman: halaman.length, ukuran: hasil.getSize(), folderUrl: folder.getUrl(),
    tautanTetap: dit.tetap,
    share: (function () { try { return aksesPublik_(hasil) ? 'PUBLIK' : 'PRIVAT'; } catch (e) { return publik ? 'PUBLIK' : 'PRIVAT'; } })(),
    total: arsip.rekap.total, catatan: unik
  };
}

/**
 * Gambar satu laporan menjadi satu halaman PDF landscape, meniru lembar Excel:
 * judul, identitas tanpa garis, tabel No + Uraian + 31 tanggal + JUMLAH dengan
 * header TANGGAL gabungan, blok warna hari libur, legenda, dan tanda tangan.
 */
function gambarLaporanPdf_(model, laporan, cfg, catatan) {
  catatan = catatan || [];
  var kertas = KERTAS[String(cfg.UKURAN_KERTAS || 'FOLIO').toUpperCase()] || KERTAS.FOLIO;
  var k = pdfBaru_(kertas.w, kertas.h);
  var mar = 36;
  var isiLebar = kertas.w - mar * 2;
  var hari = model.hari;
  var warnaHeader = laporan.id === 1 ? WARNA.header1 : WARNA.header2;

  /* ---------------- judul ---------------- */
  pdfTeks_(k, laporan.nama + ' Jabatan ' + cfg.JABATAN, mar, 30, isiLebar, 14, 10, { align: 'c', paksa: true, paksaMin: 7 });

  /* ---------------- identitas pegawai ---------------- */
  var identitas = [
    ['NAMA', cfg.NAMA],
    ['N I P', cfg.NIP],
    ['UNIT KERJA', cfg.UNIT_KERJA],
    ['PANGKAT/GOL. RUANG', cfg.PANGKAT],
    ['JABATAN', cfg.JABATAN],
    ['UNIT ORGANISASI', cfg.UNIT_ORGANISASI],
    ['RENCANA HASIL KERJA', laporan.rhk],
    ['BULAN REALISASI KINERJA', bulanPendek_(model)],
    ['RENCANA AKSI', laporan.aksi],
    ['REALISASI KINERJA', laporan.grand + ' kegiatan pada ' + laporan.hariKerja +
      ' hari kerja ' + model.monthName + ' ' + model.year]
  ];
  var xLabel = mar, xTitik = mar + 128, xNilai = mar + 136;
  var y = 54, tinggiBaris = 10.6;
  identitas.forEach(function (b) {
    pdfTeks_(k, b[0], xLabel, y, xTitik - xLabel, tinggiBaris, 7.5, {});
    pdfTeks_(k, ':', xTitik, y, 6, tinggiBaris, 7.5, {});
    pdfTeks_(k, b[1], xNilai, y, isiLebar - (xNilai - mar), tinggiBaris, 7.5, { paksa: true, paksaMin: 5.5 });
    y += tinggiBaris;
  });

  /* ---------------- geometri tabel ---------------- */
  var yTabel = y + 7;
  var wNo = 20, wJumlah = 44;
  var wUraian = Math.round(isiLebar * 0.32);
  var wHari = (isiLebar - wNo - wUraian - wJumlah) / hari.length;
  var hTanggal = 12, hNomor = 11, hHari = 11, hTugas = 11.4;
  var xNo = mar, xUraian = xNo + wNo, xHari = xUraian + wUraian;
  var xJumlah = xHari + wHari * hari.length, xKanan = xJumlah + wJumlah;
  var hHeader = hTanggal + hNomor + hHari;
  var yBawah = yTabel + hHeader + hTugas * laporan.tasks.length;

  /* isian warna: blok hari + header uraian (digambar dulu, garis di atasnya) */
  pdfKotak_(k, xUraian, yTabel, wUraian, hHeader, warnaHeader, null);
  hari.forEach(function (h, i) {
    var w = warnaBlok_(h);
    if (!w) return;
    var x = xHari + i * wHari;
    pdfKotak_(k, x, yTabel + hTanggal, wHari, hNomor + hHari, w.bg, null);
    laporan.tasks.forEach(function (t, r) {
      pdfKotak_(k, x, yTabel + hHeader + r * hTugas, wHari, hTugas, w.bg, null);
    });
  });

  /* ---------------- teks header ---------------- */
  pdfTeks_(k, 'T A N G G A L', xHari, yTabel, wHari * hari.length, hTanggal, 8, { align: 'c', bold: true });
  pdfTeks_(k, 'No', xNo, yTabel, wNo, hHeader, 7.5, { align: 'c', bold: true });
  pdfTeks_(k, 'Uraian Tugas / Langkah Kerja', xUraian, yTabel, wUraian, hHeader, 8, { align: 'c', bold: true });
  pdfTeks_(k, 'JUMLAH', xJumlah, yTabel, wJumlah, hHeader, 7.5, { align: 'c', bold: true });

  hari.forEach(function (h, i) {
    var w = warnaBlok_(h);
    var x = xHari + i * wHari;
    var opts = { align: 'c', paksa: true, paksaMin: 4.5, warna: w ? w.teks : WARNA.teks };
    pdfTeks_(k, h.nomor, x, yTabel + hTanggal, wHari, hNomor, 7, opts);
    pdfTeks_(k, HARI_SINGKAT[h.dow], x, yTabel + hTanggal + hNomor, wHari, hHari, 6.2, opts);
  });

  /* ---------------- baris tugas ---------------- */
  laporan.tasks.forEach(function (t, r) {
    var yBaris = yTabel + hHeader + r * hTugas;
    pdfTeks_(k, t.no, xNo, yBaris, wNo, hTugas, 7, { align: 'c' });
    pdfTeks_(k, t.uraian, xUraian + 2, yBaris, wUraian - 4, hTugas, 7, { paksa: true, paksaMin: 5 });
    hari.forEach(function (h, i) {
      var w = warnaBlok_(h);
      pdfTeks_(k, kodeSel_(h, h.values[laporan.id + '|' + t.no]), xHari + i * wHari, yBaris, wHari, hTugas, 6.8,
        { align: 'c', warna: w ? w.teks : WARNA.teks, bold: !!w });
    });
    pdfTeks_(k, laporan.total[t.no] || 0, xJumlah, yBaris, wJumlah, hTugas, 7.5, { align: 'c' });
  });

  /* ---------------- garis tabel ---------------- */
  pdfGaris_(k, xNo, yTabel, xKanan, yTabel, 0.8);
  pdfGaris_(k, xNo, yBawah, xKanan, yBawah, 0.8);
  pdfGaris_(k, xNo, yTabel, xNo, yBawah, 0.8);
  pdfGaris_(k, xKanan, yTabel, xKanan, yBawah, 0.8);
  [xUraian, xHari, xJumlah].forEach(function (x) { pdfGaris_(k, x, yTabel, x, yBawah, 0.5); });
  hari.forEach(function (h, i) { pdfGaris_(k, xHari + i * wHari, yTabel + hTanggal, xHari + i * wHari, yBawah, 0.4); });
  [yTabel + hTanggal, yTabel + hTanggal + hNomor, yTabel + hHeader].forEach(function (yy) {
    pdfGaris_(k, xNo, yy, xKanan, yy, 0.5);
  });
  for (var r = 1; r < laporan.tasks.length; r++) {
    pdfGaris_(k, xNo, yTabel + hHeader + r * hTugas, xKanan, yTabel + hHeader + r * hTugas, 0.4);
  }

  /* total keseluruhan di bawah kolom JUMLAH */
  pdfTeks_(k, laporan.grand, xJumlah, yBawah + 1, wJumlah, 11, 8, { align: 'c', bold: true });

  /* ---------------- pita informasi + kaki halaman ----------------
     Sisa ruang antara tabel dan dasar kertas dipakai untuk hal-hal yang berguna
     (ringkasan bulan, grafik setahun, indikator rencana tahun depan). Kalau
     tabelnya sudah panjang, pita ditiadakan dan tanda tangan kembali rapat ke
     bawah tabel seperti sebelumnya. */
  var kaki = hitungPita_(kertas, model, laporan);
  var ySig = kaki.ySig;
  if (kaki.mode !== 'tiada') {
    /* 118 poin = tinggi tiga panel lengkap; ruang yang tersisa di bawahnya
       dibiarkan kosong untuk cap/stempel dan tanda tangan basah */
    pdfPitaInfo_(k, mar, kaki.yPitaAtas, isiLebar, kaki.tinggi, model, laporan, cfg);
  }

  /* ---------------- legenda warna ---------------- */
  var legenda = [
    ['Jadwal Libur/Cuti', WARNA_BLOK.AKHIR_PEKAN.bg],
    ['Hari Libur Nasional', WARNA_BLOK.NASIONAL.bg],
    ['Cuti Bersama', WARNA_BLOK.CUTI_BERSAMA.bg],
    ['Dinas Luar', WARNA_BLOK.DINAS_LUAR.bg]
  ];
  var xLeg = mar + 2, yLeg = ySig + 2;
  legenda.forEach(function (l) {
    pdfKotak_(k, xLeg, yLeg, 16, 8.4, l[1], WARNA.garis, 0.4);
    pdfTeks_(k, l[0], xLeg + 24, yLeg - 1.4, 160, 11, 8, {});
    yLeg += 11.4;
  });
  /* Kalau ada hari libur yang ternyata berisi angka, angka itu kini ikut dicetak
     (dulu tertutup huruf L sehingga JUMLAH terlihat lebih besar dari tabel).
     Beri keterangan supaya tidak dianggap angka nyasar dari bulan lain. */
  var catatLibur = (laporan.liburBernilai || []).reduce(function (s, x) { return s + x.nilai; }, 0);
  if (catatLibur > 0) {
    pdfTeks_(k, 'Angka di dalam blok warna (' + catatLibur + ' kegiatan) tetap dihitung di JUMLAH.',
      xLeg, yLeg - 1.4, isiLebar - 60, 11, 7.2, { paksa: true, paksaMin: 5 });
  }

  /* ---------------- tanda tangan: Mengetahui atasan + pegawai ----------------
     ySig sudah ditetapkan di blok kaki halaman di atas: mendarat di dasar kertas
     bila pita informasi ikut tercetak, rapat ke bawah tabel bila tidak. */
  var yNama = ySig + 98;                 // nama sejajar untuk kedua blok
  var cetakDiminta = String(cfg.CETAK_ATASAN || 'YA').trim().toUpperCase() !== 'TIDAK';
  var adaIsiAtasan = !!(String(cfg.ATASAN_NAMA || '').trim() || String(cfg.ATASAN_JABATAN || '').trim());
  var adaAtasan = cetakDiminta && adaIsiAtasan;
  if (!cetakDiminta) catatan.push('Blok "Mengetahui" TIDAK dicetak karena Pengaturan "Cetak blok Mengetahui" = TIDAK.');
  else if (!adaIsiAtasan) catatan.push('Blok "Mengetahui" TIDAK dicetak karena nama dan jabatan atasan kosong di Pengaturan.');
  var pAtasan = mar + isiLebar * 0.575;
  var pPegawai = mar + isiLebar * (adaAtasan ? 0.835 : 0.90);
  // gambar didaftarkan berurutan dari kiri ke kanan: atasan lebih dulu, lalu pegawai
  var ttdAtasan = adaAtasan ? gambarTtd_(k, 'ATASAN', cfg, catatan) : null;
  var ttd = gambarTtd_(k, 'PEGAWAI', cfg, catatan);
  if (adaAtasan) {
    pdfTeks_(k, 'Mengetahui', pAtasan - 45, ySig, 200, 11, 8.5, {});
    pdfTeks_(k, String(cfg.ATASAN_JABATAN || 'Atasan Langsung'), pAtasan - 45, ySig + 11, 200, 11, 8.5, {});
    pdfBlokNama_(k, pAtasan - 45, 200, yNama, String(cfg.ATASAN_NAMA || ''),
      'NIP.  ' + String(cfg.ATASAN_NIP || ''), ttdAtasan);
  }
  // kota + tanggal di baris pertama, "Pegawai Ybs," di baris kedua
  pdfTeks_(k, String(cfg.KOTA) + ',', pPegawai - 125, ySig, 120, 11, 8.5, {});
  pdfTeks_(k, formatTanggal_(model.hari[model.hari.length - 1].tanggal), pPegawai - 15, ySig, 140, 11, 8.5, {});
  pdfTeks_(k, 'Pegawai Ybs,', pPegawai - 125, ySig + 11, 140, 11, 8.5, {});
  pdfBlokNama_(k, pPegawai - 125, 250, yNama, '(' + cfg.NAMA + ')', 'NIP.  ' + cfg.NIP, ttd);

  /* lampiran bukti = halaman tambahan, hanya kalau Pengaturan mengizinkan */
  var lampiran = String(cfg.LAMPIRAN_BUKTI || 'YA').toUpperCase() === 'TIDAK'
    ? [] : halamanLampiranBukti_(kertas, model, laporan, cfg, catatan);
  return lampiran.length ? pdfRakit_([k].concat(lampiran)) : pdfRakit_(k);
}

function formatTanggal_(iso) {
  var p = String(iso).split('-');
  return p[2] + ' ' + BULAN_NAMA[Number(p[1]) - 1] + ' ' + p[0];
}

/* ==================================================================== */
/* Simpan PDF supaya LINK tidak berubah saat data direvisi              */
/* ==================================================================== */

/** Nama berkas tanpa ribet — dipakai di pesan peringatan agar tidak melempar error lagi. */
function namaAman_(f) {
  try { return String(f.getName()); } catch (e) { return 'PDF'; }
}
function mimeAman_(f) {
  try { return String(f.getContentType()); } catch (e) { return ''; }
}

/**
 * Atur hak akses berkas. Kalau gagal (mis. folder di Drive bersama atau
 * akun dibatasi), jangan diam-diam: catat supaya user tahu link-nya belum
 * bisa dibuka orang lain dan tinggal klik "Jadikan Publik" di tab Link.
 */
function bagikanBerkas_(file, publik, catatan) {
  try {
    file.setSharing(publik ? DriveApp.Access.ANYONE_WITH_LINK : DriveApp.Access.PRIVATE,
      publik ? DriveApp.Permission.VIEW : DriveApp.Permission.NONE);
    return true;
  } catch (e) {
    if (catatan) catatan.push('Berkas "' + namaAman_(file) + '" sudah ada, tapi hak aksesnya tidak bisa diatur otomatis (' +
      e.message + '). Buka tab Link lalu klik "Jadikan Publik" supaya link bisa dibuka atasan / e-kinerja.');
    return false;
  }
}

/**
 * Dari beberapa berkas bernama sama, pilih yang paling mungkin sudah beredar:
 * yang sedang PUBLIK (berarti pernah dibagikan), kalau sama-sama privat ambil
 * yang paling lama dibuat. Tanpa ini berkas mana yang dipakai tergantung urutan
 * `getFilesByName` yang tidak dijanjikan Drive.
 */
function waktuDibuat_(f) {
  try { return Number(f.getDateCreated().getTime()); } catch (e) { return null; }
}
function pilihBerkasPdf_(daftar) {
  if (daftar.length < 2) return daftar[0];
  for (var i = 0; i < daftar.length; i++) {
    try { if (aksesPublik_(daftar[i])) return daftar[i]; } catch (ePublik) { }
  }
  var pilih = daftar[0], tua = waktuDibuat_(pilih);
  daftar.forEach(function (f) {
    var w = waktuDibuat_(f);
    if (w !== null && (tua === null || w < tua)) { pilih = f; tua = w; }
  });
  return pilih;
}

/**
 * Tulis byte PDF ke folder Drive dengan nama `nama`.
 *
 * PENTING — ini yang memperbaiki bug "link PDF tidak bisa dipakai kalau ada
 * revisi data". Dulu tiap membuat ulang PDF, berkas lama dibuang ke Trash dan
 * berkas BARU dibuat, sehingga ID dan URL-nya berubah: link yang sudah
 * ditempel ke e-kinerja BKN jadi "File tidak ditemukan". Sekarang berkas yang
 * sudah ada DITIMPA isinya di tempat (File.setContent) sehingga ID + URL tetap
 * dan link lama tetap berlaku, isinya otomatis versi terbaru.
 *
 * Berkas lama TIDAK PERNAH dibuang. Kalau Drive menolak menimpa (berkas
 * pinjaman orang lain, format Google, kuota), berkas baru dibuat dan berkas
 * lama dibiarkan hidup — link lama tetap terbuka (isi versi sebelumnya) dan
 * user diberi tahu supaya menyalin link yang baru.
 *
 * @return {{file: GoogleAppsScript.Drive.File, tetap: boolean}}
 *         tetap = true bila link yang sudah ada dipakai lagi.
 */
function simpanPdfDrive_(folder, nama, pdf, publik, catatan) {
  var sama = [];
  try {
    var it = folder.getFilesByName(nama);
    while (it.hasNext()) {
      var f = it.next();
      if (mimeAman_(f) === 'application/pdf') sama.push(f);
    }
  } catch (eCari) { sama = []; }

  if (sama.length) {
    var target = pilihBerkasPdf_(sama);
    var terbukaSebelum = false;
    try { terbukaSebelum = aksesPublik_(target); } catch (eCek) { }
    try {
      target.setContent(Utilities.newBlob(pdf, 'application/pdf', nama));
      catatRevisi_(target.getId(), namaAman_(target));
      bagikanBerkas_(target, publik, catatan);
      if (!publik && terbukaSebelum) {
        catatan.push('Link PDF "' + namaAman_(target) + '" ikut dijadikan PRIVAT lagi karena Pengaturan ' +
          'LINK_PUBLIK = TIDAK. Kalau linknya sudah dipakai di e-kinerja, ubah Pengaturan → Link Publik = YA ' +
          'atau klik "Jadikan Publik" di tab Link.');
      }
      if (sama.length > 1) {
        catatan.push('Ada ' + (sama.length - 1) + ' berkas lain bernama sama di folder. Yang diperbarui dan dipakai ' +
          'adalah "' + namaAman_(target) + '" (berkas yang paling mungkin sudah beredar); berkas sisanya sengaja ' +
          'TIDAK dihapus supaya linknya yang mungkin masih terpakai tidak tiba-tiba mati — ' +
          'hapus manual di Drive bila mengganggu.');
      }
      return { file: target, tetap: true };
    } catch (eTimpa) {
      catatan.push('Isi PDF lama tidak bisa ditimpa di tempat (' + eTimpa.message + '). Berkas baru dibuat dan ' +
        'berkas lama dibiarkan hidup: link lama masih terbuka tapi isinya versi sebelumnya — salin link baru ke e-kinerja.');
    }
  }
  var hasil = folder.createFile(Utilities.newBlob(pdf, 'application/pdf', nama));
  bagikanBerkas_(hasil, publik, catatan);
  return { file: hasil, tetap: false };
}

/**
 * Buat PDF laporan bulanan lalu simpan ke folder Drive.
 * Berkas PDF ditulis langsung (tanpa Google Docs), jadi tidak ada lagi
 * metode tata letak yang bisa gagal di runtime Apps Script.
 *
 * Revisi data: laporan yang sudah pernah dibuat **ditimpa isinya** (link tetap),
 * lihat simpanPdfDrive_(). Kegagalan satu laporan tidak membatalkan laporan
 * lainnya — yang berhasil tetap masuk Drive dan yang gagal jadi catatan.
 */
function generatePdf(year, month) {
  ensureSetup();
  var y = Number(year), m = Number(month);
  var model = getMonth(y, m);
  var cfg = model.config;
  var folder = ensureFolder_(String(cfg.FOLDER || 'SKP Laporan'));
  var publik = String(cfg.LINK_PUBLIK).toUpperCase() === 'YA';
  var files = [];
  var catatan = [];
  var gagal = [];

  [1, 2].forEach(function (id) {
    var laporan = model.laporan[id - 1];
    if (!laporan.tasks.length) {
      catatan.push('Laporan ' + id + ' tidak punya tugas aktif, jadi tidak ikut dibuat.');
      return;
    }
    var nama = 'SKP ' + model.monthName + ' ' + y + ' - Laporan ' + id;
    try {
      var pdf = gambarLaporanPdf_(model, laporan, cfg, catatan);
      var dit = simpanPdfDrive_(folder, nama + '.pdf', pdf, publik, catatan);
      var hasil = dit.file;
      var cap = berkasPdf_(hasil, Date.now());
      files.push(Object.assign({}, cap, {
        laporan: id,
        /* ukuran sengaja dibaca tanpa pengaman: kegagalan baca ukuran harus
           tercatat sebagai laporan yang gagal, bukan PDF hampa */
        ukuran: hasil.getSize(), jumlah: laporan.grand,
        baru: true,
        /* true = berkas lama ditimpa di tempat, link sama seperti sebelumnya */
        tautanTetap: dit.tetap
      }));
    } catch (err) {
      var asal = String(err.stack || '').split('\n').filter(function (s) { return /Code\.gs:\d+/.test(s); })[0] || '';
      gagal.push('Laporan ' + id + ': ' + err.message + (asal ? ' [' + asal.trim().replace(/\s+/g, ' ') + ']' : ''));
    }
  });

  /* semua laporan gagal = error sungguhan; sebagian = tetap balas OK dengan catatan */
  if (!files.length && gagal.length) throw new Error('Gagal membuat PDF — ' + gagal.join(' | '));

  var unik = [];
  catatan.concat(gagal.length ? ['PDF dibuat sebagian — yang gagal: ' + gagal.join(' | ')] : [])
    .forEach(function (c) { if (unik.indexOf(c) < 0) unik.push(c); });
  return { ok: true, bulan: model.monthName + ' ' + y, files: files,
    folderUrl: folder.getUrl(), folderNama: folder.getName(), folderId: folder.getId(),
    catatan: unik, versi: VERSI };
}

/**
 * Alat cek cepat dari editor Apps Script: menjalankan pembuatan PDF dan
 * melaporkan ukuran hasil + isi folder. Aman, tidak mengubah data isian.
 */
function diagnosaPdf(year, month) {
  var y = Number(year) || new Date().getFullYear();
  var m = Number(month) || (new Date().getMonth() + 1);
  var hasil = { waktu: new Date().toString(), bulan: y + '-' + m, file: [], byte: [] };
  try {
    var dibuat = generatePdf(y, m);
    dibuat.files.forEach(function (f) { hasil.file.push(f.nama); hasil.byte.push(f.ukuran); });
    hasil.ok = true;
  } catch (e) {
    hasil.ok = false;
    hasil.error = e.message + ' | ' + String(e.stack || '').split('\n').slice(0, 4).join(' ');
  }
  Logger.log(JSON.stringify(hasil, null, 1));
  return hasil;
}

/* ==================================================================== */
/* Daftar hasil & pembagian akses                                      */
/* ==================================================================== */

function aksesPublik_(file) {
  try {
    return file.getSharingAccess() === DriveApp.Access.ANYONE_WITH_LINK;
  } catch (e) {
    try {
      return file.getSharingAccess().getAccessMethod() === DriveApp.Access.ANYONE_WITH_LINK;
    } catch (e2) { return false; }
  }
}

/** Waktu berkas boleh gagal dibaca (berkas pinjaman) — jangan sampai daftar file ikut mati. */
function msAman_(f, metode) {
  try { return Number(f[metode]().getTime()); } catch (e) { return null; }
}
function jamTxt_(ms) {
  return ms === null ? '-' : Utilities.formatDate(new Date(ms), TZ, 'dd-MM-yyyy HH:mm');
}
function ukuranAman_(f) {
  try { return Number(f.getSize()) || 0; } catch (e) { return null; }
}

/* --- catatan revisi: berapa kali berkas ini ditimpa lewat aplikasi + kapan ---
   Drive tidak memberi tahu jumlah versinya tanpa layanan tambahan, jadi
   aplikasi mencatatnya sendiri di Script Properties (satu berkas = satu
   property kecil, isinya "jumlah|milidetik|nama"). */
function propRevisi_(id) {
  return 'PDF_REV_' + String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
}
function catatRevisi_(id, nama) {
  try {
    var p = PropertiesService.getScriptProperties();
    var lama = String(p.getProperty(propRevisi_(id)) || '').split('|');
    var n = (Number(lama[0]) || 0) + 1;
    p.setProperty(propRevisi_(id), n + '|' + Date.now() + '|' + String(nama || '').slice(0, 120));
    return n;
  } catch (e) { return null; }
}
function infoRevisi_(id) {
  var kosong = { revisi: 0, revisiMs: null, revisiNama: '' };
  try {
    var v = String(PropertiesService.getScriptProperties().getProperty(propRevisi_(id)) || '');
    if (!v) return kosong;
    var b = v.split('|');
    return {
      revisi: Number(b[0]) || 0,
      revisiMs: Number(b[1]) || null,
      revisiNama: b[2] || ''
    };
  } catch (e) { return kosong; }
}

/**
 * Deskripsi satu berkas PDF untuk layar.
 *
 * Dua waktu dipakai bersama: `dibuat` (kapan berkasnya lahir) dan `diubah`
 * (kapan isinya terakhir diganti). Selama revisi data menimpa isi lewat
 * setContent, ID + link tidak berubah TAPI `diubah` maju — selisih itulah yang
 * membuat "file lama yang sudah direvisi" bisa dibedakan dari file baru.
 *   baru     = isinya diganti <= 15 menit terakhir (hasil klik barusan)
 *   revisi   = berapa kali berkas ini ditimpa lewat aplikasi (catatan internal)
 *   direvisi = pernah ditimpa lewat aplikasi ATAU isinya diganti jauh setelah
 *              berkas dibuat (edit manual / pulihkan dari Trash)
 */
function berkasPdf_(f, sekarangMs) {
  var dibuat = msAman_(f, 'getDateCreated');
  var diubah = msAman_(f, 'getLastUpdated');
  var url = '';
  try { url = String(f.getUrl()); } catch (eUrl) { }
  var share = 'PRIVAT';
  try { share = aksesPublik_(f) ? 'PUBLIK' : 'PRIVAT'; } catch (eShare) { }
  var rev = infoRevisi_(f.getId());
  return {
    id: String(f.getId()), nama: namaAman_(f), url: url, share: share,
    ukuran: ukuranAman_(f),
    dibuatMs: dibuat, diubahMs: diubah, dibuat: jamTxt_(dibuat), diubah: jamTxt_(diubah),
    revisi: rev.revisi, revisiMs: rev.revisiMs, revisiNama: rev.revisiNama,
    revisiStr: jamTxt_(rev.revisiMs),
    direvisi: rev.revisi > 0 || (dibuat !== null && diubah !== null && (diubah - dibuat) > 10 * 60 * 1000),
    baru: diubah !== null && (sekarangMs - diubah) <= 15 * 60 * 1000
  };
}

/** Bulan yang sedang dibuka di layar; kalau tidak dikirim = bulan berjalan. */
function lengkapBulan_(year, month) {
  if (year && month) return { y: Number(year), m: Number(month) };
  var iso = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) };
}

/**
 * Daftar PDF bulan ini di folder Drive + penjelasan kalau daftarnya kosong.
 * "0 file ditemukan" tanpa alasan pernah membuat user mengira PDF revisinya
 * tidak pernah dibuat, padahal berkasnya ada di folder lain — jadi sekarang
 * hasilnya ikut membawa jumlah PDF di folder, contoh nama berkas lain, dan
 * `alasan` yang bisa langsung dibaca user di tab Link.
 *
 * Sejak 2026.11.01-d hasilnya juga membawa `semua` (SEMUA PDF di folder,
 * termasuk bulan lain) + `byteTotal`, supaya tab Link bisa dipakai merapikan
 * Drive: mana yang baru, mana yang lama, dan berapa tempat yang terpakai.
 */
function listReports(year, month) {
  ensureSetup();
  var cfg = readConfig_(getSpreadsheet_());
  var namaFolder = String(cfg.FOLDER || 'SKP Laporan');
  var folder = ensureFolder_(namaFolder);
  var bln = lengkapBulan_(year, month);
  var y = bln.y, m = bln.m;
  var bulanNama = BULAN_NAMA[Number(m) - 1] || '';
  var awalan = 'SKP ' + bulanNama + ' ' + y + ' - Laporan';
  var sekarang = Date.now();
  var files = [], semua = [], lain = [], jumlahPdf = 0, byteTotal = 0, byteBulan = 0;
  var it = folder.getFilesByType(MimeType.PDF);
  while (it.hasNext()) {
    var f = it.next();
    jumlahPdf++;
    var d = berkasPdf_(f, sekarang);
    var n = d.nama;
    if (d.ukuran) {
      byteTotal += d.ukuran;
      if (n.indexOf(awalan) === 0) byteBulan += d.ukuran;
    }
    if (n.indexOf(awalan) === 0) files.push(d);
    else lain.push(n);
    semua.push(d);
  }
  /* paling baru di atas — yang barusan direvisi langsung terlihat */
  function baruDulu(a, b) {
    var x = a.diubahMs === null ? -1 : a.diubahMs, z = b.diubahMs === null ? -1 : b.diubahMs;
    if (x !== z) return z - x;
    return a.nama < b.nama ? -1 : (a.nama > b.nama ? 1 : 0);
  }
  files.sort(baruDulu);
  semua.sort(baruDulu);
  var MAX_DAFTAR = 200;
  var dipangkas = semua.length > MAX_DAFTAR;

  var alasan = '';
  if (files.length) {
    alasan = folder.getName() !== namaFolder
      ? 'Catatan: folder di Drive bernama "' + folder.getName() + '" sedangkan Pengaturan memakai "' +
        namaFolder + '" — berkas di folder itulah yang dipakai.' : '';
  } else if (!jumlahPdf) {
    alasan = 'Folder "' + folder.getName() + '" masih kosong: belum ada PDF apa pun di sana. ' +
      'Klik Buat PDF ke Drive untuk bulan ' + bulanNama + ' ' + y + '.';
  } else {
    alasan = 'Belum ada PDF ' + bulanNama + ' ' + y + ' di folder "' + folder.getName() + '" (' +
      jumlahPdf + ' PDF lain ada di sana, mis. "' + lain.slice(0, 2).join('", "') + '"). ' +
      'Kalau PDF bulan ini ternyata ada di folder lain, samakan nama folder di Pengaturan (FOLDER) ' +
      'atau pindahkan berkasnya ke folder ini.';
  }

  return {
    folderUrl: folder.getUrl(), folderNama: folder.getName(), folderId: folder.getId(),
    files: files, jumlahPdf: jumlahPdf, berkasLain: lain.slice(0, 8), alasan: alasan,
    dicari: awalan,
    semua: semua.slice(0, MAX_DAFTAR), semuaJumlah: semua.length, dipangkas: dipangkas,
    byteTotal: byteTotal, byteBulan: byteBulan, sekarang: sekarang,
    bulanDibuka: { tahun: y, bulan: m, nama: bulanNama },
    trashUrl: 'https://drive.google.com/drive/trash'
  };
}

function setFileSharing(fileId, publik, year, month) {
  var file = DriveApp.getFileById(fileId);
  file.setSharing(publik ? DriveApp.Access.ANYONE_WITH_LINK : DriveApp.Access.PRIVATE,
    publik ? DriveApp.Permission.VIEW : DriveApp.Permission.NONE);
  return listReports(year, month);
}

/* ==================================================================== */
/* Rapikan daftar file: ganti nama & hapus                               */
/* ==================================================================== */

/** Trash Drive — tempat memulihkan berkas yang baru dihapus dari layar ini. */
var TRASH_URL_ = 'https://drive.google.com/drive/trash';

/** Nama bersih untuk berkas PDF: tanpa karakter terlarang, panjang wajar, selalu .pdf */
function bersihNamaPdf_(input) {
  var n = String(input == null ? '' : input)
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!n) return '';
  if (n.length > 180) n = n.slice(0, 180).trim();
  if (/\.pdf$/i.test(n)) n = n.replace(/\.pdf$/i, '');
  return n + '.pdf';
}

/** Ambil berkasnya, dan tolak kalau ternyata bukan PDF hasil laporan. */
function ambilPdf_(fileId) {
  var id = String(fileId == null ? '' : fileId).trim();
  if (!id) throw new Error('Berkas mana yang dimaksud? ID-nya kosong — muat ulang daftar file (tombol Muat daftar file).');
  var f;
  try { f = DriveApp.getFileById(id); }
  catch (e) { throw new Error('Berkas dengan ID ' + id + ' tidak ditemukan di Drive (mungkin sudah dihapus atau bukan milik akun ini).'); }
  var mime = mimeAman_(f);
  if (mime && mime !== 'application/pdf') {
    throw new Error('Berkas "' + namaAman_(f) + '" bukan PDF (' + mime + ') — dari layar ini hanya PDF laporan SKP yang boleh diganti nama atau dihapus.');
  }
  return f;
}

/** Peringatan kalau nama baru keluar dari pola "SKP <Bulan> <Tahun> - Laporan …" */
function peringatanNamaPdf_(nama) {
  return /^SKP [A-Za-z]+ \d{4} - Laporan/.test(nama) ? ''
    : 'Nama baru tidak mengikuti pola "SKP <Bulan> <Tahun> - Laporan <nomor>". Berkasnya akan muncul di daftar ' +
      '"Semua PDF di folder" saja, dan klik Buat PDF bulan berikutnya akan membuat BERKAS BARU (link lama tidak ' +
      'ikut diperbarui). Kalau ingin link lama tetap dipakai, kembalikan namanya ke pola itu.';
}

/**
 * Ganti nama satu PDF. Link TIDAK berubah (ID tetap), jadi link yang sudah
 * ditempel ke e-kinerja tetap hidup — hanya tulisan di Drive-nya yang berubah.
 */
function gantiNamaLaporan(fileId, namaBaru, year, month) {
  var f = ambilPdf_(fileId);
  var lama = namaAman_(f);
  var nama = bersihNamaPdf_(namaBaru);
  if (!nama) throw new Error('Nama berkas tidak boleh kosong.');
  if (nama === lama) return { ok: true, diganti: false, nama: nama, lama: lama, catatan: [], laporan: listReports(year, month) };
  var url = '';
  try { url = String(f.getUrl()); } catch (eUrl) { }
  f.setName(nama);
  var cat = [];
  var w = peringatanNamaPdf_(nama);
  if (w) cat.push(w);
  cat.push('Nama diganti "' + lama + '" → "' + nama + '". Link tetap sama (' + url + '), jadi tidak perlu menempel ulang ke e-kinerja.');
  return { ok: true, diganti: true, nama: nama, lama: lama, id: String(f.getId()), url: url, catatan: cat, laporan: listReports(year, month) };
}

/**
 * Pindah satu PDF ke Trash. Sengaja TIDAK menghapus permanen: masih bisa
 * dipulihkan 30 hari di Drive kalau ternyata link-nya masih dibutuhkan.
 * Kuota baru lega setelah Trash dikosongkan manual di Drive.
 */
function hapusLaporan(fileId, year, month) {
  var f = ambilPdf_(fileId);
  var nama = namaAman_(f);
  var url = '';
  try { url = String(f.getUrl()); } catch (eUrl) { }
  var publik = false;
  try { publik = aksesPublik_(f); } catch (eCek) { }
  var ukuran = ukuranAman_(f);
  f.setTrashed(true);
  var cat = ['"' + nama + '" dipindah ke Trash. Pulihkan kapan saja di 30 hari berikutnya lewat ' +
    (TRASH_URL_ + ' (klik berkas → Pulihkan).')];
  if (ukuran) cat.push('Tempat yang dilepas: ' + Math.max(1, Math.round(ukuran / 1024)) + ' KB — penuh di Trash, kuota belum berkurang sampai Trash dikosongkan.');
  return {
    ok: true, nama: nama, id: String(f.getId()), url: url, publik: publik, ukuran: ukuran,
    peringatan: publik ? 'Link PDF yang tadi PUBLIK sekarang mati: "' + url + '" — kalau sudah ditempel ke ' +
      'e-kinerja BKN, pulihkan berkasnya dari Trash atau buat ulang PDF dan tempel link yang baru.' : '',
    catatan: cat, laporan: listReports(year, month)
  };
}

/** Hapus beberapa PDF sekaligus (dipakai tombol "Hapus terpilih" di daftar Semua PDF). */
function hapusBanyakLaporan(fileIds, year, month) {
  var ids = [].concat(fileIds || []).map(function (x) { return String(x == null ? '' : x).trim(); })
    .filter(function (x) { return x; });
  if (!ids.length) throw new Error('Belum ada berkas yang dipilih. Centang dulu PDF yang mau dibersihkan.');
  if (ids.length > 200) throw new Error('Sekali hapus maksimal 200 berkas — ini bukan masalah ruang, tapi batas waktu jalan Apps Script.');
  var terhapus = [], gagal = [], publik = [], byteBebas = 0;
  ids.forEach(function (id) {
    var nama = id;
    try {
      var f = ambilPdf_(id);
      nama = namaAman_(f);
      var u = ukuranAman_(f);
      if (u) byteBebas += u;
      var terbuka = false;
      try { terbuka = aksesPublik_(f); } catch (eCek) { }
      if (terbuka) publik.push(nama);
      f.setTrashed(true);
      terhapus.push(nama);
    } catch (e) { gagal.push(nama + ': ' + e.message); }
  });
  var cat = [];
  if (terhapus.length) cat.push(terhapus.length + ' PDF dipindah ke Trash (' +
    Math.max(0, Math.round(byteBebas / 1024)) + ' KB). Pulihkan 30 hari ke depan di ' + TRASH_URL_ + '.');
  if (publik.length) cat.push('Yang link-nya PUBLIK dan sekarang mati: ' + publik.slice(0, 6).join(', ') +
    (publik.length > 6 ? ' …' : '') + '. Cek e-kinerja BKN bila salah satunya sudah dilaporkan.');
  if (gagal.length) cat.push('Yang gagal dihapus: ' + gagal.slice(0, 4).join(' | '));
  return {
    ok: terhapus.length > 0, jumlah: terhapus.length, terhapus: terhapus, gagal: gagal,
    publik: publik, byteBebas: byteBebas, catatan: cat, peringatan: '', laporan: listReports(year, month)
  };
}

function getAppInfo() {
  ensureSetup();
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var now = new Date();
  var tmp = [];
  var tp = ambilTtd_('PEGAWAI', cfg, tmp);
  var ta = ambilTtd_('ATASAN', cfg, tmp);
  function uri(t) { return t ? 'data:image/jpeg;base64,' + Utilities.base64Encode(t.bytes) : ''; }
  var acuan = liburAcuan_();
  var urlApp = tautanAplikasi(cfg);
  return {
    config: cfg,
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    bulanList: BULAN_NAMA,
    sheetUrl: ss.getUrl(),
    /* Tautan web app yang ikut terkirim di surat & pesan WhatsApp pengingat. */
    appUrl: urlApp,
    appUrlDari: sumberTautanAplikasi_(cfg, urlApp),
    ttd: uri(tp), ttdAtasan: uri(ta),
    ttdAsal: { pegawai: tp ? tp.asal : '', atasan: ta ? ta.asal : '' },
    ttdMasalah: tmp,
    versi: VERSI,
    /* warna batang grafik: satu hue per bulan. Dikirim dari server supaya
       grafik di layar dan batang di PDF memakai palet yang sama persis. */
    paletBulan: WARNA_BULAN,
    paletBulanTipis: WARNA_BULAN.map(function (x, i) { return warnaBulan_(i + 1, true); }),
    tahunLibur: Object.keys(acuan).map(Number).sort(function (a, b) { return a - b; }),
    liburRingkas: Object.keys(acuan).sort().map(function (y) {
      return {
        tahun: Number(y), status: acuan[y].status, sumber: acuan[y].sumber,
        jumlah: acuan[y].hari.length,
        nasional: acuan[y].hari.filter(function (h) { return h.jenis === STATUS.NASIONAL; }).length,
        cuti: acuan[y].hari.filter(function (h) { return h.jenis === STATUS.CUTI_BERSAMA; }).length
      };
    }),
    statusList: Object.keys(STATUS).map(function (k) { return { value: STATUS[k], label: LABEL_STATUS[k] }; })
  };
}

/* ==================================================================== */
/* Periksa hitungan — menjawab "JUMLAH-nya beda dengan yang saya lihat"  */
/* ==================================================================== */

/**
 * Baris mentah tab Log untuk satu bulan, beserta apa yang tersimpan di sel
 * SEBELUM dinormalisasi. Dipakai hanya untuk pemeriksaan, bukan untuk laporan.
 */
function logKasarBulan_(ss, year, month) {
  var sh = getTab_(ss, TAB.LOG);
  var punya = [], luar = [], aneh = [], total = 0;
  if (sh.getLastRow() < 2) return { punya: [], luarBulan: [], teksAsing: [], total: 0 };
  var kode = String(year) + '-' + pad2_(month);
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues().forEach(function (r, i) {
    var nilai = Number(String(r[3] || '').replace(/[^0-9.\-]/g, '')) || 0;
    var iso = isoOf_(r[0]);
    if (!iso) {
      if (nilai > 0) aneh.push({ baris: i + 2, teks: String(r[0]), nilai: nilai });
      return;
    }
    if (iso.slice(0, 7) !== kode) {
      if (nilai > 0) luar.push({ tanggal: iso, teks: String(r[0]), laporan: Number(r[1]), no: Number(r[2]), nilai: nilai });
      return;
    }
    if (nilai > 0) punya.push({ tanggal: iso, laporan: Number(r[1]), no: Number(r[2]), nilai: nilai });
    total += nilai;
  });
  return { punya: punya, luarBulan: luar, teksAsing: aneh, total: total };
}

/**
 * Pemeriksaan satu bulan. Tidak mengubah apa pun — hanya menghitung ulang
 * dengan tiga cara berbeda dan menyebutkan setiap selisih beserta tanggalnya,
 * sehingga user bisa tahu "94 vs 96" itu dari mana tanpa perlu dibuka ke saya.
 */
function periksaHitungan(year, month) {
  ensureSetup();
  var y = Number(year), m = Number(month);
  if (!y || !m || m < 1 || m > 12) throw new Error('Silakan pilih bulan dan tahun.');
  var ss = getSpreadsheet_();
  var model = getMonth(y, m);
  var tasks = readTasks_(ss);
  var kasar = logKasarBulan_(ss, y, m);
  var temuan = [];

  var laporanHasil = [1, 2].map(function (L) {
    var rep = model.laporan[L - 1];
    var noAktif = {};
    rep.tasks.forEach(function (t) { noAktif[t.no] = true; });
    /* angka di Log yang tidak punya baris tugas aktif = tidak ikut tercetak */
    var yatim = {};
    kasar.punya.forEach(function (r) {
      if (r.laporan !== L || noAktif[r.no]) return;
      yatim[r.no] = (yatim[r.no] || 0) + r.nilai;
    });
    var daftarYatim = Object.keys(yatim).map(function (k) { return { no: Number(k), nilai: yatim[k] }; });
    var perTugas = 0;
    Object.keys(rep.total).forEach(function (k) { perTugas += rep.total[k]; });
    var selisih = rep.grand - perTugas;
    if (selisih !== 0) {
      temuan.push('Laporan ' + L + ': total ' + rep.grand + ' tidak sama dengan jumlah per tugas (' +
        perTugas + ') — ada NO tugas yang kembar di tab Tugas sehingga sel yang sama terhitung dua kali.');
    }
    if (rep.liburBernilai.length) {
      var n = rep.liburBernilai.reduce(function (s, x) { return s + x.nilai; }, 0);
      temuan.push('Laporan ' + L + ': ' + n + ' kegiatan tercatat pada hari libur (' +
        rep.liburBernilai.map(function (x) { return x.tanggal + ' ' + x.hari + ' T' + x.no + '=' + x.nilai; }).join(', ') +
        '). Angka itu tetap dihitung di JUMLAH dan sekarang ikut DICETAK di kotaknya — dulu tertutup huruf L/C sehingga total terlihat lebih besar dari tabel.');
    }
    if (daftarYatim.length) {
      temuan.push('Laporan ' + L + ': ' + daftarYatim.map(function (x) { return 'T' + x.no + ' (' + x.nilai + ')'; }).join(', ') +
        ' ada angkanya di tab Log tetapi tugasnya tidak aktif di tab Tugas, jadi TIDAK ikut tercetak.');
    }
    return {
      id: L, nama: rep.nama, tugas: rep.tasks.length, grand: rep.grand,
      jumlahPerTugas: perTugas, tercetakDiKotak: rep.tercetak,
      selisihTotal: rep.grand - rep.tercetak,
      liburBernilai: rep.liburBernilai, yatim: daftarYatim
    };
  });

  if (tasks.kembar && tasks.kembar.length) {
    temuan.push('Tab Tugas punya baris dengan NO kembar: ' +
      tasks.kembar.map(function (k) { return 'Laporan ' + k.laporan + ' NO ' + k.no + ' (' + k.jumlah + 'x)'; }).join(', ') +
      '. Gabungkan barisnya atau beri NO berbeda — Log hanya mengenal nomor, jadi dua baris bernomor sama membaca nilai yang sama.');
  }
  if (kasar.luarBulan.length) {
    var nLuar = kasar.luarBulan.reduce(function (s, r) { return s + r.nilai; }, 0);
    temuan.push(nLuar + ' kegiatan di tab Log bertanggal DI LUAR ' + model.monthName + ' ' + y + ' (mis. ' +
      kasar.luarBulan.slice(0, 4).map(function (r) { return r.tanggal + ' = ' + r.nilai; }).join(', ') +
      ') dan TIDAK ikut dihitung ke laporan bulan ini. Kalau tanggal itu sebenarnya milik bulan ini, perbaiki kolom TANGGAL di tab Log.');
  }
  if (kasar.teksAsing.length) {
    temuan.push(kasar.teksAsing.length + ' baris tab Log punya TANGGAL yang tidak dikenali (' +
      kasar.teksAsing.slice(0, 4).map(function (r) { return 'baris ' + r.baris + ' "' + r.teks + '"'; }).join(', ') +
      ') — nilainya terbuang diam-diam. Format ISO yyyy-MM-dd atau dd/mm/yyyy.');
  }
  var nilaiCetak = laporanHasil.reduce(function (s, l) { return s + l.tercetakDiKotak; }, 0);
  if (!temuan.length) {
    temuan.push('Aman: JUMLAH = jumlah kotak yang tercetak = total per tugas untuk kedua laporan (' +
      laporanHasil.map(function (l) { return 'L' + l.id + ' = ' + l.grand; }).join(' dan ') + ').');
  }

  var hasil = {
    ok: true, tahun: y, bulan: m, namaBulan: model.monthName,
    hariKerja: model.hari.filter(function (h) { return !h.libur; }).length,
    hariLibur: model.hari.filter(function (h) { return h.libur; }).length,
    laporan: laporanHasil,
    logBulanIni: { baris: kasar.punya.length, nilai: kasar.total },
    diLuarBulan: kasar.luarBulan, tanggalTidakDikenal: kasar.teksAsing,
    tugasKembar: tasks.kembar || [],
    logSebaranBulan: sebaranLog_(ss),
    temuan: temuan,
    versi: VERSI
  };
  Logger.log('periksaHitungan ' + y + '-' + pad2_(m) + ': ' + temuan.length + ' temuan');
  return hasil;
}

/** Jumlah nilai per bulan dari seluruh tab Log — untuk membuktikan isian bulan lain tidak tertukar. */
function sebaranLog_(ss) {
  var sh = getTab_(ss, TAB.LOG);
  var out = {};
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var iso = isoOf_(r[0]);
    if (!iso) return;
    var k = iso.slice(0, 7);
    out[k] = (out[k] || 0) + (Number(r[3]) || 0);
  });
  return out;
}

/** Menu di Google Sheet: Extensions (Add-ons) > SKP Harian. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SKP Harian')
    .addItem('Buka aplikasi', 'bukaPanel')
    .addSeparator()
    .addItem('Sinkronkan daftar libur', 'menuSinkronLibur')
    .addItem('Ambil daftar libur dari URL JSON', 'menuAmbilLiburUrl')
    .addItem('Jadwalkan sinkronisasi libur (harian)', 'menuPasangTriggerLibur')
    .addItem('Hentikan jadwal sinkronisasi libur', 'menuHapusTriggerLibur')
    .addToUi();
}

function bukaPanel() {
  var html = HtmlService.createHtmlOutputFromFile('Index')
    .setWidth(1180).setHeight(760);
  SpreadsheetApp.getUi().showModalDialog(html, 'SKP Harian');
}

function menuSinkronLibur() {
  var h = sinkronLibur();
  SpreadsheetApp.getUi().alert('Sinkronisasi libur\n\n' +
    h.tambah + ' tanggal ditambahkan, ' + h.ubah + ' diperbarui, ' + h.hapus + ' prakiraan dihapus, ' +
    h.diam + ' baris suntingan tidak diubah.');
}

function menuAmbilLiburUrl() {
  var ui = SpreadsheetApp.getUi();
  var cfg = readConfig_(getSpreadsheet_());
  var jawab = ui.prompt('Ambil daftar libur dari URL JSON',
    'Tempel tautan yang berisi JSON daftar libur (kosongkan untuk memakai nilai Config SUMBER_LIBUR_URL):',
    ui.ButtonSet.OK_CANCEL);
  if (jawab.getSelectedButton() !== ui.Button.OK) return;
  var u = String(jawab.getResponseText() || '').trim() || String(cfg.SUMBER_LIBUR_URL || '').trim();
  if (!u) { ui.alert('Tidak ada URL yang dipakai.'); return; }
  try {
    var h = ambilLiburDariUrl(u);
    ui.alert('Daftar libur diperbarui dari URL.\nTahun: ' + h.untuk +
      '\nDitambah ' + h.tambah + ', diperbarui ' + h.ubah + ', dihapus ' + h.hapus + '.');
  } catch (e) {
    ui.alert('Gagal mengambil daftar libur: ' + e.message);
  }
}

function menuPasangTriggerLibur() {
  SpreadsheetApp.getUi().alert(pasangTriggerLibur(1).catatan);
}

function menuHapusTriggerLibur() {
  var h = hapusTriggerLibur();
  SpreadsheetApp.getUi().alert(h.terhapus
    ? h.terhapus + ' jadwal sinkronisasi libur dihentikan.'
    : 'Tidak ada jadwal sinkronisasi libur yang aktif.');
}


/* ==================================================================== */
/* Tanda tangan: unggah ke Drive (dipanggil dari Pengaturan)            */
/* ==================================================================== */

function jenisTtd_(jenis) {
  var j = String(jenis || '').toUpperCase();
  if (j !== 'PEGAWAI' && j !== 'ATASAN') throw new Error('Jenis tanda tangan tidak dikenal.');
  return j;
}

/** dataUrl = 'data:image/jpeg;base64,...' dari kanvas browser (latar sudah putih). */
function simpanTtd(jenis, dataUrl) {
  ensureSetup();
  var j = jenisTtd_(jenis), kunci = ttdKunci_(j);
  var m = String(dataUrl || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+\/=\s]+)$/);
  if (!m) throw new Error('Gambar harus berformat JPEG hasil konversi aplikasi. Coba pilih ulang gambarnya.');
  var bytes = Utilities.base64Decode(m[1]);
  if (!jpegValid_(bytes)) throw new Error('Gambar rusak atau terpotong saat dikirim. Coba lagi dengan gambar yang lebih kecil.');
  var u = ukuranJpeg_(bytes);
  if (!u) throw new Error('Ukuran gambar tidak terbaca.');
  var ss = getSpreadsheet_();
  var cfg = readConfig_(ss);
  var folder = ensureFolder_('SKP Tanda Tangan (jangan dihapus)');
  var lama = String(cfg[kunci + '_FILE'] || '').trim();
  if (lama) { try { DriveApp.getFileById(lama).setTrashed(true); } catch (e) { } }
  var berkas = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', 'ttd-' + ttdNama_(j) + '.jpg'));
  try { berkas.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e2) { }
  var o = {};
  o[kunci + '_FILE'] = berkas.getId();
  o[kunci + '_W'] = u.w;
  o[kunci + '_H'] = u.h;
  o[kunci + '_OFF'] = '';
  saveConfig(o);
  return { ok: true, jenis: j, w: u.w, h: u.h, kb: Math.round(bytes.length / 1024), info: getAppInfo() };
}

/** Lepas tanda tangan: hapus di Drive DAN matikan cadangan Ttd.gs (penanda OFF=YA). */
function hapusTtd(jenis) {
  ensureSetup();
  var j = jenisTtd_(jenis), kunci = ttdKunci_(j);
  var cfg = readConfig_(getSpreadsheet_());
  var lama = String(cfg[kunci + '_FILE'] || '').trim();
  if (lama) { try { DriveApp.getFileById(lama).setTrashed(true); } catch (e) { } }
  var o = {};
  o[kunci + '_FILE'] = ''; o[kunci + '_W'] = ''; o[kunci + '_H'] = '';
  o[kunci + '_OFF'] = 'YA';
  saveConfig(o);
  return { ok: true, jenis: j, info: getAppInfo() };
}
