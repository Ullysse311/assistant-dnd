// 3.0 (lot 4 « En direct », chantier combat-direct) : tour de monstre en un geste (MJ2) et réactions proposées hors tour
// (JO3). Le serveur lance les dés et applique ; rien n'est écrit sur la fiche d'un joueur sans son geste ; chacun ne voit
// que ses propres coups et propositions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { cellCenter } from '../../shared/mapdata.js';
import { logText } from '../../server/services/combat.js';

let srv, P, B, cb, aria, pip;
const NOW = '2026-12-08T10:00:00.000Z';
const prep = (sheet, ...steps) => steps.reduce((s, [a, args]) => R.apply(s, a, args, { now: NOW, rng: () => 3 }).sheet, sheet);
// magicienne : Dex 14 (CA 12), Bouclier et Contresort préparés
const ariaSheet = () => prep(R.newSheet({ name: 'Aria', species: 'human', classes: [{ id: 'wizard', level: 5 }], abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 } }),
  ['spellAdd', { spell: { id: 'shield', n: 'Shield', fr: 'Bouclier', lvl: 1 }, classId: 'wizard', prepared: true }],
  ['spellAdd', { spell: { id: 'counterspell', n: 'Counterspell', fr: 'Contresort', lvl: 3 }, classId: 'wizard', prepared: true }]);
const pipSheet = () => R.newSheet({ name: 'Pip', species: 'halfling', classes: [{ id: 'rogue', level: 5 }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 } });

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  aria = (await P.julien.post(`${B}/characters`, { name: 'Aria', sheet: ariaSheet(), shareGroup: 'full' })).body.id;
  pip = (await P.remy.post(`${B}/characters`, { name: 'Pip', sheet: pipSheet(), shareGroup: 'name' })).body.id;
  const r = await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [
    { kind: 'npc', name: 'Dragon', init: 20, hp: 256, ac: 19, srd: 'adult-red-dragon' },
    { kind: 'npc', name: 'Gobelin', init: 15, hp: 10, ac: 15, srd: 'goblin-warrior' },
    { kind: 'npc', name: 'Ogre', init: 8, hp: 68, ac: 11, srd: 'ogre' },
    { kind: 'npc', name: 'Squelette', init: 7, hp: 13, ac: 14, srd: 'skeleton' },
    { kind: 'npc', name: 'Mage', init: 10, hp: 81, ac: 15, srd: 'mage' },
    { kind: 'npc', name: 'Bandit', init: 5, hp: 11, ac: 12 },
  ] });
  assert.equal(r.status, 201, r.text);
  cb = r.body;
  assert.equal((await P.julien.post(`${B}/combats/${cb.id}/ops`, { action: 'join', args: { characterId: aria, init: 12 } })).status, 200);
  const j = await P.remy.post(`${B}/combats/${cb.id}/ops`, { action: 'join', args: { characterId: pip, init: 11 } });
  assert.equal(j.status, 200, j.text);
  cb = j.body;
});
after(async () => { await srv.close(); });

const C = (v, name) => v.order.find((c) => c.name === name);
const op = (who, action, args) => who.post(`${B}/combats/${cb.id}/ops`, { action, args });
const view = async (who) => (await who.get(`${B}/combat`)).body.current;
const sheetOf = async (who, id) => (await who.get(`${B}/characters/${id}`)).body;

test('droits et validations : meneur seulement, bloc de stats, cibles, action du bloc', async () => {
  const gob = C(cb, 'Gobelin').id, bandit = C(cb, 'Bandit').id;
  assert.equal((await op(P.julien, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [bandit] })).status, 403, 'un joueur ne joue pas les monstres');
  const nb = await op(P.gm, 'monsterAct', { id: bandit, action: 'x', targets: [gob] });
  assert.equal(nb.status, 400); assert.equal(nb.body.error.code, 'no_block');
  assert.equal((await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:inconnue', targets: [bandit] })).status, 404);
  assert.equal((await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [] })).status, 400);
  assert.equal((await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [gob] })).status, 400, 'pas soi-même');
  assert.equal((await op(P.gm, 'monsterAct', { id: C(cb, 'Aria').id, action: 'x', targets: [gob] })).status, 400, 'un personnage n’est pas un monstre');
});

