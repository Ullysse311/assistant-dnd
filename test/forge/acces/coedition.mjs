// Accès des routes de server/routes/coedition.js (3.1, lot 6, BK8 : wiki écrit à plusieurs en direct).
// Rejoindre, envoyer ses opérations, quitter : il faut pouvoir MODIFIER l'entrée (et la lire en entier) ; un invité, un
// lecteur seul, un non-membre n'en reçoivent rien (403 ou 404 comme la modification classique de la même entrée).
// Sauf mention, la cible est le PNJ publié au groupe par le joueur, page commune (collab), comme pour entries.mjs.
// Un éditeur = un identifiant de site par acteur (un même site pris par un autre compte est refusé).

/** Site d'éditeur propre à chaque acteur (shared/coedition.js SITE_RE : 6 à 16 minuscules ou chiffres). */
const site = (acteur) => `forge${String(acteur).replace(/[^a-z0-9]/g, '')}`.slice(0, 16).padEnd(6, '0');
/** Rejoint d'abord au nom de l'acteur (même cible) : le corps des opérations porte la bonne génération. */
const rejoint = async (m, f, acteur, o, id) => {
  const r = await m.clients[acteur].post(`/api/campaigns/${f.cid}/entries/${id}/coedit/join`, { site: site(acteur) });
  if (r.status !== 200) throw new Error(`coedit/join ${r.status}`);
  return { corps: { site: site(acteur), gen: r.body.gen, ops: [] } };
};
const corpsSite = (f, acteur) => ({ site: site(acteur) });
const corpsOps = (f, acteur) => ({ site: site(acteur), gen: 'forgeAbsent', ops: [] });

const VARIANTES = (corps, avant) => [
  { nom: 'page commune', attendu: 'ecrivain', corps, ...(avant ? { avant: (m, f, a, o) => avant(m, f, a, o, f.noteGroupe) } : {}) },
  { nom: 'note privée', attendu: 'proprio', params: { id: 'note' }, corps, ...(avant ? { avant: (m, f, a, o) => avant(m, f, a, o, f.note) } : {}) },
  { nom: 'entrée du MJ', attendu: 'membre', params: { id: 'noteMj' }, sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404, mj2: 403 }, corps,
    ...(avant ? { avant: (m, f, a, o) => avant(m, f, a, o, f.noteMj) } : {}) },
];

export default {
  'POST /campaigns/:cid/entries/:id/coedit/join': { variantes: VARIANTES(corpsSite) },
  'POST /campaigns/:cid/entries/:id/coedit/ops': { variantes: VARIANTES(corpsOps, rejoint) },
  'POST /campaigns/:cid/entries/:id/coedit/leave': { variantes: VARIANTES(corpsSite) },
};
