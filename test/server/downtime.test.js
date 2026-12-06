// 2.4 (lot 3, J1) intermèdes entre les sorties : le joueur déclare une activité et une durée en jours de jeu, le MJ
// valide (en ajustant) ou refuse ; à la validation, les effets passent par les actions du moteur sur la fiche du joueur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, tobin, mass;
const sheetOf = (name, o = {}) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], ...o });
const sheet = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet;
const gp = (m) => m.cp + m.sp * 10 + m.ep * 50 + m.gp * 100 + m.pp * 1000;
const act = (c, id, action, args) => c.post(`${B}/characters/${id}/actions`, { action, args });
const declare = (c, body) => c.post(`${B}/downtime`, body);
const review = (c, id, body) => c.post(`${B}/downtime/${id}/review`, body);
const sword = { name: 'Épée longue', nameEn: 'Longsword', cat: 'weapon', value: 15, weight: 3 };

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin') })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf') })).body.id;
  await act(P.julien, tobin, 'money', { amount: 50, unit: 'gp' });
});
after(async () => { await srv.close(); });

test('validations : mon personnage, une activité connue, une durée ; jamais par les entrées ordinaires', async () => {
  for (const body of [
    { characterId: mass, activity: 'work', days: 2 }, { characterId: tobin, activity: 'dance', days: 2 },
    { characterId: tobin, activity: 'work', days: 0 }, { characterId: tobin, activity: 'work', days: 1000 }, { characterId: tobin, activity: 'work' },
    { characterId: tobin, activity: 'craft', days: 1, recipe: 'item' }, { characterId: tobin, activity: 'craft', days: 1, item: sword, priceCp: -5 },
    { characterId: tobin, activity: 'learn', days: 1, learn: { kind: 'magic', name: 'x' } }, { characterId: tobin, activity: 'other', days: 1, text: ' ' },
  ]) assert.equal((await declare(P.julien, body)).status, 400, JSON.stringify(body));
  assert.equal((await declare(P.guest, { characterId: tobin, activity: 'work', days: 1 })).status, 403);
  assert.equal((await P.julien.post(`${B}/entries`, { type: 'downtime', title: 'Triche', data: { status: 'done' }, visibility: 'gm' })).status, 403);
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'downtime', title: 'Triche', data: {}, visibility: 'gm' })).status, 403);
});

