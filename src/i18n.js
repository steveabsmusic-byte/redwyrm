import { DECK_STRINGS as DS, LANG_ORDER } from './i18n-decks.js';
import { PLAY_STRINGS } from './i18n-play.js';
import { EDHREC_STRINGS } from './i18n-edhrec.js';
import { COLLECTION_STRINGS } from './i18n-collection.js';
const DECK_STRINGS = { ...DS, ...PLAY_STRINGS, ...EDHREC_STRINGS, ...COLLECTION_STRINGS };

export const UI_LANGS = [
  ['it', 'Italiano'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ja', '日本語'],
];

const S = {
  it: {
    comboTextOffline: 'Passaggi non ancora scaricati: collegati a internet una volta.',
    alsoMeant: 'Forse intendevi',
    search: 'Cerca', assistant: 'Il Saggio',
    tagline: 'Locanda dei maghi', askTitle: 'Chiedi al Saggio della locanda', askSub: 'Racconta il mazzo dei tuoi sogni: il Saggio sfoglia ogni carta stampata e ti indica sinergie e combo.', libTitle: 'La biblioteca della locanda', libSub: 'Ogni carta mai stampata, in ogni lingua.', info: 'Info',
    searchPh: 'Nome in qualsiasi lingua, tipo, parole chiave… (es. draghi, artefatto +1 +1)',
    understood: 'Ho capito', results: 'risultati', noResults: 'Nessuna carta trovata. Prova con meno parole o un sinonimo.',
    sort: 'Ordina', relevance: 'Pertinenza', popular: 'Più giocate', name: 'Nome', mv: 'Valore di mana', newest: 'Più recenti', oldest: 'Più vecchie', priceDesc: 'Prezzo ↓', priceAsc: 'Prezzo ↑', rarity: 'Rarità',
    oracle: 'Testo ufficiale (Oracle, inglese)', printed: 'Testo stampato in italiano', printedNote: 'Traduzione dell’epoca di stampa: può non includere errata successive.',
    legal: 'Legale in', prices: 'Prezzi', from: 'da', buy: 'Acquista', combosWith: 'Combo con questa carta', adviseFor: 'Consigli per questa carta', close: 'Chiudi', flip: 'Gira',
    askPh: 'Descrivi il mazzo che vuoi. Es: “draghi rossi con pedine”, “commander con Heliod”, “verde con segnalini”',
    advise: 'Consigliami', format: 'Formato', anyFormat: 'Qualsiasi formato',
    themes: 'Temi', tribes: 'Tribù', identity: 'Identità di colore', commander: 'Comandante',
    combos: 'Combo', comboComplete: 'Già nel mazzo', comboOne: 'Ti manca una carta', comboTwo: 'Ti mancano due carte', missing: 'Manca', steps: 'Passaggi', produces: 'Risultato', prereq: 'Prerequisiti', stepsLang: 'Testo di Commander Spellbook, in inglese.',
    commanders: 'Comandanti adatti', creatures: 'Creature', spells: 'Istantanei e stregonerie', permanents: 'Artefatti, incantesimi e altro', lands: 'Terre', removal: 'Rimozione (serve sempre)',
    why: { theme: 'tema', kw: 'abilità', tribe: 'tribù', 'tribe-payoff': 'premia', combo: 'combo' },
    emptyAdvice: 'Non ho trovato abbastanza indizi. Nomina una tribù, un colore, un tema (segnalini, pedine, cimitero…) o una carta.',
    seeds: 'Parto da',
    dataTitle: 'Database carte', dataVersion: 'Aggiornato al', cards: 'carte', updateNow: 'Controlla aggiornamenti', downloading: 'Scarico il database', offlineReady: 'Pronto anche offline',
    firstRun: 'Primo avvio: scarico il database delle carte (una sola volta, poi funziona offline).', noData: 'Database non disponibile. Collegati a internet per il primo download.',
    language: 'Lingua', credits: 'Fonti', creditsText: 'Dati e immagini delle carte da Scryfall. Combo da Commander Spellbook. Gratis, senza pubblicità né abbonamenti.',
    freeForever: 'Gratis, per la bellezza del gioco.', storage: 'Spazio usato',
  },
  en: {
    comboTextOffline: 'Steps not downloaded yet: connect to the internet once.',
    alsoMeant: 'Did you mean',
    search: 'Search', assistant: 'Sage',
    tagline: 'Tavern of mages', askTitle: 'Ask the Tavern Sage', askSub: 'Describe the deck of your dreams: the Sage reads every printed card and points out synergies and combos.', libTitle: 'The tavern library', libSub: 'Every card ever printed, in every language.', info: 'Info',
    searchPh: 'Name in any language, type, keywords… (e.g. dragons, artifact +1 +1)',
    understood: 'I understood', results: 'results', noResults: 'No cards found. Try fewer words or a synonym.',
    sort: 'Sort', relevance: 'Relevance', popular: 'Most played', name: 'Name', mv: 'Mana value', newest: 'Newest', oldest: 'Oldest', priceDesc: 'Price ↓', priceAsc: 'Price ↑', rarity: 'Rarity',
    oracle: 'Official text (Oracle)', printed: 'Printed text', printedNote: 'Translation from print time: may miss later errata.',
    legal: 'Legal in', prices: 'Prices', from: 'from', buy: 'Buy', combosWith: 'Combos with this card', adviseFor: 'Advice for this card', close: 'Close', flip: 'Flip',
    askPh: 'Describe the deck you want. E.g. “red dragons with tokens”, “commander with Heliod”, “green counters”',
    advise: 'Advise me', format: 'Format', anyFormat: 'Any format',
    themes: 'Themes', tribes: 'Tribes', identity: 'Color identity', commander: 'Commander',
    combos: 'Combos', comboComplete: 'Already in your deck', comboOne: 'One card away', comboTwo: 'Two cards away', missing: 'Missing', steps: 'Steps', produces: 'Result', prereq: 'Prerequisites', stepsLang: 'Text from Commander Spellbook.',
    commanders: 'Fitting commanders', creatures: 'Creatures', spells: 'Instants and sorceries', permanents: 'Artifacts, enchantments and more', lands: 'Lands', removal: 'Removal (always needed)',
    why: { theme: 'theme', kw: 'ability', tribe: 'tribe', 'tribe-payoff': 'rewards', combo: 'combo' },
    emptyAdvice: 'Not enough clues. Name a tribe, a color, a theme (counters, tokens, graveyard…) or a card.',
    seeds: 'Starting from',
    dataTitle: 'Card database', dataVersion: 'Updated', cards: 'cards', updateNow: 'Check for updates', downloading: 'Downloading database', offlineReady: 'Ready offline',
    firstRun: 'First launch: downloading the card database (once, then it works offline).', noData: 'Database not available. Connect to the internet for the first download.',
    language: 'Language', credits: 'Sources', creditsText: 'Card data and images from Scryfall. Combos from Commander Spellbook. Free, no ads, no subscriptions.',
    freeForever: 'Free, for the love of the game.', storage: 'Storage used',
  },
  es: {
    comboTextOffline: 'Pasos aún no descargados: conéctate a internet una vez.',
    alsoMeant: '¿Quizás',
    search: 'Buscar', assistant: 'Sabio',
    tagline: 'Taberna de magos', askTitle: 'Pregunta al Sabio de la taberna', askSub: 'Describe el mazo de tus sueños: el Sabio revisa cada carta impresa y te muestra sinergias y combos.', libTitle: 'La biblioteca de la taberna', libSub: 'Todas las cartas impresas, en todos los idiomas.', info: 'Info',
    searchPh: 'Nombre en cualquier idioma, tipo, palabras clave… (p. ej. dragones, artefacto +1 +1)',
    understood: 'He entendido', results: 'resultados', noResults: 'No se encontraron cartas.',
    sort: 'Ordenar', relevance: 'Relevancia', popular: 'Más jugadas', name: 'Nombre', mv: 'Valor de maná', newest: 'Más recientes', oldest: 'Más antiguas', priceDesc: 'Precio ↓', priceAsc: 'Precio ↑', rarity: 'Rareza',
    oracle: 'Texto oficial (Oracle, inglés)', printed: 'Texto impreso en español', printedNote: 'Traducción de la época de impresión: puede no incluir erratas.',
    legal: 'Legal en', prices: 'Precios', from: 'desde', buy: 'Comprar', combosWith: 'Combos con esta carta', adviseFor: 'Consejos para esta carta', close: 'Cerrar', flip: 'Girar',
    askPh: 'Describe el mazo que quieres. P. ej. “dragones rojos con fichas”', advise: 'Aconséjame', format: 'Formato', anyFormat: 'Cualquier formato',
    themes: 'Temas', tribes: 'Tribus', identity: 'Identidad de color', commander: 'Comandante',
    combos: 'Combos', comboComplete: 'Ya en el mazo', comboOne: 'Te falta una carta', comboTwo: 'Te faltan dos cartas', missing: 'Falta', steps: 'Pasos', produces: 'Resultado', prereq: 'Requisitos', stepsLang: 'Texto de Commander Spellbook, en inglés.',
    commanders: 'Comandantes adecuados', creatures: 'Criaturas', spells: 'Instantáneos y conjuros', permanents: 'Artefactos, encantamientos y más', lands: 'Tierras', removal: 'Eliminación (siempre necesaria)',
    why: { theme: 'tema', kw: 'habilidad', tribe: 'tribu', 'tribe-payoff': 'premia', combo: 'combo' },
    emptyAdvice: 'Faltan pistas. Nombra una tribu, un color, un tema o una carta.', seeds: 'Partiendo de',
    dataTitle: 'Base de datos', dataVersion: 'Actualizada', cards: 'cartas', updateNow: 'Buscar actualizaciones', downloading: 'Descargando', offlineReady: 'Lista sin conexión',
    firstRun: 'Primer inicio: descargando la base de datos (una sola vez).', noData: 'Base de datos no disponible. Conéctate a internet.',
    language: 'Idioma', credits: 'Fuentes', creditsText: 'Datos e imágenes de Scryfall. Combos de Commander Spellbook. Gratis, sin anuncios ni suscripciones.', freeForever: 'Gratis, por amor al juego.', storage: 'Espacio usado',
  },
  fr: {
    comboTextOffline: 'Étapes pas encore téléchargées : connectez-vous une fois.',
    alsoMeant: 'Vouliez-vous dire',
    search: 'Recherche', assistant: 'Sage',
    tagline: 'Taverne des mages', askTitle: 'Demandez au Sage de la taverne', askSub: 'Décrivez le deck de vos rêves : le Sage parcourt chaque carte imprimée et révèle synergies et combos.', libTitle: 'La bibliothèque de la taverne', libSub: 'Toutes les cartes imprimées, dans toutes les langues.', info: 'Infos',
    searchPh: 'Nom dans toute langue, type, mots-clés… (ex. dragons, artefact +1 +1)',
    understood: 'J’ai compris', results: 'résultats', noResults: 'Aucune carte trouvée.',
    sort: 'Trier', relevance: 'Pertinence', popular: 'Plus jouées', name: 'Nom', mv: 'Valeur de mana', newest: 'Plus récentes', oldest: 'Plus anciennes', priceDesc: 'Prix ↓', priceAsc: 'Prix ↑', rarity: 'Rareté',
    oracle: 'Texte officiel (Oracle, anglais)', printed: 'Texte imprimé en français', printedNote: 'Traduction d’origine : peut ignorer les errata.',
    legal: 'Légal en', prices: 'Prix', from: 'dès', buy: 'Acheter', combosWith: 'Combos avec cette carte', adviseFor: 'Conseils pour cette carte', close: 'Fermer', flip: 'Retourner',
    askPh: 'Décrivez le deck voulu. Ex. « dragons rouges avec jetons »', advise: 'Conseille-moi', format: 'Format', anyFormat: 'Tout format',
    themes: 'Thèmes', tribes: 'Tribus', identity: 'Identité couleur', commander: 'Commandant',
    combos: 'Combos', comboComplete: 'Déjà dans le deck', comboOne: 'Il manque une carte', comboTwo: 'Il manque deux cartes', missing: 'Manque', steps: 'Étapes', produces: 'Résultat', prereq: 'Prérequis', stepsLang: 'Texte de Commander Spellbook, en anglais.',
    commanders: 'Commandants adaptés', creatures: 'Créatures', spells: 'Éphémères et rituels', permanents: 'Artefacts, enchantements, etc.', lands: 'Terrains', removal: 'Suppression (toujours utile)',
    why: { theme: 'thème', kw: 'capacité', tribe: 'tribu', 'tribe-payoff': 'récompense', combo: 'combo' },
    emptyAdvice: 'Pas assez d’indices. Nommez une tribu, une couleur, un thème ou une carte.', seeds: 'À partir de',
    dataTitle: 'Base de cartes', dataVersion: 'Mise à jour', cards: 'cartes', updateNow: 'Vérifier les mises à jour', downloading: 'Téléchargement', offlineReady: 'Prêt hors ligne',
    firstRun: 'Premier lancement : téléchargement de la base (une seule fois).', noData: 'Base indisponible. Connectez-vous à internet.',
    language: 'Langue', credits: 'Sources', creditsText: 'Données et images : Scryfall. Combos : Commander Spellbook. Gratuit, sans pub ni abonnement.', freeForever: 'Gratuit, pour l’amour du jeu.', storage: 'Espace utilisé',
  },
  de: {
    comboTextOffline: 'Schritte noch nicht geladen: einmal online gehen.',
    alsoMeant: 'Meintest du',
    search: 'Suche', assistant: 'Weiser',
    tagline: 'Taverne der Magier', askTitle: 'Frag den Weisen der Taverne', askSub: 'Beschreibe dein Traumdeck: Der Weise liest jede gedruckte Karte und zeigt dir Synergien und Kombos.', libTitle: 'Die Bibliothek der Taverne', libSub: 'Jede je gedruckte Karte, in jeder Sprache.', info: 'Info',
    searchPh: 'Name in jeder Sprache, Typ, Schlüsselwörter… (z. B. Drachen, Artefakt +1 +1)',
    understood: 'Verstanden', results: 'Ergebnisse', noResults: 'Keine Karten gefunden.',
    sort: 'Sortieren', relevance: 'Relevanz', popular: 'Meistgespielt', name: 'Name', mv: 'Manabetrag', newest: 'Neueste', oldest: 'Älteste', priceDesc: 'Preis ↓', priceAsc: 'Preis ↑', rarity: 'Seltenheit',
    oracle: 'Offizieller Text (Oracle, Englisch)', printed: 'Gedruckter Text auf Deutsch', printedNote: 'Übersetzung zum Druckzeitpunkt: spätere Errata fehlen evtl.',
    legal: 'Legal in', prices: 'Preise', from: 'ab', buy: 'Kaufen', combosWith: 'Kombos mit dieser Karte', adviseFor: 'Tipps zu dieser Karte', close: 'Schließen', flip: 'Umdrehen',
    askPh: 'Beschreibe dein Wunschdeck. Z. B. „rote Drachen mit Spielsteinen“', advise: 'Beraten', format: 'Format', anyFormat: 'Jedes Format',
    themes: 'Themen', tribes: 'Völker', identity: 'Farbidentität', commander: 'Kommandeur',
    combos: 'Kombos', comboComplete: 'Schon im Deck', comboOne: 'Eine Karte fehlt', comboTwo: 'Zwei Karten fehlen', missing: 'Fehlt', steps: 'Schritte', produces: 'Ergebnis', prereq: 'Voraussetzungen', stepsLang: 'Text von Commander Spellbook, auf Englisch.',
    commanders: 'Passende Kommandeure', creatures: 'Kreaturen', spells: 'Spontanzauber und Hexereien', permanents: 'Artefakte, Verzauberungen u. a.', lands: 'Länder', removal: 'Removal (immer nötig)',
    why: { theme: 'Thema', kw: 'Fähigkeit', tribe: 'Volk', 'tribe-payoff': 'belohnt', combo: 'Kombo' },
    emptyAdvice: 'Zu wenige Hinweise. Nenne ein Volk, eine Farbe, ein Thema oder eine Karte.', seeds: 'Ausgehend von',
    dataTitle: 'Kartendatenbank', dataVersion: 'Aktualisiert', cards: 'Karten', updateNow: 'Nach Updates suchen', downloading: 'Lade Datenbank', offlineReady: 'Offline bereit',
    firstRun: 'Erster Start: Datenbank wird einmalig geladen.', noData: 'Datenbank nicht verfügbar. Bitte mit dem Internet verbinden.',
    language: 'Sprache', credits: 'Quellen', creditsText: 'Kartendaten und Bilder: Scryfall. Kombos: Commander Spellbook. Kostenlos, ohne Werbung und Abo.', freeForever: 'Kostenlos, aus Liebe zum Spiel.', storage: 'Belegter Speicher',
  },
  pt: {
    comboTextOffline: 'Passos ainda não baixados: conecte-se uma vez.',
    alsoMeant: 'Você quis dizer',
    search: 'Buscar', assistant: 'Sábio',
    tagline: 'Taverna dos magos', askTitle: 'Pergunte ao Sábio da taverna', askSub: 'Descreva o deck dos seus sonhos: o Sábio lê cada card impresso e mostra sinergias e combos.', libTitle: 'A biblioteca da taverna', libSub: 'Todos os cards impressos, em todos os idiomas.', info: 'Info',
    searchPh: 'Nome em qualquer idioma, tipo, palavras-chave… (ex. dragões, artefato +1 +1)',
    understood: 'Entendi', results: 'resultados', noResults: 'Nenhum card encontrado.',
    sort: 'Ordenar', relevance: 'Relevância', popular: 'Mais jogados', name: 'Nome', mv: 'Valor de mana', newest: 'Mais recentes', oldest: 'Mais antigos', priceDesc: 'Preço ↓', priceAsc: 'Preço ↑', rarity: 'Raridade',
    oracle: 'Texto oficial (Oracle, inglês)', printed: 'Texto impresso em português', printedNote: 'Tradução da época da impressão: pode não incluir erratas.',
    legal: 'Legal em', prices: 'Preços', from: 'a partir de', buy: 'Comprar', combosWith: 'Combos com este card', adviseFor: 'Dicas para este card', close: 'Fechar', flip: 'Virar',
    askPh: 'Descreva o deck que você quer. Ex. “dragões vermelhos com fichas”', advise: 'Me aconselhe', format: 'Formato', anyFormat: 'Qualquer formato',
    themes: 'Temas', tribes: 'Tribos', identity: 'Identidade de cor', commander: 'Comandante',
    combos: 'Combos', comboComplete: 'Já no deck', comboOne: 'Falta um card', comboTwo: 'Faltam dois cards', missing: 'Falta', steps: 'Passos', produces: 'Resultado', prereq: 'Pré-requisitos', stepsLang: 'Texto do Commander Spellbook, em inglês.',
    commanders: 'Comandantes adequados', creatures: 'Criaturas', spells: 'Mágicas instantâneas e feitiços', permanents: 'Artefatos, encantamentos e mais', lands: 'Terrenos', removal: 'Remoção (sempre necessária)',
    why: { theme: 'tema', kw: 'habilidade', tribe: 'tribo', 'tribe-payoff': 'recompensa', combo: 'combo' },
    emptyAdvice: 'Poucas pistas. Cite uma tribo, uma cor, um tema ou um card.', seeds: 'Partindo de',
    dataTitle: 'Banco de cards', dataVersion: 'Atualizado', cards: 'cards', updateNow: 'Verificar atualizações', downloading: 'Baixando', offlineReady: 'Pronto offline',
    firstRun: 'Primeira abertura: baixando o banco de cards (só uma vez).', noData: 'Banco indisponível. Conecte-se à internet.',
    language: 'Idioma', credits: 'Fontes', creditsText: 'Dados e imagens: Scryfall. Combos: Commander Spellbook. Grátis, sem anúncios nem assinaturas.', freeForever: 'Grátis, pelo amor ao jogo.', storage: 'Espaço usado',
  },
  ja: {
    comboTextOffline: '手順はまだダウンロードされていません。一度オンラインにしてください。',
    alsoMeant: 'もしかして',
    search: '検索', assistant: '賢者',
    tagline: '魔法使いの酒場', askTitle: '酒場の賢者に聞く', askSub: '理想のデッキを教えてください。賢者がすべての印刷カードを読み、シナジーとコンボを示します。', libTitle: '酒場の書庫', libSub: 'これまでに印刷された全カードを、すべての言語で。', info: '情報',
    searchPh: 'カード名（各言語）、タイプ、キーワード…（例：ドラゴン）',
    understood: '解釈', results: '件', noResults: 'カードが見つかりません。',
    sort: '並び替え', relevance: '関連度', popular: '人気順', name: '名前', mv: 'マナ総量', newest: '新しい順', oldest: '古い順', priceDesc: '価格 ↓', priceAsc: '価格 ↑', rarity: 'レアリティ',
    oracle: '公式テキスト（オラクル・英語）', printed: '日本語版の印刷テキスト', printedNote: '印刷当時の翻訳です。その後のエラッタを含まない場合があります。',
    legal: '使用可能', prices: '価格', from: '最安', buy: '購入', combosWith: 'このカードのコンボ', adviseFor: 'このカードのおすすめ', close: '閉じる', flip: '裏返す',
    askPh: '作りたいデッキを説明してください。例：「赤のドラゴンとトークン」', advise: 'おすすめを見る', format: 'フォーマット', anyFormat: 'すべて',
    themes: 'テーマ', tribes: '部族', identity: '固有色', commander: '統率者',
    combos: 'コンボ', comboComplete: 'デッキ内で成立', comboOne: 'あと1枚', comboTwo: 'あと2枚', missing: '不足', steps: '手順', produces: '結果', prereq: '前提条件', stepsLang: 'Commander Spellbookのテキスト（英語）。',
    commanders: 'おすすめ統率者', creatures: 'クリーチャー', spells: 'インスタントとソーサリー', permanents: 'アーティファクト・エンチャントなど', lands: '土地', removal: '除去（常に必要）',
    why: { theme: 'テーマ', kw: '能力', tribe: '部族', 'tribe-payoff': '恩恵', combo: 'コンボ' },
    emptyAdvice: '手がかりが足りません。部族・色・テーマ・カード名を入れてください。', seeds: '起点',
    dataTitle: 'カードデータベース', dataVersion: '更新日', cards: '枚', updateNow: '更新を確認', downloading: 'ダウンロード中', offlineReady: 'オフライン対応',
    firstRun: '初回起動：カードデータベースをダウンロードします（1回のみ）。', noData: 'データベースがありません。インターネットに接続してください。',
    language: '言語', credits: '出典', creditsText: 'カードデータと画像：Scryfall。コンボ：Commander Spellbook。無料・広告なし。', freeForever: 'ゲームを愛するすべての人へ、無料で。', storage: '使用容量',
  },
};

export function makeT(lang) {
  const dict = S[lang] || S.en;
  const li = Math.max(0, LANG_ORDER.indexOf(lang));
  const t = (key, data) => {
    let v = DECK_STRINGS[key]
      ? DECK_STRINGS[key][li] ?? DECK_STRINGS[key][1]
      : key.split('.').reduce((o, k) => o?.[k], dict) ?? key.split('.').reduce((o, k) => o?.[k], S.en) ?? key;
    if (data && typeof v === 'string') v = v.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? '');
    return v;
  };
  return t;
}

export function detectLang() {
  try {
    const saved = localStorage.getItem('pw.lang');
    if (saved && S[saved]) return saved;
  } catch {}
  const nav = (navigator.language || 'en').slice(0, 2);
  return S[nav] ? nav : 'en';
}
