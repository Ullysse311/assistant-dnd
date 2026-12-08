// 3.1 (lot 6, MJ4) « pendant ce temps… » : proposé au MJ d'après les horloges (faction, quête, rythme) et les
// événements datés ; brouillon des seuls MJ ; publié et horloges avancées seulement quand le MJ valide.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { DAY } from '../../shared/gametime.js';

let srv, P, B;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

const mk = async (type, title, data, visibility) => (await P.gm.post(`${B}/entries`, { type, title, data, visibility })).body;
const CANARI = 'CANARI-pendant-7f3a';

test('« pendant ce temps… » : réservé au MJ, demande le temps de jeu', async () => {
  assert.equal((await P.julien.post(`${B}/pendant`, {})).status, 403);
  assert.equal((await P.guest.post(`${B}/pendant`, {})).status, 403);
  const r = await P.gm.post(`${B}/pendant`, {});
  assert.equal(r.status, 400);
  assert.match(r.body.error.message, /temps de jeu/);
});

test('proposé d’après les horloges et les événements, brouillon des MJ, rien de secret ; publié à la validation', async () => {
  await P.gm.patch(B, { settings: { gameDate: null, clock: { day: 40, minute: 480 } } });
  const f = await mk('faction', 'Les Cultistes de la Lune', {}, 'group');
  const q = await mk('quest', 'Le temple englouti', { status: 'active', faction: f.id }, 'group');
  const c1 = await mk('clock', 'Le rituel s’achève', { segments: 6, filled: 4, faction: f.id, quest: q.id, pace: { per: 'session', n: 2 }, consequence: 'La lune devient rouge.' }, 'group');
  const c2 = await mk('clock', `Recrutement ${CANARI}`, { segments: 8, filled: 1, faction: f.id, pace: { per: 'days', n: 1, every: 3 }, consequence: `Secret ${CANARI}` }, 'gm');
  const c3 = await mk('clock', 'Sans rythme', { segments: 4, filled: 1 }, 'group');
  await mk('reminder', 'La caravane arrive', { gameAt: 43 * DAY + 600 }, 'gm');
  await mk('reminder', `Plus tard ${CANARI}`, { gameAt: 49 * DAY }, 'gm');
  await P.gm.patch(B, { settings: { clock: { day: 46, minute: 480 } } });
  // les champs des horloges sont gardés (schéma)
  assert.deepEqual((await P.gm.get(`${B}/entries/${c1.id}`)).body.data.pace, { per: 'session', n: 2 });

  const r = await P.gm.post(`${B}/pendant`, { lang: 'fr' });
  assert.equal(r.status, 201, r.text);
  const { entry, proposition } = r.body;
  assert.equal(entry.visibility, 'gm');
  assert.equal(entry.type, 'note');
  assert.equal(proposition.jours, 7, 'premier : la semaine écoulée');
  assert.deepEqual(proposition.avances.map((a) => [a.id, a.de, a.a]), [[c1.id, 4, 6], [c2.id, 1, 3]]);
  assert.match(entry.body, /« Le rituel s’achève » est arrivé à son terme\. La lune devient rouge\./);
  assert.match(entry.body, /avance ses plans/);
  assert.match(entry.body, /La caravane arrive/);
  assert.ok(!entry.body.includes(CANARI), 'ni horloge cachée, ni conséquence secrète, ni événement à venir');
  assert.match(entry.title, /^Pendant ce temps… \(jour 46\)$/);
  // rien n'a bougé tant que ce n'est pas validé
  assert.equal((await P.gm.get(`${B}/entries/${c1.id}`)).body.data.filled, 4);
  // brouillon invisible aux joueurs
  assert.notEqual((await P.julien.get(`${B}/entries/${entry.id}`)).status, 200);
  const vue = (await P.julien.get(`${B}/pendant`)).body;
  assert.equal(vue.brouillon, null); assert.equal(vue.publie, null);
  assert.ok(!JSON.stringify((await P.julien.get(`${B}/entries?type=note&full=1`)).body).includes(CANARI));
  // recalculé : même entrée, même texte (déterministe)
  const again = (await P.gm.post(`${B}/pendant`, { lang: 'fr' })).body;
  assert.equal(again.entry.id, entry.id); assert.equal(again.entry.body, entry.body);
  assert.equal((await P.gm.get(`${B}/pendant`)).body.brouillon.id, entry.id);

  // un joueur ne publie pas ; le MJ valide avec son texte corrigé
  assert.equal((await P.julien.post(`${B}/pendant/${entry.id}/publier`, {})).status, 403);
  const body = `${entry.body}\n\nLes cloches sonnent au loin.`;
  const pub = await P.gm.post(`${B}/pendant/${entry.id}/publier`, { body });
  assert.equal(pub.status, 200, pub.text);
  assert.equal(pub.body.entry.visibility, 'group');
  assert.deepEqual(pub.body.avancees.sort(), [c1.id, c2.id].sort());
  assert.equal((await P.gm.get(`${B}/entries/${c1.id}`)).body.data.filled, 6);
  assert.equal((await P.gm.get(`${B}/entries/${c2.id}`)).body.data.filled, 3);
  assert.equal((await P.gm.get(`${B}/entries/${c3.id}`)).body.data.filled, 1);
  const seen = (await P.julien.get(`${B}/pendant`)).body.publie;
  assert.equal(seen.id, entry.id);
  assert.match(seen.body, /Les cloches sonnent au loin\./);
  assert.ok(!JSON.stringify(seen).includes(CANARI), 'QA5 : rien du détail secret dans l’entrée publiée (texte ni données)');
  assert.ok(!JSON.stringify(seen).includes(c2.id), 'pas même l’identifiant de l’horloge cachée');
  assert.ok(!JSON.stringify((await P.julien.get(`${B}/entries/${entry.id}`)).body).includes(CANARI));
  assert.ok(!JSON.stringify((await P.julien.get(`${B}/entries?type=note&full=1`)).body).includes(CANARI));
  assert.ok(!JSON.stringify((await P.julien.get(`${B}/entries/${entry.id}/revisions`)).body).includes(CANARI), 'ni dans l’historique (brouillon d’alors : MJ seulement)');
  const n = (await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'revealed' && x.payload.entryId === entry.id);
  assert.ok(n, 'la table est prévenue');
  // déjà publié
  assert.equal((await P.gm.post(`${B}/pendant/${entry.id}/publier`, {})).status, 400);
  // le suivant part de la publication : aucun jour écoulé, rythme par session seulement (le rituel est plein)
  const next = (await P.gm.post(`${B}/pendant`, { lang: 'en' })).body;
  assert.notEqual(next.entry.id, entry.id);
  assert.equal(next.proposition.jours, 0);
  assert.deepEqual(next.proposition.avances, []);
  assert.match(next.entry.body, /Nothing of note/);
});

test('plusieurs MJ : chacun son brouillon, seul son auteur le publie', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'gm' })).body;
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah' });
  assert.equal(r.status, 201);
  const mine = (await P.gm.get(`${B}/pendant`)).body.brouillon;
  assert.ok(mine);
  assert.equal((await c.post(`${B}/pendant/${mine.id}/publier`, {})).status, 403);
  const hers = (await c.post(`${B}/pendant`, {})).body.entry;
  assert.notEqual(hers.id, mine.id);
  assert.equal(hers.visibility, 'gm');
});
