// Cartes 2.2 : plateau de jeu (jetons, gabarits) — projection côté serveur (cachés, combattants cachés, brouillard),
// permissions (MJ, auteur, joueur qui déplace son jeton, invité), plateau jamais écrit ni servi par l'entrée, écran de table.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { cellCenter } from '../../shared/mapdata.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const E = (cid) => `/api/campaigns/${cid}/entries`;
/** Donjon sous brouillard : la première salle révélée. Renvoie { m, data, shown (case révélée), dark (case cachée) }. */
function fogMap() {
  const m = generate({ type: 'dungeon', cols: 30, rows: 24, seed: 'plateau' });
  const room = m.rooms[0];
  const rev = m.rev.split('');
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) rev[y * m.cols + x] = 'r';
  m.rev = rev.join('');
  const shown = room.y * m.cols + room.x;
  const dark = rev.findIndex((c, i) => c === 'h' && i > shown + m.cols * 3);
  return { m, data: modelToData(m, { fog: true }), shown, dark };
}
const at = (m, i) => { const [x, y] = cellCenter(m, i); return { x, y }; };

test('plateau : le MJ pose des jetons ; un joueur ne reçoit ni les cachés, ni ceux sous le brouillard, ni les notes', async () => {
  const { gm, julien, guest, cid } = P;
  const { m, data, shown, dark } = fogMap();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Salle du trône', visibility: 'group', data })).body;
  const B = `${E(cid)}/${map.id}/board`;
  const empty = (await julien.get(B)).body;
  assert.deepEqual(empty.board.tokens, []);
  assert.equal(empty.canEdit, false);
  const tokens = [
    { id: 'tpc', k: 'pc', name: 'Tobin', ...at(m, dark), size: 'S', ctrl: julien.user.id, color: 'green' },
    { id: 'tgob', k: 'monster', name: 'Gobelin 1', ...at(m, shown), size: 'S', note: 'chef caché derrière', srd: 'goblin-boss' },
    { id: 'tamb', k: 'monster', name: 'Embuscade', ...at(m, shown + 1), hidden: true },
    { id: 'tdark', k: 'treasure', name: 'Coffre du fond', ...at(m, dark) },
    { id: 'ttrap', k: 'trap', name: 'Fosse', ...at(m, shown + 2), hidden: true },
  ];
  const r = await gm.post(B, { op: 'add', tokens });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.board.tokens.length, 5, 'le MJ voit tout');
  assert.equal(r.body.board.tokens.find((t) => t.id === 'tgob').note, 'chef caché derrière');
  // joueur et invité : le personnage (même sous le brouillard) et le gobelin révélé, sans la note
  for (const c of [julien, guest]) {
    const seen = (await c.get(B)).body.board;
    assert.deepEqual(seen.tokens.map((t) => t.id).sort(), ['tgob', 'tpc'], 'ni caché, ni sous le brouillard');
    const s = JSON.stringify(seen);
    for (const w of ['Embuscade', 'Fosse', 'Coffre du fond', 'chef caché', 'goblin-boss']) assert.ok(!s.includes(w), `${w} ne fuit pas`);
  }
  // l'entrée ne transporte jamais le plateau (ni pour le MJ, ni pour un joueur, ni dans la liste ou les révisions)
  for (const c of [gm, julien]) {
    const one = (await c.get(`${E(cid)}/${map.id}`)).body;
    assert.equal(one.data.board, undefined);
    const list = (await c.get(`${E(cid)}?type=map&full=1`)).body.items.find((x) => x.id === map.id);
    assert.equal(list.data.board, undefined);
  }
  // révéler un jeton : il apparaît pour le joueur
  await gm.post(B, { op: 'update', id: 'tamb', patch: { hidden: false } });
  assert.ok((await julien.get(B)).body.board.tokens.some((t) => t.id === 'tamb'));
  // un PATCH de l'entrée (éditeur du MJ) ne touche pas au plateau, même s'il en porte un
  const cur = (await gm.get(`${E(cid)}/${map.id}`)).body;
  const p = await gm.patch(`${E(cid)}/${map.id}`, { data: { ...cur.data, board: { tokens: [] } }, ifVersion: cur.version });
  assert.equal(p.status, 200, p.text);
  assert.equal((await gm.get(B)).body.board.tokens.length, 5, 'plateau intact');
  // une écriture du plateau ne change pas la version de la carte (l'éditeur du MJ n'est pas dérangé)
  const v0 = (await gm.get(`${E(cid)}/${map.id}`)).body.version;
  await gm.post(B, { op: 'move', id: 'tgob', ...at(m, shown + m.cols) });
  assert.equal((await gm.get(`${E(cid)}/${map.id}`)).body.version, v0);
  // carte réservée au MJ : rien pour les joueurs
  const secret = (await gm.post(E(cid), { type: 'map', title: 'Plan secret', visibility: 'gm', data })).body;
  assert.equal((await julien.get(`${E(cid)}/${secret.id}/board`)).status, 404);
  assert.equal((await julien.post(`${E(cid)}/${secret.id}/board`, { op: 'move', id: 'x', x: 1, y: 1 })).status, 404);
});

