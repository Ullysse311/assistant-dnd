// Documents à révéler par morceaux (3.1, lot 6, MJ10) : lettre déchirée, carte au trésor en fragments, énigme vérifiée
// par le serveur. Modèle et logique pure dans shared/morceaux.js ; aucune table neuve (entrées « handout » : le
// document et ses morceaux enfants, chacun avec sa visibilité et sa liste de destinataires).
//
// Droits : seuls les MJ préparent un document, donnent un morceau (à toute la table, à certains joueurs, ou le gardent)
// et règlent les réponses d'une énigme. Un joueur lit le document dès qu'il en tient un morceau, et seulement les
// morceaux qu'il a reçus (règle commune des entrées). L'image d'un morceau donné à certains joueurs reste réservée aux
// MJ dans les fichiers et n'est servie qu'à qui lit ce morceau (image()).
// Énigme : réponses gardées en empreintes HMAC-SHA256 salées de la forme normalisée ; ni les empreintes ni le sel ne
// sortent du serveur (cartes.js projectEntryData → sansSecret, pour toute lecture) ; une proposition est vérifiée ici
// (au plus 5 par minute et par joueur) et la réponse n'est jamais renvoyée. Juste : l'énigme est résolue et ses
// morceaux cachés (la récompense) vont à ceux qui lisent l'énigme.
import crypto from 'node:crypto';
import path from 'node:path';
import { now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { assertReadEntry, canReadEntry } from '../lib/perms.js';
import { parseJson, toJson } from '../db/index.js';
import { KINDS, MORCEAUX_LIMITS as L, normaliser, grille } from '../../shared/morceaux.js';
import { notifyMembers, notifyUser } from './notifications.js';
import * as entries from './entries.js';

const assertGm = (actor) => { if (!actor.isGm || actor.display) throw forbidden('Réservé au MJ.'); };
const row = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
const aclOf = (ctx, id) => ctx.db.prepare('SELECT user_id FROM entry_acl WHERE entry_id = ?').all(id).map((r) => r.user_id);
const enfants = (ctx, doc) => ctx.db.prepare("SELECT * FROM entries WHERE parent_id = ? AND type = 'handout' AND deleted_at IS NULL ORDER BY json_extract(data, '$.piece.i'), created_at").all(doc.id)
  .filter((r) => parseJson(r.data)?.piece);

/** Tout MJ de la campagne mène un document en morceaux (même donné à certains joueurs seulement), sauf une note privée. */
const mene = (actor, r) => !!r && actor.isGm === true && !actor.display && r.campaign_id === actor.campaignId && r.visibility !== 'private';
/** Document en morceaux lisible par l'acteur, ou mené par lui s'il est MJ (404 sinon, sans rien dire de plus). */
function docOf(ctx, actor, id) {
  const r = row(ctx, id);
  if (!mene(actor, r)) assertReadEntry(ctx, actor, r);
  if (r.type !== 'handout' || !parseJson(r.data)?.pieces) throw notFound('Document introuvable.');
  return r;
}

// ------------------------------------------------------------ empreintes des réponses
const empreinte = (sel, reponse) => crypto.createHmac('sha256', sel).update(normaliser(reponse)).digest('hex');
function empreintes(answers) {
  const list = [...new Set((Array.isArray(answers) ? answers : String(answers ?? '').split('\n')).map((a) => String(a ?? '').slice(0, L.answer)).filter((a) => normaliser(a)))].slice(0, L.answers);
  if (!list.length) throw bad('Donne au moins une réponse attendue.', 'bad_answer');
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, answers: list.map((a) => empreinte(salt, a)) };
}
function juste(riddle, reponse) {
  if (!riddle?.salt || !Array.isArray(riddle.answers) || !normaliser(reponse)) return false;
  const h = Buffer.from(empreinte(riddle.salt, reponse), 'hex');
  let ok = false;
  for (const a of riddle.answers) { const b = Buffer.from(String(a), 'hex'); if (b.length === h.length && crypto.timingSafeEqual(b, h)) ok = true; }
  return ok;
}

// ------------------------------------------------------------ préparer
/**
 * Prépare un document en morceaux (MJ) : tout naît gardé (visibilité « gm »).
 * body : { title, body, kind: 'letter'|'map'|'riddle', pieces: [{ title?, body?, assetId?, x?, y?, w?, h? }], answers?: string[], ratio? }
 * Lettre et carte : 2 à 12 morceaux. Énigme : le texte est la question ; ses morceaux (0 à 12) sont la récompense.
 */
