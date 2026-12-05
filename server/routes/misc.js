// Recherche, dés, SRD, temps réel
import * as search from '../services/search.js';
import * as dice from '../services/dice.js';
import * as srd from '../services/srd.js';
import * as homebrew from '../services/homebrew.js';
import { RULESET_IDS, DEFAULT_RULESET } from '../../shared/rulesets.js';
import { notFound } from '../lib/errors.js';
import { oneOf } from '../lib/validate.js';
import { userFromRequest } from '../lib/auth.js';
import { healthReport } from '../services/health.js';
import { langOf } from '../lib/i18n.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/search', user, actor, (req, res) => {
    const out = search.search(ctx, req.actor, req.query.q, { limit: Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 30)), types: req.query.types });
    if (req.query.srd !== '0') out.srd = homebrew.search(ctx, req.actor, req.query.q, { limit: 8 });
    res.json(out);
  });
  router.post('/campaigns/:cid/dice', user, actor, async (req, res) => res.status(201).json(await dice.roll(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/dice/stats', user, actor, (req, res) => res.json(dice.stats(ctx, req.actor, req.query)));
  router.get('/campaigns/:cid/dice', user, actor, (req, res) => res.json({ items: dice.recent(ctx, req.actor, { limit: req.query.limit ?? 30, mine: req.query.mine === '1' }) }));

  // ?ruleset=<id> (shared/rulesets.js) : données d'une autre version de règles ; SRD 5.2.1 par défaut
  const rsOf = (req) => (req.query.ruleset === undefined ? DEFAULT_RULESET : oneOf(String(req.query.ruleset), RULESET_IDS, { name: 'ruleset' }));
  router.get('/srd/search', user, (req, res) => res.json({ items: srd.search(ctx, req.query.q || '', { kind: req.query.kind, ruleset: rsOf(req), limit: Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20)) }) }));
  router.get('/srd/:kind/:id', user, (req, res) => {
    const kind = oneOf(req.params.kind, srd.KINDS, { name: 'type' });
    const ruleset = rsOf(req);
    const rec = srd.get(ctx, kind, req.params.id, { ruleset });
    if (!rec) throw notFound('Fiche SRD introuvable.');
    res.json({ kind, item: rec, ruleset, attribution: srd.attributionOf(ruleset) });
  });

  docsRoutes(router, ctx);

  // Bilan de santé du serveur (administrateurs) : le même que « admin.sh doctor », dans la langue du compte
  router.get('/admin/health', user, ctx.mw.admin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(healthReport(ctx, { lang: langOf(req) }));
  });

  // Flux temps réel : chaque connexion ne reçoit que ce qu'elle peut lire
  router.get('/campaigns/:cid/events', user, actor, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ campaignId: req.actor.campaignId, role: req.actor.role })}\n\n`);
    // la connexion est revérifiée au ping : déconnexion, mot de passe changé ou session expirée la coupent
    const token = req.cookies?.gdg_session;
    const check = () => !!(token && userFromRequest(ctx, req)) && !!ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(req.actor.campaignId, req.actor.userId);
    const off = ctx.hub.add(req.actor, res, { check });
    req.on('close', off);
  });
}

// Guides servis à l'interface (Markdown) : connecteur Claude, déploiement, joueur — en français ou en anglais
const DOCS = { connecteur: { fr: 'CONNECTEUR_CLAUDE.md', en: 'CONNECTOR_CLAUDE.en.md' }, joueur: { fr: 'GUIDE_JOUEUR.md', en: 'PLAYER_GUIDE.en.md' }, mj: { fr: 'GUIDE_MJ.md', en: 'GM_GUIDE.en.md' }, deploiement: { fr: 'GUIDE_DEPLOIEMENT.md', en: 'DEPLOYMENT_GUIDE.en.md' } };
export function docsRoutes(router, ctx) {
  router.get('/docs/:name', ctx.mw.user, async (req, res) => {
    const d = Object.hasOwn(DOCS, req.params.name) ? DOCS[req.params.name] : null;
    if (!d) throw notFound('Guide introuvable.');
    const lang = req.query.lang === 'en' || (req.query.lang !== 'fr' && req.user.lang === 'en') ? 'en' : 'fr';
    const fsm = await import('node:fs');
    const pathm = await import('node:path');
    for (const f of [d[lang], d.fr]) {
      const p = pathm.join(ctx.config.root, 'docs', f);
      if (fsm.existsSync(p)) return res.json({ name: req.params.name, lang: f === d[lang] ? lang : 'fr', markdown: fsm.readFileSync(p, 'utf8').replace(/https:\/\/<(?:adresse-du-grimoire|grimoire-address|your-grimoire[a-z-]*)>/g, ctx.config.baseUrl) });
    }
    throw notFound('Guide introuvable.');
  });
}
