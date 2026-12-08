// Service worker: guscio dell'app sempre disponibile offline + cache delle immagini già viste.
// Il database delle carte vive in IndexedDB (vedi src/lib/db.js), non qui.
const SHELL = 'pw-shell-v5';
const IMAGES = 'pw-img-v1';
const MAX_IMAGES = 1500;

// Una risposta reindirizzata non può servire una navigazione: la ricostruiamo pulita.
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

// All'installazione salva la pagina e tutti i file che carica (js/css con hash), così l'app parte anche offline.
async function precache() {
  const c = await caches.open(SHELL);
  const res = await fetch('./', { cache: 'no-cache' });
  const html = await res.clone().text();
  await c.put('./', await clean(res));
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u));
  await c.addAll([...new Set(['./manifest.webmanifest', './icon.svg', './icon-192.png', ...assets])]);
}
self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, IMAGES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_IMAGES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // immagini delle carte: prima la cache, poi la rete
  if (url.hostname === 'cards.scryfall.io') {
    e.respondWith(caches.open(IMAGES).then(async (c) => {
      const hit = await c.match(e.request, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') { await c.put(e.request, res.clone()); trim(c); }
      return res;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/data/')) return; // i dati passano da IndexedDB

  // pagine: prima la rete (per gli aggiornamenti), poi la cache
  if (e.request.mode === 'navigate') {
    // cache: 'no-cache' = chiede sempre al server se la pagina è cambiata (niente codice vecchio con dati nuovi)
    e.respondWith(fetch(new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
      if (res.ok && new URL(res.url).pathname === new URL(self.registration.scope).pathname) {
        const copy = res.clone();
        caches.open(SHELL).then(async (c) => c.put('./', await clean(copy)));
      }
      return res;
    }).catch(() => caches.match('./', { ignoreVary: true })));
    return;
  }
  // file dell'app (js/css con hash nel nome): cache, poi rete
  e.respondWith(caches.match(e.request, { ignoreVary: true, ignoreSearch: false }).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
