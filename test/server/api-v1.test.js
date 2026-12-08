// /api/v1 et jetons d'API personnels (3.1, lot 7, BK6) : un jeton ne donne jamais plus que son compte ni plus que ses
// portées ; rangé haché, montré une seule fois, révocable (par son auteur et par l'administrateur), coupable pour tout le
// serveur, limité en débit ; chaque réponse suit exactement son schéma (strict) et l'OpenAPI publiée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';
import { ROUTES, cleV1 } from '../../server/api-v1/routes.js';
import { openapi, cheminOpenApi } from '../../server/api-v1/openapi.js';
import { versJsonSchema } from '../../server/schemas/json-schema.js';
import { sha256 } from '../../server/lib/ids.js';
import { estJetonApi, nettoyerPortees, etatJeton, PORTEES } from '../../shared/jetons-api.js';

const require = createRequire(import.meta.url);
let Ajv = null;
try { Ajv = require('ajv/dist/2020.js'); } catch { /* ajv absent : la vérification par l'OpenAPI est sautée */ }

const MDP = 'motdepasse-solide';
let srv, P, B, cid, ajv, oa;
const valides = new Map(); // clé de route → réponses 2xx vérifiées

/** Route du registre qui répond à (méthode, chemin relatif à /api/v1). */
function routeDe(method, url) {
  const p = url.split('?')[0];
  return ROUTES.find((r) => r.methode === method && new RegExp('^' + r.chemin.replace(/:[A-Za-z]+/g, '[^/]+') + '$').test(p));
}

/** Vérifie une réponse 2xx : schéma strict du contrat (aucun champ en trop) et schéma de l'OpenAPI publiée. */
function verifier(route, status, body) {
  if (status !== route.reponse.statut) return;
  const strict = versJsonSchema(route.reponse.schema, { io: 'output' });
  if (ajv) {
    const v = ajv.compile(strict);
    assert.ok(v(body), `${cleV1(route)} : réponse hors contrat strict\n${JSON.stringify(v.errors?.slice(0, 3), null, 1)}\n${JSON.stringify(body).slice(0, 600)}`);
    const ptr = ['paths', cheminOpenApi(route.chemin), route.methode.toLowerCase(), 'responses', String(route.reponse.statut), 'content', 'application/json', 'schema']
      .map((s) => s.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
    const v2 = ajv.getSchema(`openapi-v1#/${ptr}`);
    assert.ok(v2, `${cleV1(route)} : schéma OpenAPI introuvable`);
    assert.ok(v2(body), `${cleV1(route)} : réponse hors OpenAPI\n${JSON.stringify(v2.errors?.slice(0, 3), null, 1)}`);
  } else {
    const r = route.reponse.schema.safeParse(body);
    assert.ok(r.success, `${cleV1(route)} : ${r.error?.message}`);
  }
  valides.set(cleV1(route), (valides.get(cleV1(route)) || 0) + 1);
}

/** Requête /api/v1 avec un jeton ; vérifie la réponse si c'est un succès. */
async function api(token, method, url, body, headers = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${srv.base}/api/v1${url}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
  const route = routeDe(method, url);
  if (route && res.status < 300) verifier(route, res.status, json);
  return { status: res.status, body: json, headers: res.headers };
}

/** Crée un jeton pour un client connecté. */
async function jeton(client, o = {}) {
  const r = await client.post('/api/me/api-tokens', { name: o.name || 'script', scopes: o.scopes || ['read'], password: MDP, ...o });
  assert.equal(r.status, 201, r.text);
  return r.body;
}
const sheetOf = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 3 }], hp: { max: 28, current: 28 } });

let gmTok, gmTokGm, plTok, plTokW, autreTok, aldric, brune, secretGm, noteAutre;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  cid = P.cid; B = `/api/campaigns/${cid}`;
  if (Ajv) {
    ajv = new Ajv({ strict: false, allErrors: true });
    oa = openapi({ lang: 'fr' });
    ajv.addSchema(oa, 'openapi-v1');
  }
  aldric = (await P.julien.post(`${B}/characters`, { name: 'Aldric', sheet: sheetOf('Aldric'), shareGroup: 'full' })).body.id;
  brune = (await P.remy.post(`${B}/characters`, { name: 'Brune', sheet: sheetOf('Brune'), shareGroup: 'name' })).body.id;
  secretGm = (await P.gm.post(`${B}/entries`, { type: 'npc', title: 'Le traître', body: 'secret du MJ', visibility: 'gm' })).body.id;
  noteAutre = (await P.remy.post(`${B}/entries`, { type: 'note', title: 'Note de Brune', body: 'privé', visibility: 'private' })).body.id;
  gmTok = (await jeton(P.gm, { name: 'tableau', scopes: ['read', 'entries:write', 'dice'] })).token;
  gmTokGm = (await jeton(P.gm, { name: 'robot du MJ', scopes: ['read', 'entries:write', 'gm'] })).token;
  plTok = (await jeton(P.julien, { name: 'lecture' })).token;
  plTokW = (await jeton(P.julien, { name: 'écriture', scopes: PORTEES.filter((p) => p !== 'gm') })).token;
  autreTok = (await jeton(P.remy, { name: 'remy', scopes: ['read', 'entries:write', 'characters:write', 'dice'] })).token;
});
after(async () => { await srv?.close(); });

