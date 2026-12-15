// Dati di EDHREC (edhrec.com): carte più giocate con un comandante, divise per bracket, e mazzo medio.
// Si scaricano solo quando servono, direttamente dal sito di EDHREC, e si tengono in memoria per la sessione.
import { nameIndex, newDeck } from './decks.js';

const BASE = 'https://json.edhrec.com/pages';
// Bracket ufficiali di Commander (1-5). '' = tutti i mazzi.
export const BRACKETS = [
  { id: '', n: 0 },
  { id: 'exhibition', n: 1 },
  { id: 'core', n: 2 },
  { id: 'upgraded', n: 3 },
  { id: 'optimized', n: 4 },
  { id: 'cedh', n: 5 },
];

/** Nome della carta -> indirizzo EDHREC ("Urza, Lord High Artificer" -> "urza-lord-high-artificer"). */
export function edhrecSlug(name) {
  const front = String(name).split(' // ')[0];
  return front.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['’`,.!?:"()]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
/** Pagina del comandante sul sito (per il link "apri su EDHREC"). */
export const edhrecUrl = (name, bracket = '') => `https://edhrec.com/commanders/${edhrecSlug(name)}${bracket ? `/${bracket}` : ''}`;

const cache = new Map();
async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`EDHREC ${r.status}`); return r.json(); });
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  return p;
}
const slugFor = (commander) => edhrecSlug(commander.faces?.[0]?.n || commander.n);

/**
 * Carte consigliate per un comandante in un bracket.
 * @returns {{lists: {header:string, items:{card:object, inclusion:number, synergy:number, decks:number}[]}[], decks:number, bracketCounts:object}}
 */
export async function commanderRecs(engine, commander, bracket = '') {
  const j = await getJson(`${BASE}/commanders/${slugFor(commander)}${bracket ? `/${bracket}` : ''}.json`);
  const idx = nameIndex(engine);
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  const lists = [];
  for (const l of j.container?.json_dict?.cardlists || []) {
    const items = [];
    for (const v of l.cardviews || []) {
      const id = idx.get(norm(v.name));
      const card = id && engine.byId.get(id);
      if (!card) continue;
      items.push({
        card,
        decks: v.num_decks || 0,
        inclusion: v.potential_decks ? v.num_decks / v.potential_decks : 0,
        synergy: v.synergy || 0,
      });
    }
    if (items.length) lists.push({ header: l.header, tag: l.tag || l.header, items });
  }
  const total = j.container?.json_dict?.card?.num_decks ?? j.num_decks_avg ?? null;
  return { lists, decks: total, bracketCounts: j.bracket_counts || {} };
}

/** Mazzo medio di EDHREC per un comandante e un bracket, già trasformato in un mazzo di Redwyrm. */
export async function averageDeck(engine, commander, bracket = '', name) {
  const j = await getJson(`${BASE}/average-decks/${slugFor(commander)}${bracket ? `/${bracket}` : ''}.json`);
  const idx = nameIndex(engine);
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  const deck = newDeck(name || commander.n, 'commander');
  deck.commander = [commander.id];
  const missing = [];
  const groups = j.deck?.cards || {};
  for (const list of Object.values(groups)) {
    for (const [nm, q] of list) {
      const id = idx.get(norm(nm));
      if (!id) { missing.push(nm); continue; }
      if (id === commander.id) continue;
      deck.cards[id] = (deck.cards[id] || 0) + (q || 1);
    }
  }
  if (!Object.keys(deck.cards).length) throw new Error('EDHREC: mazzo vuoto');
  return { deck, missing };
}
