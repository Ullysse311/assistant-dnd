// Campagnes, membres et invitations
import * as gameevents from './gameevents.js';
import { logAdmin } from '../lib/audit.js';
import { isArchived, archivedError } from '../lib/archived.js';
import { newId, newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { bad, forbidden, notFound, conflict } from '../lib/errors.js';
import { str, oneOf, obj, int } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { createUser } from './users.js';
import { ROLES, peutCommeMj } from '../lib/perms.js';
import { estJoueurs, estOrganisateur, organisateursDe, nettoyerMjHors, tenuePublique } from '../../shared/tenue.js';
import { rolesDe } from '../lib/roles-admin.js';
import { invalidateNames } from './entries.js';
import { RULESET_IDS, DEFAULT_RULESET } from '../../shared/rulesets.js';
import { HB_KINDS, checkHidden } from './homebrew.js';
import { TV_SIZES, TV_DICE_DEFAULTS } from '../../shared/dicelook.js';
import { sanitizeLayoutPrefs } from '../../shared/layouts.js';
import { sanitizeNavPrefs } from '../../shared/hubs.js';
import { cleanDtRules } from '../../shared/downtime.js';
import { assertMayCreate, applyQuota } from './quotas.js';
import { cleanModules, cleanVocab, isOn } from '../../shared/modules.js';
import { forget as forgetAmbiance } from './ambiance.js';
import { cleanFollowerRules } from '../../shared/followers.js';
import { onMemberGone as pretiresRendus } from './pretires.js'; // 3.2 (JO8)
import { refuserSiBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import { cleanTrinketSettings } from '../../shared/babioles.js';
import { cleanImmersionSettings } from '../../shared/immersion.js'; // 4.0 (immersion-scenes)

/**
 * Réglages de campagne validés à l'écriture : la version de règles (settings.ruleset) doit être connue
 * (shared/rulesets.js). À la création, une campagne sans choix est en SRD 5.2.1 (comme toutes les anciennes).
 */
export function checkSettings(settings, { creating = false } = {}) {
  const s = { ...(settings || {}) };
  if (s.ruleset !== undefined || creating) s.ruleset = oneOf(s.ruleset ?? DEFAULT_RULESET, RULESET_IDS, { name: 'version de règles' });
  // version personnalisée : genres pour lesquels seul le contenu maison est montré (services/homebrew.js)
  if (s.homebrewOnly !== undefined) {
    if (!Array.isArray(s.homebrewOnly)) throw bad('Réglage « contenu maison seulement » : liste attendue.', 'bad_request');
    s.homebrewOnly = [...new Set(s.homebrewOnly.map((k) => oneOf(k, HB_KINDS, { name: 'genre' })))];
  }
  // 4.1 : les joueurs peuvent-ils créer le contenu maison qui manque à leur personnage ? (oui par défaut)
  if (s.maisonJoueurs !== undefined) s.maisonJoueurs = s.maisonJoueurs !== false;
  // fiches précises de la version de règles masquées par le MJ (services/homebrew.js)
  if (s.hiddenRefs !== undefined) s.hiddenRefs = checkHidden(s.hiddenRefs);
  // dés sur l'écran de table (MJ) : afficher ou non, seulement pendant un combat, durée d'une carte, taille
  if (s.tvDice !== undefined) s.tvDice = checkTvDice(s.tvDice);
  // intermèdes (2.4, J1) : valeurs du MJ (coûts, durées) ; null revient aux valeurs de la version de règles
  if (s.downtime !== undefined) {
    if (s.downtime !== null && (typeof s.downtime !== 'object' || Array.isArray(s.downtime))) throw bad('Réglages des intermèdes invalides.', 'bad_request');
    s.downtime = s.downtime === null ? null : cleanDtRules(s.downtime);
  }
  // modules activables et vocabulaire (2.6, A14 ; shared/modules.js) : { off: [...] } (identifiants inconnus écartés) et
  // { fr: {…}, en: {…} } (mots bornés, vides retirés) ; null remet tout par défaut
  if (s.modules !== undefined) {
    const m = s.modules === null ? { off: [] } : cleanModules(s.modules);
    if (!m) throw bad('Réglage des modules invalide.', 'bad_request');
    s.modules = m;
  }
  if (s.vocab !== undefined) {
    const v = cleanVocab(s.vocab);
    if (!v) throw bad('Vocabulaire de la campagne invalide.', 'bad_request');
    s.vocab = v;
  }
  // suivants (2.9, M12) : moral (règle maison, éteint par défaut) et sa valeur de départ ; null remet par défaut
  if (s.followers !== undefined) {
    const f = cleanFollowerRules(s.followers);
    if (!f) throw bad('Réglages des suivants invalides.', 'bad_request');
    s.followers = f;
  }
  // 4.0 (atelier-import) : babioles du MJ ajoutées à la table du SRD (shared/babioles.js) ; null remet la table seule
  if (s.babioles !== undefined) {
    const b = cleanTrinketSettings(s.babioles);
    if (b === undefined) throw bad('Babioles du MJ invalides : une liste de textes (100 au plus) attendue.', 'bad_request');
    s.babioles = b;
  }
  // dons de la version aux améliorations de caractéristique des fiches de 2014 (2.10, T4) : réglage du MJ, éteint par défaut
  if (s.classicFeats !== undefined && typeof s.classicFeats !== 'boolean') throw bad('Réglage « dons de la version » : oui ou non attendu.', 'bad_request');
  // 4.0 (visuels) : propositions de visuels des joueurs acceptées d'office (services/visuels.js)
  if (s.visualsAuto !== undefined && typeof s.visualsAuto !== 'boolean') throw bad('Réglage « visuels acceptés d’office » : oui ou non attendu.', 'bad_request');
  // 4.0 (immersion-scenes) : scènes illustrées montrées dès leur début, mouvements à l'écran de table (remplace l'objet)
  if (s.immersion !== undefined) {
    const im = cleanImmersionSettings(s.immersion);
    if (!im) throw bad('Réglages d’immersion invalides.', 'bad_request');
    s.immersion = im;
  }
  // vues proposées par le MJ (2.2) : seulement par leurs routes (services/layouts.js), jamais par les réglages
  delete s.layoutTemplates;
  // 3.2 (lot 10, UX7) : campagne d'essai : seulement par services/bacasable.js (jamais retirée ni posée par les réglages)
  delete s.bac;
  // 4.0 (table-joueurs) : tenue et organisateurs seulement par services/tablejoueurs.js (création, bascule) ; le MJ
  // hors Grimoire est un simple texte (vide : retiré)
  delete s.tenue; delete s.organisateurs;
  if (s.mjHors !== undefined) { const m = nettoyerMjHors(s.mjHors); if (m) s.mjHors = m; else s.mjHors = null; }
  return s;
}
/** Réglage « dés sur l'écran de table » : { show, combatOnly, duration (3 à 15 s), size: s|m|l } (remplace tout l'objet). */
export function checkTvDice(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('Réglages des dés de l’écran de table invalides.', 'bad_request');
  const d = { ...TV_DICE_DEFAULTS };
  return {
    show: v.show === undefined ? d.show : v.show === true,
    combatOnly: v.combatOnly === true,
    duration: v.duration === undefined ? d.duration : int(v.duration, { name: 'durée', min: 3, max: 15 }),
    size: v.size === undefined ? d.size : oneOf(v.size, TV_SIZES, { name: 'taille' }),
  };
}

/**
 * Nouvelle campagne, dont le créateur devient le MJ. L'administrateur crée sans limite ; un compte qui a reçu le droit
 * de créer des campagnes (2.6, A13 : services/quotas.js) dans la limite de ses campagnes actives, et la campagne reçoit
 * les quotas de place et d'IA attachés à ce droit.
 */
export function createCampaign(ctx, user, { name, settings = {} }) {
  const grant = assertMayCreate(ctx, user);
  const id = newId();
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(id, str(name, { name: 'nom', min: 1, max: 120 }), toJson(checkSettings(obj(settings) || {}, { creating: true })), t, user.id);
    ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'gm', ?)").run(id, user.id, t);
    if (grant) applyQuota(ctx, id, grant, user.id);
  })();
  return getCampaign(ctx, user, id);
}

