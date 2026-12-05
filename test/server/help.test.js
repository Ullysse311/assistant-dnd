// Aide intégrée côté serveur : index des guides selon le compte (GET /api/help), guides bruts réservés
// (GET /api/docs/:name), nouveautés de la version en service, premiers pas comptés par campagne
// (GET /api/campaigns/:cid/first-steps).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, gm2;
before(async () => {
  srv = await startServer(); P = await party(srv); // noah : MJ et administrateur ; julien, remy : joueurs ; invite : invité
  // un MJ qui n'est pas administrateur
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'gm' })).body;
  gm2 = srv.client();
  const r = await gm2.post(`/api/invites/${inv.token}/accept`, { username: 'lea', password: 'motdepasse-solide', displayName: 'Léa', lang: 'en' });
  assert.equal(r.status, 201);
});
after(async () => { await srv.close(); });

const ids = (b) => b.guides.map((g) => g.id);

test('index de l’aide : guides lisibles selon le compte (le joueur ne voit ni le guide du MJ ni le déploiement)', async () => {
  const pl = await P.julien.get('/api/help');
  assert.equal(pl.status, 200);
  assert.deepEqual(ids(pl.body), ['joueur', 'connecteur']);
  assert.deepEqual(pl.body.who, { isAdmin: false, isGm: false });
  assert.deepEqual(ids((await gm2.get('/api/help')).body), ['joueur', 'mj', 'connecteur'], 'MJ non administrateur : sans le déploiement');
  assert.deepEqual(ids((await P.gm.get('/api/help')).body), ['joueur', 'mj', 'connecteur', 'deploiement']);
  assert.deepEqual(ids((await P.guest.get('/api/help')).body), ['joueur', 'connecteur']);
  assert.equal((await srv.client().get('/api/help')).status, 401);
  assert.match(pl.headers.get('cache-control') || '', /private/);
});

test('index de l’aide : sections découpées, clés stables, langue du compte ou demandée, adresse du serveur', async () => {
  const fr = (await P.gm.get('/api/help?lang=fr')).body;
  const en = (await P.gm.get('/api/help?lang=en')).body;
  assert.equal(fr.lang, 'fr');
  assert.equal(en.lang, 'en');
  const joueur = (b) => b.guides.find((g) => g.id === 'joueur');
  assert.match(joueur(fr).title, /Guide du joueur/);
  assert.match(joueur(en).title, /Player guide/i);
  const sac = (b) => joueur(b).sections.find((s) => s.keys.includes('sac'));
  assert.equal(sac(fr).level, 3);
  assert.ok(sac(fr).parent);
  assert.match(sac(fr).md, /Inventaire/);
  assert.match(sac(en).md, /Inventory/);
  assert.doesNotMatch(JSON.stringify(en.guides.find((g) => g.id === 'connecteur').sections.map((s) => s.title)), /[éèàù]/, 'titres anglais');
  const dep = en.guides.find((g) => g.id === 'deploiement');
  assert.ok(dep.sections.some((s) => s.keys.includes('mises-a-jour')));
  assert.doesNotMatch(JSON.stringify(fr), /<adresse-du-grimoire>|<grimoire-address>/, 'adresse du serveur substituée');
  // sans ?lang : la langue du compte (Léa a choisi l'anglais)
  assert.equal((await gm2.get('/api/help')).body.lang, 'en');
  assert.equal((await P.julien.get('/api/help')).body.lang, 'fr');
});

test('nouveautés : notes de la version en service, dans la langue demandée', async () => {
  const fr = (await P.julien.get('/api/help?lang=fr')).body;
  const en = (await P.julien.get('/api/help?lang=en')).body;
  assert.equal(fr.version, srv.ctx.version);
  assert.equal(fr.news.version, srv.ctx.version);
  assert.equal(fr.news.current, true);
  assert.equal(en.news.lang, 'en');
  assert.ok(en.news.highlights.length >= 3);
  assert.doesNotMatch(en.news.highlights.join(' '), /[éèàùç]/);
  assert.match(fr.news.md, /\*\*/);
});

test('guides bruts : guide du MJ réservé au MJ et à l’administrateur, déploiement à l’administrateur', async () => {
  assert.equal((await P.julien.get('/api/docs/joueur')).status, 200);
  assert.equal((await P.julien.get('/api/docs/connecteur')).status, 200);
  const mj = await P.julien.get('/api/docs/mj');
  assert.equal(mj.status, 403);
  assert.equal(mj.body.error.message, 'Réservé au MJ.');
  const dep = await P.julien.get('/api/docs/deploiement?lang=en');
  assert.equal(dep.status, 403);
  assert.equal((await gm2.get('/api/docs/mj')).status, 200);
  const dep2 = await gm2.get('/api/docs/deploiement');
  assert.equal(dep2.status, 403);
  assert.equal(dep2.body.error.message, 'Administrator only.', 'message dans la langue du compte');
  assert.equal((await P.gm.get('/api/docs/deploiement')).status, 200);
  assert.equal((await P.julien.get('/api/docs/inconnu')).status, 404);
  assert.equal((await P.julien.get('/api/docs/__proto__')).status, 404);
});

