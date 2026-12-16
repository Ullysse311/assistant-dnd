/* Télécommande du conteur (chantier telecommande, après la 4.3.1). Module pur, partagé par le serveur et le client
   (aucun DOM, aucun accès à Node).

   Dans une campagne tenue par les joueurs, le MJ qui reste hors de l'appli (« MJ nommé sans compte », settings.mjHors)
   reçoit d'un organisateur un lien d'un soir, sans compte : la télécommande. Elle pilote seulement ce que la table a
   déjà préparé ou publié au groupe (aucune coulisse : ce n'est pas un compte de MJ déguisé) :
   - les jets annoncés à toute la table (DD connu de tous, jamais secrets), et les clore ;
   - l'écran de table : montrer en grand une fiche publiée (PNJ, lieu, document, carte), la retirer, écran noir ;
   - l'ambiance sonore : lancer une ambiance de la table (publiée au groupe), faire silence.
   Le lien se lie au premier appareil qui l'ouvre (il doit l'être dans les CLAIM_MIN minutes), s'éteint à la fin de la
   session qui était en cours (ou au plus tard DUREE_H heures après sa création), quand un organisateur le coupe, quand
   le conteur le rend, ou quand son créateur cesse d'organiser la campagne. Chaque geste est noté et lisible par les
   organisateurs (« Mener la table ») et par la télécommande elle-même. */

/** Bornes de la télécommande. */
export const TLC = Object.freeze({
  claimMin: 15, // le lien doit être ouvert (lié à un appareil) dans les 15 minutes
  dureeH: 12, // durée de vie au plus, même sans session
  actives: 3, // télécommandes en service (en attente ou liées) par campagne
  gestesMin: 30, // gestes par minute et par télécommande (au-delà : 429)
  label: 60, // nom de la télécommande (« Max », « Le conteur du mardi »)
  journal: 20, // lignes du journal montrées
  montrables: 120, // fiches montrables proposées
  gardeJours: 30, // une télécommande éteinte et son journal sont oubliés après 30 jours
});

/** Gestes de la télécommande (corps { action, … } de POST /api/conteur/:jeton/geste). */
export const TLC_ACTIONS = Object.freeze(['jet', 'clore', 'montrer', 'retirer', 'noir', 'ambiance', 'silence']);

/** Raisons de fin d'une télécommande (colonne revoked_reason). */
export const TLC_FINS = Object.freeze(['coupee', 'rendue', 'session', 'duree', 'nonOuverte', 'organisateur', 'campagne']);

/** Lignes du journal (colonne action de table_remote_log) : les gestes, plus la vie de la télécommande. */
export const TLC_JOURNAL = Object.freeze([...TLC_ACTIONS, 'creee', 'liee', 'eteinte']);

/**
 * État d'une télécommande, d'après sa ligne (champs de la base) et l'heure : 'attente' (pas encore ouverte), 'liee'
 * (tenue par un appareil) ou 'eteinte'. Les dates sont des chaînes ISO comparables.
 * @param {{ revoked_at?: string|null, device_hash?: string|null, claim_until?: string, expires_at?: string }} row
 * @param {string} at instant (ISO)
 */
export function etatDe(row, at) {
  if (!row || row.revoked_at) return 'eteinte';
  if (row.expires_at && row.expires_at <= at) return 'eteinte';
  if (row.device_hash) return 'liee';
  return row.claim_until && row.claim_until > at ? 'attente' : 'eteinte';
}

/** Nom propre d'une télécommande (texte nettoyé, borné ; '' si aucun). */
export function nettoyerLabel(v) {
  if (v === null || v === undefined) return '';
  // eslint-disable-next-line no-control-regex
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TLC.label);
}
