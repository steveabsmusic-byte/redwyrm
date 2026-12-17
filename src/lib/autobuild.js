// "Genera mazzo completo": una lista di partenza coerente, costruita solo con carte vere e legali.
// Proporzioni (Commander, 99 carte oltre al comandante): ~10 rampa, ~10 pescata, ~8 rimozione,
// il resto sinergie; terre calcolate con la formula di Karsten sulle magie scelte.
import { rulesFor, isLand, isBasic, canBeCommander, deckStats } from './deckstats.js';
import { newDeck } from './decks.js';

const BASICS = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };

export function generateDeck(assistant, { commanderId, text, format = 'commander', name, maxEur = null } = {}) {
  const engine = assistant.engine;
  const r = rulesFor(format);
  const advice = assistant.advise({ seeds: commanderId ? [commanderId] : [], text, format, limit: 400 });
  let commander = commanderId ? engine.byId.get(commanderId) : advice.commander;
  if (r.commander && !commander) commander = advice.commanders[0]?.card || null;
  if (r.commander && !commander) return { deck: null, reason: 'no_commander' };

  const identity = new Set(commander ? commander.ci : advice.identity || ['W', 'U', 'B', 'R', 'G']);
  // budget per carta: le terre base sono sempre ammesse; senza prezzo noto la carta non si può garantire nel budget
  const fits = (c) => maxEur == null || isBasic(c) || (c.eur != null && c.eur <= maxEur);
  const legal = (c) => (c.leg || []).includes(format) && c.ci.every((x) => identity.has(x)) && !c.fun && fits(c);
  const pop = (c) => (c.er == null ? 1e9 : c.er);
  const used = new Set(commander ? [commander.id] : []);
  const chosen = []; // [card, copies]
  const copies = (c) => (r.max === 1 ? 1 : /Legendary/.test(c.tl) ? 2 : 4);
  const take = (c) => {
    if (!c || used.has(c.id) || isLand(c) || !legal(c)) return false;
    used.add(c.id);
    chosen.push([c, copies(c)]);
    return true;
  };
  const count = () => chosen.reduce((s, [, q]) => s + q, 0);

  // obiettivo iniziale di terre; si ricalcola alla fine con Karsten
  let landTarget = r.size >= 99 ? 37 : 24;
  const nonlandTarget = () => r.size - (commander ? 1 : 0) - landTarget;

  const byTheme = (theme) => engine.cards.filter((c) => !isLand(c) && legal(c) && assistant.themesOf(c).includes(theme)).sort((a, b) => pop(a) - pop(b));
  const quotas = r.size >= 99 ? { ramp: 10, draw: 10, removal: 8 } : { ramp: 0, draw: 2, removal: 3 };
  const synergy = [...advice.picks.creatures, ...advice.picks.spells, ...advice.picks.permanents].sort((a, b) => b.score - a.score).map((x) => x.card);

  // 1. le combo a una carta di distanza dal comandante: il pezzo mancante entra per primo
  for (const e of advice.combos.oneAway.slice(0, 2)) for (const c of e.missing) take(c);
  // 2. struttura: rampa, pescata, rimozione (prima quelle che sono anche in sinergia)
  for (const [theme, n] of Object.entries(quotas)) {
    const pool = [...synergy.filter((c) => assistant.themesOf(c).includes(theme)), ...byTheme(theme)];
    let k = 0;
    for (const c of pool) { if (k >= n || count() >= nonlandTarget()) break; if (take(c)) k++; }
  }
  // 3. sinergie
  for (const c of synergy) { if (count() >= nonlandTarget()) break; take(c); }
  // 4. se mancano carte: le più giocate nei colori giusti
  if (count() < nonlandTarget()) {
    for (const c of engine.cards.filter((c) => legal(c) && !isLand(c)).sort((a, b) => pop(a) - pop(b))) {
      if (count() >= nonlandTarget()) break;
      take(c);
    }
  }
  // togli copie in eccesso (60 carte con 4 copie possono superare)
  while (count() > nonlandTarget()) {
    const last = chosen[chosen.length - 1];
    if (last[1] > 1) last[1]--; else chosen.pop();
  }

  const deck = newDeck(name || (commander ? commander.n : 'Mazzo generato'), format);
  if (commander && r.commander) deck.commander = [commander.id];
  for (const [c, q] of chosen) deck.cards[c.id] = q;

  // 5. terre: ricalcolo con Karsten sulle magie scelte, poi terre speciali + base in proporzione ai simboli
  const st = deckStats(engine, deck);
  landTarget = Math.max(r.size >= 99 ? 33 : 20, Math.min(r.size >= 99 ? 42 : 27, st.recommendedLands ?? landTarget));
  // se le terre consigliate sono cambiate, riequilibra il numero di magie
  let spellsNeeded = r.size - deck.commander.length - landTarget;
  const ids = Object.keys(deck.cards);
  let current = Object.values(deck.cards).reduce((s, q) => s + q, 0);
  for (let i = ids.length - 1; current > spellsNeeded && i >= 0; i--) {
    const id = ids[i];
    const remove = Math.min(deck.cards[id], current - spellsNeeded);
    deck.cards[id] -= remove; current -= remove;
    if (!deck.cards[id]) delete deck.cards[id];
  }
  if (current < spellsNeeded) {
    for (const c of engine.cards.filter((c) => legal(c) && !isLand(c) && !used.has(c.id)).sort((a, b) => pop(a) - pop(b))) {
      if (current >= spellsNeeded) break;
      const q = Math.min(copies(c), spellsNeeded - current);
      deck.cards[c.id] = q; current += q; used.add(c.id);
    }
  }

  const colors = [...identity].filter((x) => BASICS[x]);
  const utilityMax = colors.length <= 1 ? Math.round(landTarget * 0.15) : Math.round(landTarget * (colors.length >= 3 ? 0.5 : 0.35));
  const utility = engine.cards
    .filter((c) => isLand(c) && !isBasic(c) && legal(c) && (c.pm || []).some((m) => identity.has(m)) && !(c.pm || []).some((m) => BASICS[m] && !identity.has(m)))
    .sort((a, b) => pop(a) - pop(b))
    .slice(0, utilityMax);
  let landCount = 0;
  for (const c of utility) { deck.cards[c.id] = 1; landCount++; }
  const pipTot = colors.reduce((s, x) => s + (st.pips[x] || 0), 0) || colors.length || 1;
  const basicsLeft = landTarget - landCount;
  const byName = new Map(engine.cards.map((c) => [c.n, c]));
  if (!colors.length) {
    const wastes = byName.get('Wastes');
    if (wastes && basicsLeft > 0) deck.cards[wastes.id] = basicsLeft;
  } else {
    let given = 0;
    colors.forEach((x, i) => {
      const share = i === colors.length - 1 ? basicsLeft - given : Math.round((basicsLeft * ((st.pips[x] || 0) || pipTot / colors.length)) / pipTot);
      const basic = byName.get(BASICS[x]);
      if (basic && share > 0) { deck.cards[basic.id] = (deck.cards[basic.id] || 0) + share; given += share; }
    });
  }
  return { deck, commander, advice };
}

export { canBeCommander };
