// test/events.integration.test.js
// Test end-to-end: avvia davvero il server HTTP (su una porta a caso) e
// lo interroga con fetch, con liceità e notifiche push sostituite da
// finte implementazioni iniettabili (nessuna rete reale coinvolta).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/server');
const { PermanentDenylistStore } = require('../src/denylist/permanentDenylistStore');
const { AccountStore } = require('../src/accounts/accountStore');
const { toCell } = require('../src/geohash');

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

function fakeLegality(verdict) {
  return async () => verdict;
}

function tempDenylistStore(options = {}) {
  const filePath = path.join(
    os.tmpdir(),
    `parkshare-denylist-integration-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  return new PermanentDenylistStore({ filePath, ...options });
}

function tempAccountStore(options = {}) {
  const filePath = path.join(
    os.tmpdir(),
    `parkshare-accounts-integration-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  return new AccountStore({ filePath, ...options });
}

async function withServer(appOptions, fn) {
  // Ogni test parte con store isolati (mai i file reali di produzione),
  // a meno che il test non ne passi già uno esplicitamente.
  const options = {
    ...appOptions,
    denylistStore: appOptions.denylistStore || tempDenylistStore(),
    accountStore: appOptions.accountStore || tempAccountStore(),
  };
  const { app } = createApp(options);
  const server = app.listen(0);
  const port = server.address().port;
  try {
    await fn(`http://localhost:${port}`);
  } finally {
    server.close();
  }
}

async function run() {
  console.log('Integrazione HTTP end-to-end');

  await test('un posto non lecito viene rifiutato (422) e non finisce nel feed pubblico', async () => {
    await withServer(
      { legalityCheck: fakeLegality({ verdict: 'not_legal', confidence: 'high', reason: 'test' }) },
      async (base) => {
        const postRes = await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.7, lon: 10.7, dwellMinutes: 10 }),
        });
        assert.strictEqual(postRes.status, 422);

        const nearbyRes = await fetch(`${base}/api/v1/events/nearby?lat=45.7&lon=10.7`);
        const nearby = await nearbyRes.json();
        assert.strictEqual(nearby.results.length, 0);
      }
    );
  });

  await test('un posto lecito entra nel feed anonimizzato (mai coordinate esatte)', async () => {
    await withServer(
      { legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }) },
      async (base) => {
        const postRes = await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.71, lon: 10.71, dwellMinutes: 20 }),
        });
        assert.strictEqual(postRes.status, 201);

        const nearbyRes = await fetch(`${base}/api/v1/events/nearby?lat=45.71&lon=10.71`);
        const nearby = await nearbyRes.json();
        assert.strictEqual(nearby.results.length, 1);
        const keys = Object.keys(nearby.results[0]).sort();
        assert.deepStrictEqual(keys, [
          'cell',
          'confirmedCount',
          'deniedCount',
          'freedSpotsCount',
          'mostRecentEventId',
          'mostRecentSecondsAgo',
          'trustLevel',
        ]);
      }
    );
  });

  console.log('Integrazione HTTP: conferma "era davvero un posto libero?"');

  await test('POST /events/confirm incrementa confirmedCount, visibile nel feed pubblico', async () => {
    await withServer(
      { legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }) },
      async (base) => {
        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.74, lon: 10.74, dwellMinutes: 5 }),
        });

        const nearbyRes = await fetch(`${base}/api/v1/events/nearby?lat=45.74&lon=10.74`);
        const { results } = await nearbyRes.json();
        const { cell, mostRecentEventId } = results[0];

        const confirmRes = await fetch(`${base}/api/v1/events/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cell, eventId: mostRecentEventId, confirmed: true }),
        });
        assert.strictEqual(confirmRes.status, 200);
        const confirmBody = await confirmRes.json();
        assert.strictEqual(confirmBody.found, true);

        const nearbyRes2 = await fetch(`${base}/api/v1/events/nearby?lat=45.74&lon=10.74`);
        const { results: results2 } = await nearbyRes2.json();
        assert.strictEqual(results2[0].confirmedCount, 1);
        assert.strictEqual(results2[0].deniedCount, 0);
      }
    );
  });

  await test('POST /events/confirm con eventId inesistente risponde 200 con found:false (non un errore)', async () => {
    await withServer({}, async (base) => {
      const res = await fetch(`${base}/api/v1/events/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cell: 'u0peczj', eventId: 'inesistente', confirmed: false }),
      });
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.found, false);
    });
  });

  await test('POST /events/confirm senza confirmed booleano viene rifiutato (400)', async () => {
    await withServer({}, async (base) => {
      const res = await fetch(`${base}/api/v1/events/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cell: 'u0peczj', eventId: 'qualsiasi' }),
      });
      assert.strictEqual(res.status, 400);
    });
  });

  await test('la notifica di destinazione include cell/eventId per poter confermare all\'arrivo', async () => {
    const pushCalls = [];
    const fakeNotifier = { sendPushNotification: async (payload) => pushCalls.push(payload) };

    await withServer(
      {
        legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }),
        notifier: fakeNotifier,
        delayMs: 30,
      },
      async (base) => {
        await fetch(`${base}/api/v1/destination-watches`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.75, lon: 10.75, pushToken: 'ExponentPushToken[conferma]' }),
        });

        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.75, lon: 10.75, dwellMinutes: 3 }),
        });

        await new Promise((resolve) => setTimeout(resolve, 100));

        assert.strictEqual(pushCalls.length, 1);
        assert.ok(pushCalls[0].data.eventId, 'eventId deve essere presente nel payload');
        assert.ok(pushCalls[0].data.cell, 'cell deve essere presente nel payload');
      }
    );
  });

  await test('chi ha impostato quella zona come destinazione riceve le coordinate esatte dopo il ritardo', async () => {
    const pushCalls = [];
    const fakeNotifier = {
      sendPushNotification: async (payload) => {
        pushCalls.push(payload);
      },
    };

    await withServer(
      {
        legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }),
        notifier: fakeNotifier,
        delayMs: 30, // ritardo ridotto solo per velocità del test
      },
      async (base) => {
        const watchRes = await fetch(`${base}/api/v1/destination-watches`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: 45.72,
            lon: 10.72,
            radiusMeters: 300,
            pushToken: 'ExponentPushToken[integrazione]',
          }),
        });
        assert.strictEqual(watchRes.status, 201);

        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.72001, lon: 10.72001, dwellMinutes: 8 }),
        });

        assert.strictEqual(pushCalls.length, 0, 'non deve arrivare nulla prima del ritardo');

        await new Promise((resolve) => setTimeout(resolve, 100));

        assert.strictEqual(pushCalls.length, 1);
        assert.strictEqual(pushCalls[0].to, 'ExponentPushToken[integrazione]');
        assert.strictEqual(pushCalls[0].data.lat, 45.72001);
        assert.strictEqual(pushCalls[0].data.dwellMinutes, 8);
      }
    );
  });

  await test('dopo la cancellazione della destination watch, nessuna notifica arriva più', async () => {
    const pushCalls = [];
    const fakeNotifier = { sendPushNotification: async (payload) => pushCalls.push(payload) };

    await withServer(
      {
        legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }),
        notifier: fakeNotifier,
        delayMs: 30,
      },
      async (base) => {
        const watchRes = await fetch(`${base}/api/v1/destination-watches`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.73, lon: 10.73, pushToken: 'ExponentPushToken[cancellata]' }),
        });
        const { id } = await watchRes.json();

        const delRes = await fetch(`${base}/api/v1/destination-watches/${id}`, { method: 'DELETE' });
        assert.strictEqual(delRes.status, 200);

        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.73, lon: 10.73, dwellMinutes: 4 }),
        });

        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.strictEqual(pushCalls.length, 0);
      }
    );
  });

  await test('un pushToken non valido nella registrazione viene rifiutato (400)', async () => {
    await withServer({}, async (base) => {
      const res = await fetch(`${base}/api/v1/destination-watches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: 45.7, lon: 10.7, pushToken: 'non-un-token-expo' }),
      });
      assert.strictEqual(res.status, 400);
    });
  });

  console.log('Integrazione HTTP: blocco permanente ("non è un parcheggio")');

  await test('due smentite senza conferme bloccano la cella per sempre', async () => {
    await withServer(
      { legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }) },
      async (base) => {
        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.76, lon: 10.76, dwellMinutes: 5 }),
        });

        const nearbyRes = await fetch(`${base}/api/v1/events/nearby?lat=45.76&lon=10.76`);
        const { results } = await nearbyRes.json();
        const { cell, mostRecentEventId } = results[0];

        // Prima smentita: non basta da sola.
        const first = await fetch(`${base}/api/v1/events/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cell, eventId: mostRecentEventId, confirmed: false }),
        });
        assert.strictEqual((await first.json()).permanentlyBlocked, false);

        // Seconda smentita: raggiunge la soglia, blocco permanente.
        const second = await fetch(`${base}/api/v1/events/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cell, eventId: mostRecentEventId, confirmed: false }),
        });
        assert.strictEqual((await second.json()).permanentlyBlocked, true);

        // Una nuova segnalazione nella STESSA cella viene rifiutata da ora in poi.
        const postAfterBlock = await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.76, lon: 10.76, dwellMinutes: 1 }),
        });
        assert.strictEqual(postAfterBlock.status, 422);
        const body = await postAfterBlock.json();
        assert.strictEqual(body.reason, 'permanently_denylisted');
      }
    );
  });

  await test('il blocco è permanente: resta attivo anche con una nuova istanza dello store (simula un riavvio del server)', async () => {
    const denylistStore = tempDenylistStore();
    const targetCell = toCell(45.6983, 10.6316);
    denylistStore.block(targetCell); // blocco preesistente, come se fosse sopravvissuto a un riavvio

    await withServer({ denylistStore }, async (base) => {
      const res = await fetch(`${base}/api/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: 45.6983, lon: 10.6316 }),
      });
      assert.strictEqual(res.status, 422);
    });
  });

  await test('una sola smentita NON blocca (soglia anti-abuso rispettata anche end-to-end)', async () => {
    await withServer(
      { legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }) },
      async (base) => {
        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.77, lon: 10.77 }),
        });

        const nearbyRes = await fetch(`${base}/api/v1/events/nearby?lat=45.77&lon=10.77`);
        const { results } = await nearbyRes.json();
        const { cell, mostRecentEventId } = results[0];

        await fetch(`${base}/api/v1/events/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cell, eventId: mostRecentEventId, confirmed: false }),
        });

        const postAgain = await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.77, lon: 10.77 }),
        });
        assert.strictEqual(postAgain.status, 201, 'una sola smentita non deve bloccare la zona');
      }
    );
  });

  console.log('Integrazione HTTP: account e priorità premium');

  await test('registrazione, login e /accounts/me funzionano end-to-end', async () => {
    await withServer({}, async (base) => {
      const registerRes = await fetch(`${base}/api/v1/accounts/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'utente@example.com', password: 'password123' }),
      });
      assert.strictEqual(registerRes.status, 201);
      const { token, tier } = await registerRes.json();
      assert.strictEqual(tier, 'free');
      assert.ok(token);

      const meRes = await fetch(`${base}/api/v1/accounts/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.strictEqual(meRes.status, 200);
      const me = await meRes.json();
      assert.strictEqual(me.email, 'utente@example.com');

      const loginRes = await fetch(`${base}/api/v1/accounts/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'utente@example.com', password: 'password123' }),
      });
      assert.strictEqual(loginRes.status, 200);
    });
  });

  await test('login con password sbagliata viene rifiutato (401)', async () => {
    await withServer({}, async (base) => {
      await fetch(`${base}/api/v1/accounts/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'utente2@example.com', password: 'password123' }),
      });

      const res = await fetch(`${base}/api/v1/accounts/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'utente2@example.com', password: 'password-sbagliata' }),
      });
      assert.strictEqual(res.status, 401);
    });
  });

  await test('/accounts/me senza token viene rifiutato (401)', async () => {
    await withServer({}, async (base) => {
      const res = await fetch(`${base}/api/v1/accounts/me`);
      assert.strictEqual(res.status, 401);
    });
  });

  await test('dopo /accounts/upgrade, una destination watch registrata con quel token ha tier premium', async () => {
    await withServer({}, async (base) => {
      const registerRes = await fetch(`${base}/api/v1/accounts/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'premium@example.com', password: 'password123' }),
      });
      const { token } = await registerRes.json();

      const upgradeRes = await fetch(`${base}/api/v1/accounts/upgrade`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.strictEqual(upgradeRes.status, 200);
      assert.strictEqual((await upgradeRes.json()).tier, 'premium');

      const watchRes = await fetch(`${base}/api/v1/destination-watches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ lat: 45.78, lon: 10.78, pushToken: 'ExponentPushToken[premium-utente]' }),
      });
      assert.strictEqual(watchRes.status, 201);
      assert.strictEqual((await watchRes.json()).tier, 'premium');
    });
  });

  await test('una destination watch senza login ha sempre tier free', async () => {
    await withServer({}, async (base) => {
      const watchRes = await fetch(`${base}/api/v1/destination-watches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: 45.78, lon: 10.78, pushToken: 'ExponentPushToken[anonimo]' }),
      });
      assert.strictEqual((await watchRes.json()).tier, 'free');
    });
  });

  await test('end-to-end: un utente premium riceve la notifica prima di uno free per lo stesso evento', async () => {
    const pushCalls = [];
    const fakeNotifier = { sendPushNotification: async (payload) => pushCalls.push(payload) };

    await withServer(
      {
        legalityCheck: fakeLegality({ verdict: 'legal', confidence: 'high', reason: 'test' }),
        notifier: fakeNotifier,
        delayMs: 100,
        premiumDelayMs: 20,
      },
      async (base) => {
        // Un utente si registra e va premium.
        const registerRes = await fetch(`${base}/api/v1/accounts/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'veloce@example.com', password: 'password123' }),
        });
        const { token } = await registerRes.json();
        await fetch(`${base}/api/v1/accounts/upgrade`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });

        // Due destination watch sulla stessa zona: una premium, una free.
        await fetch(`${base}/api/v1/destination-watches`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ lat: 45.79, lon: 10.79, pushToken: 'ExponentPushToken[premium]' }),
        });
        await fetch(`${base}/api/v1/destination-watches`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.79, lon: 10.79, pushToken: 'ExponentPushToken[free]' }),
        });

        // Un posto si libera nella stessa zona.
        await fetch(`${base}/api/v1/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat: 45.79, lon: 10.79, dwellMinutes: 2 }),
        });

        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.strictEqual(pushCalls.length, 1, 'a metà strada solo il premium deve aver ricevuto la notifica');
        assert.strictEqual(pushCalls[0].to, 'ExponentPushToken[premium]');

        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.strictEqual(pushCalls.length, 2, 'ora anche il free deve averla ricevuta');
      }
    );
  });

  console.log(`\n${passed} test passati.`);
}

run();
