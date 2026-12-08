// Connecteur Claude 2.3 (lot « Soirée de jeu », T1) : marchand, tables du MJ, monstres maison, rencontres, plateau,
// demandes de jet, jets enregistrés. Permissions et fuites pour chaque outil (joueur, autre joueur, MJ, invité) ; tout
// passe par le vrai flux OAuth et le client MCP officiel, et la logique est celle de l'appli (shared/).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';
import { rleEncode } from '../../shared/mapdata.js';
import * as R from '../../shared/rules/index.js';

let srv, P, M, B, tobin, mass;
const E = () => `${B}/entries`;
const rope = { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde', cp: 110, qty: 2, args: { name: 'Corde', nameEn: 'Rope', cat: 'gear', weight: 5, value: 1 } };
const potion = { k: 'objet', id: 'potion-of-healing', n: 'Potion of Healing', fr: 'Potion de guérison', cp: 5000, qty: 1, rar: 'common', args: { name: 'Potion de guérison', nameEn: 'Potion of Healing', cat: 'consumable', rarity: 'common' } };
/** Roublarde halfeline niveau 3 (Dextérité 16). */
const tobinSheet = () => ({ ...R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 3 }], abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 13, cha: 10 } }), money: { cp: 0, sp: 5, ep: 0, gp: 60, pp: 0 } });
const massSheet = () => ({ ...R.newSheet({ name: 'Mass', species: 'human', classes: [{ id: 'fighter', level: 2 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } }), money: { cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 } });

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', shareGroup: 'status', shareGm: 'full', sheet: tobinSheet() })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass', shareGroup: 'status', shareGm: 'full', sheet: massSheet() })).body.id;
  M = {};
  for (const u of ['julien', 'remy', 'noah', 'invite']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
  }
});
after(async () => { for (const c of Object.values(M || {})) await c.close().catch(() => {}); await srv.close(); });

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
const sheetOf = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet;

const V3_TOOLS = ['list_shops', 'buy_from_shop', 'list_tables', 'roll_table', 'create_monster', 'list_encounters', 'prepare_encounter', 'start_encounter', 'place_on_board', 'request_roll', 'list_roll_requests', 'close_roll_request'];

test('2.3 : outils listés avec titre, description et annotations', async () => {
  const { tools } = await M.julien.listTools();
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const n of V3_TOOLS) {
    assert.ok(by[n], `outil ${n}`);
    assert.ok(by[n].title && by[n].description.length > 60, n);
    assert.equal(by[n].annotations.openWorldHint, false, n);
  }
  for (const n of ['list_shops', 'list_tables', 'list_encounters', 'list_roll_requests']) assert.equal(by[n].annotations.readOnlyHint, true, n);
  for (const n of ['buy_from_shop', 'roll_table', 'create_monster', 'prepare_encounter', 'start_encounter', 'place_on_board', 'request_roll', 'close_roll_request']) assert.equal(by[n].annotations.readOnlyHint, false, n);
  assert.equal(by.buy_from_shop.title, 'Acheter chez un marchand');
  assert.match(by.create_monster.description, /Réservé au MJ/);
  assert.ok(by.roll_dice.inputSchema.properties.saved && by.roll_dice.inputSchema.properties.request_id, 'roll_dice : saved et request_id');
  assert.match(M.julien.getInstructions(), /buy_from_shop/);
  assert.match(M.julien.getInstructions(), /classiques ou West Marches/);
});

