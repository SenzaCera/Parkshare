// legality/index.js
// Orchestrazione: recupera i dati OSM vicini e li valuta. Se il recupero
// fallisce (rete assente, timeout, Overpass sovraccarico), non blocca la
// segnalazione: ritorna un verdetto 'unknown', lasciando alla policy del
// chiamante decidere se accettare comunque l'evento (vedi routes/events.js).
const { fetchNearbyFeatures } = require('./overpassClient');
const { evaluateParkingLegality } = require('./evaluateParkingLegality');

async function checkParkingLegality({ lat, lon }, opts = {}) {
  try {
    const elements = await fetchNearbyFeatures(lat, lon, opts);
    return evaluateParkingLegality(elements);
  } catch (err) {
    return { verdict: 'unknown', confidence: 'none', reason: `verifica OSM non riuscita: ${err.message}` };
  }
}

module.exports = { checkParkingLegality };
