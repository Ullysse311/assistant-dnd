// « Demander un jet » (2.3, lot « Soirée de jeu », M1) : le MJ demande un test ou une sauvegarde à des personnages ;
// chaque joueur répond par un jet (dés de l'appli ou vrais dés) que sa fiche complète, enregistré dans dice_rolls.
// Règles : seul le MJ demande et clôt ; un joueur ne voit que les demandes qui visent SES personnages, et le DD
// seulement s'il est montré (la réussite aussi). Demande secrète : les jets partent « au MJ » (le lanceur et les MJ
// les voient, jamais la table ni l'écran de table). Une seule réponse par personnage, tant que la demande est ouverte.
// 4.3 (table-joueurs-complete) : jets annoncés. Dans une campagne tenue par les joueurs, un organisateur (geste `jets`
// de shared/tenue.js) demande et clôt comme un MJ, mais il n'y a pas de secret entre joueurs : son DD est montré à
// tous, sa demande n'est jamais secrète (les jets partent au groupe). Il suit toutes les demandes non secrètes
// (réponses et réussites de chacun : des jets publics) ; l'écran de table de la campagne affiche le compte des
// réussites du jet annoncé en cours (pourEcran : « 3 sur 5 ont réussi »). Une demande d'un ancien MJ ne passe pas la
// bascule vers les joueurs (services/tablejoueurs.js : oubliées).
import { forbidden, bad, notFound, conflict } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { newId, now, addSeconds } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { notifyUser } from './notifications.js';
import { assertTientTable, audienceCommeMj, peutCommeMj } from '../lib/perms.js';
import { estJoueurs } from '../../shared/tenue.js';
import { CHECK_TYPES, MODES, REQ_LIMITS, validCheck, checkTerm, checkRoll, d20Expr, successOf } from '../../shared/rollrequest.js';

/** MJ de la campagne, ou organisateur d'une campagne tenue par les joueurs (geste `jets` : jets annoncés). */
const mene = (ctx, actor) => !!actor?.isGm || peutCommeMj(ctx, actor, 'jets');
const mustGm = (ctx, actor) => assertTientTable(ctx, actor, 'jets', 'Seul le MJ demande un jet.');
/** Campagne tenue par les joueurs (acteur construit par actorFor) : pas de secret entre joueurs. */
const entreJoueurs = (actor) => !!actor?.tenue?.joueurs;

/** Personnages actifs des joueurs de la campagne : id → { id, name, ownerId }. */
export function playerChars(ctx, cid) {
  const rows = ctx.db.prepare(`SELECT c.id, c.name, c.owner_id FROM characters c JOIN memberships m ON m.campaign_id = c.campaign_id AND m.user_id = c.owner_id
    WHERE c.campaign_id = ? AND c.status = 'active' AND m.role = 'player'`).all(cid);
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, ownerId: r.owner_id }]));
}
/**
 * « Tous les présents » : personnages de la soirée en cours (inscrits, ou ceux des joueurs présents), sinon tous les
 * personnages actifs des joueurs.
 */
function presentChars(ctx, cid, chars) {
  const live = ctx.db.prepare("SELECT data FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 1").get(cid);
  const d = parseJson(live?.data);
  const users = new Set(Array.isArray(d.present) ? d.present : []);
  const listed = new Set(Array.isArray(d.characters) ? d.characters : []);
  const ids = [...chars.values()].filter((c) => listed.has(c.id) || users.has(c.ownerId)).map((c) => c.id);
  return ids.length ? ids : [...chars.keys()];
}

/** Demandes closes depuis plus de 12 h : supprimées ; ouvertes depuis plus de 12 h : closes. */
function prune(ctx, cid) {
  const limit = addSeconds(now(), -REQ_LIMITS.keepH * 3600);
  ctx.db.prepare('DELETE FROM roll_requests WHERE campaign_id = ? AND closed_at IS NOT NULL AND closed_at < ?').run(cid, limit);
  ctx.db.prepare('UPDATE roll_requests SET closed_at = ? WHERE campaign_id = ? AND closed_at IS NULL AND created_at < ?').run(now(), cid, limit);
}

