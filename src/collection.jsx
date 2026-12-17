// La tua collezione: carte possedute per edizione, ricerca, ordinamenti, valore, foto per aggiungerle,
// salvataggio nel tuo account, esportazione per altri siti.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CardTile } from './components.jsx';
import { Scanner, EditionPicker, printInfo } from './scanner.jsx';
import { printImg } from './lib/art.js';
import { loadItems, addItem, setItemQty, changeEdition, addMany, clearCollection, parseList, SORTS, collectionValue, rowPrice, ownedByCard } from './lib/collection.js';
import { FORMATS } from './lib/collexport.js';
import { syncCollection } from './lib/collsync.js';

const PAGE = 60;
const SORT_KEYS = ['price_desc', 'price_asc', 'value_desc', 'rarity', 'name', 'set', 'color', 'mv', 'qty', 'added'];

// ---------- stato condiviso e salvataggio nel cloud ----------
let syncState = { status: 'idle' };
let syncTimer = null;
const emit = () => window.dispatchEvent(new Event('rw-collection'));
export async function runSync() {
  syncState = { ...syncState, status: 'syncing' };
  window.dispatchEvent(new Event('rw-collsync'));
  const r = await syncCollection();
  syncState = r.status === 'ok' ? r : { ...r, at: syncState.at };
  window.dispatchEvent(new Event('rw-collsync'));
  if (r.status === 'ok' && r.pulled) emit();
  return r;
}
/** Dopo ogni modifica: si aggiorna la vista e, dopo qualche secondo, si salva nel cloud. */
export const collectionChanged = () => {
  emit();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 3000);
};
export function useCollection() {
  const [items, setItems] = useState(() => new Map());
  const reload = useCallback(async () => { try { setItems(await loadItems()); } catch { /* IndexedDB non disponibile */ } }, []);
  useEffect(() => {
    reload();
    window.addEventListener('rw-collection', reload);
    return () => window.removeEventListener('rw-collection', reload);
  }, [reload]);
  return [items, reload];
}
/** Copie possedute per carta (tutte le edizioni). */
export function useOwned() {
  const [items] = useCollection();
  return useMemo(() => ownedByCard(items), [items]);
}
function useSyncState() {
  const [s, setS] = useState(syncState);
  useEffect(() => {
    const on = () => setS(syncState);
    window.addEventListener('rw-collsync', on);
    return () => window.removeEventListener('rw-collsync', on);
  }, []);
  return s;
}

export function CollectionView({ engine, ltext, t, onOpen }) {
  const [items] = useCollection();
  const sync = useSyncState();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(() => localStorage.getItem('rw.collSort') || 'price_desc');
  const [shown, setShown] = useState(PAGE);
  const [scan, setScan] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState(null); // riga di cui cambiare l'edizione
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 3000); };
  useEffect(() => {
    runSync();
    const on = () => document.visibilityState === 'visible' && runSync();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const rows = useMemo(() => {
    let ids = null;
    if (q.trim()) ids = new Set(engine.search(q, { limit: 100000, includeFunny: true }).results.map((x) => x.card.id));
    const out = [];
    for (const r of items.values()) {
      if (!r.qty || (ids && !ids.has(r.id))) continue;
      const card = engine.byId.get(r.id);
      if (card) out.push({ ...r, card, name: ltext?.[r.id]?.[0] || card.n });
    }
    return out.sort(SORTS[sort] || SORTS.name);
  }, [items, q, sort, engine, ltext]);
  const value = useMemo(() => collectionValue(engine, items), [engine, items]);
  useEffect(() => setShown(PAGE), [q, sort]);

  const doImport = async () => {
    const { list, missing } = parseList(engine, text);
    await addMany(list);
    collectionChanged();
    setText(''); setImporting(false);
    flash(`${t('co_imported', { n: list.reduce((a, x) => a + x.n, 0) })}${missing.length ? ` · ${t('notFound')}: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}` : ''}`);
  };

  const syncLine = sync.status === 'syncing' ? t('cs_syncing')
    : sync.status === 'ok' ? t('cs_ok', { time: new Date(sync.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })
      : sync.status === 'signedOut' ? t('cs_signedOut') : sync.status === 'noTable' ? t('cs_noTable')
        : sync.status === 'offline' ? t('cs_offline') : sync.status === 'error' ? `${t('cs_error')} ${sync.message || ''}` : '';

  return (
    <div className="view collection">
      <h1 className="view-title">{t('co_title')}</h1>
      <p className="view-sub">{t('co_sub')}</p>
      <dl className="kv co-sum">
        <dt>{t('co_unique')}</dt><dd>{value.unique}</dd>
        <dt>{t('co_copies')}</dt><dd>{value.copies}</dd>
        <dt>{t('co_value')}</dt><dd>€{value.eur.toFixed(2)}{value.missing ? ` (${value.missing} ${t('noPrice')})` : ''}</dd>
      </dl>
      <p className={`note ${sync.status === 'ok' ? 'ok-line' : ''}`}>☁ {syncLine} {sync.status !== 'syncing' && <button className="link" onClick={runSync}>{t('cs_now')}</button>}</p>
      <p className="note">{t('co_priceNote')}</p>
      <div className="actions">
        <button className="btn primary" onClick={() => setScan(true)}>📷 {t('sc_title')}</button>
        <button className="btn" onClick={() => setImporting((v) => !v)}>⇩ {t('co_import')}</button>
        <button className="btn" onClick={() => setExporting((v) => !v)} disabled={!value.copies}>⇪ {t('co_export')}</button>
      </div>
      {importing && (
        <div className="ask">
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('co_importPh')} />
          <button className="btn primary" disabled={!text.trim()} onClick={doImport}>{t('co_import')}</button>
        </div>
      )}
      {exporting && <ExportPanel engine={engine} items={items} t={t} flash={flash} />}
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

      {!value.copies && <p className="empty">{t('co_empty')}</p>}
      {value.copies > 0 && !rows.length && <p className="empty">{t('co_none')}</p>}
      <div className="grid">
        {rows.slice(0, shown).map((r) => (
          <div key={r.key} className="co-item">
            <CardTile card={r.card} ltext={ltext} onOpen={onOpen} imgUrl={r.pid ? printImg(r.pid, 'normal') : undefined} price={rowPrice(r, r.card)}
              badges={[{ kind: 'theme', text: r.set ? `${r.set.toUpperCase()} #${r.cn}` : t('ed_unknownShort') }, ...(r.lang && r.lang !== 'en' ? [{ kind: 'tribe', text: r.lang.toUpperCase() }] : []), ...(r.foil ? [{ kind: 'combo', text: '✦ foil' }] : [])]} />
            <div className="co-qty">
              <button className="qty" onClick={async () => { await setItemQty(r.key, r.qty - 1); collectionChanged(); }} aria-label="−">−</button>
              <span>×{r.qty}</span>
              <button className="qty" onClick={async () => { await setItemQty(r.key, r.qty + 1); collectionChanged(); }} aria-label="+">＋</button>
              <button className="qty" title={t('ed_change')} aria-label={t('ed_change')} onClick={() => setEditing(r)}>✎</button>
            </div>
          </div>
        ))}
      </div>
      {rows.length > shown && <button className="btn ghost" onClick={() => setShown(shown + PAGE)}>{t('eh_more', { n: rows.length - shown })}</button>}

      {value.copies > 0 && (
        <div className="actions">
          <button className="btn danger" onClick={async () => { if (confirm(t('co_confirmClear'))) { await clearCollection(); collectionChanged(); } }}>🗑 {t('co_clear')}</button>
        </div>
      )}

      {editing && (
        <Modal onClose={() => setEditing(null)} t={t}>
          <EditionPicker card={editing.card} t={t} ltext={ltext} shot={null} lang={editing.lang || 'en'} foil={editing.foil}
            onChoose={async (row, lang) => { await changeEdition(editing.key, { ...printInfo(row, editing.foil), lang }); collectionChanged(); setEditing(null); }}
            onCancel={() => setEditing(null)} />
        </Modal>
      )}
      {scan && (
        <Scanner engine={engine} ltext={ltext} t={t} target={t('co_title')} editions onClose={() => setScan(false)}
          onPick={async (card, { foil, print, lang }) => {
            await addItem({ id: card.id, ...printInfo(print, foil), lang: lang || 'en', foil }, 1);
            collectionChanged();
            return t('co_have', { n: ownedByCard(await loadItems()).get(card.id) || 0 });
          }} />
      )}
    </div>
  );
}

