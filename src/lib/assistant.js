// Assistente del giocatore: sinergie e combo, gratis e offline.
// Non inventa nulla: ogni consiglio nasce dal testo ufficiale delle carte (temi) o da combo catalogate
// da Commander Spellbook, e ogni carta suggerita mostra il motivo per cui è stata scelta.

export const THEMES = {
  counters: { re: /\+1\/\+1 counter|\bproliferate\b|\bcounters? on\b/, label: { it: 'segnalini +1/+1', en: '+1/+1 counters', es: 'contadores +1/+1', fr: 'marqueurs +1/+1', de: '+1/+1-Marken', pt: 'marcadores +1/+1', ja: '+1/+1カウンター' } },
  tokens: { re: /\bcreate[^.]*\btokens?\b|\btokens? you control\b|\bpopulate\b/, label: { it: 'pedine', en: 'tokens', es: 'fichas', fr: 'jetons', de: 'Spielsteine', pt: 'fichas', ja: 'トークン' } },
  sacrifice: { re: /\bsacrifice (a|an|another|two|three|x|any number)\b|\bwhenever [^.]*\bdies\b/, label: { it: 'sacrificio', en: 'sacrifice', es: 'sacrificio', fr: 'sacrifice', de: 'Opfern', pt: 'sacrifício', ja: '生け贄' } },
  graveyard: { re: /\bfrom your graveyard\b|\bmill\b|\bcards? in your graveyard\b|\bflashback\b|\bescape\b|\bunearth\b|\breturn target [^.]*card from your graveyard/, label: { it: 'cimitero', en: 'graveyard', es: 'cementerio', fr: 'cimetière', de: 'Friedhof', pt: 'cemitério', ja: '墓地' } },
  lifegain: { re: /\bgains? (\d+|x|that much|life)\b[^.]*life|\bwhenever you gain life\b|\blifelink\b/, label: { it: 'guadagno vita', en: 'lifegain', es: 'ganar vida', fr: 'gain de vie', de: 'Lebensgewinn', pt: 'ganho de vida', ja: 'ライフ獲得' } },
  spells: { re: /\binstant (or|and) sorcery\b|\bnoncreature spell\b|\bmagecraft\b|\bprowess\b/, label: { it: 'magie istantanee/stregonerie', en: 'spellslinger', es: 'hechizos', fr: 'sorts', de: 'Zaubersprüche', pt: 'mágicas', ja: '呪文' } },
  artifacts: { re: /\bartifacts?\b/, label: { it: 'artefatti', en: 'artifacts', es: 'artefactos', fr: 'artefacts', de: 'Artefakte', pt: 'artefatos', ja: 'アーティファクト' } },
  enchantments: { re: /\benchantments?\b|\bconstellation\b/, label: { it: 'incantesimi', en: 'enchantments', es: 'encantamientos', fr: 'enchantements', de: 'Verzauberungen', pt: 'encantamentos', ja: 'エンチャント' } },
  landfall: { re: /\blandfall\b|\bwhenever a land[^.]*enters\b|\bplay an additional land\b/, label: { it: 'terre (landfall)', en: 'landfall', es: 'aterrizaje', fr: 'atterrissage', de: 'Landung', pt: 'queda de terreno', ja: '上陸' } },
  etb: { re: /\bwhen(ever)? [^.]*\benters\b|\bexile [^.]*\breturn (it|that card|them) to the battlefield\b/, label: { it: 'effetti all\'entrata', en: 'enter effects', es: 'efectos al entrar', fr: 'effets d\'arrivée', de: 'Eintritts-Effekte', pt: 'efeitos ao entrar', ja: '戦場に出たとき' } },
  draw: { re: /\bdraws? (a|an|two|three|four|x|that many|\w+) cards?\b/, label: { it: 'pescare carte', en: 'card draw', es: 'robar cartas', fr: 'pioche', de: 'Kartenziehen', pt: 'compra de cartas', ja: 'ドロー' } },
  ramp: { re: /\badd \{|\bsearch your library for [^.]*\bland\b|\bput [^.]*\bland cards? [^.]*onto the battlefield\b/, label: { it: 'accelerazione mana', en: 'ramp', es: 'aceleración de maná', fr: 'accélération', de: 'Mana-Beschleunigung', pt: 'aceleração de mana', ja: 'マナ加速' } },
  removal: { re: /\bdestroy target\b|\bexile target\b|\bdeals? (\d+|x) damage to (target|any|each)\b|\bdestroy all\b/, label: { it: 'rimozione', en: 'removal', es: 'eliminación', fr: 'suppression', de: 'Removal', pt: 'remoção', ja: '除去' } },
  voltron: { re: /\bequip\b|\bequipped creature\b|\benchanted creature gets\b|\bdouble strike\b/, label: { it: 'equipaggiamenti e aure', en: 'voltron', es: 'equipo y auras', fr: 'équipements et auras', de: 'Ausrüstung und Auren', pt: 'equipamentos e auras', ja: '装備とオーラ' } },
  discard: { re: /\bdiscards?\b/, label: { it: 'scartare', en: 'discard', es: 'descarte', fr: 'défausse', de: 'Abwerfen', pt: 'descarte', ja: '手札破壊' } },
  poison: { re: /\bpoison\b|\binfect\b|\btoxic\b/, label: { it: 'veleno', en: 'poison', es: 'veneno', fr: 'poison', de: 'Gift', pt: 'veneno', ja: '毒' } },
  copy: { re: /\bcop(y|ies)\b/, label: { it: 'copie', en: 'copy', es: 'copias', fr: 'copies', de: 'Kopien', pt: 'cópias', ja: 'コピー' } },
};

// collegamento parole cercate -> tema
const GLOSS_TO_THEME = {
  counter: 'counters', token: 'tokens', sacrifice: 'sacrifice', graveyard: 'graveyard', lifegain: 'lifegain', life: 'lifegain',
  draw: 'draw', spell: 'spells', discard: 'discard', poison: 'poison', copy: 'copy', mana: 'ramp', destroy: 'removal', enters: 'etb', dies: 'sacrifice',
};
const TYPE_TO_THEME = { Artifact: 'artifacts', Enchantment: 'enchantments', Land: 'landfall', Equipment: 'voltron', Aura: 'voltron', Instant: 'spells', Sorcery: 'spells' };
const NON_TRIBES = new Set(['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Redwyrmer', 'Legendary', 'Battle', 'Equipment', 'Aura', 'Basic', 'Snow', 'World', 'Tribal', 'Kindred', 'Token', 'Saga', 'Vehicle', 'Food', 'Clue', 'Treasure', 'Class', 'Case', 'Room', 'Shrine', 'Cartouche', 'Curse', 'Rune', 'Background', 'Role', 'Siege', 'Plains', 'Island', 'Swamp', 'Mountain', 'Forest']);

// abilità comuni a migliaia di carte: non indicano una strategia
const EVERGREEN = new Set(['flying', 'vigilance', 'haste', 'trample', 'deathtouch', 'lifelink', 'indestructible', 'reach', 'menace', 'first strike', 'double strike', 'hexproof', 'defender', 'flash', 'ward', 'equip', 'enchant']);

export function cardThemes(card) {
  const ot = (card.ot || '').toLowerCase();
  return Object.entries(THEMES).filter(([, t]) => t.re.test(ot)).map(([id]) => id);
}
export function creatureTypes(card) {
  const right = (card.tl || '').split(' — ')[1] || '';
  return /Creature|Kindred|Tribal/.test(card.tl) ? right.split(/\s+|\/\//).filter((w) => w && !NON_TRIBES.has(w)) : [];
}
// il testo Oracle a volte ripete il nome della carta ("Heliod, God of the Sun"): quello non indica una tribù
const ownNameOut = (card) => {
  let ot = card.ot || '';
  for (const n of [card.n, ...(card.faces || []).map((f) => f.n)]) if (n) ot = ot.split(n).join(' ');
  return ot;
};
const mentionsTribe = (card, tribe) => new RegExp(`\\b${tribe}s?\\b`, 'i').test(ownNameOut(card));
const isCommanderCandidate = (c) => (/Legendary/.test(c.tl) && /Creature/.test(c.tl)) || /can be your commander/i.test(c.ot || '');

export class Assistant {
  constructor(engine, comboData = []) {
    this.engine = engine;
    this.combos = this.expandCombos(comboData);
    this.comboByCard = new Map();
    for (const k of this.combos) for (const id of k.c) (this.comboByCard.get(id) || this.comboByCard.set(id, []).get(id)).push(k);
    this.themeCache = new Map();
  }
  /** combos.json usa tabelle (stringhe, indici delle carte) per risparmiare spazio: qui le riespandiamo. */
  expandCombos(data) {
    if (Array.isArray(data)) return data; // formato 1
    const st = data?.strings || [];
    const get = (i) => (typeof i === 'number' ? st[i] : i);
    const cards = this.engine.cards;
    const cid = (x) => (typeof x === 'number' ? cards[x]?.id : x); // formato 3: indice della carta
    return (data?.combos || []).map((k) => ({
      ...k,
      c: (k.c || []).map(cid).filter(Boolean),
      req: (k.req || []).map(get), prod: (k.prod || []).map(get), leg: (k.leg || []).map(get),
    }));
  }

  /** Aggiunge le combo dopo, quando arrivano (le carte sono già cercabili prima). */
  setCombos(comboData) {
    this.combos = this.expandCombos(comboData);
    this.comboByCard = new Map();
    for (const k of this.combos) for (const id of k.c) (this.comboByCard.get(id) || this.comboByCard.set(id, []).get(id)).push(k);
  }

  themesOf(c) {
    if (!this.themeCache.has(c.id)) this.themeCache.set(c.id, cardThemes(c));
    return this.themeCache.get(c.id);
  }

  /** Capisce una richiesta in linguaggio naturale, in qualsiasi lingua supportata. */
  understand(text) {
    const { terms, clauses } = this.engine.parse(text);
    const themes = new Map(), tribes = new Set(), colors = new Set(), seeds = [];
    let format = null;
    const fm = text.toLowerCase().match(/\b(commander|edh|standard|pioneer|modern|legacy|vintage|pauper|brawl)\b/);
    if (fm) format = fm[1] === 'edh' ? 'commander' : fm[1];
    for (const t of terms) {
      for (const i of t.interps) {
        if (i.kind === 'type') {
          if (TYPE_TO_THEME[i.value]) themes.set(TYPE_TO_THEME[i.value], 3);
          else if (!NON_TRIBES.has(i.value)) tribes.add(i.value);
        } else if (i.kind === 'oracle' && GLOSS_TO_THEME[i.value]) themes.set(GLOSS_TO_THEME[i.value], 3);
        else if (i.kind === 'kw') themes.set(`kw:${i.value}`, 2);
        else if (i.kind === 'color' && i.value !== 'C') colors.add(i.value);
      }
    }
    for (const cl of clauses) if (['c', 'color', 'id', 'identity'].includes(cl.key)) for (const x of this.engine.colorSet(cl.val)) colors.add(x);
    // carte nominate nel testo (in qualsiasi lingua). Un nome breve ("heliod") può indicare più carte:
    // prendiamo la più giocata e teniamo le altre come alternative da proporre.
    const low = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const groups = new Map(); // testo trovato -> carte
    for (const c of this.engine.cards) {
      const short = /Legendary/.test(c.tl) && c._n.includes(',') ? [c._n.split(',')[0]] : [];
      for (const n of [c._n, ...c._ln, ...short]) {
        if (n.length >= (short.includes(n) ? 4 : 5) && new RegExp(`(^|[^\\p{L}])${esc(n)}($|[^\\p{L}])`, 'u').test(low)) {
          (groups.get(n) || groups.set(n, []).get(n)).push(c);
          break;
        }
      }
    }
    // un testo contenuto in uno più lungo già trovato ("heliod" dentro "heliod, sun-crowned") non conta da solo
    const found = [...groups.keys()];
    const keys = found.filter((k) => !found.some((o) => o !== k && o.includes(k)));
    const pop = (c) => (c.er == null ? 1e9 : c.er);
    const alternatives = [];
    for (const k of keys) {
      const list = [...new Set(groups.get(k))].sort((a, b) => pop(a) - pop(b));
      if (seeds.length < 5) seeds.push(list[0].id);
      if (list.length > 1) alternatives.push({ chosen: list[0].id, others: list.slice(1, 6).map((c) => c.id) });
    }
    // una parola che è il nome di una carta trovata ("Urza") non è anche una tribù
    for (const k of keys) for (const tr of [...tribes]) if (tr.toLowerCase() === k) tribes.delete(tr);
    return { themes, tribes: [...tribes], colors: [...colors], seeds, format, alternatives };
  }

  /**
   * Consigli spiegati.
   * @param {{seeds?: string[], deck?: string[], text?: string, format?: string, colors?: string[], lang?: string, limit?: number}} req
   */
  advise(req) {
    const lang = req.lang || 'it';
    const intent = req.text ? this.understand(req.text) : { themes: new Map(), tribes: [], colors: [], seeds: [], format: null, alternatives: [] };
    const seeds = [...new Set([...(req.seeds || []), ...intent.seeds])].map((id) => this.engine.byId.get(id)).filter(Boolean);
    const deck = new Set([...(req.deck || []), ...seeds.map((c) => c.id)]);
    const format = req.format || intent.format || (seeds.some(isCommanderCandidate) ? 'commander' : null);

    // temi pesati: da richiesta + dalle carte di partenza
    const themes = new Map(intent.themes);
    const tribes = new Set(intent.tribes);
    for (const s of seeds) {
      for (const th of this.themesOf(s)) themes.set(th, (themes.get(th) || 0) + 2);
      for (const kw of s.kw || []) if (!EVERGREEN.has(kw.toLowerCase())) themes.set(`kw:${kw}`, (themes.get(`kw:${kw}`) || 0) + 1);
      for (const tr of creatureTypes(s)) if (mentionsTribe(s, tr)) tribes.add(tr);
      for (const tr of (ownNameOut(s).match(/\b([A-Z][a-z]+)s? you control\b/g) || []).map((m) => m.split(' ')[0].replace(/s$/, ''))) if (!NON_TRIBES.has(tr) && this.engine.lookup(tr).some((x) => x.kind === 'type')) tribes.add(tr);
    }
    themes.delete('removal'); // la rimozione è una necessità, non una sinergia: la proponiamo a parte

    // identità di colore
    let identity = null;
    const commander = seeds.find(isCommanderCandidate);
    if (format === 'commander' && commander) identity = new Set(commander.ci);
    else if (intent.colors.length || (req.colors || []).length) identity = new Set([...intent.colors, ...(req.colors || [])]);
    else if (seeds.length) identity = new Set(seeds.flatMap((s) => s.ci));

    const legal = (c) => !format || (c.leg || []).includes(format);
    const inIdentity = (c) => !identity || c.ci.every((x) => identity.has(x));
    const pop = (c) => (c.er == null ? 0 : Math.max(0, 2.2 - Math.log10(c.er) / 2)); // 0..~2

    const scored = [];
    const removal = [];
    for (const c of this.engine.cards) {
      if (deck.has(c.id) || c.fun || /Basic Land/.test(c.tl) || !legal(c) || !inIdentity(c)) continue;
      const ct = this.themesOf(c);
      const reasons = [];
      let s = 0;
      for (const th of ct) if (themes.has(th)) { s += themes.get(th); reasons.push({ kind: 'theme', id: th }); }
      for (const kw of c.kw || []) if (themes.has(`kw:${kw}`)) { s += themes.get(`kw:${kw}`); reasons.push({ kind: 'kw', id: kw }); }
      for (const tr of tribes) {
        if (creatureTypes(c).includes(tr)) { s += 5; reasons.push({ kind: 'tribe', id: tr }); }
        else if (mentionsTribe(c, tr)) { s += 4; reasons.push({ kind: 'tribe-payoff', id: tr }); }
      }
      const combos = (this.comboByCard.get(c.id) || []).filter((k) => k.c.some((id) => deck.has(id)));
      if (combos.length) { s += 6; reasons.push({ kind: 'combo', id: combos[0].id }); }
      if (s > 0) scored.push({ card: c, score: s + pop(c), reasons });
      else if (ct.includes('removal') && (seeds.length || themes.size || tribes.size)) removal.push({ card: c, score: pop(c), reasons: [{ kind: 'theme', id: 'removal' }] });
    }
    scored.sort((a, b) => b.score - a.score);
    removal.sort((a, b) => b.score - a.score);
    const limit = req.limit || 12;
    const group = (pred) => scored.filter((x) => pred(x.card)).slice(0, limit);

    return {
      lang,
      format,
      identity: identity ? [...identity] : null,
      commander: commander || null,
      alternatives: (intent.alternatives || []).map((a) => ({ chosen: this.engine.byId.get(a.chosen), others: a.others.map((id) => this.engine.byId.get(id)) })),
      seeds,
      themes: [...themes.entries()].sort((a, b) => b[1] - a[1]).map(([id, w]) => ({ id, w, label: this.themeLabel(id, lang) })),
      tribes: [...tribes],
      picks: {
        creatures: group((c) => /Creature/.test(c.tl)),
        spells: group((c) => /Instant|Sorcery/.test(c.tl)),
        permanents: group((c) => !/Creature|Instant|Sorcery|Land/.test(c.tl)),
        lands: group((c) => /Land/.test(c.tl)),
        removal: removal.slice(0, 8),
      },
      commanders: format === 'commander' && !commander
        ? scored.filter((x) => isCommanderCandidate(x.card)).slice(0, 6)
        : [],
      combos: this.findCombos([...deck], identity, format),
    };
  }

  /** Combo presenti nel mazzo e combo a cui manca una sola carta. */
  findCombos(deckIds, identity, format) {
    const deck = new Set(deckIds);
    const seen = new Set(), complete = [], oneAway = [], twoAway = [];
    for (const id of deck) {
      for (const k of this.comboByCard.get(id) || []) {
        if (seen.has(k.id)) continue;
        seen.add(k.id);
        if (identity && ![...k.ci].every((x) => identity.has(x) || x === 'C')) continue;
        if (format && k.leg.length && !k.leg.includes(format === 'commander' ? 'commander' : format)) continue;
        const missing = k.c.filter((x) => !deck.has(x));
        const entry = { combo: k, cards: k.c.map((x) => this.engine.byId.get(x)), missing: missing.map((x) => this.engine.byId.get(x)) };
        if (!missing.length) complete.push(entry);
        else if (missing.length === 1) oneAway.push(entry);
        else if (missing.length === 2) twoAway.push(entry);
      }
    }
    const byPop = (a, b) => (b.combo.pop || 0) - (a.combo.pop || 0);
    return { complete: complete.sort(byPop).slice(0, 20), oneAway: oneAway.sort(byPop).slice(0, 20), twoAway: twoAway.sort(byPop).slice(0, 10) };
  }

  themeLabel(id, lang) {
    if (id.startsWith('kw:')) return id.slice(3);
    return THEMES[id]?.label[lang] || THEMES[id]?.label.en || id;
  }
}
