/* Premiers pas en bac à sable (3.2, lot 10, UX7) : logique pure partagée par le serveur (services/bacasable.js) et le
   client (core/bac-guide.js, views/_bac-hall.js). Une campagne d'essai privée par compte, marquée dans ses réglages
   (`settings.bac = { owner, role, at, fait }`, JSON existant : aucune migration) ; seul le service écrit cette clé.

   Le guide pas à pas dépend du rôle choisi à la création (joueur ou MJ) : chaque étape a un écran (`vue`) où elle se
   fait ; elle est cochée en arrivant sur cet écran ou d'un geste (« C'est fait »). Rien ici ne dépend du DOM ni de la
   base. */

/** Rôles proposés : joueur ou MJ (le compte reste seul membre dans les deux cas). */
export const BAC_ROLES = Object.freeze(['player', 'gm']);

/** Bornes : une campagne d'essai à la fois, quelques créations par jour, place et IA partagée bornées. */
export const BAC_LIMITES = Object.freeze({ parJour: 6, placeMo: 5, appelsIa: 0 });

/**
 * Étapes du guide selon le rôle. `vue` : écran où l'étape se fait (cochée en y arrivant), `cible` : élément de la
 * campagne d'essai à ouvrir (« pnj » : la fiche du PNJ, « perso » : la fiche du personnage d'exemple) ; la dernière
 * étape (fin) n'a pas d'écran : elle propose de supprimer l'essai ou de rejoindre une vraie campagne.
 */
export const ETAPES = Object.freeze({
  player: Object.freeze([
    { id: 'fiche', vue: 'fiche', cible: 'perso' },
    { id: 'des', vue: 'des' },
    { id: 'combat', vue: 'combat' },
    { id: 'pnj', vue: 'e', cible: 'pnj' },
    { id: 'carte', vue: 'carte', cible: 'carte' },
    { id: 'fin' },
  ]),
  gm: Object.freeze([
    { id: 'pnj', vue: 'e', cible: 'pnj' },
    { id: 'carte', vue: 'carte', cible: 'carte' },
    { id: 'combat', vue: 'combat' },
    { id: 'ecran', vue: 'ecran-mj' },
    { id: 'fiche', vue: 'fiche', cible: 'perso' },
    { id: 'fin' },
  ]),
});

/** Réglage « bac » d'une campagne (lu tel quel des réglages publics), ou null pour une vraie campagne. */
export function bacDe(settings) {
  const b = settings && typeof settings === 'object' ? settings.bac : null;
  return b && typeof b === 'object' && typeof b.owner === 'string' && b.owner ? b : null;
}
/** Campagne d'essai ? */
export const estBac = (settings) => !!bacDe(settings);

/** Étapes du rôle (joueur par défaut). */
export const etapesDe = (role) => ETAPES[role === 'gm' ? 'gm' : 'player'];

/** Liste d'étapes faites, nettoyée : identifiants connus du rôle, sans doublon, dans l'ordre du guide. */
export function faitesPropres(role, fait) {
  const ids = new Set(Array.isArray(fait) ? fait.map(String) : []);
  return etapesDe(role).map((e) => e.id).filter((id) => ids.has(id));
}

/**
 * Où en est le guide : { etapes: [{ ...etape, fait }], courante (première non faite, ou null), faites, total, fini }.
 */
export function avancement(bac) {
  const role = bac?.role === 'gm' ? 'gm' : 'player';
  const faites = new Set(faitesPropres(role, bac?.fait));
  const etapes = etapesDe(role).map((e) => ({ ...e, fait: faites.has(e.id) }));
  const courante = etapes.find((e) => !e.fait) || null;
  return { role, etapes, courante, faites: faites.size, total: etapes.length, fini: !courante };
}

/** Étape cochée en arrivant sur un écran (première étape non faite dont c'est l'écran), ou null. */
export function etapeDeVue(bac, vue) {
  if (!vue) return null;
  const a = avancement(bac);
  return a.etapes.find((e) => !e.fait && e.vue === vue)?.id || null;
}
