// Bilan de santé du serveur : partagé par la CLI (node scripts/admin.mjs doctor) et l'API d'administration
// (GET /api/admin/health, écran Réglages → Administration). Chaque point : ok, warn (à regarder) ou error
// (à corriger), avec la marche à suivre, en français ou en anglais (versions natives, pas de traduction à la volée).
import fs from 'node:fs';
import path from 'node:path';
import { now } from '../lib/ids.js';
import { readOffsite, OFFSITE_LATE_H, RESTORE_LATE_D } from './offsite.js';
import { hostChecks } from './hote.js';
import { parseSmtpUrl, isLoopback } from '../lib/smtp.js';
import { mailState } from './mail.js';
import { etatTaches, lireEtat } from '../lib/taches.js';
import { lentesResume } from '../db/lentes.js';
// 3.2 (lot 8, SV3 + QA11) : lenteur, certificat HTTPS, sonde de production
import { recentes, SEUIL_LENTEUR_MS, MIN_LENTEUR } from './mesures.js';
import { derniereLecture, jugerCertificat, hoteCertificat } from './certificat.js';
import { sondeOn, dernierResultat, RETARD_MS as SONDE_RETARD_MS } from './sonde.js';

const T = {
  fr: {
    node: 'Grimoire {v}, Node.js {node}',
    'node.fix': 'Node.js 22 ou plus est nécessaire (l\'image Docker l\'inclut).',
    baseUrl: 'Adresse publique : {url}',
    baseHttp: 'Adresse publique en HTTP : {url}',
    'baseHttp.local': 'Normal en développement. En production, BASE_URL doit commencer par https:// (deploy/.env).',
    'baseHttp.fix': 'BASE_URL doit commencer par https:// (deploy/.env) : sans HTTPS, ni le connecteur Claude ni les notifications ne fonctionnent.',
    proxy: 'Proxy de confiance : {v}',
    proxyMissing: 'TRUST_PROXY n\'est pas réglé alors que le site est servi en HTTPS',
    'proxyMissing.fix': 'Derrière Caddy (installation standard), mets TRUST_PROXY=1 : sinon les limites de connexion s\'appliquent à l\'adresse du proxy, donc à tout le monde à la fois.',
    secretEnv: 'Secret fourni par SECRET (garde-le avec tes sauvegardes)',
    secretFile: 'Secret : {file}',
    secretMode: 'Secret : {file} (droits {mode})',
    'secretMode.fix': 'chmod 600 {file}',
    secretNone: 'Aucun secret',
    'secretNone.fix': 'Redémarre l\'application : elle en crée un dans DATA_DIR/secret.',
    db: 'Base de données : {size}, vérification rapide « {check} »',
    'db.fix': 'Arrête l\'application et restaure la dernière sauvegarde (deploy/restore.sh).',
    wal: 'Journal : {mode}',
    'wal.fix': 'Le mode WAL est attendu (l\'application le règle au démarrage).',
    walBig: 'Journal WAL volumineux : {size}',
    'walBig.fix': 'Redémarre l\'application (le journal est replié dans la base à la fermeture).',
    migOk: 'Schéma à jour (migrations : {n})',
    dbCheck: 'Contrôle d’intégrité de la nuit : bon ({date}) ; statistiques : {analyse} ; compactage : {vacuum}',
    dbCheckNone: 'Contrôle d’intégrité quotidien : pas encore passé (il tourne chaque nuit à 2 h)',
    dbCheckBad: 'Contrôle d’intégrité de la nuit en défaut ({date}) : {result}',
    'dbCheckBad.fix': 'Fais une sauvegarde tout de suite (elle peut encore servir), puis arrête l’application et restaure la dernière sauvegarde saine (deploy/restore.sh).',
    dbCheckLate: 'Contrôle d’intégrité quotidien en retard : le dernier date du {date}',
    'dbCheckLate.fix': 'Le planificateur des tâches ne tourne plus : redémarre l’application (sudo docker compose restart app).',
    never: 'jamais',
    dbSlowOff: 'Journal des requêtes lentes coupé (SLOW_QUERY_MS=0)',
    dbSlowNone: 'Requêtes lentes (plus de {ms} ms) depuis le démarrage : aucune',
    dbSlow: 'Requêtes lentes (plus de {ms} ms) depuis le démarrage : {n} ; la plus lente : {max} ms ({sql})',
    tasks: 'Tâches planifiées : {n} en attente ; planificateur : {who}',
    tasksHere: 'ce processus',
    tasksOther: 'un autre processus',
    tasksNobody: 'aucun processus en ce moment',
    tasksLate: 'Tâches planifiées : {late} en retard de plus de 15 minutes ({n} en attente)',
    'tasksLate.fix': 'Le planificateur des tâches ne tourne pas : redémarre l’application (sudo docker compose restart app) ; les tâches en retard passeront une fois.',
    migMissing: 'Migrations non appliquées : {list}',
    'migMissing.fix': 'Redémarre l\'application : elle applique les migrations au démarrage.',
    client: 'Client web assemblé (version {v})',
    clientMissing: 'Client web incomplet, manque : {list}',
    'clientMissing.fix': 'Reconstruis : sudo /opt/grimoire/deploy/update.sh (ou npm run build sans Docker).',
    srd: 'Données de règles SRD 5.2.1 (fichiers : {n})',
    srdNone: 'Aucune donnée SRD dans {dir}',
    'srdNone.fix': 'Le dossier web/data doit être présent (il fait partie du code source).',
    fonts: 'Polices hébergées sur le serveur',
    fontsNone: 'Polices absentes (web/fonts)',
    'fontsNone.fix': 'npm run fonts, puis reconstruis : l\'appli utilise les polices du système en attendant.',
    admins: 'Administrateurs actifs : {n}',
    adminPending: 'Aucun administrateur encore : une invitation administrateur attend',
    'adminPending.fix': 'Ouvre le lien affiché au premier démarrage (docker compose logs app | grep -i invit), ou : sudo /opt/grimoire/deploy/admin.sh invite --admin',
    adminNone: 'Aucun administrateur actif',
    'adminNone.fix': 'sudo /opt/grimoire/deploy/admin.sh invite --admin (puis ouvre le lien affiché).',
    push: 'Notifications push actives (contact : {subject})',
    'push.fix': 'Mets ton adresse dans VAPID_SUBJECT=mailto:toi@… (deploy/.env) : certains services de push refusent une adresse d\'exemple.',
    pushOff: 'Notifications push désactivées (pas de clés VAPID)',
    'pushOff.fix': 'Retire VAPID_AUTO=0, ou renseigne VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY (deploy/.env).',
    ai: 'Clé Anthropic du serveur configurée (modèles {m1} / {m2})',
    aiNone: 'Pas de clé Anthropic sur le serveur : chacun peut mettre la sienne, ou le MJ celle de la campagne (facultatif)',
    mailNone: 'Courriels non réglés (facultatif) : ni mot de passe oublié, ni invitation, ni résumé par courriel',
    'mailNone.fix': 'Pour les activer : SMTP_URL et MAIL_FROM dans deploy/.env (voir le guide de déploiement), puis redémarre.',
    mailOk: 'Courriels réglés : {server}, expéditeur {from} ({sent} envoyé(s) depuis le démarrage)',
    mailBad: 'Réglage SMTP_URL illisible : {error}',
    'mailBad.fix': 'Corrige SMTP_URL dans deploy/.env (smtp://utilisateur:motdepasse@hôte:587 ou smtps://…:465 ; @ du nom d’utilisateur écrit %40), puis redémarre.',
    mailFail: 'Dernier envoi de courriel en échec ({at}) : {error}',
    'mailFail.fix': 'Vérifie SMTP_URL et MAIL_FROM (deploy/.env), puis « Envoyer un courriel d’essai » plus bas.',
    mailPlain: 'Courriels envoyés sans chiffrement (?tls=off) vers {server}',
    'mailPlain.fix': 'Garde ?tls=off pour un relais sur la même machine ou le même réseau privé ; sinon, retire-le (STARTTLS) ou passe en smtps://.',
    disk: 'Place libre : {free} sur {total} ({pct} %)',
    'disk.fix': 'Libère de la place : sudo docker system prune, anciennes archives dans /var/backups/grimoire.',
    diskUnknown: 'Place disque inconnue',
    uploads: 'Fichiers envoyés : {n}, {size}',
    backupNone: 'Aucune sauvegarde connue',
    'backupNone.fix': 'Réglages → Administration → Sauvegardes → « Sauvegarder maintenant », ou sudo /opt/grimoire/deploy/backup.sh ; vérifie aussi la tâche quotidienne (cat /etc/cron.d/grimoire).',
    backup: 'Dernière sauvegarde : {date} (il y a {h} h){archive}',
    backupFromApp: ' (faite depuis l’appli)',
    backupAppCount: ' ; sauvegardes de l’appli gardées : {n}',
    backupDaily: 'Sauvegarde quotidienne du serveur (deploy/backup.sh) : dernière le {date} (il y a {h} h)',
    backupDailyNone: 'Sauvegarde quotidienne du serveur (deploy/backup.sh) : jamais passée',
    'backupDailyNone.fix': 'Les sauvegardes de l’appli ne gardent ni deploy/.env ni de copie hors du serveur : vérifie la tâche quotidienne (cat /etc/cron.d/grimoire) et lance sudo /opt/grimoire/deploy/backup.sh.',
    backupOffsite: ' ; la copie hors serveur a échoué',
    'backupLate.fix': 'La sauvegarde quotidienne ne passe plus : sudo tail -n 30 /var/log/grimoire-backup.log',
    'backupOffsite.fix': 'Teste rclone : rclone lsd <remote>: (guide de déploiement, § 9.3).',
    process: 'Application lancée depuis {h} h, mémoire {mem}, connexions en temps réel : {sse}',
    offsiteOk: 'Copie hors serveur : {date} vers l’ordinateur (il y a {h} h){archive}',
    offsiteLate: 'Copie hors serveur : la dernière date du {date} (il y a {d} jours)',
    'offsiteLate.fix': 'Allume l’ordinateur qui reçoit la copie (la tâche « Grimoire - copie des sauvegardes » la rattrape toute seule), ou lance sur lui : node scripts/serveur.mjs copie (guide de déploiement, § 9.2).',
    offsiteRclone: 'Copie hors serveur : envoyée par rclone avec la sauvegarde de la nuit',
    offsiteNone: 'Aucune copie des sauvegardes hors du serveur',
    'offsiteNone.fix': 'Si le serveur disparaît, ses sauvegardes disparaissent avec lui : installe la copie quotidienne vers ton ordinateur (node scripts/serveur.mjs copie --installer) ou rclone (guide de déploiement, § 9.2 et 9.3).',
    restoreOk: 'Test de restauration réussi le {date} ({what})',
    restoreLate: 'Dernier test de restauration réussi le {date} (il y a {d} jours)',
    'restoreLate.fix': 'La copie quotidienne le refait tous les 30 jours ; pour le lancer maintenant, sur l’ordinateur : node scripts/serveur.mjs copie --tester',
    restoreFailed: 'Test de restauration en échec le {date} : {error}',
    'restoreFailed.fix': 'La copie de cette nuit-là n’est pas utilisable : vérifie la sauvegarde du serveur (sudo /opt/grimoire/deploy/restore.sh --check <archive>), puis relance sur l’ordinateur : node scripts/serveur.mjs copie --tester',
    restoreNone: 'Aucun test de restauration noté',
    'restoreNone.fix': 'Sur l’ordinateur qui reçoit la copie : node scripts/serveur.mjs copie --tester',
    errorsNone: 'Journal des erreurs : rien de nouveau depuis 24 h',
    errorsNew: 'Journal des erreurs : {n} erreur(s) nouvelle(s) depuis 24 h ({c} fois en tout)',
    'errorsNew.fix': 'Réglages → Administration → Journal des erreurs : copie le rapport pour Claude ou pour qui maintient l’appli, puis marque-les comme vues.',
    // 3.2 (lot 8, SV3 + QA11) : lenteur, certificat, sauvegarde de la nuit manquée, sonde de production
    slowOk: 'Temps de réponse des {min} dernières minutes : 95 % des requêtes en moins de {p95} ms ({n} requêtes)',
    slowBad: 'Serveur lent : 95 % des requêtes en plus de {p95} ms sur les {min} dernières minutes ({n} requêtes)',
    'slowBad.fix': 'Réglages → Administration → Serveur en direct montre les routes les plus lentes ; regarde aussi la mémoire et la place disque. Un redémarrage (sudo docker compose restart app) soulage en attendant.',
    certOk: 'Certificat HTTPS de {host} : valable jusqu’au {date} (encore {d} jours)',
    certSoon: 'Certificat HTTPS de {host} : expire le {date} (dans {d} jours)',
    'certSoon.fix': 'Caddy renouvelle seul ses certificats 30 jours avant l’échéance : vérifie qu’il tourne, que les ports 80 et 443 sont ouverts et que le nom de domaine pointe sur le serveur (sudo docker compose logs caddy | tail -n 50).',
    certUnread: 'Certificat HTTPS de {host} : lecture impossible depuis le serveur ({error})',
    certNone: 'Certificat HTTPS : pas encore lu (deux fois par jour)',
    backupMissed: 'Sauvegarde de la nuit manquée : la dernière du serveur date du {date} (il y a {h} h)',
    probeOk: 'Sonde de production : tous les parcours passent ({date}, {ms} ms)',
    probeFail: 'Sonde de production en échec ({date}) : {steps}',
    'probeFail.fix': 'Réglages → Administration → Surveillance → Sonde de production : l’étape en échec et son message ; le journal des erreurs en dit souvent plus.',
    probePending: 'Sonde de production allumée : premier passage dans quelques minutes',
    probeLate: 'Sonde de production : dernier passage le {date}',
    title: 'Bilan de santé du Grimoire de la Guilde — {url}',
    sumErr: 'Problèmes à corriger : {e} ; points à regarder : {w}.',
    sumWarn: 'Rien de bloquant ; points à regarder : {w}.',
    sumOk: 'Tout va bien.',
  },
  en: {
    node: 'Grimoire {v}, Node.js {node}',
    'node.fix': 'Node.js 22 or later is required (the Docker image includes it).',
    baseUrl: 'Public address: {url}',
    baseHttp: 'Public address over HTTP: {url}',
    'baseHttp.local': 'Fine for development. In production, BASE_URL must start with https:// (deploy/.env).',
    'baseHttp.fix': 'BASE_URL must start with https:// (deploy/.env): without HTTPS, neither the Claude connector nor notifications work.',
    proxy: 'Trusted proxy: {v}',
    proxyMissing: 'TRUST_PROXY is not set although the site is served over HTTPS',
    'proxyMissing.fix': 'Behind Caddy (standard install), set TRUST_PROXY=1: otherwise sign-in limits apply to the proxy address, i.e. to everyone at once.',
    secretEnv: 'Secret provided by SECRET (keep it with your backups)',
    secretFile: 'Secret: {file}',
    secretMode: 'Secret: {file} (permissions {mode})',
    'secretMode.fix': 'chmod 600 {file}',
    secretNone: 'No secret',
    'secretNone.fix': 'Restart the app: it creates one in DATA_DIR/secret.',
    db: 'Database: {size}, quick check "{check}"',
    'db.fix': 'Stop the app and restore the latest backup (deploy/restore.sh).',
    wal: 'Journal: {mode}',
    'wal.fix': 'WAL mode is expected (the app sets it on start-up).',
    walBig: 'Large WAL journal: {size}',
    'walBig.fix': 'Restart the app (the journal is folded into the database on shutdown).',
    migOk: 'Schema up to date (migrations: {n})',
    dbCheck: 'Nightly integrity check: good ({date}); statistics: {analyse}; compaction: {vacuum}',
    dbCheckNone: 'Daily integrity check: not run yet (it runs every night at 2 am)',
    dbCheckBad: 'Nightly integrity check failed ({date}): {result}',
    'dbCheckBad.fix': 'Take a backup right away (it may still be useful), then stop the app and restore the last healthy backup (deploy/restore.sh).',
    dbCheckLate: 'Daily integrity check is late: the last one is from {date}',
    'dbCheckLate.fix': 'The task scheduler is no longer running: restart the app (sudo docker compose restart app).',
    never: 'never',
    dbSlowOff: 'Slow query log off (SLOW_QUERY_MS=0)',
    dbSlowNone: 'Slow queries (over {ms} ms) since start-up: none',
    dbSlow: 'Slow queries (over {ms} ms) since start-up: {n}; slowest: {max} ms ({sql})',
    tasks: 'Scheduled tasks: {n} pending; scheduler: {who}',
    tasksHere: 'this process',
    tasksOther: 'another process',
    tasksNobody: 'no process at the moment',
    tasksLate: 'Scheduled tasks: {late} more than 15 minutes late ({n} pending)',
    'tasksLate.fix': 'The task scheduler is not running: restart the app (sudo docker compose restart app); late tasks will run once.',
    migMissing: 'Migrations not applied: {list}',
    'migMissing.fix': 'Restart the app: it applies migrations on start-up.',
    client: 'Web client built (version {v})',
    clientMissing: 'Web client incomplete, missing: {list}',
    'clientMissing.fix': 'Rebuild: sudo /opt/grimoire/deploy/update.sh (or npm run build without Docker).',
    srd: 'SRD 5.2.1 rules data (files: {n})',
    srdNone: 'No SRD data in {dir}',
    'srdNone.fix': 'The web/data folder must be present (it is part of the source code).',
    fonts: 'Fonts self-hosted on the server',
    fontsNone: 'Fonts missing (web/fonts)',
    'fontsNone.fix': 'npm run fonts, then rebuild: the app uses system fonts meanwhile.',
    admins: 'Active administrators: {n}',
    adminPending: 'No administrator yet: an administrator invitation is waiting',
    'adminPending.fix': 'Open the link printed on first start (docker compose logs app | grep -i invit), or: sudo /opt/grimoire/deploy/admin.sh invite --admin',
    adminNone: 'No active administrator',
    'adminNone.fix': 'sudo /opt/grimoire/deploy/admin.sh invite --admin (then open the printed link).',
    push: 'Push notifications on (contact: {subject})',
    'push.fix': 'Put your address in VAPID_SUBJECT=mailto:you@… (deploy/.env): some push services reject an example address.',
    pushOff: 'Push notifications off (no VAPID keys)',
    'pushOff.fix': 'Remove VAPID_AUTO=0, or set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (deploy/.env).',
    ai: 'Server Anthropic key configured (models {m1} / {m2})',
    aiNone: 'No Anthropic key on the server: everyone can add their own, or the GM one for the campaign (optional)',
    mailNone: 'Email not set up (optional): no forgotten password, invitations or summaries by email',
    'mailNone.fix': 'To turn it on: SMTP_URL and MAIL_FROM in deploy/.env (see the deployment guide), then restart.',
    mailOk: 'Email set up: {server}, sender {from} ({sent} sent since startup)',
    mailBad: 'SMTP_URL cannot be read: {error}',
    'mailBad.fix': 'Fix SMTP_URL in deploy/.env (smtp://user:password@host:587 or smtps://…:465; write an @ in the user name as %40), then restart.',
    mailFail: 'Last email failed ({at}): {error}',
    'mailFail.fix': 'Check SMTP_URL and MAIL_FROM (deploy/.env), then “Send a test email” below.',
    mailPlain: 'Emails sent without encryption (?tls=off) to {server}',
    'mailPlain.fix': 'Keep ?tls=off for a relay on the same machine or private network; otherwise remove it (STARTTLS) or switch to smtps://.',
    disk: 'Free space: {free} of {total} ({pct}%)',
    'disk.fix': 'Free some space: sudo docker system prune, old archives in /var/backups/grimoire.',
    diskUnknown: 'Free space unknown',
    uploads: 'Uploaded files: {n}, {size}',
    backupNone: 'No known backup',
    'backupNone.fix': 'Settings → Administration → Backups → “Back up now”, or sudo /opt/grimoire/deploy/backup.sh; also check the daily job (cat /etc/cron.d/grimoire).',
    backup: 'Latest backup: {date} ({h} h ago){archive}',
    backupFromApp: ' (made from the app)',
    backupAppCount: '; backups kept from the app: {n}',
    backupDaily: 'Daily server backup (deploy/backup.sh): latest on {date} ({h} h ago)',
    backupDailyNone: 'Daily server backup (deploy/backup.sh): never ran',
    'backupDailyNone.fix': 'Backups made from the app keep neither deploy/.env nor an off-site copy: check the daily job (cat /etc/cron.d/grimoire) and run sudo /opt/grimoire/deploy/backup.sh.',
    backupOffsite: '; the off-site copy failed',
    'backupLate.fix': 'The daily backup is no longer running: sudo tail -n 30 /var/log/grimoire-backup.log',
    'backupOffsite.fix': 'Test rclone: rclone lsd <remote>: (deployment guide, § 9.3).',
    process: 'App running for {h} h, memory {mem}, live connections: {sse}',
    offsiteOk: 'Off-site copy: {date} to the computer ({h} h ago){archive}',
    offsiteLate: 'Off-site copy: the latest one is from {date} ({d} days ago)',
    'offsiteLate.fix': 'Turn on the computer that receives the copy (the “Grimoire - copie des sauvegardes” task catches up by itself), or run on it: node scripts/serveur.mjs copie (deployment guide, § 9.2).',
    offsiteRclone: 'Off-site copy: sent by rclone with the nightly backup',
    offsiteNone: 'No copy of the backups off the server',
    'offsiteNone.fix': 'If the server disappears, its backups disappear with it: set up the daily copy to your computer (node scripts/serveur.mjs copie --installer) or rclone (deployment guide, § 9.2 and 9.3).',
    restoreOk: 'Restore test passed on {date} ({what})',
    restoreLate: 'Latest successful restore test on {date} ({d} days ago)',
    'restoreLate.fix': 'The daily copy reruns it every 30 days; to run it now, on the computer: node scripts/serveur.mjs copie --tester',
    restoreFailed: 'Restore test failed on {date}: {error}',
    'restoreFailed.fix': 'That night’s copy is not usable: check the server backup (sudo /opt/grimoire/deploy/restore.sh --check <archive>), then rerun on the computer: node scripts/serveur.mjs copie --tester',
    restoreNone: 'No restore test recorded',
    'restoreNone.fix': 'On the computer that receives the copy: node scripts/serveur.mjs copie --tester',
    errorsNone: 'Error log: nothing new in the last 24 h',
    errorsNew: 'Error log: {n} new error(s) in the last 24 h ({c} times in all)',
    'errorsNew.fix': 'Settings → Administration → Error log: copy the report for Claude or whoever maintains the app, then mark them as seen.',
    // 3.2 (lot 8, SV3 + QA11): slowness, certificate, missed nightly backup, production probe
    slowOk: 'Response times over the last {min} minutes: 95% of requests under {p95} ms ({n} requests)',
    slowBad: 'Slow server: 95% of requests above {p95} ms over the last {min} minutes ({n} requests)',
    'slowBad.fix': 'Settings → Administration → Live server shows the slowest routes; also check memory and disk space. A restart (sudo docker compose restart app) helps in the meantime.',
    certOk: 'HTTPS certificate of {host}: valid until {date} ({d} days left)',
    certSoon: 'HTTPS certificate of {host}: expires on {date} (in {d} days)',
    'certSoon.fix': 'Caddy renews its certificates by itself 30 days ahead: check that it runs, that ports 80 and 443 are open and that the domain name points to the server (sudo docker compose logs caddy | tail -n 50).',
    certUnread: 'HTTPS certificate of {host}: cannot be read from the server ({error})',
    certNone: 'HTTPS certificate: not read yet (twice a day)',
    backupMissed: 'Nightly backup missed: the latest server backup is from {date} ({h} h ago)',
    probeOk: 'Production probe: every path passes ({date}, {ms} ms)',
    probeFail: 'Production probe failing ({date}): {steps}',
    'probeFail.fix': 'Settings → Administration → Monitoring → Production probe: the failing step and its message; the error log often says more.',
    probePending: 'Production probe on: first run in a few minutes',
    probeLate: 'Production probe: last run on {date}',
    title: 'Grimoire de la Guilde health check — {url}',
    sumErr: 'Number of problems to fix: {e}; items to look at: {w}.',
    sumWarn: 'Nothing blocking; items to look at: {w}.',
    sumOk: 'All good.',
  },
};

