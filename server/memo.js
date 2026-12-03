// Memo rasmi Pasukan Teknikal (e-Tempahan) mengikut format Memo Dalaman KPM (GP Penulisan Surat Rasmi & Memo, BKP 12.2024):
// MEMO / nama pejabat (tanpa logo), Kepada (atau SEPERTI SENARAI EDARAN bagi pasukan ramai), Daripada, Salinan Kepada, Ruj. Kami, Tarikh, Perkara (huruf besar, tebal,
// tiada garisan), "Tuan/Puan,", perenggan bernombor, butiran Tarikh/Tempat/Masa, "Sekian.", nama pengirim
// huruf besar tebal, nota penyedia dokumen (italik, kecil). Teks Arial/Helvetica, sama rata kiri dan kanan.
// Satu model kandungan digunakan untuk PDF (lampiran e-mel), badan e-mel ringkas dan pratonton HTML.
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
// Kod ringkas tempahan (aksara alfanumerik sahaja, tanpa "_" daripada id)
const kodTempahan = t => String(t.id).replace(/[^A-Za-z0-9]/g, '').slice(-8).toUpperCase();
// Nombor rujukan: ikut surat rasmi program yang diisi pemohon; jika kosong, rujukan sistem
const rujukan = t => String(t.ruj_memo || '').trim() || `${RUJ_PREFIX}/${kodTempahan(t)}`;
const PPD_NAMA = 'Pejabat Pendidikan Daerah Dalat';
const isPPD = jawatan => /^\s*pegawai pendidikan daerah\b/i.test(jawatan || '');

// Teks bercampur: senarai [teks, tebal?]
const B = s => [String(s), true];
const N = s => [String(s), false];

/**
 * Model kandungan memo. kind: 'lantik' | 'pindaan' | 'batal'.
 * t: { id, tujuan, mula, tamat, mod_program, penumpang, bantuan_teknikal, peralatan[], peralatan_lain, ruj_memo }
 * aset: { nama }, pegawai: { nama, jawatan, sektor, email }, pemohon: { nama, jawatan, sektor, email },
 * ketua: [{ nama, jawatan, sektor }] — ketua sektor pegawai teknikal (penerima salinan; boleh lebih seorang)
 */
