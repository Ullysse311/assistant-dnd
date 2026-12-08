/* Présence vivante (3.0, VP43) : logique pure de la barre des portraits (sans DOM, testée dans test/web).
   - une personne par membre en ligne (la présence du serveur, déjà filtrée pour ce compte : jamais l'écran précis d'un
     MJ chez un joueur, jamais une entrée illisible) ; le MJ en tête, puis par nom ;
   - portrait : celui du personnage du joueur à la session (sinon son seul personnage actif), initiales à défaut ;
   - halo « écrit » (la présence le dit) et halo « lance les dés » (un jet reçu par le flux il y a moins de HALO_DES_MS ;
     un jet secret ne part qu'au MJ et au lanceur : personne d'autre n'a son halo) ;
   - « regarde » : l'écran tel que la présence le donne, avec le nom du personnage pour une fiche (ou « ta fiche »). */
import { COLORS, playerColor, initials } from '../../../shared/board-couleurs.js';

/** Durée du halo « lance les dés » après un jet reçu. */
export const HALO_DES_MS = 2600;
/** Écrans d'un personnage (la présence donne l'identifiant du personnage). */
export const ECRANS_FICHE = Object.freeze(['fiche', 'sac', 'sorts']);

/** Couleur d'une personne (la même que son jeton et son curseur sur la carte). */
export const couleurDe = (userId) => COLORS[playerColor(userId)] || COLORS.slate;

/**
 * Modèle de la barre.
 * @param {{ users?: any[], persos?: any[], session?: any, des?: Map<string, number>, maintenant?: number }} [o]
 * @returns {Array<{ id: string, nom: string, mj: boolean, couleur: string, initiales: string, portrait: string|null, persoId: string|null,
 *   perso: string|null, ecrit: boolean, lance: boolean, ecran: null|{ view: string, id: string|null, perso: string|null, mienne: boolean } }>}
 */
export function barreModele({ users = [], persos = [], session = null, des = new Map(), maintenant = Date.now() } = {}) {
  const aLaTable = new Set(session?.data?.characters || []);
  const out = (Array.isArray(users) ? users : []).filter((u) => u && typeof u.id === 'string').map((u) => {
    const siens = persos.filter((c) => c && c.ownerId === u.id && (c.status || 'active') === 'active');
    const perso = siens.find((c) => aLaTable.has(c.id)) || (siens.length === 1 ? siens[0] : null);
    const sc = (u.screens || [])[0] || null;
    let ecran = null;
    if (sc && typeof sc.view === 'string') {
      const cible = sc.id && ECRANS_FICHE.includes(sc.view) ? persos.find((c) => c && c.id === sc.id) : null;
      ecran = { view: sc.view, id: sc.id || null, perso: cible?.name || null, mienne: !!cible?.mine };
    }
    return {
      id: u.id,
      nom: String(u.name || '?'),
      mj: !!u.gm,
      couleur: couleurDe(u.id),
      initiales: initials(perso?.name || u.name || '?'),
      portrait: perso?.portrait || null,
      persoId: perso?.id || null, // 3.1 (VP3) : portrait dessiné du personnage (core/portrait.js)
      perso: perso?.name || null,
      ecrit: Array.isArray(u.typing) && u.typing.length > 0,
      lance: (des.get(u.id) || 0) > maintenant - HALO_DES_MS,
      ecran,
    };
  });
  return out.sort((a, b) => Number(b.mj) - Number(a.mj) || a.nom.localeCompare(b.nom));
}

/**
 * Texte « où » d'une personne : { cle, vars } pour t(), ou null (écran inconnu ou tu).
 * @param {{ ecran: any }} p @param {(view: string) => string} libelle titre lisible d'une vue ('' si inconnue)
 */
export function ouTexte(p, libelle) {
  const e = p?.ecran;
  if (!e) return null;
  if (e.mienne) return { cle: 'pb.onMySheet', vars: {} };
  if (e.perso) return { cle: 'pb.onSheet', vars: { name: e.perso } };
  const l = libelle(e.view);
  return l ? { cle: 'pb.on', vars: { view: l } } : null;
}

/**
 * Curseurs encore frais d'une carte, sans le mien : [{ by, x, y, name, couleur }], les plus récents en dernier.
 * @param {Record<string, any>|null} map curseurs par personne { by: { x, y, name, at } } @param {string} [moi]
 * @param {number} [ttl] @param {number} [maintenant]
 */
export function curseursFrais(map, moi, ttl, maintenant = Date.now()) {
  if (!map || typeof map !== 'object') return [];
  return Object.entries(map)
    .filter(([by, c]) => by !== moi && c && Number.isFinite(c.x) && Number.isFinite(c.y) && maintenant - (c.at || 0) < ttl)
    .map(([by, c]) => ({ by, x: c.x, y: c.y, name: c.name || '', couleur: couleurDe(by), at: c.at }))
    .sort((a, b) => a.at - b.at);
}

/** Préférence « montrer mon curseur » par défaut : oui pour un joueur, non pour un MJ (il pourrait pointer un secret). */
export const curseurParDefaut = (role) => role === 'player';
