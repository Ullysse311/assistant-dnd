// 4.0.2 (accueil-campagnes) : GET /api/me/hall, de quoi habiller chaque carte de l'écran « Campagnes », calculé avec les
// droits du compte dans chacune de ses campagnes : rien d'une campagne dont il n'est pas membre ; rien de privé d'un autre
// joueur (partage de la fiche respecté, notes privées, sessions « MJ ») ; une campagne archivée ou d'essai n'y est pas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';
import { generate, modelToData } from '../../shared/mapgen.js';

let srv, P, B;
const CANARI = 'CANARI-hall-7f3e';
const sheetOf = (name, cls = 'fighter', level = 3) => R.newSheet({ name, species: 'human', classes: [{ id: cls, level }], hp: { max: 28, current: 28 } });
const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.body; };
const plusJours = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
const hall = async (c) => ok(await c.get('/api/me/hall'));
const item = (h, cid) => h.items.find((x) => x.id === cid);
const mk = async (c, type, title, data, visibility, body = '') => ok(await c.post(`${B}/entries`, { type, title, data, visibility, body }), 201);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

test('hall : sans session, 401 ; une campagne neuve, rien d’inventé', async () => {
  assert.equal((await srv.client().get('/api/me/hall')).status, 401);
  const h = await hall(P.julien);
  assert.equal(h.items.length, 1);
  const x = h.items[0];
  assert.equal(x.id, P.cid);
  assert.deepEqual(x.persos, []);
  assert.deepEqual(x.couverture, { image: null, carte: null });
  assert.equal(x.enCours, null);
  assert.equal(x.prochaine, null);
  assert.equal(x.sondage, null);
  assert.match(x.today, /^\d{4}-\d{2}-\d{2}$/);
  // les autres membres : MJ d'abord, puis les joueurs, puis l'invité ; jamais soi-même
  assert.deepEqual(x.membres.map((m) => m.role), ['gm', 'player', 'guest']);
  assert.ok(!x.membres.some((m) => m.id === P.julien.user.id));
  assert.equal(x.membresTotal, 3);
});

test('hall : seulement les campagnes dont le compte est membre (QA5)', async () => {
  // une autre campagne, de l'administrateur seul : julien n'en est pas membre
  const autre = ok(await P.gm.post('/api/campaigns', { name: `Table fermée ${CANARI}` }), 201);
  await P.gm.post(`/api/campaigns/${autre.id}/entries`, { type: 'session', title: `Session ${CANARI}`, data: { status: 'planned', date: plusJours(1), time: '20:00' }, visibility: 'group' });
  const j = await hall(P.julien);
  assert.deepEqual(j.items.map((x) => x.id), [P.cid]);
  assert.ok(!JSON.stringify(j).includes(CANARI));
  const g = await hall(P.gm);
  assert.deepEqual(g.items.map((x) => x.id).sort(), [P.cid, autre.id].sort());
  // archivée : rangée à part par l'écran, absente d'ici
  ok(await P.gm.post(`/api/campaigns/${autre.id}/lifecycle/archive`));
  assert.deepEqual((await hall(P.gm)).items.map((x) => x.id), [P.cid]);
});

test('hall : mes personnages (actif d’abord) ; ceux des autres selon leur partage, rien de privé', async () => {
  const a = ok(await P.julien.post(`${B}/characters`, { name: 'Aldric', sheet: sheetOf('Aldric', 'rogue', 4), shareGroup: 'status' }), 201);
  const b = ok(await P.julien.post(`${B}/characters`, { name: 'Bérénice', sheet: sheetOf('Bérénice', 'wizard', 2), shareGroup: 'full' }), 201);
  ok(await P.julien.patch(`${B}/prefs`, { activeCharacter: b.id }));
  // Rémy ne partage que le nom, et cache un canari dans ses notes
  const brune = R.newSheet({ name: 'Brune', species: 'dwarf', classes: [{ id: 'monk', level: 5 }], hp: { max: 30, current: 30 } });
  brune.notes = CANARI;
  ok(await P.remy.post(`${B}/characters`, { name: 'Brune', sheet: brune, shareGroup: 'name' }), 201);
  const j = item(await hall(P.julien), P.cid);
  assert.deepEqual(j.persos.map((p) => p.name), ['Bérénice', 'Aldric']);
  const ber = j.persos[0];
  assert.equal(ber.level, 2);
  assert.equal(ber.classes[0].id, 'wizard');
  assert.equal(ber.ownerId, P.julien.user.id);
  assert.equal(ber.campaignId, P.cid);
  assert.ok(!('sheet' in ber), 'jamais la fiche entière');
  const remy = j.membres.find((m) => m.id === P.remy.user.id);
  assert.equal(remy.perso.name, 'Brune');
  assert.ok(!('classes' in remy.perso) && !('level' in remy.perso), 'partage « nom seul » : ni classe ni niveau');
  assert.ok(!JSON.stringify(j).includes(CANARI));
  assert.ok(!JSON.stringify(j).includes('monk'));
  // le MJ voit ce que le partage « MJ » (complet par défaut) lui ouvre : la classe de Brune
  const g = item(await hall(P.gm), P.cid);
  assert.equal(g.membres.find((m) => m.id === P.remy.user.id).perso.classes[0].id, 'monk');
  assert.ok(!JSON.stringify(g).includes(CANARI), 'les notes de la fiche ne sortent jamais');
  // l'invité voit les personnages des autres comme un joueur (partage « groupe ») : Aldric en état, donc sa classe
  const v = item(await hall(P.guest), P.cid);
  const jul = v.membres.find((m) => m.id === P.julien.user.id);
  assert.equal(jul.perso.name, 'Bérénice');
  assert.deepEqual(v.persos, []);
  void a;
});

