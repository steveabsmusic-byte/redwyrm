import { mergeDaily } from '../src/lib/daily.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/lib/search.js';
import { compileCard, parseEffect } from '../src/engine/compile.js';
import { Rules } from '../src/engine/game.js';
import { botAction } from '../src/engine/bot.js';
import { snapTable, tableSounds } from '../src/lib/sound.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
const eng = new SearchEngine({ cards: mergeDaily(load('cards.json'), load('daily.json')), dict: load('dict.json'), lnames: load('lnames.json') });
const R = new Rules(eng);
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
const C = (n) => eng.cards.find((c) => c.n === n);
const id = (n) => C(n).id;

// ---------- lettura testo
t('Fulmine: 3 danni a qualsiasi bersaglio', () => assert.deepEqual(compileCard(C('Lightning Bolt')).spell, [{ op: 'damage', n: 3, target: { any: true, label: 'any target' }, from: 'self' }]));
t('Contromagia', () => assert.equal(compileCard(C('Counterspell')).spell[0].op, 'counter'));
t('Angelo di Serra: volare e cautela, tutto automatico', () => { const c = compileCard(C('Serra Angel')); assert.ok(c.keywords.has('flying') && c.keywords.has('vigilance')); assert.equal(c.level, 'full'); });
t('Elfi di Llanowar: mana verde', () => assert.deepEqual(compileCard(C('Llanowar Elves')).mana, [{ produce: ['G'] }]));
t('Plains: mana bianco (testo di promemoria ignorato)', () => assert.deepEqual(compileCard(C('Plains')).mana, [{ produce: ['W'] }]));
t('Drago di Shiv: volare e potenziamento {R} automatici', () => { const c = compileCard(C('Shivan Dragon')); assert.ok(c.keywords.has('flying')); assert.equal(c.abilities[0].cost.mana, '{R}'); assert.equal(c.abilities[0].effects[0].op, 'pump'); assert.equal(c.level, 'full'); });
t('Sacred Foundry: due colori e scelta dei 2 punti vita', () => { const c = compileCard(C('Sacred Foundry')); assert.deepEqual(c.mana, [{ choice: ['R', 'W'] }]); assert.equal(c.shock, 2); assert.equal(c.level, 'full'); });
t('frasi di terre e statiche', () => {
  const fake = (ot, tl = 'Land') => compileCard({ id: Math.random().toString(), n: 'Testland', tl, ot });
  assert.deepEqual(fake('{T}: Add {C}.\n{T}: Add {W} or {B}. Testland deals 1 damage to you.').mana, [{ produce: ['C'] }, { choice: ['W', 'B'], pain: 1 }]);
  assert.deepEqual(fake('This land enters tapped unless you control two or more other lands.\n{T}: Add {R}.').tappedUnless, { lands: 'min2' });
  assert.deepEqual(fake('{T}: Add one mana of any color in your commander\'s color identity.', 'Artifact').mana, [{ identity: true }]);
  assert.equal(fake('This spell can\'t be countered.\nFlying', 'Creature — Dragon').uncounterable, true);
  assert.deepEqual(parseEffect('Surveil 2'), [{ op: 'surveil', n: 2 }]);
});
t('frasi tipiche', () => {
  assert.equal(parseEffect('Destroy target creature.')[0].op, 'destroy');
  assert.deepEqual(parseEffect('Create two 1/1 white Soldier creature tokens with lifelink.')[0], { op: 'token', n: 2, p: 1, t: 1, colors: ['W'], subtypes: 'Soldier', kws: ['lifelink'], artifact: false, tapped: false });
  assert.equal(parseEffect('Target creature gets +3/+3 until end of turn.')[0].op, 'pump');
  assert.equal(parseEffect('Draw two cards.')[0].n, 2);
  assert.equal(parseEffect('Do something strange.'), null);
});

// ---------- partita
function game(d0, d1) {
  const s = R.newGame({ decks: [{ cards: d0, commander: [] }, { cards: d1, commander: [] }], format: 'modern', first: 0 });
  return s;
}
function toHand(s, pid, name) {
  const p = s.players[pid];
  const iid = p.library.find((i) => s.objects[i].cid === id(name)) || p.hand.find((i) => s.objects[i].cid === id(name));
  if (p.library.includes(iid)) { p.library.splice(p.library.indexOf(iid), 1); p.hand.push(iid); s.objects[iid].zone = 'hand'; }
  return iid;
}
function toBattlefield(s, pid, name, { sick = false } = {}) {
  const iid = toHand(s, pid, name);
  R.move(s, iid, 'battlefield'); s.objects[iid].controller = pid; s.objects[iid].sick = sick;
  return iid;
}
const keepBoth = (s) => { assert.ok(R.act(s, 0, { type: 'keep' }).ok); assert.ok(R.act(s, 1, { type: 'keep' }).ok); };
const passBoth = (s) => { R.act(s, s.priority, { type: 'pass' }); R.act(s, s.priority, { type: 'pass' }); };