function memoModel(kind, { t, aset, pegawai, pemohon, ketua, penandatangan, pasukan }, opts = {}) {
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
  const ketuaList = Array.isArray(ketua) ? ketua : ketua ? [ketua] : [];
  const pas = Array.isArray(pasukan) ? pasukan.filter(p => p && p.nama) : [];
  // Pasukan ramai: memo yang sama kepada semua ahli (Kepada: SEPERTI SENARAI EDARAN).
  // Pembatalan individu (pegawai dikeluarkan / diganti) kekal kepada pegawai itu sahaja.
  const edaran = pas.length > 1 && (kind !== 'batal' || t.status === 'dibatalkan') ? pas : null;
  // Penandatangan: ketua sektor (Timbalan PPD) atau PPD, ikut pilihan pemohon
  const ttd = penandatangan && penandatangan.nama ? penandatangan : null;
  const ttdPPD = !!ttd && isPPD(ttd.jawatan);
  // Kepala memo: Timbalan PPD menggunakan nama sektor di atas nama pejabat; PPD hanya nama pejabat
  const kepala = [ttdPPD ? PEJABAT : (sektor || PEJABAT), PEJABAT]
    .map(x => x.toUpperCase()).filter((x, i, a) => a.indexOf(x) === i);

  const header = [
    ['Kepada', edaran ? [[B('SEPERTI SENARAI EDARAN')]]
      : [[B(String(pegawai.nama).toUpperCase())], ...(pegawai.jawatan ? [[N(pegawai.jawatan)]] : [])]],
    // Daripada: sektor / unit pemohon sahaja (tanpa jawatan atau nama)
    ['Daripada', [[N(sektor || PPD_NAMA)]]],
    // Salinan kepada sektor / unit pegawai yang ditugaskan (nama sektor sahaja, tanpa jawatan atau nama ketua)
    ['Salinan Kepada', [...new Set((ketuaList.length ? ketuaList.map(k => k.sektor || pegawai.sektor) : [pegawai.sektor])
      .map(sektorPenuh).filter(Boolean))].map(x => [N(x)]).concat(ketuaList.length || pegawai.sektor ? [] : [[N(PPD_NAMA)]])],
    ['Ruj. Kami', [[N(rujukan(t))]]],
    ['Tarikh', [[N(tarikhHantar)]]],
    ['Perkara', [[B(perkara)]]],
  ];
  const butiran = [
    ['Program', program],
    ['Tarikh', tarikhProgram(t.mula, t.tamat)],
    ['Tempat', `${aset.nama}, Pejabat Pendidikan Daerah Dalat`],
    ['Masa', masaProgram(t.mula, t.tamat)],
    ...(mod ? [['Mod', mod]] : []),
    ...(t.penumpang != null ? [['Peserta', `${t.penumpang} orang`]] : []),
  ];

  // Blok badan: { type: 'para', runs } bernombor 2, 3, ...; { type: 'butiran' }; { type: 'list', items }
  const body = [];
  if (kind === 'batal') {
    body.push({ type: 'para', runs: [N('Dimaklumkan bahawa penugasan tuan/puan sebagai Pasukan Teknikal bagi program berikut adalah '),
      B('dibatalkan'), N(opts.sebabBatal ? ` kerana ${opts.sebabBatal}:` : ':')] });
    body.push({ type: 'butiran' });
    body.push({ type: 'para', runs: [N('Sehubungan dengan itu, tuan/puan tidak perlu lagi melaksanakan tugasan tersebut. Persediaan peralatan bagi program ini juga tidak lagi diperlukan.')] });
  } else {
    body.push({ type: 'para', runs: kind === 'pindaan'
      ? [N('Dimaklumkan bahawa terdapat '), B('pindaan butiran'), N(' bagi program yang tuan/puan telah ditugaskan sebagai Pasukan Teknikal. Butiran terkini program adalah seperti berikut:')]
      : [N(`Sukacita dimaklumkan bahawa ${sektor || 'Pejabat Pendidikan Daerah Dalat'} akan melaksanakan program seperti ketetapan berikut:`)] });
    body.push({ type: 'butiran' });
    body.push({ type: 'para', runs: [N('Sehubungan dengan itu, tuan/puan '), B('ditugaskan sebagai Pasukan Teknikal'), N(' bagi program tersebut.'),
      ...(t.bantuan_teknikal ? [N(' Bentuk bantuan teknikal yang diperlukan ialah '), B(t.bantuan_teknikal), N('.')] : [])] });
    // Pasukan lebih daripada seorang: senaraikan semua ahli (ketua ditanda)
    if (pas.length > 1) {
      body.push({ type: 'para', runs: [N('Pasukan Teknikal bagi program ini terdiri daripada '), B(`${pas.length} orang pegawai`), N(' seperti berikut:')] });
      body.push({ type: 'list', items: pas.map(p => `${String(p.nama).toUpperCase()}${p.ketua ? ' (Ketua Pasukan)' : ''}`) });
    }
    if (alat.length) {
      body.push({ type: 'para', runs: [N('Tuan/Puan juga dimohon untuk membuat persediaan awal peralatan berikut di '), B(aset.nama), N(' sebelum program bermula:')] });
      body.push({ type: 'list', items: alat });
    }
    body.push({ type: 'para', runs: [N('Sekiranya tuan/puan tidak dapat melaksanakan tugasan ini pada masa yang ditetapkan, '),
      B(`tuan/puan perlu memaklumkan kepada ${pemohon.nama}`), N(' melalui e-mel '), B(pemohon.email || '-'),
      N(' secepat mungkin supaya pegawai Pasukan Teknikal lain dapat ditetapkan.')] });
  }

  return {
    kind, perkara, rujukan: rujukan(t), tarikhHantar, header, butiran, body, alat, program, kepala,
    edaran: edaran ? edaran.map(p => ({ nama: String(p.nama).toUpperCase(), ketua: !!p.ketua, jawatan: p.jawatan || '', sektor: sektorPenuh(p.sektor) })) : null,
    // Tandatangan: ketua sektor / PPD yang dipilih (sektor = sektor pemohon); jika tiada (tempahan lama), pemohon
    pengirim: ttd
      ? { nama: String(ttd.nama).toUpperCase(), jawatan: ttd.jawatan || '', sektor: ttdPPD ? '' : sektor }
      : { nama: String(pemohon.nama).toUpperCase(), jawatan: pemohon.jawatan || '', sektor },
    penyedia: `e-Gerak PPD Dalat/e-Tempahan/${kodTempahan(t)}`,
    tempat: aset.nama, tarikhProgram: tarikhProgram(t.mula, t.tamat), masaProgram: masaProgram(t.mula, t.tamat),
  };
}

