// 4.0 (chantier cartes-v4) : encres des cartes : chaque apparence a une encre de jour et une de nuit, complètes, aux
// styles connus, et lisibles (contrastes du trait sur le papier et le sol, des étiquettes sur leur halo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENCRES, APPARENCES_ENCRE, MODES_ENCRE, STYLES, encreDe, lireEncre, contraste, varsEncre, VARS_ENCRE, toutesEncres } from '../../shared/encres.js';

const cles = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? cles(v, `${p}${k}.`) : [`${p}${k}`])).sort();

test('encres : les cinq apparences de la vague 1, jour et nuit, toutes complètes (mêmes clés que topo/jour)', () => {
  assert.deepEqual(APPARENCES_ENCRE, ['topo', 'taille-douce', 'enseigne', 'carnet', 'codex']);
  const modele = cles(ENCRES.topo.jour);
  for (const a of APPARENCES_ENCRE) for (const m of MODES_ENCRE) {
    const e = ENCRES[a][m];
    assert.deepEqual(cles(e), modele, `${a}/${m} : clés`);
    assert.equal(e.id, a); assert.equal(e.mode, m); assert.equal(e.cle, `${a}-${m}`);
    for (const k of modele) { const v = k.split('.').reduce((o, x) => o[x], e); assert.ok(v !== '' && v !== undefined && v !== null, `${a}/${m} : ${k}`); }
    assert.ok(STYLES.grain.includes(e.papier.grain), `${a}/${m} grain`);
    assert.ok(STYLES.hachures.includes(e.hachures.style), `${a}/${m} hachures`);
    assert.ok(STYLES.relief.includes(e.relief), `${a}/${m} relief`);
    assert.ok(STYLES.brouillard.includes(e.brouillard.style), `${a}/${m} brouillard`);
    assert.ok(STYLES.cartouche.includes(e.cartouche.style), `${a}/${m} cartouche`);
    for (const k of ['rose', 'arbre', 'montagne', 'route']) assert.ok(STYLES[k].includes(e[k]), `${a}/${m} ${k}`);
    assert.ok(e.trait.mur >= 0.12 && e.trait.mur <= 0.25, `${a}/${m} : mur entre 0,12 et 0,25 case`);
  }
  assert.ok(Object.isFrozen(ENCRES.topo.jour.papier), 'encres figées');
});

test('encres : contrastes (trait ≥ 4,5:1 sur le sol, ≥ 3:1 sur le papier ; étiquettes ≥ 7:1 sur le halo ; symboles ≥ 3:1)', () => {
  for (const { apparence: a, mode: m, encre: e } of toutesEncres()) {
    const at = (x, y, min, quoi) => assert.ok(contraste(x, y) >= min, `${a}/${m} ${quoi} : ${contraste(x, y).toFixed(2)} < ${min}`);
    at(e.trait.couleur, e.sols.salle, 4.5, 'trait/sol');
    at(e.trait.couleur, e.sols.couloir, 4.5, 'trait/couloir');
    at(e.trait.couleur, e.papier.fond, 3, 'trait/papier');
    at(e.etiquettes.couleur, e.etiquettes.halo, 7, 'étiquette/halo');
    at(e.etiquettes.eau, e.etiquettes.halo, 4.5, 'eau/halo');
    at(e.etiquettes.numero, e.etiquettes.numeroFond, 4.5, 'numéro de salle');
    at(e.cartouche.trait, e.cartouche.fond, 7, 'cartouche');
    at(e.brouillard.texte, e.brouillard.couleur, 4.5, 'texte du brouillard');
    for (const k of ['porte', 'verrou', 'secret', 'couleur', 'mj']) at(e.symboles[k], e.symboles.fond, 3, `symbole ${k}`);
    at(e.biomes.riviere, e.biomes.p, 3, 'rivière/plaine');
    at(e.biomes.route, e.biomes.p, 3, 'route/plaine');
    at(e.biomes.montagne, e.biomes.m, 3, 'montagne');
  }
});

test('encres : la nuit est une encre pensée pour la nuit (papier sombre, trait clair), jamais une inversion du jour', () => {
  for (const a of APPARENCES_ENCRE) {
    const j = ENCRES[a].jour, n = ENCRES[a].nuit;
    assert.ok(contraste(n.papier.fond, '#000000') < 2, `${a} : papier de nuit sombre`);
    assert.ok(contraste(n.trait.couleur, '#FFFFFF') < 1.6, `${a} : trait de nuit clair`);
    const inverse = (h) => '#' + h.slice(1).match(/../g).map((x) => (255 - parseInt(x, 16)).toString(16).padStart(2, '0')).join('').toUpperCase();
    assert.notEqual(n.papier.fond.toUpperCase(), inverse(j.papier.fond), `${a} : pas une inversion`);
    assert.notDeepEqual(n.biomes, j.biomes, `${a} : biomes propres à la nuit`);
  }
});

test('encres : encre inconnue → topo, mode inconnu → jour ; sélecteur provisoire lisible ; variables CSS complètes', () => {
  assert.equal(encreDe('barovie', 'nuit').cle, 'topo-nuit');
  assert.equal(encreDe('inconnue').cle, 'topo-jour');
  assert.equal(encreDe('carnet', 'midi').cle, 'carnet-jour');
  assert.deepEqual(lireEncre('carnet:nuit'), { apparence: 'carnet', mode: 'nuit' });
  assert.deepEqual(lireEncre('taille-douce-nuit'), { apparence: 'taille-douce', mode: 'nuit' });
  assert.deepEqual(lireEncre('taille-douce'), { apparence: 'taille-douce', mode: null });
  assert.equal(lireEncre('<script>'), null);
  assert.equal(lireEncre(''), null);
  for (const { encre: e } of toutesEncres()) {
    const v = varsEncre(e);
    for (const k of VARS_ENCRE) assert.match(v, new RegExp(`--ct-${k}:#[0-9A-F]{6}(;|$)`, 'i'), `${e.cle} : --ct-${k}`);
    assert.match(v, /--ct-font:/); assert.doesNotMatch(v, /"/, 'pas de guillemet double (attribut style)');
  }
});
