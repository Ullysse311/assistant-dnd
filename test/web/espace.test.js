// Logique pure de l'équipe « Mon espace » (notes, liens, collections, rappels, liens externes, fiche)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  noteTitle, extractTags, findTrigger, replaceToken, applyLinks, paragraphs, safeUrl, hostOf, dueState, sameTitle,
  COLLECTION_TEMPLATES, fieldDefs, mainField, templateData, nextNumber, matchOption, sortItems, matchItem, fieldKey,
  pips, trackingMode, critExpr, sneakDice,
} from '../../web/src/views/_espace-logic.js';

test('notes : titre, mots-clés, paragraphes', () => {
  assert.equal(noteTitle('\n  Lionel regarde mes pieds.\nSuite'), 'Lionel regarde mes pieds.');
  assert.equal(noteTitle('Vu [[entry:abcdefghijkl|Lionel]] hier'), 'Vu Lionel hier');
  assert.equal(noteTitle('x'.repeat(100)).length, 80);
  assert.deepEqual(extractTags('Odeur #soufre et #Soufre, voir #vermeillon-2. Pas [[entry:abcdefghijkl|#lien]] ni a#b'), ['soufre', 'vermeillon-2']);
  assert.deepEqual(paragraphs('A\nB\n\n\nC\n\n  '), ['A\nB', 'C']);
});

test('liens @Nom / #lieu : déclencheur, remplacement, application', () => {
  assert.deepEqual(findTrigger('Vu @Lio', 7), { kind: '@', start: 3, end: 7, query: 'Lio' });
  assert.deepEqual(findTrigger('à #Berego', 9), { kind: '#', start: 2, end: 9, query: 'Berego' });
  assert.equal(findTrigger('mail a@b', 8), null, 'pas au milieu d’un mot');
  assert.equal(findTrigger('Vu @Lio fini', 12), null);
  const r = replaceToken('Vu @Lio ok', 3, 7, '@Lionel Windwalker ');
  assert.equal(r.text, 'Vu @Lionel Windwalker  ok');
  assert.equal(r.caret, 22);
  const out = applyLinks('Vu @Lionel Windwalker à #Beregost, #soupcon', { '@Lionel Windwalker': 'aaaaaaaaaaaa', '#Beregost': 'bbbbbbbbbbbb' });
  assert.equal(out, 'Vu [[entry:aaaaaaaaaaaa|Lionel Windwalker]] à [[entry:bbbbbbbbbbbb|Beregost]], #soupcon');
  assert.equal(applyLinks('@Lionelle', { '@Lionel': 'aaaaaaaaaaaa' }), '@Lionelle', 'mot plus long : pas de lien');
  assert.ok(sameTitle('Lionel  Windwalker', 'lionel windwalker') && sameTitle('Château-Suif', 'chateau suif') && !sameTitle('', ''));
});

test('liens externes : seulement http(s)', () => {
  assert.equal(safeUrl('example.org/x'), 'https://example.org/x');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('data:text/html,x'), '');
  assert.equal(safeUrl('http://a.b/c?d=1'), 'http://a.b/c?d=1');
  assert.equal(hostOf('https://www.example.org/p'), 'example.org');
});

test('rappels : état de l’échéance', () => {
  const now = new Date('2026-12-02T15:00:00').getTime();
  assert.equal(dueState({ due: '2026-12-01' }, now), 'late');
  assert.equal(dueState({ due: '2026-12-02' }, now), 'today');
  assert.equal(dueState({ due: '2026-12-02T10:00' }, now), 'late');
  assert.equal(dueState({ due: '2026-12-05' }, now), 'soon');
  assert.equal(dueState({ due: '2027-01-05' }, now), 'later');
  assert.equal(dueState({ due: '2026-12-01', done: true }, now), 'done');
  assert.equal(dueState({}, now), 'none');
});

