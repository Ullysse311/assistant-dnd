-- 2.13 (lot 1, BK11) : colonnes indexées tirées du JSON des entrées. Trois colonnes générées VIRTUELLES (calculées à
-- la lecture, rien n'est écrit ni recopié : aucune donnée existante touchée) et leurs index, pour les filtres les plus
-- fréquents des listes et des tâches de fond :
--   data_status : statut d'une soirée (planned|live|ended), d'une expédition, d'une quête, d'une rumeur… (soirée en
--                 cours lue à chaque sondage, demande de jet, écran de table ; filtre `status` des listes) ;
--   data_date   : date d'une soirée ou d'une expédition (rappels, résumé de la semaine, export) ;
--   data_kind   : genre d'une ligne du fil (citations du bilan et de l'écran de table) ou d'une note.
-- Garde-fous : une donnée qui n'est pas du JSON valide donne NULL (json_extract lèverait une erreur à chaque lecture
-- de la table), et les cartes (`map`, dont le JSON pèse des centaines de Ko : plateau, brouillard, région) ne sont pas
-- relues pour ces colonnes, qui ne les concernent pas. Les requêtes du serveur citent ces colonnes (pas l'expression)
-- pour que SQLite prenne les index.
-- Idempotente : le système de migrations (server/db/index.js, sansColonnesPresentes) saute un ALTER TABLE … ADD dont
-- la colonne existe déjà ; SQLite n'accepte que VIRTUAL pour une colonne générée ajoutée par ALTER TABLE.
ALTER TABLE entries ADD COLUMN data_status TEXT GENERATED ALWAYS AS (CASE WHEN type <> 'map' AND json_valid(data) THEN json_extract(data, '$.status') END) VIRTUAL;
ALTER TABLE entries ADD COLUMN data_date TEXT GENERATED ALWAYS AS (CASE WHEN type <> 'map' AND json_valid(data) THEN json_extract(data, '$.date') END) VIRTUAL;
ALTER TABLE entries ADD COLUMN data_kind TEXT GENERATED ALWAYS AS (CASE WHEN type <> 'map' AND json_valid(data) THEN json_extract(data, '$.kind') END) VIRTUAL;

CREATE INDEX IF NOT EXISTS idx_entries_status ON entries(campaign_id, type, data_status);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(type, data_date);
CREATE INDEX IF NOT EXISTS idx_entries_kind ON entries(campaign_id, type, data_kind);
