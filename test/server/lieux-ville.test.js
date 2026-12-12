// 4.0 (chantier lieux-ville) : une carte de ville côté serveur : le joueur ne reçoit du dessin que la partie révélée
// (ni graine ni réglages), ne peut ni réécrire ni révéler le dessin, ne voit pas les repères de lieux cachés ; repère de
// lieu vérifié par le schéma ; fiche du lieu privée au MJ ; niveau « ville » dans l'atlas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { generate, modelToData } from '../../shared/mapgen.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const E = (cid) => `/api/campaigns/${cid}/entries`;
const SEED = 'ville-secrete-3';
/** Bourg généré, le quart nord-ouest révélé. */
function bourg() {
  const m = generate({ type: 'town', taille: 'bourg', seed: SEED, density: 0.5 });
  const rev = m.rev.split('');
  for (let y = 0; y < m.rows / 2; y++) for (let x = 0; x < m.cols / 2; x++) rev[y * m.cols + x] = 'r';
  return { m, data: modelToData({ ...m, rev: rev.join('') }, { fog: true }) };
}

test('ville : le MJ reçoit tout, un joueur seulement la partie révélée, sans graine ; le dessin est protégé', async () => {
  const { gm, cid } = P;
  const joueur = P.remy;
  const { m, data } = bourg();
  const map = (await gm.post(E(cid), { type: 'map', title: m.nom, visibility: 'group', data })).body;
  assert.equal(map.data.gen.type, 'town');
  assert.equal(map.data.ville.bat.length, m.ville.bat.length, 'le MJ garde tout le dessin');
  const vu = (await joueur.get(`${E(cid)}/${map.id}`)).body;
  assert.ok(vu.data.ville, 'le joueur reçoit le dessin révélé');
  assert.ok(vu.data.ville.bat.length > 0 && vu.data.ville.bat.length < m.ville.bat.length, 'une partie des maisons seulement');
  assert.ok(!JSON.stringify(vu).includes(SEED) && !vu.data.gen, 'ni graine ni réglages');
  const W = m.cols * m.cell, H = m.rows * m.cell;
  for (const b of vu.data.ville.bat) {
    const cx = b.p.filter((_, k) => k % 2 === 0).reduce((a, v) => a + v, 0) / (b.p.length / 2);
    const cy = b.p.filter((_, k) => k % 2 === 1).reduce((a, v) => a + v, 0) / (b.p.length / 2);
    assert.ok(cx < W / 2 + m.cell && cy < H / 2 + m.cell, 'seulement les maisons du quart révélé');
  }
  // le joueur renvoie sa vue avec un autre dessin : le dessin du MJ reste
  const r = await joueur.patch(`${E(cid)}/${map.id}`, { data: { ...vu.data, ville: { ...vu.data.ville, bat: [] } }, ifVersion: vu.version });
  assert.equal(r.status, 200, r.text);
  const apres = (await gm.get(`${E(cid)}/${map.id}`)).body;
  assert.equal(apres.data.ville.bat.length, m.ville.bat.length, 'dessin intact');
  // MJ : dessin illisible refusé
  const bad = await gm.patch(`${E(cid)}/${map.id}`, { data: { ...data, ville: { ...data.ville, rues: [{ id: 1, k: 7, w: 2, p: [0, 0, 1, 1] }] } } });
  assert.equal(bad.status, 400, bad.text);
  // atlas : niveau « ville »
  const atlas = (await gm.get(`/api/campaigns/${cid}/atlas`)).body;
  const noeud = JSON.stringify(atlas);
  assert.ok(noeud.includes(map.id), 'la ville est dans l’atlas');
  assert.match(noeud, new RegExp(`"id":"${map.id}"[^}]*"niveau":"city"`), 'au niveau des villes');
});

test('ville : repères de lieux — cachés au joueur, révélés à la demande, données vérifiées ; fiche privée du MJ', async () => {
  const { gm, cid } = P;
  const joueur = P.remy;
  const { m, data } = bourg();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Bourg des essais', visibility: 'group', data })).body;
  const l = m.lieux[0];
  const lieu = { ...l.lieu, auto: true, ref: l.id };
  const pin = await gm.post(E(cid), { type: 'pin', title: lieu.nom, parentId: map.id, visibility: 'gm', data: { x: l.x, y: l.y, entryId: null, revealed: false, kind: 'pin', lieu } });
  assert.equal(pin.status, 201, pin.text);
  assert.deepEqual(pin.body.data.lieu, lieu);
  const liste = (c) => c.get(`${E(cid)}?type=pin&parent=${map.id}&limit=500&full=1`).then((r) => r.body.items || r.body);
  assert.equal((await liste(gm)).length, 1);
  assert.equal((await liste(joueur)).length, 0, 'repère caché invisible du joueur');
  assert.equal((await joueur.get(`${E(cid)}/${pin.body.id}`)).status, 404, 'ni par son identifiant');
  assert.ok(!JSON.stringify((await joueur.get(`${E(cid)}/${map.id}`)).body).includes(lieu.nom), 'ni par la carte');
  // type ou taille inconnus refusés
  for (const bad of [{ ...lieu, type: 'repaire' }, { ...lieu, taille: 'immense' }]) {
    const r = await gm.post(E(cid), { type: 'pin', title: 'x', parentId: map.id, visibility: 'gm', data: { x: 0.5, y: 0.5, lieu: bad } });
    assert.equal(r.status, 400, r.text);
  }
  // « Entrer » : une fiche de lieu privée, liée au repère
  const fiche = await gm.post(E(cid), { type: 'place', title: lieu.nom, body: 'Auberge', visibility: 'private', data: { tags: ['lieu-ville', lieu.type], map: { mapId: map.id, x: l.x, y: l.y } } });
  assert.equal(fiche.status, 201, fiche.text);
  const lie = await gm.patch(`${E(cid)}/${pin.body.id}`, { data: { ...pin.body.data, entryId: fiche.body.id }, ifVersion: pin.body.version });
  assert.equal(lie.status, 200, lie.text);
  assert.equal((await joueur.get(`${E(cid)}/${fiche.body.id}`)).status, 404, 'fiche privée au MJ');
  // révélé : le joueur voit le repère, jamais la fiche privée
  const rv = await gm.patch(`${E(cid)}/${pin.body.id}`, { visibility: 'group', ifVersion: lie.body.version });
  assert.equal(rv.status, 200, rv.text);
  const vus = await liste(joueur);
  assert.equal(vus.length, 1, 'repère révélé');
  assert.equal(vus[0].data.lieu.type, lieu.type);
  assert.ok(!JSON.stringify(vus).includes('Auberge'), 'le texte de la fiche privée ne part pas');
});
