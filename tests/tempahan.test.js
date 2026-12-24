// Ujian e-Tempahan. Perlu pelayan tempatan berjalan (npm start) dan DATABASE_URL tempatan.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const DB_URL = process.env.DATABASE_URL || '';
if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(DB_URL)) {
  console.error('Ujian hanya boleh dijalankan pada pangkalan data tempatan (localhost). Dibatalkan.');
  process.exit(1);
}

const ORIGIN = process.env.BASE_URL || 'http://localhost:8118';
const BASE = ORIGIN + '/api';
const pool = new Pool({ connectionString: DB_URL });
const A = { email: 'tp.satu@egerak.test', nama: 'UJIAN TEMPAHAN SATU', sektor: 'SPr' };
const B = { email: 'tp.dua@egerak.test', nama: 'UJIAN TEMPAHAN DUA', sektor: 'SPb' };
const C = { email: 'tp.tiga@egerak.test', nama: 'UJIAN TEKNIKAL TIGA', sektor: 'PTIS' };
const TEST_IP = '192.0.2.20';

const shift = (ds, n) => { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const D1 = shift(today, 3);
const D2 = shift(today, 4);

async function call(method, p, { body, headers = {} } = {}) {
  const res = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}
const as = who => ({
  book: b => call('POST', '/tempahan', { body: { email: who.email, ...b } }),
  semak: b => call('POST', '/tempahan/semak', { body: { email: who.email, ...b } }),
  patch: (id, b) => call('PATCH', `/tempahan/${id}?email=${encodeURIComponent(who.email)}`, { body: b }),
  batal: (id, sebab = 'Program tidak jadi dijalankan') => call('POST', `/tempahan/${id}/batal?email=${encodeURIComponent(who.email)}`, { body: { sebab } }),
  week: () => call('GET', `/tempahan?from=${D1}&to=${D2}&email=${encodeURIComponent(who.email)}`),
  mine: () => call('GET', `/tempahan/saya?email=${encodeURIComponent(who.email)}`),
});

let H, van, hilux, bilik, bilikA, bilikB;
let open = false;        // kenderaan dibuka (TEMPAHAN_DIBUKA=1)
let bilikOpen = false;   // bilik dibuka (lalai)
let anyOpen = false;
// Ujian kenderaan hanya berjalan apabila pelayan dimulakan dengan TEMPAHAN_DIBUKA=1
const openTest = (name, fn) => test(name, async t => {
  if (!open) { t.skip('e-Tempahan ditutup (TEMPAHAN_DIBUKA tidak ditetapkan)'); return; }
  await fn(t);
});
async function cleanup() {
  await pool.query(`DELETE FROM tempahan WHERE email = ANY($1) OR aset_id IN (SELECT id FROM aset WHERE nama LIKE 'UJIAN-TP %')`, [[A.email, B.email, C.email]]);
  await pool.query(`DELETE FROM aset WHERE nama LIKE 'UJIAN-TP %'`);
  await pool.query(`DELETE FROM tempahan_sejarah WHERE tempahan_id NOT IN (SELECT id FROM tempahan)`).catch(() => {});
  await pool.query(`DELETE FROM penutupan_bilik WHERE sebab LIKE '%Ujian%'`).catch(() => {});
  await pool.query(`DELETE FROM pasukan_teknikal WHERE email = $1`, [C.email]);
  await pool.query(`DELETE FROM movements WHERE submittedby = ANY($1) OR (submittedby = 'system' AND nama = ANY($2))`, [[A.email, B.email, C.email], [A.nama, B.nama, C.nama]]);
  await pool.query(`DELETE FROM staff WHERE email = ANY($1)`, [[A.email, B.email, C.email]]);
  await pool.query(`DELETE FROM admin_login_attempts WHERE ip = $1`, [TEST_IP]);
}

before(async () => {
  await cleanup();
  for (const s of [A, B, C]) {
    await pool.query(`INSERT INTO staff (email, nama, jawatan, addedat, sektor) VALUES ($1,$2,'Ujian',$3,$4)`,
      [s.email, s.nama, new Date().toISOString(), s.sektor]);
  }
  const r = await call('POST', '/admin/verify', { body: { pin: process.env.ADMIN_PIN }, headers: { 'X-Forwarded-For': TEST_IP } });
  assert.ok(r.data && r.data.token, 'admin login failed');
  H = { 'X-Admin-Token': r.data.token };
  for (const a of [
    { jenis: 'kenderaan', nama: 'UJIAN-TP Van', kapasiti: 10 },
    { jenis: 'kenderaan', nama: 'UJIAN-TP Hilux', kapasiti: 4 },
    { jenis: 'bilik', nama: 'UJIAN-TP Bilik', kapasiti: 20 },
    { jenis: 'bilik', nama: 'UJIAN-TP Bilik A', kapasiti: 40 },
    { jenis: 'bilik', nama: 'UJIAN-TP Bilik B', kapasiti: 40 },
  ]) assert.equal((await call('POST', '/admin/aset', { body: a, headers: H })).status, 201);
  const list = (await call('GET', '/admin/aset', { headers: H })).data;
  [van, hilux, bilik, bilikA, bilikB] = ['UJIAN-TP Van', 'UJIAN-TP Hilux', 'UJIAN-TP Bilik', 'UJIAN-TP Bilik A', 'UJIAN-TP Bilik B']
    .map(n => list.find(a => a.nama === n));
  const st = (await call('GET', `/tempahan/status?email=${encodeURIComponent(A.email)}`)).data;
  anyOpen = st.dibuka === true;
  open = (st.jenis_dibuka || []).includes('kenderaan');
  bilikOpen = (st.jenis_dibuka || []).includes('bilik');
  assert.equal((await call('POST', '/admin/pasukan-teknikal', { body: { email: C.email }, headers: H })).status, 201);
});

const bilikTest = (name, fn) => test(name, async t => {
  if (!bilikOpen) { t.skip('Tempahan bilik ditutup'); return; }
  await fn(t);
});
const ROOM = { mod_program: 'bersemuka', penumpang: 10, perlu_teknikal: false, peralatan: [] };

test('vehicles stay closed to staff ("coming soon"); admin can still set up all assets', async t => {
  if (open) { t.skip('kenderaan dibuka'); return; }
  const r = await as(A).book({ aset_id: van.id, mula: `${D1}T08:00`, tamat: `${D1}T09:00`, tujuan: 'X' });
  assert.ok([400, 403].includes(r.status));
  const visible = await call('GET', `/aset?email=${encodeURIComponent(A.email)}`);
  if (visible.status === 200) assert.ok(!visible.data.some(a => a.jenis === 'kenderaan' || a.jenis === 'bot'), 'staff must not see vehicles');
  assert.equal((await call('GET', '/admin/aset', { headers: H })).status, 200);
});

// --- Tempahan bilik & Pasukan Teknikal ---
bilikTest('a room booking needs programme mode, participants and the technical-help answer', async () => {
  const base = { aset_id: bilikA.id, mula: `${D1}T09:00`, tamat: `${D1}T11:00`, tujuan: 'Mesyuarat Ujian' };
  assert.equal((await as(A).book({ ...base, penumpang: 10, perlu_teknikal: false })).status, 400, 'mod required');
  assert.equal((await as(A).book({ ...base, mod_program: 'hybrid', perlu_teknikal: false })).status, 400, 'peserta required');
  assert.equal((await as(A).book({ ...base, ...ROOM, perlu_teknikal: true, bantuan_teknikal: '', pegawai_teknikal: C.email })).status, 400, 'bantuan required');
  assert.equal((await as(A).book({ ...base, ...ROOM, perlu_teknikal: true, bantuan_teknikal: 'Zoom', pegawai_teknikal: B.email })).status, 400, 'officer must be in the team');
  assert.equal((await as(A).book({ ...base, ...ROOM, peralatan: ['Kapal Terbang'] })).status, 400, 'unknown equipment');
  assert.equal((await as(A).book({ ...base, ...ROOM, perlu_teknikal: true, bantuan_teknikal: 'Zoom', pegawai_teknikal: C.email, ruj_memo: '<script>' })).status, 400, 'bad reference characters');
});

bilikTest('one technical officer can only serve one programme at a time', async () => {
  const a = await as(A).book({ aset_id: bilikA.id, mula: `${D1}T09:00`, tamat: `${D1}T11:00`, tujuan: 'Mesyuarat A', ...ROOM,
    mod_program: 'hybrid', peralatan: ['Projektor LCD & Skrin', 'Kamera / Webcam (untuk Hybrid)'], peralatan_lain: 'Pointer',
    perlu_teknikal: true, bantuan_teknikal: 'Siaran Zoom', pegawai_teknikal: C.email, ruj_memo: 'PPD.DLT.100-1/2/3 (12)' });
  assert.equal(a.status, 201);
  assert.equal((await pool.query('SELECT ruj_memo FROM tempahan WHERE id = $1', [a.data.id])).rows[0].ruj_memo, 'PPD.DLT.100-1/2/3 (12)');
  // Memo e-mel (format KPM) dihantar kepada pegawai teknikal — alamat .test hanya dilog, tetapi ditanda dihantar
  let memo = null;
  for (let i = 0; i < 20 && !memo; i++) {
    memo = (await pool.query('SELECT memo_dihantar_at FROM tempahan WHERE id = $1', [a.data.id])).rows[0].memo_dihantar_at;
    if (!memo) await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(memo, 'memo should be marked as sent to the technical officer');
  // Pemakluman tugasan hanya kelihatan kepada pegawai teknikal yang ditugaskan
  const mineC = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(C.email)}`)).data;
  assert.ok(mineC.some(t => t.id === a.data.id && t.tujuan === 'Mesyuarat A'), 'officer sees the assignment');
  assert.ok(!('pegawai_teknikal' in mineC[0]), 'no e-mail leaked');
  for (const other of [A, B]) {
    const l = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(other.email)}`)).data;
    assert.ok(!l.some(t => t.id === a.data.id), 'others must not see it');
  }
  const clash = await as(B).book({ aset_id: bilikB.id, mula: `${D1}T10:00`, tamat: `${D1}T12:00`, tujuan: 'Bengkel B', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
  assert.equal(clash.status, 409);
  assert.equal(clash.data.bilik_tersedia, true, 'the room itself is free');
  assert.equal(clash.data.teknikal_bertindih[0].tujuan, 'Mesyuarat A');
  const avail = (await call('GET', `/tempahan/teknikal?email=${encodeURIComponent(B.email)}&mula=${D1}T10:00&tamat=${D1}T12:00`)).data;
  assert.equal(avail.find(p => p.email === C.email).tersedia, false);
  const after = (await call('GET', `/tempahan/teknikal?email=${encodeURIComponent(B.email)}&mula=${D1}T11:00&tamat=${D1}T12:00`)).data;
  assert.equal(after.find(p => p.email === C.email).tersedia, true, 'free right after the first programme');
  const noTech = await as(B).book({ aset_id: bilikB.id, mula: `${D1}T10:00`, tamat: `${D1}T12:00`, tujuan: 'Bengkel B', ...ROOM });
  assert.equal(noTech.status, 201);
});

