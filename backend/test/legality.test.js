// test/legality.test.js
const assert = require('assert');
const { evaluateParkingLegality } = require('../src/legality/evaluateParkingLegality');
const { buildQuery, fetchNearbyFeatures } = require('../src/legality/overpassClient');
const { checkParkingLegality } = require('../src/legality');

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`  ok - ${name}`);
      passed++;
    })
    .catch((err) => {
      console.error(`  FAIL - ${name}`);
      console.error(err);
      process.exitCode = 1;
    });
}

async function run() {
  console.log('evaluateParkingLegality (pura, con fixture)');

  await test('via residenziale con stalli espliciti -> legal/high', () => {
    const verdict = evaluateParkingLegality([
      { type: 'way', tags: { highway: 'residential', 'parking:lane:both': 'parallel' } },
    ]);
    assert.strictEqual(verdict.verdict, 'legal');
    assert.strictEqual(verdict.confidence, 'high');
  });

  await test('area di parcheggio privata -> not_legal/high', () => {
    const verdict = evaluateParkingLegality([
      { type: 'way', tags: { amenity: 'parking', access: 'private' } },
    ]);
    assert.strictEqual(verdict.verdict, 'not_legal');
    assert.strictEqual(verdict.confidence, 'high');
  });

  await test('edificio senza strade vicine -> not_legal/medium (probabile proprietà privata)', () => {
    const verdict = evaluateParkingLegality([{ type: 'way', tags: { building: 'yes' } }]);
    assert.strictEqual(verdict.verdict, 'not_legal');
    assert.strictEqual(verdict.confidence, 'medium');
  });

  await test('area di parcheggio pubblica -> legal/high', () => {
    const verdict = evaluateParkingLegality([{ type: 'way', tags: { amenity: 'parking' } }]);
    assert.strictEqual(verdict.verdict, 'legal');
    assert.strictEqual(verdict.confidence, 'high');
  });

  await test('via con divieto esplicito di sosta -> not_legal/medium', () => {
    const verdict = evaluateParkingLegality([
      { type: 'way', tags: { highway: 'residential', 'parking:lane:both': 'no_parking' } },
    ]);
    assert.strictEqual(verdict.verdict, 'not_legal');
    assert.strictEqual(verdict.confidence, 'medium');
  });

  await test('via ordinaria senza indicazioni -> legal/low', () => {
    const verdict = evaluateParkingLegality([{ type: 'way', tags: { highway: 'residential' } }]);
    assert.strictEqual(verdict.verdict, 'legal');
    assert.strictEqual(verdict.confidence, 'low');
  });

  await test('nessun dato nelle vicinanze -> unknown', () => {
    const verdict = evaluateParkingLegality([]);
    assert.strictEqual(verdict.verdict, 'unknown');
  });

  await test('autostrada senza altri dati -> unknown (non è un tipo di strada ordinario)', () => {
    const verdict = evaluateParkingLegality([{ type: 'way', tags: { highway: 'motorway' } }]);
    assert.strictEqual(verdict.verdict, 'unknown');
  });

  console.log('\noverpassClient.js');

  await test('buildQuery include il filtro around con lat/lon/raggio corretti', () => {
    const q = buildQuery(45.6983, 10.6316, 20);
    assert.ok(q.includes('around:20,45.6983,10.6316'));
    assert.ok(q.includes('"highway"'));
    assert.ok(q.includes('"building"'));
    assert.ok(q.includes('amenity"="parking"'));
  });

  await test('fetchNearbyFeatures ritorna gli elements dalla risposta fittizia', async () => {
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({ elements: [{ type: 'way', tags: { highway: 'residential' } }] }),
    });
    const elements = await fetchNearbyFeatures(45.6983, 10.6316, { fetchImpl: fakeFetch });
    assert.strictEqual(elements.length, 1);
    assert.strictEqual(elements[0].tags.highway, 'residential');
  });

  await test('fetchNearbyFeatures propaga un errore se la risposta non è ok', async () => {
    const fakeFetch = async () => ({ ok: false, status: 503 });
    await assert.rejects(() => fetchNearbyFeatures(45.6983, 10.6316, { fetchImpl: fakeFetch }));
  });

  console.log('\ncheckParkingLegality (orchestrazione con fallback onesto)');

  await test('un fetch che fallisce produce un verdetto "unknown", non un crash', async () => {
    const fakeFetch = async () => {
      throw new Error('rete non disponibile');
    };
    const verdict = await checkParkingLegality({ lat: 45.6983, lon: 10.6316 }, { fetchImpl: fakeFetch });
    assert.strictEqual(verdict.verdict, 'unknown');
    assert.ok(verdict.reason.includes('non riuscita'));
  });

  await test('un fetch che funziona propaga correttamente il verdetto valutato', async () => {
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({ elements: [{ type: 'way', tags: { amenity: 'parking', access: 'private' } }] }),
    });
    const verdict = await checkParkingLegality({ lat: 45.6983, lon: 10.6316 }, { fetchImpl: fakeFetch });
    assert.strictEqual(verdict.verdict, 'not_legal');
  });

  console.log(`\n${passed} test passati.`);
}

run();
