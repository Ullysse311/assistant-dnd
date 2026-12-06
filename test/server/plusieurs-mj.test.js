// 2.6 (M13) Plusieurs MJ par campagne : notes « tous les MJ » / « moi seul », MJ d'une expédition, MJ invité le temps
// d'une sortie (acteur « MJ de l'expédition X »), soirée de la sortie, passation. Chaque refus est vérifié : le MJ
// invité ne voit rien d'autre de la campagne qu'un joueur, et sa portée s'éteint avec sa période.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { runReminders } from '../../server/services/reminders.js';
import { localToday, addDays } from '../../shared/gmteam.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, sarah, tobin, mass, X, Y, prepGm, prepPriv, xNoteGm, xNotePriv, handout;
const today = () => localToday('Europe/Paris');
const sheetOf = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }] });
const notifs = async (c, kind) => (await c.get(`/api/notifications?campaign=${P.cid}`)).body.items.filter((n) => !kind || n.kind === kind);
const exp = async (c, title, extra = {}) => {
  const r = await c.post(`${B}/entries`, { type: 'expedition', title, visibility: 'group', collab: true, data: { status: 'proposed', date: addDays(today(), 5), time: '20:00', max: 5, signups: [], gmApproved: false, ...extra } });
  assert.equal(r.status, 201, r.text);
  return r.body;
};
const setGm = (c, id, body) => c.post(`${B}/expeditions/${id}/gm`, body);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  // co-MJ : sarah rejoint la campagne comme MJ
  const inv = (await P.gm.post(`${B}/invites`, { role: 'gm' })).body;
  sarah = srv.client();
  const r = await sarah.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah', lang: 'en' });
  assert.equal(r.status, 201, r.text);
  sarah.user = r.body.user;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin'), shareGroup: 'status' })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf'), shareGroup: 'status' })).body.id;
  // notes du MJ : une pour tous les MJ, une pour lui seul ; un document « MJ » hors de toute sortie
  prepGm = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Le traître est le bourgmestre', body: 'Secret de campagne', visibility: 'gm', data: { tags: ['prep'] } })).body.id;
  prepPriv = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Idée en vrac', body: 'Rien que pour moi', visibility: 'private', data: { tags: ['prep'] } })).body.id;
  handout = (await P.gm.post(`${B}/entries`, { type: 'handout', title: 'Lettre scellée', body: 'Le métal partira par Nashkel.', visibility: 'gm' })).body.id;
  X = (await exp(P.julien, 'La mine engloutie', { signups: [{ userId: P.julien.user.id, characterId: tobin }] })).id;
  Y = (await exp(P.julien, 'La tour du sorcier')).id;
  // notes rattachées aux expéditions : pour les MJ (X), pour le MJ seul (X), pour les MJ (Y)
  xNoteGm = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Le contremaître ment', body: 'Il a vendu la mine.', visibility: 'gm', parentId: X })).body.id;
  xNotePriv = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Brouillon de Noah', body: 'privé', visibility: 'private', parentId: X })).body.id;
  await P.gm.post(`${B}/entries`, { type: 'note', title: 'Le sorcier est mort', body: 'depuis cent ans', visibility: 'gm', parentId: Y });
});
after(async () => { await srv.close(); });

test('notes du MJ : « tous les MJ » lue par le co-MJ avec son auteur, « moi seul » non ; les joueurs ne voient ni l’une ni l’autre', async () => {
  const shared = await sarah.get(`${B}/entries/${prepGm}`);
  assert.equal(shared.status, 200, shared.text);
  assert.equal(shared.body.ownerName, 'Noah');
  assert.equal(shared.body.mine, false);
  assert.equal((await sarah.get(`${B}/entries/${prepPriv}`)).status, 404, 'note « moi seul » d’un autre MJ');
  const list = (await sarah.get(`${B}/entries?type=note&tag=prep&limit=50`)).body.items.map((e) => e.id);
  assert.ok(list.includes(prepGm) && !list.includes(prepPriv));
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await c.get(`${B}/entries/${prepGm}`)).status, 404);
    assert.equal((await c.get(`${B}/entries/${prepPriv}`)).status, 404);
  }
});

