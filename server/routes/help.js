// Aide intégrée : index des guides selon le compte, nouveautés de la version, journal de toutes les versions (2.10),
// premiers pas de la campagne
import * as help from '../services/help.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // guides lisibles par ce compte (sections Markdown), dans sa langue ou celle demandée, et nouveautés
  router.get('/help', user, (req, res) => {
    res.set('Cache-Control', 'private, no-cache');
    res.json(help.helpIndex(ctx, req.user, help.langFor(req.user, req.query.lang)));
  });
  // nouveautés pour ce compte depuis la dernière version vue, selon ses rôles (2.7, A7) : ?since=<version> facultatif
  // (?since= vide : la version en service seule, pour Aide → Quoi de neuf)
  router.get('/help/news', user, (req, res) => {
    res.set('Cache-Control', 'private, no-cache');
    res.json(help.roleNews(ctx, req.user, help.langFor(req.user, req.query.lang), { since: req.query.since === undefined ? undefined : String(req.query.since) }));
  });
  // journal de toutes les versions (2.10) : ?before=<version>&limit= (pages), ?version=<X.Y.Z> (une version avec son
  // détail) ou ?q= (recherche) ; même cache que l'index (revalidé à chaque fois, 304 si rien n'a changé)
  router.get('/help/changelog', user, (req, res) => {
    res.set('Cache-Control', 'private, no-cache');
    const str = (v) => (v === undefined ? undefined : String(v));
    res.json(help.changelogPage(ctx, req.user, help.langFor(req.user, req.query.lang), { before: str(req.query.before), limit: str(req.query.limit), q: str(req.query.q), version: str(req.query.version) }));
  });
  // « Premiers pas » de l'acteur dans la campagne : cases cochées d'après ce qui a été fait
  router.get('/campaigns/:cid/first-steps', user, actor, (req, res) => res.json(help.firstStepsOf(ctx, req.actor)));
}
