// Modules activables par campagne (2.6, A14) : garde côté serveur. La logique (catalogue, cascade des parents) est dans
// shared/modules.js ; ici, la lecture du réglage de la campagne et les refus. Un module éteint est REFUSÉ par le serveur
// (REST, connecteur Claude et IA passent par les mêmes services), pas seulement caché par le client ; ses données restent.
import { AppError } from './errors.js';
import { parseJson } from '../db/index.js';
import { offModules, offTypes, moduleOfType, isOn, offMessage, offCause } from '../../shared/modules.js';

const stmts = new WeakMap();
/** Réglage `modules` brut d'une campagne (lecture légère : seul ce champ du JSON des réglages). */
function modulesOf(ctx, campaignId) {
  let st = stmts.get(ctx.db);
  if (!st) { st = ctx.db.prepare("SELECT json_extract(settings, '$.modules') AS m FROM campaigns WHERE id = ?"); stmts.set(ctx.db, st); }
  const raw = campaignId ? st.get(campaignId)?.m : null;
  return raw ? { modules: parseJson(raw) } : {};
}

/** Modules éteints d'une campagne (avec la cascade des parents). */
export const campaignOff = (ctx, campaignId) => offModules(modulesOf(ctx, campaignId));
/** Types d'entrée éteints d'une campagne. */
export const campaignOffTypes = (ctx, campaignId) => offTypes(modulesOf(ctx, campaignId));
/** Le module est-il allumé dans la campagne ? */
export const moduleOn = (ctx, campaignId, id) => isOn(modulesOf(ctx, campaignId), id);

/** Erreur « module éteint » : 403, code stable `module_off`, nom du module dans `extra` (le client propose de le rallumer). */
export const moduleOffError = (id) => new AppError(403, 'module_off', offMessage(id), { module: id });

/** Refuse si le module est éteint dans la campagne de l'acteur (ou de la campagne donnée). */
export function assertModule(ctx, actorOrCampaignId, id) {
  const cid = typeof actorOrCampaignId === 'string' ? actorOrCampaignId : actorOrCampaignId?.campaignId;
  const s = modulesOf(ctx, cid);
  // le message nomme le module que le MJ a éteint (le butin, pour le marchand qui s'éteint avec lui)
  if (!isOn(s, id)) throw moduleOffError(offCause(s, id));
}
/** Refuse un type d'entrée dont le module est éteint (création, lecture d'une entrée, écriture). */
export function assertTypeOn(ctx, campaignId, type) {
  const mod = moduleOfType(type);
  if (mod) assertModule(ctx, campaignId, mod);
}
/**
 * Fragment SQL qui écarte les entrées des modules éteints (listes, recherche, livre, agenda) : '' quand rien n'est
 * éteint. Les types viennent du catalogue (identifiants connus, vérifiés), jamais d'une saisie.
 */
export function offTypesSql(ctx, campaignId, alias = 'e') {
  const types = [...campaignOffTypes(ctx, campaignId)].filter((t) => /^[a-z_]+$/.test(t));
  return types.length ? ` AND ${alias}.type NOT IN (${types.map((t) => `'${t}'`).join(',')})` : '';
}
