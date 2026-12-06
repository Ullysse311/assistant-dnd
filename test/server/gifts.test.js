// 2.4 (lot 3, J4) « Donner à… » : un objet du sac ou une somme d'argent passe d'un personnage à celui d'un autre joueur,
// en deux gestes (donner, accepter), tracés et annulables (refuser, annuler, rendre) ; une somme règle une dette.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, tobin, mass, julien2, gmChar;
const sheetOf = (name, o = {}) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], ...o });
const inv = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet.inventory;
const money = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet.money;
const act = (c, id, action, args) => c.post(`${B}/characters/${id}/actions`, { action, args });

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin') })).body.id;
  julien2 = (await P.julien.post(`${B}/characters`, { name: 'Bis', sheet: sheetOf('Bis') })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf') })).body.id;
  gmChar = (await P.gm.post(`${B}/characters`, { name: 'PNJ', sheet: sheetOf('PNJ') })).body.id;
  await act(P.julien, tobin, 'itemAdd', { id: 'cape', name: 'Cape de protection', nameEn: 'Cloak of Protection', qty: 1, cat: 'magic', attunement: true, bonuses: [{ target: 'ac', value: 1 }] });
  await act(P.julien, tobin, 'itemAdd', { id: 'corde', name: 'Corde', nameEn: 'Rope', qty: 3, cat: 'gear' });
  await act(P.julien, tobin, 'money', { amount: 50, unit: 'gp' });
});
after(async () => { await srv.close(); });

test('validations : à un personnage actif d’un autre joueur, depuis le mien ; ni MJ ni invité', async () => {
  for (const body of [
    { characterId: mass, to: tobin, itemId: 'corde' }, // pas mon personnage
    { characterId: tobin, to: gmChar, itemId: 'corde' }, // personnage du MJ
    { characterId: tobin, to: tobin, itemId: 'corde' }, // à soi-même
    { characterId: tobin, to: 'inconnu', itemId: 'corde' },
    { characterId: tobin, to: mass, itemId: 'corde', qty: 0 }, { characterId: tobin, to: mass, itemId: 'corde', qty: 1.5 },
    { characterId: tobin, to: mass, amount: 0, unit: 'gp' }, { characterId: tobin, to: mass, amount: 2, unit: 'xx' },
    { characterId: tobin, to: mass, itemId: 'corde', debtId: 'x' },
  ]) assert.equal((await P.julien.post(`${B}/gifts`, body)).status, 400, JSON.stringify(body));
  assert.equal((await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'zzz' })).status, 400, 'objet absent');
  assert.equal((await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde', qty: 9 })).status, 400, 'trop');
  assert.equal((await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, amount: 5000, unit: 'gp' })).status, 400, 'pas assez d’argent');
  assert.equal((await P.gm.post(`${B}/gifts`, { characterId: gmChar, to: mass, itemId: 'x' })).status, 403);
  assert.equal((await P.guest.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde' })).status, 403);
  assert.equal((await inv(P.julien, tobin)).find((x) => x.id === 'corde').qty, 3, 'rien n’est parti');
});

test('donner un objet magique : il quitte le sac aussitôt ; l’autre accepte, l’objet arrive avec son effet', async () => {
  const r = await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'cape', note: 'Pour la crypte' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.gift.status, 'pending'); assert.equal(r.body.gift.item.name, 'Cape de protection'); assert.equal(r.body.gift.effects, 1);
  assert.ok(!(await inv(P.julien, tobin)).some((x) => x.id === 'cape'));
  // remy le voit, avec une notification ; le MJ et l'invité ne voient rien
  const lr = (await P.remy.get(`${B}/gifts`)).body.items;
  assert.equal(lr.length, 1); assert.equal(lr[0].from.name, 'Tobin'); assert.equal(lr[0].note, 'Pour la crypte');
  assert.deepEqual((await P.gm.get(`${B}/gifts`)).body.items, []);
  const notif = (await P.remy.get('/api/notifications')).body.items.find((n) => n.kind === 'gift');
  assert.ok(notif); assert.equal(notif.payload.action, 'offered'); assert.equal(notif.payload.what.fr, 'Cloak of Protection (Cape de protection)');
  // seul remy répond
  assert.equal((await P.julien.post(`${B}/gifts/${r.body.gift.id}/accept`)).status, 403);
  assert.equal((await P.gm.post(`${B}/gifts/${r.body.gift.id}/accept`)).status, 404);
  const a = await P.remy.post(`${B}/gifts/${r.body.gift.id}/accept`);
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.gift.status, 'accepted');
  const s = (await P.remy.get(`${B}/characters/${mass}`)).body.sheet;
  const cape = s.inventory.find((x) => x.name === 'Cape de protection');
  assert.ok(cape && cape.attunement && !cape.equipped);
  assert.equal(s.bonuses.filter((b) => b.itemId === cape.id).length, 1, 'l’effet suit l’objet');
  assert.equal((await P.remy.post(`${B}/gifts/${r.body.gift.id}/accept`)).status, 409, 'une seule réponse');
  // historique des deux fiches
  assert.ok((await P.julien.get(`${B}/characters/${tobin}/history`)).body.items.some((h) => /Donné à Mass Baf/.test(h.q)));
  assert.ok((await P.remy.get(`${B}/characters/${mass}/history`)).body.items.some((h) => /Reçu de Tobin/.test(h.q)));
  // rendre : l'objet repart du sac de remy et revient dans celui de Tobin
  assert.equal((await P.julien.post(`${B}/gifts/${r.body.gift.id}/return`)).status, 403);
  const b = await P.remy.post(`${B}/gifts/${r.body.gift.id}/return`);
  assert.equal(b.status, 200, b.text); assert.equal(b.body.gift.status, 'returned');
  assert.ok(!(await inv(P.remy, mass)).some((x) => x.name === 'Cape de protection'));
  const back = (await P.julien.get(`${B}/characters/${tobin}`)).body.sheet;
  const c2 = back.inventory.find((x) => x.name === 'Cape de protection');
  assert.ok(c2); assert.equal(back.bonuses.filter((x) => x.itemId === c2.id).length, 1);
});

