// Combat partagé, notifications, push
import * as combat from '../services/combat.js';
import * as notifications from '../services/notifications.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/combat', user, actor, (req, res) => res.json({ current: combat.current(ctx, req.actor) }));
  router.get('/campaigns/:cid/combats', user, actor, (req, res) => res.json({ items: combat.list(ctx, req.actor, req.query) }));
  router.post('/campaigns/:cid/combats', user, actor, (req, res) => res.status(201).json(combat.start(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/combats/:id', user, actor, (req, res) => res.json(combat.get(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/combats/:id/ops', user, actor, (req, res) => res.json(combat.op(ctx, req.actor, req.params.id, req.body?.action, req.body?.args || {}, { ifVersion: req.get('if-match') ?? req.body?.ifVersion })));

  router.get('/notifications', user, (req, res) => res.json({ items: notifications.list(ctx, req.user.id, { campaignId: req.query.campaign, unread: req.query.unread === '1', limit: req.query.limit }), unread: notifications.unreadCount(ctx, req.user.id, req.query.campaign) }));
  router.post('/notifications/read', user, (req, res) => res.json(notifications.markRead(ctx, req.user.id, req.body?.ids === 'all' ? 'all' : req.body?.ids)));
  router.post('/push/subscribe', user, (req, res) => res.json(notifications.subscribe(ctx, req.user.id, req.body)));
  router.post('/push/unsubscribe', user, (req, res) => res.json(notifications.unsubscribe(ctx, req.user.id, req.body?.endpoint)));
}
