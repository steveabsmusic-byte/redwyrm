import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchEngine } from './lib/search.js';
import { Assistant } from './lib/assistant.js';
import { loadLocal, syncRemote, storageUsed, AppOutdatedError } from './lib/db.js';
import { makeT, detectLang } from './i18n.js';
import { CardSheet } from './components.jsx';
import { SearchView, AssistantView, InfoView } from './views.jsx';
import { DecksView, AddToDeck } from './decks.jsx';
import { PlayView } from './play.jsx';
import { CommunityView } from './community.jsx';
import { CollectionView, AddToCollection, runSync } from './collection.jsx';
import { listDecks, saveDeck, fromShareCode } from './lib/decks.js';

const svg = (d) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const TABS = [
  // lente da alchimista
  ['search', svg(<><circle cx="10" cy="10" r="6" /><path d="M14.5 14.5 20 20" /><path d="M10 7v6M7 10h6" opacity=".6" /></>)],
  // baule dei mazzi
  ['decks', svg(<><rect x="3.5" y="8" width="17" height="11" rx="1.5" /><path d="M3.5 12h17" /><path d="M5 8a7 4 0 0 1 14 0" /><path d="M11 12v2.5h2V12" /></>)],
  // scrigno della collezione
  ['collection', svg(<><rect x="4" y="5" width="11" height="15" rx="1.5" /><path d="M8 3.5h10.5A1.5 1.5 0 0 1 20 5v13" /><path d="M7 9h5M7 12h5" opacity=".6" /></>)],
  // spade incrociate
  ['play', svg(<><path d="M5 4l9.5 9.5M4 5l1-1" /><path d="M19 4 9.5 13.5M20 5l-1-1" /><path d="M7.5 14.5l2 2M14.5 14.5l-2 2" /><path d="M6 16l2 2-2.5 2.5L3.5 18.5 6 16ZM18 16l-2 2 2.5 2.5 2-2L18 16Z" /></>)],
  // boccale della locanda
  ['community', svg(<><path d="M6 8h10v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8Z" /><path d="M16 10h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2" /><path d="M6 8a3 3 0 0 1 3-3 3 3 0 0 1 5 0 2.5 2.5 0 0 1 2 3" /><path d="M9.5 12v5M12.5 12v5" opacity=".6" /></>)],
  // sfera di cristallo
  ['assistant', svg(<><circle cx="12" cy="10" r="6.5" /><path d="M9 8.5a3 3 0 0 1 3-2" /><path d="M6 20h12M8 20l1.2-3.6M16 20l-1.2-3.6" /></>)],
  // pergamena
  ['info', svg(<><path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8" /><path d="M7 4a2 2 0 0 0-2 2v1h4V6a2 2 0 0 0-2-2Z" /><path d="M8 20a2 2 0 0 1-2-2V7" /><path d="M11 9h5M11 12h5M11 15h3" /></>)],
];

// Se qualcosa si rompe, mai una pagina vuota: un messaggio e un pulsante per ricaricare.
export class SafeArea extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot">
        <p>Qualcosa è andato storto · Something went wrong</p>
        <button className="btn primary" onClick={() => location.reload()}>↻ Ricarica · Reload</button>
      </div>
    );
  }
}

