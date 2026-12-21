// Community e partite online con Supabase (piano gratuito). La chiave "publishable" è pubblica per natura:
// la sicurezza sta nelle regole RLS del database (vedi supabase/schema.sql).
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://epjmoohdhdmbesaojobf.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_1WrfUIIF45OR000zBNFKVA_Jt6u1sAN';

let client = null;
export function sb() {
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'redwyrm.auth' }, realtime: { params: { eventsPerSecond: 20 } } });
  return client;
}

// ----------------------------------------------------------------- account
export async function currentProfile() {
  const { data: { session } } = await sb().auth.getSession();
  if (!session) return null;
  const { data } = await sb().from('profiles').select('id,name').eq('id', session.user.id).maybeSingle();
  return data;
}
/** Entra con un nome: account anonimo legato al dispositivo. Ritorna il profilo o lancia 'name_taken'. */
export async function enter(name) {
  name = name.trim().replace(/\s+/g, ' ').slice(0, 32);
  if (name.length < 2) throw new Error('name_short');
  let { data: { session } } = await sb().auth.getSession();
  if (!session) {
    const { data, error } = await sb().auth.signInAnonymously();
    if (error) throw error;
    session = data.session;
  }
  const { data, error } = await sb().from('profiles').upsert({ id: session.user.id, name }).select('id,name').single();
  if (error) throw new Error(error.code === '23505' ? 'name_taken' : error.message);
  return data;
}

// ----------------------------------------------------------------- mazzi pubblici
const PAGE = 24;
export async function listPublic({ order = 'top', format = '', q = '', mine = null, page = 0 } = {}) {
  let r = sb().from('public_decks').select('id,name,format,description,commander,cards,colors,score,created_at,owner,profiles!public_decks_owner_fkey(name)');
  if (format) r = r.eq('format', format);
  if (q) r = r.ilike('name', `%${q.replace(/[%_]/g, '')}%`);
  if (mine) r = r.eq('owner', mine);
  r = order === 'new' ? r.order('created_at', { ascending: false }) : r.order('score', { ascending: false }).order('created_at', { ascending: false });
  const { data, error } = await r.range(page * PAGE, page * PAGE + PAGE - 1);
  if (error) throw error;
  return { rows: data, more: data.length === PAGE };
}
export async function myVotes(ids) {
  const { data: { session } } = await sb().auth.getSession();
  if (!session || !ids.length) return {};
  const { data } = await sb().from('votes').select('deck_id,value').eq('user_id', session.user.id).in('deck_id', ids);
  return Object.fromEntries((data || []).map((v) => [v.deck_id, v.value]));
}
export async function vote(deckId, value) {
  const { data: { session } } = await sb().auth.getSession();
  if (!value) return sb().from('votes').delete().eq('deck_id', deckId).eq('user_id', session.user.id);
  return sb().from('votes').upsert({ deck_id: deckId, user_id: session.user.id, value });
}
export async function publishDeck(deck, { colors, description = '' }) {
  const row = { name: deck.name.slice(0, 80), format: deck.format, description: description.slice(0, 2000), commander: (deck.commander || []).slice(0, 2), cards: deck.cards, colors };
  if (deck.publicId) {
    const { data, error } = await sb().from('public_decks').update(row).eq('id', deck.publicId).select('id').maybeSingle();
    if (!error && data) return data.id;
  }
  const { data, error } = await sb().from('public_decks').insert(row).select('id').single();
  if (error) throw error;
  return data.id;
}
export async function unpublish(id) { return sb().from('public_decks').delete().eq('id', id); }
/** Tiene sveglio il progetto gratuito (lo chiama anche il workflow giornaliero). */
export async function ping() { return sb().rpc('ping'); }

// ----------------------------------------------------------------- stanze di gioco
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function roomCode() {
  const a = new Uint32Array(6); crypto.getRandomValues(a);
  return [...a].map((x) => ALPHA[x % ALPHA.length]).join('');
}
/**
 * Canale di una stanza. L'host tiene lo stato vero e manda a ciascuno la propria vista;
 * l'ospite manda solo le sue intenzioni. Messaggi: hello, start, state, act, bye.
 */
export function openRoom(code, { role, onMessage, onPresence, id }) {
  const me = `${role}-${id || Math.random().toString(36).slice(2, 8)}`;
  const ch = sb().channel(`room:${code}`, { config: { broadcast: { self: false, ack: false }, presence: { key: me } } });
  ch.on('broadcast', { event: 'msg' }, ({ payload }) => onMessage(payload));
  ch.on('presence', { event: 'sync' }, () => onPresence?.(Object.keys(ch.presenceState())));
  const ready = new Promise((res, rej) => {
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') { await ch.track({ role }); res(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') rej(new Error(status));
    });
  });
  return {
    ready,
    send: (payload) => ch.send({ type: 'broadcast', event: 'msg', payload }),
    close: () => { try { ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'bye', role, ...(id ? { id } : {}) } }); } catch {} sb().removeChannel(ch); },
  };
}

