// Tavolo da gioco in stile Arena: contro il bot (in locale) o contro un amico (stanza online).
import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Rules, STEPS } from './engine/game.js';
import { botAction } from './engine/bot.js';
import { compileCard } from './engine/compile.js';
import { ManaCost } from './components.jsx';
import { deckCount } from './lib/decks.js';
import { openRoom, roomCode, currentProfile } from './lib/cloud.js';

const PHASES = STEPS.filter((s) => s !== 'cleanup');

// ================================================================= lobby
export function PlayView({ engine, decks, ltext, t, onOpen }) {
  const R = useMemo(() => new Rules(engine), [engine]);
  const playable = decks.filter((d) => deckCount(d) > 0);
  const [mine, setMine] = useState(() => playable[0]?.id || '');
  const [bot, setBot] = useState('');
  const [game, setGame] = useState(null); // { mode:'bot'|'host'|'guest', ... }
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  useEffect(() => { currentProfile().then((p) => p && setName(p.name)).catch(() => {}); }, []);

  if (game) return <Match R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} game={game} onExit={() => setGame(null)} />;
  if (!playable.length) return <div className="view"><h1 className="view-title">{t('playTitle')}</h1><p className="view-sub">{t('needDeck')}</p></div>;

  const deckOf = (id) => playable.find((d) => d.id === id) || playable[0];
  const me = name || 'Mago';
  const startBot = () => {
    const a = deckOf(mine), b = bot ? deckOf(bot) : a;
    setGame({ mode: 'bot', format: a.format, decks: [a, b], names: [me, `Bot · ${b.name}`] });
  };
  const host = () => { setErr(''); setGame({ mode: 'host', code: roomCode(), deck: deckOf(mine), name: me }); };
  const join = () => {
    const c = code.trim().toUpperCase();
    if (c.length !== 6) return;
    setErr(''); setGame({ mode: 'guest', code: c, deck: deckOf(mine), name: me });
  };
  return (
    <div className="view play-lobby">
      <h1 className="view-title">{t('playTitle')}</h1>
      <p className="view-sub">{t('playSub')}</p>
      <div className="panel">
        <label className="field"><span>{t('yourDeck')}</span>
          <select value={mine} onChange={(e) => setMine(e.target.value)}>
            {playable.map((d) => <option key={d.id} value={d.id}>{d.name} · {deckCount(d)}</option>)}
          </select>
        </label>
      </div>
      <div className="panel">
        <h3>🤖 {t('vsBot')}</h3>
        <label className="field"><span>{t('botDeck')}</span>
          <select value={bot} onChange={(e) => setBot(e.target.value)}>
            <option value="">{t('sameDeck')}</option>
            {playable.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <button className="btn primary wide" onClick={startBot}>⚔ {t('vsBot')}</button>
      </div>
      <div className="panel">
        <h3>🍺 {t('vsFriend')}</h3>
        <p className="hint">{t('online')}</p>
        <button className="btn wide" onClick={host}>{t('createRoom')}</button>
        <div className="row join">
          <input value={code} maxLength={6} placeholder={t('roomCode')} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoCorrect="off" />
          <button className="btn" onClick={join} disabled={code.trim().length !== 6}>{t('joinRoom')}</button>
        </div>
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}

// ================================================================= partita (locale o online)
function Match({ R, engine, ltext, t, onOpen, game, onExit }) {
  const sRef = useRef(null); // stato vero (bot e host)
  const [view, setView] = useState(null); // vista del giocatore locale
  const [status, setStatus] = useState(game.mode === 'bot' ? 'play' : 'connecting');
  const [, force] = useReducer((x) => x + 1, 0);
  const room = useRef(null);
  const guestDeck = useRef(null);
  const me = game.mode === 'guest' ? 1 : 0;

  const publish = () => {
    const s = sRef.current;
    setView(R.view(s, 0));
    if (game.mode === 'host') room.current?.send({ t: 'state', v: R.view(s, 1) });
  };
  const newLocal = () => {
    sRef.current = R.newGame({ decks: game.decks, names: game.names, format: game.format });
    publish();
  };

  useEffect(() => {
    if (game.mode === 'bot') { newLocal(); return undefined; }
    let alive = true;
    const r = openRoom(game.code, {
      role: game.mode,
      onMessage: (m) => {
        if (!alive) return;
        if (game.mode === 'host') {
          if (m.t === 'hello' && !sRef.current) {
            guestDeck.current = m.deck;
            sRef.current = R.newGame({ decks: [game.deck, m.deck], names: [game.name, m.name], format: game.deck.format });
            setStatus('play'); publish();
          } else if (m.t === 'hello' && sRef.current) publish(); // riconnessione
          else if (m.t === 'act' && sRef.current) { R.act(sRef.current, 1, m.a); publish(); }
          else if (m.t === 'rematch' && guestDeck.current) { sRef.current = R.newGame({ decks: [game.deck, guestDeck.current], names: sRef.current.players.map((p) => p.name), format: game.deck.format }); publish(); }
          else if (m.t === 'bye') setStatus('left');
        } else {
          if (m.t === 'state') { setView(m.v); setStatus('play'); }
          else if (m.t === 'bye') setStatus('left');
        }
      },
    });
    room.current = r;
    r.ready.then(() => {
      if (game.mode === 'guest') {
        const hello = () => r.send({ t: 'hello', deck: { cards: game.deck.cards, commander: game.deck.commander, format: game.deck.format }, name: game.name });
        hello();
        const iv = setInterval(() => { if (!alive || sRef.current || view) return clearInterval(iv); hello(); }, 2500);
        setTimeout(() => clearInterval(iv), 30000);
      } else setStatus('waiting');
    }).catch(() => alive && setStatus('error'));
    return () => { alive = false; r.close(); };
  }, []); // eslint-disable-line

  // il guest smette di salutare appena arriva lo stato
  useEffect(() => { if (view && game.mode === 'guest') sRef.current = true; }, [view]); // eslint-disable-line

  const act = (a) => {
    if (game.mode === 'guest') { room.current?.send({ t: 'act', a }); return; }
    const r = R.act(sRef.current, 0, a);
    publish();
    return r;
  };

  // turno del bot
  useEffect(() => {
    if (game.mode !== 'bot' || !view) return undefined;
    const s = sRef.current;
    const who = s.decision ? s.decision.player : s.priority;
    if (s.winner != null || who !== 1) return undefined;
    const id = setTimeout(() => {
      const a = botAction(R, s, 1);
      if (a) { const r = R.act(s, 1, a); if (!r.ok) R.act(s, 1, { type: 'pass' }); }
      publish();
    }, s.stack.length || s.decision ? 650 : 280);
    return () => clearTimeout(id);
  }, [view]); // eslint-disable-line

  const rematch = () => {
    if (game.mode === 'bot') newLocal();
    else if (game.mode === 'host') { sRef.current = R.newGame({ decks: [game.deck, guestDeck.current], names: sRef.current.players.map((p) => p.name), format: game.deck.format }); publish(); }
    else room.current?.send({ t: 'rematch' });
  };

  if (status !== 'play' || !view) {
    return (
      <div className="view play-lobby">
        <button className="btn ghost" onClick={onExit}>← {t('back')}</button>
        {status === 'waiting' && (<div className="panel room-wait"><p>{t('roomCode')}</p><div className="room-code">{game.code}</div><p className="hint">{t('roomWait')}</p></div>)}
        {status === 'connecting' && <p className="hint">{t('waiting')}</p>}
        {status === 'error' && <p className="err">{t('cloudError')}</p>}
        {status === 'left' && <p className="err">{t('opponentLeft')}</p>}
      </div>
    );
  }
  return <Board R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} s={view} me={me} act={act} online={game.mode !== 'bot'} left={false}
    onExit={onExit} onRematch={rematch} />;
}