test('logique partagée : forme du jeton, portées nettoyées, état', () => {
  assert.ok(estJetonApi('gdg_' + 'a'.repeat(43)));
  assert.ok(!estJetonApi('gdg_' + 'a'.repeat(42)) && !estJetonApi('sk-ant-xxx') && !estJetonApi(null));
  assert.deepEqual(nettoyerPortees(['gm', 'dice', 'dice', 'nimporte']), ['read', 'dice', 'gm']);
  assert.deepEqual(nettoyerPortees(undefined), ['read']);
  const t = Date.parse('2026-06-01T00:00:00Z');
  assert.equal(etatJeton({ revokedAt: null, expiresAt: null }, t), 'active');
  assert.equal(etatJeton({ revokedAt: '2026-05-01T00:00:00.000Z', expiresAt: null }, t), 'revoked');
  assert.equal(etatJeton({ revokedAt: null, expiresAt: '2026-05-31T00:00:00.000Z' }, t), 'expired');
});

test('création : mot de passe demandé, montré une seule fois, rangé haché, portées vérifiées', async () => {
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: 'x', scopes: ['read'], password: 'faux' })).body.error.code, 'bad_password');
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: 'x', scopes: ['admin'], password: MDP })).body.error.code, 'bad_scope');
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: '', password: MDP })).status, 400);
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: 'x', password: MDP, campaignId: 'pas-la-mienne' })).status, 404);
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: 'x', password: MDP, days: 400 })).status, 400);
  const c = await jeton(P.julien, { name: 'une fois', scopes: ['dice'], days: 30 });
  assert.ok(estJetonApi(c.token));
  assert.deepEqual(c.item.scopes, ['read', 'dice'], 'read toujours ajoutée');
  assert.equal(c.item.hint, c.token.slice(-4));
  assert.equal(c.item.state, 'active');
  assert.ok(Math.abs(Date.parse(c.item.expiresAt) - Date.now() - 30 * 86400e3) < 120e3);
  // la base ne garde que l'empreinte ; la liste ne rend jamais le jeton
  const row = srv.ctx.db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(c.item.id);
  assert.equal(row.token_hash, sha256(c.token));
  assert.ok(!JSON.stringify(row).includes(c.token));
  const list = await P.julien.get('/api/me/api-tokens');
  assert.equal(list.status, 200);
  assert.ok(!list.text.includes(c.token) && !list.text.includes(row.token_hash));
  assert.ok(list.body.items.some((x) => x.id === c.item.id) && list.body.enabled === true && list.body.max === 20);
  // un autre compte ne voit pas ces jetons
  assert.ok(!(await P.remy.get('/api/me/api-tokens')).body.items.some((x) => x.id === c.item.id));
  // la réponse de création n'est jamais gardée pour le rejeu (Idempotency-Key) : deux jetons différents
  const k = { 'idempotency-key': 'cle-jeton-1' };
  const a = await P.julien.post('/api/me/api-tokens', { name: 'rejeu', password: MDP }, k);
  const b = await P.julien.post('/api/me/api-tokens', { name: 'rejeu', password: MDP }, k);
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.notEqual(a.body.token, b.body.token);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM idempotency WHERE key = ?').get('cle-jeton-1').n, 0);
  for (const x of [a, b, { body: c }]) await P.julien.del(`/api/me/api-tokens/${x.body.item.id}`);
});

test('20 jetons actifs au plus par compte', async () => {
  const u = await srv.userClient('compte-plein');
  const ids = [];
  for (let i = 0; i < 20; i++) ids.push((await jeton(u, { name: `j${i}` })).item.id);
  assert.equal((await u.post('/api/me/api-tokens', { name: 'de trop', password: MDP })).body.error.code, 'too_many_tokens');
  await u.del(`/api/me/api-tokens/${ids[0]}`);
  assert.equal((await u.post('/api/me/api-tokens', { name: 'enfin', password: MDP })).status, 201);
});

