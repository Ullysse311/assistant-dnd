// Matrice des permissions : qui lit et modifie quoi (règle d'or n°1)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const E = (cid) => `/api/campaigns/${cid}/entries`;

test('une note privée n’est lisible que par son auteur (ni MJ, ni admin, ni autres)', async () => {
  const { julien, remy, gm, guest, cid } = P;
  const n = (await julien.post(E(cid), { type: 'note', title: 'Mon secret', body: 'La chaussette est à Baldur' })).body;
  assert.equal(n.visibility, 'private');
  assert.equal((await julien.get(`${E(cid)}/${n.id}`)).status, 200);
  for (const c of [remy, gm, guest]) assert.equal((await c.get(`${E(cid)}/${n.id}`)).status, 404);
  for (const c of [remy, gm, guest]) {
    const l = (await c.get(`${E(cid)}?type=note`)).body.items;
    assert.ok(!l.some((x) => x.id === n.id), 'absente des listes');
    const s = (await c.get(`/api/campaigns/${cid}/search?q=chaussette&srd=0`)).body.entries;
    assert.ok(!s.some((x) => x.id === n.id), 'absente de la recherche');
  }
});

test('visibilité gm : auteur + MJ seulement', async () => {
  const { julien, remy, gm, guest, cid } = P;
  const n = (await julien.post(E(cid), { type: 'question', title: 'Question au MJ', visibility: 'gm' })).body;
  assert.equal((await gm.get(`${E(cid)}/${n.id}`)).status, 200);
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 404);
  assert.equal((await guest.get(`${E(cid)}/${n.id}`)).status, 404);
  // le MJ lit mais ne modifie pas une entrée gm d'un joueur
  assert.equal((await gm.patch(`${E(cid)}/${n.id}`, { title: 'x' })).status, 403);
});

test('visibilité custom : seulement les membres listés', async () => {
  const { julien, remy, gm, cid } = P;
  const n = (await julien.post(E(cid), { type: 'note', title: 'Pour Rémy', visibility: 'custom', acl: [remy.user.id, 'inexistant'] })).body;
  assert.deepEqual(n.acl, [remy.user.id]);
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 200);
  assert.equal((await gm.get(`${E(cid)}/${n.id}`)).status, 404);
  assert.equal((await remy.patch(`${E(cid)}/${n.id}`, { title: 'pirate' })).status, 403);
});

test('publication au groupe : visible par tous, page commune modifiable par les joueurs, pas par l’invité', async () => {
  const { julien, remy, gm, guest, cid } = P;
  const n = (await julien.post(E(cid), { type: 'npc', title: 'Ren le forgeron', body: 'Forgeron du port' })).body;
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 404);
  const pub = await julien.post(`${E(cid)}/${n.id}/visibility`, { visibility: 'group' });
  assert.equal(pub.status, 200);
  assert.equal(pub.body.visibility, 'group');
  assert.equal(pub.body.collab, true, 'un PNJ publié devient une page commune');
  assert.ok(pub.body.revealedAt);
  for (const c of [remy, gm, guest]) assert.equal((await c.get(`${E(cid)}/${n.id}`)).status, 200);
  const ed = await remy.patch(`${E(cid)}/${n.id}`, { body: 'Forgeron du port, borgne', ifVersion: pub.body.version });
  assert.equal(ed.status, 200);
  assert.equal((await guest.patch(`${E(cid)}/${n.id}`, { body: 'x' })).status, 403);
  // un autre joueur ne peut pas dépublier ni changer le type
  assert.equal((await remy.patch(`${E(cid)}/${n.id}`, { visibility: 'private' })).status, 403);
  assert.equal((await remy.post(`${E(cid)}/${n.id}/visibility`, { visibility: 'private' })).status, 403);
  // l'auteur dépublie : redevient privée
  assert.equal((await julien.post(`${E(cid)}/${n.id}/visibility`, { visibility: 'private' })).status, 200);
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 404);
});

