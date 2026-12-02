#!/usr/bin/env node
// Petite CLI d'administration du Grimoire de la Guilde (à lancer sur le serveur).
//
//   Avec Docker :  docker compose exec app node scripts/admin.mjs <commande> [options]
//   Sans Docker :  sudo -u grimoire env DATA_DIR=/var/lib/grimoire node scripts/admin.mjs <commande> [options]
//
// La configuration (DATA_DIR, BASE_URL…) est lue dans l'environnement, comme pour le serveur.
// Toutes les commandes acceptent --json (sortie machine) quand elles affichent un résultat.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../server/config.js';
import { openDb, migrate } from '../server/db/index.js';
import { createUser } from '../server/services/users.js';
import { createInvite } from '../server/services/campaigns.js';
import { hashPassword } from '../server/lib/crypto.js';
import { now } from '../server/lib/ids.js';

const USAGE = `Administration du Grimoire de la Guilde

Utilisation : node scripts/admin.mjs <commande> [options]

Commandes :
  create-admin <identifiant> [--name "Nom affiché"] [--email adresse] [--password-stdin]
        Crée un compte administrateur (mot de passe demandé sans écho).
  reset-password <identifiant> [--password-stdin]
        Change le mot de passe d'un compte et le déconnecte de tous ses appareils.
  invite [--campaign <id>] [--role player|gm|guest] [--admin] [--days 14] [--note "texte"]
        Crée un lien d'invitation à usage unique et affiche son adresse.
        Sans --campaign : création de compte seule (utile avec --admin).
  list-users
        Liste les comptes, leurs campagnes et leurs connexions actives.
  list-campaigns
        Liste les campagnes (identifiant à utiliser avec invite --campaign).
  disable <identifiant> [--force]
        Désactive un compte (connexion impossible) et coupe ses sessions et jetons Claude.
  enable <identifiant>
        Réactive un compte désactivé.
  revoke-sessions <identifiant>
        Déconnecte un compte partout : sessions du site et jetons du connecteur Claude.
  stats
        Chiffres clés : comptes, campagnes, contenu, taille de la base et des fichiers.
  doctor
        Bilan de santé du serveur (base, configuration, client, place disque, notifications,
        dernière sauvegarde…) avec la marche à suivre pour chaque point. Code 1 s'il y a un problème.

Options communes :
  --json             sortie JSON (pour les scripts)
  --password-stdin   lit le mot de passe sur l'entrée standard (une ligne)
  -h, --help         affiche cette aide

Exemples :
  node scripts/admin.mjs create-admin julien --name "Julien"
  node scripts/admin.mjs invite --admin --days 7
  node scripts/admin.mjs invite --campaign AbCdEf123456 --role player
  printf '%s\\n' 'un-mot-de-passe-solide' | node scripts/admin.mjs reset-password noah --password-stdin
`;

/** Erreur d'utilisation ou métier : message affiché tel quel, code de sortie choisi. */
class CliError extends Error {
  constructor(message, exitCode = 1) { super(message); this.exitCode = exitCode; }
}

const ROLES = ['player', 'gm', 'guest'];
const ROLE_FR = { player: 'joueur', gm: 'MJ', guest: 'invité' };

// ------------------------------------------------------------------ saisie du mot de passe

function readAllStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

