#!/usr/bin/env node
/**
 * Redwyrm — costruzione del database offline.
 *
 * Scarica i bulk ufficiali e produce file compatti in public/data/:
 *   cards.json        una voce per carta (oracle_id), solo carte esistenti su carta
 *   names-<lang>.json nomi/tipo/testo stampati nelle altre lingue
 *   dict.json         dizionario tipi e parole chiave ricavato dalle stampe ufficiali
 *   combos.json       combo di Commander Spellbook in forma compatta
 *   prices.json       prezzo più basso per carta su ogni mercato (MTGJSON, ed eventualmente CardTrader)
 *   manifest.json     versione e dimensioni
 *
 * Uso:
 *   node scripts/build-data.mjs                         (scarica da Scryfall e Commander Spellbook)
 *   node scripts/build-data.mjs --cards f.json --combos v.json   (file locali, per i test)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import StreamJson from 'stream-json';
import StreamArrayMod from 'stream-json/streamers/StreamArray.js';
import StreamObjectMod from 'stream-json/streamers/StreamObject.js';
import PickMod from 'stream-json/filters/Pick.js';
import crypto from 'node:crypto';
import { TEXT_SHARDS, shardOf, shardFile, printFile } from '../src/lib/shard.js';

const { parser } = StreamJson;
const { streamArray } = StreamArrayMod;
const { streamObject } = StreamObjectMod;
const { pick } = PickMod;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '..', 'public', 'data');
const UA = 'Redwyrm/0.1 (free fan app; https://github.com/)';
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), [])
);

// Aumentare quando cambia la forma dei file: l'app rifiuta dati che non sa leggere.
const DATA_FORMAT = 4;
const LANGS = ['it', 'es', 'fr', 'de', 'pt', 'ja'];
const SKIP_LAYOUTS = new Set([
  'token', 'double_faced_token', 'emblem', 'art_series', 'planar', 'scheme', 'vanguard', 'augment', 'host',
]);
const SKIP_SET_TYPES = new Set(['token', 'memorabilia', 'minigame']);
const FORMATS = [
  'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper', 'brawl', 'standardbrawl',
  'historic', 'timeless', 'oathbreaker', 'predh', 'paupercommander', 'premodern', 'penny', 'duel', 'oldschool', 'future', 'gladiator', 'alchemy',
];

// ---------- input helpers ----------
async function openJsonStream(source) {
  if (fs.existsSync(source)) {
    let s = fs.createReadStream(source);
    if (source.endsWith('.gz')) s = s.pipe(zlib.createGunzip());
    return s;
  }
  const res = await fetch(source, { headers: { 'User-Agent': UA, Accept: '*/*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${source}`);
  const body = Readable.fromWeb(res.body);
  // Se il file è .gz e il server non lo ha già decompresso, lo decomprimiamo noi.
  const first = await new Promise((resolve, reject) => {
    body.once('readable', () => {
      const chunk = body.read(2);
      if (chunk) body.unshift(chunk);
      resolve(chunk);
    });
    body.once('error', reject);
  });
  if (first && first[0] === 0x1f && first[1] === 0x8b) return body.pipe(zlib.createGunzip());
  return body;
}

async function scryfallBulkUri(type) {
  const res = await fetch('https://api.scryfall.com/bulk-data', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Scryfall bulk-data HTTP ${res.status}`);
  const json = await res.json();
  const item = json.data.find((d) => d.type === type);
  if (!item) throw new Error(`bulk ${type} non trovato`);
  // Scryfall ha pubblicato prima file JSON (download_uri), oggi file JSONL compressi (jsonl_download_uri).
  const uri = item.jsonl_download_uri || item.download_uri;
  if (!uri) throw new Error(`bulk ${type}: nessun indirizzo di download nella risposta (${Object.keys(item).join(', ')})`);
  return uri;
}

/** Legge un file di carte riga per riga (JSONL) o come elenco JSON, e restituisce un oggetto alla volta. */
async function* readRecords(source) {
  const stream = await openJsonStream(source);
  const isLines = /\.jsonl(\.gz)?(\?|$)/.test(source);
  if (isLines) {
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of rl) {
      const t = line.trim();
      if (t) yield JSON.parse(t);
    }
    return;
  }
  for await (const { value } of stream.pipe(parser()).pipe(streamArray())) yield value;
}