test('attaque contre un PNJ : jet contre la CA, dégâts appliqués, journal, puis annulation qui rend les PV', async () => {
  const gob = C(cb, 'Gobelin').id, bandit = C(cb, 'Bandit').id;
  const r = await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [bandit], d20: [15] });
  assert.equal(r.status, 200, r.text);
  const a = r.body.acts.at(-1);
  assert.equal(a.what, 'Scimitar'); assert.equal(a.hits, 1);
  const hp = C(r.body, 'Bandit').hp.current;
  assert.ok(hp >= 11 - 8 && hp <= 11 - 3, `1d6+2 (sans le bonus sous condition) : ${hp}`);
  const line = r.body.log.findLast((l) => l.code === 'atk');
  assert.equal(line.p.total, 19); assert.equal(line.p.ac, 12); assert.equal(line.p.hit, true);
  // finitions-b : nom français officiel de l'attaque pour un lecteur français ; le code garde le nom anglais
  assert.match(line.q, /^Gobelin → Bandit \(Cimeterre\) : 19 contre CA 12, touché, −\d PV$/);
  assert.equal(line.p.what, 'Scimitar'); assert.equal(line.p.whatFr, 'Cimeterre');
  assert.match(logText('atk', line.p, 'en'), /^Gobelin → Bandit \(Scimitar\): 19 vs AC 12, hit/);
  // le joueur ne voit ni les gestes du meneur ni la ligne (PV d'un PNJ cachés aux joueurs)
  const pv = await view(P.julien);
  assert.deepEqual(pv.acts, []); assert.ok(!pv.log.some((l) => l.code === 'atk' && l.p.target === 'Bandit'));
  const u = await op(P.gm, 'monsterUndo', { act: a.id });
  assert.equal(u.status, 200, u.text);
  assert.equal(C(u.body, 'Bandit').hp.current, 11);
  assert.ok(!u.body.acts.some((x) => x.id === a.id));
  assert.equal((await op(P.gm, 'monsterUndo', { act: a.id })).status, 404, 'déjà annulé');
});

test('raté sur un 1 naturel, critique sur un 20 (dés doublés), vulnérabilité du bloc de la cible, PV temporaires d’abord', async () => {
  const ogre = C(cb, 'Ogre').id, sq = C(cb, 'Squelette').id;
  let r = await op(P.gm, 'monsterAct', { id: ogre, action: 'ac_:greatclub', targets: [sq], d20: [1] });
  assert.equal(r.body.log.findLast((l) => l.code === 'atk').p.hit, false);
  assert.equal(C(r.body, 'Squelette').hp.current, 13);
  // squelette vulnérable aux dégâts contondants : 2d8+4 doublés ; avec 5 PV temporaires
  assert.equal((await op(P.gm, 'update', { id: sq, hp: { current: 13, max: 13, temp: 5 } })).status, 200);
  r = await op(P.gm, 'monsterAct', { id: ogre, action: 'ac_:greatclub', targets: [sq], d20: [20] });
  const line = r.body.log.findLast((l) => l.code === 'atk');
  assert.equal(line.p.crit, true); assert.equal(line.p.mod, 'vul');
  const s = C(r.body, 'Squelette');
  assert.equal(s.hp.current, 0, 'critique 4d8+4 doublé : bien plus que 18');
  assert.equal(s.hp.temp, undefined, 'PV temporaires absorbés');
  const u = await op(P.gm, 'monsterUndo', { act: r.body.acts.at(-1).id });
  assert.deepEqual([C(u.body, 'Squelette').hp.current, C(u.body, 'Squelette').hp.temp], [13, 5], 'PV et PV temporaires rendus');
});

