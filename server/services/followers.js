// Suivants et mercenaires (2.9, M12) : porteurs, porte-torches, gardes, guides et mercenaires engagés pour une sortie
// (rattachés à une expédition) ou par le groupe (campagne classique). Aucune migration : un suivant est une entrée
// « follower » (visibilité « gm », owner = qui l'a engagé), sa data est tenue par ce service seul (shared/followers.js :
// forme, bornes, coûts, moral ; services/entries.js refuse de la créer ou de la modifier par la route générique).
// Même fiche de créature que celles du personnage (2.5, J3) : bloc de stats relu ici dans la référence de la campagne
// (version de règles ou contenu maison), PV, CA, états, attaques ; au combat, un allié (follower: { id }) contrôlé par
// le MJ ou par le joueur à qui il est confié ; sur le plateau, un jeton (shared/board.js, clé fl).
// Droits (vérifiés ici, jamais seulement dans l'interface) :
//   - engager, régler, renvoyer, solder, moral : le MJ de la campagne, ou le MJ invité de la sortie (2.6, M13) pour
//     les suivants de son expédition ;
//   - PV et états : ceux-là, et le joueur qui contrôle le suivant ;
//   - voir : le MJ tout ; le joueur qui le contrôle, sa fiche ; les inscrits de la sortie (tous les membres pour un
//     suivant du groupe), selon le réglage du MJ (fiche, état seul, caché) ; chacun ses propres demandes de paiement.
// Argent : le coût n'est débité d'une fiche qu'avec l'accord de son joueur. Le MJ DEMANDE un paiement (au personnage
// payeur, ou aux inscrits à parts égales) ; le joueur paie lui-même (action « money » du moteur, en son nom : historique,
// annulation) ou refuse. La caisse de la guilde est notée, aucune fiche ne change.
// Moral (règle maison, éteinte par défaut) : les événements PROPOSENT une baisse ou une hausse, le test est tiré par le
// serveur et seulement montré ; la fuite ou le refus d'avancer ne sont écrits que par le MJ.
import { randomInt } from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, leadsExpedition, roleIn } from '../lib/perms.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import * as entries from './entries.js';
import * as characters from './characters.js';
import { getRef } from './homebrew.js';
import { notifyUser } from './notifications.js';
import { creatureStats, cleanStats, creatureHpOp, nextCreatureName } from '../../shared/creatures.js';
import { cpToCoins, formatCoins } from '../../shared/loot.js';
import {
  FOLLOWER_ROLES, FOLLOWER_STATUS, FOLLOWER_SHOW, FOLLOWER_LIMITS, ROLE_DEFAULTS, ROLE_NAMES, MORALE_EVENTS, DUE_REASONS,
  followerRules, wagePresets, wageFor, followerCarry, cleanShare, cleanPayer, normalizeFollower, contractCp, paidCp,
  pendingCp, owedCp, splitAmong, coinsFor, settleLine, moraleBand, moraleAfter, moraleTest, moraleTestSuggested,
  canFight, followerName, followerHpState,
} from '../../shared/followers.js';

const rowOf = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};
const langOf = (actor) => (actor?.user?.lang === 'en' ? 'en' : 'fr');
const L = (actor, fr, en) => (langOf(actor) === 'en' ? en : fr);
const userName = (ctx, id) => (id ? ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?' : null);
const charRow = (ctx, cid, id) => (id ? ctx.db.prepare('SELECT id, name, owner_id, status FROM characters WHERE id = ? AND campaign_id = ?').get(String(id), cid) || null : null);
const signupsOf = (d) => (Array.isArray(d?.signups) ? d.signups.filter((s) => s && s.userId) : []);
const money = (cp) => ({ fr: formatCoins(cpToCoins(cp), 'fr'), en: formatCoins(cpToCoins(cp), 'en') });
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Le module « Suivants et mercenaires » est-il allumé ? (403 module_off sinon) */
const guard = (ctx, actor) => assertModule(ctx, actor, 'suivants');
/** Le MJ de la campagne, ou le MJ invité de cette expédition (2.6, M13), mène ses suivants. */
const leads = (actor, expId) => !!actor?.isGm || (!!expId && leadsExpedition(actor, expId));

/**
 * Identifiant d'expédition reçu : texte non vide, sinon aucune expédition (absent, null, vide) ; une valeur d'un autre
 * type est refusée (Forge QA4 : un tableau vide devenait « » et cassait la clé étrangère, erreur 500).
 */
function expIdOf(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw notFound('Expédition introuvable.');
  return v;
}
/** Expédition lisible par l'acteur (module des expéditions allumé), sinon 404. */
function expRow(ctx, actor, id) {
  assertModule(ctx, actor, 'expeditions');
  const row = rowOf(ctx, id);
  if (!row || row.type !== 'expedition' || row.deleted_at || row.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, row)) throw notFound('Expédition introuvable.');
  return row;
}
/** Suivant de la campagne (non supprimé), sinon 404 ; ce qu'en voit l'acteur est décidé par levelOf. */
function followerRow(ctx, actor, id) {
  guard(ctx, actor);
  const row = rowOf(ctx, id);
  if (!row || row.type !== 'follower' || row.deleted_at || row.campaign_id !== actor.campaignId) throw notFound('Suivant introuvable.');
  return row;
}
const followerOf = (row, settings) => normalizeFollower(parseJson(row.data), settings);

/**
 * Ce que l'acteur voit d'un suivant : 'manage' (MJ, MJ de la sortie), 'ctrl' (le joueur qui le contrôle), 'full' ou
 * 'status' (réglage du MJ, pour les inscrits de la sortie ou tous les membres pour un suivant du groupe), ou null.
 * Le joueur dont le personnage paie le voit au moins en « état ».
 */
function levelOf(ctx, actor, row, f, cache = new Map()) {
  if (leads(actor, row.parent_id)) return 'manage';
  if (f.ctrl && f.ctrl === actor.userId) return 'ctrl';
  const pays = f.payer.kind === 'char' && charRow(ctx, row.campaign_id, f.payer.charId)?.owner_id === actor.userId;
  if (f.show === 'hidden') return pays ? 'status' : null;
  if (row.parent_id) {
    if (!cache.has(row.parent_id)) cache.set(row.parent_id, rowOf(ctx, row.parent_id) || null);
    const exp = cache.get(row.parent_id);
    const d = exp && !exp.deleted_at ? parseJson(exp.data) : null;
    const inIt = !!d && (exp.owner_id === actor.userId || signupsOf(d).some((s) => s.userId === actor.userId));
    if (!inIt && !pays) return null;
  }
  return f.show;
}

/** Une demande de paiement telle qu'on la montre (noms du personnage et du joueur). */
function dueView(ctx, cid, d) {
  return { id: d.id, cp: d.cp, reason: d.reason, status: d.status, days: d.days ?? null, at: d.at, answeredAt: d.answeredAt || null, guild: !!d.guild,
    charId: d.charId, charName: d.charId ? charRow(ctx, cid, d.charId)?.name || '?' : null, userId: d.userId, userName: userName(ctx, d.userId) };
}
/** Payeur tel qu'on le montre (nom du personnage). */
function payerView(ctx, cid, p) {
  return p.kind === 'char' ? { kind: 'char', charId: p.charId, name: charRow(ctx, cid, p.charId)?.name || '?' } : { kind: p.kind };
}

