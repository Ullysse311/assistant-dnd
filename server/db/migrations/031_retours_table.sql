-- 4.3 (rail, boucle de retours) : ce que la table dit de l'appli, lu par l'administrateur du Grimoire seul
-- (Réglages → Administration → Retours de la table). Migration additive et idempotente : une table nouvelle (IF NOT
-- EXISTS), aucune donnée touchée.
--
-- app_feedback : un retour SIGNÉ (le compte, pour que l'administrateur puisse demander des précisions) ; il part avec le
--   compte (account.erase) et après un an (services/retours.js). Rien n'en est montré à la table ni au MJ.
--   kind 'session' : les deux questions d'après session (helped : ce qui a servi ; bothered : ce qui a gêné), une
--     réponse par compte et par session (index unique partiel ci-dessous).
--   kind 'report' : « Signaler un souci » (body), avec l'écran ouvert (place, sans identifiant), les versions du
--     serveur et du client (version) et, copiées au moment du signalement, les dernières erreurs du navigateur de ce
--     compte (errors : JSON [{ message, place, count, at }], 5 au plus).
--   seen_at : lu par un administrateur (NULL : nouveau).
CREATE TABLE IF NOT EXISTS app_feedback (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'report')),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  session_id TEXT,
  helped TEXT,
  bothered TEXT,
  body TEXT,
  place TEXT,
  version TEXT,
  errors TEXT,
  created_at TEXT NOT NULL,
  seen_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_feedback_session ON app_feedback(session_id, user_id) WHERE kind = 'session';
CREATE INDEX IF NOT EXISTS idx_app_feedback_created ON app_feedback(created_at);
CREATE INDEX IF NOT EXISTS idx_app_feedback_user ON app_feedback(user_id, kind, created_at);