export function listCampaigns(ctx, user) {
  return ctx.db.prepare(`SELECT c.id, c.name, c.settings, c.created_at, c.archived_at, m.role,
      (SELECT COUNT(*) FROM memberships mm WHERE mm.campaign_id = c.id) AS members
    FROM campaigns c JOIN memberships m ON m.campaign_id = c.id AND m.user_id = ? ORDER BY c.created_at`).all(user.id)
    .map((r) => ({ id: r.id, name: r.name, role: r.role, members: r.members, settings: publicSettings(parseJson(r.settings)), tenue: tenuePublique(parseJson(r.settings), user.id), createdAt: r.created_at, archivedAt: r.archived_at || null }));
}
/** Réglages lisibles par tous les membres (jamais de secret ici). */
function publicSettings(s) { const { ...rest } = s || {}; delete rest.secret; delete rest.layoutTemplates; return rest; }

export function getCampaign(ctx, user, id) {
  const c = ctx.db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  const m = ctx.db.prepare('SELECT role, prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(id, user.id);
  if (!c || !m) throw notFound('Campagne introuvable.');
  // 2.6 (A8) : campagne archivée (lecture seule), avec qui l'a archivée
  const by = c.archived_by ? ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(c.archived_by)?.display_name || null : null;
  return { id: c.id, name: c.name, settings: publicSettings(parseJson(c.settings)), tenue: tenuePublique(parseJson(c.settings), user.id), createdAt: c.created_at, archivedAt: c.archived_at || null, archivedByName: c.archived_at ? by : null, role: m.role, prefs: parseJson(m.prefs), members: listMembers(ctx, id) };
}
/** 4.0 (table-joueurs) : réglages de la date et de l'heure en jeu, ouverts à tous les joueurs d'une campagne entre joueurs. */
export const DATE_KEYS = Object.freeze(['clock', 'gameDate', 'calendar', 'weather']);
export function updateCampaign(ctx, actor, { name, settings }) {
  if (!actor.isGm && !actor.user.isAdmin) {
    // 4.0 (table-joueurs) : la date en jeu par tout joueur ; le reste par un organisateur
    const dateSeule = name === undefined && settings && typeof settings === 'object' && Object.keys(settings).length > 0 && Object.keys(settings).every((k) => DATE_KEYS.includes(k));
    if (!peutCommeMj(ctx, actor, dateSeule ? 'date' : 'reglages')) throw forbidden('Réservé au MJ.');
  }
  const c = ctx.db.prepare('SELECT * FROM campaigns WHERE id = ?').get(actor.campaignId);
  const nextSettings = settings ? { ...parseJson(c.settings), ...checkSettings(obj(settings, { name: 'réglages', maxBytes: 50000 })) } : parseJson(c.settings);
  ctx.db.prepare('UPDATE campaigns SET name = ?, settings = ? WHERE id = ?').run(name !== undefined ? str(name, { name: 'nom', min: 1, max: 120 }) : c.name, toJson(nextSettings), actor.campaignId);
  ctx.hub?.publish(actor.campaignId, { kind: 'campaign', id: actor.campaignId, action: 'updated' });
  // 2.4 (M7) : le temps de jeu a pu atteindre (ou, en reculant, repasser avant) un événement programmé
  if (settings) gameevents.onSettingsChange(ctx, actor.campaignId, parseJson(c.settings), nextSettings);
  // revue serveur (2.10) : ambiance sonore éteinte, l'état diffusé est oublié (rallumée, elle ne reprend pas toute seule)
  if (settings && !isOn(nextSettings, 'ambiance')) forgetAmbiance(ctx, actor.campaignId);
  return getCampaign(ctx, actor.user, actor.campaignId);
}

export function listMembers(ctx, campaignId) {
  return ctx.db.prepare(`SELECT u.id, u.username, u.display_name AS displayName, m.role, m.joined_at AS joinedAt, u.last_seen_at AS lastSeenAt
    FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY CASE m.role WHEN 'gm' THEN 0 WHEN 'player' THEN 1 ELSE 2 END, u.display_name COLLATE NOCASE`).all(campaignId);
}
/** 4.0 (table-joueurs) : un organisateur gère les membres et les invitations d'une campagne tenue par les joueurs. */
function canManage(ctx, actor, geste = 'membres') { return actor.isGm || actor.user.isAdmin || peutCommeMj(ctx, actor, geste); }
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
/**
 * Campagne tenue par les joueurs : personne n'y devient MJ autrement que par la bascule ; le dernier organisateur reste.
 * @param {any} ctx
 * @param {string} campaignId
 * @param {string} userId
 * @param {{ role?: string, leaving?: boolean }} [o]
 */
function gardeTenue(ctx, campaignId, userId, { role = undefined, leaving = false } = {}) {
  const st = settingsOf(ctx, campaignId);
  if (!estJoueurs(st)) return;
  if (role === 'gm') throw bad('Campagne tenue par les joueurs : pour donner la direction à un MJ, passe-la en mode normal (Réglages → Campagne).', 'players_mode');
  const orgs = organisateursDe(st);
  if (orgs.includes(userId) && (leaving || role !== 'player') && orgs.length <= 1) throw bad('La campagne doit garder au moins un organisateur.', 'last_organizer');
  if (orgs.includes(userId) && (leaving || role !== 'player')) {
    ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson({ ...st, organisateurs: orgs.filter((x) => x !== userId) }), campaignId);
  }
}
export function setMemberRole(ctx, actor, userId, role) {
  if (!canManage(ctx, actor)) throw forbidden('Réservé au MJ.');
  oneOf(role, ROLES, { name: 'rôle' });
  const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, userId);
  if (!m) throw notFound('Membre introuvable.');
  gardeTenue(ctx, actor.campaignId, userId, { role });
  if (m.role === 'gm' && role !== 'gm') {
    const gms = ctx.db.prepare("SELECT COUNT(*) n FROM memberships WHERE campaign_id = ? AND role = 'gm'").get(actor.campaignId).n;
    if (gms <= 1) throw bad('La campagne doit garder au moins un MJ.');
  }
  ctx.db.prepare('UPDATE memberships SET role = ? WHERE campaign_id = ? AND user_id = ?').run(role, actor.campaignId, userId);
  ctx.hub?.dropUser(actor.campaignId, userId);
  ctx.hub?.publish(actor.campaignId, { kind: 'member', id: userId, action: 'updated' });
  return listMembers(ctx, actor.campaignId);
}
export function removeMember(ctx, actor, userId) {
  if (!canManage(ctx, actor) && userId !== actor.userId) throw forbidden('Réservé au MJ.');
  const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, userId);
  if (!m) throw notFound('Membre introuvable.');
  gardeTenue(ctx, actor.campaignId, userId, { leaving: true });
  if (m.role === 'gm' && ctx.db.prepare("SELECT COUNT(*) n FROM memberships WHERE campaign_id = ? AND role = 'gm'").get(actor.campaignId).n <= 1) throw bad('La campagne doit garder au moins un MJ.');
  ctx.db.prepare('DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?').run(actor.campaignId, userId);
  // ses lignes et voiles (sécurité de la table, 2.3) partent avec lui ; les réponses anonymes aux bilans restent
  ctx.db.prepare('DELETE FROM safety_limits WHERE campaign_id = ? AND user_id = ?').run(actor.campaignId, userId);
  pretiresRendus(ctx, actor.campaignId, userId); // 3.2 (JO8) : les prétirés qu'il jouait reviennent à leur MJ
  ctx.hub?.dropUser(actor.campaignId, userId);
  ctx.hub?.publish(actor.campaignId, { kind: 'member', id: userId, action: 'deleted' });
  return { ok: true };
}

