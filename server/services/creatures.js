// Créatures du personnage (2.5, J3) : bloc de stats résolu côté serveur, droits, résumé pour qui ne voit que l'état.
// Les créatures vivent dans la fiche (sheet.creatures) et changent par les actions du moteur (creatureAdd…) : révision,
// historique, annulation. Une seule vérité pour leurs PV : la fiche (le combat et le plateau les lisent).
// Droits : le joueur de la fiche ; le MJ de la campagne aussi pour ces seules actions (il garde la main en combat).
// Bloc d'une référence : la version de règles de la campagne ou le contenu maison (services/homebrew.js getRef ; une
// fiche masquée par le MJ n'existe pas pour un joueur). Un joueur ne reçoit un bloc que s'il en voit les statistiques
// (réglage du MJ « statistiques des monstres pour les joueurs ») ou si le sort ou l'aptitude le met entre ses mains :
// une bête de la version de règles pour Find Familiar et Wild Shape, Skeleton ou Zombie pour Animate Dead.
import { forbidden, notFound } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { getRef } from './homebrew.js';
import { srdStatsRule } from '../mcp/v2.js';
import { UNDEAD_FORMS, creatureSummary } from '../../shared/creatures.js';
import { CREATURE_ACTION_NAMES } from '../../shared/rules/creatures.js';

export { CREATURE_ACTION_NAMES };
const isBeast = (b) => String(b?.ty || '').toLowerCase().startsWith('beast');

/** Le joueur peut-il recevoir ce bloc pour ce genre de créature ? */
function playerMayUse(ctx, actor, ref, kind) {
  const id = String(ref.item?.id || '');
  if (!ref.homebrew) {
    if ((kind === 'familiar' || kind === 'wildshape') && isBeast(ref.item)) return true;
    if (kind === 'undead' && UNDEAD_FORMS.includes(id)) return true;
  }
  const settings = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(actor.campaignId)?.settings) || {};
  return srdStatsRule(ctx, actor, settings).canSee(id);
}

/**
 * Arguments de creatureAdd prêts pour le moteur : le bloc d'une référence est lu ici (jamais celui du client) ; sans
 * référence, le bloc figé fourni (`stats`, créature libre) reste, borné par le moteur.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {Record<string, any>} [args]
 */
export function prepareAdd(ctx, actor, args = {}) {
  const a = { ...(args || {}) };
  delete a.block;
  if (a.ref === undefined || a.ref === null || a.ref === '') { delete a.ref; return a; }
  const ref = getRef(ctx, actor, 'monstre', String(a.ref));
  if (!ref?.item) throw notFound('Créature introuvable dans la référence de la campagne.');
  if (!actor.isGm && !playerMayUse(ctx, actor, ref, String(a.kind || 'other'))) throw forbidden('Le MJ n’a pas révélé les statistiques de cette créature : demande-lui de l’ajouter.');
  a.block = ref.item;
  a.ref = String(ref.homebrew?.id || ref.item.id || a.ref);
  delete a.stats;
  return a;
}

/** Le MJ (qui n'est pas le joueur de la fiche) peut-il faire cette action ? Seulement sur les créatures. */
export const gmMayAct = (actor, row, action) => !!actor.isGm && row && row.owner_id !== actor.userId && CREATURE_ACTION_NAMES.includes(action);

/** Résumé des créatures d'une fiche pour qui n'en voit que l'état (nom, genre, santé en mot, états). */
export function summaries(sheet, lang = 'fr') {
  const list = Array.isArray(sheet?.creatures) ? sheet.creatures : [];
  return list.map((c) => creatureSummary(c, lang));
}
