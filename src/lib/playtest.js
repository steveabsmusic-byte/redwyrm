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
/** Stato di un permanente sul tavolo: si azzera quando lascia il campo (400.7: diventa un oggetto nuovo). */
const fresh = (c) => { c.tapped = false; c.faceDown = false; c.counters = {}; delete c.x; delete c.y; return c; };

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
    poison: 0, events: [], undo: [], revealed: [],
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
  (g.events ||= []).push({ type: 'turn', turn: g.turn });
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
    enterBf(g, c, true);
    g.landPlayed = true;
    ev(g, 'play', { id: c.id });
    return { ok: true };
  }
  take(g, key);
  if (/\b(Instant|Sorcery)\b/.test((card.tl || '').split(' // ')[0])) g.graveyard.push(c);
  else enterBf(g, c, false);
  ev(g, 'cast', { id: c.id });
  return { ok: true };
}
export function castCommander(g, key) {
  const c = take(g, key);
  if (!c) return g;
  g.commanderCasts[c.id] = (g.commanderCasts[c.id] || 0) + 1;
  enterBf(g, c, false);
  ev(g, 'cast', { id: c.id });
  return g;
}
/**
 * Sposta una carta in una zona: hand, battlefield, graveyard, exile, command, libraryTop, libraryBottom, shuffleIn.
 * Una pedina fuori dal campo smette di esistere (704.5d). Sul campo si può indicare la posizione (x, y in %).
 */
export function move(g, key, zone, pos) {
  const from = zoneOf(g, key);
  if (from === 'battlefield' && zone === 'battlefield') { if (pos) setPos(g, key, pos.x, pos.y); return g; }
  const c = take(g, key);
  if (!c) return g;
  if (from === 'battlefield' || zone !== 'battlefield') fresh(c);
  if (c.token && zone !== 'battlefield') { ev(g, 'tokenGone', { name: c.name }); return g; }
  if (zone === 'command') g.command.push(c);
  else if (zone === 'libraryBottom') g.library.push(c);
  else if (zone === 'libraryTop') g.library.unshift(c);
  else if (zone === 'shuffleIn') { g.library.push(c); g.library = shuffle(g.library); }
  else if (zone === 'battlefield') enterBf(g, c, pos?.land ?? null, pos?.x != null ? pos : null);
  else g[zone].push(c);
  ev(g, 'move', { id: c.id, from, to: zone });
  return g;
}
export function toggleTap(g, key) {
  const c = g.battlefield.find((x) => x.key === key);
  if (c) c.tapped = !c.tapped;
  return g;
}

