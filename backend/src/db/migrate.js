// db/migrate.js
//
// Applica schema.sql. Idempotente (CREATE TABLE IF NOT EXISTS): si può
// rieseguire tutte le volte che si vuole senza effetti indesiderati,
// compreso a ogni avvio del server — vedi server.js.

const fs = require('fs');
const path = require('path');

async function migrate(pool) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schema);
}

module.exports = { migrate };
