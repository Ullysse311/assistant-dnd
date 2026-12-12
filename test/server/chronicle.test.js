// 2.8 (J7) : chronique du personnage côté serveur : faits lus dans la base (soirées et expéditions publiées, combats vus
// par la table, activité de la fiche, butin, bilans publiés), droits selon le partage de la fiche, ajouts à la main par
// l'action « chronicle » (joueur seul), modules éteints, livre de campagne.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, tobin, mass, sessionId, expId;
const sheetOf = (name, o = {}) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 3 }], hp: { max: 28, current: 28 }, ...o });
const act = (c, id, action, args) => c.post(`${B}/characters/${id}/actions`, { action, args });
const chron = (c, id = tobin) => c.get(`${B}/characters/${id}/chronicle`);
const flat = (items) => items.flatMap((f) => [f, ...(f.children || [])]);
const keys = (items) => flat(items).map((f) => f.key);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin'), shareGroup: 'full' })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf'), shareGroup: 'status' })).body.id;
  // une expédition publiée où Tobin est inscrit, sa soirée, ce qui s'y passe
  expId = (await P.julien.post(`${B}/entries`, { type: 'expedition', title: 'La crique aux crabes', visibility: 'group', data: { goal: 'Retrouver le corbeau', status: 'proposed', signups: [{ userId: P.julien.user.id, characterId: tobin }] } })).body.id;
  const s = await P.gm.post(`${B}/sessions`, { title: 'Session 3 — La crique', number: 3, gameDate: { year: 1492, dayOfYear: 45 }, characterIds: [tobin] });
  assert.equal(s.status, 201, s.text);
  sessionId = s.body.id;
  srv.ctx.db.prepare("UPDATE entries SET data = json_set(data, '$.sessionId', ?, '$.status', 'done') WHERE id = ?").run(sessionId, expId);
  await act(P.julien, tobin, 'damage', { amount: 28 });
  await act(P.julien, tobin, 'heal', { amount: 5 });
  await act(P.julien, tobin, 'itemAdd', { name: 'Anneau de nage', nameEn: 'Ring of Swimming', cat: 'magic', qty: 1 });
  await act(P.julien, tobin, 'itemAdd', { name: 'Corde', nameEn: 'Rope', cat: 'gear', qty: 1 });
  const k = await P.gm.post(`${B}/combats`, { name: 'Les crabes', combatants: [{ kind: 'pc', characterId: tobin }, { kind: 'npc', name: 'Crabe géant 1', hp: { current: 0, max: 13 } },
    { kind: 'npc', name: 'Crabe géant 2', hp: { current: 0, max: 13 } }, { kind: 'npc', name: 'Seigneur caché', hp: { current: 0, max: 80 }, hidden: true }, { kind: 'npc', name: 'Crabe fuyard', hp: { current: 13, max: 13 } }] });
  assert.equal(k.status, 201, k.text);
  assert.equal((await P.gm.post(`${B}/combats/${k.body.id}/ops`, { action: 'end' })).status, 200);
  const loot = (await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Trésor du crabe', visibility: 'group', data: { items: [{ name: 'Perle noire', value: 500, qty: 1, magic: true }] } })).body.id;
  assert.equal((await P.julien.post(`${B}/loot/${loot}/take`, { i: 0, characterId: tobin })).status, 200);
  assert.equal((await P.gm.post(`${B}/sessions/${sessionId}/end`, {})).status, 200);
  const xp = await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: tobin, amount: 450 }], reason: 'La crique', sessionId });
  assert.equal(xp.status, 201, xp.text);
  // ce que la table ne doit pas voir : une soirée réservée au MJ où figure Tobin
  const secret = srv.ctx.db.prepare("SELECT id FROM entries WHERE id = ?").get(sessionId);
  assert.ok(secret);
  await P.gm.post(`${B}/entries`, { type: 'session', title: 'Préparation secrète du MJ', visibility: 'gm', data: { status: 'ended', characters: [tobin], startedAt: '2026-01-01T10:00:00Z' } });
  // une distinction du bilan publié de la soirée (note du MJ publiée au groupe)
  const note = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Bilan', visibility: 'group', data: {} })).body.id;
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify({ kind: 'session-recap', sessionId, snapshot: { session: { id: sessionId, startedAt: new Date().toISOString() },
    distinctions: [{ key: 'dist:rampart', id: 'rampart', icon: 'shield', who: [{ name: 'Tobin', characterId: tobin }], n: 28 }, { key: 'dist:stars', id: 'stars', icon: 'star', who: [{ name: 'Mass Baf', userId: P.remy.user.id }], n: 2 }] } }), note);
});
after(async () => { await srv.close(); });

