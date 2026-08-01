// routes/destinationWatches.js
const express = require('express');

const DEFAULT_RADIUS_M = 300;
const MAX_TTL_MINUTES = 90; // oltre un'ora e mezza è più probabile un token stantio che un tragitto reale

function createDestinationWatchesRouter(subscriptionStore) {
  const router = express.Router();

  // POST /api/v1/destination-watches
  // Body: { lat, lon, radiusMeters?, pushToken, ttlMinutes? }
  // Registra "sono diretto verso quest'area, avvisami con le coordinate
  // esatte se lì si libera un posto (dopo il periodo di attesa)".
  router.post('/destination-watches', (req, res) => {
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

    const { id, expiresAt } = subscriptionStore.add({ lat, lon, radiusMeters: radius, pushToken, ttlMs });

    return res.status(201).json({ id, expiresAt, radiusMeters: radius });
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
