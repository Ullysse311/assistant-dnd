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
import { installerGestesPanneaux } from './core/gestes-panneaux.js';

setHudRules({ derive, concentrationLabel, CONDITIONS, wildFormOf, creatureName });
// 3.0 (lot 3, UX5 + UX17) : gestes tactiles, menu contextuel, panneau latéral (à la demande) et fenêtres synchronisées
installerGestesPanneaux();

export { viewsList, widgetsList };
