// Playtest in solitario: logica pura (niente interfaccia), così si può testare.
import { isLand } from './deckstats.js';

const rnd = (n) => {
  if (globalThis.crypto?.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % n;
  }
  return Math.floor(Math.random() * n);
};
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let seq = 0;
const inst = (id) => ({ key: `k${++seq}`, id, tapped: false });

/** Grimorio: ogni copia è un'istanza; il comandante sta nella zona di comando. */
export function libraryOf(deck) {
  const lib = [];
  for (const [id, q] of Object.entries(deck.cards)) for (let i = 0; i < q; i++) lib.push(inst(id));
  return lib;
}

const COMMANDER_LIKE = ['commander', 'paupercommander', 'oathbreaker'];
const BRAWL = ['brawl', 'standardbrawl'];
const STARTING_LIFE = { commander: 40, paupercommander: 30, brawl: 25, standardbrawl: 25, oathbreaker: 20 };
/** Partita a più giocatori di default per i formati Commander. */
export const defaultMultiplayer = (format) => COMMANDER_LIKE.includes(format);

export function newGame(deck, { onThePlay = true, life, multiplayer = defaultMultiplayer(deck.format) } = {}) {
  const g = {
    library: shuffle(libraryOf(deck)),
    hand: [], battlefield: [], graveyard: [], exile: [],
    command: deck.commander.map(inst),
    commanderCasts: {},
    life: life ?? STARTING_LIFE[deck.format] ?? 20, // modificabile durante il playtest
    turn: 0, landPlayed: false, onThePlay, multiplayer,
    // 103.5c: nelle partite a più giocatori e in ogni partita Brawl il primo mulligan è gratuito
    mulligans: 0, freeMulligan: multiplayer || BRAWL.includes(deck.format),
    // 103.7a: solo in una partita a due chi gioca per primo salta la prima pescata; a più giocatori pescano tutti
    skipFirstDraw: onThePlay && !multiplayer,
    phase: 'mulligan', toBottom: 0, log: [],
  };
  draw(g, 7);
  return g;
}

export function draw(g, n = 1) {
  for (let i = 0; i < n; i++) {
    const c = g.library.shift();
    if (!c) { g.log.push('library_empty'); return g; }
    g.hand.push(c);
  }
  return g;
}

/** Mulligan di Londra: rimescola, ripesca 7; poi metterai in fondo tante carte quanti i mulligan (meno l'eventuale gratuito). */
export function mulligan(g) {
  g.library = shuffle([...g.library, ...g.hand]);
  g.hand = [];
  g.mulligans++;
  draw(g, 7);
  return g;
}
export function keep(g) {
  g.toBottom = Math.max(0, g.mulligans - (g.freeMulligan ? 1 : 0));
  g.phase = g.toBottom ? 'bottom' : 'play';
  if (!g.toBottom) startTurn(g, true);
  return g;
}
export function bottom(g, keys) {
  if (keys.length !== g.toBottom) return g;
  const moved = g.hand.filter((c) => keys.includes(c.key));
  g.hand = g.hand.filter((c) => !keys.includes(c.key));
  g.library.push(...moved);
  g.toBottom = 0;
  g.phase = 'play';
  startTurn(g, true);
  return g;
}

/** Nuovo turno: stappa tutto, una terra disponibile, pesca (chi gioca per primo salta la prima pescata). */
export function startTurn(g, first = false) {
  g.turn++;
  g.landPlayed = false;
  for (const c of g.battlefield) c.tapped = false;
  if (!(first && g.skipFirstDraw)) draw(g, 1);
  return g;
}

const zones = ['hand', 'battlefield', 'graveyard', 'exile', 'library', 'command'];
function take(g, key) {
  for (const z of zones) {
    const i = g[z].findIndex((c) => c.key === key);
    if (i >= 0) return g[z].splice(i, 1)[0];
  }
  return null;
}

