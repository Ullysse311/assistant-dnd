// Écran de table (télévision, tablette posée sur la table) : un jeton « affichage » par campagne, créé et révoqué par
// un MJ. Le jeton ne donne accès qu'à une vue en lecture seule, avec AU PLUS les droits d'un invité, en réalité moins :
// seulement ce qui est publié au groupe (jamais une note privée, « au MJ » ou « choisis »), l'ordre d'initiative sans
// combattant caché, des états de santé en mots (jamais de PV chiffrés), le dernier document ou la dernière carte
// révélés, la citation du soir. Le jeton n'ouvre aucune autre route de l'API (ce n'est ni un cookie ni un jeton OAuth).
// 4.3 (table-joueurs-complete) : dans une campagne tenue par les joueurs, un organisateur (geste `ecran` de
// shared/tenue.js) crée, liste et révoque les liens comme un MJ ; l'écran montre la même chose (acteur de l'écran :
// seulement ce que voit le groupe ; jamais une scène de plan de session, réservé au MJ) et s'éteint quand son créateur
// cesse d'organiser la campagne ou qu'elle repasse en mode normal. Il y affiche aussi le jet annoncé en cours (« 3 sur
// 5 ont réussi », services/rollrequests.js pourEcran).
import { newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import * as entries from './entries.js';
import { project as projectCombat } from './combat.js';
import { boardFor } from './board.js';
import { tvExtra } from './dungeon.js';
import { publicRolls, memberLooks, lookOf } from './dice.js';
import { tvDiceSettings, natureOf, facesOf, critOf } from '../../shared/dicelook.js';
import { forDisplay as recapForDisplay } from './recap.js';
import { forDisplay as pollForDisplay } from './polls.js';
import { tvShown as sceneForDisplay } from './scenes.js';
import { inviteIssuerOk } from './campaigns.js';
import { isArchived } from '../lib/archived.js';
import { forDisplay as regieForDisplay, shownForDisplay as regieShown, sceneForDisplay as regieScene } from './regie.js';
import { portraitOf } from './characters.js';
import { imageOf as visuelImage } from './visuels.js'; // 4.0 (finitions-b) : visuel d'un monstre sur l'écran
import { graineDe, couleurJoueur } from '../../shared/portrait.js';
import { lumiereDuMonde } from '../../shared/lumiere.js';
import { pourEcran as morceauxPourEcran } from './morceaux.js';
import { immersionDe } from '../../shared/immersion.js'; // 4.0 (immersion-scenes)
import { assertTientTable, audienceCommeMj } from '../lib/perms.js';
import { estJoueurs, gestePermis } from '../../shared/tenue.js';
import { pourEcran as jetsPourEcran } from './rollrequests.js'; // 4.3 (table-joueurs-complete) : jet annoncé
import { pourEcran as conteurPourEcran } from './telecommande.js'; // télécommande du conteur : QR code du lien d'un soir

const MAX_TOKENS = 10;
const REF_RE = /^[0-9a-f]{12}$/;
/** MJ de la campagne, ou organisateur d'une campagne tenue par les joueurs (geste `ecran`). */
const mustGm = (ctx, actor) => assertTientTable(ctx, actor, 'ecran');

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ label?: string }} [options]
 */
