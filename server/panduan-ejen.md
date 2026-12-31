# Panduan Aplikasi Portal PPD Dalat (untuk Ejen)

<!--
  Fail ini dibaca oleh Ejen (POST /api/chat) sebagai satu-satunya sumber jawapan "cara menggunakan aplikasi".
  KEMAS KINI fail ini dalam commit yang sama setiap kali ciri aplikasi berubah.
  Nilai {{NAMA}} diisi daripada pemalar dalam server/server.js (nilaiPanduanEjen) — jangan tulis nilai itu terus.
  Ujian: tests/panduan.test.js (npm test) gagal jika tab, aplikasi, tujuan atau jenis cuti baharu belum diterangkan.
-->

## 1. Tentang Portal
- Portal PPD Dalat menghimpunkan aplikasi PPD Dalat. Selepas log masuk, pengguna tiba di halaman Portal.
- Kepala Portal memaparkan ucapan mengikut waktu, nama penuh, jawatan · sektor, tarikh, serta butang loceng notifikasi dan butang log keluar.
- Kad aplikasi dalam Portal:
  - e-Gerak: rekod, pantau dan analisis pergerakan pegawai. Kad memaparkan rekod anda hari ini (jika ada) dan bilangan pegawai keluar hari ini.
  - e-Tempahan: tempah bilik (serta kenderaan dan bot apabila dibuka) dan mohon sokongan Pasukan Teknikal. Kad memaparkan bilangan tempahan anda yang akan datang.
  - e-Minit: daftar, agih dan minit surat rasmi yang diterima PPD (bukan minit mesyuarat). Klik kad membuka halaman e-Minit yang berasingan. Lihat bahagian 10.
  - e-Rekod: AKAN DATANG, masih dalam pembangunan. Belum boleh digunakan. Fungsi yang dirancang: simpan, susun dan cari rekod serta dokumen rasmi PPD.
- Papan Pemakluman berada di halaman Portal (dikongsi semua aplikasi).
- Dalam e-Gerak dan e-Tempahan, butang "Portal" di hujung kiri bar navigasi membawa pengguna kembali ke Portal. Tajuk di pengepala bertukar mengikut aplikasi ("Portal PPD Dalat", "e-Gerak <kod sektor>", "e-Tempahan").
- Pautan terus: alamat aplikasi diikuti #egerak atau #etempahan membuka aplikasi itu terus.
- Butang EN/BM di pengepala menukar bahasa paparan (Bahasa Melayu / English).

## 2. Log masuk dan log keluar
- Kali pertama: pilih sektor (SPr, SPb, SPbM, SP, SPS, SPP, SPsK, PTIS) dan tekan Teruskan.
- Jika peranti belum pernah log masuk, skrin "Kenal Pasti Pegawai" dibuka: isi Nama Penuh, Alamat E-mel dan Jawatan. Gelaran (Encik, Puan, Dr, Haji dan lain-lain) dibuang secara automatik.
  - Jika e-mel sudah didaftarkan dalam senarai staf, pengguna terus masuk dan nama rasmi diambil daripada senarai staf.
  - Pengguna baharu mesti menggunakan e-mel @moe.gov.my. Kod pengaktifan 6 digit dihantar ke e-mel dan sah selama 10 minit; ada pautan "Hantar semula".
  - Staf yang didaftarkan oleh admin boleh log masuk dengan e-mel yang didaftarkan itu.
- Pengguna yang pernah log masuk hanya perlu memasukkan e-mel. Sektor diambil daripada rekod staf, bukan daripada pilihan di skrin.
- Tiada kata laluan untuk staf. Sesi kekal pada peranti sehingga log keluar.
- Akaun yang dinyahaktifkan oleh admin tidak boleh log masuk.
- Log keluar: butang log keluar (ikon pintu) di kepala Portal atau di pengepala. Jika masih ada rekod luar talian yang belum dihantar, pengguna diminta mengesahkan dahulu kerana rekod itu akan dibuang.
- Admin log masuk melalui butang "Log Masuk Admin" pada skrin pilih sektor dengan PIN. Selepas 5 percubaan PIN gagal dalam 10 minit, log masuk admin disekat selama 15 minit.

## 3. e-Gerak
Bar navigasi e-Gerak: Portal · Utama · Kalendar · Borang · Analisis · Jana Fail.

