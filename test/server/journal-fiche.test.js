// Journal d'événements de la fiche et du combat (3.1, lot 5, BK4) et frise de la fiche (JO5) : écriture et relecture,
// instantanés (premier, tous les 25 gestes, écriture hors journal), état exact à une date, comparaison, retour à un moment
// (un seul geste annulable, marques du MJ gardées), rétablir, compactage et rétention, reprise des révisions d'avant la
// 3.1, bilan de combat exact et selon les droits, journal du combat, archive de campagne, chuchotements jamais au journal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as journal from '../../server/services/journal-fiche.js';

let srv, P, cid, perso;
const C = (p = '') => `/api/campaigns/${cid}${p}`;
const act = (client, id, action, args) => client.post(C(`/characters/${id}/actions`), { action, args });
const db = () => srv.ctx.db;
const fiche = (id) => JSON.parse(db().prepare('SELECT sheet FROM characters WHERE id = ?').get(id).sheet);

before(async () => {
  srv = await startServer(); P = await party(srv); cid = P.cid;
  const r = await P.julien.post(C('/characters'), { name: 'Aldo', options: { class: 'fighter', level: 3 }, shareGroup: 'status', shareGm: 'full' });
  assert.equal(r.status, 201, r.text);
  perso = r.body.id;
});
after(async () => { await srv.close(); });

test('chaque geste au journal : diff exact, faits, auteur, lien vers la révision ; frise du joueur', async () => {
  assert.equal((await act(P.julien, perso, 'damage', { amount: 3 })).status, 200);
  assert.equal((await act(P.julien, perso, 'itemAdd', { name: 'Corde', qty: 1 })).status, 200);
  const evs = db().prepare('SELECT * FROM journal_events WHERE character_id = ? ORDER BY id').all(perso);
  assert.deepEqual(evs.map((e) => e.kind), ['created', 'damage', 'itemAdd']);
  const dmg = evs[1];
  assert.equal(dmg.actor_id, P.julien.user.id);
  assert.ok(dmg.revision_id, 'relié à la révision qui garde la fiche d’avant');
  const f = JSON.parse(dmg.facts);
  assert.equal(f.pv[0] - f.pv[1], 3, 'PV avant/après');
  assert.equal(dmg.milestone, 0, 'des PV ne sont pas un jalon');
  assert.equal(evs[2].milestone, 1, 'un objet est un jalon');
  // le diff rejoue exactement la révision : avant (révision) + diff = après (geste suivant)
  const rev = db().prepare('SELECT sheet FROM character_revisions WHERE id = ?').get(dmg.revision_id);
  const { appliquer, egal } = await import('../../shared/journal.js');
  const rev2 = db().prepare('SELECT sheet FROM character_revisions WHERE id = ?').get(evs[2].revision_id);
  assert.ok(egal(appliquer(JSON.parse(rev.sheet), JSON.parse(dmg.diff)), JSON.parse(rev2.sheet)));
  // frise : jalons par défaut, tout avec tout=1
  const fr = await P.julien.get(C(`/characters/${perso}/timeline`));
  assert.equal(fr.status, 200);
  assert.equal(fr.body.access, 'owner');
  assert.equal(fr.body.peutRevenir, true);
  assert.deepEqual(fr.body.items.map((x) => x.kind), ['itemAdd', 'created']);
  const tout = (await P.julien.get(C(`/characters/${perso}/timeline?tout=1`))).body;
  assert.equal(tout.items.length, 3);
  assert.match(tout.items[0].q, /Corde/);
  assert.equal(tout.items[0].byName, P.julien.user.displayName);
});

