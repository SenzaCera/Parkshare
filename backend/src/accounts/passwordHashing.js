// accounts/passwordHashing.js
// Hashing password con scrypt, incluso in Node — niente dipendenze
// esterne (bcrypt richiederebbe una compilazione nativa che non è detto
// funzioni ovunque venga distribuito il backend). scrypt è considerato
// sicuro quanto bcrypt per questo uso.

const crypto = require('crypto');

const KEY_LENGTH = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, hash] = storedHash.split(':');
  const candidate = crypto.scryptSync(password, salt, KEY_LENGTH);
  const stored = Buffer.from(hash, 'hex');
  if (candidate.length !== stored.length) return false;
  // Confronto a tempo costante: evita che la differenza di tempo di
  // risposta riveli quanto una password candidata si avvicini a quella
  // corretta (timing attack).
  return crypto.timingSafeEqual(candidate, stored);
}

module.exports = { hashPassword, verifyPassword };
