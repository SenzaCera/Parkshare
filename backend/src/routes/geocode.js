// routes/geocode.js
const express = require('express');
const { searchAddress } = require('../geocoding/nominatimClient');

function createGeocodeRouter({ search = searchAddress } = {}) {
  const router = express.Router();

  // GET /api/v1/geocode?q=<indirizzo>
  // Nessun dato personale coinvolto: la query è un indirizzo generico
  // digitato dall'utente, non collegato a un account o a un dispositivo.
  router.get('/geocode', async (req, res) => {
    const q = req.query.q;
    if (typeof q !== 'string' || q.trim().length === 0) {
      return res.status(400).json({ error: 'parametro q (testo da cercare) obbligatorio' });
    }

    try {
      const results = await search(q);
      return res.status(200).json({ results });
    } catch (err) {
      // Fail-open, stesso principio già usato per Overpass: un
      //'indisponibile' del servizio di geocoding non deve rompere
      // l'esperienza, l'utente può sempre ripiegare su "usa la mia
      // posizione attuale".
      console.warn('[geocode] ricerca fallita:', err.message);
      return res.status(200).json({ results: [] });
    }
  });

  return router;
}

module.exports = { createGeocodeRouter };
