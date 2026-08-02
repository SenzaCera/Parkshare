// geocoding/nominatimClient.js
//
// Cerca un indirizzo testuale e lo trasforma in coordinate.
//
// PROBLEMA REALE riscontrato in produzione (non solo teorico): Nominatim
// (il servizio pubblico gratuito di OpenStreetMap) spesso blocca o
// limita il traffico proveniente da IP di datacenter condivisi — quelli
// di Render, Railway, Heroku, ecc. — indipendentemente da quanto poco
// lo usi: ha risposto con HTTP 429 anche a singole richieste di prova.
// Non è un bug del nostro codice, è la policy d'uso di Nominatim
// (https://operations.osmfoundation.org/policies/nominatim/), pensata
// per un servizio pubblico gratuito, non per traffico da server.
//
// Soluzione: se è impostata la variabile d'ambiente LOCATIONIQ_API_KEY,
// usa LocationIQ (https://locationiq.com) — un servizio esplicitamente
// "Nominatim-compatible" (stesso formato di query e risposta, cambia
// solo l'URL base + una chiave), con un piano gratuito di 5.000
// richieste/giorno pensato apposta per funzionare da server/datacenter,
// dove Nominatim pubblico invece blocca. Senza la chiave, ripiega su
// Nominatim pubblico — comodo per lo sviluppo locale da una rete
// residenziale, dove il blocco IP non si presenta.

const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const DEFAULT_LOCATIONIQ_URL = 'https://us1.locationiq.com/v1/search';
const USER_AGENT = 'ParkShare/1.0 (app di condivisione parcheggi; contatto: da-impostare@esempio.com)';

async function searchAddress(
  query,
  {
    fetchImpl = fetch,
    apiKey = process.env.LOCATIONIQ_API_KEY,
    baseUrl,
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

  const url = baseUrl || (apiKey ? DEFAULT_LOCATIONIQ_URL : DEFAULT_NOMINATIM_URL);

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
  if (apiKey) params.set('key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(`${url}?${params}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      const provider = apiKey ? 'LocationIQ' : 'Nominatim';
      throw new Error(`${provider} ha risposto con status ${res.status}`);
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

module.exports = { searchAddress, DEFAULT_NOMINATIM_URL, DEFAULT_LOCATIONIQ_URL, USER_AGENT };
