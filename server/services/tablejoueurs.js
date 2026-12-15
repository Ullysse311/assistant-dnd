// 4.0 (table-joueurs) : jouer avec le Grimoire même quand le MJ ne s'en sert pas. Campagne tenue par les joueurs
// (création, organisateurs, MJ hors Grimoire), bascule vers un MJ (et retour), personnages « hors Grimoire » tenus par
// la table. Règle des gestes : shared/tenue.js (GESTES) et perms.peutCommeMj. Aucune migration : réglages JSON de la
// campagne (`settings.tenue`, `organisateurs`, `mjHors`) et fiche du personnage (`sheet.hors`, `sheet.player`).
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { str, int, obj, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { logAdmin } from '../lib/audit.js';
import { peutCommeMj } from '../lib/perms.js';
import { refuserSiBac } from '../lib/bac.js';
import { assertMayCreate, applyQuota } from './quotas.js';
import { checkSettings, getCampaign } from './campaigns.js';
import { notifyUser, notifyMembers } from './notifications.js';
import { revokeByCreator as revokeDisplays } from './display.js';
import { forget as forgetAmbiance } from './ambiance.js';
import { reinitialiser as viderRegie } from './regie.js'; // 4.3 (table-joueurs-complete)
import * as characters from './characters.js';
import { applyPreset, offList, cleanOff, OUTILS_MJ } from '../../shared/modules.js';
import { TENUE_JOUEURS, estJoueurs, organisateursDe, nettoyerMjHors, ORGANISATEURS_MAX } from '../../shared/tenue.js';


const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
const nameOf = (ctx, uid) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name || null;
const publish = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'campaign', id: cid, action: 'updated' });

/**
 * « Créer une campagne entre joueurs » (hall) : même droit et mêmes quotas que pour créer une campagne
 * (quotas.assertMayCreate) ; le créateur en est membre `player` et organisateur ; préréglage de modules « Entre
 * joueurs » ; MJ hors Grimoire facultatif.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ name?: any, mjHors?: any, settings?: any }} input
 */
export function creer(ctx, user, { name, mjHors, settings = {} } = {}) {
  const grant = assertMayCreate(ctx, user);
  const id = newId();
  const t = now();
  const s = checkSettings(obj(settings) || {}, { creating: true });
  s.tenue = TENUE_JOUEURS;
  s.organisateurs = [user.id];
  const m = nettoyerMjHors(mjHors);
  if (m) s.mjHors = m; else delete s.mjHors;
  s.modules = { off: applyPreset(offList(s), 'joueurs') };
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(id, str(name, { name: 'nom', min: 1, max: 120 }), toJson(s), t, user.id);
    ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)").run(id, user.id, t);
    if (grant) applyQuota(ctx, id, grant, user.id);
  })();
  logAdmin(ctx, user.id, 'campaign_created_players', { campaignId: id, detail: { campaignName: String(name).slice(0, 120) } });
  return getCampaign(ctx, user, id);
}

/**
 * Organisateurs d'une campagne tenue par les joueurs : un organisateur en ajoute ou en retire (membres `player` ; il en
 * reste toujours un).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ ajouter?: string, retirer?: string }} input
 */
export function organisateurs(ctx, actor, { ajouter, retirer } = {}) {
  if (!peutCommeMj(ctx, actor, 'membres') || actor.isGm) throw forbidden('Réservé aux organisateurs de la campagne.');
  const st = settingsOf(ctx, actor.campaignId);
  let orgs = organisateursDe(st);
  if (ajouter) {
    const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, String(ajouter));
    if (!m) throw notFound('Membre introuvable.');
    if (m.role !== 'player') throw bad('Seul un joueur peut organiser la campagne.');
    if (!orgs.includes(String(ajouter))) orgs = [...orgs, String(ajouter)];
    if (orgs.length > ORGANISATEURS_MAX) throw bad('Au plus 10 organisateurs.'); // ORGANISATEURS_MAX
  }
  if (retirer) {
    orgs = orgs.filter((x) => x !== String(retirer));
    if (!orgs.length) throw bad('La campagne doit garder au moins un organisateur.', 'last_organizer');
  }
  ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson({ ...st, organisateurs: orgs }), actor.campaignId);
  // 4.3 (table-joueurs-complete) : l'écran de table lancé par un organisateur retiré s'éteint tout de suite
  if (retirer && !orgs.includes(String(retirer))) revokeDisplays(ctx, String(retirer), actor.campaignId);
  for (const uid of [ajouter, retirer].filter(Boolean)) ctx.hub?.dropUser(actor.campaignId, String(uid));
  publish(ctx, actor.campaignId);
  return getCampaign(ctx, actor.user, actor.campaignId);
}

