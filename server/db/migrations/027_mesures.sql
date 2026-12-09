-- 3.2 (lot 8, chantier supervision-usage) : mesures agrégées par jour, gardées sur le serveur, sans aucun contenu ni
-- identifiant de compte. Migration additive et idempotente : deux tables nouvelles (IF NOT EXISTS), aucune donnée touchée.
--
-- usage_days (AD9, mesures d'usage anonymes) : une ligne par jour (UTC), genre, clé et version de l'appli.
--   kind = 'screen' : écran ouvert (clé = identifiant de la vue, jamais un paramètre ni un identifiant d'entrée) ;
--   kind = 'load'   : temps de chargement réel (clé = 'boot' premier affichage, 'view' changement d'écran) ;
--   kind = 'error'  : erreurs (clé = 'client' navigateur, 'server' serveur) de cette version.
--   n = nombre, sum_ms = somme des durées, buckets = histogramme JSON des durées (tranches de services/usage.js).
--   Coupées par l'administrateur (auth_policy « usage.metrics » = « off ») ; chaque membre peut refuser
--   (users.prefs.usageOptOut). Gardées 400 jours.
CREATE TABLE IF NOT EXISTS usage_days (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  sum_ms INTEGER NOT NULL DEFAULT 0,
  buckets TEXT,
  PRIMARY KEY (day, kind, key, version)
);

-- server_days (AD1 et SV3, historique du tableau de bord) : une ligne par jour (UTC), complétée toutes les 5 minutes par
-- la tâche « mesures.jour » : requêtes de l'API, réponses en erreur (5xx), temps de réponse (histogramme JSON et ses
-- percentiles), maximums vus (connexions temps réel, comptes connectés, soirées en cours), taille de la base, place
-- disque, mémoire. Gardées 400 jours.
CREATE TABLE IF NOT EXISTS server_days (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  buckets TEXT,
  p50_ms REAL,
  p95_ms REAL,
  live_max INTEGER NOT NULL DEFAULT 0,
  users_max INTEGER NOT NULL DEFAULT 0,
  sessions_max INTEGER NOT NULL DEFAULT 0,
  db_bytes INTEGER,
  disk_free INTEGER,
  disk_total INTEGER,
  mem_rss INTEGER,
  updated_at TEXT
);
