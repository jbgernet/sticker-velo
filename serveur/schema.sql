-- Base D1. Toutes les dates sont en secondes (epoch).
CREATE TABLE IF NOT EXISTS comptes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  sel TEXT NOT NULL,
  hache TEXT NOT NULL,
  cree INTEGER NOT NULL,
  acces_fin INTEGER            -- NULL : jamais payé
);
CREATE TABLE IF NOT EXISTS sessions (
  hache TEXT PRIMARY KEY,
  compte TEXT NOT NULL,
  cree INTEGER NOT NULL,
  expire INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_compte ON sessions(compte);
CREATE TABLE IF NOT EXISTS jetons (  -- mot de passe oublié
  hache TEXT PRIMARY KEY,
  compte TEXT NOT NULL,
  expire INTEGER NOT NULL
);
-- Conservés même si le compte est supprimé (obligation comptable), sans l'e-mail.
CREATE TABLE IF NOT EXISTS paiements (
  id TEXT PRIMARY KEY,         -- identifiant de la session Stripe Checkout
  compte TEXT NOT NULL,
  intention TEXT,              -- payment_intent, pour retrouver un remboursement
  centimes INTEGER NOT NULL,
  cree INTEGER NOT NULL,
  applique INTEGER NOT NULL DEFAULT 0,
  rembourse INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS paiements_intention ON paiements(intention);
CREATE TABLE IF NOT EXISTS essais (  -- limite de tentatives
  cle TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  expire INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gratuits (  -- stickers gratuits, par appareil (a:) ou par compte (c:)
  cle TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
