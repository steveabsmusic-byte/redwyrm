import { preferredPrint } from './art.js';
// Mazzi: archivio sul dispositivo, importazione/esportazione testo, link di condivisione.
const DB = 'redwyrm-decks';
const STORE = 'decks';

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
export const listDecks = async () => ((await run('readonly', (s) => s.getAll())) || []).sort((a, b) => (b.updated || 0) - (a.updated || 0));
export const saveDeck = (d) => run('readwrite', (s) => s.put({ ...d, updated: Date.now() }));
export const deleteDeck = (id) => run('readwrite', (s) => s.delete(id));

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
export function newDeck(name = 'Nuovo mazzo', format = 'commander') {
  return { id: uid(), name, format, commander: [], cards: {}, updated: Date.now() };
}

// ---------- quantità ----------
export const deckCount = (d) => d.commander.length + Object.values(d.cards).reduce((s, q) => s + q, 0);
export function setQty(d, id, q) {
  const cards = { ...d.cards };
  if (q > 0) cards[id] = q; else delete cards[id];
  return { ...d, cards };
}
export const addCard = (d, id, n = 1) => setQty(d, id, (d.cards[id] || 0) + n);

// ---------- nomi -> carte ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
export function nameIndex(engine) {
  if (engine._nameIdx) return engine._nameIdx;
  const m = new Map();
  for (const c of engine.cards) {
    m.set(norm(c.n), c.id);
    if (c.faces) {
      m.set(norm(c.faces[0].n), c.id);
      m.set(norm(c.faces.map((f) => f.n).join(' // ')), c.id);
      m.set(norm(c.faces.map((f) => f.n).join(' / ')), c.id);
    }
    for (const ln of c._lnRaw || []) if (!m.has(norm(ln))) m.set(norm(ln), c.id);
  }
  engine._nameIdx = m;
  return m;
}

/**
 * Legge una lista testuale (Moxfield, MTG Arena, Archidekt, "1x Nome", "1 Nome (SET) 123").
 * Le sezioni "Commander"/"Comandante" vanno nel comandante, "Sideboard"/"Maybeboard" sono ignorate.
 */
export function importText(engine, text, base = newDeck('Mazzo importato')) {
  const idx = nameIndex(engine);
  let deck = { ...base, commander: [...base.commander], cards: { ...base.cards } };
  let section = 'deck';
  const missing = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const head = norm(line.replace(/[:\-]+$/, ''));
    if (/^(commander|comandante|commandant|comandantes?|kommandeur|統率者)$/.test(head)) { section = 'cmd'; continue; }
    if (/^(deck|mazzo|mainboard|main|companion|compagno)$/.test(head)) { section = 'deck'; continue; }
    if (/^(sideboard|maybeboard|considering|tokens?|riserva)$/.test(head)) { section = 'skip'; continue; }
    if (section === 'skip') continue;
    const m = line.match(/^(\d+)\s*x?\s+(.+?)$/i);
    let qty = 1, name = line;
    if (m) { qty = Number(m[1]); name = m[2]; }
    name = name
      .replace(/\s+\*[A-Z]+\*\s*$/i, '') // *F* foil
      .replace(/\s+\[[^\]]*\]\s*$/, '') // [categoria]
      .replace(/\s+\([A-Z0-9]{2,6}\)(\s+[\w★-]+)?\s*$/i, '') // (SET) 123
      .replace(/\s+#\S+$/, '')
      .trim();
    const id = idx.get(norm(name));
    if (!id) { missing.push(`${qty} ${name}`); continue; }
    if (section === 'cmd') { if (!deck.commander.includes(id)) deck.commander.push(id); }
    else deck = addCard(deck, id, qty);
  }
  // in Commander, se il comandante non era indicato e la prima carta è leggendaria, non indoviniamo: resta vuoto
  return { deck, missing };
}

/** Esporta nel formato più diffuso (MTG Arena / Moxfield). */
export function exportText(engine, deck) {
  // con la versione scelta dall'utente: "1 Nome (SET) 123", formato letto da Arena, Moxfield e Archidekt
  const name = (id) => { const n = engine.byId.get(id)?.n || id; const p = preferredPrint(id); return p?.set ? `${n} (${p.set.toUpperCase()}) ${p.cn}` : n; };
  const lines = [];
  if (deck.commander.length) {
    lines.push('Commander');
    for (const id of deck.commander) lines.push(`1 ${name(id)}`);
    lines.push('', 'Deck');
  }
  const rows = Object.entries(deck.cards).map(([id, q]) => [name(id), q]).sort((a, b) => a[0].localeCompare(b[0]));
  for (const [n, q] of rows) lines.push(`${q} ${n}`);
  return lines.join('\n');
}

// ---------- link di condivisione (nessun server: il mazzo viaggia nel link) ----------
const short = (id) => id.replace(/-/g, '').slice(0, 10);
const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
export function shareCode(deck) {
  const body = [deck.name.replace(/[|;]/g, ' '), deck.format, deck.commander.map(short).join(','), Object.entries(deck.cards).map(([id, q]) => (q > 1 ? `${short(id)}*${q}` : short(id))).join(',')].join('|');
  return b64(body);
}
export function fromShareCode(engine, code) {
  const [name, format, cmd, list] = unb64(code).split('|');
  const byShort = new Map(engine.cards.map((c) => [short(c.id), c.id]));
  const deck = newDeck(name || 'Mazzo condiviso', format || 'commander');
  deck.commander = (cmd ? cmd.split(',') : []).map((s) => byShort.get(s)).filter(Boolean);
  for (const part of list ? list.split(',') : []) {
    const [s, q] = part.split('*');
    const id = byShort.get(s);
    if (id) deck.cards[id] = Number(q || 1);
  }
  return deck;
}