/** Saisie sans écho dans un terminal (le texte tapé n'apparaît pas). */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    let pw = '';
    const done = (err) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stderr.write('\n');
      if (err) reject(err); else resolve(pw);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return done();
        if (ch === '\u0003') return done(new CliError('Saisie annulée.', 130));
        if (ch === '\u007f' || ch === '\b') { pw = pw.slice(0, -1); continue; }
        pw += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function readPassword({ fromStdin, confirm = true }) {
  let pw;
  if (fromStdin) {
    pw = (await readAllStdin()).replace(/\r?\n$/, '');
  } else {
    if (!process.stdin.isTTY) {
      throw new CliError("Pas de terminal pour saisir le mot de passe : ajoute --password-stdin et envoie-le sur l'entrée standard\n(ex. : printf '%s\\n' 'mot-de-passe' | node scripts/admin.mjs … --password-stdin), ou lance docker compose exec sans -T.");
    }
    pw = await promptHidden('Mot de passe (8 caractères minimum) : ');
    if (confirm) {
      const again = await promptHidden('Confirme le mot de passe : ');
      if (again !== pw) throw new CliError('Les deux saisies ne correspondent pas. Rien n’a été modifié.');
    }
  }
  if (pw.length < 8) throw new CliError('Mot de passe trop court (8 caractères minimum). Rien n’a été modifié.');
  if (pw.length > 200) throw new CliError('Mot de passe trop long (200 caractères maximum). Rien n’a été modifié.');
  return pw;
}

// ------------------------------------------------------------------ outils

function findUser(ctx, username) {
  if (!username) throw new CliError('Identifiant manquant. Voir --help.', 2);
  const u = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!u) throw new CliError(`Aucun compte « ${username} ». Liste des comptes : node scripts/admin.mjs list-users`);
  return u;
}

/** Coupe toutes les connexions d'un compte (site + connecteur Claude). */
function revokeAll(ctx, userId) {
  const t = now();
  return ctx.db.transaction(() => ({
    sessions: ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId).changes,
    oauthTokens: ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(t, userId).changes,
    oauthCodes: ctx.db.prepare('DELETE FROM oauth_codes WHERE user_id = ? AND used_at IS NULL').run(userId).changes,
  }))();
}

function dirSize(dir) {
  let bytes = 0, files = 0;
  if (!fs.existsSync(dir)) return { bytes, files };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const s = dirSize(p); bytes += s.bytes; files += s.files; }
    else if (e.isFile()) { bytes += fs.statSync(p).size; files += 1; }
  }
  return { bytes, files };
}
const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
function human(bytes) {
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i ? n.toFixed(1).replace('.', ',') : n} ${u[i]}`;
}
const day = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') : '—');

function table(rows, cols) {
  const w = cols.map((c) => Math.max(c.title.length, ...rows.map((r) => String(r[c.key] ?? '').length)));
  const line = (cells) => cells.map((s, i) => String(s ?? '').padEnd(w[i])).join('  ').trimEnd();
  return [line(cols.map((c) => c.title)), line(w.map((n) => '-'.repeat(n))), ...rows.map((r) => line(cols.map((c) => r[c.key])))].join('\n');
}

// ------------------------------------------------------------------ commandes

async function cmdCreateAdmin(ctx, args, o) {
  const username = args[0];
  if (!username) throw new CliError('Utilisation : create-admin <identifiant> [--name "Nom"]', 2);
  if (ctx.db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
    throw new CliError(`Le compte « ${username} » existe déjà. Pour changer son mot de passe : reset-password ${username}`);
  }
  const password = await readPassword({ fromStdin: o['password-stdin'] });
  const u = createUser(ctx, { username, displayName: o.name || username, email: o.email, password, isAdmin: true, lang: o.lang || 'fr' });
  return { json: { ok: true, user: u, loginUrl: ctx.config.baseUrl }, text: `Administrateur « ${u.username} » (${u.displayName}) créé.\nConnecte-toi sur ${ctx.config.baseUrl}` };
}

async function cmdResetPassword(ctx, args, o) {
  const u = findUser(ctx, args[0]);
  const password = await readPassword({ fromStdin: o['password-stdin'] });
  ctx.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), u.id);
  const sessions = ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(u.id).changes;
  return { json: { ok: true, username: u.username, sessionsClosed: sessions }, text: `Mot de passe de « ${u.username} » changé. ${sessions} session(s) fermée(s) : il faut se reconnecter.` };
}

function cmdInvite(ctx, _args, o) {
  const role = o.role || 'player';
  if (!ROLES.includes(role)) throw new CliError(`Rôle inconnu « ${role} » : choisis player (joueur), gm (MJ) ou guest (invité).`, 2);
  const days = o.days === undefined ? 14 : Number(o.days);
  let campaign = null;
  if (o.campaign) {
    campaign = ctx.db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(o.campaign);
    if (!campaign) {
      const list = ctx.db.prepare('SELECT id, name FROM campaigns ORDER BY created_at').all();
      throw new CliError(`Campagne « ${o.campaign} » introuvable.${list.length ? `\nCampagnes existantes :\n${list.map((c) => `  ${c.id}  ${c.name}`).join('\n')}` : '\nAucune campagne : crée-la d’abord dans l’application (compte administrateur).'}`);
    }
  }
  // l'invitation est émise « par le serveur » (created_by NULL), avec les droits d'administrateur
  const inv = createInvite(ctx, { id: null, isAdmin: true }, { campaignId: campaign?.id || null, role, days, note: o.note || 'Créée en ligne de commande', makeAdmin: !!o.admin });
  const what = [campaign ? `campagne « ${campaign.name} », rôle ${ROLE_FR[role]}` : 'compte seul, sans campagne', o.admin ? 'administrateur' : null].filter(Boolean).join(', ');
  return {
    json: { ok: true, url: inv.url, role, campaignId: campaign?.id || null, campaignName: campaign?.name || null, admin: !!o.admin, expiresAt: inv.expiresAt },
    text: `Invitation créée (${what}), valable jusqu'au ${day(inv.expiresAt)} UTC, usage unique :\n\n  ${inv.url}\n\nEnvoie ce lien à la personne concernée par un canal privé.`,
  };
}

