// Ambiance sonore sur l'écran de table (2.9, M11). Toutes les règles sont dans services/ambiance.js.
//   MJ : fichiers audio, ambiances, commandes de diffusion, état diffusé et son des écrans de table.
//   Écran de table (jeton « affichage », sans compte) : ce qu'il doit jouer, les fichiers diffusés, son état de son.
import fs from 'node:fs';
import multer from 'multer';
import * as amb from '../services/ambiance.js';
import { loginLimit } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';
import { withUpload } from '../lib/http.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/ambiance';
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ctx.config.maxAudioMb * 1024 * 1024, files: 1 } });

  // ---- MJ : bibliothèque (ambiances + fichiers), état diffusé, commandes
  router.get(B, user, actor, (req, res) => res.json(amb.library(ctx, req.actor)));
  router.get(`${B}/live`, user, actor, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(amb.live(ctx, req.actor)); });
  router.post(`${B}/live`, user, actor, (req, res) => res.json(amb.command(ctx, req.actor, req.body || {})));
  router.post(`${B}/files`, user, actor, withUpload(upload.single('file')), (req, res) => res.status(201).json(amb.upload(ctx, req.actor, { buffer: req.file?.buffer, name: req.body?.name || req.file?.originalname || '' })));
  router.patch(`${B}/files/:id`, user, actor, (req, res) => res.json(amb.renameFile(ctx, req.actor, req.params.id, req.body || {})));
  router.delete(`${B}/files/:id`, user, actor, (req, res) => res.json(amb.removeFile(ctx, req.actor, req.params.id)));
  router.post(`${B}/items`, user, actor, (req, res) => res.status(201).json(amb.create(ctx, req.actor, req.body || {})));
  router.get(`${B}/items/:id`, user, actor, (req, res) => res.json(amb.get(ctx, req.actor, req.params.id)));
  router.patch(`${B}/items/:id`, user, actor, (req, res) => res.json(amb.update(ctx, req.actor, req.params.id, req.body || {})));
  router.delete(`${B}/items/:id`, user, actor, (req, res) => res.json(amb.remove(ctx, req.actor, req.params.id)));

  // ---- écran de table : le jeton seul. Un jeton refusé compte comme un essai raté de connexion (même limite par adresse).
  const limit = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  const noIndex = { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' };
  router.get('/display/:token/audio', limit, (req, res) => { res.set(noIndex); res.json(amb.displayAudio(ctx, req.params.token)); });
  router.get('/display/:token/audio/:id', limit, (req, res) => {
    const f = amb.displayAudioFile(ctx, req.params.token, req.params.id);
    res.set({ ...noIndex, 'Content-Type': f.mime, 'Content-Length': String(f.size), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
  router.post('/display/:token/sound', limit, (req, res) => { res.set(noIndex); res.json(amb.reportSound(ctx, req.params.token, req.body || {})); });
}
