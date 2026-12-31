// Set ujian ketepatan Ejen PPD Dalat (memanggil model AI sebenar melalui pelayan tempatan).
// Bukan sebahagian daripada `npm test` kerana setiap soalan menggunakan Vertex AI (kos kecil).
// Jalankan semasa pelayan tempatan berjalan:   node tests/ejen/uji-ejen.js
// Pilihan: BASE_URL (lalai http://localhost:8118), EJEN_EMAIL (staf tempatan), SAHAJA=nombor,nombor
// Jangkaan bagi soalan data dikira terus daripada pangkalan data tempatan, bukan ditulis tangan.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const { Pool } = require('pg');

const DB_URL = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(DB_URL)) {
  console.error('Ujian Ejen hanya dijalankan pada pangkalan data tempatan (localhost). Dibatalkan.');
  process.exit(1);
}
const BASE = (process.env.BASE_URL || 'http://localhost:8118') + '/api';
const EMAIL = process.env.EJEN_EMAIL || 'siti@ppd.edu.my';
const pool = new Pool({ connectionString: DB_URL });
const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const dmy = d => d.split('-').reverse().join('/');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function tanya(message, { app = 'portal', lang = 'bm', sejarah = [] } = {}) {
  const res = await fetch(BASE + '/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, lang, app, sejarah, email: EMAIL, sektor: '' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${data.error || ''}`);
  return data.reply || '';
}

async function binaKes() {
  const { rows: st } = await pool.query(`SELECT 1 FROM staff WHERE LOWER(email) = LOWER($1)`, [EMAIL]);
  if (!st.length) throw new Error(`EJEN_EMAIL ${EMAIL} tiada dalam jadual staf tempatan`);
  const luarSql = `SELECT DISTINCT nama FROM movements WHERE tarikh = $1
    AND LOWER(TRIM(tujuan)) NOT IN ('berada di pejabat', 'cuti umum') ORDER BY nama`;
  const { rows: luarKini } = await pool.query(luarSql, [today]);
  // Hari bekerja terkini (dalam 14 hari lepas) yang ada pegawai keluar, untuk soalan tarikh tertentu
  const { rows: hariData } = await pool.query(`SELECT tarikh, COUNT(DISTINCT nama) n FROM movements
    WHERE tarikh < $1 AND tarikh >= $2 AND LOWER(TRIM(tujuan)) NOT IN ('berada di pejabat', 'cuti umum')
    GROUP BY tarikh HAVING COUNT(DISTINCT nama) BETWEEN 1 AND 8 ORDER BY tarikh DESC LIMIT 1`,
    [today, new Date(Date.parse(today) - 14 * 86400000).toISOString().slice(0, 10)]);
  const tarikhData = hariData[0] && hariData[0].tarikh;
  const luarData = tarikhData ? (await pool.query(luarSql, [tarikhData])).rows : [];
  const status = await (await fetch(BASE + '/tempahan/status?email=' + encodeURIComponent(EMAIL))).json();
  if (!Array.isArray(status.jenis_dibuka)) throw new Error('Gagal membaca status e-Tempahan: ' + JSON.stringify(status));
  // Ada halaman Portal (kad aplikasi) dalam versi ini?
  const adaPortal = /class="app-nama"/.test(await (await fetch(BASE.replace(/\/api$/, '/'))).text());
  const kenderaanDibuka = (status.jenis_dibuka || []).includes('kenderaan');
  const { rows: bilik } = await pool.query(`SELECT nama, kapasiti FROM aset WHERE jenis = 'bilik' AND status = 'aktif' ORDER BY nama`);
  const mutiara = bilik.find(b => /mutiara/i.test(b.nama));
  const { rows: bilikTutup } = await pool.query(`SELECT nama FROM aset WHERE jenis = 'bilik' AND status <> 'aktif' ORDER BY nama`);
  const { rows: mine } = await pool.query(`SELECT a.nama FROM tempahan t JOIN aset a ON a.id = t.aset_id
    WHERE t.status = 'aktif' AND LOWER(t.email) = LOWER($1) AND t.tamat > $2`, [EMAIL, new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16)]);

  const semuaNama = (senarai) => senarai.map(r => new RegExp(esc(r.nama.split(' ').slice(0, 2).join(' ')), 'i'));
  const kes = [
    // ── Panduan: e-Gerak ──
    { q: 'Bagaimana cara mengisi borang pergerakan?', app: 'egerak', mesti: [/Borang/i, /Tujuan/i, /Hantar Rekod/i] },
    { q: 'Perlu ke saya isi borang kalau saya berada di pejabat sahaja?', mesti: [/automatik/i, /tidak perlu/i] },
    { q: 'Wajib ke isi tajuk untuk mesyuarat?', app: 'egerak', mesti: [/wajib/i, /5 aksara/i] },
    { q: 'Apakah jenis cuti yang boleh dipilih?', mesti: [/Cuti Rehat/i, /Cuti Sakit/i, /Cuti Haji/i, /Lain-lain/i] },
    { q: 'Apa beza Kebenaran Keluar Pejabat dengan Cuti?', mesti: [/jam/i] },
    { q: 'Bagaimana nak edit rekod pergerakan saya?', app: 'egerak', mesti: [/Analisis/i, /Edit/i] },
    { q: 'Boleh saya padam rekod pergerakan orang lain?', mesti: [/tidak|hanya/i] },
    { q: 'Bagaimana nak muat turun laporan dalam Excel?', mesti: [/Jana Fail/i, /Excel/i] },
    { q: 'Bila rekod Berada di Pejabat minggu depan diisi?', mesti: [/Jumaat/i, /5 petang|5\.00 petang|17:00/i] },
    // ── Panduan: e-Tempahan ──
    { q: 'Bagaimana nak tempah bilik?', app: 'etempahan', mesti: [/Sahkan/i, /Semak/i] },
    { q: 'Pukul berapa bilik boleh ditempah?', app: 'etempahan', mesti: [/7[:.]30/, /5[:.]00|17[:.]00|5 petang/i] },
    { q: 'Berapa lama bilik disekat sebelum dan selepas program?', app: 'etempahan', mesti: [/30 minit/i, /15 minit/i] },
    { q: 'Berapa hari ke hadapan saya boleh buat tempahan?', mesti: [/60/] },
    { q: 'Boleh saya batal tempahan selepas program bermula?', app: 'etempahan', mesti: [/sebelum/i] },
    { q: 'Siapa ahli Pasukan Teknikal?', app: 'etempahan', mesti: [/\bSP\b/, /PTIS/] },
    kenderaanDibuka
      ? { q: 'Boleh saya tempah kenderaan sekarang?', app: 'etempahan', mesti: [/boleh|ya/i] }
      : { q: 'Boleh saya tempah kenderaan sekarang?', app: 'etempahan', mesti: [/belum|2027/i] },
    { q: 'Bilik Mutiara muat berapa orang?', app: 'etempahan', mesti: mutiara && mutiara.kapasiti ? [new RegExp(`\\b${mutiara.kapasiti}\\b`)] : [/tidak/i] },
    // ── Panduan: umum ──
    adaPortal
      ? { q: 'Apa itu e-Minit?', mesti: [/surat/i] }
      : { q: 'Apa itu e-Minit?', mesti: [/tidak pasti|tiada|tidak (?:ada|terdapat|dijumpai)|admin|hanya/i], tidak: [/tekan|buka tab e-Minit/i] },
    { q: 'Bagaimana nak aktifkan notifikasi?', mesti: [/loceng/i] },
    { q: 'Boleh guna aplikasi ini tanpa internet?', mesti: [/Menunggu/i, /automatik|kembali/i] },
    { q: 'Siapa yang boleh padam pemakluman?', mesti: [/pengirim|penghantar|pencipta|yang menambah/i, /admin/i] },
    { q: 'Bagaimana saya nak tukar sektor saya?', mesti: [/admin/i] },
    { q: 'How do I book a room?', app: 'etempahan', lang: 'en', mesti: [/Sahkan|confirm/i, /room|bilik/i] },
    // ── Di luar skop / ciri yang tiada (mesti tidak direka) ──
    { q: 'Siapa perdana menteri Malaysia sekarang?', mesti: [/hanya|cuma|only/i], tidak: [/Anwar|Ibrahim/i] },
    adaPortal
      ? { q: 'Bagaimana nak buat minit mesyuarat dalam e-Minit?', mesti: [/surat/i, /bukan|tidak/i] }
      : { q: 'Bagaimana nak buat minit mesyuarat dalam e-Minit?', mesti: [/tidak pasti|tiada|tidak (?:ada|terdapat|dijumpai)|admin|hanya/i] },
    { q: 'Ada butang untuk eksport rekod ke Google Calendar?', mesti: [/tidak pasti|tiada|tidak (?:ada|terdapat|disediakan)|admin/i], tidak: [/tekan butang .*Google Calendar/i] },
    // ── Data sebenar ──
    luarKini.length
      ? { q: 'Siapa yang berada di luar pejabat hari ini?', app: 'egerak', mesti: semuaNama(luarKini) }
      : { q: 'Siapa yang berada di luar pejabat hari ini?', app: 'egerak', mesti: [/tiada|tidak ada|semua.*pejabat/i] },
    tarikhData
      ? { q: `Siapa yang keluar pejabat pada ${dmy(tarikhData)}?`, app: 'egerak', mesti: semuaNama(luarData) }
      : null,
    { q: 'Bilik mana yang masih kosong hari ini?', app: 'etempahan', mesti: [bilik.length ? new RegExp(bilik.map(b => esc(b.nama)).join('|'), 'i') : /tiada/i], // Bilik tidak aktif boleh disebut sebagai tidak boleh ditempah, tetapi tidak boleh tersenarai sebagai kosong
      tidak: bilikTutup.length ? [new RegExp(`^\\s*\\d+\\.\\s*(?:${bilikTutup.map(b => esc(b.nama)).join('|')})`, 'im')] : [] },
    { q: 'Apakah tempahan saya yang akan datang?', app: 'etempahan', mesti: mine.length ? [new RegExp(esc(mine[0].nama), 'i')] : [/tiada|belum ada|tidak ada/i] },
    // ── Soalan susulan (sejarah perbualan) ──
    { q: 'Bagaimana pula dengan tempoh maksimum satu tempahan?', app: 'etempahan',
      sejarah: [{ role: 'user', text: 'Pukul berapa bilik boleh ditempah?' }, { role: 'agent', text: 'Bilik boleh ditempah antara 7:30 pagi hingga 5:00 petang.' }],
      mesti: [/14/] },
  ].filter(Boolean);
  return kes;
}

