// 3.2 (lot 8, AD8) : données personnelles.
//  - export complet d'un compte, à sa demande (Réglages → Confidentialité → « Télécharger mes données ») : son compte
//    (sans mot de passe, secrets ni jetons), ses campagnes, SES entrées (privées et corbeille comprises, telles qu'il les
//    lit), ses fiches, ses commentaires, ses votes, ses jets, ses messages chuchotés, ses fichiers (description), ses
//    appareils et connexions (sans jeton). Jamais le contenu des autres : seules les lignes dont il est l'auteur partent,
//    et les données d'entrée passent par la même projection que l'écran (entries.present). Seulement les campagnes dont
//    il est membre AUJOURD'HUI : ce qu'il a écrit dans une campagne quittée reste à cette campagne (il ne le relit plus
//    à l'écran, l'export non plus : canari « ancien membre » de la Forge QA5) ;
//  - purge planifiée des comptes supprimés : la suppression (services/account.js) vide déjà le compte ; passé le délai
//    réglé par l'administrateur (30 jours par défaut), la tâche de nuit « comptes.purger » retire aussi les noms gardés
//    dans le journal d'administration et le lien des appels d'IA payés par la campagne ou le serveur ;
//  - registre des traitements et politique de confidentialité TYPES, générés pour l'instance (FR et EN) à partir de ce
//    que le serveur fait vraiment (courriels, notifications, IA, sauvegardes, durées) : à relire et compléter par
//    l'administrateur ; ce n'est pas un avis juridique, et chaque document le dit.
// Réglages : auth_policy « privacy.purgeDays » et « privacy.contact » (aucune variable d'environnement nouvelle).
import { now } from '../lib/ids.js';
import { bad, notFound } from '../lib/errors.js';
import { logAdmin } from '../lib/audit.js';
import { definirTache, recurrente } from '../lib/taches.js';
import { parseJson } from '../db/index.js';
import { roleIn, guestGmScope } from '../lib/perms.js';
import { present } from './entries.js';
import { mailOn } from './mail.js';
import { KEEP_DAYS as ERROR_DAYS } from './errorlog.js';
import { FORMER_NAME } from '../../shared/compte.js';
import { KEEP_MONTHS } from '../../shared/aicost.js';

export const EXPORT_FORMAT = 'grimoire-account';
export const PURGE_DEFAUT = 30;
export const PURGE_MIN = 7;
export const PURGE_MAX = 365;
const CLES = { purge: 'privacy.purgeDays', contact: 'privacy.contact' };
const CORBEILLE_JOURS = 30;

// ------------------------------------------------------------ réglages

