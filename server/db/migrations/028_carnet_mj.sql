-- 3.2 (lot 10, chantier mj-carnet) : bibliothèque personnelle du MJ (MJ6) et carnet de bord en direct (MJ7).
-- Migration additive et idempotente : quatre tables nouvelles (IF NOT EXISTS) et leurs index, aucune donnée touchée.
--
-- gm_library (MJ6) : ce qu'un compte garde HORS de toute campagne (monstre ou objet maison, PNJ, piège maison, carte),
--   copié depuis une de ses campagnes (« Envoyer à ma bibliothèque ») et recopié d'un geste dans une autre (« Reprendre
--   ici »). Propre au compte : lu et écrit seulement par son propriétaire (services/bibliotheque.js), jamais par un autre
--   compte, un joueur, l'écran de table ou le connecteur d'un autre. kind ∈ monstre|objet|npc|trap|map ; data = le contenu
--   copié (JSON, au format de son genre) ; ruleset = version de règles de la campagne d'origine ; source_campaign et
--   source_ref : d'où vient la copie (sans clé étrangère : la copie survit à la campagne et à l'entrée d'origine).
CREATE TABLE IF NOT EXISTS gm_library (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  ruleset TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  source_campaign TEXT,
  source_ref TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gm_library_owner ON gm_library(owner_id, kind, updated_at);
CREATE INDEX IF NOT EXISTS idx_gm_library_source ON gm_library(owner_id, source_campaign, source_ref);

-- gm_library_files (MJ6) : image d'une carte ou portrait d'un PNJ gardés avec la copie (octets dans la base : ils partent
--   avec la sauvegarde et s'effacent avec la copie). role ∈ image|portrait.
CREATE TABLE IF NOT EXISTS gm_library_files (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES gm_library(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  bytes BLOB,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gm_library_files_item ON gm_library_files(item_id);

-- gm_logbook (MJ7) : carnet de bord du MJ pendant la soirée. Une ligne par marque : « à reprendre » (resume), « idée »
--   (idea), promesse faite à un joueur (promise), « a brillé » (shine), note libre (note). Lu et écrit par les MJ de la
--   campagne (et le MJ invité de la sortie de la soirée) seulement, jamais par un joueur ni l'écran de table
--   (services/carnet.js). session_id : la soirée (entrée « session ») ; elapsed : secondes de jeu écoulées à la marque
--   (chronomètre de la soirée, pauses retirées) ; user_id / character_id : joueur et personnage concernés ;
--   status ∈ open|done|dropped (une marque ouverte est reprise dans le plan de la soirée suivante) ; plan_id : plan où elle
--   a été reprise comme scène. author_id, user_id, character_id, session_id, plan_id sans clé étrangère (« Ancien membre »).
CREATE TABLE IF NOT EXISTS gm_logbook (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  session_id TEXT,
  author_id TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  character_id TEXT,
  elapsed INTEGER,
  status TEXT NOT NULL DEFAULT 'open',
  done_at TEXT,
  done_by TEXT,
  plan_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gm_logbook_campaign ON gm_logbook(campaign_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_gm_logbook_session ON gm_logbook(session_id);
