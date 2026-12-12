// Régie de l'écran de table (3.0, lot 4, chantier ecran-cinema : MJ1) : état et gestes du MJ, aperçu de ce que montre
// l'écran, niveau de la voix pendant qu'un PNJ parle. MJ seulement (services/regie.js, services/display.js preview) ;
// ouverture de la soirée et scène illustrée en cours (4.0, immersion-scenes) : tout membre.
import fs from 'node:fs';
import * as regie from '../services/regie.js';
import * as display from '../services/display.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // ce qui réagit tout seul (combat, soirée lancée, niveau gagné) : branché une fois sur le hub du serveur
  regie.install(ctx);
  router.get('/campaigns/:cid/regie', user, actor, (req, res) => res.json(regie.view(ctx, req.actor)));
  router.post('/campaigns/:cid/regie', user, actor, (req, res) => res.json(regie.command(ctx, req.actor, req.body || {})));
  // miniature de la régie : l'état de l'écran de table calculé avec son acteur fictif (mêmes filtres)
  router.get('/campaigns/:cid/regie/apercu', user, actor, (req, res) => {
    res.set({ 'Cache-Control': 'no-store' });
    res.json(display.preview(ctx, req.actor));
  });
  // ouverture de la soirée (VP25) pour tout membre : « Précédemment… » et lieu de départ, publiés au groupe seulement
  router.get('/campaigns/:cid/regie/ouverture', user, actor, (req, res) => res.json(regie.opening(ctx, req.actor)));
  // 4.0 (immersion-scenes) : « Scène en cours » pour tout membre (joueur, MJ, invité) : la scène illustrée montrée à la
  // table, titre montré à la table et image (servie seulement tant qu'elle est montrée ; relue à chaque fois : no-cache)
  router.get('/campaigns/:cid/regie/scene', user, actor, (req, res) => {
    res.set({ 'Cache-Control': 'no-store' });
    res.json(regie.sceneForMember(ctx, req.actor));
  });
  router.get('/campaigns/:cid/regie/scene/image', user, actor, (req, res) => {
    const f = regie.sceneImage(ctx, req.actor);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, no-cache', ETag: `"${f.sha256}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    if (req.get('if-none-match') === `"${f.sha256}"`) return res.status(304).end();
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
  // niveau de la voix du MJ (0 à 1, calculé sur son appareil) relayé aux seuls écrans de table, jamais gardé
  router.post('/campaigns/:cid/regie/voix', user, actor, (req, res) => res.json(regie.voice(ctx, req.actor, req.body || {})));
}
