// 3.2 (lot 8, SV8) : images allégées, logique pure (shared/images.js) : dimensions cibles (jamais agrandies,
// proportions gardées), quoi alléger, quand garder la version allégée, nom du fichier, gain affiché.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROFILS, ALLEGEABLES, SEUIL_OCTETS, dimensionsCible, aAlleger, garderAllegee, nomWebp, gainTexte } from '../../shared/images.js';

test('dimensions : plus grand côté ramené au maximum, proportions gardées, jamais agrandi', () => {
  assert.deepEqual(dimensionsCible(4000, 3000, 768), { w: 768, h: 576, reduit: true });
  assert.deepEqual(dimensionsCible(3000, 4000, 768), { w: 576, h: 768, reduit: true });
  assert.deepEqual(dimensionsCible(600, 400, 768), { w: 600, h: 400, reduit: false });
  assert.deepEqual(dimensionsCible(768, 768, 768), { w: 768, h: 768, reduit: false });
  assert.deepEqual(dimensionsCible(10000, 10, 4096), { w: 4096, h: 4, reduit: true });
  assert.deepEqual(dimensionsCible(100000, 1, 4096), { w: 4096, h: 1, reduit: true }, 'au moins 1 px');
  assert.deepEqual(dimensionsCible(0, -5, 768), { w: 1, h: 1, reduit: false }, 'valeurs absurdes bornées');
  // propriété (tirage déterministe) : jamais agrandi, plus grand côté borné, proportions gardées à l'arrondi près
  let graine = 7;
  const tirer = (n) => { graine = (graine * 48271) % 2147483647; return 1 + (graine % n); };
  for (let i = 0; i < 500; i++) {
    const w = tirer(9000), h = tirer(9000), max = 63 + tirer(4096);
    const d = dimensionsCible(w, h, max);
    assert.ok(d.w <= w && d.h <= h, 'jamais agrandi');
    assert.ok(Math.max(d.w, d.h) <= Math.max(max, 1), 'plus grand côté borné');
    if (d.reduit && Math.min(d.w, d.h) >= 20) assert.ok(Math.abs(d.w / d.h - w / h) / (w / h) < 0.06, `proportions ${w}×${h} → ${d.w}×${d.h}`);
  }
});

test('profils : portrait 768 px, carte 4096 px, qualités WebP raisonnables', () => {
  assert.equal(PROFILS.portrait.max, 768);
  assert.equal(PROFILS.carte.max, 4096);
  for (const p of Object.values(PROFILS)) assert.ok(p.qualite > 0.5 && p.qualite < 1);
  assert.throws(() => { PROFILS.portrait.max = 1; }, TypeError, 'figés');
});

test('quoi alléger : images redessinables assez grosses, pas un GIF, un SVG ni un PDF ; jamais si l’original est demandé', () => {
  const gros = SEUIL_OCTETS + 1;
  for (const type of ALLEGEABLES) assert.equal(aAlleger({ type, size: gros }), true, type);
  assert.equal(aAlleger({ type: 'IMAGE/JPEG', size: gros }), true, 'casse du type ignorée');
  for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'audio/mpeg', '']) assert.equal(aAlleger({ type, size: gros }), false, type || 'vide');
  assert.equal(aAlleger({ type: 'image/png', size: SEUIL_OCTETS }), false, 'déjà léger');
  assert.equal(aAlleger({ type: 'image/png', size: gros }, { original: true }), false, 'original demandé (carte)');
  assert.equal(aAlleger(null), false);
});

test('version allégée gardée seulement si vraiment plus légère ; nom en .webp ; gain lisible FR et EN', () => {
  assert.equal(garderAllegee(1000, 940), true);
  assert.equal(garderAllegee(1000, 960), false, 'moins de 5 % de gain : l’original part');
  assert.equal(garderAllegee(1000, 1200), false);
  assert.equal(garderAllegee(1000, 0), false);
  assert.equal(nomWebp('Portrait de Brann.JPG'), 'Portrait de Brann.webp');
  assert.equal(nomWebp('carte.region.png'), 'carte.region.webp');
  assert.equal(nomWebp(''), 'image.webp');
  assert.equal(nomWebp('../../etc/passwd'), '.._.._etc_passwd.webp', 'pas de séparateur de chemin');
  assert.equal(gainTexte(5_200_000, 1_000_000, 'fr'), '5,2 × plus léger');
  assert.equal(gainTexte(5_200_000, 1_000_000, 'en'), '5.2× lighter');
  assert.equal(gainTexte(12_000_000, 1_000_000, 'fr'), '12 × plus léger');
});
