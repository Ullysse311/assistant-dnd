// La fiche suit la version de règles de la campagne (2.10, chantier T4) : catalogue de la version (GET …/classic),
// création guidée construite et validée par le serveur (POST …/characters avec { classic }), montée de niveau
// (action advance) avec les dons et sorts de la version de la fiche, choix impossibles refusés, instantané des règles
// jamais pris au client, version gardée quand le MJ change celle de la campagne ; SRD 5.2.1 inchangé.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

const read = (r, f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/rulesets/${r}/${f}`, import.meta.url), 'utf8'));
const SP51 = read('srd51', 'srd-sorts.json');
const ids = (list, lvl, n) => SP51.filter((s) => s.lvl === lvl && s.cls?.includes(list)).slice(0, n).map((s) => s.id);
let srv, P, B;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
});
after(async () => { await srv.close(); });

const wizard = () => {
  const book = ids('Wizard', 1, 6);
  return { name: 'Elwin', classId: 'srd51/wizard', species: 'srd51/high-elf', background: 'srd51/acolyte', abilities: { method: 'standard', base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 } },
    increases: { species: { dex: 2, int: 1 } }, skills: { class: ['arcana', 'history'], background: [], species: [] }, tools: { class: [], background: [] }, languages: ['Draconic', 'Dwarvish'],
    equipment: { lines: [0, 0, 0] }, cantrips: ids('Wizard', 0, 3), spellbook: book, spells: book.slice(0, 4) };
};
const mechanist = () => ({ name: 'Brask', classId: 'bfrd/mechanist', species: 'bfrd/hill-dwarf', background: 'bfrd/acolyte', abilities: { method: 'pointbuy', base: { str: 10, dex: 14, con: 14, int: 15, wis: 10, cha: 8 } },
  increases: { species: { con: 2, wis: 1 } }, skills: { class: ['arcana', 'investigation'] }, tools: { class: ['smiths-tools', 'thieves-tools'] }, languages: ['Gnomish', 'Giant'], equipment: { lines: [1, 0, 0, 0] } });

test('SRD 5.2.1 : pas de catalogue classique ni de création { classic } ; la fiche 2024 n’a ni version ni instantané', async () => {
  const o = (await P.julien.get(`${B}/classic`)).body;
  assert.equal(o.ruleset, 'srd52'); assert.equal(o.classic, false); assert.equal(o.catalog, undefined);
  const r = await P.julien.post(`${B}/characters`, { classic: wizard() });
  assert.equal(r.status, 400); assert.equal(r.body.error.code, 'not_classic');
  const t = await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', classes: [{ id: 'rogue', level: 3 }], species: 'halfling', ruleset: 'srd51', rules: { ruleset: 'srd51', classes: {} } } });
  assert.equal(t.status, 201, t.text);
  assert.equal(t.body.sheet.ruleset, undefined, 'instantané envoyé pour une classe 2024 : retiré');
  assert.equal(t.body.sheet.rules, undefined);
  assert.equal((await P.gm.patch(B, { settings: { classicFeats: 'oui' } })).status, 400, 'réglage des dons : booléen');
});

test('SRD 5.1 : catalogue de la version, création guidée validée par le serveur, valeurs du connecteur', async () => {
  assert.equal((await P.gm.patch(B, { settings: { ruleset: 'srd51' } })).status, 200);
  const o = (await P.julien.get(`${B}/classic`)).body;
  assert.equal(o.classic, true); assert.equal(o.allowFeats, false);
  assert.equal(o.catalog.classes.length, 12); assert.equal(o.catalog.species.length, 9); assert.equal(o.catalog.backgrounds.length, 1);
  assert.equal(o.sheets, undefined, 'décompte des fiches : MJ seulement');
  assert.deepEqual((await P.gm.get(`${B}/classic`)).body.sheets, { srd52: 1 });
  const light = (await P.gm.get(`${B}/classic?only=sheets`)).body;
  assert.equal(light.catalog, undefined, '?only=sheets : sans le catalogue'); assert.deepEqual(light.sheets, { srd52: 1 }); assert.equal(light.classic, true);
  assert.equal((await P.guest.post(`${B}/characters`, { classic: wizard() })).status, 403, 'un invité ne crée pas');
  // choix impossibles : refusés avec le détail des erreurs
  const bad = await P.julien.post(`${B}/characters`, { classic: { ...wizard(), skills: { class: ['stealth', 'arcana'] }, increases: { species: { str: 2, int: 1 } } } });
  assert.equal(bad.status, 400); assert.equal(bad.body.error.code, 'creation_invalid');
  assert.match(bad.body.error.message, /compétence/);
  assert.ok(bad.body.error.errors.some((e) => e.code === 'class-skills' && e.en), 'détail FR/EN des erreurs');
  const off = await P.julien.post(`${B}/characters`, { classic: { ...wizard(), cantrips: ['eldritch-blast', ...ids('Wizard', 0, 2)] } });
  assert.equal(off.status, 400, 'sort mineur hors de la liste du magicien');
  // l'instantané des règles vient toujours des données du serveur, jamais du client
  const r = await P.julien.post(`${B}/characters`, { shareGroup: 'status', classic: { ...wizard(), rules: { ruleset: 'srd51', classes: { 'srd51/wizard': { id: 'srd51/wizard', classic: true, hd: 20 } } } } });
  assert.equal(r.status, 201, r.text);
  const s = r.body.sheet;
  assert.equal(s.ruleset, 'srd51');
  assert.equal(s.rules.classes['srd51/wizard'].hd, 6);
  assert.equal(s.hp.max, 8);
  assert.ok(s.spells.some((x) => x.book), 'grimoire');
  const id = r.body.id;
  // la fiche fournie (copie, import) : instantané recalculé
  const copy = await P.julien.post(`${B}/characters`, { name: 'Copie', sheet: { ...s, rules: { ...s.rules, classes: { 'srd51/wizard': { ...s.rules.classes['srd51/wizard'], hd: 20, fixed: 11 } } } } });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.sheet.rules.classes['srd51/wizard'].hd, 6);
  // une fiche enregistrée par le joueur garde la version et l'instantané du serveur
  const put = await P.julien.put(`${B}/characters/${id}/sheet`, { sheet: { ...s, ruleset: 'srd52', rules: { ruleset: 'srd51', classes: {} } } });
  assert.equal(put.status, 200, put.text);
  const now = (await P.julien.get(`${B}/characters/${id}`)).body;
  assert.equal(now.sheet.ruleset, 'srd51'); assert.ok(now.sheet.rules.classes['srd51/wizard']);
  // le connecteur Claude montre les mêmes valeurs que la fiche, la version et ce qui reste à la main
  const { tokens } = await connectAs(srv, 'julien');
  const mcp = await mcpClient(srv.base, tokens.access_token);
  const txt = textOf(await mcp.callTool({ name: 'get_character', arguments: { character_id: id } }));
  assert.match(txt, /Wizard \(Magicien\) 1/);
  assert.match(txt, /DD des sorts 13/);
  assert.match(txt, /Version de règles : Règles 2014 \(SRD 5\.1\)/);
  assert.match(txt, /À appliquer à la main[^\n]*Trance/);
  await mcp.close();
  // un joueur qui ne voit que l'état de la fiche lit le nom de la classe de 2014 (pas « srd51/wizard »)
  const seen = (await P.remy.get(`${B}/characters`)).body.items.find((c) => c.id === id);
  assert.equal(seen.access, 'status'); assert.equal(seen.sheet, undefined);
  assert.equal(seen.classes[0].en, 'Wizard'); assert.equal(seen.classes[0].ruleset, 'srd51');
});

test('SRD 5.1 : montée au niveau 4 (tradition, amélioration), refus des choix impossibles, multiclassage refusé', async () => {
  const id = (await P.julien.get(`${B}/characters`)).body.items.find((c) => c.name === 'Elwin').id;
  const act = (args) => P.julien.post(`${B}/characters/${id}/actions`, { action: 'advance', args });
  const known = async () => (await P.julien.get(`${B}/characters/${id}`)).body.sheet.spells.map((x) => x.id);
  const fresh = async (lvl, n) => { const k = await known(); return SP51.filter((x) => x.lvl === lvl && x.cls?.includes('Wizard') && !k.includes(x.id)).slice(0, n).map((x) => x.id); };
  assert.equal((await act({ classId: 'srd51/wizard', hp: 'fixed', subclass: 'champion' })).status, 400, 'sous-classe d’une autre classe');
  assert.equal((await act({ classId: 'srd51/fighter', hp: 'fixed' })).status, 400, 'multiclassage');
  assert.equal((await act({ classId: 'srd51/wizard', hp: 30 })).status, 400, 'PV hors du dé de vie');
  assert.equal((await act({ classId: 'srd51/wizard', spells: { add: ['cure-wounds'] } })).status, 400, 'sort hors liste');
  assert.equal((await act({ classId: 'srd51/wizard', feat: 'ability-score-improvement', asi: { int: 2 } })).status, 400, 'amélioration au niveau 2');
  assert.equal((await P.remy.post(`${B}/characters/${id}/actions`, { action: 'advance', args: { classId: 'srd51/wizard' } })).status, 403, 'un autre joueur');
  let r = await act({ classId: 'srd51/wizard', hp: 'fixed', subclass: 'school-of-evocation', spells: { add: await fresh(1, 2) } });
  assert.equal(r.status, 200, r.text);
  r = await act({ classId: 'srd51/wizard', hp: 'fixed', spells: { add: await fresh(1, 2) } });
  assert.equal(r.status, 200, r.text);
  r = await act({ classId: 'srd51/wizard', hp: 'fixed', feat: 'grappler', spells: { add: [...await fresh(1, 2), ...await fresh(0, 1)] } });
  assert.equal(r.status, 400, 'don refusé : le MJ ne les a pas autorisés');
  r = await act({ classId: 'srd51/wizard', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 }, spells: { add: [...await fresh(1, 2), ...await fresh(0, 1)] } });
  assert.equal(r.status, 200, r.text);
  const s = r.body.sheet || (await P.julien.get(`${B}/characters/${id}`)).body.sheet;
  assert.equal(s.level, 4); assert.equal(s.abilities.int, 18); assert.equal(s.hp.max, 26); assert.equal(s.classes[0].subclass, 'school-of-evocation');
  // historique de la fiche : la montée est dite (jamais de statistique changée en silence)
  const hist = (await P.julien.get(`${B}/characters/${id}/history`)).body.items;
  assert.ok(hist.some((h) => /Niveau 3 → 4/.test(h.q) && /Intelligence \+2/.test(h.d)), hist.map((h) => `${h.q} — ${h.d}`).join(' | '));
});

test('BFRD : Mécaniste créé en guidé, dons de la version si le MJ les autorise (prérequis vérifiés), version gardée au changement de campagne', async () => {
  assert.equal((await P.gm.patch(B, { settings: { ruleset: 'bfrd' } })).status, 200);
  const o = (await P.remy.get(`${B}/classic`)).body;
  assert.equal(o.catalog.classes.length, 16);
  assert.ok(o.catalog.classes.some((c) => c.id === 'bfrd/mechanist'));
  const r = await P.remy.post(`${B}/characters`, { classic: mechanist(), shareGroup: 'full' });
  assert.equal(r.status, 201, r.text);
  const id = r.body.id;
  assert.equal(r.body.sheet.ruleset, 'bfrd'); assert.equal(r.body.sheet.hp.max, 14);
  const act = (args) => P.remy.post(`${B}/characters/${id}/actions`, { action: 'advance', args });
  assert.equal((await act({ classId: 'bfrd/mechanist', hp: 'roll', roll: 6 })).status, 200);
  assert.equal((await act({ classId: 'bfrd/mechanist', hp: 'roll', roll: 6, subclass: 'metallurgist' })).status, 200);
  // le MJ autorise les dons : Grappler (Force 13) refusé pour une Force de 10
  assert.equal((await P.gm.patch(B, { settings: { classicFeats: true } })).status, 200);
  assert.equal((await P.remy.get(`${B}/classic`)).body.allowFeats, true);
  const g = await act({ classId: 'bfrd/mechanist', hp: 'fixed', feat: 'grappler' });
  assert.equal(g.status, 400); assert.match(g.body.error.message, /prérequis/);
  assert.equal((await act({ classId: 'bfrd/mechanist', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 1, con: 1 } })).status, 200);
  // le MJ repasse la campagne en SRD 5.2.1 : les fiches gardent leur version, le MJ en est averti par le décompte
  assert.equal((await P.gm.patch(B, { settings: { ruleset: 'srd52' } })).status, 200);
  assert.deepEqual((await P.gm.get(`${B}/classic`)).body.sheets, { srd52: 1, srd51: 2, bfrd: 1 });
  const c = (await P.remy.get(`${B}/characters/${id}`)).body;
  assert.equal(c.sheet.ruleset, 'bfrd'); assert.equal(c.sheet.level, 4);
  assert.equal((await P.remy.post(`${B}/characters/${id}/actions`, { action: 'damage', args: { amount: 5 } })).status, 200, 'actions de soirée');
  const up = await act({ classId: 'bfrd/mechanist', hp: 'fixed' });
  assert.equal(up.status, 200, `montée de niveau avec les données de sa version : ${up.text}`);
});

test('erreurs traduites pour un compte anglais', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  const en = srv.client();
  assert.equal((await en.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah', lang: 'en' })).status, 201);
  const r = await en.post(`${B}/characters`, { classic: wizard() });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.message, 'This rules version uses the 2024 engine: no classic creation.');
  await P.gm.patch(B, { settings: { ruleset: 'srd51' } });
  const b = await en.post(`${B}/characters`, { classic: { ...wizard(), skills: { class: ['stealth'] } } });
  assert.equal(b.status, 400);
  assert.match(b.body.error.message, /^Wizard: choose 2 different skill/);
  assert.doesNotMatch(b.body.error.message, /[éèàù]|compétence/);
  assert.equal((await P.gm.patch(B, { settings: { classicFeats: 1 } }, { 'accept-language': 'en' })).body.error.message.length > 0, true);
  await P.gm.patch(B, { settings: { ruleset: 'srd52' } });
});

test('documentation : route …/classic et création { classic } dans API.md ; guides du MJ et des joueurs en français et en anglais', () => {
  const doc = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  const api = doc('docs/API.md');
  assert.ok(api.includes('`/campaigns/:cid/classic`') && api.includes('`?only=sheets`'), 'API.md : GET /campaigns/:cid/classic');
  assert.ok(api.includes('classic: choix') && api.includes('`creation_invalid`') && api.includes('`settings.classicFeats'), 'API.md : création, erreurs, réglage');
  for (const [f, words] of [['docs/GUIDE_MJ.md', ['**Les fiches dans une version de 2014**', 'Dons de la version']], ['docs/GM_GUIDE.en.md', ['**Sheets in a 2014 version**', 'Rules version feats']],
    ['docs/GUIDE_JOUEUR.md', ['**Campagne en règles 2014**', 'À appliquer à la main']], ['docs/PLAYER_GUIDE.en.md', ['**Campaign with 2014 rules**', 'To apply by hand']]]) {
    for (const w of words) assert.ok(doc(f).includes(w), `${f} : ${w}`);
  }
  const arch = doc('docs/ARCHITECTURE.md');
  assert.match(arch, /\*\*La fiche suit la version de règles de la campagne\*\* \(2\.10, T4/);
  assert.ok(!arch.includes('Ce qui reste en SRD 5.2.1 : le moteur de règles'), 'ARCHITECTURE.md : phrase corrigée');
});
