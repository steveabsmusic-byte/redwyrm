import { EdhrecPanel } from './edhrec.jsx';
import { MARKETS, getPriceSettings, setPriceSettings } from './lib/prices.js';
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CardTile, ManaCost, ColorDots, MAIN_FORMATS, fmtName } from './components.jsx';
import { UI_LANGS } from './i18n.js';
import { getComboText } from './lib/db.js';

const SORTS = [['relevance', 'relevance'], ['popular', 'popular'], ['name', 'name'], ['mv', 'mv'], ['newest', 'newest'], ['oldest', 'oldest'], ['price_desc', 'priceDesc'], ['price_asc', 'priceAsc'], ['rarity', 'rarity']];
const PAGE = 60;

// ================= CERCA =================
export function SearchView({ engine, ltext, t, onOpen }) {
  const [q, setQ] = useState(() => sessionStorage.getItem('pw.q') || '');
  const [order, setOrder] = useState('relevance');
  const [shown, setShown] = useState(PAGE);
  const [focus, setFocus] = useState(false);
  const dq = useDeferredValue(q);
  useEffect(() => { sessionStorage.setItem('pw.q', q); setShown(PAGE); }, [q, order]);

  const res = useMemo(() => (engine && dq.trim() ? engine.search(dq, { order, limit: 2000 }) : null), [engine, dq, order]);
  const ac = useMemo(() => (engine && focus && q.trim().length >= 2 ? engine.autocomplete(q, 6) : []), [engine, q, focus]);
  const understood = useMemo(() => {
    if (!res) return [];
    const seen = new Set();
    return res.parsed.understood.filter((u) => {
      const k = `${u.kind}:${u.label}`;
      if (seen.has(k) || !['type', 'kw', 'oracle', 'color', 'rarity', 'literal'].includes(u.kind)) return false;
      seen.add(k);
      return true;
    });
  }, [res]);

  return (
    <div className="view">
      {!q && <><h1 className="view-title">{t('libTitle')}</h1><p className="view-sub">{t('libSub')}</p></>}
      <div className="searchbar">
        <span className="search-ico">⌕</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          placeholder={t('searchPh')}
          enterKeyHint="search"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck="false"
          aria-label={t('search')}
        />
        {q && <button className="clear" onClick={() => setQ('')} aria-label="clear">✕</button>}
        {ac.length > 0 && (
          <div className="ac">
            {ac.map(({ card, label }) => (
              <button key={card.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { setFocus(false); onOpen(card); }}>
                <span>{label}</span><ManaCost cost={card.mc} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="toolbar">
        <select value={order} onChange={(e) => setOrder(e.target.value)} aria-label={t('sort')}>
          {SORTS.map(([v, k]) => <option key={v} value={v}>{t('sort')}: {t(k)}</option>)}
        </select>
        {res && <span className="count">{res.total.toLocaleString()} {t('results')}</span>}
      </div>

      {understood.length > 0 && (
        <div className="understood">
          <span>{t('understood')}:</span>
          {understood.map((u, i) => <span key={i} className={`chip k-${u.kind}`}>{u.from} → {u.label}</span>)}
        </div>
      )}

      {!res && <Examples t={t} onPick={setQ} />}
      {res && res.total === 0 && <p className="empty">{t('noResults')}</p>}
      {res && (
        <>
          <div className="grid">
            {res.results.slice(0, shown).map(({ card }) => <CardTile key={card.id} card={card} ltext={ltext} onOpen={onOpen} />)}
          </div>
          {shown < res.results.length && <button className="btn more" onClick={() => setShown((s) => s + PAGE)}>+ {Math.min(PAGE, res.results.length - shown)}</button>}
        </>
      )}
    </div>
  );
}

function Examples({ onPick }) {
  const ex = ['draghi', 'artefatto +1 +1', 'fulmine', 'segnalini verde', 'pedine bianco', 'volare cimitero', 't:creatura mv<=2 r:mitica', 'id:rg f:commander', 'ドラゴン', 'dragón'];
  return (
    <div className="examples">
      {ex.map((e) => <button key={e} className="chip" onClick={() => onPick(e)}>{e}</button>)}
    </div>
  );
}

// ================= ASSISTENTE =================
export function AssistantView({ assistant, ltext, lang, t, onOpen, seed, clearSeed, onNewDeck }) {
  const [text, setText] = useState(() => sessionStorage.getItem('pw.ask') || '');
  const [format, setFormat] = useState('');
  const [result, setResult] = useState(null);
  const top = useRef(null);

  const run = (opts = {}) => {
    if (!assistant) return;
    const r = assistant.advise({ text: opts.text ?? text, seeds: opts.seeds || (seed ? [seed.id] : []), format: format || undefined, lang });
    setResult(r);
    top.current?.scrollIntoView({ behavior: 'smooth' });
  };
  useEffect(() => { sessionStorage.setItem('pw.ask', text); }, [text]);
  useEffect(() => { if (seed && assistant) run({ text: '', seeds: [seed.id] }); /* eslint-disable-next-line */ }, [seed, assistant]);

  const why = (reasons) => reasons.map((r) => ({
    kind: r.kind,
    text: r.kind === 'theme' ? assistant.themeLabel(r.id, lang) : r.kind === 'combo' ? t('why.combo') : `${t(`why.${r.kind}`)}: ${r.id}`,
  }));
  const empty = result && !result.themes.length && !result.tribes.length && !result.seeds.length && !result.identity;

  return (
    <div className="view" ref={top}>
      <h1 className="view-title">{t('askTitle')}</h1>
      <p className="view-sub">{t('askSub')}</p>
      <div className="ask">
        {seed && (
          <div className="seed">
            {t('seeds')}: <strong>{ltext?.[seed.id]?.[0] || seed.n}</strong>
            <button className="clear" onClick={() => { clearSeed(); setResult(null); }}>✕</button>
          </div>
        )}
        {/* Invio invia la domanda (anche dalla tastiera del telefono); Maiusc+Invio va a capo */}
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t('askPh')} rows={3} enterKeyHint="send"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (assistant && (text.trim() || seed)) run(); } }} />
        <div className="ask-row">
          <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label={t('format')}>
            <option value="">{t('anyFormat')}</option>
            {MAIN_FORMATS.map((f) => <option key={f} value={f}>{fmtName(f)}</option>)}
          </select>
          <button className="btn primary" onClick={() => run()} disabled={!assistant || (!text.trim() && !seed)}>✦ {t('advise')}</button>
        </div>
        {!assistant && <p className="muted">{t('downloading')}…</p>}
      </div>

      {empty && <p className="empty">{t('emptyAdvice')}</p>}
      {result && !empty && (
        <div className="advice">
          <div className="summary">
            {result.commander && <div><span className="lbl">{t('commander')}</span><button className="link" onClick={() => onOpen(result.commander)}>{ltext?.[result.commander.id]?.[0] || result.commander.n}</button></div>}
            {result.alternatives?.length > 0 && (
              <div>
                <span className="lbl">{t('alsoMeant')}</span>
                <span className="chips">
                  {result.alternatives.flatMap((a) => a.others).map((c) => (
                    <button key={c.id} className="chip" onClick={() => run({ text: '', seeds: [c.id] })}>{ltext?.[c.id]?.[0] || c.n}</button>
                  ))}
                </span>
              </div>
            )}
            {result.format && <div><span className="lbl">{t('format')}</span>{fmtName(result.format)}</div>}
            {result.identity && <div><span className="lbl">{t('identity')}</span><ColorDots colors={result.identity} /></div>}
            {result.tribes.length > 0 && <div><span className="lbl">{t('tribes')}</span>{result.tribes.join(', ')}</div>}
            {result.themes.length > 0 && <div><span className="lbl">{t('themes')}</span><span className="chips">{result.themes.slice(0, 6).map((x) => <span key={x.id} className="chip k-theme">{x.label}</span>)}</span></div>}
          </div>

          {result.commander && (!result.format || result.format === 'commander') && (
            <EdhrecPanel engine={assistant.engine} commander={result.commander} ltext={ltext} t={t} onOpen={onOpen} onCreate={onNewDeck} />
          )}
          <Combos result={result} t={t} ltext={ltext} onOpen={onOpen} />

          {result.commanders.length > 0 && <Group title={t('commanders')} items={result.commanders} why={why} ltext={ltext} onOpen={onOpen} />}
          <Group title={t('creatures')} items={result.picks.creatures} why={why} ltext={ltext} onOpen={onOpen} />
          <Group title={t('spells')} items={result.picks.spells} why={why} ltext={ltext} onOpen={onOpen} />
          <Group title={t('permanents')} items={result.picks.permanents} why={why} ltext={ltext} onOpen={onOpen} />
          <Group title={t('lands')} items={result.picks.lands} why={why} ltext={ltext} onOpen={onOpen} />
          <Group title={t('removal')} items={result.picks.removal} why={why} ltext={ltext} onOpen={onOpen} />
        </div>
      )}
    </div>
  );
}

function Group({ title, items, why, ltext, onOpen }) {
  if (!items?.length) return null;
  return (
    <section className="group">
      <h3>{title}</h3>
      <div className="grid">
        {items.map((x) => <CardTile key={x.card.id} card={x.card} ltext={ltext} onOpen={onOpen} badges={why(x.reasons)} />)}
      </div>
    </section>
  );
}

function ComboItem({ combo, cards, missing, t, ltext, onOpen }) {
  const [text, setText] = useState(combo.d != null ? [combo.d, combo.pre || ''] : null);
  const [err, setErr] = useState(false);
  const load = (e) => {
    if (!e.currentTarget.open || text) return;
    getComboText(combo.id).then((x) => setText(x || ['', ''])).catch(() => setErr(true));
  };
  return (
    <details className="combo" onToggle={load}>
      <summary>
        <span className="combo-cards">
          {cards.map((c) => (
            <span key={c.id} className={missing.includes(c) ? 'miss' : ''}>{ltext?.[c.id]?.[0] || c.n}</span>
          ))}
        </span>
        <span className="combo-prod">{combo.prod.slice(0, 2).join(' · ')}</span>
      </summary>
      <div className="combo-body">
        <div className="combo-thumbs">
          {cards.map((c) => (
            <button key={c.id} className={`thumb ${missing.includes(c) ? 'miss' : ''}`} onClick={() => onOpen(c)}>
              {c.img?.n ? <img src={c.img.n} alt={c.n} loading="lazy" /> : c.n}
            </button>
          ))}
        </div>
        {combo.req.length > 0 && <p><b>{t('prereq')}:</b> {combo.req.join(', ')}</p>}
        {text?.[1] && <p className="pre">{text[1]}</p>}
        {combo.mana && <p><b>Mana:</b> <ManaCost cost={combo.mana} /></p>}
        <p><b>{t('steps')}:</b></p>
        {text ? <ol>{text[0].split('\n').filter(Boolean).map((s, i) => <li key={i}>{s}</li>)}</ol>
          : <p className="note">{err ? t('comboTextOffline') : '…'}</p>}
        <p><b>{t('produces')}:</b> {combo.prod.join(' · ')}</p>
        <p className="note">{t('stepsLang')} <a href={`https://commanderspellbook.com/combo/${combo.id}/`} target="_blank" rel="noopener noreferrer">commanderspellbook.com ↗</a></p>
      </div>
    </details>
  );
}

function Combos({ result, t, ltext, onOpen }) {
  const { complete, oneAway, twoAway } = result.combos;
  if (!complete.length && !oneAway.length && !twoAway.length) return null;
  const block = (title, list) => list.length > 0 && (
    <div className="combo-block">
      <h4>{title}</h4>
      {list.slice(0, 6).map(({ combo, cards, missing }) => (
        <ComboItem key={combo.id} combo={combo} cards={cards} missing={missing} t={t} ltext={ltext} onOpen={onOpen} />
      ))}
    </div>
  );
  return (
    <section className="group combos">
      <h3>{t('combos')}</h3>
      {block(t('comboComplete'), complete)}
      {block(t('comboOne'), oneAway)}
      {block(t('comboTwo'), twoAway)}
    </section>
  );
}

// ================= INFO =================
export function InfoView({ t, lang, setLang, status, manifest, onUpdate, usage }) {
  return (
    <div className="view info">
      <section className="panel">
        <h3>{t('language')}</h3>
        <div className="chips">
          {UI_LANGS.map(([code, name]) => (
            <button key={code} className={`chip ${lang === code ? 'on' : ''}`} onClick={() => setLang(code)}>{name}</button>
          ))}
        </div>
      </section>
      <PriceSettings t={t} />
      <section className="panel">
        <h3>{t('dataTitle')}</h3>
        {manifest ? (
          <>
            <p><b>{manifest.cards.toLocaleString()}</b> {t('cards')} · <b>{manifest.combos.toLocaleString()}</b> {t('combos').toLowerCase()}</p>
            <p>{t('dataVersion')}: {new Date(manifest.version).toLocaleString()}</p>
            {usage != null && <p>{t('storage')}: {(usage / 1e6).toFixed(0)} MB</p>}
            <p className="ok-line">✓ {t('offlineReady')}</p>
          </>
        ) : <p>{t('noData')}</p>}
        <button className="btn" onClick={onUpdate} disabled={status.busy}>{status.busy ? `${t('downloading')} ${Math.round(status.progress * 100)}%` : `↻ ${t('updateNow')}`}</button>
        {status.error && <p className="err">{status.error}</p>}
      </section>
      <section className="panel">
        <h3>{t('credits')}</h3>
        <p>{t('creditsText')}</p>
        <p className="legal">
          Redwyrm is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
        </p>
        <p>
          <a href="https://scryfall.com" target="_blank" rel="noopener noreferrer">Scryfall ↗</a> · <a href="https://commanderspellbook.com" target="_blank" rel="noopener noreferrer">Commander Spellbook ↗</a> · <a href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">MTGJSON ↗</a> · <a href="https://company.wizards.com/en/legal/fancontentpolicy" target="_blank" rel="noopener noreferrer">Fan Content Policy ↗</a> · <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener noreferrer">Privacy ↗</a> · <a href={`${import.meta.env.BASE_URL}terms.html`} target="_blank" rel="noopener noreferrer">Condizioni · Terms ↗</a>
        </p>
        <p className="free">♥ {t('freeForever')}</p>
      </section>
    </div>
  );
}

function PriceSettings({ t }) {
  const [set, setSet] = React.useState(getPriceSettings);
  const save = (v) => { setSet(v); setPriceSettings(v); };
  const toggle = (id) => {
    const on = set.markets.includes(id) ? set.markets.filter((x) => x !== id) : [...set.markets, id];
    if (on.length) save({ ...set, markets: on });
  };
  return (
    <section className="panel">
      <h3>🛒 {t('priceSettings')}</h3>
      <p className="note">{t('priceSettingsSub')}</p>
      <div className="chips">
        {['EUR', 'USD'].map((c) => <button key={c} className={`chip ${set.cur === c ? 'on' : ''}`} onClick={() => save({ ...set, cur: c })}>{c === 'EUR' ? '€ EUR' : '$ USD'}</button>)}
      </div>
      <div className="chips">
        {MARKETS.map((m) => <button key={m.id} className={`chip ${set.markets.includes(m.id) ? 'on' : ''}`} onClick={() => toggle(m.id)}>{m.name} <small>{m.region}</small></button>)}
      </div>
      <div className="chips">
        <button className="chip" onClick={() => save({ ...set, markets: MARKETS.filter((m) => m.region === 'EU').map((m) => m.id) })}>{t('onlyEU')}</button>
        <button className="chip" onClick={() => save({ ...set, markets: MARKETS.filter((m) => m.region === 'US').map((m) => m.id) })}>{t('onlyUS')}</button>
        <button className="chip" onClick={() => save({ ...set, markets: MARKETS.map((m) => m.id) })}>{t('allMarkets')}</button>
      </div>
    </section>
  );
}
