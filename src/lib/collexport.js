// Esportazione della collezione per altri siti e app.
// Formati verificati sulle guide pubbliche (dicembre 2026):
//  - testo "1 Lightning Bolt (2X2) 117 *F*": il formato con set e numero che Moxfield, Archidekt e ManaBox leggono
//  - CSV Moxfield: intestazione della guida di Moxfield (Count, Tradelist Count, Name, Edition = codice del set, ...)
//  - CSV con Scryfall ID: colonne riconosciute da ManaBox (Name, Set code, Collector number, Foil, Quantity, Language,
//    Scryfall ID); lo Scryfall ID toglie ogni ambiguità anche su Archidekt
//    (i valori ammessi nella colonna Foil di ManaBox non sono documentati: si usa "foil" o vuoto, come per Moxfield)
const LANG_NAMES = { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', zhs: 'Simplified Chinese', zht: 'Traditional Chinese' };
const csv = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const rowsOf = (engine, items) => [...items.values()].filter((r) => r.qty > 0 && engine.byId.get(r.id))
  .map((r) => ({ ...r, name: engine.byId.get(r.id).n }))
  .sort((a, b) => a.name.localeCompare(b.name) || a.set.localeCompare(b.set) || String(a.cn).localeCompare(String(b.cn)));

/** "4 Lightning Bolt (2X2) 117 *F*"; senza edizione nota solo "4 Lightning Bolt". */
export function toText(engine, items) {
  return rowsOf(engine, items).map((r) => `${r.qty} ${r.name}${r.set ? ` (${r.set.toUpperCase()})${r.cn ? ` ${r.cn}` : ''}` : ''}${r.foil ? ' *F*' : ''}`).join('\n');
}
/** Solo nomi e quantità, tutte le edizioni insieme (per siti che non leggono il set). */
export function toPlain(engine, items) {
  const m = new Map();
  for (const r of rowsOf(engine, items)) m.set(r.name, (m.get(r.name) || 0) + r.qty);
  return [...m.entries()].map(([n, q]) => `${q} ${n}`).join('\n');
}
export function toMoxfieldCsv(engine, items) {
  const head = ['Count', 'Tradelist Count', 'Name', 'Edition', 'Condition', 'Language', 'Foil', 'Tags', 'Last Modified', 'Collector Number', 'Alter', 'Proxy', 'Purchase Price'];
  // la condizione non viene registrata: colonna vuota
  const lines = rowsOf(engine, items).map((r) => [r.qty, '', r.name, r.set, '', LANG_NAMES[r.lang || 'en'] || 'English', r.foil ? 'foil' : '', '', '', r.cn, '', '', ''].map(csv).join(','));
  return [head.join(','), ...lines].join('\n');
}
export function toScryfallCsv(engine, items) {
  const head = ['Name', 'Set code', 'Collector number', 'Foil', 'Quantity', 'Language', 'Scryfall ID'];
  // lo Scryfall ID è quello della stampa inglese: per le carte in altre lingue si lascia vuoto (vale set + numero + lingua)
  const lines = rowsOf(engine, items).map((r) => [r.name, r.set, r.cn, r.foil ? 'foil' : '', r.qty, r.lang || 'en', !r.lang || r.lang === 'en' ? r.pid : ''].map(csv).join(','));
  return [head.join(','), ...lines].join('\n');
}
export const FORMATS = [
  { id: 'text', ext: 'txt', make: toText },
  { id: 'plain', ext: 'txt', make: toPlain },
  { id: 'moxfield', ext: 'csv', make: toMoxfieldCsv },
  { id: 'scryfall', ext: 'csv', make: toScryfallCsv },
];
