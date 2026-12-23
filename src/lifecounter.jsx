// Segnapunti da tavolo a tutto schermo (pagina a parte: segnapunti.html, installabile da sola sulla schermata Home).
// Un riquadro gigante per giocatore, girato verso il suo posto al tavolo: metà alta +1, metà bassa −1, tenendo premuto ±10.
// Veleno (fuori a 10) e danni da comandante per ogni avversario e comandante (fuori a 21 dallo stesso, CR 903.10a);
// il danno da comandante toglie anche i punti vita (CR 119.2), opzione disattivabile.
import React, { useEffect, useRef, useState } from 'react';
import { makeT, detectLang } from './i18n.js';

const KEY = 'rw.lifecounter';
const COLORS = ['#c0392b', '#2e74c0', '#2f9e55', '#8e44ad', '#d4880f'];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch {} };

// posti intorno al telefono appoggiato al centro del tavolo: rotazione del riquadro di ogni giocatore
// (in verticale i lati lunghi sono a sinistra e a destra, in orizzontale sopra e sotto)
const SEATS = {
  portrait: { 2: [180, 0], 3: [90, -90, -90], 4: [90, 90, -90, -90], 5: [90, 90, -90, -90, 0] },
  landscape: { 2: [90, -90], 3: [180, 0, 0], 4: [180, 180, 0, 0], 5: [180, 180, 0, 0, -90] },
};
const landscapeNow = () => typeof matchMedia === 'function' && matchMedia('(orientation: landscape)').matches;
const isOut = (p) => p.life <= 0 || p.poison >= 10 || Object.values(p.cmd).some((v) => v >= 21);

