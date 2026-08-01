// test/geoDistance.test.js
const assert = require('assert');
const { haversineMeters } = require('../src/geoDistance');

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

console.log('geoDistance.js');

test('distanza tra un punto e se stesso è 0', () => {
  const d = haversineMeters(45.6983, 10.6316, 45.6983, 10.6316);
  assert.strictEqual(d, 0);
});

test('0.001 gradi di latitudine equivalgono a circa 111 metri', () => {
  const d = haversineMeters(45.6983, 10.6316, 45.6993, 10.6316);
  assert.ok(d > 100 && d < 120, `atteso ~111m, ricevuto ${d.toFixed(1)}m`);
});

test('distanza Reggio Emilia - Roma è nell\'ordine delle centinaia di km', () => {
  const d = haversineMeters(45.6983, 10.6316, 41.9028, 12.4964);
  const km = d / 1000;
  assert.ok(km > 400 && km < 500, `atteso 400-500km, ricevuto ${km.toFixed(1)}km`);
});

test('la distanza è simmetrica', () => {
  const a = haversineMeters(45.6983, 10.6316, 41.9028, 12.4964);
  const b = haversineMeters(41.9028, 12.4964, 45.6983, 10.6316);
  assert.ok(Math.abs(a - b) < 0.001);
});

setTimeout(() => console.log(`\n${passed} test passati.`), 20);
