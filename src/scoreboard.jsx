// Segnapunti da tavolo: da 2 a 5 giocatori, punti vita, segnalini veleno e danni da comandante (anche con due comandanti).
// Regole: 903.10a (21 danni da combattimento dallo stesso comandante fanno perdere), 119.2 (il danno a un giocatore gli toglie vita).
// Lo stato resta sul dispositivo: una ricarica della pagina non perde la partita.
import React, { useEffect, useRef, useState } from 'react';
import { audio } from './lib/sound.js';

const KEY = 'rw.scoreboard';
const COLORS = ['#b23a2a', '#2f6fb3', '#3c8a46', '#8a5bb3', '#c58a1c'];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

function newGame(setup) {
  return {
    life0: setup.life0,
    cmdLosesLife: setup.cmdLosesLife,
    players: setup.names.map((name, i) => ({ name, life: setup.life0, poison: 0, partner: !!setup.partner[i], cmd: {} })),
  };
}
/** Fuori dalla partita: vita 0 o meno, 10 segnalini veleno, 21 danni da un solo comandante (903.10a). */
const isOut = (p) => p.life <= 0 || p.poison >= 10 || Object.values(p.cmd).some((v) => v >= 21);

export function Scoreboard({ t, onExit }) {
  const saved = load();
  const [game, setGame] = useState(saved?.game || null);
  const [setup, setSetup] = useState(saved?.setup || { n: 4, life0: 40, cmdLosesLife: true, names: [], partner: [] });
  const [open, setOpen] = useState(null); // giocatore di cui si apre il pannello comandante/veleno
  const [delta, setDelta] = useState({}); // variazione recente per giocatore (si azzera dopo una pausa)
  const timers = useRef({});
  useEffect(() => { store({ game, setup }); }, [game, setup]);
  // schermo sempre acceso durante la partita
  useEffect(() => {
    if (!game) return undefined;
    let lock = null;
    navigator.wakeLock?.request?.('screen').then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release?.().catch(() => {}); };
  }, [!!game]);
  useEffect(() => { document.body.classList.add('in-match'); return () => document.body.classList.remove('in-match'); }, []);

  const names = Array.from({ length: setup.n }, (_, i) => setup.names[i] || t('sbPlayerN', { n: i + 1 }));
  if (!game) {
    return (
      <div className="view sb-setup">
        <div className="row between"><h1 className="view-title">🧮 {t('scoreboard')}</h1><button className="btn ghost" onClick={onExit}>← {t('back')}</button></div>
        <div className="panel">
          <span className="field"><span>{t('players')}</span></span>
          <div className="row wrap seg">{[2, 3, 4, 5].map((k) => <button key={k} className={`chip ${setup.n === k ? 'on' : ''}`} onClick={() => setSetup({ ...setup, n: k })}>{t('playersN', { n: k })}</button>)}</div>
          <span className="field"><span>{t('sbStartLife')}</span></span>
          <div className="row wrap seg">{[20, 25, 30, 40].map((k) => <button key={k} className={`chip ${setup.life0 === k ? 'on' : ''}`} onClick={() => setSetup({ ...setup, life0: k })}>♥ {k}</button>)}</div>
          <div className="sb-names">
            {names.map((nm, i) => (
              <div key={i} className="row sb-name" style={{ '--pc': COLORS[i] }}>
                <input value={setup.names[i] || ''} placeholder={nm} maxLength={18} onChange={(e) => { const a = [...setup.names]; a[i] = e.target.value; setSetup({ ...setup, names: a }); }} />
                <label className="sb-check"><input type="checkbox" checked={!!setup.partner[i]} onChange={(e) => { const a = [...setup.partner]; a[i] = e.target.checked; setSetup({ ...setup, partner: a }); }} /> {t('sbPartner')}</label>
              </div>
            ))}
          </div>
          <label className="sb-check"><input type="checkbox" checked={setup.cmdLosesLife} onChange={(e) => setSetup({ ...setup, cmdLosesLife: e.target.checked })} /> {t('sbCmdLife')}</label>
          <div className="row"><button className="btn primary" onClick={() => setGame(newGame({ ...setup, names }))}>⚔ {t('sbStart')}</button></div>
        </div>
      </div>
    );
  }

  const bump = (i, d) => {
    setDelta((x) => ({ ...x, [i]: (x[i] || 0) + d }));
    clearTimeout(timers.current[i]);
    timers.current[i] = setTimeout(() => setDelta((x) => { const n = { ...x }; delete n[i]; return n; }), 1600);
  };
  const change = (i, fn, sound) => {
    setGame((g) => {
      const players = g.players.map((p, k) => (k === i ? fn({ ...p, cmd: { ...p.cmd } }) : p));
      const was = isOut(g.players[i]), now = isOut(players[i]);
      if (!was && now) setTimeout(() => audio.play('dies'), 0);
      return { ...g, players };
    });
    if (sound) audio.play(sound);
  };
  const life = (i, d) => { change(i, (p) => ({ ...p, life: p.life + d }), d < 0 ? 'hit' : 'gain'); bump(i, d); };
  const poison = (i, d) => change(i, (p) => ({ ...p, poison: Math.max(0, p.poison + d) }), d > 0 ? 'countered' : null);
  // danno da comandante: con l'opzione attiva toglie anche i punti vita (119.2); non scende sotto 0
  const cmd = (i, key, d) => {
    let applied = 0;
    change(i, (p) => {
      const v = Math.max(0, (p.cmd[key] || 0) + d);
      applied = v - (p.cmd[key] || 0);
      p.cmd[key] = v;
      return game.cmdLosesLife ? { ...p, life: p.life - applied } : p;
    }, d > 0 ? 'hit' : null);
    if (game.cmdLosesLife) setTimeout(() => applied && bump(i, -applied), 0);
  };
  const n = game.players.length;
  const top = Math.floor(n / 2); // i primi giocatori siedono di fronte: riquadro capovolto
  const reset = () => { if (confirm(t('sbResetQ'))) { setGame(newGame({ life0: game.life0, cmdLosesLife: game.cmdLosesLife, names: game.players.map((p) => p.name), partner: game.players.map((p) => p.partner) })); setOpen(null); } };

  return (
    <div className={`sb n${n}`}>
      <div className="sb-bar">
        <button className="btn ghost tiny" onClick={onExit}>←</button>
        <b>🧮 {t('scoreboard')}</b>
        <span className="row">
          <button className="btn ghost tiny" onClick={reset}>↺ {t('sbReset')}</button>
          <button className="btn ghost tiny" onClick={() => { setGame(null); setOpen(null); }}>⚙</button>
        </span>
      </div>
      <div className="sb-grid">
        {game.players.map((p, i) => {
          const out = isOut(p);
          const flip = i < top;
          const others = game.players.map((q, k) => ({ q, k })).filter((x) => x.k !== i);
          return (
            <section key={i} className={`sb-tile ${flip ? 'flip' : ''} ${out ? 'out' : ''}`} style={{ '--pc': COLORS[i] }}>
              <div className="sb-head">
                <span className="sb-pname">{p.name}</span>
                <span className="sb-badges">
                  {p.poison > 0 && <span className="sb-badge poison">☠ {p.poison}</span>}
                  {Object.entries(p.cmd).filter(([, v]) => v > 0).map(([k, v]) => { const [from, c] = k.split(':'); return <span key={k} className={`sb-badge cmd ${v >= 21 ? 'max' : ''}`} style={{ '--pc': COLORS[from] }}>⚔ {v}{game.players[from]?.partner ? ` ${c === '1' ? 'II' : 'I'}` : ''}</span>; })}
                </span>
                <button className={`btn ghost tiny ${open === i ? 'on' : ''}`} onClick={() => setOpen(open === i ? null : i)}>{open === i ? '✕' : '⚔☠'}</button>
              </div>
              {open !== i ? (
                <div className="sb-life">
                  <button className="sb-zone minus" onClick={() => life(i, -1)} onContextMenu={(e) => { e.preventDefault(); life(i, -5); }}>−</button>
                  <div className="sb-num">
                    {p.life}
                    {delta[i] ? <small className={delta[i] < 0 ? 'neg' : 'pos'}>{delta[i] > 0 ? `+${delta[i]}` : delta[i]}</small> : null}
                    {out && <em>☠ {t('sbOut')}</em>}
                  </div>
                  <button className="sb-zone plus" onClick={() => life(i, 1)} onContextMenu={(e) => { e.preventDefault(); life(i, 5); }}>+</button>
                  <div className="sb-five">
                    <button className="chip" onClick={() => life(i, -5)}>−5</button>
                    <button className="chip" onClick={() => life(i, 5)}>+5</button>
                  </div>
                </div>
              ) : (
                <div className="sb-panel">
                  <div className="sb-row">
                    <span>☠ {t('sbPoison')}</span>
                    <span className="row"><button className="chip" onClick={() => poison(i, -1)}>−</button><b className={p.poison >= 10 ? 'max' : ''}>{p.poison}/10</b><button className="chip" onClick={() => poison(i, 1)}>+</button></span>
                  </div>
                  <small className="muted">⚔ {t('sbCmdFrom')}</small>
                  {others.flatMap(({ q, k }) => (q.partner ? [0, 1] : [0]).map((c) => {
                    const key = `${k}:${c}`;
                    const v = p.cmd[key] || 0;
                    return (
                      <div key={key} className="sb-row" style={{ '--pc': COLORS[k] }}>
                        <span className="sb-from">{q.name}{q.partner ? ` · ${c === 0 ? 'I' : 'II'}` : ''}</span>
                        <span className="row"><button className="chip" onClick={() => cmd(i, key, -1)}>−</button><b className={v >= 21 ? 'max' : ''}>{v}/21</b><button className="chip" onClick={() => cmd(i, key, 1)}>+</button></span>
                      </div>
                    );
                  }))}
                  <div className="sb-row"><span>♥ {p.life}</span><span className="row"><button className="chip" onClick={() => life(i, -1)}>−1</button><button className="chip" onClick={() => life(i, 1)}>+1</button></span></div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
