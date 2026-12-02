// Notifications : en base (cloche), en temps réel (SSE au seul destinataire) et en push (si configuré et accepté)
import { newId, now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { bad } from '../lib/errors.js';

let webpush = null;
async function pushLib(ctx) {
  if (!ctx.config.vapidPublic || !ctx.config.vapidPrivate) return null;
  if (!webpush) {
    const m = await import('web-push');
    webpush = m.default?.setVapidDetails ? m.default : m;
    webpush.setVapidDetails(ctx.config.vapidSubject, ctx.config.vapidPublic, ctx.config.vapidPrivate);
  }
  return webpush;
}

const TEXT = {
  fr: {
    your_turn: (p) => ({ title: 'À toi de jouer !', body: `${p.name} — round ${p.round}` }),
    revealed: (p) => ({ title: 'Révélation du MJ', body: p.title || 'Nouvelle information' }),
    gm_answer: (p) => ({ title: 'Réponse du MJ', body: p.title || '' }),
    comment: (p) => ({ title: `${p.by} a commenté`, body: p.title || '' }),
    mention: (p) => ({ title: `${p.by} t'a mentionné`, body: p.title || '' }),
    expedition: (p) => ({ title: 'Expédition', body: p.title || '' }),
    session: (p) => ({ title: p.action === 'started' ? 'La session commence' : 'Session', body: p.title || '' }),
  },
  en: {
    your_turn: (p) => ({ title: 'Your turn!', body: `${p.name} — round ${p.round}` }),
    revealed: (p) => ({ title: 'GM reveal', body: p.title || 'New information' }),
    gm_answer: (p) => ({ title: 'The GM answered', body: p.title || '' }),
    comment: (p) => ({ title: `${p.by} commented`, body: p.title || '' }),
    mention: (p) => ({ title: `${p.by} mentioned you`, body: p.title || '' }),
    expedition: (p) => ({ title: 'Expedition', body: p.title || '' }),
    session: (p) => ({ title: p.action === 'started' ? 'The session is starting' : 'Session', body: p.title || '' }),
  },
};
/** Titre et texte d'une notification dans la langue du destinataire (aussi utilisé par le client). */
export function render(kind, payload, lang = 'fr') {
  const T = TEXT[lang === 'en' ? 'en' : 'fr'];
  return (T[kind] || (() => ({ title: 'Grimoire', body: '' })))(payload || {});
}

/** Notifie un utilisateur. store=false : seulement temps réel + push (ex. « c'est ton tour »). */
export function notifyUser(ctx, userId, campaignId, kind, payload = {}, { push = true, store = true } = {}) {
  const id = newId();
  const t = now();
  if (store) ctx.db.prepare('INSERT INTO notifications (id, user_id, campaign_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, userId, campaignId, kind, JSON.stringify(payload), t);
  ctx.hub?.publish(campaignId, { kind: 'notification', id, action: 'created', notification: { id, kind, payload, createdAt: t } }, (a) => a.userId === userId);
  if (push) sendPush(ctx, userId, kind, payload, campaignId).catch((e) => ctx.log.warn('push', e?.message));
  return id;
}
/** Notifie tous les membres d'une campagne sauf exclus, avec filtre facultatif. */
export function notifyMembers(ctx, campaignId, kind, payload, { except = [], filter = () => true, push = true } = {}) {
  const members = ctx.db.prepare('SELECT user_id, role FROM memberships WHERE campaign_id = ?').all(campaignId);
  for (const m of members) if (!except.includes(m.user_id) && filter(m)) notifyUser(ctx, m.user_id, campaignId, kind, payload, { push });
}

async function sendPush(ctx, userId, kind, payload, campaignId) {
  const wp = await pushLib(ctx);
  if (!wp) return;
  const urow = ctx.db.prepare('SELECT prefs, lang FROM users WHERE id = ?').get(userId);
  const prefs = parseJson(urow?.prefs);
  if (prefs.push === false || (prefs.pushKinds && prefs.pushKinds[kind] === false)) return;
  const subs = ctx.db.prepare('SELECT endpoint, keys FROM push_subscriptions WHERE user_id = ?').all(userId);
  const msg = render(kind, payload, urow?.lang);
  const body = JSON.stringify({ ...msg, kind, campaignId, payload, url: `/#/c/${campaignId}` });
  for (const s of subs) {
    try { await wp.sendNotification({ endpoint: s.endpoint, keys: JSON.parse(s.keys) }, body, { TTL: 3600 }); } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(s.endpoint);
    }
  }
}

export function list(ctx, userId, { campaignId, unread = false, limit = 50 } = {}) {
  const where = ['user_id = ?']; const p = [userId];
  if (campaignId) { where.push('campaign_id = ?'); p.push(campaignId); }
  if (unread) where.push('read_at IS NULL');
  return ctx.db.prepare(`SELECT id, campaign_id AS campaignId, kind, payload, read_at AS readAt, created_at AS createdAt FROM notifications WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).all(...p, Math.min(200, Number(limit) || 50))
    .map((n) => ({ ...n, payload: parseJson(n.payload) }));
}
export function unreadCount(ctx, userId, campaignId) {
  return ctx.db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL AND (? IS NULL OR campaign_id = ?)').get(userId, campaignId || null, campaignId || null).n;
}
export function markRead(ctx, userId, ids) {
  const t = now();
  if (ids === 'all') ctx.db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(t, userId);
  else for (const id of [].concat(ids || [])) ctx.db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').run(t, String(id), userId);
  return { ok: true };
}
/** Services de notification des navigateurs (seules destinations autorisées : pas de requête vers une adresse arbitraire). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function isPushEndpoint(endpoint, extra = []) {
  let u; try { u = new URL(String(endpoint)); } catch { return false; }
  if (u.protocol !== 'https:' || u.port) return false;
  return PUSH_HOSTS.some((re) => re.test(u.hostname)) || extra.includes(u.hostname);
}
export function subscribe(ctx, userId, sub) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || String(sub.endpoint).length > 1000) throw bad('Abonnement push invalide.');
  if (!isPushEndpoint(sub.endpoint, ctx.config.pushHosts || [])) throw bad('Service de notifications non reconnu.');
  const existing = ctx.db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint = ?').get(sub.endpoint);
  if (existing && existing.user_id !== userId) {
    // un même appareil passé à un autre compte : l'ancien abonnement est retiré (jamais réattribué en silence)
    ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
  }
  ctx.db.prepare('INSERT INTO push_subscriptions (endpoint, user_id, keys, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET keys = excluded.keys').run(sub.endpoint, userId, JSON.stringify({ p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100) }), now());
  return { ok: true };
}
export function unsubscribe(ctx, userId, endpoint) {
  ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(String(endpoint || ''), userId);
  return { ok: true };
}
