// QA 2.0 du MJ (chantier Q2), connecteur Claude : MJ-21 (matière du rapport d'expédition : chroniqueur, cartes
// quadrillées, statut, pluriels, invité refusé comme la route REST), MJ-22 (vue des joueurs d'une carte sans les
// repères du MJ), MJ-23 (use_feature accepte le nom affiché par list_features), MJ-24 (nombres, sous-classe hors SRD,
// mètres pour un compte français, champ inconnu d'un registre refusé sans rien créer), MJ-11 (dégâts réels).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, PASSWORD } from './mcp-helpers.js';
import { rleEncode } from '../../shared/mapdata.js';
import * as R from '../../shared/rules/index.js';

let srv, P, M;
const E = (cid) => `/api/campaigns/${cid}/entries`;
const CH = (cid) => `/api/campaigns/${cid}/characters`;

before(async () => {
  srv = await startServer();
  P = await party(srv);
  // compte anglais (sarah) dans la même campagne
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  const sarah = srv.client();
  const r = await sarah.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: PASSWORD, displayName: 'Sarah', lang: 'en' });
  assert.equal(r.status, 201, r.text);
  sarah.user = r.body.user;
  P.sarah = sarah;
  M = {};
  for (const u of ['julien', 'noah', 'invite', 'sarah']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
  }
});
after(async () => {
  for (const c of Object.values(M || {})) await c.close().catch(() => {});
  await srv.close();
});

const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
async function okCall(who, name, args) {
  const r = await call(who, name, args);
  assert.ok(!r.isError, `${who} ${name} : ${textOf(r)}`);
  return r;
}
async function errCall(who, name, args, re) {
  const r = await call(who, name, args);
  assert.equal(r.isError, true, `${who} ${name} devrait échouer : ${textOf(r)}`);
  if (re) assert.match(textOf(r), re);
  return r;
}

