// Bot: sceglie un'azione legale per il giocatore pid. Euristiche semplici e leggibili.
/** L'avversario da colpire: quello con meno punti vita (a parità, il primo nell'ordine di turno). */
const focusOpp = (R, s, pid) => R.opps(s, pid).sort((a, b) => s.players[a].life - s.players[b].life)[0];
const HARM = ['destroy', 'exile', 'damage', 'bounce', 'tap', 'stun', 'counter', 'loseLife', 'discard', 'mill', 'sacrifice'];

export function botAction(R, s, pid) {
  const d = s.decision;
  if (s.winner != null) return null;
  if (d) {
    if (d.player !== pid) return null;
    switch (d.kind) {
      case 'mulligan': return mulliganChoice(R, s, pid);
      case 'declareAttackers': { const atk = chooseAttackers(R, s, pid); return { type: 'declareAttackers', attackers: atk.list, targets: atk.targets }; }
      case 'declareBlockers': return { type: 'declareBlockers', blocks: chooseBlocks(R, s, pid) };
      case 'chooseTargets': {
        const fx = targetEffects(d.item.effects);
        // inneschi obbligatori: se non c'è un bersaglio "buono" se ne sceglie comunque uno legale (603.3d)
        return { type: 'chooseTargets', targets: d.specs.map((sp, i) => { const t = pickTarget(R, s, pid, sp, fx[i], d.item.source); return t ?? (sp.optional ? null : R.allTargets(s, sp, pid, d.item.source)[0] ?? null); }) };
      }
      case 'discard': case 'discardEffect': {
        const hand = [...s.players[pid].hand].sort((a, b) => keepScore(R, s, pid, a) - keepScore(R, s, pid, b));
        return { type: d.kind, iids: hand.slice(0, d.n) };
      }
      case 'sacrifice': {
        const opts = R.sacrificeOptions(s, pid, { what: d.what, another: d.another }, d.except).sort((a, b) => (d.dest === 'hand' ? (s.objects[b].tapped ? 1 : 0) - (s.objects[a].tapped ? 1 : 0) : 0) || value(R, s, a) - value(R, s, b));
        return { type: 'sacrifice', iids: opts.slice(0, d.n) };
      }
      case 'manualResolve': return { type: 'done' };
      case 'chooseMode': return { type: 'chooseMode', mode: d.options[0] };
      case 'payOrCounter': return { type: 'payOrCounter', pay: !d.life || s.players[pid].life - d.n >= 8 };
      // Fabbricare: segnalini sulla creatura se resta grande abbastanza, altrimenti i Servi (più corpi)
      case 'fabricate': return { type: 'fabricate', counters: d.n === 1 };
      case 'payOrElse': return { type: 'payOrCounter', pay: d.n <= 2 };
      case 'mayCost': {
        const c = d.cost;
        if (c.life && s.players[pid].life - c.life < 10) return { type: 'mayCost', yes: false };
        if (c.sacrifice) {
          const opts = R.sacrificeOptions(s, pid, c.sacrifice, d.source).sort((x, y) => value(R, s, x) - value(R, s, y));
          return opts.length && value(R, s, opts[0]) <= 2 ? { type: 'mayCost', yes: true, sacrifice: opts[0] } : { type: 'mayCost', yes: false };
        }
        if (c.sacSelf) return { type: 'mayCost', yes: value(R, s, d.source) <= 2 };
        if (c.discard) return { type: 'mayCost', yes: true, discard: s.players[pid].hand.slice().sort((x, y) => value(R, s, x) - value(R, s, y)).slice(0, c.discard) };
        return { type: 'mayCost', yes: true };
      }
      case 'chooseType': return { type: 'chooseType', value: d.options[0] };
      case 'chooseColor': {
        // il colore più presente nei costi delle carte in mano e sul campo
        const count = Object.fromEntries(d.options.map((c) => [c, 0]));
        for (const i of [...s.players[pid].hand, ...s.battlefield.filter((x) => s.objects[x].controller === pid)]) for (const m of (R.card(s, i)?.mc || '').matchAll(/\{([WUBRG])\}/g)) if (count[m[1]] != null) count[m[1]]++;
        return { type: 'chooseColor', color: d.options.sort((a, b) => count[b] - count[a])[0] };
      }
      case 'shock': return { type: 'shock', pay: s.players[pid].life > 10 };
      // Scatenare: il segnalino in più se la vita è al sicuro (senza segnalino la creatura può ancora bloccare)
      // Divorare: solo le creature di poco valore (pedine 1/1 e simili)
      case 'devour': return { type: 'devour', iids: d.options.filter((i) => value(R, s, i) <= 2) };
      case 'unleash': return { type: 'unleash', counter: s.players[pid].life > 10 };
      case 'may': return { type: 'may', yes: true };
      case 'legend': return { type: 'legend', keep: d.options[d.options.length - 1] };
      case 'auraAttach': {
        // Aura utile sulla propria creatura migliore, dannosa su quella avversaria migliore
        const good = auraHelpful(R, s, d.iid);
        const pool = d.options.filter((i) => (s.objects[i].controller === pid) === good);
        const list = (pool.length ? pool : d.options).sort((x, y) => value(R, s, y) - value(R, s, x));
        return { type: 'auraAttach', target: list[0] };
      }
      case 'scry': {
        const lands = s.battlefield.filter((i) => s.objects[i].controller === pid && R.is(s, i, 'Land')).length;
        return { type: 'scry', away: d.iids.filter((i) => (R.is(s, i, 'Land') ? lands >= 6 : (R.card(s, i).mv || 0) > lands + 2)) };
      }
      case 'search': {
        const want = neededColor(R, s, pid);
        const score = (o) => { const c = R.db.byId.get(o.cid); return (c?.ci || []).includes(want) ? 10 + (c?.mv || 0) : (c?.mv || 0); };
        const opts = [...d.options].sort((a, b) => score(b) - score(a));
        return { type: 'search', iids: opts.slice(0, d.n).map((o) => o.iid) };
      }
      default: return null;
    }
  }
  if (s.priority !== pid) return null;
  const legal = R.legal(s, pid);

  // risposta: neutralizza una magia avversaria importante
  if (s.stack.length && s.stack[s.stack.length - 1].controller !== pid) {
    const top = s.stack[s.stack.length - 1];
    const topMv = top.kind === 'spell' ? R.card(s, top.iid).mv || 0 : 0;
    for (const a of legal.filter((x) => x.type === 'cast' && !x.evoke && !x.dash)) {
      const info = R.info(s, a.iid);
      const modes = modeChoices(R, s, pid, a.iid);
      for (const mode of modes) {
        const effects = R.spellEffects(s, a.iid, mode) || [];
        if (!effects.some((e) => e.op === 'counter') || topMv < 3) continue;
        const specs = R.targetSpecs(effects);
        const fx = targetEffects(effects);
        const targets = specs.map((sp, i) => (fx[i]?.op === 'counter' ? { stack: top.sid } : pickTarget(R, s, pid, sp, fx[i], a.iid)));
        if (targets.some((t, i) => t === undefined || !R.validTarget(s, specs[i], t, pid, a.iid))) continue;
        const extra = addCostChoice(R, s, pid, a.iid);
        if (!extra) continue;
        return { type: 'cast', iid: a.iid, targets, mode, ...extra };
      }
    }
    return { type: 'pass' };
  }

  // Ninjutsu: con la pila vuota, scambia l'attaccante non bloccato meno prezioso con un Ninja che vale di più
  if (!s.stack.length && s.active === pid) {
    for (const a of legal.filter((x) => x.type === 'activate')) {
      const ab = R.info(s, a.iid).abilities[a.idx];
      if (!ab.ninjutsu) continue;
      const back = R.unblockedAttackers(s, pid).sort((x, y) => value(R, s, x) - value(R, s, y))[0];
      const c = R.card(s, a.iid);
      if (back != null && (Number.parseInt(c.p, 10) || 0) + (Number.parseInt(c.t, 10) || 0) + (c.mv || 0) > value(R, s, back)) return { type: 'activate', iid: a.iid, idx: a.idx, targets: [], ninjaReturn: back };
    }
  }

  if (R.canSorcery(s, pid)) {
    const land = legal.find((a) => a.type === 'playLand' && !a.face) || legal.find((a) => a.type === 'playLand');
    if (land) return land;
    // magie: prima la rimozione, poi i permanenti più costosi che si possono pagare
    // Scatto: solo se la carta non si può lanciare normalmente (o costa meno con lo Scatto)
    const normal = new Set(legal.filter((a) => a.type === 'cast' && !a.evoke && !a.dash).map((a) => a.iid));
    const casts = legal.filter((a) => a.type === 'cast' && !a.evoke && !(a.dash && normal.has(a.iid))).map((a) => {
      const c = R.card(s, a.iid);
      const fx = R.spellEffects(s, a.iid, 0) || [];
      const removal = fx.some((e) => ['destroy', 'exile', 'damage', 'bounce'].includes(e.op));
      return { a, score: (removal ? 100 : 0) + (c.mv || 0) * 10 + (R.is(s, a.iid, 'Creature') ? 5 : 0) };
    }).sort((x, y) => y.score - x.score);
    for (const { a } of casts) {
      const info = R.info(s, a.iid);
      const modes = modeChoices(R, s, pid, a.iid);
      for (const mode of modes) {
        const effects = R.spellEffects(s, a.iid, mode) || [];
        if (effects.some((e) => e.op === 'counter')) continue; // le contromagie si tengono per le risposte
        const specs = R.targetSpecs(effects);
        const fx = targetEffects(effects);
        const targets = specs.map((sp, i) => pickTarget(R, s, pid, sp, fx[i], a.iid));
        if (targets.some((t, i) => t === undefined || (t === null && !specs[i].optional))) continue;
        if (fx.some((e, i) => HARM.includes(e.op) && targets[i] && mine(s, pid, targets[i]))) continue;
        const extra = addCostChoice(R, s, pid, a.iid);
        if (!extra) continue;
        const kinf = R.info(s, a.iid);
        const kicked = !!kinf.kicker && !kinf.xSpell && !!R.planPayment(s, pid, (a.dash ? kinf.dash : R.manaCostOf(s, pid, a.iid)) + kinf.kicker, 0, R.castCost(s, pid, a.iid), extra.sacrifice || null, a.iid);
        return { type: 'cast', iid: a.iid, targets, x: a.dash ? 0 : maxX(R, s, pid, a.iid, extra.sacrifice), mode, kicked, ...(a.dash ? { dash: true } : {}), ...extra };
      }
    }
    // abilità: fedeltà dei planeswalker, equipaggiamenti e livelli delle Classi
    for (const a of legal.filter((x) => x.type === 'activate')) {
      const ab = R.info(s, a.iid).abilities[a.idx];
      // Stazione: si tappa la creatura più forte che non può attaccare (appena arrivata) o, dopo il combattimento, una qualsiasi
      if (ab.station) {
        const all = R.info(s, a.iid);
        const goal = Math.max(all.stationPT || 0, ...all.stThresholds);
        if (((s.objects[a.iid].named || {}).charge || 0) >= goal) continue;
        const pick = R.creatures(s, pid).filter((i) => i !== a.iid && !s.objects[i].tapped && R.power(s, i) > 0 && (s.objects[i].sick || s.step === 'main2'))
          .sort((x, y) => R.power(s, y) - R.power(s, x))[0];
        if (pick != null) return { type: 'activate', iid: a.iid, idx: a.idx, targets: [], tapCreature: pick };
        continue;
      }
      if (!ab.effects || ab.cost.discard || ab.cost.sacrifice || ab.cost.tapCreature || ab.cost.sacSelf) continue;
      if (ab.loyalty && !(typeof ab.cost.loyalty === 'number' && ab.cost.loyalty >= 0)) continue;
      if (ab.equip && s.objects[a.iid].attachedTo) continue;
      if (!ab.loyalty && !ab.equip && !ab.unearth && !ab.classLevel && !ab.levelUp) continue;
      // livellatrici: si sale solo finché serve a raggiungere l'ultima fascia
      if (ab.levelUp && (s.objects[a.iid].levelCtr || 0) >= Math.max(0, ...(R.info(s, a.iid).levelPT || []).map((b) => b.min))) continue;
      const specs = R.targetSpecs(ab.effects);
      const fx = targetEffects(ab.effects);
      const targets = specs.map((sp, i) => pickTarget(R, s, pid, sp, fx[i], a.iid));
      if (targets.some((t, i) => t === undefined || (t === null && !specs[i].optional))) continue;
      return { type: 'activate', iid: a.iid, idx: a.idx, targets };
    }
  }
  return { type: 'pass' };
}