// ---------- helpers ----------
const legalBits = (leg = {}) => FORMATS.filter((f) => leg[f] === 'legal' || leg[f] === 'restricted');
const faceText = (c) =>
  c.card_faces && !c.oracle_text ? c.card_faces.map((f) => f.oracle_text || '').join('\n//\n') : c.oracle_text || '';
const facePrinted = (c, key) =>
  c.card_faces && !c[key] ? c.card_faces.map((f) => f[key] || '').join(key === 'printed_text' ? '\n//\n' : ' // ') : c[key] || '';
const imageOf = (c) => c.image_uris || c.card_faces?.[0]?.image_uris || null;
const oracleIdOf = (c) => c.oracle_id || c.card_faces?.[0]?.oracle_id;
const num = (v) => (v == null || v === '' ? null : Number(v));
const splitType = (tl) => {
  const parts = tl.split(/\s+[—–-]\s+|\s*[:：]\s+/);
  return { left: (parts[0] || '').trim(), right: (parts[1] || '').trim() };
};
const stripReminder = (s) => s.replace(/[（(][^)）]*[)）]/g, '').trim();

function better(a, b) {
  // Preferisce la stampa più adatta a rappresentare la carta: cartacea, non promo, immagine buona, più recente.
  const score = (c) =>
    (c.games?.includes('paper') ? 8 : 0) + (!c.promo ? 4 : 0) + (c.highres_image ? 2 : 0) + (!c.variation ? 1 : 0);
  const sa = score(a), sb = score(b);
  if (sa !== sb) return sa > sb;
  return (a.released_at || '') > (b.released_at || '');
}

// ---------- 1. carte ----------

// Illustrazione "iconica": quella ristampata in più set (la più riconoscibile per i giocatori),
// a parità quella uscita per prima. Per mostrarla si usa una stampa normale (niente promo,
// senza bordo, showcase, arte estesa, senza testo, Secret Lair), la più recente in alta qualità.
const SPECIAL_SET_TYPES = new Set(['box', 'promo', 'masterpiece', 'from_the_vault', 'premium_deck', 'spellbook', 'arsenal', 'treasure_chest', 'alchemy', 'vanguard', 'planechase', 'archenemy']);
// ristampe con timbro o cornice di altri set (The List, Mystery Booster): non sono la "versione normale"
const STAMPED_SETS = new Set(['plst', 'plist', 'mb1', 'mb2', 'fmb1', 'ulst', 'sunf', 'pagl']);
const plainPrint = (c) => {
  const fe = c.frame_effects || [];
  return !c.promo && !c.textless && !c.full_art && !c.variation && c.border_color !== 'borderless' && c.border_color !== 'gold' &&
    !fe.some((f) => ['showcase', 'extendedart', 'inverted', 'etched', 'shatteredglass', 'fullart'].includes(f)) &&
    !SPECIAL_SET_TYPES.has(c.set_type) && !STAMPED_SETS.has(c.set) && !(c.finishes || []).every((f) => f === 'etched');
};
function noteArt(store, c) {
  const ill = c.illustration_id || c.card_faces?.[0]?.illustration_id;
  if (!ill) return;
  const oid = oracleIdOf(c);
  let m = store.get(oid);
  if (!m) store.set(oid, (m = new Map()));
  let a = m.get(ill);
  if (!a) m.set(ill, (a = { sets: new Set(), first: '9999', pick: null }));
  a.sets.add(c.set);
  if ((c.released_at || '9999') < a.first) a.first = c.released_at || '9999';
  if (!plainPrint(c) || !imageOf(c) && !c.card_faces?.[0]?.image_uris) return;
  const rank = (x) => (x.highres_image ? 1 : 0);
  const cur = a.pick;
  if (!cur || rank(c) > rank(cur) || (rank(c) === rank(cur) && (c.released_at || '') > (cur.released_at || ''))) a.pick = c;
}
function iconicPrint(m) {
  if (!m) return null;
  const arts = [...m.values()].filter((a) => a.pick);
  if (!arts.length) return null;
  arts.sort((x, y) => y.sets.size - x.sets.size || x.first.localeCompare(y.first));
  arts[0].pick.__sets = arts[0].sets.size;
  return arts[0].pick;
}

