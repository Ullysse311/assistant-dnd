// 3.2 (lot 8, AD10) : identité de l'instance et page d'accueil publique. Validation (nom, emblème dessiné ou image
// PNG/WebP/JPEG, jamais SVG, couleurs), administrateur complet seul, page COUPÉE par défaut, une campagne n'y figure que
// si un MJ actuel l'a demandé ; QA5 : aucun canari d'une campagne (entrées, fiches, membres) sur la page publique.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { validerIdentite, lireIdentite, IDENTITE_DEFAUT, EMBLEMES } from '../../shared/identite.js';

const Y = { confirm: true };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let srv, P, B, autreCid;

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  autreCid = (await P.gm.post('/api/campaigns', { name: 'CANARI-CAMPAGNE-NON-DEMANDEE' })).body.id;
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'npc', title: 'CANARI-ENTREE', body: 'CANARI-ENTREE', visibility: 'group' })).status, 201);
});
after(() => srv?.close());

test('logique pure : valeurs par défaut, emblème dessiné ou image (jamais SVG), couleurs, longueurs', () => {
  assert.deepEqual(lireIdentite(null), JSON.parse(JSON.stringify(IDENTITE_DEFAUT)));
  assert.deepEqual(lireIdentite('pas du json'), JSON.parse(JSON.stringify(IDENTITE_DEFAUT)));
  assert.equal(validerIdentite({ name: '  La   Guilde  ' }).value.name, 'La Guilde');
  assert.equal(validerIdentite({ name: 'x'.repeat(61) }).field, 'name');
  for (const id of EMBLEMES) assert.equal(validerIdentite({ emblem: { kind: 'builtin', id } }).ok, true);
  assert.equal(validerIdentite({ emblem: { kind: 'builtin', id: 'inconnu' } }).ok, false);
  assert.equal(validerIdentite({ emblem: { kind: 'image', data: PNG } }).ok, true);
  assert.equal(validerIdentite({ emblem: { kind: 'image', data: 'data:image/svg+xml;base64,PHN2Zz4=' } }).ok, false, 'pas de SVG');
  assert.equal(validerIdentite({ emblem: { kind: 'image', data: `data:image/png;base64,${'A'.repeat(100 * 1024)}` } }).ok, false, 'trop grosse');
  assert.equal(validerIdentite({ colors: { accent: '#ABCDEF' } }).value.colors.accent, '#abcdef');
  assert.equal(validerIdentite({ colors: { primary: 'red' } }).field, 'colors.primary');
  assert.equal(validerIdentite({ colors: { primary: '#123' } }).ok, false);
  assert.equal(validerIdentite({ publicPage: { on: 'oui' } }).value.publicPage.on, false, 'seulement true allume');
  assert.equal(validerIdentite({ publicPage: { text: { fr: 'x'.repeat(1001) } } }).field, 'publicPage.text.fr');
  // champs absents : valeur actuelle gardée
  const cur = validerIdentite({ name: 'A', colors: { accent: '#000000' } }).value;
  assert.deepEqual(validerIdentite({ name: 'B' }, cur).value.colors.accent, '#000000');
});

test('par défaut : nom vide, page d’accueil coupée ; lisible sans connexion ; rien d’une campagne', async () => {
  const r = await srv.client().get('/api/instance');
  assert.equal(r.status, 200);
  assert.equal(r.body.name, '');
  assert.equal(r.body.publicPage, null);
  assert.ok(!r.text.includes('CANARI') && !r.text.includes('Mages de Toulouse'));
  // /me : l'identité est jointe aux fonctions du serveur
  assert.deepEqual(Object.keys((await P.julien.get('/api/me')).body.features.identity).sort(), ['colors', 'emblem', 'name']);
});

