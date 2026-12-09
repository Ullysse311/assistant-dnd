// Fichiers, secrets (clés), IA, exports, import « … HQ », Slack
import fs from 'node:fs';
import multer from 'multer';
import * as assets from '../services/assets.js';
import * as secrets from '../services/secrets.js';
import * as ai from '../services/ai.js';
import * as aiEcran from '../services/ai-ecran.js';
import * as exporter from '../services/exporter.js';
import * as importer from '../services/importer.js';
import * as slack from '../services/slack.js';
import * as sessions from '../services/sessions.js';
import { oneOf } from '../lib/validate.js';
import { forbidden } from '../lib/errors.js';
import { moduleOn, assertModule } from '../lib/modules.js';
import { withUpload } from '../lib/http.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ctx.config.maxUploadMb * 1024 * 1024, files: 1 } });

  // ---- fichiers
  router.post('/campaigns/:cid/assets', user, actor, withUpload(upload.single('file')), (req, res) => res.status(201).json(assets.save(ctx, req.actor, { buffer: req.file?.buffer, name: req.body?.name || req.file?.originalname || '', visibility: req.body?.visibility || 'private', flou: req.body?.flou })));
  router.get('/campaigns/:cid/assets', user, actor, (req, res) => res.json({ items: assets.listMine(ctx, req.actor) }));
  router.get('/campaigns/:cid/assets/:id', user, actor, (req, res) => {
    const f = assets.open(ctx, req.actor, req.params.id);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400', ETag: `"${f.sha256}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    if (f.mime === 'application/pdf') res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name || 'document.pdf')}`);
    if (req.get('if-none-match') === `"${f.sha256}"`) return res.status(304).end();
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
  // 3.0 (VP11) : image de remplacement floue (SVG de quelques couleurs), affichée pendant que l'image arrive
  router.get('/campaigns/:cid/assets/:id/flou', user, actor, (req, res) => {
    const f = assets.flouOf(ctx, req.actor, req.params.id);
    res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'private, max-age=86400', ETag: `"${f.etag}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    if (req.get('if-none-match') === `"${f.etag}"`) return res.status(304).end();
    res.send(f.svg);
  });
  router.patch('/campaigns/:cid/assets/:id', user, actor, (req, res) => res.json(assets.update(ctx, req.actor, req.params.id, req.body || {})));
  router.delete('/campaigns/:cid/assets/:id', user, actor, (req, res) => res.json(assets.remove(ctx, req.actor, req.params.id)));

  // ---- secrets : ma clé Anthropic ; clé et webhooks Slack et Discord de la campagne (MJ)
  router.get('/me/secrets', user, (req, res) => res.json({ anthropic: secrets.describe(ctx, 'user', req.user.id, 'anthropic') }));
  router.put('/me/secrets/:kind', user, (req, res) => res.json(secrets.setSecret(ctx, 'user', req.user.id, oneOf(req.params.kind, ['anthropic'], { name: 'type' }), req.body?.value)));
  router.delete('/me/secrets/:kind', user, (req, res) => res.json(secrets.deleteSecret(ctx, 'user', req.user.id, oneOf(req.params.kind, ['anthropic'], { name: 'type' }))));
  router.get('/campaigns/:cid/secrets', user, actor, (req, res) => { secrets.assertCampaignAdmin(req.actor); res.json({ anthropic: secrets.describe(ctx, 'campaign', req.actor.campaignId, 'anthropic'), slack_webhook: secrets.describe(ctx, 'campaign', req.actor.campaignId, 'slack_webhook'), discord_webhook: secrets.describe(ctx, 'campaign', req.actor.campaignId, 'discord_webhook') }); });
  router.put('/campaigns/:cid/secrets/:kind', user, actor, (req, res) => { secrets.assertCampaignAdmin(req.actor); res.json(secrets.setSecret(ctx, 'campaign', req.actor.campaignId, req.params.kind, req.body?.value)); });
  router.delete('/campaigns/:cid/secrets/:kind', user, actor, (req, res) => { secrets.assertCampaignAdmin(req.actor); res.json(secrets.deleteSecret(ctx, 'campaign', req.actor.campaignId, oneOf(req.params.kind, secrets.KINDS, { name: 'type' }))); });
  // 2.6 (A14) : Slack éteint par le MJ : « non configuré » pour l'interface (aucun bouton d'envoi), l'envoi est refusé
  router.get('/campaigns/:cid/slack', user, actor, (req, res) => res.json(moduleOn(ctx, req.actor.campaignId, 'slack') ? { configured: secrets.describe(ctx, 'campaign', req.actor.campaignId, 'slack_webhook').set } : { configured: false, off: true }));
  router.post('/campaigns/:cid/slack', user, actor, async (req, res) => {
    const out = await slack.post(ctx, req.actor, req.body || {});
    if (req.body?.sessionId) { try { sessions.markSlackPosted(ctx, req.actor, String(req.body.sessionId)); } catch { /* session inconnue : l'envoi a quand même eu lieu */ } }
    res.json(out);
  });

  // ---- IA dans l'appli
  router.get('/campaigns/:cid/ai', user, actor, (req, res) => res.json(ai.status(ctx, req.actor)));
  // 3.1 (lot 7, IA6) : ce que Claude recevra de l'écran ouvert (résumé projeté avec les droits du membre ; aucun appel à Claude)
  router.get('/campaigns/:cid/ai/screen', user, actor, (req, res) => {
    assertModule(ctx, req.actor, 'claude');
    res.json(aiEcran.apercu(ctx, req.actor, { view: req.query.view, id: req.query.id }));
  });
  router.post('/campaigns/:cid/ai', user, actor, async (req, res) => {
    if (req.query.stream === '1' || req.body?.stream) return ai.stream(ctx, req.actor, req.body || {}, res);
    res.json(await ai.run(ctx, req.actor, req.body || {}));
  });

  // ---- exports
  router.get('/campaigns/:cid/export', user, actor, (req, res) => {
    const format = oneOf(req.query.format || 'json', ['json', 'md', 'ics'], { name: 'format' });
    const scope = oneOf(req.query.scope || 'mine', ['mine', 'readable'], { name: 'portée' });
    const day = new Date().toISOString().slice(0, 10);
    if (format === 'json') { res.set('Content-Disposition', `attachment; filename="grimoire-${day}.json"`); return res.json(exporter.jsonBackup(ctx, req.actor, { scope })); }
    if (format === 'md') { res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="grimoire-${day}.zip"` }); return res.send(exporter.markdownZip(ctx, req.actor, { scope })); }
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="grimoire.ics"' });
    res.send(exporter.ics(ctx, req.actor, ctx.config.baseUrl));
  });
  router.get('/campaigns/:cid/book', user, actor, (req, res) => res.json(exporter.book(ctx, req.actor)));

  // ---- import d'une sauvegarde « … HQ » (Tobin HQ, Mass Baf' HQ…) ; corps JSON jusqu'à 2 Mo, voir app.js.
  // /import/hq (2.0) et /import/tobinhq (1.x) sont la même route.
  for (const name of ['hq', 'tobinhq']) {
    // fréquence limitée par utilisateur (audit 2.0, M-2) ; taille, profondeur et nombre d'éléments vérifiés par le service
    router.post(`/campaigns/:cid/import/${name}/preview`, user, actor, (req, res) => { importer.rateCheck(ctx, req.user.id, 'preview'); res.json(importer.preview(req.body?.backup ?? req.body, ctx)); });
    router.post(`/campaigns/:cid/import/${name}`, user, actor, async (req, res) => {
      if (req.actor.role === 'guest') throw forbidden('Un invité ne peut rien créer.');
      importer.rateCheck(ctx, req.user.id, 'import');
      res.json(await importer.importBackup(ctx, req.actor, req.body?.backup ?? req.body, { character: req.body?.character !== false }));
    });
  }
}
