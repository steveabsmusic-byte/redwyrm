// Vista del mazzo: lista, galleria, griglia o pile, raggruppata per tipo, curva, colore, rarità, prezzo o funzione.
import React, { useMemo, useState } from 'react';
import { ManaCost, ColorDots } from './components.jsx';
import { isLand } from './lib/deckstats.js';
import { cardImg } from './lib/art.js';

const TYPE_ORDER = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land', 'Other'];
const typeOf = (c) => (isLand(c) ? 'Land' : TYPE_ORDER.find((x) => new RegExp(`\\b${x}\\b`).test((c.tl || '').split(' // ')[0])) || 'Other');
const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G', 'M', 'C', 'L'];
const RARITY_ORDER = ['mythic', 'rare', 'uncommon', 'common', 'special', 'bonus'];
const PRICE_TIERS = [[0, 1], [1, 5], [5, 20], [20, 50], [50, Infinity]];
const ROLE_ORDER = ['ramp', 'draw', 'removal', 'wipe', 'counter', 'protect', 'tutor', 'win', 'other', 'land'];
const ROLE_RE = {
  wipe: /\b(destroy|exile) all\b|\bdeals? \d+ damage to each creature\b|\beach player sacrifices\b|\ball creatures get -\d+\/-\d+/,
  removal: /\b(destroy|exile) target\b|\bdeals? (\d+|x) damage to (any target|target creature|target planeswalker)|\btarget creature gets -\d+\/-\d+|\breturn target nonland permanent\b|\bfights? target\b/,
  counter: /\bcounter target\b/,
  ramp: /\badd \{|\badd one mana\b|\bsearch your library for [^.]*\bland\b|\bput [^.]*\bland cards? [^.]*onto the battlefield\b|\bcreate [^.]*treasure\b/,
  draw: /\bdraws? (a|an|two|three|four|x|that many|\w+) cards?\b|\binvestigate\b|\bscry \d\b|\bsurveil \d\b/,
  tutor: /\bsearch your library for (a|an|up to) (?!basic land)(?![^.]*\bland card)/,
  protect: /\b(hexproof|indestructible|protection from|phase out|shroud)\b/,
  win: /\byou win the game\b|\beach opponent loses \d+ life\b|\bdouble strike\b|\binfinite\b/,
};
const roleOf = (c) => {
  if (isLand(c)) return 'land';
  const ot = (c.ot || '').toLowerCase().replace(/\([^)]*\)/g, '');
  for (const r of ['wipe', 'counter', 'removal', 'ramp', 'tutor', 'draw', 'protect', 'win']) if (ROLE_RE[r].test(ot)) return r;
  return 'other';
};
const colorKey = (c) => (isLand(c) ? 'L' : !c.c?.length ? 'C' : c.c.length > 1 ? 'M' : c.c[0]);
const priceKey = (c) => { if (c.eur == null) return 'none'; const i = PRICE_TIERS.findIndex(([a, b]) => c.eur >= a && c.eur < b); return String(i); };
const mvKey = (c) => (isLand(c) ? 'L' : String(Math.min(7, Math.floor(c.mv || 0))));

const GROUPS = {
  type: { key: typeOf, order: TYPE_ORDER },
  curve: { key: mvKey, order: ['0', '1', '2', '3', '4', '5', '6', '7', 'L'] },
  color: { key: colorKey, order: COLOR_ORDER },
  rarity: { key: (c) => (isLand(c) && /Basic/.test(c.tl) ? 'basic' : c.r || 'common'), order: [...RARITY_ORDER, 'basic'] },
  price: { key: priceKey, order: ['4', '3', '2', '1', '0', 'none'] },
  role: { key: roleOf, order: ROLE_ORDER },
  none: { key: () => 'all', order: ['all'] },
};
const SORTS = {
  mv: (a, b) => (a.mv || 0) - (b.mv || 0) || a.n.localeCompare(b.n),
  name: (a, b) => a.n.localeCompare(b.n),
  price: (a, b) => (b.eur ?? -1) - (a.eur ?? -1) || a.n.localeCompare(b.n),
};
const load = () => { try { return JSON.parse(localStorage.getItem('rw.deckView')) || {}; } catch { return {}; } };