const rowOf = (ctx, cid, id) => ctx.db.prepare('SELECT * FROM roll_requests WHERE id = ? AND campaign_id = ?').get(String(id || ''), cid);
const answersOf = (ctx, id) => ctx.db.prepare('SELECT * FROM roll_answers WHERE request_id = ? ORDER BY created_at').all(id);

/**
 * Avis temps réel aux MJ et aux joueurs visés (chacun relit sa vue projetée) ; 4.3 : aux organisateurs aussi, et à
 * l'écran de table d'une campagne entre joueurs pour une demande non secrète (il relit le compte des réussites).
 */
function publish(ctx, cid, id, action, owners, { secret = false } = {}) {
  const aud = audienceCommeMj(ctx, cid, 'jets');
  const ecran = !secret && estJoueurs(settingsOf(ctx, cid));
  ctx.hub?.publish(cid, { kind: 'rollreq', id, action }, (a) => (a.display ? ecran : aud(a) || owners.has(a.userId)));
}
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
const ownersOf = (targets, chars) => new Set(targets.map((t) => chars.get(t)?.ownerId).filter(Boolean));

/**
 * Vue d'une demande pour un acteur. MJ : tout (DD, réponses de chacun, réussites). Joueur : seulement ses personnages
 * visés, le DD et les réussites s'ils sont montrés ; son propre total toujours (son jet lui appartient).
 */
function view(ctx, actor, row, chars, answers = answersOf(ctx, row.id)) {
  const targets = parseJson(row.targets, []);
  const check = { type: row.check_type, id: row.check_id };
  // 4.3 : `annonce` : jet annoncé à toute la table (campagne entre joueurs, jamais secret) ; le client dit « Jet annoncé »
  const base = { id: row.id, check, term: checkTerm(check), mode: row.mode || null, secret: !!row.secret, note: row.note || '', createdAt: row.created_at, closedAt: row.closed_at || null, open: !row.closed_at,
    ...(entreJoueurs(actor) && !row.secret ? { annonce: true } : {}) };
  const ans = (a) => ({ characterId: a.character_id, total: a.total, nat: a.nat, success: a.success == null ? null : !!a.success, at: a.created_at, rollId: a.roll_id });
  if (actor.isGm) {
    return { ...base, dc: row.dc, showDc: !!row.show_dc, by: row.created_by,
      targets: targets.map((id) => ({ characterId: id, name: chars.get(id)?.name || '?', ownerId: chars.get(id)?.ownerId || null })),
      answers: answers.map(ans) };
  }
  const shown = !!row.show_dc;
  // 4.3 (jets annoncés) : un organisateur suit une demande non secrète en entier (des jets publics) ; le DD et les
  // réussites seulement s'ils sont montrés (ils le sont toujours pour un jet annoncé) ; « mine » : ses personnages
  if (!row.secret && mene(ctx, actor)) {
    return { ...base, dc: shown ? row.dc : null, showDc: shown, hasDc: row.dc != null, by: row.created_by,
      targets: targets.map((id) => ({ characterId: id, name: chars.get(id)?.name || '?', mine: chars.get(id)?.ownerId === actor.userId })),
      answers: answers.filter((a) => targets.includes(a.character_id)).map((a) => ({ ...ans(a), success: shown ? (a.success == null ? null : !!a.success) : null })) };
  }
  const mine = targets.filter((id) => chars.get(id)?.ownerId === actor.userId);
  return { ...base, dc: shown ? row.dc : null, showDc: shown, hasDc: row.dc != null,
    targets: mine.map((id) => ({ characterId: id, name: chars.get(id)?.name || '?' })),
    answers: answers.filter((a) => mine.includes(a.character_id)).map((a) => ({ ...ans(a), success: shown ? (a.success == null ? null : !!a.success) : null })) };
}

/**
 * Le MJ demande un jet : { check: { type, id }, targets: [characterId] | 'present', dc?, showDc?, mode?, secret?, note? }.
 * 4.3 : un organisateur l'annonce (DD montré dès qu'il y en a un, jamais secret : showDc et secret sont imposés).
 */