bilikTest('room list shows programme details and officer name, never e-mails', async () => {
  const rows = (await as(B).week()).data.filter(t => t.aset_id === bilikA.id);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.pegawai_teknikal_nama, C.nama);
  assert.deepEqual(r.peralatan, ['Projektor LCD & Skrin', 'Kamera / Webcam (untuk Hybrid)']);
  assert.equal(r.mod_program, 'hybrid');
  assert.ok(!('email' in r) && !('pegawai_teknikal' in r));
});

bilikTest('coordinator (admin) changes the officer only when free, and can cancel', async () => {
  const list = (await call('GET', `/admin/tempahan?from=${D1}&to=${D1}`, { headers: H })).data;
  const bRow = list.find(t => t.aset_id === bilikB.id && t.status === 'aktif');
  const busy = await call('PATCH', `/admin/tempahan/${bRow.id}/teknikal`, { headers: H, body: { pegawai_teknikal: C.email } });
  assert.equal(busy.status, 409);
  const aRow = list.find(t => t.aset_id === bilikA.id && t.status === 'aktif');
  assert.equal((await call('PATCH', `/admin/tempahan/${aRow.id}/teknikal`, { headers: H, body: { pegawai_teknikal: '' } })).status, 200);
  assert.equal((await call('PATCH', `/admin/tempahan/${bRow.id}/teknikal`, { headers: H, body: { pegawai_teknikal: C.email } })).status, 200, 'now free');
  assert.equal((await call('POST', `/admin/tempahan/${aRow.id}/batal`, { headers: H, body: { sebab: 'Program ditangguhkan' } })).status, 200);
  const { rows } = await pool.query('SELECT status FROM tempahan WHERE id = $1', [aRow.id]);
  assert.equal(rows[0].status, 'dibatalkan', 'cancelled, not deleted');
});

after(async () => {
  await call('POST', '/admin/logout', { headers: H });
  await cleanup();
  await pool.end();
});

openTest('booking a free slot is confirmed immediately', async () => {
  const r = await as(A).book({ aset_id: van.id, mula: `${D1}T08:00`, tamat: `${D1}T17:00`, tujuan: 'Lawatan sekolah', destinasi: 'Mukah', penumpang: 4 });
  assert.equal(r.status, 201);
  assert.ok(r.data.id);
});

openTest('overlapping booking is refused with alternatives', async () => {
  const r = await as(B).book({ aset_id: van.id, mula: `${D1}T10:00`, tamat: `${D1}T12:00`, tujuan: 'Mesyuarat' });
  assert.equal(r.status, 409);
  assert.equal(r.data.conflict, true);
  assert.equal(r.data.bertindih[0].nama, A.nama);
  assert.ok(r.data.cadangan.aset_lain.some(a => a.id === hilux.id), 'should suggest the other vehicle');
  assert.deepEqual(r.data.cadangan.slot_seterusnya, { mula: `${D1}T17:00`, tamat: `${D1}T19:00` });
});

openTest('back-to-back bookings are allowed', async () => {
  const r = await as(B).book({ aset_id: van.id, mula: `${D1}T17:00`, tamat: `${D1}T19:00`, tujuan: 'Program malam' });
  assert.equal(r.status, 201);
});

openTest('check-only endpoint reports availability without saving', async () => {
  const busy = await as(B).semak({ aset_id: van.id, mula: `${D1}T09:00`, tamat: `${D1}T10:00`, tujuan: 'X' });
  assert.equal(busy.data.tersedia, false);
  const free = await as(B).semak({ aset_id: hilux.id, mula: `${D1}T09:00`, tamat: `${D1}T10:00`, tujuan: 'X' });
  assert.equal(free.data.tersedia, true);
  assert.equal((await as(B).mine()).data.filter(t => t.aset_id === hilux.id).length, 0);
});

openTest('rules: end after start, not in the past, within 60 days, within capacity', async () => {
  const base = { aset_id: hilux.id, tujuan: 'X' };
  assert.equal((await as(A).book({ ...base, mula: `${D1}T10:00`, tamat: `${D1}T09:00` })).status, 400);
  assert.equal((await as(A).book({ ...base, mula: `${shift(today, -2)}T10:00`, tamat: `${shift(today, -2)}T11:00` })).status, 400);
  assert.equal((await as(A).book({ ...base, mula: `${shift(today, 70)}T10:00`, tamat: `${shift(today, 70)}T11:00` })).status, 400);
  assert.equal((await as(A).book({ ...base, mula: `${D2}T10:00`, tamat: `${D2}T11:00`, penumpang: 9 })).status, 400);
  assert.equal((await as(A).book({ ...base, mula: `${D2}T10:00`, tamat: `${D2}T11:00`, tujuan: '' })).status, 400);
});

openTest('calendar shows name and sector but never e-mails, and marks own bookings', async () => {
  const r = await as(B).week();
  assert.equal(r.status, 200);
  const vanRows = r.data.filter(t => t.aset_id === van.id);
  assert.equal(vanRows.length, 2);
  assert.ok(vanRows.every(t => !('email' in t)));
  assert.deepEqual(vanRows.map(t => t.milik_saya).sort(), [false, true]);
});

openTest('only the owner can change or cancel; changes re-check clashes', async () => {
  const own = (await as(A).mine()).data.find(t => t.aset_id === van.id);
  assert.equal((await as(B).batal(own.id)).status, 404);
  assert.equal((await as(B).patch(own.id, { aset_id: van.id, mula: `${D2}T08:00`, tamat: `${D2}T09:00`, tujuan: 'X' })).status, 404);

  const clash = await as(A).patch(own.id, { aset_id: van.id, mula: `${D1}T16:00`, tamat: `${D1}T18:00`, tujuan: 'X' });
  assert.equal(clash.status, 409, 'moving into B\'s 17:00 slot must clash');

  const moved = await as(A).patch(own.id, { aset_id: van.id, mula: `${D2}T08:00`, tamat: `${D2}T17:00`, tujuan: 'Lawatan sekolah', destinasi: 'Mukah' });
  assert.equal(moved.status, 200);
  assert.equal((await as(B).book({ aset_id: van.id, mula: `${D1}T09:00`, tamat: `${D1}T12:00`, tujuan: 'Kini kosong' })).status, 201);

  assert.equal((await as(A).batal(own.id)).status, 200);
  assert.equal((await as(B).book({ aset_id: van.id, mula: `${D2}T09:00`, tamat: `${D2}T10:00`, tujuan: 'Slot dibatalkan' })).status, 201);
});

