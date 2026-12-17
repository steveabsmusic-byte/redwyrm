// Riconoscimento dell'edizione (stampa) di una carta fotografata.
// 1) Riga del collezionista in basso a sinistra (carte dal 2014 in poi: "0123 R" / "MKM • EN"): se il codice del set
//    letto è uno dei set in cui la carta è stata stampata e il numero coincide, l'edizione è certa.
// 2) Confronto dell'immagine (illustrazione e cornice) con le immagini di tutte le stampe di quella carta.
// L'edizione viene scelta da sola solo con prova netta; altrimenti si mostrano le stampe più simili e sceglie l'utente.
import { getPrints, getSets } from './db.js';
import { printImg } from './art.js';
import { getReader } from './scan.js';

import { P, parseCollector } from './collector.js';

export { P, parseCollector };

// ---------- confronto delle immagini ----------
const W = 32, H = 44; // carta intera in miniatura (stesse proporzioni)
const ART = { x: 0.08, y: 0.11, w: 0.84, h: 0.44 }; // zona dell'illustrazione nelle cornici normali
function thumb(src, sx, sy, sw, sh) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
  const full = ctx.getImageData(0, 0, W, H).data;
  const a = document.createElement('canvas');
  a.width = 24; a.height = 14;
  const actx = a.getContext('2d', { willReadFrequently: true });
  actx.drawImage(src, sx + sw * ART.x, sy + sh * ART.y, sw * ART.w, sh * ART.h, 0, 0, 24, 14);
  return { full: vec(full), art: vec(actx.getImageData(0, 0, 24, 14).data) };
}
function vec(d) {
  const v = new Float32Array((d.length / 4) * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) { v[j++] = d[i]; v[j++] = d[i + 1]; v[j++] = d[i + 2]; }
  let m = 0; for (const x of v) m += x; m /= v.length;
  let s = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= s;
  return v;
}
const corr = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const thumbCache = new Map();
async function printThumb(id) {
  if (!thumbCache.has(id)) {
    const p = (async () => {
      const res = await fetch(printImg(id, 'small'), { mode: 'cors', credentials: 'omit' });
      if (!res.ok) throw new Error(`immagine ${res.status}`);
      const bmp = await createImageBitmap(await res.blob());
      return thumb(bmp, 0, 0, bmp.width, bmp.height);
    })();
    thumbCache.set(id, p);
    p.catch(() => thumbCache.delete(id));
    if (thumbCache.size > 400) thumbCache.delete(thumbCache.keys().next().value);
  }
  return thumbCache.get(id);
}
/** Somiglianza 0..1 tra la foto (riquadro della carta) e ogni stampa. */
async function imageScores(source, box, prints) {
  const shot = thumb(source, box.x, box.y, box.w, box.h);
  const out = new Map();
  const queue = [...prints];
  const worker = async () => {
    while (queue.length) {
      const p = queue.shift();
      try {
        const t = await printThumb(p[P.id]);
        out.set(p[P.id], Math.max(0, (corr(shot.full, t.full) + corr(shot.art, t.art)) / 2));
      } catch { /* immagine non disponibile (offline): nessun punteggio */ }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

// ---------- lettura della riga del collezionista ----------
function collectorCrop(source, box) {
  const rx = box.x + box.w * 0.03, ry = box.y + box.h * 0.9, rw = box.w * 0.5, rh = box.h * 0.09;
  const scale = Math.max(1, 80 / rh);
  const cv = document.createElement('canvas');
  cv.width = Math.round(rw * scale); cv.height = Math.round(rh * scale);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, rx, ry, rw, rh, 0, 0, cv.width, cv.height);
  const img = ctx.getImageData(0, 0, cv.width, cv.height);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = v; sum += v; }
  const dark = sum / (d.length / 4) < 128; // testo chiaro su fondo scuro: si inverte
  for (let i = 0; i < d.length; i += 4) { const v = dark ? 255 - d[i] : d[i]; d[i] = d[i + 1] = d[i + 2] = v; }
  ctx.putImageData(img, 0, 0);
  return cv;
}
async function readCollector(source, box) {
  const reader = await getReader();
  await reader.setParameters({ tessedit_pageseg_mode: '6' });
  try { return (await reader.recognize(collectorCrop(source, box))).data.text; }
  finally { await reader.setParameters({ tessedit_pageseg_mode: '7' }); }
}

export const SURE_MIN = 0.6; // somiglianza minima della prima stampa
export const SURE_GAP = 0.15; // distacco minimo dalla seconda

/**
 * Stampe della carta ordinate dalla più probabile, e l'edizione certa se c'è.
 * @param shot { source, box } della foto, oppure null (carta scelta a mano: solo l'elenco, nessuna scelta automatica)
 * @returns {{ list: {row, score:number|null}[], sure: row|null, reason: 'collector'|'image'|'only'|null, read: string }}
 */
export async function identifyEdition(card, shot, lang = '') {
  let prints = await getPrints(card.id);
  if (!prints.length) return { list: [], sure: null, reason: null, read: '' };
  // stampe nella lingua della carta (se l'app le ha) + quelle inglesi, che rappresentano tutte le edizioni
  if (lang && lang !== 'en') prints = prints.filter((p) => !p[P.lang] || p[P.lang] === lang);
  else prints = prints.filter((p) => !p[P.lang]);
  if (prints.length === 1) return { list: [{ row: prints[0], score: null }], sure: prints[0], reason: 'only', read: '' };
  if (!shot) return { list: prints.map((row) => ({ row, score: null })), sure: null, reason: null, read: '' };

  const read = await readCollector(shot.source, shot.box).catch(() => '');
  const col = parseCollector(read, prints);
  const pool = col?.options?.length ? col.options : prints;
  const scores = await imageScores(shot.source, shot.box, pool.length > 1 ? pool : prints);
  const list = prints.map((row) => ({ row, score: scores.get(row[P.id]) ?? null }))
    .sort((a, b) => (col?.match === b.row) - (col?.match === a.row) || (b.score ?? -1) - (a.score ?? -1));
  if (col?.match) return { list, sure: col.match, reason: 'collector', read };
  const [a, b] = list;
  const sure = a?.score != null && a.score >= SURE_MIN && (b?.score == null || a.score - b.score >= SURE_GAP) && (!col?.options || col.options.includes(a.row)) ? a.row : null;
  return { list, sure, reason: sure ? 'image' : null, read };
}

let setNames = null;
/** Nome del set dal codice (dai dati dell'app). */
export async function setName(code) {
  setNames ||= await getSets().catch(() => ({}));
  return setNames?.[code]?.[0] || String(code).toUpperCase();
}
export async function setNamesMap() { setNames ||= await getSets().catch(() => ({})); return setNames; }
