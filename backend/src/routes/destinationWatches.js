// routes/destinationWatches.js
const express = require('express');
const { resolveAccount } = require('./accounts');

const DEFAULT_RADIUS_M = 300;
const MAX_TTL_MINUTES = 90; // oltre un'ora e mezza è più probabile un token stantio che un tragitto reale

function createDestinationWatchesRouter(subscriptionStore, { accountStore, sessionStore } = {}) {
  const router = express.Router();

  // POST /api/v1/destination-watches
  // Body: { lat, lon, radiusMeters?, pushToken, ttlMinutes? }
  // Header opzionale: Authorization: Bearer <token> — se presente e
  // valido, e l'account è 'premium', la notifica arriva molto più in
  // fretta (vedi notifications/delayedReveal.js). Senza header, o con
  // un account 'free', si usa il ritardo standard: l'app funziona
  // comunque perfettamente senza account, il login serve solo per
  // saltare la fila di attesa, non per usare la funzione di base.
  router.post('/destination-watches', async (req, res) => {
    const { lat, lon, radiusMeters, pushToken, ttlMinutes } = req.body || {};

    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return res.status(400).json({ error: 'lat e lon numerici sono obbligatori' });
    }
    if (typeof pushToken !== 'string' || !pushToken.startsWith('ExponentPushToken')) {
      return res.status(400).json({ error: 'pushToken Expo valido obbligatorio (es. ExponentPushToken[...])' });
    }

    const radius = typeof radiusMeters === 'number' && radiusMeters > 0 ? radiusMeters : DEFAULT_RADIUS_M;
    const ttlMs =
      typeof ttlMinutes === 'number' && ttlMinutes > 0
        ? Math.min(ttlMinutes, MAX_TTL_MINUTES) * 60 * 1000
        : undefined;

    let tier = 'free';
    if (accountStore && sessionStore) {
      const account = await resolveAccount(req, sessionStore, accountStore);
      if (account) tier = account.tier;
    }

    const { id, expiresAt } = subscriptionStore.add({ lat, lon, radiusMeters: radius, pushToken, ttlMs, tier });

    return res.status(201).json({ id, expiresAt, radiusMeters: radius, tier });
  });

  // DELETE /api/v1/destination-watches/:id
  // Da chiamare quando l'utente arriva a destinazione o annulla la
  // navigazione: niente notifiche indesiderate dopo quel momento.
  router.delete('/destination-watches/:id', (req, res) => {
    const removed = subscriptionStore.remove(req.params.id);
    return res.status(removed ? 200 : 404).json({ removed });
  });

  return router;
}

module.exports = { createDestinationWatchesRouter, DEFAULT_RADIUS_M, MAX_TTL_MINUTES };
