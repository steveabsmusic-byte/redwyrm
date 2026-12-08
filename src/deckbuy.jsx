// Dove comprare il mazzo: totale su ogni mercato e combinazione più economica carta per carta.
import React, { useEffect, useMemo, useState } from 'react';
import { deckMarketCosts, getPriceSettings, money, marketName } from './lib/prices.js';

export function DeckBuy({ engine, deck, t }) {
  const [set, setSet] = useState(getPriceSettings);
  const [open, setOpen] = useState(null);
  useEffect(() => { const f = () => setSet(getPriceSettings()); window.addEventListener('rw-prices', f); return () => window.removeEventListener('rw-prices', f); }, []);
  const prices = engine.prices;
  const res = useMemo(() => (prices ? deckMarketCosts(prices, deck, set.cur, set.markets) : null), [prices, deck, set]);
  if (!prices || !res || !res.markets.length) return null;
  const total = deck.commander.length + Object.values(deck.cards).reduce((a, b) => a + b, 0);
  const complete = res.markets.filter((m) => !m.missing);
  const cheapestComplete = complete.length ? complete.reduce((a, b) => (b.total < a.total ? b : a)) : null;
  const listFor = (mid) => {
    const rows = [...deck.commander.map((id) => [id, 1]), ...Object.entries(deck.cards)].filter(([id]) => res.best.picks[id] === mid);
    return rows.map(([id, q]) => `${q} ${engine.byId.get(id)?.n || id}`).join('\n');
  };
  const copy = async (txt) => { try { await navigator.clipboard.writeText(txt); return true; } catch { return false; } };
  return (
    <section className="panel buy-panel">
      <h3>🛒 {t('whereToBuy')}</h3>
      <div className="mkt">
        {res.markets.map((m) => (
          <div key={m.id} className={`mkt-row static ${cheapestComplete?.id === m.id ? 'best' : ''}`}>
            <span className="mkt-name">{m.name} <small>{m.region}</small></span>
            <span className="mkt-price">{money(m.total, set.cur)}</span>
            <span className="mkt-go">{m.missing ? t('missingN', { n: m.missing, tot: total }) : cheapestComplete?.id === m.id ? `★ ${t('cheapest')}` : '✓'}</span>
          </div>
        ))}
      </div>
      <div className="best-mix">
        <div className="row between"><b>✦ {t('bestMix')}</b><b className="mkt-price">{money(res.best.total, set.cur)}</b></div>
        <p className="note">{t('bestMixHint')}{res.best.missing ? ` · ${t('missingN', { n: res.best.missing, tot: total })}` : ''}</p>
        <div className="mix-split">
          {Object.entries(res.best.by).sort((a, b) => b[1] - a[1]).map(([mid, v]) => (
            <button key={mid} className={`chip ${open === mid ? 'on' : ''}`} onClick={() => setOpen(open === mid ? null : mid)}>{marketName(mid)} · {money(v, set.cur)}</button>
          ))}
        </div>
        {open && (
          <div className="mix-list">
            <pre>{listFor(open)}</pre>
            <button className="btn" onClick={async () => { await copy(listFor(open)); }}>⧉ {t('copyList')} · {marketName(open)}</button>
          </div>
        )}
      </div>
      <p className="note">{t('pricesNote', { d: prices.date || '—' })}</p>
    </section>
  );
}
