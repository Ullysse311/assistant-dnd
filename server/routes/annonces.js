// Message à tous (2.7, A7) : bandeau de l'administrateur (tout le serveur) ou du MJ (sa campagne).
import * as ann from '../services/announcements.js';
import { needConfirm } from '../services/admin.js';
import { forbidden } from '../lib/errors.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // messages actifs pour ce compte : celui du serveur et, avec ?campaign=<id>, celui de cette campagne (s'il en est membre)
  router.get('/announcements', user, (req, res) => res.json({ items: ann.activeFor(ctx, req.user, req.query.campaign ? String(req.query.campaign) : null) }));
  // administrateur : tout le serveur (confirmé, journalisé)
  router.post('/admin/announcements', user, ctx.mw.admin, (req, res) => { needConfirm(req.body); res.status(201).json(ann.post(ctx, req.user, { ...req.body, campaignId: null })); });
  router.post('/admin/announcements/:id/remove', user, ctx.mw.admin, (req, res) => { needConfirm(req.body); res.json(ann.remove(ctx, req.user, req.params.id)); });
  // MJ : sa campagne seulement (refusé dans une campagne archivée par withActor)
  const gm = (req) => { if (!req.actor.isGm) throw forbidden('Réservé au MJ.'); };
  router.post('/campaigns/:cid/announcements', user, actor, (req, res) => { gm(req); res.status(201).json(ann.post(ctx, req.user, { ...req.body, campaignId: req.actor.campaignId })); });
  router.delete('/campaigns/:cid/announcements/:id', user, actor, (req, res) => { gm(req); res.json(ann.remove(ctx, req.user, req.params.id, { campaignId: req.actor.campaignId })); });
}