export function getMemberPrefs(ctx, actor) {
  return parseJson(ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, actor.userId)?.prefs);
}
export function setMemberPrefs(ctx, actor, prefs, { merge = true } = {}) {
  const cur = getMemberPrefs(ctx, actor);
  // vues personnalisées (2.2) : dispositions, sections de la fiche et écrans épinglés nettoyés et bornés (shared/layouts.js)
  // 3.0 (UX2) : onglets épinglés des hubs, dernières visites des rubriques et écrans récents (shared/hubs.js)
  const clean = sanitizeNavPrefs(sanitizeLayoutPrefs(obj(prefs, { name: 'préférences', maxBytes: 100000 }) || {}));
  const next = merge ? { ...cur, ...clean } : clean;
  ctx.db.prepare('UPDATE memberships SET prefs = ? WHERE campaign_id = ? AND user_id = ?').run(toJson(next), actor.campaignId, actor.userId);
  // QA joueur J-39 : un autre personnage actif → les listes de personnages (écran du MJ, groupe du soir) se rechargent
  for (const id of new Set([cur.activeCharacter, next.activeCharacter].filter(Boolean))) {
    if (cur.activeCharacter !== next.activeCharacter) ctx.hub?.publish(actor.campaignId, { kind: 'character', id: String(id), action: 'updated' });
  }
  return next;
}

