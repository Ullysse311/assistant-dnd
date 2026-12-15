// 4.3 (cartographes) : « Carte des joueurs », calque tracé de mémoire par les membres par-dessus une carte
// (services/calque.js, routes …/entries/:id/calque). Droits côté serveur : chacun corrige et retire les siens, le MJ
// ou un organisateur (campagne tenue par les joueurs) retire et masque ; jamais un invité ni l'écran de table ; la
// carte du MJ n'est jamais touchée (ni par le calque, ni le calque par le PATCH de la carte) ; temps réel projeté ;
// connecteur Claude en lecture seule ; un clone ne reprend pas le calque.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import * as calqueSvc from '../../server/services/calque.js';
import { cloneData } from '../../shared/campagnes.js';
import { libraryMapData } from '../../shared/bibliotheque.js';

const PW = 'motdepasse-solide';
let srv, P, B, carte, privee;
const Q = (id = carte) => `${B}/entries/${id}/calque`;
const add = (c, body, id = carte) => c.post(Q(id), { op: 'add', ...body });
const grid = { kind: 'hex', cols: 6, rows: 5, cell: 40, orient: 'flat', ox: 0, oy: 0, cells: 'p6f6h6m6w2s4' };

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const m = await P.gm.post(`${B}/entries`, { type: 'map', title: 'Les Marches', visibility: 'group', body: 'Notes du MJ', data: { grid, fog: { on: true, rev: 'h30' }, width: 400, height: 380 } });
  assert.equal(m.status, 201, m.text);
  carte = m.body.id;
  privee = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'Carte secrète', visibility: 'gm', data: { width: 10, height: 10 } })).body.id;
});
after(async () => { await srv.close(); });

test('lecture : calque vide, droits de chacun ; carte illisible ou autre type refusés', async () => {
  const r = await P.julien.get(Q());
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { id: carte, calque: { masque: false, items: [] }, auteurs: {}, joueurs: false, canWrite: true, canModerate: false });
  assert.deepEqual([(await P.gm.get(Q())).body.canWrite, (await P.gm.get(Q())).body.canModerate], [true, true]);
  const g = await P.guest.get(Q());
  assert.equal(g.status, 200, 'un invité regarde');
  assert.deepEqual([g.body.canWrite, g.body.canModerate], [false, false]);
  assert.equal((await P.julien.get(Q(privee))).status, 404, 'carte au MJ : introuvable pour un joueur');
  const note = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Pas une carte' })).body.id;
  assert.equal((await P.julien.get(Q(note))).status, 404);
  assert.equal((await srv.client().get(Q())).status, 401);
});

test('repères et tracés : signés, datés, côte à côte ; la carte du MJ ne bouge pas', async () => {
  const avant = (await P.gm.get(`${B}/entries/${carte}`)).body;
  const a = await add(P.julien, { k: 'p', x: 0.25, y: 0.5, nom: 'Tour <b>en ruine</b>', note: 'vue de loin', sur: false });
  assert.equal(a.status, 200, a.text);
  const p = a.body.calque.items.find((e) => e.id === a.body.item);
  assert.deepEqual({ k: p.k, by: p.by, nom: p.nom, sur: p.sur, x: p.x, y: p.y }, { k: 'p', by: P.julien.user.id, nom: 'Tour <b>en ruine</b>', sur: false, x: 0.25, y: 0.5 });
  assert.ok(p.at);
  assert.equal(a.body.auteurs[P.julien.user.id], 'julien');
  // deux tracés de la même rivière : deux éléments signés
  const t1 = await add(P.julien, { k: 't', g: 'riviere', pts: [[0, 0.5], [0.5, 0.45], [1, 0.5]] });
  const t2 = await add(P.remy, { k: 't', g: 'riviere', pts: [[0, 0.55], [1, 0.52]], sur: false });
  assert.equal(t2.status, 200, t2.text);
  const rivieres = t2.body.calque.items.filter((e) => e.k === 't' && e.g === 'riviere');
  assert.deepEqual(rivieres.map((e) => e.by), [P.julien.user.id, P.remy.user.id]);
  assert.ok(t1.body.item && t2.body.item);
  // la carte elle-même : même version, même data servie (sans le calque), même texte
  const apres = (await P.gm.get(`${B}/entries/${carte}`)).body;
  assert.equal(apres.version, avant.version);
  assert.equal(apres.updatedAt, avant.updatedAt);
  assert.deepEqual(apres.data, avant.data);
  assert.equal('calque' in apres.data, false, 'jamais servi avec la carte');
  assert.equal(apres.body, 'Notes du MJ');
  // refus lisibles
  const sansNom = await add(P.julien, { k: 'p', x: 0.1, y: 0.1 });
  assert.equal(sansNom.status, 400);
  assert.equal(sansNom.body.error.code, 'bad_calque');
  assert.equal((await add(P.julien, { k: 't', pts: [[0, 0]] })).status, 400);
  assert.equal((await P.julien.post(Q(), { op: 'nope' })).status, 400);
});

