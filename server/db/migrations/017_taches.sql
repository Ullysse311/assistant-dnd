-- 2.13 (lot 1, BK2) : tâches durables. Un planificateur unique (server/lib/taches.js) remplace les minuteries en
-- mémoire : fermeture d'un sondage à l'heure dite, courriels et leurs nouveaux essais, rappels, alertes, ménage et
-- entretien de la base survivent à un redémarrage. Migration additive et idempotente : trois tables nouvelles et leurs
-- index (IF NOT EXISTS), aucune donnée existante touchée.

-- Une tâche : un travail à faire à une heure donnée (run_at), une fois ou toutes les every_sec secondes.
-- kind : nom du travail (« sondage.fermer », « courriel.envoyer », « rappels »…), connu du code qui l'exécute.
-- cle : clé d'unicité facultative : une seule tâche en attente ou en cours par clé (« sondage:<id> ») ; replanifier la
--       même clé déplace la tâche au lieu d'en ajouter une seconde.
-- payload : données du travail en JSON (chiffrées avec la clé du serveur pour un courriel, effacées une fois la tâche
--       finie). Jamais de contenu de jeu en clair qui ne soit déjà dans la base.
-- status : pending (à faire), running (en cours, locked_by = processus), done, failed (essais épuisés, inscrite au
--       journal des erreurs), cancelled.
-- attempts / max_attempts : essais faits / permis ; un échec replanifie la tâche avec un délai croissant.
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  cle TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  run_at TEXT NOT NULL,
  every_sec INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  last_error TEXT,
  locked_by TEXT,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_cle ON tasks(cle) WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(status, run_at);
CREATE INDEX IF NOT EXISTS idx_tasks_finished ON tasks(finished_at);

-- Verrou du planificateur : un seul processus exécute les tâches (bail renouvelé ; un processus arrêté le rend, un
-- processus tombé le perd à l'échéance du bail). Pendant une mise à jour, l'autre processus attend son tour.
CREATE TABLE IF NOT EXISTS task_lock (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- État durable de courte durée (clé → valeur JSON, échéance facultative) : ce qui doit survivre à un redémarrage sans
-- mériter sa table, comme l'ambiance sonore en cours d'une campagne (scope « ambiance », clé = campagne) ou le dernier
-- contrôle d'intégrité de la base (scope « base »). Les lignes échues sont effacées par le ménage.
-- La carte X de la sécurité de la table n'y entre jamais (anonymat : mémoire seulement).
CREATE TABLE IF NOT EXISTS durable_state (
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);
CREATE INDEX IF NOT EXISTS idx_durable_state_expires ON durable_state(expires_at);