// Baris di bawah nama penandatangan: jawatan, sektor, "b.p. Pegawai Pendidikan Daerah" (selain PPD sendiri),
// kemudian nama jabatan. Nama jabatan tidak diulang jika jawatan sudah menyebut PPD Dalat.
function sigLines(p) {
  const lines = [p.jawatan, p.sektor].filter(Boolean);
  if (!isPPD(p.jawatan)) lines.push('b.p. Pegawai Pendidikan Daerah');
  if (!lines.some(x => /daerah dalat/i.test(x))) lines.push(PPD_NAMA);
  return lines;
}

// ── PDF (A4) ────────────────────────────────────────────────────────────────
function renderPdf(m) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 56, bottom: 72, left: 72, right: 64 }, bufferPages: true,
      info: { Title: `Memo — ${m.perkara}`, Author: 'e-Gerak PPD Dalat', Subject: m.rujukan },
    });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    // Muka surat seterusnya: ruang di atas untuk nombor rujukan (ditulis di kiri atas setiap helaian)
    const ATAS_RUJ = 56;
    doc.options.margins = { ...doc.options.margins, top: ATAS_RUJ + 44 };

    const FS = 14, GAP = 3; // Arial (Helvetica) saiz 14, jarak satu baris
    const L = doc.page.margins.left;
    const W = doc.page.width - L - doc.page.margins.right;
    const font = bold => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(FS);
    // Tulis teks bercampur (tebal/biasa) dalam satu perenggan
    const runs = (rs0, x, y, width, align = 'justify', extra = {}) => {
      // pdfkit membuang ruang di hadapan segmen bersambung: pindahkan ke hujung segmen sebelumnya
      const rs = rs0.map(r => [...r]);
      for (let i = 1; i < rs.length; i++) {
        const lead = rs[i][0].match(/^\s+/);
        if (lead) { rs[i][0] = rs[i][0].slice(lead[0].length); rs[i - 1][0] += ' '; }
      }
      rs.forEach(([txt, bold], i) => {
        font(bold);
        const o = { width, align, lineGap: GAP, continued: i < rs.length - 1, ...extra };
        if (i === 0) doc.text(txt, x, y, o); else doc.text(txt, o);
      });
    };

    const bawah = () => doc.page.height - doc.page.margins.bottom;
    // Perenggan sama rata kiri dan kanan (justify) dengan teks bercampur tebal/biasa.
    // Disusun perkataan demi perkataan kerana justify pdfkit merentasi segmen bersambung meninggalkan ruang besar.
    const TAB = 36; // satu tab selepas nombor perenggan
    const susunBaris = (rs, width, indent) => {
      const words = [];
      for (const [txt, b] of rs) {
        for (const part of String(txt).split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { if (words.length) words[words.length - 1].sp = true; continue; }
          font(b);
          words.push({ t: part, b, w: doc.widthOfString(part), sp: false });
        }
      }
      font(false);
      const sw = doc.widthOfString(' ');
      const lines = [];
      let cur = { words: [], w: 0, avail: width - indent };
      for (const wd of words) {
        const prev = cur.words[cur.words.length - 1];
        const tambah = (prev && prev.sp ? sw : 0) + wd.w;
        if (cur.words.length && cur.w + tambah > cur.avail) {
          lines.push(cur);
          cur = { words: [wd], w: wd.w, avail: width };
        } else { cur.words.push(wd); cur.w += tambah; }
      }
      if (cur.words.length) lines.push(cur);
      return { lines, sw };
    };
    const tinggiBaris = () => { font(false); return doc.currentLineHeight(true) + GAP; };
    const perenggan = (rs, num) => {
      const lh = tinggiBaris();
      const { lines, sw } = susunBaris(rs, W, num ? TAB : 0);
      lines.forEach((ln, li) => {
        if (doc.y + lh > bawah()) doc.addPage();
        const y = doc.y;
        let x = L;
        if (li === 0 && num) { font(false).text(num, L, y, { lineBreak: false }); x = L + TAB; }
        const akhir = li === lines.length - 1;
        const jurang = ln.words.slice(0, -1).filter(w => w.sp).length;
        const lebih = !akhir && jurang ? (ln.avail - ln.w) / jurang : 0;
        ln.words.forEach((wd, wi) => {
          font(wd.b).text(wd.t, x, y, { lineBreak: false });
          x += wd.w + (wd.sp && wi < ln.words.length - 1 ? sw + lebih : 0);
        });
        doc.x = L; doc.y = y + lh;
      });
    };
    const tinggiPerenggan = (rs, num) => susunBaris(rs, W, num ? TAB : 0).lines.length * tinggiBaris();
    // Tajuk: MEMO, kemudian nama pejabat (memo dalaman tanpa logo)
    font(true).text('MEMO', L, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.9);
    for (const k of m.kepala) font(true).text(k, L, doc.y, { width: W, align: 'center' });
    doc.moveDown(1.2);

    // Kepada / Daripada / Salinan Kepada / Ruj. Kami / Tarikh / Perkara
    const colonX = L + 124, valX = L + 140, valW = W - 140;
    for (const [label, lines] of m.header) {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 60) doc.addPage();
      const y0 = doc.y;
      font(false).text(label, L, y0, { width: 122, lineGap: GAP });
      font(false).text(':', colonX, y0, { lineGap: GAP });
      doc.y = y0;
      lines.forEach((ln, i) => runs(ln, valX, i === 0 ? y0 : doc.y, valW, 'left'));
      doc.moveDown(0.55);
    }
    doc.moveDown(0.6);

    font(false).text('Tuan/Puan,', L, doc.y, { width: W, lineGap: GAP });
    doc.moveDown(0.8);
    perenggan([N('Dengan hormatnya saya merujuk kepada perkara di atas.')]);
    doc.moveDown(0.8);

    let n = 1;
    m.body.forEach((blk, bi) => {
      if (blk.type === 'para') {
        const num = `${++n}.`;
        // Ayat pengenalan senarai tidak dipisahkan daripada senarainya (bawa ke muka surat baharu jika perlu)
        const next = m.body[bi + 1];
        const perlu = tinggiPerenggan(blk.runs, num) + (next && next.type !== 'para' ? 2 * tinggiBaris() + 10 : 0);
        if (doc.y + perlu > bawah()) doc.addPage();
        perenggan(blk.runs, num);
        doc.moveDown(0.8);
      } else if (blk.type === 'butiran') {
        const bx = L + 36, bc = L + 120, bv = L + 134, bw = W - 134;
        for (const [k, v] of m.butiran) {
          const y0 = doc.y;
          font(true).text(k, bx, y0, { width: 74, lineGap: GAP });
          font(true).text(':', bc, y0, { lineGap: GAP });
          font(true).text(v, bv, y0, { width: bw, lineGap: GAP });
          doc.moveDown(0.15);
        }
        doc.moveDown(0.7);
      } else if (blk.type === 'list') {
        blk.items.forEach((it, i) => {
          if (doc.y > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
          const y0 = doc.y;
          font(false).text(`${String.fromCharCode(97 + i)}.`, L + 36, y0, { width: 20, lineGap: GAP });
          font(false).text(it, L + 58, y0, { width: W - 58, lineGap: GAP });
        });
        doc.moveDown(0.8);
      }
    });

    perenggan([N('Perhatian dan kerjasama tuan/puan berhubung perkara ini amatlah dihargai dan didahului dengan ucapan terima kasih.')]);
    doc.moveDown(0.8);
    if (doc.y > doc.page.height - doc.page.margins.bottom - 150) doc.addPage();
    font(false).text('Sekian.', L, doc.y, { width: W, lineGap: GAP });
    doc.moveDown(3); // 3 kali jarak
    font(true).text(`(${m.pengirim.nama})`, L, doc.y, { width: W, lineGap: GAP });
    for (const ln of sigLines(m.pengirim)) {
      font(false).text(ln, L, doc.y, { width: W, lineGap: GAP });
    }
    doc.moveDown(1.2);
    doc.font('Helvetica-Oblique').fontSize(8).text(m.penyedia, L, doc.y, { width: W });
    doc.font('Helvetica-Oblique').fontSize(8).fillColor('#444')
      .text('Memo ini dijana secara automatik oleh sistem e-Gerak PPD Dalat dan tidak memerlukan tandatangan.', L, doc.y, { width: W });
    doc.fillColor('#000');

    // Senarai edaran (pasukan lebih daripada seorang) pada muka surat berasingan
    if (m.edaran) {
      doc.addPage();
      font(true).text('SENARAI EDARAN', L, doc.y, { width: W });
      doc.moveDown(1);
      m.edaran.forEach((p, i) => {
        const baris = [[`${p.nama}${p.ketua ? ' (Ketua Pasukan)' : ''}`, true],
          ...[p.jawatan, p.sektor, PPD_NAMA].filter(Boolean).map(x => [x, false])];
        if (doc.y + baris.length * (FS + GAP) > bawah()) doc.addPage();
        const y0 = doc.y;
        font(false).text(`${i + 1}.`, L, y0, { width: 30, lineGap: GAP });
        doc.y = y0;
        baris.forEach(([x, b]) => font(b).text(x, L + 36, doc.y, { width: W - 36, lineGap: GAP }));
        doc.moveDown(0.8);
      });
    }

    // Sambungan muka surat (...2/-) di kanan bawah; nombor & rujukan pada muka surat seterusnya
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const last = i === range.start + range.count - 1;
      if (!last) doc.font('Helvetica').fontSize(FS).text(`...${i + 2}/-`, L, doc.page.height - 64, { width: W, align: 'right' });
      if (i > range.start) {
        doc.font('Helvetica').fontSize(FS).text(m.rujukan, L, ATAS_RUJ, { width: W, align: 'left' });
        doc.font('Helvetica').fontSize(FS).text(String(i + 1), L, doc.page.height - 36, { width: W, align: 'center' });
      }
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}

