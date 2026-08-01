// accounts/pgAccountStore.js
//
// Stessa interfaccia pubblica di accountStore.js (create, findByEmail,
// findById, setTier), ma con un vero database dietro invece di un file
// JSON — vedi db/pool.js e db/schema.sql. A differenza della versione
// su file, i metodi qui sono asincroni: è un vero database, non un
// oggetto in memoria. Le route che la usano fanno già `await` su questi
// metodi (funziona comunque anche con la versione su file, dato che
// `await` su un valore non-Promise si limita a restituirlo com'è).
//
// Stessa separazione di sempre: questa tabella non ha alcun riferimento
// a eventi, destination watch o conferme.

const crypto = require('crypto');

class PgAccountStore {
  constructor({ pool }) {
    if (!pool) throw new Error('PgAccountStore richiede un pool di connessione Postgres');
    this.pool = pool;
  }

  async create({ email, passwordHash }) {
    const normalizedEmail = email.trim().toLowerCase();
    const id = crypto.randomUUID();
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO accounts (id, email, password_hash, tier)
         VALUES ($1, $2, $3, 'free')
         RETURNING id, email, password_hash AS "passwordHash", tier, created_at AS "createdAt"`,
        [id, normalizedEmail, passwordHash]
      );
      return rows[0];
    } catch (err) {
      // 23505 = unique_violation (Postgres): l'email esiste già.
      if (err.code === '23505') {
        throw new Error('un account con questa email esiste già');
      }
      throw err;
    }
  }

  async findByEmail(email) {
    if (typeof email !== 'string') return null;
    const normalizedEmail = email.trim().toLowerCase();
    const { rows } = await this.pool.query(
      `SELECT id, email, password_hash AS "passwordHash", tier, created_at AS "createdAt"
       FROM accounts WHERE email = $1`,
      [normalizedEmail]
    );
    return rows[0] || null;
  }

  async findById(id) {
    const { rows } = await this.pool.query(
      `SELECT id, email, password_hash AS "passwordHash", tier, created_at AS "createdAt"
       FROM accounts WHERE id = $1`,
      [id]
    );
    return rows[0] || null;
  }

  async setTier(id, tier) {
    const { rows } = await this.pool.query(
      `UPDATE accounts SET tier = $2 WHERE id = $1
       RETURNING id, email, password_hash AS "passwordHash", tier, created_at AS "createdAt"`,
      [id, tier]
    );
    return rows[0] || null;
  }

  /** Solo per i test/debug. */
  async _debugCount() {
    const { rows } = await this.pool.query('SELECT COUNT(*)::int AS count FROM accounts');
    return rows[0].count;
  }
}

module.exports = { PgAccountStore };
