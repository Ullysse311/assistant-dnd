// 2.0 (chantier C) : bonus du MJ, import « … HQ » (Mass Baf'), Claude dans l'appli (fiche calculée), connecteur
// bilingue, limite de connexion sur les échecs (QA B-02), textes d'invitation (B-15)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';

let srv, P, B, tobin, gmOther;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', options: { name: 'Tobin', class: 'rogue', level: 4 }, shareGroup: 'status', shareGm: 'status' })).body.id;
  // MJ d'une autre campagne
  gmOther = await srv.userClient('zoe', { isAdmin: true });
});
after(async () => { await srv.close(); });

// ------------------------------------------------------------ bonus du MJ
test('bonus du MJ : réservé au MJ de la campagne, journalisé, visible du joueur, notifié, retiré seulement s’il vient du MJ', async () => {
  const url = `${B}/characters/${tobin}/gm-bonuses`;
  const body = { target: 'speed', value: 20, note: 'Bottes de l’ancien régiment' };
  assert.equal((await P.julien.post(url, body)).status, 403, 'le joueur lui-même ne pose pas un bonus « MJ »');
  assert.equal((await P.remy.post(url, body)).status, 403);
  assert.equal((await P.guest.post(url, body)).status, 403);
  assert.equal((await gmOther.post(url, body)).status, 404, 'MJ (et admin) d’une autre campagne : rien');
  assert.equal((await srv.client().post(url, body)).status, 401);
  assert.equal((await P.gm.post(url, { target: 'charisme', value: 2 })).status, 400);
  assert.equal((await P.gm.post(url, { target: 'speed', value: 0 })).status, 400);
  assert.equal((await P.gm.post(url, { target: 'speed', value: 500 })).status, 400);
  const v0 = (await P.julien.get(`${B}/characters/${tobin}`)).body.version;
  const r = await P.gm.post(url, body);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.bonus.source, 'gm'); assert.equal(r.body.bonus.label, 'Accordé par Noah'); assert.equal(r.body.bonus.byName, 'Noah');
  // partage MJ « état seulement » : la réponse ne contient pas la fiche
  assert.equal(r.body.character, undefined); assert.ok(!JSON.stringify(r.body).includes('abilities'));
  const ch = (await P.julien.get(`${B}/characters/${tobin}`)).body;
  assert.equal(ch.version, v0 + 1);
  const b = ch.sheet.bonuses.find((x) => x.source === 'gm');
  assert.deepEqual({ target: b.target, value: b.value }, { target: 'speed', value: 20 });
  assert.equal((await P.julien.get(url)).body.items.length, 1, 'le joueur lit ses bonus du MJ');
  assert.equal((await P.remy.get(url)).status, 404, 'un autre joueur : non');
  // historique de la fiche (annulable par le joueur) et activité bilingue
  const hist = (await P.julien.get(`${B}/characters/${tobin}/history`)).body.items;
  assert.match(hist[0].q, /Bonus du MJ : Speed \(Vitesse\) \+20 ft/);
  const act = (await P.julien.get(`${B}/activity`)).body.items.find((a) => a.characterId === tobin);
  assert.match(act.detail.q, /Bonus du MJ/);
  // notification au joueur
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'gm_bonus');
  assert.ok(n); assert.equal(n.payload.action, 'added'); assert.equal(n.payload.value, 20);
  // un bonus non « MJ » ne se retire pas par ce chemin
  const sheet = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet;
  sheet.bonuses.push({ id: 'objet01', target: 'ac', value: 1, label: 'Anneau', source: 'item' });
  // le joueur qui enregistre sa fiche entière ne peut ni retirer, ni modifier, ni forger un bonus du MJ
  sheet.bonuses = sheet.bonuses.filter((x) => x.source !== 'gm');
  sheet.bonuses.push({ id: 'faux01', target: 'ac', value: 10, label: 'Faux bonus', source: 'gm', by: 'x' });
  await P.julien.put(`${B}/characters/${tobin}/sheet`, { sheet });
  const kept = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet.bonuses;
  assert.deepEqual(kept.filter((x) => x.source === 'gm').map((x) => x.id), [b.id], 'le bonus du MJ reste, le faux est ignoré');
  assert.equal((await P.gm.del(`${url}/objet01`)).status, 404);
  assert.equal((await P.julien.del(`${url}/${b.id}`)).status, 403, 'le joueur passe par sa fiche, pas par ce chemin');
  const del = await P.gm.del(`${url}/${b.id}`);
  assert.equal(del.status, 200); assert.equal(del.body.items.length, 0);
  const after = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet.bonuses;
  assert.deepEqual(after.map((x) => x.id), ['objet01'], 'le bonus d’objet reste');
  assert.ok((await P.julien.get('/api/notifications')).body.items.some((x) => x.kind === 'gm_bonus' && x.payload.action === 'removed'));
  // anglophone : libellé par défaut en anglais
  await P.remy.patch('/api/me', { lang: 'en' });
  const mb = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', options: { name: 'Mass Baf', class: 'monk', level: 5 } })).body.id;
  const en = (await P.gm.post(`${B}/characters/${mb}/gm-bonuses`, { target: 'skill.stealth', value: 2 })).body.bonus;
  assert.equal(en.label, 'Granted by Noah');
  await P.remy.patch('/api/me', { lang: 'fr' });
});