function Modal({ children, onClose, t }) {
  return (
    <div className="sheet-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet scanner" role="dialog">
        <button className="sheet-close" onClick={onClose} aria-label={t('close')}>✕</button>
        {children}
      </div>
    </div>
  );
}

/** Esportazione: si sceglie il formato, si copia o si scarica il file. */
function ExportPanel({ engine, items, t, flash }) {
  const [fmt, setFmt] = useState(() => localStorage.getItem('rw.collExport') || 'text');
  const f = FORMATS.find((x) => x.id === fmt) || FORMATS[0];
  const out = useMemo(() => f.make(engine, items), [f, engine, items]);
  const area = useRef(null);
  const pick = (id) => { setFmt(id); try { localStorage.setItem('rw.collExport', id); } catch {} };
  const copy = async () => {
    try { await navigator.clipboard.writeText(out); flash(t('copied')); } catch { area.current?.select(); }
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: f.ext === 'csv' ? 'text/csv' : 'text/plain' }));
    a.download = `redwyrm-collezione-${f.id}.${f.ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <section className="panel">
      <h3>{t('co_export')}</h3>
      <div className="chips">{FORMATS.map((x) => <button key={x.id} className={`chip ${fmt === x.id ? 'on' : ''}`} onClick={() => pick(x.id)}>{t(`ex_${x.id}`)}</button>)}</div>
      <p className="note">{t(`ex_${fmt}_help`)}</p>
      <textarea ref={area} rows={8} readOnly value={out} />
      <div className="actions">
        <button className="btn primary" onClick={copy}>⧉ {t('ex_copy')}</button>
        <button className="btn" onClick={download}>⇩ {t('ex_download')}</button>
      </div>
    </section>
  );
}

/** Nella scheda della carta: quante ne hai; "+ Collezione" fa scegliere l'edizione. */
export function AddToCollection({ card, t, ltext }) {
  const owned = useOwned();
  const [pick, setPick] = useState(false);
  const [foil, setFoil] = useState(false);
  const n = owned.get(card.id) || 0;
  return (
    <div className="add-to-deck add-to-coll">
      <span className="note">{n ? t('co_have', { n }) : t('co_notOwned')}</span>
      <label className="check"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> {t('sc_foil')}</label>
      <button className="btn" onClick={() => setPick(true)}>＋ {t('co_add')}</button>
      {pick && (
        <div className="co-pick">
          <EditionPicker card={card} t={t} ltext={ltext} shot={null} lang="" foil={foil}
            onChoose={async (row, lang) => { await addItem({ id: card.id, ...printInfo(row, foil), lang: lang || 'en', foil }, 1); collectionChanged(); setPick(false); }}
            onCancel={() => setPick(false)} />
        </div>
      )}
    </div>
  );
}