### 3.1 Utama
- Tiga kad statistik bagi sektor pengguna: "Jumlah Log Pergerakan", "Pergerakan Hari Ini", "Pegawai Terlibat". Klik kad untuk membuka senarai butiran; klik sekali lagi untuk menutup.
- "Analisis Pergerakan Mengikut Jenis": 5 jenis teratas, tekan "Lihat semua" untuk selebihnya.
- Butang "Daftar Pergerakan Baru" membuka Borang.

### 3.2 Kalendar
- Kalendar bulanan dengan jam digital. Tukar bulan dengan butang ‹ dan ›.
- Hari yang ada pergerakan ditanda titik berwarna mengikut sektor (pergerakan semua sektor dipaparkan). Cuti umum turut ditanda.
- Klik satu tarikh untuk melihat "Pergerakan Tarikh" itu. Tekan "Lihat lagi" untuk tajuk/nota, masa dan tempoh. Pegawai sektor tanpa rekod dipaparkan sebagai "Berada di Pejabat" (atau "Cuti Umum" pada hari cuti umum). Sabtu dan Ahad tiada isian pejabat.

### 3.3 Borang (Daftar Pergerakan Pegawai)
- "Berada di Pejabat" diisi secara automatik oleh sistem bagi setiap hari bekerja (Isnin–Jumaat). Anda TIDAK perlu mengisi borang jika berada di pejabat. Isi borang hanya apabila keluar pejabat, bercuti atau bertugas di luar; rekod anda menggantikan rekod automatik hari itu. Pada cuti umum yang disahkan, rekod automatik ialah "Cuti Umum".
- Rekod automatik minggu depan diisi mulai Jumaat jam 5 petang.
- Medan borang:
  1. Nama Pegawai (sistem tetap menggunakan nama rasmi dalam senarai staf).
  2. Tarikh Pergerakan. Tandakan "Urusan melebihi 1 hari" untuk mengisi Tarikh Akhir; satu rekod didaftarkan bagi setiap hari dalam julat itu.
  3. Destinasi / Lokasi (tidak wajib bagi Cuti).
  4. Tujuan Pergerakan: pilih daripada senarai atau taip sendiri.
  5. Masa (Pilihan): Masa Bertolak dan Masa Balik.
  6. Nota Tambahan.
  Kemudian tekan "Hantar Rekod".
- Pilihan Tujuan Pergerakan: Berada di Pejabat, Mesyuarat / Perbincangan, Bengkel Kerja, Kursus / Latihan, Pemantauan Sekolah, Cuti Umum, Kebenaran Keluar Pejabat, Cuti, Tugas Rasmi Lain.
  - Kebenaran Keluar Pejabat: keluar pejabat untuk beberapa jam sahaja; isi masa bertolak dan balik.
  - Tujuan yang ditaip sendiri (tiada dalam senarai): sistem bertanya sama ada mahu menyimpannya sebagai "Tugas Rasmi Lain" dengan teks itu sebagai tajuk. Teks yang bermula dengan "Cuti" ditukar kepada tujuan Cuti.
- Bagi Mesyuarat / Perbincangan, Bengkel Kerja, Kursus / Latihan dan Tugas Rasmi Lain, medan Nota bertukar menjadi "Tajuk Program / Aktiviti" dan WAJIB diisi (sekurang-kurangnya 5 aksara).
- Bagi Cuti, pilih "Jenis Cuti" (wajib): Cuti Rehat, Cuti Sakit, Cuti Bersalin, Cuti Isteri Bersalin, Cuti Gantian, Cuti Kecemasan, Cuti Tanpa Rekod (Umrah), Cuti Haji, Cuti Menjaga Anak, Cuti Kuarantin, Cuti Belajar, Cuti Separuh Gaji, Cuti Tanpa Gaji, atau Lain-lain. Jenis cuti dicatat di awal Nota Tambahan; bagi Lain-lain, nyatakan jenis cuti dalam Nota Tambahan.
- Bagi Berada di Pejabat, destinasi diisi "PPD Dalat" dan masa tidak perlu diisi.
- Amaran masa: jika masa yang diisi sebelum jam 6 pagi, sistem bertanya sama ada maksudnya waktu petang, dengan butang untuk menukar atau mengekalkannya. Rekod hanya disimpan selepas pengguna memilih.
- Rekod bertindih: jika anda sudah ada rekod pada tarikh yang sama dengan masa yang bertindih, sistem bertanya "Gantikan dengan rekod baharu?" (Batal / Ya, gantikan). Rekod yang sama (tarikh, destinasi dan tujuan sama) tidak disimpan dua kali.
- Pegawai Pasukan Teknikal yang merekod pergerakan bertindih dengan tugasan e-Tempahan akan ditanya sama ada mahu teruskan dan mencari pengganti.
- Selepas rekod disimpan: pilih "Tambah Pergerakan Lain" atau "Selesai / Lihat Log".

