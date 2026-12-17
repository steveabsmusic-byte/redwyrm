// Salvataggio della collezione nel tuo account (Supabase): unisce questo dispositivo e il cloud riga per riga,
// tenendo per ogni riga la modifica più recente. Senza account (o senza rete) la collezione resta sul dispositivo.
import { sb } from './cloud.js';
import { loadItems, putRows } from './collection.js';

const TABLE = 'collection_items';
const PAGE = 1000;
const toRemote = (r) => ({ key: r.key, oid: r.id, pid: r.pid || '', set_code: r.set || '', cn: String(r.cn || ''), lang: r.lang || '', foil: !!r.foil, qty: r.qty, eur: r.eur ?? null, added: r.added || 0, updated: r.updated || 0 });
const toLocal = (x) => ({ key: x.key, id: x.oid, pid: x.pid, set: x.set_code, cn: x.cn, lang: x.lang, foil: x.foil, qty: x.qty, eur: x.eur == null ? null : Number(x.eur), added: Number(x.added), updated: Number(x.updated) });

let running = null;
/**
 * @returns {Promise<{status:'ok'|'signedOut'|'noTable'|'offline'|'error', at?:number, pulled?:number, pushed?:number, message?:string}>}
 */
export function syncCollection(client = null) {
  if (running) return running;
  running = (async () => {
    if (!navigator.onLine) return { status: 'offline' };
    const db = client || sb();
    const { data: { session } } = await db.auth.getSession();
    if (!session) return { status: 'signedOut' };
    const remote = new Map();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from(TABLE).select('key,oid,pid,set_code,cn,lang,foil,qty,eur,added,updated').order('key').range(from, from + PAGE - 1);
      if (error) return /does not exist|PGRST205|42P01|schema cache/i.test(`${error.code} ${error.message}`) ? { status: 'noTable' } : { status: 'error', message: error.message };
      for (const x of data) remote.set(x.key, x);
      if (data.length < PAGE) break;
    }
    const local = await loadItems();
    const push = [], pull = [];
    for (const [k, r] of local) { const x = remote.get(k); if (!x || Number(x.updated) < (r.updated || 0)) push.push({ ...toRemote(r), user_id: session.user.id }); }
    for (const [k, x] of remote) { const r = local.get(k); if (!r || (r.updated || 0) < Number(x.updated)) pull.push(toLocal(x)); }
    for (let i = 0; i < push.length; i += 500) {
      const { error } = await db.from(TABLE).upsert(push.slice(i, i + 500), { onConflict: 'user_id,key' });
      if (error) return { status: 'error', message: error.message };
    }
    await putRows(pull);
    return { status: 'ok', at: Date.now(), pulled: pull.length, pushed: push.length };
  })().catch((e) => ({ status: 'error', message: e?.message || String(e) })).finally(() => { running = null; });
  return running;
}
