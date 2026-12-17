// Fotocamera: inquadri la carta, l'app legge il nome (sul dispositivo), poi riconosce l'edizione
// (riga del collezionista + confronto con le immagini di tutte le stampe). Nulla viene aggiunto senza conferma,
// tranne in modalità rapida quando nome ed edizione sono entrambi certi.
import React, { useEffect, useRef, useState } from 'react';
import { cardImg, printImg } from './lib/art.js';
import { recognizeCard, matchName } from './lib/scan.js';
import { identifyEdition, setNamesMap, P } from './lib/edition.js';

const CARD_RATIO = 63 / 88;
const SURE = 0.92; // nome: somiglianza minima per la modalità rapida (con distacco netto dalla seconda carta)
const OK = 0.75; // nome: sotto questa soglia la lettura è incerta
export const CARD_LANGS = ['en', 'it', 'es', 'fr', 'de', 'pt', 'ja'];
const LANG_LABEL = { en: 'English', it: 'Italiano', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ja: '日本語' };

/** Riquadro della carta dentro un'immagine w×h: alto l'80%, centrato. */
function cardBox(w, h) {
  let bh = h * 0.8, bw = bh * CARD_RATIO;
  if (bw > w * 0.9) { bw = w * 0.9; bh = bw / CARD_RATIO; }
  return { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh };
}
/** Dati dell'edizione da salvare nella collezione. */
export const printInfo = (row, foil) => (row ? { pid: row[P.id], set: row[P.set], cn: String(row[P.cn]), eur: foil ? row[P.eurFoil] ?? null : row[P.eur] ?? null } : { pid: '', set: '', cn: '', eur: null });

/**
 * Scelta dell'edizione: stampe ordinate dalla più probabile; quella certa è evidenziata.
 * onChoose(row|null, lang) — null = "edizione non nota".
 */
export function EditionPicker({ card, t, ltext, shot, lang: lang0 = '', foil, onChoose, onCancel, auto }) {
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [lang, setLang] = useState(lang0 || 'en');
  const [sets, setSets] = useState({});
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    setRes(null); setErr('');
    setNamesMap().then((m) => live && setSets(m || {}));
    identifyEdition(card, shot, lang0).then((r) => {
      if (!live) return;
      setRes(r);
      if (auto && r.sure && lang0) onChoose(r.sure, lang0); // modalità rapida: solo con edizione e lingua certe
    }).catch(() => live && setErr(t('ed_err')));
    return () => { live = false; };
  }, [card.id, shot]); // eslint-disable-line
  const list = res ? (all ? res.list : res.list.slice(0, 8)) : [];
  const price = (row) => (foil ? row[P.eurFoil] ?? row[P.eur] : row[P.eur] ?? row[P.eurFoil]);
  return (
    <div className="edition-pick">
      <h3>{t('ed_title')}: {ltext?.[card.id]?.[0] || card.n}</h3>
      <label className="ed-lang">{t('ed_lang')}{' '}
        <select value={lang} onChange={(e) => setLang(e.target.value)}>
          {CARD_LANGS.map((l) => <option key={l} value={l}>{LANG_LABEL[l]}</option>)}
        </select>
        {!lang0 && <small className="note"> {t('ed_langCheck')}</small>}
      </label>
      {!res && !err && <p className="note">{t('ed_loading')}</p>}
      {err && <p className="err">{err}</p>}
      {res && (
        <>
          {res.sure ? <p className="ok-line">✓ {t(`ed_sure_${res.reason}`)}</p> : res.list.length > 1 && <p className="note warn">{shot ? t('ed_unsure') : t('ed_choose')}</p>}
          {res.read?.trim() && <p className="note">{t('sc_read')}: «{res.read.replace(/\s+/g, ' ').trim()}»</p>}
          <div className="scan-cands">
            {list.map(({ row, score }) => (
              <button key={row[P.id]} className={`scan-cand ${res.sure === row ? 'on' : ''}`} onClick={() => onChoose(row, lang)}>
                <img src={printImg(row[P.id], 'small')} alt="" loading="lazy" />
                <span>
                  <strong>{sets[row[P.set]]?.[0] || row[P.set].toUpperCase()}</strong>
                  <small>{row[P.set].toUpperCase()} · #{row[P.cn]} · {String(row[P.date]).slice(0, 4)}{row[P.lang] ? ` · ${row[P.lang]}` : ''}</small>
                  <small>{score != null ? `${t('ed_similar')} ${Math.round(score * 100)}%` : ''}{price(row) != null ? `${score != null ? ' · ' : ''}€${price(row).toFixed(2)}` : ''}</small>
                </span>
                <span className="btn primary">＋</span>
              </button>
            ))}
          </div>
          {!all && res.list.length > 8 && <button className="btn ghost" onClick={() => setAll(true)}>{t('eh_more', { n: res.list.length - 8 })}</button>}
        </>
      )}
      <div className="actions">
        <button className="btn" onClick={() => onChoose(null, lang)}>{t('ed_unknown')}</button>
        {onCancel && <button className="btn ghost" onClick={onCancel}>{t('back')}</button>}
      </div>
    </div>
  );
}

