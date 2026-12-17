// Parte "pura" del riconoscimento dell'edizione (senza browser): formato delle stampe e lettura del codice del set.
// riga compatta delle stampe: [id, set, numero, rarità, data, segni, eur, eurFoil, usd, usdFoil, artista, illustrazione, lingua, facce]
export const P = { id: 0, set: 1, cn: 2, rar: 3, date: 4, flags: 5, eur: 6, eurFoil: 7, lang: 12 };

/** Codice del set e numero letti in basso a sinistra, confrontati con le stampe della carta. */
export function parseCollector(text, prints) {
  const up = String(text || '').toUpperCase().replace(/[•·*]/g, ' ');
  const codes = new Set(prints.map((p) => String(p[P.set]).toUpperCase()));
  const tokens = up.split(/[^A-Z0-9★]+/).filter(Boolean);
  const nums = tokens.map((x) => x.match(/^0*(\d{1,4})[A-Z★]?$/)?.[1]).filter(Boolean);
  for (const tk of tokens) {
    if (!codes.has(tk)) continue;
    const inSet = prints.filter((p) => String(p[P.set]).toUpperCase() === tk);
    const byNum = inSet.filter((p) => nums.includes(String(p[P.cn]).replace(/^0+/, '').replace(/[^0-9]/g, '')));
    if (byNum.length === 1) return { set: tk, cn: byNum[0][P.cn], match: byNum[0] };
    if (inSet.length === 1 && !nums.length) return { set: tk, cn: inSet[0][P.cn], match: inSet[0] };
    return { set: tk, cn: null, match: null, options: byNum.length ? byNum : inSet };
  }
  return null;
}

