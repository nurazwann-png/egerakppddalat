// e-Tempahan: tempahan bot, kenderaan dan bilik (layan diri, tiada kelulusan).
// Bergantung pada global dalam index.html: API_BASE, currentUserSession, adminToken,
// showToast, escapeHtml, mytTodayStr, xlsxDownload, switchTab, toggleMultiday, handleTujuanChange.
'use strict';

const TP_JENIS = {
  kenderaan: { label: 'Kenderaan', icon: 'fa-van-shuttle', desc: 'Van dan pacuan 4 roda PPD' },
  bot: { label: 'Bot', icon: 'fa-ship', desc: 'Bot PPD Dalat' },
  bilik: { label: 'Bilik', icon: 'fa-door-open', desc: 'Bilik mesyuarat, dewan & studio' },
};
// Susunan paparan jenis tempahan
const TP_JENIS_SUSUN = ['bilik', 'kenderaan', 'bot'];
const TP_HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const TP_KURANG_LABEL = { aset: 'aset', tarikh: 'tarikh', 'masa mula': 'masa mula', 'masa tamat': 'masa tamat', tujuan: 'tujuan' };

const tpAddDays = (ds, n) => { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const tpMonday = ds => tpAddDays(ds, -((new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7));
const tpDow = ds => new Date(ds + 'T00:00:00Z').getUTCDay();
const tpDate = ds => `${ds.slice(8, 10)}/${ds.slice(5, 7)}/${ds.slice(0, 4)}`;
const tpNowDt = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16);
const tpEsc = s => escapeHtml(s == null ? '' : String(s));
function tpRange(mula, tamat) {
  const d1 = mula.slice(0, 10), d2 = tamat.slice(0, 10);
  return d1 === d2
    ? `${TP_HARI[tpDow(d1)]}, ${tpDate(d1)}, ${mula.slice(11)}–${tamat.slice(11)}`
    : `${tpDate(d1)} ${mula.slice(11)} – ${tpDate(d2)} ${tamat.slice(11)}`;
}

const TP_MOD = { bersemuka: 'Bersemuka', hybrid: 'Hybrid' };
const TP_LIST_DAYS = 30;

const tp = {
  jenis: 'bilik',
  jenisDibuka: [],
  peralatanList: [],   // peralatan umum (semua bilik)
  peralatanKhas: {},   // { aset_id: [peralatan khas bilik itu] }
  teknikal: [],
  list: [],
  week: null,
  aset: [],
  tempahan: [],
  mine: [],
  draft: null,
  semak: null,
  extra: {},
  editingId: null,
  admin: { jenis: 'bilik', week: null, aset: [], list: [], pt: [] },
};

// ── API ────────────────────────────────────────────────────────────────────
async function tpApi(path, { method = 'GET', body, admin = false } = {}) {
  const email = tp.actAs || (currentUserSession ? currentUserSession.email : '');
  const sep = path.includes('?') ? '&' : '?';
  const url = admin ? `${API_BASE}${path}` : `${API_BASE}${path}${sep}email=${encodeURIComponent(email)}`;
  const headers = { 'Content-Type': 'application/json' };
  if (admin || (!currentUserSession && typeof adminToken !== 'undefined' && adminToken)) headers['X-Admin-Token'] = adminToken;
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(admin ? body : { ...body, email }) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, ok: res.ok, data: data || {} };
}

// ── Kalendar mingguan (dikongsi staf & admin) ──────────────────────────────
function tpRenderTypes(containerId, current, onPick, only) {
  const entries = Object.entries(TP_JENIS).filter(([k]) => !only || only.includes(k));
  const box = document.getElementById(containerId);
  box.style.display = entries.length > 1 ? '' : 'none';
  box.innerHTML = entries.map(([k, v]) =>
    `<button type="button" class="tp-type-btn ${k === current ? 'active' : ''}" onclick="${onPick}('${k}')">
       <i class="fa-solid ${v.icon}"></i> ${v.label}</button>`).join('');
}

function tpRenderGrid(tableId, { aset, bookings, week, jenis, clickable }) {
  const table = document.getElementById(tableId);
  const today = mytTodayStr();
  const days = (jenis === 'bilik' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6]).map(n => tpAddDays(week, n));
  const list = aset.filter(a => a.jenis === jenis && a.status !== 'tidak_aktif');
  const head = `<thead><tr><th style="width:170px;">${jenis === 'bilik' ? 'Bilik' : 'Aset'}</th>${days.map(d =>
    `<th class="${d === today ? 'tp-today' : ''} ${d < today ? 'tp-past' : ''}">${TP_HARI[tpDow(d)].slice(0, 3)}<span class="tp-th-date">${d.slice(8, 10)}</span></th>`).join('')}</tr></thead>`;
  if (!list.length) {
    table.innerHTML = `${head}<tbody><tr><td colspan="${days.length + 1}" class="tp-empty" style="text-align:center;">Tiada ${TP_JENIS[jenis].label.toLowerCase()} untuk ditempah. Admin boleh menambah aset dalam panel admin.</td></tr></tbody>`;
    return;
  }
  const rows = list.map(a => {
    const meta = [a.butiran, a.kapasiti ? `${a.kapasiti} orang` : ''].filter(Boolean).join(' · ');
    const badge = a.status === 'penyelenggaraan' ? ' <span class="tp-badge tp-badge-warn">Penyelenggaraan</span>' : '';
    const cells = days.map(d => {
      const dayStart = d + 'T00:00', dayEnd = tpAddDays(d, 1) + 'T00:00';
      const chips = bookings
        .filter(b => b.aset_id === a.id && b.mula < dayEnd && b.tamat > dayStart)
        .map(b => {
          const s = b.mula > dayStart ? b.mula.slice(11) : '00:00';
          const e = b.tamat < dayEnd ? b.tamat.slice(11) : '24:00';
          return tpChipHtml(b, s, e);
        }).join('');
      const canBook = clickable && a.status === 'aktif' && d >= today;
      // Bilik: papar slot kosong (dalam waktu tempahan, selepas masa persediaan/mengemas) yang boleh diklik
      const dow = tpDow(d);
      const tutup = a.jenis === 'bilik' ? tpDitutup(a.id, d) : null;
      const free = canBook && a.jenis === 'bilik' && dow !== 0 && dow !== 6 && !tutup
        ? tpSlotKosong(bookings.filter(b => b.aset_id === a.id && b.mula < dayEnd && b.tamat > dayStart), d)
            .map(([s, e]) => `<button type="button" class="tp-free" onclick="event.stopPropagation();tpOpenForm({ aset_id: '${a.id}', jenis: 'bilik', tarikh: '${d}', masa_mula: '${s}', masa_tamat: '${e}' })" title="Slot kosong — tempah ${tpEsc(a.nama)} ${s}–${e}"><i class="fa-solid fa-plus"></i> ${s}–${e}</button>`).join('')
        : '';
      return `<td class="tp-cell ${d === today ? 'tp-today' : ''} ${d < today ? 'tp-past' : ''} ${canBook && a.jenis !== 'bilik' ? 'tp-cell-click' : ''}"
        ${canBook && a.jenis !== 'bilik' ? `onclick="tpOpenForm({ aset_id: '${a.id}', jenis: '${a.jenis}', tarikh: '${d}' })" title="Tempah ${tpEsc(a.nama)} pada ${tpDate(d)}"` : ''}>${chips}${tutup ? `<span class="tp-closed" title="${tpEsc(tutup.sebab)}"><i class="fa-solid fa-lock"></i> Ditutup: ${tpEsc(tutup.sebab)}</span>` : ''}${free}</td>`;
    }).join('');
    return `<tr><td class="tp-aset-cell"><div class="tp-aset-name">${tpEsc(a.nama)}${badge}</div>${meta ? `<div class="tp-aset-meta">${tpEsc(meta)}</div>` : ''}</td>${cells}</tr>`;
  }).join('');
  table.innerHTML = `${head}<tbody>${rows}</tbody>`;
}

// Slot kosong bilik pada satu hari: [mula, tamat] program yang masih boleh ditempah (minimum 30 minit)
function tpSlotKosong(dayBookings, d) {
  const w = tp.waktuBilik || { mula: '07:30', tamat: '17:00', sedia_minit: 30, kemas_minit: 15 };
  const toMin = hm => parseInt(hm.slice(0, 2), 10) * 60 + parseInt(hm.slice(3, 5), 10);
  const toHm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const gap = w.sedia_minit + w.kemas_minit;
  let start = toMin(w.mula);
  const end = toMin(w.tamat);
  // Hari ini: slot bermula dari sekarang (dibundarkan ke 15 minit seterusnya)
  if (d === mytTodayStr()) { const n = toMin(tpNowDt().slice(11)); start = Math.max(start, Math.ceil(n / 15) * 15); }
  const busy = dayBookings.map(b => [b.mula.slice(0, 10) < d ? 0 : toMin(b.mula.slice(11)), b.tamat.slice(0, 10) > d ? 1440 : toMin(b.tamat.slice(11))])
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  let cur = start;
  for (const [s, e] of busy) {
    const until = Math.min(end, s - gap);
    if (until - cur >= 30) out.push([toHm(cur), toHm(until)]);
    cur = Math.max(cur, e + gap);
  }
  if (end - cur >= 30) out.push([toHm(cur), toHm(end)]);
  return out;
}

function tpWeekLabel(week, jenis) {
  return `${tpDate(week)} – ${tpDate(tpAddDays(week, jenis === 'bilik' ? 4 : 6))}`;
}

// Petak tempahan: masa, nama program dan sektor (nama pemohon dalam tooltip)
function tpChipHtml(b, s, e) {
  const who = b.nama ? `${b.nama}${b.sektor ? ` (${b.sektor})` : ''}` : '';
  return `<span class="tp-chip ${b.milik_saya ? 'tp-chip-mine' : ''}" title="${tpEsc([b.tujuan, who].filter(Boolean).join(' — '))}">
    <span class="tp-chip-time">${s}–${e}</span><b>${tpEsc(b.tujuan || 'Ditempah')}</b>${b.sektor ? `<span class="tp-chip-sek">${tpEsc(b.sektor)}</span>` : ''}</span>`;
}

