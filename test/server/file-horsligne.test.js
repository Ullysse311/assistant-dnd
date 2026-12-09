// Hors ligne de table (3.2, lot 10, UX10) côté serveur : rejeu sans doublon par l'identifiant d'opération
// (Idempotency-Key réservée AVANT l'écriture : deux envois de la même opération en même temps n'écrivent qu'une fois),
// réservation libérée après une erreur du serveur, conflit de version rendu avec la version actuelle (les deux versions
// montrées par le client), et la clé reste propre à chaque compte.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { startServer, party } from './helpers.js';
import { idempotency } from '../../server/lib/http.js';

let srv, P, E;
before(async () => { srv = await startServer(); P = await party(srv); E = `/api/campaigns/${P.cid}/entries`; });
after(async () => { await srv.close(); });

/** Fausse requête / réponse Express pour appeler le middleware seul. */
function appel(mw, { key, uid, path = '/campaigns/x/entries', method = 'POST' }) {
  const res = new EventEmitter();
  Object.assign(res, {
    statusCode: 200, headers: {}, sent: null,
    set(h, v) { this.headers[h.toLowerCase()] = v; return this; },
    status(s) { this.statusCode = s; return this; },
    type() { return this; },
    send(b) { this.sent = b; this.emit('finish'); return this; },
    json(b) { this.sent = JSON.stringify(b); this.emit('finish'); return this; },
  });
  const req = { method, path, user: { id: uid }, get: (h) => (h.toLowerCase() === 'idempotency-key' ? key : null) };
  let suite = 'rien', err = null;
  mw(req, res, (e) => { if (e) { suite = 'erreur'; err = e; } else suite = 'traiter'; });
  return { req, res, suite: () => suite, err: () => err };
}

test('middleware : réservation avant l’écriture ; second envoi pendant le premier → 409 idem_pending ; puis réponse gardée', () => {
  const mw = idempotency(srv.ctx);
  const uid = P.julien.user.id;
  const a = appel(mw, { key: 'op-concurrente-1', uid });
  assert.equal(a.suite(), 'traiter', 'le premier envoi est traité');
  const b = appel(mw, { key: 'op-concurrente-1', uid });
  assert.equal(b.suite(), 'erreur');
  assert.equal(b.err().status, 409);
  assert.equal(b.err().code, 'idem_pending');
  // le premier se termine : sa réponse est gardée
  a.res.status(201).json({ id: 'e-1' });
  const c = appel(mw, { key: 'op-concurrente-1', uid });
  assert.equal(c.suite(), 'rien', 'rejeu servi sans traiter');
  assert.equal(c.res.statusCode, 201);
  assert.equal(c.res.headers['idempotent-replay'], 'true');
  assert.deepEqual(JSON.parse(c.res.sent), { id: 'e-1' });
  // la même clé pour un autre compte : sans rapport
  const d = appel(mw, { key: 'op-concurrente-1', uid: P.remy.user.id });
  assert.equal(d.suite(), 'traiter');
  d.res.status(201).json({ id: 'e-2' });
});

test('middleware : une erreur du serveur (5xx) ou une réponse coupée libèrent la réservation (l’opération pourra repartir)', () => {
  const mw = idempotency(srv.ctx);
  const uid = P.julien.user.id;
  const a = appel(mw, { key: 'op-5xx', uid });
  a.res.status(500).json({ error: { code: 'error' } });
  const b = appel(mw, { key: 'op-5xx', uid });
  assert.equal(b.suite(), 'traiter', 'refaite après 5xx');
  b.res.status(201).json({ ok: 1 });
  const c = appel(mw, { key: 'op-coupee', uid });
  c.res.emit('close'); // connexion fermée avant toute réponse JSON
  const d = appel(mw, { key: 'op-coupee', uid });
  assert.equal(d.suite(), 'traiter', 'refaite après une coupure');
  d.res.status(200).json({ ok: 1 });
  const row = srv.ctx.db.prepare('SELECT status FROM idempotency WHERE user_id = ? AND key = ?').get(uid, 'op-coupee');
  assert.equal(row.status, 200);
});

test('rejeu réel : envois simultanés de la même opération → une seule entrée ; les réponses gardées sont identiques', async () => {
  const { julien } = P;
  const h = { 'idempotency-key': 'op-file-rejouee-42' };
  const rs = await Promise.all([1, 2, 3, 4].map(() => julien.post(E, { type: 'note', title: 'Écrite hors ligne une fois' }, h)));
  for (const r of rs) assert.ok([201, 409].includes(r.status), String(r.status));
  for (const r of rs.filter((x) => x.status === 409)) assert.equal(r.body.error.code, 'idem_pending');
  const again = await julien.post(E, { type: 'note', title: 'Écrite hors ligne une fois' }, h);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replay'), 'true');
  const ids = new Set([again.body.id, ...rs.filter((x) => x.status === 201).map((x) => x.body.id)]);
  assert.equal(ids.size, 1, 'même entrée pour tous');
  const n = (await julien.get(`${E}?q=${encodeURIComponent('Écrite hors ligne une fois')}`)).body.items.length;
  assert.equal(n, 1, 'aucun doublon');
});

test('conflit : une modification hors ligne partie d’une version dépassée reçoit 409 avec la version actuelle', async () => {
  const { julien, gm } = P;
  const e = (await julien.post(E, { type: 'npc', title: 'Aubergiste', body: 'départ', visibility: 'group' })).body;
  const v1 = e.version;
  // le MJ modifie pendant que le joueur est hors ligne
  const m = await gm.patch(`${E}/${e.id}`, { body: 'version du MJ', ifVersion: v1 });
  assert.equal(m.status, 200);
  const r = await julien.patch(`${E}/${e.id}`, { body: 'version du joueur', ifVersion: v1 }, { 'idempotency-key': 'op-conflit-1' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.current.body, 'version du MJ');
  assert.equal(r.body.error.current.version, m.body.version);
  // « Garder la mienne » : repart sur la version actuelle, nouvel identifiant d'opération
  const k = await julien.patch(`${E}/${e.id}`, { body: 'version du joueur', ifVersion: r.body.error.current.version }, { 'idempotency-key': 'op-conflit-2' });
  assert.equal(k.status, 200);
  assert.equal(k.body.body, 'version du joueur');
  // le rejeu de la première opération rend toujours le même refus (gardé), jamais une écriture
  const again = await julien.patch(`${E}/${e.id}`, { body: 'version du joueur', ifVersion: v1 }, { 'idempotency-key': 'op-conflit-1' });
  assert.equal(again.status, 409);
  assert.equal(again.headers.get('idempotent-replay'), 'true');
});
