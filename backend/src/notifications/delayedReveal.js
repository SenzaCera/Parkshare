// notifications/delayedReveal.js
//
// QUESTO È IL MECCANISMO DI PRIVACY PIÙ IMPORTANTE DI QUESTA FEATURE.
//
// Il resto del sistema mostra a TUTTI solo la cella anonimizzata
// (~150x150m, vedi geohash.js). Questa feature invece manda le
// COORDINATE ESATTE a un utente specifico che ha impostato quella zona
// come destinazione. Per farlo senza trasformare l'app in uno strumento
// di sorveglianza in tempo reale, aggiungiamo un ritardo deliberato
// ("periodo lecito di attesa") prima di rivelare la posizione esatta:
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
// Ulteriori vincoli di design:
// - Le coordinate esatte esistono SOLO nella chiusura di questo timer,
//   mai scritte su disco/log/store persistente.
// - Vengono inviate SOLO a chi ha esplicitamente registrato quella zona
//   come propria destinazione (mai un broadcast pubblico delle coordinate
//   esatte a chiunque sia nei paraggi).
// - Dopo l'invio (o in assenza di destinatari) il riferimento alle
//   coordinate esatte viene scartato: non c'è modo di richiederle di nuovo.

const DEFAULT_DELAY_MS = 90 * 1000; // 90 secondi

function createDelayedRevealService({ subscriptionStore, notifier, delayMs = DEFAULT_DELAY_MS }) {
  const pendingTimers = new Set();

  /**
   * Pianifica la rivelazione ritardata delle coordinate esatte ai soli
   * utenti che hanno una destination watch attiva su quella zona.
   */
  function schedule({ lat, lon, dwellMinutes, cell, eventId }) {
    const timer = setTimeout(async () => {
      pendingTimers.delete(timer);

      const matches = subscriptionStore.findMatching(lat, lon);
      for (const watch of matches) {
        try {
          await notifier.sendPushNotification({
            to: watch.pushToken,
            title: 'Posto libero vicino alla tua destinazione',
            body:
              dwellMinutes != null
                ? `Un posto si è liberato (occupato per ${dwellMinutes} min). Apri l'app per le indicazioni.`
                : "Un posto si è liberato vicino alla tua destinazione.",
            // cell + eventId permettono all'app, una volta arrivati sul
            // posto, di confermare o smentire se c'era davvero un
            // parcheggio libero (POST /api/v1/events/confirm). Non sono
            // dati aggiuntivi rispetto a quello che l'app riceve già:
            // sono solo un modo per riferirsi a QUESTO evento specifico.
            data: { lat, lon, dwellMinutes, cell, eventId },
          });
        } catch (err) {
          // Un fallimento di invio a un utente non deve bloccare gli altri.
          console.warn('[delayedReveal] invio notifica fallito:', err.message);
        }
      }
      // Da qui in poi lat/lon/dwellMinutes non sono più raggiungibili da
      // nessun'altra parte del sistema: nessuno stato persistente li
      // conserva.
    }, delayMs);

    pendingTimers.add(timer);
    return timer;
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

module.exports = { createDelayedRevealService, DEFAULT_DELAY_MS };
