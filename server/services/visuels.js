// Visuels des fiches de règles (4.0, lot B, chantier visuels ; migration 029_visuels.sql, logique pure shared/visuels.js).
// - Icônes par défaut : chaque fiche de la version de règles de la campagne et du contenu maison a une icône
//   game-icons.net (CC BY 3.0) choisie par shared/visuels.js iconeDe ; la carte des icônes est calculée une fois par
//   version de règles et gardée en mémoire (données de référence immuables), le contenu maison à chaque lecture.
// - Visuel de campagne : une image de la campagne (assets) posée sur une fiche par le MJ (ou l'administrateur), avec
//   crédit, source et licence comme les portraits du wiki ; « montrer aux joueurs » ; retirer revient à l'icône.
// - Propositions des joueurs : un joueur propose une image pour une fiche qui n'a pas de visuel qu'il voie ; le MJ
//   accepte ou refuse (motif), le joueur est notifié ; réglage de campagne settings.visualsAuto (acceptées d'office).
// - Lecture : un visuel suit la visibilité de sa fiche (fiche masquée par le MJ, contenu maison en brouillon,
//   statistiques du monstre cachées : non) et son réglage « montrer aux joueurs ». Le fichier est servi par la route du
//   visuel (imageOf) avec ces droits-là, jamais par la seule visibilité du fichier.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound, AppError } from '../lib/errors.js';
import { oneOf, str } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { assertCanCreate } from '../lib/perms.js';
import * as srd from './srd.js';
import { HB_KINDS, isHiddenRef, onlyKinds } from './homebrew.js';
import { notifyUser, notifyMembers } from './notifications.js';
import { srdStatsRule } from '../mcp/v2.js';
import { iconeDe, GENRES_VISUELS, nettoyerCredit, visibleDuJoueur, AUTEURS, AUTEURS_CC0, ICONES_GENRES, SOURCE_ICONES, LICENCE_ICONES, LICENCE_CROQUIS, estCroquis } from '../../shared/visuels.js';

const REF_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;
/** Propositions en attente au plus, par joueur et par campagne (contre l'envoi en masse). */
export const MAX_PENDING = 20;
const canManage = (actor) => actor.isGm || !!actor.user?.isAdmin;

// ------------------------------------------------------------ icônes par défaut
let credits = null;
/** Icône → dossier de son auteur (web/icones/credits.json, écrit par scripts/icones.mjs). */
export function creditsIcones(ctx) {
  if (credits) return credits;
  try { credits = JSON.parse(fs.readFileSync(path.join(ctx.config.webDir || path.resolve('web'), 'icones', 'credits.json'), 'utf8')); } catch { credits = {}; }
  return credits;
}
const cartes = new Map();
/** Carte des icônes d'une version de règles : { genre: { id: icône } } (calculée une fois). */
export function carteVersion(ctx, ruleset) {
  const k = String(ruleset || 'srd52');
  if (cartes.has(k)) return cartes.get(k);
  const map = {};
  for (const kind of GENRES_VISUELS) {
    const all = srd.all(ctx, kind, { ruleset: k });
    if (!all.length) continue;
    map[kind] = {};
    for (const rec of all) if (rec?.id != null) map[kind][rec.id] = iconeDe(kind, rec);
  }
  cartes.set(k, map);
  return map;
}
/**
 * Icônes de la référence de la campagne pour cet acteur : version de règles + contenu maison lisible (brouillons : MJ).
 * Forme compacte : icons (noms), by (auteur de chaque icône), map { genre: { id: indice dans icons } }.
 */
export function iconMap(ctx, actor) {
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const base = carteVersion(ctx, ruleset);
  const pub = actor.isGm ? '' : 'AND published = 1';
  const hb = ctx.db.prepare(`SELECT kind, slug, data FROM homebrew WHERE campaign_id = ? ${pub}`).all(actor.campaignId);
  const cr = creditsIcones(ctx);
  const icons = [];
  const idx = new Map();
  const of = (ic) => { if (!idx.has(ic)) { idx.set(ic, icons.length); icons.push(ic); } return idx.get(ic); };
  const map = {};
  for (const [kind, ids] of Object.entries(base)) { map[kind] = {}; for (const [id, ic] of Object.entries(ids)) map[kind][id] = of(ic); }
  for (const r of hb) { (map[r.kind] ||= {})[`hb-${r.slug}`] = of(iconeDe(r.kind, parseJson(r.data) || {})); }
  return { ruleset, icons, by: icons.map((ic) => cr[ic] || ''), authors: AUTEURS, cc0: AUTEURS_CC0, genres: ICONES_GENRES, map };
}
/** Icône par défaut d'une fiche de la campagne (null si la fiche est inconnue). */
export function iconOf(ctx, actor, kind, ref) {
  const f = ficheOf(ctx, actor, kind, ref);
  if (!f.rec) return null;
  const icon = iconeDe(kind, f.rec);
  return { icon, author: AUTEURS[creditsIcones(ctx)[icon]] || '', url: `/icones/${icon}.svg` };
}