### 3.4 Analisis (Log & Analisis Pergerakan)
- Pilih tempoh: Hari, Minggu (Isnin–Ahad), Bulan, Tahun atau Semua. Ada kotak carian nama, lokasi atau tujuan.
- Jadual log pergerakan sektor; rekod beberapa hari berturutan digabungkan dalam satu baris.
- Carta "Analisis Taburan Tujuan Misi".
- Edit dan padam: hanya pegawai yang menghantar rekod itu melihat butang Edit dan Padam. Rekod orang lain dipaparkan dengan ikon kunci. Semasa edit, julat tarikh boleh diubah (maksimum 31 hari) dan masa balik mesti selepas masa bertolak.
- Rekod berlabel "e-Tempahan" dijana oleh tempahan bilik dan hanya boleh diubah melalui e-Tempahan.
- Rekod berlabel "Menunggu" ialah rekod luar talian yang belum dihantar (lihat Bahagian 7).
- Analisis lanjut (KPI, carta Minggu/Bulan/Tahun dan penerangan AI) hanya terdapat dalam panel admin, bukan dalam paparan staf.

### 3.5 Jana Fail
- Muat turun laporan pergerakan dalam format PDF atau Excel.
- Pilih tempoh (Hari, Minggu, Bulan, Tahun, Semua), kemudian pilih "Sektor Semasa" (sektor anda) atau "Keseluruhan PPD" (semua sektor), dan tekan Muat Turun PDF atau Muat Turun Excel.

## 4. e-Tempahan
Bar navigasi e-Tempahan: Portal · e-Tempahan.

### 4.1 Jenis tempahan
- Jenis yang dibuka sekarang: {{TEMPAHAN_JENIS_DIBUKA}}. Jenis yang belum dibuka: {{TEMPAHAN_JENIS_DITUTUP}} (kad jenis ini dikunci dengan label "Akan dibuka 2027").
- Jika tiada jenis dibuka, paparan menyatakan: {{TEMPAHAN_DITUTUP_MSG}}
- Tempahan disahkan serta-merta jika slot masih kosong. Tiada proses kelulusan.
- Senarai bilik semasa, kapasiti dan statusnya diberi dalam DATA e-TEMPAHAN.

### 4.2 Peraturan tempahan
- Bilik boleh ditempah antara {{BILIK_WAKTU_MULA}} hingga {{BILIK_WAKTU_TAMAT}}, dan tempahan bilik mesti bermula dan tamat pada hari yang sama. Untuk beberapa hari, gunakan pilihan "Ulang".
- Bilik disekat {{BILIK_SEDIA_MINIT}} minit sebelum program (persediaan) dan {{BILIK_KEMAS_MINIT}} minit selepas program (mengemas). Jadi tempahan lain mesti berjarak sekurang-kurangnya jumlah kedua-dua tempoh itu.
- Tempahan boleh dibuat sehingga {{TEMPAHAN_MAX_HARI_KEHADAPAN}} hari ke hadapan. Tempoh satu tempahan maksimum {{TEMPAHAN_MAX_TEMPOH_HARI}} hari.
- Masa mula tidak boleh sudah lepas (kelonggaran 15 minit).
- Jumlah peserta tidak boleh melebihi kapasiti bilik.
- Bilik yang ditutup oleh admin (penutupan: cuti umum, majlis, penyelenggaraan) atau berstatus penyelenggaraan/tidak aktif tidak boleh ditempah.
- Grid tempahan bilik dan senarai slot kosong memaparkan hari bekerja Isnin–Jumaat.
- Tempahan berulang ("Ulang"): Setiap hari bekerja (Isnin–Jumaat) atau Setiap minggu, 2 hingga 20 kali. Jika satu tarikh bertindih atau tidak sah, tiada satu pun disimpan.
- Jika slot sudah ditempah, kad memaparkan siapa yang menempah dan mencadangkan bilik lain yang kosong atau slot seterusnya pada hari yang sama.