test('authentification : sans jeton, faux jeton, cookie seul refusés ; /me rend le compte et les portées', async () => {
  const sans = await api(null, 'GET', '/me');
  assert.equal(sans.status, 401);
  assert.equal(sans.body.error.code, 'unauthorized');
  assert.match(sans.headers.get('www-authenticate'), /^Bearer/);
  const faux = await api('gdg_' + 'x'.repeat(43), 'GET', '/me');
  assert.equal(faux.status, 401); assert.equal(faux.body.error.code, 'invalid_token');
  assert.match(faux.headers.get('www-authenticate'), /invalid_token/);
  assert.equal((await api('n-importe-quoi', 'GET', '/me')).status, 401);
  // la session de l'appli (cookie) n'ouvre pas /api/v1
  const cookie = await fetch(`${srv.base}/api/v1/me`, { headers: { cookie: P.julien.cookie } });
  assert.equal(cookie.status, 401);
  const me = await api(plTok, 'GET', '/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, 'julien');
  assert.deepEqual(me.body.token.scopes, ['read']);
  assert.equal(me.body.campaigns.length, 1);
  assert.equal(me.body.campaigns[0].role, 'player');
  assert.ok(!('email' in me.body.user) && !('isAdmin' in me.body.user), 'projection : rien de plus que le contrat');
  // en-têtes de débit, pas de cache
  assert.ok(Number(me.headers.get('ratelimit-limit')) > 0);
  assert.equal(me.headers.get('cache-control'), 'no-store');
  // dernière utilisation notée
  const row = srv.ctx.db.prepare('SELECT last_used_at, uses FROM api_tokens WHERE token_hash = ?').get(sha256(plTok));
  assert.ok(row.last_used_at && row.uses >= 1);
});

test('portées : une route hors des portées du jeton est refusée (403 insufficient_scope)', async () => {
  const r = await api(plTok, 'POST', `/campaigns/${cid}/entries`, { type: 'note', title: 'non' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'insufficient_scope');
  assert.equal(r.body.error.scope, 'entries:write');
  assert.equal((await api(plTok, 'POST', `/campaigns/${cid}/dice`, { expr: '1d20' })).body.error.code, 'insufficient_scope');
  assert.equal((await api(plTok, 'POST', `/campaigns/${cid}/characters/${aldric}/actions`, { action: 'damage', args: { amount: 1 } })).body.error.code, 'insufficient_scope');
  assert.equal((await api(gmTok, 'POST', `/campaigns/${cid}/roll-requests`, { check: { type: 'skill', id: 'perception' } })).body.error.code, 'insufficient_scope');
  // en anglais pour un compte anglophone
  await P.julien.patch('/api/me', { lang: 'en' });
  const en = await api(plTok, 'POST', `/campaigns/${cid}/dice`, { expr: '1d20' });
  assert.equal(en.body.error.message, 'This token does not have the “dice” scope.');
  await P.julien.patch('/api/me', { lang: 'fr' });
});

test('jamais plus que le compte : notes privées des autres, secrets du MJ, fiche d’un autre', async () => {
  // un joueur ne lit pas la note privée d'un autre ni l'entrée « gm »
  assert.equal((await api(plTok, 'GET', `/campaigns/${cid}/entries/${noteAutre}`)).status, 404);
  assert.equal((await api(plTok, 'GET', `/campaigns/${cid}/entries/${secretGm}`)).status, 404);
  const liste = await api(plTok, 'GET', `/campaigns/${cid}/entries?limit=100`);
  assert.equal(liste.status, 200);
  assert.ok(!liste.body.items.some((e) => e.id === noteAutre || e.id === secretGm));
  // un joueur ne modifie pas la fiche d'un autre, même avec la portée
  assert.equal((await api(plTokW, 'POST', `/campaigns/${cid}/characters/${brune}/actions`, { action: 'damage', args: { amount: 1 } })).status, 403);
  // fiche partagée « nom seul » : pas de fiche
  const b = await api(plTok, 'GET', `/campaigns/${cid}/characters/${brune}`);
  assert.equal(b.status, 200);
  assert.equal(b.body.sheet, null);
  // un invité ou un non-membre : la campagne n'existe pas pour lui
  const etranger = await srv.userClient('etranger');
  const t = (await jeton(etranger)).token;
  assert.equal((await api(t, 'GET', `/campaigns/${cid}`)).status, 404);
  assert.equal((await api(t, 'GET', `/campaigns/${cid}/entries`)).status, 404);
  assert.deepEqual((await api(t, 'GET', '/campaigns')).body, []);
  // aucun droit d'administrateur par un jeton : le MJ (administrateur) n'a pas plus que son rôle
  const me = await api(gmTokGm, 'GET', '/me');
  assert.equal(me.body.campaigns[0].role, 'gm');
});

test('MJ sans la portée « gm » : lu comme un joueur ; avec elle : droits de MJ dans sa campagne', async () => {
  assert.equal((await api(gmTok, 'GET', `/campaigns/${cid}/entries/${secretGm}`)).status, 404);
  assert.ok(!(await api(gmTok, 'GET', `/campaigns/${cid}/entries?limit=100`)).body.items.some((e) => e.id === secretGm));
  assert.equal((await api(gmTok, 'GET', `/campaigns/${cid}`)).body.role, 'player');
  assert.equal((await api(gmTok, 'GET', '/campaigns')).body[0].role, 'player');
  assert.ok(!(await api(gmTok, 'GET', `/campaigns/${cid}/search?q=traître`)).body.entries.some((e) => e.id === secretGm));
  // ni dans le fil d'activité (alors que le MJ, avec « gm », l'y voit)
  assert.ok(!JSON.stringify((await api(gmTok, 'GET', `/campaigns/${cid}/activity?limit=200`)).body).includes('Le traître'));
  assert.ok(JSON.stringify((await api(gmTokGm, 'GET', `/campaigns/${cid}/activity?limit=200`)).body).includes('Le traître'));
  // écrire un contenu de MJ demande la portée « gm »
  const cree = await api(gmTok, 'POST', `/campaigns/${cid}/entries`, { type: 'npc', title: 'Autre secret', visibility: 'gm' });
  assert.equal(cree.status, 403); assert.equal(cree.body.error.scope, 'gm');
  assert.equal((await api(gmTok, 'PATCH', `/campaigns/${cid}/entries/${secretGm}`, { title: 'vu' })).status, 404);
  // une entrée que le MJ a donnée à un seul joueur (« custom ») reste un secret de MJ ; le joueur visé la lit
  const donnee = (await P.gm.post(`${B}/entries`, { type: 'handout', title: 'Pour Aldric seulement', visibility: 'custom', acl: [P.julien.user.id] })).body.id;
  assert.equal((await api(gmTok, 'GET', `/campaigns/${cid}/entries/${donnee}`)).status, 404);
  assert.equal((await api(gmTokGm, 'GET', `/campaigns/${cid}/entries/${donnee}`)).status, 200);
  assert.equal((await api(plTok, 'GET', `/campaigns/${cid}/entries/${donnee}`)).status, 200);
  assert.equal((await api(gmTok, 'POST', `/campaigns/${cid}/entries`, { type: 'note', title: 'x', visibility: 'custom', acl: [P.julien.user.id] })).body.error.scope, 'gm');
  // ses notes privées restent les siennes, comme pour tout joueur
  const privee = await api(gmTok, 'POST', `/campaigns/${cid}/entries`, { type: 'note', title: 'Mémo du MJ' });
  assert.equal(privee.status, 201); assert.equal(privee.body.visibility, 'private');
  // avec « gm »
  const lu = await api(gmTokGm, 'GET', `/campaigns/${cid}/entries/${secretGm}`);
  assert.equal(lu.status, 200);
  assert.equal(lu.body.visibility, 'gm');
  assert.equal((await api(gmTokGm, 'GET', `/campaigns/${cid}`)).body.role, 'gm');
  // demande de jet : MJ + portée « gm »
  const rq = await api(gmTokGm, 'POST', `/campaigns/${cid}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [aldric], dc: 12 });
  assert.equal(rq.status, 201, JSON.stringify(rq.body));
  assert.equal(rq.body.dc, 12);
  // un joueur n'a jamais les gestes du MJ, même s'il a coché « gm »
  const pg = (await jeton(P.julien, { name: 'faux mj', scopes: ['read', 'gm'] })).token;
  const refus = await api(pg, 'POST', `/campaigns/${cid}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [aldric] });
  assert.equal(refus.status, 403); assert.equal(refus.body.error.code, 'forbidden');
  assert.equal((await api(pg, 'GET', `/campaigns/${cid}/entries/${secretGm}`)).status, 404);
  // le joueur visé voit la demande, DD caché
  const vu = await api(plTok, 'GET', `/campaigns/${cid}/roll-requests`);
  const d = vu.body.items.find((x) => x.id === rq.body.id);
  assert.ok(d); assert.equal(d.dc, null);
});

test('combat : créature cachée retirée pour un joueur et pour le MJ sans « gm »', async () => {
  assert.deepEqual((await api(plTok, 'GET', `/campaigns/${cid}/combat`)).body, { current: null });
  const c = await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ kind: 'pc', characterId: aldric, init: 14 }, { kind: 'npc', name: 'Ombre tapie', init: 18, hidden: true }, { kind: 'npc', name: 'Bandit', init: 9 }] });
  assert.equal(c.status, 201, c.text);
  for (const t of [plTok, gmTok]) {
    const r = await api(t, 'GET', `/campaigns/${cid}/combat`);
    assert.equal(r.status, 200);
    assert.ok(r.body.current.order.some((x) => x.name === 'Bandit'));
    assert.ok(!JSON.stringify(r.body).includes('Ombre tapie'));
  }
  const mj = await api(gmTokGm, 'GET', `/campaigns/${cid}/combat`);
  assert.ok(mj.body.current.order.some((x) => x.name === 'Ombre tapie' && x.hidden));
  await P.gm.post(`${B}/combats/${c.body.id}/ops`, { action: 'end' });
});

