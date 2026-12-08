// /api/v1 (3.1, lot 7, BK6) : l'API versionnée et documentée pour les scripts et robots d'un groupe, montée par
// server/app.js AVANT /api (les routes de l'appli gardent leur comportement). Authentification par jeton d'API personnel
// seulement (« Authorization: Bearer gdg_… », services/apitokens.js) : pas de cookie, donc pas de garde anti-CSRF ;
// limite de débit par jeton ; Idempotency-Key accepté pour les écritures ; erreurs { error: { code, message } } dans la
// langue du compte, comme l'appli. Description : GET /api/v1/openapi.json (OpenAPI 3.1, sans jeton).
import express from 'express';
import rateLimit from 'express-rate-limit';
import { ROUTES } from './routes.js';
import { openapi } from './openapi.js';
import * as apitokens from '../services/apitokens.js';
import { actorFor } from '../lib/perms.js';
import { AppError, notFound } from '../lib/errors.js';
import { errorHandler, idempotency } from '../lib/http.js';
import { isArchived, archivedError } from '../lib/archived.js';
import { langOf, tr } from '../lib/i18n.js';
import { formerNames } from '../lib/former.js';
import { aPortee } from '../../shared/jetons-api.js';

/** Message court d'un écart de validation : « body.title », « query.limit »… */
function requeteInvalide(lieu, err) {
  const i = err.issues?.[0];
  const chemin = [lieu, ...(i?.path || [])].join('.');
  return new AppError(400, 'bad_request', `Requête invalide : ${chemin}.`, { field: chemin, issues: (err.issues || []).slice(0, 10).map((x) => ({ path: [lieu, ...x.path].join('.'), message: x.message })) });
}

/**
 * Acteur d'une route de campagne : celui du compte (perms.actorFor), réduit par le jeton : campagne du jeton seulement,
 * un MJ sans la portée « gm » est lu comme un joueur (ni secrets du MJ ni gestes du MJ), jamais d'administrateur.
 */
export function acteurDuJeton(ctx, auth, cid, { ecriture = false } = {}) {
  if (auth.token.campaignId && auth.token.campaignId !== cid) throw notFound('Campagne introuvable.');
  const actor = actorFor(ctx, auth.user, cid);
  if (!aPortee(auth.token.scopes, 'gm')) {
    // mjReduit : les routes retirent aussi les secrets du MJ qu'il a écrits lui-même (routes.js, « MJ lu comme un joueur »)
    if (actor.role === 'gm') { actor.role = 'player'; actor.isGm = false; actor.mjReduit = true; }
    delete actor.expGm;
  }
  actor.via = 'api-token';
  if (ecriture && isArchived(ctx, cid)) throw archivedError();
  return actor;
}

/** Monte /api/v1 sur l'application. */
export function mountApiV1(app, ctx) {
  const v1 = express.Router();
  v1.use(express.json({ limit: '1mb' }));
  // filet par adresse (jetons faux en rafale) ; la vraie limite est celle de chaque jeton
  v1.use(rateLimit({ windowMs: 60_000, limit: ctx.config.apiRateLimit ?? 1200, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de requêtes. Patiente un instant.', langOf(req)) } }) }));
  v1.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  v1.use(formerNames(ctx)); // « Ancien membre » traduit pour un compte anglophone, comme dans /api

  // description publique (aucune donnée) : la même que docs/openapi-v1.json
  v1.get('/openapi.json', (req, res) => res.json(openapi({ lang: req.query.lang === 'en' ? 'en' : 'fr' })));

  /** Jeton de la requête → req.user, req.apiToken ; limite de débit ; dernière utilisation. */
  const auth = (req, res, next) => {
    try {
      const m = /^Bearer\s+(\S+)\s*$/i.exec(String(req.get('authorization') || ''));
      if (!m) {
        res.set('WWW-Authenticate', 'Bearer realm="grimoire"');
        throw new AppError(401, 'unauthorized', 'Jeton d’API requis (en-tête Authorization: Bearer).');
      }
      let a;
      try { a = apitokens.authenticate(ctx, m[1]); } catch (e) {
        if (e instanceof AppError && e.status === 401) res.set('WWW-Authenticate', 'Bearer realm="grimoire", error="invalid_token"');
        throw e;
      }
      req.user = a.user;
      req.apiToken = a.token;
      // 2.7 (A4) : double authentification obligatoire pour ce compte et pas encore activée → refus, comme dans l'appli
      // (règle des administrateurs : le compte l'est peut-être, même si le jeton n'en a jamais les droits)
      const blocked = ctx.authGate?.(req, { ...a.user, isAdmin: a.accountIsAdmin });
      if (blocked) throw blocked;
      const rl = apitokens.rateLimit(ctx, a.token.id);
      res.set({ 'RateLimit-Limit': String(rl.limit), 'RateLimit-Remaining': String(rl.remaining), 'RateLimit-Reset': String(rl.reset) });
      apitokens.touch(ctx, a.token.id);
      next();
    } catch (e) { next(e); }
  };
  const idem = idempotency(ctx);

  for (const route of ROUTES) {
    const ecriture = route.methode !== 'GET';
    const handler = async (req, res, next) => {
      try {
        const token = req.apiToken;
        if (!aPortee(token.scopes, route.portee)) throw apitokens.scopeError(route.portee);
        const params = {};
        for (const [k, s] of Object.entries(route.params || {})) {
          const r = s.safeParse(req.params[k]);
          if (!r.success) throw requeteInvalide('path', r.error);
          params[k] = r.data;
        }
        let query = {};
        if (route.query) {
          const r = route.query.safeParse(Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : v])));
          if (!r.success) throw requeteInvalide('query', r.error);
          query = r.data;
        }
        let body = {};
        if (route.corps) {
          const r = route.corps.safeParse(req.body ?? {});
          if (!r.success) throw requeteInvalide('body', r.error);
          body = r.data;
        }
        const actor = route.campagne === false ? null : acteurDuJeton(ctx, { user: req.user, token }, params.cid, { ecriture });
        if (route.mj && !actor?.isGm) throw new AppError(403, 'forbidden', 'Réservé au MJ.');
        const out = await route.traiter(ctx, { actor, user: req.user, token, params, query, body, req });
        res.status(route.reponse.statut).json(out);
      } catch (e) { next(e); }
    };
    v1[route.methode.toLowerCase()](route.chemin, auth, ...(ecriture ? [idem] : []), handler);
  }
  v1.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: tr('Route inconnue.', langOf(req)) } }));
  v1.use(errorHandler(ctx));
  app.use('/api/v1', v1);
}
