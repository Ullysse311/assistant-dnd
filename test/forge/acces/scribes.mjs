// Accès des routes de server/routes/scribes.js (4.3, Bureau des scribes : file des travaux d'écriture, pack de
// compétences Claude). Lire la file et un travail : tout membre qui lit la page (invité compris, la page visée est
// publiée au groupe) ; demander, prendre : membre qui écrit (l'invité : 403) ; rendre : celui qui a pris le travail ;
// accepter : qui peut modifier la page (la page commune du monde : tout joueur et les MJ) ; refuser : le demandeur ou
// qui peut modifier la page. Campagne archivée : toute écriture refusée (lib/http.js). Pack : tout compte connecté.

/**
 * Travail neuf sur la page commune du monde (traduction), écrit directement en base pour que la préparation marche
 * aussi dans une campagne archivée ; les travaux encore ouverts sur cette page sont d'abord fermés (un seul travail
 * ouvert par page et par genre).
 */
const travailNeuf = (statut, preneur) => async (m, f, acteur) => {
  liberer(m, f);
  const id = f.newId(), t = new Date().toISOString();
  const qui = statut === 'pending' ? null : m.comptes[preneur === 'moi' ? acteur : preneur]?.id ?? null;
  const page = m.ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(f.noteGroupe);
  m.ctx.db.prepare(`INSERT INTO scribe_jobs (id, campaign_id, entry_id, kind, lang, status, requested_by, taken_by, taken_at, base_version, proposal, proposed_at, created_at, updated_at)
    VALUES (?, ?, ?, 'translate', 'en', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, f.cid, f.noteGroupe, statut, m.comptes.joueur.id, qui, qui ? t : null, qui ? page.version : null,
      statut === 'proposed' ? JSON.stringify({ title: 'Forge innkeeper', body: 'An innkeeper.' }) : null, statut === 'proposed' ? t : null, t, t);
  return { params: { id } };
};
function liberer(m, f) {
  m.ctx.db.prepare("UPDATE scribe_jobs SET status = 'refused' WHERE campaign_id = ? AND status IN ('pending', 'taken', 'proposed')").run(f.cid);
}

export default {
  'GET /campaigns/:cid/scribes': { attendu: 'membre' },
  'GET /campaigns/:cid/scribes/targets': {
    attendu: 'membre',
    variantes: [{ nom: 'traduction', requete: { kind: 'translate' } }, { nom: 'résumé de session', requete: { kind: 'recap', q: 'Forge' } }],
  },
  'GET /campaigns/:cid/scribes/:id': { attendu: 'membre', params: { id: 'forgeAbsent0' }, avant: travailNeuf('pending'), avantTous: true },
  'POST /campaigns/:cid/scribes': {
    attendu: 'ecrivain', ok: 201, corps: (f) => ({ kind: 'translate', entryId: f.noteGroupe }),
    avant: async (m, f) => { liberer(m, f); return {}; },
  },
  'POST /campaigns/:cid/scribes/:id/take': { attendu: 'ecrivain', params: { id: 'forgeAbsent0' }, avant: travailNeuf('pending'), avantTous: true },
  'POST /campaigns/:cid/scribes/:id/proposal': {
    attendu: 'ecrivain', params: { id: 'forgeAbsent0' }, avant: travailNeuf('taken', 'moi'), avantTous: true,
    corps: { title: 'Forge innkeeper', body: 'An innkeeper of the Forge.' },
  },
  'POST /campaigns/:cid/scribes/:id/accept': { attendu: 'ecrivain', params: { id: 'forgeAbsent0' }, avant: travailNeuf('proposed', 'autre'), avantTous: true, corps: {} },
  'POST /campaigns/:cid/scribes/:id/refuse': { attendu: 'ecrivain', params: { id: 'forgeAbsent0' }, avant: travailNeuf('pending'), avantTous: true, corps: {} },
  'GET /help/skills/:id': {
    attendu: 'compte', params: { id: 'jobs' },
    variantes: [{ nom: 'travaux' }, { nom: 'mon tour, en anglais', params: { id: 'turn' }, requete: { lang: 'en' } }],
  },
};
