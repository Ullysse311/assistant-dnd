// Écran de table : jetons « affichage » (MJ) et vue publique en lecture seule par jeton (télévision de la table).
import fs from 'node:fs';
import * as display from '../services/display.js';
import { loginLimit } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';
import { lastEventIdOf } from '../lib/events.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // ---- gestion des jetons par le MJ
  router.get('/campaigns/:cid/display-tokens', user, actor, (req, res) => res.json({ items: display.list(ctx, req.actor) }));
  router.post('/campaigns/:cid/display-tokens', user, actor, (req, res) => res.status(201).json(display.create(ctx, req.actor, req.body || {})));
  router.delete('/campaigns/:cid/display-tokens/:ref', user, actor, (req, res) => res.json(display.revoke(ctx, req.actor, req.params.ref)));
  // 2.8 (A11) : invitation par QR code montrée sur l'écran de table (geste du MJ ; en mémoire, quinze minutes au plus).
  // La vérification du jeton compte comme un essai raté de connexion quand elle échoue (même limite par adresse).
  const inviteLimit = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  router.get('/campaigns/:cid/display/invite', user, actor, (req, res) => res.json(display.inviteStatus(ctx, req.actor)));
  router.put('/campaigns/:cid/display/invite', inviteLimit, user, actor, (req, res) => res.json(display.showInvite(ctx, req.actor, req.body || {})));
  router.delete('/campaigns/:cid/display/invite', user, actor, (req, res) => res.json(display.hideInvite(ctx, req.actor)));

  // ---- vue de l'écran (sans compte : le jeton seul, en lecture seule)
  router.get('/display/:token', (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    res.json(display.state(ctx, req.params.token));
  });
  // jets de dés publics (cartes animées et historique de l'écran) ; jamais un jet privé ou « au MJ »
  router.get('/display/:token/dice', (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
    res.json(display.dice(ctx, req.params.token));
  });
  router.get('/display/:token/assets/:id', (req, res) => {
    const f = display.asset(ctx, req.params.token, req.params.id);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Referrer-Policy': 'no-referrer' });
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
  // 4.0 (finitions-b) : visuel d'un monstre de l'ordre du combat (contrôle de visibilité d'un joueur)
  router.get('/display/:token/visuels/:vid/image', (req, res) => {
    const f = display.visuel(ctx, req.params.token, req.params.vid);
    res.set({ 'Content-Type': f.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Referrer-Policy': 'no-referrer' });
    fs.createReadStream(f.file).on('error', () => res.status(404).end()).pipe(res);
  });
  // flux temps réel : des avis de changement seulement (« combat », « entry » publiée…) ; l'écran relit alors la vue
  router.get('/display/:token/events', (req, res) => {
    const row = display.resolve(ctx, req.params.token);
    const a = display.actorOf(row);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    // revérifié au ping : un jeton révoqué (ou une campagne supprimée) coupe le flux ; 2.13 (BK1) : reprise exacte
    // (Last-Event-ID) des avis que l'écran avait le droit de recevoir
    const check = () => { try { display.resolve(ctx, req.params.token); return true; } catch { return false; } };
    const off = ctx.hub.open(a, res, { check, max: 3, retry: 5000, lastEventId: lastEventIdOf(req), hello: { role: 'display' } });
    req.on('close', off);
  });
}
