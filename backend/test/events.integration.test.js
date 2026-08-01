// test/events.integration.test.js
// Test end-to-end: avvia davvero il server HTTP (su una porta a caso) e
// lo interroga con fetch, con liceità e notifiche push sostituite da
// finte implementazioni iniettabili (nessuna rete reale coinvolta).
const assert = require('assert');
const { createApp } = require('../src/server');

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

async function withServer(appOptions, fn) {
  const { app } = createApp(appOptions);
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

  console.log(`\n${passed} test passati.`);
}

run();
