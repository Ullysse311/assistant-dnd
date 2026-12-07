// 2.9 (M10) Conduite de séance en scènes : plan de séance (type « plan », sans migration), droits (MJ « moi seul » /
// « tous les MJ », MJ invité de la sortie, joueurs, invité, ancien MJ, écran de table), gestes de conduite pendant la
// soirée (scène suivante, temps passé, indice trouvé), glissement vers la soirée suivante, indices à placer, lieu ou PNJ
// sur l'écran de table (fiche publiée seulement), bilan d'une soirée, module « scenes » éteint.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { parseJson, toJson } from '../../server/db/index.js';
import { localToday, addDays } from '../../shared/gmteam.js';

let srv, P, B, S, sarah, tvTok;
let place, npc, enc, handout, clue, clue2, clue3, julienNote, planned, plan, live, next, X, Y;
const events = [];
const show = () => srv.client().get(`/api/display/${tvTok}`);
const mk = async (c, body) => { const r = await c.post(`${B}/entries`, body); assert.equal(r.status, 201, r.text); return r.body.id; };
/** Recule de `s` secondes le début de la scène en cours d'un plan (le temps passé se compte côté serveur). */
function ageScene(id, s) {
  const row = srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(id);
  const d = parseJson(row.data);
  for (const sc of d.scenes) if (sc.startedAt) sc.startedAt = new Date(Date.parse(sc.startedAt) - s * 1000).toISOString();
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson(d), id);
}
const actorOf = (c, extra = {}) => ({ userId: c.user.id, campaignId: P.cid, role: 'player', isGm: false, ...extra });

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  S = `${B}/scenes`;
  const inv = (await P.gm.post(`${B}/invites`, { role: 'gm' })).body;
  sarah = srv.client();
  const r = await sarah.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah', lang: 'en' });
  assert.equal(r.status, 201, r.text);
  sarah.user = r.body.user;
  place = await mk(P.gm, { type: 'place', title: 'Le moulin brûlé', body: 'Des cendres encore tièdes.', visibility: 'gm' });
  npc = await mk(P.gm, { type: 'npc', title: 'Meunière Aldra', body: 'Elle cache son fils.', visibility: 'gm', data: { role: 'meunière', attitude: 'méfiante' } });
  enc = await mk(P.gm, { type: 'encounter', title: 'Loups affamés', visibility: 'gm', data: { monsters: [{ id: 'wolf', count: 3 }] } });
  handout = await mk(P.gm, { type: 'handout', title: 'Lettre roussie', body: 'Rendez-vous au gué.', visibility: 'gm' });
  clue = await mk(P.gm, { type: 'clue', title: 'Empreintes de bottes', body: 'Des bottes cloutées.', visibility: 'gm' });
  clue2 = await mk(P.gm, { type: 'clue', title: 'Sceau du baron', visibility: 'gm' });
  clue3 = await mk(P.gm, { type: 'clue', title: 'Farine empoisonnée', visibility: 'private' });
  julienNote = await mk(P.julien, { type: 'note', title: 'Mes soupçons', visibility: 'private' });
  // soirée planifiée aujourd'hui (disponibilités) : une autre entrée que la soirée qui sera lancée
  planned = await mk(P.gm, { type: 'session', title: 'Soirée du moulin', visibility: 'group', data: { status: 'planned', date: new Date().toISOString().slice(0, 10), time: '20:30' } });
  tvTok = (await P.gm.post(`${B}/display-tokens`, { label: 'Télé' })).body.token;
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push({ payload, allow }); return pub(cid, payload, allow); };
});
after(async () => { await srv.close(); });

test('plan de séance : MJ seulement, jamais par les routes communes des entrées', async () => {
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await c.get(S)).status, 403);
    assert.equal((await c.post(S, { title: 'Mon plan' })).status, 403);
    assert.equal((await c.get(`${S}/current`)).status, 403);
    assert.equal((await c.get(`${S}/clues`)).status, 403);
  }
  // le type « plan » ne passe pas par POST /entries, même pour le MJ
  const g = await P.gm.post(`${B}/entries`, { type: 'plan', title: 'Raccourci', visibility: 'gm', data: { scenes: [] } });
  assert.equal(g.status, 403);
  assert.match(g.body.error.message, /écran Scènes/);
  assert.equal((await P.gm.post(S, { title: '' })).status, 400);
  const empty = (await P.gm.get(S)).body;
  assert.deepEqual(empty.items, []);
  assert.ok(empty.sessions.some((s) => s.id === planned), 'soirée planifiée proposée');
});