test('premiers pas du joueur : cochés d’après ce qu’il a fait, et seulement lui', async () => {
  const path = `/api/campaigns/${P.cid}/first-steps`;
  const done = async (c) => (await c.get(path)).body.steps.filter((s) => s.done).map((s) => s.id);
  const first = (await P.julien.get(path)).body;
  assert.equal(first.role, 'player');
  assert.deepEqual(first.steps.map((s) => s.id), ['perso', 'des', 'sac', 'carnet', 'wiki', 'soiree']);
  assert.deepEqual(await done(P.julien), []);
  assert.equal((await P.julien.post(`/api/campaigns/${P.cid}/dice`, { expr: '1d20' })).status, 201);
  assert.equal((await P.julien.post(`/api/campaigns/${P.cid}/entries`, { type: 'note', title: 'Indice', body: 'Une clé', visibility: 'private' })).status, 201);
  assert.deepEqual(await done(P.julien), ['des', 'carnet']);
  assert.deepEqual(await done(P.remy), [], 'les gestes de julien ne cochent rien pour remy');
  assert.equal((await P.julien.post(`/api/campaigns/${P.cid}/entries`, { type: 'npc', title: 'Lionel', visibility: 'group' })).status, 201);
  const c = await P.julien.post(`/api/campaigns/${P.cid}/characters`, { name: 'Tobin' });
  assert.equal(c.status, 201);
  assert.deepEqual(await done(P.julien), ['perso', 'des', 'carnet', 'wiki']);
  const guest = (await P.guest.get(path)).body;
  assert.deepEqual(guest, { role: 'guest', steps: [] }, 'un invité n’a pas de premiers pas');
  assert.equal((await srv.client().get(path)).status, 401);
  const other = await srv.userClient('etranger');
  assert.equal((await other.get(path)).status, 404, 'hors de la campagne : rien');
});

test('premiers pas du MJ : campagne, invitations, contenu maison, rencontre, écran de table, soirée, XP', async () => {
  const path = `/api/campaigns/${P.cid}/first-steps`;
  const res = (await P.gm.get(path)).body;
  assert.equal(res.role, 'gm');
  assert.deepEqual(res.steps.map((s) => s.id), ['campagne', 'inviter', 'maison', 'rencontre', 'ecran', 'soiree', 'butin']);
  const done = async () => (await P.gm.get(path)).body.steps.filter((s) => s.done).map((s) => s.id);
  assert.deepEqual(await done(), ['campagne', 'inviter'], 'campagne menée, joueurs invités');
  assert.equal((await P.gm.post(`/api/campaigns/${P.cid}/entries`, { type: 'encounter', title: 'Gobelins', visibility: 'private', data: { lines: [] } })).status, 201);
  assert.equal((await P.gm.post(`/api/campaigns/${P.cid}/homebrew`, { kind: 'regle', data: { n: 'Règle maison', t: 'Texte.' } })).status, 201);
  const tv = await P.gm.post(`/api/campaigns/${P.cid}/display-tokens`, { label: 'Télé' });
  assert.equal(tv.status, 201, tv.text);
  assert.deepEqual(await done(), ['campagne', 'inviter', 'maison', 'rencontre', 'ecran']);
  const so = await P.gm.post(`/api/campaigns/${P.cid}/sessions`, {});
  assert.equal(so.status, 201, so.text);
  assert.ok((await done()).includes('soiree'), 'soirée lancée');
  assert.ok(!(await P.remy.get(path)).body.steps.find((s) => s.id === 'soiree').done, 'remy n’a pas encore dit « Je suis là »');
  assert.equal((await P.remy.post(`/api/campaigns/${P.cid}/sessions/${so.body.id}/join`, {})).status, 200);
  assert.ok((await P.remy.get(path)).body.steps.find((s) => s.id === 'soiree').done, 'présent à la soirée');
  // la rencontre d'un autre MJ ne compte pas pour Léa ; la campagne, oui
  const lea = (await gm2.get(path)).body.steps.filter((s) => s.done).map((s) => s.id);
  assert.ok(lea.includes('campagne') && lea.includes('maison') && !lea.includes('rencontre'), lea.join(','));
});
