// Sonorizzazione del tavolo: ogni azione delle carte ha il suo suono (mescolare, pescare, giocare una terra, lanciare,
// entrare sul campo, distruggere, sacrificare, esiliare, attaccare, bloccare, danno, vita...).
// Tutti i suoni sono sintetizzati dal browser (Web Audio): originali, nessun file da scaricare, nessun diritto d'autore.
// Il tappeto musicale di sottofondo arriverà come file: audio.setTrack(url) lo suona in loop sotto gli effetti.

const PREF = 'rw.audio';
let prefs = { sfx: true, music: true, vol: 0.7 };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREF) || '{}') }; } catch {}
const save = () => { try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch {} };

let ctx = null, out = null, verb = null, noiseBuf = null, track = null;
function ensure() {
  if (ctx) return ctx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  out = ctx.createDynamicsCompressor();
  out.threshold.value = -12; out.ratio.value = 4;
  out.connect(ctx.destination);
  // piccola sala: risposta all'impulso generata (rumore che decade)
  verb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4; }
  verb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  verb.connect(wet).connect(out);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return ctx;
}
function route(node, dest, send) { node.connect(dest); if (send > 0) { const g = ctx.createGain(); g.gain.value = send; node.connect(g).connect(verb); } }

// ------------------------------------------------------------- mattoni
/** Rumore filtrato con inviluppo; il filtro può scorrere da f0 a f1. */
function noise(dest, t, { dur = 0.2, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, gain = 0.2, attack = 0.004, send = 0.15 } = {}) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuf;
  n.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f).connect(g); route(g, dest, send);
  n.start(t, Math.random()); n.stop(t + dur + 0.05);
}
/** Nota con inviluppo percussivo; la frequenza può scivolare da f0 a f1. */
function tone(dest, t, { f0 = 440, f1 = f0, type = 'sine', dur = 0.3, gain = 0.15, attack = 0.005, send = 0.25, glide = dur } = {}) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); route(g, dest, send); o.start(t); o.stop(t + dur + 0.05);
}
/** Metallo (spada, scudo, gong): parziali non armonici che decadono. */
function metal(dest, t, parts, { dur = 1, gain = 0.08, send = 0.4 } = {}) {
  parts.forEach((f, k) => tone(dest, t, { f0: f, dur: dur * (1 - k * 0.12), gain: gain / (1 + k * 0.6), attack: 0.002, send }));
}
/** Corno breve (fanfare di vittoria, monarca). */
function horn(dest, t, f, dur, gain = 0.08) {
  const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 1.4;
  fl.frequency.setValueAtTime(500, t); fl.frequency.linearRampToValueAtTime(1800, t + 0.1);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.06); g.gain.setValueAtTime(gain * 0.85, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur + 0.2);
  fl.connect(g); route(g, dest, 0.4);
  for (const det of [-5, 5]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; o.connect(fl); o.start(t); o.stop(t + dur + 0.25); }
}

