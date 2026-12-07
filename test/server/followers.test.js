// 2.9 (M12) suivants et mercenaires : droits (MJ, MJ invité de la sortie, joueur qui contrôle, inscrits, autres), coût et
// accord du payeur (rien n'est débité sans lui), fin de sortie (salaires demandés, part notée sur le butin), moral
// (règle maison : seulement proposé), combat (allié contrôlé), préparatifs, compte rendu, module éteint.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { localToday, addDays } from '../../shared/gmteam.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, F, tobin, mass, X, Y;
const today = () => localToday('Europe/Paris');
const sheetOf = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }] });
const money = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet.money;
const cpOf = (m) => (m.pp || 0) * 1000 + (m.gp || 0) * 100 + (m.ep || 0) * 50 + (m.sp || 0) * 10 + (m.cp || 0);
const notifs = async (c, kind) => (await c.get('/api/notifications')).body.items.filter((n) => n.kind === kind);
const hire = (c, body) => c.post(F, body);
const listOf = async (c, q = '') => (await c.get(`${F}${q}`)).body;
const op = (c, id, action, args = {}) => c.post(`${B}/combats/${id}/ops`, { action, args });
const setMorale = (on) => P.gm.patch(`${B}`, { settings: { followers: { morale: on } } });

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  F = `${B}/followers`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin') })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf') })).body.id;
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'money', args: { amount: 50, unit: 'gp' } });
  await P.remy.post(`${B}/characters/${mass}/actions`, { action: 'money', args: { amount: 50, unit: 'gp' } });
  // X : la sortie de Tobin (julien inscrit) ; Y : une autre sortie dont remy est le MJ invité
  const x = await P.julien.post(`${B}/entries`, { type: 'expedition', title: 'La mine engloutie', visibility: 'group', collab: true, data: { status: 'proposed', date: addDays(today(), 3), signups: [{ userId: P.julien.user.id, characterId: tobin }] } });
  assert.equal(x.status, 201, x.text);
  X = x.body.id;
  assert.equal((await P.gm.patch(`${B}/entries/${X}`, { data: { ...x.body.data, status: 'scheduled', gmApproved: true } })).status, 200);
  Y = (await P.gm.post(`${B}/entries`, { type: 'expedition', title: 'Le col des loups', visibility: 'group', data: { status: 'scheduled', date: addDays(today(), 4), signups: [] } })).body.id;
  const g = await P.gm.post(`${B}/expeditions/${Y}/gm`, { userId: P.remy.user.id, until: addDays(today(), 7) });
  assert.equal(g.status, 200, g.text);
});
after(async () => { await srv.close(); });

test('engager : le MJ seul (ou le MJ invité pour sa sortie) ; bloc relu dans la référence, salaire proposé, noms numérotés', async () => {
  assert.equal((await hire(P.julien, { expeditionId: X, role: 'guard' })).status, 403);
  assert.equal((await hire(P.guest, { expeditionId: X, role: 'guard' })).status, 403);
  assert.equal((await hire(P.remy, { expeditionId: X, role: 'guard' })).status, 403, 'MJ invité d’une autre sortie');
  assert.equal((await hire(P.gm, { expeditionId: 'inconnue', role: 'guard' })).status, 404);
  assert.equal((await hire(P.gm, { expeditionId: X, role: 'dragon' })).status, 400);
  assert.equal((await hire(P.gm, { expeditionId: X, role: 'guard', ref: 'pas-un-monstre' })).status, 404);
  const g = await hire(P.gm, { expeditionId: X, role: 'guard', name: 'Bran', days: 3, payer: { kind: 'char', charId: tobin }, ctrl: P.julien.user.id, share: { kind: 'parts', parts: 0.5 }, stats: { ac: 99 } });
  assert.equal(g.status, 201, g.text);
  const bran = g.body.items[0];
  assert.deepEqual([bran.name, bran.role, bran.cr.ac, bran.cr.hp.max, bran.cr.ref, bran.status], ['Bran', 'guard', 16, 11, 'guard', 'hired'], 'bloc « Guard » du SRD, jamais celui du client');
  assert.deepEqual(bran.wage, { cp: 200, kind: 'skilled', src: 'rules' });
  assert.equal(bran.contractCp, 600);
  assert.equal(bran.payer.name, 'Tobin');
  assert.equal(bran.ctrlName, 'julien');
  assert.equal((await notifs(P.julien, 'follower'))[0].payload.action, 'entrusted');
  const p = await hire(P.gm, { expeditionId: X, role: 'porter', count: 2, wage: { cp: 30 } });
  assert.equal(p.status, 201, p.text);
  assert.deepEqual(p.body.items.map((x) => x.name), ['Porteur', 'Porteur 2']);
  assert.deepEqual(p.body.items[0].wage, { cp: 30, kind: 'untrained', src: 'gm' });
  assert.equal(p.body.items[0].carry, 150, 'porteur : Force 10 × 15 lb');
  // MJ invité : pour sa sortie seulement
  const t = await hire(P.remy, { expeditionId: Y, role: 'torch', show: 'status' });
  assert.equal(t.status, 201, t.text);
  assert.equal(t.body.items[0].light, 'torch');
  assert.equal((await hire(P.remy, { role: 'torch' })).status, 403, 'pas un suivant du groupe');
});

