// Recherche, dés, SRD, temps réel
import * as search from '../services/search.js';
import * as dice from '../services/dice.js';
import * as sessions from '../services/sessions.js';
import * as srd from '../services/srd.js';
import * as homebrew from '../services/homebrew.js';
import { RULESET_IDS, DEFAULT_RULESET } from '../../shared/rulesets.js';
import { notFound } from '../lib/errors.js';
import { oneOf } from '../lib/validate.js';
import { userFromRequest } from '../lib/auth.js';
import { lastEventIdOf, tabOf } from '../lib/events.js';
import { healthReport } from '../services/health.js';
import { langOf } from '../lib/i18n.js';
import { rawGuide, langFor } from '../services/help.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/search', user, actor, (req, res) => {
    // 3.1 (BK7, UX11) : index étendu (commentaires, fiches des règles, contenu des fiches), fautes de frappe, extraits ;
    // filtres kinds, types, author, session ; fuzzy=0 coupe la tolérance aux fautes ; srd=0 : ni fiches des règles ni noms
    const q = req.query;
    const out = search.search(ctx, req.actor, q.q, { limit: q.limit, types: q.types, kinds: q.kinds, author: q.author, session: q.session, fuzzy: q.fuzzy, regles: q.srd !== '0', lang: langOf(req) });
    if (q.srd !== '0' && !q.session && !q.author) out.srd = homebrew.search(ctx, req.actor, q.q, { limit: 8 });
    res.json(out);
  });
  router.post('/campaigns/:cid/dice', user, actor, async (req, res) => res.status(201).json(await dice.roll(ctx, req.actor, req.body || {})));
  router.get('/campaigns/:cid/dice/stats', user, actor, (req, res) => res.json(dice.stats(ctx, req.actor, req.query)));
  // apparence des dés de chaque membre (« Mes dés », sinon une couleur libre de la palette)
  router.get('/campaigns/:cid/dice/looks', user, actor, (req, res) => res.json(dice.looks(ctx, req.actor)));
  router.get('/campaigns/:cid/dice', user, actor, (req, res) => res.json({ items: dice.recent(ctx, req.actor, { limit: req.query.limit ?? 30, mine: req.query.mine === '1' }) }));
  // 3.0 (VP36) : ralenti du soir — jets publics choisis par le MJ ou proposés (critiques, coup qui abat le plus gros
  // adversaire) ; le MJ choisit ou retire ; choisi pendant une soirée en direct, une ligne du fil le propose à tous
  router.get('/campaigns/:cid/dice/moments', user, actor, (req, res) => res.json(dice.moments(ctx, req.actor, req.query)));
  const postLive = (req) => (body, data) => { const live = sessions.live(ctx, req.actor)[0]; if (live) sessions.post(ctx, req.actor, live.id, { body, kind: 'other', visibility: 'group', data }); };
  router.put('/campaigns/:cid/dice/:id/moment', user, actor, (req, res) => res.json(dice.setMoment(ctx, req.actor, req.params.id, true, { post: postLive(req) })));
  router.delete('/campaigns/:cid/dice/:id/moment', user, actor, (req, res) => res.json(dice.setMoment(ctx, req.actor, req.params.id, false)));

  // ?ruleset=<id> (shared/rulesets.js) : données d'une autre version de règles ; SRD 5.2.1 par défaut
  const rsOf = (req) => (req.query.ruleset === undefined ? DEFAULT_RULESET : oneOf(String(req.query.ruleset), RULESET_IDS, { name: 'ruleset' }));
  router.get('/srd/search', user, (req, res) => res.json({ items: srd.search(ctx, req.query.q || '', { kind: req.query.kind, ruleset: rsOf(req), limit: Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20)) }) }));
  router.get('/srd/:kind/:id', user, (req, res) => {
    const kind = oneOf(req.params.kind, srd.KINDS, { name: 'type' });
    const ruleset = rsOf(req);
    // 4.0 : un lecteur en français reçoit aussi les textes officiels du SRD français (item.vf) et la mention française
    const lang = langOf(req);
    const rec = srd.get(ctx, kind, req.params.id, { ruleset, lang });
    if (!rec) throw notFound('Fiche SRD introuvable.');
    res.json({ kind, item: rec, ruleset, attribution: srd.attributionOf(ruleset, rec.vf ? lang : 'en') });
  });

  docsRoutes(router, ctx);

  // Bilan de santé du serveur (administrateurs) : le même que « admin.sh doctor », dans la langue du compte
  router.get('/admin/health', user, ctx.mw.admin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(healthReport(ctx, { lang: langOf(req) }));
  });

  // Flux temps réel : chaque connexion ne reçoit que ce qu'elle peut lire. 2.13 (BK1) : numéro de séquence par
  // campagne (`id:`), reprise exacte après une coupure (en-tête Last-Event-ID, ou ?lastEventId= quand le navigateur
  // rouvre lui-même le flux), ?tab= : identifiant de l'onglet (présence, services/presence.js)
  router.get('/campaigns/:cid/events', user, actor, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    // la connexion est revérifiée au ping : déconnexion, mot de passe changé ou session expirée la coupent
    const token = req.cookies?.gdg_session;
    const check = () => !!(token && userFromRequest(ctx, req)) && !!ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(req.actor.campaignId, req.actor.userId);
    const off = ctx.hub.open(req.actor, res, { check, lastEventId: lastEventIdOf(req), tab: tabOf(req), hello: { role: req.actor.role } });
    req.on('close', off);
  });
}

// Guides servis à l'interface (Markdown) : connecteur Claude, joueur, MJ (MJ ou administrateur), déploiement
// (administrateur) — en français ou en anglais. Liste, droits et lecture : services/help.js (shared/help.js).
export function docsRoutes(router, ctx) {
  router.get('/docs/:name', ctx.mw.user, (req, res) => res.json(rawGuide(ctx, req.user, req.params.name, langFor(req.user, req.query.lang))));
}
