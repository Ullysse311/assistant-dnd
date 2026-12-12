// Accès des routes de server/routes/apres-session.js (« Après la session », 4.0 table-joueurs-2). Membres qui écrivent
// (invité, écran de table, lecture seule : 403) ; la création attend la fin de la session (409 session_live sinon).
export default {
  'POST /campaigns/:cid/sessions/:id/apres': { attendu: 'ecrivain', corps: { texte: 'Notes de la Forge : nous croisons Dame Ombeline à Port-Lys.' } },
  'POST /campaigns/:cid/sessions/:id/apres/creer': { attendu: 'ecrivain', ok: [201, '409 session_live'], corps: { texte: 'Notes de la Forge.', items: [] } },
};
