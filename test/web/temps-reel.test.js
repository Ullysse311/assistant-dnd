// Temps réel v2 côté client (2.13, BK1) : reprise (hello, numéro), objets appliqués au cache sans relecture quand on
// peut être exact, repli « relis » sinon, et ancien comportement pour un serveur 2.12 ou un rejeu.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= { documentElement: { lang: '' } };
const { store, listApply } = await import('../../web/src/core/store.js');
const { onHello, eventsUrl } = await import('../../web/src/core/api.js');

const C = 'c1';
const B = `/api/campaigns/${C}`;
const ent = (id, o = {}) => ({ id, type: 'event', title: id, pinned: false, updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z', parentId: null, sessionId: null, ...o });
/** La clé est-elle périmée (relue par la vue qui l'affiche) ? use() relance alors son chargement (jamais fini ici). */
const perimee = (k) => store.use(k, { loader: () => new Promise(() => {}) }).refreshing;
const poser = (k, data) => store.set(k, data);

test('reprise : hello d’un serveur 2.13 (numéro) ou 2.12 (sans) ; adresse du flux avec le numéro et l’onglet', () => {
  assert.deepEqual(onHello({ seq: 12, resume: 'exact', replayed: 3 }, true), { resync: false, seq: 12, resume: 'exact' });
  assert.equal(onHello({ seq: 12, resume: 'reset' }, false).resync, true);
  assert.equal(onHello({ seq: 12, resume: 'fresh' }, false).resync, false, 'première connexion : rien à relire');
  assert.equal(onHello({ seq: 12, resume: 'fresh' }, true).resync, true, 'coupure sans numéro connu : tout relire');
  assert.deepEqual(onHello({ campaignId: 'c1', role: 'player' }, true), { resync: true, seq: null, resume: 'legacy' }, 'serveur 2.12 après coupure');
  assert.equal(onHello({ campaignId: 'c1' }, false).resync, false);
  assert.equal(onHello({ seq: 1, resume: 'n’importe quoi' }, false).resync, true);
  assert.equal(eventsUrl('c1', 41, 'tabxyz'), '/api/campaigns/c1/events?lastEventId=41&tab=tabxyz');
  assert.equal(eventsUrl('c1', null, 'tabxyz'), '/api/campaigns/c1/events?tab=tabxyz');
});

test('listApply : remplacer, insérer à sa place, retirer ; relire quand la place est inconnue (pages suivantes, limite)', () => {
  const order = (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);
  const data = { items: [ent('a', { updatedAt: '3' }), ent('b', { updatedAt: '2' }), ent('c', { updatedAt: '1' })], next: null };
  assert.deepEqual(listApply(data, 'c', ent('c', { updatedAt: '4' }), true, order, 50).items.map((x) => x.id), ['c', 'a', 'b'], 'modifiée : remonte');
  assert.deepEqual(listApply(data, 'd', ent('d', { updatedAt: '2.5' }), true, order, 50).items.map((x) => x.id), ['a', 'd', 'b', 'c'], 'nouvelle : à sa place');
  assert.deepEqual(listApply(data, 'b', null, false, order, 50).items.map((x) => x.id), ['a', 'c'], 'retirée');
  assert.equal(listApply(data, 'z', null, false, order, 50), data, 'absente et retirée : rien');
  assert.equal(listApply(data, 'b', ent('b'), false, order, 50).items.length, 2, 'ne correspond plus au filtre : retirée');
  assert.equal(listApply(data, 'd', ent('d'), true, order, 3), null, 'liste pleine : relire');
  const paged = { ...data, next: 'curseur' };
  assert.equal(listApply(paged, 'd', ent('d', { updatedAt: '9' }), true, order, 50), null, 'pages suivantes : place inconnue');
  assert.equal(listApply(paged, 'b', null, false, order, 50), null, 'retrait avec pages suivantes : relire');
  assert.equal(listApply(paged, 'a', ent('a', { updatedAt: '0' }), true, order, 50), null, 'descendue en bas de page : relire');
  assert.deepEqual(listApply(paged, 'c', ent('c', { updatedAt: '9' }), true, order, 50).items.map((x) => x.id), ['c', 'a', 'b']);
});

test('store v2 : entrée appliquée aux listes complètes et au fil de la soirée, sans relecture ; repli « relis » pour les autres listes', () => {
  const full = `${B}/entries?type=event&limit=50&full=1`;
  const court = `${B}/entries?type=event&limit=6`;
  const autreType = `${B}/entries?type=quest&limit=50&full=1`;
  const feed = `${B}/sessions/s1/feed`;
  const detail = `${B}/entries/e9`;
  const autreDetail = `${B}/entries/e8`;
  const plateau = `${B}/entries/m1/board`;
  poser(full, { items: [ent('e1', { updatedAt: '2026-01-01T10:00:00.000Z' })], next: null });
  poser(court, { items: [ent('e1')], next: null });
  poser(autreType, { items: [], next: null });
  poser(feed, { items: [ent('e1', { sessionId: 's1', createdAt: '2026-01-01T10:00:00.000Z' })] });
  poser(detail, { id: 'e9' }); poser(autreDetail, { id: 'e8' }); poser(plateau, { tokens: [], canEdit: false });
  const item = ent('e9', { sessionId: 's1', createdAt: '2026-01-01T11:00:00.000Z', updatedAt: '2026-01-01T11:00:00.000Z', body: 'Le crabe recule.' });
  store.onEvent({ kind: 'entry', id: 'e9', type: 'event', action: 'created', seq: 7, item, cid: C });
  assert.deepEqual(store.get(full).items.map((x) => x.id), ['e9', 'e1'], 'liste complète : insérée en tête (plus récente)');
  assert.deepEqual(store.get(feed).items.map((x) => x.id), ['e1', 'e9'], 'fil : ajoutée à la fin');
  assert.equal(store.get(feed).items[1].body, 'Le crabe recule.');
  assert.equal(perimee(full), false, 'pas de relecture');
  assert.equal(perimee(feed), false);
  assert.equal(perimee(court), true, 'liste sans corps (extraits) : relue');
  assert.equal(perimee(autreType), false, 'liste d’un autre type : intacte');
  assert.equal(perimee(detail), true, 'détail de l’entrée : relu (commentaires, liens)');
  assert.equal(perimee(autreDetail), false, 'détail d’une autre entrée : intact (la 2.12 relisait tout)');
  assert.equal(perimee(plateau), false, 'plateau : intact');
  // retirée pour ce compte (dépubliée) : disparaît des listes et du fil
  store.onEvent({ kind: 'entry', id: 'e9', type: 'event', action: 'updated', seq: 8, gone: true, cid: C });
  assert.deepEqual(store.get(feed).items.map((x) => x.id), ['e1']);
  assert.deepEqual(store.get(full).items.map((x) => x.id), ['e1']);
});

test('store v2 : rejeu ou serveur 2.12 → relectures comme avant', () => {
  const full = `${B}/entries?type=npc&limit=50&full=1`;
  const d = `${B}/entries/zz`;
  poser(full, { items: [], next: null }); poser(d, { id: 'zz' });
  store.onEvent({ kind: 'entry', id: 'n1', type: 'npc', action: 'created', seq: 9, replay: true, cid: C });
  assert.equal(perimee(full), true);
  assert.equal(perimee(d), true, 'rejeu : tous les détails relus, comme la 2.12');
  poser(full, { items: [], next: null });
  store.onEvent({ kind: 'entry', id: 'n2', type: 'npc', action: 'created', item: ent('n2', { type: 'npc' }), cid: C });
  assert.equal(perimee(full), true, 'sans numéro (serveur 2.12) : relecture');
});

test('store v2 : personnage, combat, plateau et jet appliqués ; plateau des joueurs relu quand le combat change', () => {
  const chars = `${B}/characters`, mine = `${B}/characters?owner=me`, det = `${B}/characters/p1`, hist = `${B}/characters/p1/history`;
  poser(chars, { items: [{ id: 'p1', name: 'Lyra', status: 'active', mine: false, ownerId: 'u2', hpState: 'unhurt' }, { id: 'p2', name: 'Zed', status: 'active', mine: true, ownerId: 'u1' }] });
  poser(mine, { items: [{ id: 'p2', name: 'Zed', status: 'active', mine: true, ownerId: 'u1' }] });
  poser(det, { id: 'p1' }); poser(hist, { items: [] });
  const it = { id: 'p1', name: 'Lyra', status: 'active', mine: false, ownerId: 'u2', hpState: 'bloodied', active: true };
  store.onEvent({ kind: 'character', id: 'p1', action: 'updated', seq: 10, item: it, cid: C });
  assert.equal(store.get(chars).items[0].hpState, 'bloodied');
  assert.equal(perimee(chars), false);
  assert.equal(store.get(mine).items.length, 1, '« mes personnages » : pas le sien, intact');
  assert.equal(store.get(det).hpState, 'bloodied'); assert.equal(store.get(det).active, undefined, 'détail : sans le drapeau de liste');
  assert.equal(perimee(hist), true, 'historique de la fiche relu');
  store.onEvent({ kind: 'character', id: 'p1', action: 'updated', seq: 11, item: { ...it, name: 'Lyra la Grande' }, cid: C });
  assert.equal(perimee(chars), true, 'renommé : sa place change, relue');
  // combat
  const cur = `${B}/combat`, hist2 = `${B}/combats?limit=6`, bJ = `${B}/entries/m1/board`, bM = `${B}/entries/m2/board`;
  poser(cur, { current: null }); poser(hist2, { items: [{ id: 'old' }] }); poser(bJ, { canEdit: false, board: {} }); poser(bM, { canEdit: true, board: {} });
  store.onEvent({ kind: 'combat', id: 'f1', action: 'created', seq: 12, item: { id: 'f1', status: 'active', round: 1 }, cid: C });
  assert.equal(store.get(cur).current.id, 'f1');
  assert.deepEqual(store.get(hist2).items.map((x) => x.id), ['f1', 'old']);
  assert.equal(perimee(bJ), true, 'plateau projeté (joueur) : relu');
  assert.equal(perimee(bM), false, 'plateau entier (MJ, auteur) : le combat n’y change rien');
  store.onEvent({ kind: 'combat', id: 'f1', action: 'updated', seq: 13, item: { id: 'f1', status: 'ended' }, cid: C });
  assert.equal(store.get(cur).current, null, 'combat terminé');
  // plateau
  store.onEvent({ kind: 'board', id: 'm2', action: 'updated', seq: 14, item: { id: 'm2', canEdit: true, board: { tokens: [{ id: 't' }] } }, cid: C });
  assert.equal(store.get(bM).board.tokens.length, 1);
  // jets
  const des = `${B}/dice?limit=2`, miens = `${B}/dice?limit=30&mine=1`, stats = `${B}/dice/stats`, looks = `${B}/dice/looks`;
  poser(des, { items: [{ id: 'd1' }, { id: 'd0' }] }); poser(miens, { items: [] }); poser(stats, { items: [] }); poser(looks, { items: [] });
  store.onEvent({ kind: 'dice', id: 'd2', action: 'created', seq: 15, item: { id: 'd2', userId: 'u2' }, cid: C });
  assert.deepEqual(store.get(des).items.map((x) => x.id), ['d2', 'd1'], 'en tête, limite gardée');
  assert.equal(perimee(miens), true, '« mes jets » : relus');
  assert.equal(perimee(stats), true);
  assert.equal(perimee(looks), false, 'apparence des dés : un jet n’y change rien (la 2.12 la relisait)');
});
