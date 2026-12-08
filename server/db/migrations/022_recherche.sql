-- 3.1 (lot 6, BK7) : recherche plein texte étendue. Un seul index FTS5 pour tout ce qu'on cherche dans une campagne :
-- entrées (titre, corps et quelques données : résumé, étiquettes, rôle, lieu, région, devise, détenteur, récompense,
-- source, auteur d'une citation), commentaires, et fiches des règles de chaque version (remplies par la tâche durable
-- « recherche.regles », services/search.js). L'index ne garde que des mots (table sans contenu) : ce qu'un membre peut
-- lire est décidé à chaque recherche par les règles de la lecture (server/lib/perms.js), jamais par l'index.
-- Additive et idempotente : tables et déclencheurs « IF NOT EXISTS », remplissage des entrées et commentaires déjà
-- présents une seule fois (marque « built » de search_state). Les déclencheurs tiennent l'index à jour pour TOUTE
-- écriture, y compris les mises à jour en SQL direct des services ; une carte (`map`) dont seul le plateau change n'est
-- pas réindexée. Accents : tokenizer unicode61 (remove_diacritics 2) ; ligatures œ, æ, ß dépliées ici (oe, ae, ss).

-- correspondance stable entre une ligne de l'index (rowid) et ce qu'elle désigne
CREATE TABLE IF NOT EXISTS search_docs (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,                 -- 'e' entrée, 'c' commentaire, 'r' fiche des règles
  ref TEXT NOT NULL,                  -- identifiant de l'entrée ou du commentaire ; « genre:id » pour une fiche des règles
  campaign_id TEXT,                   -- campagne (entrées, commentaires) ; NULL pour les règles
  ruleset TEXT NOT NULL DEFAULT '',   -- version des règles (fiches des règles) ; '' sinon
  UNIQUE (kind, ref, ruleset)
);
CREATE INDEX IF NOT EXISTS idx_search_docs_campaign ON search_docs(campaign_id, kind);

-- sans index de préfixes (prefix=) : mesuré (scripts/mesure-recherche.mjs), il doublait la taille de l'index pour un
-- gain nul sur le temps des recherches « début de mot »
CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  title, body, extra,
  content = '', contentless_delete = 1,
  tokenize = 'unicode61 remove_diacritics 2'
);
-- vocabulaire de l'index (fautes de frappe : termes proches d'un mot cherché, services/search.js)
CREATE VIRTUAL TABLE IF NOT EXISTS search_vocab USING fts5vocab(search_fts, 'row');

-- état : génération du vocabulaire (augmentée par chaque écriture indexée : cache du serveur), remplissage fait,
-- empreinte des données de règles indexées par version
CREATE TABLE IF NOT EXISTS search_state (k TEXT PRIMARY KEY, v TEXT, updated_at TEXT);
INSERT OR IGNORE INTO search_state (k, v) VALUES ('gen', '0');

