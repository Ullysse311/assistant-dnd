/* Mises en page par largeur d'écran (3.0, UX3 et UX4). Chargé avec le noyau de campagne.
   - Paliers : téléphone (< 768 px), tablette (768 à 1179 px), PC (≥ 1180 px) ; « téléphone en paysage » : moins de
     500 px de haut, plus large que haut (combat et carte gardent leur barre d'outils sur le côté).
   - Les vues qui changent de structure selon le palier (fiche en colonnes, wiki maître-détail, écran du MJ en grille
     libre) lisent tier() pendant leur rendu ; un changement de palier (fenêtre redimensionnée, tablette tournée)
     redessine l'écran une fois (watchTier), sans attendre une autre action.
   - Logique de choix sans DOM (tierOf, ficheColumns, wikiSplit) : testée sous Node (test/web/mise-en-page.test.js). */

/** Largeurs de passage (px) : tablette, PC. */
export const BREAKS = Object.freeze({ tablet: 768, pc: 1180 });

/** Palier d'une fenêtre : 'phone' | 'tablet' | 'pc'. */
export function tierOf(w, h = 0) {
  const width = Number(w) || 0;
  if (width >= BREAKS.pc) return 'pc';
  // téléphone en paysage (844 × 390) : reste « téléphone » (une colonne, outils sur le côté), pas « tablette »
  if (width >= BREAKS.tablet && !(Number(h) > 0 && Number(h) < 500)) return 'tablet';
  return 'phone';
}
/** Téléphone tenu en paysage : peu de hauteur, plus large que haut. */
export const isLandscapePhone = (w, h) => Number(h) > 0 && Number(h) < 500 && Number(w) > Number(h) && Number(w) < BREAKS.pc;

const win = () => (typeof window !== 'undefined' ? window : null);
/** Palier de la fenêtre courante ('phone' sous Node). */
export function tier() {
  const w = win();
  return w ? tierOf(w.innerWidth, w.innerHeight) : 'phone';
}

/* ------------------------------------------------------------ fiche (UX3 : au PC, UX4 : deux colonnes à la tablette)
   Les sections gardent leurs éléments et attributs ; seule leur place change. Dans chaque colonne, l'ordre choisi par le
   joueur (« Réorganiser la fiche ») est respecté. Une section inconnue (ajoutée plus tard) va dans la colonne des
   actions. 4.0 premium (premium-finitions, prototype 02-fiche-atlas-jour) : au PC, les vitaux en rangée, la bande des
   six caractéristiques sur toute la largeur, puis deux colonnes (compétences et détail | attaques, ressources, sorts,
   équipement) au lieu de trois colonnes étroites. */
/** Colonne de chaque section de la fiche (tablette) : identité et caractéristiques ; combat et actions ; sorts et sac. */
export const FICHE_COLS = Object.freeze({
  abil: 'id', skills: 'id', bonuses: 'id', details: 'id', feats: 'id', xp: 'id', chron: 'id',
  atks: 'combat', actfeats: 'combat', rest: 'combat', creatures: 'combat', say: 'combat',
  magic: 'sac', res: 'sac', equip: 'sac',
});
/** Place de chaque section au PC : la bande des caractéristiques, la colonne de gauche (compétences et détail), celle de droite. */
export const FICHE_PC = Object.freeze({
  abil: 'bande', skills: 'id', bonuses: 'id', details: 'id', feats: 'id', xp: 'id', chron: 'id',
  atks: 'combat', res: 'combat', actfeats: 'combat', magic: 'combat', equip: 'combat', rest: 'combat', creatures: 'combat', say: 'combat',
});
/** Ordre par défaut dans les colonnes (tant que le joueur n'a pas réordonné sa fiche) : caractéristiques avant l'XP. */
const COL_ORDER = ['abil', 'skills', 'feats', 'bonuses', 'details', 'xp', 'chron', 'atks', 'actfeats', 'rest', 'say', 'creatures', 'magic', 'res', 'equip'];
/** Au PC, colonne de droite comme le prototype : attaques, ressources, aptitudes, sorts, équipement, puis le reste. */
const PC_ORDER = ['abil', 'skills', 'feats', 'bonuses', 'details', 'xp', 'chron', 'atks', 'res', 'actfeats', 'magic', 'equip', 'rest', 'creatures', 'say'];
/**
 * Répartit les sections (identifiants, dans l'ordre du joueur) en colonnes selon le palier :
 * PC → [bande des caractéristiques, compétences et détail, actions, sorts et sac] ; tablette → [combat puis sorts et
 * sac, identité] ; téléphone → null (une colonne, ordre inchangé). custom : le joueur a choisi un ordre (gardé dans
 * chaque colonne) ; sinon, l'ordre propre aux colonnes.
 */