function cmdListUsers(ctx) {
  const t = now();
  const rows = ctx.db.prepare(`SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.disabled, u.created_at, u.last_seen_at,
      (SELECT group_concat(c.name || ' (' || m.role || ')', ', ') FROM memberships m JOIN campaigns c ON c.id = m.campaign_id WHERE m.user_id = u.id) AS campaigns,
      (SELECT COUNT(*) FROM auth_sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
      (SELECT COUNT(*) FROM oauth_tokens k WHERE k.user_id = u.id AND k.revoked_at IS NULL AND k.expires_at > ?) AS oauth_tokens
    FROM users u ORDER BY u.created_at`).all(t, t);
  const items = rows.map((r) => ({
    id: r.id, username: r.username, displayName: r.display_name, email: r.email, isAdmin: !!r.is_admin, disabled: !!r.disabled,
    createdAt: r.created_at, lastSeenAt: r.last_seen_at, campaigns: r.campaigns || '', sessions: r.sessions, oauthTokens: r.oauth_tokens,
  }));
  const text = items.length ? table(items.map((i) => ({
    ...i, admin: i.isAdmin ? 'oui' : '', etat: i.disabled ? 'désactivé' : 'actif', vu: day(i.lastSeenAt), conn: `${i.sessions} / ${i.oauthTokens}`,
  })), [
    { key: 'username', title: 'Identifiant' }, { key: 'displayName', title: 'Nom' }, { key: 'admin', title: 'Admin' }, { key: 'etat', title: 'État' },
    { key: 'vu', title: 'Vu la dernière fois' }, { key: 'conn', title: 'Sessions / jetons Claude' }, { key: 'campaigns', title: 'Campagnes (rôle)' },
  ]) : 'Aucun compte pour le moment. Crée le premier : node scripts/admin.mjs create-admin <identifiant>  (ou invite --admin)';
  return { json: { ok: true, items }, text };
}