test('création : fiches reliées par lien (rien de recopié), résolues avec les droits du lecteur ; liens vérifiés', async () => {
  const scenes = [
    { title: 'Arrivée au moulin', hook: 'La fumée se voit de loin.', place, npcs: [npc], handouts: [handout], clues: [clue], minutes: 20, notes: 'Aldra ment sur son fils.' },
    { title: 'Les loups', encounters: [enc], clues: [clue2], minutes: 40 },
    { title: 'Retour au village', minutes: 15 },
  ];
  // une fiche que le MJ ne peut pas lire, ou du mauvais type : refusée
  const bad1 = await P.gm.post(S, { title: 'Plan', scenes: [{ title: 'x', npcs: [julienNote] }] });
  assert.equal(bad1.status, 400);
  assert.equal(bad1.body.error.code, 'bad_link');
  assert.equal((await P.gm.post(S, { title: 'Plan', scenes: [{ title: 'x', place: npc }] })).status, 400, 'un PNJ n’est pas un lieu');
  assert.equal((await P.gm.post(S, { title: 'Plan', sessionId: julienNote })).status, 400, 'pas une soirée');
  const r = await P.gm.post(S, { title: 'Soirée du moulin', body: 'Ambiance : automne.', sessionId: planned, scenes, clues: [clue3] });
  assert.equal(r.status, 201, r.text);
  plan = r.body;
  assert.equal(plan.visibility, 'private');
  assert.equal(plan.status, 'draft');
  assert.equal(plan.session.id, planned);
  assert.equal(plan.scenes.length, 3);
  assert.equal(plan.scenes[0].place.title, 'Le moulin brûlé');
  assert.equal(plan.scenes[0].npcs[0].title, 'Meunière Aldra');
  assert.equal(plan.scenes[0].npcs[0].role, 'meunière');
  assert.equal(plan.scenes[1].encounters[0].count, 3);
  assert.equal(plan.clues[0].title, 'Farine empoisonnée');
  assert.deepEqual(plan.totals.planned, 75);
  // rien n'est recopié dans le plan : la data ne garde que les identifiants
  const raw = parseJson(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(plan.id).data);
  assert.equal(raw.scenes[0].place, place);
  assert.ok(!JSON.stringify(raw).includes('Meunière'));
  // une fiche renommée apparaît renommée
  const n = (await P.gm.get(`${B}/entries/${npc}`)).body;
  assert.equal((await P.gm.patch(`${B}/entries/${npc}`, { title: 'Aldra la meunière', ifVersion: n.version })).status, 200);
  assert.equal((await P.gm.get(`${S}/${plan.id}`)).body.scenes[0].npcs[0].title, 'Aldra la meunière');
});

