/* Prélecture (3.0, chantier qa9-vitesse, VP11 « vitesse perçue ») : l'écran visé par un lien interne (« #/… ») se prépare
   avant le clic (core/app.js prelire : son morceau, sa feuille, ses textes et ses données).
   - souris : après un court arrêt sur le lien (80 ms : un simple passage ne déclenche rien), puis au bouton enfoncé ;
   - doigt : dès qu'il se pose (le clic suit 100 à 300 ms plus tard) ;
   - clavier : au focus du lien.
   Rien en mode « économie de données », sur une connexion 2G (navigator.connection, quand le navigateur le dit) ni
   hors ligne. */
import { prelire } from './app.js';

const lienDe = (el) => el?.closest?.('a[href^="#/"]') || null;
const econome = () => {
  if (typeof navigator === 'undefined') return false;
  // 4.0 (finitions-c) : sans réseau, rien à préparer (la lecture partirait en erreur : le service worker ne rend que les
  // copies de ce qui a déjà été lu)
  if (navigator.onLine === false) return true;
  const c = navigator.connection;
  return !!c && (c.saveData === true || /(^|-)2g$/.test(c.effectiveType || ''));
};
const viser = (a, o) => { if (a && !econome() && !a.hasAttribute('download') && a.target !== '_blank') prelire(a.getAttribute('href') || '', o); };

let minuteur = null;
let installe = false;
/** Branche la prélecture sur le document (une fois). */
export function installPrelecture() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  document.addEventListener('pointerover', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    const a = lienDe(ev.target);
    if (!a) return;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => viser(a), 80);
  }, { passive: true });
  document.addEventListener('pointerout', (ev) => { if (ev.pointerType === 'mouse' && lienDe(ev.target)) clearTimeout(minuteur); }, { passive: true });
  document.addEventListener('pointerdown', (ev) => { if (ev.pointerType !== 'touch') viser(lienDe(ev.target), { doigt: true }); }, { passive: true, capture: true });
  document.addEventListener('touchstart', (ev) => viser(lienDe(ev.target), { doigt: true }), { passive: true, capture: true });
  document.addEventListener('focusin', (ev) => { if (document.documentElement.dataset.input !== 'pointer') viser(lienDe(ev.target)); });
}
