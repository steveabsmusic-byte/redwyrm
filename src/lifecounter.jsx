// Segnapunti da tavolo a tutto schermo (pagina a parte: segnapunti.html, installabile da sola sulla schermata Home).
// Un riquadro per giocatore (da 2 a 5) con l'illustrazione scelta dal giocatore a tutto sfondo, girato verso il suo posto:
// metà sinistra −1, metà destra +1 (dal punto di vista del giocatore), tenendo premuto ±10.
// Barra dei segnalini: danni da comandante per ogni avversario e ogni suo comandante (fuori a 21 dallo stesso, CR 903.10a;
// il danno toglie anche i punti vita, CR 119.2, opzione disattivabile), veleno (fuori a 10), tassa del comandante, energia, esperienza.
// Barra centrale: nuova partita, giocatori, impostazioni, dadi / moneta / chi inizia.
import React, { useEffect, useRef, useState } from 'react';
import { makeT, detectLang } from './i18n.js';
import { getFile } from './lib/db.js';

const KEY = 'rw.lifecounter2';
const OLD_KEY = 'rw.lifecounter';
const COLORS = ['#c0392b', '#2e74c0', '#2f9e55', '#8e44ad', '#d4880f', '#16a3a3', '#c2407a', '#6b6f78'];
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch {} };

// posti intorno al telefono appoggiato al centro del tavolo: area della griglia e rotazione del riquadro di ogni giocatore
// (in verticale i lati lunghi sono a sinistra e a destra, in orizzontale sopra e sotto)
const SEATS = {
  portrait: { 2: [180, 0], 3: [90, -90, 0], 4: [90, 90, -90, -90], 5: [90, 90, -90, -90, 0] },
  landscape: { 2: [90, -90], 3: [90, 180, 0], 4: [180, 0, 180, 0], 5: [180, 0, 180, 0, -90] },
};
// segnalini opzionali della barra (oltre ai danni da comandante)
const EXTRA = [
  { k: 'poison', ic: '☣', max: 10 },
  { k: 'tax', ic: '♛', step: 2 },
  { k: 'energy', ic: '⚡' },
  { k: 'exp', ic: '✦' },
];
const landscapeNow = () => typeof matchMedia === 'function' && matchMedia('(orientation: landscape)').matches;
const isOut = (p) => p.life <= 0 || (p.c.poison || 0) >= 10 || Object.values(p.cmd).some((v) => v >= 21);
// perché è uscito: 10 segnalini veleno, 21 danni dallo stesso comandante, punti vita a 0 o meno (le stesse soglie di isOut)
const outCause = (p) => ((p.c.poison || 0) >= 10 ? 'poison' : Object.values(p.cmd).some((v) => v >= 21) ? 'cmd' : 'life');