test('frise selon les droits : MJ (partage complet), MJ en partage « état » (niveaux seuls), autre joueur et invité refusés', async () => {
  const gm = await P.gm.get(C(`/characters/${perso}/timeline?tout=1`));
  assert.equal(gm.status, 200);
  assert.equal(gm.body.access, 'full');
  assert.equal(gm.body.peutRevenir, false);
  assert.equal((await P.remy.get(C(`/characters/${perso}/timeline`))).status, 403);
  assert.equal((await P.guest.get(C(`/characters/${perso}/timeline`))).status, 403);
  assert.equal((await P.remy.get(C(`/characters/${perso}/timeline/state`))).status, 403);
  // fiche masquée au MJ (partage « état ») : seulement les niveaux, jamais l'état complet
  const cache = (await P.remy.post(C('/characters'), { name: 'Bérénice', options: { class: 'wizard', level: 3 }, shareGm: 'status', shareGroup: 'name' })).body.id;
  await act(P.remy, cache, 'itemAdd', { name: 'Grimoire secret', qty: 1 });
  const st = await P.gm.get(C(`/characters/${cache}/timeline?tout=1`));
  assert.equal(st.status, 200);
  assert.equal(st.body.access, 'status');
  assert.doesNotMatch(JSON.stringify(st.body), /Grimoire secret/, 'aucun objet d’une fiche masquée');
  assert.equal((await P.gm.get(C(`/characters/${cache}/timeline/state`))).status, 403);
  assert.equal((await P.gm.get(C(`/characters/${cache}/timeline/compare`))).status, 403);
  assert.equal((await P.gm.post(C(`/characters/${cache}/revert`), { event: 1 })).status, 403, 'le MJ ne revient jamais sur la fiche d’un joueur');
  // autre campagne : introuvable
  const other = (await P.gm.post('/api/campaigns', { name: 'Ailleurs' })).body;
  assert.equal((await P.gm.get(`/api/campaigns/${other.id}/characters/${perso}/timeline`)).status, 404);
});

test('état à un moment (événement ou date) et comparaison en éléments simples', async () => {
  const tout = (await P.julien.get(C(`/characters/${perso}/timeline?tout=1`))).body.items;
  const cree = tout.find((x) => x.kind === 'created');
  const st = await P.julien.get(C(`/characters/${perso}/timeline/state?event=${cree.id}`));
  assert.equal(st.status, 200);
  assert.equal(st.body.approx, false);
  assert.ok(!st.body.sheet.inventory.some((x) => x.name === 'Corde'), 'avant la corde');
  // à une date : la fiche après le dernier geste d'avant cette date
  const d = (await P.julien.get(C(`/characters/${perso}/timeline/state?at=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`))).body;
  assert.ok(d.sheet.inventory.some((x) => x.name === 'Corde'));
  assert.equal((await P.julien.get(C(`/characters/${perso}/timeline/state?at=2001-01-01T00:00:00Z`))).status, 404);
  assert.equal((await P.julien.get(C(`/characters/${perso}/timeline/state?event=999999`))).status, 404);
  const cmp = await P.julien.get(C(`/characters/${perso}/timeline/compare?de=${cree.id}&a=now`));
  assert.equal(cmp.status, 200);
  const k = cmp.body.changes.map((x) => x.k);
  assert.ok(k.includes('obj+'), JSON.stringify(cmp.body.changes));
  assert.ok(k.includes('pv'));
  assert.equal(cmp.body.changes.find((x) => x.k === 'obj+').n, 'Corde');
});

test('annuler puis rétablir : exactement l’état d’avant l’annulation ; rien à rétablir après un autre geste', async () => {
  await act(P.julien, perso, 'money', { amount: 7, unit: 'gp' });
  const avant = fiche(perso);
  assert.equal((await P.julien.post(C(`/characters/${perso}/undo`), {})).status, 200);
  assert.notDeepEqual(fiche(perso).money, avant.money);
  const r = await P.julien.post(C(`/characters/${perso}/redo`), {});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(fiche(perso).money, avant.money, 'rétabli exactement');
  // le geste annulé est marqué, l'annulation et le rétablissement sont au journal
  const evs = db().prepare("SELECT kind, undone_by FROM journal_events WHERE character_id = ? AND kind IN ('money', 'undo', 'redo') ORDER BY id").all(perso);
  assert.deepEqual(evs.map((e) => e.kind), ['money', 'undo', 'redo']);
  assert.ok(evs[0].undone_by, 'le geste annulé connaît son annulation');
  // une annulation suivie d'un autre geste : plus rien à rétablir
  assert.equal((await P.julien.post(C(`/characters/${perso}/undo`), {})).status, 200);
  await act(P.julien, perso, 'money', { amount: 2, unit: 'sp' });
  const no = await P.julien.post(C(`/characters/${perso}/redo`), {});
  assert.equal(no.status, 409);
  assert.equal(no.body.error.code, 'nothing_to_redo');
  assert.equal((await P.gm.post(C(`/characters/${perso}/redo`), {})).status, 403, 'le joueur seul');
});

