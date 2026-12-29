// Traduce il testo Oracle di una carta in abilità che il motore sa eseguire.
// Principio: mai indovinare. Una frase riconosciuta diventa automatica. Di un'abilità innescata o attivata
// di cui si riconosce solo il "quando" (o il costo) il motore gestisce il momento e chiede al giocatore
// di applicare l'effetto ("guidata"). Il resto è "manuale": comandi rapidi, sempre nel registro.

export const KEYWORDS = ['flying', 'reach', 'vigilance', 'haste', 'defender', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'trample', 'menace', 'indestructible', 'flash', 'hexproof', 'prowess', 'shroud'];
// parole chiave che il motore conosce ma che non sono "evergreen": di mazzo (partner), di colore (devoid) o di costo (convoke, improvise, affinity)
export const EXTRA_KW = ['changeling', 'devoid', 'partner', 'convoke', 'improvise', 'affinity for artifacts', 'choose a background', 'friends forever', 'doctor\'s companion', 'infect', 'split second', 'wither',
  'shadow', 'fear', 'intimidate', 'horsemanship', 'swampwalk', 'islandwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'exalted', 'persist', 'undying', 'storm', 'skulk', 'flanking'];
// Miriade (702.116a) crea copie "for each opponent other than the defending player": con più giocatori servirebbero copie di pedine, resta manuale
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (s) => (s == null ? null : /^\d+$/.test(s) ? Number(s) : s.toLowerCase() === 'x' ? 'X' : NUM[s.toLowerCase()] ?? null);
const COLOR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' };
const KW_RE = KEYWORDS.join('|');
const BASIC_TYPES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const N = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d+|X)';

// ----------------------------------------------------------------- bersagli
const TYPEW = 'creature|artifact|enchantment|planeswalker|land|permanent|player|opponent|spell|battle|instant|sorcery|card|nonland permanent';
const ADJ = '(?:non-?[a-z]+|attacking or blocking|attacking|blocking|tapped|untapped|legendary|other|white|blue|black|red|green|colorless|multicolored|basic|token|nontoken|(?:artifact|enchantment)(?= creature(?! or|,| and)))';
const OWN = '(?: (?:you control|an opponent controls|you don\'t control|your opponents control|target opponent controls|from your graveyard|from a graveyard|from an opponent\'s graveyard|in your graveyard|with (?:power|mana value) \\d+ or (?:less|greater)|with flying|without flying))*';
export const TGT = `(?:any (?:other )?target|(?:up to one )?(?:another )?target (?:${ADJ} )*(?:${TYPEW})(?:(?:,|,? or|,? and/or) (?:${ADJ} )*(?:${TYPEW}))*(?: spell| card)?${OWN})`;
const OBJ = `(?:${TGT}|~|it|that creature|enchanted creature|equipped creature|that player)`;