function fresh(cfg) {
  return { ...cfg, players: Array.from({ length: cfg.n }, (_, i) => ({ name: cfg.names[i] || '', life: cfg.life0, poison: 0, partner: !!cfg.partner[i], cmd: {} })) };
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

export function LifeCounter() {
  const t = makeT(detectLang());
  const saved = load();
  const [cfg, setCfg] = useState(saved?.cfg || { n: 4, life0: 40, cmdLosesLife: true, names: [], partner: [], straight: false });
  const [game, setGame] = useState(saved?.game || fresh(saved?.cfg || { n: 4, life0: 40, cmdLosesLife: true, names: [], partner: [] }));
  const [menu, setMenu] = useState(!saved);
  const [mode, setMode] = useState({}); // giocatore → 'life' | 'poison' | 'cmd'
  const [delta, setDelta] = useState({});
  const [land, setLand] = useState(landscapeNow);
  useEffect(() => { const mq = matchMedia('(orientation: landscape)'); const f = () => setLand(mq.matches); mq.addEventListener?.('change', f); return () => mq.removeEventListener?.('change', f); }, []);
  const dt = useRef({});
  useEffect(() => { store({ cfg, game }); }, [cfg, game]);
  // schermo sempre acceso
  useEffect(() => {
    let lock = null;
    const get = () => navigator.wakeLock?.request?.('screen').then((l) => { lock = l; }).catch(() => {});
    get();
    const vis = () => { if (!document.hidden) get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release?.().catch(() => {}); };
  }, []);

  const name = (i) => game.players[i]?.name || t('sbPlayerN', { n: i + 1 });
  const show = (key, d) => {
    setDelta((x) => ({ ...x, [key]: (x[key] || 0) + d }));
    clearTimeout(dt.current[key]);
    dt.current[key] = setTimeout(() => setDelta((x) => { const n = { ...x }; delete n[key]; return n; }), 2200);
  };
  const upd = (i, fn) => setGame((g) => ({ ...g, players: g.players.map((p, k) => (k === i ? fn({ ...p, cmd: { ...p.cmd } }) : p)) }));
  const life = (i, d) => { buzz(); upd(i, (p) => ({ ...p, life: p.life + d })); show(`l${i}`, d); };
  const poison = (i, d) => { buzz(); upd(i, (p) => ({ ...p, poison: Math.max(0, p.poison + d) })); };
  const cmd = (i, key, d) => {
    buzz();
    const cur = game.players[i].cmd[key] || 0;
    const v = Math.max(0, cur + d);
    const applied = v - cur;
    if (!applied) return;
    upd(i, (p) => { p.cmd[key] = v; return game.cmdLosesLife ? { ...p, life: p.life - applied } : p; });
    if (game.cmdLosesLife) show(`l${i}`, -applied);
  };

  const n = game.players.length;
  const rot = (i) => (cfg.straight ? 0 : SEATS[land ? 'landscape' : 'portrait'][n][i]);
  const start = (c) => { setCfg(c); setGame(fresh(c)); setMode({}); setDelta({}); setMenu(false); };

  return (
    <div className={`lc n${n} ${land ? 'land' : 'port'} ${cfg.straight ? 'straight' : ''}`}>
      {game.players.map((p, i) => {
        const m = mode[i] || 'life';
        const r = rot(i);
        const out = isOut(p);
        const others = game.players.map((q, k) => ({ q, k })).filter((x) => x.k !== i);
        const cmdCells = others.flatMap(({ q, k }) => (q.partner ? [0, 1] : [0]).map((c) => ({ key: `${k}:${c}`, k, c, q })));
        return (
          <section key={i} className={`lc-tile p${i}`} style={{ '--pc': COLORS[i] }}>
            <div className={`lc-in r${r} ${out ? 'out' : ''} m-${m}`}>
              {m !== 'cmd' && <>
                <Hold className="lc-half plus" label="+" onStep={(big) => (m === 'life' ? life(i, big ? 10 : 1) : poison(i, 1))}><span>+</span></Hold>
                <Hold className="lc-half minus" label="−" onStep={(big) => (m === 'life' ? life(i, big ? -10 : -1) : poison(i, -1))}><span>−</span></Hold>
                <div className="lc-num">
                  {m === 'poison' && <i className="lc-kind">☠</i>}
                  <b>{m === 'life' ? p.life : p.poison}</b>
                  {m === 'life' && delta[`l${i}`] ? <small className={delta[`l${i}`] < 0 ? 'neg' : 'pos'}>{delta[`l${i}`] > 0 ? `+${delta[`l${i}`]}` : delta[`l${i}`]}</small> : null}
                  {m === 'poison' && <small className="lc-of">/10</small>}
                </div>
              </>}
              {m === 'cmd' && (
                <div className={`lc-cmd c${cmdCells.length}`}>
                  {cmdCells.map(({ key, k, c, q }) => {
                    const v = p.cmd[key] || 0;
                    return (
                      <div key={key} className={`lc-cell ${v >= 21 ? 'max' : ''}`} style={{ '--sc': COLORS[k] }}>
                        <Hold className="lc-half plus" label="+" onStep={() => cmd(i, key, 1)}><span>+</span></Hold>
                        <Hold className="lc-half minus" label="−" onStep={() => cmd(i, key, -1)}><span>−</span></Hold>
                        <div className="lc-cnum"><b>{v}</b><small>{q.name || t('sbPlayerN', { n: k + 1 })}{q.partner ? ` ${c ? 'II' : 'I'}` : ''}</small></div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="lc-foot">
                <span className="lc-name">{out && '☠ '}{name(i)}</span>
                <span className="lc-badges">
                  {m !== 'life' && <span>♥ {p.life}</span>}
                  {m !== 'poison' && p.poison > 0 && <span className="poi">☠ {p.poison}</span>}
                  {m !== 'cmd' && Object.entries(p.cmd).filter(([, v]) => v > 0).map(([k, v]) => <span key={k} className={`cmdb ${v >= 21 ? 'max' : ''}`} style={{ '--sc': COLORS[k.split(':')[0]] }}>⚔ {v}</span>)}
                </span>
                <span className="lc-modes">
                  {[['life', '♥'], ['poison', '☠'], ['cmd', '⚔']].map(([k, ic]) => <button key={k} className={m === k ? 'on' : ''} onClick={() => setMode({ ...mode, [i]: k })}>{ic}</button>)}
                </span>
              </div>
            </div>
          </section>
        );
      })}
      <button className="lc-menu-btn" onClick={() => setMenu(true)} aria-label="menu">☰</button>
      {menu && <Menu t={t} cfg={cfg} game={game} onStart={start} onClose={() => setMenu(false)} onReset={() => start({ ...cfg, names: game.players.map((p) => p.name), partner: game.players.map((p) => p.partner) })} onStraight={(v) => setCfg({ ...cfg, straight: v })} />}
    </div>
  );
}

function Menu({ t, cfg, game, onStart, onClose, onReset, onStraight }) {
  const [c, setC] = useState({ ...cfg, names: game.players.map((p) => p.name), partner: game.players.map((p) => p.partner) });
  const names = Array.from({ length: c.n }, (_, i) => c.names[i] || '');
  return (
    <div className="lc-menu" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lc-sheet">
        <div className="lc-row between"><b>🧮 {t('scoreboard')}</b><button className="lc-x" onClick={onClose}>✕</button></div>
        <button className="lc-big" onClick={() => { if (confirm(t('sbResetQ'))) onReset(); }}>↺ {t('sbReset')}</button>
        <h4>{t('players')}</h4>
        <div className="lc-row">{[2, 3, 4, 5].map((k) => <button key={k} className={`lc-chip ${c.n === k ? 'on' : ''}`} onClick={() => setC({ ...c, n: k })}>{k}</button>)}</div>
        <h4>{t('sbStartLife')}</h4>
        <div className="lc-row">{[20, 25, 30, 40].map((k) => <button key={k} className={`lc-chip ${c.life0 === k ? 'on' : ''}`} onClick={() => setC({ ...c, life0: k })}>♥ {k}</button>)}</div>
        <div className="lc-names">
          {names.map((nm, i) => (
            <div key={i} className="lc-row" style={{ '--pc': COLORS[i] }}>
              <span className="lc-dot" />
              <input value={nm} placeholder={t('sbPlayerN', { n: i + 1 })} maxLength={16} onChange={(e) => { const a = [...names]; a[i] = e.target.value; setC({ ...c, names: a }); }} />
              <label><input type="checkbox" checked={!!c.partner[i]} onChange={(e) => { const a = [...c.partner]; a[i] = e.target.checked; setC({ ...c, partner: a }); }} /> {t('sbPartner')}</label>
            </div>
          ))}
        </div>
        <label className="lc-opt"><input type="checkbox" checked={c.cmdLosesLife} onChange={(e) => setC({ ...c, cmdLosesLife: e.target.checked })} /> {t('sbCmdLife')}</label>
        <label className="lc-opt"><input type="checkbox" checked={!!cfg.straight} onChange={(e) => onStraight(e.target.checked)} /> {t('sbStraight')}</label>
        <button className="lc-big primary" onClick={() => onStart({ ...c, names, straight: cfg.straight })}>⚔ {t('sbStart')}</button>
        <a className="lc-back" href="./">← Redwyrm</a>
      </div>
    </div>
  );
}
