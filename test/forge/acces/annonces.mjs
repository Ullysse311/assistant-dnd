// Accès des routes de server/routes/annonces.js (message à tous : serveur par l'administrateur, campagne par le MJ)
import { creer } from '../lib/api-prep.mjs';

export default {
  'GET /announcements': { attendu: 'compte', requete: (f) => ({ campaign: f.cid }) },
  'POST /admin/announcements': { attendu: 'admin', ok: 201, corps: { text: 'Maintenance de la Forge', level: 'info', confirm: true } },
  'POST /admin/announcements/:id/remove': {
    attendu: 'admin', corps: { confirm: true }, params: { id: 'forgeAbsent0' },
    avant: async (m) => { const r = await m.clients.admin.post('/api/admin/announcements', { text: 'Message jetable', confirm: true }); if (r.status !== 201) throw new Error(`message ${r.status}`); return { params: { id: r.body.id } }; },
  },
  'POST /campaigns/:cid/announcements': { attendu: 'mj', ok: 201, corps: { text: 'Message de la Forge', level: 'info' } },
  'DELETE /campaigns/:cid/announcements/:id': { attendu: 'mj', avant: async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/announcements', { text: 'Message jetable' })).id } }) },
};