/** Drago di Redwyrm (disegno originale): entra dall'alto e sputa fuoco sul riquadro del giocatore eliminato. */
function Dragon() {
  return (
    <svg className="lc-dragon" viewBox="-100 -12 200 152" aria-hidden="true">
      <defs>
        <linearGradient id="lcdHead" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c62a1c" /><stop offset="1" stopColor="#6e0f0b" /></linearGradient>
        <linearGradient id="lcdWing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7d1610" /><stop offset="1" stopColor="#2b0605" /></linearGradient>
        <radialGradient id="lcdMouth"><stop offset="0" stopColor="#fff3b0" /><stop offset=".5" stopColor="#ffb21e" /><stop offset="1" stopColor="#e4400c" /></radialGradient>
      </defs>
      <g className="lc-wings">
        {[1, -1].map((k) => (
          <g key={k} transform={`scale(${k},1)`}>
            <path d="M-16 34 L-98 -8 L-86 14 L-99 22 L-80 32 L-94 44 L-66 46 L-74 60 L-40 54 Z" fill="url(#lcdWing)" stroke="#1d0303" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M-16 34 L-86 14 M-16 34 L-80 32 M-16 34 L-66 46" stroke="#a5261b" strokeWidth="1.2" fill="none" />
          </g>
        ))}
      </g>
      <path d="M-17 -12 L17 -12 L23 40 L-23 40 Z" fill="#82150f" />
      {[1, -1].map((k) => (
        <g key={k} transform={`scale(${k},1)`}>
          <path d="M-22 24 Q-50 4 -44 -10 Q-34 6 -13 20 Z" fill="#efdcae" stroke="#7a6640" strokeWidth="1" />
          <path d="M-28 40 Q-40 44 -36 56 Q-30 48 -24 47 Z" fill="#5a0d09" />
        </g>
      ))}
      <path d="M-31 26 Q-34 52 -21 76 L-15 101 Q0 109 15 101 L21 76 Q34 52 31 26 Q0 12 -31 26 Z" fill="url(#lcdHead)" stroke="#2b0605" strokeWidth="2" strokeLinejoin="round" />
      <path d="M-12 66 Q0 62 12 66 M-10 78 Q0 74 10 78" stroke="#5a0d09" strokeWidth="1.6" fill="none" />
      {[1, -1].map((k) => (
        <g key={k} transform={`scale(${k},1)`}>
          <path d="M-29 37 L-6 49 L-5 44 Z" fill="#3b0806" />
          <ellipse className="lc-eye" cx="-15" cy="53" rx="6.5" ry="3.2" fill="#ffd23f" />
          <ellipse cx="-15" cy="53" rx="1.3" ry="3" fill="#1d0303" />
          <ellipse cx="-6" cy="94" rx="2.2" ry="1.6" fill="#2b0605" />
        </g>
      ))}
      <ellipse className="lc-maw" cx="0" cy="109" rx="12" ry="7" fill="url(#lcdMouth)" />
      <path d="M-14 104 L-10 130 Q0 137 10 130 L14 104 Q0 113 -14 104 Z" fill="#6e0f0b" stroke="#2b0605" strokeWidth="2" strokeLinejoin="round" />
      <path d="M-11 103 l2 6 l2 -6 M7 103 l2 6 l2 -6 M-9 112 l2 -5 l2 5 M5 112 l2 -5 l2 5" fill="#fff8e6" />
    </svg>
  );
}
const blankProfile = (i) => ({ name: '', color: COLORS[i], partner: false, art: null });

function fresh(cfg) {
  return { cmdLosesLife: cfg.cmdLosesLife, players: Array.from({ length: cfg.n }, () => ({ life: cfg.life0, c: {}, cmd: {} })) };
}
function initial() {
  const s = load(KEY);
  // stato salvato valido; uno rovinato (o di una versione intermedia) non deve bloccare la pagina: si riparte da zero
  if (s?.cfg?.profiles && Array.isArray(s.game?.players) && s.game.players.length >= 2 && s.game.players.length <= 5) {
    const cfg = { n: s.game.players.length, life0: 40, cmdLosesLife: true, straight: false, ...s.cfg, counters: { poison: true, tax: true, energy: false, exp: false, ...(s.cfg.counters || {}) }, profiles: Array.from({ length: 5 }, (_, i) => ({ ...blankProfile(i), ...(s.cfg.profiles[i] || {}) })) };
    return { cfg, game: { ...s.game, players: s.game.players.map((p) => ({ life: Number.isFinite(p?.life) ? p.life : cfg.life0, c: { ...(p?.c || {}) }, cmd: { ...(p?.cmd || {}) } })) } };
  }
  // dalla versione precedente: nomi e "2 comandanti"
  const o = load(OLD_KEY);
  const oc = o?.cfg || {};
  const cfg = {
    n: oc.n || 4, life0: oc.life0 || 40, cmdLosesLife: oc.cmdLosesLife ?? true, straight: !!oc.straight,
    counters: { poison: true, tax: true, energy: false, exp: false },
    profiles: Array.from({ length: 5 }, (_, i) => ({ ...blankProfile(i), name: oc.names?.[i] || '', partner: !!oc.partner?.[i] })),
  };
  return { cfg, game: fresh(cfg), fresh: !o };
}

/** Pulsante che ripete tenendo premuto: tocco = un passo, tenuto = passi grandi. */
function Hold({ className, onStep, children, label }) {
  const tm = useRef({ t: 0, i: 0, long: false });
  const stop = () => { clearTimeout(tm.current.t); clearInterval(tm.current.i); };
  const down = (e) => {
    e.preventDefault();
    stop();
    tm.current.long = false;
    tm.current.t = setTimeout(() => { tm.current.long = true; onStep(true); tm.current.i = setInterval(() => onStep(true), 450); }, 450);
  };
  const up = (e) => { e.preventDefault(); const wasLong = tm.current.long; stop(); if (!wasLong) onStep(false); };
  useEffect(() => stop, []);
  return <button className={className} aria-label={label} onPointerDown={down} onPointerUp={up} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>{children}</button>;
}

const artStyle = (pr) => (pr?.art?.url ? { backgroundImage: `url("${pr.art.url}")` } : undefined);

