// Application Express : testable sans réseau (createContext + createApp)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { openDb, migrate } from './db/index.js';
import { surveillerLentes } from './db/lentes.js';
import { createHub } from './lib/events.js';
import { createLogger } from './lib/log.js';
import { requireUser, requireAdmin, csrfGuard } from './lib/auth.js';
import { withActor, idempotency, errorHandler, purgeIdempotency } from './lib/http.js';
import { formerNames } from './lib/former.js';
import { newToken, sha256, now, addSeconds } from './lib/ids.js';
import { installTestHooks } from './lib/hasard.js';
import { langOf, tr } from './lib/i18n.js';
import { serveDist, sendClientFile, REVALIDATE } from './lib/precompressed.js';
import { estEssai, metaEssai, pageEssai } from './lib/essai.js';
import { mesurerRequetes } from './services/mesures.js';
import { limiterCompte, bornerReponses } from './services/limites.js';
import { remettreApparences } from './services/users.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

/** Contexte partagé : configuration, base, diffusion temps réel, journal. */
export function createContext(config) {
  const db = openDb(config.dbFile);
  migrate(db);
  const log = createLogger(config.logLevel);
  // 2.13 (QA8) : hasard et horloge de test (GRIMOIRE_TEST_GRAINE, GRIMOIRE_TEST_HORLOGE ; jamais en production)
  const test = installTestHooks(config);
  // 4.3 (Forge express) : version figée pour les captures de QA9 (GRIMOIRE_TEST_VERSION ; jamais en production)
  if (config.testVersion) test.push(`version ${config.testVersion}`);
  if (test.length) log.warn('test', `hasard et horloge de test actifs : ${test.join(', ')}`);
  // 2.13 (SV5) : requêtes lentes mesurées et comptées (SLOW_QUERY_MS, SLOW_QUERY_SAMPLE), avant toute requête préparée
  const lentes = surveillerLentes(db, { seuilMs: config.slowQueryMs ?? 50, echantillon: config.slowQuerySample ?? 1, log });
  // 2.13 (BK1) : temps réel v2 : numéros de séquence et journal court dans la base (reprise après une coupure)
  const ctx = { config, db, hub: createHub({ db, now, log }), log, version: config.testVersion || pkg.version, lentes };
  // 4.0.1 : tous les comptes sur l'apparence par défaut (Atlas), une fois par base (services/users.js)
  const remis = remettreApparences(db);
  if (remis) log.info('apparence', `${remis} compte(s) remis sur l'apparence par défaut (Atlas)`);
  ctx.mw = { user: requireUser(ctx), admin: requireAdmin(ctx), actor: withActor(ctx) };
  return ctx;
}

const BOOTSTRAP_NOTE = 'Premier administrateur';
/** Premier démarrage : aucune personne inscrite → lien d'invitation administrateur (journalisé). */
export function ensureBootstrap(ctx) {
  const n = ctx.db.prepare('SELECT COUNT(*) n FROM users').get().n;
  // une seule invitation administrateur de démarrage à la fois, et aucune une fois qu'un compte existe ;
  // les liens créés à la main (admin.sh invite --admin, note différente) survivent aux redémarrages
  ctx.db.prepare('DELETE FROM invites WHERE make_admin = 1 AND campaign_id IS NULL AND created_by IS NULL AND used_at IS NULL AND note = ?').run(BOOTSTRAP_NOTE);
  if (n > 0) return null;
  const token = newToken(24);
  const t = now();
  ctx.db.prepare('INSERT INTO invites (token_hash, campaign_id, role, make_admin, note, created_by, created_at, expires_at) VALUES (?, NULL, ?, 1, ?, NULL, ?, ?)')
    .run(sha256(token), 'gm', BOOTSTRAP_NOTE, t, addSeconds(t, 7 * 86400));
  const url = `${ctx.config.baseUrl}/#/invite/${token}`;
  ctx.log.info(`Aucun compte : crée l'administrateur avec ce lien (valable 7 jours) → ${url}`);
  return url;
}