const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k]) : m));

export function human(bytes, lang = 'fr') {
  const u = lang === 'en' ? ['B', 'KB', 'MB', 'GB', 'TB'] : ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0, n = Number(bytes) || 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  const v = i ? n.toFixed(1) : String(n);
  return `${lang === 'en' ? v : v.replace('.', ',')} ${u[i]}`;
}
const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
export function dirSize(dir) {
  let bytes = 0, files = 0;
  if (!fs.existsSync(dir)) return { bytes, files };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const s = dirSize(p); bytes += s.bytes; files += s.files; } else if (e.isFile()) { bytes += fs.statSync(p).size; files += 1; }
  }
  return { bytes, files };
}
const stamp = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') : '—');

/** Archives faites depuis l'appli (services/backups.js), dans DATA_DIR/backups. */
const APP_ARCHIVE_RE = /^grimoire-\d{8}-\d{6}(?:-\d{1,3})?\.tar\.gz$/;

/**
 * Dernière sauvegarde, la plus récente de : repère de deploy/backup.sh (DATA_DIR/backups/last-backup.json), archives
 * faites depuis l'appli (même dossier), sinon copies .db locales. Rend { date, archive, type, offsite, source
 * ('server' | 'app' | 'copy'), server (repère de backup.sh ou null), appCount } ou null.
 */
