// Stampe, ristampe e versioni alternative di una carta.
import React, { useEffect, useMemo, useState } from 'react';
import { getPrints, getSets } from './lib/db.js';
import { printImg, preferredPrint, setPreferredPrint } from './lib/art.js';

const FLAG = { B: 'borderless', S: 'showcase', X: 'extended', F: 'fullart', E: 'etched', P: 'promo', T: 'textless', R: 'retro', N: 'serial' };
const FILTERS = ['all', 'art', 'B', 'S', 'X', 'F', 'E', 'R', 'P', 'lang'];
const RAR = { c: 'C', u: 'U', r: 'R', m: 'M', s: 'S', b: 'B' };

export function PrintsSection({ card, t, onSelect, selected }) {
  const [rows, setRows] = useState(null);
  const [sets, setSets] = useState({});
  const [err, setErr] = useState(false);
  const [filter, setFilter] = useState('all');
  const [byArt, setByArt] = useState(false);
  const [pref, setPref] = useState(() => preferredPrint(card.id));
  useEffect(() => {
    let alive = true;
    setRows(null); setErr(false); setFilter('all');
    Promise.all([getPrints(card.id), getSets()]).then(([p, s]) => { if (alive) { setRows(p); setSets(s); } }).catch(() => alive && setErr(true));
    setPref(preferredPrint(card.id));
    return () => { alive = false; };
  }, [card.id]);

  const arts = useMemo(() => {
    const m = new Map();
    for (const r of rows || []) (m.get(r[11]) || m.set(r[11], []).get(r[11])).push(r);
    return m;
  }, [rows]);
  // l'illustrazione "classica" è quella ristampata più volte
  const mainArt = useMemo(() => [...arts.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0], [arts]);

  if (err) return <section><h3>{t('printsTitle')}</h3><p className="note">{t('online')}</p></section>;
  if (!rows) return <section><h3>{t('printsTitle')}</h3><p className="note">…</p></section>;
  if (!rows.length) return null;

  const counts = Object.fromEntries(FILTERS.map((f) => [f, rows.filter((r) => match(r, f)).length]));
  function match(r, f) {
    if (f === 'all') return true;
    if (f === 'art') return r[11] !== mainArt;
    if (f === 'lang') return !!r[12];
    return r[5].includes(f);
  }
  let list = rows.filter((r) => match(r, filter));
  if (byArt) { const seen = new Set(); list = list.filter((r) => !seen.has(r[11]) && seen.add(r[11])); }
  const price = (r) => (r[6] != null ? `€${r[6].toFixed(2)}` : r[7] != null ? `€${r[7].toFixed(2)} ✦` : r[8] != null ? `$${r[8].toFixed(2)}` : r[9] != null ? `$${r[9].toFixed(2)} ✦` : '');
  const sel = selected ? rows.find((r) => r[0] === selected) : null;

  return (
    <section className="prints">
      <h3>{t('printsTitle')} · {rows.length} <small className="muted">· {t('nArts', { n: arts.size })}</small></h3>
      <div className="chips">
        {FILTERS.filter((f) => f === 'all' || counts[f]).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>{t(`pf_${f}`)} <small>{counts[f]}</small></button>
        ))}
        <button className={`chip ${byArt ? 'on' : ''}`} onClick={() => setByArt(!byArt)}>🖼 {t('oneEachArt')}</button>
      </div>
      {sel && (
        <div className="print-detail">
          <div><b>{sets[sel[1]]?.[0] || sel[1].toUpperCase()}</b> <span className="muted">({sel[1].toUpperCase()} #{sel[2]} · {RAR[sel[3]] || sel[3]} · {(sel[4] || '').slice(0, 4)}{sel[12] ? ` · ${sel[12].toUpperCase()}` : ''})</span></div>
          <div className="muted">🖌 {sel[10]}{sel[5] ? ` · ${[...sel[5]].filter((c) => FLAG[c]).map((c) => t(`pf_${c}`)).join(', ')}` : ''}</div>
          <div>{sel[6] != null && <>€{sel[6].toFixed(2)} </>}{sel[7] != null && <>· foil €{sel[7].toFixed(2)} </>}{sel[8] != null && <>· ${sel[8].toFixed(2)} </>}{sel[9] != null && <>· foil ${sel[9].toFixed(2)}</>}</div>
          <div className="row wrap">
            {pref?.id === sel[0]
              ? <button className="chip on" onClick={() => { setPreferredPrint(card.id, null); setPref(null); }}>★ {t('artChosen')} ✕</button>
              : <button className="chip" onClick={() => { setPreferredPrint(card.id, sel); setPref(preferredPrint(card.id)); }}>☆ {t('useThisArt')}</button>}
            <a className="chip" href={`https://scryfall.com/card/${sel[1]}/${encodeURIComponent(sel[2])}`} target="_blank" rel="noopener noreferrer">Scryfall ↗</a>
          </div>
        </div>
      )}
      <div className="print-grid">
        {list.map((r) => (
          <button key={r[0]} className={`print ${selected === r[0] ? 'on' : ''} ${pref?.id === r[0] ? 'fav' : ''}`} onClick={() => onSelect(selected === r[0] ? null : r)}>
            <img src={printImg(r[0], 'small')} alt="" loading="lazy" />
            <span className="print-cap">
              <b>{r[1].toUpperCase()}</b> #{r[2]} · {(r[4] || '').slice(0, 4)}
              <span className="print-flags">{[...r[5]].filter((c) => FLAG[c]).map((c) => <i key={c}>{t(`pf_${c}`)}</i>)}{r[12] && <i>{r[12].toUpperCase()}</i>}{byArt && arts.get(r[11])?.length > 1 && <i>×{arts.get(r[11]).length}</i>}</span>
              <span className="print-price">{price(r)}</span>
            </span>
            {pref?.id === r[0] && <span className="print-star">★</span>}
          </button>
        ))}
      </div>
      <p className="note">{t('printsNote')}</p>
    </section>
  );
}
