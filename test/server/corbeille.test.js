// Corbeille unique de la campagne (3.0, UX6) : qui voit quoi, restauration (auteur, MJ), suppression définitive,
// vider sa corbeille, vidage automatique après 30 jours (tâche durable « corbeille.vider »), journal d'activité.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { vider, planifierCorbeille, GARDE_JOURS } from '../../server/services/corbeille.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const E = (cid) => `/api/campaigns/${cid}/entries`;
const T = (cid) => `/api/campaigns/${cid}/trash`;
const ids = (r) => r.body.items.map((x) => x.id);

test('corbeille : chacun voit la sienne ; le MJ voit aussi ce qui était montré au groupe ; un joueur jamais celle d’un autre', async () => {
  const { julien, remy, gm, guest, cid } = P;
  const priv = (await julien.post(E(cid), { type: 'note', title: 'Brouillon secret' })).body;
  const pub = (await julien.post(E(cid), { type: 'npc', title: 'Hamlin le passeur', body: 'Passeur du gué' })).body;
  await julien.post(`${E(cid)}/${pub.id}/visibility`, { visibility: 'group' });
  const toGm = (await julien.post(E(cid), { type: 'question', title: 'Pour le MJ', visibility: 'gm' })).body;
  for (const e of [priv, pub, toGm]) assert.equal((await julien.del(`${E(cid)}/${e.id}`)).status, 200);

  const mine = await julien.get(T(cid));
  assert.equal(mine.status, 200);
  assert.equal(mine.body.keepDays, GARDE_JOURS);
  for (const e of [priv, pub, toGm]) assert.ok(ids(mine).includes(e.id), 'l’auteur voit tout ce qu’il a supprimé');
  const it = mine.body.items.find((x) => x.id === pub.id);
  assert.equal(it.mine, true); assert.equal(it.canRestore, true); assert.equal(it.canPurge, true);
  assert.equal(it.deletedBy, julien.user.id); assert.equal(it.hiddenByGm, false);
  assert.equal(Date.parse(it.expiresAt) - Date.parse(it.deletedAt), GARDE_JOURS * 86400000);
  assert.equal(it.excerpt, 'Passeur du gué');
  assert.equal(it.data, undefined, 'rien des données ne sort de la corbeille');

  const rem = await remy.get(T(cid));
  assert.equal(rem.status, 200);
  for (const e of [priv, pub, toGm]) assert.ok(!ids(rem).includes(e.id), 'un joueur ne voit pas la corbeille d’un autre');
  assert.equal((await remy.post(`${T(cid)}/${pub.id}/restore`)).status, 404);
  assert.equal((await remy.del(`${T(cid)}/${pub.id}`)).status, 404);

  const g = await gm.get(T(cid));
  assert.ok(ids(g).includes(pub.id), 'le MJ voit ce qui était montré au groupe');
  assert.ok(!ids(g).includes(priv.id) && !ids(g).includes(toGm.id), 'jamais le privé ni le « au MJ » d’un autre');
  const gi = g.body.items.find((x) => x.id === pub.id);
  assert.equal(gi.canRestore, true); assert.equal(gi.canPurge, false); assert.equal(gi.ownerName, 'julien');
  assert.equal((await gm.del(`${T(cid)}/${pub.id}`)).status, 403, 'le MJ ne supprime pas pour de bon le contenu d’un autre');
  assert.equal((await gm.post(`${T(cid)}/${priv.id}/restore`)).status, 404);

  const gu = await guest.get(T(cid));
  assert.equal(gu.status, 200); assert.equal(gu.body.items.length, 0);
});

