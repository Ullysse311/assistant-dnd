// 4.0 (table-joueurs-2) : « Après la session » (repérage sans IA, création en lot, résumé au journal) et index de la
// campagne pour Claude. Confidentialité : une fiche privée d'un autre n'est jamais « connue » ; les liens du journal
// (lu par toute la table) ne mènent qu'à des pages communes. Les deux modes : campagne normale et tenue par les joueurs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { reperer, lier, variantes, zonesProtegees, nomPropre, MAX_CREER } from '../../shared/apres-session.js';
import { actorFor } from '../../server/lib/perms.js';
import * as apres from '../../server/services/apres-session.js';

const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
let srv, P, sid, pub, prive, voix;

const NOTES = `Session 2. Nous arrivons à Port-Lys au petit matin. Sildar Hallwinter nous attend au Poney qui tousse.
Ensuite, Grimbold le nain nous parle de la Guilde des Mineurs et d'une Épée de Givre perdue dans la Crypte d'Argent.
Arrivés là-bas, Grimbold disparaît. La quête du Joyau Noir commence. Lundi prochain, Rémy vend une potion à Ombre Grise.`;

before(async () => {
  srv = await startServer();
  P = await party(srv);
  pub = (await P.julien.post(C(P.cid, '/entries'), { type: 'place', title: 'Le Poney qui tousse', body: '', visibility: 'group' })).body;
  prive = (await P.remy.post(C(P.cid, '/entries'), { type: 'npc', title: 'Ombre Grise', body: 'secret de Rémy', visibility: 'private' })).body;
  const s = await P.julien.post(C(P.cid, '/sessions'), {});
  assert.equal(s.status, 201, s.text);
  sid = s.body.id;
});
after(async () => { await srv.close(); });

test('repérage pur : noms connus (titre entier, sans article, majuscule pour un mot), noms nouveaux par type, mots vides écartés', () => {
  const idx = [{ id: 'p1', title: 'Le Poney qui tousse', type: 'place', visibility: 'group' }, { id: 'o1', title: 'Ombre', type: 'npc', visibility: 'group' },
    { id: 'a1', title: 'Port-Lys', type: 'place', visibility: 'group' }, { id: 'a2', title: 'Port Lys', type: 'npc', visibility: 'private' }];
  const r = reperer(`${NOTES}\nLes ombres dansaient. On a vu Ombre.`, idx, { ignorer: ['Rémy', 'Julien'] });
  const connus = Object.fromEntries(r.connus.map((c) => [c.id, c]));
  assert.ok(connus.p1 && connus.p1.lien, 'titre sans son article (« au Poney qui tousse »)');
  assert.equal(connus.o1.n, 1, 'un titre d’un seul mot : seulement avec sa majuscule (« ombres » n’est pas Ombre), et pas dans « Ombre Grise »');
  // deux fiches au même titre : la commune est liée (la privée n'est que connue)
  assert.equal(connus.a1.lien, true);
  const noms = Object.fromEntries(r.nouveaux.map((n) => [n.nom, n.type]));
  assert.deepEqual(noms, { 'Sildar Hallwinter': 'npc', Grimbold: 'npc', 'Guilde des Mineurs': 'faction', 'Épée de Givre': 'item', "Crypte d'Argent": 'place', 'Joyau Noir': 'quest', 'Ombre Grise': 'npc' }, JSON.stringify(r.nouveaux));
  assert.equal(r.nouveaux.find((n) => n.nom === 'Grimbold').n, 2);
  for (const mot of ['Session', 'Ensuite', 'Arrivés', 'Lundi', 'Rémy', 'Nous', 'La']) assert.ok(!(mot in noms), mot);
  assert.match(r.nouveaux.find((n) => n.nom === 'Joyau Noir').extrait, /quête du Joyau Noir/);
  // variantes et zones protégées
  assert.deepEqual(variantes('Le Poney qui tousse'), [['le', 'poney', 'qui', 'tousse'], ['poney', 'qui', 'tousse']]);
  assert.deepEqual(variantes('Le Roc'), [['le', 'roc']], 'sans article il ne reste que 3 lettres');
  assert.deepEqual(variantes('Ys'), []);
  assert.equal(zonesProtegees('a `Sildar` [[entry:x|Y]] [t](https://e.x)').length, 3);
  assert.equal(nomPropre(' [Sil|dar]\n '), 'Sil dar');
});