// ----------------------------------------------------------------- tavolo libero (posizioni, segnalini, pedine, grimorio, dadi, annulla)
export const ZONES = zones;
export function zoneOf(g, key) { return zones.find((z) => g[z].some((c) => c.key === key)) || (g.revealed?.some((c) => c.key === key) ? 'revealed' : null); }
export function find(g, key) { for (const z of [...zones, 'revealed']) { const c = (g[z] || []).find((x) => x.key === key); if (c) return c; } return null; }
/** Registro delle azioni: { type, ...dati } (i testi li traduce l'interfaccia). */
export function ev(g, type, data = {}) { (g.events ||= []).push({ type, turn: g.turn, ...data }); if (g.events.length > 300) g.events.shift(); return g; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Entra sul campo: le terre nella fascia bassa, il resto in quella alta, una accanto all'altra (poi si possono trascinare). */
function enterBf(g, c, land, pos) {
  if (pos) { c.x = clamp(pos.x, 0, 94); c.y = clamp(pos.y, 0, 86); }
  else {
    const low = land ?? false;
    const band = g.battlefield.filter((o) => o.y != null && (low ? o.y >= 50 : o.y < 50));
    const n = band.length;
    c.x = 2 + (n % 12) * 8; c.y = (low ? 58 : 6) + Math.floor(n / 12) * 14;
  }
  g.battlefield.push(c);
}
export function setPos(g, key, x, y) {
  const c = g.battlefield.find((o) => o.key === key);
  if (c) { c.x = clamp(x, 0, 94); c.y = clamp(y, 0, 86); }
  return g;
}
/** Segnalini su un permanente: kind = '+1/+1', '-1/-1' o un nome; delta può essere negativo (non si va sotto zero). */
export function addCounter(g, key, kind, delta = 1) {
  const c = g.battlefield.find((o) => o.key === key);
  if (!c) return g;
  const n = Math.max(0, ((c.counters ||= {})[kind] || 0) + delta);
  if (n) c.counters[kind] = n; else delete c.counters[kind];
  ev(g, 'counter', { id: c.id, name: c.name, kind, n });
  return g;
}
export function toggleFace(g, key) {
  const c = g.battlefield.find((o) => o.key === key);
  if (c) { c.faceDown = !c.faceDown; ev(g, c.faceDown ? 'faceDown' : 'faceUp', { id: c.faceDown ? null : c.id }); }
  return g;
}
export function untapAll(g) { for (const c of g.battlefield) c.tapped = false; ev(g, 'untapAll'); return g; }
/** Pedina: { name, p, t } oppure copia di una carta (id). */
export function createToken(g, { id = null, name = '', p = null, t = null } = {}, pos) {
  const c = { ...inst(id), token: true, name: name || null, p, t, counters: {} };
  enterBf(g, c, false, pos);
  ev(g, 'token', { id, name });
  return c;
}
export function shuffleLibrary(g) { g.library = shuffle(g.library); ev(g, 'shuffle'); return g; }
export function mill(g, n) { let k = 0; for (; k < n && g.library.length; k++) g.graveyard.push(g.library.shift()); ev(g, 'mill', { n: k }); return g; }
export function exileTop(g, n) { let k = 0; for (; k < n && g.library.length; k++) g.exile.push(g.library.shift()); ev(g, 'exileTop', { n: k }); return g; }
export function drawN(g, n) { const before = g.hand.length; draw(g, n); ev(g, 'draw', { n: g.hand.length - before }); return g; }
/**
 * Scruta / sorveglia / guarda: le prime n carte passano in "revealed" (visibili solo a te); poi resolveLook le rimette:
 * dest[key] = 'top' | 'bottom' | 'graveyard' | 'hand' | 'exile' | 'battlefield'; order = chiavi nell'ordine voluto in cima.
 */
export function look(g, n, kind = 'look') {
  if (g.revealed.length) return g;
  g.revealed = g.library.splice(0, n);
  g.lookKind = kind;
  ev(g, kind, { n: g.revealed.length });
  return g;
}
/** Rivela dalla cima finché trovi una carta che soddisfa test (es. una terra): tutte restano visibili in "revealed". */
export function revealUntil(g, test) {
  if (g.revealed.length) return g;
  const out = [];
  while (g.library.length) { const c = g.library.shift(); out.push(c); if (test(c)) break; }
  g.revealed = out; g.lookKind = 'reveal';
  ev(g, 'revealUntil', { n: out.length, id: out.length && test(out[out.length - 1]) ? out[out.length - 1].id : null });
  return g;
}
export function resolveLook(g, dest = {}, order = [], isLandFn = null) {
  const rest = g.revealed;
  g.revealed = [];
  const top = [], bottom = [];
  const byKey = new Map(rest.map((c) => [c.key, c]));
  const keys = [...order.filter((k) => byKey.has(k)), ...rest.map((c) => c.key).filter((k) => !order.includes(k))];
  for (const k of keys) {
    const c = byKey.get(k);
    const d = dest[k] || (g.lookKind === 'reveal' ? 'bottomRandom' : 'top');
    if (d === 'top') top.push(c);
    else if (d === 'bottom' || d === 'bottomRandom') bottom.push(c);
    else if (d === 'battlefield') enterBf(g, c, isLandFn ? isLandFn(c) : null);
    else if (d === 'command') g.command.push(c);
    else g[d].push(c);
  }
  // "rivela finché": le carte non prese vanno in fondo in ordine casuale (scelta più comune sulle carte; si può cambiare a mano)
  const rnd = g.lookKind === 'reveal' || Object.values(dest).includes('bottomRandom');
  g.library = [...top, ...g.library, ...(rnd ? shuffle(bottom) : bottom)];
  g.lookKind = null;
  return g;
}
/** Cerca nel grimorio: la carta scelta va nella zona indicata, poi si mescola (come quasi tutti i tutor). */
export function tutor(g, key, zone, { shuffleAfter = true, isLandFn = null } = {}) {
  const i = g.library.findIndex((c) => c.key === key);
  if (i < 0) return g;
  const [c] = g.library.splice(i, 1);
  if (zone === 'battlefield') enterBf(g, c, isLandFn ? isLandFn(c) : null); else if (zone === 'libraryTop') g.library.unshift(c); else g[zone].push(c);
  if (shuffleAfter && zone !== 'libraryTop') g.library = shuffle(g.library);
  ev(g, 'tutor', { id: c.id, to: zone });
  return g;
}
/** Dado a N facce o moneta (n = 2): casuale con crypto, se disponibile. */
export function roll(g, sides) { const v = rnd(sides) + 1; ev(g, sides === 2 ? 'coin' : 'roll', { sides, value: v }); return v; }

/** Annulla: si salva lo stato prima di ogni azione (al massimo 60 passi). */
const snap = (g) => JSON.stringify({ ...g, undo: undefined });
export function checkpoint(g) { (g.undo ||= []).push(snap(g)); if (g.undo.length > 60) g.undo.shift(); return g; }
export function undo(g) {
  const prev = g.undo?.pop();
  if (!prev) return false;
  const keepUndo = g.undo;
  for (const k of Object.keys(g)) delete g[k];
  Object.assign(g, JSON.parse(prev), { undo: keepUndo });
  ev(g, 'undo');
  return true;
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