-- ---------------------------------------------------------------------------------------------------- entrées
CREATE TRIGGER IF NOT EXISTS search_entries_ai AFTER INSERT ON entries BEGIN
  INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id) VALUES ('e', new.id, new.campaign_id);
  INSERT INTO search_fts (rowid, title, body, extra)
    SELECT d.id,
      replace(replace(replace(replace(replace(coalesce(new.title, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
      replace(replace(replace(replace(replace(coalesce(new.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
      CASE WHEN new.type <> 'map' AND json_valid(new.data) THEN
        replace(replace(replace(replace(replace(concat_ws(' ', json_extract(new.data, '$.summary'), json_extract(new.data, '$.role'),
          json_extract(new.data, '$.place'), json_extract(new.data, '$.region'), json_extract(new.data, '$.motto'), json_extract(new.data, '$.holder'),
          json_extract(new.data, '$.reward'), json_extract(new.data, '$.source'), json_extract(new.data, '$.author'),
          (SELECT group_concat(j.value, ' ') FROM json_each(new.data, '$.tags') j)), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss')
      ELSE '' END
    FROM search_docs d WHERE d.kind = 'e' AND d.ref = new.id AND d.ruleset = '' AND new.deleted_at IS NULL;
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

CREATE TRIGGER IF NOT EXISTS search_entries_au AFTER UPDATE OF title, body, data, deleted_at, campaign_id ON entries
  WHEN old.title IS NOT new.title OR old.body IS NOT new.body OR old.deleted_at IS NOT new.deleted_at
    OR old.campaign_id IS NOT new.campaign_id OR (new.type <> 'map' AND old.data IS NOT new.data)
BEGIN
  DELETE FROM search_fts WHERE rowid = (SELECT d.id FROM search_docs d WHERE d.kind = 'e' AND d.ref = old.id AND d.ruleset = '');
  INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id) VALUES ('e', new.id, new.campaign_id);
  UPDATE search_docs SET campaign_id = new.campaign_id WHERE kind = 'e' AND ref = new.id AND ruleset = '' AND campaign_id IS NOT new.campaign_id;
  INSERT INTO search_fts (rowid, title, body, extra)
    SELECT d.id,
      replace(replace(replace(replace(replace(coalesce(new.title, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
      replace(replace(replace(replace(replace(coalesce(new.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
      CASE WHEN new.type <> 'map' AND json_valid(new.data) THEN
        replace(replace(replace(replace(replace(concat_ws(' ', json_extract(new.data, '$.summary'), json_extract(new.data, '$.role'),
          json_extract(new.data, '$.place'), json_extract(new.data, '$.region'), json_extract(new.data, '$.motto'), json_extract(new.data, '$.holder'),
          json_extract(new.data, '$.reward'), json_extract(new.data, '$.source'), json_extract(new.data, '$.author'),
          (SELECT group_concat(j.value, ' ') FROM json_each(new.data, '$.tags') j)), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss')
      ELSE '' END
    FROM search_docs d WHERE d.kind = 'e' AND d.ref = new.id AND d.ruleset = '' AND new.deleted_at IS NULL;
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

CREATE TRIGGER IF NOT EXISTS search_entries_ad AFTER DELETE ON entries BEGIN
  DELETE FROM search_fts WHERE rowid = (SELECT d.id FROM search_docs d WHERE d.kind = 'e' AND d.ref = old.id AND d.ruleset = '');
  DELETE FROM search_docs WHERE kind = 'e' AND ref = old.id AND ruleset = '';
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

-- ---------------------------------------------------------------------------------------------------- commentaires
CREATE TRIGGER IF NOT EXISTS search_comments_ai AFTER INSERT ON comments BEGIN
  INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id) SELECT 'c', new.id, e.campaign_id FROM entries e WHERE e.id = new.entry_id;
  INSERT INTO search_fts (rowid, title, body, extra)
    SELECT d.id, '', replace(replace(replace(replace(replace(coalesce(new.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'), ''
    FROM search_docs d WHERE d.kind = 'c' AND d.ref = new.id AND d.ruleset = '' AND new.deleted_at IS NULL;
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

CREATE TRIGGER IF NOT EXISTS search_comments_au AFTER UPDATE OF body, deleted_at ON comments
  WHEN old.body IS NOT new.body OR old.deleted_at IS NOT new.deleted_at
BEGIN
  DELETE FROM search_fts WHERE rowid = (SELECT d.id FROM search_docs d WHERE d.kind = 'c' AND d.ref = old.id AND d.ruleset = '');
  INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id) SELECT 'c', new.id, e.campaign_id FROM entries e WHERE e.id = new.entry_id;
  INSERT INTO search_fts (rowid, title, body, extra)
    SELECT d.id, '', replace(replace(replace(replace(replace(coalesce(new.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'), ''
    FROM search_docs d WHERE d.kind = 'c' AND d.ref = new.id AND d.ruleset = '' AND new.deleted_at IS NULL;
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

CREATE TRIGGER IF NOT EXISTS search_comments_ad AFTER DELETE ON comments BEGIN
  DELETE FROM search_fts WHERE rowid = (SELECT d.id FROM search_docs d WHERE d.kind = 'c' AND d.ref = old.id AND d.ruleset = '');
  DELETE FROM search_docs WHERE kind = 'c' AND ref = old.id AND ruleset = '';
  UPDATE search_state SET v = CAST(v AS INTEGER) + 1 WHERE k = 'gen';
END;

-- ---------------------------------------------------------------------------------------------------- remplissage
-- entrées et commentaires déjà présents, une seule fois (la reconstruction complète, si besoin, est la tâche
-- « recherche.reconstruire »)
INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id)
  SELECT 'e', e.id, e.campaign_id FROM entries e WHERE NOT EXISTS (SELECT 1 FROM search_state WHERE k = 'built');
INSERT OR IGNORE INTO search_docs (kind, ref, campaign_id)
  SELECT 'c', c.id, e.campaign_id FROM comments c JOIN entries e ON e.id = c.entry_id WHERE NOT EXISTS (SELECT 1 FROM search_state WHERE k = 'built');
INSERT INTO search_fts (rowid, title, body, extra)
  SELECT d.id,
    replace(replace(replace(replace(replace(coalesce(e.title, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
    replace(replace(replace(replace(replace(coalesce(e.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'),
    CASE WHEN e.type <> 'map' AND json_valid(e.data) THEN
      replace(replace(replace(replace(replace(concat_ws(' ', json_extract(e.data, '$.summary'), json_extract(e.data, '$.role'),
        json_extract(e.data, '$.place'), json_extract(e.data, '$.region'), json_extract(e.data, '$.motto'), json_extract(e.data, '$.holder'),
        json_extract(e.data, '$.reward'), json_extract(e.data, '$.source'), json_extract(e.data, '$.author'),
        (SELECT group_concat(j.value, ' ') FROM json_each(e.data, '$.tags') j)), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss')
    ELSE '' END
  FROM search_docs d JOIN entries e ON e.id = d.ref
  WHERE d.kind = 'e' AND d.ruleset = '' AND e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM search_state WHERE k = 'built');
INSERT INTO search_fts (rowid, title, body, extra)
  SELECT d.id, '', replace(replace(replace(replace(replace(coalesce(c.body, ''), 'œ', 'oe'), 'Œ', 'OE'), 'æ', 'ae'), 'Æ', 'AE'), 'ß', 'ss'), ''
  FROM search_docs d JOIN comments c ON c.id = d.ref
  WHERE d.kind = 'c' AND d.ruleset = '' AND c.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM search_state WHERE k = 'built');
INSERT OR IGNORE INTO search_state (k, v, updated_at) VALUES ('built', '022', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
