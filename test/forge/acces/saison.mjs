// Accès des routes de server/routes/saison.js (rétrospective « La saison », 3.2, lot 9, VP14)
// Lecture : tout membre, chacun avec ses droits ; annonce (une notification aux membres) : MJ seulement.

export default {
  'GET /campaigns/:cid/season': { attendu: 'membre' },
  'POST /campaigns/:cid/season/announce': { attendu: 'mj', corps: {} },
};
