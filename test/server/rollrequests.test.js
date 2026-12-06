// 2.3 (lot « Soirée de jeu », M1) « Demander un jet » : le MJ demande un test ou une sauvegarde, chaque joueur répond
// par un jet calculé d'après sa fiche ; DD montré ou caché, demande secrète, une réponse par personnage, clôture.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { URGENT } from '../../server/services/notifications.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, tobin, mass, gmChar;
// Tobin : Dex 18, Sagesse 12, maîtrise en Perception (niveau 1 : +2) → Perception +3 ; Mass Baf : Sagesse 10 → +0
const tobinSheet = () => R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 1 }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 }, skills: { perception: 1 } });
const massSheet = () => R.newSheet({ name: 'Mass Baf', species: 'human', classes: [{ id: 'fighter', level: 1 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 } });
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: tobinSheet(), shareGroup: 'full' })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: massSheet(), shareGroup: 'full' })).body.id;
  gmChar = (await P.gm.post(`${B}/characters`, { name: 'PNJ du MJ', sheet: massSheet() })).body.id;
});
after(async () => { await srv.close(); });

const perc = (R.derive(tobinSheet()).skills.perception.bonus);

test('le MJ seul demande ; sans soirée, « tous les présents » = les personnages actifs des joueurs ; validations', async () => {
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' } })).status, 403);
  for (const body of [
    { check: { type: 'skill', id: 'jonglerie' } }, { check: { type: 'charisme', id: 'cha' } }, { check: { type: 'save', id: 'luck' } },
    { check: { type: 'skill', id: 'perception' }, dc: 0 }, { check: { type: 'skill', id: 'perception' }, dc: 41 },
    { check: { type: 'skill', id: 'perception' }, mode: 'lucky' }, { check: { type: 'skill', id: 'perception' }, targets: [gmChar] },
    { check: { type: 'skill', id: 'perception' }, targets: [] }, { check: { type: 'skill', id: 'perception' }, targets: 'tous' },
  ]) assert.equal((await P.gm.post(`${B}/roll-requests`, body)).status, 400, JSON.stringify(body));
  const r = await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, dc: 15, showDc: true, note: 'Un bruit dans le couloir' });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.body.targets.map((t) => t.characterId).sort(), [tobin, mass].sort(), 'le personnage du MJ n’est pas visé');
  assert.equal(r.body.term.en, 'Perception');
  await P.gm.post(`${B}/roll-requests/${r.body.id}/close`);
});

test('réponse : jet calculé d’après la fiche (pas l’expression du client), public, une seule fois, à soi seulement', async () => {
  const req = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, dc: 15, showDc: true })).body;
  // vue du joueur : seulement son personnage, DD montré
  const lj = (await P.julien.get(`${B}/roll-requests`)).body.items;
  assert.equal(lj.length, 1); assert.deepEqual(lj[0].targets.map((t) => t.characterId), [tobin]); assert.equal(lj[0].dc, 15);
  assert.deepEqual((await P.guest.get(`${B}/roll-requests`)).body.items, []);
  // remy ne répond pas pour Tobin ; un personnage non visé non plus
  assert.equal((await P.remy.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [10] })).status, 403);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: mass, given: [10] })).status, 403);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, given: [10] })).status, 400, 'personnage manquant');
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: 'inconnue', characterId: tobin, given: [10] })).status, 404);
  // expression truquée et visibilité privée demandée : ignorées
  const a = await P.julien.post(`${B}/dice`, { expr: '1d20+30', label: 'Perception', visibility: 'private', requestId: req.id, characterId: tobin, given: [11] });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.result.total, 11 + perc); assert.equal(a.body.visibility, 'group'); assert.equal(a.body.result.nature, 'skill');
  assert.equal(a.body.answer.success, 11 + perc >= 15);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [19] })).status, 409, 'une seule réponse');
  // le jet est public : remy le voit dans l'historique
  assert.ok((await P.remy.get(`${B}/dice`)).body.items.some((d) => d.id === a.body.id));
  // le MJ voit la réponse ; remy répond, le MJ peut aussi lancer pour un joueur absent
  const b = await P.gm.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: mass, given: [15] });
  assert.equal(b.status, 201, b.text); assert.equal(b.body.result.total, 15); assert.equal(b.body.answer.success, true);
  const g = (await P.gm.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(g.answers.length, 2);
  assert.deepEqual(g.answers.map((x) => x.characterId).sort(), [tobin, mass].sort());
  // le joueur ne voit que sa réponse
  const mine = (await P.julien.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.deepEqual(mine.answers.map((x) => x.characterId), [tobin]);
  await P.gm.post(`${B}/roll-requests/${req.id}/close`);
});

test('demande secrète, DD caché : jets « au MJ », réussite et DD invisibles pour le joueur', async () => {
  const req = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'save', id: 'wis' }, dc: 12, secret: true, targets: [tobin] })).body;
  const pv = (await P.julien.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(pv.dc, null); assert.equal(pv.hasDc, true); assert.equal(pv.secret, true);
  assert.equal((await P.remy.get(`${B}/roll-requests`)).body.items.some((x) => x.id === req.id), false, 'remy n’est pas visé');
  const a = (await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [18] })).body;
  assert.equal(a.visibility, 'gm'); assert.equal(a.answer.success, null, 'réussite cachée au joueur');
  assert.equal((await P.remy.get(`${B}/dice`)).body.items.some((d) => d.id === a.id), false, 'jet secret');
  const tv = (await P.julien.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(tv.answers[0].success, null); assert.equal(tv.answers[0].total, a.result.total, 'son total, il le voit');
  const g = (await P.gm.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(g.answers[0].success, a.result.total >= 12);
  await P.gm.post(`${B}/roll-requests/${req.id}/close`);
});