export function creer(ctx, actor, input = {}) {
  assertGm(actor);
  const kind = KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) throw bad('Nature inconnue (lettre, carte ou énigme).');
  const title = String(input.title ?? '').trim().slice(0, 200);
  if (!title) throw bad('Donne un titre au document.');
  const list = Array.isArray(input.pieces) ? input.pieces.slice(0, L.pieces + 1) : [];
  if (list.length > L.pieces) throw bad('Au plus 12 morceaux.'); // MORCEAUX_LIMITS.pieces
  if (kind !== 'riddle' && list.length < 2) throw bad('Au moins deux morceaux.');
  const secret = kind === 'riddle' ? empreintes(input.answers) : null;
  // fichiers des morceaux : images de la campagne, envoyées par ce MJ, gardées
  for (const p of list) {
    if (!p?.assetId) continue;
    const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(String(p.assetId), actor.campaignId);
    if (!a || a.owner_id !== actor.userId || !/^image\//.test(a.mime)) throw bad('Image de morceau introuvable.', 'bad_asset');
  }
  const g = grille(list.length || 1);
  // carte : proportions de l'image entière (largeur / hauteur), pour recoller les morceaux à leur place
  const ratio = Number(input.ratio);
  const data = { kind, pieces: { n: list.length, ...(kind === 'map' && ratio > 0.1 && ratio < 10 ? { ratio: Math.round(ratio * 1000) / 1000 } : {}) }, ...(secret ? { riddle: { ...secret, tries: 0, solved: null } } : {}) };
  const doc = entries.create(ctx, actor, { type: 'handout', title, body: String(input.body ?? '').slice(0, L.body), visibility: 'gm', data }, { trusted: true });
  list.forEach((p, i) => {
    const place = kind === 'map' ? placeDe(p, i, g) : null;
    const pd = { kind, piece: { i, ...(place || {}) }, ...(p.assetId ? { assetId: String(p.assetId), mime: 'image/png' } : {}) };
    if (p.assetId) pd.mime = ctx.db.prepare('SELECT mime FROM assets WHERE id = ?').get(String(p.assetId))?.mime || 'image/png';
    entries.create(ctx, actor, { type: 'handout', title: String(p.title ?? '').trim().slice(0, 200) || `${title} — ${i + 1}/${list.length}`, body: String(p.body ?? '').slice(0, L.body), visibility: 'gm', parentId: doc.id, data: pd }, { trusted: true });
  });
  return etat(ctx, actor, doc.id);
}
/** Place d'un morceau de carte (fractions du document entier) : celle envoyée, sinon sa case de la grille. */
function placeDe(p, i, g) {
  const f = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : null);
  const x = f(p.x), y = f(p.y), w = f(p.w), h = f(p.h);
  if (x !== null && y !== null && w && h) return { x, y, w, h };
  return { x: (i % g.cols) / g.cols, y: Math.floor(i / g.cols) / g.rows, w: 1 / g.cols, h: 1 / g.rows };
}

// ------------------------------------------------------------ état
/**
 * Le document et ses morceaux tels que l'acteur les voit : les morceaux reçus (lisibles), le nombre total ; pour un MJ,
 * chaque morceau avec ses destinataires. Jamais rien de l'énigme au-delà de « résolue » et du nombre d'essais.
 */
export function etat(ctx, actor, id) {
  const doc = docOf(ctx, actor, id);
  const out = entries.present(ctx, actor, doc);
  const gm = mene(actor, doc);
  const pieces = enfants(ctx, doc).filter((p) => gm || canReadEntry(ctx, actor, p)).map((p) => {
    const e = entries.present(ctx, actor, p);
    if (gm) e.to = p.visibility === 'custom' ? aclOf(ctx, p.id) : p.visibility === 'group' ? 'group' : [];
    if (e.data?.assetId) e.image = `/api/campaigns/${doc.campaign_id}/documents/${doc.id}/morceaux/${p.id}/image`;
    return e;
  });
  if (gm) out.to = doc.visibility === 'custom' ? aclOf(ctx, doc.id) : doc.visibility === 'group' ? 'group' : [];
  return { document: out, n: Number(parseJson(doc.data)?.pieces?.n) || pieces.length, pieces };
}

