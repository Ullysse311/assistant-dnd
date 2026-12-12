/* 4.0 (poids-2) : éditeur des cartes, morceau à part chargé au geste par _carte-editeur-pont.js (« Dessiner »,
   « Brouillard », « Nouvelle carte », « Générer un lieu », fiche d'une salle…) : pinceaux et annulation (_carte-edit.js),
   lieux générés (_carte-lieu.js) et générateurs (shared/mapgen.js, villes, châteaux, bâtiments). La vue Carte reste
   ainsi sous son plafond de poids ; le morceau part dès que le doigt se pose sur un bouton qui y mène. */
export * as ED from './_carte-edit.js';
export * as LX from './_carte-lieu.js';
export { generate, modelToData, genGrid, handmade } from '../../../shared/mapgen.js';