openTest('asset under maintenance cannot be booked; owners are counted for notice', async () => {
  assert.equal((await as(A).book({ aset_id: bilik.id, mula: `${D2}T14:00`, tamat: `${D2}T16:00`, tujuan: 'Mesyuarat', ...ROOM })).status, 201);
  const r = await call('PATCH', `/admin/aset/${bilik.id}/status`, { body: { status: 'penyelenggaraan' }, headers: H });
  assert.equal(r.status, 200);
  assert.equal(r.data.terjejas, 1);
  assert.equal((await as(B).book({ aset_id: bilik.id, mula: `${D2}T08:00`, tamat: `${D2}T09:00`, tujuan: 'X', ...ROOM })).status, 400);
  const mine = (await as(A).mine()).data.find(t => t.aset_id === bilik.id);
  assert.equal(mine.aset_status, 'penyelenggaraan', 'booking stays, with a warning');

  await call('PATCH', `/admin/aset/${bilik.id}/status`, { body: { status: 'tidak_aktif' }, headers: H });
  const visible = (await call('GET', `/aset?email=${encodeURIComponent(A.email)}`)).data;
  assert.ok(!visible.some(a => a.id === bilik.id), 'inactive assets are hidden from staff');
});

test('booking endpoints need a staff account', async () => {
  assert.equal((await call('GET', '/aset')).status, 401);
  assert.equal((await call('POST', '/tempahan', { body: { email: 'orang.luar@contoh.com', aset_id: van.id } })).status, 401);
  assert.equal((await call('POST', '/tempahan/parse', { body: { email: A.email, message: '' } })).status, anyOpen ? 400 : 403);
});

test('server only serves the app\'s own files', async () => {
  for (const p of ['/.env', '/server/server.js', '/package.json', '/demo_akaun.txt', '/icons/../.env', '/%2e%2e/.env']) {
    assert.equal((await fetch(ORIGIN + p)).status, 404, p);
  }
  for (const p of ['/', '/index.html', '/tempahan.js', '/sw.js', '/manifest.json', '/icons/icon-192.png']) {
    assert.equal((await fetch(ORIGIN + p)).status, 200, p);
  }
});

bilikTest('technical team is limited to SP and PTIS; admin can set several sector heads', async () => {
  const notAllowed = await call('POST', '/admin/pasukan-teknikal', { headers: H, body: { email: A.email } }); // A = SPr
  assert.equal(notAllowed.status, 400);
  assert.match(notAllowed.data.error, /SP\) dan PTIS/);
  assert.equal((await call('POST', '/admin/ketua-sektor', { headers: H, body: { sektor: 'SPr', email: B.email } })).status, 400, 'only SP and PTIS');
  assert.equal((await call('POST', '/admin/ketua-sektor', { headers: H, body: { sektor: 'PTIS', email: A.email } })).status, 201);
  assert.equal((await call('POST', '/admin/ketua-sektor', { headers: H, body: { sektor: 'PTIS', email: B.email } })).status, 201);
  const heads = (await call('GET', '/admin/ketua-sektor', { headers: H })).data.find(k => k.sektor === 'PTIS').ketua.map(k => k.nama);
  assert.ok(heads.includes(A.nama) && heads.includes(B.nama), 'two heads for PTIS');
  // pegawai C (PTIS) ditugaskan: memo dicatat dengan salinan kepada kedua-dua ketua PTIS
  const r = await as(A).book({ aset_id: bilikB.id, mula: `${D2}T09:00`, tamat: `${D2}T10:00`, tujuan: 'Taklimat Ketua', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
  assert.equal(r.status, 201);
  for (const em of [A.email, B.email]) {
    assert.equal((await call('DELETE', `/admin/ketua-sektor/PTIS/${encodeURIComponent(em)}`, { headers: H })).status, 200);
  }
  const after = (await call('GET', '/admin/ketua-sektor', { headers: H })).data.find(k => k.sektor === 'PTIS').ketua;
  assert.ok(!after.some(k => [A.email, B.email].includes(k.email)), 'removed');
});

test('memo copies every sector head of the technical officer (Salinan Kepada)', () => {
  const { buildMemo } = require('../server/memo');
  const m = buildMemo('lantik', {
    t: { id: 'abc12345', tujuan: 'Mesyuarat X', mula: '2026-12-08T09:00', tamat: '2026-12-08T12:00', peralatan: [] },
    aset: { nama: 'Bilik Mutiara' }, pegawai: { nama: 'PEGAWAI PTIS', sektor: 'PTIS' },
    pemohon: { nama: 'PEMOHON', sektor: 'SPb', email: 'p@x.test' },
    ketua: [{ nama: 'KETUA PTIS', sektor: 'PTIS' }, { nama: 'KETUA DUA', sektor: 'PTIS' }],
  });
  // nama sektor / unit sahaja, sekali walaupun sektor itu ada dua ketua
  assert.ok(m.text.includes('Salinan Kepada : Pasukan Teknikal ICT Sekolah\n'));
  assert.ok(!m.html.includes('KETUA PTIS') && !m.html.includes('Ketua Pasukan Teknikal'));
  // tanpa ketua ditetapkan: tetap salinan kepada ketua sektor pegawai yang ditugaskan (bukan pemohon)
  const m2 = buildMemo('lantik', {
    t: { id: 'abc12345', tujuan: 'Mesyuarat X', mula: '2026-12-08T09:00', tamat: '2026-12-08T12:00', peralatan: [] },
    aset: { nama: 'Bilik Mutiara' }, pegawai: { nama: 'PEGAWAI SP', sektor: 'SP' },
    pemohon: { nama: 'PEMOHON', sektor: 'SPb', email: 'p@x.test' }, ketua: [],
  });
  assert.ok(m2.text.includes('Salinan Kepada : Sektor Pengurusan\n'));
});

test('memo follows the KPM memo guide: sector as sender, signatory lines, distribution list for a team', async () => {
  const { buildMemo } = require('../server/memo');
  const base = { t: { id: 'id_ab_cd12ef34', tujuan: 'Mesyuarat X', mula: '2026-12-08T09:00', tamat: '2026-12-08T12:00', peralatan: [], status: 'aktif' },
    aset: { nama: 'Bilik Mutiara' }, pegawai: { nama: 'Pegawai Satu', jawatan: 'Juruteknik', sektor: 'PTIS' },
    pemohon: { nama: 'Nama Pemohon', sektor: 'SPr', email: 'p@x.test' }, ketua: [],
    penandatangan: { nama: 'Timbalan Satu', jawatan: 'Timbalan Pegawai Pendidikan Daerah' } };
  const one = buildMemo('lantik', { ...base, pasukan: [{ nama: 'Pegawai Satu', ketua: true }] });
  assert.ok(one.text.startsWith('MEMO\nSEKTOR PERANCANGAN\nPEJABAT PENDIDIKAN DAERAH DALAT\n'), 'sector head uses the sector name');
  assert.ok(one.text.includes('Daripada       : Sektor Perancangan\n'), 'sender is the sector only');
  assert.ok(!one.text.includes('Nama Pemohon\n') && one.text.includes('Kepada         : PEGAWAI SATU; Juruteknik\n'));
  assert.ok(one.html.includes('>Timbalan Pegawai Pendidikan Daerah</p><p style="font-family:Arial,Helvetica,sans-serif;font-size:14pt;line-height:1.5;color:#000;margin:0;">Sektor Perancangan</p>'));
  assert.ok(/Sektor Perancangan<\/p>\s*<p[^>]*>b\.p\. Pegawai Pendidikan Daerah<\/p>\s*<p[^>]*>Pejabat Pendidikan Daerah Dalat<\/p>/.test(one.html), 'title, sector, b.p., department');
  assert.ok(one.html.includes('e-Tempahan/CD12EF34'), 'preparer code has no stray underscore');
  assert.ok(!one.text.includes('SENARAI EDARAN'));
  const team = buildMemo('lantik', { ...base, penandatangan: { nama: 'Ketua PPD', jawatan: 'Pegawai Pendidikan Daerah' },
    pasukan: [{ nama: 'Pegawai Satu', ketua: true, jawatan: 'Juruteknik', sektor: 'PTIS' }, { nama: 'Pegawai Dua', ketua: false, jawatan: 'PTM', sektor: 'SP' }] });
  assert.ok(team.text.includes('Kepada         : SEPERTI SENARAI EDARAN\n'));
  assert.ok(team.text.includes('SENARAI EDARAN\n1. PEGAWAI SATU (Ketua Pasukan)\n2. PEGAWAI DUA'));
  assert.ok(team.text.startsWith('MEMO\nPEJABAT PENDIDIKAN DAERAH DALAT\n\n'), 'PPD: office name only');
  assert.ok(!team.html.includes('b.p. Pegawai Pendidikan Daerah'), 'PPD signs in own name');
  // pembatalan individu (ahli dikeluarkan) kekal kepada pegawai itu sahaja
  const indiv = buildMemo('batal', { ...base, pasukan: [{ nama: 'Pegawai Satu', ketua: true }, { nama: 'Pegawai Dua' }] }, { sebabBatal: 'x' });
  assert.ok(indiv.text.includes('Kepada         : PEGAWAI SATU'));
  const pdf = await team.pdf();
  assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
});

test('memo is produced as an A4 PDF with the KPM layout text', async () => {
  const { buildMemo } = require('../server/memo');
  const path2 = require('node:path');
  const m = buildMemo('lantik', {
    t: { id: 'abc12345', ruj_memo: 'PPD.DLT.100-1/2/3 (12)', tujuan: 'Mesyuarat X', mula: '2026-12-08T09:00', tamat: '2026-12-08T12:00',
      peralatan: ['Projektor LCD & Skrin'], peralatan_lain: 'Extension Wire', bantuan_teknikal: 'Zoom', mod_program: 'hybrid', penumpang: 20 },
    aset: { nama: 'Bilik Mutiara' }, pegawai: { nama: 'PEGAWAI SP', sektor: 'SP' },
    pemohon: { nama: 'PEMOHON', sektor: 'SPb', email: 'p@x.test' }, ketua: [{ nama: 'KETUA SP', sektor: 'SP' }],
  }, { logoPath: path2.join(__dirname, '..', 'images', 'logo-memo.jpg') });
  const pdf = await m.pdf();
  assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
  assert.ok(!pdf.includes('/Subtype /Image'), 'internal memo has no logo (KPM memo format)');
  assert.match(m.filename, /^Memo_Pasukan_Teknikal_PPD\.DLT\.100-1_2_3_12_?\.pdf$/);
  assert.ok(m.cover.html.includes('PDF') && m.cover.html.includes('PPD.DLT.100-1/2/3 (12)'), 'e-mail body points to the PDF');
});

bilikTest('admin can download the memo PDF of a booking', async () => {
  const list = (await call('GET', `/admin/tempahan?from=${D1}&to=${D2}`, { headers: H })).data;
  const withOfficer = list.find(t => t.pegawai_teknikal);
  assert.ok(withOfficer, 'a booking with a technical officer exists');
  const res = await fetch(`${BASE}/admin/tempahan/${withOfficer.id}/memo.pdf`, { headers: H });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await res.arrayBuffer()).slice(0, 5).toString(), '%PDF-');
});