// ── Badan e-mel ringkas (memo rasmi dalam lampiran PDF) ─────────────────────
function renderCoverEmail(m) {
  const F = 'font-family:Arial,Helvetica,sans-serif;font-size:11pt;line-height:1.55;color:#111;';
  const rows = [['Ruj. Kami', m.rujukan], ['Program', m.program], ['Tarikh', m.tarikhProgram], ['Masa', m.masaProgram], ['Tempat', m.tempat]];
  const intro = m.kind === 'batal'
    ? 'Dimaklumkan bahawa penugasan tuan/puan sebagai Pasukan Teknikal bagi program berikut telah <strong>dibatalkan</strong>.'
    : m.kind === 'pindaan'
      ? 'Dimaklumkan bahawa terdapat <strong>pindaan butiran</strong> bagi program yang tuan/puan ditugaskan sebagai Pasukan Teknikal.'
      : 'Tuan/Puan telah <strong>ditugaskan sebagai Pasukan Teknikal</strong> bagi program berikut.';
  const html = `<div style="${F}max-width:640px;">
  <p style="${F}">Tuan/Puan,</p>
  <p style="${F}">${intro} Memo rasmi dilampirkan dalam bentuk <strong>PDF</strong> untuk rujukan dan simpanan tuan/puan.</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0 14px;">
    ${rows.map(([k, v]) => `<tr><td style="${F}padding:2px 14px 2px 0;color:#555;vertical-align:top;">${k}</td><td style="${F}padding:2px 0;font-weight:bold;">${esc(v)}</td></tr>`).join('')}
  </table>
  <p style="${F}"><strong>Perkara:</strong> ${esc(m.perkara)}</p>
  <p style="${F}color:#555;font-size:9pt;">E-mel ini dijana secara automatik oleh sistem e-Gerak PPD Dalat (e-Tempahan). Sila rujuk lampiran PDF untuk memo penuh.</p>
</div>`;
  const text = ['Tuan/Puan,', '', intro.replace(/<[^>]+>/g, '') + ' Memo rasmi dilampirkan dalam bentuk PDF.', '',
    ...rows.map(([k, v]) => `${k.padEnd(10)}: ${v}`), '', `Perkara: ${m.perkara}`].join('\n');
  return { html, text };
}

