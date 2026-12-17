import { PrintsSection } from './prints.jsx';
import { printImg, preferredPrint, cardImg } from './lib/art.js';
import { cardMarketPrices, marketUrl, money, getPriceSettings } from './lib/prices.js';
import React, { useEffect, useState } from 'react';

const FORMAT_NAMES = {
  standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', legacy: 'Legacy', vintage: 'Vintage', commander: 'Commander',
  pauper: 'Pauper', brawl: 'Brawl', standardbrawl: 'Standard Brawl', historic: 'Historic', timeless: 'Timeless', oathbreaker: 'Oathbreaker',
  predh: 'PreDH', paupercommander: 'Pauper EDH', premodern: 'Premodern', penny: 'Penny', duel: 'Duel', oldschool: 'Old School', gladiator: 'Gladiator', future: 'Future', alchemy: 'Alchemy',
};
export const MAIN_FORMATS = ['commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'brawl'];
export const fmtName = (f) => FORMAT_NAMES[f] || f;

// ---------- simboli di mana ----------
function Pip({ sym }) {
  const s = sym.toUpperCase();
  const parts = s.split('/');
  const colorOf = (x) => ({ W: 'w', U: 'u', B: 'b', R: 'r', G: 'g', C: 'c', S: 'c' }[x] || 'n');
  let cls = 'pip ';
  let style;
  let label = s;
  if (s === 'T') { cls += 'pip-t'; label = '↷'; }
  else if (s === 'Q') { cls += 'pip-t'; label = '↶'; }
  else if (parts.length === 2 && parts[1] !== 'P') {
    const [a, b] = parts.map(colorOf);
    cls += 'pip-h';
    style = { background: `linear-gradient(135deg, var(--m-${a}) 50%, var(--m-${b}) 50%)` };
    label = '';
  } else if (parts[1] === 'P') { cls += `pip-${colorOf(parts[0])} pip-phy`; label = 'φ'; }
  else if (/^\d+$|^[XYZ]$/.test(s)) { cls += 'pip-n'; }
  else { cls += `pip-${colorOf(s)}`; label = s === 'S' ? '❄' : ''; }
  return <span className={cls} style={style} title={`{${sym}}`} aria-label={`{${sym}}`}>{label}</span>;
}
export function ManaCost({ cost }) {
  if (!cost) return null;
  return (
    <span className="mana">
      {cost.split(' // ').map((half, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="mana-sep">//</span>}
          {[...half.matchAll(/\{([^}]+)\}/g)].map((m, j) => <Pip key={j} sym={m[1]} />)}
        </React.Fragment>
      ))}
    </span>
  );
}
export function RulesText({ text }) {
  if (!text) return null;
  return (
    <div className="rules">
      {text.split('\n').map((line, i) =>
        line === '//' ? <hr key={i} /> : (
          <p key={i}>
            {line.split(/(\{[^}]+\}|\([^)]*\))/g).map((part, j) => {
              const m = part.match(/^\{([^}]+)\}$/);
              if (m) return <Pip key={j} sym={m[1]} />;
              if (/^\(.*\)$/.test(part)) return <i key={j} className="reminder">{part}</i>;
              return part;
            })}
          </p>
        )
      )}
    </div>
  );
}
export function ColorDots({ colors }) {
  const list = colors?.length ? colors : ['C'];
  return <span className="mana">{list.map((c) => <Pip key={c} sym={c} />)}</span>;
}

// ---------- tessera carta ----------
export function CardTile({ card, ltext, onOpen, badges, missing, onAdd, imgUrl, price }) {
  const local = ltext?.[card.id]?.[0];
  const [broken, setBroken] = useState(false);
  return (
    <button className={`tile ${missing ? 'tile-missing' : ''}`} onClick={() => onOpen(card)}>
      {card.img?.n && !broken ? (
        <img src={imgUrl || cardImg(card)} alt={card.n} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <div className="tile-text">
          <strong>{local || card.n}</strong>
          <ManaCost cost={card.mc} />
          <small>{card.tl}</small>
          {card.ot && <small className="tile-ot">{card.ot.slice(0, 140)}{card.ot.length > 140 ? '…' : ''}</small>}
        </div>
      )}
      <div className="tile-foot">
        <span className="tile-name">{local || card.n}</span>
        {(price ?? card.eur) != null && <span className="tile-price">€{(price ?? card.eur).toFixed(2)}</span>}
        {onAdd && (
          <span role="button" tabIndex={0} className="tile-add" aria-label="+"
            onClick={(e) => { e.stopPropagation(); onAdd(card); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onAdd(card); } }}>＋</span>
        )}
      </div>
      {badges?.length > 0 && (
        <div className="badges">
          {badges.slice(0, 3).map((b, i) => <span key={i} className={`badge badge-${b.kind}`}>{b.text}</span>)}
        </div>
      )}
    </button>
  );
}