export function create(ctx, actor, { label } = {}) {
  mustGm(ctx, actor);
  const n = ctx.db.prepare('SELECT COUNT(*) n FROM display_tokens WHERE campaign_id = ? AND revoked_at IS NULL').get(actor.campaignId).n;
  if (n >= MAX_TOKENS) throw forbidden('Trop d’écrans de table actifs : révoque d’abord un ancien lien.');
  const token = newToken(24);
  const hash = sha256(token);
  const t = now();
  const lb = str(label || '', { name: 'nom', max: 60 });
  ctx.db.prepare('INSERT INTO display_tokens (token_hash, campaign_id, label, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(hash, actor.campaignId, lb, actor.userId, t);
  // affiché une seule fois : seul le hachage est conservé
  return { ref: hash.slice(0, 12), token, url: `${ctx.config.baseUrl}/#/tv/${token}`, label: lb, createdAt: t };
}

export function list(ctx, actor) {
  mustGm(ctx, actor);
  return ctx.db.prepare(`SELECT substr(d.token_hash, 1, 12) AS ref, d.label, d.created_at AS createdAt, d.last_used_at AS lastUsedAt, u.display_name AS createdByName
    FROM display_tokens d LEFT JOIN users u ON u.id = d.created_by WHERE d.campaign_id = ? AND d.revoked_at IS NULL ORDER BY d.created_at DESC`).all(actor.campaignId);
}

export function revoke(ctx, actor, ref) {
  mustGm(ctx, actor);
  const r = String(ref || '');
  if (!REF_RE.test(r)) throw notFound('Écran de table introuvable ou révoqué.');
  const row = ctx.db.prepare('SELECT token_hash FROM display_tokens WHERE campaign_id = ? AND substr(token_hash, 1, 12) = ? AND revoked_at IS NULL').get(actor.campaignId, r);
  if (!row) throw notFound('Écran de table introuvable ou révoqué.');
  ctx.db.prepare('UPDATE display_tokens SET revoked_at = ? WHERE token_hash = ?').run(now(), row.token_hash);
  // l'écran déjà ouvert est coupé tout de suite
  ctx.hub?.dropUser(actor.campaignId, displayUserId(r));
  return { ok: true };
}

const displayUserId = (ref) => `display:${ref}`;

// Durée de vie (audit 2.0, B-1) : un lien d'écran inutilisé pendant 30 jours expire, et un lien ne vaut que tant que
// son créateur est MJ de la campagne et que son compte est actif (rétrogradé, retiré ou bloqué : l'écran s'éteint).
// 4.3 (table-joueurs-complete) : ou tant qu'il organise la campagne tenue par les joueurs (retiré des organisateurs,
// devenu invité, ou campagne repassée en mode normal sans qu'il en soit le MJ : l'écran s'éteint).
export const IDLE_DAYS = 30;
/** Révoque les écrans créés par un compte (dans une campagne, ou partout) et coupe ceux qui sont ouverts. */
export function revokeByCreator(ctx, userId, campaignId = null) {
  const rows = ctx.db.prepare(`SELECT token_hash, campaign_id FROM display_tokens WHERE created_by = ? AND revoked_at IS NULL${campaignId ? ' AND campaign_id = ?' : ''}`)
    .all(...(campaignId ? [userId, campaignId] : [userId]));
  const t = now();
  for (const r of rows) {
    ctx.db.prepare('UPDATE display_tokens SET revoked_at = ? WHERE token_hash = ?').run(t, r.token_hash);
    ctx.hub?.dropUser(r.campaign_id, displayUserId(r.token_hash.slice(0, 12)));
  }
  return { displays: rows.length };
}
function creatorStillGm(ctx, row) {
  if (!row.created_by) return true;
  const m = ctx.db.prepare('SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.user_id = ? AND u.disabled = 0').get(row.campaign_id, row.created_by);
  if (!m) return false;
  if (m.role === 'gm') return true;
  return m.role === 'player' && gestePermis({ role: 'player', isGm: false }, parseJson(row.campaign_settings), row.created_by, 'ecran');
}

/** Jeton → ligne valable (non révoquée, campagne existante), sinon 404 (même réponse quel que soit le cas). */
export function resolve(ctx, token) {
  const t = String(token || '');
  if (t.length < 16 || t.length > 100) throw notFound('Écran de table introuvable ou révoqué.');
  const row = ctx.db.prepare('SELECT d.*, c.name AS campaign_name, c.settings AS campaign_settings FROM display_tokens d JOIN campaigns c ON c.id = d.campaign_id WHERE d.token_hash = ?').get(sha256(t));
  if (!row || row.revoked_at) throw notFound('Écran de table introuvable ou révoqué.');
  const stamp = now();
  if ((row.last_used_at || row.created_at) < addSeconds(stamp, -IDLE_DAYS * 86400) || !creatorStillGm(ctx, row)) {
    ctx.db.prepare('UPDATE display_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(stamp, row.token_hash);
    throw notFound('Écran de table introuvable ou révoqué.');
  }
  // dernière utilisation : au plus une écriture par minute
  if (!row.last_used_at || row.last_used_at < addSeconds(stamp, -60)) ctx.db.prepare('UPDATE display_tokens SET last_used_at = ? WHERE token_hash = ?').run(stamp, row.token_hash);
  return row;
}

/**
 * Acteur fictif de l'écran : rôle invité, jamais MJ, identifiant qui n'est celui d'aucun compte (aucune entrée, aucun
 * combattant ni aucune liste « choisis » ne peut lui appartenir).
 */
export function actorOf(row) {
  const settings = parseJson(row.campaign_settings);
  const lang = settings.lang === 'en' ? 'en' : 'fr';
  const ref = row.token_hash.slice(0, 12);
  const id = displayUserId(ref);
  return { user: { id, username: id, displayName: lang === 'en' ? 'Table screen' : 'Écran de table', isAdmin: false, lang, prefs: {} }, userId: id, campaignId: row.campaign_id, role: 'guest', isGm: false, display: true };
}

// Seules les entrées publiées au groupe (et non supprimées) existent pour l'écran : filtre plus strict que pour un invité.
const GROUP = "e.campaign_id = @cid AND e.deleted_at IS NULL AND e.visibility = 'group'";

function liveSession(ctx, cid) {
  const r = ctx.db.prepare(`SELECT e.* FROM entries e WHERE ${GROUP} AND e.type = 'session' AND e.data_status = 'live' ORDER BY e.created_at DESC LIMIT 1`).get({ cid });
  if (!r) return null;
  const d = parseJson(r.data);
  // pause du MJ (QA MJ-18) : l'écran de table affiche « Pause », comme les téléphones (rien d'autre que l'heure)
  return { id: r.id, title: r.title, number: d.number ?? null, gameDate: d.gameDate ?? null, startedAt: d.startedAt || r.created_at, paused: d.pause?.at ? { at: d.pause.at } : null };
}

/**
 * Portrait d'un personnage joueur pour l'ordre du combat de l'écran de table (3.1, lot 5, VP3) : ce qu'en voit un membre
 * du groupe (partage « nom seul » : silhouette sans espèce, classe ni niveau), la photo seulement si elle est publiée au
 * groupe ; ni identifiant de personnage ni de compte : la couleur du joueur et la graine du dessin, déjà calculées.
 */
function portraitForDisplay(ctx, actor, characterId, assetUrl) {
  const v = characterId ? portraitOf(ctx, actor, characterId) : null;
  if (!v) return null;
  const image = v.portrait && visibleAsset(ctx, actor.campaignId, v.portrait) ? assetUrl(v.portrait) : null;
  const sp = v.species && typeof v.species === 'object' ? v.species.id || null : v.species || null;
  return {
    couleur: couleurJoueur(v.ownerId), graine: graineDe(v.id),
    ...(v.access !== 'name' ? { species: sp, classes: (v.classes || []).map((c) => ({ id: c.id, level: c.level })), level: v.level ?? null } : {}),
    portrait: image ? v.portrait : null, portraitLook: image ? v.portraitLook || null : null, image,
  };
}
/** Combat en cours vu par l'écran : la projection d'un non-MJ, réduite (pas de PV chiffrés, de CA, de note ni de journal). */
function combatView(ctx, actor, assetUrl) {
  const row = ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(actor.campaignId);
  if (!row) return null;
  const p = projectCombat(ctx, actor, row);
  const s = parseJson(row.state, {});
  const started = !!s.started || (s.round || 1) > 1 || (s.log || []).some((l) => l.code === 'turn');
  const order = p.order.filter((c) => !c.hidden).map((c) => ({
    id: c.id, name: c.name, kind: c.kind, init: c.init ?? null, current: c.id === p.turnId,
    ...(c.hpState ? { hpState: c.hpState } : {}), conditions: Array.isArray(c.conditions) ? c.conditions : [], ...(c.exhaustion ? { exhaustion: c.exhaustion } : {}),
    ...(c.kind === 'pc' && c.characterId ? { portrait: portraitForDisplay(ctx, actor, c.characterId, assetUrl) } : {}),
    // 4.0 (finitions-b) : visuel du monstre que voit un membre du groupe (projection d'un non-MJ), par la route de l'écran
    ...(c.kind !== 'pc' && c.visual ? { visual: `${assetUrl.visuel ? assetUrl.visuel(c.visual.id) : c.visual.url}?v=${encodeURIComponent(c.visual.v || '')}` } : {}),
  }));
  const cur = order.find((c) => c.current) || null;
  return { id: p.id, name: p.name || '', round: p.round, started, turn: cur ? { id: cur.id, name: cur.name, kind: cur.kind } : null, order, updatedAt: p.updatedAt };
}

/** Adresse d'un fichier pour l'écran de table (jeton) ; l'aperçu du MJ (régie, 3.0) passe par les fichiers de la campagne. */
const tokenAssets = (token) => Object.assign((id) => `/api/display/${encodeURIComponent(token)}/assets/${encodeURIComponent(id)}`, {
  // 4.0 (finitions-b) : image d'un visuel de fiche (monstre de l'ordre du combat), route propre à l'écran
  visuel: (vid) => `/api/display/${encodeURIComponent(token)}/visuels/${encodeURIComponent(vid)}/image`,
});
/** Dernier document ou dernière carte révélés au groupe (pendant la soirée si elle est en cours). */
function revealedView(ctx, actor, assetUrl, session) {
  const p = { cid: actor.campaignId, since: session?.startedAt || '' };
  const r = ctx.db.prepare(`SELECT e.* FROM entries e WHERE ${GROUP} AND e.type IN ('handout', 'map') AND e.revealed_at IS NOT NULL AND e.revealed_at >= @since
    ORDER BY e.revealed_at DESC LIMIT 1`).get(p);
  if (!r) return null;
  // même lecture qu'un non-MJ (projection éventuelle des cartes : brouillard de découverte)
  const e = entries.get(ctx, actor, r.id, { withContext: false });
  const d = e.data || {};
  const assetId = d.assetId || d.image || null;
  const out = { id: e.id, type: e.type, title: e.title, body: String(e.body || '').slice(0, 4000), revealedAt: e.revealedAt, image: assetId && visibleAsset(ctx, actor.campaignId, assetId) ? assetUrl(assetId) : null };
  if (e.type === 'map') { const { assetId: _a, image: _i, ...rest } = d; out.data = rest; }
  // 3.1 (lot 6, MJ10) : un document en morceaux se montre recollé (morceaux donnés à toute la table) ; chaque morceau
  // donné change revealedAt, donc rejoue la révélation de l'écran
  const m = e.type === 'handout' ? morceauxPourEcran(ctx, r) : null;
  if (m) Object.assign(out, { id: m.id, title: m.title, body: m.body.slice(0, 4000), image: m.assetId && visibleAsset(ctx, actor.campaignId, m.assetId) ? assetUrl(m.assetId) : null }, m.morceaux ? { morceaux: m.morceaux } : {});
  return out;
}
/**
 * Carte de combat choisie par le MJ pour l'écran (« Sur l'écran de table ») : publiée au groupe, avec son plateau projeté
 * comme pour le groupe (jetons cachés, de combattants cachés ou sous le brouillard retirés) ; null sinon.
 */
function boardView(ctx, actor, assetUrl) {
  const r = ctx.db.prepare(`SELECT e.* FROM entries e WHERE ${GROUP} AND e.type = 'map' AND json_extract(e.data, '$.board.tv') = 1
    ORDER BY json_extract(e.data, '$.board.tvAt') DESC LIMIT 1`).get({ cid: actor.campaignId });
  if (!r) return null;
  const e = entries.get(ctx, actor, r.id, { withContext: false });
  const { assetId: _a, image: _i, ...rest } = e.data || {};
  const assetId = (e.data || {}).assetId || (e.data || {}).image || null;
  const board = boardFor(ctx, actor, r);
  // salle de donjon révélée par le MJ (2.5, M6) : texte à lire et cadre de la salle, s'il les a envoyés à l'écran
  return { id: e.id, type: 'map', title: e.title, data: rest, board, image: assetId && visibleAsset(ctx, actor.campaignId, assetId) ? assetUrl(assetId) : null, ...tvExtra(parseJson(r.data), board) };
}
/**
 * 2.9 (M10) : ce que l'écran montre en grand, le plus récent du document ou de la carte révélés et du lieu ou PNJ
 * envoyé depuis le plan de séance (fiche publiée au groupe seulement : services/scenes.js).
 */
function revealedNow(ctx, actor, assetUrl, session, joueurs = false) {
  // 3.0 (lot 4, MJ1) : aussi la fiche montrée par la régie ; la plus récente des trois gagne. 4.3 : entre joueurs, rien
  // d'un plan de session (réservé au MJ, que personne ne conduit dans ce mode)
  const all = [revealedView(ctx, actor, assetUrl, session), joueurs ? null : sceneForDisplay(ctx, actor, '', session, assetUrl), regieShown(ctx, actor, assetUrl, session)].filter(Boolean);
  all.sort((a, b) => String(b.revealedAt || '').localeCompare(String(a.revealedAt || '')));
  return all[0] || null;
}
function visibleAsset(ctx, cid, id) {
  return !!ctx.db.prepare("SELECT 1 FROM assets WHERE id = ? AND campaign_id = ? AND visibility = 'group'").get(String(id), cid);
}

/** Citation du soir : la dernière citation publiée pendant la soirée en cours (sinon la dernière publiée). */
function quoteView(ctx, actor, session) {
  const p = { cid: actor.campaignId, since: session?.startedAt || '', sid: session?.id || '' };
  const r = ctx.db.prepare(`SELECT e.* FROM entries e WHERE ${GROUP} AND e.created_at >= @since
      AND (e.type = 'quote' OR (e.type = 'event' AND e.session_id = @sid AND e.data_kind = 'quote'))
    ORDER BY e.created_at DESC LIMIT 1`).get(p);
  if (!r) return null;
  const d = parseJson(r.data);
  return { id: r.id, text: String(r.body || r.title || '').slice(0, 600), author: typeof d.author === 'string' ? d.author.slice(0, 80) : null, at: r.created_at };
}

/** Tout ce que l'écran affiche, en une lecture. */
export function state(ctx, token) {
  const row = resolve(ctx, token);
  return stateOf(ctx, row, tokenAssets(token));
}
/**
 * Carte de région publiée au groupe (la plus récente), pour l'écran d'attente entre les scènes (3.0, lot 4, VP7) : la
 * carte telle que la lit un non-MJ (brouillard de découverte), sans ses données de région (routes, rencontres).
 */
function regionView(ctx, actor, assetUrl) {
  const r = ctx.db.prepare(`SELECT e.id FROM entries e WHERE ${GROUP} AND e.type = 'map' AND json_extract(e.data, '$.region') IS NOT NULL ORDER BY e.updated_at DESC LIMIT 1`).get({ cid: actor.campaignId });
  if (!r) return null;
  let e;
  try { e = entries.get(ctx, actor, r.id, { withContext: false }); } catch { return null; }
  const { assetId: _a, image: _i, region: _r, ...rest } = e.data || {};
  const assetId = (e.data || {}).assetId || (e.data || {}).image || null;
  return { id: e.id, title: e.title, data: rest, image: assetId && visibleAsset(ctx, actor.campaignId, assetId) ? assetUrl(assetId) : null };
}
/**
 * 4.0 (immersion-scenes) : la scène illustrée prend tout l'écran si le MJ ne l'a pas retirée (« Revenir à la carte ») et
 * si rien de plus récent ne la remplace (carte de combat mise à l'écran, combat lancé, document montré) ; null sinon.
 */
function sceneOnTv(ctx, cid, scn, board, revealed) {
  if (!scn?.tv) return null;
  const fight = ctx.db.prepare("SELECT created_at FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(cid);
  const boardAt = board ? ctx.db.prepare("SELECT json_extract(data, '$.board.tvAt') AS t FROM entries WHERE id = ?").get(board.id)?.t : null;
  const later = [boardAt, fight?.created_at, revealed?.revealedAt].some((t) => t && String(t) > scn.at);
  if (later) return null;
  const { tv: _t, ...out } = scn;
  return out;
}
/** État de l'écran pour une ligne de jeton (ou l'aperçu de la régie) et une façon de nommer les fichiers. */
function stateOf(ctx, row, assetUrl) {
  const actor = actorOf(row);
  const settings = parseJson(row.campaign_settings);
  const joueurs = estJoueurs(settings);
  const session = liveSession(ctx, actor.campaignId);
  const combat = combatView(ctx, actor, assetUrl);
  let revealed = revealedNow(ctx, actor, assetUrl, session, joueurs);
  const board = boardView(ctx, actor, assetUrl);
  // 4.0 (immersion-scenes) : scène illustrée montrée plein écran ; une scène montrée efface ce qui avait été montré
  // avant elle (« Revenir à la carte » ne fait pas revenir un vieux document). 4.3 : jamais entre joueurs (plan du MJ)
  const scn = joueurs ? null : regieScene(ctx, actor, assetUrl, session);
  if (scn && revealed && String(revealed.revealedAt || '') < scn.at) revealed = null;
  return {
    campaign: { id: row.campaign_id, name: row.campaign_name, lang: actor.user.lang },
    label: row.label || '',
    session,
    combat,
    revealed,
    board,
    scene: sceneOnTv(ctx, actor.campaignId, scn, board, revealed),
    quote: quoteView(ctx, actor, session),
    // 3.0 (lot 4, MJ1, VP7, VP25, VP37) : régie (écran noir, minuteur, caméra, PNJ qui parle, ouverture, générique) et
    // carte de région de l'écran d'attente (seulement quand rien d'autre n'est montré pendant une soirée)
    regie: regieForDisplay(ctx, actor, assetUrl, session),
    region: session && !combat && !revealed ? regionView(ctx, actor, assetUrl) : null,
    // bilan de la soirée envoyé par le MJ (déjà réduit à ce que voit le groupe, sans les lignes retirées)
    recap: recapForDisplay(ctx, actor.campaignId),
    // 2.8 (J8) : sondage éclair de la soirée (ouvert, ou fermé il y a moins de deux minutes) ; jamais de nom s'il est secret
    poll: session ? pollForDisplay(ctx, actor, session.id) : null,
    // 2.8 (A11) : invitation montrée par le MJ (geste explicite, en mémoire seulement, quinze minutes au plus)
    invite: inviteForDisplay(ctx, actor.campaignId),
    // 3.1 (lot 6, VP12) : lumière et météo du monde (heure de jeu, temps du jour : réglages publics de la campagne)
    monde: lumiereDuMonde(parseJson(row.campaign_settings)),
    // 4.0 (immersion-scenes) : mouvements permis à l'écran par la campagne (scène, document qui se pose)
    immersion: { mouvement: immersionDe(settings).tvMouvement },
    // 4.3 (table-joueurs-complete) : jet annoncé à la table entre joueurs (compte des réussites, DD connu de tous)
    jets: jetsPourEcran(ctx, actor.campaignId, settings),
    // télécommande du conteur : QR code du lien d'un soir montré par un organisateur (en mémoire, jusqu'à ce qu'il serve)
    conteur: conteurPourEcran(ctx, actor.campaignId),
    at: now(),
  };
}

// ------------------------------------------------------------ dés (chantier « dés animés sur l'écran de table »)
const DICE_WINDOW_H = 3;  // historique : les jets publics des trois dernières heures
const DICE_LIMIT = 10;    // au plus dix jets (cartes animées et historique sur le côté)
/**
 * Jets publics vus par l'écran : { settings: { show, combatOnly, duration, size }, items, combat, at }.
 * Filtrage côté serveur : seulement les jets publiés au groupe (visibilité « group ») ; jamais un jet privé ni un jet
 * « au MJ » (le jet caché du MJ) ; rien si le MJ a coupé l'affichage ; seulement les jets du combat en cours si le MJ
 * l'a demandé. Ni identifiant de compte ni de personnage : `who.key` est un repère opaque propre à la campagne (les
 * cartes d'un même joueur se suivent), l'apparence est celle des dés du joueur.
 */
export function dice(ctx, token) {
  return diceOf(ctx, resolve(ctx, token));
}
function diceOf(ctx, row) {
  const actor = actorOf(row);
  const settings = tvDiceSettings(parseJson(row.campaign_settings).tvDice);
  const at = now();
  if (!settings.show) return { settings, items: [], combat: false, at };
  let since = addSeconds(at, -DICE_WINDOW_H * 3600);
  const fight = ctx.db.prepare("SELECT created_at FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(actor.campaignId);
  if (settings.combatOnly) {
    if (!fight) return { settings, items: [], combat: false, at };
    if (fight.created_at > since) since = fight.created_at;
  }
  const rows = publicRolls(ctx, actor.campaignId, { since, limit: DICE_LIMIT });
  const looks = rows.length ? memberLooks(ctx, actor.campaignId) : null;
  const items = rows.map((r) => {
    const res = parseJson(r.result, {});
    const { list, more } = facesOf(res, 20);
    const gm = r.role === 'gm';
    const nature = natureOf({ label: r.label, result: res });
    return {
      id: r.id, at: r.created_at,
      who: { key: sha256(`${actor.campaignId}:${r.user_id}`).slice(0, 10), name: r.user_name || '', character: r.character_name || null, gm },
      look: lookOf(ctx, actor.campaignId, r.user_id, looks),
      nature, label: String(r.label || '').slice(0, 120), expr: r.expr,
      total: Number.isFinite(Number(res.total)) ? Number(res.total) : null, nat: res.nat ?? null,
      ...critOf(nature, res), nat20: !!res.nat20, nat1: !!res.nat1,
      // avantage ET désavantage s'annulent (SRD 5.2.1 p. 7) : rien à montrer
      adv: !!res.adv && !res.dis, dis: !!res.dis && !res.adv, physical: !!res.physical,
      faces: list, more,
      // 3.0 (VP4) : graine des dés 3D (le même dé roule ici et chez le lanceur) ; null pour un ancien jet ou de vrais dés
      seed: Number.isSafeInteger(res.seed) ? res.seed : null,
    };
  });
  return { settings, items, combat: !!fight, at };
}

/**
 * Fichier du document ou de la carte révélés (ou portrait du lieu ou PNJ montré, 2.9) : seulement celui-là, publié au
 * groupe ; ou l'image de la scène illustrée montrée (4.0).
 */
export function asset(ctx, token, assetId) {
  const row = resolve(ctx, token);
  const actor = actorOf(row);
  const joueurs = estJoueurs(parseJson(row.campaign_settings));
  const session = liveSession(ctx, actor.campaignId);
  const urls = tokenAssets(token);
  const rev = revealedNow(ctx, actor, urls, session, joueurs);
  const brd = boardView(ctx, actor, urls);
  // 3.0 (lot 4) : portrait du PNJ qui parle, lieu de départ de l'ouverture, carte de région de l'écran d'attente
  const rg = regieForDisplay(ctx, actor, urls, session);
  const region = session ? regionView(ctx, actor, urls) : null;
  const want = String(assetId || '');
  // 3.1 (VP3) : photos publiées des personnages dans l'ordre du combat en cours
  const pcs = (combatView(ctx, actor, urls)?.order || []).map((x) => x.portrait?.image);
  const allowed = [rev?.image, brd?.image, rg?.npc?.image, rg?.opening?.place?.image, region?.image, ...pcs].some((u) => u && u.endsWith(`/assets/${encodeURIComponent(want)}`));
  // 4.0 (immersion-scenes) : l'image de la scène illustrée montrée par le MJ (fichier « au MJ » compris : la montrer à
  // la table est son geste), seulement tant qu'elle est à l'écran
  const scn = !allowed && want && !joueurs ? sceneOnTv(ctx, actor.campaignId, regieScene(ctx, actor, urls, session), brd, rev) : null;
  const scene = !!scn?.image && scn.image.endsWith(`/assets/${encodeURIComponent(want)}`);
  const a = allowed ? ctx.db.prepare("SELECT * FROM assets WHERE id = ? AND campaign_id = ? AND visibility = 'group'").get(want, actor.campaignId)
    : scene ? ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(want, actor.campaignId) : null;
  if (!a) throw notFound('Fichier introuvable.');
  return { file: `${ctx.config.uploadsDir}/${a.id}`, mime: a.mime, name: a.name, sha256: a.sha256 };
}

/**
 * 4.0 (finitions-b) : image d'un visuel de fiche pour l'écran de table (sans session de membre) : seulement un visuel
 * montré dans l'ordre du combat en cours, avec le même contrôle de visibilité que pour un joueur (acteur de l'écran :
 * jamais MJ ; fiche masquée, statistiques cachées ou « montrer aux joueurs : non » : introuvable).
 */
export function visuel(ctx, token, vid) {
  const row = resolve(ctx, token);
  const actor = actorOf(row);
  const urls = tokenAssets(token);
  const want = urls.visuel(String(vid || ''));
  const shown = (combatView(ctx, actor, urls)?.order || []).some((x) => String(x.visual || '').split('?')[0] === want);
  if (!shown) throw notFound('Visuel introuvable.');
  return visuelImage(ctx, actor, String(vid));
}

// ------------------------------------------------------------ aperçu de la régie (3.0, lot 4, MJ1)
/**
 * Ce que montre l'écran de table, vu depuis l'écran du MJ (miniature de la régie) : calculé avec l'acteur fictif de
 * l'écran (mêmes filtres : rien de privé, de caché, ni de « au MJ »), fichiers lus par la route des fichiers de la
 * campagne. MJ seulement. { state, dice }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 */
export function preview(ctx, actor) {
  mustGm(ctx, actor);
  const c = ctx.db.prepare('SELECT id, name, settings FROM campaigns WHERE id = ?').get(actor.campaignId);
  if (!c) throw notFound('Campagne introuvable.');
  const row = { campaign_id: c.id, campaign_name: c.name, campaign_settings: c.settings, token_hash: 'apercu000000', label: '' };
  const urls = (id) => `/api/campaigns/${encodeURIComponent(c.id)}/assets/${encodeURIComponent(id)}`;
  const st = stateOf(ctx, row, urls);
  // l'invitation (lien en clair) ne sort jamais vers l'écran du MJ : seulement le fait qu'elle est montrée
  if (st.invite) st.invite = /** @type {any} */ ({ url: '', role: st.invite.role, expiresAt: st.invite.expiresAt, until: st.invite.until, hidden: true });
  // même chose pour le lien de la télécommande du conteur
  if (st.conteur) st.conteur = /** @type {any} */ ({ url: '', until: st.conteur.until, label: st.conteur.label, hidden: true });
  return { state: st, dice: diceOf(ctx, row) };
}

// ------------------------------------------------------------ invitation par QR code sur l'écran de table (2.8, A11)
// Le jeton d'une invitation n'est gardé qu'en hachage dans la base : seul le navigateur du MJ qui vient de la créer
// connaît son adresse. Pour la montrer sur l'écran de table, il la renvoie ici (geste du MJ) ; le serveur vérifie
// qu'elle appartient à la campagne et vaut encore, puis la garde EN MÉMOIRE seulement (jamais en base, jamais dans un
// journal), une par campagne, quinze minutes au plus. Elle quitte l'écran dès qu'elle sert, expire, est révoquée, que
// le MJ la retire, ou au redémarrage du serveur : jamais de QR code sur l'écran sans geste du MJ.
export const INVITE_SHOW_MIN = 15;
const tvInvites = (ctx) => { if (!ctx.tvInvites) ctx.tvInvites = new Map(); return ctx.tvInvites; };
const tvPublish = (ctx, cid) => { const aud = audienceCommeMj(ctx, cid, 'ecran'); ctx.hub?.publish(cid, { kind: 'tv', action: 'invite' }, (a) => !!a.display || aud(a)); };
const inviteRow = (ctx, cid, hash) => ctx.db.prepare('SELECT * FROM invites WHERE token_hash = ? AND campaign_id = ?').get(hash, cid);
const inviteValid = (ctx, i) => !!i && !i.used_at && i.expires_at > now() && inviteIssuerOk(ctx, i) && !isArchived(ctx, i.campaign_id);

/** Ce que montre l'écran de table (l'adresse à scanner), ou null ; une invitation qui ne vaut plus est oubliée. */
function inviteForDisplay(ctx, cid) {
  const m = tvInvites(ctx);
  const x = m.get(cid);
  if (!x) return null;
  const i = inviteRow(ctx, cid, x.hash);
  if (x.until < now() || !inviteValid(ctx, i)) { m.delete(cid); return null; }
  return { url: `${ctx.config.baseUrl}/#/invite/${x.token}`, role: i.role, expiresAt: i.expires_at, until: x.until };
}
/** État pour le MJ (sans l'adresse) : { shown, ref, role, until, expiresAt }. */
export function inviteStatus(ctx, actor) {
  mustGm(ctx, actor);
  const x = tvInvites(ctx).get(actor.campaignId);
  const i = x ? inviteRow(ctx, actor.campaignId, x.hash) : null;
  if (!x || x.until < now() || !inviteValid(ctx, i)) { if (x) tvInvites(ctx).delete(actor.campaignId); return { shown: false }; }
  return { shown: true, ref: x.hash.slice(0, 12), role: i.role, until: x.until, expiresAt: i.expires_at };
}
/**
 * Le MJ montre une invitation de la campagne sur l'écran de table ({ token } : le jeton du lien qu'il vient de créer).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ token?: string }} [options]
 */
export function showInvite(ctx, actor, { token } = {}) {
  mustGm(ctx, actor);
  const t = String(token || '');
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(t)) throw bad('Invitation invalide ou expirée.');
  const hash = sha256(t);
  const i = inviteRow(ctx, actor.campaignId, hash);
  if (!inviteValid(ctx, i)) throw notFound('Invitation invalide ou expirée.');
  tvInvites(ctx).set(actor.campaignId, { token: t, hash, until: addSeconds(now(), INVITE_SHOW_MIN * 60), by: actor.userId });
  tvPublish(ctx, actor.campaignId);
  return inviteStatus(ctx, actor);
}
/**
 * Invitations montrées qui ne valent plus (revue serveur, 2.10 : invitations effacées avec le compte qui les avait
 * émises) : oubliées tout de suite, et l'écran de table prévenu, au lieu d'attendre sa prochaine lecture.
 */
export function dropDeadInvites(ctx, campaignIds) {
  const m = tvInvites(ctx);
  for (const cid of campaignIds) {
    const x = m.get(cid);
    if (x && (x.until < now() || !inviteValid(ctx, inviteRow(ctx, cid, x.hash)))) { m.delete(cid); tvPublish(ctx, cid); }
  }
}
/** Le MJ retire l'invitation de l'écran de table. */
export function hideInvite(ctx, actor) {
  mustGm(ctx, actor);
  const had = tvInvites(ctx).delete(actor.campaignId);
  if (had) tvPublish(ctx, actor.campaignId);
  return { shown: false };
}
