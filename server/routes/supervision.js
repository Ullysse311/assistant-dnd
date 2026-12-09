// Supervision et usage (3.2, lot 8, chantier supervision-usage) : mesures du serveur (SV3) et leur historique (AD1),
// mesures d'usage anonymes (AD9), journal d'audit consultable (AD5), santé des comptes (AD6), limites (SV10), sonde de
// production (QA11). Toutes les routes /admin/* sont gardées côté serveur par la garde d'administration (ctx.mw.admin) ;
// toute écriture exige { confirm: true } et laisse une ligne au journal. POST /usage est ouvert à tout compte connecté
// (rien n'y est gardé du compte) ; GET /metrics (Prometheus) n'est servi qu'en local, à un administrateur connecté ou au
// jeton d'API personnel d'un administrateur.
import * as mesures from '../services/mesures.js';
import * as usage from '../services/usage.js';
import * as journal from '../services/journal-admin.js';
import * as comptes from '../services/comptes-sante.js';
import * as limites from '../services/limites.js';
import * as sonde from '../services/sonde.js';
import { listAdmin } from '../lib/audit.js';
import { authenticate } from '../services/apitokens.js';
import { forbidden } from '../lib/errors.js';
import { COOKIE } from '../lib/auth.js';
import { sha256 } from '../lib/ids.js';
import { langOf } from '../lib/i18n.js';

export default function (router, ctx) {
  const A = ctx.mw.admin;

  // ---- SV3 : mesures au format Prometheus (local, administrateur connecté, ou jeton d'API d'un administrateur)
  router.get('/metrics', (req, res, next) => {
    const envoyer = () => { res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8'); res.send(mesures.prometheus(ctx)); };
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
    if (bearer) {
      let ok = false;
      try { ok = authenticate(ctx, bearer[1]).accountIsAdmin; } catch { ok = false; }
      return ok ? envoyer() : next(forbidden('Réservé à l’administrateur.'));
    }
    if (mesures.estLocal(req)) return envoyer();
    A(req, res, (err) => (err ? next(err) : envoyer()));
  });
  // ---- AD1 : tableau de bord du serveur (instantané) et historique (30 jours par défaut)
  router.get('/admin/metrics', A, (req, res) => res.json(mesures.instantane(ctx)));
  router.get('/admin/metrics/history', A, (req, res) => res.json(mesures.historique(ctx, req.query.days)));

  // ---- AD9 : mesures d'usage anonymes (lot du navigateur ; 202 même ignoré : rien à corriger côté client)
  router.post('/usage', ctx.mw.user, (req, res) => res.status(202).json(usage.noterLot(ctx, req.user, req.body)));
  router.get('/admin/usage', A, (req, res) => res.json(usage.rapportUsage(ctx, { days: req.query.days })));
  router.put('/admin/usage/policy', A, (req, res) => res.json(usage.changerUsage(ctx, req.user, req.body || {})));

  // ---- AD5 : journal d'audit consultable (qui, quoi, quand, texte), export CSV, conservation
  router.get('/admin/audit/search', A, (req, res) => res.json({ ...listAdmin(ctx, { ...journal.filtresDe(req.query), limit: req.query.limit ?? 50, before: req.query.before }), keepDays: journal.conservation(ctx) }));
  router.get('/admin/audit/csv', A, (req, res) => {
    const lang = langOf(req);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${lang === 'en' ? 'audit-log' : 'journal-administration'}-${new Date().toISOString().slice(0, 10)}.csv"`, 'X-Content-Type-Options': 'nosniff' });
    res.send(journal.auditCsv(ctx, journal.filtresDe(req.query), { lang }));
  });
  router.put('/admin/audit/retention', A, (req, res) => res.json(journal.changerConservation(ctx, req.user, req.body || {})));

  // ---- AD6 : santé des comptes et gestes groupés (confirmés)
  router.get('/admin/accounts/health', A, (req, res) => res.json(comptes.santeComptes(ctx)));
  router.post('/admin/accounts/bulk', A, (req, res) => {
    const tok = req.cookies?.[COOKIE];
    res.json(comptes.gesteGroupe(ctx, req.user, req.body || {}, { currentHash: tok ? sha256(tok) : null }));
  });

  // ---- SV10 : limites (place maximale par membre ; les autres seuils sont lus seulement)
  router.get('/admin/limits', A, (req, res) => res.json(limites.reglagesLimites(ctx)));
  router.put('/admin/limits', A, (req, res) => res.json(limites.changerLimites(ctx, req.user, req.body || {})));

  // ---- QA11 : sonde de production (coupée par défaut)
  router.get('/admin/probe', A, (req, res) => res.json(sonde.etatSonde(ctx)));
  router.post('/admin/probe/enable', A, (req, res) => res.json(sonde.allumerSonde(ctx, req.user, req.body || {})));
  router.post('/admin/probe/disable', A, (req, res) => res.json(sonde.eteindreSonde(ctx, req.user, req.body || {})));
  router.post('/admin/probe/run', A, async (req, res) => {
    if (!sonde.sondeOn(ctx)) return res.status(409).json({ error: { code: 'probe_off', message: langOf(req) === 'en' ? 'The production probe is off.' : 'La sonde de production est éteinte.' } });
    await sonde.passerSonde(ctx);
    res.json(sonde.etatSonde(ctx));
  });
}