// ---- invitations ----
/** Crée une invitation (lien à usage unique). L'administrateur peut inviter sans campagne (compte seul) ou rendre administrateur. */
export function createInvite(ctx, user, { campaignId = null, role = 'player', days = 14, note = '', makeAdmin = false }) {
  if (campaignId) {
    const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, user.id);
    // 4.0 (table-joueurs) : dans une campagne tenue par les joueurs, l'organisateur invite (joueur ou invité, jamais MJ)
    const st = settingsOf(ctx, campaignId);
    const orga = estJoueurs(st) && m?.role === 'player' && estOrganisateur(st, user.id);
    if (!user.isAdmin && m?.role !== 'gm' && !orga) throw forbidden('Seul le MJ ou l’administrateur invite dans cette campagne.');
    if (estJoueurs(st) && role === 'gm') throw bad('Campagne tenue par les joueurs : on n’y invite pas de MJ (passe-la d’abord en mode normal).', 'players_mode');
  } else if (!user.isAdmin) throw forbidden('Réservé à l’administrateur.');
  // 3.2 (AD4) : un co-administrateur (user.delegue) ne crée jamais un administrateur
  if (makeAdmin && (!user.isAdmin || user.delegue)) throw forbidden('Réservé à l’administrateur.');
  if (campaignId && isArchived(ctx, campaignId)) throw archivedError();
  refuserSiBac(ctx, campaignId); // 3.2 (lot 10, UX7) : la campagne d'essai n'a jamais d'autre membre
  const token = newToken(24);
  const t = now();
  ctx.db.prepare('INSERT INTO invites (token_hash, campaign_id, role, make_admin, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(sha256(token), campaignId, oneOf(role, ROLES, { name: 'rôle' }), makeAdmin ? 1 : 0, str(note || '', { max: 200 }), user.id, t, addSeconds(t, int(days, { min: 1, max: 90, name: 'durée' }) * 86400));
  // ref : la même référence que la liste des invitations (le client sait ainsi quand ce lien a servi)
  return { token, ref: sha256(token).slice(0, 12), url: `${ctx.config.baseUrl}/#/invite/${token}`, role, campaignId, makeAdmin: !!makeAdmin, expiresAt: addSeconds(t, days * 86400) };
}
export function listInvites(ctx, actor) {
  if (!canManage(ctx, actor, 'inviter')) throw forbidden('Réservé au MJ.');
  return ctx.db.prepare(`SELECT substr(i.token_hash, 1, 12) AS ref, i.role, i.note, i.created_at AS createdAt, i.expires_at AS expiresAt, i.used_at AS usedAt, u.display_name AS usedBy
    FROM invites i LEFT JOIN users u ON u.id = i.used_by WHERE i.campaign_id = ? ORDER BY i.created_at DESC`).all(actor.campaignId);
}
export function revokeInvite(ctx, actor, ref) {
  if (!canManage(ctx, actor, 'inviter')) throw forbidden('Réservé au MJ.');
  const r = ctx.db.prepare('DELETE FROM invites WHERE campaign_id = ? AND substr(token_hash, 1, 12) = ? AND used_at IS NULL').run(actor.campaignId, String(ref));
  if (!r.changes) throw notFound('Invitation introuvable ou déjà utilisée.');
  // 2.8 (A11) : une invitation montrée sur l'écran de table en disparaît tout de suite (l'écran se relit)
  ctx.hub?.publish(actor.campaignId, { kind: 'tv', action: 'invite' }, (a) => !!a.display);
  return { ok: true };
}
/**
 * Une invitation vaut-elle encore au regard de son émetteur ? (audit 2.0, M-3) Émise par la ligne de commande ou au
 * démarrage (created_by NULL) : oui. Sinon l'émetteur doit exister et ne pas être bloqué ; une invitation
 * « administrateur » ou sans campagne exige qu'il soit encore administrateur ; une invitation à une campagne, qu'il
 * en soit encore MJ (ou administrateur).
 */