test('coup reçu par un joueur : rien sur sa fiche sans lui, Bouclier proposé à lui seul, refusé puis coup subi', async () => {
  const gob = C(cb, 'Gobelin').id, ariaC = C(cb, 'Aria').id;
  const hp0 = (await sheetOf(P.julien, aria)).sheet.hp.current;
  const r = await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [ariaC], d20: [10] });
  assert.equal(r.status, 200, r.text);
  const line = r.body.log.findLast((l) => l.code === 'atk');
  assert.equal(line.p.ac, 12); assert.equal(line.p.total, 14); assert.ok(line.p.due >= 3);
  assert.match(line.q, /Gobelin → Aria \(Cimeterre\) : 14 contre CA 12, touché, \d dégâts à subir/);
  assert.equal((await sheetOf(P.julien, aria)).sheet.hp.current, hp0, 'fiche intacte');
  // le joueur : son coup et sa proposition ; un autre joueur : rien ; le MJ : le coup en attente, pas la proposition
  const pv = await view(P.julien);
  assert.equal(pv.hits.length, 1); assert.equal(pv.hits[0].mine, true); assert.equal(pv.hits[0].from, 'Gobelin');
  assert.equal(pv.offers.length, 1);
  const o = pv.offers[0];
  assert.equal(o.kind, 'attaque'); assert.deepEqual(o.options.map((x) => x.id), ['shield']); assert.equal(o.options[0].gain, 17);
  assert.ok(o.ms > 20_000 && o.ms <= 30_000);
  const other = await view(P.remy);
  assert.deepEqual([other.hits, other.offers], [[], []]);
  const gv = await view(P.gm);
  assert.equal(gv.hits.length, 1); assert.equal(gv.hits[0].mine, undefined); assert.deepEqual(gv.offers, []);
  assert.equal((await op(P.remy, 'react', { offer: o.id })).status, 403, 'pas sa proposition');
  assert.equal((await op(P.gm, 'hitTake', { hit: pv.hits[0].id })).status, 403, 'le MJ ne subit pas à la place du joueur');
  const d = await op(P.julien, 'react', { offer: o.id, choice: 'decline' });
  assert.equal(d.status, 200, d.text);
  assert.deepEqual(d.body.offers, []); assert.equal(d.body.hits.length, 1);
  const t = await op(P.julien, 'hitTake', { hit: pv.hits[0].id });
  assert.equal(t.status, 200, t.text);
  assert.deepEqual(t.body.hits, []);
  assert.equal((await sheetOf(P.julien, aria)).sheet.hp.current, hp0 - pv.hits[0].n);
  assert.equal((await op(P.julien, 'hitTake', { hit: pv.hits[0].id })).status, 409, 'pas de double peine');
  assert.ok(t.body.log.some((l) => l.code === 'hitTake' && l.p.name === 'Aria'));
});

test('Bouclier accepté : l’attaque rate, emplacement dépensé, +5 CA sur la fiche ; les coups suivants du round évités aussi', async () => {
  const gob = C(cb, 'Gobelin').id, ariaC = C(cb, 'Aria').id;
  const before = await sheetOf(P.julien, aria);
  const r = await op(P.gm, 'monsterAct', { id: gob, action: 'ac_:scimitar', targets: [ariaC], count: 2, d20: [10, 11] });
  assert.equal(r.status, 200, r.text);
  const pv = await view(P.julien);
  assert.equal(pv.hits.length, 2);
  const a = await op(P.julien, 'react', { offer: pv.offers[0].id, choice: 'accept', option: 'shield' });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.body.hits, [], '14 et 15 contre CA 17 : les deux ratent');
  assert.deepEqual(a.body.offers, [], 'réaction prise : l’autre proposition s’efface');
  const after = await sheetOf(P.julien, aria);
  assert.equal(after.sheet.hp.current, before.sheet.hp.current);
  assert.ok(after.sheet.effects.some((e) => e.feature === 'shield-spell'));
  assert.equal(after.sheet.slots['1'].used, before.sheet.slots['1'].used + 1, 'emplacement de niveau 1 dépensé');
  assert.equal(R.derive(after.sheet).ac, R.derive(before.sheet).ac + 5);
  assert.ok(a.body.log.some((l) => l.code === 'react' && l.p.r === 'shield' && /Shield \(Bouclier\) \(réaction\), l’attaque rate/.test(l.q)));
});

