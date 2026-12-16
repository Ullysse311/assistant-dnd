// Télécommande du conteur (chantier telecommande, après la 4.3.1 ; règles communes : shared/telecommande.js).
//
// Dans une campagne tenue par les joueurs, un organisateur (geste `telecommande` de shared/tenue.js) crée un lien d'un
// soir pour le MJ qui reste hors de l'appli. Ce lien ne donne aucun compte : c'est un jeton porteur (seul son hachage est
// gardé, migration 033), qui se lie au premier appareil qui l'ouvre (secret d'appareil, lui aussi gardé en hachage) et
// n'ouvre que les routes /api/conteur/:jeton/… de ce service, jamais une autre route de l'API.
//
// Ce que fait la télécommande, et rien d'autre (aucune coulisse : pas un compte de MJ déguisé) :
// - annoncer un jet à la table et le clore (services/rollrequests.js : DD montré à tous, jamais secret) ;
// - montrer en grand sur l'écran de table une fiche PUBLIÉE au groupe (PNJ, lieu, document, carte), la retirer, écran
//   noir (services/regie.js) ;
// - lancer une ambiance de la table (publiée au groupe) ou faire silence (services/ambiance.js, module allumé).
// Ces gestes sont faits au nom de l'organisateur qui l'a créée (il en répond ; acteur de actorFor, jamais administrateur,
// jamais MJ ni MJ invité d'expédition), avec le nom du conteur dans les avis (« Max annonce un jet »). Ce qu'elle lit est
// réduit à ce que voit le groupe : titres des fiches publiées, ambiances de la table, noms des personnages des joueurs,
// le compte des réussites du jet annoncé, son propre journal ; jamais une note, une fiche privée ni un texte « au MJ ».
//
// Elle s'éteint (revoked_at, revoked_reason) : coupée par un organisateur, rendue par le conteur, à la fin de la session
// qui était en cours quand elle a servi, 12 h après sa création au plus, si elle n'est pas ouverte dans les 15 minutes,
// quand son créateur cesse d'organiser (ou que son compte est bloqué), quand la campagne repasse en mode normal ou est
// archivée. Ces fins sont constatées à chaque lecture (rien ne tourne en tâche de fond). Chaque geste est noté
// (table_remote_log), lisible par les organisateurs (« Mener la table ») et par la télécommande. Au plus 30 gestes par
// minute. Le QR code du lien peut être montré sur l'écran de table (en mémoire seulement, jusqu'à ce qu'il serve).
import { newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { actorFor, assertTientTable, audienceCommeMj } from '../lib/perms.js';
import { isArchived } from '../lib/archived.js';
import { moduleOn, offTypesSql } from '../lib/modules.js';
import { estJoueurs, estOrganisateur, nettoyerMjHors } from '../../shared/tenue.js';
import { TLC, TLC_ACTIONS, TLC_JOURNAL, etatDe, nettoyerLabel } from '../../shared/telecommande.js';
import { SHOW_TYPES } from '../../shared/cinema.js';
import { CHECK_TYPES, MODES, REQ_LIMITS, checkTerm } from '../../shared/rollrequest.js';
import * as rollrequests from './rollrequests.js';
import * as regie from './regie.js';
import * as ambiance from './ambiance.js';

const REF_RE = /^[0-9a-f]{12}$/;
const refOf = (hash) => String(hash || '').slice(0, 12);
const introuvable = () => notFound('Télécommande introuvable ou éteinte.');
const prise = () => new AppError(409, 'remote_taken', 'Cette télécommande est déjà tenue par un autre appareil : demande un nouveau lien à un organisateur.');
/** Organisateur d'une campagne tenue par les joueurs (geste `telecommande`). */
const mustOrga = (ctx, actor) => {
  assertTientTable(ctx, actor, 'telecommande', 'Réservé aux organisateurs de la campagne.');
  if (!estJoueurs(settingsOf(ctx, actor.campaignId))) throw forbidden('La télécommande du conteur sert aux campagnes tenues par les joueurs.');
};
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
const ROW_SQL = 'SELECT r.*, c.name AS campaign_name, c.settings AS campaign_settings FROM table_remotes r JOIN campaigns c ON c.id = r.campaign_id';

/** Session en cours de la campagne (publiée au groupe), ou null. */
function sessionEnCours(ctx, cid) {
  const r = ctx.db.prepare("SELECT id, title, data, created_at FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 1").get(cid);
  if (!r) return null;
  const d = parseJson(r.data);
  return { id: r.id, title: r.title, number: d.number ?? null, startedAt: d.startedAt || r.created_at };
}

// ------------------------------------------------------------ journal
/** @param {any} ctx @param {string} cid @param {string} ref @param {string} action @param {any} [detail] */
function noter(ctx, cid, ref, action, detail = {}) {
  if (!TLC_JOURNAL.includes(action)) return;
  ctx.db.prepare('INSERT INTO table_remote_log (campaign_id, remote_ref, action, detail, created_at) VALUES (?, ?, ?, ?, ?)').run(cid, ref, action, toJson(detail || {}), now());
}
/** @param {any} ctx @param {string} cid @param {string} ref @param {number} [n] */
const journalDe = (ctx, cid, ref, n = TLC.journal) => ctx.db.prepare('SELECT action, detail, created_at FROM table_remote_log WHERE campaign_id = ? AND remote_ref = ? ORDER BY id DESC LIMIT ?')
  .all(cid, ref, n).map((l) => ({ action: l.action, ...detailPublic(parseJson(l.detail)), at: l.created_at }));
/** Ce que montre une ligne du journal (champs connus seulement). */
function detailPublic(d) {
  const o = {};
  if (typeof d.titre === 'string') o.titre = d.titre.slice(0, 200);
  if (typeof d.type === 'string') o.type = d.type;
  if (d.check && typeof d.check === 'object') { o.check = { type: String(d.check.type || ''), id: String(d.check.id || '') }; o.term = checkTerm(o.check); }
  if (Number.isFinite(d.dc)) o.dc = d.dc;
  if (Number.isFinite(d.n)) o.n = d.n;
  if (typeof d.on === 'boolean') o.on = d.on;
  if (typeof d.raison === 'string') o.raison = d.raison;
  if (typeof d.par === 'string') o.par = d.par.slice(0, 80);
  return o;
}
/** Télécommandes éteintes depuis plus de 30 jours : oubliées, avec leur journal. */
function oublier(ctx, cid) {
  const limite = addSeconds(now(), -TLC.gardeJours * 86400);
  const vieilles = ctx.db.prepare('SELECT token_hash FROM table_remotes WHERE campaign_id = ? AND revoked_at IS NOT NULL AND revoked_at < ?').all(cid, limite);
  for (const v of vieilles) {
    ctx.db.prepare('DELETE FROM table_remote_log WHERE campaign_id = ? AND remote_ref = ?').run(cid, refOf(v.token_hash));
    ctx.db.prepare('DELETE FROM table_remotes WHERE token_hash = ?').run(v.token_hash);
  }
}

// ------------------------------------------------------------ avis temps réel
/** Avis aux organisateurs (« Mener la table » relit la liste et les journaux) ; `ecran` : aux écrans de table aussi. */
function avis(ctx, cid, { ecran = false } = {}) {
  const aud = audienceCommeMj(ctx, cid, 'telecommande');
  ctx.hub?.publish(cid, { kind: 'conteur', action: 'maj' }, (a) => (a.display ? ecran : aud(a)));
}

// ------------------------------------------------------------ fin d'une télécommande
/**
 * Raison pour laquelle une télécommande encore en service doit s'éteindre, ou null.
 * @param {any} ctx @param {any} row ligne de ROW_SQL
 */
function finDe(ctx, row) {
  const at = now();
  if (row.expires_at <= at) return 'duree';
  if (!row.device_hash && row.claim_until <= at) return 'nonOuverte';
  const s = parseJson(row.campaign_settings);
  if (!estJoueurs(s) || isArchived(ctx, row.campaign_id)) return 'campagne';
  const m = row.created_by ? ctx.db.prepare('SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.user_id = ? AND u.disabled = 0 AND u.deleted_at IS NULL').get(row.campaign_id, row.created_by) : null;
  if (!m || m.role !== 'player' || !estOrganisateur(s, row.created_by)) return 'organisateur';
  if (row.session_id) {
    const ses = ctx.db.prepare('SELECT data_status, deleted_at FROM entries WHERE id = ?').get(row.session_id);
    if (!ses || ses.deleted_at || ses.data_status !== 'live') return 'session';
  }
  return null;
}
/** Éteint une télécommande (une seule fois), la retire de l'écran de table et prévient les organisateurs. */
function eteindre(ctx, row, raison, par = '') {
  const r = ctx.db.prepare('UPDATE table_remotes SET revoked_at = ?, revoked_reason = ? WHERE token_hash = ? AND revoked_at IS NULL').run(now(), raison, row.token_hash);
  if (!r.changes) return;
  noter(ctx, row.campaign_id, refOf(row.token_hash), 'eteinte', { raison, ...(par ? { par } : {}) });
  const qr = ecrans(ctx).get(row.campaign_id);
  const surEcran = !!qr && qr.hash === row.token_hash;
  if (surEcran) ecrans(ctx).delete(row.campaign_id);
  gestes(ctx).delete(refOf(row.token_hash));
  avis(ctx, row.campaign_id, { ecran: surEcran });
}
/** Éteint les télécommandes d'une campagne qui doivent l'être (lecture de « Mener la table »). */
function constater(ctx, cid) {
  for (const row of ctx.db.prepare(`${ROW_SQL} WHERE r.campaign_id = ? AND r.revoked_at IS NULL`).all(cid)) {
    const raison = finDe(ctx, row);
    if (raison) eteindre(ctx, row, raison);
  }
}

// ------------------------------------------------------------ côté organisateurs
const vueOrga = (ctx, row, at) => ({
  ref: refOf(row.token_hash), label: row.label || '', etat: etatDe(row, at),
  createdByName: row.created_by_name || null, createdAt: row.created_at, claimUntil: row.claim_until, claimedAt: row.claimed_at || null,
  lastUsedAt: row.last_used_at || null, expiresAt: row.expires_at, sessionLiee: !!row.session_id,
  revokedAt: row.revoked_at || null, raison: row.revoked_reason || null,
  journal: journalDe(ctx, row.campaign_id, refOf(row.token_hash), 8),
});
/**
 * Télécommandes de la campagne pour ses organisateurs : celles en service, et celles éteintes depuis moins de 12 h (pour
 * voir pourquoi), avec leur journal ; QR code montré sur l'écran de table. { items, ecran, bornes }.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor
 */
export function lister(ctx, actor) {
  mustOrga(ctx, actor);
  const cid = actor.campaignId;
  constater(ctx, cid);
  const at = now();
  const rows = ctx.db.prepare(`SELECT r.*, u.display_name AS created_by_name FROM table_remotes r LEFT JOIN users u ON u.id = r.created_by
    WHERE r.campaign_id = ? AND (r.revoked_at IS NULL OR r.revoked_at >= ?) ORDER BY r.created_at DESC LIMIT 12`).all(cid, addSeconds(at, -TLC.dureeH * 3600));
  return { items: rows.map((r) => vueOrga(ctx, r, at)), ecran: ecranStatut(ctx, cid), bornes: { claimMin: TLC.claimMin, dureeH: TLC.dureeH, actives: TLC.actives } };
}

/**
 * Nouvelle télécommande : { label?, ecran? } (ecran : montrer tout de suite son QR code sur l'écran de table). Le lien
 * n'est donné qu'ici, une seule fois (seul le hachage est gardé).
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {{ label?: any, ecran?: any }} [body]
 */
export function creer(ctx, actor, body = {}) {
  mustOrga(ctx, actor);
  const cid = actor.campaignId;
  if (isArchived(ctx, cid)) throw forbidden('Campagne archivée : lecture seule.');
  oublier(ctx, cid);
  constater(ctx, cid);
  const actives = ctx.db.prepare('SELECT COUNT(*) n FROM table_remotes WHERE campaign_id = ? AND revoked_at IS NULL').get(cid).n;
  if (actives >= TLC.actives) throw forbidden('Trop de télécommandes en service : coupe d’abord une ancienne.');
  const s = settingsOf(ctx, cid);
  const label = nettoyerLabel(str(body?.label ?? '', { name: 'nom', max: TLC.label })) || nettoyerMjHors(s.mjHors);
  const token = newToken(24);
  const hash = sha256(token);
  const t = now();
  const claimUntil = addSeconds(t, TLC.claimMin * 60);
  const expiresAt = addSeconds(t, TLC.dureeH * 3600);
  ctx.db.prepare('INSERT INTO table_remotes (token_hash, campaign_id, label, created_by, created_at, claim_until, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(hash, cid, label, actor.userId, t, claimUntil, expiresAt);
  noter(ctx, cid, refOf(hash), 'creee', { par: String(actor.user?.displayName || '') });
  const ecran = body?.ecran === true;
  if (ecran) ecrans(ctx).set(cid, { token, hash, until: claimUntil });
  avis(ctx, cid, { ecran });
  return { ref: refOf(hash), token, url: urlDe(ctx, token), label, claimUntil, expiresAt, ecran };
}
const urlDe = (ctx, token) => `${ctx.config.baseUrl}/#/conteur/${token}`;

/** Un organisateur coupe une télécommande (en attente ou tenue). */
export function couper(ctx, actor, ref) {
  mustOrga(ctx, actor);
  const r = String(ref || '');
  if (!REF_RE.test(r)) throw introuvable();
  const row = ctx.db.prepare(`${ROW_SQL} WHERE r.campaign_id = ? AND substr(r.token_hash, 1, 12) = ? AND r.revoked_at IS NULL`).get(actor.campaignId, r);
  if (!row) throw introuvable();
  eteindre(ctx, row, 'coupee', String(actor.user?.displayName || ''));
  return { ok: true };
}

// ------------------------------------------------------------ QR code sur l'écran de table (en mémoire seulement)
// Comme l'invitation montrée en QR code (services/display.js) : seul le navigateur de l'organisateur qui vient de créer
// la télécommande connaît son lien ; il le renvoie ici pour le montrer. Gardé en mémoire (jamais en base ni dans un
// journal), un par campagne, jusqu'à ce que la télécommande soit ouverte, éteinte ou que son délai d'ouverture passe.
const ecrans = (ctx) => { if (!ctx.tlcEcrans) ctx.tlcEcrans = new Map(); return ctx.tlcEcrans; };
/** Ligne encore en attente d'ouverture pour ce hachage, sinon null. */
function enAttente(ctx, cid, hash) {
  const row = ctx.db.prepare(`${ROW_SQL} WHERE r.token_hash = ? AND r.campaign_id = ?`).get(hash, cid);
  if (!row || etatDe(row, now()) !== 'attente' || finDe(ctx, row)) return null;
  return row;
}
function ecranStatut(ctx, cid) {
  const x = ecrans(ctx).get(cid);
  if (!x) return { shown: false };
  if (x.until <= now() || !enAttente(ctx, cid, x.hash)) { ecrans(ctx).delete(cid); return { shown: false }; }
  return { shown: true, ref: refOf(x.hash), until: x.until };
}
/**
 * Ce que montre l'écran de table (services/display.js) : { url, until, label } du lien à scanner, ou null.
 * @param {any} ctx @param {string} cid
 */
export function pourEcran(ctx, cid) {
  const x = ecrans(ctx).get(cid);
  if (!x) return null;
  const row = x.until > now() ? enAttente(ctx, cid, x.hash) : null;
  if (!row) { ecrans(ctx).delete(cid); return null; }
  return { url: urlDe(ctx, x.token), until: x.until, label: row.label || '' };
}
/**
 * Un organisateur montre (de nouveau) le QR code d'une télécommande en attente : { token }.
 * @param {any} ctx @param {any} actor @param {{ token?: any }} [body]
 */
export function montrerSurEcran(ctx, actor, { token } = {}) {
  mustOrga(ctx, actor);
  const t = String(token || '');
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(t)) throw introuvable();
  const hash = sha256(t);
  const row = enAttente(ctx, actor.campaignId, hash);
  if (!row) throw introuvable();
  ecrans(ctx).set(actor.campaignId, { token: t, hash, until: row.claim_until });
  avis(ctx, actor.campaignId, { ecran: true });
  return ecranStatut(ctx, actor.campaignId);
}
/** Un organisateur retire le QR code de l'écran de table. */
export function cacherDeEcran(ctx, actor) {
  mustOrga(ctx, actor);
  if (ecrans(ctx).delete(actor.campaignId)) avis(ctx, actor.campaignId, { ecran: true });
  return { shown: false };
}

// ------------------------------------------------------------ côté télécommande (sans compte)
/**
 * Jeton → ligne en service (fins constatées au passage), sinon 404 (même réponse quel que soit le cas). Avec un secret
 * d'appareil (`appareil`), vérifie qu'il est celui de l'appareil lié (sinon 409 remote_taken).
 * @param {any} ctx @param {any} token @param {{ appareil?: any, lier?: boolean }} [o]
 */
function resoudre(ctx, token, { appareil, lier = false } = {}) {
  const t = String(token || '');
  if (t.length < 16 || t.length > 100) throw introuvable();
  const row = ctx.db.prepare(`${ROW_SQL} WHERE r.token_hash = ?`).get(sha256(t));
  if (!row || row.revoked_at) throw introuvable();
  const raison = finDe(ctx, row);
  if (raison) { eteindre(ctx, row, raison); throw introuvable(); }
  if (!lier) {
    const a = typeof appareil === 'string' ? appareil : '';
    if (!row.device_hash) throw introuvable();
    if (a.length < 16 || a.length > 100 || sha256(a) !== row.device_hash) throw prise();
  }
  const at = now();
  // première session en cours vue par la télécommande : elle s'éteindra à sa fin
  if (row.device_hash && !row.session_id) {
    const ses = sessionEnCours(ctx, row.campaign_id);
    if (ses) { ctx.db.prepare('UPDATE table_remotes SET session_id = ? WHERE token_hash = ? AND session_id IS NULL').run(ses.id, row.token_hash); row.session_id = ses.id; }
  }
  // dernière utilisation : au plus une écriture par minute
  if (row.device_hash && (!row.last_used_at || row.last_used_at < addSeconds(at, -60))) {
    ctx.db.prepare('UPDATE table_remotes SET last_used_at = ? WHERE token_hash = ?').run(at, row.token_hash);
    row.last_used_at = at;
  }
  return row;
}

/**
 * Premier appareil qui ouvre le lien : il reçoit son secret d'appareil (à garder, envoyé avec chaque requête). Le même
 * appareil qui rouvre le lien (secret connu) : rien ne change. Tout autre appareil : 409 remote_taken.
 * @param {any} ctx @param {any} token @param {{ appareil?: any }} [body]
 */
export function lier(ctx, token, { appareil } = {}) {
  const row = resoudre(ctx, token, { lier: true });
  if (row.device_hash) {
    const a = typeof appareil === 'string' ? appareil : '';
    if (a.length >= 16 && a.length <= 100 && sha256(a) === row.device_hash) return { appareil: a, deja: true };
    throw prise();
  }
  const secret = newToken(24);
  const at = now();
  const ses = sessionEnCours(ctx, row.campaign_id);
  const r = ctx.db.prepare('UPDATE table_remotes SET device_hash = ?, claimed_at = ?, last_used_at = ?, session_id = ? WHERE token_hash = ? AND device_hash IS NULL AND revoked_at IS NULL')
    .run(sha256(secret), at, at, ses?.id || null, row.token_hash);
  if (!r.changes) throw prise(); // ouvert au même instant par un autre appareil
  noter(ctx, row.campaign_id, refOf(row.token_hash), 'liee');
  const qr = ecrans(ctx).get(row.campaign_id);
  const surEcran = !!qr && qr.hash === row.token_hash;
  if (surEcran) ecrans(ctx).delete(row.campaign_id);
  avis(ctx, row.campaign_id, { ecran: surEcran });
  return { appareil: secret, deja: false };
}

/** Nom du conteur : celui de la télécommande, sinon le MJ nommé de la campagne, sinon « Le conteur ». */
function conteurDe(row) {
  const s = parseJson(row.campaign_settings);
  const en = s.lang === 'en';
  return nettoyerLabel(row.label) || nettoyerMjHors(s.mjHors) || (en ? 'The storyteller' : 'Le conteur');
}
/**
 * Acteur des gestes : l'organisateur qui a créé la télécommande, tel que le construit actorFor, réduit : jamais
 * administrateur ni MJ invité d'expédition, avec le nom du conteur (avis aux joueurs). Marqué `telecommande`.
 * @param {any} ctx @param {any} row
 */
function acteurDe(ctx, row) {
  const u = ctx.db.prepare('SELECT id, username FROM users WHERE id = ? AND disabled = 0').get(row.created_by);
  if (!u) { eteindre(ctx, row, 'organisateur'); throw introuvable(); }
  const s = parseJson(row.campaign_settings);
  const user = { id: u.id, username: u.username, displayName: conteurDe(row), isAdmin: false, lang: s.lang === 'en' ? 'en' : 'fr', prefs: {} };
  const actor = /** @type {any} */ (actorFor(ctx, user, row.campaign_id));
  if (actor.role !== 'player' || actor.isGm || !actor.tenue?.organise) { eteindre(ctx, row, 'organisateur'); throw introuvable(); }
  delete actor.expGm;
  actor.telecommande = refOf(row.token_hash);
  return actor;
}

/**
 * Ce que voit la télécommande : la table telle que le groupe la voit, ce qu'elle peut montrer ou lancer, le jet annoncé
 * en cours (des nombres), son propre journal.
 * @param {any} ctx @param {any} row
 */
function vue(ctx, row) {
  const cid = row.campaign_id;
  const s = parseJson(row.campaign_settings);
  const ses = sessionEnCours(ctx, cid);
  const rg = regie.stateOf(ctx, cid);
  const off = offTypesSql(ctx, cid, 'e');
  const groupe = (id) => (id ? ctx.db.prepare(`SELECT e.id, e.type, e.title FROM entries e WHERE e.id = ? AND e.campaign_id = ? AND e.visibility = 'group' AND e.deleted_at IS NULL${off}`).get(id, cid) : null);
  const montre = rg.show && (!ses || rg.show.at >= ses.startedAt) ? groupe(rg.show.id) : null;
  const ambOn = moduleOn(ctx, cid, 'ambiance');
  const cur = ambOn ? ambiance.currentOf(ctx, cid).current : null;
  const amb = cur ? ctx.db.prepare("SELECT id, title FROM entries WHERE id = ? AND campaign_id = ? AND type = 'ambiance' AND visibility = 'group' AND deleted_at IS NULL").get(cur, cid) : null;
  const types = SHOW_TYPES.map((t) => `'${t}'`).join(',');
  const persos = [...rollrequests.playerChars(ctx, cid).values()].map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    ref: refOf(row.token_hash),
    conteur: conteurDe(row),
    campagne: { nom: row.campaign_name, lang: s.lang === 'en' ? 'en' : 'fr' },
    session: ses ? { title: ses.title, number: ses.number } : null,
    tele: montre ? { id: montre.id, type: montre.type, title: montre.title, at: rg.show.at } : null,
    noir: !!rg.black,
    ambiance: ambOn ? { current: amb ? { id: amb.id, title: amb.title } : null } : null,
    ambiances: ambOn ? ctx.db.prepare("SELECT id, title FROM entries WHERE campaign_id = ? AND type = 'ambiance' AND visibility = 'group' AND deleted_at IS NULL ORDER BY title COLLATE NOCASE LIMIT 60").all(cid) : [],
    montrables: ctx.db.prepare(`SELECT e.id, e.type, e.title FROM entries e WHERE e.campaign_id = ? AND e.visibility = 'group' AND e.deleted_at IS NULL AND e.type IN (${types})${off}
      ORDER BY e.updated_at DESC LIMIT ?`).all(cid, TLC.montrables),
    jet: rollrequests.pourEcran(ctx, cid, s),
    personnages: persos,
    journal: journalDe(ctx, cid, refOf(row.token_hash)),
    expiresAt: row.expires_at,
    sessionLiee: !!row.session_id,
    at: now(),
  };
}

