// 3.2 (lot 8, AD7) : demandes d'accès des MJ (table access_requests, migration 026).
// Un compte qui veut héberger sa campagne sur ce serveur remplit une demande (nom de la campagne envisagée, nombre de
// joueurs, un mot). L'administrateur (ou un co-administrateur « campagnes », lib/roles-admin.js) l'accepte en un geste
// avec les quotas proposés (droit de créer des campagnes : services/quotas.js setGrant, dans la même transaction) ou la
// refuse avec un mot. Le demandeur est prévenu dans l'appli (notification hors campagne) et par courriel si les
// courriels sont réglés et son adresse vérifiée. Chaque geste va au journal d'administration.
import { newId, now, addSeconds } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf } from '../lib/validate.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson, toJson } from '../db/index.js';
import { setGrant, grantOf } from './quotas.js';
import { notifyUser } from './notifications.js';
import { queueMail, mailOn } from './mail.js';
import { renderMail } from './mailtexts.js';
import { GRANT_DEFAULTS, AI_PERIODS, QUOTA_LIMITS } from '../../shared/campagnes.js';

export const STATUTS = Object.freeze(['pending', 'accepted', 'refused', 'cancelled']);
/** Au plus 3 demandes par compte sur 30 jours (une refusée ne se renvoie pas en boucle). */
const MAX_PAR_MOIS = 3;

const shape = (r) => r && ({
  id: r.id, userId: r.user_id, campaignName: r.campaign_name, players: r.players ?? null, message: r.message || '', status: r.status,
  reply: r.reply || null, quotas: r.quotas ? parseJson(r.quotas, null) : null, decidedAt: r.decided_at || null, createdAt: r.created_at,
  ...(r.username !== undefined ? { username: r.username, displayName: r.display_name, emailVerified: !!(r.email && r.email_verified_at), decidedByName: r.decided_by_name || null } : {}),
});

/** Comptes à prévenir d'une nouvelle demande : administrateurs complets et co-administrateurs « campagnes » actifs. */
function deciders(ctx) {
  return ctx.db.prepare(`SELECT DISTINCT u.id FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id AND r.role = 'campagnes' AND r.campaign_id IS NULL
    WHERE u.disabled = 0 AND u.deleted_at IS NULL AND (u.is_admin = 1 OR r.user_id IS NOT NULL)`).all().map((r) => r.id);
}

