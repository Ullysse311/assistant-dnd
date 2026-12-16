-- Télécommande du conteur (après la 4.3.1) : lien d'un soir, sans compte, donné par un organisateur d'une campagne
-- tenue par les joueurs au MJ qui reste hors de l'appli. Migration additive et idempotente : deux tables nouvelles (IF NOT
-- EXISTS) et leurs index, aucune donnée touchée.
--
-- table_remotes : une télécommande. Seul le hachage du jeton est gardé (le lien n'est montré qu'une fois, comme celui
--   d'un écran de table) ; device_hash : hachage du secret de l'appareil qui l'a ouverte le premier (lien ouvert avant
--   claim_until, sinon il s'éteint) ; session_id : session en cours quand elle a servi la première fois (la télécommande
--   s'éteint quand cette session n'est plus en cours) ; expires_at : 12 h après la création au plus ; created_by :
--   l'organisateur qui l'a créée (ses gestes sont faits en son nom : il en répond ; s'il cesse d'organiser, elle s'éteint) ;
--   revoked_reason : coupee (par un organisateur), rendue (par le conteur), session, duree, nonOuverte, organisateur,
--   campagne (repassée en mode normal ou archivée). Une télécommande éteinte depuis 30 jours est oubliée, avec son journal.
-- table_remote_log : le journal des gestes d'une télécommande (remote_ref = 12 premiers caractères du hachage), lu par
--   les organisateurs et par la télécommande elle-même ; detail : JSON court (titre d'une fiche publiée au groupe, jet
--   annoncé, raison de fin), jamais un texte privé.
CREATE TABLE IF NOT EXISTS table_remotes (
  token_hash TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  claim_until TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  device_hash TEXT,
  claimed_at TEXT,
  session_id TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  revoked_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_table_remotes_campaign ON table_remotes(campaign_id, revoked_at);

CREATE TABLE IF NOT EXISTS table_remote_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  remote_ref TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_table_remote_log_ref ON table_remote_log(campaign_id, remote_ref, id);