t('inizio: 7 carte, chi inizia salta la pescata del turno 1 (103.7a)', () => {
  const s = game({ [id('Mountain')]: 30 }, { [id('Plains')]: 30 });
  keepBoth(s);
  assert.equal(s.turn, 1); assert.equal(s.step, 'upkeep');
  passBoth(s); // fine mantenimento -> pescata saltata -> principale 1
  assert.equal(s.step, 'main1');
  assert.equal(s.players[0].hand.length, 7);
});
t('mulligan di Londra: in fondo tante carte quanti i mulligan', () => {
  const s = game({ [id('Mountain')]: 30 }, { [id('Plains')]: 30 });
  R.act(s, 0, { type: 'mulligan' });
  assert.equal(R.act(s, 0, { type: 'keep' }).why, 'choose_bottom');
  assert.ok(R.act(s, 0, { type: 'keep', bottom: [s.players[0].hand[0]] }).ok);
  assert.equal(s.players[0].hand.length, 6);
});
t('terra, mana, Fulmine in pila, risoluzione dopo due passaggi', () => {
  const s = game({ [id('Mountain')]: 20, [id('Lightning Bolt')]: 10 }, { [id('Plains')]: 30 });
  keepBoth(s); passBoth(s);
  const m = toHand(s, 0, 'Mountain'); const b = toHand(s, 0, 'Lightning Bolt');
  assert.ok(R.act(s, 0, { type: 'playLand', iid: m }).ok);
  assert.equal(R.act(s, 0, { type: 'playLand', iid: toHand(s, 0, 'Mountain') }).why, 'cant_play_land', 'una terra per turno');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [{ player: 1 }] }).ok);
  assert.equal(s.stack.length, 1); assert.equal(s.players[1].life, 20);
  passBoth(s);
  assert.equal(s.players[1].life, 17); assert.equal(s.stack.length, 0);
  assert.ok(s.players[0].graveyard.includes(b));
});
t('Contromagia in risposta', () => {
  const s = game({ [id('Mountain')]: 20, [id('Lightning Bolt')]: 10 }, { [id('Island')]: 20, [id('Counterspell')]: 10 });
  keepBoth(s); passBoth(s);
  toBattlefield(s, 0, 'Mountain'); toBattlefield(s, 1, 'Island'); toBattlefield(s, 1, 'Island');
  const b = toHand(s, 0, 'Lightning Bolt'); const cs = toHand(s, 1, 'Counterspell');
  R.act(s, 0, { type: 'cast', iid: b, targets: [{ player: 1 }] });
  R.act(s, 0, { type: 'pass' });
  assert.ok(R.act(s, 1, { type: 'cast', iid: cs, targets: [{ stack: s.stack[0].sid }] }).ok);
  passBoth(s); // si risolve la Contromagia
  assert.equal(s.stack.length, 0); assert.equal(s.players[1].life, 20);
});
t('malattia da evocazione e combattimento: volare non bloccabile da chi non vola', () => {
  const s = game({ [id('Plains')]: 20, [id('Serra Angel')]: 10 }, { [id('Forest')]: 20, [id('Grizzly Bears')]: 10 });
  keepBoth(s); passBoth(s);
  const fresh = toBattlefield(s, 0, 'Serra Angel', { sick: true });
  const angel = toBattlefield(s, 0, 'Serra Angel');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  passBoth(s); // main1 -> inizio combattimento
  passBoth(s); // -> dichiarazione attaccanti
  assert.equal(s.decision.kind, 'declareAttackers');
  assert.equal(R.act(s, 0, { type: 'declareAttackers', attackers: [fresh] }).why, 'bad_attackers');
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [angel] }).ok);
  assert.equal(s.objects[angel].tapped, false, 'cautela');
  passBoth(s);
  assert.equal(s.decision, null, 'nessun blocco possibile contro il volo: niente richiesta');
  assert.equal(R.canBlock(s, bear, angel), false);
  passBoth(s); // -> danno
  assert.equal(s.players[1].life, 16);
});
t('scontro: la creatura con danno letale muore', () => {
  const s = game({ [id('Forest')]: 20, [id('Grizzly Bears')]: 10 }, { [id('Plains')]: 20, [id('Serra Angel')]: 10 });
  keepBoth(s); passBoth(s);
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const angel = toBattlefield(s, 1, 'Serra Angel');
  passBoth(s); passBoth(s);
  R.act(s, 0, { type: 'declareAttackers', attackers: [bear] });
  passBoth(s);
  R.act(s, 1, { type: 'declareBlockers', blocks: { [angel]: bear } });
  passBoth(s);
  assert.equal(s.objects[bear].zone, 'graveyard');
  assert.equal(s.objects[angel].zone, 'battlefield');
  passBoth(s); passBoth(s); passBoth(s); passBoth(s); // fine combattimento, principale 2, finale, pulizia
  assert.equal(s.active, 1);
  assert.equal(s.objects[angel].damage, 0, 'il danno si rimuove in pulizia');
});
t('pescare da un grimorio vuoto fa perdere', () => {
  const s = game({ [id('Mountain')]: 8 }, { [id('Plains')]: 8 });
  keepBoth(s);
  let guard = 0;
  while (s.winner == null && guard++ < 2000) { const a = botAction(R, s, s.decision ? s.decision.player : s.priority); if (!a) break; R.act(s, s.decision ? s.decision.player : s.priority, a); }
  assert.equal(s.winner, 0, 'il secondo giocatore finisce il grimorio per primo');
});
t('bot contro bot: una partita completa finisce con un vincitore', () => {
  const d0 = { [id('Mountain')]: 16, [id('Lightning Bolt')]: 8, [id('Shivan Dragon')]: 6, [id('Utvara Hellkite')]: 2 };
  const d1 = { [id('Forest')]: 16, [id('Grizzly Bears')]: 8, [id('Llanowar Elves')]: 8, [id('Plains')]: 8 };
  for (let k = 0; k < 20; k++) {
    const s = R.newGame({ decks: [{ cards: d0 }, { cards: d1 }], format: 'modern' });
    let guard = 0;
    while (s.winner == null && guard++ < 5000) {
      const pid = s.decision ? s.decision.player : s.priority;
      const a = botAction(R, s, pid);
      const r = R.act(s, pid, a);
      assert.ok(r.ok, `azione rifiutata: ${JSON.stringify(a)} -> ${r.why} (passo ${s.step})`);
    }
    assert.ok(s.winner != null, 'partita finita');
    JSON.parse(JSON.stringify(s)); // lo stato resta serializzabile per il gioco in rete
  }
});
t('shockland: paga 2 vita o entra tappata', () => {
  const s = game({ [id('Sacred Foundry')]: 30 }, { [id('Plains')]: 30 });
  keepBoth(s); passBoth(s);
  const sf = toHand(s, 0, 'Sacred Foundry');
  R.act(s, 0, { type: 'playLand', iid: sf });
  assert.equal(s.decision.kind, 'shock');
  R.act(s, 0, { type: 'shock', pay: true });
  assert.equal(s.objects[sf].tapped, false); assert.equal(s.players[0].life, 18);
});
t('scruta a metà risoluzione, poi il resto della magia', () => {
  const s = game({ [id('Mountain')]: 30 }, { [id('Plains')]: 30 });
  keepBoth(s); passBoth(s);
  const top = s.players[0].library.slice(0, 2);
  R.applyEffects(s, [{ op: 'scry', n: 2 }, { op: 'draw', n: 1 }], [], 0, null, 0);
  assert.equal(s.decision.kind, 'scry');
  const hand = s.players[0].hand.length;
  assert.ok(R.view(s, 0).objects[top[0]].cid, 'chi scruta vede le carte');
  assert.ok(R.view(s, 1).objects[top[0]].hidden, 'l’avversario no');
  R.act(s, 0, { type: 'scry', away: [top[0]] });
  assert.equal(s.players[0].hand.length, hand + 1);
  assert.equal(s.players[0].hand.at(-1), top[1], 'pesca la carta tenuta in cima');
  assert.equal(s.players[0].library.at(-1), top[0], 'l’altra va in fondo');
});
t('Eliod: devozione, innesco sul guadagno di vita, abilità attivata', () => {
  const c = compileCard(C('Heliod, Sun-Crowned'));
  assert.deepEqual(c.statics[0], { kind: 'devotionGod', colors: ['W'], n: 5 });
  assert.equal(c.triggers[0].ev, 'gainLife');
  assert.deepEqual(c.triggers[0].effects[0].target.types, ['Creature', 'Enchantment']);
  assert.equal(c.abilities[0].effects[0].kw, 'lifelink');
  assert.ok(c.abilities[0].effects[0].target.notSelf);
  assert.equal(c.level, 'full');
  const s = game({ [id('Plains')]: 30, [id('Heliod, Sun-Crowned')]: 2, [id('Serra Angel')]: 2 }, { [id('Mountain')]: 30 });
  keepBoth(s); passBoth(s);
  const h = toBattlefield(s, 0, 'Heliod, Sun-Crowned');
  assert.equal(R.devotion(s, 0, ['W']), 1);
  assert.equal(R.is(s, h, 'Creature'), false, 'devozione 1 < 5: non è una creatura');
  toBattlefield(s, 0, 'Serra Angel');
  assert.equal(R.devotion(s, 0, ['W']), 3);
  toBattlefield(s, 0, 'Serra Angel');
  assert.equal(R.devotion(s, 0, ['W']), 5);
  assert.equal(R.is(s, h, 'Creature'), true, 'devozione 5: diventa una creatura');
});
t('combo Eliod + Balista ambulante: legame vitale, danno, segnalino', () => {
  const s = game({ [id('Plains')]: 30, [id('Heliod, Sun-Crowned')]: 1, [id('Walking Ballista')]: 1 }, { [id('Mountain')]: 30 });
  keepBoth(s); passBoth(s);
  const h = toBattlefield(s, 0, 'Heliod, Sun-Crowned');
  for (let i = 0; i < 4; i++) toBattlefield(s, 0, 'Plains');
  const wb = toBattlefield(s, 0, 'Walking Ballista');
  s.objects[wb].counters = 2;
  const bal = compileCard(C('Walking Ballista'));
  const lifelink = 0, shoot = bal.abilities.findIndex((a) => a.cost.removeCounters);
  assert.ok(R.act(s, 0, { type: 'activate', iid: h, idx: lifelink, targets: [{ iid: wb }] }).ok);
  passBoth(s);
  assert.ok(R.kw(s, wb, 'lifelink'));
  const life0 = s.players[0].life, opp0 = s.players[1].life;
  assert.ok(R.act(s, 0, { type: 'activate', iid: wb, idx: shoot, targets: [{ player: 1 }] }).ok);
  assert.equal(s.objects[wb].counters, 1);
  passBoth(s); // si risolve: 1 danno, +1 vita, innesco di Eliod
  assert.equal(s.players[1].life, opp0 - 1); assert.equal(s.players[0].life, life0 + 1);
  assert.equal(s.decision.kind, 'chooseTargets', 'Eliod chiede il bersaglio del segnalino');
  assert.ok(R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: wb }] }).ok);
  passBoth(s);
  assert.equal(s.objects[wb].counters, 2, 'il segnalino torna: il ciclo può ripetersi');
});
t('effetti statici: anthem, auree, equipaggiamenti, magie modali, ricerca', () => {
  const fake = (n, ot, tl) => compileCard({ id: 'f-' + n, n, tl, ot });
  assert.deepEqual(fake('Anthem', 'Creatures you control get +1/+1.', 'Enchantment').statics[0], { kind: 'anthem', others: false, p: 1, t: 1, kws: [] });
  assert.equal(fake('Lord', 'Other Elf creatures you control get +1/+1.', 'Creature — Elf').statics[0].subtype, 'Elf');
  const aura = fake('Aura', 'Enchant creature\nEnchanted creature gets +2/+2 and has flying.', 'Enchantment — Aura');
  assert.ok(aura.aura.types.includes('Creature')); assert.equal(aura.statics[0].kind, 'attached');
  const eq = fake('Sword', 'Equipped creature gets +2/+0.\nEquip {2}', 'Artifact — Equipment');
  assert.ok(eq.abilities[0].equip); assert.equal(eq.level, 'full');
  const charm = fake('Charm', 'Choose one —\n• Destroy target artifact.\n• Draw two cards.', 'Instant');
  assert.equal(charm.modes.length, 2);
  const ramp = fake('Ramp', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.', 'Sorcery');
  assert.deepEqual(ramp.spell[0], { op: 'search', n: 1, upTo: false, filter: { basic: true, types: ['Land'] }, to: 'battlefield', tapped: true });
  const loot = fake('Loot', 'Draw two cards, then discard a card.', 'Sorcery');
  assert.deepEqual(loot.spell.map((e) => e.op), ['draw', 'discard']);
  const pw = compileCard({ id: 'f-pw', n: 'Test Walker', tl: 'Legendary Planeswalker — Test', ot: '+1: You gain 2 life.\n−3: Destroy target creature.', l: '4' });
  assert.deepEqual(pw.abilities.map((a) => a.cost.loyalty), [1, -3]);
  const merchant = fake('Gray Merchant of Asphodel', 'When Gray Merchant of Asphodel enters, each opponent loses X life, where X is your devotion to black. You gain life equal to the life lost this way.', 'Creature — Zombie');
  assert.deepEqual(merchant.etb, [{ op: 'loseLife', n: { devotion: ['B'] }, each: true }, { op: 'gain', n: { lost: true } }]);
});
t('Urza: tappa un artefatto per {U}, il Costrutto cresce con gli artefatti', () => {
  const s = game({ [id('Urza, Lord High Artificer')]: 1, [id('Sol Ring')]: 2, [id('Island')]: 20, [id('Frogmite')]: 2 }, { [id('Plains')]: 30 });
  keepBoth(s);
  while (s.step !== 'main1') passBoth(s);
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Island');
  const urza = toHand(s, 0, 'Urza, Lord High Artificer');
  assert.ok(R.act(s, 0, { type: 'cast', iid: urza }).ok);
  passBoth(s); // Urza si risolve, l'innesco va in pila
  passBoth(s); // si risolve l'innesco: pedina Costrutto
  const cons = s.battlefield.find((i) => s.objects[i].token?.n === 'Construct');
  assert.ok(cons, 'pedina Costrutto creata');
  assert.equal(R.power(s, cons), 1, 'il Costrutto conta se stesso');
  const ring = toBattlefield(s, 0, 'Sol Ring');
  assert.equal(R.power(s, cons), 2);
  // con le terre tappate, Urza paga {U} tappando un artefatto (anche il Costrutto appena creato)
  for (const i of s.battlefield) if (s.objects[i].controller === 0 && R.is(s, i, 'Land')) s.objects[i].tapped = true;
  s.objects[ring].tapped = true;
  const plan = R.planPayment(s, 0, '{U}');
  assert.ok(plan && plan.tap.length === 1 && plan.tap[0].iid === cons, 'il Costrutto paga {U} tramite Urza');
});
t('affinità per artefatti, tasse e riduzioni di costo, convocare', () => {
  const s = game({ [id('Frogmite')]: 2, [id('Sol Ring')]: 4, [id('Thalia, Guardian of Thraben')]: 1, [id('Stoke the Flames')]: 1, [id('Grizzly Bears')]: 4, [id('Mountain')]: 20 }, { [id('Plains')]: 30 });
  keepBoth(s);
  while (s.step !== 'main1') passBoth(s);
  const frog = toHand(s, 0, 'Frogmite');
  assert.equal(R.castCost(s, 0, frog), 0);
  for (let k = 0; k < 4; k++) { const r = toBattlefield(s, 0, 'Sol Ring'); s.objects[r].tapped = true; }
  assert.equal(R.castCost(s, 0, frog), -4);
  assert.ok(R.castable(s, 0, frog), 'Frogmite costa 0 con quattro artefatti');
  assert.ok(R.act(s, 0, { type: 'cast', iid: frog }).ok);
  passBoth(s);
  toBattlefield(s, 0, 'Thalia, Guardian of Thraben');
  const stoke = toHand(s, 0, 'Stoke the Flames');
  assert.equal(R.castCost(s, 0, stoke), 1, 'Thalia: +1 alle non creature');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Mountain');
  for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Grizzly Bears', { sick: true });
  // {2}{R}{R} +1: due Montagne per {R}{R}, tre Orsi (anche appena entrati) per il generico
  const plan = R.planPayment(s, 0, '{2}{R}{R}', 0, R.castCost(s, 0, stoke), null, stoke);
  assert.ok(plan, 'convocare paga con le creature');
  assert.equal(plan.tap.filter((x) => R.is(s, x.iid, 'Creature')).length >= 3, true);
});
t('frasi sconosciute: passo manuale e poi il resto dell\'effetto', () => {
  const c = compileCard(C('Ponder'));
  assert.equal(c.level, 'partial');
  assert.equal(c.spell[0].op, 'manualStep');
  assert.equal(c.spell[c.spell.length - 1].op, 'draw');
  const s = game({ [id('Ponder')]: 1, [id('Island')]: 30 }, { [id('Plains')]: 30 });
  keepBoth(s);
  while (s.step !== 'main1') passBoth(s);
  toBattlefield(s, 0, 'Island');
  const p = toHand(s, 0, 'Ponder');
  assert.ok(R.act(s, 0, { type: 'cast', iid: p }).ok);
  const hand = s.players[0].hand.length;
  passBoth(s);
  assert.equal(s.decision?.kind, 'manualResolve');
  assert.ok(R.act(s, 0, { type: 'done' }).ok);
  assert.equal(s.players[0].hand.length, hand + 1, 'dopo il passo manuale pesca la carta');
});
t('vista per giocatore: mano avversaria nascosta', () => {
  const s = game({ [id('Mountain')]: 20 }, { [id('Plains')]: 20 });
  const v = R.view(s, 0);
  assert.ok(v.players[1].hand.every((i) => v.objects[i].hidden));
  assert.ok(v.players[0].hand.every((i) => !v.objects[i].hidden));
});
// ---------- meccaniche: eco, mantenimento cumulativo, dissotterrare, energia, prevenzione, sete di sangue, modulare...
// carte sintetiche (testo Oracle vero) aggiunte solo al database di questi test
const addCard = (c) => { const card = { mv: 0, c: [], ci: [], kw: [], lay: 'normal', leg: ['modern'], ...c, id: `t-${c.n}` }; eng.cards.push(card); eng.byId.set(card.id, card); return card; };
addCard({ n: 'Mogg War Marshal', mc: '{1}{R}', mv: 2, tl: 'Creature — Goblin Warrior', ot: 'Echo {1}{R} (At the beginning of your upkeep, if this came under your control since the beginning of your last upkeep, sacrifice it unless you pay its echo cost.)\nWhen this creature enters or dies, create a 1/1 red Goblin creature token.', p: '1', t: '1', c: ['R'] });
addCard({ n: 'Hellspark Elemental', mc: '{1}{R}', mv: 2, tl: 'Creature — Elemental', ot: 'Trample, haste\nAt the beginning of the end step, sacrifice Hellspark Elemental.\nUnearth {1}{R} ({1}{R}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)', p: '3', t: '1', c: ['R'] });
addCard({ n: 'Unearth Test Zombie', mc: '{1}{R}', mv: 2, tl: 'Creature — Zombie', ot: 'Unearth {R} ({R}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step or if it would leave the battlefield. Unearth only as a sorcery.)', p: '2', t: '1', c: ['B'] });
addCard({ n: 'Bloodlord of Vaasgoth', mc: '{3}{B}{B}', mv: 5, tl: 'Creature — Vampire Warrior', ot: 'Bloodthirst 3 (If an opponent was dealt damage this turn, this creature enters with three +1/+1 counters on it.)\nFlying', p: '3', t: '3', c: ['B'] });
addCard({ n: 'Arcbound Worker', mc: '{1}', mv: 1, tl: 'Artifact Creature — Construct', ot: 'Modular 1 (This creature enters with a +1/+1 counter on it. When it dies, you may put its +1/+1 counters on target artifact creature.)', p: '0', t: '0' });
addCard({ n: 'Aether Hub Test', mc: '{1}{G}', mv: 2, tl: 'Creature — Elf', ot: 'When this creature enters, you get {E}{E} (two energy counters).\nWhenever this creature attacks, you may pay {E}. If you do, draw a card.', p: '1', t: '1', c: ['G'] });
addCard({ n: 'Spark Maker Test', mc: '{R}', mv: 1, tl: 'Sorcery', ot: 'Create a 3/1 red Elemental creature token with haste. Sacrifice it at the beginning of the next end step.', c: ['R'] });
addCard({ n: 'Rebel Blade Test', mc: '{1}{W}', mv: 2, tl: 'Artifact — Equipment', ot: 'For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.)\nEquipped creature gets +1/+0.\nEquip {2}', c: ['W'] });
addCard({ n: 'Dandân', mc: '{U}{U}', mv: 2, tl: 'Creature — Fish', ot: 'Dandân can\'t attack unless defending player controls an Island.\nWhen you control no Islands, sacrifice Dandân.', p: '4', t: '1', c: ['U'] });
addCard({ n: 'Cavalry Test', mc: '{1}{W}', mv: 2, tl: 'Creature — Human Knight', ot: 'Flanking (Whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until end of turn.)', p: '2', t: '2', c: ['W'] });
addCard({ n: 'Embercleave', mc: '{4}{R}{R}', mv: 6, tl: 'Legendary Artifact — Equipment', ot: 'Flash\nThis spell costs {1} less to cast for each attacking creature you control.\nWhen Embercleave enters, attach it to target creature you control.\nEquipped creature gets +1/+1 and has double strike and trample.\nEquip {3}', c: ['R'] });
// avanza fino al passo indicato del giocatore pid; le decisioni di combattimento vengono saltate
function advance(s, pid, step, guard = 400) {
  while (!(s.active === pid && s.step === step && !s.decision) && guard-- > 0) {
    const d = s.decision;
    if (d?.kind === 'declareAttackers') R.act(s, d.player, { type: 'declareAttackers', attackers: [] });
    else if (d?.kind === 'declareBlockers') R.act(s, d.player, { type: 'declareBlockers', blocks: {} });
    else if (d?.kind === 'discard') R.act(s, d.player, botAction(R, s, d.player));
    else if (d) return d; // decisione da verificare nel test
    else R.act(s, s.priority, { type: 'pass' });
  }
  return s.decision;
}
const resolveStack = (s) => { let g = 50; while (s.stack.length && !s.decision && g--) passBoth(s); };
t('lettura: eco, mantenimento cumulativo, dissotterrare, sete di sangue, modulare, spostamento d\'anima, energia', () => {
  const echo = compileCard(C('Mogg War Marshal'));
  assert.equal(echo.level, 'full');
  assert.equal(echo.echo, '{1}{R}');
  assert.deepEqual(echo.triggers.map((x) => x.ev).sort(), ['dies', 'etb', 'upkeep'], 'eco + "enters or dies" = due inneschi');
  assert.deepEqual(compileCard(C('Mystic Remora')).triggers[0].effects, [{ op: 'cumulativeUpkeep', mana: '{1}' }]);
  const un = compileCard(C('Unearth Test Zombie'));
  assert.equal(un.level, 'full'); assert.ok(un.abilities[0].fromGy && un.abilities[0].sorcery);
  assert.equal(compileCard(C('Bloodlord of Vaasgoth')).bloodthirst, 3);
  const mod = compileCard(C('Arcbound Worker'));
  assert.equal(mod.entersCounters, 1);
  assert.deepEqual(mod.triggers[0].effects[0].target.allTypes, ['Artifact', 'Creature']);
  const soul = compileCard(C('Thief of Hope')).triggers.find((x) => x.ev === 'dies');
  assert.deepEqual(soul.effects[0].target.subtypes, ['Spirit']); assert.equal(soul.effects[0].target.maxMv, 2);
  const en = compileCard(C('Aether Hub Test'));
  assert.equal(en.level, 'full', 'il promemoria tolto non lascia spazi prima del punto');
  assert.deepEqual(en.triggers[0].effects, [{ op: 'energy', n: 2 }]);
  assert.deepEqual(en.triggers[1].effects[0].cost, { energy: 1 });
  assert.equal(compileCard(C('Dandân')).level, 'full');
  assert.equal(compileCard(C('Embercleave')).triggers[0].effects[0].op, 'attach');
  assert.ok(compileCard(C('Cavalry Test')).keywords.has('flanking'));
  // "target artifact creature": servono entrambi i tipi; con "or" la frase resta manuale
  assert.deepEqual(parseEffect('Destroy target artifact creature')[0].target.allTypes, ['Artifact', 'Creature']);
  assert.equal(parseEffect('Destroy target artifact creature or planeswalker'), null);
  assert.equal(parseEffect('Prevent the next 3 damage that would be dealt to any target this turn')[0].op, 'prevent');
  // il pronome "it" vale solo subito dopo aver creato la pedina: altrimenti resta un passo manuale
  const fake = (ot) => compileCard({ id: Math.random().toString(), n: 'Testspell', tl: 'Sorcery', ot });
  assert.deepEqual(fake('Create a 3/1 red Elemental creature token with haste. Sacrifice it at the beginning of the next end step.').spell[1], { op: 'atEndStep', fate: 'sacrifice' });
  assert.equal(fake('Gain control of target creature until end of turn. Sacrifice it at the beginning of the next end step.').spell[1].op, 'manualStep');
  const cost = compileCard({ id: 'pfb', n: 'Face-Breaker', tl: 'Creature — Human', ot: 'Sacrifice a Treasure: Exile the top card of your library. You may play that card this turn.' });
  assert.equal(cost.level, 'full'); assert.equal(cost.abilities[0].cost.sacrifice.what, 'treasure');
  const up = compileCard({ id: 'hc', n: 'Caretaker', tl: 'Creature — Horror', ot: '{T}, Sacrifice a creature: Return target creature card from your graveyard to the battlefield. Activate only during your upkeep.' });
  assert.equal(up.level, 'full'); assert.equal(up.abilities[0].upkeepOnly, true);
});
t('mantenimento cumulativo: un segnalino età in più a ogni mantenimento, paga o sacrifica', () => {
  const s = game({ [id('Island')]: 30, [id('Mystic Remora')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  const rem = toBattlefield(s, 0, 'Mystic Remora');
  for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Island');
  advance(s, 0, 'upkeep');
  resolveStack(s);
  assert.equal(s.decision?.kind, 'mayCost'); assert.equal(s.decision.cost.mana, '{1}');
  assert.ok(R.act(s, 0, { type: 'mayCost', yes: true }).ok);
  assert.equal(s.objects[rem].age, 1); assert.equal(s.objects[rem].zone, 'battlefield');
  advance(s, 1, 'main1'); advance(s, 0, 'upkeep'); resolveStack(s);
  assert.equal(s.decision?.cost.mana, '{1}{1}', 'due segnalini: {1} due volte');
  assert.ok(R.act(s, 0, { type: 'mayCost', yes: false }).ok);
  assert.equal(s.objects[rem].zone, 'graveyard', 'non pagato: sacrificato');
});
t('eco: si paga solo al primo mantenimento dopo l\'entrata', () => {
  const s = game({ [id('Mountain')]: 30, [id('Mogg War Marshal')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Mountain');
  const m = toHand(s, 0, 'Mogg War Marshal');
  assert.ok(R.act(s, 0, { type: 'cast', iid: m }).ok);
  resolveStack(s);
  assert.equal(s.objects[m].zone, 'battlefield');
  advance(s, 0, 'upkeep'); resolveStack(s);
  assert.equal(s.decision?.kind, 'mayCost');
  assert.ok(R.act(s, 0, { type: 'mayCost', yes: true }).ok);
  assert.equal(s.objects[m].zone, 'battlefield');
  advance(s, 1, 'main1'); advance(s, 0, 'upkeep');
  assert.ok(!s.stack.length && s.decision?.kind !== 'mayCost', 'al mantenimento successivo l\'eco non si innesca più');
});
t('dissotterrare: torna con rapidità, esiliata alla sottofase finale o se lascerebbe il campo', () => {
  const s = game({ [id('Mountain')]: 30, [id('Hellspark Elemental')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Mountain');
  const z = toHand(s, 0, 'Hellspark Elemental'); R.move(s, z, 'graveyard');
  const idx = R.info(s, z).abilities.findIndex((a) => a.unearth);
  assert.ok(R.legal(s, 0).some((a) => a.type === 'activate' && a.iid === z), 'attivabile dal cimitero');
  assert.ok(R.act(s, 0, { type: 'activate', iid: z, idx }).ok);
  resolveStack(s);
  assert.equal(s.objects[z].zone, 'battlefield'); assert.ok(R.canAttack(s, z), 'ha rapidità');
  R.move(s, z, 'graveyard');
  assert.equal(s.objects[z].zone, 'exile', 'invece del cimitero va in esilio');
  // seconda prova: esilio alla sottofase finale
  const s2 = game({ [id('Mountain')]: 30, [id('Unearth Test Zombie')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2);
  advance(s2, 0, 'main1');
  toBattlefield(s2, 0, 'Mountain');
  const d = toHand(s2, 0, 'Unearth Test Zombie'); R.move(s2, d, 'graveyard');
  assert.ok(R.act(s2, 0, { type: 'activate', iid: d, idx: 0 }).ok);
  resolveStack(s2);
  assert.equal(s2.objects[d].zone, 'battlefield');
  advance(s2, 0, 'end'); resolveStack(s2);
  assert.equal(s2.objects[d].zone, 'exile');
});
t('energia, prevenzione e sete di sangue', () => {
  const s = game({ [id('Forest')]: 30, [id('Aether Hub Test')]: 1, [id('Bloodlord of Vaasgoth')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Forest');
  const e = toHand(s, 0, 'Aether Hub Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: e }).ok);
  resolveStack(s);
  assert.equal(s.players[0].energy, 2);
  // scudo: i prossimi 2 danni al giocatore 1 sono prevenuti
  R.applyEffects(s, [{ op: 'prevent', n: 2, target: { any: true } }], [{ player: 1 }], 0, e);
  const life = s.players[1].life;
  R.dealDamage(s, e, { player: 1 }, 3);
  assert.equal(s.players[1].life, life - 1);
  // l'avversario ha subito danno in questo turno: Sete di sangue 3
  Object.assign(s.players[0].pool, { B: 2, C: 3 });
  const b = toHand(s, 0, 'Bloodlord of Vaasgoth');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b }).ok);
  resolveStack(s);
  assert.equal(s.objects[b].counters, 3);
  assert.equal(R.power(s, b), 6);
});
t('pedina sacrificata alla sottofase finale, modulare e Per Mirrodin!', () => {
  const s = game({ [id('Mountain')]: 20, [id('Plains')]: 20, [id('Spark Maker Test')]: 1, [id('Rebel Blade Test')]: 1, [id('Arcbound Worker')]: 1, [id('Walking Ballista')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Mountain');
  const sp = toHand(s, 0, 'Spark Maker Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: sp }).ok);
  resolveStack(s);
  const tok = s.battlefield.find((i) => s.objects[i].token?.n === 'Elemental');
  assert.ok(tok && R.canAttack(s, tok));
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Plains');
  const kemba = toHand(s, 0, 'Rebel Blade Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: kemba }).ok);
  resolveStack(s);
  const rebel = s.battlefield.find((i) => s.objects[i].token?.n === 'Rebel');
  assert.equal(s.objects[kemba].attachedTo, rebel, 'si attacca alla pedina Ribelle');
  // modulare: i segnalini passano a una creatura artefatto bersaglio
  const w = toBattlefield(s, 0, 'Arcbound Worker'); R.enter(s, w, 0);
  const ball = toBattlefield(s, 0, 'Walking Ballista'); s.objects[ball].counters = 2;
  assert.equal(s.objects[w].counters, 1);
  R.move(s, w, 'graveyard'); R.sba(s);
  assert.equal(s.decision?.kind, 'chooseTargets');
  assert.ok(R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: ball }] }).ok);
  passBoth(s);
  assert.equal(s.decision?.kind, 'may');
  assert.ok(R.act(s, 0, { type: 'may', yes: true }).ok);
  assert.equal(s.objects[ball].counters, 3);
  advance(s, 0, 'end'); resolveStack(s);
  assert.ok(!s.objects[tok], 'la pedina è stata sacrificata');
});
t('Dandân non attacca senza Isole avversarie e si sacrifica senza Isole; fiancheggiamento', () => {
  const s = game({ [id('Island')]: 30, [id('Dandân')]: 1, [id('Cavalry Test')]: 1 }, { [id('Plains')]: 29, [id('Island')]: 1, [id('Grizzly Bears')]: 1 });
  keepBoth(s);
  advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Island');
  const dd = toBattlefield(s, 0, 'Dandân');
  assert.ok(!R.canAttack(s, dd), 'il difensore non controlla Isole');
  const isl = toBattlefield(s, 1, 'Island');
  assert.ok(R.canAttack(s, dd));
  R.move(s, isl, 'graveyard');
  R.move(s, s.battlefield.find((i) => s.objects[i].controller === 0 && R.is(s, i, 'Land')), 'graveyard');
  R.sba(s); resolveStack(s);
  assert.equal(s.objects[dd].zone, 'graveyard', 'nessuna Isola: sacrificato');
  // fiancheggiamento: l'Orso che blocca prende -1/-1
  const cav = toBattlefield(s, 0, 'Cavalry Test');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  s.combat = { attackers: [cav], blocks: {}, targets: { [cav]: { player: 1 } }, firstDone: false };
  s.objects[cav].attacking = true;
  s.decision = { kind: 'declareBlockers', player: 1 };
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: { [bear]: cav } }).ok);
  resolveStack(s);
  assert.equal(R.toughness(s, bear), 1);
});
// ---------- inneschi: cimitero dal campo, creatura incantata che muore, pescate e magie del turno, tipi che entrano, danni, battaglione, ciclo
addCard({ n: 'Rancor', mc: '{G}', mv: 1, tl: 'Enchantment — Aura', ot: 'Enchant creature\nEnchanted creature gets +2/+0 and has trample.\nWhen this Aura is put into a graveyard from the battlefield, return it to its owner\'s hand.', c: ['G'] });
addCard({ n: 'Destiny Aura Test', mc: '{2}{W}{W}', mv: 4, tl: 'Enchantment — Aura', ot: 'Enchant creature\nEnchanted creature gets +4/+4.\nWhen enchanted creature dies, return this Aura to its owner\'s hand.', c: ['W'] });
addCard({ n: 'Second Draw Test', mc: '{3}{U}', mv: 4, tl: 'Creature — Homunculus', ot: 'Whenever you draw your second card each turn, create a 2/2 blue Homunculus creature token.', p: '2', t: '2', c: ['U'] });
addCard({ n: 'Reckless Fireweaver Test', mc: '{1}{R}', mv: 2, tl: 'Creature — Human Artificer', ot: 'Whenever an artifact you control enters, this creature deals 1 damage to each opponent.', p: '1', t: '3', c: ['R'] });
addCard({ n: 'Professional Face-Breaker Test', mc: '{2}{R}', mv: 3, tl: 'Creature — Human Warrior', ot: 'Menace\nWhenever one or more creatures you control deal combat damage to a player, create a Treasure token.\nSacrifice a Treasure: Exile the top card of your library. You may play that card this turn.', p: '2', t: '3', c: ['R'] });
addCard({ n: 'Frontline Medic Test', mc: '{2}{W}', mv: 3, tl: 'Creature — Human Cleric', ot: 'Battalion — Whenever this creature and at least two other creatures attack, creatures you control gain indestructible until end of turn.', p: '3', t: '3', c: ['W'] });
addCard({ n: 'Discard Striker Test', mc: '{2}{B}', mv: 3, tl: 'Creature — Human Rogue', ot: 'Whenever this creature deals combat damage to a player, that player discards a card.', p: '1', t: '1', c: ['B'] });
addCard({ n: 'Krosan Tusker Test', mc: '{5}{G}{G}', mv: 7, tl: 'Creature — Boar Beast', ot: 'Cycling {2}{G} ({2}{G}, Discard this card: Draw a card.)\nWhen you cycle this card, you may search your library for a basic land card, reveal that card, put it into your hand, then shuffle.', p: '6', t: '5', c: ['G'] });
addCard({ n: 'Phalanx Leader', mc: '{W}{W}', mv: 2, tl: 'Creature — Human Soldier', ot: 'Heroic — Whenever you cast a spell that targets Phalanx Leader, put a +1/+1 counter on each creature you control.', p: '1', t: '1', c: ['W'] });
addCard({ n: 'Giant Growth', mc: '{G}', mv: 1, tl: 'Instant', ot: 'Target creature gets +3/+3 until end of turn.', c: ['G'] });
addCard({ n: 'Eidolon of Blossoms Test', mc: '{2}{G}{G}', mv: 4, tl: 'Enchantment Creature — Spirit', ot: 'Constellation — Whenever this creature or another enchantment you control enters, draw a card.', p: '2', t: '2', c: ['G'] });
t('lettura dei nuovi inneschi', () => {
  const ev = (n) => compileCard(C(n)).triggers.map((x) => x.ev);
  assert.deepEqual(ev('Rancor'), ['toGy']); assert.equal(compileCard(C('Rancor')).triggers[0].effects[0].op, 'returnSelf', 'torna dal cimitero');
  assert.deepEqual(ev('Destiny Aura Test'), ['attachedDies']);
  const hh = compileCard(C('Second Draw Test')).triggers[0]; assert.equal(hh.nth, 2); assert.equal(compileCard(C('Second Draw Test')).level, 'full');
  const fw = compileCard(C('Reckless Fireweaver Test')).triggers[0]; assert.equal(fw.ev, 'permanentEnters'); assert.equal(fw.type, 'artifact'); assert.ok(fw.yours);
  assert.ok(compileCard(C('Professional Face-Breaker Test')).triggers[0].batch);
  assert.equal(compileCard(C('Frontline Medic Test')).triggers[0].minAttackers, 3);
  assert.deepEqual(ev('Krosan Tusker Test'), ['cycleSelf']);
  assert.ok(compileCard(C('Phalanx Leader')).triggers[0].targetsSelf);
  const eid = compileCard(C('Eidolon of Blossoms Test')); assert.equal(eid.level, 'full'); assert.ok(eid.triggers[0].orSelf);
  const fake = (ot, tl = 'Enchantment') => compileCard({ id: Math.random().toString(), n: 'Fake', tl, ot });
  assert.equal(fake('At the beginning of each player\'s upkeep, you gain 1 life.').triggers[0].ev, 'upkeep');
  assert.equal(fake('At the beginning of the end step, sacrifice this enchantment.').triggers[0].ev, 'endstep');
  assert.deepEqual(fake('Whenever you cast your second spell each turn, draw a card.').triggers[0].nth, 2);
  assert.equal(fake('Whenever you cast a Spirit or Arcane spell, draw a card.').triggers[0].filter, 'Spirit or Arcane');
  assert.equal(fake('Whenever you cast a kicked spell, draw a card.').triggers.length, 0, 'frase non capita: resta manuale');
  assert.equal(fake('Whenever one or more Elves you control enter, draw a card.').triggers[0].type, 'Elf');
  assert.equal(fake('Whenever a creature an opponent controls dies, you gain 1 life.').triggers[0].opp, true);
  // testo Oracle vero di Homunculus Horde (Scryfall): copia di sé stessa, non capita → resta guidata, mai approssimata
  const horde = fake('Whenever you draw your second card each turn, create a token that\'s a copy of this creature.', 'Creature — Homunculus');
  assert.equal(horde.triggers[0].nth, 2); assert.equal(horde.level, 'partial'); assert.equal(horde.triggers[0].effects, null, 'effetto da applicare a mano');
  // "deals combat damage to a creature": nessuna fonte ufficiale sul numero di inneschi → manuale
  assert.equal(fake('Flying\nWhenever this creature deals combat damage to a creature, destroy that creature.', 'Creature — Imp').level, 'partial');
  assert.equal(fake('Whenever this creature deals combat damage to a creature, destroy that creature.', 'Creature — Imp').triggers.length, 0);
});
t('Rancor torna in mano dal cimitero; l\'Aura torna quando la creatura incantata muore', () => {
  const s = game({ [id('Forest')]: 20, [id('Rancor')]: 1, [id('Destiny Aura Test')]: 1, [id('Grizzly Bears')]: 2 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const ran = toBattlefield(s, 0, 'Rancor'); s.objects[ran].attachedTo = bear;
  assert.equal(R.power(s, bear), 4);
  R.move(s, bear, 'graveyard'); R.sba(s);
  assert.equal(s.objects[ran].zone, 'graveyard');
  resolveStack(s);
  assert.equal(s.objects[ran].zone, 'hand', 'Rancor torna in mano');
  const bear2 = toBattlefield(s, 0, 'Grizzly Bears');
  const aura = toBattlefield(s, 0, 'Destiny Aura Test'); s.objects[aura].attachedTo = bear2;
  R.move(s, bear2, 'graveyard'); R.sba(s); resolveStack(s);
  assert.equal(s.objects[aura].zone, 'hand', 'l\'Aura torna in mano dal cimitero');
});
t('seconda carta pescata nel turno; artefatto che entra (anche un Tesoro)', () => {
  const s = game({ [id('Island')]: 30, [id('Second Draw Test')]: 1, [id('Reckless Fireweaver Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Second Draw Test');
  const homs = () => s.battlefield.filter((i) => s.objects[i].token?.n === 'Homunculus').length;
  R.draw(s, 0, 1); R.sba(s); resolveStack(s);
  assert.equal(homs(), 0, 'la prima carta non conta');
  R.draw(s, 0, 1); R.sba(s); resolveStack(s);
  assert.equal(homs(), 1, 'la seconda sì');
  R.draw(s, 0, 1); R.sba(s); resolveStack(s);
  assert.equal(homs(), 1, 'la terza no');
  toBattlefield(s, 0, 'Reckless Fireweaver Test');
  const life = s.players[1].life;
  R.applyEffects(s, [{ op: 'tokenArt', n: 1, kind: 'treasure' }], [], 0, null); R.sba(s); resolveStack(s);
  assert.equal(s.players[1].life, life - 1, 'il Tesoro è un artefatto che entra');
});
t('battaglione, "that player" del danno da combattimento, una o più creature (un solo innesco)', () => {
  const s = game({ [id('Mountain')]: 20, [id('Frontline Medic Test')]: 1, [id('Professional Face-Breaker Test')]: 1, [id('Discard Striker Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'combat_begin');
  const att = ['Frontline Medic Test', 'Professional Face-Breaker Test', 'Discard Striker Test', 'Grizzly Bears'].map((n) => toBattlefield(s, 0, n));
  passBoth(s);
  assert.equal(s.decision?.kind, 'declareAttackers');
  const h0 = s.players[0].hand.length, h1 = s.players[1].hand.length;
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: att }).ok);
  resolveStack(s);
  assert.ok(att.every((i) => R.kw(s, i, 'indestructible')), 'battaglione: tutte indistruttibili');
  let d = advance(s, 0, 'main2');
  if (d?.kind === 'discardEffect') { assert.equal(d.player, 1, 'scarta il giocatore colpito'); R.act(s, 1, botAction(R, s, 1)); d = advance(s, 0, 'main2'); }
  assert.equal(s.players[1].hand.length, h1 - 1); assert.equal(s.players[0].hand.length, h0);
  assert.equal(s.battlefield.filter((i) => s.objects[i].token?.n === 'Treasure').length, 1, 'un solo Tesoro per quattro creature');
});
t('ciclo: l\'innesco va in pila sopra l\'abilità di ciclo; eroico', () => {
  const s = game({ [id('Forest')]: 20, [id('Plains')]: 5, [id('Krosan Tusker Test')]: 1, [id('Phalanx Leader')]: 1, [id('Giant Growth')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Forest');
  const kt = toHand(s, 0, 'Krosan Tusker Test');
  assert.ok(R.act(s, 0, { type: 'cycle', iid: kt }).ok);
  assert.equal(s.stack.length, 2);
  assert.equal(s.stack[1].source, kt); assert.notEqual(s.stack[1].text, 'Cycling', 'in cima c\'è l\'innesco');
  resolveStack(s);
  if (s.decision?.kind === 'may') R.act(s, 0, { type: 'may', yes: false });
  resolveStack(s);
  const pl = toBattlefield(s, 0, 'Phalanx Leader'); const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const gg = toHand(s, 0, 'Giant Growth');
  assert.ok(R.act(s, 0, { type: 'cast', iid: gg, targets: [{ iid: pl }] }).ok);
  resolveStack(s);
  assert.equal(s.objects[pl].counters, 1); assert.equal(s.objects[bear].counters, 1);
  assert.equal(R.power(s, pl), 5);
});
// ---------- svanire, fama, attacco da sola, un solo bloccante, "you may draw. If you do", modi in parte guidati, miriade
addCard({ n: 'Mask of Memory', mc: '{2}', mv: 2, tl: 'Artifact — Equipment', ot: 'Whenever equipped creature deals combat damage to a player, you may draw two cards. If you do, discard a card.\nEquip {1} ({1}: Attach to target creature you control. Equip only as a sorcery.)' });
addCard({ n: 'Vanishing Whale Test', mc: '{2}{U}', mv: 3, tl: 'Creature — Whale', ot: 'Vanishing 2 (This creature enters with two time counters on it. At the beginning of your upkeep, remove a time counter from it. When the last is removed, sacrifice it.)', p: '7', t: '5', c: ['U'] });
addCard({ n: 'Renown Seeker Test', mc: '{1}{W}', mv: 2, tl: 'Creature — Human Soldier', ot: 'Renown 1 (When this creature deals combat damage to a player, if it isn\'t renowned, put a +1/+1 counter on it and it becomes renowned.)\nWhen this creature becomes renowned, you gain 3 life.', p: '2', t: '2', c: ['W'] });
addCard({ n: 'Lone Hydra Test', mc: '{2}{G}', mv: 3, tl: 'Creature — Hydra', ot: 'This creature can\'t be blocked by more than one creature.', p: '5', t: '5', c: ['G'] });
addCard({ n: 'Alone Watcher Test', mc: '{4}{B}', mv: 5, tl: 'Creature — Human', ot: 'Whenever a creature you control attacks alone, put a +1/+1 counter on it.', p: '1', t: '1', c: ['B'] });
addCard({ n: 'Modal Partial Test', mc: '{U}', mv: 1, tl: 'Instant', ot: 'Choose one —\n• Draw a card.\n• Do something strange with this spell.', c: ['U'] });
addCard({ n: 'Myriad Test', mc: '{3}{G}', mv: 4, tl: 'Creature — Elemental', ot: 'Myriad (Whenever this creature attacks, for each opponent other than defending player, you may create a token that\'s a copy of it that\'s tapped and attacking that player or a planeswalker they control. Exile the tokens at end of combat.)', p: '3', t: '3', c: ['G'] });
t('lettura: svanire, fama, un solo bloccante, attacca da sola, miriade, "If you do" dopo una pescata, modi guidati', () => {
  assert.equal(compileCard(C('Vanishing Whale Test')).entersTime, 2);
  assert.equal(compileCard(C('Vanishing Whale Test')).level, 'full');
  assert.equal(compileCard(C('Renown Seeker Test')).level, 'full');
  assert.ok(compileCard(C('Lone Hydra Test')).keywords.has('maxOneBlocker'));
  assert.equal(compileCard(C('Myriad Test')).level, 'manual', 'miriade: con più giocatori servono copie, resta manuale');
  assert.deepEqual(compileCard(C('Mask of Memory')).triggers[0].effects[0].op, 'mayDo');
  const mp = compileCard(C('Modal Partial Test'));
  assert.equal(mp.level, 'partial'); assert.equal(mp.modes[1][0].op, 'manualStep'); assert.deepEqual(mp.modes[0], [{ op: 'draw', n: 1 }]);
  // un "If you do" che dipende da un'azione non pescata resta guidato
  assert.equal(parseEffect('you may mill two cards ⟹ draw a card'), null);
  // scavo che mette la terra in campo TAPPATA
  assert.deepEqual(compileCard({ id: 'dig-tapped', n: 'Dig Test', tl: 'Sorcery', ot: 'Look at the top five cards of your library. You may put a land card from among them onto the battlefield tapped. Put the rest on the bottom of your library in a random order.' }).spell, [{ op: 'dig', n: 5, filter: 'land', count: '1', to: 'bf', tapped: true }]);
});
t('svanire: due segnalini tempo, uno in meno a ogni tuo mantenimento, sacrificata quando si toglie l\'ultimo (702.63a)', () => {
  const s = game({ [id('Island')]: 30, [id('Vanishing Whale Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  const w = toHand(s, 0, 'Vanishing Whale Test');
  R.move(s, w, 'battlefield'); R.enter(s, w, 0);
  assert.equal(s.objects[w].time, 2);
  advance(s, 1, 'main1'); advance(s, 0, 'main1'); // turno successivo di chi la controlla
  assert.equal(s.objects[w].time, 1);
  assert.equal(s.objects[w].zone, 'battlefield');
  advance(s, 1, 'main1'); advance(s, 0, 'main1');
  assert.equal(s.objects[w].zone, 'graveyard', 'tolto l\'ultimo segnalino: sacrificata');
});
t('fama: segnalino e "renowned" solo la prima volta; "becomes renowned" si innesca (702.112)', () => {
  const s = game({ [id('Plains')]: 30, [id('Renown Seeker Test')]: 1 }, { [id('Island')]: 30 });
  keepBoth(s);
  const rs = toBattlefield(s, 0, 'Renown Seeker Test');
  for (let k = 0; k < 2; k++) {
    advance(s, 0, 'combat_begin'); passBoth(s);
    assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [rs] }).ok);
    advance(s, 0, 'main2'); resolveStack(s);
    if (k === 0) { assert.equal(s.objects[rs].counters, 1); assert.ok(s.objects[rs].renowned); assert.equal(s.players[0].life, 23, '"becomes renowned": +3 vita'); }
    advance(s, 1, 'main1');
  }
  assert.equal(s.objects[rs].counters, 1, 'già famosa: nessun altro segnalino');
});
t('"can\'t be blocked by more than one creature"; "attacks alone" (506.5)', () => {
  const s = game({ [id('Forest')]: 20, [id('Lone Hydra Test')]: 1, [id('Alone Watcher Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 20, [id('Grizzly Bears')]: 2 });
  keepBoth(s);
  const hy = toBattlefield(s, 0, 'Lone Hydra Test'); toBattlefield(s, 0, 'Alone Watcher Test');
  const b1 = toBattlefield(s, 1, 'Grizzly Bears'); const b2 = toBattlefield(s, 1, 'Grizzly Bears');
  advance(s, 0, 'combat_begin'); passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [hy] }).ok);
  resolveStack(s);
  assert.equal(s.objects[hy].counters, 1, 'attacca da sola: segnalino');
  passBoth(s);
  assert.equal(s.decision?.kind, 'declareBlockers');
  assert.equal(R.act(s, 1, { type: 'declareBlockers', blocks: { [b1]: hy, [b2]: hy } }).why, 'max_one_blocker');
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: { [b1]: hy } }).ok);
  advance(s, 1, 'main1'); advance(s, 0, 'combat_begin'); passBoth(s);
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const before = s.objects[hy].counters;
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [hy, bear] }).ok);
  resolveStack(s);
  assert.equal(s.objects[hy].counters, before, 'due attaccanti: nessuna attacca da sola');
});
t('Mask of Memory: "you may draw two cards. If you do, discard a card"', () => {
  for (const yes of [true, false]) {
    const s = game({ [id('Island')]: 30, [id('Mask of Memory')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
    keepBoth(s);
    const bear = toBattlefield(s, 0, 'Grizzly Bears'); const mask = toBattlefield(s, 0, 'Mask of Memory'); s.objects[mask].attachedTo = bear;
    advance(s, 0, 'combat_begin'); passBoth(s);
    assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [bear] }).ok);
    const d = advance(s, 0, 'main2');
    assert.equal(d?.kind, 'may');
    const h = s.players[0].hand.length;
    assert.ok(R.act(s, 0, { type: 'may', yes }).ok);
    if (yes) { assert.equal(s.decision?.kind, 'discardEffect'); R.act(s, 0, botAction(R, s, 0)); assert.equal(s.players[0].hand.length, h + 1); }
    else { assert.equal(s.decision, null); assert.equal(s.players[0].hand.length, h); }
  }
});
t('magia modale con un modo non capito: il modo noto è automatico, l\'altro è un passo guidato', () => {
  const s = game({ [id('Island')]: 30, [id('Modal Partial Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Island');
  const sp = toHand(s, 0, 'Modal Partial Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: sp, targets: [], mode: 1 }).ok);
  resolveStack(s);
  assert.equal(s.decision?.kind, 'manualResolve');
  assert.deepEqual(botAction(R, s, 0), { type: 'done' });
});

// ---------- girata a faccia in su, "becomes untapped", costi da mano/cimitero/esilio, "sacrifice unless you pay", sfruttare, mentore, sellare, scegli il mestiere
// testi Oracle letti su Scryfall (Rattleclaw Mystic, Key to the City, Faerie Dreamthief, Krosan Cloudscraper, Sidisi); le altre sono carte di prova
addCard({ n: 'Rattleclaw Mystic', mc: '{1}{G}', mv: 2, tl: 'Creature — Human Shaman', ot: '{T}: Add {G}, {U}, or {R}.\nMorph {2} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)\nWhen this creature is turned face up, add {G}{U}{R}.', p: '1', t: '2', c: ['G'] });
addCard({ n: 'Key to the City', mc: '{2}', mv: 2, tl: 'Artifact', ot: '{T}, Discard a card: Up to one target creature can\'t be blocked this turn.\nWhenever Key to the City becomes untapped, you may pay {2}. If you do, draw a card.' });
addCard({ n: 'Faerie Dreamthief', mc: '{B}', mv: 1, tl: 'Creature — Faerie Warlock', ot: 'Flying\nWhen this creature enters, surveil 1. (Look at the top card of your library. You may put it into your graveyard.)\n{2}{B}, Exile this card from your graveyard: You draw a card and you lose 1 life.', p: '1', t: '1', c: ['B'] });
addCard({ n: 'Krosan Cloudscraper', mc: '{7}{G}{G}{G}', mv: 10, tl: 'Creature — Beast Mutant', ot: 'At the beginning of your upkeep, sacrifice Krosan Cloudscraper unless you pay {G}{G}.\nMorph {7}{G}{G} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)', p: '13', t: '13', c: ['G'] });
addCard({ n: 'Sidisi, Undead Vizier', mc: '{3}{B}{B}', mv: 5, tl: 'Legendary Creature — Zombie Snake', ot: 'Deathtouch\nExploit (When this creature enters, you may sacrifice a creature.)\nWhen Sidisi, Undead Vizier exploits a creature, you may search your library for a card, put it into your hand, then shuffle.', p: '4', t: '6', c: ['B'] });
addCard({ n: 'Channel Test', mc: '{3}{G}', mv: 4, tl: 'Creature — Spirit', ot: '{1}{G}, Discard this card: Draw a card.', p: '3', t: '3', c: ['G'] });
addCard({ n: 'Plaza Exile Test', mc: '', mv: 0, tl: 'Land', ot: '{1}, {T}, Exile this land: You gain 3 life.' });
addCard({ n: 'Mentor Test', mc: '{2}{W}', mv: 3, tl: 'Creature — Human Soldier', ot: 'Mentor (Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power.)', p: '3', t: '3', c: ['W'] });
addCard({ n: 'Saddle Test Mount', mc: '{2}{G}', mv: 3, tl: 'Creature — Horse Mount', ot: 'Whenever this creature attacks while saddled, draw a card.\nSaddle 2 (Tap any number of other creatures you control with total power 2 or more: This Mount becomes saddled until end of turn. Saddle only as a sorcery.)', p: '3', t: '3', c: ['G'] });
addCard({ n: 'Job Select Test', mc: '{1}', mv: 1, tl: 'Artifact — Equipment', ot: 'Job select (When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.)\nEquipped creature gets +1/+0.\nEquip {3}' });
t('lettura: girata a faccia in su, stappare, costi di zona, sacrifica a meno che paghi, sfruttare, mentore, sellare, scegli il mestiere', () => {
  assert.deepEqual(compileCard(C('Rattleclaw Mystic')).triggers.map((x) => x.ev), ['turnedFaceUp']);
  assert.equal(compileCard(C('Key to the City')).triggers[0].ev, 'untapped');
  const fd = compileCard(C('Faerie Dreamthief'));
  assert.ok(fd.abilities[0].fromGy && fd.abilities[0].cost.exileSelfGy); assert.equal(fd.level, 'full');
  assert.ok(compileCard(C('Channel Test')).abilities[0].fromHand);
  assert.deepEqual(compileCard(C('Krosan Cloudscraper')).triggers[0].effects, [{ op: 'sacUnless', mana: '{G}{G}' }]);
  for (const n of ['Sidisi, Undead Vizier', 'Mentor Test', 'Saddle Test Mount', 'Job Select Test', 'Rattleclaw Mystic', 'Key to the City', 'Krosan Cloudscraper']) assert.equal(compileCard(C(n)).level, 'full', n);
  // costo ridotto dal testo: non si automatizza (si pagherebbe troppo)
  assert.equal(compileCard({ id: 'x-bos', n: 'Testland', tl: 'Land', ot: 'Channel — {1}{G}, Discard this card: Draw a card. This ability costs {1} less to activate for each legendary creature you control.' }).manual.length, 1);
});
t('girata a faccia in su: l\'abilità va in pila e aggiunge il mana (708.8: non è un\'entrata)', () => {
  const s = game({ [id('Forest')]: 30, [id('Rattleclaw Mystic')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Forest');
  const rm = toBattlefield(s, 0, 'Rattleclaw Mystic'); s.objects[rm].faceDown = 'morph';
  assert.ok(R.act(s, 0, { type: 'unmorph', iid: rm }).ok);
  assert.equal(s.stack.length, 1, 'innesco in pila');
  passBoth(s);
  assert.deepEqual([s.players[0].pool.G, s.players[0].pool.U, s.players[0].pool.R], [1, 1, 1]);
});
t('"becomes untapped": si innesca nello stap (solo se era tappato) e chiede di pagare {2}', () => {
  const s = game({ [id('Island')]: 30, [id('Key to the City')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  const key = toBattlefield(s, 0, 'Key to the City');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Island');
  advance(s, 1, 'main1');
  assert.equal(advance(s, 0, 'main1'), null, 'non tappata: nessun innesco');
  s.objects[key].tapped = true;
  const d = advance(s, 1, 'main1') || advance(s, 0, 'draw');
  assert.equal(d?.kind, 'mayCost');
  assert.equal(s.step, 'upkeep');
  const h = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'mayCost', yes: true }).ok);
  assert.equal(s.players[0].hand.length, h + 1);
});
t('costi di zona: scartare dalla mano, esiliare dal cimitero, esiliare dal campo (113.6m)', () => {
  const s = game({ [id('Island')]: 20, [id('Forest')]: 10, [id('Channel Test')]: 1, [id('Faerie Dreamthief')]: 1, [id('Plaza Exile Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 3; k++) { toBattlefield(s, 0, 'Island'); toBattlefield(s, 0, 'Forest'); }
  const ch = toHand(s, 0, 'Channel Test');
  assert.ok(R.legal(s, 0).some((a) => a.type === 'activate' && a.iid === ch), 'attivabile dalla mano');
  const h = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'activate', iid: ch, idx: 0 }).ok);
  assert.equal(s.objects[ch].zone, 'graveyard');
  resolveStack(s);
  assert.equal(s.players[0].hand.length, h, 'scartata una, pescata una');
  const fd = toHand(s, 0, 'Faerie Dreamthief'); R.move(s, fd, 'graveyard');
  s.players[0].pool.B += 1; // mana nero (nei dati di prova non c'è la Palude)
  const life = s.players[0].life;
  assert.ok(R.act(s, 0, { type: 'activate', iid: fd, idx: 0 }).ok);
  assert.equal(s.objects[fd].zone, 'exile');
  resolveStack(s);
  assert.equal(s.players[0].life, life - 1);
  const pz = toBattlefield(s, 0, 'Plaza Exile Test');
  assert.ok(R.act(s, 0, { type: 'activate', iid: pz, idx: 0 }).ok);
  assert.equal(s.objects[pz].zone, 'exile');
  resolveStack(s);
  assert.equal(s.players[0].life, life + 2);
});
t('"sacrifice ~ unless you pay {G}{G}": senza mana si sacrifica, con il mana si sceglie', () => {
  for (const lands of [0, 2]) {
    const s = game({ [id('Forest')]: 30, [id('Krosan Cloudscraper')]: 1 }, { [id('Plains')]: 30 });
    keepBoth(s);
    const kc = toBattlefield(s, 0, 'Krosan Cloudscraper');
    for (let k = 0; k < lands; k++) toBattlefield(s, 0, 'Forest');
    advance(s, 1, 'main1');
    const d = advance(s, 0, 'draw');
    if (!lands) { assert.equal(s.objects[kc].zone, 'graveyard'); continue; }
    assert.equal(d?.kind, 'mayCost');
    assert.ok(R.act(s, 0, { type: 'mayCost', yes: false }).ok);
    assert.equal(s.objects[kc].zone, 'graveyard', 'non pagato: sacrificata');
  }
});
t('sfruttare: sacrificando (anche se stessa) si innesca "exploits"; senza sacrificio no (702.110)', () => {
  for (const pick of ['self', 'none']) {
    const s = game({ [id('Island')]: 30, [id('Sidisi, Undead Vizier')]: 1 }, { [id('Plains')]: 30 });
    keepBoth(s); advance(s, 0, 'main1');
    for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Island');
    const sd = toHand(s, 0, 'Sidisi, Undead Vizier');
    s.players[0].pool.B += 2;
    assert.ok(R.act(s, 0, { type: 'cast', iid: sd, targets: [] }).ok);
    resolveStack(s);
    assert.equal(s.decision?.kind, 'mayCost');
    assert.ok(R.act(s, 0, pick === 'self' ? { type: 'mayCost', yes: true, sacrifice: sd } : { type: 'mayCost', yes: false }).ok);
    if (pick === 'self') { assert.equal(s.objects[sd].zone, 'graveyard'); assert.equal(s.stack.length, 1, '"exploits" in pila'); resolveStack(s); assert.equal(s.decision?.kind, 'may'); }
    else assert.equal(s.stack.length, 0);
  }
});
t('mentore: bersaglio attaccante con forza minore, ricontrollata alla risoluzione (702.134a)', () => {
  const s = game({ [id('Plains')]: 30, [id('Mentor Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Island')]: 30 });
  keepBoth(s); advance(s, 0, 'combat_begin');
  const m = toBattlefield(s, 0, 'Mentor Test'); const bear = toBattlefield(s, 0, 'Grizzly Bears');
  passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [m, bear] }).ok);
  assert.equal(s.decision?.kind, 'chooseTargets');
  assert.ok(!R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: m }] }).ok, 'non se stessa');
  assert.ok(R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: bear }] }).ok);
  s.objects[bear].mods.push({ p: 5, t: 0, eot: true }); // ora l'orso ha più forza: il bersaglio non è più valido
  resolveStack(s);
  assert.equal(s.objects[bear].counters, 0);
});
t('sellare: tappa altre creature con forza 2+, come stregoneria; "attacks while saddled" (702.171)', () => {
  const s = game({ [id('Forest')]: 30, [id('Saddle Test Mount')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Island')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const mt = toBattlefield(s, 0, 'Saddle Test Mount'); const bear = toBattlefield(s, 0, 'Grizzly Bears', { sick: true });
  assert.ok(R.act(s, 0, { type: 'activate', iid: mt, idx: 0 }).ok);
  assert.ok(s.objects[bear].tapped, 'l\'orso (anche appena entrato) sella');
  resolveStack(s);
  assert.equal(s.objects[mt].saddled, s.turn);
  advance(s, 0, 'combat_begin'); passBoth(s);
  const h = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [mt] }).ok);
  resolveStack(s);
  assert.equal(s.players[0].hand.length, h + 1);
});
t('scegli il mestiere: pedina Eroe 1/1 incolore con l\'Equipaggiamento attaccato (702.182a)', () => {
  const s = game({ [id('Plains')]: 30, [id('Job Select Test')]: 1 }, { [id('Island')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Plains');
  const eq = toHand(s, 0, 'Job Select Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: eq, targets: [] }).ok);
  resolveStack(s);
  const hero = s.objects[eq].attachedTo;
  assert.ok(hero && s.objects[hero].token);
  assert.equal(R.power(s, hero), 2);
  assert.deepEqual(s.objects[hero].token.c, []);
});

// ---------- Classi, fabbricare, dissolvenza, ward in vita, ripagare (buyback), "whenever you discard a card"
// testi Oracle letti su Scryfall (Wizard Class, Glint-Sleeve Artisan, Capsize, Liliana's Caress); le altre sono carte di prova
addCard({ n: 'Wizard Class', mc: '{U}', mv: 1, tl: 'Enchantment — Class', lay: 'class', ot: '(Gain the next level as a sorcery to add its ability.)\nYou have no maximum hand size.\n{2}{U}: Level 2\nWhen this Class becomes level 2, draw two cards.\n{4}{U}: Level 3\nWhenever you draw a card, put a +1/+1 counter on target creature you control.', c: ['U'] });
addCard({ n: 'Glint-Sleeve Artisan', mc: '{2}{W}', mv: 3, tl: 'Creature — Dwarf Artificer', ot: 'Fabricate 1 (When this creature enters, put a +1/+1 counter on it or create a 1/1 colorless Servo artifact creature token.)', p: '2', t: '2', c: ['W'] });
addCard({ n: 'Capsize', mc: '{1}{U}{U}', mv: 3, tl: 'Instant', ot: 'Buyback {3} (You may pay an additional {3} as you cast this spell. If you do, put this card into your hand as it resolves.)\nReturn target permanent to its owner\'s hand.', c: ['U'] });
addCard({ n: 'Liliana\'s Caress', mc: '{1}{B}', mv: 2, tl: 'Enchantment', ot: 'Whenever an opponent discards a card, that player loses 2 life.', c: ['B'] });
addCard({ n: 'Fading Test', mc: '{1}{G}', mv: 2, tl: 'Creature — Beast', ot: 'Fading 2 (This creature enters with two fade counters on it. At the beginning of your upkeep, remove a fade counter from it. If you can\'t, sacrifice it.)', p: '3', t: '3', c: ['G'] });
addCard({ n: 'Ward Life Test', mc: '{1}{B}', mv: 2, tl: 'Creature — Horror', ot: 'Ward—Pay 2 life.', p: '2', t: '2', c: ['B'] });
t('lettura: Classe, fabbricare, dissolvenza, ward in vita, buyback, scartare', () => {
  const wc = compileCard(C('Wizard Class'));
  assert.equal(wc.level, 'full');
  assert.deepEqual(wc.abilities.map((a) => [a.classLevel, a.minLevel]), [[2, undefined], [3, 2]]);
  assert.deepEqual(wc.triggers.map((x) => [x.ev, x.minLevel]), [['classLevel', 2], ['drawCard', 3]]);
  assert.deepEqual(compileCard(C('Glint-Sleeve Artisan')).triggers[0].effects, [{ op: 'fabricate', n: 1 }]);
  const cs = compileCard(C('Capsize')); assert.ok(cs.buyback && cs.kicker === '{3}'); assert.equal(cs.level, 'full');
  assert.deepEqual(compileCard(C('Liliana\'s Caress')).triggers.map((x) => [x.ev, x.opp]), [['discard', true]]);
  assert.equal(compileCard(C('Fading Test')).entersFade, 2);
  assert.equal(compileCard(C('Ward Life Test')).wardLife, 2);
  // una riga di livello che cambia qualcosa di non limitabile (parola chiave) resta manuale
  const k = compileCard({ id: 'cls-kw', n: 'Test Class', tl: 'Enchantment — Class', ot: '{1}: Level 2\nFlying' });
  assert.deepEqual(k.manual, ['Flying']); assert.equal(k.keywords.size, 0);
});
t('Classe: livello 2 solo da livello 1 e come stregoneria, "becomes level 2" si innesca, il livello 3 dopo (717.2)', () => {
  const s = game({ [id('Island')]: 30, [id('Wizard Class')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const wc = toBattlefield(s, 0, 'Wizard Class');
  for (let k = 0; k < 8; k++) toBattlefield(s, 0, 'Island');
  assert.equal(R.info(s, wc).abilities.length, 1, 'a livello 1 solo la barra del livello 2');
  const h = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'activate', iid: wc, idx: 0 }).ok);
  resolveStack(s);
  assert.equal(s.objects[wc].classLevel, 2);
  assert.equal(s.players[0].hand.length, h + 2, 'pesca due carte');
  assert.ok(!R.canActivate(s, 0, wc, 0), 'il livello 2 non si riattiva');
  assert.ok(R.canActivate(s, 0, wc, 1));
  assert.ok(R.act(s, 0, { type: 'activate', iid: wc, idx: 1 }).ok);
  resolveStack(s);
  assert.equal(s.objects[wc].classLevel, 3);
  assert.equal(R.info(s, wc).triggers.length, 2);
  R.move(s, wc, 'hand'); R.move(s, wc, 'battlefield');
  assert.equal(R.info(s, wc).triggers.length, 0, 'nuovo oggetto: di nuovo livello 1 (400.7)');
});
t('fabbricare: segnalini o Servi alla risoluzione; se ha lasciato il campo solo Servi (702.123a, ruling)', () => {
  for (const choice of [true, false, 'gone']) {
    const s = game({ [id('Plains')]: 30, [id('Glint-Sleeve Artisan')]: 1 }, { [id('Island')]: 30 });
    keepBoth(s); advance(s, 0, 'main1');
    for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Plains');
    const ga = toHand(s, 0, 'Glint-Sleeve Artisan');
    assert.ok(R.act(s, 0, { type: 'cast', iid: ga, targets: [] }).ok);
    passBoth(s); // la creatura entra, l'innesco va in pila
    assert.equal(s.stack.length, 1);
    if (choice === 'gone') R.move(s, ga, 'graveyard');
    passBoth(s);
    const servos = () => s.battlefield.filter((i) => s.objects[i].token?.n === 'Servo');
    if (choice === 'gone') { assert.equal(s.decision, null); assert.equal(servos().length, 1); continue; }
    assert.equal(s.decision?.kind, 'fabricate');
    assert.ok(R.act(s, 0, { type: 'fabricate', counters: choice }).ok);
    if (choice) { assert.equal(R.power(s, ga), 3); assert.equal(servos().length, 0); } else { assert.equal(R.power(s, ga), 2); assert.equal(servos().length, 1); assert.ok(R.is(s, servos()[0], 'Artifact')); }
  }
});
t('dissolvenza: entra con N segnalini, uno in meno a ogni mantenimento, sacrificata quando non si può togliere (702.32a)', () => {
  const s = game({ [id('Forest')]: 30, [id('Fading Test')]: 1 }, { [id('Island')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Forest');
  const f = toHand(s, 0, 'Fading Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: f, targets: [] }).ok);
  resolveStack(s);
  assert.equal(s.objects[f].fade, 2);
  for (const left of [1, 0]) { advance(s, 1, 'main1'); advance(s, 0, 'upkeep'); resolveStack(s); assert.equal(s.objects[f].fade, left); assert.equal(s.objects[f].zone, 'battlefield'); }
  advance(s, 1, 'main1'); advance(s, 0, 'upkeep'); resolveStack(s);
  assert.equal(s.objects[f].zone, 'graveyard', 'terzo mantenimento: nessun segnalino da togliere');
});
t('ward in vita: neutralizzata a meno che paghi N vita; senza abbastanza vita non si può pagare (702.21a, 119.4)', () => {
  for (const mode of ['pay', 'no', 'poor']) {
    const s = game({ [id('Mountain')]: 30, [id('Lightning Bolt')]: 1 }, { [id('Plains')]: 30, [id('Ward Life Test')]: 1 });
    keepBoth(s); advance(s, 0, 'main1');
    toBattlefield(s, 0, 'Mountain');
    const w = toBattlefield(s, 1, 'Ward Life Test');
    if (mode === 'poor') s.players[0].life = 1;
    const b = toHand(s, 0, 'Lightning Bolt');
    assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [{ iid: w }] }).ok);
    assert.equal(s.stack.length, 2, 'innesco di ward sopra la magia');
    passBoth(s);
    if (mode === 'poor') { assert.equal(s.decision, null); assert.equal(s.objects[b].zone, 'graveyard'); assert.equal(s.stack.length, 0); continue; }
    assert.equal(s.decision?.kind, 'payOrCounter'); assert.ok(s.decision.life);
    assert.ok(R.act(s, 0, { type: 'payOrCounter', pay: mode === 'pay' }).ok);
    resolveStack(s);
    if (mode === 'pay') { assert.equal(s.players[0].life, 18); assert.equal(s.objects[w].zone, 'graveyard'); } else { assert.equal(s.players[0].life, 20); assert.equal(s.objects[w].zone, 'battlefield'); }
  }
});
t('buyback: pagato torna in mano mentre si risolve; non pagato va al cimitero (702.27a)', () => {
  for (const bb of [true, false]) {
    const s = game({ [id('Island')]: 30, [id('Capsize')]: 1 }, { [id('Plains')]: 30 });
    keepBoth(s); advance(s, 0, 'main1');
    for (let k = 0; k < 6; k++) toBattlefield(s, 0, 'Island');
    const tgt = toBattlefield(s, 1, 'Plains');
    const c = toHand(s, 0, 'Capsize');
    assert.ok(R.act(s, 0, { type: 'cast', iid: c, targets: [{ iid: tgt }], kicked: bb }).ok);
    assert.equal(s.battlefield.filter((i) => s.objects[i].controller === 0 && s.objects[i].tapped).length, bb ? 6 : 3);
    resolveStack(s);
    assert.equal(s.objects[tgt].zone, 'hand');
    assert.equal(s.objects[c].zone, bb ? 'hand' : 'graveyard');
  }
});
t('scartare: un innesco per carta, anche nella sottofase di cancellazione, con priorità e nuova cancellazione (ruling di Liliana\'s Caress, 514.3a)', () => {
  const s = game({ [id('Plains')]: 30, [id('Liliana\'s Caress')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s);
  toBattlefield(s, 0, 'Liliana\'s Caress');
  advance(s, 1, 'main1');
  for (let k = 0; k < 2; k++) toHand(s, 1, 'Plains');
  const n = s.players[1].hand.length - 7;
  assert.ok(n >= 2);
  advance(s, 1, 'end'); passBoth(s);
  assert.equal(s.decision?.kind, 'discard');
  assert.ok(R.act(s, 1, { type: 'discard', iids: s.players[1].hand.slice(0, n) }).ok);
  assert.equal(s.step, 'cleanup'); assert.equal(s.stack.length, n, 'un innesco per carta scartata');
  resolveStack(s);
  assert.equal(s.players[1].life, 20 - 2 * n);
  assert.equal(s.step, 'cleanup'); assert.equal(s.priority, 1, 'il giocatore attivo ha la priorità nella cancellazione');
  passBoth(s);
  assert.equal(s.active, 0, 'poi un\'altra cancellazione e il turno passa');
});
// ---------- livellatrici, Dash, "All creatures get", "During your turn"
// testo Oracle letto su Scryfall per Languish e Radha, Heart of Keld; le altre sono carte di prova
if (!C('Swamp')) addCard({ n: 'Swamp', mc: '', mv: 0, tl: 'Basic Land — Swamp', ot: '({T}: Add {B}.)' });
addCard({ n: 'Languish', mc: '{2}{B}{B}', mv: 4, tl: 'Sorcery', ot: 'All creatures get -4/-4 until end of turn.', c: ['B'] });
addCard({ n: 'Radha, Heart of Keld', mc: '{1}{R}{G}', mv: 3, tl: 'Legendary Creature — Elf Warrior', ot: 'During your turn, Radha has first strike.', p: '3', t: '3', c: ['R', 'G'] });
addCard({ n: 'Leveler Test', mc: '{W}', mv: 1, tl: 'Creature — Human Soldier', ot: 'Level up {W} ({W}: Put a level counter on this. Level up only as a sorcery.)\nLEVEL 2-3\n3/3\nFirst strike\nLEVEL 4+\n4/4\nDouble strike', p: '1', t: '1', c: ['W'] });
addCard({ n: 'Dash Test Goblin', mc: '{3}{R}', mv: 4, tl: 'Creature — Goblin', ot: 'Dash {R} (You may cast this spell for its dash cost. If you do, it gains haste, and it\'s returned from the battlefield to its owner\'s hand at the beginning of the next end step.)', p: '2', t: '2', c: ['R'] });
t('lettura: livellatrici (711), Dash (702.109a), "All creatures get", "During your turn"', () => {
  const lv = compileCard(C('Leveler Test'));
  assert.equal(lv.level, 'full'); assert.ok(lv.isLeveler);
  assert.deepEqual(lv.levelPT, [{ min: 2, max: 3, p: 3, t: 3 }, { min: 4, max: null, p: 4, t: 4 }]);
  assert.ok(lv.abilities[0].levelUp && lv.abilities[0].sorcery);
  assert.equal(compileCard(C('Dash Test Goblin')).dash, '{R}');
  assert.deepEqual(compileCard(C('Languish')).spell, [{ op: 'pumpAll', p: '-4', t: '-4', all: true }]);
  const radha = compileCard(C('Radha, Heart of Keld'));
  assert.equal(radha.level, 'full'); assert.deepEqual(radha.statics, [{ kind: 'kwStatic', kws: ['first strike'], yourTurn: true }]);
});
t('livellatrice: segnalini livello come stregoneria, forza/costituzione e abilità della fascia (711.2, 711.5)', () => {
  const s = game({ [id('Plains')]: 30, [id('Leveler Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 5; k++) toBattlefield(s, 0, 'Plains');
  const L = toBattlefield(s, 0, 'Leveler Test');
  const up = () => { assert.ok(R.act(s, 0, { type: 'activate', iid: L, idx: 0, targets: [] }).ok); resolveStack(s); };
  assert.equal(R.power(s, L), 1); assert.equal(R.kw(s, L, 'first strike'), false);
  up(); assert.equal(s.objects[L].levelCtr, 1); assert.equal(R.power(s, L), 1, 'sotto la prima fascia: riquadro in alto');
  up(); assert.equal(R.power(s, L), 3); assert.equal(R.toughness(s, L), 3); assert.ok(R.kw(s, L, 'first strike'));
  up(); up(); assert.equal(R.power(s, L), 4); assert.ok(R.kw(s, L, 'double strike')); assert.equal(R.kw(s, L, 'first strike'), false, 'la fascia 2-3 non vale più');
  // solo come stregoneria: non con una magia in pila / nel turno avversario
  advance(s, 1, 'main1');
  assert.equal(R.canActivate(s, 1, L, 0), false);
  R.move(s, L, 'hand'); assert.equal(s.objects[L].levelCtr, 0, 'i segnalini spariscono cambiando zona');
});
t('Dash: costo alternativo, rapidità, torna in mano alla prossima sottofase finale (702.109a)', () => {
  const s = game({ [id('Mountain')]: 30, [id('Dash Test Goblin')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Mountain');
  const g = toHand(s, 0, 'Dash Test Goblin');
  assert.ok(!R.legal(s, 0).some((a) => a.type === 'cast' && a.iid === g && !a.dash), 'con un solo mana non si lancia normalmente');
  assert.ok(R.legal(s, 0).some((a) => a.type === 'cast' && a.iid === g && a.dash));
  assert.ok(R.act(s, 0, { type: 'cast', iid: g, targets: [], dash: true }).ok);
  resolveStack(s);
  assert.equal(s.objects[g].zone, 'battlefield'); assert.ok(R.kw(s, g, 'haste')); assert.ok(s.objects[g].dashed);
  advance(s, 0, 'end'); resolveStack(s);
  assert.equal(s.objects[g].zone, 'hand', 'torna in mano del proprietario');
  // lanciata normalmente: niente rapidità, resta sul campo
  const s2 = game({ [id('Mountain')]: 30, [id('Dash Test Goblin')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s2, 0, 'Mountain');
  const g2 = toHand(s2, 0, 'Dash Test Goblin');
  assert.ok(R.act(s2, 0, { type: 'cast', iid: g2, targets: [] }).ok); resolveStack(s2);
  assert.equal(R.kw(s2, g2, 'haste'), false);
  advance(s2, 0, 'end'); resolveStack(s2); advance(s2, 1, 'main1');
  assert.equal(s2.objects[g2].zone, 'battlefield');
});
t('"All creatures get -4/-4" colpisce le creature di tutti; "During your turn" vale solo nel tuo turno', () => {
  const s = game({ [id('Swamp')]: 30, [id('Languish')]: 1, [id('Radha, Heart of Keld')]: 1 }, { [id('Plains')]: 30, [id('Serra Angel')]: 1 });
  keepBoth(s); advance(s, 0, 'main1');
  const r = toBattlefield(s, 0, 'Radha, Heart of Keld');
  const a = toBattlefield(s, 1, 'Serra Angel');
  assert.ok(R.kw(s, r, 'first strike'));
  advance(s, 1, 'main1'); assert.equal(R.kw(s, r, 'first strike'), false);
  advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Swamp');
  const l = toHand(s, 0, 'Languish');
  assert.ok(R.act(s, 0, { type: 'cast', iid: l, targets: [] }).ok); resolveStack(s);
  assert.equal(s.objects[r].zone, 'graveyard', 'la propria creatura 3/3 muore'); assert.equal(s.objects[a].zone, 'graveyard', 'anche quella avversaria 4/4');
});
// ---------- segnalini con nome, esilia e ritorna (carte di prova)
addCard({ n: 'Charge Relic Test', mc: '{2}', mv: 2, tl: 'Artifact', ot: 'This artifact enters with two charge counters on it.\n{T}: Put a charge counter on this artifact.\nRemove three charge counters from this artifact: Draw a card.' });
addCard({ n: 'Wisp Test', mc: '{1}{W}{W}', mv: 3, tl: 'Creature — Elemental', ot: 'Flying\nWhen this creature enters, exile another target permanent. Return that card to the battlefield under its owner\'s control at the beginning of the next end step.', p: '3', t: '1', c: ['W'] });
addCard({ n: 'Blink Test', mc: '{W}', mv: 1, tl: 'Instant', ot: 'Exile target creature you control, then return that card to the battlefield under its owner\'s control.', c: ['W'] });
t('segnalini con nome: entrata, abilità che li mette, costo che li toglie, proliferare (122.1, 122.6, 701.34a)', () => {
  const ci = compileCard(C('Charge Relic Test'));
  assert.equal(ci.level, 'full'); assert.deepEqual(ci.entersNamed, [{ kind: 'charge', n: 2 }]);
  assert.deepEqual(ci.abilities[1].cost.removeNamed, { kind: 'charge', n: 3 });
  for (const w of ['shield', 'stun', 'loyalty', 'time', 'flying']) assert.notEqual(parseEffect(`Put a ${w} counter on ~`)?.[0]?.op, 'namedCounter', `${w}: segnalino con regole proprie`);
  const s = game({ [id('Plains')]: 30, [id('Charge Relic Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const r = toHand(s, 0, 'Charge Relic Test'); R.move(s, r, 'battlefield'); R.enter(s, r, 0); resolveStack(s);
  assert.equal(s.objects[r].named.charge, 2);
  assert.equal(R.canActivate(s, 0, r, 1), false, 'servono 3 segnalini');
  assert.ok(R.act(s, 0, { type: 'activate', iid: r, idx: 0, targets: [] }).ok); resolveStack(s);
  assert.equal(s.objects[r].named.charge, 3);
  const h = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'activate', iid: r, idx: 1, targets: [] }).ok);
  assert.equal(s.objects[r].named.charge, 0, 'tolti pagando il costo');
  resolveStack(s); assert.equal(s.players[0].hand.length, h + 1);
  R.move(s, r, 'hand'); assert.deepEqual(s.objects[r].named, {}, 'i segnalini spariscono cambiando zona (122.2)');
});
t('esilia e ritorna: subito (oggetto nuovo) e alla prossima sottofase finale; le pedine non tornano (ruling di Flickerwisp)', () => {
  const s = game({ [id('Plains')]: 30, [id('Blink Test')]: 1, [id('Wisp Test')]: 1, [id('Serra Angel')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Plains');
  const a = toBattlefield(s, 0, 'Serra Angel');
  s.objects[a].counters = 2; s.objects[a].tapped = true;
  const zc0 = s.objects[a].zc;
  const b = toHand(s, 0, 'Blink Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [{ iid: a }] }).ok); resolveStack(s);
  assert.equal(s.objects[a].zone, 'battlefield'); assert.equal(s.objects[a].counters, 0); assert.equal(s.objects[a].tapped, false); assert.ok(s.objects[a].zc > zc0);
  // innesco alla sottofase finale: torna la carta, non la pedina; risolto nella sottofase finale torna alla successiva
  const tokIid = R.makeToken(s, 1, { p: 1, t: 1, subtypes: 'Soldier', kws: [], colors: [] });
  const w = toHand(s, 0, 'Wisp Test');
  const w2 = toBattlefield(s, 1, 'Plains');
  assert.ok(R.act(s, 0, { type: 'cast', iid: w, targets: [] }).ok); passBoth(s);
  assert.equal(s.decision?.kind, 'chooseTargets');
  assert.ok(R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: w2 }] }).ok); resolveStack(s);
  assert.equal(s.objects[w2].zone, 'exile');
  advance(s, 0, 'end'); resolveStack(s);
  assert.equal(s.objects[w2].zone, 'battlefield'); assert.equal(s.objects[w2].controller, 1, 'sotto il controllo del proprietario');
  // pedina
  const r = R.applyEffects(s, [{ op: 'exile', target: { any: true } }, { op: 'flickerReturn', delayed: false }], [{ iid: tokIid }], 0, w, 0, {});
  void r;
  assert.equal(s.objects[tokIid], undefined, 'la pedina esiliata smette di esistere e non torna');
});
// ---------- Commander a più giocatori (800, 802, 903)
function game4(n = 4) {
  return R.newGame({ decks: Array.from({ length: n }, () => ({ cards: { [id('Plains')]: 30, [id('Grizzly Bears')]: 6 }, commander: [] })), names: Array.from({ length: n }, (_, k) => `G${k}`), format: 'commander', first: 0 });
}
const keepAll = (s) => { for (let k = 0; k < s.players.length; k++) assert.ok(R.act(s, s.decision.player, { type: 'keep', bottom: [] }).ok); };
t('multigiocatore: primo mulligan gratuito (800.6), chi inizia pesca (800.7), priorità e turni in ordine (117.3d)', () => {
  const s = game4(3);
  assert.ok(R.act(s, 0, { type: 'mulligan' }).ok);
  assert.equal(R.toBottomCount(s, 0), 0, 'il primo mulligan non conta');
  keepAll(s);
  assert.equal(s.players[0].hand.length, 7);
  advance(s, 0, 'main1');
  assert.equal(s.players[0].hand.length, 8, 'chi inizia pesca al primo turno');
  // la priorità gira fra tutti e tre prima di cambiare passo
  assert.ok(R.act(s, 0, { type: 'pass' }).ok); assert.equal(s.priority, 1); assert.equal(s.step, 'main1');
  assert.ok(R.act(s, 1, { type: 'pass' }).ok); assert.equal(s.priority, 2); assert.equal(s.step, 'main1');
  assert.ok(R.act(s, 2, { type: 'pass' }).ok); assert.notEqual(s.step, 'main1');
  advance(s, 1, 'main1'); assert.equal(s.active, 1);
  advance(s, 2, 'main1'); assert.equal(s.active, 2);
  advance(s, 0, 'main1'); assert.equal(s.turn, 4);
});
t('multigiocatore: si attaccano avversari diversi, ognuno blocca solo chi attacca lui (802.3, 509.1a, 510.1b)', () => {
  const s = game4(3); keepAll(s); advance(s, 0, 'main1');
  const a1 = toBattlefield(s, 0, 'Grizzly Bears'), a2 = toBattlefield(s, 0, 'Grizzly Bears');
  const b1 = toBattlefield(s, 1, 'Grizzly Bears'), b2 = toBattlefield(s, 2, 'Grizzly Bears');
  passBoth(s); R.act(s, s.priority, { type: 'pass' }); // fine della prima fase principale (3 passaggi)
  while (s.decision?.kind !== 'declareAttackers') R.act(s, s.priority, { type: 'pass' });
  assert.equal(R.act(s, 0, { type: 'declareAttackers', attackers: [a1], targets: { [a1]: { player: 0 } } }).ok, false, 'non si attacca se stessi');
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [a1, a2], targets: { [a1]: { player: 1 }, [a2]: { player: 2 } } }).ok);
  while (!s.decision) R.act(s, s.priority, { type: 'pass' });
  assert.equal(s.decision.kind, 'declareBlockers'); assert.equal(s.decision.player, 1, 'prima il difensore dopo il giocatore attivo (APNAP)');
  assert.equal(R.act(s, 1, { type: 'declareBlockers', blocks: { [b1]: a2 } }).ok, false, 'non può bloccare chi attacca un altro');
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: {} }).ok);
  assert.equal(s.decision?.player, 2);
  assert.ok(R.act(s, 2, { type: 'declareBlockers', blocks: { [b2]: a2 } }).ok);
  while (s.step !== 'combat_end' && s.step !== 'main2') R.act(s, s.priority, { type: 'pass' });
  assert.equal(s.players[1].life, 38, 'il danno va al giocatore attaccato');
  assert.equal(s.players[2].life, 40);
  void b1;
});
t('multigiocatore: chi perde lascia la partita con i suoi oggetti, la partita continua e il suo turno si salta (800.4a, 800.4k)', () => {
  const s = game4(3); keepAll(s); advance(s, 0, 'main1');
  const mine = toBattlefield(s, 1, 'Grizzly Bears');
  const stolen = toBattlefield(s, 2, 'Grizzly Bears');
  s.objects[stolen].controller = 1; s.objects[stolen].stolen = true; // controllo preso con un effetto
  const lent = toBattlefield(s, 1, 'Grizzly Bears'); s.objects[lent].controller = 0; // controllato da un altro
  s.players[1].life = 0; R.sba(s);
  assert.ok(s.players[1].lost); assert.equal(s.winner, null, 'la partita continua');
  assert.equal(s.objects[mine].zone, 'gone'); assert.equal(s.objects[lent].zone, 'gone', 'i suoi oggetti lasciano la partita anche se controllati da altri');
  assert.equal(s.objects[stolen].controller, 2, 'l\'effetto di controllo finisce');
  assert.equal(s.players[1].hand.length, 0);
  advance(s, 2, 'main1'); assert.equal(s.turn, 2, 'dopo il giocatore 0 tocca al 2');
  s.players[0].life = 0; R.sba(s);
  assert.equal(s.winner, 2);
});
t('multigiocatore: "each opponent" colpisce tutti gli avversari in partita', () => {
  const s = game4(4); keepAll(s); advance(s, 0, 'main1');
  R.applyEffects(s, [{ op: 'loseLife', n: 2, each: true }], [], 0, null, 0, {});
  assert.deepEqual(s.players.map((p) => p.life), [40, 38, 38, 38]);
  s.players[3].lost = true; R.sba(s);
  R.applyEffects(s, [{ op: 'damageEach', n: 1, who: 'opponent' }], [], 0, null, 0, {});
  assert.deepEqual(s.players.map((p) => p.life), [40, 37, 37, 38]);
});
t('multigiocatore: dopo un abbandono il giro di priorità ricomincia e nessuno viene saltato', () => {
  const s = game4(3); keepAll(s); advance(s, 0, 'main1');
  assert.ok(R.act(s, 0, { type: 'pass' }).ok); assert.equal(s.priority, 1);
  assert.ok(R.act(s, 0, { type: 'concede' }).ok);
  assert.ok(s.players[0].lost); assert.equal(s.winner, null);
  assert.ok(R.act(s, 1, { type: 'pass' }).ok);
  assert.equal(s.priority, 2, 'anche il giocatore 2 riceve la priorità');
  assert.equal(R.act(s, 0, { type: 'manual', op: 'life', n: 5 }).ok, false, 'chi ha lasciato la partita non agisce più');
});
// ---------- blocchi "by a creature", mana con effetto in più, Ascesa, lancio dal cimitero (Ripercorrere, Rilancio, Fuga)
// testi Oracle letti su Scryfall: Evil Eye of Urborg, Grove of the Burnwillows, Snubhorn Sentry, Skymarcher Aspirant; Raven's Crime su mtg.wtf
addCard({ n: 'Evil Eye of Urborg', mc: '{4}{B}', mv: 5, tl: 'Creature — Eye', ot: 'Non-Eye creatures you control can\'t attack.\nWhenever Evil Eye of Urborg becomes blocked by a creature, destroy that creature.', p: '6', t: '3', c: ['B'] });
addCard({ n: 'Slagwurm Test', mc: '{5}{G}{G}', mv: 7, tl: 'Creature — Wurm', ot: 'Whenever this creature blocks or becomes blocked by a creature, destroy that creature.', p: '7', t: '7', c: ['G'] });
addCard({ n: 'Grove of the Burnwillows', mc: '', mv: 0, tl: 'Land', ot: '{T}: Add {C}.\n{T}: Add {R} or {G}. Each opponent gains 1 life.' });
addCard({ n: 'Snubhorn Sentry', mc: '{W}', mv: 1, tl: 'Creature — Dinosaur', ot: 'Ascend (If you control ten or more permanents, you get the city\'s blessing for the rest of the game.)\nSnubhorn Sentry gets +3/+0 as long as you have the city\'s blessing.', p: '0', t: '3', c: ['W'] });
addCard({ n: 'Skymarcher Aspirant', mc: '{W}', mv: 1, tl: 'Creature — Human Soldier', ot: 'Ascend (If you control ten or more permanents, you get the city\'s blessing for the rest of the game.)\nSkymarcher Aspirant has flying as long as you have the city\'s blessing.', p: '2', t: '1', c: ['W'] });
addCard({ n: 'Raven\'s Crime', mc: '{B}', mv: 1, tl: 'Sorcery', ot: 'Target player discards a card.\nRetrace (You may cast this card from your graveyard by discarding a land card in addition to paying its other costs.)', c: ['B'] });
addCard({ n: 'Insight Test', mc: '{3}{U}', mv: 4, tl: 'Instant', ot: 'Draw two cards.\nJump-start (You may cast this card from your graveyard by discarding a card in addition to paying its other costs. Then exile this card.)', c: ['U'] });
addCard({ n: 'Charger Test', mc: '{2}{B}', mv: 3, tl: 'Creature — Nightmare Horse', ot: 'Escape—{4}{B}, Exile three other cards from your graveyard. (You may cast this card from your graveyard for its escape cost.)\nThis creature escapes with two +1/+1 counters on it.', p: '3', t: '3', c: ['B'] });
t('"becomes blocked by a creature": un innesco per ogni bloccante, "that creature" è il bloccante (509.3d)', () => {
  const s = game({ [id('Swamp')]: 30, [id('Evil Eye of Urborg')]: 1 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  const eye = toBattlefield(s, 0, 'Evil Eye of Urborg');
  const b1 = toBattlefield(s, 1, 'Grizzly Bears'), b2 = toBattlefield(s, 1, 'Grizzly Bears');
  s.combat = { attackers: [eye], blocks: {}, targets: { [eye]: { player: 1 } }, firstDone: false };
  s.objects[eye].attacking = true;
  s.decision = { kind: 'declareBlockers', player: 1 };
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: { [b1]: eye, [b2]: eye } }).ok);
  assert.equal(s.stack.filter((it) => it.cid === id('Evil Eye of Urborg')).length, 2, 'due bloccanti, due inneschi');
  resolveStack(s);
  assert.equal(s.objects[b1].zone, 'graveyard'); assert.equal(s.objects[b2].zone, 'graveyard');
  assert.equal(s.objects[eye].zone, 'battlefield');
});
t('"blocks or becomes blocked by a creature": anche quando blocca, distrugge l\'attaccante (ruling di Engulfing Slagwurm)', () => {
  const s = game({ [id('Plains')]: 29, [id('Grizzly Bears')]: 1 }, { [id('Forest')]: 29, [id('Slagwurm Test')]: 1 });
  keepBoth(s); advance(s, 0, 'main1');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const wurm = toBattlefield(s, 1, 'Slagwurm Test');
  assert.equal(compileCard(C('Slagwurm Test')).level, 'full');
  s.combat = { attackers: [bear], blocks: {}, targets: { [bear]: { player: 1 } }, firstDone: false };
  s.objects[bear].attacking = true;
  s.decision = { kind: 'declareBlockers', player: 1 };
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: { [wurm]: bear } }).ok);
  resolveStack(s);
  assert.equal(s.objects[bear].zone, 'graveyard');
  assert.equal(s.objects[wurm].zone, 'battlefield', 'non distrugge se stesso');
});
t('abilità di mana con effetto in più: Grove of the Burnwillows fa guadagnare 1 punto vita a ogni avversario (605.3b)', () => {
  assert.deepEqual(compileCard(C('Grove of the Burnwillows')).mana, [{ produce: ['C'] }, { choice: ['R', 'G'], oppGain: 1 }]);
  const s = game({ [id('Mountain')]: 30, [id('Grove of the Burnwillows')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const g = toBattlefield(s, 0, 'Grove of the Burnwillows');
  assert.ok(R.act(s, 0, { type: 'tapMana', iid: g, color: 'C' }).ok);
  assert.equal(s.players[1].life, 20, '{C}: nessun effetto in più');
  s.objects[g].tapped = false; s.players[0].pool.C = 0;
  assert.ok(R.act(s, 0, { type: 'tapMana', iid: g, color: 'G' }).ok);
  assert.equal(s.players[0].pool.G, 1); assert.equal(s.players[1].life, 21);
  // pagando un costo: le altre fonti vengono prima, e se serve la Grove l'avversario guadagna vita
  s.players[0].pool.G = 0; s.objects[g].tapped = false;
  const plan = R.planPayment(s, 0, '{G}');
  assert.ok(plan); R.pay(s, 0, plan);
  assert.equal(s.players[1].life, 22);
});
t('Ascesa (702.131b): la benedizione arriva con il decimo permanente e resta per sempre', () => {
  const s = game({ [id('Plains')]: 30, [id('Snubhorn Sentry')]: 1, [id('Skymarcher Aspirant')]: 1 }, { [id('Swamp')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const sn = toBattlefield(s, 0, 'Snubhorn Sentry');
  const sk = toBattlefield(s, 0, 'Skymarcher Aspirant');
  const lands = Array.from({ length: 7 }, () => toBattlefield(s, 0, 'Plains'));
  R.sba(s);
  assert.ok(!s.players[0].blessing); assert.equal(R.power(s, sn), 0); assert.ok(!R.kw(s, sk, 'flying'));
  toBattlefield(s, 0, 'Plains'); R.sba(s); // decimo permanente
  assert.ok(s.players[0].blessing); assert.equal(R.power(s, sn), 3); assert.ok(R.kw(s, sk, 'flying'));
  for (const l of lands) R.move(s, l, 'graveyard');
  R.sba(s);
  assert.ok(s.players[0].blessing, 'per il resto della partita'); assert.equal(R.power(s, sn), 3);
  assert.ok(!s.players[1].blessing);
});
t('Ripercorrere (702.81a): dal cimitero scartando una carta terra, poi torna nel cimitero', () => {
  const s = game({ [id('Swamp')]: 29, [id('Raven\'s Crime')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Swamp');
  const rc = toHand(s, 0, 'Raven\'s Crime'); R.move(s, rc, 'graveyard');
  assert.ok(R.legal(s, 0).some((a) => a.type === 'cast' && a.iid === rc));
  const land = s.players[0].hand.find((i) => R.is(s, i, 'Land'));
  assert.equal(R.act(s, 0, { type: 'cast', iid: rc, targets: [{ player: 1 }] }).why, 'choose_discard');
  const before = s.players[1].hand.length;
  assert.ok(R.act(s, 0, { type: 'cast', iid: rc, targets: [{ player: 1 }], discard: [land] }).ok);
  assert.equal(s.objects[land].zone, 'graveyard');
  resolveStack(s);
  if (s.decision?.kind === 'discardEffect') R.act(s, 1, botAction(R, s, 1));
  assert.equal(s.players[1].hand.length, before - 1);
  assert.equal(s.objects[rc].zone, 'graveyard', 'Ripercorrere non esilia');
  // senza carte terra in mano non si può
  for (const i of [...s.players[0].hand]) if (R.is(s, i, 'Land')) R.move(s, i, 'graveyard');
  assert.ok(!R.castable(s, 0, rc));
});
t('Rilancio (702.133a): dal cimitero scartando una carta, poi in esilio', () => {
  const s = game({ [id('Island')]: 29, [id('Insight Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Island');
  const it = toHand(s, 0, 'Insight Test'); R.move(s, it, 'graveyard');
  const disc = s.players[0].hand[0];
  const n0 = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'cast', iid: it, targets: [], discard: [disc] }).ok);
  resolveStack(s);
  assert.equal(s.players[0].hand.length, n0 - 1 + 2);
  assert.equal(s.objects[it].zone, 'exile');
});
t('Fuga (702.138a/c): costo alternativo dal cimitero, esilia altre carte, entra con i segnalini solo se fuggita', () => {
  const s = game({ [id('Swamp')]: 29, [id('Charger Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 5; k++) toBattlefield(s, 0, 'Swamp');
  const ch = toHand(s, 0, 'Charger Test'); R.move(s, ch, 'graveyard');
  assert.ok(!R.castable(s, 0, ch), 'servono tre altre carte nel cimitero');
  const others = s.players[0].library.slice(0, 3);
  for (const i of others) R.move(s, i, 'graveyard');
  assert.ok(R.castable(s, 0, ch));
  assert.equal(R.act(s, 0, { type: 'cast', iid: ch, targets: [] }).why, 'choose_escape');
  assert.ok(R.act(s, 0, { type: 'cast', iid: ch, targets: [], escapeExile: others }).ok);
  assert.ok(others.every((i) => s.objects[i].zone === 'exile'));
  assert.equal(s.battlefield.filter((i) => s.objects[i].controller === 0 && R.is(s, i, 'Land') && !s.objects[i].tapped).length, 0, 'pagato {4}{B}');
  resolveStack(s);
  assert.equal(s.objects[ch].zone, 'battlefield'); assert.equal(R.power(s, ch), 5);
  // dalla mano: niente segnalini
  const s2 = game({ [id('Swamp')]: 29, [id('Charger Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 0, 'main1');
  for (let k = 0; k < 3; k++) toBattlefield(s2, 0, 'Swamp');
  const c2 = toHand(s2, 0, 'Charger Test');
  assert.ok(R.act(s2, 0, { type: 'cast', iid: c2, targets: [] }).ok);
  resolveStack(s2);
  assert.equal(R.power(s2, c2), 3);
});

// ---------- esplorare, velocità, "mana value N or greater", prima carta visibile
// testi Oracle letti su Scryfall: Merfolk Branchwalker (xln/197), Stormkeld Prowler (woe/71), Bolas's Citadel (war/79)
addCard({ n: 'Merfolk Branchwalker', mc: '{1}{G}', mv: 2, tl: 'Creature — Merfolk Scout', ot: 'When this creature enters, it explores. (Reveal the top card of your library. Put that card into your hand if it\'s a land. Otherwise, put a +1/+1 counter on this creature, then put the card back or put it into your graveyard.)', p: '2', t: '1', c: ['G'] });
addCard({ n: 'Explorer Watch Test', mc: '{1}{G}', mv: 2, tl: 'Creature — Elemental', ot: 'Whenever a creature you control explores, put a +1/+1 counter on this creature and you gain 3 life.', p: '1', t: '3', c: ['G'] });
addCard({ n: 'Stormkeld Prowler', mc: '{1}{U}', mv: 2, tl: 'Creature — Human Rogue', ot: 'Whenever you cast a spell with mana value 5 or greater, put two +1/+1 counters on Stormkeld Prowler.', p: '2', t: '1', c: ['U'] });
addCard({ n: 'Big Test Spell', mc: '{X}{U}', mv: 1, tl: 'Sorcery', ot: 'Draw a card.', c: ['U'] });
addCard({ n: 'Bolas\'s Citadel', mc: '{3}{B}{B}{B}', mv: 6, tl: 'Legendary Artifact', ot: 'You may look at the top card of your library any time.\nYou may play lands and cast spells from the top of your library.\nIf you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.\n{T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.', c: ['B'] });
addCard({ n: 'Speed Racer Test', mc: '{1}{R}', mv: 2, tl: 'Creature — Goblin', ot: 'Start your engines! (If you have no speed, it starts at 1. It increases once on each of your turns when an opponent loses life. Max speed is 4.)\nMax speed — {T}: You gain 2 life.\nMax speed — At the beginning of your upkeep, draw a card.', p: '2', t: '2', c: ['R'] });
t('Esplorare (701.44a): terra in mano; altrimenti segnalino +1/+1 e scelta cimitero/cima; grimorio vuoto = segnalino', () => {
  const lib = (s, pid, top) => { const L = s.players[pid].library; L.splice(L.indexOf(top), 1); L.unshift(top); };
  const s = game({ [id('Forest')]: 27, [id('Merfolk Branchwalker')]: 1, [id('Explorer Watch Test')]: 1, [id('Stormkeld Prowler')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Forest'); toBattlefield(s, 0, 'Forest');
  const watch = toBattlefield(s, 0, 'Explorer Watch Test');
  const mb = toHand(s, 0, 'Merfolk Branchwalker');
  // in cima una carta non terra del grimorio
  const nonland = s.players[0].library.find((i) => !R.is(s, i, 'Land'));
  const life0 = s.players[0].life;
  if (nonland) lib(s, 0, nonland);
  assert.ok(R.act(s, 0, { type: 'cast', iid: mb, targets: [] }).ok);
  resolveStack(s); passBoth(s);
  if (nonland) {
    assert.equal(s.decision?.kind, 'scry'); assert.equal(s.decision.op, 'explore');
    assert.equal(s.objects[mb].counters, 1, 'segnalino prima della scelta');
    assert.ok(R.view(s, 1).objects[nonland].cid, 'la carta rivelata è pubblica');
    assert.ok(R.act(s, 0, { type: 'scry', away: [nonland] }).ok);
    assert.equal(s.objects[nonland].zone, 'graveyard');
  }
  resolveStack(s);
  assert.equal(s.objects[watch].counters, 1, 'Whenever a creature you control explores');
  assert.equal(s.players[0].life, life0 + 3);
  // terra in cima: va in mano, niente segnalino
  const s2 = game({ [id('Forest')]: 29, [id('Merfolk Branchwalker')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 0, 'main1');
  toBattlefield(s2, 0, 'Forest'); toBattlefield(s2, 0, 'Forest');
  const mb2 = toHand(s2, 0, 'Merfolk Branchwalker');
  const topLand = s2.players[0].library[0];
  assert.ok(R.act(s2, 0, { type: 'cast', iid: mb2, targets: [] }).ok);
  resolveStack(s2); passBoth(s2); resolveStack(s2);
  assert.equal(s2.objects[topLand].zone, 'hand'); assert.equal(s2.objects[mb2].counters, 0);
  // grimorio vuoto: il segnalino arriva comunque (ruling di Merfolk Branchwalker)
  const s3 = game({ [id('Forest')]: 29, [id('Merfolk Branchwalker')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s3); advance(s3, 0, 'main1');
  toBattlefield(s3, 0, 'Forest'); toBattlefield(s3, 0, 'Forest');
  const mb3 = toHand(s3, 0, 'Merfolk Branchwalker');
  for (const i of [...s3.players[0].library]) R.move(s3, i, 'exile');
  assert.ok(R.act(s3, 0, { type: 'cast', iid: mb3, targets: [] }).ok);
  resolveStack(s3); passBoth(s3); resolveStack(s3);
  assert.equal(s3.objects[mb3].counters, 1);
});
t('"spell with mana value 5 or greater": con {X} conta il valore scelto', () => {
  const s = game({ [id('Island')]: 28, [id('Stormkeld Prowler')]: 1, [id('Big Test Spell')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 6; k++) toBattlefield(s, 0, 'Island');
  const pr = toBattlefield(s, 0, 'Stormkeld Prowler');
  const sp = toHand(s, 0, 'Big Test Spell');
  assert.ok(R.act(s, 0, { type: 'cast', iid: sp, targets: [], x: 4 }).ok);
  assert.equal(s.stack.length, 2, 'X=4 → valore di mana 5: si innesca');
  resolveStack(s);
  assert.equal(s.objects[pr].counters, 2);
  const s2 = game({ [id('Island')]: 28, [id('Stormkeld Prowler')]: 1, [id('Big Test Spell')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 0, 'main1');
  for (let k = 0; k < 6; k++) toBattlefield(s2, 0, 'Island');
  toBattlefield(s2, 0, 'Stormkeld Prowler');
  assert.ok(R.act(s2, 0, { type: 'cast', iid: toHand(s2, 0, 'Big Test Spell'), targets: [], x: 3 }).ok);
  assert.equal(s2.stack.length, 1, 'X=3 → valore di mana 4: niente');
});
t('Velocità (702.179) e "Max speed" (702.178a)', () => {
  const c = compileCard(C('Speed Racer Test'));
  assert.ok(c.startEngines && c.hasMaxSpeed); assert.equal(c.level, 'full');
  const s = game({ [id('Mountain')]: 29, [id('Speed Racer Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  assert.equal(s.players[0].speed, undefined, 'nessuna velocità all\'inizio (702.179b)');
  const rc = toBattlefield(s, 0, 'Speed Racer Test');
  R.sba(s);
  assert.equal(s.players[0].speed, 1, 'azione di stato (702.179a)');
  assert.equal(R.info(s, rc).triggers.length, 0, 'innesco di velocità massima spento');
  assert.ok(!R.canActivate(s, 0, rc, 0), 'abilità di velocità massima non attivabile');
  // un avversario perde vita nel mio turno: +1, una sola volta per turno
  R.loseLife(s, 1, 2); R.sba(s); resolveStack(s);
  assert.equal(s.players[0].speed, 2);
  R.loseLife(s, 1, 1); R.sba(s); resolveStack(s);
  assert.equal(s.players[0].speed, 2, 'solo una volta per turno');
  // vita persa da me stesso: niente
  s.players[0].speedTrig = null; R.loseLife(s, 0, 1); R.sba(s); resolveStack(s);
  assert.equal(s.players[0].speed, 2);
  // velocità massima: abilità accese, la velocità resta anche senza il permanente
  s.players[0].speed = 4;
  assert.equal(R.info(s, rc).triggers.length, 1);
  assert.ok(R.canActivate(s, 0, rc, 0));
  R.move(s, rc, 'graveyard'); R.sba(s);
  assert.equal(s.players[0].speed, 4);
  // nel turno dell'avversario la sua perdita di vita non fa salire la mia velocità (non ne ha: niente innesco per lui)
  const s2 = game({ [id('Mountain')]: 29, [id('Speed Racer Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 1, 'main1');
  toBattlefield(s2, 0, 'Speed Racer Test'); R.sba(s2);
  R.loseLife(s2, 1, 3); R.sba(s2);
  assert.equal(s2.trigQueue.length + s2.stack.length, 0); assert.equal(s2.players[0].speed, 1);
});
t('"You may look at the top card of your library any time": solo chi controlla Bolas\'s Citadel la vede', () => {
  const s = game({ [id('Swamp')]: 29, [id('Bolas\'s Citadel')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const cit = toHand(s, 0, 'Bolas\'s Citadel');
  const top = s.players[0].library[0];
  assert.ok(R.view(s, 0).objects[top].hidden, 'senza Citadel è nascosta');
  R.move(s, cit, 'battlefield'); s.objects[cit].controller = 0;
  assert.ok(!R.view(s, 0).objects[top].hidden);
  assert.ok(R.view(s, 1).objects[top].hidden, 'l\'avversario non la vede');
  assert.equal(compileCard(C('Bolas\'s Citadel')).level, 'partial');
});
t('506.4: una pedina attaccante che lascia il campo viene rimossa dal combattimento (niente errori ai bloccanti)', () => {
  const s = game({ [id('Forest')]: 30 }, { [id('Forest')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 1, 'Grizzly Bears');
  R.applyEffects(s, [{ op: 'token', n: 1, p: 1, t: 1, colors: ['G'], subtypes: 'Elf', kws: [], artifact: false, tapped: false }], [], 0, null, 0, {});
  const tok = s.battlefield.find((i) => s.objects[i].token); s.objects[tok].sick = false;
  let k = 0; while (s.decision?.kind !== 'declareAttackers' && k++ < 10) R.act(s, s.priority, { type: 'pass' });
  assert.equal(s.decision?.kind, 'declareAttackers');
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [tok], targets: { [tok]: { player: 1 } } }).ok);
  R.move(s, tok, 'graveyard');
  assert.ok(!s.combat.attackers.includes(tok));
  let g = 0; while (s.step !== 'main2' && g++ < 50) { const pid = s.decision ? s.decision.player : s.priority; R.act(s, pid, botAction(R, s, pid) || { type: 'pass' }); }
  assert.equal(s.step, 'main2');
});
t('sonorizzazione: dalle differenze del tavolo il suono di ogni azione', () => {
  const s = game({ [id('Forest')]: 26, [id('Grizzly Bears')]: 2, [id('Lightning Bolt')]: 2 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  let a = snapTable(R, R.view(s, 0));
  // terra giocata
  const f = s.players[0].hand.find((i) => R.is(s, i, 'Land')) || toHand(s, 0, 'Forest');
  assert.ok(R.act(s, 0, { type: 'playLand', iid: f }).ok);
  let b = snapTable(R, R.view(s, 0));
  assert.ok(tableSounds(a, b, s.log, 0).includes('land'));
  // creatura distrutta, esiliata, tornata in mano
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  for (const [zone, kind] of [['graveyard', 'destroy'], ['exile', 'exile']]) {
    a = snapTable(R, R.view(s, 0)); R.move(s, bear, zone); b = snapTable(R, R.view(s, 0));
    assert.ok(tableSounds(a, b, s.log, 0).includes(kind), kind);
    R.move(s, bear, 'battlefield');
  }
  a = snapTable(R, R.view(s, 0)); R.move(s, bear, 'hand'); b = snapTable(R, R.view(s, 0));
  assert.ok(tableSounds(a, b, s.log, 0).includes('bounce'));
  // mescolare il grimorio
  a = snapTable(R, R.view(s, 0)); s.players[0].library.reverse(); b = snapTable(R, R.view(s, 0));
  assert.ok(tableSounds(a, b, s.log, 0).includes('shuffle'));
  // pescare e perdere vita
  a = snapTable(R, R.view(s, 0)); R.draw(s, 0, 1); R.loseLife(s, 1, 3); b = snapTable(R, R.view(s, 0));
  const k = tableSounds(a, b, s.log, 0);
  assert.ok(k.includes('draw') && k.includes('hit'));
});

// ---------- Aure (303.4)
addCard({ n: 'Bless Test', mc: '{W}', mv: 1, tl: 'Enchantment — Aura', ot: 'Enchant creature\nEnchanted creature gets +2/+2 and has flying.', c: ['W'] });
addCard({ n: 'Jail Test', mc: '{1}{W}', mv: 2, tl: 'Enchantment — Aura', ot: 'Enchant creature you don\'t control\nEnchanted creature can\'t attack or block.', c: ['W'] });
addCard({ n: 'Forest Aura Test', mc: '{G}', mv: 1, tl: 'Enchantment — Aura', ot: 'Enchant Forest\nEnchanted Forest has "{T}: Add {G}{G}."', c: ['G'] });
addCard({ n: 'Curse Test', mc: '{2}{W}', mv: 3, tl: 'Enchantment — Aura Curse', ot: 'Enchant player\nAt the beginning of enchanted player\'s upkeep, that player loses 1 life.', c: ['W'] });
addCard({ n: 'Hexproof Bear Test', mc: '{1}{G}', mv: 2, tl: 'Creature — Bear', ot: 'Hexproof', p: '2', t: '2', c: ['G'] });
t('Aure: "Enchant creature you don\'t control", sottotipi e "Enchant player" restano sul campo', () => {
  assert.deepEqual(compileCard(C('Jail Test')).aura.theirs, true);
  assert.deepEqual(compileCard(C('Forest Aura Test')).aura.subtypes, ['Forest']);
  assert.ok(compileCard(C('Curse Test')).auraManual);
  const s = game({ [id('Plains')]: 26, [id('Jail Test')]: 2, [id('Curse Test')]: 2 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 5; k++) toBattlefield(s, 0, 'Plains');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  const jail = toHand(s, 0, 'Jail Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: jail, targets: [{ iid: bear }] }).ok);
  resolveStack(s);
  assert.equal(s.objects[jail].zone, 'battlefield'); assert.equal(s.objects[jail].attachedTo, bear);
  // Aura che il motore non sa attaccare (Enchant player): resta sul campo, si gestisce a mano
  for (const i of s.battlefield.filter((x) => R.is(s, x, 'Land'))) s.objects[i].tapped = false;
  const curse = toHand(s, 0, 'Curse Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: curse, targets: [] }).ok);
  resolveStack(s); R.sba(s);
  assert.equal(s.objects[curse].zone, 'battlefield');
});
t('Aura messa sul campo senza lancio (303.4f/g): si sceglie cosa incantare, hexproof non conta; senza scelte resta dov\'era', () => {
  const s = game({ [id('Plains')]: 27, [id('Bless Test')]: 3 }, { [id('Forest')]: 28, [id('Hexproof Bear Test')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  // nessuna creatura: resta nel cimitero
  const a1 = toHand(s, 0, 'Bless Test'); R.move(s, a1, 'graveyard');
  R.move(s, a1, 'battlefield'); R.enter(s, a1, 0); R.sba(s);
  assert.equal(s.objects[a1].zone, 'graveyard'); assert.ok(s.players[0].graveyard.includes(a1));
  // creatura avversaria con hexproof: si può scegliere (non è un bersaglio)
  const hb = toBattlefield(s, 1, 'Hexproof Bear Test');
  R.move(s, a1, 'battlefield'); R.enter(s, a1, 0); R.sba(s);
  assert.equal(s.decision?.kind, 'auraAttach'); assert.deepEqual(s.decision.options, [hb]);
  assert.equal(s.objects[a1].zone, 'battlefield', 'non va al cimitero mentre si sceglie');
  assert.ok(R.act(s, 0, { type: 'auraAttach', target: hb }).ok);
  R.sba(s);
  assert.equal(s.objects[a1].attachedTo, hb); assert.equal(R.power(s, hb), 4);
});
t('bot: un\'Aura dannosa va su una creatura avversaria', () => {
  const s = game({ [id('Plains')]: 26, [id('Jail Test')]: 2, [id('Bless Test')]: 2 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 5; k++) toBattlefield(s, 0, 'Plains');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  s.players[0].hand = s.players[0].hand.filter((i) => s.objects[i].cid === id('Jail Test') || R.is(s, i, 'Land'));
  if (!s.players[0].hand.some((i) => s.objects[i].cid === id('Jail Test'))) toHand(s, 0, 'Jail Test');
  const a = botAction(R, s, 0);
  if (a?.type === 'cast' && s.objects[a.iid].cid === id('Jail Test')) assert.deepEqual(a.targets, [{ iid: bear }]);
});

// testo Oracle letto su Scryfall (fdn/335)
addCard({ n: 'Ghalta, Primal Hunger', mc: '{10}{G}{G}', mv: 12, tl: 'Legendary Creature — Elder Dinosaur', ot: 'This spell costs {X} less to cast, where X is the total power of creatures you control.\nTrample (This creature can deal excess combat damage to the player or planeswalker it\'s attacking.)', p: '12', t: '12', c: ['G'] });
t('Ghalta: costa {X} in meno, X = forza totale delle tue creature (mai sotto {G}{G})', () => {
  assert.equal(compileCard(C('Ghalta, Primal Hunger')).level, 'full');
  const s = game({ [id('Forest')]: 24, [id('Grizzly Bears')]: 4, [id('Ghalta, Primal Hunger')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const g = toHand(s, 0, 'Ghalta, Primal Hunger');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Forest');
  assert.equal(R.castCost(s, 0, g), 0);
  assert.ok(!R.castable(s, 0, g), 'senza creature costa {10}{G}{G}');
  const b1 = toBattlefield(s, 0, 'Grizzly Bears'); toBattlefield(s, 0, 'Grizzly Bears');
  assert.equal(R.castCost(s, 0, g), -4);
  s.objects[b1].mods.push({ p: 10, t: 0, eot: true });
  assert.equal(R.castCost(s, 0, g), -14);
  assert.ok(R.castable(s, 0, g), 'riduzione oltre il generico: resta {G}{G}');
  assert.ok(R.act(s, 0, { type: 'cast', iid: g, targets: [] }).ok);
  assert.equal(s.battlefield.filter((i) => R.is(s, i, 'Land') && !s.objects[i].tapped && s.objects[i].controller === 0).length, 0, 'pagato {G}{G}');
});

// testo Oracle letto su Scryfall (2xm/117)
addCard({ n: 'Blasphemous Act', mc: '{8}{R}', mv: 9, tl: 'Sorcery', ot: 'This spell costs {1} less to cast for each creature on the battlefield.\nBlasphemous Act deals 13 damage to each creature.', c: ['R'] });
addCard({ n: 'Remorse Test', mc: '{4}{B}', mv: 5, tl: 'Instant', ot: 'This spell costs {1} less to cast for each creature card in your graveyard.\nExile target creature.', c: ['B'] });
addCard({ n: 'Rebuke Test', mc: '{4}{W}', mv: 5, tl: 'Instant', ot: 'This spell costs {3} less to cast if it targets a tapped creature.\nDestroy target creature.', c: ['W'] });
addCard({ n: 'Domain Test', mc: '{6}{G}', mv: 7, tl: 'Creature — Elemental', ot: 'This spell costs {1} less to cast for each basic land type among lands you control.', p: '5', t: '5', c: ['G'] });
addCard({ n: 'Party Test', mc: '{6}{W}', mv: 7, tl: 'Sorcery', ot: 'This spell costs {1} less to cast for each creature in your party.\nDraw a card.', c: ['W'] });
addCard({ n: 'Gy Discount Test', mc: '{1}{U}', mv: 2, tl: 'Enchantment', ot: 'Spells you cast from your graveyard cost {1} less to cast.', c: ['U'] });
addCard({ n: 'Second Spell Test', mc: '{1}{U}', mv: 2, tl: 'Creature — Human Wizard', ot: 'The second spell you cast each turn costs {1} less to cast.', p: '1', t: '1', c: ['U'] });
addCard({ n: 'Cleric Test', mc: '{W}', mv: 1, tl: 'Creature — Human Cleric', ot: '', p: '1', t: '1', c: ['W'] });
addCard({ n: 'Shapeshifter Test', mc: '{W}', mv: 1, tl: 'Creature — Shapeshifter', ot: 'Changeling', p: '1', t: '1', c: ['W'] });
t('riduzioni di costo generali (601.2f): per ogni, se, bersaglio, zona, seconda magia, gruppo', () => {
  const s = game({ [id('Mountain')]: 14, [id('Forest')]: 4, [id('Blasphemous Act')]: 1, [id('Remorse Test')]: 1, [id('Rebuke Test')]: 1, [id('Domain Test')]: 1, [id('Party Test')]: 1, [id('Cleric Test')]: 2, [id('Shapeshifter Test')]: 2, [id('Grizzly Bears')]: 3 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  const ba = toHand(s, 0, 'Blasphemous Act');
  toBattlefield(s, 0, 'Grizzly Bears'); const ob = toBattlefield(s, 1, 'Grizzly Bears');
  assert.equal(R.castCost(s, 0, ba), -2, 'una per ogni creatura sul campo, di tutti i giocatori');
  const rm = toHand(s, 0, 'Remorse Test');
  for (let k = 0; k < 2; k++) { const b = toHand(s, 0, 'Grizzly Bears'); R.move(s, b, 'graveyard'); }
  assert.equal(R.castCost(s, 0, rm), -2, 'creature nel tuo cimitero');
  const rb = toHand(s, 0, 'Rebuke Test');
  assert.equal(R.castCost(s, 0, rb, [{ iid: ob }]), 0, 'bersaglio stappato: niente riduzione');
  s.objects[ob].tapped = true;
  assert.equal(R.castCost(s, 0, rb, [{ iid: ob }]), -3, 'bersaglio tappato');
  const dm = toHand(s, 0, 'Domain Test');
  toBattlefield(s, 0, 'Mountain'); toBattlefield(s, 0, 'Mountain'); toBattlefield(s, 0, 'Forest');
  assert.equal(R.castCost(s, 0, dm), -2, 'Montagna e Foresta: due tipi di terra base');
  const pt = toHand(s, 0, 'Party Test');
  toBattlefield(s, 0, 'Cleric Test'); toBattlefield(s, 0, 'Cleric Test');
  assert.equal(R.castCost(s, 0, pt), -1, 'due Chierici contano una volta sola (700.8)');
  toBattlefield(s, 0, 'Shapeshifter Test'); toBattlefield(s, 0, 'Shapeshifter Test');
  assert.equal(R.castCost(s, 0, pt), -3, 'i Mutaforma riempiono ruoli diversi, uno ciascuno');
});
t('riduzioni dei permanenti: magie dal cimitero, seconda magia del turno', () => {
  const s = game({ [id('Island')]: 26, [id('Gy Discount Test')]: 1, [id('Second Spell Test')]: 1, [id('Counterspell')]: 2 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Gy Discount Test');
  const cs = toHand(s, 0, 'Counterspell');
  assert.equal(R.castCost(s, 0, cs), 0, 'dalla mano: niente');
  R.move(s, cs, 'graveyard');
  assert.equal(R.castCost(s, 0, cs), -1, 'dal cimitero');
  const s2 = game({ [id('Island')]: 26, [id('Second Spell Test')]: 1, [id('Counterspell')]: 2 }, { [id('Plains')]: 30 });
  keepBoth(s2); advance(s2, 0, 'main1');
  toBattlefield(s2, 0, 'Second Spell Test');
  const c2 = toHand(s2, 0, 'Counterspell');
  assert.equal(R.castCost(s2, 0, c2), 0, 'prima magia');
  s2.players[0].castTurn = s2.turn; s2.players[0].castN = 1;
  assert.equal(R.castCost(s2, 0, c2), -1, 'seconda magia');
  s2.players[0].castN = 2;
  assert.equal(R.castCost(s2, 0, c2), 0, 'terza magia');
});

// ---------- meccaniche del 26/12/2026
// testi Oracle letti su Scryfall: Storm-Kiln Artist (cmm/260), Railway Brawler (otj/175), Razorgrass Ambush (mh3/238);
// Lumen-Class Frigate: testo e promemoria da mtg.wtf (eoe/321) e Card Kingdom
addCard({ n: 'Storm-Kiln Artist', mc: '{3}{R}', mv: 4, tl: 'Creature — Dwarf Shaman', ot: 'Storm-Kiln Artist gets +1/+0 for each artifact you control.\nMagecraft — Whenever you cast or copy an instant or sorcery spell, create a Treasure token.', p: '2', t: '2', c: ['R'] });
addCard({ n: 'Storm Test Spell', mc: '{R}', mv: 1, tl: 'Sorcery', ot: 'Storm (When you cast this spell, copy it for each spell cast before it this turn.)\nYou gain 1 life.', c: ['R'] });
addCard({ n: 'Railway Brawler', mc: '{3}{G}{G}', mv: 5, tl: 'Creature — Rhino Warrior', ot: 'Reach, trample\nWhenever another creature you control enters, put X +1/+1 counters on it, where X is its power.\nPlot {3}{G} (You may pay {3}{G} and exile this card from your hand. Cast it as a sorcery on a later turn without paying its mana cost. Plot only as a sorcery.)', p: '5', t: '5', c: ['G'] });
addCard({ n: 'Foretell Test', mc: '{2}{U}{U}', mv: 4, tl: 'Instant', ot: 'Draw two cards.\nForetell {U} (During your turn, you may pay {2} and exile this card from your hand face down. Cast it on a later turn for its foretell cost.)', c: ['U'] });
addCard({ n: 'Lumen-Class Frigate', mc: '{1}{W}', mv: 2, tl: 'Artifact — Spacecraft', ot: 'Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It\'s an artifact creature at 12+.)\n2+ | Other creatures you control get +1/+1.\n12+ | Flying, lifelink', p: '3', t: '5', c: ['W'] });
addCard({ n: 'Umbra Test', mc: '{1}{G}', mv: 2, tl: 'Enchantment — Aura', ot: 'Enchant creature\nEnchanted creature gets +1/+1.\nUmbra armor (If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura.)', c: ['G'] });
addCard({ n: 'Razorgrass Ambush', mc: '{1}{W}', mv: 2, tl: 'Instant', ot: 'Razorgrass Ambush deals 3 damage to target attacking or blocking creature.', c: ['W'] });
t('Magecraft: si innesca per la magia lanciata e per ogni copia della Tempesta (ruling di Storm-Kiln Artist)', () => {
  const s = game({ [id('Mountain')]: 26, [id('Storm-Kiln Artist')]: 1, [id('Storm Test Spell')]: 3 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Storm-Kiln Artist');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Mountain');
  const treasures = () => s.battlefield.filter((i) => s.objects[i].token?.n === 'Treasure').length;
  const a = toHand(s, 0, 'Storm Test Spell');
  assert.ok(R.act(s, 0, { type: 'cast', iid: a, targets: [] }).ok);
  while (s.stack.length) passBoth(s);
  assert.equal(treasures(), 1, 'prima magia: nessuna copia');
  const b = toHand(s, 0, 'Storm Test Spell');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [] }).ok);
  while (s.stack.length) passBoth(s);
  assert.equal(treasures(), 3, 'seconda magia: un Tesoro per il lancio e uno per la copia');
});
t('bersaglio "attacking or blocking creature"', () => {
  const sp = compileCard(C('Razorgrass Ambush')).spell[0];
  assert.equal(sp.op, 'damage'); assert.equal(sp.target.combat, true);
  const s = game({ [id('Plains')]: 28, [id('Razorgrass Ambush')]: 1 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  assert.equal(R.validTarget(s, sp.target, { iid: bear }, 0, null), false, 'non in combattimento');
  s.objects[bear].attacking = true;
  assert.equal(R.validTarget(s, sp.target, { iid: bear }, 0, null), true);
});
t('Complotto (702.170): esilio dalla mano, poi lancio gratis in un turno successivo come stregoneria', () => {
  const s = game({ [id('Forest')]: 28, [id('Railway Brawler')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Forest');
  const rb = toHand(s, 0, 'Railway Brawler');
  assert.ok(R.legal(s, 0).some((a) => a.type === 'plot' && a.iid === rb));
  assert.ok(R.act(s, 0, { type: 'plot', iid: rb }).ok);
  assert.equal(s.objects[rb].zone, 'exile');
  assert.equal(s.stack.length, 0, 'azione speciale: niente pila');
  assert.ok(!R.castable(s, 0, rb), 'non nello stesso turno');
  advance(s, 0, 'upkeep'); advance(s, 0, 'main1');
  for (const i of s.battlefield) if (s.objects[i].controller === 0) s.objects[i].tapped = true; // nessun mana disponibile
  assert.ok(R.castable(s, 0, rb), 'gratis in un turno successivo');
  assert.ok(R.act(s, 0, { type: 'cast', iid: rb, targets: [] }).ok);
  passBoth(s);
  assert.equal(s.objects[rb].zone, 'battlefield');
});
t('Presagio (702.143): {2} nel proprio turno, poi il costo di presagio in un turno successivo (anche dell\'avversario per un istantaneo)', () => {
  const s = game({ [id('Island')]: 28, [id('Foretell Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Island');
  const ft = toHand(s, 0, 'Foretell Test');
  assert.ok(R.act(s, 0, { type: 'foretell', iid: ft }).ok);
  assert.equal(s.objects[ft].zone, 'exile');
  assert.ok(!s.log.some((e) => e.type === 'foretell' && e.cid), 'a faccia in giù: il registro non dice quale carta');
  assert.ok(!R.castable(s, 0, ft), 'non nello stesso turno');
  advance(s, 1, 'upkeep');
  for (const i of s.battlefield) if (s.objects[i].controller === 0) s.objects[i].tapped = false;
  assert.equal(R.manaCostOf(s, 0, ft), '{U}');
  s.priority = 0;
  assert.ok(R.castable(s, 0, ft), 'istantaneo nel turno dell\'avversario per {U}');
});
t('Stazione (702.184, 722): segnalini carica pari alla forza, abilità dalle soglie, creatura dalla soglia del promemoria', () => {
  const s = game({ [id('Plains')]: 26, [id('Lumen-Class Frigate')]: 1, [id('Grizzly Bears')]: 3 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const fr = toBattlefield(s, 0, 'Lumen-Class Frigate');
  const b1 = toBattlefield(s, 0, 'Grizzly Bears', { sick: true });
  const b2 = toBattlefield(s, 0, 'Grizzly Bears');
  assert.equal(R.is(s, fr, 'Creature'), false);
  assert.equal(R.power(s, b2), 2, 'sotto 2 segnalini: niente +1/+1');
  const idx = R.info(s, fr).abilities.findIndex((a) => a.station);
  assert.ok(R.act(s, 0, { type: 'activate', iid: fr, idx, tapCreature: b1, targets: [] }).ok, 'anche una creatura appena arrivata');
  passBoth(s);
  assert.equal(s.objects[fr].named.charge, 2);
  assert.equal(R.power(s, b2), 3, 'da 2 segnalini: le altre creature +1/+1');
  s.objects[fr].named.charge = 12;
  assert.equal(R.is(s, fr, 'Creature'), true, '12+: creatura');
  assert.ok(R.kw(s, fr, 'flying') && R.kw(s, fr, 'lifelink'));
  assert.equal(R.power(s, fr), 3);
  const bot = botAction(R, s, 0);
  assert.ok(!(bot.type === 'activate' && bot.iid === fr), 'il bot non carica oltre l\'ultima soglia');
});
t('Armatura d\'ombra (702.89a): al posto della creatura si distrugge l\'Aura e si toglie il danno', () => {
  const s = game({ [id('Forest')]: 28, [id('Umbra Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const au = toBattlefield(s, 0, 'Umbra Test'); s.objects[au].attachedTo = bear;
  s.objects[bear].damage = 5;
  R.sba(s);
  assert.equal(s.objects[bear].zone, 'battlefield');
  assert.equal(s.objects[bear].damage, 0);
  assert.equal(s.objects[au].zone, 'graveyard');
  s.objects[bear].damage = 5; R.sba(s);
  assert.equal(s.objects[bear].zone, 'graveyard', 'senza Aura muore');
});

// ---------- seconda parte del 26/12/2026 (carte di prova "Test": testi scritti seguendo le regole citate)
addCard({ n: 'Ninja Test', mc: '{3}{U}', mv: 4, tl: 'Creature — Human Ninja', ot: 'Ninjutsu {1}{U} ({1}{U}, Return an unblocked attacker you control to hand: Put this card onto the battlefield from your hand tapped and attacking.)\nWhenever this creature attacks, draw a card.', p: '3', t: '3', c: ['U'] });
addCard({ n: 'Crime Test', mc: '{1}{R}', mv: 2, tl: 'Creature — Human Rogue', ot: 'Whenever you commit a crime, create a tapped Treasure token.', p: '2', t: '2', c: ['R'] });
addCard({ n: 'Twin Bolt Test', mc: '{1}{R}', mv: 2, tl: 'Instant', ot: 'This spell deals 1 damage to any target and 1 damage to any target.', c: ['R'] });
addCard({ n: 'Shackles Test', mc: '{3}', mv: 3, tl: 'Artifact', ot: 'You may choose not to untap this artifact during your untap step.\n{2}, {T}: Draw a card.' });
addCard({ n: 'Backup Test', mc: '{2}{W}', mv: 3, tl: 'Creature — Human Knight', ot: 'Backup 1 (When this creature enters, put a +1/+1 counter on target creature. If that\'s another creature, it gains the following abilities until end of turn.)\nFlying, lifelink', p: '2', t: '2', c: ['W'] });
addCard({ n: 'Haste Reanimate Test', mc: '{2}{B}', mv: 3, tl: 'Sorcery', ot: 'Return target creature card from your graveyard to the battlefield. It gains haste. Sacrifice it at the beginning of the next end step.', c: ['B'] });
t('Ninjutsu (702.49): solo con un attaccante non bloccato; il Ninja entra tappato e attacca lo stesso giocatore, senza inneschi di attacco (508.3a/508.4)', () => {
  const s = game({ [id('Island')]: 26, [id('Ninja Test')]: 1, [id('Grizzly Bears')]: 2 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 2; k++) toBattlefield(s, 0, 'Island');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const nj = toHand(s, 0, 'Ninja Test');
  const idx = R.info(s, nj).abilities.findIndex((a) => a.ninjutsu);
  assert.ok(!R.canActivate(s, 0, nj, idx), 'fuori dal combattimento no');
  passBoth(s); passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [bear] }).ok);
  assert.ok(!R.canActivate(s, 0, nj, idx), 'prima dei bloccanti non è "non bloccata"');
  passBoth(s);
  if (s.decision?.kind === 'declareBlockers') R.act(s, 1, { type: 'declareBlockers', blocks: {} });
  assert.ok(R.canActivate(s, 0, nj, idx));
  const hand0 = s.players[0].hand.length;
  assert.ok(R.act(s, 0, { type: 'activate', iid: nj, idx, targets: [], ninjaReturn: bear }).ok);
  assert.equal(s.objects[bear].zone, 'hand');
  passBoth(s);
  assert.equal(s.objects[nj].zone, 'battlefield');
  assert.ok(s.objects[nj].tapped && s.objects[nj].attacking);
  assert.equal(s.players[0].hand.length, hand0, 'niente carta pescata: non è stato dichiarato attaccante');
  while (s.step !== 'main2' && s.players[1].life === 20) passBoth(s);
  assert.equal(s.players[1].life, 17, 'il Ninja infligge danno al difensore');
});
t('Crimine (700.13): un solo innesco per magia anche con più bersagli avversari; bersagliare solo cose proprie non è un crimine', () => {
  const s = game({ [id('Mountain')]: 26, [id('Crime Test')]: 1, [id('Twin Bolt Test')]: 2, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Mountain');
  toBattlefield(s, 0, 'Crime Test');
  const mine = toBattlefield(s, 0, 'Grizzly Bears');
  const theirs = toBattlefield(s, 1, 'Grizzly Bears');
  const treasures = () => s.battlefield.filter((i) => s.objects[i].token?.n === 'Treasure').length;
  const a = toHand(s, 0, 'Twin Bolt Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: a, targets: [{ iid: mine }, { player: 0 }] }).ok);
  while (s.stack.length) passBoth(s);
  assert.equal(treasures(), 0, 'solo bersagli propri');
  const b = toHand(s, 0, 'Twin Bolt Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [{ iid: theirs }, { player: 1 }] }).ok);
  while (s.stack.length) passBoth(s);
  assert.equal(treasures(), 1, 'un crimine solo, anche con due bersagli avversari');
});
t('"You may choose not to untap" (502.3): la scelta segnata sul permanente vale nel passo di stap', () => {
  const s = game({ [id('Island')]: 28, [id('Shackles Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const sh = toBattlefield(s, 0, 'Shackles Test');
  s.objects[sh].tapped = true;
  assert.ok(R.act(s, 0, { type: 'keepTapped', iid: sh, on: true }).ok);
  advance(s, 0, 'upkeep');
  assert.equal(s.objects[sh].tapped, true, 'resta tappato');
  R.act(s, 0, { type: 'keepTapped', iid: sh, on: false });
  advance(s, 1, 'upkeep'); advance(s, 0, 'upkeep');
  assert.equal(s.objects[sh].tapped, false);
});
t('Rinforzo (702.165a): segnalini sul bersaglio; solo un\'altra creatura ottiene le abilità sotto il Rinforzo fino alla fine del turno', () => {
  const s = game({ [id('Plains')]: 26, [id('Backup Test')]: 2, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Plains');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const bk = toHand(s, 0, 'Backup Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: bk, targets: [] }).ok);
  passBoth(s);
  assert.equal(s.decision?.kind, 'chooseTargets');
  assert.ok(R.act(s, 0, { type: 'chooseTargets', targets: [{ iid: bear }] }).ok);
  passBoth(s);
  assert.equal(s.objects[bear].counters, 1);
  assert.ok(R.kw(s, bear, 'flying') && R.kw(s, bear, 'lifelink'));
  advance(s, 1, 'upkeep');
  assert.ok(!R.kw(s, bear, 'flying'), 'fino alla fine del turno');
});
t('"It gains haste." senza durata (611.2a): la creatura riportata ha rapidità finché resta sul campo', () => {
  const s = game({ [id('Swamp')]: 26, [id('Haste Reanimate Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 3; k++) toBattlefield(s, 0, 'Swamp');
  const bear = toHand(s, 0, 'Grizzly Bears'); R.move(s, bear, 'graveyard');
  const sp = toHand(s, 0, 'Haste Reanimate Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: sp, targets: [{ iid: bear }] }).ok);
  passBoth(s);
  assert.equal(s.objects[bear].zone, 'battlefield');
  assert.ok(R.kw(s, bear, 'haste') && R.canAttack(s, bear));
});

// ---------- Grido di battaglia, terre che infliggono danno, salta la pescata, morti simultanee, "blocks a creature", bersaglio, mostruosità
// testi Oracle letti su Scryfall: Zulaport Cutthroat (gnt/36), Phantasmal Bear (ddm/4), Ancient Tomb (uma/236); il resto sono carte di prova
addCard({ n: 'Zulaport Cutthroat', mc: '{1}{B}', mv: 2, tl: 'Creature — Human Rogue Ally', ot: 'Whenever Zulaport Cutthroat or another creature you control dies, each opponent loses 1 life and you gain 1 life.', p: '1', t: '1', c: ['B'] });
addCard({ n: 'Phantasmal Bear', mc: '{U}', mv: 1, tl: 'Creature — Bear Illusion', ot: 'When Phantasmal Bear becomes the target of a spell or ability, sacrifice it.', p: '2', t: '2', c: ['U'] });
addCard({ n: 'Ancient Tomb', mc: '', mv: 0, tl: 'Land', ot: '{T}: Add {C}{C}. This land deals 2 damage to you.' });
addCard({ n: 'Battle Cry Test', mc: '{2}{W}', mv: 3, tl: 'Creature — Human Soldier', ot: 'Battle cry (Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.)', p: '2', t: '2', c: ['W'] });
addCard({ n: 'Skip Draw Test', mc: '{B}{B}{B}', mv: 3, tl: 'Enchantment', ot: 'Skip your draw step.', c: ['B'] });
addCard({ n: 'Wipe Test', mc: '{2}{W}{W}', mv: 4, tl: 'Sorcery', ot: 'Destroy all creatures.', c: ['W'] });
addCard({ n: 'Block Pump Test', mc: '{1}{W}', mv: 2, tl: 'Creature — Human Soldier', ot: 'Whenever this creature blocks a creature, you gain 2 life.', p: '1', t: '4', c: ['W'] });
addCard({ n: 'Monster Test', mc: '{2}{G}', mv: 3, tl: 'Creature — Beast', ot: '{3}{G}: Monstrosity 2. (If this creature isn\'t monstrous, put two +1/+1 counters on it and it becomes monstrous.)\nWhen this creature becomes monstrous, you gain 3 life.', p: '2', t: '2', c: ['G'] });
addCard({ n: 'Monster X Test', mc: '{2}{G}', mv: 3, tl: 'Creature — Beast', ot: '{X}{X}{G}: Monstrosity X.\nWhen this creature becomes monstrous, you gain X life.', p: '2', t: '2', c: ['G'] });
t('lettura: grido di battaglia, Ancient Tomb, salta la pescata, "or another creature", "blocks a creature", bersaglio, mostruoso', () => {
  assert.deepEqual(compileCard(C('Battle Cry Test')).triggers[0].effects, [{ op: 'pumpAll', p: '+1', t: '+0', attacking: true, other: true }]);
  assert.equal(compileCard(C('Battle Cry Test')).level, 'full');
  assert.deepEqual(compileCard(C('Ancient Tomb')).mana, [{ produce: ['C', 'C'], pain: 2 }]);
  assert.deepEqual(compileCard({ id: 'x-any-pain', n: 'Pain Any Test', tl: 'Land', ot: '{T}: Add one mana of any color. This land deals 3 damage to you.' }).mana, [{ choice: ['W', 'U', 'B', 'R', 'G'], pain: 3 }]);
  assert.deepEqual(compileCard(C('Skip Draw Test')).statics, [{ kind: 'skipDraw' }]);
  const z = compileCard(C('Zulaport Cutthroat'));
  assert.equal(z.level, 'full'); assert.equal(z.triggers[0].ev, 'creatureDies'); assert.equal(z.triggers[0].yours, true); assert.ok(!z.triggers[0].other);
  assert.equal(compileCard(C('Block Pump Test')).triggers[0].ev, 'blocksCreature');
  const pb = compileCard(C('Phantasmal Bear'));
  assert.equal(pb.level, 'full'); assert.deepEqual(pb.triggers[0].effects, [{ op: 'sacSelf' }]);
  assert.equal(compileCard(C('Monster Test')).level, 'full');
  const mx = compileCard(C('Monster X Test'));
  assert.equal(mx.level, 'partial', 'la X della mostruosità resta guidata (701.37c)');
  assert.equal(mx.triggers[0].effects[0].op, 'manualStep');
});
t('Grido di battaglia (702.91a): +1/+0 alle altre creature attaccanti, non a sé né a chi non attacca', () => {
  const s = game({ [id('Plains')]: 26, [id('Battle Cry Test')]: 1, [id('Grizzly Bears')]: 3 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const bc = toBattlefield(s, 0, 'Battle Cry Test');
  const b1 = toBattlefield(s, 0, 'Grizzly Bears'); const b2 = toBattlefield(s, 0, 'Grizzly Bears');
  passBoth(s); passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [bc, b1] }).ok);
  resolveStack(s);
  assert.equal(R.power(s, b1), 3); assert.equal(R.toughness(s, b1), 2);
  assert.equal(R.power(s, bc), 2, 'non a sé'); assert.equal(R.power(s, b2), 2, 'non a chi non attacca');
});
t('Ancient Tomb: {C}{C} e 2 danni a chi la usa', () => {
  const s = game({ [id('Plains')]: 28, [id('Ancient Tomb')]: 1, [id('Sol Ring')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Ancient Tomb');
  const sr = toHand(s, 0, 'Sol Ring');
  assert.ok(R.act(s, 0, { type: 'cast', iid: sr, targets: [] }).ok);
  assert.equal(s.players[0].life, 18);
});
t('"Skip your draw step" (614.10): nessuna pescata nel passo di acquisizione', () => {
  const s = game({ [id('Swamp')]: 29, [id('Skip Draw Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Skip Draw Test');
  advance(s, 1, 'main1'); advance(s, 0, 'upkeep');
  const n = s.players[0].hand.length;
  advance(s, 0, 'main1');
  assert.equal(s.players[0].hand.length, n);
  assert.ok(s.log.some((e) => e.type === 'skipDraw'));
});
t('Zulaport Cutthroat: si innesca per sé e per ogni creatura che muore insieme a lei (603.10a, ruling)', () => {
  const s = game({ [id('Plains')]: 25, [id('Zulaport Cutthroat')]: 1, [id('Grizzly Bears')]: 2, [id('Wipe Test')]: 1 }, { [id('Plains')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Plains');
  toBattlefield(s, 0, 'Zulaport Cutthroat'); toBattlefield(s, 0, 'Grizzly Bears'); toBattlefield(s, 0, 'Grizzly Bears');
  toBattlefield(s, 1, 'Grizzly Bears');
  const w = toHand(s, 0, 'Wipe Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: w, targets: [] }).ok);
  resolveStack(s);
  assert.equal(s.players[1].life, 17, 'tre creature mie morte insieme: tre inneschi');
  assert.equal(s.players[0].life, 23);
});
t('"blocks a creature" (509.3b) e Phantasmal Bear (si sacrifica quando diventa bersaglio)', () => {
  const s = game({ [id('Forest')]: 28, [id('Grizzly Bears')]: 2 }, { [id('Plains')]: 28, [id('Block Pump Test')]: 1, [id('Phantasmal Bear')]: 1 });
  keepBoth(s); advance(s, 0, 'main1');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  const bl = toBattlefield(s, 1, 'Block Pump Test');
  passBoth(s); passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [bear] }).ok);
  passBoth(s);
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: { [bl]: bear } }).ok);
  resolveStack(s);
  assert.equal(s.players[1].life, 22);
  const s2 = game({ [id('Mountain')]: 28, [id('Lightning Bolt')]: 2 }, { [id('Island')]: 28, [id('Phantasmal Bear')]: 1 });
  keepBoth(s2); advance(s2, 0, 'main1');
  toBattlefield(s2, 0, 'Mountain');
  const pb = toBattlefield(s2, 1, 'Phantasmal Bear');
  const b = toHand(s2, 0, 'Lightning Bolt');
  assert.ok(R.act(s2, 0, { type: 'cast', iid: b, targets: [{ iid: pb }] }).ok);
  passBoth(s2);
  assert.equal(s2.objects[pb].zone, 'graveyard', 'l\'innesco si risolve prima del Fulmine');
});
t('Mostruosità (701.37a): segnalini con i raddoppiatori e "becomes monstrous" una sola volta', () => {
  const s = game({ [id('Forest')]: 26, [id('Monster Test')]: 1, [id('Hardened Scales')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 8; k++) toBattlefield(s, 0, 'Forest');
  toBattlefield(s, 0, 'Hardened Scales');
  const m = toBattlefield(s, 0, 'Monster Test');
  assert.ok(R.act(s, 0, { type: 'activate', iid: m, idx: 0, targets: [] }).ok);
  resolveStack(s);
  assert.equal(s.objects[m].counters, 3); assert.equal(s.players[0].life, 23);
  assert.ok(R.act(s, 0, { type: 'activate', iid: m, idx: 0, targets: [] }).ok);
  resolveStack(s);
  assert.equal(s.objects[m].counters, 3); assert.equal(s.players[0].life, 23, 'già mostruoso: niente');
});

// ---------- segnalini stordimento, tramare, "Its controller loses", fine del combattimento
// testi Oracle letti su Scryfall: Countersquall (con/103), Revel Ruiner (snc/91), Sharae of Numbing Depths (woe/213)
addCard({ n: 'Countersquall', mc: '{U}{B}', mv: 2, tl: 'Instant', ot: 'Counter target noncreature spell. Its controller loses 2 life.', c: ['U', 'B'] });
addCard({ n: 'Revel Ruiner', mc: '{3}{B}', mv: 4, tl: 'Creature — Octopus Rogue', ot: 'Menace (This creature can\'t be blocked except by two or more creatures.)\nWhen Revel Ruiner enters, it connives. (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)', p: '3', t: '1', c: ['B'] });
addCard({ n: 'Sharae of Numbing Depths', mc: '{2}{W}{U}', mv: 4, tl: 'Legendary Creature — Merfolk Wizard', ot: 'When Sharae of Numbing Depths enters, tap target creature an opponent controls and put a stun counter on it.\nWhenever you tap one or more untapped creatures your opponents control, draw a card. This ability triggers only once each turn.', p: '2', t: '3', c: ['W', 'U'] });
addCard({ n: 'Stun Test', mc: '{U}', mv: 1, tl: 'Instant', ot: 'Put two stun counters on target creature.', c: ['U'] });
addCard({ n: 'End Combat Test', mc: '{1}{W}', mv: 2, tl: 'Creature — Human Soldier', ot: 'At end of combat, you gain 1 life.', p: '1', t: '1', c: ['W'] });
addCard({ n: 'Second Main Test', mc: '{1}{W}', mv: 2, tl: 'Enchantment', ot: 'At the beginning of your second main phase, you gain 2 life.', c: ['W'] });
t('lettura: stordimento, tramare, "Its controller loses", "At end of combat"', () => {
  const cq = compileCard(C('Countersquall'));
  assert.equal(cq.level, 'full'); assert.deepEqual(cq.spell[1], { op: 'loseLife', n: 2, ref: 'targetCtl' });
  assert.equal(compileCard({ id: 'x-its-ctl', n: 'Its Ctl Test', tl: 'Instant', ot: 'Destroy target creature. Its controller loses 2 life.' }).level, 'partial', 'solo dopo una contromagia');
  assert.deepEqual(compileCard(C('Revel Ruiner')).triggers[0].effects, [{ op: 'connive', n: 1 }]);
  assert.equal(compileCard(C('Revel Ruiner')).level, 'full');
  const sh = compileCard(C('Sharae of Numbing Depths'));
  assert.equal(sh.triggers[0].effects[0].op, 'tap'); assert.equal(sh.triggers[0].effects[0].stun, 1); assert.ok(sh.triggers[0].effects[0].target.theirs);
  assert.deepEqual(compileCard(C('Stun Test')).spell, [{ op: 'stun', n: 2, target: { label: 'target creature', types: ['Creature'] } }]);
  assert.equal(compileCard(C('End Combat Test')).triggers[0].ev, 'endCombat');
});
t('Countersquall: neutralizza e il controllore della magia perde 2 punti vita (ruling)', () => {
  const s = game({ [id('Mountain')]: 29, [id('Lightning Bolt')]: 1 }, { [id('Island')]: 27, [id('Swamp')]: 2, [id('Countersquall')]: 1 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Mountain'); toBattlefield(s, 1, 'Island'); toBattlefield(s, 1, 'Swamp');
  const b = toHand(s, 0, 'Lightning Bolt');
  assert.ok(R.act(s, 0, { type: 'cast', iid: b, targets: [{ player: 1 }] }).ok);
  R.act(s, 0, { type: 'pass' });
  const cq = toHand(s, 1, 'Countersquall');
  assert.ok(R.act(s, 1, { type: 'cast', iid: cq, targets: [{ stack: s.stack[0].sid }] }).ok);
  resolveStack(s);
  assert.equal(s.players[0].life, 18); assert.equal(s.players[1].life, 20, 'il Fulmine è neutralizzato');
  assert.equal(s.objects[b].zone, 'graveyard');
});
t('Segnalini stordimento (122.1d): al posto di stapparsi si rimuove un segnalino', () => {
  const s = game({ [id('Island')]: 29, [id('Stun Test')]: 1 }, { [id('Forest')]: 28, [id('Grizzly Bears')]: 2 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'Island');
  const bear = toBattlefield(s, 1, 'Grizzly Bears');
  s.objects[bear].tapped = true;
  const st = toHand(s, 0, 'Stun Test');
  assert.ok(R.act(s, 0, { type: 'cast', iid: st, targets: [{ iid: bear }] }).ok);
  resolveStack(s);
  assert.equal(s.objects[bear].named.stun, 2);
  advance(s, 1, 'main1');
  assert.ok(s.objects[bear].tapped, 'primo passo di stap: resta tappato'); assert.equal(s.objects[bear].named.stun, 1);
  advance(s, 0, 'main1'); advance(s, 1, 'main1');
  assert.ok(s.objects[bear].tapped); assert.equal(s.objects[bear].named.stun, 0);
  advance(s, 0, 'main1'); advance(s, 1, 'main1');
  assert.ok(!s.objects[bear].tapped, 'senza segnalini si stappa');
  assert.ok(s.log.some((e) => e.type === 'stunRemoved'));
});
t('Tramare (701.50a): pesca, scarta, segnalino +1/+1 solo se la carta scartata non è una terra', () => {
  for (const land of [false, true]) {
    const s = game({ [id('Swamp')]: 26, [id('Revel Ruiner')]: 1, [id('Grizzly Bears')]: 3 }, { [id('Plains')]: 30 });
    keepBoth(s); advance(s, 0, 'main1');
    for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Swamp');
    const g = toHand(s, 0, 'Grizzly Bears');
    const rr = toHand(s, 0, 'Revel Ruiner');
    const hand0 = s.players[0].hand.length;
    assert.ok(R.act(s, 0, { type: 'cast', iid: rr, targets: [] }).ok);
    resolveStack(s);
    const d = s.decision;
    assert.equal(d?.kind, 'discardEffect'); assert.equal(s.players[0].hand.length, hand0, 'ha pescato una carta (Revel Ruiner è uscita dalla mano)');
    const pick = land ? s.players[0].hand.find((i) => R.is(s, i, 'Land')) : g;
    assert.ok(R.act(s, 0, { type: 'discardEffect', iids: [pick] }).ok);
    assert.equal(s.objects[rr].counters, land ? 0 : 1);
    assert.equal(s.objects[pick].zone, 'graveyard');
  }
});
t('"At end of combat" (511.2) e uscita dal combattimento alla fine della sottofase (511.3)', () => {
  const s = game({ [id('Plains')]: 27, [id('End Combat Test')]: 1, [id('Second Main Test')]: 1, [id('Grizzly Bears')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  toBattlefield(s, 0, 'End Combat Test'); toBattlefield(s, 0, 'Second Main Test');
  const bear = toBattlefield(s, 0, 'Grizzly Bears');
  passBoth(s); passBoth(s);
  assert.ok(R.act(s, 0, { type: 'declareAttackers', attackers: [bear] }).ok);
  let g = 40;
  while (s.step !== 'combat_end' && g--) { const d = s.decision; if (d?.kind === 'declareBlockers') R.act(s, d.player, { type: 'declareBlockers', blocks: {} }); else passBoth(s); }
  assert.equal(s.step, 'combat_end');
  resolveStack(s);
  assert.equal(s.players[0].life, 21, 'innesco di fine combattimento');
  assert.ok(s.objects[bear].attacking, 'durante la fine del combattimento la creatura è ancora attaccante');
  assert.equal(s.players[1].life, 18);
  passBoth(s); resolveStack(s);
  assert.equal(s.step, 'main2'); assert.ok(!s.objects[bear].attacking);
  assert.equal(s.players[0].life, 23, '"At the beginning of your second main phase"');
  // turno senza attaccanti: la sottofase di fine combattimento c'è comunque (508.8)
  advance(s, 1, 'main1'); advance(s, 0, 'main2'); resolveStack(s);
  assert.equal(s.players[0].life, 27, 'fine combattimento nel turno avversario (+1), nel mio senza attaccanti (+1), seconda fase principale (+2)');
});
// Deathrite Shaman (rvr/363): con un bersaglio non è un'abilità di mana (ruling 2016-06-08), si risolve dalla pila e il colore si sceglie alla risoluzione
addCard({ n: 'Deathrite Shaman', mc: '{B/G}', mv: 1, tl: 'Creature — Elf Shaman', ot: '{T}: Exile target land card from a graveyard. Add one mana of any color.\n{B}, {T}: Exile target instant or sorcery card from a graveyard. Each opponent loses 2 life.\n{G}, {T}: Exile target creature card from a graveyard. You gain 2 life.', p: '1', t: '2', c: ['B', 'G'] });
t('Deathrite Shaman: esilia la terra bersaglio e aggiunge un mana del colore scelto (605.1a)', () => {
  assert.equal(compileCard(C('Deathrite Shaman')).level, 'full');
  const rd = compileCard({ id: 'x-rock-draw', n: 'Rock Draw Test', tl: 'Artifact', ot: '{1}, {T}: Add one mana of any color. Draw a card.' });
  assert.equal(rd.level, 'partial', 'senza bersaglio il mana a scelta resta un passo manuale');
  assert.equal(rd.abilities[0].effects[0].op, 'manualStep');
  const s = game({ [id('Forest')]: 29, [id('Deathrite Shaman')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const dr = toBattlefield(s, 0, 'Deathrite Shaman');
  const pl = s.players[1].library[0]; R.move(s, pl, 'graveyard');
  assert.ok(R.act(s, 0, { type: 'activate', iid: dr, idx: 0, targets: [{ iid: pl }] }).ok);
  passBoth(s);
  const d = s.decision;
  assert.equal(d?.kind, 'chooseColor'); assert.ok(d.mana);
  assert.ok(R.act(s, 0, { type: 'chooseColor', color: 'G' }).ok);
  assert.equal(s.players[0].pool.G, 1); assert.equal(s.objects[pl].zone, 'exile');
});

// ---------- lancio di una moneta (705.2), Scatenare (702.98a), Potenziamento (702.193), Divorare (702.82a), "this Spacecraft", esiliare la cima
addCard({ n: 'Coin Test Machine', mc: '{1}', mv: 1, tl: 'Artifact', ot: '{T}: Flip a coin. If you win the flip, draw two cards. If you lose the flip, you lose 2 life.' });
addCard({ n: 'Coin Thumb Test', mc: '{2}', mv: 2, tl: 'Artifact', ot: 'If you would flip a coin, instead flip two coins and ignore one.' });
t('lancio di una moneta: vince o perde, e con un permanente che cambia i lanci resta a mano (705.2, 705.3)', () => {
  const c = compileCard(C('Coin Test Machine'));
  assert.equal(c.level, 'full');
  assert.deepEqual(c.abilities[0].effects[0].win, [{ op: 'draw', n: 2 }]);
  assert.equal(compileCard({ id: 'x-flip-t', n: 'Flip Target Test', tl: 'Sorcery', ot: 'Flip a coin. If you win the flip, destroy target creature.' }).level, 'manual', 'rami con bersaglio: resta manuale');
  const seen = new Set();
  for (let k = 0; k < 40 && seen.size < 2; k++) {
    const s = game({ [id('Plains')]: 30, [id('Coin Test Machine')]: 1 }, { [id('Plains')]: 30 });
    keepBoth(s); advance(s, 0, 'main1');
    const m = toBattlefield(s, 0, 'Coin Test Machine');
    const hand = s.players[0].hand.length;
    assert.ok(R.act(s, 0, { type: 'activate', iid: m, idx: 0, targets: [] }).ok);
    passBoth(s);
    const won = s.players[0].hand.length === hand + 2;
    assert.ok(won !== (s.players[0].life === 18), 'esattamente uno dei due rami');
    seen.add(won);
  }
  assert.equal(seen.size, 2, 'in 40 lanci escono sia vittorie sia sconfitte');
  const s = game({ [id('Plains')]: 28, [id('Coin Test Machine')]: 1, [id('Coin Thumb Test')]: 1 }, { [id('Plains')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const m = toBattlefield(s, 0, 'Coin Test Machine'); toBattlefield(s, 0, 'Coin Thumb Test');
  assert.ok(R.act(s, 0, { type: 'activate', iid: m, idx: 0, targets: [] }).ok);
  passBoth(s);
  assert.equal(s.decision?.kind, 'manualResolve', 'con un effetto che cambia i lanci il lancio resta a mano');
});
addCard({ n: 'Unleash Test Hound', mc: '{1}{R}', mv: 2, tl: 'Creature — Dog', ot: 'Unleash (You may have this creature enter with a +1/+1 counter on it. It can\'t block as long as it has a +1/+1 counter on it.)', p: '2', t: '2', c: ['R'] });
t('Scatenare: segnalino +1/+1 scelto mentre entra, poi non può bloccare (702.98a)', () => {
  assert.equal(compileCard(C('Unleash Test Hound')).level, 'full');
  const s = game({ [id('Mountain')]: 28, [id('Unleash Test Hound')]: 2 }, { [id('Mountain')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const [a, b] = [...s.players[0].library, ...s.players[0].hand].filter((i) => s.objects[i].cid === id('Unleash Test Hound'));
  R.move(s, a, 'battlefield'); R.enter(s, a, 0);
  assert.equal(s.decision?.kind, 'unleash');
  assert.ok(R.act(s, 0, { type: 'unleash', counter: true }).ok);
  R.move(s, b, 'battlefield'); R.enter(s, b, 0);
  assert.ok(R.act(s, 0, { type: 'unleash', counter: false }).ok);
  assert.equal(R.power(s, a), 3); assert.equal(R.power(s, b), 2);
  const fake = toBattlefield(s, 1, 'Mountain');
  s.objects[fake].mods.push({ animated: true });
  assert.equal(R.canBlock(s, a, fake), false, 'con un segnalino +1/+1 non può bloccare');
  assert.equal(R.canBlock(s, b, fake), true);
});
addCard({ n: 'Power Test Hero', mc: '{2}{R}', mv: 3, tl: 'Creature — Human Hero', ot: 'Power-up — {6}{R}: Put three +1/+1 counters on this creature.', p: '2', t: '2', c: ['R'] });
t('Potenziamento: costo ridotto dal costo di mana nel turno in cui è entrata, una volta sola (702.193a/b)', () => {
  const c = compileCard(C('Power Test Hero'));
  assert.equal(c.level, 'full'); assert.ok(c.abilities[0].powerUp);
  const s = game({ [id('Mountain')]: 26, [id('Power Test Hero')]: 1 }, { [id('Mountain')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  for (let k = 0; k < 4; k++) toBattlefield(s, 0, 'Mountain');
  const h = toHand(s, 0, 'Power Test Hero');
  R.move(s, h, 'battlefield'); R.enter(s, h, 0);
  assert.equal(R.powerUpCost(s, h, '{6}{R}'), '{4}', '{6}{R} meno {2}{R} = {4}');
  assert.equal(R.powerUpCost(s, h, '{1}{W}'), '{W}', 'il {R} che non trova un simbolo uguale riduce il generico; il {W} resta');
  assert.equal(R.powerUpCost(s, h, '{1}{R}'), '', 'mai sotto zero');
  assert.ok(R.canActivate(s, 0, h, 0));
  assert.ok(R.act(s, 0, { type: 'activate', iid: h, idx: 0, targets: [] }).ok);
  passBoth(s);
  assert.equal(s.objects[h].counters, 3);
  assert.equal(R.canActivate(s, 0, h, 0), false, 'una volta sola');
  s.objects[h].enteredTurn = s.turn - 2; s.objects[h].poweredUp = false;
  assert.equal(R.powerUpCost(s, h, '{6}{R}'), '{6}{R}', 'in un turno successivo costo pieno');
});
addCard({ n: 'Devour Test Beast', mc: '{3}{G}{G}', mv: 5, tl: 'Creature — Beast', ot: 'Devour 2 (As this creature enters, you may sacrifice any number of creatures. This creature enters with twice that many +1/+1 counters on it.)\nWhenever another creature dies, you gain 1 life.', p: '4', t: '4', c: ['G'] });
addCard({ n: 'Death Watch Test', mc: '{1}{B}', mv: 2, tl: 'Enchantment', ot: 'Whenever a creature dies, you gain 1 life.', c: ['B'] });
t('Divorare: sacrifica quante creature vuoi mentre entra, N segnalini per ognuna (702.82a, ruling di Mycoloth)', () => {
  assert.equal(compileCard(C('Devour Test Beast')).devour, 2);
  const s = game({ [id('Forest')]: 25, [id('Devour Test Beast')]: 1, [id('Unleash Test Hound')]: 3, [id('Death Watch Test')]: 1 }, { [id('Forest')]: 30 });
  keepBoth(s); advance(s, 0, 'main1');
  const hounds = [...s.players[0].library, ...s.players[0].hand].filter((i) => s.objects[i].cid === id('Unleash Test Hound'));
  for (const i of hounds) { R.move(s, i, 'battlefield'); s.objects[i].controller = 0; }
  toBattlefield(s, 0, 'Death Watch Test');
  const life = s.players[0].life;
  const beast = toHand(s, 0, 'Devour Test Beast');
  R.move(s, beast, 'battlefield'); R.enter(s, beast, 0);
  assert.equal(s.decision?.kind, 'devour');
  assert.ok(!s.decision.options.includes(beast), 'non può divorare se stessa');
  assert.equal(hounds.length, 3, 'tre creature da divorare'); assert.ok(R.act(s, 0, { type: 'devour', iids: hounds.slice(0, 2) }).ok);
  assert.equal(s.objects[beast].counters, 4);
  assert.equal(s.objects[hounds[0]].zone, 'graveyard'); assert.equal(s.objects[hounds[2]].zone, 'battlefield');
  resolveStack(s);
  assert.equal(s.players[0].life, life + 2, 'solo l\'incantesimo vede le morti: la creatura che divora non era ancora sul campo');
});
t('"this Spacecraft" e "Exile the top card of your library"', () => {
  const sp = compileCard({ id: 'x-ship', n: 'Ship Test', tl: 'Artifact — Spacecraft', ot: 'When this Spacecraft enters, destroy target noncreature permanent. Then this Spacecraft deals 4 damage to each creature.' });
  assert.deepEqual(sp.triggers[0].effects.map((e) => e.op), ['destroy', 'damageEach']);
  assert.equal(sp.level, 'full');
  assert.deepEqual(parseEffect('Exile the top card of your library.'), [{ op: 'exileTop', n: 1 }]);
  assert.deepEqual(parseEffect('Exile the top three cards of your library.'), [{ op: 'exileTop', n: 3 }]);
  const s = game({ [id('Plains')]: 30 }, { [id('Plains')]: 30 });
  keepBoth(s);
  const top = s.players[0].library[0];
  R.applyEffects(s, [{ op: 'exileTop', n: 1 }], [], 0, null, 0, {});
  assert.equal(s.objects[top].zone, 'exile');
});

// ---------- frasi che rendono automatiche più carte (dal resoconto della build): terre, Soglia, blocchi, magie non creatura
addCard({ n: 'Gorge Life Test', tl: 'Land', ot: 'This land enters tapped unless a player has 13 or less life.\n{T}: Add {B} or {R}.' });
addCard({ n: 'Threshold Test Bear', mc: '{1}{G}', mv: 2, tl: 'Creature — Bear', ot: 'Threshold — This creature gets +3/+3 as long as seven or more cards are in your graveyard.', p: '1', t: '1', c: ['G'] });
addCard({ n: 'Small Blockers Test', mc: '{1}{U}', mv: 2, tl: 'Creature — Human', ot: 'This creature can\'t be blocked by creatures with power 2 or greater.', p: '1', t: '1', c: ['U'] });
addCard({ n: 'Noncreature Watch Test', mc: '{U}', mv: 1, tl: 'Enchantment', ot: 'Whenever an opponent casts a noncreature spell, you gain 1 life.', c: ['U'] });
t('terre "a player has N or less life", Soglia, "power N or greater", "opponent casts a noncreature spell"', () => {
  for (const n of ['Gorge Life Test', 'Threshold Test Bear', 'Small Blockers Test', 'Noncreature Watch Test']) assert.equal(compileCard(C(n)).level, 'full', n);
  const s = game({ [id('Forest')]: 27, [id('Gorge Life Test')]: 1, [id('Threshold Test Bear')]: 1, [id('Small Blockers Test')]: 1 }, { [id('Mountain')]: 29, [id('Noncreature Watch Test')]: 1 });
  keepBoth(s); advance(s, 0, 'main1');
  const g1 = toHand(s, 0, 'Gorge Life Test');
  R.move(s, g1, 'battlefield'); R.enter(s, g1, 0);
  assert.equal(s.objects[g1].tapped, true, 'tutti a 20 vita: entra tappata');
  R.move(s, g1, 'hand'); s.players[1].life = 13; R.move(s, g1, 'battlefield'); R.enter(s, g1, 0);
  assert.equal(s.objects[g1].tapped, false, 'un giocatore (anche l\'avversario) a 13: entra stappata');
  const bear = toBattlefield(s, 0, 'Threshold Test Bear');
  assert.equal(R.power(s, bear), 1);
  for (const i of s.players[0].library.filter((x) => s.objects[x].cid === id('Forest')).slice(0, 7)) R.move(s, i, 'graveyard');
  assert.equal(R.power(s, bear), 4, 'con sette carte nel cimitero +3/+3');
  const sneak = toBattlefield(s, 0, 'Small Blockers Test');
  assert.equal(R.canBlock(s, bear, sneak), false, 'forza 4: non può bloccarla');
  const w = toBattlefield(s, 1, 'Noncreature Watch Test');
  const life = s.players[1].life;
  R.fire(s, 'cast', { pid: 0, creature: true, spell: bear }); R.fire(s, 'cast', { pid: 0, creature: false, spell: g1 });
  assert.equal(s.trigQueue.filter((q) => q.source === w).length, 1, 'solo la magia non creatura');
  void life;
});
console.log(`\n${pass} test superati`);