// segnalini senza regole proprie (122.1): esclusi quelli con un significato nelle regole (122.1a-j) e quelli che il motore tiene a parte
const SPECIAL_CTR = new Set(['shield', 'stun', 'loyalty', 'poison', 'defense', 'finality', 'rad', 'hone', 'time', 'fade', 'age', 'level', 'lore', 'energy', 'experience', ...KEYWORDS]);
export const namedCounter = (k) => { const w = String(k || '').toLowerCase(); return /^[a-z]+$/.test(w) && !SPECIAL_CTR.has(w) ? w : null; };
const CAP = (w) => w.charAt(0).toUpperCase() + w.slice(1);
/** Frase di bersaglio → specifica controllabile dal motore. */
export function parseTarget(phrase) {
  const p = phrase.toLowerCase();
  const spec = { label: phrase };
  if (/^any (other )?target/.test(p)) { spec.any = true; if (/other/.test(p)) spec.notSelf = true; return spec; }
  if (/^up to one /.test(p)) spec.optional = true;
  if (/\b(another|other)\b/.test(p)) spec.notSelf = true;
  if (/ spell$/.test(p) || /\bspell\b/.test(p)) {
    spec.spell = true;
    const ty = [...p.matchAll(/\b(creature|artifact|enchantment|planeswalker|instant|sorcery)\b/g)].map((m) => CAP(m[1]));
    if (ty.length) spec.spellTypes = ty;
    const non = [...p.matchAll(/\bnon-?(creature|artifact|land|enchantment)\b/g)].map((m) => CAP(m[1]));
    if (non.length) { spec.nonTypes = non; delete spec.spellTypes; }
    return spec;
  }
  if (/graveyard/.test(p)) { spec.zone = 'graveyard'; spec.gyOwner = /your graveyard/.test(p) ? 'you' : /opponent's/.test(p) ? 'opp' : 'any'; }
  const words = p.replace(/^up to one /, '').replace(/^(another )?target /, '');
  const types = new Set();
  const typeWords = words.replace(/\b(an opponent controls|you don't control|your opponents control|target opponent controls|you control|from an opponent's graveyard)\b/g, '');
  for (const m of typeWords.matchAll(/\b(non-?)?(creature|artifact|enchantment|planeswalker|land|permanent|player|opponent|battle|instant|sorcery|card)\b/g)) {
    if (m[1]) continue;
    if (m[2] === 'player') spec.player = true;
    else if (m[2] === 'opponent') { spec.player = true; spec.opponent = true; }
    else if (m[2] === 'permanent') spec.permanent = true;
    else if (m[2] !== 'card') types.add(CAP(m[2]));
  }
  if (/\bnonland permanent\b/.test(words)) spec.nonland = true;
  if (types.size) spec.types = [...types];
  // "artifact creature", "enchantment creature": deve avere entrambi i tipi (non uno dei due)
  let mt;
  if ((mt = typeWords.match(/\b(artifact|enchantment) (creature|land)\b/)) && !/,| or |and\/or/.test(typeWords)) spec.allTypes = [CAP(mt[1]), CAP(mt[2])];
  if (spec.zone === 'graveyard' && !spec.types) spec.types = null; // "target card from a graveyard"
  const non = [...words.matchAll(/\bnon-?(creature|artifact|land|enchantment|legendary|token|basic)\b/g)].map((m) => m[1]);
  if (non.includes('land')) spec.nonland = true;
  const nonT = non.filter((x) => ['creature', 'artifact', 'enchantment'].includes(x)).map(CAP);
  if (nonT.length) spec.nonTypes = nonT;
  if (non.includes('legendary')) spec.nonLegendary = true;
  if (non.includes('token')) spec.nonToken = true;
  for (const f of ['attacking', 'blocking', 'tapped', 'untapped', 'legendary', 'basic']) if (new RegExp(`\\b${f}\\b`).test(words.replace(/non-?\w+/g, ''))) spec[f] = true;
  if (/attacking or blocking/.test(words)) { delete spec.attacking; delete spec.blocking; spec.combat = true; }
  const colors = [...words.matchAll(/\b(white|blue|black|red|green)\b/g)].map((m) => COLOR[m[1]]);
  if (colors.length) spec.colors = colors;
  if (/\byou control\b/.test(words)) spec.you = true;
  if (/(an opponent controls|you don't control|your opponents control|target opponent controls)/.test(words)) spec.theirs = true;
  let m;
  if ((m = words.match(/with power (\d+) or less/))) spec.maxPower = Number(m[1]);
  if ((m = words.match(/with power (\d+) or greater/))) spec.minPower = Number(m[1]);
  if ((m = words.match(/with mana value (\d+) or less/))) spec.maxMv = Number(m[1]);
  if ((m = words.match(/with mana value (\d+) or greater/))) spec.minMv = Number(m[1]);
  if (/with flying/.test(words)) spec.flying = true;
  if (/without flying/.test(words)) spec.noFlying = true;
  return spec;
}
/** Oggetto di un effetto: bersaglio, se stesso, l'oggetto dell'evento o quello a cui è attaccato. */
function obj(phrase) {
  const p = phrase.toLowerCase();
  if (p === '~') return { self: true };
  if (p === 'that player') return { ref: 'eventPlayer' };
  if (p === 'it' || p === 'that creature') return { ref: 'event' };
  if (p === 'enchanted creature' || p === 'equipped creature') return { ref: 'attached' };
  return { target: parseTarget(phrase) };
}

// ----------------------------------------------------------------- effetti
const TOKENS = {
  treasure: { n: 'Treasure', tl: 'Token Artifact — Treasure', ot: '{T}, Sacrifice ~: Add one mana of any color.' },
  food: { n: 'Food', tl: 'Token Artifact — Food', ot: '{2}, {T}, Sacrifice ~: You gain 3 life.' },
  clue: { n: 'Clue', tl: 'Token Artifact — Clue', ot: '{2}, Sacrifice ~: Draw a card.' },
  blood: { n: 'Blood', tl: 'Token Artifact — Blood', ot: '{1}, {T}, Discard a card, Sacrifice ~: Draw a card.' },
};

/** Valore numerico con eventuale "where X is your devotion to ...". */
function withX(s) {
  let m;
  const out = { s, x: null };
  if ((m = s.match(/,? where X is your devotion to ((?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?)$/i))) {
    out.s = s.slice(0, m.index);
    out.x = { devotion: m[1].toLowerCase().split(' and ').map((c) => COLOR[c]) };
  } else if ((m = s.match(/,? where X is the number of (creatures|lands|artifacts|enchantments) you control$/i))) {
    out.s = s.slice(0, m.index);
    out.x = { count: CAP(m[1].replace(/s$/, '')) };
  }
  return out;
}

/** Una frase → lista di effetti, o null se non riconosciuta. */
export function parseEffect(sentence) {
  let raw = sentence.trim().replace(/\.$/, '').replace(/\s+/g, ' ').trim();
  // costo facoltativo + effetto ("you may pay {1} THEN draw a card")
  const mc = raw.match(/^(you may [^.⟹]+?) ⟹ (.+)$/i);
  if (mc) {
    const cost = parseMayCost(mc[1]);
    const then = parseSentences(mc[2]);
    if (cost) return then ? [{ op: 'mayCost', cost, then }] : null;
    // "you may draw two cards. If you do, discard a card": l'azione facoltativa non è un costo, ma "If you do" dipende dalla scelta
    const first = MAY_DO.test(mc[1]) ? parseOne(mc[1].replace(/^you may /i, ''), num) : null;
    const noTargets = (l) => l && l.every((e) => !e.target && e.op !== 'fight' && e.op !== 'mayCost');
    return first && noTargets(first) && noTargets(then) ? [{ op: 'mayDo', effects: first, then, text: `${mc[1]}. If you do, ${mc[2]}` }] : null;
  }
  let optional = false;
  if (/^you may /i.test(raw)) { optional = true; raw = raw.replace(/^you may /i, ''); }
  const { s, x } = withX(raw);
  const N1 = (v) => { const n = num(v); return n === 'X' && x ? x : n; };
  const out = parseOne(s, N1);
  if (!out) return null;
  if (optional) out[0].optional = true;
  return out;
}
function parseOne(s, N1) {
  let m;
  const R = (re, flags = 'i') => s.match(new RegExp(`^${re}$`, flags));
  const lc = s.toLowerCase();

  // danni
  if ((m = R(`(~|it|enchanted creature|equipped creature) deals (\\d+|X) damage to (${OBJ})`))) return [{ op: 'damage', n: N1(m[2]), ...obj(m[3]), from: /^(enchanted|equipped)/i.test(m[1]) ? 'attached' : 'self' }];
  if ((m = R(`(?:~|it) deals (\\d+|X) damage to each (creature|opponent|player|other creature|creature and each player|creature and each planeswalker|creature your opponents control|creature you don't control|creature without flying|creature with flying|opponent and each creature your opponents control)`))) return [{ op: 'damageEach', n: N1(m[1]), who: m[2].toLowerCase() }];
  if ((m = R(`(?:~|it) deals (\\d+|X) damage to (${TGT}) and (\\d+|X) damage to (${TGT})`))) return [{ op: 'damage', n: N1(m[1]), target: parseTarget(m[2]), from: 'self' }, { op: 'damage', n: N1(m[3]), target: parseTarget(m[4]), from: 'self' }];
  if ((m = R(`(?:~|it) deals (\\d+|X) damage to (${TGT}) and you gain (\\d+|X) life`))) return [{ op: 'damage', n: N1(m[1]), target: parseTarget(m[2]), from: 'self' }, { op: 'gain', n: N1(m[3]) }];
  // distruggi / esilia / rimbalza / riporta
  if ((m = R(`(destroy|exile) (${OBJ})`))) return [{ op: m[1].toLowerCase(), ...obj(m[2]) }];
  if ((m = R(`(destroy|exile) (${OBJ})\\. it can't be regenerated`))) return [{ op: m[1].toLowerCase(), ...obj(m[2]) }];
  if ((m = R('destroy all (creatures|artifacts|enchantments|nonland permanents|lands|planeswalkers|other creatures|creatures you don\'t control|creatures your opponents control|artifacts and enchantments|artifacts, creatures, and enchantments)'))) return [{ op: 'destroyAll', what: m[1].toLowerCase() }];
  if ((m = R('exile all (creatures|artifacts|enchantments|nonland permanents|other creatures|creatures you don\'t control|creatures your opponents control)'))) return [{ op: 'exileAll', what: m[1].toLowerCase() }];
  if ((m = R(`return (${OBJ}) to (?:its|their) owner's hand`))) return [{ op: 'bounce', ...obj(m[1]) }];
  if ((m = R(`return (${TGT}) to your hand`))) return [{ op: 'toHand', target: parseTarget(m[1]) }];
  if ((m = R(`return (${TGT}) to the battlefield(?: under your control)?( tapped)?`))) return [{ op: 'reanimate', target: parseTarget(m[1]), tapped: !!m[2] }];
  if ((m = R('return ~ to (?:its owner\'s|your) hand'))) return [{ op: 'bounce', self: true }];
  // pescare / scartare
  if ((m = R(`(?:you )?draw ${N} cards?`))) return [{ op: 'draw', n: N1(m[1]) }];
  if ((m = R(`(${TGT}) draws ${N} cards?`))) return [{ op: 'draw', n: N1(m[2]), target: parseTarget(m[1]) }];
  if ((m = R(`each player draws ${N} cards?`))) return [{ op: 'drawEach', n: N1(m[1]) }];
  if ((m = R(`(?:you )?discard ${N} cards?`))) return [{ op: 'discard', n: N1(m[1]), who: 'you' }];
  if ((m = R(`(${TGT}) discards ${N} cards?`))) return [{ op: 'discard', n: N1(m[2]), target: parseTarget(m[1]) }];
  if ((m = R(`each opponent discards ${N} cards?`))) return [{ op: 'discard', n: N1(m[1]), who: 'opponents' }];
  if ((m = R('discard your hand'))) return [{ op: 'discardHand' }];
  // punti vita
  if ((m = R('(?:you )?gain (\\d+|X) life'))) return [{ op: 'gain', n: N1(m[1]) }];
  if ((m = R('you gain life equal to the life lost this way'))) return [{ op: 'gain', n: { lost: true } }];
  if ((m = R('each opponent loses (\\d+|X) life'))) return [{ op: 'loseLife', n: N1(m[1]), each: true }];
  if ((m = R('each opponent loses (\\d+|X) life and you gain (\\d+|X) life'))) return [{ op: 'loseLife', n: N1(m[1]), each: true }, { op: 'gain', n: N1(m[2]) }];
  if ((m = R(`(${TGT}) loses (\\d+|X) life`))) return [{ op: 'loseLife', n: N1(m[2]), target: parseTarget(m[1]) }];
  if ((m = R('that player loses (\\d+|X) life'))) return [{ op: 'loseLife', n: N1(m[1]), ref: 'eventPlayer' }];
  if ((m = R('(you may draw a card|draw a card|you create (?:a|one) treasure token|create (?:a|one) treasure token) unless that player pays \\{(\\d+)\\}'))) return [{ op: 'unlessPays', n: Number(m[2]), then: /draw/.test(m[1]) ? [{ op: 'draw', n: 1 }] : [{ op: 'tokenArt', n: 1, kind: 'treasure' }] }];
  if ((m = R(`dig:(\\d+):([a-z -]*):(\\d+|all|up):(hand|bf)(:tapped)?`))) return [{ op: 'dig', n: Number(m[1]), filter: m[2].trim(), count: m[3], to: m[4], ...(m[5] ? { tapped: true } : {}) }];
  if ((m = R('transform ~'))) return [{ op: 'transform' }];
  if ((m = R('return ~ from your graveyard to (the battlefield|your hand)( tapped)?'))) return [{ op: 'returnSelf', to: /hand/.test(m[1]) ? 'hand' : 'battlefield', tapped: !!m[2] }];
  if ((m = R(`exile (${TGT}) until ~ leaves the battlefield`))) return [{ op: 'exileUntil', target: parseTarget(m[1]) }];
  if ((m = R(`impulse:(\\d+):(eot|next)`))) return [{ op: 'impulse', n: Number(m[1]), until: m[2] }];
  if ((m = R('(that player|target player|target opponent|each opponent) discards (a|one|two) cards?'))) return m[1].toLowerCase() === 'that player' ? [{ op: 'discard', n: num(m[2]), ref: 'eventPlayer' }] : null;
  if ((m = R(`regenerate (${OBJ})`))) return [{ op: 'regenerate', ...obj(m[1]) }];
  if ((m = R(`gain control of (${TGT})(?: until end of turn)?`))) return [{ op: 'gainControl', target: parseTarget(m[1]), eot: /until end of turn/i.test(s) }];
  if ((m = R('untap (?:that creature|it)'))) return [{ op: 'untap', ref: 'event' }];
  if ((m = R(`(?:it|that creature) gains (${KW_RE}) until end of turn`))) return [{ op: 'grant', kw: m[1].toLowerCase(), ref: 'event' }];
  if ((m = R('draw a card at the beginning of the next turn\'s upkeep'))) return [{ op: 'delayed', when: 'upkeep', effects: [{ op: 'draw', n: 1 }] }];
  if ((m = R('(adapt|monstrosity) (\\d+|X)'))) return [{ op: 'adapt', n: N1(m[2]), monstrous: m[1].toLowerCase() === 'monstrosity' }];
  if ((m = R('if (?:~|it) was kicked, (.+)'))) { const then = parseSentences(m[1]); return then ? [{ op: 'ifKicked', then }] : null; }
  if ((m = R('you lose (\\d+|X) life'))) return [{ op: 'loseLifeSelf', n: N1(m[1]) }];
  if ((m = R('each player loses (\\d+|X) life'))) return [{ op: 'loseLifeAll', n: N1(m[1]) }];
  // potenziamenti
  if ((m = R(`(${OBJ}) gets? ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) until end of turn`))) return [{ op: 'pump', p: m[2], t: m[3], ...obj(m[1]) }];
  if ((m = R(`(${OBJ}) gets? ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) and gains? (${KW_RE})(?: and (${KW_RE}))? until end of turn`))) return [{ op: 'pump', p: m[2], t: m[3], kw: m[4].toLowerCase(), kw2: m[5]?.toLowerCase(), ...obj(m[1]) }];
  if ((m = R(`(${OBJ}) gains? (${KW_RE})(?:,? and (${KW_RE}))? until end of turn`))) return [{ op: 'grant', kw: m[2].toLowerCase(), kw2: m[3]?.toLowerCase(), ...obj(m[1]) }];
  // "~ gets +1/+0 until end of turn and can't be blocked this turn" (Merfolk Cave-Diver)
  if ((m = R(`(${OBJ}) gets? ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) until end of turn and can't be blocked this turn`))) return [{ op: 'pump', p: m[2], t: m[3], kw: 'unblockable', ...obj(m[1]) }];
  if ((m = R(`(${OBJ}) can't block this turn`))) return [{ op: 'grant', kw: 'cantBlock', ...obj(m[1]) }];
  if ((m = R('creatures you control get ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) until end of turn'))) return [{ op: 'pumpAll', p: m[1], t: m[2] }];
  if ((m = R(`creatures you control get ([+-]\\d+)\\/([+-]\\d+) and gain (${KW_RE})(?: and (${KW_RE}))? until end of turn`))) return [{ op: 'pumpAll', p: m[1], t: m[2], kw: m[3].toLowerCase(), kw2: m[4]?.toLowerCase() }];
  if ((m = R(`creatures you control gain (${KW_RE})(?: and (${KW_RE}))? until end of turn`))) return [{ op: 'pumpAll', p: '+0', t: '+0', kw: m[1].toLowerCase(), kw2: m[2]?.toLowerCase() }];
  if ((m = R('(other )?([A-Z][a-z]+?)s? you control get ([+-]\\d+)\\/([+-]\\d+) until end of turn', ''))) return [{ op: 'pumpAll', p: m[3], t: m[4], subtype: m[2], other: !!m[1] }];
  if ((m = R('creatures your opponents control get ([+-]\\d+)\\/([+-]\\d+) until end of turn'))) return [{ op: 'pumpAll', p: m[1], t: m[2], theirs: true }];
  // "All creatures get -4/-4 until end of turn" (Languish): tutte le creature sul campo alla risoluzione, di ogni giocatore
  if ((m = R('all creatures get ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) until end of turn'))) return [{ op: 'pumpAll', p: m[1], t: m[2], all: true }];
  // pila
  if ((m = R(`counter (${TGT})`))) return [{ op: 'counter', target: parseTarget(m[1]) }];
  if ((m = R(`counter (${TGT}) unless its controller pays \\{(\\d+|X)\\}`))) return [{ op: 'counter', target: parseTarget(m[1]), unless: N1(m[2]) }];
  // tappa / stappa
  if ((m = R(`(tap|untap) (${OBJ})`))) return [{ op: m[1].toLowerCase(), ...obj(m[2]) }];
  if ((m = R('untap all (lands|creatures|permanents) you control'))) return [{ op: 'untapAll', what: m[1] }];
  if ((m = R('tap all creatures your opponents control'))) return [{ op: 'tapAll' }];
  // segnalini
  if ((m = R(`put ${N} \\+1\\/\\+1 counters? on (${OBJ})`))) return [{ op: 'counters', n: N1(m[1]), ...obj(m[2]) }];
  if ((m = R(`put ${N} -1\\/-1 counters? on (${OBJ})`))) return [{ op: 'counters', n: typeof N1(m[1]) === 'number' ? -N1(m[1]) : N1(m[1]), minus: true, ...obj(m[2]) }];
  if ((m = R(`put ${N} \\+1\\/\\+1 counters? on each (other )?creature you control`))) return [{ op: 'countersAll', n: N1(m[1]), other: !!m[2] }];
  // pedine
  if ((m = R(`create ${N} (tapped )?(treasure|food|clue|blood) tokens?`))) return [{ op: 'tokenArt', n: N1(m[1]), kind: m[3].toLowerCase(), tapped: !!m[2] }];
  if ((m = R('investigate'))) return [{ op: 'tokenArt', n: 1, kind: 'clue' }];
  if ((m = R(`create ${N} (tapped )?(\\d+)\\/(\\d+) ((?:(?:white|blue|black|red|green|colorless)(?:,? and |, | )?)+) ([A-Z][\\w' -]*?) (artifact )?creature tokens?(?: with ([a-z ,]+?))?(?: with "([^"]+)")?`))) {
    const kws = (m[8] || '').split(/,? and |, /).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kws.some((k) => !KEYWORDS.includes(k))) return null;
    const colors = m[5].trim().split(/,? and |, | /).map((c) => COLOR[c.toLowerCase()]).filter((c) => c && c !== 'C');
    return [{ op: 'token', n: N1(m[1]), p: Number(m[3]), t: Number(m[4]), colors, subtypes: m[6].trim(), kws, artifact: !!m[7], tapped: !!m[2], ...(m[9] ? { text: m[9].replace(/\.$/, '') } : {}) }];
  }
  // biblioteca
  if ((m = R('(scry|surveil) (\\d+)'))) return [{ op: m[1].toLowerCase(), n: N1(m[2]) }];
  if ((m = R(`(?:you )?mill ${N} cards?`))) return [{ op: 'mill', n: N1(m[1]), who: 'you' }];
  if ((m = R(`(${TGT}) mills ${N} cards?`))) return [{ op: 'mill', n: N1(m[2]), target: parseTarget(m[1]) }];
  if ((m = R(`each opponent mills ${N} cards?`))) return [{ op: 'mill', n: N1(m[1]), who: 'opponents' }];
  if ((m = R(`search your library for (a|an|up to one|up to two|up to three|two) (basic land|land|creature|artifact|enchantment|instant|sorcery|instant or sorcery|planeswalker|basic (?:Plains|Island|Swamp|Mountain|Forest)|(?:Plains|Island|Swamp|Mountain|Forest)(?: or (?:Plains|Island|Swamp|Mountain|Forest))*)? ?cards?(?: with mana value (\\d+) or less)?, (?:reveal (?:it|them|that card|those cards), )?put (?:it|them|that card|those cards) (into your hand|onto the battlefield(?: tapped)?)(?:,)? then shuffle`, 'i'))) {
    const n = { a: 1, an: 1, 'up to one': 1, 'up to two': 2, 'up to three': 3, two: 2 }[m[1].toLowerCase()];
    const what = (m[2] || 'card').toLowerCase();
    const filter = what === 'card' ? {} : what === 'basic land' ? { basic: true, types: ['Land'] }
      : what.startsWith('basic ') ? { basic: true, subtypes: [CAP(what.slice(6))] }
        : BASIC_TYPES.some((b) => what.includes(b.toLowerCase())) ? { subtypes: BASIC_TYPES.filter((b) => what.includes(b.toLowerCase())) }
          : { types: what.split(' or ').map(CAP) };
    if (m[3]) filter.maxMv = Number(m[3]);
    return [{ op: 'search', n, upTo: /up to/i.test(m[1]), filter, to: /hand/.test(m[4]) ? 'hand' : 'battlefield', tapped: /tapped/.test(m[4]) }];
  }
  // combattimento
  if ((m = R(`(~|${TGT}) fights (${TGT})`))) return [{ op: 'fight', a: m[1] === '~' ? { self: true } : { target: parseTarget(m[1]) }, b: parseTarget(m[2]) }];
  // mana come effetto (rituali)
  if ((m = R('add ((?:\\{[WUBRGC]\\})+)'))) return [{ op: 'addMana', mana: [...m[1].matchAll(/\{(\w)\}/g)].map((z) => z[1]) }];
  // mana a scelta come parte di un effetto che si risolve (Deathrite Shaman: l'abilità ha un bersaglio, quindi non è un'abilità di mana, 605.1a)
  if ((m = R('add one mana of any color'))) return [{ op: 'addManaChoice', options: ['W', 'U', 'B', 'R', 'G'] }];
  if ((m = R('add \\{([WUBRGC])\\} or \\{([WUBRGC])\\}'))) return [{ op: 'addManaChoice', options: [m[1], m[2]] }];
  // sacrifici
  if ((m = R(`(each opponent|each player|target player|target opponent) sacrifices ${N} (creature|artifact|enchantment|land|permanent|nonland permanent)s?`))) return [{ op: 'sacrifice', who: m[1].toLowerCase(), n: N1(m[2]), what: m[3].toLowerCase(), ...(/target/.test(m[1]) ? { target: parseTarget(m[1]) } : {}) }];
  if ((m = R(`sacrifice ${N} (creature|artifact|enchantment|land|permanent)s?`))) return [{ op: 'sacrifice', who: 'you', n: N1(m[1]), what: m[2].toLowerCase() }];
  if ((m = R('sacrifice ~'))) return [{ op: 'sacSelf' }];
  // "sacrifice ~ unless you pay {G}{G}" (Krosan Cloudscraper): paga o sacrifica, come l'Eco
  if ((m = R('sacrifice ~ unless you pay ((?:\\{[WUBRGC\\d]\\})+)'))) return [{ op: 'sacUnless', mana: m[1] }];
  if ((m = R('(?:it|~) can\'t be regenerated'))) return []; // nessuna rigenerazione nel motore: frase senza effetto
  if ((m = R('proliferate'))) return [{ op: 'proliferate' }];
  if ((m = R('you become the monarch'))) return [{ op: 'monarch' }];
  if ((m = R('prevent all combat damage that would be dealt this turn'))) return [{ op: 'fog' }];
  if ((m = R(`(${OBJ}) can't be blocked this turn`))) return [{ op: 'grant', kw: 'unblockable', ...obj(m[1]) }];
  if ((m = R(`exile (${TGT}) graveyard`, 'i')) || (m = R(`exile (target player|target opponent)'s graveyard`))) return [{ op: 'exileGy', target: parseTarget(m[1].replace(/'s$/, '')) }];
  if ((m = R(`(?:you )?draws? ${N} cards? and (?:you )?lose (\\d+) life`))) return [{ op: 'draw', n: N1(m[1]) }, { op: 'loseLifeSelf', n: N1(m[2]) }];
  if ((m = R(`(?:you )?lose (\\d+) life and (?:you )?draw ${N} cards?`))) return [{ op: 'loseLifeSelf', n: N1(m[1]) }, { op: 'draw', n: N1(m[2]) }];
  if ((m = R('(?:you )?lose (\\d+|X) life'))) return [{ op: 'loseLifeSelf', n: N1(m[1]) }];
  if ((m = R(`put an? (indestructible|flying|first strike|deathtouch|lifelink|trample|hexproof|vigilance|reach|menace|haste) counter on (${OBJ})`))) return [{ op: 'kwCounter', kw: m[1].toLowerCase(), ...obj(m[2]) }];
  if ((m = R(`search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle`))) return [{ op: 'search', n: 2, upTo: true, filter: { basic: true, types: ['Land'] }, to: 'split', tapped: true }];
  if ((m = R('return (a|an|another) (land|creature|artifact|enchantment|permanent|nonland permanent) you control to its owner\'s hand'))) return [{ op: 'sacrifice', who: 'you', n: 1, what: m[2].toLowerCase(), dest: 'hand', another: m[1].toLowerCase() === 'another' }];
  // energia (107.14): "you get {E}{E}"
  if ((m = R('you get ((?:\\{E\\})+)'))) return [{ op: 'energy', n: (m[1].match(/\{E\}/g) || []).length }];
  // prevenzione (615.7): scudo per i prossimi N danni in questo turno
  if ((m = R(`prevent the next (\\d+|X) damage that would be dealt to (${OBJ}) this turn`))) return [{ op: 'prevent', n: N1(m[1]), ...obj(m[2]) }];
  // Equipaggiamento che si attacca entrando ("attach it to target creature you control", trasformato in "~" dal compilatore)
  if ((m = R(`attach ~ to (${TGT})`))) return [{ op: 'attach', target: parseTarget(m[1]) }];
  if ((m = R('attach ~ to (?:it|that token)'))) return [{ op: 'attach', ref: 'created' }];
  // "Sacrifica/Esilia quella pedina all'inizio della prossima sottofase finale" (vale solo subito dopo averla creata o riportata: vedi checkRefs)
  if ((m = R('(sacrifice|exile) (?:it|them|that token|those tokens|that creature) at the beginning of the next end step'))) return [{ op: 'atEndStep', fate: m[1].toLowerCase() === 'exile' ? 'exile' : 'sacrifice' }];
  // segnalini con nome su questo permanente ("Put a charge counter on ~", 122.1/122.6)
  if ((m = R(`put ${N} ([a-z]+) counters? on ~`)) && namedCounter(m[2]) && typeof N1(m[1]) === 'number') return [{ op: 'namedCounter', kind: namedCounter(m[2]), n: N1(m[1]) }];
  // "esilia ..., poi riportala sul campo sotto il controllo del proprietario" (subito o all'inizio della prossima sottofase finale):
  // la carta torna come oggetto nuovo (400.7); una pedina esiliata smette di esistere e non torna (ruling di Flickerwisp)
  if ((m = R('return (?:it|that card) to the battlefield under its owner\'s control( at the beginning of the next end step)?'))) return [{ op: 'flickerReturn', delayed: !!m[1] }];
  // Esplorare (701.44a): rivela la prima carta; terra in mano, altrimenti segnalino +1/+1 e la carta può andare al cimitero
  if ((m = R('(~|it) explores'))) return [{ op: 'explore', ...obj(m[1]) }];
  // Segnalini stordimento (122.1d): "tap target creature an opponent controls and put a stun counter on it" (Sharae of Numbing Depths):
  // "it" è lo stesso bersaglio appena tappato, quindi un solo effetto con un solo bersaglio
  if ((m = R(`tap (${OBJ}) and put ${N} stun counters? on (?:it|that creature)`)) && typeof N1(m[2]) === 'number') return [{ op: 'tap', stun: N1(m[2]), ...obj(m[1]) }];
  if ((m = R(`put ${N} stun counters? on (${OBJ})`)) && typeof N1(m[1]) === 'number') return [{ op: 'stun', n: N1(m[1]), ...obj(m[2]) }];
  // Tramare (701.50a): pesca una carta, poi scarta una carta; se hai scartato una carta non terra, un segnalino +1/+1 su chi trama
  if ((m = R('~ connives'))) return [{ op: 'connive', n: 1 }];
  // "Counter target noncreature spell. Its controller loses 2 life." (Countersquall): il controllore della magia bersaglio,
  // anche se la magia non può essere neutralizzata (ruling di Countersquall, 2018-12-07)
  if ((m = R('its controller loses (\\d+) life'))) return [{ op: 'loseLife', n: N1(m[1]), ref: 'targetCtl' }];
  // "It gains haste." senza durata dopo aver creato o riportato sul campo quell'oggetto (611.2a: dura finché resta lo stesso oggetto)
  if ((m = R(`(?:it|they|that creature|those creatures|that token|those tokens) gains? (${KW_RE})(?: and (${KW_RE}))?`))) return [{ op: 'grantPerm', kw: m[1].toLowerCase(), kw2: m[2]?.toLowerCase() }];
  // "Exile the top card of your library" da sola (Mystic Forge): la carta va in esilio a faccia in su, senza altri permessi
  if ((m = R(`exile the top (card|${N} cards) of your library`)) && (m[1].toLowerCase() === 'card' || typeof N1(m[2]) === 'number')) return [{ op: 'exileTop', n: m[1].toLowerCase() === 'card' ? 1 : N1(m[2]) }];
  // Lancio di una moneta (705.2): chi lancia sceglie testa o croce; se indovina vince il lancio, altrimenti lo perde.
  // "Flip a coin. If you win the flip, X. If you lose the flip, Y." (unite da joinFlip); i rami non possono avere bersagli
  if ((m = s.match(/^FLIP⟦([^⟧]*)⟧⟦([^⟧]*)⟧$/))) {
    const br = (t) => (t ? parseSentences(t) : []);
    const win = br(m[1]), lose = br(m[2]);
    const noT = (l) => l && l.every((e) => !e.target && e.op !== 'fight' && e.op !== 'mayCost' && e.op !== 'mayDo' && !e.optional);
    const text = ['Flip a coin.', m[1] && `If you win the flip, ${m[1]}.`, m[2] && `If you lose the flip, ${m[2]}.`].filter(Boolean).join(' ');
    return noT(win) && noT(lose) && (win.length || lose.length) ? [{ op: 'coinFlip', win, lose, text }] : null;
  }
  void lc;
  return null;
}
/** "Sacrifica/esilia (pronome) alla prossima sottofase finale" ha senso solo dopo un effetto che crea o riporta quell'oggetto. */
const REF_OK = new Set(['token', 'reanimate', 'returnSelf']);
const REF_SET = new Set(['token', 'reanimate']); // effetti che segnano gli oggetti creati o riportati (ctx.created)
/** L'effetto precedente, saltando le parole chiave concesse a quegli stessi oggetti ("It gains haste. Sacrifice it at the beginning..."). */
const prevRef = (list, i) => { let j = i - 1; while (list[j]?.op === 'grantPerm') j--; return list[j]?.op; };
function checkRefs(list) {
  return list.every((e, i) => (e.op !== 'atEndStep' || REF_OK.has(prevRef(list, i))) && (e.op !== 'grantPerm' || REF_SET.has(prevRef(list, i))) && !(e.op === 'attach' && e.ref === 'created' && list[i - 1]?.op !== 'token')
    && !(e.op === 'flickerReturn' && !(list[i - 1]?.op === 'exile' && !list[i - 1].optional))
    // "Its controller" ha senso solo subito dopo "Counter target ... spell" (il controllore della magia bersaglio)
    && !(e.ref === 'targetCtl' && !(list[i - 1]?.op === 'counter' && list[i - 1].target && !list[i - 1].optional && list[i - 1].unless == null)));
}

/** Azioni facoltative non di costo che il motore unisce al loro "If you do" (solo pescare: l'esito della scelta è sempre chiaro). */
const MAY_DO = /^you may draw (a|one|two|three) cards?$/i;
/** "you may pay {1}" / "you may sacrifice another creature" / "you may discard a card": costo facoltativo. */
function parseMayCost(p) {
  let m;
  const t = p.replace(/^you may /i, '');
  if ((m = t.match(/^pay ((?:\{E\})+)$/i))) return { energy: (m[1].match(/\{E\}/g) || []).length };
  if ((m = t.match(/^pay ((?:\{[^}]+\})+)$/i))) return /\{E\}/.test(m[1]) ? null : { mana: m[1] };
  if ((m = t.match(/^pay (\d+) life$/i))) return { life: Number(m[1]) };
  if ((m = t.match(/^sacrifice (a|an|another) (creature|artifact|land|permanent|enchantment|nonland permanent|nontoken creature|(?:Treasure|Food|Clue|Blood|[A-Z][a-z]+))$/))) return { sacrifice: { what: m[2].toLowerCase(), another: m[1].toLowerCase() === 'another' } };
  if ((m = t.match(/^discard a card$/i))) return { discard: 1 };
  if (/^sacrifice ~$/i.test(t)) return { sacSelf: true };
  if ((m = t.match(/^exile a card from your graveyard$/i))) return { exileGy: 1 };
  return null;
}
/** "Look at the top N cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom..." → una frase sola. */
function joinDig(text) {
  const T = '([a-zA-Z][a-zA-Z -]*?)';
  return text
    .replace(new RegExp(`Look at the top (\\w+) cards of your library\\. You may reveal an? ${T} card (?:from )?among them and put (?:it|that card) into your hand\\. Put the rest on the bottom of your library in (?:a random|any) order`, 'gi'), (_, n, f) => `DIG:${num(n)}:${f.toLowerCase()}:1:hand`)
    .replace(/Look at the top (\w+) cards of your library\. Put (one|two) of them into your hand and the rest on the bottom of your library in (?:a random|any) order/gi, (_, n, k) => `DIG:${num(n)}::${num(k)}:hand`)
    .replace(new RegExp(`Look at the top (\\w+) cards of your library\\. You may put an? ${T} card from among them onto the battlefield( tapped)?\\. Put the rest on the bottom of your library in (?:a random|any) order`, 'gi'), (_, n, f, tp) => `DIG:${num(n)}:${f.toLowerCase()}:1:bf${tp ? ':tapped' : ''}`);
}
/** "Exile the top card of your library. You may play that card this turn." → una frase sola. */
function joinImpulse(text) {
  return text
    .replace(/Exile the top (card|two cards|three cards) of your library\. (?:Until end of turn, you may play (?:that card|those cards|them)|You may play (?:that card|those cards|them) this turn)/gi, (_, w) => `IMPULSE:${w === 'card' ? 1 : num(w.split(' ')[0])}:eot`)
    .replace(/Exile the top (card|two cards|three cards) of your library\. Until the end of your next turn, you may play (?:that card|those cards|them)/gi, (_, w) => `IMPULSE:${w === 'card' ? 1 : num(w.split(' ')[0])}:next`);
}
/** Unisce "you may <costo>. If you do, <effetto>" in una frase sola che il parser riconosce. */
function joinIfYouDo(parts) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (/^you may /i.test(p) && next && /^(If|When) you do, /i.test(next) && (parseMayCost(p) || MAY_DO.test(p))) { out.push(`${p} ⟹ ${next.replace(/^(If|When) you do, /i, '')}`); i++; } else out.push(p);
  }
  return out;
}
/** "Flip a coin. If you win the flip, X. If you lose the flip, Y." → una frase sola (FLIP⟦X⟧⟦Y⟧). */
function joinFlip(parts) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].replace(/\.$/, '');
    if (/^flip a coin$/i.test(p)) {
      let win = '', lose = '', j = i + 1, m;
      while (j < parts.length && j <= i + 2 && (m = parts[j].replace(/\.$/, '').match(/^If you (win|lose) the flip, (.+)$/i))) {
        if (m[1].toLowerCase() === 'win' && !win) win = m[2]; else if (m[1].toLowerCase() === 'lose' && !lose) lose = m[2]; else break;
        j++;
      }
      if (j > i + 1 && !/⟦|⟧/.test(win + lose)) { out.push(`FLIP⟦${win}⟧⟦${lose}⟧`); i = j - 1; continue; }
    }
    out.push(parts[i]);
  }
  return out;
}
/** Più frasi di fila: tutte devono essere riconosciute. */
export function parseSentences(text) {
  const parts = joinFlip(joinIfYouDo(joinDig(joinImpulse(text.replace(/\s+/g, ' '))).split(/\.\s+(?=[A-Z~•])/).map((x) => x.trim().replace(/^Then,? /i, '')).filter(Boolean)));
  const out = [];
  for (const p of parts) {
    let e = parseEffect(p);
    if (!e) e = splitParse(p);
    if (!e) return null;
    out.push(...e);
  }
  return out.length && checkRefs(out) ? out : null;
}
/**
 * Come parseSentences, ma le frasi non riconosciute diventano passi manuali ("manualStep") nel punto giusto:
 * il motore esegue le parti note e chiede al giocatore di applicare le altre, nell'ordine scritto sulla carta.
 * Le frasi che dipendono da una parte manuale ("If you do", "Otherwise", "It"...) restano con lei.
 */
export function parsePartial(text) {
  const parts = joinFlip(joinIfYouDo(joinDig(joinImpulse(text.replace(/\s+/g, ' '))).split(/\.\s+(?=[A-Z~•])/).map((x) => x.trim()).filter(Boolean)));
  const out = [];
  let known = 0;
  for (const p0 of parts) {
    const p = p0.replace(/^Then,? /i, '');
    const last = out[out.length - 1];
    if (last?.op === 'manualStep' && /^(If|Otherwise|It|They|That|Those|This way|Each of them|Then if)\b/i.test(p0)) { last.text += ` ${p0}`; continue; }
    let e = parseEffect(p) || splitParse(p);
    if (e && !checkRefs([...out.slice(-1), ...e])) e = null; // il pronome rimanda a una parte non eseguita (o manuale)
    if (e) { out.push(...e); known++; } else if (last?.op === 'manualStep') last.text += ` ${p0}`; else out.push({ op: 'manualStep', text: p0 });
  }
  return known ? out : null;
}
// "Draw a card, then discard a card." / "You gain 2 life and draw a card."
function splitParse(p) {
  const seps = [/, then /i, /\. Then /, / and (?=(?:you |each |target |draw |create |put |scry |surveil |return |exile |destroy |untap |tap |investigate))/i];
  for (const sep of seps) {
    const bits = p.replace(/\.$/, '').split(sep);
    if (bits.length < 2) continue;
    const res = [];
    for (const b of bits) {
      const e = parseEffect(b.replace(/^draw/i, 'draw'));
      if (!e) { res.length = 0; break; }
      res.push(...e);
    }
    if (res.length) return res;
  }
  return null;
}

function normalize(text, name) {
  let t = (text || '').replace(/\([^)]*\)/g, '').replace(/[ \t]+/g, ' ').replace(/ +([.,:])/g, '$1');
  const names = [name, name.split(',')[0], name.split(' of ')[0]].filter((n) => n && n.length > 2 && n.split(' ').length <= 6).sort((a, b) => b.length - a.length);
  for (const n of [...new Set(names)]) t = t.split(n).join('~');
  t = t.replace(/\bthis (creature|spell|enchantment|artifact|land|permanent|token|equipment|aura|vehicle|planeswalker|card|siege|battle|class|spacecraft)\b/gi, '~');
  return t.replace(/−/g, '-');
}

