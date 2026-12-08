// 3.1 (lot 5, chantier heros-prestige) : boîte à dés (VP38) enregistrée dans les préférences du compte et vue par les
// autres comme l'apparence des dés d'avant ; cosmétiques gagnés en jouant (VP39).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
});
after(async () => { await srv.close(); });

const lookOf = async (client, userId) => (await client.get(`${B}/dice/looks`)).body.items.find((x) => x.userId === userId)?.look;

// ------------------------------------------------------------ VP38 : boîte à dés
test('boîte à dés : le jeu actif devient l’apparence vue par les autres ; une apparence envoyée seule met à jour le jeu actif', async () => {
  const prefsOf = async () => (await P.julien.get('/api/me')).body.user.prefs;
  const uid = (await P.julien.get('/api/me')).body.user.id;
  // apparence d'avant la 3.1 : toujours acceptée telle quelle
  let r = await P.julien.patch('/api/me', { prefs: { diceLook: { color: '#2e86c1', style: 'marble' } } });
  assert.equal(r.status, 200);
  assert.equal((await lookOf(P.remy, uid)).style, 'marble');
  // une boîte de deux jeux, le second actif (avec les champs de l'atelier)
  const box = { sets: [{ id: 'jeu1rouge', name: 'Rouge', look: { color: '#c0392b', style: 'metal' } }, { id: 'jeu2nuit', name: 'Nuit', look: { color: '#1b2a4a', color2: '#e8d38a', style: 'starry', engrave: 'raised', symbol: 'moon', trail: 'stars' } }], active: 'jeu2nuit' };
  r = await P.julien.patch('/api/me', { prefs: { diceBox: box } });
  assert.equal(r.status, 200);
  let seen = await lookOf(P.remy, uid);
  assert.equal(seen.color, '#1b2a4a'); assert.equal(seen.style, 'starry'); assert.equal(seen.symbol, 'moon'); assert.equal(seen.trail, 'stars'); assert.equal(seen.color2, '#e8d38a'); assert.equal(seen.engrave, 'raised');
  // changer de jeu actif : les autres voient l'autre jeu
  r = await P.julien.patch('/api/me', { prefs: { diceBox: { ...box, active: 'jeu1rouge' } } });
  seen = await lookOf(P.remy, uid);
  assert.equal(seen.color, '#c0392b'); assert.equal(seen.style, 'metal'); assert.equal(seen.symbol, 'none');
  // ancien client (apparence seule) : le jeu actif suit
  r = await P.julien.patch('/api/me', { prefs: { diceLook: { color: '#00aa55', style: 'glass' } } });
  const p = await prefsOf();
  assert.equal(p.diceBox.sets.find((x) => x.id === 'jeu1rouge').look.style, 'glass');
  assert.equal(p.diceBox.sets.find((x) => x.id === 'jeu2nuit').look.symbol, 'moon', 'l’autre jeu ne bouge pas');
  // valeurs fausses retirées par le serveur ; boîte effacée : l'apparence reste
  r = await P.julien.patch('/api/me', { prefs: { diceBox: { sets: [{ id: 'x', look: {} }, { id: 'okokok', name: 'A'.repeat(90), look: { symbol: '<script>', style: 'glass' } }], active: 'okokok' } } });
  const b2 = (await prefsOf()).diceBox;
  assert.equal(b2.sets.length, 1); assert.equal(b2.sets[0].name.length, 40); assert.deepEqual(b2.sets[0].look, { style: 'glass' });
  r = await P.julien.patch('/api/me', { prefs: { diceBox: null } });
  assert.equal((await prefsOf()).diceBox, null);
  assert.equal((await lookOf(P.remy, uid)).style, 'glass');
});

