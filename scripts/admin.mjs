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
import { healthReport, healthText, lastBackup, dirSize, human } from '../server/services/health.js';
import { createResetLink, revokeEverywhere, revokeIssued } from '../server/services/admin.js';
import { revokeByCreator } from '../server/services/display.js';
import { logAdmin, listAdmin } from '../server/lib/audit.js';
import { adminReset as resetMfa, policy as mfaPolicy, setPolicy as setMfaPolicy } from '../server/services/mfa.js';

const USAGE = `Administration du Grimoire de la Guilde

Utilisation : node scripts/admin.mjs <commande> [options]

Commandes :
  create-admin <identifiant> [--name "Nom affiché"] [--email adresse] [--lang fr|en] [--password-stdin]
        Crée un compte administrateur (mot de passe demandé sans écho ; --lang en : appli en anglais).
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
  reset-link <identifiant> [--hours 72]
        Crée un lien de réinitialisation du mot de passe (usage unique, affiché une seule fois), comme
        Réglages → Administration. Il remplace le lien précédent encore valable.
  2fa-reset <identifiant>
        Retire la double authentification d'un compte (appli, codes de secours, clés d'accès) : secours d'un
        membre ou d'un administrateur qui a perdu son téléphone et ses codes. Journalisé, le compte est prévenu.
  2fa-obligation [--admins oui|non] [--gms oui|non]
        Affiche ou change l'obligation de la double authentification pour les administrateurs et pour les MJ.
  audit [--limit 30]
        Journal d'administration : dernières actions sur les comptes, adhésions, invitations et campagnes.
  stats
        Chiffres clés : comptes, campagnes, contenu, taille de la base et des fichiers.
  doctor [--lang en]
        Bilan de santé du serveur (base, configuration, client, place disque, notifications,
        dernière sauvegarde…) avec la marche à suivre pour chaque point. Code 1 s'il y a un problème.
        Aussi visible dans l'appli : Réglages → Administration.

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

/** Coupe toutes les connexions d'un compte (site + connecteur Claude) : même règle que Réglages → Administration. */
const revokeAll = (ctx, userId) => revokeEverywhere(ctx, userId);
const who = (u) => ({ targetName: u.display_name, targetUsername: u.username });

const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const day = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') : '—');

/** Retire les caractères de contrôle (séquences d'échappement ANSI, OSC…) d'un texte destiné au terminal (audit 2.0, B-2). */
// eslint-disable-next-line no-control-regex
export const safeText = (t) => String(t ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '\uFFFD');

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
  logAdmin(ctx, null, 'user_created', { targetUserId: u.id, detail: { targetName: u.displayName, targetUsername: u.username, admin: true } });
  return { json: { ok: true, user: u, loginUrl: ctx.config.baseUrl }, text: `Administrateur « ${u.username} » (${u.displayName}) créé.\nConnecte-toi sur ${ctx.config.baseUrl}` };
}

async function cmdResetPassword(ctx, args, o) {
  const u = findUser(ctx, args[0]);
  const password = await readPassword({ fromStdin: o['password-stdin'] });
  ctx.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), u.id);
  // un nouveau mot de passe coupe aussi les jetons du connecteur Claude et annule les liens de réinitialisation en attente
  const r = revokeAll(ctx, u.id);
  ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(u.id);
  logAdmin(ctx, null, 'user_password_set', { targetUserId: u.id, detail: who(u) });
  const sessions = r.sessions;
  return { json: { ok: true, username: u.username, sessionsClosed: sessions, oauthTokens: r.oauthTokens }, text: `Mot de passe de « ${u.username} » changé. ${sessions} session(s) fermée(s), ${r.oauthTokens} jeton(s) Claude révoqué(s) : il faut se reconnecter.` };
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
  logAdmin(ctx, null, 'invite_created', { campaignId: campaign?.id || null, detail: { role, makeAdmin: !!o.admin, campaignName: campaign?.name || null, expiresAt: inv.expiresAt } });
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
  // ses liens de réinitialisation, invitations et écrans de table émis ne valent plus rien (audit 2.0, M-3 et B-1)
  const r = { ...revokeAll(ctx, u.id), ...revokeIssued(ctx, u.id), ...revokeByCreator(ctx, u.id) };
  logAdmin(ctx, null, 'user_disabled', { targetUserId: u.id, detail: { ...who(u), ...r } });
  return { json: { ok: true, username: u.username, ...r }, text: `Compte « ${u.username} » désactivé. Sessions fermées : ${r.sessions}, jetons Claude révoqués : ${r.oauthTokens}.` };
}

function cmdEnable(ctx, args) {
  const u = findUser(ctx, args[0]);
  ctx.db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(u.id);
  if (u.disabled) logAdmin(ctx, null, 'user_enabled', { targetUserId: u.id, detail: who(u) });
  return { json: { ok: true, username: u.username, wasDisabled: !!u.disabled }, text: u.disabled ? `Compte « ${u.username} » réactivé.` : `Le compte « ${u.username} » était déjà actif.` };
}

function cmdRevokeSessions(ctx, args) {
  const u = findUser(ctx, args[0]);
  const r = revokeAll(ctx, u.id);
  logAdmin(ctx, null, 'user_signed_out', { targetUserId: u.id, detail: { ...who(u), ...r } });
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

/** Lien de réinitialisation du mot de passe (même service que Réglages → Administration ; journalisé, acteur « ligne de commande »). */
function cmdResetLink(ctx, args, o) {
  const u = findUser(ctx, args[0]);
  const hours = o.hours === undefined ? undefined : Number(o.hours);
  if (hours !== undefined && !(Number.isInteger(hours) && hours >= 1 && hours <= 336)) throw new CliError('--hours : un nombre entier d’heures entre 1 et 336.', 2);
  if (u.disabled) process.stderr.write(`Attention : le compte « ${u.username} » est désactivé ; le lien ne marchera qu'après « enable ${u.username} ».\n`);
  const r = createResetLink(ctx, null, u.id, { hours });
  return {
    json: { ok: true, username: u.username, url: r.url, expiresAt: r.expiresAt },
    text: `Lien de réinitialisation pour « ${u.username} », valable jusqu'au ${day(r.expiresAt)} UTC, usage unique :\n\n  ${r.url}\n\nEnvoie-le par un canal privé. À l'usage, toutes ses connexions (site et Claude) sont coupées.`,
  };
}