bilikTest('cancelling needs a reason, which is stored and shown to the applicant', async () => {
  const r = await as(B).book({ aset_id: bilikA.id, mula: `${D2}T14:00`, tamat: `${D2}T15:00`, tujuan: 'Program Batal', ...ROOM });
  assert.equal(r.status, 201);
  assert.equal((await as(B).batal(r.data.id, '')).status, 400, 'reason required');
  assert.equal((await as(B).batal(r.data.id, 'Program tidak jadi dijalankan')).status, 200);
  const mine = (await as(B).mine()).data.find(t => t.id === r.data.id);
  assert.equal(mine.status, 'dibatalkan');
  assert.equal(mine.sebab_batal, 'Program tidak jadi dijalankan');
  assert.equal(mine.dibatalkan_oleh, 'pemohon');
});

bilikTest('officers with an e-Gerak movement at that time are not offered and cannot be chosen', async () => {
  const D3 = shift(today, 5), D4 = shift(today, 6);
  const addMv = (id, tarikh, tujuan, masa) => pool.query(
    `INSERT INTO movements (id,nama,tarikh,destinasi,tujuan,nota,masa,submittedby,sektor,created_at)
     VALUES ($1,$2,$3,'SK Dalat',$4,'',$5,$6,'PTIS',$7) ON CONFLICT (id) DO NOTHING`,
    [id, C.nama, tarikh, tujuan, masa, C.email, new Date().toISOString()]);
  await addMv('test-gerak-1', D3, 'Mesyuarat / Perbincangan', '10:00 - 11:00');  // bertindih 09:00–12:00
  await addMv('test-gerak-2', D4, 'Cuti Rehat / Cuti Sakit', '');                 // tiada masa = sepanjang hari
  const list = async (d, s, e) => (await call('GET', `/tempahan/teknikal?email=${encodeURIComponent(A.email)}&mula=${d}T${s}&tamat=${d}T${e}`)).data.map(p => p.email);
  assert.ok(!(await list(D3, '09:00', '12:00')).includes(C.email), 'hidden when the movement overlaps');
  assert.ok((await list(D3, '13:00', '15:00')).includes(C.email), 'offered when the movement does not overlap');
  assert.ok(!(await list(D4, '14:00', '15:00')).includes(C.email), 'whole-day movement hides the officer');
  const r = await as(A).book({ aset_id: bilikA.id, mula: `${D3}T09:00`, tamat: `${D3}T12:00`, tujuan: 'Program Gerak', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /pergerakan dalam e-Gerak/);
  // "Berada di Pejabat" tidak menyekat
  await pool.query(`UPDATE movements SET tujuan = 'Berada di Pejabat' WHERE id = 'test-gerak-1'`);
  assert.ok((await list(D3, '09:00', '12:00')).includes(C.email), 'at the office does not block');
  await pool.query(`DELETE FROM movements WHERE id IN ('test-gerak-1','test-gerak-2')`);
});

bilikTest('an officer who records a clashing movement is warned and can hand the duty to a free colleague', async () => {
  const D5 = shift(today, 7);
  const Dg = { email: 'tp.empat@egerak.test', nama: 'UJIAN TEKNIKAL EMPAT', sektor: 'SP' };
  await pool.query(`INSERT INTO staff (email, nama, jawatan, addedat, sektor) VALUES ($1,$2,'Ujian',$3,$4) ON CONFLICT (email) DO NOTHING`,
    [Dg.email, Dg.nama, new Date().toISOString(), Dg.sektor]);
  assert.equal((await call('POST', '/admin/pasukan-teknikal', { headers: H, body: { email: Dg.email } })).status, 201);
  try {
    const bk = await as(A).book({ aset_id: bilikA.id, mula: `${D5}T09:00`, tamat: `${D5}T11:00`, tujuan: 'Program Ganti', ...ROOM,
      perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
    assert.equal(bk.status, 201);
    const semak = (q) => call('GET', `/tempahan/konflik-pergerakan?email=${encodeURIComponent(C.email)}&${q}`);
    assert.ok((await semak(`dari=${D5}&hingga=${D5}&masa=10:00%20-%2010:30&tujuan=Mesyuarat`)).data.some(b => b.id === bk.data.id), 'warned before saving');
    assert.equal((await semak(`dari=${D5}&hingga=${D5}&masa=&tujuan=Berada%20di%20Pejabat`)).data.length, 0, 'at the office is fine');
    assert.equal((await semak(`dari=${D5}&hingga=${D5}&masa=14:00%20-%2015:00&tujuan=Mesyuarat`)).data.length, 0, 'no overlap, no warning');
    // pegawai tetap merekod pergerakan
    const mv = await call('POST', '/movements', { body: { id: 'test-ganti-mv', nama: C.nama, tarikh: D5, destinasi: 'JPN', tujuan: 'Mesyuarat / Perbincangan',
      nota: 'Mesyuarat JPN', masa: '10:00 - 10:30', submittedBy: C.email, sektor: C.sektor } });
    assert.equal(mv.status, 201);
    const tugas = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(C.email)}`)).data.find(t => t.id === bk.data.id);
    assert.equal(tugas.konflik_pegawai, true, 'flagged for the officer');
    const milik = (await as(A).mine()).data.find(t => t.id === bk.data.id);
    assert.equal(milik.konflik_pegawai, true, 'flagged for the applicant');
    // hanya pegawai yang ditugaskan boleh mencari pengganti; pengganti mesti lapang
    assert.equal((await call('POST', `/tempahan/${bk.data.id}/ganti?email=${encodeURIComponent(B.email)}`, { body: { pengganti: Dg.email } })).status, 404);
    const g = await call('POST', `/tempahan/${bk.data.id}/ganti?email=${encodeURIComponent(C.email)}`, { body: { pengganti: Dg.email } });
    assert.equal(g.status, 200);
    assert.equal(g.data.pengganti, Dg.nama);
    const { rows } = await pool.query('SELECT pegawai_teknikal FROM tempahan WHERE id = $1', [bk.data.id]);
    assert.equal(rows[0].pegawai_teknikal, Dg.email, 'replacement assigned directly');
    const baru = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(Dg.email)}`)).data.find(t => t.id === bk.data.id);
    assert.equal(baru.konflik_pegawai, false);
  } finally {
    await pool.query(`DELETE FROM movements WHERE id = 'test-ganti-mv' OR submittedby = $1 OR (submittedby = 'system' AND nama = $2)`, [Dg.email, Dg.nama]);
    await pool.query(`DELETE FROM tempahan WHERE pegawai_teknikal = $1`, [Dg.email]);
    await pool.query(`DELETE FROM pasukan_teknikal WHERE email = $1`, [Dg.email]);
    await pool.query(`DELETE FROM staff WHERE email = $1`, [Dg.email]);
  }
});

