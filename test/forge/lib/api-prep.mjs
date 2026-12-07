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
    for (const k of ['corps', 'cookie', 'requete', 'form', 'brut']) if (r[k] !== undefined) out[k] = r[k];
  }
  return out;
};

/** Identifiant d'un compte du monde (paramètres :uid). */
export const compte = (nom) => (f, a, m) => m.comptes[nom].id;

const jour = (d) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
/**
 * Expédition neuve proposée par le joueur (son personnage inscrit), validée par le MJ, avec le MJ invité désigné
 * (`mjinv`), puis terminée si `terminee` (chroniqueur : `chroniqueur`, identifiant d'un compte). Rend son identifiant.
 */
export async function expeditionNeuve(m, f, { mjinv = true, terminee = false, chroniqueur } = {}) {
  const C = `/api/campaigns/${f.cid}`;
  const data = { status: 'proposed', goal: 'Sortie jetable', date: jour(0), signups: [{ userId: m.comptes.joueur.id, characterId: f.perso }] };
  const e = await creer(m, f, 'joueur', '/entries', { type: 'expedition', title: 'Sortie jetable', visibility: 'group', data });
  const ok = (r, quoi) => { if (r.status !== 200 && r.status !== 201) throw new Error(`${quoi} ${r.status} ${r.text.slice(0, 100)}`); return r.body; };
  ok(await m.clients.mj.patch(`${C}/entries/${e.id}`, { data: { ...data, status: 'scheduled', gmApproved: true } }), 'validation');
  if (mjinv) ok(await m.clients.mj.post(`${C}/expeditions/${e.id}/gm`, { userId: m.comptes.mjinv.id, from: jour(-1), until: jour(30) }), 'MJ invité');
  if (terminee) ok(await m.clients.mj.post(`${C}/expeditions/${e.id}/close`, chroniqueur ? { chroniclerId: chroniqueur } : {}), 'clôture');
  return e.id;
}
/** Préparation : expédition neuve en paramètre :id. */
export const expeditionPrep = (o) => async (m, f) => ({ params: { id: await expeditionNeuve(m, f, o) } });

/**
 * Compte neuf (mot de passe du monde) pour les gestes qui changent le compte lui-même (mot de passe, double
 * authentification, suppression…) : `totp` active l'appli d'authentification (secret rendu), `cle` pose une clé d'accès
 * factice (identifiant rendu). Rend `{ user, cookie, secret, cleId }`.
 */
export async function compteNeuf(m, { totp = false, cle = false, prefixe = 'forge-neuf' } = {}) {
  const user = m.nouveauCompte(prefixe);
  const out = { user, cookie: m.cookieDe(user.id) };
  const { newId, now } = await m.imp('server/lib/ids.js');
  if (totp) {
    const T = await m.imp('server/lib/totp.js');
    const { encrypt } = await m.imp('server/lib/crypto.js');
    const secret = T.newSecret();
    m.ctx.db.prepare('INSERT INTO user_totp (user_id, enc_secret, enabled_at, last_step, created_at) VALUES (?, ?, ?, NULL, ?)').run(user.id, encrypt(m.ctx.config.secret, T.base32Encode(secret)), now(), now());
    out.secret = secret;
    out.code = () => T.totp(secret);
  }
  if (cle) {
    out.cleId = newId();
    m.ctx.db.prepare('INSERT INTO user_passkeys (id, user_id, credential_id, public_key, alg, sign_count, name, transports, aaguid, backed_up, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL, 0, ?)')
      .run(out.cleId, user.id, `forge-${out.cleId}`, 'cGFzLXVuZS12cmFpZS1jbGU', -7, 'Clé de la Forge', '["internal"]', now());
  }
  return out;
}
/** Préparation : la requête part d'un compte neuf pour chaque acteur connecté (anonyme, écran et compte bloqué gardent leur absence de session). */
export const surCompteNeuf = (o = {}, suite) => async (m, f, a, x) => {
  if (!m.comptes[a] || a === 'bloque') return {};
  const c = await compteNeuf(m, o);
  const r = { cookie: c.cookie };
  return suite ? { ...r, ...(await suite(m, c, f, a, x)) } : r;
};