/**
 * Bascule entre les deux modes. Rien n'est effacé ni déplacé : chaque entrée garde son auteur et sa visibilité.
 * - vers 'normal' (organisateur) : le membre `mjId` devient MJ (avis `campaign_transferred`), la tenue, les
 *   organisateurs et le MJ hors Grimoire sont retirés, les outils du MJ éteints par le préréglage se rallument ;
 * - vers 'joueurs' (MJ de la campagne) : tous les MJ deviennent joueurs ; l'organisateur est `organisateurId` (un joueur)
 *   ou le MJ lui-même ; préréglage « Entre joueurs » ; MJ hors Grimoire facultatif (`mjHors`).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ vers?: any, mjId?: any, organisateurId?: any, mjHors?: any }} input
 */
export function basculer(ctx, actor, { vers, mjId, organisateurId, mjHors } = {}) {
  oneOf(vers, ['normal', 'joueurs'], { name: 'mode' });
  refuserSiBac(ctx, actor.campaignId);
  const c = ctx.db.prepare('SELECT * FROM campaigns WHERE id = ?').get(actor.campaignId);
  const st = parseJson(c.settings);
  const membre = (uid) => ctx.db.prepare('SELECT u.id, u.display_name, u.username, u.disabled, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.user_id = ?').get(c.id, String(uid || ''));
  const by = actor.user?.displayName || nameOf(ctx, actor.userId) || '';
  if (vers === 'normal') {
    if (!estJoueurs(st)) throw bad('La campagne a déjà un MJ sur le Grimoire.', 'not_players_mode');
    if (!peutCommeMj(ctx, actor, 'bascule')) throw forbidden('Réservé aux organisateurs de la campagne.');
    const target = membre(mjId);
    if (!target) throw notFound('Membre introuvable.');
    if (target.disabled) throw bad('Ce compte est bloqué.');
    const next = { ...st };
    delete next.tenue; delete next.organisateurs; delete next.mjHors;
    next.modules = { off: cleanOff(offList(st).filter((x) => !OUTILS_MJ.includes(x))) };
    ctx.db.transaction(() => {
      ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = ?").run(c.id, target.id);
      ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson(next), c.id);
    })();
    // 4.3 (table-joueurs-complete) : les écrans de table des organisateurs s'éteignent (sauf celui du nouveau MJ)
    for (const o of organisateursDe(st)) if (o !== target.id) revokeDisplays(ctx, o, c.id);
    for (const m of ctx.db.prepare('SELECT user_id FROM memberships WHERE campaign_id = ?').all(c.id)) ctx.hub?.dropUser(c.id, m.user_id);
    if (target.id !== actor.userId) notifyUser(ctx, target.id, c.id, 'campaign_transferred', { campaign: c.name, by });
    logAdmin(ctx, actor.userId, 'campaign_transferred', { targetUserId: target.id, campaignId: c.id, detail: { campaignName: c.name, targetName: target.display_name, targetUsername: target.username, demoted: [], keepGm: false, from: 'joueurs' } });
    publish(ctx, c.id);
    return getCampaign(ctx, actor.user, c.id);
  }
  // vers les joueurs : un MJ de la campagne seulement
  if (estJoueurs(st)) throw bad('La campagne est déjà tenue par les joueurs.', 'players_mode');
  if (!actor.isGm || actor.role !== 'gm') throw forbidden('Réservé au MJ.');
  const orga = organisateurId ? membre(organisateurId) : null;
  if (organisateurId && (!orga || orga.disabled || orga.role === 'guest')) throw bad('Choisis un joueur de la campagne comme organisateur.');
  const gms = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(c.id).map((r) => r.user_id);
  const next = { ...st, tenue: TENUE_JOUEURS, organisateurs: [orga ? orga.id : actor.userId], modules: { off: applyPreset(offList(st), 'joueurs') } };
  const m = nettoyerMjHors(mjHors);
  if (m) next.mjHors = m; else delete next.mjHors;
  ctx.db.transaction(() => {
    for (const g of gms) ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND user_id = ?").run(c.id, g);
    ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson(next), c.id);
  })();
  for (const g of gms) revokeDisplays(ctx, g, c.id); // écrans de table ouverts par les anciens MJ
  forgetAmbiance(ctx, c.id);
  // 4.3 (table-joueurs-complete) : rien de ce que l'ancien MJ préparait ne passe aux organisateurs : régie (file,
  // réplique, fiche ou scène montrées) remise à vide, demandes de jet oubliées (éphémères : 12 heures au plus ; leurs
  // jets restent dans l'historique des dés, avec leur visibilité)
  viderRegie(ctx, c.id);
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM roll_answers WHERE request_id IN (SELECT id FROM roll_requests WHERE campaign_id = ?)').run(c.id);
    ctx.db.prepare('DELETE FROM roll_requests WHERE campaign_id = ?').run(c.id);
  })();
  for (const mm of ctx.db.prepare('SELECT user_id FROM memberships WHERE campaign_id = ?').all(c.id)) ctx.hub?.dropUser(c.id, mm.user_id);
  notifyMembers(ctx, c.id, 'campaign_players', { campaign: c.name, by }, { except: [actor.userId] });
  logAdmin(ctx, actor.userId, 'campaign_to_players', { campaignId: c.id, detail: { campaignName: c.name, demoted: gms.map((g) => nameOf(ctx, g)).filter(Boolean) } });
  publish(ctx, c.id);
  return getCampaign(ctx, actor.user, c.id);
}