test('écritures : entrée créée privée, modifiée avec ifVersion, publiée, commentée, à la corbeille', async () => {
  const cree = await api(plTokW, 'POST', `/campaigns/${cid}/entries`, { type: 'quest', title: 'Le pont', body: 'Trouver le passeur', data: { status: 'open' } });
  assert.equal(cree.status, 201, JSON.stringify(cree.body));
  assert.equal(cree.body.visibility, 'private');
  assert.equal(cree.body.mine, true);
  const id = cree.body.id;
  // un autre joueur ne la voit pas
  assert.equal((await api(autreTok, 'GET', `/campaigns/${cid}/entries/${id}`)).status, 404);
  // données refusées par le schéma du type
  const mauvais = await api(plTokW, 'POST', `/campaigns/${cid}/entries`, { type: 'quest', title: 'x', data: { status: 'pas-un-statut' } });
  assert.equal(mauvais.status, 400); assert.equal(mauvais.body.error.code, 'invalid_data');
  // corps strict : champ inconnu refusé
  const inconnu = await api(plTokW, 'POST', `/campaigns/${cid}/entries`, { type: 'note', title: 'x', ownerId: 'quelqu-un' });
  assert.equal(inconnu.status, 400); assert.equal(inconnu.body.error.code, 'bad_request');
  assert.match(inconnu.body.error.field, /^body/);
  assert.equal((await api(plTokW, 'GET', `/campaigns/${cid}/entries?limit=1000`)).status, 400);
  // modification avec version
  const v = cree.body.version;
  const m = await api(plTokW, 'PATCH', `/campaigns/${cid}/entries/${id}`, { title: 'Le vieux pont', ifVersion: v });
  assert.equal(m.status, 200); assert.equal(m.body.title, 'Le vieux pont');
  const conflit = await api(plTokW, 'PATCH', `/campaigns/${cid}/entries/${id}`, { title: 'trop tard' }, { 'if-match': String(v) });
  assert.equal(conflit.status, 409);
  // publication puis lecture par l'autre joueur
  const pub = await api(plTokW, 'POST', `/campaigns/${cid}/entries/${id}/visibility`, { visibility: 'group', collab: false });
  assert.equal(pub.status, 200); assert.equal(pub.body.visibility, 'group');
  assert.equal((await api(autreTok, 'GET', `/campaigns/${cid}/entries/${id}`)).status, 200);
  // l'autre joueur ne la modifie pas (droits du compte)
  assert.equal((await api(autreTok, 'PATCH', `/campaigns/${cid}/entries/${id}`, { title: 'à moi' })).status, 403);
  const com = await api(autreTok, 'POST', `/campaigns/${cid}/entries/${id}/comments`, { body: 'Je viens.' });
  assert.equal(com.status, 201); assert.equal(com.body.body, 'Je viens.');
  const lu = await api(plTok, 'GET', `/campaigns/${cid}/entries/${id}`);
  assert.equal(lu.body.comments.length, 1);
  assert.equal((await api(plTokW, 'DELETE', `/campaigns/${cid}/entries/${id}`)).status, 200);
  assert.equal((await api(plTok, 'GET', `/campaigns/${cid}/entries/${id}`)).status, 404);
});

