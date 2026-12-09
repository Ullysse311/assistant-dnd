-- 3.2 (lot 8, AD7) : demandes d'accès des MJ. Un compte qui veut héberger sa campagne sur ce serveur remplit une
-- demande (nom de la campagne envisagée, nombre de joueurs, un mot) ; l'administrateur (ou un co-administrateur
-- « campagnes ») l'accepte en un geste avec les quotas proposés (droit de créer des campagnes : nombre de campagnes,
-- place, requêtes IA, table campaign_creators de la migration 013) ou la refuse avec un mot. Le demandeur est prévenu
-- dans l'appli (notification hors campagne) et par courriel si les courriels sont configurés et son adresse vérifiée.
-- Migration additive et idempotente : une table nouvelle (IF NOT EXISTS) et ses index, aucune donnée touchée.
-- status : pending | accepted | refused | cancelled ; une seule demande en attente par compte (index partiel).
-- quotas : JSON des quotas donnés à l'acceptation ; decided_by sans clé étrangère (le journal reste lisible).
CREATE TABLE IF NOT EXISTS access_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_name TEXT NOT NULL,
  players INTEGER,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reply TEXT,
  quotas TEXT,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_access_requests_status ON access_requests(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_requests_pending ON access_requests(user_id) WHERE status = 'pending';