const mine = (s, pid, t) => (t.player != null ? t.player === pid : t.iid != null ? s.objects[t.iid]?.controller === pid : s.stack.find((x) => x.sid === t.stack)?.controller === pid);
function targetEffects(effects) {
  const out = [];
  for (const e of effects || []) {
    if (e.op === 'fight') { if (e.a.target) out.push({ op: 'pump' }); out.push({ op: 'destroy' }); continue; }
    if (e.target) out.push(e);
  }
  return out;
}
/** Modi da provare: uno alla volta, oppure (Choose two / one or more) i primi modi con bersagli validi. */
function modeChoices(R, s, pid, iid) {
  const info = R.info(s, iid);
  if (!info.modes) return [undefined];
  const { min, max } = R.modeRange(s, pid, iid);
  // prima i modi che il motore esegue da solo, poi quelli con passi guidati
  const manual = (i) => (info.modes[i].some((e) => e.op === 'manualStep') ? 1 : 0);
  const order = info.modes.map((_, i) => i).sort((x, y) => manual(x) - manual(y) || x - y);
  if (min <= 1 && max === 1) return order;
  const ok = order.filter((i) => R.targetSpecs(info.modes[i]).every((sp) => sp.optional || R.allTargets(s, sp, pid, iid).length));
  return ok.length >= Math.max(1, min) ? [ok.slice(0, max)] : [];
}
function maxX(R, s, pid, iid, exclude = null) {
  if (!R.info(s, iid).xSpell) return 0;
  let x = 0;
  const o = s.objects[iid];
  if (o?.zone === 'exile' && o.plotted != null) return 0; // 107.3b
  const mc = R.manaCostOf(s, pid, iid);
  if (!/\{X\}/.test(mc)) return 0;
  while (x < 20 && R.planPayment(s, pid, mc, x + 1, R.castCost(s, pid, iid), exclude, iid)) x++;
  return x;
}
/**
 * Costi aggiuntivi di lancio: scarta / sacrifica le carte che valgono meno. null se non conviene o non si può.
 * Dal cimitero: Rilancio scarta una carta, Ripercorrere una carta terra, Fuga esilia altre carte del cimitero.
 */