test('revenir à un moment : un seul geste annulable, bonus du MJ d’aujourd’hui gardés', async () => {
  const cree = (await P.julien.get(C(`/characters/${perso}/timeline?tout=1&limit=200`))).body.items.find((x) => x.kind === 'created');
  assert.equal((await P.gm.post(C(`/characters/${perso}/gm-bonuses`), { target: 'ac', value: 1, label: 'Bénédiction' })).status, 201);
  const avant = fiche(perso);
  const r = await P.julien.post(C(`/characters/${perso}/revert`), { event: cree.id });
  assert.equal(r.status, 200, r.text);
  const apres = fiche(perso);
  assert.ok(!apres.inventory.some((x) => x.name === 'Corde'), 'la fiche d’alors');
  assert.ok(apres.bonuses.some((b) => b.source === 'gm' && b.label === 'Bénédiction'), 'bonus du MJ gardé');
  const ev = db().prepare("SELECT * FROM journal_events WHERE character_id = ? AND kind = 'revert'").get(perso);
  assert.equal(ev.milestone, 1);
  // un seul geste : annuler le retour rend la fiche d'avant
  assert.equal((await P.julien.post(C(`/characters/${perso}/undo`), {})).status, 200);
  const back = fiche(perso);
  assert.deepEqual(back.inventory, avant.inventory);
  assert.deepEqual(back.money, avant.money);
  // version périmée : 409 ; moment inconnu : 404
  assert.equal((await P.julien.post(C(`/characters/${perso}/revert`), { event: cree.id, ifVersion: 1 })).status, 409);
  assert.equal((await P.julien.post(C(`/characters/${perso}/revert`), { event: 999999 })).status, 404);
});

test('instantanés : au premier geste, tous les 25 gestes, après une écriture hors journal ; état toujours exact', async () => {
  const id = (await P.julien.post(C('/characters'), { name: 'Brin', options: { class: 'rogue', level: 3 } })).body.id;
  for (let i = 0; i < 30; i++) await act(P.julien, id, 'money', { amount: 1, unit: 'cp' });
  const sn = db().prepare('SELECT before_event FROM journal_snapshots WHERE character_id = ? ORDER BY before_event').all(id);
  assert.equal(sn.length, 2, `instantané de départ + un tous les ${journal.PAS_INSTANTANE} gestes`);
  // écriture qui ne passe pas par le journal (ancien code, réparation à la main) : instantané de reprise au geste suivant
  const s = fiche(id); s.notes = 'écrit hors journal';
  db().prepare('UPDATE characters SET sheet = ? WHERE id = ?').run(JSON.stringify(s), id);
  await act(P.julien, id, 'money', { amount: 1, unit: 'cp' });
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM journal_snapshots WHERE character_id = ?').get(id).n, 3);
  // l'état après chaque geste = la révision du geste suivant (fiche d'avant celui-ci)
  const evs = db().prepare('SELECT id, revision_id FROM journal_events WHERE character_id = ? ORDER BY id').all(id);
  for (let i = 0; i < evs.length - 1; i++) {
    const r = journal.etatApres(srv.ctx, id, evs[i].id);
    const rev = JSON.parse(db().prepare('SELECT sheet FROM character_revisions WHERE id = ?').get(evs[i + 1].revision_id).sheet);
    assert.deepEqual(r.sheet, rev, `état après l’événement ${i}`);
  }
  assert.deepEqual(journal.etatApres(srv.ctx, id, evs[evs.length - 1].id).sheet, fiche(id));
});

test('reprise des révisions d’avant la 3.1 : événements « backfill » à la première lecture', async () => {
  const id = (await P.julien.post(C('/characters'), { name: 'Ancien', options: { class: 'cleric', level: 3 } })).body.id;
  await act(P.julien, id, 'itemAdd', { name: 'Lanterne', qty: 1 });
  await act(P.julien, id, 'damage', { amount: 2 });
  // comme avant la 3.1 : des révisions, aucun événement
  db().prepare('DELETE FROM journal_events WHERE character_id = ?').run(id);
  db().prepare('DELETE FROM journal_snapshots WHERE character_id = ?').run(id);
  const fr = (await P.julien.get(C(`/characters/${id}/timeline?tout=1`))).body;
  assert.ok(fr.items.length >= 2);
  assert.ok(fr.items.every((x) => x.kind === 'backfill'));
  assert.ok(fr.items.some((x) => x.faits?.obj?.plus?.[0]?.n === 'Lanterne'));
  const premier = fr.items[fr.items.length - 1];
  const st = (await P.julien.get(C(`/characters/${id}/timeline/state?event=${fr.items[0].id}`))).body;
  assert.deepEqual(st.sheet, fiche(id), 'le dernier événement repris mène à la fiche actuelle');
  assert.ok(premier.id < fr.items[0].id);
  // la tâche de reprise ne refait rien
  assert.equal(journal.repriseLot(srv.ctx).fiches, 0);
});

