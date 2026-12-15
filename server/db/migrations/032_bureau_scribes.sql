-- 4.3 (Bureau des scribes) : la file des travaux d'écriture de la table. Migration additive et idempotente : une table
-- nouvelle (IF NOT EXISTS) et ses index, aucune donnée touchée.
--
-- scribe_jobs : un travail d'écriture demandé par un membre pour une page commune (visibilité « groupe ») de la
--   campagne, pris par le Claude d'un membre (connecteur MCP, avec SON abonnement : le serveur n'appelle aucune IA),
--   qui rend une proposition ; un membre qui peut modifier la page l'accepte (appliquée par services/entries.js avec ses
--   droits, comme s'il l'écrivait lui-même) ou la refuse. Rien ne change dans la campagne avant « Accepter ».
--   kind : liste fermée, sans consigne libre (un membre ne donne pas d'ordre au Claude d'un autre) :
--     'recap'     résumé de session, à partir des notes publiées au groupe de la session (entry_id = la session) ;
--     'translate' traduction d'une page du wiki dans l'autre langue (lang = langue de la traduction, data.trad).
--   lang : langue du texte à écrire (fr | en).
--   status : 'pending' (en attente) → 'taken' (pris) → 'proposed' (proposé) → 'accepted' (accepté) | 'refused' (refusé).
--     Un travail pris et non rendu depuis 24 h redevient libre (services/scribes.js) ; demandeur retiré : 'refused'.
--   proposal : JSON { title?, body } de la proposition (texte d'un membre : une donnée) ; base_version : version de la
--     page quand le travail a été pris (la proposition est « à revoir » si la page a changé depuis).
--   Les comptes ne partent jamais (comptes supprimés : « Ancien membre », lib/former.js) ; une campagne ou une page
--   effacée emporte ses travaux.
CREATE TABLE IF NOT EXISTS scribe_jobs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('recap', 'translate')),
  lang TEXT NOT NULL CHECK (lang IN ('fr', 'en')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'proposed', 'accepted', 'refused')),
  requested_by TEXT,
  taken_by TEXT,
  taken_at TEXT,
  base_version INTEGER,
  proposal TEXT,
  proposed_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- un seul travail ouvert par page, genre et langue
CREATE UNIQUE INDEX IF NOT EXISTS idx_scribe_jobs_open ON scribe_jobs(entry_id, kind, lang) WHERE status IN ('pending', 'taken', 'proposed');
CREATE INDEX IF NOT EXISTS idx_scribe_jobs_campaign ON scribe_jobs(campaign_id, status, created_at);