// ------------------------------------------------------------ VP39 : cosmétiques gagnés en jouant
test('vitrine : rien avant le premier succès ; débloqué par une session jouée ; seul le joueur choisit ; la fiche ne l’écrit pas', async () => {
  let st = (await P.julien.get(`${B}/prestige`)).body;
  assert.deepEqual(st.unlocked.titles, []); assert.deepEqual(st.unlocked.auras, []);
  assert.ok(st.catalogue.frames.length >= 6 && st.catalogue.titles.every((c) => c.by && c.earned === false));
  assert.equal(st.titles, undefined, 'les titres maison de la campagne : MJ seulement');
  const C = `${B}/characters`;
  const ch = (await P.julien.post(C, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 10, max: 30, temp: 0 }, classes: [{ id: 'rogue', level: 3 }] }, shareGroup: 'status' })).body;
  let r = await P.julien.put(`${C}/${ch.id}/vitrine`, { title: 'recrue' });
  assert.equal(r.status, 400); assert.equal(r.body.error.code, 'locked'); assert.equal(r.body.error.genre, 'titles');
  // une session jouée : « recrue » et l'aura « braise »
  assert.equal((await P.gm.post(`${B}/sessions`, { title: 'Première' })).status, 201);
  st = (await P.julien.get(`${B}/prestige`)).body;
  assert.ok(st.unlocked.titles.includes('recrue')); assert.ok(st.unlocked.auras.includes('braise'));
  assert.ok(st.names['sessions-1']);
  assert.deepEqual(st.characters.map((c) => c.id), [ch.id]);
  r = await P.julien.put(`${C}/${ch.id}/vitrine`, { title: 'recrue', aura: 'braise', frame: '' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.vitrine, { frame: null, aura: 'braise', title: 'recrue', titleText: null });
  // un autre joueur voit la vitrine (partage « état ») mais ne la change pas
  assert.equal((await P.remy.get(`${C}/${ch.id}`)).body.vitrine.title, 'recrue');
  assert.equal((await P.remy.put(`${C}/${ch.id}/vitrine`, { title: '' })).status, 403);
  assert.equal((await P.gm.put(`${C}/${ch.id}/vitrine`, { title: '' })).status, 403);
  // fiche envoyée avec une vitrine inventée : la vitrine enregistrée reste
  const full = (await P.julien.get(`${C}/${ch.id}`)).body;
  r = await P.julien.put(`${C}/${ch.id}/sheet`, { sheet: { ...full.sheet, vitrine: { frame: 'astres', aura: 'or', title: 'legende' } } });
  assert.ok([200, 201].includes(r.status), `fiche enregistrée (${r.status})`);
  assert.deepEqual((await P.julien.get(`${C}/${ch.id}`)).body.sheet.vitrine, { aura: 'braise', title: 'recrue' });
  // ce qui n'est pas débloqué est refusé
  assert.equal((await P.julien.put(`${C}/${ch.id}/vitrine`, { frame: 'astres' })).status, 400);
  // annulable comme toute modification de la fiche
  assert.equal((await P.julien.put(`${C}/${ch.id}/vitrine`, { title: 'recrue', aura: '' })).status, 200);
  assert.equal((await P.julien.post(`${C}/${ch.id}/undo`, {})).status, 200);
  assert.equal((await P.julien.get(`${C}/${ch.id}`)).body.vitrine.aura, 'braise');
});