test('rejeu sûr : même Idempotency-Key, même jet', async () => {
  const h = { 'idempotency-key': 'jet-v1-1' };
  const a = await api(plTokW, 'POST', `/campaigns/${cid}/dice`, { expr: '1d20+2', label: 'Perception', characterId: aldric }, h);
  const b = await api(plTokW, 'POST', `/campaigns/${cid}/dice`, { expr: '1d20+2', label: 'Perception', characterId: aldric }, h);
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal(a.body.id, b.body.id);
  assert.equal(a.body.visibility, 'private');
  const liste = await api(plTok, 'GET', `/campaigns/${cid}/dice?mine=1`);
  assert.equal(liste.body.items.filter((x) => x.id === a.body.id).length, 1);
  // un jet privé n'est pas lu par un autre joueur
  assert.ok(!(await api(autreTok, 'GET', `/campaigns/${cid}/dice`)).body.items.some((x) => x.id === a.body.id));
});

test('fiche : geste de jeu sur son personnage, annulation, propositions jamais appliquées seules', async () => {
  const d = await api(plTokW, 'POST', `/campaigns/${cid}/characters/${aldric}/actions`, { action: 'damage', args: { amount: 5 } });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.character.sheet.hp.current, 23);
  const u = await api(plTokW, 'POST', `/campaigns/${cid}/characters/${aldric}/undo`);
  assert.equal(u.status, 200);
  assert.equal(u.body.character.sheet.hp.current, 28);
  const l = await api(plTok, 'GET', `/campaigns/${cid}/characters?owner=me`);
  assert.deepEqual(l.body.items.map((c) => c.id), [aldric]);
  assert.equal((await api(plTokW, 'POST', `/campaigns/${cid}/characters/${aldric}/actions`, { action: 'pas-un-geste' })).status, 400);
});