export function lastBackup(cfg) {
  let server = null;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, 'last-backup.json'), 'utf8'));
    if (m?.date && !Number.isNaN(Date.parse(m.date))) server = { date: m.date, archive: m.archive || null, type: m.type || null, offsite: m.offsite ?? null };
  } catch { /* pas de repère */ }
  const names = fs.existsSync(cfg.backupsDir) ? fs.readdirSync(cfg.backupsDir) : [];
  const apps = names.filter((f) => APP_ARCHIVE_RE.test(f)).map((f) => { try { return { f, at: fs.statSync(path.join(cfg.backupsDir, f)).mtime.toISOString() }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
  const app = apps[0] ? { date: apps[0].at, archive: apps[0].f, type: 'appli', offsite: null } : null;
  let best = server && app ? (Date.parse(app.date) > Date.parse(server.date) ? { ...app, source: 'app' } : { ...server, source: 'server' }) : server ? { ...server, source: 'server' } : app ? { ...app, source: 'app' } : null;
  if (!best) {
    const files = names.filter((f) => /^grimoire-.*\.db$/.test(f)).sort();
    if (!files.length) return null;
    const f = files[files.length - 1];
    best = { date: fs.statSync(path.join(cfg.backupsDir, f)).mtime.toISOString(), archive: f, type: null, offsite: null, source: 'copy' };
  }
  return { ...best, server, appCount: apps.length };
}

/**
 * Bilan de santé. `ctx` : { config, db, version, hub? }. Rend { ok, errors, warnings, checks:[{id, level, text, fix?}], title, summary }.
 * Avec `hub` (appel depuis le serveur en marche), ajoute l'état du processus (durée, mémoire, connexions temps réel).
 */
export function healthReport(ctx, { lang = 'fr' } = {}) {
  const L = lang === 'en' ? 'en' : 'fr';
  const tx = (k, p) => fill(T[L][k] ?? T.fr[k] ?? k, p);
  const cfg = ctx.config;
  const checks = [];
  const add = (id, level, key, p = {}, fixKey = '', fp = p) => checks.push({ id, level, text: tx(key, p), ...(fixKey ? { fix: tx(fixKey, fp) } : {}) });

  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 22 ? 'ok' : 'error', 'node', { v: ctx.version, node: process.versions.node }, major >= 22 ? '' : 'node.fix');
  if (ctx.hub) {
    const mem = process.memoryUsage().rss;
    add('process', 'ok', 'process', { h: Math.floor(process.uptime() / 3600), mem: human(mem, L), sse: ctx.hub.count() });
  }

  // adresse publique et proxy
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(cfg.baseUrl);
  if (cfg.secure) add('base-url', 'ok', 'baseUrl', { url: cfg.baseUrl });
  else add('base-url', local ? 'warn' : 'error', 'baseHttp', { url: cfg.baseUrl }, local ? 'baseHttp.local' : 'baseHttp.fix');
  const tp = String(cfg.trustProxy).toLowerCase();
  if (cfg.secure && ['false', '0', ''].includes(tp)) add('trust-proxy', 'warn', 'proxyMissing', {}, 'proxyMissing.fix');
  else add('trust-proxy', 'ok', 'proxy', { v: cfg.trustProxy });

  // secret
  const secretFile = path.join(cfg.dataDir, 'secret');
  if (process.env.SECRET) add('secret', 'ok', 'secretEnv');
  else if (fs.existsSync(secretFile)) {
    const mode = fs.statSync(secretFile).mode & 0o777;
    if (mode & 0o077) add('secret', 'warn', 'secretMode', { file: secretFile, mode: mode.toString(8) }, 'secretMode.fix');
    else add('secret', 'ok', 'secretFile', { file: secretFile });
  } else add('secret', 'error', 'secretNone', {}, 'secretNone.fix');

  // base de données
  let quick = 'unknown';
  try { quick = ctx.db.pragma('quick_check', { simple: true }); } catch (e) { quick = e.message; }
  add('db', quick === 'ok' ? 'ok' : 'error', 'db', { size: human(fileSize(cfg.dbFile), L), check: quick }, quick === 'ok' ? '' : 'db.fix');
  const jm = ctx.db.pragma('journal_mode', { simple: true });
  add('db-wal', jm === 'wal' ? 'ok' : 'warn', 'wal', { mode: jm }, jm === 'wal' ? '' : 'wal.fix');
  const wal = fileSize(`${cfg.dbFile}-wal`);
  if (wal > 256 * 1024 * 1024) add('db-wal-size', 'warn', 'walBig', { size: human(wal, L) }, 'walBig.fix');
  const migDir = path.join(cfg.root, 'server', 'db', 'migrations');
  const files = fs.existsSync(migDir) ? fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')) : [];
  const applied = new Set(ctx.db.prepare('SELECT name FROM _migrations').all().map((r) => r.name));
  const missing = files.filter((f) => !applied.has(f));
  if (missing.length) add('migrations', 'error', 'migMissing', { list: missing.join(', ') }, 'migMissing.fix');
  else add('migrations', 'ok', 'migOk', { n: applied.size });
  // 2.13 (SV5) : contrôle d'intégrité de la nuit (tâche base.controle), statistiques et compactage ; requêtes lentes
  try {
    const ctl = lireEtat(ctx, 'base', 'controle');
    const ana = lireEtat(ctx, 'base', 'analyse');
    const vac = lireEtat(ctx, 'base', 'vacuum');
    if (!ctl) add('db-check', 'ok', 'dbCheckNone');
    else if (!ctl.ok) add('db-check', 'error', 'dbCheckBad', { date: stamp(ctl.at), result: ctl.result }, 'dbCheckBad.fix');
    else if (Date.now() - Date.parse(ctl.at) > 48 * 3600e3) add('db-check', 'warn', 'dbCheckLate', { date: stamp(ctl.at) }, 'dbCheckLate.fix');
    else add('db-check', 'ok', 'dbCheck', { date: stamp(ctl.at), analyse: ana ? stamp(ana.at) : tx('never'), vacuum: vac ? stamp(vac.at) : tx('never') });
  } catch { /* table absente : migration non appliquée (signalée plus haut) */ }
  const slow = lentesResume(ctx.lentes);
  if (!slow.actif) add('db-slow', 'ok', 'dbSlowOff');
  else if (!slow.total) add('db-slow', 'ok', 'dbSlowNone', { ms: slow.seuilMs });
  else add('db-slow', 'ok', 'dbSlow', { ms: slow.seuilMs, n: slow.total, max: slow.plusLente.maxMs, sql: slow.plusLente.sql.slice(0, 120) });
  // 2.13 (BK2) : tâches planifiées (en retard = le planificateur ne tourne pas)
  try {
    const tk = etatTaches(ctx);
    const who = tx(tk.lock ? (tk.lock.here ? 'tasksHere' : 'tasksOther') : 'tasksNobody');
    if (tk.late) add('tasks', 'warn', 'tasksLate', { late: tk.late, n: tk.pending }, 'tasksLate.fix');
    else add('tasks', 'ok', 'tasks', { n: tk.pending, who });
  } catch { /* table absente */ }

  // client web et données
  const absent = ['app.js', 'app.css', 'i18n-fr.json', 'i18n-en.json', 'build.json'].filter((f) => !fs.existsSync(path.join(cfg.webDist, f)));
  let built = '—';
  try { built = JSON.parse(fs.readFileSync(path.join(cfg.webDist, 'build.json'), 'utf8')).version || '—'; } catch { /* absent */ }
  if (absent.length) add('client', 'error', 'clientMissing', { list: absent.join(', ') }, 'clientMissing.fix');
  else add('client', 'ok', 'client', { v: built });
  const srd = fs.existsSync(cfg.srdDir) ? fs.readdirSync(cfg.srdDir).filter((f) => f.endsWith('.json')).length : 0;
  if (srd) add('srd', 'ok', 'srd', { n: srd });
  else add('srd', 'error', 'srdNone', { dir: cfg.srdDir }, 'srdNone.fix');
  if (fs.existsSync(path.join(cfg.webDir, 'fonts', 'fonts.css'))) add('fonts', 'ok', 'fonts');
  else add('fonts', 'warn', 'fontsNone', {}, 'fontsNone.fix');

  // comptes
  const admins = ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE is_admin = 1 AND disabled = 0').get().n;
  const pendingAdmin = ctx.db.prepare('SELECT COUNT(*) n FROM invites WHERE used_at IS NULL AND expires_at > ? AND make_admin = 1').get(now()).n;
  if (admins) add('admin', 'ok', 'admins', { n: admins });
  else if (pendingAdmin) add('admin', 'warn', 'adminPending', {}, 'adminPending.fix');
  else add('admin', 'error', 'adminNone', {}, 'adminNone.fix');

  // notifications push
  if (cfg.vapidPublic && cfg.vapidPrivate) {
    const generic = /example\.(com|fr|org)/.test(cfg.vapidSubject);
    add('push', generic ? 'warn' : 'ok', 'push', { subject: cfg.vapidSubject }, generic ? 'push.fix' : '');
  } else add('push', 'warn', 'pushOff', {}, 'pushOff.fix');

  // IA (facultative)
  if (cfg.anthropicKey) add('ai', 'ok', 'ai', { m1: cfg.aiModel, m2: cfg.aiModelFast });
  else add('ai', 'ok', 'aiNone');

  // courriels (facultatifs, 2.7) : réglés ou non, réglage lisible, dernier échec depuis le dernier envoi réussi
  if (!cfg.smtpUrl) add('mail', 'ok', 'mailNone', {}, 'mailNone.fix');
  else {
    let smtp = null;
    try { smtp = parseSmtpUrl(cfg.smtpUrl); } catch (e) { add('mail', 'error', 'mailBad', { error: e.message }, 'mailBad.fix'); }
    if (smtp) {
      const st = mailState(ctx);
      const failed = st.lastError && (!st.lastOkAt || st.lastError.at > st.lastOkAt);
      if (failed) add('mail', 'warn', 'mailFail', { at: stamp(st.lastError.at), error: st.lastError.message }, 'mailFail.fix');
      else add('mail', 'ok', 'mailOk', { server: st.server, from: st.from, sent: st.sent });
      if (smtp.tlsOff && !isLoopback(smtp.host)) add('mail-tls', 'warn', 'mailPlain', { server: st.server }, 'mailPlain.fix');
    }
  }

  // place disque
  try {
    const st = fs.statfsSync(cfg.dataDir);
    const free = st.bavail * st.bsize, total = st.blocks * st.bsize;
    const pct = total ? Math.round((free / total) * 100) : 100;
    // 3.2 (SV3) : à regarder dès que le disque est plein à 80 % (moins de 20 % libres)
    const level = free < 200 * 1024 * 1024 ? 'error' : free < 1024 * 1024 * 1024 || pct < 20 ? 'warn' : 'ok';
    add('disk', level, 'disk', { free: human(free, L), total: human(total, L), pct }, level === 'ok' ? '' : 'disk.fix');
  } catch { add('disk', 'warn', 'diskUnknown'); }
  const up = dirSize(cfg.uploadsDir);
  add('uploads', 'ok', 'uploads', { n: up.files, size: human(up.bytes, L) });

  // sauvegardes
  const lb = lastBackup(cfg);
  const hoursAgo = (d) => Math.max(0, Math.round((Date.now() - Date.parse(d)) / 3600e3));
  if (!lb) add('backup', 'warn', 'backupNone', {}, 'backupNone.fix');
  else {
    const h = hoursAgo(lb.date);
    const late = h > 48;
    const p = { date: stamp(lb.date), h, archive: (lb.archive ? ` — ${path.basename(lb.archive)}` : '') + (lb.source === 'app' ? tx('backupFromApp') : '') + (lb.offsite === false ? tx('backupOffsite') : '') + (lb.appCount ? tx('backupAppCount', { n: lb.appCount }) : '') };
    add('backup', late || lb.offsite === false ? 'warn' : 'ok', 'backup', p, late ? 'backupLate.fix' : lb.offsite === false ? 'backupOffsite.fix' : '');
    // une sauvegarde récente faite depuis l'appli ne doit pas cacher une tâche quotidienne arrêtée (ou jamais lancée)
    if (lb.source === 'app') {
      if (!lb.server) add('backup-daily', 'warn', 'backupDailyNone', {}, 'backupDailyNone.fix');
      else if (hoursAgo(lb.server.date) > 48) add('backup-daily', 'warn', 'backupDaily', { date: stamp(lb.server.date), h: hoursAgo(lb.server.date) }, 'backupLate.fix');
    }
    // 3.2 (SV3) : sauvegarde de la nuit manquée (repère de deploy/backup.sh de plus de 26 h, avant le retard de 48 h)
    if (lb.server) {
      const hs = hoursAgo(lb.server.date);
      if (hs > 26 && hs <= 48) add('backup-missed', 'warn', 'backupMissed', { date: stamp(lb.server.date), h: hs }, 'backupLate.fix');
    }
  }

  // copie hors serveur (2.2.1) : copie rapatriée sur l'ordinateur de l'administrateur (scripts/serveur.mjs copie) ou rclone.
  // « offsite » (surveillé par les alertes) n'existe qu'une fois la copie mise en place ; sinon « offsite-none », un conseil.
  const off = readOffsite(cfg);
  if (off) {
    const h = hoursAgo(off.date);
    if (h > OFFSITE_LATE_H) add('offsite', 'warn', 'offsiteLate', { date: stamp(off.date), d: Math.floor(h / 24) }, 'offsiteLate.fix');
    else add('offsite', 'ok', 'offsiteOk', { date: stamp(off.date), h, archive: off.archive ? ` — ${off.archive}` : '' });
    const rt = off.restoreTest;
    if (!rt) add('restore-test', 'warn', 'restoreNone', {}, 'restoreNone.fix');
    else if (!rt.ok) add('restore-test', 'error', 'restoreFailed', { date: stamp(rt.date), error: rt.error || '?' }, 'restoreFailed.fix');
    else {
      const d = Math.floor(hoursAgo(rt.date) / 24);
      const what = [rt.version ? `v${rt.version}` : '', ...Object.entries(rt.counts || {}).map(([k, n]) => `${k} ${n}`)].filter(Boolean).join(', ');
      if (d > RESTORE_LATE_D) add('restore-test', 'warn', 'restoreLate', { date: stamp(rt.date), d }, 'restoreLate.fix');
      else add('restore-test', 'ok', 'restoreOk', { date: stamp(rt.date), what: what || '—' });
    }
  } else if (lb?.server?.offsite === true || (lb?.source === 'server' && lb.offsite === true)) add('offsite', 'ok', 'offsiteRclone');
  else add('offsite-none', 'warn', 'offsiteNone', {}, 'offsiteNone.fix');
  // hôte (3.2, SV4, chantier sauvegarde-hote) : résultat du dernier « durcir --verifier » ; rien tant qu'il n'a pas tourné
  for (const p of hostChecks(ctx.config, { lang: L })) checks.push(p);

  // journal des erreurs (2.2.1) : erreurs du serveur ou du navigateur apparues ou revenues depuis 24 h, pas encore vues
  try {
    const since = new Date(Date.now() - 86400e3).toISOString();
    const e = ctx.db.prepare('SELECT COUNT(*) n, COALESCE(SUM(count), 0) c FROM error_log WHERE seen_at IS NULL AND last_at > ?').get(since);
    if (e.n) add('errors', 'warn', 'errorsNew', { n: e.n, c: e.c }, 'errorsNew.fix');
    else add('errors', 'ok', 'errorsNone');
  } catch { /* table absente : migration non appliquée (signalée plus haut) */ }

  // 3.2 (lot 8, SV3) : lenteur (15 dernières minutes, mesures du processus en marche)
  if (ctx.mesures) {
    const r = recentes(ctx, 15);
    if (r.n >= MIN_LENTEUR && (r.p95 ?? 0) > SEUIL_LENTEUR_MS) add('slow', 'warn', 'slowBad', { min: r.min, p95: Math.round(r.p95), n: r.n }, 'slowBad.fix');
    else if (r.n) add('slow', 'ok', 'slowOk', { min: r.min, p95: Math.max(1, Math.round(r.p95 ?? 0)), n: r.n });
  }
  // certificat HTTPS (lu deux fois par jour sur l'adresse publique : services/certificat.js)
  const cible = hoteCertificat(cfg);
  if (cible) {
    const lu = derniereLecture(ctx);
    const j = jugerCertificat(lu?.ok ? lu : null, Date.now());
    if (j) add('cert', j.level, j.level === 'ok' ? 'certOk' : 'certSoon', { host: lu.host, date: stamp(lu.validTo).slice(0, 10), d: Math.max(0, j.days) }, j.level === 'ok' ? '' : 'certSoon.fix');
    else if (lu) add('cert', 'ok', 'certUnread', { host: lu.host, error: lu.error || '?' });
    else add('cert', 'ok', 'certNone');
  }
  // 3.2 (lot 8, QA11) : sonde de production (seulement quand l'administrateur l'a allumée)
  try {
    if (sondeOn(ctx)) {
      const r = dernierResultat(ctx);
      if (!r) add('probe', 'ok', 'probePending');
      else if (!r.ok) add('probe', 'error', 'probeFail', { date: stamp(r.at), steps: (r.steps || []).filter((x) => !x.ok).map((x) => `${x.id} (${x.error || '?'})`).join(', ') || '?' }, 'probeFail.fix');
      else if (Date.now() - Date.parse(r.at) > SONDE_RETARD_MS) add('probe', 'warn', 'probeLate', { date: stamp(r.at) }, 'tasksLate.fix');
      else add('probe', 'ok', 'probeOk', { date: stamp(r.at), ms: r.ms });
    }
  } catch { /* table absente */ }

  const errors = checks.filter((c) => c.level === 'error').length;
  const warnings = checks.filter((c) => c.level === 'warn').length;
  return {
    ok: errors === 0, errors, warnings, checks,
    title: tx('title', { url: cfg.baseUrl }),
    summary: errors ? tx('sumErr', { e: errors, w: warnings }) : warnings ? tx('sumWarn', { w: warnings }) : tx('sumOk'),
    checkedAt: new Date().toISOString(),
  };
}

/** Texte pour le terminal. */
export function healthText(r) {
  const mark = { ok: '✓', warn: '!', error: '✗' };
  return [r.title, '', ...r.checks.flatMap((c) => [`${mark[c.level]} ${c.text}`, ...(c.fix ? [`    → ${c.fix}`] : [])]), '', r.summary].join('\n');
}
