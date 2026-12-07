// 2.6 (A14) : modules activables par campagne et vocabulaire. Un module éteint est REFUSÉ par le serveur (REST, connecteur),
// pas seulement caché ; ses données restent et reviennent à la réactivation ; une campagne sans réglage ne voit rien changer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { runReminders } from '../../server/services/reminders.js';
import { WM_MODULES } from '../../shared/modules.js';

let srv, P, B, data;
const OFF = { code: 'module_off' };
const setModules = (off, who = P.gm) => who.patch(B, { settings: { modules: { off } } });
const offErr = (r, mod) => {
  assert.equal(r.status, 403, r.text);
  assert.equal(r.body.error.code, OFF.code);
  assert.equal(r.body.error.module, mod);
};

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const E = `${B}/entries`;
  // une campagne « d'avant » : des données de chaque module, créées sans aucun réglage
  data = {
    rumor: (await P.julien.post(E, { type: 'rumor', title: 'Le dragon dort', body: 'On dit que le dragon dort sous la colline.', visibility: 'group' })).body,
    quote: (await P.remy.post(E, { type: 'quote', title: '« Je m’en charge »', visibility: 'group' })).body,
    loot: (await P.gm.post(E, { type: 'loot', title: 'Trésor du corbeau', visibility: 'group', collab: true, data: { coins: { gp: 10 }, items: [{ name: 'Corde', qty: 1 }], tithe: 0.1 } })).body,
    exp: (await P.gm.post(E, { type: 'expedition', title: 'La mine', visibility: 'group', data: { status: 'scheduled', date: '2026-12-03', time: '19:00', signups: [] } })).body,
    reg: (await P.julien.post(E, { type: 'collection', title: 'Boulangeries', visibility: 'private' })).body,
    map: (await P.gm.post(E, { type: 'map', title: 'Les Marches', visibility: 'group', data: { width: 100, height: 100 } })).body,
  };
  for (const [k, v] of Object.entries(data)) assert.ok(v?.id, `${k} créé`);
});
after(async () => { await srv?.close(); });

test('une campagne sans réglage : rien n’est éteint, les réglages ne montrent aucun module', async () => {
  const c = (await P.julien.get(B)).body;
  assert.equal(c.settings.modules, undefined, 'aucun réglage écrit tout seul');
  assert.equal((await P.julien.get(`${B}/entries/${data.rumor.id}`)).status, 200);
  assert.equal((await P.julien.get(`${B}/downtime/rules`)).status, 200);
  assert.equal((await P.julien.get(`${B}/achievements`)).status, 200);
  assert.equal((await P.julien.get(`${B}/book`)).status, 200);
  assert.equal((await P.julien.get(`${B}/ai`)).body.off, undefined);
});

test('réglage : MJ seulement, valeur validée, identifiants inconnus écartés ; vocabulaire nettoyé', async () => {
  assert.equal((await setModules(['rumeurs'], P.julien)).status, 403);
  assert.equal((await P.gm.patch(B, { settings: { modules: 'rumeurs' } })).status, 400);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: 'rumeurs' } } })).status, 400);
  assert.equal((await P.gm.patch(B, { settings: { vocab: 'Sorties' } })).status, 400);
  const r = await P.gm.patch(B, { settings: { modules: { off: ['zzz', 'rumeurs'] }, vocab: { fr: { expeditions: ' Sorties ', tithe: '' }, en: { expeditions: 'Outings' }, de: { x: 1 } } } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.settings.modules, { off: ['rumeurs'] });
  assert.deepEqual(r.body.settings.vocab, { fr: { expeditions: 'Sorties' }, en: { expeditions: 'Outings' } });
  // lisible par tous les membres (la navigation des joueurs en dépend)
  assert.deepEqual((await P.julien.get(B)).body.settings.modules, { off: ['rumeurs'] });
  // les autres réglages restent
  const tithe = (await P.gm.patch(B, { settings: { tithe: 0.2 } })).body.settings;
  assert.deepEqual([tithe.tithe, tithe.modules.off], [0.2, ['rumeurs']]);
  // null remet par défaut
  assert.deepEqual((await P.gm.patch(B, { settings: { modules: null, vocab: null } })).body.settings.modules, { off: [] });
});