test('refuser ou annuler : l’objet revient au donneur ; on ne peut plus répondre ensuite', async () => {
  const g1 = (await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde', qty: 2 })).body.gift;
  assert.equal((await inv(P.julien, tobin)).find((x) => x.id === 'corde').qty, 1);
  assert.equal((await P.julien.post(`${B}/gifts/${g1.id}/decline`)).status, 403, 'le donneur ne refuse pas, il annule');
  assert.equal((await P.remy.post(`${B}/gifts/${g1.id}/decline`)).status, 200);
  assert.equal((await inv(P.julien, tobin)).find((x) => x.name === 'Corde').qty, 3);
  assert.ok((await P.julien.get('/api/notifications')).body.items.some((n) => n.kind === 'gift' && n.payload.action === 'declined'));
  const g2 = (await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde', qty: 1 })).body.gift;
  assert.equal((await P.remy.post(`${B}/gifts/${g2.id}/cancel`)).status, 403);
  assert.equal((await P.julien.post(`${B}/gifts/${g2.id}/cancel`)).status, 200);
  assert.equal((await P.remy.post(`${B}/gifts/${g2.id}/accept`)).status, 409);
  assert.equal((await inv(P.julien, tobin)).find((x) => x.name === 'Corde').qty, 3);
  assert.equal((await P.remy.post(`${B}/gifts/${g2.id}/return`)).status, 409, 'pas accepté : rien à rendre');
});

test('argent : la somme part (rendu de monnaie), arrive à l’acceptation, et règle une dette (entière ou en partie)', async () => {
  const before = await money(P.julien, tobin);
  const debt = (await P.julien.post(`${B}/entries`, { type: 'debt', title: 'Tobin doit à Mass', data: { from: P.julien.user.id, to: P.remy.user.id, cp: 2000, reason: 'auberge', settled: false }, visibility: 'group', collab: true })).body;
  // une dette qui n'est pas la mienne envers ce joueur : refusée
  assert.equal((await P.remy.post(`${B}/gifts`, { characterId: mass, to: tobin, amount: 1, unit: 'gp', debtId: debt.id })).status, 400);
  const g = (await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, amount: 15, unit: 'gp', debtId: debt.id })).body.gift;
  assert.equal(g.kind, 'money'); assert.equal(g.cp, 1500);
  assert.equal((await money(P.julien, tobin)).gp, before.gp - 15);
  await P.remy.post(`${B}/gifts/${g.id}/accept`);
  assert.equal((await money(P.remy, mass)).gp >= 15, true);
  let d = (await P.julien.get(`${B}/entries/${debt.id}`)).body.data;
  assert.equal(d.settled, false); assert.equal(d.cp, 500, 'réglée en partie : il reste 5 po');
  const g2 = (await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, amount: 5, unit: 'gp', debtId: debt.id })).body.gift;
  await P.remy.post(`${B}/gifts/${g2.id}/accept`);
  d = (await P.julien.get(`${B}/entries/${debt.id}`)).body.data;
  assert.equal(d.settled, true); assert.ok(d.settledAt);
  assert.equal((await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, amount: 1, unit: 'gp', debtId: debt.id })).status, 409, 'déjà réglée');
  // rendre la dernière somme rouvre la dette telle qu'elle était
  assert.equal((await P.remy.post(`${B}/gifts/${g2.id}/return`)).status, 200);
  d = (await P.julien.get(`${B}/entries/${debt.id}`)).body.data;
  assert.equal(d.settled, false); assert.equal(d.cp, 500);
});

test('entre deux personnages du même joueur : accepté aussitôt ; anglais natif', async () => {
  const r = await P.julien.post(`${B}/gifts`, { characterId: tobin, to: julien2, itemId: 'corde', qty: 1 });
  assert.equal(r.status, 201, r.text); assert.equal(r.body.gift.status, 'accepted');
  assert.equal((await inv(P.julien, julien2)).find((x) => x.name === 'Corde').qty, 1);
  // remy en anglais : erreurs et notifications dans sa langue
  await P.remy.patch('/api/me', { lang: 'en' });
  const e = await P.remy.post(`${B}/gifts`, { characterId: mass, to: tobin, amount: 1, unit: 'xx' });
  assert.equal(e.status, 400); assert.equal(e.body.error.message, 'Invalid amount.');
  const g = (await P.julien.post(`${B}/gifts`, { characterId: tobin, to: mass, itemId: 'corde', qty: 1 })).body.gift;
  assert.equal((await P.julien.post(`${B}/gifts/${g.id}/cancel`)).status, 200);
  const x = await P.remy.post(`${B}/gifts/${g.id}/accept`);
  assert.equal(x.status, 409); assert.equal(x.body.error.message, 'This gift has already been answered.');
  await P.remy.patch('/api/me', { lang: 'fr' });
});
