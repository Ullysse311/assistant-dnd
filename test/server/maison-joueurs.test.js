// 4.1 (contenu manquant à la création) : un joueur crée le contenu maison qui manque à son personnage (sort, sous-classe,
// don, espèce, historique), publié d'office ; il ne modifie ou ne retire que le sien ; import d'un fichier préparé par
// son Claude (genres permis, ajout seulement, 40 fiches au plus) ; le MJ est prévenu, garde la main et peut couper la
// possibilité (settings.maisonJoueurs = false) ; organisateurs d'une campagne tenue par les joueurs : tout le contenu.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, H;
const SUB = { n: 'Way of the Lantern', fr: 'Voie de la lanterne', cls: 'Monk', sum: 'Light in the dark.', f: [{ n: 'Lantern Step', lv: 3, d: 'Bonus Action: shed light.' }], res: [{ n: 'Glow', max: 'pb', rec: 'long', lv: 3 }] };
const SPELL = { n: 'Lantern Flare', lvl: 1, sch: 'Evocation', ct: 'Action', rng: '30 feet', cmp: 'V S', dur: 'Instantaneous', cls: ['Wizard'], d: 'A flare of light.' };
before(async () => {
  srv = await startServer();
  P = await party(srv);
  H = (p = '') => `/api/campaigns/${P.cid}/homebrew${p}`;
});
after(async () => { await srv.close(); });
const notifs = async (c) => (await c.get(`/api/notifications?campaign=${P.cid}&limit=200`)).body.items;

test('un joueur crée sa fiche, publiée d’office ; le MJ est prévenu et voit l’auteur', async () => {
  const r = await P.julien.post(H(), { kind: 'sousclasse', data: SUB, published: false });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.published, true, 'publiée même si le joueur demande un brouillon');
  assert.equal(r.body.createdBy, P.julien.user.id);
  assert.equal(r.body.byName, 'julien');
  const seen = (await P.remy.get(H())).body.items.find((x) => x.id === r.body.id);
  assert.ok(seen, 'les autres membres la voient');
  const n = (await notifs(P.gm)).find((x) => x.kind === 'homebrew_player');
  assert.ok(n, 'le MJ est prévenu');
  assert.equal(n.payload.ref, 'hb-way-of-the-lantern');
  assert.ok(!(await notifs(P.remy)).some((x) => x.kind === 'homebrew_player'), 'pas les autres joueurs');
  const ref = (await P.gm.get(`/api/campaigns/${P.cid}/reference/sousclasse/hb-way-of-the-lantern`)).body;
  assert.equal(ref.homebrew.by, 'julien');
});

test('genres permis seulement ; ses fiches seulement ; le MJ garde la main', async () => {
  for (const kind of ['monstre', 'objet', 'equipement', 'classe', 'regle']) assert.equal((await P.julien.post(H(), { kind, data: { n: `Essai ${kind}` } })).status, 403, kind);
  assert.equal((await P.guest.post(H(), { kind: 'sort', data: SPELL })).status, 403, 'un invité ne crée rien');
  const mine = (await P.julien.post(H(), { kind: 'sort', data: SPELL })).body;
  const up = await P.julien.patch(H(`/${mine.id}`), { data: { ...SPELL, lvl: 2 }, published: false });
  assert.equal(up.status, 200, up.text);
  assert.equal(up.body.data.lvl, 2);
  assert.equal(up.body.published, true, 'un joueur ne la passe pas en brouillon');
  assert.equal((await P.remy.patch(H(`/${mine.id}`), { data: SPELL })).status, 403, 'pas la fiche d’un autre');
  assert.equal((await P.remy.del(H(`/${mine.id}`))).status, 403);
  const gmEdit = await P.gm.patch(H(`/${mine.id}`), { data: { ...SPELL, lvl: 3 } });
  assert.equal(gmEdit.status, 200);
  const gmMade = (await P.gm.post(H(), { kind: 'don', data: { n: 'GM Feat', ty: 'general' } })).body;
  assert.equal((await P.julien.del(H(`/${gmMade.id}`))).status, 403, 'pas une fiche du MJ');
  assert.equal((await P.julien.del(H(`/${mine.id}`))).status, 200, 'la sienne, oui');
  assert.equal((await P.julien.get(H('/export'))).status, 403, 'l’export reste au MJ');
});

test('import d’un fichier préparé par son Claude : genres permis, ajout seulement, tout ou rien', async () => {
  const bad = await P.julien.post(H('/import'), { format: 'grimoire-homebrew', items: [{ kind: 'don', data: { n: 'Lamp Bearer', ty: 'Origin' } }, { kind: 'monstre', data: { n: 'Moth' } }] });
  assert.equal(bad.status, 403);
  assert.match(bad.body.error.message, /n° 2/);
  const tooMany = await P.julien.post(H('/import'), { items: Array.from({ length: 41 }, (_, i) => ({ kind: 'don', data: { n: `Feat ${i}` } })) });
  assert.equal(tooMany.status, 400);
  const ok = await P.julien.post(H('/import'), { format: 'grimoire-homebrew', version: 1, mode: 'replace', items: [
    { kind: 'don', data: { n: 'Lamp Bearer', ty: 'Origin', d: 'You carry a lamp.' }, published: false },
    { kind: 'historique', data: { n: 'Lamplighter', tr: [{ n: 'Ability Scores', d: 'Dexterity, Wisdom, Charisma' }] } },
    { kind: 'espece', data: { n: 'Glowkin', sz: 'Small', spd: 30, tr: [{ n: 'Glow', d: 'You shed dim light.' }] } },
  ] });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.created, 3);
  assert.deepEqual(ok.body.items.map((x) => x.ref), ['hb-lamp-bearer', 'hb-lamplighter', 'hb-glowkin']);
  const all = (await P.remy.get(H())).body.items;
  assert.ok(all.find((x) => x.ref === 'hb-lamp-bearer')?.published, 'publiée d’office');
  const again = await P.julien.post(H('/import'), { mode: 'replace', items: [{ kind: 'don', data: { n: 'Lamp Bearer', d: 'Changed.' } }] });
  assert.equal(again.body.created, 1, 'un joueur ajoute, il ne remplace jamais');
  assert.equal(again.body.replaced, 0);
  const n = (await notifs(P.gm)).find((x) => x.kind === 'homebrew_player' && x.payload.count === 3);
  assert.ok(n, 'une seule notification pour l’import');
});

test('le MJ coupe la possibilité (settings.maisonJoueurs = false)', async () => {
  const off = await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { maisonJoueurs: false } });
  assert.equal(off.status, 200, off.text);
  assert.equal((await P.julien.post(H(), { kind: 'sort', data: { ...SPELL, n: 'Off Spell' } })).status, 403);
  assert.equal((await P.julien.post(H('/import'), { items: [{ kind: 'sort', data: { ...SPELL, n: 'Off Spell' } }] })).status, 403);
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { maisonJoueurs: true } });
  assert.equal((await P.julien.post(H(), { kind: 'sort', data: { ...SPELL, n: 'On Spell' } })).status, 201);
});
