// Memo rasmi Pasukan Teknikal (e-Tempahan) mengikut format Memo Dalaman KPM:
// MEMO / nama pejabat, Kepada, Daripada, Salinan Kepada, Ruj. Kami, Tarikh, Perkara (huruf besar, tebal,
// tiada garisan), "Tuan/Puan,", perenggan bernombor, butiran Tarikh/Tempat/Masa, "Sekian.", nama pengirim
// huruf besar tebal, nota penyedia dokumen (italik, kecil). Teks Arial 14, sama rata kiri dan kanan.
'use strict';

const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const SEKTOR_PENUH = {
  SPr: 'Sektor Perancangan', SPb: 'Sektor Pembelajaran', SPbM: 'Sektor Pembangunan Murid',
  SP: 'Sektor Pengurusan', SPS: 'Sektor Pengurusan Sekolah', SPP: 'Sektor Pentaksiran dan Peperiksaan',
  SPsK: 'Sektor Psikologi dan Kaunseling', PTIS: 'Pasukan Teknikal ICT Sekolah',
};
const PEJABAT = 'PEJABAT PENDIDIKAN DAERAH DALAT';
const RUJ_PREFIX = process.env.MEMO_RUJ_PREFIX || 'PPD.DLT.e-Tempahan';

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 'YYYY-MM-DD' → '8 Disember 2026 (Selasa)'
function tarikhPenuh(ds, withDay = true) {
  const d = new Date(ds + 'T00:00:00Z');
  const t = `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return withDay ? `${t} (${HARI[d.getUTCDay()]})` : t;
}
// 'HH:MM' → '9.00 pagi', '12.30 tengah hari', '2.00 petang', '8.00 malam'
function masaBM(hm) {
  const [h, m] = hm.split(':').map(Number);
  const waktu = h < 12 ? 'pagi' : h < 14 ? 'tengah hari' : h < 19 ? 'petang' : 'malam';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}.${String(m).padStart(2, '0')} ${waktu}`;
}
function tarikhProgram(mula, tamat) {
  const d1 = mula.slice(0, 10), d2 = tamat.slice(0, 10);
  return d1 === d2 ? tarikhPenuh(d1) : `${tarikhPenuh(d1)} hingga ${tarikhPenuh(d2)}`;
}
const masaProgram = (mula, tamat) => `${masaBM(mula.slice(11))} – ${masaBM(tamat.slice(11))}`;
const sektorPenuh = k => SEKTOR_PENUH[k] || k || '';
// Nombor rujukan: ikut surat rasmi program yang diisi pemohon; jika kosong, rujukan sistem
const rujukan = t => String(t.ruj_memo || '').trim() || `${RUJ_PREFIX}/${String(t.id).slice(-8).toUpperCase()}`;

/**
 * Bina memo. kind: 'lantik' | 'pindaan' | 'batal'.
 * t: { id, tujuan, mula, tamat, mod_program, penumpang, bantuan_teknikal, peralatan[], peralatan_lain }
 * aset: { nama }, pegawai: { nama, jawatan, sektor, email }, pemohon: { nama, jawatan, sektor, email },
 * ketua: [{ nama, jawatan, sektor }] — ketua sektor pegawai teknikal (penerima salinan; boleh lebih seorang)
 * opts: { sebabBatal, tarikhHantar ('YYYY-MM-DD'), logoSrc (lalai 'cid:logo-ppd' — logo dibenam dalam e-mel) }
 */