test('Esquive instinctive : dégâts divisés par deux, appliqués par le geste du joueur ; un coup en attente s’annule avec le geste', async () => {
  const ogre = C(cb, 'Ogre').id, tob = C(cb, 'Pip').id;
  const hp0 = (await sheetOf(P.remy, pip)).sheet.hp.current;
  let r = await op(P.gm, 'monsterAct', { id: ogre, action: 'ac_:greatclub', targets: [tob], d20: [19] });
  const pv = await view(P.remy);
  const o = pv.offers[0];
  assert.deepEqual(o.options.map((x) => x.id), ['uncanny-dodge']);
  const n = pv.hits[0].n;
  r = await op(P.remy, 'react', { offer: o.id, option: 'uncanny-dodge' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await sheetOf(P.remy, pip)).sheet.hp.current, Math.max(0, hp0 - Math.floor(n / 2)));
  assert.ok(r.body.log.some((l) => l.code === 'react' && l.p.n === Math.floor(n / 2) && l.p.avant === n));
  // Pip partage « nom seulement » : Aria (autre joueur) ne voit pas sa ligne de coup en détail, mais la ligne publique
  // du journal ne donne que la réaction ; un nouveau coup en attente puis annulation par le meneur
  r = await op(P.gm, 'monsterAct', { id: ogre, action: 'ac_:greatclub', targets: [tob], d20: [19] });
  const act = r.body.acts.at(-1);
  assert.equal((await view(P.remy)).hits.length, 1);
  const u = await op(P.gm, 'monsterUndo', { act: act.id });
  assert.equal(u.status, 200, u.text);
  assert.deepEqual((await view(P.remy)).hits, [], 'coup pas encore subi : retiré');
});