test('plateau : permissions — un joueur ne déplace que son jeton, si le MJ le permet ; invité et autres joueurs refusés', async () => {
  const { gm, julien, remy, guest, cid } = P;
  const { m, data, shown } = fogMap();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Pont', visibility: 'group', data })).body;
  const B = `${E(cid)}/${map.id}/board`;
  await gm.post(B, { op: 'add', tokens: [{ id: 'tj', k: 'pc', name: 'Tobin', ...at(m, shown), ctrl: julien.user.id }, { id: 'tm', k: 'monster', name: 'Ogre', ...at(m, shown + 1), size: 'L' }] });
  const to = at(m, shown + m.cols);
  // pas encore permis
  assert.equal((await julien.post(B, { op: 'move', id: 'tj', ...to })).status, 403);
  // le MJ permet : julien déplace son jeton, pas celui de l'ogre ; rémy ne déplace pas celui de julien
  const s = await gm.post(B, { op: 'settings', playersMove: true, ft: 5 });
  assert.equal(s.body.board.playersMove, true);
  const ok = await julien.post(B, { op: 'move', id: 'tj', ...to });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.board.tokens.find((t) => t.id === 'tj').x, Math.round(to.x * 10) / 10);
  assert.equal(ok.body.canMove, true);
  assert.equal((await julien.post(B, { op: 'move', id: 'tm', ...to })).status, 403);
  assert.equal((await remy.post(B, { op: 'move', id: 'tj', ...to })).status, 403);
  assert.equal((await guest.post(B, { op: 'move', id: 'tj', ...to })).status, 403);
  // un joueur n'ajoute, ne modifie, ne retire rien ; ne règle rien ; ne choisit pas l'écran de table
  for (const body of [{ op: 'add', tokens: [{ id: 'tx', k: 'marker', name: 'x', x: 1, y: 1 }] }, { op: 'update', id: 'tj', patch: { name: 'X' } }, { op: 'remove', ids: ['tm'] }, { op: 'settings', playersMove: false }, { op: 'tplAdd', tpl: { id: 'g1', shape: 'sphere', x: 10, y: 10, size: 20 } }]) {
    assert.equal((await julien.post(B, body)).status, 403, body.op);
  }
  // données refusées : position hors de la carte, genre inconnu, trop de jetons
  assert.equal((await gm.post(B, { op: 'move', id: 'tj', x: 1e7, y: 1 })).status, 400);
  assert.equal((await gm.post(B, { op: 'add', tokens: [{ id: 'tz', k: 'dragon-rouge', name: 'x', x: 1, y: 1 }] })).status, 400);
  assert.equal((await gm.post(B, { op: 'add', tokens: Array.from({ length: 301 }, (_, i) => ({ id: `n${i}`, k: 'marker', name: 'm', x: 1, y: 1 })) })).status, 400);
  assert.equal((await gm.post(B, { op: 'move', id: 'absent', x: 1, y: 1 })).status, 404);
  assert.equal((await gm.post(B, { op: 'nope' })).status, 400);
  // lier au combat, montrer les cachés : MJ seulement
  assert.equal((await julien.post(B, { op: 'link', links: [{ id: 'tj', combatantId: 'c1' }] })).status, 403);
  assert.equal((await julien.post(B, { op: 'reveal' })).status, 403);
  // gabarit partagé : visible par tous
  await gm.post(B, { op: 'tplAdd', tpl: { id: 'fb', shape: 'sphere', x: to.x, y: to.y, size: 20, color: 'red' } });
  assert.equal((await julien.get(B)).body.board.templates[0].shape, 'sphere');
  await gm.post(B, { op: 'tplRemove', ids: ['fb'] });
  assert.equal((await julien.get(B)).body.board.templates.length, 0);
});

