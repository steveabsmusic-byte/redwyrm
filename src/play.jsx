// Tavolo da gioco in stile Arena: contro il bot (in locale) o contro un amico (stanza online).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audio, snapTable, tableSounds } from './lib/sound.js';
import { Rules, STEPS } from './engine/game.js';
import { botAction } from './engine/bot.js';
import { compileCard, viewOf } from './engine/compile.js';
import { ManaCost } from './components.jsx';
import { cardImg } from './lib/art.js';
import { deckCount } from './lib/decks.js';
import { openRoom, roomCode, currentProfile } from './lib/cloud.js';

const PHASES = STEPS.filter((s) => s !== 'cleanup');
const ICON = { untap: '↻', upkeep: '⌛', draw: '⇣', main1: 'Ⅰ', combat_begin: '⚑', attackers: '⚔', blockers: '⛨', damage_first: '⚡', damage: '✸', combat_end: '⚐', main2: 'Ⅱ', end: '☾' };

// ================================================================= lobby
export function PlayView({ engine, decks, ltext, t, onOpen }) {
  const R = useMemo(() => new Rules(engine), [engine]);
  const playable = decks.filter((d) => deckCount(d) > 0);
  const [mine, setMine] = useState(() => playable[0]?.id || '');
  const [nPlayers, setNPlayers] = useState(2); // contro i bot: da 2 a 4 giocatori (Commander multigiocatore)
  const [botDecks, setBotDecks] = useState(['', '', '']);
  const [seats, setSeats] = useState(2); // stanza online: posti totali
  const [fillBots, setFillBots] = useState(true);
  const [game, setGame] = useState(null); // { mode:'bot'|'host'|'guest', ... }
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  useEffect(() => { currentProfile().then((p) => p && setName(p.name)).catch(() => {}); }, []);
  const sbPanel = (
    <div className="panel sb-entry">
      <h3>🧮 {t('scoreboard')}</h3>
      <p className="hint">{t('sbSub')}</p>
      <a className="btn primary" href="./segnapunti.html" target="_blank" rel="noopener">🧮 {t('sbOpen')}</a>
      <p className="hint">{t('sbInstall')}</p>
    </div>
  );
  if (game) return <Match R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} game={game} onExit={() => setGame(null)} />;
  if (!playable.length) return <div className="view"><h1 className="view-title">{t('playTitle')}</h1><p className="view-sub">{t('needDeck')}</p>{sbPanel}</div>;

  const deckOf = (id) => playable.find((d) => d.id === id) || playable[0];
  const me = name || 'Mago';
  const startBot = () => {
    const a = deckOf(mine);
    const bs = Array.from({ length: nPlayers - 1 }, (_, k) => (botDecks[k] ? deckOf(botDecks[k]) : a));
    setGame({ mode: 'bot', format: a.format, decks: [a, ...bs], names: [me, ...bs.map((b, k) => (nPlayers > 2 ? `Bot ${k + 1} · ${b.name}` : `Bot · ${b.name}`))] });
  };
  const host = () => { setErr(''); setGame({ mode: 'host', code: roomCode(), deck: deckOf(mine), name: me, seats, fillBots, botDeck: deckOf(mine) }); };
  const join = () => {
    const c = code.trim().toUpperCase();
    if (c.length !== 6) return;
    setErr(''); setGame({ mode: 'guest', code: c, deck: deckOf(mine), name: me });
  };
  const NSel = ({ v, on }) => <div className="row wrap seg">{[2, 3, 4].map((k) => <button key={k} className={`chip ${v === k ? 'on' : ''}`} onClick={() => on(k)}>{t('playersN', { n: k })}</button>)}</div>;
  return (
    <div className="view play-lobby">
      <h1 className="view-title">{t('playTitle')}</h1>
      <p className="view-sub">{t('playSub')}</p>
      {sbPanel}
      <div className="panel">
        <label className="field"><span>{t('yourDeck')}</span>
          <select value={mine} onChange={(e) => setMine(e.target.value)}>
            {playable.map((d) => <option key={d.id} value={d.id}>{d.name} · {deckCount(d)}</option>)}
          </select>
        </label>
      </div>
      <div className="panel">
        <h3>🤖 {t('vsBot')}</h3>
        <span className="field"><span>{t('players')}</span></span>
        <NSel v={nPlayers} on={setNPlayers} />
        {Array.from({ length: nPlayers - 1 }, (_, k) => (
          <label key={k} className="field"><span>{nPlayers > 2 ? `${t('botDeck')} ${k + 1}` : t('botDeck')}</span>
            <select value={botDecks[k]} onChange={(e) => setBotDecks(botDecks.map((x, z) => (z === k ? e.target.value : x)))}>
              <option value="">{t('sameDeck')}</option>
              {playable.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        ))}
        {nPlayers > 2 && <p className="hint">{t('multiRules')}</p>}
        <button className="btn primary wide" onClick={startBot}>⚔ {t('vsBot')}</button>
      </div>
      <div className="panel">
        <h3>🍺 {t('vsFriend')}</h3>
        <p className="hint">{t('online')}</p>
        <span className="field"><span>{t('players')}</span></span>
        <NSel v={seats} on={setSeats} />
        {seats > 2 && <label className="check"><input type="checkbox" checked={fillBots} onChange={(e) => setFillBots(e.target.checked)} /> {t('fillBots')}</label>}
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
// game.mode: 'bot' (tu al posto 0, bot negli altri), 'host' (tu al posto 0, amici e bot negli altri), 'guest' (il posto lo assegna l'host)
export function Match({ R, engine, ltext, t, onOpen, game, onExit }) {
  const sRef = useRef(null); // stato vero (bot e host)
  const [view, setView] = useState(null); // vista del giocatore locale
  const [status, setStatus] = useState(game.mode === 'bot' ? 'play' : 'connecting');
  const room = useRef(null);
  const guests = useRef(new Map()); // host: id → { seat, deck, name }
  const [lobby, setLobby] = useState([]); // host: chi è entrato
  const [seat, setSeat] = useState(game.mode === 'guest' ? null : 0);
  // id stabile per stanza: ricaricando la pagina si riprende lo stesso posto
  const myId = useRef((() => { const k = `rw-room-${game.code}`; try { const v = sessionStorage.getItem(k); if (v) return v; const n = Math.random().toString(36).slice(2, 10); sessionStorage.setItem(k, n); return n; } catch { return Math.random().toString(36).slice(2, 10); } })());
  const missing = useRef(new Map()); // host: ospiti spariti dalla presenza → da quando
  const bots = useRef(game.mode === 'bot' ? (game.bots || game.decks.map((_, k) => k).filter((k) => k > 0)) : []);
  const me = seat ?? 0;
  const seatRef = useRef(seat);
  useEffect(() => { seatRef.current = seat; }, [seat]);

  const publish = () => {
    const s = sRef.current;
    setView(R.view(s, 0));
    if (game.mode === 'host') for (const g of guests.current.values()) room.current?.send({ t: 'state', seat: g.seat, v: R.view(s, g.seat) });
  };
  const newLocal = () => {
    sRef.current = R.newGame({ decks: game.decks, names: game.names, format: game.format });
    publish();
  };
  /** Host: tutti i posti (tu, gli amici entrati, poi i bot se richiesti) e via. */
  const hostStart = () => {
    const total = Math.max(2, Math.min(4, game.seats || 2));
    const list = [...guests.current.values()].sort((a, b) => a.seat - b.seat);
    const decks = [game.deck], names = [game.name];
    const seatOf = new Map();
    for (const g of list) { seatOf.set(g, decks.length); decks.push(g.deck); names.push(g.name); }
    const b = [];
    if (game.fillBots) while (decks.length < total) { b.push(decks.length); decks.push(game.botDeck || game.deck); names.push(`Bot · ${(game.botDeck || game.deck).name || ''}`.trim()); }
    if (decks.length < 2) return;
    for (const [g, k] of seatOf) { g.seat = k; room.current?.send({ t: 'seat', id: g.id, seat: k }); }
    bots.current = b;
    sRef.current = R.newGame({ decks, names, format: game.deck.format });
    setStatus('play'); publish();
  };

  useEffect(() => {
    if (game.mode === 'bot') { newLocal(); return undefined; }
    let alive = true;
    const r = openRoom(game.code, {
      role: game.mode,
      id: myId.current,
      // host: un ospite che chiude la scheda non manda "bye": se sparisce dalla presenza per 20 secondi abbandona la partita
      onPresence: (keys) => {
        if (game.mode !== 'host' || !alive) return;
        const now = Date.now();
        for (const g of guests.current.values()) {
          if (keys.includes(`guest-${g.id}`)) { missing.current.delete(g.id); continue; }
          if (!missing.current.has(g.id)) missing.current.set(g.id, now);
        }
      },
      onMessage: (m) => {
        if (!alive) return;
        if (game.mode === 'host') {
          const g = m.id ? guests.current.get(m.id) : null;
          if (m.t === 'hello') {
            if (g) { room.current?.send({ t: 'seat', id: m.id, seat: g.seat }); if (sRef.current) publish(); return; } // riconnessione
            const total = Math.max(2, Math.min(4, game.seats || 2));
            if (sRef.current || guests.current.size >= total - 1) { room.current?.send({ t: 'full', id: m.id }); return; }
            const ng = { id: m.id, seat: guests.current.size + 1, deck: m.deck, name: m.name || `Mago ${guests.current.size + 1}` };
            guests.current.set(m.id, ng);
            room.current?.send({ t: 'seat', id: m.id, seat: ng.seat });
            setLobby([...guests.current.values()].map((x) => x.name));
            // in due, come prima: si parte appena entra l'amico
            if (total === 2) hostStart();
          } else if (m.t === 'act' && g && sRef.current && !g.gone) { R.act(sRef.current, g.seat, m.a); publish(); }
          else if (m.t === 'rematch' && g && sRef.current && sRef.current.winner != null) rematch();
          else if (m.t === 'bye' && g) guestGone(g);
        } else {
          if (m.t === 'seat' && m.id === myId.current) { seatRef.current = m.seat; setSeat(m.seat); setStatus((st) => (st === 'connecting' ? 'joined' : st)); }
          else if (m.t === 'full' && m.id === myId.current) setStatus('full');
          else if (m.t === 'state' && m.seat === seatRef.current) { setView(m.v); setStatus('play'); }
          else if (m.t === 'bye' && (m.role === 'host' || (!m.role && !m.id))) setStatus('left'); // l'host ha lasciato la stanza
        }
      },
    });
    room.current = r;
    r.ready.then(() => {
      if (game.mode === 'guest') {
        const hello = () => r.send({ t: 'hello', id: myId.current, deck: { cards: game.deck.cards, commander: game.deck.commander, format: game.deck.format }, name: game.name });
        hello();
        const iv = setInterval(() => { if (!alive || seatRef.current != null) return clearInterval(iv); hello(); }, 2500);
        setTimeout(() => clearInterval(iv), 30000);
      } else setStatus('waiting');
    }).catch(() => alive && setStatus('error'));
    // controllo periodico degli ospiti spariti dalla presenza
    const iv2 = game.mode === 'host' ? setInterval(() => {
      for (const [id, since] of missing.current) { const g = guests.current.get(id); if (g && Date.now() - since > 20000) { missing.current.delete(id); guestGone(g); } }
    }, 5000) : null;
    return () => { alive = false; if (iv2) clearInterval(iv2); r.close(); };
  }, []); // eslint-disable-line
  /** Host: un ospite se ne va. Prima della partita libera il posto; durante abbandona (e al prossimo rematch il posto va a un bot). */
  const guestGone = (g) => {
    if (!sRef.current) {
      guests.current.delete(g.id);
      [...guests.current.values()].forEach((x, k) => { x.seat = k + 1; room.current?.send({ t: 'seat', id: x.id, seat: x.seat }); });
      setLobby([...guests.current.values()].map((x) => x.name));
      return;
    }
    g.gone = true;
    if (!sRef.current.players[g.seat]?.lost) { R.act(sRef.current, g.seat, { type: 'concede' }); publish(); }
    if (sRef.current.players.length === 2) setStatus('left');
  };

  const act = (a) => {
    if (game.mode === 'guest') { room.current?.send({ t: a.type === 'rematch' ? 'rematch' : 'act', id: myId.current, a }); return; }
    const r = R.act(sRef.current, 0, a);
    publish();
    return r;
  };

  // turni dei bot (in locale o sull'host)
  useEffect(() => {
    if (game.mode === 'guest' || !view || !sRef.current) return undefined;
    const s = sRef.current;
    const who = s.decision ? s.decision.player : s.priority;
    if (s.winner != null || !bots.current.includes(who)) return undefined;
    const id = setTimeout(() => {
      const a = botAction(R, s, who);
      if (a) { const r = R.act(s, who, a); if (!r.ok) R.act(s, who, s.decision ? { type: 'done' } : { type: 'pass' }); } else R.act(s, who, { type: 'pass' });
      publish();
    }, s.stack.length || s.decision ? 650 : 280);
    return () => clearTimeout(id);
  }, [view]); // eslint-disable-line

  const rematch = () => {
    if (game.mode === 'bot') newLocal();
    else if (game.mode === 'host') {
      const old = sRef.current;
      const guestAt = (pid) => [...guests.current.values()].find((g) => g.seat === pid && !g.gone);
      // i posti degli ospiti usciti passano a un bot
      bots.current = old.players.map((p) => p.pid).filter((pid) => pid !== 0 && !guestAt(pid));
      const decks = old.players.map((p) => (p.pid === 0 ? game.deck : guestAt(p.pid)?.deck || game.botDeck || game.deck));
      const names = old.players.map((p) => (p.pid === 0 || guestAt(p.pid) ? p.name : `Bot · ${(game.botDeck || game.deck).name || ''}`.trim()));
      sRef.current = R.newGame({ decks, names, format: game.deck.format }); publish();
    }
    else room.current?.send({ t: 'rematch', id: myId.current });
  };

  if (status !== 'play' || !view) {
    const total = Math.max(2, Math.min(4, game.seats || 2));
    return (
      <div className="view play-lobby">
        <button className="btn ghost" onClick={onExit}>← {t('back')}</button>
        {status === 'waiting' && (
          <div className="panel room-wait">
            <p>{t('roomCode')}</p><div className="room-code">{game.code}</div><p className="hint">{t(total > 2 ? 'roomWaitMulti' : 'roomWait')}</p>
            {total > 2 && <>
              <p className="seats">{t('seatsN', { n: lobby.length + 1, m: total })}: {[game.name, ...lobby].join(' · ')}</p>
              <button className="btn primary wide" disabled={!lobby.length} onClick={hostStart}>⚔ {t('startGame')}{game.fillBots && lobby.length + 1 < total ? ` · ${t('withBots', { n: total - lobby.length - 1 })}` : ''}</button>
            </>}
          </div>
        )}
        {status === 'connecting' && <p className="hint">{t('waiting')}</p>}
        {status === 'joined' && <p className="hint">{t('waitHost')}</p>}
        {status === 'full' && <p className="err">{t('roomNotFound')}</p>}
        {status === 'error' && <p className="err">{t('cloudError')}</p>}
        {status === 'left' && <p className="err">{t('opponentLeft')}</p>}
      </div>
    );
  }
  return <Board R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} s={view} me={me} act={act} online={game.mode !== 'bot'} left={false}
    onExit={onExit} onRematch={rematch} />;
}

// ================================================================= tavolo
const COLOR_SYM = { W: '⚪', U: '🔵', B: '⚫', R: '🔴', G: '🟢', C: '◇' };

function Board({ R, engine, ltext, t, onOpen, s, me, act, onExit, onRematch }) {
  // avversari nell'ordine di turno a partire da chi siede dopo di te (anche più di uno: Commander multigiocatore)
  const n = s.players.length;
  const oppIds = Array.from({ length: n - 1 }, (_, k) => (me + 1 + k) % n);
  const aliveOpps = oppIds.filter((q) => !s.players[q].lost);
  const opp = aliveOpps[0] ?? oppIds[0];
  const multi = n > 2;
  const P = s.players[me], O = s.players[opp];
  const out = !!P.lost && s.winner == null; // eliminato: guardi la partita degli altri
  const d = s.decision && s.decision.player === me && !out ? s.decision : null;
  const waitingOpp = out || (s.decision && s.decision.player !== me) || (!s.decision && s.priority !== me);
  const [sel, setSel] = useState(null); // permanente di cui mostro le abilità
  const [pend, setPend] = useState(null); // azione in costruzione: lancio o attivazione
  const [atk, setAtk] = useState({}); // attaccante -> bersaglio
  const [atkFocus, setAtkFocus] = useState(null);
  const [atkDef, setAtkDef] = useState(null); // avversario attaccato dagli attaccanti che scegli (802.3)
  const [blk, setBlk] = useState({});
  const [pending, setPending] = useState(null);
  const [pick, setPick] = useState([]);
  const [auto, setAuto] = useState(0);
  const [msg, setMsg] = useState('');
  const [zoom, setZoom] = useState(null);
  const [gy, setGy] = useState(null); // cimitero aperto
  const [topOpen, setTopOpen] = useState(false); // prima carta del grimorio ("look at the top card ... any time")
  const [logOpen, setLogOpen] = useState(false);
  // sonorizzazione: ogni azione delle carte ha il suo suono (src/lib/sound.js, generati dal browser)
  const [aud, setAud] = useState(() => audio.prefs());
  const [audOpen, setAudOpen] = useState(false);
  useEffect(() => {
    audio.wake();
    const wake = () => audio.wake(); // alcuni browser avviano l'audio solo dopo un tocco
    window.addEventListener('pointerdown', wake);
    return () => { window.removeEventListener('pointerdown', wake); audio.stopTrack(); };
  }, []);
  const snapRef = useRef(null);
  useEffect(() => {
    const cur = snapTable(R, s);
    const kinds = tableSounds(snapRef.current, cur, s.log, me);
    snapRef.current = cur;
    kinds.forEach((kind, i) => audio.play(kind, i * 0.12));
  }, [s]);
  // animazioni: punti vita che cambiano (numero che sale e scossa del riquadro)
  const [floats, setFloats] = useState({});
  const lifeRef = useRef(null);
  useEffect(() => {
    const now = Object.fromEntries(s.players.map((p) => [p.pid, p.life]));
    const prev = lifeRef.current;
    lifeRef.current = now;
    if (!prev) return;
    const ch = {};
    for (const p of s.players) if (prev[p.pid] != null && prev[p.pid] !== now[p.pid]) ch[p.pid] = { d: now[p.pid] - prev[p.pid], k: Date.now() + p.pid };
    if (!Object.keys(ch).length) return;
    setFloats((f) => ({ ...f, ...ch }));
    const id = setTimeout(() => setFloats((f) => { const n = { ...f }; for (const k of Object.keys(ch)) if (n[k]?.k === ch[k].k) delete n[k]; return n; }), 1400);
    return () => clearTimeout(id);
  }, [s.players.map((p) => p.life).join(',')]);
  const press = useRef({ timer: 0, shown: false });
  const logRef = useRef(null);
  // all'avvio mostra la tua metà del tavolo e la mano
  useEffect(() => { const id = setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 200); return () => clearTimeout(id); }, []);
  // tavolo a tutto schermo: niente intestazione né barra delle schede durante la partita
  useEffect(() => { document.body.classList.add('in-match'); return () => document.body.classList.remove('in-match'); }, []);
  const [portraitTip, setPortraitTip] = useState(true);
  const goLandscape = async () => {
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
    try { await screen.orientation?.lock?.('landscape'); } catch {}
    setPortraitTip(false);
  };

  const card = (iid) => { const o = s.objects[iid]; return o?.token || (o?.cid ? engine.byId.get(o.cid) : null); };
  const info = (iid) => { const c = card(iid); const inf = c ? compileCard(c) : null; return viewOf(inf, s.objects[iid]); };
  const nameOfCid = (cid, fallback) => (cid ? ltext?.[cid]?.[0] || engine.byId.get(cid)?.n : fallback) || '?';
  const nameOf = (iid) => { const o = s.objects[iid]; return o?.token ? o.token.n : nameOfCid(o?.cid); };

  useEffect(() => { setAtk({}); setAtkFocus(null); setBlk({}); setPending(null); setPick([]); setMsg(''); }, [s.decision?.kind, s.decision?.player, s.turn]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [s.log.length, logOpen]);

  const legal = d || waitingOpp ? [] : R.legal(s, me);
  const canLand = legal.some((a) => a.type === 'playLand');
  const nCast = legal.filter((a) => a.type === 'cast').length;
  const nAct = legal.filter((a) => a.type === 'activate').length;

  // passaggio automatico: quando non posso fare nulla (mai nelle mie fasi principali) o se ho chiesto "fino a fine turno"
  useEffect(() => {
    if (d || waitingOpp || s.winner != null || pend) return undefined;
    const myMain = s.active === me && (s.step === 'main1' || s.step === 'main2') && !s.stack.length;
    const oppItem = s.stack.length && s.stack[s.stack.length - 1].controller !== me;
    const go = (auto === s.turn && s.active === me && !oppItem) || (!myMain && legal.length === 1);
    if (!go) return undefined;
    const id = setTimeout(() => act({ type: 'pass' }), 380);
    return () => clearTimeout(id);
  });

  // ------------------------------------------------------------- azioni guidate (lancio / attivazione)
  const specsOf = (p) => {
    if (p.kind === 'cast') return R.targetSpecs(R.spellEffects(s, p.iid, p.mode)) ;
    const ab = R.info(s, p.iid).abilities[p.idx];
    return R.targetSpecs(ab.modes ? ab.modes[p.mode | 0] : ab.effects);
  };
  const advance = (p) => {
    if (p.modes && p.mode == null) return setPend({ ...p, step: 'mode' });
    if (p.needX && p.x == null) return setPend({ ...p, step: 'x' });
    if (p.kicker && p.kicked == null) return setPend({ ...p, step: 'kicker' });
    if (p.colors && p.color == null && p.pair == null) return setPend({ ...p, step: 'color' });
    if (p.discardN && (p.discard || []).length < p.discardN) return setPend({ ...p, step: 'discard', discard: p.discard || [] });
    if (p.escapeN && (p.escapeExile || []).length < p.escapeN) { setGy(me); return setPend({ ...p, step: 'escape', escapeExile: p.escapeExile || [] }); }
    if (p.sacWhat && !p.sacrifice) return setPend({ ...p, step: 'sacrifice' });
    if (p.tapCre && !p.tapCreature) return setPend({ ...p, step: 'tapCreature' });
    if (p.ninja && !p.ninjaReturn) return setPend({ ...p, step: 'ninjaReturn' });
    const specs = specsOf(p);
    if ((p.targets || []).length < specs.length) return setPend({ ...p, specs, targets: p.targets || [], step: 'targets' });
    setPend(null);
    const r = p.kind === 'cast'
      ? act({ type: 'cast', iid: p.iid, targets: p.targets || [], x: p.x || 0, mode: p.mode, discard: p.discard, sacrifice: p.sacrifice, kicked: p.kicked, evoke: p.evoke, dash: p.dash, escapeExile: p.escapeExile })
      : act({ type: 'activate', iid: p.iid, idx: p.idx, targets: p.targets || [], x: p.x || 0, color: p.color, pair: p.pair, discard: p.discard, sacrifice: p.sacrifice, tapCreature: p.tapCreature, ninjaReturn: p.ninjaReturn, mode: p.mode });
    if (r && !r.ok) setMsg(r.why);
    return undefined;
  };
  const startCast = (iid, opt = {}) => {
    const inf = info(iid);
    let maxX = null;
    const plotted = s.objects[iid]?.zone === 'exile' && s.objects[iid].plotted != null; // senza pagare il costo di mana: X è 0 (107.3b)
    if (inf.xSpell && !plotted) { maxX = 0; while (maxX < 30 && R.planPayment(s, me, R.manaCostOf(s, me, iid), maxX + 1, R.castCost(s, me, iid), null, iid)) maxX++; }
    setSel(null);
    const kicker = inf.kicker && R.planPayment(s, me, (opt.dash ? inf.dash : R.manaCostOf(s, me, iid)) + inf.kicker, 0, R.castCost(s, me, iid), null, iid) ? inf.kicker : null;
    advance({ kind: 'cast', iid, modes: inf.modes, needX: inf.xSpell && !opt.dash && !plotted, maxX, discardN: R.discardNeed(s, iid), discardLand: R.gyMode(s, iid) === 'retrace', escapeN: R.gyMode(s, iid) === 'escape' ? inf.escape.exile : 0, sacWhat: inf.addCost?.sacrifice || null, kicker: opt.evoke ? null : kicker, buyback: !!inf.buyback, evoke: !!opt.evoke, dash: !!opt.dash });
  };
  const startActivate = (iid, idx) => {
    const ab = info(iid).abilities[idx];
    const c = ab.cost;
    setSel(null);
    advance({
      kind: 'activate', iid, idx,
      colors: ab.mana?.choice ? ab.mana.choice : ab.mana?.pairs ? ab.mana.pairs.map((p) => p.join('')) : null,
      needX: c.loyalty === '-X' || c.loyalty === '+X', maxX: c.loyalty === '-X' ? s.objects[iid].loyalty : 20,
      discardN: c.discard || 0, sacWhat: c.sacrifice || null, tapCre: !!c.tapCreature, ninja: !!c.ninjutsu, modes: ab.modes || null,
    });
  };
  const nextSpec = pend?.step === 'targets' ? pend.specs[pend.targets.length]
    : d?.kind === 'chooseTargets' ? d.specs[pick.length] : null;
  const srcOfTargeting = pend ? pend.iid : d?.kind === 'chooseTargets' ? d.item.source : null;
  const valid = (spec, tg) => R.validTarget(s, spec, tg, me, srcOfTargeting);
  const addTarget = (tg) => {
    if (!nextSpec || !(tg === null ? nextSpec.optional : valid(nextSpec, tg))) return false;
    if (pend) { advance({ ...pend, targets: [...pend.targets, tg] }); return true; }
    const list = [...pick, tg];
    if (list.length === d.specs.length) { act({ type: 'chooseTargets', targets: list }); setPick([]); } else setPick(list);
    return true;
  };

  // ------------------------------------------------------------- anteprima (mouse / pressione lunga)
  const hoverOn = (e, iid) => { if (e.pointerType === 'mouse') setZoom({ iid, right: e.clientX < window.innerWidth / 2 }); };
  const hoverOff = (e) => { if (e.pointerType === 'mouse') setZoom(null); };
  const touchDown = (e, iid) => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(press.current.timer);
    press.current.shown = false;
    press.current.timer = setTimeout(() => { press.current.shown = true; setZoom({ iid, right: true }); }, 380);
  };
  const touchUp = () => { clearTimeout(press.current.timer); if (press.current.shown) setTimeout(() => setZoom(null), 0); };

  // ------------------------------------------------------------- click su un oggetto
  const onObj = (iid) => {
    if (press.current.shown) { press.current.shown = false; return; }
    const o = s.objects[iid];
    if (!o || o.hidden) return;
    setMsg('');
    // passi di costo dell'azione in corso
    if (pend?.step === 'discard') {
      if (o.zone === 'hand' && o.owner === me && !(pend.kind === 'cast' && iid === pend.iid)) {
        const list = pend.discard.includes(iid) ? pend.discard.filter((x) => x !== iid) : [...pend.discard, iid];
        // Ripercorrere: tra le carte scartate ci dev'essere una carta terra (702.81a)
        if (list.length === pend.discardN && pend.discardLand && !list.some((x) => R.is(s, x, 'Land'))) { setMsg('✕'); return; }
        if (list.length === pend.discardN) advance({ ...pend, discard: list }); else setPend({ ...pend, discard: list });
      }
      return;
    }
    if (pend?.step === 'escape') {
      // Fuga: altre carte del proprio cimitero da esiliare (702.138a)
      if (o.zone === 'graveyard' && o.owner === me && iid !== pend.iid) {
        const list = pend.escapeExile.includes(iid) ? pend.escapeExile.filter((x) => x !== iid) : [...pend.escapeExile, iid];
        if (list.length === pend.escapeN) { setGy(null); advance({ ...pend, escapeExile: list }); } else setPend({ ...pend, escapeExile: list });
      }
      return;
    }
    if (pend?.step === 'sacrifice') { if (R.sacrificeOptions(s, me, pend.sacWhat, pend.iid).includes(iid)) advance({ ...pend, sacrifice: iid }); return; }
    if (pend?.step === 'tapCreature') { if (o.controller === me && iid !== pend.iid && !o.tapped && R.is(s, iid, 'Creature')) advance({ ...pend, tapCreature: iid }); return; }
    if (pend?.step === 'ninjaReturn') { if (R.unblockedAttackers(s, me).includes(iid)) advance({ ...pend, ninjaReturn: iid }); return; }
    if (nextSpec) { if (!addTarget({ iid })) setMsg('✕'); return; }
    // decisioni con scelta di carte
    if (d) {
      if (['mulligan', 'discard', 'discardEffect'].includes(d.kind)) {
        if (o.zone === 'hand' && o.owner === me) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : [...p, iid]));
        return;
      }
      if (d.kind === 'scry') { if (d.iids.includes(iid)) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : [...p, iid])); return; }
      if (d.kind === 'search') {
        if (d.options.some((x) => x.iid === iid)) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : p.length < d.n ? [...p, iid] : p));
        return;
      }
      if (d.kind === 'mayCost') {
        const c = d.cost;
        if (c.discard && o.zone === 'hand' && o.owner === me) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : p.length < c.discard ? [...p, iid] : p));
        if (c.sacrifice && R.sacrificeOptions(s, me, c.sacrifice, d.source).includes(iid)) setPick([iid]);
        return;
      }
      if (d.kind === 'sacrifice') {
        if (R.sacrificeOptions(s, me, { what: d.what, another: d.another }, d.except).includes(iid)) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : p.length < d.n ? [...p, iid] : p));
        return;
      }
      if (d.kind === 'devour') { if (d.options.includes(iid)) setPick((p) => (p.includes(iid) ? p.filter((x) => x !== iid) : [...p, iid])); return; }
      if (d.kind === 'legend') { if (d.options.includes(iid)) act({ type: 'legend', keep: iid }); return; }
      if (d.kind === 'auraAttach') { if (d.options.includes(iid)) act({ type: 'auraAttach', target: iid }); return; }
      if (d.kind === 'declareAttackers') {
        if (o.controller === me && R.canAttack(s, iid)) {
          if (atk[iid] && atkFocus !== iid && oppWalkers.length) { setAtkFocus(iid); return; }
          const n = { ...atk };
          if (n[iid]) { delete n[iid]; setAtkFocus(null); } else { n[iid] = { player: defTarget }; setAtkFocus(iid); }
          setAtk(n);
        } else if (atkFocus && oppWalkers.includes(iid)) setAtk({ ...atk, [atkFocus]: { iid } });
        return;
      }
      if (d.kind === 'declareBlockers') {
        if (o.controller === me && R.is(s, iid, 'Creature') && !o.tapped) {
          if (blk[iid]) { const b = { ...blk }; delete b[iid]; setBlk(b); setPending(null); } else setPending(iid);
        } else if (o.attacking && pending && R.defenderOf(s, iid) === me && R.canBlock(s, pending, iid)) { setBlk({ ...blk, [pending]: iid }); setPending(null); }
        return;
      }
    }
    // azioni normali
    if ((o.zone === 'hand' || o.zone === 'command' || (o.zone === 'exile' && R.playableFromExile(s, me, iid))) && o.owner === me) {
      const landAct = legal.find((a) => a.type === 'playLand' && a.iid === iid);
      const canCast = legal.some((a) => a.type === 'cast' && a.iid === iid);
      // più scelte per la stessa carta (lanciare, ciclare, giocare il retro come terra): si sceglie dall'anteprima
      if (legal.some((a) => a.iid === iid && (a.type === 'cycle' || a.type === 'castFaceDown' || a.type === 'plot' || a.type === 'foretell' || a.evoke || a.dash || a.type === 'activate')) || (landAct?.face === 1 && canCast)) { setZoom({ iid, right: true, pinned: true }); return; }
      if (landAct) { act(landAct); return; }
      if (legal.some((a) => a.type === 'cast' && a.iid === iid)) { startCast(iid); return; }
      setZoom({ iid, right: true, pinned: true });
      return;
    }
    if (o.zone === 'battlefield' && o.controller === me) { setSel(sel === iid ? null : iid); return; }
    if (o.zone === 'graveyard' && o.owner === me && legal.some((a) => a.type === 'cast' && a.iid === iid)) { startCast(iid); return; } // Flashback
    if (o.zone === 'graveyard' && o.owner === me) { const ga = legal.find((a) => a.type === 'activate' && a.iid === iid); if (ga) { startActivate(iid, ga.idx); return; } }
    setZoom({ iid, right: true, pinned: true });
  };
  const onPlayer = (pid) => {
    if (nextSpec) { addTarget({ player: pid }); return; }
    // dichiarando gli attaccanti: scegli chi attaccare (l'attaccante appena scelto e i prossimi)
    if (d?.kind === 'declareAttackers' && pid !== me && !s.players[pid].lost) { setAtkDef(pid); if (atkFocus) setAtk({ ...atk, [atkFocus]: { player: pid } }); }
  };
  const onStack = (sid) => { if (nextSpec) addTarget({ stack: sid }); };
  const manual = (op, extra = {}) => act({ type: 'manual', op, ...extra });

  // ------------------------------------------------------------- dati derivati
  const oppWalkers = s.battlefield.filter((i) => s.objects[i].controller !== me && !s.players[s.objects[i].controller].lost && R.is(s, i, 'Planeswalker'));
  const defTarget = atkDef != null && !s.players[atkDef]?.lost ? atkDef : opp;
  const pname = (pid) => s.players[pid]?.name || '?';
  const initial = (pid) => (pname(pid).replace(/^Bot · /, '')[0] || '?').toUpperCase();
  const attackers = s.combat?.attackers || Object.keys(atk);
  const atkNum = (iid) => attackers.indexOf(iid) + 1;
  const devColors = useMemo(() => {
    const set = new Map();
    for (const iid of [...s.battlefield, ...P.hand]) {
      const o = s.objects[iid];
      if (!o || o.hidden || o.token) continue;
      for (const cols of info(iid)?.devotionRefs || []) set.set(cols.join(''), cols);
    }
    return [...set.values()];
  }, [s]); // eslint-disable-line

  // ------------------------------------------------------------- pezzi grafici
  const Obj = ({ iid, small, big }) => {
    const o = s.objects[iid];
    if (!o) return null;
    if (o.hidden) return <div className={`g-card back ${small ? 'small' : ''}`} />;
    const c = card(iid);
    const inf = info(iid);
    const onField = o.zone === 'battlefield';
    const creature = onField ? R.is(s, iid, 'Creature') : /Creature/.test(c?.tl || '');
    const pw = creature && onField ? R.power(s, iid) : null, th = creature && onField ? R.toughness(s, iid) : null;
    const basePT = (Number.parseInt(c?.p, 10) || 0) + (Number.parseInt(c?.t, 10) || 0);
    const god = onField && inf?.statics.find((st) => st.kind === 'devotionGod');
    const pickable = (nextSpec && valid(nextSpec, { iid }))
      || (d?.kind === 'declareAttackers' && ((o.controller === me && R.canAttack(s, iid)) || (atkFocus && oppWalkers.includes(iid))))
      || (d?.kind === 'declareBlockers' && ((o.controller === me && creature && !o.tapped) || (o.attacking && pending && R.defenderOf(s, iid) === me && R.canBlock(s, pending, iid))))
      || (d?.kind === 'sacrifice' && R.sacrificeOptions(s, me, { what: d.what, another: d.another }, d.except).includes(iid))
      || (d?.kind === 'devour' && d.options.includes(iid))
      || (d?.kind === 'legend' && d.options.includes(iid))
      || (d?.kind === 'auraAttach' && d.options.includes(iid))
      || (pend?.step === 'sacrifice' && R.sacrificeOptions(s, me, pend.sacWhat, pend.iid).includes(iid))
      || (pend?.step === 'tapCreature' && o.controller === me && iid !== pend.iid && !o.tapped && creature && onField)
      || (pend?.step === 'ninjaReturn' && R.unblockedAttackers(s, me).includes(iid));
    const playable = !onField && legal.some((a) => (a.type === 'cast' || a.type === 'playLand') && a.iid === iid);
    const usable = onField && o.controller === me && legal.some((a) => a.type === 'activate' && a.iid === iid);
    const chosen = atk[iid] || blk[iid] || pick.includes(iid) || pend?.discard?.includes(iid) || pend?.escapeExile?.includes(iid);
    const cls = ['g-card', small && 'small', big && 'big', o.tapped && 'tapped', (o.attacking || atk[iid]) && 'attacking', chosen && 'chosen', (pending === iid || atkFocus === iid) && 'pending',
      pickable && 'pickable', playable && 'playable', usable && 'usable', sel === iid && 'sel', onField && o.sick && creature && !R.kw(s, iid, 'haste') && 'sick', god && !creature && 'dormant'].filter(Boolean).join(' ');
    const img = o.token ? null : c?.img ? cardImg(c, 's') : null;
    const nA = atkNum(iid);
    const blocking = o.blocking || blk[iid];
    return (
      <button className={cls} onClick={() => onObj(iid)}
        onPointerEnter={(e) => hoverOn(e, iid)} onPointerLeave={(e) => { hoverOff(e); touchUp(); }}
        onPointerDown={(e) => touchDown(e, iid)} onPointerUp={touchUp} onPointerCancel={touchUp}
        onContextMenu={(e) => e.preventDefault()} aria-label={nameOf(iid)}>
        {img ? <img src={img} alt="" loading="lazy" draggable="false" /> : <span className="g-name">{nameOf(iid)}{c?.p != null && <b> {c.p}/{c.t}</b>}</span>}
        {onField && (inf?.manual.length || inf?.guided.length) ? <span className="g-manual" title={t('manualBadge')}>✎</span> : null}
        {o.counters ? <span className="g-counters">{o.counters > 0 ? `+${o.counters}` : o.counters}</span> : null}
        {onField && R.is(s, iid, 'Planeswalker') && <span className="g-loyalty">{o.loyalty || 0}</span>}
        {creature && onField && <span className={`g-pt ${o.damage ? 'hurt' : pw + th > basePT ? 'buff' : pw + th < basePT ? 'debuff' : ''}`}>{pw}/{th - o.damage}</span>}
        {god && !creature && <span className="g-god" title={t('notCreature', { n: R.devotion(s, o.controller, god.colors), m: god.n })}>✦{R.devotion(s, o.controller, god.colors)}/{god.n}</span>}
        {nA > 0 && (o.attacking || atk[iid]) && <span className="g-num atk">⚔{nA}{(s.combat?.targets?.[iid] || atk[iid])?.iid ? '⟡' : multi && (s.combat?.targets?.[iid] || atk[iid])?.player != null ? `→${initial((s.combat?.targets?.[iid] || atk[iid]).player)}` : ''}</span>}
        {blocking && <span className="g-num blk">⛨{atkNum(blocking)}</span>}
        {onField && o.sick && creature && !R.kw(s, iid, 'haste') && <span className="g-sick">💤</span>}
      </button>
    );
  };
  /** Campo di un giocatore in tre file: creature (con Aure ed Equipaggiamenti attaccati), altri permanenti, terre. */
  const Field = ({ pid }) => {
    const mine = s.battlefield.filter((i) => s.objects[i].controller === pid);
    const attached = new Set(mine.filter((i) => s.objects[i].attachedTo && s.objects[s.objects[i].attachedTo]?.zone === 'battlefield'));
    for (const i of s.battlefield) if (s.objects[i].attachedTo && s.objects[i].controller !== pid && s.objects[s.objects[i].attachedTo]?.controller === pid) attached.add(i);
    const free = mine.filter((i) => !attached.has(i) || s.objects[s.objects[i].attachedTo]?.controller !== pid);
    const lands = free.filter((i) => R.is(s, i, 'Land') && !R.is(s, i, 'Creature'));
    const cre = free.filter((i) => R.is(s, i, 'Creature'));
    const others = free.filter((i) => !lands.includes(i) && !cre.includes(i) && !(attached.has(i) && s.objects[s.objects[i].attachedTo]?.controller === pid));
    const atts = (i) => s.battlefield.filter((a) => s.objects[a].attachedTo === i);
    const Cluster = ({ i }) => <div className="g-cluster">{Obj({ iid: i })}{atts(i).map((a) => <span key={a} className="g-attached">{Obj({ iid: a, small: true })}</span>)}</div>;
    const rows = [
      ['cre', cre.map((i) => <React.Fragment key={i}>{Cluster({ i })}</React.Fragment>)],
      ['oth', others.map((i) => <React.Fragment key={i}>{Cluster({ i })}</React.Fragment>)],
      ['land', lands.map((i) => <React.Fragment key={i}>{Obj({ iid: i, small: true })}</React.Fragment>)],
    ];
    const ordered = pid === me ? rows : [...rows].reverse();
    return (
      <div className={`g-field ${pid === me ? 'mine' : 'opp'}`}>
        {ordered.map(([k, items]) => <div key={k} className={`g-row ${k}`}>{items.length ? items : <span className="g-empty" />}</div>)}
      </div>
    );
  };
  const PlayerBar = ({ p }) => {
    const target = nextSpec && valid(nextSpec, { player: p.pid });
    return (
      <div className={`g-player ${floats[p.pid]?.d < 0 ? 'hit' : ''} ${s.active === p.pid ? 'active' : ''} ${target || (d?.kind === 'declareAttackers' && p.pid !== me && !p.lost) ? 'pickable' : ''} ${p.pid === me ? 'mine' : 'opp'} ${p.lost ? 'out' : ''} ${d?.kind === 'declareAttackers' && p.pid === defTarget ? 'attacked' : ''}`} onClick={() => onPlayer(p.pid)}>
        <span className="g-pname">{p.name}{p.lost && <small> · {t('eliminated')}</small>}</span>
        <span className="g-life" title={t('life')}>♥ {p.life}{floats[p.pid] && <span key={floats[p.pid].k} className={`g-float ${floats[p.pid].d < 0 ? 'neg' : 'pos'}`}>{floats[p.pid].d > 0 ? `+${floats[p.pid].d}` : floats[p.pid].d}</span>}</span>
        {p.poison > 0 && <span className="g-life" title="Poison">☠ {p.poison}</span>}
        {p.energy > 0 && <span className="g-stat" title={t('energy')}>⚡{p.energy}</span>}
        {p.blessing && <span className="g-stat" title={t('blessing')}>🏛</span>}
        {p.speed != null && <span className="g-stat" title={t('speed')}>🏁{p.speed}</span>}
        {p.pid === me && R.lookTop(s, me) && p.library.length > 0 && <button className="g-stat link" title={t('topCard')} onClick={(e) => { e.stopPropagation(); setTopOpen(!topOpen); }}>👁</button>}
        {s.monarch === p.pid && <span className="g-life" title="Monarch">♛</span>}
        <span className="g-stat" title={t('hand')}>✋{p.hand.length}</span>
        <span className="g-stat" title={t('library')}>📚{p.library.length}</span>
        <button className="g-stat link" title={t('graveyard')} onClick={(e) => { e.stopPropagation(); setGy(gy === p.pid ? null : p.pid); }}>⚰{p.graveyard.length}</button>
        {p.exile.length > 0 && <span className="g-stat" title={t('exile')}>⌀{p.exile.length}</span>}
        {p.pid === me && <span className="g-stat mana" title={t('mana')}>◈ {R.manaAvailable(s, me)}</span>}
        {devColors.map((cols) => <span key={cols.join('')} className="g-stat dev" title={t('devotion')}>{t('devotion')} {cols.map((c) => COLOR_SYM[c]).join('')} {R.devotion(s, p.pid, cols)}</span>)}
        {Object.entries(p.cmdDamage).filter(([, v]) => v > 0).map(([cid, v]) => <span key={cid} className="g-stat" title={nameOfCid(cid)}>⚔{v}/21</span>)}
        {Object.values(p.pool).some(Boolean) && <span className="g-stat pool">{Object.entries(p.pool).filter(([, v]) => v).map(([c, v]) => `${COLOR_SYM[c]}×${v}`).join(' ')}</span>}
      </div>
    );
  };
  const Rail = () => {
    const half = (pid, who) => (
      <div className={`rail-half ${who} ${s.active === pid ? 'on' : ''}`}>
        <div className="rail-who">{s.players[pid].name}</div>
        {PHASES.map((st) => (
          <div key={st} className={`rail-step ${s.active === pid && s.step === st ? 'now' : ''}`} title={t(`st_${st}`)}>
            <i>{ICON[st]}</i><span>{t(`st_${st}`)}</span>
          </div>
        ))}
      </div>
    );
    if (multi) {
      // più giocatori: l'ordine di turno e le fasi di chi gioca ora
      return (
        <aside className="g-rail multi">
          <div className="rail-order">{Array.from({ length: n }, (_, k) => (s.first + k) % n).map((q) => <div key={q} className={`rail-seat ${s.active === q ? 'now' : ''} ${s.players[q].lost ? 'out' : ''} ${q === me ? 'me' : ''}`} title={pname(q)}><b>{initial(q)}</b><span>{pname(q)}</span></div>)}</div>
          <div className="rail-turn">{t('turnN', { n: s.turn })}</div>
          {half(s.active, s.active === me ? 'me' : 'opp')}
        </aside>
      );
    }
    return (
      <aside className="g-rail">
        {half(opp, 'opp')}
        <div className="rail-turn">{t('turnN', { n: s.turn })}</div>
        {half(me, 'me')}
      </aside>
    );
  };
  const Zoom = ({ iid, right, pinned }) => {
    const o = s.objects[iid];
    if (!o || o.hidden) return null;
    const c = card(iid);
    const inf = info(iid);
    const img = o.token ? null : c?.img ? cardImg(c) : c?.faces?.[0]?.img;
    const loc = o.cid ? ltext?.[o.cid] : null;
    const creature = o.zone === 'battlefield' && R.is(s, iid, 'Creature');
    const god = o.zone === 'battlefield' && inf?.statics.find((st) => st.kind === 'devotionGod');
    return (
      <div className={`g-zoom ${right ? 'right' : 'left'} ${pinned ? 'pinned' : ''}`} onClick={() => setZoom(null)}>
        {img ? <img src={img} alt="" /> : <div className="g-zoom-text"><b>{nameOf(iid)}</b><div className="muted">{c?.tl}</div><p className="oracle">{c?.ot}</p></div>}
        {loc?.[2] && <p className="oracle g-zoom-local"><b>{loc[0]}</b>{'\n'}{loc[2]}</p>}
        {o.zone === 'battlefield' && (
          <div className="g-zoom-state">
            {creature && <span>⚔ {R.power(s, iid)}/{R.toughness(s, iid)}</span>}
            {o.damage > 0 && <span>✹ {o.damage}</span>}
            {o.counters !== 0 && <span>{o.counters > 0 ? '+' : ''}{o.counters}/{o.counters > 0 ? '+' : ''}{o.counters}</span>}
            {R.is(s, iid, 'Planeswalker') && <span>⟡ {o.loyalty || 0}</span>}
            {o.age > 0 && <span title={t('ageCounters')}>⏳ {o.age}</span>}
            {o.time > 0 && <span title={t('timeCounters')}>⌛ {o.time}</span>}
            {o.fade > 0 && <span title={t('fadeCounters')}>◐ {o.fade}</span>}
            {info(iid)?.isClass && <span title={t('classLevel')}>Lv {o.classLevel || 1}</span>}
            {info(iid)?.isLeveler && <span title={t('levelCounters')}>Lv {o.levelCtr || 0}</span>}
            {o.dashed && <span title={t('dashed')}>»</span>}
            {Object.entries(o.named || {}).filter(([, n]) => n > 0).map(([k, n]) => <span key={`nc${k}`} title={t('namedCounters')}>◆ {k} {n}</span>)}
            {o.renowned && <span title={t('renowned')}>★</span>}
            {o.saddled === s.turn && <span title={t('saddled')}>🐎</span>}
            {o.prevent?.turn === s.turn && o.prevent.n > 0 && <span title={t('preventShield')}>🛡 {o.prevent.n}</span>}
            {o.unearthed && <span title="Unearth">⚱</span>}
            {god && <span>✦ {t('devotion')} {R.devotion(s, o.controller, god.colors)}/{god.n}{creature ? '' : ` · ${t('notCreatureShort')}`}</span>}
            {o.tapped && <span>↷</span>}
            {o.sick && creature && <span>💤</span>}
          </div>
        )}
        {(inf?.manual.length > 0 || inf?.guided.length > 0) && <p className="oracle small">✎ {t('manualBadge')}: {[...inf.guided, ...inf.manual].join(' · ')}</p>}
        {pinned && (o.zone === 'hand' || o.zone === 'command') && legal.some((a) => a.iid === iid && (a.type === 'cycle' || a.type === 'castFaceDown' || a.type === 'plot' || a.type === 'foretell' || a.evoke || a.dash || a.type === 'activate' || (a.type === 'playLand' && a.face === 1))) && (
          <div className="row wrap" onClick={(e) => e.stopPropagation()}>
            {legal.some((a) => a.type === 'cast' && a.iid === iid && !a.evoke && !a.dash) && <button className="btn primary" onClick={() => { setZoom(null); startCast(iid); }}>{t('castIt')}</button>}
            {legal.some((a) => a.type === 'cast' && a.iid === iid && a.evoke) && <button className="btn" onClick={() => { setZoom(null); startCast(iid, { evoke: true }); }}>{t('evokeIt')} <ManaCost cost={inf.evoke} /></button>}
            {legal.some((a) => a.type === 'cast' && a.iid === iid && a.dash) && <button className="btn" onClick={() => { setZoom(null); startCast(iid, { dash: true }); }}>» {t('dashIt')} <ManaCost cost={inf.dash} /></button>}
            {legal.some((a) => a.type === 'castFaceDown' && a.iid === iid) && <button className="btn" onClick={() => { setZoom(null); act({ type: 'castFaceDown', iid }); }}>{t('faceDownIt')} <ManaCost cost="{3}" /></button>}
            {legal.some((a) => a.type === 'plot' && a.iid === iid) && <button className="btn" onClick={() => { setZoom(null); act({ type: 'plot', iid }); }}>⌖ {t('plotIt')} <ManaCost cost={inf.plot} /></button>}
            {legal.some((a) => a.type === 'foretell' && a.iid === iid) && <button className="btn" onClick={() => { setZoom(null); act({ type: 'foretell', iid }); }}>☾ {t('foretellIt')} <ManaCost cost="{2}" /></button>}
            {legal.some((a) => a.type === 'cycle' && a.iid === iid) && <button className="btn" onClick={() => { setZoom(null); act({ type: 'cycle', iid }); }}>♻ {t('cycleIt')} <ManaCost cost={inf.cycling.mana} /></button>}
            {legal.filter((a) => a.type === 'activate' && a.iid === iid).map((a) => <button key={`ab${a.idx}`} className="btn" onClick={() => { setZoom(null); startActivate(iid, a.idx); }}>✦ {t('m_ability')} <ManaCost cost={inf.abilities[a.idx].cost.mana} /></button>)}
            {legal.some((a) => a.type === 'playLand' && a.face === 1 && a.iid === iid) && <button className="btn" onClick={() => { setZoom(null); act({ type: 'playLand', iid, face: 1 }); }}>⛰ {t('playBackLand', { n: c?.faces?.[1]?.n || '' })}</button>}
          </div>
        )}
        {pinned && <span className="hint">✕</span>}
      </div>
    );
  };
  const Strip = ({ ids, title, onClose }) => (
    <div className="g-strip">
      <div className="row between"><b>{title}</b>{onClose && <button className="chip" onClick={onClose}>✕</button>}</div>
      <div className="g-hand reveal">{ids.length ? ids.map((i) => <React.Fragment key={i}>{Obj({ iid: i, big: true })}</React.Fragment>) : <span className="hint">—</span>}</div>
    </div>
  );
  const fmtLog = (e) => {
    const p = e.pid != null ? s.players[e.pid]?.name : '';
    const key = `lg_${e.type}`;
    const data = { p, c: e.name || nameOfCid(e.cid, '?'), to: nameOfCid(e.to, '?'), n: e.type === 'turn' ? e.turn : e.n, op: t(`m_${e.op}`) === `m_${e.op}` ? e.op : t(`m_${e.op}`), value: e.value, kind: e.kind };
    if (e.type === 'start') data.p = s.players[e.first]?.name;
    const v = t(key, data);
    return v === key ? null : v;
  };

  // ------------------------------------------------------------- barra delle azioni
  const top = s.stack[s.stack.length - 1];
  const topName = top ? (top.kind === 'spell' ? nameOf(top.iid) : top.tokenName || nameOfCid(top.cid)) : '';
  const won = s.winner != null;
  const canAtk = R.creatures(s, me).some((i) => R.canAttack(s, i));
  const passLabel = () => {
    if (s.stack.length) return `${t('resolve')}: ${topName}`;
    if (s.active !== me) return t('pass');
    if (s.step === 'main1') return canAtk ? `⚔ ${t('goCombat')}` : `${t('pass')} → ${t('st_main2')}`;
    if (s.step === 'main2' || s.step === 'end') return `⏭ ${t('endTurn')}`;
    const nx = PHASES[PHASES.indexOf(s.step) + 1];
    return nx ? `${t('pass')} → ${t(`st_${nx}`)}` : t('pass');
  };
  let prompt = null, hint = null, buttons = null;
  if (won) {
    prompt = s.winner === -1 ? `⚖ ${t('gameDraw')}` : s.winner === me ? `🏆 ${t('youWin')}` : multi ? `☠ ${t('playerWins', { p: pname(s.winner) })}` : `☠ ${t('youLose')}`;
    buttons = <>{onRematch && <button className="btn primary" onClick={onRematch}>{t('rematch')}</button>}<button className="btn" onClick={onExit}>{t('back')}</button></>;
  } else if (out) {
    prompt = `☠ ${t('youLose')}`;
    hint = t('spectating');
    buttons = <button className="btn" onClick={onExit}>{t('back')}</button>;
  } else if (pend) {
    const nm = nameOf(pend.iid);
    if (pend.step === 'mode') {
      const lines = (ltext?.[s.objects[pend.iid].cid]?.[2] || '').split('\n').filter((l) => /^•/.test(l.trim()));
      const en = (card(pend.iid)?.ot || '').split('\n').filter((l) => /^•/.test(l.trim()));
      prompt = `${nm} · ${t('chooseMode')}`;
      const rng = R.modeRange(s, me, pend.iid);
      const multi = rng.max > 1;
      const sel = pend.modeSel || [];
      const label = (i) => (lines.length === pend.modes.length ? lines : en)[i]?.replace(/^•\s*/, '') || `#${i + 1}`;
      if (multi) prompt = `${nm} · ${t('chooseModes', { a: Math.max(1, rng.min), b: rng.max })}`;
      buttons = <div className="g-choices">{pend.modes.map((_, i) => {
        const ok = R.targetSpecs(pend.modes[i]).every((sp) => sp.optional || R.allTargets(s, sp, me, pend.iid).length);
        if (!multi) return <button key={i} className="btn" disabled={!ok} onClick={() => advance({ ...pend, mode: i })}>{label(i)}</button>;
        const on = sel.includes(i);
        return <button key={i} className={`btn ${on ? 'on' : ''}`} disabled={!ok || (!on && sel.length >= rng.max)} onClick={() => setPend({ ...pend, modeSel: on ? sel.filter((x) => x !== i) : [...sel, i].sort((a, b) => a - b) })}>{on ? '✓ ' : ''}{label(i)}</button>;
      })}{multi && <button className="btn primary" disabled={sel.length < Math.max(1, rng.min)} onClick={() => advance({ ...pend, mode: sel })}>{t('confirm')}</button>}</div>;
    } else if (pend.step === 'kicker') {
      prompt = `${nm} · ${pend.buyback ? 'Buyback' : 'Kicker'} ${pend.kicker}`;
      buttons = <div className="g-choices"><button className="btn" onClick={() => advance({ ...pend, kicked: false })}>{t(pend.buyback ? 'noBuyback' : 'noKicker')}</button><button className="btn primary" onClick={() => advance({ ...pend, kicked: true })}>{t(pend.buyback ? 'withBuyback' : 'withKicker')} <ManaCost cost={pend.kicker} /></button></div>;
    } else if (pend.step === 'x') {
      prompt = `${nm} · ${t('valueX')}`;
      buttons = <div className="x-pick">{Array.from({ length: (pend.maxX ?? 0) + 1 }, (_, x) => <button key={x} className="chip" onClick={() => advance({ ...pend, x })}>{x}</button>)}</div>;
    } else if (pend.step === 'color') {
      prompt = `${nm} · ${t('chooseColor')}`;
      buttons = <div className="x-pick">{pend.colors.map((c, i) => <button key={c} className="chip big" onClick={() => advance(c.length === 2 ? { ...pend, pair: i } : { ...pend, color: c })}>{[...c].map((z) => COLOR_SYM[z]).join('')}</button>)}</div>;
    } else if (pend.step === 'discard') prompt = `${nm} · ${t(pend.discardLand ? 'costDiscardLand' : 'costDiscard')} (${pend.discard.length}/${pend.discardN})`;
    else if (pend.step === 'escape') prompt = `${nm} · ${t('costEscape')} (${pend.escapeExile.length}/${pend.escapeN})`;
    else if (pend.step === 'sacrifice') prompt = `${nm} · ${t('costSacrifice')}`;
    else if (pend.step === 'tapCreature') prompt = `${nm} · ${t('costTap')}`;
    else if (pend.step === 'ninjaReturn') prompt = `${nm} · ${t('costNinjutsu')}`;
    else if (pend.step === 'targets') {
      prompt = t('chooseTarget', { what: nm });
      hint = nextSpec?.label;
      if (nextSpec?.optional) buttons = <button className="btn" onClick={() => addTarget(null)}>{t('noTarget')}</button>;
    }
    buttons = <>{buttons}<button className="btn ghost" onClick={() => setPend(null)}>{t('cancel')}</button></>;
  } else if (d) {
    switch (d.kind) {
      case 'mulligan': {
        const n = R.toBottomCount(s, me);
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
        if (oppWalkers.length && atkFocus) hint = t('attackPwHint');
        const na = Object.keys(atk).length;
        if (multi) hint = t('attackWhoHint');
        buttons = <>
          {multi && <div className="g-choices">{aliveOpps.map((q) => <button key={q} className={`btn ${defTarget === q ? 'on' : ''}`} onClick={() => onPlayer(q)}>⚔→ {pname(q)} ♥{s.players[q].life}</button>)}</div>}
          <button className="btn" onClick={() => act({ type: 'declareAttackers', attackers: [] })}>{t('noAttack')}</button>
          {na ? <button className="btn primary" onClick={() => { const r = act({ type: 'declareAttackers', attackers: Object.keys(atk), targets: atk }); if (r && !r.ok) setMsg(r.why); }}>{t('attackN', { n: na })}</button>
            : <button className="btn primary" onClick={() => {
              // "can't attack unless defending player controls ...": solo se l'avversario scelto lo permette
              const okFor = (i) => { const au = info(i)?.attackUnless; return !au || s.battlefield.some((b) => s.objects[b].controller === defTarget && R.matchesWord(s, b, au)); };
              setAtk(Object.fromEntries(can.filter(okFor).map((i) => [i, { player: defTarget }])));
            }}>{t('attackAll')}</button>}
        </>;
        break;
      }
      case 'declareBlockers':
        prompt = t('chooseBlockers');
        buttons = <button className="btn primary" onClick={() => { const r = act({ type: 'declareBlockers', blocks: blk }); if (r && !r.ok) setMsg(r.why === 'menace' ? t('menaceNeed') : r.why === 'max_one_blocker' ? t('maxOneBlockerNeed') : r.why); }}>{t('blockDone', { n: Object.keys(blk).length })}</button>;
        break;
      case 'chooseTargets':
        prompt = t('chooseTarget', { what: d.item.tokenName || nameOfCid(d.item.cid) });
        hint = nextSpec?.label;
        if (nextSpec?.optional) buttons = <button className="btn" onClick={() => addTarget(null)}>{t('noTarget')}</button>;
        break;
      case 'discard': case 'discardEffect':
        prompt = t('discardN', { n: d.n });
        buttons = <button className="btn primary" disabled={pick.length !== d.n} onClick={() => { act({ type: d.kind, iids: pick }); setPick([]); }}>{t('confirm')}</button>;
        break;
      case 'sacrifice':
        prompt = t(d.dest === 'hand' ? 'returnOwnN' : 'sacrificeN', { n: d.n });
        buttons = <button className="btn primary" disabled={pick.length !== d.n} onClick={() => { act({ type: 'sacrifice', iids: pick }); setPick([]); }}>{t('confirm')}</button>;
        break;
      case 'shock':
        prompt = t('shockQ', { c: nameOfCid(d.cid), n: d.n });
        buttons = <>
          <button className="btn" onClick={() => act({ type: 'shock', pay: false })}>{t('entersTapped')}</button>
          <button className="btn primary" onClick={() => act({ type: 'shock', pay: true })}>{t('payN', { n: d.n })}</button>
        </>;
        break;
      case 'devour':
        prompt = t('devourQ', { c: nameOfCid(d.cid), n: d.n });
        buttons = <button className="btn primary" onClick={() => { act({ type: 'devour', iids: pick }); setPick([]); }}>{t('confirm')} ({pick.length})</button>;
        break;
      case 'unleash':
        prompt = t('unleashQ', { c: nameOfCid(d.cid) });
        buttons = <>
          <button className="btn" onClick={() => act({ type: 'unleash', counter: false })}>{t('unleashNo')}</button>
          <button className="btn primary" onClick={() => act({ type: 'unleash', counter: true })}>{t('unleashYes')}</button>
        </>;
        break;
      case 'scry':
        prompt = t(d.op === 'scry' ? 'scryQ' : d.op === 'explore' ? 'exploreQ' : 'surveilQ', { n: d.iids.length });
        buttons = <button className="btn primary" onClick={() => { act({ type: 'scry', away: pick }); setPick([]); }}>{t('confirm')} ({pick.length})</button>;
        break;
      case 'search':
        prompt = t('searchQ', { n: d.n });
        buttons = <button className="btn primary" disabled={!d.upTo && pick.length < Math.min(d.n, d.options.length)} onClick={() => { act({ type: 'search', iids: pick }); setPick([]); }}>{t('confirm')} ({pick.length})</button>;
        break;
      case 'may':
        prompt = `${nameOfCid(d.cid)}: ${t('mayQ')}`;
        hint = d.text;
        buttons = <><button className="btn" onClick={() => act({ type: 'may', yes: false })}>{t('no')}</button><button className="btn primary" onClick={() => act({ type: 'may', yes: true })}>{t('yes')}</button></>;
        break;
      case 'legend':
        prompt = t('legendQ');
        break;
      case 'auraAttach':
        prompt = t('auraAttachQ', { c: nameOfCid(d.cid) });
        break;
      case 'mayCost': {
        const c = d.cost;
        const need = c.discard ? pick.length === c.discard : c.sacrifice ? pick.length === 1 : true;
        prompt = `${nameOfCid(d.cid, d.name)} · ${t('mayCostQ')} ${c.mana || ''}${c.energy ? ` ${'⚡'.repeat(c.energy)}` : ''}${c.life ? ` ${c.life}♥` : ''}${c.discard ? ` · ${t('discardN', { n: c.discard })}` : ''}${c.sacrifice ? ` · ${t('sacrificeN', { n: 1 })}` : ''}${c.sacSelf ? ` · ${t('sacrificeSelf')}` : ''}${d.otherwise?.some((e) => e.op === 'sacSelf') ? ` · ${t('orSacrifice')}` : ''}`;
        buttons = <><button className="btn" onClick={() => { setPick([]); act({ type: 'mayCost', yes: false }); }}>{t('no')}</button><button className="btn primary" disabled={!need} onClick={() => { act({ type: 'mayCost', yes: true, discard: c.discard ? pick : undefined, sacrifice: c.sacrifice ? pick[0] : undefined }); setPick([]); }}>{t('yes')}</button></>;
        break;
      }
      case 'chooseType':
        prompt = `${nameOfCid(d.cid)} · ${t('chooseTypeQ')}`;
        buttons = <>{d.options.map((w) => <button key={w} className="btn" onClick={() => act({ type: 'chooseType', value: w })}>{w}</button>)}</>;
        break;
      case 'chooseColor':
        prompt = `${nameOfCid(d.cid)} · ${t('chooseColorQ')}`;
        buttons = <>{d.options.map((c) => <button key={c} className="btn" onClick={() => act({ type: 'chooseColor', color: c })}><ManaCost cost={`{${c}}`} /></button>)}</>;
        break;
      case 'payOrElse':
        prompt = t('payOrElseQ', { c: nameOfCid(d.cid), n: d.n });
        buttons = <><button className="btn" onClick={() => act({ type: 'payOrCounter', pay: false })}>{t('dontPay')}</button><button className="btn primary" onClick={() => act({ type: 'payOrCounter', pay: true })}>{t('payN', { n: d.n })}</button></>;
        break;
      case 'payOrCounter':
        prompt = t(d.life ? 'payLifeOrCounterQ' : 'payOrCounterQ', { c: nameOfCid(d.cid), n: d.n });
        buttons = <><button className="btn" onClick={() => act({ type: 'payOrCounter', pay: false })}>{t('dontPay')}</button><button className="btn primary" onClick={() => act({ type: 'payOrCounter', pay: true })}>{d.life ? `${d.n} ♥` : t('payN', { n: d.n })}</button></>;
        break;
      case 'fabricate':
        prompt = `${nameOfCid(d.cid, d.name)} · ${t('fabricateQ', { n: d.n })}`;
        buttons = <><button className="btn" onClick={() => act({ type: 'fabricate', counters: true })}>{t('fabricateCounters', { n: d.n })}</button><button className="btn" onClick={() => act({ type: 'fabricate', counters: false })}>{t('fabricateServos', { n: d.n })}</button></>;
        break;
      case 'chooseMode':
        prompt = `${nameOfCid(d.cid, d.name)} · ${t('chooseMode')}`;
        buttons = <>{d.options.map((i) => <button key={i} className="btn" onClick={() => act({ type: 'chooseMode', mode: i })}>{d.texts?.[i] || `${i + 1}`}</button>)}</>;
        break;
      case 'manualResolve':
        prompt = `✎ ${t('manualTitle')}: ${nameOfCid(d.cid, d.name)}`;
        buttons = <button className="btn primary" onClick={() => act({ type: 'done' })}>{t('done')}</button>;
        break;
      default: break;
    }
  } else if (!waitingOpp) {
    prompt = s.stack.length ? `${t('stack')}: ${topName}` : `${t(s.active === me ? 'yourTurn' : 'oppTurn')} · ${t(`st_${s.step}`)}`;
    const can = [canLand && t('canLand'), nCast && t('nPlayable', { n: nCast }), nAct && t('nAbilities', { n: nAct })].filter(Boolean);
    hint = can.length ? can.join(' · ') : null;
    buttons = <>
      {!s.stack.length && s.active === me && s.step !== 'main2' && s.step !== 'end' && <button className="btn ghost" onClick={() => { setAuto(s.turn); act({ type: 'pass' }); }}>⏭ {t('endTurn')}</button>}
      <button className="btn primary" onClick={() => act({ type: 'pass' })}>{passLabel()}</button>
    </>;
  } else prompt = t('waiting');

  const selObj = sel && s.objects[sel]?.zone === 'battlefield' && s.objects[sel].controller === me ? s.objects[sel] : null;
  const selInfo = selObj ? info(sel) : null;
  const gyTargets = nextSpec?.zone === 'graveyard' ? s.players.flatMap((p) => p.graveyard).filter((i) => valid(nextSpec, { iid: i })) : null;

  return (
    <div className={`game arena ${multi ? 'multi' : ''}`}>
      {portraitTip && <div className="g-rotate"><span>⟲ {t('rotateTip')}</span><button className="btn tiny" onClick={goLandscape}>⛶ {t('fullscreen')}</button><button className="btn ghost tiny" onClick={() => setPortraitTip(false)}>✕</button></div>}
      <div className="g-board">
        <div className="g-top">
          <button className="btn ghost tiny" onClick={onExit}>←</button>
          <span className="g-turn">{t('turnN', { n: s.turn })} · {t(`st_${s.step}`) === `st_${s.step}` ? '' : t(`st_${s.step}`)}</span>
          <button className={`btn ghost tiny ${logOpen ? 'on' : ''}`} onClick={() => setLogOpen(!logOpen)}>📜<span className="lbl"> {t('log')}</span></button>
          <span className="g-audio">
            <button className={`btn ghost tiny ${aud.sfx ? 'on' : ''}`} title={t('sounds')} onClick={() => { audio.setSfx(!aud.sfx); setAud(audio.prefs()); }}>{aud.sfx ? '🔔' : '🔕'}</button>
            <button className={`btn ghost tiny ${audOpen ? 'on' : ''}`} title={t('audioSettings')} onClick={() => setAudOpen(!audOpen)}>⚙</button>
            {audOpen && (
              <span className="g-audio-pop">
                <label>🔊 <input type="range" min="0" max="100" value={Math.round(aud.vol * 100)} onChange={(e) => { audio.setVolume(e.target.value / 100); setAud(audio.prefs()); }} /></label>
                <label><input type="checkbox" checked={aud.sfx} onChange={(e) => { audio.setSfx(e.target.checked); setAud(audio.prefs()); }} /> {t('sounds')}</label>
              </span>
            )}
          </span>
          {!won && <button className="btn ghost tiny" onClick={() => act({ type: 'concede' })} title={t('concede')}>⚐</button>}
        </div>

        {!multi && <>
          {PlayerBar({ p: O })}
          <div className="g-hand opp">{O.hand.map((i) => <div key={i} className="g-card back mini" />)}{O.command.length > 0 && <div className="g-command">{O.command.map((i) => <React.Fragment key={i}>{Obj({ iid: i, small: true })}</React.Fragment>)}</div>}</div>
          {Field({ pid: opp })}
        </>}
        {multi && (
          <div className={`g-opps n${oppIds.length}`}>
            {oppIds.map((q) => (
              <section key={q} className={`g-seat ${s.active === q ? 'active' : ''} ${s.players[q].lost ? 'out' : ''} ${d?.kind === 'declareAttackers' && defTarget === q ? 'attacked' : ''}`}>
                {PlayerBar({ p: s.players[q] })}
                {s.players[q].command.length > 0 && <div className="g-command seat">{s.players[q].command.map((i) => <React.Fragment key={i}>{Obj({ iid: i, small: true })}</React.Fragment>)}</div>}
                {Field({ pid: q })}
              </section>
            ))}
          </div>
        )}

        <div className="g-mid">
          {s.stack.length > 0 && (
            <div className="g-stack">
              <b>{t('stack')} ↓</b>
              {[...s.stack].reverse().map((it) => (
                <button key={it.sid} className={`g-stack-item ${nextSpec && valid(nextSpec, { stack: it.sid }) ? 'pickable' : ''} ${it.controller === me ? 'mine' : 'theirs'}`} onClick={() => onStack(it.sid)}>
                  {it.kind === 'spell' ? <>{nameOf(it.iid)} <ManaCost cost={card(it.iid)?.mc} /></> : <>⟲ {it.tokenName || nameOfCid(it.cid)}</>}
                  <small>{s.players[it.controller].name}</small>
                </button>
              ))}
            </div>
          )}
          {s.combat && s.combat.attackers.length > 0 && !s.stack.length && (
            <div className="g-combat">⚔ {s.combat.attackers.map((a, i) => `${i + 1}. ${nameOf(a)}${multi && R.defenderOf(s, a) != null ? ` → ${pname(R.defenderOf(s, a))}` : ''}${s.combat.blocks[a]?.length ? ` ⛨ ${s.combat.blocks[a].map(nameOf).join(', ')}` : ''}`).join(' · ')}</div>
          )}
        </div>

        {Field({ pid: me })}
        {PlayerBar({ p: P })}
        {P.command.length > 0 && <div className="g-command mine">{P.command.map((i) => <React.Fragment key={i}>{Obj({ iid: i, small: true })}</React.Fragment>)}</div>}

        {gy != null && Strip({ ids: [...s.players[gy].graveyard].reverse(), title: `⚰ ${t('graveyard')} · ${s.players[gy].name}`, onClose: () => setGy(null) })}
        {gyTargets && Strip({ ids: gyTargets, title: t('chooseTarget', { what: pend ? nameOf(pend.iid) : '' }) })}
        {d?.kind === 'scry' && (d.op !== 'explore' || d.player === me) && Strip({ ids: d.iids, title: t(d.op === 'scry' ? 'scryQ' : d.op === 'explore' ? 'exploreQ' : 'surveilQ', { n: d.iids.length }) })}
        {topOpen && R.lookTop(s, me) && P.library[0] && Strip({ ids: [P.library[0]], title: `👁 ${t('topCard')}`, onClose: () => setTopOpen(false) })}
        {d?.kind === 'search' && Strip({ ids: d.dig || d.options.map((o) => o.iid), title: t(d.dig ? 'digQ' : 'searchQ', { n: d.n }) })}

        {d?.kind === 'manualResolve' && (
          <div className="panel g-manual-panel">
            <p className="hint">{t('manualSub')}</p>
            <p className="oracle">{(d.text || []).join('\n')}</p>
            <div className="row wrap">
              <button className="chip" onClick={() => manual('draw', { n: 1 })}>{t('m_draw')}</button>
              <button className="chip" onClick={() => manual('life', { n: 1, target: { player: me } })}>♥ +1</button>
              <button className="chip" onClick={() => manual('life', { n: -1, target: { player: me } })}>♥ −1</button>
              {aliveOpps.map((q) => <button key={q} className="chip" onClick={() => manual('life', { n: -1, target: { player: q } })}>♥ {pname(q)} −1</button>)}
              <button className="chip" onClick={() => manual('token', { p: 1, t: 1 })}>{t('m_token')}</button>
              <button className="chip" onClick={() => manual('mill', { n: 1 })}>{t('m_mill')}</button>
              <button className="chip" onClick={() => manual('shuffle', {})}>{t('m_shuffle')}</button>
              {['W', 'U', 'B', 'R', 'G', 'C'].map((c) => <button key={c} className="chip" onClick={() => manual('mana', { color: c })}>+<ManaCost cost={`{${c}}`} /></button>)}
            </div>
            <p className="hint">{t('manualTapHint')}</p>
          </div>
        )}
      </div>

      {Rail({})}

      {logOpen && (
        <div className="g-log-drawer" ref={logRef}>
          {s.log.slice(-120).map((e, i) => { const v = fmtLog(e); return v ? <div key={i} className={`lg ${e.type}`}>{v}</div> : null; })}
        </div>
      )}

      {selObj && !pend && (
        <div className="g-sheet" onClick={(e) => e.target === e.currentTarget && setSel(null)}>
          <div className="panel g-tools">
            <div className="row between"><b>{nameOf(sel)}</b><span className="row"><button className="chip" onClick={() => setZoom({ iid: sel, right: true, pinned: true })}>ⓘ</button><button className="chip" onClick={() => setSel(null)}>✕</button></span></div>
            {legal.some((a) => a.type === 'unmorph' && a.iid === sel) && <button className="btn primary" onClick={() => { act({ type: 'unmorph', iid: sel }); setSel(null); }}>{t('unmorphIt')} <ManaCost cost={info(sel)?.morph?.cost} /></button>}
            {selInfo.mayStayTapped && selObj.controller === me && <label className="row"><input type="checkbox" checked={!!selObj.keepTapped} onChange={(e) => act({ type: 'keepTapped', iid: sel, on: e.target.checked })} /> {t('keepTapped')}</label>}
            {selInfo.abilities.length > 0 && <div className="g-abilities">
              <small className="muted">{t('abilities')}</small>
              {selInfo.abilities.map((ab, idx) => {
                const ok = R.canActivate(s, me, sel, idx);
                return (
                  <button key={idx} className={`g-ability ${ok ? '' : 'off'} ${ab.effects || ab.mana ? '' : 'guided'}`} disabled={!ok} onClick={() => startActivate(sel, idx)}>
                    <span className="g-ab-cost">{ab.loyalty ? <b className="loy">{ab.cost.loyalty > 0 ? `+${ab.cost.loyalty}` : ab.cost.loyalty}</b> : <ManaCost cost={ab.cost.mana} />}{ab.cost.tap && <span className="tapsym">↷</span>}</span>
                    <span className="g-ab-text">{ab.text.replace(/^[^:]+:\s*/, '')}</span>
                    {!(ab.effects || ab.mana) && <span className="g-manual inline">✎</span>}
                  </button>
                );
              })}
            </div>}
            {(selInfo.manual.length > 0) && <p className="oracle small">✎ {selInfo.manual.join(' · ')}</p>}
            <details className="g-manual-tools">
              <summary>{t('manualTools')}</summary>
              <div className="row wrap">
                <button className="chip" onClick={() => manual('ability', { target: { iid: sel }, tap: !selObj.tapped && /\{T\}/.test(card(sel)?.ot || '') })}>{t('m_ability')}</button>
                <button className="chip" onClick={() => manual('tap', { target: { iid: sel } })}>{t('m_tap')}</button>
                <button className="chip" onClick={() => manual('counter+', { target: { iid: sel } })}>+1/+1</button>
                <button className="chip" onClick={() => manual('counter-', { target: { iid: sel } })}>−1/−1</button>
                {R.is(s, sel, 'Planeswalker') && <><button className="chip" onClick={() => manual('loyalty+', { target: { iid: sel } })}>⟡+1</button><button className="chip" onClick={() => manual('loyalty-', { target: { iid: sel } })}>⟡−1</button></>}
                <button className="chip" onClick={() => { manual('destroy', { target: { iid: sel } }); setSel(null); }}>{t('m_destroy')}</button>
                <button className="chip" onClick={() => { manual('exile', { target: { iid: sel } }); setSel(null); }}>{t('m_exile')}</button>
                <button className="chip" onClick={() => { manual('bounce', { target: { iid: sel } }); setSel(null); }}>{t('m_bounce')}</button>
              </div>
            </details>
          </div>
        </div>
      )}

      {zoom && Zoom({ iid: zoom.iid, right: zoom.right, pinned: zoom.pinned })}

      <div className="g-dock">
        <div className="g-bar">
          <div className="g-prompt">
            <div>{prompt}{msg && <span className="err"> · {msg}</span>}</div>
            {hint && <small className="g-hint">{hint}</small>}
          </div>
          <div className="g-buttons">{buttons}</div>
        </div>
        <div className="g-hand mine">
          {P.command.length > 0 && <div className="g-cmdslot">{P.command.map((i) => <React.Fragment key={i}>{Obj({ iid: i })}</React.Fragment>)}</div>}
          {[...P.hand, ...P.exile.filter((i) => R.playableFromExile(s, me, i))].map((i) => <React.Fragment key={i}>{Obj({ iid: i })}</React.Fragment>)}
        </div>
      </div>
    </div>
  );
}
