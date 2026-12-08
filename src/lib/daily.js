// Usata dall'app e dai test.
/** Unisce ai dati delle carte quelli che cambiano ogni giorno (prezzo minimo e popolarità). */
export function mergeDaily(cards, daily) {
  if (!daily) return cards;
  for (const c of cards) {
    const d = daily[c.id];
    if (d) { c.eur = d[0]; c.usd = d[1]; c.er = d[2]; }
  }
  return cards;
}

