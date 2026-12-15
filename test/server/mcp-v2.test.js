// Connecteur Claude 2.0 (chantier J) : nouveaux outils (sorts, objets v2, bonus, réserves, aptitudes, XP, registres,
// cartes, rapport d'expédition), propositions du moteur, statistiques SRD selon le réglage du MJ, modèles.
// Permissions et fuites pour chaque outil : joueur, autre joueur, MJ, invité, non-membre ; carte non révélée, privé,
// « au MJ », bonus du MJ. Tout passe par le vrai flux OAuth et le client MCP officiel.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks, PASSWORD } from './mcp-helpers.js';
import { rleEncode } from '../../shared/mapdata.js';
import * as R from '../../shared/rules/index.js';

let srv, P, M, data;
const E = (cid) => `/api/campaigns/${cid}/entries`;
const CH = (cid) => `/api/campaigns/${cid}/characters`;

/** Clerc orc niveau 3 (Sagesse 16) : sorts de clerc, Adrenaline Rush, Relentless Endurance. */
const ilseSheet = () => R.newSheet({ name: 'Ilse', species: 'orc', classes: [{ id: 'cleric', level: 3 }], abilities: { str: 12, dex: 14, con: 14, int: 10, wis: 16, cha: 10 } });
/** Guerrier humain niveau 2. */
const brannSheet = () => R.newSheet({ name: 'Brann', species: 'human', classes: [{ id: 'fighter', level: 2 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });

before(async () => {
  srv = await startServer();
  P = await party(srv);
  await srv.userClient('dehors');
  const { julien, remy, gm, cid } = P;
  data = {
    // fiche d'Ilse : le groupe ne voit que l'état ; le MJ voit tout
    ilse: (await julien.post(CH(cid), { name: 'Ilse', shareGroup: 'status', shareGm: 'full', sheet: ilseSheet() })).body,
    // fiche de Brann : le MJ ne voit que l'état
    brann: (await remy.post(CH(cid), { name: 'Brann', shareGroup: 'status', shareGm: 'status', sheet: brannSheet() })).body,
  };
  data.other = (await gm.post('/api/campaigns', { name: 'Autre table' })).body;
  data.foreign = (await gm.post(CH(data.other.id), { name: 'Étranger', sheet: brannSheet() })).body;
  M = {};
  for (const u of ['julien', 'remy', 'noah', 'invite', 'dehors']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
    M[u].tokens = tokens;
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
const sheetOf = async (client, cid, id) => (await client.get(`${CH(cid)}/${id}`)).body.sheet;

const V2_TOOLS = ['list_spells', 'prepare_spell', 'cast_spell', 'add_item', 'equip_item', 'item_charges', 'get_bonuses', 'gm_bonus', 'update_stock',
  'list_features', 'use_feature', 'get_xp', 'award_xp', 'list_registers', 'add_register_entry', 'get_map'];

test('2.0 : nouveaux outils listés avec titre, description et annotations en français ; aucun outil d’écran de table', async () => {
  const { tools } = await M.julien.listTools();
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const n of V2_TOOLS) {
    assert.ok(by[n], `outil ${n}`);
    assert.ok(by[n].title && by[n].description.length > 60, n);
    assert.equal(by[n].annotations.openWorldHint, false, n);
  }
  for (const n of ['list_spells', 'get_bonuses', 'list_features', 'get_xp', 'list_registers', 'get_map']) assert.equal(by[n].annotations.readOnlyHint, true, n);
  // 4.3 : expedition_report_context est regroupé dans session_recap_context (argument expedition_id)
  assert.ok(!by.expedition_report_context);
  assert.match(by.session_recap_context.description, /expedition_id/);
  assert.ok(by.session_recap_context.inputSchema.properties.expedition_id);
  for (const n of ['prepare_spell', 'cast_spell', 'add_item', 'equip_item', 'item_charges', 'gm_bonus', 'update_stock', 'use_feature', 'award_xp', 'add_register_entry']) assert.equal(by[n].annotations.readOnlyHint, false, n);
  assert.equal(by.list_spells.title, 'Sorts d’un personnage');
  assert.match(by.use_feature.description, /proposition/);
  assert.match(by.gm_bonus.description, /Réservé au MJ/);
  assert.ok(!tools.some((t) => /display|tv|ecran|token/i.test(t.name)), 'aucun outil ne touche aux jetons d’affichage');
  assert.match(M.julien.getInstructions(), /propositions/);
  // aucune marque dans les descriptions
  for (const t of tools) assert.ok(!/D&D|Dungeons/i.test(`${t.title} ${t.description}`), t.name);
});

test('sorts : lister, préparer depuis le SRD, lancer (emplacement, concentration) ; droits du joueur seulement', async () => {
  const id = data.ilse.id;
  const l0 = await okCall('julien', 'list_spells', { character_id: id });
  assert.match(textOf(l0), /Cleric \(Clerc\) niveau 3/);
  assert.match(textOf(l0), /DD des sorts 13 · attaque des sorts \+5/);
  assert.match(textOf(l0), /Sorts mineurs 0\/3 · sorts préparés 0\/6/);
  // préparer un sort pas encore sur la fiche : pris dans le SRD (liste de clerc)
  const p = await okCall('julien', 'prepare_spell', { character_id: id, spell: 'Bénédiction' });
  assert.match(textOf(p), /Bless|Bénédiction/);
  await errCall('julien', 'prepare_spell', { character_id: id, spell: 'fireball' }, /liste de sorts/);
  await errCall('julien', 'prepare_spell', { character_id: id, spell: 'sort-qui-n-existe-pas' }, /introuvable/);
  const l1 = await okCall('julien', 'list_spells', { character_id: id, class_list: true, level: 1 });
  const t1 = textOf(l1);
  assert.match(t1, /\*\*Bless \(Bénédiction\)\*\* — id `bless` · Cleric \(Clerc\) · préparé · concentration — lancer : emplacements 1, 2/);
  assert.match(t1, /Liste de classe du SRD/);
  assert.match(t1, /Cure Wounds/);
  assert.match(t1, /Bless \(Bénédiction\)\*\* — niveau 1 · id `bless` · concentration · déjà sur la fiche/);
  assert.ok(l1.structuredContent.classList.every((x) => x.level === 1));
  // lancer : emplacement de niveau 1 dépensé, concentration démarrée
  const c = await okCall('julien', 'cast_spell', { character_id: id, spell: 'bless' });
  assert.match(textOf(c), /Bless|Bénédiction/);
  const s = await sheetOf(P.julien, P.cid, id);
  assert.equal(s.slots['1'].used, 1);
  assert.match(s.concentration.spell, /Bless/);
  assert.match(textOf(await okCall('julien', 'list_spells', { character_id: id })), /Concentration : Bless \(Bénédiction\)/);
  // non préparé → refusé par le moteur ; sort absent → pas de lancement « gratuit » inventé
  await okCall('julien', 'prepare_spell', { character_id: id, spell: 'bless', prepared: false });
  await errCall('julien', 'cast_spell', { character_id: id, spell: 'bless' }, /prépar/);
  await errCall('julien', 'cast_spell', { character_id: id, spell: 'cure wounds' }, /introuvable sur la fiche/);
  await okCall('julien', 'prepare_spell', { character_id: id, spell: 'bless' });
  // droits : un autre joueur ne lit ni n'écrit ; le MJ (partage complet) lit mais ne lance pas ; l'invité ne lit pas
  await errCall('remy', 'list_spells', { character_id: id }, /pas partagée/);
  await errCall('remy', 'prepare_spell', { character_id: id, spell: 'guidance' }, /forbidden/);
  await errCall('remy', 'cast_spell', { character_id: id, spell: 'bless' }, /forbidden/);
  assert.match(textOf(await okCall('noah', 'list_spells', { character_id: id })), /Bless/);
  await errCall('noah', 'cast_spell', { character_id: id, spell: 'bless' }, /Seul le joueur/);
  await errCall('noah', 'prepare_spell', { character_id: id, spell: 'guidance' }, /Seul le joueur/);
  await errCall('invite', 'list_spells', { character_id: id }, /pas partagée/);
  await errCall('dehors', 'list_spells', { character_id: id }, /introuvable/);
  await errCall('julien', 'list_spells', { character_id: data.foreign.id }, /introuvable/);
  // un non-lanceur
  assert.match(textOf(await okCall('remy', 'list_spells', { character_id: data.brann.id })), /ne lance pas de sorts/);
});

test('objets v2 : objet personnalisé complet, équiper, harmoniser, charges ; objet maison lisible seulement', async () => {
  const id = data.ilse.id;
  const { gm, cid } = P;
  const a = await okCall('julien', 'add_item', {
    character_id: id, name: 'Lame d’ombre', category: 'weapon', description: 'Forgée dans la *nuit*.', weight: 3, rarity: 'rare', attunement: true,
    charges: { max: 3, reset: 'long' }, weapon: { die: '1d8', damage_type: 'Slashing', properties: ['finesse'], category: 'martial', kind: 'melee', magic: 1 },
    bonuses: [{ target: 'ac', value: 1 }],
  });
  assert.match(textOf(a), /Lame d’ombre/);
  let s = await sheetOf(P.julien, cid, id);
  const it = s.inventory.find((x) => x.name === 'Lame d’ombre');
  assert.equal(it.weight, 3); assert.equal(it.rarity, 'rare'); assert.equal(it.attunement, true);
  assert.deepEqual(it.charges, { value: 3, max: 3, reset: 'long' });
  assert.equal(it.weapon.die, '1d8'); assert.equal(it.weapon.magic, 1); assert.ok(it.weapon.props.includes('finesse'));
  assert.ok(s.bonuses.some((b) => b.itemId === it.id && b.target === 'ac' && b.source === 'item'));
  // équiper puis s'harmoniser en un appel ; charges
  const eq = await okCall('julien', 'equip_item', { character_id: id, item: 'lame d’ombre', equipped: true, attuned: true });
  assert.match(textOf(eq), /Équipé/); assert.match(textOf(eq), /Harmonisation/);
  s = await sheetOf(P.julien, cid, id);
  assert.equal(s.inventory.find((x) => x.id === it.id).equipped, true);
  assert.ok(s.attuned.includes(it.id));
  assert.match(textOf(await okCall('julien', 'item_charges', { character_id: id, item: it.id, op: 'use', n: 2 })), /3 → 1/);
  await errCall('julien', 'item_charges', { character_id: id, item: it.id, op: 'use', n: 5 }, /ne reste que 1/);
  assert.match(textOf(await okCall('julien', 'item_charges', { character_id: id, item: it.id, op: 'reset' })), /1 → 3/);
  await errCall('julien', 'equip_item', { character_id: id, item: 'chaussette introuvable' }, /Aucun objet/);
  // objet maison de la campagne : lisible → repris ; caché (MJ) → introuvable, sans rien révéler
  const secret = (await gm.post(E(cid), { type: 'item', title: 'Couronne du roi-liche', body: 'Maudite.', visibility: 'gm', data: { rarity: 'legendary' } })).body;
  const house = (await gm.post(E(cid), { type: 'item', title: 'Bâton des Marches', body: 'Bâton du guide.', visibility: 'group', data: { rarity: 'uncommon', attunement: true, charges: { max: 2, reset: 'long' } } })).body;
  const r1 = await errCall('julien', 'add_item', { character_id: id, entry_id: secret.id }, /introuvable/);
  assert.ok(!textOf(r1).includes('Couronne'));
  await errCall('julien', 'add_item', { character_id: id, entry_id: 'zzzzzzzzzzzz' }, /introuvable/);
  await okCall('julien', 'add_item', { character_id: id, entry_id: house.id });
  s = await sheetOf(P.julien, cid, id);
  const staff = s.inventory.find((x) => x.name === 'Bâton des Marches');
  assert.equal(staff.entryId, house.id); assert.equal(staff.rarity, 'uncommon'); assert.equal(staff.charges.max, 2);
  // droits
  await errCall('remy', 'add_item', { character_id: id, name: 'Pierre' }, /forbidden/);
  await errCall('noah', 'equip_item', { character_id: id, item: it.id }, /Seul le joueur/);
  await errCall('invite', 'item_charges', { character_id: id, item: it.id }, /forbidden/);
  await errCall('julien', 'add_item', { character_id: id }, /nom/);
});

test('bonus : lecture avec détail des calculs ; bonus du MJ par le MJ seulement, jamais retirés par le joueur', async () => {
  const id = data.ilse.id;
  const { cid } = P;
  const add = await okCall('noah', 'gm_bonus', { character_id: id, op: 'add', target: 'speed', value: 10, label: 'Bénédiction des Marches' });
  const bid = add.structuredContent.bonus.id;
  assert.match(textOf(add), /Bonus du MJ accordé à Ilse/);
  const g = textOf(await okCall('julien', 'get_bonuses', { character_id: id }));
  // compte français : les vitesses en mètres, comme sa fiche dans l'appli (QA MJ-24)
  assert.match(g, /Speed \(Vitesse\) \+3 m — « Bénédiction des Marches » — MJ \(Noah, \d{4}-\d\d-\d\d \d\d:\d\d UTC\) — actif — id `/);
  assert.match(g, /Vitesse : 9 \(Orc\) \+ 3 \(Bénédiction des Marches\) = 12 m/);
  assert.match(g, /CA : /);
  // le joueur ne retire ni ne modifie un bonus du MJ, ni par gm_bonus, ni par character_action
  await errCall('julien', 'gm_bonus', { character_id: id, op: 'remove', bonus_id: bid }, /Réservé au MJ/);
  await errCall('julien', 'character_action', { character_id: id, action: 'bonus', args: { op: 'remove', id: bid } }, /Seul le MJ/);
  await errCall('julien', 'character_action', { character_id: id, action: 'bonus', args: { target: 'ac', value: 5, source: 'gm' } }, /Seul le MJ/);
  assert.ok((await sheetOf(P.julien, cid, id)).bonuses.some((b) => b.id === bid));
  // autre joueur : rien ; invité : rien
  await errCall('remy', 'get_bonuses', { character_id: id }, /pas partagée/);
  await errCall('remy', 'gm_bonus', { character_id: id, op: 'add', target: 'ac', value: 1 }, /Réservé au MJ/);
  await errCall('invite', 'gm_bonus', { character_id: id, op: 'add', target: 'ac', value: 1 }, /Réservé au MJ/);
  await errCall('invite', 'get_bonuses', { character_id: id }, /pas partagée/);
  // MJ sur une fiche partagée en « état » seulement : ses bonus du MJ, rien d'autre
  const b2 = await okCall('noah', 'gm_bonus', { character_id: data.brann.id, op: 'add', target: 'ac', value: 1, note: 'Bouclier de la garde' });
  const gb = await okCall('noah', 'get_bonuses', { character_id: data.brann.id });
  assert.match(textOf(gb), /seuls tes bonus du MJ/);
  assert.ok(!/Détail des calculs/.test(textOf(gb)));
  assert.equal(gb.structuredContent.full, false);
  assert.equal(gb.structuredContent.gmBonuses.length, 1);
  await errCall('noah', 'gm_bonus', { character_id: data.brann.id, op: 'add', target: 'voler', value: 1 }, /Cible de bonus inconnue/);
  // personnage d'une autre campagne du même MJ, campagne précisée : introuvable
  await errCall('noah', 'gm_bonus', { character_id: data.foreign.id, campaign: P.cid, op: 'add', target: 'ac', value: 1 }, /introuvable/);
  await errCall('julien', 'get_bonuses', { character_id: data.foreign.id }, /introuvable/);
  assert.match(textOf(await okCall('noah', 'gm_bonus', { character_id: data.brann.id, op: 'remove', bonus_id: b2.structuredContent.bonus.id })), /retiré/);
  await okCall('noah', 'gm_bonus', { character_id: id, op: 'remove', bonus_id: bid });
});

test('réserves : ajouter, retirer, jamais sous 0 ; le joueur seul', async () => {
  const id = data.ilse.id;
  await okCall('julien', 'character_action', { character_id: id, action: 'setResource', args: { id: 'pain', name: 'Pain', kind: 'stock', value: 2, max: 6 } });
  assert.match(textOf(await okCall('julien', 'update_stock', { character_id: id, stock: 'pain', delta: 3 })), /2 → 5\/6/);
  assert.match(textOf(await okCall('julien', 'update_stock', { character_id: id, stock: 'Pain', set: 9 })), /5 → 9\/6/);
  await errCall('julien', 'update_stock', { character_id: id, stock: 'pain', delta: -20 }, /ne reste que 9/);
  await errCall('julien', 'update_stock', { character_id: id, stock: 'pain' }, /delta ou set/);
  await errCall('remy', 'update_stock', { character_id: id, stock: 'pain', delta: -1 }, /forbidden/);
  await errCall('noah', 'update_stock', { character_id: id, stock: 'pain', delta: -1 }, /Seul le joueur/);
  await errCall('invite', 'update_stock', { character_id: id, stock: 'pain', delta: -1 }, /forbidden/);
  assert.equal((await sheetOf(P.julien, P.cid, id)).resources.pain.value, 9);
});

test('aptitudes : liste, utilisation, et propositions du moteur jamais appliquées sans le joueur', async () => {
  const id = data.ilse.id;
  const { cid } = P;
  const l = await okCall('julien', 'list_features', { character_id: id });
  const lt = textOf(l);
  assert.match(lt, /Adrenaline Rush \(Poussée d’adrénaline\)\*\* — id `adrenaline-rush` · action bonus/);
  assert.match(lt, /Relentless Endurance \(Acharnement\)\*\* — id `relentless-endurance` .*proposée quand tu tombes à 0 PV/);
  const u = await okCall('julien', 'use_feature', { character_id: id, feature: 'adrenaline-rush' });
  assert.match(textOf(u), /Adrenaline Rush/);
  assert.equal((await sheetOf(P.julien, cid, id)).hp.temp, 2);
  // tomber à 0 PV (sans dégâts massifs) : le moteur PROPOSE Acharnement, sans l'appliquer
  const hp0 = (await sheetOf(P.julien, cid, id)).hp;
  const dmg = await okCall('julien', 'character_action', { character_id: id, action: 'damage', args: { amount: hp0.current + hp0.temp + 1 } });
  const dt = textOf(dmg);
  assert.match(dt, /## Propositions du moteur \(rien n’est appliqué\)/);
  assert.match(dt, /Relentless Endurance \(Acharnement\) : rester à 1 PV/);
  assert.match(dt, /"action":"feature","args":\{"id":"relentless-endurance"\}/);
  assert.match(dt, /demande d’abord au joueur/);
  const offer = dmg.structuredContent.result.offers[0];
  assert.deepEqual({ action: offer.action, args: offer.args }, { action: 'feature', args: { id: 'relentless-endurance' } });
  let s = await sheetOf(P.julien, cid, id);
  assert.equal(s.hp.current, 0, 'la proposition n’est pas appliquée');
  assert.equal(s.resources['relentless-endurance'].used, 0);
  // le joueur accepte : Claude applique la proposition telle quelle
  await okCall('julien', 'character_action', { character_id: id, action: offer.action, args: offer.args });
  s = await sheetOf(P.julien, cid, id);
  assert.equal(s.hp.current, 1);
  await errCall('julien', 'use_feature', { character_id: id, feature: 'relentless-endurance' });
  await okCall('julien', 'character_action', { character_id: id, action: 'longRest', args: {} });
  // dés physiques : Divine Spark avec la valeur donnée
  const sp = await okCall('julien', 'use_feature', { character_id: id, feature: 'divine-spark', dice: [6], mode: 'harm' });
  assert.match(textOf(sp), /9 dégâts|9 Necrotic|\b9\b/);
  await errCall('julien', 'use_feature', { character_id: id, feature: 'rage' }, /n’a pas cette aptitude/);
  // droits
  await errCall('remy', 'list_features', { character_id: id }, /pas partagée/);
  await errCall('remy', 'use_feature', { character_id: id, feature: 'adrenaline-rush' }, /forbidden/);
  await errCall('noah', 'use_feature', { character_id: id, feature: 'adrenaline-rush' }, /Seul le joueur/);
  await errCall('invite', 'use_feature', { character_id: id, feature: 'adrenaline-rush' }, /forbidden/);
  assert.match(textOf(await okCall('noah', 'list_features', { character_id: id })), /Adrenaline Rush/);
});

test('XP : lecture, attribution par le MJ seulement, notification, rien d’écrit si un personnage est étranger', async () => {
  const { cid, julien } = P;
  const ilse = data.ilse.id, brann = data.brann.id;
  await errCall('julien', 'award_xp', { character_ids: [ilse], amount: 300 }, /Réservé au MJ/);
  await errCall('remy', 'award_xp', { character_ids: [ilse], amount: 300 }, /Réservé au MJ/);
  await errCall('invite', 'award_xp', { character_ids: [ilse], amount: 300 }, /Réservé au MJ/);
  // un personnage d'une autre campagne : refus, et personne ne reçoit rien
  await errCall('noah', 'award_xp', { character_ids: [ilse, data.foreign.id], amount: 300 }, /introuvable/);
  assert.equal((await sheetOf(julien, cid, ilse)).xp || 0, 0);
  const a = await okCall('noah', 'award_xp', { character_ids: [ilse, brann], amount: 300, reason: 'Embuscade gobeline' });
  const at = textOf(a);
  assert.match(at, /XP accordée : 300 à chacun des 2 personnages \(Embuscade gobeline\)/);
  assert.match(at, /\*\*Ilse\*\* \+300 XP → 1\u202f200 XP/, 'fiche partagée en entier avec le MJ : total montré (niveau 3 : part du seuil de 900 XP)');
  assert.match(at, /\*\*Brann\*\* \+300 XP$/m, 'fiche partagée en « état » : pas de total');
  assert.equal(a.structuredContent.items.find((x) => x.characterId === brann).xp, undefined);
  const s = await sheetOf(julien, cid, ilse);
  assert.equal(s.xp, 1200);
  assert.equal(s.xpLog.at(-1).by, 'Noah');
  // le joueur lit son XP ; la ligne est dans l'historique de sa fiche ; il est prévenu
  const x = textOf(await okCall('julien', 'get_xp', { character_id: ilse }));
  // nombres comme dans l'appli (« 2 700 », espace fine insécable ; QA MJ-24)
  assert.match(x, /Total : 1\u202f200 XP · niveau 3 · niveau suivant à 2\u202f700 XP \(encore 1\u202f500\)/);
  assert.match(x, /\+300 XP — Embuscade gobeline — par Noah/);
  const hist = (await julien.get(`${CH(cid)}/${ilse}/history`)).body;
  assert.ok(JSON.stringify(hist).includes('XP +300'), JSON.stringify(hist));
  const notes = (await julien.get(`/api/notifications?campaign=${cid}`)).body.items;
  assert.ok(notes.some((n) => n.kind === 'xp_award' && n.payload.amount === 300), JSON.stringify(notes));
  // réglage de campagne « jalons » (chantier H) : signalé
  await P.gm.patch(`/api/campaigns/${cid}`, { settings: { progression: 'milestones' } });
  assert.match(textOf(await okCall('julien', 'get_xp', { character_id: ilse })), /progresse aux jalons/);
  await P.gm.patch(`/api/campaigns/${cid}`, { settings: { progression: 'xp' } });
  // lecture : pas pour un autre joueur ni l'invité ; le MJ sans partage complet non plus
  await errCall('remy', 'get_xp', { character_id: ilse }, /pas partagée/);
  await errCall('invite', 'get_xp', { character_id: ilse }, /pas partagée/);
  await errCall('noah', 'get_xp', { character_id: brann }, /pas partagée/);
  assert.match(textOf(await okCall('remy', 'get_xp', { character_id: brann })), /300 XP/);
  await errCall('noah', 'award_xp', { character_ids: [ilse], amount: 0 });
});

test('registres : lire, ajouter une entrée typée ; la réserve liée est seulement proposée ; registres des autres protégés', async () => {
  const { julien, cid } = P;
  const ilse = data.ilse.id;
  const schema = [{ key: 'adresse', type: 'text', main: true }, { key: 'note', type: 'rating', max: 5, half: true }, { key: 'nb', type: 'qty' },
    { key: 'prix', type: 'money' }, { key: 'obtenu', type: 'choice', options: ['achat', 'repas', 'offert'] }, { key: 'date', type: 'date' }];
  const col = (await julien.post(E(cid), { type: 'collection', title: 'Carnet des boulangeries', visibility: 'private', data: { template: 'boulangeries', schema, fields: schema.map((f) => f.key), stock: { characterId: ilse, resource: 'pain', field: 'nb', sign: 1 } } })).body;
  const painBefore = (await sheetOf(julien, cid, ilse)).resources.pain.value;
  // un champ inconnu : refusé, rien n'est créé, l'erreur liste les champs (QA MJ-24)
  await errCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'Rue du Four', parfum: 'vanille' } }, /Champs inconnus dans ce registre : parfum\. Rien n’a été ajouté\. Champs du registre : adresse \(text\), note \(rating\)/);
  const add = await okCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'Rue du Four', note: 4.5, nb: 2, prix: '1 po 5 pa', obtenu: 'Achat', date: '2026-12-01' } });
  const at = textOf(add);
  assert.match(at, /Ajouté au registre « Carnet des boulangeries » : « Rue du Four » \(n° 1, privée\)/);
  assert.match(at, /## Proposition \(rien n’est appliqué\)/);
  assert.match(at, /update_stock/);
  assert.deepEqual(add.structuredContent.offers[0].args, { id: 'pain', delta: 2 });
  assert.equal(add.structuredContent.entry.data.prix, 150);
  assert.equal(add.structuredContent.entry.data.obtenu, 'achat');
  assert.equal((await sheetOf(julien, cid, ilse)).resources.pain.value, painBefore, 'la réserve n’est pas touchée sans accord');
  await errCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'X', note: 7 } }, /note de 0 à 5/);
  await errCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'X', prix: 'beaucoup' } }, /montant illisible/);
  await errCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'X', obtenu: 'volé' } }, /achat, repas, offert/);
  const l = textOf(await okCall('julien', 'list_registers', {}));
  assert.match(l, /Carnet des boulangeries\*\* — à toi · privée · 1 entrée/);
  const g = textOf(await okCall('julien', 'list_registers', { register_id: col.id }));
  assert.match(g, /Rue du Four\*\* \(n° 1\) — note : 4\.5\/5 · nb : 2 · prix : 1 po 5 pa · obtenu : achat · date : 2026-12-01/);
  assert.match(g, /`note` \(note 0-5, demi-points\)/);
  // les autres : rien tant que c'est privé ; publié, ils lisent mais n'ajoutent rien
  for (const who of ['remy', 'noah', 'invite']) {
    assert.ok(!textOf(await okCall(who, 'list_registers', {})).includes('Carnet des boulangeries'), who);
    await errCall(who, 'list_registers', { register_id: col.id }, /introuvable/);
    await errCall(who, 'add_register_entry', { register_id: col.id, values: { adresse: 'Intrus' } }, /introuvable/);
  }
  await okCall('julien', 'publish_entry', { id: col.id, visibility: 'group' });
  assert.match(textOf(await okCall('remy', 'list_registers', { register_id: col.id })), /Carnet des boulangeries/);
  await errCall('remy', 'add_register_entry', { register_id: col.id, values: { adresse: 'Intrus' } }, /tes propres registres/);
  await errCall('invite', 'add_register_entry', { register_id: col.id, values: { adresse: 'Intrus' } }, /tes propres registres/);
  // une entrée privée d'un registre publié reste invisible aux autres
  await okCall('julien', 'add_register_entry', { register_id: col.id, values: { adresse: 'Boulangerie secrète' }, visibility: 'private' });
  assert.ok(!textOf(await okCall('remy', 'list_registers', { register_id: col.id })).includes('Boulangerie secrète'));
  assert.match(textOf(await okCall('julien', 'list_registers', { register_id: col.id })), /Boulangerie secrète/);
  const note = (await julien.post(E(cid), { type: 'note', title: 'Pas un registre' })).body;
  await errCall('julien', 'add_register_entry', { register_id: note.id, values: { a: 1 } }, /pas un registre/);
});

test('cartes : brouillard appliqué par le serveur (joueur, invité), tout pour le MJ, vue des joueurs pour le MJ', async () => {
  const { gm, julien, cid } = P;
  const cell = 32;
  // 4 × 3 cases ; révélées : 1, 2 et 5
  const cells = '#..#' + '#.~#' + '####';
  const rev = 'hrrhhrhhhhhh';
  const at = (i) => ({ x: ((i % 4) + 0.5) * cell, y: (Math.floor(i / 4) + 0.5) * cell });
  const mapData = {
    width: 128, height: 96,
    grid: { kind: 'square', cols: 4, rows: 3, cell, ox: 0, oy: 0, cells: rleEncode(cells) },
    fog: { on: true, rev: rleEncode(rev) },
    labels: [{ id: 'l1', ...at(1), text: 'Entrée', size: 1 }, { id: 'l2', ...at(10), text: 'Salle du trône', size: 2 }, { id: 'l3', ...at(2), text: 'Piège à fosse', size: 1, gm: true }],
    symbols: [{ id: 's1', i: 2, s: 'chest' }, { id: 's2', i: 1, s: 'trap', gm: true }, { id: 's3', i: 9, s: 'altar' }],
    rooms: [{ x: 1, y: 0, w: 2, h: 2 }], notes: { 5: 'Trésor sous la dalle' }, gen: { type: 'dungeon', seed: 'graine-secrete' },
  };
  const map = (await gm.post(E(cid), { type: 'map', title: 'Crypte de Valgris', visibility: 'group', data: mapData })).body;
  assert.ok(map.id, JSON.stringify(map));
  const npcGm = (await gm.post(E(cid), { type: 'npc', title: 'Liche cachée', visibility: 'gm' })).body;
  const npcPub = (await gm.post(E(cid), { type: 'npc', title: 'Gardien des tombes', visibility: 'group' })).body;
  await gm.post(E(cid), { type: 'pin', title: 'Escalier', parentId: map.id, visibility: 'group', data: { x: 0.3, y: 0.4, entryId: npcPub.id } });
  await gm.post(E(cid), { type: 'pin', title: 'Repère de la liche', parentId: map.id, visibility: 'group', data: { x: 0.8, y: 0.8, entryId: npcGm.id } });
  await gm.post(E(cid), { type: 'pin', title: 'Repère secret du MJ', parentId: map.id, visibility: 'gm', data: { x: 0.5, y: 0.5 } });
  const SECRETS = ['Trésor sous la dalle', 'Piège à fosse', 'Salle du trône', 'graine-secrete', 'Liche cachée', 'Repère secret du MJ', 'piège', 'autel', 'Salles (MJ)'];
  for (const who of ['julien', 'invite']) {
    const r = await okCall(who, 'get_map', { map_id: map.id });
    const txt = textOf(r);
    assert.match(txt, /Cases carrées 4 × 3 \(12\) · brouillard : 3 cases révélées sur 12 · 9 cases inconnues pour toi/);
    assert.match(txt, /Terrain révélé : sol 3/);
    assert.ok(!txt.includes('eau'), 'l’eau d’une case cachée n’est pas décrite');
    assert.match(txt, /« Entrée »/);
    assert.match(txt, /coffre C1/);
    assert.match(txt, /Escalier\*\* \(30 %, 40 %\) → Gardien des tombes/);
    assert.match(txt, /Repère de la liche\*\* \(80 %, 80 %\)$/m, 'repère lisible, entrée liée cachée');
    for (const sec of SECRETS) assert.ok(!txt.includes(sec), `${who} : fuite de « ${sec} »`);
    const st = JSON.stringify(r.structuredContent);
    for (const sec of SECRETS) assert.ok(!st.includes(sec), `${who} (structuré) : fuite de « ${sec} »`);
    assert.equal(r.structuredContent.map.revealed, 3);
    // l'entrée brute n'en dit pas plus (même service)
    const raw = JSON.stringify((await okCall(who, 'get_entry', { id: map.id })).structuredContent);
    for (const sec of ['Trésor sous la dalle', 'graine-secrete', 'Salle du trône']) assert.ok(!raw.includes(sec), `${who} get_entry : ${sec}`);
    const list = await okCall(who, 'get_map', {});
    assert.ok(list.structuredContent.items.some((x) => x.id === map.id && x.revealed === 3));
  }
  // le MJ voit tout (notes, étiquettes et symboles secrets) ; as_players donne la vue des joueurs
  const g = textOf(await okCall('noah', 'get_map', { map_id: map.id }));
  assert.match(g, /Trésor sous la dalle/); assert.match(g, /Piège à fosse.*MJ seulement/); assert.match(g, /Repère secret du MJ/); assert.match(g, /Liche cachée/);
  const gp = textOf(await okCall('noah', 'get_map', { map_id: map.id, as_players: true }));
  assert.match(gp, /vue des joueurs/);
  for (const sec of ['Trésor sous la dalle', 'Piège à fosse', 'Salle du trône']) assert.ok(!gp.includes(sec), `MJ en vue des joueurs : ${sec}`);
  // carte privée d'un joueur : introuvable pour les autres ; une entrée qui n'est pas une carte : refusée
  const priv = (await julien.post(E(cid), { type: 'map', title: 'Mon croquis', data: { grid: { kind: 'square', cols: 2, rows: 2, cell: 32, cells: rleEncode('....') } } })).body;
  await errCall('remy', 'get_map', { map_id: priv.id }, /introuvable/);
  await errCall('noah', 'get_map', { map_id: priv.id }, /introuvable/);
  await errCall('dehors', 'get_map', { map_id: map.id }, /introuvable/);
  await errCall('julien', 'get_map', { map_id: npcPub.id }, /pas une carte/);
});

test('cartes : plan du bâtiment (4.0) décrit au connecteur ; porte secrète et objet secret jamais chez un joueur', async () => {
  const { gm, cid } = P;
  const cols = 4, rows = 3;
  // bords verticaux en x = 2 : mur fin (ligne 0), porte secrète (ligne 1), porte (ligne 2)
  const ev = [...'_'.repeat(rows * (cols + 1))];
  ev[2] = 'w'; ev[(cols + 1) + 2] = 's'; ev[2 * (cols + 1) + 2] = 'd';
  const data = {
    width: 128, height: 96, grid: { kind: 'square', cols, rows, cell: 32, ox: 0, oy: 0, cells: rleEncode('.'.repeat(cols * rows)) },
    plan: { v: 1, eh: rleEncode('_'.repeat((rows + 1) * cols)), ev: rleEncode(ev.join('')), etage: { b: 'bgue', n: 1 },
      items: [{ id: 'i1', t: 'table', c: 0, r: 0 }, { id: 'i2', t: 'coffre', c: 3, r: 2, gm: true, nom: 'Magot du tenancier' }] },
  };
  const map = (await gm.post(E(cid), { type: 'map', title: 'Auberge du Gué', visibility: 'group', data })).body;
  assert.ok(map.id, JSON.stringify(map));
  const pj = await okCall('julien', 'get_map', { map_id: map.id });
  const txt = textOf(pj);
  assert.match(txt, /Plan du bâtiment : murs fins 2, portes 1, fenêtres 0 · étage 1/, 'porte secrète vue comme un mur');
  assert.match(txt, /Mobilier : Table A1$/m);
  for (const sec of ['Coffre', 'Magot du tenancier']) assert.ok(!JSON.stringify(pj).includes(sec), `fuite de « ${sec} »`);
  const mj = textOf(await okCall('noah', 'get_map', { map_id: map.id }));
  assert.match(mj, /murs fins 1, portes 2, fenêtres 0/);
  assert.match(mj, /Coffre « Magot du tenancier » D3 \(MJ seulement\)/);
  // une carte sans plan n'a pas de ligne de plan
  assert.ok(!textOf(await okCall('julien', 'get_map', {})).includes('Plan du bâtiment'));
});

test('statistiques SRD des monstres : réglage du MJ (jamais, après révélation, toujours), comme dans l’appli', async () => {
  const { gm, julien, cid } = P;
  const setMode = (m) => gm.patch(`/api/campaigns/${cid}`, { settings: { srdStats: m } });
  // 4.0 (srd-francais) : un compte en français lit le texte officiel français (Cimeterre) ; aucun des deux ne doit fuir
  const STATS = /Scimitar|Cimeterre|\bCA 15\b|\bPV 7\b|FP 1\/4/;
  await setMode('never');
  const hid = await okCall('julien', 'srd_get', { kind: 'monstre', id: 'goblin-warrior' });
  assert.match(textOf(hid), /Statistiques cachées : le MJ a choisi de ne jamais/);
  assert.ok(!STATS.test(textOf(hid)), textOf(hid));
  assert.equal(hid.structuredContent.statsHidden, true);
  assert.ok(!/Scimitar|Cimeterre/.test(JSON.stringify(hid.structuredContent)));
  const lk = await okCall('julien', 'srd_lookup', { q: 'goblin', kind: 'monster' });
  assert.ok(!/FP \d/.test(textOf(lk)), textOf(lk));
  assert.ok(lk.structuredContent.items.every((h) => !/FP/.test(h.sub)));
  const se = await okCall('julien', 'search', { q: 'goblin' });
  assert.ok(se.structuredContent.srd.filter((h) => h.kind === 'monstre').every((h) => !/FP/.test(h.sub)));
  assert.match(textOf(await okCall('invite', 'srd_get', { kind: 'monster', id: 'goblin-warrior' })), /Statistiques cachées/);
  // le MJ voit toujours tout
  assert.match(textOf(await okCall('noah', 'srd_get', { kind: 'monstre', id: 'goblin-warrior' })), /Cimeterre/);
  // après révélation : fiche de créature publiée par le MJ → visible ; fiche privée d'un joueur → non
  await setMode('revealed');
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'goblin-warrior' })), /pas encore révélées/);
  await julien.post(E(cid), { type: 'creature', title: 'Mon gobelin', data: { srd: { kind: 'monstre', id: 'goblin-warrior' } } });
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'goblin-warrior' })), /pas encore révélées/);
  await gm.post(E(cid), { type: 'creature', title: 'Gobelins du bois', visibility: 'group', data: { srd: { kind: 'monstre', id: 'goblin-warrior' } } });
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'goblin-warrior' })), /Cimeterre/);
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'aboleth' })), /pas encore révélées/);
  // une fiche « MJ » (non publiée) ne révèle rien aux joueurs
  await gm.post(E(cid), { type: 'creature', title: 'Aboleth du lac', visibility: 'gm', data: { srd: { kind: 'monstre', id: 'aboleth' } } });
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'aboleth' })), /pas encore révélées/);
  await setMode('always');
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'monstre', id: 'aboleth' })), /## Actions/);
  // les autres fiches du SRD ne sont jamais touchées
  assert.match(textOf(await okCall('julien', 'srd_get', { kind: 'sort', id: 'bless' })), /1d4/);
  await setMode('revealed');
});

test('rapport d’expédition : matière filtrée (privé, MJ, combattant caché) ; modèles FR', async () => {
  const { gm, julien, remy, cid } = P;
  const today = new Date().toISOString().slice(0, 10);
  const exp = (await julien.post(E(cid), { type: 'expedition', title: 'Vers la crypte de Valgris', visibility: 'group', data: { goal: 'Retrouver le reliquaire', place: 'Collines grises', date: today, status: 'proposed', signups: [{ userId: julien.user.id, characterId: data.ilse.id }] } })).body;
  assert.ok(exp.id, JSON.stringify(exp));
  const s = (await gm.post(`/api/campaigns/${cid}/sessions`, { title: 'Séance 7 : la crypte' })).body;
  await julien.post(`/api/campaigns/${cid}/sessions/${s.id}/feed`, { body: 'Ilse trouve une dague runique', kind: 'loot' });
  await julien.post(`/api/campaigns/${cid}/sessions/${s.id}/feed`, { body: 'Note perso : Rémy a triché', kind: 'note', visibility: 'private' });
  await gm.post(`/api/campaigns/${cid}/sessions/${s.id}/feed`, { body: 'Le dragon observe en secret', kind: 'note', visibility: 'gm' });
  await remy.post(`/api/campaigns/${cid}/sessions/${s.id}/feed`, { body: 'Brann boit à la santé du groupe', kind: 'quote' });
  await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Embuscade', combatants: [{ name: 'Squelette', init: 10, kind: 'npc', hp: { current: 0, max: 13 } }, { name: 'Nécromancien tapi', init: 18, kind: 'npc', hidden: true }] });
  await julien.post(E(cid), { type: 'loot', title: 'Butin de la crypte', visibility: 'group', sessionId: s.id, data: { coins: { gp: 12 }, items: [{ name: 'Dague runique', qty: 1 }] } });
  const j = await okCall('julien', 'session_recap_context', { expedition_id: 'latest' });
  assert.equal(j.structuredContent.expedition.id, exp.id);
  assert.deepEqual(j.structuredContent.sessions.map((x) => x.id), [s.id]);
  const jt = textOf(j);
  assert.match(jt, /Vers la crypte de Valgris/);
  // but et lieu : texte libre des membres, balisé (Forge QA6)
  assert.match(jt, /But : <member_content>Retrouver le reliquaire<\/member_content>/);
  assert.match(jt, /Compagnie : Ilse \(julien\)/);
  assert.match(jt, /Session — Séance 7 : la crypte/);
  assert.match(jt, /dague runique/);
  assert.match(jt, /Rémy a triché — PRIVÉE \(pas pour le groupe sans accord\)/);
  assert.match(jt, /Brann boit/);
  assert.match(jt, /Embuscade/);
  assert.match(jt, /Butin de la crypte — 12 gp — Dague runique/);
  assert.ok(!jt.includes('dragon observe'), 'ligne « MJ » invisible au joueur');
  assert.ok(!jt.includes('Nécromancien'), 'combattant caché invisible');
  // l'ancien nom répond encore une version (avis en tête), avec la même matière
  const r = textOf(await okCall('remy', 'expedition_report_context', { expedition_id: exp.id }));
  assert.match(r, /^Note : expedition_report_context est regroupé dans session_recap_context et sera retiré en 4\.4/);
  assert.ok(!r.includes('triché') && !r.includes('dragon observe') && !r.includes('Nécromancien'), r);
  const g = textOf(await okCall('noah', 'session_recap_context', { expedition_id: exp.id }));
  assert.match(g, /dragon observe en secret — MJ \(pas pour le groupe sans accord\)/);
  assert.ok(!g.includes('triché'), 'la note privée du joueur reste privée, même pour le MJ');
  assert.ok(!g.includes('Nécromancien'), 'matière destinée au groupe : combattant caché exclu');
  // même règle que la route REST report-material : un invité ne prépare pas de rapport (QA MJ-21)
  await errCall('invite', 'session_recap_context', { expedition_id: exp.id }, /invité ne prépare pas de rapport/);
  await errCall('dehors', 'session_recap_context', { expedition_id: exp.id }, /introuvable/);
  await errCall('julien', 'session_recap_context', { expedition_id: s.id }, /pas une expédition/);
  // modèles
  const pe = (await M.julien.getPrompt({ name: 'expedition_report', arguments: { expedition_id: exp.id, language: 'both' } })).messages[0].content.text;
  assert.match(pe, /session_recap_context avec expedition_id="/);
  assert.match(pe, /version anglaise/);
  assert.match(pe, /Ne publie jamais rien/);
  const pp = (await M.noah.getPrompt({ name: 'prepare_session', arguments: { focus: 'la crypte' } })).messages[0].content.text;
  assert.match(pp, /je suis le MJ/);
  assert.match(pp, /visibilité "gm"/);
  assert.match(pp, /ne publie rien/);
  assert.match(pp, /Thème : la crypte/);
  const { prompts } = await M.noah.listPrompts();
  assert.equal(prompts.find((p) => p.name === 'prepare_session').title, 'Prépare ma session (MJ)');
});

test('écran de table : un jeton d’affichage n’ouvre pas le connecteur', async () => {
  const tok = (await P.gm.post(`/api/campaigns/${P.cid}/display-tokens`, { label: 'TV' })).body;
  assert.ok(tok.token);
  const r = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${tok.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(r.status, 401);
});

test('compte anglais : nouveaux outils, propositions et modèles en anglais, sans texte français', async () => {
  const { gm } = P;
  const camp = (await gm.post('/api/campaigns', { name: 'Silver Road' })).body;
  const inv = (await gm.post(`/api/campaigns/${camp.id}/invites`, { role: 'player' })).body;
  const alice = srv.client();
  assert.equal((await alice.post(`/api/invites/${inv.token}/accept`, { username: 'alice', password: PASSWORD, displayName: 'Alice', lang: 'en' })).status, 201);
  const sheet = R.newSheet({ name: 'Wren', species: 'orc', classes: [{ id: 'cleric', level: 1 }], abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 10 } });
  const ch = (await alice.post(`/api/campaigns/${camp.id}/characters`, { name: 'Wren', shareGroup: 'status', sheet })).body;
  const col = (await alice.post(`/api/campaigns/${camp.id}/entries`, { type: 'collection', title: 'Bakeries', data: { schema: [{ key: 'name', type: 'text', main: true }, { key: 'rating', type: 'rating', max: 5 }, { key: 'price', type: 'money' }] } })).body;
  const { tokens } = await connectAs(srv, 'alice');
  const A = await mcpClient(srv.base, tokens.access_token);
  const outputs = [];
  const run = async (name, args = {}, expectError = false) => {
    const r = await A.callTool({ name, arguments: args });
    assert.equal(!!r.isError, expectError, `${name} : ${textOf(r)}`);
    outputs.push([name, textOf(r)]);
    return r;
  };
  try {
    const { tools } = await A.listTools();
    for (const t of tools.filter((x) => V2_TOOLS.includes(x.name))) outputs.push([`tool ${t.name}`, `${t.title} ${t.description} ${JSON.stringify(t.inputSchema)}`]);
    assert.equal(tools.find((t) => t.name === 'list_spells').title, 'A character’s spells');
    const id = ch.id;
    await run('prepare_spell', { character_id: id, spell: 'bless' });
    assert.match(textOf(await run('list_spells', { character_id: id, class_list: true, level: 0 })), /Spell save DC 13 · spell attack \+5/);
    await run('cast_spell', { character_id: id, spell: 'Bless' });
    await run('cast_spell', { character_id: id, spell: 'Bless' });
    assert.match(textOf(await run('cast_spell', { character_id: id, spell: 'Bless' }, true)), /slot/i);
    await run('add_item', { character_id: id, name: 'Wayfinder’s Staff', weight: 4, charges: { max: 2 }, rarity: 'uncommon' });
    await run('equip_item', { character_id: id, item: 'Wayfinder’s Staff' });
    await run('item_charges', { character_id: id, item: 'Wayfinder’s Staff' });
    await run('get_bonuses', { character_id: id });
    await run('character_action', { character_id: id, action: 'setResource', args: { id: 'bread', name: 'Bread', kind: 'stock', value: 1, max: 6 } });
    await run('update_stock', { character_id: id, stock: 'bread', delta: 2 });
    await run('list_features', { character_id: id });
    await run('use_feature', { character_id: id, feature: 'adrenaline-rush' });
    const hp = (await alice.get(`/api/campaigns/${camp.id}/characters/${id}`)).body.sheet.hp;
    const dmg = await run('character_action', { character_id: id, action: 'damage', args: { amount: hp.current + hp.temp + 1 } });
    assert.match(textOf(dmg), /## Offers from the rules engine \(nothing applied\)/);
    assert.match(textOf(dmg), /ask the player first/);
    await run('get_xp', { character_id: id });
    assert.match(textOf(await run('award_xp', { character_ids: [id], amount: 50 }, true)), /Only the campaign’s GM/);
    assert.match(textOf(await run('gm_bonus', { character_id: id, op: 'add', target: 'ac', value: 1 }, true)), /Only the campaign’s GM/);
    assert.match(textOf(await run('add_register_entry', { register_id: col.id, values: { name: 'Corner bakery', smell: 'good' } }, true)), /Unknown fields in this register: smell\. Nothing was added\. Register fields: name \(text\), rating \(rating\), price \(money\)/);
    await run('add_register_entry', { register_id: col.id, values: { name: 'Corner bakery', rating: 4, price: '2 sp' } });
    assert.match(textOf(await run('list_registers', { register_id: col.id })), /price: 2 sp/);
    await run('list_registers', {});
    await run('get_map', {});
    await run('session_recap_context', { expedition_id: 'latest' });
    await run('srd_get', { kind: 'monster', id: 'goblin-warrior' });
    assert.match(textOf(await run('list_spells', { character_id: data.ilse.id }, true)), /Character not found/);
    const pe = await A.getPrompt({ name: 'expedition_report', arguments: { language: 'en' } });
    outputs.push(['prompt expedition_report', pe.messages[0].content.text]);
    const pp = await A.getPrompt({ name: 'prepare_session', arguments: {} });
    outputs.push(['prompt prepare_session', pp.messages[0].content.text]);
    const allow = ['Silver Road', 'Alice', 'Wren', 'Noah'];
    for (const [name, text] of outputs) assert.deepEqual(frenchLeaks(text, allow), [], `texte français dans ${name}`);
  } finally {
    await A.close().catch(() => {});
  }
});
