-- db/schema.sql
--
-- Solo due tabelle: sono le uniche due cose nel sistema per cui "per
-- sempre" è un requisito vero, non solo comodo. Tutto il resto (eventi,
-- destination watch, sessioni) resta volutamente in memoria: sono dati
-- che durano minuti/ore per progetto, e forzarli in un database non
-- aggiungerebbe robustezza reale, solo latenza su un percorso caldo.

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'free',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- L'email è già UNIQUE (quindi indicizzata), ma un indice esplicito
-- rende l'intento leggibile e resta corretto anche se in futuro la
-- UNIQUE venisse rimossa per qualche motivo.
CREATE INDEX IF NOT EXISTS idx_accounts_email ON accounts (email);

CREATE TABLE IF NOT EXISTS denylisted_cells (
  cell TEXT PRIMARY KEY,
  blocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
