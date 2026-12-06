-- 2.3 (lot « Soirée de jeu », M1) : « Demander un jet ». Le MJ demande un test ou une sauvegarde à des personnages ;
-- chaque joueur répond par un jet de l'appli ou de ses vrais dés, enregistré dans dice_rolls comme les autres.
-- Migration additive et idempotente : deux tables nouvelles et leur index (IF NOT EXISTS), aucune donnée existante touchée.

-- Demande : test (check_type skill | save | ability, check_id), DD (facultatif) montré ou non aux joueurs, avantage ou
-- désavantage (mode adv | dis | NULL), résultat secret (jets « au MJ »), personnages visés (JSON), note courte.
-- closed_at : le MJ a clos la demande (ou elle a expiré) ; les demandes closes de plus de 12 h sont élaguées.
CREATE TABLE IF NOT EXISTS roll_requests (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  check_type TEXT NOT NULL,
  check_id TEXT NOT NULL,
  dc INTEGER,
  show_dc INTEGER NOT NULL DEFAULT 0,
  mode TEXT,
  secret INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  targets TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_roll_requests_campaign ON roll_requests(campaign_id, closed_at, created_at);

-- Réponse d'un personnage (une seule par demande) : le jet enregistré (dice_rolls.id), son total et son dé naturel ;
-- success : 1 réussi, 0 raté, NULL sans DD.
CREATE TABLE IF NOT EXISTS roll_answers (
  request_id TEXT NOT NULL REFERENCES roll_requests(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  roll_id TEXT,
  total INTEGER,
  nat INTEGER,
  success INTEGER,
  created_at TEXT NOT NULL,
  PRIMARY KEY (request_id, character_id)
);
