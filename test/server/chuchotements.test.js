// 3.0 (lot 4 « En direct », chantier combat-direct, JO4) : chuchotements à la table et réactions sur les lignes du fil.
// Un chuchotement n'est lu que par ses participants (le MJ qui n'en est pas ne le lit pas, ne reçoit aucun avis), il
// n'existe que pendant la soirée et il est effacé à sa fin par la tâche durable ; une réaction est nommée et comptée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { passer } from '../../server/lib/taches.js';

let srv, P, B, sessionId, line, wid;
const events = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Audience d'un avis : les comptes que allow() laisse passer parmi les membres de la campagne. */
const audience = (allow) => [P.gm, P.julien, P.remy, P.guest].filter((c) => allow({ userId: c.user.id, campaignId: P.cid, role: c === P.gm ? 'gm' : c === P.guest ? 'guest' : 'player', isGm: c === P.gm })).map((c) => c.user.id);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const pub = srv.ctx.hub.publish.bind(srv.ctx.hub);
  srv.ctx.hub.publish = (cid, payload, allow, opts) => { events.push({ payload, allow, opts }); return pub(cid, payload, allow, opts); };
});
after(async () => { await srv.close(); });

test('chuchoter : seulement pendant une soirée en cours, jamais un invité, 2 à 4 membres de la table', async () => {
  const none = await P.julien.post(`${B}/whispers`, { with: [P.remy.user.id], body: 'Psst' });
  assert.equal(none.status, 409);
  assert.equal(none.body.error.code, 'no_live_session');
  assert.deepEqual((await P.julien.get(`${B}/whispers`)).body.items, []);
  sessionId = (await P.gm.post(`${B}/sessions`, { title: 'Soirée des murmures' })).body.id;
  assert.equal((await P.guest.post(`${B}/whispers`, { with: [P.julien.user.id] })).status, 403, 'l’invité ne chuchote pas');
  const alone = await P.julien.post(`${B}/whispers`, { with: [] });
  assert.equal(alone.status, 400);
  assert.equal(alone.body.error.code, 'whisper_members');
  assert.equal((await P.julien.post(`${B}/whispers`, { with: [P.guest.user.id] })).body.error.code, 'whisper_member', 'un invité n’est pas invité');
  assert.equal((await P.julien.post(`${B}/whispers`, { with: ['inconnu00000'] })).body.error.code, 'whisper_member');
  const long = await P.julien.post(`${B}/whispers`, { with: [P.remy.user.id], body: 'x'.repeat(501) });
  assert.equal(long.status, 400);
});

test('entre deux joueurs : lu par eux seuls ; le MJ non participant ne le voit pas et ne reçoit aucun avis', async () => {
  events.length = 0;
  const r = await P.julien.post(`${B}/whispers`, { with: [P.remy.user.id], body: 'On lui vole sa bourse ?' });
  assert.equal(r.status, 201, r.text);
  wid = r.body.id;
  assert.equal(r.body.sessionId, sessionId);
  assert.deepEqual(r.body.members.map((m) => m.id).sort(), [P.julien.user.id, P.remy.user.id].sort());
  assert.equal(r.body.messages.length, 1);
  assert.equal(r.body.messages[0].mine, true);
  // l'autre participant le lit et répond
  const mine = (await P.remy.get(`${B}/whispers`)).body;
  assert.equal(mine.items.length, 1);
  assert.equal(mine.items[0].messages[0].body, 'On lui vole sa bourse ?');
  assert.equal(mine.items[0].messages[0].mine, false);
  assert.ok(mine.table.some((m) => m.id === P.gm.user.id && m.gm), 'la table propose aussi le MJ');
  assert.ok(!mine.table.some((m) => m.id === P.guest.user.id), 'jamais l’invité');
  const say = await P.remy.post(`${B}/whispers/${wid}/messages`, { body: 'Après le dîner.' });
  assert.equal(say.status, 200, say.text);
  assert.equal(say.body.messages.length, 2);
  // le MJ (non participant) et l'invité : rien, pas même l'existence (404)
  assert.deepEqual((await P.gm.get(`${B}/whispers`)).body.items, []);
  assert.equal((await P.gm.post(`${B}/whispers/${wid}/messages`, { body: 'Je lis tout.' })).status, 404);
  assert.equal((await P.gm.post(`${B}/whispers/${wid}/leave`)).status, 404);
  assert.deepEqual((await P.guest.get(`${B}/whispers`)).body.items, []);
  // avis temps réel : genre « whisper », audience = les deux participants seulement, sans contenu dans l'avis
  const w = events.filter((e) => e.payload.kind === 'whisper');
  assert.ok(w.length >= 2, 'création et message annoncés');
  for (const e of w) {
    assert.deepEqual(audience(e.allow).sort(), [P.julien.user.id, P.remy.user.id].sort());
    assert.ok(!JSON.stringify(e.payload).includes('bourse'), 'l’avis ne porte pas le texte');
    assert.equal(e.allow({ userId: P.julien.user.id, display: true }), false, 'jamais l’écran de table');
  }
  const proj = w.at(-1).opts.project({ userId: P.remy.user.id, campaignId: P.cid, role: 'player' });
  assert.equal(proj.item.messages.length, 2, 'chaque participant reçoit le chuchotement tel qu’il le lit');
  // les mêmes membres : le même chuchotement repris, pas un second
  const again = await P.remy.post(`${B}/whispers`, { with: [P.julien.user.id], body: 'Encore là ?' });
  assert.equal(again.status, 201);
  assert.equal(again.body.id, wid);
  assert.equal(again.body.messages.length, 3);
});

