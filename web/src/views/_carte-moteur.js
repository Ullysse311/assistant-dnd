/* 4.0 (poids-2) : moteur de dessin des cartes (mapSvg et ses dessins : souterrains, régions, villes, bâtiments, papier,
   brouillard, habillage), morceau à part chargé à la demande par _carte-moteur-pont.js : carte héroïque de Ce soir,
   encart de carte du wiki, module « Carte » du tableau de bord, aperçu des apparences des Réglages, et la vue Carte
   elle-même (elle le demande dès son arrivée : l'écran s'affiche, la carte le rejoint un instant après). L'éditeur
   (_carte-editeur.js) et l'écran de table l'importent directement (_carte-render.js). */
export { mapSvg, SVG_RULES } from './_carte-render.js';
export { habillageHtml } from './_carte-habillage.js';
export { varsVille } from '../../../shared/ville-encres.js';