test('marchand : un joueur lit la boutique du MJ et achète pour son personnage ; prix et stock de la boutique ; invité refusé', async () => {
  const shop = (await P.gm.post(E(), { type: 'shop', title: 'Bazar de Mirabelle', visibility: 'group', body: '', data: { size: 'village', kind: 'general', lines: [rope, potion] } })).body;
  const secret = (await P.gm.post(E(), { type: 'shop', title: 'Recel du MJ', visibility: 'gm', data: { lines: [potion] } })).body;
  const list = textOf(await okCall('julien', 'list_shops', {}));
  assert.match(list, /Bazar de Mirabelle/);
  assert.ok(!list.includes('Recel du MJ'), 'boutique « MJ » invisible pour un joueur');
  const detail = textOf(await okCall('julien', 'list_shops', { shop_id: shop.id }));
  assert.match(detail, /1\. \*\*Rope \(Corde\)\*\* — 11 pa · 2 en stock/);
  assert.match(detail, /2\. \*\*Potion of Healing \(Potion de guérison\)\*\* — 50 po · 1 en stock · Common \(commun\)/);
  await errCall('julien', 'list_shops', { shop_id: secret.id }, /introuvable/i);
  // achat par le nom, personnage par défaut (le seul personnage actif de julien)
  const bought = await okCall('julien', 'buy_from_shop', { shop_id: shop.id, item: 'corde' });
  assert.match(textOf(bought), /Rope \(Corde\) : 1 en stock/);
  assert.equal(bought.structuredContent.sale.remaining, 1);
  const s = await sheetOf(P.julien, tobin);
  assert.ok((s.inventory || s.items || []).some((x) => /Corde|Rope/.test(x.name || x.n || '')), 'la corde est dans le sac');
  // pas assez d'argent : rien n'est vendu
  await errCall('remy', 'buy_from_shop', { shop_id: shop.id, item: 2 });
  assert.match(textOf(await okCall('remy', 'list_shops', { shop_id: shop.id })), /Potion of Healing \(Potion de guérison\)\*\* — 50 po · 1 en stock/);
  await errCall('julien', 'buy_from_shop', { shop_id: shop.id, item: 9 }, /pas dans la boutique/);
  await errCall('julien', 'buy_from_shop', { shop_id: shop.id, item: 1, character_id: mass }, /un de tes personnages/i);
  await errCall('invite', 'buy_from_shop', { shop_id: shop.id, item: 1 });
});

test('tables : un joueur tire sur une table partagée (dés et table imbriquée) ; les tables privées du MJ restent cachées ; fil de la séance', async () => {
  await P.gm.post(E(), { type: 'table', title: 'Butin des gobelins', visibility: 'group', data: { rows: [{ text: '[[Bibelots]] et 2d6 pièces', w: 1 }] } });
  await P.gm.post(E(), { type: 'table', title: 'Bibelots', visibility: 'group', data: { rows: [{ text: 'un dé en os', w: 1 }] } });
  const priv = (await P.gm.post(E(), { type: 'table', title: 'Trahisons', visibility: 'private', data: { rows: [{ text: 'le maire est un doppelgänger', w: 1 }] } })).body;
  const list = textOf(await okCall('julien', 'list_tables', {}));
  assert.match(list, /Butin des gobelins\*\* — d1/);
  assert.ok(!list.includes('Trahisons'));
  const r = await okCall('julien', 'roll_table', { table: 'butin des gobelins' });
  assert.match(textOf(r), /un dé en os et \*\*\d+\*\* \(2d6\) pièces/);
  await errCall('julien', 'roll_table', { table: priv.id }, /introuvable/i);
  await errCall('julien', 'roll_table', { table: 'Trahisons' }, /introuvable/i);
  assert.match(textOf(await okCall('noah', 'roll_table', { table: 'Trahisons' })), /doppelgänger/);
  await errCall('julien', 'roll_table', { table: 'Bibelots', post: 'group' }, /Aucune session en cours/);
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 7' })).body;
  const posted = await okCall('julien', 'roll_table', { table: 'Bibelots', post: 'group' });
  assert.equal(posted.structuredContent.result.posted.visibility, 'group');
  const feed = (await P.remy.get(`${E()}?type=session&limit=5&full=1`)).body.items.find((x) => x.id === s.id);
  assert.ok(feed, 'séance lisible');
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
});

