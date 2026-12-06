-- 2.4 (lot 3, J4) : « Donner à… ». Un joueur donne un objet de son sac ou une somme d'argent au personnage d'un autre
-- joueur ; l'autre accepte (l'objet arrive dans son sac) ou refuse (il revient au donneur). Une somme peut régler une dette.
-- Migration additive et idempotente : une table nouvelle et ses index (IF NOT EXISTS), aucune donnée existante touchée.

-- payload (JSON) : objet { item: { name, nameEn, cat, qty, … }, bonuses: [effets déclarés] } ou argent { amount, unit, cp }.
-- status : pending | accepted | declined | cancelled | returned. received_item : ligne du sac qui a reçu l'objet (« Rendre »).
-- debt_id : dette réglée par cette somme ; debt_before (JSON) : son état avant, pour la rouvrir si la somme est rendue.
CREATE TABLE IF NOT EXISTS gifts (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  from_user TEXT NOT NULL,
  from_character TEXT NOT NULL,
  to_user TEXT NOT NULL,
  to_character TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  note TEXT,
  debt_id TEXT,
  debt_before TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  received_character TEXT,
  received_item TEXT,
  created_at TEXT NOT NULL,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(campaign_id, to_user, status);
CREATE INDEX IF NOT EXISTS idx_gifts_from ON gifts(campaign_id, from_user, status);