### 4.3 Cara menempah bilik
1. Buka e-Tempahan dari Portal. Pane "Tempah" dipaparkan.
2. Lihat kad status bilik (Tersedia / Sedang digunakan / Tutup hari ini / Penyelenggaraan) dan grid minggu. Tukar minggu dengan ‹ › atau "Minggu ini". Di telefon, paparan adalah ikut hari.
3. Klik slot kosong pada grid (sekurang-kurangnya 30 minit) atau tekan "Tempah Bilik" / butang "Tempah" pada kad bilik.
4. Isi borang tiga langkah: "Bilik & masa" → "Program" (tujuan, mod program Bersemuka atau Hybrid, anggaran peserta, peralatan) → "Pasukan Teknikal".
5. Tekan "Semak & Teruskan", semak kad "Sahkan Tempahan", kemudian tekan Sahkan (atau Ubah / Batal).
- Mod program (Bersemuka atau Hybrid) dan anggaran jumlah peserta adalah wajib. Peralatan dipilih daripada senarai bilik itu; peralatan yang semua unitnya sudah ditempah pada masa itu tidak boleh dipilih.
- Cara pantas "Sediakan": taip permintaan dalam kotak di bahagian atas e-Tempahan, contohnya "Bilik Mutiara Khamis 9–12 pagi, mesyuarat SPS, 20 orang", kemudian tekan Sediakan. Sistem menyediakan draf; maklumat yang tiada ditanda "Maklumat belum lengkap". Tiada tempahan disimpan sehingga anda tekan Sahkan. Permintaan yang sama boleh ditaip kepada Ejen (contoh "Tempah Bilik Studio esok 2-4 petang").

### 4.4 Sokongan Pasukan Teknikal
- Dalam langkah "Pasukan Teknikal", pilih Ya jika perlu bantuan, nyatakan bentuk bantuan dan pilih Ketua Pasukan Teknikal. Ahli tambahan maksimum 4 orang.
- Pasukan Teknikal terdiri daripada pegawai sektor SP dan PTIS. Pegawai yang ada pergerakan e-Gerak pada masa program tidak boleh dipilih.
- Jika admin sudah menetapkan senarai ketua jabatan, penandatangan memo mesti dipilih. No. rujukan memo adalah pilihan.
- Pegawai teknikal menerima memo rasmi PDF melalui e-mel (salinan kepada ketua sektor, pemohon dan penandatangan) dan notifikasi.
- Pemohon dan setiap ahli pasukan teknikal mendapat rekod e-Gerak automatik "Tugas Rasmi Lain" (destinasi "PPD Dalat – nama bilik", bermula masa persediaan hingga tamat program). Rekod ini hanya boleh diubah melalui e-Tempahan.

### 4.5 Tempahan Saya
- Pane "Tempahan Saya" menyenaraikan tempahan anda: Akan datang, Selesai, Dibatalkan.
- Ubah dan Batal hanya boleh dibuat sebelum tempahan bermula. Batal memerlukan sebab (Program tidak jadi dijalankan / ditangguhkan / dipindahkan / Lain-lain).

### 4.6 Senarai & Teknikal
- Pane "Senarai" (Senarai & Teknikal) memaparkan semua tempahan dengan penapis bilik dan tarikh (lalai 30 hari akan datang), butang CSV dan Cetak, serta "Jadual Pasukan Teknikal".

### 4.7 Tugasan Pasukan Teknikal dan penggunaan bilik
- Di bahagian atas e-Tempahan, pegawai Pasukan Teknikal yang dilantik melihat kad tugasan mereka: "Terima tugasan", "Muat turun memo PDF", senarai semak persediaan (pemohon dimaklumkan apabila lengkap), dan "Cari pengganti" jika tidak dapat hadir (hanya rakan yang lapang dipaparkan; pengganti terus ditugaskan dan menerima memo). Pegawai teknikal perlu hadir lebih awal untuk persediaan.
- Kotak penggunaan bilik memaparkan bilik yang sedang dan akan digunakan sehingga 3 hari ke hadapan.

### 4.8 Kenderaan dan bot
- Apabila dibuka, selepas menempah kenderaan atau bot, sistem bertanya sama ada mahu menambah perjalanan itu ke rekod pergerakan e-Gerak.

## 5. Pemakluman
- Semua staf yang log masuk boleh menambah pemakluman: tekan "Tambah", isi Tajuk dan Butiran, kemudian Hantar. Nama dan sektor pengirim diambil daripada senarai staf.
- Pemakluman baharu dihantar sebagai notifikasi kepada semua pengguna yang mengaktifkan notifikasi.
- Hanya pengirim atau admin boleh memadam pemakluman. Pemakluman tidak luput dengan sendiri.
- 3 pemakluman terkini dipaparkan; tekan "Lihat … pemakluman lama lagi" untuk selebihnya.

