// Configuration lue dans l'environnement (voir docs/ARCHITECTURE.md)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
  // secret : fourni, sinon créé une fois et conservé dans DATA_DIR/secret
  let secret = env.SECRET;
  const secretFile = path.join(dataDir, 'secret');
  if (!secret) {
    if (fs.existsSync(secretFile)) secret = fs.readFileSync(secretFile, 'utf8').trim();
    else { secret = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(secretFile, secret, { mode: 0o600 }); }
  }
  // clés VAPID (notifications push) : fournies, sinon créées une fois et conservées dans DATA_DIR/vapid.json
  let vapidPublic = env.VAPID_PUBLIC_KEY || '', vapidPrivate = env.VAPID_PRIVATE_KEY || '';
  if (!vapidPublic || !vapidPrivate) {
    const vf = path.join(dataDir, 'vapid.json');
    try {
      if (fs.existsSync(vf)) ({ publicKey: vapidPublic, privateKey: vapidPrivate } = JSON.parse(fs.readFileSync(vf, 'utf8')));
      else if (env.VAPID_AUTO !== '0') {
        const keys = createRequire(import.meta.url)('web-push').generateVAPIDKeys();
        fs.writeFileSync(vf, JSON.stringify(keys), { mode: 0o600 });
        ({ publicKey: vapidPublic, privateKey: vapidPrivate } = keys);
      }
    } catch { vapidPublic = ''; vapidPrivate = ''; }
  }
  const baseUrl = (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/+$/, '');
  // environnement d'essai (2.7, A5) : copie des données, aucune sortie (push, Slack, IA payée par d'autres, rappels, alertes)
  const essai = ['1', 'true', 'oui', 'yes'].includes(String(env.GRIMOIRE_ESSAI || '').trim().toLowerCase());
  return {
    port: Number(env.PORT || 3000),
    baseUrl,
    secure: baseUrl.startsWith('https://'),
    dataDir,
    uploadsDir: path.join(dataDir, 'uploads'),
    backupsDir: path.join(dataDir, 'backups'),
    // sauvegardes faites depuis l'appli (Réglages → Administration) : nombre d'archives gardées dans DATA_DIR/backups
    appBackupsKeep: Number.isInteger(Number(env.KEEP_APP_BACKUPS)) && Number(env.KEEP_APP_BACKUPS) >= 1 ? Math.min(50, Number(env.KEEP_APP_BACKUPS)) : 5,
    // alertes automatiques aux administrateurs (2.2.1) : bilan de santé toutes les ALERTS_EVERY_MIN minutes (60 par défaut,
    // 5 au moins) ; ALERTS=0 les coupe
    alerts: env.ALERTS !== '0' && !essai,
    alertsEveryMin: Number.isInteger(Number(env.ALERTS_EVERY_MIN)) && Number(env.ALERTS_EVERY_MIN) >= 5 ? Math.min(1440, Number(env.ALERTS_EVERY_MIN)) : 60,
    // environnement d'essai (2.7, A5 ; server/lib/essai.js) et date de la copie des données (bandeau de l'appli)
    essai,
    essaiCopie: essai && env.GRIMOIRE_ESSAI_COPIE && !Number.isNaN(Date.parse(env.GRIMOIRE_ESSAI_COPIE)) ? env.GRIMOIRE_ESSAI_COPIE : null,
    // 2.13 (QA8) : hasard et horloge de test (server/lib/hasard.js) pour rejouer un échec à l'identique ; ignorés en
    // production (NODE_ENV=production : image Docker et service systemd)
    testSeed: env.NODE_ENV !== 'production' && /^\d{1,15}$/.test(String(env.GRIMOIRE_TEST_GRAINE || '').trim()) ? Number(String(env.GRIMOIRE_TEST_GRAINE).trim()) : null,
    // 3.2 (lot 10, BK9) : faux webhook Discord local (http://127.0.0.1:<port>/api/webhooks/…) accepté pour les tests de
    // bout en bout ; ignoré en production
    testDiscord: env.NODE_ENV !== 'production' && env.GRIMOIRE_TEST_DISCORD === '1',
    // 4.0 (chantier musique) : identifiant client de l'application Spotify de l'hébergeur (services/spotify.js) ; vide :
    // aucune fonction Spotify. Adresse de retour à déclarer chez Spotify : <BASE_URL>/api/spotify/retour
    spotifyClientId: String(env.SPOTIFY_CLIENT_ID || '').trim(),
    // doublure locale de Spotify pour les tests de bout en bout (server/lib/spotify-doublure.js) ; ignorée en production
    testSpotify: env.NODE_ENV !== 'production' && env.GRIMOIRE_TEST_SPOTIFY === '1',
    testClock: env.NODE_ENV !== 'production' && env.GRIMOIRE_TEST_HORLOGE && !Number.isNaN(Date.parse(env.GRIMOIRE_TEST_HORLOGE)) ? new Date(Date.parse(env.GRIMOIRE_TEST_HORLOGE)).toISOString() : null,
    // 4.3 (Forge express) : version annoncée par le serveur (journal des versions, nouveautés, « En service ») figée
    // pendant la visite de QA9 sur celle des captures de référence ; ignorée en production
    testVersion: env.NODE_ENV !== 'production' && /^\d+\.\d+\.\d+$/.test(String(env.GRIMOIRE_TEST_VERSION || '').trim()) ? String(env.GRIMOIRE_TEST_VERSION).trim() : null,
    secret,
    // 2.7 (A5) : pas de clé du serveur dans un environnement d'essai (ses requêtes seraient payées pour une copie de test)
    anthropicKey: essai ? '' : env.ANTHROPIC_API_KEY || '',
    aiModel: env.AI_MODEL || 'claude-sonnet-5-5',
    aiModelFast: env.AI_MODEL_FAST || 'claude-haiku-5-5',
    vapidPublic,
    vapidPrivate,
    vapidSubject: env.VAPID_SUBJECT || 'mailto:admin@example.com',
    // derrière Caddy (docker-compose) : TRUST_PROXY=1 ; exposé directement : false (sinon X-Forwarded-For contourne les limites)
    trustProxy: env.TRUST_PROXY ?? 'false',
    logLevel: env.LOG_LEVEL || 'info',
    maxUploadMb: Number(env.MAX_UPLOAD_MB || 8),
    // fichiers audio du MJ (ambiance sonore, 2.9) : taille maximale d'un fichier (doit rester sous MAX_REQUEST_BODY de Caddy)
    maxAudioMb: Number(env.MAX_AUDIO_MB) > 0 ? Math.floor(Number(env.MAX_AUDIO_MB)) : 20,
    // import d'une campagne venue d'un autre Grimoire (2.6, A8) : taille maximale de l'archive (envoyée par morceaux de 4 Mo)
    campaignImportMaxMb: Number(env.MAX_CAMPAIGN_IMPORT_MB) > 0 ? Math.floor(Number(env.MAX_CAMPAIGN_IMPORT_MB)) : 2048,
    sessionDays: Number(env.SESSION_DAYS || 60),
    // 3.1 (BK6) : requêtes par minute et par jeton d'API personnel sur /api/v1
    apiTokenRateLimit: Number(env.API_TOKEN_RATE_LIMIT) > 0 ? Math.floor(Number(env.API_TOKEN_RATE_LIMIT)) : 120,
    extraRedirectUris: String(env.OAUTH_EXTRA_REDIRECT_URIS || '').split(',').map((x) => x.trim()).filter(Boolean),
    // ÉCHECS de connexion par minute et par adresse IP : connexion à l'appli ET page /authorize du connecteur Claude
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT) > 0 ? Math.floor(Number(env.LOGIN_RATE_LIMIT)) : 10,
    // échecs de connexion sur un même compte en 15 minutes (toutes adresses) avant le ralentissement des appareils inconnus
    loginAccountLimit: Number(env.LOGIN_ACCOUNT_LIMIT) > 0 ? Math.floor(Number(env.LOGIN_ACCOUNT_LIMIT)) : 30,
    // au-delà : un essai toutes les N secondes pour les appareils INCONNUS du compte (un appareil connu n'est pas ralenti)
    loginAccountSpacing: env.LOGIN_ACCOUNT_SPACING !== undefined && env.LOGIN_ACCOUNT_SPACING !== '' && Number(env.LOGIN_ACCOUNT_SPACING) >= 0 ? Number(env.LOGIN_ACCOUNT_SPACING) : 30,
    // courriels facultatifs (2.7, A6) : sans SMTP_URL, aucune fonction de courriel n'apparaît et rien n'est envoyé.
    // SMTP_URL = smtp://utilisateur:motdepasse@hôte:587 (STARTTLS) ou smtps://…:465 ; MAIL_FROM = « Nom <adresse> »
    // (par défaut : l'utilisateur SMTP s'il a la forme d'une adresse, sinon grimoire@<hôte de BASE_URL>)
    smtpUrl: String(env.SMTP_URL || '').trim(),
    mailFrom: String(env.MAIL_FROM || '').trim(),
    serveSourceMaps: env.SOURCE_MAPS === '1',
    // 2.13 (SV5) : journal des requêtes lentes (server/db/lentes.js) : seuil en millisecondes (0 coupe la mesure) et part
    // des exécutions mesurées (0 à 1)
    slowQueryMs: env.SLOW_QUERY_MS !== undefined && env.SLOW_QUERY_MS !== '' && Number(env.SLOW_QUERY_MS) >= 0 ? Number(env.SLOW_QUERY_MS) : 50,
    slowQuerySample: Number(env.SLOW_QUERY_SAMPLE) > 0 && Number(env.SLOW_QUERY_SAMPLE) <= 1 ? Number(env.SLOW_QUERY_SAMPLE) : 1,
    root: ROOT,
    webDir: path.join(ROOT, 'web'),
    webDist: env.WEB_DIST ? path.resolve(env.WEB_DIST) : path.join(ROOT, 'web', 'dist'),
    srdDir: env.SRD_DIR || path.join(ROOT, 'web', 'data'),
    dbFile: env.DB_FILE || path.join(dataDir, 'grimoire.db'),
  };
}