test('chacun corrige les siens ; le MJ retire mais ne corrige pas ; un autre joueur ne touche à rien', async () => {
  const id = (await add(P.julien, { k: 'p', x: 0.6, y: 0.6, nom: 'Gué' })).body.item;
  const corr = await P.remy.post(Q(), { op: 'edit', id, nom: 'Pont' });
  assert.equal(corr.status, 403);
  assert.equal((await P.remy.post(Q(), { op: 'remove', id })).status, 403);
  assert.equal((await P.gm.post(Q(), { op: 'edit', id, nom: 'Pont' })).status, 403, 'le MJ retire, il ne réécrit pas la mémoire d’un joueur');
  const ok = await P.julien.post(Q(), { op: 'edit', id, nom: 'Pont', x: 0.7 });
  assert.equal(ok.status, 200, ok.text);
  const e = ok.body.calque.items.find((x) => x.id === id);
  assert.deepEqual([e.nom, e.x, e.y, !!e.maj], ['Pont', 0.7, 0.6, true]);
  // retrait par le MJ (repère mal placé) ; l'auteur ne le remet pas
  const r = await P.gm.post(Q(), { op: 'remove', id });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.calque.items.some((x) => x.id === id), false);
  assert.equal('retires' in r.body.calque, false, 'les éléments retirés ne sont jamais servis');
  assert.equal((await P.julien.post(Q(), { op: 'restore', id })).status, 400);
  assert.equal((await P.gm.post(Q(), { op: 'restore', id })).status, 200, 'le MJ annule son retrait');
  // retrait par l'auteur, puis « Annuler »
  assert.equal((await P.julien.post(Q(), { op: 'remove', id })).status, 200);
  const back = await P.julien.post(Q(), { op: 'restore', id });
  assert.equal(back.status, 200, back.text);
  assert.ok(back.body.calque.items.some((x) => x.id === id));
  assert.equal((await P.julien.post(Q(), { op: 'remove', id: 'inconnu99' })).status, 404);
});

test('invité, écran de table et lecture seule : jamais d’écriture', async () => {
  const g = await add(P.guest, { k: 'p', x: 0.5, y: 0.5, nom: 'Invité' });
  assert.equal(g.status, 403);
  assert.equal((await P.guest.post(Q(), { op: 'mask', on: true })).status, 403);
  const row = srv.ctx.db.prepare('SELECT campaign_id FROM entries WHERE id = ?').get(carte);
  const ecran = { userId: P.gm.user.id, campaignId: row.campaign_id, role: 'gm', isGm: true, display: true };
  assert.throws(() => calqueSvc.get(srv.ctx, ecran, carte), (e) => e.status === 403);
  assert.throws(() => calqueSvc.op(srv.ctx, ecran, carte, { op: 'add', k: 'p', x: 0, y: 0, nom: 'x' }), (e) => e.status === 403);
  const lecture = { userId: P.julien.user.id, campaignId: row.campaign_id, role: 'player', isGm: false, readOnly: true };
  assert.throws(() => calqueSvc.op(srv.ctx, lecture, carte, { op: 'add', k: 'p', x: 0, y: 0, nom: 'x' }), (e) => e.status === 403);
  assert.equal(calqueSvc.get(srv.ctx, lecture, carte).canWrite, false);
});

