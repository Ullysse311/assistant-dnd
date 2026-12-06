-- 2.2.1 (lot « Serveur serein ») : alertes automatiques à l'administrateur et journal des erreurs.
-- Migration additive et idempotente : deux tables nouvelles et leurs index (IF NOT EXISTS), aucune donnée existante touchée.

-- Alertes en cours : une ligne par point du bilan de santé surveillé qui est en défaut (warn ou error).
-- La ligne disparaît quand le point redevient bon (les administrateurs reçoivent alors « problème réglé »).
-- notified_at : dernier avis envoyé (un rappel part toutes les 24 h tant que le problème dure).
CREATE TABLE IF NOT EXISTS alert_state (
  check_id TEXT PRIMARY KEY,
  level TEXT NOT NULL,
  since TEXT NOT NULL,
  notified_at TEXT NOT NULL
);

-- Journal des erreurs : erreurs internes du serveur (réponses 500) et erreurs du navigateur signalées par l'appli,
-- regroupées par empreinte (même source, même message, même endroit) avec un compteur et le dernier passage.
-- Aucune donnée de jeu : message et pile (tronqués), endroit sans identifiant (route de l'API ou écran), version,
-- navigateur. user_id : dernier compte touché, sans clé étrangère (la ligne survit au compte). Gardé 30 jours.
-- seen_at : l'administrateur a vu l'erreur ; une nouvelle occurrence la remet à NULL.
CREATE TABLE IF NOT EXISTS error_log (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  place TEXT,
  version TEXT,
  ua TEXT,
  user_id TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  seen_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_error_log_last ON error_log(last_at);