// ------------------------------------------------------------ fiche d'un visuel
/** Fiche visée : { rec, name: { en, fr }, hidden, draft } (rec null : fiche inconnue de la campagne). */
function ficheOf(ctx, actor, kind, ref) {
  const cid = actor.campaignId;
  if (String(ref).startsWith('hb-') && HB_KINDS.includes(kind)) {
    const r = ctx.db.prepare('SELECT data, published FROM homebrew WHERE campaign_id = ? AND kind = ? AND slug = ?').get(cid, kind, String(ref).slice(3));
    const d = r ? parseJson(r.data) || {} : null;
    return { rec: d, name: { en: d?.n || '', fr: d?.fr || '' }, hidden: false, draft: !!r && !r.published };
  }
  const rec = srd.get(ctx, kind, String(ref), { ruleset: srd.rulesetFor(ctx, cid) });
  const hidden = !!rec && (isHiddenRef(ctx, cid, kind, ref) || onlyKinds(ctx, cid).includes(kind));
  return { rec, name: { en: rec?.n || '', fr: rec?.fr || '' }, hidden, draft: false };
}
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};

/** Règle de lecture d'un joueur (mémoïsée pour une liste) : visuel → visible ou non. */
function lecteur(ctx, actor) {
  if (actor.isGm) return () => true;
  const settings = settingsOf(ctx, actor.campaignId);
  const stats = srdStatsRule(ctx, actor, settings);
  const fiches = new Map();
  return (v) => {
    const k = `${v.kind}:${v.ref}`;
    if (!fiches.has(k)) { const f = ficheOf(ctx, actor, v.kind, v.ref); fiches.set(k, { ...f, statsHidden: v.kind === 'monstre' && !stats.canSee(v.ref) }); }
    const f = fiches.get(k);
    return !!f.rec && visibleDuJoueur({ status: v.status, showPlayers: !!v.show_players }, f);
  };
}

const ROW = 'SELECT v.*, a.mime AS a_mime, a.sha256 AS a_sha FROM ref_visuals v JOIN assets a ON a.id = v.asset_id AND a.campaign_id = v.campaign_id';
/** Forme publique d'un visuel. full : champs du MJ et de l'historique (statut, auteur, motif). */
function out(v, { full = false, names = null } = {}) {
  const o = { id: v.id, kind: v.kind, ref: v.ref, url: `/api/campaigns/${v.campaign_id}/visuels/${v.id}/image`, v: String(v.a_sha || '').slice(0, 12),
    alt: v.alt, credit: v.credit, source: v.source, license: v.license, showPlayers: !!v.show_players, status: v.status };
  if (full) Object.assign(o, { proposedBy: v.proposed_by || null, proposedByName: v.proposed_by ? names?.get(v.proposed_by) || null : null, reason: v.reason || '', decidedAt: v.decided_at || null, createdAt: v.created_at, updatedAt: v.updated_at });
  return o;
}
const memberNames = (ctx, cid) => new Map(ctx.db.prepare('SELECT u.id, u.display_name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?').all(cid).map((r) => [r.id, r.display_name]));

/** Visuels affichés de la campagne que cet acteur voit, le réglage « acceptées d'office », les propositions en attente (MJ). */
export function list(ctx, actor) {
  const can = lecteur(ctx, actor);
  const rows = ctx.db.prepare(`${ROW} WHERE v.campaign_id = ? AND v.status = 'active' ORDER BY v.kind, v.ref`).all(actor.campaignId);
  const items = rows.filter(can).map((v) => out(v, { full: actor.isGm }));
  const pending = actor.isGm ? ctx.db.prepare("SELECT COUNT(*) AS n FROM ref_visuals WHERE campaign_id = ? AND status = 'pending'").get(actor.campaignId).n : 0;
  return { items, autoAccept: settingsOf(ctx, actor.campaignId).visualsAuto === true, pending, canManage: canManage(actor) };
}
/** Visuel affiché d'une fiche que cet acteur voit, ou null (connecteur, combat, plateau, écran de table). */
export function visualFor(ctx, actor, kind, ref) {
  const v = ctx.db.prepare(`${ROW} WHERE v.campaign_id = ? AND v.kind = ? AND v.ref = ? AND v.status = 'active'`).get(actor.campaignId, String(kind), String(ref));
  return v && lecteur(ctx, actor)(v) ? out(v) : null;
}

