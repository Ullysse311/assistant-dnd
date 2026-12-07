// 2.9 (M12) : logique pure des suivants et mercenaires (shared/followers.js) et part des suivants au partage du butin
// (shared/loot.js split) ; valeurs vérifiées contre les données de règles du dépôt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FOLLOWER_ROLES, ROLE_DEFAULTS, TORCH, MORALE, MORALE_EVENTS, followerRules, cleanFollowerRules, wagePresets, wageFor, defaultRef, carryOf,
  followerCarry, cleanShare, cleanPayer, normalizeFollower, contractCp, paidCp, pendingCp, owedCp, splitAmong, coinsFor, settleLine,
  moraleBand, moraleAfter, moraleTest, moraleTestSuggested, canFight, followerName, followerHpState,
} from '../../shared/followers.js';
import { split } from '../../shared/loot.js';
import { LIGHT_PRESETS } from '../../shared/vision.js';
import { tokenFromCombatant, normalizeToken, projectBoard } from '../../shared/board.js';

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${p}`, import.meta.url), 'utf8'));
const items = (j) => (Array.isArray(j) ? j : j.items || Object.values(j));
const monsters = (p) => new Set(items(read(p)).map((x) => x.id));

test('réglages : le moral (règle maison) est éteint par défaut, seul true l’allume', () => {
  assert.deepEqual(followerRules({}), { morale: false, start: MORALE.start });
  assert.equal(followerRules({ followers: { morale: 'oui' } }).morale, false);
  assert.deepEqual(followerRules({ followers: { morale: true, start: 40 } }), { morale: true, start: MORALE.max });
  assert.deepEqual(cleanFollowerRules(null), { morale: false, start: MORALE.start });
  assert.equal(cleanFollowerRules('x'), null);
  assert.equal(cleanFollowerRules([]), null);
});

test('salaires : ceux des règles de la version (table « Hirelings » du SRD 5.2.1, « Services » des versions de 2014), réglables par le MJ', () => {
  // versions de 2014 : table « Services » de leurs données ; SRD 5.2.1 : table « Hirelings » (p. 102), vérifiée contre le
  // PDF dans srd-pdf.test.js (revue 2.10 : ce n'est pas une valeur maison)
  for (const rs of ['srd51', 'a5e', 'bfrd']) {
    const services = items(read(`rulesets/${rs}/srd-regles.json`)).find((x) => x.id === 'r-expenses-services').d;
    assert.match(services, /Skilled\s*\|\s*2 gp per day/i, rs);
    assert.match(services, /Untrained\s*\|\s*2 sp per day/i, rs);
    assert.deepEqual(wagePresets({ ruleset: rs }), { skilled: 200, untrained: 20, src: 'rules' }, rs);
  }
  assert.deepEqual(wagePresets({}), { skilled: 200, untrained: 20, src: 'rules' });
  assert.deepEqual(wagePresets({ downtime: { skilledCp: 300 } }), { skilled: 300, untrained: 20, src: 'gm' });
  assert.deepEqual(wageFor('porter', {}), { cp: 20, kind: 'untrained', src: 'rules' });
  assert.deepEqual(wageFor('guard', {}), { cp: 200, kind: 'skilled', src: 'rules' });
  // un contrat signé avant la revue 2.10 garde sa source « maison »
  assert.equal(normalizeFollower({ role: 'guard', wage: { cp: 200, kind: 'skilled', src: 'house' } }, {}).wage.src, 'house');
});

test('blocs proposés par rôle : présents dans chaque version de règles du dépôt', () => {
  for (const p of ['srd-monstres.json', 'rulesets/srd51/srd-monstres.json', 'rulesets/a5e/srd-monstres.json', 'rulesets/bfrd/srd-monstres.json']) {
    const known = monsters(p);
    for (const role of FOLLOWER_ROLES) if (ROLE_DEFAULTS[role].refs.length) assert.ok(defaultRef(role, known), `${p} : ${role}`);
  }
  assert.equal(defaultRef('merc', ['tough', 'guard']), 'tough', 'le premier de la liste présent');
  assert.equal(defaultRef('other', ['commoner']), null);
});

test('capacité de charge (SRD 5.2.1 « Carrying Capacity ») : Force × 15 lb, selon la taille', () => {
  const g = items(read('srd-regles.json')).find((x) => x.id === 'g-carrying-capacity');
  assert.ok(g, 'glossaire présent');
  assert.match(g.d, /Strength/);
  const commoner = items(read('srd-monstres.json')).find((x) => x.id === 'commoner');
  assert.equal(carryOf(commoner), 150, 'Roturier : Force 10, « Medium or Small »');
  assert.equal(carryOf({ ab: [18, 10, 10, 10, 10, 10], sz: 'Large' }), 540);
  assert.equal(carryOf({ ab: [8, 10, 10, 10, 10, 10], sz: 'Tiny' }), 60);
  assert.equal(followerCarry({ role: 'porter', cr: { stats: commoner } }), 150);
  assert.equal(followerCarry({ role: 'guard', cr: { stats: commoner } }), 0, 'seul un porteur compte, sauf réglage du MJ');
  assert.equal(followerCarry({ role: 'guard', carry: 80, cr: { stats: commoner } }), 80);
  assert.equal(ROLE_DEFAULTS.torch.light, 'torch');
  assert.deepEqual([LIGHT_PRESETS.torch.bright, LIGHT_PRESETS.torch.dim], [TORCH.bright, TORCH.dim], 'torche du plateau : 20 ft + 20 ft');
});

test('normalizeFollower : forme bornée, valeurs par défaut, payeur et part vérifiés', () => {
  const f = normalizeFollower({ role: 'guard', cr: { stats: { n: 'Guard', ac: 16, hp: 11, ab: [13, 12, 12, 10, 11, 10] } }, days: 999, share: { kind: 'parts', parts: 9 }, payer: { kind: 'char', charId: 'bad id!' }, ctrl: 'u1', show: 'nope' });
  assert.equal(f.role, 'guard');
  assert.equal(f.cr.hp.max, 11);
  assert.equal(f.cr.ac, 16);
  assert.equal(f.days, 365);
  assert.deepEqual(f.share, { kind: 'parts', parts: 2 });
  assert.deepEqual(f.payer, { kind: 'party' });
  assert.equal(f.show, 'full');
  assert.equal(f.status, 'hired');
  assert.equal(f.morale, undefined, 'moral éteint : pas de jauge');
  assert.deepEqual(f.wage, { cp: 200, kind: 'skilled', src: 'rules' });
  const g = normalizeFollower({ role: 'x', dues: [{ id: 'd1', cp: 5 }, { id: 'd2', cp: 5, charId: 'c1', userId: 'u1' }] }, { followers: { morale: true } });
  assert.equal(g.role, 'other');
  assert.equal(g.dues.length, 1, 'une demande sans payeur est écartée');
  assert.equal(g.morale.value, MORALE.start);
  assert.deepEqual(cleanShare({ kind: 'fixed', cp: 0 }), { kind: 'none' });
  assert.deepEqual(cleanPayer({ kind: 'guild' }), { kind: 'guild' });
});

test('coûts : contrat, payé, en attente, reste dû ; répartition entre inscrits ; pièces pour le moteur', () => {
  const f = { wage: { cp: 200 }, days: 3, dues: [{ status: 'paid', cp: 200 }, { status: 'pending', cp: 100 }, { status: 'refused', cp: 50 }] };
  assert.equal(contractCp(f), 600);
  assert.equal(paidCp(f), 200);
  assert.equal(pendingCp(f), 100);
  assert.equal(owedCp(f), 300);
  assert.equal(owedCp(f, 1), 0, 'jamais négatif');
  assert.deepEqual(splitAmong(100, [{ charId: 'a', userId: 'u1' }, { charId: 'b', userId: 'u2' }, { charId: 'c' }]), [{ charId: 'a', userId: 'u1', cp: 34 }, { charId: 'b', userId: 'u2', cp: 33 }, { charId: 'c', userId: null, cp: 33 }]);
  assert.deepEqual(splitAmong(1, [{ charId: 'a' }, { charId: 'b' }]), [{ charId: 'a', userId: null, cp: 1 }], 'pas de ligne à 0');
  assert.deepEqual(splitAmong(0, [{ charId: 'a' }]), []);
  assert.deepEqual(coinsFor(600), { amount: 6, unit: 'gp' });
  assert.deepEqual(coinsFor(20), { amount: 2, unit: 'sp' });
  assert.deepEqual(coinsFor(33), { amount: 33, unit: 'cp' });
  assert.deepEqual(settleLine('x', { ...f, share: { kind: 'fixed', cp: 500 } }, { days: 2 }), { id: 'x', days: 2, wageCp: 100, share: { kind: 'fixed', cp: 500 } });
});

test('moral (règle maison) : bornes, bandes, test 2d6 proposé, jamais appliqué tout seul', () => {
  assert.equal(moraleAfter(7, -10), MORALE.min);
  assert.equal(moraleAfter(11, 5), MORALE.max);
  assert.equal(moraleBand(10), 'steady');
  assert.equal(moraleBand(6), 'shaky');
  assert.equal(moraleBand(3), 'breaking');
  const seq = [3, 4];
  const r = moraleTest(7, () => seq.shift());
  assert.deepEqual(r, { dice: [3, 4], roll: 7, value: 7, ok: true });
  assert.equal(moraleTest(6, () => 6).ok, false);
  assert.equal(moraleTestSuggested({ value: 7, hints: [{ k: 'hurt' }] }), true);
  assert.equal(moraleTestSuggested({ value: 7, hints: [{ k: 'share' }] }), false);
  assert.equal(moraleTestSuggested({ value: 3, hints: [] }), true);
  assert.ok(MORALE_EVENTS.unpaid < 0 && MORALE_EVENTS.victory > 0);
});

test('lecture : combat possible, nom, santé', () => {
  const f = normalizeFollower({ role: 'torch', cr: { stats: { n: 'Commoner', fr: 'Roturier', hp: 4 } } });
  assert.equal(canFight(f), true);
  assert.equal(followerName('', f, 'fr'), 'Roturier');
  assert.equal(followerName('', f, 'en'), 'Commoner');
  assert.equal(followerName('Pip', f, 'en'), 'Pip');
  f.cr.hp.current = 0;
  assert.equal(followerHpState(f), 'down');
  assert.equal(canFight(f), false);
  assert.equal(canFight({ ...f, status: 'ended' }), false);
});

test('partage du butin : la part des suivants passe après la dîme, sans léser personne', () => {
  const loot = { coins: { gp: 100 } };
  assert.deepEqual(split(loot, ['a', 'b']), { totalCp: 10000, titheCp: 1000, shareCp: 4500, leftoverCp: 0, shares: [{ id: 'a', cp: 4500 }, { id: 'b', cp: 4500 }] }, 'sans suivant : inchangé');
  const s = split({ ...loot, followers: [{ id: 'f1', name: 'Pip', kind: 'parts', parts: 0.5 }, { id: 'f2', name: 'Bran', kind: 'fixed', cp: 1000 }] }, ['a', 'b']);
  assert.equal(s.titheCp, 1000);
  assert.deepEqual(s.followers, [{ id: 'f2', name: 'Bran', cp: 1000 }, { id: 'f1', name: 'Pip', cp: 1600 }]);
  assert.equal(s.shareCp, 3200);
  assert.equal(s.titheCp + s.shareCp * 2 + 1000 + 1600, 10000, 'tout le butin est réparti');
  const big = split({ coins: { gp: 1 }, followers: [{ id: 'f', kind: 'fixed', cp: 5000 }] }, ['a'], { tithe: 0 });
  assert.equal(big.followers[0].cp, 100, 'une somme fixe ne dépasse jamais ce qui reste');
  assert.equal(big.shareCp, 0);
});

test('plateau : le jeton d’un suivant (clé fl) suit son contrôleur et reste vu du groupe comme les personnages', () => {
  const t = tokenFromCombatant({ id: 'c1', kind: 'ally', name: 'Bran', follower: { id: 'f1' }, ownerId: 'u1' }, { id: 't1', x: 1, y: 1 });
  assert.deepEqual([t.k, t.fl, t.ctrl], ['npc', 'f1', 'u1']);
  assert.deepEqual(normalizeToken({ ...t }).fl, 'f1');
  const gm = tokenFromCombatant({ id: 'c2', kind: 'ally', name: 'Pip', follower: { id: 'f2' } }, { id: 't2', x: 1, y: 1 });
  assert.equal(gm.ctrl, undefined, 'gardé par le MJ');
  const fogged = { fog: { on: true, rev: '' }, grid: { cols: 4, rows: 4, size: 50, w: 200, h: 200 } };
  const b = projectBoard({ tokens: [t, { id: 't3', k: 'monster', name: 'Orc', x: 1, y: 1, size: 'M' }], templates: [] }, { full: false, mapData: fogged });
  assert.deepEqual(b.tokens.map((x) => x.id), ['t1'], 'sous le brouillard : le suivant reste, pas le monstre');
});
