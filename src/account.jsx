// Il tuo account: registrazione con nome utente e password, accesso, uscita, cambio password, cancellazione.
import React, { useEffect, useRef, useState } from 'react';
import { account, register, login, logout, changePassword, renameProfile, deleteAccount, enter, USERNAME_RE, externalProviders, oauth, renderGoogleButton } from './lib/cloud.js';

export function AccountPanel({ t, onChange }) {
  const [acc, setAcc] = useState(undefined); // undefined = caricamento
  const [mode, setMode] = useState('login'); // login | register | quick
  const [f, setF] = useState({ username: '', password: '', password2: '', name: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null); // name | password | delete
  const [val, setVal] = useState('');
  const [ok, setOk] = useState('');
  const [ext, setExt] = useState({ google: false, apple: false });
  useEffect(() => { externalProviders().then(setExt); }, []);

  const refresh = async () => { const a = await account().catch(() => null); setAcc(a); onChange?.(a?.profile ? { id: a.id, name: a.profile.name } : null); return a; };
  useEffect(() => { refresh(); }, []); // eslint-disable-line
  const run = async (fn) => {
    setErr(''); setOk(''); setBusy(true);
    try { await fn(); await refresh(); } catch (e) { setErr(t(`acc_${e.message}`) === `acc_${e.message}` ? t('cloudError') : t(`acc_${e.message}`)); }
    setBusy(false);
  };
  const set = (k) => (e) => setF({ ...f, [k]: k === 'username' ? e.target.value.toLowerCase().replace(/\s/g, '') : e.target.value });

  if (acc === undefined) return <div className="panel"><p className="hint">…</p></div>;

  // entrato con Google/Apple ma senza ancora un nome visibile
  if (acc && !acc.anonymous && !acc.profile) {
    return (
      <div className="panel account">
        <p>{t('acc_chooseName')}</p>
        {err && <p className="err">{err}</p>}
        <form className="acc-form" onSubmit={(e) => { e.preventDefault(); run(() => renameProfile(val)); }}>
          <input value={val} maxLength={32} onChange={(e) => setVal(e.target.value)} placeholder={t('acc_displayName')} />
          <button className="btn primary wide" disabled={busy || val.trim().length < 2}>{t('confirm')}</button>
        </form>
        <button className="chip" onClick={() => run(logout)}>⎋ {t('acc_logout')}</button>
      </div>
    );
  }
  // registrato
  if (acc && !acc.anonymous) {
    return (
      <div className="panel account">
        <div className="acc-head">
          <span className="acc-avatar">{(acc.profile?.name || acc.username)[0].toUpperCase()}</span>
          <div><b>{acc.profile?.name || acc.username}</b><small>{acc.username ? `@${acc.username}` : acc.provider === 'google' ? 'Google' : acc.provider === 'apple' ? 'Apple' : ''}</small></div>
        </div>
        {ok && <p className="ok-line">✓ {ok}</p>}
        {err && <p className="err">{err}</p>}
        {!edit && (
          <div className="row wrap">
            <button className="chip" onClick={() => { setEdit('name'); setVal(acc.profile?.name || ''); }}>✎ {t('acc_rename')}</button>
            {acc.username && <button className="chip" onClick={() => { setEdit('password'); setVal(''); }}>🔑 {t('acc_changePw')}</button>}
            <button className="chip" onClick={() => run(logout)}>⎋ {t('acc_logout')}</button>
            <button className="chip danger" onClick={() => { setEdit('delete'); setVal(''); }}>🗑 {t('acc_delete')}</button>
          </div>
        )}
        {edit === 'name' && (
          <div className="acc-form">
            <input value={val} maxLength={32} onChange={(e) => setVal(e.target.value)} placeholder={t('acc_displayName')} />
            <div className="row"><button className="btn ghost" onClick={() => setEdit(null)}>{t('cancel')}</button><button className="btn primary" disabled={busy || val.trim().length < 2} onClick={() => run(async () => { await renameProfile(val); setEdit(null); setOk(t('acc_saved')); })}>{t('confirm')}</button></div>
          </div>
        )}
        {edit === 'password' && (
          <div className="acc-form">
            <input type="password" autoComplete="new-password" value={val} onChange={(e) => setVal(e.target.value)} placeholder={t('acc_newPassword')} />
            <div className="row"><button className="btn ghost" onClick={() => setEdit(null)}>{t('cancel')}</button><button className="btn primary" disabled={busy || val.length < 8} onClick={() => run(async () => { await changePassword(val); setEdit(null); setOk(t('acc_saved')); })}>{t('confirm')}</button></div>
          </div>
        )}
        {edit === 'delete' && (
          <div className="acc-form danger-zone">
            <p>{t('acc_deleteWarn')}</p>
            <input value={val} onChange={(e) => setVal(e.target.value.toLowerCase())} placeholder={acc.username || t('acc_deleteWord')} autoCapitalize="none" />
            <div className="row"><button className="btn ghost" onClick={() => setEdit(null)}>{t('cancel')}</button><button className="btn danger" disabled={busy || val !== (acc.username || t('acc_deleteWord').toLowerCase())} onClick={() => run(async () => { await deleteAccount(); setEdit(null); })}>🗑 {t('acc_deleteForever')}</button></div>
          </div>
        )}
      </div>
    );
  }

  const pwOk = f.password.length >= 8 && f.password === f.password2;
  const userOk = USERNAME_RE.test(f.username);
  return (
    <div className="panel account">
      {acc?.anonymous && (
        <div className="acc-head">
          <span className="acc-avatar">{(acc.profile?.name || '?')[0].toUpperCase()}</span>
          <div><b>{acc.profile?.name}</b><small>{t('acc_deviceOnly')}</small></div>
          <button className="chip danger" onClick={() => { if (confirm(t('acc_deleteWarn'))) run(deleteAccount); }}>🗑</button>
        </div>
      )}
      <div className="seg">
        {!acc && <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>{t('acc_login')}</button>}
        <button className={mode === 'register' || (acc && mode !== 'quick') ? 'on' : ''} onClick={() => setMode('register')}>{acc ? t('acc_upgrade') : t('acc_register')}</button>
        {!acc && <button className={mode === 'quick' ? 'on' : ''} onClick={() => setMode('quick')}>{t('acc_quick')}</button>}
      </div>
      {err && <p className="err">{err}</p>}
      {(ext.google || ext.apple) && (
        <div className="oauth">
          {ext.google && <GoogleButton t={t} onDone={() => refresh()} onFallback={() => run(() => oauth('google'))} onError={() => setErr(t('cloudError'))} />}
          {ext.apple && <button className="btn wide oauth-apple" onClick={() => run(() => oauth('apple'))}> {t('acc_apple')}</button>}
          <small className="hint">{t('acc_or')}</small>
        </div>
      )}
      {(mode === 'login' && !acc) && (
        <form className="acc-form" onSubmit={(e) => { e.preventDefault(); run(() => login(f)); }}>
          <input value={f.username} onChange={set('username')} placeholder={t('acc_username')} autoCapitalize="none" autoComplete="username" />
          <input type="password" value={f.password} onChange={set('password')} placeholder={t('acc_password')} autoComplete="current-password" />
          <button className="btn primary wide" disabled={busy || !f.username || !f.password}>{t('acc_login')}</button>
        </form>
      )}
      {(mode === 'register' || (acc && mode !== 'quick')) && (
        <form className="acc-form" onSubmit={(e) => { e.preventDefault(); if (userOk && pwOk) run(() => register(f)); }}>
          <input value={f.username} onChange={set('username')} placeholder={t('acc_username')} autoCapitalize="none" autoComplete="username" />
          <small className={f.username && !userOk ? 'err' : 'hint'}>{t('acc_usernameRule')}</small>
          {!acc && <input value={f.name} maxLength={32} onChange={set('name')} placeholder={t('acc_displayNameOpt')} />}
          <input type="password" value={f.password} onChange={set('password')} placeholder={t('acc_password')} autoComplete="new-password" />
          <input type="password" value={f.password2} onChange={set('password2')} placeholder={t('acc_password2')} autoComplete="new-password" />
          {f.password2 && f.password !== f.password2 && <small className="err">{t('acc_pwMismatch')}</small>}
          <button className="btn primary wide" disabled={busy || !userOk || !pwOk}>{acc ? t('acc_upgrade') : t('acc_create')}</button>
          <p className="hint">{t('acc_noEmailNote')}</p>
        </form>
      )}
      {mode === 'quick' && !acc && (
        <form className="acc-form" onSubmit={(e) => { e.preventDefault(); run(() => enter(f.name)); }}>
          <input value={f.name} maxLength={32} onChange={set('name')} placeholder={t('yourName')} />
          <button className="btn wide" disabled={busy || f.name.trim().length < 2}>🍺 {t('enter')}</button>
          <p className="hint">{t('accountNote')}</p>
        </form>
      )}
    </div>
  );
}

/** Pulsante ufficiale di Google; se non si carica (rete, blocchi) torna al pulsante classico. */
function GoogleButton({ t, onDone, onFallback, onError }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  const lang = (document.documentElement.lang || navigator.language || 'it').slice(0, 2);
  useEffect(() => {
    let alive = true;
    renderGoogleButton(ref.current, { lang, onDone, onError }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []); // eslint-disable-line
  if (failed) return <button className="btn wide oauth-google" onClick={onFallback}><b>G</b> {t('acc_google')}</button>;
  return <div className="gis-btn" ref={ref} />;
}