test('liens purs : première occurrence, jamais dans le code ni dans un lien déjà posé, titre ambigu laissé tel quel', () => {
  const t = 'Sildar parle. `Sildar` ici. [[entry:zzzzzzzzzzzz|Port-Lys]] puis Port-Lys et Sildar encore. Le Gué.';
  const r = lier(t, [{ id: 'aaaaaaaaaaaa', title: 'Sildar' }, { id: 'bbbbbbbbbbbb', title: 'Port-Lys' }, { id: 'c1', title: 'Le Gué' }, { id: 'c2', title: 'le gue' }]);
  assert.equal(r.texte, 'Sildar parle. `Sildar` ici. [[entry:zzzzzzzzzzzz|Port-Lys]] puis [[entry:bbbbbbbbbbbb|Port-Lys]] et Sildar encore. Le Gué.'.replace(/^Sildar/, '[[entry:aaaaaaaaaaaa|Sildar]]'));
  assert.deepEqual(r.lies.sort(), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
});

test('analyser : fiches lisibles seulement (jamais le privé d’un autre), membres et personnages écartés ; invité refusé', async () => {
  const r = await P.julien.post(C(P.cid, `/sessions/${sid}/apres`), { texte: NOTES });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.connus.some((c) => c.id === pub.id && c.lien));
  assert.ok(!r.body.connus.some((c) => c.id === prive.id), 'la fiche privée de Rémy n’est pas connue de Julien');
  assert.ok(r.body.nouveaux.some((n) => n.nom === 'Ombre Grise'), 'Julien la voit comme un nom nouveau');
  assert.ok(!r.body.nouveaux.some((n) => /Rémy|remy/i.test(n.nom)), 'un membre n’est pas proposé');
  assert.deepEqual(r.body.types, ['npc', 'place', 'faction', 'item', 'quest']);
  assert.equal(r.body.session.id, sid);
  // Rémy, lui, la connaît (privée : connue, jamais liée dans le journal commun)
  const rr = await P.remy.post(C(P.cid, `/sessions/${sid}/apres`), { texte: NOTES });
  const o = rr.body.connus.find((c) => c.id === prive.id);
  assert.ok(o && o.lien === false && o.visibility === 'private', JSON.stringify(rr.body.connus));
  assert.equal((await P.guest.post(C(P.cid, `/sessions/${sid}/apres`), { texte: NOTES })).status, 403);
  assert.equal((await P.julien.post(C(P.cid, '/sessions/zzzzzzzzzzzz/apres'), { texte: NOTES })).status, 404);
  assert.equal((await P.julien.post(C(P.cid, `/entries/${pub.id}`).replace('/entries/', '/sessions/') + '/apres', { texte: 'x' })).status, 404, 'pas une session');
  assert.equal((await P.julien.post(C(P.cid, `/sessions/${sid}/apres`), { texte: 'x'.repeat(20001) })).status, 400);
});

test('créer : refusé pendant la session (son résumé remplace le journal), puis pages communes en lot, liens et journal', async () => {
  const live = await P.julien.post(C(P.cid, `/sessions/${sid}/apres/creer`), { texte: NOTES, items: [{ nom: 'Grimbold', type: 'npc' }] });
  assert.equal(live.status, 409);
  assert.equal(live.body.error.code, 'session_live');
  const end = await P.julien.post(C(P.cid, `/sessions/${sid}/end`), { summary: 'Résumé de la soirée.' });
  assert.equal(end.status, 200, end.text);
  const items = [{ nom: 'Grimbold', type: 'npc', extrait: 'Grimbold le nain nous parle.' }, { nom: 'Guilde des Mineurs', type: 'faction' }, { nom: 'Joyau Noir', type: 'quest' },
    { nom: 'grimbold', type: 'npc' }, { nom: '  ', type: 'npc' }, { nom: 'Le Poney qui tousse', type: 'place' }];
  const r = await P.remy.post(C(P.cid, `/sessions/${sid}/apres/creer`), { texte: NOTES, items });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.body.crees.map((x) => [x.title, x.type]), [['Grimbold', 'npc'], ['Guilde des Mineurs', 'faction'], ['Joyau Noir', 'quest']], 'doublon et nom vide écartés');
  assert.deepEqual(r.body.reprises.map((x) => x.id), [pub.id], 'une page déjà là est reprise, jamais doublée');
  assert.equal(r.body.journal, true);
  const g = r.body.crees[0];
  const page = (await P.julien.get(C(P.cid, `/entries/${g.id}`))).body;
  assert.equal(page.visibility, 'group');
  assert.equal(page.collab, true, 'page commune, écrite à plusieurs');
  assert.match(page.body, /Grimbold le nain nous parle\./);
  assert.ok(page.body.includes(`[[entry:${sid}|`), 'la page mène à la session');
  const s = (await P.julien.get(C(P.cid, `/entries/${sid}`))).body;
  assert.ok(s.body.startsWith('Résumé de la soirée.'), 'le journal garde ce qui y était');
  assert.match(s.body, /### Après la session — remy/);
  assert.ok(s.body.includes(`[[entry:${g.id}|Grimbold]]`), s.body);
  assert.ok(s.body.includes(`[[entry:${pub.id}|Poney qui tousse]]`), s.body);
  assert.ok(!s.body.includes(prive.id), 'jamais de lien vers une fiche privée');
  assert.equal(s.body.split(`[[entry:${g.id}|`).length, 2, 'une seule fois');
  // rejoué (double appui) : rien n'est doublé
  const again = await P.remy.post(C(P.cid, `/sessions/${sid}/apres/creer`), { items: items.slice(0, 2), resume: '' });
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.crees.length, 0);
  assert.equal(again.body.journal, false);
  // bornes et refus
  assert.equal((await P.remy.post(C(P.cid, `/sessions/${sid}/apres/creer`), { items: [{ nom: 'X', type: 'plan' }] })).status, 400);
  assert.equal((await P.remy.post(C(P.cid, `/sessions/${sid}/apres/creer`), { items: Array.from({ length: MAX_CREER + 1 }, (_, i) => ({ nom: `Nom ${i}`, type: 'npc' })), resume: '' })).status, 400);
  assert.equal((await P.remy.post(C(P.cid, `/sessions/${sid}/apres/creer`), { resume: '  ' })).status, 400);
  assert.equal((await P.guest.post(C(P.cid, `/sessions/${sid}/apres/creer`), { resume: 'x' })).status, 403);
});