## 6. Notifikasi
- Aktifkan dengan butang loceng (di kepala Portal atau pengepala), kemudian benarkan notifikasi dalam pelayar. Notifikasi ujian dihantar dalam kira-kira 1 minit. Loceng hijau bermaksud aktif; klik sekali lagi untuk "Hantar ujian" atau "Matikan notifikasi".
- Notifikasi yang dihantar:
  - Pergerakan pegawai: 5 minit sebelum masa mula; jika tiada masa, pada 7:55 pagi (atau sejurus selepas didaftar jika didaftar selepas itu). "Berada di Pejabat" tidak dimaklumkan. Lebih daripada 3 pergerakan serentak digabung menjadi satu ringkasan.
  - Penggunaan bilik hari ini: setiap pagi.
  - Peringatan tempahan: kepada pemohon, sehari sebelum program (selepas 5 petang).
  - Pasukan Teknikal: pelantikan atau pindaan, peringatan pagi hari program, peringatan "sila sahkan" jika belum menerima tugasan selepas 24 jam, dan amaran jika pegawai ada pergerakan bertindih (perlu cari pengganti).
  - Pemohon: tugasan disahkan, pegawai teknikal ditukar, persediaan lengkap.
  - Pemakluman baharu.

## 7. Tanpa internet (luar talian)
- Aplikasi masih boleh dibuka tanpa internet dan memaparkan data terakhir yang disimpan. Jalur di atas memaparkan "Luar talian · data terakhir dikemas kini …".
- Borang pergerakan e-Gerak boleh dihantar semasa luar talian: rekod disimpan dalam peranti dan dipaparkan dengan label "Menunggu" (boleh dibatalkan dengan butang ✕). Rekod dihantar secara automatik apabila internet kembali, atau tekan "Hantar sekarang".
- Tindakan lain (edit, padam, tempahan, pemakluman dan lain-lain) memerlukan internet.
- Log keluar membuang data luar talian dan rekod "Menunggu" yang belum dihantar.

## 8. Ejen
- Ejen PPD Dalat (butang bulat di penjuru kanan bawah) menjawab soalan tentang cara menggunakan aplikasi, keberadaan pegawai, statistik pergerakan dan tempahan bilik. Soalan pantas di bawah mesej berubah mengikut aplikasi yang dibuka.
- Ejen boleh menyediakan draf tempahan jika diminta (contoh "Tempah Bilik Mutiara esok 9-11 pagi"); tempahan hanya disimpan selepas pengguna menekan Sahkan pada kad tempahan.

## 9. Panel admin (untuk rujukan)
Admin menggunakan panel berasingan dengan tab berikut:
- Ringkasan: kad statistik dan senarai pegawai tiada rekod.
- Analisis: analisis pergerakan Minggu / Bulan / Tahun dengan KPI, carta dan penerangan AI, dengan penapis sektor.
- Rekod: semua rekod dengan carian dan penapis; admin boleh mengedit atau memadam rekod.
- Urus: urus staf (tambah, edit, nyahaktif atau padam), senarai jawatan dan log audit.
- Jana Fail: laporan pergerakan, analisis pergerakan pegawai (PDF/Excel) serta analisis dan senarai e-Tempahan.
- Kalendar: takwim cuti umum; admin boleh memuat naik dokumen cuti umum untuk dibaca AI dan mesti mengesahkannya, atau menambah cuti secara manual.
- Pemakluman: semua pemakluman; admin boleh memadam.
- e-Tempahan: tindakan, senarai tempahan, analisis dan tetapan (aset, penutupan bilik, peralatan, ketua jabatan, ketua sektor). Admin boleh menempah bagi pihak staf.
- Perubahan senarai staf, sektor, jawatan, bilik dan cuti umum dibuat oleh admin. Pengguna yang memerlukan perubahan sebegini perlu menghubungi admin sistem PPD Dalat.