/** Visuel d'une fiche pour le connecteur MCP (srd_get) : l'image de la campagne si le lecteur la voit, sinon l'icône
 *  par défaut ; adresses absolues (l'image demande la session du membre, comme dans l'appli). */
export function visuelMcp(ctx, actor, kind, ref) {
  const base = ctx.config?.baseUrl || '';
  const v = visualFor(ctx, actor, kind, ref);
  if (v) return { type: 'picture', url: `${base}${v.url}`, alt: v.alt, credit: v.credit, source: v.source, license: v.license };
  const ic = iconOf(ctx, actor, kind, ref);
  if (!ic) return null;
  // 4.0.2 (visuels-fideles) : un croquis original du Grimoire n'a ni source externe ni licence CC BY
  if (estCroquis(ic.icon)) return { type: 'icon', url: `${base}${ic.url}`, credit: ic.author, source: null, license: LICENCE_CROQUIS };
  return { type: 'icon', url: `${base}${ic.url}`, credit: ic.author, source: SOURCE_ICONES, license: LICENCE_ICONES };
}

/** Historique des propositions : toutes pour le MJ, les siennes pour un joueur (les plus récentes d'abord, 200 au plus). */
export function history(ctx, actor) {
  const mine = canManage(actor) ? '' : 'AND v.proposed_by = @me';
  const rows = ctx.db.prepare(`${ROW} WHERE v.campaign_id = @cid AND v.proposed_by IS NOT NULL ${mine} ORDER BY v.created_at DESC LIMIT 200`).all({ cid: actor.campaignId, me: actor.userId });
  const names = memberNames(ctx, actor.campaignId);
  return { items: rows.map((v) => ({ ...out(v, { full: true, names }), name: ficheOf(ctx, { ...actor, isGm: true }, v.kind, v.ref).name })) };
}

// ------------------------------------------------------------ écriture
function cible(kind, ref) {
  const k = oneOf(kind, GENRES_VISUELS, { name: 'genre' });
  const r = String(ref ?? '');
  if (!REF_ID.test(r)) throw bad('Identifiant de fiche invalide.');
  return { kind: k, ref: r };
}
function credit(body) {
  const { data, error } = nettoyerCredit(body || {});
  if (error === 'source') throw bad('Source : une adresse https:// est attendue.');
  if (error === 'credit') throw bad('Une source demande un crédit (auteur ou ayant droit).');
  if (error === 'license') throw bad('Licence inconnue.');
  return data;
}
const publish = (ctx, cid, id, action) => ctx.hub?.publish(cid, { kind: 'visual', id, action });
function replaceActive(ctx, cid, kind, ref, t) {
  ctx.db.prepare("UPDATE ref_visuals SET status = 'replaced', updated_at = ? WHERE campaign_id = ? AND kind = ? AND ref = ? AND status = 'active'").run(t, cid, kind, ref);
}
/** Le fichier passe à la campagne (propriétaire : le MJ qui l'accepte), lisible des MJ par la bibliothèque des fichiers. */
function adopt(ctx, assetId, gmId) {
  ctx.db.prepare("UPDATE assets SET owner_id = ?, visibility = CASE WHEN visibility = 'private' THEN 'gm' ELSE visibility END WHERE id = ?").run(gmId, assetId);
}
const nomFiche = (f, lang = 'fr') => (lang === 'en' ? f.name.en : f.name.fr || f.name.en) || '';

/**
 * Pose un visuel (MJ, administrateur) ou le propose (joueur) : { kind, ref, assetId, alt, credit, source, license,
 * showPlayers }. Le fichier est déjà envoyé (POST …/assets) ou choisi parmi ceux de la campagne (MJ).
 */
