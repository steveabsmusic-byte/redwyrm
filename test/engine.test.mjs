import { mergeDaily } from '../src/lib/daily.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/lib/search.js';
import { compileCard, parseEffect } from '../src/engine/compile.js';
import { Rules } from '../src/engine/game.js';
import { botAction } from '../src/engine/bot.js';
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
console.log(`\n${pass} test superati`);