test('réglage : administrateur complet seul, confirmé, validé, journalisé', async () => {
  assert.equal((await P.julien.get('/api/admin/identity')).status, 403);
  const co = await srv.userClient('coadm');
  assert.equal((await P.gm.post(`/api/admin/roles/${co.user.id}`, { ...Y, portees: ['comptes', 'campagnes', 'sauvegardes', 'surveillance'] })).status, 200);
  assert.equal((await co.get('/api/admin/identity')).status, 403);
  assert.equal((await co.put('/api/admin/identity', { ...Y, name: 'Pirate' })).status, 403);
  assert.equal((await P.gm.put('/api/admin/identity', { name: 'X' })).body.error.code, 'confirm_required');
  const bad = await P.gm.put('/api/admin/identity', { ...Y, emblem: { kind: 'image', data: 'data:image/svg+xml;base64,PHN2Zz4=' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'bad_identity');
  assert.equal(bad.body.error.field, 'emblem');
  const ok = await P.gm.put('/api/admin/identity', { ...Y, name: 'La Guilde du Nord', emblem: { kind: 'image', data: PNG }, colors: { primary: '#224466', accent: '#ddaa33' } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.name, 'La Guilde du Nord');
  const pub = (await srv.client().get('/api/instance')).body;
  assert.equal(pub.name, 'La Guilde du Nord');
  assert.equal(pub.emblem.data, PNG);
  assert.equal(pub.colors.primary, '#224466');
  assert.equal(pub.publicPage, null, 'toujours coupée');
  // /me ne transporte pas l'image importée (GET /instance la donne)
  assert.deepEqual((await P.julien.get('/api/me')).body.features.identity.emblem, { kind: 'image' });
  assert.ok(srv.ctx.db.prepare("SELECT 1 FROM admin_audit WHERE action = 'instance_identity'").get());
});

test('page d’accueil publique : allumée par l’administrateur, une campagne seulement si son MJ le demande (QA5)', async () => {
  assert.equal((await P.gm.put('/api/admin/identity', { ...Y, publicPage: { on: true, text: { fr: 'Bienvenue, voyageurs.', en: 'Welcome, travellers.' } } })).status, 200);
  let pub = (await srv.client().get('/api/instance')).body;
  assert.deepEqual(pub.publicPage, { text: { fr: 'Bienvenue, voyageurs.', en: 'Welcome, travellers.' }, campaigns: [] }, 'aucune campagne sans son MJ');
  // un joueur ne peut pas inscrire la campagne
  assert.equal((await P.julien.put(`${B}/public-listing`, { listed: true, pitch: 'je triche' })).status, 403);
  assert.equal((await P.julien.get(`${B}/public-listing`)).status, 403);
  assert.equal((await P.gm.put(`${B}/public-listing`, { listed: true, pitch: 'x'.repeat(301) })).status, 400);
  const r = await P.gm.put(`${B}/public-listing`, { listed: true, pitch: 'Exploration le jeudi soir.' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { listed: true, pitch: 'Exploration le jeudi soir.', pageOn: true });
  const res = await srv.client().get('/api/instance');
  pub = res.body;
  assert.deepEqual(pub.publicPage.campaigns, [{ name: 'Mages de Toulouse', pitch: 'Exploration le jeudi soir.' }]);
  // rien d'autre : ni identifiant, ni membres, ni entrées, ni l'autre campagne
  for (const s of ['CANARI', P.cid, 'julien', 'remy', 'noah', autreCid]) assert.ok(!res.text.includes(s), `« ${s} » sur la page publique`);
  // page coupée : la campagne inscrite disparaît
  assert.equal((await P.gm.put('/api/admin/identity', { ...Y, publicPage: { on: false } })).status, 200);
  assert.equal((await srv.client().get('/api/instance')).body.publicPage, null);
  // rallumée : elle revient ; le MJ la retire : elle part
  assert.equal((await P.gm.put('/api/admin/identity', { ...Y, publicPage: { on: true } })).status, 200);
  assert.equal((await srv.client().get('/api/instance')).body.publicPage.campaigns.length, 1);
  assert.equal((await P.gm.put(`${B}/public-listing`, { listed: false })).body.listed, false);
  assert.deepEqual((await srv.client().get('/api/instance')).body.publicPage.campaigns, []);
});

test('un MJ qui n’est plus MJ : sa campagne quitte la page ; campagne archivée : aussi', async () => {
  assert.equal((await P.gm.put(`${B}/public-listing`, { listed: true, pitch: 'P' })).status, 200);
  assert.equal((await srv.client().get('/api/instance')).body.publicPage.campaigns.length, 1);
  srv.ctx.db.prepare("UPDATE campaigns SET archived_at = ? WHERE id = ?").run(new Date().toISOString(), P.cid);
  assert.deepEqual((await srv.client().get('/api/instance')).body.publicPage.campaigns, []);
  srv.ctx.db.prepare('UPDATE campaigns SET archived_at = NULL WHERE id = ?').run(P.cid);
  srv.ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND user_id = ?").run(P.cid, P.gm.user.id);
  assert.deepEqual((await srv.client().get('/api/instance')).body.publicPage.campaigns, [], 'demandée par quelqu’un qui n’est plus MJ');
  srv.ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = ?").run(P.cid, P.gm.user.id);
});
