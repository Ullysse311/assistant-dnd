-- 2.13 (lot 1, BK1) : temps réel v2. Chaque événement d'une campagne reçoit un numéro de séquence croissant (sans
-- trou ni recul, même après un redémarrage ou une mise à jour bleu/vert : il vit dans la base) ; un journal court des
-- événements permet au navigateur qui revient d'une coupure (en-tête Last-Event-ID) de recevoir exactement ce qu'il a
-- manqué, sinon « relis tout » quand l'écart est trop grand. Migration additive et idempotente : deux tables nouvelles
-- et un index (IF NOT EXISTS), aucune donnée existante touchée. Pas de clé étrangère : une campagne supprimée laisse
-- au plus quelques lignes, effacées par la rétention (nombre et durée bornés, server/lib/events.js).

-- Dernier numéro attribué par campagne (le journal peut être vidé par la rétention : le compteur, lui, ne recule jamais).
CREATE TABLE IF NOT EXISTS rt_seq (
  campaign_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

-- Journal des événements : l'avis seul (genre, identifiant, type, action ; jamais le contenu, recalculé pour chacun à la
-- lecture) et l'audience calculée au moment de l'événement avec les droits de chaque membre (identifiants des comptes,
-- « @display » pour l'écran de table ; NULL : tous les membres). Un événement n'est rejoué qu'à qui était dans son audience.
CREATE TABLE IF NOT EXISTS rt_events (
  campaign_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT,
  action TEXT,
  notice TEXT NOT NULL,
  audience TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, seq)
);
CREATE INDEX IF NOT EXISTS rt_events_created ON rt_events(created_at);