bilikTest('room usage is announced to everyone for the next 3 days, without internal details', async () => {
  const D0 = shift(today, 1);
  const bk = await as(A).book({ aset_id: bilikB.id, mula: `${D0}T14:00`, tamat: `${D0}T16:00`, tujuan: 'Taklimat Umum Ujian', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email, ruj_memo: 'PPD.DLT/UJI/1' });
  assert.equal(bk.status, 201);
  const jauh = await as(A).book({ aset_id: bilikB.id, mula: `${shift(today, 6)}T09:00`, tamat: `${shift(today, 6)}T10:00`, tujuan: 'Jauh Ujian', ...ROOM });
  assert.equal(jauh.status, 201);
  const l = (await call('GET', `/tempahan/penggunaan-bilik?email=${encodeURIComponent(B.email)}`)).data;
  const m = l.find(x => x.id === bk.data.id);
  assert.ok(m, 'any staff member sees the room usage');
  assert.equal(m.aset_nama, 'UJIAN-TP Bilik B');
  assert.equal(m.sektor, A.sektor);
  for (const k of ['pegawai_teknikal', 'ruj_memo', 'peralatan', 'email', 'bantuan_teknikal']) assert.ok(!(k in m), `${k} must not be public`);
  assert.ok(!l.some(x => x.id === jauh.data.id), 'bookings beyond 3 days are not announced yet');
  assert.equal((await call('POST', `/tempahan/${bk.data.id}/batal?email=${encodeURIComponent(A.email)}`, { body: { sebab: 'Ujian' } })).status, 200);
  const l2 = (await call('GET', `/tempahan/penggunaan-bilik?email=${encodeURIComponent(B.email)}`)).data;
  assert.ok(!l2.some(x => x.id === bk.data.id), 'cancelled bookings disappear');
});

bilikTest('applicant picks the head of department who signs the memo (list set by admin)', async () => {
  const D7 = shift(today, 7);
  const base = { aset_id: bilikA.id, mula: `${D7}T09:00`, tamat: `${D7}T10:00`, tujuan: 'Taklimat TTD Ujian', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email };
  try {
    assert.equal((await call('POST', '/admin/ketua-jabatan', { body: { email: B.email, jawatan_ttd: 'Pegawai Pendidikan Daerah Dalat' }, headers: H })).status, 201);
    const kj = (await call('GET', `/tempahan/ketua-jabatan?email=${encodeURIComponent(A.email)}`)).data;
    assert.deepEqual(kj.map(k => [k.email, k.jawatan]), [[B.email, 'Pegawai Pendidikan Daerah Dalat']]);
    assert.equal((await as(A).book(base)).status, 400, 'signer required once the admin has set the list');
    assert.equal((await as(A).book({ ...base, penandatangan: C.email })).status, 400, 'signer must be in the list');
    const ok = await as(A).book({ ...base, penandatangan: B.email });
    assert.equal(ok.status, 201);
    const mine = (await as(A).mine()).data.find(t => t.id === ok.data.id);
    assert.equal(mine.penandatangan_nama, B.nama);
    const { buildMemo } = require('../server/memo');
    const m = buildMemo('lantik', {
      t: { id: 'x', tujuan: 'X', mula: `${D7}T09:00`, tamat: `${D7}T10:00`, peralatan: [] }, aset: { nama: 'Bilik' },
      pegawai: { nama: C.nama, sektor: 'PTIS' }, pemohon: { nama: A.nama, sektor: 'SPr' }, ketua: [],
      penandatangan: { nama: B.nama, jawatan: 'Pegawai Pendidikan Daerah Dalat' } });
    assert.ok(m.html.includes(`(${B.nama})`) && !m.html.includes(`(${A.nama})`), 'memo signed by the head of department');
    assert.ok(!m.html.includes('>Pejabat Pendidikan Daerah Dalat<'), 'office line not repeated when the title already names it');
  } finally {
    await call('DELETE', `/admin/ketua-jabatan/${encodeURIComponent(B.email)}`, { headers: H });
  }
});

bilikTest('rooms: 7:30–17:00 same day only, with 30-min setup and 15-min clean-up blocked around each programme', async () => {
  const D = shift(today, 8);
  const base = { aset_id: bilik.id, tujuan: 'Waktu Ujian', ...ROOM };
  assert.equal((await as(A).book({ ...base, mula: `${D}T07:00`, tamat: `${D}T09:00` })).status, 400, 'before 7:30');
  assert.equal((await as(A).book({ ...base, mula: `${D}T16:00`, tamat: `${D}T17:30` })).status, 400, 'after 5 pm');
  assert.equal((await as(A).book({ ...base, mula: `${D}T08:00`, tamat: `${shift(D, 1)}T10:00` })).status, 400, 'multi-day');
  const first = await as(A).book({ ...base, mula: `${D}T07:30`, tamat: `${D}T10:00` });
  assert.equal(first.status, 201);
  const tooClose = await as(B).book({ ...base, mula: `${D}T10:30`, tamat: `${D}T12:00` });
  assert.equal(tooClose.status, 409, 'needs 15 min clean-up + 30 min setup between programmes');
  assert.equal(tooClose.data.cadangan.slot_seterusnya.mula, `${D}T10:45`, 'suggests the first slot after the buffers');
  assert.equal((await as(B).book({ ...base, mula: `${D}T10:45`, tamat: `${D}T12:00` })).status, 201);
  const st = (await call('GET', `/tempahan/status?email=${encodeURIComponent(A.email)}`)).data;
  assert.deepEqual(st.waktu_bilik, { mula: '07:30', tamat: '17:00', sedia_minit: 30, kemas_minit: 15 });
});

bilikTest('recurring room bookings are all-or-nothing (daily skips weekends, weekly keeps the weekday)', async () => {
  // cari Isnin sekurang-kurangnya 10 hari ke hadapan
  let mon = shift(today, 10);
  while (new Date(mon + 'T00:00:00Z').getUTCDay() !== 1) mon = shift(mon, 1);
  const base = { aset_id: bilikA.id, tujuan: 'Bengkel Berulang Ujian', ...ROOM, mula: `${mon}T08:00`, tamat: `${mon}T12:00` };
  // Jumaat → Isnin: harian 3 kali dari Khamis melangkau Sabtu/Ahad
  const thu = shift(mon, 3);
  const harian = await as(A).book({ ...base, mula: `${thu}T08:00`, tamat: `${thu}T12:00`, ulang: { jenis: 'harian', kali: 3 } });
  assert.equal(harian.status, 201);
  const { rows: h } = await pool.query('SELECT mula FROM tempahan WHERE siri_id = $1 ORDER BY mula', [harian.data.siri_id]);
  assert.deepEqual(h.map(r => r.mula.slice(0, 10)), [thu, shift(thu, 1), shift(thu, 4)]);
  // mingguan bertindih dengan siri harian pada Isnin minggu berikutnya → tiada yang disimpan
  const mingguan = await as(B).book({ ...base, ulang: { jenis: 'mingguan', kali: 2 } });
  assert.equal(mingguan.status, 409);
  assert.equal(mingguan.data.siri_konflik[0].tarikh, shift(thu, 4));
  const { rows: none } = await pool.query(`SELECT 1 FROM tempahan WHERE email = $1 AND tujuan = 'Bengkel Berulang Ujian'`, [B.email]);
  assert.equal(none.length, 0, 'all-or-nothing');
  assert.equal((await as(A).book({ ...base, ulang: { jenis: 'mingguan', kali: 21 } })).status, 400);
});

