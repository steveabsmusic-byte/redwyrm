// Collezione, riconoscimento del nome dalla foto (parte di confronto), "Genera" con budget e novità.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { mergeDaily } from '../src/lib/daily.js';
import { SearchEngine } from '../src/lib/search.js';
import { matchName, cleanOcr } from '../src/lib/scan.js';
import { parseList, exportList, SORTS, collectionValue } from '../src/lib/collection.js';
import { buildForCommander, withinBudget } from '../src/lib/budgetbuild.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
const eng = new SearchEngine({ cards: mergeDaily(load('cards.json'), load('daily.json')), dict: load('dict.json'), lnames: load('lnames.json') });
let pass = 0; const t = (l, f) => Promise.resolve(f()).then(() => { pass++; console.log('ok', l); });
const C = (n) => eng.cards.find((c) => c.n === n);

await t('nome letto con errori di lettura → carta giusta', () => {
  assert.equal(matchName(eng, 'Lightnmg Bo1t')[0].card.n, 'Lightning Bolt');
  assert.equal(matchName(eng, 'Sol Rlng ee')[0].card.n, 'Sol Ring');
  assert.equal(matchName(eng, 'Fulmlne')[0].card.n, 'Lightning Bolt', 'anche dal nome italiano');
  assert.equal(matchName(eng, 'Hel1od, Sun Crowncd 0O')[0].card.n, 'Heliod, Sun-Crowned');
  assert.equal(cleanOcr('Lightning Bolt ee\n@'), 'lightning bolt', 'simboli di mana tolti');
  assert.deepEqual(matchName(eng, 'xq'), [], 'testo troppo corto: nessuna proposta');
  assert.ok((matchName(eng, 'Completely Different Words')[0]?.score ?? 0) < 0.75, 'testo estraneo: lettura incerta');
});
await t('collezione: lista importata, ordinamenti, valore', () => {
  const { counts, missing } = parseList(eng, '4 Lightning Bolt\n1 Sol Ring\n2 Carta Inesistente');
  assert.equal(counts[C('Lightning Bolt').id], 4); assert.equal(counts[C('Sol Ring').id], 1); assert.deepEqual(missing, ['2 Carta Inesistente'], 'la riga non riconosciuta viene segnalata');
  const coll = new Map(Object.entries(counts).map(([id, qty]) => [id, { id, qty, foil: 0, added: qty }]));
  const rows = [...coll.values()].map((r) => ({ ...r, card: eng.byId.get(r.id), name: eng.byId.get(r.id).n }));
  const exp = (s) => [...rows].sort(SORTS[s]).map((r) => r.card.n);
  assert.deepEqual(exp('name'), ['Lightning Bolt', 'Sol Ring']);
  assert.deepEqual(exp('qty'), ['Lightning Bolt', 'Sol Ring']);
  const v = collectionValue(eng, coll);
  assert.equal(v.copies, 5); assert.equal(v.unique, 2);
  const expected = (C('Lightning Bolt').eur ?? 0) * 4 + (C('Sol Ring').eur ?? 0);
  assert.ok(Math.abs(v.eur - expected) < 1e-9);
  assert.equal(exportList(eng, coll), '4 Lightning Bolt\n1 Sol Ring');
});

// ---------- Genera con budget: risposte di EDHREC finte con la struttura vera (deck.cards e container.json_dict.cardlists)
const set = (n, eur) => { C(n).eur = eur; };
set('Shivan Dragon', 30); set('Utvara Hellkite', 5); set('Lightning Bolt', 1); set('Stoke the Flames', 0.5); set('Sol Ring', 2);
const lath = C('Lathliss, Dragon Queen');
const cv = (name, n, pot = 1000, syn = 0) => ({ name, num_decks: n, potential_decks: pot, synergy: syn });
globalThis.fetch = async (url) => ({
  ok: true,
  json: async () => (/average-decks/.test(url)
    ? { deck: { cards: { Creature: [['Shivan Dragon', 1]], Instant: [['Lightning Bolt', 1]], Artifact: [['Sol Ring', 1]], Land: [['Mountain', 30]] } } }
    : { container: { json_dict: { cardlists: [
      { header: 'New Cards', tag: 'newcards', cardviews: [cv('Stoke the Flames', 300)] },
      { header: 'Creatures', tag: 'creatures', cardviews: [cv('Shivan Dragon', 800), cv('Utvara Hellkite', 500)] },
      { header: 'Instants', tag: 'instants', cardviews: [cv('Lightning Bolt', 100)] },
      { header: 'Mana Artifacts', tag: 'manaartifacts', cardviews: [cv('Sol Ring', 950)] },
    ] } } }),
});
await t('Genera: carta oltre il limite sostituita con la più giocata dello stesso tipo; novità molto usate', async () => {
  const r = await buildForCommander(eng, lath, { maxCard: 10, includeNew: true });
  const has = (n) => !!r.deck.cards[C(n).id];
  assert.ok(!has('Shivan Dragon') && has('Utvara Hellkite'), 'drago da 30 € → drago da 5 € giocato nel 50% dei mazzi');
  assert.ok(has('Stoke the Flames') && !has('Lightning Bolt'), 'novità al 30% al posto dell\'istantaneo meno giocato (10%)');
  assert.ok(has('Sol Ring')); assert.equal(r.deck.cards[C('Mountain').id], 30, 'terre base intatte');
  assert.equal(r.swaps, 1); assert.equal(r.newAdded, 1); assert.equal(r.overCards, 0);
});
await t('Genera senza limiti: il mazzo medio resta com\'è', async () => {
  const r = await buildForCommander(eng, lath, {});
  assert.ok(r.deck.cards[C('Shivan Dragon').id] && r.deck.cards[C('Lightning Bolt').id]);
  assert.equal(r.swaps, 0); assert.equal(r.newAdded, 0);
});
await t('Genera con limite totale e carte possedute (contano zero)', async () => {
  set('Mountain', 0.1);
  const r = await buildForCommander(eng, lath, { maxTotal: 12 });
  assert.ok(r.deck.cards[C('Utvara Hellkite').id], 'per stare nei 12 € il drago caro viene sostituito');
  assert.ok(r.total <= 12 && r.over === 0, `totale ${r.total}`); // 5 + 1 + 2 + 30 × 0,10
  const owned = new Map([[C('Shivan Dragon').id, { qty: 1 }]]);
  const r2 = await buildForCommander(eng, lath, { maxCard: 10, owned });
  assert.ok(r2.deck.cards[C('Shivan Dragon').id], 'lo possiedi già: resta');
  assert.ok(withinBudget(C('Shivan Dragon'), { card: 10, preferOwned: true }, owned));
  assert.ok(!withinBudget(C('Shivan Dragon'), { card: 10, preferOwned: false }, owned));
});
console.log(`\n${pass} test superati`);
