// md() : rendu sûr et en temps linéaire (texte piégé)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { md } from '../../web/src/core/util.js';

test('md : gras, italique, code, liens sûrs', () => {
  assert.equal(md('**gras** et *ital* et _aussi_ et `code`'), '<p><strong>gras</strong> et <em>ital</em> et <em>aussi</em> et <code>code</code></p>');
  assert.ok(!md('[x](javascript:alert(1))').includes('href'), 'pas de lien javascript:');
  assert.ok(!md('<img src=x onerror=alert(1)>').includes('<img'), 'HTML échappé');
});
test('md : pas de blocage sur une ligne piégée', () => {
  for (const bad of [' *a'.repeat(66000), ' _a'.repeat(66000), '**'.repeat(100000), '`'.repeat(150000)]) {
    const t0 = Date.now();
    md(bad);
    assert.ok(Date.now() - t0 < 500, `trop lent : ${Date.now() - t0} ms`);
  }
});
test('md : crochets en masse sans blocage', () => {
  for (const bad of ['['.repeat(8000) + '](http://a', '[[entry:abcd|'.repeat(600)]) { const t0 = Date.now(); md(bad); assert.ok(Date.now() - t0 < 500); }
  assert.ok(md('[lien](https://exemple.fr)').includes('href="https://exemple.fr"'));
});
