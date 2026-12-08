// Forge (QA4, étape « v1 ») : contrat de /api/v1 (3.1, lot 7, BK6), sur le monde de la Forge, avec de vrais jetons
// d'API pour chaque acteur qui a un compte :
//  1. déclarations : chaque route du registre (server/api-v1/routes.js) a sa portée connue, ses résumés FR/EN, sa
//     réponse, ses erreurs (401, 403, 429 au moins), un paramètre déclaré par segment « :x », son opération OpenAPI ;
//  2. droits par rôle, « jamais plus que le compte » : chaque route, pour chaque acteur (jeton de toutes les portées),
//     comparée à la route de l'appli qui fait la même chose (session du même compte) : l'appli refuse → /api/v1 refuse
//     (bloquant) ; l'appli accepte → /api/v1 accepte (écart rapporté, non bloquant s'il est documenté : entrée à la
//     corbeille lue en 404) ; états E1 (active) et E3 (archivée) ;
//  3. portées : un jeton sans la portée d'une route est refusé (403 insufficient_scope), MJ compris ; le jeton d'un MJ
//     sans « gm » ne fait aucun geste de MJ et ne lit aucun secret de MJ ;
//  4. jeton révoqué, expiré, d'un compte bloqué, faux ou absent : 401 sur chaque route ; jetons coupés : 403 ;
//  5. limite de débit par jeton : 429 avec Retry-After au-delà, sans toucher un autre jeton ;
//  6. corps strict : un champ inconnu est refusé (400 bad_request) sur chaque écriture.
import { ACTEURS, NOMS_ACTEURS, MOT_DE_PASSE } from './api-monde.mjs';
import { client, codeOf } from './api-client.mjs';

const AVEC_COMPTE = ACTEURS.filter((a) => a !== 'anonyme' && a !== 'ecran');
const est2xx = (s) => s >= 200 && s < 300;

/**
 * @param {any} m monde (demarrerMonde, états E1 et E3 au moins)
 * @param {{ journal?: (t: string) => void }} [o]
 */