test('type d’un module éteint : ni créé, ni lu, ni modifié, ni supprimé ; absent des listes et de la recherche', async () => {
  await setModules(['rumeurs']);
  const E = `${B}/entries`;
  offErr(await P.julien.post(E, { type: 'rumor', title: 'Nouvelle rumeur' }), 'rumeurs');
  offErr(await P.julien.get(`${E}/${data.rumor.id}`), 'rumeurs');
  offErr(await P.julien.patch(`${E}/${data.rumor.id}`, { body: 'x', ifVersion: data.rumor.version }), 'rumeurs');
  offErr(await P.julien.del(`${E}/${data.rumor.id}`), 'rumeurs');
  offErr(await P.julien.post(`${E}/${data.rumor.id}/comments`, { body: 'vrai ?' }), 'rumeurs');
  offErr(await P.gm.get(`${E}/${data.rumor.id}`), 'rumeurs'); // le MJ compris
  // une note ne devient pas rumeur en douce
  const note = (await P.julien.post(E, { type: 'note', title: 'Note' })).body;
  offErr(await P.julien.patch(`${E}/${note.id}`, { type: 'rumor', ifVersion: note.version }), 'rumeurs');
  // listes : vides pour ce type, et rien dans la liste générale ni dans la recherche
  assert.deepEqual((await P.julien.get(`${E}?type=rumor`)).body.items, []);
  assert.ok(!(await P.julien.get(`${E}?visibility=group&limit=200`)).body.items.some((e) => e.type === 'rumor'));
  assert.ok((await P.julien.get(`${E}?type=rumor,quote`)).body.items.some((e) => e.type === 'quote'), 'les autres types restent');
  assert.deepEqual((await P.julien.get(`${B}/search?q=dragon`)).body.entries.filter((e) => e.type === 'rumor'), []);
  // export de ce que je lis (revue serveur 2.10) : pas de rumeur, ni la mienne ni celle des autres ; « mes données » la garde
  const readable = (await P.remy.get(`${B}/export?format=json&scope=readable`)).body;
  assert.ok(readable.entries.some((e) => e.type === 'quote') && !readable.entries.some((e) => e.type === 'rumor'), 'export lisible sans rumeur');
  assert.ok(!(await P.julien.get(`${B}/export?format=json&scope=readable`)).body.entries.some((e) => e.type === 'rumor'));
  assert.ok((await P.julien.get(`${B}/export?format=json&scope=mine`)).body.entries.some((e) => e.id === data.rumor.id), 'ma sauvegarde reste complète');
  // message clair, en anglais pour un compte anglophone
  await P.remy.patch('/api/me', { lang: 'en' });
  const en = await P.remy.get(`${E}/${data.rumor.id}`);
  assert.equal(en.body.error.message, 'The “Rumors” module is turned off in this campaign: the GM can turn it back on in Settings → Modules.');
  await P.remy.patch('/api/me', { lang: 'fr' });
  assert.match((await P.julien.get(`${E}/${data.rumor.id}`)).body.error.message, /^Module « Rumeurs » désactivé dans cette campagne/);
});

