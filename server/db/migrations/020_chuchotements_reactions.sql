-- 3.0 (lot 4, JO4) : chuchotements à la table et réactions sur les lignes du fil de la soirée. Migration additive et
-- idempotente : quatre tables nouvelles et leurs index (IF NOT EXISTS), aucune donnée existante touchée.
-- Pourquoi des tables et pas des entrées : un chuchotement est éphémère et ne doit passer ni par la recherche, ni par le
-- fil d'activité, ni par la corbeille, ni par les exports, ni par les droits de lecture du MJ sur les entrées ; une
-- réaction est un compte par emoji et par membre (plusieurs emoji par ligne), ce que la table `votes` (une valeur par
-- membre) ne sait pas tenir.

-- Un chuchotement : un échange privé entre 2 et 4 membres (joueurs, ou avec le MJ ; jamais un invité) pendant une soirée
-- en cours. Effacé à la fin de la soirée par la tâche durable « chuchotements.effacer » (server/services/chuchotements.js).
CREATE TABLE IF NOT EXISTS whispers (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whispers_session ON whispers(session_id);

-- Participants : seuls eux lisent le chuchotement (le MJ qui n'en est pas ne le lit pas).
CREATE TABLE IF NOT EXISTS whisper_members (
  whisper_id TEXT NOT NULL REFERENCES whispers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (whisper_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_whisper_members_user ON whisper_members(user_id);

-- Messages d'un chuchotement (500 caractères, 200 messages au plus par chuchotement).
CREATE TABLE IF NOT EXISTS whisper_messages (
  id TEXT PRIMARY KEY,
  whisper_id TEXT NOT NULL REFERENCES whispers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whisper_messages ON whisper_messages(whisper_id, created_at);

-- Réactions sur une ligne du fil d'une soirée : un emoji d'une liste fermée (code court, shared/emojisfil.js) par membre,
-- plusieurs emoji possibles ; jamais anonyme (le nom de qui a réagi est montré à ceux qui lisent la ligne).
CREATE TABLE IF NOT EXISTS feed_reactions (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, user_id, emoji)
);
