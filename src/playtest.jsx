import React, { useMemo, useReducer, useState } from 'react';
import * as P from './lib/playtest.js';
import { isLand } from './lib/deckstats.js';
import { ManaCost } from './components.jsx';
import { Match } from './play.jsx';
import { Rules } from './engine/game.js';

const pct = (x) => `${Math.round(x * 100)}%`;

export function PlaytestView({ engine, deck, ltext, t, onBack, onOpen }) {
  const [opts, setOpts] = useState(() => ({ multiplayer: P.defaultMultiplayer(deck.format), onThePlay: true }));
  const [g, setG] = useState(() => P.newGame(deck, opts));
  const [, force] = useReducer((x) => x + 1, 0);
  const [sel, setSel] = useState(null); // { key, zone }
  const [bottomSel, setBottomSel] = useState([]);
  const [arena, setArena] = useState(false);
  const [arenaN, setArenaN] = useState(() => (P.defaultMultiplayer(deck.format) ? 4 : 2)); // giocatori al tavolo: 2, 3 o 4
  const R = useMemo(() => new Rules(engine), [engine]);
  const [note, setNote] = useState('');
  const [sim, setSim] = useState(null);

  const act = (fn) => { fn(g); setSel(null); force(); };
  const restart = (o = opts) => { setG(P.newGame(deck, o)); setSel(null); setBottomSel([]); setNote(''); };
  const card = (c) => engine.byId.get(c.id);
  const name = (c) => ltext?.[c.id]?.[0] || card(c)?.n || '?';
  const mana = P.manaAvailable(g, engine);
  const lands = g.battlefield.filter((c) => isLand(card(c)));
  const others = g.battlefield.filter((c) => !isLand(card(c)));

  const Mini = ({ c, zone }) => {
    const k = card(c);
    const picked = zone === 'hand' && g.phase === 'bottom' && bottomSel.includes(c.key);
    return (
      <button
        className={`pt-card ${c.tapped ? 'tapped' : ''} ${sel?.key === c.key ? 'sel' : ''} ${picked ? 'picked' : ''}`}
        onClick={() => {
          if (g.phase === 'bottom' && zone === 'hand') {
            setBottomSel((s) => (s.includes(c.key) ? s.filter((x) => x !== c.key) : s.length < g.toBottom ? [...s, c.key] : s));
            return;
          }
          setSel(sel?.key === c.key ? null : { key: c.key, zone });
        }}
        title={k?.n}
      >
        {k?.img?.s ? <img src={k.img.n} alt={k.n} loading="lazy" /> : <span className="pt-text">{name(c)}<ManaCost cost={k?.mc} /></span>}
      </button>
    );
  };

  const Actions = () => {
    if (!sel) return null;
    const c = [...g.hand, ...g.battlefield, ...g.graveyard, ...g.exile, ...g.command].find((x) => x.key === sel.key);
    if (!c) return null;
    const k = card(c);
    const btn = (label, fn) => <button className="btn" onClick={() => act(fn)}>{label}</button>;
    return (
      <div className="pt-actions">
        <button className="link" onClick={() => onOpen(k)}>{name(c)}</button>
        {sel.zone === 'hand' && (
          <button className="btn primary" onClick={() => {
            const r = P.play(g, engine, c.key);
            if (!r.ok && r.why === 'land_played') setNote(t('landPlayed'));
            else setNote('');
            setSel(null); force();
          }}>{isLand(k) ? t('playCard') : t('cast')}</button>
        )}
        {sel.zone === 'command' && btn(`${t('cast')} (+${P.commanderTax(g, c.id)} ${t('tax')})`, (x) => P.castCommander(x, c.key))}
        {sel.zone === 'battlefield' && btn(t('tap'), (x) => P.toggleTap(x, c.key))}
        {sel.zone !== 'graveyard' && btn(t('toGraveyard'), (x) => P.move(x, c.key, 'graveyard'))}
        {sel.zone !== 'exile' && btn(t('toExile'), (x) => P.move(x, c.key, 'exile'))}
        {sel.zone !== 'hand' && sel.zone !== 'command' && btn(t('toHand'), (x) => P.move(x, c.key, 'hand'))}
        {deck.commander.includes(c.id) && sel.zone !== 'command' && btn(t('toCommand'), (x) => P.move(x, c.key, 'command'))}
        {sel.zone === 'hand' && btn(t('toBottom'), (x) => P.move(x, c.key, 'libraryBottom'))}
      </div>
    );
  };

  if (arena) {
    const d = { cards: deck.cards, commander: deck.commander };
    const np = Math.max(2, Math.min(4, arena === true ? 2 : arena));
    // contro uno o più bot (Commander multigiocatore fino a 4): ogni bot gioca lo stesso mazzo
    return <Match R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} onExit={() => setArena(false)}
      game={{ mode: 'bot', format: deck.format, decks: Array(np).fill(d), names: [t('youLabel'), ...Array.from({ length: np - 1 }, (_, k) => (np > 2 ? `Bot ${k + 1}` : `Bot · ${deck.name}`))] }} />;
  }
  return (
    <div className="view playtest">
      <button className="link back" onClick={onBack}>← {t('back')}</button>
      <h1 className="view-title">{t('playtest')} · {deck.name}</h1>
      <div className="arena-go-row">
        <button className="btn primary arena-go" onClick={() => setArena(arenaN)}>⚔ {t('playArena')}</button>
        <div className="row wrap seg">{[2, 3, 4].map((k) => <button key={k} className={`chip ${arenaN === k ? 'on' : ''}`} onClick={() => setArenaN(k)}>{t('playersN', { n: k })}</button>)}</div>
      </div>

      <div className="pt-bar">
        <span>{t('turn')} <b>{g.turn}</b></span>
        <span className="pt-life">
          <button className="qty" onClick={() => act((x) => { x.life--; })}>−</button>
          {t('life')} <b>{g.life}</b>
          <button className="qty" onClick={() => act((x) => { x.life++; })}>＋</button>
        </span>
        <span>{t('library')} <b>{g.library.length}</b></span>
        <span>{t('manaAvail')}: <b>{mana.total}</b> {Object.entries(mana.colors).map(([k, v]) => <ManaCost key={k} cost={`{${k}}`.repeat(v)} />)}</span>
      </div>

      {g.phase === 'mulligan' && (
        <div className="panel">
          <label className="check"><input type="checkbox" checked={opts.multiplayer} onChange={(e) => { const o = { ...opts, multiplayer: e.target.checked }; setOpts(o); restart(o); }} /> {t('multiplayer')}</label>
          <label className="check"><input type="checkbox" checked={opts.onThePlay} onChange={(e) => { const o = { ...opts, onThePlay: e.target.checked }; setOpts(o); restart(o); }} /> {t('onThePlay')}</label>
          <p className="note">{t('rulesNote')}</p>
          <div className="actions">
            <button className="btn primary" onClick={() => act(P.keep)}>✓ {t('keep')}</button>
            <button className="btn" onClick={() => act(P.mulligan)}>↻ {t('mulligan')} ({g.mulligans})</button>
          </div>
        </div>
      )}
      {g.phase === 'bottom' && (
        <div className="panel">
          <p>{t('bottomN', { n: g.toBottom })}</p>
          <button className="btn primary" disabled={bottomSel.length !== g.toBottom} onClick={() => { P.bottom(g, bottomSel); setBottomSel([]); force(); }}>{t('confirm')}</button>
        </div>
      )}
      {g.phase === 'play' && (
        <div className="actions">
          <button className="btn primary" onClick={() => act(P.startTurn)}>▶ {t('nextTurn')}</button>
          <button className="btn" onClick={() => act((x) => P.draw(x, 1))}>＋ {t('drawOne')}</button>
          <button className="btn ghost" onClick={() => restart()}>↺ {t('restart')}</button>
        </div>
      )}
      {note && <div className="toast">{note}</div>}
      {g.log.includes('library_empty') && <div className="toast">{t('libraryEmpty')}</div>}
      <Actions />

      {g.command.length > 0 && <Zone title={t('commandZone')}>{g.command.map((c) => <Mini key={c.key} c={c} zone="command" />)}</Zone>}
      <Zone title={`${t('battlefield')} · ${g.battlefield.length}`}>
        {others.map((c) => <Mini key={c.key} c={c} zone="battlefield" />)}
      </Zone>
      <Zone title={`${t('T_Land')} · ${lands.length}`}>{lands.map((c) => <Mini key={c.key} c={c} zone="battlefield" />)}</Zone>
      <Zone title={`${t('hand')} · ${g.hand.length}`} hand>{g.hand.map((c) => <Mini key={c.key} c={c} zone="hand" />)}</Zone>
      {g.graveyard.length > 0 && <Zone title={`${t('graveyard')} · ${g.graveyard.length}`}>{g.graveyard.map((c) => <Mini key={c.key} c={c} zone="graveyard" />)}</Zone>}
      {g.exile.length > 0 && <Zone title={`${t('exile')} · ${g.exile.length}`}>{g.exile.map((c) => <Mini key={c.key} c={c} zone="exile" />)}</Zone>}

      <section className="panel">
        <button className="btn" onClick={() => setSim(P.simulate(engine, deck, { runs: 1000, onThePlay: opts.onThePlay && !opts.multiplayer }))}>🎲 {t('simulate')}</button>
        {sim && (
          <dl className="kv">
            <dt>{t('simKeep7')}</dt><dd>{pct(sim.keep7)}</dd>
            <dt>{t('simAvgLands')}</dt><dd>{sim.avgLandsInOpener.toFixed(2)}</dd>
            {sim.landOnCurve.map((p, i) => <React.Fragment key={i}><dt>{t('simOnCurve')} {i + 1}</dt><dd>{pct(p)}</dd></React.Fragment>)}
          </dl>
        )}
        <p className="note">{t('simNote')}</p>
      </section>
    </div>
  );
}

function Zone({ title, children, hand }) {
  return (
    <section className={`pt-zone ${hand ? 'pt-hand' : ''}`}>
      <h4>{title}</h4>
      <div className="pt-row">{children}</div>
    </section>
  );
}