function buildMemo(kind, { t, aset, pegawai, pemohon, ketua }, opts = {}) {
  const F = 'font-family:Arial,Helvetica,sans-serif;font-size:14pt;line-height:1.5;color:#000;';
  const logoSrc = opts.logoSrc === undefined ? 'cid:logo-ppd' : opts.logoSrc;
  const program = String(t.tujuan || '').trim();
  const perkara = {
    lantik: `PENUGASAN SEBAGAI PASUKAN TEKNIKAL BAGI ${program}`,
    pindaan: `PINDAAN BUTIRAN PENUGASAN PASUKAN TEKNIKAL BAGI ${program}`,
    batal: `PEMBATALAN PENUGASAN PASUKAN TEKNIKAL BAGI ${program}`,
  }[kind].toUpperCase();
  const sektor = sektorPenuh(pemohon.sektor);
  const tarikhHantar = tarikhPenuh(opts.tarikhHantar || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), false);
  const alat = [...(t.peralatan || []), t.peralatan_lain].map(x => String(x || '').trim()).filter(Boolean);
  const mod = t.mod_program === 'hybrid' ? 'Hybrid' : t.mod_program === 'bersemuka' ? 'Bersemuka' : '';
  // Salinan Kepada: Ketua Sektor pegawai teknikal, kemudian pemohon
  const ketuaList = Array.isArray(ketua) ? ketua : ketua ? [ketua] : [];
  const salinan = [
    ...ketuaList.map(k => `Ketua ${sektorPenuh(k.sektor)} (${k.nama})`),
    pemohon.nama,
  ];

  const butiran = [
    ['Program', program],
    ['Tarikh', tarikhProgram(t.mula, t.tamat)],
    ['Tempat', `${aset.nama}, Pejabat Pendidikan Daerah Dalat`],
    ['Masa', masaProgram(t.mula, t.tamat)],
    ...(mod ? [['Mod', mod]] : []),
    ...(t.penumpang != null ? [['Peserta', `${t.penumpang} orang`]] : []),
  ];

  // Perenggan 2, 3, ... (perenggan 1 ialah "Dengan hormatnya..." yang tidak bernombor, seperti format KPM)
  const p = [];
  if (kind === 'batal') {
    p.push(`Dimaklumkan bahawa penugasan tuan/puan sebagai Pasukan Teknikal bagi program berikut adalah <strong>dibatalkan</strong>${opts.sebabBatal ? ` kerana ${esc(opts.sebabBatal)}` : ''}:`);
    p.push('BUTIRAN');
    p.push('Sehubungan dengan itu, tuan/puan tidak perlu lagi melaksanakan tugasan tersebut. Persediaan peralatan bagi program ini juga tidak lagi diperlukan.');
  } else {
    p.push(kind === 'pindaan'
      ? `Dimaklumkan bahawa terdapat <strong>pindaan butiran</strong> bagi program yang tuan/puan telah ditugaskan sebagai Pasukan Teknikal. Butiran terkini program adalah seperti berikut:`
      : `Sukacita dimaklumkan bahawa ${esc(sektor || 'Pejabat Pendidikan Daerah Dalat')} akan melaksanakan program seperti ketetapan berikut:`);
    p.push('BUTIRAN');
    p.push(`Sehubungan dengan itu, tuan/puan <strong>ditugaskan sebagai Pasukan Teknikal</strong> bagi program tersebut.${t.bantuan_teknikal ? ` Bentuk bantuan teknikal yang diperlukan ialah <strong>${esc(t.bantuan_teknikal)}</strong>.` : ''}`);
    if (alat.length) {
      p.push(`Tuan/Puan juga dimohon untuk membuat persediaan awal peralatan berikut di <strong>${esc(aset.nama)}</strong> sebelum program bermula:`
        + `<ol type="a" style="${F}margin:8px 0 0 0;padding-left:40px;">${alat.map(x => `<li style="${F}">${esc(x)}</li>`).join('')}</ol>`);
    }
    p.push(`Sekiranya tuan/puan tidak dapat melaksanakan tugasan ini pada masa yang ditetapkan, <strong>tuan/puan perlu memaklumkan kepada ${esc(pemohon.nama)}</strong> melalui e-mel <strong>${esc(pemohon.email)}</strong> secepat mungkin supaya pegawai Pasukan Teknikal lain dapat ditetapkan.`);
  }

  const row = (label, val) => `<tr><td style="${F}width:170px;vertical-align:top;padding:0 0 12px 0;">${label}</td>
    <td style="${F}width:24px;vertical-align:top;padding:0 0 12px 0;">:</td><td style="${F}vertical-align:top;padding:0 0 12px 0;">${val}</td></tr>`;
  const butiranHtml = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 16px 48px;border-collapse:collapse;">
    ${butiran.map(([k, v]) => `<tr><td style="${F}font-weight:bold;width:110px;vertical-align:top;padding:2px 0;">${k}</td>
      <td style="${F}font-weight:bold;width:24px;vertical-align:top;padding:2px 0;">:</td>
      <td style="${F}font-weight:bold;vertical-align:top;padding:2px 0;">${esc(v)}</td></tr>`).join('')}
  </table>`;
  let n = 1;
  const paras = p.map(x => {
    if (x === 'BUTIRAN') return butiranHtml;
    const num = `${++n}.<span style="display:inline-block;width:36px;"></span>`;
    return `<p style="${F}text-align:justify;margin:0 0 16px 0;">${num}${x}</p>`;
  }).join('');

  const html = `<!doctype html><html lang="ms"><head><meta charset="utf-8"><title>Memo</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f4f6;">