test('compactage et rétention : diffs effacés après 90 jours (instantané de fin de journée), gestes ordinaires après un an', async () => {
  const id = (await P.julien.post(C('/characters'), { name: 'Vieux', options: { class: 'bard', level: 3 } })).body.id;
  await act(P.julien, id, 'money', { amount: 3, unit: 'gp' });
  await act(P.julien, id, 'itemAdd', { name: 'Luth', qty: 1 });
  await act(P.julien, id, 'damage', { amount: 1 });
  const fin = fiche(id);
  const evs = db().prepare('SELECT id, kind FROM journal_events WHERE character_id = ? ORDER BY id').all(id);
  const vieux = new Date(Date.now() - 100 * 86400000).toISOString();
  db().prepare('UPDATE journal_events SET created_at = ? WHERE character_id = ?').run(vieux, id);
  const r = journal.compacter(srv.ctx);
  assert.ok(r.compactes >= evs.length);
  const apres = db().prepare('SELECT diff, compacted FROM journal_events WHERE character_id = ?').all(id);
  assert.ok(apres.every((e) => e.compacted === 1 && e.diff === null));
  // état d'un moment compacté : la fin de journée, marqué approximatif ; revenir y est refusé
  const st = journal.etatApres(srv.ctx, id, evs[1].id);
  assert.equal(st.approx, true);
  assert.deepEqual(journal.etatApres(srv.ctx, id, evs[evs.length - 1].id).sheet, fin, 'fin de journée exacte');
  const rv = await P.julien.post(C(`/characters/${id}/revert`), { event: evs[1].id });
  assert.equal(rv.status, 400);
  assert.equal(rv.body.error.code, 'journal_compacted');
  // plus d'un an : les gestes ordinaires partent, les jalons (création, objet) restent
  db().prepare('UPDATE journal_events SET created_at = ? WHERE character_id = ?').run(new Date(Date.now() - 400 * 86400000).toISOString(), id);
  journal.compacter(srv.ctx);
  const restes = db().prepare('SELECT kind FROM journal_events WHERE character_id = ? ORDER BY id').all(id).map((e) => e.kind);
  assert.ok(restes.includes('created') && restes.includes('itemAdd'));
  assert.ok(!restes.includes('money') && !restes.includes('damage'));
});

test('combat : chaque opération au journal ; bilan exact par combattant, selon les droits', async () => {
  const id = (await P.julien.post(C('/characters'), { name: 'Garde', options: { class: 'fighter', level: 3 }, shareGroup: 'name', shareGm: 'full' })).body.id;
  const cb = (await P.gm.post(C('/combats'), { name: 'Embuscade', combatants: [{ kind: 'npc', name: 'Gobelin', hp: 7, init: 12, showHp: true }, { kind: 'npc', name: 'Ombre', hp: 20, init: 2, hidden: true }] })).body;
  let r = await P.julien.post(C(`/combats/${cb.id}/ops`), { action: 'join', args: { characterId: id, init: 15 } });
  assert.equal(r.status, 200, r.text);
  const gob = r.body.order.find((x) => x.name === 'Gobelin');
  const ombre = (cb.order || cb.state?.order || []).find((x) => x.name === 'Ombre');
  assert.ok(ombre, 'le MJ voit la créature cachée');
  // le tour du personnage : le MJ note 5 dégâts au gobelin (attribués au personnage dont c'est le tour)
  r = await P.gm.post(C(`/combats/${cb.id}/ops`), { action: 'update', args: { id: gob.id, damage: 5 } });
  assert.equal(r.status, 200, r.text);
  await P.gm.post(C(`/combats/${cb.id}/ops`), { action: 'update', args: { id: ombre.id, damage: 4 } });
  await P.gm.post(C(`/combats/${cb.id}/ops`), { action: 'next', args: {} });
  // le personnage perd 6 PV puis en regagne 2 (sur sa fiche, pendant le combat)
  await act(P.julien, id, 'damage', { amount: 6 });
  await act(P.julien, id, 'heal', { amount: 2 });
  // un geste annulé ne compte pas
  await act(P.julien, id, 'damage', { amount: 9 });
  await P.julien.post(C(`/characters/${id}/undo`), {});
  const ops = db().prepare('SELECT kind FROM journal_events WHERE combat_id = ? ORDER BY id').all(cb.id).map((e) => e.kind);
  assert.ok(ops.includes('start') && ops.includes('join') && ops.includes('update') && ops.includes('next'), ops.join());
  const b = (await P.gm.get(C(`/combats/${cb.id}/report`))).body;
  const de = (nom) => b.combattants.find((x) => x.nom === nom);
  assert.equal(de('Gobelin').recus, 5);
  assert.equal(de('Garde').recus, 6);
  assert.equal(de('Garde').soins, 2);
  assert.equal(de('Garde').infliges, 9, 'dégâts faits pendant son tour');
  assert.equal(de('Ombre').recus, 4);
  // l'autre joueur : ni la créature cachée ni les PV d'un personnage qui ne lui est montré que par son nom
  const rb = (await P.remy.get(C(`/combats/${cb.id}/report`))).body;
  assert.equal(rb.combattants.find((x) => x.nom === 'Ombre'), undefined);
  assert.ok(!rb.combattants.some((x) => x.nom === 'Garde' && (x.recus || x.soins)));
  assert.equal(rb.combattants.find((x) => x.nom === 'Gobelin').recus, 5);
  // journal du combat : le MJ voit tout, l'autre joueur les lignes qu'il peut lire
  const jm = (await P.gm.get(C(`/combats/${cb.id}/journal`))).body;
  const jr = (await P.remy.get(C(`/combats/${cb.id}/journal`))).body;
  assert.ok(jm.items.length > jr.items.length);
  assert.doesNotMatch(JSON.stringify(jr), /Ombre/);
  assert.ok(jm.items.some((x) => x.lignes.some((l) => /Gobelin/.test(l.q))));
  const other = (await P.gm.post('/api/campaigns', { name: 'Autre table' })).body;
  assert.equal((await P.gm.get(`/api/campaigns/${other.id}/combats/${cb.id}/report`)).status, 404);
});