/** État de la télécommande ({ appareil }). @param {any} ctx @param {any} token @param {{ appareil?: any }} [body] */
export function etat(ctx, token, { appareil } = {}) {
  return vue(ctx, resoudre(ctx, token, { appareil }));
}

/** Au plus TLC.gestesMin gestes par minute et par télécommande (en mémoire). */
const gestes = (ctx) => { if (!ctx.tlcGestes) ctx.tlcGestes = new Map(); return ctx.tlcGestes; };
function compter(ctx, ref) {
  const m = gestes(ctx);
  const t = Date.now();
  const w = m.get(ref);
  const cur = w && t - w.win < 60_000 ? { win: w.win, n: w.n + 1 } : { win: t, n: 1 };
  m.set(ref, cur);
  if (cur.n > TLC.gestesMin) throw new AppError(429, 'rate_limited', 'Trop de gestes. Patiente un instant.');
}
/** Fiche publiée au groupe que la télécommande peut montrer, ou 404. */
function montrable(ctx, cid, id) {
  const r = ctx.db.prepare(`SELECT e.id, e.type, e.title FROM entries e WHERE e.id = ? AND e.campaign_id = ? AND e.visibility = 'group' AND e.deleted_at IS NULL${offTypesSql(ctx, cid, 'e')}`).get(String(id || ''), cid);
  if (!r || !SHOW_TYPES.includes(r.type)) throw notFound('Fiche introuvable : seuls un PNJ, un lieu, un document ou une carte publiés se montrent sur l’écran de table.');
  return r;
}
/** Ambiance de la table (publiée au groupe), ou 404. */
function ambianceDeTable(ctx, cid, id) {
  const r = ctx.db.prepare("SELECT id, title FROM entries WHERE id = ? AND campaign_id = ? AND type = 'ambiance' AND visibility = 'group' AND deleted_at IS NULL").get(String(id || ''), cid);
  if (!r) throw notFound('Ambiance introuvable.');
  return r;
}

