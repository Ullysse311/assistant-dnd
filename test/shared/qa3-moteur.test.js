// QA3 (3.1, lot 5) : défauts du moteur trouvés par les propriétés sur des fiches tirées au hasard (Forge, couche QA3),
// gardés ici comme tests ordinaires. Chaque test cite la graine qui les a trouvés (rejouable :
// node test/forge/couches/qa3-proprietes.mjs --graine=<n> --fiches=1 --sans-mutation).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { fichePrete } from '../../server/schemas/index.js';

const AT = '2026-12-08T20:00:00.000Z';
const fiche = () => R.apply(R.newSheet({ name: 'Essai' }), 'itemAdd', { name: 'Gemme', qty: 1, value: 10 }, { lang: 'fr', now: AT }).sheet;

test('itemUpdate : une valeur non finie (« 1e400 ») devient 0, et la fiche reste enregistrable (graine 20261209592)', () => {
  const s = fiche();
  const id = s.inventory.at(-1).id;
  for (const value of ['1e400', Infinity, -Infinity, 'abc']) {
    const r = R.apply(s, 'itemUpdate', { id, fields: { value } }, { lang: 'fr', now: AT });
    const it = r.sheet.inventory.find((x) => x.id === id);
    assert.equal(it.value, 0, String(value));
    assert.doesNotThrow(() => fichePrete(r.sheet, { avant: s }), 'le schéma de la fiche l’accepte');
    assert.equal(JSON.parse(JSON.stringify(r.sheet)).inventory.find((x) => x.id === id).value, 0, 'relue telle quelle');
  }
  // une valeur ordinaire, décimale ou nulle, est gardée telle quelle
  assert.equal(R.apply(s, 'itemUpdate', { id, fields: { value: '2.5' } }, { lang: 'fr', now: AT }).sheet.inventory.find((x) => x.id === id).value, 2.5);
  assert.equal(R.apply(s, 'itemUpdate', { id, fields: { value: '' } }, { lang: 'fr', now: AT }).sheet.inventory.find((x) => x.id === id).value, undefined);
});
