// Collezione personale: le carte che possiedi, salvate solo su questo dispositivo (IndexedDB).
// Una riga per carta (oracle_id): { id, qty, foil, added }. "foil" conta quante delle copie sono foil.
import { importText } from './decks.js';

const DB = 'redwyrm-collection';
const STORE = 'cards';

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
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

/** Tutta la collezione come Map id -> riga. */
export async function loadCollection() {
  const rows = (await run('readonly', (s) => s.getAll())) || [];
  return new Map(rows.map((r) => [r.id, r]));
}
/** Imposta la quantità posseduta (0 = togli dalla collezione). */
export async function setOwned(id, qty, foil) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const g = s.get(id);
    g.onsuccess = () => {
      const old = g.result;
      if (qty <= 0) s.delete(id);
      else s.put({ id, qty, foil: Math.min(qty, foil ?? old?.foil ?? 0), added: old?.added || Date.now() });
    };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
/** Aggiunge copie (anche foil). Ritorna la nuova quantità. */
export async function addOwned(id, n = 1, foil = false) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    const g = s.get(id);
    let q = 0;
    g.onsuccess = () => {
      const old = g.result;
      q = Math.max(0, (old?.qty || 0) + n);
      if (q <= 0) s.delete(id);
      else s.put({ id, qty: q, foil: Math.min(q, (old?.foil || 0) + (foil && n > 0 ? n : 0)), added: old?.added || Date.now() });
    };
    t.oncomplete = () => resolve(q);
    t.onerror = () => reject(t.error);
  });
}
/** Aggiunge molte carte in una sola transazione: { id: quantità }. */
export async function addMany(counts) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const s = t.objectStore(STORE);
    for (const [id, n] of Object.entries(counts)) {
      const g = s.get(id);
      g.onsuccess = () => {
        const old = g.result;
        s.put({ id, qty: (old?.qty || 0) + n, foil: old?.foil || 0, added: old?.added || Date.now() });
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
export const clearCollection = () => run('readwrite', (s) => s.clear());

/** Lista di testo (stesso formato dei mazzi: "4 Lightning Bolt", Moxfield, Arena...) -> { counts, missing }. */
export function parseList(engine, text) {
  const { deck, missing } = importText(engine, text);
  const counts = { ...deck.cards };
  for (const id of deck.commander) counts[id] = (counts[id] || 0) + 1;
  return { counts, missing };
}
/** Esporta la collezione come lista di testo (una riga per carta, nome inglese). */
export function exportList(engine, coll) {
  const out = [];
  for (const r of coll.values()) {
    const c = engine.byId.get(r.id);
    if (c) out.push(`${r.qty} ${c.n}`);
  }
  return out.sort((a, b) => a.replace(/^\d+ /, '').localeCompare(b.replace(/^\d+ /, ''))).join('\n');
}

const RARITY = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 4 };
const COLOR_ORDER = 'WUBRG';
const colorKey = (c) => (c.c?.length > 1 ? 6 : c.c?.length === 1 ? COLOR_ORDER.indexOf(c.c[0]) : /\bLand\b/.test(c.tl || '') ? 7 : 5);
/** Ordinamenti della collezione. */
export const SORTS = {
  price_desc: (a, b) => (b.card.eur ?? -1) - (a.card.eur ?? -1),
  price_asc: (a, b) => (a.card.eur ?? 1e9) - (b.card.eur ?? 1e9),
  value_desc: (a, b) => (b.card.eur ?? 0) * b.qty - (a.card.eur ?? 0) * a.qty,
  rarity: (a, b) => (RARITY[b.card.r] ?? -1) - (RARITY[a.card.r] ?? -1) || a.card.n.localeCompare(b.card.n),
  name: (a, b) => a.name.localeCompare(b.name),
  color: (a, b) => colorKey(a.card) - colorKey(b.card) || a.card.mv - b.card.mv || a.card.n.localeCompare(b.card.n),
  mv: (a, b) => a.card.mv - b.card.mv || a.card.n.localeCompare(b.card.n),
  qty: (a, b) => b.qty - a.qty || a.card.n.localeCompare(b.card.n),
  added: (a, b) => (b.added || 0) - (a.added || 0),
};
/** Valore della collezione (prezzo minimo per copia, in euro) e carte senza prezzo. */
export function collectionValue(engine, coll) {
  let eur = 0, missing = 0, copies = 0;
  for (const r of coll.values()) {
    const c = engine.byId.get(r.id);
    copies += r.qty;
    if (c?.eur != null) eur += c.eur * r.qty; else missing++;
  }
  return { eur, missing, copies, unique: coll.size };
}
