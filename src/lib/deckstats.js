// Regole dei formati, controllo del mazzo e statistiche (curva, terre, mano iniziale, costo).
import { cardThemes } from './assistant.js';

// size: carte totali (comandante incluso); exact: deve essere esattamente quel numero; max: copie per nome
export const FORMAT_RULES = {
  commander: { size: 100, exact: true, max: 1, commander: true },
  brawl: { size: 100, exact: true, max: 1, commander: true },
  standardbrawl: { size: 60, exact: true, max: 1, commander: true },
  paupercommander: { size: 100, exact: true, max: 1, commander: true },
  oathbreaker: { size: 60, exact: true, max: 1, commander: true },
  standard: { size: 60, max: 4 },
  pioneer: { size: 60, max: 4 },
  modern: { size: 60, max: 4 },
  legacy: { size: 60, max: 4 },
  vintage: { size: 60, max: 4 },
  pauper: { size: 60, max: 4 },
  historic: { size: 60, max: 4 },
  timeless: { size: 60, max: 4 },
  premodern: { size: 60, max: 4 },
};
export const rulesFor = (f) => FORMAT_RULES[f] || { size: 60, max: 4 };

export const isLand = (c) => /\bLand\b/.test((c.tl || '').split(' // ')[0]);
export const isBasic = (c) => /\bBasic\b/.test(c.tl || '');
const anyNumber = (c) => /a deck can have any number of cards named/i.test(c.ot || '');
const upToN = (c) => {
  const m = (c.ot || '').match(/a deck can have up to (\w+) cards named/i);
  if (!m) return null;
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  return Number(m[1]) || words[m[1].toLowerCase()] || null;
};
export const canBeCommander = (c) => (/\bLegendary\b/.test(c.tl) && /\bCreature\b/.test((c.tl || '').split(' // ')[0])) || /can be your commander/i.test(c.ot || '');

/** Problemi del mazzo, in ordine di gravità. Ogni voce: { level: 'error'|'warn', code, data } */
export function validate(engine, deck) {
  const r = rulesFor(deck.format);
  const issues = [];
  const all = [...deck.commander.map((id) => [id, 1]), ...Object.entries(deck.cards)];
  const total = all.reduce((s, [, q]) => s + q, 0);
  if (r.exact && total !== r.size) issues.push({ level: 'error', code: 'size_exact', data: { total, size: r.size } });
  if (!r.exact && total < r.size) issues.push({ level: 'error', code: 'size_min', data: { total, size: r.size } });
  if (r.commander) {
    if (!deck.commander.length) issues.push({ level: 'error', code: 'no_commander' });
    for (const id of deck.commander) {
      const c = engine.byId.get(id);
      if (c && !canBeCommander(c) && deck.format !== 'oathbreaker') issues.push({ level: 'error', code: 'not_commander', data: { name: c.n } });
    }
  }
  const identity = new Set(deck.commander.flatMap((id) => engine.byId.get(id)?.ci || []));
  for (const [id, q] of all) {
    const c = engine.byId.get(id);
    if (!c) continue;
    if (!(c.leg || []).includes(deck.format)) issues.push({ level: 'error', code: 'not_legal', data: { name: c.n } });
    if (!isBasic(c) && !anyNumber(c)) {
      const limit = (c.rs || []).includes(deck.format) ? 1 : upToN(c) ?? r.max;
      if (q > limit) issues.push({ level: 'error', code: 'too_many', data: { name: c.n, q, limit } });
    }
    if (r.commander && deck.commander.length && !deck.commander.includes(id) && !c.ci.every((x) => identity.has(x))) {
      issues.push({ level: 'error', code: 'identity', data: { name: c.n } });
    }
  }
  return issues;
}

// ---------- probabilità ----------
function logC(n, k) {
  if (k < 0 || k > n) return -Infinity;
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}
/** Ipergeometrica: probabilità di pescare esattamente k successi in n carte da un mazzo di N con K successi. */
export const hyper = (N, K, n, k) => Math.exp(logC(K, k) + logC(N - K, n - k) - logC(N, n));
export const hyperRange = (N, K, n, lo, hi) => {
  let p = 0;
  for (let k = lo; k <= hi; k++) p += hyper(N, K, n, k);
  return Math.min(1, p);
};

/**
 * Statistiche. Terre consigliate con la formula di Frank Karsten (2022):
 *  60 carte: 19,59 + 1,90 × valore di mana medio − 0,28 × magie economiche di pescata/rampa
 *  99 carte: 31,42 + 3,13 × valore di mana medio − 0,28 × magie economiche di pescata/rampa
 * "Economiche" qui = valore di mana ≤ 2.
 */
export function deckStats(engine, deck) {
  const r = rulesFor(deck.format);
  const rows = Object.entries(deck.cards).map(([id, q]) => [engine.byId.get(id), q]).filter(([c]) => c);
  const cmd = deck.commander.map((id) => engine.byId.get(id)).filter(Boolean);
  let lands = 0, spells = 0, mvSum = 0, cheap = 0, eur = 0, usd = 0, eurMissing = 0;
  const curve = Array(8).fill(0);
  const types = {};
  const pips = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const sources = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const TYPE_ORDER = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land'];
  for (const [c, q] of [...rows, ...cmd.map((c) => [c, 1])]) {
    if (c.eur != null) eur += c.eur * q; else eurMissing += q;
    if (c.usd != null) usd += c.usd * q;
  }
  for (const [c, q] of rows) {
    const front = (c.tl || '').split(' // ')[0];
    const type = isLand(c) ? 'Land' : TYPE_ORDER.find((t) => new RegExp(`\\b${t}\\b`).test(front)) || 'Other';
    types[type] = (types[type] || 0) + q;
    if (isLand(c)) {
      lands += q;
      for (const m of c.pm || []) if (sources[m] != null) sources[m] += q;
      continue;
    }
    spells += q;
    mvSum += c.mv * q;
    curve[Math.min(7, Math.floor(c.mv))] += q;
    for (const m of (c.mc || '').matchAll(/\{([WUBRGC])(?:\/[WUBRGP])?\}/g)) pips[m[1]] += q;
    if (c.mv <= 2 && cardThemes(c).some((t) => t === 'ramp' || t === 'draw')) cheap += q;
  }
  const avgMV = spells ? mvSum / spells : 0;
  const big = r.size >= 99;
  const karsten = big ? 31.42 + 3.13 * avgMV - 0.28 * cheap : 19.59 + 1.9 * avgMV - 0.28 * cheap;
  const N = rows.reduce((s, [, q]) => s + q, 0); // mazzo senza comandante (il comandante sta nella zona di comando)
  return {
    total: N + cmd.length,
    size: r.size,
    lands, spells, avgMV, cheap, curve, types, pips, sources,
    recommendedLands: spells ? Math.round(karsten) : null,
    karstenRaw: karsten,
    // probabilità sulla mano iniziale di 7 carte
    pLands2to4: N >= 7 ? hyperRange(N, lands, 7, 2, 4) : null,
    pNoLand: N >= 7 ? hyper(N, lands, 7, 0) : null,
    eur, usd, eurMissing,
  };
}