test('le joueur : sa frise construite toute seule (expédition et soirée, combat, chute, objets, XP, distinction)', async () => {
  const r = await chron(P.julien);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.editable, true);
  assert.equal(r.body.character.name, 'Tobin');
  const exp = r.body.items.find((f) => f.key === `exp:${expId}`);
  assert.ok(exp, JSON.stringify(r.body.items.map((f) => f.key)));
  assert.deepEqual(exp.game, { year: 1492, dayOfYear: 45 }, 'date en jeu de la soirée');
  assert.equal(exp.number, 3);
  assert.ok(!r.body.items.some((f) => f.kind === 'session'), 'la soirée de l’expédition ne fait qu’une ligne avec elle');
  const kids = exp.children.map((f) => f.kind);
  for (const k of ['fall', 'item', 'combat', 'xp', 'distinction']) assert.ok(kids.includes(k), `${k} rangé dans le chapitre : ${kids}`);
  const combat = exp.children.find((f) => f.kind === 'combat');
  assert.deepEqual(combat.defeated, [{ name: 'Crabe géant', n: 2, of: 2 }], 'la créature cachée par le MJ n’apparaît pas, le fuyard n’est pas vaincu');
  const items = exp.children.filter((f) => f.kind === 'item');
  assert.deepEqual(items.map((f) => f.name.fr).sort(), ['Perle noire', 'Ring of Swimming (Anneau de nage)'], 'objets magiques seulement, sans la corde');
  assert.equal(exp.children.filter((f) => f.kind === 'distinction').length, 1, 'la distinction d’un autre joueur n’est pas la sienne');
  assert.ok(!JSON.stringify(r.body).includes('Préparation secrète'), 'rien de ce que le MJ garde pour lui');
  assert.equal(r.body.counts.defeated, 2);
  assert.equal(r.body.counts.falls, 1);
  assert.ok(r.body.items.some((f) => f.kind === 'created'));
});

test('droits : fiche complète, état, nom seul ; MJ selon le partage ; autre campagne', async () => {
  const full = await chron(P.remy);
  assert.equal(full.status, 200);
  assert.equal(full.body.editable, false);
  assert.deepEqual(full.body.hidden, []);
  assert.ok(keys(full.body.items).some((k) => k.startsWith('item:')), 'fiche complète : objets ajoutés au sac');
  assert.ok(keys(full.body.items).some((k) => k.startsWith('xp:')));
  assert.equal((await chron(P.gm)).status, 200);
  assert.equal((await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'status' })).status, 200);
  const st = await chron(P.remy);
  assert.equal(st.status, 200);
  const k = keys(st.body.items);
  assert.ok(!k.some((x) => x.startsWith('item:') || x.startsWith('xp:')), `partage « état » : ni sac ni XP (${k})`);
  for (const p of ['exp:', 'combat:', 'fall:', 'loot:']) assert.ok(k.some((x) => x.startsWith(p)), `partage « état » : ${p} présent`);
  assert.equal(st.body.character.classes[0].id, 'fighter');
  assert.equal((await chron(P.guest)).status, 200, 'l’invité suit le partage du groupe');
  assert.equal((await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'name' })).status, 200);
  const no = await chron(P.remy);
  assert.equal(no.status, 403);
  assert.equal(no.body.error.code, 'chronicle_private');
  const en = await P.remy.get(`${B}/characters/${tobin}/chronicle`, { 'accept-language': 'en' });
  assert.equal(en.status, 403);
  assert.equal((await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'full', shareGm: 'status' })).status, 200);
  const gm = await chron(P.gm);
  assert.ok(!keys(gm.body.items).some((x) => x.startsWith('xp:')), 'MJ à qui la fiche est montrée « état »');
  assert.equal((await P.julien.patch(`${B}/characters/${tobin}`, { shareGm: 'full' })).status, 200);
  assert.equal((await chron(P.julien, 'inconnu')).status, 404);
  // un personnage d'une autre campagne
  const other = (await P.gm.post('/api/campaigns', { name: 'Autre' })).body.id;
  const foreign = (await P.gm.post(`/api/campaigns/${other}/characters`, { name: 'Étranger', sheet: sheetOf('Étranger') })).body.id;
  assert.equal((await chron(P.julien, foreign)).status, 404);
  assert.equal((await P.gm.get(`/api/campaigns/${P.cid}/characters/${foreign}/chronicle`)).status, 404);
});

