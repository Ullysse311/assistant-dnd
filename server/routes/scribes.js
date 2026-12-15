// Bureau des scribes (4.3) : la file des travaux d'écriture de la campagne (services/scribes.js) et le pack de
// compétences Claude téléchargé depuis l'aide (services/competences.js). Les mêmes services servent le connecteur Claude
// (server/mcp/scribes.js : list_writing_jobs, take_writing_job, submit_writing_job).
import * as scribes from '../services/scribes.js';
import { archive } from '../services/competences.js';
import { langFor } from '../services/help.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/scribes';
  router.get(B, user, actor, (req, res) => res.json(scribes.lister(ctx, req.actor)));
  // pages qu'on peut viser pour un genre (sessions commencées, pages communes du wiki), recherche facultative dans le titre
  router.get(`${B}/targets`, user, actor, (req, res) => res.json(scribes.cibles(ctx, req.actor, { kind: req.query.kind, q: req.query.q })));
  router.get(`${B}/:id`, user, actor, (req, res) => res.json(scribes.voir(ctx, req.actor, req.params.id)));
  router.post(B, user, actor, (req, res) => res.status(201).json(scribes.demander(ctx, req.actor, req.body || {})));
  // prendre et rendre : ce que fait le Claude d'un membre par le connecteur (mêmes services, mêmes droits)
  router.post(`${B}/:id/take`, user, actor, (req, res) => res.json(scribes.prendre(ctx, req.actor, req.params.id)));
  router.post(`${B}/:id/proposal`, user, actor, (req, res) => res.json(scribes.rendre(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/accept`, user, actor, (req, res) => res.json(scribes.accepter(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/refuse`, user, actor, (req, res) => res.json(scribes.refuser(ctx, req.actor, req.params.id)));
  // pack de compétences Claude : une archive ZIP par compétence (jobs, turn), dans la langue du compte (ou ?lang=)
  router.get('/help/skills/:id', user, (req, res) => {
    const a = archive(ctx, String(req.params.id), langFor(req.user, req.query.lang));
    res.set('Content-Type', 'application/zip');
    res.set('Content-Disposition', `attachment; filename="${a.name}"`);
    res.set('Cache-Control', 'private, no-cache');
    res.send(a.data);
  });
}