/** Ce que voit le demandeur : sa dernière demande (ou null) et s'il peut en faire une. */
export function mine(ctx, user) {
  const last = ctx.db.prepare('SELECT * FROM access_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(user.id);
  const granted = !!user.isAdmin || !!grantOf(ctx, user.id);
  const recent = ctx.db.prepare('SELECT COUNT(*) n FROM access_requests WHERE user_id = ? AND created_at > ?').get(user.id, addSeconds(now(), -30 * 86400)).n;
  return { request: shape(last) || null, canAsk: !granted && last?.status !== 'pending' && recent < MAX_PAR_MOIS, granted };
}

/**
 * Nouvelle demande : { campaignName, players?, message? }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ campaignName?: any, players?: any, message?: any }} input
 */
export function submit(ctx, user, input = {}) {
  if (user.isAdmin || grantOf(ctx, user.id)) throw conflict('Tu peux déjà créer tes campagnes.', { code: 'already_granted' });
  const st = mine(ctx, user);
  if (st.request?.status === 'pending') throw conflict('Ta demande est déjà en attente.', { code: 'already_pending' });
  if (!st.canAsk) throw bad('Trop de demandes ce mois-ci : attends la réponse de l’administrateur.', 'too_many_requests');
  const campaignName = str(input.campaignName, { name: 'nom de la campagne', min: 1, max: 120 });
  const players = input.players === undefined || input.players === null || input.players === '' ? null : int(input.players, { name: 'joueurs', min: 1, max: 50 });
  const message = str(input.message ?? '', { name: 'message', max: 1000 });
  const id = newId();
  const t = now();
  try {
    ctx.db.prepare('INSERT INTO access_requests (id, user_id, campaign_name, players, message, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, user.id, campaignName, players, message, 'pending', t, t);
  } catch (e) {
    if (/UNIQUE/.test(String(e?.message))) throw conflict('Ta demande est déjà en attente.', { code: 'already_pending' });
    throw e;
  }
  logAdmin(ctx, user.id, 'access_requested', { targetUserId: user.id, detail: { targetName: user.displayName, targetUsername: user.username, campaignName, players } });
  for (const uid of deciders(ctx)) notifyUser(ctx, uid, null, 'access_request', { requestId: id, by: user.displayName || user.username, campaign: campaignName });
  return mine(ctx, user);
}

/** Le demandeur retire sa demande en attente. */
export function cancel(ctx, user, id) {
  const n = ctx.db.prepare("UPDATE access_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'").run(now(), String(id || ''), user.id).changes;
  if (!n) throw notFound('Demande introuvable ou déjà traitée.');
  logAdmin(ctx, user.id, 'access_cancelled', { targetUserId: user.id, detail: { targetName: user.displayName, targetUsername: user.username } });
  return mine(ctx, user);
}

/** Demandes pour l'administration : en attente d'abord, puis les 50 dernières traitées. */
export function list(ctx) {
  const sel = `SELECT r.*, u.username, u.display_name, u.email, u.email_verified_at, d.display_name AS decided_by_name FROM access_requests r JOIN users u ON u.id = r.user_id LEFT JOIN users d ON d.id = r.decided_by`;
  const pending = ctx.db.prepare(`${sel} WHERE r.status = 'pending' ORDER BY r.created_at`).all().map(shape);
  const done = ctx.db.prepare(`${sel} WHERE r.status <> 'pending' ORDER BY r.updated_at DESC LIMIT 50`).all().map(shape);
  return { pending, done, defaults: GRANT_DEFAULTS };
}

function pendingRow(ctx, id) {
  const r = ctx.db.prepare('SELECT r.*, u.username, u.display_name, u.email, u.email_verified_at, u.lang, u.disabled, u.deleted_at FROM access_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ?').get(String(id || ''));
  if (!r) throw notFound('Demande introuvable.');
  if (r.status !== 'pending') throw conflict('Cette demande a déjà été traitée.', { code: 'already_decided' });
  if (r.disabled || r.deleted_at) throw bad('Ce compte est bloqué ou supprimé.');
  return r;
}

/**
 * Prévient le demandeur : dans l'appli, et par courriel si possible (adresse vérifiée).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} r
 * @param {{ accepted: boolean, reply: string, max?: any }} o
 */
function tell(ctx, r, { accepted, reply, max }) {
  notifyUser(ctx, r.user_id, null, 'access_answer', { requestId: r.id, accepted, reply: reply || '', max: max || null, campaign: r.campaign_name });
  if (mailOn(ctx) && r.email && r.email_verified_at) {
    const lang = r.lang === 'en' ? 'en' : 'fr';
    const m = renderMail('access_answer', lang, { name: r.display_name, accepted, campaign: r.campaign_name, reply: reply || '', max: max || 1, url: `${ctx.config.baseUrl}/#/campaigns` }, { kind: 'asked' });
    queueMail(ctx, { to: r.email, ...m, kind: 'access_answer' });
  }
}

/**
 * Accepter en un geste : le droit de créer des campagnes est donné avec les quotas (valeurs proposées par défaut :
 * GRANT_DEFAULTS), puis le demandeur est prévenu.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} id
 * @param {{ maxCampaigns?: any, storageMb?: any, aiCalls?: any, aiPeriod?: any, reply?: any }} input
 */
export function accept(ctx, admin, id, input = {}) {
  const r = pendingRow(ctx, id);
  if (r.user_id === admin.id) throw forbidden('Tu ne réponds pas à ta propre demande.');
  const pick = (k) => (input[k] === undefined ? GRANT_DEFAULTS[k] : input[k]);
  const quotas = {
    maxCampaigns: int(pick('maxCampaigns'), { name: 'campagnes', min: 1, max: QUOTA_LIMITS.maxCampaigns }),
    storageMb: pick('storageMb') === null || pick('storageMb') === '' ? null : int(pick('storageMb'), { name: 'place', min: 0, max: QUOTA_LIMITS.storageMb }),
    aiCalls: pick('aiCalls') === null || pick('aiCalls') === '' ? null : int(pick('aiCalls'), { name: 'requêtes IA', min: 0, max: QUOTA_LIMITS.aiCalls }),
    aiPeriod: oneOf(pick('aiPeriod') || 'month', AI_PERIODS, { name: 'période' }),
  };
  const reply = str(input.reply ?? '', { name: 'mot', max: 500 });
  const t = now();
  ctx.db.transaction(() => {
    const n = ctx.db.prepare("UPDATE access_requests SET status = 'accepted', reply = ?, quotas = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
      .run(reply || null, toJson(quotas), admin.id, t, t, r.id).changes;
    if (!n) throw conflict('Cette demande a déjà été traitée.', { code: 'already_decided' });
    setGrant(ctx, admin, r.user_id, quotas);
  })();
  logAdmin(ctx, admin.id, 'access_accepted', { targetUserId: r.user_id, detail: { targetName: r.display_name, targetUsername: r.username, campaignName: r.campaign_name, ...quotas } });
  tell(ctx, r, { accepted: true, reply, max: quotas.maxCampaigns });
  return { ok: true, ...list(ctx) };
}

/** Refuser avec un mot (obligatoire : le demandeur sait pourquoi). */
export function refuse(ctx, admin, id, input = {}) {
  const r = pendingRow(ctx, id);
  if (r.user_id === admin.id) throw forbidden('Tu ne réponds pas à ta propre demande.');
  const reply = str(input.reply, { name: 'mot', min: 1, max: 500 });
  const t = now();
  const n = ctx.db.prepare("UPDATE access_requests SET status = 'refused', reply = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'").run(reply, admin.id, t, t, r.id).changes;
  if (!n) throw conflict('Cette demande a déjà été traitée.', { code: 'already_decided' });
  logAdmin(ctx, admin.id, 'access_refused', { targetUserId: r.user_id, detail: { targetName: r.display_name, targetUsername: r.username, campaignName: r.campaign_name } });
  tell(ctx, r, { accepted: false, reply });
  return { ok: true, ...list(ctx) };
}