test('désigner le MJ d’une sortie : MJ de la campagne seulement ; data.gm jamais écrit par les routes communes', async () => {
  for (const c of [P.julien, P.remy, P.guest]) assert.equal((await setGm(c, X, { userId: c.user.id, until: addDays(today(), 7) })).status, 403);
  // l'auteur de l'expédition ne se l'attribue pas par PATCH ni à la création
  const cur = (await P.julien.get(`${B}/entries/${X}`)).body;
  const p = await P.julien.patch(`${B}/entries/${X}`, { data: { ...cur.data, gm: { userId: P.julien.user.id, guest: true, until: addDays(today(), 9) } }, ifVersion: cur.version });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.body.data.gm, undefined);
  const z = await exp(P.remy, 'Raccourci', { gm: { userId: P.remy.user.id, guest: true, until: addDays(today(), 3) } });
  assert.equal(z.data.gm, undefined, 'ignoré à la création');
  assert.equal((await setGm(P.gm, 'inconnue', { userId: sarah.user.id })).status, 404);
  assert.equal((await setGm(P.gm, X, { userId: 'personne' })).status, 404);
  // co-MJ : sans période
  const s = await setGm(P.gm, X, { userId: sarah.user.id });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.body.data.gm.userId, sarah.user.id);
  assert.equal(s.body.data.gm.guest, false);
  assert.equal(s.body.data.gm.until, undefined);
  const n = (await notifs(sarah, 'exp_gm'))[0];
  assert.equal(n.payload.action, 'assigned');
  assert.equal(n.payload.guest, false);
});

test('MJ invité : période obligatoire et bornée, expédition publiée ; refus nets', async () => {
  const t = today();
  for (const [body, why] of [
    [{ userId: P.remy.user.id }, 'sans fin'],
    [{ userId: P.remy.user.id, until: addDays(t, -1) }, 'fin passée'],
    [{ userId: P.remy.user.id, from: addDays(t, 4), until: addDays(t, 2) }, 'fin avant début'],
    [{ userId: P.remy.user.id, until: addDays(t, 120) }, 'trop long'],
    [{ userId: P.remy.user.id, until: '2026-02-31' }, 'date impossible'],
  ]) assert.equal((await setGm(P.gm, X, body)).status, 400, why);
  const draft = (await P.julien.post(`${B}/entries`, { type: 'expedition', title: 'Brouillon', visibility: 'private', data: { status: 'proposed' } })).body;
  assert.equal((await setGm(P.julien, draft.id, { userId: P.remy.user.id, until: addDays(t, 3) })).status, 403);
  const r = await setGm(P.gm, X, { userId: P.remy.user.id, until: addDays(t, 8) });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.body.data.gm.userId, r.body.data.gm.guest, r.body.data.gm.from, r.body.data.gm.until], [P.remy.user.id, true, t, addDays(t, 8)]);
  assert.equal((await notifs(P.remy, 'exp_gm'))[0].payload.until, addDays(t, 8));
  assert.equal((await notifs(sarah, 'exp_gm'))[0].payload.action, 'removed', 'l’ancien MJ de la sortie est prévenu');
  assert.equal((await setGm(P.remy, X, { userId: P.remy.user.id, until: addDays(t, 30) })).status, 403, 'le MJ invité ne prolonge pas sa période');
  assert.equal((await setGm(P.remy, X, { userId: null })).status, 403);
});

