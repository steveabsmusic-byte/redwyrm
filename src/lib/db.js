// Archivio locale (IndexedDB): il database delle carte vive sul dispositivo e funziona offline.
import { shardOf, shardFile, printFile, TEXT_SHARDS } from './shard.js';
import { mergeDaily } from './daily.js';
export { mergeDaily };
const DB = 'redwyrm';
const STORE = 'files';
const BASE = `${import.meta.env.BASE_URL}data/`;
/** Formato dei dati che questa versione dell'app sa leggere (vedi DATA_FORMAT in scripts/build-data.mjs). */
export const DATA_FORMAT = 4;

/** Dati più nuovi dell'app: l'app va aggiornata prima di scaricarli. */
export class AppOutdatedError extends Error {}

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
  const [cards, dict, lnames, combos, names, prices, daily] = await Promise.all([
    getFile('cards.json'), getFile('dict.json'), getFile('lnames.json'), getFile('combos.json'),
    lang !== 'en' ? getFile(`names-${lang}.json`) : null,
    getFile('prices.json'), getFile('daily.json'),
  ]);
  if (!cards) return null;
  mergeDaily(cards, daily);
  return { manifest, cards, dict, lnames, combos: combos || [], names: names || [], prices: prices || null };
}

/** Il file sul dispositivo è uguale a quello pubblicato? (impronta nel manifest) */
async function fresh(remote, f) {
  const h = remote.hashes?.[f];
  if (!h) return (await getFile(`${f}.v`)) === remote.version;
  return (await getFile(`${f}.h`)) === h;
}
async function store(remote, f, v) {
  await putFile(f, v);
  if (remote.hashes?.[f]) await putFile(`${f}.h`, remote.hashes[f]);
  await putFile(`${f}.v`, remote.version);
}

/**
 * Controlla se online c'è una versione più recente e scarica solo i file cambiati.
 * Prima le carte (così la ricerca è pronta subito), poi combo e prezzi, poi le spiegazioni in sottofondo.
 */
export async function syncRemote(lang, onProgress, onCoreReady) {
  const remote = await fetchJson('manifest.json');
  if ((remote.format || 1) > DATA_FORMAT) throw new AppOutdatedError(`dati formato ${remote.format}, app formato ${DATA_FORMAT}`);
  const local = await getFile('manifest');
  const sameFormat = local && (local.format || 1) === (remote.format || 1);
  const coreNames = ['cards.json', 'dict.json', 'lnames.json', 'daily.json', 'sets.json', ...(lang !== 'en' ? [`names-${lang}.json`] : [])].filter((f) => remote.files?.[f] != null);
  const extraNames = ['combos.json', 'prices.json'].filter((f) => remote.files?.[f] != null);
  const core = [];
  for (const f of coreNames) if (!sameFormat || !(await fresh(remote, f))) core.push(f);
  const extra = [];
  for (const f of extraNames) if (!sameFormat || !(await fresh(remote, f))) extra.push(f);
  const versionChanged = !local || local.version !== remote.version;
  if (!core.length && !extra.length) {
    if (versionChanged) await putFile('manifest', remote);
    if (remote.files?.[shardFile(0)]) downloadTexts(remote).catch(() => {});
    return { updated: false, manifest: remote };
  }
  const all = [...core, ...extra];
  const total = all.reduce((s, f) => s + (remote.files?.[f] || 0), 0) || 1;
  let done = 0;
  const get = async (f) => {
    const v = await fetchJson(f, (b) => onProgress?.(Math.min(0.99, (done + b) / total), f));
    done += remote.files?.[f] || 0;
    return v;
  };
  if (core.length) {
    const fetched = {};
    for (const f of core) fetched[f] = await get(f);
    for (const [k, v] of Object.entries(fetched)) await store(remote, k, v);
    await putFile('manifest', remote);
    try { await navigator.storage?.persist?.(); } catch {}
    await onCoreReady?.();
  }
  for (const f of extra) {
    try { await store(remote, f, await get(f)); } catch (e) { if (f === 'combos.json') throw e; }
  }
  if (!core.length) await putFile('manifest', remote);
  onProgress?.(1);
  // spiegazioni delle combo: in sottofondo, solo i pacchetti cambiati
  if (remote.files?.[shardFile(0)]) downloadTexts(remote).catch(() => {});
  return { updated: true, manifest: remote };
}

let textDownload = null;
async function downloadTexts(remote) {
  if (textDownload) return textDownload;
  textDownload = (async () => {
    for (let i = 0; i < TEXT_SHARDS; i++) {
      const f = shardFile(i);
      if (await fresh(remote, f)) continue;
      await store(remote, f, await fetchJson(f));
      shardCache.delete(i);
    }
  })();
  try { await textDownload; } finally { textDownload = null; }
}

const shardCache = new Map();
/** Spiegazione di una combo: [passaggi, prerequisiti]. Dal dispositivo se c'è, altrimenti dalla rete. */
export async function getComboText(id) {
  const i = shardOf(id);
  if (!shardCache.has(i)) {
    let sh = await getFile(shardFile(i));
    if (!sh) {
      sh = await fetchJson(shardFile(i));
      await putFile(shardFile(i), sh);
    }
    shardCache.set(i, sh);
    if (shardCache.size > 4) shardCache.delete(shardCache.keys().next().value); // poca memoria occupata
  }
  return shardCache.get(i)[id] || null;
}

const printCache = new Map();
/** Tutte le stampe di una carta. Il pacchetto si scarica alla prima apertura e resta sul dispositivo. */
export async function getPrints(oid) {
  const i = shardOf(oid);
  if (!printCache.has(i)) {
    const f = printFile(i);
    const manifest = await getFile('manifest');
    let sh = await getFile(f);
    const stale = manifest?.hashes?.[f] && (await getFile(`${f}.h`)) !== manifest.hashes[f];
    if (!sh || stale) {
      try { sh = await fetchJson(f); if (manifest) await store(manifest, f, sh); } catch (e) { if (!sh) throw e; }
    }
    printCache.set(i, sh);
    if (printCache.size > 3) printCache.delete(printCache.keys().next().value);
  }
  return printCache.get(i)[oid] || [];
}
let setsCache = null;
export async function getSets() {
  if (!setsCache) setsCache = (await getFile('sets.json')) || (await fetchJson('sets.json').catch(() => ({})));
  return setsCache;
}

export async function storageUsed() {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.usage ?? null;
  } catch { return null; }
}