test('fabriquer en deux étapes : matières payées à la première, l’objet arrive à la dernière ; historique de la fiche', async () => {
  const before0 = gp((await sheet(P.julien, tobin)).money);
  const r = await declare(P.julien, { characterId: tobin, activity: 'craft', recipe: 'item', item: sword, priceCp: 1500, days: 1, tool: { id: 'smiths-tools', name: 'Outils de forgeron', nameEn: "Smith's Tools" }, note: 'À la forge du village' });
  assert.equal(r.status, 201, r.text);
  const e = r.body;
  assert.equal(e.type, 'downtime'); assert.equal(e.visibility, 'gm'); assert.equal(e.title, 'Fabriquer : Épée longue');
  assert.deepEqual([e.data.need, e.data.materialsCp, e.data.costCp, e.data.status, e.data.done], [2, 750, 750, 'pending', 0], JSON.stringify(e.data));
  // le MJ est prévenu ; remy ne voit rien
  const n = (await P.gm.get('/api/notifications')).body.items.find((x) => x.kind === 'downtime');
  assert.equal(n.payload.action, 'declared'); assert.equal(n.payload.title.en, 'Craft: Longsword'); assert.equal(n.payload.by, 'Tobin');
  assert.equal((await P.remy.get(`${B}/entries/${e.id}`)).status, 404);
  // personne ne change le statut à la main
  assert.equal((await P.julien.patch(`${B}/entries/${e.id}`, { data: { ...e.data, status: 'done' }, ifVersion: e.version })).status, 403);
  assert.equal((await P.gm.patch(`${B}/entries/${e.id}`, { data: { ...e.data, status: 'done' }, ifVersion: e.version })).status, 403);
  assert.equal((await review(P.julien, e.id, { decision: 'approve' })).status, 403, 'seul le MJ valide');
  // première étape : matières payées, l'épée pas encore là
  const a = await review(P.gm, e.id, { decision: 'approve', note: 'Bon début' });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.entry.data.status, 'progress'); assert.equal(a.body.entry.data.done, 1);
  let s = await sheet(P.julien, tobin);
  assert.equal(gp(s.money), before0 - 750);
  assert.ok(!s.inventory.some((x) => x.nameEn === 'Longsword'));
  assert.equal((await review(P.gm, e.id, { decision: 'approve' })).status, 409, 'déjà répondu');
  assert.equal((await P.julien.get('/api/notifications')).body.items.find((x) => x.kind === 'downtime').payload.action, 'progress');
  // le joueur continue ; la seconde étape ne coûte rien et donne l'épée
  assert.equal((await P.remy.post(`${B}/downtime/${e.id}/resume`, { days: 1 })).status, 404);
  const c = await P.julien.post(`${B}/downtime/${e.id}/resume`, { days: 1 });
  assert.equal(c.status, 200, c.text); assert.equal(c.body.data.status, 'pending'); assert.equal(c.body.data.costCp, 0);
  const b = await review(P.gm, e.id, { decision: 'approve' });
  assert.equal(b.status, 200, b.text); assert.equal(b.body.entry.data.status, 'done'); assert.equal(b.body.entry.data.log.length, 2);
  s = await sheet(P.julien, tobin);
  assert.equal(gp(s.money), before0 - 750);
  const it = s.inventory.find((x) => x.nameEn === 'Longsword');
  assert.ok(it && it.weapon, 'épée avec son profil d’arme');
  const hist = (await P.julien.get(`${B}/characters/${tobin}/history?limit=20`)).body;
  const lines = hist.items.map((x) => x.q).join('\n');
  assert.match(lines, /Intermède : Fabriquer : Épée longue \(1 j\)/);
});

test('pas assez d’argent pour les matières : refus, rien ne bouge, la demande reste à valider', async () => {
  const r = await declare(P.julien, { characterId: tobin, activity: 'craft', recipe: 'item', item: { name: 'Harnois', nameEn: 'Plate Armor', cat: 'armor' }, priceCp: 150000, days: 5 });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.data.need, 150);
  const m0 = gp((await sheet(P.julien, tobin)).money);
  const a = await review(P.gm, r.body.id, { decision: 'approve' });
  assert.equal(a.status, 400, a.text);
  assert.equal(gp((await sheet(P.julien, tobin)).money), m0);
  assert.equal((await P.julien.get(`${B}/entries/${r.body.id}`)).body.data.status, 'pending');
  // le MJ refuse : prévenu, plus de réponse possible ; le joueur ne retire plus
  const x = await review(P.gm, r.body.id, { decision: 'reject', note: 'Pas de forge assez grande' });
  assert.equal(x.status, 200); assert.equal(x.body.entry.data.status, 'rejected'); assert.equal(x.body.entry.data.gmNote, 'Pas de forge assez grande');
  assert.equal((await P.julien.post(`${B}/downtime/${r.body.id}/cancel`)).status, 409);
});

test('apprendre une langue avec les réglages du MJ ; travailler : salaire ajusté par le MJ', async () => {
  assert.equal((await P.gm.patch(B, { settings: { downtime: { learnDays: 10, learnGpPerDay: 2, skilledCp: 'x' } } })).status, 200);
  const rules = (await P.julien.get(`${B}/downtime/rules`)).body;
  assert.equal(rules.learnDays, 10); assert.equal(rules.skilledCp, 200); assert.equal(rules.edition, '2024');
  const r = await declare(P.julien, { characterId: tobin, activity: 'learn', learn: { kind: 'language', name: 'Elfique', nameEn: 'Elvish' }, days: 10 });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.data.need, 10); assert.equal(r.body.data.costCp, 2000);
  const m0 = gp((await sheet(P.julien, tobin)).money);
  assert.equal((await review(P.gm, r.body.id, { decision: 'approve' })).status, 200);
  let s = await sheet(P.julien, tobin);
  assert.ok(s.languages.includes('Elvish')); assert.equal(gp(s.money), m0 - 2000);
  // travailler 5 jours avec un métier : 10 po prévus, le MJ en donne 5
  const w = await declare(P.julien, { characterId: tobin, activity: 'work', skilled: true, job: 'Scribe', days: 5 });
  assert.equal(w.body.data.earnedCp, 1000); assert.equal(w.body.title, 'Travailler (métier qualifié)');
  assert.equal((await review(P.gm, w.body.id, { decision: 'approve', earnedCp: 500, note: 'Saison creuse' })).status, 200);
  s = await sheet(P.julien, tobin);
  assert.equal(gp(s.money), m0 - 2000 + 500);
  assert.equal((await P.gm.patch(B, { settings: { downtime: null } })).status, 200);
  assert.equal((await P.julien.get(`${B}/downtime/rules`)).body.learnDays, 250);
});

