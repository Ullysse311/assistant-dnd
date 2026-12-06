// 2.4 (J3) « Créatures du personnage » : bloc résolu par le serveur, droits (joueur, MJ, autres), partage, annulation,
// combat (allié contrôlé par son joueur, une seule vérité pour les PV : la fiche), zone, Forme sauvage
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, mage, pala, druid;
const B = () => `/api/campaigns/${P.cid}`;
const act = (c, id, action, args = {}) => c.post(`${B()}/characters/${id}/actions`, { action, args });
const sheetOf = async (c, id) => (await c.get(`${B()}/characters/${id}`)).body.sheet;
const op = (c, id, action, args = {}) => c.post(`${B()}/combats/${id}/ops`, { action, args });
before(async () => {
  srv = await startServer(); P = await party(srv);
  const C = `${B()}/characters`;
  mage = (await P.julien.post(C, { name: 'Ysolde', sheet: R.newSheet({ name: 'Ysolde', classes: [{ id: 'wizard', level: 5 }] }), shareGroup: 'status' })).body.id;
  pala = (await P.remy.post(C, { name: 'Bran', sheet: R.newSheet({ name: 'Bran', classes: [{ id: 'paladin', level: 5 }] }), shareGroup: 'full' })).body.id;
  druid = (await P.remy.post(C, { name: 'Brin', sheet: R.newSheet({ name: 'Brin', classes: [{ id: 'druid', level: 2 }] }), shareGroup: 'full' })).body.id;
});
after(async () => { await srv.close(); });

test('ajout : le bloc vient de la référence de la campagne (jamais du client) ; règles du sort signalées', async () => {
  const r = await act(P.julien, mage, 'creatureAdd', { kind: 'familiar', ref: 'cat', type: 'fey', block: { id: 'cat', n: 'Cat', ty: 'beast', hp: 999, ac: 30 } });
  assert.equal(r.status, 200, r.text);
  const cat = r.body.character.sheet.creatures[0];
  assert.deepEqual([cat.kind, cat.ref, cat.hp.max, cat.ac, cat.stats.n, cat.stats.fr], ['familiar', 'cat', 2, 12, 'Cat', 'Chat']);
  assert.ok(r.body.msgs.some((m) => m.code === 'familiar-rules'));
  assert.equal((await act(P.julien, mage, 'creatureAdd', { kind: 'familiar', ref: 'nope-nope' })).status, 404);
  // historique de la fiche
  const h = (await P.julien.get(`${B()}/characters/${mage}/history`)).body;
  assert.match(JSON.stringify(h), /Familier ajouté/);
});

test('statistiques cachées par le MJ : un joueur ne tire pas n’importe quel bloc ; le MJ, si', async () => {
  // réglage par défaut « après révélation » : un ogre n'est pas une forme d'un sort du joueur
  const no = await act(P.julien, mage, 'creatureAdd', { kind: 'other', ref: 'ogre' });
  assert.equal(no.status, 403);
  assert.match(no.body.error.message, /révélé/);
  // Animate Dead : Skeleton ou Zombie, toujours permis
  assert.equal((await act(P.julien, mage, 'creatureAdd', { kind: 'undead', ref: 'zombie' })).status, 200);
  // le MJ ajoute n'importe quel bloc à la fiche d'un joueur
  const gm = await act(P.gm, mage, 'creatureAdd', { kind: 'other', ref: 'ogre', name: 'Grok' });
  assert.equal(gm.status, 200, gm.text);
  // « toujours » : le joueur peut aussi
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'always' } });
  assert.equal((await act(P.julien, mage, 'creatureAdd', { kind: 'other', ref: 'ogre' })).status, 200);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'revealed' } });
  // fiche masquée par le MJ : introuvable pour le joueur
  await P.gm.put(`${B()}/reference/monstre/rat/hidden`, { hidden: true });
  assert.equal((await act(P.julien, mage, 'creatureAdd', { kind: 'familiar', ref: 'rat' })).status, 404);
  await P.gm.put(`${B()}/reference/monstre/rat/hidden`, { hidden: false });
  // ménage : on ne garde que le chat
  for (const c of (await sheetOf(P.julien, mage)).creatures.filter((x) => x.kind !== 'familiar')) await act(P.julien, mage, 'creatureRemove', { id: c.id });
  assert.equal((await sheetOf(P.julien, mage)).creatures.length, 1);
});

