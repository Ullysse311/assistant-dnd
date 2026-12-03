// Extraits de la base commune (QA B-05) : libellé des liens, Markdown retiré, ponctuation gardée
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excerptOf, plainText } from '../../shared/excerpt.js';

test('liens [[entry:ID|Nom]] → « Nom », parenthèses et ponctuation gardées', () => {
  assert.equal(excerptOf('Attacked [[entry:T3pdsixsTnfg|Ben Tanner’s search party]] near the mill (session 4).'), 'Attacked Ben Tanner’s search party near the mill (session 4).');
  assert.equal(excerptOf('Travaille pour [[Lionel Windwalker]].'), 'Travaille pour Lionel Windwalker.');
  // lien sans libellé : titre résolu par le serveur (si lisible), sinon le lien disparaît proprement
  assert.equal(excerptOf('Je n’ai pas confiance en [[entry:uiQmEDrkrKji]]. Il regarde mes pieds.', 220, { resolve: () => 'Lionel' }), 'Je n’ai pas confiance en Lionel. Il regarde mes pieds.');
  assert.equal(excerptOf('Je n’ai pas confiance en [[entry:uiQmEDrkrKji]]. Il regarde mes pieds.'), 'Je n’ai pas confiance en. Il regarde mes pieds.');
  // ancien extrait déjà abîmé par la 1.x (crochets retirés) : réparé
  assert.equal(plainText('Attacked entry:T3pdsixsTnfg|Ben Tanner’s search party'), 'Attacked Ben Tanner’s search party');
});

test('Markdown retiré sans casser le texte ; HTML laissé en texte (échappé à l’affichage)', () => {
  assert.equal(plainText('# Titre\n> cité **gras** et _italique_ ~~barré~~, snake_case et `code`\n- puce\n1. un'), 'Titre cité gras et italique barré, snake_case et code puce un');
  assert.equal(plainText('Voir [le guide](https://exemple.fr/x) ![carte](/a.png)'), 'Voir le guide carte');
  assert.equal(plainText('<script>alert(1)</script> : ok ; fin !'), '<script>alert(1)</script> : ok ; fin !');
  assert.equal(plainText(null), '');
});

test('longueur : coupé à un mot avec « … »', () => {
  const s = excerptOf('mot '.repeat(100), 40);
  assert.ok(s.length <= 40 && s.endsWith('…') && !s.includes(' …'), s);
  assert.equal(excerptOf('court', 40), 'court');
});
