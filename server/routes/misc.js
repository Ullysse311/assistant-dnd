// Recherche, dés, SRD, temps réel
import * as search from '../services/search.js';
import * as dice from '../services/dice.js';
import * as srd from '../services/srd.js';
import { notFound } from '../lib/errors.js';
import { oneOf } from '../lib/validate.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/search', user, actor, (req, res) => {
    const out = search.search(ctx, req.actor, req.query.q, { limit: req.query.limit, types: req.query.types });
    if (req.query.srd !== '0') out.srd = srd.search(ctx, req.query.q, { limit: 8 });
    res.json(out);
  });
  router.post('/campaigns/:cid/dice', user, actor, async (req, res) => res.status(201).json(await dice.roll(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/dice/stats', user, actor, (req, res) => res.json(dice.stats(ctx, req.actor, req.query)));
  router.get('/campaigns/:cid/dice', user, actor, (req, res) => res.json({ items: dice.recent(ctx, req.actor, { limit: req.query.limit ?? 30, mine: req.query.mine === '1' }) }));

  router.get('/srd/search', user, (req, res) => res.json({ items: srd.search(ctx, req.query.q || '', { kind: req.query.kind, limit: Number(req.query.limit) || 20 }) }));
  router.get('/srd/:kind/:id', user, (req, res) => {
    const kind = oneOf(req.params.kind, srd.KINDS, { name: 'type' });
    const rec = srd.get(ctx, kind, req.params.id);
    if (!rec) throw notFound('Fiche SRD introuvable.');
    res.json({ kind, item: rec, attribution: srd.ATTRIBUTION });
  });

  // Flux temps réel : chaque connexion ne reçoit que ce qu'elle peut lire
  router.get('/campaigns/:cid/events', user, actor, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ campaignId: req.actor.campaignId, role: req.actor.role })}\n\n`);
    const off = ctx.hub.add(req.actor, res);
    req.on('close', off);
  });
}
