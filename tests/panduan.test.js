// Ujian Panduan Ejen (server/panduan-ejen.md): pastikan panduan sentiasa selari dengan aplikasi.
// Ujian ini gagal apabila tab, aplikasi, pilihan tujuan atau jenis cuti baharu ditambah tanpa
// mengemas kini panduan, atau apabila panduan menyebut nilai yang sepatutnya dibaca daripada kod.
// Tidak memerlukan pelayan atau pangkalan data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// Komen HTML ialah nota penyelenggara; ia tidak dihantar kepada Ejen, jadi tidak dikira
const panduan = fs.readFileSync(path.join(ROOT, 'server', 'panduan-ejen.md'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'server', 'server.js'), 'utf8');
const tempahanJs = fs.readFileSync(path.join(ROOT, 'tempahan.js'), 'utf8');

const ada = teks => panduan.toLowerCase().includes(String(teks).toLowerCase());
const tiadaDalamPanduan = senarai => senarai.filter(x => !ada(x));

test('semua nilai {{NAMA}} dalam panduan dikenali oleh pelayan', () => {
  const blok = server.match(/function nilaiPanduanEjen\(\) \{([\s\S]*?)\n\}/);
  assert.ok(blok, 'nilaiPanduanEjen() tidak dijumpai dalam server.js');
  const kunci = new Set(blok[1].match(/\b[A-Z][A-Z_]{3,}\b/g));
  const dipakai = [...panduan.matchAll(/\{\{([A-Z_]+)\}\}/g)].map(m => m[1]);
  assert.ok(dipakai.length > 0, 'panduan tidak memakai sebarang nilai dinamik');
  assert.deepEqual(dipakai.filter(k => !kunci.has(k)), []);
});

test('panduan tidak menulis terus nilai yang dibaca daripada kod', () => {
  // Waktu bilik & had tempahan mesti melalui {{...}} supaya kekal tepat apabila kod berubah
  for (const literal of ['07:30', '17:00', '7:30 pagi', '5:00 petang', '60 hari', '14 hari']) {
    assert.ok(!panduan.includes(literal), `gantikan "${literal}" dengan nilai {{...}} dalam panduan`);
  }
});

test('setiap aplikasi dalam Portal diterangkan', (t) => {
  const apps = [...html.matchAll(/<span class="app-nama">([^<]+)<\/span>/g)].map(m => m[1].trim());
  if (!apps.length) {
    // Tiada halaman Portal: panduan tidak boleh menerangkan Portal yang belum wujud
    assert.ok(!/Portal PPD Dalat/.test(panduan), 'panduan menyebut Portal tetapi index.html tiada Portal');
    return t.skip('tiada halaman Portal dalam index.html');
  }
  assert.deepEqual(tiadaDalamPanduan(apps), []);
});

test('setiap tab navigasi pengguna diterangkan', () => {
  const nav = html.slice(html.indexOf('<nav id="app-nav">'), html.indexOf('</nav>', html.indexOf('<nav id="app-nav">')));
  const label = [...nav.matchAll(/<span[^>]*>([^<]+)<\/span>/g)].map(m => m[1].trim()).filter(Boolean);
  assert.ok(label.length >= 6);
  assert.deepEqual(tiadaDalamPanduan(label), []);
});

test('setiap tab panel admin diterangkan', () => {
  const tabs = [...html.matchAll(/onclick="switchAdminTab\('[a-z]+',this\)"><i[^>]*><\/i> (?:<span[^>]*>)?([^<]+)/g)].map(m => m[1].trim());
  assert.ok(tabs.length >= 8);
  assert.deepEqual(tiadaDalamPanduan(tabs), []);
});

test('setiap pilihan Tujuan Pergerakan diterangkan', () => {
  const dl = html.slice(html.indexOf('<datalist id="tujuan-datalist">'), html.indexOf('</datalist>'));
  const pilihan = [...dl.matchAll(/<option value="([^"]+)">/g)].map(m => m[1]);
  assert.ok(pilihan.length >= 8);
  assert.deepEqual(tiadaDalamPanduan(pilihan), []);
});

test('setiap jenis cuti diterangkan', () => {
  const m = html.match(/const JENIS_CUTI = \[([\s\S]*?)\];/);
  assert.ok(m, 'JENIS_CUTI tidak dijumpai');
  const jenis = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  assert.deepEqual(tiadaDalamPanduan(jenis), []);
});

test('setiap pane e-Tempahan diterangkan', () => {
  const pane = [...html.matchAll(/onclick="tpSetPane\('[a-z]+'\)"[^>]*>(?:\s*<i[^>]*><\/i>)?\s*([^<]+)</g)].map(m => m[1].replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.ok(pane.length >= 3, 'pane e-Tempahan tidak dijumpai');
  assert.deepEqual(tiadaDalamPanduan(pane), []);
});

test('mesej ralat tempahan utama selari dengan panduan', () => {
  // Peraturan yang dikuatkuasa pelayan mesti disebut dalam panduan
  assert.ok(/hari yang sama/.test(server) && ada('hari yang sama'));
  assert.ok(/Ulang/.test(server) && ada('Ulang'));
  assert.ok(/Bersemuka atau Hybrid/.test(server) && ada('Hybrid'));
  assert.ok(tempahanJs.length > 0);
});

test('tab dan tindakan pantas e-Minit diterangkan', (t) => {
  const fail = path.join(ROOT, 'eminit.html');
  if (!fs.existsSync(fail)) return t.skip('tiada eminit.html');
  const eminit = fs.readFileSync(fail, 'utf8');
  const tab = [...eminit.matchAll(/<button data-v="\w+"[^>]*><i[^>]*><\/i>\s*([^<]+)<\/button>/g)].map(m => m[1].trim());
  assert.ok(tab.length >= 4, 'tab e-Minit tidak dijumpai dalam eminit.html');
  assert.deepEqual(tiadaDalamPanduan(tab), []);
  const modul = fs.readFileSync(path.join(ROOT, 'server', 'eminit.js'), 'utf8');
  const tag = [...modul.match(/const TAG = \{([\s\S]*?)\};/)[1].matchAll(/:\s*'([^']+)'/g)].map(m => m[1].split(' – ')[0]);
  assert.ok(tag.length >= 6, 'tindakan pantas tidak dijumpai dalam server/eminit.js');
  assert.deepEqual(tiadaDalamPanduan(tag), []);
});
