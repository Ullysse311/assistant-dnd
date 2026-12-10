-- 4.0 (lot B, chantier visuels) : visuels des fiches de règles d'une campagne (monstres, objets, sorts… de la version de
-- règles ou du contenu maison). Migration additive et idempotente : une table nouvelle (IF NOT EXISTS) et ses index,
-- aucune donnée touchée.
--
-- ref_visuals : l'image qu'une campagne met sur une fiche à la place de son icône par défaut (game-icons.net), avec son
--   crédit, sa source et sa licence comme les portraits du wiki (shared/statuts.js IMAGE_LICENSES). Une ligne par visuel
--   et par proposition : status ∈ active (affiché ; un seul par fiche et par campagne), pending (proposé par un joueur,
--   attend le MJ), refused (refusé, motif dans reason), replaced (remplacé par un autre), removed (retiré : l'icône
--   revient). Les lignes passées restent : c'est l'historique des propositions. kind = genre de la fiche (monstre, objet,
--   sort…), ref = son identifiant (SRD ou « hb-<slug> »). asset_id = le fichier (assets), lu par la route du visuel avec
--   les droits du visuel, jamais par sa propre visibilité. show_players = 0 : le MJ le garde pour lui. proposed_by : le
--   joueur qui l'a proposé (NULL : posé par le MJ).
CREATE TABLE IF NOT EXISTS ref_visuals (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  credit TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '',
  show_players INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  proposed_by TEXT,
  reason TEXT NOT NULL DEFAULT '',
  decided_by TEXT,
  decided_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ref_visuals_active ON ref_visuals(campaign_id, kind, ref) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_ref_visuals_status ON ref_visuals(campaign_id, status, created_at);