/**
 * @param editions true = dopo il nome si sceglie l'edizione (collezione); false = basta la carta (mazzi)
 * @param onPick (card, { foil, print: row|null, lang }) => Promise<string> messaggio
 */
export function Scanner({ engine, ltext, t, target, onPick, onClose, editions = false }) {
  const video = useRef(null);
  const [stream, setStream] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState('');
  const [res, setRes] = useState(null); // { text, matches }
  const [shot, setShot] = useState(null); // { source, box } dell'ultima foto
  const [stage, setStage] = useState(null); // { card, lang, shot, auto } scelta dell'edizione
  const [fast, setFast] = useState(() => localStorage.getItem('rw.scanFast') === '1');
  const [foil, setFoil] = useState(false);
  const [added, setAdded] = useState([]);
  const [q, setQ] = useState('');
  const [dims, setDims] = useState(null);

  useEffect(() => {
    let st = null, live = true;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setErr(t('sc_noCamera')); return; }
      try {
        st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (!live) { st.getTracks().forEach((x) => x.stop()); return; }
        setStream(st);
      } catch (e) { setErr(e?.name === 'NotAllowedError' ? t('sc_denied') : t('sc_noCamera')); }
    })();
    document.body.classList.add('noscroll');
    return () => { live = false; st?.getTracks().forEach((x) => x.stop()); document.body.classList.remove('noscroll'); };
  }, []); // eslint-disable-line
  useEffect(() => { if (video.current && stream) { video.current.srcObject = stream; video.current.play().catch(() => {}); } }, [stream]);

  const progress = (m) => {
    if (m.status === 'recognizing text') setLoading('');
    else if (m.status) setLoading(`${t('sc_loading')} ${m.progress ? `${Math.round(m.progress * 100)}%` : ''}`);
  };
  const done = async (card, row, lang) => {
    const msg = await onPick(card, { foil, print: row, lang });
    setAdded((l) => [{ card, foil, row, lang, msg, at: Date.now() }, ...l].slice(0, 30));
    setRes(null); setQ(''); setStage(null);
  };
  const choose = (card, lang, fromShot, auto = false) => {
    if (!editions) return done(card, null, lang);
    setStage({ card, lang, shot: fromShot, auto });
  };
  const read = async (source, w, h, box) => {
    setBusy(true); setRes(null); setStage(null);
    try {
      const r = await recognizeCard(engine, source, w, h, box, progress);
      const s = { source, box };
      setShot(s);
      setRes(r);
      const [a, b] = r.matches;
      const nameSure = a && a.score >= SURE && (!b || a.score - b.score >= 0.1);
      if (fast && nameSure) choose(a.card, a.lang, s, true);
    } catch (e) { console.error(e); setErr(t('sc_readErr')); }
    setLoading(''); setBusy(false);
  };
  const shootNow = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth; cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0);
    await read(cv, cv.width, cv.height, cardBox(cv.width, cv.height));
  };
  // foto dalla galleria o dalla fotocamera del sistema: la carta deve riempire la foto
  const fromFile = async (file) => {
    if (!file) return;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) { setErr(t('sc_readErr')); return; }
    const w = bmp.width, h = bmp.height;
    let bw = w, bh = w / CARD_RATIO;
    if (bh > h) { bh = h; bw = h * CARD_RATIO; }
    await read(bmp, w, h, { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh });
  };
  const typed = q.trim().length >= 2 ? matchName(engine, q, 6).filter((x) => x.score >= 0.5) : [];
  const nm = (c) => ltext?.[c.id]?.[0] || c.n;
  const box = dims && cardBox(dims.w, dims.h);

  return (
    <div className="sheet-wrap scan-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet scanner" role="dialog" aria-label={t('sc_title')}>
        <button className="sheet-close" onClick={onClose} aria-label={t('close')}>✕</button>
        <h2>📷 {t('sc_title')}</h2>
        <p className="note">{t('sc_target', { name: target })}</p>
        {err ? <p className="err">{err}</p> : (
          <div className="scan-view" style={dims ? { aspectRatio: `${dims.w} / ${dims.h}` } : undefined}>
            <video ref={video} playsInline muted onLoadedMetadata={(e) => setDims({ w: e.target.videoWidth, h: e.target.videoHeight })} />
            {box && (
              <svg className="scan-guide" viewBox={`0 0 ${dims.w} ${dims.h}`} preserveAspectRatio="none" aria-hidden="true">
                <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={box.w * 0.045} />
                <rect className="scan-title" x={box.x + box.w * 0.05} y={box.y + box.h * 0.035} width={box.w * 0.9} height={box.h * 0.075} />
                {editions && <rect className="scan-title" x={box.x + box.w * 0.03} y={box.y + box.h * 0.9} width={box.w * 0.5} height={box.h * 0.09} />}
              </svg>
            )}
          </div>
        )}
        <div className="actions">
          {!err && <button className="btn primary" onClick={shootNow} disabled={busy || !stream}>{busy ? '…' : `◉ ${t('sc_shoot')}`}</button>}
          <label className="btn">
            🖼 {t('sc_file')}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        {loading && <p className="note">{loading}</p>}

        {stage ? (
          <EditionPicker key={`${stage.card.id}:${added.length}`} card={stage.card} t={t} ltext={ltext} shot={stage.shot} lang={stage.lang} foil={foil} auto={stage.auto && fast}
            onChoose={(row, lang) => done(stage.card, row, lang)} onCancel={() => setStage(null)} />
        ) : res && (
          <div className="scan-res">
            {res.matches.length && res.matches[0].score >= OK ? <h3>{t('sc_found')}</h3> : <h3 className="warn">{t('sc_unsure')}</h3>}
            <p className="note">{t('sc_read')}: «{res.text.trim() || '—'}»</p>
            <div className="scan-cands">
              {res.matches.slice(0, 4).map((m) => (
                <button key={m.card.id} className="scan-cand" onClick={() => choose(m.card, m.lang, shot)}>
                  {m.card.img?.s && <img src={cardImg(m.card, 's')} alt="" loading="lazy" />}
                  <span><strong>{nm(m.card)}</strong>{nm(m.card) !== m.card.n && <small>{m.card.n}</small>}<small>{Math.round(m.score * 100)}%</small></span>
                  <span className="btn primary">{editions ? '›' : '＋'}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="check"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> {t('sc_foil')}</label>
        <label className="check"><input type="checkbox" checked={fast} onChange={(e) => { setFast(e.target.checked); try { localStorage.setItem('rw.scanFast', e.target.checked ? '1' : '0'); } catch {} }} /> {editions ? t('sc_fastEd') : t('sc_fast')}</label>
        <p className="note">{editions ? t('sc_hintEd') : t('sc_hint')}</p>
        {!stage && (
          <>
            <div className="searchbar">
              <span className="search-ico">⌕</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('sc_type')} autoCapitalize="off" autoCorrect="off" spellCheck="false" />
            </div>
            {typed.length > 0 && (
              <div className="scan-cands">
                {typed.map((m) => (
                  <button key={m.card.id} className="scan-cand" onClick={() => choose(m.card, m.lang, null)}>
                    {m.card.img?.s && <img src={cardImg(m.card, 's')} alt="" loading="lazy" />}
                    <span><strong>{nm(m.card)}</strong>{nm(m.card) !== m.card.n && <small>{m.card.n}</small>}</span>
                    <span className="btn primary">{editions ? '›' : '＋'}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {added.length > 0 && (
          <div className="scan-added">
            <h3>{t('sc_added')} · {added.length}</h3>
            <ul>{added.map((a) => <li key={a.at}>✓ {nm(a.card)}{a.row ? ` · ${a.row[P.set].toUpperCase()} #${a.row[P.cn]}` : editions ? ` · ${t('ed_unknownShort')}` : ''}{a.lang && a.lang !== 'en' ? ` · ${a.lang}` : ''}{a.foil ? ' ✦' : ''}{a.msg ? ` — ${a.msg}` : ''}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
