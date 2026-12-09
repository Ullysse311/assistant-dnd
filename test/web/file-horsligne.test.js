// File d'envoi hors ligne (3.2, lot 10, UX10 « hors ligne de table ») : logique pure (core/file-logique.js) et client
// (core/api.js) contre un faux serveur : ordre, opération en cours jamais remplacée, rejeu sans doublon (identifiant
// d'opération), « déjà en cours » réessayé, versions rebasées, conflit gardé avec les deux versions puis tranché, copie
// hors ligne datée, saisies d'une autre personne jamais rejouées.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document ??= { documentElement: { lang: '' } };

const L = await import('../../web/src/core/file-logique.js');
const { api } = await import('../../web/src/core/api.js');

// ------------------------------------------------------------ logique pure
const op = (id, o = {}) => ({ id, method: 'POST', url: '/api/campaigns/c1/x', body: {}, key: 'k-' + id, label: 'note', at: `2026-12-09T10:00:0${id.slice(-1)}.000Z`, owner: 'u1', ...o });

test('enfiler : ordre d’arrivée ; collapse et PUT remplacent l’attente au même endroit, jamais une opération en cours d’envoi', () => {
  let q = [];
  q = L.enfiler(q, op('q1'));
  q = L.enfiler(q, op('q2'));
  assert.deepEqual(q.map((x) => x.id), ['q1', 'q2']);
  // collapse : même méthode, adresse et genre → la plus récente remplace
  q = L.enfiler(q, op('q3', { label: 'note' }), { collapse: true });
  assert.deepEqual(q.map((x) => x.id), ['q3']);
  // PUT : remplace toujours ; mais pas l'opération en cours d'envoi (sinon : envoi fantôme)
  let p = [op('p1', { method: 'PUT' }), op('p2', { method: 'PUT' })];
  p = L.enfiler(p, op('p3', { method: 'PUT' }), { enCours: new Set(['p1']) });
  assert.deepEqual(p.map((x) => x.id), ['p1', 'p3']);
  // replace : l'opération remplacée sort (si elle n'est pas en cours), la nouvelle prend la fin de la file
  let r = [op('r1'), op('r2')];
  r = L.enfiler(r, { ...op('r3'), replace: 'r1' });
  assert.deepEqual(r.map((x) => x.id), ['r2', 'r3']);
  assert.equal('replace' in r[1], false, 'le champ replace ne reste pas dans la file');
  r = L.enfiler(r, { ...op('r4'), replace: 'r2' }, { enCours: new Set(['r2']) });
  assert.deepEqual(r.map((x) => x.id), ['r2', 'r3', 'r4']);
  assert.deepEqual(L.sans(r, 'r3').map((x) => x.id), ['r2', 'r4']);
  assert.deepEqual(L.sans(r, 'absent').map((x) => x.id), ['r2', 'r3', 'r4']);
});

test('prochaine : seulement celles de ce compte (appareil partagé), dans l’ordre', () => {
  const q = [op('a1', { owner: 'u2' }), op('a2', { owner: 'u1' }), op('a3', { owner: null })];
  assert.equal(L.prochaine(q, 'u1').id, 'a2');
  assert.equal(L.prochaine(q, 'u3').id, 'a3');
  assert.equal(L.prochaine([op('b1', { owner: 'u2' })], 'u1'), null);
});

test('issue : envoyée, à réessayer (réseau, serveur, même opération en cours), session finie, conflit, refus', () => {
  const e = { meta: { kind: 'entry' } };
  assert.equal(L.issue(200, {}, e), 'done');
  assert.equal(L.issue(201, {}, e), 'done');
  assert.equal(L.issue(401, {}, e), 'auth');
  for (const s of [0, 408, 429, 500, 503]) assert.equal(L.issue(s, {}, e), 'retry', String(s));
  assert.equal(L.issue(409, { error: { code: 'idem_pending' } }, e), 'retry');
  assert.equal(L.issue(409, { error: { code: 'conflict', current: { version: 3 } } }, e), 'conflict');
  assert.equal(L.issue(409, { error: { code: 'conflict', current: { version: 3 } } }, {}), 'error', 'sans meta d’entrée : refus ordinaire');
  assert.equal(L.issue(403, { error: { code: 'forbidden' } }, e), 'error');
});

