// geohash.js
// Wrapper attorno a ngeohash per centralizzare la precisione usata
// per l'anonimizzazione della posizione. Cambiare la precisione qui
// cambia il livello di anonimato in TUTTO il sistema (server + client
// devono usare la STESSA precisione, altrimenti le celle non combaciano).
//
// Tabella indicativa dimensione cella per precisione (all'equatore):
//   6 -> ~1.2km x 0.6km
//   7 -> ~153m  x 153m   <-- default: buon compromesso quartiere/via
//   8 -> ~38m   x 19m    <-- troppo preciso, rischia di essere quasi
//                            equivalente alla posizione esatta
const ngeohash = require('ngeohash');

const DEFAULT_PRECISION = 7;

/**
 * Converte lat/lon in una cella anonima (geohash troncato).
 * Questa è l'UNICA rappresentazione della posizione che il server
 * deve mai vedere o salvare: mai lat/lon esatti.
 */
function toCell(lat, lon, precision = DEFAULT_PRECISION) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || Number.isNaN(lat) || Number.isNaN(lon)) {
    throw new Error('lat/lon non validi');
  }
  return ngeohash.encode(lat, lon, precision);
}

/**
 * Ritorna la cella stessa + le 8 celle adiacenti, utile per query
 * "cosa c'è vicino a me" senza dover conoscere la posizione esatta
 * dell'utente che cerca (anche la query lato client dovrebbe essere
 * fatta sulla cella, non su lat/lon esatti, se si vuole il massimo
 * dell'anonimato anche per chi cerca parcheggio).
 */
function cellWithNeighbors(cell) {
  return [cell, ...ngeohash.neighbors(cell)];
}

module.exports = { toCell, cellWithNeighbors, DEFAULT_PRECISION };