test('titre maison : créé et accordé par le MJ seulement ; un titre écrit par un joueur ne compte pas ; retiré, il quitte la vitrine', async () => {
  const C = `${B}/characters`;
  const ch = (await P.julien.get(`${C}?owner=me`)).body.items.find((c) => c.name === 'Tobin');
  assert.equal((await P.julien.post(`${B}/prestige/titles`, { text: 'Roi du monde', chars: [ch.id] })).status, 403);
  const bad = await P.gm.post(`${B}/prestige/titles`, { text: '', chars: [ch.id] });
  assert.equal(bad.status, 400);
  const t = await P.gm.post(`${B}/prestige/titles`, { text: 'Pourfendeur de crabes', chars: [ch.id, 'inconnu00000'] });
  assert.equal(t.status, 201); assert.deepEqual(t.body.chars, [ch.id]);
  assert.deepEqual((await P.gm.get(`${B}/prestige`)).body.titles.map((x) => x.text), ['Pourfendeur de crabes']);
  // titre « maison » écrit par un joueur dans une entrée : jamais reconnu
  const fake = await P.julien.post(`${B}/entries`, { type: 'achievement', title: 'Empereur', visibility: 'group', data: { kind: 'title', chars: [ch.id] } });
  assert.equal(fake.status, 201);
  const mine = (await P.julien.get(`${B}/prestige`)).body.characters.find((c) => c.id === ch.id);
  assert.deepEqual(mine.maison, [{ id: `gm:${t.body.id}`, text: 'Pourfendeur de crabes' }]);
  assert.equal((await P.julien.put(`${C}/${ch.id}/vitrine`, { title: `gm:${fake.body.id}` })).status, 400);
  const r = await P.julien.put(`${C}/${ch.id}/vitrine`, { title: `gm:${t.body.id}` });
  assert.equal(r.status, 200); assert.equal(r.body.vitrine.titleText, 'Pourfendeur de crabes');
  // renommé : le texte suit ; retiré : la vitrine le perd
  assert.equal((await P.gm.put(`${B}/prestige/titles/${t.body.id}`, { text: 'Fléau des crabes' })).status, 200);
  assert.equal((await P.remy.get(`${C}/${ch.id}`)).body.vitrine.titleText, 'Fléau des crabes');
  assert.equal((await P.julien.put(`${B}/prestige/titles/${t.body.id}`, { chars: [] })).status, 403);
  assert.equal((await P.gm.put(`${B}/prestige/titles/${t.body.id}`, { chars: [] })).status, 200);
  const after = (await P.julien.get(`${C}/${ch.id}`)).body;
  assert.equal(after.vitrine?.title ?? null, null);
  assert.equal((await P.gm.put(`${B}/prestige/titles/${fake.body.id}`, { chars: [] })).status, 404, 'entrée d’un joueur : pas un titre maison');
  // module Trophées éteint : titres maison figés (403 module_off, création comme modification), la lecture dit `off`
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: ['trophees'] } } })).status, 200);
  try {
    for (const r of [await P.gm.post(`${B}/prestige/titles`, { text: 'Hors saison', chars: [] }), await P.gm.put(`${B}/prestige/titles/${t.body.id}`, { text: 'Hors saison' })]) {
      assert.equal(r.status, 403); assert.equal(r.body.error.code, 'module_off');
    }
    assert.equal((await P.julien.put(`${B}/prestige/titles/${t.body.id}`, { text: 'x' })).status, 403, 'un joueur : refusé avant tout');
    assert.equal((await P.julien.get(`${B}/prestige`)).body.off, true);
  } finally { await P.gm.patch(B, { settings: { modules: { off: [] } } }); }
});

test('signature gagnée : montrée aux autres seulement une fois débloquée dans la campagne (20 réussites naturelles publiques)', async () => {
  const { oublierSignatures } = await import('../../server/services/prestige.js');
  const uid = (await P.remy.get('/api/me')).body.user.id;
  await P.remy.patch('/api/me', { prefs: { diceLook: { color: '#aa3300', sig: 'stars' } } });
  oublierSignatures(srv.ctx);
  assert.equal((await lookOf(P.julien, uid)).sig, 'flames', 'pas encore débloquée : la signature par défaut');
  for (let i = 0; i < 20; i++) await P.remy.post(`${B}/dice`, { expr: '1d20', visibility: 'group', given: [20] });
  oublierSignatures(srv.ctx);
  assert.equal((await lookOf(P.julien, uid)).sig, 'stars');
  assert.ok((await P.remy.get(`${B}/prestige`)).body.unlocked.sigs.includes('stars'));
  // l'historique des jets montre la même apparence
  const hist = (await P.julien.get(`${B}/dice?limit=3`)).body.items.find((x) => x.userId === uid);
  assert.equal(hist.look.sig, 'stars');
});