// ------------------------------------------------------------ import « … HQ »
const MB = () => JSON.parse(fs.readFileSync(new URL('../fixtures/massbafhq-backup.json', import.meta.url)));
test('import Mass Baf’ HQ : appli et préfixe détectés, thème du personnage, aperçu complet', async () => {
  const pv = await P.remy.post(`${B}/import/hq/preview`, MB());
  assert.equal(pv.status, 200, pv.text);
  const p = pv.body;
  assert.equal(p.app, 'Mass Baf HQ'); assert.equal(p.prefix, 'massbaf');
  assert.equal(p.character, 'Mass Baf\''); assert.equal(p.theme, 'mass-baf');
  assert.equal(p.sessions, 2); assert.equal(p.summaries, 2);
  assert.equal(p.bakeries, 1); assert.equal(p.gifts, 1); assert.deepEqual(p.reserve, { stock: 5, max: 6 });
  assert.equal(p.bestiary, 2); assert.equal(p.bestiaryImages, 1);
  assert.equal(p.journal.places, 1); assert.equal(p.journal.quests, 1); assert.equal(p.journal.questions, 1);
  for (const bad of [{ app: 'Autre chose', docs: {} }, { app: 'HQ', docs: 'x' }, { app: 'Tobin HQ' }, null, []]) assert.equal((await P.remy.post(`${B}/import/hq/preview`, bad)).status, 400);
});

