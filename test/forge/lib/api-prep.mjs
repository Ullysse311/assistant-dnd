// Forge (QA4) : préparations des déclarations d'accès. Une requête qui consomme sa cible (supprimer, accepter un don,
// clore une demande…) reçoit une ressource neuve, créée juste avant par la route de création, au nom de l'acteur qui
// l'aurait créée. Dans une campagne où la création est refusée (archivée, module éteint), la préparation échoue et la
// matrice garde l'identifiant du monde : la requête est alors refusée avant de toucher à sa cible.

/** POST dans la campagne de `f` au nom de `acteur` ; rend la réponse JSON (erreur si refusé). */
export async function creer(m, f, acteur, url, body) {
  const r = await m.clients[acteur].post(`/api/campaigns/${f.cid}${url}`, body);
  if (r.status !== 200 && r.status !== 201) throw new Error(`${url} : ${r.status} ${r.text.slice(0, 120)}`);
  return r.body;
}

/**
 * Préparation « ressource neuve » : `neuf('mj', '/invites', { role: 'player' }, (b) => b.ref, 'ref')`.
 * `body` peut être une fonction `(f, acteur, m) => corps`.
 */
export const neuf = (createur, url, body, extraire = (b) => b.id, nom = 'id') => async (m, f, acteur) => {
  const u = typeof url === 'function' ? url(f, acteur, m) : url;
  const b = typeof body === 'function' ? body(f, acteur, m) : body;
  const c = typeof createur === 'function' ? createur(f, acteur) : createur;
  return { params: { [nom]: extraire(await creer(m, f, c, u, b)) } };
};

/** Entrée neuve (type, visibilité…) au nom de `createur`. */
export const entreeNeuve = (createur, body, nom = 'id') => neuf(createur, '/entries', body, (b) => b.id, nom);

/** Session jetable : la requête part d'une autre session du même compte (déconnexion, suppression de session…). */
export const sessionJetable = () => async (m, f, acteur) => ({ cookie: m.sessionJetable(acteur) });

/** Enchaîne des préparations (paramètres, corps et cookie fusionnés). */
export const ensemble = (...preps) => async (m, f, acteur, o) => {
  const out = { params: {} };
  for (const p of preps) {
    const r = (await p(m, f, acteur, o)) || {};
    Object.assign(out.params, r.params || {});
    for (const k of ['corps', 'cookie', 'requete', 'form']) if (r[k] !== undefined) out[k] = r[k];
  }
  return out;
};

/** Identifiant d'un compte du monde (paramètres :uid). */
export const compte = (nom) => (f, a, m) => m.comptes[nom].id;
