// 4.2 (bilan-fiche) : bilan de la soirée dans une campagne tenue par les joueurs (geste `bilan` de shared/tenue.js).
// Tout membre `player` tient le bilan comme le MJ (brouillon calculé pour le groupe, lignes retirées, écran de table,
// publication, liste de toutes les soirées commencées) ; un invité ne lit que le bilan publié ; rien de secret ne s'ouvre
// (jet privé ou « au MJ » d'un joueur, note privée) ; la note publiée est une page commune : un autre joueur la met à
// jour en republiant. Une campagne normale ne change pas : un joueur ne lit que le bilan publié.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { GESTES, gestePermis } from '../../shared/tenue.js';
import { tientBilan } from '../../server/services/recap.js';

const PW = 'motdepasse-solide';
const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
const SECRETS = /SECRET/;
let srv, P, orga, bea, cyr, visite, T, sid, beaChar, cyrChar;

async function join(by, cid, username, role = 'player') {
  const inv = await by.post(C(cid, '/invites'), { role });
  assert.equal(inv.status, 201, inv.text);
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.body.token}/accept`, { username, password: PW, displayName: username[0].toUpperCase() + username.slice(1) });
  assert.equal(r.status, 201, r.text);
  c.user = r.body.user;
  return c;
}

before(async () => {
  srv = await startServer();
  P = await party(srv); // campagne normale : MJ noah (administrateur), julien, remy, un invité
  orga = await srv.userClient('orga');
  assert.equal((await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const r = await orga.post('/api/campaigns/entre-joueurs', { name: 'La Compagnie du Gué' });
  assert.equal(r.status, 201, r.text);
  T = r.body.id;
  bea = await join(orga, T, 'bea');
  cyr = await join(orga, T, 'cyr');
  visite = await join(orga, T, 'visite', 'guest');
  beaChar = (await bea.post(C(T, '/characters'), { name: 'Brindille', sheet: { name: 'Brindille', hp: { current: 20, max: 20, temp: 0 } }, shareGroup: 'full' })).body.id;
  cyrChar = (await cyr.post(C(T, '/characters'), { name: 'Corneille', sheet: { name: 'Corneille', hp: { current: 18, max: 18, temp: 0 } }, shareGroup: 'full' })).body.id;
  await bea.patch('/api/me', { prefs: { diceStats: true } });
  await cyr.patch('/api/me', { prefs: { diceStats: true } });

  // la soirée, lancée par un joueur
  const s = await bea.post(C(T, '/sessions'), { title: 'Soirée du gué', characterIds: [beaChar] });
  assert.equal(s.status, 201, s.text);
  sid = s.body.id;
  await cyr.post(C(T, `/sessions/${sid}/join`), { characterId: cyrChar });
  const roll = (c, body) => c.post(C(T, '/dice'), { visibility: 'group', ...body });
  assert.equal((await roll(bea, { expr: '1d20+5', given: [20], label: 'Attaque : Dague', characterId: beaChar, kind: 'attack' })).status, 201);
  await roll(cyr, { expr: '1d20+2', given: [7], label: 'Perception', characterId: cyrChar });
  // jets cachés : privé, « au MJ » (personne ne lit « au MJ » dans une campagne entre joueurs) ; une note privée
  await roll(bea, { expr: '1d20', given: [1], label: 'SECRET-PRIVÉ', visibility: 'private' });
  await roll(cyr, { expr: '1d20', given: [1], label: 'SECRET-MJ', visibility: 'gm' });
  await cyr.post(C(T, '/entries'), { type: 'note', title: 'SECRET-NOTE', body: 'SECRET-NOTE', visibility: 'private', sessionId: sid });
  await bea.post(C(T, `/sessions/${sid}/feed`), { body: 'Le gué ne se traverse pas à la nage !', kind: 'quote', data: { author: 'Brindille' } });
  assert.equal((await bea.post(C(T, `/sessions/${sid}/end`), {})).status, 200);
});
after(async () => { await srv.close(); });

test('règle : le geste « bilan » est ouvert à tout joueur d’une campagne entre joueurs, jamais à un invité, à l’écran ni à un MJ invité au rôle invité', () => {
  assert.equal(GESTES.bilan, 'joueurs');
  const st = { tenue: 'joueurs', organisateurs: [] };
  assert.equal(gestePermis({ role: 'player', isGm: false }, st, 'u', 'bilan'), true);
  assert.equal(gestePermis({ role: 'player', isGm: false }, {}, 'u', 'bilan'), false, 'campagne normale : le joueur ne tient pas le bilan');
  assert.equal(gestePermis({ role: 'guest', isGm: false }, st, 'u', 'bilan'), false);
  assert.equal(gestePermis({ role: 'player', isGm: false, display: true }, st, 'u', 'bilan'), false);
  const tenue = { joueurs: true, organise: false };
  assert.equal(tientBilan(null, { role: 'player', isGm: false, campaignId: 'c', userId: 'u', tenue }), true);
  assert.equal(tientBilan(null, { role: 'guest', isGm: false, campaignId: 'c', userId: 'u', tenue, expGm: ['x'] }), false, 'MJ invité d’expédition au rôle invité');
  assert.equal(tientBilan(null, { role: 'guest', isGm: false, campaignId: 'c', userId: 'display:x', display: true, tenue }), false, 'écran de table');
  assert.equal(tientBilan(null, { role: 'player', isGm: false, readOnly: true, campaignId: 'c', userId: 'u', tenue }), false, 'lecture seule');
  assert.equal(tientBilan(null, { role: 'gm', isGm: true, campaignId: 'c', userId: 'g' }), true, 'le MJ, comme avant');
});

test('entre joueurs : chaque joueur voit le brouillon calculé pour le groupe, rien de secret ; l’invité attend la publication', async () => {
  for (const c of [bea, cyr, orga]) {
    const r = await c.get(C(T, `/sessions/${sid}/recap`));
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.canEdit, true);
    assert.doesNotMatch(r.text, SECRETS, 'ni jet privé, ni jet « au MJ », ni note privée d’un autre joueur');
    assert.equal(r.body.rolls.total, 2, 'seuls les deux jets publics');
    assert.equal(r.body.rolls.nat1, 0, 'le 1 naturel du jet privé ne compte pas');
    assert.deepEqual(r.body.hidden, []);
    assert.equal(r.body.published, null);
  }
  const lb = await cyr.get(C(T, '/recaps'));
  assert.equal(lb.status, 200);
  const it = lb.body.items.find((x) => x.sessionId === sid);
  assert.ok(it, 'la soirée commencée est listée avant publication');
  assert.equal(it.published, null);
  assert.equal(it.hidden, 0);
  // l'invité : rien avant la publication, aucun geste
  const g = await visite.get(C(T, `/sessions/${sid}/recap`));
  assert.equal(g.status, 404);
  assert.equal(g.body.error.code, 'recap_unpublished');
  assert.deepEqual((await visite.get(C(T, '/recaps'))).body.items, []);
  assert.equal((await visite.put(C(T, `/sessions/${sid}/recap`), { hidden: ['dice'] })).status, 403);
  assert.equal((await visite.post(C(T, `/sessions/${sid}/recap/publish`), {})).status, 403);
});

test('A publie, B retire une ligne, la note suit ; B republie la même note', async () => {
  const pub = await bea.post(C(T, `/sessions/${sid}/recap/publish`), {});
  assert.equal(pub.status, 201, pub.text);
  const eid = pub.body.entry.id;
  const note = (await cyr.get(C(T, `/entries/${eid}`))).body;
  assert.equal(note.visibility, 'group');
  assert.equal(note.collab, true, 'page commune entre joueurs');
  assert.equal(note.canWrite, true, 'un autre joueur peut la mettre à jour');
  assert.doesNotMatch(JSON.stringify(note), SECRETS);
  assert.equal(note.data.snapshot.rolls.total, 2);
  // l'invité lit maintenant le bilan publié, sans pouvoir le modifier
  const g = await visite.get(C(T, `/sessions/${sid}/recap`));
  assert.equal(g.status, 200, g.text);
  assert.equal(g.body.canEdit, false);
  assert.equal((await visite.get(C(T, `/entries/${eid}`))).body.canWrite, false);
  // B retire la ligne des dés : la note publiée suit
  const put = await cyr.put(C(T, `/sessions/${sid}/recap`), { hidden: ['dice'] });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.body.hidden, ['dice']);
  assert.equal(put.body.published.entryId, eid);
  const after1 = (await bea.get(C(T, `/entries/${eid}`))).body;
  assert.equal(after1.data.snapshot.rolls.total, null, 'la ligne retirée par B a quitté la note de A');
  assert.equal(after1.data.snapshot.rolls.people.length, 2, 'le détail par joueur, lui, reste');
  const revs = await bea.get(C(T, `/entries/${eid}/revisions`));
  assert.equal(revs.status, 200, revs.text);
  assert.equal(revs.body.items[0].editorId, cyr.user.id, 'la révision est au nom de B, pas de A');
  // B republie : même note, mise à jour
  const again = await cyr.post(C(T, `/sessions/${sid}/recap/publish`), {});
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.entry.id, eid);
  assert.equal(again.body.recap.published.entryId, eid);
  // écran de table : un joueur l'envoie et le retire
  const tv = await cyr.put(C(T, `/sessions/${sid}/recap`), { tv: true });
  assert.equal(tv.status, 200, tv.text);
  assert.equal(tv.body.tv, true);
  assert.equal((await bea.put(C(T, `/sessions/${sid}/recap`), { tv: false })).body.tv, false);
  // l'invité lit la version publiée, sans la ligne retirée ni l'état de l'écran
  const g2 = (await visite.get(C(T, `/sessions/${sid}/recap`))).body;
  assert.equal(g2.rolls.total, null);
  assert.deepEqual(g2.hidden, []);
  assert.equal(g2.tv, undefined);
  const lg = (await visite.get(C(T, '/recaps'))).body.items;
  assert.equal(lg.length, 1);
  assert.equal(lg[0].tv, undefined, 'l’invité ne voit pas l’état de l’écran');
});

test('note que B ne peut plus modifier (rendue privée par A) : B publie une nouvelle note au lieu d’échouer', async () => {
  const cur = (await bea.get(C(T, `/sessions/${sid}/recap`))).body.published.entryId;
  assert.equal((await bea.patch(C(T, `/entries/${cur}`), { visibility: 'private' })).status, 200);
  const r = await cyr.get(C(T, `/sessions/${sid}/recap`));
  assert.equal(r.body.published, null, 'B ne lit plus la note privée de A');
  // retirer une ligne ne touche pas la note privée et n'échoue pas
  assert.equal((await cyr.put(C(T, `/sessions/${sid}/recap`), { hidden: [] })).status, 200);
  const pub = await cyr.post(C(T, `/sessions/${sid}/recap/publish`), {});
  assert.equal(pub.status, 201, pub.text);
  assert.notEqual(pub.body.entry.id, cur);
  assert.equal((await bea.get(C(T, `/entries/${cur}`))).body.visibility, 'private', 'la note de A reste à A, telle quelle');
  assert.equal((await visite.get(C(T, `/sessions/${sid}/recap`))).body.published.entryId, pub.body.entry.id);
});

test('campagne normale inchangée : un joueur ne lit que le bilan publié et ne le modifie pas ; la note reste celle du MJ', async () => {
  const B = C(P.cid);
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée normale' })).body.id;
  await P.julien.post(`${B}/dice`, { visibility: 'group', expr: '1d20', given: [12], label: 'Perception' });
  await P.gm.post(`${B}/sessions/${s}/end`, {});
  const j = await P.julien.get(`${B}/sessions/${s}/recap`);
  assert.equal(j.status, 404);
  assert.equal(j.body.error.code, 'recap_unpublished');
  assert.equal((await P.julien.put(`${B}/sessions/${s}/recap`, { hidden: ['dice'] })).status, 403);
  assert.equal((await P.julien.post(`${B}/sessions/${s}/recap/publish`, {})).status, 403);
  assert.equal((await P.julien.get(`${B}/recaps`)).body.items.some((x) => x.sessionId === s), false);
  const pub = await P.gm.post(`${B}/sessions/${s}/recap/publish`, {});
  assert.equal(pub.status, 201, pub.text);
  const note = (await P.julien.get(`${B}/entries/${pub.body.entry.id}`)).body;
  assert.equal(note.collab, false, 'la note du MJ, pas une page commune');
  assert.equal(note.canWrite, false);
  const r = (await P.julien.get(`${B}/sessions/${s}/recap`)).body;
  assert.equal(r.canEdit, false);
  assert.equal(r.tv, undefined);
});
