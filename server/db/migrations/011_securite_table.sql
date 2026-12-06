-- 2.3 (lot « Soirée de jeu », M4) : outils de sécurité à la table. Migration additive et idempotente : trois tables
-- nouvelles et un index (IF NOT EXISTS), aucune donnée existante touchée.

-- Lignes (à ne jamais voir en jeu) et voiles (hors champ seulement) de chaque membre, pour une campagne. La table (MJ
-- compris) n'en lit qu'une synthèse sans nom (services/safety.js) ; seul le membre relit et modifie les siennes.
CREATE TABLE IF NOT EXISTS safety_limits (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  lines TEXT NOT NULL DEFAULT '[]',
  veils TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);

-- Bilan de fin de séance, anonyme. Deux tables sans lien entre elles : qui a répondu (pour ne répondre qu'une fois) et
-- les réponses (sans compte, avec un identifiant tiré au hasard et la date du jour seulement, pas l'heure). Sans rowid,
-- les lignes sont rangées par clé et non par ordre d'arrivée : rien ne rapproche une réponse de son auteur.
CREATE TABLE IF NOT EXISTS safety_voters (
  session_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  PRIMARY KEY (session_id, user_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS safety_feedback (
  session_id TEXT NOT NULL,
  id TEXT NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  mood TEXT NOT NULL,
  note TEXT,
  created_on TEXT NOT NULL,
  PRIMARY KEY (session_id, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_safety_feedback_campaign ON safety_feedback(campaign_id, created_on);
