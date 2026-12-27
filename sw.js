// Bei jeder Änderung an der App die Version erhöhen.
const VERSION = '13';
const APP = 'technikanalyse-app-' + VERSION;

const DATEIEN = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/zustand.js', 'js/ui.js', 'js/speicher.js', 'js/mp4zeiten.js', 'js/mp4schreiben.js',
  'js/logik.js', 'js/zeichnen.js', 'js/leiste.js', 'js/film.js', 'js/video.js', 'js/video-ansicht.js', 'js/reihe.js',
  'js/vergleich.js', 'js/listen.js', 'js/export.js', 'js/sicherung.js', 'js/sicherungsdatei.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(APP);
    await c.addAll(DATEIEN.map(u => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('technikanalyse-') && k !== APP) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// Erst Zwischenspeicher: startet auch bei schlechtem Netz in der Halle sofort und mischt nie zwei Versionen.
// Updates kommen über VERSION und gelten ab dem nächsten Öffnen.
async function eigene(anfrage) {
  const c = await caches.open(APP);
  return await c.match(anfrage, { ignoreSearch: true })
    || (anfrage.mode === 'navigate' ? await c.match('index.html') : null)
    || fetch(anfrage);
}

// Galerie -> Teilen -> Technikanalyse: Videos ablegen (gelesen in js/speicher.js), dann die App öffnen
async function geteilt(anfrage) {
  const ziel = self.registration.scope + '?geteilt';
  try {
    const dateien = (await anfrage.formData()).getAll('videos').filter(d => d instanceof File && d.size);
    if (!dateien.length) throw new Error('Keine Datei');
    const d = await new Promise((ok, fehler) => {
      const r = indexedDB.open('technikanalyse-geteilt', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('dateien', { autoIncrement: true });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fehler(r.error);
    });
    try {
      await new Promise((ok, fehler) => {
        const t = d.transaction('dateien', 'readwrite');
        for (const datei of dateien) t.objectStore('dateien').add(datei);
        t.oncomplete = ok;
        t.onabort = () => fehler(t.error);
      });
    } finally {
      d.close();
    }
    return Response.redirect(ziel, 303);
  } catch {
    return Response.redirect(ziel + '=fehler', 303);
  }
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method === 'POST' && r.url === self.registration.scope + 'teilen') return e.respondWith(geteilt(r));
  if (r.method !== 'GET') return;
  if (r.url.startsWith(self.registration.scope)) e.respondWith(eigene(r));
});
