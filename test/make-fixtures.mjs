// Genera dati campione nella stessa forma dei bulk Scryfall / Commander Spellbook.
// SOLO PER TEST: non vengono pubblicati, la build reale usa i dati ufficiali.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
fs.mkdirSync(dir, { recursive: true });

const leg = (fmts) => Object.fromEntries(['standard', 'modern', 'legacy', 'vintage', 'commander', 'pauper'].map((f) => [f, fmts.includes(f) ? 'legal' : 'not_legal']));
const img = (slug) => ({ small: `https://cards.scryfall.io/small/front/${slug}.jpg`, normal: `https://cards.scryfall.io/normal/front/${slug}.jpg`, art_crop: `https://cards.scryfall.io/art_crop/front/${slug}.jpg` });
let k = 0;
const base = (o) => ({
  object: 'card', id: `print-${++k}`, lang: 'en', layout: 'normal', set: 'tst', set_name: 'Test Set', set_type: 'core',
  games: ['paper', 'mtgo'], promo: false, highres_image: true, released_at: '2020-01-01', rarity: 'common',
  prices: { eur: '0.10', usd: '0.12' }, keywords: [], colors: [], color_identity: [], legalities: leg(['modern', 'legacy', 'vintage', 'commander']),
  image_uris: img(`x${k}`), purchase_uris: { cardmarket: 'https://www.cardmarket.com/x', tcgplayer: 'https://www.tcgplayer.com/x' },
  scryfall_uri: 'https://scryfall.com/card/tst/1', ...o,
});
const tr = (card, lang, printed_name, printed_type_line, printed_text) =>
  base({ ...card, id: `print-${++k}`, lang, printed_name, printed_type_line, printed_text });

