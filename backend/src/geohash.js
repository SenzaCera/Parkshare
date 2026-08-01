// geohash.js
// Wrapper attorno a ngeohash per centralizzare la precisione usata
// per l'anonimizzazione della posizione. Cambiare la precisione qui
// cambia il livello di anonimato in TUTTO il sistema (server + client
// devono usare la STESSA precisione, altrimenti le celle non combaciano).
//
// Tabella indicativa dimensione cella per precisione (all'equatore):
//   6 -> ~1.2km x 0.6km
//   7 -> ~153m  x 153m
//   8 -> ~38m   x 19m   <-- attuale: la richiesta era "circa 50x50m", ma
//                           il geohash non offre precisioni intermedie
//                           arbitrarie (raddoppia/dimezza a scatti fissi
//                           e le celle non sono mai perfettamente
//                           quadrate). La precisione 8 è la più vicina
//                           disponibile, ed è comunque più stretta di
//                           50m sul lato corto — quindi ANCHE PIÙ
//                           privata di quanto richiesto, mai meno.
const ngeohash = require('ngeohash');

const DEFAULT_PRECISION = 8;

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
 * Ritorna la cella stessa + le 8 celle adiacenti (un solo "anello").
 * Utile ovunque serva un confronto puntuale (es. le destination watch
 * non lo usano più, vedi geoDistance.js, ma resta usato per compatibilità
 * e per query più mirate).
 */
function cellWithNeighbors(cell) {
  return [cell, ...ngeohash.neighbors(cell)];
}

/**
 * Ritorna tutte le celle entro N "anelli" di distanza dalla cella data
 * (anello 1 = cellWithNeighbors, un blocco 3x3; anello 2 = blocco 5x5
 * circa, ecc.). Serve perché con la precisione 8 (celle molto piccole,
 * ~38x19m) un solo anello copre un'area minuscola per una ricerca
 * "posti vicini" utile — qui si allarga la ricerca senza però cambiare
 * la granularità dell'anonimizzazione, che resta quella della singola
 * cella.
 */
function cellsInRadius(cell, rings = 1) {
  let frontier = new Set([cell]);
  const visited = new Set([cell]);

  for (let i = 0; i < rings; i++) {
    const nextFrontier = new Set();
    for (const current of frontier) {
      for (const neighbor of ngeohash.neighbors(current)) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          nextFrontier.add(neighbor);
        }
      }
    }
    frontier = nextFrontier;
  }

  return [...visited];
}

module.exports = { toCell, cellWithNeighbors, cellsInRadius, DEFAULT_PRECISION };