test('rebaser : mes modifications suivantes de la même entrée partent de la nouvelle version', () => {
  const url = '/api/campaigns/c1/entries/e1';
  const a = op('e1', { method: 'PATCH', url, body: { body: 'A', ifVersion: 4 }, meta: { kind: 'entry', base: { version: 4 } } });
  const b = op('e2', { method: 'PATCH', url, body: { body: 'B', ifVersion: 4 }, meta: { kind: 'entry', base: { version: 4 } } });
  const autre = op('e3', { method: 'PATCH', url: url + 'x', body: { ifVersion: 4 } });
  const q = L.rebaser([b, autre], a, { version: 5 });
  assert.equal(q[0].body.ifVersion, 5);
  assert.equal(q[0].meta.base.version, 5);
  assert.equal(q[1].body.ifVersion, 4, 'une autre entrée ne bouge pas');
  assert.equal(L.rebaser([b], a, { version: 4 })[0], b, 'même version : rien');
  assert.equal(L.rebaser([b], { ...a, method: 'POST' }, { version: 5 })[0], b);
});

test('fusionner, conflit, corpsGarder : deux saisies hors ligne n’en font qu’une ; les deux versions sont gardées', () => {
  const base = { id: 'e1', version: 7, title: 'Taverne', body: 'texte', data: { a: 1 } };
  const f1 = L.fusionner(null, { body: 'texte modifié' }, base);
  assert.deepEqual(f1.body, { body: 'texte modifié', ifVersion: 7 });
  assert.equal(f1.meta.kind, 'entry');
  assert.equal(f1.meta.id, 'e1');
  assert.equal(f1.meta.base.version, 7);
  const f2 = L.fusionner({ body: f1.body, meta: f1.meta }, { title: 'Taverne du Pont' }, { ...base, version: 99 });
  assert.deepEqual(f2.body, { body: 'texte modifié', title: 'Taverne du Pont', ifVersion: 7 }, 'version de départ : celle de la première');
  assert.equal(f2.meta.title, 'Taverne du Pont');
  const o = op('c1', { method: 'PATCH', url: '/api/campaigns/c1/entries/e1', body: f2.body, meta: f2.meta });
  const current = { title: 'Taverne', body: 'texte du MJ', data: { a: 2 }, version: 9, updatedAt: '2026-12-09T10:00:00.000Z' };
  const c = L.conflit(o, current, '2026-12-09T11:00:00.000Z');
  assert.equal(c.id, 'c1');
  assert.equal(c.entryId, 'e1');
  assert.deepEqual(c.mine, { title: 'Taverne du Pont', body: 'texte modifié', data: { a: 1 } });
  assert.equal(c.theirs.body, 'texte du MJ');
  assert.equal(c.theirs.version, 9);
  assert.equal(c.base.version, 7);
  assert.deepEqual(L.corpsGarder(c), { body: 'texte modifié', title: 'Taverne du Pont', ifVersion: 9 });
  assert.deepEqual(L.decrire(o), { kind: 'note', title: 'Taverne du Pont', method: 'PATCH', path: '/entries/e1', at: o.at });
});

// ------------------------------------------------------------ client contre un faux serveur
/** Faux serveur : rejoue la réponse gardée pour une clé déjà vue (comme server/lib/http.js), compte les écritures. */
function fauxServeur() {
  const s = { up: false, writes: [], seen: new Map(), pending: new Set(), handler: null, perdre: 0 };
  globalThis.fetch = async (url, init = {}) => {
    if (!s.up) throw new TypeError('Failed to fetch');
    const key = init.headers?.['Idempotency-Key'];
    const body = init.body ? JSON.parse(init.body) : null;
    let status = 200, json = {}, headers = {};
    if (init.method === 'GET') ({ status = 200, json = {}, headers = {} } = (s.handler && s.handler('GET', url, body, key)) || {});
    else if (key && s.pending.has(key)) { status = 409; json = { error: { code: 'idem_pending' } }; }
    else if (key && s.seen.has(key)) ({ status, json } = s.seen.get(key));
    else {
      ({ status = 200, json = {} } = (s.handler && s.handler(init.method, url, body, key)) || {});
      if (status < 500) { s.writes.push({ method: init.method, url, body, key }); if (key) s.seen.set(key, { status, json }); }
    }
    // réponse perdue en route (la coupure arrive après l'écriture) : le client n'en sait rien
    if (s.perdre > 0) { s.perdre--; throw new TypeError('network lost'); }
    return { status, headers: { get: (h) => (h === 'content-type' ? 'application/json' : headers[h] ?? null) }, json: async () => json, text: async () => JSON.stringify(json) };
  };
  return s;
}

