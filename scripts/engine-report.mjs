// Controllo del motore sui dati veri (gira nella build quotidiana):
//  1) copertura: quante carte sono automatiche, in parte o manuali, e le frasi non capite più frequenti
//  2) partite casuali bot contro bot con carte vere: qualsiasi errore fa fallire la build (così non si pubblica un motore rotto)
// Uso: node scripts/engine-report.mjs [--games 1500] [--top 80]
import fs from 'node:fs';
import { compileCard, parseEffect } from '../src/engine/compile.js';
import { Rules } from '../src/engine/game.js';
import { botAction } from '../src/engine/bot.js';
import { mergeDaily } from '../src/lib/daily.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
const cards = mergeDaily(load('cards.json'), load('daily.json'));
const byId = new Map(cards.map((c) => [c.id, c]));

// ---------- copertura
const pop = cards.filter((c) => !c.fun && !/^Basic Land/.test(c.tl)).sort((a, b) => (a.er ?? 1e9) - (b.er ?? 1e9));
// restrizioni che il compilatore capisce già: non sono frasi "non capite"
const HANDLED = /^(Activate only (as a sorcery|once each turn|during your turn(, before attackers are declared)?|during your upkeep|if you control .+)|This ability triggers only once each turn|Spend this mana only .+)$/i;
const tpl = (l) => l.replace(/\{[^}]+\}/g, '{M}').replace(/\b\d+\b/g, 'N').replace(/[+-]N\/[+-]N/g, '±N/±N');
function coverage(list, collect) {
  const lv = { full: 0, partial: 0, manual: 0 };
  const pats = new Map();
  const unlock = new Map(); // carte "in parte" a cui manca una sola frase (escluse le bifronte): quale frase le renderebbe automatiche
  for (const c of list) {
    const r = compileCard(c);
    lv[r.level]++;
    if (!collect) continue;
    const mine = new Set();
    for (const l of [...r.manual, ...r.guided]) {
      let body = l, kind = 'S';
      const tm = l.match(/^((?:When|Whenever|At)\b[^,]+), (.+)$/);
      const am = l.match(/^([^:"“]+?): (.+)$/);
      const isManual = r.manual.includes(l);
      // riga manuale con innesco o costo: è il "quando" (T) o il costo (C) a non essere capito, non l'effetto
      if (isManual && tm) { body = tm[1]; kind = 'T'; } else if (isManual && am && /\{|Sacrifice|Tap|Discard|Pay|Exile|Remove|Put/.test(am[1])) { body = am[1]; kind = 'C'; }
      else if (tm) { body = tm[2]; kind = 'E'; } else if (am && /\{|Sacrifice|Tap|Discard|Pay|Exile|Remove/.test(am[1])) { body = am[2]; kind = 'E'; }
      const keys = kind === 'E' ? body.split(/\.\s+(?=[A-Z~•])/).map((x) => x.replace(/\.$/, '').trim()).filter((x) => x && !HANDLED.test(x) && !parseEffect(x)) : kind === 'S' ? [l] : [body];
      for (const k of keys) { const key = `${kind}: ${tpl(k)}`; const e = pats.get(key) || { n: 0, ex: c.n }; e.n++; pats.set(key, e); mine.add(key); }
    }
    if (r.level !== 'full' && !r.manual.includes('(altra faccia)') && !r.guided.includes('(altra faccia)') && mine.size === 1) {
      const key = [...mine][0]; const e = unlock.get(key) || { n: 0, ex: c.n }; e.n++; unlock.set(key, e);
    }
  }
  return { lv, pats, unlock };
}
const pct = (lv) => { const t = lv.full + lv.partial + lv.manual; return `automatiche ${(100 * lv.full / t).toFixed(1)}% · in parte ${(100 * lv.partial / t).toFixed(1)}% · manuali ${(100 * lv.manual / t).toFixed(1)}%`; };
const top10 = coverage(pop.slice(0, 10000), false);
const all = coverage(pop, true);
console.log(`COPERTURA top 10000: ${pct(top10.lv)}`);
console.log(`COPERTURA tutte (${pop.length}): ${pct(all.lv)}`);
console.log('FRASI NON CAPITE PIÙ FREQUENTI (S = riga, E = effetto, T = innesco sconosciuto, C = costo sconosciuto):');
for (const [k, v] of [...all.pats.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, arg('top', 80))) console.log(`  ${v.n}× ${k.slice(0, 150)} [${v.ex}]`);

console.log('FRASI CHE RENDEREBBERO AUTOMATICHE PIÙ CARTE (carte non bifronte a cui manca solo quella frase):');
for (const [k, v] of [...all.unlock.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, arg('top', 80))) console.log(`  sblocca ${v.n}× ${k.slice(0, 150)} [${v.ex}]`);

// ---------- riduzioni e aumenti di costo non ancora capiti (tutte, non solo le più frequenti)
{
  const cost = new Map();
  for (const c of pop) for (const l of [...compileCard(c).manual, ...compileCard(c).guided]) {
    if (!/cost(?:s)? (?:\{[^}]+\}|X|\d+|up to \{[^}]+\})(?: more| less)? (?:less|more) to (?:cast|activate)|less to cast|more to cast/i.test(l)) continue;
    const key = tpl(l.replace(/\.$/, ''));
    const e = cost.get(key) || { n: 0, ex: [] }; e.n++; if (e.ex.length < 3) e.ex.push(c.n); cost.set(key, e);
  }
  console.log(`RIDUZIONI DI COSTO NON CAPITE: ${cost.size} diciture`);
  for (const [k, v] of [...cost.entries()].sort((a, b) => b[1].n - a[1].n)) console.log(`  costo ${v.n}× ${k.slice(0, 220)} [${v.ex.join(' | ')}]`);
}

// ---------- partite casuali
const R = new Rules({ byId, cards });
const games = arg('games', 1500);
const pool0 = pop.filter((c) => c.er != null && c.er < 10000 && (c.leg || []).includes('commander'));
const basicId = Object.fromEntries(Object.entries({ W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' }).map(([k, n]) => [k, cards.find((c) => c.n === n)?.id]).filter(([, v]) => v));
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const deck = () => {
  const cols = Object.keys(basicId).sort(() => rnd() - 0.5).slice(0, 2);
  const pool = pool0.filter((c) => c.ci.every((x) => cols.includes(x)));
  const d = { [basicId[cols[0]]]: 12, [basicId[cols[1]]]: 12 };
  for (let k = 0; k < 36; k++) { const c = pool[Math.floor(rnd() * pool.length)]; d[c.id] = Math.min(4, (d[c.id] || 0) + 1); }
  return { cards: d, commander: [] };
};
const errors = [], rejected = new Map();
let wins = 0;
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  // una partita su cinque è Commander a 3 o 4 giocatori (tutti contro tutti, 800/802/903)
  const np = g % 5 === 4 ? 3 + ((g / 5 | 0) % 2) : 2;
  const s = np > 2 ? R.newGame({ decks: Array.from({ length: np }, deck), names: Array.from({ length: np }, (_, k) => `P${k}`), format: 'commander' }) : R.newGame({ decks: [deck(), deck()], format: 'modern' });
  let guard = 0;
  try {
    while (s.winner == null && guard++ < 2500 * np && s.turn <= 20 * np) {
      const pid = s.decision ? s.decision.player : s.priority;
      const a = botAction(R, s, pid) || { type: 'pass' };
      const r = R.act(s, pid, a);
      if (!r.ok) {
        const k = `${a.type}:${r.why}`; rejected.set(k, (rejected.get(k) || 0) + 1);
        if (!R.act(s, pid, s.decision ? { type: 'done' } : { type: 'pass' }).ok) { errors.push(`partita bloccata: ${JSON.stringify(a).slice(0, 120)} -> ${r.why} (decisione ${s.decision?.kind})`); break; }
      }
    }
    JSON.stringify(s);
    if (s.winner != null) wins++;
  } catch (e) { errors.push(`${e.message} @ ${(e.stack || '').split('\n')[1]?.trim()} (passo ${s.step}, decisione ${s.decision?.kind})`); }
}
console.log(`PARTITE: ${games}, finite con un vincitore ${wins}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (rejected.size) console.log('AZIONI DEL BOT RIFIUTATE:', [...rejected.entries()].map(([k, v]) => `${k}×${v}`).join(', '));
if (errors.length) { console.log('ERRORI:'); for (const e of [...new Set(errors)].slice(0, 20)) console.log('  ' + e); process.exit(1); }
console.log('NESSUN ERRORE');