// ----------------------------------------------------------------- costi
function parseCost(cost) {
  const c = { mana: '', tap: false };
  for (const raw of cost.split(/,\s*/)) {
    const p = raw.trim();
    let m;
    if (p === '{T}') c.tap = true;
    else if (/^(\{[^}]+\})+$/.test(p) && !/\{T\}|\{Q\}|\{E\}/.test(p)) c.mana += p;
    else if (/^Sacrifice ~$/i.test(p)) c.sacSelf = true;
    // costi che spostano la carta da una zona: l'abilità funziona solo da quella zona (113.6m)
    else if (/^Discard ~$/i.test(p)) c.discardSelf = true;
    else if (/^Exile ~ from your graveyard$/i.test(p)) c.exileSelfGy = true;
    else if (/^Exile ~$/i.test(p)) c.exileSelf = true;
    else if ((m = p.match(/^Pay (\d+) life$/i))) c.life = Number(m[1]);
    else if ((m = p.match(/^Pay ((?:\{E\})+)$/i))) c.energy = (m[1].match(/\{E\}/g) || []).length;
    else if ((m = p.match(/^Remove (a|one|two|three|\d+) \+1\/\+1 counters? from ~$/i))) c.removeCounters = num(m[1]);
    else if ((m = p.match(/^Remove (an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+) ([a-z]+) counters? from ~$/i)) && namedCounter(m[2])) c.removeNamed = { kind: namedCounter(m[2]), n: num(m[1]) };
    else if ((m = p.match(/^Discard (a|one|two|\d+) cards?$/i))) c.discard = num(m[1]);
    else if ((m = p.match(/^Sacrifice (a|an|another) (creature|artifact|land|permanent|enchantment|nontoken creature|[A-Z][a-z]+)$/))) c.sacrifice = { what: m[2].toLowerCase(), another: m[1].toLowerCase() === 'another' };
    else if ((m = p.match(/^Tap an untapped creature you control$/i))) c.tapCreature = true;
    else if ((m = p.match(/^Tap (an|one|two|three|four|five|\d+) untapped ((?:legendary |nontoken |artifact )?(?:artifacts?|creatures?|lands?|permanents?|enchantments?)|[A-Z][a-z]+s?) you control$/))) {
      const w = m[2].replace(/([lr])ves$/, '$1f').replace(/s$/, '');
      c.tapOther = { type: w, n: num(m[1]) };
    }
    else return null;
  }
  return c;
}

