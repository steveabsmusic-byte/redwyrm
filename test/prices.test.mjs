import fs from 'node:fs';
import assert from 'node:assert/strict';
import { cardMarketPrices, deckMarketCosts, convert } from '../src/lib/prices.js';
const prices = JSON.parse(fs.readFileSync(new URL('../public/data/prices.json', import.meta.url)));
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
t('prezzo più basso tra le stampe, ultimo giorno, solo non foil e solo su carta', () => {
  assert.deepEqual(prices.p['o-bolt'], { cm: 90, tcg: 210, ck: 249, mp: 120 });
  assert.deepEqual(prices.p['o-serra'], { cs: 25 });
  assert.equal(prices.fx.USD, 1.1);
  assert.equal(prices.date, '2026-12-08');
});
t('conversione col cambio e ordinamento dal più economico', () => {
  assert.equal(convert(prices, 110, 'USD', 'EUR'), 1);
  const l = cardMarketPrices(prices, 'o-bolt', 'EUR');
  assert.deepEqual(l.map((x) => x.id), ['cm', 'mp', 'tcg', 'ck']);
  assert.ok(Math.abs(l[1].value - 1.2 / 1.1) < 1e-9);
});
t('costo del mazzo per mercato e combinazione più economica', () => {
  const deck = { commander: [], cards: { 'o-bolt': 4, 'o-serra': 2 } };
  const r = deckMarketCosts(prices, deck, 'EUR');
  const cm = r.markets.find((m) => m.id === 'cm');
  assert.equal(cm.missing, 2); assert.ok(Math.abs(cm.total - 3.6) < 1e-9);
  assert.ok(Math.abs(r.best.total - (3.6 + 2 * 0.25 / 1.1)) < 1e-9);
  assert.deepEqual(r.best.picks, { 'o-bolt': 'cm', 'o-serra': 'cs' });
  const eu = deckMarketCosts(prices, deck, 'EUR', ['cm', 'ct']);
  assert.equal(eu.best.missing, 2, 'con i soli mercati europei Serra non ha prezzo');
});
console.log(`\n${pass} test superati`);