// ── Tab dalaman e-Tempahan ──
function tpSetPane(pane) {
  tp.pane = pane;
  document.querySelectorAll('#tp-content .tp-tab').forEach(b => {
    const on = b.dataset.pane === pane;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  for (const k of ['tempah', 'saya', 'senarai']) {
    const el = document.getElementById(`tp-pane-${k}`);
    if (el) el.style.display = k === pane ? '' : 'none';
  }
}

// ── Paparan harian (telefon): pilih hari, senarai bilik dengan tempahan & slot kosong ──
function tpRenderDay() {
  const strip = document.getElementById('tp-day-strip');
  const box = document.getElementById('tp-day-rooms');
  if (!strip || !box) return;
  const today = mytTodayStr();
  const days = [0, 1, 2, 3, 4].map(n => tpAddDays(tp.week, n));
  // Hari lalai: hari ini, atau hari bekerja seterusnya jika waktu tempahan hari ini sudah tamat
  const tamatHariIni = tpNowDt().slice(11) >= ((tp.waktuBilik || {}).tamat || '17:00');
  if (!tp.hari || !days.includes(tp.hari)) tp.hari = days.find(d => d > today || (d === today && !tamatHariIni)) || days[days.length - 1];
  strip.innerHTML = days.map(d => `<button type="button" role="tab" class="tp-day-btn ${d === tp.hari ? 'active' : ''} ${d < today ? 'past' : ''}"
      aria-selected="${d === tp.hari}" onclick="tp.hari='${d}';tpRenderDay()">${TP_HARI[tpDow(d)].slice(0, 3)}<b>${d.slice(8, 10)}</b></button>`).join('');
  const d = tp.hari;
  const dayStart = d + 'T00:00', dayEnd = tpAddDays(d, 1) + 'T00:00';
  const rooms = tp.aset.filter(a => a.jenis === 'bilik' && a.status !== 'tidak_aktif');
  if (!rooms.length) { box.innerHTML = tpEmptyState('fa-door-closed', 'Tiada bilik untuk ditempah.'); return; }
  box.innerHTML = rooms.map(a => {
    const list = tp.tempahan.filter(b => b.aset_id === a.id && b.mula < dayEnd && b.tamat > dayStart).sort((x, y) => x.mula.localeCompare(y.mula));
    const chips = list.map(b => tpChipHtml(b, b.mula > dayStart ? b.mula.slice(11) : '00:00', b.tamat < dayEnd ? b.tamat.slice(11) : '24:00')).join('');
    const tutup = tpDitutup(a.id, d);
    const free = a.status === 'aktif' && d >= today && !tutup
      ? tpSlotKosong(list, d).map(([s, e]) => `<button type="button" class="tp-free" onclick="tpOpenForm({ aset_id: '${a.id}', jenis: 'bilik', tarikh: '${d}', masa_mula: '${s}', masa_tamat: '${e}' })">Kosong ${s}–${e} · Tempah</button>`).join('')
      : '';
    return `<div class="tp-day-room">
      <div class="tp-day-room-name">${tpEsc(a.nama)}${a.status === 'penyelenggaraan' ? ' <span class="tp-badge tp-badge-warn">Penyelenggaraan</span>' : ''}</div>
      <div class="tp-day-room-meta">${[a.butiran, a.kapasiti ? `${a.kapasiti} orang` : ''].filter(Boolean).map(tpEsc).join(' · ')}</div>
      ${chips}${tutup ? `<span class="tp-closed"><i class="fa-solid fa-lock"></i> Ditutup: ${tpEsc(tutup.sebab)}</span>` : free || `<div class="tp-day-room-meta"><i class="fa-regular fa-clock"></i> ${d < today || (d === today && tamatHariIni) ? 'Waktu tempahan telah tamat.' : 'Tiada slot kosong.'}</div>`}
    </div>`;
  }).join('');
}

// Keadaan kosong yang memberi panduan
function tpEmptyState(icon, text, cta) {
  return `<div class="tp-empty-state"><i class="fa-solid ${icon}"></i><p>${text}</p>${cta || ''}</div>`;
}
const TP_CTA_TEMPAH = `<button type="button" class="tp-btn tp-btn-outline" onclick="tpSetPane('tempah');tpOpenForm()"><i class="fa-solid fa-plus"></i> Tempah bilik sekarang</button>`;

// Status buka/tutup ditentukan oleh pelayan (TEMPAHAN_DIBUKA)
let tpDibuka = null;
async function tpCheckOpen() {
  if (tpDibuka === null) {
    const r = await tpApi('/tempahan/status');
    tpDibuka = !!(r.ok && r.data.dibuka);
    tp.jenisDibuka = (r.ok && r.data.jenis_dibuka) || [];
    tp.peralatanList = (r.ok && r.data.peralatan) || [];
    tp.peralatanKhas = (r.ok && r.data.peralatan_khas) || {};
    tp.waktuBilik = (r.ok && r.data.waktu_bilik) || { mula: '07:30', tamat: '17:00', sedia_minit: 30, kemas_minit: 15 };
  }
  return tpDibuka;
}
// Admin melihat semua jenis; staf hanya jenis yang dibuka
const tpOpenTypes = () => adminToken && !currentUserSession ? Object.keys(TP_JENIS) : tp.jenisDibuka;

// ── Staf: muat & papar ─────────────────────────────────────────────────────
async function tpLoad() {
  if (!currentUserSession) return;
  const open = await tpCheckOpen();
  document.getElementById('tp-coming-soon').style.display = open ? 'none' : '';
  document.getElementById('tp-content').style.display = open ? '' : 'none';
  if (!open) return;
  if (!tp.jenisDibuka.includes(tp.jenis)) tp.jenis = tp.jenisDibuka[0];
  document.getElementById('tp-soon-note').style.display = 'none'; // dipaparkan pada kad jenis tempahan
  if (!tp.week) tp.week = tpThisWeek();
  tpSetPane(tp.pane || 'tempah');
  const [aset, mine] = await Promise.all([tpApi('/aset'), tpApi('/tempahan/saya'), tpLoadPenutupan()]);
  tp.aset = aset.ok ? aset.data : [];
  tp.mine = mine.ok ? mine.data : [];
  tpFillRoomFilter('tp-l-bilik', tp.aset);
  await Promise.all([tpLoadWeek(), tpRenderRoomStatus(), tpLoadList()]);
  tpRenderMine();
}

async function tpLoadWeek() {
  const r = await tpApi(`/tempahan?from=${tp.week}&to=${tpAddDays(tp.week, 6)}`);
  tp.tempahan = r.ok ? r.data : [];
  document.getElementById('tp-types').style.display = 'none';
  tpRenderJenisPilih();
  document.getElementById('tp-week-label').textContent = tpWeekLabel(tp.week, tp.jenis);
  tpRenderGrid('tp-grid', { aset: tp.aset, bookings: tp.tempahan, week: tp.week, jenis: tp.jenis, clickable: true });
  tpRenderDay();
}

function tpSetJenis(j) {
  if (!(tp.jenisDibuka || []).includes(j)) { showToast(`Tempahan ${TP_JENIS[j].label.toLowerCase()} akan dibuka pada 2027.`, 'error'); return; }
  tp.jenis = j;
  tpLoadWeek();
  if (typeof tpRenderRoomStatus === 'function') tpRenderRoomStatus();
}
// Kad pemilih jenis tempahan (yang belum dibuka dikunci)
function tpRenderJenisPilih() {
  const box = document.getElementById('tp-jenis-pilih');
  if (!box) return;
  const buka = tp.jenisDibuka || [];
  box.innerHTML = TP_JENIS_SUSUN.map(k => {
    const j = TP_JENIS[k];
    const dibuka = buka.includes(k);
    const aktif = dibuka && tp.jenis === k;
    const n = (tp.aset || []).filter(a => a.jenis === k && a.status === 'aktif').length;
    return `<button type="button" role="radio" aria-checked="${aktif}" aria-disabled="${!dibuka}" class="tp-jenis-kad ${aktif ? 'aktif' : ''} ${dibuka ? '' : 'tutup'}" onclick="tpSetJenis('${k}')">
      <span class="tp-jk-ic"><i class="fa-solid ${dibuka ? j.icon : 'fa-lock'}"></i></span>
      <span><b>${j.label}</b><small>${j.desc}</small>
        <small class="tp-jk-status ${dibuka ? 'tp-jk-buka' : 'tp-jk-kunci'}">${dibuka ? `<i class="fa-solid fa-circle-check"></i> Dibuka<span class="tp-jk-penuh">${n ? ` · ${n} ${k === 'bilik' ? 'bilik' : 'unit'}` : ''}</span>` : '<i class="fa-solid fa-lock"></i> <span class="tp-jk-penuh">Akan dibuka </span>2027'}</small></span>
      <i class="fa-solid fa-circle-check tp-jk-tick" aria-hidden="true"></i>
    </button>`;
  }).join('');
  // Kepala halaman & butang mengikut jenis
  const j = TP_JENIS[tp.jenis] || TP_JENIS.bilik;
  const t = document.getElementById('tp-hero-title'); if (t) t.textContent = `e-Tempahan · ${j.label}`;
  const ic = document.getElementById('tp-hero-icon'); if (ic) ic.innerHTML = `<i class="fa-solid ${j.icon}"></i>`;
  const cta = document.getElementById('tp-cta-label'); if (cta) cta.textContent = `Tempah ${j.label}`;
  // Kad status bilik hanya untuk jenis bilik
  const st = document.getElementById('tp-bilik-status'); if (st) st.style.visibility = tp.jenis === 'bilik' ? '' : 'hidden';
}
function tpThisWeek() {
  const t = mytTodayStr(), dow = tpDow(t);
  return tpMonday(dow === 0 || dow === 6 ? tpAddDays(t, 2) : t);
}
function tpShiftWeek(n) { tp.week = n === 0 ? tpThisWeek() : tpAddDays(tp.week, n); tp.hari = null; tpLoadWeek(); }

function tpRenderMine() {
  const box = document.getElementById('tp-mine');
  const now = tpNowDt();
  const upcoming = tp.mine.filter(t => t.status === 'aktif' && t.tamat > now).sort((a, b) => a.mula.localeCompare(b.mula));
  const past = tp.mine.filter(t => t.status === 'aktif' && t.tamat <= now).slice(0, 10);
  const cancelled = tp.mine.filter(t => t.status === 'dibatalkan').slice(0, 5);
  const item = (t, kind) => {
    const j = TP_JENIS[t.aset_jenis] || TP_JENIS.bilik;
    const started = t.mula <= now;
    const badge = kind === 'akan' ? (started ? '<span class="tp-badge tp-badge-ok">Sedang berlangsung</span>' : '<span class="tp-badge tp-badge-ok">Aktif</span>')
      : kind === 'lepas' ? '<span class="tp-badge tp-badge-done">Selesai</span>' : '<span class="tp-badge tp-badge-cancel">Dibatalkan</span>';
    const warn = kind === 'akan' && t.aset_status !== 'aktif'
      ? `<div class="tp-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${tpEsc(t.aset_nama)} ${t.aset_status === 'penyelenggaraan' ? 'dalam penyelenggaraan' : 'tidak lagi aktif'}. Sila batalkan dan tempah aset lain.</div>` : '';
    const actions = kind === 'akan' && !started ? `
      ${t.aset_jenis !== 'bilik' ? `<button type="button" class="tp-btn tp-btn-outline" onclick="tpPrefillBorangFromId('${t.id}')" title="Isi borang rekod pergerakan"><i class="fa-solid fa-file-invoice"></i> Rekod pergerakan</button>` : ''}
      <button type="button" class="tp-btn tp-btn-outline" onclick="tpEditBooking('${t.id}')"><i class="fa-solid fa-pen"></i> Ubah</button>
      <button type="button" class="tp-btn tp-btn-outline" onclick="tpCancelBooking('${t.id}')"><i class="fa-solid fa-xmark"></i> Batal</button>` : '';
    const sub = [tpRange(t.mula, t.tamat), t.tujuan, t.destinasi, t.penumpang != null ? `${t.penumpang} orang` : '',
      t.mod_program ? TP_MOD[t.mod_program] : '',
      t.aset_jenis === 'bilik' ? (t.perlu_teknikal ? `Teknikal: ${t.pegawai_teknikal_nama || '-'}${(t.ahli || []).length ? ` + ${t.ahli.length} ahli` : ''}` : 'Tanpa bantuan teknikal') : '',
      t.siri_id ? 'Tempahan berulang' : ''].filter(Boolean).map(tpEsc).join(' · ');
    const sah = kind === 'akan' && t.perlu_teknikal && t.pegawai_teknikal ? ((t.ahli || []).length ? tpPasukanSah(t) : tpSahBadge(t)) : '';
    const konflikAhli = kind === 'akan' ? (t.ahli || []).filter(m => m.konflik_teks) : [];
    return `<div class="tp-mine-item" data-tempahan-id="${t.id}">
      <div class="tp-mine-main">
        <div class="tp-mine-title"><i class="fa-solid ${j.icon}"></i> ${tpEsc(t.aset_nama)} ${badge}</div>
        <div class="tp-mine-sub">${sub} ${sah}</div>${warn}
        ${kind === 'akan' && t.konflik_pegawai ? `<div class="tp-konflik"><i class="fa-solid fa-triangle-exclamation"></i> Pegawai teknikal <strong>${tpEsc(t.pegawai_teknikal_nama || '')}</strong> kini ada pergerakan (${tpEsc(t.konflik_teks)}). Pegawai tersebut perlu mencari pengganti; anda juga boleh tekan <strong>Ubah</strong> untuk memilih pegawai lain.</div>` : ''}
        ${konflikAhli.length ? `<div class="tp-konflik"><i class="fa-solid fa-triangle-exclamation"></i> Ahli pasukan ada pergerakan: ${konflikAhli.map(m => `<strong>${tpEsc(m.nama)}</strong> (${tpEsc(m.konflik_teks)})`).join('; ')}. Ahli tersebut perlu mencari pengganti; anda juga boleh tekan <strong>Ubah</strong>.</div>` : ''}
        ${kind === 'batal' && t.sebab_batal ? `<div class="tp-sebab"><i class="fa-solid fa-ban"></i> Sebab: ${tpEsc(t.sebab_batal)}${t.dibatalkan_oleh === 'penyelaras' ? ' (oleh penyelaras)' : ''}</div>` : ''}
      </div>
      <div class="tp-mine-actions">${actions}</div>
    </div>`;
  };
  let html = '';
  const cnt = document.getElementById('tp-count-saya');
  if (cnt) cnt.textContent = upcoming.length ? String(upcoming.length) : '';
  html += `<div class="tp-mine-group">Akan datang</div>` + (upcoming.length ? upcoming.map(t => item(t, 'akan')).join('')
    : tpEmptyState('fa-calendar-plus', 'Anda belum ada tempahan akan datang.', TP_CTA_TEMPAH));
  if (past.length) html += `<div class="tp-mine-group">Selesai</div>` + past.map(t => item(t, 'lepas')).join('');
  if (cancelled.length) html += `<div class="tp-mine-group">Dibatalkan</div>` + cancelled.map(t => item(t, 'batal')).join('');
  box.innerHTML = html;
}

// ── Borang ─────────────────────────────────────────────────────────────────
function tpFillAsetOptions(selectedId) {
  const jenisSel = document.getElementById('tp-f-jenis');
  const open = tpOpenTypes();
  [...jenisSel.options].forEach(o => { o.hidden = !open.includes(o.value); o.disabled = !open.includes(o.value); });
  if (!open.includes(jenisSel.value)) jenisSel.value = open[0] || 'bilik';
  // Butang ikon jenis tempahan (jenis yang belum dibuka dikunci)
  const btns = document.getElementById('tp-f-jenis-btns');
  if (btns) {
    btns.innerHTML = TP_JENIS_SUSUN.map(k => {
      const dibuka = open.includes(k), aktif = jenisSel.value === k;
      return `<button type="button" role="radio" aria-checked="${aktif}" class="tp-jenis-btn ${aktif ? 'aktif' : ''} ${dibuka ? '' : 'tutup'}"
        onclick="tpPilihJenisBorang('${k}')" ${tp.editingId && !aktif ? 'disabled' : ''}><i class="fa-solid ${dibuka ? TP_JENIS[k].icon : 'fa-lock'}"></i> ${TP_JENIS[k].label}${dibuka ? '' : ' <small>2027</small>'}</button>`;
    }).join('');
  }
  const jenis = jenisSel.value;
  const sel = document.getElementById('tp-f-aset');
  const list = tp.aset.filter(a => a.jenis === jenis && a.status === 'aktif');
  sel.innerHTML = list.length
    ? list.map(a => `<option value="${a.id}">${tpEsc(a.nama)}${a.kapasiti ? ` (${a.kapasiti} orang)` : ''}</option>`).join('')
    : '<option value="">Tiada aset tersedia</option>';
  if (selectedId && list.some(a => a.id === selectedId)) sel.value = selectedId;
  const isBilik = jenis === 'bilik';
  document.getElementById('tp-f-destinasi-wrap').style.display = isBilik ? 'none' : '';
  document.getElementById('tp-f-penumpang-label').innerHTML = isBilik ? 'Anggaran jumlah peserta <span class="req-star">*</span>' : 'Bilangan penumpang';
  document.getElementById('tp-f-penumpang').required = isBilik;
  document.getElementById('tp-f-tujuan-label').textContent = isBilik ? 'Nama program / mesyuarat' : 'Tujuan';
  document.getElementById('tp-f-tujuan').placeholder = isBilik ? 'Cth: Mesyuarat Pengurusan Kurikulum Bil. 4/2026' : 'Cth: Lawatan pemantauan ke SK Mukah';
  document.getElementById('tp-f-aset').previousElementSibling.textContent = isBilik ? 'Bilik' : 'Aset';
  document.querySelectorAll('#tp-form .tp-bilik-only').forEach(el => { el.style.display = isBilik ? '' : 'none'; });
  document.querySelectorAll('#tp-form .tp-bukan-bilik').forEach(el => { el.style.display = isBilik ? 'none' : ''; });
  if (document.getElementById('tp-form-overlay').style.display === 'flex') tpShowStep(1);
  const w = tp.waktuBilik || { mula: '07:30', tamat: '17:00' };
  for (const id of ['tp-f-masa-mula', 'tp-f-masa-tamat']) {
    const el = document.getElementById(id);
    el.min = isBilik ? w.mula : ''; el.max = isBilik ? w.tamat : '';
  }
  // Tempahan berulang hanya untuk tempahan bilik baharu
  document.getElementById('tp-f-ulang-wrap').style.display = isBilik && !tp.editingId ? '' : 'none';
  tpSyncKapasiti();
  tpRenderPeralatan(null, { senyap: true });
}

// Senarai peralatan bagi bilik yang dipilih: peralatan umum + peralatan khas bilik itu.
// pilih: senarai yang ditanda (lalai: kekalkan tanda semasa). Tanda yang tiada untuk bilik baharu dibuang.
function tpRenderPeralatan(pilih, { senyap = false } = {}) {
  const box = document.getElementById('tp-f-peralatan');
  if (!box) return;
  const asetId = document.getElementById('tp-f-aset').value;
  const semasa = pilih || [...box.querySelectorAll('input:checked')].map(c => c.value);
  const umum = tp.peralatanList || [];
  const khas = (tp.peralatanKhas || {})[asetId] || [];
  // Item lama dalam tempahan yang sedang diubah kekal dipaparkan walaupun sudah dibuang daripada senarai
  const lama = pilih ? pilih.filter(x => !umum.includes(x) && !khas.includes(x)) : [];
  const tanda = new Set(semasa);
  let n = 0;
  // Cip pilihan: kotak tanda tersembunyi (masih boleh difokus & dibaca pembaca skrin) dalam label berbentuk pil
  const cip = (x, sorok) => `<label class="tp-alat-cip${sorok ? ' tp-alat-lebih' : ''}"><input type="checkbox" value="${tpEsc(x)}" id="tp-f-alat-${n++}" ${tanda.has(x) ? 'checked' : ''}><span><i class="fa-solid fa-check" aria-hidden="true"></i>${tpEsc(x)}</span></label>`;
  const a = tp.aset.find(x => x.id === asetId);
  // Senarai umum: 4 item pertama + item yang ditanda; selebihnya di sebalik butang "+ n lagi"
  const umumSemua = [...umum, ...lama];
  const HAD = 4;
  const pendek = umumSemua.length > HAD;
  const lebih = pendek ? umumSemua.filter((x, i) => i >= HAD && !tanda.has(x)).length : 0;
  const umumHtml = umumSemua.map((x, i) => cip(x, pendek && i >= HAD && !tanda.has(x))).join('') +
    (lebih ? `<button type="button" class="tp-alat-lagi" onclick="this.closest('.tp-alat-grp').classList.add('semua');this.remove()">+ ${lebih} lagi</button>` : '');
  box.innerHTML = (khas.length
    ? `<div class="tp-alat-grp"><div class="tp-alat-tajuk khas"><i class="fa-solid fa-star"></i> Peralatan khas ${tpEsc(a ? a.nama : 'bilik ini')}</div>
         <div class="tp-alat-cips">${khas.map(x => cip(x, false)).join('')}</div></div>
       <div class="tp-alat-grp"><div class="tp-alat-tajuk">Peralatan umum</div><div class="tp-alat-cips">${umumHtml}</div></div>`
    : `<div class="tp-alat-grp"><div class="tp-alat-cips">${umumHtml}</div></div>`);
  if (!senyap && !pilih) {
    const dibuang = semasa.filter(x => !umum.includes(x) && !khas.includes(x));
    if (dibuang.length) showToast(`Peralatan berikut tiada untuk bilik ini dan telah dinyahtanda: ${dibuang.join(', ')}.`, 'error');
  }
  tpKemaskiniBakiAlat();
}

// Had peserta ikut kapasiti bilik / aset yang dipilih
function tpSyncKapasiti() {
  const a = tp.aset.find(x => x.id === document.getElementById('tp-f-aset').value);
  const input = document.getElementById('tp-f-penumpang');
  const isBilik = document.getElementById('tp-f-jenis').value === 'bilik';
  const label = isBilik ? 'Anggaran jumlah peserta <span class="req-star">*</span>' : 'Bilangan penumpang';
  input.max = a && a.kapasiti ? a.kapasiti : 200;
  document.getElementById('tp-f-penumpang-label').innerHTML = a && a.kapasiti
    ? `${label} <span class="tp-cap">(maksimum ${a.kapasiti} orang)</span>` : label;
}

function tpRadio(name) { const el = document.querySelector(`input[name="${name}"]:checked`); return el ? el.value : ''; }
function tpSetRadio(name, val) { document.querySelectorAll(`input[name="${name}"]`).forEach(r => { r.checked = r.value === val; }); }

function tpToggleTeknikal() {
  const ya = tpRadio('tp-f-teknikal') === 'ya';
  document.getElementById('tp-f-teknikal-wrap').style.display = ya ? '' : 'none';
  document.getElementById('tp-f-bantuan').required = ya;
  document.getElementById('tp-f-pegawai').required = ya;
  if (ya) { tpRefreshPegawai(); tpRefreshTtd(); }
}

// Senarai ketua jabatan (penandatangan memo) yang ditetapkan admin
async function tpRefreshTtd() {
  const sel = document.getElementById('tp-f-ttd');
  const keep = sel.value || sel.dataset.want || '';
  let list = [];
  try { const r = await tpApi('/tempahan/ketua-jabatan'); list = r.ok && Array.isArray(r.data) ? r.data : []; } catch (e) {}
  tp.ketuaJabatan = list;
  sel.required = list.length > 0;
  document.getElementById('tp-f-ttd-star').style.display = list.length ? '' : 'none';
  sel.innerHTML = list.length
    ? '<option value="">— Pilih ketua jabatan —</option>' + list.map(k => `<option value="${tpEsc(k.email)}">${tpEsc(k.nama)}${k.jawatan ? ` — ${tpEsc(k.jawatan)}` : ''}</option>`).join('')
    : '<option value="">Belum ditetapkan oleh admin (memo ditandatangani oleh pemohon)</option>';
  sel.value = list.some(k => k.email === keep) ? keep : '';
  delete sel.dataset.want;
}

// Senarai pegawai teknikal dengan ketersediaan bagi slot yang dipilih (1 pegawai = 1 program)
async function tpRefreshPegawai() {
  if (document.getElementById('tp-f-jenis').value !== 'bilik' || tpRadio('tp-f-teknikal') !== 'ya') return;
  const sel = document.getElementById('tp-f-pegawai');
  const keep = sel.value || sel.dataset.want || '';
  const v = id => document.getElementById(id).value;
  const mula = v('tp-f-tarikh-mula') && v('tp-f-masa-mula') ? `${v('tp-f-tarikh-mula')}T${v('tp-f-masa-mula')}` : '';
  const tamat = v('tp-f-tarikh-tamat') && v('tp-f-masa-tamat') ? `${v('tp-f-tarikh-tamat')}T${v('tp-f-masa-tamat')}` : '';
  const q = `/tempahan/teknikal?mula=${encodeURIComponent(mula)}&tamat=${encodeURIComponent(tamat)}&exclude=${encodeURIComponent(tp.editingId || '')}`;
  const r = await tpApi(q, { admin: !currentUserSession });
  tp.teknikal = r.ok ? r.data : [];
  if (!tp.teknikal.length) {
    sel.innerHTML = mula && tamat
      ? '<option value="">Tiada pegawai teknikal yang lapang pada masa ini (semua ada pergerakan)</option>'
      : '<option value="">Tiada pegawai dalam senarai Pasukan Teknikal</option>';
    if (keep) showToast('Pegawai teknikal yang dipilih tidak lagi tersedia pada masa itu. Sila pilih pegawai lain.', 'error');
    return;
  }
  const busyTxt = p => (p.bertugas || []).map(b => `${b.tujuan} (${b.aset_nama}, ${b.mula.slice(11)}–${b.tamat.slice(11)})`).join('; ');
  sel.innerHTML = '<option value="">— Pilih pegawai —</option>' + tp.teknikal.map(p => {
    const busy = p.tersedia === false;
    return `<option value="${tpEsc(p.email)}" ${busy ? 'disabled' : ''}>${tpEsc(p.nama)}${p.sektor ? ` (${tpEsc(p.sektor)})` : ''}${busy ? ` — bertugas: ${tpEsc(busyTxt(p))}` : ''}</option>`;
  }).join('');
  const ok = tp.teknikal.find(p => p.email === keep && p.tersedia !== false);
  sel.value = ok ? keep : '';
  delete sel.dataset.want;
  if (keep && !ok) showToast('Pegawai teknikal yang dipilih tidak tersedia pada masa itu (bertugas atau ada pergerakan dalam e-Gerak). Sila pilih pegawai lain.', 'error');
  // Ahli yang tidak lagi lapang dibuang daripada pilihan
  const hilang = (tp.ahliPilihan || []).filter(e => e && !tp.teknikal.some(p => p.email === e && p.tersedia !== false));
  if (hilang.length) {
    tp.ahliPilihan = tp.ahliPilihan.filter(e => !hilang.includes(e));
    showToast('Sebahagian ahli pasukan tidak lagi lapang pada masa itu dan telah dibuang. Sila pilih ahli lain.', 'error');
  }
  tpRenderAhli();
}

// ── Ahli tambahan Pasukan Teknikal (maksimum 4) ──
const TP_MAX_AHLI = 4;
function tpRenderAhli() {
  const box = document.getElementById('tp-f-ahli');
  if (!box) return;
  const ketua = document.getElementById('tp-f-pegawai').value;
  tp.ahliPilihan = (tp.ahliPilihan || []).filter(e => e !== ketua);
  const calon = (tp.teknikal || []).filter(p => p.tersedia !== false && p.email !== ketua);
  box.innerHTML = tp.ahliPilihan.map((em, i) => {
    const opts = calon.filter(p => p.email === em || !tp.ahliPilihan.includes(p.email));
    return `<div class="tp-ahli-row">
      <label class="tp-sr" for="tp-f-ahli-${i}">Ahli ${i + 1}</label>
      <select id="tp-f-ahli-${i}" class="form-select" onchange="tp.ahliPilihan[${i}]=this.value;tpRenderAhli()">
        <option value="">— Pilih ahli ${i + 1} —</option>
        ${opts.map(p => `<option value="${tpEsc(p.email)}" ${p.email === em ? 'selected' : ''}>${tpEsc(p.nama)}${p.sektor ? ` (${tpEsc(p.sektor)})` : ''}</option>`).join('')}
      </select>
      <button type="button" class="tp-btn tp-btn-outline" onclick="tp.ahliPilihan.splice(${i},1);tpRenderAhli()" aria-label="Buang ahli ${i + 1}"><i class="fa-solid fa-xmark"></i></button>
    </div>`;
  }).join('');
  const btn = document.getElementById('tp-f-ahli-tambah');
  const bolehTambah = tp.ahliPilihan.length < TP_MAX_AHLI && calon.length > tp.ahliPilihan.length && !!ketua;
  btn.disabled = !bolehTambah;
  btn.title = !ketua ? 'Pilih ketua pasukan dahulu' : !bolehTambah ? 'Tiada lagi pegawai lapang atau had 4 ahli dicapai' : '';
}
function tpTambahAhli() {
  tp.ahliPilihan = [...(tp.ahliPilihan || []), ''];
  tpRenderAhli();
}

function tpPilihJenisBorang(k) {
  if (!tpOpenTypes().includes(k)) { showToast(`Tempahan ${TP_JENIS[k].label.toLowerCase()} akan dibuka pada 2027.`, 'error'); return; }
  const sel = document.getElementById('tp-f-jenis');
  if (sel.value === k) return;
  sel.value = k;
  tpFillAsetOptions();
  tpRefreshPegawai();
}

function tpSyncEndDate() {
  const s = document.getElementById('tp-f-tarikh-mula').value;
  const e = document.getElementById('tp-f-tarikh-tamat');
  if (s && (!e.value || e.value < s)) e.value = s;
}

// Maklumat pemohon dalam borang (staf sendiri, atau staf yang dipilih admin)
function tpPemohonInfo() {
  const pem = document.getElementById('tp-f-pemohon');
  if (tp.adminMode) {
    const st = (tp.admin.staff || []).find(x => (x.email || '').toLowerCase() === tp.actAs);
    pem.innerHTML = st ? `<i class="fa-solid fa-user-shield"></i> Ditempah oleh admin bagi pihak <strong>${tpEsc(st.nama)}</strong> · Sektor: <strong>${tpEsc(st.sektor || '-')}</strong>`
      : '<i class="fa-solid fa-user-shield"></i> Pilih staf yang memohon di langkah 1.';
  } else if (currentUserSession) {
    const sek = typeof selectedSector !== 'undefined' && selectedSector ? selectedSector.code : '';
    pem.innerHTML = `<i class="fa-solid fa-user"></i> Pemohon: <strong>${tpEsc(currentUserSession.name)}</strong>${sek ? ` · Unit/Sektor: <strong>${tpEsc(sek)}</strong>` : ''}`;
  }
}
function tpSetBagiPihak(email) {
  tp.actAs = email || null;
  tpPemohonInfo();
  if (tpRadio('tp-f-teknikal') === 'ya') { tpRefreshPegawai(); tpRefreshTtd(); }
}
function tpAdminBagiPihak() { tp.actAs = null; tpOpenForm({ jenis: 'bilik' }); }

async function tpOpenForm(pre = {}, editingId = null) {
  if (tp.adminMode) tp.aset = tp.admin.aset.filter(a => (tp.jenisDibuka || ['bilik']).includes(a.jenis));
  if (!tp.aset.length) {
    const r = await tpApi('/aset');
    tp.aset = r.ok ? r.data : [];
  }
  tp.editingId = editingId;
  document.getElementById('tp-form-title').innerHTML = editingId
    ? '<i class="fa-solid fa-pen"></i> Ubah Tempahan'
    : `<i class="fa-solid ${(TP_JENIS[pre.jenis || tp.jenis] || TP_JENIS.bilik).icon}"></i> Tempahan Baharu · ${(TP_JENIS[pre.jenis || tp.jenis] || TP_JENIS.bilik).label}`;
  const aset = tp.aset.find(a => a.id === pre.aset_id);
  document.getElementById('tp-f-jenis').value = (aset && aset.jenis) || pre.jenis || tp.jenis;
  tpFillAsetOptions(pre.aset_id);
  const tarikh = pre.tarikh || (pre.mula ? pre.mula.slice(0, 10) : '') || pre.tarikh_mula || mytTodayStr();
  document.getElementById('tp-f-tarikh-mula').value = tarikh;
  document.getElementById('tp-f-masa-mula').value = pre.mula ? pre.mula.slice(11) : (pre.masa_mula || '');
  document.getElementById('tp-f-tarikh-tamat').value = pre.tamat ? pre.tamat.slice(0, 10) : (pre.tarikh_tamat || tarikh);
  document.getElementById('tp-f-masa-tamat').value = pre.tamat ? pre.tamat.slice(11) : (pre.masa_tamat || '');
  document.getElementById('tp-f-tujuan').value = pre.tujuan || '';
  document.getElementById('tp-f-destinasi').value = pre.destinasi || '';
  document.getElementById('tp-f-penumpang').value = pre.penumpang ?? '';
  document.getElementById('tp-f-catatan').value = pre.catatan || '';
  document.getElementById('tp-f-ulang').value = (pre.ulang && pre.ulang.jenis) || 'tiada';
  document.getElementById('tp-f-ulang-kali').value = (pre.ulang && pre.ulang.kali) || 2;
  document.getElementById('tp-f-ulang-kali-wrap').style.display = pre.ulang && pre.ulang.jenis && pre.ulang.jenis !== 'tiada' ? '' : 'none';
  // Medan bilik
  const uw = document.getElementById('tp-f-untuk-wrap');
  const us = document.getElementById('tp-f-untuk');
  uw.style.display = tp.adminMode ? '' : 'none';
  us.required = !!tp.adminMode;
  if (tp.adminMode) {
    us.innerHTML = '<option value="">— Pilih staf (pemohon) —</option>' + (tp.admin.staff || [])
      .map(st => `<option value="${tpEsc((st.email || '').toLowerCase())}">${tpEsc(st.nama)} (${tpEsc(st.sektor || '-')})</option>`).join('');
    us.value = tp.actAs || '';
  }
  tpPemohonInfo();
  tpRenderPeralatan(pre.peralatan || [], { senyap: true });
  document.getElementById('tp-f-peralatan-lain').value = pre.peralatan_lain || '';
  tpSetRadio('tp-f-mod', pre.mod_program || '');
  tpSetRadio('tp-f-teknikal', pre.perlu_teknikal === true ? 'ya' : pre.perlu_teknikal === false && pre.mod_program ? 'tidak' : '');
  document.getElementById('tp-f-bantuan').value = pre.bantuan_teknikal || '';
  document.getElementById('tp-f-ruj').value = pre.ruj_memo || '';
  document.getElementById('tp-f-ttd').dataset.want = pre.penandatangan || '';
  const peg = document.getElementById('tp-f-pegawai');
  peg.innerHTML = '';
  peg.dataset.want = pre.pegawai_teknikal || '';
  tp.ahliPilihan = (pre.ahli || []).map(m => typeof m === 'string' ? m : m.email).filter(Boolean);
  document.getElementById('tp-f-ahli').innerHTML = '';
  tpToggleTeknikal();
  document.getElementById('tp-form-overlay').style.display = 'flex';
  tpShowStep(1);
  document.getElementById(pre.aset_id ? 'tp-f-masa-mula' : 'tp-f-aset').focus();
}
function tpCloseForm() { document.getElementById('tp-form-overlay').style.display = 'none'; }

// Langkah borang bilik: 1 Bilik & masa → 2 Program → 3 Pasukan Teknikal. Bukan bilik: satu halaman.
// Baki unit peralatan berhad bagi bilik & masa dalam borang: tunjuk "baki x/y" dan sekat yang habis
async function tpKemaskiniBakiAlat() {
  const box = document.getElementById('tp-f-peralatan');
  const v = id => (document.getElementById(id) || {}).value || '';
  const asetId = v('tp-f-aset');
  const mula = v('tp-f-tarikh-mula') && v('tp-f-masa-mula') ? `${v('tp-f-tarikh-mula')}T${v('tp-f-masa-mula')}` : '';
  const tamat = v('tp-f-tarikh-tamat') && v('tp-f-masa-tamat') ? `${v('tp-f-tarikh-tamat')}T${v('tp-f-masa-tamat')}` : '';
  if (!box || !asetId || !mula || !tamat) return;
  const r = await tpApi(`/tempahan/peralatan-baki?aset_id=${encodeURIComponent(asetId)}&mula=${encodeURIComponent(mula)}&tamat=${encodeURIComponent(tamat)}&kecuali=${encodeURIComponent(tp.editingId || '')}`);
  if (!r.ok) return;
  box.querySelectorAll('.tp-alat-cip').forEach(lbl => {
    const inp = lbl.querySelector('input');
    const info = r.data[inp.value];
    lbl.querySelector('.tp-alat-baki')?.remove();
    lbl.classList.remove('habis');
    inp.disabled = false;
    if (!info) return;
    const baki = Math.max(0, info.kuantiti - info.digunakan);
    const habis = baki <= 0 && !inp.checked;
    lbl.classList.toggle('habis', habis);
    inp.disabled = habis;
    lbl.title = habis ? `Semua ${info.kuantiti} unit sudah ditempah pada masa ini` : `${baki} daripada ${info.kuantiti} unit masih ada pada masa ini`;
    lbl.querySelector('span').insertAdjacentHTML('beforeend', `<em class="tp-alat-baki">${habis ? 'Habis' : `${baki}/${info.kuantiti}`}</em>`);
  });
}

function tpShowStep(n) {
  const form = document.getElementById('tp-form');
  const bilik = document.getElementById('tp-f-jenis').value === 'bilik';
  tp.step = bilik ? n : 0;
  form.dataset.cur = bilik ? String(n) : 'all';
  document.getElementById('tp-steps').classList.toggle('tp-steps-off', !bilik);
  document.querySelectorAll('#tp-steps li').forEach(li => {
    const k = Number(li.dataset.s);
    li.classList.toggle('active', k === n);
    li.classList.toggle('done', k < n);
  });
  document.getElementById('tp-step-back').textContent = bilik && n > 1 ? 'Kembali' : 'Batal';
  document.getElementById('tp-step-next').style.display = bilik && n < 3 ? '' : 'none';
  document.getElementById('tp-step-submit').style.display = !bilik || n === 3 ? '' : 'none';
  const modal = form.closest('.tp-modal');
  if (modal) modal.scrollTop = 0;
  if (bilik && n === 2) tpKemaskiniBakiAlat(); // masa sudah diisi pada langkah 1
}
// Semak medan pada satu langkah; pulangkan false dan tunjuk ralat jika tidak lengkap
function tpValidateStep(n) {
  const els = [...document.querySelectorAll(`#tp-form [data-step="${n}"] input, #tp-form [data-step="${n}"] select, #tp-form [data-step="${n}"] textarea`)]
    .filter(el => el.closest('[data-step]').style.display !== 'none' && !el.closest('[style*="display: none"]'));
  for (const el of els) {
    if (!el.checkValidity()) { tpShowStep(n); el.reportValidity(); return false; }
  }
  const v = id => document.getElementById(id).value.trim();
  if (n === 1) {
    const w = tp.waktuBilik || { mula: '07:30', tamat: '17:00' };
    if (v('tp-f-masa-mula') < w.mula || v('tp-f-masa-tamat') > w.tamat) {
      tpShowStep(1); showToast('Bilik hanya boleh ditempah antara 7:30 pagi hingga 5:00 petang.', 'error'); document.getElementById('tp-f-masa-mula').focus(); return false;
    }
    if (v('tp-f-masa-tamat') <= v('tp-f-masa-mula')) { tpShowStep(1); showToast('Masa tamat mesti selepas masa mula.', 'error'); return false; }
  }
  if (n === 2) {
    if (!tpRadio('tp-f-mod')) { tpShowStep(2); showToast('Sila pilih mod program (Bersemuka atau Hybrid).', 'error'); return false; }
    const a = tp.aset.find(x => x.id === v('tp-f-aset'));
    const pes = v('tp-f-penumpang');
    if (a && a.kapasiti && pes !== '' && Number(pes) > a.kapasiti) {
      tpShowStep(2); showToast(`${a.nama} memuatkan maksimum ${a.kapasiti} orang.`, 'error'); document.getElementById('tp-f-penumpang').focus(); return false;
    }
  }
  return true;
}
function tpStepNext() { if (tp.step && tpValidateStep(tp.step)) tpShowStep(tp.step + 1); }
function tpStepBack() { if (tp.step > 1) tpShowStep(tp.step - 1); else tpCloseForm(); }

function tpFormSubmit(e) {
  e.preventDefault();
  if (document.getElementById('tp-f-jenis').value === 'bilik') {
    // Enter pada langkah awal = Seterusnya; hantar hanya selepas semua langkah lengkap
    if (tp.step && tp.step < 3) { tpStepNext(); return; }
    if (!tpValidateStep(1) || !tpValidateStep(2) || !tpValidateStep(3)) return;
  } else if (!document.getElementById('tp-form').reportValidity()) return;
  const v = id => document.getElementById(id).value.trim();
  const draft = {
    aset_id: v('tp-f-aset'),
    mula: `${v('tp-f-tarikh-mula')}T${v('tp-f-masa-mula')}`,
    tamat: `${v('tp-f-tarikh-tamat')}T${v('tp-f-masa-tamat')}`,
    tujuan: v('tp-f-tujuan'),
    destinasi: v('tp-f-jenis') === 'bilik' ? '' : v('tp-f-destinasi'),
    penumpang: v('tp-f-penumpang') === '' ? null : Number(v('tp-f-penumpang')),
    catatan: v('tp-f-catatan'),
  };
  if (v('tp-f-jenis') === 'bilik') {
    // Bilik: hari yang sama, 7:30 pagi – 5:00 petang
    draft.tamat = `${v('tp-f-tarikh-mula')}T${v('tp-f-masa-tamat')}`;
    const w = tp.waktuBilik || { mula: '07:30', tamat: '17:00' };
    if (v('tp-f-masa-mula') < w.mula || v('tp-f-masa-tamat') > w.tamat) {
      showToast('Bilik hanya boleh ditempah antara 7:30 pagi hingga 5:00 petang.', 'error');
      document.getElementById('tp-f-masa-mula').focus();
      return;
    }
    const ulang = v('tp-f-ulang');
    if (ulang !== 'tiada' && !tp.editingId) {
      const kali = Number(v('tp-f-ulang-kali'));
      if (!Number.isInteger(kali) || kali < 2 || kali > 20) { showToast('Bilangan ulang mesti antara 2 hingga 20 kali.', 'error'); return; }
      draft.ulang = { jenis: ulang, kali };
    }
  }
  if (draft.tamat <= draft.mula) { showToast('Masa tamat mesti selepas masa mula.', 'error'); return; }
  const asetDipilih = tp.aset.find(x => x.id === draft.aset_id);
  if (asetDipilih && asetDipilih.kapasiti && draft.penumpang != null && draft.penumpang > asetDipilih.kapasiti) {
    showToast(`${asetDipilih.nama} memuatkan maksimum ${asetDipilih.kapasiti} orang. Sila kurangkan bilangan peserta atau pilih bilik lain.`, 'error');
    document.getElementById('tp-f-penumpang').focus();
    return;
  }
  if (v('tp-f-jenis') === 'bilik') {
    const perlu = tpRadio('tp-f-teknikal');
    Object.assign(draft, {
      mod_program: tpRadio('tp-f-mod'),
      peralatan: [...document.querySelectorAll('#tp-f-peralatan input:checked')].map(c => c.value),
      peralatan_lain: v('tp-f-peralatan-lain'),
      perlu_teknikal: perlu === 'ya',
      bantuan_teknikal: perlu === 'ya' ? v('tp-f-bantuan') : '',
      pegawai_teknikal: perlu === 'ya' ? v('tp-f-pegawai') : '',
      ahli_teknikal: perlu === 'ya' ? [...new Set((tp.ahliPilihan || []).filter(Boolean))] : [],
      ruj_memo: perlu === 'ya' ? v('tp-f-ruj') : '',
      penandatangan: perlu === 'ya' ? v('tp-f-ttd') : '',
    });
    if (!draft.mod_program) { showToast('Sila pilih mod program (Bersemuka atau Hybrid).', 'error'); return; }
    if (!perlu) { showToast('Sila nyatakan sama ada bantuan Pasukan Teknikal diperlukan.', 'error'); return; }
    if (perlu === 'ya' && !draft.bantuan_teknikal) { showToast('Sila nyatakan bentuk bantuan teknikal yang diperlukan.', 'error'); document.getElementById('tp-f-bantuan').focus(); return; }
    if (perlu === 'ya' && !draft.pegawai_teknikal) { showToast('Sila pilih pegawai Pasukan Teknikal.', 'error'); document.getElementById('tp-f-pegawai').focus(); return; }
    if (perlu === 'ya' && !draft.penandatangan && (tp.ketuaJabatan || []).length) { showToast('Sila pilih ketua jabatan yang akan menandatangani memo.', 'error'); document.getElementById('tp-f-ttd').focus(); return; }
  }
  tpCloseForm();
  tpShowCard(draft);
}

// ── Kad tempahan ───────────────────────────────────────────────────────────
async function tpShowCard(draft, { semak, kurang = [], dipilihAuto = false } = {}) {
  tp.draft = draft;
  tp.extra = { kurang, dipilihAuto };
  if (!semak && !kurang.length && draft.aset_id) {
    const r = await tpApi('/tempahan/semak', { method: 'POST', body: { ...draft, id: tp.editingId || undefined } });
    semak = r.data;
  }
  tp.semak = semak || null;
  tpRenderCard();
  document.getElementById('tp-card-overlay').style.display = 'flex';
}

function tpRenderCard() {
  const d = tp.draft, s = tp.semak, { kurang, dipilihAuto } = tp.extra;
  const aset = tp.aset.find(a => a.id === d.aset_id);
  const row = (k, v) => v ? `<tr><td>${k}</td><td>${v}</td></tr>` : '';
  const masa = d.mula && d.tamat && d.mula.length === 16 && d.tamat.length === 16 ? tpRange(d.mula, d.tamat) : '';
  let html = `<table class="tp-summary">
    ${row(aset && aset.jenis === 'bilik' ? 'Bilik' : 'Aset', aset ? `<i class="fa-solid ${TP_JENIS[aset.jenis].icon}"></i> ${tpEsc(aset.nama)}` : '<em>Belum dipilih</em>')}
    ${row('Masa', tpEsc(masa) || '<em>Belum lengkap</em>')}
    ${d.ulang ? row('Ulang', `<strong>${d.ulang.jenis === 'harian' ? 'Setiap hari bekerja' : 'Setiap minggu'}</strong>, ${d.ulang.kali} kali (setiap tarikh disemak; jika satu bertindih, tiada yang disimpan)`) : ''}
    ${row(aset && aset.jenis === 'bilik' ? 'Program' : 'Tujuan', tpEsc(d.tujuan) || '<em>Belum diisi</em>')}
    ${row('Destinasi', tpEsc(d.destinasi))}
    ${row(aset && aset.jenis === 'bilik' ? 'Peserta' : 'Penumpang', d.penumpang != null ? `${d.penumpang} orang` : '')}
    ${row('Mod', d.mod_program ? TP_MOD[d.mod_program] : '')}
    ${row('Peralatan', [...(d.peralatan || []), d.peralatan_lain].filter(Boolean).map(x => `<span class="tp-tag">${tpEsc(x)}</span>`).join(''))}
    ${aset && aset.jenis === 'bilik' && d.mod_program ? row('Bantuan teknikal', d.perlu_teknikal
      ? `Ya — ${tpEsc(d.bantuan_teknikal)}<br>Ketua: <strong>${tpEsc((tp.teknikal.find(p => p.email === d.pegawai_teknikal) || {}).nama || d.pegawai_teknikal_nama || d.pegawai_teknikal)}</strong>${(d.ahli_teknikal || []).length
          ? `<br>Ahli: ${d.ahli_teknikal.map(e => tpEsc((tp.teknikal.find(p => p.email === e) || {}).nama || e)).join(', ')}` : ''}`
      : 'Tidak') : ''}
    ${d.perlu_teknikal ? row('Ruj. memo', d.ruj_memo ? tpEsc(d.ruj_memo) : '<em>Rujukan sistem</em>') : ''}
    ${d.perlu_teknikal ? row('Tandatangan memo', tpEsc((((tp.ketuaJabatan || []).find(k => k.email === d.penandatangan)) || {}).nama || d.penandatangan_nama || '') || '<em>Pemohon</em>') : ''}
    ${row('Catatan', tpEsc(d.catatan))}
  </table>`;
  if (dipilihAuto && aset) html += `<div class="tp-status tp-status-warn" style="margin-top:10px;"><i class="fa-solid fa-robot"></i> Ejen memilih <strong>${tpEsc(aset.nama)}</strong> kerana ia kosong pada masa itu. Tekan Ubah untuk pilih aset lain.</div>`;

  let canConfirm = false;
  if (kurang.length) {
    html += `<div class="tp-status tp-status-warn"><i class="fa-solid fa-circle-info"></i> Maklumat belum lengkap: <strong>${kurang.map(k => TP_KURANG_LABEL[k] || k).join(', ')}</strong>. Tekan <strong>Ubah</strong> untuk melengkapkan.</div>`;
  } else if (!s) {
    html += `<div class="tp-status tp-status-warn">Sila pilih aset.</div>`;
  } else if (s.sah === false) {
    html += `<div class="tp-status tp-status-bad"><i class="fa-solid fa-circle-xmark"></i> ${tpEsc(s.error)}</div>`;
  } else if (s.tersedia) {
    html += `<div class="tp-status tp-status-ok"><i class="fa-solid fa-circle-check"></i> Tersedia. Tekan <strong>Sahkan</strong> untuk menempah.</div>`;
    canConfirm = true;
  } else if (s.bilik_tersedia && (s.teknikal_bertindih || []).length) {
    const tugas = s.teknikal_bertindih.map(b => `${tpEsc(b.tujuan)} (${tpEsc(b.aset_nama)}, ${tpEsc(tpRange(b.mula, b.tamat))})`).join('<br>');
    html += `<div class="tp-status tp-status-bad"><i class="fa-solid fa-user-clock"></i> <strong>Amaran pertindihan tugas:</strong> pegawai teknikal yang dipilih sudah bertugas untuk:<br>${tugas}
      <div style="margin-top:6px;">Bilik masih kosong. Tekan <strong>Ubah</strong> untuk memilih pegawai teknikal lain.</div></div>`;
  } else {
    const who = (s.bertindih || []).map(b => `${tpEsc(b.nama)} (${tpEsc(b.sektor || '-')}), ${tpEsc(tpRange(b.mula, b.tamat))}`).join('<br>');
    const alts = [];
    for (const a of (s.cadangan?.aset_lain || [])) {
      alts.push(`<button type="button" class="tp-btn tp-btn-outline" onclick="tpUseAlt({ aset_id: '${a.id}' })"><i class="fa-solid fa-arrow-right-arrow-left"></i> Guna ${tpEsc(a.nama)}</button>`);
    }
    const slot = s.cadangan?.slot_seterusnya;
    if (slot) alts.push(`<button type="button" class="tp-btn tp-btn-outline" onclick="tpUseAlt({ mula: '${slot.mula}', tamat: '${slot.tamat}' })"><i class="fa-regular fa-clock"></i> ${tpEsc(tpRange(slot.mula, slot.tamat))}</button>`);
    html += `<div class="tp-status tp-status-bad"><i class="fa-solid fa-circle-xmark"></i> Sudah ditempah oleh:<br>${who}
      ${alts.length ? `<div style="margin-top:8px;font-weight:600;">Pilihan lain:</div><div class="tp-alt-list">${alts.join('')}</div>` : ''}</div>`;
  }
  document.getElementById('tp-card-body').innerHTML = html;
  document.getElementById('tp-card-title').innerHTML = tp.editingId
    ? '<i class="fa-solid fa-pen"></i> Sahkan Perubahan' : '<i class="fa-solid fa-ticket"></i> Sahkan Tempahan';
  const btn = document.getElementById('tp-card-confirm');
  btn.disabled = !canConfirm;
  btn.style.opacity = canConfirm ? '' : '0.5';
}

function tpUseAlt(change) {
  tpShowCard({ ...tp.draft, ...change });
}
function tpCloseCard() { document.getElementById('tp-card-overlay').style.display = 'none'; }
function tpCardEdit() {
  tpCloseCard();
  const d = tp.draft;
  const aset = tp.aset.find(a => a.id === d.aset_id);
  tpOpenForm({ ...d, jenis: aset ? aset.jenis : d.jenis }, tp.editingId);
}

async function tpConfirm() {
  const btn = document.getElementById('tp-card-confirm');
  btn.disabled = true;
  const editing = tp.editingId;
  const r = editing
    ? await tpApi(`/tempahan/${encodeURIComponent(editing)}`, { method: 'PATCH', body: tp.draft })
    : await tpApi('/tempahan', { method: 'POST', body: tp.adminMode ? { ...tp.draft, untuk: tp.actAs } : tp.draft });
  if (r.status === 409 && r.data.conflict) {
    tp.semak = { sah: true, ...r.data };
    tpRenderCard();
    showToast(r.data.error, 'error');
    return;
  }
  if (!r.ok) {
    btn.disabled = false;
    showToast(r.data.error || 'Gagal menyimpan tempahan.', 'error');
    return;
  }
  tpCloseCard();
  showToast(editing ? 'Tempahan dikemaskini.'
    : r.data.ids && r.data.ids.length > 1 ? `${r.data.ids.length} tempahan berulang ${r.data.aset?.nama || ''} disahkan.`
    : `Tempahan ${r.data.aset?.nama || ''} disahkan.`, 'success');
  const saved = { ...tp.draft };
  tp.editingId = null;
  await tpLoad();
  if (tp.adminMode) { tp.actAs = null; tpAdminLoad(); }
  if (!editing && r.data.aset && r.data.aset.jenis !== 'bilik') {
    if (await tpAskToast('Tambah perjalanan ini ke rekod pergerakan anda?', 'Ya, isi borang', 'Tidak')) {
      tpPrefillBorang(saved, r.data.aset.nama);
    }
  }
}

async function tpEditBooking(id) {
  const t = tp.mine.find(x => x.id === id);
  if (!t) return;
  tpOpenForm({ aset_id: t.aset_id, jenis: t.aset_jenis, mula: t.mula, tamat: t.tamat, tujuan: t.tujuan,
    destinasi: t.destinasi, penumpang: t.penumpang, catatan: t.catatan, mod_program: t.mod_program, peralatan: t.peralatan,
    peralatan_lain: t.peralatan_lain, perlu_teknikal: t.perlu_teknikal, bantuan_teknikal: t.bantuan_teknikal,
    pegawai_teknikal: t.pegawai_teknikal, pegawai_teknikal_nama: t.pegawai_teknikal_nama, ruj_memo: t.ruj_memo, ahli: t.ahli || [],
    penandatangan: t.penandatangan, penandatangan_nama: t.penandatangan_nama }, id);
}

async function tpCancelBooking(id) {
  const t = tp.mine.find(x => x.id === id) || tp.list.find(x => x.id === id);
  if (!t) return;
  const sebab = await tpAskSebabBatal(`${t.tujuan} — ${t.aset_nama || tpAsetName(tp.aset, t.aset_id)}, ${tpRange(t.mula, t.tamat)}`, !!t.pegawai_teknikal_nama || !!t.perlu_teknikal);
  if (!sebab) return;
  const r = await tpApi(`/tempahan/${encodeURIComponent(id)}/batal`, { method: 'POST', body: { sebab } });
  if (!r.ok) { showToast(r.data.error || 'Gagal membatalkan.', 'error'); return; }
  showToast('Tempahan dibatalkan.', 'success');
  tpLoad();
}

// Toast pengesahan ringkas (Ya / Tidak)
function tpAskToast(message, yesLabel, noLabel) {
  return new Promise(resolve => {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast toast-confirm';
    toast.setAttribute('role', 'alertdialog');
    const head = document.createElement('div');
    head.className = 'toast-confirm-head';
    head.innerHTML = '<i class="fa-solid fa-circle-question"></i>';
    const text = document.createElement('div');
    text.textContent = message;
    head.appendChild(text);
    const actions = document.createElement('div');
    actions.className = 'toast-confirm-actions';
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'toast-btn-no', textContent: noLabel });
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'toast-btn-yes', textContent: yesLabel });
    actions.append(no, yes);
    toast.append(head, actions);
    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 50);
    yes.focus();
    const close = v => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 500); resolve(v); };
    yes.addEventListener('click', () => close(true));
    no.addEventListener('click', () => close(false));
  });
}