// ------------------------------------------------------------- un suono per ogni azione
const S = {
  // mescolare il grimorio: lo sfogliare delle carte che accelera, poi il "ponte" che le ricompatta
  shuffle: (d, t) => {
    let at = t;
    for (let k = 0; k < 26; k++) { noise(d, at, { dur: 0.035, f0: 2600 + Math.random() * 1600, q: 2.5, gain: 0.09 + Math.random() * 0.05, send: 0.05 }); at += 0.032 - k * 0.0006; }
    noise(d, at + 0.05, { dur: 0.32, f0: 1400, f1: 3600, q: 0.8, gain: 0.1, attack: 0.08, send: 0.1 });
    noise(d, at + 0.4, { dur: 0.06, type: 'lowpass', f0: 900, gain: 0.16, send: 0.05 });
  },
  // pescare: la carta che scivola via dal mazzo
  draw: (d, t) => noise(d, t, { dur: 0.2, f0: 1200, f1: 4200, q: 1.2, gain: 0.1, attack: 0.03, send: 0.05 }),
  // terra: zolla che cade sul terreno (tonfo profondo, rombo di terra e granelli che si sbriciolano)
  land: (d, t) => {
    tone(d, t, { f0: 85, f1: 34, dur: 0.55, gain: 0.45, send: 0.08 });
    tone(d, t, { f0: 52, f1: 30, dur: 0.7, gain: 0.25, attack: 0.01, send: 0.05 });
    noise(d, t, { dur: 0.45, type: 'lowpass', f0: 380, f1: 120, q: 0.7, gain: 0.32, attack: 0.006, send: 0.08 });
    for (let k = 0; k < 14; k++) noise(d, t + 0.02 + Math.random() * 0.32, { dur: 0.025 + Math.random() * 0.04, type: 'lowpass', f0: 500 + Math.random() * 700, q: 1.2, gain: 0.04 + Math.random() * 0.06, send: 0.03 });
  },
  // lanciare una magia: soffio che sale e scintillio
  cast: (d, t) => {
    noise(d, t, { dur: 0.45, type: 'lowpass', f0: 300, f1: 4000, gain: 0.14, attack: 0.15, send: 0.3 });
    [1047, 1319, 1568, 2093].forEach((f, k) => tone(d, t + 0.12 + k * 0.05, { f0: f, type: 'triangle', dur: 0.6, gain: 0.045, send: 0.5 }));
  },
  // un permanente entra sul campo: la carta sbattuta sul tavolo
  enter: (d, t) => { noise(d, t, { dur: 0.07, f0: 1500, q: 1, gain: 0.2, send: 0.1 }); tone(d, t, { f0: 160, f1: 70, dur: 0.18, gain: 0.25, send: 0.1 }); },
  // istantaneo o stregoneria che si risolve: piccolo bagliore
  resolve: (d, t) => { tone(d, t, { f0: 784, f1: 1568, type: 'triangle', dur: 0.35, gain: 0.06, send: 0.5 }); },
  // distrutto / muore: schianto e schegge
  destroy: (d, t) => {
    noise(d, t, { dur: 0.4, type: 'lowpass', f0: 2200, f1: 300, gain: 0.3, send: 0.2 });
    tone(d, t, { f0: 220, f1: 55, type: 'sawtooth', dur: 0.4, gain: 0.08, send: 0.1 });
    for (let k = 0; k < 5; k++) tone(d, t + 0.03 + Math.random() * 0.15, { f0: 2400 + Math.random() * 2400, dur: 0.18, gain: 0.03, send: 0.3 });
  },
  // sacrificio: rintocco cupo che si gonfia
  sacrifice: (d, t) => {
    tone(d, t, { f0: 73, dur: 0.9, gain: 0.25, attack: 0.15, send: 0.3 });
    tone(d, t, { f0: 77.8, dur: 0.9, gain: 0.12, attack: 0.15, send: 0.3 });
    noise(d, t, { dur: 0.6, type: 'lowpass', f0: 200, f1: 1200, gain: 0.12, attack: 0.4, send: 0.3 });
  },
  // esilio: risucchio etereo verso l'alto
  exile: (d, t) => {
    noise(d, t, { dur: 0.7, type: 'highpass', f0: 800, f1: 9000, gain: 0.12, attack: 0.3, send: 0.6 });
    tone(d, t, { f0: 500, f1: 2000, type: 'triangle', dur: 0.7, gain: 0.06, attack: 0.2, send: 0.7 });
  },
  // torna in mano: soffio rapido e "pop"
  bounce: (d, t) => { noise(d, t, { dur: 0.18, f0: 3000, f1: 900, q: 1, gain: 0.1, send: 0.1 }); tone(d, t + 0.12, { f0: 500, f1: 950, dur: 0.15, gain: 0.1, send: 0.2 }); },
  // pedina creata: campanella magica
  token: (d, t) => { tone(d, t, { f0: 880, dur: 0.4, gain: 0.08, send: 0.4 }); tone(d, t + 0.06, { f0: 1320, dur: 0.4, gain: 0.06, send: 0.4 }); },
  // segnalini +1/+1: due note che salgono
  counters: (d, t) => { tone(d, t, { f0: 659, type: 'triangle', dur: 0.2, gain: 0.07, send: 0.3 }); tone(d, t + 0.09, { f0: 988, type: 'triangle', dur: 0.3, gain: 0.07, send: 0.3 }); },
  // scartare: carta che vola via
  discard: (d, t) => noise(d, t, { dur: 0.22, f0: 2400, f1: 700, q: 1.4, gain: 0.12, send: 0.1 }),
  // macinare: carte che cadono nel cimitero
  mill: (d, t) => { noise(d, t, { dur: 0.1, f0: 2000, f1: 900, q: 1.5, gain: 0.1, send: 0.05 }); noise(d, t + 0.09, { dur: 0.1, f0: 1800, f1: 800, q: 1.5, gain: 0.09, send: 0.05 }); },
  // dal cimitero al campo: cupo che risale
  reanimate: (d, t) => { tone(d, t, { f0: 55, f1: 220, type: 'sawtooth', dur: 0.8, gain: 0.07, attack: 0.3, send: 0.5 }); tone(d, t + 0.5, { f0: 880, dur: 0.6, gain: 0.06, send: 0.6 }); },
  // neutralizzata: suono che si spegne verso il basso
  countered: (d, t) => { noise(d, t, { dur: 0.5, f0: 3000, f1: 200, q: 3, gain: 0.15, send: 0.3 }); tone(d, t, { f0: 600, f1: 150, type: 'square', dur: 0.35, gain: 0.04, send: 0.2 }); },
  // attacco: spada sguainata
  attack: (d, t) => { noise(d, t, { dur: 0.45, type: 'highpass', f0: 2500, f1: 7000, gain: 0.1, attack: 0.25, send: 0.2 }); metal(d, t + 0.4, [1240, 1890, 2710, 3480], { dur: 1.1, gain: 0.06 }); },
  // blocco: scudo colpito
  block: (d, t) => { noise(d, t, { dur: 0.12, type: 'lowpass', f0: 1200, gain: 0.25, send: 0.1 }); metal(d, t, [420, 980, 1530, 2210], { dur: 0.7, gain: 0.08 }); },
  // danno a un giocatore (perdita di vita): pugno
  hit: (d, t) => { noise(d, t, { dur: 0.14, type: 'lowpass', f0: 600, gain: 0.35, send: 0.05 }); tone(d, t, { f0: 120, f1: 40, dur: 0.22, gain: 0.35, send: 0.05 }); },
  // guadagnare vita: luce calda
  gain: (d, t) => { [523, 659, 784].forEach((f, k) => tone(d, t + k * 0.07, { f0: f, dur: 0.7, gain: 0.05, attack: 0.03, send: 0.6 })); },
  // abilità innescata: rintocco
  trigger: (d, t) => tone(d, t, { f0: 1568, type: 'triangle', dur: 0.25, gain: 0.05, send: 0.4 }),
  // abilità attivata: scatto
  activate: (d, t) => { noise(d, t, { dur: 0.03, f0: 3500, q: 3, gain: 0.12, send: 0 }); noise(d, t + 0.05, { dur: 0.03, f0: 2800, q: 3, gain: 0.1, send: 0 }); tone(d, t + 0.05, { f0: 660, dur: 0.15, gain: 0.05, send: 0.2 }); },
  // mana: cristallo
  mana: (d, t) => tone(d, t, { f0: 2093 + Math.random() * 300, dur: 0.12, gain: 0.025, send: 0.3 }),
  // sottofase di stap: le carte che si raddrizzano
  untap: (d, t) => { for (let k = 0; k < 3; k++) noise(d, t + k * 0.06, { dur: 0.06, f0: 1600, q: 2, gain: 0.06, send: 0.05 }); },
  // inizio del tuo turno: gong lontano
  turn: (d, t) => metal(d, t, [98, 151, 233, 312], { dur: 1.8, gain: 0.06, send: 0.6 }),
  // trasformazione / girata a faccia in su: carta che si capovolge
  flip: (d, t) => { noise(d, t, { dur: 0.15, f0: 900, f1: 3000, q: 1, gain: 0.1, send: 0.1 }); noise(d, t + 0.13, { dur: 0.06, f0: 1500, q: 1, gain: 0.14, send: 0.1 }); },
  // prevenzione, rigenerazione, nebbia: scudo magico
  shield: (d, t) => { [440, 554, 659].forEach((f) => tone(d, t, { f0: f, type: 'triangle', dur: 0.8, gain: 0.04, attack: 0.1, send: 0.6 })); },
  // cercare nel grimorio: sfogliare
  search: (d, t) => { for (let k = 0; k < 8; k++) noise(d, t + k * 0.07, { dur: 0.05, f0: 2200 + Math.random() * 800, q: 2, gain: 0.07, send: 0.05 }); },
  monarch: (d, t) => { horn(d, t, 392, 0.2); horn(d, t + 0.2, 523, 0.5); },
  win: (d, t) => [294, 370, 440, 587].forEach((f, k) => horn(d, t + k * 0.22, f, k === 3 ? 1.4 : 0.25)),
  lose: (d, t) => [294, 262, 233, 220].forEach((f, k) => horn(d, t + k * 0.35, f, k === 3 ? 1.4 : 0.35, 0.06)),
};
export const SOUND_KINDS = Object.keys(S);

