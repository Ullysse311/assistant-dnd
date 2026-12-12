/* 4.0 (poids-2) : pont vers l'éditeur des cartes (_carte-editeur.js), chargé au premier geste qui en a besoin. La vue
   Carte, la fiche des salles (_carte-donjon.js) et la barre des étages (_carte-plan-ed.js) passent par ED, LX et GEN :
   le module s'il est là. Avant son arrivée, il n'existe aucun éditeur ouvert : ED.peekEditor rend null et ED.unannounced
   0 ; tout autre appel attend chargerEditeur() (les gestes qui ouvrent l'éditeur le font, l'écran attend son arrivée si
   un état d'édition lui parvient sans lui). Le morceau part dès que le doigt se pose sur un bouton qui y mène ; un échec
   (hors ligne sans copie, nouvelle version installée) se dit en clair, rien d'autre ne change. */
import { t } from '../core/i18n.js';
import { toast } from '../core/dom.js';
import { app } from '../core/app.js';

let mod = null;
let enCours = null; // promesse du chargement en cours : le module, ou { echec, dit } (un seul message par échec)
let attente = false;
const charger = () => import('./_carte-editeur.js');

/** true quand l'éditeur est chargé. */
export function editeurPret() { return !!mod; }

/** Charge l'éditeur (une fois) ; promesse du module, ou null après un message clair en cas d'échec.
 *  { discret } : préchargement (pas de message ; la vraie ouverture réessaiera). */
export function chargerEditeur({ discret = false } = {}) {
  if (mod) return Promise.resolve(mod);
  if (!enCours) enCours = charger().then((m) => { mod = m; return m; }, (e) => { enCours = null; return { echec: e, dit: false }; });
  return enCours.then((r) => {
    if (!r?.echec) return r;
    if (!discret && !r.dit) {
      r.dit = true;
      console.error(r.echec);
      toast(t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'app.lazy.partOffline' : 'app.lazy.partFail'), { type: 'error' });
    }
    return null;
  });
}

/** État d'édition arrivé sans l'éditeur (retour sur la vue) : l'attend puis redessine ; en cas d'échec, quitte()
 *  ramène l'écran en mode « Voir ». */
export function attendreEditeur(quitte) {
  if (attente) return;
  attente = true;
  chargerEditeur().then((m) => { attente = false; if (!m) quitte(); app.render(); });
}

// avant l'arrivée de l'éditeur : aucun éditeur n'est ouvert
const AVANT = { peekEditor: () => null, unannounced: () => 0 };
const pont = (cle) => new Proxy({}, {
  get(_, k) {
    if (mod) return mod[cle][k];
    if (cle === 'ED' && k in AVANT) return AVANT[k];
    throw new Error(`Éditeur des cartes pas encore chargé (${cle}.${String(k)})`);
  },
});
/** Fonctions de _carte-edit.js (éditeur chargé). */
export const ED = pont('ED');
/** Fonctions de _carte-lieu.js (éditeur chargé). */
export const LX = pont('LX');
/** Générateurs (shared/mapgen.js : generate, modelToData, genGrid, handmade ; éditeur chargé). */
export const GEN = new Proxy({}, {
  get(_, k) {
    if (mod) return mod[k];
    throw new Error(`Éditeur des cartes pas encore chargé (${String(k)})`);
  },
});

// boutons qui mènent à l'éditeur : le morceau part dès que le doigt s'y pose
const GESTES = new Set(['ct-mode', 'map-new', 'lieu-new', 'lieu-pin', 'lv-entrer', 'ct-png', 'ct-cell-rev', 'dj-room-edit', 'dj-reveal', 'dj-tv', 'dj-launch', 'pl-etage-new']);
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (ev) => {
    const a = ev.target.closest?.('[data-a]')?.dataset.a;
    if (GESTES.has(a)) chargerEditeur({ discret: true });
  }, { passive: true, capture: true });
}
