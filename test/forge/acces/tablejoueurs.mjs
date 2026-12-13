// Accès des routes de server/routes/tablejoueurs.js (4.0, chantier table-joueurs : campagne tenue par les joueurs,
// bascule, organisateurs, personnages hors Grimoire). La campagne de la Forge a un MJ : les gestes propres au mode
// « entre joueurs » y sont refusés sans rien changer. Campagne archivée : écritures refusées par lib/http.js.
import { neuf } from '../lib/api-prep.mjs';

const MEMBRES_400 = (code) => ({ invite: code, joueur: code, autre: code, mjinv: code, mj2: code, mj: code });

export default {
  // créer une campagne entre joueurs : même droit que créer une campagne (administrateur, MJ autonome)
  'POST /campaigns/entre-joueurs': { attendu: 'admin', sauf: { mj: 'ok' }, ok: 201, corps: { name: 'Table de la Forge' } },
  // bascule vers un MJ : refusée d'emblée dans une campagne qui a déjà un MJ (400 not_players_mode, rien ne change) ;
  // jamais « vers les joueurs » ici, qui retirerait son MJ à la campagne de la Forge
  'POST /campaigns/:cid/tenue': { attendu: 'membre', sauf: MEMBRES_400('400 not_players_mode'), corps: { vers: 'normal' } },
  // organisateurs : réservés aux organisateurs d'une campagne entre joueurs (personne ici, le MJ non plus)
  'PATCH /campaigns/:cid/organisateurs': { attendu: 'membre', ok: '403 forbidden', corps: { ajouter: 'compteInconnu' } },
  // personnages hors Grimoire : joueurs et MJ (pas l'invité)
  'POST /campaigns/:cid/hors-grimoire': { attendu: 'ecrivain', ok: 201, corps: { name: 'Forge Absent', joueur: 'Max', classe: 'fighter', level: 2 } },
  'PATCH /campaigns/:cid/hors-grimoire/:id': {
    attendu: 'ecrivain',
    corps: { notes: 'Vient une fois par mois.' },
    avant: neuf('mj', '/hors-grimoire', { name: 'Forge Absent bis', joueur: 'Léa' }),
    avantTous: true,
  },
};