/** 2.7 (A4) : double authentification retirée (même service que Réglages → Administration, acteur « ligne de commande »). */
function cmdMfaReset(ctx, args) {
  const u = findUser(ctx, args[0]);
  const r = resetMfa(ctx, null, u.id);
  const what = r.totp || r.passkeys || r.backupCodes ? `appli : ${r.totp ? 'retirée' : 'aucune'}, clés d'accès retirées : ${r.passkeys}, codes de secours retirés : ${r.backupCodes}` : 'aucune double authentification n’était active';
  return { json: { ok: true, username: u.username, ...r }, text: `Double authentification de « ${u.username} » réinitialisée (${what}). Le compte se connecte avec son mot de passe ; s'il est tenu d'avoir la double authentification, l'appli lui demandera de la réactiver.` };
}
const YES = ['oui', 'on', '1', 'true', 'yes'], NO = ['non', 'off', '0', 'false', 'no'];
function onOff(v, name) {
  if (v === undefined) return undefined;
  const x = String(v).trim().toLowerCase();
  if (YES.includes(x)) return true;
  if (NO.includes(x)) return false;
  throw new CliError(`--${name} : oui ou non.`, 2);
}
/** 2.7 (A4) : obligation de la double authentification (administrateurs, MJ), lue ou changée. */
function cmdMfaPolicy(ctx, _args, o) {
  const admins = onOff(o.admins, 'admins'), gms = onOff(o.gms, 'gms');
  const p = admins === undefined && gms === undefined ? mfaPolicy(ctx) : setMfaPolicy(ctx, null, { admins, gms });
  const yn = (b) => (b ? 'obligatoire' : 'facultative');
  return { json: { ok: true, policy: p }, text: `Double authentification : ${yn(p.admins)} pour les administrateurs, ${yn(p.gms)} pour les MJ (toujours facultative pour les joueurs).` };
}

/** Journal d'administration (les actions de la ligne de commande y figurent aussi). */
function cmdAudit(ctx, _args, o) {
  const limit = o.limit === undefined ? 30 : Number(o.limit);
  if (!(Number.isInteger(limit) && limit >= 1 && limit <= 200)) throw new CliError('--limit : un nombre entier entre 1 et 200.', 2);
  const { items } = listAdmin(ctx, { limit });
  const rows = items.map((a) => ({
    quand: day(a.createdAt), qui: a.cli ? '(ligne de commande)' : a.actorUsername || '?', action: a.action,
    cible: [a.targetUsername, a.campaignName ? `« ${a.campaignName} »` : ''].filter(Boolean).join(' '),
  }));
  const text = rows.length ? table(rows, [{ key: 'quand', title: 'Date (UTC)' }, { key: 'qui', title: 'Par' }, { key: 'action', title: 'Action' }, { key: 'cible', title: 'Compte / campagne' }]) : 'Journal vide.';
  return { json: { ok: true, items }, text };
}

/** Bilan de santé (server/services/health.js, partagé avec Réglages → Administration). --lang en : en anglais. */
function cmdDoctor(ctx, _args, o) {
  const r = healthReport(ctx, { lang: o.lang === 'en' ? 'en' : 'fr' });
  return { json: r, text: healthText(r), exitCode: r.ok ? 0 : 1 };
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
  'reset-link': cmdResetLink,
  '2fa-reset': cmdMfaReset,
  '2fa-obligation': cmdMfaPolicy,
  audit: cmdAudit,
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
        hours: { type: 'string' },
        limit: { type: 'string' },
        admins: { type: 'string' },
        gms: { type: 'string' },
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
  const ctx = { config, db, hub: null, version: pkg.version, log: { warn: () => {}, info: () => {}, error: () => {} } };
  try {
    const out = await fn(ctx, args, o);
    // texte venu de la base (noms de campagne, notes…) : aucun caractère de contrôle ne part vers le terminal (B-2)
    process.stdout.write((o.json ? JSON.stringify(out.json) : safeText(out.text)) + '\n');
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
