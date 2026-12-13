// Contenu maison de la campagne (version de règles personnalisée) : écriture réservée au MJ, lecture par les membres
// (brouillons : MJ), validation bornée par genre, import tout-ou-rien, export, référence fusionnée (compendium,
// recherche, connecteur), genres « maison seulement », statistiques des monstres maison selon le réglage du MJ.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

let srv, P, H;
const SPELL = { n: 'Ember Lance', fr: 'Lance de braise', lvl: 2, sch: 'Evocation', schfr: 'Évocation', ct: 'Action', rng: '60 feet', cmp: 'V S', dur: 'Instantaneous', cls: ['Wizard'], d: 'A lance of embers. **4d6** Fire damage.' };
const MONSTER = { n: 'Mill Wight', fr: 'Âme du moulin', sz: 'Medium', ty: 'undead', al: 'neutral evil', ac: 14, hp: 45, hd: '6d8 + 18', spd: '30 ft.', ab: [15, 14, 16, 10, 13, 15], cr: '3', tr: [['Sunlight Sensitivity', 'Disadvantage in sunlight.']], ac_: [['Claw', 'Melee Attack Roll: +4, reach 5 ft. Hit: 6 (1d8 + 2) Slashing damage.']] };
before(async () => {
  srv = await startServer();
  P = await party(srv);
  H = (p = '') => `/api/campaigns/${P.cid}/homebrew${p}`;
});
after(async () => { await srv.close(); });

test('écriture : MJ (joueur : ses propres fiches de certains genres) ; lecture : membres, brouillons au MJ', async () => {
  // 4.1 : un joueur crée des sorts, sous-classes, dons, espèces, historiques (test/server/maison-joueurs.test.js), pas le reste
  assert.equal((await P.julien.post(H(), { kind: 'objet', data: { n: 'Player Blade', rar: 'Rare' } })).status, 403);
  assert.equal((await P.guest.post(H(), { kind: 'sort', data: SPELL })).status, 403);
  const s = await P.gm.post(H(), { kind: 'sort', data: SPELL });
  assert.equal(s.status, 201, s.text);
  assert.equal(s.body.ref, 'hb-ember-lance');
  assert.equal(s.body.data.lvl, 2);
  const draft = (await P.gm.post(H(), { kind: 'objet', data: { n: 'Secret Blade', rar: 'Rare', att: true, d: 'Surprise.' }, published: false })).body;
  const seenByPlayer = (await P.julien.get(H())).body.items.map((x) => x.ref);
  assert.ok(seenByPlayer.includes('hb-ember-lance') && !seenByPlayer.includes('hb-secret-blade'), seenByPlayer.join(' '));
  assert.equal((await P.julien.get(H(`/${draft.id}`))).status, 404);
  assert.equal((await P.gm.get(H(`/${draft.id}`))).status, 200);
  assert.equal((await P.guest.get(H())).status, 200, 'un invité lit le contenu publié');
  // modification avec version, conflit, suppression
  const up = await P.gm.patch(H(`/${s.body.id}`), { data: { ...SPELL, lvl: 3 }, ifVersion: 1 });
  assert.equal(up.body.data.lvl, 3);
  assert.equal((await P.gm.patch(H(`/${s.body.id}`), { data: SPELL, ifVersion: 1 })).status, 409);
  assert.equal((await P.julien.del(H(`/${draft.id}`))).status, 403);
  assert.equal((await P.gm.del(H(`/${draft.id}`))).status, 200);
});

test('validation bornée par genre (champs inconnus retirés, valeurs refusées)', async () => {
  assert.equal((await P.gm.post(H(), { kind: 'sort', data: { ...SPELL, lvl: 12 } })).status, 400);
  assert.equal((await P.gm.post(H(), { kind: 'monstre', data: { ...MONSTER, cr: 7.5 } })).status, 400);
  assert.equal((await P.gm.post(H(), { kind: 'monstre', data: { ...MONSTER, ab: [1, 2, 3] } })).status, 400);
  assert.equal((await P.gm.post(H(), { kind: 'inconnu', data: SPELL })).status, 400);
  assert.equal((await P.gm.post(H(), { kind: 'sort', data: { ...SPELL, n: '' } })).status, 400);
  const m = (await P.gm.post(H(), { kind: 'monstre', data: { ...MONSTER, script: '<script>', __proto__: { x: 1 } } })).body;
  assert.equal(m.data.script, undefined);
  assert.deepEqual([m.data.cr, m.data.xp, m.data.pb, m.data.init], [3, 700, 2, 2]);
  assert.deepEqual(m.data.tr[0], ['Sunlight Sensitivity', 'Disadvantage in sunlight.']);
});

