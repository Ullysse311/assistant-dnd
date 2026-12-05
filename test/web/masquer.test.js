// Fiches précises de la version de règles masquées par le MJ (settings.hiddenRefs) : logique du client
// (views/_masquer-logic.js, core/ruleset.js) et effet sur les « [[Nom]] » des textes (views/_peek-logic.js nameMap).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyHidden, withoutHidden, toggled, hiddenList, hiddenCount, isHiddenIn } from '../../web/src/views/_masquer-logic.js';
import { hiddenMapOf, setCampaignRuleset, hiddenRefs, isRefHidden } from '../../web/src/core/ruleset.js';
import { nameMap, resolveName, PRIORITY } from '../../web/src/views/_peek-logic.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL('srd-index.json', ROOT), 'utf8'));
const spells = JSON.parse(fs.readFileSync(new URL('srd-sorts.json', ROOT), 'utf8'));

test('hiddenMapOf : réglage lu prudemment (absent, mal formé, listes vides)', () => {
  assert.equal(hiddenMapOf(undefined).size, 0);
  assert.equal(hiddenMapOf(['fireball']).size, 0);
  const m = hiddenMapOf({ sort: ['fireball', 'shield'], monstre: [], objet: 'x' });
  assert.deepEqual([...m.keys()], ['sort']);
  assert.ok(isHiddenIn(m, 'sort', 'fireball') && !isHiddenIn(m, 'monstre', 'fireball'));
  assert.equal(hiddenCount(m), 2);
});

test('setCampaignRuleset : la campagne affichée donne les fiches masquées ; même réglage, même table', () => {
  const settings = { ruleset: 'srd52', hiddenRefs: { sort: ['fireball'] } };
  setCampaignRuleset(settings, 'c1');
  const a = hiddenRefs();
  assert.ok(isRefHidden('sort', 'fireball') && !isRefHidden('sort', 'shield'));
  setCampaignRuleset(settings, 'c1');
  assert.equal(hiddenRefs(), a, 'mémos des listes et des info-bulles conservés');
  setCampaignRuleset({ ruleset: 'srd52' }, 'c2');
  assert.equal(isRefHidden('sort', 'fireball'), false);
});

test('applyHidden : retirées pour un joueur, marquées pour le MJ ; lignes d’index en tableaux', () => {
  const m = hiddenMapOf({ sort: ['fireball'], monstre: ['goblin-warrior'] });
  const rows = [{ kind: 'sort', id: 'fireball', en: 'Fireball' }, { kind: 'sort', id: 'shield', en: 'Shield' }, { kind: 'monstre', id: 'goblin-warrior', en: 'Goblin Warrior' }, { kind: 'sort', id: 'hb-fireball', en: 'Fireball', hb: true }];
  assert.deepEqual(applyHidden(rows, m).map((r) => r.id), ['shield', 'hb-fireball'], 'une fiche maison n’est jamais touchée');
  const gm = applyHidden(rows, m, { gm: true });
  assert.equal(gm.length, 4);
  assert.deepEqual(gm.filter((r) => r.hidden).map((r) => r.id), ['fireball', 'goblin-warrior']);
  assert.equal(rows[0].hidden, undefined, 'les lignes d’origine ne changent pas');
  const arr = index.filter((r) => r[0] === 'sort').slice(0, 50);
  const target = arr[3][1];
  const m2 = hiddenMapOf({ sort: [target] });
  assert.equal(applyHidden(arr, m2).length, arr.length - 1);
  assert.equal(applyHidden(rows, new Map()), rows, 'aucune fiche masquée : la même liste');
});

test('withoutHidden : données d’un genre (tirages, boutique, sorts à ajouter), pour tout le monde', () => {
  const m = hiddenMapOf({ sort: ['fireball', 'wish'] });
  const out = withoutHidden(spells, m, 'sort');
  assert.equal(out.length, spells.length - 2);
  assert.ok(!out.some((r) => r.id === 'fireball' || r.id === 'wish'));
  assert.equal(withoutHidden(spells, m, 'objet').length, spells.length, 'le genre compte');
});

test('toggled : masquer, ré-afficher, genres vides retirés, sans doublon', () => {
  let v = toggled(undefined, 'sort', 'fireball', true);
  assert.deepEqual(v, { sort: ['fireball'] });
  v = toggled(v, 'sort', 'fireball', true);
  assert.deepEqual(v, { sort: ['fireball'] });
  v = toggled(v, 'monstre', 'goblin', true);
  assert.deepEqual(v, { sort: ['fireball'], monstre: ['goblin'] });
  v = toggled(v, 'sort', 'fireball', false);
  assert.deepEqual(v, { monstre: ['goblin'] });
  assert.deepEqual(toggled({ sort: [] }, 'sort', 'x', false), {});
});

test('hiddenList : noms tirés de l’index, rangés par genre puis par nom ; fiche inconnue signalée', () => {
  const m = hiddenMapOf({ monstre: ['goblin-warrior'], sort: ['shield', 'fireball', 'not-a-spell'] });
  const list = hiddenList(m, index, { order: PRIORITY, lang: 'fr' });
  // sorts avant monstres (ordre PRIORITY), connus avant l'inconnu rangé par id
  assert.deepEqual(list.map((x) => x.kind), ['sort', 'sort', 'sort', 'monstre']);
  const known = list.filter((x) => x.kind === 'sort' && x.known).map((x) => x.fr);
  assert.deepEqual(known, ['Bouclier', 'Boule de feu']);
  assert.equal(list[2].id, 'not-a-spell', 'fiche inconnue à la fin de son genre');
  const unknown = list.find((x) => x.id === 'not-a-spell');
  assert.equal(unknown.known, false);
  assert.equal(hiddenList(new Map(), index).length, 0);
});

test('« [[Nom]] » : une fiche masquée ne résout plus pour un joueur (table à part, mémo distinct)', () => {
  const rows = index;
  const open = nameMap(rows);
  assert.deepEqual(resolveName(open, 'Boule de feu'), { kind: 'sort', id: 'fireball', hb: false });
  const m = hiddenMapOf({ sort: ['fireball'] });
  const closed = nameMap(rows, [], [], m);
  assert.equal(resolveName(closed, 'Boule de feu'), null);
  assert.deepEqual(resolveName(closed, 'Bouclier'), { kind: 'sort', id: 'shield', hb: false });
  assert.equal(nameMap(rows, [], [], m), closed, 'même table masquée : mémo');
  assert.deepEqual(resolveName(nameMap(rows), 'Boule de feu')?.id, 'fireball', 'sans table : de nouveau résolue');
});
