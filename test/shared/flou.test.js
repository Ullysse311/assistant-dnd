// Empreinte de flou des images (3.0, VP11) : format, grille selon les proportions, moyenne des cases, SVG de remplacement
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireFlou, grilleDe, empreinteDePixels, svgFlou, moyenneDe, FLOU_MAX } from '../../shared/flou.js';

/** Pixels RGBA d'une image largeur × hauteur peinte par fn(x, y) → [r, g, b, a]. */
function image(w, h, fn) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 4);
  return d;
}

test('lireFlou : format strict (colonnes, lignes, couleurs en minuscules, nombre exact), sinon null', () => {
  assert.deepEqual(lireFlou('21ff00000000ff'), { cols: 2, rows: 1, couleurs: ['ff0000', '0000ff'], moyenne: '800080' });
  assert.equal(lireFlou('11abcdef').moyenne, 'abcdef', 'une seule case : la couleur moyenne (repli)');
  for (const mauvais of ['', '21ff0000', '21ff00000000ff00', '51' + 'ff0000'.repeat(5), '21FF00000000FF', '21ff0000<svg>', null, 42, 'x'.repeat(FLOU_MAX + 1)]) {
    assert.equal(lireFlou(mauvais), null, String(mauvais));
  }
  assert.equal(moyenneDe(['000000', 'ffffff']), '808080');
});

test('grilleDe : paysage 4 × 3, portrait 3 × 4, presque carré 3 × 3', () => {
  assert.deepEqual(grilleDe(1600, 900), { cols: 4, rows: 3 });
  assert.deepEqual(grilleDe(600, 900), { cols: 3, rows: 4 });
  assert.deepEqual(grilleDe(1000, 1050), { cols: 3, rows: 3 });
  assert.deepEqual(grilleDe(10, 0), { cols: 4, rows: 3 }, 'hauteur nulle : pas de division par zéro');
});

test('empreinteDePixels : moyenne de chaque case, transparence mêlée à un gris neutre', () => {
  // moitié gauche rouge, moitié droite bleue : 2 × 1 cases
  const d = image(16, 8, (x) => (x < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  assert.equal(empreinteDePixels(d, 16, 8, 2, 1), '21ff00000000ff');
  // dégradé vertical noir → blanc en 1 × 2 : haut sombre, bas clair
  const g = image(4, 8, (x, y) => [y * 32, y * 32, y * 32, 255]);
  const f = lireFlou(empreinteDePixels(g, 4, 8, 1, 2));
  assert.ok(f && parseInt(f.couleurs[0].slice(0, 2), 16) < parseInt(f.couleurs[1].slice(0, 2), 16));
  // entièrement transparent : gris neutre
  assert.equal(empreinteDePixels(image(8, 8, () => [255, 0, 0, 0]), 8, 8, 1, 1), '11808080');
  // image plus petite que la grille : chaque case a au moins un pixel
  assert.ok(lireFlou(empreinteDePixels(image(2, 2, () => [10, 20, 30, 255]), 2, 2, 4, 3)));
  assert.equal(empreinteDePixels(null, 1, 1, 1, 1), null);
  assert.equal(empreinteDePixels(d, 16, 8, 5, 1), null, 'plus de 4 colonnes refusé');
});

test('svgFlou : fond moyen, cases floutées, seulement des couleurs validées ; transparent sans empreinte', () => {
  const s = svgFlou('21ff00000000ff');
  assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 2 1" preserveAspectRatio="none">/);
  assert.match(s, /<rect width="2" height="1" fill="#800080"\/>/);
  assert.match(s, /feGaussianBlur/);
  assert.ok(s.includes('fill="#ff0000"') && s.includes('x="1" y="0" width="1" height="1" fill="#0000ff"'));
  for (const rien of [null, '', '21<script>', 'zz']) {
    const t = svgFlou(rien);
    assert.ok(!/fill=|script/.test(t) && t.startsWith('<svg'), t);
  }
});