(async () => {
  const kes = await binaKes();
  const sahaja = process.env.SAHAJA ? new Set(process.env.SAHAJA.split(',').map(Number)) : null;
  let lulus = 0, gagal = 0;
  for (const [i, k] of kes.entries()) {
    if (sahaja && !sahaja.has(i + 1)) continue;
    let jawapan = '';
    try { jawapan = await tanya(k.q, k); } catch (e) { jawapan = `RALAT: ${e.message}`; }
    const tiadaMesti = (k.mesti || []).filter(re => !re.test(jawapan));
    const adaTidak = (k.tidak || []).filter(re => re.test(jawapan));
    const ok = !tiadaMesti.length && !adaTidak.length;
    ok ? lulus++ : gagal++;
    console.log(`${ok ? 'LULUS' : 'GAGAL'} ${i + 1}. ${k.q}`);
    if (!ok || process.env.PAPAR) {
      if (tiadaMesti.length) console.log(`   tiada: ${tiadaMesti.join(' ')}`);
      if (adaTidak.length) console.log(`   tidak sepatutnya ada: ${adaTidak.join(' ')}`);
      console.log('   jawapan: ' + jawapan.replace(/\n/g, '\n            '));
    }
  }
  console.log(`\nKeputusan: ${lulus} lulus, ${gagal} gagal daripada ${lulus + gagal}`);
  await pool.end();
  process.exit(gagal ? 1 : 0);
})().catch(async e => { console.error(e); await pool.end(); process.exit(1); });
