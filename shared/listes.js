/* Listes d'identifiants des préférences de disposition (module pur, sans DOM ni Node) : bornes, identifiant permis,
   liste propre et déplacement. 3.0 : à part de shared/layouts.js (qui les réexporte) pour que la coquille du client
   (core/shell.js, core/actions.js : écrans épinglés) n'emporte pas tout le modèle des vues dans le socle. */

/** Bornes : vues par surface, panneaux par vue, nom, taille d'un export, vues proposées par le MJ, épingles, sections. */
export const LIMITS = { views: 12, panels: 40, name: 40, bytes: 16000, templates: 8, pins: 8, sections: 30 };
/** Identifiant d'un type de panneau, d'un écran épinglé ou d'une section : minuscules, chiffres et tirets. */
export const TYPE_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** Liste d'identifiants propre (sans doublon, bornée). */
export function cleanIdList(list, max = LIMITS.sections) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((x) => typeof x === 'string' && TYPE_RE.test(x)))].slice(0, max);
}
/** Déplace un identifiant dans une liste (ordre des sections, épingles). */
export function moveInList(list, id, to) {
  const n = list.slice();
  const i = n.indexOf(id);
  if (i < 0) return n;
  n.splice(i, 1);
  n.splice(Math.max(0, Math.min(n.length, to)), 0, id);
  return n;
}