export default function App() {
  const [lang, setLangState] = useState(detectLang);
  const t = useMemo(() => makeT(lang), [lang]);
  const [tab, setTab] = useState(() => sessionStorage.getItem('pw.tab') || 'search');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState({ busy: false, progress: 0, error: null, first: false });
  const [open, setOpen] = useState(null);
  const [seed, setSeed] = useState(null);
  const [usage, setUsage] = useState(null);
  const [decks, setDecks] = useState([]);
  const [openDeck, setOpenDeck] = useState(null);
  const [toast, setToast] = useState('');
  const refreshDecks = useCallback(async () => setDecks(await listDecks().catch(() => [])), []);
  useEffect(() => { refreshDecks(); }, [refreshDecks]);
  useEffect(() => { runSync().catch(() => {}); }, []); // collezione: unione con il cloud all'avvio (se c'è un account)

  const setLang = (l) => { setLangState(l); try { localStorage.setItem('pw.lang', l); } catch {} };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { sessionStorage.setItem('pw.tab', tab); window.scrollTo(0, 0); }, [tab]);

  const sync = useCallback(async (l) => {
    setStatus((s) => ({ ...s, busy: true, progress: 0, error: null }));
    try {
      const r = await syncRemote(
        l,
        (p) => setStatus((s) => ({ ...s, progress: p })),
        async () => setData(await loadLocal(l)) // carte pronte: la ricerca parte subito
      );
      if (r.updated) setData(await loadLocal(l)); // combo arrivate
      setStatus({ busy: false, progress: 1, error: null, first: false });
    } catch (e) {
      if (e instanceof AppOutdatedError) {
        // i dati online sono più nuovi del codice in memoria: aggiorna l'app e ricarica (una volta sola)
        if (!sessionStorage.getItem('pw.reloaded')) {
          sessionStorage.setItem('pw.reloaded', '1');
          try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
          location.reload();
          return;
        }
      }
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
    const e = new SearchEngine({ cards: data.cards, dict: data.dict, lnames: data.lnames, ltext });
    e.prices = data.prices; // prezzi per mercato (se già scaricati)
    return e;
  }, [data]);
  const assistant = useMemo(() => {
    if (!engine) return null;
    try {
      return new Assistant(engine, data.combos);
    } catch (e) {
      console.error('Combo non leggibili, il Saggio lavora senza combo:', e);
      return new Assistant(engine, []);
    }
  }, [engine, data]);
  const ltext = engine?.ltext;

  // mazzo ricevuto con un link (#deck=...): lo salva e lo apre
  useEffect(() => {
    if (!engine) return;
    const m = location.hash.match(/^#deck=(.+)$/);
    if (!m) return;
    (async () => {
      try {
        const d = fromShareCode(engine, m[1]);
        await saveDeck(d);
        await refreshDecks();
        setOpenDeck(d.id);
        setTab('decks');
        setToast(t('sharedImported'));
        setTimeout(() => setToast(''), 2500);
      } catch {}
      history.replaceState(null, '', location.pathname + location.search);
    })();
  }, [engine]); // eslint-disable-line

  const onOpen = useCallback((c) => setOpen(c), []);
  const onClose = useCallback(() => setOpen(null), []);
  const onAdvise = (c) => { setOpen(null); setSeed(c); setTab('assistant'); };

  return (
    <div className="app">
      <div className="candle-light" aria-hidden="true" />
      <div className="embers" aria-hidden="true">{Array.from({ length: 13 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
      <header className="top scales">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
          <div>REDWYRM<small>{t('tagline')}</small></div>
        </div>
        {status.busy && <div className="sync" title={t('downloading')}>{Math.round(status.progress * 100)}%</div>}
      </header>

      <main>
        {!engine ? (
          <div className="boot">
            <div className="spark"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" /></div>
            <p>{status.first ? t('firstRun') : t('noData')}</p>
            {status.busy && <div className="bar"><div style={{ width: `${status.progress * 100}%` }} /></div>}
            {status.error && <p className="err">{status.error}</p>}
            {!status.busy && <button className="btn primary" onClick={() => sync(lang)}>↻ {t('updateNow')}</button>}
          </div>
        ) : tab === 'search' ? (
          <SearchView engine={engine} ltext={ltext} t={t} onOpen={onOpen} />
        ) : tab === 'decks' ? (
          <DecksView engine={engine} assistant={assistant} ltext={ltext} lang={lang} t={t} decks={decks} refresh={refreshDecks} openId={openDeck} setOpenId={setOpenDeck} onOpen={onOpen} />
        ) : tab === 'collection' ? (
          <CollectionView engine={engine} ltext={ltext} t={t} onOpen={onOpen} />
        ) : tab === 'play' ? (
          <PlayView engine={engine} decks={decks} ltext={ltext} t={t} onOpen={onOpen} />
        ) : tab === 'community' ? (
          <CommunityView engine={engine} decks={decks} refresh={refreshDecks} ltext={ltext} t={t} toast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500); }} />
        ) : tab === 'assistant' ? (
          <AssistantView assistant={assistant} ltext={ltext} lang={lang} t={t} onOpen={onOpen} seed={seed} clearSeed={() => setSeed(null)}
            onNewDeck={async (d) => { await saveDeck(d); await refreshDecks(); setOpenDeck(d.id); setTab('decks'); setToast(t('eh_created')); setTimeout(() => setToast(''), 2500); }} />
        ) : null}
        {tab === 'info' && <InfoView t={t} lang={lang} setLang={setLang} status={status} manifest={data?.manifest} onUpdate={() => sync(lang)} usage={usage} />}
      </main>

      {toast && <div className="toast floating">{toast}</div>}
      <nav className="tabs scales">
        {TABS.map(([id, ico]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <span className="ico">{ico}</span>
            <span>{t(id === 'community' ? 'communityTab' : id === 'assistant' ? 'assistantTab' : id === 'collection' ? 'collectionTab' : id)}</span>
          </button>
        ))}
      </nav>

      {open && (
        <CardSheet card={open} ltext={ltext} lang={lang} t={t} onClose={onClose} onAdvise={onAdvise} prices={engine?.prices}
          comboCount={assistant?.comboByCard.get(open.id)?.length || 0}
          addSlot={<><AddToDeck card={open} decks={decks} refresh={refreshDecks} t={t} ltext={ltext} /><AddToCollection card={open} t={t} ltext={ltext} /></>} />
      )}
    </div>
  );
}
