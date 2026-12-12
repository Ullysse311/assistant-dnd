// Généré par scripts/build.mjs : ne pas modifier à la main.
// Noyau de campagne (3.0, UX13) : les écrans ordinaires qui demandent une session, chargés ensemble après la connexion
// (src/noyau.js). Les écrans publics (« auth: false ») restent dans le socle, les vues « export const lazy » à part.
import m0 from './accueil.js';
import m1 from './campaigns.js';
import m2 from './dashboard.js';
import m3 from './double-auth.js';
import m4 from './fiche.js';

export default [m0, m1, m2, m3, m4];
