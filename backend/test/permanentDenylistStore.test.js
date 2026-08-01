// test/permanentDenylistStore.test.js
// Ogni test usa un file temporaneo isolato (mai il file di produzione
// data/permanent-denylist.json) e lo elimina alla fine, per non lasciare
// stato che inquini le esecuzioni successive dei test.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PermanentDenylistStore, DEFAULT_DENIAL_THRESHOLD } = require('../src/denylist/permanentDenylistStore');

let passed = 0;
function test(name, fn) {
  const filePath = path.join(os.tmpdir(), `parkshare-denylist-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  try {
    fn(filePath);
    console.log(`  ok - ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    console.error(err);
    process.exitCode = 1;
  } finally {
    fs.rmSync(filePath, { force: true });
  }
}

console.log('PermanentDenylistStore');

test('una cella bloccata risulta isBlocked=true', (filePath) => {
  const store = new PermanentDenylistStore({ filePath });
  assert.strictEqual(store.isBlocked('u0peczj'), false);
  store.block('u0peczj');
  assert.strictEqual(store.isBlocked('u0peczj'), true);
});

test('il blocco sopravvive a una nuova istanza sullo stesso file (persistenza)', (filePath) => {
  const store1 = new PermanentDenylistStore({ filePath });
  store1.block('u0peczj');

  const store2 = new PermanentDenylistStore({ filePath }); // simula un riavvio del server
  assert.strictEqual(store2.isBlocked('u0peczj'), true);
});

test('unblock() rimuove una cella e la rimozione è persistente', (filePath) => {
  const store1 = new PermanentDenylistStore({ filePath });
  store1.block('u0peczj');
  store1.unblock('u0peczj');

  const store2 = new PermanentDenylistStore({ filePath });
  assert.strictEqual(store2.isBlocked('u0peczj'), false);
});

test('block() su una cella già bloccata ritorna false (idempotente)', (filePath) => {
  const store = new PermanentDenylistStore({ filePath });
  assert.strictEqual(store.block('u0peczj'), true);
  assert.strictEqual(store.block('u0peczj'), false);
});

console.log('PermanentDenylistStore — soglia da voti');

test(`maybeBlockFromEventVotes blocca dopo ${DEFAULT_DENIAL_THRESHOLD} smentite senza conferme`, (filePath) => {
  const store = new PermanentDenylistStore({ filePath });
  const blocked = store.maybeBlockFromEventVotes('u0peczj', {
    confirmedCount: 0,
    deniedCount: DEFAULT_DENIAL_THRESHOLD,
  });
  assert.strictEqual(blocked, true);
  assert.strictEqual(store.isBlocked('u0peczj'), true);
});

test('maybeBlockFromEventVotes NON blocca se ci sono conferme, anche con molte smentite', (filePath) => {
  const store = new PermanentDenylistStore({ filePath });
  const blocked = store.maybeBlockFromEventVotes('u0peczj', { confirmedCount: 1, deniedCount: 10 });
  assert.strictEqual(blocked, false);
  assert.strictEqual(store.isBlocked('u0peczj'), false);
});

test('maybeBlockFromEventVotes NON blocca sotto la soglia (anti-abuso: un solo voto non basta)', (filePath) => {
  const store = new PermanentDenylistStore({ filePath, denialThreshold: 2 });
  const blocked = store.maybeBlockFromEventVotes('u0peczj', { confirmedCount: 0, deniedCount: 1 });
  assert.strictEqual(blocked, false);
  assert.strictEqual(store.isBlocked('u0peczj'), false);
});

test('la soglia è configurabile', (filePath) => {
  const store = new PermanentDenylistStore({ filePath, denialThreshold: 5 });
  assert.strictEqual(store.maybeBlockFromEventVotes('u0peczj', { confirmedCount: 0, deniedCount: 4 }), false);
  assert.strictEqual(store.maybeBlockFromEventVotes('u0peczj', { confirmedCount: 0, deniedCount: 5 }), true);
});

test('celle diverse restano indipendenti', (filePath) => {
  const store = new PermanentDenylistStore({ filePath });
  store.block('cellaA');
  assert.strictEqual(store.isBlocked('cellaA'), true);
  assert.strictEqual(store.isBlocked('cellaB'), false);
});

test('un file inesistente/corrotto non fa fallire la creazione dello store (riparte vuoto)', () => {
  const filePath = path.join(os.tmpdir(), 'parkshare-denylist-corrotto.json');
  fs.writeFileSync(filePath, '{ questo non è json valido');
  try {
    const store = new PermanentDenylistStore({ filePath });
    assert.strictEqual(store.isBlocked('qualsiasi'), false);
  } finally {
    fs.rmSync(filePath, { force: true });
  }
});

console.log(`\n${passed} test passati.`);
