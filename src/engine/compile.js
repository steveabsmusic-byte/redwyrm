// Traduce il testo Oracle di una carta in abilità che il motore sa eseguire.
// Principio: mai indovinare. Una frase riconosciuta diventa automatica; una frase non riconosciuta
// resta "manuale" (il giocatore applica l'effetto con i comandi rapidi, e lo vedono tutti nel registro).

export const KEYWORDS = ['flying', 'reach', 'vigilance', 'haste', 'defender', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'trample', 'menace', 'indestructible', 'flash', 'hexproof'];
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (s) => (s == null ? null : /^\d+$/.test(s) ? Number(s) : s.toLowerCase() === 'x' ? 'X' : NUM[s.toLowerCase()] ?? null);
const COLOR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' };

const TARGETS = {
  'any target': { any: true },
  'target creature': { creature: true },
  'target player': { player: true },
  'target opponent': { player: true, opponent: true },
  'target creature or planeswalker': { creature: true, planeswalker: true },
  'target creature or player': { creature: true, player: true },
  'target planeswalker': { planeswalker: true },
  'target artifact': { types: ['Artifact'] },
  'target enchantment': { types: ['Enchantment'] },
  'target artifact or enchantment': { types: ['Artifact', 'Enchantment'] },
  'target nonland permanent': { permanent: true, nonland: true },
  'target permanent': { permanent: true },
  'target land': { types: ['Land'] },
  'target creature you control': { creature: true, you: true },
  'target creature an opponent controls': { creature: true, theirs: true },
  'target creature you don\'t control': { creature: true, theirs: true },
  'target attacking creature': { creature: true, attacking: true },
  'target attacking or blocking creature': { creature: true, combat: true },
  'target tapped creature': { creature: true, tapped: true },
  'target spell': { spell: true },
  'target creature spell': { spell: true, spellTypes: ['Creature'] },
  'target noncreature spell': { spell: true, nonCreatureSpell: true },
};
const targetRe = Object.keys(TARGETS).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/** Un effetto in forma di dato: { op, ...parametri, target? } */
export function parseEffect(sentence) {
  let s = sentence.trim().replace(/\.$/, '').replace(/\s+/g, ' ');
  let m;
  const T = (k) => ({ ...TARGETS[k.toLowerCase()], label: k });

  if ((m = s.match(new RegExp(`^~ deals (\\d+|X) damage to (${targetRe})$`, 'i')))) return [{ op: 'damage', n: num(m[1]), target: T(m[2]) }];
  if ((m = s.match(/^~ deals (\d+|X) damage to each (creature|opponent|player|creature and each player)$/i))) return [{ op: 'damageEach', n: num(m[1]), who: m[2].toLowerCase() }];
  if ((m = s.match(/^~ deals (\d+|X) damage to each creature without flying$/i))) return [{ op: 'damageEach', n: num(m[1]), who: 'creature', noFlying: true }];
  if ((m = s.match(new RegExp(`^(destroy|exile) (${targetRe})$`, 'i')))) return [{ op: m[1].toLowerCase(), target: T(m[2]) }];
  if ((m = s.match(/^destroy all (creatures|artifacts|enchantments|nonland permanents)$/i))) return [{ op: 'destroyAll', what: m[1].toLowerCase() }];
  if ((m = s.match(new RegExp(`^return (${targetRe}) to its owner's hand$`, 'i')))) return [{ op: 'bounce', target: T(m[1]) }];
  if ((m = s.match(/^(?:you )?draw (a|one|two|three|four|five|\d+|X) cards?$/i))) return [{ op: 'draw', n: num(m[1]) }];
  if ((m = s.match(/^target player draws (a|one|two|three|\d+) cards?$/i))) return [{ op: 'draw', n: num(m[1]), target: T('target player') }];
  if ((m = s.match(/^you gain (\d+|X) life$/i))) return [{ op: 'gain', n: num(m[1]) }];
  if ((m = s.match(/^(?:each opponent|target opponent|target player) loses (\d+|X) life$/i))) return [{ op: 'loseLife', n: num(m[1]), target: /each/i.test(s) ? null : T(/opponent/i.test(s) ? 'target opponent' : 'target player'), each: /each/i.test(s) }];
  if ((m = s.match(/^you lose (\d+) life$/i))) return [{ op: 'loseLifeSelf', n: num(m[1]) }];
  if ((m = s.match(new RegExp(`^(${targetRe}) gets ([+-]\\d+|[+-]X)\\/([+-]\\d+|[+-]X) until end of turn$`, 'i')))) return [{ op: 'pump', p: m[2], t: m[3], target: T(m[1]) }];
  if ((m = s.match(/^creatures you control get ([+-]\d+)\/([+-]\d+) until end of turn$/i))) return [{ op: 'pumpAll', p: m[1], t: m[2] }];
  if ((m = s.match(new RegExp(`^(${targetRe}) gains (${KEYWORDS.join('|')}) until end of turn$`, 'i')))) return [{ op: 'grant', kw: m[2].toLowerCase(), target: T(m[1]) }];
  if ((m = s.match(new RegExp(`^(${targetRe}) gets ([+-]\\d+)\\/([+-]\\d+) and gains (${KEYWORDS.join('|')}) until end of turn$`, 'i')))) return [{ op: 'pump', p: m[2], t: m[3], kw: m[4].toLowerCase(), target: T(m[1]) }];
  if ((m = s.match(new RegExp(`^counter (${targetRe})$`, 'i')))) return [{ op: 'counter', target: T(m[1]) }];
  if ((m = s.match(new RegExp(`^(tap|untap) (${targetRe})$`, 'i')))) return [{ op: m[1].toLowerCase(), target: T(m[2]) }];
  if ((m = s.match(new RegExp(`^put (a|one|two|three|\\d+) \\+1\\/\\+1 counters? on (${targetRe}|~)$`, 'i')))) return [{ op: 'counters', n: num(m[1]), target: m[2] === '~' ? null : T(m[2]), self: m[2] === '~' }];
  if ((m = s.match(/^create (a|an|one|two|three|four|five|\d+|X) (\d+)\/(\d+) ((?:(?:white|blue|black|red|green|colorless)(?:,? and |, | )?)+) ([A-Z][\w' -]*?) (?:artifact )?creature tokens?(?: with ([a-z ,]+?))?$/i))) {
    const kws = (m[6] || '').split(/,? and |, /).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (kws.some((k) => !KEYWORDS.includes(k))) return null;
    const colors = m[4].trim().split(/,? and |, | /).map((c) => COLOR[c.toLowerCase()]).filter((c) => c && c !== 'C');
    return [{ op: 'token', n: num(m[1]), p: Number(m[2]), t: Number(m[3]), colors, subtypes: m[5].trim(), kws }];
  }
  if ((m = s.match(/^(scry|surveil) (\d+)$/i))) return [{ op: m[1].toLowerCase(), n: num(m[2]) }];
  if ((m = s.match(/^target player mills (\d+|two|three) cards$/i))) return [{ op: 'mill', n: num(m[1]), target: T('target player') }];
  if ((m = s.match(/^each player draws (a|one|two|three|\d+) cards?$/i))) return [{ op: 'drawEach', n: num(m[1]) }];
  return null;
}

/** Più frasi di fila ("~ deals 2 damage to any target. You gain 2 life."): tutte devono essere riconosciute. */
function parseSentences(text) {
  const parts = text.split(/\.\s+(?=[A-Z~])/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const e = parseEffect(p);
    if (!e) return null;
    out.push(...e);
  }
  return out.length ? out : null;
}

function normalize(text, name) {
  let t = (text || '').replace(/\([^)]*\)/g, '').replace(/[ \t]+/g, ' ');
  const names = [name, name.split(',')[0]].filter((n) => n && n.length > 2).sort((a, b) => b.length - a.length);
  for (const n of names) t = t.split(n).join('~');
  t = t.replace(/\bthis (creature|spell|enchantment|artifact|land|permanent)\b/gi, '~');
  return t;
}

const cache = new Map();
/**
 * Compila una carta. Ritorna:
 *  keywords, mana (abilità di mana), spell (effetti di istantaneo/stregoneria), etb (all'entrata),
 *  entersTapped, manual (frasi non automatizzate), level: 'full' | 'partial' | 'manual'
 */
export function compileCard(card) {
  if (cache.has(card.id)) return cache.get(card.id);
  const face = card.faces ? card.faces[0] : card;
  const front = (face.tl || card.tl || '').split(' // ')[0];
  const isSpell = /\b(Instant|Sorcery)\b/.test(front);
  const out = { keywords: new Set(), mana: [], spell: null, etb: null, entersTapped: false, manual: [], level: 'full', uncounterable: false, noMaxHand: false, shock: 0, tappedUnless: null, xSpell: /\{X\}/.test(face.mc || card.mc || '') };
  const text = normalize(face.ot ?? card.ot, face.n || card.n);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  if (isSpell) {
    const fx = parseSentences(lines.join(' '));
    if (fx) out.spell = fx; else out.manual.push(...lines);
  } else {
    for (const line of lines) {
      const l = line.replace(/\.$/, '');
      // riga di sole parole chiave: "Flying, vigilance"
      const parts = l.split(/,\s*/).map((x) => x.toLowerCase());
      if (parts.every((p) => KEYWORDS.includes(p))) { parts.forEach((p) => out.keywords.add(p)); continue; }
      // terre base e abilità di mana
      let m;
      if ((m = l.match(/^\{T\}: Add ((?:\{[WUBRGC]\})+)$/))) { out.mana.push({ produce: [...m[1].matchAll(/\{(\w)\}/g)].map((x) => x[1]) }); continue; }
      if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\} or \{([WUBRGC])\}$/))) { out.mana.push({ choice: [m[1], m[2]] }); continue; }
      if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\}, \{([WUBRGC])\}, or \{([WUBRGC])\}$/))) { out.mana.push({ choice: [m[1], m[2], m[3]] }); continue; }
      if (/^\{T\}: Add one mana of any color$/.test(l)) { out.mana.push({ choice: ['W', 'U', 'B', 'R', 'G'] }); continue; }
      if (/^\{T\}: Add one mana of any color in your commander's color identity$/.test(l)) { out.mana.push({ identity: true }); continue; }
      // terre del dolore: "{T}: Add {W} or {B}. ~ deals 1 damage to you."
      if ((m = l.match(/^\{T\}: Add \{([WUBRGC])\}(?: or \{([WUBRGC])\})?\. ~ deals (\d+) damage to you$/))) { out.mana.push(m[2] ? { choice: [m[1], m[2]], pain: Number(m[3]) } : { produce: [m[1]], pain: Number(m[3]) }); continue; }
      if (/^~ can't be countered$/i.test(l)) { out.uncounterable = true; continue; }
      if (/^You have no maximum hand size$/i.test(l)) { out.noMaxHand = true; continue; }
      // shockland: "As ~ enters, you may pay 2 life. If you don't, it enters tapped."
      if ((m = l.match(/^As ~ enters(?: the battlefield)?, you may pay (\d+) life\. If you don't, it enters(?: the battlefield)? tapped$/i))) { out.shock = Number(m[1]); continue; }
      if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless you control two or (more|fewer) other lands$/i))) { out.tappedUnless = { lands: m[1].toLowerCase() === 'more' ? 'min2' : 'max2' }; continue; }
      if (/^~ enters(?: the battlefield)? tapped unless you control two or more basic lands$/i.test(l)) { out.tappedUnless = { basics: 2 }; continue; }
      if (/^~ enters(?: the battlefield)? tapped unless you have two or more opponents$/i.test(l)) { out.entersTapped = true; continue; } // in una partita a due: sempre tappata
      if ((m = l.match(/^~ enters(?: the battlefield)? tapped unless you control an? (Plains|Island|Swamp|Mountain|Forest)(?: or an? (Plains|Island|Swamp|Mountain|Forest))?$/i))) { out.tappedUnless = { types: [m[1], m[2]].filter(Boolean) }; continue; }
      if (/^~ enters tapped$/i.test(l) || /^~ enters the battlefield tapped$/i.test(l)) { out.entersTapped = true; continue; }
      if ((m = l.match(/^When ~ enters(?: the battlefield)?, (.+)$/i))) {
        const fx = parseSentences(m[1]);
        if (fx) { out.etb = fx; continue; }
      }
      out.manual.push(line);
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
  if (layout && !['normal', 'leveler', 'saga', 'class', 'case', 'mutate', 'prototype', 'meld'].includes(layout) && card.faces) out.manual.push('(altra faccia)');
  out.level = out.manual.length === 0 ? 'full' : (out.spell || out.etb || out.keywords.size || out.mana.length || !lines.length) ? 'partial' : 'manual';
  if (!lines.length) out.level = 'full'; // creature senza testo
  cache.set(card.id, out);
  return out;
}