test('lecture : activité, recherche, campagne', async () => {
  const a = await api(plTok, 'GET', `/campaigns/${cid}/activity?limit=20`);
  assert.equal(a.status, 200);
  assert.ok(Array.isArray(a.body.items));
  const s = await api(plTok, 'GET', `/campaigns/${cid}/search?q=Aldric`);
  assert.equal(s.status, 200);
  assert.ok(s.body.characters.some((c) => c.id === aldric));
  assert.equal((await api(plTok, 'GET', `/campaigns/${cid}/search`)).status, 400);
  const c = await api(plTok, 'GET', `/campaigns/${cid}`);
  assert.equal(c.body.members.length, 4);
  assert.ok(c.body.members.every((m) => Object.keys(m).sort().join() === 'displayName,id,role,username'));
});

test('jeton limité à une campagne : les autres n’existent pas pour lui', async () => {
  const autre = (await P.gm.post('/api/campaigns', { name: 'Deuxième table' })).body.id;
  const lim = (await jeton(P.gm, { name: 'limité', campaignId: cid, scopes: ['read', 'gm'] })).token;
  const tout = (await jeton(P.gm, { name: 'toutes', scopes: ['read'] })).token;
  assert.deepEqual((await api(lim, 'GET', '/campaigns')).body.map((c) => c.id), [cid]);
  assert.equal((await api(lim, 'GET', `/campaigns/${autre}`)).status, 404);
  assert.equal((await api(lim, 'GET', `/campaigns/${autre}/entries`)).status, 404);
  assert.equal((await api(tout, 'GET', '/campaigns')).body.length, 2);
  assert.equal((await api(lim, 'GET', '/me')).body.token.campaignId, cid);
});

test('campagne archivée : lecture seule par l’API', async () => {
  const camp = (await P.gm.post('/api/campaigns', { name: 'Ancienne table' })).body.id;
  const t = (await jeton(P.gm, { name: 'archives', scopes: ['read', 'entries:write'] })).token;
  assert.equal((await api(t, 'POST', `/campaigns/${camp}/entries`, { type: 'note', title: 'avant' })).status, 201);
  assert.equal((await P.gm.post(`/api/campaigns/${camp}/lifecycle/archive`)).status, 200);
  const r = await api(t, 'POST', `/campaigns/${camp}/entries`, { type: 'note', title: 'après' });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'campaign_archived');
  assert.equal((await api(t, 'GET', `/campaigns/${camp}/entries`)).status, 200);
  assert.equal((await api(t, 'GET', `/campaigns/${camp}`)).body.archived, true);
});

