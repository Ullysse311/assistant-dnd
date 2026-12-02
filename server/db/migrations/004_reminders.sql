-- Rappels déjà envoyés (expéditions : la veille et peu avant le départ). « slot » = l'heure de départ visée :
-- si le MJ déplace l'expédition, les rappels repartent pour le nouvel horaire.
CREATE TABLE reminders_sent (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  slot TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, user_id, kind, slot)
);
