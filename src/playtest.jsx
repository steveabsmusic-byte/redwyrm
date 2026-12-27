// Playtest in solitario a tavolo libero: campo a schermo intero con le carte che si trascinano dove vuoi,
// mano in basso, pile (grimorio, cimitero, esilio, comando) in basso a destra, comandi del grimorio,
// segnalini, pedine, dadi, annulla, registro e scorciatoie da tastiera. Logica pura in lib/playtest.js.
import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as P from './lib/playtest.js';
import { isLand } from './lib/deckstats.js';
import { ManaCost } from './components.jsx';
import { Match } from './play.jsx';
import { Rules } from './engine/game.js';
import { cardImg } from './lib/art.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const SIZE_KEY = 'rw.ptSize';
const readSize = () => { try { const v = Number(localStorage.getItem(SIZE_KEY)); return v >= 56 && v <= 150 ? v : 92; } catch { return 92; } };
const DICE = [4, 6, 8, 10, 12, 20];
// "rivela finché": tipi tra cui scegliere (frasi tipiche delle carte)
const REVEAL = {
  land: (k) => /\bLand\b/.test(k?.tl || ''),
  nonland: (k) => !/\bLand\b/.test((k?.tl || '').split(' // ')[0]),
  creature: (k) => /\bCreature\b/.test(k?.tl || ''),
  instantSorcery: (k) => /\b(Instant|Sorcery)\b/.test(k?.tl || ''),
  artifact: (k) => /\bArtifact\b/.test(k?.tl || ''),
  enchantment: (k) => /\bEnchantment\b/.test(k?.tl || ''),
};
// destinazioni possibili per le carte guardate, a seconda del comando
const LOOK_DEST = {
  scry: ['top', 'bottom'],
  surveil: ['top', 'graveyard'],
  look: ['top', 'bottom', 'hand', 'graveyard', 'exile', 'battlefield'],
  reveal: ['hand', 'battlefield', 'bottomRandom', 'graveyard', 'exile'],
};

