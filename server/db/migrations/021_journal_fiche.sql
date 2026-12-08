-- 3.1 (lot 5, BK4, JO5, JO11) : journal d'événements de la fiche et du combat, instantanés de fiche, objets non
-- identifiés. Migration additive et idempotente : trois tables nouvelles et leurs index (IF NOT EXISTS), aucune donnée
-- existante touchée. Les révisions des fiches (character_revisions, 200 par fiche) restent ce qu'elles étaient : le
-- journal s'y ajoute et les relie (revision_id).

-- Un événement : un geste sur une fiche (character_id) ou dans un combat (combat_id), jamais les deux.
-- actor_id : qui (sans clé étrangère : un compte supprimé reste « Ancien membre », comme ailleurs).
-- kind : action du moteur (« damage », « levelUp »…), « edit » (fiche modifiée), « undo », « redo », « revert » (retour à un
--   moment de la frise), « meta » (nom, statut, épitaphe), « created », « gm_bonus », « unknown_given », « identified »,
--   « backfill » (révision d'avant la 3.1 reprise au journal), ou une opération du combat (« next », « update »…).
-- label / detail / i18n : libellé du geste (langue de son auteur) et ses traductions { fr: { q, d }, en: { q, d } }.
-- diff : fiche : opérations exactes [{ p: chemin, a: avant, b: après }] (shared/journal.js) ; combat : lignes ajoutées au
--   journal du combat et combattant dont c'était le tour. NULL une fois compacté (au-delà de 90 jours).
-- facts : valeurs utiles avant/après (PV, PV max, niveau, objets, sorts, dons, XP) : frise et bilan.
-- in_combat : combat en cours où figurait le personnage (bilan exact), sans clé étrangère.
-- revision_id : la révision existante qui garde la fiche d'avant ce geste (annulation, historique).
-- secret : ligne lisible seulement du MJ et de son auteur (combattant caché, PV cachés), comme le journal du combat.
-- undone_by : événement « undo » qui a défait celui-ci (rétablir le rejoue exactement).
-- hash_before / hash_after : empreinte du texte de la fiche avant et après (repère une écriture hors du journal).
CREATE TABLE IF NOT EXISTS journal_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  character_id TEXT REFERENCES characters(id) ON DELETE CASCADE,
  combat_id TEXT REFERENCES combats(id) ON DELETE CASCADE,
  in_combat TEXT,
  actor_id TEXT,
  kind TEXT NOT NULL,
  label TEXT,
  detail TEXT,
  i18n TEXT,
  diff TEXT,
  facts TEXT,
  revision_id INTEGER,
  turn TEXT,
  secret INTEGER NOT NULL DEFAULT 0,
  undone_by INTEGER,
  milestone INTEGER NOT NULL DEFAULT 0,
  compacted INTEGER NOT NULL DEFAULT 0,
  hash_before TEXT,
  hash_after TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_char ON journal_events(character_id, id);
CREATE INDEX IF NOT EXISTS idx_journal_combat ON journal_events(combat_id, id);
CREATE INDEX IF NOT EXISTS idx_journal_in_combat ON journal_events(in_combat, id);
CREATE INDEX IF NOT EXISTS idx_journal_campaign ON journal_events(campaign_id, created_at);
CREATE INDEX IF NOT EXISTS idx_journal_revision ON journal_events(revision_id);

-- Instantané : la fiche entière juste AVANT l'événement before_event (0 : aucun événement après, état courant au moment de
-- l'instantané). Posé au premier événement d'une fiche, tous les 25 événements, après une écriture hors du journal, et
-- par le compactage (fin de chaque journée compactée) : relire un état passé ne rejoue jamais plus de 25 gestes.
CREATE TABLE IF NOT EXISTS journal_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  before_event INTEGER NOT NULL,
  sheet TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journal_snap ON journal_snapshots(character_id, before_event);

-- Objet non identifié (JO11) : le vrai objet (secret : nom, description, rareté, charges, arme, armure, effets) n'est
-- jamais dans la fiche du joueur, qui ne porte qu'un objet générique « Objet inconnu » (unidentified: true, unknownId).
-- character_id : personnage qui l'a reçu (sans clé étrangère : l'objet peut changer de mains ; la ligne suit).
-- effects : « off » (effets inactifs jusqu'à l'identification) ou « hidden » (actifs, sans nom ni détail).
-- allow : moyens d'identification permis au joueur (« study » : repos court à l'étudier, « spell » : sort Identify) ;
--   le MJ révèle toujours.
CREATE TABLE IF NOT EXISTS unidentified_items (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  character_id TEXT,
  item_id TEXT NOT NULL,
  secret TEXT NOT NULL,
  effects TEXT NOT NULL DEFAULT 'off' CHECK (effects IN ('off', 'hidden')),
  allow TEXT NOT NULL DEFAULT '["study","spell"]',
  given_by TEXT,
  given_at TEXT NOT NULL,
  revealed_at TEXT,
  revealed_by TEXT,
  revealed_how TEXT
);
CREATE INDEX IF NOT EXISTS idx_unidentified_campaign ON unidentified_items(campaign_id, revealed_at);
CREATE INDEX IF NOT EXISTS idx_unidentified_char ON unidentified_items(character_id);
