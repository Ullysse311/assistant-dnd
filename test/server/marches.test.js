// 2.0 (chantier H « MJ et Marches ») : XP attribuée par le MJ (endpoint réservé, journalisé, notifié), progression aux
// jalons, clôture d'expédition et chroniqueur, matière du rapport (rien que ce que le groupe peut lire), rapport relié.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { openDb } from '../../server/db/index.js';
import * as xp from '../../server/services/xp.js';
import * as marches from '../../server/services/marches.js';
import * as display from '../../server/services/display.js';
import { render } from '../../server/services/notifications.js';
import { rleEncode } from '../../shared/mapdata.js';

let srv, P, B, tobin, mass, gmOther, otherCid, otherChar, hugo;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', options: { name: 'Tobin', class: 'rogue', level: 1 }, shareGroup: 'status', shareGm: 'status' })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', options: { name: 'Mass Baf', class: 'monk', level: 4 }, shareGm: 'full' })).body.id;
  // MJ (et administrateur) d'une autre campagne, avec son propre personnage
  gmOther = await srv.userClient('zoe', { isAdmin: true });
  otherCid = (await gmOther.post('/api/campaigns', { name: 'Autre table' })).body.id;
  otherChar = (await gmOther.post(`/api/campaigns/${otherCid}/characters`, { name: 'Intrus', options: { name: 'Intrus', class: 'fighter', level: 2 } })).body.id;
  // joueur anglophone
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  hugo = srv.client();
  hugo.user = (await hugo.post(`/api/invites/${inv.token}/accept`, { username: 'hugo', password: 'motdepasse-solide', displayName: 'Hugo', lang: 'en' })).body.user;
});
after(async () => { await srv.close(); });

const sheetOf = async (client, id) => (await client.get(`${B}/characters/${id}`)).body.sheet;

test('XP : réservée au MJ de la campagne (joueur, autre joueur, invité, MJ d’une autre campagne, non connecté, écran de table)', async () => {
  const body = { awards: [{ characterId: tobin, amount: 300 }], reason: 'Gobelins' };
  const url = `${B}/xp-awards`;
  assert.equal((await P.julien.post(url, body)).status, 403, 'le joueur ne s’attribue pas d’XP « du MJ »');
  assert.equal((await P.remy.post(url, body)).status, 403, 'un autre joueur non plus');
  assert.equal((await P.guest.post(url, body)).status, 403, 'ni un invité');
  assert.equal((await gmOther.post(url, body)).status, 404, 'MJ (et admin) d’une autre campagne : la campagne n’existe pas pour lui');
  assert.equal((await gmOther.post(`/api/campaigns/${otherCid}/xp-awards`, body)).status, 404, 'ni par sa propre campagne (personnage d’ailleurs)');
  assert.equal((await srv.client().post(url, body)).status, 401);
  // journal et retrait : MJ seulement
  for (const c of [P.julien, P.remy, P.guest]) assert.equal((await c.get(url)).status, 403);
  assert.equal((await gmOther.get(url)).status, 404);
  // jeton d'écran de table : il n'ouvre aucune autre route, et l'acteur « affichage » est refusé par le service
  const tok = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body;
  const anon = srv.client();
  assert.equal((await anon.post(url, body, { authorization: `Bearer ${tok.token}` })).status, 401);
  assert.equal((await anon.get(`/api/display/${tok.token}/xp-awards`)).status, 404);
  const row = display.resolve(srv.ctx, tok.token);
  const dActor = display.actorOf(row);
  await assert.rejects(() => xp.award(srv.ctx, dActor, body), (e) => e.status === 403);
  assert.throws(() => xp.journal(srv.ctx, dActor, {}), (e) => e.status === 403);
  assert.throws(() => xp.milestone(srv.ctx, dActor, { characterIds: [tobin] }), (e) => e.status === 403);
  // un acteur forgé « isGm » mais de rôle invité est refusé aussi
  await assert.rejects(() => xp.award(srv.ctx, { ...dActor, isGm: true }, body), (e) => e.status === 403);
  // rien n'a été écrit
  assert.equal((await sheetOf(P.julien, tobin)).xp || 0, 0);
});