// ------------------------------------------------------------ donner un morceau
/** Change la visibilité d'une entrée (et sa liste) sans passer par l'auteur : tout MJ de la campagne donne un morceau. */
function poser(ctx, r, visibility, acl = []) {
  const t = now();
  const avant = { ...r };
  const avantQui = r.visibility === 'custom' ? lecteurs(ctx, r) : null; // la liste d'accès change dans la transaction
  const revealed = r.visibility !== 'group' && visibility === 'group' ? t : r.revealed_at;
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.id, r.owner_id, r.title, r.body, r.data, r.visibility, r.visibility === 'custom' ? JSON.stringify(aclOf(ctx, r.id)) : null, t);
    ctx.db.prepare('UPDATE entries SET visibility = ?, revealed_at = ?, version = version + 1, updated_at = ? WHERE id = ?').run(visibility, revealed, t, r.id);
    ctx.db.prepare('DELETE FROM entry_acl WHERE entry_id = ?').run(r.id);
    if (visibility === 'custom') for (const u of acl) ctx.db.prepare('INSERT OR IGNORE INTO entry_acl (entry_id, user_id) VALUES (?, ?)').run(r.id, u);
  })();
  const apres = row(ctx, r.id);
  entries.notify(ctx, apres, 'updated', avant);
  // un joueur à qui on reprend un morceau « choisi » : l'avis lui dit seulement que l'entrée est partie
  if (avantQui) {
    const garde = lecteurs(ctx, apres);
    const perdus = [...avantQui].filter((u) => !garde.has(u));
    if (perdus.length) ctx.hub?.publish(r.campaign_id, { kind: 'entry', id: r.id, type: r.type, action: 'updated' }, (x) => !x.display && perdus.includes(x.userId), { project: () => ({ gone: true }) });
  }
  return apres;
}
/** Qui lit une entrée (ensemble d'utilisateurs de la campagne, MJ compris). */
function lecteurs(ctx, r) {
  const membres = ctx.db.prepare('SELECT user_id, role FROM memberships WHERE campaign_id = ?').all(r.campaign_id);
  return new Set(membres.filter((m) => canReadEntry(ctx, { userId: m.user_id, campaignId: r.campaign_id, role: m.role, isGm: m.role === 'gm' }, r)).map((m) => m.user_id));
}
/** Le document suit ses morceaux : toute la table si un morceau lui est donné, sinon ceux qui en tiennent un. */
function suivre(ctx, doc) {
  const d = parseJson(doc.data) || {};
  if (d.kind === 'riddle') return doc; // l'énigme se montre à part (donner(…, doc.id, …)) ; sa récompense la suit
  const ps = enfants(ctx, doc);
  if (ps.some((p) => p.visibility === 'group')) return doc.visibility === 'group' ? doc : poser(ctx, doc, 'group');
  const qui = [...new Set(ps.filter((p) => p.visibility === 'custom').flatMap((p) => aclOf(ctx, p.id)))].sort();
  if (!qui.length) return doc.visibility === 'gm' ? doc : poser(ctx, doc, 'gm');
  if (doc.visibility === 'custom' && aclOf(ctx, doc.id).sort().join() === qui.join()) return doc;
  return poser(ctx, doc, 'custom', qui);
}
/** Le fichier d'un morceau : à toute la table quand le morceau l'est, sinon réservé aux MJ (servi par image()). */
function fichier(ctx, p) {
  const aid = parseJson(p.data)?.assetId;
  if (aid) ctx.db.prepare('UPDATE assets SET visibility = ? WHERE id = ? AND campaign_id = ?').run(p.visibility === 'group' ? 'group' : 'gm', String(aid), p.campaign_id);
}

/**
 * Donne un morceau (MJ) : a = 'group' (toute la table), 'gm' (le reprendre) ou une liste de joueurs (exactement eux).
 * pid = id du document lui-même pour montrer une énigme (sa question) de la même façon.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {string} pid
 * @param {{ a?: unknown }} [body]
 */
export function donner(ctx, actor, id, pid, { a } = {}) {
  assertGm(actor);
  const doc = docOf(ctx, actor, id);
  const cible = pid === doc.id ? doc : enfants(ctx, doc).find((p) => p.id === pid);
  if (!cible) throw notFound('Morceau introuvable.');
  if (pid === doc.id && parseJson(doc.data)?.kind !== 'riddle') throw bad('Un document en morceaux suit ses morceaux : donne-les un par un.');
  let vis, acl = [];
  if (a === 'group' || a === 'gm') vis = a;
  else if (Array.isArray(a)) {
    const membres = new Set(ctx.db.prepare('SELECT user_id FROM memberships WHERE campaign_id = ?').all(actor.campaignId).map((m) => m.user_id));
    acl = [...new Set(a.map(String))].filter((u) => membres.has(u)).slice(0, 50);
    if (acl.length !== new Set(a.map(String)).size) throw bad('Joueur inconnu dans cette campagne.');
    vis = acl.length ? 'custom' : 'gm';
  } else throw bad('À qui ? (toute la table, certains joueurs, ou le garder).');
  const avant = lecteurs(ctx, cible);
  const apres = poser(ctx, cible, vis, acl);
  fichier(ctx, apres);
  if (apres.id !== doc.id) suivre(ctx, row(ctx, doc.id));
  // les nouveaux lecteurs sont prévenus (jamais celui qui donne)
  const nouveaux = [...lecteurs(ctx, apres)].filter((u) => !avant.has(u) && u !== actor.userId);
  const titre = row(ctx, doc.id).title;
  if (vis === 'group' && cible.visibility !== 'group') notifyMembers(ctx, actor.campaignId, 'revealed', { entryId: doc.id, title: titre, type: 'handout' }, { except: [actor.userId] });
  else for (const u of nouveaux) notifyUser(ctx, u, actor.campaignId, 'revealed', { entryId: doc.id, title: titre, type: 'handout' });
  return etat(ctx, actor, doc.id);
}

