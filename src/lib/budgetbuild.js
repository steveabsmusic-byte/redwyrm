// "Genera" per Commander basato sull'uso reale: si parte dal mazzo medio di EDHREC (le carte più giocate con il
// comandante nel bracket scelto), poi si rispetta il budget sostituendo le carte troppo care con la carta dello
// stesso tipo usata da più giocatori (percentuale di mazzi su EDHREC) che rientra nel limite.
// Facoltativo: aggiunge le novità che i giocatori stanno già usando molto, e considera gratis le carte possedute.
import { averageDeck, commanderRecs } from './edhrec.js';
import { isLand, isBasic } from './deckstats.js';

const TYPES = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment'];
/** Tipo per le sostituzioni: una terra si scambia con una terra, una creatura con una creatura... */
export const slotType = (c) => (isLand(c) ? 'Land' : TYPES.find((x) => new RegExp(`\\b${x}\\b`).test((c.tl || '').split(' // ')[0])) || 'Other');
export const NEW_MIN_INCLUSION = 0.2;

/**
 * @param {object} opts { bracket, maxCard (€|null), maxTotal (€|null), includeNew, owned (Map id->riga|null), name }
 * @returns {{deck, swaps:number, newAdded:number, total:number, over:number, unknown:number}}
 */
export async function buildForCommander(engine, commander, { bracket = '', maxCard = null, maxTotal = null, includeNew = false, owned = null, name } = {}) {
  const { deck } = await averageDeck(engine, commander, bracket, name);
  let recs = null;
  try { recs = await commanderRecs(engine, commander, bracket); } catch { /* senza liste: solo il mazzo medio */ }

  const identity = new Set(commander.ci || []);
  const cost = (c) => (owned?.has(c.id) ? 0 : c.eur ?? null);
  const fitsCard = (c) => maxCard == null || isBasic(c) || (cost(c) != null && cost(c) <= maxCard);
  const legal = (c) => (c.leg || []).includes('commander') && (c.ci || []).every((x) => identity.has(x)) && !c.fun && c.id !== commander.id;

  // quanti giocatori usano ogni carta con questo comandante (dalle liste EDHREC)
  const pool = new Map();
  const newCards = [];
  for (const l of recs?.lists || []) {
    for (const it of l.items) {
      const old = pool.get(it.card.id);
      if (!old || it.inclusion > old.inclusion) pool.set(it.card.id, it);
      if (l.header === 'New Cards') newCards.push(it);
    }
  }
  const incl = (id) => pool.get(id)?.inclusion ?? 0;
  const cards = deck.cards;
  const has = (id) => !!cards[id];
  const candidates = (type, ok) => [...pool.values()]
    .filter((x) => !has(x.card.id) && legal(x.card) && !isBasic(x.card) && slotType(x.card) === type && ok(x.card))
    .sort((a, b) => b.inclusion - a.inclusion || b.synergy - a.synergy);
  const swap = (out, inn) => { delete cards[out]; cards[inn] = 1; };

  // 1. novità molto giocate al posto della carta dello stesso tipo meno giocata
  let newAdded = 0;
  if (includeNew) {
    for (const it of newCards.sort((a, b) => b.inclusion - a.inclusion)) {
      if (it.inclusion < NEW_MIN_INCLUSION || has(it.card.id) || !legal(it.card) || !fitsCard(it.card)) continue;
      const type = slotType(it.card);
      const worst = Object.keys(cards).map((id) => engine.byId.get(id))
        .filter((c) => c && !isBasic(c) && slotType(c) === type && incl(c.id) < it.inclusion)
        .sort((a, b) => incl(a.id) - incl(b.id))[0];
      if (!worst) continue;
      swap(worst.id, it.card.id);
      newAdded++;
    }
  }

  // 2. limite per carta
  let swaps = 0;
  for (const id of Object.keys(cards)) {
    const c = engine.byId.get(id);
    if (!c || fitsCard(c)) continue;
    const alt = candidates(slotType(c), fitsCard)[0];
    if (alt) { swap(id, alt.card.id); swaps++; }
  }

  // 3. limite totale: si cambia la carta più cara che ha un'alternativa più economica dello stesso tipo, la più giocata
  const total = () => Object.entries(cards).reduce((s, [id, q]) => s + (cost(engine.byId.get(id) || {}) ?? 0) * q, 0);
  if (maxTotal != null) {
    const tried = new Set();
    for (let guard = 0; guard < 200 && total() > maxTotal; guard++) {
      const pricey = Object.keys(cards).map((id) => engine.byId.get(id))
        .filter((c) => c && !isBasic(c) && !tried.has(c.id) && (cost(c) ?? 0) > 0)
        .sort((a, b) => cost(b) - cost(a))[0];
      if (!pricey) break;
      tried.add(pricey.id);
      const alt = candidates(slotType(pricey), (x) => fitsCard(x) && cost(x) != null && cost(x) < cost(pricey))[0];
      if (alt) { swap(pricey.id, alt.card.id); tried.add(alt.card.id); swaps++; }
    }
  }
  const unknown = Object.keys(cards).filter((id) => { const c = engine.byId.get(id); return c && !isBasic(c) && cost(c) == null; }).length;
  const tot = total();
  const overCards = Object.keys(cards).filter((id) => { const c = engine.byId.get(id); return c && !fitsCard(c); }).length;
  return { deck, swaps, newAdded, total: tot, over: maxTotal != null ? Math.max(0, tot - maxTotal) : 0, overCards, unknown };
}

// ---------- impostazioni del budget (su questo dispositivo) ----------
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
export function readBudget() {
  let b = {};
  try { b = JSON.parse(localStorage.getItem('rw.budget') || '{}'); } catch { /* valori predefiniti */ }
  return { card: num(b.card), total: num(b.total), includeNew: b.includeNew !== false, preferOwned: !!b.preferOwned };
}
export function saveBudget(b) { try { localStorage.setItem('rw.budget', JSON.stringify(b)); } catch { /* niente archivio */ } }
/** La carta rientra nel limite per carta? (le terre base sempre; senza prezzo noto no, se c'è un limite) */
export const withinBudget = (c, b, owned) => b.card == null || isBasic(c) || (b.preferOwned && owned?.has(c.id)) || (c.eur != null && c.eur <= b.card);
