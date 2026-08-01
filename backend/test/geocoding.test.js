// test/geocoding.test.js
// Nessun accesso di rete a nominatim.openstreetmap.org in questo
// ambiente: come per Overpass, la logica è verificata con risposte
// finte plausibili, non con una vera chiamata di rete.
const assert = require('assert');
const { searchAddress } = require('../src/geocoding/nominatimClient');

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

function fakeFetch(results) {
  return async (url, opts) => ({
    ok: true,
    status: 200,
    json: async () => results,
    _url: url,
    _opts: opts,
  });
}

async function main() {
  console.log('nominatimClient.searchAddress');

  await test('ritorna risultati mappati in { label, lat, lon }', async () => {
    const fetchImpl = fakeFetch([
      { display_name: 'Via Roma, Reggio Emilia, Italia', lat: '44.6989', lon: '10.6297' },
    ]);
    const results = await searchAddress('via roma reggio emilia', { fetchImpl });
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0].label, 'Via Roma, Reggio Emilia, Italia');
    assert.strictEqual(results[0].lat, 44.6989);
    assert.strictEqual(results[0].lon, 10.6297);
  });

  await test('query troppo corta (<3 caratteri) non chiama la rete e ritorna []', async () => {
    let called = false;
    const fetchImpl = async () => { called = true; return { ok: true, json: async () => [] }; };
    const results = await searchAddress('ro', { fetchImpl });
    assert.deepStrictEqual(results, []);
    assert.strictEqual(called, false, 'non deve chiamare fetch per query troppo corte');
  });

  await test('imposta uno User-Agent identificativo (richiesto dalla policy Nominatim)', async () => {
    let capturedHeaders;
    const fetchImpl = async (url, opts) => { capturedHeaders = opts.headers; return { ok: true, json: async () => [] }; };
    await searchAddress('via roma', { fetchImpl });
    assert.ok(capturedHeaders['User-Agent'], 'User-Agent mancante');
    assert.ok(capturedHeaders['User-Agent'].includes('ParkShare'), 'User-Agent non identifica l\'app');
  });

  await test('per default limita la ricerca all\'Italia (countrycodes=it)', async () => {
    let capturedUrl;
    const fetchImpl = async (url) => { capturedUrl = url; return { ok: true, json: async () => [] }; };
    await searchAddress('via roma', { fetchImpl });
    assert.ok(capturedUrl.includes('countrycodes=it'));
  });

  await test('countryCodes: null disattiva la restrizione di paese', async () => {
    let capturedUrl;
    const fetchImpl = async (url) => { capturedUrl = url; return { ok: true, json: async () => [] }; };
    await searchAddress('via roma', { fetchImpl, countryCodes: null });
    assert.ok(!capturedUrl.includes('countrycodes'));
  });

  await test('propaga un errore se Nominatim risponde con status non-ok (gestito fail-open dalla route)', async () => {
    const fetchImpl = async () => ({ ok: false, status: 503 });
    await assert.rejects(() => searchAddress('via roma', { fetchImpl }));
  });

  console.log(`\n${passed} test passati.`);
}

main();