export function DeckCards({ engine, deck, ltext, t, onOpen, onQty }) {
  const saved = load();
  const [view, setView] = useState(saved.view || 'list');
  const [group, setGroup] = useState(saved.group || 'type');
  const [sort, setSort] = useState(saved.sort || 'mv');
  const save = (o) => { try { localStorage.setItem('rw.deckView', JSON.stringify({ view, group, sort, ...o })); } catch {} };
  const setV = (v) => { setView(v); save({ view: v }); };
  const setG = (v) => { setGroup(v); save({ group: v }); };
  const setS = (v) => { setSort(v); save({ sort: v }); };

  const groups = useMemo(() => {
    const g = GROUPS[group];
    const out = {};
    for (const [id, qty] of Object.entries(deck.cards)) {
      const c = engine.byId.get(id);
      if (!c) continue;
      (out[g.key(c)] ||= []).push([c, qty]);
    }
    for (const k of Object.keys(out)) out[k].sort((a, b) => SORTS[sort](a[0], b[0]));
    return g.order.filter((k) => out[k]).map((k) => [k, out[k]]);
  }, [deck.cards, engine, group, sort]);

  const label = (k) => {
    if (group === 'type') return t(`T_${k}`);
    if (group === 'curve') return k === 'L' ? t('T_Land') : k === '7' ? t('mvN', { n: '7+' }) : t('mvN', { n: k });
    if (group === 'color') return { M: t('multicolor'), C: t('colorless'), L: t('T_Land') }[k] || null;
    if (group === 'rarity') return t(`R_${k}`);
    if (group === 'price') { if (k === 'none') return t('noPriceGroup'); const [a, b] = PRICE_TIERS[Number(k)]; return b === Infinity ? `€${a}+` : `€${a}–${b}`; }
    if (group === 'role') return t(`role_${k}`);
    return t('allCards');
  };
  const name = (c) => ltext?.[c.id]?.[0] || c.n;
  const sum = (list) => list.reduce((s, [, n]) => s + n, 0);
  const eur = (list) => list.reduce((s, [c, n]) => s + (c.eur || 0) * n, 0);
  const Qty = ({ c, n }) => (
    <span className="dv-qty">
      <button onClick={(e) => { e.stopPropagation(); onQty(c.id, n - 1); }} aria-label="−">−</button>
      <b>{n}</b>
      <button onClick={(e) => { e.stopPropagation(); onQty(c.id, n + 1); }} aria-label="+">＋</button>
    </span>
  );
  const Img = ({ c, n, cls }) => (
    <div className={`dv-card ${cls || ''}`} onClick={() => onOpen(c)} role="button" tabIndex={0}>
      <span className="dv-noimg">{name(c)}</span>
      {c.img?.n && <img src={cardImg(c, view === 'grid' ? 's' : 'normal')} alt="" draggable="false" onLoad={(e) => e.currentTarget.classList.add('ok')} onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
      {n > 1 && <span className="dv-badge">×{n}</span>}
      <Qty c={c} n={n} />
    </div>
  );

  const Bar = ({ value, set, opts }) => (
    <div className="seg">{opts.map(([v, l]) => <button key={v} className={value === v ? 'on' : ''} onClick={() => set(v)}>{l}</button>)}</div>
  );

  return (
    <section className="deck-view">
      <div className="dv-controls">
        <Bar value={view} set={setV} opts={[['list', `☰ ${t('viewList')}`], ['gallery', `▦ ${t('viewGallery')}`], ['grid', `▤ ${t('viewGrid')}`], ['stacks', `▥ ${t('viewStacks')}`]]} />
        <label className="dv-select"><span>{t('groupBy')}</span>
          <select value={group} onChange={(e) => setG(e.target.value)}>
            {['type', 'curve', 'color', 'role', 'rarity', 'price', 'none'].map((g) => <option key={g} value={g}>{t(`g_${g}`)}</option>)}
          </select>
        </label>
        <label className="dv-select"><span>{t('sortBy')}</span>
          <select value={sort} onChange={(e) => setS(e.target.value)}>
            {['mv', 'name', 'price'].map((g) => <option key={g} value={g}>{t(`s_${g}`)}</option>)}
          </select>
        </label>
      </div>

      {view === 'stacks' ? (
        <div className="dv-stacks">
          {groups.map(([k, list]) => (
            <div key={k} className="dv-stack">
              <h4>{group === 'color' && !label(k) ? <ColorDots colors={[k]} /> : label(k)} <small>{sum(list)}</small></h4>
              <div className="dv-pile">{list.map(([c, n]) => <Img key={c.id} c={c} n={n} cls="in-pile" />)}</div>
            </div>
          ))}
        </div>
      ) : groups.map(([k, list]) => (
        <div key={k} className="type-group">
          <h3>
            {group === 'color' && !label(k) ? <ColorDots colors={[k]} /> : label(k)} · {sum(list)}
            {eur(list) > 0 && <small className="dv-eur">€{eur(list).toFixed(2)}</small>}
          </h3>
          {view === 'list' ? (
            <ul className="card-rows">
              {list.map(([c, n]) => (
                <li key={c.id}>
                  <button className="qty" onClick={() => onQty(c.id, n - 1)} aria-label="−">−</button>
                  <span className="qn">{n}</span>
                  <button className="qty" onClick={() => onQty(c.id, n + 1)} aria-label="+">＋</button>
                  <button className="row-name" onClick={() => onOpen(c)}>{name(c)}</button>
                  <ManaCost cost={c.mc} />
                  {c.eur != null && <span className="row-price">€{(c.eur * n).toFixed(2)}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className={view === 'gallery' ? 'dv-gallery' : 'dv-grid'}>
              {list.map(([c, n]) => <Img key={c.id} c={c} n={n} />)}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