test('monstres maison : le MJ crée un monstre décrit en clair (non publié), le remplace, le publie ; refusé au joueur', async () => {
  const args = {
    name: 'Bog Bear', name_fr: 'Gobelours des marais', size: 'Large', type: 'Monstrosity', alignment: 'Unaligned', ac: 13, hp: 45, hit_dice: '6d10+12', speed: '40 ft., Swim 30 ft.',
    abilities: { str: 18, dex: 12, con: 15, int: 3, wis: 12, cha: 6 }, cr: '2', senses: 'Darkvision 60 ft.; Passive Perception 13',
    traits: [{ name: 'Hold Breath', text: 'The bear can hold its breath for 30 minutes.' }],
    actions: [{ name: 'Multiattack', text: 'The bear makes two Rend attacks.' }, { name: 'Rend', text: 'Melee Attack Roll: +6, reach 5 ft. Hit: 11 (2d6 + 4) Slashing damage.' }],
  };
  await errCall('julien', 'create_monster', args, /Réservé au MJ/);
  const r = await okCall('noah', 'create_monster', args);
  const m = r.structuredContent.monster;
  assert.match(m.id, /^hb-/);
  assert.equal(m.xp, 450);
  assert.equal(m.published, false);
  assert.match(textOf(r), /non publié \(MJ seul\)/);
  assert.match(textOf(r), /STR 18 · DEX 12/);
  assert.match(textOf(r), /Actions : Multiattack, Rend/);
  // non publié : un joueur ne le trouve pas
  assert.ok(!/Bog Bear|hb-/.test(textOf(await okCall('julien', 'srd_lookup', { q: 'Gobelours' }))));
  const up = await okCall('noah', 'create_monster', { ...args, monster_id: m.id, hp: 52, published: true });
  assert.equal(up.structuredContent.monster.hp, 52);
  assert.equal(up.structuredContent.monster.id, m.id);
  assert.match(textOf(await okCall('julien', 'srd_lookup', { q: 'Gobelours' })), /Bog Bear/);
  await errCall('noah', 'create_monster', { ...args, cr: '3/7' }, /Facteur de puissance/);
});

test('rencontres : le MJ prépare (SRD, maison, créature libre), lit, lance ; pas de fusion silencieuse ; refusé au joueur', async () => {
  await errCall('julien', 'prepare_encounter', { title: 'X', monsters: [{ monster: 'goblin-boss' }] }, /Réservé au MJ/);
  await errCall('noah', 'prepare_encounter', { title: 'X', monsters: [{ monster: 'Dragon de nulle part' }] }, /Aucune créature/);
  const prep = await okCall('noah', 'prepare_encounter', { title: 'Embuscade au gué', notes: 'Ils attaquent depuis les roseaux.', monsters: [
    { monster: 'goblin-boss', count: 2 }, { monster: 'Gobelours des marais', hidden: true }, { name: 'Garde corrompu', hp: 11, ac: 13, xp: 50 },
  ] });
  const enc = prep.structuredContent.encounter;
  assert.equal(enc.xp, 200 * 2 + 450 + 50);
  assert.ok(['low', 'moderate', 'high', 'beyond'].includes(enc.difficulty), `difficulté : ${enc.difficulty}`);
  assert.deepEqual(enc.party.levels.sort(), [2, 3]);
  const list = textOf(await okCall('noah', 'list_encounters', {}));
  assert.match(list, /Embuscade au gué\*\* — prête · Goblin Boss ×2, Bog Bear ×1, Garde corrompu ×1 · 900 XP/);
  const one = textOf(await okCall('noah', 'list_encounters', { encounter_id: enc.id }));
  assert.match(one, /Bog Bear\*\* ×1 — PV 52 · CA 13 · FP 2 · cachée/);
  assert.match(one, /<member_content[^>]*>[\s\S]*roseaux/);
  await errCall('julien', 'list_encounters', {}, /Réservé au MJ/);
  await errCall('julien', 'start_encounter', { encounter_id: enc.id });
  const go = await okCall('noah', 'start_encounter', { encounter_id: enc.id, characters: ['Tobin'] });
  const order = go.structuredContent.combat.order;
  assert.equal(order.filter((c) => c.kind === 'npc').length, 4);
  assert.deepEqual(order.filter((c) => c.hidden).map((c) => c.name), ['Bog Bear']);
  assert.ok(order.some((c) => c.kind === 'pc' && c.name === 'Tobin'));
  assert.match(textOf(await okCall('noah', 'list_encounters', {})), /Embuscade au gué\*\* — jouée/);
  // le joueur ne voit pas la créature cachée dans le combat
  assert.ok(!textOf(await okCall('julien', 'get_combat', {})).includes('Bog Bear'));
  // un combat est en cours : rien sans merge, ajout avec merge
  const second = (await okCall('noah', 'prepare_encounter', { title: 'Renforts', monsters: [{ monster: 'goblin-warrior', count: 2 }] })).structuredContent.encounter;
  await errCall('noah', 'start_encounter', { encounter_id: second.id }, /déjà en cours[\s\S]*merge/);
  const merged = await okCall('noah', 'start_encounter', { encounter_id: second.id, merge: true });
  assert.equal(merged.structuredContent.combat.order.filter((c) => /Goblin Warrior/.test(c.name)).length, 2);
});