test('lecture : « moi seul » pour son auteur, « tous les MJ » pour les MJ ; joueurs et invité ne voient rien, même par /entries', async () => {
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await c.get(`${S}/${plan.id}`)).status, 403);
    assert.equal((await c.get(`${B}/entries/${plan.id}`)).status, 404);
    const all = (await c.get(`${B}/entries?limit=200`)).body.items.map((e) => e.id);
    assert.ok(!all.includes(plan.id));
    assert.equal((await c.get(`${B}/search?q=${encodeURIComponent('moulin')}&srd=0`)).body.entries.filter((e) => e.id === plan.id).length, 0);
  }
  assert.equal((await sarah.get(`${S}/${plan.id}`)).status, 404, '« moi seul » d’un autre MJ');
  assert.ok(!(await sarah.get(S)).body.items.some((p) => p.id === plan.id));
  // modifier par les routes communes : refusé (PATCH, visibilité)
  assert.equal((await P.gm.patch(`${B}/entries/${plan.id}`, { title: 'x', ifVersion: plan.version })).status, 403);
  assert.equal((await P.gm.post(`${B}/entries/${plan.id}/visibility`, { visibility: 'group' })).status, 403);
  // partagé avec tous les MJ : le co-MJ le lit et le modifie, mais ne change pas sa visibilité
  const s = await P.gm.put(`${S}/${plan.id}`, { visibility: 'gm', ifVersion: plan.version });
  assert.equal(s.status, 200, s.text);
  const seen = await sarah.get(`${S}/${plan.id}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.body.ownerName, 'Noah');
  assert.equal(seen.body.mine, false);
  assert.equal((await sarah.put(`${S}/${plan.id}`, { visibility: 'private' })).status, 403);
  const ed = await sarah.put(`${S}/${plan.id}`, { body: 'Ambiance : automne pluvieux.', ifVersion: seen.body.version });
  assert.equal(ed.status, 200, ed.text);
  // version périmée : conflit
  const old = await P.gm.put(`${S}/${plan.id}`, { title: 'Autre', ifVersion: s.body.version });
  assert.equal(old.status, 409);
  // les avis SSE du plan ne vont qu'aux MJ qui le lisent
  const ev = events.filter((e) => e.payload.type === 'plan' && e.payload.id === plan.id);
  assert.ok(ev.length > 0);
  for (const e of ev) {
    assert.equal(e.allow(actorOf(P.julien)), false);
    assert.equal(e.allow(actorOf(P.guest, { role: 'guest' })), false);
    assert.equal(e.allow({ userId: 'display:x', campaignId: P.cid, role: 'guest', isGm: false, display: true }), false);
  }
  plan = (await P.gm.get(`${S}/${plan.id}`)).body;
});

test('pendant la soirée : plan retrouvé, scène suivante, temps passé, indice trouvé, ordre des scènes', async () => {
  assert.equal((await P.gm.get(`${S}/current`)).body.plan, null, 'pas de soirée : rien en cours');
  live = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 1' })).body.id;
  const cur = (await P.gm.get(`${S}/current`)).body;
  assert.equal(cur.session.id, live);
  assert.equal(cur.plan.id, plan.id, 'plan de la soirée planifiée du jour');
  const [s1, s2, s3] = plan.scenes.map((s) => s.id);
  const n1 = await P.gm.post(`${S}/${plan.id}/ops`, { op: 'next' });
  assert.equal(n1.status, 200, n1.text);
  assert.equal(n1.body.current, s1);
  assert.equal(n1.body.status, 'live');
  assert.equal(n1.body.session.id, live, 'rattaché à la soirée lancée');
  const sum = (await P.gm.get(S)).body;
  assert.equal(sum.items.find((p) => p.id === plan.id).planned, planned, 'la soirée planifiée reste notée');
  ageScene(plan.id, 600);
  const n2 = (await P.gm.post(`${S}/${plan.id}/ops`, { op: 'next' })).body;
  assert.equal(n2.current, s2);
  assert.equal(n2.scenes[0].status, 'played');
  assert.ok(n2.scenes[0].spent >= 599 && n2.scenes[0].spent < 700, `temps passé ${n2.scenes[0].spent}`);
  // indice trouvé (une seule fois), indice absent du plan : refusé
  const f = (await sarah.post(`${S}/${plan.id}/ops`, { op: 'found', args: { clue } })).body;
  assert.deepEqual(f.found.map((x) => [x.id, x.scene]), [[clue, s1]]);
  const nf = await P.gm.post(`${S}/${plan.id}/ops`, { op: 'found', args: { clue: julienNote } });
  assert.equal(nf.status, 400);
  assert.equal(nf.body.error.code, 'scene_no_clue');
  assert.equal((await P.gm.post(`${S}/${plan.id}/ops`, { op: 'start', args: { scene: 'zzzzzz' } })).body.error.code, 'scene_no_scene');
  assert.equal((await P.gm.post(`${S}/${plan.id}/ops`, { op: 'fly' })).status, 400);
  // ordre : clavier ou glisser (ids), déplacer une scène
  const mv = (await P.gm.post(`${S}/${plan.id}/ops`, { op: 'reorder', args: { ids: [s1, s3, s2] } })).body;
  assert.deepEqual(mv.scenes.map((s) => s.id), [s1, s3, s2]);
  const back = (await P.gm.post(`${S}/${plan.id}/ops`, { op: 'move', args: { scene: s3, to: 2 } })).body;
  assert.deepEqual(back.scenes.map((s) => s.id), [s1, s2, s3]);
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(`${S}/${plan.id}/ops`, { op: 'next' })).status, 403);
  plan = back;
});

test('écran de table : lieu ou PNJ publié seulement, par un MJ de la campagne ; rien d’autre du plan ne sort', async () => {
  const r0 = await P.gm.post(`${S}/${plan.id}/tv`, { entryId: npc });
  assert.equal(r0.status, 409);
  assert.equal(r0.body.error.code, 'not_published');
  assert.equal((await P.gm.post(`${S}/${plan.id}/tv`, { entryId: handout })).status, 400, 'un document se révèle par son propre geste');
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(`${S}/${plan.id}/tv`, { entryId: npc })).status, 403);
  assert.equal((await P.gm.post(`${B}/entries/${npc}/visibility`, { visibility: 'group' })).status, 200);
  const r1 = await sarah.post(`${S}/${plan.id}/tv`, { entryId: npc });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.body.tv.id, npc);
  const st = (await show()).body;
  assert.equal(st.revealed.id, npc);
  assert.equal(st.revealed.type, 'npc');
  assert.equal(st.revealed.title, 'Aldra la meunière');
  const dump = JSON.stringify(st);
  for (const secret of ['Arrivée au moulin', 'Aldra ment', 'Loups affamés', 'Empreintes', plan.id]) assert.ok(!dump.includes(secret), secret);
  // un document révélé ensuite passe devant ; retirer le PNJ : il disparaît
  assert.equal((await P.gm.post(`${B}/entries/${handout}/visibility`, { visibility: 'group' })).status, 200);
  assert.equal((await show()).body.revealed.id, handout);
  assert.equal((await P.gm.post(`${S}/${plan.id}/tv`, { entryId: npc })).status, 200);
  assert.equal((await show()).body.revealed.id, npc);
  // fiche dépubliée : l'écran ne la montre plus
  assert.equal((await P.gm.post(`${B}/entries/${npc}/visibility`, { visibility: 'gm' })).status, 200);
  assert.equal((await show()).body.revealed.id, handout);
  assert.equal((await P.gm.post(`${B}/entries/${npc}/visibility`, { visibility: 'group' })).status, 200);
  assert.equal((await show()).body.revealed.id, npc);
  const off = (await P.gm.post(`${S}/${plan.id}/tv`, { entryId: null })).body;
  assert.equal(off.tv, null);
  assert.equal((await show()).body.revealed.id, handout);
  assert.ok(events.some((e) => e.payload.kind === 'tv' && e.payload.action === 'scene'));
});

test('fin de soirée : ce qui n’a pas été joué glisse vers la soirée suivante ; bilan de la soirée pour les MJ', async () => {
  assert.equal((await P.gm.post(`${B}/sessions/${live}/end`, {})).status, 200);
  const cur = (await P.gm.get(`${S}/current`)).body;
  assert.equal(cur.plan, null);
  assert.deepEqual(cur.toSlip.map((p) => p.id), [plan.id], 'proposé au glissement');
  // bilan de la soirée : scènes jouées, indice trouvé ; MJ seulement
  const bil = (await P.gm.get(`${S}/session/${live}`)).body.items;
  assert.equal(bil.length, 1);
  assert.deepEqual(bil[0].scenes.map((s) => s.status), ['played', 'live', 'todo']);
  assert.deepEqual(bil[0].found.map((f) => f.title), ['Empreintes de bottes']);
  for (const c of [P.julien, P.guest]) assert.equal((await c.get(`${S}/session/${live}`)).status, 403);
  // glisser vers un nouveau plan (soirée suivante) : scènes non jouées, indices pas encore trouvés
  const sl = await P.gm.post(`${S}/${plan.id}/slip`, { title: 'Soirée 2 : le gué' });
  assert.equal(sl.status, 200, sl.text);
  next = sl.body.target;
  assert.equal(sl.body.moved, 2);
  assert.deepEqual(next.scenes.map((s) => s.title), ['Les loups', 'Retour au village']);
  assert.ok(next.scenes.every((s) => s.status === 'todo' && s.from?.id === plan.id));
  assert.deepEqual(next.scenes[0].clues.map((c) => c.id), [clue2], 'l’indice suit sa scène');
  assert.deepEqual(next.clues.map((c) => c.id), [clue3], 'indice du plan pas encore placé');
  assert.equal(next.visibility, 'gm', 'même partage que le plan d’origine');
  const src = sl.body.source;
  assert.equal(src.status, 'closed');
  assert.deepEqual(src.scenes.map((s) => s.status), ['played', 'slipped', 'slipped']);
  assert.equal(src.scenes[1].to.id, next.id);
  // un plan clos ne se conduit plus et ne reçoit rien ; on ne glisse pas vers soi-même
  assert.equal((await P.gm.post(`${S}/${plan.id}/ops`, { op: 'next' })).body.error.code, 'scene_closed');
  assert.equal((await P.gm.post(`${S}/${next.id}/slip`, { to: plan.id })).status, 400);
  assert.equal((await P.gm.post(`${S}/${next.id}/slip`, { to: next.id })).status, 400);
  // liste : le plan suivant d'abord, le plan clos ensuite
  const list = (await sarah.get(S)).body;
  assert.deepEqual(list.items.map((p) => p.id), [next.id, plan.id]);
  assert.equal(list.closedCount, 1);
});

test('indices à placer : ce qui reste à révéler sur la campagne, et où chaque indice peut apparaître', async () => {
  const c = (await P.gm.get(`${S}/clues`)).body;
  const by = Object.fromEntries(c.items.map((x) => [x.id, x]));
  assert.equal(by[clue].found, true);
  assert.equal(by[clue2].found, false);
  assert.ok(by[clue2].places.some((p) => p.plan === next.id && p.sceneTitle === 'Les loups'));
  assert.ok(by[clue3].places.some((p) => p.plan === next.id && p.scene === null));
  assert.ok(c.plans.some((p) => p.id === next.id) && !c.plans.some((p) => p.id === plan.id), 'plans ouverts seulement');
  // le co-MJ ne voit pas l'indice « moi seul » du MJ ; un indice publié au groupe n'est plus « à placer »
  const cs = (await sarah.get(`${S}/clues`)).body.items.map((x) => x.id);
  assert.ok(cs.includes(clue2) && !cs.includes(clue3));
  // placer un indice dans plusieurs scènes (et le retirer des autres places)
  const [a, b] = next.scenes.map((s) => s.id);
  const pl = await P.gm.put(`${S}/clues/${clue2}`, { places: [{ plan: next.id, scene: a }, { plan: next.id, scene: b }] });
  assert.equal(pl.status, 200, pl.text);
  const p2 = pl.body.items.find((x) => x.id === clue2).places.map((p) => p.scene).sort();
  assert.deepEqual(p2, [a, b].sort());
  assert.equal((await P.gm.put(`${S}/clues/${clue2}`, { places: [{ plan: plan.id, scene: null }] })).status, 404, 'plan clos');
  assert.equal((await P.gm.put(`${S}/clues/${julienNote}`, { places: [] })).status, 404);
  assert.equal((await P.julien.put(`${S}/clues/${clue2}`, { places: [] })).status, 403);
  assert.equal((await P.gm.post(`${B}/entries/${clue2}/visibility`, { visibility: 'group' })).status, 200);
  assert.ok(!(await P.gm.get(`${S}/clues`)).body.items.some((x) => x.id === clue2));
});

test('MJ invité d’une sortie : les plans partagés de SA sortie et les siens, rien d’autre ; pas d’écran de table', async () => {
  const t = localToday('Europe/Paris');
  const exp = async (title) => { const r = await P.julien.post(`${B}/entries`, { type: 'expedition', title, visibility: 'group', collab: true, data: { status: 'proposed', date: addDays(t, 5), time: '20:00', max: 5, signups: [], gmApproved: false } }); assert.equal(r.status, 201, r.text); return r.body.id; };
  X = await exp('La mine engloutie');
  Y = await exp('La tour du sorcier');
  assert.equal((await P.gm.post(`${B}/expeditions/${X}/gm`, { userId: P.remy.user.id, until: addDays(t, 8) })).status, 200);
  const shared = (await P.gm.post(S, { title: 'Plan de la mine', visibility: 'gm', expeditionId: X, scenes: [{ title: 'L’entrée' }] })).body;
  const mine = (await P.gm.post(S, { title: 'Brouillon de Noah', visibility: 'private', expeditionId: X })).body;
  const other = (await P.gm.post(S, { title: 'Plan de la tour', visibility: 'gm', expeditionId: Y })).body;
  const R_ = P.remy;
  const l = (await R_.get(S)).body;
  assert.deepEqual(l.items.map((p) => p.id), [shared.id]);
  assert.deepEqual(l.expeditions.map((x) => x.id), [X]);
  assert.equal(l.gm, false);
  for (const id of [mine.id, other.id, plan.id, next.id]) assert.equal((await R_.get(`${S}/${id}`)).status, 404, id);
  assert.equal((await R_.get(`${S}/${shared.id}`)).status, 200);
  // il conduit le plan de sa sortie, en crée pour elle seulement, ne le détache pas
  assert.equal((await R_.post(`${S}/${shared.id}/ops`, { op: 'next' })).status, 200);
  assert.equal((await R_.post(S, { title: 'Sans sortie' })).status, 403);
  assert.equal((await R_.post(S, { title: 'Autre sortie', expeditionId: Y })).status, 403);
  const own = await R_.post(S, { title: 'Mes notes de la mine', expeditionId: X, visibility: 'gm' });
  assert.equal(own.status, 201, own.text);
  assert.equal((await P.gm.get(`${S}/${own.body.id}`)).body.ownerName, 'remy');
  assert.equal((await R_.put(`${S}/${shared.id}`, { expeditionId: null })).status, 403);
  // il ne relie que ce qu'il peut lire, et ne montre rien sur l'écran de table
  assert.equal((await R_.put(`${S}/${shared.id}`, { scenes: [{ title: 'x', handouts: [enc] }] })).status, 400);
  assert.equal((await R_.post(`${S}/${shared.id}/tv`, { entryId: npc })).status, 403);
  // une fiche reliée par le MJ qu'il ne peut pas lire reste « non accessible », sans titre ; il garde le lien en modifiant
  const sc = (await P.gm.get(`${S}/${shared.id}`)).body.scenes[0];
  assert.equal((await P.gm.put(`${S}/${shared.id}`, { scenes: [{ id: sc.id, title: 'L’entrée', place }] })).status, 200);
  const seen = (await R_.get(`${S}/${shared.id}`)).body;
  assert.deepEqual(seen.scenes[0].place, { id: place, missing: true });
  assert.ok(!JSON.stringify(seen).includes('Le moulin brûlé'));
  const kept = await R_.put(`${S}/${shared.id}`, { scenes: [{ id: sc.id, title: 'L’entrée du puits', place }] });
  assert.equal(kept.status, 200, kept.text);
  assert.equal((await P.gm.get(`${S}/${shared.id}`)).body.scenes[0].place.title, 'Le moulin brûlé');
  // période retirée : plus rien
  assert.equal((await P.gm.post(`${B}/expeditions/${X}/gm`, { userId: null })).status, 200);
  assert.equal((await R_.get(S)).status, 403);
  assert.equal((await R_.get(`${S}/${shared.id}`)).status, 403);
});

test('ancien MJ redevenu joueur : ne relit plus ses plans, même par /entries ; module éteint : tout est refusé', async () => {
  const own = (await sarah.post(S, { title: 'Plan de Sarah', visibility: 'private' })).body;
  assert.equal((await sarah.get(`${B}/entries/${own.id}`)).status, 200);
  assert.equal((await P.gm.patch(`${B}/members/${sarah.user.id}`, { role: 'player' })).status, 200);
  assert.equal((await sarah.get(S)).status, 403);
  assert.equal((await sarah.get(`${B}/entries/${own.id}`)).status, 404);
  assert.ok(!(await sarah.get(`${B}/entries?limit=200`)).body.items.some((e) => e.id === own.id));
  // revue serveur (2.10) : ni par l'export de « mes données » (JSON, Markdown)
  for (const scope of ['mine', 'readable']) {
    assert.ok(!JSON.stringify((await sarah.get(`${B}/export?format=json&scope=${scope}`)).body).includes(own.id), scope);
  }
  const md = await sarah.get(`${B}/export?format=md&scope=mine`); // les noms de fichiers du zip restent lisibles
  assert.equal(md.status, 200);
  assert.ok(!md.text.includes('Plan de Sarah'));
  // module « scenes » éteint (A14) : routes refusées, écran de table vidé ; rallumé : tout revient
  assert.equal((await P.gm.post(`${S}/${next.id}/tv`, { entryId: npc })).status, 200);
  assert.equal((await show()).body.revealed.id, npc);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: ['scenes'] } } })).status, 200);
  const r = await P.gm.get(S);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'module_off');
  assert.equal((await P.gm.get(`${S}/current`)).status, 403);
  assert.notEqual((await show()).body.revealed?.id, npc);
  assert.equal((await P.gm.patch(B, { settings: { modules: { off: [] } } })).status, 200);
  assert.equal((await P.gm.get(S)).status, 200);
  assert.equal((await show()).body.revealed.id, npc);
});