export function inviteIssuerOk(ctx, i) {
  if (!i.created_by) return true;
  const u = ctx.db.prepare('SELECT is_admin, disabled FROM users WHERE id = ?').get(i.created_by);
  if (!u || u.disabled) return false;
  if (i.make_admin) return !!u.is_admin;
  if (u.is_admin) return true;
  // 3.2 (AD4) : un co-administrateur « comptes » invite (compte seul ou campagne) ; un modérateur, dans sa campagne
  const roles = rolesDe(ctx, i.created_by);
  if (roles.portees.includes('comptes')) return true;
  if (!i.campaign_id) return false;
  if (roles.campagnes.includes(i.campaign_id)) return true;
  const role = ctx.db.prepare("SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?").get(i.campaign_id, i.created_by)?.role;
  if (role === 'gm') return true;
  // 4.0 (table-joueurs) : invitation d'un organisateur, tant qu'il l'est
  const st = settingsOf(ctx, i.campaign_id);
  return role === 'player' && estJoueurs(st) && estOrganisateur(st, i.created_by) && i.role !== 'gm';
}
/** Infos publiques d'une invitation (avant inscription) : compte seul (sans campagne) et administrateur distingués. */
export function peekInvite(ctx, token) {
  const i = ctx.db.prepare('SELECT i.*, c.name AS campaign_name FROM invites i LEFT JOIN campaigns c ON c.id = i.campaign_id WHERE i.token_hash = ?').get(sha256(token));
  if (!i || i.used_at || i.expires_at < now() || !inviteIssuerOk(ctx, i)) throw notFound('Invitation invalide ou expirée.');
  if (isArchived(ctx, i.campaign_id)) throw archivedError(); // 2.6 (A8) : on ne rejoint pas une campagne archivée
  return { campaignName: i.campaign_name, role: i.role, accountOnly: !i.campaign_id, admin: !!i.make_admin };
}
/** Utilise l'invitation : crée le compte (ou rattache l'utilisateur connecté) et l'ajoute à la campagne. */
export function acceptInvite(ctx, token, { user = null, account = null }) {
  const i = ctx.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(sha256(token));
  if (!i || i.used_at || i.expires_at < now() || !inviteIssuerOk(ctx, i)) throw notFound('Invitation invalide ou expirée.');
  if (isArchived(ctx, i.campaign_id)) throw archivedError();
  let u = user;
  const created = !user;
  const tx = ctx.db.transaction(() => {
    if (!u) u = createUser(ctx, { ...account, isAdmin: !!i.make_admin });
    else if (i.make_admin) ctx.db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(u.id);
    if (i.campaign_id) {
      const exists = ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(i.campaign_id, u.id);
      if (exists) throw conflict('Tu fais déjà partie de cette campagne.');
      // 4.0 (table-joueurs) : une invitation « MJ » faite avant le passage aux joueurs fait entrer en joueur
      const role = i.role === 'gm' && estJoueurs(settingsOf(ctx, i.campaign_id)) ? 'player' : i.role;
      ctx.db.prepare('INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(i.campaign_id, u.id, role, now());
    }
    ctx.db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE token_hash = ?').run(u.id, now(), i.token_hash);
    // premier administrateur créé : les autres liens de démarrage deviennent inutilisables
    if (i.make_admin && !i.created_by) ctx.db.prepare('DELETE FROM invites WHERE make_admin = 1 AND created_by IS NULL AND used_at IS NULL').run();
  });
  tx();
  invalidateNames(ctx);
  if (i.campaign_id) ctx.hub?.publish(i.campaign_id, { kind: 'member', id: u.id, action: 'created' });
  // journal d'administration (QA MJ-25, audit 2.0 I-3) : compte créé avec une invitation, ou administration reçue par
  // une invitation ; l'« acteur » est l'émetteur de l'invitation (NULL : ligne de commande ou démarrage)
  if (created || i.make_admin) {
    const camp = i.campaign_id ? ctx.db.prepare('SELECT name FROM campaigns WHERE id = ?').get(i.campaign_id) : null;
    const detail = { targetName: u.displayName || u.display_name || null, targetUsername: u.username, role: i.campaign_id ? i.role : null, makeAdmin: !!i.make_admin, campaignName: camp?.name || null };
    logAdmin(ctx, i.created_by || null, created ? 'user_joined_invite' : 'user_admin_granted', { targetUserId: u.id, campaignId: i.campaign_id || null, detail });
  }
  return { user: u, campaignId: i.campaign_id };
}