function cmdListCampaigns(ctx) {
  const items = ctx.db.prepare(`SELECT c.id, c.name, c.created_at AS createdAt,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'gm') AS gms,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'player') AS players,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'guest') AS guests,
      (SELECT COUNT(*) FROM characters h WHERE h.campaign_id = c.id) AS characters
    FROM campaigns c ORDER BY c.created_at`).all();
  const text = items.length ? table(items.map((c) => ({ ...c, cree: day(c.createdAt), membres: `${c.gms} MJ, ${c.players} joueur(s), ${c.guests} invité(s)` })), [
    { key: 'id', title: 'Identifiant' }, { key: 'name', title: 'Nom' }, { key: 'membres', title: 'Membres' }, { key: 'characters', title: 'Personnages' }, { key: 'cree', title: 'Créée le' },
  ]) : 'Aucune campagne. L’administrateur la crée dans l’application (menu des campagnes).';
  return { json: { ok: true, items }, text };
}

function cmdDisable(ctx, args, o) {
  const u = findUser(ctx, args[0]);
  if (u.disabled) return { json: { ok: true, username: u.username, alreadyDisabled: true }, text: `Le compte « ${u.username} » est déjà désactivé.` };
  if (u.is_admin && !o.force) {
    const others = ctx.db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND disabled = 0 AND id != ?').get(u.id).n;
    if (others === 0) throw new CliError(`« ${u.username} » est le dernier administrateur actif : le désactiver bloquerait l’administration. Ajoute --force si c’est vraiment voulu.`);
  }
  ctx.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(u.id);
  const r = revokeAll(ctx, u.id);
  return { json: { ok: true, username: u.username, ...r }, text: `Compte « ${u.username} » désactivé. Sessions fermées : ${r.sessions}, jetons Claude révoqués : ${r.oauthTokens}.` };
}

function cmdEnable(ctx, args) {
  const u = findUser(ctx, args[0]);
  ctx.db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(u.id);
  return { json: { ok: true, username: u.username, wasDisabled: !!u.disabled }, text: u.disabled ? `Compte « ${u.username} » réactivé.` : `Le compte « ${u.username} » était déjà actif.` };
}

function cmdRevokeSessions(ctx, args) {
  const u = findUser(ctx, args[0]);
  const r = revokeAll(ctx, u.id);
  return { json: { ok: true, username: u.username, ...r }, text: `« ${u.username} » est déconnecté partout. Sessions fermées : ${r.sessions}, jetons Claude révoqués : ${r.oauthTokens} (le connecteur Claude demandera une nouvelle autorisation).` };
}

