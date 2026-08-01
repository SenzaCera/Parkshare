// denylist/pgDenylistStore.js
//
// Stessa interfaccia pubblica di permanentDenylistStore.js (isBlocked,
// block, unblock, maybeBlockFromEventVotes), ma con un vero database
// dietro. Per questa tabella un database vero conta più che per
// qualunque altra parte del sistema: "per sempre" qui è un requisito
// esplicito dell'utente, non solo un auspicio — un file JSON su un
// filesystem effimero (come quello di Render free) non lo garantiva
// davvero, un database gestito sì.

const DEFAULT_DENIAL_THRESHOLD = 2;

class PgDenylistStore {
  constructor({ pool, denialThreshold = DEFAULT_DENIAL_THRESHOLD }) {
    if (!pool) throw new Error('PgDenylistStore richiede un pool di connessione Postgres');
    this.pool = pool;
    this.denialThreshold = denialThreshold;
  }

  async isBlocked(cell) {
    const { rows } = await this.pool.query('SELECT 1 FROM denylisted_cells WHERE cell = $1', [cell]);
    return rows.length > 0;
  }

  /** Blocca una cella per sempre. Ritorna false se era già bloccata (idempotente). */
  async block(cell) {
    const { rowCount } = await this.pool.query(
      'INSERT INTO denylisted_cells (cell) VALUES ($1) ON CONFLICT (cell) DO NOTHING',
      [cell]
    );
    return rowCount > 0;
  }

  async unblock(cell) {
    const { rowCount } = await this.pool.query('DELETE FROM denylisted_cells WHERE cell = $1', [cell]);
    return rowCount > 0;
  }

  async maybeBlockFromEventVotes(cell, { confirmedCount, deniedCount }) {
    if (confirmedCount > 0) return false;
    if (deniedCount < this.denialThreshold) return false;
    return this.block(cell);
  }

  /** Solo per i test/debug. */
  async _debugBlockedCells() {
    const { rows } = await this.pool.query('SELECT cell FROM denylisted_cells ORDER BY cell');
    return rows.map((r) => r.cell);
  }
}

module.exports = { PgDenylistStore, DEFAULT_DENIAL_THRESHOLD };