test('révocation par son auteur, expiration, compte bloqué : 401 tout de suite', async () => {
  const c = await jeton(P.julien, { name: 'à révoquer' });
  assert.equal((await api(c.token, 'GET', '/me')).status, 200);
  const del = await P.julien.del(`/api/me/api-tokens/${c.item.id}`);
  assert.equal(del.status, 200); assert.equal(del.body.item.state, 'revoked');
  const r = await api(c.token, 'GET', '/me');
  assert.equal(r.status, 401); assert.equal(r.body.error.code, 'invalid_token');
  // un autre compte ne révoque pas ce jeton
  const d = await jeton(P.julien, { name: 'à moi' });
  assert.equal((await P.remy.del(`/api/me/api-tokens/${d.item.id}`)).status, 404);
  assert.equal((await api(d.token, 'GET', '/me')).status, 200);
  // expiré
  srv.ctx.db.prepare('UPDATE api_tokens SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', d.item.id);
  assert.equal((await api(d.token, 'GET', '/me')).status, 401);
  // compte bloqué
  const u = await srv.userClient('bloque');
  const t = (await jeton(u)).token;
  assert.equal((await api(t, 'GET', '/me')).status, 200);
  srv.ctx.db.prepare('UPDATE users SET disabled = 1 WHERE username = ?').run('bloque');
  assert.equal((await api(t, 'GET', '/me')).status, 401);
});

test('administrateur : liste sans secret, révocation journalisée, coupure de tous les jetons', async () => {
  const c = await jeton(P.remy, { name: 'robot de remy' });
  assert.equal((await P.julien.get('/api/admin/api-tokens')).status, 403);
  const l = await P.gm.get('/api/admin/api-tokens');
  assert.equal(l.status, 200);
  const it = l.body.items.find((x) => x.id === c.item.id);
  assert.ok(it); assert.equal(it.username, 'remy');
  assert.ok(!l.text.includes(c.token) && !l.text.includes(sha256(c.token)));
  assert.equal((await P.gm.post(`/api/admin/api-tokens/${c.item.id}/revoke`, {})).status, 400, 'confirmation demandée');
  assert.equal((await P.gm.post(`/api/admin/api-tokens/${c.item.id}/revoke`, { confirm: true })).status, 200);
  assert.equal((await api(c.token, 'GET', '/me')).status, 401);
  const mine = (await P.remy.get('/api/me/api-tokens')).body.items.find((x) => x.id === c.item.id);
  assert.equal(mine.revokedByAdmin, true);
  const log = srv.ctx.db.prepare("SELECT * FROM admin_audit WHERE action = 'api_token_revoked' ORDER BY rowid DESC").get();
  assert.ok(log && log.target_user_id === P.remy.user.id);
  // coupure : tout jeton refusé (403 api_tokens_off), création refusée ; rétablis : les jetons remarchent
  assert.equal((await P.julien.put('/api/admin/api-tokens/policy', { enabled: false, confirm: true })).status, 403);
  assert.equal((await P.gm.put('/api/admin/api-tokens/policy', { enabled: false })).status, 400);
  assert.deepEqual((await P.gm.put('/api/admin/api-tokens/policy', { enabled: false, confirm: true })).body, { enabled: false });
  const off = await api(plTok, 'GET', '/me');
  assert.equal(off.status, 403); assert.equal(off.body.error.code, 'api_tokens_off');
  assert.equal((await P.julien.post('/api/me/api-tokens', { name: 'x', password: MDP })).body.error.code, 'api_tokens_off');
  assert.equal((await P.julien.get('/api/me/api-tokens')).body.enabled, false);
  assert.ok(srv.ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'api_tokens_policy'").get());
  await P.gm.put('/api/admin/api-tokens/policy', { enabled: true, confirm: true });
  assert.equal((await api(plTok, 'GET', '/me')).status, 200);
});

test('double authentification obligatoire et pas activée : refus, comme dans l’appli', async () => {
  const t = (await jeton(P.gm, { name: 'avant la règle' })).token;
  assert.equal((await P.gm.put('/api/admin/mfa/policy', { admins: true, confirm: true })).status, 200);
  try {
    const r = await api(t, 'GET', '/me');
    assert.equal(r.status, 403); assert.equal(r.body.error.code, 'mfa_required');
    assert.equal((await api(plTok, 'GET', '/me')).status, 200, 'un joueur non administrateur n’est pas concerné');
  } finally {
    srv.ctx.db.prepare("DELETE FROM auth_policy WHERE key LIKE 'mfa%'").run();
  }
  assert.equal((await api(t, 'GET', '/me')).status, 200);
});

test('limite de débit par jeton : 429 avec Retry-After, les autres jetons ne sont pas touchés', async () => {
  const avant = srv.ctx.config.apiTokenRateLimit;
  srv.ctx.config.apiTokenRateLimit = 3;
  try {
    const t = (await jeton(P.remy, { name: 'pressé' })).token;
    const voisin = (await jeton(P.remy, { name: 'voisin' })).token;
    for (let i = 0; i < 3; i++) assert.equal((await api(t, 'GET', '/me')).status, 200);
    const r = await api(t, 'GET', '/me');
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'rate_limited');
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
    assert.equal(r.body.error.limit, 3);
    assert.equal((await api(voisin, 'GET', '/me')).status, 200);
  } finally { srv.ctx.config.apiTokenRateLimit = avant; }
});

