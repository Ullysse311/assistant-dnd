// Chantier E côté serveur : extraits sans syntaxe interne (QA B-05) et sans fuite de titre, réglage de campagne
// « statistiques SRD » (MJ seulement), données des registres et du bestiaire stockées telles quelles (lecture tolérante)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });
const B = () => `/api/campaigns/${P.cid}`;

test('extraits : [[entry:ID|Nom]] → Nom, parenthèses gardées, lien nu résolu seulement si lisible', async () => {
  const { julien, remy, gm } = P;
  const secret = (await julien.post(`${B()}/entries`, { type: 'npc', title: 'Agent secret', visibility: 'private', body: 'x' })).body;
  const pub = (await julien.post(`${B()}/entries`, { type: 'npc', title: 'Lionel Windwalker', visibility: 'group', body: 'x' })).body;
  const body = `Travaille pour [[entry:${pub.id}|Lionel]] (session 4). Payé par [[entry:${secret.id}]] et [[entry:${pub.id}]]. **Fiable** ?`;
  const n = (await julien.post(`${B()}/entries`, { type: 'npc', title: 'Informateur', visibility: 'group', body })).body;
  const ex = async (c) => (await c.get(`${B()}/entries?type=npc&limit=50`)).body.items.find((x) => x.id === n.id).excerpt;
  // l'auteur lit les deux fiches : titres résolus
  assert.equal(await ex(julien), 'Travaille pour Lionel (session 4). Payé par Agent secret et Lionel Windwalker. Fiable ?');
  // Rémy ne lit pas la fiche privée : son titre ne fuit pas par l'extrait
  const r = await ex(remy);
  assert.ok(!r.includes('Agent secret') && !r.includes('entry:') && r.includes('(session 4)'), r);
  assert.ok(!(await ex(gm)).includes('Agent secret'), 'le MJ ne lit pas une fiche privée');
  // la recherche renvoie aussi des extraits propres
  const s = (await remy.get(`${B()}/search?q=informateur&srd=0`)).body.entries.find((x) => x.id === n.id);
  assert.ok(s && !String(s.excerpt).includes('entry:'), JSON.stringify(s));
});

test('réglage « statistiques SRD » : le MJ le règle, un joueur non ; tous le lisent', async () => {
  const { gm, remy } = P;
  assert.equal((await remy.patch(B(), { settings: { srdStats: 'always' } })).status, 403);
  assert.equal((await gm.patch(B(), { settings: { srdStats: 'never' } })).status, 200);
  assert.equal((await remy.get(B())).body.settings.srdStats, 'never');
  await gm.patch(B(), { settings: { srdStats: 'revealed' } });
});

test('bestiaire et registres : champs additionnels conservés (crédit, fiche SRD, réserve, liens), le MJ révèle une créature publiée', async () => {
  const { remy, gm, julien } = P;
  const c = (await remy.post(`${B()}/entries`, { type: 'creature', title: 'Cerbère', visibility: 'group', data: { status: 'met', srd: { kind: 'monstre', id: 'hell-hound' }, portraitAlt: 'Un chien à trois têtes', portraitCredit: 'Gustave Doré (1861)', portraitSource: 'https://commons.wikimedia.org/x', portraitLicense: 'pd' } })).body;
  // le MJ peut écrire une fiche publiée (srdShown) ; un autre joueur non (fiche non collaborative)
  const cur = (await gm.get(`${B()}/entries/${c.id}`)).body;
  const r = await gm.patch(`${B()}/entries/${c.id}`, { data: { ...cur.data, srdShown: true }, ifVersion: cur.version });
  assert.equal(r.status, 200, r.text);
  assert.equal((await remy.get(`${B()}/entries/${c.id}`)).body.data.srdShown, true);
  assert.equal((await remy.get(`${B()}/entries/${c.id}`)).body.data.portraitCredit, 'Gustave Doré (1861)');
  // registre : réglages et pièces typées, privés par défaut
  const col = (await remy.post(`${B()}/entries`, { type: 'collection', title: 'Boulangeries', data: { template: 'boulangeries', groupBy: 'adresse', summary: { sum: 'nb', avg: 'note' }, stock: { characterId: 'x', resource: 'pain', field: 'nb', sign: 1 } } })).body;
  const it = (await remy.post(`${B()}/entries`, { type: 'collection_item', parentId: col.id, title: 'Temple', data: { n: 1, adresse: 'Temple', note: 4.5, prix: 20, lieuWiki: { id: c.id, title: 'Cerbère' } } })).body;
  assert.equal(it.visibility, 'private');
  const got = (await remy.get(`${B()}/entries/${col.id}`)).body;
  assert.deepEqual(got.children.find((x) => x.id === it.id).data.lieuWiki, { id: c.id, title: 'Cerbère' });
  assert.equal((await julien.get(`${B()}/entries/${col.id}`)).status, 404, 'registre privé');
});

