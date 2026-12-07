// Message à tous (2.7, A7) : un bandeau court posé par l'administrateur pour tout le serveur (« coupure ce soir à
// 23 h ») ou par un MJ pour sa seule campagne. Niveau info ou alerte, date de fin facultative (30 jours au plus).
// Un seul message actif par portée : en poser un nouveau retire l'ancien. Le texte est une donnée (échappé à
// l'affichage, jamais interprété). Temps réel : un avis sans donnée ({ kind: 'announcement' }) à toutes les connexions
// (message du serveur) ou à celles de la campagne ; le client relit GET /api/announcements. Chacun peut fermer un
// bandeau chez lui (préférence du compte) ; un nouveau message (nouvel identifiant) revient. Gestes de
// l'administrateur au journal d'administration.
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { logAdmin } from '../lib/audit.js';

export const LEVELS = ['info', 'warn'];
export const TEXT_MAX = 280;
export const MAX_DAYS = 30;

const ACTIVE = '(a.removed_at IS NULL AND (a.ends_at IS NULL OR a.ends_at > @now))';
function shape(r) {
  return { id: r.id, scope: r.campaign_id ? 'campaign' : 'all', campaignId: r.campaign_id || null, level: r.level, text: r.text, endsAt: r.ends_at || null, createdAt: r.created_at, byName: r.byName || null };
}
const SELECT = 'SELECT a.*, u.display_name AS byName FROM announcements a LEFT JOIN users u ON u.id = a.created_by';

/**
 * Messages actifs pour ce compte : celui du serveur, et celui de la campagne demandée s'il en est membre (pas pour une
 * campagne archivée : son MJ ne pourrait plus le retirer).
 */
export function activeFor(ctx, user, campaignId = null) {
  const p = { now: now() };
  const out = ctx.db.prepare(`${SELECT} WHERE a.campaign_id IS NULL AND ${ACTIVE} ORDER BY a.created_at DESC LIMIT 1`).all(p).map(shape);
  if (campaignId && ctx.db.prepare('SELECT 1 FROM memberships m JOIN campaigns c ON c.id = m.campaign_id WHERE m.campaign_id = ? AND m.user_id = ? AND c.archived_at IS NULL').get(String(campaignId), user.id)) {
    out.push(...ctx.db.prepare(`${SELECT} WHERE a.campaign_id = @cid AND ${ACTIVE} ORDER BY a.created_at DESC LIMIT 1`).all({ ...p, cid: String(campaignId) }).map(shape));
  }
  return out;
}

/**
 * Texte, niveau et date de fin vérifiés (texte sur une ligne, 280 caractères au plus).
 * @param {{ text?: string, level?: string, endsAt?: string }} [options]
 */
export function checkAnnouncement({ text, level, endsAt } = {}, nowMs = Date.now()) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw bad('Écris le message.');
  if (t.length > TEXT_MAX) throw bad(`Message trop long : ${TEXT_MAX} caractères au plus.`);
  const lv = level == null || level === '' ? 'info' : String(level);
  if (!LEVELS.includes(lv)) throw bad('Valeur invalide pour « niveau ».');
  let end = null;
  if (endsAt != null && endsAt !== '') {
    const ms = Date.parse(String(endsAt));
    if (!Number.isFinite(ms)) throw bad('Date de fin invalide.');
    if (ms <= nowMs) throw bad('La date de fin est déjà passée.');
    if (ms > nowMs + MAX_DAYS * 864e5) throw bad(`Date de fin : ${MAX_DAYS} jours au plus.`);
    end = new Date(ms).toISOString();
  }
  return { text: t, level: lv, endsAt: end };
}

function notify(ctx, campaignId) {
  try {
    if (campaignId) ctx.hub?.publish(campaignId, { kind: 'announcement' });
    else ctx.hub?.publishAll({ kind: 'announcement' }, () => true);
  } catch (e) { ctx.log?.warn?.('message à tous', e?.message); }
}

/**
 * Pose un message (remplace le message actif de la même portée). campaignId null : tout le serveur (administrateur,
 * vérifié par la route et ici) ; sinon la campagne (MJ, vérifié par la route : actor.isGm).
 */
export function post(ctx, user, { campaignId = null, ...input } = {}) {
  if (!campaignId && !user?.isAdmin) throw forbidden('Réservé à l’administrateur.');
  const a = checkAnnouncement(input);
  const id = newId();
  const t = now();
  ctx.db.transaction(() => {
    if (campaignId) ctx.db.prepare('UPDATE announcements SET removed_at = ?, removed_by = ? WHERE campaign_id = ? AND removed_at IS NULL').run(t, user.id, campaignId);
    else ctx.db.prepare('UPDATE announcements SET removed_at = ?, removed_by = ? WHERE campaign_id IS NULL AND removed_at IS NULL').run(t, user.id);
    ctx.db.prepare('INSERT INTO announcements (id, campaign_id, level, text, ends_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, campaignId || null, a.level, a.text, a.endsAt, user.id, t);
  })();
  if (!campaignId) logAdmin(ctx, user.id, 'announcement_posted', { detail: { text: a.text.slice(0, 120), level: a.level, endsAt: a.endsAt } });
  notify(ctx, campaignId);
  return shape({ ...ctx.db.prepare('SELECT * FROM announcements WHERE id = ?').get(id), byName: user.displayName || null });
}

/** Retire un message (de cette portée : un MJ ne retire pas le message du serveur, ni celui d'une autre campagne). */
export function remove(ctx, user, id, { campaignId = null } = {}) {
  const r = ctx.db.prepare('SELECT * FROM announcements WHERE id = ?').get(String(id || ''));
  if (!r || (r.campaign_id || null) !== (campaignId || null)) throw notFound('Message introuvable.');
  if (!campaignId && !user?.isAdmin) throw forbidden('Réservé à l’administrateur.');
  if (r.removed_at) return { ok: true, unchanged: true };
  ctx.db.prepare('UPDATE announcements SET removed_at = ?, removed_by = ? WHERE id = ?').run(now(), user.id, r.id);
  if (!campaignId) logAdmin(ctx, user.id, 'announcement_removed', { detail: { text: String(r.text).slice(0, 120) } });
  notify(ctx, campaignId);
  return { ok: true };
}
