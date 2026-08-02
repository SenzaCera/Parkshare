// store.js
// Store in-memoria degli eventi "posto liberato", anonimizzati per cella.
//
// Design volutamente minimale per l'MVP:
// - Nessun ID utente, nessun indirizzo IP salvato, nessuna cronologia.
// - Ogni evento vive per un TTL breve (default 4 minuti): un parcheggio
//   che si libera è un'informazione utile solo per pochi minuti, quindi
//   non c'è motivo (né interesse per la privacy) di conservarla oltre.
// - In produzione questo store andrebbe sostituito con Redis (comandi
//   EXPIRE nativi) per scalare su più istanze del backend, ma la logica
//   applicativa resta identica.
//
// Ogni evento ha un ID (casuale, non collegato a nessun dispositivo/utente)
// SOLO per permettere la conferma "era davvero un posto libero?" da parte
// di chi ci arriva fisicamente — vedi recordConfirmation(). L'ID non è mai
// abbastanza per risalire a chi ha segnalato il posto: identifica solo
// l'evento, non la persona.

const crypto = require('crypto');

const DEFAULT_TTL_MS = 4 * 60 * 1000; // 4 minuti

/**
 * Traduce i voti grezzi (confermato/smentito) in un livello di fiducia
 * leggibile. Pura e sincrona apposta, così è testabile senza lo store e
 * riusabile ovunque serva (mappa, lista, eventuali notifiche future).
 *
 * Regole, deliberatamente prudenti:
 *  - nessun voto ricevuto -> 'unverified' (non sappiamo, non diciamo "ok")
 *  - più conferme che smentite, almeno 2 conferme -> 'high'
 *  - più conferme che smentite, ma solo 1 -> 'medium' (poco dato ancora)
 *  - smentite pari o superiori alle conferme -> 'low' (ma non ancora
 *    abbastanza per il blocco permanente, altrimenti la cella non
 *    comparirebbe proprio più nel feed — vedi denylist/)
 */
function computeTrustLevel({ confirmedCount = 0, deniedCount = 0 } = {}) {
  if (confirmedCount === 0 && deniedCount === 0) return 'unverified';
  if (confirmedCount > deniedCount) return confirmedCount >= 2 ? 'high' : 'medium';
  return 'low';
}

class AnonymizedEventStore {
  constructor({ ttlMs = DEFAULT_TTL_MS } = {}) {
    this.ttlMs = ttlMs;
    /** @type {Map<string, Array<{ id: string, ts: number, expiresAt: number, dwellMinutes: number, confirmedCount: number, deniedCount: number }>>} */
    this.cells = new Map();
  }

  /**
   * Registra un evento anonimo di "posto liberato" in una cella.
   * Non riceve né salva alcun identificativo di dispositivo/utente.
   */
  addEvent(cell, { dwellMinutes = null } = {}) {
    this._purgeExpired(cell);
    const now = Date.now();
    const event = {
      id: crypto.randomUUID(),
      ts: now,
      expiresAt: now + this.ttlMs,
      dwellMinutes,
      confirmedCount: 0,
      deniedCount: 0,
    };
    const list = this.cells.get(cell) || [];
    list.push(event);
    this.cells.set(cell, list);
    return event;
  }

  /**
   * Registra una conferma/smentita ("c'era davvero un posto?") da parte
   * di chi è arrivato fisicamente nella zona. Ritorna true se l'evento è
   * stato trovato e aggiornato, false altrimenti (es. già scaduto — cosa
   * normale e non un errore, dato il TTL breve).
   */
  recordConfirmation(cell, eventId, confirmed) {
    this._purgeExpired(cell);
    const list = this.cells.get(cell);
    if (!list) return false;
    const event = list.find((e) => e.id === eventId);
    if (!event) return false;
    if (confirmed) event.confirmedCount += 1;
    else event.deniedCount += 1;
    return true;
  }

  /**
   * Ritorna { confirmedCount, deniedCount } per un evento specifico, o
   * null se non trovato (es. scaduto). Usata dopo recordConfirmation per
   * decidere se una cella va bloccata per sempre — vedi
   * denylist/permanentDenylistStore.js.
   */
  getEventVoteCounts(cell, eventId) {
    const list = this.cells.get(cell);
    if (!list) return null;
    const event = list.find((e) => e.id === eventId);
    if (!event) return null;
    return { confirmedCount: event.confirmedCount, deniedCount: event.deniedCount };
  }

  /**
   * Ritorna un riepilogo aggregato (conteggio + timestamp più recente)
   * per una lista di celle. Aggregato apposta: non esponiamo mai la
   * lista grezza di eventi con timestamp singoli precisi al client,
   * per evitare che un pattern di micro-timestamp diventi un vettore
   * di re-identificazione. L'unica eccezione è l'ID dell'evento più
   * recente, esposto apposta per permettere la conferma.
   */
  summarizeCells(cellList) {
    return cellList
      .map((cell) => {
        this._purgeExpired(cell);
        const events = this.cells.get(cell) || [];
        if (events.length === 0) return null;
        const mostRecent = events.reduce((a, b) => (b.ts > a.ts ? b : a));
        return {
          cell,
          freedSpotsCount: events.length,
          mostRecentSecondsAgo: Math.round((Date.now() - mostRecent.ts) / 1000),
          mostRecentEventId: mostRecent.id,
          confirmedCount: mostRecent.confirmedCount,
          deniedCount: mostRecent.deniedCount,
          trustLevel: computeTrustLevel(mostRecent),
        };
      })
      .filter(Boolean);
  }

  _purgeExpired(cell) {
    const events = this.cells.get(cell);
    if (!events) return;
    const now = Date.now();
    const alive = events.filter((e) => e.expiresAt > now);
    if (alive.length === 0) {
      this.cells.delete(cell);
    } else {
      this.cells.set(cell, alive);
    }
  }

  /** Pulizia periodica globale (chiamata da un setInterval nel server). */
  purgeAll() {
    for (const cell of Array.from(this.cells.keys())) {
      this._purgeExpired(cell);
    }
  }

  /** Solo per i test/debug: numero totale di eventi ancora vivi. */
  _debugCount() {
    let n = 0;
    for (const list of this.cells.values()) n += list.length;
    return n;
  }
}

module.exports = { AnonymizedEventStore, DEFAULT_TTL_MS, computeTrustLevel };