// ------------------------------------------------------------ personnages hors Grimoire

const champsHors = (input, { creating }) => {
  /** @type {Record<string, any>} */
  const o = {};
  if (creating || input.name !== undefined) o.name = str(input.name, { name: 'nom', min: 1, max: 80 });
  if (input.joueur !== undefined) o.joueur = str(input.joueur ?? '', { name: 'joueur', max: 80 });
  if (input.species !== undefined) o.species = str(input.species ?? '', { name: 'espèce', max: 60 });
  if (input.classe !== undefined) o.classe = str(input.classe ?? '', { name: 'classe', max: 60 });
  if (input.level !== undefined) o.level = int(input.level, { name: 'niveau', min: 1, max: 20 });
  if (input.hpMax !== undefined && input.hpMax !== null && input.hpMax !== '') o.hpMax = int(input.hpMax, { name: 'PV max', min: 1, max: 999 });
  if (input.notes !== undefined) o.notes = str(input.notes ?? '', { name: 'notes', max: 5000, trim: false });
  if (input.portrait !== undefined) o.portrait = input.portrait ? str(input.portrait, { name: 'portrait', max: 40 }) : null;
  return o;
};
const plier = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** Classe du moteur reconnue dans le texte libre (identifiant, nom anglais ou français), sinon null (texte gardé tel quel). */
export function classeConnue(R, texte) {
  const k = plier(texte);
  if (!k) return null;
  for (const c of Object.values(R.CLASSES || {})) if ([c.id, c.en, c.fr].some((x) => plier(x) === k)) return c.id;
  return null;
}
/** Portrait : un fichier de la campagne que l'acteur peut lire (même règle que la fiche). */
function portraitOk(ctx, actor, id) {
  if (!id) return null;
  const a = ctx.db.prepare('SELECT id, campaign_id, owner_id, visibility FROM assets WHERE id = ?').get(String(id));
  if (!a || a.campaign_id !== actor.campaignId || (a.owner_id !== actor.userId && a.visibility !== 'group')) throw bad('Image introuvable.');
  return a.id;
}