test('enrichie à la main par son joueur seul : ligne ajoutée, ligne masquée, légende ; annulable', async () => {
  const add = await act(P.julien, tobin, 'chronicle', { op: 'add', text: 'Serment au temple de Lathandre', date: '2026-02-01', game: 'Mois 2' });
  assert.equal(add.status, 200, add.text);
  assert.equal(add.body.q, 'Chronique : ligne ajoutée');
  assert.equal((await act(P.remy, tobin, 'chronicle', { op: 'add', text: 'intrus' })).status, 403, 'un autre joueur');
  assert.equal((await act(P.gm, tobin, 'chronicle', { op: 'add', text: 'le MJ' })).status, 403, 'le MJ non plus');
  assert.equal((await act(P.julien, tobin, 'chronicle', { op: 'add', text: '' })).status, 400);
  const r0 = (await chron(P.julien)).body;
  const fall = flat(r0.items).find((f) => f.kind === 'fall');
  assert.equal((await act(P.julien, tobin, 'chronicle', { op: 'hide', key: fall.key })).status, 200);
  const combat = flat(r0.items).find((f) => f.kind === 'combat');
  assert.equal((await act(P.julien, tobin, 'chronicle', { op: 'note', key: combat.key, text: 'Pinces partout' })).status, 200);
  const own = (await chron(P.julien)).body;
  assert.ok(!keys(own.items).includes(fall.key));
  assert.deepEqual(own.hidden.map((f) => f.key), [fall.key], 'le joueur retrouve la ligne masquée');
  assert.equal(flat(own.items).find((f) => f.key === combat.key).legend, 'Pinces partout');
  const m = own.items.find((f) => f.kind === 'manual');
  assert.deepEqual([m.text, m.date, m.game], ['Serment au temple de Lathandre', '2026-02-01', { text: 'Mois 2' }]);
  const other = (await chron(P.remy)).body;
  assert.ok(!keys(other.items).includes(fall.key), 'masquée pour tous');
  assert.deepEqual(other.hidden, []);
  assert.ok(other.items.some((f) => f.kind === 'manual'), 'fiche complète : la ligne écrite à la main');
  // historique et annulation : la légende disparaît
  assert.ok((await P.julien.get(`${B}/characters/${tobin}/history`)).body.items.some((h) => h.q === 'Chronique : légende'));
  assert.equal((await P.julien.post(`${B}/characters/${tobin}/undo`)).status, 200);
  assert.equal(flat((await chron(P.julien)).body.items).find((f) => f.key === combat.key).legend, undefined);
  // partage « état » : la ligne à la main n'est pas montrée
  await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'status' });
  assert.ok(!(await chron(P.remy)).body.items.some((f) => f.kind === 'manual'));
  await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'full' });
});

test('livre de campagne : une annexe par personnage, selon ce que voit le lecteur', async () => {
  const b = (await P.julien.get(`${B}/book`)).body;
  const mine = b.chronicles.find((x) => x.character.id === tobin);
  assert.ok(mine && mine.items.length, JSON.stringify(b.chronicles));
  assert.ok(!keys(mine.items).some((k) => k.startsWith('xp:')), 'lignes marquantes : sans l’XP');
  assert.equal(mine.character.access, 'owner');
  assert.ok(!b.chronicles.some((x) => x.character.id === mass), 'une chronique qui n’a que sa première ligne n’entre pas dans l’annexe');
  await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'name' });
  assert.ok(!(await P.remy.get(`${B}/book`)).body.chronicles.some((x) => x.character.id === tobin), '« nom seul » : pas d’annexe');
  await P.julien.patch(`${B}/characters/${tobin}`, { shareGroup: 'full' });
});

test('modules éteints : la chronique refusée (lecture, ajout, livre) ; les lignes des expéditions écartées', async () => {
  const set = (off) => P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { modules: { off } } });
  assert.equal((await set(['expeditions'])).status, 200);
  const r = (await chron(P.julien)).body;
  assert.ok(!flat(r.items).some((f) => f.kind === 'expedition'));
  assert.ok(r.items.some((f) => f.kind === 'session' && f.id === sessionId), 'la soirée reprend sa place de chapitre');
  assert.equal((await set(['chronique'])).status, 200);
  const no = await chron(P.julien);
  assert.equal(no.status, 403);
  assert.equal(no.body.error.code, 'module_off');
  assert.equal((await act(P.julien, tobin, 'chronicle', { op: 'add', text: 'x' })).status, 403);
  assert.deepEqual((await P.julien.get(`${B}/book`)).body.chronicles, []);
  assert.equal((await set([])).status, 200);
  assert.equal((await chron(P.julien)).status, 200);
});

test('table-joueurs-2 : un personnage hors Grimoire ne prend ni la présence ni les distinctions de qui l’a ajouté', async () => {
  const h = (await P.gm.post(`${B}/hors-grimoire`, { name: 'Absente', classe: 'Barde' })).body.id;
  const s = (await P.gm.post(`${B}/entries`, { type: 'session', title: 'Soirée sans elle', visibility: 'group', data: {} })).body.id;
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify({ status: 'ended', present: [P.gm.user.id], characters: [], startedAt: '2026-02-01T10:00:00Z' }), s);
  const r = await chron(P.julien, h);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.character.hors, true, 'l’en-tête dit « hors Grimoire »');
  assert.ok(!keys(r.body.items).some((k) => k.includes(s)), 'la présence du MJ qui l’a ajoutée ne compte pas pour elle');
});