test('plateau : le MJ pose des jetons par case (combattant, personnage, piège caché) ; le joueur ne voit pas les cachés ; rien n’est écrit sur une case fausse', async () => {
  const cells = '......' + '......' + '......' + '......';
  const map = (await P.gm.post(E(), { type: 'map', title: 'Gué des roseaux', visibility: 'group', data: { width: 192, height: 128, grid: { kind: 'square', cols: 6, rows: 4, cell: 32, ox: 0, oy: 0, cells: rleEncode(cells) } } })).body;
  await errCall('julien', 'place_on_board', { map_id: map.id, add: [{ name: 'Moi', cell: 'A1' }] }, /Seul le MJ ou l’auteur/);
  const r = await okCall('noah', 'place_on_board', { map_id: map.id, add: [
    { combatant: 'Goblin Boss 1', cell: 'B2' }, { character_id: tobin, cell: 'a1' }, { name: 'Fosse', kind: 'trap', cell: 'C3', hidden: true }, { monster: 'Gobelours des marais', cell: 'E2', name: 'Ours' },
  ] });
  const t = textOf(r);
  assert.match(t, /\*\*Goblin Boss 1\*\* — monstre · B2 · taille S · relié au combat/);
  assert.match(t, /\*\*Tobin\*\* — personnage · A1 · déplacé par julien/);
  assert.match(t, /\*\*Fosse\*\* — piège · C3 · caché aux joueurs/);
  assert.match(t, /\*\*Ours\*\* — monstre · E2 · taille L/);
  const seen = textOf(await okCall('julien', 'get_map', { map_id: map.id }));
  assert.match(seen, /## Jetons \(3\)/);
  assert.ok(!seen.includes('Fosse'));
  assert.ok(!textOf(await okCall('noah', 'get_map', { map_id: map.id, as_players: true })).includes('Fosse'), 'vue des joueurs : sans les cachés');
  await errCall('julien', 'place_on_board', { map_id: map.id, move: [{ piece: 'Tobin', cell: 'A2' }] }, /ton propre jeton/);
  // une case fausse : rien n'est écrit, pas même l'ajout valide
  await errCall('noah', 'place_on_board', { map_id: map.id, add: [{ name: 'Torche', kind: 'object', cell: 'B1' }], move: [{ piece: 'Ours', cell: 'Z9' }] }, /Case inconnue « Z9 » \(de A1 à F4\)/);
  assert.equal((await P.gm.get(`${E()}/${map.id}/board`)).body.board.tokens.length, 4);
  const moved = textOf(await okCall('noah', 'place_on_board', { map_id: map.id, move: [{ piece: 'Ours', cell: 'D3' }], reveal: ['Fosse'] }));
  assert.match(moved, /\*\*Ours\*\* — monstre · D3/);
  assert.match(textOf(await okCall('julien', 'get_map', { map_id: map.id })), /\*\*Fosse\*\* — piège · C3/);
  await okCall('noah', 'place_on_board', { map_id: map.id, remove: ['Fosse', 'Ours'] });
  assert.equal((await P.gm.get(`${E()}/${map.id}/board`)).body.board.tokens.length, 2);
  await errCall('invite', 'place_on_board', { map_id: map.id, move: [{ piece: 'Tobin', cell: 'A2' }] });
});

test('demandes de jet : le MJ demande, le joueur répond avec roll_dice (jet calculé par le serveur), le MJ lit et clôt', async () => {
  await errCall('julien', 'request_roll', { check: 'skill', check_id: 'perception' }, /Réservé au MJ/);
  await errCall('noah', 'request_roll', { check: 'skill', check_id: 'cuisine' }, /Compétence inconnue/);
  const q = await okCall('noah', 'request_roll', { check: 'skill', check_id: 'Perception', characters: ['Tobin'], dc: 12, show_dc: true, mode: 'adv' });
  const id = q.structuredContent.request.id;
  assert.match(textOf(q), /\*\*Perception\*\* — demandé à Tobin/);
  assert.match(textOf(q), /DD 12 \(montré\) · Advantage \(Avantage\) · public/);
  const mine = textOf(await okCall('julien', 'list_roll_requests', {}));
  assert.match(mine, new RegExp(`roll_dice \`\\{"character_id":"${tobin}","request_id":"${id}"\\}\``));
  assert.ok(!textOf(await okCall('remy', 'list_roll_requests', {})).includes(id), 'pas visé : rien');
  const ans = await okCall('julien', 'roll_dice', { character_id: tobin, request_id: id, expr: '1d20+30' });
  assert.ok(!/\+30/.test(ans.structuredContent.roll.expr), 'l’expression du client est ignorée');
  assert.match(textOf(ans), / — (réussi|raté) \(Groupe|groupe/i);
  await errCall('julien', 'roll_dice', { character_id: tobin, request_id: id }, /déjà répondu/);
  const gm = textOf(await okCall('noah', 'list_roll_requests', {}));
  assert.match(gm, /- Tobin : \d+ \(d20 \d+\) — (réussi|raté)/);
  await errCall('julien', 'close_roll_request', { request_id: id }, /Réservé au MJ/);
  assert.match(textOf(await okCall('noah', 'close_roll_request', { request_id: id })), /demande close \(1\/1/);
  // demande secrète : la réponse part « au MJ »
  const sec = (await okCall('noah', 'request_roll', { check: 'save', check_id: 'dex', characters: [mass], secret: true })).structuredContent.request.id;
  const r2 = await okCall('remy', 'roll_dice', { character_id: mass, request_id: sec });
  assert.equal(r2.structuredContent.roll.visibility, 'gm');
});

test('jets enregistrés : roll_dice saved résout les références de la fiche au moment du jet', async () => {
  await okCall('julien', 'character_action', { character_id: tobin, action: 'rollSave', args: { name: 'Attaque sournoise', expr: '((@roublard+1)/2)d6', kind: 'damage' } });
  await okCall('julien', 'character_action', { character_id: tobin, action: 'rollSave', args: { name: 'Discrétion maison', expr: '1d20+@dex+@maitrise', kind: 'check' } });
  const sneak = await okCall('julien', 'roll_dice', { character_id: tobin, saved: 'attaque sournoise' });
  assert.equal(sneak.structuredContent.roll.expr, '2d6');
  const st = await okCall('julien', 'roll_dice', { character_id: tobin, saved: 'Discrétion maison' });
  assert.equal(st.structuredContent.roll.expr, '1d20+5');
  await errCall('julien', 'roll_dice', { character_id: tobin, saved: 'Inconnu' }, /Aucun jet enregistré « Inconnu »/);
  await errCall('remy', 'roll_dice', { character_id: tobin, saved: 'Attaque sournoise' });
  await errCall('julien', 'roll_dice', { saved: 'Attaque sournoise' }, /character_id/);
});

test('compte anglais : résultats des nouveaux outils en anglais', async () => {
  await P.remy.patch('/api/me', { lang: 'en' });
  const { tokens } = await connectAs(srv, 'remy');
  const en = await mcpClient(srv.base, tokens.access_token);
  try {
    const call2 = async (name, args = {}) => { const r = await en.callTool({ name, arguments: args }); assert.ok(!r.isError, `${name} : ${textOf(r)}`); return textOf(r); };
    const shops = await call2('list_shops');
    assert.match(shops, /^# Shops \(\d+\)/);
    const id = /id `([^`]+)`/.exec(shops)[1];
    const detail = await call2('list_shops', { shop_id: id });
    assert.match(detail, /Potion of Healing\*\* — 50 gp · 1 in stock · Common/);
    const tables = await call2('list_tables');
    assert.match(tables, /^# Random tables/);
    for (const txt of [shops, detail, tables, await call2('list_roll_requests')]) {
      const leaks = frenchLeaks(txt.replace(/<member_content[\s\S]*?<\/member_content>/g, ''), ['Bazar de Mirabelle', 'Butin des gobelins', 'Bibelots']);
      assert.deepEqual(leaks, [], leaks.join(' | '));
    }
  } finally {
    await en.close();
    await P.remy.patch('/api/me', { lang: 'fr' });
  }
});