export async function createApp(ctx) {
  const app = express();
  app.disable('x-powered-by');
  const tp = String(ctx.config.trustProxy);
  app.set('trust proxy', /^\d+$/.test(tp) ? Number(tp) : tp === 'false' ? false : tp === 'true' ? true : tp);
  app.set('etag', 'strong');

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'media-src': ["'self'", 'blob:'],
        'worker-src': ["'self'"],
        'manifest-src': ["'self'"],
        // 4.0 (musique) : le seul cadre extérieur permis est le lecteur YouTube sans témoins de l'écran de table
        'frame-src': ["'self'", 'https://www.youtube-nocookie.com'],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
        'frame-ancestors': ["'none'"],
        // pas de form-action : la page /authorize redirige vers claude.ai après consentement
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: ctx.config.secure ? { maxAge: 31536000 } : false,
  }));
  // panneau latéral (3.0, lot 3, UX17) : la page de l'appli (« /?panneau=1 ») peut s'afficher dans un cadre de la même
  // origine (le panneau d'une autre de ses pages) ; toute autre réponse reste interdite de cadre (frame-ancestors 'none')
  app.use((req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && (req.path === '/' || req.path === '/index.html') && req.query.panneau === '1') {
      const csp = res.get('Content-Security-Policy');
      if (csp) res.set('Content-Security-Policy', csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
      res.set('X-Frame-Options', 'SAMEORIGIN');
    }
    next();
  });
  app.use(cookieParser());
  // environnement d'essai (2.7, A5) : jamais indexé par un moteur de recherche (copie des données)
  if (estEssai(ctx)) app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });

  // Connecteur Claude (MCP + OAuth) : monté avant l'API, s'il est présent
  const mcpDir = path.join(ctx.config.root, 'server', 'mcp', 'index.js');
  if (fs.existsSync(mcpDir)) {
    const mod = await import(pathToFileURL(mcpDir).href);
    await mod.mountMcp(app, ctx);
  }

  // 3.1 (lot 7, BK6) : /api/v1, API versionnée par jeton d'API personnel (server/api-v1), montée avant /api
  (await import('./api-v1/index.js')).mountApiV1(app, ctx);

  const api = express.Router();
  // 3.2 (lot 8, SV3) : temps de réponse de chaque route (motif, jamais d'identifiant), pour le tableau de bord et Prometheus
  api.use(mesurerRequetes(ctx));
  api.use(express.json({ limit: '2mb' }));
  api.use(rateLimit({ windowMs: 60_000, limit: ctx.config.apiRateLimit ?? 1200, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de requêtes. Patiente un instant.', langOf(req)) } }) }));
  api.use(csrfGuard);
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // 3.2 (lot 8, SV10) : réponses JSON bornées (avant formerNames, qui enveloppe res.json à son tour)
  api.use(bornerReponses(ctx));
  api.use(formerNames(ctx)); // 2.8 (A10) : « Ancien membre » traduit pour un lecteur anglophone
  // rejeu des écritures (Idempotency-Key) pour les utilisateurs connectés
  const idem = idempotency(ctx);
  api.use((req, res, next) => {
    if (req.method === 'GET' || !req.get('idempotency-key')) return next();
    ctx.mw.user(req, res, (err) => { if (err) req.user = null; idem(req, res, next); });
  });
  // 3.2 (lot 8, SV10) : limites par compte et par genre de route, et détection d'une lecture massive, une fois le
  // compte connu : les gardes d'identification (compte, administrateur) sont enveloppées avant le chargement des routes
  const limite = limiterCompte(ctx);
  for (const k of ['user', 'admin']) {
    const garde = ctx.mw[k];
    if (garde && !garde.limite) {
      const g = (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => garde(req, res, (/** @type {any} */ err) => (err ? next(err) : limite(req, res, next)));
      g.limite = true;
      ctx.mw[k] = g;
    }
  }
  const routesDir = path.join(ctx.config.root, 'server', 'routes');
  for (const f of fs.readdirSync(routesDir).filter((x) => x.endsWith('.js')).sort()) {
    const mod = await import(pathToFileURL(path.join(routesDir, f)).href);
    mod.default(api, ctx);
  }
  api.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: tr('Route inconnue.', langOf(req)) } }));
  app.use('/api', api);

  // Client web (fichiers statiques). Les sources (web/src) ne sont pas servies.
  const web = ctx.config.webDir;
  app.use((req, res, next) => {
    let p = req.path;
    try { p = decodeURIComponent(p); } catch { return res.status(400).end(); }
    if (p.startsWith('/src/') || p.includes('/../')) return res.status(404).end();
    // cartes des sources : seulement si SOURCE_MAPS=1 (débogage)
    if (p.endsWith('.map') && !ctx.config.serveSourceMaps) return res.status(404).end();
    // variantes précompressées du client (2.7) : servies seulement à la place du fichier, jamais telles quelles
    if (/\.(br|gz)$/.test(p)) return res.status(404).end();
    next();
  });
  // client assemblé (2.7) : versions précompressées (Brotli, gzip) selon le navigateur ; app.js, app.css et index.html
  // toujours revalidés (ETag → 304 sans corps : jamais d'ancienne version après une mise à jour), morceaux à empreinte
  // (dist/chunks) gardés un an sans revalidation (lib/precompressed.js)
  app.use('/dist', serveDist(ctx.config.webDist));
  // page d'accueil : dist/index.html (préchargement des morceaux du socle, écrit par scripts/build.mjs), sinon web/index.html.
  // Environnement d'essai (2.7, A5) : la page porte la balise du bandeau « Environnement d'essai » (lib/essai.js)
  if (estEssai(ctx)) {
    app.get(['/', '/index.html'], (req, res, next) => {
      const f = [path.join(ctx.config.webDist, 'index.html'), path.join(ctx.config.webDir, 'index.html')].find((x) => fs.existsSync(x));
      if (!f) return next();
      res.set('Cache-Control', REVALIDATE).type('html').send(pageEssai(fs.readFileSync(f, 'utf8'), metaEssai(ctx)));
    });
  }
  app.get(['/', '/index.html'], (req, res, next) => sendClientFile(req, res, next, path.join(ctx.config.webDist, 'index.html'), REVALIDATE));
  // dictionnaires d'interface : /lang/fr.json et /lang/en.json (copie de dist/i18n-<langue>.json). Chemin hors de /dist :
  // les service workers des versions 1.x et 2.0.0 ne l'interceptent pas, et ne peuvent donc pas servir l'ancien dictionnaire
  // à la nouvelle appli juste après une mise à jour (libellés bruts « fd.tab.dashboard »)
  app.get('/lang/:file', (req, res, next) => {
    const m = /^(fr|en)\.json$/.exec(req.params.file);
    if (!m) return next();
    sendClientFile(req, res, next, path.join(ctx.config.webDist, `i18n-${m[1]}.json`), REVALIDATE);
  });
  // données SRD : revalidées à chaque fois (ETag → 304) : une mise à jour des règles se voit tout de suite (le service worker garde le hors-ligne)
  app.use('/data', express.static(path.join(web, 'data'), { maxAge: 0, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  // 4.0.1 : /sw.js servi avec l'empreinte du build en tête (self.GDG_BUILD, lue dans dist/build.json), quelle que soit
  // l'adresse d'enregistrement (sw.js?v=<empreinte>) : après chaque mise à jour du serveur, le contrôle que le navigateur
  // fait à chaque visite reçoit des octets différents et installe le nouveau service worker, même sous l'adresse d'une
  // ancienne version (4.0.0 et avant). Jamais gardé en cache (no-cache, ETag → 304) ; sans build.json (développement), le
  // fichier tel quel
  const swSource = path.join(web, 'sw.js');
  const swBuild = path.join(ctx.config.webDist, 'build.json');
  let swCache = { cle: '', corps: '', etag: '' };
  app.get('/sw.js', (req, res, next) => {
    let st, sb;
    try { st = fs.statSync(swSource); } catch { return next(); }
    try { sb = fs.statSync(swBuild); } catch { sb = null; }
    const cle = `${st.mtimeMs}:${st.size}:${sb ? `${sb.mtimeMs}:${sb.size}` : '-'}`;
    if (swCache.cle !== cle) {
      let build = '';
      if (sb) { try { const v = JSON.parse(fs.readFileSync(swBuild, 'utf8'))?.version; if (typeof v === 'string' && /^[\w.-]{1,40}$/.test(v)) build = v; } catch { build = ''; } }
      const corps = (build ? `self.GDG_BUILD = ${JSON.stringify(build)};\n` : '') + fs.readFileSync(swSource, 'utf8');
      swCache = { cle, corps, etag: `"sw-${sha256(corps).slice(0, 32)}"` };
    }
    res.set('Cache-Control', 'no-cache').set('ETag', swCache.etag).type('application/javascript; charset=utf-8');
    if (req.fresh) return res.status(304).end();
    res.send(swCache.corps);
  });
  app.use(express.static(web, { index: 'index.html', maxAge: 0, setHeaders: (res, p) => { if (p.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); } }));
  app.use(errorHandler(ctx));
  app.use((req, res) => res.status(404).type('text').send(tr('Introuvable.', langOf(req))));

  purgeIdempotency(ctx);
  return app;
}
