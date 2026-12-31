const CACHE_NAME = 'ppd-dalat-v41';
// Salinan data API terakhir untuk kegunaan luar talian (kekal merentas versi; dipadam semasa log keluar)
const DATA_CACHE = 'egerak-data-v1';

const APP_SHELL = [
  './',
  './index.html',
  './tempahan.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/badge-96.png',
  './icons/ejen.jpg',
  './fa/css/all.min.css',
  './fa/webfonts/fa-solid-900.woff2',
  './fa/webfonts/fa-regular-400.woff2',
  './fa/webfonts/fa-brands-400.woff2',
  './xlsx/xlsx.full.min.js',
];

// Kod aplikasi (berubah setiap deploy): sentiasa ambil dari rangkaian dahulu
const isAppCode = (url) => url.origin === self.location.origin
  && (url.pathname === '/' || url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname.endsWith('.json'))
  && !url.pathname.startsWith('/xlsx/') && !url.pathname.startsWith('/apexcharts/');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache: 'reload' — jangan ambil salinan lama daripada cache HTTP pelayar
      .then((cache) => cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME && key !== DATA_CACHE).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

const API_SIMPAN = ['/api/movements', '/api/cuti-umum', '/api/jawatan', '/api/staff/check', '/api/staff/list', '/api/notices', '/api/aset'];
// Semakan kekosongan / konflik mesti masa nyata: jangan guna salinan lama
const apiBolehSimpan = (p) => API_SIMPAN.includes(p) || (p.startsWith('/api/tempahan') && !/konflik|semak|baki|parse/.test(p));

async function apiRangkaianDulu(request, event) {
  const cache = await caches.open(DATA_CACHE);
  const rangkaian = fetch(request).then((res) => {
    if (res && res.status === 200) {
      // Tandakan masa salinan dibuat supaya halaman boleh memaparkan "data dikemas kini pada ..."
      const simpan = res.clone().blob().then((badan) => {
        const h = new Headers(res.headers);
        h.set('X-Egerak-Disimpan', new Date().toISOString());
        return cache.put(request, new Response(badan, { status: 200, headers: h }));
      }).catch(() => {});
      event.waitUntil(simpan);
    }
    return res;
  });
  rangkaian.catch(() => {});
  // Rangkaian yang terlalu perlahan (cth. liputan lemah): guna salinan selepas 10 saat
  const tamat = new Promise((ok) => setTimeout(() => ok(null), 10000));
  try {
    const res = await Promise.race([rangkaian, tamat]);
    if (res) return res;
  } catch (e) { /* luar talian */ }
  const salinan = await cache.match(request);
  if (salinan) return salinan;
  try { return await rangkaian; } catch (e) { return Response.error(); }
}

// ── Peti keluar: rekod pergerakan yang diisi semasa luar talian (IndexedDB dikongsi dengan halaman) ──
function petiDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('egerak-luar', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('peti', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
function petiOp(db, mode, fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction('peti', mode);
    const q = fn(tx.objectStore('peti'));
    tx.oncomplete = () => ok(q && q.result);
    tx.onerror = () => no(tx.error);
  });
}
// Background Sync: hantar rekod yang menunggu walaupun e-Gerak sudah ditutup.
// Konflik (rekod sedia ada pada masa sama) ditanda dan diselesaikan oleh pengguna apabila app dibuka.
async function hantarPeti() {
  const db = await petiDb();
  let n = 0, cubaLagi = false;
  try {
    const senarai = (await petiOp(db, 'readonly', (s) => s.getAll())) || [];
    for (const item of senarai) {
      if (item.status === 'konflik' || item.status === 'ralat') continue;
      let res;
      try {
        res = await fetch('/api/movements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.record) });
      } catch (e) { cubaLagi = true; break; }
      let d = {};
      try { d = await res.json(); } catch (e) {}
      if (res.ok) { await petiOp(db, 'readwrite', (s) => s.delete(item.id)); n++; }
      else if (res.status === 409) await petiOp(db, 'readwrite', (s) => s.put({ ...item, status: 'konflik', existing: d.existing || [] }));
      else if (res.status >= 500) { cubaLagi = true; break; }
      else await petiOp(db, 'readwrite', (s) => s.put({ ...item, status: 'ralat', ralat: d.error || `Ralat ${res.status}` }));
    }
  } finally { db.close(); }
  const tetingkap = await self.clients.matchAll({ type: 'window' });
  tetingkap.forEach((c) => c.postMessage({ type: 'peti-dihantar', n }));
  if (cubaLagi) throw new Error('Rangkaian belum tersedia');
}
self.addEventListener('sync', (event) => {
  if (event.tag === 'egerak-peti') event.waitUntil(hantarPeti());
});

self.addEventListener('push', (event) => {
  let data = { title: 'e-Gerak PPD Dalat', body: 'Ada pergerakan baharu.' };
  try { data = { ...data, ...event.data.json() }; } catch(e) {}
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || '/icons/icon-192.png',
      badge: data.badge || '/icons/badge-96.png',
      tag: data.tag || 'egenak-push',
      renotify: true,
      data: data.data || {}
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const existing = list.find(c => c.url.includes(self.location.origin));
      if (existing) {
        // e-Gerak sudah dibuka: bawa ke hadapan dan terus ke maklumat berkenaan (tanpa muat semula)
        existing.postMessage({ type: 'buka-notifikasi', url: targetUrl });
        return existing.focus();
      }
      return clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  // Data API pengguna: rangkaian dahulu (data sentiasa terkini bila dalam talian), salinan
  // terakhir sebagai sandaran bila luar talian. API admin dan semakan masa nyata tidak disimpan.
  const requestUrl = new URL(request.url);
  if (requestUrl.pathname.startsWith('/api/')) {
    if (requestUrl.origin === self.location.origin && apiBolehSimpan(requestUrl.pathname) && !request.headers.get('X-Admin-Token')) {
      event.respondWith(apiRangkaianDulu(request, event));
    }
    return;
  }

  // App page itself: try the network first so staff always get the latest
  // version when online, but fall back to the cached copy when offline.
  // Halaman lain (contoh: /eminit.html) disimpan di bawah namanya sendiri, bukan sebagai index.html.
  if (request.mode === 'navigate') {
    const halamanUtama = requestUrl.pathname === '/' || requestUrl.pathname === '/index.html';
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(halamanUtama ? './index.html' : requestUrl.pathname, copy));
          }
          return response;
        })
        .catch(() => caches.match(halamanUtama ? './index.html' : requestUrl.pathname).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // App code (tempahan.js, manifest, ...): network first so a page never runs
  // with an older script than the deployed version; cache is the offline fallback.
  if (isAppCode(requestUrl)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
    return;
  }

  // Everything else (fonts, icons, SheetJS, etc.): serve from cache first
  // for speed/offline use, and refresh the cache in the background.
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          // Cross-origin CDN requests (fonts, FontAwesome, SheetJS) come back
          // as opaque responses (status 0) since they aren't fetched in CORS
          // mode - still cache them so they're available offline.
          if (response && (response.status === 200 || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