export function LifeCounter() {
  const t = makeT(detectLang());
  const [init] = useState(initial);
  const [cfg, setCfg] = useState(init.cfg);
  const [game, setGame] = useState(init.game);
  const [sheet, setSheet] = useState(init.fresh ? { kind: 'menu' } : null); // menu | player | dice
  const [mode, setMode] = useState({}); // giocatore → 'life' | 'cmd' | chiave di un segnalino
  const [delta, setDelta] = useState({});
  const [hl, setHl] = useState(null); // giocatore evidenziato da "chi inizia"
  const [land, setLand] = useState(landscapeNow);
  const [full, setFull] = useState(false);
  useEffect(() => { const mq = matchMedia('(orientation: landscape)'); const f = () => setLand(mq.matches); mq.addEventListener?.('change', f); return () => mq.removeEventListener?.('change', f); }, []);
  const dt = useRef({});
  // eliminazioni: quando un giocatore esce arriva il drago (solo nel passaggio da "in gioco" a "fuori", non all'apertura)
  const [kill, setKill] = useState({});
  const prevOut = useRef(null);
  useEffect(() => {
    const now = game.players.map(isOut);
    const prev = prevOut.current;
    prevOut.current = now;
    if (!prev || prev.length !== now.length) return;
    now.forEach((o, i) => {
      if (!o || prev[i]) return;
      const at = Date.now() + i;
      setKill((k) => ({ ...k, [i]: { at, cause: outCause(game.players[i]) } }));
      buzz([40, 60, 40, 60, 260]);
      setTimeout(() => setKill((k) => { if (k[i]?.at !== at) return k; const o2 = { ...k }; delete o2[i]; return o2; }), 4200);
    });
  }, [game]);
  useEffect(() => { setFull(!store({ cfg, game })); }, [cfg, game]);
  // schermo sempre acceso
  useEffect(() => {
    let lock = null;
    const get = () => navigator.wakeLock?.request?.('screen').then((l) => { lock = l; }).catch(() => {});
    get();
    const vis = () => { if (!document.hidden) get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release?.().catch(() => {}); };
  }, []);

  const n = game.players.length;
  const prof = (i) => cfg.profiles[i] || blankProfile(i);
  const name = (i) => prof(i).name || t('sbPlayerN', { n: i + 1 });
  const show = (key, d) => {
    setDelta((x) => ({ ...x, [key]: (x[key] || 0) + d }));
    clearTimeout(dt.current[key]);
    dt.current[key] = setTimeout(() => setDelta((x) => { const o = { ...x }; delete o[key]; return o; }), 2200);
  };
  const upd = (i, fn) => setGame((g) => ({ ...g, players: g.players.map((p, k) => (k === i ? fn({ ...p, c: { ...p.c }, cmd: { ...p.cmd } }) : p)) }));
  const life = (i, d) => { buzz(); upd(i, (p) => ({ ...p, life: p.life + d })); show(`l${i}`, d); };
  const counter = (i, k, d) => { buzz(); upd(i, (p) => { p.c[k] = Math.max(0, (p.c[k] || 0) + d); return p; }); };
  const cmd = (i, key, d) => {
    const cur = game.players[i].cmd[key] || 0;
    const applied = Math.max(0, cur + d) - cur;
    if (!applied) return;
    buzz();
    upd(i, (p) => { p.cmd[key] = cur + applied; return game.cmdLosesLife ? { ...p, life: p.life - applied } : p; });
    if (game.cmdLosesLife) show(`l${i}`, -applied);
  };
  const setProfile = (i, pr) => setCfg((c) => ({ ...c, profiles: c.profiles.map((x, k) => (k === i ? pr : x)) }));

  const rot = (i) => (cfg.straight ? 0 : SEATS[land ? 'landscape' : 'portrait'][n][i]);
  const start = (c) => { setCfg(c); setGame(fresh(c)); setMode({}); setDelta({}); setKill({}); setSheet(null); };
  const reset = () => { if (confirm(t('sbResetQ'))) start(cfg); };
  const pickFirst = () => {
    setSheet(null);
    let k = 0;
    const final = Math.floor(Math.random() * n);
    const spins = n * 2 + final;
    const step = () => { setHl(k % n); buzz(5); if (k++ < spins) setTimeout(step, 70 + k * 6); else setTimeout(() => setHl(null), 2600); };
    step();
  };
  const extras = EXTRA.filter((e) => cfg.counters[e.k]);

  return (
    <div className={`lc n${n} ${land ? 'land' : 'port'} ${cfg.straight ? 'straight' : ''}`}>
      {game.players.map((p, i) => {
        const pr = prof(i);
        const m = mode[i] || 'life';
        const out = isOut(p);
        const cmdCells = game.players.map((_, k) => k).filter((k) => k !== i).flatMap((k) => (prof(k).partner ? [0, 1] : [0]).map((c) => ({ key: `${k}:${c}`, k, c })));
        const taxKeys = pr.partner ? ['tax', 'tax2'] : ['tax'];
        const ex = m !== 'life' && m !== 'cmd' ? EXTRA.find((e) => e.k === m.replace(/2$/, '')) : null;
        const setM = (k) => setMode({ ...mode, [i]: mode[i] === k ? 'life' : k });
        return (
          <section key={i} className={`lc-tile a${i} ${hl === i ? 'hl' : ''}`} style={{ '--pc': pr.color || COLORS[i] }}>
            <div className={`lc-in r${rot(i)} ${out ? 'out' : ''} m-${m}`}>
              <div className="lc-bg" style={artStyle(pr)} />
              {m !== 'cmd' && <>
                <Hold className="lc-half minus" label="−" onStep={(big) => (ex ? counter(i, m, -(ex.step || 1)) : life(i, big ? -10 : -1))}><span>−</span></Hold>
                <Hold className="lc-half plus" label="+" onStep={(big) => (ex ? counter(i, m, ex.step || 1) : life(i, big ? 10 : 1))}><span>+</span></Hold>
                <div className="lc-num">
                  {ex && <i className="lc-kind">{ex.ic}{m === 'tax2' ? '²' : ''}</i>}
                  <b>{ex ? p.c[m] || 0 : p.life}</b>
                  {!ex && delta[`l${i}`] ? <small className={delta[`l${i}`] < 0 ? 'neg' : 'pos'}>{delta[`l${i}`] > 0 ? `+${delta[`l${i}`]}` : delta[`l${i}`]}</small> : null}
                  {ex?.max && <small className="lc-of">/{ex.max}</small>}
                </div>
              </>}
              {m === 'cmd' && (
                <div className={`lc-cmd c${cmdCells.length}`}>
                  {cmdCells.map(({ key, k, c }) => {
                    const v = p.cmd[key] || 0;
                    return (
                      <div key={key} className={`lc-cell ${v >= 21 ? 'max' : ''}`} style={{ '--sc': prof(k).color || COLORS[k] }}>
                        <div className="lc-bg" style={artStyle(prof(k))} />
                        <Hold className="lc-half minus" label="−" onStep={() => cmd(i, key, -1)}><span>−</span></Hold>
                        <Hold className="lc-half plus" label="+" onStep={() => cmd(i, key, 1)}><span>+</span></Hold>
                        <div className="lc-cnum"><b>{v}</b><small>{name(k)}{prof(k).partner ? ` ${c ? 'II' : 'I'}` : ''}</small></div>
                      </div>
                    );
                  })}
                </div>
              )}
              <button className="lc-name" onClick={() => setSheet({ kind: 'player', i })}>{out && '☠ '}{name(i)}</button>
              {pr.art?.artist && <span className="lc-credit">🖌 {pr.art.artist}</span>}
              <div className="lc-bar">
                {m !== 'life' && <button className="lc-chip life" onClick={() => setM('life')}>♥ {p.life}</button>}
                <button className={`lc-chip cmdc ${m === 'cmd' ? 'on' : ''}`} onClick={() => setM('cmd')} aria-label={t('sbCmdFrom')}>
                  {cmdCells.map(({ key, k }) => { const v = p.cmd[key] || 0; return <span key={key} className={v >= 21 ? 'max' : ''} style={{ '--sc': prof(k).color || COLORS[k] }}>{v}</span>; })}
                </button>
                {extras.flatMap((e) => (e.k === 'tax' ? taxKeys : [e.k]).map((k) => (
                  <button key={k} className={`lc-chip ${m === k ? 'on' : ''} ${p.c[k] ? '' : 'zero'} ${e.max && (p.c[k] || 0) >= e.max ? 'max' : ''}`} onClick={() => setM(k)}>
                    <i>{e.ic}{k === 'tax2' ? '²' : ''}</i> {p.c[k] || 0}
                  </button>
                )))}
              </div>
            </div>
            {kill[i] && (
              <div key={kill[i].at} className={`lc-in lc-fx r${rot(i)} cause-${kill[i].cause}`} aria-live="polite">
                <div className="lc-heat" />
                <div className="lc-flame"><i /><i /><i /></div>
                <Dragon />
                <div className="lc-dead"><b>☠</b><span>{t(`sbDeath_${kill[i].cause}`, { p: name(i) })}</span></div>
              </div>
            )}
          </section>
        );
      })}
      <nav className="lc-tools">
        <button onClick={reset} aria-label={t('sbReset')}>↺</button>
        <button className="ring" onClick={() => setSheet({ kind: 'menu' })} aria-label={t('players')}>{n}</button>
        <button onClick={() => setSheet({ kind: 'menu' })} aria-label="menu">⚙</button>
        <button onClick={() => setSheet({ kind: 'dice' })} aria-label={t('sbDice')}>🎲</button>
      </nav>
      {full && <div className="lc-warn">{t('sbFull')}</div>}
      {sheet?.kind === 'menu' && <Menu t={t} cfg={cfg} onStart={start} onClose={() => setSheet(null)} onPlayer={(i) => setSheet({ kind: 'player', i })} onCfg={setCfg} />}
      {sheet?.kind === 'player' && <PlayerSheet t={t} i={sheet.i} pr={prof(sheet.i)} onSave={(pr) => { setProfile(sheet.i, pr); setSheet(null); }} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'dice' && <DiceSheet t={t} onFirst={pickFirst} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Sheet({ title, onClose, children }) {
  return (
    <div className="lc-menu" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lc-sheet">
        <div className="lc-row between"><b>{title}</b><button className="lc-x" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

function Menu({ t, cfg, onStart, onClose, onPlayer, onCfg }) {
  const [c, setC] = useState(cfg);
  // le modifiche che non ricominciano la partita valgono subito
  const live = (patch) => { setC({ ...c, ...patch }); onCfg((x) => ({ ...x, ...patch })); };
  return (
    <Sheet title={`🧮 ${t('scoreboard')}`} onClose={onClose}>
      <h4>{t('players')}</h4>
      <div className="lc-row">{[2, 3, 4, 5].map((k) => <button key={k} className={`lc-opt-btn ${c.n === k ? 'on' : ''}`} onClick={() => setC({ ...c, n: k })}>{k}</button>)}</div>
      <h4>{t('sbStartLife')}</h4>
      <div className="lc-row">{[20, 25, 30, 40].map((k) => <button key={k} className={`lc-opt-btn ${c.life0 === k ? 'on' : ''}`} onClick={() => setC({ ...c, life0: k })}>♥ {k}</button>)}</div>
      <div className="lc-names">
        {Array.from({ length: c.n }, (_, i) => {
          const pr = cfg.profiles[i];
          return (
            <button key={i} className="lc-prow" style={{ '--pc': pr.color }} onClick={() => onPlayer(i)}>
              <span className="lc-thumb" style={artStyle(pr)} />
              <span className="lc-pname">{pr.name || t('sbPlayerN', { n: i + 1 })}{pr.partner ? ' · II' : ''}</span>
              <span>✎</span>
            </button>
          );
        })}
      </div>
      <h4>{t('sbCounters')}</h4>
      <div className="lc-row">
        {EXTRA.map((e) => <button key={e.k} className={`lc-opt-btn ${c.counters[e.k] ? 'on' : ''}`} onClick={() => live({ counters: { ...c.counters, [e.k]: !c.counters[e.k] } })}>{e.ic} {t(`sbC_${e.k}`)}</button>)}
      </div>
      <label className="lc-opt"><input type="checkbox" checked={c.cmdLosesLife} onChange={(e) => setC({ ...c, cmdLosesLife: e.target.checked })} /> {t('sbCmdLife')}</label>
      <label className="lc-opt"><input type="checkbox" checked={!!c.straight} onChange={(e) => live({ straight: e.target.checked })} /> {t('sbStraight')}</label>
      <button className="lc-big primary" onClick={() => onStart({ ...cfg, ...c, profiles: cfg.profiles })}>⚔ {t('sbStart')}</button>
      <a className="lc-back" href="./">← Redwyrm</a>
    </Sheet>
  );
}

/** Illustrazioni: ricerca online su Scryfall (tutte le versioni di ogni carta) o, senza rete, tra le carte già sul dispositivo. */
async function searchArt(q) {
  try {
    const r = await fetch(`https://api.scryfall.com/cards/search?unique=art&order=name&q=${encodeURIComponent(q)}`);
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    return (j.data || []).map((c) => {
      const iu = c.image_uris || c.card_faces?.[0]?.image_uris;
      return iu?.art_crop ? { url: iu.art_crop, name: c.name, artist: c.artist || c.card_faces?.[0]?.artist || '', set: (c.set || '').toUpperCase() } : null;
    }).filter(Boolean).slice(0, 90);
  } catch {
    const cards = await getFile('cards.json').catch(() => null);
    if (!cards) throw new Error('offline');
    const s = q.toLowerCase();
    return cards.filter((c) => c.img?.a && c.n.toLowerCase().includes(s)).slice(0, 60).map((c) => ({ url: c.img.a, name: c.n, artist: '', set: '' }));
  }
}
/** Foto dal dispositivo, ridotta per stare nell'archivio del browser. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      resolve(cv.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function PlayerSheet({ t, i, pr, onSave, onClose }) {
  const [p, setP] = useState(pr);
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (e) => {
    e?.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true); setErr('');
    try { setRes(await searchArt(q.trim())); } catch { setErr(t('sbOffline')); setRes(null); }
    setBusy(false);
  };
  const upload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { setP({ ...p, art: { url: await shrink(f), name: '', artist: '' } }); } catch {}
  };
  return (
    <Sheet title={t('sbPlayerN', { n: i + 1 })} onClose={onClose}>
      <div className="lc-preview" style={{ '--pc': p.color, ...artStyle(p) }}><span>{p.name || t('sbPlayerN', { n: i + 1 })}</span></div>
      <input className="lc-input" value={p.name} placeholder={t('sbPlayerN', { n: i + 1 })} maxLength={16} onChange={(e) => setP({ ...p, name: e.target.value })} />
      <div className="lc-row">{COLORS.map((col) => <button key={col} className={`lc-dot ${p.color === col ? 'on' : ''}`} style={{ '--pc': col }} onClick={() => setP({ ...p, color: col })} aria-label={col} />)}</div>
      <label className="lc-opt"><input type="checkbox" checked={!!p.partner} onChange={(e) => setP({ ...p, partner: e.target.checked })} /> {t('sbPartner')}</label>
      <h4>{t('sbArt')}</h4>
      <form className="lc-row" onSubmit={go}>
        <input className="lc-input grow" value={q} placeholder={t('sbSearchArt')} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
        <button className="lc-opt-btn" type="submit" disabled={busy}>{busy ? '…' : '🔍'}</button>
      </form>
      <div className="lc-row">
        <label className="lc-opt-btn">📷 {t('sbUpload')}<input type="file" accept="image/*" hidden onChange={upload} /></label>
        {p.art && <button className="lc-opt-btn" onClick={() => setP({ ...p, art: null })}>✕ {t('sbNoArt')}</button>}
      </div>
      {err && <div className="lc-err">{err}</div>}
      {res && !res.length && <div className="lc-err">{t('sbNoResults')}</div>}
      {res?.length > 0 && (
        <div className="lc-arts">
          {res.map((a) => (
            <button key={a.url} className={p.art?.url === a.url ? 'on' : ''} onClick={() => setP({ ...p, art: a })} title={`${a.name} ${a.set} ${a.artist}`}>
              <img src={a.url} alt={a.name} loading="lazy" />
              <small>{a.name}{a.set ? ` · ${a.set}` : ''}</small>
            </button>
          ))}
        </div>
      )}
      <button className="lc-big primary" onClick={() => onSave(p)}>✓ {t('sbSave')}</button>
    </Sheet>
  );
}

function DiceSheet({ t, onFirst, onClose }) {
  const [out, setOut] = useState(null);
  const roll = (k) => { buzz(20); setOut({ k, v: 1 + Math.floor(Math.random() * k), at: Date.now() }); };
  const coin = () => { buzz(20); setOut({ k: 'coin', v: Math.random() < 0.5 ? t('sbHeads') : t('sbTails'), at: Date.now() }); };
  return (
    <Sheet title={`🎲 ${t('sbDice')}`} onClose={onClose}>
      <div className="lc-row">
        {[6, 20].map((k) => <button key={k} className="lc-opt-btn" onClick={() => roll(k)}>d{k}</button>)}
        <button className="lc-opt-btn" onClick={coin}>🪙 {t('sbCoin')}</button>
      </div>
      {out && <div key={out.at} className="lc-roll">{out.k === 'coin' ? '🪙' : `d${out.k}`} <b>{out.v}</b></div>}
      <button className="lc-big primary" onClick={onFirst}>👑 {t('sbFirst')}</button>
    </Sheet>
  );
}