test('XP : validation (montant nul, trop grand, doublon, personnage inconnu ou d’une autre campagne, session inconnue)', async () => {
  const url = `${B}/xp-awards`;
  assert.equal((await P.gm.post(url, { awards: [] })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 0 }] })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 2.5 }] })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 1e7 }] })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 10 }, { characterId: tobin, amount: 10 }] })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: 'inconnu', amount: 10 }] })).status, 404);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: otherChar, amount: 10 }] })).status, 404, 'personnage d’une autre campagne');
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 10 }], sessionId: 'nope' })).status, 400);
  assert.equal((await P.gm.post(url, { awards: [{ characterId: tobin, amount: 10 }], reason: 'x'.repeat(201) })).status, 400);
  // une erreur sur la 2e cible : rien n'est écrit sur la 1re
  assert.equal((await P.gm.post(url, { awards: [{ characterId: mass, amount: 10 }, { characterId: 'inconnu', amount: 10 }] })).status, 404);
  assert.equal((await sheetOf(P.remy, mass)).xp || 0, 0);
  // message en anglais pour un MJ anglophone
  await P.gm.patch('/api/me', { lang: 'en' });
  assert.equal((await P.gm.post(url, { awards: [] })).body.error.message, 'Choose at least one character.');
  await P.gm.patch('/api/me', { lang: 'fr' });
});

test('XP : attribuée par le moteur, signée, journalisée, notifiée dans la langue du joueur ; partage « état » respecté', async () => {
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 3' })).body;
  const v0 = (await P.julien.get(`${B}/characters/${tobin}`)).body.version;
  const r = await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: tobin, amount: 300 }, { characterId: mass, amount: 250 }], reason: 'Gobelins du moulin', sessionId: s.id });
  assert.equal(r.status, 201, r.text);
  const [a, b] = r.body.items;
  assert.equal(a.amount, 300); assert.equal(a.total, undefined, 'Tobin montre seulement son état au MJ : pas de total');
  assert.equal(b.total, 2950, 'Mass Baf montre sa fiche entière (niveau 4 : part du seuil de 2 700 XP, SRD p. 23)');
  assert.ok(!JSON.stringify(r.body).includes('abilities'), 'aucune fiche dans la réponse');
  // fiche : total, registre signé, révision (historique du joueur)
  const sh = await sheetOf(P.julien, tobin);
  assert.equal(sh.xp, 300);
  const line = sh.xpLog.at(-1);
  assert.equal(line.amount, 300); assert.equal(line.reason, 'Gobelins du moulin'); assert.equal(line.by, 'Noah'); assert.match(line.id, /^gm/);
  assert.equal(line.session, String(s.data.number));
  assert.equal((await P.julien.get(`${B}/characters/${tobin}`)).body.version, v0 + 1);
  const hist = (await P.julien.get(`${B}/characters/${tobin}/history`)).body.items;
  assert.match(hist[0].q, /^XP \+300/);
  // notification : niveau 2 disponible (300 XP, SRD p. 23), texte dans la langue du joueur
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'xp_award');
  assert.ok(n); assert.equal(n.payload.amount, 300); assert.equal(n.payload.levelUpAvailable, true); assert.equal(n.payload.nextLevel, 2);
  assert.match(n.payload.title, /\+300 XP pour Tobin \(Gobelins du moulin\)/);
  assert.equal(render('xp_award', n.payload, 'fr').title, 'XP du MJ : montée de niveau possible');
  assert.equal(render('xp_award', n.payload, 'en').title, 'XP from the GM: you can level up');
  // l'autre joueur n'est pas prévenu de l'XP de Tobin
  assert.ok(!(await P.remy.get('/api/notifications')).body.items.some((x) => x.kind === 'xp_award' && x.payload.characterId === tobin));
  // le joueur peut annuler cette modification de sa fiche comme toute autre
  // journal : MJ seulement, les deux lignes, même lot
  const j = (await P.gm.get(`${B}/xp-awards`)).body;
  assert.equal(j.progression, 'xp');
  assert.equal(j.items.length, 2); assert.equal(j.items[0].batchId, j.items[1].batchId);
  assert.deepEqual(j.items.map((x) => x.characterName).sort(), ['Mass Baf', 'Tobin']);
  assert.equal(j.items[0].actorName, 'Noah'); assert.equal(j.items[0].sessionId, s.id);
  // activité : la ligne de Tobin (partage « état ») n'a pas de détail pour un autre joueur
  const act = (await P.remy.get(`${B}/activity`)).body.items.filter((x) => x.characterId === tobin);
  assert.ok(act.every((x) => !x.detail), JSON.stringify(act));
  // joueur anglophone : libellés en anglais
  const hc = (await hugo.post(`${B}/characters`, { name: 'Alyiosha', options: { name: 'Alyiosha', class: 'ranger', level: 3 } })).body.id;
  await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: hc, amount: 50 }], reason: 'Wolves' });
  const hn = (await hugo.get('/api/notifications')).body.items.find((x) => x.kind === 'xp_award');
  assert.equal(hn.payload.title, '+50 XP for Alyiosha (Wolves)');
  assert.equal(hn.payload.levelUpAvailable, false);
  assert.match((await hugo.get(`${B}/characters/${hc}/history`)).body.items[0].q, /^XP \+50/);
});

