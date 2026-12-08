// Documents à révéler par morceaux (3.1, lot 6, MJ10) : lettre déchirée, carte au trésor en fragments, énigme vérifiée
// par le serveur (règles dans services/morceaux.js ; la réponse d'une énigme ne part jamais vers un client).
import fs from 'node:fs';
import * as morceaux from '../services/morceaux.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/documents';
  // préparer un document en morceaux (MJ) : tout naît gardé
  router.post(B, user, actor, (req, res) => res.status(201).json(morceaux.creer(ctx, req.actor, req.body || {})));
  // le document et les morceaux que l'acteur tient (MJ : tous, avec leurs destinataires)
  router.get(`${B}/:id`, user, actor, (req, res) => res.json(morceaux.etat(ctx, req.actor, req.params.id)));
  // donner un morceau (MJ) : { piece, a: 'group' | 'gm' | [joueurs] } ; piece = le document lui-même pour une énigme
  router.post(`${B}/:id/donner`, user, actor, (req, res) => res.json(morceaux.donner(ctx, req.actor, req.params.id, String(req.body?.piece || ''), { a: req.body?.a })));
  // nouvelles réponses attendues d'une énigme (MJ)
  router.put(`${B}/:id/reponses`, user, actor, (req, res) => res.json(morceaux.regler(ctx, req.actor, req.params.id, { answers: req.body?.answers })));
  // proposer une réponse (lecteurs de l'énigme ; au plus 5 par minute) : { ok, tries, solved }, jamais la réponse
  router.post(`${B}/:id/repondre`, user, actor, (req, res) => res.json(morceaux.repondre(ctx, req.actor, req.params.id, { reponse: req.body?.reponse })));
  // image d'un morceau, pour qui le tient
  router.get(`${B}/:id/morceaux/:pid/image`, user, actor, (req, res) => {
    const f = morceaux.image(ctx, req.actor, req.params.id, req.params.pid);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600', ETag: `"${f.sha256}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    if (req.get('if-none-match') === `"${f.sha256}"`) return res.status(304).end();
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
}
