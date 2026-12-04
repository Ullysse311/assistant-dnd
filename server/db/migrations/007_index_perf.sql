-- 2.0 : index des clés étrangères à suppression en cascade et de la purge (audit performance P12).
-- Purement additif : aucune donnée modifiée.
CREATE INDEX IF NOT EXISTS idx_activity_entry ON activity(entry_id);
CREATE INDEX IF NOT EXISTS idx_activity_character ON activity(character_id);
CREATE INDEX IF NOT EXISTS idx_entries_character ON entries(character_id);
CREATE INDEX IF NOT EXISTS idx_comments_author ON comments(author_id);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency(created_at);