test('XP : retrait d’une attribution par le MJ (ligne retirée de la fiche, journal marqué, joueur prévenu)', async () => {
  const r = (await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: mass, amount: 40 }], reason: 'Erreur' })).body;
  const id = r.items[0].id;
  const before = (await sheetOf(P.remy, mass)).xp;
  assert.equal((await P.remy.del(`${B}/xp-awards/${id}`)).status, 403);
  assert.equal((await P.guest.del(`${B}/xp-awards/${id}`)).status, 403);
  assert.equal((await gmOther.del(`${B}/xp-awards/${id}`)).status, 404);
  const d = await P.gm.del(`${B}/xp-awards/${id}`);
  assert.equal(d.status, 200, d.text); assert.equal(d.body.sheetChanged, true);
  const sh = await sheetOf(P.remy, mass);
  assert.equal(sh.xp, before - 40);
  assert.ok(!sh.xpLog.some((x) => x.reason === 'Erreur'));
  assert.ok((await P.gm.get(`${B}/xp-awards`)).body.items.find((x) => x.id === id).removedAt);
  assert.equal((await P.gm.del(`${B}/xp-awards/${id}`)).status, 404, 'déjà retirée');
  const n = (await P.remy.get('/api/notifications')).body.items.find((x) => x.kind === 'xp_award' && x.payload.action === 'removed');
  assert.ok(n); assert.match(n.payload.title, /XP retirée par le MJ : −40 XP pour Mass Baf/);
  // audit de sécurité 2.0 (M-4) : le joueur ne retire plus lui-même une ligne d'XP du MJ ; le MJ la retire
  const r2 = (await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: mass, amount: 15 }] })).body;
  const sh2 = await sheetOf(P.remy, mass);
  const line = sh2.xpLog.at(-1);
  assert.equal((await P.remy.post(`${B}/characters/${mass}/actions`, { action: 'xp', args: { remove: line.id } })).status, 403);
  const xp0 = (await sheetOf(P.remy, mass)).xp;
  const d2 = await P.gm.del(`${B}/xp-awards/${r2.items[0].id}`);
  assert.equal(d2.body.sheetChanged, true);
  assert.equal((await sheetOf(P.remy, mass)).xp, xp0 - 15);
});

