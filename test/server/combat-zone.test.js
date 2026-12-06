// 2.3 (lot « Soirée de jeu », M3) « Dégâts de zone en un geste » : un jet de dégâts, sauvegardes des créatures
// (résistances lues dans le bloc de stats), corrections du meneur, application ; les personnages reçoivent la
// sauvegarde comme une demande de jet et subissent les dégâts sur leur fiche, une seule fois.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, cb, tobin;
const tobinSheet = () => R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 1 }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 } });
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: tobinSheet(), shareGroup: 'full' })).body.id;
  const r = await P.gm.post(`${B}/combats`, { name: 'Antre', combatants: [
    { kind: 'npc', name: 'Dragon rouge', init: 20, hp: 256, ac: 19, srd: 'adult-red-dragon' },
    { kind: 'npc', name: 'Mage', init: 10, hp: 81, ac: 15, srd: 'mage' },
    { kind: 'npc', name: 'Bandit', init: 5, hp: 11, ac: 12 },
  ] });
  assert.equal(r.status, 201, r.text);
  cb = r.body;
  const j = await P.julien.post(`${B}/combats/${cb.id}/ops`, { action: 'join', args: { characterId: tobin, init: 12 } });
  assert.equal(j.status, 200, j.text);
  cb = j.body;
});
after(async () => { await srv.close(); });

const C = (v, name) => v.order.find((c) => c.name === name);
const op = (who, action, args) => who.post(`${B}/combats/${cb.id}/ops`, { action, args });
const all = () => ['Dragon rouge', 'Mage', 'Bandit', 'Tobin'].map((n) => C(cb, n).id);

test('validations et droits : meneur seulement, cibles, sauvegarde, dés', async () => {
  assert.equal((await op(P.julien, 'zone', { targets: all(), expr: '8d6' })).status, 403);
  for (const a of [{ targets: [], expr: '8d6' }, { targets: ['x'], expr: '8d6' }, { targets: all(), expr: '' }, { targets: all(), expr: 'boum' },
    { targets: all(), expr: '8d6', ab: 'luck', dc: 15 }, { targets: all(), expr: '8d6', ab: 'dex' }, { targets: all(), expr: '8d6', type: 'sonic' }]) {
    const r = await op(P.gm, 'zone', a);
    assert.ok([400, 404].includes(r.status), `${JSON.stringify(a)} → ${r.status}`);
  }
});

test('boule de feu : un jet, sauvegardes des créatures, immunité du dragon, demande de jet au joueur ; rien d’appliqué avant « Appliquer »', async () => {
  const r = await op(P.gm, 'zone', { name: 'Boule de feu', targets: all(), expr: '8d6', type: 'fire', ab: 'dex', dc: 15 });
  assert.equal(r.status, 200, r.text);
  const z = r.body.zones.at(-1);
  assert.ok(z.lead && !z.applied && z.total >= 8 && z.total <= 48);
  const row = (n) => z.rows.find((x) => x.name === n);
  assert.equal(row('Dragon rouge').imm, true); assert.equal(row('Dragon rouge').dmg, 0);
  assert.equal(row('Dragon rouge').bonus, 6, 'sauvegarde DEX +6 lue dans le bloc');
  assert.equal(row('Bandit').guess, true, 'sans bloc de stats : +0 à vérifier');
  for (const x of z.rows) assert.equal(x.roll, x.d20 + x.bonus);
  const m = row('Mage'); assert.equal(m.dmg, m.ok ? Math.floor(z.total / 2) : z.total);
  assert.equal(C(r.body, 'Mage').hp.current, 81, 'pas encore appliqué');
  assert.deepEqual(z.pcs.map((p) => [p.name, p.due, p.taken]), [['Tobin', null, null]]);
  assert.ok(z.req);
  const reqs = (await P.julien.get(`${B}/roll-requests`)).body.items;
  const q = reqs.find((x) => x.id === z.req);
  assert.equal(q.check.type, 'save'); assert.equal(q.check.id, 'dex'); assert.match(q.note, /Boule de feu : \d+ feu, moitié si réussite/);
  // vue du joueur : sa ligne seulement, rien des créatures
  const pv = (await P.julien.get(`${B}/combat`)).body.current;
  const pz = pv.zones.at(-1);
  assert.equal(pz.rows, undefined); assert.deepEqual(pz.mine.map((p) => [p.name, p.due]), [['Tobin', null]]);
  assert.equal((await op(P.julien, 'zoneTake', { zone: z.id, characterId: tobin })).status, 400, 'sauvegarde d’abord');
});

