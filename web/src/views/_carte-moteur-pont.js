/* 4.0 (poids-2) : pont vers le moteur de dessin des cartes, chargé à la demande (_carte-moteur.js : environ 240 Ko que le
   noyau de campagne ne porte plus). Qui dessine une carte (carte héroïque de Ce soir, encart du wiki, module « Carte »
   du tableau de bord, aperçu des apparences, vue Carte) demande moteurCarte() : le module s'il est là, sinon
   null (le cadre reste « en attente », comme pendant le calcul du dessin) et le module se charge ; arrivé, l'écran se
   redessine. Le morceau est mis de côté hors ligne par le service worker, comme les écrans à la demande ; un échec
   (hors ligne sans copie) laisse le cadre en attente et se retente au plus toutes les 15 s. */
import { app } from '../core/app.js';

let mod = null;
let enCours = null;
let echec = 0;
/** Charge le moteur (une fois) ; promesse du module, ou null en cas d'échec. */
export function chargerMoteurCarte() {
  if (mod) return Promise.resolve(mod);
  if (!enCours) {
    enCours = import('./_carte-moteur.js').then((m) => { mod = m; app.render(); return m; })
      .catch((e) => { console.error(e); enCours = null; echec = Date.now(); return null; });
  }
  return enCours;
}
/** Le moteur de dessin s'il est chargé, sinon null (il se charge, et l'écran se redessinera à son arrivée). */
export function moteurCarte() {
  if (mod) return mod;
  if (!enCours && Date.now() - echec > 15000) chargerMoteurCarte();
  return null;
}