export function PlaytestView({ engine, deck, ltext, t, onBack, onOpen }) {
  const [opts, setOpts] = useState(() => ({ multiplayer: P.defaultMultiplayer(deck.format), onThePlay: true }));
  const [g, setG] = useState(() => P.newGame(deck, opts));
  const [, force] = useReducer((x) => x + 1, 0);
  const [arena, setArena] = useState(false);
  const [arenaN, setArenaN] = useState(() => (P.defaultMultiplayer(deck.format) ? 4 : 2));
  const R = useMemo(() => new Rules(engine), [engine]);
  const [sim, setSim] = useState(null);
  const [bottomSel, setBottomSel] = useState([]);
  const [sel, setSel] = useState([]); // carte selezionate (più carte: Maiusc/Ctrl o pressione lunga)
  const [menu, setMenu] = useState(null); // { key, x, y } menu della carta
  const [pop, setPop] = useState(null); // 'library' | 'dice' | 'token' | 'more' | 'log' | 'help'
  const [browser, setBrowser] = useState(null); // zona da sfogliare
  const [toast, setToast] = useState('');
  const [size, setSize] = useState(readSize);
  const [nLib, setNLib] = useState(1); // N dei comandi del grimorio
  const [named, setNamed] = useState('');
  const [tok, setTok] = useState({ name: '', p: '1', t: '1', n: 1 });
  const [look, setLook] = useState({ dest: {}, order: [] });
  const [filter, setFilter] = useState('');
  const bfRef = useRef(null);
  const hover = useRef(null);
  const drag = useRef(null);
  const toastT = useRef(null);

  const card = (c) => (c?.id ? engine.byId.get(c.id) : null);
  const name = (c) => (c?.token && !c.id ? c.name || t('ptToken') : ltext?.[c?.id]?.[0] || card(c)?.n || '?');
  const nameOfId = (id) => (id ? ltext?.[id]?.[0] || engine.byId.get(id)?.n || '?' : t('ptToken'));
  const landOf = (c) => isLand(card(c));
  const say = (m) => { setToast(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), 2600); };
  /** Ogni azione salva prima lo stato, così "Annulla" torna indietro di un passo. */
  const act = (fn) => { P.checkpoint(g); fn(g); force(); };
  const restart = (o = opts) => { setG(P.newGame(deck, o)); setSel([]); setMenu(null); setBottomSel([]); setPop(null); setBrowser(null); };
  const setCardSize = (v) => { setSize(v); try { localStorage.setItem(SIZE_KEY, String(v)); } catch {} };
  const isCommander = (c) => deck.commander.includes(c?.id);
  const targets = (key) => (key && sel.includes(key) ? sel : key ? [key] : sel);
  const close = () => { setMenu(null); setPop(null); };

  // ------------------------------------------------------------- comandi sulle carte (menu, tastiera, selezione multipla)
  const doMove = (keys, zone) => act((x) => { for (const k of keys) {
    const z = P.zoneOf(x, k);
    if (z === 'command' && zone === 'battlefield') P.castCommander(x, k);
    else P.move(x, k, zone, zone === 'battlefield' ? { land: landOf(P.find(x, k)) } : undefined);
  } });
  const doTap = (keys) => act((x) => { for (const k of keys) P.toggleTap(x, k); });
  const doFace = (keys) => act((x) => { for (const k of keys) P.toggleFace(x, k); });
  const doCounter = (keys, kind, d) => act((x) => { for (const k of keys) P.addCounter(x, k, kind, d); });
  const doUndo = () => { if (P.undo(g)) { setSel([]); setMenu(null); force(); } else say(t('ptNothingUndo')); };
  const playFromHand = (k) => {
    const r = P.play(g, engine, k);
    if (!r.ok && r.why === 'land_played') say(t('landPlayed'));
    force();
  };
  const play = (k) => { P.checkpoint(g); playFromHand(k); };

  // ------------------------------------------------------------- tastiera (come i tavoli virtuali: T, F, G, H, E, S, C, I, ?)
  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || g.phase !== 'play') return;
      const ks = sel.length ? sel : hover.current ? [hover.current] : [];
      const onBf = ks.filter((k) => P.zoneOf(g, k) === 'battlefield');
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') { setSel([]); close(); setBrowser(null); return; }
      if (e.key === '?') { setPop(pop === 'help' ? null : 'help'); return; }
      if (k === 'd') { act((x) => P.drawN(x, 1)); return; }
      if (k === 'u') { act(P.untapAll); return; }
      if (!ks.length) return;
      if (k === 't' && onBf.length) doTap(onBf);
      else if (k === 'f' && onBf.length) doFace(onBf);
      else if (k === 'g') doMove(ks, 'graveyard');
      else if (k === 'h') doMove(ks, 'hand');
      else if (k === 'e') doMove(ks, 'exile');
      else if (k === 's') doMove(ks, 'shuffleIn');
      else if (k === 'c' && onBf.length) doCounter(onBf, '+1/+1', 1);
      else if (k === 'i') { const c = P.find(g, ks[0]); if (card(c)) onOpen(card(c)); }
      else return;
      e.preventDefault(); setMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------- trascinamento (mouse e dita)
  const onDown = (e, c, zone) => {
    if (e.button > 0) return;
    e.stopPropagation();
    setMenu(null);
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    drag.current = { key: c.key, zone, el, sx: e.clientX, sy: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, moved: false, multi: e.shiftKey || e.ctrlKey || e.metaKey,
      long: setTimeout(() => { if (drag.current && !drag.current.moved && g.phase === 'play') { drag.current.longDone = true; toggleSel(c.key); } }, 480) };
    const move = (ev) => {
      const d = drag.current; if (!d) return;
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 7) return;
      if (!d.moved) { d.moved = true; clearTimeout(d.long); setMenu(null); d.el.classList.add('dragging'); }
      d.el.style.transform = `translate(${dx}px, ${dy}px)${d.el.classList.contains('tapped') ? ' rotate(90deg)' : ''}`;
      ev.preventDefault();
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      const d = drag.current; drag.current = null;
      if (!d) return;
      clearTimeout(d.long);
      d.el.classList.remove('dragging'); d.el.style.transform = '';
      if (d.longDone) return;
      if (!d.moved || g.phase !== 'play') { if (!d.moved) onClick(ev, c, zone, d.multi); return; }
      d.el.style.visibility = 'hidden';
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-zone]');
      d.el.style.visibility = '';
      const to = hit?.dataset.zone;
      if (!to) return;
      const keys = sel.includes(c.key) ? sel : [c.key];
      if (to === 'battlefield') {
        const b = bfRef.current.getBoundingClientRect();
        const x = ((ev.clientX - d.offX - b.left) / b.width) * 100, y = ((ev.clientY - d.offY - b.top) / b.height) * 100;
        const base = P.find(g, c.key);
        const dx = base?.x != null ? x - base.x : 0, dy = base?.y != null ? y - base.y : 0;
        act((s) => keys.forEach((k, i) => {
          const o = P.find(s, k); if (!o) return;
          const from = P.zoneOf(s, k);
          if (from === 'battlefield') P.setPos(s, k, (o.x ?? x) + (k === c.key ? x - (o.x ?? x) : dx), (o.y ?? y) + (k === c.key ? y - (o.y ?? y) : dy));
          else {
            if (from === 'command') { s.commanderCasts[o.id] = (s.commanderCasts[o.id] || 0) + 1; }
            if (from === 'hand' && landOf(o)) s.landPlayed = true;
            P.move(s, k, 'battlefield', { x: x + i * 3, y: y + i * 3 });
          }
        }));
      } else {
        const zone2 = to === 'library' ? 'libraryTop' : to;
        if (keys.every((k) => P.zoneOf(g, k) === zone2)) return;
        doMove(keys, zone2);
        setSel([]);
      }
    };
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const toggleSel = (k) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const onClick = (e, c, zone, multi) => {
    if (g.phase === 'bottom' && zone === 'hand') { setBottomSel((s) => (s.includes(c.key) ? s.filter((x) => x !== c.key) : s.length < g.toBottom ? [...s, c.key] : s)); return; }
    if (g.phase !== 'play') return;
    if (multi) { toggleSel(c.key); return; }
    setSel([]);
    setPop(null);
    setMenu({ key: c.key, x: e.clientX, y: e.clientY });
  };

  // ------------------------------------------------------------- carte
  const Face = (c, zone) => {
    const k = card(c);
    if (c.faceDown || zone === 'library') return <div className="ptx-cardback"><span>🐉</span></div>;
    if (c.token && !c.id) return <div className="ptx-tokenface"><b>{c.name || t('ptToken')}</b>{c.p != null && <span className="ptx-pt">{c.p}/{c.t}</span>}</div>;
    const src = k ? cardImg(k, size > 110 ? 'n' : 'n') : null;
    return src ? <img src={src} alt={k.n} loading="lazy" draggable={false} /> : <span className="pt-text">{name(c)}<ManaCost cost={k?.mc} /></span>;
  };
  const Counters = (c) => {
    const ks = Object.entries(c.counters || {});
    const k = card(c);
    const p0 = Number(c.p ?? k?.p), t0 = Number(c.t ?? k?.t);
    const d = (c.counters?.['+1/+1'] || 0) - (c.counters?.['-1/-1'] || 0);
    return (
      <>
        {ks.length > 0 && <div className="ptx-ctrs">{ks.map(([kind, n]) => <span key={kind} className="ptx-ctr">{kind} ×{n}</span>)}</div>}
        {d !== 0 && Number.isFinite(p0) && Number.isFinite(t0) && !c.faceDown && <span className="ptx-ptbox">{p0 + d}/{t0 + d}</span>}
        {c.token && <span className="ptx-tokmark">{t('ptToken')}</span>}
      </>
    );
  };
  const CardEl = (c, zone, style) => (
    <div
      key={c.key}
      className={`ptx-card ${c.tapped ? 'tapped' : ''} ${sel.includes(c.key) ? 'sel' : ''} ${menu?.key === c.key ? 'open' : ''} ${bottomSel.includes(c.key) ? 'picked' : ''}`}
      style={style}
      onPointerDown={(e) => onDown(e, c, zone)}
      onPointerEnter={() => { hover.current = c.key; }}
      onPointerLeave={() => { if (hover.current === c.key) hover.current = null; }}
      onContextMenu={(e) => { e.preventDefault(); if (g.phase === 'play') setMenu({ key: c.key, x: e.clientX, y: e.clientY }); }}
      title={c.faceDown ? '' : name(c)}
    >
      {Face(c, zone)}
      {zone === 'battlefield' && Counters(c)}
    </div>
  );

  // ------------------------------------------------------------- menu della carta
  const CardMenu = () => {
    const c = menu && P.find(g, menu.key);
    if (!c) return null;
    const zone = P.zoneOf(g, c.key);
    const k = card(c);
    const it = (label, fn, key) => <button className="ptx-mi" onClick={() => { fn(); setMenu(null); }}><span>{label}</span>{key && <kbd>{key}</kbd>}</button>;
    const ks = [c.key];
    const W = 250, H = 460;
    const left = Math.min(menu.x, window.innerWidth - W - 8), top = Math.max(8, Math.min(menu.y, window.innerHeight - H - 8));
    return (
      <div className="ptx-menu" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="ptx-mhead">{c.faceDown ? t('ptFaceDownCard') : name(c)}</div>
        {zone === 'hand' && it(isLand(k) ? t('playCard') : t('cast'), () => play(c.key))}
        {zone === 'command' && it(`${t('cast')} (+${P.commanderTax(g, c.id)} ${t('tax')})`, () => doMove(ks, 'battlefield'))}
        {zone === 'battlefield' && it(c.tapped ? t('ptUntap') : t('ptTapIt'), () => doTap(ks), 'T')}
        {zone === 'battlefield' && it(c.faceDown ? t('ptFaceUp') : t('ptFaceDown'), () => doFace(ks), 'F')}
        {zone === 'battlefield' && it(`${t('ptAddCounter')} +1/+1`, () => doCounter(ks, '+1/+1', 1), 'C')}
        {zone === 'battlefield' && (c.counters?.['+1/+1'] || 0) > 0 && it(`${t('ptRemoveCounter')} +1/+1`, () => doCounter(ks, '+1/+1', -1))}
        {zone === 'battlefield' && it(`${t('ptAddCounter')} -1/-1`, () => doCounter(ks, '-1/-1', 1))}
        {zone === 'battlefield' && Object.keys(c.counters || {}).filter((x) => x !== '+1/+1').map((kind) => <React.Fragment key={kind}>{it(`${t('ptRemoveCounter')} ${kind}`, () => doCounter(ks, kind, -1))}</React.Fragment>)}
        {zone === 'battlefield' && (
          <form className="ptx-mrow" onSubmit={(e) => { e.preventDefault(); const v = named.trim().toLowerCase(); if (v) { doCounter(ks, v, 1); setNamed(''); setMenu(null); } }}>
            <input value={named} onChange={(e) => setNamed(e.target.value)} placeholder={t('ptNamedCounter')} maxLength={20} />
            <button className="chip">＋</button>
          </form>
        )}
        {zone === 'battlefield' && c.id && it(t('ptCopyToken'), () => act((x) => P.createToken(x, { id: c.id }, { x: (c.x ?? 0) + 4, y: (c.y ?? 0) + 4 })))}
        {zone !== 'battlefield' && zone !== 'command' && zone !== 'hand' && it(t('ptToBattlefield'), () => doMove(ks, 'battlefield'))}
        {zone === 'hand' && it(t('ptToBattlefieldFree'), () => doMove(ks, 'battlefield'))}
        {zone !== 'hand' && it(t('toHand'), () => doMove(ks, 'hand'), 'H')}
        {zone !== 'graveyard' && it(t('toGraveyard'), () => doMove(ks, 'graveyard'), 'G')}
        {zone !== 'exile' && it(t('toExile'), () => doMove(ks, 'exile'), 'E')}
        {it(t('ptToTop'), () => doMove(ks, 'libraryTop'))}
        {it(t('toBottom'), () => doMove(ks, 'libraryBottom'))}
        {it(t('ptShuffleIn'), () => doMove(ks, 'shuffleIn'), 'S')}
        {isCommander(c) && zone !== 'command' && it(t('toCommand'), () => doMove(ks, 'command'))}
        {k && it(t('ptInspect'), () => onOpen(k), 'I')}
      </div>
    );
  };

  // ------------------------------------------------------------- comandi del grimorio
  const LibraryMenu = () => {
    const n = nLib;
    const it = (label, fn) => <button className="ptx-mi" onClick={() => { fn(); setPop(null); }}><span>{label}</span></button>;
    return (
      <div className="ptx-pop right-bottom" onPointerDown={(e) => e.stopPropagation()}>
        <div className="ptx-mhead">{t('library')} · {g.library.length}</div>
        <div className="ptx-mrow"><span>N</span><button className="qty" onClick={() => setNLib(Math.max(1, n - 1))}>−</button><b>{n}</b><button className="qty" onClick={() => setNLib(Math.min(20, n + 1))}>＋</button></div>
        {it(`${t('ptDrawN')} ${n}`, () => act((x) => P.drawN(x, n)))}
        {it(`${t('ptScry')} ${n}`, () => { act((x) => P.look(x, n, 'scry')); setLook({ dest: {}, order: [] }); })}
        {it(`${t('ptSurveil')} ${n}`, () => { act((x) => P.look(x, n, 'surveil')); setLook({ dest: {}, order: [] }); })}
        {it(`${t('ptLookTop')} ${n}`, () => { act((x) => P.look(x, n, 'look')); setLook({ dest: {}, order: [] }); })}
        {it(`${t('ptMill')} ${n}`, () => act((x) => P.mill(x, n)))}
        {it(`${t('ptExileTop')} ${n}`, () => act((x) => P.exileTop(x, n)))}
        <div className="ptx-mhead sub">{t('ptRevealUntil')}</div>
        <div className="ptx-chips">{Object.keys(REVEAL).map((r) => <button key={r} className="chip" onClick={() => { act((x) => P.revealUntil(x, (c) => REVEAL[r](card(c)))); setLook({ dest: {}, order: [] }); setPop(null); }}>{t(`ptR_${r}`)}</button>)}</div>
        {it(t('ptSearch'), () => { setBrowser('library'); setFilter(''); })}
        {it(t('ptShuffle'), () => { act(P.shuffleLibrary); say(t('ptShuffled')); })}
      </div>
    );
  };
  const DiceMenu = () => (
    <div className="ptx-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ptx-mhead">{t('ptDice')}</div>
      <div className="ptx-chips">
        {DICE.map((d) => <button key={d} className="chip" onClick={() => { const v = P.roll(g, d); force(); say(t('ptRolled', { sides: d, value: v })); }}>d{d}</button>)}
        <button className="chip" onClick={() => { const v = P.roll(g, 2); force(); say(v === 1 ? t('ptHeads') : t('ptTails')); }}>🪙 {t('ptCoin')}</button>
      </div>
    </div>
  );
  const TokenMenu = () => (
    <form className="ptx-pop" onPointerDown={(e) => e.stopPropagation()} onSubmit={(e) => {
      e.preventDefault();
      const p = tok.p === '' ? null : tok.p, tt = tok.t === '' ? null : tok.t;
      act((x) => { for (let i = 0; i < Math.max(1, Math.min(20, tok.n)); i++) P.createToken(x, { name: tok.name.trim(), p, t: tt }); });
      setPop(null);
    }}>
      <div className="ptx-mhead">{t('ptNewToken')}</div>
      <input value={tok.name} onChange={(e) => setTok({ ...tok, name: e.target.value })} placeholder={t('ptTokenName')} maxLength={30} />
      <div className="ptx-mrow">
        <input className="ptx-num" value={tok.p} onChange={(e) => setTok({ ...tok, p: e.target.value.replace(/[^\d*X+-]/g, '').slice(0, 3) })} aria-label="P" />/
        <input className="ptx-num" value={tok.t} onChange={(e) => setTok({ ...tok, t: e.target.value.replace(/[^\d*X+-]/g, '').slice(0, 3) })} aria-label="T" />
        <span>×</span>
        <button type="button" className="qty" onClick={() => setTok({ ...tok, n: Math.max(1, tok.n - 1) })}>−</button><b>{tok.n}</b>
        <button type="button" className="qty" onClick={() => setTok({ ...tok, n: Math.min(20, tok.n + 1) })}>＋</button>
      </div>
      <button className="btn primary">{t('ptCreate')}</button>
    </form>
  );

  // ------------------------------------------------------------- carte guardate (scruta, sorveglia, guarda, rivela finché)
  const LookPanel = () => {
    const kind = g.lookKind || 'look';
    const dests = LOOK_DEST[kind];
    const def = kind === 'reveal' ? 'bottomRandom' : 'top';
    const order = [...look.order.filter((k) => g.revealed.some((c) => c.key === k)), ...g.revealed.map((c) => c.key).filter((k) => !look.order.includes(k))];
    const shift = (k, d) => { const o = [...order]; const i = o.indexOf(k); const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setLook({ ...look, order: o }); };
    return (
      <div className="ptx-look" onPointerDown={(e) => e.stopPropagation()}>
        <div className="ptx-mhead">{t(`ptK_${kind}`)} · {g.revealed.length}</div>
        <p className="hint">{t(kind === 'reveal' ? 'ptRevealHint' : 'ptLookHint')}</p>
        <div className="ptx-lookrow">
          {order.map((k, i) => {
            const c = g.revealed.find((x) => x.key === k);
            const d = look.dest[k] || def;
            return (
              <div key={k} className="ptx-lookcard">
                <button className="ptx-card static" onClick={() => card(c) && onOpen(card(c))}>{Face(c, 'revealed')}</button>
                {kind !== 'reveal' && d === 'top' && <div className="ptx-chips"><button className="chip" disabled={i === 0} onClick={() => shift(k, -1)}>←</button><button className="chip" disabled={i === order.length - 1} onClick={() => shift(k, 1)}>→</button></div>}
                <div className="ptx-chips col">{dests.map((x) => <button key={x} className={`chip ${d === x ? 'on' : ''}`} onClick={() => setLook({ ...look, dest: { ...look.dest, [k]: x } })}>{t(`ptD_${x}`)}</button>)}</div>
              </div>
            );
          })}
        </div>
        <button className="btn primary" onClick={() => { act((x) => P.resolveLook(x, Object.fromEntries(order.map((k) => [k, look.dest[k] || def])), order, landOf)); setLook({ dest: {}, order: [] }); }}>{t('confirm')}</button>
      </div>
    );
  };

  // ------------------------------------------------------------- sfoglia una zona (cerca nel grimorio, cimitero, esilio, comando)
  const Browser = () => {
    const z = browser;
    const list = (g[z] || []).filter((c) => !filter || name(c).toLowerCase().includes(filter.toLowerCase()) || (card(c)?.tl || '').toLowerCase().includes(filter.toLowerCase()));
    const [pick, setPick] = [menu?.browserKey, (k) => setMenu(k ? { browserKey: k } : null)];
    const zones = z === 'library' ? ['hand', 'battlefield', 'libraryTop', 'graveyard', 'exile'] : ['battlefield', 'hand', 'libraryTop', 'libraryBottom', 'graveyard', 'exile', 'shuffleIn', 'command'].filter((x) => x !== z);
    return (
      <div className="ptx-browser" onPointerDown={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>{t(z === 'command' ? 'commandZone' : z)} · {g[z].length}</b>
          <button className="chip" onClick={() => { setBrowser(null); setMenu(null); }}>✕</button>
        </div>
        {z === 'library' && <p className="hint">{t('ptSearchHint')}</p>}
        <input className="ptx-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('ptFilter')} />
        <div className="ptx-grid">
          {list.map((c) => (
            <div key={c.key} className={`ptx-gcard ${pick === c.key ? 'on' : ''}`}>
              <button className="ptx-card static" onClick={() => setPick(pick === c.key ? null : c.key)}>{Face(c, 'revealed')}</button>
              {pick === c.key && (
                <div className="ptx-chips col">
                  {zones.filter((x) => x !== 'command' || isCommander(c)).map((x) => <button key={x} className="chip" onClick={() => {
                    if (z === 'library') act((s) => P.tutor(s, c.key, x, { isLandFn: landOf }));
                    else doMove([c.key], x);
                    setPick(null);
                    if (z === 'library') { setBrowser(null); say(x === 'libraryTop' ? t('ptTutorTop') : t('ptShuffled')); }
                  }}>{t(`ptZ_${x}`)}</button>)}
                  {card(c) && <button className="chip" onClick={() => onOpen(card(c))}>{t('ptInspect')}</button>}
                </div>
              )}
            </div>
          ))}
          {!list.length && <span className="hint">—</span>}
        </div>
      </div>
    );
  };

  // ------------------------------------------------------------- registro
  const zoneWord = (z) => t(`ptZ_${z}`);
  const evText = (e) => {
    const d = { ...e, card: e.id ? nameOfId(e.id) : '—', from: zoneWord(e.from), to: zoneWord(e.to), name: e.name || nameOfId(e.id) };
    if (e.type === 'coin') d.value = e.value === 1 ? t('ptHeads') : t('ptTails');
    const v = t(`ptE_${e.type}`, d);
    return v === `ptE_${e.type}` ? e.type : v;
  };

  if (arena) {
    const d = { cards: deck.cards, commander: deck.commander };
    const np = Math.max(2, Math.min(4, arena === true ? 2 : arena));
    return <Match R={R} engine={engine} ltext={ltext} t={t} onOpen={onOpen} onExit={() => setArena(false)}
      game={{ mode: 'bot', format: deck.format, decks: Array(np).fill(d), names: [t('youLabel'), ...Array.from({ length: np - 1 }, (_, k) => (np > 2 ? `Bot ${k + 1}` : `Bot · ${deck.name}`))] }} />;
  }

  const cmdCard = engine.byId.get(deck.commander[0]);
  const art = cmdCard ? cardImg(cmdCard, 'a') : null;
  const mana = P.manaAvailable(g, engine);
  const top = (z) => g[z][g[z].length - 1];
  const Pile = (z, label) => {
    const c = z === 'library' ? g.library[0] : z === 'command' ? g.command[0] : top(z);
    return (
      <div className={`ptx-pile ${z}`} data-zone={z} onClick={() => { if (z === 'library') setPop(pop === 'library' ? null : 'library'); else if (z !== 'command' && g[z].length) { setBrowser(z); setFilter(''); setMenu(null); } }}>
        {c ? (z === 'command' ? CardEl(c, 'command') : <div className="ptx-card static">{Face(c, z)}</div>) : <div className="ptx-slot" />}
        <span className="ptx-plabel">{label} <b>{g[z].length}</b></span>
      </div>
    );
  };
  const tool = (icon, label, fn, on, key) => <button className={`ptx-tool ${on ? 'on' : ''}`} title={key ? `${label} (${key})` : label} aria-label={label} onClick={(e) => { e.stopPropagation(); fn(); }}><span>{icon}</span><small>{label}</small></button>;

  return (
    <div className="ptx" style={{ '--card': `${size}px`, ...(art ? { '--art': `url("${art}")` } : {}) }} onPointerDown={() => { setMenu(null); if (pop && pop !== 'log' && pop !== 'help') setPop(null); }}>
      <header className="ptx-top" onPointerDown={(e) => e.stopPropagation()}>
        <button className="ptx-back" onClick={onBack}>← {t('back')}</button>
        <span className="ptx-turn">{t('turn')} <b>{g.turn}</b></span>
        <div className="ptx-tools">
          {tool('⇣', t('ptDraw'), () => act((x) => P.drawN(x, 1)), false, 'D')}
          {tool('↻', t('ptUntapAll'), () => act(P.untapAll), false, 'U')}
          {tool('📚', t('library'), () => setPop(pop === 'library' ? null : 'library'), pop === 'library')}
          {tool('✦', t('ptToken'), () => setPop(pop === 'token' ? null : 'token'), pop === 'token')}
          {tool('🎲', t('ptDice'), () => setPop(pop === 'dice' ? null : 'dice'), pop === 'dice')}
          {tool('↶', t('ptUndo'), doUndo, false, 'Ctrl+Z')}
          {tool('☰', t('ptLog'), () => setPop(pop === 'log' ? null : 'log'), pop === 'log')}
          {tool('?', t('ptKeys'), () => setPop(pop === 'help' ? null : 'help'), pop === 'help', '?')}
          {tool('⋯', t('ptMore'), () => setPop(pop === 'more' ? null : 'more'), pop === 'more')}
        </div>
        <div className="ptx-right">
          <span className="ptx-badge mana" title={t('manaAvail')}>◈ {mana.total}</span>
          <span className="ptx-badge poison" title={t('ptPoison')}><button onClick={() => act((x) => { x.poison = Math.max(0, x.poison - 1); })}>−</button>☠ {g.poison}<button onClick={() => act((x) => { x.poison++; })}>＋</button></span>
          <span className="ptx-badge life" title={t('life')}><button onClick={() => act((x) => { x.life--; })}>−</button>♡ {g.life}<button onClick={() => act((x) => { x.life++; })}>＋</button></span>
          <button className="ptx-pass" title={t('nextTurn')} disabled={g.phase !== 'play'} onClick={() => act(P.startTurn)}><span className="lbl">{t('nextTurn')} </span>▶</button>
        </div>
      </header>

      <aside className="ptx-size" onPointerDown={(e) => e.stopPropagation()} title={t('ptCardSize')}>
        <span>▣</span>
        <input type="range" min="56" max="150" value={size} onChange={(e) => setCardSize(Number(e.target.value))} aria-label={t('ptCardSize')} />
        <span>▪</span>
      </aside>

      <main className="ptx-bf" data-zone="battlefield" ref={bfRef}>
        {g.battlefield.map((c) => CardEl(c, 'battlefield', { left: `${c.x ?? 2}%`, top: `${c.y ?? 6}%` }))}
        {!g.battlefield.length && g.phase === 'play' && <p className="ptx-empty">{t('ptDragHint')}</p>}
      </main>

      <footer className="ptx-bottom">
        <div className="ptx-hand" data-zone="hand">
          <span className="ptx-badge hand">✋ {t('hand')} {g.hand.length}</span>
          <div className="ptx-handrow">{g.hand.map((c) => CardEl(c, 'hand'))}</div>
        </div>
        <div className="ptx-piles">
          {Pile('library', t('library'))}
          {Pile('graveyard', t('graveyard'))}
          {Pile('exile', t('exile'))}
          {deck.commander.length > 0 && Pile('command', t('ptCmd'))}
        </div>
      </footer>

      {sel.length > 0 && (
        <div className="ptx-selpill" onPointerDown={(e) => e.stopPropagation()}>
          <b>{t('ptSelected', { n: sel.length })}</b>
          {sel.some((k) => P.zoneOf(g, k) === 'battlefield') && <button className="chip" onClick={() => doTap(sel.filter((k) => P.zoneOf(g, k) === 'battlefield'))}>T</button>}
          <button className="chip" onClick={() => { doMove(sel, 'graveyard'); setSel([]); }}>{t('ptZ_graveyard')}</button>
          <button className="chip" onClick={() => { doMove(sel, 'exile'); setSel([]); }}>{t('ptZ_exile')}</button>
          <button className="chip" onClick={() => { doMove(sel, 'hand'); setSel([]); }}>{t('ptZ_hand')}</button>
          <button className="chip" onClick={() => setSel([])}>✕</button>
        </div>
      )}

      {menu?.key && CardMenu()}
      {pop === 'library' && LibraryMenu()}
      {pop === 'dice' && DiceMenu()}
      {pop === 'token' && TokenMenu()}
      {pop === 'log' && (
        <div className="ptx-drawer" onPointerDown={(e) => e.stopPropagation()}>
          <div className="row between"><b>{t('ptLog')}</b><button className="chip" onClick={() => setPop(null)}>✕</button></div>
          <ol>{[...(g.events || [])].reverse().slice(0, 150).map((e, i) => <li key={i}><span className="hint">{t('turn')} {e.turn}</span> {evText(e)}</li>)}</ol>
        </div>
      )}
      {pop === 'help' && (
        <div className="ptx-drawer" onPointerDown={(e) => e.stopPropagation()}>
          <div className="row between"><b>{t('ptKeys')}</b><button className="chip" onClick={() => setPop(null)}>✕</button></div>
          <dl className="ptx-keys">
            {[['T', 'ptTapIt'], ['F', 'ptFaceDown'], ['G', 'toGraveyard'], ['H', 'toHand'], ['E', 'toExile'], ['S', 'ptShuffleIn'], ['C', 'ptAddCounter'], ['I', 'ptInspect'], ['D', 'ptDraw'], ['U', 'ptUntapAll'], ['Ctrl+Z', 'ptUndo'], ['Esc', 'ptDeselect'], ['?', 'ptKeys']].map(([k, l]) => <React.Fragment key={k}><dt><kbd>{k}</kbd></dt><dd>{t(l)}</dd></React.Fragment>)}
          </dl>
          <p className="hint">{t('ptKeysHint')}</p>
        </div>
      )}
      {pop === 'more' && (
        <div className="ptx-drawer" onPointerDown={(e) => e.stopPropagation()}>
          <div className="row between"><b>{deck.name}</b><button className="chip" onClick={() => setPop(null)}>✕</button></div>
          <button className="btn primary" onClick={() => setArena(arenaN)}>⚔ {t('playArena')}</button>
          <div className="row wrap seg">{[2, 3, 4].map((k) => <button key={k} className={`chip ${arenaN === k ? 'on' : ''}`} onClick={() => setArenaN(k)}>{t('playersN', { n: k })}</button>)}</div>
          <button className="btn ghost" onClick={() => restart()}>↺ {t('restart')}</button>
          <button className="btn" onClick={() => setSim(P.simulate(engine, deck, { runs: 1000, onThePlay: opts.onThePlay && !opts.multiplayer }))}>🎲 {t('simulate')}</button>
          {sim && (
            <dl className="kv">
              <dt>{t('simKeep7')}</dt><dd>{pct(sim.keep7)}</dd>
              <dt>{t('simAvgLands')}</dt><dd>{sim.avgLandsInOpener.toFixed(2)}</dd>
              {sim.landOnCurve.map((p, i) => <React.Fragment key={i}><dt>{t('simOnCurve')} {i + 1}</dt><dd>{pct(p)}</dd></React.Fragment>)}
            </dl>
          )}
          <p className="note">{t('simNote')}</p>
        </div>
      )}
      {browser && Browser()}
      {g.revealed?.length > 0 && LookPanel()}

      {g.phase !== 'play' && (
        <div className="ptx-mull" onPointerDown={(e) => e.stopPropagation()}>
          <div className="ptx-mullbox">
            <h2>{deck.name}</h2>
            {g.phase === 'mulligan' ? (
              <>
                <div className="row wrap">
                  <label className="check"><input type="checkbox" checked={opts.multiplayer} onChange={(e) => { const o = { ...opts, multiplayer: e.target.checked }; setOpts(o); restart(o); }} /> {t('multiplayer')}</label>
                  <label className="check"><input type="checkbox" checked={opts.onThePlay} onChange={(e) => { const o = { ...opts, onThePlay: e.target.checked }; setOpts(o); restart(o); }} /> {t('onThePlay')}</label>
                </div>
                <div className="ptx-mullhand">{g.hand.map((c) => CardEl(c, 'hand'))}</div>
                <div className="actions">
                  <button className="btn primary" onClick={() => act(P.keep)}>✓ {t('keep')}</button>
                  <button className="btn" onClick={() => act(P.mulligan)}>↻ {t('mulligan')} ({g.mulligans})</button>
                  <button className="btn ghost" onClick={() => setArena(arenaN)}>⚔ {t('playArena')}</button>
                </div>
                <p className="note">{t('rulesNote')}</p>
              </>
            ) : (
              <>
                <p>{t('bottomN', { n: g.toBottom })}</p>
                <div className="ptx-mullhand">{g.hand.map((c) => CardEl(c, 'hand'))}</div>
                <button className="btn primary" disabled={bottomSel.length !== g.toBottom} onClick={() => { P.bottom(g, bottomSel); setBottomSel([]); force(); }}>{t('confirm')}</button>
              </>
            )}
          </div>
        </div>
      )}
      {toast && <div className="ptx-toast">{toast}</div>}
      {g.log.includes('library_empty') && g.phase === 'play' && !toast && <div className="ptx-toast">{t('libraryEmpty')}</div>}
    </div>
  );
}