test('hall : prochaine session publiée seulement ; sondage de dates ouvert ; session en cours d’abord', async () => {
  await mk(P.gm, 'session', `Session secrète ${CANARI}`, { status: 'planned', date: plusJours(1), time: '20:00' }, 'gm');
  await mk(P.julien, 'calendar', `Mes dates ${CANARI}`, { slots: [{ date: plusJours(2), time: '' }], answers: {}, chosen: null }, 'private');
  let x = item(await hall(P.remy), P.cid);
  assert.equal(x.prochaine, null);
  assert.equal(x.sondage, null);
  assert.ok(!JSON.stringify(x).includes(CANARI));
  // un sondage de dates publié (créneaux à venir, aucun retenu)
  const cal = await mk(P.gm, 'calendar', 'Quand jouer ?', { slots: [{ date: plusJours(-2), time: '' }, { date: plusJours(9), time: '20:00' }, { date: plusJours(6), time: '' }], answers: {}, chosen: null }, 'group');
  x = item(await hall(P.remy), P.cid);
  assert.deepEqual(x.sondage, { id: cal.id, title: 'Quand jouer ?', slots: 2, first: plusJours(6) });
  // module « Disponibilités » éteint : plus de sondage
  ok(await P.gm.patch(B, { settings: { modules: { off: ['dispos'] } } }));
  assert.equal(item(await hall(P.remy), P.cid).sondage, null);
  ok(await P.gm.patch(B, { settings: { modules: null } }));
  // une session planifiée publiée prend la place du sondage
  const s = await mk(P.gm, 'session', 'Le gué de Hamlin', { status: 'planned', date: plusJours(4), time: '20:30' }, 'group');
  x = item(await hall(P.remy), P.cid);
  assert.equal(x.prochaine.id, s.id);
  assert.equal(x.prochaine.time, '20:30');
  assert.equal(x.sondage, null);
  // une seconde campagne de Rémy, avec une session en cours : elle passe devant
  const t = ok(await P.gm.post('/api/campaigns', { name: 'Les caves' }), 201);
  const inv = ok(await P.gm.post(`/api/campaigns/${t.id}/invites`, { role: 'player' }), 201);
  ok(await P.remy.post(`/api/invites/${inv.token}/accept`, {}), 201);
  let h = await hall(P.remy);
  assert.deepEqual(h.items.map((i) => i.id), [P.cid, t.id], 'prochaine session d’abord');
  ok(await P.gm.post(`/api/campaigns/${t.id}/entries`, { type: 'session', title: 'En direct', data: { status: 'live', date: plusJours(0) }, visibility: 'group' }), 201);
  h = await hall(P.remy);
  assert.deepEqual(h.items.map((i) => i.id), [t.id, P.cid], 'session en cours d’abord');
  assert.equal(item(h, t.id).enCours.title, 'En direct');
  assert.equal(item(h, t.id).prochaine, null);
});

test('hall : dernière activité, avec les droits du lecteur', async () => {
  await mk(P.julien, 'note', 'Publiée', {}, 'group');
  const avant = item(await hall(P.julien), P.cid).activite;
  assert.ok(avant && Date.parse(avant) > 0);
  await pause(20);
  await mk(P.remy, 'note', `Privée ${CANARI}`, {}, 'private');
  assert.equal(item(await hall(P.julien), P.cid).activite, avant, 'la note privée de Rémy ne compte pas pour Julien');
  assert.ok(item(await hall(P.remy), P.cid).activite > avant, 'elle compte pour Rémy');
});

test('hall : couverture — carte publiée à dessiner, image publiée d’abord, rien du MJ', async () => {
  const m = generate({ type: 'hex', cols: 6, rows: 5, seed: 'hall-test' });
  const data = modelToData(m, { fog: false });
  const gm = await mk(P.gm, 'map', `Carte du MJ ${CANARI}`, data, 'gm');
  let x = item(await hall(P.julien), P.cid);
  assert.equal(x.couverture.carte, null);
  ok(await P.gm.patch(`${B}/entries/${gm.id}`, { visibility: 'group' }));
  x = item(await hall(P.julien), P.cid);
  assert.equal(x.couverture.carte.id, gm.id);
  assert.ok(Number.isInteger(x.couverture.carte.version));
  assert.equal(x.couverture.image, null);
  // une image publiée (document remis, fichier publié) passe devant la carte dessinée, comme sur « Ce soir »
  const buf = Buffer.alloc(256, 7); buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'image/png' }), 'gravure.png');
  fd.append('visibility', 'group');
  const up = await fetch(srv.base + `${B}/assets`, { method: 'POST', headers: { cookie: P.gm.cookie, 'x-grimoire': '1' }, body: fd });
  const asset = await up.json();
  assert.equal(up.status, 201, JSON.stringify(asset));
  await mk(P.gm, 'handout', 'Gravure', { assetId: asset.id }, 'group');
  x = item(await hall(P.julien), P.cid);
  assert.equal(x.couverture.image.assetId, asset.id);
  assert.equal(x.couverture.carte, null);
});

test('hall : la campagne d’essai n’y est pas', async () => {
  const solo = await srv.userClient('solo');
  ok(await solo.post('/api/me/sandbox', { role: 'player' }), 201);
  assert.deepEqual((await hall(solo)).items, []);
});
