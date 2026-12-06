-- 2.7 (lot 6, A4) : double authentification (code à six chiffres d'une appli d'authentification, codes de secours) et
-- clés d'accès (WebAuthn). Migration additive et idempotente : quatre tables nouvelles (IF NOT EXISTS), aucune donnée
-- touchée. Aucun secret en clair : le secret TOTP est chiffré avec la clé du serveur (lib/crypto.js, AES-256-GCM), les
-- codes de secours sont hachés (HMAC-SHA256 avec la clé du serveur), une clé d'accès n'est qu'une clé PUBLIQUE.
-- Les cérémonies en cours (étape « code demandé » après le mot de passe, challenges WebAuthn) vivent en mémoire, quelques
-- minutes (un seul processus serveur) : rien à purger en base.

-- Appli d'authentification d'un compte (une au plus). enabled_at NULL : activation commencée, pas encore confirmée par
-- un premier code (la ligne est remplacée à la prochaine activation). last_step : dernier pas de 30 s accepté (un code
-- déjà utilisé est refusé, même dans sa fenêtre de validité).
CREATE TABLE IF NOT EXISTS user_totp (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enc_secret TEXT NOT NULL,
  enabled_at TEXT,
  last_step INTEGER,
  created_at TEXT NOT NULL
);

-- Codes de secours (10, montrés une seule fois), chacun à usage unique : used_at posé à l'emploi.
CREATE TABLE IF NOT EXISTS user_backup_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (user_id, code_hash)
);

-- Clés d'accès (empreinte, visage, code du téléphone ou de l'ordinateur, clé de sécurité). Plusieurs par compte,
-- nommées. credential_id : identifiant donné par l'authentificateur (base64url) ; public_key : clé publique SPKI (DER en
-- base64url) ; alg : COSE (-7 ES256, -257 RS256, -8 EdDSA) ; sign_count : dernier compteur de signature vu.
CREATE TABLE IF NOT EXISTS user_passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  alg INTEGER NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  transports TEXT,
  aaguid TEXT,
  backed_up INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id);

-- Règles de connexion du serveur, réglées par l'administrateur : « double authentification obligatoire pour les
-- administrateurs » (mfa.require.admins) et « … pour les MJ » (mfa.require.gms), valeur '1' ou '0'. Pas de ligne : non.
CREATE TABLE IF NOT EXISTS auth_policy (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
