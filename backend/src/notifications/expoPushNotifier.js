// notifications/expoPushNotifier.js
// Invia notifiche push tramite il servizio gratuito di Expo (funziona per
// app costruite con Expo, senza bisogno di configurare Firebase/APNs a
// parte). Vedi https://docs.expo.dev/push-notifications/sending-notifications/
//
// fetchImpl iniettabile per i test, così non serve una rete reale né un
// vero push token per verificare che il payload sia costruito bene.
//
// Timeout esplicito: l'ho aggiunto dopo aver verificato di persona, in
// questo stesso ambiente di sviluppo, che una richiesta verso un dominio
// esterno irraggiungibile può restare "appesa" a lungo se non le si dà un
// limite di tempo esplicito (overpassClient.js nello stesso progetto ha
// la stessa protezione, per lo stesso motivo).

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const DEFAULT_TIMEOUT_MS = 5000;

function createExpoPushNotifier({ fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  async function sendPushNotification({ to, title, body, data }) {
    if (!to || typeof to !== 'string') {
      throw new Error('push token mancante o non valido');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, title, body, data, priority: 'high' }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Il servizio push di Expo ha risposto con status ${res.status}`);
      }
      return res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  return { sendPushNotification };
}

module.exports = { createExpoPushNotifier, EXPO_PUSH_ENDPOINT };
