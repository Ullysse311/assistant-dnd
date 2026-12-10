-- 4.0 (lot B, chantier musique) : comptes Spotify liés par chaque utilisateur et playlist de campagne de chaque MJ.
-- Migration additive et idempotente : deux tables nouvelles (IF NOT EXISTS), aucune donnée touchée.
--
-- music_accounts : le compte Spotify qu'un utilisateur a lié (OAuth Authorization Code + PKCE, services/spotify.js).
--   Jetons d'accès et de rafraîchissement CHIFFRÉS avec la clé du serveur (lib/crypto.js, AES-256-GCM), jamais renvoyés
--   au client ; expires_at = fin de validité du jeton d'accès (ISO). remote_id et display_name : identifiant et nom du
--   compte Spotify (montrés à son seul propriétaire). Délier efface la ligne ; un compte supprimé aussi (account.erase).
CREATE TABLE IF NOT EXISTS music_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'spotify',
  remote_id TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT '',
  enc_access TEXT NOT NULL,
  enc_refresh TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- music_playlists : la playlist Spotify qu'un MJ a créée ou choisie pour une campagne (sur SON compte : chaque MJ a la
--   sienne). Seuls l'identifiant et le nom sont gardés ; le contenu reste chez Spotify.
CREATE TABLE IF NOT EXISTS music_playlists (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  playlist_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  created_here INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (campaign_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_music_playlists_user ON music_playlists(user_id);
