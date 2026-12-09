// Accès des routes de server/routes/restauration.js (3.2, lot 8, AD3 : restauration ciblée, portée « sauvegardes »).
// La source est la sauvegarde de la Forge (faite une fois par l'administrateur, après la création du monde) ; la
// restauration rend la campagne de l'état E1 en nouvelle campagne (rien d'existant n'est remplacé). Les autres acteurs
// visent une sauvegarde qui n'existe pas : ils sont refusés avant (401 ou 403).
const C = { confirm: true };
const ABSENTE = 'grimoire-2000-01-01-0000.tar.gz';

/** Sauvegarde de la Forge (créée si besoin ; sinon la plus récente de la liste). */
async function sauvegardeForge(m) {
  if (!m.sauvegardeForge) {
    const r = await m.clients.admin.post('/api/admin/backups', C);
    if (r.status === 201) m.sauvegardeForge = r.body.name;
    else m.sauvegardeForge = (await m.clients.admin.get('/api/admin/backups')).body?.items?.[0]?.name;
    if (!m.sauvegardeForge) throw new Error(`sauvegarde : ${r.status} ${r.text.slice(0, 100)}`);
  }
  return m.sauvegardeForge;
}

export default {
  // lue après « Sauvegarder maintenant » de la Forge (POST /admin/backups, ordre -50) : une sauvegarde par 30 s au plus
  'GET /admin/restore/:name': { attendu: 'admin', ordre: 1000, params: { name: ABSENTE }, avant: async (m) => ({ params: { name: await sauvegardeForge(m) } }) },
  'POST /admin/restore/preview': {
    attendu: 'admin', corps: { name: ABSENTE, kind: 'campaign', id: 'forgeabsent01' },
    avant: async (m, f) => ({ corps: { name: await sauvegardeForge(m), kind: 'campaign', id: f.cid } }),
  },
  'POST /admin/restore/apply': {
    attendu: 'admin', corps: { ...C, name: ABSENTE, kind: 'campaign', id: 'forgeabsent01' },
    avant: async (m, f) => ({ corps: { ...C, name: await sauvegardeForge(m), kind: 'campaign', id: f.cid, newName: 'Restauration de la Forge' } }),
  },
};