/**
 * Geste de la télécommande : { appareil, action, … } (TLC_ACTIONS).
 * - jet { check: { type, id }, cible?: 'tous' | characterId, dc?, mode?: adv|dis } : jet annoncé (DD montré à tous) ;
 * - clore { id } : clore un jet annoncé ;
 * - montrer { entryId } : fiche publiée montrée en grand sur l'écran de table ; retirer ; noir { on } : écran noir ;
 * - ambiance { ambianceId } : lancer une ambiance de la table ; silence : l'arrêter.
 * Renvoie la vue de la télécommande.
 * @param {any} ctx @param {any} token @param {any} [body]
 */
export function geste(ctx, token, body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const row = resoudre(ctx, token, { appareil: b.appareil });
  const ref = refOf(row.token_hash);
  compter(ctx, ref);
  const action = oneOf(b.action, TLC_ACTIONS, { name: 'action' });
  const actor = acteurDe(ctx, row);
  const cid = row.campaign_id;
  /** @type {any} */
  let detail = {};
  switch (action) {
    case 'jet': {
      const check = b.check && typeof b.check === 'object' ? { type: oneOf(b.check.type, CHECK_TYPES, { name: 'type de jet' }), id: String(b.check.id || '') } : null;
      if (!check) throw bad('Jet demandé inconnu.', 'bad_check');
      const cible = b.cible === undefined || b.cible === null || b.cible === '' || b.cible === 'tous' ? 'present' : [String(b.cible)];
      const dc = b.dc === undefined || b.dc === null || b.dc === '' ? null : int(b.dc, { name: 'DD', min: REQ_LIMITS.dcMin, max: REQ_LIMITS.dcMax });
      const mode = b.mode ? oneOf(b.mode, MODES, { name: 'mode' }) : undefined;
      const r = rollrequests.create(ctx, actor, { check, targets: cible, dc, mode });
      detail = { check: r.check, ...(r.dc != null ? { dc: r.dc } : {}), n: r.targets.length };
      break;
    }
    case 'clore': {
      const r = rollrequests.close(ctx, actor, b.id);
      detail = { check: r.check };
      break;
    }
    case 'montrer': {
      const e = montrable(ctx, cid, b.entryId);
      regie.command(ctx, actor, { action: 'show', entryId: e.id });
      detail = { titre: e.title, type: e.type };
      break;
    }
    case 'retirer': regie.command(ctx, actor, { action: 'hide' }); break;
    case 'noir': { const on = b.on !== false; regie.command(ctx, actor, { action: 'black', on }); detail = { on }; break; }
    case 'ambiance': {
      const a = ambianceDeTable(ctx, cid, b.ambianceId);
      ambiance.command(ctx, actor, { action: 'play', ambianceId: a.id });
      detail = { titre: a.title };
      break;
    }
    case 'silence': ambiance.command(ctx, actor, { action: 'stop' }); break;
    default: break;
  }
  noter(ctx, cid, ref, action, detail);
  avis(ctx, cid);
  return vue(ctx, row);
}

/**
 * Le conteur rend la télécommande (bouton « Rendre ») : elle s'éteint.
 * @param {any} ctx @param {any} token @param {{ appareil?: any }} [body]
 */
export function rendre(ctx, token, { appareil } = {}) {
  const row = resoudre(ctx, token, { appareil });
  eteindre(ctx, row, 'rendue');
  return { ok: true };
}
