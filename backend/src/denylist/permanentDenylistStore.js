// denylist/permanentDenylistStore.js
//
// A differenza di AnonymizedEventStore (TTL di pochi minuti) e delle
// destination watch (TTL di ore), questo store è pensato per durare per
// SEMPRE: una volta che una cella viene segnalata "non è un parcheggio"
// abbastanza volte, resta bloccata anche dopo un riavvio del server —
// non entra più nel feed pubblico né innesca notifiche di destinazione.
//
// Non è in conflitto con l'anonimato del resto del sistema: qui non si
// salva MAI chi ha segnalato cosa, solo che una CELLA (un luogo, non
// una persona) non è un parcheggio valido. Non è quindi soggetto allo
// stesso vincolo "nessuna cronologia" degli eventi — quello riguarda
// tracciare le persone nel tempo, non ricordare fatti su un luogo.
//
// Persistenza: file JSON su disco. Funziona per lo sviluppo locale e
// per qualunque host con disco persistente (VPS, Render con un Disk
// aggiuntivo a pagamento). ATTENZIONE — onestà sui limiti: sul piano
// gratuito di Render il filesystem NON è garantito persistente tra un
// riavvio e l'altro del servizio (pensato per app stateless): per un
// "per sempre" vero in produzione serve un database reale (Postgres su
// un volume persistente, o un servizio gratuito come Supabase/Neon).
// Questo store ha un'interfaccia minima apposta per essere facile da
// sostituire con un vero database in seguito, senza toccare le route
// che lo usano.

const fs = require('fs');
const path = require('path');

const DEFAULT_FILE_PATH = path.join(__dirname, '..', '..', 'data', 'permanent-denylist.json');
const DEFAULT_DENIAL_THRESHOLD = 2;

class PermanentDenylistStore {
  constructor({ filePath = DEFAULT_FILE_PATH, denialThreshold = DEFAULT_DENIAL_THRESHOLD } = {}) {
    this.filePath = filePath;
    this.denialThreshold = denialThreshold;
    this.blockedCells = this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw);
      return new Set(Array.isArray(data.blockedCells) ? data.blockedCells : []);
    } catch (err) {
      // File non ancora creato (prima esecuzione) o illeggibile: si
      // riparte da una lista vuota, non è un errore fatale.
      return new Set();
    }
  }

  _persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify({ blockedCells: [...this.blockedCells] }, null, 2));
    } catch (err) {
      console.warn('[permanentDenylistStore] impossibile scrivere su disco:', err.message);
    }
  }

  isBlocked(cell) {
    return this.blockedCells.has(cell);
  }

  /** Blocca una cella per sempre. Ritorna false se era già bloccata. */
  block(cell) {
    if (this.blockedCells.has(cell)) return false;
    this.blockedCells.add(cell);
    this._persist();
    return true;
  }

  /** Correzione manuale (es. un blocco fatto per errore/abuso). */
  unblock(cell) {
    const existed = this.blockedCells.delete(cell);
    if (existed) this._persist();
    return existed;
  }

  /**
   * Da chiamare ogni volta che un evento riceve una smentita ("non
   * c'era un parcheggio"). Se l'evento ha accumulato abbastanza
   * smentite E NESSUNA conferma, la CELLA viene bloccata per sempre —
   * non solo quell'evento specifico, perché il problema segnalato
   * riguarda il luogo, non la singola segnalazione.
   *
   * La soglia (default 2, mai una sola smentita) e il richiedere zero
   * conferme sono scelte deliberate anti-abuso: un singolo voto
   * malevolo non deve poter bloccare per sempre una zona valida.
   */
  maybeBlockFromEventVotes(cell, { confirmedCount, deniedCount }) {
    if (confirmedCount > 0) return false;
    if (deniedCount < this.denialThreshold) return false;
    return this.block(cell);
  }

  /** Solo per i test/debug. */
  _debugBlockedCells() {
    return [...this.blockedCells];
  }
}

module.exports = { PermanentDenylistStore, DEFAULT_DENIAL_THRESHOLD };
