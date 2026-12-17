// Riconoscimento delle carte dalla foto: si legge la riga del nome (tesseract.js, tutto sul dispositivo)
// e si cerca il nome più simile tra tutte le carte, in inglese e nelle lingue tradotte.
// Nessun servizio esterno: i file del lettore stanno nella cartella "ocr" del sito.

/** Nome normalizzato per il confronto: minuscole, senza accenti, solo lettere/cifre e spazi. */
export function normName(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’`']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const LN_LANGS = ['it', 'es', 'fr', 'de', 'pt', 'ja']; // ordine di lnames.json
/** Indice dei nomi (una volta per motore): [nome normalizzato, id, bigrammi, lingua]. */
function nameList(engine) {
  if (engine._scanNames) return engine._scanNames;
  const seen = new Map();
  const out = [];
  const add = (name, id, lang) => {
    const n = normName(name);
    if (n.length < 2) return;
    const k = seen.get(`${n}|${id}`);
    if (k != null) { if (out[k][3] !== lang) out[k][3] = ''; return; } // stesso nome in più lingue: lingua non deducibile
    seen.set(`${n}|${id}`, out.length);
    out.push([n, id, grams(n), lang]);
  };
  for (const c of engine.cards) {
    if (c.fun) continue;
    add(c.n, c.id, 'en');
    for (const f of c.faces || []) add(f.n, c.id, 'en');
    const ln = engine.lnames?.[c.id];
    if (ln) ln.forEach((x, i) => x && add(x, c.id, LN_LANGS[i]));
    else for (const x of c._lnRaw || []) add(x, c.id, '');
  }
  engine._scanNames = out;
  return out;
}
function grams(s) {
  const g = new Set();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
  return g;
}
function dice(a, b) {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size || 1);
}
function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const ratio = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

/** Pulisce il testo letto: toglie i simboli di mana e le lettere isolate in fondo alla riga. */
export function cleanOcr(text) {
  const lines = String(text || '').split('\n').map((l) => normName(l)).filter((l) => l.replace(/ /g, '').length >= 3);
  // la riga più lunga è quasi sempre il nome
  let s = lines.sort((a, b) => b.length - a.length)[0] || '';
  s = s.replace(/(?:\s+\S{1,2})+$/, '').replace(/^(?:\S{1,1}\s+)+/, '').trim();
  return s;
}

/**
 * Carte il cui nome somiglia di più al testo letto.
 * @returns {{card:object, score:number, name:string, lang:string}[]} al massimo `max`, dal più simile; score 0..1; lang = lingua del nome letto
 */
export function matchName(engine, text, max = 5) {
  const q = cleanOcr(text);
  if (q.length < 3) return [];
  const qg = grams(q);
  const best = new Map();
  for (const [n, id, g, lang] of nameList(engine)) {
    if (n.length < q.length * 0.5 || n.length > q.length * 1.8 + 4) continue;
    if (dice(qg, g) < 0.25) continue;
    // il testo letto può avere caratteri in più alla fine (simboli di mana): si confronta anche con la parte iniziale
    let sc = ratio(q, n);
    if (q.length > n.length) sc = Math.max(sc, ratio(q.slice(0, n.length), n) - 0.05 * Math.min(1, (q.length - n.length) / 4));
    const old = best.get(id);
    if (!old || sc > old.score) best.set(id, { id, score: sc, name: n, lang });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, max)
    .map((x) => ({ card: engine.byId.get(x.id), score: x.score, name: x.name, lang: x.lang })).filter((x) => x.card);
}

// ---------- lettore (tesseract.js), caricato solo alla prima foto ----------
let workerP = null;
/** Lettore condiviso: inglese + italiano, modello LSTM, una riga di testo. */
export function getReader(onProgress) {
  if (!workerP) {
    const base = `${import.meta.env?.BASE_URL ?? './'}ocr`;
    workerP = import('tesseract.js').then(async ({ createWorker }) => {
      const w = await createWorker(['eng', 'ita'], 1, {
        workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, gzip: true,
        logger: (m) => onProgress?.(m),
      });
      await w.setParameters({ tessedit_pageseg_mode: '7', preserve_interword_spaces: '1' }); // una sola riga
      return w;
    });
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

/**
 * Ritaglia la riga del nome da un'immagine (video, foto) e la prepara per la lettura:
 * scala di grigi, contrasto, ingrandimento. `box` è il riquadro della carta nell'immagine (in pixel).
 * Ritorna due canvas: normale e invertito (per i nomi chiari su fondo scuro).
 */
export function titleCrops(source, sw, sh, box) {
  const b = box || { x: 0, y: 0, w: sw, h: sh };
  // riga del nome: circa dal 3,5% all'11% dell'altezza della carta, quasi tutta la larghezza
  const rx = b.x + b.w * 0.05, ry = b.y + b.h * 0.035, rw = b.w * 0.9, rh = b.h * 0.075;
  const scale = Math.max(1, 90 / rh);
  const cw = Math.round(rw * scale), ch = Math.round(rh * scale);
  const make = (invert) => {
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, rx, ry, rw, rh, 0, 0, cw, ch);
    const img = ctx.getImageData(0, 0, cw, ch);
    const d = img.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const k = 255 / Math.max(1, hi - lo);
    for (let i = 0; i < d.length; i += 4) { let v = (d[i] - lo) * k; if (invert) v = 255 - v; d[i] = d[i + 1] = d[i + 2] = v; }
    ctx.putImageData(img, 0, 0);
    return cv;
  };
  return [make(false), make(true)];
}

/** Legge il nome da una foto: prova normale e invertito, tiene la corrispondenza migliore. */
export async function recognizeCard(engine, source, sw, sh, box, onProgress) {
  const reader = await getReader(onProgress);
  let best = { text: '', matches: [] };
  for (const cv of titleCrops(source, sw, sh, box)) {
    const { data } = await reader.recognize(cv);
    const matches = matchName(engine, data.text);
    if (!best.matches.length || (matches[0]?.score || 0) > (best.matches[0]?.score || 0)) best = { text: data.text, matches };
    if ((matches[0]?.score || 0) >= 0.9) break;
  }
  return best;
}