test('MJ-21 / MJ-11 / MJ-16 : matière du rapport (chroniqueur lisible, cartes quadrillées, statut traduit, pluriels, vaincus « 1 sur 4 », dégâts réels) ; invité refusé comme la route REST', async () => {
  const { gm, julien, guest, cid } = P;
  const today = new Date().toISOString().slice(0, 10);
  const tobin = (await julien.post(CH(cid), { name: 'Tobin', shareGroup: 'full', sheet: R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 4 }] }) })).body;
  const exp = (await gm.post(E(cid), { type: 'expedition', title: 'Beach ambush', visibility: 'group', data: { goal: 'Clear the beach', date: today, status: 'scheduled', signups: [{ userId: julien.user.id, characterId: tobin.id }] } })).body;
  const s = (await gm.post(`/api/campaigns/${cid}/sessions`, { title: 'Session 3' })).body;
  // combat : 4 gobelins dont 1 vaincu ; 30 dégâts demandés sur un chef à 21 PV (plafonnés à 21)
  // (PV visibles des joueurs : sinon les lignes de PV du journal restent au MJ et la matière « groupe » n'a pas de dégâts)
  const cb = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Beach fight', combatants: [
    { name: 'Goblin Warrior 1', init: 12, kind: 'npc', hp: { current: 10, max: 10 }, showHp: true }, { name: 'Goblin Warrior 2', init: 12, kind: 'npc', hp: { current: 10, max: 10 }, showHp: true },
    { name: 'Goblin Warrior 3', init: 12, kind: 'npc', hp: { current: 10, max: 10 }, showHp: true }, { name: 'Goblin Warrior 4', init: 12, kind: 'npc', hp: { current: 10, max: 10 }, showHp: true },
    { name: 'Goblin Boss', init: 14, kind: 'npc', hp: { current: 21, max: 21 }, showHp: true }] })).body;
  const id = (n) => cb.order.find((c) => c.name === n).id;
  const op = (action, args) => gm.post(`/api/campaigns/${cid}/combats/${cb.id}/ops`, { action, args });
  assert.equal((await op('update', { id: id('Goblin Warrior 1'), damage: 10 })).status, 200);
  assert.equal((await op('update', { id: id('Goblin Boss'), damage: 30 })).status, 200);
  await op('next', {});
  await op('end', {});
  // carte quadrillée publiée sous brouillard, retouchée pendant la soirée
  const map = (await gm.post(E(cid), { type: 'map', title: 'Sea cave', visibility: 'group', data: {
    width: 128, height: 96, grid: { kind: 'square', cols: 4, rows: 3, cell: 32, ox: 0, oy: 0, cells: rleEncode('#..#' + '#.~#' + '####') }, fog: { on: true, rev: rleEncode('hrrhhrhhhhhh') }, notes: { 5: 'Hidden chest' } } })).body;
  // clôture par le MJ avec julien comme chroniqueur
  const closed = await gm.post(`/api/campaigns/${cid}/expeditions/${exp.id}/close`, { sessionId: s.id, chroniclerId: julien.user.id });
  assert.equal(closed.status, 200, closed.text);

  for (const who of ['julien', 'noah']) {
    const txt = textOf(await okCall(who, 'session_recap_context', { expedition_id: exp.id }));
    assert.ok(!txt.includes('[object Object]'), `${who} : chroniqueur illisible\n${txt}`);
    assert.match(txt, /Chroniqueur : Tobin \(julien\)/);
    assert.match(txt, /statut : terminée/);
    assert.ok(!/statut done/.test(txt));
    assert.match(txt, /Beach fight — 1 round —/, 'singulier');
    assert.ok(!txt.includes('round(s)'));
    assert.match(txt, /vaincus : (Goblin Boss, Goblin Warrior \(1 sur 4\)|Goblin Warrior \(1 sur 4\), Goblin Boss) —/);
    assert.match(txt, /dégâts infligés 31 \(40 annoncés\)/);
    assert.match(txt, /Sea cave \(`[^`]+`\) — Cases carrées 4 × 3 \(12\) · brouillard : 3 cases révélées sur 12/, `${who} : carte décrite sans grille\n${txt}`);
    assert.ok(!txt.includes('Carte sans grille'));
    assert.ok(!txt.includes('Hidden chest'), 'vue des joueurs : pas de note du MJ');
  }
  // compte anglais : statut et pluriels anglais
  const en = textOf(await okCall('sarah', 'session_recap_context', { expedition_id: exp.id }));
  assert.match(en, /Chronicler: Tobin \(julien\)/);
  assert.match(en, /status: done/);
  assert.match(en, /defeated: Goblin Boss, Goblin Warrior \(1 of 4\) — damage dealt 31 \(40 rolled\)/);
  assert.match(en, /Square cells 4 × 3 \(12\) · fog of war: 3 of 12 cells revealed/);
  // invité : refusé par le connecteur comme par la route REST
  await errCall('invite', 'session_recap_context', { expedition_id: exp.id }, /invité ne prépare pas de rapport/);
  await errCall('invite', 'session_recap_context', { expedition_id: 'latest' }, /invité ne prépare pas de rapport/);
  assert.equal((await guest.get(`/api/campaigns/${cid}/expeditions/${exp.id}/report-material`)).status, 403);
  // le résumé de soirée garde le chiffre annoncé et donne aussi les PV réellement perdus
  const dg = (await gm.get(`/api/campaigns/${cid}/sessions/${s.id}/digest?audience=group`)).body;
  const fight = dg.combats.find((x) => x.name === 'Beach fight');
  assert.equal(fight.dealt, 40);
  assert.equal(fight.dealtReal, 31);
  // get_map sans identifiant : la liste décrit aussi la grille
  const list = await okCall('julien', 'get_map', {});
  assert.ok(list.structuredContent.items.some((x) => x.id === map.id && x.grid && x.revealed === 3), JSON.stringify(list.structuredContent));
  // vue des joueurs demandée par un joueur (carte déjà projetée) : grille intacte
  assert.match(textOf(await okCall('julien', 'get_map', { map_id: map.id, as_players: true })), /Cases carrées 4 × 3/);
});

test('MJ-22 : get_map « as_players » ne montre que les repères du groupe (et l’entrée liée si le groupe la lit)', async () => {
  const { gm, julien, cid } = P;
  const map = (await gm.post(E(cid), { type: 'map', title: 'Vermeillon mine', visibility: 'group', data: {
    width: 128, height: 96, grid: { kind: 'square', cols: 4, rows: 3, cell: 32, ox: 0, oy: 0, cells: rleEncode('....' + '....' + '....') }, fog: { on: true, rev: rleEncode('rrrrhhhhhhhh') } } })).body;
  const npcGm = (await gm.post(E(cid), { type: 'npc', title: 'Secret informant', visibility: 'gm' })).body;
  const npcPub = (await gm.post(E(cid), { type: 'npc', title: 'Mine foreman', visibility: 'group' })).body;
  await gm.post(E(cid), { type: 'pin', title: 'Entrance', parentId: map.id, visibility: 'group', data: { x: 0.1, y: 0.1, entryId: npcPub.id } });
  await gm.post(E(cid), { type: 'pin', title: 'Shaft', parentId: map.id, visibility: 'group', data: { x: 0.2, y: 0.1, entryId: npcGm.id } });
  await gm.post(E(cid), { type: 'pin', title: 'Secret stash', parentId: map.id, visibility: 'gm', data: { x: 0.5, y: 0.5 } });
  await gm.post(E(cid), { type: 'pin', title: 'Stairs down', parentId: map.id, visibility: 'gm', data: { x: 0.7, y: 0.7 } });
  const full = await okCall('noah', 'get_map', { map_id: map.id });
  assert.equal(full.structuredContent.pins.length, 4);
  assert.match(textOf(full), /Secret stash/);
  const asP = await okCall('noah', 'get_map', { map_id: map.id, as_players: true });
  const t = textOf(asP);
  assert.equal(asP.structuredContent.pins.length, 2, t);
  assert.match(t, /Repères \(2\)/);
  assert.ok(!t.includes('Secret stash') && !t.includes('Stairs down') && !t.includes('MJ seulement'), t);
  assert.match(t, /Entrance\*\* \(10 %, 10 %\) → Mine foreman/);
  assert.match(t, /Shaft\*\* \(20 %, 10 %\)$/m, 'entrée liée « MJ » non nommée dans la vue des joueurs');
  assert.ok(!t.includes('Secret informant'));
  // même résultat que ce que reçoit vraiment un joueur
  const j = await okCall('julien', 'get_map', { map_id: map.id });
  assert.deepEqual(j.structuredContent.pins.map((p) => p.title).sort(), asP.structuredContent.pins.map((p) => p.title).sort());
  assert.ok(julien);
});

test('MJ-23 : use_feature accepte le nom affiché (anglais, français, « EN (FR) ») ; sinon l’erreur donne les identifiants', async () => {
  const { julien, cid } = P;
  const monk = (await julien.post(CH(cid), { name: 'Mass Baf', shareGroup: 'status', sheet: R.newSheet({ name: 'Mass Baf', species: 'orc', classes: [{ id: 'monk', level: 4 }], abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 8 } }) })).body;
  const lf = textOf(await okCall('julien', 'list_features', { character_id: monk.id }));
  assert.match(lf, /\*\*Flurry of Blows \(Déluge de coups\)\*\* — id `flurry-of-blows`/);
  for (const name of ['Flurry of Blows', 'Déluge de coups', 'Flurry of Blows (Déluge de coups)', 'flurry of blows']) {
    const r = await okCall('julien', 'use_feature', { character_id: monk.id, feature: name });
    assert.match(textOf(r), /Flurry of Blows|Déluge/, name);
  }
  const bad = await errCall('julien', 'use_feature', { character_id: monk.id, feature: 'Double Kick' });
  const bt = textOf(bad);
  assert.match(bt, /Aptitude inconnue sur cette fiche : « Double Kick »/);
  assert.match(bt, /`flurry-of-blows` \(Flurry of Blows \(Déluge de coups\)\)/);
  assert.ok(!/Ressource inconnue/.test(bt));
  // une ressource de la fiche reste utilisable par son nom
  await okCall('julien', 'character_action', { character_id: monk.id, action: 'setResource', args: { id: 'pain', name: 'Pain', kind: 'stock', value: 3, max: 6 } });
  await okCall('julien', 'use_feature', { character_id: monk.id, feature: 'Pain' });
});

test('MJ-24 : nombres et unités dans la langue du compte, sous-classe hors SRD lisible, champ de registre inconnu refusé sans rien créer', async () => {
  const { gm, julien, cid } = P;
  const sheet = R.newSheet({ name: 'Saz', species: 'elf', classes: [{ id: 'druid', level: 4, subclass: 'circle-of-the-shepherd' }], abilities: { str: 8, dex: 14, con: 12, int: 10, wis: 16, cha: 10 } });
  const saz = (await P.sarah.post(CH(cid), { name: 'Saz', shareGroup: 'full', shareGm: 'full', sheet })).body;
  const baf = (await julien.post(CH(cid), { name: 'Baf', shareGroup: 'full', shareGm: 'full', sheet: R.newSheet({ name: 'Baf', species: 'orc', classes: [{ id: 'monk', level: 4 }], abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 8 } }) })).body;
  // XP
  await okCall('noah', 'award_xp', { character_ids: [saz.id, baf.id], amount: 300 });
  const xe = textOf(await okCall('sarah', 'get_xp', { character_id: saz.id }));
  assert.match(xe, /next level at [\d,]+ XP \([\d,]+ to go\)/);
  assert.ok(!/still/.test(xe));
  assert.match(xe, /Total: (\d{1,3}(,\d{3})*|\d{1,3}) XP/);
  const xf = textOf(await okCall('julien', 'get_xp', { character_id: baf.id }));
  assert.match(xf, /niveau suivant à 6\u202f500 XP \(encore \d{1,3}(\u202f\d{3})?\)/);
  // sous-classe hors SRD : texte lisible, jamais l'identifiant technique
  for (const who of ['sarah', 'noah', 'julien']) {
    const lc = textOf(await okCall(who, 'list_characters', {}));
    assert.ok(!lc.includes('circle-of-the-shepherd'), `${who} : ${lc}`);
    assert.match(lc, /Circle Of The Shepherd/);
  }
  // compte français : vitesses en mètres ; compte anglais : en pieds
  await okCall('noah', 'gm_bonus', { character_id: baf.id, op: 'add', target: 'speed', value: 10, label: 'Boots blessing' });
  const bf = textOf(await okCall('julien', 'get_bonuses', { character_id: baf.id }));
  assert.match(bf, /Speed \(Vitesse\) \+3 m — « Boots blessing »/);
  assert.match(bf, /Vitesse : 9 \(Orc\) \+ \d+(,\d)? \(.+\) \+ 3 \(Boots blessing\) = \d+(,\d)? m/);
  assert.ok(!/\bft\b/.test(bf), bf);
  const cf = textOf(await okCall('julien', 'get_character', { character_id: baf.id }));
  assert.match(cf, /Speed \(Vitesse\) \d+(,\d)? m/);
  await okCall('noah', 'gm_bonus', { character_id: saz.id, op: 'add', target: 'speed', value: 5, label: 'Tailwind' });
  const be = textOf(await okCall('sarah', 'get_bonuses', { character_id: saz.id }));
  assert.match(be, /Speed \+5 ft — "Tailwind"|Speed \+5 ft — « Tailwind »/);
  assert.match(be, /Speed: 30 \(.+\) \+ 5 \(Tailwind\) = 35 ft/);
  // registre : champs inconnus → refus, rien de créé
  const col = (await julien.post(E(cid), { type: 'collection', title: 'Bakeries', data: { schema: [{ key: 'name', type: 'text', main: true }, { key: 'rating', type: 'rating', max: 5 }] } })).body;
  await errCall('julien', 'add_register_entry', { register_id: col.id, values: { nom: 'Le four', quoi: 'pain' } }, /Champs inconnus dans ce registre : nom, quoi\. Rien n’a été ajouté\. Champs du registre : name \(text\), rating \(rating\)/);
  const items = (await julien.get(`${E(cid)}?parent=${col.id}&type=collection_item`)).body.items;
  assert.equal(items.length, 0, 'aucune pièce vide créée');
  assert.ok(gm);
});