function addCostChoice(R, s, pid, iid) {
  const ac = R.info(s, iid).addCost || {};
  const gm = R.gyMode(s, iid);
  const nd = R.discardNeed(s, iid);
  if (!nd && !ac.sacrifice && gm !== 'escape') return {};
  const out = {};
  if (nd) {
    const hand = s.players[pid].hand.filter((i) => i !== iid).sort((a, b) => value(R, s, a) - value(R, s, b));
    if (hand.length < nd) return null;
    if (gm === 'retrace') {
      const land = hand.find((i) => R.is(s, i, 'Land'));
      if (!land) return null;
      out.discard = [land, ...hand.filter((i) => i !== land).slice(0, nd - 1)];
    } else out.discard = hand.slice(0, nd);
  }
  if (gm === 'escape') {
    // esilia le carte che valgono meno, tenendo quelle che si possono a loro volta lanciare dal cimitero
    const gy = s.players[pid].graveyard.filter((i) => i !== iid).sort((a, b) => (R.gyMode(s, a) ? 1 : 0) - (R.gyMode(s, b) ? 1 : 0) || value(R, s, a) - value(R, s, b));
    const n = R.info(s, iid).escape.exile;
    if (gy.length < n) return null;
    out.escapeExile = gy.slice(0, n);
  }
  if (ac.sacrifice) {
    const mc = R.manaCostOf(s, pid, iid);
    const opts = R.sacrificeOptions(s, pid, ac.sacrifice, iid).filter((o) => R.planPayment(s, pid, mc, 0, R.castCost(s, pid, iid), o, iid)).sort((a, b) => value(R, s, a) - value(R, s, b));
    if (!opts.length || value(R, s, opts[0]) > 6) return null;
    out.sacrifice = opts[0];
  }
  return out;
}
function value(R, s, iid) {
  const o = s.objects[iid];
  const c = R.card(s, iid);
  return (R.is(s, iid, 'Creature') ? R.power(s, iid) + R.toughness(s, iid) : 0) + (c?.mv || 0) + (o?.token ? -1 : 0) + (R.is(s, iid, 'Land') ? -2 : 0);
}
function keepScore(R, s, pid, iid) {
  const lands = s.battlefield.filter((i) => s.objects[i].controller === pid && R.is(s, i, 'Land')).length;
  if (R.is(s, iid, 'Land')) return lands < 5 ? 50 : 1;
  return 20 - Math.abs((R.card(s, iid).mv || 0) - lands);
}
function neededColor(R, s, pid) {
  const pips = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const iid of s.players[pid].hand) for (const m of (R.card(s, iid)?.mc || '').matchAll(/\{([WUBRG])\}/g)) pips[m[1]]++;
  return Object.entries(pips).sort((a, b) => b[1] - a[1])[0][0];
}

