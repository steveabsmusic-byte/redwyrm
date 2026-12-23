// Musica medievale epica e piccoli effetti sonori, generati dal browser (Web Audio): composizione originale,
// nessun file da scaricare, nessun diritto d'autore. Re minore con la cadenza in La maggiore (minore armonica),
// tamburi da guerra, archi gravi, bordone, corni e un coro sintetico che entrano a sezioni.

const PREF = 'rw.audio';
const BPM = 72;
const BAR = (4 * 60) / BPM;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

// progressione di 8 battute: Dm Bb C Dm F Gm Bb A
const PROG = [[50, 'm'], [46, 'M'], [48, 'M'], [50, 'm'], [41, 'M'], [43, 'm'], [46, 'M'], [45, 'M']];
// scala di re minore naturale; sull'accordo di La il Do diventa Do# (minore armonica)
const SCALE = [0, 2, 3, 5, 7, 8, 10];
const RHYTHMS = [[2, 1, 1], [1.5, 0.5, 2], [1, 1, 2], [3, 1], [1, 0.5, 0.5, 2], [2, 2], [4]];

let ctx = null, out = null, verb = null, noiseBuf = null;
let bus = null, timer = 0, bar = 0, nextAt = 0, lastNote = 69;
let prefs = { music: true, sfx: true, vol: 0.6 };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREF) || '{}') }; } catch {}
const save = () => { try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch {} };

function ensure() {
  if (ctx) return ctx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  out = ctx.createDynamicsCompressor();
  out.threshold.value = -14; out.ratio.value = 3;
  out.connect(ctx.destination);
  // riverbero da sala di pietra: risposta all'impulso generata (rumore che decade)
  verb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 3.2);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
  verb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.5;
  verb.connect(wet).connect(out);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (bus) ctx.resume(); });
  return ctx;
}
/** Collega un nodo all'uscita: diretto + una parte al riverbero. */
function route(node, dest, send = 0.3) {
  node.connect(dest);
  if (send > 0) { const g = ctx.createGain(); g.gain.value = send; node.connect(g).connect(verb); }
}

// ------------------------------------------------------------- strumenti
function strings(dest, notes, t, dur, level = 0.05) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 950; f.Q.value = 0.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.9); g.gain.setValueAtTime(level, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
  f.connect(g); route(g, dest, 0.45);
  for (const m of notes) for (const det of [-7, 6]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
    o.connect(f); o.start(t); o.stop(t + dur + 0.7);
  }
}
function drone(dest, root, t, dur) {
  for (const [m, typ, lv] of [[root - 12, 'triangle', 0.09], [root - 5, 'sine', 0.035]]) {
    const o = ctx.createOscillator(); o.type = typ; o.frequency.value = mtof(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv, t + 0.25); g.gain.setValueAtTime(lv, t + dur - 0.15); g.gain.linearRampToValueAtTime(0, t + dur + 0.2);
    o.connect(g); route(g, dest, 0.15); o.start(t); o.stop(t + dur + 0.25);
  }
}
function timpani(dest, m, t, lv = 0.5) {
  const o = ctx.createOscillator(); o.type = 'sine';
  const f = mtof(m);
  o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(lv, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  o.connect(g); route(g, dest, 0.35); o.start(t); o.stop(t + 1.5);
  const n = ctx.createBufferSource(); n.buffer = noiseBuf;
  const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 260;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(lv * 0.9, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  n.connect(nf).connect(ng); route(ng, dest, 0.3); n.start(t); n.stop(t + 0.3);
}
function frameDrum(dest, t, lv = 0.12) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 190; f.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(lv, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  n.connect(f).connect(g); route(g, dest, 0.4); n.start(t); n.stop(t + 0.35);
}
function horn(dest, m, t, dur, lv = 0.07) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.5;
  f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1700, t + 0.12); f.frequency.linearRampToValueAtTime(1200, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv, t + 0.08); g.gain.setValueAtTime(lv * 0.85, t + Math.max(0.1, dur - 0.1)); g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
  f.connect(g); route(g, dest, 0.5);
  const vib = ctx.createOscillator(); vib.frequency.value = 5;
  const vd = ctx.createGain(); vd.gain.setValueAtTime(0, t); vd.gain.linearRampToValueAtTime(7, t + Math.min(0.5, dur));
  vib.connect(vd);
  for (const det of [-4, 4]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
    vd.connect(o.detune); o.connect(f); o.start(t); o.stop(t + dur + 0.3);
  }
  vib.start(t); vib.stop(t + dur + 0.3);
}
function choir(dest, notes, t, dur, lv = 0.03) {
  // "aah": dente di sega attraverso due formanti
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv, t + 1.1); g.gain.setValueAtTime(lv, t + dur - 0.4); g.gain.linearRampToValueAtTime(0, t + dur + 0.8);
  route(g, dest, 0.7);
  for (const fr of [730, 1090]) {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fr; bp.Q.value = 6;
    bp.connect(g);
    for (const m of notes) for (const det of [-9, 9]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(bp); o.start(t); o.stop(t + dur + 0.9);
    }
  }
}