test('avec le MJ : il lit celui-là, pas l’autre ; quitter à deux efface le chuchotement', async () => {
  const r = await P.julien.post(`${B}/whispers`, { with: [P.gm.user.id], body: 'Je peux tenter un vol à la tire ?' });
  assert.equal(r.status, 201);
  const gm = (await P.gm.get(`${B}/whispers`)).body.items;
  assert.equal(gm.length, 1);
  assert.equal(gm[0].id, r.body.id);
  assert.ok(gm[0].members.find((m) => m.id === P.gm.user.id).gm);
  assert.equal((await P.remy.get(`${B}/whispers`)).body.items.length, 1, 'le troisième joueur ne voit que le sien');
  assert.equal((await P.gm.post(`${B}/whispers/${r.body.id}/messages`, { body: 'Fais un jet de Dextérité.' })).status, 200);
  events.length = 0;
  const out = await P.gm.post(`${B}/whispers/${r.body.id}/leave`);
  assert.deepEqual(out.body, { ok: true, deleted: true });
  assert.equal((await P.julien.get(`${B}/whispers`)).body.items.length, 1, 'il ne reste que l’autre');
  const del = events.find((e) => e.payload.kind === 'whisper' && e.payload.action === 'deleted');
  assert.ok(del, 'effacement annoncé');
  assert.deepEqual(audience(del.allow).sort(), [P.julien.user.id, P.gm.user.id].sort());
  assert.deepEqual(del.opts.project({ userId: P.julien.user.id, campaignId: P.cid }), { gone: true });
  // à trois joueurs + MJ (4) : permis ; à cinq : non
  const four = await P.julien.post(`${B}/whispers`, { with: [P.remy.user.id, P.gm.user.id] });
  assert.equal(four.status, 201);
  assert.equal(four.body.members.length, 3);
});

test('fin de la soirée : plus rien de lisible, puis effacé par la tâche durable', async () => {
  assert.ok(srv.ctx.db.prepare('SELECT COUNT(*) n FROM whispers WHERE session_id = ?').get(sessionId).n >= 2);
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM tasks WHERE cle = ? AND status = 'pending'").get(`chuchotements:${sessionId}`).n, 1, 'filet planifié');
  const end = await P.gm.post(`${B}/sessions/${sessionId}/end`, {});
  assert.equal(end.status, 200, end.text);
  assert.deepEqual((await P.julien.get(`${B}/whispers`)).body.items, [], 'soirée terminée : rien');
  assert.equal((await P.julien.post(`${B}/whispers/${wid}/messages`, { body: 'Encore ?' })).status, 404);
  for (let i = 0; i < 50 && srv.ctx.db.prepare('SELECT COUNT(*) n FROM whispers WHERE session_id = ?').get(sessionId).n; i++) { await passer(srv.ctx); await sleep(20); }
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM whispers WHERE session_id = ?').get(sessionId).n, 0, 'chuchotements effacés');
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM whisper_messages WHERE whisper_id = ?').get(wid).n, 0, 'et leurs messages');
  assert.equal(srv.ctx.db.prepare("SELECT status FROM tasks WHERE cle = ? ORDER BY updated_at DESC LIMIT 1").get(`chuchotements:${sessionId}`).status, 'done');
});

test('filet : une soirée oubliée ouverte efface ce qui dort depuis 18 h, garde le reste', async () => {
  const s2 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée sans fin' })).body.id;
  const a = (await P.julien.post(`${B}/whispers`, { with: [P.remy.user.id], body: 'Vieux secret' })).body;
  srv.ctx.db.prepare('UPDATE whispers SET last_at = ? WHERE id = ?').run(new Date(Date.now() - 19 * 3600e3).toISOString(), a.id);
  const b = (await P.julien.post(`${B}/whispers`, { with: [P.gm.user.id], body: 'Secret frais' })).body;
  // le filet passe maintenant (comme après un redémarrage tardif) : seul le vieux dort depuis plus de 18 h
  srv.ctx.db.prepare("UPDATE tasks SET run_at = ? WHERE cle = ? AND status = 'pending'").run(new Date(Date.now() - 1000).toISOString(), `chuchotements:${s2}`);
  for (let i = 0; i < 50 && srv.ctx.db.prepare('SELECT 1 FROM whispers WHERE id = ?').get(a.id); i++) { await passer(srv.ctx); await sleep(20); }
  assert.equal(srv.ctx.db.prepare('SELECT 1 FROM whispers WHERE id = ?').get(a.id), undefined, 'le vieux est effacé');
  assert.ok(srv.ctx.db.prepare('SELECT 1 FROM whispers WHERE id = ?').get(b.id), 'le frais reste');
  const next = srv.ctx.db.prepare("SELECT run_at FROM tasks WHERE cle = ? AND status = 'pending'").get(`chuchotements:${s2}`);
  assert.ok(next && Date.parse(next.run_at) > Date.now() + 17 * 3600e3, 'le filet repasse pour le reste, 18 h après son dernier message');
  await P.gm.post(`${B}/sessions/${s2}/end`, {});
});