test('le PATCH de la carte n’écrit jamais le calque et ne l’efface pas', async () => {
  const avant = (await P.julien.get(Q())).body.calque.items.length;
  const e = (await P.gm.get(`${B}/entries/${carte}`)).body;
  const r = await P.gm.patch(`${B}/entries/${carte}`, { data: { ...e.data, calque: { items: [] }, joueurs: true }, ifVersion: e.version });
  assert.equal(r.status, 200, r.text);
  assert.equal((await P.julien.get(Q())).body.calque.items.length, avant, 'le calque est gardé tel quel');
  const pirate = (await P.julien.post(`${B}/entries`, { type: 'map', title: 'Ma carte', visibility: 'group', data: { width: 10, height: 10, calque: { items: [{ id: 'faux1', k: 'p', by: P.remy.user.id, x: 0, y: 0, nom: 'Signé Remy' }] } } })).body;
  assert.equal((await P.julien.get(Q(pirate.id))).body.calque.items.length, 0, 'un calque ne se crée pas avec la carte : pas de fausse signature');
});

test('carte des joueurs seule (data.joueurs) : un joueur la crée, les autres y tracent', async () => {
  const m = await P.remy.post(`${B}/entries`, { type: 'map', title: 'Ce dont on se souvient', visibility: 'group', data: { joueurs: true, width: 1200, height: 900 } });
  assert.equal(m.status, 201, m.text);
  const r = await add(P.julien, { k: 't', g: 'chemin', pts: [[0.1, 0.1], [0.9, 0.9]] }, m.body.id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.joueurs, true);
  // l'auteur de la carte ne modère pas pour autant (mode normal : le MJ seul)
  assert.equal((await P.remy.post(Q(m.body.id), { op: 'remove', id: r.body.item })).status, 403);
  assert.equal((await P.gm.post(Q(m.body.id), { op: 'remove', id: r.body.item })).status, 200);
});

test('masque : le MJ cache le calque d’un geste ; masqué, les joueurs ne lisent ni n’écrivent', async () => {
  assert.equal((await P.julien.post(Q(), { op: 'mask', on: true })).status, 403);
  const m = await P.gm.post(Q(), { op: 'mask', on: true });
  assert.equal(m.status, 200, m.text);
  assert.equal(m.body.calque.masque, true);
  assert.ok(m.body.calque.items.length > 0, 'le MJ voit toujours le calque');
  const j = (await P.julien.get(Q())).body;
  assert.deepEqual([j.calque.masque, j.calque.items.length, j.canWrite], [true, 0, false]);
  const w = await add(P.julien, { k: 'p', x: 0.5, y: 0.5, nom: 'Caché' });
  assert.equal(w.status, 403);
  assert.equal((await add(P.gm, { k: 'p', x: 0.5, y: 0.5, nom: 'Note du MJ' })).status, 200, 'le MJ écrit encore');
  assert.equal((await P.gm.post(Q(), { op: 'mask', on: false })).status, 200);
  assert.equal((await P.julien.get(Q())).body.calque.masque, false);
});

test('temps réel : un avis par geste, projeté pour chaque lecteur', async () => {
  const sent = [];
  const orig = srv.ctx.hub.publish;
  srv.ctx.hub.publish = (cid, evt, allow, opts) => { sent.push({ cid, evt, allow, opts }); return orig.call(srv.ctx.hub, cid, evt, allow, opts); };
  try {
    await add(P.julien, { k: 'p', x: 0.3, y: 0.3, nom: 'Auberge' });
    await add(P.julien, { k: 'p', x: 0.3, y: 0.3, nom: 'Auberge' }, privee).catch(() => {});
  } finally { srv.ctx.hub.publish = orig; }
  const ev = sent.filter((s) => s.evt.kind === 'calque');
  assert.equal(ev.length, 1, 'un refus ne publie rien');
  assert.deepEqual(ev[0].evt, { kind: 'calque', id: carte, action: 'updated' });
  const row = srv.ctx.db.prepare('SELECT campaign_id FROM entries WHERE id = ?').get(carte);
  const cid = row.campaign_id;
  const joueur = { userId: P.remy.user.id, campaignId: cid, role: 'player', isGm: false };
  const ecran = { userId: P.gm.user.id, campaignId: cid, role: 'gm', isGm: true, display: true };
  assert.equal(ev[0].allow(joueur), true);
  assert.equal(ev[0].allow(ecran), false, 'jamais l’écran de table');
  const vue = ev[0].opts.project(joueur).item;
  assert.equal(vue.canModerate, false);
  assert.ok(vue.calque.items.some((e) => e.nom === 'Auberge'));
  assert.equal(ev[0].opts.project(ecran), null);
});

