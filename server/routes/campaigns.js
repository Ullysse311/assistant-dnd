// Campagnes, membres, invitations, préférences par campagne, activité
import * as campaigns from '../services/campaigns.js';
import { listActivity } from '../services/activity.js';
import { logAdmin } from '../lib/audit.js';
import * as layouts from '../services/layouts.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns', user, (req, res) => res.json({ items: campaigns.listCampaigns(ctx, req.user) }));
  router.post('/campaigns', user, (req, res) => {
    const c = campaigns.createCampaign(ctx, req.user, req.body || {});
    logAdmin(ctx, req.user.id, 'campaign_created', { targetUserId: req.user.id, campaignId: c.id, detail: { campaignName: c.name, targetName: req.user.displayName, targetUsername: req.user.username } });
    res.status(201).json(c);
  });
  router.get('/campaigns/:cid', user, actor, (req, res) => res.json(campaigns.getCampaign(ctx, req.user, req.params.cid)));
  router.patch('/campaigns/:cid', user, actor, (req, res) => res.json(campaigns.updateCampaign(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/members', user, actor, (req, res) => res.json({ items: campaigns.listMembers(ctx, req.params.cid) }));
  router.patch('/campaigns/:cid/members/:uid', user, actor, (req, res) => res.json({ items: campaigns.setMemberRole(ctx, req.actor, req.params.uid, req.body?.role) }));
  router.delete('/campaigns/:cid/members/:uid', user, actor, (req, res) => res.json(campaigns.removeMember(ctx, req.actor, req.params.uid)));
  router.get('/campaigns/:cid/invites', user, actor, (req, res) => res.json({ items: campaigns.listInvites(ctx, req.actor) }));
  router.post('/campaigns/:cid/invites', user, actor, (req, res) => res.status(201).json(campaigns.createInvite(ctx, req.user, { ...(req.body || {}), campaignId: req.params.cid })));
  router.delete('/campaigns/:cid/invites/:ref', user, actor, (req, res) => res.json(campaigns.revokeInvite(ctx, req.actor, req.params.ref)));
  router.get('/campaigns/:cid/prefs', user, actor, (req, res) => res.json(campaigns.getMemberPrefs(ctx, req.actor)));
  router.patch('/campaigns/:cid/prefs', user, actor, (req, res) => res.json(campaigns.setMemberPrefs(ctx, req.actor, req.body || {})));
  router.put('/campaigns/:cid/prefs', user, actor, (req, res) => res.json(campaigns.setMemberPrefs(ctx, req.actor, req.body || {}, { merge: false })));
  // vues personnalisées (2.2) : vues proposées par le MJ, vérification d'une vue importée
  router.get('/campaigns/:cid/layouts/templates', user, actor, (req, res) => res.json({ items: layouts.listTemplates(ctx, req.actor) }));
  router.post('/campaigns/:cid/layouts/templates', user, actor, (req, res) => res.status(201).json(layouts.proposeTemplate(ctx, req.actor, req.body || {})));
  router.delete('/campaigns/:cid/layouts/templates/:tid', user, actor, (req, res) => res.json(layouts.removeTemplate(ctx, req.actor, req.params.tid)));
  router.post('/campaigns/:cid/layouts/import', user, actor, (req, res) => res.json(layouts.checkImport(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/activity', user, actor, (req, res) => res.json({ items: listActivity(ctx, req.actor, { limit: req.query.limit ?? 50, before: req.query.before }) }));
  // invitation sans campagne (administrateur) : POST /admin/invites, dans routes/admin.js (journalisée)
}