/** Gioca dalla mano: terra (una per turno) o magia (permanente sul campo, istantaneo/stregoneria al cimitero). */
export function play(g, engine, key) {
  const c = g.hand.find((x) => x.key === key);
  if (!c) return { ok: false, why: 'not_in_hand' };
  const card = engine.byId.get(c.id);
  if (isLand(card)) {
    if (g.landPlayed) return { ok: false, why: 'land_played' };
    take(g, key);
    g.battlefield.push(c);
    g.landPlayed = true;
    return { ok: true };
  }
  take(g, key);
  if (/\b(Instant|Sorcery)\b/.test((card.tl || '').split(' // ')[0])) g.graveyard.push(c);
  else g.battlefield.push(c);
  return { ok: true };
}
export function castCommander(g, key) {
  const c = take(g, key);
  if (!c) return g;
  g.commanderCasts[c.id] = (g.commanderCasts[c.id] || 0) + 1;
  g.battlefield.push(c);
  return g;
}
export function move(g, key, zone) {
  const c = take(g, key);
  if (!c) return g;
  c.tapped = false;
  if (zone === 'command') g.command.push(c);
  else if (zone === 'libraryBottom') g.library.push(c);
  else if (zone === 'libraryTop') g.library.unshift(c);
  else g[zone].push(c);
  return g;
}
export function toggleTap(g, key) {
  const c = g.battlefield.find((x) => x.key === key);
  if (c) c.tapped = !c.tapped;
  return g;
}
/** Tassa del comandante: +2 per ogni volta che è già stato lanciato dalla zona di comando. */
export const commanderTax = (g, id) => 2 * (g.commanderCasts[id] || 0);

/** Mana disponibile = terre stappate (solo terre, come indicazione). */
export function manaAvailable(g, engine) {
  const lands = g.battlefield.filter((c) => !c.tapped && isLand(engine.byId.get(c.id)));
  const colors = {};
  for (const l of lands) for (const m of engine.byId.get(l.id).pm || []) colors[m] = (colors[m] || 0) + 1;
  return { total: lands.length, colors };
}

/**
 * Simulazione di N partite (solo terre): mano tenuta con 2–5 terre (con 7 carte), mulligan altrimenti (max 2),
 * poi una terra a turno se in mano. Restituisce le probabilità di avere X terre al turno X.
 */
export function simulate(engine, deck, { runs = 1000, turns = 6, onThePlay = true } = {}) {
  const lib0 = libraryOf(deck);
  const landIds = new Set(lib0.filter((c) => isLand(engine.byId.get(c.id))).map((c) => c.id));
  const L = (c) => landIds.has(c.id);
  let kept7 = 0, mullSum = 0, landsOpenSum = 0;
  const onCurve = Array(turns + 1).fill(0);
  for (let r = 0; r < runs; r++) {
    let lib, hand, m = 0;
    for (;;) {
      lib = shuffle(lib0);
      hand = lib.splice(0, 7);
      const lands = hand.filter(L).length;
      const keepable = lands >= 2 && lands <= 5;
      if (keepable || m >= 2) break;
      m++;
    }
    // metti in fondo m carte (prima le magie più care se troppe terre mancano, semplice: le non-terre in eccesso)
    for (let i = 0; i < m; i++) {
      const lands = hand.filter(L).length;
      const idx = lands > 3 ? hand.findIndex(L) : hand.findIndex((c) => !L(c));
      lib.push(hand.splice(idx >= 0 ? idx : 0, 1)[0]);
    }
    if (m === 0) kept7++;
    mullSum += m;
    landsOpenSum += hand.filter(L).length;
    let inPlay = 0;
    for (let t = 1; t <= turns; t++) {
      if (!(t === 1 && onThePlay)) hand.push(lib.shift());
      const i = hand.findIndex(L);
      if (i >= 0) { hand.splice(i, 1); inPlay++; }
      if (inPlay >= t) onCurve[t]++;
    }
  }
  return {
    runs,
    keep7: kept7 / runs,
    avgMulligans: mullSum / runs,
    avgLandsInOpener: landsOpenSum / runs,
    landOnCurve: onCurve.slice(1).map((n) => n / runs), // [turno1, turno2, ...]
  };
}
