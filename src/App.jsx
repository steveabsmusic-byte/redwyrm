import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchEngine } from './lib/search.js';
import { Assistant } from './lib/assistant.js';
import { loadLocal, syncRemote, storageUsed } from './lib/db.js';
import { makeT, detectLang } from './i18n.js';
import { CardSheet } from './components.jsx';
import { SearchView, AssistantView, InfoView } from './views.jsx';

const TABS = [
  ['search', '⌕'],
  ['assistant', '✦'],
  ['info', 'ⓘ'],
];

export default function App() {
  const [lang, setLangState] = useState(detectLang);
  const t = useMemo(() => makeT(lang), [lang]);
  const [tab, setTab] = useState(() => sessionStorage.getItem('pw.tab') || 'search');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState({ busy: false, progress: 0, error: null, first: false });
  const [open, setOpen] = useState(null);
  const [seed, setSeed] = useState(null);
  const [usage, setUsage] = useState(null);

  const setLang = (l) => { setLangState(l); try { localStorage.setItem('pw.lang', l); } catch {} };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { sessionStorage.setItem('pw.tab', tab); window.scrollTo(0, 0); }, [tab]);

  const sync = useCallback(async (l) => {
    setStatus((s) => ({ ...s, busy: true, progress: 0, error: null }));
    try {
      const r = await syncRemote(l, (p) => setStatus((s) => ({ ...s, progress: p })));
      if (r.updated) setData(await loadLocal(l));
      setStatus({ busy: false, progress: 1, error: null, first: false });
    } catch (e) {
      setStatus((s) => ({ ...s, busy: false, error: navigator.onLine ? String(e.message || e) : null }));
    }
    setUsage(await storageUsed());
  }, []);

  // avvio: prima i dati locali (offline), poi controllo aggiornamenti in background
  useEffect(() => {
    let alive = true;
    (async () => {
      const local = await loadLocal(lang).catch(() => null);
      if (!alive) return;
      if (local) setData(local);
      else setStatus((s) => ({ ...s, first: true }));
      if (navigator.onLine) sync(lang);
      setUsage(await storageUsed());
    })();
    return () => { alive = false; };
  }, [lang, sync]);

  const engine = useMemo(() => {
    if (!data) return null;
    const ltext = Object.fromEntries((data.names || []).map(([id, n, tl, tx]) => [id, [n, tl, tx]]));
    return new SearchEngine({ cards: data.cards, dict: data.dict, lnames: data.lnames, ltext });
  }, [data]);
  const assistant = useMemo(() => (engine ? new Assistant(engine, data.combos) : null), [engine, data]);
  const ltext = engine?.ltext;

  const onOpen = useCallback((c) => setOpen(c), []);
  const onClose = useCallback(() => setOpen(null), []);
  const onAdvise = (c) => { setOpen(null); setSeed(c); setTab('assistant'); };

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="dots"><i className="m-w" /><i className="m-u" /><i className="m-b" /><i className="m-r" /><i className="m-g" /></span>PLANESWALK</div>
        {status.busy && <div className="sync" title={t('downloading')}>{Math.round(status.progress * 100)}%</div>}
      </header>

      <main>
        {!engine ? (
          <div className="boot">
            <div className="spark">✦</div>
            <p>{status.first ? t('firstRun') : t('noData')}</p>
            {status.busy && <div className="bar"><div style={{ width: `${status.progress * 100}%` }} /></div>}
            {status.error && <p className="err">{status.error}</p>}
            {!status.busy && <button className="btn primary" onClick={() => sync(lang)}>↻ {t('updateNow')}</button>}
          </div>
        ) : tab === 'search' ? (
          <SearchView engine={engine} ltext={ltext} t={t} onOpen={onOpen} />
        ) : tab === 'assistant' ? (
          <AssistantView assistant={assistant} ltext={ltext} lang={lang} t={t} onOpen={onOpen} seed={seed} clearSeed={() => setSeed(null)} />
        ) : null}
        {tab === 'info' && <InfoView t={t} lang={lang} setLang={setLang} status={status} manifest={data?.manifest} onUpdate={() => sync(lang)} usage={usage} />}
      </main>

      <nav className="tabs">
        {TABS.map(([id, ico]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <span className="ico">{ico}</span>
            <span>{t(id)}</span>
          </button>
        ))}
      </nav>

      {open && (
        <CardSheet card={open} ltext={ltext} lang={lang} t={t} onClose={onClose} onAdvise={onAdvise}
          comboCount={assistant?.comboByCard.get(open.id)?.length || 0} />
      )}
    </div>
  );
}