// Una stampa in forma compatta:
// [id, set, numero, rarità, data, segni, eur, eurFoil, usd, usdFoil, artista, illustrazione, lingua, facce]
// segni: B senza bordo, S showcase, X arte estesa, F arte intera, E etched, P promo, T senza testo, R cornice retrò,
//        N numerata, f esiste in foil, n esiste non foil
const printRow = (c) => {
  const fe = c.frame_effects || [];
  const fin = c.finishes || [];
  const flags = [
    c.border_color === 'borderless' && 'B', fe.includes('showcase') && 'S', fe.includes('extendedart') && 'X', c.full_art && 'F',
    fin.includes('etched') && 'E', c.promo && 'P', c.textless && 'T', (c.frame === '1993' || c.frame === '1997') && 'R',
    (c.promo_types || []).includes('serialized') && 'N', fin.includes('foil') && 'f', fin.includes('nonfoil') && 'n',
  ].filter(Boolean).join('');
  const ill = (c.illustration_id || c.card_faces?.[0]?.illustration_id || '').slice(0, 8);
  const dual = !c.image_uris && c.card_faces?.[1]?.image_uris ? 2 : 1;
  return [c.id, c.set, c.collector_number, (c.rarity || 'c')[0], c.released_at || '', flags,
    num(c.prices?.eur), num(c.prices?.eur_foil), num(c.prices?.usd), num(c.prices?.usd_foil),
    c.artist || c.card_faces?.[0]?.artist || '', ill, c.lang === 'en' ? '' : c.lang, dual];
};