test('collections : modèles, champs, registre importé de Tobin HQ, tri, filtre', () => {
  const lefty = COLLECTION_TEMPLATES.find((x) => x.id === 'lefty');
  assert.deepEqual(lefty.fields.map((f) => f.key), ['piece', 'proprietaire', 'lieu', 'etat', 'odeurNiv', 'matiere', 'taille', 'valeur', 'statut']);
  const d = templateData('lefty');
  assert.equal(d.template, 'lefty');
  assert.equal(mainField(fieldDefs({ data: d })).key, 'piece');
  // registre importé : data.fields seulement ; l'odeur en mots est suivie de son niveau 1-5
  const imported = fieldDefs({ data: { fields: ['piece', 'proprietaire', 'lieu', 'etat', 'odeur', 'matiere', 'taille', 'valeur', 'statut'] } });
  assert.deepEqual(imported.map((f) => f.key).slice(3, 6), ['etat', 'odeur', 'odeurNiv']);
  assert.equal(imported.find((f) => f.key === 'odeurNiv').type, 'rating');
  assert.equal(imported[0].main, true);
  // champs personnalisés
  const custom = fieldDefs({ data: { schema: [{ key: 'pointure', label: 'Pointure', type: 'number' }, { key: 'nom', type: 'text', main: true }] } });
  assert.equal(mainField(custom).key, 'nom');
  assert.equal(fieldKey('Pointure (EU)'), 'pointure_eu');
  assert.equal(fieldDefs({ data: {} })[0].key, 'nom');
  assert.equal(matchOption('Usée', ['usee', 'neuve'], { usee: { fr: 'Usée', en: 'Worn' } }), 'usee');
  assert.equal(matchOption('usee', ['usee']), 'usee');
  assert.equal(matchOption('inconnu', ['usee']), null);
  const items = [{ title: 'B', data: { n: 1, odeurNiv: 2 } }, { title: 'A', data: { n: 3, odeurNiv: 5 } }, { title: 'C', data: { n: 2 } }];
  assert.equal(nextNumber(items), 4);
  assert.deepEqual(sortItems(items, 'recent').map((x) => x.title), ['A', 'C', 'B']);
  assert.deepEqual(sortItems(items, 'number').map((x) => x.title), ['B', 'C', 'A']);
  assert.deepEqual(sortItems(items, 'title').map((x) => x.title), ['A', 'B', 'C']);
  assert.deepEqual(sortItems(items, 'odeurNiv', imported).map((x) => x.title), ['A', 'B', 'C']);
  assert.ok(matchItem({ title: 'Chaussure gauche', data: { lieu: 'Château-Suif' } }, 'chateau'));
  assert.ok(!matchItem({ title: 'Chaussure', data: {} }, 'botte'));
});

test('fiche : pastilles, mode de suivi, critiques, Attaque sournoise', () => {
  assert.deepEqual(pips(4, 1), [true, true, true, false]);
  assert.deepEqual(pips(0, 0), []);
  assert.equal(trackingMode({ classes: [{ id: 'rogue', level: 4 }] }), 'full');
  assert.equal(trackingMode({ classes: [] }), 'light');
  assert.equal(trackingMode({ classes: [{ id: 'rogue' }], tracking: 'light' }), 'light');
  assert.equal(critExpr('1d6+4+2d6'), '2d6+4+4d6');
  assert.equal(critExpr('d8+1'), '2d8+1');
  assert.equal(sneakDice({ classStats: { rogue: { sneakAttack: '2d6' } } }), '2d6');
  assert.equal(sneakDice({ classStats: {} }), '');
});

test('d20Mods : Chance halfeline et états de la fiche (SRD 5.2.1)', async () => {
  const { d20Mods } = await import('../../web/src/views/_espace-logic.js');
  const R = await import('../../shared/rules/index.js');
  const tobin = R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 4 }] });
  assert.equal(d20Mods(tobin, 'attack').luck, true);
  assert.deepEqual([d20Mods(tobin, 'attack').adv, d20Mods(tobin, 'attack').dis], [false, false]);
  const poisoned = { ...tobin, conditions: [{ id: 'poisoned', name: 'Poisoned (Empoisonné)' }] };
  assert.equal(d20Mods(poisoned, 'attack').dis, true);
  assert.equal(d20Mods(poisoned, 'check').dis, true);
  assert.equal(d20Mods(poisoned, 'save').dis, false, 'Empoisonné ne touche pas les sauvegardes');
  const prone = { ...tobin, conditions: [{ id: 'prone' }] };
  assert.equal(d20Mods(prone, 'attack').dis, true);
  assert.equal(d20Mods(prone, 'check').dis, false);
  // Invisible : l'avantage dépend de la cible (SRD 5.2.1 : pas si elle peut te voir) → laissé au joueur
  const inv = { ...tobin, conditions: [{ id: 'invisible' }] };
  assert.equal(d20Mods(inv, 'attack').adv, false);
  const human = R.newSheet({ name: 'Joe', species: 'human', classes: [{ id: 'sorcerer', level: 1 }] });
  assert.equal(d20Mods(human, 'death').luck, false);
});
