// Télécommande du conteur (après la 4.3.1) : gestion par les organisateurs d'une campagne tenue par les joueurs, et
// routes de la télécommande elle-même, sans compte (le jeton du lien et le secret de l'appareil lié, en JSON).
import * as tlc from '../services/telecommande.js';
import { loginLimit } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const limite = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  // ---- organisateurs : créer, lister, couper ; QR code du lien sur l'écran de table (avant /:ref)
  router.get('/campaigns/:cid/telecommandes', user, actor, (req, res) => res.json(tlc.lister(ctx, req.actor)));
  router.post('/campaigns/:cid/telecommandes', user, actor, (req, res) => res.status(201).json(tlc.creer(ctx, req.actor, req.body || {})));
  router.put('/campaigns/:cid/telecommandes/ecran', limite, user, actor, (req, res) => res.json(tlc.montrerSurEcran(ctx, req.actor, req.body || {})));
  router.delete('/campaigns/:cid/telecommandes/ecran', user, actor, (req, res) => res.json(tlc.cacherDeEcran(ctx, req.actor)));
  router.delete('/campaigns/:cid/telecommandes/:ref', user, actor, (req, res) => res.json(tlc.couper(ctx, req.actor, req.params.ref)));

  // ---- la télécommande (sans compte) : un échec de jeton compte comme un essai raté de connexion (même limite par adresse)
  const prive = (res) => res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
  router.post('/conteur/:token/lier', limite, (req, res) => { prive(res); res.json(tlc.lier(ctx, req.params.token, req.body || {})); });
  router.post('/conteur/:token/etat', limite, (req, res) => { prive(res); res.json(tlc.etat(ctx, req.params.token, req.body || {})); });
  router.post('/conteur/:token/geste', (req, res) => { prive(res); res.json(tlc.geste(ctx, req.params.token, req.body || {})); });
  router.post('/conteur/:token/rendre', (req, res) => { prive(res); res.json(tlc.rendre(ctx, req.params.token, req.body || {})); });
}
