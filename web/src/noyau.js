/* Noyau de campagne (3.0, UX13 : client trois fois plus léger). Le socle (main.js) ne porte que la coquille et les écrans
   publics (connexion, invitation, liens des courriels) ; tout ce qui demande une session arrive ici, en un morceau :
   les écrans ordinaires (src/views/_noyau.js, généré par scripts/build.mjs), les modules du tableau de bord et le moteur
   de règles du bandeau du personnage. core/app.js le charge dès qu'une session est probable (en même temps que GET
   /api/me et le dictionnaire), sinon juste après la connexion ; aucun écran de campagne ne s'affiche avant lui. */
import viewsList from './views/_noyau.js';
import widgetsList from './widgets/index.js';
import { setHudRules } from './core/hud.js';
import { derive, concentrationLabel, CONDITIONS } from '../../shared/rules/index.js';
import { wildFormOf, creatureName } from '../../shared/creatures.js';
// 3.0 (UX2) : fil d'Ariane, « Récents » et dernières visites des rubriques (points d'extension de la coquille)
import './core/fil.js';

setHudRules({ derive, concentrationLabel, CONDITIONS, wildFormOf, creatureName });

export { viewsList, widgetsList };