test('plateau : un jeton lié à un combattant caché n’est jamais envoyé avant qu’il apparaisse ; écran de table', async () => {
  const { gm, julien, cid } = P;
  const { m, data, shown } = fogMap();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Arène', visibility: 'group', data: { ...data, fog: { on: false } } })).body;
  const B = `${E(cid)}/${map.id}/board`;
  const c = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Arène', combatants: [{ kind: 'npc', name: 'Assassin', init: 18, hp: 30, hidden: true }, { kind: 'npc', name: 'Garde', init: 9, hp: 11 }] })).body;
  const assassin = c.order.find((x) => x.name === 'Assassin'), garde = c.order.find((x) => x.name === 'Garde');
  await gm.post(B, { op: 'add', tokens: [{ id: 'ta', k: 'monster', name: 'Assassin', ...at(m, shown), combatantId: assassin.id }, { id: 'tg', k: 'monster', name: 'Garde', ...at(m, shown + 1), combatantId: garde.id }] });
  let seen = (await julien.get(B)).body.board.tokens.map((t) => t.name);
  assert.deepEqual(seen, ['Garde'], 'le combattant caché ne fuit pas par son jeton');
  // le MJ le fait apparaître dans le combat : son jeton suit
  const u = await gm.post(`/api/campaigns/${cid}/combats/${c.id}/ops`, { action: 'update', args: { id: assassin.id, hidden: false } });
  assert.equal(u.status, 200, u.text);
  seen = (await julien.get(B)).body.board.tokens.map((t) => t.name).sort();
  assert.deepEqual(seen, ['Assassin', 'Garde']);
  // écran de table : seulement si le MJ y met la carte ; jetons projetés comme pour le groupe
  const tok = (await gm.post(`/api/campaigns/${cid}/display-tokens`, { label: 'TV' })).body;
  assert.equal((await srv.client().get(`/api/display/${tok.token}`)).body.board, null);
  assert.equal((await julien.post(B, { op: 'settings', tv: true })).status, 403, 'un joueur ne choisit pas l’écran');
  await gm.post(B, { op: 'add', tokens: [{ id: 'th', k: 'trap', name: 'Piège secret', ...at(m, shown + 2), hidden: true }] });
  await gm.post(B, { op: 'settings', tv: true });
  const tv = (await srv.client().get(`/api/display/${tok.token}`)).body;
  assert.equal(tv.board.id, map.id);
  assert.deepEqual(tv.board.board.tokens.map((t) => t.name).sort(), ['Assassin', 'Garde']);
  assert.ok(!JSON.stringify(tv).includes('Piège secret'));
  assert.equal(tv.board.data.board, undefined);
  // une autre carte mise sur l'écran prend la place (une seule à la fois)
  const other = (await gm.post(E(cid), { type: 'map', title: 'Autre', visibility: 'group', data: { ...data, fog: { on: false } } })).body;
  await gm.post(`${E(cid)}/${other.id}/board`, { op: 'settings', tv: true });
  assert.equal((await srv.client().get(`/api/display/${tok.token}`)).body.board.id, other.id);
  assert.equal((await gm.get(B)).body.board.tv, undefined);
  // carte remise en privé : l'écran ne la montre plus
  await gm.post(`${E(cid)}/${other.id}/visibility`, { visibility: 'gm' });
  assert.equal((await srv.client().get(`/api/display/${tok.token}`)).body.board, null);
  await gm.post(`/api/campaigns/${cid}/combats/${c.id}/ops`, { action: 'end' });
});

test('plateau : la vue Combat connaît les cartes reliées au combat (retour vers la carte), sans trahir un jeton caché', async () => {
  const { gm, julien, cid } = P;
  const { m, data, shown } = fogMap();
  const open = { ...data, fog: { on: false } };
  const a = (await gm.post(E(cid), { type: 'map', title: 'Pont de pierre', visibility: 'group', data: open })).body;
  const secret = (await gm.post(E(cid), { type: 'map', title: 'Plan du MJ', visibility: 'gm', data: open })).body;
  const c = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Pont', combatants: [{ kind: 'npc', name: 'Assassin', init: 18, hp: 30, hidden: true }, { kind: 'npc', name: 'Garde', init: 9, hp: 11 }] })).body;
  assert.deepEqual(c.maps, [], 'aucun plateau relié au départ');
  const assassin = c.order.find((x) => x.name === 'Assassin'), garde = c.order.find((x) => x.name === 'Garde');
  const ids = async (who) => ((await who.get(`/api/campaigns/${cid}/combat`)).body.current.maps || []).map((x) => x.id).sort();
  // seul jeton relié : celui du combattant caché → le MJ a le lien, le joueur non (rien ne trahit la carte)
  await gm.post(`${E(cid)}/${a.id}/board`, { op: 'add', tokens: [{ id: 'ka', k: 'monster', name: 'Assassin', ...at(m, shown), combatantId: assassin.id }] });
  assert.deepEqual(await ids(gm), [a.id]);
  assert.deepEqual(await ids(julien), []);
  // un jeton relié visible : le joueur a le lien (titre compris) ; une carte « MJ » reliée reste au MJ
  await gm.post(`${E(cid)}/${a.id}/board`, { op: 'link', links: [{ id: 'ka', combatantId: garde.id }] });
  await gm.post(`${E(cid)}/${secret.id}/board`, { op: 'add', tokens: [{ id: 'ks', k: 'monster', name: 'Garde', ...at(m, shown), combatantId: garde.id }] });
  assert.deepEqual(await ids(gm), [a.id, secret.id].sort());
  const seen = (await julien.get(`/api/campaigns/${cid}/combat`)).body.current.maps;
  assert.deepEqual(seen, [{ id: a.id, title: 'Pont de pierre' }]);
  // la réponse d'une opération de combat porte aussi le lien (la vue ne le perd pas en jouant)
  const nx = await gm.post(`/api/campaigns/${cid}/combats/${c.id}/ops`, { action: 'next' });
  assert.equal(nx.status, 200, nx.text);
  assert.deepEqual(nx.body.maps.map((x) => x.id).sort(), [a.id, secret.id].sort());
  // combat terminé : plus de lien
  const end = await gm.post(`/api/campaigns/${cid}/combats/${c.id}/ops`, { action: 'end' });
  assert.deepEqual(end.body.maps, []);
});
