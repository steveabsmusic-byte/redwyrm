// Versioni preferite delle carte (quale illustrazione mostrare) e indirizzi delle immagini di Scryfall per stampa.
const KEY = 'rw.art';
let cache = null;
const read = () => { if (!cache) { try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { cache = {}; } } return cache; };
/** Immagine di una stampa: size = small | normal | large | art_crop; face = 0 fronte, 1 retro. */
export const printImg = (id, size = 'normal', face = 0) => `https://cards.scryfall.io/${size}/${face ? 'back' : 'front'}/${id[0]}/${id[1]}/${id}.jpg`;
export const preferredPrint = (oid) => read()[oid] || null; // { id, dual }
export function setPreferredPrint(oid, row) {
  const m = read();
  if (row) m[oid] = { id: row[0], dual: row[13] === 2, set: row[1], cn: row[2] }; else delete m[oid];
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch {}
  window.dispatchEvent(new Event('rw-art'));
}
/** Immagine da mostrare per una carta: la versione scelta dall'utente, se c'è, altrimenti quella standard. */
export function cardImg(card, size = 'normal') {
  const p = preferredPrint(card.id);
  if (p) return printImg(p.id, size === 's' ? 'small' : size === 'a' ? 'art_crop' : 'normal');
  return size === 's' ? card.img?.s : size === 'a' ? card.img?.a : card.img?.n;
}