export function create(ctx, actor, body = {}) {
  assertCanCreate(actor);
  const { kind, ref } = cible(body.kind, body.ref);
  const data = credit(body);
  const cid = actor.campaignId;
  const f = ficheOf(ctx, { ...actor, isGm: true }, kind, ref);
  if (!f.rec) throw notFound('Fiche introuvable.');
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(String(body.assetId || ''), cid);
  const manage = canManage(actor);
  // fichier de la campagne : le sien, ou (MJ) un fichier qu'il lit ; jamais un fichier audio ni un PDF
  if (!a || !(a.owner_id === actor.userId || (manage && (a.visibility !== 'private' || actor.user?.isAdmin)))) throw notFound('Fichier introuvable.');
  if (!String(a.mime).startsWith('image/')) throw bad('Un visuel est une image (PNG, JPEG, WebP, GIF ou AVIF).');
  const t = now();
  const id = newId();
  if (manage) {
    ctx.db.transaction(() => {
      replaceActive(ctx, cid, kind, ref, t);
      ctx.db.prepare(`INSERT INTO ref_visuals (id, campaign_id, kind, ref, asset_id, alt, credit, source, license, show_players, status, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`).run(id, cid, kind, ref, a.id, data.alt, data.credit, data.source, data.license, body.showPlayers === false ? 0 : 1, actor.userId, t, t);
    })();
    publish(ctx, cid, id, 'created');
    return out(ctx.db.prepare(`${ROW} WHERE v.id = ?`).get(id), { full: true });
  }
  // joueur : seulement pour une fiche qu'il voit et qui n'a pas de visuel qu'il voie
  const can = lecteur(ctx, actor);
  if (f.hidden || f.draft) throw notFound('Fiche introuvable.');
  const active = ctx.db.prepare(`${ROW} WHERE v.campaign_id = ? AND v.kind = ? AND v.ref = ? AND v.status = 'active'`).get(cid, kind, ref);
  if (active && can(active)) throw new AppError(409, 'visual_exists', 'Cette fiche a déjà un visuel.');
  const n = ctx.db.prepare("SELECT COUNT(*) AS n FROM ref_visuals WHERE campaign_id = ? AND proposed_by = ? AND status = 'pending'").get(cid, actor.userId).n;
  if (n >= MAX_PENDING) throw new AppError(429, 'too_many_pending', 'Tu as déjà 20 propositions en attente : attends la réponse du MJ.');
  const auto = settingsOf(ctx, cid).visualsAuto === true;
  ctx.db.transaction(() => {
    if (auto) replaceActive(ctx, cid, kind, ref, t);
    ctx.db.prepare(`INSERT INTO ref_visuals (id, campaign_id, kind, ref, asset_id, alt, credit, source, license, show_players, status, proposed_by, decided_at, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`).run(id, cid, kind, ref, a.id, data.alt, data.credit, data.source, data.license, auto ? 'active' : 'pending', actor.userId, auto ? t : null, actor.userId, t, t);
    // le MJ lit la proposition (bibliothèque des fichiers) ; acceptée d'office : le fichier passe à la campagne
    if (a.visibility === 'private') ctx.db.prepare("UPDATE assets SET visibility = 'gm' WHERE id = ?").run(a.id);
  })();
  const by = actor.user?.displayName || '';
  notifyMembers(ctx, cid, 'visual', { action: auto ? 'auto' : 'proposed', by, kind, ref, name: f.name }, { except: [actor.userId], filter: (m) => m.role === 'gm' });
  publish(ctx, cid, id, auto ? 'created' : 'proposed');
  return out(ctx.db.prepare(`${ROW} WHERE v.id = ?`).get(id), { full: true });
}

function mustManage(actor) { if (!canManage(actor)) throw forbidden('Seul le MJ gère les visuels des fiches.'); }
function rowOf(ctx, actor, id) {
  const v = ctx.db.prepare(`${ROW} WHERE v.id = ? AND v.campaign_id = ?`).get(String(id), actor.campaignId);
  if (!v) throw notFound('Visuel introuvable.');
  return v;
}

/** Change le crédit ou « montrer aux joueurs » d'un visuel affiché (MJ). */
export function update(ctx, actor, id, body = {}) {
  mustManage(actor);
  const v = rowOf(ctx, actor, id);
  if (v.status !== 'active') throw bad('Ce visuel n’est plus affiché.');
  const cur = { alt: v.alt, credit: v.credit, source: v.source, license: v.license };
  const data = credit({ ...cur, ...Object.fromEntries(['alt', 'credit', 'source', 'license'].filter((k) => body[k] !== undefined).map((k) => [k, body[k]])) });
  const show = body.showPlayers === undefined ? v.show_players : body.showPlayers ? 1 : 0;
  ctx.db.prepare('UPDATE ref_visuals SET alt = ?, credit = ?, source = ?, license = ?, show_players = ?, updated_at = ? WHERE id = ?').run(data.alt, data.credit, data.source, data.license, show, now(), v.id);
  publish(ctx, actor.campaignId, v.id, 'updated');
  return out(rowOf(ctx, actor, id), { full: true });
}

