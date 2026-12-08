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
export function openRoom(code, { role, onMessage, onPresence }) {
  const me = `${role}-${Math.random().toString(36).slice(2, 8)}`;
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
    close: () => { try { ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'bye' } }); } catch {} sb().removeChannel(ch); },
  };
}