test('réactions sur le fil : liste fermée, nommées, comptées, bascule ; l’invité lit sans réagir', async () => {
  const s3 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée des rires' })).body.id;
  line = (await P.julien.post(`${B}/sessions/${s3}/feed`, { body: 'Le barde tombe dans le puits.', kind: 'note' })).body;
  events.length = 0;
  const R = `${B}/entries/${line.id}/reactions`;
  const a = await P.remy.post(R, { emoji: 'laugh' });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.body.reactions, [{ code: 'laugh', n: 1, names: ['remy'], mine: true }]);
  await P.gm.post(R, { emoji: 'laugh' });
  const c = await P.julien.post(R, { emoji: 'skull' });
  assert.deepEqual(c.body.reactions.map((x) => [x.code, x.n, x.mine]), [['laugh', 2, false], ['skull', 1, true]]);
  assert.deepEqual(c.body.reactions[0].names.sort(), ['Noah', 'remy'], 'pas de réaction anonyme');
  // bascule : la même réaction la retire ; on: true n'ajoute pas deux fois
  assert.deepEqual((await P.remy.post(R, { emoji: 'laugh' })).body.reactions.find((x) => x.code === 'laugh').n, 1);
  await P.julien.post(R, { emoji: 'skull', on: true });
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM feed_reactions WHERE entry_id = ? AND emoji = 'skull'").get(line.id).n, 1);
  // refus : emoji hors liste, invité, ligne qui n'est pas du fil
  assert.equal((await P.julien.post(R, { emoji: '🍕' })).body.error.code, 'bad_emoji');
  assert.equal((await P.guest.post(R, { emoji: 'up' })).status, 403);
  const note = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Hors fil', visibility: 'group' })).body;
  assert.equal((await P.julien.post(`${B}/entries/${note.id}/reactions`, { emoji: 'up' })).status, 404);
  // lecture d'une soirée : l'invité lit les noms ; avis temps réel à ceux qui lisent la ligne, mine propre à chacun
  const g = (await P.guest.get(`${B}/sessions/${s3}/reactions`)).body;
  assert.deepEqual(g.items[line.id].map((x) => x.code), ['laugh', 'skull']);
  assert.ok(g.items[line.id].every((x) => x.mine === false));
  const ev = events.filter((e) => e.payload.kind === 'reaction');
  assert.ok(ev.length >= 4);
  assert.deepEqual(audience(ev[0].allow).sort(), [P.gm.user.id, P.julien.user.id, P.remy.user.id, P.guest.user.id].sort());
  const pj = ev.at(-1).opts.project({ userId: P.julien.user.id, campaignId: P.cid, role: 'player', isGm: false });
  assert.equal(pj.item.reactions.find((x) => x.code === 'skull').mine, true);
  // 4.3.1 : une citation écrite depuis le wiki pendant la soirée est une ligne du fil : on y réagit (avant : 404)
  const quote = (await P.julien.post(`${B}/entries`, { type: 'quote', title: '« Ce n’est pas à moi. »', visibility: 'group', sessionId: s3, data: { sessionId: s3 } })).body;
  const rq = await P.remy.post(`${B}/entries/${quote.id}/reactions`, { emoji: 'laugh' });
  assert.equal(rq.status, 200, rq.text);
  assert.deepEqual((await P.remy.get(`${B}/sessions/${s3}/reactions`)).body.items[quote.id].map((x) => x.code), ['laugh']);
  await P.remy.post(`${B}/entries/${quote.id}/reactions`, { emoji: 'laugh' });
  assert.equal((await P.julien.post(`${B}/entries/${s3}/reactions`, { emoji: 'up' })).status, 404, 'la soirée elle-même n’est pas une ligne');
});

test('réactions : une ligne privée du fil reste privée (ni lue, ni annoncée aux autres)', async () => {
  const s4 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée discrète' })).body.id;
  const priv = (await P.julien.post(`${B}/sessions/${s4}/feed`, { body: 'Note pour moi.', visibility: 'private' })).body;
  events.length = 0;
  assert.equal((await P.julien.post(`${B}/entries/${priv.id}/reactions`, { emoji: 'up' })).status, 200);
  assert.equal((await P.remy.post(`${B}/entries/${priv.id}/reactions`, { emoji: 'up' })).status, 404);
  assert.deepEqual((await P.remy.get(`${B}/sessions/${s4}/reactions`)).body.items, {});
  const ev = events.find((e) => e.payload.kind === 'reaction');
  assert.deepEqual(audience(ev.allow), [P.julien.user.id]);
});
