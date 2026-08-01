// legality/overpassClient.js
//
// Interroga Overpass API (il servizio di query su dati OpenStreetMap) per
// scoprire cosa c'è vicino a un punto: strade pubbliche, edifici, aree di
// parcheggio mappate. Questo è l'unico modulo che parla con una rete
// esterna in tutto il progetto — deliberatamente isolato qui, con la
// funzione di fetch iniettabile per poterlo testare senza rete reale.
//
// NOTA: l'endpoint overpass-api.de è pubblico e gratuito ma con limiti di
// utilizzo (non pensato per migliaia di richieste/minuto). In produzione
// andrebbe affiancato da una cache locale (es. un estratto OSM della città
// scaricato periodicamente) invece di interrogare Overpass ad ogni evento.

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

/**
 * Costruisce la query Overpass QL per il punto e raggio dati.
 * Richiede: strade (highway), edifici (building), aree/nodi di parcheggio
 * (amenity=parking) entro radiusMeters dal punto.
 */
function buildQuery(lat, lon, radiusMeters) {
  return `[out:json][timeout:10];(
  way(around:${radiusMeters},${lat},${lon})["highway"];
  way(around:${radiusMeters},${lat},${lon})["building"];
  way(around:${radiusMeters},${lat},${lon})["amenity"="parking"];
  node(around:${radiusMeters},${lat},${lon})["amenity"="parking"];
);out tags;`;
}

/**
 * Ritorna l'array di "elements" restituiti da Overpass (ognuno con
 * { type, id, tags }). Lancia un errore se la richiesta fallisce o va in
 * timeout — sta al chiamante decidere la policy (vedi legality/index.js,
 * che in caso di errore ritorna un verdetto 'unknown' invece di bloccare
 * tutto il flusso).
 */
async function fetchNearbyFeatures(lat, lon, { radiusMeters = 20, fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  const query = buildQuery(lat, lon, radiusMeters);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Overpass ha risposto con status ${res.status}`);
    }
    const data = await res.json();
    return data.elements || [];
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fetchNearbyFeatures, buildQuery, OVERPASS_ENDPOINT };
