// Forge (QA4 contrat d'API, QA5 fuite zéro par canaris) : la Forge attrape bien ce qu'elle doit attraper. Une route
// sans déclaration d'accès, un statut qui ne correspond pas à sa déclaration, un canari lu par le mauvais acteur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { confronter, lireDeclarations, routesDeclarees, cleRoute } from '../forge/lib/api-routes.mjs';
import { attenduPour, conforme, PROFILS } from '../forge/lib/api-attendus.mjs';
import { ETATS, demarrerMonde } from '../forge/lib/api-monde.mjs';
import { matrice } from '../forge/lib/api-matrice.mjs';
import { corpsHostiles } from '../forge/lib/api-hostile.mjs';
import { detecteur, champDe, jetonCanari, MOTIF } from '../forge/lib/api-canaris.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const route = (methode, chemin, fichier = 'entries.js') => ({ methode, chemin, fichier, cle: cleRoute({ methode, chemin }) });

test('QA4 : une route sans déclaration d’accès est détectée (et bloque), une déclaration sans route aussi', () => {
  const routes = [route('GET', '/campaigns/:cid/entries'), route('POST', '/campaigns/:cid/entries/:id/nouveau')];
  const decl = new Map([
    ['GET /campaigns/:cid/entries', { attendu: 'membre', fichierDecl: 'entries.mjs' }],
    ['DELETE /campaigns/:cid/disparue', { attendu: 'mj', fichierDecl: 'entries.mjs' }],
  ]);
  const p = confronter(routes, decl);
  const manque = p.find((x) => x.message.includes('POST /campaigns/:cid/entries/:id/nouveau'));
  assert.ok(manque, 'route sans déclaration signalée');
  assert.notEqual(manque.bloque, false, 'elle fait échouer la couche');
  assert.ok(p.some((x) => x.message.includes('DELETE /campaigns/:cid/disparue')), 'déclaration sans route signalée');
  // une déclaration rangée dans le fichier d'une autre route
  assert.ok(confronter([route('GET', '/campaigns/:cid/entries')], new Map([['GET /campaigns/:cid/entries', { attendu: 'membre', fichierDecl: 'play.mjs' }]])).length >= 1);
});

test('QA4 : les déclarations du dépôt se lisent sans erreur et ne parlent que de routes qui existent', async () => {
  const routes = await routesDeclarees(racine);
  const { decl, problemes } = await lireDeclarations(racine);
  assert.deepEqual(problemes, []);
  assert.ok(routes.length > 300 && decl.size > 300);
  const cles = new Set(routes.map((r) => r.cle));
  assert.deepEqual([...decl.keys()].filter((k) => !cles.has(k)), [], 'déclaration d’une route qui n’existe plus');
});

test('QA4 : statut attendu par acteur et par état (profils, module éteint, campagne archivée, exceptions)', () => {
  const r = route('POST', '/campaigns/:cid/entries/:id/vote');
  const d = { attendu: 'ecrivain', module: 'rumeurs', corps: {} };
  assert.equal(attenduPour(d, r, 'joueur', 'E1', ETATS.E1), '2xx');
  assert.equal(attenduPour(d, r, 'invite', 'E1', ETATS.E1), 403);
  assert.equal(attenduPour(d, r, 'ancien', 'E1', ETATS.E1), 404);
  assert.equal(attenduPour(d, r, 'anonyme', 'E1', ETATS.E1), 401);
  assert.equal(attenduPour(d, r, 'joueur', 'E2', ETATS.E2), '403 module_off');
  assert.equal(attenduPour(d, r, 'joueur', 'E3', ETATS.E3), '403 campaign_archived');
  assert.equal(attenduPour({ ...d, archive: 'permis' }, r, 'joueur', 'E3', ETATS.E3), '2xx');
  assert.equal(attenduPour({ ...d, sauf: { autre: 409 } }, r, 'autre', 'E1', ETATS.E1), 409);
  assert.equal(PROFILS.mj(200).mjinv, 403);
  assert.ok(conforme('403 module_off', 403, 'module_off'));
  assert.ok(!conforme('403 module_off', 403, 'forbidden'), 'le code d’erreur compte');
  assert.ok(conforme([201, '409 conflict'], 409, 'conflict'));
  assert.ok(!conforme('2xx', 404, 'not_found'));
});

