// test/delayedReveal.test.js
const assert = require('assert');
const { createDelayedRevealService } = require('../src/notifications/delayedReveal');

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

function fakeStoreWithMatches(matches) {
  return { findMatching: () => matches };
}

function fakeNotifierCapturing(calls) {
  return {
    sendPushNotification: async (payload) => {
      calls.push(payload);
    },
  };
}

async function run() {
  console.log('delayedReveal.js');

  await test('con una watch corrispondente, invia la notifica con coordinate esatte dopo il ritardo', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([{ pushToken: 'ExponentPushToken[a]' }]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 20 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 12 });

    assert.strictEqual(calls.length, 0, 'non deve inviare nulla prima del ritardo');

    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].to, 'ExponentPushToken[a]');
    assert.strictEqual(calls[0].data.lat, 45.1);
    assert.strictEqual(calls[0].data.dwellMinutes, 12);
  });

  await test('senza watch corrispondenti, non invia nulla', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 20 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 5 });
    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.strictEqual(calls.length, 0);
  });

  await test('con più watch corrispondenti, notifica tutte separatamente', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([
      { pushToken: 'ExponentPushToken[a]' },
      { pushToken: 'ExponentPushToken[b]' },
    ]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 20 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: null });
    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.strictEqual(calls.length, 2);
  });

  await test('un fallimento di invio a un destinatario non blocca gli altri', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([
      { pushToken: 'ExponentPushToken[fallisce]' },
      { pushToken: 'ExponentPushToken[ok]' },
    ]);
    const notifier = {
      sendPushNotification: async (payload) => {
        if (payload.to === 'ExponentPushToken[fallisce]') throw new Error('token non valido');
        calls.push(payload);
      },
    };
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 20 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 3 });
    await new Promise((resolve) => setTimeout(resolve, 60));

    assert.strictEqual(calls.length, 1, 'il secondo destinatario deve comunque ricevere la notifica');
  });

  await test('cancelAll() ferma i timer pendenti', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([{ pushToken: 'ExponentPushToken[a]' }]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 20, premiumDelayMs: 10 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 1 });
    // Ogni schedule() pianifica DUE finestre di invio (premium + standard).
    assert.strictEqual(service._pendingCount(), 2);
    service.cancelAll();
    assert.strictEqual(service._pendingCount(), 0);

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(calls.length, 0, 'nessuna notifica dopo la cancellazione');
  });

  console.log('delayedReveal.js — priorità premium');

  await test('un account premium riceve la notifica prima di uno free', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([
      { pushToken: 'ExponentPushToken[free]', tier: 'free' },
      { pushToken: 'ExponentPushToken[premium]', tier: 'premium' },
    ]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({
      subscriptionStore,
      notifier,
      delayMs: 100,
      premiumDelayMs: 20,
    });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 1 });

    // Poco dopo la finestra premium (20ms), ma ben prima di quella
    // standard (100ms): solo il premium deve aver ricevuto la notifica.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].to, 'ExponentPushToken[premium]');

    // Dopo anche la finestra standard: entrambi devono averla ricevuta,
    // il premium una volta sola (non due).
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(calls.length, 2);
    const tokens = calls.map((c) => c.to).sort();
    assert.deepStrictEqual(tokens, ['ExponentPushToken[free]', 'ExponentPushToken[premium]']);
  });

  await test('senza account premium, nessuno riceve nulla nella prima finestra', async () => {
    const calls = [];
    const subscriptionStore = fakeStoreWithMatches([{ pushToken: 'ExponentPushToken[free]', tier: 'free' }]);
    const notifier = fakeNotifierCapturing(calls);
    const service = createDelayedRevealService({ subscriptionStore, notifier, delayMs: 60, premiumDelayMs: 15 });

    service.schedule({ lat: 45.1, lon: 10.1, dwellMinutes: 1 });

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(calls.length, 0, 'un utente free non riceve nulla nella finestra premium');

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(calls.length, 1, 'ma riceve la notifica nella finestra standard');
  });

  console.log(`\n${passed} test passati.`);
}

run();
