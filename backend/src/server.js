// server.js
const express = require('express');
const cors = require('cors');
const { AnonymizedEventStore } = require('./store');
const { DestinationWatchStore } = require('./subscriptions/destinationWatchStore');
const { PermanentDenylistStore } = require('./denylist/permanentDenylistStore');
const { AccountStore } = require('./accounts/accountStore');
const { SessionStore } = require('./accounts/sessionStore');
const { createExpoPushNotifier } = require('./notifications/expoPushNotifier');
const { createDelayedRevealService } = require('./notifications/delayedReveal');
const { checkParkingLegality } = require('./legality');
const { createEventsRouter } = require('./routes/events');
const { createDestinationWatchesRouter } = require('./routes/destinationWatches');
const { createAccountsRouter } = require('./routes/accounts');
const { createGeocodeRouter } = require('./routes/geocode');

function createApp({
  store = new AnonymizedEventStore(),
  subscriptionStore = new DestinationWatchStore(),
  denylistStore = new PermanentDenylistStore(),
  accountStore = new AccountStore(),
  sessionStore = new SessionStore(),
  notifier = createExpoPushNotifier(),
  delayMs,
  premiumDelayMs,
  legalityCheck = checkParkingLegality,
  legalityPolicy = 'reject_not_legal',
  geocodeSearch,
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
    ...(premiumDelayMs !== undefined ? { premiumDelayMs } : {}),
  });

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  app.use(
    '/api/v1',
    createEventsRouter(store, {
      checkParkingLegality: legalityCheck,
      delayedReveal,
      legalityPolicy,
      denylistStore,
    })
  );
  app.use('/api/v1', createDestinationWatchesRouter(subscriptionStore, { accountStore, sessionStore }));
  app.use('/api/v1', createAccountsRouter({ accountStore, sessionStore }));
  app.use('/api/v1', createGeocodeRouter({ ...(geocodeSearch ? { search: geocodeSearch } : {}) }));

  return { app, store, subscriptionStore, denylistStore, accountStore, sessionStore, delayedReveal };
}

if (require.main === module) {
  // Bootstrap asincrono: se DATABASE_URL è impostata (Render/Railway/
  // Supabase/Neon la impostano da soli quando colleghi un database),
  // usa Postgres per gli account e il denylist permanente — le uniche
  // due cose per cui "per sempre" è un requisito vero. Senza
  // DATABASE_URL (sviluppo locale senza Postgres configurato), ripiega
  // sulle versioni su file di createApp(), con un avviso esplicito:
  // comodo per provare l'app subito, ma non adatto a un uso reale
  // continuativo (vedi README, sezione "Database").
  (async () => {
    let accountStore;
    let denylistStore;

    if (process.env.DATABASE_URL) {
      const { createPool } = require('./db/pool');
      const { migrate } = require('./db/migrate');
      const { PgAccountStore } = require('./accounts/pgAccountStore');
      const { PgDenylistStore } = require('./denylist/pgDenylistStore');

      const pool = createPool();
      await migrate(pool);
      accountStore = new PgAccountStore({ pool });
      denylistStore = new PgDenylistStore({ pool });
      console.log('Database Postgres collegato: account e denylist permanente sono persistenti per davvero.');
    } else {
      console.warn(
        'DATABASE_URL non impostata: account e denylist permanente usano file locali, che NON ' +
          'sopravvivono in modo affidabile ai riavvii su piattaforme come Render free. ' +
          'Va bene per provare l\'app, non per un uso reale continuativo — vedi README, sezione "Database".'
      );
    }

    const { app, store } = createApp({
      ...(accountStore ? { accountStore } : {}),
      ...(denylistStore ? { denylistStore } : {}),
    });
    const PORT = process.env.PORT || 3000;

    // Pulizia periodica: rimuove eventi scaduti anche dalle celle che
    // nessuno sta interrogando (altrimenti resterebbero in memoria fino
    // alla prossima query su quella cella).
    const cleanupInterval = setInterval(() => store.purgeAll(), 30 * 1000);
    cleanupInterval.unref();

    app.listen(PORT, () => {
      console.log(`ParkShare backend in ascolto su http://localhost:${PORT}`);
    });
  })().catch((err) => {
    console.error('Avvio del backend fallito:', err);
    process.exit(1);
  });
}

module.exports = { createApp };