export function create(ctx, actor, body = {}) {
  mustGm(ctx, actor);
  if (!actor.isGm) body = { ...body, showDc: true, secret: false };
  const cid = actor.campaignId;
  prune(ctx, cid);
  const check = body.check && typeof body.check === 'object' ? { type: oneOf(body.check.type, CHECK_TYPES, { name: 'type de jet' }), id: String(body.check.id || '') } : null;
  if (!validCheck(check)) throw bad('Jet demandé inconnu.', 'bad_check');
  const chars = playerChars(ctx, cid);
  let targets = body.targets === 'present' || body.targets === undefined ? presentChars(ctx, cid, chars) : body.targets;
  if (!Array.isArray(targets)) throw bad('Liste de personnages invalide.', 'bad_targets');
  targets = [...new Set(targets.map(String))];
  if (!targets.length) throw bad('Aucun personnage à qui demander ce jet.', 'no_targets');
  if (targets.length > REQ_LIMITS.targets || targets.some((id) => !chars.has(id))) throw bad('Liste de personnages invalide.', 'bad_targets');
  const dc = body.dc === undefined || body.dc === null || body.dc === '' ? null : int(body.dc, { name: 'DD', min: REQ_LIMITS.dcMin, max: REQ_LIMITS.dcMax });
  const mode = body.mode ? oneOf(body.mode, MODES, { name: 'mode' }) : null;
  const note = str(body.note ?? '', { name: 'note', max: REQ_LIMITS.note });
  // au plus 12 demandes ouvertes : la plus ancienne se ferme
  const open = ctx.db.prepare('SELECT id FROM roll_requests WHERE campaign_id = ? AND closed_at IS NULL ORDER BY created_at').all(cid);
  for (const o of open.slice(0, Math.max(0, open.length - REQ_LIMITS.open + 1))) ctx.db.prepare('UPDATE roll_requests SET closed_at = ? WHERE id = ?').run(now(), o.id);
  const id = newId();
  const t = now();
  ctx.db.prepare(`INSERT INTO roll_requests (id, campaign_id, created_by, check_type, check_id, dc, show_dc, mode, secret, note, targets, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, cid, actor.userId, check.type, check.id, dc, body.showDc && dc != null ? 1 : 0, mode, body.secret ? 1 : 0, note || null, toJson(targets), t);
  const owners = ownersOf(targets, chars);
  publish(ctx, cid, id, 'created', owners, { secret: !!body.secret });
  // avis urgent (temps réel et push) à chaque joueur visé, une fois même s'il a plusieurs personnages visés ; rien dans la cloche
  const term = checkTerm(check);
  const named = new Map();
  for (const tid of targets) { const c = chars.get(tid); if (c && c.ownerId !== actor.userId && !named.has(c.ownerId)) named.set(c.ownerId, c.name); }
  // 4.3 : un jet annoncé dit qui l'annonce (« Bea annonce un jet »), jamais « le MJ »
  const by = actor.isGm ? {} : { by: String(actor.user?.displayName || '').slice(0, 80) };
  for (const [uid, name] of named) notifyUser(ctx, uid, cid, 'roll_request', { requestId: id, name, check: { en: term.en, fr: term.fr }, dc: body.showDc ? dc : null, ...by }, { push: true, store: false });
  return view(ctx, actor, rowOf(ctx, cid, id), chars);
}

/**
 * Demandes visibles : MJ, les ouvertes et les closes des 2 dernières heures ; joueur, les ouvertes qui visent ses
 * personnages ; 4.3 : organisateur d'une campagne entre joueurs, comme le MJ pour les demandes non secrètes.
 */
export function list(ctx, actor) {
  const cid = actor.campaignId;
  prune(ctx, cid);
  const chars = playerChars(ctx, cid);
  const since = addSeconds(now(), -2 * 3600);
  const rows = ctx.db.prepare('SELECT * FROM roll_requests WHERE campaign_id = ? AND (closed_at IS NULL OR closed_at >= ?) ORDER BY created_at DESC LIMIT 30').all(cid, since);
  if (actor.isGm) return rows.map((r) => view(ctx, actor, r, chars));
  const visee = (r) => !r.closed_at && parseJson(r.targets, []).some((id) => chars.get(id)?.ownerId === actor.userId);
  const suit = mene(ctx, actor);
  return rows.filter((r) => visee(r) || (suit && !r.secret)).map((r) => view(ctx, actor, r, chars));
}

/** Le MJ clôt une demande (les réponses restent lisibles deux heures). */
export function close(ctx, actor, id) {
  mustGm(ctx, actor);
  const row = rowOf(ctx, actor.campaignId, id);
  // 4.3 : un organisateur ne clôt qu'une demande non secrète (une secrète d'un ancien MJ n'existe plus, par prudence)
  if (!row || (!actor.isGm && row.secret)) throw notFound('Demande de jet introuvable.');
  if (!row.closed_at) ctx.db.prepare('UPDATE roll_requests SET closed_at = ? WHERE id = ?').run(now(), row.id);
  const chars = playerChars(ctx, actor.campaignId);
  publish(ctx, actor.campaignId, row.id, 'closed', ownersOf(parseJson(row.targets, []), chars), { secret: !!row.secret });
  return view(ctx, actor, rowOf(ctx, actor.campaignId, id), chars);
}

/**
 * Avant d'enregistrer un jet qui répond à une demande (services/dice.js) : la demande est ouverte, le personnage est
 * visé, il appartient au lanceur (ou le MJ lance pour lui), il n'a pas encore répondu. Renvoie la visibilité imposée
 * (secrète : « au MJ » ; sinon publique) et la demande.
 */
export function forAnswer(ctx, actor, requestId, characterId, { luckReroll = false } = {}) {
  const row = rowOf(ctx, actor.campaignId, requestId);
  if (!row) throw notFound('Demande de jet introuvable.');
  if (row.closed_at) throw conflict('Le MJ a clos cette demande de jet.');
  if (!characterId) throw bad('Personnage manquant pour répondre à la demande.', 'bad_request');
  const targets = parseJson(row.targets, []);
  const ch = ctx.db.prepare('SELECT id, owner_id, campaign_id FROM characters WHERE id = ?').get(String(characterId));
  if (!ch || ch.campaign_id !== actor.campaignId || !targets.includes(ch.id)) throw forbidden('Ce jet n’est pas demandé à ce personnage.');
  if (ch.owner_id !== actor.userId && !actor.isGm) throw forbidden('Ce jet n’est pas demandé à ce personnage.');
  // Chance halfeline (SRD 5.2.1 p. 85) : un 1 saisi aux vrais dés peut être relancé une fois ; le nouveau jet remplace
  // la réponse (le jet relancé, sans Chance, ne propose plus de relance)
  const prev = ctx.db.prepare('SELECT a.roll_id, d.result FROM roll_answers a LEFT JOIN dice_rolls d ON d.id = a.roll_id WHERE a.request_id = ? AND a.character_id = ?').get(row.id, ch.id);
  const reroll = !!prev && !!luckReroll && (parseJson(prev.result).offers || []).includes('luck-reroll');
  if (prev && !reroll) throw conflict('Ce personnage a déjà répondu à cette demande.');
  return { row, visibility: row.secret ? 'gm' : 'group', characterId: ch.id, reroll };
}
/**
 * Le jet d'une réponse, calculé ici d'après la fiche (jamais l'expression envoyée par le client) : bonus de la fiche
 * (épuisement compris), avantage ou désavantage demandé par le MJ ou choisi par le joueur, effets de la fiche (états,
 * aptitudes, Chance halfeline, échec automatique). R : moteur de règles chargé (services/characters.js loadRules).
 */
export function answerSpec(ctx, R, req, { adv = false, dis = false } = {}) {
  const c = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ?').get(req.characterId);
  const sheet = parseJson(c?.sheet);
  let d = null;
  try { d = R.derive(sheet); } catch { d = null; }
  const check = { type: req.row.check_type, id: req.row.check_id };
  const cr = checkRoll(d, check);
  if (!cr) throw bad('Fiche illisible : impossible de calculer ce jet.', 'bad_sheet');
  const want = { adv: !!adv || req.row.mode === 'adv', dis: !!dis || req.row.mode === 'dis' };
  let m = null;
  try { m = R.rollMods(R.normalizeSheet(sheet), { kind: cr.kind, ability: cr.ability, skill: cr.skill, proficient: cr.proficient, ...want }); } catch { m = null; }
  const mods = m || { adv: want.adv && !want.dis, dis: want.dis && !want.adv, autoFail: false, luck: false };
  return { expr: d20Expr(cr.bonus), kind: cr.kind, nature: cr.nature, adv: !!mods.adv, dis: !!mods.dis, luck: !!mods.luck && !req.reroll, autoFail: !!mods.autoFail };
}

/** Après l'enregistrement du jet : la réponse (total, dé naturel, réussite selon le DD), puis l'avis temps réel. */
export function record(ctx, actor, req, rollId, result, { autoFail = false } = {}) {
  const total = Number.isFinite(Number(result?.total)) ? Number(result.total) : null;
  const nat = Number.isFinite(Number(result?.nat)) ? Number(result.nat) : null;
  const ok = successOf(total, req.row.dc, { autoFail: !!autoFail });
  ctx.db.prepare(`INSERT ${req.reroll ? 'OR REPLACE ' : ''}INTO roll_answers (request_id, character_id, user_id, roll_id, total, nat, success, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(req.row.id, req.characterId, actor.userId, rollId, total, nat, ok == null ? null : ok ? 1 : 0, now());
  const chars = playerChars(ctx, actor.campaignId);
  publish(ctx, actor.campaignId, req.row.id, 'answered', ownersOf(parseJson(req.row.targets, []), chars), { secret: !!req.row.secret });
  return { requestId: req.row.id, characterId: req.characterId, success: req.row.show_dc || actor.isGm ? ok : null };
}

// ------------------------------------------------------------ écran de table (4.3, table-joueurs-complete)
const SCREEN_OPEN_H = 2;      // une demande ouverte reste à l'écran deux heures au plus
const SCREEN_CLOSED_MIN = 10; // une demande close, dix minutes (le temps de voir le résultat)
/**
 * Jet annoncé que montre l'écran de table d'une campagne tenue par les joueurs : la dernière demande non secrète,
 * ouverte (lancée depuis moins de deux heures) ou close depuis moins de dix minutes. Seulement des comptes : jet,
 * DD (s'il est montré), avantage, visés, réponses, réussites ; ni nom, ni total, ni identifiant de compte. null en mode
 * normal (rien ne change pour une campagne avec un MJ) ou sans jet annoncé.
 * @param {any} ctx @param {string} cid @param {any} settings réglages de la campagne
 */
export function pourEcran(ctx, cid, settings) {
  if (!estJoueurs(settings)) return null;
  const t = now();
  const row = ctx.db.prepare(`SELECT * FROM roll_requests WHERE campaign_id = ? AND secret = 0 AND created_at >= ?
    AND (closed_at IS NULL OR closed_at >= ?) ORDER BY created_at DESC LIMIT 1`).get(cid, addSeconds(t, -SCREEN_OPEN_H * 3600), addSeconds(t, -SCREEN_CLOSED_MIN * 60));
  if (!row) return null;
  const targets = parseJson(row.targets, []);
  const answers = answersOf(ctx, row.id).filter((a) => targets.includes(a.character_id));
  const shown = !!row.show_dc && row.dc != null;
  const check = { type: row.check_type, id: row.check_id };
  return {
    id: row.id, check, term: checkTerm(check), dc: shown ? row.dc : null, mode: row.mode || null, open: !row.closed_at, at: row.created_at,
    asked: targets.length, answered: answers.length,
    success: shown ? answers.filter((a) => a.success === 1).length : null, failure: shown ? answers.filter((a) => a.success === 0).length : null,
  };
}