/** Retire le visuel affiché (MJ) : la fiche retrouve son icône ; le fichier reste dans la bibliothèque de la campagne. */
export function remove(ctx, actor, id) {
  mustManage(actor);
  const v = rowOf(ctx, actor, id);
  if (v.status !== 'active') throw bad('Ce visuel n’est plus affiché.');
  ctx.db.prepare("UPDATE ref_visuals SET status = 'removed', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?").run(actor.userId, now(), now(), v.id);
  publish(ctx, actor.campaignId, v.id, 'deleted');
  return { ok: true };
}

/**
 * Accepte ou refuse une proposition (MJ) : { accept, reason } ; le joueur est notifié (avec le motif d'un refus).
 * @param {any} ctx @param {any} actor @param {string} id @param {{ accept?: boolean, reason?: string }} [choix]
 */
export function decide(ctx, actor, id, choix = {}) {
  const { accept = false, reason = '' } = choix;
  mustManage(actor);
  const v = rowOf(ctx, actor, id);
  if (v.status !== 'pending') throw new AppError(409, 'already_decided', 'Cette proposition a déjà reçu une réponse.');
  const why = str(reason ?? '', { name: 'motif', max: 500 });
  const t = now();
  ctx.db.transaction(() => {
    if (accept) { replaceActive(ctx, actor.campaignId, v.kind, v.ref, t); adopt(ctx, v.asset_id, actor.userId); }
    ctx.db.prepare('UPDATE ref_visuals SET status = ?, reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?').run(accept ? 'active' : 'refused', accept ? '' : why, actor.userId, t, t, v.id);
  })();
  const f = ficheOf(ctx, { ...actor, isGm: true }, v.kind, v.ref);
  if (v.proposed_by) notifyUser(ctx, v.proposed_by, actor.campaignId, 'visual', { action: accept ? 'accepted' : 'refused', by: actor.user?.displayName || '', kind: v.kind, ref: v.ref, name: f.name, reason: accept ? '' : why });
  publish(ctx, actor.campaignId, v.id, accept ? 'created' : 'refused');
  return out(rowOf(ctx, actor, id), { full: true });
}

/** Réglage « propositions acceptées d'office » (MJ) : settings.visualsAuto. */
export function setAuto(ctx, actor, on) {
  mustManage(actor);
  const s = settingsOf(ctx, actor.campaignId);
  if (on) s.visualsAuto = true; else delete s.visualsAuto;
  ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(JSON.stringify(s), actor.campaignId);
  ctx.hub?.publish(actor.campaignId, { kind: 'campaign', id: actor.campaignId, action: 'updated' });
  return { autoAccept: !!on };
}

/**
 * Fichier d'un visuel avec les droits du visuel : un visuel affiché que l'acteur voit, ou (proposition) le joueur qui
 * l'a proposée et le MJ. Le fichier lui-même peut être réservé au MJ : c'est le visuel qui ouvre.
 */
export function imageOf(ctx, actor, id) {
  const v = ctx.db.prepare(`${ROW} WHERE v.id = ? AND v.campaign_id = ?`).get(String(id), actor.campaignId);
  const ok = v && (actor.isGm || (v.status === 'active' ? lecteur(ctx, actor)(v) : v.proposed_by === actor.userId));
  if (!ok) throw notFound('Visuel introuvable.');
  const a = ctx.db.prepare('SELECT id, mime, sha256 FROM assets WHERE id = ?').get(v.asset_id);
  return { file: path.join(ctx.config.uploadsDir, a.id), mime: a.mime, sha256: a.sha256, etag: crypto.createHash('sha256').update(`${a.sha256}:${v.id}`).digest('hex').slice(0, 24) };
}

/** Nom d'une fiche pour un message (notifications) dans la langue voulue. */
export const ficheName = (ctx, actor, kind, ref, lang) => nomFiche(ficheOf(ctx, { ...actor, isGm: true }, kind, ref), lang);
