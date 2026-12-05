-- Versions de règles, lot 2 : contenu maison de la campagne (version de règles « personnalisée »).
-- Migration additive et idempotente : une table et ses index (IF NOT EXISTS), aucune donnée existante touchée.
-- Une ligne = une fiche de règles écrite par le MJ (sort, monstre, objet, classe, espèce, historique, don, règle…),
-- au format des données SRD (data JSON, mêmes champs que web/data/srd-*.json), privée à la campagne :
-- lue par ses membres une fois publiée (brouillon : MJ seulement), écrite par le MJ ou un administrateur.
CREATE TABLE IF NOT EXISTS homebrew (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  published INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_homebrew_slug ON homebrew(campaign_id, kind, slug);
CREATE INDEX IF NOT EXISTS idx_homebrew_campaign ON homebrew(campaign_id, kind);
