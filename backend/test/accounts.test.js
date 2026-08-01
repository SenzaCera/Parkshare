// test/accounts.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hashPassword, verifyPassword } = require('../src/accounts/passwordHashing');
const { AccountStore } = require('../src/accounts/accountStore');
const { SessionStore } = require('../src/accounts/sessionStore');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok - ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function tempFilePath() {
  return path.join(os.tmpdir(), `parkshare-accounts-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
}

console.log('passwordHashing.js');

test('una password corretta viene verificata con successo', () => {
  const hash = hashPassword('correct-horse-battery-staple');
  assert.strictEqual(verifyPassword('correct-horse-battery-staple', hash), true);
});

test('una password sbagliata viene rifiutata', () => {
  const hash = hashPassword('correct-horse-battery-staple');
  assert.strictEqual(verifyPassword('password-sbagliata', hash), false);
});

test('la password non è mai salvata in chiaro nell\'hash', () => {
  const hash = hashPassword('correct-horse-battery-staple');
  assert.ok(!hash.includes('correct-horse-battery-staple'));
});

test('due hash della stessa password sono diversi (salt casuale)', () => {
  const a = hashPassword('stessa-password');
  const b = hashPassword('stessa-password');
  assert.notStrictEqual(a, b);
  // ma entrambi verificano correttamente
  assert.strictEqual(verifyPassword('stessa-password', a), true);
  assert.strictEqual(verifyPassword('stessa-password', b), true);
});

console.log('AccountStore');

test('create() crea un account con tier free di default', () => {
  const store = new AccountStore({ filePath: tempFilePath() });
  const account = store.create({ email: 'test@example.com', passwordHash: 'xxx' });
  assert.strictEqual(account.tier, 'free');
  assert.strictEqual(account.email, 'test@example.com');
  assert.ok(account.id);
});

test('create() con una email già usata lancia un errore', () => {
  const store = new AccountStore({ filePath: tempFilePath() });
  store.create({ email: 'test@example.com', passwordHash: 'xxx' });
  assert.throws(() => store.create({ email: 'test@example.com', passwordHash: 'yyy' }));
});

test('le email sono case-insensitive', () => {
  const store = new AccountStore({ filePath: tempFilePath() });
  store.create({ email: 'Test@Example.com', passwordHash: 'xxx' });
  assert.ok(store.findByEmail('test@example.com'));
  assert.throws(() => store.create({ email: 'TEST@EXAMPLE.COM', passwordHash: 'yyy' }));
});

test('setTier aggiorna il livello dell\'account', () => {
  const store = new AccountStore({ filePath: tempFilePath() });
  const account = store.create({ email: 'test@example.com', passwordHash: 'xxx' });
  store.setTier(account.id, 'premium');
  assert.strictEqual(store.findById(account.id).tier, 'premium');
});

test('gli account sopravvivono a una nuova istanza sullo stesso file (persistenza)', () => {
  const filePath = tempFilePath();
  try {
    const store1 = new AccountStore({ filePath });
    store1.create({ email: 'persistente@example.com', passwordHash: 'xxx' });

    const store2 = new AccountStore({ filePath }); // simula un riavvio del server
    assert.ok(store2.findByEmail('persistente@example.com'));
  } finally {
    fs.rmSync(filePath, { force: true });
  }
});

console.log('SessionStore');

test('un token creato si risolve nell\'accountId corretto', () => {
  const store = new SessionStore();
  const token = store.create('account-123');
  assert.strictEqual(store.resolve(token), 'account-123');
});

test('un token inesistente ritorna null', () => {
  const store = new SessionStore();
  assert.strictEqual(store.resolve('token-mai-esistito'), null);
});

test('un token scaduto ritorna null', () => {
  const store = new SessionStore({ ttlMs: 10 });
  const token = store.create('account-123');
  return new Promise((resolve) => {
    setTimeout(() => {
      assert.strictEqual(store.resolve(token), null);
      resolve();
    }, 50);
  });
});

test('revoke() invalida un token immediatamente', () => {
  const store = new SessionStore();
  const token = store.create('account-123');
  store.revoke(token);
  assert.strictEqual(store.resolve(token), null);
});

setTimeout(() => console.log(`\n${passed} test passati.`), 100);