test('progression aux jalons : pas d’attribution d’XP ; annonce de montée de niveau sans écrire dans la fiche', async () => {
  assert.equal((await P.julien.patch(B, { settings: { progression: 'milestones' } })).status, 403, 'réglage réservé au MJ');
  assert.equal((await P.gm.patch(B, { settings: { progression: 'milestones' } })).status, 200);
  const r = await P.gm.post(`${B}/xp-awards`, { awards: [{ characterId: tobin, amount: 100 }] });
  assert.equal(r.status, 400); assert.equal(r.body.error.code, 'progression_milestones');
  assert.equal((await P.gm.get(`${B}/xp-awards`)).body.progression, 'milestones');
  const v0 = (await P.julien.get(`${B}/characters/${tobin}`)).body.version;
  for (const c of [P.julien, P.remy, P.guest]) assert.equal((await c.post(`${B}/milestones`, { characterIds: [tobin] })).status, 403);
  assert.equal((await gmOther.post(`${B}/milestones`, { characterIds: [tobin] })).status, 404);
  assert.equal((await P.gm.post(`${B}/milestones`, { characterIds: [otherChar] })).status, 404);
  const m = await P.gm.post(`${B}/milestones`, { characterIds: [tobin], note: 'Le moulin est sauvé' });
  assert.equal(m.status, 201, m.text);
  assert.equal((await P.julien.get(`${B}/characters/${tobin}`)).body.version, v0, 'la fiche n’est pas modifiée');
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'milestone');
  assert.match(n.payload.title, /Tobin : le MJ annonce une montée de niveau \(Le moulin est sauvé\)/);
  assert.equal(render('milestone', n.payload, 'en').title, 'Level up announced');
  await P.gm.patch(B, { settings: { progression: 'xp' } });
  assert.equal(xp.progressionOf(srv.ctx, P.cid), 'xp');
});

// ------------------------------------------------------------ expéditions : chroniqueur et rapport
async function expedition(by, extra = {}) {
  const e = (await by.post(`${B}/entries`, { type: 'expedition', title: 'Le moulin hanté', visibility: 'group', collab: true, data: { status: 'proposed', goal: 'Chasser les gobelins', place: 'Moulin', signups: [], ...extra } })).body;
  return e;
}
test('expédition : clôture par le MJ ou l’auteur, chroniqueur prévenu, session reliée ; refus pour les autres', async () => {
  const e = await expedition(P.remy, { signups: [{ userId: P.remy.user.id, characterId: mass }] });
  await P.julien.patch(`${B}/entries/${e.id}`, { data: { ...e.data, signups: [...e.data.signups, { userId: P.julien.user.id, characterId: tobin }] }, ifVersion: e.version });
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 4' })).body;
  const url = `${B}/expeditions/${e.id}/close`;
  assert.equal((await P.julien.post(url, { chroniclerId: P.julien.user.id })).status, 403, 'un inscrit qui n’est pas l’auteur');
  assert.equal((await P.guest.post(url, {})).status, 403);
  assert.equal((await gmOther.post(url, {})).status, 404);
  assert.equal((await P.remy.post(url, {})).status, 403, 'l’auteur ne clôt pas une expédition que le MJ n’a pas validée');
  assert.equal((await P.gm.post(url, { chroniclerId: P.guest.user.id })).status, 400, 'un invité ne peut pas être chroniqueur');
  assert.equal((await P.gm.post(url, { sessionId: 'nope' })).status, 400);
  const r = await P.gm.post(url, { sessionId: s.id, chroniclerId: P.julien.user.id });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.data.status, 'done'); assert.equal(r.body.data.sessionId, s.id);
  assert.equal(r.body.data.chronicler.userId, P.julien.user.id); assert.equal(r.body.data.chronicler.characterId, tobin);
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'chronicle');
  assert.ok(n); assert.equal(n.payload.entryId, e.id); assert.match(n.payload.title, /Tu es le chroniqueur de « Le moulin hanté »/);
  assert.equal(render('chronicle', n.payload, 'en').title, 'You are the chronicler');
  // l'auteur peut changer de chroniqueur une fois l'expédition terminée ; la rotation reste un choix
  const r2 = await P.remy.post(url, { chroniclerId: P.remy.user.id });
  assert.equal(r2.status, 200, r2.text); assert.equal(r2.body.data.chronicler.userId, P.remy.user.id);
  // le PATCH générique ne permet toujours pas à un joueur de marquer « terminée » ni de se désigner
  const cur = (await P.julien.get(`${B}/entries/${e.id}`)).body;
  assert.equal((await P.julien.patch(`${B}/entries/${e.id}`, { data: { ...cur.data, chronicler: { userId: P.julien.user.id } }, ifVersion: cur.version })).status, 403);
  // l'auteur d'une expédition validée peut la clore
  const e2 = await expedition(P.remy);
  await P.gm.patch(`${B}/entries/${e2.id}`, { data: { ...e2.data, status: 'scheduled', gmApproved: true }, ifVersion: e2.version });
  assert.equal((await P.remy.post(`${B}/expeditions/${e2.id}/close`, {})).status, 200);
  // annulée : non
  const e3 = await expedition(P.gm, { status: 'cancelled' });
  assert.equal((await P.gm.post(`${B}/expeditions/${e3.id}/close`, {})).status, 400);
});