// ------------------------------------------------------------- composizione
const chordTones = (root, q) => [0, q === 'm' ? 3 : 4, 7].map((x) => root + x);
function melodyNote(root, q, strong) {
  // note della scala vicine alla precedente; sui tempi forti si preferiscono le note dell'accordo
  const pcs = new Set(chordTones(root, q).map((x) => x % 12));
  const cand = [];
  for (let m = 62; m <= 79; m++) {
    const pc = (m - 62 + 120) % 12;
    const inScale = SCALE.includes(pc) || (q === 'M' && root % 12 === 9 && pc === 11); // Do# sull'accordo di La
    if (!inScale) continue;
    if (q === 'M' && root % 12 === 9 && pc === 10) continue;
    const w = (strong ? (pcs.has(m % 12) ? 4 : 0.3) : 1) / (1 + Math.abs(m - lastNote) ** 1.3);
    cand.push([m, w]);
  }
  let r = Math.random() * cand.reduce((a, [, w]) => a + w, 0);
  for (const [m, w] of cand) { r -= w; if (r <= 0) return (lastNote = m); }
  return (lastNote = cand[0][0]);
}
function scheduleBar(b, t) {
  const cycle = Math.floor(b / 8) % 4; // 0: archi e tamburi · 1-2: corni · 3: coro e corni
  const i = b % 8;
  const [root, q] = PROG[i];
  const tones = chordTones(root + 12, q);
  strings(bus, [...tones, root + 24], t, BAR, cycle === 0 ? 0.04 : 0.05);
  drone(bus, root, t, BAR);
  // tamburi da guerra: battere forte, controtempo leggero, rullo prima della ripresa
  const tp = (beat, m, lv) => timpani(bus, m, t + beat * (BAR / 4), lv);
  tp(0, 38, cycle === 0 ? 0.4 : 0.55);
  tp(2.5, 33, 0.25);
  tp(3, 38, 0.32);
  if (i === 7) for (const [k, bt] of [3.25, 3.5, 3.75].entries()) tp(bt, 38, 0.2 + k * 0.12);
  frameDrum(bus, t + BAR / 4); frameDrum(bus, t + (3 * BAR) / 4);
  if (cycle >= 1) {
    let beat = 0;
    const rh = i === 7 ? [4] : RHYTHMS[Math.floor(Math.random() * RHYTHMS.length)];
    for (const len of rh) {
      const m = i === 7 && beat === 0 ? 69 : melodyNote(root, q, beat % 2 === 0);
      horn(bus, m, t + beat * (BAR / 4), len * (BAR / 4) * 0.95, cycle === 3 ? 0.06 : 0.07);
      beat += len;
    }
  }
  if (cycle === 3) choir(bus, tones.map((x) => x + 12), t, BAR);
}
function tick() {
  if (!ctx || !bus) return;
  while (nextAt < ctx.currentTime + 0.7) { scheduleBar(bar++, nextAt); nextAt += BAR; }
}

// ------------------------------------------------------------- effetti sonori
const SFX = {
  land: (g, t) => { timpani(g, 31, t, 0.35); },
  cast: (g, t) => { for (const [k, m] of [74, 78, 81, 86].entries()) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m); const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t + k * 0.05); e.gain.exponentialRampToValueAtTime(0.07, t + k * 0.05 + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.05 + 0.7); o.connect(e); route(e, g, 0.6); o.start(t + k * 0.05); o.stop(t + k * 0.05 + 0.75); } },
  attack: (g, t) => { horn(g, 57, t, 0.35, 0.09); horn(g, 62, t + 0.3, 0.6, 0.09); },
  hit: (g, t) => { timpani(g, 29, t, 0.5); frameDrum(g, t, 0.3); },
  dies: (g, t) => { timpani(g, 26, t, 0.45); horn(g, 50, t + 0.05, 0.5, 0.05); },
  win: (g, t) => { for (const [k, m] of [62, 66, 69, 74].entries()) horn(g, m, t + k * 0.22, k === 3 ? 1.4 : 0.25, 0.08); },
  lose: (g, t) => { for (const [k, m] of [62, 60, 58, 57].entries()) horn(g, m, t + k * 0.35, k === 3 ? 1.4 : 0.35, 0.06); },
};

export const audio = {
  prefs: () => ({ ...prefs }),
  /** Avvia la musica (va chiamata dopo un gesto dell'utente: tocco o clic). */
  start() {
    if (!prefs.music || !ensure()) return;
    ctx.resume?.();
    if (bus) return;
    bus = ctx.createGain();
    bus.gain.setValueAtTime(0, ctx.currentTime);
    bus.gain.linearRampToValueAtTime(prefs.vol * 0.8, ctx.currentTime + 2);
    bus.connect(out);
    bar = 0; nextAt = ctx.currentTime + 0.15;
    tick();
    timer = setInterval(tick, 150);
  },
  stop() {
    if (!bus) return;
    const b = bus; bus = null;
    clearInterval(timer);
    const now = ctx.currentTime;
    b.gain.cancelScheduledValues(now); b.gain.setValueAtTime(b.gain.value, now); b.gain.linearRampToValueAtTime(0, now + 0.8);
    setTimeout(() => b.disconnect(), 1500);
  },
  setMusic(on) { prefs.music = !!on; save(); if (on) this.start(); else this.stop(); },
  setSfx(on) { prefs.sfx = !!on; save(); },
  setVolume(v) {
    prefs.vol = Math.max(0, Math.min(1, v)); save();
    if (bus && ctx) { bus.gain.cancelScheduledValues(ctx.currentTime); bus.gain.setTargetAtTime(prefs.vol * 0.8, ctx.currentTime, 0.1); }
  },
  /** Effetto sonoro breve (gioca una terra, lancia una magia, attacco, danno, morte, vittoria, sconfitta). */
  sfx(kind) {
    if (!prefs.sfx || !SFX[kind] || !ensure()) return;
    ctx.resume?.();
    const g = ctx.createGain(); g.gain.value = prefs.vol * 0.9; g.connect(out);
    SFX[kind](g, ctx.currentTime + 0.01);
    setTimeout(() => g.disconnect(), 3000);
  },
};
