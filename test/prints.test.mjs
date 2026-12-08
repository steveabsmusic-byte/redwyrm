import fs from 'node:fs';
import assert from 'node:assert/strict';
import { shardOf, printFile } from '../src/lib/shard.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
const prints = (oid) => load(printFile(shardOf(oid)))[oid] || [];
t('stampe: formato compatto, set conosciuto, dalla più recente', () => {
  const p = prints('o-bolt');
  assert.ok(p.length >= 1);
  const [id, set, cn, r, date, flags] = p[0];
  assert.ok(id && set && r && typeof flags === 'string'); void cn;
  assert.ok(load('sets.json')[set], 'nome del set disponibile');
  for (let i = 1; i < p.length; i++) assert.ok(p[i - 1][4] >= p[i][4]);
});
t('dati giornalieri separati: cards.json senza prezzi né popolarità', () => {
  const cards = load('cards.json');
  assert.ok(cards.every((c) => !('eur' in c) && !('er' in c)));
  const daily = load('daily.json');
  assert.equal(Object.keys(daily).length, cards.length);
  const m = load('manifest.json');
  assert.ok(m.hashes['cards.json'] && m.hashes['daily.json'] && m.hashes[printFile(0)]);
});
console.log(`\n${pass} test superati`);
