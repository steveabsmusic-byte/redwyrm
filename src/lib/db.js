// Archivio locale (IndexedDB): il database delle carte vive sul dispositivo e funziona offline.
import { shardOf, shardFile, TEXT_SHARDS } from './shard.js';
const DB = 'redwyrm';
const STORE = 'files';
const BASE = `${import.meta.env.BASE_URL}data/`;
/** Formato dei dati che questa versione dell'app sa leggere (vedi DATA_FORMAT in scripts/build-data.mjs). */
export const DATA_FORMAT = 3;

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
  const [cards, dict, lnames, combos, names, prices] = await Promise.all([
    getFile('cards.json'), getFile('dict.json'), getFile('lnames.json'), getFile('combos.json'),
    lang !== 'en' ? getFile(`names-${lang}.json`) : null,
    getFile('prices.json'),
  ]);
  if (!cards) return null;
  return { manifest, cards, dict, lnames, combos: combos || [], names: names || [], prices: prices || null };
}

/**
 * Controlla se online c'è una versione più recente e la scarica.
 * Prima le carte (così la ricerca è pronta subito), poi le combo in sottofondo.
 */
export async function syncRemote(lang, onProgress, onCoreReady) {
  const remote = await fetchJson('manifest.json');
  if ((remote.format || 1) > DATA_FORMAT) throw new AppOutdatedError(`dati formato ${remote.format}, app formato ${DATA_FORMAT}`);
  const local = await getFile('manifest');
  const sameVersion = local && local.version === remote.version && (local.format || 1) === (remote.format || 1);
  const needLang = lang !== 'en' && (await getFile(`names-${lang}.json.v`)) !== remote.version;
  const needCombos = (await getFile('combos.json.v')) !== remote.version;
  const needPrices = !!remote.files?.['prices.json'] && (await getFile('prices.json.v')) !== remote.version;
  if (sameVersion && !needLang && !needCombos && !needPrices) return { updated: false, manifest: local };

  const core = sameVersion ? [] : ['cards.json', 'dict.json', 'lnames.json'];
  if (needLang) core.push(`names-${lang}.json`);
  const all = [...core, ...(needCombos ? ['combos.json'] : []), ...(needPrices ? ['prices.json'] : [])];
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
    for (const [k, v] of Object.entries(fetched)) {
      await putFile(k, v);
      if (k.startsWith('names-')) await putFile(`${k}.v`, remote.version);
    }
    await putFile('manifest', remote);
    try { await navigator.storage?.persist?.(); } catch {}
    await onCoreReady?.();
  }
  if (needCombos) {
    await putFile('combos.json', await get('combos.json'));
    await putFile('combos.json.v', remote.version);
    if (!core.length) await putFile('manifest', remote);
  }
  if (needPrices) {
    try { await putFile('prices.json', await get('prices.json')); await putFile('prices.json.v', remote.version); } catch {}
  }
  onProgress?.(1);
  // spiegazioni delle combo: in sottofondo, un pacchetto piccolo alla volta (niente picchi di memoria)
  if ((await getFile('combo-text.v')) !== remote.version && remote.files?.[shardFile(0)]) {
    downloadTexts(remote.version).catch(() => {});
  }
  return { updated: true, manifest: remote };
}

let textDownload = null;
async function downloadTexts(version) {
  if (textDownload) return textDownload;
  textDownload = (async () => {
    for (let i = 0; i < TEXT_SHARDS; i++) {
      await putFile(shardFile(i), await fetchJson(shardFile(i)));
      shardCache.delete(i);
    }
    await putFile('combo-text.v', version);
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

export async function storageUsed() {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.usage ?? null;
  } catch { return null; }
}
