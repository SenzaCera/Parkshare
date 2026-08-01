// test/pgStores.test.js
//
// Test contro un vero PostgreSQL, non un mock — perché per queste due
// tabelle (account, denylist permanente) è proprio il comportamento del
// database reale che ci interessa verificare (persistenza, vincoli di
// unicità, transazioni), non solo la logica applicativa attorno.
//
// Richiede TEST_DATABASE_URL. Se non impostata, i test vengono SALTATI
// (non falliti): il resto della suite (che non richiede Postgres) deve
// continuare a funzionare per chi non ha un database configurato in
// locale — coerente con il resto del progetto, che punta a restare
// avviabile senza setup quando possibile.
const assert = require('assert');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (!TEST_DATABASE_URL) {
  console.log('pgStores.test.js: SALTATO (TEST_DATABASE_URL non impostata — nessun Postgres di test configurato)');
  process.exit(0);
}

const { createPool } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { PgAccountStore } = require('../src/accounts/pgAccountStore');
const { PgDenylistStore } = require('../src/denylist/pgDenylistStore');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok - ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function main() {
  const pool = createPool(TEST_DATABASE_URL);
  await migrate(pool);

  // Pulizia totale prima di iniziare: i test devono essere ripetibili,
  // non dipendere da cosa è rimasto da un'esecuzione precedente.
  await pool.query('TRUNCATE accounts, denylisted_cells');

  console.log('PgAccountStore (Postgres reale)');

  await test('create() crea un account con tier free di default', async () => {
    const store = new PgAccountStore({ pool });
    const account = await store.create({ email: `a-${Date.now()}@example.com`, passwordHash: 'hash123' });
    assert.strictEqual(account.tier, 'free');
    assert.ok(account.id);
  });

  await test('create() con una email già usata viene rifiutato dal vincolo UNIQUE del database', async () => {
    const store = new PgAccountStore({ pool });
    const email = `dup-${Date.now()}@example.com`;
    await store.create({ email, passwordHash: 'hash123' });
    await assert.rejects(() => store.create({ email, passwordHash: 'altrohash' }), /esiste già/);
  });

  await test('le email sono case-insensitive', async () => {
    const store = new PgAccountStore({ pool });
    const email = `CaseTest-${Date.now()}@Example.com`;
    const created = await store.create({ email, passwordHash: 'hash123' });
    const found = await store.findByEmail(email.toLowerCase());
    assert.strictEqual(found.id, created.id);
  });

  await test('setTier aggiorna il livello dell\'account nel database', async () => {
    const store = new PgAccountStore({ pool });
    const account = await store.create({ email: `tier-${Date.now()}@example.com`, passwordHash: 'hash123' });
    const updated = await store.setTier(account.id, 'premium');
    assert.strictEqual(updated.tier, 'premium');

    // Verifica indipendente: una nuova query diretta conferma che è
    // scritto nel database, non solo restituito dalla funzione.
    const { rows } = await pool.query('SELECT tier FROM accounts WHERE id = $1', [account.id]);
    assert.strictEqual(rows[0].tier, 'premium');
  });

  await test('gli account sopravvivono a una nuova istanza dello store sullo stesso pool (simula un riavvio)', async () => {
    const store1 = new PgAccountStore({ pool });
    const email = `restart-${Date.now()}@example.com`;
    const created = await store1.create({ email, passwordHash: 'hash123' });

    const store2 = new PgAccountStore({ pool }); // nuova istanza, stesso database
    const found = await store2.findById(created.id);
    assert.strictEqual(found.email, email);
  });

  await test('findById su un id inesistente ritorna null, non un errore', async () => {
    const store = new PgAccountStore({ pool });
    const found = await store.findById('00000000-0000-0000-0000-000000000000');
    assert.strictEqual(found, null);
  });

  console.log('PgDenylistStore (Postgres reale)');

  await test('una cella bloccata risulta isBlocked=true', async () => {
    const store = new PgDenylistStore({ pool });
    const cell = `cell-${Date.now()}`;
    assert.strictEqual(await store.isBlocked(cell), false);
    await store.block(cell);
    assert.strictEqual(await store.isBlocked(cell), true);
  });

  await test('il blocco sopravvive a una nuova istanza sullo stesso database (simula un riavvio)', async () => {
    const cell = `restart-${Date.now()}`;
    const store1 = new PgDenylistStore({ pool });
    await store1.block(cell);

    const store2 = new PgDenylistStore({ pool });
    assert.strictEqual(await store2.isBlocked(cell), true);
  });

  await test('block() su una cella già bloccata ritorna false (idempotente, grazie a ON CONFLICT)', async () => {
    const store = new PgDenylistStore({ pool });
    const cell = `idempotent-${Date.now()}`;
    assert.strictEqual(await store.block(cell), true);
    assert.strictEqual(await store.block(cell), false);
  });

  await test('unblock() rimuove una cella e la rimozione è persistente', async () => {
    const cell = `unblock-${Date.now()}`;
    const store1 = new PgDenylistStore({ pool });
    await store1.block(cell);
    await store1.unblock(cell);

    const store2 = new PgDenylistStore({ pool });
    assert.strictEqual(await store2.isBlocked(cell), false);
  });

  await test('maybeBlockFromEventVotes blocca dopo 2 smentite senza conferme', async () => {
    const store = new PgDenylistStore({ pool });
    const cell = `votes-${Date.now()}`;
    const blocked = await store.maybeBlockFromEventVotes(cell, { confirmedCount: 0, deniedCount: 2 });
    assert.strictEqual(blocked, true);
    assert.strictEqual(await store.isBlocked(cell), true);
  });

  await test('maybeBlockFromEventVotes NON blocca se c\'è almeno una conferma', async () => {
    const store = new PgDenylistStore({ pool });
    const cell = `votes-confirmed-${Date.now()}`;
    const blocked = await store.maybeBlockFromEventVotes(cell, { confirmedCount: 1, deniedCount: 10 });
    assert.strictEqual(blocked, false);
    assert.strictEqual(await store.isBlocked(cell), false);
  });

  console.log('Integrazione HTTP end-to-end con Postgres reale');

  await test('registrazione + login + upgrade attraverso il vero server HTTP, con Postgres reale dietro', async () => {
    const { createApp } = require('../src/server');
    const accountStore = new PgAccountStore({ pool });
    const denylistStore = new PgDenylistStore({ pool });

    const { app } = createApp({ accountStore, denylistStore });
    const server = app.listen(0);
    const port = server.address().port;
    const base = `http://localhost:${port}`;

    try {
      const email = `http-${Date.now()}@example.com`;
      const registerRes = await fetch(`${base}/api/v1/accounts/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password123' }),
      });
      assert.strictEqual(registerRes.status, 201);
      const { token } = await registerRes.json();

      const meRes = await fetch(`${base}/api/v1/accounts/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const me = await meRes.json();
      assert.strictEqual(me.email, email);
      assert.strictEqual(me.tier, 'free');

      const upgradeRes = await fetch(`${base}/api/v1/accounts/upgrade`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.strictEqual((await upgradeRes.json()).tier, 'premium');

      // Prova indipendente, bypassando l'API, che sia scritto per
      // davvero nel database e non solo tenuto in memoria dal processo.
      const { rows } = await pool.query('SELECT tier FROM accounts WHERE email = $1', [email]);
      assert.strictEqual(rows[0].tier, 'premium');
    } finally {
      server.close();
    }
  });

  await pool.end();
  console.log(`\n${passed} test passati (contro un Postgres reale).`);
}

main().catch((err) => {
  console.error('Errore nella suite pgStores.test.js:', err);
  process.exit(1);
});
