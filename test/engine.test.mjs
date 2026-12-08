import fs from 'node:fs';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/lib/search.js';
import { compileCard, parseEffect } from '../src/engine/compile.js';
import { Rules } from '../src/engine/game.js';
import { botAction } from '../src/engine/bot.js';
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../public/data/${f}`, import.meta.url)));
const eng = new SearchEngine({ cards: load('cards.json'), dict: load('dict.json'), lnames: load('lnames.json') });
const R = new Rules(eng);
let pass = 0; const t = (l, f) => { f(); pass++; console.log('ok', l); };
const C = (n) => eng.cards.find((c) => c.n === n);
const id = (n) => C(n).id;

// ---------- lettura testo
t('Fulmine: 3 danni a qualsiasi bersaglio', () => assert.deepEqual(compileCard(C('Lightning Bolt')).spell, [{ op: 'damage', n: 3, target: { any: true, label: 'any target' } }]));
t('Contromagia', () => assert.equal(compileCard(C('Counterspell')).spell[0].op, 'counter'));
t('Angelo di Serra: volare e cautela, tutto automatico', () => { const c = compileCard(C('Serra Angel')); assert.ok(c.keywords.has('flying') && c.keywords.has('vigilance')); assert.equal(c.level, 'full'); });
t('Elfi di Llanowar: mana verde', () => assert.deepEqual(compileCard(C('Llanowar Elves')).mana, [{ produce: ['G'] }]));
t('Plains: mana bianco (testo di promemoria ignorato)', () => assert.deepEqual(compileCard(C('Plains')).mana, [{ produce: ['W'] }]));
t('Drago di Shiv: volare automatico, potenziamento manuale', () => { const c = compileCard(C('Shivan Dragon')); assert.ok(c.keywords.has('flying')); assert.equal(c.level, 'partial'); });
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
  assert.deepEqual(parseEffect('Create two 1/1 white Soldier creature tokens with lifelink.')[0], { op: 'token', n: 2, p: 1, t: 1, colors: ['W'], subtypes: 'Soldier', kws: ['lifelink'] });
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
  assert.equal(s.decision.kind, 'declareBlockers');
  assert.equal(R.act(s, 1, { type: 'declareBlockers', blocks: { [bear]: angel } }).why, 'bad_block');
  assert.ok(R.act(s, 1, { type: 'declareBlockers', blocks: {} }).ok);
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
t('vista per giocatore: mano avversaria nascosta', () => {
  const s = game({ [id('Mountain')]: 20 }, { [id('Plains')]: 20 });
  const v = R.view(s, 0);
  assert.ok(v.players[1].hand.every((i) => v.objects[i].hidden));
  assert.ok(v.players[0].hand.every((i) => !v.objects[i].hidden));
});
console.log(`\n${pass} test superati`);
