// test/subscriptions.test.js
const assert = require('assert');
const { DestinationWatchStore } = require('../src/subscriptions/destinationWatchStore');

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

const CENTER_LAT = 45.6983;
const CENTER_LON = 10.6316;
const FAKE_TOKEN = 'ExponentPushToken[abc123]';

console.log('DestinationWatchStore');

test('un evento vicino al centro della watch produce un match', () => {
  const store = new DestinationWatchStore();
  store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 300, pushToken: FAKE_TOKEN });
  // ~50m di spostamento
  const matches = store.findMatching(45.69875, 10.6316);
  assert.strictEqual(matches.length, 1);
  assert.strictEqual(matches[0].pushToken, FAKE_TOKEN);
});

test('un evento fuori dal raggio non produce match', () => {
  const store = new DestinationWatchStore();
  store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 100, pushToken: FAKE_TOKEN });
  // ~1.1km di spostamento (0.01 gradi lat)
  const matches = store.findMatching(45.7083, 10.6316);
  assert.strictEqual(matches.length, 0);
});

test('una watch scaduta non produce più match', () => {
  const store = new DestinationWatchStore();
  store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 300, pushToken: FAKE_TOKEN, ttlMs: 10 });
  return new Promise((resolve) => {
    setTimeout(() => {
      const matches = store.findMatching(CENTER_LAT, CENTER_LON);
      assert.strictEqual(matches.length, 0);
      resolve();
    }, 50);
  });
});

test('remove() elimina una watch specifica per id', () => {
  const store = new DestinationWatchStore();
  const { id } = store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 300, pushToken: FAKE_TOKEN });
  assert.strictEqual(store.findMatching(CENTER_LAT, CENTER_LON).length, 1);
  const removed = store.remove(id);
  assert.strictEqual(removed, true);
  assert.strictEqual(store.findMatching(CENTER_LAT, CENTER_LON).length, 0);
});

test('più watch nella stessa zona producono più match indipendenti', () => {
  const store = new DestinationWatchStore();
  store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 300, pushToken: 'ExponentPushToken[a]' });
  store.add({ lat: CENTER_LAT, lon: CENTER_LON, radiusMeters: 300, pushToken: 'ExponentPushToken[b]' });
  const matches = store.findMatching(CENTER_LAT, CENTER_LON);
  assert.strictEqual(matches.length, 2);
});

setTimeout(() => console.log(`\n${passed} test passati.`), 100);
