// Ujian API e-Minit (server/eminit.js). Perlu pelayan tempatan dalam mod demo (npm start, bukan Cloud Run).
// Data demo diset semula pada awal dan akhir ujian.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const BASE = (process.env.BASE_URL || 'http://localhost:8118') + '/api/eminit';
const D = '@demo.eminit';
let demo = false;

async function api(laluan, { email, body } = {}) {
  const sep = laluan.includes('?') ? '&' : '?';
  const res = await fetch(BASE + laluan + (body ? '' : `${sep}email=${encodeURIComponent(email || '')}`), body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, email }) }
    : undefined);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const suratBaru = (ruj, lebih = {}) => ({
  no_rujukan: ruj, tarikh_surat: '2026-12-01', diterima_at: '2026-12-02T09:00', pengirim_jenis: 'JPN',
  pengirim: 'Jabatan Pendidikan Negeri Sarawak', tajuk: 'Surat ujian automatik e-Minit', sektor: ['SPb'],
  keutamaan: 'biasa', keselamatan: 'terbuka', lampiran: [{ nama: 'ujian.pdf', data: PDF }], ...lebih,
});

before(async () => {
  const r = await fetch(BASE + '/demo/pengguna').catch(() => null);
  demo = !!(r && r.ok);
  if (demo) await api('/demo/set-semula', { body: {} });
});
after(async () => { if (demo) await api('/demo/set-semula', { body: {} }); });

test('anti-duplikasi abaikan huruf besar/kecil dan ruang', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const s = await api('/semak-rujukan?no=' + encodeURIComponent('jpnsw.600-3/2/1   jld.2(15)'), { email: 'faizal' + D });
  assert.equal(s.data.wujud, true);
  assert.equal(s.data.surat.didaftar_nama, 'Norliza binti Ahmad');
  const r = await api('/surat', { email: 'faizal' + D, body: suratBaru('JPNSW.600-3/2/1 JLD.2 (15)') });
  assert.equal(r.status, 409);
  assert.equal(r.data.duplikasi.wujud, true);
});

test('PT daftar surat; no. siri berturutan; PT tidak boleh menulis minit', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const r = await api('/surat', { email: 'faizal' + D, body: suratBaru('UJIAN.100-1/1 (1)') });
  assert.equal(r.status, 201);
  assert.match(r.data.no_siri, /^PPD\/\d{4}\/\d{4}$/);
  const m = await api(`/surat/${r.data.id}/minit`, { email: 'faizal' + D, body: { jenis: 'minit', kepada: ['rosnah' + D], tag: ['UT'] } });
  assert.equal(m.status, 403);
  const p = await api('/surat', { email: 'rosnah' + D, body: suratBaru('UJIAN.100-1/1 (2)') });
  assert.equal(p.status, 403, 'pegawai tidak boleh mendaftar surat');
});

test('fail bukan PDF/imej ditolak', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const r = await api('/surat', { email: 'faizal' + D, body: suratBaru('UJIAN.100-1/1 (3)', { lampiran: [{ nama: 'x.pdf', data: Buffer.from('<html>').toString('base64') }] }) });
  assert.equal(r.status, 400);
});

test('aliran minit: PPD → sambungan → selesai', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const { data: s } = await api('/surat', { email: 'norliza' + D, body: suratBaru('UJIAN.200-2/2 (1)') });
  let r = await api(`/surat/${s.id}/minit`, { email: 'karim' + D, body: { jenis: 'minit', kepada: ['rosnah' + D, 'lim' + D], tag: ['UT'], isi: 'Sila ambil tindakan.' } });
  assert.equal(r.data.status, 'dalam_tindakan');
  r = await api(`/surat/${s.id}/minit`, { email: 'rosnah' + D, body: { jenis: 'sambungan', kepada: ['zaki' + D], tag: ['DRAF'] } });
  assert.equal(r.status, 201);
  r = await api(`/surat/${s.id}/minit`, { email: 'mary' + D, body: { jenis: 'selesai', isi: 'cuba' } });
  assert.equal(r.status, 403, 'bukan penerima tidak boleh menanda selesai');
  for (const e of ['rosnah', 'lim']) await api(`/surat/${s.id}/minit`, { email: e + D, body: { jenis: 'selesai', isi: 'Tindakan telah diambil.' } });
  r = await api(`/surat/${s.id}`, { email: 'karim' + D });
  assert.equal(r.data.surat.status, 'dalam_tindakan', 'masih menunggu pegawai sambungan');
  r = await api(`/surat/${s.id}/minit`, { email: 'zaki' + D, body: { jenis: 'selesai', isi: 'Draf jawapan dihantar.' } });
  assert.equal(r.data.status, 'selesai');
});

test('minit U.M/U.F sahaja terus selesai; ambil maklum sekali sahaja', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const { data: s } = await api('/surat', { email: 'norliza' + D, body: suratBaru('UJIAN.300-3/3 (1)') });
  const r = await api(`/surat/${s.id}/minit`, { email: 'karim' + D, body: { jenis: 'minit', kepada: ['hafiz' + D], tag: ['UM', 'UF'] } });
  assert.equal(r.data.status, 'selesai');
  assert.equal((await api(`/surat/${s.id}/minit`, { email: 'faizal' + D, body: { jenis: 'maklum' } })).status, 201);
  assert.equal((await api(`/surat/${s.id}/minit`, { email: 'faizal' + D, body: { jenis: 'maklum' } })).status, 409);
});

test('surat Sulit hanya untuk PT pendaftar, PPD dan penerima minit', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  const { data: s } = await api('/surat', { email: 'norliza' + D, body: suratBaru('UJIAN.800-1/1 (1)', { keselamatan: 'sulit' }) });
  const lihat = async e => (await api(`/surat/${s.id}`, { email: e + D })).status;
  assert.equal(await lihat('norliza'), 200);
  assert.equal(await lihat('karim'), 200);
  assert.equal(await lihat('faizal'), 404);
  assert.equal(await lihat('mary'), 404);
  assert.equal(await lihat('admin'), 404);
  await api(`/surat/${s.id}/minit`, { email: 'karim' + D, body: { jenis: 'minit', kepada: ['mary' + D], tag: ['UT'] } });
  assert.equal(await lihat('mary'), 200);
  const senarai = await api('/surat', { email: 'faizal' + D });
  assert.ok(!senarai.data.surat.some(x => x.id === s.id), 'surat Sulit tidak boleh muncul dalam Peti Masuk PT lain');
  const dup = await api('/semak-rujukan?no=UJIAN.800-1/1%20(1)', { email: 'faizal' + D });
  assert.equal(dup.data.wujud, true);
  assert.equal(dup.data.boleh_lihat, false);
  assert.equal(dup.data.surat.tajuk, null, 'tajuk surat Sulit tidak didedahkan');
});

test('pengguna tidak berdaftar dan bukan admin disekat', async (t) => {
  if (!demo) return t.skip('mod demo e-Minit tidak aktif');
  assert.equal((await api('/saya', { email: 'tiada@moe.gov.my' })).status, 403);
  assert.equal((await api('/surat', { email: 'tiada@moe.gov.my' })).status, 401);
  assert.equal((await api('/admin/data', { email: 'karim' + D })).status, 403);
  assert.equal((await api('/admin/data', { email: 'admin' + D })).status, 200);
});