/** Un'Aura aiuta la creatura che incanta? (statiche negative, "can't attack/block", "doesn't untap" = dannosa) */
function auraHelpful(R, s, iid) {
  const inf = R.info(s, iid);
  const st = inf.statics.filter((k) => k.kind === 'attached');
  if (st.some((k) => k.p < 0 || k.t < 0 || (k.kws || []).some((w) => ['cantAttack', 'cantBlock', 'noUntap'].includes(w)))) return false;
  if (st.length) return true;
  return !/can't attack|can't block|doesn't untap|loses all abilities|gets -\d|enchanted creature's controller (?:loses|sacrifices)|destroy enchanted/i.test(R.card(s, iid)?.ot || '');
}
function pickTarget(R, s, pid, spec, effect, source) {
  const all = R.allTargets(s, spec, pid, source);
  if (!all.length) return spec.optional ? null : undefined;
  const op = effect?.op;
  const helpful = (['pump', 'grant', 'backup', 'counters', 'untap', 'draw', 'attach', 'gain', 'toHand', 'reanimate'].includes(op) && !(op === 'pump' && String(effect.p).startsWith('-')) && !(op === 'counters' && effect.minus))
    && !(op === 'attach' && effect.aura && source != null && !auraHelpful(R, s, source));
  let pool = all.filter((t) => (helpful ? mine(s, pid, t) : !mine(s, pid, t)));
  if (!pool.length) {
    if (spec.optional) return null;
    if (effect?.optional || source == null) pool = all; // "puoi ...": il bersaglio va scelto comunque, si rinuncia alla risoluzione
    else return undefined;
  }
  if (op === 'damage') {
    const n = typeof effect.n === 'number' ? effect.n : 1;
    const lethal = pool.find((t) => t.player != null && t.player !== pid && s.players[t.player].life <= n);
    if (lethal) return lethal;
    const opp = s.players[focusOpp(R, s, pid) ?? pid];
    const killable = pool.filter((t) => t.iid && R.is(s, t.iid, 'Creature') && R.toughness(s, t.iid) - s.objects[t.iid].damage <= n).sort((a, b) => value(R, s, b.iid) - value(R, s, a.iid));
    if (killable.length) return killable[0];
    return pool.find((t) => t.player === opp.pid) || pool[0];
  }
  const objs = pool.filter((t) => t.iid).sort((a, b) => value(R, s, b.iid) - value(R, s, a.iid));
  return objs[0] || pool.find((t) => t.player != null) || pool[0];
}

