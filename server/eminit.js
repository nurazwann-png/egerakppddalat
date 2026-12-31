'use strict';
// e-Minit PPD: pendaftaran, agihan dan minit surat rasmi.
// Minit ialah rekod audit: tiada API untuk meminda atau memadamnya, dan pencetus pangkalan data
// menolak sebarang UPDATE/DELETE. Pembetulan ditambah sebagai catatan baharu.

const PERANAN = ['admin', 'pt', 'ppd', 'pegawai'];
const NAMA_PERANAN = { admin: 'Admin Sistem', pt: 'Pembantu Tadbir', ppd: 'Pegawai Pendidikan Daerah', pegawai: 'TPPD / Ketua Sektor / Pegawai' };
const KEUTAMAAN = ['biasa', 'segera', 'sangat_segera'];
const KESELAMATAN = ['terbuka', 'terhad', 'sulit', 'rahsia'];
const PENGIRIM_JENIS = ['JPN', 'KPM', 'Sekolah', 'Agensi Luar', 'Lain-lain'];
const TAG = {
  UTS: 'U.T.S – Untuk Tindakan Segera',
  UT: 'U.T – Untuk Tindakan',
  UM: 'U.M – Untuk Makluman',
  UF: 'U.F – Untuk Fail',
  BINCANG: 'Sila Bincang',
  DRAF: 'Sila Sediakan Draf Jawapan',
};
const TAG_TINDAKAN = ['UTS', 'UT', 'BINCANG', 'DRAF']; // U.M dan U.F hanya makluman, tiada tindakan
const MAX_LAMPIRAN = 10 * 1024 * 1024; // jumlah semua lampiran bagi satu permintaan
const MAX_BADAN = 15 * 1024 * 1024; // base64 menambah ~33%
const SAIZ_HALAMAN = 20; // Peti Masuk Kongsi: bilangan surat sehalaman
const HAD_PEMUKA = 5; // papan pemuka: paparkan 5 teratas, selebihnya melalui "Lihat semua"
// Mod demo (penukar peranan + data contoh): komputer tempatan sahaja, kecuali dibuka dengan EMINIT_DEMO=1
const DEMO = !process.env.K_SERVICE || process.env.EMINIT_DEMO === '1';
const DEMO_DOMAIN = '@demo.eminit';

// Semakan anti-duplikasi: abaikan huruf besar/kecil dan semua ruang kosong
const normRujukan = s => String(s || '').toLowerCase().replace(/\s+/g, '');
const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuching' });
const sahTarikh = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00Z'));
const teks = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

class Ralat extends Error { constructor(status, mesej, extra) { super(mesej); this.status = status; this.extra = extra; } }

