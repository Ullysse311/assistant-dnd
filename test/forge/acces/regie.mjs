// Accès des routes de server/routes/regie.js (3.0, lot 4, chantier ecran-cinema : régie de l'écran de table, MJ1, VP25,
// VP37). La régie et son aperçu : MJ seulement (les deux MJ de la campagne). L'ouverture de la soirée (« Précédemment… »
// et lieu de départ, publiés au groupe) : tout membre, invité compris ; rien quand aucune soirée n'est en cours (200,
// { opening: null }). Le niveau de la voix : MJ seulement, refusé sans effet ({ ok: false }) tant que le MJ ne l'a pas
// permis ou qu'aucun PNJ ne parle. Campagne archivée : écritures refusées par lib/http.js, lectures permises.
export default {
  'GET /campaigns/:cid/regie': { attendu: 'mj' },
  'POST /campaigns/:cid/regie': { attendu: 'mj', corps: { action: 'black', on: false } },
  'GET /campaigns/:cid/regie/apercu': { attendu: 'mj' },
  'GET /campaigns/:cid/regie/ouverture': { attendu: 'membre' },
  'POST /campaigns/:cid/regie/voix': { attendu: 'mj', corps: { level: 0.5 } },
  // 4.0 (immersion-scenes) : la scène illustrée montrée à la table, pour tout membre ; aucune n'est montrée dans la
  // campagne de la Forge ({ scene: null }), donc son image est introuvable pour chacun
  'GET /campaigns/:cid/regie/scene': { attendu: 'membre' },
  'GET /campaigns/:cid/regie/scene/image': { attendu: 'membre', ok: '404 not_found' },
};
