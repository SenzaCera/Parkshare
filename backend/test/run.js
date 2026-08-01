// test/run.js
// Suite di test minimale (no framework) per la logica core del backend.
// Eseguire con: npm test

const assert = require('assert');
const { toCell, cellWithNeighbors, DEFAULT_PRECISION } = require('../src/geohash');
const { AnonymizedEventStore } = require('../src/store');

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

console.log('geohash.js');
test('due coordinate quasi identiche finiscono nella stessa cella', () => {
  const a = toCell(45.6983, 10.6316); // Reggio Emilia, punto A
  const b = toCell(45.69831, 10.63161); // spostamento di pochi metri
  assert.strictEqual(a, b);
});

test('coordinate lontane finiscono in celle diverse', () => {
  const reggioEmilia = toCell(45.6983, 10.6316);
  const roma = toCell(41.9028, 12.4964);
  assert.notStrictEqual(reggioEmilia, roma);
});

test('la precisione di default produce celle di ~150m (7 caratteri)', () => {
  const cell = toCell(45.6983, 10.6316);
  assert.strictEqual(cell.length, DEFAULT_PRECISION);
});

test('cellWithNeighbors ritorna 9 celle (centro + 8 vicine)', () => {
  const cell = toCell(45.6983, 10.6316);
  const withNeighbors = cellWithNeighbors(cell);
  assert.strictEqual(withNeighbors.length, 9);
  assert.ok(withNeighbors.includes(cell));
});

test('lat/lon non numerici lanciano un errore', () => {
  assert.throws(() => toCell('x', 10));
});

console.log('store.js');
test('un evento aggiunto compare nel riepilogo della cella', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  store.addEvent(cell, { dwellMinutes: 42 });
  const summary = store.summarizeCells([cell]);
  assert.strictEqual(summary.length, 1);
  assert.strictEqual(summary[0].freedSpotsCount, 1);
  assert.strictEqual(summary[0].cell, cell);
});

test('gli eventi scaduti non compaiono più nel riepilogo', () => {
  const store = new AnonymizedEventStore({ ttlMs: 10 }); // 10ms TTL per test veloce
  const cell = toCell(45.6983, 10.6316);
  store.addEvent(cell);

  return new Promise((resolve) => {
    setTimeout(() => {
      const summary = store.summarizeCells([cell]);
      assert.strictEqual(summary.length, 0);
      resolve();
    }, 50);
  });
});

test('lo store non espone mai lat/lon, solo dati aggregati e l\'id dell\'evento più recente', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  store.addEvent(cell, { dwellMinutes: 12 });
  const [summary] = store.summarizeCells([cell]);
  const keys = Object.keys(summary).sort();
  assert.deepStrictEqual(keys, [
    'cell',
    'confirmedCount',
    'deniedCount',
    'freedSpotsCount',
    'mostRecentEventId',
    'mostRecentSecondsAgo',
  ]);
});

test('più eventi nella stessa cella si accumulano nel conteggio', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  store.addEvent(cell);
  store.addEvent(cell);
  store.addEvent(cell);
  const [summary] = store.summarizeCells([cell]);
  assert.strictEqual(summary.freedSpotsCount, 3);
});

console.log('store.js — conferme');

test('recordConfirmation incrementa confirmedCount sull\'evento giusto', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  const event = store.addEvent(cell);

  const found = store.recordConfirmation(cell, event.id, true);
  assert.strictEqual(found, true);

  const [summary] = store.summarizeCells([cell]);
  assert.strictEqual(summary.confirmedCount, 1);
  assert.strictEqual(summary.deniedCount, 0);
});

test('recordConfirmation con confirmed=false incrementa deniedCount', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  const event = store.addEvent(cell);

  store.recordConfirmation(cell, event.id, false);
  const [summary] = store.summarizeCells([cell]);
  assert.strictEqual(summary.deniedCount, 1);
});

test('recordConfirmation su un eventId inesistente ritorna false senza lanciare errori', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  store.addEvent(cell);

  const found = store.recordConfirmation(cell, 'id-inventato', true);
  assert.strictEqual(found, false);
});

test('recordConfirmation su una cella mai esistita ritorna false', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const found = store.recordConfirmation('cella-mai-esistita', 'id-qualsiasi', true);
  assert.strictEqual(found, false);
});

test('ogni evento ha un id diverso', () => {
  const store = new AnonymizedEventStore({ ttlMs: 60 * 1000 });
  const cell = toCell(45.6983, 10.6316);
  const a = store.addEvent(cell);
  const b = store.addEvent(cell);
  assert.notStrictEqual(a.id, b.id);
});

setTimeout(() => {
  console.log(`\n${passed} test passati.`);
}, 200);