test('avantage demandé par le MJ, états de la fiche (désavantage, échec automatique)', async () => {
  const adv = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, mode: 'adv', targets: [tobin] })).body;
  const a = (await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: adv.id, characterId: tobin, given: [4, 17] })).body.result;
  assert.equal(a.total, 17 + perc, 'le plus haut des deux dés');
  // Mass Baf empoisonné : désavantage aux tests ; avec l'avantage demandé, les deux s'annulent (un seul dé)
  const setConds = async (conds) => {
    const cur = (await P.remy.get(`${B}/characters/${mass}`)).body;
    const r = await P.remy.put(`${B}/characters/${mass}/sheet`, { sheet: { ...cur.sheet, conditions: conds }, ifVersion: cur.version });
    assert.equal(r.status, 200, r.text);
  };
  await setConds([{ id: 'poisoned' }]);
  const adv2 = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, mode: 'adv', targets: [mass] })).body;
  const b = await P.remy.post(`${B}/dice`, { expr: '1d20', requestId: adv2.id, characterId: mass, given: [9] });
  assert.equal(b.status, 201, b.text); assert.equal(b.body.result.total, 9);
  // paralysé : échec automatique des sauvegardes de Force, même avec un gros total
  await setConds([{ id: 'paralyzed' }]);
  const sv = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'save', id: 'str' }, dc: 5, showDc: true, targets: [mass] })).body;
  const c = (await P.remy.post(`${B}/dice`, { expr: '1d20', requestId: sv.id, characterId: mass, given: [20] })).body;
  assert.equal(c.answer.success, false);
  for (const id of [adv.id, adv2.id, sv.id]) await P.gm.post(`${B}/roll-requests/${id}/close`);
  await setConds([]);
});

test('clôture : plus de réponse, le joueur ne la voit plus, le MJ garde les résultats ; soirée en cours : les présents', async () => {
  const req = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'ability', id: 'dex' }, targets: [tobin, mass] })).body;
  assert.equal((await P.julien.post(`${B}/roll-requests/${req.id}/close`)).status, 403);
  assert.equal((await P.gm.post(`${B}/roll-requests/${req.id}/close`)).status, 200);
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [10] })).status, 409);
  assert.equal((await P.julien.get(`${B}/roll-requests`)).body.items.some((x) => x.id === req.id), false);
  const g = (await P.gm.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(g.open, false);
  assert.equal((await P.gm.post(`${B}/roll-requests/inconnue/close`)).status, 404);
  // soirée en cours avec remy seul présent : « tous les présents » = Mass Baf
  const s = await P.gm.post(`${B}/sessions`, { title: 'Soirée', present: [P.remy.user.id] });
  assert.equal(s.status, 201, s.text);
  const p = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'stealth' }, targets: 'present' })).body;
  assert.deepEqual(p.targets.map((t) => t.characterId), [mass]);
  await P.gm.post(`${B}/roll-requests/${p.id}/close`);
  await P.gm.post(`${B}/sessions/${s.body.id}/end`, {});
});

test('avis urgent (temps réel et push) sans entrée dans la cloche ; au plus 12 demandes ouvertes', async () => {
  assert.ok(URGENT.includes('roll_request'));
  const before = (await P.julien.get('/api/notifications')).body.items.length;
  const ids = [];
  for (let i = 0; i < 13; i++) ids.push((await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'insight' }, targets: [tobin] })).body.id);
  assert.equal((await P.julien.get('/api/notifications')).body.items.length, before, 'rien dans la cloche');
  const open = (await P.gm.get(`${B}/roll-requests`)).body.items.filter((x) => x.open);
  assert.equal(open.length, 12); assert.equal(open.some((x) => x.id === ids[0]), false, 'la plus ancienne est close');
  for (const id of ids) await P.gm.post(`${B}/roll-requests/${id}/close`);
});

test('messages en anglais pour un compte anglophone', async () => {
  assert.equal((await P.julien.patch('/api/me', { lang: 'en' })).status, 200);
  const r = await P.julien.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' } });
  assert.equal(r.status, 403); assert.equal(r.body.error.message, 'Only the GM can ask for a roll.');
  const d = await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: 'inconnue', characterId: tobin });
  assert.equal(d.body.error.message, 'Roll request not found.');
  await P.julien.patch('/api/me', { lang: 'fr' });
});

test('Chance halfeline : un 1 aux vrais dés se relance une fois, le nouveau jet remplace la réponse', async () => {
  const req = (await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, dc: 10, showDc: true, targets: [tobin] })).body;
  const a = (await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [1] })).body;
  assert.deepEqual(a.result.offers, ['luck-reroll'], 'Tobin est halfelin : relance proposée');
  assert.equal(a.answer.success, false);
  // sans le drapeau : refusé ; avec : remplacé
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [14] })).status, 409);
  const b = await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [14], luckReroll: true });
  assert.equal(b.status, 201, b.text); assert.equal(b.body.answer.success, true); assert.equal(b.body.result.offers, undefined);
  // une seule relance
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20', requestId: req.id, characterId: tobin, given: [18], luckReroll: true })).status, 409);
  const g = (await P.gm.get(`${B}/roll-requests`)).body.items.find((x) => x.id === req.id);
  assert.equal(g.answers.length, 1); assert.equal(g.answers[0].total, 14 + perc);
  await P.gm.post(`${B}/roll-requests/${req.id}/close`);
});