test('note publiée non collaborative : lisible par tous, modifiable par l’auteur et modérée par le MJ', async () => {
  const { julien, remy, gm, cid } = P;
  const n = (await julien.post(E(cid), { type: 'note', title: 'Journal de Tobin', visibility: 'group' })).body;
  assert.equal(n.collab, false);
  assert.equal((await remy.patch(`${E(cid)}/${n.id}`, { body: 'x' })).status, 403);
  assert.equal((await gm.patch(`${E(cid)}/${n.id}`, { body: 'modéré' })).status, 200);
  // le MJ peut masquer, pas un autre joueur
  assert.equal((await remy.del(`${E(cid)}/${n.id}`)).status, 403);
  assert.equal((await gm.del(`${E(cid)}/${n.id}`)).status, 200);
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 404);
  // l'auteur la retrouve dans sa corbeille et la restaure
  const trash = (await julien.get(`${E(cid)}?trash=1`)).body.items;
  assert.ok(trash.some((x) => x.id === n.id));
  const back = await julien.post(`${E(cid)}/${n.id}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.body.visibility, 'private', 'masquée par le MJ : l’auteur la retrouve en privé, pas directement dans la base commune');
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 404);
  await julien.post(`${E(cid)}/${n.id}/visibility`, { visibility: 'group' });
  assert.equal((await remy.get(`${E(cid)}/${n.id}`)).status, 200);
});

test('l’invité ne crée rien, ne commente pas, ne vote pas', async () => {
  const { julien, guest, cid } = P;
  assert.equal((await guest.post(E(cid), { type: 'note', title: 'x' })).status, 403);
  const n = (await julien.post(E(cid), { type: 'rumor', title: 'Rumeur', visibility: 'group' })).body;
  assert.equal((await guest.post(`${E(cid)}/${n.id}/comments`, { body: 'hello' })).status, 403);
  assert.equal((await guest.post(`${E(cid)}/${n.id}/vote`, { value: 1 })).status, 403);
  assert.equal((await guest.post(`/api/campaigns/${cid}/characters`, { name: 'X', sheet: {} })).status, 403);
});

test('un non-membre ne voit pas la campagne', async () => {
  const outsider = await srv.userClient('dehors');
  const { cid } = P;
  assert.equal((await outsider.get(`/api/campaigns/${cid}`)).status, 404);
  assert.equal((await outsider.get(E(cid))).status, 404);
  assert.equal((await outsider.get(`/api/campaigns/${cid}/events`)).status, 404);
  assert.equal((await outsider.post(E(cid), { type: 'note', title: 'x' })).status, 404);
});

test('sans connexion : 401 ; sans en-tête anti-CSRF : 403', async () => {
  const anon = srv.client();
  assert.equal((await anon.get('/api/me')).status, 401);
  assert.equal((await P.julien.post(E(P.cid), { type: 'note', title: 'x' }, { 'x-grimoire': null })).status, 403);
});

test('les entrées d’une autre campagne sont inaccessibles même avec l’identifiant', async () => {
  const { gm, julien, cid } = P;
  const other = (await gm.post('/api/campaigns', { name: 'Autre table' })).body;
  const secret = (await gm.post(E(other.id), { type: 'note', title: 'Hors campagne', visibility: 'group' })).body;
  assert.equal((await julien.get(`${E(cid)}/${secret.id}`)).status, 404);
  assert.equal((await julien.get(`${E(other.id)}/${secret.id}`)).status, 404);
  // lier une entrée d'une autre campagne est refusé
  const mine = (await julien.post(E(cid), { type: 'note', title: 'lien' })).body;
  assert.equal((await julien.post(`${E(cid)}/${mine.id}/links`, { to: secret.id })).status, 404);
  // parent hors campagne refusé
  assert.equal((await julien.post(E(cid), { type: 'note', title: 'enfant', parentId: secret.id })).status, 400);
});

test('les mentions entry:<id> créent des liens et rétroliens sans fuite', async () => {
  const { julien, remy, cid } = P;
  const priv = (await julien.post(E(cid), { type: 'note', title: 'Privée' })).body;
  const pub = (await julien.post(E(cid), { type: 'place', title: 'Port', visibility: 'group', body: `Voir entry:${priv.id}` })).body;
  const asJulien = (await julien.get(`${E(cid)}/${priv.id}`)).body;
  assert.ok(asJulien.backlinks.some((b) => b.id === pub.id));
  const asRemy = (await remy.get(`${E(cid)}/${pub.id}`)).body;
  assert.equal(asRemy.links.length, 0, 'la note privée liée reste invisible');
});

test('personnages : partage complet, statut ou nom seul', async () => {
  const { julien, remy, gm, cid } = P;
  const C = `/api/campaigns/${cid}/characters`;
  const t = (await julien.post(C, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 10, max: 35, temp: 0 }, classes: [{ id: 'rogue', level: 4, subclass: 'thief' }], species: 'Halfling' }, shareGroup: 'status' })).body;
  assert.equal(t.access, 'owner');
  const asRemy = (await remy.get(`${C}/${t.id}`)).body;
  assert.equal(asRemy.access, 'status');
  assert.equal(asRemy.sheet, undefined);
  assert.equal(asRemy.hpState, 'bloodied');
  const asGm = (await gm.get(`${C}/${t.id}`)).body;
  assert.equal(asGm.access, 'full');
  assert.equal(asGm.sheet.hp.current, 10);
  await julien.patch(`${C}/${t.id}`, { shareGroup: 'name', shareGm: 'status' });
  const r2 = (await remy.get(`${C}/${t.id}`)).body;
  assert.equal(r2.hpState, undefined);
  assert.equal((await gm.get(`${C}/${t.id}`)).body.sheet, undefined);
  // personne d'autre ne modifie la fiche
  assert.equal((await remy.put(`${C}/${t.id}/sheet`, { sheet: { name: 'Pirate' } })).status, 403);
  assert.equal((await gm.patch(`${C}/${t.id}`, { name: 'X' })).status, 403);
});

test('activité : n’affiche que ce que le lecteur peut voir', async () => {
  const { julien, remy, cid } = P;
  const n = (await julien.post(E(cid), { type: 'note', title: 'Activité privée' })).body;
  const feed = (await remy.get(`/api/campaigns/${cid}/activity`)).body.items;
  assert.ok(!feed.some((a) => a.entryId === n.id));
  const mine = (await julien.get(`/api/campaigns/${cid}/activity`)).body.items;
  assert.ok(mine.some((a) => a.entryId === n.id));
});

test('le temps réel n’envoie un événement qu’aux lecteurs autorisés', async () => {
  const { julien, remy, cid } = P;
  const ctl = new AbortController();
  const res = await fetch(`${srv.base}/api/campaigns/${cid}/events`, { headers: { cookie: remy.cookie }, signal: ctl.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* */ } })();
  await new Promise((r) => setTimeout(r, 100));
  const priv = (await julien.post(E(cid), { type: 'note', title: 'tempsréel privé' })).body;
  const pub = (await julien.post(E(cid), { type: 'note', title: 'tempsréel public', visibility: 'group' })).body;
  await new Promise((r) => setTimeout(r, 150));
  ctl.abort(); await pump;
  const all = got.join('');
  assert.ok(all.includes(pub.id), 'reçoit l’entrée publique');
  assert.ok(!all.includes(priv.id), 'ne reçoit pas l’entrée privée');
});

test('activité : le détail d’une action de personnage suit le partage de la fiche', async () => {
  const { julien, remy, gm, cid } = P;
  const C = `/api/campaigns/${cid}/characters`;
  const t = (await julien.post(C, { name: 'Lefty', options: { name: 'Lefty' }, shareGroup: 'status', shareGm: 'full' })).body;
  const hpMax = t.sheet?.hp?.max ?? 0;
  await julien.put(`${C}/${t.id}/sheet`, { sheet: { ...t.sheet, hp: { current: 20, max: Math.max(20, hpMax), temp: 0 } } });
  const r = await julien.post(`${C}/${t.id}/actions`, { action: 'damage', args: { amount: 3 } });
  assert.equal(r.status, 200, r.text);
  const mine = (await julien.get(`/api/campaigns/${cid}/activity`)).body.items.find((a) => a.characterId === t.id && a.verb === 'character_action');
  assert.ok(mine.detail, 'le joueur voit son détail');
  const other = (await remy.get(`/api/campaigns/${cid}/activity`)).body.items.find((a) => a.characterId === t.id && a.verb === 'character_action');
  assert.equal(other.detail, null, 'partage « état » : pas de PV chiffrés dans le fil');
  const asGm = (await gm.get(`/api/campaigns/${cid}/activity`)).body.items.find((a) => a.characterId === t.id && a.verb === 'character_action');
  assert.ok(asGm.detail, 'le MJ (partage complet) voit le détail');
});

test('types réservés au MJ (plan, ambiance, suivant) : un ancien MJ redevenu joueur ne les relit plus, même auteur (2.10)', async () => {
  const { canReadEntry, entryReadableSql, sqlParams, GM_ONLY_TYPES } = await import('../../server/lib/perms.js');
  assert.deepEqual([...GM_ONLY_TYPES], ['plan', 'ambiance', 'follower']);
  const exGm = { userId: 'u1', campaignId: 'c1', isGm: false, expGm: [] };
  const gmA = { ...exGm, isGm: true };
  for (const type of GM_ONLY_TYPES) {
    const row = { id: 'e1', campaign_id: 'c1', type, owner_id: 'u1', visibility: 'gm', deleted_at: null };
    assert.equal(canReadEntry(null, exGm, row), false, type);
    assert.equal(canReadEntry(null, gmA, row), true, type);
  }
  // même règle en SQL (listes, recherche, export)
  const Database = (await import('better-sqlite3')).default;
  const db = new Database(':memory:');
  db.exec("CREATE TABLE e (id TEXT, campaign_id TEXT, type TEXT, owner_id TEXT, visibility TEXT, deleted_at TEXT, parent_id TEXT); CREATE TABLE entry_acl (entry_id TEXT, user_id TEXT);");
  for (const type of [...GM_ONLY_TYPES, 'note']) db.prepare("INSERT INTO e VALUES (?, 'c1', ?, 'u1', 'gm', NULL, NULL)").run(type, type);
  const seen = (actor) => db.prepare(`SELECT id FROM e WHERE ${entryReadableSql('e')}`).all(sqlParams(actor)).map((r) => r.id).sort();
  assert.deepEqual(seen(exGm), ['note']);
  assert.deepEqual(seen(gmA), ['ambiance', 'follower', 'note', 'plan']);
  db.close();
});
