-- 2.6 (lot 5, A13 + A8) : campagnes — MJ autonomes, quotas par campagne et cycle de vie (archiver, cloner, transmettre,
-- exporter vers un autre serveur). Migration additive : trois colonnes nouvelles sur campaigns (NULL pour toutes les
-- campagnes existantes : actives, sans créateur connu) et quatre tables nouvelles (IF NOT EXISTS). Aucune donnée touchée.

-- Archivage : une campagne finie passe en lecture seule pour tous (archived_at, et qui l'a archivée).
-- created_by : compte qui a créé la campagne (compte du nombre de campagnes actives d'un MJ autonome).
ALTER TABLE campaigns ADD COLUMN archived_at TEXT;
ALTER TABLE campaigns ADD COLUMN archived_by TEXT;
ALTER TABLE campaigns ADD COLUMN created_by TEXT;
CREATE INDEX IF NOT EXISTS idx_campaigns_created_by ON campaigns(created_by, archived_at);

-- Droit « peut créer des campagnes », donné par l'administrateur à un compte (retiré : la ligne disparaît, les
-- campagnes déjà créées restent). max_campaigns : campagnes actives (non archivées) créées par ce compte, au plus.
-- storage_mb, ai_calls, ai_period : quotas appliqués à chaque campagne qu'il crée (NULL : sans limite ; ai_calls 0 :
-- aucune requête IA payée par la clé de la campagne ou du serveur).
CREATE TABLE IF NOT EXISTS campaign_creators (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  max_campaigns INTEGER NOT NULL DEFAULT 1,
  storage_mb INTEGER,
  ai_calls INTEGER,
  ai_period TEXT NOT NULL DEFAULT 'month',
  granted_by TEXT,
  granted_at TEXT NOT NULL
);

-- Quotas d'une campagne, réglés par l'administrateur (pas de ligne : sans limite, comme avant la 2.6).
-- storage_mb : place des fichiers envoyés ; ai_calls par ai_period (day | month) : requêtes IA sur une clé partagée.
CREATE TABLE IF NOT EXISTS campaign_quotas (
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
  storage_mb INTEGER,
  ai_calls INTEGER,
  ai_period TEXT NOT NULL DEFAULT 'month',
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- Requêtes IA d'une campagne par jour (date locale de la campagne, AAAA-MM-JJ) : seulement celles payées par la clé
-- de la campagne ou du serveur (la clé d'un joueur ne compte pas). Ni compte ni contenu : un nombre par jour.
CREATE TABLE IF NOT EXISTS ai_usage (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, day)
) WITHOUT ROWID;

-- Accord d'un membre pour que ses données privées de la campagne (notes privées, personnages, jets privés, lignes et
-- voiles, fichiers privés) partent dans une archive d'export vers un autre serveur. Sans ligne : elles ne partent pas.
CREATE TABLE IF NOT EXISTS export_consents (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);
