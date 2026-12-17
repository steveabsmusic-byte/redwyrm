// Copia nel sito i file per leggere il nome delle carte dalle foto (tesseract.js), così l'app non dipende da CDN esterni.
// Solo il motore LSTM (OEM 1) e i modelli "best_int" di inglese e italiano: i file vengono scaricati dal telefono solo alla prima foto.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const out = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'ocr');
fs.mkdirSync(out, { recursive: true });
const dir = (pkg) => path.dirname(require.resolve(`${pkg}/package.json`));
const files = [
  [path.join(dir('tesseract.js'), 'dist', 'worker.min.js'), 'worker.min.js'],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => [path.join(dir('tesseract.js-core'), f), f]),
  ...['eng', 'ita'].map((l) => [path.join(dir(`@tesseract.js-data/${l}`), '4.0.0_best_int', `${l}.traineddata.gz`), `${l}.traineddata.gz`]),
];
for (const [from, to] of files) fs.copyFileSync(from, path.join(out, to));
console.log(`OCR: ${files.length} file copiati in public/ocr`);