test('campagne tenue par les joueurs : un organisateur retire et masque, un joueur non', async () => {
  const orga = await srv.userClient('orga');
  assert.equal((await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const T = (await orga.post('/api/campaigns/entre-joueurs', { name: 'La Compagnie du Gué' })).body.id;
  const join = async (username) => {
    const inv = (await orga.post(`/api/campaigns/${T}/invites`, { role: 'player' })).body;
    const c = srv.client();
    const r = await c.post(`/api/invites/${inv.token}/accept`, { username, password: PW, displayName: username });
    c.user = r.body.user;
    return c;
  };
  const bea = await join('bea'), cyr = await join('cyr');
  const m = (await bea.post(`/api/campaigns/${T}/entries`, { type: 'map', title: 'Souvenirs', visibility: 'group', data: { joueurs: true, width: 1200, height: 900 } })).body.id;
  const QT = `/api/campaigns/${T}/entries/${m}/calque`;
  const id = (await bea.post(QT, { op: 'add', k: 'p', x: 0.2, y: 0.2, nom: 'Moulin' })).body.item;
  assert.equal((await cyr.post(QT, { op: 'remove', id })).status, 403, 'un joueur ne retire pas le repère d’un autre');
  assert.equal((await cyr.post(QT, { op: 'mask', on: true })).status, 403);
  assert.equal((await cyr.get(QT)).body.canModerate, false);
  assert.equal((await orga.get(QT)).body.canModerate, true);
  assert.equal((await orga.post(QT, { op: 'remove', id })).status, 200, 'l’organisateur retire');
  assert.equal((await orga.post(QT, { op: 'mask', on: true })).status, 200, 'l’organisateur masque');
  assert.equal((await bea.get(QT)).body.calque.masque, true);
});

test('connecteur Claude : get_map mentionne la carte des joueurs (lecture seule) ; masquée, rien que le masque', async () => {
  const { tokens } = await connectAs(srv, 'remy');
  const mc = await mcpClient(srv.base, tokens.access_token);
  try {
    const r = await mc.callTool({ name: 'get_map', arguments: { map_id: carte } });
    const txt = textOf(r);
    assert.match(txt, /## Carte des joueurs \(\d+\)/);
    assert.match(txt, /<member_content>Auberge<\/member_content>/, 'le nom est un texte de membre, balisé');
    assert.match(txt, /par julien/);
    assert.ok(r.structuredContent.calque.items.length > 0);
    await P.gm.post(Q(), { op: 'mask', on: true });
    const m = await mc.callTool({ name: 'get_map', arguments: { map_id: carte } });
    assert.match(textOf(m), /Masquée par le MJ/);
    assert.doesNotMatch(textOf(m), /Auberge/);
    assert.deepEqual(m.structuredContent.calque, { masque: true, items: [] });
    await P.gm.post(Q(), { op: 'mask', on: false });
  } finally { await mc.close().catch(() => {}); }
});

test('clone de campagne et bibliothèque du MJ : le calque ne part pas', () => {
  const d = { width: 10, height: 10, calque: { items: [] }, joueurs: true };
  assert.equal('calque' in cloneData('map', d), false);
  assert.equal(cloneData('map', d).joueurs, true);
  assert.equal('calque' in libraryMapData(d).data, false);
});

test('les messages de refus sont traduits pour un compte anglais', async () => {
  await P.remy.patch('/api/me', { lang: 'en' });
  try {
    const r = await P.remy.post(Q(), { op: 'add', k: 'p', x: 0.1, y: 0.1 });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.message, 'A marker needs a name.');
    const g = await P.guest.post(Q(), { op: 'add', k: 'p', x: 0.1, y: 0.1, nom: 'x' });
    assert.equal(g.status, 403);
  } finally { await P.remy.patch('/api/me', { lang: 'fr' }); }
});