function cmdStats(ctx) {
  const t = now();
  const one = (sql, ...p) => ctx.db.prepare(sql).get(...p).n;
  const cfg = ctx.config;
  const uploads = dirSize(cfg.uploadsDir);
  const lb = lastBackup(cfg);
  const s = {
    version: ctx.version,
    baseUrl: cfg.baseUrl,
    dataDir: cfg.dataDir,
    users: { total: one('SELECT COUNT(*) n FROM users'), admins: one('SELECT COUNT(*) n FROM users WHERE is_admin = 1 AND disabled = 0'), disabled: one('SELECT COUNT(*) n FROM users WHERE disabled = 1'), seenLast7Days: one('SELECT COUNT(*) n FROM users WHERE last_seen_at > ?', new Date(Date.now() - 7 * 86400e3).toISOString()) },
    campaigns: one('SELECT COUNT(*) n FROM campaigns'),
    memberships: one('SELECT COUNT(*) n FROM memberships'),
    characters: one('SELECT COUNT(*) n FROM characters'),
    entries: one('SELECT COUNT(*) n FROM entries WHERE deleted_at IS NULL'),
    entriesInTrash: one('SELECT COUNT(*) n FROM entries WHERE deleted_at IS NOT NULL'),
    comments: one('SELECT COUNT(*) n FROM comments WHERE deleted_at IS NULL'),
    diceRolls: one('SELECT COUNT(*) n FROM dice_rolls'),
    pendingInvites: one('SELECT COUNT(*) n FROM invites WHERE used_at IS NULL AND expires_at > ?', t),
    activeSessions: one('SELECT COUNT(*) n FROM auth_sessions WHERE expires_at > ?', t),
    oauthClients: one('SELECT COUNT(*) n FROM oauth_clients'),
    activeOauthTokens: one('SELECT COUNT(*) n FROM oauth_tokens WHERE revoked_at IS NULL AND expires_at > ?', t),
    pushSubscriptions: one('SELECT COUNT(*) n FROM push_subscriptions'),
    storage: {
      dbBytes: fileSize(cfg.dbFile),
      walBytes: fileSize(`${cfg.dbFile}-wal`),
      uploadsBytes: uploads.bytes,
      uploadsFiles: uploads.files,
      lastBackup: lb ? `${day(lb.date)}${lb.archive ? ` (${path.basename(lb.archive)})` : ''}` : null,
    },
    journalMode: ctx.db.pragma('journal_mode', { simple: true }),
  };
  const text = [
    `Grimoire de la Guilde ${s.version} — ${s.baseUrl}`,
    `Données : ${s.dataDir}`,
    '',
    `Comptes          : ${s.users.total} (dont ${s.users.admins} administrateur(s) actif(s), ${s.users.disabled} désactivé(s), ${s.users.seenLast7Days} vu(s) ces 7 derniers jours)`,
    `Campagnes        : ${s.campaigns} (${s.memberships} adhésion(s))`,
    `Personnages      : ${s.characters}`,
    `Entrées          : ${s.entries} (+ ${s.entriesInTrash} à la corbeille), commentaires : ${s.comments}, jets de dés : ${s.diceRolls}`,
    `Invitations      : ${s.pendingInvites} en attente`,
    `Connexions       : ${s.activeSessions} session(s) du site, ${s.activeOauthTokens} jeton(s) Claude actif(s), ${s.oauthClients} client(s) OAuth, ${s.pushSubscriptions} abonnement(s) push`,
    `Base de données  : ${human(s.storage.dbBytes)} (+ journal WAL ${human(s.storage.walBytes)}, mode ${s.journalMode})`,
    `Fichiers envoyés : ${s.storage.uploadsFiles} fichier(s), ${human(s.storage.uploadsBytes)}`,
    `Dernière copie   : ${s.storage.lastBackup || 'aucune dans ' + cfg.backupsDir}`,
  ].join('\n');
  return { json: { ok: true, ...s }, text };
}

/** Dernière sauvegarde : repère écrit par deploy/backup.sh (DATA_DIR/backups/last-backup.json), sinon copies .db locales. */
function lastBackup(cfg) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, 'last-backup.json'), 'utf8'));
    if (m?.date) return { date: m.date, archive: m.archive || null, type: m.type || null, offsite: m.offsite ?? null };
  } catch { /* pas de repère */ }
  const files = fs.existsSync(cfg.backupsDir) ? fs.readdirSync(cfg.backupsDir).filter((f) => /^grimoire-.*\.db$/.test(f)).sort() : [];
  if (!files.length) return null;
  const f = files[files.length - 1];
  return { date: fs.statSync(path.join(cfg.backupsDir, f)).mtime.toISOString(), archive: f, type: null, offsite: null };
}