const lire = (ctx, k) => ctx.db.prepare('SELECT value FROM auth_policy WHERE key = ?').get(k)?.value ?? null;
const ecrire = (ctx, k, v, by) => ctx.db.prepare(`INSERT INTO auth_policy (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(k, v, by, now());

/** Délai (jours) avant la purge des traces d'un compte supprimé, et contact affiché dans les documents. */
export function reglages(ctx) {
  const n = Number(lire(ctx, CLES.purge));
  return { purgeDays: Number.isInteger(n) && n >= PURGE_MIN && n <= PURGE_MAX ? n : PURGE_DEFAUT, contact: lire(ctx, CLES.contact) || '' };
}

/**
 * Règle le délai de purge et le contact (administrateur complet, confirmé).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ purgeDays?: any, contact?: any }} input
 */
export function regler(ctx, admin, input = {}) {
  const avant = reglages(ctx);
  const apres = { ...avant };
  if (input.purgeDays !== undefined) {
    const n = Number(input.purgeDays);
    if (!Number.isInteger(n) || n < PURGE_MIN || n > PURGE_MAX) throw bad(`Délai de purge : de ${PURGE_MIN} à ${PURGE_MAX} jours.`, 'bad_purge_days');
    apres.purgeDays = n;
  }
  if (input.contact !== undefined) {
    const c = String(input.contact ?? '').trim();
    if (c.length > 200) throw bad('Contact trop long (200 caractères au plus).', 'bad_contact');
    apres.contact = c;
  }
  ctx.db.transaction(() => {
    ecrire(ctx, CLES.purge, String(apres.purgeDays), admin.id);
    ecrire(ctx, CLES.contact, apres.contact, admin.id);
  })();
  if (avant.purgeDays !== apres.purgeDays || avant.contact !== apres.contact) logAdmin(ctx, admin.id, 'privacy_settings', { detail: { purgeDays: apres.purgeDays, contactSet: !!apres.contact } });
  return { ...apres, documents: documents(ctx) };
}

// ------------------------------------------------------------ export d'un compte

/** Acteur de lecture des entrées du compte : son rôle dans la campagne (l'export ne lit que ses campagnes actuelles). */
function acteur(ctx, user, campaignId) {
  const role = roleIn(ctx, user.id, campaignId) || 'player';
  const a = { user, userId: user.id, campaignId, role, isGm: role === 'gm' };
  if (role !== 'gm') { const ids = guestGmScope(ctx, user.id, campaignId); if (ids.length) a.expGm = ids; }
  return a;
}

/**
 * Tout ce que le compte a écrit ou possède, en un document JSON (il le télécharge). Rien d'un autre compte.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 */
export function exportCompte(ctx, user) {
  const uid = user.id;
  const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  if (!u || u.deleted_at) throw notFound('Utilisateur introuvable.');
  const all = (sql, ...p) => ctx.db.prepare(sql).all(uid, ...p);
  // campagnes dont il est membre aujourd'hui (une campagne quittée ne se relit plus, par l'export non plus)
  const MEMBRE = 'IN (SELECT campaign_id FROM memberships WHERE user_id = ?)';
  const campaigns = all(`SELECT c.id, c.name, m.role, m.joined_at AS joinedAt, m.prefs, c.archived_at AS archivedAt FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.user_id = ? ORDER BY c.name COLLATE NOCASE`).map((c) => ({ ...c, prefs: parseJson(c.prefs, {}) }));
  const nomCamp = new Map(ctx.db.prepare('SELECT id, name FROM campaigns').all().map((c) => [c.id, c.name]));
  // entrées : celles dont il est l'auteur, lues comme il les lit (données réservées au MJ retirées par la projection)
  const acteurs = new Map();
  const act = (cid) => { if (!acteurs.has(cid)) acteurs.set(cid, acteur(ctx, { ...user, isAdmin: false }, cid)); return acteurs.get(cid); };
  const entries = all(`SELECT * FROM entries WHERE owner_id = ? AND campaign_id ${MEMBRE} ORDER BY campaign_id, created_at`, uid).map((row) => {
    const p = present(ctx, act(row.campaign_id), row);
    return { id: p.id, campaignId: p.campaignId, campaignName: nomCamp.get(p.campaignId) || null, type: p.type, title: p.title, body: p.body, data: p.data,
      visibility: p.visibility, parentId: p.parentId, createdAt: p.createdAt, updatedAt: p.updatedAt, deletedAt: p.deletedAt };
  });
  const characters = all(`SELECT id, campaign_id AS campaignId, name, status, sheet, created_at AS createdAt, updated_at AS updatedAt FROM characters WHERE owner_id = ? AND campaign_id ${MEMBRE} ORDER BY name COLLATE NOCASE`, uid)
    .map((h) => ({ ...h, campaignName: nomCamp.get(h.campaignId) || null, sheet: parseJson(h.sheet, {}) }));
  const comments = all(`SELECT k.id, k.entry_id AS entryId, e.campaign_id AS campaignId, k.body, k.created_at AS createdAt, k.updated_at AS updatedAt, k.deleted_at AS deletedAt FROM comments k JOIN entries e ON e.id = k.entry_id WHERE k.author_id = ? AND e.campaign_id ${MEMBRE} ORDER BY k.created_at`, uid);
  const votes = all(`SELECT v.entry_id AS entryId, e.campaign_id AS campaignId, v.value, v.created_at AS createdAt FROM votes v JOIN entries e ON e.id = v.entry_id WHERE v.user_id = ? AND e.campaign_id ${MEMBRE} ORDER BY v.created_at`, uid);
  const rolls = all(`SELECT id, campaign_id AS campaignId, character_id AS characterId, label, expr, result, visibility, created_at AS createdAt FROM dice_rolls WHERE user_id = ? AND campaign_id ${MEMBRE} ORDER BY created_at`, uid)
    .map((r) => ({ ...r, result: parseJson(r.result, r.result) }));
  const whispers = all(`SELECT m.id, m.whisper_id AS whisperId, w.campaign_id AS campaignId, m.body, m.created_at AS createdAt FROM whisper_messages m JOIN whispers w ON w.id = m.whisper_id WHERE m.user_id = ? AND w.campaign_id ${MEMBRE} ORDER BY m.created_at`, uid);
  const files = all(`SELECT id, campaign_id AS campaignId, name, mime, size, visibility, entry_id AS entryId, created_at AS createdAt FROM assets WHERE owner_id = ? AND campaign_id ${MEMBRE} ORDER BY created_at`, uid);
  const t = now();
  const security = {
    sessions: all('SELECT created_at AS createdAt, expires_at AS expiresAt, ua FROM auth_sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at', t),
    passkeys: all('SELECT name, created_at AS createdAt, last_used_at AS lastUsedAt FROM user_passkeys WHERE user_id = ? ORDER BY created_at'),
    totp: !!ctx.db.prepare('SELECT 1 FROM user_totp WHERE user_id = ?').get(uid),
    apiTokens: all('SELECT name, scopes, created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt FROM api_tokens WHERE user_id = ? ORDER BY created_at'),
    connectorApps: all('SELECT DISTINCT client_id AS clientId FROM oauth_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?', t).length,
  };
  const ai = ctx.db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN key_source = 'user' THEN 1 ELSE 0 END) own FROM ai_calls WHERE user_id = ?").get(uid);
  const request = ctx.db.prepare('SELECT campaign_name AS campaignName, players, message, status, reply, created_at AS createdAt, decided_at AS decidedAt FROM access_requests WHERE user_id = ? ORDER BY created_at DESC').all(uid);
  // 4.3 (rail) : ses retours sur l'appli (deux questions d'après session, soucis signalés)
  const appFeedback = all('SELECT kind, campaign_id AS campaignId, session_id AS sessionId, helped, bothered, body, place, version, created_at AS createdAt FROM app_feedback WHERE user_id = ? ORDER BY created_at');
  logAdmin(ctx, uid, 'account_exported', { targetUserId: uid, detail: { entries: entries.length, characters: characters.length } });
  return {
    format: EXPORT_FORMAT, v: 1, exportedAt: t, version: ctx.version || null,
    note: { fr: 'Tes données dans le Grimoire de la Guilde : ce que tu as écrit ou possèdes. Le contenu des autres membres n’y est jamais.', en: 'Your data in Grimoire de la Guilde: what you wrote or own. Other members’ content is never included.' },
    account: { id: u.id, username: u.username, displayName: u.display_name, email: u.email || null, emailVerified: !!(u.email && u.email_verified_at), lang: u.lang, prefs: parseJson(u.prefs, {}), createdAt: u.created_at, lastSeenAt: u.last_seen_at || null, isAdmin: !!u.is_admin },
    campaigns, entries, characters, comments, votes, rolls, whispers, files, security,
    ai: { calls: ai.n || 0, ownKey: ai.own || 0 },
    accessRequests: request,
    appFeedback,
  };
}

// ------------------------------------------------------------ purge planifiée

const CLES_NOMS = ['targetName', 'targetUsername', 'displayName', 'username', 'email', 'byName'];
/**
 * Comptes supprimés depuis plus de `purgeDays` jours : noms gardés dans le journal d'administration remplacés par
 * « Ancien membre », lien des appels d'IA retiré. Idempotent (une deuxième passe ne change plus rien).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ at?: number }} [o]
 */
export function purgerComptes(ctx, { at = Date.now() } = {}) {
  const { purgeDays } = reglages(ctx);
  const limite = new Date(at - purgeDays * 86400e3).toISOString();
  const comptes = ctx.db.prepare('SELECT id, username FROM users WHERE deleted_at IS NOT NULL AND deleted_at <= ?').all(limite);
  let audit = 0, aiCalls = 0;
  const maj = ctx.db.prepare('UPDATE admin_audit SET detail = ? WHERE id = ?');
  ctx.db.transaction(() => {
    for (const c of comptes) {
      for (const r of ctx.db.prepare('SELECT id, detail FROM admin_audit WHERE (target_user_id = ? OR actor_id = ?) AND detail IS NOT NULL').all(c.id, c.id)) {
        const d = parseJson(r.detail, null);
        if (!d || typeof d !== 'object') continue;
        let change = false;
        for (const k of CLES_NOMS) {
          if (typeof d[k] !== 'string') continue;
          const v = k === 'email' ? null : /username/i.test(k) ? c.username : FORMER_NAME.fr;
          if (d[k] !== v) { d[k] = v; change = true; }
        }
        if (change) { maj.run(JSON.stringify(d), r.id); audit++; }
      }
      aiCalls += ctx.db.prepare('UPDATE ai_calls SET user_id = NULL WHERE user_id = ?').run(c.id).changes;
    }
  })();
  if (audit || aiCalls) {
    logAdmin(ctx, null, 'accounts_purged', { detail: { accounts: comptes.length, auditLines: audit, aiCalls, purgeDays } });
    ctx.log?.info?.('données personnelles', `traces de ${comptes.length} compte(s) supprimé(s) purgées (${audit} ligne(s) du journal, ${aiCalls} appel(s) d’IA)`);
  }
  return { accounts: comptes.length, auditLines: audit, aiCalls };
}

definirTache('comptes.purger', { run(ctx) { purgerComptes(ctx); } });

/**
 * Purge de nuit (server/index.js, au démarrage du planificateur) : chaque nuit à 4 h, heure du serveur. Idempotent.
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function planifierDonnees(ctx) {
  recurrente(ctx, 'comptes.purger', 24 * 3600, { heure: 4 });
}

// ------------------------------------------------------------ registre et politique types

/** Ce que le serveur fait vraiment : sert aux deux documents. */
function faits(ctx) {
  const cfg = ctx.config;
  const r = reglages(ctx);
  let host = '';
  try { host = new URL(cfg.baseUrl).host; } catch { host = ''; }
  let nom = '';
  try { nom = parseJson(lire(ctx, 'instance.identity'), {})?.name || ''; } catch { nom = ''; }
  return {
    nom: nom || 'Grimoire de la Guilde', host, contact: r.contact, purgeDays: r.purgeDays,
    mail: mailOn(ctx), push: !!cfg.vapidPublic, ai: !!cfg.anthropicKey, sessionDays: cfg.sessionDays || 30,
    backups: cfg.appBackupsKeep ?? 5, errorDays: ERROR_DAYS, aiMonths: KEEP_MONTHS, trashDays: CORBEILLE_JOURS,
  };
}

const AVERTISSEMENT = {
  fr: '> **Modèle à relire.** Ce document a été généré automatiquement par le Grimoire de la Guilde à partir de la configuration de ce serveur. Ce n’est pas un avis juridique : relis-le, complète les passages entre crochets et adapte-le à ta situation avant de le publier.',
  en: '> **Template to review.** This document was generated automatically by Grimoire de la Guilde from this server’s configuration. It is not legal advice: review it, fill in the bracketed parts and adapt it to your situation before publishing it.',
};

function registre(f, lang) {
  const c = f.contact || (lang === 'en' ? '[contact address to fill in]' : '[adresse de contact à compléter]');
  const oui = (b) => (lang === 'en' ? (b ? 'yes' : 'no') : (b ? 'oui' : 'non'));
  if (lang === 'en') {
    return `# Record of processing activities — ${f.nom}

${AVERTISSEMENT.en}

- **Controller:** [name of the person or association running the server] — contact: ${c}
- **Server:** ${f.host || '[address]'}

| Processing | Purpose | Data | People | Retention |
|---|---|---|---|---|
| Accounts | Sign in, take part in campaigns | username, display name, email (optional), password hash, language, preferences | members | while the account exists; traces removed ${f.purgeDays} days after deletion |
| Sign-in security | Protect accounts | sessions (device description), two-factor settings, passkeys | members | sessions: ${f.sessionDays} days |
| Game content | Play the campaigns | entries, sheets, comments, votes, dice rolls, files, whispers | members | while the campaign exists; trash emptied after ${f.trashDays} days |
| Notifications | Tell members what concerns them | in-app notices${f.push ? ', push subscriptions' : ''}${f.mail ? ', emails' : ''} | members | until read or removed |
| Emails | ${f.mail ? 'Invitations, reminders, password resets' : 'Not enabled on this server'} | email address | members | — |
| AI assistant | ${f.ai ? 'Help in the app (Anthropic, United States)' : 'Not enabled on this server'} | text sent with each request | members who use it | usage kept ${f.aiMonths} months |
| Administration log | Accountability of administrators | who did what, when | members, administrators | as long as the server keeps it; names removed ${f.purgeDays} days after an account is deleted |
| Error log | Keep the server working | technical errors | — | ${f.errorDays} days |
| Backups | Recover after an incident | full copy of the data | everyone | the ${f.backups} most recent copies |

Push notifications: ${oui(f.push)}. Emails: ${oui(f.mail)}. AI assistant: ${oui(f.ai)}.

**Rights:** each member can download all their data (Settings → Privacy → Download my data) and delete their account (Settings → Privacy). Other requests: ${c}.
`;
  }
  return `# Registre des traitements — ${f.nom}

${AVERTISSEMENT.fr}

- **Responsable :** [nom de la personne ou de l’association qui tient le serveur] — contact : ${c}
- **Serveur :** ${f.host || '[adresse]'}

| Traitement | Finalité | Données | Personnes | Conservation |
|---|---|---|---|---|
| Comptes | Se connecter, participer aux campagnes | identifiant, nom affiché, adresse (facultative), empreinte du mot de passe, langue, préférences | membres | tant que le compte existe ; traces retirées ${f.purgeDays} jours après la suppression |
| Sécurité de la connexion | Protéger les comptes | sessions (description de l’appareil), double authentification, clés d’accès | membres | sessions : ${f.sessionDays} jours |
| Contenu de jeu | Jouer les campagnes | entrées, fiches, commentaires, votes, jets, fichiers, chuchotements | membres | tant que la campagne existe ; corbeille vidée après ${f.trashDays} jours |
| Notifications | Prévenir chacun de ce qui le concerne | avis dans l’appli${f.push ? ', abonnements push' : ''}${f.mail ? ', courriels' : ''} | membres | jusqu’à lecture ou retrait |
| Courriels | ${f.mail ? 'Invitations, rappels, mots de passe oubliés' : 'Non activés sur ce serveur'} | adresse | membres | — |
| Assistant IA | ${f.ai ? 'Aide dans l’appli (Anthropic, États-Unis)' : 'Non activé sur ce serveur'} | texte envoyé avec chaque demande | membres qui s’en servent | consommation gardée ${f.aiMonths} mois |
| Journal d’administration | Rendre compte des gestes des administrateurs | qui a fait quoi, quand | membres, administrateurs | tant que le serveur le garde ; noms retirés ${f.purgeDays} jours après la suppression d’un compte |
| Journal des erreurs | Faire marcher le serveur | erreurs techniques | — | ${f.errorDays} jours |
| Sauvegardes | Reprendre après un incident | copie complète des données | tous | les ${f.backups} copies les plus récentes |

Notifications push : ${oui(f.push)}. Courriels : ${oui(f.mail)}. Assistant IA : ${oui(f.ai)}.

**Droits :** chaque membre peut télécharger toutes ses données (Réglages → Confidentialité → Télécharger mes données) et supprimer son compte (Réglages → Confidentialité). Autres demandes : ${c}.
`;
}

function politique(f, lang) {
  const c = f.contact || (lang === 'en' ? '[contact address to fill in]' : '[adresse de contact à compléter]');
  if (lang === 'en') {
    return `# Privacy policy — ${f.nom}

${AVERTISSEMENT.en}

${f.nom} is a private server for tabletop role-playing groups, run by [name] (${c}). Only people invited by an administrator or a GM can join.

## What we keep
- Your account: username, display name, language and preferences; an email address only if you give one; your password is stored as a hash only.
- What you write and do in your campaigns: entries, character sheets, comments, votes, dice rolls, files and whispers. Each item is visible only to the people its visibility allows (yourself, the group, the GM, chosen readers).
- Technical data: active sessions (device description), errors (${f.errorDays} days).

## What we do not do
No advertising, no resale, no tracking by third parties. ${f.ai ? 'When you use the AI assistant, the text of your request is sent to Anthropic (United States) to produce the answer.' : 'The AI assistant is not enabled on this server.'} ${f.mail ? 'Emails are sent only for invitations, reminders you can turn off, and password resets.' : 'This server sends no email.'}

## How long
Sessions: ${f.sessionDays} days. Trash: ${f.trashDays} days. Backups: the ${f.backups} most recent copies. After an account is deleted, its private content is erased at once; what you had shown to others stays under the name “Former member”, and the remaining traces (names in the administration log) are removed after ${f.purgeDays} days.

## Your rights
Download all your data at any time (Settings → Privacy → Download my data); delete your account (Settings → Privacy). For any other request (correcting your data, objecting to a use of it, asking a question): ${c}. You can also lodge a complaint with your data protection authority.
`;
  }
  return `# Politique de confidentialité — ${f.nom}

${AVERTISSEMENT.fr}

${f.nom} est un serveur privé pour des groupes de jeu de rôle, tenu par [nom] (${c}). Seules les personnes invitées par un administrateur ou un MJ peuvent y entrer.

## Ce que nous gardons
- Ton compte : identifiant, nom affiché, langue et préférences ; une adresse seulement si tu la donnes ; ton mot de passe n’est gardé que sous forme d’empreinte.
- Ce que tu écris et fais dans tes campagnes : entrées, fiches de personnage, commentaires, votes, jets, fichiers et chuchotements. Chaque élément n’est visible que des personnes que permet sa visibilité (toi, le groupe, le MJ, les lecteurs choisis).
- Des données techniques : sessions actives (description de l’appareil), erreurs (${f.errorDays} jours).

## Ce que nous ne faisons pas
Aucune publicité, aucune revente, aucun pistage par des tiers. ${f.ai ? 'Quand tu te sers de l’assistant IA, le texte de ta demande part chez Anthropic (États-Unis) pour produire la réponse.' : 'L’assistant IA n’est pas activé sur ce serveur.'} ${f.mail ? 'Les courriels ne partent que pour les invitations, les rappels (que tu peux couper) et les mots de passe oubliés.' : 'Ce serveur n’envoie aucun courriel.'}

## Combien de temps
Sessions : ${f.sessionDays} jours. Corbeille : ${f.trashDays} jours. Sauvegardes : les ${f.backups} copies les plus récentes. À la suppression d’un compte, son contenu privé est effacé tout de suite ; ce qu’il avait montré aux autres reste sous le nom « Ancien membre », et les dernières traces (noms dans le journal d’administration) sont retirées après ${f.purgeDays} jours.

## Tes droits
Télécharge toutes tes données à tout moment (Réglages → Confidentialité → Télécharger mes données) ; supprime ton compte (Réglages → Confidentialité). Pour toute autre demande (rectification, opposition, question) : ${c}. Tu peux aussi saisir l’autorité de protection des données de ton pays (en France, la CNIL).
`;
}

/** Les deux documents, en français et en anglais, avec les réglages. */
export function documents(ctx) {
  const f = faits(ctx);
  return {
    settings: reglages(ctx),
    notLegalAdvice: true,
    fr: { registre: registre(f, 'fr'), politique: politique(f, 'fr') },
    en: { registre: registre(f, 'en'), politique: politique(f, 'en') },
  };
}