// ------------------------------------------------------------ énigme
/**
 * Nouvelles réponses attendues (MJ) : les anciennes empreintes sont remplacées (nouveau sel).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ answers?: unknown }} [body]
 */
export function regler(ctx, actor, id, { answers } = {}) {
  assertGm(actor);
  const doc = docOf(ctx, actor, id);
  const d = parseJson(doc.data) || {};
  if (d.kind !== 'riddle') throw bad('Ce document n’est pas une énigme.');
  const next = { ...d, riddle: { ...(d.riddle || {}), ...empreintes(answers) } };
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(next), now(), doc.id);
  entries.notify(ctx, row(ctx, doc.id), 'updated');
  return etat(ctx, actor, doc.id);
}

const ESSAIS = new WeakMap(); // ctx → Map(« joueur:énigme » → instants des dernières propositions)
function limiter(ctx, cle) {
  let m = ESSAIS.get(ctx); if (!m) { m = new Map(); ESSAIS.set(ctx, m); }
  const t = Date.now();
  const l = (m.get(cle) || []).filter((x) => t - x < L.window);
  if (l.length >= L.tries) {
    const retryAfter = Math.max(1, Math.ceil((L.window - (t - l[0])) / 1000));
    throw new AppError(429, 'rate_limited', 'Trop de propositions : réessaie dans un moment.', { retryAfter });
  }
  l.push(t); m.set(cle, l);
  if (m.size > 5000) for (const [k, v] of m) if (!v.some((x) => t - x < L.window)) m.delete(k);
}

/**
 * Proposition d'un lecteur de l'énigme. Rend { ok, tries, solved } ; jamais la réponse. Juste : l'énigme est résolue
 * (par qui, quand), et ses morceaux gardés vont à ceux qui lisent l'énigme (même visibilité qu'elle).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ reponse?: unknown }} [body]
 */
export function repondre(ctx, actor, id, { reponse } = {}) {
  // un invité (lecture seule) ou l'écran de table lit l'énigme, il n'y répond pas
  if (actor.role === 'guest' || actor.readOnly || actor.display) throw forbidden('Lecture seule.');
  const doc = docOf(ctx, actor, id);
  const d = parseJson(doc.data) || {};
  if (d.kind !== 'riddle' || !d.riddle) throw bad('Ce document n’est pas une énigme.');
  const prop = String(reponse ?? '').slice(0, L.answer);
  if (!normaliser(prop)) throw bad('Propose une réponse.', 'bad_answer');
  if (d.riddle.solved) return { ok: true, already: true, tries: d.riddle.tries || 0, solved: d.riddle.solved };
  limiter(ctx, `${actor.userId}:${doc.id}`);
  const ok = juste(d.riddle, prop);
  const tries = (Number(d.riddle.tries) || 0) + 1;
  const name = ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(actor.userId)?.display_name || '';
  const solved = ok ? { at: now(), by: name } : null;
  const next = { ...d, riddle: { ...d.riddle, tries, solved } };
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(next), now(), doc.id);
  const apres = row(ctx, doc.id);
  entries.notify(ctx, apres, 'updated');
  if (ok) {
    // la récompense : les morceaux gardés suivent l'énigme (toute la table, ou ceux à qui elle est montrée)
    const acl = apres.visibility === 'custom' ? aclOf(ctx, apres.id) : [];
    for (const p of enfants(ctx, apres)) {
      if (p.visibility !== 'gm') continue;
      const q = poser(ctx, p, apres.visibility === 'gm' ? 'gm' : apres.visibility, acl);
      fichier(ctx, q);
    }
    // les autres joueurs qui lisent l'énigme (les MJ la voient résolue en direct : pas d'avis « révélation du MJ »)
    const mjs = new Set(ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(apres.campaign_id).map((m) => m.user_id));
    const qui = [...lecteurs(ctx, apres)].filter((u) => u !== actor.userId && !mjs.has(u));
    for (const u of qui) notifyUser(ctx, u, actor.campaignId, 'revealed', { entryId: apres.id, title: apres.title, type: 'handout' });
  }
  return { ok, tries, solved };
}

