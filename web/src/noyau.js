/* Noyau de campagne (3.0, UX13 : client trois fois plus léger). Le socle (main.js) ne porte que la coquille et les écrans
   publics (connexion, invitation, liens des courriels) ; tout ce qui demande une session arrive ici, en un morceau :
   les écrans ordinaires (src/views/_noyau.js, généré par scripts/build.mjs), les modules du tableau de bord et le moteur
   de règles du bandeau du personnage. core/app.js le charge dès qu'une session est probable (en même temps que GET
   /api/me et le dictionnaire), sinon juste après la connexion ; aucun écran de campagne ne s'affiche avant lui. */
import viewsList from './views/_noyau.js';
import widgetsList from './widgets/index.js';
import { setHudRules, hudHtml, hudCharacter, hudSpaces, hudLigne, hudActions } from './core/hud.js';
import { derive, concentrationLabel, CONDITIONS } from '../../shared/rules/index.js';
import { wildFormOf, creatureName } from '../../shared/creatures.js';
// 3.0 (UX2) : fil d'Ariane, « Récents » et dernières visites des rubriques (points d'extension de la coquille)
import './core/fil.js';
import './core/coquille-table.js'; // 4.0 premium : « À la table », portrait de la carte « moi », session en cours
// 3.0 (UX3, UX4) : mises en page par palier (fiche en colonnes, wiki maître-détail, écran du MJ en grille libre)
import { watchTier } from './core/mise-en-page.js';
import { app, loadView, visite } from './core/app.js';
import { installerGestesPanneaux } from './core/gestes-panneaux.js';
// 3.0 (lot 4, ecran-cinema) : bascule en combat, ouverture de la soirée, fanfare d'un niveau gagné
import { installerCinema } from './core/cinema.js';
// 3.1 (lot 5, heros-prestige, VP24) : aux portes de la mort (fiche désaturée, battement de cœur, couleur qui revient)
import { installerPortes } from './core/portes.js';
// 3.1 (lot 6, monde-atlas, VP12, VP19) : lumière et météo du monde, fond vivant de l'accueil (chargé à la demande)
import { installerLumiere } from './core/lumiere.js';
import { userPrefs, onPrefs } from './core/prefs.js';
// 4.3 (cure du socle) : lumière qui suit le geste (VP17), encre qui sèche (VP20) et repli JavaScript du défilement des
// en-têtes (VP18), sortis du socle : ils n'agissent que sur les écrans de campagne (core/motion.js les appelait)
import { onAfterRender } from './core/motion.js';
import { installLight, relight, syncTilt } from './core/motion-lumiere.js';
import { inkPass } from './core/motion-encre.js';
import { installTableau } from './core/motion-tableau.js';
import { installRetours } from './core/motion-retours.js'; // effets visuels des gestes (VP6), PV qui changent
// 3.2 (lot 10, UX7) : bandeau du guide de la campagne d'essai, chaîné devant le bandeau de tour
import { installerGuideBac } from './views/_bac.js';
// 3.2 (lot 10, UX9) : annonces du combat pour les lecteurs d'écran (région polie), à chaque rendu d'un écran de campagne
import { installerAnnoncesCombat } from './views/_combat-annonces.js';
import { useCombat } from './views/_soiree.js';
// 4.0 (poids-3) : écrans ordinaires à la demande (Règles, Claude…) : ce qu'ils posaient en arrivant est posé ici
import { installPeek } from './views/_peek.js';
import './views/_commande-ia.js'; // R23 (chantier J) : commande inconnue de la barre → Claude propose une commande
import './views/_recherche-raccourci.js'; // raccourci « / » : la recherche depuis tout écran de la campagne
// 2.13 (BK1) : présence (écran de l'onglet, « … écrit ») et gestes en direct sur la carte ; 4.3 (cure du socle) : sortie
// du socle, elle n'agit que dans une campagne (flux de la campagne ouvert après le noyau ; rattrapage dans le module)
import './views/_presence.js';
// 4.0 (poids-3) : sortis du socle (le premier affichage n'en a pas besoin), la marge du noyau les reçoit : réglages des
// courriels (actions mail-* : adresse, résumé, essai, invitation) ; la double authentification (réglages, activation
// obligatoire) y est déjà par views/double-auth.js. Ils ne pèsent ainsi ni sur le socle ni sur l'écran Réglages.
import './views/_courriels.js';
// page « module désactivé » (hooks.moduleOff, action mod-on) : seulement sur un écran de campagne, donc après le noyau
import './views/_modules.js';
// visite des nouveautés (core/tour.js) : seulement sur un écran de campagne, rejouable par l'action « tour-open » (menu
// de l'en-tête, Aide), donc avec le noyau
import { maybeTour, openTour } from './core/tour.js';
import { registerGlobalActions } from './core/actions.js';
import { hooks as shellHooks } from './core/shell.js';
// 4.3 (cure du socle) : version de règles de la campagne affichée (et sa table, shared/rulesets.js), sortie du socle
import { setCampaignRuleset, refResolver } from './core/ruleset.js';

setHudRules({ derive, concentrationLabel, CONDITIONS, wildFormOf, creatureName });
// 4.3 (cure du socle) : le bandeau du personnage (core/hud.js) et ses actions arrivent avec le noyau, plus dans le socle
shellHooks.hud = { html: hudHtml, character: hudCharacter, spaces: hudSpaces, ligne: hudLigne };
registerGlobalActions(hudActions);
shellHooks.regles = { campagne: setCampaignRuleset, resolveur: refResolver };
watchTier(() => app.render());
// 3.0 (lot 3, UX5 + UX17) : gestes tactiles, menu contextuel, panneau latéral (à la demande) et fenêtres synchronisées
installerGestesPanneaux();
installerCinema();
installerPortes();
installerLumiere();
installLight();
installTableau();
installRetours();
onAfterRender(() => relight());
onAfterRender((root) => inkPass(root));
const inclinaison = () => syncTilt(userPrefs().tiltLight);
onPrefs(inclinaison); inclinaison();
installerGuideBac();
installerAnnoncesCombat(useCombat);
// visite des nouveautés au premier écran de campagne (core/app.js), et l'action qui la rejoue
visite.peutEtre = maybeTour;
registerGlobalActions({ 'tour-open': () => openTour() });
// aperçus des règles partout (info-bulles, fiche complète au téléphone) ; le corps détaillé d'une fiche vient de l'écran
// Règles (views/regles.js, à la demande), chargé à la première fiche complète ouverte (sinon le texte de la fiche)
installPeek({ body: async (ctx, kind, id, x) => (await loadView('regles'))?.peekBody?.(ctx, kind, id, x) });
// 3.1 (lot 5, heros-prestige, JO6) : mode débutant, son écran (views/debutant.js, code, styles et textes) chargé à la
// demande quand la préférence du compte est active ; une fois là, il suit lui-même les réglages (et la coupure)
const debutant = () => { if (userPrefs().beginner) loadView('debutant').then((v) => v?.sync?.()).catch(console.error); };
onPrefs(debutant); debutant();

export { viewsList, widgetsList };
