// test/geocode.integration.test.js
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

async function main() {
  console.log('Integrazione HTTP: GET /geocode');

  await test('ritorna i risultati della ricerca indirizzo iniettata', async () => {
    const geocodeSearch = async (q) => [{ label: `Risultato per "${q}"`, lat: 45.7, lon: 10.7 }];
    await withServer({ geocodeSearch }, async (base) => {
      const res = await fetch(`${base}/api/v1/geocode?q=via%20roma`);
      assert.strictEqual(res.status, 200);
      const { results } = await res.json();
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].label, 'Risultato per "via roma"');
    });
  });

  await test('senza parametro q risponde 400', async () => {
    await withServer({}, async (base) => {
      const res = await fetch(`${base}/api/v1/geocode`);
      assert.strictEqual(res.status, 400);
    });
  });

  await test('fail-open: se la ricerca lancia un errore, risponde comunque 200 con risultati vuoti', async () => {
    const geocodeSearch = async () => { throw new Error('Nominatim non raggiungibile'); };
    await withServer({ geocodeSearch }, async (base) => {
      const res = await fetch(`${base}/api/v1/geocode?q=via%20roma`);
      assert.strictEqual(res.status, 200);
      const { results } = await res.json();
      assert.deepStrictEqual(results, []);
    });
  });

  console.log(`\n${passed} test passati.`);
}

main();
