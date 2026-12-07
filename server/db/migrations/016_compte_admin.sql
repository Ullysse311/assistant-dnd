-- 2.8 (lot 7, A9 + A10 + A12) : suivi de l'IA et de son coût, suppression de son compte, tableau de bord de
-- l'administrateur. Migration additive : une colonne nouvelle sur users et une sur campaign_quotas (NULL partout :
-- rien ne change pour les comptes et campagnes existants), trois tables nouvelles (IF NOT EXISTS). Aucune donnée touchée.

-- Compte supprimé (par son titulaire, ou par l'administrateur) : la ligne reste pour que le contenu commun qu'il a
-- écrit garde un auteur, rendu anonyme (« Ancien membre ») ; identifiant de connexion remplacé, adresse, mot de passe,
-- préférences effacés. NULL : compte actif (ou seulement bloqué).
ALTER TABLE users ADD COLUMN deleted_at TEXT;

-- Plafond mensuel de la campagne en coût estimé (centièmes de dollar US), réglé par l'administrateur à côté des quotas
-- de la 2.6 (place, requêtes). NULL : sans plafond de coût.
ALTER TABLE campaign_quotas ADD COLUMN ai_cost_cents INTEGER;

-- Journal détaillé des appels réussis à l'IA dans l'appli : membre, campagne, jour local de la campagne (AAAA-MM-JJ),
-- mode, modèle, clé qui a payé (user : clé personnelle du membre ; campaign : clé de la campagne ; server : clé du
-- serveur ; jamais la clé elle-même) et jetons lus dans la réponse de l'API. Ni question ni réponse. Gardé 13 mois.
-- user_id sans clé étrangère : un compte supprimé reste relié (« Ancien membre ») ; ses lignes payées par sa propre
-- clé sont effacées avec lui.
CREATE TABLE IF NOT EXISTS ai_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT,
  day TEXT NOT NULL,
  mode TEXT,
  model TEXT NOT NULL,
  key_source TEXT NOT NULL CHECK (key_source IN ('user', 'campaign', 'server')),
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_campaign ON ai_calls(campaign_id, day);
CREATE INDEX IF NOT EXISTS idx_ai_calls_user ON ai_calls(user_id, day);

-- Prix réglés par l'administrateur, en dollars US par million de jetons, pour un modèle (identifiant exact). Pas de
-- ligne : estimation par défaut de shared/aicost.js. Sert seulement à estimer un coût ; aucune requête réseau.
CREATE TABLE IF NOT EXISTS ai_prices (
  model TEXT PRIMARY KEY,
  input_usd REAL NOT NULL,
  output_usd REAL NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- Plafond mensuel réglé par le MJ de la campagne (requêtes et / ou coût estimé en centièmes de dollar US) sur la clé de
-- la campagne ou du serveur. S'ajoute aux quotas de l'administrateur : le plus strict s'applique. La clé personnelle
-- d'un joueur n'y compte jamais. Pas de ligne : aucun plafond du MJ.
CREATE TABLE IF NOT EXISTS ai_caps (
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
  calls INTEGER,
  cost_cents INTEGER,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