// ================================================================= tavolo
function Board({ R, engine, ltext, t, onOpen, s, me, act, onExit, onRematch }) {
  const opp = me === 0 ? 1 : 0;
  const P = s.players[me], O = s.players[opp];
  const d = s.decision && s.decision.player === me ? s.decision : null;
  const waitingOpp = (s.decision && s.decision.player !== me) || (!s.decision && s.priority !== me);
  const [sel, setSel] = useState(null);
  const [cast, setCast] = useState(null); // { iid, specs, targets, x, maxX }
  const [atk, setAtk] = useState([]);
  const [blk, setBlk] = useState({});
  const [pending, setPending] = useState(null);
  const [pick, setPick] = useState([]);
  const [auto, setAuto] = useState(0); // passa fino a fine turno (numero di turno)
  const [msg, setMsg] = useState('');
  const [zoom, setZoom] = useState(null); // { iid, right } anteprima grande
  const press = useRef({ timer: 0, shown: false });
  const logRef = useRef(null);

  const card = (iid) => { const o = s.objects[iid]; return o?.token || (o?.cid ? engine.byId.get(o.cid) : null); };
  const nameOfCid = (cid, fallback) => (cid ? ltext?.[cid]?.[0] || engine.byId.get(cid)?.n : fallback) || '?';
  const nameOf = (iid) => { const o = s.objects[iid]; return o?.token ? o.token.n : nameOfCid(o?.cid); };
  const level = (iid) => { const o = s.objects[iid]; return o?.token ? 'full' : compileCard(engine.byId.get(o.cid)).level; };

  useEffect(() => { setAtk([]); setBlk({}); setPending(null); setPick([]); setMsg(''); }, [s.decision?.kind, s.turn]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [s.log.length]);

  // passaggio automatico: quando non posso fare nulla (mai nelle mie fasi principali) o se ho chiesto "fino a fine turno"
  const legal = d || waitingOpp ? [] : R.legal(s, me);
  useEffect(() => {
    if (d || waitingOpp || s.winner != null || cast) return undefined;
    const myMain = s.active === me && (s.step === 'main1' || s.step === 'main2') && !s.stack.length;
    const oppSpell = s.stack.length && s.stack[s.stack.length - 1].controller !== me;
    const go = (auto === s.turn && !oppSpell) || (!myMain && legal.length === 1);
    if (!go) return undefined;
    const id = setTimeout(() => act({ type: 'pass' }), 350);
    return () => clearTimeout(id);
  });

  const valid = (spec, tg) => R.validTarget(s, spec, tg, me);
  const curSpecs = cast ? cast.specs : d?.kind === 'chooseTargets' ? d.specs : null;
  const curTargets = cast ? cast.targets : d?.kind === 'chooseTargets' ? pick : [];
  const nextSpec = curSpecs && curSpecs[curTargets.length];
  const addTarget = (tg) => {
    if (!nextSpec || !valid(nextSpec, tg)) return false;
    const list = [...curTargets, tg];
    if (cast) {
      if (list.length === cast.specs.length) finishCast({ ...cast, targets: list });
      else setCast({ ...cast, targets: list });
    } else if (list.length === d.specs.length) act({ type: 'chooseTargets', targets: list });
    else setPick(list);
    return true;
  };
  const finishCast = (c) => {
    if (c.maxX != null && c.x == null) { setCast(c); return; }
    const r = act({ type: 'cast', iid: c.iid, targets: c.targets, x: c.x || 0 });
    setCast(null);
    if (r && !r.ok) setMsg(r.why);
  };
  const startCast = (iid) => {
    const info = compileCard(engine.byId.get(s.objects[iid].cid));
    const specs = (info.spell || []).filter((e) => e.target).map((e) => e.target);
    let maxX = null;
    if (info.xSpell) { maxX = 0; while (maxX < 30 && R.planPayment(s, me, card(iid).mc, maxX + 1, s.objects[iid].zone === 'command' ? 2 * (P.cmdCasts[s.objects[iid].cid] || 0) : 0)) maxX++; }
    const c = { iid, specs, targets: [], maxX, x: maxX == null ? 0 : null };
    if (!specs.length && maxX == null) finishCast(c); else setCast(c);
  };

  // anteprima: al passaggio del mouse; sul telefono tenendo premuto
  const hoverOn = (e, iid) => { if (e.pointerType === 'mouse') setZoom({ iid, right: e.clientX < window.innerWidth / 2 }); };
  const hoverOff = (e) => { if (e.pointerType === 'mouse') setZoom(null); };
  const touchDown = (e, iid) => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(press.current.timer);
    press.current.shown = false;
    press.current.timer = setTimeout(() => { press.current.shown = true; setZoom({ iid, right: true, touch: true }); }, 380);
  };
  const touchUp = () => { clearTimeout(press.current.timer); if (press.current.shown) setTimeout(() => setZoom(null), 0); };

  const onObj = (iid) => {
    if (press.current.shown) { press.current.shown = false; return; } // era un'anteprima, non un tocco
    const o = s.objects[iid];
    if (!o || o.hidden) return;
    if (d?.kind === 'scry') {
      if (!d.iids.includes(iid)) return;
      setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : [...p, iid]));
      return;
    }
    if (d?.kind === 'mulligan' || d?.kind === 'discard') {
      if (o.zone !== 'hand' || o.owner !== me) return;
      setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : [...p, iid]));
      return;
    }
    if (nextSpec) { if (!addTarget({ iid })) setMsg('✕'); return; }
    if (d?.kind === 'declareAttackers') {
      if (o.controller === me && R.canAttack(s, iid)) setAtk((a) => (a.includes(iid) ? a.filter((x) => x !== iid) : [...a, iid]));
      return;
    }
    if (d?.kind === 'declareBlockers') {
      if (o.controller === me && R.is(s, iid, 'Creature') && !o.tapped) {
        if (blk[iid]) { const b = { ...blk }; delete b[iid]; setBlk(b); setPending(null); } else setPending(iid);
      } else if (o.attacking && pending && R.canBlock(s, pending, iid)) { setBlk({ ...blk, [pending]: iid }); setPending(null); }
      return;
    }
    if (o.zone === 'hand' && o.owner === me) {
      if (legal.some((a) => a.type === 'playLand' && a.iid === iid)) { act({ type: 'playLand', iid }); return; }
      if (legal.some((a) => a.type === 'cast' && a.iid === iid)) { startCast(iid); return; }
      onOpen(engine.byId.get(o.cid));
      return;
    }
    if (o.zone === 'command' && o.owner === me && legal.some((a) => a.type === 'cast' && a.iid === iid)) { startCast(iid); return; }
    setSel(sel === iid ? null : iid);
  };
  const onPlayer = (pid) => { if (nextSpec) addTarget({ player: pid }); };
  const onStack = (sid) => { if (nextSpec) addTarget({ stack: sid }); };

  const manual = (op, extra = {}) => { act({ type: 'manual', op, ...extra }); };
  const selObj = sel && s.objects[sel]?.zone === 'battlefield' ? s.objects[sel] : null;

  // ------------------------------------------------------------- pezzi grafici
  const Obj = ({ iid, small }) => {
    const o = s.objects[iid];
    if (!o) return null;
    if (o.hidden) return <div className="g-card back" />;
    const c = card(iid);
    const creature = R.is(s, iid, 'Creature');
    const pw = creature ? R.power(s, iid) : null, th = creature ? R.toughness(s, iid) : null;
    const pickable = (nextSpec && valid(nextSpec, { iid })) || (d?.kind === 'declareAttackers' && o.controller === me && R.canAttack(s, iid))
      || (d?.kind === 'declareBlockers' && ((o.controller === me && creature && !o.tapped) || (o.attacking && pending && R.canBlock(s, pending, iid))));
    const playableHand = o.zone !== 'battlefield' && legal.some((a) => (a.type === 'cast' || a.type === 'playLand') && a.iid === iid);
    const cls = ['g-card', small && 'small', o.tapped && 'tapped', o.attacking && 'attacking', (atk.includes(iid) || blk[iid] || pick.includes(iid)) && 'chosen', pending === iid && 'pending', pickable && 'pickable', playableHand && 'playable', sel === iid && 'sel', o.zone === 'battlefield' && o.sick && creature && 'sick'].filter(Boolean).join(' ');
    const img = o.token ? null : c?.img?.s || c?.img?.n;
    return (
      <button className={cls} onClick={() => onObj(iid)}
        onPointerEnter={(e) => hoverOn(e, iid)} onPointerLeave={(e) => { hoverOff(e); touchUp(); }}
        onPointerDown={(e) => touchDown(e, iid)} onPointerUp={touchUp} onPointerCancel={touchUp}
        onContextMenu={(e) => e.preventDefault()}>
        {img ? <img src={img} alt={nameOf(iid)} loading="lazy" draggable="false" /> : <span className="g-name">{nameOf(iid)}</span>}
        {o.zone === 'battlefield' && level(iid) !== 'full' && <span className="g-manual" title={t('manualBadge')}>✎</span>}
        {o.counters ? <span className="g-counters">{o.counters > 0 ? `+${o.counters}` : o.counters}</span> : null}
        {creature && o.zone === 'battlefield' && <span className={`g-pt ${o.damage ? 'hurt' : ''}`}>{pw}/{th - o.damage}</span>}
        {blk[iid] && <span className="g-tag">⛨</span>}
        {o.blocking && <span className="g-tag">⛨</span>}
      </button>
    );
  };
  const Row = ({ ids, small }) => <div className="g-row">{ids.map((i) => <Obj key={i} iid={i} small={small} />)}</div>;
  const field = (pid) => {
    const mineF = s.battlefield.filter((i) => s.objects[i].controller === pid);
    const lands = mineF.filter((i) => R.is(s, i, 'Land') && !R.is(s, i, 'Creature'));
    return { lands, rest: mineF.filter((i) => !lands.includes(i)) };
  };
  const PlayerBar = ({ p }) => {
    const target = nextSpec && valid(nextSpec, { player: p.pid });
    const turnOf = s.active === p.pid;
    return (
      <div className={`g-player ${turnOf ? 'active' : ''} ${target ? 'pickable' : ''}`} onClick={() => onPlayer(p.pid)}>
        <span className="g-pname">{p.name}</span>
        <span className="g-life" title={t('life')}>♥ {p.life}</span>
        <span title={t('hand')}>✋ {p.hand.length}</span>
        <span title={t('library')}>📚 {p.library.length}</span>
        <span title={t('graveyard')}>⚰ {p.graveyard.length}</span>
        {p.exile.length > 0 && <span title={t('exile')}>⌀ {p.exile.length}</span>}
        {Object.entries(p.cmdDamage).filter(([, v]) => v > 0).map(([cid, v]) => <span key={cid} title={nameOfCid(cid)}>⚔{v}/21</span>)}
        {Object.values(p.pool).some(Boolean) && <span className="g-pool">{Object.entries(p.pool).filter(([, v]) => v).map(([c, v]) => `${c}×${v}`).join(' ')}</span>}
      </div>
    );
  };
  const fmtLog = (e) => {
    const p = e.pid != null ? s.players[e.pid]?.name : '';
    const key = `lg_${e.type}`;
    const data = { p, c: nameOfCid(e.cid, e.cid), n: e.type === 'turn' ? e.turn : e.n, op: t(`m_${e.op}`) === `m_${e.op}` ? e.op : t(`m_${e.op}`) };
    if (e.type === 'start') data.p = s.players[e.first]?.name;
    const v = t(key, data);
    return v === key ? null : v;
  };

  const Zoom = ({ iid, right }) => {
    const o = s.objects[iid];
    const c = card(iid);
    const img = o.token ? null : c?.faces?.[0]?.img || c?.img?.n;
    const loc = o.cid ? ltext?.[o.cid] : null;
    const manualLines = o.token ? [] : compileCard(engine.byId.get(o.cid)).manual;
    const creature = R.is(s, iid, 'Creature');
    return (
      <div className={`g-zoom ${right ? 'right' : 'left'}`} aria-hidden="true">
        {img ? <img src={img} alt="" /> : (
          <div className="g-zoom-text"><b>{nameOf(iid)}</b><div className="muted">{c?.tl}</div><p className="oracle">{c?.ot}</p></div>
        )}
        {loc?.[2] && <p className="oracle g-zoom-local"><b>{loc[0]}</b>{'\n'}{loc[2]}</p>}
        {(o.zone === 'battlefield' && (o.counters || o.damage || o.mods.length || creature)) ? (
          <div className="g-zoom-state">
            {creature && <span>⚔ {R.power(s, iid)}/{R.toughness(s, iid)}</span>}
            {o.damage > 0 && <span>✹ {o.damage}</span>}
            {o.counters !== 0 && <span>{o.counters > 0 ? '+' : ''}{o.counters}/{o.counters > 0 ? '+' : ''}{o.counters}</span>}
            {o.tapped && <span>↷</span>}
          </div>
        ) : null}
        {o.zone === 'battlefield' && manualLines.length > 0 && <p className="oracle small">✎ {t('manualBadge')}: {manualLines.join(' · ')}</p>}
      </div>
    );
  };
  const oppF = field(opp), myF = field(me);
  const top = s.stack[s.stack.length - 1];
  const won = s.winner != null;

  // ------------------------------------------------------------- barra comandi
  let prompt = null, buttons = null;
  if (won) {
    prompt = s.winner === me ? `🏆 ${t('youWin')}` : `☠ ${t('youLose')}`;
    buttons = <>{onRematch && <button className="btn primary" onClick={onRematch}>{t('rematch')}</button>}<button className="btn" onClick={onExit}>{t('back')}</button></>;
  } else if (cast) {
    const c = card(cast.iid);
    if (nextSpec) prompt = t('chooseTarget', { what: nameOf(cast.iid) });
    else if (cast.maxX != null && cast.x == null) {
      prompt = `${nameOf(cast.iid)} · ${t('valueX')}`;
      buttons = <div className="x-pick">{Array.from({ length: cast.maxX + 1 }, (_, x) => <button key={x} className="chip" onClick={() => finishCast({ ...cast, x })}>{x}</button>)}</div>;
    }
    buttons = <>{buttons}<button className="btn" onClick={() => setCast(null)}>{t('cancel')}</button></>;
    void c;
  } else if (d) {
    switch (d.kind) {
      case 'mulligan': {
        const n = Math.max(0, P.mulligans - (/brawl/.test(s.format) ? 1 : 0));
        prompt = n ? t('bottomN', { n }) : `${t('keep')} / ${t('mulligan')}`;
        buttons = <>
          <button className="btn" disabled={P.mulligans >= 6} onClick={() => { setPick([]); act({ type: 'mulligan' }); }}>{t('mulligan')}</button>
          <button className="btn primary" disabled={pick.length !== n} onClick={() => act({ type: 'keep', bottom: pick })}>{t('keep')}</button>
        </>;
        break;
      }
      case 'declareAttackers': {
        const can = R.creatures(s, me).filter((i) => R.canAttack(s, i));
        prompt = t('chooseAttackers');
        buttons = <>
          <button className="btn" onClick={() => act({ type: 'declareAttackers', attackers: [] })}>{t('noAttack')}</button>
          {atk.length ? <button className="btn primary" onClick={() => act({ type: 'declareAttackers', attackers: atk })}>{t('attackN', { n: atk.length })}</button>
            : <button className="btn primary" onClick={() => setAtk(can)}>{t('attackAll')}</button>}
        </>;
        break;
      }
      case 'declareBlockers':
        prompt = t('chooseBlockers');
        buttons = <button className="btn primary" onClick={() => { const r = act({ type: 'declareBlockers', blocks: blk }); if (r && !r.ok) setMsg(r.why === 'menace' ? 'Minaccia / Menace: 2+' : r.why); }}>{t('blockDone', { n: Object.keys(blk).length })}</button>;
        break;
      case 'chooseTargets':
        prompt = t('chooseTarget', { what: nameOfCid(d.item.cid) });
        break;
      case 'discard':
        prompt = t('discardN', { n: d.n });
        buttons = <button className="btn primary" disabled={pick.length !== d.n} onClick={() => act({ type: 'discard', iids: pick })}>{t('confirm')}</button>;
        break;
      case 'shock':
        prompt = t('shockQ', { c: nameOfCid(d.cid), n: d.n });
        buttons = <>
          <button className="btn" onClick={() => act({ type: 'shock', pay: false })}>{t('entersTapped')}</button>
          <button className="btn primary" onClick={() => act({ type: 'shock', pay: true })}>{t('payN', { n: d.n })}</button>
        </>;
        break;
      case 'scry':
        prompt = t(d.op === 'scry' ? 'scryQ' : 'surveilQ', { n: d.iids.length });
        buttons = <button className="btn primary" onClick={() => { act({ type: 'scry', away: pick }); setPick([]); }}>{t('confirm')} ({pick.length})</button>;
        break;
      case 'manualResolve':
        prompt = `${t('manualTitle')}: ${nameOfCid(d.cid)}`;
        buttons = <button className="btn primary" onClick={() => act({ type: 'done' })}>{t('done')}</button>;
        break;
      default: break;
    }
  } else if (!waitingOpp) {
    prompt = s.stack.length ? `${t('stack')}: ${top.kind === 'spell' ? nameOf(top.iid) : nameOfCid(top.cid)}` : `${t(s.active === me ? 'yourTurn' : 'oppTurn')} · ${t(`st_${s.step}`)}`;
    buttons = <>
      {!s.stack.length && s.active === me && <button className="btn ghost" onClick={() => { setAuto(s.turn); act({ type: 'pass' }); }}>{t('toEnd')}</button>}
      <button className="btn primary" onClick={() => act({ type: 'pass' })}>{s.stack.length ? t('resolve') : t('pass')}</button>
    </>;
  } else prompt = t('waiting');

  return (
    <div className="game">
      <div className="g-top">
        <button className="btn ghost tiny" onClick={onExit}>←</button>
        <span className="g-turn">{t('turnN', { n: s.turn })}</span>
        <div className="g-phases">{PHASES.map((st) => <span key={st} className={st === s.step ? 'on' : ''}>{t(`st_${st}`)}</span>)}</div>
        {!won && <button className="btn ghost tiny" onClick={() => act({ type: 'concede' })} title={t('concede')}>⚐</button>}
      </div>

      <PlayerBar p={O} />
      <div className="g-hand opp">{O.hand.map((i) => <div key={i} className="g-card back mini" />)}</div>
      {O.command.length > 0 && <Row ids={O.command} small />}
      <div className="g-field opp"><Row ids={oppF.lands} small /><Row ids={oppF.rest} /></div>

      <div className="g-mid">
        {s.stack.length > 0 && (
          <div className="g-stack">
            <b>{t('stack')}</b>
            {[...s.stack].reverse().map((it) => (
              <button key={it.sid} className={`g-stack-item ${nextSpec && valid(nextSpec, { stack: it.sid }) ? 'pickable' : ''} ${it.controller === me ? 'mine' : ''}`} onClick={() => onStack(it.sid)}>
                {it.kind === 'spell' ? <>{nameOf(it.iid)} <ManaCost cost={card(it.iid)?.mc} /></> : <>⟲ {nameOfCid(it.cid)}</>}
              </button>
            ))}
          </div>
        )}
        <div className="g-log" ref={logRef}>{s.log.slice(-40).map((e, i) => { const v = fmtLog(e); return v ? <div key={i} className={`lg ${e.type}`}>{v}</div> : null; })}</div>
      </div>

      <div className="g-field mine"><Row ids={myF.rest} /><Row ids={myF.lands} small /></div>
      {P.command.length > 0 && <div className="g-command"><Row ids={P.command} small /></div>}
      <PlayerBar p={P} />

      {d?.kind === 'scry' && <div className="g-hand reveal">{d.iids.map((i) => <Obj key={i} iid={i} />)}</div>}
      {d?.kind === 'manualResolve' && (
        <div className="panel g-manual-panel">
          <p className="hint">{t('manualSub')}</p>
          <p className="oracle">{(d.text || []).join('\n')}</p>
          <div className="row wrap">
            <button className="chip" onClick={() => manual('draw', { n: 1 })}>{t('m_draw')}</button>
            <button className="chip" onClick={() => manual('life', { n: 1, target: { player: me } })}>♥ +1</button>
            <button className="chip" onClick={() => manual('life', { n: -1, target: { player: me } })}>♥ −1</button>
            <button className="chip" onClick={() => manual('life', { n: -1, target: { player: opp } })}>♥ {O.name} −1</button>
          </div>
        </div>
      )}

      {selObj && !cast && (
        <div className="panel g-tools">
          <div className="row between"><b>{nameOf(sel)}</b><button className="chip" onClick={() => onOpen(engine.byId.get(selObj.cid))} disabled={!selObj.cid}>ⓘ</button></div>
          {level(sel) !== 'full' && <p className="oracle small">{compileCard(engine.byId.get(selObj.cid)).manual.join('\n')}</p>}
          <div className="row wrap">
            {selObj.controller === me && <button className="chip" onClick={() => manual('ability', { target: { iid: sel }, tap: !selObj.tapped && /\{T\}/.test(card(sel)?.ot || '') })}>{t('m_ability')}</button>}
            {selObj.controller === me && <button className="chip" onClick={() => manual('tap', { target: { iid: sel } })}>{t('m_tap')}</button>}
            <button className="chip" onClick={() => manual('counter+', { target: { iid: sel } })}>+1/+1</button>
            <button className="chip" onClick={() => manual('counter-', { target: { iid: sel } })}>−1/−1</button>
            <button className="chip" onClick={() => { manual('destroy', { target: { iid: sel } }); setSel(null); }}>{t('m_destroy')}</button>
            <button className="chip" onClick={() => { manual('exile', { target: { iid: sel } }); setSel(null); }}>{t('m_exile')}</button>
            <button className="chip" onClick={() => { manual('bounce', { target: { iid: sel } }); setSel(null); }}>{t('m_bounce')}</button>
          </div>
        </div>
      )}

      {zoom && s.objects[zoom.iid] && !s.objects[zoom.iid].hidden && <Zoom iid={zoom.iid} right={zoom.right} />}
      <div className="g-bar">
        <div className="g-prompt">{prompt}{msg && <span className="err"> · {msg}</span>}</div>
        <div className="g-buttons">{buttons}</div>
      </div>
      <div className="g-hand mine">{P.hand.map((i) => <Obj key={i} iid={i} />)}</div>
    </div>
  );
}
