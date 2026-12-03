-- 2.0 (chantier C) : journal d'administration, liens de réinitialisation du mot de passe, jetons « écran de table ».
-- Migration additive et idempotente : seulement des tables et index nouveaux (IF NOT EXISTS), aucune donnée touchée.

-- Journal d'administration : qui a fait quoi, sur qui, quand. Sans clé étrangère : une ligne survit à tout
-- (compte, campagne ou invitation supprimés) ; les noms utiles au lecteur sont recopiés dans detail.
-- actor_id NULL = la ligne de commande du serveur (scripts/admin.mjs).
CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  campaign_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit(created_at, id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit(target_user_id, id);

-- Lien de réinitialisation du mot de passe créé par un administrateur : à usage unique, seul le hachage est gardé,
-- affiché une seule fois (comme les invitations). Un nouveau lien remplace le précédent encore valable.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- Jeton « affichage » d'une campagne (écran de table, télévision) : lecture seule, droits au plus ceux d'un invité,
-- créé et révoqué par un MJ. Seul le hachage est gardé ; la référence publique est le début du hachage.
CREATE TABLE IF NOT EXISTS display_tokens (
  token_hash TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_display_tokens_campaign ON display_tokens(campaign_id);
