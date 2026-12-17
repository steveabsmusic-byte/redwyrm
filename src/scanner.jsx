// Fotocamera: inquadri la carta, l'app legge il nome (sul dispositivo) e propone la carta da aggiungere.
// Nulla viene aggiunto senza conferma, tranne in modalità rapida quando la lettura è quasi certa.
import React, { useEffect, useRef, useState } from 'react';
import { cardImg } from './lib/art.js';
import { recognizeCard, matchName } from './lib/scan.js';

const CARD_RATIO = 63 / 88;
const SURE = 0.92; // modalità rapida: aggiunge da sola solo sopra questa somiglianza e con un distacco netto dalla seconda
const OK = 0.75; // sotto questa soglia la lettura è incerta

/** Riquadro della carta dentro un'immagine w×h: alto l'80%, centrato. */
function cardBox(w, h) {
  let bh = h * 0.8, bw = bh * CARD_RATIO;
  if (bw > w * 0.9) { bw = w * 0.9; bh = bw / CARD_RATIO; }
  return { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh };
}

export function Scanner({ engine, ltext, t, target, onPick, onClose }) {
  const video = useRef(null);
  const [stream, setStream] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState('');
  const [res, setRes] = useState(null); // { text, matches }
  const [fast, setFast] = useState(() => localStorage.getItem('rw.scanFast') === '1');
  const [foil, setFoil] = useState(false);
  const [added, setAdded] = useState([]); // carte aggiunte in questa sessione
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
  const read = async (source, w, h, box) => {
    setBusy(true); setRes(null);
    try {
      const r = await recognizeCard(engine, source, w, h, box, progress);
      setRes(r);
      const [a, b] = r.matches;
      if (fast && a && a.score >= SURE && (!b || a.score - b.score >= 0.1)) await pick(a.card);
    } catch (e) { console.error(e); setErr(t('sc_readErr')); }
    setLoading(''); setBusy(false);
  };
  const shoot = async () => {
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
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode().catch(() => {});
    const w = img.naturalWidth, h = img.naturalHeight;
    // carta in verticale che riempie la foto: il riquadro è la foto intera (ritagliata al formato carta)
    let bw = w, bh = w / CARD_RATIO;
    if (bh > h) { bh = h; bw = h * CARD_RATIO; }
    await read(img, w, h, { x: (w - bw) / 2, y: (h - bh) / 2, w: bw, h: bh });
    URL.revokeObjectURL(img.src);
  };
  const pick = async (card) => {
    const msg = await onPick(card, { foil });
    setAdded((l) => [{ card, foil, msg, at: Date.now() }, ...l].slice(0, 30));
    setRes(null); setQ('');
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
              </svg>
            )}
          </div>
        )}
        <div className="actions">
          {!err && <button className="btn primary" onClick={shoot} disabled={busy || !stream}>{busy ? '…' : `◉ ${t('sc_shoot')}`}</button>}
          <label className="btn">
            🖼 {t('sc_file')}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        {loading && <p className="note">{loading}</p>}

        {res && (
          <div className="scan-res">
            {res.matches.length && res.matches[0].score >= OK ? <h3>{t('sc_found')}</h3> : <h3 className="warn">{t('sc_unsure')}</h3>}
            <p className="note">{t('sc_read')}: «{res.text.trim() || '—'}»</p>
            <div className="scan-cands">
              {res.matches.slice(0, 4).map((m) => (
                <button key={m.card.id} className="scan-cand" onClick={() => pick(m.card)}>
                  {m.card.img?.s && <img src={cardImg(m.card, 's')} alt="" loading="lazy" />}
                  <span><strong>{nm(m.card)}</strong>{nm(m.card) !== m.card.n && <small>{m.card.n}</small>}<small>{Math.round(m.score * 100)}%</small></span>
                  <span className="btn primary">＋</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="check"><input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> {t('sc_foil')}</label>
        <label className="check"><input type="checkbox" checked={fast} onChange={(e) => { setFast(e.target.checked); try { localStorage.setItem('rw.scanFast', e.target.checked ? '1' : '0'); } catch {} }} /> {t('sc_fast')}</label>
        <p className="note">{t('sc_hint')}</p>
        <div className="searchbar">
          <span className="search-ico">⌕</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('sc_type')} autoCapitalize="off" autoCorrect="off" spellCheck="false" />
        </div>
        {typed.length > 0 && (
          <div className="scan-cands">
            {typed.map((m) => (
              <button key={m.card.id} className="scan-cand" onClick={() => pick(m.card)}>
                {m.card.img?.s && <img src={cardImg(m.card, 's')} alt="" loading="lazy" />}
                <span><strong>{nm(m.card)}</strong>{nm(m.card) !== m.card.n && <small>{m.card.n}</small>}</span>
                <span className="btn primary">＋</span>
              </button>
            ))}
          </div>
        )}

        {added.length > 0 && (
          <div className="scan-added">
            <h3>{t('sc_added')} · {added.length}</h3>
            <ul>{added.map((a) => <li key={a.at}>✓ {nm(a.card)}{a.foil ? ' ✦' : ''}{a.msg ? ` — ${a.msg}` : ''}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
