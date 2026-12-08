// Bot: sceglie un'azione legale per il giocatore pid. Euristiche semplici e leggibili.
const other = (pid) => (pid === 0 ? 1 : 0);

export function botAction(R, s, pid) {
  const d = s.decision;
  if (s.winner != null) return null;
  if (d) {
    if (d.player !== pid) return null;
    switch (d.kind) {
      case 'mulligan': return mulliganChoice(R, s, pid);
      case 'declareAttackers': return { type: 'declareAttackers', attackers: chooseAttackers(R, s, pid) };
      case 'declareBlockers': return { type: 'declareBlockers', blocks: chooseBlocks(R, s, pid) };
      case 'chooseTargets': return { type: 'chooseTargets', targets: d.specs.map((sp, i) => pickTarget(R, s, pid, sp, d.item.effects.filter((e) => e.target)[i])) };
      case 'discard': {
        const hand = [...s.players[pid].hand].sort((a, b) => (R.card(s, b).mv || 0) - (R.card(s, a).mv || 0));
        return { type: 'discard', iids: hand.slice(0, d.n) };
      }
      case 'manualResolve': return { type: 'done' };
      case 'shock': return { type: 'shock', pay: s.players[pid].life > 10 };
      case 'scry': {
        const lands = s.battlefield.filter((i) => s.objects[i].controller === pid && R.is(s, i, 'Land')).length;
        const away = d.iids.filter((i) => (R.is(s, i, 'Land') ? lands >= 6 : (R.card(s, i).mv || 0) > lands + 2));
        return { type: 'scry', away };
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
    for (const a of legal.filter((x) => x.type === 'cast')) {
      const info = R.info(s, a.iid);
      const eff = (info.spell || []).find((e) => e.op === 'counter');
      if (eff && topMv >= 3 && R.validTarget(s, eff.target, { stack: top.sid }, pid)) return { type: 'cast', iid: a.iid, targets: [{ stack: top.sid }] };
    }
    return { type: 'pass' };
  }

  if (R.canSorcery(s, pid)) {
    const land = legal.find((a) => a.type === 'playLand');
    if (land) return land;
    // magie: prima la rimozione, poi le creature più grandi che si possono pagare
    const casts = legal.filter((a) => a.type === 'cast').map((a) => {
      const info = R.info(s, a.iid);
      const c = R.card(s, a.iid);
      const removal = (info.spell || []).some((e) => ['destroy', 'exile', 'damage', 'bounce'].includes(e.op));
      return { a, info, c, score: (removal ? 100 : 0) + (c.mv || 0) * 10 + (R.is(s, a.iid, 'Creature') ? 5 : 0) };
    }).sort((x, y) => y.score - x.score);
    for (const { a, info } of casts) {
      const fx = (info.spell || []).filter((e) => e.target);
      const targets = fx.map((e) => pickTarget(R, s, pid, e.target, e));
      if (targets.some((t) => !t)) continue;
      if ((info.spell || []).some((e) => e.op === 'counter')) continue; // le contromagie si tengono per le risposte
      // non sprecare un'istantanea di danno/rimozione se non c'è un bersaglio sensato
      if (fx.some((e) => ['destroy', 'exile', 'bounce', 'damage'].includes(e.op)) && targets.some((t) => t.iid && s.objects[t.iid].controller === pid)) continue;
      return { type: 'cast', iid: a.iid, targets, x: maxX(R, s, pid, a.iid) };
    }
  }
  return { type: 'pass' };
}

function maxX(R, s, pid, iid) {
  if (!R.info(s, iid).xSpell) return 0;
  let x = 0;
  while (x < 20 && R.planPayment(s, pid, R.card(s, iid).mc, x + 1)) x++;
  return x;
}

function value(R, s, iid) { return R.power(s, iid) + R.toughness(s, iid) + (R.card(s, iid).mv || 0); }

function pickTarget(R, s, pid, spec, effect) {
  const all = R.allTargets(s, spec, pid);
  if (!all.length) return null;
  const op = effect?.op;
  const mine = (t) => (t.player != null ? t.player === pid : t.iid != null ? s.objects[t.iid].controller === pid : s.stack.find((x) => x.sid === t.stack)?.controller === pid);
  const helpful = ['pump', 'grant', 'counters', 'untap', 'draw'].includes(op);
  const pool = all.filter((t) => (helpful ? mine(t) : !mine(t)));
  const list = pool.length ? pool : all;
  if (op === 'damage') {
    const n = effect.n === 'X' ? 1 : effect.n;
    const opp = s.players[other(pid)];
    if (list.some((t) => t.player === opp.pid) && opp.life <= n) return { player: opp.pid };
    const killable = list.filter((t) => t.iid && R.toughness(s, t.iid) - s.objects[t.iid].damage <= n).sort((a, b) => value(R, s, b.iid) - value(R, s, a.iid));
    if (killable.length) return killable[0];
    return list.find((t) => t.player === opp.pid) || list[0];
  }
  const creatures = list.filter((t) => t.iid).sort((a, b) => value(R, s, b.iid) - value(R, s, a.iid));
  return creatures[0] || list.find((t) => t.player != null) || list[0];
}

function mulliganChoice(R, s, pid) {
  const p = s.players[pid];
  const lands = p.hand.filter((i) => R.is(s, i, 'Land')).length;
  if ((lands >= 2 && lands <= 5) || p.mulligans >= 2) {
    const n = R.toBottomCount(s, pid);
    const sorted = [...p.hand].sort((a, b) => {
      const la = R.is(s, a, 'Land'), lb = R.is(s, b, 'Land');
      if (lands > 3 && la !== lb) return la ? -1 : 1; // troppe terre: via le terre
      if (lands <= 3 && la !== lb) return la ? 1 : -1; // poche terre: via le magie care
      return (R.card(s, b).mv || 0) - (R.card(s, a).mv || 0);
    });
    return { type: 'keep', bottom: sorted.slice(0, n) };
  }
  return { type: 'mulligan' };
}

function chooseAttackers(R, s, pid) {
  const opp = other(pid);
  const mine = R.creatures(s, pid).filter((i) => R.canAttack(s, i));
  const blockers = R.creatures(s, opp).filter((i) => !s.objects[i].tapped);
  const totalPower = mine.reduce((a, i) => a + R.power(s, i), 0);
  if (totalPower >= s.players[opp].life && totalPower - Math.max(0, ...blockers.map((b) => 0)) > 0 && blockers.length === 0) return mine;
  return mine.filter((a) => {
    if (R.power(s, a) <= 0) return false;
    const can = blockers.filter((b) => R.canBlock(s, b, a));
    if (!can.length) return true;
    // attacca se nessun bloccante può ucciderlo senza morire a sua volta
    return !can.some((b) => R.power(s, b) >= R.toughness(s, a) && (R.power(s, a) < R.toughness(s, b) || R.kw(s, b, 'indestructible')));
  });
}

function chooseBlocks(R, s, pid) {
  const atts = [...s.combat.attackers].sort((a, b) => R.power(s, b) - R.power(s, a));
  const free = R.creatures(s, pid).filter((i) => !s.objects[i].tapped);
  const blocks = {};
  let incoming = atts.reduce((a, i) => a + R.power(s, i), 0);
  const life = s.players[pid].life;
  for (const a of atts) {
    if (R.kw(s, a, 'menace')) continue;
    const can = free.filter((b) => !blocks[b] && R.canBlock(s, b, a));
    // blocco buono: sopravvive, oppure scambio alla pari o migliore
    const good = can.filter((b) => R.toughness(s, b) > R.power(s, a) || (R.power(s, b) >= R.toughness(s, a) && value(R, s, b) <= value(R, s, a)))
      .sort((x, y) => value(R, s, x) - value(R, s, y));
    let pick = good[0];
    // blocco di emergenza se il danno in arrivo è letale
    if (!pick && incoming >= life && can.length) pick = can.sort((x, y) => value(R, s, x) - value(R, s, y))[0];
    if (pick) { blocks[pick] = a; if (!R.kw(s, a, 'trample')) incoming -= R.power(s, a); }
  }
  return blocks;
}