test('import tout ou rien, remplacement par nom, export au même format', async () => {
  const bad = await P.gm.post(H('/import'), { items: [{ kind: 'don', data: { n: 'Tough Miller' } }, { kind: 'sort', data: { n: 'X', lvl: 99 } }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error.message, /n° 2/);
  assert.ok(!(await P.gm.get(H())).body.items.some((x) => x.data.n === 'Tough Miller'), 'rien d’importé');
  const ok = await P.gm.post(H('/import'), { format: 'grimoire-homebrew', items: [{ kind: 'don', data: { n: 'Tough Miller', ty: 'general', d: '+2 HP per level.' } }, { kind: 'espece', data: { n: 'Mill Gnome', sz: 'Small', spd: 25, tr: [{ n: 'Flour Sense', d: 'You smell bread.' }] } }] });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.created, 2);
  const again = await P.gm.post(H('/import'), { mode: 'replace', items: [{ kind: 'don', data: { n: 'Tough Miller', ty: 'general', d: '+3 HP per level.' } }] });
  assert.deepEqual([again.body.created, again.body.replaced], [0, 1]);
  assert.equal((await P.julien.post(H('/import'), { items: [{ kind: 'objet', data: { n: 'Player Ring' } }] })).status, 403);
  const ex = (await P.gm.get(H('/export'))).body;
  assert.equal(ex.format, 'grimoire-homebrew');
  const feat = ex.items.find((x) => x.data.n === 'Tough Miller');
  assert.equal(feat.data.d, '+3 HP per level.');
  assert.equal(feat.data.id, undefined, 'export réimportable (pas d’identifiant de référence)');
  assert.equal((await P.julien.get(H('/export'))).status, 403);
});

test('référence fusionnée : compendium, recherche de campagne, genres « maison seulement »', async () => {
  const R = (p) => `/api/campaigns/${P.cid}/reference${p}`;
  const s = (await P.julien.get(R('/search?q=ember'))).body.items;
  assert.equal(s[0].id, 'hb-ember-lance');
  assert.ok(s[0].hb);
  const g = (await P.julien.get(R('/sort/hb-ember-lance'))).body;
  assert.equal(g.item.n, 'Ember Lance');
  assert.ok(g.homebrew && g.attribution === null);
  assert.equal((await P.julien.get(R('/sort/fireball'))).body.item.n, 'Fireball', 'la version de règles reste là');
  const camp = (await P.julien.get(`/api/campaigns/${P.cid}/search?q=braise`)).body;
  assert.ok(camp.srd.some((h) => h.id === 'hb-ember-lance'), JSON.stringify(camp.srd));
  // version personnalisée : espèces maison seulement
  assert.equal((await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { homebrewOnly: ['espece', 'nope'] } })).status, 400);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { homebrewOnly: ['espece'] } });
  const sp = (await P.julien.get(R('/search?q=gnome&kind=espece'))).body.items.map((h) => h.id);
  assert.deepEqual(sp, ['hb-mill-gnome']);
  assert.equal((await P.julien.get(R('/espece/dwarf'))).status, 404);
  assert.deepEqual((await P.julien.get(H('/index'))).body.only, ['espece']);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { homebrewOnly: [] } });
});

test('monstres maison : statistiques selon le réglage du MJ ; connecteur Claude', async () => {
  const R = (p) => `/api/campaigns/${P.cid}/reference${p}`;
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'never' } });
  const hidden = (await P.julien.get(R('/monstre/hb-mill-wight'))).body.item;
  assert.ok(hidden.statsHidden && hidden.hp === undefined, JSON.stringify(hidden));
  assert.equal((await P.gm.get(R('/monstre/hb-mill-wight'))).body.item.hp, 45, 'le MJ voit tout');
  assert.equal((await P.julien.get(H('?kind=monstre'))).body.items[0].data.hp, undefined);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'always' } });
  assert.equal((await P.julien.get(R('/monstre/hb-mill-wight'))).body.item.hp, 45);
  const { tokens } = await connectAs(srv, 'julien');
  const m = await mcpClient(srv.base, tokens.access_token);
  try {
    const look = await m.callTool({ name: 'srd_lookup', arguments: { q: 'mill', campaign: P.cid } });
    assert.ok(look.structuredContent.items.some((h) => h.id === 'hb-mill-wight'), textOf(look));
    const get = await m.callTool({ name: 'srd_get', arguments: { kind: 'monstre', id: 'hb-mill-wight', campaign: P.cid } });
    assert.ok(!get.isError, textOf(get));
    assert.match(textOf(get), /Contenu maison de la campagne/);
    assert.doesNotMatch(textOf(get), /Creative Commons/);
  } finally {
    await m.close().catch(() => {});
    await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'revealed' } });
  }
});

test('index du compendium : critères des filtres (« f »), sans FP pour un monstre aux statistiques cachées', async () => {
  const gm = (await P.gm.get(H('/index'))).body.items;
  const spell = gm.find((r) => r.id === 'hb-ember-lance');
  assert.deepEqual(spell.f, { lvl: 3, sch: 'Evocation', schfr: 'Évocation', cls: ['Wizard'], rit: false, conc: false });
  const wight = gm.find((r) => r.id === 'hb-mill-wight');
  assert.deepEqual(wight.f, { cr: 3, ty: 'undead', sz: 'Medium' });
  assert.equal(wight.sub, 'FP 3 · mort-vivant');
  assert.equal(gm.find((r) => r.kind === 'don').f, undefined, 'pas de critères pour les autres genres');
  // joueur, réglage « révélées » (créature non révélée) : ni FP dans le sous-titre ni dans les critères
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'revealed' } });
  const pl = (await P.julien.get(H('/index'))).body.items.find((r) => r.id === 'hb-mill-wight');
  assert.deepEqual(pl.f, { ty: 'undead', sz: 'Medium' });
  assert.equal(pl.sub, 'mort-vivant');
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'always' } });
  assert.equal((await P.julien.get(H('/index'))).body.items.find((r) => r.id === 'hb-mill-wight').f.cr, 3);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { srdStats: 'revealed' } });
});