const E = {
  bolt: base({ oracle_id: 'o-bolt', name: 'Lightning Bolt', mana_cost: '{R}', cmc: 1, type_line: 'Instant', oracle_text: 'Lightning Bolt deals 3 damage to any target.', colors: ['R'], color_identity: ['R'], edhrec_rank: 40, rarity: 'common' }),
  shivan: base({ oracle_id: 'o-shivan', name: 'Shivan Dragon', mana_cost: '{4}{R}{R}', cmc: 6, type_line: 'Creature — Dragon', oracle_text: 'Flying\n{R}: Shivan Dragon gets +1/+0 until end of turn.', power: '5', toughness: '5', colors: ['R'], color_identity: ['R'], keywords: ['Flying'], edhrec_rank: 9000, rarity: 'rare' }),
  utvara: base({ oracle_id: 'o-utvara', name: 'Utvara Hellkite', mana_cost: '{6}{R}{R}', cmc: 8, type_line: 'Creature — Dragon', oracle_text: 'Flying\nWhenever a Dragon you control attacks, create a 6/6 red Dragon creature token with flying.', power: '6', toughness: '6', colors: ['R'], color_identity: ['R'], keywords: ['Flying'], edhrec_rank: 1500, rarity: 'mythic' }),
  lathliss: base({ oracle_id: 'o-lath', name: 'Lathliss, Dragon Queen', mana_cost: '{4}{R}{R}', cmc: 6, type_line: 'Legendary Creature — Dragon', oracle_text: 'Flying\nWhenever another nontoken Dragon you control enters, create a 5/5 red Dragon creature token with flying.\n{1}{R}: Dragons you control get +1/+0 until end of turn.', power: '6', toughness: '6', colors: ['R'], color_identity: ['R'], keywords: ['Flying'], edhrec_rank: 2500, rarity: 'rare' }),
  bears: base({ oracle_id: 'o-bears', name: 'Grizzly Bears', mana_cost: '{1}{G}', cmc: 2, type_line: 'Creature — Bear', oracle_text: '', power: '2', toughness: '2', colors: ['G'], color_identity: ['G'], edhrec_rank: 20000 }),
  serra: base({ oracle_id: 'o-serra', name: 'Serra Angel', mana_cost: '{3}{W}{W}', cmc: 5, type_line: 'Creature — Angel', oracle_text: 'Flying, vigilance', power: '4', toughness: '4', colors: ['W'], color_identity: ['W'], keywords: ['Flying', 'Vigilance'], edhrec_rank: 12000, rarity: 'uncommon' }),
  scales: base({ oracle_id: 'o-scales', name: 'Hardened Scales', mana_cost: '{G}', cmc: 1, type_line: 'Enchantment', oracle_text: 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.', colors: ['G'], color_identity: ['G'], edhrec_rank: 800, rarity: 'rare' }),
  ballista: base({ oracle_id: 'o-ballista', name: 'Walking Ballista', mana_cost: '{X}{X}', cmc: 0, type_line: 'Artifact Creature — Construct', oracle_text: 'Walking Ballista enters with X +1/+1 counters on it.\n{4}: Put a +1/+1 counter on Walking Ballista.\nRemove a +1/+1 counter from Walking Ballista: It deals 1 damage to any target.', power: '0', toughness: '0', edhrec_rank: 300, rarity: 'rare' }),
  heliod: base({ oracle_id: 'o-heliod', name: 'Heliod, Sun-Crowned', mana_cost: '{2}{W}', cmc: 3, type_line: 'Legendary Enchantment Creature — God', oracle_text: "Indestructible\nAs long as your devotion to white is less than five, Heliod isn't a creature.\nWhenever you gain life, put a +1/+1 counter on target creature or enchantment you control.\n{1}{W}: Another target creature gains lifelink until end of turn.", power: '5', toughness: '5', colors: ['W'], color_identity: ['W'], keywords: ['Indestructible'], edhrec_rank: 1200, rarity: 'mythic' }),
  heliodGod: base({ oracle_id: 'o-heliod-god', name: 'Heliod, God of the Sun', mana_cost: '{3}{W}', cmc: 4, type_line: 'Legendary Enchantment Creature — God', oracle_text: "Indestructible\nAs long as your devotion to white is less than five, Heliod isn't a creature.\nOther creatures you control have vigilance.\n{2}{W}{W}: Create a 2/1 white Cleric enchantment creature token.", power: '5', toughness: '6', colors: ['W'], color_identity: ['W'], keywords: ['Indestructible'], edhrec_rank: 5000, rarity: 'mythic' }),
  plains: base({ oracle_id: 'o-plains', name: 'Plains', mana_cost: '', cmc: 0, type_line: 'Basic Land — Plains', oracle_text: '({T}: Add {W}.)', produced_mana: ['W'], color_identity: ['W'], legalities: leg(['standard', 'modern', 'legacy', 'vintage', 'commander', 'pauper']), edhrec_rank: 1 }),
  mountain: base({ oracle_id: 'o-mountain', name: 'Mountain', mana_cost: '', cmc: 0, type_line: 'Basic Land — Mountain', oracle_text: '({T}: Add {R}.)', produced_mana: ['R'], color_identity: ['R'], legalities: leg(['standard', 'modern', 'legacy', 'vintage', 'commander', 'pauper']), edhrec_rank: 2 }),
  island: base({ oracle_id: 'o-island', name: 'Island', mana_cost: '', cmc: 0, type_line: 'Basic Land — Island', oracle_text: '({T}: Add {U}.)', produced_mana: ['U'], color_identity: ['U'], legalities: leg(['standard', 'modern', 'legacy', 'vintage', 'commander', 'pauper']), edhrec_rank: 4 }),
  forest: base({ oracle_id: 'o-forest', name: 'Forest', mana_cost: '', cmc: 0, type_line: 'Basic Land — Forest', oracle_text: '({T}: Add {G}.)', produced_mana: ['G'], color_identity: ['G'], legalities: leg(['standard', 'modern', 'legacy', 'vintage', 'commander', 'pauper']), edhrec_rank: 3 }),
  plateau: base({ oracle_id: 'o-plateau', name: 'Sacred Foundry', mana_cost: '', cmc: 0, type_line: 'Land — Mountain Plains', oracle_text: '({T}: Add {R} or {W}.)\nAs Sacred Foundry enters, you may pay 2 life. If you don\'t, it enters tapped.', produced_mana: ['R', 'W'], color_identity: ['R', 'W'], edhrec_rank: 300 }),
  counterspell: base({ oracle_id: 'o-cspell', name: 'Counterspell', mana_cost: '{U}{U}', cmc: 2, type_line: 'Instant', oracle_text: 'Counter target spell.', colors: ['U'], color_identity: ['U'], edhrec_rank: 60 }),
  urza: base({ oracle_id: 'o-urza', name: 'Urza, Lord High Artificer', mana_cost: '{2}{U}{U}', cmc: 4, type_line: 'Legendary Creature — Human Artificer', oracle_text: 'When Urza, Lord High Artificer enters, create a 0/0 colorless Construct artifact creature token with "This creature gets +1/+1 for each artifact you control."\nTap an untapped artifact you control: Add {U}.\n{5}: Shuffle your library, then exile the top card. Until end of turn, you may play that card without paying its mana cost.', power: '1', toughness: '4', colors: ['U'], color_identity: ['U'], edhrec_rank: 900, rarity: 'rare' }),
  frogmite: base({ oracle_id: 'o-frogmite', name: 'Frogmite', mana_cost: '{4}', cmc: 4, type_line: 'Artifact Creature — Frog', oracle_text: 'Affinity for artifacts (This spell costs {1} less to cast for each artifact you control.)', power: '2', toughness: '2', keywords: ['Affinity'], edhrec_rank: 7000 }),
  solring: base({ oracle_id: 'o-solring', name: 'Sol Ring', mana_cost: '{1}', cmc: 1, type_line: 'Artifact', oracle_text: '{T}: Add {C}{C}.', edhrec_rank: 1, rarity: 'uncommon', produced_mana: ['C'] }),
  thalia: base({ oracle_id: 'o-thalia', name: 'Thalia, Guardian of Thraben', mana_cost: '{1}{W}', cmc: 2, type_line: 'Legendary Creature — Human Soldier', oracle_text: 'First strike\nNoncreature spells cost {1} more to cast.', power: '2', toughness: '1', colors: ['W'], color_identity: ['W'], keywords: ['First strike'], edhrec_rank: 2000, rarity: 'rare' }),
  stoke: base({ oracle_id: 'o-stoke', name: 'Stoke the Flames', mana_cost: '{2}{R}{R}', cmc: 4, type_line: 'Instant', oracle_text: 'Convoke (Your creatures can help cast this spell. Each creature you tap while casting this spell pays for {1} or one mana of that creature\'s color.)\nStoke the Flames deals 4 damage to any target.', colors: ['R'], color_identity: ['R'], keywords: ['Convoke'], edhrec_rank: 3000, rarity: 'uncommon' }),
  ponder: base({ oracle_id: 'o-ponder', name: 'Ponder', mana_cost: '{U}', cmc: 1, type_line: 'Sorcery', oracle_text: 'Look at the top three cards of your library, then put them back in any order. You may shuffle.\nDraw a card.', colors: ['U'], color_identity: ['U'], edhrec_rank: 500 }),
  elves: base({ oracle_id: 'o-elves', name: 'Llanowar Elves', mana_cost: '{G}', cmc: 1, type_line: 'Creature — Elf Druid', oracle_text: '{T}: Add {G}.', power: '1', toughness: '1', colors: ['G'], color_identity: ['G'], edhrec_rank: 150, produced_mana: ['G'] }),
  remora: base({ oracle_id: 'o-remora', name: 'Mystic Remora', mana_cost: '{U}', cmc: 1, type_line: 'Enchantment', oracle_text: 'Cumulative upkeep {1} (At the beginning of your upkeep, put an age counter on this enchantment, then sacrifice it unless you pay its upkeep cost for each age counter on it.)\nWhenever an opponent casts a noncreature spell, you may draw a card unless that player pays {4}.', colors: ['U'], color_identity: ['U'], keywords: ['Cumulative upkeep'], edhrec_rank: 300, rarity: 'common' }),
  thief: base({ oracle_id: 'o-thief', name: 'Thief of Hope', mana_cost: '{2}{B}', cmc: 3, type_line: 'Creature — Spirit', oracle_text: 'Whenever you cast a Spirit or Arcane spell, target opponent loses 1 life and you gain 1 life.\nSoulshift 2 (When this creature dies, you may return target Spirit card with mana value 2 or less from your graveyard to your hand.)', power: '2', toughness: '2', colors: ['B'], color_identity: ['B'], keywords: ['Soulshift'], edhrec_rank: 3500, rarity: 'uncommon' }),
};
const extra = [
  // ristampa promo più recente: non deve sostituire la stampa normale come immagine principale
  base({ ...E.bolt, id: 'print-bolt-promo', promo: true, released_at: '2023-01-01', prices: { eur: '0.05', usd: null } }),
  // carta solo digitale: deve essere esclusa
  base({ oracle_id: 'o-digital', name: 'Arena Only Dragon', mana_cost: '{3}{R}', cmc: 4, type_line: 'Creature — Dragon', oracle_text: 'Flying\nWhen this creature enters, seek a Dragon card.', games: ['arena'], colors: ['R'], color_identity: ['R'], keywords: ['Flying'] }),
  // pedina: deve essere esclusa
  base({ oracle_id: 'o-token', name: 'Dragon', layout: 'token', set_type: 'token', type_line: 'Token Creature — Dragon', oracle_text: 'Flying', colors: ['R'] }),
  // traduzioni (testi indicativi, solo per test)
  tr(E.bolt, 'it', 'Fulmine', 'Istantaneo', 'Il Fulmine infligge 3 danni a un qualsiasi bersaglio.'),
  tr(E.heliod, 'it', 'Eliod dalla Corona Solare', 'Creatura Incantesimo Leggendaria — Dio', ''),
  tr(E.heliodGod, 'it', 'Eliod, Dio del Sole', 'Creatura Incantesimo Leggendaria — Dio', ''),
  tr(E.counterspell, 'it', 'Contromagia', 'Istantaneo', 'Neutralizza una magia bersaglio.'),
  tr(E.shivan, 'it', 'Drago di Shiv', 'Creatura — Drago', 'Volare\n{R}: Il Drago di Shiv prende +1/+0 fino alla fine del turno.'),
  tr(E.utvara, 'it', 'Infernodrago di Utvara', 'Creatura — Drago', 'Volare\nOgni volta che un Drago che controlli attacca, crea una pedina creatura Drago 6/6 rossa con volare.'),
  tr(E.bears, 'it', 'Orsi Grizzly', 'Creatura — Orso', ''),
  tr(E.serra, 'it', 'Angelo di Serra', 'Creatura — Angelo', 'Volare, cautela'),
  tr(E.elves, 'it', 'Elfi di Llanowar', 'Creatura — Elfo Druido', '{T}: Aggiungi {G}.'),
  tr(E.shivan, 'es', 'Dragón de Shivan', 'Criatura — Dragón', 'Vuela.\n{R}: El Dragón de Shivan obtiene +1/+0 hasta el final del turno.'),
  tr(E.utvara, 'es', 'Infernodraco de Utvara', 'Criatura — Dragón', 'Vuela.\nSiempre que un Dragón que controlas ataque, crea una ficha de criatura Dragón roja 6/6 con la habilidad de volar.'),
  tr(E.shivan, 'fr', 'Dragon shivân', 'Créature : dragon', 'Vol\n{R} : Le Dragon shivân gagne +1/+0 jusqu’à la fin du tour.'),
  tr(E.utvara, 'fr', 'Enfer-drake d’Utvara', 'Créature : dragon', 'Vol\nÀ chaque fois qu’un dragon que vous contrôlez attaque, créez un jeton de créature 6/6 rouge Dragon avec le vol.'),
  tr(E.shivan, 'ja', 'シヴ山のドラゴン', 'クリーチャー — ドラゴン', '飛行\n{R}：シヴ山のドラゴンはターン終了時まで+1/+0の修整を受ける。'),
  tr(E.utvara, 'ja', 'ウトヴァラのヘルカイト', 'クリーチャー — ドラゴン', '飛行\nあなたがコントロールするドラゴン1体が攻撃するたび、飛行を持つ赤の6/6のドラゴン・クリーチャー・トークンを1体生成する。'),
];
const all = [...Object.values(E), ...extra];
fs.writeFileSync(path.join(dir, 'all_cards.json'), JSON.stringify(all));
// stesso contenuto nel formato attuale di Scryfall: una carta per riga, compresso
fs.writeFileSync(path.join(dir, 'all_cards.jsonl.gz'), zlib.gzipSync(all.map((c) => JSON.stringify(c)).join('\n') + '\n'));

const card = (name) => ({ card: { name }, quantity: 1 });
fs.writeFileSync(path.join(dir, 'variants.json'), JSON.stringify({
  timestamp: '2026-12-01', version: 'test',
  variants: [{
    id: '1-2', status: 'OK', uses: [card('Heliod, Sun-Crowned'), card('Walking Ballista')], requires: [],
    produces: [{ feature: { name: 'Infinite lifegain' } }, { feature: { name: 'Infinite damage' } }, { feature: { name: 'Infinite +1/+1 counters' } }],
    easyPrerequisites: 'All permanents on the battlefield.', notablePrerequisites: 'Walking Ballista has at least one +1/+1 counter on it.',
    description: 'Activate Heliod to give Walking Ballista lifelink.\nRemove a counter from Walking Ballista to deal 1 damage, gaining 1 life.\nHeliod triggers, putting a +1/+1 counter on Walking Ballista.\nRepeat.',
    manaNeeded: '{1}{W}', identity: 'W', popularity: 9000, bracketTag: 'C',
    legalities: { commander: true, legacy: true, vintage: true, modern: true },
  }, {
    id: '3-4', status: 'OK', uses: [card('Some Card Not In Database'), card('Walking Ballista')], requires: [], produces: [],
    description: 'Deve essere scartata', identity: 'C', popularity: 1, legalities: {},
  }],
  aliases: [],
}));
console.log('Fixture scritte in', dir);

// prezzi in formato MTGJSON (identificativi + prezzi del giorno)
const ident = { meta: {}, data: {
  'u-bolt-1': { name: 'Lightning Bolt', identifiers: { scryfallOracleId: 'o-bolt' } },
  'u-bolt-2': { name: 'Lightning Bolt', identifiers: { scryfallOracleId: 'o-bolt' } },
  'u-serra': { name: 'Serra Angel', identifiers: { scryfallOracleId: 'o-serra' } },
  'u-online': { name: 'Lightning Bolt', isOnlineOnly: true, identifiers: { scryfallOracleId: 'o-bolt' } },
} };
const day = (v) => ({ '2026-12-07': v * 2, '2026-12-08': v });
const mprices = { meta: {}, data: {
  'u-bolt-1': { paper: { cardmarket: { currency: 'EUR', retail: { normal: day(1.5), foil: day(9) } }, tcgplayer: { currency: 'USD', retail: { normal: day(2.1) } }, cardkingdom: { currency: 'USD', retail: { normal: day(2.49) }, buylist: { normal: day(1) } } } },
  'u-bolt-2': { paper: { cardmarket: { currency: 'EUR', retail: { normal: day(0.9) } }, manapool: { currency: 'USD', retail: { normal: day(1.2) } } } },
  'u-serra': { paper: { cardsphere: { currency: 'USD', retail: { normal: day(0.25) } } } },
  'u-online': { paper: { cardmarket: { currency: 'EUR', retail: { normal: day(0.01) } } } },
  'u-unknown': { paper: { cardmarket: { currency: 'EUR', retail: { normal: day(5) } } } },
} };
fs.writeFileSync(new URL('./fixtures/mtgjson-identifiers.json', import.meta.url), JSON.stringify(ident));
fs.writeFileSync(new URL('./fixtures/mtgjson-prices.json', import.meta.url), JSON.stringify(mprices));
