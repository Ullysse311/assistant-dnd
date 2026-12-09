/* Annonces du combat pour les lecteurs d'écran (3.2, lot 10, UX9). Une région « journal » polie (role="log",
   aria-live="polite", hors de la vue : rien ne bouge à l'écran) reçoit les phrases de _combat-annonces-logic.js à chaque
   changement du combat vu par le joueur : début, round, à qui le tour, « C'est ton tour » (alerte du tour,
   views/_soiree.js), PV de mes combattants, combattant à terre, fin. La coquille appelle l'observateur à chaque rendu
   d'un écran de campagne (point d'extension hooks.banner, chaîné) : le combat y est déjà lu pour le bandeau de tour, donc
   aucune requête de plus. */
import { t } from '../core/i18n.js';
import { hooks as shellHooks } from '../core/shell.js';
import { instantane, annonces } from './_combat-annonces-logic.js';

const GARDE = 4; // phrases gardées dans la région (les plus anciennes partent)

/** La région des annonces (créée tôt : un lecteur d'écran ne lit que les changements d'une région déjà présente). */
function region() {
  if (typeof document === 'undefined' || !document.body) return null;
  let r = document.getElementById('sr-combat');
  if (!r) {
    r = document.createElement('div');
    r.id = 'sr-combat';
    r.className = 'sr';
    r.setAttribute('role', 'log');
    r.setAttribute('aria-live', 'polite');
    document.body.appendChild(r);
  }
  r.setAttribute('aria-label', t('a11y.cb.region')); // langue du moment
  return r;
}

/** Ajoute une phrase à la région des annonces du combat. */
export function annoncerCombat(msg) {
  const r = msg ? region() : null;
  if (!r) return;
  const p = document.createElement('p');
  p.textContent = msg;
  r.appendChild(p);
  while (r.children.length > GARDE) r.firstChild.remove();
}

let dernier = null;
let campagne = null;

/** Compare le combat vu maintenant au précédent (même campagne) et annonce ce qui a changé. */
export function observerCombat(ctx, combat, loading) {
  if (!ctx?.cid || !ctx.me || loading) return;
  const snap = instantane(combat, ctx.me.id);
  const avant = campagne === ctx.cid ? dernier : null;
  dernier = snap;
  campagne = ctx.cid;
  for (const a of annonces(avant, snap)) annoncerCombat(t(`a11y.cb.${a.cle}`, a.p));
}

/** Branche l'observateur sur la coquille (une fois, par le noyau) ; useCombat vient de views/_soiree.js. */
export function installerAnnoncesCombat(useCombat) {
  const avant = shellHooks.banner;
  shellHooks.banner = (ctx) => {
    try { if (ctx?.cid) region(); const { combat, loading } = useCombat(ctx); observerCombat(ctx, combat, loading); } catch (e) { console.error(e); }
    return avant ? avant(ctx) || '' : '';
  };
}