test('note vocale : le texte tapé à côté la rejoint (privée, à son auteur) ; celle d’un autre est introuvable', async () => {
  // une note vocale telle que services/notesvocales.js la range (le son n'importe pas ici)
  const t = new Date().toISOString();
  voix = 'voixvoix0001';
  srv.ctx.db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, session_id, version, created_at, updated_at)
    VALUES (?, ?, ?, 'note', 'Note vocale', '', ?, 'private', 0, ?, 1, ?, ?)`).run(voix, P.cid, P.julien.user.id, JSON.stringify({ kind: 'voice', asset: 'x', durationS: 3 }), sid, t, t);
  const a = await P.julien.post(C(P.cid, `/sessions/${sid}/apres`), { texte: 'On a revu Grimbold.', noteVocaleId: voix });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.noteVocale.id, voix);
  assert.equal((await P.remy.post(C(P.cid, `/sessions/${sid}/apres`), { texte: 'x', noteVocaleId: voix })).status, 404);
  const r = await P.julien.post(C(P.cid, `/sessions/${sid}/apres/creer`), { texte: 'On a revu Grimbold.', resume: '', noteVocaleId: voix });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.noteVocale, voix);
  const n = srv.ctx.db.prepare('SELECT body, visibility FROM entries WHERE id = ?').get(voix);
  assert.deepEqual(n, { body: 'On a revu Grimbold.', visibility: 'private' });
});

test('campagne tenue par les joueurs : tout joueur s’en sert ; index de la campagne avec les droits du lecteur', async () => {
  const orga = await srv.userClient('orga2');
  assert.equal((await P.gm.post(`/api/admin/campaign-rights/${orga.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const c = (await orga.post('/api/campaigns/entre-joueurs', { name: 'Entre nous', mjHors: 'Max' })).body;
  const s = (await orga.post(C(c.id, '/sessions'), {})).body;
  assert.equal((await orga.post(C(c.id, `/sessions/${s.id}/end`), {})).status, 200);
  const r = await orga.post(C(c.id, `/sessions/${s.id}/apres/creer`), { texte: 'Max nous envoie voir Dame Hélène à Port-Lys.', items: [{ nom: 'Dame Hélène', type: 'npc' }, { nom: 'Port-Lys', type: 'place' }] });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.crees.length, 2);
  const an = await orga.post(C(c.id, `/sessions/${s.id}/apres`), { texte: 'Max revient.' });
  assert.ok(!an.body.nouveaux.some((n) => n.nom === 'Max'), 'le MJ hors Grimoire n’est pas proposé');
  // index (connecteur) : fiches lisibles, quêtes ouvertes, dernière session, personnages
  const idx = apres.index(srv.ctx, actorFor(srv.ctx, P.julien.user, P.cid));
  assert.ok(idx.entries.npc.some((e) => e.title === 'Grimbold'));
  assert.ok(!idx.entries.npc.some((e) => e.id === prive.id), 'jamais le privé d’un autre');
  assert.ok(idx.openQuests.some((q) => q.title === 'Joyau Noir'));
  assert.equal(idx.lastSession.id, sid);
  assert.equal(idx.lastSession.journal, true);
  assert.equal(idx.campaign.playersRun, false);
  const idr = apres.index(srv.ctx, actorFor(srv.ctx, P.remy.user, P.cid), { types: ['npc'], max: 1 });
  assert.deepEqual(Object.keys(idr.entries), ['npc']);
  assert.equal(idr.entries.npc.length, 1);
  assert.ok(idr.totals.npc >= 2);
  const ic = apres.index(srv.ctx, actorFor(srv.ctx, orga.user, c.id));
  assert.equal(ic.campaign.playersRun, true);
  assert.equal(ic.campaign.gmOutside, 'Max');
});