test('MJ invité : lit l’expédition et ce qui s’y rattache pour les MJ, rien d’autre', async () => {
  const R_ = P.remy;
  assert.equal((await R_.get(`${B}/entries/${xNoteGm}`)).status, 200, 'note « MJ » rattachée à sa sortie');
  const kids = (await R_.get(`${B}/entries/${X}`)).body.children.map((c) => c.id);
  assert.ok(kids.includes(xNoteGm) && !kids.includes(xNotePriv));
  assert.equal((await R_.get(`${B}/entries/${xNotePriv}`)).status, 404, 'note « moi seul » du MJ, même rattachée');
  assert.equal((await R_.get(`${B}/entries/${prepGm}`)).status, 404, 'note « MJ » hors de la sortie');
  assert.equal((await R_.get(`${B}/entries/${handout}`)).status, 404, 'document « MJ » hors de la sortie');
  const yNote = (await P.gm.get(`${B}/entries?parent=${Y}&type=note`)).body.items[0];
  assert.equal((await R_.get(`${B}/entries/${yNote.id}`)).status, 404, 'note « MJ » d’une autre sortie');
  // listes, recherche, fil d'activité, export : la même règle
  const all = (await R_.get(`${B}/entries?type=note,handout&withChildren=1&limit=200`)).body.items.map((e) => e.id);
  assert.ok(all.includes(xNoteGm) && !all.includes(prepGm) && !all.includes(handout) && !all.includes(yNote.id) && !all.includes(xNotePriv));
  const found = (await R_.get(`${B}/search?q=${encodeURIComponent('bourgmestre')}&srd=0`)).body.entries;
  assert.equal(found.length, 0, 'recherche');
  const found2 = (await R_.get(`${B}/search?q=${encodeURIComponent('contremaître')}&srd=0`)).body.entries.map((e) => e.id);
  assert.deepEqual(found2, [xNoteGm]);
  const act = (await R_.get(`${B}/activity?limit=200`)).body.items.map((a) => a.entryId).filter(Boolean);
  assert.ok(!act.includes(prepGm) && !act.includes(handout) && act.includes(xNoteGm));
  const dump = (await R_.get(`${B}/export?format=json&scope=readable`)).body;
  const ids = JSON.stringify(dump);
  assert.ok(!ids.includes(prepGm) && !ids.includes(handout) && ids.includes(xNoteGm));
  // fiches : selon le partage de groupe (« état »), jamais selon le partage MJ
  const chars = (await R_.get(`${B}/characters`)).body.items;
  const tb = chars.find((c) => c.id === tobin);
  assert.equal(tb.access, 'status');
  assert.equal(tb.sheet, undefined);
  // espace MJ d'une autre sortie, réglages, membres, invitations, XP, demandes de jet, administration : refusés
  assert.equal((await R_.get(`${B}/expeditions/${Y}/gm`)).status, 403);
  assert.equal((await R_.post(`${B}/expeditions/${Y}/notes`, { title: 'x' })).status, 403);
  assert.equal((await R_.patch(`${B}`, { settings: { tithe: 0 } })).status, 403);
  assert.equal((await R_.patch(`${B}/members/${P.julien.user.id}`, { role: 'guest' })).status, 403);
  assert.equal((await R_.post(`${B}/invites`, { role: 'player' })).status, 403);
  assert.equal((await R_.get(`${B}/invites`)).status, 403);
  assert.equal((await R_.get(`${B}/xp-awards`)).status, 403);
  assert.equal((await R_.post(`${B}/roll-requests`, { check: { kind: 'skill', id: 'perception' }, characterIds: [tobin] })).status, 403);
  assert.equal((await R_.get('/api/admin/users')).status, 403);
  // ce que voit le MJ de la campagne dans l'espace MJ de la sortie
  const v = (await R_.get(`${B}/expeditions/${X}/gm`)).body;
  assert.equal(v.isLead, true);
  assert.equal(v.canAssign, false);
  assert.deepEqual(v.notes.map((n) => n.id), [xNoteGm]);
  assert.equal(v.gm.active, true);
});

test('un joueur qui n’est pas MJ de la sortie : ni espace MJ, ni notes de sortie, ni soirée, ni passation', async () => {
  for (const c of [P.julien, P.guest]) {
    assert.equal((await c.get(`${B}/expeditions/${X}/gm`)).status, 403);
    assert.equal((await c.post(`${B}/expeditions/${X}/notes`, { title: 'x', visibility: 'gm' })).status, 403);
    assert.equal((await c.post(`${B}/expeditions/${X}/session`, {})).status, 403);
    assert.equal((await c.post(`${B}/expeditions/${X}/handover`, { text: 'x' })).status, 403);
    assert.equal((await c.get(`${B}/entries/${xNoteGm}`)).status, 404);
  }
  assert.equal((await P.julien.get(`${B}/expeditions/nope/gm`)).status, 404);
});

