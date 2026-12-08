// Logique pure de la recherche (3.1, BK7 et UX11) : pliage des accents et ligatures, distance d'édition bornée,
// termes proches (fautes de frappe), requête FTS5 sûre, passages et extraits surlignés, vérification sur le visible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plier, motsDe, tolerance, distance, proches, requeteFts, termesDe, passages, texteSimple, extrait, correspond, jetons } from '../../shared/recherche.js';

test('plier : minuscules, accents retirés, ligatures dépliées', () => {
  assert.equal(plier('Château de l’Évêque'), 'chateau de l’eveque');
  assert.equal(plier('Cœur ÆTHER Straße'), 'coeur aether strasse');
  assert.equal(plier(null), '');
  assert.deepEqual(motsDe('  Le  CHÂTEAU, le château !'), ['le', 'chateau']);
  assert.equal(motsDe('a b c d e f g h i j', 8).length, 8);
});

test('distance : insertion, effacement, remplacement, lettres échangées ; bornée', () => {
  assert.equal(distance('dragon', 'dragon'), 0);
  assert.equal(distance('dragn', 'dragon'), 1);
  assert.equal(distance('dargon', 'dragon'), 1, 'deux lettres échangées : une seule faute');
  assert.equal(distance('drakon', 'dragon'), 1);
  assert.equal(distance('dragonn', 'dragon'), 1);
  assert.equal(distance('abc', 'xyz', 2), 3, 'au-delà de la borne : borne + 1');
  assert.equal(distance('a', 'abcdef', 2), 3);
  assert.equal(tolerance('or'), 0);
  assert.equal(tolerance('drag'), 1);
  assert.equal(tolerance('dragonnier'), 2);
});

test('proches : termes de l’index à une ou deux fautes, les meilleurs puis les plus fréquents ; début de mot en cours de frappe', () => {
  const vocab = [{ term: 'dragon', doc: 10 }, { term: 'dragons', doc: 3 }, { term: 'dragonnier', doc: 1 }, { term: 'wagon', doc: 50 }, { term: 'dragee', doc: 2 }, { term: 'gardon', doc: 1 }];
  assert.deepEqual(proches('dargon', vocab).slice(0, 1), ['dragon']);
  assert.ok(proches('dragn', vocab).includes('dragon'));
  assert.ok(!proches('dragn', vocab).includes('dragonnier'), 'mot entier : pas de prolongement');
  assert.ok(proches('dragn', vocab, { prefixe: true }).includes('dragonnier'), 'en cours de frappe : « dragn… » → « dragonnier »');
  assert.ok(!proches('dragon', vocab).includes('dragon'), 'le mot lui-même : la requête le trouve déjà');
  assert.ok(!proches('dragon', vocab).includes('dragons'), 'ses prolongements aussi');
  assert.deepEqual(proches('or', vocab), [], 'moins de 4 lettres : aucune faute admise');
  assert.equal(proches('dargon', vocab, { max: 1 }).length, 1);
});

test('requeteFts : chaque mot entre guillemets (jamais d’opérateur injecté), préfixe, variantes, colonnes', () => {
  assert.equal(requeteFts(['dragn']), '"dragn"*');
  assert.equal(requeteFts(['dragn', 'or'], { variantes: new Map([['dragn', ['dragon']]]) }), '("dragn"* OR "dragon") AND "or"*');
  assert.equal(requeteFts(['a', 'b'], { tous: false }), '"a"* OR "b"*');
  assert.equal(requeteFts(['x"y']), '"x""y"*');
  assert.equal(requeteFts(['d'], { colonnes: ['title'] }), '{title} : ("d"*)');
  assert.equal(requeteFts([]), '""');
});

test('passages et extrait : positions dans le texte d’origine (accents gardés), « … » aux coupures', () => {
  const t = termesDe(['chateau'], ['eveque']);
  assert.deepEqual(passages('Le Château de l’Évêque', t), [[3, 10], [16, 22]]);
  const long = `${'Rien à signaler. '.repeat(20)}Un basilic dort ici. ${'Encore rien. '.repeat(20)}`;
  const ex = extrait(long, termesDe(['basilic']));
  assert.ok(ex.texte.startsWith('… ') && ex.texte.endsWith(' …'));
  assert.equal(ex.texte.slice(...ex.hl[0]), 'basilic');
  const court = extrait('Un dragon.', termesDe(['drag']));
  assert.equal(court.texte, 'Un dragon.');
  assert.deepEqual(court.hl, [[3, 9]]);
  assert.deepEqual(extrait('Sans rien', termesDe(['zzz'])).hl, []);
});

test('texteSimple : Markdown retiré, liens vers une entrée réduits à leur libellé', () => {
  assert.equal(texteSimple('# Titre\n**Gras** et [[entry:abcdefghijkl|Mordrakhan]] et [lien](http://x) `code`'), 'Titre Gras et Mordrakhan et lien code');
  assert.equal(texteSimple('voir [[entry:abcdefghijkl]]'), 'voir …', 'pas de libellé : rien du titre lié (droits)');
});

test('correspond : chaque mot (ou l’un) commence un mot du texte visible, ou est une variante permise', () => {
  assert.ok(correspond(['Le dragon rouge'], ['drag', 'rou']));
  assert.ok(!correspond(['Le dragon rouge'], ['drag', 'bleu']));
  assert.ok(correspond(['Le dragon rouge'], ['drag', 'bleu'], new Map(), false));
  assert.ok(!correspond(['Le dragon'], ['dragn']));
  assert.ok(correspond(['Le dragon'], ['dragn'], new Map([['dragn', ['dragon']]])));
  assert.ok(!correspond(['Le dragonnier'], ['dragn'], new Map([['dragn', ['dragon']]])), 'variante : terme exact, pas un préfixe');
  assert.ok(!correspond(['texte'], []));
  assert.deepEqual([...jetons('Cœur-de-Lion, 3 fois')], ['coeur', 'de', 'lion', '3', 'fois']);
});