// ----------------------------------------------------------------- account con nome utente e password
// Niente email: l'indirizzo è costruito dal nome utente e non riceve mai messaggi (conferma email disattivata).
// Così ci si registra in un attimo e non raccogliamo dati personali; in cambio la password non si può recuperare.
export const ACCOUNT_DOMAIN = 'players.redwyrm.app';
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,19}$/;
const emailOf = (u) => `${u.trim().toLowerCase()}@${ACCOUNT_DOMAIN}`;
const userOf = (email) => (email && email.endsWith(`@${ACCOUNT_DOMAIN}`) ? email.split('@')[0] : null);
const mapErr = (e) => {
  const m = `${e?.code || ''} ${e?.message || ''}`.toLowerCase();
  if (/already|exists|registered/.test(m)) return 'username_taken';
  if (/invalid login|invalid_credentials/.test(m)) return 'bad_login';
  if (/password/.test(m) && /(short|weak|least|characters)/.test(m)) return 'weak_password';
  if (/confirm/.test(m)) return 'confirm_required';
  return 'cloud';
};

export async function account() {
  const { data: { session } } = await sb().auth.getSession();
  if (!session) return null;
  const u = session.user;
  const { data: profile } = await sb().from('profiles').select('id,name,created_at').eq('id', u.id).maybeSingle();
  const provider = u.app_metadata?.provider && u.app_metadata.provider !== 'email' ? u.app_metadata.provider : null;
  return { id: u.id, anonymous: !!u.is_anonymous, username: userOf(u.email), provider, profile };
}
async function ensureProfile(id, name) {
  const { error } = await sb().from('profiles').upsert({ id, name });
  if (error) throw new Error(error.code === '23505' ? 'name_taken' : 'cloud');
}
/** Registrazione. Se stai già usando un account senza nome (anonimo), lo trasforma: mazzi pubblicati e voti restano tuoi. */
export async function register({ username, password, name }) {
  username = username.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new Error('bad_username');
  if ((password || '').length < 8) throw new Error('weak_password');
  const display = (name || username).trim().replace(/\s+/g, ' ').slice(0, 32);
  const { data: { session } } = await sb().auth.getSession();
  if (session?.user?.is_anonymous) {
    const { data, error } = await sb().auth.updateUser({ email: emailOf(username), password });
    if (error) throw new Error(mapErr(error));
    if (data.user?.email !== emailOf(username) && data.user?.new_email) throw new Error('confirm_required');
    await ensureProfile(data.user.id, display);
    return account();
  }
  const { data, error } = await sb().auth.signUp({ email: emailOf(username), password });
  if (error) throw new Error(mapErr(error));
  if (!data.session) throw new Error('confirm_required');
  await ensureProfile(data.user.id, display);
  return account();
}
export async function login({ username, password }) {
  const { error } = await sb().auth.signInWithPassword({ email: emailOf(username), password });
  if (error) throw new Error(mapErr(error));
  return account();
}
export async function logout() { await sb().auth.signOut(); }
export async function changePassword(password) {
  if ((password || '').length < 8) throw new Error('weak_password');
  const { error } = await sb().auth.updateUser({ password });
  if (error) throw new Error(mapErr(error));
}
export async function renameProfile(name) {
  const a = await account();
  if (!a) throw new Error('cloud');
  await ensureProfile(a.id, name.trim().replace(/\s+/g, ' ').slice(0, 32));
  return account();
}
/** Cancella per sempre l'account: profilo, mazzi pubblicati e voti. I mazzi sul dispositivo restano. */
export async function deleteAccount() {
  const { error } = await sb().rpc('delete_my_account');
  if (error) throw new Error('cloud');
  await sb().auth.signOut({ scope: 'local' }).catch(() => {});
}

// ----------------------------------------------------------------- accesso con Google / Apple
/** Quali accessi esterni sono attivi sul server (i pulsanti compaiono solo se attivi). */
export async function externalProviders() {
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } });
    const j = await r.json();
    return { google: !!j.external?.google, apple: !!j.external?.apple };
  } catch { return { google: false, apple: false }; }
}
export async function oauth(provider) {
  const redirectTo = `${location.origin}${location.pathname}`;
  const { error } = await sb().auth.signInWithOAuth({ provider, options: { redirectTo } });
  if (error) throw new Error('cloud');
}

// Pulsante ufficiale di Google (Google Identity Services): la finestra di Google mostra il sito dell'app
// invece dell'indirizzo tecnico di Supabase. Il Client ID è pubblico per natura.
export const GOOGLE_CLIENT_ID = '709330180347-7fhv1l2jvr4iltqnc7fhkis125cdn440.apps.googleusercontent.com';
let gisLoad = null;
export function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!gisLoad) {
    gisLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve(window.google);
      s.onerror = () => { gisLoad = null; reject(new Error('gis')); };
      document.head.appendChild(s);
    });
  }
  return gisLoad;
}
const sha256hex = async (txt) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Disegna il pulsante Google in `el`; onDone viene chiamato dopo l'accesso a Supabase. */
export async function renderGoogleButton(el, { lang = 'it', onDone, onError } = {}) {
  const google = await loadGoogleIdentity();
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))));
  const hashed = await sha256hex(raw);
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: hashed,
    use_fedcm_for_prompt: true,
    callback: async (resp) => {
      const { error } = await sb().auth.signInWithIdToken({ provider: 'google', token: resp.credential, nonce: raw });
      if (error) onError?.(error); else onDone?.();
    },
  });
  el.innerHTML = '';
  google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: lang, width: Math.min(360, el.clientWidth || 320) });
}