export function ficheColumns(t, ids, { custom = false } = {}) {
  if (t !== 'pc' && t !== 'tablet') return null;
  const ordre = t === 'pc' ? PC_ORDER : COL_ORDER;
  const rank = (id) => { const i = ordre.indexOf(id); return i < 0 ? ordre.length : i; };
  const list = custom ? ids : [...ids].sort((a, b) => rank(a) - rank(b));
  if (t === 'pc') {
    const de = (col) => list.filter((id) => (FICHE_PC[id] || 'combat') === col);
    return [{ id: 'bande', ids: de('bande') }, { id: 'id', ids: de('id') }, { id: 'combat', ids: de('combat') }];
  }
  const of = (col) => list.filter((id) => (FICHE_COLS[id] || 'combat') === col);
  return [{ id: 'combat', ids: [...of('combat'), ...of('sac')] }, { id: 'id', ids: of('id') }];
}

/* ------------------------------------------------------------ wiki (UX3 : maître-détail au PC, UX4 : à la tablette)
   À partir de la tablette, l'adresse d'une entrée (#/c/<cid>/wiki/<id>) montre la liste à gauche (recherche et filtres
   gardés) et l'entrée à droite ; au téléphone, l'entrée seule, comme avant. La route générique « e » (lien d'une autre
   rubrique : note, quête…) reste une page seule. */
export const wikiSplit = (t, viewId) => viewId === 'wiki' && (t === 'pc' || t === 'tablet');

/* ------------------------------------------------------------ redessin au changement de palier */
let watching = null;
/** Attente (ms) avant de redessiner : un palier qui revient aussitôt (capture d'écran, fenêtre qu'on redimensionne) ne redessine pas. */
export const TIER_SETTLE_MS = 150;
/**
 * Redessine (render) quand la fenêtre change de palier, une fois le palier stable. Une seule écoute par page.
 * Un formulaire de l'écran en cours de saisie (champ modifié depuis le dernier rendu : `data-saisie`) n'est pas redessiné :
 * un rendu remettrait ses listes et ses cases à la valeur enregistrée ; le prochain rendu prendra le nouveau palier.
 */
export function watchTier(render) {
  const w = win();
  if (!w || watching || typeof w.matchMedia !== 'function') return;
  let last = tier();
  let timer = 0;
  const d = w.document;
  const saisie = (e) => { const f = e.target?.closest?.('#view form'); if (f && !f.hasAttribute('data-saisie')) f.setAttribute('data-saisie', ''); };
  d?.addEventListener?.('input', saisie, true);
  d?.addEventListener?.('change', saisie, true);
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const t = tier();
      if (t === last) return;
      last = t;
      if (d?.querySelector?.('#view form[data-saisie]')) return;
      render();
    }, TIER_SETTLE_MS);
  };
  watching = [`(min-width: ${BREAKS.tablet}px)`, `(min-width: ${BREAKS.pc}px)`, '(max-height: 499px)'].map((q) => {
    const m = w.matchMedia(q);
    m.addEventListener?.('change', check);
    return m;
  });
}
