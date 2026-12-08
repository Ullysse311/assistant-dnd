/* Gestes, panneau latéral et seconde fenêtre (3.0, lot 3, UX5 + UX17 ; chantier gestes-panneaux) : branchés par le noyau
   de campagne (src/noyau.js), jamais par le socle. Le panneau latéral (core/panneau.js) n'est chargé qu'au premier besoin
   (import()) : préférence « ouvert » à rétablir, Maj+clic ou Maj+Entrée sur un lien, « Ouvrir à côté » d'un menu ou d'un
   aperçu, palette de commandes (UX1). */
import { installGestes, etatGestes } from './gestes.js';
import { installFenetres, enPanneau, etatFenetres } from './fenetres.js';
import { userPrefs, onPrefs, getMe } from './prefs.js';
import { onRoute } from './router.js';
import { cibleDeLien, cleanPanneau, PANNEAU } from '../../../shared/panneau.js';

let charge = null;
/** Module du panneau latéral, chargé une fois. */
export const modulePanneau = () => (charge ||= import('./panneau.js').then((m) => { m.installPanneau(); return m; }));

/**
 * Ouvre une cible dans le panneau latéral (export pour la palette de commandes, UX1) : { type: 'entry'|'npc'|'character'|
 * 'rule', id } (règle : id « genre:id » ou { type: 'rule', kind, id }). Rend une promesse : vrai si le panneau l'affiche,
 * faux si l'écran est trop étroit (on va alors à l'écran visé) ou la cible invalide.
 */
export const ouvrirPanneau = (o, opts) => modulePanneau().then((m) => m.ouvrirPanneau(o, opts));

const panneauPossible = () => enPanneau() || (typeof innerWidth === 'number' && innerWidth >= PANNEAU.ecranMin);
/** Lien interne qui peut s'ouvrir à côté (page du wiki, fiche, règle), sinon null. */
function lienCote(el) {
  const a = el instanceof Element ? el.closest('a[href^="#/"]') : null;
  if (!a || a.closest('#panneau-gp .gp-pn-h')) return null;
  const c = cibleDeLien(a.getAttribute('href'));
  return c ? { a, c } : null;
}

let installe = false;
/** Écoutes uniques, dans chaque fenêtre de l'appli et dans le panneau. */
export function installerGestesPanneaux() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  installGestes();
  installFenetres();
  // tests de bout en bout (« ?e2e=1 » : window.__GDG posé par main.js) : état des gestes, des fenêtres et du panneau
  if (typeof window !== 'undefined' && window.__GDG) {
    window.__GDG.gp = { ouvrirPanneau, etatGestes, etatFenetres, etatPanneau: () => modulePanneau().then((m) => m.etatPanneau()), charge: () => !!charge };
  }
  // Maj+clic (sinon : nouvelle fenêtre du navigateur) et Maj+Entrée sur un lien : à côté
  window.addEventListener('click', (e) => {
    if (!e.shiftKey || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !panneauPossible()) return;
    const l = lienCote(e.target);
    if (!l) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ouvrirPanneau(l.c, { cid: l.c.cid });
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !panneauPossible()) return;
    const l = lienCote(document.activeElement);
    if (!l) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ouvrirPanneau(l.c, { cid: l.c.cid });
  }, true);
  if (enPanneau()) { modulePanneau(); return; }
  // panneau resté ouvert (préférence du compte) : rétabli au chargement de la page, une fois (ce qu'une autre fenêtre
  // fait de son panneau ensuite ne rouvre pas celui-ci)
  let decide = false;
  const peutEtre = () => {
    if (decide || charge || !getMe() || !panneauPossible()) return;
    decide = true;
    const p = cleanPanneau(userPrefs().panneau);
    if (p.ouvert && p.onglets.length) modulePanneau();
  };
  onPrefs(peutEtre);
  onRoute(peutEtre);
  if (typeof addEventListener === 'function') addEventListener('resize', peutEtre);
  peutEtre();
}