test('route générique refusée : un suivant ne se crée ni ne se modifie par /entries', async () => {
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'follower', title: 'x', visibility: 'gm' })).status, 403);
  const id = (await listOf(P.gm, `?expedition=${X}`)).items[0].id;
  const e = (await P.gm.get(`${B}/entries/${id}`)).body;
  assert.equal(e.type, 'follower');
  assert.equal((await P.gm.patch(`${B}/entries/${id}`, { data: { ...e.data, status: 'dead' } })).status, 403);
  assert.equal((await P.julien.get(`${B}/entries/${id}`)).status, 404, 'entrée « MJ » : un joueur passe par /followers');
});

test('ce que chacun voit : inscrit (fiche), autre joueur (rien), joueur qui contrôle, état seul, caché', async () => {
  const j = await listOf(P.julien);
  const bran = j.items.find((x) => x.name === 'Bran');
  assert.ok(bran.cr && bran.canAct && bran.mine, 'julien le contrôle');
  assert.equal(bran.morale, undefined);
  assert.equal(bran.notes, '');
  const porter = j.items.find((x) => x.name === 'Porteur');
  assert.ok(porter.cr, 'inscrit : fiche montrée');
  assert.equal(porter.canAct, false);
  assert.equal(porter.manage, false);
  assert.ok(!j.items.some((x) => x.expeditionId === Y), 'pas inscrit au col des loups');
  const r = await listOf(P.remy, `?expedition=${X}`);
  assert.deepEqual(r.items, [], 'remy n’est pas de la sortie');
  const ry = await listOf(P.remy, `?expedition=${Y}`);
  assert.equal(ry.items[0].manage, true, 'MJ invité : il mène les suivants de sa sortie');
  // état seul, puis caché
  const pid = porter.id;
  assert.equal((await P.gm.patch(`${F}/${pid}`, { show: 'status' })).status, 200);
  const st = (await listOf(P.julien)).items.find((x) => x.id === pid);
  assert.equal(st.cr, undefined);
  assert.equal(st.hpState, 'unhurt');
  assert.equal((await P.gm.patch(`${F}/${pid}`, { show: 'hidden' })).status, 200);
  assert.ok(!(await listOf(P.julien)).items.some((x) => x.id === pid));
  assert.equal((await P.julien.get(`${F}/${pid}`)).status, 404);
  assert.equal((await P.julien.patch(`${F}/${pid}`, { show: 'full' })).status, 403);
  assert.equal((await P.gm.patch(`${F}/${pid}`, { show: 'full' })).status, 200);
});

