import { mergeDaily } from '../src/lib/daily.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/lib/search.js';
import { Assistant, cardThemes } from '../src/lib/assistant.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
const eng = new SearchEngine({ cards: mergeDaily(load('cards.json'), load('daily.json')), dict: load('dict.json'), lnames: load('lnames.json') });
const a = new Assistant(eng, load('combos.json'));
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
const names = (list) => list.map((x) => x.card.n);

t('temi dal testo Oracle', () => {
  assert.deepEqual(cardThemes(eng.byId.get('o-ballista')).sort(), ['counters', 'removal']);
  assert.ok(cardThemes(eng.byId.get('o-heliod')).includes('lifegain'));
});
t('richiesta in italiano: draghi rossi', () => {
  const r = a.advise({ text: 'voglio un mazzo draghi rosso', lang: 'it' });
  assert.ok(r.tribes.includes('Dragon'));
  assert.deepEqual(r.identity, ['R']);
  const c = names(r.picks.creatures);
  assert.ok(c.includes('Utvara Hellkite') && c.includes('Lathliss, Dragon Queen') && c.includes('Shivan Dragon'));
  assert.ok(!c.includes('Serra Angel'), 'fuori colore escluso');
  assert.ok(!c.includes('Arena Only Dragon'));
});
t('payoff tribali prima dei draghi semplici', () => {
  const c = names(a.advise({ text: 'draghi rossi' }).picks.creatures);
  assert.ok(c.indexOf('Utvara Hellkite') < c.indexOf('Shivan Dragon'));
});
t('comandante Heliod: identità bianca + combo a una carta', () => {
  const r = a.advise({ text: 'commander con heliod', lang: 'it' });
  assert.equal(r.commander?.n, 'Heliod, Sun-Crowned');
  assert.equal(r.format, 'commander');
  assert.deepEqual(r.identity, ['W']);
  assert.equal(r.combos.oneAway[0].missing[0].n, 'Walking Ballista');
  assert.ok(names(r.picks.creatures).includes('Walking Ballista'), 'la combo spinge Ballista tra i consigli');
});
t('combo completa nel mazzo', () => {
  const r = a.findCombos(['o-heliod', 'o-ballista'], new Set(['W']), 'commander');
  assert.equal(r.complete.length, 1);
  assert.ok(r.complete[0].combo.prod.includes('Infinite damage'));
});
t('segnalini in spagnolo -> tema counters', () => {
  const r = a.advise({ text: 'mazo verde con contadores', lang: 'es' });
  assert.ok(r.themes.some((x) => x.id === 'counters'));
  assert.ok(names(r.picks.permanents).includes('Hardened Scales'));
});
t('ogni consiglio ha un motivo', () => {
  const r = a.advise({ text: 'draghi rossi' });
  for (const g of Object.values(r.picks)) for (const x of g) assert.ok(x.reasons.length > 0);
});
console.log(`\n${pass} test superati`);
t('niente tribù o temi generici da Heliod', () => {
  const r = a.advise({ text: 'commander con heliod' });
  assert.ok(!r.tribes.includes('God'));
  assert.ok(!r.themes.some((x) => x.id === 'kw:Indestructible'));
});
t('nome breve ambiguo: sceglie la più giocata e propone le altre', () => {
  const r = a.advise({ text: 'commander con heliod' });
  assert.equal(r.commander.n, 'Heliod, Sun-Crowned');
  assert.ok(r.alternatives[0].others.some((c) => c.n === 'Heliod, God of the Sun'));
});
t('nome completo in italiano sceglie quella carta', () => {
  assert.equal(a.advise({ text: 'commander con Eliod, Dio del Sole' }).commander.n, 'Heliod, God of the Sun');
});
t('il nome della carta non crea una tribù', () => {
  assert.ok(!a.advise({ seeds: ['o-heliod-god'] }).tribes.includes('God'));
});
console.log('ok tutti');