function jenisFail(buf) {
  if (buf.length > 4 && buf.slice(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf.length > 8 && buf[0] === 0x89 && buf.slice(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  return null;
}

// ── Skema ──────────────────────────────────────────────────────────────────
async function initEminit(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_sektor (
    kod TEXT PRIMARY KEY, nama TEXT NOT NULL, aktif BOOLEAN NOT NULL DEFAULT TRUE, susunan INT NOT NULL DEFAULT 0)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_kod_fail (
    kod TEXT PRIMARY KEY, tajuk TEXT NOT NULL, aktif BOOLEAN NOT NULL DEFAULT TRUE)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_pengguna (
    email TEXT PRIMARY KEY, nama TEXT NOT NULL, jawatan TEXT NOT NULL DEFAULT '',
    peranan TEXT NOT NULL CHECK (peranan IN ('admin','pt','ppd','pegawai')),
    unit TEXT, ketua BOOLEAN NOT NULL DEFAULT FALSE, aktif BOOLEAN NOT NULL DEFAULT TRUE,
    dicipta_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_surat (
    id SERIAL PRIMARY KEY, no_siri TEXT NOT NULL UNIQUE, tahun INT NOT NULL, bil INT NOT NULL,
    no_rujukan TEXT NOT NULL, rujukan_norm TEXT NOT NULL UNIQUE,
    tarikh_surat DATE NOT NULL, diterima_at TIMESTAMPTZ NOT NULL,
    pengirim_jenis TEXT NOT NULL, pengirim TEXT NOT NULL, tajuk TEXT NOT NULL,
    sektor TEXT[] NOT NULL DEFAULT '{}', keutamaan TEXT NOT NULL, tarikh_tutup DATE,
    keselamatan TEXT NOT NULL, kod_fail TEXT,
    status TEXT NOT NULL DEFAULT 'belum_diminit',
    didaftar_oleh TEXT NOT NULL, didaftar_at TIMESTAMPTZ NOT NULL DEFAULT now(), selesai_at TIMESTAMPTZ)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_lampiran (
    id SERIAL PRIMARY KEY, surat_id INT NOT NULL REFERENCES eminit_surat(id),
    nama_fail TEXT NOT NULL, mime TEXT NOT NULL, saiz INT NOT NULL, data BYTEA NOT NULL,
    oleh TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_minit (
    id SERIAL PRIMARY KEY, surat_id INT NOT NULL REFERENCES eminit_surat(id),
    jenis TEXT NOT NULL, daripada TEXT NOT NULL, daripada_nama TEXT NOT NULL, daripada_jawatan TEXT NOT NULL,
    kepada TEXT[] NOT NULL DEFAULT '{}', tag TEXT[] NOT NULL DEFAULT '{}', isi TEXT NOT NULL DEFAULT '',
    at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS eminit_tugasan (
    surat_id INT NOT NULL REFERENCES eminit_surat(id), email TEXT NOT NULL,
    minit_id INT NOT NULL REFERENCES eminit_minit(id), perlu_tindakan BOOLEAN NOT NULL,
    status TEXT NOT NULL, selesai_at TIMESTAMPTZ, PRIMARY KEY (surat_id, email))`);
  await pool.query('CREATE INDEX IF NOT EXISTS eminit_minit_surat ON eminit_minit (surat_id, at)');
  await pool.query('CREATE INDEX IF NOT EXISTS eminit_tugasan_email ON eminit_tugasan (email, status)');
  // Integriti audit: minit tidak boleh dipinda atau dipadam (kecuali set semula data demo)
  await pool.query(`CREATE OR REPLACE FUNCTION eminit_minit_kekal() RETURNS trigger AS $$
    BEGIN
      IF current_setting('eminit.reset', true) = 'on' THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Minit tidak boleh dipinda atau dipadam (rekod audit).';
    END; $$ LANGUAGE plpgsql`);
  await pool.query('DROP TRIGGER IF EXISTS eminit_minit_kekal ON eminit_minit');
  await pool.query(`CREATE TRIGGER eminit_minit_kekal BEFORE UPDATE OR DELETE ON eminit_minit
    FOR EACH ROW EXECUTE FUNCTION eminit_minit_kekal()`);

  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM eminit_sektor');
  if (!rows[0].n) await isiSektorAsas(pool);
  if (DEMO) {
    const ada = await pool.query(`SELECT 1 FROM eminit_pengguna WHERE email LIKE $1 LIMIT 1`, ['%' + DEMO_DOMAIN]);
    if (!ada.rows.length) await seedDemo(pool);
  }
}

async function isiSektorAsas(db) {
  const sektor = [
    ['SPS', 'Sektor Pengurusan Sekolah'], ['SPb', 'Sektor Pembelajaran'], ['SPbM', 'Sektor Pembangunan Murid'],
    ['SPr', 'Sektor Perancangan'], ['SP', 'Sektor Pengurusan'], ['SPP', 'Unit Pentaksiran dan Peperiksaan'],
    ['SPsK', 'Unit Psikologi dan Kaunseling'], ['PTIS', 'Pasukan Teknikal ICT Sekolah'],
  ];
  for (const [i, [kod, nama]] of sektor.entries()) {
    await db.query('INSERT INTO eminit_sektor (kod, nama, susunan) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [kod, nama, i]);
  }
}

// ── Pengguna & kebenaran ───────────────────────────────────────────────────
async function penggunaDari(pool, email) {
  if (!email) return null;
  if (!DEMO && email.endsWith(DEMO_DOMAIN)) return null;
  const { rows } = await pool.query('SELECT * FROM eminit_pengguna WHERE email = $1 AND aktif', [email]);
  return rows[0] || null;
}

// Surat Sulit/Rahsia: hanya PT yang mendaftar, PPD, dan pegawai yang dinamakan dalam minit
const SQL_BOLEH_LIHAT = `(s.keselamatan IN ('terbuka','terhad') OR s.didaftar_oleh = $1 OR $2::boolean
  OR EXISTS (SELECT 1 FROM eminit_minit mm WHERE mm.surat_id = s.id AND ($1 = ANY(mm.kepada) OR mm.daripada = $1)))`;

const statusPapar = n => `CASE WHEN s.status <> 'selesai' AND s.tarikh_tutup IS NOT NULL AND s.tarikh_tutup < $${n}::date
  THEN 'lewat' ELSE s.status END`;
const SQL_STATUS_PAPAR = statusPapar(3);

async function bolehLihat(db, u, suratId) {
  const { rows } = await db.query(`SELECT 1 FROM eminit_surat s WHERE s.id = $3 AND ${SQL_BOLEH_LIHAT}`,
    [u.email, u.peranan === 'ppd', suratId]);
  return rows.length > 0;
}

async function namaPengguna(db, emails) {
  if (!emails.length) return {};
  const { rows } = await db.query('SELECT email, nama, jawatan FROM eminit_pengguna WHERE email = ANY($1)', [emails]);
  return Object.fromEntries(rows.map(r => [r.email, r]));
}

// Ringkasan status untuk kad amaran duplikasi dan senarai
async function ringkasanStatus(db, surat, statusPapar) {
  if (surat.status === 'belum_diminit') return statusPapar === 'lewat' ? 'Belum Diminit (Lewat Tempoh)' : 'Belum Diminit – menunggu minit PPD';
  const { rows } = await db.query(`SELECT kepada FROM eminit_minit WHERE surat_id = $1 AND jenis IN ('minit','sambungan')
    ORDER BY at, id`, [surat.id]);
  const nama = await namaPengguna(db, [...new Set(rows.flatMap(r => r.kepada))]);
  // Rantaian agihan: minit PPD dahulu, kemudian minit sambungan (contoh: TPPD Pembelajaran → Penolong PPD)
  const senarai = rows.map(r => r.kepada.map(e => (nama[e] ? nama[e].jawatan || nama[e].nama : e)).join(', ')).join(' → ');
  if (surat.status === 'selesai') return 'Selesai';
  return `Telah Diminit kepada ${senarai}${statusPapar === 'lewat' ? ' (Lewat Tempoh)' : ''}`;
}

async function kemasStatusSurat(db, suratId) {
  const minit = await db.query(`SELECT 1 FROM eminit_minit WHERE surat_id = $1 AND jenis IN ('minit','sambungan') LIMIT 1`, [suratId]);
  let status = 'belum_diminit';
  if (minit.rows.length) {
    const { rows } = await db.query('SELECT status FROM eminit_tugasan WHERE surat_id = $1 AND perlu_tindakan', [suratId]);
    status = rows.some(r => r.status !== 'selesai') ? 'dalam_tindakan' : 'selesai';
  }
  await db.query(`UPDATE eminit_surat SET status = $2,
    selesai_at = CASE WHEN $2 = 'selesai' THEN COALESCE(selesai_at, now()) ELSE NULL END WHERE id = $1`, [suratId, status]);
  return status;
}

// ── Senarai & butiran ──────────────────────────────────────────────────────
async function senaraiSurat(pool, u, f = {}) {
  const p = [u.email, u.peranan === 'ppd', hariIni()];
  const syarat = [SQL_BOLEH_LIHAT];
  if (f.q) {
    p.push('%' + f.q.toLowerCase() + '%');
    const i = p.length;
    p.push('%' + normRujukan(f.q) + '%');
    syarat.push(`(lower(s.tajuk) LIKE $${i} OR lower(s.pengirim) LIKE $${i} OR lower(s.no_siri) LIKE $${i} OR s.rujukan_norm LIKE $${i + 1})`);
  }
  if (f.sektor) { p.push(f.sektor); syarat.push(`$${p.length} = ANY(s.sektor)`); }
  if (f.status) { p.push(f.status); syarat.push(`(${SQL_STATUS_PAPAR}) = $${p.length}`); }
  if (f.keutamaan) { p.push(f.keutamaan); syarat.push(`s.keutamaan = $${p.length}`); }
  if (f.pengirim_jenis) { p.push(f.pengirim_jenis); syarat.push(`s.pengirim_jenis = $${p.length}`); }
  // Senarai peribadi dari papan pemuka ("Lihat semua")
  if (f.senarai === 'perlu_minit') syarat.push(`s.status = 'belum_diminit'`);
  if (f.senarai === 'tugasan_saya') syarat.push(`EXISTS (SELECT 1 FROM eminit_tugasan tt WHERE tt.surat_id = s.id AND tt.email = $1 AND tt.status IN ('dalam_tindakan','makluman'))`);
  if (f.senarai === 'didaftar_saya') syarat.push('s.didaftar_oleh = $1');
  const halaman = Math.max(1, Math.min(10000, parseInt(f.halaman, 10) || 1));
  p.push(SAIZ_HALAMAN, (halaman - 1) * SAIZ_HALAMAN);
  const { rows } = await pool.query(`SELECT s.id, s.no_siri, s.no_rujukan, s.tarikh_surat::text, s.diterima_at, s.pengirim_jenis,
      s.pengirim, s.tajuk, s.sektor, s.keutamaan, s.tarikh_tutup::text, s.keselamatan, s.status,
      ${SQL_STATUS_PAPAR} AS status_papar, s.didaftar_oleh, s.didaftar_at, p.nama AS didaftar_nama,
      (SELECT array_agg(DISTINCT k) FROM eminit_minit mm, unnest(mm.kepada) k WHERE mm.surat_id = s.id) AS penerima,
      COUNT(*) OVER() AS jumlah_semua
    FROM eminit_surat s LEFT JOIN eminit_pengguna p ON p.email = s.didaftar_oleh
    WHERE ${syarat.join(' AND ')}
    ORDER BY (s.status = 'selesai'), CASE s.keutamaan WHEN 'sangat_segera' THEN 0 WHEN 'segera' THEN 1 ELSE 2 END,
      s.diterima_at DESC, s.id DESC LIMIT $${p.length - 1} OFFSET $${p.length}`, p);
  const emails = [...new Set(rows.flatMap(r => r.penerima || []))];
  const nama = await namaPengguna(pool, emails);
  for (const r of rows) {
    r.penerima = (r.penerima || []).map(e => (nama[e] ? nama[e].jawatan || nama[e].nama : e));
  }
  const jumlah = rows.length ? Number(rows[0].jumlah_semua) : 0;
  for (const r of rows) delete r.jumlah_semua;
  return { surat: rows, jumlah, halaman, saiz: SAIZ_HALAMAN };
}

async function butiranSurat(pool, u, id) {
  if (!(await bolehLihat(pool, u, id))) throw new Ralat(404, 'Surat tidak dijumpai atau anda tiada kebenaran melihatnya.');
  const { rows } = await pool.query(`SELECT s.*, s.tarikh_surat::text AS tarikh_surat, s.tarikh_tutup::text AS tarikh_tutup,
      ${SQL_STATUS_PAPAR} AS status_papar, p.nama AS didaftar_nama, p.jawatan AS didaftar_jawatan, p.unit AS didaftar_unit,
      k.tajuk AS kod_fail_tajuk
    FROM eminit_surat s LEFT JOIN eminit_pengguna p ON p.email = s.didaftar_oleh
    LEFT JOIN eminit_kod_fail k ON k.kod = s.kod_fail WHERE s.id = $4 AND ${SQL_BOLEH_LIHAT}`, [u.email, u.peranan === 'ppd', hariIni(), id]);
  const surat = rows[0];
  delete surat.rujukan_norm;
  const lampiran = (await pool.query(`SELECT l.id, l.nama_fail, l.mime, l.saiz, l.at, p.nama AS oleh_nama
    FROM eminit_lampiran l LEFT JOIN eminit_pengguna p ON p.email = l.oleh WHERE l.surat_id = $1 ORDER BY l.id`, [id])).rows;
  const minit = (await pool.query(`SELECT id, jenis, daripada, daripada_nama, daripada_jawatan, kepada, tag, isi, at
    FROM eminit_minit WHERE surat_id = $1 ORDER BY at, id`, [id])).rows;
  const tugasan = (await pool.query(`SELECT t.email, t.perlu_tindakan, t.status, t.selesai_at, p.nama, p.jawatan
    FROM eminit_tugasan t LEFT JOIN eminit_pengguna p ON p.email = t.email WHERE t.surat_id = $1 ORDER BY p.nama`, [id])).rows;
  const nama = await namaPengguna(pool, [...new Set(minit.flatMap(m => m.kepada))]);
  for (const m of minit) m.kepada_info = m.kepada.map(e => nama[e] || { email: e, nama: e, jawatan: '' });
  const tSaya = tugasan.find(t => t.email === u.email);
  const sudahMaklum = minit.some(m => m.jenis === 'maklum' && m.daripada === u.email);
  const terlibat = surat.didaftar_oleh === u.email || u.peranan === 'ppd' || !!tSaya || minit.some(m => m.daripada === u.email);
  const kebenaran = {
    minit: u.peranan === 'ppd',
    sambungan: u.peranan === 'pegawai' && !!tSaya && tSaya.status !== 'selesai',
    selesai: !!tSaya && tSaya.perlu_tindakan && tSaya.status === 'dalam_tindakan',
    maklum: !sudahMaklum && (u.peranan === 'pt' || (!!tSaya && tSaya.status === 'makluman')),
    catatan: terlibat,
    lampiran: surat.didaftar_oleh === u.email,
  };
  surat.ringkasan_status = await ringkasanStatus(pool, surat, surat.status_papar);
  return { surat, lampiran, minit, tugasan, kebenaran };
}

async function semakRujukan(pool, u, no) {
  const norm = normRujukan(no);
  if (norm.length < 3) return { wujud: false };
  const { rows } = await pool.query(`SELECT s.id, s.no_siri, s.no_rujukan, s.tajuk, s.keselamatan, s.status, s.didaftar_at,
      ${statusPapar(1)} AS status_papar, p.nama AS didaftar_nama, p.unit AS didaftar_unit, sk.nama AS didaftar_unit_nama
    FROM eminit_surat s LEFT JOIN eminit_pengguna p ON p.email = s.didaftar_oleh
    LEFT JOIN eminit_sektor sk ON sk.kod = p.unit WHERE s.rujukan_norm = $2`, [hariIni(), norm]);
  if (!rows[0]) return { wujud: false };
  const s = rows[0];
  const boleh = await bolehLihat(pool, u, s.id);
  return {
    wujud: true, boleh_lihat: boleh,
    surat: {
      id: boleh ? s.id : null, no_siri: s.no_siri, no_rujukan: boleh ? s.no_rujukan : null,
      tajuk: boleh ? s.tajuk : null, keselamatan: s.keselamatan,
      didaftar_nama: s.didaftar_nama, didaftar_unit: s.didaftar_unit_nama || s.didaftar_unit || '', didaftar_at: s.didaftar_at,
      status_papar: boleh ? s.status_papar : null,
      ringkasan_status: boleh ? await ringkasanStatus(pool, s, s.status_papar) : null,
    },
  };
}

async function ringkasan(pool, u) {
  const p = [u.email, u.peranan === 'ppd', hariIni()];
  const { rows } = await pool.query(`SELECT ${SQL_STATUS_PAPAR} AS st, COUNT(*)::int AS n FROM eminit_surat s
    WHERE ${SQL_BOLEH_LIHAT} GROUP BY 1`, p);
  const kiraan = { belum_diminit: 0, dalam_tindakan: 0, lewat: 0, selesai: 0 };
  for (const r of rows) kiraan[r.st] = r.n;
  const tugasan = (await pool.query(`SELECT s.id, s.no_siri, s.no_rujukan, s.pengirim, s.sektor, s.tajuk, s.keutamaan, s.tarikh_tutup::text, s.keselamatan,
      ${SQL_STATUS_PAPAR} AS status_papar, t.status AS status_saya, t.perlu_tindakan
    FROM eminit_tugasan t JOIN eminit_surat s ON s.id = t.surat_id
    WHERE t.email = $1 AND t.status IN ('dalam_tindakan','makluman') AND $2::boolean IS NOT NULL
    ORDER BY s.tarikh_tutup NULLS LAST, s.diterima_at`, p)).rows;
  const tugasanJumlah = tugasan.length;
  let perluMinit = [];
  if (u.peranan === 'ppd') {
    perluMinit = (await pool.query(`SELECT s.id, s.no_siri, s.no_rujukan, s.sektor, s.tajuk, s.keutamaan, s.tarikh_tutup::text, s.keselamatan, s.pengirim,
        ${SQL_STATUS_PAPAR} AS status_papar
      FROM eminit_surat s WHERE s.status = 'belum_diminit' AND $1::text IS NOT NULL AND $2::boolean
      ORDER BY CASE s.keutamaan WHEN 'sangat_segera' THEN 0 WHEN 'segera' THEN 1 ELSE 2 END, s.diterima_at`, p)).rows;
  }
  const perluMinitJumlah = perluMinit.length;
  let didaftar = [];
  if (u.peranan === 'pt') {
    didaftar = (await pool.query(`SELECT s.id, s.no_siri, s.no_rujukan, s.pengirim, s.sektor, s.tajuk, s.keutamaan, s.tarikh_tutup::text, s.keselamatan,
        ${SQL_STATUS_PAPAR} AS status_papar, s.didaftar_at
      FROM eminit_surat s WHERE s.didaftar_oleh = $1 AND $2::boolean IS NOT NULL ORDER BY s.didaftar_at DESC`, p)).rows;
  }
  // Surat segera yang belum selesai (amaran di papan pemuka)
  const segera = (await pool.query(`SELECT COUNT(*)::int AS n FROM eminit_surat s WHERE ${SQL_BOLEH_LIHAT}
    AND s.status <> 'selesai' AND s.keutamaan IN ('segera','sangat_segera') AND $3::date IS NOT NULL`, p)).rows[0].n;
  return {
    kiraan, segera_belum_selesai: segera,
    tugasan: tugasan.slice(0, HAD_PEMUKA), tugasan_jumlah: tugasanJumlah,
    perlu_minit: perluMinit.slice(0, HAD_PEMUKA), perlu_minit_jumlah: perluMinitJumlah,
    didaftar: didaftar.slice(0, HAD_PEMUKA), didaftar_jumlah: didaftar.length,
  };
}

// ── Pendaftaran ────────────────────────────────────────────────────────────
function bacaLampiran(senarai) {
  if (!Array.isArray(senarai) || !senarai.length) throw new Ralat(400, 'Sila muat naik sekurang-kurangnya satu imbasan surat (PDF atau imej).');
  if (senarai.length > 5) throw new Ralat(400, 'Maksimum 5 fail lampiran.');
  let jumlah = 0;
  return senarai.map(f => {
    const buf = Buffer.from(String((f && f.data) || ''), 'base64');
    jumlah += buf.length;
    if (jumlah > MAX_LAMPIRAN) throw new Ralat(413, 'Jumlah saiz lampiran melebihi 10 MB.');
    const mime = jenisFail(buf);
    if (!mime) throw new Ralat(400, `Fail "${teks(f && f.nama, 80)}" bukan PDF, JPG atau PNG yang sah.`);
    const nama = teks(f.nama, 150).replace(/[\\/:*?"<>|\r\n]/g, '_') || 'lampiran';
    return { nama, mime, buf };
  });
}

async function daftarSurat(pool, u, b) {
  if (u.peranan !== 'pt') throw new Ralat(403, 'Hanya Pembantu Tadbir boleh mendaftar surat.');
  const noRujukan = teks(b.no_rujukan, 150);
  const norm = normRujukan(noRujukan);
  if (norm.length < 3) throw new Ralat(400, 'Sila isi No. Rujukan Surat Pengirim.');
  const dulu = await semakRujukan(pool, u, noRujukan);
  if (dulu.wujud) throw new Ralat(409, 'Surat ini telah didaftarkan.', { duplikasi: dulu });

  const tajuk = teks(b.tajuk, 500);
  const pengirim = teks(b.pengirim, 200);
  if (tajuk.length < 5) throw new Ralat(400, 'Sila isi Tajuk / Perkara Surat (sekurang-kurangnya 5 aksara).');
  if (!pengirim) throw new Ralat(400, 'Sila isi nama Pengirim.');
  if (!PENGIRIM_JENIS.includes(b.pengirim_jenis)) throw new Ralat(400, 'Sila pilih jenis Pengirim.');
  if (!sahTarikh(b.tarikh_surat)) throw new Ralat(400, 'Tarikh Surat tidak sah.');
  if (b.tarikh_surat > hariIni()) throw new Ralat(400, 'Tarikh Surat tidak boleh selepas hari ini.');
  const diterima = String(b.diterima_at || '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(diterima)) throw new Ralat(400, 'Tarikh & Masa Diterima tidak sah.');
  if (diterima.slice(0, 10) < b.tarikh_surat) throw new Ralat(400, 'Tarikh Diterima tidak boleh sebelum Tarikh Surat.');
  if (!KEUTAMAAN.includes(b.keutamaan)) throw new Ralat(400, 'Sila pilih Peringkat Keutamaan.');
  if (!KESELAMATAN.includes(b.keselamatan)) throw new Ralat(400, 'Sila pilih Peringkat Keselamatan.');
  let tarikhTutup = null;
  if (b.tarikh_tutup) {
    if (!sahTarikh(b.tarikh_tutup)) throw new Ralat(400, 'Tarikh Tutup Tindakan tidak sah.');
    if (b.tarikh_tutup < b.tarikh_surat) throw new Ralat(400, 'Tarikh Tutup Tindakan tidak boleh sebelum Tarikh Surat.');
    tarikhTutup = b.tarikh_tutup;
  }
  const sektorSah = (await pool.query('SELECT kod FROM eminit_sektor WHERE aktif')).rows.map(r => r.kod);
  const sektor = [...new Set(Array.isArray(b.sektor) ? b.sektor : [])].filter(k => sektorSah.includes(k));
  if (!sektor.length) throw new Ralat(400, 'Sila pilih sekurang-kurangnya satu Sektor Terlibat.');
  let kodFail = null;
  if (b.kod_fail) {
    const k = await pool.query('SELECT kod FROM eminit_kod_fail WHERE kod = $1 AND aktif', [b.kod_fail]);
    if (!k.rows.length) throw new Ralat(400, 'Kod Fail tidak sah.');
    kodFail = k.rows[0].kod;
  }
  const fail = bacaLampiran(b.lampiran);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7300101)'); // nombor siri berturutan tanpa perlumbaan
    const tahun = Number(hariIni().slice(0, 4));
    const bil = (await client.query('SELECT COALESCE(MAX(bil),0)+1 AS b FROM eminit_surat WHERE tahun = $1', [tahun])).rows[0].b;
    const noSiri = `PPD/${tahun}/${String(bil).padStart(4, '0')}`;
    const { rows } = await client.query(`INSERT INTO eminit_surat (no_siri, tahun, bil, no_rujukan, rujukan_norm, tarikh_surat,
        diterima_at, pengirim_jenis, pengirim, tajuk, sektor, keutamaan, tarikh_tutup, keselamatan, kod_fail, didaftar_oleh)
      VALUES ($1,$2,$3,$4,$5,$6,($7 || ':00+08')::timestamptz,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [noSiri, tahun, bil, noRujukan, norm, b.tarikh_surat, diterima, b.pengirim_jenis, pengirim, tajuk, sektor,
        b.keutamaan, tarikhTutup, b.keselamatan, kodFail, u.email]);
    const id = rows[0].id;
    for (const f of fail) {
      await client.query('INSERT INTO eminit_lampiran (surat_id, nama_fail, mime, saiz, data, oleh) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, f.nama, f.mime, f.buf.length, f.buf, u.email]);
    }
    const nota = teks(b.catatan, 1000);
    await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, isi)
      VALUES ($1,'daftar',$2,$3,$4,$5)`, [id, u.email, u.nama, u.jawatan, nota]);
    await client.query('COMMIT');
    return { id, no_siri: noSiri };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') { // indeks unik rujukan_norm: dua PT mendaftar serentak
      throw new Ralat(409, 'Surat ini telah didaftarkan.', { duplikasi: await semakRujukan(pool, u, noRujukan) });
    }
    throw e;
  } finally { client.release(); }
}

async function tambahLampiran(pool, u, id, b) {
  const s = (await pool.query('SELECT didaftar_oleh FROM eminit_surat WHERE id = $1', [id])).rows[0];
  if (!s || s.didaftar_oleh !== u.email) throw new Ralat(403, 'Hanya PT yang mendaftar surat ini boleh menambah lampiran.');
  const fail = bacaLampiran(b.lampiran);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const f of fail) {
      await client.query('INSERT INTO eminit_lampiran (surat_id, nama_fail, mime, saiz, data, oleh) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, f.nama, f.mime, f.buf.length, f.buf, u.email]);
    }
    await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, isi)
      VALUES ($1,'catatan',$2,$3,$4,$5)`, [id, u.email, u.nama, u.jawatan,
      `Lampiran ditambah: ${fail.map(f => f.nama).join(', ')}`]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

// ── Minit & tindakan ───────────────────────────────────────────────────────
async function tambahMinit(pool, u, id, b) {
  const jenis = String(b.jenis || '');
  const isi = teks(b.isi, 3000);
  const data = await butiranSurat(pool, u, id); // juga menyemak kebenaran melihat surat
  const k = data.kebenaran;
  let kepada = [];
  let tag = [];

  if (jenis === 'minit' || jenis === 'sambungan') {
    if (jenis === 'minit' && !k.minit) throw new Ralat(403, 'Hanya PPD / Ketua Jabatan boleh menulis Minit Rasmi.');
    if (jenis === 'sambungan' && !k.sambungan) throw new Ralat(403, 'Anda hanya boleh membuat minit sambungan bagi surat yang diminitkan kepada anda.');
    tag = [...new Set(Array.isArray(b.tag) ? b.tag : [])].filter(t => TAG[t]);
    if (!tag.length) throw new Ralat(400, 'Sila pilih sekurang-kurangnya satu Tindakan Pantas.');
    kepada = [...new Set((Array.isArray(b.kepada) ? b.kepada : []).map(e => String(e).toLowerCase()))].filter(e => e !== u.email);
    if (!kepada.length) throw new Ralat(400, 'Sila pilih sekurang-kurangnya seorang penerima minit.');
    const sah = (await pool.query(`SELECT email FROM eminit_pengguna WHERE email = ANY($1) AND aktif AND peranan IN ('pegawai','ppd')`, [kepada])).rows;
    if (sah.length !== kepada.length) throw new Ralat(400, 'Penerima minit mesti pegawai e-Minit yang aktif.');
  } else if (jenis === 'selesai') {
    if (!k.selesai) throw new Ralat(403, 'Tiada tindakan terbuka atas nama anda bagi surat ini.');
    if (isi.length < 3) throw new Ralat(400, 'Sila isi catatan maklum balas tindakan.');
  } else if (jenis === 'maklum') {
    if (!k.maklum) throw new Ralat(409, 'Anda telah mengambil maklum surat ini.');
  } else if (jenis === 'catatan') {
    if (!k.catatan) throw new Ralat(403, 'Hanya pegawai yang terlibat dengan surat ini boleh menambah catatan.');
    if (isi.length < 3) throw new Ralat(400, 'Sila isi catatan.');
  } else {
    throw new Ralat(400, 'Jenis minit tidak sah.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, kepada, tag, isi)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [id, jenis, u.email, u.nama, u.jawatan, kepada, tag, isi]);
    const minitId = rows[0].id;
    if (kepada.length) {
      const perlu = tag.some(t => TAG_TINDAKAN.includes(t));
      for (const e of kepada) {
        await client.query(`INSERT INTO eminit_tugasan (surat_id, email, minit_id, perlu_tindakan, status)
          VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (surat_id, email) DO UPDATE SET minit_id = EXCLUDED.minit_id,
            perlu_tindakan = eminit_tugasan.perlu_tindakan OR EXCLUDED.perlu_tindakan,
            status = CASE WHEN EXCLUDED.perlu_tindakan THEN 'dalam_tindakan' ELSE eminit_tugasan.status END,
            selesai_at = CASE WHEN EXCLUDED.perlu_tindakan THEN NULL ELSE eminit_tugasan.selesai_at END`,
          [id, e, minitId, perlu, perlu ? 'dalam_tindakan' : 'makluman']);
      }
    }
    if (jenis === 'selesai') {
      await client.query(`UPDATE eminit_tugasan SET status = 'selesai', selesai_at = now() WHERE surat_id = $1 AND email = $2`, [id, u.email]);
    }
    if (jenis === 'maklum') {
      await client.query(`UPDATE eminit_tugasan SET status = 'dimaklumi', selesai_at = now()
        WHERE surat_id = $1 AND email = $2 AND status = 'makluman'`, [id, u.email]);
    }
    const status = await kemasStatusSurat(client, id);
    await client.query('COMMIT');
    return { id: minitId, status };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

// ── Pentadbiran ────────────────────────────────────────────────────────────
async function dataAdmin(pool) {
  const pengguna = (await pool.query('SELECT email, nama, jawatan, peranan, unit, ketua, aktif FROM eminit_pengguna ORDER BY aktif DESC, peranan, nama')).rows;
  const sektor = (await pool.query('SELECT kod, nama, aktif, susunan FROM eminit_sektor ORDER BY susunan, kod')).rows;
  const kodFail = (await pool.query('SELECT kod, tajuk, aktif FROM eminit_kod_fail ORDER BY kod')).rows;
  const staf = (await pool.query(`SELECT email, nama, jawatan, sektor FROM staff WHERE nyahaktif_at IS NULL ORDER BY nama`)).rows;
  return { pengguna, sektor, kod_fail: kodFail, staf };
}

async function simpanPengguna(pool, b) {
  const email = teks(b.email, 150).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Ralat(400, 'E-mel tidak sah.');
  if (!DEMO && email.endsWith(DEMO_DOMAIN)) throw new Ralat(400, 'E-mel demo tidak dibenarkan.');
  if (!PERANAN.includes(b.peranan)) throw new Ralat(400, 'Peranan tidak sah.');
  const nama = teks(b.nama, 150);
  if (nama.length < 3) throw new Ralat(400, 'Sila isi nama.');
  const unit = b.unit ? teks(b.unit, 20) : null;
  if (unit && !(await pool.query('SELECT 1 FROM eminit_sektor WHERE kod = $1', [unit])).rows.length) throw new Ralat(400, 'Sektor/unit tidak sah.');
  await pool.query(`INSERT INTO eminit_pengguna (email, nama, jawatan, peranan, unit, ketua, aktif) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (email) DO UPDATE SET nama = EXCLUDED.nama, jawatan = EXCLUDED.jawatan, peranan = EXCLUDED.peranan,
      unit = EXCLUDED.unit, ketua = EXCLUDED.ketua, aktif = EXCLUDED.aktif`,
    [email, nama, teks(b.jawatan, 150), b.peranan, unit, !!b.ketua, b.aktif !== false]);
}

async function simpanSektor(pool, b) {
  const kod = teks(b.kod, 20);
  const nama = teks(b.nama, 150);
  if (!/^[A-Za-z0-9]{2,20}$/.test(kod)) throw new Ralat(400, 'Kod sektor hanya huruf dan nombor (2–20 aksara).');
  if (nama.length < 3) throw new Ralat(400, 'Sila isi nama sektor/unit.');
  await pool.query(`INSERT INTO eminit_sektor (kod, nama, aktif, susunan) VALUES ($1,$2,$3,
      COALESCE((SELECT MAX(susunan)+1 FROM eminit_sektor),0))
    ON CONFLICT (kod) DO UPDATE SET nama = EXCLUDED.nama, aktif = EXCLUDED.aktif`, [kod, nama, b.aktif !== false]);
}

async function simpanKodFail(pool, b) {
  const kod = teks(b.kod, 60);
  const tajuk = teks(b.tajuk, 200);
  if (kod.length < 3) throw new Ralat(400, 'Sila isi kod fail.');
  if (tajuk.length < 3) throw new Ralat(400, 'Sila isi tajuk fail.');
  await pool.query(`INSERT INTO eminit_kod_fail (kod, tajuk, aktif) VALUES ($1,$2,$3)
    ON CONFLICT (kod) DO UPDATE SET tajuk = EXCLUDED.tajuk, aktif = EXCLUDED.aktif`, [kod, tajuk, b.aktif !== false]);
}

async function dataRujukan(pool) {
  const sektor = (await pool.query('SELECT kod, nama FROM eminit_sektor WHERE aktif ORDER BY susunan, kod')).rows;
  const kodFail = (await pool.query('SELECT kod, tajuk FROM eminit_kod_fail WHERE aktif ORDER BY kod')).rows;
  const pegawai = (await pool.query(`SELECT email, nama, jawatan, peranan, unit, ketua FROM eminit_pengguna
    WHERE aktif AND peranan IN ('pegawai','ppd') ${DEMO ? '' : `AND email NOT LIKE '%${DEMO_DOMAIN}'`}
    ORDER BY CASE WHEN jawatan ILIKE 'TPPD%' THEN 0 WHEN ketua THEN 1 ELSE 2 END, nama`)).rows;
  return { sektor, kod_fail: kodFail, pegawai, pengirim_jenis: PENGIRIM_JENIS, tag: TAG, tag_tindakan: TAG_TINDAKAN, peranan: NAMA_PERANAN };
}

// ── Penghala API ───────────────────────────────────────────────────────────
// ctx: { sendJSON, readJsonBody, isValidAdminSession }
async function handleEminit(pool, req, res, url, ctx) {
  const { sendJSON } = ctx;
  try {
    const p = url.pathname;
    const besar = req.method === 'POST' && /^\/api\/eminit\/surat(\/\d+\/lampiran)?$/.test(p);
    const body = req.method === 'POST' ? await ctx.readJsonBody(req, besar ? MAX_BADAN : 65536) : {};

    if (p === '/api/eminit/demo/pengguna' && req.method === 'GET') {
      if (!DEMO) return sendJSON(res, 404, { error: 'Mod demo tidak diaktifkan.' });
      const { rows } = await pool.query(`SELECT email, nama, jawatan, peranan, unit FROM eminit_pengguna
        WHERE email LIKE $1 AND aktif ORDER BY CASE peranan WHEN 'pt' THEN 0 WHEN 'ppd' THEN 1 WHEN 'pegawai' THEN 2 ELSE 3 END, nama`, ['%' + DEMO_DOMAIN]);
      return sendJSON(res, 200, { pengguna: rows, peranan: NAMA_PERANAN });
    }
    if (p === '/api/eminit/demo/tambah-banyak' && req.method === 'POST') {
      if (!DEMO) return sendJSON(res, 404, { error: 'Mod demo tidak diaktifkan.' });
      return sendJSON(res, 200, { ditambah: await tambahBanyakDemo(pool, 50) });
    }
    if (p === '/api/eminit/demo/set-semula' && req.method === 'POST') {
      if (!DEMO) return sendJSON(res, 404, { error: 'Mod demo tidak diaktifkan.' });
      await setSemulaDemo(pool);
      return sendJSON(res, 200, { ok: true });
    }

    const email = String(url.searchParams.get('email') || body.email || '').trim().toLowerCase();
    const isAdminToken = await ctx.isValidAdminSession(req.headers['x-admin-token']);
    const u = await penggunaDari(pool, email);

    if (p === '/api/eminit/saya' && req.method === 'GET') {
      if (!u) return sendJSON(res, 403, { error: 'Anda belum didaftarkan sebagai pengguna e-Minit. Sila hubungi Admin Sistem.', tiada_akses: true, demo: DEMO });
      return sendJSON(res, 200, { pengguna: { ...u, nama_peranan: NAMA_PERANAN[u.peranan] }, demo: DEMO, rujukan: await dataRujukan(pool) });
    }

    if (p.startsWith('/api/eminit/admin/')) {
      if (!isAdminToken && !(u && u.peranan === 'admin')) return sendJSON(res, 403, { error: 'Hanya Admin Sistem.' });
      if (p === '/api/eminit/admin/data' && req.method === 'GET') return sendJSON(res, 200, await dataAdmin(pool));
      if (p === '/api/eminit/admin/pengguna' && req.method === 'POST') { await simpanPengguna(pool, body); return sendJSON(res, 200, { ok: true }); }
      if (p === '/api/eminit/admin/sektor' && req.method === 'POST') { await simpanSektor(pool, body); return sendJSON(res, 200, { ok: true }); }
      if (p === '/api/eminit/admin/kod-fail' && req.method === 'POST') { await simpanKodFail(pool, body); return sendJSON(res, 200, { ok: true }); }
      return sendJSON(res, 404, { error: 'Tidak dijumpai.' });
    }

    if (!u) return sendJSON(res, 401, { error: 'Akses tidak dibenarkan. Sila log masuk sebagai pengguna e-Minit.' });

    if (p === '/api/eminit/ringkasan' && req.method === 'GET') return sendJSON(res, 200, await ringkasan(pool, u));
    if (p === '/api/eminit/semak-rujukan' && req.method === 'GET') return sendJSON(res, 200, await semakRujukan(pool, u, url.searchParams.get('no')));
    if (p === '/api/eminit/surat' && req.method === 'GET') {
      const f = {};
      for (const k of ['q', 'sektor', 'status', 'keutamaan', 'pengirim_jenis', 'senarai', 'halaman']) f[k] = teks(url.searchParams.get(k), 150);
      return sendJSON(res, 200, await senaraiSurat(pool, u, f));
    }
    if (p === '/api/eminit/surat' && req.method === 'POST') return sendJSON(res, 201, await daftarSurat(pool, u, body));

    let m = p.match(/^\/api\/eminit\/surat\/(\d+)$/);
    if (m && req.method === 'GET') return sendJSON(res, 200, await butiranSurat(pool, u, Number(m[1])));
    m = p.match(/^\/api\/eminit\/surat\/(\d+)\/minit$/);
    if (m && req.method === 'POST') return sendJSON(res, 201, await tambahMinit(pool, u, Number(m[1]), body));
    m = p.match(/^\/api\/eminit\/surat\/(\d+)\/lampiran$/);
    if (m && req.method === 'POST') { await tambahLampiran(pool, u, Number(m[1]), body); return sendJSON(res, 201, { ok: true }); }
    m = p.match(/^\/api\/eminit\/lampiran\/(\d+)$/);
    if (m && req.method === 'GET') {
      const l = (await pool.query('SELECT surat_id, nama_fail, mime, data FROM eminit_lampiran WHERE id = $1', [Number(m[1])])).rows[0];
      if (!l || !(await bolehLihat(pool, u, l.surat_id))) return sendJSON(res, 404, { error: 'Lampiran tidak dijumpai.' });
      res.writeHead(200, {
        'Content-Type': l.mime, 'Content-Length': l.data.length, 'Cache-Control': 'private, no-store',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(l.nama_fail)}`,
        'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN',
      });
      return res.end(l.data);
    }
    return sendJSON(res, 404, { error: 'Tidak dijumpai.' });
  } catch (e) {
    if (e instanceof Ralat) return sendJSON(res, e.status, { error: e.message, ...(e.extra || {}) });
    if (e instanceof SyntaxError) return sendJSON(res, 400, { error: 'Data tidak sah.' });
    if (e.statusCode === 413) return sendJSON(res, 413, { error: 'Fail terlalu besar (maksimum 10 MB).' });
    console.error('[eminit]', e);
    return sendJSON(res, 500, { error: 'Ralat pelayan e-Minit.' });
  }
}

// ── Data demo ──────────────────────────────────────────────────────────────
async function setSemulaDemo(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL eminit.reset = 'on'");
    await client.query('DELETE FROM eminit_tugasan');
    await client.query('DELETE FROM eminit_minit');
    await client.query('DELETE FROM eminit_lampiran');
    await client.query('DELETE FROM eminit_surat');
    await client.query('DELETE FROM eminit_pengguna WHERE email LIKE $1', ['%' + DEMO_DOMAIN]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  await seedDemo(pool);
}

function pdfSurat(s) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 64 });
    const bahagian = [];
    doc.on('data', c => bahagian.push(c));
    doc.on('end', () => resolve(Buffer.concat(bahagian)));
    doc.on('error', reject);
    doc.fillColor('#b91c1c').fontSize(8).font('Helvetica-Bold')
      .text('SURAT CONTOH UNTUK UJIAN SISTEM e-MINIT – BUKAN DOKUMEN RASMI', { align: 'center' });
    doc.moveDown(0.6).fillColor('#111').fontSize(13).text(s.kepala, { align: 'center' });
    doc.font('Helvetica').fontSize(9).text(s.alamat, { align: 'center' });
    doc.moveDown(0.4).moveTo(64, doc.y).lineTo(531, doc.y).lineWidth(1.2).stroke();
    if (s.keselamatan === 'sulit' || s.keselamatan === 'rahsia') {
      doc.moveDown(0.4).font('Helvetica-Bold').fontSize(12).fillColor('#b91c1c').text(s.keselamatan.toUpperCase(), { align: 'center' }).fillColor('#111');
    }
    doc.moveDown(0.8).font('Helvetica').fontSize(10);
    doc.text(`Ruj. Kami : ${s.no_rujukan}`, { align: 'right' });
    doc.text(`Tarikh      : ${s.tarikh_teks}`, { align: 'right' });
    doc.moveDown(1).text('Pegawai Pendidikan Daerah\nPejabat Pendidikan Daerah Dalat\n96300 Dalat, Sarawak');
    doc.moveDown(1).text('Tuan/Puan,');
    doc.moveDown(0.6).font('Helvetica-Bold').text(s.tajuk.toUpperCase());
    doc.moveDown(0.6).font('Helvetica');
    s.perenggan.forEach((ayat, i) => { doc.text(`${i + 1}.   ${ayat}`, { align: 'justify' }); doc.moveDown(0.6); });
    doc.moveDown(0.4).text('Sekian, terima kasih.');
    doc.moveDown(0.6).font('Helvetica-Bold').text('"MALAYSIA MADANI"').text('"BERKHIDMAT UNTUK NEGARA"');
    doc.moveDown(0.4).font('Helvetica').text('Saya yang menjalankan amanah,');
    doc.moveDown(2).text('(Tandatangan)').font('Helvetica-Bold').text(s.penandatangan).font('Helvetica').text(s.jawatan_penandatangan);
    doc.end();
  });
}

async function seedDemo(pool) {
  const d = DEMO_DOMAIN;
  const pengguna = [
    ['admin' + d, 'Pentadbir Sistem e-Minit', 'Admin Sistem', 'admin', 'SP', false],
    ['norliza' + d, 'Norliza binti Ahmad', 'Pembantu Tadbir (Pentadbiran)', 'pt', 'SP', false],
    ['faizal' + d, 'Mohd Faizal bin Rahman', 'Pembantu Tadbir (Sektor Pembelajaran)', 'pt', 'SPb', false],
    ['karim' + d, 'Haji Abdul Karim bin Osman', 'Pegawai Pendidikan Daerah', 'ppd', null, false],
    ['rosnah' + d, 'Rosnah binti Jalil', 'TPPD Pembelajaran', 'pegawai', 'SPb', true],
    ['lim' + d, 'Lim Wei Ming', 'TPPD Pengurusan', 'pegawai', 'SP', true],
    ['jessica' + d, 'Jessica anak Nyambong', 'Ketua Sektor Pengurusan Sekolah', 'pegawai', 'SPS', true],
    ['hafiz' + d, 'Hafiz bin Sulaiman', 'Ketua Sektor Pembangunan Murid', 'pegawai', 'SPbM', true],
    ['zaki' + d, 'Ahmad Zaki bin Yusof', 'Penolong PPD (Literasi & Numerasi)', 'pegawai', 'SPb', false],
    ['mary' + d, 'Mary anak Jimbun', 'Penolong PPD (Pengurusan Sumber Manusia)', 'pegawai', 'SP', false],
  ];
  for (const [email, nama, jawatan, peranan, unit, ketua] of pengguna) {
    await pool.query(`INSERT INTO eminit_pengguna (email, nama, jawatan, peranan, unit, ketua) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (email) DO NOTHING`, [email, nama, jawatan, peranan, unit, ketua]);
  }
  const kodFail = [
    ['PPD.DLT.100-1/1', 'Pentadbiran Am'], ['PPD.DLT.100-2/3', 'Mesyuarat dan Jawatankuasa'],
    ['PPD.DLT.600-3/2', 'Kurikulum dan Program Literasi'], ['PPD.DLT.600-5/1', 'Hal Ehwal Murid dan Disiplin'],
    ['PPD.DLT.700-1/4', 'Pembangunan dan Penyelenggaraan Sekolah'], ['PPD.DLT.800-2/1', 'Perjawatan dan Kenaikan Pangkat (SULIT)'],
  ];
  for (const [kod, tajuk] of kodFail) {
    await pool.query('INSERT INTO eminit_kod_fail (kod, tajuk) VALUES ($1,$2) ON CONFLICT DO NOTHING', [kod, tajuk]);
  }
  const P = Object.fromEntries(pengguna.map(x => [x[0].split('@')[0], { email: x[0], nama: x[1], jawatan: x[2] }]));

  const hari = n => { const t = new Date(hariIni() + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const masa = (n, jam) => `${hari(n)}T${jam}:00+08`;
  const bulan = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  const tarikhTeks = s => { const [y, mo, da] = s.split('-').map(Number); return `${da} ${bulan[mo - 1]} ${y}`; };
  const JPN = { kepala: 'JABATAN PENDIDIKAN NEGERI SARAWAK', alamat: 'Jalan Diplomatik, Off Jalan Bako, 93050 Kuching, Sarawak', penandatangan: '(NAMA PEGAWAI CONTOH)', jawatan_penandatangan: 'b.p. Pengarah Pendidikan Negeri Sarawak' };

  const surat = [
    { pt: 'norliza', no_rujukan: 'JPNSW.600-3/2/1 Jld.2 (15)', tarikh: -6, terima: [-5, '09:12'], pengirim_jenis: 'JPN', pengirim: 'Jabatan Pendidikan Negeri Sarawak',
      tajuk: 'Pelaksanaan Program Literasi dan Numerasi Murid Tahap 1 Tahun 2027', sektor: ['SPb'], keutamaan: 'segera', tutup: 7, keselamatan: 'terbuka', kod_fail: 'PPD.DLT.600-3/2',
      pdf: { ...JPN, perenggan: ['Dengan segala hormatnya perkara di atas adalah dirujuk.', 'Jabatan ini memaklumkan bahawa Program Literasi dan Numerasi Murid Tahap 1 akan dilaksanakan di semua sekolah rendah mulai sesi persekolahan 2027.', 'Sehubungan itu, pihak PPD diminta menyediakan senarai sekolah sasaran beserta pegawai penyelaras daerah dan mengemukakannya kepada Jabatan ini sebelum tarikh yang ditetapkan.'] },
      minit: [
        { oleh: 'karim', jenis: 'minit', hari: -4, jam: '10:30', kepada: ['rosnah'], tag: ['UTS'], isi: 'TPPD Pembelajaran, sila kenal pasti sekolah sasaran dan lantik penyelaras daerah. Kemukakan senarai kepada saya sebelum tarikh tutup.' },
        { oleh: 'rosnah', jenis: 'sambungan', hari: -3, jam: '08:45', kepada: ['zaki'], tag: ['UT', 'DRAF'], isi: 'En. Zaki, sila sediakan draf senarai sekolah sasaran (Tahap 1) dan draf surat jawapan kepada JPN.' },
      ] },
    { pt: 'faizal', no_rujukan: 'KPM.100-1/3/2 Jld.9 (41)', tarikh: -3, terima: [-2, '14:05'], pengirim_jenis: 'KPM', pengirim: 'Kementerian Pendidikan Malaysia',
      tajuk: 'Garis Panduan Pengurusan Disiplin Murid di Sekolah (Edisi Kemas Kini 2026)', sektor: ['SPbM', 'SPS'], keutamaan: 'biasa', tutup: 21, keselamatan: 'terbuka', kod_fail: 'PPD.DLT.600-5/1',
      pdf: { kepala: 'KEMENTERIAN PENDIDIKAN MALAYSIA', alamat: 'Aras 1-4, Blok E8, Kompleks Kerajaan Parcel E, 62604 Putrajaya', penandatangan: '(NAMA PEGAWAI CONTOH)', jawatan_penandatangan: 'b.p. Ketua Pengarah Pendidikan Malaysia', perenggan: ['Dengan hormatnya perkara di atas dirujuk.', 'Bersama-sama ini disertakan Garis Panduan Pengurusan Disiplin Murid di Sekolah edisi kemas kini untuk makluman dan tindakan pihak tuan/puan.', 'Pihak PPD diminta menyebarluaskan garis panduan ini kepada semua sekolah di bawah seliaan dan memastikan pematuhannya.'] },
      minit: [] },
    { pt: 'norliza', no_rujukan: 'SKKT.100-2/1 (8)', tarikh: -20, terima: [-19, '11:20'], pengirim_jenis: 'Sekolah', pengirim: 'SK Kampung Teh, Dalat',
      tajuk: 'Permohonan Peruntukan Baik Pulih Tandas Murid Blok B', sektor: ['SPS', 'SPr'], keutamaan: 'biasa', tutup: -5, keselamatan: 'terbuka', kod_fail: 'PPD.DLT.700-1/4',
      pdf: { kepala: 'SEKOLAH KEBANGSAAN KAMPUNG TEH', alamat: 'Kampung Teh, 96300 Dalat, Sarawak', penandatangan: '(NAMA GURU BESAR CONTOH)', jawatan_penandatangan: 'Guru Besar', perenggan: ['Dengan hormatnya saya merujuk perkara di atas.', 'Tandas murid di Blok B mengalami kerosakan paip dan pintu sejak beberapa bulan lalu dan tidak selamat digunakan.', 'Sehubungan itu, pihak sekolah memohon jasa baik tuan untuk mempertimbangkan peruntukan baik pulih bagi kerja-kerja tersebut.'] },
      minit: [
        { oleh: 'karim', jenis: 'minit', hari: -18, jam: '09:00', kepada: ['jessica'], tag: ['UT'], isi: 'Ketua Sektor Pengurusan Sekolah, sila buat lawatan tapak dan kemukakan anggaran kos.' },
        { oleh: 'jessica', jenis: 'selesai', hari: -8, jam: '16:10', isi: 'Lawatan tapak telah dibuat pada minggu lalu. Anggaran kos RM18,500 telah dikemukakan kepada JPN dan peruntukan diluluskan. Sekolah telah dimaklumkan.' },
      ] },
    { pt: 'norliza', no_rujukan: 'BBP.DLT.300-4/2 (17)', tarikh: -15, terima: [-14, '08:40'], pengirim_jenis: 'Agensi Luar', pengirim: 'Balai Bomba dan Penyelamat Dalat',
      tajuk: 'Pelaksanaan Latihan Kebakaran dan Pemindahan Murid di Sekolah Daerah Dalat', sektor: ['SPbM'], keutamaan: 'sangat_segera', tutup: -3, keselamatan: 'terbuka', kod_fail: 'PPD.DLT.600-5/1',
      pdf: { kepala: 'BALAI BOMBA DAN PENYELAMAT DALAT', alamat: 'Jalan Oya, 96300 Dalat, Sarawak', penandatangan: '(NAMA PEGAWAI CONTOH)', jawatan_penandatangan: 'Ketua Balai', perenggan: ['Dengan hormatnya perkara di atas dirujuk.', 'Pihak balai bercadang melaksanakan latihan kebakaran dan pemindahan murid di semua sekolah dalam daerah Dalat.', 'Pihak PPD dipohon menyelaraskan jadual pelaksanaan bersama pihak sekolah dan mengemukakan jadual kepada balai ini.'] },
      minit: [
        { oleh: 'karim', jenis: 'minit', hari: -13, jam: '11:15', kepada: ['hafiz'], tag: ['UTS', 'BINCANG'], isi: 'Ketua Sektor Pembangunan Murid, sila selaraskan jadual bersama Balai Bomba dan bincang dengan saya sebelum dimuktamadkan.' },
      ] },
    { pt: 'norliza', no_rujukan: 'JPNSW.800-2/3/1 Jld.4 (6)', tarikh: -4, terima: [-3, '10:02'], pengirim_jenis: 'JPN', pengirim: 'Jabatan Pendidikan Negeri Sarawak',
      tajuk: 'Senarai Calon Pemangkuan Jawatan Guru Besar Gred DG48 Daerah Dalat', sektor: ['SP'], keutamaan: 'segera', tutup: 10, keselamatan: 'sulit', kod_fail: 'PPD.DLT.800-2/1',
      pdf: { ...JPN, perenggan: ['Dengan hormatnya perkara di atas dirujuk.', 'Jabatan ini memohon pihak PPD mengemukakan pengesahan maklumat calon pemangkuan jawatan Guru Besar Gred DG48 bagi daerah Dalat.', 'Maklumat ini adalah SULIT dan hendaklah dikendalikan mengikut Arahan Keselamatan.'] },
      minit: [
        { oleh: 'karim', jenis: 'minit', hari: -2, jam: '15:30', kepada: ['lim'], tag: ['UT'], isi: 'TPPD Pengurusan, sila sahkan maklumat calon dan kemukakan kepada JPN. Kendalikan secara SULIT.' },
      ] },
    { pt: 'faizal', no_rujukan: 'PDD.600-1/2 (33)', tarikh: -1, terima: [0, '08:30'], pengirim_jenis: 'Agensi Luar', pengirim: 'Pejabat Daerah Dalat',
      tajuk: 'Jemputan Mesyuarat Jawatankuasa Pembangunan dan Keselamatan Daerah Dalat Bil. 1/2027', sektor: ['SP', 'SPr'], keutamaan: 'segera', tutup: 5, keselamatan: 'terbuka', kod_fail: 'PPD.DLT.100-2/3',
      pdf: { kepala: 'PEJABAT DAERAH DALAT', alamat: 'Kompleks Pentadbiran Kerajaan, 96300 Dalat, Sarawak', penandatangan: '(NAMA PEGAWAI CONTOH)', jawatan_penandatangan: 'b.p. Pegawai Daerah Dalat', perenggan: ['Dengan hormatnya perkara di atas dirujuk.', 'Tuan/Puan dijemput menghadiri Mesyuarat Jawatankuasa Pembangunan dan Keselamatan Daerah Dalat Bil. 1/2027.', 'Sila sahkan kehadiran dan kemukakan laporan ringkas status projek pendidikan di daerah ini.'] },
      minit: [] },
  ];

  const tahun = Number(hariIni().slice(0, 4));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let bil = (await client.query('SELECT COALESCE(MAX(bil),0) AS b FROM eminit_surat WHERE tahun = $1', [tahun])).rows[0].b;
    for (const s of surat) {
      bil += 1;
      const pt = P[s.pt];
      const tarikhSurat = hari(s.tarikh);
      const { rows } = await client.query(`INSERT INTO eminit_surat (no_siri, tahun, bil, no_rujukan, rujukan_norm, tarikh_surat,
          diterima_at, pengirim_jenis, pengirim, tajuk, sektor, keutamaan, tarikh_tutup, keselamatan, kod_fail, didaftar_oleh, didaftar_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$7) ON CONFLICT (rujukan_norm) DO NOTHING RETURNING id`,
        [`PPD/${tahun}/${String(bil).padStart(4, '0')}`, tahun, bil, s.no_rujukan, normRujukan(s.no_rujukan), tarikhSurat,
          masa(s.terima[0], s.terima[1]), s.pengirim_jenis, s.pengirim, s.tajuk, s.sektor, s.keutamaan, hari(s.tutup), s.keselamatan, s.kod_fail, pt.email]);
      if (!rows[0]) { bil -= 1; continue; }
      const id = rows[0].id;
      const pdf = await pdfSurat({ ...s.pdf, no_rujukan: s.no_rujukan, tarikh_teks: tarikhTeks(tarikhSurat), tajuk: s.tajuk, keselamatan: s.keselamatan });
      await client.query('INSERT INTO eminit_lampiran (surat_id, nama_fail, mime, saiz, data, oleh, at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [id, `Imbasan ${s.no_rujukan.replace(/[\\/:*?"<>|]/g, '-')}.pdf`, 'application/pdf', pdf.length, pdf, pt.email, masa(s.terima[0], s.terima[1])]);
      await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, isi, at)
        VALUES ($1,'daftar',$2,$3,$4,'',$5)`, [id, pt.email, pt.nama, pt.jawatan, masa(s.terima[0], s.terima[1])]);
      for (const m of s.minit) {
        const o = P[m.oleh];
        const kepada = (m.kepada || []).map(k => P[k].email);
        const tag = m.tag || [];
        const r = await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, kepada, tag, isi, at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [id, m.jenis, o.email, o.nama, o.jawatan, kepada, tag, m.isi, masa(m.hari, m.jam)]);
        const perlu = tag.some(t => TAG_TINDAKAN.includes(t));
        for (const e of kepada) {
          await client.query(`INSERT INTO eminit_tugasan (surat_id, email, minit_id, perlu_tindakan, status) VALUES ($1,$2,$3,$4,$5)
            ON CONFLICT (surat_id, email) DO UPDATE SET minit_id = EXCLUDED.minit_id, perlu_tindakan = EXCLUDED.perlu_tindakan, status = EXCLUDED.status`,
            [id, e, r.rows[0].id, perlu, perlu ? 'dalam_tindakan' : 'makluman']);
        }
        if (m.jenis === 'selesai') {
          await client.query(`UPDATE eminit_tugasan SET status = 'selesai', selesai_at = $3 WHERE surat_id = $1 AND email = $2`, [id, o.email, masa(m.hari, m.jam)]);
        }
      }
      await kemasStatusSurat(client, id);
      if (s.minit.some(m => m.jenis === 'selesai')) {
        const akhir = s.minit[s.minit.length - 1];
        await client.query('UPDATE eminit_surat SET selesai_at = $2 WHERE id = $1', [id, masa(akhir.hari, akhir.jam)]);
      }
    }
    await client.query('COMMIT');
    console.log('[eminit] Data demo dimasukkan.');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

// Jana banyak surat contoh untuk melihat paparan dengan rekod yang banyak (demo sahaja)
async function tambahBanyakDemo(pool, bilangan) {
  const d = DEMO_DOMAIN;
  const pengirim = [['JPN', 'Jabatan Pendidikan Negeri Sarawak', 'JPNSW'], ['KPM', 'Kementerian Pendidikan Malaysia', 'KPM'],
    ['Sekolah', 'SMK Dalat', 'SMKD'], ['Sekolah', 'SK St. Bernard, Dalat', 'SKSB'], ['Agensi Luar', 'Pejabat Daerah Dalat', 'PDD'],
    ['Agensi Luar', 'Majlis Daerah Dalat', 'MDD'], ['Agensi Luar', 'Jabatan Kesihatan Bahagian Mukah', 'JKBM']];
  const perkara = ['Mesyuarat Penyelarasan', 'Program Pemantapan', 'Bengkel Pengurusan', 'Pelaksanaan Pentaksiran', 'Pengurusan Data',
    'Kursus Kepimpinan', 'Lawatan Pemantauan', 'Taklimat Pelaksanaan', 'Permohonan Peruntukan', 'Laporan Prestasi'];
  const bidang = ['Kurikulum Tahap 1', 'Kokurikulum Sekolah Rendah', 'Sukan Sekolah-Sekolah', 'Disiplin Murid', 'ICT dan Pendigitalan',
    'Kewangan Sekolah', 'Pendidikan Khas', 'Bimbingan dan Kaunseling', 'Keselamatan Murid', 'Infrastruktur Sekolah'];
  const sektor = ['SPS', 'SPb', 'SPbM', 'SPr', 'SP', 'SPP', 'SPsK', 'PTIS'];
  const pegawai = ['rosnah', 'lim', 'jessica', 'hafiz'].map(x => x + d);
  const ppd = (await pool.query('SELECT * FROM eminit_pengguna WHERE email = $1', ['karim' + d])).rows[0];
  const pts = (await pool.query(`SELECT * FROM eminit_pengguna WHERE peranan = 'pt' AND email LIKE $1`, ['%' + d])).rows;
  if (!ppd || !pts.length) throw new Ralat(400, 'Data demo asas tiada. Set semula data demo dahulu.');
  const pdf = await pdfSurat({ kepala: 'SURAT CONTOH UJIAN', alamat: 'Dijana automatik untuk ujian paparan', penandatangan: '(CONTOH)', jawatan_penandatangan: 'Pegawai Contoh',
    perenggan: ['Surat ini dijana automatik untuk menguji paparan e-Minit dengan rekod yang banyak.'], no_rujukan: 'UJIAN', tarikh_teks: '-', tajuk: 'Surat contoh', keselamatan: 'terbuka' });
  const pilih = (a, i) => a[i % a.length];
  const hari = n => { const t = new Date(hariIni() + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const tahun = Number(hariIni().slice(0, 4));
  const client = await pool.connect();
  let ditambah = 0;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7300101)');
    let bil = (await client.query('SELECT COALESCE(MAX(bil),0) AS b FROM eminit_surat WHERE tahun = $1', [tahun])).rows[0].b;
    const asas = Number((await client.query('SELECT COUNT(*) AS n FROM eminit_surat')).rows[0].n);
    for (let i = 0; i < bilangan; i++) {
      const k = asas + i;
      const [jenis, nama, kod] = pilih(pengirim, k);
      const lalu = (k * 7) % 45;
      const keutamaan = k % 5 === 0 ? 'sangat_segera' : k % 3 === 0 ? 'segera' : 'biasa';
      const pt = pilih(pts, k);
      const noRuj = `${kod}.${100 + (k % 9) * 100}-${1 + (k % 4)}/${1 + (k % 7)} (${200 + k})`;
      bil += 1;
      const { rows } = await client.query(`INSERT INTO eminit_surat (no_siri, tahun, bil, no_rujukan, rujukan_norm, tarikh_surat, diterima_at,
          pengirim_jenis, pengirim, tajuk, sektor, keutamaan, tarikh_tutup, keselamatan, didaftar_oleh, didaftar_at)
        VALUES ($1,$2,$3,$4,$5,$6,($7 || 'T09:00:00+08')::timestamptz,$8,$9,$10,$11,$12,$13,'terbuka',$14,($7 || 'T09:00:00+08')::timestamptz)
        ON CONFLICT (rujukan_norm) DO NOTHING RETURNING id`,
        [`PPD/${tahun}/${String(bil).padStart(4, '0')}`, tahun, bil, noRuj, normRujukan(noRuj), hari(-lalu - 1), hari(-lalu), jenis, nama,
          `${pilih(perkara, k)} ${pilih(bidang, k * 3)} Daerah Dalat Tahun ${tahun + 1}`, [pilih(sektor, k), pilih(sektor, k + 3)].filter((v, j, a) => a.indexOf(v) === j),
          keutamaan, hari(-lalu + 14), pt.email]);
      if (!rows[0]) { bil -= 1; continue; }
      const id = rows[0].id;
      ditambah += 1;
      await client.query('INSERT INTO eminit_lampiran (surat_id, nama_fail, mime, saiz, data, oleh) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, 'Imbasan surat contoh.pdf', 'application/pdf', pdf.length, pdf, pt.email]);
      await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, at)
        VALUES ($1,'daftar',$2,$3,$4,($5 || 'T09:00:00+08')::timestamptz)`, [id, pt.email, pt.nama, pt.jawatan, hari(-lalu)]);
      if (k % 4 !== 0) { // kira-kira 3/4 telah diminit
        const kepada = pilih(pegawai, k);
        const r = await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, kepada, tag, isi, at)
          VALUES ($1,'minit',$2,$3,$4,$5,$6,'Sila ambil tindakan sewajarnya.',($7 || 'T11:00:00+08')::timestamptz) RETURNING id`,
          [id, ppd.email, ppd.nama, ppd.jawatan, [kepada], ['UT'], hari(-lalu)]);
        const selesai = k % 3 === 1;
        await client.query(`INSERT INTO eminit_tugasan (surat_id, email, minit_id, perlu_tindakan, status, selesai_at) VALUES ($1,$2,$3,TRUE,$4,$5)`,
          [id, kepada, r.rows[0].id, selesai ? 'selesai' : 'dalam_tindakan', selesai ? new Date() : null]);
        if (selesai) {
          const o = (await client.query('SELECT * FROM eminit_pengguna WHERE email = $1', [kepada])).rows[0];
          await client.query(`INSERT INTO eminit_minit (surat_id, jenis, daripada, daripada_nama, daripada_jawatan, isi) VALUES ($1,'selesai',$2,$3,$4,'Tindakan telah diambil.')`,
            [id, o.email, o.nama, o.jawatan]);
        }
        await kemasStatusSurat(client, id);
      }
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  return ditambah;
}

module.exports = { initEminit, handleEminit, normRujukan, DEMO };
