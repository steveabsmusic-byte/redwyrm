import { mergeDaily } from '../src/lib/daily.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/lib/search.js';
import { Assistant } from '../src/lib/assistant.js';
import { importText, exportText, shareCode, fromShareCode, newDeck, deckCount } from '../src/lib/decks.js';
import { validate, deckStats, hyper, hyperRange } from '../src/lib/deckstats.js';
import { generateDeck } from '../src/lib/autobuild.js';
import * as P from '../src/lib/playtest.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
globalThis.btoa ??= (s) => Buffer.from(s, 'binary').toString('base64');
globalThis.atob ??= (s) => Buffer.from(s, 'base64').toString('binary');
const eng = new SearchEngine({ cards: mergeDaily(load('cards.json'), load('daily.json')), dict: load('dict.json'), lnames: load('lnames.json') });
const a = new Assistant(eng, load('combos.json'));
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
const id = (n) => eng.cards.find((c) => c.n === n).id;

t('ipergeometrica: valori noti', () => {
  // 17 terre su 40, 7 carte: P(0 terre) ≈ 0,0123 (calcolo indipendente)
  const exact = [...Array(7)].reduce((p, _, i) => p * (23 - i) / (40 - i), 1);
  assert.ok(Math.abs(hyper(40, 17, 7, 0) - exact) < 1e-12);
  assert.ok(Math.abs(hyperRange(60, 24, 7, 0, 7) - 1) < 1e-9);
});
t('import: Arena/Moxfield, nomi italiani, sezioni, set e foil', () => {
  const { deck, missing } = importText(eng, 'Commander\n1 Heliod, Sun-Crowned\n\nDeck\n1x Walking Ballista (MH2) 210 *F*\n2 Fulmine\n1 Carta Inventata\nSideboard\n1 Counterspell');
  assert.deepEqual(deck.commander, [id('Heliod, Sun-Crowned')]);
  assert.equal(deck.cards[id('Walking Ballista')], 1);
  assert.equal(deck.cards[id('Lightning Bolt')], 2);
  assert.ok(!deck.cards[id('Counterspell')], 'sideboard ignorato');
  assert.deepEqual(missing, ['1 Carta Inventata']);
});
t('export -> import restituisce lo stesso mazzo', () => {
  const d = { ...newDeck('x', 'commander'), commander: [id('Heliod, Sun-Crowned')], cards: { [id('Walking Ballista')]: 1, [id('Hardened Scales')]: 1 } };
  const back = importText(eng, exportText(eng, d), newDeck('y', 'commander')).deck;
  assert.deepEqual(back.commander, d.commander);
  assert.deepEqual(back.cards, d.cards);
});
t('link di condivisione: andata e ritorno', () => {
  const d = { ...newDeck('Il mio | mazzo', 'modern'), cards: { [id('Lightning Bolt')]: 4, [id('Counterspell')]: 2 } };
  const back = fromShareCode(eng, shareCode(d));
  assert.equal(back.format, 'modern');
  assert.deepEqual(back.cards, d.cards);
});
t('controllo Commander: dimensione, identità, singleton, legalità', () => {
  const d = { ...newDeck('x', 'commander'), commander: [id('Heliod, Sun-Crowned')], cards: { [id('Lightning Bolt')]: 2, [id('Walking Ballista')]: 1 } };
  const codes = validate(eng, d).map((i) => i.code);
  assert.ok(codes.includes('size_exact'));
  assert.ok(codes.includes('identity'), 'Fulmine è rosso, Heliod bianco');
  assert.ok(codes.includes('too_many'), 'singleton');
});
t('le terre base non hanno limite di copie', () => {
  const plains = eng.cards.find((c) => c.n === 'Plains');
  const d = { ...newDeck('x', 'modern'), cards: { [plains.id]: 30 } };
  assert.ok(!validate(eng, d).some((i) => i.code === 'too_many'));
});
t('Karsten: formula esatta', () => {
  const d = { ...newDeck('x', 'modern'), cards: { [id('Shivan Dragon')]: 4 } }; // MV 6, nessuna magia economica
  const st = deckStats(eng, d);
  assert.ok(Math.abs(st.karstenRaw - (19.59 + 1.9 * 6)) < 1e-9);
  const d2 = { ...newDeck('x', 'commander'), commander: [id('Heliod, Sun-Crowned')], cards: { [id('Llanowar Elves')]: 1, [id('Shivan Dragon')]: 1 } };
  const st2 = deckStats(eng, d2); // media (1+6)/2 = 3,5; Elfi = rampa economica
  assert.ok(Math.abs(st2.karstenRaw - (31.42 + 3.13 * 3.5 - 0.28 * 1)) < 1e-9);
});
t('mazzo generato Commander: 100 carte, singleton, identità rispettata, solo carte legali', () => {
  const { deck } = generateDeck(a, { commanderId: id('Heliod, Sun-Crowned'), format: 'commander' });
  const issues = validate(eng, deck).filter((i) => i.code !== 'size_exact');
  assert.deepEqual(issues, []);
  assert.ok(deckCount(deck) <= 100);
  assert.ok(deck.cards[id('Walking Ballista')], 'il pezzo mancante della combo entra');
  assert.ok(deck.cards[id('Plains')] > 0, 'terre base del colore del comandante');
  assert.ok(!deck.cards[id('Mountain')] && !deck.cards[id('Sacred Foundry')], 'niente terre fuori identità');
});
t('playtest: 7 carte, mulligan di Londra, carte in fondo', () => {
  const d = { ...newDeck('x', 'modern'), cards: { [id('Lightning Bolt')]: 30, [id('Shivan Dragon')]: 30 } };
  const g = P.newGame(d, { onThePlay: true });
  assert.equal(g.hand.length, 7);
  P.mulligan(g); P.mulligan(g);
  assert.equal(g.hand.length, 7);
  P.keep(g);
  assert.equal(g.toBottom, 2);
  P.bottom(g, g.hand.slice(0, 2).map((c) => c.key));
  assert.equal(g.hand.length, 5, 'chi gioca per primo in partita a due non pesca al turno 1');
  assert.equal(g.library.length + g.hand.length, 60);
});
t('playtest Commander a più giocatori: primo mulligan gratuito e pescata al turno 1', () => {
  const d = { ...newDeck('x', 'commander'), commander: [id('Heliod, Sun-Crowned')], cards: { [id('Walking Ballista')]: 1, [id('Hardened Scales')]: 1, [id('Llanowar Elves')]: 1, [id('Serra Angel')]: 1, [id('Grizzly Bears')]: 1, [id('Counterspell')]: 1, [id('Lightning Bolt')]: 1, [id('Shivan Dragon')]: 1, [id('Utvara Hellkite')]: 1 } };
  const g = P.newGame(d);
  assert.equal(g.life, 40);
  P.mulligan(g); P.keep(g);
  assert.equal(g.toBottom, 0);
  assert.equal(g.hand.length, 8, '7 + pescata del primo turno');
  assert.equal(g.command.length, 1);
});
t('playtest: una sola terra per turno', () => {
  const land = eng.cards.find((c) => c.n === 'Plains');
  const d = { ...newDeck('x', 'modern'), cards: { [land.id]: 60 } };
  const g = P.newGame(d); P.keep(g);
  assert.equal(P.play(g, eng, g.hand[0].key).ok, true);
  assert.equal(P.play(g, eng, g.hand[0].key).why, 'land_played');
});
t('playtest a tavolo libero: posizioni, segnalini, pedine (704.5d), scruta, rivela finché, cerca, annulla', () => {
  const land = eng.cards.find((c) => c.n === 'Plains'), bolt = eng.cards.find((c) => c.n === 'Lightning Bolt'), angel = eng.cards.find((c) => c.n === 'Serra Angel');
  const d = { ...newDeck('x', 'modern'), cards: { [land.id]: 20, [bolt.id]: 20, [angel.id]: 20 } };
  const g = P.newGame(d, { onThePlay: true }); P.keep(g);
  const a = g.hand[0].key;
  P.move(g, a, 'battlefield', { x: 40, y: 30 });
  assert.equal(P.zoneOf(g, a), 'battlefield'); assert.equal(P.find(g, a).x, 40);
  P.addCounter(g, a, '+1/+1', 2); P.toggleTap(g, a); P.toggleFace(g, a);
  P.move(g, a, 'hand');
  const back = P.find(g, a);
  assert.deepEqual([back.tapped, back.faceDown, back.counters, back.x], [false, false, {}, undefined], 'lasciando il campo diventa un oggetto nuovo');
  const tk = P.createToken(g, { name: 'Soldier', p: '1', t: '1' });
  P.move(g, tk.key, 'graveyard');
  assert.equal(P.find(g, tk.key), null, 'una pedina fuori dal campo smette di esistere');
  const top2 = g.library.slice(0, 2).map((c) => c.key);
  P.look(g, 2, 'scry');
  P.resolveLook(g, { [top2[0]]: 'bottom', [top2[1]]: 'top' }, top2);
  assert.equal(g.library[0].key, top2[1]); assert.equal(g.library[g.library.length - 1].key, top2[0]);
  const n0 = g.library.length;
  P.revealUntil(g, (c) => c.id === angel.id);
  assert.equal(g.revealed[g.revealed.length - 1].id, angel.id);
  const found = g.revealed[g.revealed.length - 1].key;
  P.resolveLook(g, { [found]: 'hand' });
  assert.ok(g.hand.some((c) => c.key === found)); assert.equal(g.library.length, n0 - 1);
  const lk = g.library.find((c) => c.id === bolt.id).key;
  P.checkpoint(g);
  P.tutor(g, lk, 'hand');
  assert.ok(g.hand.some((c) => c.key === lk));
  assert.equal(P.undo(g), true);
  assert.ok(g.library.some((c) => c.key === lk), 'annulla torna allo stato prima della ricerca');
  const v = P.roll(g, 20); assert.ok(v >= 1 && v <= 20);
});
console.log(`\n${pass} test superati`);
