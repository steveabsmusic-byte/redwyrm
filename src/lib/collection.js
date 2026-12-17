// Collezione personale, salvata sul dispositivo (IndexedDB) e, se hai un account, anche nel cloud (vedi collsync.js).
// Una riga per "copia uguale": stessa carta, stessa edizione (stampa), stessa lingua, foil o no.
// { key, id (oracle_id), pid (id della stampa Scryfall, '' se l'edizione non è nota), set, cn, lang, foil, qty, eur, added, updated }
// Le righe con qty 0 restano come "cancellate" finché il cloud non le ha viste (così una cancellazione non torna indietro).
import { nameIndex } from './decks.js';

const DB = 'redwyrm-collection';
const STORE = 'items';

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = (ev) => {
      const db = r.result;
      const items = db.objectStoreNames.contains(STORE) ? r.transaction.objectStore(STORE) : db.createObjectStore(STORE, { keyPath: 'key' });
      // versione 1: una riga per carta senza edizione → righe con edizione "non nota"
      if (ev.oldVersion === 1 && db.objectStoreNames.contains('cards')) {
        const old = r.transaction.objectStore('cards').getAll();
        old.onsuccess = () => {
          const now = Date.now();
          for (const o of old.result || []) {
            const foil = Math.min(o.qty, o.foil || 0);
            if (o.qty - foil > 0) items.put(makeRow({ id: o.id, foil: false }, o.qty - foil, o.added || now, now));
            if (foil > 0) items.put(makeRow({ id: o.id, foil: true }, foil, o.added || now, now));
          }
          db.deleteObjectStore('cards');
        };
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export const itemKey = ({ id, pid = '', lang = '', foil = false }) => `${id}|${pid || ''}|${lang || ''}|${foil ? 1 : 0}`;
function makeRow(p, qty, added, updated) {
  return { key: itemKey(p), id: p.id, pid: p.pid || '', set: p.set || '', cn: p.cn || '', lang: p.lang || '', foil: !!p.foil, qty, eur: p.eur ?? null, added, updated };
}

/** Tutte le righe (anche quelle cancellate, qty 0): Map key -> riga. */
export async function loadItems() {
  const rows = (await run('readonly', (s) => s.getAll())) || [];
  return new Map(rows.map((r) => [r.key, r]));
}
/** Aggiunge (o toglie, n < 0) copie di una carta in una certa edizione. Ritorna le copie di quella carta in collezione. */
export async function addItem(p, n = 1) {
  const db = await open();
  const key = itemKey(p);
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const g = s.get(key);
    g.onsuccess = () => {
      const old = g.result;
      const now = Date.now();
      const qty = Math.max(0, (old?.qty || 0) + n);
      s.put({ ...(old || makeRow(p, 0, now, now)), ...(p.eur != null ? { eur: p.eur } : {}), qty, added: old?.qty ? old.added : now, updated: now });
    };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Imposta la quantità di una riga (0 = cancellata). */
export async function setItemQty(key, qty) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const g = s.get(key);
    g.onsuccess = () => { if (g.result) s.put({ ...g.result, qty: Math.max(0, qty), updated: Date.now() }); };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Sposta le copie di una riga su un'altra edizione (correzione). */
export async function changeEdition(key, p) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const g = s.get(key);
    g.onsuccess = () => {
      const old = g.result;
      if (!old?.qty) return;
      const now = Date.now();
      const target = { ...p, id: old.id, foil: p.foil ?? old.foil, lang: p.lang ?? old.lang };
      const nk = itemKey(target);
      if (nk === key) return;
      s.put({ ...old, qty: 0, updated: now });
      const g2 = s.get(nk);
      g2.onsuccess = () => {
        const cur = g2.result;
        s.put({ ...(cur || makeRow(target, 0, old.added, now)), ...(target.eur != null ? { eur: target.eur } : {}), qty: (cur?.qty || 0) + old.qty, updated: now });
      };
    };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Aggiunge molte righe in una transazione: [{ p, n }]. */
export async function addMany(list) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const now = Date.now();
    for (const { p, n } of list) {
      const g = s.get(itemKey(p));
      g.onsuccess = () => {
        const old = g.result;
        s.put({ ...(old || makeRow(p, 0, now, now)), qty: (old?.qty || 0) + n, added: old?.qty ? old.added : now, updated: now });
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Scrive righe arrivate dal cloud (già confrontate per data). */
export async function putRows(rows) {
  if (!rows.length) return;
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    for (const r of rows) s.put(r);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Svuota: ogni riga diventa "cancellata" (così la cancellazione arriva anche al cloud). */
export async function clearCollection() {
  const all = await loadItems();
  const now = Date.now();
  await putRows([...all.values()].filter((r) => r.qty > 0).map((r) => ({ ...r, qty: 0, updated: now })));
}

// ---------- liste di testo ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
/**
 * Lista di testo -> righe da aggiungere. Riconosce "4 Lightning Bolt", "1x Nome", "1 Nome (SET) 123", "*F*" per le foil.
 * Il codice del set e il numero (se presenti) vengono tenuti come edizione. @returns {{ list: {p, n}[], missing: string[] }}
 */
export function parseList(engine, text) {
  const idx = nameIndex(engine);
  const list = [];
  const missing = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#') || /:$/.test(line)) continue;
    const m = line.match(/^(\d+)\s*x?\s+(.+?)$/i);
    let qty = 1, rest = line;
    if (m) { qty = Number(m[1]); rest = m[2]; }
    const foil = /\s\*[FE]\*\s*$/i.test(rest);
    rest = rest.replace(/\s+\*[A-Z]+\*\s*$/i, '').replace(/\s+\[[^\]]*\]\s*$/, '').replace(/\s+#\S+$/, '').trim();
    let set = '', cn = '';
    const sm = rest.match(/\s+\(([A-Z0-9]{2,6})\)(?:\s+([\w★-]+))?\s*$/i);
    if (sm) { set = sm[1].toLowerCase(); cn = sm[2] || ''; rest = rest.slice(0, sm.index).trim(); }
    const id = idx.get(norm(rest));
    if (!id) { missing.push(line); continue; }
    list.push({ p: { id, set, cn, foil }, n: qty });
  }
  return { list, missing };
}

// ---------- vista ----------
const RARITY = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 4 };
const COLOR_ORDER = 'WUBRG';
const colorKey = (c) => (c.c?.length > 1 ? 6 : c.c?.length === 1 ? COLOR_ORDER.indexOf(c.c[0]) : /\bLand\b/.test(c.tl || '') ? 7 : 5);
/** Prezzo di una riga: quello dell'edizione (salvato quando è stata scelta), altrimenti il più basso della carta. */
export const rowPrice = (r, card) => r.eur ?? card?.eur ?? null;
export const SORTS = {
  price_desc: (a, b) => (rowPrice(b, b.card) ?? -1) - (rowPrice(a, a.card) ?? -1),
  price_asc: (a, b) => (rowPrice(a, a.card) ?? 1e9) - (rowPrice(b, b.card) ?? 1e9),
  value_desc: (a, b) => (rowPrice(b, b.card) ?? 0) * b.qty - (rowPrice(a, a.card) ?? 0) * a.qty,
  rarity: (a, b) => (RARITY[b.card.r] ?? -1) - (RARITY[a.card.r] ?? -1) || a.card.n.localeCompare(b.card.n),
  name: (a, b) => a.name.localeCompare(b.name) || a.set.localeCompare(b.set),
  set: (a, b) => (a.set || '~').localeCompare(b.set || '~') || (parseInt(a.cn, 10) || 0) - (parseInt(b.cn, 10) || 0) || a.name.localeCompare(b.name),
  color: (a, b) => colorKey(a.card) - colorKey(b.card) || a.card.mv - b.card.mv || a.card.n.localeCompare(b.card.n),
  mv: (a, b) => a.card.mv - b.card.mv || a.card.n.localeCompare(b.card.n),
  qty: (a, b) => b.qty - a.qty || a.card.n.localeCompare(b.card.n),
  added: (a, b) => (b.added || 0) - (a.added || 0),
};
/** Totali: carte diverse, copie, valore (prezzo dell'edizione o, se non nota, il più basso). */
export function collectionValue(engine, items) {
  let eur = 0, missing = 0, copies = 0;
  const unique = new Set();
  for (const r of items.values()) {
    if (!r.qty) continue;
    const c = engine.byId.get(r.id);
    copies += r.qty;
    unique.add(r.id);
    const p = rowPrice(r, c);
    if (p != null) eur += p * r.qty; else missing++;
  }
  return { eur, missing, copies, unique: unique.size };
}
/** Copie possedute per carta (tutte le edizioni): Map oracle_id -> copie. */
export function ownedByCard(items) {
  const m = new Map();
  for (const r of items.values()) if (r.qty) m.set(r.id, (m.get(r.id) || 0) + r.qty);
  return m;
}
