import React, { useEffect, useMemo, useState } from 'react';
import { DeckCards } from './deckview.jsx';
import { CardTile, ManaCost, ColorDots, MAIN_FORMATS, fmtName } from './components.jsx';
import { saveDeck, deleteDeck, newDeck, setQty, addCard, deckCount, importText, exportText, shareCode } from './lib/decks.js';
import { validate, deckStats, rulesFor, canBeCommander, isLand } from './lib/deckstats.js';
import { generateDeck } from './lib/autobuild.js';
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
  const r = rulesFor(deck.format);
  useEffect(() => setDeck(initial), [initial.id]);

  const update = async (d) => { setDeck(d); await saveDeck(d); refresh(); };
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 1800); };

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

  const runAdvice = () => setAdvice(assistant.advise({ seeds: deck.commander, deck: [...deck.commander, ...Object.keys(deck.cards)], format: deck.format, limit: 12 }));
  const runGenerate = async () => {
    const { deck: gen, reason } = generateDeck(assistant, { commanderId: deck.commander[0], format: deck.format, name: deck.name });
    if (!gen) { flash(t('I_no_commander')); return; }
    await update({ ...deck, commander: gen.commander, cards: gen.cards });
  };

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

      <div className="actions">
        <button className="btn primary" onClick={runGenerate} disabled={r.commander && !deck.commander.length}>✦ {t('generate')}</button>
        <button className="btn" onClick={runAdvice}>✧ {t('deckAdvice')}</button>
        <button className="btn" onClick={() => setMode('playtest')} disabled={deckCount(deck) < 8}>⚔ {t('playtest')}</button>
      </div>
      <p className="note">{t('generateHint')}</p>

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

      {/* carte del mazzo: lista, galleria, griglia o pile */}
      <DeckCards engine={engine} deck={deck} ltext={ltext} t={t} onOpen={onOpen} onQty={(id, n) => update(setQty(deck, id, n))} />

      <div className="actions">
        <button className="btn primary" onClick={runGenerate} disabled={r.commander && !deck.commander.length}>✦ {t('generate')}</button>
        <button className="btn" onClick={runAdvice}>✧ {t('deckAdvice')}</button>
        <button className="btn" onClick={() => setMode('playtest')} disabled={deckCount(deck) < 8}>⚔ {t('playtest')}</button>
      </div>
      <p className="note">{t('generateHint')}</p>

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

      {/* lista per tipo */}
      {TYPE_ORDER.filter((k) => groups[k]).map((k) => (
        <section key={k} className="type-group">
          <h3>{t(`T_${k}`)} · {groups[k].reduce((s, [, n]) => s + n, 0)}</h3>
          <ul className="card-rows">
            {groups[k].map(([c, n]) => (
              <li key={c.id}>
                <button className="qty" onClick={() => update(setQty(deck, c.id, n - 1))} aria-label="−">−</button>
                <span className="qn">{n}</span>
                <button className="qty" onClick={() => update(setQty(deck, c.id, n + 1))} aria-label="+">＋</button>
                <button className="row-name" onClick={() => onOpen(c)}>{ltext?.[c.id]?.[0] || c.n}</button>
                <ManaCost cost={c.mc} />
                {c.eur != null && <span className="row-price">€{(c.eur * n).toFixed(2)}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}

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
