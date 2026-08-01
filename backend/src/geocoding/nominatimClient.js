// geocoding/nominatimClient.js
//
// Cerca un indirizzo testuale e lo trasforma in coordinate, usando
// Nominatim (il servizio di geocoding di OpenStreetMap) — stessa fonte
// dati già usata per la verifica di liceità (legality/overpassClient.js),
// scelta apposta per coerenza e perché non richiede una chiave API.
//
// Nominatim ha una policy d'uso pubblica da rispettare (non opzionale):
// https://operations.osmfoundation.org/policies/nominatim/
//   - richiede uno User-Agent che identifichi l'applicazione (non un
//     User-Agent generico da libreria HTTP)
//   - scoraggia traffico eccessivo — per questo il debounce lato client
//     (vedi mobile/src/screens/DestinationScreen.js) non è solo UX, è
//     anche un modo per restare entro un uso corretto del servizio
//   - per un volume di query alto in produzione, valuta un provider a
//     pagamento (Google Places, Mapbox) o un'istanza Nominatim
//     self-hosted — onestà da tenere a mente se l'app cresce.

const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'ParkShare/1.0 (app di condivisione parcheggi; contatto: da-impostare@esempio.com)';

async function searchAddress(
  query,
  {
    fetchImpl = fetch,
    nominatimUrl = DEFAULT_NOMINATIM_URL,
    timeoutMs = 5000,
    limit = 5,
    countryCodes = 'it', // vedi nota sotto: l'app è pensata per il mercato italiano
  } = {}
) {
  if (typeof query !== 'string' || query.trim().length < 3) {
    // Meno di 3 caratteri: query troppo corta per dare risultati
    // sensati, non ha senso interrogare il servizio.
    return [];
  }

  const params = new URLSearchParams({
    q: query.trim(),
    format: 'json',
    limit: String(limit),
    addressdetails: '0',
  });
  // countryCodes = null/'' per una ricerca globale, senza restrizione di
  // paese — di default limitiamo all'Italia perché l'app è pensata per
  // quel mercato (vedi le altre scelte già fatte nel progetto), ma è
  // facilmente disattivabile passando countryCodes: null.
  if (countryCodes) params.set('countrycodes', countryCodes);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(`${nominatimUrl}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Nominatim ha risposto con status ${res.status}`);
    }
    const data = await res.json();
    return data.map((item) => ({
      label: item.display_name,
      lat: parseFloat(item.lat),
      lon: parseFloat(item.lon),
    }));
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { searchAddress, DEFAULT_NOMINATIM_URL, USER_AGENT };