async function buildCards() {
  const source = args.cards || (await scryfallBulkUri('all_cards'));
  console.log('Carte da:', source);

  const best = new Map(); // oracle_id -> card (en)
  const arts = new Map(); // oracle_id -> illustrazione -> {sets, first, pick}
  const paper = new Set(); // oracle_id esistenti su carta
  const minPrice = new Map(); // oracle_id -> {eur, usd}
  const prints = new Map(); // oracle_id -> stampe su carta (inglese + illustrazioni uniche in altre lingue)
  const sets = {}; // codice -> [nome, data, tipo]
  const printed = Object.fromEntries(LANGS.map((l) => [l, new Map()])); // lang -> oracle_id -> [name,type,text]
  const typeVotes = Object.fromEntries(LANGS.map((l) => [l, new Map()])); // lang -> local -> Map(en->n)
  const kwVotes = Object.fromEntries(LANGS.map((l) => [l, new Map()]));
  let n = 0;

  const vote = (store, local, en) => {
    local = local.toLowerCase().trim();
    if (!local || local.length > 40) return;
    let m = store.get(local);
    if (!m) store.set(local, (m = new Map()));
    m.set(en, (m.get(en) || 0) + 1);
  };

  for await (const c of readRecords(source)) {
    n++;
    if (n % 100000 === 0) console.log(`  ${n} stampe lette`);
    const oid = oracleIdOf(c);
    if (!oid || SKIP_LAYOUTS.has(c.layout) || SKIP_SET_TYPES.has(c.set_type)) continue;
    if (c.type_line && /^(Token|Card|Emblem)\b/.test(c.type_line)) continue;
    const isPaper = c.games?.includes('paper');
    if (isPaper) {
      paper.add(oid);
      if (global.__printOracle) global.__printOracle.set(c.id, oid);
      if (!sets[c.set]) sets[c.set] = [c.set_name, c.released_at || '', c.set_type];
      (prints.get(oid) || prints.set(oid, []).get(oid)).push(printRow(c));
      const p = minPrice.get(oid) || { eur: null, usd: null };
      const eur = num(c.prices?.eur), usd = num(c.prices?.usd);
      if (eur != null && (p.eur == null || eur < p.eur)) p.eur = eur;
      if (usd != null && (p.usd == null || usd < p.usd)) p.usd = usd;
      minPrice.set(oid, p);
    }

    if (c.lang === 'en') {
      if (isPaper) noteArt(arts, c);
      const prev = best.get(oid);
      if (!prev || better(c, prev)) best.set(oid, c);
      continue;
    }
    if (!LANGS.includes(c.lang) || !isPaper) continue;

    const pName = facePrinted(c, 'printed_name');
    const pType = facePrinted(c, 'printed_type_line');
    const pText = facePrinted(c, 'printed_text');
    if (pName) {
      const cur = printed[c.lang].get(oid);
      // tiene la stampa più recente (traduzione più aggiornata)
      if (!cur || (c.released_at || '') > cur[3]) printed[c.lang].set(oid, [pName, pType, pText, c.released_at || '']);
    }

    // Dizionario tipi: solo stampe a faccia singola, per un allineamento certo.
    if (!c.card_faces && c.type_line && c.printed_type_line) {
      const en = splitType(c.type_line), loc = splitType(c.printed_type_line);
      if (en.left && !en.left.includes(' ') && loc.left) vote(typeVotes[c.lang], loc.left, en.left);
      const enSub = en.right.split(' ').filter(Boolean);
      if (enSub.length === 1 && loc.right && !loc.right.includes(' ')) vote(typeVotes[c.lang], loc.right, enSub[0]);
    }
    // Dizionario parole chiave: prima riga del testo = una sola parola chiave.
    if (!c.card_faces && c.oracle_text && c.printed_text && c.keywords?.length) {
      const enFirst = c.oracle_text.split('\n')[0].replace(/\s*\(.*\)$/, '').trim();
      const kw = c.keywords.find((k) => k.toLowerCase() === enFirst.toLowerCase());
      if (kw) {
        const locFirst = stripReminder(c.printed_text.split('\n')[0]).replace(/[.。]$/, '');
        if (locFirst && !/[,，、]/.test(locFirst)) vote(kwVotes[c.lang], locFirst, kw);
      }
    }
  }
  console.log(`Stampe lette: ${n}. Carte uniche (en): ${best.size}. Esistenti su carta: ${paper.size}`);
  // stampe: tutte quelle inglesi + quelle in altre lingue con un'illustrazione che in inglese non esiste
  for (const [oid, list] of prints) {
    const enArt = new Set(list.filter((r) => !r[12]).map((r) => r[11]));
    const seen = new Set();
    const keep = list.filter((r) => {
      if (!r[12]) return true;
      if (enArt.has(r[11]) || seen.has(r[11])) return false;
      seen.add(r[11]);
      return true;
    });
    keep.sort((a, b) => (b[4] || '').localeCompare(a[4] || '') || a[1].localeCompare(b[1]));
    prints.set(oid, keep);
  }

  const cards = [];
  const iconLog = new Map();
  for (const [oid, c] of best) {
    if (!paper.has(oid)) continue; // solo carte che esistono fisicamente
    const icon = iconicPrint(arts.get(oid)) || c;
    iconLog.set(c.name, `${icon.set_name} (${(icon.released_at || '').slice(0, 4)}) arte di ${icon.artist || icon.card_faces?.[0]?.artist} in ${icon.__sets || '?'} set`);
    const img = imageOf(icon);
    const iconFaces = icon.card_faces;
    const faces = c.card_faces?.map((f, i) => ({
      n: f.name, mc: f.mana_cost || '', tl: f.type_line || '', ot: f.oracle_text || '',
      p: f.power ?? null, t: f.toughness ?? null, l: f.loyalty ?? null,
      img: iconFaces?.[i]?.image_uris?.normal || f.image_uris?.normal || null,
    }));
    const price = minPrice.get(oid) || {};
    cards.push({
      id: oid,
      n: c.name,
      mc: c.mana_cost ?? faces?.map((f) => f.mc).filter(Boolean).join(' // ') ?? '',
      mv: c.cmc ?? 0,
      tl: c.type_line || faces?.map((f) => f.tl).join(' // ') || '',
      ot: faceText(c),
      c: c.colors ?? c.card_faces?.[0]?.colors ?? [],
      ci: c.color_identity || [],
      kw: c.keywords || [],
      p: c.power ?? faces?.[0]?.p ?? null,
      t: c.toughness ?? faces?.[0]?.t ?? null,
      l: c.loyalty ?? faces?.[0]?.l ?? null,
      r: c.rarity,
      s: icon.set,
      sn: icon.set_name,
      rel: c.released_at,
      sy: icon !== c ? (icon.released_at || "").slice(0, 4) || undefined : undefined,
      lay: c.layout,
      leg: legalBits(c.legalities),
      rs: FORMATS.filter((f) => c.legalities?.[f] === 'restricted'),
      gc: c.game_changer || false,
      er: c.edhrec_rank ?? null,
      fun: c.set_type === 'funny' || undefined,
      img: img ? { s: img.small, n: img.normal, a: img.art_crop } : null,
      faces: faces && faces.length > 1 ? faces : undefined,
      eur: price.eur ?? null,
      usd: price.usd ?? null,
      buy: {
        cm: c.purchase_uris?.cardmarket || null,
        tcg: c.purchase_uris?.tcgplayer || null,
      },
      sf: c.scryfall_uri,
      pm: c.produced_mana,
    });
  }
  cards.sort((a, b) => a.n.localeCompare(b.n));
  for (const nm of ['Sol Ring', 'Lightning Bolt', 'Counterspell', 'Llanowar Elves', 'Swords to Plowshares', 'Dark Ritual', 'Brainstorm', 'Birds of Paradise', 'Command Tower', 'Giant Growth', 'Shivan Dragon', 'Island']) {
    if (iconLog.has(nm)) console.log(`  iconica: ${nm} → ${iconLog.get(nm)}`);
  }

  const pickMajority = (store, min = 2) => {
    const out = {};
    for (const [local, m] of store) {
      const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]);
      const [en, count] = sorted[0];
      const total = sorted.reduce((s, [, k]) => s + k, 0);
      if (count >= min && count / total >= 0.8) out[local] = en;
    }
    return out;
  };
  const dict = { types: {}, keywords: {} };
  for (const l of LANGS) {
    dict.types[l] = pickMajority(typeVotes[l]);
    dict.keywords[l] = pickMajority(kwVotes[l]);
  }
  const names = {};
  const valid = new Set(cards.map((c) => c.id));
  for (const l of LANGS) {
    names[l] = [];
    for (const [oid, [nm, tl, tx]] of printed[l]) if (valid.has(oid)) names[l].push([oid, nm, tl, tx]);
  }
  return { prints, sets, cards, dict, names };
}