test('corrections du meneur (sauvegarde, résistance légendaire, cible retirée) puis application : PV, journal, concentration', async () => {
  let v = (await P.gm.get(`${B}/combat`)).body.current;
  const z = v.zones.at(-1);
  const drag = C(v, 'Dragon rouge').id, mage = C(v, 'Mage').id, bandit = C(v, 'Bandit').id;
  await op(P.gm, 'monster', { id: mage, act: 'conc', spell: 'Fly' });
  v = (await op(P.gm, 'zoneSet', { zone: z.id, id: mage, ok: false })).body;
  assert.equal(v.zones.at(-1).rows.find((x) => x.id === mage).dmg, z.total);
  assert.equal((await op(P.gm, 'zoneSet', { zone: z.id, id: bandit, useLr: true })).status, 400, 'pas de résistance légendaire');
  v = (await op(P.gm, 'zoneSet', { zone: z.id, id: drag, useLr: true })).body;
  assert.equal(v.zones.at(-1).rows.find((x) => x.id === drag).ok, true);
  v = (await op(P.gm, 'zoneSet', { zone: z.id, id: bandit, skip: true })).body;
  assert.equal(v.zones.at(-1).rows.length, 2);
  v = (await op(P.gm, 'zoneApply', { zone: z.id })).body;
  assert.equal(C(v, 'Mage').hp.current, Math.max(0, 81 - z.total));
  assert.equal(C(v, 'Bandit').hp.current, 11, 'cible retirée');
  assert.equal(C(v, 'Dragon rouge').mon.lr.left, 2, 'résistance légendaire dépensée');
  assert.ok(v.log.some((l) => ['concOk', 'concLost'].includes(l.code) && l.p.name === 'Mage'), 'sauvegarde de concentration du mage lancée');
  const line = v.log.find((l) => l.code === 'hp' && l.p.what === 'Boule de feu' && l.p.name === 'Mage');
  assert.ok(line && line.p.ok === false && /Boule de feu : Mage rate/.test(line.q), JSON.stringify(line));
  assert.equal((await op(P.gm, 'zoneApply', { zone: z.id })).status, 404, 'une seule fois');
  // le joueur ne lit pas la ligne secrète du mage (PV cachés)
  assert.ok(!(await P.julien.get(`${B}/combat`)).body.current.log.some((l) => l.code === 'hp' && l.p?.name === 'Mage'));
});

test('le joueur répond à la demande, puis subit les dégâts sur sa fiche, une seule fois ; jamais pour un autre', async () => {
  let v = (await P.julien.get(`${B}/combat`)).body.current;
  const z = v.zones.at(-1);
  const a = await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: z.req, characterId: tobin, given: [19] });
  assert.equal(a.status, 201, a.text);
  v = (await P.julien.get(`${B}/combat`)).body.current;
  const mine = v.zones.at(-1).mine[0];
  assert.equal(mine.success, 1); assert.equal(mine.due, Math.floor(z.total / 2));
  assert.equal((await op(P.remy, 'zoneTake', { zone: z.id, characterId: tobin })).status, 403);
  const before = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet.hp.current;
  const t = await op(P.julien, 'zoneTake', { zone: z.id, characterId: tobin });
  assert.equal(t.status, 200, t.text);
  const after_ = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet.hp.current;
  assert.equal(after_, Math.max(0, before - mine.due));
  assert.equal(t.body.zones.length, 0, 'plus rien à subir pour ce joueur');
  assert.equal((await op(P.julien, 'zoneTake', { zone: z.id, characterId: tobin })).status, 409);
  const g = (await P.gm.get(`${B}/combat`)).body.current.zones.at(-1);
  assert.equal(g.pcs[0].taken, mine.due);
});

test('sans sauvegarde, total saisi aux vrais dés : tout le monde prend tout ; annuler ferme la demande', async () => {
  let v = (await op(P.gm, 'zone', { name: 'Pluie de pierres', targets: [C(cb, 'Bandit').id, C(cb, 'Tobin').id], given: 7 })).body;
  let z = v.zones.at(-1);
  assert.deepEqual([z.total, z.rows[0].ok, z.rows[0].dmg, z.pcs[0].due, z.req], [7, false, 7, 7, null]);
  v = (await op(P.gm, 'zoneApply', { zone: z.id })).body;
  assert.equal(C(v, 'Bandit').hp.current, 4);
  // annuler une zone avec demande : la demande se ferme
  v = (await op(P.gm, 'zone', { name: 'Souffle', targets: [C(cb, 'Tobin').id], expr: '2d6', ab: 'con', dc: 12 })).body;
  z = v.zones.at(-1);
  assert.equal(z.applied, true, 'seulement des personnages : rien à appliquer côté créatures');
  v = (await op(P.gm, 'zoneCancel', { zone: z.id })).body;
  assert.ok(!v.zones.some((x) => x.id === z.id));
  const q = (await P.gm.get(`${B}/roll-requests`)).body.items.find((x) => x.id === z.req);
  assert.equal(q.open, false);
});
