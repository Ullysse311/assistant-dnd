// Visuels des fiches de règles (4.0, lot B, chantier visuels ; services/visuels.js) : icônes par défaut, visuels de la
// campagne (MJ), propositions des joueurs, fichier d'un visuel servi avec les droits du visuel.
import fs from 'node:fs';
import * as visuels from '../services/visuels.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/visuels';
  router.get(`${base}/icones`, user, actor, (req, res) => { res.set('Cache-Control', 'private, no-cache'); res.json(visuels.iconMap(ctx, req.actor)); });
  router.get(`${base}/propositions`, user, actor, (req, res) => res.json(visuels.history(ctx, req.actor)));
  router.put(`${base}/reglage`, user, actor, (req, res) => res.json(visuels.setAuto(ctx, req.actor, req.body?.autoAccept === true)));
  router.get(base, user, actor, (req, res) => res.json(visuels.list(ctx, req.actor)));
  router.post(base, user, actor, (req, res) => res.status(201).json(visuels.create(ctx, req.actor, req.body || {})));
  router.patch(`${base}/:vid`, user, actor, (req, res) => res.json(visuels.update(ctx, req.actor, req.params.vid, req.body || {})));
  router.delete(`${base}/:vid`, user, actor, (req, res) => res.json(visuels.remove(ctx, req.actor, req.params.vid)));
  router.post(`${base}/:vid/decision`, user, actor, (req, res) => res.json(visuels.decide(ctx, req.actor, req.params.vid, { accept: req.body?.accept === true, reason: req.body?.reason })));
  router.get(`${base}/:vid/image`, user, actor, (req, res) => {
    const f = visuels.imageOf(ctx, req.actor, req.params.vid);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-cache', ETag: `"${f.etag}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    if (req.get('if-none-match') === `"${f.etag}"`) return res.status(304).end();
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
}
