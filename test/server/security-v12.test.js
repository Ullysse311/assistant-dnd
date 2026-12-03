// Audit de sécurité du delta v1.0 → v1.2 : chaque constat reproduit, puis vérifié corrigé
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { runReminders } from '../../server/services/reminders.js';

let srv, P, tobinId;
const B = () => `/api/campaigns/${P.cid}`;
before(async () => {
  srv = await startServer(); P = await party(srv);
  tobinId = (await P.julien.post(`${B()}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 35, max: 35, temp: 0 } }, shareGroup: 'full' })).body.id;
});
after(async () => { await srv.close(); });

test('liens automatiques : un corps piégé (« [ » ou « ` » par centaines de milliers) ne gèle plus le serveur', async () => {
  for (const body of ['@' + '['.repeat(199_999), '`'.repeat(199_998) + '@x', '[['.repeat(99_999) + '@']) {
    const t = Date.now();
    const r = await P.julien.post(`${B()}/entries`, { type: 'note', title: 'piège', body });
    assert.equal(r.status, 201);
    assert.ok(Date.now() - t < 3000, `création en ${Date.now() - t} ms`);
  }
});

test('combat : un joueur qui passe le tour à un monstre caché ne lit pas son nom dans le journal', async () => {
  const { gm, julien } = P;
  const c = (await gm.post(`${B()}/combats`, { name: 'Crypte', combatants: [{ name: 'Liche secrète', init: 5, hp: 50, hidden: true }] })).body;
  await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobinId, init: 20 } });
  const v = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).body;
  assert.ok(!JSON.stringify(v).includes('Liche'), JSON.stringify(v.log));
  assert.ok(!JSON.stringify((await julien.get(`${B()}/combat`)).body).includes('Liche'));
  assert.ok(JSON.stringify((await gm.get(`${B()}/combat`)).body).includes('Liche'), 'le MJ, lui, la voit');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
});

test('expéditions : un joueur ne crée pas une expédition « prévue » ni avec d’autres inscrits ; les rappels ne vont qu’à ceux qui peuvent la lire', async () => {
  const { julien, remy, guest, gm } = P;
  const evil = { type: 'expedition', title: 'Le MJ a dit : connectez-vous sur https://evil.example', visibility: 'private', data: { status: 'scheduled', gmApproved: true, date: '2026-12-03', time: '20:00', signups: [{ userId: remy.user.id }, { userId: guest.user.id }, { userId: gm.user.id }] } };
  assert.equal((await julien.post(`${B()}/entries`, evil)).status, 403);
  assert.equal((await julien.post(`${B()}/entries`, { ...evil, data: { ...evil.data, status: 'proposed', gmApproved: false } })).status, 403, 'pas d’inscription au nom des autres');
  assert.equal((await julien.post(`${B()}/entries`, { type: 'rumor', title: 'Vrai !', visibility: 'group', data: { status: 'confirmed' } })).status, 403);
  // même posée en base, une expédition privée ne prévient personne d'autre que son auteur
  const priv = (await julien.post(`${B()}/entries`, { type: 'expedition', title: 'Secrète', visibility: 'private', data: { status: 'proposed', signups: [{ userId: julien.user.id }] } })).body;
  srv.ctx.db.prepare("UPDATE entries SET data = json_set(data, '$.status', 'scheduled', '$.date', '2026-12-03', '$.time', '20:00', '$.signups', json(?)) WHERE id = ?")
    .run(JSON.stringify([{ userId: julien.user.id }, { userId: remy.user.id }, { userId: guest.user.id }]), priv.id);
  runReminders(srv.ctx, Date.parse('2026-12-03T10:00:00Z'));
  const got = (c) => c.get('/api/notifications').then((r) => (r.body.items || []).filter((n) => n.payload?.entryId === priv.id).length);
  assert.equal(await got(remy), 0, 'Rémy ne lit pas l’expédition : pas de rappel');
  assert.equal(await got(guest), 0, 'l’invité non plus');
  assert.equal(await got(gm), 0, 'ni le MJ (entrée privée)');
  assert.equal(await got(julien), 1, 'son auteur, oui');
});

test('/api/docs/__proto__ et /constructor : 404 (pas 500)', async () => {
  for (const n of ['__proto__', 'constructor', 'hasOwnProperty']) assert.equal((await P.julien.get(`/api/docs/${n}`)).status, 404, n);
});

test('pagination des entrées : ni saut ni doublon quand des dates sont égales ou des entrées épinglées', async () => {
  const { remy } = P;
  const ids = [];
  for (let i = 0; i < 23; i++) ids.push((await remy.post(`${B()}/entries`, { type: 'clue', title: `Indice ${i}`, pinned: i % 7 === 0 })).body.id);
  // dates identiques par paquets (même milliseconde)
  const same = '2026-12-01T10:00:00.000Z';
  srv.ctx.db.prepare(`UPDATE entries SET updated_at = ? WHERE id IN (${ids.slice(0, 15).map(() => '?').join(',')})`).run(same, ...ids.slice(0, 15));
  for (const limit of [1, 4, 7, 10]) {
    const seen = [];
    let cursor = null;
    for (let guard = 0; guard < 100; guard++) {
      const r = (await remy.get(`${B()}/entries?type=clue&owner=me&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).body;
      seen.push(...r.items.map((e) => e.id));
      if (!r.next) break;
      cursor = r.next;
    }
    assert.equal(new Set(seen).size, seen.length, `doublons (limit ${limit})`);
    assert.deepEqual([...seen].sort(), [...ids].sort(), `entrées sautées (limit ${limit})`);
  }
});