// ------------------------------------------------------------ écran de table
/**
 * Écran de table (services/display.js) : la dernière révélation au groupe est un document en morceaux, ou l'un de ses
 * morceaux. Il se montre recollé avec les seuls morceaux donnés à toute la table : lettre, leurs textes dans l'ordre (un
 * manque devient « … ») ; carte, le dernier fragment donné. null : pas un document en morceaux, ou une énigme (montrée
 * telle quelle, sa question ; sa récompense de même).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} r ligne de l'entrée révélée (déjà lisible par le groupe)
 * @returns {{ id: string, title: string, body: string, assetId: string|null, morceaux?: { n: number, parts: (string|null)[], last: number } }|null}
 */
export function pourEcran(ctx, r) {
  const d = parseJson(r?.data) || {};
  const doc = d.piece && r.parent_id ? row(ctx, r.parent_id) : r;
  const dd = parseJson(doc?.data) || {};
  if (!doc || !dd.pieces || dd.kind === 'riddle' || doc.visibility !== 'group') return null;
  const ps = enfants(ctx, doc).filter((p) => p.visibility === 'group');
  if (dd.kind === 'map') {
    const last = ps.slice().sort((a, b) => String(b.revealed_at || '').localeCompare(String(a.revealed_at || '')))[0];
    return { id: doc.id, title: doc.title, body: '', assetId: parseJson(last?.data)?.assetId || null };
  }
  const par = new Map(ps.map((p) => [parseJson(p.data)?.piece?.i, p]));
  const n = Math.max(Number(dd.pieces.n) || 0, ps.length);
  const parts = [];
  // 4.0 (immersion-scenes) : les morceaux un par un (texte, ou null pour un morceau pas encore donné) et le dernier
  // donné, pour que l'écran de table montre la lettre qui se recolle (views/_document-grand.js)
  const morceaux = [];
  let last = -1, lastAt = '';
  for (let i = 0; i < n; i++) {
    const p = par.get(i);
    const t = p ? String(p.body || '').trim() : '…';
    if (t && !(t === '…' && parts[parts.length - 1] === '…')) parts.push(t);
    morceaux.push(p ? String(p.body || '').trim().slice(0, 2000) : null);
    if (p && String(p.revealed_at || '') > lastAt) { lastAt = String(p.revealed_at || ''); last = i; }
  }
  return { id: doc.id, title: doc.title, body: parts.join('\n\n'), assetId: null, morceaux: { n, parts: morceaux, last } };
}

// ------------------------------------------------------------ corbeille
/**
 * Suppression par la route commune (services/entryremove.js) : un document en morceaux part à la corbeille avec ses
 * morceaux, au même instant (entries.restore les ramène avec lui) ; toute autre entrée « handout » comme d'habitude.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function retirer(ctx, actor, id) {
  const r = row(ctx, id);
  const out = entries.remove(ctx, actor, id);
  if (!r || !parseJson(r.data)?.pieces) return out;
  const doc = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(r.id);
  for (const p of enfants(ctx, r)) {
    if (p.owner_id !== r.owner_id) continue;
    ctx.db.prepare('UPDATE entries SET deleted_at = ?, deleted_by = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(doc.deleted_at, doc.deleted_by, doc.deleted_at, p.id);
    entries.notify(ctx, { ...p, deleted_at: doc.deleted_at }, 'deleted', p);
  }
  return out;
}

// ------------------------------------------------------------ image d'un morceau
/** Fichier de l'image d'un morceau, pour qui lit ce morceau (même s'il est réservé aux MJ dans les fichiers). */
export function image(ctx, actor, id, pid) {
  const doc = docOf(ctx, actor, id);
  const p = enfants(ctx, doc).find((x) => x.id === pid);
  if (!p || !(mene(actor, doc) || canReadEntry(ctx, actor, p))) throw notFound('Morceau introuvable.');
  const aid = parseJson(p.data)?.assetId;
  const a = aid ? ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(String(aid), doc.campaign_id) : null;
  if (!a || !/^image\//.test(a.mime)) throw notFound('Morceau sans image.');
  return { file: path.join(ctx.config.uploadsDir, a.id), mime: a.mime, sha256: a.sha256 };
}
