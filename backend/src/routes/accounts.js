// routes/accounts.js
const express = require('express');
const { hashPassword, verifyPassword } = require('../accounts/passwordHashing');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

// async: funziona sia con AccountStore (file, sincrono) sia con
// PgAccountStore (Postgres, asincrono) — await su un valore che non è
// una Promise si limita a restituirlo così com'è, quindi questa stessa
// funzione va bene per entrambe le implementazioni senza modifiche.
async function resolveAccount(req, sessionStore, accountStore) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  const accountId = sessionStore.resolve(token);
  if (!accountId) return null;
  return accountStore.findById(accountId);
}

function createAccountsRouter({ accountStore, sessionStore }) {
  const router = express.Router();

  // POST /api/v1/accounts/register
  // Body: { email, password }
  router.post('/accounts/register', async (req, res) => {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'email non valida' });
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `password di almeno ${MIN_PASSWORD_LENGTH} caratteri obbligatoria` });
    }

    let account;
    try {
      account = await accountStore.create({ email, passwordHash: hashPassword(password) });
    } catch (err) {
      return res.status(409).json({ error: err.message });
    }

    const token = sessionStore.create(account.id);
    return res.status(201).json({ token, tier: account.tier });
  });

  // POST /api/v1/accounts/login
  // Body: { email, password }
  router.post('/accounts/login', async (req, res) => {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'email e password sono obbligatori' });
    }

    const account = await accountStore.findByEmail(email);
    if (!account || !verifyPassword(password, account.passwordHash)) {
      // Stesso messaggio sia per email inesistente sia per password
      // sbagliata: non rivelare quale delle due sia errata.
      return res.status(401).json({ error: 'credenziali non valide' });
    }

    const token = sessionStore.create(account.id);
    return res.status(200).json({ token, tier: account.tier });
  });

  // GET /api/v1/accounts/me
  // Richiede header: Authorization: Bearer <token>
  router.get('/accounts/me', async (req, res) => {
    const account = await resolveAccount(req, sessionStore, accountStore);
    if (!account) return res.status(401).json({ error: 'non autenticato' });
    return res.status(200).json({ email: account.email, tier: account.tier });
  });

  // POST /api/v1/accounts/upgrade
  //
  // ATTENZIONE — nessun pagamento reale dietro questo endpoint: si
  // limita a segnare l'account come 'premium'. Completa lo schema
  // "minimale" richiesto, ma prima di qualunque rilascio va sostituito
  // con un vero acquisto in-app (Google Play Billing / Apple In-App
  // Purchase — gli store lo richiedono per abbonamenti digitali dentro
  // un'app mobile, non si può collegare un processore di pagamento
  // esterno come Stripe direttamente per questo). Vedi README.
  router.post('/accounts/upgrade', async (req, res) => {
    const account = await resolveAccount(req, sessionStore, accountStore);
    if (!account) return res.status(401).json({ error: 'non autenticato' });

    await accountStore.setTier(account.id, 'premium');
    return res.status(200).json({
      tier: 'premium',
      warning: 'upgrade simulato: nessun pagamento reale è stato elaborato',
    });
  });

  return router;
}

module.exports = { createAccountsRouter, resolveAccount };