// Isi borang rekod pergerakan sedia ada (pengguna semak & hantar sendiri)
function tpPrefillBorang(b, asetNama) {
  switchTab('borang');
  const d1 = b.mula.slice(0, 10), d2 = b.tamat.slice(0, 10);
  document.getElementById('tarikh_pergerakan').value = d1;
  const multi = d2 > d1;
  document.getElementById('multiday-toggle').checked = multi;
  toggleMultiday(multi);
  if (multi) document.getElementById('tarikh_akhir').value = d2;
  document.getElementById('destinasi').value = b.destinasi || asetNama || '';
  document.getElementById('tujuan').value = b.tujuan || '';
  handleTujuanChange(b.tujuan || '');
  document.getElementById('masa_bertolak').value = b.mula.slice(11);
  document.getElementById('masa_balik').value = multi ? '' : b.tamat.slice(11);
  showToast('Borang telah diisi. Semak dan tekan Hantar Rekod.', 'success');
}
function tpPrefillBorangFromId(id) {
  const t = tp.mine.find(x => x.id === id);
  if (t) tpPrefillBorang(t, t.aset_nama);
}

// ── Ejen ───────────────────────────────────────────────────────────────────
async function tpParse(message) {
  return tpApi('/tempahan/parse', { method: 'POST', body: { message } });
}

async function tpEjenParse() {
  const input = document.getElementById('tp-ejen-input');
  const btn = document.getElementById('tp-ejen-btn');
  const message = input.value.trim();
  if (!message) { input.focus(); return; }
  btn.disabled = true;
  btn.innerHTML = LP_EQ('putih kecil');
  try {
    if (!tp.aset.length) { const a = await tpApi('/aset'); tp.aset = a.ok ? a.data : []; }
    const r = await tpParse(message);
    if (!r.ok) { showToast(r.data.error || 'Ejen tidak dapat memproses. Sila guna borang.', 'error'); return; }
    tp.editingId = null;
    await tpShowCard(r.data.draft, { semak: r.data.semak, kurang: r.data.kurang || [], dipilihAuto: r.data.dipilih_auto });
    input.value = '';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sediakan';
  }
}

// Dipanggil oleh widget Ejen apabila mesej berbunyi seperti permintaan tempahan
function tpIsBookingRequest(message) {
  // Soalan tentang cara/peraturan tempahan dijawab oleh Ejen (panduan), bukan dijadikan draf tempahan
  if (/\b(bagaimana|macam ?mana|camne|cara|apa|apakah|kenapa|mengapa|peraturan|syarat|how|what|why|rules?)\b/i.test(message)) return false;
  return !!currentUserSession && /\b(tempah|booking|book)\b/i.test(message);
}
async function tpHandleEjenBooking(message) {
  if (!(await tpCheckOpen())) return 'e-Tempahan akan dibuka pada tahun 2027 (coming soon). Buat masa ini, sila buat tempahan melalui kaedah sedia ada.';
  if (!tp.jenisDibuka.includes('kenderaan') && /\b(van|kereta|kenderaan|4x4|pacuan|bot|perahu)\b/i.test(message)) {
    return 'Tempahan kenderaan dan bot akan dibuka pada 2027. Buat masa ini hanya tempahan bilik dibuka.';
  }
  if (!tp.aset.length) { const a = await tpApi('/aset'); tp.aset = a.ok ? a.data : []; }
  const r = await tpParse(message);
  if (!r.ok) return r.data.error || 'Maaf, saya tidak dapat memproses tempahan itu. Sila guna borang dalam tab e-Tempahan.';
  const { draft, semak, kurang = [], dipilih_auto } = r.data;
  tp.editingId = null;
  await tpShowCard(draft, { semak, kurang, dipilihAuto: dipilih_auto });
  if (kurang.length) return `Saya sudah sediakan draf tempahan, tetapi ${kurang.join(', ')} belum dinyatakan. Sila lengkapkan dalam kad tempahan.`;
  if (semak && semak.sah && semak.tersedia) return 'Draf tempahan sudah sedia dan slot masih kosong. Sila semak kad tempahan dan tekan Sahkan.';
  if (semak && semak.sah === false) return `Tempahan belum boleh dibuat: ${semak.error}`;
  return 'Slot itu sudah ditempah. Saya tunjukkan pilihan lain dalam kad tempahan.';
}

// ── Admin ──────────────────────────────────────────────────────────────────
async function tpAdminLoad() {
  tp.adminMode = !currentUserSession;
  if (!tp.admin.week) tp.admin.week = tpThisWeek();
  if (!tp.peralatanList.length || !tpDibuka) { tpDibuka = null; await tpCheckOpen(); }
  await Promise.all([tpAdminLoadAset(), tpLoadPenutupan()]);
  tpFillRoomFilter('tp-al-bilik', tp.admin.aset);
  tpAdminFillTutupBilik();
  tpAdminAnInit();
  await Promise.all([tpAdminLoadWeek(), tpAdminRenderAnalysis(), tpAdminLoadList(), tpAdminLoadTeknikal(), tpAdminLoadTutup(), tpAdminLoadAlat()]);
  tpAdminSetPane(tp.admin.pane || 'tindakan');
}

