// test/notifications.test.js
const assert = require('assert');
const { createExpoPushNotifier, EXPO_PUSH_ENDPOINT } = require('../src/notifications/expoPushNotifier');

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

async function run() {
  console.log('expoPushNotifier.js');

  await test('invia una richiesta POST al vero endpoint Expo con il payload corretto', async () => {
    let capturedUrl, capturedOptions;
    const fakeFetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return { ok: true, json: async () => [{ status: 'ok' }] };
    };
    const notifier = createExpoPushNotifier({ fetchImpl: fakeFetch });

    await notifier.sendPushNotification({
      to: 'ExponentPushToken[xyz]',
      title: 'Posto libero',
      body: 'Vicino alla tua destinazione',
      data: { lat: 45.1, lon: 10.1 },
    });

    assert.strictEqual(capturedUrl, EXPO_PUSH_ENDPOINT);
    const sentBody = JSON.parse(capturedOptions.body);
    assert.strictEqual(sentBody.to, 'ExponentPushToken[xyz]');
    assert.strictEqual(sentBody.title, 'Posto libero');
    assert.deepStrictEqual(sentBody.data, { lat: 45.1, lon: 10.1 });
  });

  await test('lancia un errore se manca il push token', async () => {
    const notifier = createExpoPushNotifier({ fetchImpl: async () => ({ ok: true, json: async () => [] }) });
    await assert.rejects(() => notifier.sendPushNotification({ title: 't', body: 'b' }));
  });

  await test('propaga un errore se Expo risponde con status non-ok', async () => {
    const notifier = createExpoPushNotifier({ fetchImpl: async () => ({ ok: false, status: 500 }) });
    await assert.rejects(() => notifier.sendPushNotification({ to: 'ExponentPushToken[x]', title: 't', body: 'b' }));
  });

  console.log(`\n${passed} test passati.`);
}

run();
