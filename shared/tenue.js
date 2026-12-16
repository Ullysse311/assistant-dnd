/* Campagne tenue par les joueurs (4.0, chantier table-joueurs). Module pur, partagé par le serveur, le client et le
   connecteur (aucun DOM, aucun accès à Node).

   - Réglage `settings.tenue = 'joueurs'` (absent : mode normal, avec un MJ sur l'appli). Écrit seulement par
     services/tablejoueurs.js (création entre joueurs, bascule), jamais par le PATCH des réglages.
   - Organisateurs : `settings.organisateurs = [userId]` (membres au rôle `player`). Personne n'a le rôle `gm` dans une
     campagne tenue par les joueurs : aucune lecture réservée au MJ (entrées « gm », partage `share_gm`, fil « Au MJ »,
     chuchotements) ne s'ouvre à quiconque, par construction.
   - MJ nommé sans compte : `settings.mjHors` (texte libre, 80 caractères), montré sur la couverture et dans le journal.
   - Gestes « comme un MJ » : liste blanche GESTES, lue par `peutCommeMj` (server/lib/perms.js) ; un geste absent de la
     liste reste réservé au MJ (outil du MJ caché dans une campagne entre joueurs).
   - 4.3 (table-joueurs-complete) : la table de jeu entre joueurs (écran de table, jets annoncés, régie, son et musique)
     s'ouvre aux organisateurs, sans jamais rien montrer que le groupe ne voit déjà.
   - Télécommande du conteur (après la 4.3.1, geste `telecommande`) : un organisateur donne au MJ hors de l'appli un lien
     d'un soir, sans compte, borné à ces mêmes gestes de la table (shared/telecommande.js). */

export const TENUE_JOUEURS = 'joueurs';
export const MJ_HORS_MAX = 80;
export const ORGANISATEURS_MAX = 10;

/**
 * Liste blanche des gestes réservés au MJ qu'une campagne tenue par les joueurs ouvre :
 * - 'joueurs' : à tout membre au rôle `player` (jamais à un invité ni à l'écran de table) ;
 * - 'organisateur' : aux seuls organisateurs.
 * Tout autre geste reste au MJ (plan de session et scène illustrée, rencontres préparées, prétirés…).
 * Un geste n'ouvre jamais une lecture réservée au MJ : le bilan (`bilan`) ne contient que ce que voit le groupe. Seule
 * exception, `retours` : les retours anonymes de fin de session, écrits pour qui tient la table (totaux et mots mélangés).
 * 4.3 (table-joueurs-complete) : `ecran`, `jets`, `regie`, `son` (services/display.js, rollrequests.js, regie.js,
 * ambiance.js, musique.js) : l'écran de table ne montre toujours que ce que voit le groupe (acteur de l'écran), un jet
 * annoncé a son DD connu de tous et n'est jamais secret, les sons sont ceux de la table (publiés au groupe), jamais
 * ceux d'un ancien MJ ; un écran lancé par un organisateur s'éteint quand il cesse de l'être.
 */
export const GESTES = Object.freeze({
  // voie joueurs : ce qui attend d'habitude le MJ
  'session.pause': 'joueurs', // pause et reprise de la session du jour
  date: 'joueurs', // date et heure en jeu (settings.clock, gameDate, calendar)
  xp: 'joueurs', // XP de groupe déclarée par un joueur (tracée « déclarée par X »), montée aux jalons annoncée
  'xp.journal': 'joueurs', // journal des XP de groupe (montants, jamais le total d'une fiche)
  boutique: 'joueurs', // boutique notée par un joueur (prix, stock)
  butin: 'joueurs', // rendre un objet du butin pris par un autre
  rumeur: 'joueurs', // trancher une rumeur ou une théorie (vraie, fausse)
  annonce: 'joueurs', // annoncer une page publiée à la table
  bilan: 'joueurs', // 4.2 : bilan de la soirée (brouillon calculé pour le groupe, lignes retirées, écran de table, publication)
  carteX: 'joueurs', // 4.2.1 : la carte X prévient toute la table (sans dire qui) ; bandeau et « Vu » pour chaque joueur
  // organisation de la campagne
  reglages: 'organisateur', // nom, version de règles, réglages de la campagne, MJ hors Grimoire
  modules: 'organisateur',
  inviter: 'organisateur', // invitations (joueur ou invité)
  membres: 'organisateur', // rôle joueur/invité, retirer un membre
  archiver: 'organisateur',
  bascule: 'organisateur', // passer la campagne en mode normal (un membre devient MJ)
  maison: 'organisateur', // 4.1 : gérer tout le contenu maison (chaque joueur crée et gère déjà le sien)
  retours: 'organisateur', // 4.2.1 : lire les retours anonymes de fin de session (totaux et mots mélangés)
  // 4.3 (table-joueurs-complete) : mener la table de jeu
  ecran: 'organisateur', // écran de table : créer, lister et révoquer ses liens, aperçu, invitation montrée en QR code
  jets: 'organisateur', // jets annoncés à toute la table (DD connu de tous, jamais secrets), clos par un organisateur
  regie: 'organisateur', // régie de l'écran : fiche publiée montrée, écran noir, minuteur, PNJ qui parle, file (jamais un plan)
  son: 'organisateur', // ambiances de la table (fichiers et ambiances publiés au groupe), YouTube à l'écran, son propre Spotify
  calque: 'organisateur', // 4.3 : carte des joueurs, retirer le repère ou le tracé d'un autre, masquer le calque
  // télécommande du conteur (après la 4.3.1) : créer, montrer en QR code sur l'écran de table, couper le lien d'un soir
  // donné au MJ hors de l'appli (services/telecommande.js : seulement jets annoncés, fiches publiées, ambiances de la table)
  telecommande: 'organisateur',
});
export const GESTES_IDS = Object.freeze(Object.keys(GESTES));