function mulliganChoice(R, s, pid) {
  const p = s.players[pid];
  const lands = p.hand.filter((i) => R.is(s, i, 'Land')).length;
  if ((lands >= 2 && lands <= 5) || p.mulligans >= 2) {
    const n = R.toBottomCount(s, pid);
    const sorted = [...p.hand].sort((a, b) => {
      const la = R.is(s, a, 'Land'), lb = R.is(s, b, 'Land');
      if (lands > 3 && la !== lb) return la ? -1 : 1;
      if (lands <= 3 && la !== lb) return la ? 1 : -1;
      return (R.card(s, b).mv || 0) - (R.card(s, a).mv || 0);
    });
    return { type: 'keep', bottom: sorted.slice(0, n) };
  }
  return { type: 'mulligan' };
}

function chooseAttackers(R, s, pid) {
  // più avversari: si attacca quello con meno punti vita (802.3: ogni attaccante sceglie chi attaccare)
  const opp = focusOpp(R, s, pid);
  if (opp == null) return { list: [], targets: {} };
  const au = (i) => R.info(s, i).attackUnless;
  const mineC = R.creatures(s, pid).filter((i) => R.canAttack(s, i) && (!au(i) || s.battlefield.some((b) => s.objects[b].controller === opp && R.matchesWord(s, b, au(i)))));
  const blockers = R.creatures(s, opp).filter((i) => !s.objects[i].tapped);
  const pickList = () => (!blockers.length ? mineC.filter((i) => R.power(s, i) > 0 || R.kw(s, i, 'mustAttack')) : mineC.filter((a) => {
    if (R.kw(s, a, 'mustAttack')) return true;
    if (R.power(s, a) <= 0) return false;
    const can = blockers.filter((b) => R.canBlock(s, b, a));
    if (!can.length) return true;
    return !can.some((b) => R.power(s, b) >= R.toughness(s, a) && (R.power(s, a) < R.toughness(s, b) || R.kw(s, b, 'indestructible')));
  }));
  const list = pickList();
  // chi deve attaccare per forza ma non può attaccare quell'avversario: un altro avversario valido
  const must = R.creatures(s, pid).filter((i) => R.canAttack(s, i) && R.kw(s, i, 'mustAttack') && !list.includes(i));
  const targets = Object.fromEntries(list.map((i) => [i, { player: opp }]));
  for (const i of must) { const o2 = R.opps(s, pid).find((q) => !au(i) || s.battlefield.some((b) => s.objects[b].controller === q && R.matchesWord(s, b, au(i)))); if (o2 != null) { list.push(i); targets[i] = { player: o2 }; } }
  return { list, targets };
}

function chooseBlocks(R, s, pid) {
  const atts = s.combat.attackers.filter((a) => R.defenderOf(s, a) === pid).sort((a, b) => R.power(s, b) - R.power(s, a));
  const free = R.creatures(s, pid).filter((i) => !s.objects[i].tapped);
  const blocks = {};
  let incoming = atts.reduce((a, i) => a + R.power(s, i), 0);
  const life = s.players[pid].life;
  for (const a of atts) {
    if (R.kw(s, a, 'menace')) continue;
    const can = free.filter((b) => !blocks[b] && R.canBlock(s, b, a));
    const good = can.filter((b) => R.toughness(s, b) > R.power(s, a) || (R.power(s, b) >= R.toughness(s, a) && value(R, s, b) <= value(R, s, a)))
      .sort((x, y) => value(R, s, x) - value(R, s, y));
    let pick = good[0];
    if (!pick && incoming >= life && can.length) pick = can.sort((x, y) => value(R, s, x) - value(R, s, y))[0];
    if (pick) { blocks[pick] = a; if (!R.kw(s, a, 'trample')) incoming -= R.power(s, a); }
  }
  return blocks;
}
