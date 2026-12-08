// 3.1 (lot 6, VP12) lumière du monde côté client : teinte des fonds à clarté égale, calque fixe de la météo
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valeursTeintees, styleFixe, economieEnergie, TOKENS } from '../../web/src/core/lumiere-logique.js';
import { TEINTES, EFFETS } from '../../shared/lumiere.js';

const theme = { '--bg': 'oklch(.97 .01 90)', '--surface': 'oklch(.99 .005 90)', '--surface2': 'oklch(.95 .01 90)', '--texture': 'url(x), linear-gradient(red, red)',
  '--n-bg': 'oklch(.2 .01 60)', '--n-surface': 'oklch(.25 .01 60)', '--n-surface2': 'oklch(.23 .01 60)', '--n-texture': 'linear-gradient(blue, blue)' };
const get = (n) => theme[n] || '';

test('midi : aucune teinte ; les autres moments mêlent la teinte à clarté égale (même couleur, même clarté l)', () => {
  assert.equal(valeursTeintees(get, TEINTES.midday, false), null);
  const v = valeursTeintees(get, TEINTES.night, false);
  for (const k of TOKENS) {
    assert.match(v[`--${k}`], /^color-mix\(in oklab, oklch\([^)]*\) 78%, oklch\(from oklch\([^)]*\) l 0\.06 265\)\)$/, k);
    assert.ok(v[`--${k}`].includes(theme[`--${k}`]));
  }
  assert.ok(v['--texture'].endsWith(theme['--texture']) && v['--texture'].includes('/ 22%'));
});

test('ambiance de nuit : la teinte se pose sur les jetons de nuit', () => {
  const v = valeursTeintees(get, TEINTES.dusk, true);
  assert.ok(v['--bg'].includes(theme['--n-bg']) && !v['--bg'].includes(theme['--bg']));
  assert.ok(v['--texture'].endsWith(theme['--n-texture']));
});

test('calque fixe de la météo : couleur et opacité données (jamais plus), sans valeur illisible', () => {
  for (const genre of EFFETS) {
    for (const force of [0, 0.35, 0.6, 0.9, 5]) {
      const css = styleFixe({ genre, force, vent: 0.6 }, [72, 92, 124], 0.12);
      assert.ok(!/NaN|undefined/.test(css), css);
      const alphas = [...css.matchAll(/rgb\(72 92 124 \/ ([\d.]+)\)/g)].map((m) => Number(m[1]));
      assert.ok(alphas.length && alphas.every((a) => a > 0 && a <= 0.12), `${genre} ${force} : ${alphas}`);
    }
  }
  assert.ok(!/NaN/.test(styleFixe({ genre: 'pluie', force: 0.6 }, [300, -4, 'x'], 3)));
});

test('économie d’énergie : batterie à 20 % ou moins et pas en charge ; en charge, pleine, ou API absente : non', () => {
  assert.equal(economieEnergie({ charging: false, level: 0.15 }), true);
  assert.equal(economieEnergie({ charging: false, level: 0.2 }), true);
  assert.equal(economieEnergie({ charging: false, level: 0.21 }), false);
  assert.equal(economieEnergie({ charging: true, level: 0.05 }), false);
  assert.equal(economieEnergie({ level: 0.05 }), false, 'état de charge inconnu : rien n’est coupé');
  assert.equal(economieEnergie(null), false);
  assert.equal(economieEnergie(undefined), false);
});
