// db/pool.js
//
// Pool di connessione PostgreSQL condiviso. Legge DATABASE_URL
// dall'ambiente — la stessa variabile che Render, Railway, Supabase e
// Neon impostano automaticamente quando colleghi un database Postgres
// al servizio. In locale, punta al Postgres che hai avviato tu (vedi
// README, sezione "Database").
//
// Uso "pg" (node-postgres): driver puro JavaScript, nessuna
// compilazione nativa richiesta — stessa scelta fatta per l'hashing
// password (scrypt nativo di Node) e per evitare i problemi di build
// multipiattaforma già discussi altrove nel progetto.

const { Pool } = require('pg');

function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL non impostata. Serve una stringa di connessione Postgres, es. ' +
        'postgres://utente:password@host:5432/nomedb — vedi README, sezione "Database".'
    );
  }

  const pool = new Pool({
    connectionString,
    // Render/Supabase/Neon richiedono SSL per le connessioni esterne; in
    // locale (localhost) non serve e va lasciato disattivato. rejectUnauthorized:false
    // perché molti provider gestiti usano certificati non verificabili
    // dalla CA di sistema di default — è la configurazione standard
    // raccomandata da questi provider per node-postgres.
    ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
  });

  return pool;
}

module.exports = { createPool };