test('rapport : matière filtrée pour le groupe (fil, combats, butin, cases révélées) et rapport relié par le chroniqueur', async () => {
  const e = await expedition(P.julien, { signups: [{ userId: P.julien.user.id, characterId: tobin }] });
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 6' })).body;
  await P.julien.post(`${B}/sessions/${s.id}/feed`, { body: 'On a trouvé la meule fendue', kind: 'clue', visibility: 'group' });
  await P.julien.post(`${B}/sessions/${s.id}/feed`, { body: 'FUITE-PRIVE', kind: 'note', visibility: 'private' });
  await P.gm.post(`${B}/sessions/${s.id}/feed`, { body: 'FUITE-MJ', kind: 'note', visibility: 'gm' });
  await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Coffre du meunier', visibility: 'group', sessionId: s.id, data: { coins: { gp: 12 }, items: [{ name: 'Clé rouillée', qty: 1 }] } });
  await P.gm.post(`${B}/entries`, { type: 'loot', title: 'FUITE-BUTIN', visibility: 'gm', sessionId: s.id, data: { coins: { gp: 99 } } });
  const c = (await P.gm.post(`${B}/combats`, { name: 'Gobelins', combatants: [{ name: 'Gobelin', init: 12, hp: 7, ac: 15 }, { name: 'FUITE-CACHE', init: 3, hp: 9, ac: 12, hidden: true }] })).body;
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: c.order.find((x) => x.name === 'Gobelin').id, damage: 7 } });
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
  // carte publiée sous brouillard : 2 cases révélées pendant la soirée ; une carte « MJ » ne compte pas
  const grid = { kind: 'square', cols: 4, rows: 2, cell: 10, cells: rleEncode('.'.repeat(8)) };
  const map = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'Moulin', visibility: 'group', data: { grid, fog: { on: true, rev: rleEncode('rhhhhhhh') } } })).body;
  const secret = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'FUITE-CARTE', visibility: 'gm', data: { grid, fog: { on: true, rev: rleEncode('hhhhhhhh') } } })).body;
  // la soirée a commencé avant la création des cartes : on recule son début pour tester l'état « d'avant »
  srv.ctx.db.prepare('UPDATE entries SET created_at = ? WHERE id IN (?, ?)').run('2020-01-01T00:00:00.000Z', map.id, secret.id);
  await P.gm.patch(`${B}/entries/${map.id}`, { data: { ...map.data, fog: { on: true, rev: rleEncode('rrhhhrhh') } }, ifVersion: map.version });
  await P.gm.patch(`${B}/entries/${secret.id}`, { data: { ...secret.data, fog: { on: true, rev: rleEncode('rrrrrrrr') } }, ifVersion: secret.version });
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
  await P.gm.post(`${B}/expeditions/${e.id}/close`, { sessionId: s.id, chroniclerId: P.julien.user.id });
  const url = `${B}/expeditions/${e.id}/report-material`;
  assert.equal((await P.guest.get(url)).status, 403);
  assert.equal((await gmOther.get(url)).status, 404);
  const m = await P.julien.get(url);
  assert.equal(m.status, 200, m.text);
  const raw = JSON.stringify(m.body);
  for (const f of ['FUITE-PRIVE', 'FUITE-MJ', 'FUITE-BUTIN', 'FUITE-CACHE', 'FUITE-CARTE']) assert.ok(!raw.includes(f), `fuite : ${f}`);
  assert.equal(m.body.session.id, s.id);
  assert.deepEqual(m.body.feed.map((x) => x.text), ['On a trouvé la meule fendue']);
  assert.equal(m.body.expedition.party[0].character, 'Tobin');
  assert.equal(m.body.digest.combats.length, 1); assert.deepEqual(m.body.digest.combats[0].defeated, [{ name: 'Gobelin', n: 1, of: 1 }]);
  assert.deepEqual(m.body.digest.loot.map((x) => x.title), ['Coffre du meunier']);
  assert.deepEqual(m.body.maps.map((x) => [x.title, x.count, x.cells]), [['Moulin', 2, ['B1', 'B2']]]);
  // le MJ lit la même matière (elle est faite pour le groupe)
  assert.ok(!JSON.stringify((await P.gm.get(url)).body).includes('FUITE-MJ'));
  // rapport : une note du chroniqueur, publiée au groupe, puis reliée
  const rep = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Rapport : Le moulin hanté', body: 'Brouillon', visibility: 'private', sessionId: s.id, data: { kind: 'expedition-report', expeditionId: e.id, tags: ['rapport'] } })).body;
  const link = `${B}/expeditions/${e.id}/report`;
  assert.equal((await P.julien.post(link, { reportId: rep.id })).status, 400, 'un brouillon privé ne se relie pas');
  await P.julien.post(`${B}/entries/${rep.id}/visibility`, { visibility: 'group' });
  assert.equal((await P.remy.post(link, { reportId: rep.id })).status, 403, 'seul le chroniqueur (ou le MJ, l’auteur)');
  assert.equal((await P.guest.post(link, { reportId: rep.id })).status, 403);
  const otherNote = (await P.remy.post(`${B}/entries`, { type: 'note', title: 'x', visibility: 'group' })).body;
  assert.equal((await P.julien.post(link, { reportId: otherNote.id })).status, 403, 'la note d’un autre');
  const ok = await P.julien.post(link, { reportId: rep.id });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.data.reportId, rep.id);
  const n = (await P.remy.get('/api/notifications')).body.items.find((x) => x.kind === 'chronicle' && x.payload.action === 'published');
  assert.ok(n); assert.equal(n.payload.entryId, rep.id);
  assert.equal(render('chronicle', n.payload, 'fr').title, 'Rapport d’expédition publié');
});

test('migration 006 : additive et idempotente', () => {
  const db = openDb(':memory:');
  const sql = fs.readFileSync(new URL('../../server/db/migrations/006_xp_awards.sql', import.meta.url), 'utf8');
  db.exec(sql); db.exec(sql);
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'xp_awards'").get());
  assert.ok(!/\b(DROP|DELETE\s+FROM|UPDATE\s+\w+\s+SET|ALTER|INSERT)\b/i.test(sql.replace(/--.*$/gm, '')), 'aucune modification de données existantes');
  db.close();
});

test('services : acteur sans rôle de joueur refusé pour la clôture et la matière', () => {
  const ghost = { userId: 'x', campaignId: P.cid, role: 'guest', isGm: false, user: { lang: 'fr' } };
  assert.throws(() => marches.material(srv.ctx, ghost, 'x'), (e) => e.status === 403);
  assert.throws(() => marches.close(srv.ctx, ghost, 'x', {}), (e) => e.status === 403);
});
