// Vues personnalisées (2.2) : vues proposées par le MJ au groupe et validation d'une vue importée.
// Les vues de chacun vivent dans ses préférences de campagne (memberships.prefs, nettoyées par sanitizeLayoutPrefs) :
// le MJ ne les lit ni ne les modifie jamais. Il peut seulement proposer des vues modèles, rangées dans les réglages de la
// campagne (settings.layoutTemplates, jamais servis avec la campagne : GET …/layouts/templates), que chacun copie chez lui.
import { bad, forbidden, notFound } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { newId, now } from '../lib/ids.js';
import { SURFACES, LIMITS, parseView } from '../../shared/layouts.js';

/** Message (en français, traduit à la sortie par lib/i18n.js) d'une erreur de lecture de vue. */
function viewError(r) {
  switch (r.error) {
    case 'json': return bad('Vue : JSON illisible.', 'bad_view');
    case 'big': return bad(`Vue trop volumineuse (${Math.round(LIMITS.bytes / 1000)} Ko au plus).`, 'too_large');
    case 'surface': return bad('Cette vue est faite pour un autre écran.', 'bad_view');
    case 'empty': return bad('Vue vide : aucun panneau.', 'bad_view');
    case 'panels': return bad(`Vue : ${LIMITS.panels} panneaux au plus.`, 'bad_view');
    case 'panel': return bad('Vue : panneau inconnu ou mal formé.', 'bad_view');
    default: return bad('Ce fichier n’est pas une vue du Grimoire.', 'bad_view');
  }
}
/** Vue validée (stricte) : { surface, name, layout, cols, widgets }, ou erreur 400. */
export function checkView(input, surface) {
  const r = parseView(input, { surface });
  if (r.error) throw viewError(r);
  return r.view;
}

const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
const templatesOf = (ctx, cid) => (Array.isArray(settingsOf(ctx, cid).layoutTemplates) ? settingsOf(ctx, cid).layoutTemplates : []);
function saveTemplates(ctx, actor, list) {
  const s = settingsOf(ctx, actor.campaignId);
  s.layoutTemplates = list;
  ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson(s), actor.campaignId);
  // les écrans ouverts relisent la liste (core/store.js : événement « campaign »)
  ctx.hub?.publish(actor.campaignId, { kind: 'campaign', id: actor.campaignId, action: 'updated' });
}
const pub = (t) => ({ id: t.id, surface: t.surface, name: t.name, note: t.note || '', view: t.view, by: t.by, byName: t.byName, at: t.at });

/** Vues proposées par le MJ. Un joueur ne voit que celles du tableau de bord (l'écran du MJ n'est pas pour lui). */
export function listTemplates(ctx, actor) {
  return templatesOf(ctx, actor.campaignId).filter((t) => actor.isGm || t.surface === 'dashboard').map(pub);
}

/** Le MJ propose une vue au groupe : { surface, name, note?, view } (view : la vue exportée). */
export function proposeTemplate(ctx, actor, body = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ propose une vue au groupe.');
  const surface = oneOf(body.surface ?? 'dashboard', SURFACES, { name: 'écran' });
  const view = checkView(body.view, surface);
  const name = str(body.name ?? view.name, { name: 'nom', min: 1, max: LIMITS.name });
  const note = str(body.note ?? '', { name: 'note', max: 200 });
  const list = templatesOf(ctx, actor.campaignId);
  if (list.length >= LIMITS.templates) throw bad(`Vues proposées : ${LIMITS.templates} au plus, retire-en une d’abord.`, 'too_many');
  const t = { id: newId(), surface, name, note, view: { layout: view.layout, cols: view.cols, widgets: view.widgets }, by: actor.userId, byName: actor.user?.displayName || '', at: now() };
  saveTemplates(ctx, actor, [...list, t]);
  return pub(t);
}

/** Le MJ retire une vue proposée (les copies déjà faites par les joueurs restent les leurs). */
export function removeTemplate(ctx, actor, id) {
  if (!actor.isGm) throw forbidden('Seul le MJ propose une vue au groupe.');
  const list = templatesOf(ctx, actor.campaignId);
  if (!list.some((t) => t.id === id)) throw notFound('Vue proposée introuvable.');
  saveTemplates(ctx, actor, list.filter((t) => t.id !== id));
  return { ok: true };
}

/** Vérifie une vue à importer (JSON collé ou fichier) : { view } nettoyée, ou erreur 400 traduite. */
export function checkImport(ctx, actor, body = {}) {
  const surface = oneOf(body.surface ?? 'dashboard', SURFACES, { name: 'écran' });
  if (surface === 'ecranMj' && !actor.isGm) throw forbidden('Réservé au MJ.');
  return { view: checkView(body.json !== undefined ? body.json : body.view, surface) };
}
