// legality/evaluateParkingLegality.js
//
// Funzione pura: riceve gli "elements" OSM già recuperati (vedi
// overpassClient.js) e ritorna un verdetto. Separata dal fetch di rete
// apposta per essere testabile con dati finti (fixture), senza bisogno
// di una vera chiamata a Overpass.
//
// Il verdetto ha sempre tre parti:
//   verdict: 'legal' | 'not_legal' | 'unknown'
//   confidence: 'high' | 'medium' | 'low' | 'none'
//   reason: spiegazione leggibile, utile per debug/log
//
// IMPORTANTE — limiti onesti di questa euristica:
// - Si basa sulla completezza dei dati OpenStreetMap, che varia molto da
//   città a città e da paese a paese. In una zona mappata male, il
//   verdetto più probabile è 'unknown', non un falso 'legal'/'not_legal'.
// - Non conosce orari (es. strisce blu a pagamento in certe fasce orarie,
//   ZTL attive solo di giorno): è un filtro "è plausibilmente uno stallo
//   pubblico", non "puoi parcheggiare qui adesso senza multa".
// - Va trattata come un filtro per ridurre il rumore (passi carrai,
//   parcheggi privati), non come fonte di verità legale assoluta.

const ORDINARY_STREET_TYPES = ['residential', 'unclassified', 'tertiary', 'living_street'];

function hasForbiddenParkingLane(tags) {
  return Object.keys(tags).some(
    (k) => k.startsWith('parking:lane') && (tags[k] === 'no_parking' || tags[k] === 'no')
  );
}

function hasAllowedParkingLane(tags) {
  return Object.keys(tags).some(
    (k) => k.startsWith('parking:lane') && tags[k] !== 'no_parking' && tags[k] !== 'no'
  );
}

function evaluateParkingLegality(elements = []) {
  const withTags = elements.filter((e) => e && e.tags);
  const buildings = withTags.filter((e) => e.tags.building);
  const parkingAreas = withTags.filter((e) => e.tags.amenity === 'parking');
  const streets = withTags.filter((e) => e.tags.highway);

  // 1. Area di parcheggio esplicitamente privata/riservata mappata vicino
  const privateParkingArea = parkingAreas.find((e) =>
    ['private', 'customers', 'permit', 'permissive'].includes(e.tags.access)
  );
  if (privateParkingArea) {
    return {
      verdict: 'not_legal',
      confidence: 'high',
      reason: 'area di parcheggio privata/riservata mappata nelle vicinanze',
    };
  }

  // 2. Nessuna strada pubblica nelle vicinanze ma presenza di edifici:
  //    probabile cortile/passo carraio/proprietà privata.
  if (streets.length === 0 && buildings.length > 0) {
    return {
      verdict: 'not_legal',
      confidence: 'medium',
      reason: 'nessuna strada pubblica nelle vicinanze, ma è presente un edificio: probabile proprietà privata',
    };
  }

  // 3. Area di parcheggio pubblica (o senza restrizioni esplicite) mappata
  const publicParkingArea = parkingAreas.find(
    (e) => !e.tags.access || ['yes', 'public'].includes(e.tags.access)
  );
  if (publicParkingArea) {
    return { verdict: 'legal', confidence: 'high', reason: 'area di parcheggio pubblica mappata nelle vicinanze' };
  }

  // 4. Stalli su strada esplicitamente mappati (parking:lane:*)
  const streetWithAllowedLane = streets.find((e) => hasAllowedParkingLane(e.tags));
  if (streetWithAllowedLane) {
    return { verdict: 'legal', confidence: 'high', reason: 'stalli di parcheggio su strada mappati esplicitamente' };
  }

  const streetWithForbiddenLane = streets.find((e) => hasForbiddenParkingLane(e.tags));
  if (streetWithForbiddenLane) {
    return {
      verdict: 'not_legal',
      confidence: 'medium',
      reason: 'la via ha una restrizione esplicita di sosta (parking:lane=no_parking)',
    };
  }

  // 5. Strada pubblica "ordinaria" senza indicazioni contrarie: ipotesi
  //    debole ma ragionevole che il bordo strada sia generalmente
  //    tollerato per la sosta, in assenza di dati più specifici.
  const ordinaryStreet = streets.find((e) => ORDINARY_STREET_TYPES.includes(e.tags.highway));
  if (ordinaryStreet) {
    return {
      verdict: 'legal',
      confidence: 'low',
      reason: 'via residenziale/ordinaria senza divieti espliciti mappati',
    };
  }

  return { verdict: 'unknown', confidence: 'none', reason: 'dati OpenStreetMap insufficienti per questa posizione' };
}

module.exports = { evaluateParkingLegality, ORDINARY_STREET_TYPES };
