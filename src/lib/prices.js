// Prezzi per mercato: il più basso tra tutte le stampe non foil di ogni carta (dati MTGJSON / CardTrader).
const enc = (n) => encodeURIComponent(n);
export const MARKETS = [
  { id: 'cm', name: 'Cardmarket', region: 'EU', url: (n, l) => `https://www.cardmarket.com/${l === 'en' ? 'en' : l}/Magic/Products/Search?searchString=${enc(n)}` },
  { id: 'ct', name: 'CardTrader', region: 'EU', url: (n, l) => `https://www.cardtrader.com/${l}/magic?q=${enc(n)}` },
  { id: 'tcg', name: 'TCGplayer', region: 'US', url: (n) => `https://www.tcgplayer.com/search/magic/product?q=${enc(n)}` },
  { id: 'ck', name: 'Card Kingdom', region: 'US', url: (n) => `https://www.cardkingdom.com/catalog/search?search=header&filter%5Bname%5D=${enc(n)}` },
  { id: 'mp', name: 'Mana Pool', region: 'US', url: () => 'https://manapool.com/' },
  { id: 'cs', name: 'Cardsphere', region: 'US', url: (n) => `https://www.cardsphere.com/search?q=${enc(n)}` },
];
export const marketName = (id) => MARKETS.find((m) => m.id === id)?.name || id;
const CM_LANGS = new Set(['it', 'en', 'es', 'fr', 'de']);
export const marketUrl = (id, name, lang) => MARKETS.find((m) => m.id === id)?.url(name, CM_LANGS.has(lang) ? lang : 'en');

/** Converte centesimi nella valuta scelta (EUR o USD) col cambio BCE del giorno. */
export function convert(prices, cents, from, to) {
  if (cents == null) return null;
  const v = cents / 100;
  if (from === to) return v;
  const r = prices?.fx?.USD;
  if (!r) return null;
  return from === 'USD' ? v / r : v * r;
}
export const money = (v, cur) => (v == null ? '—' : `${cur === 'USD' ? '$' : '€'}${v.toFixed(2)}`);

/** Prezzi di una carta: [{ id, name, value (nella valuta scelta), native, nativeCur }] dal più basso. */
export function cardMarketPrices(prices, cardId, cur = 'EUR') {
  const row = prices?.p?.[cardId];
  if (!row) return [];
  return MARKETS.filter((m) => row[m.id] != null).map((m) => {
    const nativeCur = prices.cur[m.id];
    return { id: m.id, name: m.name, region: m.region, native: row[m.id] / 100, nativeCur, value: convert(prices, row[m.id], nativeCur, cur) };
  }).sort((a, b) => (a.value ?? 1e9) - (b.value ?? 1e9));
}

/**
 * Costo del mazzo su ogni mercato e combinazione più economica (ogni carta dal mercato dove costa meno).
 * markets: limita ai mercati scelti dall'utente (es. solo quelli europei).
 */
export function deckMarketCosts(prices, deck, cur = 'EUR', markets = null) {
  const ids = [...deck.commander.map((id) => [id, 1]), ...Object.entries(deck.cards)];
  const use = MARKETS.filter((m) => !markets || markets.includes(m.id));
  const per = Object.fromEntries(use.map((m) => [m.id, { total: 0, missing: 0 }]));
  const best = { total: 0, missing: 0, by: {}, picks: {} };
  for (const [id, q] of ids) {
    const list = cardMarketPrices(prices, id, cur).filter((x) => per[x.id] && x.value != null);
    for (const m of use) {
      const x = list.find((z) => z.id === m.id);
      if (x) per[m.id].total += x.value * q; else per[m.id].missing += q;
    }
    if (list.length) {
      const b = list[0];
      best.total += b.value * q;
      best.by[b.id] = (best.by[b.id] || 0) + b.value * q;
      best.picks[id] = b.id;
    } else best.missing += q;
  }
  const markets_ = use.map((m) => ({ id: m.id, name: m.name, region: m.region, ...per[m.id] })).filter((m) => m.total > 0)
    .sort((a, b) => a.missing - b.missing || a.total - b.total);
  return { markets: markets_, best };
}

// ----------------------------------------------------------------- preferenze (valuta e mercati considerati)
const KEY = 'rw.prices';
export function getPriceSettings() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) return { cur: v.cur || 'EUR', markets: v.markets || MARKETS.map((m) => m.id) }; } catch {}
  return { cur: 'EUR', markets: MARKETS.map((m) => m.id) };
}
export function setPriceSettings(v) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {}
  window.dispatchEvent(new Event('rw-prices'));
}
