// Accès des routes de server/routes/polls.js (sondage éclair de la soirée)
// Un seul sondage ouvert à la fois, posé pendant une soirée en cours : le vote passe d'abord (sur le sondage du monde,
// ouvert), puis fermer et retirer (sondage neuf, le précédent fermé), puis poser.

/** Ferme le sondage ouvert de la soirée en cours (s'il y en a un), au nom du MJ. */
async function fermerOuvert(m, f) {
  const c = m.clients.mj;
  const r = await c.get(`/api/campaigns/${f.cid}/polls/current`);
  const p = r.body?.poll;
  if (p?.open) await c.post(`/api/campaigns/${f.cid}/polls/${p.id}/close`, {});
}
/** Sondage neuf du joueur (le précédent fermé). */
const sondageNeuf = async (m, f) => {
  await fermerOuvert(m, f);
  const r = await m.clients.joueur.post(`/api/campaigns/${f.cid}/polls`, { question: 'Sondage jetable ?', options: ['Oui', 'Non'], duration: 0 });
  if (r.status !== 201) throw new Error(`sondage ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.id } };
};
// sans soirée en cours, la préparation échoue : la cible est le sondage du monde (posé par le MJ, fermé ensuite)
const SANS_SOIREE = { joueur: 403 };

export default {
  'GET /campaigns/:cid/polls/current': { attendu: 'membre' },
  'GET /campaigns/:cid/polls': { attendu: 'membre' },
  'GET /campaigns/:cid/polls/:id': { attendu: 'membre' },
  // un vote par membre, modifiable ; l'invité ne vote pas ; sondage fermé (soirée finie) : 409
  'POST /campaigns/:cid/polls/:id/vote': { attendu: 'ecrivain', ordre: -30, corps: { choice: 1 }, etats: { sansSoiree: { joueur: '409 poll_closed', autre: '409 poll_closed', mjinv: '409 poll_closed', mj2: '409 poll_closed', mj: '409 poll_closed' } } },
  // l'auteur (le joueur) ou un MJ
  'POST /campaigns/:cid/polls/:id/close': { attendu: 'membre', ordre: -20, sauf: { invite: 403, autre: 403, mjinv: 403 }, avant: sondageNeuf, etats: { sansSoiree: SANS_SOIREE } },
  'DELETE /campaigns/:cid/polls/:id': { attendu: 'membre', ordre: -10, sauf: { invite: 403, autre: 403, mjinv: 403 }, avant: sondageNeuf, etats: { sansSoiree: { joueur: 403, mj: 404 } } },
  // tout membre sauf l'invité, pendant une soirée en cours (409 sinon)
  'POST /campaigns/:cid/polls': {
    attendu: 'ecrivain', ok: 201, corps: { question: 'Sondage de la Forge ?', options: ['Oui', 'Non'], duration: 0 }, avant: async (m, f) => { await fermerOuvert(m, f); return {}; },
    etats: { sansSoiree: { joueur: '409 no_live_session', autre: '409 no_live_session', mjinv: '409 no_live_session', mj2: '409 no_live_session', mj: '409 no_live_session' } },
  },
};