/** Bilan de santé : chaque point est ok, warn (à regarder) ou error (à corriger), avec la marche à suivre. */
function cmdDoctor(ctx) {
  const cfg = ctx.config;
  const checks = [];
  const add = (id, level, text, fix = '') => checks.push({ id, level, text, ...(fix ? { fix } : {}) });

  // version et Node
  const major = Number(process.versions.node.split('.')[0]);
  add('node', major >= 22 ? 'ok' : 'error', `Grimoire ${ctx.version}, Node.js ${process.versions.node}`, major >= 22 ? '' : 'Node.js 22 ou plus est nécessaire (l\'image Docker l\'inclut).');

  // adresse publique et proxy
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(cfg.baseUrl);
  if (cfg.secure) add('base-url', 'ok', `Adresse publique : ${cfg.baseUrl}`);
  else add('base-url', local ? 'warn' : 'error', `Adresse publique en HTTP : ${cfg.baseUrl}`, local ? 'Normal en développement. En production, BASE_URL doit commencer par https:// (deploy/.env).' : 'BASE_URL doit commencer par https:// (deploy/.env) : sans HTTPS, ni le connecteur Claude ni les notifications ne fonctionnent.');
  const tp = String(cfg.trustProxy).toLowerCase();
  if (cfg.secure && ['false', '0', ''].includes(tp)) add('trust-proxy', 'warn', 'TRUST_PROXY n\'est pas réglé alors que le site est servi en HTTPS', 'Derrière Caddy (installation standard), mets TRUST_PROXY=1 : sinon les limites de connexion s\'appliquent à l\'adresse du proxy, donc à tout le monde à la fois.');
  else add('trust-proxy', 'ok', `Proxy de confiance : ${cfg.trustProxy}`);

  // secret
  const secretFile = path.join(cfg.dataDir, 'secret');
  if (process.env.SECRET) add('secret', 'ok', 'Secret fourni par SECRET (pense à le garder dans tes sauvegardes)');
  else if (fs.existsSync(secretFile)) {
    const mode = fs.statSync(secretFile).mode & 0o777;
    add('secret', mode & 0o077 ? 'warn' : 'ok', `Secret : ${secretFile}${mode & 0o077 ? ` (droits ${mode.toString(8)})` : ''}`, mode & 0o077 ? `chmod 600 ${secretFile}` : '');
  } else add('secret', 'error', 'Aucun secret', 'Redémarre l\'application : elle en crée un dans DATA_DIR/secret.');

  // base de données
  let quick = 'inconnu';
  try { quick = ctx.db.pragma('quick_check', { simple: true }); } catch (e) { quick = e.message; }
  add('db', quick === 'ok' ? 'ok' : 'error', `Base de données : ${human(fileSize(cfg.dbFile))}, vérification rapide « ${quick} »`, quick === 'ok' ? '' : 'Arrête l\'application et restaure la dernière sauvegarde (deploy/restore.sh).');
  const mode = ctx.db.pragma('journal_mode', { simple: true });
  add('db-wal', mode === 'wal' ? 'ok' : 'warn', `Journal : ${mode}`, mode === 'wal' ? '' : 'Le mode WAL est attendu (l\'application le règle au démarrage).');
  const wal = fileSize(`${cfg.dbFile}-wal`);
  if (wal > 256 * 1024 * 1024) add('db-wal-size', 'warn', `Journal WAL volumineux : ${human(wal)}`, 'Redémarre l\'application (le journal est replié dans la base à la fermeture).');
  const migDir = path.join(cfg.root, 'server', 'db', 'migrations');
  const files = fs.existsSync(migDir) ? fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')) : [];
  const applied = new Set(ctx.db.prepare('SELECT name FROM _migrations').all().map((r) => r.name));
  const missing = files.filter((f) => !applied.has(f));
  add('migrations', missing.length ? 'error' : 'ok', missing.length ? `Migrations non appliquées : ${missing.join(', ')}` : `Schéma à jour (${applied.size} migration(s))`, missing.length ? 'Redémarre l\'application : elle applique les migrations au démarrage.' : '');

  // client web et données
  const need = ['app.js', 'app.css', 'i18n-fr.json', 'i18n-en.json', 'build.json'];
  const absent = need.filter((f) => !fs.existsSync(path.join(cfg.webDist, f)));
  let built = '';
  try { built = JSON.parse(fs.readFileSync(path.join(cfg.webDist, 'build.json'), 'utf8')).version; } catch { /* absent */ }
  add('client', absent.length ? 'error' : 'ok', absent.length ? `Client web incomplet, manque : ${absent.join(', ')}` : `Client web assemblé (version ${built})`, absent.length ? 'Reconstruis l\'image : sudo /opt/grimoire/deploy/update.sh (ou npm run build sans Docker).' : '');
  const srd = fs.existsSync(cfg.srdDir) ? fs.readdirSync(cfg.srdDir).filter((f) => f.endsWith('.json')).length : 0;
  add('srd', srd ? 'ok' : 'error', srd ? `Données de règles SRD 5.2.1 : ${srd} fichier(s)` : `Aucune donnée SRD dans ${cfg.srdDir}`, srd ? '' : 'Le dossier web/data doit être présent (il fait partie du code source).');
  const fonts = fs.existsSync(path.join(cfg.webDir, 'fonts', 'fonts.css'));
  add('fonts', fonts ? 'ok' : 'warn', fonts ? 'Polices hébergées sur le serveur' : 'Polices absentes (web/fonts)', fonts ? '' : 'npm run fonts, puis reconstruis : l\'appli marche avec les polices du système en attendant.');

  // comptes
  const admins = ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE is_admin = 1 AND disabled = 0').get().n;
  const pendingAdmin = ctx.db.prepare('SELECT COUNT(*) n FROM invites WHERE used_at IS NULL AND expires_at > ? AND make_admin = 1').get(now()).n;
  if (admins) add('admin', 'ok', `${admins} administrateur(s) actif(s)`);
  else add('admin', pendingAdmin ? 'warn' : 'error', pendingAdmin ? 'Aucun administrateur encore : une invitation administrateur attend' : 'Aucun administrateur actif', pendingAdmin ? 'Ouvre le lien affiché au premier démarrage (journal : docker compose logs app | grep invite), ou : admin.sh invite --admin' : 'sudo /opt/grimoire/deploy/admin.sh invite --admin (puis ouvre le lien affiché).');

  // notifications push
  if (cfg.vapidPublic && cfg.vapidPrivate) {
    const generic = /example\.(com|fr|org)/.test(cfg.vapidSubject);
    add('push', generic ? 'warn' : 'ok', `Notifications push actives (contact : ${cfg.vapidSubject})`, generic ? 'Mets ton adresse dans VAPID_SUBJECT=mailto:toi@… (deploy/.env) : certains services de push refusent une adresse d\'exemple.' : '');
  } else add('push', 'warn', 'Notifications push désactivées (pas de clés VAPID)', 'Retire VAPID_AUTO=0, ou renseigne VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY (deploy/.env).');

  // IA
  add('ai', 'ok', cfg.anthropicKey ? `Clé Anthropic du serveur configurée (modèles ${cfg.aiModel} / ${cfg.aiModelFast})` : 'Pas de clé Anthropic sur le serveur : chacun peut mettre la sienne, ou le MJ celle de la campagne (facultatif)');

  // place disque
  try {
    const st = fs.statfsSync(cfg.dataDir);
    const free = st.bavail * st.bsize, total = st.blocks * st.bsize;
    const pct = total ? Math.round((free / total) * 100) : 100;
    const level = free < 200 * 1024 * 1024 ? 'error' : free < 1024 * 1024 * 1024 || pct < 10 ? 'warn' : 'ok';
    add('disk', level, `Place libre : ${human(free)} sur ${human(total)} (${pct} %)`, level === 'ok' ? '' : 'Libère de la place : sudo docker system prune, anciennes archives dans /var/backups/grimoire.');
  } catch { add('disk', 'warn', 'Place disque inconnue (statfs indisponible)'); }
  const up = dirSize(cfg.uploadsDir);
  add('uploads', 'ok', `Fichiers envoyés : ${up.files}, ${human(up.bytes)}`);

  // sauvegardes
  const lb = lastBackup(cfg);
  if (!lb) add('backup', 'warn', 'Aucune sauvegarde connue', 'Lance sudo /opt/grimoire/deploy/backup.sh, et vérifie la tâche quotidienne (cat /etc/cron.d/grimoire).');
  else {
    const hours = Math.round((Date.now() - Date.parse(lb.date)) / 3600e3);
    const late = !(hours <= 48);
    const off = lb.offsite === false ? ' ; la copie hors serveur a échoué' : '';
    add('backup', late || lb.offsite === false ? 'warn' : 'ok', `Dernière sauvegarde : ${day(lb.date)} (il y a ${hours} h)${lb.archive ? ` — ${path.basename(lb.archive)}` : ''}${off}`, late ? 'La sauvegarde quotidienne ne passe plus : sudo tail -n 30 /var/log/grimoire-backup.log' : lb.offsite === false ? 'Teste rclone : rclone lsd <remote>: (voir le guide, § 9.3).' : '');
  }

  const errors = checks.filter((c) => c.level === 'error').length;
  const warns = checks.filter((c) => c.level === 'warn').length;
  const mark = { ok: '✓', warn: '!', error: '✗' };
  const text = [
    `Bilan de santé du Grimoire de la Guilde — ${cfg.baseUrl}`,
    '',
    ...checks.flatMap((c) => [`${mark[c.level]} ${c.text}`, ...(c.fix ? [`    → ${c.fix}`] : [])]),
    '',
    errors ? `${errors} problème(s) à corriger, ${warns} point(s) à regarder.` : warns ? `Rien de bloquant ; ${warns} point(s) à regarder.` : 'Tout va bien.',
  ].join('\n');
  return { json: { ok: errors === 0, errors, warnings: warns, checks }, text, exitCode: errors ? 1 : 0 };
}

