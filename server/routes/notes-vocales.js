// Notes vocales de session (3.2, lot 9, JO9). Toutes les règles et tous les droits sont dans services/notesvocales.js :
// une note est privée à son auteur tant qu'il ne la partage pas au MJ. Le son s'écoute par la route des fichiers
// (/campaigns/:cid/assets/:id), qui applique les mêmes droits (privé, puis réservé aux MJ une fois partagée).
import multer from 'multer';
import * as vn from '../services/notesvocales.js';
import { withUpload } from '../lib/http.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/voice-notes';
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: vn.VOICE.maxBytes, files: 1 } });
  router.get(B, user, actor, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(vn.list(ctx, req.actor, { sessionId: typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined }));
  });
  router.post(B, user, actor, withUpload(upload.single('file')), (req, res) => res.status(201).json(vn.create(ctx, req.actor, {
    buffer: req.file?.buffer, durationS: req.body?.durationS, sessionId: typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : undefined,
  })));
  router.post(`${B}/:id/share`, user, actor, (req, res) => res.json(vn.share(ctx, req.actor, req.params.id, req.body || {})));
  router.delete(`${B}/:id`, user, actor, (req, res) => res.json(vn.remove(ctx, req.actor, req.params.id)));
}
