// Accès des routes de server/routes/followers.js (suivants et mercenaires ; module « suivants »). Le suivant du monde
// est engagé pour l'expédition dont le MJ invité mène la sortie : ses meneurs sont les deux MJ et le MJ invité.
// Le joueur, inscrit à la sortie, le voit ; l'autre joueur et l'invité non (réglage « show » par défaut).
import { creer } from '../lib/api-prep.mjs';

const MENEURS = { invite: 403, joueur: 403, autre: 403 };
// écritures sur un suivant : l'invité et l'autre joueur, qui ne le voient pas (GET : 404), reçoivent 403 (noté au rapport)
const ECRITURE = { invite: 403, joueur: 403, autre: 403 };
/** Suivant neuf de la sortie, engagé par le MJ. */
const suivantNeuf = async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/followers', { role: 'porter', days: 3, expeditionId: f.expedition })).items[0].id } });
/** Suivant neuf, congédié (le réengager). */
const suivantCongedie = async (m, f) => {
  const p = await suivantNeuf(m, f);
  const r = await m.clients.mj.patch(`/api/campaigns/${f.cid}/followers/${p.params.id}`, { status: 'dismissed' });
  if (r.status !== 200) throw new Error(`congé ${r.status}`);
  return p;
};
/** Demande de paiement neuve adressée au joueur (inscrit à la sortie). */
const demandeNeuve = async (m, f) => {
  const p = await suivantNeuf(m, f);
  const v = await creer(m, f, 'mj', `/followers/${p.params.id}/pay`, { days: 1 });
  const due = (v.dues || v.follower?.dues || []).find((d) => d.status === 'pending') || (v.dues || [])[0];
  if (!due) throw new Error('aucune demande de paiement');
  return { params: { id: p.params.id, due: due.id } };
};

export default {
  'GET /campaigns/:cid/followers': { attendu: 'membre', module: 'suivants' },
  'POST /campaigns/:cid/followers': { attendu: 'membre', module: 'suivants', ok: 201, sauf: MENEURS, corps: (f) => ({ role: 'torch', days: 2, expeditionId: f.expedition }) },
  'GET /campaigns/:cid/followers/settlement': { attendu: 'membre', module: 'suivants', sauf: MENEURS, requete: (f) => ({ expedition: f.expedition }) },
  'POST /campaigns/:cid/followers/settle': { attendu: 'membre', module: 'suivants', sauf: MENEURS, avant: async (m, f) => { const p = await suivantNeuf(m, f); return { corps: { expedition: f.expedition, lines: [{ id: p.params.id, days: 1, pay: false, status: 'ended' }] } }; }, corps: (f) => ({ expedition: f.expedition, lines: [{ id: f.suivant, days: 1, pay: false }] }) },
  // moral éteint dans la campagne du monde : les meneurs reçoivent 409
  'POST /campaigns/:cid/followers/morale': { attendu: 'membre', module: 'suivants', ok: '409 conflict', sauf: MENEURS, corps: (f) => ({ expedition: f.expedition, k: 'victory' }) },
  'GET /campaigns/:cid/followers/:id': { attendu: 'membre', module: 'suivants', sauf: { invite: 404, autre: 404 } },
  'PATCH /campaigns/:cid/followers/:id': { attendu: 'membre', module: 'suivants', sauf: ECRITURE, corps: { notes: 'Porte la lanterne.' } },
  'DELETE /campaigns/:cid/followers/:id': { attendu: 'membre', module: 'suivants', sauf: ECRITURE, avant: suivantNeuf },
  'POST /campaigns/:cid/followers/:id/act': { attendu: 'membre', module: 'suivants', sauf: { invite: 404, joueur: 403, autre: 404 }, corps: { ac: 12 } },
  'POST /campaigns/:cid/followers/:id/pay': { attendu: 'membre', module: 'suivants', sauf: ECRITURE, corps: { days: 1 } },
  // la demande de paiement est adressée au joueur (inscrit) : lui seul y répond
  'POST /campaigns/:cid/followers/:id/dues/:due/answer': { attendu: 'membre', module: 'suivants', sauf: { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 }, avant: demandeNeuve, avantTous: true, corps: { accept: false } },
  'POST /campaigns/:cid/followers/:id/dues/:due/cancel': { attendu: 'membre', module: 'suivants', sauf: ECRITURE, avant: demandeNeuve, avantTous: true },
  'POST /campaigns/:cid/followers/:id/rehire': { attendu: 'membre', module: 'suivants', sauf: ECRITURE, avant: suivantCongedie, corps: (f) => ({ expeditionId: f.expedition }) },
  'POST /campaigns/:cid/followers/:id/morale': { attendu: 'membre', module: 'suivants', ok: '409 conflict', sauf: ECRITURE, corps: { op: 'test' } },
};