/** Vue d'un suivant pour un acteur et un niveau (levelOf). */
function view(ctx, actor, row, f, level, o = {}) {
  const lg = langOf(actor);
  const cid = row.campaign_id;
  const exp = row.parent_id ? (o.cache?.get(row.parent_id) ?? rowOf(ctx, row.parent_id)) : null;
  const out = {
    id: row.id, name: followerName(row.title, f, lg), role: f.role, status: f.status, show: f.show,
    expeditionId: row.parent_id || null, expedition: exp && !exp.deleted_at ? { id: exp.id, title: exp.title, status: parseJson(exp.data).status || 'proposed' } : null,
    ctrl: f.ctrl, ctrlName: userName(ctx, f.ctrl), mine: !!f.ctrl && f.ctrl === actor.userId,
    manage: level === 'manage', canAct: level === 'manage' || level === 'ctrl',
    hpState: followerHpState(f), conditions: [...f.cr.conditions], active: f.cr.active !== false, size: f.cr.stats?.sz || 'Medium',
    hiredAt: f.hiredAt, days: f.days, wage: { ...f.wage }, share: { ...f.share }, payer: payerView(ctx, cid, f.payer),
    contractCp: contractCp(f), paidCp: paidCp(f), pendingCp: pendingCp(f), owedCp: owedCp(f),
    carry: followerCarry(f), light: ROLE_DEFAULTS[f.role]?.light || null,
    endedAt: f.endedAt || null, endReason: f.endReason || null, balks: !!f.morale?.balks,
    version: row.version, updatedAt: row.updated_at,
  };
  if (level !== 'status') out.cr = { ref: f.cr.ref, hp: { ...f.cr.hp }, ac: f.cr.ac, stats: f.cr.stats };
  if (level === 'manage' || level === 'ctrl') out.notes = f.cr.notes || '';
  if (level === 'manage') {
    out.dues = f.dues.map((d) => dueView(ctx, cid, d));
    out.shares = f.shares;
    out.past = f.past;
    out.carrySet = f.carry;
    const rules = followerRules(o.settings || settingsOf(ctx, cid));
    if (rules.morale && f.morale) {
      const m = f.morale;
      out.morale = { value: m.value, band: moraleBand(m.value), hints: m.hints, test: m.test || null, balks: !!m.balks, log: m.log.slice(-6), suggested: moraleTestSuggested(m) };
    }
  } else {
    out.dues = f.dues.filter((d) => d.userId === actor.userId).map((d) => dueView(ctx, cid, d));
    out.past = f.past.map((p) => ({ title: p.title, status: p.status, at: p.at }));
  }
  return out;
}

/**
 * Écrit la data d'un suivant (révision, version suivante) et prévient ceux qui le voient ; renvoie la ligne à jour.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} row
 * @param {any} f
 * @param {{ title?: string, parentId?: string }} [options]
 */
function writeRow(ctx, actor, row, f, { title, parentId } = {}) {
  const t = now();
  const data = normalizeFollower(f, settingsOf(ctx, row.campaign_id));
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('DELETE FROM entry_revisions WHERE entry_id = ? AND id NOT IN (SELECT id FROM entry_revisions WHERE entry_id = ? ORDER BY id DESC LIMIT 50)').run(row.id, row.id);
  ctx.db.prepare('UPDATE entries SET data = ?, title = ?, parent_id = ?, version = version + 1, updated_at = ? WHERE id = ?')
    .run(toJson(data), title ?? row.title, parentId === undefined ? row.parent_id : parentId, t, row.id);
  const after = rowOf(ctx, row.id);
  entries.notify(ctx, after, 'updated', row);
  publish(ctx, after, 'updated', data);
  return after;
}
/**
 * Temps réel : « followers » (sans contenu) à ceux qui voient ce suivant ou lui doivent une réponse ; le combat en cours
 * qui le compte est relu aussi (PV, états).
 */
