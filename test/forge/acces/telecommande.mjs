// Accès des routes de server/routes/telecommande.js (après la 4.3.1 : télécommande du conteur). Elle ne sert qu'aux
// campagnes tenues par les joueurs : la campagne de la Forge a un MJ, tout membre (MJ compris) y est donc refusé sans
// que rien ne change. Campagne archivée : écritures refusées par lib/http.js. La télécommande elle-même n'a pas de
// compte : seul le jeton de son lien l'ouvre ; un jeton inconnu est introuvable pour tout le monde, cookie ou pas.
const REFUSE = '403 forbidden';
const INCONNUE = '404 not_found';
const JETON = 'jetonInconnuDeLaForge0123456789';
const APPAREIL = { appareil: 'appareilDeLaForge0123456789' };

export default {
  // organisateurs d'une campagne entre joueurs : lister, créer, montrer ou retirer le QR code, couper
  'GET /campaigns/:cid/telecommandes': { attendu: 'membre', ok: REFUSE },
  'POST /campaigns/:cid/telecommandes': { attendu: 'membre', ok: REFUSE, corps: { label: 'Conteur de la Forge' } },
  'PUT /campaigns/:cid/telecommandes/ecran': { attendu: 'membre', ok: REFUSE, corps: { token: JETON } },
  'DELETE /campaigns/:cid/telecommandes/ecran': { attendu: 'membre', ok: REFUSE },
  'DELETE /campaigns/:cid/telecommandes/:ref': { attendu: 'membre', ok: REFUSE, params: { ref: '0123456789ab' } },
  // la télécommande, sans compte : le jeton du lien (inconnu ici) et le secret de l'appareil lié
  'POST /conteur/:token/lier': { attendu: 'public', ok: INCONNUE, params: { token: JETON }, corps: APPAREIL },
  'POST /conteur/:token/etat': { attendu: 'public', ok: INCONNUE, params: { token: JETON }, corps: APPAREIL },
  'POST /conteur/:token/geste': { attendu: 'public', ok: INCONNUE, params: { token: JETON }, corps: { ...APPAREIL, action: 'noir', on: true } },
  'POST /conteur/:token/rendre': { attendu: 'public', ok: INCONNUE, params: { token: JETON }, corps: APPAREIL },
};
