// 2.8 (J8 + A11) : sondage éclair à la table et invitation par QR code sur l'écran de table.
// Droits (poser, voter, fermer, retirer), durée et fermeture à l'heure, vote unique et modifiable, projection pour
// l'écran de table (jamais de nom pour un vote secret), fil de la séance ; invitation montrée seulement par un geste du
// MJ, en mémoire, retirée dès qu'elle sert, est révoquée ou retirée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { parseJson, toJson } from '../../server/db/index.js';
import { collect } from '../../server/services/campaignarchive.js';

let srv, P, B, S, tvTok, sessionId;
const show = () => srv.client().get(`/api/display/${tvTok}`);
/** Recule l'heure d'un sondage dans la base (ouverture, fin, fermeture) de `s` secondes. */
function ageBy(id, s) {
  const row = srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(id);
  const d = parseJson(row.data);
  const back = (iso) => (iso ? new Date(Date.parse(iso) - s * 1000).toISOString() : iso);
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson({ ...d, openedAt: back(d.openedAt), endsAt: back(d.endsAt), closedAt: back(d.closedAt) }), id);
}
const events = [];

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  S = `${B}/polls`;
  const t = await P.gm.post(`${B}/display-tokens`, { label: 'Télé' });
  tvTok = t.body.token;
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow) => { events.push(payload); return pub(cid, payload, allow); };
});
after(async () => { await srv.close(); });

