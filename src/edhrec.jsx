// Pannello EDHREC: carte più giocate con il comandante, per bracket, e "crea il mazzo" dal mazzo medio.
import React, { useEffect, useState } from 'react';
import { CardTile } from './components.jsx';
import { BRACKETS, commanderRecs, averageDeck, edhrecUrl } from './lib/edhrec.js';

const HEADER_KEY = {
  'New Cards': 'eh_new', 'Top Cards': 'eh_top', 'High Lift Cards': 'eh_lift', 'High Synergy Cards': 'eh_syn', 'Game Changers': 'eh_gc',
  Creatures: 'eh_creatures', Instants: 'eh_instants', Sorceries: 'eh_sorceries', 'Utility Artifacts': 'eh_artifacts',
  Enchantments: 'eh_enchantments', Planeswalkers: 'eh_pw', Battles: 'eh_battles', 'Utility Lands': 'eh_ulands', 'Mana Artifacts': 'eh_mana', Lands: 'eh_lands',
};
// le novità subito dopo le carte più giocate e in sinergia: sono quelle che è più facile non conoscere
const ORDER = ['High Synergy Cards', 'Top Cards', 'New Cards', 'Game Changers', 'Creatures', 'Instants', 'Sorceries', 'Mana Artifacts', 'Utility Artifacts', 'Enchantments', 'Planeswalkers', 'Battles', 'Utility Lands', 'Lands', 'High Lift Cards'];

export function EdhrecPanel({ engine, commander, ltext, t, onOpen, onCreate, onBuild, onAdd, inDeck, compact, fits }) {
  const [onlyFits, setOnlyFits] = useState(true);
  const [bracket, setBracket] = useState(() => localStorage.getItem('rw.bracket') ?? '');
  const [data, setData] = useState(null);
  const [counts, setCounts] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState({});

  useEffect(() => {
    let live = true;
    setData(null); setErr('');
    commanderRecs(engine, commander, bracket)
      .then((d) => { if (!live) return; setData(d); if (!bracket) setCounts(d.bracketCounts); })
      .catch(() => live && setErr(navigator.onLine ? t('eh_err') : t('eh_offline')));
    if (bracket) commanderRecs(engine, commander, '').then((d) => live && setCounts(d.bracketCounts)).catch(() => {});
    return () => { live = false; };
  }, [engine, commander, bracket]); // eslint-disable-line

  const pick = (b) => { setBracket(b); try { localStorage.setItem('rw.bracket', b); } catch {} };
  const create = async () => {
    setBusy(true);
    if (onBuild) { try { await onBuild(bracket); } catch { setErr(t('eh_nodeck')); } setBusy(false); return; }
    try {
      const { deck } = await averageDeck(engine, commander, bracket, `${ltext?.[commander.id]?.[0] || commander.n}${bracket ? ` · B${BRACKETS.find((x) => x.id === bracket).n}` : ''}`);
      await onCreate(deck);
    } catch { setErr(t('eh_nodeck')); }
    setBusy(false);
  };

  const lists = data ? [...data.lists].sort((a, b) => (ORDER.indexOf(a.header) + 1 || 99) - (ORDER.indexOf(b.header) + 1 || 99)) : [];
  const pct = (x) => `${Math.round(x * 100)}%`;
  return (
    <section className="panel edhrec">
      <h3>{t('eh_title')}</h3>
      <p className="note">{t('eh_sub')}</p>
      <div className="bracket-row" role="radiogroup" aria-label="Bracket">
        {BRACKETS.map((b) => (
          <button key={b.id} role="radio" aria-checked={bracket === b.id} className={`chip ${bracket === b.id ? 'on' : ''}`} onClick={() => pick(b.id)}>
            {b.n ? `${b.n} · ${t(`br_${b.n}`)}` : t('br_all')}
          </button>
        ))}
      </div>
      <p className="note br-help">{t(`br_help_${BRACKETS.find((x) => x.id === bracket)?.n || 0}`)}</p>
      {fits && <label className="check"><input type="checkbox" checked={onlyFits} onChange={(e) => setOnlyFits(e.target.checked)} /> {t('bu_onlyBudget')}</label>}
      {(onCreate || onBuild) && (
        <button className="btn primary" onClick={create} disabled={busy || !!err}>
          {busy ? '…' : `✦ ${t('eh_create')}`}
        </button>
      )}
      {err && <p className="err">{err}</p>}
      {!data && !err && <p className="note">{t('eh_loading')}</p>}
      {data && data.decks != null && <p className="note">{t('eh_decks', { n: data.decks })}</p>}
      {lists.map((l) => {
        const all = open[l.header];
        const shownItems = fits && onlyFits ? l.items.filter((x) => fits(x.card)) : l.items;
        const items = all ? shownItems : shownItems.slice(0, compact ? 8 : 12);
        if (!shownItems.length) return null;
        return (
          <div key={l.header} className="group">
            <h3>{HEADER_KEY[l.header] ? t(HEADER_KEY[l.header]) : l.header} <small>· {shownItems.length}</small></h3>
            <div className="grid">
              {items.map((x) => (
                <CardTile key={x.card.id} card={x.card} ltext={ltext} onOpen={onOpen}
                  onAdd={onAdd && !(inDeck && inDeck.has(x.card.id)) ? onAdd : undefined}
                  badges={[
                    { kind: 'theme', text: t('eh_incl', { p: pct(x.inclusion) }) },
                    ...(x.synergy >= 0.05 ? [{ kind: 'combo', text: t('eh_syn_b', { p: pct(x.synergy) }) }] : []),
                    ...(inDeck && inDeck.has(x.card.id) ? [{ kind: 'tribe', text: t('eh_have') }] : []),
                  ]} />
              ))}
            </div>
            {shownItems.length > items.length && <button className="btn ghost" onClick={() => setOpen({ ...open, [l.header]: true })}>{t('eh_more', { n: shownItems.length - items.length })}</button>}
          </div>
        );
      })}
      <p className="note credit">{t('eh_credit')} <a href={edhrecUrl(commander.faces?.[0]?.n || commander.n, bracket)} target="_blank" rel="noopener">EDHREC</a></p>
    </section>
  );
}