export async function contratV1(m, { journal = () => {} } = {}) {
  const problemes = [];
  const couvre = new Set();
  const chiffres = { routes: 0, comparaisons: 0, ecartsDocumentes: 0, refusPortee: 0, refusJeton: 0, corpsStricts: 0 };
  const { ROUTES, cleV1 } = await m.imp('server/api-v1/routes.js');
  const { openapi, cheminOpenApi } = await m.imp('server/api-v1/openapi.js');
  const { PORTEES } = await m.imp('shared/jetons-api.js');
  const svc = await m.imp('server/services/apitokens.js');
  const limiteAvant = m.ctx.config.apiTokenRateLimit;
  m.ctx.config.apiTokenRateLimit = 1e9;
  const pb = (message, ou, bloque = true, genre = 'v1') => problemes.push({ message: `v1 : ${message}`, ou, bloque, genre });
  const http = client(m.base, { lang: 'fr' });
  /** Requête /api/v1 avec un jeton (ou sans). */
  const v1 = (jeton, methode, url, corps, entetes = {}) => http.req(methode, `/api/v1${url}`, { ...(corps !== undefined ? { body: corps } : {}), headers: { 'x-grimoire': null, ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...entetes } });
  /** Jeton neuf d'un acteur (service, mot de passe du monde). */
  const jeton = (acteur, portees = PORTEES, o = {}) => svc.create(m.ctx, { id: m.comptes[acteur].id }, { name: 'Forge v1', scopes: [...portees], password: MOT_DE_PASSE, ...o }).token;

  try {
    // ---- 1. déclarations
    const doc = openapi({ lang: 'fr' });
    const cles = new Set();
    for (const r of ROUTES) {
      chiffres.routes++;
      const cle = cleV1(r);
      if (cles.has(cle)) pb(`route déclarée deux fois : ${cle}`, 'server/api-v1/routes.js');
      cles.add(cle);
      if (!PORTEES.includes(r.portee)) pb(`portée inconnue « ${r.portee} » : ${cle}`, 'server/api-v1/routes.js');
      if (!r.resume?.fr || !r.resume?.en) pb(`résumé FR/EN manquant : ${cle}`, 'server/api-v1/routes.js');
      if (!Number.isInteger(r.reponse?.statut) || !r.reponse?.schema) pb(`réponse non déclarée : ${cle}`, 'server/api-v1/routes.js');
      for (const c of [401, 403, 429]) if (!r.erreurs?.includes(c)) pb(`erreur ${c} non déclarée : ${cle}`, 'server/api-v1/routes.js');
      for (const s of r.chemin.split('/').filter((x) => x.startsWith(':'))) if (!r.params?.[s.slice(1)]) pb(`paramètre ${s} non déclaré : ${cle}`, 'server/api-v1/routes.js');
      if (!doc.paths[cheminOpenApi(r.chemin)]?.[r.methode.toLowerCase()]) pb(`absente de l'OpenAPI : ${cle}`, 'server/api-v1/openapi.js');
    }

    // ---- jetons de toutes les portées, un par acteur qui a un compte (compte bloqué compris : son jeton est refusé)
    const jetons = Object.fromEntries(AVEC_COMPTE.map((a) => [a, jeton(a)]));
    const f1 = m.campagnes.E1;
    const f3 = m.campagnes.E3;

    // ---- 2. droits par rôle : /api/v1 face à la route de l'appli qui fait la même chose
    // cas(f, acteur) → [{ nom, v1: [methode, url, corps], app: [methode, url, corps], ecart?: raison d'un écart documenté }]
    const neuve = async (f, quoi = {}) => (await m.client('joueur').post(`/api/campaigns/${f.cid}/entries`, { type: 'npc', title: 'Forge v1', body: 'cible', visibility: 'group', collab: false, ...quoi })).body?.id;
    const C = (f) => `/campaigns/${f.cid}`;
    const A = (f) => `/api/campaigns/${f.cid}`;
    const lecture = (url, app = url) => (f) => [{ nom: url, v1: ['GET', url.replace('@', C(f))], app: ['GET', app.replace('@', A(f))] }];
    const CAS = {
      'GET /v1/me': () => [{ nom: '/me', v1: ['GET', '/me'], app: ['GET', '/api/me'] }],
      'GET /v1/campaigns': () => [{ nom: '/campaigns', v1: ['GET', '/campaigns'], app: ['GET', '/api/me'] }],
      'GET /v1/campaigns/:cid': lecture('@'),
      'GET /v1/campaigns/:cid/entries': lecture('@/entries?limit=50'),
      'GET /v1/campaigns/:cid/entries/:id': (f) => ['note', 'noteGroupe', 'noteMj', 'noteCustom', 'quete', 'question', 'corbeille'].filter((k) => f[k]).map((k) => ({
        nom: `entrée ${k}`, v1: ['GET', `${C(f)}/entries/${f[k]}`], app: ['GET', `${A(f)}/entries/${f[k]}`], ecart: k === 'corbeille' ? 'entrée à la corbeille : 404 par /api/v1 (on la remet depuis l’appli)' : null,
      })),
      'GET /v1/campaigns/:cid/search': lecture('@/search?q=Forge'),
      'GET /v1/campaigns/:cid/characters': lecture('@/characters'),
      'GET /v1/campaigns/:cid/characters/:id': (f) => ['perso', 'persoAutre', 'persoMjinv'].filter((k) => f[k]).map((k) => ({ nom: `personnage ${k}`, v1: ['GET', `${C(f)}/characters/${f[k]}`], app: ['GET', `${A(f)}/characters/${f[k]}`] })),
      'GET /v1/campaigns/:cid/dice': lecture('@/dice'),
      'GET /v1/campaigns/:cid/combat': lecture('@/combat'),
      'GET /v1/campaigns/:cid/activity': lecture('@/activity'),
      'GET /v1/campaigns/:cid/roll-requests': lecture('@/roll-requests'),
      'POST /v1/campaigns/:cid/entries': (f) => [{ nom: 'créer', v1: ['POST', `${C(f)}/entries`, { type: 'note', title: 'Forge v1' }], app: ['POST', `${A(f)}/entries`, { type: 'note', title: 'Forge v1' }] }],
      'PATCH /v1/campaigns/:cid/entries/:id': async (f) => [{ nom: 'modifier', v1: ['PATCH', `${C(f)}/entries/${await neuve(f)}`, { title: 'Forge v1 modifiée' }], app: ['PATCH', `${A(f)}/entries/${await neuve(f)}`, { title: 'Forge v1 modifiée' }] }],
      'DELETE /v1/campaigns/:cid/entries/:id': async (f) => [{ nom: 'corbeille', v1: ['DELETE', `${C(f)}/entries/${await neuve(f)}`], app: ['DELETE', `${A(f)}/entries/${await neuve(f)}`] }],
      'POST /v1/campaigns/:cid/entries/:id/visibility': async (f) => [{ nom: 'visibilité', v1: ['POST', `${C(f)}/entries/${await neuve(f)}/visibility`, { visibility: 'private' }], app: ['POST', `${A(f)}/entries/${await neuve(f)}/visibility`, { visibility: 'private' }] }],
      'POST /v1/campaigns/:cid/entries/:id/comments': async (f) => [{ nom: 'commenter', v1: ['POST', `${C(f)}/entries/${await neuve(f)}/comments`, { body: 'Forge v1' }], app: ['POST', `${A(f)}/entries/${await neuve(f)}/comments`, { body: 'Forge v1' }] }],
      'POST /v1/campaigns/:cid/characters/:id/actions': (f) => [{ nom: 'geste', v1: ['POST', `${C(f)}/characters/${f.perso}/actions`, { action: 'heal', args: { amount: 1 } }], app: ['POST', `${A(f)}/characters/${f.perso}/actions`, { action: 'heal', args: { amount: 1 } }] }],
      'POST /v1/campaigns/:cid/characters/:id/undo': (f) => [{ nom: 'annuler', v1: ['POST', `${C(f)}/characters/${f.perso}/undo`], app: ['POST', `${A(f)}/characters/${f.perso}/undo`] }],
      'POST /v1/campaigns/:cid/dice': (f) => [{ nom: 'jet', v1: ['POST', `${C(f)}/dice`, { expr: '1d20' }], app: ['POST', `${A(f)}/dice`, { expr: '1d20' }] }],
      'POST /v1/campaigns/:cid/roll-requests': (f) => [{ nom: 'demande', v1: ['POST', `${C(f)}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [f.perso] }], app: ['POST', `${A(f)}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [f.perso] }] }],
    };
    for (const r of ROUTES) if (!CAS[cleV1(r)]) pb(`route sans cas de comparaison avec l'appli : ${cleV1(r)}`, 'test/forge/lib/api-v1.mjs');
    for (const [nomEtat, f] of [['E1', f1], ['E3', f3]]) {
      if (!f) continue;
      for (const r of ROUTES) {
        const fabrique = CAS[cleV1(r)];
        if (!fabrique) continue;
        if (nomEtat === 'E3' && r.campagne === false) continue;
        let tousOk = true;
        for (const acteur of ['anonyme', ...AVEC_COMPTE]) {
          for (const k of await fabrique(f, acteur)) {
            chiffres.comparaisons++;
            const rv = await v1(jetons[acteur], k.v1[0], k.v1[1], k.v1[2]);
            const ra = await m.client(acteur).req(k.app[0], k.app[1], k.app[2] !== undefined ? { body: k.app[2] } : {});
            const ou = `${k.v1[0]} /api/v1${k.v1[1]}`;
            const quoi = `${cleV1(r)} [${NOMS_ACTEURS[acteur]}, ${nomEtat}, ${k.nom}] : appli ${ra.status}, /api/v1 ${rv.status}`;
            if (rv.status >= 500 || rv.status === 0) { pb(`erreur serveur : ${quoi}`, ou, true, '500'); tousOk = false; continue; }
            if (est2xx(rv.status) && !est2xx(ra.status)) { pb(`plus que le compte : ${quoi}`, ou, true, 'droits'); tousOk = false; continue; }
            if (!est2xx(rv.status) && est2xx(ra.status)) {
              if (k.ecart) chiffres.ecartsDocumentes++;
              else { pb(`refus que l'appli n'a pas : ${quoi} (${codeOf(rv)})`, ou, false, 'ecart'); tousOk = false; }
            }
          }
        }
        if (tousOk && nomEtat === 'E1') couvre.add(`route:${cleV1(r)}`);
      }
    }
    journal(`QA4 v1 : ${chiffres.comparaisons} comparaisons avec l'appli`);

    // ---- 3. portées
    const lecteurMj = jeton('mj', ['read']);
    const mjSansGm = jeton('mj', PORTEES.filter((p) => p !== 'gm'));
    for (const r of ROUTES.filter((x) => x.portee !== 'read')) {
      const k = (await CAS[cleV1(r)](f1, 'mj'))[0];
      const rv = await v1(lecteurMj, k.v1[0], k.v1[1], k.v1[2]);
      chiffres.refusPortee++;
      if (rv.status !== 403 || codeOf(rv) !== 'insufficient_scope') pb(`portée « ${r.portee} » pas exigée : ${cleV1(r)} → ${rv.status} ${codeOf(rv)}`, `${k.v1[0]} /api/v1${k.v1[1]}`);
    }
    // MJ sans « gm » : aucun geste de MJ (demande de jet), aucun secret (entrée « gm », plan, combattant caché)
    const rq = await v1(mjSansGm, 'POST', `/campaigns/${f1.cid}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [f1.perso] });
    if (rq.status !== 403) pb(`MJ sans « gm » : demande de jet acceptée (${rq.status})`, 'POST /api/v1/campaigns/:cid/roll-requests');
    for (const k of ['noteMj', 'plan', 'indice'].filter((x) => f1[x])) {
      const r = await v1(mjSansGm, 'GET', `/campaigns/${f1.cid}/entries/${f1[k]}`);
      if (r.status !== 404) pb(`MJ sans « gm » : secret de MJ lu (${k}, ${r.status})`, `GET /api/v1/campaigns/:cid/entries/${f1[k]}`);
    }
    const liste = await v1(mjSansGm, 'GET', `/campaigns/${f1.cid}/entries?limit=100`);
    if ((liste.body?.items || []).some((e) => e.visibility === 'gm' || ['plan', 'ambiance', 'follower'].includes(e.type))) pb('MJ sans « gm » : secret de MJ dans la liste des entrées', 'GET /api/v1/campaigns/:cid/entries');
    const cb = await v1(mjSansGm, 'GET', `/campaigns/${f1.cid}/combat`);
    if ((cb.body?.current?.order || []).some((x) => x.hidden)) pb('MJ sans « gm » : combattant caché montré', 'GET /api/v1/campaigns/:cid/combat');

    // ---- 4. jetons refusés : absent, faux, révoqué, expiré, compte bloqué ; jetons coupés
    const revoque = svc.create(m.ctx, { id: m.comptes.joueur.id }, { name: 'Forge révoqué', scopes: PORTEES, password: MOT_DE_PASSE });
    svc.revokeMine(m.ctx, { id: m.comptes.joueur.id }, revoque.item.id);
    const expire = svc.create(m.ctx, { id: m.comptes.joueur.id }, { name: 'Forge expiré', scopes: PORTEES, password: MOT_DE_PASSE });
    m.ctx.db.prepare('UPDATE api_tokens SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', expire.item.id);
    const refuses = { absent: null, faux: `gdg_${'x'.repeat(43)}`, revoque: revoque.token, expire: expire.token, bloque: jetons.bloque };
    for (const r of ROUTES) {
      const k = (await CAS[cleV1(r)](f1, 'joueur'))[0];
      for (const [nom, j] of Object.entries(refuses)) {
        const rv = await v1(j, k.v1[0], k.v1[1], k.v1[2]);
        chiffres.refusJeton++;
        if (rv.status !== 401) pb(`jeton ${nom} accepté ou mal refusé : ${cleV1(r)} → ${rv.status}`, `${k.v1[0]} /api/v1${k.v1[1]}`);
      }
    }
    svc.setTokensEnabled(m.ctx, { id: m.comptes.admin.id }, { enabled: false, confirm: true });
    try {
      const r = await v1(jetons.joueur, 'GET', '/me');
      if (r.status !== 403 || codeOf(r) !== 'api_tokens_off') pb(`jetons coupés : ${r.status} ${codeOf(r)}`, 'GET /api/v1/me');
    } finally { svc.setTokensEnabled(m.ctx, { id: m.comptes.admin.id }, { enabled: true, confirm: true }); }

    // ---- 5. limite de débit par jeton
    m.ctx.config.apiTokenRateLimit = 5;
    const presse = jeton('autre', ['read']);
    const voisin = jeton('autre', ['read']);
    let dernier;
    for (let i = 0; i < 6; i++) dernier = await v1(presse, 'GET', '/me');
    if (dernier.status !== 429 || !Number(dernier.headers.get('retry-after'))) pb(`limite de débit : 6e requête → ${dernier.status}`, 'GET /api/v1/me');
    const v = await v1(voisin, 'GET', '/me');
    if (v.status !== 200) pb(`limite de débit : un autre jeton du même compte est touché (${v.status})`, 'GET /api/v1/me');
    m.ctx.config.apiTokenRateLimit = 1e9;

    // ---- 6. corps strict sur chaque écriture
    for (const r of ROUTES.filter((x) => x.corps)) {
      const k = (await CAS[cleV1(r)](f1, 'mj'))[0];
      const rv = await v1(jetons.mj, k.v1[0], k.v1[1], { ...(k.v1[2] || {}), forgeChampInconnu: 1 });
      chiffres.corpsStricts++;
      if (rv.status !== 400) pb(`champ inconnu accepté : ${cleV1(r)} → ${rv.status}`, `${k.v1[0]} /api/v1${k.v1[1]}`);
    }
    const oa = await http.get('/api/v1/openapi.json');
    if (oa.status !== 200 || oa.body?.openapi !== '3.1.0') pb(`description OpenAPI : ${oa.status}`, 'GET /api/v1/openapi.json');
    else couvre.add('route:GET /v1/openapi.json');
  } finally { m.ctx.config.apiTokenRateLimit = limiteAvant; }
  journal(`QA4 v1 : ${problemes.length} problème(s)`);
  return { problemes, chiffres, couvre: [...couvre] };
}
