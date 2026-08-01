// routes/events.js
const express = require('express');
const { toCell, cellsInRadius } = require('../geohash');

function createEventsRouter(store, { checkParkingLegality, delayedReveal, legalityPolicy = 'reject_not_legal', denylistStore } = {}) {
  const router = express.Router();

  // POST /api/v1/events
  // Body: { lat, lon, dwellMinutes }
  // Riceve lat/lon SOLO per calcolare la cella anonimizzata e verificare la
  // liceità del parcheggio: non vengono mai salvati, loggati né restituiti
  // nella risposta. Nessun corpo della richiesta contiene identificativi
  // di dispositivo/utente: se il client li aggiungesse (es. per errore da
  // un header di libreria HTTP), andrebbero scartati qui esplicitamente.
  router.post('/events', async (req, res) => {
    const { lat, lon, dwellMinutes } = req.body || {};

    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return res.status(400).json({ error: 'lat e lon numerici sono obbligatori' });
    }
    if (dwellMinutes !== undefined && dwellMinutes !== null && typeof dwellMinutes !== 'number') {
      return res.status(400).json({ error: 'dwellMinutes deve essere numerico se presente' });
    }

    let cell;
    try {
      cell = toCell(lat, lon);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    // Controllo del denylist PERMANENTE prima di tutto il resto: è più
    // economico (nessuna chiamata di rete a Overpass) e più autorevole
    // — se la community ha già stabilito che qui non c'è un parcheggio,
    // non ha senso richiederlo di nuovo a un servizio esterno.
    if (await denylistStore?.isBlocked(cell)) {
      return res.status(422).json({
        error: 'questa zona è stata segnalata dalla community come non adatta al parcheggio',
        reason: 'permanently_denylisted',
      });
    }

    // Verifica "è un parcheggio pubblico lecito?" prima di condividere
    // qualunque cosa. Se il controllo non è configurato (ambienti di
    // test/sviluppo senza accesso a Overpass), si procede come 'unknown'.
    let verdict = { verdict: 'unknown', confidence: 'none', reason: 'controllo di liceità non configurato' };
    if (checkParkingLegality) {
      verdict = await checkParkingLegality({ lat, lon });
    }

    if (verdict.verdict === 'not_legal' && legalityPolicy === 'reject_not_legal') {
      return res.status(422).json({
        error: 'la posizione non sembra un parcheggio pubblico lecito',
        reason: verdict.reason,
      });
    }

    const event = store.addEvent(cell, { dwellMinutes: dwellMinutes ?? null });

    // Pianifica la rivelazione ritardata delle coordinate esatte, solo per
    // chi ha impostato quella zona come destinazione — vedi
    // notifications/delayedReveal.js per il perché del ritardo.
    delayedReveal?.schedule({ lat, lon, dwellMinutes: dwellMinutes ?? null, cell, eventId: event.id });

    // Risposta minimale: non conferma nemmeno la cella esatta al mittente,
    // per non trasformare la risposta stessa in una conferma di posizione
    // riutilizzabile altrove.
    return res.status(201).json({ status: 'ok', legality: verdict.verdict });
  });

  // POST /api/v1/events/confirm
  // Body: { cell, eventId, confirmed }
  // Chi arriva fisicamente su un posto segnalato (dalla lista pubblica o
  // da una notifica di destinazione) può confermare o smentire che ci
  // fosse davvero un parcheggio libero. Nessun account, nessun legame con
  // chi ha originariamente segnalato il posto: è un voto sull'EVENTO, non
  // una recensione a una persona.
  //
  // Se le smentite superano una soglia (senza nessuna conferma), la
  // CELLA viene bloccata PER SEMPRE — vedi denylist/permanentDenylistStore.js.
  router.post('/events/confirm', async (req, res) => {
    const { cell, eventId, confirmed } = req.body || {};

    if (typeof cell !== 'string' || typeof eventId !== 'string') {
      return res.status(400).json({ error: 'cell e eventId (stringhe) sono obbligatori' });
    }
    if (typeof confirmed !== 'boolean') {
      return res.status(400).json({ error: 'confirmed (booleano) è obbligatorio' });
    }

    const found = store.recordConfirmation(cell, eventId, confirmed);
    let permanentlyBlocked = false;

    if (found && !confirmed && denylistStore) {
      const counts = store.getEventVoteCounts(cell, eventId);
      if (counts) {
        permanentlyBlocked = await denylistStore.maybeBlockFromEventVotes(cell, counts);
      }
    }

    // Anche se non trovato (es. l'evento è scaduto nel frattempo — il TTL
    // è di pochi minuti) rispondiamo comunque 200: dal punto di vista di
    // chi conferma non è un errore, è solo un dato ormai irrilevante.
    return res.status(200).json({ status: 'ok', found, permanentlyBlocked });
  });

  // GET /api/v1/events/nearby?lat=..&lon=..
  // Ritorna un aggregato per la cella dell'utente + le 8 celle vicine.
  // Anche qui lat/lon in ingresso non vengono mai salvati: servono solo
  // a calcolare quali celle interrogare. Questo è il feed pubblico, a
  // bassa precisione per chiunque lo interroghi — mai coordinate esatte.
  router.get('/events/nearby', (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);

    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return res.status(400).json({ error: 'lat e lon (query string) sono obbligatori' });
    }

    let cell;
    try {
      cell = toCell(lat, lon);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    // Con celle piccole (~38x19m) un solo anello di vicini copre
    // un'area minuscola: allarghiamo la ricerca a 2 anelli (~blocco 5x5)
    // per una lista "posti vicini" ancora utile, senza cambiare la
    // granularità dell'anonimizzazione delle singole celle.
    const cellsToQuery = cellsInRadius(cell, 2);
    const results = store.summarizeCells(cellsToQuery);

    return res.status(200).json({ results });
  });

  return router;
}

module.exports = { createEventsRouter };