test('import Mass Baf’ HQ : tout en privé, résumés, registres, bestiaire crédité, aucun lien « officiel », sans doublon', async () => {
  const r = await P.remy.post(`${B}/import/hq`, { backup: MB() });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.app, 'Mass Baf HQ'); assert.equal(r.body.theme, 'mass-baf'); assert.equal(r.body.images, 1);
  const ch = (await P.remy.get(`${B}/characters/${r.body.character.id}`)).body;
  assert.equal(ch.theme, 'mass-baf'); assert.equal(ch.sheet.importedFrom, 'Mass Baf HQ');
  const mine = (await P.remy.get(`${B}/entries?owner=me&limit=200&withChildren=1&full=1`)).body.items;
  const imported = mine.filter((e) => e.data?.importKey?.startsWith('massbafhq:'));
  assert.ok(imported.length >= 12, `${imported.length}`);
  assert.ok(imported.every((e) => e.visibility === 'private'), 'tout arrive en privé');
  assert.ok(imported.every((e) => e.data.importedFrom === 'Mass Baf HQ'));
  // R3 : résumés de session
  const s1 = imported.find((e) => e.type === 'session' && e.data.number === '1');
  assert.match(s1.body, /abat un corbeau/);
  assert.equal(imported.find((e) => e.type === 'session' && e.data.number === '2').body, 'Ancien champ resume.');
  // registres : boulangeries (lieu relié au lieu importé) et pains donnés
  const place = imported.find((e) => e.type === 'place' && e.title === 'Temple de Prescott');
  const bak = imported.find((e) => e.type === 'collection' && e.data.template === 'boulangeries');
  assert.equal(bak.title, 'Carnet des boulangeries');
  const visit = imported.find((e) => e.parentId === bak.id);
  assert.equal(visit.data.note, 5); assert.equal(visit.data.nb, 3); assert.equal(visit.data.lieuId, place.id); assert.equal(visit.data.offertPar, 'Prescott');
  const gifts = imported.find((e) => e.type === 'collection' && e.data.template === 'dons');
  assert.equal(imported.find((e) => e.parentId === gifts.id).data.a, 'L’homme en cage');
  // bestiaire : crédit, source https seulement, image intégrée importée (fichier privé), lien « officiel » jamais repris
  const cerb = imported.find((e) => e.type === 'creature' && e.title === 'Cerbère');
  assert.equal(cerb.data.portraitCredit, 'Gustave Doré, Cerbère (1861), domaine public');
  assert.equal(cerb.data.portraitSource, 'https://commons.wikimedia.org/wiki/File:Cerberus.jpg');
  assert.equal(cerb.data.imageMissing, true);
  const raven = imported.find((e) => e.type === 'creature' && e.title === 'Corbeau (Raven)');
  assert.equal(raven.data.portraitSource, undefined, 'javascript: refusé');
  assert.ok(raven.data.portrait);
  assert.equal((await fetch(`${srv.base}${B}/assets/${raven.data.portrait}`, { headers: { cookie: P.remy.cookie } })).status, 200);
  assert.equal((await fetch(`${srv.base}${B}/assets/${raven.data.portrait}`, { headers: { cookie: P.julien.cookie } })).status, 404, 'portrait privé');
  assert.ok(!JSON.stringify(imported).includes('5e.tools'), 'pas de lien « officiel »');
  // personne d'autre ne voit rien
  assert.equal((await P.julien.get(`${B}/entries?limit=200&withChildren=1&q=Prescott`)).body.items.length, 0);
  assert.equal((await P.gm.get(`${B}/entries?limit=200&withChildren=1&q=Prescott`)).body.items.length, 0);
  // ré-import : rien de nouveau, aucun fichier en double
  const n = srv.ctx.db.prepare('SELECT COUNT(*) n FROM assets').get().n;
  const again = (await P.remy.post(`${B}/import/hq`, { backup: MB() })).body;
  assert.equal(again.created, 0); assert.ok(again.character.skipped);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM assets').get().n, n);
});

