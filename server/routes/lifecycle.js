// Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8).
//  - MJ (ou administrateur, même sans être membre) : vue d'ensemble, archiver / désarchiver, transmettre, cloner comme
//    modèle, exporter vers un autre serveur (mot de passe redemandé) ;
//  - tout membre : son accord pour que ses données privées partent dans un export ;
//  - tout compte : son droit de créer des campagnes (GET /me/campaign-rights) ;
//  - administrateur : droits de création, quotas, archivage, transmission, export et import d'une archive (envoi par
//    morceaux). Toute écriture de l'administrateur exige { confirm: true } ; chaque geste est journalisé (services).
import fs from 'node:fs';
import express from 'express';
import * as lifecycle from '../services/lifecycle.js';
import * as quotas from '../services/quotas.js';
import * as archive from '../services/campaignarchive.js';
import { needConfirm } from '../services/admin.js';
import { checkLogin } from '../services/users.js';
import { AppError } from '../lib/errors.js';
import { loginLimit, loginContext } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';
import { GRANT_DEFAULTS } from '../../shared/campagnes.js';

export default function (router, ctx) {
  const { user, admin: A, actor } = ctx.mw;
  const confirmed = (req) => { needConfirm(req.body); return req.body; };

  // ---- MJ de la campagne (ou administrateur)
  router.get('/campaigns/:cid/lifecycle', user, (req, res) => res.json(lifecycle.overview(ctx, req.user, req.params.cid)));
  router.post('/campaigns/:cid/lifecycle/archive', user, (req, res) => res.json(lifecycle.archive(ctx, req.user, req.params.cid)));
  router.post('/campaigns/:cid/lifecycle/unarchive', user, (req, res) => res.json(lifecycle.unarchive(ctx, req.user, req.params.cid)));
  router.post('/campaigns/:cid/lifecycle/transfer', user, (req, res) => {
    const b = req.body || {};
    res.json(lifecycle.transfer(ctx, req.user, req.params.cid, { userId: b.userId, keepGm: b.keepGm ?? true }));
  });
  router.post('/campaigns/:cid/lifecycle/clone', user, (req, res) => res.status(201).json(lifecycle.cloneCampaign(ctx, req.user, req.params.cid, { name: req.body?.name })));

  // ---- export : l'archive peut contenir des données privées (avec accord) : mot de passe redemandé, limites de connexion
  const pwLimit = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  const checkPassword = (req) => {
    try { checkLogin(ctx, req.user.username, String(req.body?.password ?? ''), loginContext(ctx, req)); } catch (e) {
      if (e?.status === 429) throw e;
      throw new AppError(403, 'bad_password', 'Mot de passe incorrect.');
    }
  };
  async function sendExport(req, res) {
    checkPassword(req);
    const out = await archive.buildArchive(ctx, req.user, req.params.cid);
    res.set({ 'Content-Type': 'application/gzip', 'Content-Length': String(out.bytes), 'Content-Disposition': `attachment; filename="${out.name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const stream = fs.createReadStream(out.file);
    res.on('close', out.remove);
    stream.on('error', () => { out.remove(); res.destroy(); }).pipe(res);
  }
  router.post('/campaigns/:cid/lifecycle/export', user, pwLimit, sendExport);

  // ---- accord de chaque membre pour l'export de ses données privées
  router.get('/campaigns/:cid/lifecycle/consent', user, actor, (req, res) => {
    const at = lifecycle.consentOf(ctx, req.actor.campaignId, req.actor.userId);
    res.json({ consent: !!at, grantedAt: at });
  });
  router.put('/campaigns/:cid/lifecycle/consent', user, actor, (req, res) => res.json(lifecycle.setConsent(ctx, req.actor, req.body?.consent)));

  // ---- mon droit de créer des campagnes
  router.get('/me/campaign-rights', user, (req, res) => res.json(quotas.creationRights(ctx, req.user)));

  // ---- administrateur : droit de créer des campagnes
  router.get('/admin/campaign-rights', A, (req, res) => res.json({ items: quotas.listGrants(ctx), defaults: GRANT_DEFAULTS }));
  router.post('/admin/campaign-rights/:uid', A, (req, res) => res.json(quotas.setGrant(ctx, req.user, req.params.uid, confirmed(req))));
  router.post('/admin/campaign-rights/:uid/remove', A, (req, res) => { confirmed(req); res.json(quotas.removeGrant(ctx, req.user, req.params.uid)); });

  // ---- administrateur : quotas et cycle de vie de n'importe quelle campagne
  router.post('/admin/campaigns/:cid/quota', A, (req, res) => res.json(quotas.setQuota(ctx, req.user, req.params.cid, confirmed(req))));
  router.post('/admin/campaigns/:cid/archive', A, (req, res) => { confirmed(req); res.json(lifecycle.archive(ctx, req.user, req.params.cid)); });
  router.post('/admin/campaigns/:cid/unarchive', A, (req, res) => { confirmed(req); res.json(lifecycle.unarchive(ctx, req.user, req.params.cid)); });
  router.post('/admin/campaigns/:cid/transfer', A, (req, res) => {
    const b = confirmed(req);
    res.json(lifecycle.transfer(ctx, req.user, req.params.cid, { userId: b.userId, keepGm: b.keepGm ?? true, demoteOthers: b.demoteOthers }));
  });
  router.post('/admin/campaigns/:cid/export', A, pwLimit, (req, res) => { confirmed(req); return sendExport(req, res); });

  // ---- administrateur : import d'une archive venue d'un autre Grimoire (envoi par morceaux, aperçu, import)
  router.post('/admin/campaign-imports', A, (req, res) => res.status(201).json(archive.startImport(ctx, req.user, confirmed(req))));
  const chunk = express.raw({ type: 'application/octet-stream', limit: archive.CHUNK + 1024 });
  router.put('/admin/campaign-imports/:token', A, chunk, (req, res) => res.json(archive.appendChunk(ctx, req.user, req.params.token, req.query.offset, req.body)));
  router.post('/admin/campaign-imports/:token/preview', A, async (req, res) => { confirmed(req); res.json(await archive.previewImport(ctx, req.user, req.params.token)); });
  router.post('/admin/campaign-imports/:token/apply', A, (req, res) => {
    const b = confirmed(req);
    res.status(201).json(archive.applyImport(ctx, req.user, req.params.token, { people: b.people && typeof b.people === 'object' ? b.people : {}, name: b.name }));
  });
  router.post('/admin/campaign-imports/:token/cancel', A, (req, res) => res.json(archive.cancelImport(ctx, req.user, req.params.token)));
}