// ── Pratonton HTML (paparan memo penuh) ─────────────────────────────────────
function renderHtml(m, { logoSrc } = {}) {
  const F = 'font-family:Arial,Helvetica,sans-serif;font-size:14pt;line-height:1.5;color:#000;';
  const runsHtml = rs => rs.map(([x, b]) => b ? `<strong>${esc(x)}</strong>` : esc(x)).join('');
  const row = (label, lines) => `<tr><td style="${F}width:170px;vertical-align:top;padding:0 0 12px 0;">${label}</td>
    <td style="${F}width:24px;vertical-align:top;padding:0 0 12px 0;">:</td><td style="${F}vertical-align:top;padding:0 0 12px 0;">${lines.map(runsHtml).join('<br>')}</td></tr>`;
  let n = 1;
  const body = m.body.map(blk => {
    if (blk.type === 'para') return `<p style="${F}text-align:justify;margin:0 0 16px 0;">${++n}.<span style="display:inline-block;width:36px;"></span>${runsHtml(blk.runs)}</p>`;
    if (blk.type === 'list') return `<ol type="a" style="${F}margin:-8px 0 16px 0;padding-left:72px;">${blk.items.map(x => `<li style="${F}">${esc(x)}</li>`).join('')}</ol>`;
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 16px 48px;border-collapse:collapse;">
      ${m.butiran.map(([k, v]) => `<tr><td style="${F}font-weight:bold;width:110px;vertical-align:top;padding:2px 0;">${k}</td>
        <td style="${F}font-weight:bold;width:24px;vertical-align:top;padding:2px 0;">:</td>
        <td style="${F}font-weight:bold;vertical-align:top;padding:2px 0;">${esc(v)}</td></tr>`).join('')}</table>`;
  }).join('');
  return `<!doctype html><html lang="ms"><head><meta charset="utf-8"><title>Memo</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f4f6;">
<div style="max-width:720px;margin:0 auto;background:#fff;padding:40px 48px;border:1px solid #d1d5db;">
  <p style="${F}text-align:center;font-weight:bold;margin:0 0 24px 0;">MEMO</p>
  <p style="${F}text-align:center;font-weight:bold;margin:0 0 28px 0;">${m.kepala.map(esc).join('<br>')}</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;">${m.header.map(([l, lines]) => row(l, lines)).join('')}</table>
  <p style="${F}margin:20px 0 16px 0;">Tuan/Puan,</p>
  <p style="${F}text-align:justify;margin:0 0 16px 0;">Dengan hormatnya saya merujuk kepada perkara di atas.</p>
  ${body}
  <p style="${F}text-align:justify;margin:0 0 16px 0;">Perhatian dan kerjasama tuan/puan berhubung perkara ini amatlah dihargai dan didahului dengan ucapan terima kasih.</p>
  <p style="${F}margin:0 0 64px 0;">Sekian.</p>
  <p style="${F}font-weight:bold;margin:0;">(${esc(m.pengirim.nama)})</p>
  ${sigLines(m.pengirim).map(x => `<p style="${F}margin:0;">${esc(x)}</p>`).join('')}
  <p style="font-family:Arial,Helvetica,sans-serif;font-size:8pt;font-style:italic;margin:28px 0 0 0;">${esc(m.penyedia)}</p>
  <p style="font-family:Arial,Helvetica,sans-serif;font-size:8pt;font-style:italic;color:#555;margin:6px 0 0 0;">Memo ini dijana secara automatik oleh sistem e-Gerak PPD Dalat dan tidak memerlukan tandatangan.</p>
  ${m.edaran ? `<div style="border-top:1px dashed #9ca3af;margin:32px 0 0 0;padding-top:24px;">
    <p style="${F}font-weight:bold;margin:0 0 16px 0;">SENARAI EDARAN</p>
    ${m.edaran.map((p, i) => `<p style="${F}margin:0 0 14px 0;padding-left:36px;text-indent:-36px;">${i + 1}.<span style="display:inline-block;width:26px;"></span><strong>${esc(p.nama)}${p.ketua ? ' (Ketua Pasukan)' : ''}</strong>${[p.jawatan, p.sektor, PPD_NAMA].filter(Boolean).map(x => '<br>' + esc(x)).join('')}</p>`).join('')}
  </div>` : ''}
</div></body></html>`;
}

function renderText(m) {
  const flat = lines => lines.map(l => l.map(([x]) => x).join('')).join('; ');
  return [
    'MEMO', ...m.kepala, '',
    ...m.header.map(([l, lines]) => `${l.padEnd(15)}: ${flat(lines)}`), '',
    ...m.butiran.map(([k, v]) => `${k.padEnd(8)}: ${v}`),
    ...(m.alat.length && m.kind !== 'batal' ? ['', 'Peralatan: ' + m.alat.join('; ')] : []),
    '', 'Sekian.', '', `(${m.pengirim.nama})`,
    ...(m.edaran ? ['', 'SENARAI EDARAN', ...m.edaran.map((p, i) => `${i + 1}. ${p.nama}${p.ketua ? ' (Ketua Pasukan)' : ''}`)] : []),
  ].join('\n');
}

/**
 * Bina memo lengkap. opts: { sebabBatal, tarikhHantar, logoSrc (pratonton HTML), logoPath (PDF) }
 * Pulangkan { subject, perkara, rujukan, filename, html (pratonton), text, cover: { html, text }, pdf(): Promise<Buffer> }
 */
function buildMemo(kind, data, opts = {}) {
  const m = memoModel(kind, data, opts);
  const safeRuj = m.rujukan.replace(/[^A-Za-z0-9.-]+/g, '_').replace(/_+/g, '_');
  return {
    // Tajuk e-mel dalam huruf biasa (tajuk huruf besar sepenuhnya lazim ditanda spam); Perkara dalam PDF kekal huruf besar
    subject: `Memo: ${({ lantik: 'Penugasan sebagai Pasukan Teknikal bagi', pindaan: 'Pindaan butiran penugasan Pasukan Teknikal bagi',
      batal: 'Pembatalan penugasan Pasukan Teknikal bagi' })[m.kind] || 'Pasukan Teknikal bagi'} ${m.program}`,
    perkara: m.perkara,
    rujukan: m.rujukan,
    filename: `Memo_Pasukan_Teknikal_${safeRuj}.pdf`,
    html: renderHtml(m, { logoSrc: opts.logoSrc }),
    text: renderText(m),
    cover: renderCoverEmail(m),
    pdf: () => renderPdf(m),
  };
}

module.exports = { buildMemo, tarikhPenuh, masaBM };
