-- 3.1 (lot 7, BK6) : jetons d'API personnels, pour les scripts et robots d'un groupe qui lisent ou écrivent par /api/v1.
-- Migration additive et idempotente : une table nouvelle (IF NOT EXISTS) et son index, aucune donnée touchée.
-- Un jeton agit au nom de son compte, jamais au-delà : mêmes services, mêmes droits, et seulement ses portées (lecture,
-- écriture d'entrées, gestes sur ses fiches, dés, MJ). Le jeton n'est montré qu'une fois, à sa création : la base ne garde
-- que son empreinte (SHA-256) et ses quatre derniers caractères pour le reconnaître. Révoqué (par le membre ou par un
-- administrateur), expiré ou coupé pour tout le serveur (auth_policy « api.tokens » = « off »), il est refusé.
-- revoked_by : qui l'a révoqué (le membre lui-même ou un administrateur), sans clé étrangère (le journal reste lisible).
-- campaign_id : jeton limité à une campagne (NULL : toutes celles du compte).
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  scopes TEXT NOT NULL,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  last_used_at TEXT,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  revoked_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id, revoked_at);
