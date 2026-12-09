-- 3.2 (lot 8, AD4) : rôles délégués de l'administration. Un administrateur complet (users.is_admin) peut confier une
-- partie de l'administration à un autre compte, sans lui donner tout le serveur :
--   comptes      : comptes, invitations, double authentification, jetons d'API (jamais un administrateur complet visé)
--   campagnes    : campagnes, adhésions, quotas, droit de créer des campagnes, demandes d'accès des MJ, IA, message à tous
--   sauvegardes  : sauvegardes, restauration ciblée, export et import d'archives de campagne
--   surveillance : tableau de bord, bilan de santé, alertes, journal des erreurs et d'administration
--   moderation   : modérateur d'UNE campagne (campaign_id) : ses membres et ses invitations, rien d'autre
-- Les droits sont vérifiés côté serveur sur chaque route de l'administration (server/lib/roles-admin.js : une route qui
-- n'est rattachée à aucune portée reste réservée à l'administrateur complet).
-- Migration additive et idempotente : une table nouvelle (IF NOT EXISTS) et ses index, aucune donnée touchée.
-- campaign_id : NULL pour une portée de serveur, la campagne pour « moderation » (effacée avec elle).
-- granted_by : sans clé étrangère (le journal d'administration garde qui a donné le rôle).
CREATE TABLE IF NOT EXISTS admin_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
  granted_by TEXT,
  granted_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_roles_unique ON admin_roles(user_id, role, COALESCE(campaign_id, ''));
CREATE INDEX IF NOT EXISTS idx_admin_roles_campaign ON admin_roles(campaign_id);
