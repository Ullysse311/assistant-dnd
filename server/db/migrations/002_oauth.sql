-- Connecteur Claude (OAuth 2.1) : compléments au schéma initial
-- famille de jetons issue d'un code : un code rejoué révoque tout ce qu'il a produit (RFC 6749 §4.1.2)
ALTER TABLE oauth_codes ADD COLUMN family TEXT;
ALTER TABLE oauth_codes ADD COLUMN created_at TEXT;
CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_client_user ON oauth_tokens(client_id, user_id);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_expires ON oauth_tokens(expires_at);