test('MJ invité : notes de sortie (pour les MJ ou pour lui seul), décisions de MJ sur SA sortie seulement', async () => {
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/notes`, { title: '', body: '' })).status, 400);
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/notes`, { title: 'x', visibility: 'group' })).status, 400, 'ni publique');
  const a = await P.remy.post(`${B}/expeditions/${X}/notes`, { title: 'Le passage secret', body: 'Derrière la cascade.', visibility: 'gm' });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.parentId, X);
  const b = (await P.remy.post(`${B}/expeditions/${X}/notes`, { title: 'Mes doutes', visibility: 'private' })).body;
  assert.equal((await P.gm.get(`${B}/entries/${a.body.id}`)).body.ownerName, 'remy');
  assert.equal((await sarah.get(`${B}/entries/${a.body.id}`)).status, 200);
  assert.equal((await P.gm.get(`${B}/entries/${b.id}`)).status, 404, '« moi seul »');
  assert.equal((await P.julien.get(`${B}/entries/${a.body.id}`)).status, 404);
  const gmView = (await P.gm.get(`${B}/expeditions/${X}/gm`)).body;
  assert.ok(gmView.notes.some((n) => n.id === a.body.id) && gmView.canAssign);
  // il tranche sur sa sortie (date validée), pas sur une autre ; l'auteur (joueur) ne le peut pas
  const cur = (await P.remy.get(`${B}/entries/${X}`)).body;
  assert.equal(cur.canWrite, true);
  assert.equal((await P.julien.patch(`${B}/entries/${X}`, { data: { ...cur.data, status: 'scheduled', gmApproved: true }, ifVersion: cur.version })).status, 403);
  const ok = await P.remy.patch(`${B}/entries/${X}`, { data: { ...cur.data, status: 'scheduled', gmApproved: true }, ifVersion: cur.version });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.data.gm.userId, P.remy.user.id, 'data.gm gardé');
  const y = (await P.remy.get(`${B}/entries/${Y}`)).body;
  assert.equal((await P.remy.patch(`${B}/entries/${Y}`, { data: { ...y.data, status: 'scheduled', gmApproved: true }, ifVersion: y.version })).status, 403);
  // préparatifs : il règle la liste de sa sortie
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/packing/setup`, { days: 2 })).status, 200);
  assert.equal((await P.remy.get(`${B}/expeditions/${X}/packing`)).body.canEdit, true);
});

test('module « expéditions » éteint : plus de MJ invité ni d’espace MJ de sortie ; rallumé, tout revient', async () => {
  const off = (list) => P.gm.patch(B, { settings: { modules: { off: list } } });
  assert.equal((await off(['expeditions'])).status, 200);
  try {
    assert.equal((await P.remy.get(`${B}/entries/${xNoteGm}`)).status, 404, 'la portée du MJ invité s’éteint avec le module');
    for (const c of [P.remy, sarah, P.gm]) {
      const r = await c.get(`${B}/expeditions/${X}/gm`);
      assert.equal(r.status, 403, `${c.user.username} : espace MJ de sortie`);
      assert.equal(r.body.error.code, 'module_off');
    }
    assert.equal((await P.remy.post(`${B}/expeditions/${X}/notes`, { title: 'x', visibility: 'gm' })).body.error?.code, 'module_off');
    assert.equal((await P.remy.post(`${B}/expeditions/${X}/handover`, { text: 'x' })).status, 403);
    assert.equal((await setGm(P.gm, X, { userId: sarah.user.id })).body.error?.code, 'module_off');
  } finally {
    assert.equal((await off([])).status, 200);
  }
  assert.equal((await P.remy.get(`${B}/entries/${xNoteGm}`)).status, 200);
  assert.equal((await P.remy.get(`${B}/expeditions/${X}/gm`)).body.isLead, true);
});

test('inscriptions : le MJ de la sortie est prévenu', async () => {
  const cur = (await P.julien.get(`${B}/entries/${X}`)).body;
  const before = (await notifs(P.remy, 'exp_gm')).length;
  // Rémy n'est pas inscrit (il mène) ; on inscrit le personnage d'un autre joueur : un nouveau joueur
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  const hugo = srv.client();
  hugo.user = (await hugo.post(`/api/invites/${inv.token}/accept`, { username: 'hugo', password: 'motdepasse-solide', displayName: 'Hugo' })).body.user;
  const hc = (await hugo.post(`${B}/characters`, { name: 'Brin', sheet: sheetOf('Brin') })).body.id;
  const r = await hugo.patch(`${B}/entries/${X}`, { data: { ...cur.data, signups: [...cur.data.signups, { userId: hugo.user.id, characterId: hc }] }, ifVersion: cur.version });
  assert.equal(r.status, 200, r.text);
  const list = await notifs(P.remy, 'exp_gm');
  assert.equal(list.length, before + 1);
  assert.deepEqual([list[0].payload.action, list[0].payload.by], ['signup', 'Hugo']);
  assert.equal((await notifs(P.gm, 'exp_gm')).filter((n) => n.payload.action === 'signup').length, 0, 'les autres MJ ne sont pas dérangés');
});

test('soirée de la sortie : lancée, mise en pause et terminée par le MJ invité ; expeditionId posé au lancement seulement', async () => {
  const s = await P.remy.post(`${B}/expeditions/${X}/session`, {});
  assert.equal(s.status, 201, s.text);
  const sid = s.body.session.id;
  assert.equal(s.body.session.data.expeditionId, X);
  assert.equal(s.body.expedition.data.sessionId, sid);
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/session`, {})).status, 409, 'déjà lancée');
  assert.equal((await P.julien.post(`${B}/sessions/${sid}/pause`, { on: true })).status, 403, 'un joueur ne met pas en pause');
  const pz = await P.remy.post(`${B}/sessions/${sid}/pause`, { on: true });
  assert.equal(pz.status, 200, pz.text);
  assert.ok(pz.body.data.pause);
  assert.equal((await P.remy.post(`${B}/sessions/${sid}/pause`, { on: false })).status, 200);
  // une autre soirée : pas la sienne, même si quelqu'un tente d'y écrire l'expédition
  const other = (await P.gm.post(`${B}/sessions`, { title: 'Soirée de Noah' })).body;
  const cur = (await P.julien.get(`${B}/entries/${other.id}`)).body;
  const w = await P.julien.patch(`${B}/entries/${other.id}`, { data: { ...cur.data, expeditionId: X }, ifVersion: cur.version });
  assert.equal(w.status, 200, w.text);
  assert.equal(w.body.data.expeditionId, undefined, 'expeditionId gardé par le serveur');
  assert.equal((await P.remy.post(`${B}/sessions/${other.id}/pause`, { on: true })).status, 403);
  assert.equal((await P.remy.post(`${B}/sessions`, { title: 'Pirate', expeditionId: Y })).status, 403, 'soirée d’une autre sortie');
  assert.equal((await P.gm.post(`${B}/sessions/${other.id}/end`, {})).status, 200);
  assert.equal((await P.remy.post(`${B}/sessions/${sid}/end`, {})).status, 200);
});