export const audio = {
  prefs: () => ({ ...prefs }),
  /** Da chiamare dopo un tocco/clic dell'utente: i browser avviano l'audio solo così. */
  wake() { if (ensure()) ctx.resume?.(); if (track && prefs.music && track.paused) track.play().catch(() => {}); },
  setSfx(on) { prefs.sfx = !!on; save(); },
  setVolume(v) { prefs.vol = Math.max(0, Math.min(1, v)); save(); if (track) track.volume = prefs.vol * 0.5; },
  /** Suona l'effetto di quell'azione (vedi S). */
  play(kind, delay = 0) {
    if (!prefs.sfx || !S[kind] || !ensure()) return;
    ctx.resume?.();
    const g = ctx.createGain(); g.gain.value = prefs.vol; g.connect(out);
    S[kind](g, ctx.currentTime + 0.01 + delay);
    setTimeout(() => g.disconnect(), 4000 + delay * 1000);
  },
  // ---- tappeto musicale (file fornito in futuro): loop sotto gli effetti
  setTrack(url) { if (track) { track.pause(); track = null; } if (!url) return; track = new Audio(url); track.loop = true; track.volume = prefs.vol * 0.5; if (prefs.music) track.play().catch(() => {}); },
  setMusic(on) { prefs.music = !!on; save(); if (!track) return; if (on) track.play().catch(() => {}); else track.pause(); },
  stopTrack() { if (track) track.pause(); },
};

