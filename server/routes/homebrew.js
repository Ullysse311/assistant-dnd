// Contenu maison de la campagne (versions de règles, lot 2) et référence fusionnée (version de règles + maison).
// Lecture : membres (brouillons : MJ) ; écriture, import, export : MJ ou administrateur (services/homebrew.js).
import * as hb from '../services/homebrew.js';
import { notFound } from '../lib/errors.js';
import { langOf } from '../lib/i18n.js';
import { parseJson } from '../db/index.js';
import { srdStatsRule } from '../mcp/v2.js';
import { rattacher } from '../services/maison-fiche.js';

// 4.0 (atelier-import) : une sous-classe ou un sort maison créé, modifié ou importé : les personnages qui portaient déjà son
// nom s'y rattachent, et les sorts toujours préparés arrivent sur les fiches (services/maison-fiche.js) ; `linked` = fiches
// mises à jour
const LIES = new Set(['sousclasse', 'sort']);
async function lier(ctx, actor, kinds) {
  if (!actor.isGm && !actor.user?.isAdmin) return 0;
  if (!kinds.some((k) => LIES.has(k))) return 0;
  return (await rattacher(ctx, actor)).characters;
}

/**
 * Monstres maison et réglage du MJ « statistiques des monstres pour les joueurs » (settings.srdStats) : comme pour les
 * monstres du SRD dans l'appli, un joueur ne reçoit les statistiques d'un monstre maison que s'il les voit (toujours, ou
 * créature révélée) ; sinon le nom, la taille et le type. Le MJ voit tout.
 */
function gate(ctx, actor) {
  if (actor.isGm) return (kind, item) => item;
  const settings = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(actor.campaignId)?.settings) || {};
  const rule = srdStatsRule(ctx, actor, settings);
  return (kind, item) => (kind !== 'monstre' || rule.canSee(item.id) ? item : { id: item.id, n: item.n, fr: item.fr, sz: item.sz, ty: item.ty, hb: true, statsHidden: true });
}

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid';
  router.get(`${base}/homebrew`, user, actor, (req, res) => {
    const g = gate(ctx, req.actor);
    res.json({ items: hb.list(ctx, req.actor, { kind: req.query.kind }).map((x) => ({ ...x, data: g(x.kind, x.data) })), only: hb.onlyKinds(ctx, req.actor.campaignId) });
  });
  router.get(`${base}/homebrew/index`, user, actor, (req, res) => {
    // monstre maison dont le joueur ne voit pas les statistiques : pas de FP dans l'index (sous-titre, filtres)
    const g = gate(ctx, req.actor);
    const items = hb.indexRows(ctx, req.actor).map((r) => (r.kind === 'monstre' && g('monstre', { id: r.id }).statsHidden ? hb.hideStatsRow(r) : r));
    res.json({ items, only: hb.onlyKinds(ctx, req.actor.campaignId) });
  });
  router.get(`${base}/homebrew/export`, user, actor, (req, res) => {
    res.set('Content-Disposition', 'attachment; filename="contenu-maison.json"');
    res.json(hb.exportAll(ctx, req.actor));
  });
  router.post(`${base}/homebrew/import`, user, actor, async (req, res) => {
    const out = hb.importItems(ctx, req.actor, req.body || {});
    const items = Array.isArray(req.body) ? req.body : Array.isArray(req.body?.items) ? req.body.items : [];
    res.json({ ...out, linked: await lier(ctx, req.actor, items.map((x) => x?.kind)) });
  });
  router.get(`${base}/homebrew/:id`, user, actor, (req, res) => { const x = hb.get(ctx, req.actor, req.params.id); res.json({ ...x, data: gate(ctx, req.actor)(x.kind, x.data) }); });
  router.post(`${base}/homebrew`, user, actor, async (req, res) => {
    const x = hb.create(ctx, req.actor, req.body || {});
    res.status(201).json({ ...x, linked: await lier(ctx, req.actor, [x.kind]) });
  });
  router.patch(`${base}/homebrew/:id`, user, actor, async (req, res) => {
    const x = hb.update(ctx, req.actor, req.params.id, req.body || {});
    res.json({ ...x, linked: await lier(ctx, req.actor, [x.kind]) });
  });
  router.delete(`${base}/homebrew/:id`, user, actor, (req, res) => res.json(hb.remove(ctx, req.actor, req.params.id)));
  // référence de la campagne : recherche et fiche (version de règles de la campagne + contenu maison)
  router.get(`${base}/reference/search`, user, actor, (req, res) => res.json({ items: hb.search(ctx, req.actor, req.query.q || '', { kind: req.query.kind, limit: req.query.limit }) }));
  // fiche masquée par le MJ (settings.hiddenRefs) : un joueur reçoit 404 « ref_hidden », le MJ la fiche marquée hidden
  router.put(`${base}/reference/:kind/:id/hidden`, user, actor, (req, res) => res.json(hb.setHidden(ctx, req.actor, req.params.kind, req.params.id, req.body?.hidden ?? true)));
  router.get(`${base}/reference/:kind/:id`, user, actor, (req, res) => {
    const r = hb.getRef(ctx, req.actor, req.params.kind, req.params.id, { throwHidden: true, lang: langOf(req) });
    if (!r) throw notFound('Fiche introuvable.');
    res.json(r.homebrew ? { ...r, item: gate(ctx, req.actor)(r.kind, r.item) } : r);
  });
}