// ------------------------------------------------------------ VP22 : écho de la montée de niveau à l'écran de table
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function listen(url, cookie) {
  const ctl = new AbortController();
  const res = await fetch(url, { signal: ctl.signal, headers: cookie ? { cookie } : {} });
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* coupé */ } })();
  await pause(60);
  return { text: () => got.join(''), stop: async () => { ctl.abort(); await pump; } };
}
test('niveau gagné : l’écran de table reçoit nom et niveau si le joueur partage l’état de sa fiche, rien de plus sinon ; jamais les joueurs', async () => {
  const tok = (await P.gm.post(`${B}/display-tokens`, { label: 'Salon' })).body.token;
  const ecran = await listen(`${srv.base}/api/display/${tok}/events`);
  const joueur = await listen(`${srv.base}${B}/events`, P.julien.cookie);
  const C = `${B}/characters`;
  const monter = async (id, to) => {
    await P.remy.post(`${C}/${id}/actions`, { action: 'damage', args: { amount: 1 } });
    await pause(40);
    srv.ctx.db.prepare("UPDATE characters SET sheet = json_set(sheet, '$.level', ?) WHERE id = ?").run(to, id);
    await P.remy.post(`${C}/${id}/actions`, { action: 'heal', args: { amount: 1 } });
    await pause(80);
  };
  const ouvert = (await P.remy.post(C, { name: 'Ysolde', shareGroup: 'status', sheet: { name: 'Ysolde', level: 4, hp: { current: 20, max: 20, temp: 0 } } })).body.id;
  const secret = (await P.remy.post(C, { name: 'Nom Secret', shareGroup: 'name', sheet: { name: 'Nom Secret', level: 2, hp: { current: 12, max: 12, temp: 0 } } })).body.id;
  await monter(ouvert, 5);
  await monter(secret, 3);
  await ecran.stop(); await joueur.stop();
  const stings = ecran.text().split('\n').filter((l) => l.includes('"sting"'));
  assert.equal(stings.length, 2, ecran.text());
  assert.match(stings[0], /"hero":\{"name":"Ysolde","level":5\}/);
  assert.ok(!stings[1].includes('hero') && !stings[1].includes('Nom Secret') && !stings[1].includes('"level":3'), 'nom seul : bannière anonyme');
  assert.ok(!joueur.text().includes('"sting"'));
});

// ------------------------------------------------------------ VP24 : stèle du Panthéon
test('stèle du Panthéon : la vitrine suit le partage (état : oui ; nom : non) ; ni PV ni jets contre la mort', async () => {
  const C = `${B}/characters`;
  const mk = async (name, shareGroup) => (await P.remy.post(C, { name, shareGroup, sheet: { name, level: 3, hp: { current: 0, max: 20, temp: 0 }, deathSaves: { success: 1, failure: 3, stable: false } } })).body.id;
  const vu = await mk('Gisèle', 'status');
  const cache = await mk('Anonyme', 'name');
  for (const id of [vu, cache]) {
    srv.ctx.db.prepare("UPDATE characters SET sheet = json_set(sheet, '$.vitrine', json(?)) WHERE id = ?").run(JSON.stringify({ aura: 'braise', title: 'recrue' }), id);
    assert.equal((await P.remy.patch(`${C}/${id}`, { status: 'dead', epitaph: 'Repose.' })).status, 200);
  }
  const items = (await P.julien.get(`${B}/pantheon`)).body.items;
  const a = items.find((x) => x.id === vu);
  const b = items.find((x) => x.id === cache);
  assert.deepEqual(a.vitrine, { frame: null, aura: 'braise', title: 'recrue', titleText: null });
  assert.equal(a.level, 3);
  assert.equal(b.vitrine, undefined); assert.equal(b.level, undefined);
  assert.equal(b.epitaph, 'Repose.', 'l’épitaphe est écrite pour le Panthéon');
  for (const x of [a, b]) for (const k of ['sheet', 'hp', 'deathSaves', 'hpState', 'deeds']) assert.equal(x[k], undefined, k);
  // le joueur du personnage voit ses exploits
  assert.ok(Array.isArray((await P.remy.get(`${B}/pantheon`)).body.items.find((x) => x.id === vu).deeds));
});

