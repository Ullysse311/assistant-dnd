// Surveillance du serveur (2.2.1, lot « Serveur serein ») : alertes automatiques et journal des erreurs.
// Lecture et gestes réservés aux administrateurs ; le signalement d'une erreur du navigateur est ouvert à tout compte
// connecté (plafonné par compte et pour tout le serveur), comme les autres écritures de l'API (en-tête X-Grimoire).
import * as errorlog from '../services/errorlog.js';
import * as alerts from '../services/alerts.js';
import { langOf } from '../lib/i18n.js';

export default function (router, ctx) {
  const A = ctx.mw.admin;
  const allow = errorlog.clientLimiter();

  // ---- erreurs du navigateur (web/src/core/errors.js) : 202 même au-delà du plafond (rien à corriger côté client)
  router.post('/client-errors', ctx.mw.user, (req, res) => {
    const b = req.body || {};
    if (typeof b.message !== 'string' || !b.message.trim()) return res.status(202).json({ ok: true, kept: false });
    if (!allow(req.user.id)) return res.status(202).json({ ok: true, kept: false });
    const id = errorlog.record(ctx, {
      source: 'client', message: b.message, stack: typeof b.stack === 'string' ? b.stack : '', place: typeof b.place === 'string' ? b.place : '',
      // version du serveur, et empreinte du client assemblé qui a vu l'erreur (un onglet resté sur l'ancienne version se repère)
      version: typeof b.version === 'string' && b.version ? `${ctx.version} · ${b.version.slice(0, 20)}` : ctx.version, ua: req.get('user-agent'), userId: req.user.id,
    });
    res.status(202).json({ ok: true, kept: !!id });
  });

  // ---- journal des erreurs (administrateurs)
  router.get('/admin/errors', A, (req, res) => res.json(errorlog.list(ctx, { limit: req.query.limit })));
  router.post('/admin/errors/seen', A, (req, res) => res.json(errorlog.markSeen(ctx, req.body?.ids === 'all' ? 'all' : req.body?.ids)));

  // ---- alertes automatiques (administrateurs) : état, passage immédiat, alerte d'essai pour soi
  router.get('/admin/alerts', A, (req, res) => res.json(alerts.overview(ctx, { lang: langOf(req) })));
  router.post('/admin/alerts/run', A, (req, res) => { alerts.runAlerts(ctx); res.json(alerts.overview(ctx, { lang: langOf(req) })); });
  router.post('/admin/alerts/test', A, (req, res) => res.json(alerts.sendTest(ctx, req.user)));
}
