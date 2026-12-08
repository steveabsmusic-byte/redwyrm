// Community: account con un nome, mazzi pubblici, voti.
import React, { useEffect, useState } from 'react';
import { ColorDots, MAIN_FORMATS, fmtName } from './components.jsx';
import { newDeck, saveDeck, deckCount } from './lib/decks.js';
import { currentProfile, enter, listPublic, myVotes, vote, publishDeck, unpublish } from './lib/cloud.js';

const COLOR_ORDER = 'WUBRG';

export function CommunityView({ engine, decks, refresh, ltext, t, toast }) {
  const [me, setMe] = useState(undefined); // undefined = caricamento, null = non entrato
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [order, setOrder] = useState('top');
  const [format, setFormat] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [votes, setVotes] = useState({});
  const [busy, setBusy] = useState(false);
  const [pub, setPub] = useState({ id: decks[0]?.id || '', desc: '' });

  useEffect(() => { currentProfile().then(setMe).catch(() => setMe(null)); }, []);

  const load = async (p = 0) => {
    setBusy(true); setErr('');
    try {
      const r = await listPublic({ order: order === 'mine' ? 'new' : order, format, q: q.trim(), mine: order === 'mine' ? me?.id : null, page: p });
      setRows(p ? [...rows, ...r.rows] : r.rows); setMore(r.more); setPage(p);
      if (me) { const v = await myVotes(r.rows.map((x) => x.id)); setVotes((o) => ({ ...(p ? o : {}), ...v })); }
    } catch { setErr(t('cloudError')); }
    setBusy(false);
  };
  useEffect(() => { if (me !== undefined) { const id = setTimeout(() => load(0), q ? 350 : 0); return () => clearTimeout(id); } return undefined; }, [order, format, q, me]); // eslint-disable-line

  const doEnter = async () => {
    setErr('');
    try { setMe(await enter(name)); } catch (e) { setErr(e.message === 'name_taken' ? t('nameTaken') : t('cloudError')); }
  };
  const doVote = async (row, v) => {
    const cur = votes[row.id] || 0;
    const next = cur === v ? 0 : v;
    setVotes({ ...votes, [row.id]: next });
    setRows(rows.map((r) => (r.id === row.id ? { ...r, score: r.score - cur + next } : r)));
    const { error } = await vote(row.id, next);
    if (error) { setVotes({ ...votes, [row.id]: cur }); setRows(rows); setErr(t('cloudError')); }
  };
  const copy = async (row) => {
    const d = { ...newDeck(row.name, row.format), cards: Object.fromEntries(Object.entries(row.cards).filter(([id]) => engine.byId.has(id))), commander: row.commander.filter((id) => engine.byId.has(id)) };
    await saveDeck(d); await refresh(); toast(t('copied'));
  };
  const doPublish = async () => {
    const d = decks.find((x) => x.id === pub.id);
    if (!d) return;
    const ci = new Set([...d.commander, ...Object.keys(d.cards)].flatMap((id) => (d.commander.length && !d.commander.includes(id) ? [] : engine.byId.get(id)?.ci || [])));
    const colors = [...COLOR_ORDER].filter((c) => ci.has(c)).join('');
    setBusy(true);
    try {
      const publicId = await publishDeck(d, { colors, description: pub.desc });
      await saveDeck({ ...d, publicId }); await refresh();
      toast(t('published')); setPub({ ...pub, desc: '' }); setOrder('mine'); load(0);
    } catch { setErr(t('cloudError')); }
    setBusy(false);
  };
  const remove = async (row) => {
    await unpublish(row.id);
    const local = decks.find((x) => x.publicId === row.id);
    if (local) { const { publicId, ...rest } = local; void publicId; await saveDeck(rest); await refresh(); }
    setRows(rows.filter((r) => r.id !== row.id));
  };
  const nameOf = (id) => ltext?.[id]?.[0] || engine.byId.get(id)?.n || '?';

  return (
    <div className="view community">
      <h1 className="view-title">{t('commTitle')}</h1>
      <p className="view-sub">{t('commSub')}</p>

      {me === null && (
        <div className="panel">
          <label className="field"><span>{t('yourName')}</span>
            <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doEnter()} />
          </label>
          <button className="btn primary wide" onClick={doEnter} disabled={name.trim().length < 2}>🍺 {t('enter')}</button>
          <p className="hint">{t('accountNote')}</p>
        </div>
      )}

      {me && decks.length > 0 && (
        <div className="panel">
          <div className="row between"><b>🍺 {me.name}</b></div>
          <label className="field"><span>{t('publish')}</span>
            <select value={pub.id} onChange={(e) => setPub({ ...pub, id: e.target.value })}>
              {decks.map((d) => <option key={d.id} value={d.id}>{d.name} · {fmtName(d.format)} · {deckCount(d)}{d.publicId ? ' ✓' : ''}</option>)}
            </select>
          </label>
          <textarea rows={2} maxLength={2000} placeholder={t('description')} value={pub.desc} onChange={(e) => setPub({ ...pub, desc: e.target.value })} />
          <button className="btn primary wide" onClick={doPublish} disabled={busy || !pub.id}>{t('publish')}</button>
        </div>
      )}

      <div className="chips">
        {['top', 'new', ...(me ? ['mine'] : [])].map((o) => <button key={o} className={`chip ${order === o ? 'on' : ''}`} onClick={() => setOrder(o)}>{t(o === 'top' ? 'sortTop' : o === 'new' ? 'sortNew' : 'mine')}</button>)}
      </div>
      <div className="row">
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchDecks')} />
        <select value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="">{t('allFormats')}</option>
          {MAIN_FORMATS.map((f) => <option key={f} value={f}>{fmtName(f)}</option>)}
        </select>
      </div>
      {err && <p className="err">{err}</p>}
      {!busy && !rows.length && !err && <p className="hint">{t('noPublic')}</p>}

      <div className="pub-list">
        {rows.map((r) => {
          const own = me && r.owner === me.id;
          const n = r.commander.length + Object.values(r.cards).reduce((a, b) => a + b, 0);
          return (
            <div key={r.id} className="panel pub">
              <div className="pub-vote">
                <button className={`vote up ${votes[r.id] === 1 ? 'on' : ''}`} disabled={!me || own} onClick={() => doVote(r, 1)} aria-label="+1">▲</button>
                <b>{r.score}</b>
                <button className={`vote down ${votes[r.id] === -1 ? 'on' : ''}`} disabled={!me || own} onClick={() => doVote(r, -1)} aria-label="-1">▼</button>
              </div>
              <div className="pub-body">
                <div className="pub-name">{r.name}</div>
                <div className="pub-meta"><ColorDots colors={[...r.colors]} /> {fmtName(r.format)} · {n} · {t('by', { p: r.profiles?.name || '?' })}</div>
                {r.commander.length > 0 && <div className="pub-cmd">♛ {r.commander.map(nameOf).join(' + ')}</div>}
                {r.description && <p className="pub-desc">{r.description}</p>}
                <div className="row wrap">
                  <button className="chip" onClick={() => copy(r)}>⧉ {t('copyDeck')}</button>
                  {own && <button className="chip no-strike" onClick={() => remove(r)}>✕ {t('unpublish')}</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {more && <button className="btn wide" onClick={() => load(page + 1)} disabled={busy}>{t('loadMore')}</button>}
    </div>
  );
}