/**
 * Ajoute un personnage hors Grimoire (dans les deux modes) : fiche légère (nom, joueur en texte libre, espèce, classe,
 * niveau, PV max, notes, portrait), visible de toute la table (partage « fiche »), tenue par tous les joueurs (et le MJ).
 * Pas de compte, pas d'adresse. Le compte qui l'ajoute en est le propriétaire technique (`owner_id`) ; la fiche n'est
 * jamais « la sienne » (projection `mine` faux, `hors` renseigné).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} input
 */
export async function creerHors(ctx, actor, input = {}) {
  if (actor.display || !(actor.role === 'player' || actor.role === 'gm')) throw forbidden('Un invité ne peut rien créer.');
  const v = champsHors(obj(input, { name: 'personnage' }) || {}, { creating: true });
  const R = await characters.loadRules();
  const known = classeConnue(R, v.classe);
  const level = v.level || 1;
  const sheet = R.newSheet({ name: v.name, species: v.species || '', ...(known ? { class: known, level } : { level }), ...(v.hpMax ? { hp: { max: v.hpMax } } : {}), player: v.joueur || '', notes: v.notes || '' }, { lang: actor.user?.lang });
  if (!known) sheet.level = level;
  if (v.portrait) sheet.portrait = portraitOk(ctx, actor, v.portrait);
  sheet.hors = { classe: v.classe || '', par: actor.userId, parNom: actor.user?.displayName || '', at: now() };
  return characters.createSync(ctx, actor, { name: v.name, shareGroup: 'full', shareGm: 'full' }, sheet, { hors: true });
}

/**
 * Modifie la fiche légère d'un personnage hors Grimoire (tout joueur ou MJ de la campagne) : révision de la fiche
 * (historique, annulable) et trace « modifié par X » (`sheet.hors.modifiePar`).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {any} input
 */
export async function modifierHors(ctx, actor, id, input = {}) {
  const row = ctx.db.prepare('SELECT * FROM characters WHERE id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId || !characters.estHors(row)) throw notFound('Personnage introuvable.');
  if (!characters.horsModifiable(actor, row)) throw forbidden('Un invité ne modifie pas les personnages de la table.');
  const v = champsHors(obj(input, { name: 'personnage' }) || {}, { creating: false });
  const R = await characters.loadRules();
  const sheet = parseJson(row.sheet);
  if (v.name) sheet.name = v.name;
  if (v.joueur !== undefined) sheet.player = v.joueur;
  if (v.species !== undefined) sheet.species = v.species;
  if (v.notes !== undefined) sheet.notes = v.notes;
  if (v.portrait !== undefined) { if (v.portrait) sheet.portrait = portraitOk(ctx, actor, v.portrait); else delete sheet.portrait; }
  const classe = v.classe !== undefined ? v.classe : String(sheet.hors?.classe || '');
  const known = classeConnue(R, classe);
  const level = v.level ?? (Number(sheet.level) || 1);
  sheet.classes = known ? [{ ...((sheet.classes || []).find((x) => x && x.id === known) || {}), id: known, level }] : [];
  sheet.level = level;
  if (v.hpMax) sheet.hp = { ...(sheet.hp || {}), max: v.hpMax, current: Math.min(Number(sheet.hp?.current ?? v.hpMax), v.hpMax) };
  const q = actor.user?.lang === 'en' ? 'Table character edited' : 'Personnage de la table modifié';
  if (v.name && v.name !== row.name) ctx.db.prepare('UPDATE characters SET name = ? WHERE id = ?').run(v.name, row.id);
  return characters.updateSheet(ctx, actor, row.id, sheet, { label: q, horsMaj: { classe } });
}