test('les chuchotements ne vont jamais au journal ; sans journal (ctx.journalCoupe), un geste reste un geste', async () => {
  const n = () => db().prepare('SELECT COUNT(*) AS n FROM journal_events').get().n;
  const avant = n();
  assert.equal((await P.gm.post(C('/sessions'), { title: 'Soirée' })).status, 201);
  const w = await P.julien.post(C('/whispers'), { with: [P.remy.user.id], body: 'psst' });
  assert.equal(w.status, 201, w.text);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM journal_events WHERE label LIKE '%psst%' OR diff LIKE '%psst%'").get().n, 0);
  assert.ok(n() >= avant);
  srv.ctx.journalCoupe = true;
  try {
    const m = n();
    assert.equal((await act(P.julien, perso, 'money', { amount: 1, unit: 'cp' })).status, 200);
    assert.equal(n(), m, 'rien d’écrit au journal');
  } finally { srv.ctx.journalCoupe = false; }
});

test('archive de campagne : le journal part avec les personnages exportés et revient avec des identifiants neufs', async () => {
  const { collect } = await import('../../server/services/campaignarchive.js');
  await P.julien.put(C('/lifecycle/consent'), { consent: true });
  const gmUser = { id: P.gm.user.id, isAdmin: true };
  const { data } = collect(srv.ctx, gmUser, cid);
  const j = data.journal;
  assert.ok(j && Array.isArray(j.evenements) && j.evenements.length > 0, 'événements exportés');
  assert.ok(j.evenements.every((e) => !e.character_id || data.characters.some((c) => c.id === e.character_id)), 'seulement les personnages exportés');
  assert.ok(!data.characters.some((c) => c.owner_id === P.remy.user.id), 'rémy n’a pas donné son accord');
  assert.ok(!j.evenements.some((e) => e.character_id && db().prepare('SELECT owner_id FROM characters WHERE id = ?').get(e.character_id)?.owner_id === P.remy.user.id));
  assert.ok(Array.isArray(j.instantanes));
  // import direct dans une campagne neuve (fonction du service, identifiants remplacés)
  const neuf = (await P.gm.post('/api/campaigns', { name: 'Copie' })).body.id;
  const nouveau = (await P.gm.post(`/api/campaigns/${neuf}/characters`, { name: 'Copie d’Aldo' })).body.id;
  const n = srv.ctx.db.transaction(() => journal.depuisArchive(srv.ctx, neuf, j, (x) => (x === perso ? nouveau : undefined), () => null))();
  assert.ok(n > 0);
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM journal_events WHERE character_id = ? AND campaign_id = ?').get(nouveau, neuf).n > n - 1, true);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM journal_events WHERE campaign_id = ? AND character_id IS NOT NULL AND character_id != ?").get(neuf, nouveau).n, 0);
});