// ------------------------------------------------------------ JO7 : tableau de bord personnel
test('tableau de bord : mes jets seulement (secrets compris), jamais ceux des autres ; dégâts reçus de mes personnages', async () => {
  const C = `${B}/characters`;
  const mine = (await P.julien.post(C, { name: 'Brin', sheet: { name: 'Brin', hp: { current: 20, max: 20, temp: 0 }, classes: [{ id: 'fighter', level: 2 }] } })).body.id;
  const before = (await P.julien.get(`${B}/me/stats`)).body;
  const remyAvant = (await P.remy.get(`${B}/me/stats`)).body;
  for (const visibility of ['private', 'gm', 'group']) assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', visibility, given: [20], characterId: mine })).status, 201);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '2d6', visibility: 'group', dice: [6, 6], kind: 'damage', characterId: mine })).status, 201);
  for (let i = 0; i < 3; i++) await P.remy.post(`${B}/dice`, { expr: '1d20', visibility: 'group', given: [1] });
  await P.julien.post(`${C}/${mine}/actions`, { action: 'damage', args: { amount: 7 } });
  await P.julien.post(`${C}/${mine}/actions`, { action: 'heal', args: { amount: 3 } });
  const r = await P.julien.get(`${B}/me/stats`);
  assert.equal(r.status, 200);
  const s = r.body;
  assert.equal(s.jets - before.jets, 4, 'mes quatre jets, le secret au MJ compris ; aucun de rémy');
  assert.equal(s.crits.nat20 - before.crits.nat20, 3); assert.equal(s.crits.nat1 - before.crits.nat1, 0);
  assert.equal(s.degats.inflige - before.degats.inflige, 12);
  assert.ok(s.des.find((d) => d.f === 6).n >= 2);
  // un seul personnage
  const one = (await P.julien.get(`${B}/me/stats?character=${mine}`)).body;
  assert.deepEqual([one.character, one.jets, one.degats.recus, one.degats.soins], [mine, 4, 7, 3]);
  assert.ok(one.characters.some((c) => c.id === mine));
  // rémy ne voit que ses jets ; le personnage de julien ne compte pas chez lui
  const rs = (await P.remy.get(`${B}/me/stats?character=${mine}`)).body;
  assert.equal(rs.character, null); assert.ok(!rs.characters.some((c) => c.id === mine));
  const ra = (await P.remy.get(`${B}/me/stats`)).body;
  assert.deepEqual([ra.jets - remyAvant.jets, ra.crits.nat20 - remyAvant.crits.nat20, ra.crits.nat1 - remyAvant.crits.nat1], [3, 0, 3]);
  assert.equal((await P.julien.get(`${B}/me/stats?days=0`)).status, 400);
});

// ------------------------------------------------------------ JO6 : mode débutant (préférence du compte)
test('mode débutant : préférence du compte, booléen seulement, gardée d’un appareil à l’autre', async () => {
  const prefsOf = async () => (await P.remy.get('/api/me')).body.user.prefs;
  let r = await P.remy.patch('/api/me', { prefs: { beginner: true } });
  assert.equal(r.status, 200);
  assert.equal((await prefsOf()).beginner, true);
  r = await P.remy.patch('/api/me', { prefs: { beginner: 'oui' } });
  assert.equal(r.status, 200);
  assert.equal((await prefsOf()).beginner, false, 'une valeur qui n’est pas vrai coupe le mode');
  r = await P.remy.patch('/api/me', { prefs: { beginner: true, oneHand: true } });
  assert.equal((await prefsOf()).beginner, true);
  r = await P.remy.patch('/api/me', { prefs: { oneHand: false } });
  assert.equal((await prefsOf()).beginner, true, 'un autre réglage ne le coupe pas');
  await P.remy.patch('/api/me', { prefs: { beginner: false } });
});
