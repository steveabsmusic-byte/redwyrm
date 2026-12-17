// Motore di ricerca offline multilingue. Nessuna IA, nessuna rete: solo il database locale.
import { GLOSSARY, COLOR_WORDS, RARITY_WORDS, BASE_TYPES } from './glossary.js';

export const LANGS = ['it', 'es', 'fr', 'de', 'pt', 'ja'];
const WUBRG = ['W', 'U', 'B', 'R', 'G'];
const RARITY_ORDER = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 4 };

export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`]/g, "'")
    .trim();
}

// Radice semplice per singolari/plurali (drago/draghi, orso/orsi, segnalino/segnalini, dragons/dragon).
export function stem(w) {
  w = norm(w);
  if (!/^[a-z]+$/.test(w)) return w; // non latino (es. giapponese): nessuna modifica
  if (w.length > 4 && w.endsWith('s')) w = w.slice(0, -1);
  let s = w.replace(/[aeiou]+$/, '');
  s = s.replace(/h$/, '');
  return s.length >= 3 ? s : w;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class SearchEngine {
  /**
   * @param {{cards: any[], dict?: any, lnames?: Record<string,string[]>, ltext?: Record<string,[string,string,string]>}} data
   */
  constructor({ cards, dict = { types: {}, keywords: {} }, lnames = {}, ltext = {} }) {
    this.cards = cards;
    this.byId = new Map(cards.map((c) => [c.id, c]));
    this.ltext = ltext;
    this.lnames = lnames; // nomi tradotti per lingua: [it, es, fr, de, pt, ja]
    // campi normalizzati pre-calcolati
    for (const c of cards) {
      c._n = norm(c.n);
      c._lnRaw = (lnames[c.id] || []).filter(Boolean);
      c._ln = c._lnRaw.map(norm);
      c._tl = norm(c.tl);
      c._ot = norm(c.ot);
      c._kw = (c.kw || []).map(norm);
      const lt = ltext[c.id];
      c._lt = lt ? norm(`${lt[1]}\n${lt[2]}`) : '';
    }

    // ---- indice termini: parola/frase normalizzata -> interpretazioni ----
    this.terms = new Map(); // radice -> [{kind, value, label}]
    this.exact = new Map(); // parola esatta -> [...] (ha la precedenza: evita "mano" = "mana")
    const push = (map, k, interp) => {
      const list = map.get(k) || [];
      if (!list.some((x) => x.kind === interp.kind && String(x.value) === String(interp.value))) list.push(interp);
      map.set(k, list);
    };
    const add = (key, interp) => {
      key = norm(key);
      if (!key) return;
      push(this.exact, key, interp);
      if (!key.includes(' ') && /^[a-z]+$/.test(key)) push(this.terms, stem(key), interp);
    };
    // tipi e parole chiave inglesi presi direttamente dalle carte
    const enTypes = new Set();
    for (const c of cards) for (const w of c.tl.split(/[\s—/]+/)) if (/^[A-Z][a-zA-Z'-]+$/.test(w)) enTypes.add(w);
    for (const t of enTypes) add(t, { kind: 'type', value: t, label: t });
    const enKw = new Set(cards.flatMap((c) => c.kw || []));
    for (const k of enKw) add(k, { kind: 'kw', value: k, label: k });
    // tipi e parole chiave nelle altre lingue, ricavati dalle stampe ufficiali
    for (const l of LANGS) {
      for (const [loc, en] of Object.entries(dict.types?.[l] || {})) add(loc, { kind: 'type', value: en, label: en });
      for (const [loc, en] of Object.entries(dict.keywords?.[l] || {})) add(loc, { kind: 'kw', value: en, label: en });
    }
    for (const [en, words] of Object.entries(BASE_TYPES)) for (const w of words) add(w, { kind: 'type', value: en, label: en });
    for (const g of GLOSSARY) for (const words of Object.values(g.w)) for (const w of words) add(w, { kind: 'oracle', value: g.id, re: g.re, label: g.id });
    for (const [c, words] of Object.entries(COLOR_WORDS)) for (const w of words) add(w, { kind: 'color', value: c, label: c });
    for (const [r, words] of Object.entries(RARITY_WORDS)) for (const w of words) add(w, { kind: 'rarity', value: r, label: r });
    this.phrases = [...this.exact.keys()].filter((k) => k.includes(' ')).sort((a, b) => b.length - a.length);
  }

  lookup(word) {
    const w = norm(word);
    return this.exact.get(w) || this.terms.get(stem(w)) || [];
  }

  // ---------- parsing della query ----------
  parse(query) {
    let q = norm(query)
      .replace(/([+-]\d+|[+-]x)\s*[/ ]\s*([+-]\d+|[+-]x)/g, '$1/$2'); // "+1 +1" -> "+1/+1"
    const clauses = [];
    const understood = [];

    // 1) espressioni con operatore: t:drago, mv>=3, c:rg, "frase tra virgolette", -esclusione
    const opRe = /(-?)([a-z]+)(:|>=|<=|!=|=|>|<)("[^"]*"|\S+)/g;
    q = q.replace(opRe, (m, neg, key, op, val) => {
      val = val.replace(/^"|"$/g, '');
      clauses.push({ neg: !!neg, key, op, val });
      return ' ';
    });
    q = q.replace(/(-?)"([^"]+)"/g, (m, neg, phrase) => {
      clauses.push({ neg: !!neg, key: 'text', op: ':', val: phrase });
      return ' ';
    });

    // 2) frasi del dizionario (es. "legame vitale", "non comune", "punti vita")
    const terms = [];
    for (const p of this.phrases) {
      const re = new RegExp(`(^|\\s)${escapeRe(p)}(?=\\s|$)`);
      if (re.test(q)) {
        terms.push({ raw: p, interps: this.exact.get(p) });
        q = q.replace(re, ' ');
      }
    }
    // 3) parole singole (parole vuote ignorate)
    const STOP = new Set(['con', 'di', 'del', 'della', 'delle', 'dei', 'e', 'il', 'la', 'le', 'lo', 'gli', 'i', 'un', 'una', 'che', 'per', 'a', 'in', 'carte', 'carta', 'with', 'the', 'of', 'and', 'a', 'an', 'cards', 'card', 'de', 'y', 'el', 'los', 'las', 'du', 'des', 'et', 'mit', 'und', 'der', 'die', 'das', 'com', 'o', 'os', 'as', 'que', 'mazzo', 'deck']);
    for (const w of q.split(/\s+/).filter(Boolean)) {
      if (STOP.has(w)) continue;
      if (/^[+-]?(\d+|x)\/[+-]?(\d+|x)$/.test(w)) { terms.push({ raw: w, interps: [{ kind: 'literal', value: w, label: w }] }); continue; }
      const neg = w.startsWith('-') && w.length > 1;
      const word = neg ? w.slice(1) : w;
      terms.push({ raw: word, neg, interps: this.lookup(word) });
    }
    for (const t of terms) for (const i of t.interps) understood.push({ kind: i.kind, label: i.label, from: t.raw });
    return { clauses, terms, understood };
  }

  // ---------- valutazione ----------
  colorSet(val) {
    val = norm(val);
    const out = new Set();
    for (const [c, words] of Object.entries(COLOR_WORDS)) if (words.map(norm).includes(val)) out.add(c);
    if (out.size) return out;
    const guilds = { azorius: 'wu', dimir: 'ub', rakdos: 'br', gruul: 'rg', selesnya: 'gw', orzhov: 'wb', izzet: 'ur', golgari: 'bg', boros: 'rw', simic: 'gu' };
    if (guilds[val]) val = guilds[val];
    for (const ch of val.toUpperCase()) if ('WUBRGC'.includes(ch)) out.add(ch);
    return out;
  }

  clause(c, { key, op, val }) {
    const numCmp = (x) => {
      if (x == null || x === '' || isNaN(Number(x))) return false;
      const a = Number(x), b = Number(val);
      return { ':': a === b, '=': a === b, '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b, '!=': a !== b }[op];
    };
    switch (key) {
      case 't': case 'type': {
        const terms = this.lookup(val);
        const en = terms.filter((x) => x.kind === 'type').map((x) => norm(x.value));
        const targets = en.length ? en : [norm(val)];
        return targets.some((t) => new RegExp(`\\b${escapeRe(t)}`).test(c._tl));
      }
      case 'o': case 'oracle': case 'text': {
        const g = this.lookup(val).find((x) => x.kind === 'oracle');
        if (g) return g.re.test(c.ot.toLowerCase());
        return c._ot.includes(norm(val)) || c._lt.includes(norm(val));
      }
      case 'kw': case 'keyword': {
        const k = this.lookup(val).filter((x) => x.kind === 'kw').map((x) => norm(x.value));
        return (k.length ? k : [norm(val)]).some((x) => c._kw.includes(x));
      }
      case 'c': case 'color': {
        const want = this.colorSet(val), have = new Set(c.c.length ? c.c : ['C']);
        if (op === '=') return want.size === have.size && [...want].every((x) => have.has(x));
        if (op === '<=' || op === '<') return [...have].every((x) => want.has(x));
        return [...want].every((x) => have.has(x));
      }
      case 'id': case 'identity': case 'ci': {
        const want = this.colorSet(val);
        return c.ci.every((x) => want.has(x)); // stile Commander: identità contenuta
      }
      case 'mv': case 'cmc': case 'cmm': return numCmp(c.mv);
      case 'pow': case 'power': case 'forza': return numCmp(c.p);
      case 'tou': case 'toughness': case 'cos': return numCmp(c.t);
      case 'loy': return numCmp(c.l);
      case 'eur': return numCmp(c.eur);
      case 'usd': return numCmp(c.usd);
      case 'r': case 'rarity': {
        const r = Object.entries(RARITY_WORDS).find(([, ws]) => ws.map(norm).includes(norm(val)))?.[0] || val;
        if (op === ':' || op === '=') return c.r === r;
        const a = RARITY_ORDER[c.r] ?? 0, b = RARITY_ORDER[r] ?? 0;
        return { '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b }[op];
      }
      case 's': case 'set': case 'e': return c.s === val;
      case 'f': case 'format': case 'legal': return (c.leg || []).includes(val);
      case 'is':
        if (val === 'funny') return !!c.fun;
        if (val === 'commander') return /legendary/i.test(c.tl) && /creature/i.test(c.tl) || /can be your commander/i.test(c.ot);
        if (val === 'gamechanger' || val === 'gc') return !!c.gc;
        return false;
      case 'name': case 'n': return c._n.includes(norm(val)) || c._ln.some((x) => x.includes(norm(val)));
      default: return c._ot.includes(norm(`${key}${op}${val}`));
    }
  }

  // punteggio di una parola libera su una carta (0 = non corrisponde)
  termScore(c, t) {
    let best = 0;
    for (const i of t.interps) {
      let s = 0;
      if (i.kind === 'type' && new RegExp(`\\b${escapeRe(norm(i.value))}\\b`).test(c._tl)) s = 6;
      else if (i.kind === 'kw' && c._kw.includes(norm(i.value))) s = 6;
      else if (i.kind === 'oracle' && i.re.test(c.ot.toLowerCase())) s = 4;
      else if (i.kind === 'color' && (i.value === 'C' ? c.c.length === 0 : c.c.includes(i.value))) s = 4;
      else if (i.kind === 'rarity' && c.r === i.value) s = 4;
      else if (i.kind === 'literal' && c.ot.toLowerCase().includes(i.value)) s = 5;
      // tribale: anche le carte che nominano il tipo nel testo (sinergia), con peso minore
      else if (i.kind === 'type' && new RegExp(`\\b${escapeRe(norm(i.value))}s?\\b`).test(c._ot)) s = 3;
      best = Math.max(best, s);
    }
    const w = norm(t.raw);
    if (w.length >= 2) {
      // se la parola ha un significato preciso (colore, tipo, abilità…), nel nome deve comparire come parola intera:
      // "verde" non deve trovare "Verdetto"
      const nameHit = t.interps.length
        ? (x) => new RegExp(`(^|[^\\p{L}])${escapeRe(w)}($|[^\\p{L}])`, 'u').test(x)
        : (x) => x.includes(w);
      if (nameHit(c._n) || c._ln.some(nameHit)) best = Math.max(best, 8);
      else if (w.length >= 3 && new RegExp(`(^|[^a-z])${escapeRe(w)}`).test(c._ot)) best = Math.max(best, 2);
      else if (w.length >= 3 && c._lt.includes(w)) best = Math.max(best, 2);
    }
    return best;
  }

  search(query, { order = 'relevance', limit = 200, includeFunny = false } = {}) {
    const parsed = this.parse(query);
    const full = norm(query);
    const funnyAsked = parsed.clauses.some((c) => c.key === 'is' && c.val === 'funny');
    const results = [];
    if (!parsed.clauses.length && !parsed.terms.length) return { results: [], parsed, total: 0 };

    for (const c of this.cards) {
      if (c.fun && !includeFunny && !funnyAsked) continue;
      let ok = true;
      for (const cl of parsed.clauses) if (this.clause(c, cl) === cl.neg) { ok = false; break; }
      if (!ok) continue;
      let score = 1;
      for (const t of parsed.terms) {
        const s = this.termScore(c, t);
        if (t.neg ? s > 0 : s === 0) { ok = false; break; }
        score += s;
      }
      if (!ok) continue;
      if (full && (c._n === full || c._ln.includes(full))) score += 100; // nome esatto in qualsiasi lingua
      else if (full.length >= 3 && (c._n.startsWith(full) || c._ln.some((x) => x.startsWith(full)))) score += 30;
      results.push({ card: c, score });
    }

    const pop = (c) => (c.er == null ? 1e9 : c.er);
    const sorters = {
      relevance: (a, b) => b.score - a.score || pop(a.card) - pop(b.card) || a.card.n.localeCompare(b.card.n),
      popular: (a, b) => pop(a.card) - pop(b.card),
      name: (a, b) => a.card.n.localeCompare(b.card.n),
      mv: (a, b) => a.card.mv - b.card.mv || a.card.n.localeCompare(b.card.n),
      newest: (a, b) => (b.card.rel || '').localeCompare(a.card.rel || ''),
      oldest: (a, b) => (a.card.rel || '').localeCompare(b.card.rel || ''),
      price_desc: (a, b) => (b.card.eur ?? -1) - (a.card.eur ?? -1),
      price_asc: (a, b) => (a.card.eur ?? 1e9) - (b.card.eur ?? 1e9),
      rarity: (a, b) => (RARITY_ORDER[b.card.r] ?? 0) - (RARITY_ORDER[a.card.r] ?? 0),
    };
    results.sort(sorters[order] || sorters.relevance);
    return { results: results.slice(0, limit), total: results.length, parsed };
  }

  // suggerimenti istantanei mentre si scrive (nomi in tutte le lingue)
  autocomplete(prefix, max = 8) {
    const p = norm(prefix);
    if (p.length < 2) return [];
    const out = [];
    for (const c of this.cards) {
      const i = c._n.startsWith(p) ? -1 : c._ln.findIndex((x) => x.startsWith(p));
      if (i === -1 && c._n.startsWith(p)) out.push({ card: c, label: c.n });
      else if (i >= 0) out.push({ card: c, label: `${c._lnRaw[i]} → ${c.n}` });
      if (out.length >= 200) break;
    }
    const pop = (c) => (c.er == null ? 1e9 : c.er);
    return out.sort((a, b) => pop(a.card) - pop(b.card)).slice(0, max);
  }
}