test('réactivation : les données reviennent intactes', async () => {
  await setModules([]);
  const r = await P.julien.get(`${B}/entries/${data.rumor.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.body, data.rumor.body);
  assert.equal(r.body.version, data.rumor.version, 'rien n’a été réécrit');
  assert.ok((await P.julien.get(`${B}/entries?type=rumor`)).body.items.some((e) => e.id === data.rumor.id));
});

test('routes propres à un module : refusées quand il est éteint', async () => {
  await setModules(['intermedes', 'livre', 'trophees', 'region', 'slack', 'claude', 'expeditions', 'butin', 'registres']);
  offErr(await P.julien.get(`${B}/downtime/rules`), 'intermedes');
  offErr(await P.julien.post(`${B}/downtime`, { kind: 'work', characterId: 'x' }), 'intermedes');
  offErr(await P.julien.get(`${B}/book`), 'livre');
  offErr(await P.julien.get(`${B}/achievements`), 'trophees');
  offErr(await P.julien.get(`${B}/pantheon`), 'trophees');
  offErr(await P.gm.get(`${B}/entries/${data.map.id}/region`), 'region');
  offErr(await P.gm.post(`${B}/entries/${data.map.id}/region`, { op: 'settings', on: true }), 'region');
  assert.deepEqual((await P.gm.get(`${B}/slack`)).body, { configured: false, off: true });
  offErr(await P.gm.post(`${B}/slack`, { text: 'Bonjour', confirm: true }), 'slack');
  const ai = (await P.julien.get(`${B}/ai`)).body;
  assert.deepEqual([ai.available, ai.off], [false, true]);
  offErr(await P.julien.post(`${B}/ai`, { mode: 'ask', input: 'Bonjour' }), 'claude');
  offErr(await P.julien.get(`${B}/expeditions/${data.exp.id}/packing`), 'expeditions');
  offErr(await P.gm.post(`${B}/expeditions/${data.exp.id}/close`, {}), 'expeditions');
  offErr(await P.julien.post(`${B}/loot/${data.loot.id}/take`, { i: 0 }), 'butin');
  offErr(await P.julien.get(`${B}/entries/${data.reg.id}`), 'registres');
  // enfants : la dîme et le marchand s'éteignent avec le butin
  offErr(await P.gm.post(`${B}/entries`, { type: 'shop', title: 'Échoppe' }), 'butin');
  // la carte elle-même reste (outil de base)
  assert.equal((await P.gm.get(`${B}/entries/${data.map.id}`)).status, 200);
  await setModules([]);
});

test('dîme éteinte : pas de nouvelle dîme ; celle d’un butin plus ancien reste telle quelle', async () => {
  await setModules(['dime']);
  const E = `${B}/entries`;
  offErr(await P.gm.post(E, { type: 'loot', title: 'Bourse', data: { coins: { gp: 5 }, tithe: 0.1 } }), 'dime');
  const ok = await P.gm.post(E, { type: 'loot', title: 'Bourse', data: { coins: { gp: 5 }, tithe: 0 } });
  assert.equal(ok.status, 201, ok.text);
  const cur = (await P.gm.get(`${E}/${data.loot.id}`)).body;
  const keep = await P.gm.patch(`${E}/${data.loot.id}`, { data: { ...cur.data, coins: { gp: 12 } }, ifVersion: cur.version });
  assert.equal(keep.status, 200, keep.text);
  assert.equal(keep.body.data.tithe, 0.1, 'la dîme enregistrée reste');
  offErr(await P.gm.patch(`${E}/${data.loot.id}`, { data: { ...keep.body.data, tithe: 0.2 }, ifVersion: keep.body.version }), 'dime');
  // le butin lui-même reste allumé
  assert.equal((await P.julien.post(`${B}/loot/${data.loot.id}/take`, { i: 0, qty: 1 })).status !== 403, true);
  await setModules([]);
});

test('rappels d’expédition : coupés quand les expéditions sont éteintes, de retour avec elles', async () => {
  const E = `${B}/entries`;
  const cur = (await P.gm.get(`${E}/${data.exp.id}`)).body;
  await P.gm.patch(`${E}/${data.exp.id}`, { data: { ...cur.data, signups: [{ userId: P.julien.user.id, characterId: 'c1' }] }, ifVersion: cur.version });
  const start = Date.parse('2026-12-03T18:00:00Z');
  await setModules(['expeditions']);
  assert.equal(runReminders(srv.ctx, start - 20 * 3600e3), 0, 'aucun rappel');
  const before = ((await P.julien.get('/api/notifications')).body.items || []).filter((n) => n.kind === 'expedition').length;
  assert.equal(before, 0);
  await setModules([]);
  assert.ok(runReminders(srv.ctx, start - 20 * 3600e3) >= 1, 'les rappels reprennent');
});

test('préréglage « Campagne classique » : la famille West Marches éteinte, le reste ouvert', async () => {
  await setModules(WM_MODULES);
  offErr(await P.gm.post(`${B}/entries`, { type: 'expedition', title: 'Sortie' }), 'expeditions');
  offErr(await P.gm.post(`${B}/entries`, { type: 'calendar', title: 'Dates' }), 'dispos');
  offErr(await P.julien.get(`${B}/downtime/rules`), 'intermedes');
  assert.equal((await P.julien.post(`${B}/entries`, { type: 'rumor', title: 'Rumeur' })).status, 201, 'les rumeurs restent');
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Butin', data: { tithe: 0 } })).status, 201, 'le butin reste, sans dîme');
  await setModules([]);
});

test('connecteur Claude : outils d’un module éteint partout retirés ; éteint dans une seule campagne, refusés proprement', async () => {
  const other = (await P.gm.post('/api/campaigns', { name: 'Autre table' })).body; // le MJ a deux campagnes
  const tools = async (who) => {
    const { tokens } = await connectAs(srv, who);
    const c = await mcpClient(srv.base, tokens.access_token);
    const names = (await c.listTools()).tools.map((x) => x.name);
    return { c, names };
  };
  let j = await tools('julien');
  assert.ok(j.names.includes('list_registers') && j.names.includes('list_shops'));
  await j.c.close();
  await setModules(['registres', 'marchand']);
  j = await tools('julien');
  assert.ok(!j.names.includes('list_registers') && !j.names.includes('add_register_entry') && !j.names.includes('list_shops'), 'éteints dans sa seule campagne : plus offerts');
  assert.ok(j.names.includes('list_entries') && j.names.includes('roll_dice'));
  // créer une entrée d'un type éteint passe par le même service : refus clair
  const r = await j.c.callTool({ name: 'create_entry', arguments: { type: 'collection', title: 'Registre' } });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /Module « Registres et collections » désactivé/);
  await j.c.close();
  const g = await tools('noah');
  assert.ok(g.names.includes('list_registers'), 'allumé dans son autre campagne : offert');
  const refused = await g.c.callTool({ name: 'list_registers', arguments: { campaign: P.cid } });
  assert.equal(refused.isError, true);
  assert.match(textOf(refused), /désactivé dans cette campagne/);
  const fine = await g.c.callTool({ name: 'list_registers', arguments: { campaign: other.id } });
  assert.ok(!fine.isError, textOf(fine));
  await g.c.close();
  await setModules([]);
});
