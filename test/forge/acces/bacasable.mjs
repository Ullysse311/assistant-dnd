// Accès des routes de server/routes/bacasable.js (3.2, lot 10, UX7 : campagne d'essai). Tout compte connecté ouvre,
// guide et supprime SA campagne d'essai ; personne d'autre n'y entre (un membre d'une vraie campagne reçoit 404 sur
// « sandbox » de cette campagne : ce n'en est pas une). Chaque geste réussi part d'une campagne d'essai neuve de
// l'acteur, supprimée ensuite (la limite par jour est levée pour la Forge).
const sansLimite = (m) => { m.ctx.config.bacParJour = 1e9; };
/** Campagne d'essai neuve de l'acteur (celle d'avant supprimée). */
async function bacNeuf(m, f, acteur) {
  sansLimite(m);
  const c = m.clients[acteur];
  await c.req('DELETE', '/api/me/sandbox', {});
  const r = await c.post('/api/me/sandbox', { role: 'gm' });
  if (r.status !== 201) throw new Error(`campagne d’essai ${r.status} ${r.text.slice(0, 120)}`);
  return r.body.campaignId;
}
const nettoyer = async (m, f, acteur) => { try { await m.clients[acteur].req('DELETE', '/api/me/sandbox', {}); } catch { /* */ } };

export default {
  'GET /me/sandbox': { attendu: 'compte', ok: 200 },
  'POST /me/sandbox': { attendu: 'compte', ok: 201, corps: { role: 'player' }, avant: async (m, f, acteur) => { sansLimite(m); await nettoyer(m, f, acteur); return {}; }, apres: nettoyer },
  'DELETE /me/sandbox': { attendu: 'compte', ok: 200, avant: async (m, f, acteur) => { await bacNeuf(m, f, acteur); return {}; } },
  // cocher une étape : seulement dans SA campagne d'essai ; la vraie campagne du monde n'en est pas une (404)
  'PUT /campaigns/:cid/sandbox': {
    attendu: 'compte', ok: 200, corps: { fait: ['pnj'] },
    avant: async (m, f, acteur) => ({ params: { cid: await bacNeuf(m, f, acteur) } }),
    apres: nettoyer,
  },
};