test('pas de soirée en cours : aucun sondage ; l’invité ne pose rien', async () => {
  const r = await P.julien.post(S, { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'] });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'no_live_session');
  assert.deepEqual((await P.julien.get(`${S}/current`)).body.poll, null);
  sessionId = (await P.gm.post(`${B}/sessions`, { title: 'Soirée des ponts' })).body.id;
  const g = await P.guest.post(S, { question: 'Q ?', options: ['a', 'b'] });
  assert.equal(g.status, 403);
  // une entrée « poll » ne se crée pas par la route commune, ni ne se modifie
  assert.equal((await P.julien.post(`${B}/entries`, { type: 'poll', title: 'Q', visibility: 'group', sessionId, data: { options: ['a', 'b'] } })).status, 403);
});

test('validation : question, 2 à 6 réponses différentes, durées proposées ; messages traduits', async () => {
  const bad = async (body, code) => { const r = await P.julien.post(S, body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.body.error.code, code); return r; };
  await bad({ options: ['a', 'b'] }, 'poll_question');
  await bad({ question: 'Q', options: ['a'] }, 'poll_options');
  await bad({ question: 'Q', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, 'poll_options');
  const r = await bad({ question: 'Q', options: ['a', 'b'], duration: 45 }, 'poll_duration');
  assert.match(r.body.error.message, /30 s, 1 min, 2 min/);
  const en = await P.julien.post(S, { question: 'Q', options: ['a'] }, { 'accept-language': 'en' });
  assert.equal(en.status, 400);
});

let pid;
test('poser : sondage secret d’une minute, un seul ouvert par soirée, dans le fil de la séance', async () => {
  const r = await P.julien.post(S, { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'], duration: 60 });
  assert.equal(r.status, 201, r.text);
  const p = r.body;
  pid = p.id;
  assert.equal(p.question, 'Le pont ou la forêt ?');
  assert.equal(p.secret, true);
  assert.equal(p.open, true);
  assert.equal(p.sessionId, sessionId);
  assert.equal(Date.parse(p.endsAt) - Date.parse(p.openedAt), 60000);
  assert.deepEqual(p.options.map((o) => [o.n, o.label, o.count]), [[1, 'Le pont', 0], [2, 'La forêt', 0]]);
  assert.deepEqual([p.mine, p.canVote, p.canClose, p.canRemove], [null, true, true, true]);
  assert.ok(events.some((e) => e.kind === 'entry' && e.type === 'poll' && e.action === 'created'), 'avis temps réel');
  const again = await P.remy.post(S, { question: 'Autre ?', options: ['oui', 'non'] });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'poll_open');
  const feed = (await P.remy.get(`${B}/sessions/${sessionId}/feed`)).body.items;
  const f = feed.find((x) => x.id === pid);
  assert.ok(f && f.type === 'poll' && f.poll.question === 'Le pont ou la forêt ?', 'le sondage est dans le fil');
  // rien ne se modifie par les routes communes (ni le texte, ni la visibilité, ni un vote « rumeur »)
  assert.equal((await P.julien.patch(`${B}/entries/${pid}`, { title: 'Autre question' })).status, 403);
  assert.equal((await P.julien.post(`${B}/entries/${pid}/visibility`, { visibility: 'private' })).status, 403);
  assert.equal((await P.remy.post(`${B}/entries/${pid}/vote`, { value: 1 })).status, 400);
});

test('voter : un vote par membre, modifiable ; invité refusé ; réponse hors liste refusée ; aucun nom (secret)', async () => {
  events.length = 0;
  let r = await P.julien.post(`${S}/${pid}/vote`, { choice: 1 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.mine, 1);
  r = await P.julien.post(`${S}/${pid}/vote`, { choice: 2 });
  assert.deepEqual([r.body.mine, r.body.total, r.body.options[1].count], [2, 1, 1], 'le vote change, il ne s’ajoute pas');
  r = await P.remy.post(`${S}/${pid}/vote`, { choice: 2 });
  r = await P.gm.post(`${S}/${pid}/vote`, { choice: 1 });
  assert.deepEqual([r.body.total, r.body.options.map((o) => o.count), r.body.options.map((o) => o.pct), r.body.winners], [3, [1, 2], [33, 67], [2]]);
  assert.equal((await P.guest.post(`${S}/${pid}/vote`, { choice: 1 })).status, 403);
  assert.equal((await P.remy.post(`${S}/${pid}/vote`, { choice: 3 })).status, 400);
  assert.equal((await P.remy.post(`${S}/${pid}/vote`, {})).status, 400);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM votes WHERE entry_id = ?').get(pid).n, 3);
  // secret : ni le MJ ni l'invité ne voient qui a voté quoi
  for (const c of [P.gm, P.guest, P.remy]) {
    const v = (await c.get(`${S}/${pid}`)).body;
    assert.ok(v.options.every((o) => o.voters === undefined), 'aucun nom');
    assert.ok(!JSON.stringify(v.options).includes('remy') && !JSON.stringify(v.options).includes(P.remy.user.id));
  }
  assert.equal((await P.guest.get(`${S}/${pid}`)).body.canVote, false);
  assert.ok(events.filter((e) => e.kind === 'entry' && e.type === 'poll').length >= 3, 'chaque vote prévient (sans nom)');
  assert.ok(events.every((e) => !JSON.stringify(e).includes(P.remy.user.id)));
});

test('écran de table : question, décompte, fin ; jamais de nom ni d’identifiant de compte pour un vote secret', async () => {
  const st = (await show()).body;
  assert.ok(st.poll, 'sondage à l’écran');
  assert.equal(st.poll.question, 'Le pont ou la forêt ?');
  assert.deepEqual(st.poll.options.map((o) => o.count), [1, 2]);
  assert.equal(st.poll.mine, undefined);
  assert.equal(st.poll.canVote, undefined);
  assert.equal(st.poll.by.id, undefined);
  const txt = JSON.stringify(st.poll);
  for (const u of [P.julien, P.remy, P.gm]) assert.ok(!txt.includes(u.user?.id || 'zzz'), 'aucun identifiant de compte');
  assert.ok(!/remy/i.test(txt), 'aucun nom de votant');
  assert.equal(st.invite, null, 'aucune invitation sans geste du MJ');
});

test('fermer : l’auteur ou le MJ ; plus de vote ensuite ; reste dans le fil et deux minutes à l’écran', async () => {
  assert.equal((await P.remy.post(`${S}/${pid}/close`)).status, 403);
  const r = await P.julien.post(`${S}/${pid}/close`);
  assert.equal(r.status, 200);
  assert.equal(r.body.open, false);
  assert.ok(r.body.closedAt);
  const v = await P.remy.post(`${S}/${pid}/vote`, { choice: 1 });
  assert.equal(v.status, 409);
  assert.equal(v.body.error.code, 'poll_closed');
  assert.equal((await P.julien.post(`${S}/${pid}/close`)).status, 200, 'refermer : rien ne change');
  assert.equal((await show()).body.poll.open, false, 'résultat final à l’écran');
  assert.equal((await P.remy.get(`${S}/current`)).body.poll.id, pid);
  // deux minutes plus tard : plus à l'écran ni en tête, mais toujours dans le fil
  ageBy(pid, 121);
  assert.equal((await show()).body.poll, null);
  assert.equal((await P.remy.get(`${S}/current`)).body.poll, null);
  const f = (await P.remy.get(`${B}/sessions/${sessionId}/feed`)).body.items.find((x) => x.id === pid);
  assert.deepEqual([f.poll.open, f.poll.total, f.poll.winners], [false, 3, [2]]);
});

let hands;
test('à main levée : les noms de chacun ; fermeture à l’heure même sans minuterie (redémarrage)', async () => {
  const r = await P.gm.post(S, { question: 'Qui monte la garde ?', options: ['Julien', 'Rémy', 'Personne'], duration: 30, secret: false });
  assert.equal(r.status, 201);
  hands = r.body.id;
  await P.julien.post(`${S}/${hands}/vote`, { choice: 3 });
  await P.remy.post(`${S}/${hands}/vote`, { choice: 3 });
  const v = (await P.julien.get(`${S}/${hands}`)).body;
  assert.deepEqual(v.options[2].voters, ['julien', 'remy']);
  const st = (await show()).body.poll;
  assert.deepEqual(st.options[2].voters, ['julien', 'remy'], 'à main levée : les noms sont aussi à l’écran');
  // l'heure de fin passe (minuterie perdue au redémarrage) : lu fermé, le vote est refusé, la fermeture est écrite
  ageBy(hands, 31);
  assert.equal((await P.julien.get(`${S}/current`)).body.poll.open, false);
  assert.equal((await P.julien.post(`${S}/${hands}/vote`, { choice: 1 })).status, 409);
  assert.ok(parseJson(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(hands).data).closedAt, 'fermeture écrite');
});

test('retirer : le MJ (ou l’auteur) seulement ; il quitte le fil et l’écran ; fin de soirée = sondages fermés', async () => {
  // le sondage précédent vient de se fermer (il est encore à l'écran) : retirer le suivant ne le fait pas reparaître
  assert.equal((await show()).body.poll.question, 'Qui monte la garde ?');
  const r = await P.remy.post(S, { question: 'Une pause ?', options: ['Oui', 'Non'], duration: 0 });
  assert.equal(r.status, 201);
  const id = r.body.id;
  assert.equal(r.body.endsAt, null, 'fermé à la main : pas d’heure de fin');
  assert.equal((await P.julien.del(`${S}/${id}`)).status, 403);
  assert.equal((await P.gm.del(`${S}/${id}`)).status, 200);
  assert.equal((await show()).body.poll, null, 'retiré : ni lui ni le précédent à l’écran');
  assert.equal((await P.julien.get(`${S}/current`)).body.poll, null);
  assert.equal((await P.remy.get(`${S}/${id}`)).status, 404);
  assert.ok(!(await P.julien.get(`${B}/sessions/${sessionId}/feed`)).body.items.some((x) => x.id === id));
  // un sondage à la main encore ouvert se ferme avec la soirée
  const m = (await P.julien.post(S, { question: 'On s’arrête là ?', options: ['Oui', 'Non'], duration: 0 })).body.id;
  assert.equal((await P.gm.post(`${B}/sessions/${sessionId}/end`, {})).status, 200);
  const after_ = parseJson(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(m).data);
  assert.ok(after_.closedAt, 'fermé avec la soirée');
  assert.equal((await P.julien.post(`${S}/${m}/vote`, { choice: 1 })).status, 409);
  // liste des sondages d'une soirée (connecteur, bilan)
  const list = (await P.remy.get(`${S}?session=${sessionId}`)).body.items;
  assert.deepEqual(list.map((x) => x.question), ['On s’arrête là ?', 'Qui monte la garde ?', 'Le pont ou la forêt ?']);
  assert.equal((await P.remy.get(`${S}?session=nope`)).status, 404);
});

test('route commune des entrées (revue serveur, 2.10) : supprimer un sondage ouvert le ferme ; restauré, il ne rouvre pas', async () => {
  const live = (await P.gm.post(`${B}/sessions`, { title: 'Soirée de rattrapage' })).body;
  const id = (await P.remy.post(S, { question: 'Encore une salle ?', options: ['Oui', 'Non'], duration: 0, sessionId: live.id })).body.id;
  assert.ok(id);
  assert.equal((await P.julien.del(`${B}/entries/${id}`)).status, 403, 'ni l’auteur ni le MJ : refusé');
  assert.equal((await P.remy.del(`${B}/entries/${id}`)).status, 200);
  const d = parseJson(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(id).data);
  assert.ok(d.closedAt && d.withdrawn, 'fermé comme retiré');
  assert.equal((await P.remy.post(`${B}/entries/${id}/restore`)).status, 200);
  assert.equal((await P.remy.get(`${S}/${id}`)).body.open, false);
  // un autre sondage peut être posé : il n'y en a pas deux ouverts
  assert.equal((await P.julien.post(S, { question: 'On mange ?', options: ['Oui', 'Non'], sessionId: live.id })).status, 201);
  assert.equal((await P.gm.post(`${B}/sessions/${live.id}/end`, {})).status, 200);
});

test('export de la campagne (revue serveur, 2.10) : les votes d’un sondage secret ne partent pas, ceux à main levée oui', () => {
  const { data } = collect(srv.ctx, P.gm.user, P.cid);
  assert.ok(data.entries.some((e) => e.id === pid), 'le sondage secret part');
  assert.ok(srv.ctx.db.prepare('SELECT COUNT(*) AS n FROM votes WHERE entry_id = ?').get(pid).n > 0);
  assert.equal(data.votes.filter((v) => v.entry_id === pid).length, 0, 'sans ses votes');
  assert.equal(data.votes.filter((v) => v.entry_id === hands).length, 2, 'à main levée : les votes partent');
});

test('livre de campagne (revue de l’interface, 2.10) : un sondage du fil vient avec ses réponses et son résultat, sans nom pour un vote secret', async () => {
  const b = (await P.remy.get(`${B}/book`)).body;
  const feed = b.sessions.find((x) => x.id === sessionId).feed;
  const sec = feed.find((f) => f.id === pid);
  assert.equal(sec.type, 'poll');
  assert.equal(sec.poll.question, 'Le pont ou la forêt ?');
  assert.deepEqual(sec.poll.options.map((o) => o.label), ['Le pont', 'La forêt']);
  assert.ok(sec.poll.total > 0 && sec.poll.open === false, 'fermé avec la soirée, votes comptés');
  assert.ok(sec.poll.options.every((o) => !o.voters), 'vote secret : aucun nom');
  assert.ok(feed.find((f) => f.id === hands).poll.options.some((o) => o.voters?.length), 'à main levée : les noms');
  assert.ok(feed.filter((f) => f.type !== 'poll').every((f) => !('poll' in f)), 'les autres lignes du fil ne changent pas');
});

test('campagne archivée (revue de l’interface, 2.10) : le sondage reste lisible, sans geste proposé (voter, fermer, retirer)', async () => {
  const before = (await P.gm.get(`${B}/entries/${pid}`)).body.poll;
  assert.equal(before.canRemove, true);
  srv.ctx.db.prepare('UPDATE campaigns SET archived_at = ? WHERE id = ?').run(new Date().toISOString(), P.cid);
  try {
    const p = (await P.gm.get(`${B}/entries/${pid}`)).body.poll;
    assert.equal(p.question, 'Le pont ou la forêt ?');
    assert.deepEqual([p.canVote, p.canClose, p.canRemove], [false, false, false]);
  } finally {
    srv.ctx.db.prepare('UPDATE campaigns SET archived_at = NULL WHERE id = ?').run(P.cid);
  }
});

// ------------------------------------------------------------ A11 : invitation par QR code sur l'écran de table
test('invitation sur l’écran de table : geste du MJ seulement, adresse à scanner, jamais en base', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player', days: 7 })).body;
  assert.equal((await show()).body.invite, null);
  assert.equal((await P.julien.put(`${B}/display/invite`, { token: inv.token })).status, 403);
  assert.equal((await P.gm.put(`${B}/display/invite`, { token: 'x'.repeat(32) })).status, 404);
  assert.equal((await P.gm.put(`${B}/display/invite`, { token: '<script>' })).status, 400);
  assert.deepEqual((await P.gm.get(`${B}/display/invite`)).body, { shown: false });
  events.length = 0;
  const r = await P.gm.put(`${B}/display/invite`, { token: inv.token });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.shown, true);
  assert.equal(r.body.role, 'player');
  assert.ok(!JSON.stringify(r.body).includes(inv.token), 'le MJ ne relit jamais le jeton');
  assert.ok(events.some((e) => e.kind === 'tv'), 'l’écran est prévenu');
  const st = (await show()).body.invite;
  assert.equal(st.url, inv.url);
  assert.equal(st.role, 'player');
  assert.ok(st.expiresAt && st.until);
  const dump = JSON.stringify(srv.ctx.db.prepare('SELECT * FROM invites').all()) + JSON.stringify(srv.ctx.db.prepare('SELECT * FROM admin_audit').all());
  assert.ok(!dump.includes(inv.token), 'le jeton n’est jamais écrit en base');
  // utilisée : elle disparaît de l'écran
  const c = srv.client();
  assert.equal((await c.post(`/api/invites/${inv.token}/accept`, { username: 'arsene', password: 'motdepasse-solide', displayName: 'Arsène' })).status, 201);
  assert.equal((await show()).body.invite, null);
  assert.deepEqual((await P.gm.get(`${B}/display/invite`)).body, { shown: false });
  assert.equal((await P.gm.put(`${B}/display/invite`, { token: inv.token })).status, 404, 'invitation utilisée');
});

test('invitation sur l’écran : retirée par le MJ, à la révocation, après quinze minutes ; pas celle d’une autre campagne', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'guest' })).body;
  assert.equal((await P.gm.put(`${B}/display/invite`, { token: inv.token })).status, 200);
  assert.equal((await P.gm.del(`${B}/display/invite`)).status, 200);
  assert.equal((await show()).body.invite, null);
  await P.gm.put(`${B}/display/invite`, { token: inv.token });
  events.length = 0;
  assert.equal((await P.gm.del(`${B}/invites/${inv.ref}`)).status, 200);
  assert.ok(events.some((e) => e.kind === 'tv'), 'révocation : l’écran se relit');
  assert.equal((await show()).body.invite, null);
  const inv2 = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  await P.gm.put(`${B}/display/invite`, { token: inv2.token });
  srv.ctx.tvInvites.get(P.cid).until = new Date(Date.now() - 1000).toISOString();
  assert.equal((await show()).body.invite, null, 'quinze minutes passées');
  // invitation d'une autre campagne : refusée
  const other = (await P.gm.post('/api/campaigns', { name: 'Autre table' })).body.id;
  const inv3 = (await P.gm.post(`/api/campaigns/${other}/invites`, { role: 'player' })).body;
  assert.equal((await P.gm.put(`${B}/display/invite`, { token: inv3.token })).status, 404);
});