// ---------- 2. combo ----------
async function buildCombos(cardByName) {
  const source = args.combos || 'https://json.commanderspellbook.com/variants.json.gz';
  console.log('Combo da:', source);
  let stream;
  try {
    stream = (await openJsonStream(source)).pipe(parser()).pipe(pick({ filter: 'variants' })).pipe(streamArray());
  } catch (e) {
    console.warn('Combo non disponibili:', e.message);
    return { strings: [], combos: [] };
  }
  const combos = [];
  const strings = [];
  const strIdx = new Map();
  const S = (x) => {
    if (!strIdx.has(x)) { strIdx.set(x, strings.length); strings.push(x); }
    return strIdx.get(x);
  };
  try {
  for await (const { value: v } of stream) {
    if (v.status && !['OK', 'E'].includes(v.status)) continue;
    const ids = [];
    let missing = false;
    for (const u of v.uses || []) {
      const card = cardByName.get(u.card?.name);
      if (!card) { missing = true; break; }
      ids.push(card.id);
    }
    if (missing || ids.length === 0) continue;
    const leg = v.legalities || {};
    combos.push({
      id: v.id,
      c: ids,
      req: (v.requires || []).map((r) => r.template?.name).filter(Boolean).map(S),
      prod: (v.produces || []).map((p) => p.feature?.name).filter(Boolean).map(S),
      pre: [v.easyPrerequisites, v.notablePrerequisites].filter(Boolean).join('\n'),
      d: v.description || '',
      mana: v.manaNeeded || '',
      ci: v.identity || '',
      pop: v.popularity ?? 0,
      br: v.bracketTag || '',
      leg: Object.keys(leg).filter((k) => leg[k]).map(S),
    });
  }
  } catch (e) {
    console.warn('Lettura combo interrotta:', e.message, `(tenute ${combos.length} combo)`);
  }
  combos.sort((a, b) => (b.pop || 0) - (a.pop || 0));
  console.log(`Combo: ${combos.length}`);
  return { strings, combos };
}