test('Multiattaque lue dans le bloc, dépenses : Recharge (souffle en zone), action légendaire, annulation qui les rend', async () => {
  const drag = C(cb, 'Dragon').id, gob = C(cb, 'Gobelin').id, mage = C(cb, 'Mage').id;
  let r = await op(P.gm, 'monsterAct', { id: drag, action: 'ac_:rend', targets: [mage], d20: [2, 2, 2] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.acts.at(-1).n, 3, 'Multiattack : trois Rend');
  r = await op(P.gm, 'monsterAct', { id: drag, action: 'ac_:fire-breath', targets: [gob, mage] });
  assert.equal(r.status, 200, r.text);
  const z = r.body.zones.at(-1);
  assert.equal(z.name, 'Fire Breath'); assert.equal(z.ab, 'dex'); assert.equal(z.dc, 21);
  assert.equal(C(r.body, 'Dragon').mon.rech[0].ready, false);
  const again = await op(P.gm, 'monsterAct', { id: drag, action: 'ac_:fire-breath', targets: [gob] });
  assert.equal(again.status, 400); assert.equal(again.body.error.code, 'not_recharged');
  const act = r.body.acts.at(-1);
  assert.equal(act.zone, z.id);
  r = await op(P.gm, 'monsterUndo', { act: act.id });
  assert.equal(r.status, 200, r.text);
  assert.ok(!r.body.zones.some((x) => x.id === z.id && !x.applied));
  assert.equal(C(r.body, 'Dragon').mon.rech[0].ready, true);
  r = await op(P.gm, 'monsterAct', { id: drag, action: 'la:pounce', targets: [] });
  assert.equal(r.status, 200, r.text);
  assert.equal(C(r.body, 'Dragon').mon.la.left, 2);
  r = await op(P.gm, 'monsterUndo', { act: r.body.acts.at(-1).id });
  assert.equal(C(r.body, 'Dragon').mon.la.left, 3);
});

test('sort d’une créature : usage dépensé, Contresort proposé au magicien seulement, accepté et résolu par le serveur', async () => {
  const mage = C(cb, 'Mage').id;
  const r = await op(P.gm, 'monsterCast', { id: mage, spell: 'fireball' });
  assert.equal(r.status, 200, r.text);
  assert.equal(C(r.body, 'Mage').mon.uses.find((u) => u.name === 'Fireball').left, 1);
  const cast = r.body.casts.at(-1);
  assert.equal(cast.spell, 'Fireball'); assert.equal(cast.level, 3); assert.equal(cast.result, null);
  assert.match(r.body.log.findLast((l) => l.code === 'cast').q, /Mage lance Fireball \(niveau 3\)/);
  assert.deepEqual((await view(P.remy)).offers, [], 'le roublard n’a pas Contresort');
  // Aria a déjà pris sa réaction (Bouclier) : aucune proposition avant le début de son prochain tour
  assert.deepEqual((await view(P.julien)).offers, []);
  for (let i = 0; i < 12 && (await view(P.gm)).turnId !== C(cb, 'Aria').id; i++) await op(P.gm, 'next', {});
  assert.equal((await view(P.gm)).turnId, C(cb, 'Aria').id);
  const r2 = await op(P.gm, 'monsterCast', { id: mage, spell: 'Fireball' });
  const o = (await view(P.julien)).offers.find((x) => x.kind === 'sort');
  assert.ok(o, 'Contresort proposé');
  assert.deepEqual(o.options.map((x) => x.id), ['counterspell']);
  const used3 = (await sheetOf(P.julien, aria)).sheet.slots['3'].used;
  const a = await op(P.julien, 'react', { offer: o.id });
  assert.equal(a.status, 200, a.text);
  const line = a.body.log.findLast((l) => l.code === 'countered');
  assert.equal(line.p.how, 'save'); assert.equal(typeof line.p.ok, 'boolean');
  const gc = (await view(P.gm)).casts.find((x) => x.id === r2.body.casts.at(-1).id);
  assert.ok(['countered', 'resisted'].includes(gc.result)); assert.equal(gc.by, 'Aria');
  assert.equal((await sheetOf(P.julien, aria)).sheet.slots['3'].used, used3 + 1, 'emplacement de niveau 3 dépensé');
  assert.equal((await op(P.julien, 'react', { offer: o.id })).status, 404, 'proposition close');
});

test('dégâts sur plusieurs créatures en un geste (grille, glisser) : PV, journal, rétablissement', async () => {
  const gob = C(cb, 'Gobelin').id, bandit = C(cb, 'Bandit').id;
  const v = await view(P.gm);
  const before = { g: { ...C(v, 'Gobelin').hp }, b: { ...C(v, 'Bandit').hp } };
  assert.equal((await op(P.julien, 'hpMany', { items: [{ id: gob, damage: 3 }] })).status, 403);
  assert.equal((await op(P.gm, 'hpMany', { items: [{ id: C(v, 'Aria').id, damage: 3 }] })).status, 400, 'pas un personnage');
  let r = await op(P.gm, 'hpMany', { items: [{ id: gob, damage: 4 }, { id: bandit, damage: 4 }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(C(r.body, 'Gobelin').hp.current, Math.max(0, before.g.current - 4));
  assert.equal(C(r.body, 'Bandit').hp.current, Math.max(0, before.b.current - 4));
  r = await op(P.gm, 'hpMany', { items: [{ id: gob, hp: before.g }, { id: bandit, hp: before.b }] });
  assert.equal(C(r.body, 'Gobelin').hp.current, before.g.current);
  assert.equal(C(r.body, 'Bandit').hp.current, before.b.current);
});

test('attaque d’opportunité : un monstre qui sort de l’allonge d’un personnage sur le plateau la propose à son joueur', async () => {
  const m = generate({ type: 'cave', cols: 12, rows: 12, seed: 'opportunite' });
  const data = modelToData(m, { fog: false });
  const map = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'Clairière', visibility: 'group', data })).body;
  const MB = `${B}/entries/${map.id}/board`;
  const at = (i) => { const [x, y] = cellCenter(m, i); return { x, y }; };
  const v = await view(P.gm);
  const c0 = 5 * m.cols + 5;
  const add = await P.gm.post(MB, { op: 'add', tokens: [
    { id: 'tar', k: 'pc', name: 'Aria', ...at(c0), combatantId: C(v, 'Aria').id, charId: aria },
    { id: 'tgo', k: 'monster', name: 'Gobelin', ...at(c0 + 1), combatantId: C(v, 'Gobelin').id },
  ] });
  assert.equal(add.status, 200, add.text);
  // Aria a contré le sort : sa réaction revient au début de son prochain tour
  for (let i = 0; i < 12; i++) { await op(P.gm, 'next', {}); if ((await view(P.gm)).turnId === C(cb, 'Aria').id) break; }
  // il reste à portée (une case) : rien ; il s'éloigne de trois cases : proposition
  assert.equal((await P.gm.post(MB, { op: 'move', id: 'tgo', ...at(c0 + m.cols + 1) })).status, 200);
  assert.ok(!(await view(P.julien)).offers.some((o) => o.kind === 'portee'));
  assert.equal((await P.gm.post(MB, { op: 'move', id: 'tgo', ...at(c0 + 4) })).status, 200);
  const o = (await view(P.julien)).offers.find((x) => x.kind === 'portee');
  assert.ok(o, 'attaque d’opportunité proposée');
  assert.equal(o.from, 'Gobelin'); assert.deepEqual(o.options.map((x) => x.id), ['opportunity']);
  assert.ok(!(await view(P.remy)).offers.some((x) => x.kind === 'portee'));
  const a = await op(P.julien, 'react', { offer: o.id });
  assert.equal(a.status, 200, a.text);
  assert.ok(a.body.log.some((l) => l.code === 'react' && l.p.r === 'opportunity' && l.p.target === 'Gobelin'));
  assert.equal((await sheetOf(P.julien, aria)).sheet.combat?.turn?.reaction ?? true, true);
});

test('difficulté en direct (MJ9) : MJ seulement, XP des blocs pondérée par les PV, suggestions sans rien appliquer', async () => {
  const D = `${B}/combats/${cb.id}/difficulty`;
  assert.equal((await P.julien.get(D)).status, 403, 'un joueur ne la voit pas');
  assert.equal((await P.guest.get(D)).status, 403);
  const before = (await view(P.gm)).version;
  const r = await P.gm.get(D);
  assert.equal(r.status, 200, r.text);
  const e = r.body.estimation;
  assert.equal(r.body.combatId, cb.id);
  assert.equal(e.methode, 'xp-budget', 'SRD 5.2.1 : budget d’XP par personnage');
  assert.equal(e.groupe.pjs.length, 2);
  assert.ok(e.budget.base.low > 0);
  const dragon = e.monstres.find((m) => m.name === 'Dragon');
  assert.ok(dragon && dragon.xp > 10000, 'XP lue dans le bloc du SRD');
  assert.ok(e.xp.inconnus >= 1, 'le bandit sans bloc est compté à part');
  assert.ok(['low', 'moderate', 'high', 'beyond'].includes(e.maintenant));
  assert.ok(Array.isArray(e.suggestions));
  assert.equal((await view(P.gm)).version, before, 'rien n’est écrit');
  assert.equal((await P.gm.get(`${B}/combats/inconnu00000/difficulty`)).status, 404);
});