test('payer : demandé au payeur, débité seulement quand SON joueur accepte (ou rien s’il refuse)', async () => {
  const bran = (await listOf(P.gm, `?expedition=${X}`)).items.find((x) => x.name === 'Bran');
  const before = cpOf(await money(P.julien, tobin));
  assert.equal((await P.julien.post(`${F}/${bran.id}/pay`, { days: 1 })).status, 403, 'seul le MJ demande');
  const ask = await P.gm.post(`${F}/${bran.id}/pay`, { days: 1, reason: 'advance' });
  assert.equal(ask.status, 200, ask.text);
  const due = ask.body.dues.at(-1);
  assert.deepEqual([due.cp, due.status, due.charName, due.userName], [200, 'pending', 'Tobin', 'julien']);
  assert.equal(cpOf(await money(P.julien, tobin)), before, 'rien n’est débité avant l’accord');
  const n = (await notifs(P.julien, 'follower')).find((x) => x.payload.action === 'pay');
  assert.ok(n, 'le joueur est prévenu');
  assert.equal(n.payload.amount.fr, '2 po');
  const mine = await listOf(P.julien);
  assert.equal(mine.dues.length, 1);
  assert.equal(mine.dues[0].follower, 'Bran');
  assert.equal((await P.remy.post(`${F}/${bran.id}/dues/${due.id}/answer`, { accept: true })).status, 403, 'pas sa demande');
  assert.equal((await P.julien.post(`${F}/${bran.id}/dues/${due.id}/answer`, { accept: true, characterId: mass })).status, 400, 'pas son personnage');
  const ok = await P.julien.post(`${F}/${bran.id}/dues/${due.id}/answer`, { accept: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(cpOf(await money(P.julien, tobin)), before - 200, 'il a payé lui-même, de sa fiche');
  assert.equal((await P.julien.post(`${F}/${bran.id}/dues/${due.id}/answer`, { accept: true })).status, 409, 'déjà réglée');
  const gmv = (await P.gm.get(`${F}/${bran.id}`)).body;
  assert.equal(gmv.paidCp, 200);
  assert.ok((await notifs(P.gm, 'follower')).some((x) => x.payload.action === 'paid'));
  // refus : rien ne bouge ; annulation par le MJ
  const ask2 = (await P.gm.post(`${F}/${bran.id}/pay`, { cp: 150 })).body.dues.at(-1);
  assert.equal((await P.julien.post(`${F}/${bran.id}/dues/${ask2.id}/answer`, { accept: false })).status, 200);
  assert.equal(cpOf(await money(P.julien, tobin)), before - 200);
  const ask3 = (await P.gm.post(`${F}/${bran.id}/pay`, { cp: 10 })).body.dues.at(-1);
  assert.equal((await P.gm.post(`${F}/${bran.id}/dues/${ask3.id}/cancel`)).status, 200);
  assert.equal((await P.julien.post(`${F}/${bran.id}/dues/${ask3.id}/answer`, { accept: true })).status, 409);
});

test('payeur « groupe » (inscrits à parts égales) et caisse de la guilde (notée, aucune fiche ne change)', async () => {
  const p = (await listOf(P.gm, `?expedition=${X}`)).items.find((x) => x.name === 'Porteur 2');
  const ask = await P.gm.post(`${F}/${p.id}/pay`, { days: 2 });
  assert.equal(ask.status, 200, ask.text);
  const d = ask.body.dues.at(-1);
  assert.deepEqual([d.cp, d.charName], [60, 'Tobin'], 'seul inscrit : tout pour lui');
  const before = cpOf(await money(P.remy, mass));
  assert.equal((await P.gm.patch(`${F}/${p.id}`, { payer: { kind: 'guild' } })).status, 200);
  const g = (await P.gm.post(`${F}/${p.id}/pay`, { days: 1 })).body.dues.at(-1);
  assert.deepEqual([g.guild, g.status, g.charId], [true, 'paid', null]);
  assert.equal(cpOf(await money(P.remy, mass)), before);
  assert.equal((await P.gm.patch(`${F}/${p.id}`, { payer: { kind: 'char', charId: 'inconnu' } })).status, 400);
});

test('PV et états : le MJ et le joueur qui le contrôle ; un autre joueur refusé', async () => {
  const bran = (await listOf(P.julien)).items.find((x) => x.name === 'Bran');
  const a = await P.julien.post(`${F}/${bran.id}/act`, { hp: { op: 'damage', amount: 3 } });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.follower.cr.hp.current, 8);
  assert.equal((await P.remy.post(`${F}/${bran.id}/act`, { hp: { op: 'damage', amount: 1 } })).status, 404, 'remy ne le voit pas');
  const porter = (await listOf(P.julien)).items.find((x) => x.name === 'Porteur');
  assert.equal((await P.julien.post(`${F}/${porter.id}/act`, { conditions: ['prone'] })).status, 403, 'inscrit, mais pas son contrôleur');
  assert.equal((await P.gm.post(`${F}/${bran.id}/act`, { hp: { op: 'heal', amount: 9 }, conditions: ['prone'] })).body.follower.cr.hp.current, 11);
});

test('moral : règle maison éteinte par défaut ; les événements et le test sont seulement PROPOSÉS au MJ', async () => {
  const bran = (await listOf(P.gm, `?expedition=${X}`)).items.find((x) => x.name === 'Bran');
  assert.equal(bran.morale, undefined);
  assert.equal((await P.gm.post(`${F}/${bran.id}/morale`, { op: 'test' })).status, 409);
  assert.equal((await P.gm.patch(`${B}`, { settings: { followers: 'oui' } })).status, 400);
  assert.equal((await setMorale(true)).status, 200);
  const m0 = (await P.gm.get(`${F}/${bran.id}`)).body.morale;
  assert.equal(m0.value, 7);
  // blessé jusqu'en sang : une baisse est proposée, pas appliquée
  const hurt = (await P.julien.post(`${F}/${bran.id}/act`, { hp: { op: 'damage', amount: 6 } })).body.follower;
  assert.equal(hurt.morale, undefined, 'le joueur ne voit pas le moral');
  const m1 = (await P.gm.get(`${F}/${bran.id}`)).body.morale;
  assert.equal(m1.value, 7);
  assert.deepEqual(m1.hints.map((h) => h.k), ['hurt']);
  assert.equal(m1.suggested, true);
  assert.equal((await P.julien.post(`${F}/${bran.id}/morale`, { op: 'test' })).status, 403);
  const ap = await P.gm.post(`${F}/${bran.id}/morale`, { op: 'apply', hint: m1.hints[0].id });
  assert.equal(ap.body.morale.value, 6);
  // le test est tiré par le serveur, rien d'autre ne change tant que le MJ ne tranche pas
  const t = (await P.gm.post(`${F}/${bran.id}/morale`, { op: 'test' })).body;
  assert.equal(t.morale.test.dice.length, 2);
  assert.equal(t.morale.test.roll, t.morale.test.dice[0] + t.morale.test.dice[1]);
  assert.equal(t.morale.test.ok, t.morale.test.roll <= 6);
  assert.equal(t.status, 'hired', 'jamais de fuite appliquée toute seule');
  const balk = (await P.gm.post(`${F}/${bran.id}/morale`, { op: 'resolve', outcome: 'balk' })).body;
  assert.deepEqual([balk.status, balk.balks, balk.morale.test], ['hired', true, null]);
  const hold = (await P.gm.post(`${F}/${bran.id}/morale`, { op: 'resolve', outcome: 'hold' })).body;
  assert.equal(hold.balks, false);
  // salaire refusé : baisse proposée ; événement pour toute la troupe : proposé à chacun
  const d = (await P.gm.post(`${F}/${bran.id}/pay`, { cp: 5 })).body.dues.at(-1);
  await P.julien.post(`${F}/${bran.id}/dues/${d.id}/answer`, { accept: false });
  assert.ok((await P.gm.get(`${F}/${bran.id}`)).body.morale.hints.some((h) => h.k === 'unpaid'));
  const all = await P.gm.post(`${F}/morale`, { expedition: X, k: 'victory' });
  assert.equal(all.status, 200, all.text);
  assert.ok(all.body.proposed >= 2);
  assert.equal((await P.gm.get(`${F}/${bran.id}`)).body.morale.value, 6, 'proposé, pas appliqué');
  await P.gm.post(`${F}/${bran.id}/act`, { hp: { op: 'heal', amount: 20 } });
});

test('combat : le suivant rejoint comme allié de son contrôleur ; PV et états écrits sur sa fiche ; zone ; tour sauté à 0 PV', async () => {
  const bran = (await listOf(P.gm, `?expedition=${X}`)).items.find((x) => x.name === 'Bran');
  const c = (await P.gm.post(`${B}/combats`, { name: 'Galerie', combatants: [{ name: 'Goblin', init: 11, hp: 7 }] })).body;
  assert.equal((await op(P.remy, c.id, 'followerJoin', { followerId: bran.id })).status, 404, 'remy ne le voit pas');
  const j = await op(P.julien, c.id, 'followerJoin', { followerId: bran.id, init: 14 });
  assert.equal(j.status, 200, j.text);
  const ally = j.body.order.find((x) => x.follower);
  assert.deepEqual([ally.kind, ally.name, ally.ownerId, ally.init, ally.hp.current, ally.ac, ally.canEdit], ['ally', 'Bran', P.julien.user.id, 14, 11, 16, true]);
  assert.equal((await op(P.gm, c.id, 'followerJoin', { followerId: bran.id })).status, 409);
  const rv = (await P.remy.get(`${B}/combat`)).body.current.order.find((x) => x.follower);
  assert.deepEqual([rv.hp, rv.hpState, rv.canEdit], [undefined, undefined, false], 'remy ne voit que le nom');
  const d = await op(P.gm, c.id, 'update', { id: ally.id, damage: 4 });
  assert.equal(d.status, 200, d.text);
  assert.equal((await P.gm.get(`${F}/${bran.id}`)).body.cr.hp.current, 7, 'une seule vérité : son entrée');
  assert.equal((await op(P.julien, c.id, 'conditions', { id: ally.id, conditions: ['prone'] })).status, 200);
  const no = await op(P.remy, c.id, 'conditions', { id: ally.id, conditions: [] });
  assert.equal(no.status, 403);
  // zone : sauvegarde lancée avec son bloc, dégâts écrits à l'application
  const z = await op(P.gm, c.id, 'zone', { targets: [ally.id], name: 'Éboulement', given: 3, ab: 'dex', dc: 30 });
  assert.equal(z.status, 200, z.text);
  assert.equal((await op(P.gm, c.id, 'zoneApply', { zone: z.body.zones.at(-1).id })).status, 200);
  assert.equal((await P.gm.get(`${F}/${bran.id}`)).body.cr.hp.current, 4);
  // à 0 PV, son tour est sauté
  await op(P.gm, c.id, 'update', { id: ally.id, damage: 10 });
  const v = (await op(P.gm, c.id, 'next')).body;
  assert.equal(v.order.find((x) => x.id === v.turnId).name, 'Goblin');
  await op(P.gm, c.id, 'end');
  await P.gm.post(`${F}/${bran.id}/act`, { hp: { op: 'heal', amount: 20 }, conditions: [] });
});

test('préparatifs et compte rendu : charge des porteurs, porte-torches ; suivants de la sortie au compte rendu', async () => {
  const pk = (await P.julien.get(`${B}/expeditions/${X}/packing`)).body;
  assert.ok(pk.followers, 'résumé des suivants');
  assert.equal(pk.followers.carry, 300, 'deux porteurs');
  assert.ok(pk.followers.party.capacity > 0);
  const py = (await P.remy.get(`${B}/expeditions/${Y}/packing`)).body;
  assert.equal(py.followers.torches, 1);
  const mat = (await P.julien.get(`${B}/expeditions/${X}/report-material`)).body;
  assert.ok(Array.isArray(mat.followers));
  assert.ok(mat.followers.some((x) => x.name === 'Bran'));
});

test('fin de sortie : salaires restants demandés, part notée sur le butin et retirée du partage, contrat fini, réengager', async () => {
  const loot = (await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Coffre de la mine', visibility: 'group', collab: true, data: { coins: { gp: 100 }, items: [], participants: [P.julien.user.id], followers: [{ id: 'triche', kind: 'fixed', cp: 9999 }] } })).body;
  assert.equal(loot.data.followers, undefined, 'la part des suivants ne s’écrit pas à la main');
  assert.equal((await P.julien.get(`${F}/settlement?expedition=${X}`)).status, 403);
  const s = await P.gm.get(`${F}/settlement?expedition=${X}`);
  assert.equal(s.status, 200, s.text);
  const bran = s.body.lines.find((l) => l.name === 'Bran');
  assert.ok(bran.wageCp > 0);
  assert.ok(s.body.loots.some((l) => l.id === loot.id));
  const porter2 = s.body.lines.find((l) => l.name === 'Porteur 2');
  const lines = s.body.lines.map((l) => ({ id: l.id, days: l.days, ...(l.id === porter2.id ? { status: 'dead' } : {}) }));
  // revue serveur (2.10) : une ligne fausse (suivant inconnu, cité deux fois, statut inconnu) : rien n'est écrit
  const version = (id) => srv.ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(id).version;
  const v0 = lines.map((l) => version(l.id));
  assert.equal((await P.gm.post(`${F}/settle`, { expedition: X, lootId: loot.id, lines: [...lines, { id: 'Inconnu12345', days: 1 }] })).status, 404);
  assert.equal((await P.gm.post(`${F}/settle`, { expedition: X, lootId: loot.id, lines: [...lines, lines[0]] })).status, 400);
  assert.equal((await P.gm.post(`${F}/settle`, { expedition: X, lootId: loot.id, lines: [...lines.slice(0, -1), { ...lines.at(-1), status: 'parti' }] })).status, 400);
  assert.deepEqual(lines.map((l) => version(l.id)), v0, 'aucun suivant touché');
  assert.equal((await P.gm.get(`${F}/settlement?expedition=${X}`)).body.lines.length, lines.length, 'rien n’est soldé');
  const r = await P.gm.post(`${F}/settle`, { expedition: X, lootId: loot.id, lines });
  assert.equal(r.status, 200, r.text);
  const l2 = (await P.julien.get(`${B}/entries/${loot.id}`)).body;
  assert.deepEqual(l2.data.followers, [{ id: bran.id, name: 'Bran', kind: 'parts', parts: 0.5 }]);
  // un joueur ne réécrit pas cette part
  const pt = await P.julien.patch(`${B}/entries/${loot.id}`, { data: { ...l2.data, followers: [] } });
  assert.equal(pt.status, 200, pt.text);
  assert.equal(pt.body.data.followers.length, 1);
  const after = (await listOf(P.gm, `?expedition=${X}`)).items;
  const b2 = after.find((x) => x.id === bran.id);
  assert.equal(b2.status, 'ended');
  assert.equal(b2.past.at(-1).title, 'La mine engloutie');
  assert.ok(b2.dues.some((d) => d.reason === 'settle' && d.status === 'pending'), 'reste dû demandé au payeur');
  assert.equal(after.find((x) => x.id === porter2.id).status, 'dead');
  assert.deepEqual((await P.gm.get(`${F}/settlement?expedition=${X}`)).body.lines, [], 'déjà soldés');
  // réengager pour une autre sortie ; jamais un mort
  assert.equal((await P.gm.post(`${F}/${porter2.id}/rehire`, {})).status, 400);
  const rh = await P.gm.post(`${F}/${bran.id}/rehire`, { expeditionId: Y, days: 2 });
  assert.equal(rh.status, 200, rh.text);
  assert.deepEqual([rh.body.status, rh.body.expeditionId, rh.body.days], ['hired', Y, 2]);
  assert.equal((await P.remy.post(`${F}/${porter2.id}/rehire`, { expeditionId: Y })).status, 403, 'MJ invité : pas un suivant d’une autre sortie');
});

test('module éteint : routes refusées (module_off), suivants cachés ; données gardées', async () => {
  assert.equal((await P.gm.patch(`${B}`, { settings: { modules: { off: ['suivants'] } } })).status, 200);
  const r = await P.gm.get(F);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'module_off');
  assert.equal((await hire(P.gm, { role: 'guard' })).status, 403);
  const pk = (await P.julien.get(`${B}/expeditions/${X}/packing`)).body;
  assert.equal(pk.followers, null);
  assert.equal((await P.gm.patch(`${B}`, { settings: { modules: { off: [] } } })).status, 200);
  assert.ok((await listOf(P.gm)).items.length >= 4);
});

test('documentation : chaque route des suivants est dans API.md ; section des guides du MJ en français et en anglais', () => {
  const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  const api = read('docs/API.md');
  const tails = [...read('server/routes/followers.js').matchAll(/router\.(?:get|post|patch|delete)\((?:B|`\$\{B\}([^`]*)`),/g)].map((m) => m[1] || '');
  assert.ok(tails.length >= 13, `${tails.length} routes`);
  for (const t of tails) assert.ok(api.includes(`\`/campaigns/:cid/followers${t}\``), `API.md : /campaigns/:cid/followers${t}`);
  for (const [f, title] of [['docs/GUIDE_MJ.md', '### Suivants et mercenaires'], ['docs/GM_GUIDE.en.md', '### Hirelings and followers']]) {
    assert.ok(read(f).includes(`${title}\n<!-- aide: suivants -->`), f);
  }
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*Suivants et mercenaires\*\* \(2\.9, M12/);
});
