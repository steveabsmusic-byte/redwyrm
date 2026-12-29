// Motore di gioco da 2 a 4 giocatori (Commander multigiocatore: tutti contro tutti, si attacca chi si vuole, 903.2) con regole applicate automaticamente.
// Stato serializzabile (JSON) così la stessa partita può viaggiare in rete.
import { compileCard, tokenCard, viewOf } from './compile.js';

export const STEPS = ['untap', 'upkeep', 'draw', 'main1', 'combat_begin', 'attackers', 'blockers', 'damage_first', 'damage', 'combat_end', 'main2', 'end', 'cleanup'];
const NO_PRIORITY = new Set(['untap', 'cleanup']);
// pedina Servo di Fabbricare (702.123a): 1/1 incolore, artefatto creatura
const SERVO = { p: 1, t: 1, colors: [], subtypes: 'Servo', kws: [], artifact: true, tapped: false };
const COLORS = ['W', 'U', 'B', 'R', 'G', 'C'];
const emptyPool = () => ({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });

// ----------------------------------------------------------------- utilità
const rnd = (n) => {
  if (globalThis.crypto?.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
  return Math.floor(Math.random() * n);
};
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const signed = (v, x) => parseInt(String(v).replace('X', x ?? 0), 10) || 0;

// Creatura a faccia in giù (708): 2/2 senza nome, testo né colore. Travestimento: con Ward {2}.
const FACE_DOWN = { id: 'facedown', n: 'Faccia in giù', tl: 'Creature', p: '2', t: '2', ot: '', mc: '', c: [] };
const FACE_DOWN_DISGUISE = { id: 'facedown-disguise', n: 'Faccia in giù', tl: 'Creature', p: '2', t: '2', ot: 'Ward {2}', mc: '', c: [] };
export class Rules {
  /** @param db { byId: Map } database carte */
  constructor(db) { this.db = db; }

  // ------------------------------------------------------------- creazione
  newGame({ decks, names = ['Giocatore 1', 'Giocatore 2'], format = 'commander', first = rnd(names.length) }) {
    const commander = ['commander', 'brawl', 'standardbrawl', 'paupercommander', 'oathbreaker'].includes(format);
    const s = {
      format, commander, objects: {}, nextId: 1, stack: [], battlefield: [], log: [], trigQueue: [],
      turn: 0, active: first, first, step: 'mulligan', priority: first, passes: 0,
      decision: null, winner: null, combat: null, nextStack: 1, lastLost: 0,
      players: names.map((name, pid) => ({
        pid, name, life: commander ? (format === 'paupercommander' ? 30 : format.includes('brawl') ? 25 : 40) : 20,
        library: [], hand: [], graveyard: [], exile: [], command: [],
        pool: emptyPool(), landsPlayed: 0, drewFromEmpty: false,
        cmdDamage: {}, cmdCasts: {}, mulligans: 0, kept: false, lost: false, identity: [], turnsTaken: 0,
      })),
    };
    decks.forEach((deck, pid) => {
      for (const [cid, q] of Object.entries(deck.cards)) for (let i = 0; i < q; i++) if (this.db.byId.has(cid)) s.players[pid].library.push(this.mk(s, cid, pid, 'library'));
      for (const cid of deck.commander || []) if (this.db.byId.has(cid)) s.players[pid].command.push(this.mk(s, cid, pid, 'command', { isCommander: true }));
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
  log(s, type, data = {}) { s.log.push({ type, turn: s.turn, ...data }); if (s.log.length > 400) s.log.shift(); }

  // ------------------------------------------------------------- giocatori (anche più di due)
  /** Partita a più giocatori (800.1): più di due all'inizio. */
  multi(s) { return s.players.length > 2; }
  /** Avversari ancora in partita. */
  opps(s, pid) { return s.players.filter((p) => p.pid !== pid && !p.lost).map((p) => p.pid); }
  /** Il prossimo giocatore in partita nell'ordine di turno dopo pid (800.4a, 800.4h). */
  nextAlive(s, pid) {
    const n = s.players.length;
    for (let k = 1; k <= n; k++) { const q = (pid + k) % n; if (!s.players[q].lost) return q; }
    return pid;
  }
  /** Ordine APNAP (101.4): dal giocatore attivo in poi, nell'ordine di turno, solo chi è in partita. */
  apnap(s) {
    const n = s.players.length;
    const out = [];
    for (let k = 0; k < n; k++) { const q = (s.active + k) % n; if (!s.players[q].lost) out.push(q); }
    return out;
  }
  /** Chi riceve la priorità per primo: il giocatore attivo, o se ha lasciato la partita il prossimo in ordine di turno (800.4j). */
  firstPrio(s) { return s.players[s.active]?.lost ? this.nextAlive(s, s.active) : s.active; }
  aliveCount(s) { return s.players.filter((p) => !p.lost).length; }
  /** Il giocatore attaccato da una creatura (il controllore del planeswalker attaccato, 802.2a). */
  defenderOf(s, att) {
    const tg = s.combat?.targets?.[att];
    if (!tg) return null;
    if (tg.player != null) return tg.player;
    const po = s.objects[tg.iid];
    return po ? po.controller : null;
  }
  /** 800.4a: chi perde lascia la partita; se la partita continua, i suoi oggetti la lasciano con lui. */
  leaveGame(s, pid) {
    const p = s.players[pid];
    if (p.left) return;
    p.left = true;
    if (this.aliveCount(s) < 2) return; // la partita finisce: niente da sistemare
    if (s.step === 'mulligan') { // ha lasciato prima di cominciare: tocca al prossimo che deve ancora decidere
      p.kept = true;
      for (const z of ['hand', 'library', 'command']) { for (const iid of p[z]) s.objects[iid].zone = 'gone'; p[z] = []; }
      if (s.decision?.player === pid) { s.decision = null; this.afterMulligans(s); }
      return;
    }
    // gli effetti che gli davano il controllo di qualcosa finiscono
    for (const iid of s.battlefield) {
      const o = s.objects[iid];
      if (o.controller === pid && o.owner !== pid && o.stolen) { o.controller = o.owner; o.mods = o.mods.filter((m) => m.controlBack == null); }
      if (o.controller !== pid) for (const m of o.mods) if (m.controlBack === pid) m.controlBack = o.owner;
    }
    // gli oggetti che possiede lasciano la partita; quelli che controlla ancora vengono esiliati
    const gone = (iid) => {
      const o = s.objects[iid];
      for (const a of s.battlefield) if (s.objects[a].attachedTo === iid) s.objects[a].attachedTo = null;
      const bi = s.battlefield.indexOf(iid);
      if (bi >= 0) s.battlefield.splice(bi, 1);
      if (o.token) { delete s.objects[iid]; return; }
      Object.assign(o, { zone: 'gone', attacking: false, blocking: null, attachedTo: null });
    };
    for (const iid of [...s.battlefield]) if (s.objects[iid].owner === pid) gone(iid);
    for (const z of ['hand', 'library', 'graveyard', 'exile', 'command']) { for (const iid of p[z]) s.objects[iid].zone = 'gone'; p[z] = []; }
    for (const iid of [...s.battlefield]) if (s.objects[iid].controller === pid) this.move(s, iid, 'exile');
    // in pila: le sue magie (carte sue) se ne vanno, le sue abilità smettono di esistere
    s.stack = s.stack.filter((it) => {
      if (it.controller !== pid) return true;
      if (it.kind === 'spell' && s.objects[it.iid]?.owner !== pid) { s.objects[it.iid].zone = 'temp'; this.toOwnerZone(s, it.iid, 'exile'); }
      else if (it.kind === 'spell') s.objects[it.iid].zone = 'gone';
      return false;
    });
    s.trigQueue = s.trigQueue.filter((q) => q.controller !== pid); // 800.4d
    if (s.delayed) s.delayed = s.delayed.filter((d) => d.controller !== pid);
    // monarca (726.4): passa al giocatore attivo, o al prossimo in ordine di turno
    if (s.monarch === pid) s.monarch = s.active !== pid && !s.players[s.active].lost ? s.active : this.nextAlive(s, s.active === pid ? pid : s.active);
    // combattimento: le sue creature sono uscite; il danno a lui non si assegna (800.4e)
    if (s.combat) {
      s.combat.attackers = s.combat.attackers.filter((a) => s.objects[a]?.zone === 'battlefield');
      for (const k of Object.keys(s.combat.blocks)) { s.combat.blocks[k] = s.combat.blocks[k].filter((b) => s.objects[b]?.zone === 'battlefield'); if (!s.objects[k] || s.objects[k].zone !== 'battlefield') delete s.combat.blocks[k]; }
      if (s.combat.blockQueue) s.combat.blockQueue = s.combat.blockQueue.filter((q) => q !== pid);
    }
    // le sue decisioni in sospeso: le scelte non si fanno, i costi non si pagano (800.4f)
    if (s.pendingDecisions) s.pendingDecisions = s.pendingDecisions.filter((d) => d.player !== pid);
    if (s.decision?.player === pid) {
      const d = s.decision;
      s.decision = null;
      if (d.kind === 'declareBlockers') this.nextBlocker(s);
      else if (d.kind === 'declareAttackers') { s.combat = null; s.step = 'combat_end'; this.enterStep(s); }
      else if (d.kind === 'sacrifice' && d.pending?.length) { const nx = d.pending[0]; s.decision = { ...d, player: nx.pid, n: nx.n, what: nx.what, pending: d.pending.slice(1) }; }
      else {
        // 800.4f: i costi che avrebbe pagato (o scelto di pagare) non si pagano; le altre scelte non si fanno
        const no = { payOrElse: { type: 'payOrCounter', pay: false }, payOrCounter: { type: 'payOrCounter', pay: false }, mayCost: { type: 'mayCost', yes: false }, may: { type: 'may', yes: false }, shock: { type: 'shock', pay: false } }[d.kind];
        s.decision = d;
        if (no) this.decide(s, pid, no);
        else { this.closeDecision(s); if (d.rest) this.continueRest(s, d.rest); }
      }
    }
    // il giro di priorità ricomincia (un suo passaggio non vale più): chi aveva la priorità la tiene, se era lui passa al prossimo
    if (s.priority === pid) s.priority = this.nextAlive(s, pid);
    s.passes = 0;
    // se non resta nessun attaccante, nessuno deve più dichiarare bloccanti
    if (s.combat && !s.combat.attackers.length && (s.decision?.kind === 'declareBlockers' || s.combat.blockQueue?.length)) {
      s.combat.blockQueue = [];
      if (s.decision?.kind === 'declareBlockers') { s.decision = null; this.nextBlocker(s); }
    }
    p.cleared = true;
    this.log(s, 'leaves', { pid });
  }

  // ------------------------------------------------------------- caratteristiche
  card(s, iid) {
    const o = s.objects[iid];
    if (o?.token) return o.token;
    if (o?.faceDown) return o.faceDown === 'disguise' ? FACE_DOWN_DISGUISE : FACE_DOWN;
    const c = this.db.byId.get(o?.cid);
    if (o?.face === 1 && c?.faces?.[1]) return this.backFace(c);
    return c;
  }
  /** Il retro di una carta bifronte come carta a sé (per giocarlo, es. la terra di una MDFC). */
  backFace(c) {
    this._faces ||= new Map();
    if (!this._faces.has(c.id)) {
      const f = c.faces[1];
      this._faces.set(c.id, { id: `${c.id}#1`, n: f.n, mc: f.mc || '', tl: f.tl || '', ot: f.ot || '', p: f.p, t: f.t, l: f.l, c: c.c, ci: c.ci, img: f.img ? { n: f.img } : c.img, lay: 'normal' });
    }
    return this._faces.get(c.id);
  }
  info(s, iid) {
    const inf = compileCard(this.card(s, iid));
    const v = viewOf(inf, s.objects[iid]); // Classi (717.2a) e livellatrici (711.2): solo le abilità del livello raggiunto
    if (!v?.hasMaxSpeed) return v;
    // "Max speed —" (702.178a): le abilità valgono solo con velocità 4. Le attivate restano nella lista (gli indici non cambiano)
    // e canActivate le blocca; innescate, statiche e di mana si tolgono dalla vista.
    const o = s.objects[iid];
    if (this.maxSpeed(s, o?.controller ?? o?.owner)) return v;
    if (!v._noMax) { const ok = (x) => !x.maxSpeed; v._noMax = { ...v, triggers: v.triggers.filter(ok), statics: v.statics.filter(ok), mana: v.mana.filter(ok) }; }
    return v._noMax;
  }
  /** Scartare (701.9a): dalla mano al cimitero; "Whenever you discard a card" si innesca per ogni carta (ruling di Liliana's Caress). */
  discardCard(s, iid) {
    const o = s.objects[iid];
    if (!o || o.zone !== 'hand') return;
    const pid = o.owner;
    this.move(s, iid, 'graveyard');
    this.fire(s, 'discard', { pid, iid });
  }
  typeLine(s, iid) { const c = this.card(s, iid); return (c?.tl || '').split(' // ')[0]; }
  /** Il tipo tiene conto degli effetti che lo cambiano (es. gli Dei sotto la soglia di devozione). */
  is(s, iid, type) {
    if (type === 'Creature' && s.objects[iid]?.zone === 'battlefield' && s.objects[iid].mods?.some((m) => m.animated)) return true;
    // carte stazione (722.2b): creatura, oltre ai suoi tipi, da N segnalini carica in su
    if (type === 'Creature' && s.objects[iid]?.zone === 'battlefield' && ((s.objects[iid].named || {}).charge || 0) >= (this.info(s, iid).stationPT ?? Infinity)) return true;
    if (!new RegExp(`\\b${type}\\b`).test(this.typeLine(s, iid))) return false;
    if (type === 'Creature' && s.objects[iid]?.zone === 'battlefield') {
      for (const st of this.info(s, iid).statics) if (st.kind === 'devotionGod' && this.devotion(s, s.objects[iid].controller, st.colors) < st.n) return false;
    }
    return true;
  }
  /** Devozione (700.5): simboli di mana dei colori indicati nei costi dei permanenti che controlli. */
  devotion(s, pid, colors) {
    let n = 0;
    for (const iid of s.battlefield) {
      const o = s.objects[iid];
      if (o.controller !== pid || o.token) continue;
      const mc = (this.card(s, iid)?.mc || '').split(' // ')[0];
      for (const m of mc.matchAll(/\{([^}]+)\}/g)) if (colors.some((c) => m[1].includes(c))) n++;
    }
    return n;
  }
  /** Quanti permanenti di un tipo ("artifact", "other creature", "basic land", "Elf"...) controlla pid. */
  countType(s, pid, type, except = null) {
    let t = String(type).trim();
    let other = false;
    if (/^other /i.test(t)) { other = true; t = t.slice(6); }
    return s.battlefield.filter((i) => s.objects[i].controller === pid && !(other && i === except) && this.matchesWord(s, i, t)).length;
  }
  /** Una parola di tipo/sottotipo/colore ("artifact", "basic land", "noncreature", "Dragon", "red") vale per l'oggetto? */
  matchesWord(s, iid, word) {
    const w = String(word).trim().toLowerCase();
    if (!w || w === 'any' || w === 'permanent' || w === 'spell') return true;
    if (w.startsWith('non')) return !this.matchesWord(s, iid, w.replace(/^non-?/, ''));
    const colors = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
    const c = this.card(s, iid);
    if (colors[w]) return (c?.c || []).includes(colors[w]);
    if (w === 'multicolored') return (c?.c || []).length > 1;
    if (w === 'colorless') return !(c?.c || []).length;
    if (w === 'historic') return this.matchesWord(s, iid, 'artifact') || this.matchesWord(s, iid, 'legendary') || this.matchesWord(s, iid, 'saga');
    if (w === 'basic land') return this.is(s, iid, 'Basic') && this.is(s, iid, 'Land');
    const cap = w.charAt(0).toUpperCase() + w.slice(1);
    if (['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Instant', 'Sorcery', 'Battle'].includes(cap)) return this.is(s, iid, cap);
    if (new RegExp(`\\b${cap}\\b`).test(this.typeLine(s, iid))) return true;
    return cap !== 'Legendary' && this.is(s, iid, 'Creature') && this.info(s, iid).keywords.has('changeling');
  }
  /** Filtro di una riduzione di costo ("instant and sorcery", "noncreature", "artifact", "dragon"). */
  spellMatches(s, iid, filter) {
    const f = String(filter || 'any').toLowerCase().replace(/ spells?$/, '');
    if (f === 'any') return true;
    if (/ (and|or) /.test(f)) return f.split(/,? (?:and|or) |, /).some((w) => this.matchesWord(s, iid, w));
    return f.split(/,\s*| /).filter(Boolean).every((w) => this.matchesWord(s, iid, w));
  }
  /** Forza/costituzione e abilità che dipendono da conteggi (Construct, metalcraft, "uguale al numero di..."). */
  dyn(s, iid) {
    const res = { base: null, baseT: null, p: 0, t: 0, kws: [] };
    const o = s.objects[iid];
    if (!o || o.zone !== 'battlefield') return res;
    const inf0 = this.info(s, iid);
    // livellatrici (711.2a/b, 711.5): forza e costituzione base della fascia raggiunta; sotto la prima fascia quelle stampate in alto
    if (inf0.levelPT) { const lv = o.levelCtr || 0; const b = inf0.levelPT.find((x) => lv >= x.min && (x.max == null || lv <= x.max)); if (b) { res.base = b.p; res.baseT = b.t; } }
    for (const st of inf0.statics) {
      if (st.kind === 'kwStatic') { if (!st.yourTurn || s.active === o.controller) res.kws.push(...st.kws); continue; }
      if (st.kind === 'selfPT') {
        const n = st.count.hand ? s.players[o.controller].hand.length : this.countType(s, o.controller, `${st.count.other ? 'other ' : ''}${st.count.type}`, iid);
        res.base = n; if (!st.powerOnly) res.baseT = n;
      } else if (st.kind === 'selfPump') {
        if (st.per) { const n = this.countType(s, o.controller, st.per, iid); res.p += st.p * n; res.t += st.t * n; }
        else if (st.cond && (st.cond.blessing ? !!s.players[o.controller]?.blessing : st.cond.gy ? s.players[o.controller].graveyard.length >= st.cond.gy : this.countType(s, o.controller, st.cond.type) >= st.cond.min)) { res.p += st.p; res.t += st.t; if (st.kw) res.kws.push(st.kw); if (st.kw2) res.kws.push(st.kw2); }
      }
    }
    return res;
  }
  /** Contributi statici di altri permanenti: anthem, Aure, Equipaggiamenti. */
  contrib(s, iid) {
    const res = { p: 0, t: 0, kws: new Set() };
    const o = s.objects[iid];
    if (!o || o.zone !== 'battlefield') return res;
    let isCre = null;
    for (const src of s.battlefield) {
      const so = s.objects[src];
      const statics = this.info(s, src).statics;
      if (!statics.length) continue;
      for (const st of statics) {
        let ok = false;
        if (st.kind === 'anthem') {
          if (so.controller !== o.controller || (st.others && src === iid)) continue;
          if (isCre === null) isCre = this.is(s, iid, 'Creature');
          ok = isCre;
          if (ok && st.chosenType) ok = !!so.chosenType && this.matchesWord(s, iid, so.chosenType);
          if (ok && st.subtype) ok = new RegExp(`\\b${st.subtype}\\b`).test(this.typeLine(s, iid).split('—')[1] || '') || this.info(s, iid).keywords.has('changeling');
          if (ok && st.color) ok = (this.card(s, iid)?.c || []).includes(st.color);
        } else if (st.kind === 'attached') ok = so.attachedTo === iid;
        if (!ok) continue;
        res.p += st.p; res.t += st.t;
        for (const k of st.kws) res.kws.add(k);
      }
    }
    return res;
  }
  kw(s, iid, k) {
    const o = s.objects[iid];
    if (!o) return false;
    return this.info(s, iid).keywords.has(k) || (o.kwCounters || []).includes(k) || o.mods.some((m) => m.kw === k || m.kw2 === k) || this.contrib(s, iid).kws.has(k) || this.dyn(s, iid).kws.includes(k);
  }
  power(s, iid) { const c = this.card(s, iid); const o = s.objects[iid]; if (!o || !c) return 0; const d = this.dyn(s, iid); return (d.base ?? (Number.parseInt(c.p, 10) || 0)) + d.p + o.counters + o.mods.reduce((a, m) => a + (m.p || 0), 0) + this.contrib(s, iid).p; }
  toughness(s, iid) { const c = this.card(s, iid); const o = s.objects[iid]; if (!o || !c) return 0; const d = this.dyn(s, iid); return (d.baseT ?? (Number.parseInt(c.t, 10) || 0)) + d.t + o.counters + o.mods.reduce((a, m) => a + (m.t || 0), 0) + this.contrib(s, iid).t; }
  creatures(s, pid) { return s.battlefield.filter((i) => s.objects[i].controller === pid && this.is(s, i, 'Creature')); }
  value(s, n, x, ctx, pid) {
    if (n == null) return 0;
    if (typeof n === 'number') return n;
    if (n === 'X') return x || 0;
    if (n.devotion) return this.devotion(s, pid, n.devotion);
    if (n.count) return s.battlefield.filter((i) => s.objects[i].controller === pid && this.is(s, i, n.count)).length;
    if (n.lost) return s.lastLost || 0;
    return 0;
  }

  // ------------------------------------------------------------- zone
  zoneArr(s, o) { return o.zone === 'battlefield' ? s.battlefield : o.zone === 'stack' || o.zone === 'temp' ? [] : s.players[o.owner][o.zone]; }
  move(s, iid, zone, { top = true } = {}) {
    const o = s.objects[iid];
    if (!o) return;
    // Dissotterrare (702.84): se lascerebbe il campo, viene esiliata invece
    if (o.zone === 'battlefield' && o.unearthed && zone !== 'exile') zone = 'exile';
    const wasBattlefield = o.zone === 'battlefield';
    o.prevZone = o.zone;
    const wasCreature = wasBattlefield && this.is(s, iid, 'Creature');
    const controller = o.controller;
    // forza com'era l'ultima volta sul campo (ruling di Legion Warboss: Mentore usa questa se la creatura se n'è andata)
    if (wasBattlefield && wasCreature) (s.lkiPower ||= {})[iid] = this.power(s, iid);
    // inneschi "quando muore / lascia il campo": guardano indietro (603.10)
    if (wasBattlefield) {
      for (const tr of this.info(s, iid).triggers) {
        if ((tr.ev === 'dies' && zone === 'graveyard' && wasCreature) || (tr.ev === 'toGy' && zone === 'graveyard') || tr.ev === 'leaves') this.queue(s, iid, tr, controller, { eventIid: iid, lki: { counters: o.counters, zcAfter: (o.zc || 0) + 1 } });
      }
      if (zone === 'graveyard' && wasCreature) {
        // "When enchanted/equipped creature dies": l'Aura è ancora sul campo in questo momento (cadrà con le azioni di stato)
        for (const a of s.battlefield) {
          const ao = s.objects[a];
          if (ao.attachedTo !== iid) continue;
          for (const tr of this.info(s, a).triggers) if (tr.ev === 'attachedDies') this.queue(s, a, tr, ao.controller, { eventIid: iid, lki: { zcAfter: (ao.zc || 0) + 1 } });
        }
        if (s.diedTurn !== s.turn) { s.diedTurn = s.turn; s.diedN = 0; }
        s.diedN++; // creature morte in questo turno (riduzioni di costo "if a creature died this turn")
        if (!s.diesFired?.has(iid)) this.fire(s, 'creatureDies', { iid, pid: controller, token: !!o.token });
      }
    }
    const from = this.zoneArr(s, o);
    const i = from.indexOf(iid);
    if (i >= 0) from.splice(i, 1);
    if (wasBattlefield) for (const a of s.battlefield) if (s.objects[a].attachedTo === iid) s.objects[a].attachedTo = null; // l'Aura cadrà con le azioni di stato
    if (wasBattlefield && o.linked?.length) { // "finché ~ lascia il campo": tornano le carte esiliate
      const back = o.linked.filter((x) => s.objects[x]?.zone === 'exile');
      o.linked = [];
      for (const x of back) { this.move(s, x, 'battlefield'); this.enter(s, x, s.objects[x].owner); }
    }
    // 506.4: un permanente che lascia il campo viene rimosso dal combattimento (una pedina attaccante non resta tra gli attaccanti)
    if (wasBattlefield && s.combat?.attackers?.includes(iid)) s.combat.attackers = s.combat.attackers.filter((x) => x !== iid);
    if (wasBattlefield && o.token) { delete s.objects[iid]; return; } // le pedine smettono di esistere
    // il comandante può tornare nella zona di comando invece di cimitero/esilio/mano/grimorio (regola 903.9)
    if (o.isCommander && ['graveyard', 'exile', 'hand', 'library'].includes(zone)) zone = 'command';
    o.diedCounters = wasBattlefield ? o.counters : 0;
    if (zone !== 'stack') o.faceDown = false;
    o.evoked = false;
    o.zc = (o.zc || 0) + 1; // nuovo oggetto a ogni cambio di zona (400.7)
    Object.assign(o, { age: 0, echoDue: false, unearthed: false, prevent: null, time: 0, fade: 0, classLevel: 0, levelCtr: 0, named: {}, renowned: false, saddled: 0, dashed: false, stolen: false, plotted: null, foretold: null, keepTapped: false, poweredUp: false, enteredTurn: null }); // "sellata" finisce se lascia il campo (702.171b)
    Object.assign(o, { zone, tapped: false, damage: 0, counters: 0, regen: 0, lore: 0, monstrous: false, kicked: false, loyalty: 0, mods: [], attacking: false, blocking: null, deathtouched: false, attachedTo: null, controller: o.owner, used: {}, kwCounters: [], face: zone === 'battlefield' ? o.face : 0, chosenColor: null });
    if (zone === 'battlefield') { s.battlefield.push(iid); o.sick = true; }
    else { const arr = s.players[o.owner][zone]; if (top) arr.push(iid); else arr.unshift(iid); }
  }
  /**
   * Più permanenti che lasciano il campo nello stesso momento (distruzioni di massa, azioni di stato 704.3).
   * 603.10a: gli inneschi "muore" guardano indietro nel tempo, quindi ogni permanente che se ne va insieme agli altri
   * vede anche le loro morti (ruling di Zulaport Cutthroat): gli eventi "creatureDies" si generano prima di spostarli.
   */
  moveGroup(s, iids, zone) {
    const list = iids.filter((i) => s.objects[i]?.zone === 'battlefield');
    if (list.length < 2 || zone !== 'graveyard') { for (const i of list) this.move(s, i, zone); return; }
    const dying = list.filter((i) => this.is(s, i, 'Creature') && !s.objects[i].unearthed);
    s.diesFired = new Set(dying);
    for (const i of dying) this.fire(s, 'creatureDies', { iid: i, pid: s.objects[i].controller, token: !!s.objects[i].token });
    try { for (const i of list) if (s.objects[i]?.zone === 'battlefield') this.move(s, i, zone); } finally { s.diesFired = null; }
  }
  draw(s, pid, n = 1) {
    const p = s.players[pid];
    for (let i = 0; i < n; i++) {
      const iid = p.library.shift();
      if (!iid) { p.drewFromEmpty = true; return; }
      s.objects[iid].zone = 'hand';
      p.hand.push(iid);
      if (s.turn > 0) {
        if (p.drawTurn !== s.turn) { p.drawTurn = s.turn; p.drawN = 0; }
        p.drawN++;
        this.fire(s, 'drawCard', { pid, n: p.drawN });
      }
    }
  }
  gainLife(s, pid, n) {
    if (n <= 0) return;
    s.players[pid].life += n;
    const gp = s.players[pid];
    if (gp.gainTurn !== s.turn) { gp.gainTurn = s.turn; gp.gainN = 0; }
    gp.gainN += n; // vita guadagnata in questo turno
    this.fire(s, 'gainLife', { pid });
  }

  // ------------------------------------------------------------- mulligan (Londra; primo gratuito in Brawl, 103.5c)
  /**
   * Perdere punti vita: effetti, danno (119.2) e pagamento di vita (119.4) passano tutti da qui.
   * Velocità (702.179d): "Whenever one or more opponents lose life during your turn, if your speed is less than 4,
   * your speed increases by 1. This ability triggers only once each turn." (abilità innescata del giocatore di turno)
   */
  loseLife(s, pid, n) {
    if (!(n > 0)) return;
    s.players[pid].life -= n;
    const a = s.active;
    const ap = s.players[a];
    if (pid === a || !ap || ap.lost || !(ap.speed >= 1) || ap.speed >= 4 || ap.speedTrig === s.turn) return;
    ap.speedTrig = s.turn;
    s.trigQueue.push({ source: null, cid: null, tokenName: 'Start your engines!', speed: true, controller: a, trig: { ev: 'speed', effects: [{ op: 'speedUp' }], text: 'Start your engines!' } });
  }
  /** "You may look at the top card of your library any time" (Bolas's Citadel e simili): un permanente che lo controlla. */
  lookTop(s, pid) { return s.battlefield.some((i) => s.objects[i].controller === pid && this.info(s, i).statics.some((st) => st.kind === 'lookTop')); }
  /** Velocità massima (702.178a, 702.179e): la velocità del giocatore è 4. */
  maxSpeed(s, pid) { return (s.players[pid]?.speed || 0) >= 4; }
  doMulligan(s, pid) {
    const p = s.players[pid];
    for (const iid of p.hand) { s.objects[iid].zone = 'library'; p.library.push(iid); }
    p.hand = [];
    shuffle(p.library);
    p.mulligans++;
    this.draw(s, pid, 7);
  }
  // 800.6: nelle partite a più giocatori il primo mulligan non conta; 103.5c: lo stesso in ogni partita Brawl
  toBottomCount(s, pid) { const p = s.players[pid]; return Math.max(0, p.mulligans - (this.multi(s) || /brawl/.test(s.format) ? 1 : 0)); }

  // ------------------------------------------------------------- mana
  canTap(s, iid) {
    const o = s.objects[iid];
    return !o.tapped && !(this.is(s, iid, 'Creature') && o.sick && !this.kw(s, iid, 'haste'));
  }
  /** Fonti di mana disponibili: terre e permanenti con abilità di mana {T} senza altri costi. */
  sources(s, pid) {
    const rules = this.tapOtherRules(s, pid);
    return s.battlefield.filter((i) => s.objects[i].controller === pid && ((this.info(s, i).mana.length && this.canTap(s, i)) || (!s.objects[i].tapped && rules.some((r) => this.spellMatches(s, i, r.type)))));
  }
  /** Abilità di mana "tappa un tuo X: aggiungi..." dei permanenti di pid (es. Urza, Lord High Artificer). */
  tapOtherRules(s, pid) {
    const out = [];
    for (const i of s.battlefield) if (s.objects[i].controller === pid) for (const r of this.info(s, i).manaTapOther || []) out.push({ ...r, from: i });
    return out;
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
  manaOptions(s, iid, pid) {
    const out = [];
    for (const r of this.tapOtherRules(s, pid)) {
      if (s.objects[iid].tapped || !this.spellMatches(s, iid, r.type)) continue;
      if (r.produce) out.push({ mana: r.produce, pain: 0 }); else for (const c of r.choice) out.push({ mana: [c], pain: 0 });
    }
    if (!this.canTap(s, iid)) return out;
    for (const m of this.info(s, iid).mana) {
      const pain = m.pain || 0;
      const og = m.oppGain ? { oppGain: m.oppGain } : {}; // effetto in più dell'abilità di mana ("Each opponent gains 1 life")
      if (m.produce) out.push({ mana: m.produce, pain, ...og });
      else if (m.choice) for (const c of m.choice) out.push({ mana: Array(m.n || 1).fill(c), pain, ...og });
      else if (m.identity) for (const c of s.players[pid].identity || []) out.push({ mana: [c], pain }); // 903.4f: senza comandante non produce mana
      else if (m.chosen && s.objects[iid].chosenColor) out.push({ mana: [s.objects[iid].chosenColor], pain });
      else if (m.landColors) {
        const cols = new Set();
        for (const i of s.battlefield) {
          const ob = s.objects[i];
          if (i === iid || !this.is(s, i, 'Land') || (m.landColors === 'opp' ? ob.controller === pid : ob.controller !== pid)) continue;
          for (const c of this.card(s, i)?.pm || []) cols.add(c);
        }
        for (const c of cols) out.push({ mana: [c], pain });
      }
    }
    return out.sort((a, b) => a.pain - b.pain || (a.oppGain ? 1 : 0) - (b.oppGain ? 1 : 0));
  }
  /** Prova a pagare: prima la riserva di mana, poi tappa fonti. Ritorna il piano o null. */
  planPayment(s, pid, mc, x = 0, extraGeneric = 0, exclude = null, spell = null) {
    const need = this.parseCost(mc);
    need.generic = Math.max(0, need.generic + need.x * x + extraGeneric); // le riduzioni toccano solo il generico (601.2f)
    const pool = { ...s.players[pid].pool };
    const srcs = this.sources(s, pid).filter((i) => i !== exclude).map((i) => ({ iid: i, opts: this.manaOptions(s, i, pid) })).filter((z) => z.opts.length)
      .sort((a, b) => Math.min(...a.opts.map((o) => o.pain + (o.oppGain ? 0.5 : 0))) - Math.min(...b.opts.map((o) => o.pain + (o.oppGain ? 0.5 : 0))) || a.opts.length - b.opts.length);
    // Convoke (702.51) e Improvise (702.126): creature e artefatti stappati aiutano a pagare, dopo le fonti normali
    if (spell != null) {
      const kws = this.info(s, spell).keywords;
      const have = new Set(srcs.map((z) => z.iid));
      for (const i of s.battlefield) {
        const o = s.objects[i];
        if (o.controller !== pid || o.tapped || have.has(i) || i === exclude) continue;
        if (kws.has('convoke') && this.is(s, i, 'Creature')) srcs.push({ iid: i, opts: [...(this.card(s, i)?.c || []).map((c) => ({ mana: [c], pain: 0 })), { mana: ['C'], pain: 0 }], alt: true });
        else if (kws.has('improvise') && this.is(s, i, 'Artifact')) srcs.push({ iid: i, opts: [{ mana: ['C'], pain: 0 }], alt: true });
      }
    }
    const reqs = [];
    for (const c of COLORS) for (let k = 0; k < need[c]; k++) reqs.push([c]);
    for (const [a, b] of need.hybrid) reqs.push(b === 'two' ? [a, '2'] : [a, b]);
    for (let k = 0; k < need.generic; k++) reqs.push(['*']);
    const left = [];
    for (const r of reqs) {
      const c = r.find((z) => (z === '*' ? COLORS.some((k) => pool[k] > 0) : pool[z] > 0));
      if (c) { const k = c === '*' ? COLORS.find((z) => pool[z] > 0) : c; pool[k]--; } else left.push(r);
    }
    left.sort((a, b) => (a[0] === '*') - (b[0] === '*') || a.length - b.length);
    const used = new Set();
    const tap = [];
    const produced = [];
    let steps = 0;
    const solve = (k) => {
      if (++steps > 20000) return false;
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
          used.add(src.iid); tap.push({ iid: src.iid, mana: opt, pain: o.pain, ...(o.oppGain ? { oppGain: o.oppGain } : {}) });
          const rest = opt.filter((_, j) => j !== idx);
          produced.push(...rest);
          if (solve(k + 1)) return true;
          produced.splice(produced.length - rest.length, rest.length);
          used.delete(src.iid); tap.pop();
        }
        if (r[0] === '*') break; // per il generico basta la prima fonte libera (ordinate: prima quelle senza danno)
      }
      return false;
    };
    return solve(0) ? { tap, pool } : null;
  }
  pay(s, pid, plan) {
    const p = s.players[pid];
    p.pool = plan.pool;
    for (const t of plan.tap) {
      s.objects[t.iid].tapped = true;
      // "~ deals N damage to you": è danno della terra (120.3a: il danno a un giocatore gli fa perdere vita), quindi la prevenzione vale
      if (t.pain) { const n = this.dealDamage(s, t.iid, { player: pid }, t.pain); if (n) this.log(s, 'pain', { pid, cid: s.objects[t.iid].cid, n }); }
      // 605.3b: l'abilità di mana si risolve subito, effetto in più compreso
      if (t.oppGain) for (const op of this.opps(s, pid)) this.gainLife(s, op, t.oppGain);
    }
  }
  /** Mana disponibile (fonti stappate + riserva): per mostrarlo al giocatore. */
  manaAvailable(s, pid) {
    return this.sources(s, pid).reduce((a, i) => a + Math.max(1, ...this.manaOptions(s, i, pid).map((o) => o.mana.length)), 0) + Object.values(s.players[pid].pool).reduce((a, b) => a + b, 0);
  }

  // ------------------------------------------------------------- entrata sul campo
  enter(s, iid, controller, { x = 0, escaped = false } = {}) {
    const o = s.objects[iid];
    const info = this.info(s, iid);
    o.controller = controller;
    o.used = {};
    o.enteredTurn = s.turn; // "entered this turn" (Potenziamento, 702.193a)
    // Aura messa sul campo senza essere lanciata (303.4f): chi la controlla sceglie cosa incantare, senza prendere di mira;
    // se non c'è niente di legale resta nella zona da cui veniva (303.4g)
    if (this.is(s, iid, 'Aura') && !o.attachedTo && info.aura && !o.token) {
      const options = s.battlefield.filter((i) => i !== iid && this.validTarget(s, info.aura, { iid: i }, controller, iid, true));
      if (!options.length) {
        const back = ['hand', 'graveyard', 'exile', 'library'].includes(o.prevZone) ? o.prevZone : 'graveyard';
        s.battlefield.splice(s.battlefield.indexOf(iid), 1);
        Object.assign(o, { zone: back, controller: o.owner, tapped: false });
        if (back === 'library') s.players[o.owner].library.unshift(iid); else s.players[o.owner][back].push(iid);
        this.log(s, 'auraStays', { pid: controller, cid: o.cid });
        return;
      }
      o.awaitingAttach = true;
      this.pushDecision(s, { kind: 'auraAttach', player: controller, iid, cid: o.cid, options });
    }
    let tapped = info.entersTapped;
    const u = info.tappedUnless;
    if (u) {
      const lands = s.battlefield.filter((i) => i !== iid && s.objects[i].controller === controller && this.is(s, i, 'Land'));
      if (u.lands === 'min2') tapped = lands.length < 2;
      else if (u.lands === 'max2') tapped = lands.length > 2;
      else if (u.basics) tapped = lands.filter((i) => /\bBasic\b/.test(this.typeLine(s, i))).length < u.basics;
      else if (u.types) tapped = !lands.some((i) => u.types.some((ty) => new RegExp(`\\b${ty}\\b`).test(this.typeLine(s, i))));
      else if (u.legendaryCreature) tapped = !s.battlefield.some((i) => s.objects[i].controller === controller && this.is(s, i, 'Legendary') && this.is(s, i, 'Creature'));
      else if (u.planeswalker) tapped = !s.battlefield.some((i) => i !== iid && s.objects[i].controller === controller && this.is(s, i, 'Planeswalker'));
      else if (u.anyLifeMax != null) tapped = !s.players.some((p) => !p.lost && p.life <= u.anyLifeMax);
      else if (u.oppLands) tapped = s.battlefield.filter((i) => i !== iid && s.objects[i].controller !== controller && !s.players[s.objects[i].controller].lost && this.is(s, i, 'Land')).length < u.oppLands;
    }
    if (info.chooseType) {
      // proposte: i tipi di creatura più presenti tra le carte del giocatore
      const count = new Map();
      for (const i of Object.keys(s.objects)) {
        const ob = s.objects[i];
        if (ob.owner !== controller || ob.token) continue;
        const tl = this.card(s, i)?.tl || '';
        if (!/Creature|Kindred|Tribal/.test(tl)) continue;
        for (const w of (tl.split(' // ')[0].split('—')[1] || '').trim().split(/\s+/).filter(Boolean)) count.set(w, (count.get(w) || 0) + 1);
      }
      const options = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
      if (options.length) this.pushDecision(s, { kind: 'chooseType', player: controller, iid, cid: o.cid, options });
    }
    if (info.chooseColor) this.pushDecision(s, { kind: 'chooseColor', player: controller, iid, cid: o.cid, options: ['W', 'U', 'B', 'R', 'G'].filter((c) => c !== info.chooseColor.except) });
    o.tapped = tapped;
    // segnalini all'entrata: le sostituzioni (Hardened Scales, Doubling Season) valgono anche qui (614.1c)
    if (info.entersCounters) o.counters += this.plusCounters(s, iid, info.entersCounters === 'X' ? x : info.entersCounters);
    // Sete di sangue (702.54): se un avversario ha subito danno in questo turno
    // 702.138c: "escapes with N +1/+1 counters on it", solo se il permanente è fuggito
    if (escaped && info.escapeCounters) o.counters += this.plusCounters(s, iid, info.escapeCounters);
    if (info.bloodthirst && s.players.some((p) => p.pid !== controller && p.damagedTurn === s.turn)) o.counters += this.plusCounters(s, iid, info.bloodthirst);
    // Svanire (702.63a): entra con N segnalini tempo; i raddoppiatori di "counters" generici valgono anche qui (122.6)
    if (info.entersTime) o.time = info.entersTime * this.counterMult(s, controller);
    // Dissolvenza (702.32a): entra con N segnalini dissolvenza (anche qui valgono i raddoppiatori di segnalini generici)
    if (info.entersFade) o.fade = info.entersFade * this.counterMult(s, controller);
    // entra con segnalini con nome (122.6: anche questo è "mettere segnalini", valgono i raddoppiatori)
    for (const en of info.entersNamed || []) o.named = { ...(o.named || {}), [en.kind]: ((o.named || {})[en.kind] || 0) + en.n * this.counterMult(s, controller) };
    if (info.echo) o.echoDue = true; // Eco: va pagata al prossimo mantenimento di chi lo controlla
    if (this.is(s, iid, 'Planeswalker')) o.loyalty = Number.parseInt(this.card(s, iid)?.l, 10) || 0;
    // Scatenare (702.98a): chi lo controlla sceglie mentre entra se metterci un segnalino +1/+1 in più (ruling di Tesak: da qualsiasi zona)
    // Divorare (702.82a): la scelta si fa mentre entra (ruling di Mycoloth); solo creature già sul campo, non se stessa
    if (info.devour && this.is(s, iid, 'Creature')) {
      const options = this.sacrificeOptions(s, controller, { what: 'creature', another: true }, iid);
      if (options.length) this.pushDecision(s, { kind: 'devour', player: controller, iid, cid: o.cid, zc: o.zc || 0, n: info.devour, options });
    }
    if (info.unleash) this.pushDecision(s, { kind: 'unleash', player: controller, iid, cid: o.cid, zc: o.zc || 0 });
    if (info.shock && !tapped) { o.tapped = true; this.pushDecision(s, { kind: 'shock', player: controller, iid, n: info.shock, cid: o.cid }); }
    for (const tr of info.triggers) if (tr.ev === 'etb' || tr.ev === 'etbOrAttack') this.queue(s, iid, tr, controller, { eventIid: iid });
    if (info.chapters) this.addLore(s, iid);
    if (o.evoked) this.queue(s, iid, { ev: 'etb', effects: [{ op: 'sacSelf' }], text: 'Evoke' }, controller, { eventIid: iid });
    if (this.is(s, iid, 'Creature')) this.fire(s, 'creatureEnters', { iid, pid: controller, token: !!o.token });
    if (this.is(s, iid, 'Land')) this.fire(s, 'landfall', { iid, pid: controller });
    this.fire(s, 'permanentEnters', { iid, pid: controller, token: !!o.token });
    this.ascendCheck(s);
  }
  /** Alcune decisioni nascono mentre un'altra è aperta: si mettono in coda. */
  pushDecision(s, d) {
    if (!s.decision) s.decision = d;
    else (s.pendingDecisions ||= []).push(d);
  }
  closeDecision(s) { s.decision = s.pendingDecisions?.length ? s.pendingDecisions.shift() : null; }

  // ------------------------------------------------------------- inneschi
  fire(s, ev, data = {}) {
    for (const iid of [...s.battlefield]) {
      const o = s.objects[iid];
      if (!o || iid === s.devouring) continue;
      const info = this.info(s, iid);
      info.triggers.forEach((tr, k) => {
        if (!this.matches(s, iid, tr, ev, data)) return;
        if (tr.oncePerTurn) { if (o.used?.[`t${k}`] === s.turn) return; o.used = { ...(o.used || {}), [`t${k}`]: s.turn }; }
        if (tr.batch) { const key = `${s.turn}:${s.evSeq || 0}`; if (o.used?.[`b${k}`] === key) return; o.used = { ...(o.used || {}), [`b${k}`]: key }; } // "one or more": un innesco per evento
        this.queue(s, iid, tr, o.controller, { eventIid: data.other ?? data.iid, eventPid: data.pid });
      });
      if (ev === 'cast' && data.pid === o.controller && !data.creature && this.kw(s, iid, 'prowess')) {
        this.queue(s, iid, { ev: 'cast', effects: [{ op: 'pump', p: '+1', t: '+1', self: true }], text: 'Prowess' }, o.controller, {});
      }
    }
  }
  matches(s, iid, tr, ev, d) {
    const o = s.objects[iid];
    const mine = d.pid === o.controller;
    switch (tr.ev) {
      case 'upkeep': case 'endstep': case 'beginCombat': case 'main1': case 'main2': case 'drawStep': case 'endCombat':
        return ev === tr.ev && (!tr.yours || mine) && (!tr.opp || !mine) && (!tr.echo || !!o.echoDue) && (!tr.ifTime || (o.time || 0) > 0)
          && (!tr.attachedCtl || (!!o.attachedTo && s.objects[o.attachedTo]?.controller === d.pid));
      case 'gainLife': case 'youAttack': return ev === tr.ev && mine;
      case 'drawCard': return ev === 'drawCard' && (tr.opp ? !mine : mine) && (!tr.nth || d.n === tr.nth);
      case 'creatureEnters': return ev === 'creatureEnters' && (!tr.yours || mine) && !(tr.other && d.iid === iid) && !(tr.nontoken && d.token)
        && (tr.maxPower == null || this.power(s, d.iid) <= tr.maxPower) && (tr.minPower == null || this.power(s, d.iid) >= tr.minPower);
      case 'creatureAttacks': return ev === 'attacks' && s.objects[d.iid]?.controller === o.controller && !(tr.other && d.iid === iid) && (!tr.alone || s.combat?.attackers.length === 1);
      case 'renowned': return ev === 'renowned' && d.iid === iid;
      case 'untapped': return ev === 'untapped' && d.iid === iid;
      case 'classLevel': return ev === 'classLevel' && d.iid === iid && d.level === tr.level;
      case 'discard': return ev === 'discard' && (tr.opp ? !mine : mine);
      case 'creatureCombatDamage': return ev === 'combatDamagePlayer' && s.objects[d.iid]?.controller === o.controller;
      case 'landfall': return ev === 'landfall' && mine;
      case 'creatureDies': return ev === 'creatureDies' && (!tr.yours || mine) && (!tr.opp || !mine) && !(tr.other && d.iid === iid) && !(tr.nontoken && d.token);
      case 'permanentEnters': return ev === 'permanentEnters' && (!tr.yours || mine) && !(tr.nontoken && d.token)
        && ((tr.orSelf && d.iid === iid) || (!(tr.other && d.iid === iid) && this.matchesWord(s, d.iid, tr.type)));
      case 'dealtDamage': return ev === 'dealtDamage' && d.iid === iid;
      case 'dealsDamagePlayer': return ev === 'dealsDamagePlayer' && d.src === iid && (!tr.opp || d.pid !== o.controller);
      case 'unblocked': return ev === 'unblocked' && d.iid === iid;
      case 'cast': {
        if (!(ev === 'cast' || (ev === 'copySpell' && tr.orCopy)) || !mine) return false;
        if (tr.nth && d.nth !== tr.nth) return false;
        if (tr.targetsSelf && !(d.targets || []).some((t) => t?.iid === iid)) return false;
        if (tr.minMv != null && !((d.mv ?? 0) >= tr.minMv)) return false;
        if (tr.filter === 'noncreature') return !d.creature;
        if (tr.filter === 'creature') return d.creature;
        if (tr.filter === 'instantSorcery') return d.instantSorcery;
        if (tr.filter && tr.filter !== 'any') return d.spell != null && this.spellMatches(s, d.spell, tr.filter);
        return true;
      }
      case 'explores': return ev === 'explores' && mine;
      case 'crime': return ev === 'crime' && mine;
      case 'oppCast': return ev === 'cast' && !mine && !(tr.filter === 'noncreature' && d.creature);
      case 'anyCast': return ev === 'cast' && !(tr.filter === 'noncreature' && d.creature);
      case 'attacks': case 'etbOrAttack': return ev === 'attacks' && (tr.attached ? o.attachedTo === d.iid : d.iid === iid) && (!tr.saddled || o.saddled === s.turn) && (!tr.minAttackers || (s.combat?.attackers.length || 0) >= tr.minAttackers) && (!tr.alone || s.combat?.attackers.length === 1);
      case 'attacksOrBlocks': return (ev === 'attacks' || ev === 'blocks') && d.iid === iid;
      case 'blocks': return ev === 'blocks' && d.iid === iid;
      case 'blocksOrBlocked': return (ev === 'blocks' || ev === 'becomesBlocked') && d.iid === iid;
      case 'becomesBlocked': return ev === 'becomesBlocked' && d.iid === iid;
      case 'blockedByCreature': return ev === 'blockedByCreature' && d.iid === iid;
      case 'blockPair': return (ev === 'blockedByCreature' || ev === 'blocksCreature') && d.iid === iid;
      case 'blocksCreature': return ev === 'blocksCreature' && d.iid === iid; // 509.3b: una volta per ogni attaccante bloccato
      case 'monstrous': return ev === 'monstrous' && d.iid === iid;
      case 'combatDamagePlayer': return ev === 'combatDamagePlayer' && (tr.attached ? o.attachedTo === d.iid : d.iid === iid) && !(tr.ifNotRenowned && o.renowned);
      default: return false;
    }
  }
  queue(s, source, trig, controller, extra = {}) {
    s.trigQueue.push({ source, cid: s.objects[source]?.cid ?? null, tokenName: s.objects[source]?.token?.n, controller, trig, ...extra });
  }
  /** Mette in pila gli inneschi in attesa (prima quelli del giocatore attivo, 603.3b). */
  flushTriggers(s) {
    if (!s.trigQueue.length) return;
    const n = s.players.length;
    const ord = (pid) => (pid - s.active + n) % n; // APNAP (101.4)
    s.trigQueue.sort((a, b) => ord(a.controller) - ord(b.controller));
    while (s.trigQueue.length && !s.decision && s.winner == null) {
      const q = s.trigQueue.shift();
      if (q.trig.modes && q.mode == null) {
        // innesco modale (700.2): il controllore sceglie il modo quando lo mette in pila; contano solo i modi con bersagli validi
        const options = q.trig.modes.map((fx, i) => i).filter((i) => this.targetSpecs(q.trig.modes[i]).every((sp) => sp.optional || this.allTargets(s, sp, q.controller, q.source).length));
        if (!options.length) { this.log(s, 'noTargets', { cid: q.cid }); continue; }
        s.decision = { kind: 'chooseMode', player: q.controller, q, options, texts: q.trig.modeTexts, cid: q.cid, name: q.tokenName };
        break;
      }
      const effects = q.mode != null ? q.trig.modes[q.mode] : q.trig.effects;
      const item = { sid: s.nextStack++, kind: 'ability', source: q.source, cid: q.cid, tokenName: q.tokenName, controller: q.controller, effects, text: q.trig.text, targets: [], eventIid: q.eventIid, eventPid: q.eventPid, lki: q.lki, optional: !!effects?.[0]?.optional, ...(q.speed ? { speed: true } : {}) };
      const specs = this.targetSpecs(effects);
      if (!specs.length) { s.stack.push(item); this.log(s, 'trigger', { pid: q.controller, cid: q.cid, name: q.tokenName }); continue; }
      const can = specs.map((sp) => this.allTargets(s, sp, q.controller, q.source));
      if (can.some((l, i) => !l.length && !specs[i].optional)) { this.log(s, 'noTargets', { cid: q.cid }); continue; } // 603.3d
      s.decision = { kind: 'chooseTargets', player: q.controller, item, specs };
    }
    if (!s.decision) s.passes = 0; // chi aveva la priorità la riceve di nuovo (117.3c)
  }

  // ------------------------------------------------------------- bersagli
  validTarget(s, spec, t, controller, source, untargeted = false) {
    if (t === null || t === undefined) return !!spec.optional && t === null;
    if (t.player != null) {
      if (!(spec.any || spec.player)) return false;
      if (spec.opponent && t.player === controller) return false;
      return !s.players[t.player].lost;
    }
    if (t.stack != null) {
      if (!spec.spell) return false;
      const it = s.stack.find((x) => x.sid === t.stack);
      if (!it || (it.kind !== 'spell' && !spec.ability)) return false;
      if (it.kind !== 'spell') return true;
      if (spec.spellTypes && !spec.spellTypes.some((ty) => this.is(s, it.iid, ty))) return false;
      if (spec.nonTypes && spec.nonTypes.some((ty) => this.is(s, it.iid, ty))) return false;
      return true;
    }
    const o = s.objects[t.iid];
    if (!o || spec.spell) return false;
    if (source && s.objects[source] && this.protectedFrom(s, t.iid, source)) return false;
    if (spec.zone === 'graveyard') {
      if (o.zone !== 'graveyard') return false;
      if (spec.gyOwner === 'you' && o.owner !== controller) return false;
      if (spec.gyOwner === 'opp' && o.owner === controller) return false;
      if (spec.types && !spec.types.some((ty) => this.is(s, t.iid, ty))) return false;
      return this.filters(s, spec, t.iid);
    }
    if (o.zone !== 'battlefield') return false;
    if (spec.notSelf && t.iid === source) return false;
    // hexproof e shroud valgono solo per i bersagli: un'Aura messa sul campo senza lancio non prende di mira (303.4a/f)
    if (!untargeted && o.controller !== controller && (this.kw(s, t.iid, 'hexproof') || this.kw(s, t.iid, 'shroud'))) return false;
    if (!untargeted && o.controller === controller && this.kw(s, t.iid, 'shroud')) return false;
    if (spec.you && o.controller !== controller) return false;
    if (spec.theirs && o.controller === controller) return false;
    if (!this.filters(s, spec, t.iid)) return false;
    if (spec.lessPowerThanSource) {
      // Mentore: forza minore di quella della fonte (se ha lasciato il campo, la sua ultima forza nota)
      const sp = s.objects[source]?.zone === 'battlefield' ? this.power(s, source) : s.lkiPower?.[source];
      if (sp == null || this.power(s, t.iid) >= sp) return false;
    }
    if (spec.any) return this.is(s, t.iid, 'Creature') || this.is(s, t.iid, 'Planeswalker') || this.is(s, t.iid, 'Battle');
    if (spec.permanent) return true;
    if (spec.types) return spec.types.some((ty) => this.is(s, t.iid, ty));
    return !spec.player;
  }
  filters(s, spec, iid) {
    const o = s.objects[iid];
    const c = this.card(s, iid);
    if (spec.nonland && this.is(s, iid, 'Land')) return false;
    if (spec.allTypes && !spec.allTypes.every((ty) => this.is(s, iid, ty))) return false;
    if (spec.subtypes && !spec.subtypes.some((st) => this.matchesWord(s, iid, st))) return false;
    if (spec.nonTypes && spec.nonTypes.some((ty) => this.is(s, iid, ty))) return false;
    if (spec.attacking && !o.attacking) return false;
    if (spec.blocking && !o.blocking) return false;
    if (spec.combat && !(o.attacking || o.blocking)) return false;
    if (spec.tapped && !o.tapped) return false;
    if (spec.untapped && o.tapped) return false;
    if (spec.legendary && !this.is(s, iid, 'Legendary')) return false;
    if (spec.nonLegendary && this.is(s, iid, 'Legendary')) return false;
    if (spec.nonToken && o.token) return false;
    if (spec.basic && !this.is(s, iid, 'Basic')) return false;
    if (spec.colors && !spec.colors.some((col) => (c?.c || []).includes(col))) return false;
    if (spec.flying && !this.kw(s, iid, 'flying')) return false;
    if (spec.noFlying && this.kw(s, iid, 'flying')) return false;
    const pw = o.zone === 'battlefield' ? this.power(s, iid) : Number.parseInt(c?.p, 10) || 0;
    if (spec.maxPower != null && pw > spec.maxPower) return false;
    if (spec.minPower != null && pw < spec.minPower) return false;
    if (spec.maxMv != null && (c?.mv || 0) > spec.maxMv) return false;
    if (spec.minMv != null && (c?.mv || 0) < spec.minMv) return false;
    return true;
  }
  allTargets(s, spec, controller, source) {
    const out = [];
    if (spec.any || spec.player) for (const p of s.players) out.push({ player: p.pid });
    if (spec.zone === 'graveyard') { for (const p of s.players) for (const iid of p.graveyard) out.push({ iid }); }
    else for (const iid of s.battlefield) out.push({ iid });
    if (spec.spell) for (const it of s.stack) out.push({ stack: it.sid });
    return out.filter((t) => this.validTarget(s, spec, t, controller, source));
  }
  targetSpecs(effects) {
    const out = [];
    for (const e of effects || []) {
      if (e.op === 'fight') { if (e.a.target) out.push(e.a.target); out.push(e.b); continue; }
      if (e.target) out.push(e.target);
    }
    return out;
  }
  spellEffects(s, iid, mode) {
    const info = this.info(s, iid);
    if (info.modes && Array.isArray(mode)) return mode.flatMap((m) => info.modes[m] || []);
    if (info.modes) return info.modes[mode ?? 0] || null;
    if (info.aura) return [{ op: 'attach', target: info.aura, aura: true }];
    return info.spell;
  }

  // ------------------------------------------------------------- azioni disponibili
  canSorcery(s, pid) { return s.active === pid && (s.step === 'main1' || s.step === 'main2') && s.stack.length === 0 && !s.decision; }
  landsAllowed(s, pid) { return 1 + s.battlefield.filter((i) => s.objects[i].controller === pid && this.info(s, i).statics.some((st) => st.kind === 'extraLand')).length; }
  /**
   * Come si lancia una carta dal cimitero: Flashback (702.34), Rilancio (702.133), Ripercorrere (702.81) o Fuga (702.138).
   * Se una carta ne avesse più di uno, il motore propone il primo di questa lista.
   */
  gyMode(s, iid) {
    if (s.objects[iid]?.zone !== 'graveyard') return null;
    const info = this.info(s, iid);
    return info.flashback ? 'flashback' : info.jumpStart ? 'jumpStart' : info.retrace ? 'retrace' : info.escape ? 'escape' : null;
  }
  /** Carte da scartare per lanciare: costo aggiuntivo della carta più quella di Rilancio o Ripercorrere. */
  discardNeed(s, iid) {
    const gm = this.gyMode(s, iid);
    return (this.info(s, iid).addCost?.discard || 0) + (gm === 'jumpStart' || gm === 'retrace' ? 1 : 0);
  }
  /** Costo di mana da pagare: Flashback, Fuga, o niente se la carta è gratis controllando un comandante. */
  manaCostOf(s, pid, iid) {
    const o = s.objects[iid];
    const info = this.info(s, iid);
    if (o.zone === 'graveyard' && info.flashback) return info.flashback.mana;
    if (o.zone === 'graveyard' && this.gyMode(s, iid) === 'escape') return info.escape.mana;
    if (o.zone === 'exile' && o.plotted != null) return ''; // 702.170d: senza pagarne il costo di mana
    if (o.zone === 'exile' && o.foretold != null && info.foretell) return info.foretell; // 702.143a: per il costo di presagio
    if (info.freeIfCommander && this.controlsCommander(s, pid)) return '';
    return this.card(s, iid).mc;
  }
  /** Quantità di una riduzione di costo "for each ..." / "where X is ..." (vedi costQty in compile.js). */
  costQty(s, pid, q) {
    const gy = s.players[pid].graveyard;
    const fits = (i, f) => (!f.any.length || f.any.some((w) => this.matchesWord(s, i, w))) && f.non.every((w) => this.matchesWord(s, i, w));
    if (q.gy) return gy.filter((i) => fits(i, q.gy)).length;
    if (q.gyTypes) return ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant', 'Kindred', 'Land', 'Planeswalker', 'Sorcery'].filter((ty) => gy.some((i) => this.is(s, i, ty))).length;
    if (q.party) return this.partySize(s, pid);
    if (q.domain) return ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].filter((ty) => s.battlefield.some((i) => s.objects[i].controller === pid && this.is(s, i, 'Land') && this.is(s, i, ty))).length;
    if (q.bf) {
      const who = q.bf.who;
      return s.battlefield.filter((i) => this.is(s, i, 'Creature') && (who === 'all' || (who === 'you' ? s.objects[i].controller === pid : s.objects[i].controller !== pid))
        && (q.bf.minPower == null || this.power(s, i) >= q.bf.minPower) && (!q.bf.color || this.matchesWord(s, i, { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }[q.bf.color]))).length;
    }
    if (q.attacking) return (s.combat?.attackers || []).filter((a) => s.objects[a]?.zone === 'battlefield' && (q.attacking === 'all' || (q.attacking === 'you' ? s.objects[a].controller === pid : this.defenderOf(s, a) === pid))).length;
    if (q.opps) return this.opps(s, pid).length;
    if (q.died) return s.diedTurn === s.turn ? s.diedN || 0 : 0;
    if (q.drawn) return s.players[pid].drawTurn === s.turn ? s.players[pid].drawN || 0 : 0;
    if (q.spellsTurn) return s.castTurn === s.turn ? s.castCount || 0 : 0;
    if (q.greatestPower) return Math.max(0, ...this.creatures(s, pid).map((i) => this.power(s, i)));
    if (q.devotion) return this.devotion(s, pid, q.devotion);
    return 0;
  }
  /** Condizione di una riduzione di costo "if ..." (vedi costCond in compile.js). */
  costCond(s, pid, c, iid = null, targets = null) {
    const mine = s.battlefield.filter((i) => s.objects[i].controller === pid);
    const gy = s.players[pid].graveyard;
    // "if it targets ...": con i bersagli scelti; senza (per sapere se si può lanciare) basta che esista un bersaglio adatto
    if (c.targets) return (targets || this.allTargets(s, c.targets, pid, iid)).some((tg) => tg && this.validTarget(s, c.targets, tg, pid, iid));
    if (c.died) return s.diedTurn === s.turn && (s.diedN || 0) >= c.died;
    if (c.castOther) return s.players[pid].castTurn === s.turn && (s.players[pid].castN || 0) >= 1;
    if (c.attackedNow) return (s.combat?.attackers || []).some((a) => s.objects[a]?.zone === 'battlefield' && this.defenderOf(s, a) === pid);
    if (c.ctlKw) return mine.some((i) => this.is(s, i, 'Creature') && this.kw(s, i, c.ctlKw));
    if (c.ctl) return mine.filter((i) => c.ctl.types.every((w) => this.matchesWord(s, i, w)) && (c.ctl.minPower == null || this.power(s, i) >= c.ctl.minPower)).length >= (c.ctl.min || 1);
    if (c.ctlSub) return mine.some((i) => c.ctlSub.some((w) => this.matchesWord(s, i, w)));
    if (c.oppCreatures) return this.opps(s, pid).reduce((n, q) => n + this.creatures(s, q).length, 0) >= c.oppCreatures;
    if (c.oppColor) { const w = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }[c.oppColor]; return s.battlefield.some((i) => s.objects[i].controller !== pid && !s.players[s.objects[i].controller].lost && this.matchesWord(s, i, w)); }
    if (c.oppNoBasic) return this.opps(s, pid).some((q) => !s.battlefield.some((i) => s.objects[i].controller === q && this.is(s, i, 'Basic') && this.is(s, i, 'Land')));
    if (c.gyCount) return gy.filter((i) => !c.gyCount.any.length || c.gyCount.any.some((w) => this.matchesWord(s, i, w))).length >= c.gyCount.min;
    if (c.oppGy) return this.opps(s, pid).some((q) => s.players[q].graveyard.length >= c.oppGy);
    if (c.maxLife != null) return s.players[pid].life <= c.maxLife;
    if (c.gained) return s.players[pid].gainTurn === s.turn && (s.players[pid].gainN || 0) >= c.gained;
    if (c.nonlandBf) return s.battlefield.filter((i) => !this.is(s, i, 'Land')).length >= c.nonlandBf;
    return false;
  }
  /** Gruppo (700.8): al massimo un Chierico, un Furfante, un Guerriero e un Mago, ogni creatura conta per un solo ruolo. */
  partySize(s, pid) {
    const roles = ['Cleric', 'Rogue', 'Warrior', 'Wizard'];
    const cands = this.creatures(s, pid).map((i) => roles.filter((r) => this.matchesWord(s, i, r))).filter((r) => r.length);
    let best = 0;
    const go = (k, used, n) => { if (n > best) best = n; if (k >= cands.length || best === 4) return; go(k + 1, used, n); for (const r of cands[k]) if (!used.has(r)) { used.add(r); go(k + 1, used, n + 1); used.delete(r); } };
    go(0, new Set(), 0);
    return best;
  }
  /** Mana generico in più (o in meno, se negativo) per lanciare: tassa del comandante, riduzioni, affinità, tasse altrui. */
  castCost(s, pid, iid, targets = null) {
    const o = s.objects[iid];
    let extra = o.zone === 'command' ? 2 * (s.players[pid].cmdCasts[o.cid] || 0) : 0;
    for (const src of s.battlefield) {
      for (const st of this.info(s, src).statics) {
        if (st.kind !== 'costMod') continue;
        const ctl = s.objects[src].controller;
        if ((st.who === 'you' && ctl !== pid) || (st.who === 'opp' && ctl === pid)) continue;
        if (st.from && !st.from.includes(o.zone)) continue;
        if (st.notFrom && o.zone === st.notFrom) continue;
        if (st.nth && ((s.players[pid].castTurn === s.turn ? s.players[pid].castN || 0 : 0) !== st.nth - 1)) continue;
        if (st.kw && !this.info(s, iid).keywords.has(st.kw)) continue;
        if (st.filter === 'chosen' ? (s.objects[src].chosenType && this.is(s, iid, 'Creature') && this.matchesWord(s, iid, s.objects[src].chosenType)) : this.spellMatches(s, iid, st.filter)) extra += st.n;
      }
    }
    const info = this.info(s, iid);
    for (const st of info.statics) {
      if (st.kind !== 'selfCost') continue;
      if (st.per) extra -= st.n * this.countType(s, pid, st.per);
      else if (st.ifAny && this.countType(s, pid, st.ifAny) > 0) extra -= st.n;
      else if (st.totalPower) extra -= Math.max(0, this.creatures(s, pid).reduce((tot, i) => tot + this.power(s, i), 0));
      else if (st.qty) extra -= st.n * Math.max(0, this.costQty(s, pid, st.qty));
      else if (st.cond && this.costCond(s, pid, st.cond, iid, targets)) extra -= st.n;
    }
    if (info.keywords.has('affinity for artifacts')) extra -= this.countType(s, pid, 'artifact');
    return extra;
  }
  castable(s, pid, iid, opt = {}) {
    const o = s.objects[iid];
    if (!o || o.owner !== pid) return false;
    const gm = this.gyMode(s, iid);
    const fb = o.zone === 'graveyard' && !!gm;
    if (!(o.zone === 'hand' || o.zone === 'command' || fb || (o.zone === 'exile' && this.playableFromExile(s, pid, iid)))) return false;
    if (fb && (opt.evoke || opt.dash)) return false; // un solo costo alternativo (118.9a)
    const hand = s.players[pid].hand;
    if (gm === 'retrace' && !hand.some((i) => this.is(s, i, 'Land'))) return false; // 702.81a: scarta una carta terra
    if (gm === 'escape' && s.players[pid].graveyard.filter((i) => i !== iid).length < this.info(s, iid).escape.exile) return false;
    if (hand.filter((i) => i !== iid).length < this.discardNeed(s, iid)) return false;
    if (opt.evoke && (o.zone !== 'hand' || !this.info(s, iid).evoke)) return false;
    if (opt.dash && (fb || !this.info(s, iid).dash)) return false; // Scatto: costo alternativo, non insieme al Flashback (118.9a)
    if (this.splitSecond(s)) return false;
    if (this.is(s, iid, 'Land')) return false;
    const instant = this.is(s, iid, 'Instant') || this.kw(s, iid, 'flash');
    if (!instant && !this.canSorcery(s, pid)) return false;
    if (o.zone === 'exile' && (opt.evoke || opt.dash)) return false;
    if (o.zone === 'exile' && o.plotted != null && !this.canSorcery(s, pid)) return false; // "Cast it as a sorcery" (702.170d)
    const info = this.info(s, iid);
    const modes = info.modes ? info.modes.map((_, i) => i) : [null];
    const okMode = (m) => this.targetSpecs(this.spellEffects(s, iid, m)).every((sp) => sp.optional || this.allTargets(s, sp, pid, iid).length);
    const ok = info.modes ? modes.filter(okMode).length >= Math.max(1, this.modeRange(s, pid, iid).min) : okMode(null);
    if (!ok) return false;
    const ac = info.addCost;
    if (ac?.sacrifice) return this.sacrificeOptions(s, pid, ac.sacrifice, iid).some((sac) => !!this.planPayment(s, pid, this.manaCostOf(s, pid, iid), 0, this.castCost(s, pid, iid), sac, iid))
      && !(ac.discard && s.players[pid].hand.filter((i) => i !== iid).length < ac.discard) && !(ac.life && s.players[pid].life < ac.life);
    if (ac?.discard && s.players[pid].hand.filter((i) => i !== iid).length < ac.discard) return false;
    if (ac?.life && s.players[pid].life < ac.life) return false;
    const mc = opt.evoke ? this.info(s, iid).evoke : opt.dash ? this.info(s, iid).dash : this.manaCostOf(s, pid, iid);
    const extra = this.castCost(s, pid, iid);
    return !!this.planPayment(s, pid, mc, 0, extra - this.delveUse(s, pid, iid, mc, 0, extra), null, iid);
  }
  /** Quanti modi si possono scegliere per questa magia ora (Choose two, one or more, "both" con un comandante). */
  modeRange(s, pid, iid) {
    const info = this.info(s, iid);
    const mc = info.modeCount;
    if (!mc) return { min: 1, max: 1 };
    if (mc.commanderBoth) return { min: 1, max: this.controlsCommander(s, pid) ? 2 : 1 };
    return { min: mc.min, max: mc.max };
  }
  controlsCommander(s, pid) { return s.battlefield.some((i) => s.objects[i].controller === pid && s.objects[i].isCommander); }
  validModes(s, pid, iid, mode) {
    const info = this.info(s, iid);
    const list = Array.isArray(mode) ? mode : mode == null ? [] : [mode];
    const { min, max } = this.modeRange(s, pid, iid);
    return list.length >= Math.max(1, min) && list.length <= max && new Set(list).size === list.length && list.every((m) => !!info.modes[m]);
  }
  /** Un'abilità attivata è utilizzabile ora? (costi pagabili, tempi giusti, bersagli esistenti) */
  canActivate(s, pid, iid, idx) {
    const o = s.objects[iid];
    if (!o || s.decision || s.priority !== pid || s.winner != null) return false;
    const ab = this.info(s, iid).abilities[idx];
    if (!ab) return false;
    if (ab.fromGy ? !(o.zone === 'graveyard' && o.owner === pid) : ab.fromHand ? !(o.zone === 'hand' && o.owner === pid) : !(o.zone === 'battlefield' && o.controller === pid)) return false;
    const c = ab.cost;
    if (ab.inactive) return false; // abilità di un simbolo di stazione non ancora raggiunto (722.2a)
    if (ab.sorcery && !this.canSorcery(s, pid)) return false;
    if (ab.classLevel && (o.classLevel || 1) !== ab.classLevel - 1) return false; // 717.2a: solo se la Classe è al livello N-1
    if (ab.loyalty) {
      if (o.used?.loyalty === s.turn) return false; // una sola abilità di fedeltà per turno (606.3)
      if (typeof c.loyalty === 'number' && c.loyalty < 0 && (o.loyalty || 0) < -c.loyalty) return false;
    }
    if (ab.once && o.used?.[idx] === s.turn) return false;
    if (ab.powerUp && o.poweredUp) return false; // 702.193a: una volta sola (per questo oggetto)
    if (ab.maxSpeed && !this.maxSpeed(s, pid)) return false; // 702.178a
    if (c.tap && !this.canTap(s, iid)) return false;
    if (c.life && s.players[pid].life < c.life) return false;
    if (c.removeCounters && o.counters < c.removeCounters) return false;
    if (c.removeNamed && ((o.named || {})[c.removeNamed.kind] || 0) < c.removeNamed.n) return false;
    if (c.discard && s.players[pid].hand.length < c.discard) return false;
    if (c.sacrifice && !this.sacrificeOptions(s, pid, c.sacrifice, iid).length) return false;
    if (c.tapCreature && !this.creatures(s, pid).some((i) => i !== iid && !s.objects[i].tapped)) return false;
    if (c.ninjutsu && !this.unblockedAttackers(s, pid).length) return false;
    if (c.tapOther && this.tapOtherChoice(s, pid, c, iid).length < (c.tapOther.n || 1)) return false;
    if (ab.yourTurn && s.active !== pid) return false;
    if (ab.upkeepOnly && (s.active !== pid || s.step !== 'upkeep')) return false;
    if (ab.beforeAttackers && (s.active !== pid || STEPS.indexOf(s.step) >= STEPS.indexOf('attackers'))) return false;
    if (c.energy && (s.players[pid].energy || 0) < c.energy) return false;
    if (ab.ifCount && this.countType(s, pid, ab.ifCount.type) < ab.ifCount.min) return false;
    if (ab.ifBlessing && !s.players[pid].blessing) return false;
    if (ab.ifGy && s.players[pid].graveyard.length < ab.ifGy) return false;
    if (ab.ifControl && !s.battlefield.some((i) => s.objects[i].controller === pid && this.matchesWord(s, i, ab.ifControl))) return false;
    if (c.crew && this.crewChoice(s, pid, iid, c.crew) == null) return false;
    if (c.saddle && this.crewChoice(s, pid, iid, c.saddle) == null) return false; // Sellare: stesse regole di scelta (altre creature stappate, forza totale)
    if (this.splitSecond(s)) return false;
    const okFx = (fx) => !fx || !this.targetSpecs(fx).some((sp) => !sp.optional && !this.allTargets(s, sp, pid, iid).length);
    if (ab.modes ? !ab.modes.some(okFx) : !okFx(ab.effects)) return false;
    return !!this.planPayment(s, pid, ab.powerUp ? this.powerUpCost(s, iid, c.mana) : c.mana, 0, 0, c.tap ? iid : null);
  }
  /**
   * Costo del Potenziamento (702.193b): se il permanente è entrato in questo turno, il generico del suo costo di mana riduce il generico,
   * ogni simbolo colorato o incolore riduce un simbolo uguale e quello in eccesso riduce un mana generico.
   */
  powerUpCost(s, iid, mana) {
    const o = s.objects[iid];
    if (!o || o.enteredTurn !== s.turn) return mana;
    const syms = (mc) => [...(mc || '').matchAll(/\{([^}]+)\}/g)].map((z) => z[1]);
    const cost = syms(mana);
    let generic = cost.filter((z) => /^\d+$/.test(z)).reduce((a, z) => a + Number(z), 0);
    const colored = cost.filter((z) => !/^\d+$/.test(z));
    for (const z of syms(this.card(s, iid)?.mc)) {
      if (/^\d+$/.test(z)) { generic -= Number(z); continue; }
      const k = colored.indexOf(z);
      if (k >= 0) colored.splice(k, 1); else generic -= 1;
    }
    return (generic > 0 ? `{${generic}}` : '') + colored.map((z) => `{${z}}`).join('');
  }
  /** Attaccanti non bloccati di pid (509.1h): dopo la dichiarazione dei bloccanti, senza creature dichiarate a bloccarli. */
  unblockedAttackers(s, pid) {
    if (!s.combat?.blockersDeclared) return [];
    return s.combat.attackers.filter((a) => s.objects[a]?.zone === 'battlefield' && s.objects[a].controller === pid && !(s.combat.blocks[a] || []).length);
  }
  /** Equipaggio (702.122): creature stappate con forza totale ≥ N, scegliendo prima le più deboli. */
  crewChoice(s, pid, iid, n) {
    const cands = this.creatures(s, pid).filter((i) => i !== iid && !s.objects[i].tapped).sort((a, b) => this.power(s, a) - this.power(s, b));
    const pick = [];
    let tot = 0;
    for (const i of cands) { if (tot >= n) break; pick.push(i); tot += Math.max(0, this.power(s, i)); }
    if (tot < n) return null;
    // togli le creature superflue (dalla più debole) se il totale resta sufficiente
    for (const i of [...pick]) if (tot - Math.max(0, this.power(s, i)) >= n) { pick.splice(pick.indexOf(i), 1); tot -= Math.max(0, this.power(s, i)); }
    return pick;
  }
  /** Ward (702.21): se una magia o abilità avversaria prende di mira un tuo permanente con Ward, neutralizzala a meno che paghi. */
  /**
   * Crimine (700.13): lanciare una magia, attivare un'abilità o mettere in pila un'abilità innescata che prende di mira un avversario,
   * un permanente, una magia o un'abilità che controlla, o una carta nel suo cimitero. Uno solo per magia o abilità, anche con più
   * bersagli, e contano solo i bersagli iniziali (release notes di Outlaws of Thunder Junction).
   */
  crimeCheck(s, item) {
    const pid = item.controller;
    const opp = (q) => q != null && q !== pid;
    const crime = (item.targets || []).some((t) => {
      if (!t) return false;
      if (t.player != null) return opp(t.player);
      if (t.stack != null) return opp(s.stack.find((z) => z.sid === t.stack)?.controller);
      const o = t.iid != null && s.objects[t.iid];
      if (!o) return false;
      if (o.zone === 'battlefield') return opp(o.controller);
      if (o.zone === 'graveyard') return opp(o.owner);
      return false;
    });
    if (crime) this.fire(s, 'crime', { pid });
  }
  wardCheck(s, item) {
    this.crimeCheck(s, item);
    // "When ~ becomes the target of a spell or ability": l'innesco va sopra la magia o abilità (ruling di Phantasmal Bear).
    // Se la stessa magia o abilità lo prende di mira più volte nessuna fonte dice quante volte si innesca: resta un passo guidato.
    const cnt = {};
    for (const t of item.targets || []) if (t?.iid != null && s.objects[t.iid]?.zone === 'battlefield') cnt[t.iid] = (cnt[t.iid] || 0) + 1;
    for (const [iid, c] of Object.entries(cnt)) {
      const ob = s.objects[iid];
      for (const tr of this.info(s, iid).triggers) if (tr.ev === 'becomesTarget') this.queue(s, iid, c === 1 ? tr : { ...tr, effects: [{ op: 'manualStep', text: tr.text }] }, ob.controller, { eventIid: iid });
    }
    for (const t of item.targets || []) {
      const ob = t?.iid && s.objects[t.iid];
      if (!ob || ob.zone !== 'battlefield' || ob.controller === item.controller) continue;
      const inf = this.info(s, t.iid);
      const n = inf.ward;
      if (n) {
        s.stack.push({ sid: s.nextStack++, kind: 'ability', source: t.iid, cid: ob.cid, tokenName: ob.token?.n, controller: ob.controller, effects: [{ op: 'counter', target: { spell: true, ability: true, label: 'Ward' }, unless: n }], targets: [{ stack: item.sid }], text: `Ward {${n}}` });
        this.crimeCheck(s, s.stack[s.stack.length - 1]); // l'innesco di Ward prende di mira una magia o abilità avversaria
        this.log(s, 'trigger', { pid: ob.controller, cid: ob.cid, name: ob.token?.n });
      }
      // "Ward—Pay N life" (702.21a): stesso innesco, il costo è in punti vita
      if (inf.wardLife) {
        s.stack.push({ sid: s.nextStack++, kind: 'ability', source: t.iid, cid: ob.cid, tokenName: ob.token?.n, controller: ob.controller, effects: [{ op: 'counter', target: { spell: true, ability: true, label: 'Ward' }, unlessLife: inf.wardLife }], targets: [{ stack: item.sid }], text: `Ward—Pay ${inf.wardLife} life` });
        this.crimeCheck(s, s.stack[s.stack.length - 1]);
        this.log(s, 'trigger', { pid: ob.controller, cid: ob.cid, name: ob.token?.n });
      }
    }
  }
  /** Carte esiliate con "puoi giocarla" (impulso) ancora valide per pid. */
  playableFromExile(s, pid, iid) {
    const o = s.objects[iid];
    // carte complottate (702.170d) o presagite (702.143a): il proprietario le lancia in un turno successivo a quello dell'esilio
    if (o && o.zone === 'exile' && (o.plotted != null || o.foretold != null)) return o.owner === pid && s.turn > (o.plotted ?? o.foretold);
    const pl = o?.playable;
    if (!pl || pl.pid !== pid) return false;
    // "until the end of your next turn": fino alla fine del prossimo turno di quel giocatore (anche con più giocatori)
    if (pl.ownTurn != null) { const tt = s.players[pid].turnsTaken || 0; return tt < pl.ownTurn || (tt === pl.ownTurn && s.active === pid); }
    return s.turn <= pl.until;
  }
  /** Delve (702.66): quante carte del cimitero si possono esiliare per pagare il generico. */
  delveUse(s, pid, iid, mc, x, extra) {
    if (!this.info(s, iid).keywords.has('delve')) return 0;
    const g = this.parseCost(mc).generic + this.parseCost(mc).x * x + extra;
    return Math.max(0, Math.min(s.players[pid].graveyard.filter((i) => i !== iid).length, g));
  }
  landsFromGy(s, pid) { return s.battlefield.some((i) => s.objects[i].controller === pid && this.info(s, i).statics.some((st) => st.kind === 'landsFromGy')); }
  /** Saga (714): un segnalino sapere e il capitolo corrispondente. */
  addLore(s, iid) {
    const o = s.objects[iid];
    o.lore = (o.lore || 0) + 1;
    const ch = this.info(s, iid).chapters?.[o.lore];
    if (ch?.effects) this.queue(s, iid, { ev: 'chapter', effects: ch.effects, text: ch.text }, o.controller, { eventIid: iid });
    else if (ch) this.queue(s, iid, { ev: 'chapter', effects: [{ op: 'manualStep', text: ch.text }], text: ch.text }, o.controller, { eventIid: iid });
  }
  /** Segnalini +1/+1 in arrivo dopo le sostituzioni (Hardened Scales, Doubling Season...). */
  plusCounters(s, iid, n) {
    if (n <= 0) return n;
    const pid = s.objects[iid].controller;
    let out = n;
    for (const i of s.battlefield) if (s.objects[i].controller === pid) for (const st of this.info(s, i).statics) { if (st.kind === 'counterPlus' && this.is(s, iid, 'Creature')) out += st.n; }
    for (const i of s.battlefield) if (s.objects[i].controller === pid) for (const st of this.info(s, i).statics) { if (st.kind === 'counterDouble') out *= 2; }
    return out;
  }
  /** Moltiplicatore per segnalini di ogni tipo (solo le statiche "one or more counters on a permanent you control"). */
  counterMult(s, pid) {
    let m = 1;
    for (const i of s.battlefield) if (s.objects[i].controller === pid) for (const st of this.info(s, i).statics) if (st.kind === 'counterDouble' && st.any) m *= 2;
    return m;
  }
  /** Moltiplicatore delle pedine (Doubling Season, Anointed Procession, Parallel Lives...). */
  tokenMult(s, pid) {
    let m = 1;
    for (const i of s.battlefield) if (s.objects[i].controller === pid) for (const st of this.info(s, i).statics) if (st.kind === 'tokenDouble') m *= 2;
    return m;
  }
  /**
   * Riporta sul campo, sotto il controllo del proprietario, le carte esiliate da "exile ..., then return it/that card" (oggetti nuovi, 400.7).
   * Solo se sono ancora lo stesso oggetto in esilio (o il comandante appena spostato nella zona di comando). Un'Aura va attaccata
   * a qualcosa scelto da chi la controllerà (303.4f): diventa un passo manuale. Ritorna true se il motore si ferma per quel passo.
   */
  flickerBack(s, objs, controller, pause) {
    for (const r of objs) {
      const ob = s.objects[r.iid];
      if (!ob || (ob.zc || 0) !== r.zc || !(ob.zone === 'exile' || (ob.zone === 'command' && ob.isCommander))) continue;
      if (this.is(s, r.iid, 'Aura')) { pause({ kind: 'manualResolve', player: controller, cid: ob.cid, text: ["Return that card to the battlefield under its owner's control (Aura)"], step: true }); return true; }
      this.move(s, r.iid, 'battlefield');
      this.enter(s, r.iid, ob.owner);
      this.log(s, 'flickerBack', { cid: ob.cid });
    }
    return false;
  }
  /** Rigenerazione (701.15): se c'è uno scudo, il permanente invece di essere distrutto si tappa e si cura. */
  useRegen(s, iid) {
    const o = s.objects[iid];
    if (!o?.regen) return false;
    o.regen--; o.tapped = true; o.damage = 0; o.deathtouched = false; o.attacking = false; o.blocking = null;
    this.log(s, 'regenerated', { cid: o.cid });
    return true;
  }
  /**
   * Armatura d'ombra (702.89a): "If enchanted permanent would be destroyed, instead remove all damage marked on it and destroy this Aura".
   * Vale per ogni distruzione (anche per danno letale o tocco letale, 704.5g/h, e con "can't be regenerated"), non per costituzione 0 (704.5f).
   * Con più Aure così (o insieme a uno scudo di rigenerazione) la scelta spetterebbe a chi controlla il permanente (616.1): il motore usa la prima.
   */
  useUmbra(s, iid) {
    const aura = s.battlefield.find((a) => s.objects[a].attachedTo === iid && this.info(s, a).umbra);
    if (!aura) return false;
    const o = s.objects[iid];
    o.damage = 0; o.deathtouched = false;
    this.log(s, 'umbra', { cid: s.objects[aura].cid, to: o.cid });
    if (!this.kw(s, aura, 'indestructible')) this.move(s, aura, 'graveyard');
    return true;
  }
  /** Protezione (702.16): l'oggetto iid è protetto dalla fonte src? */
  protectedFrom(s, iid, src) {
    const prot = s.objects[iid]?.zone === 'battlefield' ? this.info(s, iid).protection : null;
    if (!prot || !src || !s.objects[src]) return false;
    const c = this.card(s, src)?.c || [];
    return prot.some((p) => p === 'everything' || c.includes(p) || (p === 'creatures' && this.is(s, src, 'Creature')) || (p === 'artifacts' && this.is(s, src, 'Artifact')));
  }
  /** Una magia con "split second" in pila: niente magie né abilità non di mana (702.61). */
  splitSecond(s) { return s.stack.some((it) => it.kind === 'spell' && this.info(s, it.iid).keywords.has('split second')); }
  /** Permanenti da tappare per un costo "Tap N untapped X you control": prima quelli che servono meno. */
  tapOtherChoice(s, pid, c, source) {
    return s.battlefield.filter((i) => s.objects[i].controller === pid && !s.objects[i].tapped && !(c.tap && i === source) && this.spellMatches(s, i, c.tapOther.type))
      .sort((a, b) => (this.info(s, a).mana.length ? 1 : 0) - (this.info(s, b).mana.length ? 1 : 0) || (this.is(s, a, 'Creature') ? 1 : 0) - (this.is(s, b, 'Creature') ? 1 : 0));
  }
  /** Ciclo (702.29): dalla mano, in qualsiasi momento in cui si ha priorità. */
  canCycle(s, pid, iid) {
    const cy = this.info(s, iid).cycling;
    return !!cy && !this.splitSecond(s) && s.objects[iid]?.zone === 'hand' && s.objects[iid].owner === pid && s.priority === pid && !s.decision && !!this.planPayment(s, pid, cy.mana);
  }
  cycle(s, pid, a) {
    if (!this.canCycle(s, pid, a.iid)) return { ok: false, why: 'cant_cycle' };
    const cinfo = this.info(s, a.iid);
    const cy = cinfo.cycling;
    this.pay(s, pid, this.planPayment(s, pid, cy.mana));
    const cid = s.objects[a.iid].cid;
    this.discardCard(s, a.iid); // il ciclo scarta la carta (702.29a)
    s.stack.push({ sid: s.nextStack++, kind: 'ability', source: a.iid, cid, controller: pid, effects: cy.effects, text: 'Cycling', targets: [], x: 0 });
    for (const tr of cinfo.triggers) if (tr.ev === 'cycleSelf') this.queue(s, a.iid, tr, pid, {}); // "When you cycle ~": va in pila sopra l'abilità di ciclo
    this.log(s, 'cycle', { pid, cid });
    s.passes = 0;
    return this.afterAction(s);
  }
  sacrificeOptions(s, pid, what, except) {
    return s.battlefield.filter((i) => s.objects[i].controller === pid && !(what.another && i === except)
      && (what.what === 'permanent' || (what.what === 'nonland permanent' ? !this.is(s, i, 'Land') : this.spellMatches(s, i, what.what))));
  }
  legal(s, pid) {
    if (s.winner != null) return [];
    const d = s.decision;
    if (d) return d.player === pid ? [{ type: d.kind }] : [];
    if (s.priority !== pid) return [];
    const p = s.players[pid];
    const acts = [{ type: 'pass' }];
    if (this.canSorcery(s, pid) && p.landsPlayed < this.landsAllowed(s, pid)) for (const iid of p.hand) if (this.is(s, iid, 'Land')) acts.push({ type: 'playLand', iid });
    if (this.canSorcery(s, pid) && p.landsPlayed < this.landsAllowed(s, pid)) {
      for (const iid of p.hand) if (!this.is(s, iid, 'Land') && this.info(s, iid).landBack) acts.push({ type: 'playLand', iid, face: 1 });
      if (this.landsFromGy(s, pid)) for (const iid of p.graveyard) if (this.is(s, iid, 'Land')) acts.push({ type: 'playLand', iid });
    }
    for (const iid of [...p.hand, ...p.command, ...p.graveyard]) if (this.castable(s, pid, iid)) acts.push({ type: 'cast', iid });
    for (const iid of p.hand) if (this.canCycle(s, pid, iid)) acts.push({ type: 'cycle', iid });
    // carte esiliate che si possono giocare (impulso), a faccia in giù, evocare, girare a faccia in su
    for (const iid of p.exile) {
      if (!this.playableFromExile(s, pid, iid)) continue;
      if (this.is(s, iid, 'Land')) { if (this.canSorcery(s, pid) && p.landsPlayed < this.landsAllowed(s, pid)) acts.push({ type: 'playLand', iid }); } else if (this.castable(s, pid, iid)) acts.push({ type: 'cast', iid });
    }
    for (const iid of p.hand) {
      const inf = this.info(s, iid);
      if (inf.morph && this.canSorcery(s, pid) && this.planPayment(s, pid, '{3}')) acts.push({ type: 'castFaceDown', iid });
      if (inf.evoke && this.castable(s, pid, iid, { evoke: true })) acts.push({ type: 'cast', iid, evoke: true });
    }
    for (const iid of [...p.hand, ...p.command]) if (this.info(s, iid).dash && this.castable(s, pid, iid, { dash: true })) acts.push({ type: 'cast', iid, dash: true });
    // azioni speciali dalla mano (116.2h, 116.2k): Presagio nel proprio turno, Complotto come una stregoneria
    for (const iid of p.hand) {
      const inf = this.info(s, iid);
      if (s.objects[iid].isCommander) continue; // il comandante andrebbe nella zona di comando invece che in esilio (903.9)
      if (inf.plot && this.canSorcery(s, pid) && this.planPayment(s, pid, inf.plot)) acts.push({ type: 'plot', iid });
      if (inf.foretell && s.active === pid && this.planPayment(s, pid, '{2}')) acts.push({ type: 'foretell', iid });
    }
    for (const iid of s.battlefield) { const ob = s.objects[iid]; if (ob.controller === pid && ob.faceDown && this.planPayment(s, pid, this.db.byId.get(ob.cid) && compileCard(this.db.byId.get(ob.cid)).morph?.cost || '{99}')) acts.push({ type: 'unmorph', iid }); }
    for (const iid of p.graveyard) this.info(s, iid).abilities.forEach((ab, idx) => { if (ab.fromGy && this.canActivate(s, pid, iid, idx)) acts.push({ type: 'activate', iid, idx }); });
    for (const iid of p.hand) this.info(s, iid).abilities.forEach((ab, idx) => { if (ab.fromHand && this.canActivate(s, pid, iid, idx)) acts.push({ type: 'activate', iid, idx }); }); // Canalizzare e simili
    for (const iid of s.battlefield) {
      if (s.objects[iid].controller !== pid) continue;
      this.info(s, iid).abilities.forEach((ab, idx) => { if (!ab.mana && this.canActivate(s, pid, iid, idx)) acts.push({ type: 'activate', iid, idx }); });
    }
    return acts;
  }

  // ------------------------------------------------------------- applicazione azioni
  /** Applica un'azione del giocatore pid. Ritorna { ok, why? }. Lo stato viene modificato. */
  act(s, pid, a) {
    if (s.winner != null) return { ok: false, why: 'game_over' };
    s.evSeq = (s.evSeq || 0) + 1;
    const d = s.decision;
    if (s.players[pid]?.lost) return { ok: false, why: 'game_over' }; // chi ha lasciato la partita non agisce più (800.4a)
    if (a.type === 'manual') return this.manual(s, pid, a, !!d); // strumenti manuali: sempre disponibili, sempre registrati
    if (a.type === 'keepTapped') { // preferenza per il prossimo passo di stap: non usa la priorità
      const o = s.objects[a.iid];
      if (!o || o.zone !== 'battlefield' || o.controller !== pid || !this.info(s, a.iid).mayStayTapped) return { ok: false, why: 'cant' };
      o.keepTapped = !!a.on;
      return { ok: true };
    }
    if (s.players[pid]?.lost) return { ok: false, why: 'game_over' };
    if (a.type === 'concede') { s.players[pid].lost = true; this.log(s, 'lose', { pid }); this.checkWinner(s); if (s.winner == null && !s.decision) this.sba(s); return { ok: true }; }
    if (d) {
      if (d.player !== pid) return { ok: false, why: 'not_your_decision' };
      const r = this.decide(s, pid, a);
      if (r.ok && !s.decision && s.winner == null) this.sba(s);
      return r;
    }
    if (s.priority !== pid) return { ok: false, why: 'no_priority' };
    switch (a.type) {
      case 'pass': return this.pass(s, pid);
      case 'playLand': {
        const p = s.players[pid];
        if (a.face === 1 && p.hand.includes(a.iid) && this.info(s, a.iid).landBack) s.objects[a.iid].face = 1;
        const fromGy = p.graveyard.includes(a.iid) && this.landsFromGy(s, pid);
        const fromEx = p.exile.includes(a.iid) && this.playableFromExile(s, pid, a.iid);
        if (!this.canSorcery(s, pid) || p.landsPlayed >= this.landsAllowed(s, pid) || !(p.hand.includes(a.iid) || fromGy || fromEx) || !this.is(s, a.iid, 'Land')) { if (s.objects[a.iid]) s.objects[a.iid].face = 0; return { ok: false, why: 'cant_play_land' }; }
        this.move(s, a.iid, 'battlefield');
        p.landsPlayed++;
        this.log(s, 'land', { pid, cid: s.objects[a.iid].cid });
        this.enter(s, a.iid, pid);
        s.passes = 0;
        return this.afterAction(s);
      }
      case 'cast': return this.cast(s, pid, a);
      case 'plot': case 'foretell': {
        // azioni speciali (116.2h/k, 702.143b, 702.170b): non usano la pila
        const p = s.players[pid];
        const inf = this.info(s, a.iid);
        const o = s.objects[a.iid];
        const plot = a.type === 'plot';
        if (!o || !p.hand.includes(a.iid) || o.isCommander || !(plot ? inf.plot && this.canSorcery(s, pid) : inf.foretell && s.active === pid)) return { ok: false, why: 'cant' };
        const plan = this.planPayment(s, pid, plot ? inf.plot : '{2}');
        if (!plan) return { ok: false, why: 'cant_pay' };
        this.pay(s, pid, plan);
        this.move(s, a.iid, 'exile');
        if (plot) { o.plotted = s.turn; this.log(s, 'plot', { pid, cid: o.cid }); } else { o.foretold = s.turn; this.log(s, 'foretell', { pid }); } // a faccia in giù: non si dice quale carta
        s.passes = 0;
        return this.afterAction(s);
      }
      case 'activate': return this.activate(s, pid, a);
      case 'cycle': return this.cycle(s, pid, a);
      case 'castFaceDown': {
        const p = s.players[pid];
        const inf = this.info(s, a.iid);
        if (!p.hand.includes(a.iid) || !inf.morph || !this.canSorcery(s, pid)) return { ok: false, why: 'cant' };
        const plan = this.planPayment(s, pid, '{3}');
        if (!plan) return { ok: false, why: 'cant_pay' };
        this.pay(s, pid, plan);
        const o = s.objects[a.iid];
        p.hand.splice(p.hand.indexOf(a.iid), 1);
        o.zone = 'stack'; o.faceDown = inf.morph.disguise ? 'disguise' : 'morph';
        s.stack.push({ sid: s.nextStack++, kind: 'spell', iid: a.iid, controller: pid, effects: null, targets: [], x: 0, faceDown: true });
        this.log(s, 'castFaceDown', { pid });
        s.passes = 0;
        return this.afterAction(s);
      }
      case 'unmorph': {
        const o = s.objects[a.iid];
        if (!o || o.controller !== pid || !o.faceDown || s.priority !== pid) return { ok: false, why: 'cant' };
        const m = compileCard(this.db.byId.get(o.cid)).morph;
        const plan = m && this.planPayment(s, pid, m.cost);
        if (!plan) return { ok: false, why: 'cant_pay' };
        this.pay(s, pid, plan);
        o.faceDown = false; // azione speciale: non usa la pila (702.37e)
        if (m.mega) o.counters++;
        this.log(s, 'unmorph', { pid, cid: o.cid });
        for (const tr of this.info(s, a.iid).triggers) if (tr.ev === 'turnedFaceUp') this.queue(s, a.iid, tr, pid, { eventIid: a.iid }); // l'abilità innescata usa la pila
        return this.afterAction(s);
      }
      case 'tapMana': {
        if (!this.sources(s, pid).includes(a.iid)) return { ok: false, why: 'cant_tap' };
        const opts = this.manaOptions(s, a.iid, pid);
        const opt = opts.find((x) => !a.color || x.mana.includes(a.color)) || opts[0];
        if (!opt) return { ok: false, why: 'cant_tap' };
        this.pay(s, pid, { pool: s.players[pid].pool, tap: [{ iid: a.iid, pain: opt.pain, oppGain: opt.oppGain }] });
        for (const c of opt.mana) s.players[pid].pool[c]++;
        return { ok: true };
      }
      default: return { ok: false, why: 'unknown' };
    }
  }

  cast(s, pid, a) {
    const o = s.objects[a.iid];
    if (a.evoke && a.dash) return { ok: false, why: 'not_castable' }; // un solo costo alternativo (118.9a)
    if (!o || !this.castable(s, pid, a.iid, { evoke: !!a.evoke, dash: !!a.dash })) return { ok: false, why: 'not_castable' };
    const info = this.info(s, a.iid);
    if (info.modes && !this.validModes(s, pid, a.iid, a.mode)) return { ok: false, why: 'choose_mode' };
    const effects = this.spellEffects(s, a.iid, a.mode);
    const specs = this.targetSpecs(effects);
    const targets = a.targets || [];
    if (specs.length !== targets.length || specs.some((sp, i) => !this.validTarget(s, sp, targets[i], pid, a.iid))) return { ok: false, why: 'bad_targets', specs };
    // 107.3b: lanciata senza pagarne il costo di mana (carta complottata), X è 0
    const x = info.xSpell && !(o.zone === 'exile' && o.plotted != null) ? Math.max(0, a.x | 0) : 0;
    const ac = info.addCost;
    const gm = this.gyMode(s, a.iid);
    const needDiscard = this.discardNeed(s, a.iid);
    if (needDiscard && (!a.discard || a.discard.length !== needDiscard || new Set(a.discard).size !== needDiscard || a.discard.some((i) => i === a.iid || !s.players[pid].hand.includes(i)))) return { ok: false, why: 'choose_discard', n: needDiscard };
    if (gm === 'retrace' && !a.discard.some((i) => this.is(s, i, 'Land'))) return { ok: false, why: 'choose_discard', n: needDiscard, land: true };
    // Fuga: le altre carte da esiliare dal proprio cimitero, scelte da chi lancia
    const escN = gm === 'escape' ? info.escape.exile : 0;
    if (escN && (!a.escapeExile || a.escapeExile.length !== escN || new Set(a.escapeExile).size !== escN || a.escapeExile.some((i) => i === a.iid || !s.players[pid].graveyard.includes(i)))) return { ok: false, why: 'choose_escape', n: escN };
    if (ac?.sacrifice && (!a.sacrifice || !this.sacrificeOptions(s, pid, ac.sacrifice, a.iid).includes(a.sacrifice))) return { ok: false, why: 'choose_sacrifice' };
    // Flashback e Rilancio: la carta va in esilio quando lascia la pila (702.34a, 702.133a); Ripercorrere e Fuga no
    const flashback = gm === 'flashback' || gm === 'jumpStart';
    const escaped = gm === 'escape';
    const kicked = !!(a.kicked && info.kicker);
    const mcost = (a.evoke ? info.evoke : a.dash ? info.dash : this.manaCostOf(s, pid, a.iid)) + (kicked ? info.kicker : '');
    const extra0 = this.castCost(s, pid, a.iid, targets);
    const delve = this.delveUse(s, pid, a.iid, mcost, x, extra0);
    const plan = this.planPayment(s, pid, mcost, x, extra0 - delve, ac?.sacrifice ? a.sacrifice : null, a.iid);
    if (!plan) return { ok: false, why: 'cant_pay' };
    this.pay(s, pid, plan);
    if (ac?.life) this.loseLife(s, pid, ac.life);
    for (const i of needDiscard ? a.discard : []) this.discardCard(s, i);
    if (escN) { for (const i of a.escapeExile) this.move(s, i, 'exile'); this.log(s, 'escape', { pid, cid: o.cid, n: escN }); }
    if (ac?.sacrifice) this.move(s, a.sacrifice, 'graveyard');
    if (delve) { const g = s.players[pid].graveyard.filter((i) => i !== a.iid).slice(0, delve); for (const i of g) this.move(s, i, 'exile'); this.log(s, 'delve', { pid, n: delve }); }
    if (a.evoke) o.evoked = true;
    if (o.zone === 'exile') { o.playable = null; o.plotted = null; o.foretold = null; }
    if (o.zone === 'command') s.players[pid].cmdCasts[o.cid] = (s.players[pid].cmdCasts[o.cid] || 0) + 1;
    const from = this.zoneArr(s, o);
    from.splice(from.indexOf(a.iid), 1);
    o.zone = 'stack';
    const spellLike = this.is(s, a.iid, 'Instant') || this.is(s, a.iid, 'Sorcery');
    s.stack.push({ sid: s.nextStack++, kind: 'spell', iid: a.iid, controller: pid, effects, targets, x, mode: a.mode, manual: spellLike && !effects ? info.manual : null, flashback, kicked, ...(escaped ? { escaped: true } : {}), ...(a.dash ? { dashed: true } : {}) });
    if (kicked) o.kicked = true;
    this.log(s, 'cast', { pid, cid: o.cid, targets });
    const top = s.stack[s.stack.length - 1];
    this.wardCheck(s, top);
    if (s.castTurn !== s.turn) { s.castTurn = s.turn; s.castCount = 0; }
    s.castCount++;
    let stormCopies = 0;
    if (info.keywords.has('storm') && effects) {
      stormCopies = s.castCount - 1;
      // Tempesta (702.40): una copia per ogni magia lanciata prima in questo turno (stessi bersagli)
      for (let k = 1; k < s.castCount; k++) s.stack.push({ sid: s.nextStack++, kind: 'ability', source: a.iid, cid: o.cid, controller: pid, effects, targets, x, text: 'Storm' });
      if (s.castCount > 1) this.log(s, 'storm', { pid, cid: o.cid, n: s.castCount - 1 });
    }
    for (const tr of info.triggers) if (tr.ev === 'castSelf') this.queue(s, a.iid, tr, pid, {});
    const cp = s.players[pid];
    if (cp.castTurn !== s.turn) { cp.castTurn = s.turn; cp.castN = 0; }
    cp.castN++; // magie lanciate da questo giocatore in questo turno ("your second spell each turn")
    // valore di mana della magia in pila: con {X} conta il valore scelto (ruling di Stormkeld Prowler)
    const mvOnStack = (this.card(s, a.iid)?.mv || 0) + x * ((this.card(s, a.iid)?.mc || '').match(/\{X\}/g) || []).length;
    this.fire(s, 'cast', { pid, creature: this.is(s, a.iid, 'Creature'), instantSorcery: spellLike, spell: a.iid, targets, nth: cp.castN, mv: mvOnStack });
    // copie create dalla Tempesta (707.10): "cast or copy" si innesca una volta per ogni copia (ruling di Storm-Kiln Artist)
    for (let k = 0; k < stormCopies; k++) this.fire(s, 'copySpell', { pid, creature: false, instantSorcery: spellLike, spell: a.iid, targets, mv: mvOnStack });
    s.passes = 0;
    return this.afterAction(s);
  }

  activate(s, pid, a) {
    if (!this.canActivate(s, pid, a.iid, a.idx)) return { ok: false, why: 'cant_activate' };
    const o = s.objects[a.iid];
    const ab0 = this.info(s, a.iid).abilities[a.idx];
    if (ab0.modes && !ab0.modes[a.mode | 0]) return { ok: false, why: 'choose_mode' };
    const ab = ab0.modes ? { ...ab0, effects: ab0.modes[a.mode | 0] } : ab0;
    const c = ab.cost;
    const targets = a.targets || [];
    const specs = this.targetSpecs(ab.effects);
    if (ab.effects && (specs.length !== targets.length || specs.some((sp, i) => !this.validTarget(s, sp, targets[i], pid, a.iid)))) return { ok: false, why: 'bad_targets', specs };
    if (c.discard && (!a.discard || a.discard.length !== c.discard || a.discard.some((i) => !s.players[pid].hand.includes(i)))) return { ok: false, why: 'choose_discard', n: c.discard };
    if (c.sacrifice && (!a.sacrifice || !this.sacrificeOptions(s, pid, c.sacrifice, a.iid).includes(a.sacrifice))) return { ok: false, why: 'choose_sacrifice' };
    if (c.ninjutsu && !this.unblockedAttackers(s, pid).includes(a.ninjaReturn)) return { ok: false, why: 'choose_unblocked' };
    if (c.tapCreature && (!a.tapCreature || a.tapCreature === a.iid || s.objects[a.tapCreature]?.tapped || !this.creatures(s, pid).includes(a.tapCreature))) return { ok: false, why: 'choose_tap' };
    const plan = this.planPayment(s, pid, ab.powerUp ? this.powerUpCost(s, a.iid, c.mana) : c.mana, 0, 0, c.tap ? a.iid : null);
    if (!plan) return { ok: false, why: 'cant_pay' };
    if (ab.powerUp) o.poweredUp = true;
    this.pay(s, pid, plan);
    if (c.tap) o.tapped = true;
    if (c.life) this.loseLife(s, pid, c.life);
    if (c.energy) s.players[pid].energy -= c.energy;
    if (c.removeCounters) o.counters -= c.removeCounters;
    if (c.removeNamed) o.named = { ...o.named, [c.removeNamed.kind]: o.named[c.removeNamed.kind] - c.removeNamed.n };
    if (c.tapCreature) s.objects[a.tapCreature].tapped = true;
    // Ninjutsu (702.49a/c): si rivela la carta e si riporta in mano un attaccante non bloccato; il Ninja attaccherà lo stesso giocatore o permanente
    const ninja = c.ninjutsu ? { target: { ...s.combat.targets[a.ninjaReturn] } } : undefined;
    if (c.ninjutsu) { this.log(s, 'reveal', { pid, cid: o.cid }); this.move(s, a.ninjaReturn, 'hand'); }
    if (c.crew) for (const i of this.crewChoice(s, pid, a.iid, c.crew) || []) s.objects[i].tapped = true;
    if (c.saddle) for (const i of this.crewChoice(s, pid, a.iid, c.saddle) || []) s.objects[i].tapped = true;
    if (c.tapOther) {
      const pick = (a.tapOther || []).filter((i) => this.tapOtherChoice(s, pid, c, a.iid).includes(i));
      for (const i of this.tapOtherChoice(s, pid, c, a.iid)) { if (pick.length >= (c.tapOther.n || 1)) break; if (!pick.includes(i)) pick.push(i); }
      for (const i of pick.slice(0, c.tapOther.n || 1)) s.objects[i].tapped = true;
    }
    for (const i of a.discard || []) this.discardCard(s, i);
    if (c.sacrifice) this.move(s, a.sacrifice, 'graveyard');
    if (ab.loyalty) {
      const lc = c.loyalty === '+X' ? (a.x | 0) : c.loyalty === '-X' ? -(a.x | 0) : c.loyalty;
      o.loyalty = (o.loyalty || 0) + lc;
      o.used = { ...(o.used || {}), loyalty: s.turn };
    }
    if (ab.once) o.used = { ...(o.used || {}), [a.idx]: s.turn };
    const cid = o.cid, tokenName = o.token?.n;
    if (c.sacSelf) this.move(s, a.iid, 'graveyard');
    if (c.discardSelf) { this.discardCard(s, a.iid); this.log(s, 'discardN', { pid, n: 1 }); }
    if (c.exileSelfGy || c.exileSelf) this.move(s, a.iid, 'exile');
    if (ab.mana) { // abilità di mana: niente pila (605.3)
      const add = ab.mana.produce || (ab.mana.pairs ? ab.mana.pairs[a.pair | 0] : Array(ab.mana.n || 1).fill(a.color && ab.mana.choice.includes(a.color) ? a.color : ab.mana.choice[0]));
      for (const col of add) s.players[pid].pool[col]++;
      this.log(s, 'mana', { pid, cid, name: tokenName, mana: add.join('') });
      return this.afterAction(s);
    }
    // Stazione: la forza della creatura tappata si legge alla risoluzione; se ha lasciato il campo vale l'ultima nota (release notes di Edge of Eternities)
    const station = ab.station && c.tapCreature ? { iid: a.tapCreature, zc: s.objects[a.tapCreature].zc || 0, power: this.power(s, a.tapCreature) } : undefined;
    s.stack.push({ sid: s.nextStack++, kind: 'ability', source: a.iid, cid, tokenName, controller: pid, effects: ab.effects, text: ab.text, targets, x: a.x | 0, ...(station ? { station } : {}), ...(ninja ? { ninja } : {}) });
    this.wardCheck(s, s.stack[s.stack.length - 1]);
    this.log(s, 'activate', { pid, cid, name: tokenName });
    s.passes = 0;
    return this.afterAction(s);
  }

  pass(s, pid) {
    s.passes++;
    // 117.4: tutti i giocatori in partita passano di seguito
    if (s.passes >= this.aliveCount(s)) {
      s.passes = 0;
      if (s.stack.length) { this.resolveTop(s); s.priority = this.firstPrio(s); if (!s.decision) this.sba(s); }
      else this.nextStep(s);
    } else s.priority = this.nextAlive(s, pid); // 117.3d: al prossimo giocatore nell'ordine di turno
    return { ok: true };
  }
  afterAction(s) { this.sba(s); return { ok: true }; }

  // ------------------------------------------------------------- risoluzione
  resolveTop(s) {
    const it = s.stack.pop();
    if (!it) return;
    const specs = this.targetSpecs(it.effects);
    const chosen = specs.map((_, i) => it.targets[i]).filter((t) => t !== null);
    const allIllegal = chosen.length > 0 && specs.every((sp, i) => it.targets[i] === null || !this.validTarget(s, sp, it.targets[i], it.controller, it.source ?? it.iid));
    if (it.kind === 'spell') {
      const o = s.objects[it.iid];
      const permanent = !(this.is(s, it.iid, 'Instant') || this.is(s, it.iid, 'Sorcery'));
      if (allIllegal) { // 608.2b: tutti i bersagli non più validi, la magia non si risolve
        this.log(s, 'fizzle', { cid: o.cid });
        o.zone = 'temp'; this.toOwnerZone(s, it.iid, it.flashback ? 'exile' : 'graveyard');
        return;
      }
      if (permanent) {
        o.zone = 'temp';
        s.battlefield.push(it.iid);
        Object.assign(o, { zone: 'battlefield', sick: true, controller: it.controller, kicked: !!it.kicked });
        this.log(s, 'resolve', { cid: o.cid });
        if (this.info(s, it.iid).aura) { const t = it.targets[0]; if (t?.iid) o.attachedTo = t.iid; }
        this.enter(s, it.iid, it.controller, { x: it.x, escaped: !!it.escaped });
        if (it.dashed && o.zone === 'battlefield') {
          // Scatto (702.109a): rapidità finché resta sul campo; torna in mano al proprietario all'inizio della prossima sottofase finale
          o.dashed = true;
          o.mods.push({ kw: 'haste' });
          (s.delayed ||= []).push({ when: 'end', turn: s.step === 'end' || s.step === 'cleanup' ? s.turn + 1 : s.turn, controller: it.controller, source: it.iid, cid: o.cid, text: 'Dash', effects: [{ op: 'endFate', fate: 'hand', objs: [{ iid: it.iid, zc: o.zc || 0 }] }] });
          this.log(s, 'dash', { pid: it.controller, cid: o.cid });
        }
      } else {
        this.log(s, 'resolve', { cid: o.cid, manual: !it.effects });
        // Ascesa su istantaneo o stregoneria (702.131a): si controlla mentre la magia si risolve
        if (this.info(s, it.iid).ascend && !s.players[it.controller].blessing && s.battlefield.filter((i) => s.objects[i].controller === it.controller).length >= 10) this.giveBlessing(s, it.controller);
        // Ripagare (702.27a): pagato → in mano mentre si risolve; con Flashback resta comunque l'esilio
        o.zone = 'temp'; this.toOwnerZone(s, it.iid, it.flashback ? 'exile' : it.kicked && this.info(s, it.iid).buyback ? 'hand' : 'graveyard');
        if (it.effects) this.applyEffects(s, it.effects, it.targets, it.controller, it.iid, it.x, { kicked: it.kicked });
        else this.pushDecision(s, { kind: 'manualResolve', player: it.controller, cid: o.cid, text: it.manual });
      }
      return;
    }
    if (allIllegal) { this.log(s, 'fizzle', { cid: it.cid }); return; }
    this.log(s, 'resolveAbility', { cid: it.cid, name: it.tokenName });
    if (!it.effects) { this.pushDecision(s, { kind: 'manualResolve', player: it.controller, cid: it.cid, text: [it.text], ability: true }); return; }
    if (it.optional) { this.pushDecision(s, { kind: 'may', player: it.controller, cid: it.cid, text: it.text, rest: { effects: it.effects, targets: it.targets, controller: it.controller, source: it.source, x: it.x, ctx: { eventIid: it.eventIid, eventPid: it.eventPid, lki: it.lki } } }); return; }
    this.applyEffects(s, it.effects, it.targets, it.controller, it.source, it.x, { eventIid: it.eventIid, eventPid: it.eventPid, lki: it.lki, station: it.station, ninja: it.ninja });
  }
  toOwnerZone(s, iid, zone) {
    const o = s.objects[iid];
    if (o.isCommander) zone = 'command';
    Object.assign(o, { zone, mods: [], damage: 0, counters: 0, tapped: false, controller: o.owner });
    s.players[o.owner][zone].push(iid);
  }
  /** Oggetto dell'effetto: bersaglio scelto, la fonte stessa, l'oggetto dell'evento o quello a cui è attaccata. */
  subject(s, e, t, source, ctx) {
    if (e.target) return t;
    if (e.self) return s.objects[source]?.zone === 'battlefield' ? { iid: source } : null;
    if (e.ref === 'eventPlayer') return ctx.eventPid != null ? { player: ctx.eventPid } : null;
    if (e.ref === 'event' && !ctx.eventIid && ctx.last?.iid) return s.objects[ctx.last.iid]?.zone === 'battlefield' ? ctx.last : null;
    if (e.ref === 'event') return ctx.eventIid && s.objects[ctx.eventIid]?.zone === 'battlefield' ? { iid: ctx.eventIid } : null;
    if (e.ref === 'attached') { const a = s.objects[source]?.attachedTo; return a ? { iid: a } : null; }
    if (e.ref === 'created') { const c = ctx.created?.find((i) => s.objects[i]?.zone === 'battlefield'); return c ? { iid: c } : null; }
    return null;
  }
  applyEffects(s, effects, targets, controller, source, x, ctx = {}) {
    let ti = 0;
    for (let k = 0; k < effects.length; k++) {
      const e = effects[k];
      let t = null, t2 = null;
      if (e.op === 'fight') { t = e.a.target ? targets[ti++] : { iid: source }; t2 = targets[ti++]; }
      else if (e.target) t = targets[ti++];
      if (e.target && !this.validTarget(s, e.target, t, controller, source)) continue; // bersaglio non più valido (o nessuno): quella parte non accade
      const subj = this.subject(s, e, t, source, ctx);
      if (e.target && subj?.iid) ctx.last = subj;
      const n = this.value(s, e.n, x, ctx, controller);
      const rest = { effects: effects.slice(k + 1), targets: targets.slice(ti), controller, source, x, ctx };
      const pause = (d) => { this.pushDecision(s, { ...d, rest }); };
      switch (e.op) {
        case 'damage': if (subj) this.dealDamage(s, e.from === 'attached' ? s.objects[source]?.attachedTo : source, subj, n); break;
        case 'damageEach': {
          const who = e.who;
          const cre = (iid) => this.is(s, iid, 'Creature');
          for (const iid of [...s.battlefield]) {
            const oc = s.objects[iid].controller;
            let hit = false;
            if (/^creature( and each (player|planeswalker))?$/.test(who)) hit = cre(iid) || (/planeswalker/.test(who) && this.is(s, iid, 'Planeswalker'));
            else if (who === 'other creature') hit = cre(iid) && iid !== source;
            else if (/your opponents control|you don't control/.test(who) || who.startsWith('opponent and')) hit = cre(iid) && oc !== controller;
            else if (who === 'creature without flying') hit = cre(iid) && !this.kw(s, iid, 'flying');
            else if (who === 'creature with flying') hit = cre(iid) && this.kw(s, iid, 'flying');
            if (hit) this.dealDamage(s, source, { iid }, n);
          }
          if (/player/.test(who)) for (const p of this.apnap(s)) this.dealDamage(s, source, { player: p }, n);
          else if (who.startsWith('opponent')) for (const p of this.opps(s, controller)) this.dealDamage(s, source, { player: p }, n);
          break;
        }
        case 'destroy': if (subj?.iid && !this.kw(s, subj.iid, 'indestructible') && !this.useRegen(s, subj.iid) && !this.useUmbra(s, subj.iid)) this.move(s, subj.iid, 'graveyard'); break;
        case 'regenerate': if (subj?.iid) { s.objects[subj.iid].regen = (s.objects[subj.iid].regen || 0) + 1; this.log(s, 'regenShield', { cid: s.objects[subj.iid].cid }); } break;
        case 'gainControl': if (subj?.iid && s.objects[subj.iid].zone === 'battlefield') {
          const ob = s.objects[subj.iid];
          if (e.eot) ob.mods.push({ controlBack: ob.controller, eot: true });
          ob.controller = controller; ob.sick = true; ob.stolen = true;
          if (this.info(s, subj.iid).echo) ob.echoDue = true;
          this.log(s, 'gainControl', { pid: controller, cid: ob.cid });
        } break;
        case 'delayed': (s.delayed ||= []).push({ when: e.when, turn: s.turn + 1, controller, source, effects: e.effects }); break;
        case 'adapt': {
          const ob = s.objects[source];
          if (!ob || ob.zone !== 'battlefield') break;
          // 701.37a / 701.46a: "put N +1/+1 counters" (valgono i raddoppiatori di segnalini); "becomes monstrous" solo se lo diventa ora
          if (e.monstrous ? !ob.monstrous : ob.counters <= 0) { ob.counters += this.plusCounters(s, source, n); if (e.monstrous) { ob.monstrous = true; this.fire(s, 'monstrous', { iid: source, pid: ob.controller }); } }
          break;
        }
        case 'ifKicked': if (ctx.kicked || s.objects[source]?.kicked) { const r = { effects: [...e.then, ...effects.slice(k + 1)], targets: targets.slice(ti), controller, source, x, ctx }; this.continueRest(s, r); return; } break;
        case 'returnCounter': {
          const ob = s.objects[source];
          if (!ob || ob.zone !== 'graveyard') break;
          const had = ob.diedCounters || 0;
          if ((e.kind === 'persist' && had < 0) || (e.kind === 'undying' && had > 0)) break;
          this.move(s, source, 'battlefield');
          this.enter(s, source, ob.owner);
          s.objects[source].counters += e.kind === 'persist' ? -1 : 1;
          break;
        }
        case 'exile': if (subj?.iid) { this.move(s, subj.iid, 'exile'); if (s.objects[subj.iid]) ctx.exiled = [{ iid: subj.iid, zc: s.objects[subj.iid].zc || 0 }]; } break;
        case 'bounce': if (subj?.iid) this.move(s, subj.iid, 'hand'); break;
        case 'destroyAll': case 'exileAll': {
          const gone = [];
          for (const iid of [...s.battlefield]) {
            const w = e.what; const oc = s.objects[iid].controller;
            const ok = /^creatures$|^other creatures$/.test(w) ? this.is(s, iid, 'Creature') && !(w.startsWith('other') && iid === source)
              : /creatures you don't control|creatures your opponents control/.test(w) ? this.is(s, iid, 'Creature') && oc !== controller
                : w === 'artifacts' ? this.is(s, iid, 'Artifact') : w === 'enchantments' ? this.is(s, iid, 'Enchantment') : w === 'lands' ? this.is(s, iid, 'Land')
                  : w === 'planeswalkers' ? this.is(s, iid, 'Planeswalker') : w === 'artifacts and enchantments' ? this.is(s, iid, 'Artifact') || this.is(s, iid, 'Enchantment')
                    : w.startsWith('artifacts, creatures') ? this.is(s, iid, 'Artifact') || this.is(s, iid, 'Creature') || this.is(s, iid, 'Enchantment') : !this.is(s, iid, 'Land');
            if (!ok) continue;
            if (e.op === 'exileAll') gone.push(iid);
            else if (s.objects[iid]?.zone === 'battlefield' && !this.kw(s, iid, 'indestructible') && !this.useUmbra(s, iid)) gone.push(iid);
          }
          this.moveGroup(s, gone, e.op === 'exileAll' ? 'exile' : 'graveyard'); // tutti nello stesso momento
          break;
        }
        case 'toHand': if (subj?.iid) this.move(s, subj.iid, 'hand'); break;
        case 'reanimate': if (subj?.iid) { this.move(s, subj.iid, 'battlefield'); this.enter(s, subj.iid, controller); if (e.tapped) s.objects[subj.iid].tapped = true; ctx.created = [subj.iid]; } break;
        case 'draw': this.draw(s, t ? t.player : controller, n); break;
        case 'drawEach': for (const p of this.apnap(s)) this.draw(s, p, n); break;
        case 'discard': {
          // "each opponent discards": uno alla volta, in ordine di turno
          if (e.who === 'opponents' && !t) { this.continueRest(s, { ...rest, effects: [...this.opps(s, controller).filter((q) => q !== controller).map((q) => ({ ...e, who: 'pid', pid: q })), ...rest.effects] }); return; }
          const who = t ? t.player : e.ref === 'eventPlayer' && ctx.eventPid != null ? ctx.eventPid : e.who === 'pid' ? e.pid : controller;
          if (s.players[who]?.lost) break;
          const hand = s.players[who].hand;
          if (!hand.length || !n) break;
          if (hand.length <= n) { if (e.tally) ctx.conniveNonland = hand.filter((i) => !this.is(s, i, 'Land')).length; for (const i of [...hand]) this.discardCard(s, i); break; }
          pause({ kind: 'discardEffect', player: who, n, ...(e.tally ? { tally: true } : {}) });
          return;
        }
        case 'discardHand': for (const i of [...s.players[controller].hand]) this.discardCard(s, i); break;
        case 'gain': this.gainLife(s, controller, n); break;
        case 'loseLife': {
          s.lastLost = 0;
          const victims = e.each ? s.players.filter((p) => p.pid !== controller && !p.lost) : t ? [s.players[t.player]] : e.ref === 'eventPlayer' && ctx.eventPid != null ? [s.players[ctx.eventPid]]
            : e.ref === 'targetCtl' && ctx.targetCtl != null && !s.players[ctx.targetCtl]?.lost ? [s.players[ctx.targetCtl]] : [];
          for (const p of victims) { this.loseLife(s, p.pid, n); s.lastLost += n; }
          break;
        }
        case 'loseLifeSelf': this.loseLife(s, controller, n); break;
        case 'loseLifeAll': for (const p of s.players) if (!p.lost) this.loseLife(s, p.pid, n); break;
        case 'pump': if (subj?.iid) s.objects[subj.iid].mods.push({ p: signed(e.p, x), t: signed(e.t, x), kw: e.kw, kw2: e.kw2, eot: true }); break;
        case 'pumpAll': for (const iid of e.attacking ? (s.combat?.attackers || []).filter((i) => s.objects[i]?.zone === 'battlefield') : e.all ? s.battlefield.filter((i) => this.is(s, i, 'Creature')) : (e.theirs ? this.opps(s, controller).flatMap((q) => this.creatures(s, q)) : this.creatures(s, controller))) if (!(e.subtype && !this.matchesWord(s, iid, e.subtype)) && !(e.other && iid === source)) s.objects[iid].mods.push({ p: signed(e.p, x), t: signed(e.t, x), kw: e.kw, kw2: e.kw2, eot: true }); break;
        case 'grant': if (subj?.iid) s.objects[subj.iid].mods.push({ kw: e.kw, kw2: e.kw2, eot: true }); break;
        // "It gains haste." senza durata (611.2a): dura finché l'oggetto resta sul campo (un nuovo oggetto non ne è toccato, 400.7)
        case 'grantPerm': if (ctx.created?.length) for (const i of ctx.created) if (s.objects[i]?.zone === 'battlefield') s.objects[i].mods.push({ kw: e.kw, kw2: e.kw2 }); break;
        // Rinforzo (702.165a): segnalini sul bersaglio; se è un'altra creatura ottiene fino alla fine del turno le abilità stampate sotto il Rinforzo
        case 'backup': {
          if (!subj?.iid || s.objects[subj.iid]?.zone !== 'battlefield') break;
          s.objects[subj.iid].counters += this.plusCounters(s, subj.iid, n);
          if (subj.iid === source) break;
          for (const k2 of e.kws || []) s.objects[subj.iid].mods.push({ kw: k2, eot: true });
          if (e.manualText) { pause({ kind: 'manualResolve', player: controller, cid: s.objects[source]?.cid ?? null, name: s.objects[source]?.token?.n, text: [e.manualText], step: true }); return; }
          break;
        }
        case 'counter': {
          const it = s.stack.find((z) => z.sid === t.stack);
          if (it) ctx.targetCtl = it.controller; // per "Its controller loses N life", anche se poi non viene neutralizzata
          if (it && it.kind === 'spell' && this.info(s, it.iid).uncounterable) { this.log(s, 'uncounterable', { cid: s.objects[it.iid].cid }); break; }
          if (it && it.kind === 'ability' && e.unless == null) { s.stack.splice(s.stack.indexOf(it), 1); this.log(s, 'countered', { cid: it.cid }); break; }
          if (it && e.unless != null) {
            // "a meno che il suo controllore paghi {N}": decide chi ha lanciato la magia
            const due = this.value(s, e.unless, x, ctx, controller);
            if (due > 0 && this.planPayment(s, it.controller, `{${due}}`)) { pause({ kind: 'payOrCounter', player: it.controller, sid: it.sid, n: due, cid: it.kind === 'spell' ? s.objects[it.iid].cid : it.cid }); return; }
          }
          // a meno che paghi N punti vita: possibile solo con almeno N punti vita (119.4)
          if (it && e.unlessLife && s.players[it.controller].life >= e.unlessLife) { pause({ kind: 'payOrCounter', player: it.controller, sid: it.sid, n: e.unlessLife, life: true, cid: it.kind === 'spell' ? s.objects[it.iid].cid : it.cid }); return; }
          if (it && it.kind === 'ability') { s.stack.splice(s.stack.indexOf(it), 1); this.log(s, 'countered', { cid: it.cid }); }
          else if (it) { s.stack.splice(s.stack.indexOf(it), 1); this.toOwnerZone(s, it.iid, it.flashback ? 'exile' : 'graveyard'); this.log(s, 'countered', { cid: s.objects[it.iid].cid }); }
          break;
        }
        case 'tap':
          if (subj?.iid) {
            s.objects[subj.iid].tapped = true;
            // "tap ... and put a stun counter on it": il segnalino va anche su una creatura già tappata (ruling di Sharae of Numbing Depths)
            if (e.stun) this.addStun(s, subj.iid, e.stun);
          }
          break;
        case 'stun': if (subj?.iid) this.addStun(s, subj.iid, n); break;
        case 'connive': {
          // 701.50a/d: chi controlla il permanente pesca N carte, poi scarta N carte, poi un segnalino +1/+1 per ogni carta non terra scartata.
          // 701.50b: se ha già lasciato il campo trama comunque (pesca e scarta), ma il segnalino non va su niente (ruling di Raffine's Informant)
          const me = s.objects[source];
          ctx.conniveNonland = 0;
          this.continueRest(s, { ...rest, effects: [{ op: 'draw', n: e.n }, { op: 'discard', n: e.n, who: 'you', tally: true }, { op: 'conniveCounters', iid: source, zc: me?.zone === 'battlefield' ? (me.zc || 0) : null }, ...rest.effects] });
          return;
        }
        case 'conniveCounters': {
          const me = s.objects[e.iid];
          if (e.zc != null && me?.zone === 'battlefield' && (me.zc || 0) === e.zc && ctx.conniveNonland > 0) me.counters += this.plusCounters(s, e.iid, ctx.conniveNonland);
          break;
        }
        case 'untap': if (subj?.iid) this.untapObj(s, subj.iid); break;
        case 'untapAll': for (const iid of [...s.battlefield]) if (s.objects[iid].controller === controller && (e.what === 'permanents' || this.is(s, iid, e.what === 'lands' ? 'Land' : 'Creature'))) this.untapObj(s, iid); break;
        case 'tapAll': for (const q of this.opps(s, controller)) for (const iid of this.creatures(s, q)) s.objects[iid].tapped = true; break;
        case 'counters': if (subj?.iid && s.objects[subj.iid]?.zone === 'battlefield') s.objects[subj.iid].counters += e.minus ? -Math.abs(n) : this.plusCounters(s, subj.iid, n); break;
        case 'countersAll': for (const iid of this.creatures(s, controller)) if (!(e.other && iid === source)) s.objects[iid].counters += this.plusCounters(s, iid, n); break;
        case 'token': ctx.created = []; for (let k2 = 0; k2 < n * this.tokenMult(s, controller); k2++) ctx.created.push(this.makeToken(s, controller, e)); break;
        case 'tokenArt': ctx.created = []; for (let k2 = 0; k2 < n * this.tokenMult(s, controller); k2++) ctx.created.push(this.makeArtifactToken(s, controller, e.kind, e.tapped)); break;
        case 'unlessPays': {
          // "... a meno che quel giocatore paghi {N}": decide l'avversario (Rhystic Study, Smothering Tithe)
          const payer = ctx.eventPid != null && ctx.eventPid !== controller ? ctx.eventPid : this.nextAlive(s, controller);
          if (payer === controller || s.players[payer].lost) { this.applyEffects(s, e.then, [], controller, source, 0, ctx); break; }
          if (this.planPayment(s, payer, `{${e.n}}`)) { pause({ kind: 'payOrElse', player: payer, n: e.n, cid: s.objects[source]?.cid ?? null, then: e.then, controller, source }); return; }
          this.applyEffects(s, e.then, [], controller, source, 0, ctx);
          break;
        }
        case 'dig': {
          const lib = s.players[controller].library;
          const top = lib.slice(0, e.n);
          if (!top.length) break;
          const f = e.filter;
          const word = (w) => (w === 'permanent' ? !this.is(s, iid0, 'Instant') && !this.is(s, iid0, 'Sorcery') : this.matchesWord(s, iid0, w));
          let iid0;
          const ok = (iid) => { iid0 = iid; return !f || f.split(/ or |, /).some((part) => part.split(' ').filter((w) => w && w !== 'card').every(word)); };
          const options = top.filter(ok);
          const k = e.count === 'all' ? options.length : Number(e.count) || 1;
          pause({ kind: 'search', player: controller, n: k, upTo: !!f, to: e.to === 'bf' ? 'battlefield' : 'hand', tapped: !!e.tapped, options: options.map((iid) => ({ iid, cid: s.objects[iid].cid })), dig: top });
          return;
        }
        case 'returnSelf': {
          const ob = s.objects[source];
          if (!ob || ob.zone !== 'graveyard') break;
          if (ctx.lki?.zcAfter != null && ob.zc !== ctx.lki.zcAfter) break; // nel frattempo ha cambiato zona: è un oggetto nuovo (400.7)
          this.move(s, source, e.to);
          if (e.to === 'battlefield') { this.enter(s, source, ob.owner); if (e.tapped) ob.tapped = true; ctx.created = [source]; }
          break;
        }
        case 'exileUntil': {
          const src = s.objects[source];
          if (!subj?.iid || src?.zone !== 'battlefield') break;
          this.move(s, subj.iid, 'exile');
          if (s.objects[subj.iid]) src.linked = [...(src.linked || []), subj.iid];
          break;
        }
        case 'impulse': {
          const lib = s.players[controller].library;
          for (const i of lib.slice(0, n)) { this.move(s, i, 'exile'); s.objects[i].playable = e.until === 'next' ? { pid: controller, ownTurn: (s.players[controller].turnsTaken || 0) + 1 } : { pid: controller, until: s.turn }; }
          this.log(s, 'impulse', { pid: controller, n });
          break;
        }
        case 'transform': {
          const ob = s.objects[source];
          const c = ob && this.db.byId.get(ob.cid);
          if (ob?.zone === 'battlefield' && c?.faces?.[1]) { ob.face = ob.face ? 0 : 1; this.log(s, 'transform', { cid: ob.cid }); }
          break;
        }
        case 'proliferate': {
          // scelta abituale: segnalini dei tuoi permanenti (+1/+1, fedeltà), -1/-1 su quelli avversari, veleno agli avversari
          for (const iid of s.battlefield) {
            const ob = s.objects[iid];
            const mine = ob.controller === controller;
            if (mine && ob.counters > 0) ob.counters++;
            if (mine && ob.time > 0) ob.time++; // segnalini tempo dei tuoi permanenti (scelta lecita: si può scegliere chi ha segnalini)
            else if (!mine && ob.counters < 0) ob.counters--;
            if (mine && this.is(s, iid, 'Planeswalker')) ob.loyalty = (ob.loyalty || 0) + 1;
            if (mine && ob.levelCtr > 0) ob.levelCtr++; // segnalini livello dei tuoi permanenti
            // un segnalino di ogni tipo già presente (701.34a), tranne gli stordimento sui tuoi permanenti (si può scegliere di non aggiungerli)
            if (mine) for (const k of Object.keys(ob.named || {})) if (ob.named[k] > 0 && k !== 'stun') ob.named = { ...ob.named, [k]: ob.named[k] + 1 };
            if (!mine && (ob.named?.stun || 0) > 0) ob.named = { ...ob.named, stun: ob.named.stun + 1 }; // stordimento sui permanenti avversari
          }
          for (const q of this.opps(s, controller)) if (s.players[q].poison) s.players[q].poison++;
          this.log(s, 'proliferate', { pid: controller });
          break;
        }
        case 'monarch': s.monarch = controller; this.log(s, 'monarch', { pid: controller }); break;
        case 'fog': s.fog = s.turn; this.log(s, 'fog', { pid: controller }); break;
        case 'exileGy': if (t?.player != null) { for (const i of [...s.players[t.player].graveyard]) this.move(s, i, 'exile'); } break;
        case 'kwCounter': if (subj?.iid) { const ob = s.objects[subj.iid]; ob.kwCounters = [...(ob.kwCounters || []), e.kw]; } break;
        case 'livingWeapon': {
          // pedina Germe 0/0 nera, poi l'Equipaggiamento le si attacca
          const before = new Set(s.battlefield);
          this.makeToken(s, controller, { p: 0, t: 0, colors: ['B'], subtypes: 'Phyrexian Germ', kws: [] });
          const germ = s.battlefield.find((i) => !before.has(i));
          if (germ && s.objects[source]?.zone === 'battlefield') s.objects[source].attachedTo = germ;
          break;
        }
        case 'ninjutsu': {
          // 702.49a/c: dalla mano sul campo tappata e attaccante; 508.4: non è stata dichiarata attaccante (niente inneschi di attacco);
          // 508.4a: se ciò che attaccherebbe non c'è più entra senza attaccare
          const me = s.objects[source];
          if (!me || me.zone !== 'hand' || me.owner !== controller) break;
          this.move(s, source, 'battlefield');
          this.enter(s, source, controller);
          me.tapped = true;
          const tg = ctx.ninja?.target;
          const ok = s.combat && tg && (tg.player != null ? !s.players[tg.player].lost : s.objects[tg.iid]?.zone === 'battlefield');
          if (ok && s.objects[source]?.zone === 'battlefield') { me.attacking = true; me.attackTarget = tg; s.combat.attackers.push(source); s.combat.targets[source] = tg; }
          break;
        }
        case 'station': {
          // 702.184a: segnalini carica pari alla forza della creatura tappata; con forza 0 o negativa nessun segnalino
          const me = s.objects[source];
          const st = ctx.station;
          if (!me || me.zone !== 'battlefield' || !st) break;
          const ob = s.objects[st.iid];
          const pw = ob && ob.zone === 'battlefield' && (ob.zc || 0) === st.zc ? this.power(s, st.iid) : st.power;
          if (pw <= 0) break;
          me.named = { ...(me.named || {}), charge: ((me.named || {}).charge || 0) + pw * this.counterMult(s, me.controller) };
          this.log(s, 'namedCounter', { cid: me.cid, kind: 'charge', n: me.named.charge });
          break;
        }
        case 'animateSelf': if (s.objects[source]?.zone === 'battlefield') s.objects[source].mods.push({ animated: true, eot: true }); break;
        case 'evolve': {
          const me = s.objects[source], ent = ctx.eventIid && s.objects[ctx.eventIid];
          if (me?.zone === 'battlefield' && ent?.zone === 'battlefield' && (this.power(s, ctx.eventIid) > this.power(s, source) || this.toughness(s, ctx.eventIid) > this.toughness(s, source))) me.counters++;
          break;
        }
        case 'mayCost': {
          // costo facoltativo: si chiede solo se si può pagare
          const c = e.cost;
          const can = (c.mana ? !!this.planPayment(s, controller, c.mana) : true) && (c.life ? s.players[controller].life >= c.life : true)
            && (c.sacrifice ? this.sacrificeOptions(s, controller, c.sacrifice, source).length > 0 : true) && (c.discard ? s.players[controller].hand.length >= c.discard : true)
            && (c.exileGy ? s.players[controller].graveyard.length >= 1 : true) && (c.energy ? (s.players[controller].energy || 0) >= c.energy : true)
            && (c.sacSelf ? s.objects[source]?.zone === 'battlefield' && s.objects[source].controller === controller : true);
          if (!can) break;
          pause({ kind: 'mayCost', player: controller, cid: s.objects[source]?.cid ?? null, name: s.objects[source]?.token?.n, cost: c, then: e.then, source });
          return;
        }
        case 'mayDo': {
          // "you may draw N cards. If you do, ...": se la biblioteca non basta l'esito di "If you do" non è chiaro (608.2d) → passo guidato
          const need = e.effects.reduce((a, f) => a + (f.op === 'draw' ? this.value(s, f.n, x, ctx, controller) : 0), 0);
          if (s.players[controller].library.length < need) { pause({ kind: 'manualResolve', player: controller, cid: s.objects[source]?.cid ?? null, name: s.objects[source]?.token?.n, text: [e.text], step: true }); return; }
          pause({ kind: 'may', player: controller, cid: s.objects[source]?.cid ?? null, text: e.text, then: [...e.effects, ...e.then], orElse: true });
          return;
        }
        case 'renown': {
          // Fama (702.112): "if it isn't renowned" si ricontrolla alla risoluzione; se ha lasciato il campo non diventa famosa
          const me = s.objects[source];
          if (me?.zone !== 'battlefield' || me.renowned) break;
          me.counters += this.plusCounters(s, source, n);
          me.renowned = true;
          this.log(s, 'renowned', { cid: me.cid });
          this.fire(s, 'renowned', { iid: source, pid: me.controller });
          break;
        }
        case 'namedCounter': {
          const me = s.objects[source];
          if (me?.zone !== 'battlefield') break;
          me.named = { ...(me.named || {}), [e.kind]: ((me.named || {})[e.kind] || 0) + e.n * this.counterMult(s, me.controller) };
          this.log(s, 'namedCounter', { cid: me.cid, kind: e.kind, n: me.named[e.kind] });
          break;
        }
        case 'flickerReturn': {
          const back = (ctx.exiled || []).filter((r) => { const ob = s.objects[r.iid]; return ob && (ob.zc || 0) === r.zc && (ob.zone === 'exile' || (ob.zone === 'command' && ob.isCommander)); });
          if (!back.length) break;
          if (e.delayed) { (s.delayed ||= []).push({ when: 'end', turn: s.step === 'end' || s.step === 'cleanup' ? s.turn + 1 : s.turn, controller, source, cid: s.objects[source]?.cid ?? null, text: 'Return', effects: [{ op: 'flickerBack', objs: back }] }); break; }
          if (this.flickerBack(s, back, controller, pause)) return;
          break;
        }
        case 'flickerBack': if (this.flickerBack(s, e.objs, controller, pause)) return; break;
        case 'levelUp': {
          // Salire di livello (702.87a): un segnalino livello; valgono i raddoppiatori di segnalini generici (122.6)
          const me = s.objects[source];
          if (me?.zone !== 'battlefield') break;
          me.levelCtr = (me.levelCtr || 0) + this.counterMult(s, me.controller);
          this.log(s, 'levelUp', { cid: me.cid, n: me.levelCtr });
          break;
        }
        case 'classLevel': {
          // 717.2a: "This Class's level becomes N"; poi si innescano i "When this Class becomes level N" ora attivi
          const me = s.objects[source];
          if (me?.zone !== 'battlefield') break;
          me.classLevel = e.n;
          this.log(s, 'classLevel', { cid: me.cid, n: e.n });
          this.info(s, source).triggers.forEach((tr) => { if (this.matches(s, source, tr, 'classLevel', { iid: source, pid: me.controller, level: e.n })) this.queue(s, source, tr, me.controller, { eventIid: source }); });
          break;
        }
        case 'fade': {
          // Dissolvenza (702.32a): togli un segnalino dissolvenza; se non puoi, sacrifica il permanente
          const me = s.objects[source];
          if (me?.zone !== 'battlefield') break;
          if ((me.fade || 0) > 0) me.fade--;
          else this.move(s, source, 'graveyard');
          break;
        }
        case 'fabricate': {
          // Fabbricare (702.123a): si sceglie alla risoluzione; se i segnalini non si possono mettere (es. ha lasciato il campo) si creano i Servi (ruling di Glint-Sleeve Artisan)
          const me = s.objects[source];
          if (me?.zone === 'battlefield') { pause({ kind: 'fabricate', player: controller, n, source, cid: me.cid, name: me.token?.n }); return; }
          for (let k2 = 0; k2 < n * this.tokenMult(s, controller); k2++) this.makeToken(s, controller, SERVO);
          break;
        }
        case 'vanish': {
          // Svanire (702.63a): "if it has a time counter on it" si ricontrolla alla risoluzione; togliere l'ultimo fa innescare il sacrificio
          const me = s.objects[source];
          if (me?.zone !== 'battlefield' || !(me.time > 0)) break;
          me.time--;
          if (me.time === 0) this.queue(s, source, { ev: 'lastTime', effects: [{ op: 'sacSelf' }], text: 'Vanishing' }, me.controller, {});
          break;
        }
        case 'exileTop': {
          const lib = s.players[controller].library;
          const top = lib.slice(0, n);
          for (const i of top) this.move(s, i, 'exile');
          if (top.length) this.log(s, 'exileTop', { pid: controller, n: top.length });
          break;
        }
        case 'coinFlip': {
          // 705.2: chi lancia la moneta sceglie testa o croce e vince se indovina (esito 1 su 2). Con un permanente che cambia
          // i lanci o ne dipende (705.3, "If you would flip a coin...", "Whenever you win a coin flip...") in una riga che il motore non capisce, il lancio resta a mano
          const alters = s.battlefield.some((i) => { const inf = this.info(s, i); return [...inf.manual, ...inf.guided].some((l) => /\bflip/i.test(l) && !/(?:^|[,:] )flip a coin\b/i.test(l)); });
          if (alters) { pause({ kind: 'manualResolve', player: controller, cid: s.objects[source]?.cid ?? null, name: s.objects[source]?.token?.n, text: [e.text], step: true }); return; }
          const won = rnd(2) === 0;
          this.log(s, won ? 'flipWin' : 'flipLose', { pid: controller });
          const r = { effects: [...(won ? e.win : e.lose), ...effects.slice(k + 1)], targets: targets.slice(ti), controller, source, x, ctx };
          this.continueRest(s, r);
          return;
        }
        case 'manualStep': {
          // frase che il motore non sa eseguire: il giocatore la applica con gli strumenti manuali, poi si continua
          pause({ kind: 'manualResolve', player: controller, cid: s.objects[source]?.cid ?? null, name: s.objects[source]?.token?.n, text: [e.text], step: true });
          return;
        }
        case 'speedUp': {
          // 702.179d: "if your speed is less than 4" si ricontrolla alla risoluzione
          const pl = s.players[controller];
          if ((pl.speed || 0) < 4) { pl.speed = (pl.speed || 0) + 1; this.log(s, 'speed', { pid: controller, n: pl.speed }); }
          break;
        }
        case 'explore': {
          // 701.44a: rivela la prima carta; terra → in mano; altrimenti segnalino +1/+1 sul permanente che esplora e la carta
          // può andare al cimitero. Ruling (Merfolk Branchwalker, Path of Discovery): se ha lasciato il campo esplora lo stesso
          // ma niente segnalino; con il grimorio vuoto riceve comunque il segnalino.
          const ex = e.self ? source : e.ref === 'event' ? (ctx.eventIid || ctx.last?.iid) : null;
          if (!ex || !s.objects[ex]) break;
          const onBf = s.objects[ex].zone === 'battlefield';
          const lib = s.players[controller].library;
          const top = lib[0];
          this.log(s, top ? 'explore' : 'exploreNone', { pid: controller, cid: s.objects[ex].cid, name: s.objects[ex].token?.n, ...(top ? { to: s.objects[top].cid } : {}) });
          const land = top && this.is(s, top, 'Land');
          if (land) this.move(s, top, 'hand');
          else if (onBf) s.objects[ex].counters += this.plusCounters(s, ex, 1);
          this.fire(s, 'explores', { iid: ex, pid: controller });
          if (top && !land) { pause({ kind: 'scry', op: 'explore', player: controller, iids: [top] }); return; }
          break;
        }
        case 'scry': case 'surveil': {
          const iids = s.players[controller].library.slice(0, n);
          if (!iids.length) break;
          pause({ kind: 'scry', op: e.op, player: controller, iids });
          return;
        }
        case 'mill': {
          const victims = t ? [t.player] : e.who === 'opponents' ? this.opps(s, controller) : [controller];
          for (const v of victims) for (let k2 = 0; k2 < n; k2++) { const iid = s.players[v].library[0]; if (iid) this.move(s, iid, 'graveyard'); }
          break;
        }
        case 'search': {
          const lib = s.players[controller].library;
          const options = lib.filter((iid) => this.searchMatch(s, iid, e.filter));
          if (!options.length) { shuffle(lib); this.log(s, 'searchNone', { pid: controller }); break; }
          pause({ kind: 'search', player: controller, n: e.n, upTo: e.upTo, to: e.to, tapped: e.tapped, options: options.map((iid) => ({ iid, cid: s.objects[iid].cid })) });
          return;
        }
        case 'fight': {
          const a = t?.iid, b = t2?.iid;
          if (!a || !b || s.objects[a]?.zone !== 'battlefield' || s.objects[b]?.zone !== 'battlefield') break;
          const pa = this.power(s, a), pb = this.power(s, b);
          this.dealDamage(s, a, { iid: b }, pa);
          this.dealDamage(s, b, { iid: a }, pb);
          break;
        }
        case 'addMana': for (const c of e.mana) s.players[controller].pool[c]++; break;
        case 'addManaChoice': {
          if (s.players[controller].lost) break;
          if (e.options.length === 1) { s.players[controller].pool[e.options[0]]++; break; }
          pause({ kind: 'chooseColor', player: controller, mana: true, cid: s.objects[source]?.cid ?? null, options: e.options });
          return;
        }
        case 'sacrifice': {
          const who = e.who === 'you' ? [controller] : e.who === 'each player' ? this.apnap(s) : t ? [t.player] : this.apnap(s).filter((q) => q !== controller);
          const pend = [];
          for (const pid of who) {
            const opts = this.sacrificeOptions(s, pid, { what: e.what, another: e.another }, source);
            if (opts.length <= n) { for (const i of opts) this.move(s, i, e.dest || 'graveyard'); continue; }
            pend.push({ pid, n, what: e.what });
          }
          if (!pend.length) break;
          pause({ kind: 'sacrifice', player: pend[0].pid, n: pend[0].n, what: pend[0].what, another: e.another, except: source, dest: e.dest, pending: pend.slice(1) });
          return;
        }
        case 'sacSelf': if (s.objects[source]?.zone === 'battlefield') this.move(s, source, 'graveyard'); break;
        case 'stateSac': if (s.objects[source]?.zone === 'battlefield' && s.objects[source].controller === controller) this.move(s, source, 'graveyard'); break;
        case 'attach': {
          const src = s.objects[source];
          if (subj?.iid && src?.zone === 'battlefield') { src.attachedTo = subj.iid; this.log(s, 'attach', { cid: src.cid, to: s.objects[subj.iid].cid }); }
          break;
        }
        case 'energy': s.players[controller].energy = (s.players[controller].energy || 0) + n; this.log(s, 'energy', { pid: controller, n }); break;
        case 'prevent': {
          const h = subj?.player != null ? s.players[subj.player] : subj?.iid && s.objects[subj.iid]?.zone === 'battlefield' ? s.objects[subj.iid] : null;
          if (h && n > 0) h.prevent = { n: (h.prevent?.turn === s.turn ? h.prevent.n : 0) + n, turn: s.turn };
          break;
        }
        case 'sacUnless': {
          // "sacrifice ~ unless you pay ...": solo il proprio permanente; se non si può pagare, si sacrifica
          const ob = s.objects[source];
          if (ob?.zone !== 'battlefield' || ob.controller !== controller) break;
          if (!this.planPayment(s, controller, e.mana)) { this.move(s, source, 'graveyard'); this.log(s, 'sacrificed', { pid: controller, n: 1 }); break; }
          pause({ kind: 'mayCost', player: controller, cid: ob.cid, name: ob.token?.n, cost: { mana: e.mana }, then: [], otherwise: [{ op: 'sacSelf' }], source });
          return;
        }
        case 'exploitCheck': {
          // ruling di Sidisi: se la creatura con sfruttare non è sul campo quando l'abilità si risolve, l'altra abilità non si innesca
          const ob = s.objects[source];
          ctx.exploitOk = ob?.zone === 'battlefield';
          ctx.exploitTr = ctx.exploitOk ? this.info(s, source).triggers.filter((tr) => tr.ev === 'exploits') : [];
          break;
        }
        case 'exploited': {
          // 702.110b: "exploits a creature" (anche sacrificando se stessa: ruling di Sidisi)
          if (!ctx.exploitOk) break;
          for (const tr of ctx.exploitTr || []) this.queue(s, source, tr, controller, {});
          break;
        }
        case 'saddle': { const ob = s.objects[source]; if (ob?.zone === 'battlefield') { ob.saddled = s.turn; this.log(s, 'saddled', { cid: ob.cid }); } break; } // fino alla fine del turno (702.171b)
        case 'echo': case 'cumulativeUpkeep': {
          // Eco: paga o sacrifica. Mantenimento cumulativo: un segnalino età, poi paga il costo per ogni segnalino o sacrifica
          const ob = s.objects[source];
          if (ob?.zone !== 'battlefield') break;
          let cost = e.mana;
          if (e.op === 'cumulativeUpkeep') { ob.age = (ob.age || 0) + 1; cost = e.mana.repeat(ob.age); }
          if (!this.planPayment(s, controller, cost)) { this.move(s, source, 'graveyard'); this.log(s, 'sacrificed', { pid: controller, n: 1 }); break; }
          pause({ kind: 'mayCost', player: controller, cid: ob.cid, name: ob.token?.n, cost: { mana: cost }, then: [], otherwise: [{ op: 'sacSelf' }], source });
          return;
        }
        case 'unearth': {
          const ob = s.objects[source];
          if (!ob || ob.zone !== 'graveyard') break;
          this.move(s, source, 'battlefield');
          this.enter(s, source, controller);
          ob.unearthed = true;
          ob.mods.push({ kw: 'haste' }); // senza scadenza: finché resta sul campo
          this.log(s, 'unearth', { pid: controller, cid: ob.cid });
          (s.delayed ||= []).push({ when: 'end', turn: s.step === 'end' || s.step === 'cleanup' ? s.turn + 1 : s.turn, controller, source, cid: ob.cid, text: 'Unearth', effects: [{ op: 'endFate', fate: 'exile', objs: [{ iid: source, zc: ob.zc }] }] });
          break;
        }
        case 'atEndStep': {
          const objs = (ctx.created || []).filter((i) => s.objects[i]?.zone === 'battlefield').map((i) => ({ iid: i, zc: s.objects[i].zc || 0 }));
          if (objs.length) (s.delayed ||= []).push({ when: 'end', turn: s.step === 'end' || s.step === 'cleanup' ? s.turn + 1 : s.turn, controller, source, cid: s.objects[source]?.cid ?? null, text: e.fate === 'exile' ? 'Exile' : 'Sacrifice', effects: [{ op: 'endFate', fate: e.fate, objs }] });
          break;
        }
        case 'endFate': for (const r of e.objs) {
          const ob = s.objects[r.iid];
          if (ob?.zone !== 'battlefield' || (ob.zc || 0) !== r.zc) continue; // è già un altro oggetto (400.7)
          if (e.fate === 'sacrifice' && ob.controller !== controller) continue; // si sacrificano solo i propri permanenti
          this.move(s, r.iid, e.fate === 'exile' ? 'exile' : e.fate === 'hand' ? 'hand' : 'graveyard');
        } break;
        case 'modular': {
          const k = ctx.lki?.counters || 0;
          if (subj?.iid && k > 0 && s.objects[subj.iid]?.zone === 'battlefield') s.objects[subj.iid].counters += this.plusCounters(s, subj.iid, k);
          break;
        }
        default: break;
      }
      if (s.winner != null) return;
    }
  }
  continueRest(s, rest) {
    if (rest && rest.effects.length) this.applyEffects(s, rest.effects, rest.targets, rest.controller, rest.source, rest.x, rest.ctx);
  }
  searchMatch(s, iid, f) {
    if (f.types && !f.types.some((ty) => this.is(s, iid, ty))) return false;
    if (f.basic && !this.is(s, iid, 'Basic')) return false;
    if (f.subtypes && !f.subtypes.some((st) => new RegExp(`\\b${st}\\b`).test(this.typeLine(s, iid)))) return false;
    if (f.maxMv != null && (this.card(s, iid).mv || 0) > f.maxMv) return false;
    return true;
  }
  makeToken(s, pid, e) {
    const kws = e.kws.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ');
    const ot = [kws, e.text].filter(Boolean).join('\n');
    const token = { id: `token:${e.p}/${e.t}/${e.subtypes}/${e.kws.join(',')}/${e.artifact ? 'a' : ''}/${e.text || ''}`, n: e.subtypes, tl: `Token ${e.artifact ? 'Artifact ' : ''}Creature — ${e.subtypes}`, p: String(e.p), t: String(e.t), c: e.colors, mc: '', ot };
    const iid = `o${s.nextId++}`;
    s.objects[iid] = { iid, cid: null, token, owner: pid, controller: pid, zone: 'battlefield', tapped: !!e.tapped, sick: true, damage: 0, counters: 0, mods: [], used: {} };
    s.battlefield.push(iid);
    this.fire(s, 'creatureEnters', { iid, pid, token: true });
    this.fire(s, 'permanentEnters', { iid, pid, token: true });
    return iid;
  }
  makeArtifactToken(s, pid, kind, tapped) {
    const token = tokenCard(kind);
    if (!token) return;
    const iid = `o${s.nextId++}`;
    s.objects[iid] = { iid, cid: null, token, owner: pid, controller: pid, zone: 'battlefield', tapped: !!tapped, sick: true, damage: 0, counters: 0, mods: [], used: {} };
    s.battlefield.push(iid);
    this.fire(s, 'permanentEnters', { iid, pid, token: true });
    return iid;
  }
  dealDamage(s, source, t, n, { combat = false } = {}) {
    if (!t || n <= 0) return 0;
    if (t.iid && this.protectedFrom(s, t.iid, source)) return 0; // la protezione previene il danno
    // scudi di prevenzione "i prossimi N danni in questo turno" (615.7)
    const holder = t.player != null ? s.players[t.player] : s.objects[t.iid];
    if (holder?.prevent && holder.prevent.turn === s.turn && holder.prevent.n > 0) {
      const stop = Math.min(n, holder.prevent.n);
      holder.prevent.n -= stop; n -= stop;
      this.log(s, 'prevented', { n: stop, cid: t.iid ? s.objects[t.iid].cid : undefined, pid: t.player });
      if (n <= 0) return 0;
    }
    const src = source && s.objects[source];
    const lifelink = src && src.zone === 'battlefield' && this.kw(s, source, 'lifelink');
    const ctrl = src ? src.controller : null;
    const infect = src && src.zone === 'battlefield' && this.kw(s, source, 'infect');
    if (t.player != null) {
      const pl = s.players[t.player];
      if (infect) pl.poison = (pl.poison || 0) + n; else this.loseLife(s, t.player, n);
      pl.damagedTurn = s.turn; // per Sete di sangue
      const toxic = combat && src ? this.info(s, source).toxic : 0;
      if (toxic) pl.poison = (pl.poison || 0) + toxic;
      if (combat && src && s.monarch === t.player && src.controller !== t.player) { s.monarch = src.controller; this.log(s, 'monarch', { pid: src.controller }); }
      if (combat && src?.isCommander) s.players[t.player].cmdDamage[src.cid] = (s.players[t.player].cmdDamage[src.cid] || 0) + n;
    } else {
      const o = s.objects[t.iid];
      if (!o || o.zone !== 'battlefield') return 0;
      if (this.is(s, t.iid, 'Planeswalker') && !this.is(s, t.iid, 'Creature')) o.loyalty = (o.loyalty || 0) - n; // 120.3c
      else if (infect || (src && this.kw(s, source, 'wither'))) o.counters -= n; // segnalini -1/-1 invece del danno
      else {
        o.damage += n;
        if (src && this.kw(s, source, 'deathtouch')) o.deathtouched = true;
      }
    }
    if (lifelink && ctrl != null) this.gainLife(s, ctrl, n);
    if (!combat) this.damageEvents(s, [{ src: source, t }]); // il danno da combattimento è un solo evento: lo gestisce combatDamage
    return n;
  }
  /** Inneschi "is dealt damage" (una volta sola anche con più fonti insieme: ruling di Boros Reckoner) e "deals damage to a player/an opponent". */
  damageEvents(s, list) {
    const seen = new Set();
    for (const { src, t } of list) {
      if (t.player != null) { if (src && !seen.has(`p${src}`)) { seen.add(`p${src}`); this.fire(s, 'dealsDamagePlayer', { src, pid: t.player }); } continue; }
      if (!seen.has(`v${t.iid}`)) { seen.add(`v${t.iid}`); this.fire(s, 'dealtDamage', { iid: t.iid }); }
    }
  }

  // ------------------------------------------------------------- azioni di stato (704)
  /**
   * Ascesa su un permanente (702.131b): in qualsiasi momento controlli dieci o più permanenti, ottieni la benedizione della città
   * per il resto della partita. Si controlla prima di togliere permanenti per le azioni di stato (ruling di Skymarcher Aspirant).
   */
  ascendCheck(s) {
    for (const p of s.players) {
      if (p.blessing || p.lost) continue;
      const mine = s.battlefield.filter((i) => s.objects[i].controller === p.pid);
      if (mine.length >= 10 && mine.some((i) => this.info(s, i).ascend)) this.giveBlessing(s, p.pid);
    }
  }
  giveBlessing(s, pid) { s.players[pid].blessing = true; this.log(s, 'blessing', { pid }); }
  sba(s) {
    this.ascendCheck(s);
    // 702.179a: chi controlla un permanente con "Start your engines!" e non ha velocità ottiene velocità 1 (azione di stato);
    // la velocità resta anche se poi perde quel permanente (release notes di Aetherdrift)
    for (const iid of s.battlefield) {
      const pl = s.players[s.objects[iid].controller];
      if (pl && pl.speed == null && !pl.lost && this.info(s, iid).startEngines) { pl.speed = 1; this.log(s, 'speed', { pid: pl.pid, n: 1 }); }
    }
    for (let loop = 0; loop < 30; loop++) {
      let changed = false;
      const dead = []; // 704.3: creature e planeswalker che muoiono per azioni di stato vanno al cimitero tutti insieme
      for (const iid of [...s.battlefield]) {
        const o = s.objects[iid];
        if (!o) continue;
        if (this.is(s, iid, 'Creature')) {
          const tough = this.toughness(s, iid);
          if (tough > 0 && (o.damage >= tough || (o.deathtouched && o.damage > 0)) && !this.kw(s, iid, 'indestructible') && (this.useRegen(s, iid) || this.useUmbra(s, iid))) { changed = true; continue; }
          if (tough <= 0 || ((o.damage >= tough || (o.deathtouched && o.damage > 0)) && !this.kw(s, iid, 'indestructible'))) {
            this.log(s, 'dies', { cid: o.cid, name: o.token?.n }); dead.push(iid); changed = true; continue;
          }
        }
        const chs = this.info(s, iid).chapters;
        if (chs && (o.lore || 0) >= Math.max(...Object.keys(chs).map(Number)) && !s.stack.some((it) => it.source === iid) && !s.trigQueue.some((q) => q.source === iid) && s.decision?.q?.source !== iid) {
          this.move(s, iid, 'graveyard'); changed = true; continue;
        }
        if (this.is(s, iid, 'Planeswalker') && !this.is(s, iid, 'Creature') && (o.loyalty || 0) <= 0) { this.log(s, 'dies', { cid: o.cid }); dead.push(iid); changed = true; continue; }
        // Aura non attaccata a niente → cimitero (704.5m)
        // (non mentre si sceglie cosa incantare, 303.4f, né per le Aure che il motore non sa attaccare: restano e si gestiscono a mano)
        if (this.is(s, iid, 'Aura') && !o.awaitingAttach && !(this.info(s, iid).auraManual && !o.attachedTo)) {
          const to = o.attachedTo && s.objects[o.attachedTo];
          if (!to || to.zone !== 'battlefield') { this.move(s, iid, 'graveyard'); changed = true; continue; }
        }
        // Equipaggiamento su qualcosa che non è più una creatura → si stacca (704.5n)
        if (o.attachedTo && this.is(s, iid, 'Equipment')) {
          const to = s.objects[o.attachedTo];
          if (!to || to.zone !== 'battlefield' || !this.is(s, o.attachedTo, 'Creature')) { o.attachedTo = null; changed = true; }
        }
      }
      this.moveGroup(s, dead, 'graveyard');
      // inneschi di stato (603.8): "When you control no Islands, sacrifice ~"; non si innescano di nuovo finché il precedente è in attesa
      for (const iid of s.battlefield) {
        const st = this.info(s, iid).stateSac;
        if (!st) continue;
        const ctl = s.objects[iid].controller;
        if (s.battlefield.some((i) => s.objects[i].controller === ctl && this.matchesWord(s, i, st.type))) continue;
        if (s.stack.some((it) => it.source === iid && it.effects?.[0]?.op === 'stateSac') || s.trigQueue.some((q) => q.source === iid && q.trig.ev === 'state')) continue;
        this.queue(s, iid, { ev: 'state', effects: [{ op: 'stateSac' }], text: st.text }, ctl, { eventIid: iid });
      }
      // regola delle leggende (704.5j): il giocatore sceglie quale tenere
      if (!s.decision) {
        for (const p of s.players) {
          const byName = {};
          for (const iid of s.battlefield) if (s.objects[iid].controller === p.pid && !s.objects[iid].token && this.is(s, iid, 'Legendary')) (byName[this.card(s, iid).n] ||= []).push(iid);
          const dup = Object.values(byName).find((l) => l.length > 1);
          if (dup) { s.decision = { kind: 'legend', player: p.pid, options: dup, cid: s.objects[dup[0]].cid }; break; }
        }
      }
      for (const p of s.players) {
        if (!p.lost && (p.life <= 0 || p.drewFromEmpty || Object.values(p.cmdDamage).some((d) => d >= 21))) { p.lost = true; this.log(s, 'lose', { pid: p.pid }); changed = true; }
      }
      for (const p of s.players) if (p.lost && !p.left) this.leaveGame(s, p.pid); // 800.4: la partita continua senza di lui
      if (!changed) break;
    }
    this.checkWinner(s);
    if (s.winner == null && !s.decision) this.flushTriggers(s);
  }
  checkWinner(s) {
    for (const p of s.players) if (!p.lost && (p.poison || 0) >= 10) { p.lost = true; this.log(s, 'lose', { pid: p.pid }); } // 704.5c
    for (const p of s.players) if (p.lost && !p.left) this.leaveGame(s, p.pid);
    const alive = s.players.filter((p) => !p.lost);
    if (alive.length === 1 && s.winner == null) { s.winner = alive[0].pid; s.decision = null; this.log(s, 'win', { pid: s.winner }); }
    // tutti i giocatori rimasti perdono insieme: la partita è un pareggio
    if (alive.length === 0 && s.winner == null) { s.winner = -1; s.decision = null; this.log(s, 'gameDraw', {}); }
  }

  // ------------------------------------------------------------- fasi e passi
  nextStep(s) {
    for (const p of s.players) p.pool = emptyPool(); // 500.4: la riserva si svuota a ogni passo
    let i = STEPS.indexOf(s.step);
    if (s.step === 'cleanup' && s.cleanupAgain) { s.cleanupAgain = false; i--; } // 514.3a: un'altra sottofase di cancellazione
    for (;;) {
      i++;
      if (i >= STEPS.length) { this.newTurn(s); return; }
      s.step = STEPS[i];
      const skip = this.enterStep(s);
      if (s.winner != null) return;
      if (!s.decision) this.sba(s);
      if (s.decision || s.winner != null) return;
      if (s.stack.length) { s.priority = this.firstPrio(s); s.passes = 0; if (s.step === 'cleanup') s.cleanupAgain = true; return; } // inneschi del passo in pila
      i = STEPS.indexOf(s.step); // enterStep può aver saltato avanti (nessun attaccante)
      if (skip || NO_PRIORITY.has(s.step)) continue;
      s.priority = this.firstPrio(s); s.passes = 0;
      return;
    }
  }
  newTurn(s) {
    s.turn++;
    if (s.turn > 1) s.active = this.nextAlive(s, s.active); // 800.4k: il turno di chi ha lasciato la partita non comincia
    s.players[s.active].landsPlayed = 0;
    s.players[s.active].turnsTaken = (s.players[s.active].turnsTaken || 0) + 1;
    for (const iid of s.battlefield) {
      const o = s.objects[iid];
      if (o.controller !== s.active) continue;
      // "You may choose not to untap ~ during your untap step" (502.3: chi è attivo sceglie cosa stappare): la scelta segnata sul permanente
      if (!this.kw(s, iid, 'noUntap') && !(o.keepTapped && this.info(s, iid).mayStayTapped)) this.untapObj(s, iid);
      o.sick = false;
    }
    this.log(s, 'turn', { pid: s.active, turn: s.turn });
    s.step = 'untap';
    this.nextStep(s);
  }
  /** Azioni automatiche all'inizio del passo. Ritorna true se il passo va saltato. */
  enterStep(s) {
    const act = s.active;
    switch (s.step) {
      case 'upkeep':
        this.fire(s, 'upkeep', { pid: act });
        for (const i of s.battlefield) if (s.objects[i].controller === act) s.objects[i].echoDue = false; // da qui in poi non è più "arrivato dall'ultimo mantenimento"
        for (const dl of (s.delayed || []).filter((x) => x.when === 'upkeep' && x.turn <= s.turn)) { s.delayed.splice(s.delayed.indexOf(dl), 1); this.applyEffects(s, dl.effects, [], dl.controller, dl.source, 0, {}); }
        return false;
      case 'draw':
        if (s.turn === 1 && !this.multi(s)) return true; // 103.7a: in una partita a due chi inizia salta la pescata del primo turno; 800.7: non a più giocatori
        if (s.players[act].lost) return false;
        // "Skip your draw step" (614.10: il passo è sostituito da niente, quindi niente pescata né inneschi del passo, 614.10a)
        if (s.battlefield.some((i) => s.objects[i].controller === act && this.info(s, i).statics.some((st) => st.kind === 'skipDraw'))) { this.log(s, 'skipDraw', { pid: act }); return true; }
        this.draw(s, act, 1); this.fire(s, 'drawStep', { pid: act }); return false;
      case 'main1':
        for (const i of [...s.battlefield]) if (s.objects[i].controller === act && this.info(s, i).chapters) this.addLore(s, i);
        this.fire(s, 'main1', { pid: act });
        return false;
      case 'combat_begin': this.fire(s, 'beginCombat', { pid: act }); return false;
      case 'attackers': {
        // 508.8: nessun attaccante, si saltano bloccanti e danni ma la sottofase di fine combattimento avviene (e i suoi inneschi)
        if (s.players[act].lost || !this.creatures(s, act).some((i) => this.canAttack(s, i))) { s.combat = null; s.step = 'combat_end'; return this.enterStep(s); }
        s.decision = { kind: 'declareAttackers', player: act };
        return false;
      }
      case 'blockers':
        if (!s.combat || !s.combat.attackers.length) return true;
        // 802.4: ogni giocatore in difesa dichiara i bloccanti, in ordine APNAP; blocca solo chi attacca lui o i suoi planeswalker (509.1a)
        s.combat.blocks = {};
        s.combat.blockQueue = this.apnap(s).filter((q) => q !== act && this.creatures(s, q).some((b) => s.combat.attackers.some((a) => this.defenderOf(s, a) === q && this.canBlock(s, b, a))));
        this.nextBlocker(s);
        return false;
      case 'damage_first':
        if (!s.combat) return true;
        if (!this.combatants(s).some((i) => this.kw(s, i, 'first strike') || this.kw(s, i, 'double strike'))) return true;
        this.combatDamage(s, true); return false;
      case 'damage':
        if (!s.combat) return true;
        this.combatDamage(s, false); return false;
      case 'combat_end':
        // 511.2: gli inneschi "at end of combat" all'inizio di questa sottofase; 511.3: le creature escono dal combattimento solo quando finisce (vedi main2)
        this.fire(s, 'endCombat', { pid: act });
        return false;
      case 'main2':
        this.leaveCombat(s);
        this.fire(s, 'main2', { pid: act });
        return false;
      case 'end':
        this.fire(s, 'endstep', { pid: act });
        // inneschi ritardati "all'inizio della prossima sottofase finale" (603.7): vanno in pila
        for (const dl of (s.delayed || []).filter((z) => z.when === 'end' && z.turn <= s.turn)) {
          s.delayed.splice(s.delayed.indexOf(dl), 1);
          s.trigQueue.push({ source: dl.source, cid: dl.cid, tokenName: dl.tokenName, controller: dl.controller, trig: { ev: 'delayed', effects: dl.effects, text: dl.text } });
        }
        if (s.monarch === act) { this.draw(s, act, 1); this.log(s, 'monarchDraw', { pid: act }); } // il monarca pesca alla fine del suo turno
        return false;
      case 'cleanup': {
        const p = s.players[act];
        const noMax = s.battlefield.some((i) => s.objects[i].controller === act && this.info(s, i).noMaxHand);
        if (p.hand.length > 7 && !noMax && !p.lost) { s.decision = { kind: 'discard', player: act, n: p.hand.length - 7 }; return false; }
        this.cleanup(s); return true;
      }
      default: return false;
    }
  }
  /** Stappa un permanente: "becomes untapped" si innesca solo se era tappato. */
  /** 511.3: alla fine della sottofase di fine combattimento tutte le creature escono dal combattimento. */
  leaveCombat(s) {
    for (const iid of s.battlefield) { const o = s.objects[iid]; if (o.attacking || o.blocking || o.attackTarget) { o.attacking = false; o.blocking = null; o.attackTarget = null; } }
    s.combat = null;
  }
  /** Segnalini stordimento (122.1d); i raddoppiatori di segnalini valgono anche qui (122.6). */
  addStun(s, iid, n) {
    const o = s.objects[iid];
    if (!o || o.zone !== 'battlefield' || !(n > 0)) return;
    o.named = { ...(o.named || {}), stun: ((o.named || {}).stun || 0) + n * this.counterMult(s, o.controller) };
    this.log(s, 'namedCounter', { cid: o.cid, kind: 'stun', n: o.named.stun });
  }
  untapObj(s, iid, manual = false) {
    const o = s.objects[iid];
    if (!o || !o.tapped) return;
    // 122.1d: se un permanente con segnalini stordimento sta per stapparsi, invece si rimuove un segnalino stordimento (resta tappato, non "becomes untapped")
    if (!manual && o.zone === 'battlefield' && (o.named?.stun || 0) > 0) { o.named = { ...o.named, stun: o.named.stun - 1 }; this.log(s, 'stunRemoved', { cid: o.cid }); return; }
    o.tapped = false;
    if (o.zone !== 'battlefield') return;
    // "Whenever ~ becomes untapped" riguarda solo il permanente stesso: si guardano solo i suoi inneschi
    this.info(s, iid).triggers.forEach((tr, k) => { if (this.matches(s, iid, tr, 'untapped', { iid, pid: o.controller })) { if (tr.oncePerTurn) { if (o.used?.[`t${k}`] === s.turn) return; o.used = { ...(o.used || {}), [`t${k}`]: s.turn }; } this.queue(s, iid, tr, o.controller, { eventIid: iid }); } });
  }
  cleanup(s) {
    for (const iid of s.battlefield) {
      const o = s.objects[iid];
      o.damage = 0; o.deathtouched = false; o.regen = 0;
      const back = o.mods.find((m) => m.controlBack != null && m.eot);
      if (back) o.controller = back.controlBack;
      o.mods = o.mods.filter((m) => !m.eot);
    }
  }
  canAttack(s, iid) {
    const o = s.objects[iid];
    const au = this.info(s, iid).attackUnless; // "can't attack unless defending player controls an Island"
    if (au && !s.battlefield.some((i) => s.objects[i].controller !== o.controller && this.matchesWord(s, i, au))) return false;
    return this.is(s, iid, 'Creature') && !o.tapped && (!o.sick || this.kw(s, iid, 'haste')) && !this.kw(s, iid, 'defender') && !this.kw(s, iid, 'cantAttack');
  }
  canBlock(s, blocker, attacker) {
    const b = s.objects[blocker];
    if (!b || b.tapped || !this.is(s, blocker, 'Creature') || this.kw(s, blocker, 'cantBlock')) return false;
    if (this.info(s, blocker).unleash && b.counters > 0) return false; // Scatenare (702.98a): non può bloccare finché ha un segnalino +1/+1
    if (this.kw(s, attacker, 'unblockable')) return false;
    if (this.kw(s, blocker, 'blockFlyersOnly') && !this.kw(s, attacker, 'flying')) return false;
    if (this.kw(s, attacker, 'flying') && !(this.kw(s, blocker, 'flying') || this.kw(s, blocker, 'reach'))) return false;
    if (this.kw(s, attacker, 'shadow') !== this.kw(s, blocker, 'shadow')) return false;
    if (this.kw(s, attacker, 'horsemanship') && !this.kw(s, blocker, 'horsemanship')) return false;
    const bc = this.card(s, blocker)?.c || [];
    if (this.kw(s, attacker, 'fear') && !(this.is(s, blocker, 'Artifact') || bc.includes('B'))) return false;
    if (this.kw(s, attacker, 'intimidate') && !(this.is(s, blocker, 'Artifact') || bc.some((c) => (this.card(s, attacker)?.c || []).includes(c)))) return false;
    if (this.kw(s, attacker, 'skulk') && this.power(s, blocker) > this.power(s, attacker)) return false;
    for (const [kw, land] of [['swampwalk', 'Swamp'], ['islandwalk', 'Island'], ['forestwalk', 'Forest'], ['mountainwalk', 'Mountain'], ['plainswalk', 'Plains']]) {
      if (this.kw(s, attacker, kw) && s.battlefield.some((i) => s.objects[i].controller === s.objects[blocker].controller && this.matchesWord(s, i, land))) return false;
    }
    const maxP = this.info(s, attacker).maxBlockerPower;
    if (maxP != null && this.power(s, blocker) > maxP) return false;
    const minP = this.info(s, attacker).minBlockerPower;
    if (minP && this.power(s, blocker) < minP) return false;
    if (this.protectedFrom(s, attacker, blocker)) return false;
    return true;
  }
  combatants(s) { return s.battlefield.filter((i) => s.objects[i].attacking || s.objects[i].blocking); }

  combatDamage(s, firstStep) {
    if (s.fog === s.turn) { if (firstStep) s.combat.firstDone = true; return; } // tutto il danno da combattimento è prevenuto
    const strikes = (i) => {
      const fs = this.kw(s, i, 'first strike'), ds = this.kw(s, i, 'double strike');
      return firstStep ? fs || ds : ds || !fs || !s.combat.firstDone;
    };
    if (firstStep) s.combat.firstDone = true;
    const hitPlayer = new Map();
    const dealt = [];
    const hit = (src, t, n) => { const d = this.dealDamage(s, src, t, n, { combat: true }); if (d > 0) dealt.push({ src, t }); return d; };
    for (const a of s.combat.attackers) {
      if (s.objects[a]?.zone !== 'battlefield' || !strikes(a)) continue;
      const tg = s.combat.targets?.[a];
      // 510.1b: al giocatore o planeswalker che attacca; 800.4e: niente danno a chi ha lasciato la partita
      const tgt = tg?.iid ? (s.objects[tg.iid]?.zone === 'battlefield' ? tg : null) : tg?.player != null && !s.players[tg.player].lost ? tg : null;
      const blockers = (s.combat.blocks[a] || []).filter((b) => s.objects[b]?.zone === 'battlefield');
      let dmg = this.power(s, a);
      if (!(s.combat.blocks[a] || []).length) { if (tgt) { if (hit(a, tgt, dmg) > 0 && tgt.player != null) hitPlayer.set(a, tgt.player); } continue; }
      for (const b of blockers) {
        if (dmg <= 0) break;
        const lethal = this.kw(s, a, 'deathtouch') ? 1 : Math.max(0, this.toughness(s, b) - s.objects[b].damage);
        const give = blockers[blockers.length - 1] === b && !this.kw(s, a, 'trample') ? dmg : Math.min(dmg, lethal);
        hit(a, { iid: b }, give);
        dmg -= give;
      }
      if (dmg > 0 && this.kw(s, a, 'trample') && tgt) { if (hit(a, tgt, dmg) > 0 && tgt.player != null) hitPlayer.set(a, tgt.player); }
    }
    for (const [a, bs] of Object.entries(s.combat.blocks)) for (const b of bs) {
      if (s.objects[b]?.zone !== 'battlefield' || !strikes(b) || s.objects[a]?.zone !== 'battlefield') continue;
      hit(b, { iid: a }, this.power(s, b));
    }
    // "that player" è il giocatore che ha subito il danno (il difensore), non chi attacca
    for (const [a, def] of hitPlayer) this.fire(s, 'combatDamagePlayer', { iid: a, pid: def });
    this.damageEvents(s, dealt);
    this.sba(s);
  }

  /** Prossimo giocatore in difesa che dichiara i bloccanti; quando hanno dichiarato tutti, gli inneschi del blocco (509.2-509.5). */
  nextBlocker(s) {
    const q = s.combat?.blockQueue || [];
    while (q.length && s.players[q[0]].lost) q.shift();
    if (q.length) { s.decision = { kind: 'declareBlockers', player: q.shift() }; return; }
    if (!s.combat) return;
    s.combat.blockersDeclared = true; // da qui un attaccante senza bloccanti è "unblocked" fino alla fine del combattimento (509.1h)
    const blocks = {};
    for (const [att, bs] of Object.entries(s.combat.blocks)) for (const b of bs) if (s.objects[b]?.zone === 'battlefield') blocks[b] = att;
    for (const b of Object.keys(blocks)) this.fire(s, 'blocks', { iid: b, pid: s.objects[b].controller });
    // Fiancheggiamento (702.25): ogni creatura senza fiancheggiamento che la blocca prende -1/-1
    for (const [b, att] of Object.entries(blocks)) if (this.kw(s, att, 'flanking') && !this.kw(s, b, 'flanking')) this.queue(s, att, { ev: 'flanking', effects: [{ op: 'pump', p: '-1', t: '-1', ref: 'event' }], text: 'Flanking' }, s.objects[att].controller, { eventIid: b });
    for (const att of Object.keys(s.combat.blocks)) if (s.combat.blocks[att].length) this.fire(s, 'becomesBlocked', { iid: att, pid: s.active });
    // 509.3d (e 509.3b): un evento per ogni coppia attaccante-bloccante; "that creature" è l'altra creatura della coppia
    for (const [att, bs] of Object.entries(s.combat.blocks)) {
      for (const b of bs) {
        if (s.objects[b]?.zone !== 'battlefield' || s.objects[att]?.zone !== 'battlefield') continue;
        this.fire(s, 'blockedByCreature', { iid: att, other: b, pid: s.active });
        this.fire(s, 'blocksCreature', { iid: b, other: att, pid: s.objects[b].controller });
      }
    }
    for (const att of s.combat.attackers) if (!s.combat.blocks[att]?.length) this.fire(s, 'unblocked', { iid: att, pid: s.active }); // "attacks and isn't blocked"
    if (s.step === 'blockers') { s.priority = this.firstPrio(s); s.passes = 0; }
  }

  /** Dopo i mulligan: il prossimo che deve decidere, oppure si comincia. */
  afterMulligans(s) {
    const nextP = s.players.find((z) => !z.kept && !z.lost);
    if (nextP) { s.decision = { kind: 'mulligan', player: nextP.pid }; return; }
    if (s.players[s.first].lost) s.first = this.nextAlive(s, s.first);
        // Leyline: dalla mano iniziale direttamente sul campo
        for (const pl of s.players) for (const i of [...pl.hand]) if (this.info(s, i).leyline) { this.move(s, i, 'battlefield'); s.objects[i].controller = pl.pid; s.objects[i].sick = false; this.log(s, 'leyline', { pid: pl.pid, cid: s.objects[i].cid }); }
        s.active = s.first;
        s.turn = 1;
        s.players[s.first].turnsTaken = 1;
        this.log(s, 'turn', { pid: s.active, turn: 1 });
        s.step = 'untap';
        this.nextStep(s);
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
        s.decision = null;
        this.afterMulligans(s);
        return { ok: true };
      }
      case 'declareAttackers': {
        const list = (a.attackers || []).filter((i) => s.objects[i]?.controller === pid && this.canAttack(s, i));
        if ((a.attackers || []).length !== list.length) return { ok: false, why: 'bad_attackers' };
        if (this.creatures(s, pid).some((i) => this.kw(s, i, 'mustAttack') && this.canAttack(s, i) && !list.includes(i))) return { ok: false, why: 'must_attack' };
        const targets = {};
        for (const i of list) {
          const tg = a.targets?.[i];
          if (tg?.iid) {
            const po = s.objects[tg.iid];
            if (!po || po.zone !== 'battlefield' || po.controller === pid || !this.is(s, tg.iid, 'Planeswalker')) return { ok: false, why: 'bad_attack_target' };
            targets[i] = { iid: tg.iid };
          } else {
            // 802.3: ogni attaccante sceglie quale avversario attacca (in due: l'unico avversario)
            const def = tg?.player != null ? tg.player : this.opps(s, pid)[0];
            if (def == null || def === pid || s.players[def]?.lost) return { ok: false, why: 'bad_attack_target' };
            targets[i] = { player: def };
          }
          const au = this.info(s, i).attackUnless; // "can't attack unless defending player controls an Island"
          const dp = targets[i].player ?? s.objects[targets[i].iid].controller;
          if (au && !s.battlefield.some((b) => s.objects[b].controller === dp && this.matchesWord(s, b, au))) return { ok: false, why: 'bad_attack_target' };
        }
        s.decision = null;
        if (!list.length) { s.combat = null; s.step = 'combat_end'; this.enterStep(s); s.priority = this.firstPrio(s); s.passes = 0; return { ok: true }; }
        s.combat = { attackers: list, blocks: {}, targets, firstDone: false };
        for (const i of list) { const o = s.objects[i]; o.attacking = true; o.attackTarget = targets[i]; if (!this.kw(s, i, 'vigilance')) o.tapped = true; }
        this.log(s, 'attack', { pid, n: list.length });
        this.fire(s, 'youAttack', { pid });
        for (const i of list) this.fire(s, 'attacks', { iid: i, pid });
        if (list.length === 1) { // Esaltato (702.83): +1/+1 per ogni istanza
          const n = s.battlefield.filter((i) => s.objects[i].controller === pid && this.info(s, i).keywords.has('exalted')).length;
          if (n) { s.objects[list[0]].mods.push({ p: n, t: n, eot: true }); this.log(s, 'exalted', { pid, n }); }
        }
        s.priority = this.firstPrio(s); s.passes = 0;
        return { ok: true };
      }
      case 'declareBlockers': {
        const blocks = a.blocks || {}; // { bloccante: attaccante }
        const byAtt = {};
        for (const [b, att] of Object.entries(blocks)) {
          if (s.objects[b]?.controller !== pid || !s.combat.attackers.includes(att) || this.defenderOf(s, att) !== pid || !this.canBlock(s, b, att)) return { ok: false, why: 'bad_block' };
          (byAtt[att] ||= []).push(b);
        }
        for (const [att, bs] of Object.entries(byAtt)) if (this.kw(s, att, 'menace') && bs.length < 2) return { ok: false, why: 'menace' };
        for (const [att, bs] of Object.entries(byAtt)) if (this.kw(s, att, 'maxOneBlocker') && bs.length > 1) return { ok: false, why: 'max_one_blocker' }; // "can't be blocked by more than one creature" (509.1b)
        Object.assign(s.combat.blocks, byAtt);
        for (const [b, att] of Object.entries(blocks)) s.objects[b].blocking = att;
        (s.combat.declared ||= []).push(...Object.keys(blocks));
        s.decision = null;
        this.log(s, 'block', { pid, n: Object.keys(blocks).length });
        this.nextBlocker(s);
        return { ok: true };
      }
      case 'mayCost': {
        if (a.type !== 'mayCost') return { ok: false, why: 'bad' };
        const c = d.cost;
        if (a.yes) {
          if (c.discard && (!a.discard || a.discard.length !== c.discard || a.discard.some((i) => !s.players[pid].hand.includes(i)))) return { ok: false, why: 'choose_discard', n: c.discard };
          if (c.sacrifice && !this.sacrificeOptions(s, pid, c.sacrifice, d.source).includes(a.sacrifice)) return { ok: false, why: 'choose_sacrifice' };
          const plan = c.mana ? this.planPayment(s, pid, c.mana) : null;
          if (c.mana && !plan) return { ok: false, why: 'cant_pay' };
          if (c.energy && (s.players[pid].energy || 0) < c.energy) return { ok: false, why: 'cant_pay' };
          this.closeDecision(s);
          if (plan) this.pay(s, pid, plan);
          if (c.energy) s.players[pid].energy -= c.energy;
          if (c.life) this.loseLife(s, pid, c.life);
          for (const i of a.discard || []) this.discardCard(s, i);
          if (c.sacrifice) this.move(s, a.sacrifice, 'graveyard');
          if (c.sacSelf) { if (!(s.objects[d.source]?.zone === 'battlefield' && s.objects[d.source].controller === pid)) { this.continueRest(s, d.rest); return { ok: true }; } this.move(s, d.source, 'graveyard'); }
          if (c.exileGy) { const g = s.players[pid].graveyard; const i = a.exileGy && g.includes(a.exileGy) ? a.exileGy : g[0]; if (i) this.move(s, i, 'exile'); }
          const r = d.rest;
          this.applyEffects(s, [...d.then, ...(r?.effects || [])], r?.targets || [], r?.controller ?? pid, r?.source ?? d.source, r?.x || 0, r?.ctx || {});
          return { ok: true };
        }
        this.closeDecision(s);
        if (d.otherwise?.length) { const r = d.rest; this.applyEffects(s, [...d.otherwise, ...(r?.effects || [])], r?.targets || [], r?.controller ?? pid, r?.source ?? d.source, r?.x || 0, r?.ctx || {}); return { ok: true }; }
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'payOrElse': {
        if (a.type !== 'payOrCounter') return { ok: false, why: 'bad' };
        this.closeDecision(s);
        const plan = a.pay && this.planPayment(s, pid, `{${d.n}}`);
        if (plan) { this.pay(s, pid, plan); this.log(s, 'paidTax', { pid, n: d.n }); }
        else this.applyEffects(s, d.then, [], d.controller, d.source, 0, {});
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'fabricate': {
        if (a.type !== 'fabricate') return { ok: false, why: 'bad' };
        this.closeDecision(s);
        const me = s.objects[d.source];
        if (a.counters && me?.zone === 'battlefield') me.counters += this.plusCounters(s, d.source, d.n);
        else for (let k2 = 0; k2 < d.n * this.tokenMult(s, pid); k2++) this.makeToken(s, pid, SERVO);
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'payOrCounter': {
        if (a.type !== 'payOrCounter') return { ok: false, why: 'bad' };
        this.closeDecision(s);
        const it = s.stack.find((z) => z.sid === d.sid);
        const lifeOk = d.life && a.pay && s.players[pid].life >= d.n;
        const plan = !d.life && a.pay && this.planPayment(s, pid, `{${d.n}}`);
        if (lifeOk) { this.loseLife(s, pid, d.n); this.log(s, 'payLife', { pid, n: d.n, cid: d.cid }); }
        else if (plan) { this.pay(s, pid, plan); this.log(s, 'paidTax', { pid, n: d.n }); }
        else if (it?.kind === 'ability') { s.stack.splice(s.stack.indexOf(it), 1); this.log(s, 'countered', { cid: it.cid }); }
        else if (it) { s.stack.splice(s.stack.indexOf(it), 1); this.toOwnerZone(s, it.iid, it.flashback ? 'exile' : 'graveyard'); this.log(s, 'countered', { cid: s.objects[it.iid].cid }); }
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'chooseType': {
        if (a.type !== 'chooseType' || !d.options.includes(a.value)) return { ok: false, why: 'bad' };
        if (s.objects[d.iid]) s.objects[d.iid].chosenType = a.value;
        this.log(s, 'chooseType', { pid, cid: d.cid, value: a.value });
        this.closeDecision(s);
        return { ok: true };
      }
      case 'chooseColor': {
        if (a.type !== 'chooseColor' || !d.options.includes(a.color)) return { ok: false, why: 'bad' };
        // mana di un colore a scelta aggiunto da un effetto che si risolve: va nella riserva e l'effetto continua
        if (d.mana) { s.players[pid].pool[a.color]++; this.log(s, 'chooseColor', { pid, cid: d.cid, color: a.color }); this.closeDecision(s); this.continueRest(s, d.rest); return { ok: true }; }
        if (s.objects[d.iid]) s.objects[d.iid].chosenColor = a.color;
        this.log(s, 'chooseColor', { pid, cid: d.cid, color: a.color });
        this.closeDecision(s);
        return { ok: true };
      }
      case 'chooseMode': {
        if (a.type !== 'chooseMode' || !d.options.includes(a.mode)) return { ok: false, why: 'bad' };
        s.decision = null;
        s.trigQueue.unshift({ ...d.q, mode: a.mode });
        this.flushTriggers(s);
        return { ok: true };
      }
      case 'chooseTargets': {
        const t = a.targets || [];
        if (t.length !== d.specs.length || d.specs.some((sp, i) => !this.validTarget(s, sp, t[i], pid, d.item.source))) return { ok: false, why: 'bad_targets' };
        d.item.targets = t;
        s.stack.push(d.item);
        this.wardCheck(s, d.item);
        this.log(s, 'trigger', { pid, cid: d.item.cid, name: d.item.tokenName });
        s.decision = null;
        s.priority = this.firstPrio(s); s.passes = 0;
        return { ok: true };
      }
      case 'discard': {
        const p = s.players[pid];
        if (!a.iids || a.iids.length !== d.n || a.iids.some((i) => !p.hand.includes(i))) return { ok: false, why: 'choose_discard', n: d.n };
        for (const i of a.iids) this.discardCard(s, i);
        s.decision = null;
        this.cleanup(s);
        // 514.3a: se qualcosa si è innescato, gli inneschi vanno in pila, il giocatore attivo riceve priorità e poi segue un'altra sottofase di cancellazione
        s.priority = this.firstPrio(s); s.passes = 0;
        this.sba(s);
        if (s.decision || s.stack.length) { s.cleanupAgain = true; return { ok: true }; }
        this.nextStep(s);
        return { ok: true };
      }
      case 'discardEffect': {
        const p = s.players[pid];
        if (!a.iids || a.iids.length !== d.n || a.iids.some((i) => !p.hand.includes(i))) return { ok: false, why: 'choose_discard', n: d.n };
        if (d.tally && d.rest?.ctx) d.rest.ctx.conniveNonland = a.iids.filter((i) => !this.is(s, i, 'Land')).length; // Tramare: carte non terra scartate
        for (const i of a.iids) this.discardCard(s, i);
        this.log(s, 'discardN', { pid, n: d.n });
        this.closeDecision(s);
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'sacrifice': {
        const opts = this.sacrificeOptions(s, pid, { what: d.what, another: d.another }, d.except);
        if (!a.iids || a.iids.length !== d.n || a.iids.some((i) => !opts.includes(i))) return { ok: false, why: 'choose_sacrifice', n: d.n };
        for (const i of a.iids) this.move(s, i, d.dest || 'graveyard');
        this.log(s, d.dest === 'hand' ? 'returnedOwn' : 'sacrificed', { pid, n: d.n });
        const next = (d.pending || [])[0];
        if (next) { s.decision = { ...d, player: next.pid, n: next.n, what: next.what, pending: d.pending.slice(1) }; return { ok: true }; }
        this.closeDecision(s);
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'devour': {
        if (a.type !== 'devour') return { ok: false, why: 'bad' };
        const ob = s.objects[d.iid];
        const live = this.sacrificeOptions(s, pid, { what: 'creature', another: true }, d.iid);
        const pick = [...new Set(a.iids || [])].filter((i) => d.options.includes(i) && live.includes(i));
        if (pick.length && ob?.zone === 'battlefield' && (ob.zc || 0) === d.zc) {
          // sacrificate tutte insieme (ruling di Mycoloth); la creatura che divora non era ancora sul campo: i suoi inneschi non le vedono
          s.devouring = d.iid;
          try { this.moveGroup(s, pick, 'graveyard'); } finally { s.devouring = null; }
          ob.counters += this.plusCounters(s, d.iid, d.n * pick.length);
          this.log(s, 'devour', { pid, cid: d.cid, n: pick.length });
        }
        this.closeDecision(s);
        return { ok: true };
      }
      case 'unleash': {
        if (a.type !== 'unleash') return { ok: false, why: 'bad' };
        const ob = s.objects[d.iid];
        if (a.counter && ob?.zone === 'battlefield' && (ob.zc || 0) === d.zc) { ob.counters += this.plusCounters(s, d.iid, 1); this.log(s, 'unleash', { pid, cid: d.cid }); }
        this.closeDecision(s);
        return { ok: true };
      }
      case 'shock': {
        if (a.type !== 'shock') return { ok: false, why: 'bad' };
        if (a.pay) { this.loseLife(s, pid, d.n); s.objects[d.iid].tapped = false; this.log(s, 'payLife', { pid, n: d.n, cid: d.cid }); }
        this.closeDecision(s);
        return { ok: true };
      }
      case 'scry': {
        if (a.type !== 'scry') return { ok: false, why: 'bad' };
        const away = (a.away || []).filter((i) => d.iids.includes(i));
        const order = (a.top || []).filter((i) => d.iids.includes(i) && !away.includes(i));
        const keep = [...order, ...d.iids.filter((i) => !away.includes(i) && !order.includes(i))];
        const lib = s.players[pid].library;
        lib.splice(0, d.iids.length);
        lib.unshift(...keep);
        if (d.op === 'scry') for (const i of away) lib.push(i);
        else for (const i of away) { s.objects[i].zone = 'graveyard'; s.players[pid].graveyard.push(i); }
        if (d.op !== 'explore') this.log(s, d.op, { pid, n: d.iids.length, away: away.length });
        this.closeDecision(s);
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'search': {
        if (a.type !== 'search') return { ok: false, why: 'bad' };
        const ids = [...new Set(a.iids || [])].filter((i) => d.options.some((o) => o.iid === i));
        if (ids.length > d.n || (!d.upTo && ids.length < Math.min(d.n, d.options.length))) return { ok: false, why: 'choose_n', n: d.n };
        const lib = s.players[pid].library;
        this.closeDecision(s);
        ids.forEach((i, k) => {
          lib.splice(lib.indexOf(i), 1);
          const to = d.to === 'split' ? (k === 0 ? 'battlefield' : 'hand') : d.to;
          if (to === 'hand') { s.objects[i].zone = 'hand'; s.players[pid].hand.push(i); }
          else { s.battlefield.push(i); Object.assign(s.objects[i], { zone: 'battlefield', sick: true }); this.enter(s, i, pid); if (d.tapped) s.objects[i].tapped = true; }
        });
        if (d.dig) { const rest = shuffle(d.dig.filter((i) => lib.includes(i))); for (const i of rest) { lib.splice(lib.indexOf(i), 1); lib.push(i); } }
        else shuffle(lib);
        this.log(s, 'search', { pid, cids: d.to === 'battlefield' ? ids.map((i) => s.objects[i].cid) : [], n: ids.length, to: d.to });
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      case 'may': {
        if (a.type !== 'may') return { ok: false, why: 'bad' };
        this.closeDecision(s);
        if (d.orElse) { // "you may X. If you do, Y": con il no si continua con il resto dell'abilità
          const r = d.rest;
          if (a.yes) this.applyEffects(s, [...d.then, ...r.effects], r.targets, r.controller, r.source, r.x, r.ctx); else this.continueRest(s, r);
          return { ok: true };
        }
        if (a.yes) { const r = d.rest; this.applyEffects(s, r.effects, r.targets, r.controller, r.source, r.x, r.ctx); }
        return { ok: true };
      }
      case 'auraAttach': {
        if (a.type !== 'auraAttach') return { ok: false, why: 'bad' };
        const o = s.objects[d.iid];
        // l'Aura non è più sul campo, o niente di ciò che poteva incantare è ancora legale: la scelta non c'è più
        const still = o?.zone === 'battlefield' ? d.options.filter((i) => s.objects[i]?.zone === 'battlefield' && this.validTarget(s, this.info(s, d.iid).aura, { iid: i }, pid, d.iid, true)) : [];
        if (!still.length) { if (o) o.awaitingAttach = false; this.closeDecision(s); return { ok: true }; }
        const ok = d.options.includes(a.target) && s.objects[a.target]?.zone === 'battlefield' && o?.zone === 'battlefield' && this.validTarget(s, this.info(s, d.iid).aura, { iid: a.target }, pid, d.iid, true);
        if (!ok) return { ok: false, why: 'bad_target' };
        o.attachedTo = a.target; o.awaitingAttach = false;
        this.log(s, 'attach', { cid: o.cid, to: s.objects[a.target].cid });
        this.closeDecision(s);
        return { ok: true };
      }
      case 'legend': {
        if (a.type !== 'legend' || !d.options.includes(a.keep)) return { ok: false, why: 'bad' };
        for (const i of d.options) if (i !== a.keep) this.move(s, i, 'graveyard');
        this.closeDecision(s);
        return { ok: true };
      }
      case 'manualResolve': {
        if (a.type !== 'done') return { ok: false, why: 'bad' };
        this.closeDecision(s);
        s.priority = this.firstPrio(s); s.passes = 0;
        this.continueRest(s, d.rest);
        return { ok: true };
      }
      default: return { ok: false, why: 'bad' };
    }
  }

  /** Comandi rapidi per gli effetti non automatizzati. Tutto finisce nel registro, visibile all'avversario. */
  manual(s, pid, a, inResolve = false) {
    const t = a.target;
    const o = t?.iid ? s.objects[t.iid] : null;
    switch (a.op) {
      case 'damage': this.dealDamage(s, null, t, a.n | 0); break;
      case 'life': { const lp = t?.player ?? pid; if ((a.n | 0) < 0) this.loseLife(s, lp, -(a.n | 0)); else s.players[lp].life += a.n | 0; break; }
      case 'draw': this.draw(s, pid, a.n | 0 || 1); break;
      case 'destroy': if (o?.zone === 'battlefield') this.move(s, t.iid, 'graveyard'); break;
      case 'exile': if (o?.zone === 'battlefield') this.move(s, t.iid, 'exile'); break;
      case 'bounce': if (o?.zone === 'battlefield') this.move(s, t.iid, 'hand'); break;
      case 'counter+': if (o) o.counters++; break;
      case 'counter-': if (o) o.counters--; break;
      case 'loyalty+': if (o) o.loyalty = (o.loyalty || 0) + 1; break;
      case 'loyalty-': if (o) o.loyalty = (o.loyalty || 0) - 1; break;
      case 'tap': if (o && o.controller === pid) { if (o.tapped) this.untapObj(s, t.iid, true); else o.tapped = true; } break;
      case 'ability': if (o && o.controller === pid) { this.log(s, 'manualAbility', { pid, cid: o.cid }); if (a.tap) o.tapped = true; } break;
      case 'token': this.makeToken(s, pid, { p: a.p | 0 || 1, t: a.t | 0 || 1, subtypes: 'Token', kws: [], colors: [] }); break;
      case 'mill': { const top = s.players[pid].library[0]; if (top) this.move(s, top, 'graveyard'); break; }
      case 'shuffle': shuffle(s.players[pid].library); break;
      case 'mana': if (COLORS.includes(a.color)) s.players[pid].pool[a.color]++; break;
      default: return { ok: false, why: 'bad' };
    }
    this.log(s, 'manual', { pid, op: a.op, n: a.n, target: t });
    if (!inResolve) this.sba(s);
    return { ok: true };
  }

  /** Vista per un giocatore: la mano e il grimorio dell'avversario sono nascosti. */
  view(s, pid) {
    const v = JSON.parse(JSON.stringify(s));
    const d = s.decision;
    const seen = new Set(d?.player === pid ? (d.kind === 'scry' ? d.iids : d.kind === 'search' ? [...d.options.map((o) => o.iid), ...(d.dig || [])] : []) : []);
    if (this.lookTop(s, pid) && s.players[pid]?.library[0]) seen.add(s.players[pid].library[0]); // "You may look at the top card of your library any time"
    // la carta rivelata dall'esplorazione è pubblica (701.44a)
    if (d?.kind === 'scry' && d.op === 'explore') for (const i of d.iids) seen.add(i);
    for (const iid of Object.keys(v.objects)) if (v.objects[iid].faceDown && v.objects[iid].controller !== pid) v.objects[iid] = { ...v.objects[iid], cid: null, token: s.objects[iid].faceDown === 'disguise' ? FACE_DOWN_DISGUISE : FACE_DOWN };
    const hide = v.players.flatMap((p) => (p.pid === pid ? p.library : [...p.hand, ...p.library]));
    for (const iid of hide) if (!seen.has(iid)) v.objects[iid] = { iid, hidden: true, owner: v.objects[iid].owner, zone: v.objects[iid].zone };
    if (v.decision && v.decision.player !== pid) {
      if (v.decision.kind === 'scry' && v.decision.op !== 'explore') v.decision.iids = v.decision.iids.map(() => null);
      if (v.decision.kind === 'search') v.decision.options = [];
    }
    delete v.trigQueue;
    return v;
  }
}