let me = 'u1';
api.setOwner(() => me);

test('hors ligne : saisies en file dans l’ordre ; au retour, rejouées dans l’ordre avec leur identifiant d’opération', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  const r1 = await api.post('/campaigns/c1/characters/p1/actions', { action: 'damage', args: { n: 3 } }, { label: 'character', meta: { title: 'Tobin · Dégâts' } });
  const r2 = await api.post('/campaigns/c1/entries', { title: 'Note 1' }, { label: 'note' });
  const r3 = await api.post('/campaigns/c1/characters/p1/actions', { action: 'heal', args: { n: 1 } }, { label: 'character' });
  assert.ok(r1.queued && r2.queued && r3.queued);
  assert.equal(api.queue.size(), 3);
  assert.equal(api.sync.get().state, 'pending');
  assert.equal(api.queue.get(r1.id).meta.title, 'Tobin · Dégâts');
  const keys = api.queue.list().map((x) => x.key);
  assert.equal(new Set(keys).size, 3);
  srv.up = true;
  await api.queue.flush();
  assert.equal(api.queue.size(), 0);
  assert.deepEqual(srv.writes.map((w) => w.body.action || w.body.title), ['damage', 'Note 1', 'heal'], 'ordre d’arrivée');
  assert.deepEqual(srv.writes.map((w) => w.key), keys, 'chaque opération part avec la clé donnée à sa création');
});

test('QA8 : réponse perdue après l’écriture puis rejeu, deux rejeux en même temps : une seule écriture par opération', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  await api.post('/campaigns/c1/entries', { title: 'Une fois' }, { label: 'note' });
  await api.post('/campaigns/c1/entries', { title: 'Deux fois ?' }, { label: 'note' });
  srv.up = true; srv.perdre = 1; // le serveur écrit la première, la réponse se perd
  await api.queue.flush();
  assert.equal(api.queue.size(), 2, 'réponse perdue : l’opération reste en file');
  await Promise.all([api.queue.flush(), api.queue.flush()]); // deux rejeux lancés ensemble (retour du réseau + bouton)
  assert.equal(api.queue.size(), 0);
  assert.deepEqual(srv.writes.map((w) => w.body.title), ['Une fois', 'Deux fois ?'], 'aucun doublon');
});

test('« déjà en cours d’envoi » (autre onglet) : réessayée, puis la réponse gardée ; l’ordre tient', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  await api.post('/campaigns/c1/entries', { title: 'A' }, { label: 'note' });
  await api.post('/campaigns/c1/entries', { title: 'B' }, { label: 'note' });
  const [a] = api.queue.list();
  srv.up = true; srv.pending.add(a.key);
  setTimeout(() => { srv.pending.delete(a.key); srv.seen.set(a.key, { status: 201, json: { id: 'eA' } }); srv.writes.push({ body: { title: 'A' }, key: a.key }); }, 300);
  await api.queue.flush();
  assert.equal(api.queue.size(), 0);
  assert.deepEqual(srv.writes.map((w) => w.body.title), ['A', 'B']);
});

