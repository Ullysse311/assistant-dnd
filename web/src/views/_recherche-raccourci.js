/* Raccourci « / » (2.x ; 4.0, chantier poids-3 : sorti de views/recherche.js, chargé à la demande, pour qu'il marche dès
   l'arrivée dans la campagne) : ouvre la recherche (ou y place le curseur) depuis n'importe quel écran de la campagne.
   Traité juste après les autres écouteurs : si un écran l'a déjà pris (barre de commande de « Mon espace »), on s'efface.
   Importé par src/noyau.js. */
import { views } from '../core/app.js';
import { go, href, route } from '../core/router.js';
import { topSheet } from '../core/dom.js';

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.defaultPrevented) return;
    const a = document.activeElement;
    if (a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable)) return;
    if (topSheet() || document.querySelector('dialog[open]')) return;
    const r = route();
    if (r.name !== 'campaign' || !views.has('recherche')) return;
    setTimeout(() => {
      if (ev.defaultPrevented) return;
      if (r.view === 'recherche') document.getElementById('wk-sq')?.focus();
      else go(href({ cid: r.cid, view: 'recherche' }));
    }, 0);
  });
}
