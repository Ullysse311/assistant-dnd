// Accès des routes de server/routes/lifecycle.js (cycle de vie des campagnes : archiver, transmettre, cloner, exporter,
// accord pour l'export, droit de créer des campagnes, quotas, import d'une archive par l'administrateur)
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';

// Les gestes du MJ passent par services/lifecycle.js (manager) et non par l'acteur de campagne : l'administrateur est
// admis même sans être membre, un membre qui n'est pas MJ reçoit 403, un non-membre 404 ; la campagne archivée ne les
// bloque pas (désarchiver, transmettre, cloner et exporter restent permis, lib/archived.js).
const GERANT = { attendu: 'mj', sauf: { admin: 'ok' }, archive: 'permis' };
const ADMIN = { attendu: 'admin' };
const transmission = (f, a, m) => ({ userId: m.comptes.autre.id, keepGm: true });

/** Compte neuf (droit de créer des campagnes donné ou retiré sans toucher aux comptes du monde). */
const compteNeuf = async (m) => ({ params: { uid: m.nouveauCompte('forge-droit').id } });
const compteAvecDroit = async (m) => {
  const u = m.nouveauCompte('forge-droit');
  const r = await m.clients.admin.post(`/api/admin/campaign-rights/${u.id}`, { confirm: true, maxCampaigns: 1 });
  if (r.status !== 200) throw new Error(`droit : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { uid: u.id } };
};

/** Archive d'export de la campagne E1 (faite une fois par l'administrateur, gardée dans le monde). */
async function archiveDuMonde(m) {
  if (m.archiveExport) return m.archiveExport;
  const f = m.campagnes.E1 || Object.values(m.campagnes)[0];
  const r = await m.clients.admin.post(`/api/admin/campaigns/${f.cid}/export`, { confirm: true, password: MOT_DE_PASSE });
  if (r.status !== 200) throw new Error(`export : ${r.status} ${r.text.slice(0, 100)}`);
  m.archiveExport = r.buf;
  return r.buf;
}
/** Import commencé par l'administrateur ; `envoye` : archive envoyée en entier ; `lu` : aperçu fait. */
const importNeuf = ({ envoye = false, lu = false } = {}) => async (m) => {
  const buf = await archiveDuMonde(m);
  const a = m.clients.admin;
  const r = await a.post('/api/admin/campaign-imports', { confirm: true, size: buf.length });
  if (r.status !== 201) throw new Error(`import : ${r.status} ${r.text.slice(0, 100)}`);
  const token = r.body.token;
  if (envoye || lu) {
    const p = await a.req('PUT', `/api/admin/campaign-imports/${token}?offset=0`, { raw: buf });
    if (p.status !== 200) throw new Error(`envoi : ${p.status} ${p.text.slice(0, 100)}`);
  }
  if (lu) {
    const p = await a.post(`/api/admin/campaign-imports/${token}/preview`, { confirm: true });
    if (p.status !== 200) throw new Error(`aperçu : ${p.status} ${p.text.slice(0, 100)}`);
  }
  return { params: { token }, requete: { offset: '0' } };
};

export default {
  'GET /campaigns/:cid/lifecycle': GERANT,
  'POST /campaigns/:cid/lifecycle/archive': { ...GERANT, isole: true },
  'POST /campaigns/:cid/lifecycle/unarchive': { ...GERANT, isole: true },
  // le MJ transmet à l'autre joueur (qui devient MJ) ; le second MJ n'a pas le droit de créer : sans effet ici
  'POST /campaigns/:cid/lifecycle/transfer': { ...GERANT, isole: true, corps: transmission },
  // cloner crée une campagne : le droit de créer des campagnes compte (le second MJ ne l'a pas : 403)
  'POST /campaigns/:cid/lifecycle/clone': { ...GERANT, ok: 201, sauf: { admin: 'ok', mj2: 403 }, corps: { name: 'Clone de la Forge' } },
  // mot de passe redemandé (tout acteur le donne : seul le gérant reçoit l'archive)
  'POST /campaigns/:cid/lifecycle/export': { ...GERANT, corps: { password: MOT_DE_PASSE } },
  'GET /campaigns/:cid/lifecycle/consent': { attendu: 'membre' },
  'PUT /campaigns/:cid/lifecycle/consent': { attendu: 'membre', archive: 'permis', corps: { consent: true } },
  'GET /me/campaign-rights': { attendu: 'compte' },
  'GET /admin/campaign-rights': ADMIN,
  'POST /admin/campaign-rights/:uid': { ...ADMIN, avant: compteNeuf, avantTous: true, corps: { confirm: true, maxCampaigns: 1 } },
  'POST /admin/campaign-rights/:uid/remove': { ...ADMIN, avant: compteAvecDroit, corps: { confirm: true }, params: { uid: (f, a, m) => m.comptes.mjinv.id } },
  'POST /admin/campaigns/:cid/quota': { ...ADMIN, isole: true, corps: { confirm: true, storageMb: 300 } },
  'POST /admin/campaigns/:cid/archive': { ...ADMIN, isole: true, corps: { confirm: true } },
  'POST /admin/campaigns/:cid/unarchive': { ...ADMIN, isole: true, corps: { confirm: true } },
  'POST /admin/campaigns/:cid/transfer': { ...ADMIN, isole: true, corps: (f, a, m) => ({ confirm: true, ...transmission(f, a, m) }) },
  'POST /admin/campaigns/:cid/export': { ...ADMIN, corps: { confirm: true, password: MOT_DE_PASSE } },
  'POST /admin/campaign-imports': { ...ADMIN, ok: 201, avant: async (m) => ({ corps: { confirm: true, size: (await archiveDuMonde(m)).length } }), corps: { confirm: true, size: 1000 } },
  // morceau envoyé à l'import commencé (les autres acteurs visent un jeton inconnu, refusé avant)
  'PUT /admin/campaign-imports/:token': { ...ADMIN, avant: importNeuf(), params: { token: 'jetonDImportInconnuDeLaForge0' }, brut: () => Buffer.from('forge'), requete: { offset: '0' } },
  'POST /admin/campaign-imports/:token/preview': { ...ADMIN, avant: importNeuf({ envoye: true }), params: { token: 'jetonDImportInconnuDeLaForge0' }, corps: { confirm: true } },
  'POST /admin/campaign-imports/:token/apply': { ...ADMIN, ok: 201, avant: importNeuf({ lu: true }), params: { token: 'jetonDImportInconnuDeLaForge0' }, corps: { confirm: true, name: 'Import de la Forge' } },
  'POST /admin/campaign-imports/:token/cancel': { ...ADMIN, avant: importNeuf(), params: { token: 'jetonDImportInconnuDeLaForge0' } },
};
