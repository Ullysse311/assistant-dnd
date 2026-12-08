// Chantier gestes-panneaux (3.0, lot 3 : UX5 gestes tactiles, UX17 panneau latéral et seconde fenêtre) : côté serveur.
// - la page de l'appli peut s'afficher dans un cadre de la même origine seulement avec « ?panneau=1 » (frame-ancestors) ;
// - préférence du compte `panneau` nettoyée à l'écriture (forme fixe, 8 onglets, largeur bornée) ;
// - POST /notifications/unread : annuler « marquer lue » (ses propres notifications seulement).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { notifyUser } from '../../server/services/notifications.js';

let srv; let P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('cadre : seule la page « ?panneau=1 » accepte un cadre de la même origine', async () => {
  const c = srv.client();
  const pn = await c.get('/?panneau=1');
  const csp = pn.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("frame-ancestors 'self'"), csp);
  assert.ok(!csp.includes("frame-ancestors 'none'"));
  assert.equal(pn.headers.get('x-frame-options'), 'SAMEORIGIN');
  // le reste de la politique ne change pas
  assert.ok(csp.includes("default-src 'self'") && csp.includes("script-src 'self'"));
  for (const u of ['/', '/index.html', '/?panneau=0', '/api/health?panneau=1', '/lang/fr.json?panneau=1']) {
    const r = await c.get(u);
    assert.ok((r.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"), u);
  }
});

test('préférence panneau : nettoyée à l’écriture', async () => {
  const { julien, cid } = P;
  const onglets = [
    ...Array.from({ length: 10 }, (_, i) => ({ cid, type: 'entry', id: `e${i}` })),
    { cid, type: 'npc', id: 'e3' }, // alias de entry, doublon : retiré
    { cid, type: 'rule', kind: 'sort', id: 'fireball' },
    { cid, type: 'script', id: 'x' }, // type inconnu : retiré
    { cid: '../x', type: 'entry', id: 'a' }, // campagne mal formée : retirée
    { cid, type: 'character', id: '<b>' }, // identifiant mal formé : retiré
  ];
  const r = await julien.patch('/api/me', { prefs: { panneau: { ouvert: true, largeur: 99999, actif: 'nimporte', onglets, pirate: 1 } } });
  assert.equal(r.status, 200);
  const p = r.body.user?.prefs?.panneau || (await julien.get('/api/me')).body.prefs.panneau;
  assert.deepEqual(Object.keys(p).sort(), ['actif', 'largeur', 'onglets', 'ouvert']);
  assert.equal(p.largeur, 900);
  assert.equal(p.onglets.length, 8);
  assert.deepEqual(p.onglets.at(-1), { cid, type: 'rule', id: 'sort:fireball' });
  assert.deepEqual(p.onglets.at(-2), { cid, type: 'entry', id: 'e9' });
  assert.deepEqual(p.onglets[0], { cid, type: 'entry', id: 'e3' }, '8 onglets : les plus récents');
  assert.equal(p.actif, `${cid}/rule/sort:fireball`, 'onglet actif inconnu : le dernier');
  assert.equal(p.ouvert, true);
  // valeur illisible : état vide, jamais d'erreur
  const r2 = await julien.patch('/api/me', { prefs: { panneau: 'cassé' } });
  assert.equal(r2.status, 200);
  const p2 = (await julien.get('/api/me')).body.prefs?.panneau || r2.body.user.prefs.panneau;
  assert.deepEqual(p2, { ouvert: false, largeur: 460, actif: null, onglets: [] });
});

test('notifications : remettre en non lues, les siennes seulement', async () => {
  const { julien, remy, cid } = P;
  const a = notifyUser(srv.ctx, julien.user.id, cid, 'comment', { entryId: 'x', title: 'A' }, { push: false });
  const b = notifyUser(srv.ctx, remy.user.id, cid, 'comment', { entryId: 'x', title: 'B' }, { push: false });
  assert.ok(a && b);
  assert.equal((await julien.post('/api/notifications/read', { ids: [a] })).status, 200);
  assert.equal((await remy.post('/api/notifications/read', { ids: [b] })).status, 200);
  const unreadOf = async (c, id) => !(await c.get('/api/notifications')).body.items.find((n) => n.id === id)?.readAt;
  assert.equal(await unreadOf(julien, a), false);
  // Julien essaie aussi celle de Rémy : rien ne change pour Rémy
  const r = await julien.post('/api/notifications/unread', { ids: [a, b] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, count: 1 });
  assert.equal(await unreadOf(julien, a), true);
  assert.equal(await unreadOf(remy, b), false, 'la notification d’un autre compte n’est pas touchée');
  assert.equal((await julien.post('/api/notifications/unread', { ids: [] })).status, 400);
  assert.equal((await srv.client().post('/api/notifications/unread', { ids: [a] })).status, 401);
});