const COMMANDS = {
  'create-admin': cmdCreateAdmin,
  'reset-password': cmdResetPassword,
  invite: cmdInvite,
  'list-users': cmdListUsers,
  'list-campaigns': cmdListCampaigns,
  disable: cmdDisable,
  enable: cmdEnable,
  'revoke-sessions': cmdRevokeSessions,
  stats: cmdStats,
  doctor: cmdDoctor,
};

// ------------------------------------------------------------------ point d'entrée

export async function main(argv = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        name: { type: 'string' },
        email: { type: 'string' },
        lang: { type: 'string' },
        'password-stdin': { type: 'boolean' },
        campaign: { type: 'string' },
        role: { type: 'string' },
        admin: { type: 'boolean' },
        days: { type: 'string' },
        note: { type: 'string' },
        force: { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    const opt = /'([^']+)'/.exec(e.message)?.[1];
    const why = e.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `Option inconnue : ${opt}` : e.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' ? `Valeur manquante ou invalide pour ${opt}` : e.message;
    throw new CliError(`${why}. Aide : node scripts/admin.mjs --help`, 2);
  }
  const { values: o, positionals } = parsed;
  const [command, ...args] = positionals;
  if (o.help || command === 'help') { process.stdout.write(USAGE); return 0; }
  if (!command) { process.stderr.write(USAGE); return 2; }
  const fn = COMMANDS[command];
  if (!fn) throw new CliError(`Commande inconnue « ${command} ». Commandes : ${Object.keys(COMMANDS).join(', ')}. Aide : node scripts/admin.mjs --help`, 2);

  const config = loadConfig();
  const db = openDb(config.dbFile);
  migrate(db);
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const ctx = { config, db, hub: null, version: pkg.version };
  try {
    const out = await fn(ctx, args, o);
    process.stdout.write((o.json ? JSON.stringify(out.json) : out.text) + '\n');
    return out.exitCode || 0;
  } finally {
    db.close();
  }
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().then((code) => { process.exitCode = code; }, (e) => {
    // erreurs métier du serveur (AppError) : message clair ; autres : message brut
    const message = e?.message || String(e);
    process.stderr.write(`Erreur : ${message}\n`);
    process.exitCode = e instanceof CliError ? e.exitCode : 1;
  });
}