test('route inconnue de /api/v1 : 404 JSON ; les routes de l’appli gardent leur comportement', async () => {
  const r = await api(plTok, 'GET', '/campaigns/x/nimporte');
  assert.equal(r.status, 404); assert.equal(r.body.error.code, 'not_found');
  // /api/me reste celui de l'appli (session), et refuse un jeton d'API
  const app = await fetch(`${srv.base}/api/me`, { headers: { authorization: `Bearer ${plTok}` } });
  assert.equal(app.status, 401);
  assert.equal((await P.julien.get('/api/me')).status, 200);
});

test('OpenAPI 3.1 : servie sans jeton, chaque route du registre décrite, références résolues, schémas compilables', async () => {
  const r = await fetch(`${srv.base}/api/v1/openapi.json`);
  assert.equal(r.status, 200);
  const doc = await r.json();
  assert.deepEqual(doc, JSON.parse(JSON.stringify(openapi({ lang: 'fr' }))));
  const en = await (await fetch(`${srv.base}/api/v1/openapi.json?lang=en`)).json();
  assert.equal(en.paths['/me'].get.summary, 'The token’s account, its scopes and its campaigns');
  assert.equal(doc.openapi, '3.1.0');
  assert.ok(doc.info.title && doc.info.version);
  assert.equal(doc.components.securitySchemes.bearerAuth.scheme, 'bearer');
  const ops = [];
  for (const [p, item] of Object.entries(doc.paths)) {
    assert.ok(p.startsWith('/'), p);
    const vars = [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const [m, op] of Object.entries(item)) {
      assert.ok(['get', 'post', 'put', 'patch', 'delete'].includes(m), `${m} ${p}`);
      assert.ok(op.operationId && op.summary && op.responses && Object.keys(op.responses).length, `${m} ${p}`);
      ops.push(op.operationId);
      const pp = (op.parameters || []).filter((x) => x.in === 'path').map((x) => x.name);
      assert.deepEqual(pp.sort(), vars.slice().sort(), `paramètres de chemin de ${m} ${p}`);
      for (const prm of op.parameters || []) assert.ok(prm.name && ['path', 'query', 'header'].includes(prm.in) && prm.schema, `${m} ${p} ${prm.name}`);
      for (const [code, rep] of Object.entries(op.responses)) assert.ok(/^[1-5]\d\d$/.test(code) && rep.description, `${m} ${p} ${code}`);
      if (p !== '/openapi.json') assert.ok(op.security?.[0]?.bearerAuth?.length === 1, `${m} ${p} : portée`);
    }
  }
  assert.equal(new Set(ops).size, ops.length, 'operationId uniques');
  for (const route of ROUTES) assert.ok(doc.paths[cheminOpenApi(route.chemin)]?.[route.methode.toLowerCase()], cleV1(route));
  assert.equal(ops.length, ROUTES.length + 1);
  // chaque $ref pointe vers un composant qui existe
  const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 40);
  for (const ref of new Set(refs)) assert.ok(doc.components.schemas[ref], ref);
  assert.ok(doc.components.schemas.DataQuest && doc.components.schemas.DataCollectionItem && doc.components.schemas.Fiche);
  if (ajv) {
    for (const [k, s] of Object.entries(doc.components.schemas)) assert.doesNotThrow(() => new Ajv({ strict: false }).compile(s), k);
    // une quête mal formée est refusée par le corps de création décrit
    const v = ajv.getSchema('openapi-v1#/paths/~1campaigns~1{cid}~1entries/post/requestBody/content/application~1json/schema');
    assert.ok(v({ type: 'quest', title: 'ok', data: { status: 'open' } }));
    assert.ok(!v({ type: 'quest', title: 'ko', data: { status: 'pas-un-statut' } }));
    assert.ok(!v({ type: 'quest', title: 'ko', inconnu: 1 }));
  }
});

test('chaque route de /api/v1 a été essayée ici avec une réponse conforme au contrat', () => {
  const manque = ROUTES.map(cleV1).filter((k) => !valides.get(k));
  assert.deepEqual(manque, []);
});