// ------------------------------------------------------------- dallo stato del tavolo ai suoni
/** Fotografia del tavolo: zona e stato di ogni oggetto, ordine dei grimori, registro e punti vita. */
export function snapTable(R, s) {
  const o = {};
  for (const [iid, ob] of Object.entries(s.objects)) {
    o[iid] = { z: ob.zone, tap: !!ob.tapped, ctr: (ob.counters || 0) + Object.values(ob.named || {}).reduce((a, b) => a + b, 0), land: ob.zone !== 'library' && !ob.hidden && R.is(s, iid, 'Land') };
  }
  return { o, lib: s.players.map((p) => [...p.library]), log: s.log.length, life: s.players.map((p) => p.life) };
}
const ORDER = ['win', 'lose', 'shuffle', 'countered', 'cast', 'attack', 'block', 'destroy', 'sacrifice', 'exile', 'reanimate', 'bounce', 'land', 'enter', 'token', 'resolve', 'hit', 'gain', 'counters', 'flip', 'shield', 'monarch', 'search', 'discard', 'mill', 'draw', 'trigger', 'activate', 'turn', 'untap', 'mana'];
/** Le azioni avvenute tra due fotografie, come elenco di suoni (al massimo 5, i più importanti prima). */
export function tableSounds(a, b, log = [], me = 0) {
  if (!a || !b) return [];
  const k = new Set();
  const fresh = log.slice(a.log, b.log);
  const has = (ty) => fresh.some((e) => e.type === ty);
  let untaps = 0;
  for (const [iid, x] of Object.entries(a.o)) {
    const y = b.o[iid];
    if (!y) { if (x.z === 'battlefield') k.add(has('sacrificed') ? 'sacrifice' : 'destroy'); continue; } // pedina che smette di esistere
    if (x.z === y.z) {
      if (x.z === 'battlefield') { if (y.ctr > x.ctr) k.add('counters'); if (x.tap && !y.tap) untaps++; }
      continue;
    }
    const tr = `${x.z}>${y.z}`;
    if (tr === 'library>hand' || tr === 'graveyard>hand') k.add('draw');
    else if (tr === 'library>graveyard') k.add('mill');
    else if (tr === 'hand>battlefield') k.add(y.land ? 'land' : 'enter');
    else if (y.z === 'stack') k.add('cast');
    else if (tr === 'hand>graveyard') k.add('discard');
    else if (x.z === 'stack' && y.z === 'battlefield') k.add('enter');
    else if (x.z === 'stack') k.add(has('countered') || has('fizzle') ? 'countered' : 'resolve');
    else if (x.z === 'battlefield' && (y.z === 'graveyard' || y.z === 'command')) k.add(has('sacrificed') ? 'sacrifice' : 'destroy');
    else if (y.z === 'exile') k.add('exile');
    else if (x.z === 'battlefield' && (y.z === 'hand' || y.z === 'library')) k.add('bounce');
    else if (x.z === 'graveyard' && y.z === 'battlefield') k.add('reanimate');
    else if (y.z === 'battlefield') k.add(y.land ? 'land' : 'enter');
  }
  for (const [iid, y] of Object.entries(b.o)) if (!a.o[iid] && y.z === 'battlefield') k.add('token');
  if (untaps >= 2) k.add('untap');
  // mescolare: lo stesso grimorio con molte carte in un ordine diverso (non i pochi spostamenti di scrutare)
  a.lib.forEach((pa, p) => {
    const pb = b.lib[p] || [];
    const inB = new Set(pb), inA = new Set(pa);
    const ca = pa.filter((i) => inB.has(i)), cb = pb.filter((i) => inA.has(i));
    if (ca.length >= 8 && ca.filter((i, j) => cb[j] !== i).length > 5) k.add('shuffle');
  });
  b.life.forEach((l, p) => { if (l < a.life[p]) k.add('hit'); else if (l > a.life[p]) k.add('gain'); });
  for (const e of fresh) {
    if (e.type === 'start') k.add('shuffle');
    else if (e.type === 'attack' || e.type === 'block' || e.type === 'trigger' || e.type === 'activate' || e.type === 'mana' || e.type === 'search' || e.type === 'monarch') k.add(e.type);
    else if (e.type === 'countered' || e.type === 'fizzle') k.add('countered');
    else if (e.type === 'transform' || e.type === 'unmorph') k.add('flip');
    else if (e.type === 'prevented' || e.type === 'regenShield' || e.type === 'regenerated' || e.type === 'fog') k.add('shield');
    else if (e.type === 'turn' && e.pid === me) k.add('turn');
    else if (e.type === 'win') k.add(e.pid === me ? 'win' : 'lose');
    else if (e.type === 'gameDraw' || (e.type === 'lose' && e.pid === me)) k.add('lose');
  }
  if (k.has('win') || k.has('lose')) { k.delete('hit'); }
  return ORDER.filter((x) => k.has(x)).slice(0, 5);
}