<div style="max-width:720px;margin:0 auto;background:#fff;padding:40px 48px;border:1px solid #d1d5db;">
  ${logoSrc ? `<div style="text-align:center;margin:0 0 18px 0;"><img src="${esc(logoSrc)}" alt="Logo Pejabat Pendidikan Daerah Dalat" width="230" style="width:230px;max-width:55%;height:auto;display:inline-block;border:0;"></div>` : ''}
  <p style="${F}text-align:center;font-weight:bold;margin:0 0 24px 0;">MEMO</p>
  <p style="${F}text-align:center;font-weight:bold;margin:0 0 28px 0;">${PEJABAT}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;">
    ${row('Kepada', `<strong>${esc(String(pegawai.nama).toUpperCase())}</strong>${pegawai.jawatan ? `<br>${esc(pegawai.jawatan)}` : ''}`)}
    ${row('Daripada', `${esc(pemohon.nama)}${pemohon.jawatan ? `<br>${esc(pemohon.jawatan)}` : ''}${sektor ? `<br>${esc(sektor)}` : ''}`)}
    ${row('Salinan Kepada', salinan.map(esc).join('<br>'))}
    ${row('Ruj. Kami', esc(rujukan(t)))}
    ${row('Tarikh', esc(tarikhHantar))}
    ${row('Perkara', `<strong>${esc(perkara)}</strong>`)}
  </table>
  <p style="${F}margin:20px 0 16px 0;">Tuan/Puan,</p>
  <p style="${F}text-align:justify;margin:0 0 16px 0;">Dengan hormatnya saya merujuk kepada perkara di atas.</p>
  ${paras}
  <p style="${F}text-align:justify;margin:0 0 16px 0;">Perhatian dan kerjasama tuan/puan berhubung perkara ini amatlah dihargai dan didahului dengan ucapan terima kasih.</p>
  <p style="${F}margin:0 0 64px 0;">Sekian.</p>
  <p style="${F}font-weight:bold;margin:0;">(${esc(String(pemohon.nama).toUpperCase())})</p>
  ${pemohon.jawatan ? `<p style="${F}margin:0;">${esc(pemohon.jawatan)}</p>` : ''}
  ${sektor ? `<p style="${F}margin:0;">${esc(sektor)}</p>` : ''}
  <p style="${F}margin:0 0 28px 0;">Pejabat Pendidikan Daerah Dalat</p>
  <p style="font-family:Arial,Helvetica,sans-serif;font-size:8pt;font-style:italic;color:#000;margin:0;">e-Gerak PPD Dalat/e-Tempahan/${esc(String(t.id).slice(-8).toUpperCase())}</p>
  <p style="font-family:Arial,Helvetica,sans-serif;font-size:8pt;font-style:italic;color:#555;margin:6px 0 0 0;">Memo ini dijana secara automatik oleh sistem e-Gerak PPD Dalat dan tidak memerlukan tandatangan.</p>
</div></body></html>`;

  const subject = `MEMO: ${perkara}`;
  const text = [
    'MEMO', PEJABAT, '',
    `Kepada         : ${String(pegawai.nama).toUpperCase()}`,
    `Daripada       : ${pemohon.nama}${sektor ? ', ' + sektor : ''}`,
    `Salinan Kepada : ${salinan.join('; ')}`,
    `Ruj. Kami      : ${rujukan(t)}`,
    `Tarikh         : ${tarikhHantar}`,
    `Perkara        : ${perkara}`, '',
    ...butiran.map(([k, v]) => `${k.padEnd(8)}: ${v}`),
    ...(alat.length && kind !== 'batal' ? ['', 'Peralatan: ' + alat.join('; ')] : []),
    ...(t.bantuan_teknikal && kind !== 'batal' ? ['Bantuan teknikal: ' + t.bantuan_teknikal] : []),
    '', 'Sekian.', '', `(${String(pemohon.nama).toUpperCase()})`,
  ].join('\n');
  return { subject, html, text, perkara, rujukan: rujukan(t) };
}

module.exports = { buildMemo, tarikhPenuh, masaBM };
