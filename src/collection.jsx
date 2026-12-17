// La tua collezione: carte possedute, ricerca, ordinamenti, valore, foto per aggiungerle, liste da importare/esportare.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CardTile } from './components.jsx';
import { Scanner } from './scanner.jsx';
import { loadCollection, setOwned, addOwned, addMany, clearCollection, parseList, exportList, SORTS, collectionValue } from './lib/collection.js';

const PAGE = 60;
const SORT_KEYS = ['price_desc', 'price_asc', 'value_desc', 'rarity', 'name', 'color', 'mv', 'qty', 'added'];

/** Collezione condivisa tra le viste (si ricarica quando cambia). */
export function useCollection() {
  const [coll, setColl] = useState(() => new Map());
  const reload = useCallback(async () => { try { setColl(await loadCollection()); } catch { /* IndexedDB non disponibile */ } }, []);
  useEffect(() => {
    reload();
    const on = () => reload();
    window.addEventListener('rw-collection', on);
    return () => window.removeEventListener('rw-collection', on);
  }, [reload]);
  return [coll, reload];
}
export const collectionChanged = () => window.dispatchEvent(new Event('rw-collection'));

export function CollectionView({ engine, ltext, t, onOpen }) {
  const [coll] = useCollection();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(() => localStorage.getItem('rw.collSort') || 'price_desc');
  const [shown, setShown] = useState(PAGE);
  const [scan, setScan] = useState(false);
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 2500); };

  const rows = useMemo(() => {
    let ids = null;
    if (q.trim()) ids = new Set(engine.search(q, { limit: 100000, includeFunny: true }).results.map((x) => x.card.id));
    const out = [];
    for (const r of coll.values()) {
      if (ids && !ids.has(r.id)) continue;
      const card = engine.byId.get(r.id);
      if (card) out.push({ ...r, card, name: ltext?.[r.id]?.[0] || card.n });
    }
    return out.sort(SORTS[sort] || SORTS.name);
  }, [coll, q, sort, engine, ltext]);
  const value = useMemo(() => collectionValue(engine, coll), [engine, coll]);
  useEffect(() => setShown(PAGE), [q, sort]);

  const change = async (id, qty) => { await setOwned(id, qty); collectionChanged(); };
  const doImport = async () => {
    const { counts, missing } = parseList(engine, text);
    await addMany(counts);
    collectionChanged();
    setText(''); setImporting(false);
    flash(`${t('co_imported', { n: Object.values(counts).reduce((a, b) => a + b, 0) })}${missing.length ? ` · ${t('notFound')}: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}` : ''}`);
  };
  const doExport = async () => {
    const txt = exportList(engine, coll);
    try { await navigator.clipboard.writeText(txt); flash(t('copied')); } catch { /* niente appunti: si scarica il file */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
    a.download = 'redwyrm-collezione.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="view collection">
      <h1 className="view-title">{t('co_title')}</h1>
      <p className="view-sub">{t('co_sub')}</p>
      <dl className="kv co-sum">
        <dt>{t('co_unique')}</dt><dd>{value.unique}</dd>
        <dt>{t('co_copies')}</dt><dd>{value.copies}</dd>
        <dt>{t('co_value')}</dt><dd>€{value.eur.toFixed(2)}{value.missing ? ` (${value.missing} ${t('noPrice')})` : ''}</dd>
      </dl>
      <p className="note">{t('co_priceNote')}</p>
      <div className="actions">
        <button className="btn primary" onClick={() => setScan(true)}>📷 {t('sc_title')}</button>
        <button className="btn" onClick={() => setImporting((v) => !v)}>⇩ {t('co_import')}</button>
        <button className="btn" onClick={doExport} disabled={!coll.size}>⇪ {t('co_export')}</button>
      </div>
      {importing && (
        <div className="ask">
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('importPh')} />
          <button className="btn primary" disabled={!text.trim()} onClick={doImport}>{t('co_import')}</button>
        </div>
      )}
      {msg && <div className="toast">{msg}</div>}

      <div className="searchbar">
        <span className="search-ico">⌕</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('co_searchPh')} autoCapitalize="off" autoCorrect="off" spellCheck="false" />
        {q && <button className="clear" onClick={() => setQ('')}>✕</button>}
      </div>
      <div className="toolbar">
        <label>{t('co_sort')}{' '}
          <select value={sort} onChange={(e) => { setSort(e.target.value); try { localStorage.setItem('rw.collSort', e.target.value); } catch {} }}>
            {SORT_KEYS.map((k) => <option key={k} value={k}>{t(`co_s_${k}`)}</option>)}
          </select>
        </label>
        <span className="count">{rows.length}</span>
      </div>

      {!coll.size && <p className="empty">{t('co_empty')}</p>}
      {coll.size > 0 && !rows.length && <p className="empty">{t('co_none')}</p>}
      <div className="grid">
        {rows.slice(0, shown).map((r) => (
          <div key={r.id} className="co-item">
            <CardTile card={r.card} ltext={ltext} onOpen={onOpen} badges={r.foil ? [{ kind: 'combo', text: `✦ foil ×${r.foil}` }] : undefined} />
            <div className="co-qty">
              <button className="qty" onClick={() => change(r.id, r.qty - 1)} aria-label="−">−</button>
              <span>×{r.qty}</span>
              <button className="qty" onClick={() => change(r.id, r.qty + 1)} aria-label="+">＋</button>
            </div>
          </div>
        ))}
      </div>
      {rows.length > shown && <button className="btn ghost" onClick={() => setShown(shown + PAGE)}>{t('eh_more', { n: rows.length - shown })}</button>}

      {coll.size > 0 && (
        <div className="actions">
          <button className="btn danger" onClick={async () => { if (confirm(t('co_confirmClear'))) { await clearCollection(); collectionChanged(); } }}>🗑 {t('co_clear')}</button>
        </div>
      )}

      {scan && (
        <Scanner engine={engine} ltext={ltext} t={t} target={t('co_title')} onClose={() => setScan(false)}
          onPick={async (card, { foil }) => { const n = await addOwned(card.id, 1, foil); collectionChanged(); return t('co_have', { n }); }} />
      )}
    </div>
  );
}

/** Nella scheda della carta: quante ne hai e pulsanti per aggiungerne o toglierne. */
export function AddToCollection({ card, t }) {
  const [coll] = useCollection();
  const n = coll.get(card.id)?.qty || 0;
  const add = async (k) => { await addOwned(card.id, k); collectionChanged(); };
  return (
    <div className="add-to-deck add-to-coll">
      <span className="note">{n ? t('co_have', { n }) : t('co_notOwned')}</span>
      <button className="btn" onClick={() => add(1)}>＋ {t('co_add')}</button>
      {n > 0 && <button className="btn ghost" onClick={() => add(-1)} aria-label="−">−</button>}
    </div>
  );
}
