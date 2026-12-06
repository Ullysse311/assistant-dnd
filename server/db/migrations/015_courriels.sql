-- 2.7 (lot 6, A6 + A7) : courriels facultatifs (adresse vérifiée, préférences, mot de passe oublié) et message à tous.
-- Migration additive : deux colonnes nouvelles (NULL pour toutes les lignes existantes : rien ne change) et trois
-- tables nouvelles (IF NOT EXISTS). Aucune donnée touchée. Sans SMTP_URL, aucune de ces tables ne reçoit de courriel.

-- Adresse vérifiée : date à laquelle le lien reçu à cette adresse a été ouvert. NULL : adresse saisie avant la 2.7
-- (ou jamais vérifiée) : elle ne reçoit aucun courriel.
ALTER TABLE users ADD COLUMN email_verified_at TEXT;

-- Lien de vérification d'une adresse (envoyé à cette adresse) : usage unique, seul le hachage du jeton est gardé.
-- L'adresse du compte ne change qu'à l'ouverture du lien. Un nouveau lien remplace le précédent encore valable.
CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user ON email_verifications(user_id);

-- Préférences de courriel d'un compte (pas de ligne : rien) : résumé de la semaine, rappels par courriel (seulement
-- si aucune notification push n'est active), date du dernier résumé envoyé.
CREATE TABLE IF NOT EXISTS mail_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  digest INTEGER NOT NULL DEFAULT 0,
  reminders INTEGER NOT NULL DEFAULT 0,
  digest_sent_at TEXT,
  updated_at TEXT NOT NULL
);

-- Lien de réinitialisation demandé par le membre lui-même (« Mot de passe oublié », envoyé par courriel) : via =
-- 'email'. NULL : lien créé par un administrateur ou en ligne de commande (comme avant la 2.7). Un lien demandé par
-- courriel ne remplace jamais celui d'un administrateur.
ALTER TABLE password_resets ADD COLUMN via TEXT;

-- Message à tous (bandeau) : posé par un administrateur pour tout le serveur (campaign_id NULL) ou par un MJ pour sa
-- campagne. Un seul message actif par portée : un nouveau remplace l'ancien (removed_at). ends_at : fin facultative.
CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'info',
  text TEXT NOT NULL,
  ends_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_announcements_scope ON announcements(campaign_id, removed_at);
