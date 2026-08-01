// subscriptions/destinationWatchStore.js
//
// Un "destination watch" rappresenta un utente che ha impostato una
// destinazione/zona di ricerca parcheggio e vuole essere avvisato con le
// coordinate precise quando lì si libera un posto. Vive solo per la
// durata tipica di un tragitto (default 45 minuti) e poi scade da solo.
//
// Come per AnonymizedEventStore, nessuna cronologia: una volta scaduta o
// rimossa, una destination watch non lascia traccia.

const { haversineMeters } = require('../geoDistance');

const DEFAULT_TTL_MS = 45 * 60 * 1000; // 45 minuti

class DestinationWatchStore {
  constructor({ ttlMs = DEFAULT_TTL_MS } = {}) {
    this.ttlMs = ttlMs;
    this.watches = new Map(); // id -> { lat, lon, radiusMeters, pushToken, expiresAt }
    this._nextId = 1;
  }

  /**
   * Registra una nuova destination watch.
   * pushToken: token push Expo del dispositivo che riceverà la notifica.
   * tier: 'free' (default) o 'premium' — determina quanto velocemente
   * arriva la notifica, vedi notifications/delayedReveal.js.
   */
  add({ lat, lon, radiusMeters, pushToken, ttlMs, tier = 'free' }) {
    const id = String(this._nextId++);
    const expiresAt = Date.now() + (typeof ttlMs === 'number' ? ttlMs : this.ttlMs);
    this.watches.set(id, { lat, lon, radiusMeters, pushToken, expiresAt, tier });
    return { id, expiresAt };
  }

  remove(id) {
    return this.watches.delete(id);
  }

  _purgeExpired() {
    const now = Date.now();
    for (const [id, w] of this.watches.entries()) {
      if (w.expiresAt <= now) this.watches.delete(id);
    }
  }

  /** Ritorna tutte le watch attive il cui raggio copre il punto dato. */
  findMatching(lat, lon) {
    this._purgeExpired();
    const matches = [];
    for (const watch of this.watches.values()) {
      const distanceMeters = haversineMeters(lat, lon, watch.lat, watch.lon);
      if (distanceMeters <= watch.radiusMeters) matches.push(watch);
    }
    return matches;
  }

  /** Solo per i test/debug. */
  _debugCount() {
    this._purgeExpired();
    return this.watches.size;
  }
}

module.exports = { DestinationWatchStore, DEFAULT_TTL_MS };