bilikTest('technical officer accepts the assignment and can download the memo PDF; others cannot', async () => {
  const D = shift(today, 9);
  const bk = await as(A).book({ aset_id: bilikB.id, mula: `${D}T08:00`, tamat: `${D}T09:00`, tujuan: 'Sahkan Ujian', ...ROOM,
    perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
  assert.equal(bk.status, 201);
  let mine = (await as(A).mine()).data.find(t => t.id === bk.data.id);
  assert.equal(mine.teknikal_disahkan_at, null);
  assert.equal((await call('POST', `/tempahan/${bk.data.id}/terima?email=${encodeURIComponent(B.email)}`, { body: {} })).status, 404, 'only the officer');
  const ok = await call('POST', `/tempahan/${bk.data.id}/terima?email=${encodeURIComponent(C.email)}`, { body: {} });
  assert.equal(ok.status, 200);
  mine = (await as(A).mine()).data.find(t => t.id === bk.data.id);
  assert.ok(mine.teknikal_disahkan_at, 'applicant sees it confirmed');
  const pdf = await fetch(`${BASE}/tempahan/${bk.data.id}/memo.pdf?email=${encodeURIComponent(C.email)}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal((await fetch(`${BASE}/tempahan/${bk.data.id}/memo.pdf?email=${encodeURIComponent(B.email)}`)).status, 404);
});

bilikTest('admin books on behalf of staff, closes rooms on dates, and sees each booking history', async () => {
  const D = shift(today, 11);
  const base = { aset_id: bilikA.id, mula: `${D}T09:00`, tamat: `${D}T10:00`, tujuan: 'Bagi Pihak Ujian', ...ROOM };
  // tanpa token admin, "untuk" diabaikan (tempahan atas nama pemanggil)
  const own = await as(B).book({ ...base, untuk: A.email });
  assert.equal(own.status, 201);
  const { rows: o } = await pool.query('SELECT email, dibuat_oleh FROM tempahan WHERE id = $1', [own.data.id]);
  assert.equal(o[0].email, B.email);
  assert.equal(o[0].dibuat_oleh, null);
  // admin bagi pihak A
  const adm = await call('POST', '/tempahan', { body: { ...base, mula: `${D}T11:00`, tamat: `${D}T12:00`, untuk: A.email }, headers: H });
  assert.equal(adm.status, 201);
  const { rows: a } = await pool.query('SELECT email, dibuat_oleh FROM tempahan WHERE id = $1', [adm.data.id]);
  assert.equal(a[0].email, A.email);
  assert.equal(a[0].dibuat_oleh, 'admin');
  // tutup bilik → tidak boleh ditempah, tempahan sedia ada dilaporkan
  const tutup = await call('POST', '/admin/penutupan', { body: { aset_id: bilikA.id, dari: D, hingga: D, sebab: 'Majlis Ujian' }, headers: H });
  assert.equal(tutup.status, 201);
  assert.equal(tutup.data.terjejas.length, 2);
  const blocked = await as(A).book({ ...base, mula: `${D}T14:00`, tamat: `${D}T15:00` });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /ditutup/);
  const pub = (await call('GET', `/tempahan/penutupan?email=${encodeURIComponent(A.email)}&from=${D}&to=${D}`)).data;
  assert.ok(pub.some(x => x.id === tutup.data.id));
  assert.equal((await call('DELETE', `/admin/penutupan/${tutup.data.id}`, { headers: H })).status, 200);
  assert.equal((await as(A).book({ ...base, mula: `${D}T14:00`, tamat: `${D}T15:00` })).status, 201, 'reopened');
  // sejarah
  assert.equal((await as(B).batal(own.data.id, 'Ujian sejarah')).status, 200);
  const sj = (await call('GET', `/admin/tempahan/${own.data.id}/sejarah`, { headers: H })).data;
  assert.deepEqual(sj.events.map(e => e.peristiwa.split(':')[0]), ['Tempahan dibuat', 'Dibatalkan oleh pemohon']);
  assert.ok([401, 403].includes((await call('GET', `/admin/tempahan/${own.data.id}/sejarah`)).status), 'admin only');
});

bilikTest('a large programme can have a technical team: lead plus up to 4 members, each confirms and is busy for other bookings', async () => {
  const D = shift(today, 12);
  const E = { email: 'tp.lima@egerak.test', nama: 'UJIAN TEKNIKAL LIMA', sektor: 'SP' };
  await pool.query(`INSERT INTO staff (email, nama, jawatan, addedat, sektor) VALUES ($1,$2,'Juruteknik',$3,$4) ON CONFLICT DO NOTHING`,
    [E.email, E.nama, new Date().toISOString(), E.sektor]);
  try {
    assert.equal((await call('POST', '/admin/pasukan-teknikal', { body: { email: E.email }, headers: H })).status, 201);
    const base = { aset_id: bilikA.id, mula: `${D}T09:00`, tamat: `${D}T12:00`, tujuan: 'Konvensyen Besar Ujian', ...ROOM,
      perlu_teknikal: true, bantuan_teknikal: 'PA dan siaran langsung', pegawai_teknikal: C.email };
    assert.equal((await as(A).book({ ...base, ahli_teknikal: [C.email] })).status, 400, 'lead cannot also be a member');
    assert.equal((await as(A).book({ ...base, ahli_teknikal: [B.email] })).status, 400, 'member must be in the team');
    const bk = await as(A).book({ ...base, ahli_teknikal: [E.email] });
    assert.equal(bk.status, 201);
    const mine = (await as(A).mine()).data.find(t => t.id === bk.data.id);
    assert.deepEqual(mine.ahli.map(m => m.nama), [E.nama]);
    // ahli kini bertugas: tidak boleh ditugaskan ke program lain pada masa yang sama
    const other = await as(B).book({ aset_id: bilikB.id, mula: `${D}T10:00`, tamat: `${D}T11:00`, tujuan: 'Lain', ...ROOM,
      perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: E.email });
    assert.equal(other.status, 409);
    // ahli nampak tugasan, sebagai ahli; boleh mengesahkan & muat turun memo
    const tugas = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(E.email)}`)).data.find(t => t.id === bk.data.id);
    assert.equal(tugas.peranan, 'ahli');
    assert.equal(tugas.pasukan.length, 2);
    assert.equal(tugas.teknikal_disahkan_at, null);
    assert.equal((await call('POST', `/tempahan/${bk.data.id}/terima?email=${encodeURIComponent(E.email)}`, { body: {} })).status, 200);
    const after = (await as(A).mine()).data.find(t => t.id === bk.data.id);
    assert.ok(after.ahli[0].disahkan_at, 'member confirmation visible to applicant');
    assert.equal(after.teknikal_disahkan_at, null, 'lead still unconfirmed');
    assert.equal((await fetch(`${BASE}/tempahan/${bk.data.id}/memo.pdf?email=${encodeURIComponent(E.email)}`)).status, 200);
    // memo menyenaraikan pasukan
    const { buildMemo } = require('../server/memo');
    const m = buildMemo('lantik', { t: { id: 'x', tujuan: 'X', mula: `${D}T09:00`, tamat: `${D}T12:00`, peralatan: [] }, aset: { nama: 'Bilik' },
      pegawai: { nama: E.nama, sektor: 'SP' }, pemohon: { nama: A.nama, sektor: 'SPr' }, ketua: [],
      pasukan: [{ nama: C.nama, ketua: true }, { nama: E.nama, ketua: false }] });
    assert.ok(m.html.includes(`${C.nama} (Ketua Pasukan)`) && m.html.includes(E.nama));
    // admin keluarkan ahli
    assert.equal((await call('DELETE', `/admin/tempahan/${bk.data.id}/ahli/${encodeURIComponent(E.email)}`, { headers: H })).status, 200);
    assert.equal((await as(A).mine()).data.find(t => t.id === bk.data.id).ahli.length, 0);
    // admin tambah semula; had 4 ahli
    assert.equal((await call('POST', `/admin/tempahan/${bk.data.id}/ahli`, { body: { email: E.email }, headers: H })).status, 201);
    assert.equal((await as(A).book({ ...base, mula: `${D}T14:00`, tamat: `${D}T15:00`, ahli_teknikal: ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test', 'e@x.test'] })).status, 400);
  } finally {
    await pool.query(`DELETE FROM tempahan_ahli WHERE email = $1`, [E.email]);
    await pool.query(`DELETE FROM pasukan_teknikal WHERE email = $1`, [E.email]);
    await pool.query(`DELETE FROM movements WHERE submittedby = $1`, [E.email]);
    await pool.query(`DELETE FROM staff WHERE email = $1`, [E.email]);
  }
});

bilikTest('technical team gets one e-Gerak movement each, kept in sync with the booking without duplicates', async () => {
  const hariKerja = d => { while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) d = shift(d, 1); return d; };
  const D = hariKerja(shift(today, 22));
  const Dn = hariKerja(shift(D, 1));
  const E = { email: 'tp.enam@egerak.test', nama: 'UJIAN TEKNIKAL ENAM', sektor: 'SP' };
  await pool.query(`INSERT INTO staff (email, nama, jawatan, addedat, sektor) VALUES ($1,$2,'Juruteknik',$3,$4) ON CONFLICT DO NOTHING`,
    [E.email, E.nama, new Date().toISOString(), E.sektor]);
  let id;
  const gerak = async () => (await pool.query(`SELECT * FROM movements WHERE tempahan_id = $1 ORDER BY submittedby`, [id])).rows;
  try {
    assert.equal((await call('POST', '/admin/pasukan-teknikal', { body: { email: E.email }, headers: H })).status, 201);
    // "Berada di Pejabat" automatik bagi ketua pada hari program
    await pool.query(`INSERT INTO movements (id, nama, tarikh, destinasi, tujuan, nota, masa, submittedby, sektor, created_at)
                      VALUES ($1, $2, $3, 'PPD Dalat', 'Berada di Pejabat', '', '', 'system', 'PTIS', $4)`,
      ['auto-UJIAN_TP_C-' + D, C.nama, D, new Date().toISOString()]);
    const base = { aset_id: bilikB.id, mula: `${D}T09:00`, tamat: `${D}T12:00`, tujuan: 'Bengkel Ujian Gerak', ...ROOM,
      perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email, ahli_teknikal: [E.email] };
    const bk = await as(A).book(base);
    assert.equal(bk.status, 201, JSON.stringify(bk.data));
    id = bk.data.id;
    let g = await gerak();
    assert.deepEqual(g.map(m => m.submittedby).sort(), [A.email, E.email, C.email].sort(), 'applicant, lead and member');
    assert.ok(g.find(m => m.submittedby === A.email).nota.startsWith('Pemohon program:'));
    assert.ok(g.find(m => m.submittedby === C.email).nota.startsWith('Pasukan Teknikal:'));
    for (const m of g) {
      assert.equal(m.tarikh, D);
      assert.equal(m.masa, '08:30 - 12:00', '30 minutes before until the end');
      assert.equal(m.tujuan, 'Tugas Rasmi Lain');
      assert.equal(m.destinasi, 'PPD Dalat – UJIAN-TP Bilik B');
      assert.ok(m.nota.includes('Bengkel Ujian Gerak') && m.nota.includes('e-Tempahan'));
    }
    const pejabat = await pool.query(`SELECT 1 FROM movements WHERE submittedby = 'system' AND nama = $1 AND tarikh = $2`, [C.nama, D]);
    assert.equal(pejabat.rowCount, 0, '"Berada di Pejabat" replaced');
    const ids0 = g.map(m => m.id).sort();

    // Ubah masa dua kali: rekod sama dikemas kini, tiada pendua
    const ubah = { ...base, mula: `${D}T10:00`, tamat: `${D}T13:00` };
    assert.equal((await as(A).patch(id, ubah)).status, 200, 'own task record is not a clash');
    assert.equal((await as(A).patch(id, ubah)).status, 200);
    g = await gerak();
    assert.equal(g.length, 3);
    assert.deepEqual(g.map(m => m.id).sort(), ids0);
    assert.ok(g.every(m => m.masa === '09:30 - 13:00'));
    const dlmSenarai = (await call('GET', `/movements?email=${encodeURIComponent(C.email)}`)).data.filter(r => r.tempahanId === id);
    assert.equal(dlmSenarai.length, 3);

    // Dikunci: pegawai dan admin tidak boleh edit / padam terus
    const mC = g.find(m => m.submittedby === C.email);
    assert.equal((await call('DELETE', `/movements/${mC.id}?email=${encodeURIComponent(C.email)}`)).status, 400);
    assert.equal((await call('DELETE', `/movements/${mC.id}`, { headers: H })).status, 400);
    assert.equal((await call('PATCH', `/movements/${mC.id}?email=${encodeURIComponent(C.email)}`, { body: { masa: '08:00 - 09:00' } })).status, 400);
    assert.equal((await call('POST', `/movements/group-update?email=${encodeURIComponent(C.email)}`,
      { body: { ids: [mC.id], tarikhMula: D, tarikhAkhir: D, destinasi: 'X', tujuan: 'Lawatan', masa: '' } })).status, 400);

    // Pergerakan sendiri yang bertindih tidak memadam rekod tugas
    const own = await call('POST', '/movements', { body: { id: 'ujian-gerak-c-' + D, nama: C.nama, tarikh: D, destinasi: 'SK Ujian',
      tujuan: 'Lawatan', nota: '', masa: '10:30 - 11:30', submittedBy: C.email, sektor: 'PTIS' } });
    assert.equal(own.status, 201);
    assert.equal((await gerak()).length, 3);
    assert.equal((await call('DELETE', `/movements/ujian-gerak-c-${D}?email=${encodeURIComponent(C.email)}`)).status, 200);

    // Ahli dikeluarkan: rekodnya dipadam
    assert.equal((await call('DELETE', `/admin/tempahan/${id}/ahli/${encodeURIComponent(E.email)}`, { headers: H })).status, 200);
    g = await gerak();
    assert.deepEqual(g.map(m => m.submittedby).sort(), [A.email, C.email].sort());

    // Tarikh dipindah: rekod yang sama dipindah
    assert.equal((await as(A).patch(id, { ...ubah, mula: `${Dn}T10:00`, tamat: `${Dn}T13:00`, ahli_teknikal: [] })).status, 200);
    g = await gerak();
    assert.equal(g.length, 2);
    assert.ok(g.every(m => m.tarikh === Dn));
    assert.equal(g.find(m => m.submittedby === C.email).id, mC.id);

    // Penyegerakan penuh (jaring keselamatan) tidak mencipta pendua
    const rahsia = process.env.CRON_SECRET;
    if (rahsia) await call('POST', '/cron/tick', { body: {}, headers: { 'X-Cron-Secret': rahsia } });
    assert.equal((await gerak()).length, 2);

    // Dibatalkan: rekod dipadam
    assert.equal((await as(A).batal(id)).status, 200);
    assert.equal((await gerak()).length, 0);
  } finally {
    await pool.query(`DELETE FROM tempahan_ahli WHERE email = $1`, [E.email]);
    await pool.query(`DELETE FROM pasukan_teknikal WHERE email = $1`, [E.email]);
    await pool.query(`DELETE FROM movements WHERE submittedby = $1 OR (submittedby = 'system' AND nama = $2)`, [E.email, E.nama]);
    await pool.query(`DELETE FROM staff WHERE email = $1`, [E.email]);
  }
});

test('test e-mail to the technical team is admin-only', async () => {
  const r = await call('POST', '/admin/pasukan-teknikal/emel-ujian', { body: {} });
  assert.ok([401, 403].includes(r.status));
});

test('test notification can be delayed about a minute (sent by the scheduled task)', async () => {
  const endpoint = 'https://push.example.test/ujian-tunda-' + Date.now();
  await pool.query(`INSERT INTO push_subscriptions (endpoint, subscription, created_at) VALUES ($1, $2, $3)`,
    [endpoint, JSON.stringify({ endpoint, keys: { p256dh: 'x', auth: 'y' } }), new Date().toISOString()]);
  try {
    const t0 = Date.now();
    const r = await call('POST', '/push/ujian', { body: { endpoint, tunda: true } });
    assert.equal(r.status, 202);
    assert.equal(r.data.dijadualkan, true);
    const { rows } = await pool.query('SELECT ujian_at FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
    const lewat = Date.parse(rows[0].ujian_at) - t0;
    assert.ok(lewat >= 55000 && lewat <= 65000, `scheduled about 60 s ahead (${lewat} ms)`);
    assert.equal((await call('POST', '/push/ujian', { body: { endpoint: endpoint + 'x', tunda: true } })).status, 404);
  } finally {
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  }
});

bilikTest('room equipment: general list for every room, special list only for its own room (admin managed)', async () => {
  const D = shift(today, 26);
  const nama = 'Kamera Ujian Studio ' + Date.now();
  const add = await call('POST', '/admin/peralatan', { body: { nama, aset_id: bilikA.id }, headers: H });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const id = add.data.id;
  try {
    assert.ok([401, 403].includes((await call('POST', '/admin/peralatan', { body: { nama: 'X' } })).status), 'admin only');
    assert.equal((await call('POST', '/admin/peralatan', { body: { nama, aset_id: bilikA.id }, headers: H })).status, 409, 'no duplicate');
    const st = (await call('GET', `/tempahan/status?email=${encodeURIComponent(A.email)}`)).data;
    assert.ok(Array.isArray(st.peralatan) && st.peralatan.length, 'general list still served');
    assert.ok(!st.peralatan.includes(nama), 'special item not in the general list');
    assert.deepEqual(st.peralatan_khas[bilikA.id], [nama]);
    const umum = st.peralatan[0];
    const base = { mula: `${D}T09:00`, tamat: `${D}T10:00`, tujuan: 'Ujian Peralatan', ...ROOM };
    // bilik lain tidak boleh memilih peralatan khas bilik A
    const salah = await as(A).book({ ...base, aset_id: bilikB.id, peralatan: [nama] });
    assert.equal(salah.status, 400);
    // bilik A: peralatan umum + khas dibenarkan
    const betul = await as(A).book({ ...base, aset_id: bilikA.id, peralatan: [umum, nama] });
    assert.equal(betul.status, 201, JSON.stringify(betul.data));
    // nama ditukar: tempahan sedia ada masih boleh diubah dengan nama lama
    assert.equal((await call('PATCH', `/admin/peralatan/${id}`, { body: { nama: nama + ' v2' }, headers: H })).status, 200);
    assert.equal((await as(A).patch(betul.data.id, { ...base, aset_id: bilikA.id, tujuan: 'Ujian Peralatan 2', peralatan: [umum, nama] })).status, 200);
    const list = (await call('GET', '/admin/peralatan', { headers: H })).data;
    assert.ok(list.some(p => p.id === id && p.nama === nama + ' v2' && p.aset_id === bilikA.id));
  } finally {
    await call('DELETE', `/admin/peralatan/${id}`, { headers: H });
  }
  assert.ok(!(await call('GET', '/admin/peralatan', { headers: H })).data.some(p => p.id === id), 'deleted');
});

bilikTest('limited equipment: shared units cannot be booked beyond the quantity at overlapping times', async () => {
  const D = shift(today, 28);
  const nama = 'Kamera Kongsi Ujian ' + Date.now();
  assert.equal((await call('POST', '/admin/peralatan', { body: { nama, kuantiti: 'abc' }, headers: H })).status, 400, 'invalid quantity');
  const add = await call('POST', '/admin/peralatan', { body: { nama, kuantiti: 1 }, headers: H });
  assert.equal(add.status, 201);
  try {
    const base = { tujuan: 'Ujian Kuantiti', ...ROOM, peralatan: [nama] };
    const satu = await as(A).book({ ...base, aset_id: bilikA.id, mula: `${D}T09:00`, tamat: `${D}T11:00` });
    assert.equal(satu.status, 201, JSON.stringify(satu.data));
    const baki = (await call('GET', `/tempahan/peralatan-baki?aset_id=${bilikB.id}&mula=${D}T10:00&tamat=${D}T12:00&email=${encodeURIComponent(B.email)}`)).data;
    assert.deepEqual(baki[nama], { kuantiti: 1, digunakan: 1 });
    // bilik lain, masa bertindih: unit habis
    const dua = await as(B).book({ ...base, aset_id: bilikB.id, mula: `${D}T10:00`, tamat: `${D}T12:00` });
    assert.equal(dua.status, 400);
    assert.match(dua.data.error, /ditempah habis/);
    // masa tidak bertindih: dibenarkan
    assert.equal((await as(B).book({ ...base, aset_id: bilikB.id, mula: `${D}T13:00`, tamat: `${D}T14:00` })).status, 201);
    // mengubah tempahan sendiri tidak dikira sebagai pertembungan dengan dirinya
    assert.equal((await as(A).patch(satu.data.id, { ...base, aset_id: bilikA.id, mula: `${D}T09:00`, tamat: `${D}T11:30` })).status, 200);
    // unit ditambah kepada 2: kini boleh
    assert.equal((await call('PATCH', `/admin/peralatan/${add.data.id}`, { body: { nama, kuantiti: 2 }, headers: H })).status, 200);
    assert.equal((await as(B).book({ ...base, aset_id: bilikB.id, mula: `${D}T10:00`, tamat: `${D}T12:00` })).status, 201);
  } finally {
    await call('DELETE', `/admin/peralatan/${add.data.id}`, { headers: H });
  }
});

bilikTest('technical team ticks the equipment preparation checklist; applicant sees progress', async () => {
  const D = shift(today, 29);
  const umum = (await call('GET', `/tempahan/status?email=${encodeURIComponent(A.email)}`)).data.peralatan[0];
  const bk = await as(A).book({ aset_id: bilikA.id, mula: `${D}T09:00`, tamat: `${D}T10:00`, tujuan: 'Ujian Persediaan', ...ROOM,
    peralatan: [umum], peralatan_lain: 'Kabel panjang', perlu_teknikal: true, bantuan_teknikal: 'PA', pegawai_teknikal: C.email });
  assert.equal(bk.status, 201, JSON.stringify(bk.data));
  const id = bk.data.id;
  const tanda = (who, item, siap = true) => call('POST', `/tempahan/${id}/persediaan?email=${encodeURIComponent(who.email)}`, { body: { item, siap } });
  assert.equal((await tanda(B, umum)).status, 404, 'only the technical team');
  assert.equal((await tanda(C, 'Bukan dalam senarai')).status, 400);
  let r = await tanda(C, umum);
  assert.equal(r.status, 200);
  assert.equal(r.data.siap, 1); assert.equal(r.data.jumlah, 2);
  assert.equal(r.data.persediaan[umum].oleh, C.nama);
  r = await tanda(C, 'Lain-lain: Kabel panjang');
  assert.equal(r.data.siap, 2);
  const sj = (await call('GET', `/admin/tempahan/${id}/sejarah`, { headers: H })).data;
  assert.ok(sj.events.some(e => e.peristiwa === 'Persediaan peralatan lengkap'));
  r = await tanda(C, umum, false);
  assert.equal(r.data.siap, 1);
  const tugas = (await call('GET', `/tempahan/tugasan-saya?email=${encodeURIComponent(C.email)}`)).data.find(t => t.id === id);
  assert.ok(tugas.persediaan['Lain-lain: Kabel panjang'] && !tugas.persediaan[umum]);
  const mine = (await as(A).mine()).data.find(t => t.id === id);
  assert.ok(mine.persediaan['Lain-lain: Kabel panjang'], 'applicant sees progress');
  // admin juga boleh menanda
  assert.equal((await call('POST', `/tempahan/${id}/persediaan`, { body: { item: umum, siap: true }, headers: H })).status, 200);
});

test('public holidays: admin confirms, staff without records get automatic "Cuti Umum", removal restores the office record', async () => {
  // hari bekerja dalam julat isian automatik (minggu lepas)
  let D = shift(today, -7);
  while ([0, 6].includes(new Date(D + 'T00:00:00Z').getUTCDay())) D = shift(D, 1);
  const auto = async () => (await pool.query(`SELECT tujuan, destinasi FROM movements WHERE tarikh = $1 AND submittedby = 'system' AND nama = $2`, [D, A.nama])).rows;
  assert.ok([401, 403].includes((await call('POST', '/admin/cuti-umum', { body: { cuti: [{ tarikh: D, nama: 'X' }] } })).status), 'admin only');
  assert.ok([401, 403].includes((await call('POST', '/admin/cuti-umum/baca', { body: {} })).status), 'reading documents is admin only');
  assert.equal((await call('POST', '/admin/cuti-umum/baca', { body: { fail: 'eA==', mime: 'text/plain' }, headers: H })).status, 400, 'unsupported file type');
  assert.equal((await call('POST', '/admin/cuti-umum', { body: { cuti: [{ tarikh: 'bukan-tarikh', nama: 'X' }] }, headers: H })).status, 400);
  const s = await call('POST', '/admin/cuti-umum', { body: { cuti: [{ tarikh: D, nama: 'Cuti Ujian e-Gerak', jenis: 'gantian' }], sumber: 'Ujian' }, headers: H });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  try {
    assert.deepEqual(await auto(), [{ tujuan: 'Cuti Umum', destinasi: 'Cuti Ujian e-Gerak' }], 'automatic record becomes Cuti Umum');
    const awam = (await call('GET', `/cuti-umum?from=${D}&to=${D}`)).data;
    assert.deepEqual(awam, [{ tarikh: D, nama: 'Cuti Ujian e-Gerak', jenis: 'gantian' }]);
    // pegawai yang merekod pergerakan sendiri pada hari cuti: rekod auto diganti, bukan berganda
    const own = await call('POST', '/movements', { body: { id: 'ujian-cuti-a-' + D, nama: A.nama, tarikh: D, destinasi: 'SK Ujian', tujuan: 'Lawatan', nota: '', masa: '', submittedBy: A.email, sektor: 'SPr' } });
    assert.equal(own.status, 201);
    assert.equal((await auto()).length, 0);
    await pool.query('DELETE FROM movements WHERE id = $1', ['ujian-cuti-a-' + D]);
  } finally {
    const list = (await call('GET', `/admin/cuti-umum?tahun=${D.slice(0, 4)}`, { headers: H })).data;
    const c = list.find(x => x.tarikh === D);
    if (c) assert.equal((await call('DELETE', `/admin/cuti-umum/${c.id}`, { headers: H })).status, 200);
  }
  assert.deepEqual(await auto(), [{ tujuan: 'Berada di Pejabat', destinasi: 'PPD Dalat' }], 'office record restored');
});

test('public holidays never touch existing records: staff entries, e-Tempahan records and unmarked "Cuti Umum" stay as they are', async () => {
  let D = shift(today, -8);
  while ([0, 6].includes(new Date(D + 'T00:00:00Z').getUTCDay())) D = shift(D, -1);
  const now = new Date().toISOString();
  const lindung = [
    // rekod staf sendiri bertujuan "Cuti Umum"
    ['ujian-lindung-staf-' + D, B.nama, 'Kampung', 'Cuti Umum', 'cuti sendiri', B.email, null],
    // rekod sistem "Cuti Umum" tanpa penanda (cth. dimasukkan cara lain)
    ['ujian-lindung-sys-' + D, 'UJIAN LINDUNG SISTEM', 'PPD Dalat', 'Cuti Umum', '', 'system', null],
    // rekod janaan e-Tempahan
    ['ujian-lindung-tp-' + D, C.nama, 'PPD Dalat – Bilik', 'Tugas Rasmi Lain', 'Pasukan Teknikal: X', C.email, 'ujian-tp-lindung'],
  ];
  for (const [id, nama, dest, tujuan, nota, oleh, tp] of lindung) {
    await pool.query(`INSERT INTO movements (id, nama, tarikh, destinasi, tujuan, nota, masa, submittedby, sektor, created_at, tempahan_id)
                      VALUES ($1,$2,$3,$4,$5,$6,'',$7,'SPr',$8,$9)`, [id, nama, D, dest, tujuan, nota, oleh, now, tp]);
  }
  const gambar = async () => (await pool.query(`SELECT id, destinasi, tujuan, nota, submittedby FROM movements WHERE id = ANY($1) ORDER BY id`, [lindung.map(x => x[0])])).rows;
  const sebelum = await gambar();
  try {
    const s = await call('POST', '/admin/cuti-umum', { body: { cuti: [{ tarikh: D, nama: 'Cuti Lindung Ujian', jenis: 'gantian' }] }, headers: H });
    assert.equal(s.status, 201);
    assert.deepEqual(await gambar(), sebelum, 'unchanged after confirming the holiday');
    const c = (await call('GET', `/admin/cuti-umum?tahun=${D.slice(0, 4)}`, { headers: H })).data.find(x => x.tarikh === D);
    assert.equal((await call('DELETE', `/admin/cuti-umum/${c.id}`, { headers: H })).status, 200);
    assert.deepEqual(await gambar(), sebelum, 'unchanged after removing the holiday');
  } finally {
    await pool.query('DELETE FROM movements WHERE id = ANY($1)', [lindung.map(x => x[0])]);
    await pool.query(`DELETE FROM cuti_umum WHERE tarikh = $1`, [D]);
  }
});