test('droits : le MJ agit sur les créatures (et rien d’autre) ; un autre joueur, jamais', async () => {
  const cat = (await sheetOf(P.julien, mage)).creatures[0];
  assert.equal((await act(P.gm, mage, 'creatureHp', { id: cat.id, op: 'damage', amount: 1 })).status, 200);
  assert.equal((await act(P.gm, mage, 'damage', { amount: 1 })).status, 403, 'la fiche elle-même reste au joueur');
  assert.equal((await act(P.remy, mage, 'creatureHp', { id: cat.id, op: 'damage', amount: 1 })).status, 403);
  assert.equal((await act(P.guest, mage, 'creatureHp', { id: cat.id, op: 'damage', amount: 1 })).status, 403);
  // partage « état » au groupe : le résumé des créatures (nom, santé en mot), pas leurs PV
  const seen = (await P.remy.get(`${B()}/characters/${mage}`)).body;
  assert.equal(seen.sheet, undefined);
  assert.deepEqual(seen.creatures.map((c) => [c.name, c.hpState, c.kind]), [['Chat', 'bloodied', 'familiar']]);
  assert.equal(JSON.stringify(seen.creatures).includes('"hp"'), false);
  await act(P.gm, mage, 'creatureHp', { id: cat.id, op: 'heal', amount: 5 });
});

test('annulation du joueur : les dégâts infligés par le MJ à sa créature ne s’effacent pas', async () => {
  const cat = (await sheetOf(P.julien, mage)).creatures[0];
  await act(P.julien, mage, 'damage', { amount: 3 });
  await act(P.gm, mage, 'creatureHp', { id: cat.id, op: 'damage', amount: 1 });
  const u = await P.julien.post(`${B()}/characters/${mage}/undo`);
  assert.equal(u.status, 200, u.text);
  const s = u.body.character.sheet;
  assert.equal(s.hp.current, s.hp.max, 'le geste du joueur est annulé');
  assert.equal(s.creatures[0].hp.current, 1, 'la blessure du MJ reste');
  await act(P.julien, mage, 'creatureHp', { id: cat.id, op: 'heal', amount: 5 });
});

test('combat : la créature rejoint comme alliée de son joueur ; PV, CA et états lus et écrits sur la fiche', async () => {
  const cat = (await sheetOf(P.julien, mage)).creatures[0];
  const c = (await P.gm.post(`${B()}/combats`, { name: 'Crypte', combatants: [{ name: 'Goblin', init: 11, hp: 7 }] })).body;
  await op(P.julien, c.id, 'join', { characterId: mage, init: 15 });
  const j = await op(P.julien, c.id, 'creatureJoin', { characterId: mage, creatureId: cat.id, init: 13 });
  assert.equal(j.status, 200, j.text);
  const ally = j.body.order.find((x) => x.creature);
  assert.deepEqual([ally.kind, ally.name, ally.ownerId, ally.init, ally.hp.current, ally.ac, ally.canEdit], ['ally', 'Chat', P.julien.user.id, 13, 2, 12, true]);
  assert.equal((await op(P.julien, c.id, 'creatureJoin', { characterId: mage, creatureId: cat.id })).status, 409);
  assert.equal((await op(P.remy, c.id, 'creatureJoin', { characterId: mage, creatureId: cat.id })).status, 403);
  // vue d'un autre joueur (partage « état ») : santé en mot, pas de PV
  const rv = (await P.remy.get(`${B()}/combat`)).body.current.order.find((x) => x.creature);
  assert.equal(rv.hp, undefined); assert.equal(rv.hpState, 'unhurt'); assert.equal(rv.canEdit, false);
  // le MJ blesse la créature depuis le combat : la fiche change (une seule vérité)
  const d = await op(P.gm, c.id, 'update', { id: ally.id, damage: 1 });
  assert.equal(d.status, 200, d.text);
  assert.equal((await sheetOf(P.julien, mage)).creatures[0].hp.current, 1);
  assert.equal(d.body.order.find((x) => x.creature).hp.current, 1);
  // états : le joueur, sur la fiche ; un autre joueur, refusé
  assert.equal((await op(P.julien, c.id, 'conditions', { id: ally.id, conditions: ['prone'] })).status, 200);
  assert.deepEqual((await sheetOf(P.julien, mage)).creatures[0].conditions, ['prone']);
  const no = await op(P.remy, c.id, 'conditions', { id: ally.id, conditions: [] });
  assert.equal(no.status, 403); assert.equal(no.body.error.code, 'creature_owner_only');
  // son tour : « c'est à toi » au joueur, qui passe le tour lui-même
  await op(P.gm, c.id, 'next'); // Ysolde (15) → Chat (13)
  const v = (await P.julien.get(`${B()}/combat`)).body.current;
  assert.equal(v.order.find((x) => x.id === v.turnId).creature.id, cat.id);
  assert.equal((await op(P.julien, c.id, 'next')).status, 200);
  // à 0 PV, son tour est sauté
  await op(P.gm, c.id, 'update', { id: ally.id, damage: 5 });
  await op(P.gm, c.id, 'next'); // Goblin → Ysolde
  const after = (await op(P.julien, c.id, 'next')).body; // Ysolde → (Chat sauté) → Goblin
  assert.equal(after.order.find((x) => x.id === after.turnId).name, 'Goblin');
  await op(P.gm, c.id, 'end');
  await act(P.julien, mage, 'creatureHp', { id: cat.id, op: 'heal', amount: 5 });
  await act(P.julien, mage, 'creatureCond', { id: cat.id, conditions: [] });
});

