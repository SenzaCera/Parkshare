// accounts/accountStore.js
//
// Store DEGLI ACCOUNT — nettamente separato da tutto il resto del
// sistema (eventi, destination watch, denylist). Questa separazione è
// intenzionale e va mantenuta: l'account serve SOLO a gestire lo stato
// dell'abbonamento (free/premium), non deve mai essere collegato a
// quali posti un utente ha segnalato, confermato o cercato. Nessuna
// route di questo file scrive né legge dati di parcheggio.
//
// Persistenza: file JSON su disco, stesso pattern e stessi limiti onesti
// di denylist/permanentDenylistStore.js — sul piano gratuito di Render
// il filesystem non è garantito persistente, serve un vero database
// prima di un uso reale in produzione (qui un account perso è più
// grave di un evento perso: significa perdere l'abbonamento di
// qualcuno).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_FILE_PATH = path.join(__dirname, '..', '..', 'data', 'accounts.json');

class AccountStore {
  constructor({ filePath = DEFAULT_FILE_PATH } = {}) {
    this.filePath = filePath;
    this.accountsByEmail = this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw);
      return new Map(Object.entries(data.accounts || {}));
    } catch (err) {
      return new Map();
    }
  }

  _persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const obj = Object.fromEntries(this.accountsByEmail);
      fs.writeFileSync(this.filePath, JSON.stringify({ accounts: obj }, null, 2));
    } catch (err) {
      console.warn('[accountStore] impossibile scrivere su disco:', err.message);
    }
  }

  create({ email, passwordHash }) {
    const normalizedEmail = email.trim().toLowerCase();
    if (this.accountsByEmail.has(normalizedEmail)) {
      throw new Error('un account con questa email esiste già');
    }
    const account = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      passwordHash,
      tier: 'free',
      createdAt: Date.now(),
    };
    this.accountsByEmail.set(normalizedEmail, account);
    this._persist();
    return account;
  }

  findByEmail(email) {
    if (typeof email !== 'string') return null;
    return this.accountsByEmail.get(email.trim().toLowerCase()) || null;
  }

  findById(id) {
    for (const account of this.accountsByEmail.values()) {
      if (account.id === id) return account;
    }
    return null;
  }

  setTier(id, tier) {
    const account = this.findById(id);
    if (!account) return null;
    account.tier = tier;
    this._persist();
    return account;
  }

  /** Solo per i test/debug. */
  _debugCount() {
    return this.accountsByEmail.size;
  }
}

module.exports = { AccountStore };