## 10. e-Minit (surat rasmi)
- e-Minit PPD ialah sistem pendaftaran, agihan dan minit surat rasmi yang diterima PPD, menggantikan minit surat fizikal. Ia bukan aplikasi minit mesyuarat.
- Dibuka melalui kad e-Minit di Portal (halaman berasingan); butang "Portal" di pengepala e-Minit kembali ke Portal.
- Akses: hanya pengguna yang didaftarkan oleh Admin Sistem e-Minit. Pengguna yang belum didaftarkan melihat mesej "Anda belum didaftarkan sebagai pengguna e-Minit"; hubungi admin.
- Peranan:
  - Admin Sistem: urus pengguna, sektor/unit dan kod fail (tab Pentadbiran). Admin tidak boleh melihat surat Sulit/Rahsia.
  - Pembantu Tadbir (PT): daftar surat masuk, muat naik imbasan, tetapkan sektor terlibat, dan tanda "Telah Dibaca / Ambil Maklum". PT tidak boleh menulis Minit Rasmi.
  - Pegawai Pendidikan Daerah (PPD): menulis Minit Rasmi dan mengagihkan surat kepada TPPD atau Ketua Sektor/Unit.
  - TPPD / Ketua Sektor / Pegawai: menerima surat yang diminitkan, membuat minit sambungan kepada pegawai lain, dan menanda tindakan "Selesai" dengan catatan maklum balas.
- Tab: Papan Pemuka, Peti Masuk Kongsi, Daftar Surat Baru (PT sahaja), Pentadbiran (admin sahaja).
- Papan Pemuka: ucapan dan tarikh, empat kad bilangan (Belum Diminit, Dalam Tindakan, Lewat Tempoh, Selesai; klik kad untuk membuka Peti Masuk dengan status itu), jalur amaran jika ada surat Segera/Sangat Segera belum selesai, dan senarai ikut peranan (PPD: Surat Menunggu Minit Anda; PPD/pegawai: Tugasan Saya; PT: Surat Terkini Didaftarkan Anda). Setiap senarai memaparkan 5 surat terkini; klik "Lihat semua" untuk senarai penuh di Peti Masuk.
- Peti Masuk Kongsi: semua surat yang boleh anda lihat, dengan carian tajuk/no. rujukan/no. siri/pengirim dan penapis sektor, status, keutamaan dan jenis pengirim. Paparan 20 surat sehalaman; gunakan butang nombor halaman di bawah senarai. Penapis daripada "Lihat semua" dipaparkan sebagai cip "Ditapis: ..." dan boleh dibuang dengan butang ✕.
- Daftar surat: isi No. Rujukan Surat Pengirim dahulu. Sistem menyemak secara automatik; jika surat sama telah didaftarkan (huruf besar/kecil dan ruang kosong diabaikan), pendaftaran disekat dan kad amaran memaparkan siapa yang mendaftar, unit, tarikh/masa, status semasa dan butang "Lihat Rekod & Sejarah Minit". Medan wajib: tarikh surat, tarikh & masa diterima, jenis dan nama pengirim, tajuk, sektor terlibat (boleh lebih daripada satu), keutamaan (Biasa, Segera, Sangat Segera), keselamatan (Terbuka, Terhad, Sulit, Rahsia) dan imbasan surat (PDF/JPG/PNG, maksimum 5 fail, jumlah 10 MB). Tarikh tutup tindakan dan kod fail adalah pilihan. No. siri daftar dijana automatik (contoh PPD/2026/0001).
- Surat Sulit/Rahsia hanya boleh dilihat oleh PT yang mendaftar, PPD dan pegawai yang dinamakan dalam minit.
- Membuka surat memaparkan paparan terbelah: imbasan surat di kiri (PDF, atau imej yang boleh dizum dan diputar) dan panel kanan bertab: Tindakan (borang minit, Tandakan Selesai atau Telah Dibaca, jika anda ada tindakan), Maklumat (butiran surat, status penerima dan lampiran) dan Sejarah Minit (garis masa semua minit). Di telefon, gunakan butang "Imbasan Surat" / "Butiran & Minit" untuk bertukar paparan.
- Tindakan pantas minit: U.T.S (Untuk Tindakan Segera), U.T (Untuk Tindakan), U.M (Untuk Makluman), U.F (Untuk Fail), Sila Bincang, Sila Sediakan Draf Jawapan. Penerima boleh lebih daripada seorang.
- Status surat: Belum Diminit (belum ada minit PPD), Dalam Tindakan (ada penerima tindakan yang belum selesai), Selesai (semua penerima tindakan telah menanda selesai, atau minit hanya U.M/U.F), Lewat Tempoh (belum selesai selepas tarikh tutup tindakan).
- Minit yang telah dihantar tidak boleh dipinda atau dipadam (rekod audit). Pembetulan ditambah melalui "Tambah catatan / pembetulan".