function publish(ctx, row, action, f = null) {
  if (!ctx.hub || !row) return;
  const ff = f || followerOf(row, settingsOf(ctx, row.campaign_id));
  ctx.hub.publish(row.campaign_id, { kind: 'followers', id: row.id, action }, (a) => {
    try { return !!levelOf(ctx, a, row, ff) || ff.dues.some((d) => d.userId === a.userId); } catch { return false; }
  });
  const fight = ctx.db.prepare("SELECT id, state FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(row.campaign_id);
  if (fight && (parseJson(fight.state, {}).order || []).some((c) => c?.follower?.id === row.id)) ctx.hub.publish(row.campaign_id, { kind: 'combat', id: fight.id, action: 'updated' });
}
/** Proposition de moral (règle maison) : ajoutée si le moral est tenu et qu'il n'y en a pas déjà une du même genre. */
function hint(f, settings, k) {
  if (!followerRules(settings).morale || !f.morale || !hasOwn(MORALE_EVENTS, k)) return false;
  if (f.morale.hints.some((h) => h.k === k)) return false;
  f.morale.hints.push({ id: newId(8), k, d: MORALE_EVENTS[k], at: now() });
  f.morale.hints = f.morale.hints.slice(-FOLLOWER_LIMITS.hints);
  return true;
}

// ------------------------------------------------------------ blocs de stats
/** Bloc d'une référence de la campagne (version de règles ou contenu maison « hb-… ») : { ref, stats } ou null. */
function blockOfRef(ctx, actor, id) {
  const ref = getRef(ctx, { ...actor, isGm: true }, 'monstre', String(id));
  if (!ref?.item) return null;
  const rid = String(ref.homebrew?.id || ref.item.id || id);
  return { ref: rid, stats: creatureStats(ref.item, rid) };
}
/** Bloc proposé pour un rôle : le premier de ROLE_DEFAULTS présent dans la version de règles de la campagne. */
function roleBlock(ctx, actor, role) {
  for (const id of (ROLE_DEFAULTS[role] || ROLE_DEFAULTS.other).refs) { const b = blockOfRef(ctx, actor, id); if (b) return b; }
  return null;
}
/** Bloc minimal (maison) quand la version de règles n'en propose aucun : CA 10, 4 PV, caractéristiques à 10. */
const BASIC = () => cleanStats({ n: 'Hireling', fr: 'Suivant', sz: 'Medium', ty: 'humanoid', ac: 10, hp: 4, ab: [10, 10, 10, 10, 10, 10], cr: 0 });
/** Blocs proposés par rôle pour le formulaire d'engagement : { rôle: { ref, n, fr } | null }. */
function roleDefaults(ctx, actor) {
  const out = {};
  for (const role of FOLLOWER_ROLES) { const b = roleBlock(ctx, actor, role); out[role] = b ? { ref: b.ref, n: b.stats.n, fr: b.stats.fr } : null; }
  return out;
}

// ------------------------------------------------------------ lecture
/**
 * Suivants que l'acteur voit : { items, dues (ses demandes en attente), rules, wages, canHire, defaults? }.
 * q : { expedition } (ceux d'une sortie) | { group: true } (ceux du groupe) | rien (tous).
 */
export function list(ctx, actor, q = {}) {
  guard(ctx, actor);
  const settings = settingsOf(ctx, actor.campaignId);
  let rows = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL ORDER BY created_at, rowid").all(actor.campaignId);
  const expId = q.expedition ? String(q.expedition) : null;
  if (expId) rows = rows.filter((r) => r.parent_id === expId);
  else if (q.group) rows = rows.filter((r) => !r.parent_id);
  const cache = new Map();
  const items = [], dues = [];
  const lg = langOf(actor);
  for (const r of rows) {
    const f = followerOf(r, settings);
    const lvl = levelOf(ctx, actor, r, f, cache);
    if (lvl) items.push(view(ctx, actor, r, f, lvl, { cache, settings }));
    for (const d of f.dues) if (d.userId === actor.userId && d.status === 'pending') dues.push({ ...dueView(ctx, actor.campaignId, d), followerId: r.id, follower: followerName(r.title, f, lg) });
  }
  const canHire = expId ? leads(actor, expId) : !!actor.isGm || (Array.isArray(actor.expGm) && actor.expGm.length > 0);
  const out = { items, dues, rules: followerRules(settings), wages: wagePresets(settings), canHire, leads: actor.isGm ? 'all' : actor.expGm || [] };
  if (canHire && q.defaults) out.defaults = roleDefaults(ctx, actor);
  return out;
}
/** Un suivant tel que l'acteur le voit (404 s'il ne le voit pas). */
export function get(ctx, actor, id) {
  const row = followerRow(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const lvl = levelOf(ctx, actor, row, f);
  if (!lvl) throw notFound('Suivant introuvable.');
  return view(ctx, actor, row, f, lvl, { settings });
}
/** Le suivant, mené par l'acteur (MJ ou MJ de la sortie), sinon 403. */
function managed(ctx, actor, id) {
  const row = followerRow(ctx, actor, id);
  if (!leads(actor, row.parent_id)) throw forbidden('Seul le MJ mène les suivants.');
  return row;
}

// ------------------------------------------------------------ engagement
/** Joueur de la campagne à qui confier un suivant (null : le MJ le garde). */
function ctrlOf(ctx, actor, v) {
  if (v === undefined || v === null || v === '') return null;
  const id = String(v);
  if (roleIn(ctx, id, actor.campaignId) !== 'player') throw bad('Choisis un joueur de la campagne.');
  return id;
}
/** Payeur vérifié : un personnage de la campagne, le groupe ou la caisse de la guilde. */
function payerOf(ctx, actor, v) {
  if (v === undefined || v === null) return { kind: 'party' };
  if (typeof v !== 'object' || !['char', 'party', 'guild'].includes(v.kind)) throw bad('Payeur invalide : un personnage, le groupe ou la caisse de la guilde.');
  if (v.kind === 'char' && !charRow(ctx, actor.campaignId, v.charId)) throw bad('Personnage introuvable.');
  return cleanPayer(v);
}
/** Salaire : celui proposé pour le rôle, ou celui réglé par le MJ (src « gm »). */
function wageOf(role, settings, v) {
  const d = wageFor(role, settings);
  if (v === undefined || v === null || typeof v !== 'object') return d;
  const kind = v.kind === 'skilled' || v.kind === 'untrained' ? v.kind : d.kind;
  const base = wageFor(kind === 'skilled' ? 'guard' : 'porter', settings);
  if (v.cp === undefined || v.cp === null || v.cp === '') return { ...base, kind };
  const cp = int(v.cp, { min: 0, max: FOLLOWER_LIMITS.wageCp, name: 'salaire' });
  return cp === base.cp ? { ...base, kind } : { cp, kind, src: 'gm' };
}
const daysOf = (v, def) => (v === undefined || v === null || v === '' ? def : int(v, { min: 1, max: FOLLOWER_LIMITS.days, name: 'durée' }));
const carryOfInput = (v) => (v === undefined ? undefined : v === null || v === '' ? null : int(v, { min: 0, max: FOLLOWER_LIMITS.carry, name: 'charge' }));
function shareOf(v) {
  if (v === undefined || v === null) return { kind: 'none' };
  if (typeof v !== 'object') throw bad('Part du butin invalide.');
  if (v.kind === 'fixed') int(v.cp, { min: 0, max: FOLLOWER_LIMITS.cp, name: 'part' });
  if (v.kind === 'parts' && !(Number(v.parts) >= 0 && Number(v.parts) <= FOLLOWER_LIMITS.parts)) throw bad('Part du butin invalide.');
  return cleanShare(v);
}
/** Créateur de l'entrée : un MJ invité de la sortie avec le rôle « invité » écrit ici comme un joueur (2.6, M13). */
const creator = (actor, expId) => (actor.role === 'guest' && leadsExpedition(actor, expId) ? { ...actor, role: 'player' } : actor);

/**
 * Engager : { expeditionId?, role, ref?, name?, count? (1 à 10, mêmes conditions), wage?: { cp, kind }, days, share?,
 * payer?, ctrl?, show?, carry?, notes?, advance? (demande tout de suite le prix du contrat au payeur) }.
 * Le bloc vient de la référence de la campagne (ref, ou celui proposé pour le rôle), jamais du client.
 */
export function hire(ctx, actor, b = {}) {
  guard(ctx, actor);
  const expId = expIdOf(b.expeditionId);
  let exp = null;
  if (expId) {
    exp = expRow(ctx, actor, expId);
    if (parseJson(exp.data).status === 'cancelled') throw bad('Cette expédition est annulée.');
  }
  if (!leads(actor, expId)) throw forbidden('Seul le MJ engage des suivants.');
  const settings = settingsOf(ctx, actor.campaignId);
  const role = oneOf(b.role ?? 'other', FOLLOWER_ROLES, { name: 'rôle' });
  const count = b.count === undefined || b.count === null || b.count === '' ? 1 : int(b.count, { min: 1, max: 10, name: 'nombre' });
  const have = ctx.db.prepare("SELECT COUNT(*) AS n FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL").get(actor.campaignId).n;
  if (have + count > FOLLOWER_LIMITS.perCampaign) throw conflict('Trop de suivants dans cette campagne (200 au plus) : retire les anciens.');
  let block;
  if (b.ref !== undefined && b.ref !== null && b.ref !== '') {
    block = blockOfRef(ctx, actor, b.ref);
    if (!block) throw notFound('Créature introuvable dans la référence de la campagne.');
  } else block = roleBlock(ctx, actor, role) || { ref: null, stats: BASIC() };
  const lg = langOf(actor);
  // nom par défaut : le rôle (« Porteur 2 »), ou le nom du bloc s'il a été choisi (ou pour « autre »)
  const roleName = !hasOwn(b, 'ref') || b.ref === null || b.ref === '' ? ROLE_NAMES[role]?.[lg] : null;
  const base = str(b.name ?? '', { name: 'nom', max: FOLLOWER_LIMITS.name }) || roleName || (lg === 'en' ? block.stats.n : block.stats.fr || block.stats.n) || (lg === 'en' ? 'Hireling' : 'Suivant');
  const data0 = {
    role, wage: wageOf(role, settings, b.wage), days: daysOf(b.days, 1), hiredAt: now(), share: shareOf(b.share), payer: payerOf(ctx, actor, b.payer),
    status: 'hired', show: b.show === undefined ? 'full' : oneOf(b.show, FOLLOWER_SHOW, { name: 'visibilité' }), ctrl: ctrlOf(ctx, actor, b.ctrl),
    carry: carryOfInput(b.carry) ?? null, dues: [],
    cr: { name: '', ref: block.ref, stats: block.stats, hp: { max: block.stats.hp, current: block.stats.hp, temp: 0 }, ac: block.stats.ac, notes: str(b.notes ?? '', { name: 'note', max: FOLLOWER_LIMITS.notes }) },
  };
  const taken = ctx.db.prepare("SELECT title FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL").all(actor.campaignId).map((r) => r.title);
  const made = [];
  for (let i = 0; i < count; i++) {
    const title = count === 1 && b.name ? base : nextCreatureName(base, taken) || base;
    taken.push(title);
    const e = entries.create(ctx, creator(actor, expId), { type: 'follower', title, body: '', visibility: 'gm', parentId: expId, data: normalizeFollower(data0, settings) }, { trusted: true });
    let row = rowOf(ctx, e.id);
    publish(ctx, row, 'created');
    if (b.advance === true && contractCp(data0) > 0) row = askPay(ctx, actor, row, contractCp(data0), 'advance', data0.days);
    made.push(row);
  }
  if (data0.ctrl && data0.ctrl !== actor.userId) {
    notifyUser(ctx, data0.ctrl, actor.campaignId, 'follower', { action: 'entrusted', by: actor.user?.displayName || '', name: made.map((r) => r.title).join(', ').slice(0, 160), followerId: made[0].id, expeditionId: expId });
  }
  return { items: made.map((r) => view(ctx, actor, r, followerOf(r, settings), 'manage', { settings })) };
}

/**
 * Régler un suivant : { name?, show?, ctrl?, days?, wage?, share?, payer?, carry?, notes?, ac?, hpMax?, status?,
 * endReason? }. Le MJ ou le MJ de la sortie.
 */
export function update(ctx, actor, id, b = {}) {
  const row = managed(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const before = { ctrl: f.ctrl, status: f.status };
  let title;
  if (b.name !== undefined) title = str(b.name, { name: 'nom', min: 1, max: FOLLOWER_LIMITS.name });
  if (b.show !== undefined) f.show = oneOf(b.show, FOLLOWER_SHOW, { name: 'visibilité' });
  if (b.ctrl !== undefined) f.ctrl = ctrlOf(ctx, actor, b.ctrl);
  if (b.days !== undefined) f.days = daysOf(b.days, f.days);
  if (b.wage !== undefined) f.wage = wageOf(f.role, settings, b.wage);
  if (b.share !== undefined) f.share = shareOf(b.share);
  if (b.payer !== undefined) f.payer = payerOf(ctx, actor, b.payer);
  if (b.carry !== undefined) f.carry = carryOfInput(b.carry);
  if (b.notes !== undefined) f.cr.notes = str(b.notes ?? '', { name: 'note', max: FOLLOWER_LIMITS.notes });
  if (b.ac !== undefined) f.cr.ac = int(b.ac, { min: 0, max: 40, name: 'CA' });
  if (b.hpMax !== undefined) { const max = int(b.hpMax, { min: 1, max: 9999, name: 'PV max' }); f.cr.hp = { ...f.cr.hp, max, current: Math.min(f.cr.hp.current, max) }; }
  if (b.status !== undefined) {
    const st = oneOf(b.status, FOLLOWER_STATUS, { name: 'statut' });
    if (st !== f.status) {
      f.status = st;
      if (st === 'hired') { delete f.endedAt; delete f.endReason; } else {
        f.endedAt = now();
        f.endReason = st === 'dead' ? 'died' : st === 'dismissed' ? 'dismissed' : st === 'left' ? (['fled', 'balked', 'unpaid'].includes(b.endReason) ? b.endReason : 'fled') : 'contract';
      }
    }
  }
  const after = writeRow(ctx, actor, row, f, { title });
  if (f.ctrl && f.ctrl !== before.ctrl && f.ctrl !== actor.userId) notifyUser(ctx, f.ctrl, actor.campaignId, 'follower', { action: 'entrusted', by: actor.user?.displayName || '', name: after.title, followerId: row.id, expeditionId: row.parent_id || null });
  return view(ctx, actor, after, followerOf(after, settings), 'manage', { settings });
}

/** Retirer un suivant (corbeille) : le MJ ou le MJ de la sortie. Ses demandes en attente tombent avec lui. */
export function remove(ctx, actor, id) {
  const row = managed(ctx, actor, id);
  const t = now();
  ctx.db.prepare('UPDATE entries SET deleted_at = ?, deleted_by = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(t, actor.userId, t, row.id);
  const f = followerOf(row, settingsOf(ctx, actor.campaignId));
  entries.notify(ctx, { ...row, deleted_at: t }, 'deleted', row);
  publish(ctx, row, 'deleted', f);
  return { ok: true };
}

// ------------------------------------------------------------ fiche en jeu (PV, états)
/**
 * Changements de la fiche, en place : { hp: { op: damage|heal|temp|set, amount } } | { damage (négatif : soins) } |
 * { hpCurrent, hpMax } | { ac } | { conditions: [...] } | { active }. Une blessure qui le laisse en sang ou à terre
 * PROPOSE une baisse du moral (règle maison). Renvoie le résumé du changement de PV.
 */
function applyAct(f, b, settings) {
  const st0 = followerHpState(f);
  let res = null;
  if (b.hp && typeof b.hp === 'object') {
    const op = oneOf(b.hp.op, ['damage', 'heal', 'temp', 'set'], { name: 'action' });
    res = creatureHpOp(f.cr, op, int(b.hp.amount ?? 0, { min: 0, max: 9999, name: 'PV' }));
  }
  if (b.damage !== undefined) {
    const n = int(b.damage, { min: -9999, max: 9999, name: 'dégâts' });
    if (n) res = creatureHpOp(f.cr, n > 0 ? 'damage' : 'heal', Math.abs(n));
  }
  if (b.hpMax !== undefined) { const max = int(b.hpMax, { min: 1, max: 9999, name: 'PV max' }); f.cr.hp = { ...f.cr.hp, max, current: Math.min(f.cr.hp.current, max) }; }
  if (b.hpCurrent !== undefined) res = creatureHpOp(f.cr, 'set', int(b.hpCurrent, { min: 0, max: 9999, name: 'PV' }));
  if (b.ac !== undefined) f.cr.ac = int(b.ac, { min: 0, max: 40, name: 'CA' });
  if (b.conditions !== undefined) {
    if (!Array.isArray(b.conditions)) throw bad('Liste invalide.');
    f.cr.conditions = b.conditions.slice(0, 15).map((x) => str(String(x ?? ''), { max: 40 })).filter(Boolean);
  }
  if (b.active !== undefined) f.cr.active = b.active !== false;
  const st1 = followerHpState(f);
  const worse = ['bloodied', 'down'];
  if (worse.includes(st1) && !worse.includes(st0)) hint(f, settings, 'hurt');
  return res;
}
/** PV et états d'un suivant : le MJ, le MJ de la sortie ou le joueur qui le contrôle. */
export function act(ctx, actor, id, b = {}) {
  const row = followerRow(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const lvl = levelOf(ctx, actor, row, f);
  if (!lvl) throw notFound('Suivant introuvable.');
  if (lvl !== 'manage' && lvl !== 'ctrl') throw forbidden('Seuls le MJ et le joueur qui le contrôle changent ce suivant.');
  if (actor.role === 'guest' && lvl !== 'manage') throw forbidden('Un invité ne modifie rien.');
  const res = applyAct(f, b || {}, settings);
  const after = writeRow(ctx, actor, row, f);
  return { follower: view(ctx, actor, after, followerOf(after, settings), lvl, { settings }), hp: res };
}

// ------------------------------------------------------------ combat (services/combat.js)
/**
 * Combattant allié tiré d'un suivant : { id, kind: 'ally', follower: { id }, ownerId (le joueur qui le contrôle, sinon
 * personne : le meneur) }. L'inscrivent le MJ, le MJ de la sortie, le joueur qui le contrôle.
 */
export function combatant(ctx, actor, id, o = {}) {
  const row = followerRow(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const lvl = levelOf(ctx, actor, row, f);
  if (!lvl) throw notFound('Suivant introuvable.');
  if (lvl !== 'manage' && lvl !== 'ctrl') throw forbidden('Seuls le MJ et le joueur qui le contrôle l’inscrivent au combat.');
  if (!canFight(f)) throw bad('Ce suivant ne peut pas combattre (hors de service ou à 0 PV).');
  const name = str(o.name ?? '', { name: 'nom', max: 80 }) || followerName(row.title, f, langOf(actor));
  const init = o.init === undefined || o.init === null || o.init === '' ? null : int(o.init, { min: -20, max: 60, name: 'initiative' });
  return { id: newId(8), kind: 'ally', addedBy: actor.userId, name: name.slice(0, 80), init, conditions: [], follower: { id: row.id }, ownerId: f.ctrl || null };
}
/** Ce qu'un lecteur du combat voit d'un suivant (PV, CA, états selon son niveau ; null s'il ne le voit pas). */
export function combatView(ctx, actor, c, settings = null) {
  const row = rowOf(ctx, c?.follower?.id);
  if (!row || row.deleted_at || row.type !== 'follower' || row.campaign_id !== actor.campaignId) return { follower: { id: c?.follower?.id || null, gone: true }, conditions: [], canEdit: !!actor.isGm };
  const s = settings || settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, s);
  const lvl = levelOf(ctx, actor, row, f);
  const out = { follower: { id: row.id, role: f.role, gone: !canFight(f) && f.status !== 'hired', light: ROLE_DEFAULTS[f.role]?.light || null }, canEdit: lvl === 'manage' || lvl === 'ctrl', conditions: [] };
  if (lvl && lvl !== 'status') { out.hp = { ...f.cr.hp }; out.ac = f.cr.ac; out.size = f.cr.stats?.sz || null; }
  if (lvl) { out.hpState = followerHpState(f); out.conditions = [...f.cr.conditions]; }
  return out;
}
/** Le suivant est-il hors de combat (retiré, plus en service, absent, à 0 PV) ? Son tour est sauté. */
export function outOfFight(ctx, campaignId, id) {
  const row = rowOf(ctx, id);
  if (!row || row.deleted_at || row.type !== 'follower' || row.campaign_id !== campaignId) return true;
  return !canFight(followerOf(row, settingsOf(ctx, campaignId)));
}
/** Bloc figé d'un suivant (résistances et sauvegardes des dégâts de zone), ou null. */
export function blockOf(ctx, campaignId, id) {
  const row = rowOf(ctx, id);
  if (!row || row.deleted_at || row.type !== 'follower' || row.campaign_id !== campaignId) return null;
  return followerOf(row, settingsOf(ctx, campaignId)).cr.stats || null;
}
/**
 * Gestes du combat sur un suivant (dégâts, PV, CA, états), écrits sur SA fiche. trusted : dégâts d'une zone appliquée
 * par le meneur du combat (déjà vérifié par services/combat.js).
 */
export function fromCombat(ctx, actor, id, args = {}, { trusted = false } = {}) {
  const row = followerRow(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  if (!trusted) {
    const lvl = levelOf(ctx, actor, row, f);
    if (lvl !== 'manage' && lvl !== 'ctrl') throw new AppError(403, 'follower_ctrl_only', 'Seuls le MJ et le joueur qui contrôle ce suivant le modifient.');
  }
  const b = {};
  if (args.damage !== undefined) b.damage = args.damage;
  if (args.hp !== undefined && args.hp && typeof args.hp === 'object') {
    if (args.hp.max !== undefined) b.hpMax = args.hp.max;
    if (args.hp.current !== undefined) b.hpCurrent = args.hp.current;
  }
  if (args.ac !== undefined) b.ac = args.ac;
  if (Array.isArray(args.conditions)) b.conditions = args.conditions;
  applyAct(f, b, settings);
  writeRow(ctx, actor, row, f);
}

// ------------------------------------------------------------ paiements (avec l'accord du payeur)
/** Personnages qui paient « le groupe » : les inscrits de la sortie, sinon le personnage actif de chaque joueur. */
function partyChars(ctx, row) {
  if (row.parent_id) {
    const exp = rowOf(ctx, row.parent_id);
    const d = exp ? parseJson(exp.data) : {};
    return signupsOf(d).filter((s) => s.characterId).map((s) => charRow(ctx, row.campaign_id, s.characterId)).filter(Boolean).map((c) => ({ charId: c.id, userId: c.owner_id }));
  }
  const rows = ctx.db.prepare(`SELECT c.id, c.owner_id FROM characters c JOIN memberships m ON m.campaign_id = c.campaign_id AND m.user_id = c.owner_id
    WHERE c.campaign_id = ? AND c.status = 'active' AND m.role = 'player' ORDER BY c.updated_at DESC`).all(row.campaign_id);
  const seen = new Set();
  return rows.filter((c) => (seen.has(c.owner_id) ? false : seen.add(c.owner_id))).map((c) => ({ charId: c.id, userId: c.owner_id }));
}
/** Demandes de paiement pour une somme, selon le payeur du suivant (la caisse de la guilde : notée payée). */
function duesFor(ctx, actor, row, f, cp, reason, days) {
  const base = { reason, status: 'pending', at: now(), by: actor.userId, ...(days ? { days } : {}) };
  if (f.payer.kind === 'guild') return [{ ...base, id: newId(8), cp, guild: true, charId: null, userId: null, status: 'paid', answeredAt: now() }];
  let who;
  if (f.payer.kind === 'char') {
    const c = charRow(ctx, row.campaign_id, f.payer.charId);
    who = c ? [{ charId: c.id, userId: c.owner_id, cp }] : [];
  } else who = splitAmong(cp, partyChars(ctx, row));
  if (!who.length) throw bad('Personne à qui demander ce paiement : inscris des personnages à l’expédition ou choisis un payeur.');
  return who.map((w) => ({ ...base, id: newId(8), cp: w.cp, charId: w.charId, userId: w.userId }));
}
/** Pose les demandes (écrit le suivant) et prévient chaque joueur qui doit répondre ; renvoie la ligne à jour. */
function askPay(ctx, actor, row, cp, reason, days) {
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const fresh = duesFor(ctx, actor, row, f, cp, reason, days);
  const pending = f.dues.filter((d) => d.status === 'pending');
  if (pending.length + fresh.length > FOLLOWER_LIMITS.dues) throw conflict('Trop de demandes de paiement en attente pour ce suivant.');
  // les demandes réglées les plus anciennes laissent la place (celles en attente restent toutes)
  const room = FOLLOWER_LIMITS.dues - pending.length - fresh.length;
  const done = f.dues.filter((d) => d.status !== 'pending');
  f.dues = [...(room > 0 ? done.slice(-room) : []), ...pending, ...fresh];
  const after = writeRow(ctx, actor, row, f);
  const name = after.title;
  for (const d of fresh) {
    if (!d.userId || d.userId === actor.userId) continue;
    const ch = charRow(ctx, row.campaign_id, d.charId);
    notifyUser(ctx, d.userId, actor.campaignId, 'follower', { action: 'pay', by: actor.user?.displayName || '', name, amount: money(d.cp), char: ch?.name || '', followerId: row.id, dueId: d.id });
  }
  return after;
}
/**
 * Demander un paiement : { days? (salaire × jours, par défaut la durée prévue) | cp? (somme), reason? }. Le MJ ou le MJ
 * de la sortie. Rien n'est débité ici : chaque joueur payeur accepte (et paie de sa fiche) ou refuse.
 */
export function requestPay(ctx, actor, id, b = {}) {
  const row = managed(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const reason = b.reason === undefined ? 'wage' : oneOf(b.reason, DUE_REASONS, { name: 'motif' });
  let cp, days = null;
  if (b.cp !== undefined && b.cp !== null && b.cp !== '') cp = int(b.cp, { min: 1, max: FOLLOWER_LIMITS.cp, name: 'valeur' });
  else { days = daysOf(b.days, f.days); cp = f.wage.cp * days; }
  if (!cp) throw bad('Rien à payer : le salaire de ce suivant est nul.');
  const after = askPay(ctx, actor, row, cp, reason, days);
  return view(ctx, actor, after, followerOf(after, settings), 'manage', { settings });
}
/**
 * Réponse du joueur à une demande : { accept, characterId? }. Accepter : il paie lui-même, de sa fiche (action
 * « money » du moteur en son nom : historique, annulation) ; refuser : noté, et le moral (règle maison) PROPOSE une baisse.
 */
export async function answerDue(ctx, actor, id, dueId, b = {}) {
  let row = followerRow(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  let f = followerOf(row, settings);
  const due = f.dues.find((d) => d.id === String(dueId || ''));
  if (!due || due.guild) throw notFound('Demande de paiement introuvable.');
  if (due.userId !== actor.userId) throw forbidden('Seul le joueur à qui elle est adressée répond à cette demande.');
  if (due.status !== 'pending') throw conflict('Cette demande de paiement est déjà réglée.');
  const accept = b.accept === true || b.accept === 'true' || b.accept === 1;
  const name = followerName(row.title, f, langOf(actor));
  let charId = due.charId;
  if (accept) {
    const ch = charRow(ctx, actor.campaignId, b.characterId || due.charId);
    if (!ch || ch.owner_id !== actor.userId) throw bad('Choisis un de tes personnages.');
    charId = ch.id;
    const { amount, unit } = coinsFor(due.cp);
    await characters.applyAction(ctx, actor, ch.id, 'money', { amount: -amount, unit, reason: L(actor, `salaire de ${name}`, `${name}’s wages`) });
    // relu après l'écriture de la fiche (la demande a pu être annulée entre-temps : la somme revient alors au joueur)
    row = rowOf(ctx, row.id);
    f = followerOf(row, settings);
    const cur = f.dues.find((d) => d.id === due.id);
    if (!row || row.deleted_at || !cur || cur.status !== 'pending') {
      await characters.applyAction(ctx, actor, ch.id, 'money', { amount, unit, reason: L(actor, `salaire de ${name} rendu`, `${name}’s wages returned`) });
      throw conflict('Cette demande de paiement est déjà réglée.');
    }
  }
  const cur = f.dues.find((d) => d.id === due.id);
  cur.status = accept ? 'paid' : 'refused';
  cur.answeredAt = now();
  if (accept) cur.charId = charId; else hint(f, settings, 'unpaid');
  const after = writeRow(ctx, actor, row, f);
  if (cur.by && cur.by !== actor.userId) notifyUser(ctx, cur.by, actor.campaignId, 'follower', { action: accept ? 'paid' : 'refused', by: actor.user?.displayName || '', name: after.title, amount: money(cur.cp), followerId: row.id });
  const lvl = levelOf(ctx, actor, after, followerOf(after, settings)) || 'status';
  return view(ctx, actor, after, followerOf(after, settings), lvl, { settings });
}
/** Annuler une demande encore en attente : le MJ ou le MJ de la sortie. */
export function cancelDue(ctx, actor, id, dueId) {
  const row = managed(ctx, actor, id);
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  const d = f.dues.find((x) => x.id === String(dueId || ''));
  if (!d) throw notFound('Demande de paiement introuvable.');
  if (d.status !== 'pending') throw conflict('Cette demande de paiement est déjà réglée.');
  d.status = 'cancelled'; d.answeredAt = now();
  const after = writeRow(ctx, actor, row, f);
  return view(ctx, actor, after, followerOf(after, settings), 'manage', { settings });
}

// ------------------------------------------------------------ fin de sortie
/** Suivants à solder : ceux de la sortie pas encore soldés pour elle, ou ceux du groupe encore engagés. */
function toSettle(ctx, actor, expId, settings) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL ORDER BY created_at, rowid").all(actor.campaignId)
    .filter((r) => (expId ? r.parent_id === expId : !r.parent_id))
    .map((r) => ({ row: r, f: followerOf(r, settings) }))
    .filter(({ f }) => (expId ? !f.past.some((p) => p.expId === expId) : f.status === 'hired'));
}
/** Soirées d'une sortie (celle de la clôture et celles lancées pour elle). */
function sessionsOf(ctx, cid, exp) {
  if (!exp) return new Set();
  const ids = new Set();
  const d = parseJson(exp.data);
  if (d.sessionId) ids.add(String(d.sessionId));
  for (const s of ctx.db.prepare("SELECT id FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.expeditionId') = ?").all(cid, exp.id)) ids.add(s.id);
  return ids;
}
/** Butins où noter la part des suivants : ceux des soirées de la sortie d'abord, puis les autres pas encore partagés. */
function lootCandidates(ctx, actor, exp) {
  const sess = sessionsOf(ctx, actor.campaignId, exp);
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'loot' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60").all(actor.campaignId)
    .filter((l) => canReadEntry(ctx, actor, l))
    .map((l) => { const d = parseJson(l.data); return { row: l, d, linked: sess.has(l.session_id) || sess.has(String(d.sessionId || '')) }; })
    .filter((x) => x.linked || !x.d.settled)
    .sort((a, b) => Number(b.linked) - Number(a.linked))
    .slice(0, 12);
}
/**
 * Feuille de solde proposée à la fin d'une sortie : { expedition, lines: [{ id, name, role, status, days, wageCp, share,
 * payer, owedCp }], loots: [{ id, title, linked, settled, followers }] }. { expedition } absent : les suivants du groupe.
 */
export function settlement(ctx, actor, q = {}) {
  guard(ctx, actor);
  const expId = q.expedition ? String(q.expedition) : null;
  const exp = expId ? expRow(ctx, actor, expId) : null;
  if (!leads(actor, expId)) throw forbidden('Seul le MJ solde les suivants.');
  const settings = settingsOf(ctx, actor.campaignId);
  const lg = langOf(actor);
  const lines = toSettle(ctx, actor, expId, settings).map(({ row, f }) => ({
    ...settleLine(row.id, f), name: followerName(row.title, f, lg), role: f.role, status: f.status, wage: f.wage.cp, payer: payerView(ctx, actor.campaignId, f.payer),
    paidCp: paidCp(f), pendingCp: pendingCp(f),
  }));
  const loots = lootCandidates(ctx, actor, exp).map(({ row, d, linked }) => ({ id: row.id, title: row.title, linked, settled: !!d.settled, followers: Array.isArray(d.followers) ? d.followers : [] }));
  return { expedition: exp ? { id: exp.id, title: exp.title, status: parseJson(exp.data).status || 'proposed' } : null, lines, loots };
}
/** Ligne de la part d'un suivant sur un butin (shared/loot.js split). */
const lootLine = (id, name, share) => (share.kind === 'fixed' ? { id, name, kind: 'fixed', cp: share.cp } : { id, name, kind: 'parts', parts: share.parts });
/**
 * Solder : { expedition?, lootId?, lines: [{ id, days, pay (défaut oui), status: 'ended'|'dead'|'left' }] }. Pour chaque
 * suivant : ce qui reste dû pour les jours servis est DEMANDÉ aux payeurs, sa part est notée sur le butin choisi (le
 * partage la retire avant les parts des personnages), son contrat prend fin (ou sa mort, son départ sont notés), la
 * sortie va dans son passé. Réengager reste possible (rehire).
 */
export function settle(ctx, actor, b = {}) {
  guard(ctx, actor);
  const expId = b.expedition ? String(b.expedition) : null;
  const exp = expId ? expRow(ctx, actor, expId) : null;
  if (!leads(actor, expId)) throw forbidden('Seul le MJ solde les suivants.');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 60) throw bad('Liste invalide.');
  const settings = settingsOf(ctx, actor.campaignId);
  const lg = langOf(actor);
  const cands = new Map(toSettle(ctx, actor, expId, settings).map((x) => [x.row.id, x]));
  let loot = null;
  if (b.lootId) {
    loot = rowOf(ctx, b.lootId);
    if (!loot || loot.type !== 'loot' || loot.deleted_at || loot.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, loot)) throw notFound('Butin introuvable.');
    if (parseJson(loot.data).settled) throw conflict('Ce butin est déjà partagé : rouvre-le d’abord.');
  }
  const t = now();
  const lootLines = [];
  const out = [];
  // revue serveur (2.10) : chaque ligne est vérifiée avant la première écriture, et le solde s'écrit d'un bloc (une
  // ligne fausse ou un suivant cité deux fois ne laisse plus un solde à moitié fait)
  const seen = new Set();
  const lines = b.lines.map((line) => {
    const c = cands.get(String(line?.id || ''));
    if (!c) throw notFound('Suivant introuvable.');
    if (seen.has(c.row.id)) throw bad('Liste invalide.');
    seen.add(c.row.id);
    const days = int(line.days ?? c.f.days, { min: 0, max: FOLLOWER_LIMITS.days, name: 'durée' });
    if (line.status !== undefined) oneOf(line.status, ['ended', 'dead', 'left'], { name: 'statut' });
    return { line, c, days };
  });
  ctx.db.transaction(() => {
    for (const { line, c, days } of lines) {
      let { row } = c;
      const owed = owedCp(c.f, days);
      if (line.pay !== false && owed > 0) row = askPay(ctx, actor, row, owed, 'settle', days);
      const f = followerOf(row, settings);
      const name = followerName(row.title, f, lg);
      if (loot && f.share.kind !== 'none') {
        lootLines.push(lootLine(row.id, name, f.share));
        f.shares.push({ lootId: loot.id, title: loot.title, ...f.share, at: t });
        hint(f, settings, 'share');
      }
      const want = line.status === undefined ? null : oneOf(line.status, ['ended', 'dead', 'left'], { name: 'statut' });
      if (want === 'dead' || (f.status === 'dead' && !want)) { f.status = 'dead'; f.endReason = 'died'; }
      else if (want === 'left' || (f.status === 'left' && !want)) { f.status = 'left'; f.endReason = f.endReason && f.endReason !== 'contract' ? f.endReason : 'fled'; }
      else if (f.status === 'hired' || want === 'ended') { f.status = 'ended'; f.endReason = 'contract'; }
      f.endedAt = f.endedAt || t;
      f.past.push({ expId, title: exp?.title || '', days, at: t, status: f.status });
      row = writeRow(ctx, actor, row, f);
      out.push({ id: row.id, name, status: f.status, days, askedCp: line.pay !== false ? owed : 0 });
    }
    if (loot && lootLines.length) {
      const d = parseJson(loot.data);
      const keep = (Array.isArray(d.followers) ? d.followers : []).filter((x) => !lootLines.some((y) => y.id === x?.id));
      const data = { ...d, followers: [...keep, ...lootLines].slice(0, FOLLOWER_LIMITS.shares) };
      ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(loot.id, actor.userId, loot.title, loot.body, loot.data, loot.visibility, null, t);
      ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, loot.id);
      entries.notify(ctx, rowOf(ctx, loot.id), 'updated');
    }
  })();
  return { lines: out, lootId: loot?.id || null };
}
/**
 * Réengager un suivant dont le contrat a pris fin, renvoyé ou parti (jamais un mort) : { expeditionId?, days?, wage?,
 * share?, payer? }. Le MJ, ou le MJ de la sortie qui mène aussi la nouvelle.
 */
export function rehire(ctx, actor, id, b = {}) {
  const row = followerRow(ctx, actor, id);
  const expId = expIdOf(b.expeditionId);
  if (expId) { const exp = expRow(ctx, actor, expId); if (parseJson(exp.data).status === 'cancelled') throw bad('Cette expédition est annulée.'); }
  if (!actor.isGm && !(leads(actor, expId) && leads(actor, row.parent_id))) throw forbidden('Seul le MJ engage des suivants.');
  const settings = settingsOf(ctx, actor.campaignId);
  const f = followerOf(row, settings);
  if (f.status === 'dead') throw bad('Un suivant mort ne se réengage pas.');
  if (f.status === 'hired' && row.parent_id === expId) throw conflict('Ce suivant est déjà engagé.');
  f.status = 'hired'; delete f.endedAt; delete f.endReason;
  f.hiredAt = now();
  f.days = daysOf(b.days, f.days);
  if (b.wage !== undefined) f.wage = wageOf(f.role, settings, b.wage);
  if (b.share !== undefined) f.share = shareOf(b.share);
  if (b.payer !== undefined) f.payer = payerOf(ctx, actor, b.payer);
  if (f.morale) { f.morale.hints = []; delete f.morale.test; delete f.morale.balks; }
  const after = writeRow(ctx, actor, row, f, { parentId: expId });
  return view(ctx, actor, after, followerOf(after, settings), 'manage', { settings });
}

// ------------------------------------------------------------ moral (règle maison, réglage du MJ)
function moraleOn(ctx, actor) {
  const settings = settingsOf(ctx, actor.campaignId);
  if (!followerRules(settings).morale) throw conflict('Le moral des suivants est une règle maison éteinte : le MJ l’allume dans les réglages des suivants.');
  return settings;
}
/**
 * Moral d'un suivant : { op: 'apply' (une proposition, hint), 'dismiss' (l'écarter), 'event' (k : le MJ constate un
 * événement, appliqué), 'adjust' (d), 'test' (2d6 tirés ici, seulement montrés), 'resolve' (outcome : hold | flee |
 * balk, décidé par le MJ après un test) }.
 */
export function morale(ctx, actor, id, b = {}) {
  const row = managed(ctx, actor, id);
  const settings = moraleOn(ctx, actor);
  const f = followerOf(row, settings);
  const m = f.morale;
  const op = oneOf(b.op, ['apply', 'dismiss', 'event', 'adjust', 'test', 'resolve'], { name: 'action' });
  const t = now();
  const log = (k, d) => { m.log.push({ at: t, k, d, v: m.value }); m.log = m.log.slice(-FOLLOWER_LIMITS.log); };
  if (op === 'apply' || op === 'dismiss') {
    const h = m.hints.find((x) => x.id === String(b.hint || ''));
    if (!h) throw notFound('Proposition introuvable.');
    m.hints = m.hints.filter((x) => x !== h);
    if (op === 'apply') { m.value = moraleAfter(m.value, h.d); log(h.k, h.d); }
  } else if (op === 'event') {
    const k = oneOf(b.k, Object.keys(MORALE_EVENTS), { name: 'type' });
    m.value = moraleAfter(m.value, MORALE_EVENTS[k]); log(k, MORALE_EVENTS[k]);
    m.hints = m.hints.filter((x) => x.k !== k);
  } else if (op === 'adjust') {
    const d = int(b.d, { min: -10, max: 10, name: 'valeur' });
    m.value = moraleAfter(m.value, d); log('custom', d);
  } else if (op === 'test') {
    m.test = { ...moraleTest(m.value, (n) => randomInt(1, n + 1)), at: t };
    log('test', 0);
  } else {
    const outcome = oneOf(b.outcome, ['hold', 'flee', 'balk'], { name: 'action' });
    delete m.test;
    m.hints = m.hints.filter((x) => !['hurt', 'leaderDown', 'unpaid'].includes(x.k));
    if (outcome === 'hold') { delete m.balks; log('hold', 0); } else if (outcome === 'balk') { m.balks = true; log('balk', 0); } else {
      f.status = 'left'; f.endReason = 'fled'; f.endedAt = t; log('flee', 0);
    }
  }
  const after = writeRow(ctx, actor, row, f);
  return view(ctx, actor, after, followerOf(after, settings), 'manage', { settings });
}
/**
 * Un événement pour toute la troupe d'une sortie (ou du groupe) : { expedition?, k } — PROPOSÉ à chaque suivant en
 * service (le MJ l'applique ou l'écarte suivant par suivant). Renvoie le nombre de propositions posées.
 */
export function moraleAll(ctx, actor, b = {}) {
  guard(ctx, actor);
  const expId = b.expedition ? String(b.expedition) : null;
  if (expId) expRow(ctx, actor, expId);
  if (!leads(actor, expId)) throw forbidden('Seul le MJ mène les suivants.');
  const settings = moraleOn(ctx, actor);
  const k = oneOf(b.k, Object.keys(MORALE_EVENTS), { name: 'type' });
  let n = 0;
  for (const r of ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL").all(actor.campaignId)) {
    if (expId ? r.parent_id !== expId : r.parent_id) continue;
    const f = followerOf(r, settings);
    if (f.status !== 'hired' || !hint(f, settings, k)) continue;
    writeRow(ctx, actor, r, f);
    n++;
  }
  return { proposed: n };
}

// ------------------------------------------------------------ préparatifs et compte rendu
/**
 * Pour la liste « Préparer l'expédition » (services/packing.js) : porteurs (capacité de charge ajoutée à celle du
 * groupe), porte-torches et guides en service que l'acteur voit. null si le module est éteint.
 */
export function packingSummary(ctx, actor, exp) {
  if (!moduleOn(ctx, actor.campaignId, 'suivants')) return null;
  const settings = settingsOf(ctx, actor.campaignId);
  const lg = langOf(actor);
  const cache = new Map();
  const list = [];
  for (const r of ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL AND parent_id = ? ORDER BY created_at").all(actor.campaignId, exp.id)) {
    const f = followerOf(r, settings);
    if (f.status !== 'hired' || !levelOf(ctx, actor, r, f, cache)) continue;
    list.push({ id: r.id, name: followerName(r.title, f, lg), role: f.role, carry: followerCarry(f) });
  }
  const R = characters.rulesSync?.();
  let party = null;
  if (R?.derive) {
    let capacity = 0, weight = 0, n = 0;
    for (const s of signupsOf(parseJson(exp.data)).filter((x) => x.characterId)) {
      const c = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ? AND campaign_id = ?').get(s.characterId, actor.campaignId);
      if (!c) continue;
      try { const k = R.derive(parseJson(c.sheet)).carry; capacity += Number(k?.capacity) || 0; weight += Number(k?.weight) || 0; n++; } catch { /* fiche illisible */ }
    }
    if (n) party = { capacity: Math.round(capacity), weight: Math.round(weight) };
  }
  return { list, carry: list.reduce((t, x) => t + x.carry, 0), torches: list.filter((x) => x.role === 'torch').length, guides: list.filter((x) => x.role === 'guide').length, party };
}
/**
 * Pour la matière du compte rendu (services/marches.js, publié au GROUPE) : les suivants de la sortie que le MJ ne
 * cache pas, avec leur sort (fin de contrat, mort, départ). Rien si le module est éteint.
 */
export function reportLines(ctx, actor, expId) {
  if (!moduleOn(ctx, actor.campaignId, 'suivants')) return [];
  const settings = settingsOf(ctx, actor.campaignId);
  const lg = langOf(actor);
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'follower' AND deleted_at IS NULL AND parent_id = ? ORDER BY created_at").all(actor.campaignId, expId)
    .map((r) => ({ r, f: followerOf(r, settings) }))
    .filter(({ f }) => f.show !== 'hidden')
    .map(({ r, f }) => ({ id: r.id, name: followerName(r.title, f, lg), role: f.role, status: f.status, endReason: f.endReason || null }));
}
