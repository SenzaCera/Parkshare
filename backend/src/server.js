// server.js
const express = require('express');
const cors = require('cors');
const { AnonymizedEventStore } = require('./store');
const { DestinationWatchStore } = require('./subscriptions/destinationWatchStore');
const { createExpoPushNotifier } = require('./notifications/expoPushNotifier');
const { createDelayedRevealService } = require('./notifications/delayedReveal');
const { checkParkingLegality } = require('./legality');
const { createEventsRouter } = require('./routes/events');
const { createDestinationWatchesRouter } = require('./routes/destinationWatches');

function createApp({
  store = new AnonymizedEventStore(),
  subscriptionStore = new DestinationWatchStore(),
  notifier = createExpoPushNotifier(),
  delayMs,
  legalityCheck = checkParkingLegality,
  legalityPolicy = 'reject_not_legal',
} = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  // Nessun middleware di logging delle richieste per default: un log
  // "IP + lat/lon" sarebbe esattamente il tipo di dato che vogliamo
  // evitare di far esistere. Se serve monitoring, loggare solo metriche
  // aggregate (conteggio richieste/minuto), mai il body.

  const delayedReveal = createDelayedRevealService({
    subscriptionStore,
    notifier,
    ...(delayMs !== undefined ? { delayMs } : {}),
  });

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  app.use(
    '/api/v1',
    createEventsRouter(store, {
      checkParkingLegality: legalityCheck,
      delayedReveal,
      legalityPolicy,
    })
  );
  app.use('/api/v1', createDestinationWatchesRouter(subscriptionStore));

  return { app, store, subscriptionStore, delayedReveal };
}

if (require.main === module) {
  const { app, store } = createApp();
  const PORT = process.env.PORT || 3000;

  // Pulizia periodica: rimuove eventi scaduti anche dalle celle che
  // nessuno sta interrogando (altrimenti resterebbero in memoria fino
  // alla prossima query su quella cella).
  const cleanupInterval = setInterval(() => store.purgeAll(), 30 * 1000);
  cleanupInterval.unref();

  app.listen(PORT, () => {
    console.log(`ParkShare backend in ascolto su http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
