// Accès des routes de server/routes/bibliotheque.js (3.2, lot 10, MJ6 : bibliothèque personnelle du MJ).
// La bibliothèque est propre au COMPTE : seul son propriétaire la lit, l'écrit ou en reprend un élément ; tout autre
// compte reçoit 404 (comme un élément qui n'existe pas). Chaque requête reçoit un élément neuf, rangé dans la
// bibliothèque du MJ (ou, pour « Reprendre ici », dans celle de l'acteur : un MJ ne reprend que ses propres éléments).

/** Élément neuf de la bibliothèque de `qui` (un PNJ, sans image), écrit directement en base. */
const elementNeuf = (qui = 'mj') => async (m, f, acteur) => {
  const { newId } = await m.imp('server/lib/ids.js');
  const owner = qui === 'acteur' ? m.comptes[acteur]?.id || m.comptes.mj.id : m.comptes[qui].id;
  const id = newId();
  const t = new Date().toISOString();
  m.ctx.db.prepare("INSERT INTO gm_library (id, owner_id, kind, title, ruleset, data, source_campaign, source_ref, version, created_at, updated_at) VALUES (?, ?, 'npc', 'PNJ de la Forge', NULL, ?, NULL, NULL, 1, ?, ?)")
    .run(id, owner, JSON.stringify({ fields: {}, body: 'Un forgeron.' }), t, t);
  return { params: { id } };
};
// l'élément d'un autre compte : 404 pour tous sauf son propriétaire (le MJ)
const SEUL_PROPRIO = { anonyme: 401, ecran: 401, bloque: 401, admin: 404, ancien: 404, invite: 404, joueur: 404, autre: 404, mjinv: 404, mj2: 404, mj: 'ok' };

export default {
  'GET /me/library': { attendu: 'compte', ok: 200 },
  'GET /me/library/:id': { attendu: SEUL_PROPRIO, ok: 200, params: { id: 'forgeAbsent0' }, avant: elementNeuf('mj'), avantTous: true },
  'PATCH /me/library/:id': { attendu: SEUL_PROPRIO, ok: 200, params: { id: 'forgeAbsent0' }, avant: elementNeuf('mj'), avantTous: true, corps: { title: 'PNJ renommé' } },
  'DELETE /me/library/:id': { attendu: SEUL_PROPRIO, ok: 200, params: { id: 'forgeAbsent0' }, avant: elementNeuf('mj'), avantTous: true },
  // depuis une campagne : MJ de la campagne seulement (le MJ invité d'une sortie n'envoie rien)
  'GET /campaigns/:cid/library': { attendu: 'mj', ok: 200 },
  // envoyer : permis depuis une campagne archivée (lib/archived.js) ; 201 la première fois, 200 ensuite (mise à jour)
  'POST /campaigns/:cid/library': { attendu: 'mj', ok: '2xx', archive: 'permis', corps: (f) => ({ kind: 'npc', id: f.noteGroupe }) },
  // reprendre ici : un élément de SA bibliothèque (préparé pour chaque acteur), copié dans la campagne
  'POST /campaigns/:cid/library/:id/take': { attendu: 'mj', ok: 201, params: { id: 'forgeAbsent0' }, avant: elementNeuf('acteur'), avantTous: true },
};
