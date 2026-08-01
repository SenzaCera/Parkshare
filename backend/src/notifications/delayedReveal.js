// notifications/delayedReveal.js
//
// QUESTO È IL MECCANISMO DI PRIVACY PIÙ IMPORTANTE DI QUESTA FEATURE.
//
// Il resto del sistema mostra a TUTTI solo la cella anonimizzata
// (vedi geohash.js). Questa feature invece manda le COORDINATE ESATTE
// a un utente specifico che ha impostato quella zona come destinazione.
// Per farlo senza trasformare l'app in uno strumento di sorveglianza in
// tempo reale, aggiungiamo un ritardo deliberato ("periodo lecito di
// attesa") prima di rivelare la posizione esatta:
//
//   Senza ritardo: qualcuno vicino potrebbe correlare "notifica arrivata
//   ORA per queste coordinate esatte" con "quella persona sta salendo in
//   auto proprio ORA in quel punto" — cioè osservare in tempo reale CHI
//   sta lasciando il posto. Questo è esattamente il tipo di
//   deanonimizzazione che il resto del sistema cerca di evitare.
//
//   Con un ritardo (default 90 secondi, configurabile), quando le
//   coordinate esatte vengono rivelate il conducente se n'è quasi
//   certamente già andato: chi riceve la notifica può navigare fino al
//   posto, ma non può usarla per osservare/identificare la persona che
//   lo ha lasciato in tempo reale.
//
// Account 'premium': ricevono la notifica dopo un ritardo molto più
// breve (default 15s). ONESTÀ SU QUESTO COMPROMESSO: un ritardo più
// corto riduce (non azzera) la protezione dalla deanonimizzazione
// descritta sopra — chi paga ottiene le coordinate più vicino al
// momento reale dell'evento. È una scelta di prodotto deliberata, non
// un effetto collaterale non considerato: va comunicata chiaramente
// agli utenti premium, non nascosta.
//
// Ulteriori vincoli di design:
// - Le coordinate esatte esistono SOLO nella chiusura di questi timer,
//   mai scritte su disco/log/store persistente.
// - Vengono inviate SOLO a chi ha esplicitamente registrato quella zona
//   come propria destinazione (mai un broadcast pubblico delle coordinate
//   esatte a chiunque sia nei paraggi).
// - Ogni destinatario riceve la notifica una sola volta (deduplicato per
//   pushToken), anche se corrisponde a entrambe le finestre di invio.

const DEFAULT_DELAY_MS = 90 * 1000; // 90 secondi (free)
const DEFAULT_PREMIUM_DELAY_MS = 15 * 1000; // 15 secondi (premium)

function createDelayedRevealService({
  subscriptionStore,
  notifier,
  delayMs = DEFAULT_DELAY_MS,
  premiumDelayMs = DEFAULT_PREMIUM_DELAY_MS,
}) {
  const pendingTimers = new Set();

  function buildNotificationPayload(pushToken, { lat, lon, dwellMinutes, cell, eventId }) {
    return {
      to: pushToken,
      title: 'Posto libero vicino alla tua destinazione',
      body:
        dwellMinutes != null
          ? `Un posto si è liberato (occupato per ${dwellMinutes} min). Non è una prenotazione: tocca per le indicazioni, il posto potrebbe non essere più disponibile all'arrivo.`
          : "Un posto si è liberato vicino alla tua destinazione. Non è una prenotazione: tocca per le indicazioni, potrebbe non essere più disponibile all'arrivo.",
      // cell + eventId permettono all'app, una volta arrivati sul
      // posto, di confermare o smentire se c'era davvero un
      // parcheggio libero (POST /api/v1/events/confirm). Non sono
      // dati aggiuntivi rispetto a quello che l'app riceve già: sono
      // solo un modo per riferirsi a QUESTO evento specifico.
      data: { lat, lon, dwellMinutes, cell, eventId },
    };
  }

  /**
   * Pianifica la rivelazione ritardata delle coordinate esatte ai soli
   * utenti che hanno una destination watch attiva su quella zona.
   */
  function schedule(eventInfo) {
    const { lat, lon } = eventInfo;
    const notifiedPushTokens = new Set();

    const scheduleForTier = (delay, matchesTier) => {
      const timer = setTimeout(async () => {
        pendingTimers.delete(timer);

        const matches = subscriptionStore
          .findMatching(lat, lon)
          .filter((watch) => matchesTier(watch.tier) && !notifiedPushTokens.has(watch.pushToken));

        for (const watch of matches) {
          notifiedPushTokens.add(watch.pushToken);
          try {
            await notifier.sendPushNotification(buildNotificationPayload(watch.pushToken, eventInfo));
          } catch (err) {
            // Un fallimento di invio a un utente non deve bloccare gli altri.
            console.warn('[delayedReveal] invio notifica fallito:', err.message);
          }
        }
      }, delay);

      pendingTimers.add(timer);
      return timer;
    };

    // Prima finestra, breve: solo account premium.
    scheduleForTier(premiumDelayMs, (tier) => tier === 'premium');
    // Seconda finestra, standard: tutti quelli non ancora notificati
    // (i free, e in via di sicurezza anche eventuali premium sfuggiti
    // alla prima finestra per un timing particolare).
    scheduleForTier(delayMs, () => true);

    // Da qui in poi lat/lon/dwellMinutes esistono solo dentro le
    // closure dei timer sopra: nessuno stato persistente li conserva.
  }

  /** Ferma tutti i timer pendenti (utile per test e shutdown pulito). */
  function cancelAll() {
    for (const timer of pendingTimers) clearTimeout(timer);
    pendingTimers.clear();
  }

  /** Solo per i test/debug. */
  function _pendingCount() {
    return pendingTimers.size;
  }

  return { schedule, cancelAll, _pendingCount };
}

module.exports = { createDelayedRevealService, DEFAULT_DELAY_MS, DEFAULT_PREMIUM_DELAY_MS };
