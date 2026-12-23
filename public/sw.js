// Service worker: guscio dell'app sempre disponibile offline + cache delle immagini già viste.
// Il database delle carte vive in IndexedDB (vedi src/lib/db.js), non qui.
const SHELL = 'pw-shell-v10';
const IMAGES = 'pw-img-v2';
const MAX_IMAGES = 1500;

// Una risposta reindirizzata non può servire una navigazione: la ricostruiamo pulita.
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

// All'installazione salva la pagina e tutti i file che carica (js/css con hash), così l'app parte anche offline.
// Le pagine sono due: l'app ('./') e il segnapunti da tavolo ('./segnapunti.html').
const PAGES = ['./', './segnapunti.html'];
async function precache() {
  const c = await caches.open(SHELL);
  const all = [];
  for (const page of PAGES) {
    try {
      const res = await fetch(page, { cache: 'no-cache' });
      if (!res.ok) continue;
      const html = await res.clone().text();
      await c.put(page, await clean(res));
      all.push(...[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u)));
    } catch {}
  }
  await c.addAll([...new Set(['./manifest.webmanifest', './icon.svg', './icon-192.png', './segnapunti.webmanifest', './segnapunti.svg', './segnapunti-192.png', ...all])]);
}
/** Chiave di cache della pagina richiesta (il segnapunti ha la sua, tutto il resto è l'app). */
const pageKey = (url) => (/\/segnapunti\.html$/.test(new URL(url).pathname) ? './segnapunti.html' : './');
self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, IMAGES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Tenere la cache sotto il limite costa (elenca tutte le immagini): lo si fa ogni 40 immagini nuove, non ogni volta.
let added = 0;
async function trim(cache) {
  if (++added % 40) return;
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_IMAGES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // immagini delle carte: prima la cache, poi la rete.
  // Un errore della cache (es. spazio pieno su iPhone) non deve mai impedire di vedere l'immagine.
  if (url.hostname === 'cards.scryfall.io') {
    e.respondWith((async () => {
      try {
        const c = await caches.open(IMAGES);
        const hit = await c.match(e.request.url, { ignoreVary: true });
        if (hit) return hit;
        // richiesta CORS: risposta leggibile e di dimensione reale (le risposte "opache" su Safari pesano ~7 MB l'una nella quota).
        // Se non arriva entro 5 secondi o fallisce, si lascia caricare l'immagine al browser come farebbe senza service worker.
        const res = await Promise.race([
          fetch(e.request.url, { mode: 'cors', credentials: 'omit' }),
          new Promise((_, no) => setTimeout(() => no(new Error('lento')), 5000)),
        ]);
        if (!res.ok) return fetch(e.request);
        const copy = res.clone();
        e.waitUntil(c.put(e.request.url, copy).then(() => trim(c)).catch(() => {}));
        return res;
      } catch {
        return fetch(e.request);
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/data/')) return; // i dati passano da IndexedDB

  // pagine: prima la rete (per gli aggiornamenti), poi la cache
  if (e.request.mode === 'navigate') {
    // cache: 'no-cache' = chiede sempre al server se la pagina è cambiata (niente codice vecchio con dati nuovi)
    e.respondWith(fetch(new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
      const key = pageKey(e.request.url);
      const path = new URL(res.url).pathname;
      if (res.ok && (path === new URL(self.registration.scope).pathname || (key !== './' && /\/segnapunti\.html$/.test(path)))) {
        const copy = res.clone();
        caches.open(SHELL).then(async (c) => c.put(key, await clean(copy)));
      }
      return res;
    }).catch(() => caches.match(pageKey(e.request.url), { ignoreVary: true })));
    return;
  }
  // file dell'app (js/css con hash nel nome): cache, poi rete
  e.respondWith(caches.match(e.request, { ignoreVary: true, ignoreSearch: false }).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