test('chercher des rumeurs : le MJ les écrit, elles arrivent chez le joueur (lui et le MJ)', async () => {
  const r = await declare(P.julien, { characterId: tobin, activity: 'rumors', topic: 'La tour du marais', days: 2 });
  assert.equal(r.body.data.costCp, 200);
  const a = await review(P.gm, r.body.id, { decision: 'approve', rumors: ['La tour est hantée depuis la crue. Personne n’y va.', '  ', 'Un passeur demande 3 pa.'] });
  assert.equal(a.status, 200, a.text); assert.equal(a.body.rumorIds.length, 2);
  const rumor = (await P.julien.get(`${B}/entries/${a.body.rumorIds[0]}`)).body;
  assert.equal(rumor.type, 'rumor'); assert.equal(rumor.ownerId, P.julien.user.id); assert.equal(rumor.title, 'La tour est hantée depuis la crue'); assert.equal(rumor.data.status, 'open');
  assert.equal((await P.gm.get(`${B}/entries/${a.body.rumorIds[0]}`)).status, 200);
  assert.equal((await P.remy.get(`${B}/entries/${a.body.rumorIds[0]}`)).status, 404);
});

test('achats chez un marchand du MJ : validés, ils passent par la boutique (stock, prix) ; retirer sa demande', async () => {
  const shop = (await P.gm.post(`${B}/entries`, { type: 'shop', title: 'Bazar du port', visibility: 'group', data: { lines: [{ n: 'Rope', fr: 'Corde', cp: 100, qty: 2, args: { name: 'Corde', nameEn: 'Rope', cat: 'gear' } }] } })).body;
  assert.equal((await declare(P.julien, { characterId: tobin, activity: 'shop', shopId: shop.id, buy: [{ i: 4, qty: 1 }], days: 1 })).status, 404);
  const r = await declare(P.julien, { characterId: tobin, activity: 'shop', shopId: shop.id, buy: [{ i: 0, qty: 2 }], days: 1 });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.title, 'Achats : Bazar du port');
  const m0 = gp((await sheet(P.julien, tobin)).money);
  assert.equal((await review(P.gm, r.body.id, { decision: 'approve' })).status, 200);
  const s = await sheet(P.julien, tobin);
  assert.equal(gp(s.money), m0 - 200); assert.equal(s.inventory.find((x) => x.nameEn === 'Rope').qty, 2);
  const after2 = (await P.gm.get(`${B}/entries/${shop.id}`)).body;
  assert.equal(after2.data.lines[0].sold.length, 1);
  // stock épuisé : la validation échoue, rien n'est payé
  const r2 = await declare(P.julien, { characterId: tobin, activity: 'shop', shopId: shop.id, buy: [{ i: 0, qty: 1 }], days: 1 });
  assert.equal((await review(P.gm, r2.body.id, { decision: 'approve' })).status, 409);
  assert.equal(gp((await sheet(P.julien, tobin)).money), m0 - 200);
  // le joueur retire sa demande
  const c = await P.julien.post(`${B}/downtime/${r2.body.id}/cancel`);
  assert.equal(c.status, 200); assert.equal(c.body.data.status, 'cancelled');
});