test('destrier : il partage l’initiative de son cavalier et joue juste après lui ; zone appliquée à sa fiche', async () => {
  const r = await act(P.remy, pala, 'creatureAdd', { kind: 'steed', level: 2, type: 'celestial', name: 'Aube' });
  assert.equal(r.status, 200, r.text);
  const steed = r.body.character.sheet.creatures[0];
  const c = (await P.gm.post(`${B()}/combats`, { name: 'Pont', combatants: [{ name: 'Ogre', init: 12, hp: 68 }] })).body;
  await op(P.remy, c.id, 'join', { characterId: pala, init: 12 });
  const v = (await op(P.remy, c.id, 'creatureJoin', { characterId: pala, creatureId: steed.id })).body;
  assert.deepEqual(v.order.map((x) => [x.name, x.init]), [['Bran', 12], ['Aube', 12], ['Ogre', 12]]);
  const ally = v.order.find((x) => x.creature);
  // zone : sauvegarde de la créature lancée par le serveur, dégâts écrits sur la fiche à l'application
  const z = await op(P.gm, c.id, 'zone', { targets: [ally.id], name: 'Fireball', given: 10, type: 'fire', ab: 'dex', dc: 30 });
  assert.equal(z.status, 200, z.text);
  const zone = z.body.zones.at(-1);
  assert.equal(zone.rows[0].ok, false);
  const a = await op(P.gm, c.id, 'zoneApply', { zone: zone.id });
  assert.equal(a.status, 200, a.text);
  assert.equal((await sheetOf(P.remy, pala)).creatures[0].hp.current, 25 - 10);
  assert.equal(a.body.order.find((x) => x.creature).hp.current, 15);
  await op(P.gm, c.id, 'end');
});

test('Forme sauvage : la forme prise donne sa CA au combat ; formes connues sans PV propres', async () => {
  const add = await act(P.remy, druid, 'creatureAdd', { kind: 'wildshape', ref: 'wolf' });
  assert.equal(add.status, 200, add.text);
  const wolf = add.body.character.sheet.creatures[0];
  assert.equal(wolf.hp, undefined);
  const c = (await P.gm.post(`${B()}/combats`, { name: 'Forêt' })).body;
  await op(P.remy, c.id, 'join', { characterId: druid, init: 9 });
  const before = (await P.remy.get(`${B()}/combat`)).body.current.order.find((x) => x.characterId === druid).ac;
  const w = await act(P.remy, druid, 'feature', { id: 'wild-shape', creature: wolf.id });
  assert.equal(w.status, 200, w.text);
  const now = (await P.remy.get(`${B()}/combat`)).body.current.order.find((x) => x.characterId === druid).ac;
  assert.equal(now, 12); assert.notEqual(before, undefined);
  // une forme sauvage n'entre pas seule dans le combat (c'est le druide)
  assert.equal((await op(P.remy, c.id, 'creatureJoin', { characterId: druid, creatureId: wolf.id })).status, 404);
  await op(P.gm, c.id, 'end');
});