test('import : fichier converti (app « Tobin HQ », source « Mass Baf’ HQ ») et Tobin HQ (resumeFR) ; compte anglais', async () => {
  const conv = MB();
  conv.app = 'Tobin HQ'; conv.source = 'Mass Baf\' HQ';
  conv.docs = Object.fromEntries(Object.entries(conv.docs).map(([k, v]) => [k.replace(/^massbaf\//, 'tobin/'), v]));
  const pv = (await P.gm.post(`${B}/import/tobinhq/preview`, conv)).body;
  assert.equal(pv.app, 'Mass Baf\' HQ'); assert.equal(pv.prefix, 'tobin'); assert.equal(pv.theme, 'mass-baf', 'thème d’après le nom du personnage');
  const r = (await P.gm.post(`${B}/import/tobinhq`, { backup: conv, character: false })).body;
  assert.equal(r.character, null);
  const keys = (await P.gm.get(`${B}/entries?owner=me&limit=200&withChildren=1`)).body.items.map((e) => e.data?.importKey).filter(Boolean);
  assert.ok(keys.every((k) => k.startsWith('tobinhq:')), 'espace de noms historique (pas de doublon avec un import 1.x)');
  // Tobin HQ : le résumé de session (resumeFR) n'est plus perdu (R3)
  const tob = JSON.parse(fs.readFileSync(new URL('../fixtures/tobinhq-backup.json', import.meta.url)));
  await P.julien.post(`${B}/import/tobinhq`, { backup: tob, character: false });
  const ses = (await P.julien.get(`${B}/entries?type=session&owner=me&full=1`)).body.items[0];
  assert.match(ses.body, /subspace/);
  // compte anglais : registres nommés en anglais
  const hugo = await srv.userClient('hugo');
  await hugo.patch('/api/me', { lang: 'en' });
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  await hugo.post(`/api/invites/${inv.token}/accept`, {});
  await hugo.post(`${B}/import/hq`, { backup: MB(), character: false });
  const cols = (await hugo.get(`${B}/entries?type=collection&owner=me`)).body.items.map((c) => c.title).sort();
  assert.deepEqual(cols, ['Bakery log', 'Bread given']);
  // invité : rien
  assert.equal((await P.guest.post(`${B}/import/hq`, { backup: MB() })).status, 403);
});

// ------------------------------------------------------------ Claude dans l'appli : fiche calculée (R6)
test('IA dans l’appli : valeurs calculées, réserves et registres du joueur, jamais ceux d’un autre ; aucune marque', async () => {
  const calls = [];
  srv.ctx.aiFactory = () => ({ messages: { create: async (p) => { calls.push(p); return { content: [{ type: 'text', text: 'ok' }], model: p.model, usage: {}, stop_reason: 'end_turn' }; } } });
  await P.julien.put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234' });
  const sheet = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet;
  sheet.weapons = [{ id: 'w1', name: 'Dague', nameEn: 'Dagger', die: '1d4', ability: 'finesse', props: 'Finesse, Light, Thrown', type: 'Piercing' }];
  sheet.resources = { ...(sheet.resources || {}), pain: { name: 'Pain', nameEn: 'Bread', kind: 'stock', max: 6, used: 1, recover: 'manual' } };
  await P.julien.put(`${B}/characters/${tobin}/sheet`, { sheet });
  const col = (await P.julien.post(`${B}/entries`, { type: 'collection', title: 'Registre des chaussures gauches', data: { fields: ['piece'] } })).body;
  await P.julien.post(`${B}/entries`, { type: 'collection_item', title: 'Botte du bailli', parentId: col.id });
  await P.remy.post(`${B}/entries`, { type: 'collection', title: 'Registre secret de Rémy', data: { fields: ['x'] } });
  const r = await P.julien.post(`${B}/ai`, { mode: 'turn', input: 'Que faire ?' });
  assert.equal(r.status, 200, r.text);
  const sys = calls.at(-1).system;
  const comp = JSON.parse(/<computed_values[^>]*>\n([\s\S]*?)\n<\/computed_values>/.exec(sys)[1]);
  assert.equal(typeof comp.ac, 'number'); assert.equal(typeof comp.speed, 'number'); assert.equal(typeof comp.initiative, 'number');
  const dag = comp.attacks.find((a) => a.name === 'Dagger');
  assert.equal(typeof dag.toHit, 'number'); assert.match(dag.damage, /^1d4/);
  assert.ok(comp.resources.length > 0);
  assert.match(sys, /reserve Bread: 5 \(gauge 6\)/);
  assert.match(sys, /register "Registre des chaussures gauches": 1 item\(s\), latest: Botte du bailli/);
  assert.ok(!sys.includes('Registre secret de Rémy'), 'jamais le registre d’un autre');
  assert.ok(!/Dungeons|D&D|Player's Handbook/.test(sys), 'aucune marque');
  delete srv.ctx.aiFactory;
});

// ------------------------------------------------------------ connecteur Claude bilingue (F1) et QA B-19, B-27
test('connecteur : descriptions des outils et des modèles dans la langue du compte ; types SRD anglais ; libellés justes', async () => {
  const { tokens: tj } = await connectAs(srv, 'julien');
  const fr = await mcpClient(srv.base, tj.access_token);
  const { tools } = await fr.listTools();
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.match(by.whoami.description, /^L’utilisateur connecté/);
  assert.match(by.search.inputSchema.properties.q.description, /Mots \(français ou anglais\)/);
  assert.match(by.character_action.description, /règles 2024, SRD 5\.2\.1/);
  assert.match(fr.getInstructions(), /West Marches/);
  const { prompts } = await fr.listPrompts();
  assert.match(prompts.find((p) => p.name === 'session_recap').description, /^Rédige le résumé/);
  for (const t of tools) assert.ok(!/\bD&D\b|Dungeons/.test(t.description + JSON.stringify(t.inputSchema)), t.name);
  assert.ok(!/\bD&D\b|Dungeons/.test(fr.getInstructions()));
  // B-19 : avantage demandé + Empoisonné → libellé qui dit que les deux s'annulent
  await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'condition', args: { name: 'poisoned' } });
  const roll = textOf(await fr.callTool({ name: 'roll_dice', arguments: { character_id: tobin, check: 'skill', check_id: 'stealth', advantage: true } }));
  assert.match(roll, /Advantage \(Avantage\).*\+ Disadvantage \(Désavantage\) : Poisoned \(Empoisonné\).*s’annulent/);
  assert.match(roll, /1d20\+\d+ →/, 'un seul d20');
  const plain = textOf(await fr.callTool({ name: 'roll_dice', arguments: { character_id: tobin, check: 'skill', check_id: 'stealth' } }));
  assert.match(plain, /Disadvantage \(Désavantage\) : Poisoned \(Empoisonné\)/);
  // B-27 : typographie et tournures
  const camps = textOf(await fr.callTool({ name: 'whoami', arguments: { members: true } })); // 4.3 : list_campaigns regroupé dans whoami
  assert.match(camps, /rôle : joueur/); assert.ok(!/\S: /.test(camps.replace(/https?:\/\//g, '')), camps);
  const act = textOf(await fr.callTool({ name: 'recent_activity', arguments: { limit: 30 } }));
  assert.match(act, /julien a mis à jour la fiche de Tobin/i);
  assert.ok(!/action de jeu sur personnage/.test(act), act);
  await fr.close();
  // compte anglais : tout en anglais, types SRD anglais acceptés
  await P.remy.patch('/api/me', { lang: 'en' });
  const { tokens: tr } = await connectAs(srv, 'remy');
  const en = await mcpClient(srv.base, tr.access_token);
  const enTools = (await en.listTools()).tools;
  for (const t of enTools) {
    const leaks = frenchLeaks(t.description + ' ' + JSON.stringify(t.inputSchema), ['entry:<id>', 'sort', 'monstre', 'objet', 'equipement', 'glossaire', 'etat', 'regle', 'outil', 'aptitude', 'sousclasse', 'don', 'espece', 'maitrise', 'propriete', 'classe']);
    assert.deepEqual(leaks, [], `${t.name} : ${leaks.join(' | ')}`);
  }
  assert.match(enTools.find((t) => t.name === 'srd_lookup').description, /Kinds: spell, monster, magic-item/);
  const look = await en.callTool({ name: 'srd_lookup', arguments: { q: 'Fireball', kind: 'spell' } });
  assert.ok(!look.isError, textOf(look));
  if (!/No match/.test(textOf(look))) {
    assert.match(textOf(look), /kind `spell`/);
    const id = /id `([^`]+)`/.exec(textOf(look))[1];
    const rec = await en.callTool({ name: 'srd_get', arguments: { kind: 'spell', id } });
    assert.ok(!rec.isError, textOf(rec));
  }
  await en.close();
  await P.remy.patch('/api/me', { lang: 'fr' });
});

// ------------------------------------------------------------ QA B-02 : seuls les échecs comptent
test('limite de connexion : les connexions réussies ne comptent pas ; les échecs, par adresse et par compte', async () => {
  const s2 = await startServer({ LOGIN_RATE_LIMIT: '3', LOGIN_ACCOUNT_LIMIT: '4', TRUST_PROXY: '1' });
  try {
    for (const n of ['ana', 'ben', 'cid', 'dan', 'eve']) (await import('../../server/services/users.js')).createUser(s2.ctx, { username: n, password: 'motdepasse-solide' });
    const login = (u, p, ip = '10.0.0.1') => s2.client().post('/api/auth/login', { username: u, password: p }, { 'x-forwarded-for': ip });
    // une table entière derrière la même box : 12 connexions réussies d'affilée
    for (let i = 0; i < 12; i++) assert.equal((await login(['ana', 'ben', 'cid', 'dan', 'eve'][i % 5], 'motdepasse-solide')).status, 200, `connexion ${i + 1}`);
    // trois échecs depuis une adresse : la quatrième tentative (même juste) attend
    for (let i = 0; i < 3; i++) assert.equal((await login('ana', 'faux-mot-de-passe', '10.0.0.2')).status, 401);
    assert.equal((await login('ana', 'motdepasse-solide', '10.0.0.2')).status, 429);
    assert.equal((await login('ben', 'motdepasse-solide', '10.0.0.1')).status, 200, 'les autres adresses ne sont pas touchées');
    // bourrage réparti sur plusieurs adresses contre un compte : bloqué au 4e échec (LOGIN_ACCOUNT_LIMIT), même juste
    for (let i = 0; i < 4; i++) assert.equal((await login('cid', 'faux', `10.1.0.${i}`)).status, 401);
    const locked = await login('cid', 'motdepasse-solide', '10.2.0.1');
    assert.equal(locked.status, 429); assert.equal(locked.body.error.code, 'rate_limited');
    assert.equal((await login('dan', 'motdepasse-solide', '10.2.0.2')).status, 200, 'un autre compte n’est pas touché');
    // un compte inconnu se comporte de la même façon (pas d'énumération)
    for (let i = 0; i < 4; i++) assert.equal((await login('fantome', 'x', `10.3.0.${i}`)).status, 401);
    assert.equal((await login('fantome', 'x', '10.3.1.0')).status, 429);
    // une connexion réussie remet le compteur du compte à zéro
    for (let i = 0; i < 3; i++) await login('eve', 'faux', `10.4.0.${i}`);
    assert.equal((await login('eve', 'motdepasse-solide', '10.4.1.0')).status, 200);
    for (let i = 0; i < 3; i++) assert.equal((await login('eve', 'faux', `10.4.2.${i}`)).status, 401);
  } finally { await s2.close(); }
});

// ------------------------------------------------------------ QA B-15 : invitation « compte seul » et administrateur
test('invitations : l’aperçu distingue compte seul, administrateur et adhésion à une campagne', async () => {
  const a = (await P.gm.post('/api/admin/invites', { makeAdmin: true, confirm: true })).body;
  assert.deepEqual((await srv.client().get(`/api/invites/${a.token}`)).body, { campaignName: null, role: 'player', accountOnly: true, admin: true });
  const g = (await P.gm.post(`${B}/invites`, { role: 'guest' })).body;
  assert.deepEqual((await srv.client().get(`/api/invites/${g.token}`)).body, { campaignName: 'Mages de Toulouse', role: 'guest', accountOnly: false, admin: false });
});