test('tables aléatoires du MJ : type « table », lignes conservées, privée invisible du joueur', async () => {
  const { gm, remy } = P;
  const rows = [{ text: 'Une patrouille de 2d4 gardes', w: 3 }, { text: '[[Météo]] toute la journée', w: 2 }, { text: 'Rien', w: 1 }];
  const t = await gm.post(`${B()}/entries`, { type: 'table', title: 'Événements de route', visibility: 'private', body: '', data: { rows } });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const mine = (await gm.get(`${B()}/entries?type=table&owner=me&limit=200&full=1`)).body.items.find((x) => x.id === t.body.id);
  assert.deepEqual(mine.data.rows, rows);
  assert.ok(!(await remy.get(`${B()}/entries?type=table&limit=200`)).body.items.some((x) => x.id === t.body.id), 'table privée visible du joueur');
  assert.equal((await remy.get(`${B()}/entries/${t.body.id}`)).status, 404);
  assert.equal((await gm.del(`${B()}/entries/${t.body.id}`)).status, 200);
});

test('listes de règles : type « list », privée puis partagée, la table ne modifie qu’avec « collab »', async () => {
  const { julien, remy, guest } = P;
  const items = [{ k: 'sort', id: 'fireball', n: 'Fireball', fr: 'Boule de feu', note: 'Préparé' }, { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde' }];
  const l = (await julien.post(`${B()}/entries`, { type: 'list', title: 'Achats prévus', visibility: 'private', body: '', data: { items } })).body;
  assert.equal(l.type, 'list');
  assert.deepEqual(l.data.items, items);
  const seen = async (c) => (await c.get(`${B()}/entries?type=list&limit=200&sort=title`)).body.items.find((x) => x.id === l.id);
  assert.equal(await seen(remy), undefined, 'liste privée invisible des autres');
  // partagée avec la table : lisible (invité compris), pas modifiable sans « collab »
  await julien.post(`${B()}/entries/${l.id}/visibility`, { visibility: 'group' });
  const r = await seen(remy);
  assert.ok(r && !r.canWrite && !r.mine && r.ownerName, JSON.stringify(r));
  assert.ok(await seen(guest), 'l’invité lit une liste partagée');
  assert.equal((await remy.patch(`${B()}/entries/${l.id}`, { data: { items: [] }, ifVersion: r.version })).status, 403);
  assert.equal((await remy.patch(`${B()}/entries/${l.id}`, { collab: true, ifVersion: r.version })).status, 403, 'seul l’auteur ouvre la liste à la table');
  const open = await julien.patch(`${B()}/entries/${l.id}`, { collab: true, ifVersion: r.version });
  assert.equal(open.status, 200, open.text);
  const r2 = await seen(remy);
  assert.ok(r2.canWrite && r2.collab);
  const add = await remy.patch(`${B()}/entries/${l.id}`, { data: { items: [...items, { k: 'objet', id: 'bag-of-holding', n: 'Bag of Holding', fr: 'Sac sans fond' }] }, ifVersion: r2.version });
  assert.equal(add.status, 200, add.text);
  assert.equal((await seen(julien)).data.items.length, 3);
  assert.equal((await remy.patch(`${B()}/entries/${l.id}`, { data: { items: [] }, ifVersion: r2.version })).status, 409, 'version périmée');
});