// ---------- prezzi per mercato ----------
// MTGJSON (licenza MIT) raccoglie ogni giorno i prezzi di vendita dei principali mercati.
// Per ogni carta (oracle_id) teniamo il prezzo più basso tra tutte le stampe, versione non foil.
const MTGJSON = 'https://mtgjson.com/api/v5';
const MARKETS = { cardmarket: 'cm', tcgplayer: 'tcg', cardkingdom: 'ck', manapool: 'mp', cardsphere: 'cs' };
async function streamDataObject(source, onEntry) {
  const stream = (await openJsonStream(source)).pipe(parser()).pipe(pick({ filter: 'data' })).pipe(streamObject());
  for await (const { key, value } of stream) onEntry(key, value);
}
const latest = (byDate) => {
  if (!byDate) return null;
  const k = Object.keys(byDate).sort().pop();
  return k ? byDate[k] : null;
};
async function buildPrices(cards) {
  const known = new Set(cards.map((c) => c.id));
  const out = { date: null, fx: { USD: null }, cur: { cm: 'EUR', tcg: 'USD', ck: 'USD', mp: 'USD', cs: 'USD', ct: 'EUR' }, p: {} };
  const put = (oid, m, v) => {
    if (!known.has(oid) || !(v > 0)) return;
    const cents = Math.round(v * 100);
    const row = (out.p[oid] ||= {});
    if (row[m] == null || cents < row[m]) row[m] = cents;
  };
  // cambio euro/dollaro della Banca Centrale Europea
  try {
    if (args.fx) out.fx.USD = Number(args.fx);
    else {
      const xml = await (await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { headers: { 'User-Agent': UA } })).text();
      const m = xml.match(/currency='USD' rate='([\d.]+)'/);
      if (m) out.fx.USD = Number(m[1]);
      const d = xml.match(/time='(\d{4}-\d\d-\d\d)'/);
      if (d) out.fxDate = d[1];
    }
  } catch (e) { console.warn('Cambio BCE non disponibile:', e.message); }
  try {
    const uuidOracle = new Map();
    await streamDataObject(args.identifiers || `${MTGJSON}/AllIdentifiers.json.gz`, (uuid, c) => {
      const oid = c.identifiers?.scryfallOracleId;
      if (oid && !c.isOnlineOnly) uuidOracle.set(uuid, oid);
    });
    console.log('Identificativi MTGJSON:', uuidOracle.size);
    await streamDataObject(args.mtgprices || `${MTGJSON}/AllPricesToday.json.gz`, (uuid, pr) => {
      const oid = uuidOracle.get(uuid);
      if (!oid || !pr.paper) return;
      for (const [prov, m] of Object.entries(MARKETS)) {
        const v = latest(pr.paper[prov]?.retail?.normal);
        if (v != null) put(oid, m, v);
        const d = pr.paper[prov]?.retail?.normal && Object.keys(pr.paper[prov].retail.normal).sort().pop();
        if (d && (!out.date || d > out.date)) out.date = d;
      }
    });
  } catch (e) { console.warn('Prezzi MTGJSON non disponibili:', e.message); }
  if (process.env.CARDTRADER_TOKEN) {
    try { await cardTraderPrices(put, out); } catch (e) { console.warn('CardTrader non disponibile:', e.message); }
  }
  console.log('Prezzi per', Object.keys(out.p).length, 'carte');
  return out;
}

// CardTrader: solo se nel repository c'è il segreto CARDTRADER_TOKEN (token personale del profilo CardTrader).
// Una chiamata al secondo, come chiede la loro documentazione.
async function cardTraderPrices(put, out) {
  const H = { Authorization: `Bearer ${process.env.CARDTRADER_TOKEN}`, 'User-Agent': UA };
  const api = async (p) => {
    for (let k = 0; k < 3; k++) {
      const r = await fetch(`https://api.cardtrader.com/api/v2${p}`, { headers: H });
      if (r.status === 429) { await new Promise((z) => setTimeout(z, 3000)); continue; }
      if (!r.ok) throw new Error(`CardTrader ${r.status} ${p}`);
      return r.json();
    }
    throw new Error(`CardTrader 429 ${p}`);
  };
  const wait = () => new Promise((z) => setTimeout(z, 1100));
  const games = await api('/games');
  const mtg = (games.array || games).find((g) => /magic/i.test(g.name))?.id ?? 1;
  const expansions = (await api('/expansions')).filter((e) => e.game_id === mtg);
  const printOracle = global.__printOracle || new Map();
  let n = 0;
  for (const exp of expansions) {
    let bps, products;
    try {
      bps = await api(`/blueprints/export?expansion_id=${exp.id}`); await wait();
      products = await api(`/marketplace/products?expansion_id=${exp.id}`); await wait();
    } catch (e) { console.warn(e.message); continue; }
    const bpOracle = new Map();
    for (const b of bps) { const o = b.scryfall_id && printOracle.get(b.scryfall_id); if (o) bpOracle.set(b.id, o); }
    for (const [bp, list] of Object.entries(products)) {
      const oid = bpOracle.get(Number(bp));
      if (!oid) continue;
      for (const pr of list) {
        const pp = pr.properties_hash || {};
        if (pp.mtg_foil || /Played|Poor/.test(pp.condition || '') && !/Slightly/.test(pp.condition || '')) continue;
        const cur = pr.price?.currency || pr.price_currency;
        const cents = pr.price?.cents ?? pr.price_cents;
        if (!cents) continue;
        const eur = cur === 'EUR' ? cents / 100 : cur === 'USD' && out.fx.USD ? cents / 100 / out.fx.USD : null;
        if (eur) put(oid, 'ct', eur);
      }
    }
    if (++n % 50 === 0) console.log(`CardTrader: ${n}/${expansions.length} espansioni`);
  }
}

