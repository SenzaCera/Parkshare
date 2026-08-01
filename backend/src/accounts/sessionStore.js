// accounts/sessionStore.js
// Token di sessione opachi, in memoria (a differenza dell'account, una
// sessione persa a un riavvio del server è un fastidio minore: basta
// rifare login). Non è un JWT — un token casuale + una mappa lato
// server è più semplice da capire e verificare per uno schema
// "minimale" come questo, e non introduce dipendenze nuove.

const crypto = require('crypto');

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 giorni

class SessionStore {
  constructor({ ttlMs = DEFAULT_TTL_MS } = {}) {
    this.ttlMs = ttlMs;
    this.sessions = new Map(); // token -> { accountId, expiresAt }
  }

  create(accountId) {
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, { accountId, expiresAt: Date.now() + this.ttlMs });
    return token;
  }

  /** Ritorna l'accountId associato al token, o null se assente/scaduto. */
  resolve(token) {
    if (typeof token !== 'string') return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session.accountId;
  }

  revoke(token) {
    return this.sessions.delete(token);
  }
}

module.exports = { SessionStore, DEFAULT_TTL_MS };
