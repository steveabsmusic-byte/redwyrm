import React, { useEffect, useMemo, useState } from 'react';
import { DeckCards } from './deckview.jsx';
import { DeckBuy } from './deckbuy.jsx';
import { CardTile, ManaCost, ColorDots, MAIN_FORMATS, fmtName } from './components.jsx';
import { saveDeck, deleteDeck, newDeck, setQty, addCard, deckCount, importText, exportText, shareCode } from './lib/decks.js';
import { validate, deckStats, rulesFor, canBeCommander, isLand } from './lib/deckstats.js';
import { generateDeck } from './lib/autobuild.js';
import { buildForCommander, readBudget, saveBudget, withinBudget } from './lib/budgetbuild.js';
import { EdhrecPanel } from './edhrec.jsx';
import { Scanner } from './scanner.jsx';
import { useOwned } from './collection.jsx';
import { PlaytestView } from './playtest.jsx';

const TYPE_ORDER = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Other'];
// le terre prima di tutto (una terra-artefatto conta come terra, come nelle statistiche)
const typeOf = (c) => (isLand(c) ? 'Land' : TYPE_ORDER.find((x) => new RegExp(`\\b${x}\\b`).test((c.tl || '').split(' // ')[0])) || 'Other');
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// ================= ELENCO =================
export function DecksView(props) {
  const { engine, decks, refresh, t, openId, setOpenId } = props;
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [missing, setMissing] = useState(null);
  const deck = decks.find((d) => d.id === openId);

  if (deck) return <DeckEditor {...props} deck={deck} onBack={() => setOpenId(null)} />;

  const create = async () => {
    const d = newDeck(t('newDeck'), 'commander');
    await saveDeck(d); await refresh(); setOpenId(d.id);
  };
  const doImport = async () => {
    const { deck: d, missing: m } = importText(engine, text, newDeck(t('importDeck'), 'commander'));
    if (!d.commander.length && rulesFor(d.format).commander && deckCount(d) < 90) d.format = 'modern';
    await saveDeck(d); await refresh();
    setMissing(m); setText(''); setImporting(false); setOpenId(d.id);
  };

  return (
    <div className="view">
      <h1 className="view-title">{t('decksTitle')}</h1>
      <p className="view-sub">{t('decksSub')}</p>
      <div className="ask-row">
        <button className="btn primary" onClick={create}>＋ {t('newDeck')}</button>
        <button className="btn" onClick={() => setImporting((v) => !v)}>⇩ {t('importDeck')}</button>
      </div>
      {importing && (
        <div className="ask">
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('importPh')} />
          <button className="btn primary" disabled={!text.trim()} onClick={doImport}>{t('importDeck')}</button>
        </div>
      )}
      {missing?.length > 0 && <div className="panel"><h3>{t('notFound')}</h3><p className="note">{missing.join(' · ')}</p></div>}
      {!decks.length && <p className="empty">{t('noDecks')}</p>}
      <div className="deck-list">
        {decks.map((d) => {
          const cmd = engine.byId.get(d.commander[0]);
          const first = cmd || engine.byId.get(Object.keys(d.cards)[0]);
          const ci = [...new Set(d.commander.flatMap((id) => engine.byId.get(id)?.ci || []))];
          return (
            <button key={d.id} className="deck-row" onClick={() => setOpenId(d.id)}>
              <span className="deck-art" style={first?.img?.a ? { backgroundImage: `url(${first.img.a})` } : undefined} />
              <span className="deck-info">
                <strong>{d.name}</strong>
                <small>{fmtName(d.format)} · {deckCount(d)}/{rulesFor(d.format).size}</small>
                {ci.length > 0 && <ColorDots colors={ci} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ================= EDITOR =================
function DeckEditor({ engine, assistant, ltext, t, lang, deck: initial, refresh, onBack, onOpen }) {
  const [deck, setDeck] = useState(initial);
  const [mode, setMode] = useState('edit'); // edit | playtest
  const [q, setQ] = useState('');
  const [onlyValid, setOnlyValid] = useState(true);
  const [advice, setAdvice] = useState(null);
  const [msg, setMsg] = useState('');
  const [budget, setBudgetState] = useState(readBudget);
  const setBudget = (b) => { setBudgetState(b); saveBudget(b); };
  const [scan, setScan] = useState(false);
  const coll = useOwned(); // copie possedute per carta
  const r = rulesFor(deck.format);
  useEffect(() => setDeck(initial), [initial.id]);

  const update = async (d) => { setDeck(d); await saveDeck(d); refresh(); };
  const flash = (m, ms = 1800) => { setMsg(m); setTimeout(() => setMsg(''), ms); };

  const identity = useMemo(() => new Set(deck.commander.flatMap((id) => engine.byId.get(id)?.ci || [])), [deck.commander, engine]);
  const issues = useMemo(() => validate(engine, deck), [deck, engine]);
  const stats = useMemo(() => deckStats(engine, deck), [deck, engine]);
  const needCommander = r.commander && !deck.commander.length;

  const results = useMemo(() => {
    if (!q.trim()) return [];
    const res = engine.search(needCommander ? `${q} is:commander` : q, { limit: 400 }).results.map((x) => x.card);
    return res.filter((c) => !onlyValid || ((c.leg || []).includes(deck.format) && (needCommander || !r.commander || !identity.size || c.ci.every((x) => identity.has(x))))).slice(0, 24);
  }, [q, onlyValid, deck.format, identity, needCommander, engine]);

  const add = (c) => {
    if (needCommander && canBeCommander(c)) { update({ ...deck, commander: [c.id] }); setQ(''); return; }
    update(addCard(deck, c.id));
    flash(`${t('added')} ${deck.name}: ${ltext?.[c.id]?.[0] || c.n}`);
  };

  const groups = useMemo(() => {
    const g = {};
    for (const [id, qty] of Object.entries(deck.cards)) {
      const c = engine.byId.get(id);
      if (!c) continue;
      (g[typeOf(c)] ||= []).push([c, qty]);
    }
    for (const k of Object.keys(g)) g[k].sort((a, b) => a[0].mv - b[0].mv || a[0].n.localeCompare(b[0].n));
    return g;
  }, [deck.cards, engine]);

  const [showEh, setShowEh] = useState(false);
  const inDeck = useMemo(() => new Set(Object.keys(deck.cards)), [deck.cards]);
  const owned = budget.preferOwned ? coll : null;
  const fits = (c) => withinBudget(c, budget, owned);
  const runAdvice = () => {
    const a = assistant.advise({ seeds: deck.commander, deck: [...deck.commander, ...Object.keys(deck.cards)], format: deck.format, limit: 40 });
    for (const k of Object.keys(a.picks)) a.picks[k] = a.picks[k].filter((x) => fits(x.card)).slice(0, 12);
    setAdvice(a);
  };
  const runGenerate = async (bracketArg) => {
    // Commander: le carte più giocate su EDHREC (mazzo medio del bracket), poi budget e novità; senza rete, il generatore locale.
    const cmd = r.commander && deck.commander[0] && engine.byId.get(deck.commander[0]);
    const bracket = typeof bracketArg === 'string' ? bracketArg : localStorage.getItem('rw.bracket') ?? '';
    if (cmd) {
      try {
        const res = await buildForCommander(engine, cmd, { bracket, maxCard: budget.card, maxTotal: budget.total, includeNew: budget.includeNew, owned, name: deck.name });
        await update({ ...deck, commander: res.deck.commander, cards: res.deck.cards });
        const parts = [t('bu_result', { eur: res.total.toFixed(2), swaps: res.swaps })];
        if (res.newAdded) parts.push(t('gen_newAdded', { n: res.newAdded }));
        if (res.over > 0) parts.push(t('bu_over', { eur: res.over.toFixed(2) }));
        if (res.overCards > 0) parts.push(t('bu_overCards', { n: res.overCards }));
        flash(parts.join(' · '), 6000);
        return;
      } catch { /* EDHREC non raggiungibile: generatore locale */ }
    }
    const { deck: gen } = generateDeck(assistant, { commanderId: deck.commander[0], format: deck.format, name: deck.name, maxEur: budget.card });
    if (!gen) { flash(t('I_no_commander')); return; }
    await update({ ...deck, commander: gen.commander, cards: gen.cards });
  };
  const ownedCount = useMemo(() => {
    let n = 0, tot = 0;
    for (const [id, q] of [...deck.commander.map((id) => [id, 1]), ...Object.entries(deck.cards)]) { tot += q; n += Math.min(q, coll.get(id) || 0); }
    return { n, tot };
  }, [deck, coll]);

  if (mode === 'playtest') return <PlaytestView engine={engine} deck={deck} ltext={ltext} t={t} onBack={() => setMode('edit')} onOpen={onOpen} />;

  const issueText = (i) => t(`I_${i.code}`, i.data || {});
  const maxCurve = Math.max(1, ...stats.curve);

  return (
    <div className="view deck-editor">
      <button className="link back" onClick={onBack}>← {t('back')}</button>
      <div className="deck-head">
        <input className="deck-name" value={deck.name} onChange={(e) => update({ ...deck, name: e.target.value })} aria-label={t('deckName')} />
        <select value={deck.format} onChange={(e) => update({ ...deck, format: e.target.value, commander: rulesFor(e.target.value).commander ? deck.commander : [] })} aria-label={t('format')}>
          {[...MAIN_FORMATS, 'paupercommander', 'standardbrawl', 'historic', 'timeless', 'premodern'].map((f) => <option key={f} value={f}>{fmtName(f)}</option>)}
        </select>
      </div>
      {msg && <div className="toast">{msg}</div>}

      {r.commander && (
        <section className="panel">
          <h3>{t('commander')}</h3>
          {deck.commander.length ? (
            <div className="cmd-row">
              {deck.commander.map((id) => {
                const c = engine.byId.get(id);
                return c && (
                  <div key={id} className="cmd-card">
                    <CardTile card={c} ltext={ltext} onOpen={onOpen} />
                    <button className="btn ghost" onClick={() => update({ ...deck, commander: deck.commander.filter((x) => x !== id) })}>✕</button>
                  </div>
                );
              })}
            </div>
          ) : <p className="note">{t('chooseCommander')}</p>}
        </section>
      )}

      <div className="searchbar">
        <span className="search-ico">⌕</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={needCommander ? t('commanderSearchPh') : t('addSearchPh')} autoCapitalize="off" autoCorrect="off" spellCheck="false" />
        {q && <button className="clear" onClick={() => setQ('')}>✕</button>}
      </div>
      <label className="check"><input type="checkbox" checked={onlyValid} onChange={(e) => setOnlyValid(e.target.checked)} /> {t('onlyLegal')}</label>
      {results.length > 0 && (
        <div className="grid">
          {results.map((c) => <CardTile key={c.id} card={c} ltext={ltext} onOpen={onOpen} onAdd={() => add(c)} />)}
        </div>
      )}

      {r.commander && (
        <section className="panel budget">
          <h3>{t('bu_title')}</h3>
          <div className="budget-row">
            <label>{t('bu_card')}<input type="number" min="0" step="0.5" inputMode="decimal" placeholder={t('bu_none')} value={budget.card ?? ''} onChange={(e) => setBudget({ ...budget, card: Number(e.target.value) > 0 ? Number(e.target.value) : null })} /></label>
            <label>{t('bu_total')}<input type="number" min="0" step="5" inputMode="decimal" placeholder={t('bu_none')} value={budget.total ?? ''} onChange={(e) => setBudget({ ...budget, total: Number(e.target.value) > 0 ? Number(e.target.value) : null })} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={budget.includeNew} onChange={(e) => setBudget({ ...budget, includeNew: e.target.checked })} /> {t('gen_new')}</label>
          <p className="note">{t('gen_newHelp')}</p>
          <label className="check"><input type="checkbox" checked={budget.preferOwned} onChange={(e) => setBudget({ ...budget, preferOwned: e.target.checked })} /> {t('bu_owned')}</label>
          <p className="note">{t('bu_note')}</p>
        </section>
      )}
      {coll.size > 0 && <p className="note">✓ {t('co_owned', { n: ownedCount.n, t: ownedCount.tot })}</p>}

      <div className="actions">
        <button className="btn primary" onClick={() => runGenerate()} disabled={r.commander && !deck.commander.length}>✦ {t('generate')}</button>
        <button className="btn" onClick={() => setScan(true)}>📷 {t('sc_title')}</button>
        <button className="btn" onClick={runAdvice}>✧ {t('deckAdvice')}</button>
        {r.commander && deck.commander.length > 0 && <button className={`btn ${showEh ? 'on' : ''}`} onClick={() => setShowEh(!showEh)}>◆ EDHREC</button>}
        <button className="btn" onClick={() => setMode('playtest')} disabled={deckCount(deck) < 8}>⚔ {t('playtest')}</button>
      </div>
      <p className="note">{t('generateHint')}</p>
      {showEh && r.commander && deck.commander[0] && engine.byId.get(deck.commander[0]) && (
        <EdhrecPanel engine={engine} commander={engine.byId.get(deck.commander[0])} ltext={ltext} t={t} onOpen={onOpen} compact
          inDeck={inDeck} onAdd={(c) => add(c)} fits={budget.card != null ? fits : null} onBuild={(b) => runGenerate(b)} />
      )}
      {scan && (
        <Scanner engine={engine} ltext={ltext} t={t} target={deck.name} onClose={() => setScan(false)}
          onPick={async (c) => { add(c); return deck.name; }} />
      )}

      {advice && (
        <section className="panel">
          <h3>{t('deckAdvice')}</h3>
          {advice.combos.oneAway.length > 0 && (
            <>
              <h4>{t('comboOne')}</h4>
              <div className="grid">
                {advice.combos.oneAway.slice(0, 6).flatMap((e) => e.missing).map((c, i) => <CardTile key={`${c.id}${i}`} card={c} ltext={ltext} onOpen={onOpen} onAdd={() => add(c)} badges={[{ kind: 'combo', text: t('why.combo') }]} />)}
              </div>
            </>
          )}
          {['creatures', 'spells', 'permanents', 'lands', 'removal'].map((k) => advice.picks[k].length > 0 && (
            <div key={k}>
              <h4>{t(k)}</h4>
              <div className="grid">
                {advice.picks[k].slice(0, 8).map((x) => <CardTile key={x.card.id} card={x.card} ltext={ltext} onOpen={onOpen} onAdd={() => add(x.card)} badges={x.reasons.map((rr) => ({ kind: rr.kind, text: rr.kind === 'theme' ? assistant.themeLabel(rr.id, lang) : rr.kind === 'combo' ? t('why.combo') : `${t(`why.${rr.kind}`)}: ${rr.id}` }))} />)}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* statistiche */}
      <section className="panel stats">
        <h3>{t('stats')} · {stats.total}/{stats.size}</h3>
        <div className="curve" aria-label={t('curve')}>
          {stats.curve.map((n, i) => (
            <div key={i} className="bar-col">
              <span className="bar-n">{n || ''}</span>
              <div className="bar" style={{ height: `${(n / maxCurve) * 100}%` }} />
              <span className="bar-l">{i === 7 ? '7+' : i}</span>
            </div>
          ))}
        </div>
        <dl className="kv">
          <dt>{t('avgMV')}</dt><dd>{stats.avgMV.toFixed(2)}</dd>
          <dt>{t('landsNow')}</dt><dd>{stats.lands}</dd>
          <dt>{t('recLands')}</dt><dd className={stats.recommendedLands != null && Math.abs(stats.recommendedLands - stats.lands) > 2 ? 'warn' : ''}>{stats.recommendedLands ?? '—'}</dd>
          <dt>{t('cheapRD')}</dt><dd>{stats.cheap}</dd>
          <dt>{t('hand24')}</dt><dd>{pct(stats.pLands2to4)}</dd>
          <dt>{t('noLandHand')}</dt><dd>{pct(stats.pNoLand)}</dd>
          <dt>{t('cost')}</dt><dd>€{stats.eur.toFixed(2)} · ${stats.usd.toFixed(2)}{stats.eurMissing ? ` (${stats.eurMissing} ${t('noPrice')})` : ''}</dd>
        </dl>
        {issues.length ? (
          <div className="issues"><h4>{t('problems')}</h4><ul>{issues.slice(0, 12).map((i, k) => <li key={k}>{issueText(i)}</li>)}</ul>{issues.length > 12 && <p className="note">+{issues.length - 12}</p>}</div>
        ) : <p className="ok-line">✓ {t('allGood')}</p>}
      </section>

      <DeckBuy engine={engine} deck={deck} t={t} />

      {/* carte del mazzo: lista, galleria, griglia o pile */}
      <DeckCards engine={engine} deck={deck} ltext={ltext} t={t} onOpen={onOpen} onQty={(id, n) => update(setQty(deck, id, n))} />

      <div className="actions">
        <button className="btn" onClick={async () => flash((await copy(exportText(engine, deck))) ? t('copied') : exportText(engine, deck))}>⇪ {t('exportList')}</button>
        <button className="btn" onClick={async () => {
          const url = `${location.origin}${location.pathname}#deck=${shareCode(deck)}`;
          if (navigator.share) { try { await navigator.share({ title: deck.name, url }); return; } catch {} }
          flash((await copy(url)) ? t('copied') : url);
        }}>🔗 {t('shareLink')}</button>
        <button className="btn danger" onClick={async () => { if (confirm(t('confirmDelete'))) { await deleteDeck(deck.id); await refresh(); onBack(); } }}>🗑 {t('deleteDeck')}</button>
      </div>
    </div>
  );
}

// ================= "Aggiungi al mazzo" dalla scheda carta =================
export function AddToDeck({ card, decks, refresh, t, ltext }) {
  const [target, setTarget] = useState(() => localStorage.getItem('rw.lastDeck') || '');
  const [done, setDone] = useState('');
  const deck = decks.find((d) => d.id === target) || decks[0];
  const go = async (asCommander) => {
    let d = deck;
    if (!d) d = newDeck(ltext?.[card.id]?.[0] || card.n, canBeCommander(card) ? 'commander' : 'modern');
    d = asCommander ? { ...d, commander: [card.id] } : addCard(d, card.id);
    await saveDeck(d);
    try { localStorage.setItem('rw.lastDeck', d.id); } catch {}
    setTarget(d.id);
    await refresh();
    setDone(`${t('added')} ${d.name}`);
    setTimeout(() => setDone(''), 2000);
  };
  return (
    <div className="add-to-deck">
      {decks.length > 0 && (
        <select value={deck?.id} onChange={(e) => setTarget(e.target.value)} aria-label={t('decks')}>
          {decks.map((d) => <option key={d.id} value={d.id}>{d.name} · {fmtName(d.format)}</option>)}
        </select>
      )}
      <button className="btn primary" onClick={() => go(false)}>＋ {decks.length ? t('addToDeck') : t('newDeck')}</button>
      {canBeCommander(card) && (!deck || rulesFor(deck.format).commander) && <button className="btn" onClick={() => go(true)}>♛ {t('setCommander')}</button>}
      {done && <span className="ok-line">✓ {done}</span>}
    </div>
  );
}
