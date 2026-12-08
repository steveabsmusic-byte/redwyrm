// Motore di gioco a due giocatori con regole applicate automaticamente.
// Stato serializzabile (JSON) così la stessa partita può viaggiare in rete.
import { compileCard } from './compile.js';

export const STEPS = ['untap', 'upkeep', 'draw', 'main1', 'combat_begin', 'attackers', 'blockers', 'damage_first', 'damage', 'combat_end', 'main2', 'end', 'cleanup'];
const NO_PRIORITY = new Set(['untap', 'cleanup']);
const COLORS = ['W', 'U', 'B', 'R', 'G', 'C'];

// ----------------------------------------------------------------- utilità
const rnd = (n) => {
  if (globalThis.crypto?.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
  return Math.floor(Math.random() * n);
};
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const other = (pid) => (pid === 0 ? 1 : 0);

export class Rules {
  /** @param db { byId: Map } database carte */
  constructor(db) { this.db = db; }

  // ------------------------------------------------------------- creazione
  newGame({ decks, names = ['Giocatore 1', 'Giocatore 2'], format = 'commander', first = rnd(2) }) {
    const commander = ['commander', 'brawl', 'standardbrawl', 'paupercommander'].includes(format);
    const s = {
      format, commander, objects: {}, nextId: 1, stack: [], battlefield: [], log: [],
      turn: 0, active: first, first, step: 'mulligan', priority: first, passes: 0,
      decision: null, winner: null, combat: null, nextStack: 1,
      players: names.map((name, pid) => ({
        pid, name, life: commander ? (format === 'paupercommander' ? 30 : format.includes('brawl') ? 25 : 40) : 20,
        library: [], hand: [], graveyard: [], exile: [], command: [],
        pool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, landsPlayed: 0, drewFromEmpty: false,
        cmdDamage: {}, cmdCasts: {}, mulligans: 0, kept: false, lost: false,
      })),
    };
    decks.forEach((deck, pid) => {
      for (const [cid, q] of Object.entries(deck.cards)) for (let i = 0; i < q; i++) s.players[pid].library.push(this.mk(s, cid, pid, 'library'));
      for (const cid of deck.commander || []) s.players[pid].command.push(this.mk(s, cid, pid, 'command', { isCommander: true }));
      shuffle(s.players[pid].library);
      s.players[pid].identity = [...new Set((deck.commander || []).flatMap((cid) => this.db.byId.get(cid)?.ci || []))];
      this.draw(s, pid, 7);
    });
    s.decision = { kind: 'mulligan', player: first };
    this.log(s, 'start', { first });
    return s;
  }
  mk(s, cid, owner, zone, extra = {}) {
    const iid = `o${s.nextId++}`;
    s.objects[iid] = { iid, cid, owner, controller: owner, zone, tapped: false, sick: false, damage: 0, counters: 0, mods: [], ...extra };
    return iid;
  }
  log(s, type, data = {}) { s.log.push({ type, turn: s.turn, ...data }); if (s.log.length > 300) s.log.shift(); }

  // ------------------------------------------------------------- caratteristiche
  card(s, iid) { const o = s.objects[iid]; return o.token ? o.token : this.db.byId.get(o.cid); }
  info(s, iid) {
    const o = s.objects[iid];
    if (o.token) return { keywords: new Set(o.token.kws), mana: [], spell: null, etb: null, entersTapped: false, manual: [], level: 'full' };
    return compileCard(this.db.byId.get(o.cid));
  }
  typeLine(s, iid) { const c = this.card(s, iid); return (c.tl || '').split(' // ')[0]; }
  is(s, iid, type) { return new RegExp(`\\b${type}\\b`).test(this.typeLine(s, iid)); }
  kw(s, iid, k) { return this.info(s, iid).keywords.has(k) || s.objects[iid].mods.some((m) => m.kw === k); }
  power(s, iid) { const c = this.card(s, iid); const o = s.objects[iid]; return (Number.parseInt(c.p, 10) || 0) + o.counters + o.mods.reduce((a, m) => a + (m.p || 0), 0); }
  toughness(s, iid) { const c = this.card(s, iid); const o = s.objects[iid]; return (Number.parseInt(c.t, 10) || 0) + o.counters + o.mods.reduce((a, m) => a + (m.t || 0), 0); }
  creatures(s, pid) { return s.battlefield.filter((i) => s.objects[i].controller === pid && this.is(s, i, 'Creature')); }

  // ------------------------------------------------------------- zone
  zoneArr(s, o) { return o.zone === 'battlefield' ? s.battlefield : s.players[o.owner][o.zone]; }
  move(s, iid, zone, { top = true } = {}) {
    const o = s.objects[iid];
    const from = this.zoneArr(s, o);
    const i = from.indexOf(iid);
    if (i >= 0) from.splice(i, 1);
    if (o.zone === 'battlefield' && o.token) { delete s.objects[iid]; return; } // le pedine smettono di esistere
    // il comandante può tornare nella zona di comando invece di cimitero/esilio/mano/grimorio (regola 903.9)
    if (o.isCommander && ['graveyard', 'exile', 'hand', 'library'].includes(zone)) zone = 'command';
    Object.assign(o, { zone, tapped: false, damage: 0, counters: 0, mods: [], attacking: false, blocking: null, deathtouched: false, controller: o.owner });
    if (zone === 'battlefield') { s.battlefield.push(iid); o.sick = true; }
    else { const arr = s.players[o.owner][zone]; if (top) arr.push(iid); else arr.unshift(iid); }
  }
  draw(s, pid, n = 1) {
    const p = s.players[pid];
    for (let i = 0; i < n; i++) {
      const iid = p.library.shift();
      if (!iid) { p.drewFromEmpty = true; return; }
      s.objects[iid].zone = 'hand';
      p.hand.push(iid);
    }
  }

  // ------------------------------------------------------------- mulligan (Londra; primo gratuito in Commander/Brawl, 103.5c)
  doMulligan(s, pid) {
    const p = s.players[pid];
    for (const iid of p.hand) { s.objects[iid].zone = 'library'; p.library.push(iid); }
    p.hand = [];
    shuffle(p.library);
    p.mulligans++;
    this.draw(s, pid, 7);
  }
  // 103.5c: primo mulligan gratuito solo nelle partite a più giocatori e in ogni partita Brawl (qui si gioca in due)
  toBottomCount(s, pid) { const p = s.players[pid]; return Math.max(0, p.mulligans - (/brawl/.test(s.format) ? 1 : 0)); }

  // ------------------------------------------------------------- mana
  /** Fonti di mana disponibili: terre e permanenti con abilità di mana, stappati (le creature non "malate"). */
  sources(s, pid) {
    return s.battlefield.filter((i) => {
      const o = s.objects[i];
      if (o.controller !== pid || o.tapped || !this.info(s, i).mana.length) return false;
      return !(this.is(s, i, 'Creature') && o.sick && !this.kw(s, i, 'haste'));
    });
  }
  parseCost(mc) {
    const need = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, generic: 0, hybrid: [], x: 0 };
    for (const m of (mc || '').split(' // ')[0].matchAll(/\{([^}]+)\}/g)) {
      const t = m[1];
      if (/^\d+$/.test(t)) need.generic += Number(t);
      else if (t === 'X') need.x++;
      else if (COLORS.includes(t)) need[t]++;
      else if (/^[WUBRG]\/P$/.test(t)) need[t[0]]++; // phyrexiano: pagato col mana del colore
      else if (/^2\/[WUBRG]$/.test(t)) need.hybrid.push([t[2], 'two']);
      else if (/^[WUBRGC]\/[WUBRG]$/.test(t)) need.hybrid.push([t[0], t[2]]);
      else if (t === 'S') need.generic++;
    }
    return need;
  }
  /** Prova a pagare: prima la riserva di mana, poi tappa fonti. Ritorna le fonti da tappare o null. */
  planPayment(s, pid, mc, x = 0, extraGeneric = 0) {
    const need = this.parseCost(mc);
    need.generic += need.x * x + extraGeneric;
    const pool = { ...s.players[pid].pool };
    const srcs = this.sources(s, pid).map((i) => ({ iid: i, opts: this.manaOptions(s, i, pid) })).sort((a, b) => Math.min(...a.opts.map((o) => o.pain)) - Math.min(...b.opts.map((o) => o.pain)));
    // requisiti singoli: colori, ibridi, generico
    const reqs = [];
    for (const c of COLORS) for (let k = 0; k < need[c]; k++) reqs.push([c]);
    for (const [a, b] of need.hybrid) reqs.push(b === 'two' ? [a, '2'] : [a, b]);
    for (let k = 0; k < need.generic; k++) reqs.push(['*']);
    // usa prima la riserva
    const left = [];
    for (const r of reqs) {
      const c = r.find((x) => x === '*' ? COLORS.some((k) => pool[k] > 0) : pool[x] > 0);
      if (c) { const k = c === '*' ? COLORS.find((z) => pool[z] > 0) : c; pool[k]--; } else left.push(r);
    }
    // ricerca con backtracking sulle fonti (pochi elementi: veloce)
    left.sort((a, b) => (a[0] === '*') - (b[0] === '*'));
    const used = new Set();
    const tap = [];
    let produced = []; // mana in eccesso da fonti multiple (es. {C}{C})
    const solve = (k) => {
      if (k === left.length) return true;
      const r = left[k];
      const pi = produced.findIndex((c) => r[0] === '*' || r.includes(c));
      if (pi >= 0) { const c = produced.splice(pi, 1)[0]; if (solve(k + 1)) return true; produced.splice(pi, 0, c); }
      for (const src of srcs) {
        if (used.has(src.iid)) continue;
        for (const o of src.opts) {
          const opt = o.mana;
          const idx = r[0] === '*' ? 0 : opt.findIndex((c) => r.includes(c));
          if (idx < 0) continue;
          used.add(src.iid); tap.push({ iid: src.iid, mana: opt, pain: o.pain });
          const rest = opt.filter((_, j) => j !== idx);
          produced.push(...rest);
          if (solve(k + 1)) return true;
          produced.splice(produced.length - rest.length, rest.length);
          used.delete(src.iid); tap.pop();
        }
      }
      return false;
    };
    return solve(0) ? { tap, pool } : null;
  }
  /** Opzioni di mana di una fonte: [{ mana:[colori], pain }], quelle senza danno per prime. */
  manaOptions(s, iid, pid) {
    const out = [];
    for (const m of this.info(s, iid).mana) {
      const pain = m.pain || 0;
      if (m.produce) out.push({ mana: m.produce, pain });
      else if (m.choice) for (const c of m.choice) out.push({ mana: [c], pain });
      else if (m.identity) for (const c of s.players[pid].identity || []) out.push({ mana: [c], pain }); // 903.4f: senza comandante non produce mana
    }
    return out.sort((a, b) => a.pain - b.pain);
  }
  pay(s, pid, plan) {
    const p = s.players[pid];
    p.pool = plan.pool;
    for (const t of plan.tap) {
      s.objects[t.iid].tapped = true;
      if (t.pain) { p.life -= t.pain; this.log(s, 'pain', { pid, cid: s.objects[t.iid].cid, n: t.pain }); }
    }
  }
  /** Un permanente entra: tappato o no secondo il suo testo; le shockland chiedono al controllore. */
  enter(s, iid, controller) {
    const o = s.objects[iid];
    const info = this.info(s, iid);
    let tapped = info.entersTapped;
    const u = info.tappedUnless;
    if (u) {
      const lands = s.battlefield.filter((i) => i !== iid && s.objects[i].controller === controller && this.is(s, i, 'Land'));
      if (u.lands === 'min2') tapped = lands.length < 2;
      else if (u.lands === 'max2') tapped = lands.length > 2;
      else if (u.basics) tapped = lands.filter((i) => /\bBasic\b/.test(this.typeLine(s, i))).length < u.basics;
      else if (u.types) tapped = !lands.some((i) => u.types.some((ty) => new RegExp(`\\b${ty}\\b`).test(this.typeLine(s, i))));
    }
    o.tapped = tapped;
    if (info.shock && !tapped) { o.tapped = true; s.decision = { kind: 'shock', player: controller, iid, n: info.shock, cid: o.cid }; }
  }

  // ------------------------------------------------------------- bersagli
  validTarget(s, spec, t, controller) {
    if (!t) return false;
    if (t.player != null) {
      if (!(spec.any || spec.player)) return false;
      if (spec.opponent && t.player === controller) return false;
      return !s.players[t.player].lost;
    }
    if (t.stack != null) {
      if (!spec.spell) return false;
      const it = s.stack.find((x) => x.sid === t.stack);
      if (!it || it.kind !== 'spell') return false;
      if (spec.spellTypes && !spec.spellTypes.some((ty) => this.is(s, it.iid, ty))) return false;
      if (spec.nonCreatureSpell && this.is(s, it.iid, 'Creature')) return false;
      return true;
    }
    const o = s.objects[t.iid];
    if (!o || o.zone !== 'battlefield') return false;
    if (o.controller !== controller && this.kw(s, t.iid, 'hexproof')) return false;
    if (spec.you && o.controller !== controller) return false;
    if (spec.theirs && o.controller === controller) return false;
    if (spec.attacking && !o.attacking) return false;
    if (spec.combat && !(o.attacking || o.blocking)) return false;
    if (spec.tapped && !o.tapped) return false;
    if (spec.nonland && this.is(s, t.iid, 'Land')) return false;
    if (spec.any) return this.is(s, t.iid, 'Creature') || this.is(s, t.iid, 'Planeswalker') || this.is(s, t.iid, 'Battle');
    if (spec.permanent) return true;
    if (spec.creature && this.is(s, t.iid, 'Creature')) return true;
    if (spec.planeswalker && this.is(s, t.iid, 'Planeswalker')) return true;
    if (spec.types && spec.types.some((ty) => this.is(s, t.iid, ty))) return true;
    return false;
  }
  allTargets(s, spec, controller) {
    const out = [];
    if (spec.any || spec.player) for (const p of s.players) out.push({ player: p.pid });
    for (const iid of s.battlefield) out.push({ iid });
    if (spec.spell) for (const it of s.stack) out.push({ stack: it.sid });
    return out.filter((t) => this.validTarget(s, spec, t, controller));
  }
  targetSpecs(effects) { return (effects || []).filter((e) => e.target).map((e) => e.target); }

  // ------------------------------------------------------------- azioni disponibili
  canSorcery(s, pid) { return s.active === pid && (s.step === 'main1' || s.step === 'main2') && s.stack.length === 0; }
  castable(s, pid, iid) {
    const o = s.objects[iid];
    const fromCommand = o.zone === 'command';
    if (!(o.zone === 'hand' || fromCommand) || o.owner !== pid) return false;
    if (this.is(s, iid, 'Land')) return false;
    const instant = this.is(s, iid, 'Instant') || this.kw(s, iid, 'flash');
    if (!instant && !this.canSorcery(s, pid)) return false;
    const info = this.info(s, iid);
    const specs = this.targetSpecs(info.spell);
    if (specs.some((sp) => !this.allTargets(s, sp, pid).length)) return false;
    const tax = fromCommand ? 2 * (s.players[pid].cmdCasts[o.cid] || 0) : 0;
    return !!this.planPayment(s, pid, this.card(s, iid).mc, info.xSpell ? 0 : 0, tax);
  }
  legal(s, pid) {
    if (s.winner != null) return [];
    const d = s.decision;
    if (d) return d.player === pid ? [{ type: d.kind }] : [];
    if (s.priority !== pid) return [];
    const p = s.players[pid];
    const acts = [{ type: 'pass' }];
    if (this.canSorcery(s, pid) && p.landsPlayed < 1) for (const iid of p.hand) if (this.is(s, iid, 'Land')) acts.push({ type: 'playLand', iid });
    for (const iid of [...p.hand, ...p.command]) if (this.castable(s, pid, iid)) acts.push({ type: 'cast', iid });
    return acts;
  }

  // ------------------------------------------------------------- applicazione azioni
  /** Applica un'azione del giocatore pid. Ritorna { ok, why? }. Lo stato viene modificato. */
  act(s, pid, a) {
    if (s.winner != null) return { ok: false, why: 'game_over' };
    const d = s.decision;
    if (a.type === 'manual') return this.manual(s, pid, a, !!d); // strumenti manuali: sempre disponibili, sempre registrati
    if (a.type === 'concede') { s.players[pid].lost = true; this.log(s, 'lose', { pid }); this.checkWinner(s); return { ok: true }; }
    if (d) {
      if (d.player !== pid) return { ok: false, why: 'not_your_decision' };
      return this.decide(s, pid, a);
    }
    if (s.priority !== pid) return { ok: false, why: 'no_priority' };
    switch (a.type) {
      case 'pass': return this.pass(s, pid);
      case 'playLand': {
        const p = s.players[pid];
        if (!this.canSorcery(s, pid) || p.landsPlayed >= 1 || !p.hand.includes(a.iid) || !this.is(s, a.iid, 'Land')) return { ok: false, why: 'cant_play_land' };
        this.move(s, a.iid, 'battlefield');
        const o = s.objects[a.iid];
        o.controller = pid;
        this.enter(s, a.iid, pid);
        p.landsPlayed++;
        this.log(s, 'land', { pid, cid: o.cid });
        s.passes = 0;
        return this.afterAction(s);
      }
      case 'cast': return this.cast(s, pid, a);
      case 'tapMana': {
        const o = s.objects[a.iid];
        if (!this.sources(s, pid).includes(a.iid)) return { ok: false, why: 'cant_tap' };
        const opts = this.manaOptions(s, a.iid, pid);
        const opt = opts.find((x) => !a.color || x.mana.includes(a.color)) || opts[0];
        if (!opt) return { ok: false, why: 'cant_tap' };
        this.pay(s, pid, { pool: s.players[pid].pool, tap: [{ iid: a.iid, pain: opt.pain }] });
        for (const c of opt.mana) s.players[pid].pool[c]++;
        void o;
        return { ok: true };
      }
      case 'concede': s.players[pid].lost = true; this.checkWinner(s); return { ok: true };
      default: return { ok: false, why: 'unknown' };
    }
  }

  cast(s, pid, a) {
    const o = s.objects[a.iid];
    if (!this.castable(s, pid, a.iid)) return { ok: false, why: 'not_castable' };
    const info = this.info(s, a.iid);
    const specs = this.targetSpecs(info.spell);
    const targets = a.targets || [];
    if (specs.length !== targets.length || specs.some((sp, i) => !this.validTarget(s, sp, targets[i], pid))) return { ok: false, why: 'bad_targets', specs };
    const fromCommand = o.zone === 'command';
    const tax = fromCommand ? 2 * (s.players[pid].cmdCasts[o.cid] || 0) : 0;
    const x = info.xSpell ? Math.max(0, a.x | 0) : 0;
    const plan = this.planPayment(s, pid, this.card(s, a.iid).mc, x, tax);
    if (!plan) return { ok: false, why: 'cant_pay' };
    this.pay(s, pid, plan);
    if (fromCommand) s.players[pid].cmdCasts[o.cid] = (s.players[pid].cmdCasts[o.cid] || 0) + 1;
    const from = this.zoneArr(s, o);
    from.splice(from.indexOf(a.iid), 1);
    o.zone = 'stack';
    s.stack.push({ sid: s.nextStack++, kind: 'spell', iid: a.iid, controller: pid, effects: info.spell, targets, x, manual: info.spell ? null : (this.is(s, a.iid, 'Instant') || this.is(s, a.iid, 'Sorcery')) ? info.manual : null });
    this.log(s, 'cast', { pid, cid: o.cid, targets });
    s.passes = 0;
    return this.afterAction(s);
  }

  pass(s, pid) {
    s.passes++;
    if (s.passes >= 2) {
      s.passes = 0;
      if (s.stack.length) { this.resolveTop(s); s.priority = s.active; this.sba(s); }
      else this.nextStep(s);
    } else s.priority = other(pid);
    return { ok: true };
  }
  afterAction(s) { this.sba(s); return { ok: true }; }

  // ------------------------------------------------------------- risoluzione
  resolveTop(s) {
    const it = s.stack.pop();
    if (!it) return;
    if (it.kind === 'spell') {
      const o = s.objects[it.iid];
      const permanent = !(this.is(s, it.iid, 'Instant') || this.is(s, it.iid, 'Sorcery'));
      // tutti i bersagli non più validi: la magia non si risolve (608.2b)
      const specs = this.targetSpecs(it.effects);
      if (specs.length && specs.every((sp, i) => !this.validTarget(s, sp, it.targets[i], it.controller))) {
        this.log(s, 'fizzle', { cid: o.cid });
        o.zone = 'temp'; this.toOwnerZone(s, it.iid, 'graveyard');
        return;
      }
      if (permanent) {
        o.zone = 'temp';
        s.battlefield.push(it.iid);
        Object.assign(o, { zone: 'battlefield', controller: it.controller, sick: true });
        this.enter(s, it.iid, it.controller);
        this.log(s, 'resolve', { cid: o.cid });
        const etb = this.info(s, it.iid).etb;
        if (etb) this.trigger(s, it.iid, etb, it.controller);
      } else {
        if (it.effects) this.applyEffects(s, it.effects, it.targets, it.controller, it.iid, it.x);
        else { s.decision = { kind: 'manualResolve', player: it.controller, cid: o.cid, text: it.manual }; }
        this.log(s, 'resolve', { cid: o.cid, manual: !it.effects });
        o.zone = 'temp'; this.toOwnerZone(s, it.iid, 'graveyard');
      }
    } else if (it.kind === 'ability') {
      const specs = this.targetSpecs(it.effects);
      if (specs.length && specs.every((sp, i) => !this.validTarget(s, sp, it.targets[i], it.controller))) { this.log(s, 'fizzle', { cid: it.cid }); return; }
      this.applyEffects(s, it.effects, it.targets, it.controller, it.source, 0);
      this.log(s, 'resolveAbility', { cid: it.cid });
    }
  }
  toOwnerZone(s, iid, zone) {
    const o = s.objects[iid];
    if (o.isCommander) zone = 'command';
    o.zone = zone; o.mods = []; o.damage = 0; o.counters = 0; o.tapped = false;
    s.players[o.owner][zone].push(iid);
  }
  /** Abilità innescata all'entrata: se ha bersagli, il controllore li sceglie (decisione). */
  trigger(s, source, effects, controller) {
    const item = { sid: s.nextStack++, kind: 'ability', source, cid: s.objects[source]?.cid, controller, effects, targets: [] };
    const specs = this.targetSpecs(effects);
    if (!specs.length) { s.stack.push(item); return; }
    if (specs.some((sp) => !this.allTargets(s, sp, controller).length)) { this.log(s, 'noTargets', { cid: item.cid }); return; } // 603.3d
    s.decision = { kind: 'chooseTargets', player: controller, item, specs };
  }
  applyEffects(s, effects, targets, controller, source, x) {
    let ti = 0;
    for (let k = 0; k < effects.length; k++) {
      const e = effects[k];
      if (e.op === 'scry' || e.op === 'surveil') {
        const iids = s.players[controller].library.slice(0, e.n);
        if (!iids.length) continue;
        // decisione a metà risoluzione: il resto degli effetti riprende dopo la scelta
        s.decision = { kind: 'scry', op: e.op, player: controller, iids, rest: { effects: effects.slice(k + 1), targets: targets.slice(ti), source, x } };
        return;
      }
      const t = e.target ? targets[ti++] : null;
      if (e.target && !this.validTarget(s, e.target, t, controller)) continue; // bersaglio non più valido: quella parte non accade
      const n = e.n === 'X' ? x : e.n;
      switch (e.op) {
        case 'damage': this.dealDamage(s, source, t, n); break;
        case 'damageEach': {
          if (/creature/.test(e.who)) for (const iid of [...s.battlefield]) if (this.is(s, iid, 'Creature') && !(e.noFlying && this.kw(s, iid, 'flying'))) this.dealDamage(s, source, { iid }, n);
          if (/player|opponent/.test(e.who)) for (const p of s.players) if (e.who !== 'opponent' || p.pid !== controller) this.dealDamage(s, source, { player: p.pid }, n);
          break;
        }
        case 'destroy': if (!this.kw(s, t.iid, 'indestructible')) this.move(s, t.iid, 'graveyard'); break;
        case 'destroyAll': for (const iid of [...s.battlefield]) {
          const ok = e.what === 'creatures' ? this.is(s, iid, 'Creature') : e.what === 'artifacts' ? this.is(s, iid, 'Artifact') : e.what === 'enchantments' ? this.is(s, iid, 'Enchantment') : !this.is(s, iid, 'Land');
          if (ok && !this.kw(s, iid, 'indestructible')) this.move(s, iid, 'graveyard');
        } break;
        case 'exile': this.move(s, t.iid, 'exile'); break;
        case 'bounce': this.move(s, t.iid, 'hand'); break;
        case 'draw': this.draw(s, t ? t.player : controller, n); break;
        case 'drawEach': for (const p of s.players) this.draw(s, p.pid, n); break;
        case 'gain': s.players[controller].life += n; break;
        case 'loseLife': if (e.each) { for (const p of s.players) if (p.pid !== controller) p.life -= n; } else s.players[t.player].life -= n; break;
        case 'loseLifeSelf': s.players[controller].life -= n; break;
        case 'pump': s.objects[t.iid].mods.push({ p: parseInt(String(e.p).replace('X', x), 10) || 0, t: parseInt(String(e.t).replace('X', x), 10) || 0, kw: e.kw, eot: true }); break;
        case 'pumpAll': for (const iid of this.creatures(s, controller)) s.objects[iid].mods.push({ p: parseInt(e.p, 10), t: parseInt(e.t, 10), eot: true }); break;
        case 'grant': s.objects[t.iid].mods.push({ kw: e.kw, eot: true }); break;
        case 'counter': {
          const it = s.stack.find((z) => z.sid === t.stack);
          if (it && it.kind === 'spell' && this.info(s, it.iid).uncounterable) { this.log(s, 'uncounterable', { cid: s.objects[it.iid].cid }); break; }
          if (it) { s.stack.splice(s.stack.indexOf(it), 1); this.toOwnerZone(s, it.iid, 'graveyard'); this.log(s, 'countered', { cid: s.objects[it.iid].cid }); }
          break;
        }
        case 'tap': s.objects[t.iid].tapped = true; break;
        case 'untap': s.objects[t.iid].tapped = false; break;
        case 'counters': { const iid = e.self ? source : t.iid; if (s.objects[iid]?.zone === 'battlefield') s.objects[iid].counters += n; break; }
        case 'token': for (let k = 0; k < n; k++) this.makeToken(s, controller, e); break;
        case 'mill': for (let k = 0; k < n; k++) { const iid = s.players[t.player].library[0]; if (iid) this.move(s, iid, 'graveyard'); } break;
        default: break;
      }
    }
  }
  makeToken(s, pid, e) {
    const name = `${e.subtypes}`;
    const token = { n: name, tl: `Token Creature — ${e.subtypes}`, p: String(e.p), t: String(e.t), c: e.colors, mc: '', ot: e.kws.join(', '), kws: e.kws };
    const iid = `o${s.nextId++}`;
    s.objects[iid] = { iid, cid: null, token, owner: pid, controller: pid, zone: 'battlefield', tapped: false, sick: true, damage: 0, counters: 0, mods: [] };
    s.battlefield.push(iid);
  }
  dealDamage(s, source, t, n, { combat = false } = {}) {
    if (!t || n <= 0) return 0;
    const lifelink = source && s.objects[source] && this.kw(s, source, 'lifelink');
    const ctrl = source && s.objects[source] ? s.objects[source].controller : null;
    if (t.player != null) {
      s.players[t.player].life -= n;
      if (combat && s.objects[source]?.isCommander) {
        const key = s.objects[source].cid;
        s.players[t.player].cmdDamage[key] = (s.players[t.player].cmdDamage[key] || 0) + n;
      }
    } else {
      const o = s.objects[t.iid];
      if (!o || o.zone !== 'battlefield') return 0;
      o.damage += n;
      if (source && s.objects[source] && this.kw(s, source, 'deathtouch')) o.deathtouched = true;
    }
    if (lifelink && ctrl != null) s.players[ctrl].life += n;
    return n;
  }

  // ------------------------------------------------------------- azioni di stato (704)
  sba(s) {
    for (let loop = 0; loop < 20; loop++) {
      let changed = false;
      for (const iid of [...s.battlefield]) {
        if (!this.is(s, iid, 'Creature')) continue;
        const o = s.objects[iid];
        const tough = this.toughness(s, iid);
        if (tough <= 0) { this.move(s, iid, 'graveyard'); changed = true; continue; }
        if ((o.damage >= tough || (o.deathtouched && o.damage > 0)) && !this.kw(s, iid, 'indestructible')) { this.move(s, iid, 'graveyard'); this.log(s, 'dies', { cid: o.cid ?? o.token?.n }); changed = true; }
      }
      for (const p of s.players) {
        if (!p.lost && (p.life <= 0 || p.drewFromEmpty || Object.values(p.cmdDamage).some((d) => d >= 21))) { p.lost = true; this.log(s, 'lose', { pid: p.pid }); changed = true; }
      }
      if (!changed) break;
    }
    this.checkWinner(s);
  }
  checkWinner(s) {
    const alive = s.players.filter((p) => !p.lost);
    if (alive.length === 1 && s.winner == null) { s.winner = alive[0].pid; s.decision = null; this.log(s, 'win', { pid: s.winner }); }
  }

  // ------------------------------------------------------------- fasi e passi
  nextStep(s) {
    for (const p of s.players) p.pool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }; // 500.4: la riserva si svuota a ogni passo
    let i = STEPS.indexOf(s.step);
    for (;;) {
      i++;
      if (i >= STEPS.length) { this.newTurn(s); return; }
      s.step = STEPS[i];
      const skip = this.enterStep(s);
      if (s.winner != null || s.decision) return;
      if (skip) continue;
      if (NO_PRIORITY.has(s.step)) continue;
      s.priority = s.active; s.passes = 0;
      return;
    }
  }
  newTurn(s) {
    s.turn++;
    if (s.turn > 1) s.active = other(s.active);
    s.step = 'untap';
    const p = s.players[s.active];
    p.landsPlayed = 0;
    for (const iid of s.battlefield) { const o = s.objects[iid]; if (o.controller === s.active) { o.tapped = false; o.sick = false; } }
    this.log(s, 'turn', { pid: s.active, turn: s.turn });
    s.step = 'untap'; // stap fatto qui sopra; nextStep passa al mantenimento
    this.nextStep(s);
  }
  /** Azioni automatiche all'inizio del passo. Ritorna true se il passo va saltato. */
  enterStep(s) {
    switch (s.step) {
      case 'draw':
        if (s.turn === 1) return true; // 103.7a: in una partita a due chi inizia salta la pescata del primo turno
        this.draw(s, s.active, 1); this.sba(s); return false;
      case 'attackers': {
        const can = this.creatures(s, s.active).filter((i) => this.canAttack(s, i));
        if (!can.length) { s.combat = null; return this.skipCombat(s); }
        s.decision = { kind: 'declareAttackers', player: s.active };
        return false;
      }
      case 'blockers':
        if (!s.combat || !s.combat.attackers.length) return true;
        s.decision = { kind: 'declareBlockers', player: other(s.active) };
        return false;
      case 'damage_first':
        if (!s.combat) return true;
        if (!this.combatants(s).some((i) => this.kw(s, i, 'first strike') || this.kw(s, i, 'double strike'))) return true;
        this.combatDamage(s, true); return false;
      case 'damage':
        if (!s.combat) return true;
        this.combatDamage(s, false); return false;
      case 'combat_end':
        if (s.combat) for (const iid of s.battlefield) { const o = s.objects[iid]; o.attacking = false; o.blocking = null; }
        s.combat = null; return false;
      case 'cleanup': {
        const p = s.players[s.active];
        const noMax = s.battlefield.some((i) => s.objects[i].controller === s.active && this.info(s, i).noMaxHand);
        if (p.hand.length > 7 && !noMax) { s.decision = { kind: 'discard', player: s.active, n: p.hand.length - 7 }; return false; }
        this.cleanup(s); return true;
      }
      default: return false;
    }
  }
  skipCombat(s) { s.step = 'combat_end'; return false; }
  cleanup(s) {
    for (const iid of s.battlefield) { const o = s.objects[iid]; o.damage = 0; o.deathtouched = false; o.mods = o.mods.filter((m) => !m.eot); }
  }
  canAttack(s, iid) {
    const o = s.objects[iid];
    return !o.tapped && (!o.sick || this.kw(s, iid, 'haste')) && !this.kw(s, iid, 'defender') && this.is(s, iid, 'Creature');
  }
  canBlock(s, blocker, attacker) {
    const b = s.objects[blocker];
    if (b.tapped || !this.is(s, blocker, 'Creature')) return false;
    if (this.kw(s, attacker, 'flying') && !(this.kw(s, blocker, 'flying') || this.kw(s, blocker, 'reach'))) return false;
    return true;
  }
  combatants(s) { return s.battlefield.filter((i) => s.objects[i].attacking || s.objects[i].blocking); }

  combatDamage(s, firstStep) {
    const strikes = (i) => {
      const fs = this.kw(s, i, 'first strike'), ds = this.kw(s, i, 'double strike');
      return firstStep ? fs || ds : ds || !fs || !s.combat.firstDone;
    };
    if (firstStep) s.combat.firstDone = true;
    const def = other(s.active);
    for (const a of s.combat.attackers) {
      if (s.objects[a]?.zone !== 'battlefield' || !strikes(a)) continue;
      const blockers = (s.combat.blocks[a] || []).filter((b) => s.objects[b]?.zone === 'battlefield');
      let dmg = this.power(s, a);
      if (!(s.combat.blocks[a] || []).length) { this.dealDamage(s, a, { player: def }, dmg, { combat: true }); continue; }
      // assegnazione: danno letale a ogni bloccante in ordine, poi travolgere al giocatore
      for (const b of blockers) {
        if (dmg <= 0) break;
        const lethal = this.kw(s, a, 'deathtouch') ? 1 : Math.max(0, this.toughness(s, b) - s.objects[b].damage);
        const give = blockers[blockers.length - 1] === b && !this.kw(s, a, 'trample') ? dmg : Math.min(dmg, lethal);
        this.dealDamage(s, a, { iid: b }, give, { combat: true });
        dmg -= give;
      }
      if (dmg > 0 && this.kw(s, a, 'trample')) this.dealDamage(s, a, { player: def }, dmg, { combat: true });
    }
    for (const [a, bs] of Object.entries(s.combat.blocks)) for (const b of bs) {
      if (s.objects[b]?.zone !== 'battlefield' || !strikes(b) || s.objects[a]?.zone !== 'battlefield') continue;
      this.dealDamage(s, b, { iid: a }, this.power(s, b), { combat: true });
    }
    this.sba(s);
  }

  // ------------------------------------------------------------- decisioni
  decide(s, pid, a) {
    const d = s.decision;
    switch (d.kind) {
      case 'mulligan': {
        const p = s.players[pid];
        if (a.type === 'mulligan') { if (p.mulligans >= 6) return { ok: false, why: 'too_many' }; this.doMulligan(s, pid); return { ok: true }; }
        if (a.type !== 'keep') return { ok: false, why: 'bad' };
        const n = this.toBottomCount(s, pid);
        if (n) {
          if (!a.bottom || a.bottom.length !== n || a.bottom.some((i) => !p.hand.includes(i))) return { ok: false, why: 'choose_bottom', n };
          for (const i of a.bottom) { p.hand.splice(p.hand.indexOf(i), 1); s.objects[i].zone = 'library'; p.library.push(i); }
        }
        p.kept = true;
        const nextP = s.players.find((x) => !x.kept);
        if (nextP) { s.decision = { kind: 'mulligan', player: nextP.pid }; return { ok: true }; }
        s.decision = null;
        s.turn = 0; s.active = s.first;
        // primo turno: stap, mantenimento, pescata (saltata), principale 1
        s.turn = 1;
        this.log(s, 'turn', { pid: s.active, turn: 1 });
        s.step = 'untap';
        this.nextStep(s);
        return { ok: true };
      }
      case 'declareAttackers': {
        const list = (a.attackers || []).filter((i) => s.objects[i]?.controller === pid && this.canAttack(s, i));
        if ((a.attackers || []).length !== list.length) return { ok: false, why: 'bad_attackers' };
        s.decision = null;
        if (!list.length) { s.combat = null; s.step = 'combat_end'; this.enterStep(s); s.priority = s.active; s.passes = 0; return { ok: true }; }
        s.combat = { attackers: list, blocks: {}, firstDone: false };
        for (const i of list) { const o = s.objects[i]; o.attacking = true; if (!this.kw(s, i, 'vigilance')) o.tapped = true; }
        this.log(s, 'attack', { pid, n: list.length });
        s.priority = s.active; s.passes = 0;
        return { ok: true };
      }
      case 'declareBlockers': {
        const blocks = a.blocks || {}; // { bloccante: attaccante }
        const byAtt = {};
        for (const [b, att] of Object.entries(blocks)) {
          if (s.objects[b]?.controller !== pid || !s.combat.attackers.includes(att) || !this.canBlock(s, b, att)) return { ok: false, why: 'bad_block' };
          (byAtt[att] ||= []).push(b);
        }
        for (const [att, bs] of Object.entries(byAtt)) if (this.kw(s, att, 'menace') && bs.length < 2) return { ok: false, why: 'menace' };
        s.combat.blocks = byAtt;
        for (const [b, att] of Object.entries(blocks)) s.objects[b].blocking = att;
        s.decision = null;
        this.log(s, 'block', { pid, n: Object.keys(blocks).length });
        s.priority = s.active; s.passes = 0;
        return { ok: true };
      }
      case 'chooseTargets': {
        const t = a.targets || [];
        if (t.length !== d.specs.length || d.specs.some((sp, i) => !this.validTarget(s, sp, t[i], pid))) return { ok: false, why: 'bad_targets' };
        d.item.targets = t;
        s.stack.push(d.item);
        s.decision = null;
        s.priority = s.active; s.passes = 0;
        return { ok: true };
      }
      case 'discard': {
        const p = s.players[pid];
        if (!a.iids || a.iids.length !== d.n || a.iids.some((i) => !p.hand.includes(i))) return { ok: false, why: 'choose_discard', n: d.n };
        for (const i of a.iids) this.move(s, i, 'graveyard');
        s.decision = null;
        this.cleanup(s);
        this.nextStep(s);
        return { ok: true };
      }
      case 'shock': {
        if (a.type !== 'shock') return { ok: false, why: 'bad' };
        if (a.pay) { s.players[pid].life -= d.n; s.objects[d.iid].tapped = false; this.log(s, 'payLife', { pid, n: d.n, cid: d.cid }); }
        s.decision = null;
        this.sba(s);
        return { ok: true };
      }
      case 'scry': {
        if (a.type !== 'scry') return { ok: false, why: 'bad' };
        const away = (a.away || []).filter((i) => d.iids.includes(i));
        const keep = d.iids.filter((i) => !away.includes(i));
        const lib = s.players[pid].library;
        lib.splice(0, d.iids.length);
        if (d.op === 'scry') { lib.unshift(...keep); for (const i of away) lib.push(i); }
        else { lib.unshift(...keep); for (const i of away) { s.objects[i].zone = 'graveyard'; s.players[pid].graveyard.push(i); } }
        this.log(s, d.op, { pid, n: d.iids.length, away: away.length });
        s.decision = null;
        const r = d.rest;
        if (r.effects.length) this.applyEffects(s, r.effects, r.targets, pid, r.source, r.x);
        if (!s.decision) this.sba(s);
        return { ok: true };
      }
      case 'manualResolve': {
        if (a.type === 'manual') return this.manual(s, pid, a, true);
        if (a.type !== 'done') return { ok: false, why: 'bad' };
        s.decision = null;
        this.sba(s);
        s.priority = s.active; s.passes = 0;
        return { ok: true };
      }
      default: return { ok: false, why: 'bad' };
    }
  }

  /** Comandi rapidi per gli effetti non automatizzati. Fuori da una risoluzione manuale servono per le abilità
   * attivate non automatizzate: tutto finisce nel registro, visibile all'avversario. */
  manual(s, pid, a, inResolve = false) {
    const t = a.target;
    switch (a.op) {
      case 'damage': this.dealDamage(s, null, t, a.n | 0); break;
      case 'life': s.players[t?.player ?? pid].life += a.n | 0; break;
      case 'draw': this.draw(s, pid, a.n | 0 || 1); break;
      case 'destroy': if (t?.iid && s.objects[t.iid]?.zone === 'battlefield') this.move(s, t.iid, 'graveyard'); break;
      case 'exile': if (t?.iid && s.objects[t.iid]?.zone === 'battlefield') this.move(s, t.iid, 'exile'); break;
      case 'bounce': if (t?.iid && s.objects[t.iid]?.zone === 'battlefield') this.move(s, t.iid, 'hand'); break;
      case 'counter+': if (t?.iid) s.objects[t.iid].counters++; break;
      case 'counter-': if (t?.iid) s.objects[t.iid].counters--; break;
      case 'tap': if (t?.iid && s.objects[t.iid].controller === pid) s.objects[t.iid].tapped = !s.objects[t.iid].tapped; break;
      case 'ability': if (t?.iid && s.objects[t.iid].controller === pid) { this.log(s, 'manualAbility', { pid, cid: s.objects[t.iid].cid }); if (a.tap) s.objects[t.iid].tapped = true; } break;
      default: return { ok: false, why: 'bad' };
    }
    this.log(s, 'manual', { pid, op: a.op, n: a.n, target: t });
    if (!inResolve) this.sba(s);
    return { ok: true };
  }

  /** Vista per un giocatore: la mano e il grimorio dell'avversario sono nascosti. */
  view(s, pid) {
    const v = JSON.parse(JSON.stringify(s));
    const opp = other(pid);
    const seen = new Set(s.decision?.kind === 'scry' && s.decision.player === pid ? s.decision.iids : []);
    for (const iid of [...v.players[opp].hand, ...v.players[opp].library, ...v.players[pid].library]) if (!seen.has(iid)) v.objects[iid] = { iid, hidden: true, owner: v.objects[iid].owner, zone: v.objects[iid].zone };
    if (v.decision?.kind === 'scry' && v.decision.player !== pid) v.decision.iids = v.decision.iids.map(() => null);
    return v;
  }
}