// ---------- scheda dettaglio ----------
export function CardSheet({ card, ltext, lang, t, onClose, onAdvise, comboCount, addSlot, prices }) {
  const [face, setFace] = useState(0);
  const [broken, setBroken] = useState(false);
  const [print, setPrint] = useState(null); // stampa scelta nella sezione "Stampe e versioni"
  useEffect(() => {
    setFace(0);
    setBroken(false);
    setPrint(null);
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.classList.add('noscroll');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('noscroll'); };
  }, [card, onClose]);
  if (!card) return null;
  const local = ltext?.[card.id];
  const faces = card.faces;
  const pref = preferredPrint(card.id);
  const img = print ? printImg(print[0], 'normal', print[13] === 2 ? face : 0)
    : pref ? printImg(pref.id, 'normal', pref.dual ? face : 0)
      : faces?.[face]?.img || (face === 0 ? card.img?.n : null) || card.img?.n;
  const cm = card.buy?.cm || `https://www.cardmarket.com/en/Magic/Products/Search?searchString=${encodeURIComponent(card.n)}`;

  return (
    <div className="sheet-wrap" onClick={onClose} role="dialog" aria-modal="true" aria-label={card.n}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={onClose} aria-label={t('close')}>✕</button>
        <div className="sheet-img">
          {img && !broken ? <img src={img} alt={card.n} onError={() => setBroken(true)} /> : (
            <div className="tile-text big"><strong>{card.n}</strong><ManaCost cost={card.mc} /><small>{card.tl}</small></div>
          )}
          {faces?.some((f) => f.img) && (
            <button className="flip" onClick={() => setFace((f) => (f + 1) % faces.length)}>⟲ {t('flip')}</button>
          )}
        </div>

        <div className="sheet-body">
          <div className="sheet-title">
            <h2>{local?.[0] || card.n}</h2>
            <ManaCost cost={card.mc} />
          </div>
          {local?.[0] && local[0] !== card.n && <div className="en-name">{card.n}</div>}
          <div className="type-line">{card.tl}{card.p != null && <span className="pt">{card.p}/{card.t}</span>}{card.l != null && <span className="pt">◈ {card.l}</span>}</div>

          <section>
            <h3>{t('oracle')}</h3>
            {faces ? faces.map((f, i) => (
              <div key={i} className="face-block">
                <div className="face-name">{f.n} <ManaCost cost={f.mc} /></div>
                <div className="type-line small">{f.tl}{f.p != null && <span className="pt">{f.p}/{f.t}</span>}</div>
                <RulesText text={f.ot} />
              </div>
            )) : <RulesText text={card.ot} />}
          </section>

          {lang !== 'en' && local?.[2] && (
            <section>
              <h3>{t('printed')}</h3>
              <div className="type-line small">{local[1]}</div>
              <RulesText text={local[2]} />
              <p className="note">{t('printedNote')}</p>
            </section>
          )}

          {addSlot}
          <div className="actions">
            <button className="btn" onClick={() => onAdvise(card)}>✦ {t('adviseFor')}{comboCount ? ` · ${comboCount} ${t('combos').toLowerCase()}` : ''}</button>
          </div>

          <section>
            <h3>{t('prices')}</h3>
            {prices?.p?.[card.id] ? <MarketPrices prices={prices} card={card} t={t} lang={lang} /> : (
              <div className="prices">
                <span>{card.eur != null ? `${t('from')} €${card.eur.toFixed(2)}` : '€ —'}</span>
                <span>{card.usd != null ? `${t('from')} $${card.usd.toFixed(2)}` : '$ —'}</span>
              </div>
            )}
            <div className="buy">
              <a className="btn" href={cm} target="_blank" rel="noopener noreferrer">Cardmarket ↗</a>
              {card.buy?.tcg && <a className="btn" href={card.buy.tcg} target="_blank" rel="noopener noreferrer">TCGplayer ↗</a>}
              {card.sf && <a className="btn ghost" href={card.sf} target="_blank" rel="noopener noreferrer">Scryfall ↗</a>}
            </div>
          </section>

          <PrintsSection card={card} t={t} selected={print?.[0]} onSelect={(r) => { setPrint(r); setBroken(false); document.querySelector('.sheet')?.scrollTo({ top: 0, behavior: 'smooth' }); }} />

          <section>
            <h3>{t('legal')}</h3>
            <div className="chips">
              {MAIN_FORMATS.map((f) => (
                <span key={f} className={`chip ${card.leg?.includes(f) ? 'ok' : 'no'}`}>{fmtName(f)}</span>
              ))}
            </div>
          </section>
          <p className="note">{card.sn} · {card.sy || card.rel?.slice(0, 4)} · {card.r}</p>
        </div>
      </div>
    </div>
  );
}

/** Prezzi della carta su ogni mercato, dal più basso, con il link per comprarla lì. */
export function MarketPrices({ prices, card, t, lang }) {
  const set = getPriceSettings();
  const list = cardMarketPrices(prices, card.id, set.cur).filter((x) => set.markets.includes(x.id));
  if (!list.length) return <p className="note">{t('noMarketPrices')}</p>;
  const best = list[0].value;
  return (
    <div className="mkt">
      {list.map((x) => (
        <a key={x.id} className={`mkt-row ${x.value === best ? 'best' : ''}`} href={marketUrl(x.id, card.n, lang)} target="_blank" rel="noopener noreferrer">
          <span className="mkt-name">{x.name} <small>{x.region}</small></span>
          <span className="mkt-price">{money(x.value, set.cur)}{x.nativeCur !== set.cur && <small> ({money(x.native, x.nativeCur)})</small>}</span>
          <span className="mkt-go">{x.value === best ? `★ ${t('cheapest')}` : ''} ↗</span>
        </a>
      ))}
      <p className="note">{t('pricesNote', { d: prices.date || '—' })}</p>
    </div>
  );
}