test('QA4 : données hostiles : corps vide, tableau, __proto__, mauvais types, chaînes énormes', () => {
  const v = corpsHostiles({ title: 'x', data: { a: 1 } }, 'chantier');
  const noms = v.map((x) => x.nom);
  for (const n of ['sans corps', 'objet vide', 'tableau à la place de l’objet', '__proto__ et constructor', 'JSON coupé']) assert.ok(noms.includes(n), n);
  const proto = v.find((x) => x.nom === '__proto__ et constructor').brut;
  assert.equal(JSON.parse(proto).__proto__.forgePollue, 'oui', 'clé __proto__ bien présente dans le JSON envoyé');
  assert.ok(v.some((x) => x.corps?.title === null) && v.some((x) => typeof x.corps?.title === 'string' && x.corps.title.length >= 20_000));
  assert.ok(v.some((x) => Array.isArray(x.corps?.data)), 'tableau à la place d’un objet imbriqué');
  assert.equal({}.forgePollue, undefined);
});

let m;
before(async () => { m = await demarrerMonde({ racine, etats: ['E1'] }); });
after(async () => { await m?.fermer(); });

test('QA4 : un statut qui ne correspond pas à la déclaration est détecté, avec la requête', async () => {
  const r = route('GET', '/campaigns/:cid/entries/:id');
  // déclaration fausse exprès : la note privée du joueur serait lisible par tous les membres
  const fausse = { attendu: 'membre', params: { id: 'note' }, fichierDecl: 'entries.mjs' };
  const res = await matrice(m, { routes: [r], decl: new Map([[r.cle, fausse]]), etats: ['E1'] });
  const ecarts = res.problemes.filter((p) => p.genre === 'statut');
  assert.ok(ecarts.length >= 5, `écarts : ${ecarts.length}`);
  const autre = ecarts.find((p) => p.acteur === 'autre');
  assert.equal(autre.obtenu, 404);
  assert.match(autre.message, /attendu 2xx, obtenu 404/);
  assert.match(autre.ou, /^GET \/api\/campaigns\/[^/]+\/entries\/[^/]+$/);
  // la bonne déclaration : aucun écart
  const juste = await matrice(m, { routes: [r], decl: new Map([[r.cle, { ...fausse, attendu: 'proprio' }]]), etats: ['E1'] });
  assert.deepEqual(juste.problemes, []);
  assert.equal(juste.chiffres.conformes, 11);
});

test('QA5 : un canari planté chez le mauvais acteur est détecté, avec son chemin et son champ', async () => {
  const jeton = jetonCanari('test');
  assert.match(jeton, new RegExp(`^${MOTIF.source}$`));
  const k = { code: 'test', jeton, lieu: 'note privée du joueur', voient: ['joueur'], refs: {} };
  const det = detecteur([k]);
  // la note privée, lue par son auteur : pas de fuite
  const C = `/api/campaigns/${m.campagnes.E1.cid}`;
  const e = await m.clients.joueur.post(`${C}/entries`, { type: 'note', title: 'Secret', body: `Caché : ${jeton}`, visibility: 'private' });
  assert.equal(e.status, 201);
  const lu = await m.clients.joueur.get(`${C}/entries/${e.body.id}`);
  det.voir('joueur', `GET ${C}/entries/${e.body.id}`, lu.text, lu.body);
  // l'autre joueur ne la lit pas (404) : rien
  const refus = await m.clients.autre.get(`${C}/entries/${e.body.id}`);
  assert.equal(refus.status, 404);
  det.voir('autre', `GET ${C}/entries/${e.body.id}`, refus.text, refus.body);
  assert.equal(det.fuites.size, 0);
  // fuite simulée : la même réponse servie à l'autre joueur
  det.voir('autre', 'GET /api/fuite-simulee', lu.text, lu.body);
  assert.equal(det.fuites.size, 1);
  const f = [...det.fuites.values()][0];
  assert.equal(f.acteur, 'autre');
  assert.equal(f.ou, 'GET /api/fuite-simulee');
  assert.match(f.champ, /body/);
  assert.deepEqual([...det.vus.get(jeton)].sort(), ['autre', 'joueur']);
  assert.equal(champDe({ items: [{ a: 1 }, { b: ['x', `y ${jeton}`] }] }, jeton), 'items[1].b[1]');
});
