/* 4.0 (chantier immersion-cartes) : pont vers la vie des cartes, chargée à la demande (_carte-vie.js et sa logique :
   le poids de l'écran des cartes et de l'écran de table ne bouge pas). Au premier rendu, la carte se dessine sans sa
   vie ; le module arrivé, l'écran se redessine avec (la nuit, la pluie, les lumières). */
import { app } from '../core/app.js';

let mod = null;
let enCours = null;
/** Le module de la vie des cartes s'il est chargé (sinon il se charge, et l'écran se redessinera). */
export function vieCartes() {
  if (mod) return mod;
  if (!enCours) enCours = import('./_carte-vie.js').then((m) => { mod = m; app.render(); }).catch(() => { enCours = null; });
  return null;
}