// ---------- main ----------
const t0 = Date.now();
fs.mkdirSync(OUT, { recursive: true });
if (process.env.CARDTRADER_TOKEN) global.__printOracle = new Map(); // serve solo per abbinare le stampe di CardTrader
const { prints, sets, cards, dict, names } = await buildCards();
const byName = new Map();
for (const c of cards) {
  byName.set(c.n, c);
  if (c.faces) for (const f of c.faces) if (!byName.has(f.n)) byName.set(f.n, c);
}
const cardIndex = new Map(cards.map((c, i) => [c.id, i]));
const comboData = await buildCombos(byName);
// indice leggero (sempre scaricato) + spiegazioni in pacchetti (scaricati in sottofondo)
const shards = Array.from({ length: TEXT_SHARDS }, () => ({}));
for (const k of comboData.combos) {
  shards[shardOf(k.id)][k.id] = [k.d || '', k.pre || ''];
  k.c = k.c.map((id) => cardIndex.get(id));
  delete k.d;
  delete k.pre;
}
comboData.shards = TEXT_SHARDS;

const files = {};
const hashes = {}; // impronta di ogni file: l'app riscarica solo quelli cambiati
const write = (name, data) => {
  const body = JSON.stringify(data);
  fs.writeFileSync(path.join(OUT, name), body);
  files[name] = body.length;
  hashes[name] = crypto.createHash('sha1').update(body).digest('hex').slice(0, 16);
};
// i dati che cambiano ogni giorno (prezzi minimi e popolarità) stanno in un file piccolo a parte,
// così il grande file delle carte resta uguale da un giorno all'altro e non va riscaricato
const daily = {};
for (const c of cards) {
  daily[c.id] = [c.eur, c.usd, c.er];
  delete c.eur; delete c.usd; delete c.er;
}
write('cards.json', cards);
write('daily.json', daily);
// stampe e versioni alternative, in pacchetti scaricati quando apri una carta
const pshards = Array.from({ length: TEXT_SHARDS }, () => ({}));
for (const [oid, list] of prints) if (cardIndex.has(oid)) pshards[shardOf(oid)][oid] = list;
pshards.forEach((sh, i) => write(printFile(i), sh));
write('sets.json', sets);
write('dict.json', dict);
for (const l of LANGS) write(`names-${l}.json`, names[l]);
// indice leggero: oracle_id -> nomi in tutte le lingue (per cercare in qualsiasi lingua)
const lnames = {};
LANGS.forEach((l, i) => {
  for (const [oid, nm] of names[l]) (lnames[oid] ||= Array(LANGS.length).fill(''))[i] = nm;
});
write('lnames.json', lnames);
write('combos.json', comboData);
write('prices.json', await buildPrices(cards));
shards.forEach((sh, i) => write(shardFile(i), sh));
const version = new Date().toISOString();
fs.writeFileSync(
  path.join(OUT, 'manifest.json'),
  JSON.stringify({ format: DATA_FORMAT, version, cards: cards.length, combos: comboData.combos.length, langs: LANGS, files, hashes }, null, 1)
);
console.log(`Fatto in ${((Date.now() - t0) / 1000).toFixed(1)}s →`, OUT);
console.log(Object.entries(files).map(([k, v]) => `  ${k}: ${(v / 1e6).toFixed(2)} MB`).join('\n'));