/** La campagne (réglages) est-elle tenue par les joueurs ? */
export const estJoueurs = (settings) => !!settings && typeof settings === 'object' && settings.tenue === TENUE_JOUEURS;
/** Types « wiki » : une fois publiés au groupe, ils deviennent des pages communes modifiables par tous. */
export const TYPES_WIKI = Object.freeze(['npc', 'place', 'faction', 'item', 'quest', 'creature', 'clue', 'rumor', 'theory', 'map', 'pin']);
/** 4.2.2 : sans MJ, les pages écrites (notes, comptes rendus, documents, listes…) deviennent communes elles aussi. */
export const TYPES_PAGES_JOUEURS = Object.freeze(['note', 'session', 'event', 'handout', 'collection', 'list', 'table']);
/**
 * Une entrée publiée au groupe devient-elle « page commune » d'office ? Les fiches du wiki partout ; sans MJ (campagne
 * tenue par les joueurs), aussi les pages écrites. L'auteur peut toujours changer ce choix (« Qui peut lire ? »).
 * @param {string} type @param {any} settings réglages de la campagne
 */
export const communeParDefaut = (type, settings) => TYPES_WIKI.includes(type) || (estJoueurs(settings) && TYPES_PAGES_JOUEURS.includes(type));
/** Organisateurs (identifiants) d'une campagne tenue par les joueurs ; liste vide sinon. */
export function organisateursDe(settings) {
  if (!estJoueurs(settings) || !Array.isArray(settings.organisateurs)) return [];
  return [...new Set(settings.organisateurs.filter((x) => typeof x === 'string' && x))].slice(0, ORGANISATEURS_MAX);
}
export const estOrganisateur = (settings, userId) => !!userId && organisateursDe(settings).includes(String(userId));
/** Nom du MJ hors Grimoire (texte nettoyé, borné ; '' si aucun). */
export function nettoyerMjHors(v) {
  if (v === null || v === undefined) return '';
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MJ_HORS_MAX);
}

/**
 * Le geste `geste` est-il permis à ce membre « comme un MJ » ? Règle pure (sans base) : MJ de la campagne → oui ; sinon
 * seulement dans une campagne tenue par les joueurs, pour un membre `player`, selon GESTES.
 * @param {{ role?: string|null, isGm?: boolean, display?: boolean }} membre
 * @param {any} settings réglages de la campagne
 * @param {string} userId
 * @param {string} geste
 */
export function gestePermis(membre, settings, userId, geste) {
  if (!membre || membre.display) return false;
  if (membre.isGm === true && membre.role === 'gm') return true;
  if (!estJoueurs(settings) || membre.role !== 'player') return false;
  const qui = GESTES[geste];
  if (qui === 'joueurs') return true;
  if (qui === 'organisateur') return estOrganisateur(settings, userId);
  return false;
}

/** Ce que le client et le connecteur lisent de la tenue (jamais d'autre réglage). */
export function tenuePublique(settings, userId) {
  const joueurs = estJoueurs(settings);
  return { joueurs, organise: joueurs && estOrganisateur(settings, userId), organisateurs: organisateursDe(settings), mjHors: nettoyerMjHors(settings?.mjHors) || null };
}
