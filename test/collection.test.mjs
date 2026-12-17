// Collezione, riconoscimento del nome dalla foto (parte di confronto), "Genera" con budget e novità.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { mergeDaily } from '../src/lib/daily.js';
import { SearchEngine } from '../src/lib/search.js';
import { matchName, cleanOcr } from '../src/lib/scan.js';
import { parseList, SORTS, collectionValue, rowPrice, ownedByCard, itemKey } from '../src/lib/collection.js';
import { toText, toPlain, toMoxfieldCsv, toScryfallCsv } from '../src/lib/collexport.js';
import { parseCollector } from '../src/lib/collector.js';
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
await t('collezione: lista importata con edizioni, ordinamenti, valore, esportazioni', () => {
  const { list, missing } = parseList(eng, '4 Lightning Bolt\n1 Sol Ring (C21) 263 *F*\n2 Carta Inesistente\nDeck:');
  assert.deepEqual(missing, ['2 Carta Inesistente'], 'la riga non riconosciuta viene segnalata');
  assert.deepEqual(list.map((x) => [x.p.id, x.p.set, x.p.cn, x.p.foil, x.n]), [[C('Lightning Bolt').id, '', '', false, 4], [C('Sol Ring').id, 'c21', '263', true, 1]]);
  const now = Date.now();
  const rows = [
    { key: itemKey({ id: C('Lightning Bolt').id }), id: C('Lightning Bolt').id, pid: '', set: '', cn: '', lang: 'it', foil: false, qty: 4, eur: null, added: now, updated: now },
    { key: itemKey({ id: C('Sol Ring').id, pid: 'abc', foil: true }), id: C('Sol Ring').id, pid: 'abc', set: 'c21', cn: '263', lang: 'en', foil: true, qty: 1, eur: 2.5, added: now, updated: now },
    { key: 'cancellata', id: C('Shivan Dragon').id, pid: '', set: '', cn: '', lang: '', foil: false, qty: 0, eur: null, added: now, updated: now },
  ];
  const items = new Map(rows.map((r) => [r.key, r]));
  const v = collectionValue(eng, items);
  assert.equal(v.copies, 5); assert.equal(v.unique, 2, 'le righe cancellate non contano');
  assert.ok(Math.abs(v.eur - ((C('Lightning Bolt').eur ?? 0) * 4 + 2.5)) < 1e-9, 'edizione nota: prezzo dell\'edizione');
  assert.equal(rowPrice(rows[1], C('Sol Ring')), 2.5);
  assert.deepEqual([...ownedByCard(items)], [[C('Lightning Bolt').id, 4], [C('Sol Ring').id, 1]]);
  const view = rows.filter((r) => r.qty).map((r) => ({ ...r, card: eng.byId.get(r.id), name: eng.byId.get(r.id).n }));
  assert.deepEqual([...view].sort(SORTS.price_desc).map((r) => r.card.n), ['Sol Ring', 'Lightning Bolt']);
  assert.equal(toText(eng, items), '4 Lightning Bolt\n1 Sol Ring (C21) 263 *F*');
  assert.equal(toPlain(eng, items), '4 Lightning Bolt\n1 Sol Ring');
  const mox = toMoxfieldCsv(eng, items).split('\n');
  assert.equal(mox[0], 'Count,Tradelist Count,Name,Edition,Condition,Language,Foil,Tags,Last Modified,Collector Number,Alter,Proxy,Purchase Price');
  assert.equal(mox[1], '4,,Lightning Bolt,,,Italian,,,,,,,');
  assert.equal(mox[2], '1,,Sol Ring,c21,,English,foil,,,263,,,');
  const sf = toScryfallCsv(eng, items).split('\n');
  assert.equal(sf[0], 'Name,Set code,Collector number,Foil,Quantity,Language,Scryfall ID');
  assert.equal(sf[1], 'Lightning Bolt,,,,4,it,', 'carta italiana: niente Scryfall ID (sarebbe quello inglese)');
  assert.equal(sf[2], 'Sol Ring,c21,263,foil,1,en,abc');
});
await t('riga del collezionista: codice del set e numero confrontati con le stampe della carta', () => {
  const pr = (set, cn) => [`id-${set}-${cn}`, set, cn, 'c', '2020-01-01', 'n', 1, null, 1, null, 'x', 'i', '', 1];
  const prints = [pr('ons', '22'), pr('2x2', '117'), pr('m11', '149'), pr('m10', '146'), pr('sld', '8')];
  assert.equal(parseCollector('0117 C\n2X2 • EN', prints).match[0], 'id-2x2-117', 'formato dal 2023: numero e codice su due righe');
  assert.equal(parseCollector('149/249 C\nM11 • EN ✓ Christopher Rush', prints).match[0], 'id-m11-149', 'formato 2014-2022: numero/totale');
  assert.equal(parseCollector('ZZZ 117', prints), null, 'codice che non è un set della carta: ignorato');
  assert.equal(parseCollector('', prints), null);
  const twoInSet = [pr('sld', '8'), pr('sld', '9')];
  const r = parseCollector('SLD • EN', twoInSet);
  assert.equal(r.match, null, 'set con più stampe e numero illeggibile: non si sceglie da soli');
  assert.equal(r.options.length, 2);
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
