// Accès des routes de server/routes/pendant.js (3.1, lot 6, MJ4 : « pendant ce temps… » entre deux sessions)
// Le temps de jeu de la campagne est réglé avant chaque requête (sans lui, la proposition est refusée : 400).

/** Acteur MJ (forme de server/lib/perms.js) pour préparer par le service, même dans une campagne archivée. */
const acteurMj = (m, f) => ({ user: { id: m.comptes.mj.id, displayName: m.comptes.mj.displayName, lang: 'fr' }, userId: m.comptes.mj.id, campaignId: f.cid, role: 'gm', isGm: true });
/** Horloge du temps de jeu posée dans les réglages (comme « Mettre l'horloge en route »). */
function horloge(m, f) {
  const row = m.ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(f.cid);
  const s = JSON.parse(row?.settings || '{}');
  if (!s.clock) m.ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(JSON.stringify({ ...s, clock: { day: 3, minute: 600 } }), f.cid);
}
const avecHorloge = async (m, f) => { horloge(m, f); return {}; };
/** Brouillon neuf (ou recalculé) du MJ « mj ». */
const brouillon = async (m, f) => {
  horloge(m, f);
  const pendant = await m.imp('server/services/pendant.js');
  return { params: { id: pendant.proposerBrouillon(m.ctx, acteurMj(m, f), { lang: 'fr' }).entry.id } };
};

export default {
  // le dernier publié pour tous les membres ; le brouillon pour le MJ qui l'a préparé
  'GET /campaigns/:cid/pendant': { attendu: 'membre' },
  'POST /campaigns/:cid/pendant': { attendu: 'mj', ok: 201, avant: avecHorloge, corps: { lang: 'fr' } },
  // seul le MJ qui a préparé le brouillon le publie (l'autre MJ : 403)
  'POST /campaigns/:cid/pendant/:id/publier': { attendu: 'mj', sauf: { mj2: 403 }, params: { id: 'noteMj' }, avant: brouillon, avantTous: true, corps: {} },
};