test('clôture et passation : le MJ invité clôt sa sortie et écrit la passation ; les autres MJ sont prévenus, pas les joueurs', async () => {
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/handover`, { text: 'trop tôt' })).status, 400, 'sortie pas terminée');
  const c = await P.remy.post(`${B}/expeditions/${X}/close`, { chroniclerId: P.julien.user.id });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.body.data.status, 'done');
  assert.equal((await P.remy.post(`${B}/expeditions/${X}/handover`, {})).status, 400, 'vide');
  const h = await P.remy.post(`${B}/expeditions/${X}/handover`, { text: 'Le groupe a fui par la cascade.', threads: ['Le contremaître court toujours', ''], secrets: '- Le passage mène à la tour' });
  assert.equal(h.status, 200, h.text);
  const note = h.body.handover;
  assert.equal(note.visibility, 'gm');
  assert.equal(note.parentId, X);
  assert.deepEqual(note.data.threads, ['Le contremaître court toujours']);
  assert.deepEqual(note.data.secrets, ['Le passage mène à la tour']);
  assert.match(note.body, /## Fils laissés ouverts\n\n- Le contremaître court toujours/);
  assert.equal(h.body.expedition.data.handover.id, note.id);
  for (const g of [P.gm, sarah]) {
    const n = (await notifs(g, 'handover'))[0];
    assert.ok(n, 'MJ prévenu');
    assert.deepEqual([n.payload.entryId, n.payload.expeditionId, n.payload.by], [note.id, X, 'remy']);
    assert.equal((await g.get(`${B}/entries/${note.id}`)).status, 200);
  }
  assert.equal((await notifs(P.julien, 'handover')).length, 0);
  assert.equal((await P.julien.get(`${B}/entries/${note.id}`)).status, 404, 'les joueurs ne lisent pas la passation');
  // son auteur la complète ; un autre MJ ne la remplace pas
  const h2 = await P.remy.post(`${B}/expeditions/${X}/handover`, { text: 'Le groupe a fui par la cascade, avec la carte.' });
  assert.equal(h2.status, 200, h2.text);
  assert.equal(h2.body.handover.id, note.id);
  assert.equal((await sarah.post(`${B}/expeditions/${X}/handover`, { text: 'autre' })).status, 409);
  assert.equal((await notifs(P.gm, 'handover')).length, 1, 'prévenus une seule fois');
  // data.handover ne s'écrit pas par PATCH
  const cur = (await P.gm.get(`${B}/entries/${X}`)).body;
  const p = await P.gm.patch(`${B}/entries/${X}`, { data: { ...cur.data, handover: { id: prepGm } }, ifVersion: cur.version });
  assert.equal(p.body.data.handover.id, note.id);
});

test('compte invité désigné MJ invité : écrit dans sa sortie seulement', async () => {
  const z = await exp(P.julien, 'Le gué maudit');
  assert.equal((await setGm(P.gm, z.id, { userId: P.guest.user.id, until: addDays(today(), 4) })).status, 200);
  const n = await P.guest.post(`${B}/expeditions/${z.id}/notes`, { title: 'Le gué', body: 'Trois trolls', visibility: 'gm' });
  assert.equal(n.status, 201, n.text);
  const mine = (await P.guest.get(`${B}/entries/${n.body.id}`)).body;
  assert.equal(mine.canWrite, true);
  assert.equal((await P.guest.patch(`${B}/entries/${n.body.id}`, { body: 'Quatre trolls', ifVersion: mine.version })).status, 200);
  const zz = (await P.guest.get(`${B}/entries/${z.id}`)).body;
  assert.equal(zz.canWrite, true);
  assert.equal((await P.guest.patch(`${B}/entries/${z.id}`, { data: { ...zz.data, status: 'scheduled', gmApproved: true }, ifVersion: zz.version })).status, 200);
  // ailleurs, toujours un invité
  assert.equal((await P.guest.post(`${B}/entries`, { type: 'note', title: 'x' })).status, 403);
  assert.equal((await P.guest.post(`${B}/entries`, { type: 'note', title: 'x', parentId: z.id, visibility: 'gm' })).status, 403, 'pas par la route commune');
  assert.equal((await P.guest.post(`${B}/combats`, { name: 'x' })).status, 403);
  assert.equal((await P.guest.post(`${B}/entries/${X}/comments`, { body: 'x' })).status, 403, 'ni commenter');
  const xx = (await P.guest.get(`${B}/entries/${Y}`)).body;
  assert.equal(xx.canWrite, false);
  // soirée de sa sortie
  const s = await P.guest.post(`${B}/expeditions/${z.id}/session`, {});
  assert.equal(s.status, 201, s.text);
  assert.equal((await P.guest.post(`${B}/sessions/${s.body.session.id}/pause`, { on: true })).status, 200);
  assert.equal((await P.guest.post(`${B}/sessions/${s.body.session.id}/end`, {})).status, 200);
});

test('fin de la portée : période échue, sortie annulée ou désignation retirée — plus aucun droit de MJ, ses propres notes restent les siennes', async () => {
  const z = await exp(P.julien, 'Les marais');
  assert.equal((await setGm(P.gm, z.id, { userId: P.remy.user.id, until: addDays(today(), 2) })).status, 200);
  const gmNote = (await P.gm.post(`${B}/entries`, { type: 'note', title: 'Le marais ment', visibility: 'gm', parentId: z.id })).body.id;
  const own = (await P.remy.post(`${B}/expeditions/${z.id}/notes`, { title: 'Ma note', visibility: 'gm' })).body.id;
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 200);
  // période échue (la veille) : écrite directement en base, comme si le temps avait passé
  const row = srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(z.id);
  const d = JSON.parse(row.data);
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify({ ...d, gm: { ...d.gm, from: addDays(today(), -5), until: addDays(today(), -1) } }), z.id);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 404);
  assert.equal((await P.remy.get(`${B}/expeditions/${z.id}/gm`)).status, 403);
  assert.equal((await P.remy.post(`${B}/expeditions/${z.id}/notes`, { title: 'x' })).status, 403);
  assert.equal((await P.remy.get(`${B}/entries/${own}`)).status, 200, 'sa propre note reste la sienne');
  const zz = (await P.remy.get(`${B}/entries/${z.id}`)).body;
  assert.equal(zz.canWrite, true, 'page commune (collab) : il écrit son inscription comme tout joueur');
  assert.equal((await P.remy.patch(`${B}/entries/${z.id}`, { data: { ...zz.data, status: 'scheduled', gmApproved: true }, ifVersion: zz.version })).status, 403, 'plus de décision de MJ');
  // période future : pas encore de droits
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify({ ...d, gm: { ...d.gm, from: addDays(today(), 2), until: addDays(today(), 4) } }), z.id);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 404);
  // de nouveau dans sa période, puis sortie annulée
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify(d), z.id);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 200);
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify({ ...d, status: 'cancelled' }), z.id);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 404);
  // désignation retirée
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify(d), z.id);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 200);
  const off = await setGm(P.gm, z.id, { userId: null });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.body.data.gm, undefined);
  assert.equal((await P.remy.get(`${B}/entries/${gmNote}`)).status, 404);
  assert.equal((await notifs(P.remy, 'exp_gm'))[0].payload.action, 'removed');
});

test('rappels : au MJ désigné de la sortie (co-MJ ou MJ invité) plutôt qu’à tous les MJ', async () => {
  const day = addDays(today(), 1);
  const a = await exp(P.julien, 'Rappel co-MJ', { date: day, time: '20:00', signups: [{ userId: P.julien.user.id, characterId: tobin }] });
  const b = await exp(P.remy, 'Rappel invité', { date: day, time: '20:00', signups: [{ userId: P.remy.user.id, characterId: mass }] });
  for (const e of [a, b]) {
    const cur = (await P.gm.get(`${B}/entries/${e.id}`)).body;
    assert.equal((await P.gm.patch(`${B}/entries/${e.id}`, { data: { ...cur.data, status: 'scheduled', gmApproved: true }, ifVersion: cur.version })).status, 200);
  }
  await setGm(P.gm, a.id, { userId: sarah.user.id });
  await setGm(P.gm, b.id, { userId: P.guest.user.id, until: addDays(today(), 3) });
  const start = Date.parse(`${day}T19:00:00Z`) - 23 * 3600e3; // la veille, dans la fenêtre « demain »
  runReminders(srv.ctx, start);
  const got = async (c, id) => (await notifs(c, 'expedition')).some((n) => n.payload.entryId === id && n.payload.reminder);
  assert.equal(await got(sarah, a.id), true, 'co-MJ désigné');
  assert.equal(await got(P.gm, a.id), false, 'les autres MJ, non');
  assert.equal(await got(P.guest, b.id), true, 'MJ invité (rôle invité) prévenu');
  assert.equal(await got(P.gm, b.id), false);
  assert.equal(await got(P.julien, a.id), true, 'les inscrits, toujours');
});
