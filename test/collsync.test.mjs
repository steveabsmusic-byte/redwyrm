// Collezione sul dispositivo (IndexedDB simulato) e unione con il cloud: vince la modifica più recente, le cancellazioni non tornano.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
globalThis.navigator ??= {};
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
const { loadItems, addItem, setItemQty, changeEdition, clearCollection, itemKey } = await import('../src/lib/collection.js');
const { syncCollection } = await import('../src/lib/collsync.js');
let pass = 0; const t = async (l, f) => { await f(); pass++; console.log('ok', l); };

// finto Supabase: una tabella in memoria con le stesse chiamate usate da collsync
function fakeClient(rows = new Map(), session = { user: { id: 'u1' } }, missingTable = false) {
  return {
    rows,
    auth: { getSession: async () => ({ data: { session } }) },
    from: () => ({
      select: () => ({ order: () => ({ range: async (a, b) => (missingTable ? { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } } : { data: [...rows.values()].sort((x, y) => x.key.localeCompare(y.key)).slice(a, b + 1), error: null }) }) }),
      upsert: async (list) => { for (const r of list) rows.set(r.key, { ...rows.get(r.key), ...r }); return { error: null }; },
    }),
  };
}

await t('i dati della prima versione (una riga per carta) passano al nuovo formato', async () => {
  await new Promise((res, rej) => {
    const r = indexedDB.open('redwyrm-collection', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('cards', { keyPath: 'id' });
    r.onsuccess = () => { const tx = r.result.transaction('cards', 'readwrite'); tx.objectStore('cards').put({ id: 'old', qty: 3, foil: 1, added: 5 }); tx.oncomplete = () => { r.result.close(); res(); }; };
    r.onerror = () => rej(r.error);
  });
  const all = await loadItems();
  assert.equal(all.get(itemKey({ id: 'old' })).qty, 2); assert.equal(all.get(itemKey({ id: 'old', foil: true })).qty, 1);
  await clearCollection(); // per i test successivi
});
await t('aggiungere, togliere, cambiare edizione', async () => {
  await addItem({ id: 'bolt', lang: 'it' }, 2);
  await addItem({ id: 'bolt', pid: 'p-ons', set: 'ons', cn: '22', eur: 1.5, lang: 'en' }, 1);
  let all = await loadItems();
  assert.equal(all.get(itemKey({ id: 'bolt', lang: 'it' })).qty, 2);
  await changeEdition(itemKey({ id: 'bolt', lang: 'it' }), { pid: 'p-m11', set: 'm11', cn: '149', eur: 0.9 });
  all = await loadItems();
  assert.equal(all.get(itemKey({ id: 'bolt', lang: 'it' })).qty, 0, 'la riga vecchia resta come cancellata');
  const moved = all.get(itemKey({ id: 'bolt', pid: 'p-m11', lang: 'it' }));
  assert.equal(moved.qty, 2); assert.equal(moved.set, 'm11'); assert.equal(moved.eur, 0.9);
  await setItemQty(itemKey({ id: 'bolt', pid: 'p-ons', lang: 'en' }), 0);
  assert.equal((await loadItems()).get(itemKey({ id: 'bolt', pid: 'p-ons', lang: 'en' })).qty, 0);
});
await t('senza account: resta sul dispositivo; tabella mancante segnalata', async () => {
  assert.equal((await syncCollection(fakeClient(new Map(), null))).status, 'signedOut');
  assert.equal((await syncCollection(fakeClient(new Map(), { user: { id: 'u1' } }, true))).status, 'noTable');
});
await t('primo salvataggio: tutto va nel cloud, anche le cancellazioni', async () => {
  const c = fakeClient();
  const r = await syncCollection(c);
  assert.equal(r.status, 'ok'); assert.equal(r.pushed, (await loadItems()).size); assert.equal(r.pulled, 0);
  assert.equal(c.rows.get(itemKey({ id: 'bolt', pid: 'p-m11', lang: 'it' })).qty, 2);
  assert.equal(c.rows.get(itemKey({ id: 'bolt', pid: 'p-m11', lang: 'it' })).user_id, 'u1');
  // secondo dispositivo: modifica più recente nel cloud, una carta nuova
  const k = itemKey({ id: 'bolt', pid: 'p-m11', lang: 'it' });
  c.rows.set(k, { ...c.rows.get(k), qty: 5, updated: Date.now() + 1 });
  c.rows.set('sol|||0', { key: 'sol|||0', oid: 'sol', pid: '', set_code: '', cn: '', lang: '', foil: false, qty: 1, eur: null, added: 1, updated: Date.now() + 1 });
  const r2 = await syncCollection(c);
  assert.equal(r2.pulled, 2); assert.equal(r2.pushed, 0);
  const all = await loadItems();
  assert.equal(all.get(k).qty, 5, 'vince la modifica più recente (dal cloud)');
  assert.equal(all.get('sol|||0').id, 'sol');
  // cancellazione su questo dispositivo: va nel cloud e non torna indietro
  await new Promise((r) => setTimeout(r, 20));
  await clearCollection();
  const r3 = await syncCollection(c);
  assert.ok(r3.pushed >= 2);
  assert.ok([...c.rows.values()].every((x) => x.qty === 0), 'nel cloud tutto cancellato');
  const r4 = await syncCollection(c);
  assert.equal(r4.pulled + r4.pushed, 0, 'nessuna differenza rimasta');
});
console.log(`\n${pass} test superati`);
