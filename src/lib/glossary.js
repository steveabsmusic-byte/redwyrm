// Glossario dei termini di regole che NON si ricavano dai dati (sostantivi e verbi del testo delle carte).
// Tipi e parole chiave invece arrivano da dict.json, ricavato dalle stampe ufficiali.
// Ogni voce: parole nelle varie lingue -> espressione regolare sul testo Oracle inglese.
// Il testo Oracle è sempre in inglese per regolamento, quindi è lì che cerchiamo.

export const GLOSSARY = [
  { id: 'counter', re: /\bcounters?\b/, w: { en: ['counter', 'counters'], it: ['segnalino', 'segnalini'], es: ['contador', 'contadores'], fr: ['marqueur', 'marqueurs'], de: ['marke', 'marken'], pt: ['marcador', 'marcadores'], ja: ['カウンター'] } },
  { id: 'token', re: /\btokens?\b/, w: { en: ['token', 'tokens'], it: ['pedina', 'pedine'], es: ['ficha', 'fichas'], fr: ['jeton', 'jetons'], de: ['spielstein', 'spielsteine'], pt: ['ficha', 'fichas'], ja: ['トークン'] } },
  { id: 'graveyard', re: /\bgraveyards?\b/, w: { en: ['graveyard'], it: ['cimitero'], es: ['cementerio'], fr: ['cimetiere'], de: ['friedhof'], pt: ['cemiterio'], ja: ['墓地'] } },
  { id: 'library', re: /\blibrar(y|ies)\b/, w: { en: ['library'], it: ['grimorio'], es: ['biblioteca'], fr: ['bibliotheque'], de: ['bibliothek'], pt: ['grimorio'], ja: ['ライブラリー'] } },
  { id: 'exile', re: /\bexile/, w: { en: ['exile'], it: ['esilio', 'esilia', 'esiliare'], es: ['exilio', 'exiliar', 'exilia'], fr: ['exil', 'exiler', 'exilez'], de: ['exil'], pt: ['exilio', 'exilar', 'exile'], ja: ['追放'] } },
  { id: 'sacrifice', re: /\bsacrific/, w: { en: ['sacrifice'], it: ['sacrifica', 'sacrificare', 'sacrificio'], es: ['sacrificar', 'sacrifica'], fr: ['sacrifier', 'sacrifiez', 'sacrifice'], de: ['opfern', 'opfere', 'opfert'], pt: ['sacrificar', 'sacrifique'], ja: ['生け贄'] } },
  { id: 'draw', re: /\bdraws?\b/, w: { en: ['draw'], it: ['pescare', 'pesca', 'peschi'], es: ['robar', 'roba'], fr: ['piocher', 'piochez', 'pioche'], de: ['ziehen', 'ziehe', 'zieht'], pt: ['comprar', 'compre'], ja: ['引く'] } },
  { id: 'destroy', re: /\bdestroy/, w: { en: ['destroy'], it: ['distruggi', 'distruggere', 'distrugge'], es: ['destruir', 'destruye'], fr: ['detruire', 'detruisez'], de: ['zerstore', 'zerstoren'], pt: ['destruir', 'destrua'], ja: ['破壊'] } },
  { id: 'discard', re: /\bdiscard/, w: { en: ['discard'], it: ['scartare', 'scarta'], es: ['descartar', 'descarta'], fr: ['defausser', 'defaussez'], de: ['abwerfen', 'wirf'], pt: ['descartar', 'descarte'], ja: ['捨て'] } },
  { id: 'life', re: /\blife\b|\blifelink\b/, w: { en: ['life'], it: ['vita', 'punti vita'], es: ['vida', 'vidas'], fr: ['vie', 'points de vie'], de: ['lebenspunkte', 'lebenspunkt'], pt: ['vida', 'pontos de vida'], ja: ['ライフ'] } },
  { id: 'lifegain', re: /\bgains? (\w+ )?life\b|\blifelink\b|\bgain life\b/, w: { it: ['guadagni vita', 'guadagnare vita', 'guadagno vita'], es: ['ganar vida', 'ganas vida'], fr: ['gagner de la vie', 'gagnez de la vie'], de: ['lebenspunkte dazu'], pt: ['ganhar vida', 'ganha vida'], ja: ['ライフを得る'], en: ['lifegain', 'gain life'] } },
  { id: 'damage', re: /\bdamage\b/, w: { en: ['damage'], it: ['danno', 'danni'], es: ['dano', 'danos'], fr: ['blessure', 'blessures'], de: ['schaden'], pt: ['dano', 'danos'], ja: ['ダメージ'] } },
  { id: 'hand', re: /\bhands?\b/, w: { en: ['hand'], it: ['mano'], es: ['mano'], fr: ['main'], de: ['hand'], pt: ['mao'], ja: ['手札'] } },
  { id: 'counterspell', re: /\bcounter target\b[^.]*\bspell\b|\bcounter (that|it|each)\b/, w: { en: ['counterspell'], it: ['neutralizza', 'neutralizzare'], es: ['contrarrestar', 'contrarresta'], fr: ['contrecarrer', 'contrecarrez'], de: ['neutralisiere', 'neutralisieren'], pt: ['anular', 'anule'], ja: ['打ち消す'] } },
  { id: 'copy', re: /\bcop(y|ies)\b/, w: { en: ['copy'], it: ['copia', 'copie'], es: ['copia', 'copias'], fr: ['copie', 'copies'], de: ['kopie', 'kopien'], pt: ['copia', 'copias'], ja: ['コピー'] } },
  { id: 'untap', re: /\buntap/, w: { en: ['untap'], it: ['stappa', 'stappare'], es: ['enderezar', 'endereza'], fr: ['degager', 'degagez'], de: ['enttappe', 'enttappen'], pt: ['desvirar', 'desvire'], ja: ['アンタップ'] } },
  { id: 'tap', re: /\btap\b|\{T\}/, w: { en: ['tap'], it: ['tappa', 'tappare'], es: ['girar', 'gira'], fr: ['engager', 'engagez'], de: ['tappe', 'tappen'], pt: ['virar', 'vire'], ja: ['タップ'] } },
  { id: 'attack', re: /\battack/, w: { en: ['attack'], it: ['attacca', 'attaccare', 'attaccano'], es: ['atacar', 'ataca'], fr: ['attaquer', 'attaque'], de: ['angreifen', 'greift'], pt: ['atacar', 'ataca'], ja: ['攻撃'] } },
  { id: 'block', re: /\bblock/, w: { en: ['block'], it: ['blocca', 'bloccare'], es: ['bloquear', 'bloquea'], fr: ['bloquer', 'bloque'], de: ['blocken', 'blockt'], pt: ['bloquear', 'bloqueia'], ja: ['ブロック'] } },
  { id: 'enters', re: /\benters?\b/, w: { en: ['enters', 'etb'], it: ['entra', 'entrano'], es: ['entra'], fr: ['arrive'], de: ['ins spiel'], pt: ['entra'], ja: ['戦場に出'] } },
  { id: 'dies', re: /\bdies\b|\bdie\b/, w: { en: ['dies'], it: ['muore', 'muoiono'], es: ['muere'], fr: ['meurt'], de: ['stirbt'], pt: ['morre'], ja: ['死亡'] } },
  { id: 'spell', re: /\bspells?\b/, w: { en: ['spell'], it: ['magia', 'magie'], es: ['hechizo', 'hechizos'], fr: ['sort', 'sorts'], de: ['zauberspruch', 'zauberspruche'], pt: ['magica', 'magicas'], ja: ['呪文'] } },
  { id: 'poison', re: /\bpoison|\binfect\b|\btoxic\b/, w: { en: ['poison'], it: ['veleno', 'infettare'], es: ['veneno'], fr: ['poison'], de: ['gift'], pt: ['veneno'], ja: ['毒'] } },
  { id: 'search', re: /\bsearch your library\b/, w: { en: ['tutor'], it: ['cerca nel grimorio', 'tutor'], es: ['busca en tu biblioteca'], fr: ['cherchez dans votre bibliotheque'], de: ['durchsuche deine bibliothek'], pt: ['procure em seu grimorio'], ja: ['探す'] } },
  { id: 'mana', re: /\badd \{|\bmana\b/, w: { en: ['mana', 'ramp'], it: ['mana'], es: ['mana'], fr: ['mana'], de: ['mana'], pt: ['mana'], ja: ['マナ'] } },
];

// Colori: parole -> simbolo
export const COLOR_WORDS = {
  W: ['white', 'bianco', 'bianca', 'bianchi', 'blanco', 'blanca', 'blanc', 'blanche', 'weiss', 'weisse', 'branco', 'branca', '白'],
  U: ['blue', 'blu', 'azul', 'bleu', 'bleue', 'blau', 'blaue', '青'],
  B: ['black', 'nero', 'nera', 'neri', 'negro', 'negra', 'noir', 'noire', 'schwarz', 'schwarze', 'preto', 'preta', '黒'],
  R: ['red', 'rosso', 'rossa', 'rossi', 'rojo', 'roja', 'rouge', 'rot', 'rote', 'vermelho', 'vermelha', '赤'],
  G: ['green', 'verde', 'verdi', 'vert', 'verte', 'grun', 'grune', '緑'],
  C: ['colorless', 'incolore', 'incolori', 'incoloro', 'incolore', 'farblos', 'incolor', '無色'],
};

export const RARITY_WORDS = {
  mythic: ['mythic', 'mitica', 'mitiche', 'mitico', 'mythique', 'mythisch', '神話レア'],
  rare: ['rare', 'rara', 'raro', 'selten', 'レア'],
  uncommon: ['uncommon', 'non comune', 'non comuni', 'infrecuente', 'peu commune', 'nicht so haufig', 'incomum', 'アンコモン'],
  common: ['common', 'comune', 'comuni', 'comun', 'commune', 'haufig', 'comum', 'コモン'],
};

// Tipi di carta base (pochi e stabili): rete di sicurezza oltre a quelli ricavati dai dati.
export const BASE_TYPES = {
  Creature: ['creatura', 'creature', 'criatura', 'criaturas', 'kreatur', 'kreaturen', 'クリーチャー'],
  Instant: ['istantaneo', 'istantanei', 'instantaneo', 'instantaneos', 'ephemere', 'ephemeres', 'spontanzauber', 'magica instantanea', 'インスタント'],
  Sorcery: ['stregoneria', 'stregonerie', 'conjuro', 'conjuros', 'rituel', 'rituels', 'hexerei', 'hexereien', 'feitico', 'feiticos', 'ソーサリー'],
  Artifact: ['artefatto', 'artefatti', 'artefacto', 'artefactos', 'artefact', 'artefacts', 'artefakt', 'artefakte', 'artefato', 'artefatos', 'アーティファクト'],
  Enchantment: ['incantesimo', 'incantesimi', 'encantamiento', 'encantamientos', 'enchantement', 'enchantements', 'verzauberung', 'verzauberungen', 'encantamento', 'encantamentos', 'エンチャント'],
  Land: ['terra', 'terre', 'tierra', 'tierras', 'terrain', 'terrains', 'land', 'lander', 'terreno', 'terrenos', '土地'],
  Planeswalker: ['planeswalker', 'プレインズウォーカー'],
  Legendary: ['leggendario', 'leggendaria', 'leggendari', 'leggendarie', 'legendario', 'legendaria', 'legendaire', 'legendar', 'lendario', 'lendaria', '伝説の'],
  Battle: ['battaglia', 'battaglie', 'batalla', 'bataille', 'schlacht', 'batalha', 'バトル'],
  Equipment: ['equipaggiamento', 'equipaggiamenti', 'equipo', 'equipement', 'ausrustung', 'equipamento', '装備品'],
  Aura: ['aura', 'aure', 'オーラ'],
};