test('versions : deux modifications de la même entrée à la suite (rebasées) ; conflit gardé avec les deux versions puis tranché', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  let version = 4, texte = 'départ';
  srv.handler = (m, url, body) => {
    if (m === 'PATCH' && url.endsWith('/entries/e1')) {
      if (body.ifVersion !== version) return { status: 409, json: { error: { code: 'conflict', current: { id: 'e1', title: 'Taverne', body: texte, data: {}, version } } } };
      version++; texte = body.body ?? texte;
      return { status: 200, json: { id: 'e1', version, body: texte } };
    }
    return { status: 200, json: {} };
  };
  const meta = (v) => ({ kind: 'entry', id: 'e1', title: 'Taverne', base: { version: v, title: 'Taverne', body: 'départ', data: {} } });
  api.queue.add('PATCH', '/campaigns/c1/entries/e1', { body: 'moi 1', ifVersion: 4 }, { label: 'note', meta: meta(4) });
  api.queue.add('PATCH', '/campaigns/c1/entries/e1', { body: 'moi 2', ifVersion: 4 }, { label: 'note', meta: meta(4) });
  srv.up = true;
  await api.queue.flush();
  assert.equal(api.queue.size(), 0);
  assert.equal(api.queue.conflicts().length, 0, 'mes deux modifications ne sont pas un conflit');
  assert.equal(texte, 'moi 2');
  // quelqu'un d'autre écrit pendant que je suis hors ligne
  srv.up = false;
  const r = await api.patch('/campaigns/c1/entries/e1', { body: 'moi hors ligne', ifVersion: version }, { label: 'note', meta: meta(version) });
  assert.ok(r.queued);
  version++; texte = 'le MJ entre-temps';
  let vu = null;
  api.onConflict((c) => { vu = c; });
  srv.up = true;
  await api.queue.flush();
  assert.equal(api.queue.size(), 0, 'la file continue');
  const [c] = api.queue.conflicts();
  assert.ok(c && vu && vu.id === c.id);
  assert.equal(c.mine.body, 'moi hors ligne');
  assert.equal(c.theirs.body, 'le MJ entre-temps');
  assert.equal(api.sync.get().state, 'conflict');
  assert.equal(api.sync.get().conflicts, 1);
  // garder la mienne : repart sur la version actuelle
  assert.deepEqual(await api.queue.resolve(c.id, 'mine'), { ok: true });
  assert.equal(texte, 'moi hors ligne');
  assert.equal(api.queue.conflicts().length, 0);
  // prendre la leur : rien ne part
  srv.up = false;
  await api.patch('/campaigns/c1/entries/e1', { body: 'encore moi', ifVersion: version }, { label: 'note', meta: meta(version) });
  version++; texte = 'eux';
  srv.up = true;
  await api.queue.flush();
  const n = srv.writes.length;
  const [c2] = api.queue.conflicts();
  assert.deepEqual(await api.queue.resolve(c2.id, 'theirs'), { ok: true });
  assert.equal(srv.writes.length, n);
  assert.equal(texte, 'eux');
  api.onConflict(null);
});

test('« Retirer » : jamais pendant l’envoi ; rétablir remet l’opération à sa place', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  const a = await api.post('/campaigns/c1/entries', { title: 'A' }, { label: 'note' });
  const b = await api.post('/campaigns/c1/entries', { title: 'B' }, { label: 'note' });
  const opA = api.queue.get(a.id);
  assert.equal(api.queue.remove(a.id), true);
  assert.deepEqual(api.queue.list().map((x) => x.id), [b.id]);
  api.queue.restore(opA);
  assert.deepEqual(api.queue.list().map((x) => x.id), [a.id, b.id], 'à sa place d’origine');
  srv.up = true;
  let tente = null;
  const f = globalThis.fetch;
  globalThis.fetch = async (...args) => { tente ??= api.queue.remove(a.id); return f(...args); };
  await api.queue.flush();
  globalThis.fetch = f;
  assert.equal(tente, false, 'l’opération en cours d’envoi ne se retire pas');
  assert.deepEqual(srv.writes.map((w) => w.body.title), ['A', 'B']);
});

test('appareil partagé : les saisies d’une autre personne ne partent jamais sous ce compte ; déconnexion : effacées', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  me = 'u2';
  await api.post('/campaigns/c1/entries', { title: 'de u2' }, { label: 'note' });
  me = 'u1';
  await api.post('/campaigns/c1/entries', { title: 'de u1' }, { label: 'note' });
  assert.equal(api.queue.size(), 1, 'u1 ne voit que la sienne');
  srv.up = true;
  await api.queue.flush();
  assert.deepEqual(srv.writes.map((w) => w.body.title), ['de u1']);
  api.queue.clearFor('u2');
  me = 'u2';
  assert.equal(api.queue.size(), 0);
  me = 'u1';
});

test('lecture rendue par la copie hors ligne (x-gdg-copie) : état hors ligne daté ; la vraie réponse le lève', async () => {
  api.queue.clear();
  const srv = fauxServeur();
  srv.up = true;
  srv.handler = (m, url) => (url.includes('copie') ? { status: 200, json: { ok: 1 }, headers: { 'x-gdg-copie': '2026-12-09T09:00:00.000Z' } } : { status: 200, json: {} });
  await api.get('/campaigns/c1/copie');
  assert.equal(api.sync.get().state, 'offline');
  assert.equal(api.sync.get().copyAt, '2026-12-09T09:00:00.000Z');
  await api.get('/campaigns/c1/vrai');
  assert.equal(api.sync.get().copyAt, null);
  assert.notEqual(api.sync.get().state, 'offline');
});
