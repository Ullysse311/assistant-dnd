-- 2.0 (chantier H « MJ et Marches ») : journal des attributions d'XP par le MJ.
-- Migration additive et idempotente : une table et ses index (IF NOT EXISTS), aucune donnée existante touchée.
-- Le total et le registre d'XP restent dans la fiche (sheet.xp, sheet.xpLog, moteur B1) ; ce journal garde, côté
-- campagne, qui a attribué quoi à qui et quand (lu par le MJ seulement), même si le joueur retouche sa fiche ensuite.
-- Les noms sont recopiés : une ligne reste lisible si le personnage est supprimé.
CREATE TABLE IF NOT EXISTS xp_awards (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL,
  character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
  character_name TEXT NOT NULL DEFAULT '',
  owner_id TEXT,
  actor_id TEXT,
  actor_name TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  session_id TEXT,
  expedition_id TEXT,
  log_id TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT,
  removed_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_xp_awards_campaign ON xp_awards(campaign_id, created_at);
CREATE INDEX IF NOT EXISTS idx_xp_awards_character ON xp_awards(character_id);