test('corbeille : le MJ remet une page commune telle qu’elle était ; l’auteur restaure un élément masqué par le MJ en privé', async () => {
  const { julien, remy, gm, cid } = P;
  const page = (await julien.post(E(cid), { type: 'place', title: 'Le gué aux saules' })).body;
  await julien.post(`${E(cid)}/${page.id}/visibility`, { visibility: 'group' });
  await julien.del(`${E(cid)}/${page.id}`);
  const r = await gm.post(`${T(cid)}/${page.id}/restore`);
  assert.equal(r.status, 200);
  assert.equal(r.body.visibility, 'group', 'restaurée par le MJ : de nouveau montrée au groupe');
  assert.equal((await remy.get(`${E(cid)}/${page.id}`)).status, 200);
  // journal d'activité : « restored »
  const act = (await gm.get(`/api/campaigns/${cid}/activity?limit=20`)).body.items;
  assert.ok(act.some((a) => a.verb === 'restored' && a.entryId === page.id && a.actorId === gm.user.id));

  // masquée par le MJ, l'auteur la retrouve dans sa corbeille et la restaure en privé
  await gm.del(`${E(cid)}/${page.id}`);
  const mine = (await julien.get(T(cid))).body.items.find((x) => x.id === page.id);
  assert.equal(mine.hiddenByGm, true); assert.equal(mine.deletedByName, 'Noah');
  const back = await julien.post(`${T(cid)}/${page.id}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.body.visibility, 'private');
  assert.equal((await remy.get(`${E(cid)}/${page.id}`)).status, 404);
  // une entrée qui n'est pas à la corbeille : introuvable
  assert.equal((await julien.post(`${T(cid)}/${page.id}/restore`)).status, 404);
});

test('corbeille : supprimer pour de bon, vider sa corbeille (avec confirmation), seulement ses propres entrées', async () => {
  const { julien, remy, gm, cid } = P;
  const a = (await remy.post(E(cid), { type: 'note', title: 'A' })).body;
  const b = (await remy.post(E(cid), { type: 'item', title: 'B' })).body;
  const c = (await remy.post(E(cid), { type: 'table', title: 'C', data: { rows: [] } })).body;
  const keep = (await julien.post(E(cid), { type: 'note', title: 'À Julien' })).body;
  for (const e of [a, b, c]) await remy.del(`${E(cid)}/${e.id}`);
  await julien.del(`${E(cid)}/${keep.id}`);
  assert.equal((await remy.del(`${T(cid)}/${a.id}`)).status, 200);
  assert.equal((await remy.get(`${E(cid)}/${a.id}`)).status, 404);
  assert.equal((await remy.post(`${T(cid)}/empty`, {})).status, 400, 'confirmation requise');
  const r = await remy.post(`${T(cid)}/empty`, { confirm: true });
  assert.equal(r.status, 200); assert.equal(r.body.purged, 2);
  assert.equal((await remy.get(T(cid))).body.items.filter((x) => x.mine).length, 0);
  assert.ok(ids(await julien.get(T(cid))).includes(keep.id), 'la corbeille des autres reste intacte');
  // l'invité n'écrit jamais
  assert.equal((await P.guest.post(`${T(cid)}/empty`, { confirm: true })).status, 403);
  assert.ok(gm);
});

test('corbeille : vidage automatique après 30 jours (tâche durable), ce qui appartient à d’autres est détaché', async () => {
  const { julien, remy, cid } = P;
  const old = (await julien.post(E(cid), { type: 'map', title: 'Vieille carte' })).body;
  await julien.post(`${E(cid)}/${old.id}/visibility`, { visibility: 'group' });
  const child = (await remy.post(E(cid), { type: 'note', title: 'Note de Rémy sur la carte', parentId: old.id })).body;
  const recent = (await julien.post(E(cid), { type: 'note', title: 'Récente' })).body;
  await julien.del(`${E(cid)}/${old.id}`);
  await julien.del(`${E(cid)}/${recent.id}`);
  const db = srv.ctx.db;
  const t0 = Date.now();
  db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(new Date(t0 - 31 * 86400000).toISOString(), old.id);
  db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(new Date(t0 - 29 * 86400000).toISOString(), recent.id);
  const r = vider(srv.ctx, { at: t0 });
  assert.ok(r.purged >= 1);
  assert.equal(db.prepare('SELECT 1 FROM entries WHERE id = ?').get(old.id), undefined, 'plus de 30 jours : effacée');
  assert.ok(db.prepare('SELECT 1 FROM entries WHERE id = ?').get(recent.id), '29 jours : encore là');
  const ch = db.prepare('SELECT parent_id FROM entries WHERE id = ?').get(child.id);
  assert.ok(ch, 'la note d’un autre membre n’est pas effacée'); assert.equal(ch.parent_id, null);
  // tâche récurrente posée une fois, de nuit
  planifierCorbeille(srv.ctx); planifierCorbeille(srv.ctx);
  const rows = db.prepare("SELECT every_sec, run_at FROM tasks WHERE kind = 'corbeille.vider' AND status = 'pending'").all();
  assert.equal(rows.length, 1); assert.equal(rows[0].every_sec, 86400);
  assert.equal(new Date(rows[0].run_at).getHours(), 3);
});