// ----------------------------------------------------------------- inneschi
const TRIGGERS = [
  [/^When(?:ever)? ~ enters(?: the battlefield)? or dies, (.+)$/i, () => ({ ev: 'etb', alsoDies: true })],
  [/^When(?:ever)? ~ enters(?: the battlefield)?(?: or attacks)?, (.+)$/i, (m, l) => ({ ev: /or attacks/i.test(l) ? 'etbOrAttack' : 'etb' })],
  [/^When(?:ever)? ~ dies, (.+)$/i, () => ({ ev: 'dies' })],
  [/^When(?:ever)? ~ attacks, (.+)$/i, () => ({ ev: 'attacks' })],
  [/^When(?:ever)? ~ attacks or blocks, (.+)$/i, () => ({ ev: 'attacksOrBlocks' })],
  [/^When(?:ever)? ~ blocks, (.+)$/i, () => ({ ev: 'blocks' })],
  [/^When(?:ever)? ~ blocks or becomes blocked, (.+)$/i, () => ({ ev: 'blocksOrBlocked' })],
  [/^Whenever ~ deals combat damage to a player, (.+)$/i, () => ({ ev: 'combatDamagePlayer' })],
  [/^Whenever ~ deals combat damage to an opponent, (.+)$/i, () => ({ ev: 'combatDamagePlayer' })],
  [/^Whenever equipped creature deals combat damage to a player, (.+)$/i, () => ({ ev: 'combatDamagePlayer', attached: true })],
  [/^Whenever enchanted creature deals combat damage to a player, (.+)$/i, () => ({ ev: 'combatDamagePlayer', attached: true })],
  [/^When(?:ever)? ~ leaves the battlefield, (.+)$/i, () => ({ ev: 'leaves' })],
  [/^At the beginning of your upkeep, (.+)$/i, () => ({ ev: 'upkeep', yours: true })],
  [/^At the beginning of each upkeep, (.+)$/i, () => ({ ev: 'upkeep' })],
  [/^At the beginning of your end step, (.+)$/i, () => ({ ev: 'endstep', yours: true })],
  [/^At the beginning of each end step, (.+)$/i, () => ({ ev: 'endstep' })],
  [/^At the beginning of combat on your turn, (.+)$/i, () => ({ ev: 'beginCombat', yours: true })],
  [/^At the beginning of your precombat main phase, (.+)$/i, () => ({ ev: 'main1', yours: true })],
  [/^At the beginning of your draw step, (.+)$/i, () => ({ ev: 'drawStep', yours: true })],
  [/^Whenever you gain life, (.+)$/i, () => ({ ev: 'gainLife' })],
  [/^Whenever you draw a card, (.+)$/i, () => ({ ev: 'drawCard' })],
  [/^Whenever (another|a|one or more other|one or more) (nontoken )?creatures? (?:you control )?(?:with power (\d+) or (less|greater) )?enters?(?: the battlefield)?(?: under your control)?, (.+)$/i, (m, l) => ({ ev: 'creatureEnters', other: /other|another/i.test(m[1]), yours: /you control|under your control/i.test(l), nontoken: !!m[2], ...(m[3] ? (m[4].toLowerCase() === 'less' ? { maxPower: +m[3] } : { minPower: +m[3] }) : {}) })],
  [/^Whenever (?:a|another) creature you control attacks, (.+)$/i, (m, l) => ({ ev: 'creatureAttacks', other: /another/i.test(l) })],
  [/^Whenever one or more creatures you control attack, (.+)$/i, () => ({ ev: 'youAttack' })],
  [/^Whenever a creature you control deals combat damage to a player, (.+)$/i, () => ({ ev: 'creatureCombatDamage' })],
  [/^At the beginning of each opponent's upkeep, (.+)$/i, () => ({ ev: 'upkeep', opp: true })],
  [/^Whenever an opponent draws a card, (.+)$/i, () => ({ ev: 'drawCard', opp: true })],
  [/^Whenever (equipped|enchanted) creature attacks, (.+)$/i, () => ({ ev: 'attacks', attached: true })],
  [/^At the beginning of each opponent's end step, (.+)$/i, () => ({ ev: 'endstep', opp: true })],
  [/^At the beginning of your second main phase, (.+)$/i, () => ({ ev: 'main2', yours: true })],
  [/^Whenever ~ becomes the target of a spell or ability an opponent controls, (.+)$/i, () => null],
  [/^Landfall — Whenever a land (?:you control )?enters(?: the battlefield)?(?: under your control)?, (.+)$/i, () => ({ ev: 'landfall' })],
  [/^Whenever a land (?:you control )?enters(?: the battlefield)?(?: under your control)?, (.+)$/i, () => ({ ev: 'landfall' })],
  [/^Whenever one or more (other )?(nontoken )?creatures (?:you control )?die, (.+)$/i, (m, l) => ({ ev: 'creatureDies', other: !!m[1], yours: /you control/i.test(l), nontoken: !!m[2], batch: true })],
  [/^Whenever (another|a) (nontoken )?creature (?:you control )?dies, (.+)$/i, (m, l) => ({ ev: 'creatureDies', other: /another/i.test(m[1]), yours: /you control/i.test(l), nontoken: !!m[2] })],
  [/^Whenever you cast a noncreature spell, (.+)$/i, () => ({ ev: 'cast', filter: 'noncreature' })],
  [/^Whenever you cast an instant or sorcery spell, (.+)$/i, () => ({ ev: 'cast', filter: 'instantSorcery' })],
  // Magecraft: "cast or copy" si innesca anche per ogni copia di una magia istantaneo o stregoneria (ruling di Storm-Kiln Artist: una volta per copia)
  [/^Whenever you cast or copy an instant or sorcery spell, (.+)$/i, () => ({ ev: 'cast', filter: 'instantSorcery', orCopy: true })],
  [/^Whenever you cast a creature spell, (.+)$/i, () => ({ ev: 'cast', filter: 'creature' })],
  [/^Whenever you cast a spell, (.+)$/i, () => ({ ev: 'cast', filter: 'any' })],
  [/^When you cast this spell, (.+)$/i, () => ({ ev: 'castSelf' })],
  [/^When you cast ~, (.+)$/i, () => ({ ev: 'castSelf' })],
  [/^Whenever you attack, (.+)$/i, () => ({ ev: 'youAttack' })],
  [/^Whenever ~ becomes tapped, (.+)$/i, () => ({ ev: 'becomesTapped' })],
  [/^Whenever ~ becomes blocked, (.+)$/i, () => ({ ev: 'becomesBlocked' })],
  [/^Whenever an opponent casts a spell, (.+)$/i, () => ({ ev: 'oppCast' })],
  [/^Whenever a player casts a spell, (.+)$/i, () => ({ ev: 'anyCast' })],
  [/^Whenever a player casts a noncreature spell, (.+)$/i, () => ({ ev: 'anyCast', filter: 'noncreature' })],
  [/^Whenever an opponent casts a noncreature spell, (.+)$/i, () => ({ ev: 'oppCast', filter: 'noncreature' })],
  // inizio di passi e fasi di ogni giocatore ("first main phase" è il nuovo nome di "precombat main phase")
  [/^At the beginning of each player's upkeep, (.+)$/i, () => ({ ev: 'upkeep' })],
  [/^At the beginning of the upkeep of enchanted creature's controller, (.+)$/i, () => ({ ev: 'upkeep', attachedCtl: true })],
  [/^At the beginning of (?:the|each player's) end step, (.+)$/i, () => ({ ev: 'endstep' })],
  [/^At the beginning of each combat, (.+)$/i, () => ({ ev: 'beginCombat' })],
  [/^At the beginning of your first main phase, (.+)$/i, () => ({ ev: 'main1', yours: true })],
  // contare le pescate e le magie del turno (anche quelle fatte prima che il permanente entrasse)
  [/^Whenever you draw your (first|second|third) card each turn, (.+)$/i, (m) => ({ ev: 'drawCard', nth: { first: 1, second: 2, third: 3 }[m[1].toLowerCase()] })],
  [/^Whenever you cast your (first|second|third) spell each turn, (.+)$/i, (m) => ({ ev: 'cast', filter: 'any', nth: { first: 1, second: 2, third: 3 }[m[1].toLowerCase()] })],
  // Eroico: una magia che lanci e che ha ~ tra i bersagli
  // "spell with mana value N or greater": per una magia con {X} conta il valore scelto per X (ruling di Stormkeld Prowler)
  [/^Whenever you cast a spell with mana value (\d+) or greater, (.+)$/i, (m) => ({ ev: 'cast', filter: 'any', minMv: Number(m[1]) })],
  // 701.44: "Whenever a creature you control explores" (anche se la creatura ha già lasciato il campo: ruling di Wildgrowth Walker)
  [/^Whenever a creature you control explores, (.+)$/i, () => ({ ev: 'explores' })],
  [/^Whenever you cast a spell that targets ~, (.+)$/i, () => ({ ev: 'cast', filter: 'any', targetsSelf: true })],
  // magie di un tipo, sottotipo o colore ("artifact spell", "Spirit or Arcane spell", "multicolored spell")
  [/^Whenever you cast an? ((?:(?:historic|legendary|multicolored|colorless|white|blue|black|red|green|artifact|enchantment|creature|instant|sorcery|planeswalker|noncreature|nonartifact|[A-Z][a-z]+)(?:,? or | ))*(?:historic|legendary|multicolored|colorless|white|blue|black|red|green|artifact|enchantment|creature|instant|sorcery|planeswalker|noncreature|nonartifact|[A-Z][a-z]+)) spell, (.+)$/, (m) => ({ ev: 'cast', filter: m[1] })],
  // permanenti di un tipo che entrano (anche pedine: Tesori, Indizi...)
  [/^Whenever (~ or )?(another|an?|one or more(?: other)?) (nontoken )?(artifact|enchantment|land|planeswalker|creature|Equipment|Aura|Vehicle|[A-Z][a-z]+)s? (you control )?enters?(?: the battlefield)?( under your control)?, (.+)$/, (m) => ({ ev: 'permanentEnters', type: /one or more/.test(m[2]) && /^[A-Z]/.test(m[4]) && m[4] !== 'Plains' ? m[4].replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '') : m[4], orSelf: !!m[1], other: !!m[1] || /other|another/.test(m[2]), yours: !!(m[5] || m[6]), nontoken: !!m[3], batch: /one or more/.test(m[2]) })],
  // messo nel cimitero dal campo (anche non creature: Aure, artefatti...)
  [/^When(?:ever)? ~ is put into (?:a|your) graveyard from the battlefield, (.+)$/i, () => ({ ev: 'toGy' })],
  [/^When(?:ever)? (enchanted|equipped) creature dies, (.+)$/i, () => ({ ev: 'attachedDies' })],
  [/^Whenever a creature (?:an opponent controls|you don't control) dies, (.+)$/i, () => ({ ev: 'creatureDies', opp: true })],
  // danni
  [/^Whenever ~ is dealt damage, (.+)$/i, () => ({ ev: 'dealtDamage' })],
  [/^Whenever ~ deals damage to an opponent, (.+)$/i, () => ({ ev: 'dealsDamagePlayer', opp: true })],
  [/^Whenever ~ deals damage to a player, (.+)$/i, () => ({ ev: 'dealsDamagePlayer' })],
  // "deals combat damage to a creature": nessuna fonte ufficiale su quante volte si innesca con più creature colpite → resta manuale
  [/^Whenever ~ deals combat damage to a creature, (.+)$/i, () => null],
  [/^Whenever one or more creatures you control deal combat damage to a player, (.+)$/i, () => ({ ev: 'creatureCombatDamage', batch: true })],
  // combattimento
  [/^Whenever ~ attacks and isn't blocked, (.+)$/i, () => ({ ev: 'unblocked' })],
  [/^Whenever ~ and at least two other creatures attack, (.+)$/i, () => ({ ev: 'attacks', minAttackers: 3 })],
  // ciclo (702.29): l'abilità si innesca dal cimitero, dopo il ciclo
  [/^When you cycle ~, (.+)$/i, () => ({ ev: 'cycleSelf' })],
  // "attacca da sola" (506.5): è l'unica creatura dichiarata come attaccante
  [/^Whenever a creature you control attacks alone, (.+)$/i, () => ({ ev: 'creatureAttacks', alone: true })],
  [/^Whenever ~ attacks alone, (.+)$/i, () => ({ ev: 'attacks', alone: true })],
  // Fama (702.112): "becomes renowned"
  [/^When(?:ever)? ~ becomes renowned, (.+)$/i, () => ({ ev: 'renowned' })],
  // girata a faccia in su (708.8: non è un'entrata, gli inneschi di entrata non scattano)
  [/^When(?:ever)? ~ is turned face up, (.+)$/i, () => ({ ev: 'turnedFaceUp' })],
  // "becomes untapped" (ruling di Key to the City: anche nel passo di stap, in pila con gli inneschi del mantenimento)
  [/^Whenever ~ becomes untapped, (.+)$/i, () => ({ ev: 'untapped' })],
  // Sfruttare (702.110b): si innesca solo dal sacrificio fatto con la sua abilità di sfruttare
  [/^When(?:ever)? ~ exploits a creature, (.+)$/i, () => ({ ev: 'exploits' })],
  // Sellare (702.171): "attacks while saddled"
  [/^Whenever ~ attacks while saddled, (.+)$/i, () => ({ ev: 'attacks', saddled: true })],
  // Classi (717): "When this Class becomes level N" (nella sezione del livello N: vale solo da quel livello in su)
  [/^When ~ becomes level (\d+), (.+)$/i, (m) => ({ ev: 'classLevel', level: Number(m[1]) })],
  // scartare: un innesco per ogni carta scartata, anche più carte insieme o nella sottofase di cancellazione (ruling di Liliana's Caress)
  [/^Whenever you discard a card, (.+)$/i, () => ({ ev: 'discard' })],
  [/^Whenever an opponent discards a card, (.+)$/i, () => ({ ev: 'discard', opp: true })],
  // 509.3d: "becomes blocked by a creature" si innesca una volta per ogni creatura che la blocca ("that creature" = quel bloccante)
  [/^Whenever ~ becomes blocked by a creature, (.+)$/i, () => ({ ev: 'blockedByCreature' })],
  // "blocks or becomes blocked by a creature" (ruling di Engulfing Slagwurm, 509.3b/509.3d): una volta per ogni creatura bloccata o che la blocca
  [/^Whenever ~ blocks or becomes blocked by a creature, (.+)$/i, () => ({ ev: 'blockPair' })],
  // Crimine (700.13): una volta per magia o abilità che prende di mira un avversario, ciò che controlla o carte nel suo cimitero
  [/^Whenever you commit a crime, (.+)$/i, () => ({ ev: 'crime' })],
  // "~ or another creature you control dies": anche ~ stessa; con morti simultanee si innesca per ognuna (603.10a, ruling di Zulaport Cutthroat)
  [/^Whenever ~ or another creature you control dies, (.+)$/i, () => ({ ev: 'creatureDies', yours: true })],
  // 509.3b: "blocks a creature" si innesca una volta per ogni creatura attaccante che blocca ("that creature" = quell'attaccante)
  [/^Whenever ~ blocks a creature, (.+)$/i, () => ({ ev: 'blocksCreature' })],
  // diventare bersaglio di una magia o abilità (di chiunque): l'innesco va in pila sopra quella magia o abilità (ruling di Phantasmal Bear)
  [/^When(?:ever)? ~ becomes the target of a spell or ability, (.+)$/i, () => ({ ev: 'becomesTarget' })],
  // 701.37a: diventa mostruoso solo se la mostruosità si risolve con la creatura sul campo e non già mostruosa (ruling di Hydra Broodmaster)
  [/^When(?:ever)? ~ becomes monstrous, (.+)$/i, () => ({ ev: 'monstrous' })],
  // 511.2: "at end of combat" si innesca all'inizio della sottofase di fine combattimento (di ogni combattimento, in ogni turno)
  [/^At end of combat, (.+)$/i, () => ({ ev: 'endCombat' })],
];

// ----------------------------------------------------------------- statiche
const TYPE_PL = '(artifact|creature|land|enchantment|planeswalker|permanent|other creature|other artifact|basic land|Equipment|Aura|[A-Z][a-z]+)s?';
const CARD_TY = '(?:artifact|creature|enchantment|instant|sorcery|land|planeswalker|battle|permanent|noncreature|nonland)';
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const nw = (w) => (/^\d+$/.test(w) ? Number(w) : NUMW[String(w).toLowerCase()] ?? null);
/** Quantità misurabili con certezza dallo stato della partita (riduzioni "for each" / "where X is"). */
function costQty(q0) {
  const q = q0.trim();
  let m;
  // carte nel tuo cimitero di uno o più tipi ("creature card", "instant and sorcery card", "artifact and/or creature card", "noncreature, nonland card")
  if ((m = q.match(new RegExp(`^(${CARD_TY}(?:(?:,| and/or| and| or)+ ${CARD_TY})*) cards? in your graveyard$`, 'i')))) {
    const words = m[1].toLowerCase().split(/,? and\/or |,? and |,? or |, /).map((x) => x.trim()).filter(Boolean);
    const non = words.filter((w) => w.startsWith('non'));
    const any = words.filter((w) => !w.startsWith('non'));
    // "noncreature, nonland card" = né creatura né terra; "instant and sorcery card" = istantaneo o stregoneria
    return { gy: { any, non } };
  }
  if (/^card type among cards in your graveyard$/i.test(q)) return { gyTypes: true };
  if (/^creature in your party$/i.test(q)) return { party: true }; // 700.8
  if (/^basic land type among lands you control$/i.test(q)) return { domain: true };
  if (/^creature on the battlefield$/i.test(q)) return { bf: { who: 'all' } };
  if (/^creature your opponents control$/i.test(q)) return { bf: { who: 'opp' } };
  if (/^attacking creature$/i.test(q)) return { attacking: 'all' };
  if (/^attacking creature you control$/i.test(q)) return { attacking: 'you' };
  if (/^creature attacking you$/i.test(q)) return { attacking: 'atYou' };
  if (/^opponent you have$/i.test(q)) return { opps: true };
  if (/^creature that died this turn$/i.test(q)) return { died: true };
  if (/^card you've drawn this turn$/i.test(q)) return { drawn: true };
  if (/^other spell cast this turn$/i.test(q)) return { spellsTurn: true };
  if ((m = q.match(/^creature you control with power (\d+) or greater$/i))) return { bf: { who: 'you', minPower: Number(m[1]) } };
  if ((m = q.match(/^(white|blue|black|red|green) creature you control$/i))) return { bf: { who: 'you', color: COLOR[m[1].toLowerCase()] } };
  if (/^greatest power among creatures you control$/i.test(q)) return { greatestPower: true };
  if ((m = q.match(/^your devotion to (white|blue|black|red|green)$/i))) return { devotion: [COLOR[m[1].toLowerCase()]] };
  return null;
}
/** Condizioni verificabili con certezza ("~ costs {N} less to cast if ..."). */
function costCond(c0) {
  const c = c0.trim();
  let m;
  if (/^a creature died this turn$/i.test(c)) return { died: 1 };
  if (/^you've cast another spell this turn$/i.test(c)) return { castOther: true };
  if (/^a creature is attacking you$/i.test(c)) return { attackedNow: true };
  if ((m = c.match(/^you control a creature with (flying|menace|trample|deathtouch|lifelink|haste|vigilance|reach)$/i))) return { ctlKw: m[1].toLowerCase() };
  if ((m = c.match(/^you control a creature with power (\d+) or greater$/i))) return { ctl: { types: ['creature'], minPower: Number(m[1]) } };
  if (/^you control a legendary creature$/i.test(c)) return { ctl: { types: ['creature', 'legendary'] } };
  if (/^you control an artifact creature$/i.test(c)) return { ctl: { types: ['creature', 'artifact'] } };
  if ((m = c.match(/^you control (two|three|four|five) or more legendary creatures$/i))) return { ctl: { types: ['creature', 'legendary'], min: nw(m[1]) } };
  if ((m = c.match(/^you control an? ([A-Z][a-z]+)(?: or (?:an? )?([A-Z][a-z]+))?$/))) return { ctlSub: [m[1], m[2]].filter(Boolean) };
  // dipende dal bersaglio scelto (601.2c: i bersagli si scelgono prima di determinare il costo totale, 601.2f)
  if ((m = c.match(/^it targets an? ((?:(?:tapped|untapped|attacking|blocking|legendary) )?(?:creature|permanent|artifact|enchantment|land|planeswalker)(?: you control| you don't control| an opponent controls)?|creature spell|noncreature spell)$/i))) return { targets: parseTarget(`target ${m[1]}`) };
  if ((m = c.match(/^your opponents control (two|three|four|five) or more creatures$/i))) return { oppCreatures: nw(m[1]) };
  if ((m = c.match(/^an opponent controls an? (white|blue|black|red|green) permanent$/i))) return { oppColor: COLOR[m[1].toLowerCase()] };
  if (/^an opponent controls no basic lands$/i.test(c)) return { oppNoBasic: true };
  if (/^there is a land card in your graveyard$/i.test(c)) return { gyCount: { any: ['land'], min: 1 } };
  if ((m = c.match(/^there are (two|three|four|five|six|seven|eight|nine|ten) or more (creature|land|instant|sorcery|artifact) cards in your graveyard$/i))) return { gyCount: { any: [m[2].toLowerCase()], min: nw(m[1]) } };
  if ((m = c.match(/^you have (\w+) or more cards in your graveyard$/i)) && nw(m[1])) return { gyCount: { any: [], min: nw(m[1]) } };
  if ((m = c.match(/^an opponent has (\w+) or more cards in their graveyard$/i)) && nw(m[1])) return { oppGy: nw(m[1]) };
  if ((m = c.match(/^your life total is (\d+) or less$/i))) return { maxLife: Number(m[1]) };
  if (/^you gained life this turn$/i.test(c)) return { gained: 1 };
  if ((m = c.match(/^you've gained (\d+) or more life this turn$/i))) return { gained: Number(m[1]) };
  if ((m = c.match(/^there are (ten|\d+) or more nonland permanents on the battlefield$/i))) return { nonlandBf: nw(m[1]) };
  return null;
}
/** Riduzioni e aumenti di costo (601.2f). Ritorna una statica o null. */
function parseCostLine(l) {
  let m;
  if ((m = l.match(/^([A-Za-z ,]+?) spells you cast cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: m[1].toLowerCase(), n: -Number(m[2]) };
  if ((m = l.match(/^Spells you cast cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'any', n: -Number(m[1]) };
  // da dove si lancia la magia (la zona in cui è la carta quando la lanci)
  if ((m = l.match(/^Spells you cast from your graveyard cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'any', n: -Number(m[1]), from: ['graveyard'] };
  if ((m = l.match(/^Spells you cast from your graveyard or from exile cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'any', n: -Number(m[1]), from: ['graveyard', 'exile'] };
  if ((m = l.match(/^Spells you cast from anywhere other than your hand cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'any', n: -Number(m[1]), notFrom: 'hand' };
  // "The second spell you cast each turn costs {1} less to cast": vale se prima, in questo turno, hai lanciato una sola magia
  if ((m = l.match(/^The second spell you cast each turn costs \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'any', n: -Number(m[1]), nth: 2 };
  if ((m = l.match(/^Creature spells with (flying|trample|haste|deathtouch|lifelink|vigilance|reach|menace) you cast cost \{(\d+)\} less to cast$/))) return { kind: 'costMod', who: 'you', filter: 'creature', n: -Number(m[2]), kw: m[1] };
  if ((m = l.match(/^(White|Blue|Black|Red|Green|Artifact|Creature|Enchantment|Instant|Sorcery|Noncreature) spells you cast cost \{(\d+)\} more to cast$/))) return { kind: 'costMod', who: 'you', filter: m[1].toLowerCase(), n: Number(m[2]) };
  if ((m = l.match(/^([A-Za-z ,]+? )?spells your opponents cast cost \{(\d+)\} more to cast$/i))) return { kind: 'costMod', who: 'opp', filter: (m[1] || 'any').trim().toLowerCase() || 'any', n: Number(m[2]) };
  if ((m = l.match(/^([A-Za-z ,]+? )?spells cost \{(\d+)\} more to cast$/i))) return { kind: 'costMod', who: 'all', filter: (m[1] || 'any').trim().toLowerCase() || 'any', n: Number(m[2]) };
  if ((m = l.match(/^([A-Za-z ,]+? )?spells cost \{(\d+)\} less to cast$/i))) return { kind: 'costMod', who: 'all', filter: (m[1] || 'any').trim().toLowerCase() || 'any', n: -Number(m[2]) };
  if ((m = l.match(new RegExp(`^~ costs \\{(\\d+)\\} less to cast for each ${TYPE_PL} you control$`, 'i')))) return { kind: 'selfCost', n: Number(m[1]), per: m[2] };
  if ((m = l.match(new RegExp(`^~ costs \\{(\\d+)\\} less to cast if you control an? ${TYPE_PL}$`, 'i')))) return { kind: 'selfCost', n: Number(m[1]), ifAny: m[2] };
  // "This spell costs {X} less to cast, where X is the total power of creatures you control" (Ghalta, Primal Hunger):
  // la forza negativa sottrae, con totale 0 o meno nessuna riduzione; si riduce solo il generico (ruling su Scryfall)
  if (/^~ costs \{X\} less to cast, where X is the total power of creatures you control$/i.test(l)) return { kind: 'selfCost', totalPower: true };
  // forma generale (601.2f: riduzioni sottratte dal costo totale, calcolato e bloccato prima di pagare; mai sotto {0}):
  // "~ costs {N} less to cast for each <quantità>", "~ costs {N} less to cast if <condizione>", "~ costs {X} less to cast, where X is <quantità>"
  if ((m = l.match(/^~ costs \{(\d+)\} less to cast for each (.+)$/i))) { const q = costQty(m[2]); if (q) return { kind: 'selfCost', n: Number(m[1]), qty: q }; }
  if ((m = l.match(/^~ costs \{X\} less to cast, where X is (.+)$/i))) { const q = costQty(m[1].replace(/^the (?:number of )?/i, '')); if (q) return { kind: 'selfCost', n: 1, qty: q }; }
  if ((m = l.match(/^~ costs \{(\d+)\} less to cast if (.+)$/i))) { const c = costCond(m[2]); if (c) return { kind: 'selfCost', n: Number(m[1]), cond: c }; }
  return null;
}
function parseStatic(l) {
  let m;
  const cl = parseCostLine(l);
  if (cl) return cl;
  // forza e costituzione variabili
  if ((m = l.match(/^~'s power and toughness are each equal to the number of (creatures|lands|artifacts|enchantments|permanents|other creatures|basic lands|[A-Z][a-z]+s) you control$/))) return { kind: 'selfPT', count: { type: m[1].replace(/^other /, '').replace(/s$/, ''), other: /^other/.test(m[1]) } };
  if ((m = l.match(/^~'s power and toughness are each equal to the number of cards in your hand$/))) return { kind: 'selfPT', count: { hand: true } };
  if ((m = l.match(/^~'s power is equal to the number of (creatures|lands|artifacts|enchantments|[A-Z][a-z]+s) you control$/))) return { kind: 'selfPT', count: { type: m[1].replace(/s$/, '') }, powerOnly: true };
  if ((m = l.match(new RegExp(`^~ gets \\+(\\d+)\\/\\+(\\d+) for each ${TYPE_PL} you control$`, 'i')))) return { kind: 'selfPump', p: +m[1], t: +m[2], per: m[3] };
  if ((m = l.match(new RegExp(`^(?:Metalcraft — )?~ gets ([+-]\\d+)\\/([+-]\\d+)(?: and has (${KW_RE}))? as long as you control (\\w+) or more (artifacts|creatures|lands|enchantments)$`, 'i')))) return { kind: 'selfPump', p: +m[1], t: +m[2], kw: m[3]?.toLowerCase(), cond: { type: m[5].replace(/s$/, ''), min: num(m[4]) } };
  if ((m = l.match(new RegExp(`^(?:Metalcraft — )?As long as you control (\\w+) or more (artifacts|creatures|lands|enchantments), ~ gets ([+-]\\d+)\\/([+-]\\d+)(?: and has (${KW_RE}))?$`, 'i')))) return { kind: 'selfPump', p: +m[3], t: +m[4], kw: m[5]?.toLowerCase(), cond: { type: m[2].replace(/s$/, ''), min: num(m[1]) } };
  if ((m = l.match(new RegExp(`^(?:Metalcraft — )?As long as you control (\\w+) or more (artifacts|creatures|lands|enchantments), ~ has (${KW_RE})(?: and (${KW_RE}))?$`, 'i')))) return { kind: 'selfPump', p: 0, t: 0, kw: m[3].toLowerCase(), kw2: m[4]?.toLowerCase(), cond: { type: m[2].replace(/s$/, ''), min: num(m[1]) } };
  // Soglia: "~ gets +3/+3 as long as seven or more cards are in your graveyard" (anche "as long as there are seven or more cards in your graveyard")
  if ((m = l.match(new RegExp(`^~ gets ([+-]\\d+)\\/([+-]\\d+)(?: and has (${KW_RE}))? as long as (?:there are (\\w+) or more cards in your graveyard|(\\w+) or more cards are in your graveyard)$`, 'i'))) && nw(m[4] || m[5])) return { kind: 'selfPump', p: +m[1], t: +m[2], kw: m[3]?.toLowerCase(), cond: { gy: nw(m[4] || m[5]) } };
  // benedizione della città (702.131c): "~ gets +3/+0 as long as you have the city's blessing", "~ has flying as long as ..."
  if ((m = l.match(new RegExp(`^~ gets ([+-]\\d+)\\/([+-]\\d+)(?: and has (${KW_RE}))? as long as you have the city's blessing$`, 'i')))) return { kind: 'selfPump', p: +m[1], t: +m[2], kw: m[3]?.toLowerCase(), cond: { blessing: true } };
  if ((m = l.match(new RegExp(`^As long as you have the city's blessing, ~ gets ([+-]\\d+)\\/([+-]\\d+)(?: and has (${KW_RE}))?$`, 'i')))) return { kind: 'selfPump', p: +m[1], t: +m[2], kw: m[3]?.toLowerCase(), cond: { blessing: true } };
  if ((m = l.match(new RegExp(`^~ has (${KW_RE})(?:,? and (${KW_RE}))? as long as you have the city's blessing$`, 'i'))) || (m = l.match(new RegExp(`^As long as you have the city's blessing, ~ has (${KW_RE})(?:,? and (${KW_RE}))?$`, 'i')))) return { kind: 'selfPump', p: 0, t: 0, kw: m[1].toLowerCase(), kw2: m[2]?.toLowerCase(), cond: { blessing: true } };
  const KW2 = (a, b) => [a, b].filter(Boolean).map((x) => x.toLowerCase());
  if ((m = l.match(new RegExp(`^(Other )?creatures you control get ([+-]\\d+)\\/([+-]\\d+)(?: and have (${KW_RE})(?: and (${KW_RE}))?)?$`, 'i')))) return { kind: 'anthem', others: !!m[1], p: +m[2], t: +m[3], kws: KW2(m[4], m[5]) };
  if ((m = l.match(new RegExp(`^(Other )?creatures you control have (${KW_RE})(?:,? and (${KW_RE}))?$`, 'i')))) return { kind: 'anthem', others: !!m[1], p: 0, t: 0, kws: KW2(m[2], m[3]) };
  if ((m = l.match(new RegExp(`^Other ([A-Z][a-z]+) creatures you control get ([+-]\\d+)\\/([+-]\\d+)(?: and have (${KW_RE}))?$`)))) return { kind: 'anthem', others: true, subtype: m[1], p: +m[2], t: +m[3], kws: KW2(m[4]) };
  if ((m = l.match(new RegExp(`^(White|Blue|Black|Red|Green) creatures you control get ([+-]\\d+)\\/([+-]\\d+)$`)))) return { kind: 'anthem', color: COLOR[m[1].toLowerCase()], p: +m[2], t: +m[3], kws: [] };
  if ((m = l.match(new RegExp(`^(Enchanted|Equipped) creature gets ([+-]\\d+)\\/([+-]\\d+)(?:,? and has (${KW_RE})(?:,? and (${KW_RE}))?)?$`, 'i')))) return { kind: 'attached', p: +m[2], t: +m[3], kws: KW2(m[4], m[5]) };
  if ((m = l.match(new RegExp(`^(Enchanted|Equipped) creature has (${KW_RE})(?:,? and (${KW_RE}))?$`, 'i')))) return { kind: 'attached', p: 0, t: 0, kws: KW2(m[2], m[3]) };
  if ((m = l.match(/^(Enchanted|Equipped) creature can't attack or block$/i))) return { kind: 'attached', p: 0, t: 0, kws: ['cantAttack', 'cantBlock'] };
  if ((m = l.match(/^(Enchanted|Equipped) creature can't block$/i))) return { kind: 'attached', p: 0, t: 0, kws: ['cantBlock'] };
  if ((m = l.match(/^Enchanted creature doesn't untap during its controller's untap step$/i))) return { kind: 'attached', p: 0, t: 0, kws: ['noUntap'] };
  if ((m = l.match(/^As long as your devotion to ((?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?) is less than (\w+), ~ isn't a creature$/i))) return { kind: 'devotionGod', colors: m[1].toLowerCase().split(' and ').map((c) => COLOR[c]), n: num(m[2]) };
  if (/^You may play an additional land on each of your turns$/i.test(l)) return { kind: 'extraLand' };
  // "During your turn, ~ has first strike" (anche la vecchia forma "As long as it's your turn"): parola chiave solo nel turno di chi lo controlla
  if ((m = l.match(new RegExp(`^(?:During your turn|As long as it's your turn), ~ has (${KW_RE})(?:,? and (${KW_RE}))?$`, 'i')))) return { kind: 'kwStatic', kws: [m[1], m[2]].filter(Boolean).map((x) => x.toLowerCase()), yourTurn: true };
  if (/^~ can't block$/i.test(l)) return { kind: 'selfKw', kw: 'cantBlock' };
  if (/^~ can't be blocked$/i.test(l)) return { kind: 'selfKw', kw: 'unblockable' };
  if (/^~ can't be blocked by more than one creature$/i.test(l)) return { kind: 'selfKw', kw: 'maxOneBlocker' }; // restrizione di blocco (509.1b)
  if (/^~ can't attack or block$/i.test(l)) return { kind: 'selfKw', kw: 'cantAttack', kw2: 'cantBlock' };
  if (/^~ can block only creatures with flying$/i.test(l)) return { kind: 'selfKw', kw: 'blockFlyersOnly' };
  if (/^~ attacks each combat if able$/i.test(l)) return { kind: 'selfKw', kw: 'mustAttack' };
  if (/^~ doesn't untap during your untap step$/i.test(l)) return { kind: 'selfKw', kw: 'noUntap' };
  // "Skip your draw step" (614.1b/614.10: sostituzione, il passo non avviene; 614.10a: niente di ciò che era previsto in quel passo)
  if (/^Skip your draw step$/i.test(l)) return { kind: 'skipDraw' };
  return null;
}

const cache = new Map();
/**
 * Compila una carta. Campi principali:
 *  keywords, mana (abilità di mana senza costo), abilities (attivate), triggers (innescate), statics,
 *  spell (effetti di istantaneo/stregoneria), modes (magie modali), aura (bersaglio delle Aure),
 *  manual (frasi ignote), guided (frasi di cui si conosce il momento ma non l'effetto), level.
 */
export function compileCard(card) {
  if (cache.has(card.id)) return cache.get(card.id);
  const face = card.faces ? card.faces[0] : card;
  const front = (face.tl || card.tl || '').split(' // ')[0];
  const isSpell = /\b(Instant|Sorcery)\b/.test(front);
  const isPw = /\bPlaneswalker\b/.test(front);
  const out = {
    keywords: new Set(), mana: [], abilities: [], triggers: [], statics: [], spell: null, modes: null, aura: null,
    etb: null, entersTapped: false, entersCounters: 0, manual: [], guided: [], level: 'full',
    uncounterable: false, noMaxHand: false, shock: 0, tappedUnless: null, xSpell: /\{X\}/.test(face.mc || card.mc || ''),
    devotionRefs: [], manaTapOther: [], selfCost: null, entersTime: 0, cycling: null, addCost: null, chooseColor: null, flashback: null,
  };
  const text = normalize(face.ot ?? card.ot, face.n || card.n);
  for (const m of text.matchAll(/devotion to ((?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?)/gi)) out.devotionRefs.push(m[1].toLowerCase().split(' and ').map((c) => COLOR[c]));
  let lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // magie modali: "Choose one —" + "• ..."
  const MODAL = /^Choose (one|two|three|one or more|one or both|any number)(?: —|\. If you control a commander as you cast ~, you may choose both instead\.?)$/i;
  const modalIdx = lines.findIndex((l) => MODAL.test(l));
  if (modalIdx >= 0) {
    const bullets = lines.slice(modalIdx + 1).filter((l) => l.startsWith('•')).map((l) => l.replace(/^•\s*/, ''));
    const parsed = bullets.map((b) => parseSentences(b));
    // modi non capiti: restano passi guidati dentro il loro modo (il motore gestisce scelta, bersagli noti e ordine)
    const partial = bullets.map((b, i) => parsed[i] || parsePartial(b) || [{ op: 'manualStep', text: b }]);
    const w = lines[modalIdx].match(MODAL)[1].toLowerCase();
    const cnt = { one: [1, 1], two: [2, 2], three: [3, 3], 'one or more': [1, bullets.length], 'one or both': [1, 2], 'any number': [0, bullets.length] }[w];
    if (isSpell && bullets.length && cnt && (parsed.every(Boolean) || partial.some((fx) => fx.some((e) => e.op !== 'manualStep')))) {
      out.modes = partial;
      out.modeTexts = bullets;
      if (cnt[1] > 1 || cnt[0] !== 1 || /commander/i.test(lines[modalIdx])) out.modeCount = { min: cnt[0], max: cnt[1], commanderBoth: /commander/i.test(lines[modalIdx]) };
      if (!parsed.every(Boolean)) out.guided.push(...bullets.filter((_, i) => !parsed[i]).map((b) => `• ${b}`));
    }
    else out.manual.push(...lines.slice(modalIdx));
    lines = lines.slice(0, modalIdx);
  }

  // costi aggiuntivi di lancio (601.2b): sacrificare, scartare, pagare vita
  const addCostLine = (l) => {
    const m = l.match(/^As an additional cost to cast ~, (sacrifice (?:a|an) (creature|artifact|land|permanent|enchantment)|discard (a|two) cards?|pay (\d+) life)$/i);
    if (!m) return false;
    out.addCost = m[2] ? { sacrifice: { what: m[2].toLowerCase(), another: false } } : m[3] ? { discard: num(m[3]) } : { life: Number(m[4]) };
    return true;
  };
  const cyclingLine = (l) => {
    let m;
    if ((m = l.match(/^Flashback ((?:\{[^}]+\})+)$/i))) { out.flashback = { mana: m[1] }; return true; }
    // Ripercorrere (702.81a): dal cimitero, scartando una carta terra come costo aggiuntivo; dopo torna dove andrebbe normalmente
    if (/^Retrace$/i.test(l)) { out.retrace = true; return true; }
    // Rilancio (702.133a): istantanei e stregonerie dal cimitero scartando una carta; poi la carta va in esilio
    if (/^Jump-start$/i.test(l) && isSpell) { out.jumpStart = true; return true; }
    // Fuga (702.138a): costo alternativo dal cimitero (mana + esiliare altre carte dal tuo cimitero)
    if ((m = l.match(/^Escape—((?:\{[^}]+\})+), Exile (a|one|two|three|four|five|six|seven|eight|nine|ten|\d+) other cards? from your graveyard$/i))) { out.escape = { mana: m[1], exile: num(m[2]) }; return true; }
    // 702.138c: "escapes with N +1/+1 counters on it" (solo se il permanente è fuggito)
    if ((m = l.match(/^~ escapes with (a|an|one|two|three|four|five|six|\d+) \+1\/\+1 counters?(?: on it)?$/i))) { out.escapeCounters = num(m[1]); return true; }
    // Complotto (702.170a/d): azione speciale dalla mano; la carta si lancia in un turno successivo senza pagarne il costo di mana, come una stregoneria
    if ((m = l.match(/^Plot ((?:\{[^}]+\})+)$/i)) && !/\bLand\b/.test(front)) { out.plot = m[1]; return true; }
    // Presagio (702.143a): azione speciale nel proprio turno ({2}, esilio a faccia in giù); in un turno successivo si lancia per il costo di presagio
    if ((m = l.match(/^Foretell ((?:\{[^}]+\})+)$/i)) && !/\bLand\b/.test(front)) { out.foretell = m[1]; return true; }
    if ((m = l.match(/^Cycling ((?:\{[^}]+\})+)$/i))) { out.cycling = { mana: m[1], effects: [{ op: 'draw', n: 1 }] }; return true; }
    if ((m = l.match(/^(Plains|Island|Swamp|Mountain|Forest|Basic land)cycling ((?:\{[^}]+\})+)$/i))) {
      const w = m[1].toLowerCase();
      out.cycling = { mana: m[2], effects: [{ op: 'search', n: 1, upTo: false, filter: w === 'basic land' ? { basic: true, types: ['Land'] } : { subtypes: [CAP(w)] }, to: 'hand', tapped: false }] };
      return true;
    }
    return false;
  };
  const handleLine = (line0) => {
    // parola d'abilità senza regole proprie ("Metalcraft — ", "Threshold — "...): si toglie
    const aw = line0.match(/^(Metalcraft|Threshold|Hellbent|Morbid|Raid|Revolt|Ferocious|Delirium|Spell mastery|Fateful hour|Domain|Coven|Formidable|Constellation|Magecraft|Alliance|Heroic|Inspired|Battalion|Bloodrush|Celebration|Eerie|Survival|Valiant|Pack tactics|Lieutenant|Council's dilemma|Will of the council|Kinship|Imprint|Void|Descend \d+|Rally|Enrage|Undergrowth|Adamant|Addendum|Channel|Grandeur|Parley|Radiance|Sweep|Join forces|Tempting offer|Secret council) — (.+)$/);
    const line = aw && !/^Landfall$/.test(aw[1]) ? aw[2] : line0;
    const l = line.replace(/\.$/, '');
    let m;
    if (cyclingLine(l) || addCostLine(l)) return;
    // parole chiave: "Flying, vigilance"
    const parts = l.split(/,\s*|;\s*/).map((x) => x.toLowerCase());
    if (parts.every((p) => KEYWORDS.includes(p) || EXTRA_KW.includes(p) || /^partner with /.test(p) || /^(ward \{\d+\}|toxic \d+|annihilator \d+|afflict \d+|bushido \d+|renown \d+|vanishing(?: \d+)?|mentor|exploit|job select|battle cry|unleash|devour \d+|saddle \d+|fading \d+|fabricate \d+|protection from (white|blue|black|red|green|everything|creatures|artifacts))$/.test(p))) {
      for (const p of parts) {
        let k;
        if ((k = p.match(/^ward \{(\d+)\}$/))) out.ward = Number(k[1]);
        else if ((k = p.match(/^toxic (\d+)$/))) out.toxic = Number(k[1]);
        else if ((k = p.match(/^annihilator (\d+)$/))) out.triggers.push({ ev: 'attacks', effects: [{ op: 'sacrifice', who: 'each opponent', n: Number(k[1]), what: 'permanent' }], text: line });
        else if ((k = p.match(/^afflict (\d+)$/))) out.triggers.push({ ev: 'becomesBlocked', effects: [{ op: 'loseLife', n: Number(k[1]), each: true }], text: line });
        else if ((k = p.match(/^bushido (\d+)$/))) out.triggers.push({ ev: 'blocksOrBlocked', effects: [{ op: 'pump', p: `+${k[1]}`, t: `+${k[1]}`, self: true }], text: line });
        else if ((k = p.match(/^protection from (.+)$/))) (out.protection ||= []).push(COLOR[k[1]] || k[1]);
        // Fama N (702.112a): innesco con "if it isn't renowned" (controllato all'innesco e alla risoluzione)
        else if ((k = p.match(/^renown (\d+)$/))) out.triggers.push({ ev: 'combatDamagePlayer', ifNotRenowned: true, effects: [{ op: 'renown', n: Number(k[1]) }], text: line });
        // Svanire (702.63a/b): segnalini tempo all'entrata (solo con il numero), uno in meno a ogni tuo mantenimento, sacrificio quando si toglie l'ultimo
        else if ((k = p.match(/^vanishing(?: (\d+))?$/))) { if (k[1]) out.entersTime = (out.entersTime || 0) + Number(k[1]); out.triggers.push({ ev: 'upkeep', yours: true, ifTime: true, effects: [{ op: 'vanish' }], text: line }); }
        // Mentore (702.134a): bersaglio "attacking creature with power less than this creature's power", ricontrollato alla risoluzione
        else if (p === 'mentor') out.triggers.push({ ev: 'attacks', effects: [{ op: 'counters', n: 1, target: { label: 'target attacking creature with power less than ~\'s power', types: ['Creature'], attacking: true, lessPowerThanSource: true } }], text: line });
        // Sfruttare (702.110a): "When this creature enters, you may sacrifice a creature"; 702.110b: "exploits a creature" solo se lo sacrifichi alla risoluzione
        else if (p === 'exploit') out.triggers.push({ ev: 'etb', effects: [{ op: 'exploitCheck' }, { op: 'mayCost', cost: { sacrifice: { what: 'creature', another: false } }, then: [{ op: 'exploited' }] }], text: line });
        // Scegli il mestiere (702.182a): pedina Eroe 1/1 incolore, poi l'Equipaggiamento le si attacca
        // Grido di battaglia (702.91a): "Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn"; 702.91b: ogni istanza si innesca da sola
        // Scatenare (702.98a): può entrare con un segnalino +1/+1 in più; non può bloccare finché ha un segnalino +1/+1 (uno qualsiasi, ruling di Tesak)
        else if (p === 'unleash') out.unleash = true;
        // Divorare N (702.82a): mentre entra si sacrificano quante creature si vuole, N segnalini +1/+1 per ognuna.
        // Con forza o costituzione stampata non positiva (o variabile) resta a mano: le azioni di stato potrebbero agire prima della scelta
        else if ((k = p.match(/^devour (\d+)$/))) { if (Number(face.t ?? card.t) > 0) out.devour = Number(k[1]); else out.manual.push(line); }
        else if (p === 'battle cry') out.triggers.push({ ev: 'attacks', effects: [{ op: 'pumpAll', p: '+1', t: '+0', attacking: true, other: true }], text: line });
        else if (p === 'job select') out.triggers.push({ ev: 'etb', effects: [{ op: 'token', n: 1, p: 1, t: 1, colors: [], subtypes: 'Hero', kws: [], artifact: false, tapped: false }, { op: 'attach', ref: 'created' }], text: line });
        // Sellare N (702.171a): tappa altre creature stappate con forza totale N o più; sellata fino alla fine del turno; solo come stregoneria
        else if ((k = p.match(/^saddle (\d+)$/))) out.abilities.push({ cost: { mana: '', tap: false, saddle: Number(k[1]) }, effects: [{ op: 'saddle' }], sorcery: true, text: line });
        // Dissolvenza (702.32a): entra con N segnalini dissolvenza; a ogni tuo mantenimento ne togli uno, se non puoi la sacrifichi
        else if ((k = p.match(/^fading (\d+)$/))) { out.entersFade = (out.entersFade || 0) + Number(k[1]); out.triggers.push({ ev: 'upkeep', yours: true, effects: [{ op: 'fade' }], text: line }); }
        // Fabbricare N (702.123a/b): all'entrata, N segnalini +1/+1 oppure N pedine Servo 1/1; ogni istanza si innesca da sola
        else if ((k = p.match(/^fabricate (\d+)$/))) out.triggers.push({ ev: 'etb', effects: [{ op: 'fabricate', n: Number(k[1]) }], text: line });
        else if (p === 'persist' || p === 'undying') { out.keywords.add(p); out.triggers.push({ ev: 'dies', effects: [{ op: 'returnCounter', kind: p }], text: line }); }
        else out.keywords.add(p.startsWith('partner') ? 'partner' : p);
      }
      return;
    }
    // Potenziamento (702.193a): "Power-up — [Costo]: [Effetto]" = abilità attivata, una volta sola; se il permanente è entrato
    // in questo turno il costo si riduce del suo costo di mana (702.193b). Simboli ibridi, phyrexiani o {X}: resta a mano
    if ((m = l.match(/^Power-up — ((?:\{[^}]+\})+): (.+)$/))) {
      const plain = (mc) => /^(?:\{(?:\d+|[WUBRGC])\})*$/.test(mc || '');
      if (!plain(m[1]) || !plain(face.mc ?? card.mc) || !(face.mc ?? card.mc)) { out.manual.push(line); return; }
      const full = parseSentences(m[2]);
      const effects = full || parsePartial(m[2]);
      out.abilities.push({ cost: { mana: m[1], tap: false }, effects, powerUp: true, text: line });
      if (!full) out.guided.push(line);
      return;
    }
    // Ninjutsu (702.49a): dalla mano, riportando in mano un tuo attaccante non bloccato ("Commander ninjutsu" resta a mano)
    if ((m = l.match(/^Ninjutsu ((?:\{[^}]+\})+)$/i))) { out.abilities.push({ cost: { mana: m[1], tap: false, ninjutsu: true }, effects: [{ op: 'ninjutsu' }], fromHand: true, ninjutsu: true, text: line }); return; }
    // 502.3: chi è attivo sceglie quali permanenti stappare; la scelta si segna sul permanente
    if (/^You may choose not to untap ~ during your untap step$/i.test(l)) { out.mayStayTapped = true; return; }
    // Rinforzo N (702.165a): "When this creature enters, put N +1/+1 counters on target creature. If that's another creature,
    // it gains the following abilities until end of turn" (solo quelle stampate sotto il Rinforzo, 702.165c)
    if ((m = l.match(/^Backup (\d+)$/i))) {
      const below = lines.slice(lines.indexOf(line0) + 1);
      const kws = [], other = [];
      for (const b of below) { const ps = b.replace(/\.$/, '').split(/,\s*/).map((x) => x.toLowerCase()); if (ps.every((x) => KEYWORDS.includes(x))) kws.push(...ps); else other.push(b); }
      out.triggers.push({ ev: 'etb', effects: [{ op: 'backup', n: Number(m[1]), kws, target: parseTarget('target creature'), ...(other.length ? { manualText: `Backup: ${other.join(' / ')}` } : {}) }], text: line });
      if (other.length) out.guided.push(line);
      return;
    }
    // Stazione (702.184a): "Tap another untapped creature you control: Put a number of charge counters on this permanent equal to the tapped creature's power. Activate only as a sorcery"
    if (/^Station$/i.test(l)) { out.abilities.push({ cost: { mana: '', tap: false, tapCreature: true }, effects: [{ op: 'station' }], sorcery: true, station: true, text: line }); return; }
    // Armatura d'ombra (702.89a, già "totem armor" 702.89b): la gestisce il motore quando il permanente incantato verrebbe distrutto
    if (/^Umbra armor$/i.test(l) && /\bAura\b/.test(front)) { out.umbra = true; return; }
    // Ward con costo in vita (702.21a): neutralizzata a meno che chi la controlla paghi N punti vita (119.4: solo se ne ha almeno N)
    if ((m = l.match(/^Ward—Pay (\d+) life$/i))) { out.wardLife = Number(m[1]); return; }
    // Start your engines! (702.179a): chi controlla questo permanente e non ha velocità parte da 1 (azione di stato)
    if (/^Start your engines!$/i.test(l)) { out.startEngines = true; return; }
    if (/^You may look at the top card of your library any time$/i.test(l)) { out.statics.push({ kind: 'lookTop' }); return; }
    if (/^~ can be your commander$/i.test(l) || /^Choose a Background$/i.test(l)) return; // regola di costruzione del mazzo
    if (/^If ~ is in your opening hand, you may begin the game with it on the battlefield$/i.test(l)) { out.leyline = true; return; }
    if ((m = l.match(/^\{T\}: Add one mana of any (?:color|type) that a land (an opponent|you) controls? could produce$/))) { out.mana.push({ landColors: m[1] === 'you' ? 'you' : 'opp' }); return; }
    if ((m = l.match(/^~ can't be blocked by creatures with power (\d+) or less$/i))) { out.minBlockerPower = Number(m[1]) + 1; return; }
    if ((m = l.match(/^~ can't be blocked by creatures with power (\d+) or greater$/i))) { out.maxBlockerPower = Number(m[1]) - 1; return; }
    if ((m = l.match(/^~ can't be blocked except by (?:two|three) or more creatures$/i))) { out.keywords.add('menace'); return; }
    if ((m = l.match(/^Kicker ((?:\{[^}]+\})+)$/i))) { out.kicker = m[1]; return; }
    if ((m = l.match(/^(Morph|Megamorph|Disguise) ((?:\{[^}]+\})+)$/i))) { out.morph = { cost: m[2], mega: /mega/i.test(m[1]), disguise: /disguise/i.test(m[1]) }; return; }
    if ((m = l.match(/^Evoke ((?:\{[^}]+\})+)$/i))) { out.evoke = m[1]; return; }
    // Scatto (702.109a): costo alternativo; se pagato, rapidità finché resta sul campo e ritorno in mano all'inizio della prossima sottofase finale
    if ((m = l.match(/^Dash ((?:\{[^}]+\})+)$/i))) { out.dash = m[1]; return; }
    // Salire di livello (702.87a): "[Costo]: metti un segnalino livello su questo permanente. Attiva solo come una stregoneria"
    if ((m = l.match(/^Level up ((?:\{[^}]+\})+)$/i))) { out.abilities.push({ cost: { mana: m[1], tap: false }, effects: [{ op: 'levelUp' }], sorcery: true, levelUp: true, text: line }); return; }
    if (/^Delve$/i.test(l)) { out.keywords.add('delve'); return; }
    // Ascesa (702.131a/b): con dieci o più permanenti ottieni la benedizione della città per il resto della partita
    if (/^Ascend$/i.test(l)) { out.ascend = true; return; }
    if (/^If one or more \+1\/\+1 counters would be put on a creature you control, that many plus one \+1\/\+1 counters are put on it instead$/i.test(l)) { out.statics.push({ kind: 'counterPlus', n: 1 }); return; }
    if (/^If (?:one or more tokens would be created under your control|an effect would create one or more tokens under your control), (?:twice that many of those tokens are created instead|it creates twice that many of those tokens instead)$/i.test(l)) { out.statics.push({ kind: 'tokenDouble' }); return; }
    if (/^If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead$/i.test(l)) { out.statics.push({ kind: 'counterDouble', any: true }); return; } // ogni tipo di segnalino (anche tempo, 122.6)
    if (/^If one or more \+1\/\+1 counters would be put on a creature you control, twice that many \+1\/\+1 counters are put on it instead$/i.test(l)) { out.statics.push({ kind: 'counterDouble' }); return; }
    // Eco (702.31) e mantenimento cumulativo (702.24): solo costi in mana
    if ((m = l.match(/^Echo ((?:\{[^}]+\})+)$/i))) { out.echo = m[1]; out.triggers.push({ ev: 'upkeep', yours: true, echo: true, effects: [{ op: 'echo', mana: m[1] }], text: line }); return; }
    if ((m = l.match(/^Cumulative upkeep ((?:\{[^}]+\})+)$/i))) { out.triggers.push({ ev: 'upkeep', yours: true, effects: [{ op: 'cumulativeUpkeep', mana: m[1] }], text: line }); return; }
    // Dissotterrare (702.84): dal cimitero, con rapidità, esiliata alla prossima sottofase finale o se lascerebbe il campo
    if ((m = l.match(/^Unearth ((?:\{[^}]+\})+)$/i))) { out.abilities.push({ cost: { mana: m[1], tap: false }, effects: [{ op: 'unearth' }], sorcery: true, fromGy: true, unearth: true, text: line }); return; }
    // Sete di sangue (702.54), Modulare (702.43), Spostamento d'anima (702.46)
    if ((m = l.match(/^Bloodthirst (\d+)$/i))) { out.bloodthirst = Number(m[1]); return; }
    if ((m = l.match(/^Modular (\d+)$/i))) {
      out.entersCounters = (typeof out.entersCounters === 'number' ? out.entersCounters : 0) + Number(m[1]);
      out.triggers.push({ ev: 'dies', effects: [{ op: 'modular', target: parseTarget('target artifact creature'), optional: true }], text: line });
      return;
    }
    if ((m = l.match(/^Soulshift (\d+)$/i))) {
      const spec = { label: `target Spirit card with mana value ${m[1]} or less from your graveyard`, zone: 'graveyard', gyOwner: 'you', types: null, subtypes: ['Spirit'], maxMv: Number(m[1]) };
      out.triggers.push({ ev: 'dies', effects: [{ op: 'toHand', target: spec, optional: true }], text: line });
      return;
    }
    // Per Mirrodin! (702.163): pedina Ribelle 2/2 rossa, poi l'Equipaggiamento le si attacca
    if (/^For Mirrodin!$/i.test(l)) { out.triggers.push({ ev: 'etb', effects: [{ op: 'token', n: 1, p: 2, t: 2, colors: ['R'], subtypes: 'Rebel', kws: [], artifact: false, tapped: false }, { op: 'attach', ref: 'created' }], text: line }); return; }
    if ((m = l.match(/^~ can't attack unless defending player controls an? (Plains|Island|Swamp|Mountain|Forest)$/i))) { out.attackUnless = CAP(m[1].toLowerCase()); return; }
    // innesco di stato (603.8): "When you control no Islands, sacrifice ~"
    if ((m = l.match(/^When you control no (Plains|Islands|Swamps|Mountains|Forests), sacrifice ~$/i))) { out.stateSac = { type: CAP(m[1].toLowerCase()).replace(/s$/, '').replace(/^Plain$/, 'Plains'), text: line }; return; }
    // Saghe: "I — ...", "II, III — ..."
    if ((m = l.match(/^((?:I|II|III|IV|V|VI)(?:, (?:I|II|III|IV|V|VI))*) — (.+)$/))) {
      const R2 = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
      const fx = parseSentences(m[2]) || parsePartial(m[2]);
      for (const ch of m[1].split(', ')) (out.chapters ||= {})[R2[ch]] = { effects: fx, text: line };
      if (!parseSentences(m[2])) out.guided.push(line);
      return;
    }
    if (/^Living weapon$/i.test(l)) { out.triggers.push({ ev: 'etb', effects: [{ op: 'livingWeapon' }], text: line }); return; }
    if (/^As ~ enters(?: the battlefield)?, choose a creature type$/i.test(l)) { out.chooseType = true; return; }
    if ((m = l.match(/^(Other )?creatures you control of the chosen type get ([+-]\d+)\/([+-]\d+)(?: and have (\w+))?$/i))) { out.statics.push({ kind: 'anthem', others: !!m[1], chosenType: true, p: +m[2], t: +m[3], kws: m[4] && KEYWORDS.includes(m[4].toLowerCase()) ? [m[4].toLowerCase()] : [] }); return; }
    if ((m = l.match(/^Creature spells you cast of the chosen type cost \{(\d+)\} less to cast$/i))) { out.statics.push({ kind: 'costMod', who: 'you', filter: 'chosen', n: -Number(m[1]) }); return; }
    if (/^~ is the chosen type in addition to its other types$/i.test(l)) return; // conta solo per le tribù: il tipo scelto vale già per le statiche
    if (/^You may play lands from your graveyard$/i.test(l)) { out.statics.push({ kind: 'landsFromGy' }); return; }
    if (/^Extort$/i.test(l)) { out.triggers.push({ ev: 'cast', filter: 'any', effects: [{ op: 'mayCost', cost: { mana: '{W/B}' }, then: [{ op: 'loseLife', n: 1, each: true }, { op: 'gain', n: 1 }] }], text: line }); return; }
    if ((m = l.match(/^Crew (\d+)$/i))) { out.abilities.push({ cost: { mana: '', tap: false, crew: Number(m[1]) }, effects: [{ op: 'animateSelf' }], text: line }); return; }
    if ((m = l.match(/^Equip legendary creature (\{[^—]+\})$/))) { out.abilities.push({ cost: { mana: m[1], tap: false }, effects: [{ op: 'attach', target: parseTarget('target legendary creature you control') }], sorcery: true, equip: true, text: line }); return; }
    if (/^Evolve$/i.test(l)) { out.triggers.push({ ev: 'creatureEnters', other: true, yours: true, effects: [{ op: 'evolve' }], text: line }); return; }
    // abilità di mana senza costo oltre a {T}
    if ((m = l.match(/^\{T\}: Add ((?:\{[WUBRGC]\})+)$/))) { out.mana.push({ produce: [...m[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]) }); return; }
    if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\} or \{([WUBRGC])\}$/))) { out.mana.push({ choice: [m[1], m[2]] }); return; }
    if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\}, \{([WUBRGC])\}, or \{([WUBRGC])\}$/))) { out.mana.push({ choice: [m[1], m[2], m[3]] }); return; }
    if (/^\{T\}: Add one mana of any color$/.test(l)) { out.mana.push({ choice: ['W', 'U', 'B', 'R', 'G'] }); return; }
    if (/^\{T\}: Add one mana of any color in your commander's color identity$/.test(l)) { out.mana.push({ identity: true }); return; }
    // abilità di mana con un effetto in più (605.1a, 605.3b: si risolve subito, senza pila): "Each opponent gains 1 life" (Grove of the Burnwillows)
    if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\}(?: or \{([WUBRGC])\})?\. Each opponent gains (\d+) life$/))) { out.mana.push(m[2] ? { choice: [m[1], m[2]], oppGain: Number(m[3]) } : { produce: [m[1]], oppGain: Number(m[3]) }); return; }
    if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\}(?: or \{([WUBRGC])\})?\. ~ deals (\d+) damage to you$/))) { out.mana.push(m[2] ? { choice: [m[1], m[2]], pain: Number(m[3]) } : { produce: [m[1]], pain: Number(m[3]) }); return; }
    // stessa forma con più mana ("{T}: Add {C}{C}. This land deals 2 damage to you.", Ancient Tomb) o un mana di qualsiasi colore
    if ((m = l.match(/^\{T\}: Add ((?:\{[WUBRGC]\}){2,})\. ~ deals (\d+) damage to you$/))) { out.mana.push({ produce: [...m[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]), pain: Number(m[2]) }); return; }
    if ((m = l.match(/^\{T\}: Add one mana of any color\. ~ deals (\d+) damage to you$/))) { out.mana.push({ choice: ['W', 'U', 'B', 'R', 'G'], pain: Number(m[1]) }); return; }
    // entrata
    if (/^~ can't be countered$/i.test(l)) { out.uncounterable = true; return; }
    if (/^You have no maximum hand size$/i.test(l)) { out.noMaxHand = true; return; }
    if ((m = l.match(/^As ~ enters(?: the battlefield)?, you may pay (\d+) life\. If you don't, it enters(?: the battlefield)? tapped$/i))) { out.shock = Number(m[1]); return; }
    if (/^~ enters(?: the battlefield)? tapped$/i.test(l)) { out.entersTapped = true; return; }
    if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless you control two or (more|fewer) other lands$/i))) { out.tappedUnless = { lands: m[1].toLowerCase() === 'more' ? 'min2' : 'max2' }; return; }
    if (/^~ enters(?: the battlefield)? tapped unless you control two or more basic lands$/i.test(l)) { out.tappedUnless = { basics: 2 }; return; }
    if (/^~ enters(?: the battlefield)? tapped unless you control a basic land$/i.test(l)) { out.tappedUnless = { basics: 1 }; return; }
    if (/^~ enters(?: the battlefield)? tapped unless you control a legendary creature$/i.test(l)) { out.tappedUnless = { legendaryCreature: true }; return; }
    if (/^~ enters(?: the battlefield)? tapped unless you control a planeswalker$/i.test(l)) { out.tappedUnless = { planeswalker: true }; return; }
    // "unless a player has 13 or less life" (Razortrap Gorge): un giocatore qualsiasi, anche chi la controlla
    if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless a player has (\d+) or less life$/i))) { out.tappedUnless = { anyLifeMax: Number(m[1]) }; return; }
    // "unless your opponents control eight or more lands" (Turbulent Moor): le terre di tutti gli avversari insieme, già sul campo
    // (ruling: le terre che entrano insieme a questa non contano)
    if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless your opponents control (two|three|four|five|six|seven|eight|nine|ten|\d+) or more lands$/i))) { out.tappedUnless = { oppLands: num(m[1]) }; return; }
    if ((m = l.match(/^As ~ enters(?: the battlefield)?, choose a color(?: other than (white|blue|black|red|green))?$/i))) { out.chooseColor = { except: m[1] ? COLOR[m[1].toLowerCase()] : null }; return; }
    if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\} or one mana of the chosen color$/))) { out.mana.push({ produce: [m[1]] }, { chosen: true }); return; }
    if (/^\{T\}: Add one mana of the chosen color$/.test(l)) { out.mana.push({ chosen: true }); return; }
    if (/^~ enters(?: the battlefield)? tapped unless you have two or more opponents$/i.test(l)) { out.entersTapped = true; return; }
    if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless you control an? (Plains|Island|Swamp|Mountain|Forest)(?: or an? (Plains|Island|Swamp|Mountain|Forest))?$/i))) { out.tappedUnless = { types: [m[1], m[2]].filter(Boolean) }; return; }
    if ((m = l.match(/^~ enters(?: the battlefield)? with (a|one|two|three|four|five|six|\d+|X) \+1\/\+1 counters? on it$/i))) { out.entersCounters = num(m[1]); return; }
    if ((m = l.match(/^~ enters(?: the battlefield)? with (an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+) ([a-z]+) counters? on it$/i)) && namedCounter(m[2])) { (out.entersNamed ||= []).push({ kind: namedCounter(m[2]), n: num(m[1]) }); return; }
    // Aure ed Equipaggiamenti
    // Aure (303.4a): il bersaglio dell'Aura è definito dall'abilità "Enchant ..."
    if ((m = l.match(/^Enchant (.+)$/i)) && /\bAura\b/.test(front)) {
      const w = m[1];
      const TY = '(?:creature|land|artifact|enchantment|planeswalker|battle|permanent|nonland permanent)';
      const safe = new RegExp(`^(?:(?:tapped|untapped|legendary|basic|white|blue|black|red|green) |(?:white|blue|black|red|green) or (?:white|blue|black|red|green) )?${TY}(?:(?:, | or |, or )${TY})*(?: you control| you don't control| an opponent controls| without flying| with flying)?$`, 'i');
      if (safe.test(w)) { out.aura = parseTarget(`target ${w}`); return; }
      // sottotipi: "Enchant Forest", "Enchant Equipment", "Enchant Wall or Vehicle"
      const sub = w.match(/^([A-Z][a-z]+)(?: or ([A-Z][a-z]+))?$/);
      if (sub) { out.aura = { label: `target ${w}`, subtypes: [sub[1], sub[2]].filter(Boolean) }; return; }
      // "Enchant player", "Enchant creature card in a graveyard"...: l'Aura resta sul campo e si attacca a mano
      out.auraManual = true; out.manual.push(line); return;
    }
    if ((m = l.match(/^Equip (\{[^—]+\})$/))) { out.abilities.push({ cost: { mana: m[1], tap: false }, effects: [{ op: 'attach', target: parseTarget('target creature you control') }], sorcery: true, equip: true, text: line }); return; }
    // statiche
    const st = parseStatic(l);
    if (st) { if (st.kind === 'selfKw') { out.keywords.add(st.kw); if (st.kw2) out.keywords.add(st.kw2); } else out.statics.push(st); return; }
    // inneschi
    for (const [re, mk] of TRIGGERS) {
      const tm = line.match(re);
      if (!tm) continue;
      const base = mk(tm, line);
      if (!base) break;
      let effText = tm[tm.length - 1];
      // "When this Equipment enters, attach it to target creature you control": "it" è l'Equipaggiamento stesso
      if (base.ev === 'etb' && /\bEquipment\b/.test(front)) effText = effText.replace(/^(you may )?attach it to /i, '$1attach ~ to ');
      // "When ~ becomes the target of a spell or ability, sacrifice it": "it" è ~ (ruling di Phantasmal Bear)
      if (base.ev === 'becomesTarget') effText = effText.replace(/^sacrifice it\.?$/i, 'sacrifice ~');
      // "When ~ enters, it connives" (Raffine's Informant, Revel Ruiner): nell'innesco di ~ stessa "it" è ~
      if (/^When(?:ever)? ~ (?:enters|attacks|blocks|dies|deals combat damage to a player|becomes tapped)\b[^,]*, it connives\.?$/i.test(line) && !/ or another /i.test(line)) effText = effText.replace(/^it connives/i, '~ connives');
      // 701.37c: la X dell'innesco è quella della mostruosità; il motore non la porta nell'innesco, quindi resta un passo guidato
      if (base.ev === 'monstrous' && /\bX\b/.test(effText)) { out.triggers.push({ ...base, effects: [{ op: 'manualStep', text: effText }], text: line }); out.guided.push(line); return; }
      const oncePerTurn = /\.? ?This ability triggers only once each turn\.?$/i.test(effText);
      effText = effText.replace(/\.? ?This ability triggers only once each turn\.?$/i, '');
      if (oncePerTurn) base.oncePerTurn = true;
      const full = parseSentences(effText);
      let effects = full || parsePartial(effText);
      // "When ~ dies / is put into a graveyard, return ~ (it) to its owner's hand": la carta è già nel cimitero e torna da lì
      const selfGy = base.ev === 'dies' || base.ev === 'toGy' || (base.ev === 'attachedDies' && /\bAura\b/.test(front));
      if (selfGy && effects) effects = effects.map((e) => (e.op === 'bounce' && (e.self || (e.ref === 'event' && base.ev !== 'attachedDies')) ? { op: 'returnSelf', to: 'hand', ...(e.optional ? { optional: true } : {}) } : e));
      out.triggers.push({ ...base, effects, text: line });
      if (base.alsoDies) out.triggers.push({ ...base, ev: 'dies', effects, text: line }); // "enters or dies": due inneschi
      if (base.ev === 'etb' && effects) out.etb = effects;
      if (!full) out.guided.push(line);
      return;
    }
    // abilità di fedeltà dei planeswalker
    if (isPw && (m = line.match(/^([+-]?\d+|[+-]X|0): (.+)$/))) {
      const effects = parseSentences(m[2]);
      out.abilities.push({ cost: { loyalty: m[1] === '0' ? 0 : m[1].includes('X') ? (m[1].startsWith('-') ? '-X' : '+X') : Number(m[1]), mana: '', tap: false }, effects, sorcery: true, loyalty: true, text: line });
      if (!effects) out.guided.push(line);
      return;
    }
    // abilità attivate "COSTO: EFFETTO"
    if ((m = line.match(/^([^:"“]+?): (.+)$/))) {
      const cost = parseCost(m[1]);
      if (cost) {
        let eff = m[2].replace(/\.$/, '');
        const upkeepOnly = /Activate only during your upkeep\.?/i.test(eff);
        const beforeAttackers = /Activate only during your turn, before attackers are declared\.?/i.test(eff);
        eff = eff.replace(/\.? ?Activate only during your upkeep\.?/i, '').replace(/\.? ?Activate only during your turn, before attackers are declared\.?/i, '').trim();
        const sorcery = /Activate only as a sorcery\.?/i.test(eff);
        const once = /Activate only once each turn\.?/i.test(eff);
        const yourTurn = /Activate only during your turn\.?/i.test(eff);
        const ifBlessing = /Activate only if you have the city's blessing\.?/i.test(eff);
        eff = eff.replace(/\.? ?Activate only if you have the city's blessing\.?/i, '').trim();
        let mm0;
        const ifControl = (mm0 = eff.match(/Activate only if you control an? (Plains|Island|Swamp|Mountain|Forest|artifact|creature|enchantment|legendary creature)\.?/i)) ? mm0[1] : null;
        const ifGy = (mm0 = eff.match(/Activate only if (?:there are (\w+) or more cards in your graveyard|(\w+) or more cards are in your graveyard)\.?/i)) ? nw(mm0[1] || mm0[2]) : null;
        if (ifGy) eff = eff.replace(/\.? ?Activate only if (?:there are \w+ or more cards in your graveyard|\w+ or more cards are in your graveyard)\.?/i, '').trim();
        const ifCount = (mm0 = eff.match(/Activate only if you control (three|four|five|two) or more (artifacts|creatures|lands|enchantments)\.?/i)) ? { type: mm0[2].replace(/s$/, ''), min: num(mm0[1]) } : null;
        const spend = eff.match(/\s*Spend this mana only [^.]+\.?/i)?.[0].trim() || null;
        eff = eff.replace(/\.? ?Activate only if you control (?:three|four|five|two) or more [a-z]+\.?/i, '').replace(/\.? ?Activate only (as a sorcery|once each turn|during your turn|if you control an? [a-z ]+?)\.?(?=\s|$)/gi, '').replace(/\s*Spend this mana only [^.]+\.?/i, '').trim().replace(/\.$/, '');
        if (spend) out.guided.push(spend); // la restrizione sull'uso del mana resta un promemoria
        // costo ridotto o aumentato dal testo ("This ability costs {1} less to activate..."), o abilità di mana da mano/cimitero: non si automatizza
        if (/This ability costs /i.test(eff) || ((cost.discardSelf || cost.exileSelfGy) && /^Add /i.test(eff))) { out.manual.push(line); return; }
        let mm;
        const tapOnly = cost.tapOther && cost.tapOther.n === 1 && !cost.tap && !cost.mana && !cost.life && !cost.sacrifice && !cost.sacSelf && !cost.discard && !cost.removeCounters && !cost.removeNamed;
        if (tapOnly && (mm = eff.match(/^Add ((?:\{[WUBRGC]\})+)$/))) out.manaTapOther.push({ ...cost.tapOther, produce: [...mm[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]) });
        if (tapOnly && /^Add one mana of any color$/.test(eff)) out.manaTapOther.push({ ...cost.tapOther, choice: ['W', 'U', 'B', 'R', 'G'] });
        const cond = { ...(upkeepOnly ? { upkeepOnly: true } : {}), ...(beforeAttackers ? { beforeAttackers: true } : {}), ...(yourTurn ? { yourTurn: true } : {}), ...(ifControl ? { ifControl } : {}), ...(ifCount ? { ifCount } : {}), ...(ifBlessing ? { ifBlessing: true } : {}), ...(ifGy ? { ifGy } : {}) };
        // {T}: Add ... senza altri costi né condizioni → fonte di mana normale (anche col promemoria sul mana)
        const plainTap = cost.tap && !cost.mana && !cost.life && !cost.sacrifice && !cost.sacSelf && !cost.discard && !cost.removeCounters && !cost.removeNamed && !cost.tapOther && !cost.tapCreature && !cost.energy && !yourTurn && !ifBlessing && !ifGy && !ifControl && !ifCount && !upkeepOnly && !beforeAttackers;
        if (plainTap && (mm = eff.match(/^Add ((?:\{[WUBRGC]\})+)$/))) { out.mana.push({ produce: [...mm[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]) }); return; }
        if (plainTap && /^Add one mana of any color$/.test(eff)) { out.mana.push({ choice: ['W', 'U', 'B', 'R', 'G'] }); return; }
        if (plainTap && (mm = eff.match(/^Add \{([WUBRGC])\} or \{([WUBRGC])\}$/))) { out.mana.push({ choice: [mm[1], mm[2]] }); return; }
        if (plainTap && (mm = eff.match(/^Add (two|three|four|five) mana (?:of any one color|in any combination of colors)$/))) { out.mana.push({ choice: ['W', 'U', 'B', 'R', 'G'], n: num(mm[1]) }); return; }
        if ((mm = eff.match(/^Add ((?:\{[WUBRGC]\})+)$/))) { out.abilities.push({ cost, mana: { produce: [...mm[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]) }, text: line, ...cond }); return; }
        if ((mm = eff.match(/^Add one mana of any color$/))) { out.abilities.push({ cost, mana: { choice: ['W', 'U', 'B', 'R', 'G'] }, text: line, ...cond }); return; }
        if ((mm = eff.match(/^Add \{([WUBRGC])\} or \{([WUBRGC])\}$/))) { out.abilities.push({ cost, mana: { choice: [mm[1], mm[2]] }, text: line, ...cond }); return; }
        if ((mm = eff.match(/^Add (two|three|four|five|X) mana of any one color$/))) { out.abilities.push({ cost, mana: { choice: ['W', 'U', 'B', 'R', 'G'], n: num(mm[1]) }, text: line, ...cond }); return; }
        if ((mm = eff.match(/^Add (two|three) mana in any combination of colors$/))) { out.abilities.push({ cost, mana: { combo: num(mm[1]) }, text: line, ...cond }); return; }
        if ((mm = eff.match(/^Add \{([WUBRG])\}\{([WUBRG])\}, \{([WUBRG])\}\{([WUBRG])\}, or \{([WUBRG])\}\{([WUBRG])\}$/))) { out.abilities.push({ cost, mana: { pairs: [[mm[1], mm[2]], [mm[3], mm[4]], [mm[5], mm[6]]] }, text: line }); return; }
        let full = parseSentences(eff);
        let effects = full || parsePartial(eff);
        // 605.1a: senza bersagli un'abilità attivata che aggiunge mana può essere un'abilità di mana (non usa la pila, 605.3b):
        // il mana a scelta resta un passo manuale; con un bersaglio non è un'abilità di mana e si risolve normalmente
        if (effects?.some((e) => e.op === 'addManaChoice') && !effects.some((e) => e.target)) {
          full = null;
          effects = effects.map((e) => (e.op === 'addManaChoice' ? { op: 'manualStep', text: e.options.length === 5 ? 'Add one mana of any color.' : `Add {${e.options[0]}} or {${e.options[1]}}.` } : e));
          if (effects.every((e) => e.op === 'manualStep')) effects = null; // come parsePartial senza parti note
        }
        const zone = cost.discardSelf ? { fromHand: true } : cost.exileSelfGy || effects?.[0]?.op === 'returnSelf' ? { fromGy: true } : {};
        out.abilities.push({ cost, effects, sorcery, once, text: line, ...cond, ...zone });
        if (!full) out.guided.push(line);
        return;
      }
    }
    out.manual.push(line);
  };

  if (isSpell) {
    const rest = [];
    for (const line of lines) {
      const l = line.replace(/\.$/, '');
      if (/^~ can't be countered$/i.test(l)) out.uncounterable = true;
      else if (/^(This spell|~) can't be countered\.?$/i.test(line)) out.uncounterable = true;
      else if (/^Flash$/i.test(l)) out.keywords.add('flash');
      else if (/^(Convoke|Improvise|Affinity for artifacts|Devoid|Changeling|Storm|Split second)$/i.test(l)) out.keywords.add(l.toLowerCase());
      else if (cyclingLine(l) || addCostLine(l)) { /* ciclo, costo aggiuntivo */ }
      else if (/^When you cycle ~, /i.test(l)) handleLine(line); // innesco dal cimitero, non parte della magia
      else if (/^If you control a commander, you may cast ~ without paying its mana cost\.?$/i.test(l)) out.freeIfCommander = true;
      else if (/^Kicker ((?:\{[^}]+\})+)$/i.test(l)) out.kicker = l.match(/^Kicker ((?:\{[^}]+\})+)$/i)[1];
      else if (/^Delve$/i.test(l)) out.keywords.add('delve');
      // Ripagare (702.27a): costo aggiuntivo facoltativo; se pagato, la magia torna in mano mentre si risolve (riusa la scelta del Kicker)
      else if (/^Buyback ((?:\{[^}]+\})+)$/i.test(l) && !out.kicker && !lines.some((z) => /^Kicker /i.test(z))) { out.kicker = l.match(/^Buyback ((?:\{[^}]+\})+)$/i)[1]; out.buyback = true; }
      else if (/^(Spectacle|Surge|Prowl|Overload|Buyback|Entwine|Replicate|Splice onto Arcane) /i.test(l)) out.guided.push(l); // costo alternativo/aggiuntivo da gestire a mano
      else if (parseCostLine(l)?.kind === 'selfCost') out.statics.push(parseCostLine(l));
      else rest.push(line);
    }
    if (rest.length) {
      const fx = parseSentences(rest.join(' '));
      const px = !fx && parsePartial(rest.join(' '));
      if (fx) out.spell = fx;
      else if (px) { out.spell = px; out.guided.push(...px.filter((e) => e.op === 'manualStep').map((e) => e.text)); }
      else out.manual.push(...rest);
    }
  } else {
    // Classi (717.2): "[Costo]: Level N" = il livello diventa N, solo se è N-1 e solo come stregoneria;
    // le abilità sotto la barra valgono solo "as long as this Class is level N or greater" (717.2a)
    const BAR = /^((?:\{[^}]+\})+): Level (\d+)$/;
    const isClass = /\bClass\b/.test(front) && lines.some((l) => BAR.test(l));
    let curLevel = 1;
    // Carte livellatrici (711): "LEVEL N1-N2" / "LEVEL N3+" seguiti dal riquadro forza/costituzione e dalle abilità della fascia (711.2a/b);
    // con meno segnalini livello di N1 valgono il riquadro in alto e le sole abilità fuori dalle fasce (711.4, 711.5)
    const LVL = /^LEVEL (\d+)(?:[-–](\d+)|(\+))$/;
    const isLeveler = !isClass && lines.some((l) => LVL.test(l)) && lines.some((l) => /^Level up /i.test(l));
    let band = null;
    // Carte stazione (722): la riga "Station" e i simboli "N+ | ..."
    const isStation = !isClass && !isLeveler && lines.some((l) => /^Station$/i.test(l));
    if (isStation) {
      out.isStation = true;
      // 722.2b: con il riquadro forza/costituzione è una creatura (oltre ai suoi tipi) da N segnalini; la soglia si legge dal promemoria
      // "It's an artifact creature at N+." (su un'Astronave il riquadro è nella fascia di quel simbolo); senza promemoria resta a mano
      const raw = face.ot ?? card.ot ?? '';
      const cm = raw.match(/It's an artifact creature at (\d+)\+/);
      if (cm) out.stationPT = Number(cm[1]);
      else if ((face.p ?? card.p) != null) out.manual.push('Station — power/toughness box');
    }
    const GATED = ['triggers', 'abilities', 'statics', 'mana'];
    const snapshot = () => {
      const keep = {};
      for (const [k, v] of Object.entries(out)) if (!GATED.includes(k) && k !== 'guided' && k !== 'manual') keep[k] = v instanceof Set ? new Set(v) : Array.isArray(v) ? [...v] : v;
      return { keep, len: Object.fromEntries(GATED.map((k) => [k, out[k].length])), sig: sigOf() };
    };
    const sigOf = () => JSON.stringify(Object.entries(out).filter(([k]) => !GATED.includes(k) && k !== 'guided' && k !== 'manual').map(([k, v]) => [k, v instanceof Set ? [...v] : v]));
    for (let i = 0; i < lines.length; i++) {
      const bar = isClass && lines[i].match(BAR);
      if (bar) {
        const n = Number(bar[2]);
        const cost = parseCost(bar[1]);
        if (cost) out.abilities.push({ cost, effects: [{ op: 'classLevel', n }], sorcery: true, classLevel: n, ...(n > 2 ? { minLevel: n - 1 } : {}), text: lines[i] });
        else out.manual.push(lines[i]);
        curLevel = n;
        continue;
      }
      const lv = isLeveler && lines[i].match(LVL);
      if (lv) {
        band = { min: Number(lv[1]), max: lv[3] ? null : Number(lv[2]) };
        const pt = lines[i + 1]?.match(/^(\d+)\/(\d+)$/);
        if (pt) { (out.levelPT ||= []).push({ ...band, p: Number(pt[1]), t: Number(pt[2]) }); i++; } else out.manual.push(lines[i]);
        continue;
      }
      // parole chiave in una fascia: valgono solo con quel numero di segnalini livello
      if (band) {
        const kws = lines[i].replace(/\.$/, '').split(/,\s*/).map((x) => x.toLowerCase());
        if (kws.every((k) => KEYWORDS.includes(k))) { out.statics.push({ kind: 'kwStatic', kws, lvMin: band.min, lvMax: band.max }); continue; }
      }
      // Simboli di stazione (722.2): "N+ | [abilità]" = finché ha N o più segnalini carica ha quelle abilità (722.2a)
      const sl = isStation && lines[i].match(/^(\d+)\+ \| (.+)$/);
      if (sl) {
        const n = Number(sl[1]);
        const kws = sl[2].replace(/\.$/, '').split(/,\s*/).map((x) => x.toLowerCase());
        if (kws.every((k) => KEYWORDS.includes(k))) { out.statics.push({ kind: 'kwStatic', kws, stMin: n }); continue; }
        const sn = snapshot();
        const orig = lines[i], i0 = i;
        lines[i] = sl[2];
        const gl = out.guided.length, ml = out.manual.length;
        i = compileLine(i);
        lines[i0] = orig;
        if (sigOf() !== sn.sig || curLevel > 1 || band) {
          for (const k of Object.keys(out)) if (!GATED.includes(k) && k !== 'guided' && k !== 'manual' && !(k in sn.keep)) delete out[k];
          Object.assign(out, sn.keep);
          for (const k of GATED) out[k].length = sn.len[k];
          out.guided.length = gl; out.manual.length = ml;
          out.manual.push(orig);
          continue;
        }
        for (const k of GATED) for (const x of out[k].slice(sn.len[k])) x.stMin = n;
        for (let k = gl; k < out.guided.length; k++) if (out.guided[k] === sl[2]) out.guided[k] = orig;
        for (let k = ml; k < out.manual.length; k++) if (out.manual[k] === sl[2]) out.manual[k] = orig;
        continue;
      }
      // Velocità massima (702.178a): "Max speed — [abilità]" = ha quell'abilità finché la velocità di chi lo controlla è 4
      const ms = lines[i].match(/^Max speed — (.+)$/);
      if (ms) {
        const sn = snapshot();
        const orig = lines[i], i0 = i;
        lines[i] = ms[1];
        const gl = out.guided.length, ml = out.manual.length;
        i = compileLine(i);
        lines[i0] = orig;
        const added = GATED.flatMap((k) => out[k].slice(sn.len[k]));
        // ciò che la riga cambia fuori dalle abilità (parole chiave, entrata...) o un'abilità di una fascia/livello non si può limitare: resta manuale
        if (sigOf() !== sn.sig || curLevel > 1 || band) {
          for (const k of Object.keys(out)) if (!GATED.includes(k) && k !== 'guided' && k !== 'manual' && !(k in sn.keep)) delete out[k];
          Object.assign(out, sn.keep);
          for (const k of GATED) out[k].length = sn.len[k];
          out.guided.length = gl; out.manual.length = ml;
          out.manual.push(orig);
          continue;
        }
        for (const x of added) x.maxSpeed = true;
        if (added.length) out.hasMaxSpeed = true;
        // i promemoria (guidate/manuali) mostrano la riga intera
        for (let k = gl; k < out.guided.length; k++) if (out.guided[k] === ms[1]) out.guided[k] = orig;
        for (let k = ml; k < out.manual.length; k++) if (out.manual[k] === ms[1]) out.manual[k] = orig;
        continue;
      }
      const snap = curLevel > 1 || band ? snapshot() : null;
      const i0 = i;
      i = compileLine(i);
      if (!snap) continue;
      // ciò che la riga ha aggiunto vale solo dal livello curLevel; se ha cambiato altro (parole chiave, entrata...) non si può limitare: resta manuale
      if (sigOf() !== snap.sig) {
        for (const k of Object.keys(out)) if (!GATED.includes(k) && k !== 'guided' && k !== 'manual' && !(k in snap.keep)) delete out[k];
        Object.assign(out, snap.keep);
        for (const k of GATED) out[k].length = snap.len[k];
        out.manual.push(...lines.slice(i0, i + 1));
        continue;
      }
      for (const k of GATED) for (const x of out[k].slice(snap.len[k])) { if (band) { x.lvMin = band.min; x.lvMax = band.max; } else x.minLevel = curLevel; }
    }
    // soglie dei simboli di stazione (per sapere quando smettere di caricare)
    if (isStation) out.stThresholds = [...new Set([...out.triggers, ...out.abilities, ...out.statics, ...out.mana].map((x) => x.stMin).filter((x) => x != null))];
    if (isClass) out.isClass = true;
    if (isLeveler) out.isLeveler = true;
  }
  function compileLine(i) {
    {
      const line = lines[i];
      // abilità attivata modale: "{1}, Sacrifice ~: Choose one —" + punti
      const am = line.match(/^([^:"“]+?): Choose one —$/);
      if (am && parseCost(am[1])) {
        const bullets = [];
        while (lines[i + 1]?.startsWith('•')) bullets.push(lines[++i].replace(/^•\s*/, ''));
        const modes = bullets.map((b) => parseSentences(b));
        if (bullets.length && modes.every(Boolean)) out.abilities.push({ cost: parseCost(am[1]), effects: modes[0], modes, modeTexts: bullets, text: [line, ...bullets.map((b) => `• ${b}`)].join('\n') });
        else out.guided.push([line, ...bullets].join(' '));
        return i;
      }
      // innesco modale: "When ~ enters, choose one —" seguito dai punti "• ..."
      if (/, choose one —$/i.test(line)) {
        const bullets = [];
        while (lines[i + 1]?.startsWith('•')) bullets.push(lines[++i].replace(/^•\s*/, ''));
        const hdr = line.replace(/choose one —$/i, 'MODES');
        let done = false;
        for (const [re, mk] of TRIGGERS) {
          const tm = hdr.match(re);
          if (!tm || tm[tm.length - 1] !== 'MODES') continue;
          const base = mk(tm, line);
          const modes = bullets.map((b) => parseSentences(b));
          if (base && bullets.length && modes.every(Boolean)) { out.triggers.push({ ...base, effects: null, modes, modeTexts: bullets, text: [line, ...bullets.map((b) => `• ${b}`)].join('\n') }); done = true; }
          break;
        }
        if (!done) out.guided.push([line, ...bullets.map((b) => `• ${b}`)].join(' '));
        return i;
      }
      handleLine(line);
      return i;
    }
  }

  // 305.6: i tipi di terra base danno l'abilità di mana intrinseca (anche se il testo è solo promemoria)
  const basics = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
  const sub = front.split('—')[1] || '';
  const intrinsic = Object.entries(basics).filter(([t]) => new RegExp(`\\b${t}\\b`).test(sub)).sort(([x], [y]) => sub.indexOf(x) - sub.indexOf(y)).map(([, c]) => c);
  if (/\bLand\b/.test(front) && intrinsic.length) {
    out.mana = out.mana.filter((m) => !(m.choice && m.choice.every((c) => intrinsic.includes(c))) && !(m.produce && m.produce.length === 1 && intrinsic.includes(m.produce[0])));
    out.mana.unshift(intrinsic.length === 1 ? { produce: intrinsic } : { choice: intrinsic });
  }
  const layout = card.lay || card.layout;
  const landBack = layout === 'modal_dfc' && /\bLand\b/.test(card.faces?.[1]?.tl || '');
  if (layout && !['normal', 'leveler', 'saga', 'class', 'case', 'mutate', 'prototype', 'meld', 'token', 'reversible_card'].includes(layout) && card.faces && !landBack) {
    // il fronte funziona; l'altra faccia (trasformazione, avventura, retro modale) resta da gestire a mano
    if (['split', 'flip', 'aftermath'].includes(layout)) out.manual.push('(altra faccia)'); else out.guided.push('(altra faccia)');
  }
  out.landBack = landBack;
  const anyAuto = out.spell || out.modes || out.keywords.size || out.mana.length || out.abilities.length || out.triggers.length || out.statics.length || out.aura || out.retrace || out.jumpStart || out.escape || out.ascend || out.startEngines || out.entersTapped || out.tappedUnless || out.shock || out.attackUnless || out.bloodthirst || out.stateSac || out.entersNamed || out.umbra || out.plot || out.foretell || out.mayStayTapped || out.unleash || out.devour;
  out.level = !out.manual.length && !out.guided.length ? 'full' : anyAuto ? 'partial' : 'manual';
  cache.set(card.id, out);
  return out;
}

/**
 * Le abilità di una Classe al suo livello attuale (717.2a: quelle sotto la barra del livello N valgono da N in su; 717.2d: senza livello vale 1).
 * L'ordine resta quello della carta e i livelli si aggiungono in coda, quindi gli indici delle abilità già attive non cambiano.
 */
export function levelView(info, level) {
  if (!info?.isClass) return info;
  const lv = Math.max(1, level || 1);
  info._lv ||= new Map();
  if (!info._lv.has(lv)) {
    const ok = (x) => (x.minLevel || 1) <= lv;
    info._lv.set(lv, { ...info, triggers: info.triggers.filter(ok), abilities: info.abilities.filter(ok), statics: info.statics.filter(ok), mana: info.mana.filter(ok) });
  }
  return info._lv.get(lv);
}

/** Le abilità di una carta livellatrice con n segnalini livello (711.2a/b): solo quelle della fascia raggiunta, più quelle fuori dalle fasce. */
export function levelerView(info, n) {
  if (!info?.isLeveler) return info;
  const k = Math.max(0, n || 0);
  info._lvl ||= new Map();
  if (!info._lvl.has(k)) {
    const ok = (x) => x.lvMin == null || (k >= x.lvMin && (x.lvMax == null || k <= x.lvMax));
    info._lvl.set(k, { ...info, triggers: info.triggers.filter(ok), abilities: info.abilities.filter(ok), statics: info.statics.filter(ok), mana: info.mana.filter(ok) });
  }
  return info._lvl.get(k);
}
/** Vista delle abilità secondo lo stato del permanente (livello della Classe o segnalini livello). */
/** Le abilità di una carta stazione con n segnalini carica (722.2a): quelle dei simboli N+ raggiunti, più quelle senza simbolo (722.4). */
export function stationView(info, n) {
  const k = Math.max(0, n || 0);
  info._st ||= new Map();
  if (!info._st.has(k)) {
    const ok = (x) => x.stMin == null || k >= x.stMin;
    info._st.set(k, { ...info, triggers: info.triggers.filter(ok), abilities: info.abilities.map((x) => (ok(x) ? x : { ...x, inactive: true })), statics: info.statics.filter(ok), mana: info.mana.filter(ok) });
  }
  return info._st.get(k);
}
export function viewOf(info, o) {
  if (info?.isStation) return stationView(info, o?.zone === 'battlefield' ? o.named?.charge : 0);
  if (info?.isClass) return levelView(info, o?.classLevel);
  if (info?.isLeveler) return levelerView(info, o?.zone === 'battlefield' ? o.levelCtr : 0);
  return info;
}

/** Carta virtuale di una pedina (per compilarne le abilità come una carta qualsiasi). */
export function tokenCard(kind) { const t = TOKENS[kind]; return t ? { id: `token:${kind}`, ...t, mc: '', c: [] } : null; }
