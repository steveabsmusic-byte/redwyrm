// Archivio locale (IndexedDB): il database delle carte vive sul dispositivo e funziona offline.
const DB = 'planeswalk';
const STORE = 'files';
const BASE = `${import.meta.env.BASE_URL}data/`;

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}
export const getFile = (k) => tx('readonly', (s) => s.get(k));
export const putFile = (k, v) => tx('readwrite', (s) => s.put(v, k));

async function fetchJson(name, onBytes) {
  const res = await fetch(BASE + name, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  if (!res.body || !onBytes) return res.json();
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got);
  }
  const all = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

/** Carica ciò che è già sul dispositivo. Ritorna null se non c'è ancora nulla. */
export async function loadLocal(lang) {
  const manifest = await getFile('manifest');
  if (!manifest) return null;
  const [cards, dict, lnames, combos, names] = await Promise.all([
    getFile('cards.json'), getFile('dict.json'), getFile('lnames.json'), getFile('combos.json'),
    lang !== 'en' ? getFile(`names-${lang}.json`) : null,
  ]);
  if (!cards) return null;
  return { manifest, cards, dict, lnames, combos: combos || [], names: names || [] };
}

/** Controlla se online c'è una versione più recente e la scarica. */
export async function syncRemote(lang, onProgress) {
  const remote = await fetchJson('manifest.json');
  const local = await getFile('manifest');
  const needLang = lang !== 'en' && (await getFile(`names-${lang}.json.v`)) !== remote.version;
  if (local && local.version === remote.version && !needLang) return { updated: false, manifest: local };

  const wanted = local && local.version === remote.version
    ? [`names-${lang}.json`]
    : ['cards.json', 'dict.json', 'lnames.json', 'combos.json', ...(lang !== 'en' ? [`names-${lang}.json`] : [])];
  const total = wanted.reduce((s, f) => s + (remote.files?.[f] || 0), 0) || 1;
  let done = 0;
  const fetched = {};
  for (const f of wanted) {
    fetched[f] = await fetchJson(f, (b) => onProgress?.(Math.min(0.99, (done + b) / total), f));
    done += remote.files?.[f] || 0;
  }
  for (const [k, v] of Object.entries(fetched)) {
    await putFile(k, v);
    if (k.startsWith('names-')) await putFile(`${k}.v`, remote.version);
  }
  await putFile('manifest', remote);
  try { await navigator.storage?.persist?.(); } catch {}
  onProgress?.(1);
  return { updated: true, manifest: remote };
}

export async function storageUsed() {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.usage ?? null;
  } catch { return null; }
}