function tpAdminSetPane(pane) {
  tp.admin.pane = pane;
  document.querySelectorAll('#admin-tab-tempahan .tpa-tabs .tp-tab').forEach(b => {
    const on = b.dataset.pane === pane;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  for (const k of ['tindakan', 'tempahan', 'analisis', 'tetapan']) {
    const el = document.getElementById(`tpa-pane-${k}`);
    if (el) el.style.display = k === pane ? '' : 'none';
  }
}

async function tpAdminLoadAset() {
  const r = await tpApi('/admin/aset', { admin: true });
  tp.admin.aset = r.ok ? r.data : [];
  tpAdminRenderAset();
}
function tpAdminRenderAset() {
  const semua = document.getElementById('tpa-aset-semua');
  const list = tp.admin.aset.filter(a => (semua && semua.checked) || a.status !== 'tidak_aktif');
  const hidden = tp.admin.aset.length - list.length;
  const statusLabel = { aktif: 'Aktif', penyelenggaraan: 'Penyelenggaraan', tidak_aktif: 'Tidak aktif' };
  document.getElementById('tp-aset-body').innerHTML = list.map(a => `
    <tr>
      <td><i class="fa-solid ${TP_JENIS[a.jenis].icon}"></i> ${TP_JENIS[a.jenis].label}</td>
      <td style="font-weight:600;">${tpEsc(a.nama)}</td>
      <td>${tpEsc(a.butiran || '-')}</td>
      <td>${a.kapasiti || '-'}</td>
      <td>${a.tempahan_akan_datang}</td>
      <td>
        <label class="tp-sr" for="tp-status-${a.id}">Status ${tpEsc(a.nama)}</label>
        <select id="tp-status-${a.id}" class="form-select" style="padding:5px 8px;font-size:0.8rem;" onchange="tpAdminSetStatus('${a.id}', this)">
          ${Object.entries(statusLabel).map(([k, v]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </td>
      <td><button type="button" class="staff-action-btn staff-action-edit" onclick="tpAdminEditAset('${a.id}')"><i class="fa-solid fa-pen"></i> Edit</button></td>
    </tr>`).join('') + (hidden ? `<tr><td colspan="7" class="tp-empty" style="text-align:center;">${hidden} aset tidak aktif disembunyikan.</td></tr>` : '')
    || '<tr><td colspan="7" class="tp-empty" style="text-align:center;">Belum ada aset. Tambah bot, kenderaan atau bilik di atas.</td></tr>';
}

async function tpAdminLoadWeek() {
  const w = tp.admin.week;
  const r = await tpApi(`/admin/tempahan?from=${w}&to=${tpAddDays(w, 6)}`, { admin: true });
  const bookings = (r.ok ? r.data : []).filter(b => b.status === 'aktif');
  tpRenderTypes('tp-admin-types', tp.admin.jenis, 'tpAdminSetJenis');
  document.getElementById('tp-admin-week-label').textContent = tpWeekLabel(w, tp.admin.jenis);
  tpRenderGrid('tp-admin-grid', { aset: tp.admin.aset, bookings, week: w, jenis: tp.admin.jenis, clickable: tp.admin.jenis === 'bilik' });
}
function tpAdminSetJenis(j) { tp.admin.jenis = j; tpAdminLoadWeek(); }
function tpAdminShiftWeek(n) { tp.admin.week = n === 0 ? tpThisWeek() : tpAddDays(tp.admin.week, n); tpAdminLoadWeek(); }

async function tpAdminSaveAset(e) {
  e.preventDefault();
  const body = {
    id: document.getElementById('tp-a-id').value || undefined,
    jenis: document.getElementById('tp-a-jenis').value,
    nama: document.getElementById('tp-a-nama').value.trim(),
    butiran: document.getElementById('tp-a-butiran').value.trim(),
    kapasiti: document.getElementById('tp-a-kapasiti').value,
  };
  const r = await tpApi('/admin/aset', { method: 'POST', body, admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal menyimpan aset.', 'error'); return; }
  showToast(body.id ? 'Aset dikemaskini.' : 'Aset ditambah.', 'success');
  tpAdminResetAsetForm();
  await tpAdminLoadAset();
  tpAdminLoadWeek();
}
function tpAdminEditAset(id) {
  const a = tp.admin.aset.find(x => x.id === id);
  if (!a) return;
  document.getElementById('tp-a-id').value = a.id;
  document.getElementById('tp-a-jenis').value = a.jenis;
  document.getElementById('tp-a-nama').value = a.nama;
  document.getElementById('tp-a-butiran').value = a.butiran || '';
  document.getElementById('tp-a-kapasiti').value = a.kapasiti || '';
  document.getElementById('tp-a-submit').textContent = 'Simpan';
  document.getElementById('tp-a-cancel').style.display = '';
  document.getElementById('tp-aset-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function tpAdminResetAsetForm() {
  document.getElementById('tp-aset-form').reset();
  document.getElementById('tp-a-id').value = '';
  document.getElementById('tp-a-submit').textContent = 'Tambah';
  document.getElementById('tp-a-cancel').style.display = 'none';
}
async function tpAdminSetStatus(id, sel) {
  const a = tp.admin.aset.find(x => x.id === id);
  const status = sel.value;
  if (status !== 'aktif' && a.tempahan_akan_datang > 0) {
    const ok = await tpAskToast(`${a.nama} ada ${a.tempahan_akan_datang} tempahan akan datang. Pemilik akan dimaklumkan untuk menempah semula. Teruskan?`, 'Ya, teruskan', 'Batal');
    if (!ok) { sel.value = a.status; return; }
  }
  const r = await tpApi(`/admin/aset/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status }, admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal menukar status.', 'error'); sel.value = a.status; return; }
  showToast(r.data.terjejas ? `Status dikemaskini. ${r.data.terjejas} pemilik tempahan dimaklumkan.` : 'Status dikemaskini.', 'success');
  await tpAdminLoadAset();
  tpAdminLoadWeek();
}

// ── Admin: analisis ────────────────────────────────────────────────────────
function tpMonthRange(ym) {
  const from = ym + '-01';
  const next = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1)).toISOString().slice(0, 10);
  return { from, to: tpAddDays(next, -1) };
}
const tpMs = dt => Date.parse(dt + ':00Z');

// Penapis analisis: tempoh (hari / minggu / bulan / tahun / julat dari–hingga) dan bilik (boleh pilih lebih daripada satu)
const TP_BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
tp.an = { period: 'bulan', anchor: null, bilik: null }; // bilik: null = semua, atau Set id aset
function tpAdminAnInit() {
  if (tp.an.anchor) return;
  const today = mytTodayStr();
  tp.an.anchor = today;
  document.getElementById('tp-an-dari').value = today.slice(0, 8) + '01';
  document.getElementById('tp-an-hingga').value = today;
  tpAnSyncUi();
}
function tpAnRange() {
  const a = tp.an.anchor || mytTodayStr();
  switch (tp.an.period) {
    case 'hari': return { from: a, to: a };
    case 'minggu': { const isnin = tpAddDays(a, -((tpDow(a) + 6) % 7)); return { from: isnin, to: tpAddDays(isnin, 6) }; }
    case 'tahun': return { from: a.slice(0, 4) + '-01-01', to: a.slice(0, 4) + '-12-31' };
    case 'julat': {
      let from = document.getElementById('tp-an-dari').value || a, to = document.getElementById('tp-an-hingga').value || from;
      if (to < from) [from, to] = [to, from];
      return { from, to };
    }
    default: return tpMonthRange(a.slice(0, 7));
  }
}
function tpAnLabel({ from, to }) {
  const bulan = ds => `${TP_BULAN[+ds.slice(5, 7) - 1]} ${ds.slice(0, 4)}`;
  switch (tp.an.period) {
    case 'hari': return `${TP_HARI[tpDow(from)]}, ${tpDate(from)}`;
    case 'bulan': return bulan(from);
    case 'tahun': return `Tahun ${from.slice(0, 4)}`;
    default: return from === to ? tpDate(from) : `${tpDate(from)} – ${tpDate(to)}`;
  }
}
function tpAnSyncUi() {
  document.querySelectorAll('#tp-an-period .period-btn').forEach(b => {
    const on = b.dataset.p === tp.an.period;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const julat = tp.an.period === 'julat';
  document.getElementById('tp-an-nav').style.display = julat ? 'none' : '';
  document.getElementById('tp-an-julat').style.display = julat ? '' : 'none';
  document.getElementById('tp-an-anchor').value = tp.an.anchor || '';
  document.getElementById('tp-an-label').textContent = tpAnLabel(tpAnRange());
}
function tpAnSetPeriod(p) { tp.an.period = p; tpAnSyncUi(); tpAdminRenderAnalysis(); }
function tpAnSetAnchor(v) { if (!v) return; tp.an.anchor = v; tpAnSyncUi(); tpAdminRenderAnalysis(); }
function tpAnShift(n) {
  const a = tp.an.anchor || mytTodayStr();
  if (tp.an.period === 'hari') tp.an.anchor = tpAddDays(a, n);
  else if (tp.an.period === 'minggu') tp.an.anchor = tpAddDays(a, 7 * n);
  else if (tp.an.period === 'tahun') tp.an.anchor = `${+a.slice(0, 4) + n}-01-01`;
  else { const d = new Date(Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1 + n, 1)); tp.an.anchor = d.toISOString().slice(0, 10); }
  tpAnSyncUi(); tpAdminRenderAnalysis();
}
function tpAnToggleBilik(id, on) {
  const semua = tpAnAsetList().map(a => a.id);
  if (id === '*') tp.an.bilik = on ? null : new Set();
  else {
    const set = tp.an.bilik ? new Set(tp.an.bilik) : new Set(semua);
    if (on) set.add(id); else set.delete(id);
    tp.an.bilik = semua.every(x => set.has(x)) ? null : set;
  }
  tpAdminRenderAnalysis();
}
function tpAnAsetList() {
  const dibuka = tp.jenisDibuka && tp.jenisDibuka.length ? tp.jenisDibuka : ['bilik'];
  return tp.admin.aset.filter(a => a.status !== 'tidak_aktif' && dibuka.includes(a.jenis));
}
function tpAnRenderBilik() {
  const list = tpAnAsetList();
  const pilih = id => !tp.an.bilik || tp.an.bilik.has(id);
  const chip = (id, nama, on) => `<label class="tp-an-chip ${on ? 'on' : ''}"><input type="checkbox" ${on ? 'checked' : ''}
      onchange="tpAnToggleBilik('${tpEsc(id)}', this.checked)"> ${tpEsc(nama)}</label>`;
  document.getElementById('tp-an-bilik').innerHTML = '<span class="tp-label-inline">Bilik:</span>' +
    chip('*', 'Semua', !tp.an.bilik) + list.map(a => chip(a.id, a.nama, pilih(a.id))).join('');
}
// ── Pengiraan analisis e-Tempahan (dikongsi oleh paparan, PDF dan Excel) ──
// Waktu bekerja untuk kadar penggunaan: Isnin–Jumaat 07:30–17:00
const TP_AN_JAM = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16]; // slot jam bagi peta waktu sibuk
const TP_AN_WARNA = { bilik: '#1d4ed8', kenderaan: '#16a34a', bot: '#0891b2' };
const tpHariKerja = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = tpAddDays(d, 1)) if (tpDow(d) >= 1 && tpDow(d) <= 5) out.push(d);
  return out;
};
// Tempoh perbandingan: bulan penuh → bulan sebelumnya (sama bilangan bulan); selain itu → tempoh sama panjang sebelumnya
function tpJulatLepas(from, to) {
  const akhirBulan = ds => tpAddDays(new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7), 1)).toISOString().slice(0, 10), -1);
  if (from.slice(8) === '01' && to === akhirBulan(to)) {
    const nBulan = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1;
    const mula = new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1 - nBulan, 1)).toISOString().slice(0, 10);
    return { from: mula, to: tpAddDays(from, -1) };
  }
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  return { from: tpAddDays(from, -n), to: tpAddDays(from, -1) };
}
// Pasukan Teknikal: pelantikan, pengesahan, persediaan dan agihan tugasan (ketua + ahli)
function tpKiraTeknikal(rows, ptList, jamB, kini) {
  const perlu = rows.filter(b => b.aset_jenis === 'bilik' && b.perlu_teknikal);
  const dilantik = perlu.filter(b => b.pegawai_teknikal);
  const disahkan = dilantik.filter(b => b.teknikal_disahkan_at);
  const jamAntara = (a, b) => (a && b) ? (Date.parse(b) - Date.parse(a)) / 3600000 : null;
  const purata = a => { const x = a.filter(v => v != null && v >= 0); return x.length ? x.reduce((t, v) => t + v, 0) / x.length : null; };
  const selesai = dilantik.filter(b => b.tamat <= kini && tpSediaKira(b).jumlah);
  const peg = new Map();
  const tambah = (email, nama, sektor) => {
    const k = String(email || nama || '').toLowerCase();
    if (!k) return null;
    if (!peg.has(k)) peg.set(k, { nama: nama || email, sektor: sektor || '', ketua: 0, ahli: 0, jam: 0, disahkan: 0, belum: 0, _sahkan: [] });
    const e = peg.get(k);
    if (nama && (!e.nama || e.nama === email)) e.nama = nama;
    if (sektor && !e.sektor) e.sektor = sektor;
    return e;
  };
  for (const p of ptList || []) if (!p.nyahaktif_at) tambah(p.email, p.nama, p.sektor);
  for (const b of dilantik) {
    const k = tambah(b.pegawai_teknikal, b.pegawai_teknikal_nama, '');
    k.ketua++; k.jam += jamB(b);
    if (b.teknikal_disahkan_at) { k.disahkan++; k._sahkan.push(jamAntara(b.teknikal_dilantik_at || b.memo_dihantar_at, b.teknikal_disahkan_at)); } else k.belum++;
    for (const m of b.ahli || []) {
      const e = tambah(m.email, m.nama, m.sektor);
      if (!e) continue;
      e.ahli++; e.jam += jamB(b);
      if (m.disahkan_at) { e.disahkan++; e._sahkan.push(jamAntara(b.teknikal_dilantik_at || m.memo_dihantar_at, m.disahkan_at)); } else e.belum++;
    }
  }
  const pegawai = [...peg.values()].map(({ _sahkan, ...e }) => ({ ...e, tugasan: e.ketua + e.ahli, jam: Math.round(e.jam * 10) / 10, purataSahkan: purata(_sahkan) }))
    .sort((a, b) => b.tugasan - a.tugasan || b.jam - a.jam || a.nama.localeCompare(b.nama));
  return {
    perlu: perlu.length, dilantik: dilantik.length, belumDilantik: perlu.length - dilantik.length,
    disahkan: disahkan.length, belumDisahkan: dilantik.length - disahkan.length,
    memo: dilantik.filter(b => b.memo_dihantar_at).length,
    ahliTambahan: dilantik.reduce((t, b) => t + (b.ahli || []).length, 0),
    purataLantik: purata(dilantik.map(b => jamAntara(b.created_at, b.teknikal_dilantik_at || b.memo_dihantar_at))),
    purataSahkan: purata(disahkan.map(b => jamAntara(b.teknikal_dilantik_at || b.memo_dihantar_at, b.teknikal_disahkan_at))),
    persediaanSelesai: selesai.length, persediaanLengkap: selesai.filter(b => { const k = tpSediaKira(b); return k.siap >= k.jumlah; }).length,
    pegawai,
    bantuan: (() => { const m = new Map(); for (const b of perlu) { const t = String(b.bantuan_teknikal || '').replace(/\s+/g, ' ').trim(); if (t) { const k = t.toLowerCase(); const e = m.get(k) || { nama: t, n: 0 }; e.n++; m.set(k, e); } } return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 8); })(),
  };
}
function tpKiraAnalisis(semua, from, to, asetList, ptList) {
  const t0 = tpMs(from + 'T00:00'), t1 = tpMs(tpAddDays(to, 1) + 'T00:00');
  const all = semua.filter(b => tpMs(b.mula) < t1 && tpMs(b.tamat) > t0);
  const rows = all.filter(b => b.status === 'aktif');
  const batal = all.filter(b => b.status !== 'aktif');
  const hariKerja = tpHariKerja(from, to);
  const jamB = b => Math.max(0, Math.min(tpMs(b.tamat), t1) - Math.max(tpMs(b.mula), t0)) / 3600000;
  const kerjaMin = b => hariKerja.reduce((s, d) => {
    const m = Math.max(tpMs(b.mula), tpMs(d + 'T07:30')), e = Math.min(tpMs(b.tamat), tpMs(d + 'T17:00'));
    return s + (e > m ? (e - m) / 60000 : 0);
  }, 0);
  const capMin = hariKerja.length * 570;
  const kumpul = (list, kunci, extra) => {
    const m = new Map();
    for (const b of list) {
      const k = kunci(b);
      if (!k) continue;
      const e = m.get(k.id) || { nama: k.nama, sub: k.sub || '', n: 0, jam: 0 };
      e.n++; e.jam += jamB(b);
      if (extra) extra(e, b);
      m.set(k.id, e);
    }
    return [...m.values()].map(e => ({ ...e, jam: Math.round(e.jam * 10) / 10 })).sort((a, b) => b.n - a.n || b.jam - a.jam || a.nama.localeCompare(b.nama));
  };
  const teks = v => String(v || '').replace(/\s+/g, ' ').trim();

  // Aset: yang aktif dalam jenis dibuka, atau ada tempahan dalam tempoh
  const ada = new Set(all.map(b => b.aset_id));
  const aset = asetList.filter(a => ada.has(a.id) || a.status !== 'tidak_aktif').map(a => {
    const r = rows.filter(b => b.aset_id === a.id);
    const min = r.reduce((s, b) => s + kerjaMin(b), 0);
    return { id: a.id, nama: a.nama, jenis: a.jenis, n: r.length, jam: Math.round(r.reduce((s, b) => s + jamB(b), 0) * 10) / 10,
      pct: capMin ? Math.round(min / capMin * 100) : 0, batal: batal.filter(b => b.aset_id === a.id).length, _min: min };
  }).sort((x, y) => TP_JENIS_SUSUN.indexOf(x.jenis) - TP_JENIS_SUSUN.indexOf(y.jenis) || y.pct - x.pct || y.n - x.n);
  const bilikAset = aset.filter(a => a.jenis === 'bilik');
  const kadarBilik = bilikAset.length && capMin ? Math.round(bilikAset.reduce((s, a) => s + a._min, 0) / (capMin * bilikAset.length) * 100) : null;

  const jenis = TP_JENIS_SUSUN.map(j => {
    const r = rows.filter(b => b.aset_jenis === j);
    return { jenis: j, nama: TP_JENIS[j].label, n: r.length, jam: Math.round(r.reduce((s, b) => s + jamB(b), 0) * 10) / 10 };
  }).filter(x => x.n || aset.some(a => a.jenis === x.jenis));

  // Peta waktu sibuk: bilangan tempahan yang sedang berjalan bagi setiap slot jam (Isnin–Jumaat)
  const heat = [1, 2, 3, 4, 5].map(() => TP_AN_JAM.map(() => 0));
  for (const b of rows) {
    for (const d of hariKerja) {
      const r = heat[tpDow(d) - 1];
      TP_AN_JAM.forEach((h, i) => {
        const s = tpMs(`${d}T${String(h).padStart(2, '0')}:${h === 7 ? '30' : '00'}`), e = tpMs(`${d}T${String(h + 1).padStart(2, '0')}:00`);
        if (tpMs(b.mula) < e && tpMs(b.tamat) > s) r[i]++;
      });
    }
  }

  // Trend: harian bagi tempoh ≤ 62 hari, selain itu bulanan
  const nHari = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const trend = [];
  if (nHari <= 62) {
    for (let d = from; d <= to; d = tpAddDays(d, 1)) trend.push({ nama: `${tpDate(d).slice(0, 5)} ${TP_HARI[tpDow(d)].slice(0, 3)}`, n: rows.filter(b => b.mula.slice(0, 10) === d).length, minggu: tpDow(d) === 0 || tpDow(d) === 6 });
  } else {
    for (let m = from.slice(0, 7); m <= to.slice(0, 7) && trend.length < 36;) {
      trend.push({ nama: `${TP_BULAN[+m.slice(5, 7) - 1].slice(0, 3)} ${m.slice(0, 4)}`, n: rows.filter(b => b.mula.slice(0, 7) === m).length });
      m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7);
    }
  }

  const tempohJam = rows.map(b => (tpMs(b.tamat) - tpMs(b.mula)) / 3600000).filter(x => x > 0);
  const awalHari = rows.map(b => (tpMs(b.mula) - (Date.parse(b.created_at) + 8 * 3600000)) / 86400000).filter(x => x >= 0);
  const purata = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const bukanBilik = rows.filter(b => b.aset_jenis !== 'bilik');
  const bilik = rows.filter(b => b.aset_jenis === 'bilik');
  const alat = new Map();
  for (const b of bilik) {
    for (const x of [...(Array.isArray(b.peralatan) ? b.peralatan : []), ...(teks(b.peralatan_lain) ? ['Lain-lain'] : [])]) {
      const k = teks(x);
      if (k) alat.set(k, (alat.get(k) || 0) + 1);
    }
  }
  return {
    from, to, hariKerja: hariKerja.length,
    jumlah: rows.length, batal: batal.length, jumlahSemua: all.length,
    kadarBatal: all.length ? Math.round(batal.length / all.length * 100) : 0,
    jam: Math.round(rows.reduce((s, b) => s + jamB(b), 0) * 10) / 10,
    kadarBilik,
    purataTempoh: purata(tempohJam), purataAwal: purata(awalHari),
    pengguna: new Set(rows.map(b => String(b.nama || b.email).trim().toLowerCase())).size,
    aset: aset.map(({ _min, ...a }) => a), jenis, heat, trend, trendHarian: nHari <= 62,
    // Bilangan tempahan mengikut hari mula (Isnin–Jumaat); berbeza daripada peta waktu sibuk yang mengira slot jam
    ikutHariMula: [1, 2, 3, 4, 5].map(h => rows.filter(b => tpDow(b.mula.slice(0, 10)) === h).length),
    sektor: kumpul(rows, b => ({ id: b.sektor || '-', nama: b.sektor || '-' })),
    penggunaTop: kumpul(rows, b => ({ id: String(b.nama || b.email).trim().toLowerCase(), nama: b.nama || b.email, sub: b.sektor || '' })).slice(0, 10),
    tujuan: kumpul(rows, b => teks(b.tujuan) && ({ id: teks(b.tujuan).toLowerCase(), nama: teks(b.tujuan) })).slice(0, 10),
    sebabBatal: kumpul(batal, b => { const s = teks(b.sebab_batal) || 'Tiada sebab dinyatakan'; return { id: s.toLowerCase(), nama: s }; }),
    destinasi: kumpul(bukanBilik, b => teks(b.destinasi) && ({ id: teks(b.destinasi).toUpperCase(), nama: teks(b.destinasi) })).slice(0, 10),
    perjalanan: bukanBilik.length,
    penumpang: bukanBilik.reduce((s, b) => s + (Number(b.penumpang) || 0), 0),
    mod: kumpul(bilik, b => b.mod_program && ({ id: b.mod_program, nama: TP_MOD[b.mod_program] || b.mod_program })),
    peralatan: [...alat.entries()].map(([nama, n]) => ({ nama, n })).sort((a, b) => b.n - a.n || a.nama.localeCompare(b.nama)),
    teknikal: bilik.filter(b => b.perlu_teknikal).length, bilik: bilik.length,
    tek: tpKiraTeknikal(rows, ptList, jamB, tpNowDt()),
    senarai: all,
  };
}
const tpJamFmt = h => h == null ? '-' : h < 1 ? `${Math.round(h * 60)} minit` : `${Math.round(h * 10) / 10} jam`;
const tpHariFmt = h => h == null ? '-' : `${h.toFixed(1)} hari`;

// HTML analisis (komponen lp* daripada index.html) — digunakan dalam paparan dan PDF
const tpE = v => escapeHtml(String(v ?? ''));
// Ringkasan angka bagi setiap panel — dihantar kepada AI untuk penerangan
function tpAiBahagian(d, lepas, L) {
  const lp = lepas || {};
  const t = d.tek;
  let hMax = 0, hPos = null;
  d.heat.forEach((row, i) => row.forEach((n, j) => { if (n > hMax) { hMax = n; hPos = [i, j]; } }));
  const b = [
    { kunci: 'aset', tajuk: 'Penggunaan aset & masa', data: {
      jumlahTempahan: d.jumlah, tempohLepas: { label: L, jumlah: lp.jumlah, kadarBilik: lp.kadarBilik }, jam: d.jam, kadarPenggunaanBilikPeratus: d.kadarBilik,
      bilik: d.aset.filter(a => a.jenis === 'bilik').map(a => ({ nama: a.nama, peratusWaktuBekerja: a.pct, tempahan: a.n, jam: a.jam })),
      kenderaanBot: d.aset.filter(a => a.jenis !== 'bilik').map(a => ({ nama: a.nama, jenis: a.jenis, tempahan: a.n, jam: a.jam })),
      waktuPalingSibuk: hPos ? { hari: TP_HARI[hPos[0] + 1], jam: TP_AN_JAM[hPos[1]] === 7 ? '7:30' : TP_AN_JAM[hPos[1]] + ':00',
        jumlahTempahanPadaSlotIniBagiSemuaMingguDalamTempoh: hMax, nota: 'Bukan tempahan serentak pada satu hari; ini jumlah bagi slot jam yang sama merentas semua minggu dalam tempoh.' } : null,
      bilanganTempahanIkutHariMula: (d.ikutHariMula || []).map((n, i) => ({ hari: TP_HARI[i + 1], tempahan: n })),
      trend: d.trend.map(x => ({ tempoh: x.nama, n: x.n })) } },
    { kunci: 'siapa', tajuk: 'Siapa yang menempah', data: {
      sektor: d.sektor.map(x => ({ sektor: x.nama, tempahan: x.n, jam: x.jam })), jenisAset: d.jenis.map(x => ({ jenis: x.nama, tempahan: x.n })),
      bilanganPengguna: d.pengguna, penggunaPalingKerap: d.penggunaTop.slice(0, 5).map(x => ({ nama: x.nama, sektor: x.sub, tempahan: x.n })),
      tujuanUtama: d.tujuan.slice(0, 6).map(x => ({ tujuan: x.nama, n: x.n })) } },
    { kunci: 'lain', tajuk: 'Pembatalan, perjalanan & keperluan bilik', data: {
      dibatalkan: d.batal, daripada: d.jumlahSemua, kadarBatalPeratus: d.kadarBatal, batalTempohLepas: lp.batal,
      sebabBatal: d.sebabBatal.map(x => ({ sebab: x.nama, n: x.n })), perjalanan: d.perjalanan, penumpang: d.penumpang,
      destinasi: d.destinasi.slice(0, 6).map(x => ({ destinasi: x.nama, n: x.n })), modBilik: d.mod.map(m => ({ mod: m.nama, n: m.n })),
      peralatanDiminta: d.peralatan.slice(0, 6).map(x => ({ peralatan: x.nama, n: x.n })), purataTempohJam: d.purataTempoh, purataDitempahAwalHari: d.purataAwal } },
  ];
  if (t.perlu || t.pegawai.some(p => p.tugasan)) b.splice(2, 0, { kunci: 'teknikal', tajuk: 'Pasukan Teknikal yang dilantik', data: {
    permintaanBantuan: t.perlu, dilantik: t.dilantik, dilantikDanDisahkan: t.disahkan, belumDisahkan: t.belumDisahkan, belumDilantik: t.belumDilantik,
    purataJamUntukMelantik: t.purataLantik, purataJamPegawaiMengesahkan: t.purataSahkan, memoDihantar: t.memo,
    persediaanLengkap: t.persediaanLengkap, programSelesai: t.persediaanSelesai, ahliTambahan: t.ahliTambahan,
    agihan: t.pegawai.map(p => ({ nama: p.nama, ketua: p.ketua, ahli: p.ahli, jam: p.jam, belumDisahkan: p.belum })),
    jenisBantuan: t.bantuan.slice(0, 6).map(x => ({ bantuan: x.nama, n: x.n })) } });
  return b;
}

// cta: senarai carta (skrin); ai: objek skrin dari lpAiDaftar (butang Jana oleh admin) atau { kunci: teks } (PDF)
function tpAnalisisHtml(d, lepas, labelLepas, cta, ai) {
  const lp = lepas || null, L = labelLepas;
  const chip = (k, opt) => lp ? lpChip(d[k], lp[k], L, opt) : '';
  const kad = [
    lpKad('Jumlah tempahan', lpNum(d.jumlah), '', '', '#1d4ed8', { ikon: 'fa-calendar-check', subHtml: chip('jumlah') }),
    lpKad('Jam digunakan', lpNum(d.jam), 'jam', '', '#7c3aed', { ikon: 'fa-clock', subHtml: chip('jam') }),
    d.kadarBilik != null ? lpKad('Kadar penggunaan bilik', `${d.kadarBilik}%`, '', 'daripada waktu bekerja', '#0891b2',
      { ikon: 'fa-door-open', subHtml: lp && lp.kadarBilik != null ? lpChip(d.kadarBilik, lp.kadarBilik, L, { mata: true, baik: 'naik' }) : '' }) : '',
    lpKad('Dibatalkan', lpNum(d.batal), d.jumlahSemua ? `(${d.kadarBatal}%)` : '', '', '#dc2626', { ikon: 'fa-ban', subHtml: chip('batal', { baik: 'turun' }) }),
    lpKad('Purata tempoh', tpE(tpJamFmt(d.purataTempoh)), '', 'bagi satu tempahan', '#d97706', { ikon: 'fa-hourglass-half' }),
    lpKad('Purata ditempah awal', tpE(tpHariFmt(d.purataAwal)), '', 'sebelum tarikh guna', '#16a34a', { ikon: 'fa-calendar-plus' }),
    lpKad('Pengguna', lpNum(d.pengguna), 'orang', '', '#0ea5e9', { ikon: 'fa-users', subHtml: chip('pengguna') }),
  ].join('');
  if (!d.jumlahSemua) return `<div class="lp-kpi">${kad}</div><div class="lp-kosong">Tiada tempahan dalam tempoh yang dipilih.</div>`;

  // ── Rumusan dalam bahasa mudah ──
  const r = [];
  if (lp && lp.jumlah) {
    const p = Math.round((d.jumlah - lp.jumlah) / lp.jumlah * 100);
    r.push({ ikon: p >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down', clr: '#1d4ed8', html: `<b>${d.jumlah}</b> tempahan, ${p === 0 ? 'sama seperti' : `<b>${Math.abs(p)}% ${p > 0 ? 'lebih banyak' : 'lebih sedikit'}</b> berbanding`} ${tpE(L)}.` });
  } else r.push({ ikon: 'fa-calendar-check', clr: '#1d4ed8', html: `<b>${d.jumlah}</b> tempahan aktif dalam tempoh ini.` });
  const bilikTop = d.aset.filter(a => a.jenis === 'bilik' && a.n).sort((a, b) => b.pct - a.pct)[0];
  if (bilikTop) r.push({ ikon: 'fa-door-open', clr: '#0891b2', html: `Bilik paling digunakan: <b>${tpE(bilikTop.nama)}</b> (${bilikTop.pct}% waktu bekerja, ${bilikTop.n} tempahan).` });
  let hMax = 0, hPos = null;
  d.heat.forEach((row, i) => row.forEach((n, j) => { if (n > hMax) { hMax = n; hPos = [i, j]; } }));
  if (hPos) r.push({ ikon: 'fa-fire', clr: '#ea580c', html: `Waktu paling sibuk: <b>${TP_HARI[hPos[0] + 1]}, ${TP_AN_JAM[hPos[1]] === 7 ? '7:30' : TP_AN_JAM[hPos[1]] + ':00'}</b>. Elakkan menetapkan program baharu pada waktu ini jika boleh.` });
  if (d.sektor[0]) r.push({ ikon: 'fa-sitemap', clr: '#7c3aed', html: `Sektor paling banyak menempah: <b>${tpE(d.sektor[0].nama)}</b> (${d.sektor[0].n} tempahan, ${Math.round(d.sektor[0].n / d.jumlah * 100)}%).` });
  const t = d.tek;
  if (t.perlu) {
    r.push({ ikon: 'fa-screwdriver-wrench', clr: t.belumDilantik ? '#dc2626' : '#16a34a',
      html: `Pasukan Teknikal: <b>${t.dilantik} daripada ${t.perlu}</b> permintaan sudah dilantik pegawai${t.belumDilantik ? `, <b>${t.belumDilantik} belum dilantik</b>` : ''}${t.belumDisahkan ? `; ${t.belumDisahkan} belum disahkan oleh pegawai` : ''}.` });
  }
  if (d.batal) r.push({ ikon: 'fa-ban', clr: '#dc2626', html: `<b>${d.batal}</b> tempahan dibatalkan (${d.kadarBatal}%)${d.sebabBatal[0] ? `; sebab paling kerap: ${tpE(d.sebabBatal[0].nama)}` : ''}.` });

  // ── Penggunaan aset & masa ──
  const maksHeat = Math.max(1, ...d.heat.flat());
  const sel = n => { const a = n / maksHeat; return `<td style="background:rgba(29,78,216,${n ? (0.1 + a * 0.85).toFixed(2) : 0.04});color:${a > 0.5 ? '#fff' : '#0f172a'}">${n || ''}</td>`; };
  const heat = `<div class="lp-scroll"><table class="lp-heat"><thead><tr><th></th>${TP_AN_JAM.map(h => `<th>${h === 7 ? '7:30' : h + ':00'}</th>`).join('')}</tr></thead>
    <tbody>${d.heat.map((row, i) => `<tr><th>${TP_HARI[i + 1]}</th>${row.map(sel).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="lp-heat-leg">Kurang sibuk <i></i> Sangat sibuk</div>`;
  const jamLbl = h => h === 7 ? '7:30' : h + ':00';
  const donut = (list, jumlahLbl, unit) => ({
    chart: { type: 'donut', height: 270, width: '100%' }, series: list.map(x => x.n), labels: list.map(x => x.nama), colors: list.map(x => x.clr),
    legend: { position: 'right', fontSize: '13px', formatter: (n, o) => `${n} — <b>${o.w.globals.series[o.seriesIndex]}</b> (${Math.round(o.w.globals.seriesPercent[o.seriesIndex][0])}%)` },
    dataLabels: { enabled: true, formatter: v => v >= 6 ? Math.round(v) + '%' : '', dropShadow: { enabled: false } },
    plotOptions: { pie: { donut: { size: '62%', labels: { show: true, value: { fontSize: '22px', fontWeight: 800 },
      total: { show: true, label: jumlahLbl, fontSize: '12px', color: '#64748b', formatter: w => lpNum(w.globals.seriesTotals.reduce((a, b) => a + b, 0)) } } } } },
    stroke: { width: 2, colors: ['#fff'] }, tooltip: { y: { formatter: v => `${v} ${unit}` } },
    responsive: [{ breakpoint: 640, options: { chart: { height: 330 }, legend: { position: 'bottom' } } }],
  });
  const SEK_WARNA = ['#7c3aed', '#1d4ed8', '#0891b2', '#16a34a', '#d97706', '#db2777', '#0e9488', '#ea580c', '#64748b'];
  const asetBar = lpBar(d.aset.filter(a => a.jenis === 'bilik').map(a => ({ nama: a.nama, sub: `${a.n} tempahan · ${lpNum(a.jam)} jam`, n: a.pct, papar: `${a.pct}%`, clr: TP_AN_WARNA.bilik })), 'Tiada bilik.');
  const lain = d.aset.filter(a => a.jenis !== 'bilik');
  const bilikL = d.aset.filter(a => a.jenis === 'bilik');
  const cBilik = lpCarta(cta, asetBar, {
    chart: { type: 'bar', height: Math.max(150, bilikL.length * 46 + 40) },
    series: [{ name: 'Penggunaan', data: bilikL.map(a => a.pct) }],
    xaxis: { categories: bilikL.map(a => a.nama), max: Math.max(10, Math.ceil(Math.max(0, ...bilikL.map(a => a.pct)) / 10) * 10), labels: { formatter: v => v + '%' } },
    yaxis: { labels: { maxWidth: 200, style: { fontSize: '12px', fontWeight: 600 } } },
    plotOptions: { bar: { horizontal: true, borderRadius: 5, barHeight: '58%', borderRadiusApplication: 'end' } },
    colors: [TP_AN_WARNA.bilik], dataLabels: { enabled: true, formatter: v => v + '%', offsetX: 4, style: { fontSize: '11px' } },
    tooltip: { y: { formatter: (v, o) => { const a = bilikL[o.dataPointIndex]; return `${v}% · ${a.n} tempahan · ${lpNum(a.jam)} jam`; } } },
  }, Math.max(150, bilikL.length * 46 + 40));
  const hariL = [1, 2, 3, 4, 5].map(i => TP_HARI[i]);
  const cHeat = lpCarta(cta, heat, {
    chart: { type: 'heatmap', height: 270 },
    series: d.heat.map((row, i) => ({ name: hariL[i], data: row.map((n, j) => ({ x: jamLbl(TP_AN_JAM[j]), y: n })) })).reverse(),
    colors: ['#1d4ed8'], legend: { show: false },
    plotOptions: { heatmap: { radius: 5, shadeIntensity: 0.65, colorScale: { ranges: [{ from: 0, to: 0, color: '#f1f5f9' }] } } },
    stroke: { width: 3, colors: ['#fff'] },
    dataLabels: { enabled: true, formatter: v => v || '', style: { fontSize: '11px', colors: [({ series, seriesIndex, dataPointIndex }) => series[seriesIndex][dataPointIndex] > maksHeat * 0.45 ? '#fff' : '#1e3a8a'] } },
    tooltip: { y: { formatter: v => `${v} tempahan berjalan` } },
  }, 270);
  const cTrend = lpCarta(cta, lpBar(d.trend.map(x => ({ nama: x.nama, n: x.n, clr: x.minggu ? '#94a3b8' : '#1d4ed8' }))), {
    chart: { type: 'bar', height: 250 },
    series: [{ name: 'Tempahan', data: d.trend.map(x => x.n) }],
    xaxis: { categories: d.trend.map(x => x.nama), labels: { rotate: -45, hideOverlappingLabels: true, style: { fontSize: '11px' } }, tickPlacement: 'on' },
    yaxis: { labels: { formatter: v => Math.round(v) } },
    plotOptions: { bar: { columnWidth: d.trendHarian ? '70%' : '55%', borderRadius: 4, borderRadiusApplication: 'end', distributed: true, dataLabels: { position: 'top' } } },
    colors: d.trend.map(x => x.minggu ? '#cbd5e1' : '#1d4ed8'), legend: { show: false },
    dataLabels: { enabled: !d.trendHarian, offsetY: -20, style: { fontSize: '11px', colors: ['#334155'] } },
    tooltip: { y: { formatter: v => `${v} tempahan` } },
  }, 250);
  const panelAset = lpPanel('fa-building', '#0891b2', 'Penggunaan aset & masa', 'Bilik mana paling penuh, dan bila waktu paling sibuk',
    `${lpAiKotak('aset', ai)}${lpSek('Bilik', cBilik, '% waktu bekerja Isnin–Jumaat, 7:30–5:00')}
     ${lain.length ? lpSek('Kenderaan & bot', lpRanking(lain.map(a => ({ nama: a.nama, sub: TP_JENIS[a.jenis].label, n: a.n, u1: ' tempahan', v2: a.jam, u2: ' jam', clr: TP_AN_WARNA[a.jenis] })))) : ''}
     ${lpSek('Peta waktu sibuk', cHeat, 'Bilangan tempahan yang sedang berjalan pada setiap jam (jumlah bagi tempoh ini)')}
     ${lpSek(d.trendHarian ? 'Tempahan mengikut hari' : 'Tempahan mengikut bulan', cTrend, d.trendHarian ? 'mengikut tarikh mula · kelabu = hujung minggu' : 'mengikut tarikh mula')}`);

  // ── Siapa yang menempah ──
  const sekL = d.sektor.map((x, i) => ({ nama: x.nama, n: x.n, jam: x.jam, clr: SEK_WARNA[i % SEK_WARNA.length] }));
  const jenL = d.jenis.map(x => ({ nama: x.nama, n: x.n, jam: x.jam, clr: TP_AN_WARNA[x.jenis] }));
  const panelSiapa = lpPanel('fa-users', '#7c3aed', 'Siapa yang menempah', 'Sektor, pengguna dan tujuan tempahan',
    `${lpAiKotak('siapa', ai)}${lpSek('Mengikut sektor', lpCarta(cta, lpKomposisi(sekL.map(x => Object.assign({ ket: `${x.n} tempahan · ${lpNum(x.jam)} jam` }, x))), donut(sekL, 'tempahan', 'tempahan'), 270), 'bahagian daripada jumlah tempahan')}
     ${lpSek('Mengikut jenis aset', lpCarta(cta, lpKomposisi(jenL.map(x => Object.assign({ ket: `${x.n} tempahan · ${lpNum(x.jam)} jam` }, x))), donut(jenL, 'tempahan', 'tempahan'), 270))}
     ${lpSek('Pengguna paling kerap', lpRanking(d.penggunaTop.map(x => ({ nama: x.nama, sub: x.sub, n: x.n, u1: ' tempahan', v2: x.jam, u2: ' jam' })), '#0ea5e9'), '10 teratas')}
     ${lpSek('Tujuan utama', lpRanking(d.tujuan.map(x => ({ nama: x.nama, n: x.n, u1: ' tempahan' })), '#d97706'), '10 teratas')}`);

  // ── Pasukan Teknikal ──
  let panelTek = '';
  if (t.perlu || t.pegawai.some(p => p.tugasan)) {
    const tiada = t.pegawai.filter(p => !p.tugasan);
    const atas = t.pegawai.filter(p => p.tugasan)[0];
    const agihan = lpBarTindan(t.pegawai.map(p => ({
      nama: p.nama + (p.tugasan ? '' : ' — tiada tugasan'),
      sub: [p.sektor, p.tugasan ? `${p.ketua} ketua · ${p.ahli} ahli · ${lpNum(p.jam)} jam` : '', p.belum ? `${p.belum} belum disahkan` : ''].filter(Boolean).join(' · '),
      seg: [{ n: p.ketua, clr: '#ea580c' }, { n: p.ahli, clr: '#fdba74' }] })), 'Tiada ahli Pasukan Teknikal.');
    const jadualTek = lpJadual([{ t: 'Pegawai', w: 24 }, { t: 'Sektor', w: 8 }, { t: 'Ketua', n: true, w: 8 }, { t: 'Ahli', n: true, w: 8 }, { t: 'Jumlah tugasan', n: true, w: 10 }, { t: 'Jam', n: true, w: 8 }, { t: 'Disahkan', n: true, w: 9 }, { t: 'Belum disahkan', n: true, w: 10 }, { t: 'Purata masa sahkan', w: 15 }],
      t.pegawai.map(p => [p.nama, p.sektor, p.ketua, p.ahli, p.tugasan, p.jam, p.disahkan, p.belum, p.purataSahkan == null ? '-' : tpJamFmt(p.purataSahkan)]), 'Tiada ahli Pasukan Teknikal.');
    const statusL = [
      { nama: 'Dilantik & disahkan', n: t.disahkan, clr: '#16a34a' },
      { nama: 'Dilantik, belum disahkan', n: t.belumDisahkan, clr: '#f59e0b' },
      { nama: 'Belum dilantik', n: t.belumDilantik, clr: '#dc2626' }];
    const statusStatik = lpStatus(statusL.map(x => ({ label: x.nama, n: x.n, clr: x.clr }))) || '<div class="lp-kosong">Tiada permintaan bantuan teknikal.</div>';
    const cStatus = t.perlu ? lpCarta(cta, statusStatik, donut(statusL, 'permintaan', 'permintaan'), 270) : statusStatik;
    const tinggiAg = Math.max(140, t.pegawai.length * 48 + 60);
    const cAgihan = lpCarta(cta, lpLegend([['Sebagai ketua', '#ea580c'], ['Sebagai ahli', '#fdba74']]) + agihan, {
      chart: { type: 'bar', height: tinggiAg, stacked: true },
      series: [{ name: 'Sebagai ketua', data: t.pegawai.map(p => p.ketua) }, { name: 'Sebagai ahli', data: t.pegawai.map(p => p.ahli) }],
      xaxis: { categories: t.pegawai.map(p => p.nama), labels: { formatter: v => Math.round(v) } },
      yaxis: { labels: { maxWidth: 220, style: { fontSize: '12px', fontWeight: 600 } } },
      plotOptions: { bar: { horizontal: true, barHeight: '55%', borderRadius: 4, borderRadiusApplication: 'end', borderRadiusWhenStacked: 'last',
        dataLabels: { total: { enabled: true, offsetX: 6, style: { fontSize: '12px', fontWeight: 800, color: '#0f172a' } } } } },
      colors: ['#ea580c', '#fdba74'], legend: { position: 'top', horizontalAlign: 'left', fontSize: '12px' },
      dataLabels: { enabled: true, formatter: v => v || '', style: { fontSize: '11px', colors: ['#fff', '#7c2d12'] } },
      tooltip: { shared: true, intersect: false, y: { formatter: v => `${v} tugasan` } },
    }, tinggiAg);
    panelTek = lpPanel('fa-screwdriver-wrench', '#ea580c', 'Pasukan Teknikal yang dilantik', 'Status pelantikan dan pengesahan, serta agihan tugasan antara pegawai',
      `${lpAiKotak('teknikal', ai)}${lpSek('Status permintaan bantuan teknikal', cStatus, `${t.perlu} tempahan bilik memerlukan bantuan`)}
       ${lpMini([
          [tpJamFmt(t.purataLantik), 'purata masa untuk melantik pegawai'],
          [tpJamFmt(t.purataSahkan), 'purata masa pegawai mengesahkan'],
          [`${t.memo} / ${t.dilantik}`, 'memo dihantar'],
          [t.persediaanSelesai ? `${t.persediaanLengkap} / ${t.persediaanSelesai}` : '-', 'persediaan lengkap (program selesai)'],
          [t.ahliTambahan, 'ahli tambahan dilantik'],
        ])}
       ${lpSek('Agihan tugasan', cAgihan,
            atas ? `Paling banyak: ${atas.nama} (${atas.tugasan})${tiada.length ? ` · ${tiada.length} pegawai tiada tugasan` : ''}` : '')}
       ${lpSek('Jenis bantuan diminta', lpRanking(t.bantuan.map(x => ({ nama: x.nama, n: x.n, u1: ' kali' })), '#ea580c', 'Tiada butiran bantuan.'))}
       ${lpSek('Butiran setiap pegawai', jadualTek)}`);
  }

  // ── Pembatalan, kenderaan & bilik ──
  const bilikRingkas = d.bilik ? lpMini([...d.mod.map(m => [m.n, `mod ${m.nama.toLowerCase()}`]), [d.teknikal, 'perlu bantuan teknikal']]) +
    (d.peralatan.length ? lpRanking(d.peralatan.slice(0, 8).map(x => ({ nama: x.nama, n: x.n, u1: ' kali' })), '#1d4ed8') : '') : '';
  const panelLain = lpPanel('fa-clipboard-list', '#dc2626', 'Pembatalan, perjalanan & keperluan bilik', '',
    `${lpAiKotak('lain', ai)}${lpSek('Pembatalan', d.batal ? lpRanking(d.sebabBatal.map(x => ({ nama: x.nama, n: x.n, u1: ' kali' })), '#dc2626') : '<div class="lp-kosong">Tiada tempahan dibatalkan.</div>', d.batal ? `${d.batal} daripada ${d.jumlahSemua} tempahan (${d.kadarBatal}%)` : '')}
     ${d.perjalanan ? lpSek('Destinasi kenderaan & bot', lpRanking(d.destinasi.map(x => ({ nama: x.nama, n: x.n, u1: ' perjalanan' })), '#16a34a', 'Tiada destinasi.'), `${d.perjalanan} perjalanan · ${lpNum(d.penumpang)} penumpang`) : ''}
     ${d.bilik ? lpSek('Bilik: mod & peralatan diminta', bilikRingkas, `${d.bilik} tempahan bilik`) : ''}`);

  const asetJadual = lpJadual([{ t: 'Aset', w: 32 }, { t: 'Jenis', w: 16 }, { t: 'Tempahan', n: true, w: 13 }, { t: 'Jam', n: true, w: 12 }, { t: 'Penggunaan bilik %', n: true, w: 14 }, { t: 'Dibatalkan', n: true, w: 13 }],
    d.aset.map(a => [a.nama, TP_JENIS[a.jenis] ? TP_JENIS[a.jenis].label : a.jenis, a.n, a.jam, a.jenis === 'bilik' ? a.pct : 0, a.batal]), 'Tiada aset.');

  return `${lpRumusan('Rumusan', r)}<div class="lp-kpi">${kad}</div>${ai && ai._skrin ? lpAiBar('tp-an-body') : ''}${panelAset}${panelSiapa}${panelTek}${panelLain}
    ${lpPanel('fa-table', '#475569', 'Butiran penggunaan aset', '', asetJadual)}`;
}

// Data analisis bagi julat & penapis aset (satu panggilan API meliputi tempoh semasa + tempoh perbandingan)
async function tpAmbilAnalisis(from, to, pilihAset) {
  if (!tp.admin.aset || !tp.admin.aset.length) {
    const ra = await tpApi('/admin/aset', { admin: true });
    tp.admin.aset = ra.ok ? ra.data : [];
  }
  if (!tp.admin.pt || !tp.admin.pt.length) {
    const rp = await tpApi('/admin/pasukan-teknikal', { admin: true });
    tp.admin.pt = rp.ok ? rp.data : [];
  }
  const lepasJ = tpJulatLepas(from, to);
  const r = await tpApi(`/admin/tempahan?from=${lepasJ.from}&to=${to}`, { admin: true });
  if (!r.ok) throw new Error('Gagal memuatkan tempahan');
  const data = r.data.filter(b => pilihAset(b.aset_id, b.aset_jenis));
  const dibuka = tp.jenisDibuka && tp.jenisDibuka.length ? tp.jenisDibuka : ['bilik'];
  const asetList = tp.admin.aset.filter(a => pilihAset(a.id, a.jenis) && (dibuka.includes(a.jenis) || data.some(b => b.aset_id === a.id)));
  return { kini: tpKiraAnalisis(data, from, to, asetList, tp.admin.pt), lepas: tpKiraAnalisis(data, lepasJ.from, lepasJ.to, asetList, tp.admin.pt), lepasJ };
}
function tpLabelLepas(lepasJ) {
  const { from, to } = lepasJ;
  if (from.slice(0, 7) === to.slice(0, 7) && from.slice(8) === '01') return `${TP_BULAN[+from.slice(5, 7) - 1]} ${from.slice(0, 4)}`;
  if (from.slice(5) === '01-01' && to.slice(5) === '12-31' && from.slice(0, 4) === to.slice(0, 4)) return `tahun ${from.slice(0, 4)}`;
  return from === to ? tpDate(from) : `${tpDate(from)}–${tpDate(to)}`;
}

let tpAnSiri = 0;
async function tpAdminRenderAnalysis() {
  tpAdminAnInit();
  const { from, to } = tpAnRange();
  tpAnRenderBilik();
  const box = document.getElementById('tp-an-body');
  const siri = ++tpAnSiri;
  try {
    const hasil = await tpAmbilAnalisis(from, to, id => !tp.an.bilik || tp.an.bilik.has(id));
    if (siri !== tpAnSiri) return;
    const cta = [], labelLepas = tpLabelLepas(hasil.lepasJ);
    // AI tidak dijana automatik: admin klik butang Jana dalam setiap bahagian (atau Jana semua)
    const ai = hasil.kini.jumlahSemua
      ? lpAiDaftar('tp-an-body', 'tempahan', `Tempoh: ${tpAnLabel(tpAnRange())}; bilik dipilih: ${tp.an.bilik ? tp.an.bilik.size + ' bilik' : 'semua'}`, tpAiBahagian(hasil.kini, hasil.lepas, labelLepas))
      : null;
    box.innerHTML = tpAnalisisHtml(hasil.kini, hasil.lepas, labelLepas, cta, ai);
    lpApexPasang(cta, 'tp-an');
    if (ai) _lpAiKemasBar('tp-an-body');
  } catch (e) {
    if (siri === tpAnSiri) box.innerHTML = '<div class="tp-empty">Gagal memuatkan analisis.</div>';
  }
  const tiadaBilik = tp.an.bilik && !tp.an.bilik.size;
  document.getElementById('tp-an-hint-bilik').style.display = tiadaBilik ? '' : 'none';
}

// Excel analisis e-Tempahan
function tpBinaWorkbook(d, lepas, labelTempoh, labelLepas) {
  const wb = XLSX.utils.book_new();
  const s = (nama, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), nama);
  const r1 = v => v == null ? '' : Math.round(v * 10) / 10;
  s('Ringkasan', [
    ['Analisis e-Tempahan PPD Dalat'], [`Tempoh: ${labelTempoh}`], [],
    ['Perkara', labelTempoh, labelLepas],
    ['Jumlah tempahan', d.jumlah, lepas.jumlah],
    ['Jam digunakan', d.jam, lepas.jam],
    ['Kadar penggunaan bilik (%)', d.kadarBilik ?? '', lepas.kadarBilik ?? ''],
    ['Dibatalkan', d.batal, lepas.batal],
    ['Kadar pembatalan (%)', d.kadarBatal, lepas.kadarBatal],
    ['Purata tempoh tempahan (jam)', r1(d.purataTempoh), r1(lepas.purataTempoh)],
    ['Purata ditempah awal (hari)', r1(d.purataAwal), r1(lepas.purataAwal)],
    ['Bilangan pengguna', d.pengguna, lepas.pengguna],
    ['Permintaan bantuan Pasukan Teknikal', d.tek.perlu, lepas.tek.perlu],
    ['Pegawai teknikal dilantik', d.tek.dilantik, lepas.tek.dilantik],
    ['Dilantik & disahkan', d.tek.disahkan, lepas.tek.disahkan],
    ['Perjalanan kenderaan & bot', d.perjalanan, lepas.perjalanan],
    ['Jumlah penumpang', d.penumpang, lepas.penumpang],
    [], ['Nota: kadar penggunaan bilik dikira daripada waktu bekerja Isnin–Jumaat, 7:30 pagi–5:00 petang. Tempahan yang dibatalkan tidak dikira dalam penggunaan.'],
  ]);
  s('Penggunaan Aset', [['Aset', 'Jenis', 'Tempahan', 'Jam', 'Kadar penggunaan (%)', 'Dibatalkan'],
    ...d.aset.map(a => [a.nama, TP_JENIS[a.jenis] ? TP_JENIS[a.jenis].label : a.jenis, a.n, a.jam, a.jenis === 'bilik' ? a.pct : '', a.batal])]);
  s('Waktu Sibuk', [['Hari', ...TP_AN_JAM.map(h => h === 7 ? '7:30' : `${h}:00`)], ...d.heat.map((r, i) => [TP_HARI[i + 1], ...r])]);
  s('Trend', [[d.trendHarian ? 'Tarikh' : 'Bulan', 'Tempahan'], ...d.trend.map(x => [x.nama, x.n])]);
  s('Sektor & Jenis', [['Sektor', 'Tempahan', 'Jam'], ...d.sektor.map(x => [x.nama, x.n, x.jam]), [], ['Jenis aset', 'Tempahan', 'Jam'], ...d.jenis.map(x => [x.nama, x.n, x.jam])]);
  const t = d.tek;
  s('Pasukan Teknikal', [
    ['Perkara', 'Nilai'],
    ['Tempahan bilik memerlukan bantuan teknikal', t.perlu], ['Pegawai dilantik', t.dilantik], ['Belum dilantik', t.belumDilantik],
    ['Dilantik & disahkan', t.disahkan], ['Dilantik, belum disahkan', t.belumDisahkan], ['Memo dihantar', t.memo], ['Ahli tambahan dilantik', t.ahliTambahan],
    ['Purata masa melantik (jam)', r1(t.purataLantik)], ['Purata masa pengesahan (jam)', r1(t.purataSahkan)],
    ['Persediaan lengkap (program selesai)', t.persediaanSelesai ? `${t.persediaanLengkap} / ${t.persediaanSelesai}` : ''],
    [], ['Pegawai', 'Sektor', 'Sebagai ketua', 'Sebagai ahli', 'Jumlah tugasan', 'Jam', 'Disahkan', 'Belum disahkan', 'Purata masa sahkan (jam)'],
    ...t.pegawai.map(p => [p.nama, p.sektor, p.ketua, p.ahli, p.tugasan, p.jam, p.disahkan, p.belum, r1(p.purataSahkan)]),
    ...(t.bantuan.length ? [[], ['Jenis bantuan diminta', 'Bilangan'], ...t.bantuan.map(x => [x.nama, x.n])] : []),
  ]);
  s('Pengguna', [['Nama', 'Sektor', 'Tempahan', 'Jam'], ...d.penggunaTop.map(x => [x.nama, x.sub, x.n, x.jam])]);
  s('Tujuan & Destinasi', [['Tujuan', 'Bilangan'], ...d.tujuan.map(x => [x.nama, x.n]), [], ['Destinasi (kenderaan & bot)', 'Bilangan'], ...d.destinasi.map(x => [x.nama, x.n])]);
  s('Bilik & Pembatalan', [['Mod program', 'Bilangan'], ...d.mod.map(x => [x.nama, x.n]), ['Perlu bantuan Pasukan Teknikal', d.teknikal], [],
    ['Peralatan diminta', 'Bilangan'], ...d.peralatan.map(x => [x.nama, x.n]), [], ['Sebab pembatalan', 'Bilangan'], ...d.sebabBatal.map(x => [x.nama, x.n])]);
  s('Senarai Tempahan', [['Aset', 'Jenis', 'Tarikh mula', 'Masa mula', 'Tarikh tamat', 'Masa tamat', 'Nama', 'Sektor', 'Tujuan', 'Destinasi', 'Penumpang/Peserta', 'Pegawai teknikal', 'Status', 'Sebab batal', 'Ditempah pada'],
    ...d.senarai.slice().sort((a, b) => a.mula.localeCompare(b.mula)).map(b => [b.aset_nama, TP_JENIS[b.aset_jenis] ? TP_JENIS[b.aset_jenis].label : b.aset_jenis,
      tpDate(b.mula.slice(0, 10)), b.mula.slice(11), tpDate(b.tamat.slice(0, 10)), b.tamat.slice(11), b.nama, b.sektor || '', b.tujuan, b.destinasi || '', b.penumpang ?? '',
      [b.pegawai_teknikal_nama || b.pegawai_teknikal || '', ...(b.ahli || []).map(m => m.nama)].filter(Boolean).join(', '),
      b.status === 'dibatalkan' ? 'Dibatalkan' : (b.tamat <= tpNowDt() ? 'Selesai' : 'Aktif'),
      b.status === 'dibatalkan' ? `${b.sebab_batal || ''}${b.dibatalkan_oleh ? ` (${b.dibatalkan_oleh})` : ''}` : '',
      b.created_at ? new Date(Date.parse(b.created_at) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : ''])]);
  return wb;
}
function tpSenaraiHtml(d) {
  return lpJadual([{ t: 'Tarikh', w: 10 }, { t: 'Masa', w: 10 }, { t: 'Aset', w: 15 }, { t: 'Nama', w: 20 }, { t: 'Sektor', w: 7 }, { t: 'Tujuan', w: 29 }, { t: 'Status', w: 9 }],
    d.senarai.slice().sort((a, b) => a.mula.localeCompare(b.mula)).map(b => [tpDate(b.mula.slice(0, 10)), `${b.mula.slice(11)}–${b.tamat.slice(11)}`, b.aset_nama, b.nama, b.sektor || '-',
      b.tujuan + (b.aset_jenis !== 'bilik' && b.destinasi ? ` (${b.destinasi})` : ''), b.status === 'dibatalkan' ? 'Dibatalkan' : (b.tamat <= tpNowDt() ? 'Selesai' : 'Aktif')]), 'Tiada tempahan.');
}


// ── Bilik: status semasa, senarai, jadual Pasukan Teknikal ─────────────────
function tpFillRoomFilter(id, aset) {
  const sel = document.getElementById(id);
  if (!sel) return;
  const keep = sel.value;
  const rooms = aset.filter(a => a.jenis === 'bilik' && a.status !== 'tidak_aktif');
  sel.innerHTML = '<option value="">Semua bilik</option>' + rooms.map(a => `<option value="${a.id}">${tpEsc(a.nama)}</option>`).join('');
  if (rooms.some(a => a.id === keep)) sel.value = keep;
}

async function tpRenderRoomStatus() {
  const box = document.getElementById('tp-bilik-status');
  const rooms = tp.aset.filter(a => a.jenis === 'bilik' && a.status !== 'tidak_aktif');
  if (!rooms.length) { box.innerHTML = ''; return; }
  const today = mytTodayStr();
  const r = await tpApi(`/tempahan?from=${today}&to=${tpAddDays(today, 10)}`);
  const all = r.ok ? r.data : [];
  const now = tpNowDt();
  const kerja = d => { const w = tpDow(d); return w !== 0 && w !== 6; };
  const slotHari = (a, d) => tpDitutup(a.id, d) ? [] : tpSlotKosong(all.filter(b => b.aset_id === a.id && b.mula < tpAddDays(d, 1) + 'T00:00' && b.tamat > d + 'T00:00'), d);
  const hariLabel = d => d === tpAddDays(today, 1) ? 'Esok' : `${TP_HARI[tpDow(d)]} ${tpDate(d)}`;
  box.innerHTML = rooms.map(a => {
    const mine = all.filter(b => b.aset_id === a.id).sort((x, y) => x.mula.localeCompare(y.mula));
    const cur = mine.find(b => b.mula <= now && b.tamat > now);
    const maint = a.status === 'penyelenggaraan';
    const slots = kerja(today) ? slotHari(a, today) : [];
    // Slot kosong seterusnya pada hari bekerja berikutnya jika hari ini sudah tiada slot
    let nextTxt = '';
    let nextPre = null;
    if (!slots.length && !maint) {
      for (let i = 1; i <= 10; i++) {
        const d = tpAddDays(today, i);
        if (!kerja(d)) continue;
        const sl = slotHari(a, d);
        if (sl.length) { nextTxt = `${hariLabel(d)}, ${sl[0][0]}–${sl[0][1]}`; nextPre = { tarikh: d, masa_mula: sl[0][0], masa_tamat: sl[0][1] }; break; }
      }
    }
    const tutup = !maint && !cur && !slots.length;
    const badge = maint ? '<span class="tp-badge tp-badge-warn">Penyelenggaraan</span>'
      : cur ? '<span class="tp-badge tp-badge-busy">Sedang digunakan</span>'
      : tutup ? '<span class="tp-badge tp-badge-off">Tutup hari ini</span>'
      : '<span class="tp-badge tp-badge-ok">Tersedia</span>';
    const nowTxt = cur
      ? `<div class="tp-room-now"><i class="fa-solid fa-circle-play" style="color:#dc2626;"></i> ${tpEsc(cur.tujuan)} · hingga ${cur.tamat.slice(11)}</div>`
      : tutup
        ? tpDitutup(a.id, today) ? `<div class="tp-room-now"><i class="fa-solid fa-lock" style="color:#b91c1c;"></i> Ditutup hari ini: ${tpEsc(tpDitutup(a.id, today).sebab)}</div>`
        : `<div class="tp-room-now"><i class="fa-regular fa-clock"></i> ${kerja(today) && now.slice(11) >= (tp.waktuBilik || {}).tamat ? 'Waktu tempahan hari ini telah tamat.' : kerja(today) ? 'Penuh hari ini.' : 'Tiada tempahan pada hujung minggu.'}</div>`
        : '';
    const slotHtml = slots.length && !maint
      ? `<div class="tp-room-slots">${slots.slice(0, 3).map(([s1, e1]) => `<button type="button" class="tp-free" onclick="tpOpenForm({ aset_id: '${a.id}', jenis: 'bilik', tarikh: '${today}', masa_mula: '${s1}', masa_tamat: '${e1}' })">Kosong ${s1}–${e1}</button>`).join('')}</div>`
      : nextTxt ? `<div class="tp-room-next"><i class="fa-solid fa-forward"></i> Slot seterusnya: <strong>${tpEsc(nextTxt)}</strong></div>` : '';
    const pre = slots.length ? { tarikh: today, masa_mula: slots[0][0], masa_tamat: slots[0][1] } : nextPre || { tarikh: today };
    return `<div class="tp-room ${maint || cur ? 'busy' : tutup ? 'closed' : 'free'}">
      <div class="tp-room-name">${tpEsc(a.nama)} ${badge}</div>
      <div class="tp-room-sub">${[a.butiran, a.kapasiti ? `${a.kapasiti} orang` : ''].filter(Boolean).map(tpEsc).join(' · ')}</div>
      ${nowTxt}${slotHtml}
      ${!maint && currentUserSession ? `<button type="button" class="tp-btn tp-btn-outline tp-room-book" onclick='tpOpenForm(${JSON.stringify({ aset_id: a.id, jenis: 'bilik', ...pre })})'><i class="fa-solid fa-plus"></i> Tempah</button>` : ''}
    </div>`;
  }).join('');
}

// Julat senarai: tarikh dipilih (sehari) atau 30 hari akan datang
function tpListRange(dateId) {
  const d = document.getElementById(dateId).value;
  return d ? { from: d, to: d, label: `Tempahan pada ${TP_HARI[tpDow(d)]}, ${tpDate(d)}` }
    : { from: mytTodayStr(), to: tpAddDays(mytTodayStr(), TP_LIST_DAYS), label: `Tempahan aktif ${TP_LIST_DAYS} hari akan datang (${tpDate(mytTodayStr())} – ${tpDate(tpAddDays(mytTodayStr(), TP_LIST_DAYS))})` };
}

function tpRoomRows(rows, aset, bilikId) {
  const roomIds = new Set(aset.filter(a => a.jenis === 'bilik').map(a => a.id));
  return rows.filter(b => roomIds.has(b.aset_id) && (!bilikId || b.aset_id === bilikId) && b.status !== 'dibatalkan')
    .sort((x, y) => x.mula.localeCompare(y.mula));
}

async function tpLoadList() {
  const { from, to, label } = tpListRange('tp-l-tarikh');
  const r = await tpApi(`/tempahan?from=${from}&to=${to}`);
  tp.list = tpRoomRows(r.ok ? r.data : [], tp.aset, document.getElementById('tp-l-bilik').value);
  document.getElementById('tp-list-range').textContent = `${label} · ${tp.list.length} tempahan`;
  tpRenderBookings('tp-list', tp.list, tp.aset, { admin: false });
  tpRenderTech('tp-tech', tp.list, tp.aset);
}

const tpAsetName = (aset, id) => (aset.find(a => a.id === id) || {}).nama || '-';
const tpAlat = b => [...(b.peralatan || []), b.peralatan_lain].filter(Boolean);
// Senarai semak persediaan: item = peralatan dipilih + "Lain-lain: ..."; persediaan = { item: { at, oleh } }
const tpItemSedia = b => [...(b.peralatan || []), ...(String(b.peralatan_lain || '').trim() ? [`Lain-lain: ${String(b.peralatan_lain).trim()}`] : [])];
function tpSedia(b) {
  if (b.persediaan && typeof b.persediaan === 'object') return b.persediaan;
  try { return JSON.parse(b.persediaan || '{}') || {}; } catch (e) { return {}; }
}
function tpSediaKira(b) {
  const item = tpItemSedia(b), s = tpSedia(b);
  return { item, siap: item.filter(x => s[x]).length, jumlah: item.length };
}
// Paparan baca sahaja (pemohon & admin): tag dengan ✓ bagi item yang sudah disediakan + kemajuan
function tpSediaHtml(b) {
  const { item, siap, jumlah } = tpSediaKira(b);
  if (!jumlah) return '';
  const s = tpSedia(b);
  const tags = item.map(x => s[x]
    ? `<span class="tp-tag tp-tag-siap" title="Disediakan oleh ${tpEsc(s[x].oleh || '')}"><i class="fa-solid fa-check"></i> ${tpEsc(x)}</span>`
    : `<span class="tp-tag">${tpEsc(x)}</span>`).join('');
  const kemajuan = b.perlu_teknikal
    ? `<div class="tp-sedia-kemajuan ${siap === jumlah ? 'lengkap' : ''}"><i class="fa-solid ${siap === jumlah ? 'fa-circle-check' : 'fa-clipboard-list'}"></i> ${siap === jumlah ? 'Persediaan lengkap' : `${siap}/${jumlah} disediakan`}</div>` : '';
  return tags + kemajuan;
}

function tpRenderBookings(containerId, rows, aset, { admin, kosong }) {
  const box = document.getElementById(containerId);
  if (!rows.length) { box.innerHTML = kosong || tpEmptyState('fa-calendar-xmark', 'Tiada tempahan bilik bagi penapis ini.', admin ? '' : TP_CTA_TEMPAH); return; }
  const now = tpNowDt();
  box.innerHTML = rows.map(b => {
    const row = (k, v) => v ? `<div class="tp-book-row"><span>${k}</span><span>${v}</span></div>` : '';
    const alat = tpAlat(b);
    const started = b.mula <= now;
    const batal = b.status === 'dibatalkan';
    const selesai = !batal && b.tamat <= now;
    const tek = b.perlu_teknikal
      ? `${(b.ahli || []).length ? tpPasukanHtml(b, admin) : tpEsc(b.pegawai_teknikal_nama || 'Belum ditetapkan')}${b.bantuan_teknikal ? `<br><span style="color:var(--text-muted);">${tpEsc(b.bantuan_teknikal)}</span>` : ''}`
      : 'Tidak diperlukan';
    const badge = batal ? '<span class="tp-badge tp-badge-cancel">Dibatalkan</span>'
      : selesai ? '<span class="tp-badge tp-badge-done">Selesai</span>'
      : started ? '<span class="tp-badge tp-badge-ok">Berlangsung</span>' : '<span class="tp-badge tp-badge-done">Akan datang</span>';
    let adminHtml = '';
    if (admin) {
      const flags = tpPerluTindakan(b);
      const memoBadge = b.memo_dihantar_at
        ? `<span class="tp-sah tp-sah-ok" title="${tpEsc(tpDate(tpUtcToMyt(b.memo_dihantar_at).slice(0, 10)))} ${tpEsc(tpUtcToMyt(b.memo_dihantar_at).slice(11, 16))}"><i class="fa-solid fa-envelope-circle-check"></i> Memo dihantar</span>`
        : '<span class="tp-sah tp-sah-belum"><i class="fa-solid fa-envelope"></i> Memo belum dihantar</span>';
      const ubahPegawai = !batal && b.tamat > now && b.perlu_teknikal;
      const menu = [
        b.pegawai_teknikal && !batal && b.tamat > now ? `<button type="button" onclick="tpAdminResendMemo('${b.id}', this)"><i class="fa-solid fa-paper-plane"></i> Hantar semula memo</button>` : '',
        b.pegawai_teknikal ? `<button type="button" onclick="tpAdminMemoPdf('${b.id}', this)"><i class="fa-solid fa-file-pdf"></i> Muat turun memo PDF</button>` : '',
        `<button type="button" onclick="tpAdminSejarah('${b.id}')"><i class="fa-solid fa-clock-rotate-left"></i> Sejarah tempahan</button>`,
        !batal && !started ? `<button type="button" class="danger" onclick="tpAdminCancel('${b.id}')"><i class="fa-solid fa-xmark"></i> Batalkan tempahan</button>` : '',
      ].filter(Boolean).join('');
      adminHtml = `
      ${flags.length ? `<div class="tpa-flags">${flags.map(f => `<span class="tpa-flag"><i class="fa-solid ${TPA_FLAG[f][0]}"></i> ${TPA_FLAG[f][1]}</span>`).join('')}</div>` : ''}
      ${b.pegawai_teknikal && !batal && (b.teknikal_disahkan_at || b.memo_dihantar_at)
        ? row('Status', `<div class="tpa-status-row">${b.teknikal_disahkan_at ? tpSahBadge(b) : ''}${b.memo_dihantar_at ? memoBadge : ''}</div>`) : ''}
      ${b.konflik_pegawai && !batal ? `<div class="tp-konflik"><i class="fa-solid fa-triangle-exclamation"></i> <strong>Menunggu pengganti:</strong> pegawai teknikal ada pergerakan (${tpEsc(b.konflik_teks)}). Tukar pegawai di bawah jika perlu.</div>` : ''}
      ${b.pegawai_teknikal ? row('Ruj. memo', b.ruj_memo ? tpEsc(b.ruj_memo) : '<em>Rujukan sistem</em>') : ''}
      ${b.pegawai_teknikal ? row('Tandatangan', tpEsc(b.penandatangan_nama || '') || '<em>Pemohon</em>') : ''}
      ${batal && b.sebab_batal ? `<div class="tp-sebab"><i class="fa-solid fa-ban"></i> ${tpEsc(b.sebab_batal)}${b.dibatalkan_oleh === 'penyelaras' ? ' (oleh penyelaras)' : ' (oleh pemohon)'}</div>` : ''}
      <div class="tp-book-actions">
        ${ubahPegawai ? `<label class="tp-sr" for="tp-tk-${containerId}-${b.id}">Pegawai teknikal</label>
        <select id="tp-tk-${containerId}-${b.id}" class="form-select" onfocus="tpAdminFillPegawai(this, '${b.id}')" onchange="tpAdminSetPegawai('${b.id}', this)" title="Tukar pegawai teknikal">
          <option value="${tpEsc(b.pegawai_teknikal || '')}">${b.pegawai_teknikal ? tpEsc(b.pegawai_teknikal_nama || b.pegawai_teknikal) : '— Pilih pegawai teknikal —'}</option>
        </select>` : '<span style="flex:1;"></span>'}
        ${ubahPegawai && b.pegawai_teknikal && (b.ahli || []).length < TP_MAX_AHLI ? `<label class="tp-sr" for="tp-ah-${containerId}-${b.id}">Tambah ahli</label>
        <select id="tp-ah-${containerId}-${b.id}" class="form-select" style="max-width:150px;" onfocus="tpAdminFillAhli(this, '${b.id}')" onchange="tpAdminTambahAhli('${b.id}', this)" title="Tambah ahli pasukan">
          <option value="">+ Tambah ahli</option>
        </select>` : ''}
        <details class="tpa-menu"><summary aria-label="Tindakan lain"><i class="fa-solid fa-ellipsis"></i> Tindakan</summary><div class="tpa-menu-list">${menu}</div></details>
      </div>`;
    }
    const ownActions = !admin && b.milik_saya && !started ? `<div class="tp-book-actions">
        <button type="button" class="tp-btn tp-btn-outline" onclick="tpEditBooking('${b.id}')"><i class="fa-solid fa-pen"></i> Ubah</button>
        <button type="button" class="tp-btn tp-btn-outline" onclick="tpCancelBooking('${b.id}')"><i class="fa-solid fa-xmark"></i> Batal</button></div>` : '';
    return `<div class="tp-book ${b.milik_saya ? 'mine' : ''}" ${batal ? 'style="opacity:0.75;"' : ''}>
      <div class="tp-book-head">
        <div><div class="tp-book-title">${tpEsc(b.tujuan)}</div><div class="tp-book-when">${tpEsc(tpRange(b.mula, b.tamat))}</div></div>
        ${badge}
      </div>
      ${row('Bilik', `<strong>${tpEsc(b.aset_nama || tpAsetName(aset, b.aset_id))}</strong>`)}
      ${row('Pemohon', `${tpEsc(b.nama)}${b.sektor ? ` (${tpEsc(b.sektor)})` : ''}${admin && b.dibuat_oleh === 'admin' ? ' <span class="tp-badge tp-badge-info">Ditempah oleh admin</span>' : ''}`)}
      ${row('Mod / peserta', [b.mod_program ? TP_MOD[b.mod_program] : '', b.penumpang != null ? `${b.penumpang} orang` : ''].filter(Boolean).join(' · '))}
      ${row('Peralatan', tpSediaHtml(b))}
      ${row('Teknikal', tek)}
      ${!admin && b.perlu_teknikal && b.pegawai_teknikal && b.tamat > now ? row('Pengesahan', tpSahBadge(b)) : ''}
      ${adminHtml}${ownActions}
    </div>`;
  }).join('');
}

// ── Admin: perkara yang perlu tindakan ──
const TPA_FLAG = {
  tiada_pegawai: ['fa-user-xmark', 'Belum ada pegawai teknikal'],
  konflik: ['fa-triangle-exclamation', 'Pegawai ada pergerakan'],
  belum_sah: ['fa-hourglass-half', 'Belum disahkan pegawai'],
  memo: ['fa-envelope', 'Memo belum dihantar'],
  persediaan: ['fa-clipboard-list', 'Persediaan belum lengkap'],
};
function tpPerluTindakan(b) {
  if (b.status !== 'aktif' || b.tamat <= tpNowDt()) return [];
  const f = [];
  if (b.perlu_teknikal && !b.pegawai_teknikal) f.push('tiada_pegawai');
  if (b.konflik_pegawai) f.push('konflik');
  const ahli = b.ahli || [];
  if (ahli.some(m => m.konflik_teks) && !f.includes('konflik')) f.push('konflik');
  if ((b.pegawai_teknikal && !b.teknikal_disahkan_at) || ahli.some(m => !m.disahkan_at)) f.push('belum_sah');
  if ((b.pegawai_teknikal && !b.memo_dihantar_at) || ahli.some(m => m.email && !m.memo_dihantar_at)) f.push('memo');
  // Program hari ini / esok yang ada Pasukan Teknikal tetapi peralatan belum semuanya disediakan
  const k = tpSediaKira(b);
  if (b.pegawai_teknikal && k.jumlah && k.siap < k.jumlah && b.mula.slice(0, 10) <= tpAddDays(mytTodayStr(), 1)) f.push('persediaan');
  return f;
}
const tpAdminFind = id => [...(tp.admin.list || []), ...(tp.admin.tindakan || []), ...(tp.admin.raw || [])].find(x => x.id === id);
const tpRoomIds = () => new Set(tp.admin.aset.filter(a => a.jenis === 'bilik').map(a => a.id));

async function tpAdminLoadTindakan() {
  const today = mytTodayStr();
  const r = await tpApi(`/admin/tempahan?from=${today}&to=${tpAddDays(today, TP_LIST_DAYS)}`, { admin: true });
  const ids = tpRoomIds();
  const rows = (r.ok ? r.data : []).filter(b => ids.has(b.aset_id) && b.status === 'aktif').sort((x, y) => x.mula.localeCompare(y.mula));
  const perlu = rows.filter(b => tpPerluTindakan(b).length);
  tp.admin.tindakan = perlu;
  const kira = k => perlu.filter(b => tpPerluTindakan(b).includes(k)).length;
  const kad = [
    ['tiada_pegawai', 'tpa-ic-red', 'Tiada pegawai teknikal', 'tindakan'],
    ['konflik', 'tpa-ic-amber', 'Pegawai ada pergerakan', 'konflik'],
    ['belum_sah', 'tpa-ic-violet', 'Belum disahkan pegawai', 'belum_sah'],
    ['memo', 'tpa-ic-blue', 'Memo belum dihantar', 'tindakan'],
    ['persediaan', 'tpa-ic-green', 'Persediaan belum lengkap (hari ini / esok)', 'tindakan'],
  ];
  document.getElementById('tpa-tindakan-cards').innerHTML = kad.map(([k, ic, lbl, chip]) => {
    const n = kira(k);
    return `<button type="button" class="tpa-action ${n ? '' : 'zero'}" onclick="tpAdminGoChip('${chip}')">
      <span class="tpa-action-ic ${ic}"><i class="fa-solid ${TPA_FLAG[k][0]}"></i></span>
      <span><b>${n}</b>${lbl}</span></button>`;
  }).join('');
  const hariIni = rows.filter(b => b.mula.slice(0, 10) === today);
  document.getElementById('tpa-hari-ini').innerHTML = `<i class="fa-regular fa-calendar"></i> Hari ini: <strong>${hariIni.length}</strong> program di bilik PPD`
    + (hariIni.length ? ` · ${hariIni.filter(b => b.perlu_teknikal).length} dengan bantuan teknikal` : '')
    + ` · <strong>${rows.length}</strong> tempahan dalam ${TP_LIST_DAYS} hari akan datang.`;
  const cnt = document.getElementById('tpa-count-tindakan');
  if (cnt) cnt.textContent = perlu.length ? String(perlu.length) : '';
  tpRenderBookings('tpa-tindakan-list', perlu, tp.admin.aset, { admin: true,
    kosong: tpEmptyState('fa-circle-check', 'Tiada tindakan diperlukan. Semua tempahan teratur.') });
}
function tpAdminGoChip(chip) {
  tpAdminSetPane('tempahan');
  document.getElementById('tp-al-tempoh').value = 'akan';
  document.getElementById('tp-al-tarikh').value = '';
  tp.admin.chip = chip;
  tpAdminLoadList();
  document.getElementById('tp-al-chips').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Jadual bertugas setiap pegawai teknikal + peralatan yang perlu disediakan
function tpRenderTech(containerId, rows, aset) {
  const box = document.getElementById(containerId);
  const withNeeds = rows.filter(b => b.pegawai_teknikal_nama || b.perlu_teknikal || tpAlat(b).length);
  if (!withNeeds.length) { box.innerHTML = tpEmptyState('fa-screwdriver-wrench', 'Tiada tugasan teknikal atau peralatan bagi penapis ini.'); return; }
  const groups = new Map();
  const add = (key, b) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(b); };
  for (const b of withNeeds) {
    add(b.pegawai_teknikal_nama || (b.perlu_teknikal ? 'Pegawai belum ditetapkan' : 'Persediaan peralatan sahaja (tiada pegawai bertugas)'), b);
    for (const m of b.ahli || []) add(m.nama, b);
  }
  box.innerHTML = [...groups.entries()].map(([nama, list]) => `<div class="tp-tech">
      <div class="tp-tech-head"><span><i class="fa-solid fa-user-gear"></i> ${tpEsc(nama)}</span><span>${list.length} program</span></div>
      ${list.map(b => `<div class="tp-tech-item">
        <div><strong>${tpEsc(tpRange(b.mula, b.tamat))}</strong> · ${tpEsc(b.aset_nama || tpAsetName(aset, b.aset_id))}</div>
        <div>${tpEsc(b.tujuan)} <span style="color:var(--text-muted);">(${tpEsc(b.nama)}${b.mod_program ? ', ' + TP_MOD[b.mod_program] : ''}${b.penumpang != null ? ', ' + b.penumpang + ' orang' : ''})</span></div>
        ${b.bantuan_teknikal ? `<div><i class="fa-solid fa-headset"></i> ${tpEsc(b.bantuan_teknikal)}</div>` : ''}
        ${tpAlat(b).length ? `<div>${tpAlat(b).map(x => `<span class="tp-tag">${tpEsc(x)}</span>`).join('')}</div>` : ''}
      </div>`).join('')}
    </div>`).join('');
}

// ── Eksport CSV / Cetak ────────────────────────────────────────────────────
function tpExportRows(scope) {
  const rows = scope === 'admin' ? tp.admin.list : tp.list;
  const aset = scope === 'admin' ? tp.admin.aset : tp.aset;
  return rows.map(b => ({
    'Tarikh': tpDate(b.mula.slice(0, 10)), 'Masa mula': b.mula.slice(11),
    'Tarikh tamat': tpDate(b.tamat.slice(0, 10)), 'Masa tamat': b.tamat.slice(11),
    'Bilik': b.aset_nama || tpAsetName(aset, b.aset_id), 'Nama program / mesyuarat': b.tujuan,
    'Pemohon': b.nama, 'Unit / Sektor': b.sektor || '', 'Mod': b.mod_program ? TP_MOD[b.mod_program] : '',
    'Peserta': b.penumpang ?? '', 'Peralatan': tpAlat(b).join('; '),
    'Bantuan teknikal': b.perlu_teknikal ? 'Ya' : 'Tidak', 'Bentuk bantuan': b.bantuan_teknikal || '',
    'Pegawai teknikal': [b.pegawai_teknikal_nama ? `${b.pegawai_teknikal_nama}${(b.ahli || []).length ? ' (Ketua)' : ''}` : '', ...(b.ahli || []).map(m => m.nama)].filter(Boolean).join('; '),
    'Ruj. memo': b.ruj_memo || '',
  }));
}

function tpExportCsv(scope) {
  const rows = tpExportRows(scope);
  if (!rows.length) { showToast('Tiada tempahan untuk dieksport.', 'error'); return; }
  const cols = Object.keys(rows[0]);
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [cols.map(cell).join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `Tempahan_Bilik_PPD_Dalat_${mytTodayStr()}.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function tpPrint(scope) {
  const rows = tpExportRows(scope);
  if (!rows.length) { showToast('Tiada tempahan untuk dicetak.', 'error'); return; }
  const range = tpListRange(scope === 'admin' ? 'tp-al-tarikh' : 'tp-l-tarikh').label;
  const cols = ['Tarikh', 'Masa mula', 'Masa tamat', 'Bilik', 'Nama program / mesyuarat', 'Pemohon', 'Unit / Sektor', 'Mod', 'Peserta', 'Peralatan', 'Bentuk bantuan', 'Pegawai teknikal'];
  const w = window.open('', '_blank');
  if (!w) { showToast('Benarkan tetingkap timbul (pop-up) untuk mencetak.', 'error'); return; }
  w.document.write(`<!doctype html><html lang="ms"><head><meta charset="utf-8"><title>Jadual Tempahan Bilik PPD Dalat</title>
    <style>body{font-family:Arial,sans-serif;font-size:10pt;margin:16px}h1{font-size:14pt;margin:0 0 4px}p{margin:0 0 10px;color:#444}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}
    th{background:#003580;color:#fff}@media print{@page{size:A4 landscape;margin:10mm}}</style></head><body>
    <h1>Jadual Tempahan Bilik &amp; Pasukan Teknikal — PPD Dalat</h1><p>${tpEsc(range)} · Dicetak ${tpEsc(tpDate(mytTodayStr()))}</p>
    <table><thead><tr>${cols.map(c => `<th>${tpEsc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${tpEsc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
}

// ── Admin: senarai tempahan bilik, tukar pegawai, batal, Pasukan Teknikal ──
const TPA_CHIPS = [['aktif', 'Aktif'], ['tindakan', 'Perlu tindakan'], ['belum_sah', 'Belum disahkan'], ['konflik', 'Konflik'],
  ['selesai', 'Selesai'], ['batal', 'Dibatalkan'], ['semua', 'Semua']];
function tpAdminRange() {
  const d = document.getElementById('tp-al-tarikh').value;
  const today = mytTodayStr();
  if (d) return { from: d, to: d, label: `Tempahan pada ${TP_HARI[tpDow(d)]}, ${tpDate(d)}` };
  const t = document.getElementById('tp-al-tempoh').value;
  if (t === 'lepas30') return { from: tpAddDays(today, -30), to: today, label: `30 hari lepas (${tpDate(tpAddDays(today, -30))} – ${tpDate(today)})` };
  if (t === 'lepas90') return { from: tpAddDays(today, -90), to: today, label: `90 hari lepas (${tpDate(tpAddDays(today, -90))} – ${tpDate(today)})` };
  return { from: today, to: tpAddDays(today, TP_LIST_DAYS), label: `${TP_LIST_DAYS} hari akan datang (${tpDate(today)} – ${tpDate(tpAddDays(today, TP_LIST_DAYS))})` };
}
function tpAdminChipMatch(b, chip) {
  const now = tpNowDt(), f = tpPerluTindakan(b);
  switch (chip) {
    case 'aktif': return b.status === 'aktif' && b.tamat > now;
    case 'tindakan': return f.length > 0;
    case 'belum_sah': return f.includes('belum_sah');
    case 'konflik': return f.includes('konflik');
    case 'selesai': return b.status === 'aktif' && b.tamat <= now;
    case 'batal': return b.status === 'dibatalkan';
    default: return true;
  }
}
async function tpAdminLoadList() {
  const { from, to, label } = tpAdminRange();
  const r = await tpApi(`/admin/tempahan?from=${from}&to=${to}`, { admin: true });
  const ids = tpRoomIds();
  const bilikId = document.getElementById('tp-al-bilik').value;
  tp.admin.raw = (r.ok ? r.data : []).filter(b => ids.has(b.aset_id) && (!bilikId || b.aset_id === bilikId)).sort((x, y) => x.mula.localeCompare(y.mula));
  tp.admin.rangeLabel = label;
  // Tempoh lepas: lalai kepada Selesai
  if (!tp.admin.chip || (document.getElementById('tp-al-tempoh').value !== 'akan' && tp.admin.chip === 'aktif')) {
    tp.admin.chip = document.getElementById('tp-al-tempoh').value === 'akan' ? 'aktif' : 'selesai';
  }
  tpAdminRenderList();
  tpAdminLoadTindakan();
}
function tpAdminSetChip(chip) { tp.admin.chip = chip; tpAdminRenderList(); }
function tpAdminRenderList() {
  const q = (document.getElementById('tp-al-cari').value || '').trim().toLowerCase();
  const base = (tp.admin.raw || []).filter(b => !q || [b.tujuan, b.nama, b.pegawai_teknikal_nama, b.aset_nama, b.sektor]
    .some(x => String(x || '').toLowerCase().includes(q)));
  document.getElementById('tp-al-chips').innerHTML = TPA_CHIPS.map(([k, lbl]) => {
    const n = base.filter(b => tpAdminChipMatch(b, k)).length;
    return `<button type="button" role="tab" class="tpa-chip ${tp.admin.chip === k ? 'active' : ''}" aria-selected="${tp.admin.chip === k}" onclick="tpAdminSetChip('${k}')">${lbl}<small>${n}</small></button>`;
  }).join('');
  tp.admin.list = base.filter(b => tpAdminChipMatch(b, tp.admin.chip));
  document.getElementById('tp-al-range').textContent = `${tp.admin.rangeLabel} · ${tp.admin.list.length} tempahan`;
  tpRenderBookings('tp-al-list', tp.admin.list, tp.admin.aset, { admin: true });
  tpRenderTech('tp-al-tech', tp.admin.list.filter(b => b.status === 'aktif'), tp.admin.aset);
}

async function tpAdminFillPegawai(sel, id) {
  if (sel.dataset.loaded) return;
  const b = tpAdminFind(id);
  if (!b) return;
  const r = await tpApi(`/tempahan/teknikal?mula=${encodeURIComponent(b.mula)}&tamat=${encodeURIComponent(b.tamat)}&exclude=${encodeURIComponent(id)}`, { admin: true });
  const list = r.ok ? r.data : [];
  sel.innerHTML = '<option value="">— Tiada pegawai —</option>' + list.map(p =>
    `<option value="${tpEsc(p.email)}" ${p.tersedia === false ? 'disabled' : ''}>${tpEsc(p.nama)}${p.tersedia === false ? ' — bertugas' : ''}</option>`).join('');
  sel.value = b.pegawai_teknikal || '';
  sel.dataset.loaded = '1';
}

async function tpAdminSetPegawai(id, sel) {
  const b = tpAdminFind(id);
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/teknikal`, { method: 'PATCH', admin: true, body: { pegawai_teknikal: sel.value } });
  if (!r.ok) {
    showToast(r.data.error || 'Gagal menukar pegawai teknikal.', 'error');
    sel.value = b ? (b.pegawai_teknikal || '') : '';
    return;
  }
  showToast('Pegawai teknikal dikemas kini.', 'success');
  await Promise.all([tpAdminLoadList(), tpAdminLoadTeknikal()]);
}

async function tpAdminCancel(id) {
  const b = tpAdminFind(id);
  if (!b) return;
  const sebab = await tpAskSebabBatal(`${b.tujuan} — ${b.aset_nama}, ${tpRange(b.mula, b.tamat)} (pemohon: ${b.nama}). Pemohon akan dimaklumkan.`, !!b.pegawai_teknikal);
  if (!sebab) return;
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/batal`, { method: 'POST', admin: true, body: { sebab } });
  if (!r.ok) { showToast(r.data.error || 'Gagal membatalkan.', 'error'); return; }
  showToast('Tempahan dibatalkan.', 'success');
  await Promise.all([tpAdminLoadList(), tpAdminLoadWeek(), tpAdminLoadTeknikal()]);
}

async function tpAdminLoadTeknikal() {
  const [pt, staff] = await Promise.all([tpApi('/admin/pasukan-teknikal', { admin: true }), tpApi('/admin/staff', { admin: true })]);
  tp.admin.pt = pt.ok ? pt.data : [];
  const inList = new Set(tp.admin.pt.map(p => (p.email || '').toLowerCase()));
  const allStaff = (staff.ok ? staff.data : []).filter(s => !s.nyahaktif_at).sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  // Pasukan Teknikal terhad kepada SP dan PTIS
  const active = allStaff.filter(s => TP_TEKNIKAL_SEKTOR.includes(s.sektor) && !inList.has((s.email || '').toLowerCase()));
  document.getElementById('tp-pt-staf').innerHTML = (active.length ? '<option value="">— Pilih staf SP / PTIS untuk ditambah —</option>'
    : '<option value="">Tiada staf SP / PTIS lain untuk ditambah</option>') +
    active.map(s => `<option value="${tpEsc(s.email)}">${tpEsc(s.nama)} (${tpEsc(s.sektor || '-')})</option>`).join('');
  tp.admin.staff = allStaff;
  await Promise.all([tpAdminRenderKetua(allStaff), tpAdminRenderKetuaJabatan(allStaff)]);
  tpAdminRenderSemak();
  document.getElementById('tp-pt-body').innerHTML = tp.admin.pt.map(p => `<tr>
      <td style="font-weight:600;">${tpEsc(p.nama || p.email)}${p.nyahaktif_at ? ' <span class="tp-badge tp-badge-off">Tidak aktif</span>' : ''}${!p.nyahaktif_at && p.layak === false ? ' <span class="tp-badge tp-badge-warn" title="Hanya staf SP dan PTIS boleh dipilih">Bukan SP/PTIS — tidak boleh dipilih</span>' : ''}</td>
      <td>${tpEsc(p.sektor || '-')}</td><td>${p.tugasan_akan_datang}</td>
      <td><button type="button" class="staff-action-btn staff-action-off" onclick="tpAdminRemoveTeknikal('${tpEsc(p.email)}')"><i class="fa-solid fa-user-minus"></i> Buang</button></td>
    </tr>`).join('') || '<tr><td colspan="4" class="tp-empty" style="text-align:center;">Belum ada pegawai. Tambah staf di atas supaya pemohon boleh memilih pegawai teknikal.</td></tr>';
}

async function tpAdminAddTeknikal(e) {
  e.preventDefault();
  const email = document.getElementById('tp-pt-staf').value;
  if (!email) return;
  const r = await tpApi('/admin/pasukan-teknikal', { method: 'POST', admin: true, body: { email } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menambah.', 'error'); return; }
  showToast('Ditambah ke Pasukan Teknikal.', 'success');
  tpAdminLoadTeknikal();
}

// ── Admin: peralatan bilik (umum & khas) ───────────────────────────────────
async function tpAdminLoadAlat() {
  const r = await tpApi('/admin/peralatan', { admin: true });
  tp.admin.alat = r.ok ? r.data : [];
  // Senarai borang (tempahan bagi pihak staf) diselaraskan terus dengan senarai admin
  tp.peralatanList = tp.admin.alat.filter(p => !p.aset_id).map(p => p.nama);
  tp.peralatanKhas = {};
  for (const p of tp.admin.alat.filter(x => x.aset_id)) (tp.peralatanKhas[p.aset_id] = tp.peralatanKhas[p.aset_id] || []).push(p.nama);
  tpAdminRenderAlat();
}
// Satu senarai pada satu masa: tab "Umum" + satu tab bagi setiap bilik (dengan bilangan item)
function tpAdminPilihSkopAlat(id) { tp.admin.alatSkop = id; tpAdminRenderAlat(); document.getElementById('tpa-alat-nama').focus(); }
function tpAdminRenderAlat() {
  const box = document.getElementById('tpa-alat-list');
  if (!box) return;
  const alat = tp.admin.alat || [];
  const bilik = tp.admin.aset.filter(a => a.jenis === 'bilik' && (a.status !== 'tidak_aktif' || alat.some(p => p.aset_id === a.id)));
  if (tp.admin.alatSkop && !bilik.some(a => a.id === tp.admin.alatSkop)) tp.admin.alatSkop = '';
  const skop = tp.admin.alatSkop || '';
  const tab = (id, label, ikon, n) => `<button type="button" role="tab" aria-selected="${skop === id}" class="tpa-alat-tab ${skop === id ? 'on' : ''}"
      onclick="tpAdminPilihSkopAlat('${tpEsc(id)}')"><i class="fa-solid ${ikon}"></i> ${tpEsc(label)} <span class="tpa-alat-n">${n}</span></button>`;
  document.getElementById('tpa-alat-tabs').innerHTML = tab('', 'Umum', 'fa-layer-group', alat.filter(p => !p.aset_id).length) +
    bilik.map(a => tab(a.id, a.nama, 'fa-star', alat.filter(p => p.aset_id === a.id).length)).join('');
  const a = bilik.find(x => x.id === skop);
  document.getElementById('tpa-alat-nama').placeholder = a ? `Tambah peralatan khas ${a.nama}` : 'Tambah peralatan umum (semua bilik)';
  document.getElementById('tpa-alat-skop-hint').innerHTML = a
    ? `Peralatan khas <strong>${tpEsc(a.nama)}</strong>: hanya dipaparkan untuk bilik ini, bersama peralatan umum.`
    : 'Peralatan <strong>umum</strong>: dipaparkan untuk semua bilik.';
  const item = p => `<li class="tpa-alat-item" id="tpa-alat-${tpEsc(p.id)}">
      <span class="tpa-alat-nama">${tpEsc(p.nama)}${p.kuantiti ? ` <span class="tp-badge tp-badge-info" title="Bilangan unit yang ada">${p.kuantiti} unit</span>` : ''}${p.digunakan ? ` <span class="tp-badge" title="Dipilih dalam tempahan aktif akan datang">${p.digunakan} tempahan</span>` : ''}</span>
      <span class="tpa-alat-act">
        <button type="button" class="staff-action-btn" onclick="tpAdminEditAlat('${tpEsc(p.id)}')"><i class="fa-solid fa-pen"></i> Ubah</button>
        <button type="button" class="staff-action-btn staff-action-off" onclick="tpAdminDeleteAlat('${tpEsc(p.id)}')"><i class="fa-solid fa-trash-can"></i> Buang</button>
      </span></li>`;
  const list = alat.filter(p => (p.aset_id || '') === skop);
  box.innerHTML = list.length ? `<ul class="tpa-alat-ul">${list.map(item).join('')}</ul>`
    : `<div class="tp-empty">${a ? `Belum ada peralatan khas untuk ${tpEsc(a.nama)}. Bilik ini memaparkan peralatan umum sahaja.` : 'Belum ada peralatan umum.'}</div>`;
}
async function tpAdminAddAlat(e) {
  e.preventDefault();
  const nama = document.getElementById('tpa-alat-nama').value.trim();
  const aset_id = tp.admin.alatSkop || null;
  const kuantiti = document.getElementById('tpa-alat-unit').value;
  if (!nama) return;
  const r = await tpApi('/admin/peralatan', { method: 'POST', admin: true, body: { nama, aset_id, kuantiti } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menambah peralatan.', 'error'); return; }
  document.getElementById('tpa-alat-nama').value = '';
  document.getElementById('tpa-alat-unit').value = '';
  showToast('Peralatan ditambah.', 'success');
  await tpAdminLoadAlat();
}
function tpAdminEditAlat(id) {
  const p = (tp.admin.alat || []).find(x => x.id === id);
  const li = document.getElementById(`tpa-alat-${id}`);
  if (!p || !li) return;
  li.innerHTML = `<form class="tpa-alat-edit" onsubmit="tpAdminSaveAlat(event,'${tpEsc(id)}')">
      <label for="tpa-alat-edit-${tpEsc(id)}" class="tp-sr">Nama peralatan</label>
      <input id="tpa-alat-edit-${tpEsc(id)}" class="form-input tp-input-sm" maxlength="80" required value="${tpEsc(p.nama)}">
      <label for="tpa-alat-edit-unit-${tpEsc(id)}" class="tp-sr">Bilangan unit</label>
      <input id="tpa-alat-edit-unit-${tpEsc(id)}" type="number" min="1" max="999" class="form-input tp-input-sm tpa-alat-unit" placeholder="Unit" title="Bilangan unit (kosong = tidak dihadkan)" value="${p.kuantiti || ''}">
      <button type="submit" class="staff-action-btn"><i class="fa-solid fa-check"></i> Simpan</button>
      <button type="button" class="staff-action-btn" onclick="tpAdminRenderAlat()">Batal</button>
    </form>`;
  const inp = document.getElementById(`tpa-alat-edit-${id}`);
  inp.focus(); inp.select();
}
async function tpAdminSaveAlat(e, id) {
  e.preventDefault();
  const nama = document.getElementById(`tpa-alat-edit-${id}`).value.trim();
  const kuantiti = document.getElementById(`tpa-alat-edit-unit-${id}`).value;
  const lama = (tp.admin.alat || []).find(x => x.id === id);
  const r = await tpApi(`/admin/peralatan/${encodeURIComponent(id)}`, { method: 'PATCH', admin: true, body: { nama, kuantiti } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menyimpan.', 'error'); return; }
  showToast(lama && lama.nama !== nama ? 'Peralatan dikemas kini. Tempahan sedia ada kekal dengan nama lama.' : 'Peralatan dikemas kini.', 'success');
  await tpAdminLoadAlat();
}
async function tpAdminDeleteAlat(id) {
  const p = (tp.admin.alat || []).find(x => x.id === id);
  if (!p) return;
  const extra = p.digunakan ? ` ${p.digunakan} tempahan aktif yang sudah memilihnya tidak terjejas.` : '';
  if (!(await tpAskToast(`Buang "${p.nama}" daripada senarai peralatan?${extra}`, 'Ya, buang', 'Batal'))) return;
  const r = await tpApi(`/admin/peralatan/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal membuang.', 'error'); return; }
  showToast('Peralatan dibuang.', 'success');
  await tpAdminLoadAlat();
}

async function tpAdminRemoveTeknikal(email) {
  const p = tp.admin.pt.find(x => x.email === email);
  const extra = p && p.tugasan_akan_datang ? ` Tugasan sedia ada (${p.tugasan_akan_datang}) tidak dibatalkan; tukar pegawai jika perlu.` : '';
  if (!(await tpAskToast(`Buang ${p ? p.nama : email} daripada senarai Pasukan Teknikal?${extra}`, 'Ya, buang', 'Batal'))) return;
  const r = await tpApi(`/admin/pasukan-teknikal/${encodeURIComponent(email)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal membuang.', 'error'); return; }
  showToast('Dibuang daripada Pasukan Teknikal.', 'success');
  tpAdminLoadTeknikal();
}


const tpUtcToMyt = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString();

async function tpAdminResendMemo(id, btn) {
  const b = tpAdminFind(id);
  if (!b) return;
  if (!(await tpAskToast(`Hantar semula memo Pasukan Teknikal kepada ${b.pegawai_teknikal_nama || b.pegawai_teknikal} bagi "${b.tujuan}"?`, 'Ya, hantar', 'Batal'))) return;
  btn.disabled = true;
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/memo`, { method: 'POST', admin: true, body: {} });
  btn.disabled = false;
  if (!r.ok) { showToast(r.data.error || 'Gagal menghantar memo.', 'error'); return; }
  showToast('Memo dihantar melalui e-mel.', 'success');
  tpAdminLoadList();
}


// ── Admin: ketua sektor (SP & PTIS) — penerima salinan memo ───────────────
const TP_TEKNIKAL_SEKTOR = ['SP', 'PTIS'];
const TP_SEKTOR_PENUH = { SP: 'Sektor Pengurusan', PTIS: 'Pasukan Teknikal ICT Sekolah (PTIS)' };

async function tpAdminRenderKetua(allStaff) {
  const box = document.getElementById('tp-ketua');
  if (!box) return;
  const r = await tpApi('/admin/ketua-sektor', { admin: true });
  const list = r.ok ? r.data : [];
  tp.admin.ketua = list;
  box.innerHTML = TP_TEKNIKAL_SEKTOR.map(sk => {
    const heads = (list.find(k => k.sektor === sk) || {}).ketua || [];
    const taken = new Set(heads.map(h => (h.email || '').toLowerCase()));
    // Utamakan staf sektor itu; staf lain disenaraikan di bawah (cth. Timbalan PPD)
    const avail = allStaff.filter(s => !taken.has((s.email || '').toLowerCase()));
    const opt = s => `<option value="${tpEsc(s.email)}">${tpEsc(s.nama)} (${tpEsc(s.sektor || '-')})</option>`;
    return `<div class="tp-ketua">
      <div class="tp-ketua-head">Ketua ${tpEsc(TP_SEKTOR_PENUH[sk])}</div>
      <div class="tp-ketua-now">${heads.length
        ? heads.map(h => `<div class="tp-ketua-item"><span><strong>${tpEsc(h.nama || h.email)}</strong>${h.nyahaktif_at ? ' <span class="tp-badge tp-badge-off">Tidak aktif</span>' : ''}</span>
            <button type="button" class="staff-action-btn staff-action-off" onclick="tpAdminRemoveKetua('${sk}', '${tpEsc(h.email)}')"><i class="fa-solid fa-user-minus"></i> Buang</button></div>`).join('')
        : '<span class="tp-badge tp-badge-warn">Belum ditetapkan</span> Memo tidak akan disalin kepada ketua sektor ini.'}</div>
      <div class="tp-ketua-row">
        <label class="tp-sr" for="tp-ketua-${sk}">Tambah ketua ${tpEsc(TP_SEKTOR_PENUH[sk])}</label>
        <select id="tp-ketua-${sk}" class="form-select">
          <option value="">— Pilih staf —</option>
          <optgroup label="Staf ${tpEsc(sk)}">${avail.filter(s => s.sektor === sk).map(opt).join('')}</optgroup>
          <optgroup label="Staf lain">${avail.filter(s => s.sektor !== sk).map(opt).join('')}</optgroup>
        </select>
        <button type="button" class="tp-btn tp-btn-outline" onclick="tpAdminAddKetua('${sk}')"><i class="fa-solid fa-user-plus"></i> Tambah</button>
      </div>
    </div>`;
  }).join('');
}

async function tpAdminAddKetua(sektor) {
  const email = document.getElementById(`tp-ketua-${sektor}`).value;
  if (!email) { showToast('Sila pilih staf.', 'error'); return; }
  const r = await tpApi('/admin/ketua-sektor', { method: 'POST', admin: true, body: { sektor, email } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menambah ketua sektor.', 'error'); return; }
  showToast(`Ketua ${TP_SEKTOR_PENUH[sektor]} ditambah.`, 'success');
  tpAdminLoadTeknikal();
}

async function tpAdminRemoveKetua(sektor, email) {
  if (!(await tpAskToast(`Buang ${email} daripada senarai ketua ${TP_SEKTOR_PENUH[sektor]}? Memo seterusnya tidak akan disalin kepadanya.`, 'Ya, buang', 'Batal'))) return;
  const r = await tpApi(`/admin/ketua-sektor/${encodeURIComponent(sektor)}/${encodeURIComponent(email)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal membuang.', 'error'); return; }
  showToast('Ketua sektor dibuang.', 'success');
  tpAdminLoadTeknikal();
}


// ── Pemakluman tugasan Pasukan Teknikal (tab Utama, hanya pegawai yang ditugaskan) ──
async function tpLoadTugasanSaya() {
  const box = document.getElementById('tp-tugasan-saya');
  if (!box || !currentUserSession) return;
  let list = [];
  try {
    const r = await tpApi('/tempahan/tugasan-saya');
    list = r.ok && Array.isArray(r.data) ? r.data : [];
  } catch (e) {}
  tp.tugasanSaya = list;
  if (!list.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const now = tpNowDt();
  const today = mytTodayStr();
  const esok = tpAddDays(today, 1);
  const badge = b => b.mula <= now ? '<span class="tp-badge tp-badge-ok">Sedang berlangsung</span>'
    : b.mula.slice(0, 10) === today ? '<span class="tp-badge tp-badge-today">Hari ini</span>'
    : b.mula.slice(0, 10) === esok ? '<span class="tp-badge tp-badge-today">Esok</span>' : '';
  const row = (k, v) => v ? `<div class="tp-book-row"><span>${k}</span><span>${v}</span></div>` : '';
  box.innerHTML = `
    <span class="tp-auto-label"><i class="fa-solid fa-lock"></i> Untuk Anda · Tugasan Pasukan Teknikal</span>
    <div class="tp-tugasan-head"><i class="fa-solid fa-user-gear"></i> Anda ditugaskan sebagai Pasukan Teknikal</div>
    <p class="tp-tugasan-intro">Anda telah dilantik sebagai pegawai Pasukan Teknikal bagi ${list.length > 1 ? `${list.length} program` : 'program'} berikut. Memo rasmi turut dihantar ke e-mel anda.</p>
    <p class="tp-tugasan-arahan"><i class="fa-solid fa-clipboard-check"></i> Tuan/puan dikehendaki membuat persediaan peralatan dan <strong>hadir 30 minit sebelum program bermula</strong>. Jika tidak dapat hadir, sila cari pengganti segera.</p>
    ${list.map(b => {
      const alat = tpAlat(b);
      return `<div class="tp-tugasan-item" data-tugasan-id="${b.id}">
        <div class="tp-tugasan-title"><span>${tpEsc(b.tujuan)}</span>${badge(b)}</div>
        <div class="tp-tugasan-when"><i class="fa-regular fa-clock"></i> ${tpEsc(tpRange(b.mula, b.tamat))} · ${tpEsc(b.aset_nama)}</div>
        ${row('Pemohon', `${tpEsc(b.pemohon_nama)}${b.pemohon_sektor ? ` (${tpEsc(b.pemohon_sektor)})` : ''}`)}
        ${row('Mod / peserta', [b.mod_program ? TP_MOD[b.mod_program] : '', b.penumpang != null ? `${b.penumpang} orang` : ''].filter(Boolean).join(' · '))}
        ${row('Peranan', b.peranan === 'ahli' ? 'Ahli pasukan' : (b.pasukan || []).length > 1 ? '<strong>Ketua pasukan</strong>' : 'Pegawai teknikal')}
        ${(b.pasukan || []).length > 1 ? row('Pasukan', `<div class="tp-pasukan">${b.pasukan.map(p => `<span class="${p.ketua ? 'ketua' : ''}">${tpEsc(p.nama)}${p.ketua ? ' · Ketua' : ''}</span>`).join('')}</div>`) : ''}
        ${row('Bantuan', tpEsc(b.bantuan_teknikal))}
        ${tpSediaSemakHtml(b)}
        ${row('Ruj. memo', tpEsc(b.ruj_memo))}
        <div class="tp-tugasan-actions">
          ${b.teknikal_disahkan_at
            ? tpSahBadge(b)
            : `<button type="button" class="tp-btn" style="background:#16a34a;color:#fff;border-color:#16a34a;" onclick="tpTerimaTugasan('${b.id}', this)"><i class="fa-solid fa-circle-check"></i> Terima tugasan</button>`}
          <button type="button" class="tp-btn tp-btn-outline" onclick="tpMemoPdfSaya('${b.id}', this)"><i class="fa-solid fa-file-pdf"></i> Muat turun memo PDF</button>
        </div>
        ${b.konflik_pegawai
          ? `<div class="tp-konflik"><i class="fa-solid fa-triangle-exclamation"></i> <strong>Anda ada pergerakan pada masa program</strong> (${tpEsc(b.konflik_teks)}). Sila cari pengganti.<br>
              <button type="button" class="tp-btn tp-btn-outline" onclick="tpBukaGantiId('${b.id}')"><i class="fa-solid fa-people-arrows"></i> Cari pengganti</button></div>`
          : `<div><button type="button" class="tp-btn tp-btn-outline" style="padding:4px 10px;font-size:0.75rem;" onclick="tpBukaGantiId('${b.id}')"><i class="fa-solid fa-people-arrows"></i> Tidak dapat hadir? Cari pengganti</button></div>`}
      </div>`;
    }).join('')}`;
  box.style.display = '';
}


// Senarai semak persediaan pada kad tugasan Pasukan Teknikal (ketua & ahli boleh menanda)
function tpSediaSemakHtml(b) {
  const { item, siap, jumlah } = tpSediaKira(b);
  if (!jumlah) return '';
  const s = tpSedia(b);
  return `<div class="tp-sedia" id="tp-sedia-${b.id}">
      <div class="tp-sedia-head"><span><i class="fa-solid fa-clipboard-check"></i> Senarai semak persediaan</span>
        <span class="tp-sedia-kemajuan ${siap === jumlah ? 'lengkap' : ''}">${siap === jumlah ? '<i class="fa-solid fa-circle-check"></i> Lengkap' : `${siap}/${jumlah} disediakan`}</span></div>
      <div class="tp-sedia-bar"><span style="width:${Math.round(siap / jumlah * 100)}%"></span></div>
      ${item.map((x, i) => `<label class="tp-sedia-item ${s[x] ? 'siap' : ''}">
          <input type="checkbox" ${s[x] ? 'checked' : ''} onchange="tpTandaSedia('${b.id}', ${i}, this)">
          <span>${tpEsc(x)}${s[x] ? `<small>Disediakan oleh ${tpEsc(s[x].oleh || '')}</small>` : ''}</span></label>`).join('')}
    </div>`;
}
async function tpTandaSedia(id, idx, el) {
  const b = (tp.tugasanSaya || []).find(x => x.id === id);
  if (!b) return;
  const item = tpItemSedia(b)[idx];
  el.disabled = true;
  const r = await tpApi(`/tempahan/${encodeURIComponent(id)}/persediaan`, { method: 'POST', body: { item, siap: el.checked } });
  if (!r.ok) { el.checked = !el.checked; el.disabled = false; showToast(r.data.error || 'Gagal mengemas kini persediaan.', 'error'); return; }
  b.persediaan = r.data.persediaan;
  const box = document.getElementById(`tp-sedia-${id}`);
  if (box) box.outerHTML = tpSediaSemakHtml(b);
  if (r.data.siap === r.data.jumlah && el.checked) showToast('Persediaan peralatan lengkap. Pemohon telah dimaklumkan.', 'success');
}

// Muat turun memo PDF (admin) — sama seperti lampiran e-mel kepada pegawai teknikal
async function tpAdminMemoPdf(id, btn) {
  btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/admin/tempahan/${encodeURIComponent(id)}/memo.pdf`, { headers: { 'X-Admin-Token': adminToken } });
    if (!res.ok) { showToast('Gagal menjana memo PDF.', 'error'); return; }
    const blob = await res.blob();
    const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name ? name[1] : 'Memo_Pasukan_Teknikal.pdf' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } finally { btn.disabled = false; }
}


// ── Dialog batal tempahan dengan sebab ─────────────────────────────────────
let tpBatalResolve = null;
function tpAskSebabBatal(detail, adaTeknikal) {
  document.getElementById('tp-batal-detail').textContent = detail;
  document.querySelectorAll('input[name="tp-batal-sebab"]').forEach(r => { r.checked = false; r.onchange = tpBatalToggleLain; });
  const lain = document.getElementById('tp-batal-lain');
  lain.value = ''; lain.style.display = 'none';
  document.getElementById('tp-batal-note').style.display = adaTeknikal ? '' : 'none';
  document.getElementById('tp-batal-overlay').style.display = 'flex';
  return new Promise(resolve => { tpBatalResolve = resolve; });
}
function tpBatalToggleLain() {
  const lain = document.getElementById('tp-batal-lain');
  const isLain = tpRadio('tp-batal-sebab') === 'lain';
  lain.style.display = isLain ? '' : 'none';
  if (isLain) lain.focus();
}
function tpBatalClose(value) {
  document.getElementById('tp-batal-overlay').style.display = 'none';
  if (tpBatalResolve) { const r = tpBatalResolve; tpBatalResolve = null; r(value); }
}
function tpBatalSubmit() {
  const pilihan = tpRadio('tp-batal-sebab');
  if (!pilihan) { showToast('Sila pilih sebab pembatalan.', 'error'); return; }
  const sebab = pilihan === 'lain' ? document.getElementById('tp-batal-lain').value.trim() : pilihan;
  if (!sebab) { showToast('Sila nyatakan sebab pembatalan.', 'error'); document.getElementById('tp-batal-lain').focus(); return; }
  tpBatalClose(sebab);
}


// ── Pegawai teknikal: amaran pergerakan & cari pengganti ───────────────────
// Dipanggil oleh borang pergerakan sebelum simpan. Pulangkan false (batal), atau senarai tugasan yang perlu diganti.
async function tpSemakKonflikPergerakan(dari, hingga, masa, tujuan) {
  if (!currentUserSession) return [];
  let list = [];
  try {
    const q = `/tempahan/konflik-pergerakan?dari=${encodeURIComponent(dari)}&hingga=${encodeURIComponent(hingga)}&masa=${encodeURIComponent(masa || '')}&tujuan=${encodeURIComponent(tujuan || '')}`;
    const r = await tpApi(q);
    list = r.ok && Array.isArray(r.data) ? r.data : [];
  } catch (e) { return []; }
  if (!list.length) return [];
  const tugas = list.map(b => `${b.tujuan} (${b.aset_nama}, ${tpRange(b.mula, b.tamat)})`).join('; ');
  const ok = await tpAskToast(`Anda ditugaskan sebagai Pasukan Teknikal bagi: ${tugas}. Pergerakan ini bertindih dengan tugasan tersebut. Jika anda teruskan, anda perlu mencari pengganti.`,
    'Teruskan & cari pengganti', 'Batal');
  return ok ? list : false;
}

let tpGantiTugas = null;
async function tpBukaGanti(b) {
  tpGantiTugas = b;
  document.getElementById('tp-ganti-detail').innerHTML =
    `<i class="fa-solid fa-calendar-check"></i> <strong>${tpEsc(b.tujuan)}</strong><br>${tpEsc(tpRange(b.mula, b.tamat))} · ${tpEsc(b.aset_nama || '')}`;
  const sel = document.getElementById('tp-ganti-pilih');
  sel.innerHTML = '<option value="">Memuatkan…</option>';
  document.getElementById('tp-ganti-overlay').style.display = 'flex';
  const r = await tpApi(`/tempahan/teknikal?mula=${encodeURIComponent(b.mula)}&tamat=${encodeURIComponent(b.tamat)}&exclude=${encodeURIComponent(b.id)}`);
  const saya = (currentUserSession.email || '').toLowerCase();
  const calon = (r.ok ? r.data : []).filter(p => (p.email || '').toLowerCase() !== saya && p.tersedia !== false);
  sel.innerHTML = calon.length
    ? '<option value="">— Pilih pengganti —</option>' + calon.map(p => `<option value="${tpEsc(p.email)}">${tpEsc(p.nama)}${p.sektor ? ` (${tpEsc(p.sektor)})` : ''}</option>`).join('')
    : '<option value="">Tiada rakan Pasukan Teknikal yang lapang pada masa itu</option>';
  document.getElementById('tp-ganti-simpan').disabled = !calon.length;
  if (!calon.length) showToast('Tiada pengganti yang lapang. Sila maklumkan pemohon atau penyelaras.', 'error');
}
function tpGantiClose() { document.getElementById('tp-ganti-overlay').style.display = 'none'; tpGantiTugas = null; }
async function tpGantiSubmit() {
  const pengganti = document.getElementById('tp-ganti-pilih').value;
  if (!tpGantiTugas) return;
  if (!pengganti) { showToast('Sila pilih pegawai pengganti.', 'error'); return; }
  const btn = document.getElementById('tp-ganti-simpan');
  btn.disabled = true;
  const r = await tpApi(`/tempahan/${encodeURIComponent(tpGantiTugas.id)}/ganti`, { method: 'POST', body: { pengganti } });
  btn.disabled = false;
  if (!r.ok) { showToast(r.data.error || 'Gagal menetapkan pengganti.', 'error'); return; }
  tpGantiClose();
  showToast(`${r.data.pengganti} kini ditugaskan sebagai pengganti. Memo telah dihantar.`, 'success');
  tpLoadTugasanSaya();
}

function tpBukaGantiId(id) {
  const b = (tp.tugasanSaya || []).find(x => x.id === id);
  if (b) tpBukaGanti(b);
}


// ── Pemakluman umum (semua pengguna): penggunaan bilik 3 hari ke hadapan ─────
let tpGunaSemua = false;
async function tpLoadPenggunaanBilik() {
  const box = document.getElementById('tp-penggunaan-bilik');
  if (!box || !currentUserSession) return;
  let list = [];
  try {
    const r = await tpApi('/tempahan/penggunaan-bilik');
    list = r.ok && Array.isArray(r.data) ? r.data : [];
  } catch (e) {}
  if (!list.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const now = tpNowDt();
  const today = mytTodayStr();
  const esok = tpAddDays(today, 1);
  const badge = b => b.mula <= now ? '<span class="tp-badge tp-badge-ok">Sedang berlangsung</span>'
    : b.mula.slice(0, 10) === today ? '<span class="tp-badge tp-badge-today">Hari ini</span>'
    : b.mula.slice(0, 10) === esok ? '<span class="tp-badge tp-badge-info">Esok</span>' : '';
  const HAD = 3;
  const shown = tpGunaSemua ? list : list.slice(0, HAD);
  box.innerHTML = `
    <span class="tp-auto-label"><i class="fa-solid fa-robot"></i> Automatik · Penggunaan Bilik</span>
    <div class="tp-guna-head"><i class="fa-solid fa-door-closed"></i> ${list.length > 1 ? 'Bilik PPD yang digunakan dalam 3 hari ini' : 'Bilik PPD sedang / akan digunakan'}</div>
    <p class="tp-guna-intro">Bilik berikut tidak boleh digunakan pada masa tersebut. Sila elakkan bunyi bising di sekitar bilik semasa program berlangsung.</p>
    ${shown.map(b => `<div class="tp-guna-item">
        <div class="tp-guna-bilik"><span><i class="fa-solid fa-location-dot"></i> ${tpEsc(b.aset_nama)} — ${tpEsc(b.tujuan)}</span>${badge(b)}</div>
        <div class="tp-guna-when"><i class="fa-regular fa-clock"></i> ${tpEsc(tpRange(b.mula, b.tamat))}${b.sektor ? ` · Anjuran ${tpEsc(b.sektor)}` : ''}</div>
      </div>`).join('')}
    ${list.length > HAD ? `<button type="button" class="tp-guna-more" onclick="tpGunaSemua=!tpGunaSemua;tpLoadPenggunaanBilik()">${tpGunaSemua ? 'Tunjuk sedikit' : `Lihat ${list.length - HAD} lagi`}</button>` : ''}`;
  box.style.display = '';
}


// ── Admin: ketua jabatan (penandatangan memo) ─────────────────────────────
async function tpAdminRenderKetuaJabatan(allStaff) {
  const box = document.getElementById('tp-kj');
  if (!box) return;
  const r = await tpApi('/admin/ketua-jabatan', { admin: true });
  const list = r.ok ? r.data : [];
  tp.admin.kj = list;
  const taken = new Set(list.map(k => k.email));
  box.innerHTML = `<div class="tp-ketua">
      <div class="tp-ketua-now">${list.length
        ? list.map(k => `<div class="tp-ketua-item"><span><strong>${tpEsc(k.nama || k.email)}</strong> — ${tpEsc(k.jawatan_ttd || k.jawatan || '-')}${k.nyahaktif_at ? ' <span class="tp-badge tp-badge-off">Tidak aktif</span>' : ''}</span>
            <button type="button" class="staff-action-btn staff-action-off" onclick="tpAdminRemoveKetuaJabatan('${tpEsc(k.email)}')"><i class="fa-solid fa-user-minus"></i> Buang</button></div>`).join('')
        : '<span><span class="tp-badge tp-badge-warn">Belum ditetapkan</span> Memo akan ditandatangani oleh pemohon sehingga senarai ini diisi.</span>'}</div>
      <div class="tp-ketua-row" style="flex-wrap:wrap;">
        <label class="tp-sr" for="tp-kj-staf">Pilih staf</label>
        <select id="tp-kj-staf" class="form-select" style="flex:1 1 220px;" onchange="tpKjIsiJawatan(this)">
          <option value="">— Pilih staf —</option>
          ${allStaff.filter(s => !taken.has((s.email || '').toLowerCase())).map(s => `<option value="${tpEsc(s.email)}" data-jawatan="${tpEsc(s.jawatan || '')}">${tpEsc(s.nama)} (${tpEsc(s.sektor || '-')})</option>`).join('')}
        </select>
        <label class="tp-sr" for="tp-kj-jawatan">Jawatan tandatangan</label>
        <input id="tp-kj-jawatan" class="form-input" style="flex:1 1 220px;padding-left:12px;" maxlength="120" placeholder="Jawatan diisi daripada rekod e-Gerak (boleh diubah)">
        <button type="button" class="tp-btn tp-btn-outline" onclick="tpAdminAddKetuaJabatan()"><i class="fa-solid fa-user-plus"></i> Tambah</button>
      </div>
    </div>`;
}

// Jawatan diambil daripada rekod staf e-Gerak apabila nama dipilih (masih boleh diubah)
function tpKjIsiJawatan(sel) {
  const opt = sel.options[sel.selectedIndex];
  document.getElementById('tp-kj-jawatan').value = opt ? (opt.dataset.jawatan || '') : '';
}

async function tpAdminAddKetuaJabatan() {
  const email = document.getElementById('tp-kj-staf').value;
  const jawatan_ttd = document.getElementById('tp-kj-jawatan').value.trim();
  if (!email) { showToast('Sila pilih staf.', 'error'); return; }
  const r = await tpApi('/admin/ketua-jabatan', { method: 'POST', admin: true, body: { email, jawatan_ttd } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menambah ketua jabatan.', 'error'); return; }
  showToast('Ketua jabatan ditambah ke senarai penandatangan.', 'success');
  tpAdminLoadTeknikal();
}

async function tpAdminRemoveKetuaJabatan(email) {
  if (!(await tpAskToast(`Buang ${email} daripada senarai penandatangan memo? Memo tempahan sedia ada tidak berubah.`, 'Ya, buang', 'Batal'))) return;
  const r = await tpApi(`/admin/ketua-jabatan/${encodeURIComponent(email)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal membuang.', 'error'); return; }
  showToast('Dibuang daripada senarai penandatangan.', 'success');
  tpAdminLoadTeknikal();
}


// ── Pengesahan tugasan Pasukan Teknikal & memo PDF untuk pegawai ───────────
function tpSahBadge(b) {
  if (b.teknikal_disahkan_at) {
    const m = tpUtcToMyt(b.teknikal_disahkan_at);
    return `<span class="tp-sah tp-sah-ok" title="Disahkan ${tpEsc(tpDate(m.slice(0, 10)))} ${tpEsc(m.slice(11, 16))}"><i class="fa-solid fa-circle-check"></i> Tugasan disahkan</span>`;
  }
  return '<span class="tp-sah tp-sah-belum"><i class="fa-solid fa-hourglass-half"></i> Belum disahkan oleh pegawai teknikal</span>';
}
async function tpTerimaTugasan(id, btn) {
  btn.disabled = true;
  const r = await tpApi(`/tempahan/${encodeURIComponent(id)}/terima`, { method: 'POST', body: {} });
  btn.disabled = false;
  if (!r.ok) { showToast(r.data.error || 'Gagal mengesahkan tugasan.', 'error'); return; }
  showToast('Terima kasih. Tugasan disahkan dan pemohon telah dimaklumkan.', 'success');
  tpLoadTugasanSaya();
}
async function tpMemoPdfSaya(id, btn) {
  btn.disabled = true;
  try {
    const email = currentUserSession ? currentUserSession.email : '';
    const res = await fetch(`${API_BASE}/tempahan/${encodeURIComponent(id)}/memo.pdf?email=${encodeURIComponent(email)}`);
    if (!res.ok) { showToast('Gagal memuat turun memo.', 'error'); return; }
    const blob = await res.blob();
    const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name ? name[1] : 'Memo_Pasukan_Teknikal.pdf' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } finally { btn.disabled = false; }
}


// ── Penutupan bilik ────────────────────────────────────────────────────────
async function tpLoadPenutupan() {
  const today = mytTodayStr();
  try {
    const r = await tpApi(`/tempahan/penutupan?from=${tpAddDays(today, -14)}&to=${tpAddDays(today, 120)}`);
    tp.penutupan = r.ok && Array.isArray(r.data) ? r.data : [];
  } catch (e) { tp.penutupan = []; }
}
function tpDitutup(asetId, d) {
  return (tp.penutupan || []).find(p => (!p.aset_id || p.aset_id === asetId) && p.dari <= d && p.hingga >= d) || null;
}
function tpAdminFillTutupBilik() {
  const sel = document.getElementById('tpa-tutup-bilik');
  if (!sel) return;
  sel.innerHTML = '<option value="">Semua bilik</option>' + tp.admin.aset.filter(a => a.jenis === 'bilik' && a.status !== 'tidak_aktif')
    .map(a => `<option value="${a.id}">${tpEsc(a.nama)}</option>`).join('');
}
async function tpAdminLoadTutup() {
  const r = await tpApi('/admin/penutupan', { admin: true });
  const list = r.ok ? r.data : [];
  tp.admin.tutup = list;
  const box = document.getElementById('tpa-tutup-list');
  box.innerHTML = list.length ? list.map(p => `<div class="tpa-tutup-item">
      <span><i class="fa-solid fa-lock"></i> <strong>${tpEsc(p.aset_nama || 'Semua bilik')}</strong> · ${tpEsc(tpDate(p.dari))}${p.hingga !== p.dari ? ` – ${tpEsc(tpDate(p.hingga))}` : ''} · ${tpEsc(p.sebab)}</span>
      <button type="button" class="tp-btn tp-btn-outline" onclick="tpAdminBukaTutup('${p.id}')"><i class="fa-solid fa-lock-open"></i> Buka semula</button>
    </div>`).join('') : '<div class="tp-empty">Tiada penutupan bilik akan datang.</div>';
  tpAdminRenderSemak();
}
async function tpAdminTutupBilik(e) {
  e.preventDefault();
  const v = id => document.getElementById(id).value.trim();
  const body = { aset_id: v('tpa-tutup-bilik'), dari: v('tpa-tutup-dari'), hingga: v('tpa-tutup-hingga') || v('tpa-tutup-dari'), sebab: v('tpa-tutup-sebab') };
  const r = await tpApi('/admin/penutupan', { method: 'POST', admin: true, body });
  if (!r.ok) { showToast(r.data.error || 'Gagal menutup bilik.', 'error'); return; }
  e.target.reset();
  const kena = r.data.terjejas || [];
  showToast(kena.length
    ? `Bilik ditutup. ${kena.length} tempahan sedia ada pada tarikh itu masih aktif: ${kena.slice(0, 3).map(k => `${k.tujuan} (${k.aset_nama}, ${tpDate(k.mula.slice(0, 10))})`).join('; ')}${kena.length > 3 ? '…' : ''}. Sila semak dan batalkan jika perlu.`
    : 'Bilik ditutup pada tarikh tersebut.', kena.length ? 'error' : 'success');
  await tpLoadPenutupan();
  await Promise.all([tpAdminLoadTutup(), tpAdminLoadWeek()]);
}
async function tpAdminBukaTutup(id) {
  if (!(await tpAskToast('Buka semula bilik pada tarikh ini? Staf boleh menempah semula.', 'Ya, buka', 'Batal'))) return;
  const r = await tpApi(`/admin/penutupan/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal membuka semula.', 'error'); return; }
  showToast('Bilik dibuka semula.', 'success');
  await tpLoadPenutupan();
  await Promise.all([tpAdminLoadTutup(), tpAdminLoadWeek()]);
}

// ── Senarai semak tetapan ──────────────────────────────────────────────────
function tpAdminRenderSemak() {
  const box = document.getElementById('tpa-semak');
  if (!box) return;
  const pt = (tp.admin.pt || []).filter(p => !p.nyahaktif_at && p.layak !== false);
  const ketua = sk => (((tp.admin.ketua || []).find(k => k.sektor === sk) || {}).ketua || []).filter(h => !h.nyahaktif_at);
  const kj = (tp.admin.kj || []).filter(k => !k.nyahaktif_at);
  const bilik = tp.admin.aset.filter(a => a.jenis === 'bilik' && a.status === 'aktif');
  const items = [
    [pt.length > 0, 'Pasukan Teknikal', pt.length ? `${pt.length} pegawai boleh dipilih` : 'Belum ada pegawai. Pemohon tidak boleh memohon bantuan teknikal.'],
    [ketua('SP').length > 0, 'Ketua Sektor Pengurusan', ketua('SP').length ? ketua('SP').map(h => h.nama).join(', ') : 'Belum ditetapkan. Memo pegawai SP tidak di-s.k. kepada ketua.'],
    [ketua('PTIS').length > 0, 'Ketua PTIS', ketua('PTIS').length ? ketua('PTIS').map(h => h.nama).join(', ') : 'Belum ditetapkan. Memo pegawai PTIS tidak di-s.k. kepada ketua.'],
    [kj.length > 0, 'Ketua Jabatan (penandatangan)', kj.length ? `${kj.length} penandatangan` : 'Belum ditetapkan. Memo ditandatangani oleh pemohon.'],
    [bilik.length > 0, 'Bilik aktif', bilik.length ? `${bilik.length} bilik boleh ditempah` : 'Tiada bilik aktif.'],
  ];
  const tutup = (tp.admin.tutup || []).length;
  box.innerHTML = items.map(([ok, t, d]) => `<div class="tpa-semak-item ${ok ? 'ok' : 'warn'}">
      <i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i><div><b>${tpEsc(t)}</b><span>${tpEsc(d)}</span></div></div>`).join('')
    + `<div class="tpa-semak-item ok"><i class="fa-solid fa-door-closed"></i><div><b>Penutupan bilik</b><span>${tutup ? `${tutup} penutupan akan datang` : 'Tiada'}</span></div></div>`;
  const warn = items.filter(([ok]) => !ok).length;
  const c = document.getElementById('tpa-count-tetapan');
  if (c) c.textContent = warn ? String(warn) : '';
}

// ── Sejarah tempahan ───────────────────────────────────────────────────────
async function tpAdminSejarah(id) {
  document.querySelectorAll('.tpa-menu[open]').forEach(d => d.removeAttribute('open'));
  const body = document.getElementById('tp-sejarah-body');
  body.innerHTML = MUAT();
  document.getElementById('tp-sejarah-overlay').style.display = 'flex';
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/sejarah`, { admin: true });
  if (!r.ok) { body.innerHTML = `<div class="tp-empty">${tpEsc(r.data.error || 'Gagal memuatkan sejarah.')}</div>`; return; }
  const t = r.data.tempahan;
  const masa = iso => { const m = tpUtcToMyt(iso); return `${tpDate(m.slice(0, 10))} ${m.slice(11, 16)}`; };
  body.innerHTML = `<div class="tp-pemohon" style="margin-bottom:14px;"><strong>${tpEsc(t.tujuan)}</strong><br>${tpEsc(tpRange(t.mula, t.tamat))} · Pemohon: ${tpEsc(t.nama)}${t.dibuat_oleh === 'admin' ? ' (ditempah oleh admin)' : ''}</div>
    <ol class="tpa-timeline">${r.data.events.map(e => `<li>${tpEsc(e.peristiwa)}<small>${tpEsc(masa(e.masa))}${e.oleh ? ` · ${tpEsc(e.oleh)}` : ''}</small></li>`).join('')
    || '<li>Tiada rekod.</li>'}</ol>`;
}
// Tutup menu tindakan apabila klik di luar
document.addEventListener('click', e => {
  document.querySelectorAll('.tpa-menu[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); });
});


// ── Paparan pasukan (ketua + ahli) ─────────────────────────────────────────
function tpPasukanHtml(b, admin) {
  const ic = (sah, konflik) => konflik ? '<i class="fa-solid fa-triangle-exclamation" title="Ada pergerakan"></i>'
    : sah ? '<i class="fa-solid fa-circle-check" title="Disahkan"></i>' : '<i class="fa-solid fa-hourglass-half" title="Belum disahkan"></i>';
  const cls = (sah, konflik) => konflik ? 'konflik' : sah ? 'ok' : 'belum';
  const now = tpNowDt();
  const tunjukStatus = b.status !== 'dibatalkan' && b.tamat > now && b.disahkan_ada !== false;
  const ketua = `<span class="ketua ${tunjukStatus ? cls(b.teknikal_disahkan_at, b.konflik_pegawai) : ''}">${tunjukStatus ? ic(b.teknikal_disahkan_at, b.konflik_pegawai) : ''} ${tpEsc(b.pegawai_teknikal_nama || 'Belum ditetapkan')} · Ketua</span>`;
  const ahli = (b.ahli || []).map(m => `<span class="${tunjukStatus && m.email ? cls(m.disahkan_at, m.konflik_teks) : ''}">${tunjukStatus && m.email ? ic(m.disahkan_at, m.konflik_teks) : ''} ${tpEsc(m.nama)}${admin && m.email && tunjukStatus
    ? ` <button type="button" onclick="tpAdminBuangAhli('${b.id}', '${tpEsc(m.email)}', '${tpEsc(m.nama).replace(/'/g, '&#39;')}')" aria-label="Keluarkan ${tpEsc(m.nama)}" title="Keluarkan daripada pasukan"><i class="fa-solid fa-xmark"></i></button>` : ''}</span>`).join('');
  return `<div class="tp-pasukan">${ketua}${ahli}</div>`;
}
// Ringkasan pengesahan pasukan untuk pemohon
function tpPasukanSah(t) {
  const semua = [!!t.teknikal_disahkan_at, ...(t.ahli || []).map(m => !!m.disahkan_at)];
  const n = semua.filter(Boolean).length;
  return n === semua.length
    ? '<span class="tp-sah tp-sah-ok"><i class="fa-solid fa-circle-check"></i> Semua ahli pasukan mengesahkan</span>'
    : `<span class="tp-sah tp-sah-belum"><i class="fa-solid fa-hourglass-half"></i> ${n}/${semua.length} ahli pasukan mengesahkan</span>`;
}

// ── Admin: tambah / keluarkan ahli pasukan ─────────────────────────────────
async function tpAdminFillAhli(sel, id) {
  if (sel.dataset.loaded) return;
  const b = tpAdminFind(id);
  if (!b) return;
  const r = await tpApi(`/tempahan/teknikal?mula=${encodeURIComponent(b.mula)}&tamat=${encodeURIComponent(b.tamat)}&exclude=${encodeURIComponent(id)}`, { admin: true });
  const dalam = new Set([String(b.pegawai_teknikal || '').toLowerCase(), ...(b.ahli || []).map(m => m.email)]);
  const list = (r.ok ? r.data : []).filter(p => !dalam.has(String(p.email).toLowerCase()));
  sel.innerHTML = '<option value="">+ Tambah ahli</option>' + list.map(p =>
    `<option value="${tpEsc(p.email)}" ${p.tersedia === false ? 'disabled' : ''}>${tpEsc(p.nama)}${p.tersedia === false ? ' — bertugas' : ''}</option>`).join('');
  sel.dataset.loaded = '1';
}
async function tpAdminTambahAhli(id, sel) {
  const email = sel.value;
  if (!email) return;
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/ahli`, { method: 'POST', admin: true, body: { email } });
  if (!r.ok) { showToast(r.data.error || 'Gagal menambah ahli.', 'error'); sel.value = ''; return; }
  showToast('Ahli pasukan ditambah. Memo penugasan dihantar.', 'success');
  await Promise.all([tpAdminLoadList(), tpAdminLoadTeknikal()]);
}
async function tpAdminBuangAhli(id, email, nama) {
  if (!(await tpAskToast(`Keluarkan ${nama} daripada pasukan teknikal program ini? Memo pembatalan akan dihantar kepadanya.`, 'Ya, keluarkan', 'Batal'))) return;
  const r = await tpApi(`/admin/tempahan/${encodeURIComponent(id)}/ahli/${encodeURIComponent(email)}`, { method: 'DELETE', admin: true });
  if (!r.ok) { showToast(r.data.error || 'Gagal mengeluarkan ahli.', 'error'); return; }
  showToast('Ahli dikeluarkan daripada pasukan.', 'success');
  await Promise.all([tpAdminLoadList(), tpAdminLoadTeknikal()]);
}


// ── Klik notifikasi: terus ke tab & maklumat berkenaan ─────────────────────
// Format pautan: /?buka=kalendar&tarikh= | pemakluman&id= | tugasan&id= | tempahan&pane=tempah|saya&tarikh=&id=
async function tungguElemen(fn, ms = 6000) {
  const mula = Date.now();
  while (Date.now() - mula < ms) {
    const el = fn();
    if (el) return el;
    await new Promise(r => setTimeout(r, 150));
  }
  return null;
}
function sorot(el) {
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('sorot-notif'); void el.offsetWidth; el.classList.add('sorot-notif');
}
async function bukaDariNotifikasi(search) {
  if (!currentUserSession) return;
  const q = new URLSearchParams(search || '');
  const buka = q.get('buka'), id = q.get('id') || '', tarikh = q.get('tarikh') || '';
  // Buang parameter daripada alamat supaya muat semula tidak mengulang tindakan
  try { if (location.search) history.replaceState(null, '', location.pathname); } catch (e) {}
  if (buka === 'kalendar') {
    switchTab('kalendar');
    if (/^\d{4}-\d{2}-\d{2}$/.test(tarikh)) {
      currentCalDate = new Date(tarikh + 'T00:00:00');
      renderCalendar();
      const hari = document.querySelector(`.calendar-day[data-tarikh="${tarikh}"]`);
      if (hari) { document.querySelectorAll('.calendar-day').forEach(el => el.classList.remove('selected')); hari.classList.add('selected'); }
      await updateSelectedDayEvents(tarikh);
      sorot(document.getElementById('selected-day-list') && document.getElementById('selected-day-list').closest('div'));
    }
  } else if (buka === 'pemakluman') {
    switchTab('portal'); // papan Pemakluman kini di Portal
    await loadNotices();
    let el = document.querySelector(`[data-notis-id="${CSS.escape(id)}"]`);
    if (!el && typeof renderNotices === 'function') { renderNotices(true); el = document.querySelector(`[data-notis-id="${CSS.escape(id)}"]`); }
    sorot(el);
  } else if (buka === 'tugasan') {
    switchTab('tempahan'); // kad tugasan Pasukan Teknikal kini dalam e-Tempahan
    await tpLoadTugasanSaya();
    const el = await tungguElemen(() => document.querySelector(`[data-tugasan-id="${CSS.escape(id)}"]`), 3000);
    if (el) sorot(el);
    else return bukaDariNotifikasi(`?buka=tempahan&pane=saya&id=${encodeURIComponent(id)}`); // bukan tugasan saya: lihat Tempahan Saya
  } else if (buka === 'tempahan') {
    switchTab('tempahan');
    await tungguElemen(() => document.getElementById('tp-content').style.display !== 'none' && (tp.aset || []).length);
    const pane = q.get('pane') === 'saya' ? 'saya' : 'tempah';
    tpSetPane(pane);
    if (pane === 'tempah' && /^\d{4}-\d{2}-\d{2}$/.test(tarikh)) {
      tp.week = tpMonday(tarikh);
      tp.hari = tarikh;
      await tpLoadWeek();
      sorot(document.getElementById(window.innerWidth <= 640 ? 'tp-day-view' : 'tp-grid'));
    } else if (pane === 'saya') {
      sorot(await tungguElemen(() => id && document.querySelector(`[data-tempahan-id="${CSS.escape(id)}"]`), 3000)
        || document.getElementById('tp-mine'));
    }
  }
}
// Mesej daripada service worker apabila notifikasi diklik semasa e-Gerak sudah dibuka
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.type === 'buka-notifikasi') {
      try { bukaDariNotifikasi(new URL(e.data.url, location.origin).search); } catch (err) {}
    }
  });
}


// ── Admin: e-mel ujian (memo PDF contoh) kepada semua ahli Pasukan Teknikal ──
async function tpAdminEmelUjian(btn) {
  const n = (tp.admin.pt || []).filter(p => !p.nyahaktif_at).length;
  if (!(await tpAskToast(`Hantar e-mel ujian beserta memo PDF contoh kepada ${n} ahli Pasukan Teknikal? Setiap ahli menerima satu e-mel bertanda [UJIAN].`, 'Ya, hantar', 'Batal'))) return;
  btn.disabled = true;
  const box = document.getElementById('tpa-emel-ujian-hasil');
  box.innerHTML = MUAT('Menghantar…');
  const r = await tpApi('/admin/pasukan-teknikal/emel-ujian', { method: 'POST', admin: true, body: {} });
  btn.disabled = false;
  if (!r.ok) { box.innerHTML = ''; showToast(r.data.error || 'Gagal menghantar e-mel ujian.', 'error'); return; }
  const hasil = r.data.hasil || [];
  const ok = hasil.filter(h => h.status === 'dihantar').length;
  box.innerHTML = `<div class="tpa-semak-item ${ok === hasil.length ? 'ok' : 'warn'}" style="margin:6px 0 10px;">
    <i class="fa-solid ${ok === hasil.length ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i>
    <div><b>${ok}/${hasil.length} e-mel diterima oleh pelayan e-mel</b><span>Penghantar: ${tpEsc(r.data.penghantar || '')}. Minta setiap ahli menyemak Inbox dan Spam untuk e-mel bertanda [UJIAN].</span>
    <ul style="margin:6px 0 0 16px;padding:0;">${hasil.map(h => `<li>${tpEsc(h.nama)} (${tpEsc(h.email)}): <strong>${tpEsc(h.status)}</strong></li>`).join('')}</ul></div></div>`;
  showToast(`${ok} e-mel ujian dihantar.`, ok ? 'success' : 'error');
}
