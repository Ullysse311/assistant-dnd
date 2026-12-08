// Combat partagé, notifications, push
import * as combat from '../services/combat.js';
import * as notifications from '../services/notifications.js';
import * as sessions from '../services/sessions.js';
import * as achievements from '../services/achievements.js';
import * as rollrequests from '../services/rollrequests.js';
import * as prestige from '../services/prestige.js';
import * as tableaubord from '../services/tableaubord.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/combat', user, actor, (req, res) => res.json({ current: combat.current(ctx, req.actor) }));
  router.get('/campaigns/:cid/combats', user, actor, (req, res) => res.json({ items: combat.list(ctx, req.actor, req.query) }));
  router.post('/campaigns/:cid/combats', user, actor, (req, res) => res.status(201).json(combat.start(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/combats/:id', user, actor, (req, res) => res.json(combat.get(ctx, req.actor, req.params.id)));
  // asynchrone : les états d'un personnage joueur passent par le moteur de règles (Express 5 transmet les rejets)
  router.post('/campaigns/:cid/combats/:id/ops', user, actor, async (req, res) => res.json(await combat.op(ctx, req.actor, req.params.id, req.body?.action, req.body?.args || {}, { ifVersion: req.get('if-match') ?? req.body?.ifVersion })));

  // soirée de jeu
  router.get('/campaigns/:cid/sessions/live', user, actor, (req, res) => res.json({ items: sessions.live(ctx, req.actor) }));
  router.post('/campaigns/:cid/sessions', user, actor, (req, res) => res.status(201).json(sessions.start(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/sessions/:id/join', user, actor, (req, res) => res.json(sessions.join(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/sessions/:id/leave', user, actor, (req, res) => res.json(sessions.leave(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/sessions/:id/feed', user, actor, (req, res) => res.json({ items: sessions.feed(ctx, req.actor, req.params.id) }));
  router.post('/campaigns/:cid/sessions/:id/feed', user, actor, (req, res) => res.status(201).json(sessions.post(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/sessions/:id/end', user, actor, (req, res) => res.json(sessions.end(ctx, req.actor, req.params.id, req.body || {})));
  // geste du MJ : pause et reprise de la soirée (2.0)
  router.post('/campaigns/:cid/sessions/:id/pause', user, actor, (req, res) => res.json(sessions.pause(ctx, req.actor, req.params.id, { on: req.body?.on !== false })));
  // bilan de la soirée (combats, dégâts subis visibles, butins de la session, documents révélés) pour le résumé sans IA
  router.get('/campaigns/:cid/sessions/:id/digest', user, actor, (req, res) => res.json(sessions.digest(ctx, req.actor, req.params.id, { audience: req.query.audience === 'group' ? 'group' : undefined })));

  // « Demander un jet » (2.3) : le MJ demande, chacun voit ce qui le concerne ; la réponse passe par POST …/dice (requestId)
  router.get('/campaigns/:cid/roll-requests', user, actor, (req, res) => res.json({ items: rollrequests.list(ctx, req.actor) }));
  router.post('/campaigns/:cid/roll-requests', user, actor, (req, res) => res.status(201).json(rollrequests.create(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/roll-requests/:id/close', user, actor, (req, res) => res.json(rollrequests.close(ctx, req.actor, req.params.id)));

  router.get('/campaigns/:cid/achievements', user, actor, (req, res) => res.json({ items: achievements.compute(ctx, req.actor, { lang: req.query.lang }) }));
  router.get('/campaigns/:cid/pantheon', user, actor, (req, res) => res.json({ items: achievements.pantheon(ctx, req.actor) }));
  // 3.1 (VP39) : cosmétiques gagnés en jouant (jamais achetés) : ce que la campagne a débloqué, vitrine, titres maison du MJ
  router.get('/campaigns/:cid/prestige', user, actor, (req, res) => res.json(prestige.etat(ctx, req.actor, { lang: req.query.lang })));
  router.put('/campaigns/:cid/characters/:id/vitrine', user, actor, (req, res) => res.json(prestige.setVitrine(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/prestige/titles', user, actor, (req, res) => res.status(201).json(prestige.createTitle(ctx, req.actor, req.body || {})));
  router.put('/campaigns/:cid/prestige/titles/:id', user, actor, (req, res) => res.json(prestige.updateTitle(ctx, req.actor, req.params.id, req.body || {})));
  // 3.1 (JO7) : tableau de bord personnel (mes jets, secrets compris ; l'historique de mes personnages)
  router.get('/campaigns/:cid/me/stats', user, actor, (req, res) => res.json(tableaubord.mesStats(ctx, req.actor, { days: req.query.days, character: req.query.character })));

  // revue serveur (2.10) : « ?campaign=a&campaign=b » donne une liste, que SQLite refusait (erreur 500)
  router.get('/notifications', user, (req, res) => {
    const campaignId = typeof req.query.campaign === 'string' ? req.query.campaign : undefined;
    res.json({ items: notifications.list(ctx, req.user.id, { campaignId, unread: req.query.unread === '1', limit: req.query.limit }), unread: notifications.unreadCount(ctx, req.user.id, campaignId) });
  });
  router.post('/notifications/read', user, (req, res) => res.json(notifications.markRead(ctx, req.user.id, req.body?.ids === 'all' ? 'all' : req.body?.ids)));
  // 3.0 (lot 3, UX5) : annuler « marquer lue » (glisser une notification) : ses propres notifications seulement
  router.post('/notifications/unread', user, (req, res) => res.json(notifications.markUnread(ctx, req.user.id, req.body?.ids)));
  router.post('/push/subscribe', user, (req, res) => res.json(notifications.subscribe(ctx, req.user.id, req.body)));
  router.post('/push/unsubscribe', user, (req, res) => res.json(notifications.unsubscribe(ctx, req.user.id, req.body?.endpoint)));
}
