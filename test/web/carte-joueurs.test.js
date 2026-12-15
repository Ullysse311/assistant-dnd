// 4.3 (cartographes) : écran « Carte des joueurs », côté client sans navigateur : logique pure
// (views/_carte-joueurs-logic.js), écran chargé à la demande hors du menu, textes FR/EN, feuille de style propre à
// l'écran (chaque règle vise une classe cj-, la feuille part avec lui), scène partagée avec la carte du MJ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initiales, pts100, milieu, cartesJoueurs, longueurPx, traceProche, centreRelatif, inverse } from '../../web/src/views/_carte-joueurs-logic.js';
import textes from '../../web/src/i18n/parts/cartographes.js';
import { simplifierTrace } from '../../shared/calque.js';

const lire = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('signature, points et milieu d’un tracé', () => {
  assert.equal(initiales('Rémy Duval'), 'RD');
  assert.equal(initiales('  julien '), 'J');
  assert.equal(initiales(''), '?');
  assert.equal(initiales(null), '?');
  assert.equal(pts100([[0, 0.5], [0.12345, 1]]), '0.00,50.00 12.35,100.00');
  assert.deepEqual(milieu({ pts: [[0, 0], [0.5, 0.5], [1, 1]] }), [0.5, 0.5]);
});

test('cartes où l’on trace : celles de la table et les cartes des joueurs, jamais une carte privée ou gardée', () => {
  const maps = [
    { id: 'a', visibility: 'group', data: {} }, { id: 'b', visibility: 'gm', data: {} }, { id: 'c', visibility: 'private', data: { joueurs: true } },
    { id: 'd', visibility: 'private', data: {} }, { id: 'e', visibility: 'custom', data: {} },
  ];
  assert.deepEqual(cartesJoueurs(maps).map((m) => m.id), ['a', 'c', 'e']);
  assert.deepEqual(cartesJoueurs(maps, 'd').map((m) => m.id), ['a', 'c', 'd', 'e'], 'l’adresse choisit aussi la carte');
  assert.deepEqual(cartesJoueurs(null), []);
});

test('tracé touché du doigt : le plus proche, à 24 px près à l’écran', () => {
  const items = [
    { id: 'p1', k: 'p', x: 0.5, y: 0.5 },
    { id: 't1', k: 't', pts: [[0, 0.5], [1, 0.5]] },
    { id: 't2', k: 't', pts: [[0, 0.56], [1, 0.56]] },
  ];
  // calque de 400 × 300 px : 0.5 → 150 px, 0.56 → 168 px
  assert.equal(traceProche(items, { x: 0.5, y: 0.51 }, 400, 300)?.id, 't1');
  assert.equal(traceProche(items, { x: 0.5, y: 0.55 }, 400, 300)?.id, 't2');
  assert.equal(traceProche(items, { x: 0.5, y: 0.2 }, 400, 300), null, 'trop loin');
  assert.equal(traceProche(items, { x: 0.5, y: 0.5 }, 0, 0), null, 'calque pas encore mesuré');
  // zoomé (calque plus grand à l'écran) : la tolérance reste de 24 px
  assert.equal(traceProche(items, { x: 0.5, y: 0.53 }, 4000, 3000), null);
  assert.equal(longueurPx([[0, 0], [0.5, 0], [0.5, 0.5]], 400, 300), 350);
});

test('centre de la vue (pose d’un repère au clavier) et simplification d’un trait avant l’envoi', () => {
  assert.deepEqual(centreRelatif({ fw: 400, fh: 300, lx: 0, ly: 0, lw: 400, lh: 300 }, { x: 0, y: 0, s: 1 }), { x: 0.5, y: 0.5 });
  // zoom ×2 décalé vers la gauche : le centre montre le quart gauche-haut de la carte
  assert.deepEqual(centreRelatif({ fw: 400, fh: 300, lx: 0, ly: 0, lw: 400, lh: 300 }, { x: 0, y: 0, s: 2 }), { x: 0.25, y: 0.25 });
  assert.deepEqual(centreRelatif({ fw: 400, fh: 300, lx: 0, ly: 0, lw: 400, lh: 300 }, { x: 900, y: 0, s: 2 }), { x: 0, y: 0.25 }, 'borné');
  const main = Array.from({ length: 300 }, (_, i) => [i / 299, 0.5 + Math.sin(i / 30) * 0.1]);
  const net = simplifierTrace(main, 0.0015);
  assert.ok(net.length < 80 && net.length >= 2, `${net.length} points gardés`);
});

test('« Annuler » : le geste inverse de chaque écriture', () => {
  assert.deepEqual(inverse({ op: 'add', k: 'p' }, { item: 'abc123' }), { op: 'remove', id: 'abc123' });
  assert.equal(inverse({ op: 'add' }, {}), null);
  assert.deepEqual(inverse({ op: 'remove', id: 'x1' }, {}), { op: 'restore', id: 'x1' });
  assert.deepEqual(inverse({ op: 'mask', on: true }, {}), { op: 'mask', on: false });
  const avant = { id: 'r1', k: 'p', x: 0.1, y: 0.2, nom: 'Gué', sur: true };
  assert.deepEqual(inverse({ op: 'edit', id: 'r1', x: 0.5, y: 0.6 }, {}, avant), { op: 'edit', id: 'r1', x: 0.1, y: 0.2 });
  assert.deepEqual(inverse({ op: 'edit', id: 'r1', nom: 'Pont', note: 'vu', sur: false }, {}, avant), { op: 'edit', id: 'r1', nom: 'Gué', sur: true, note: '' });
  const t = { id: 't1', k: 't', g: 'riviere', pts: [[0, 0], [1, 1]], sur: true };
  assert.deepEqual(inverse({ op: 'edit', id: 't1', pts: [[0, 1], [1, 0]] }, {}, t), { op: 'edit', id: 't1', pts: [[0, 0], [1, 1]] });
  assert.equal(inverse({ op: 'edit', id: 't1' }, {}, null), null);
});

test('écran chargé à la demande, hors du menu ; lien depuis la carte ; scène partagée avec la carte du MJ', () => {
  const vue = lire('web/src/views/carte-joueurs.js');
  assert.match(vue, /export const lazy = \{ id: 'carte-joueurs', title: 'cj\.title', icon: 'map', nav: false \}/);
  assert.match(vue, /data-cth="cj"/, 'le cadre dit quel gestionnaire de gestes le sert');
  assert.match(vue, /installStage\(\{[\s\S]*\}, 'cj'\)/);
  assert.match(lire('web/src/views/_carte-stage.js'), /HS\.get\(el\.dataset\.cth \|\| ''\)/, 'gestionnaire choisi au premier appui');
  assert.match(lire('web/src/views/carte.js'), /view: 'carte-joueurs'/, 'la carte mène à la carte des joueurs');
  assert.match(lire('web/src/views/index.js'), /id: 'carte-joueurs'[^\n]*load: \(\) => import\('\.\/carte-joueurs\.js'\)/);
});

test('textes : mêmes clés en français et en anglais, anglais sans mot français, tutoiement', () => {
  assert.deepEqual(Object.keys(textes.fr).sort(), Object.keys(textes.en).sort());
  for (const [k, v] of Object.entries(textes.en)) assert.doesNotMatch(v, /[éèêàùçôî]|\b(le|la|les|des|carte|joueurs?|repère|tracé)\b/i, k);
  for (const [k, v] of Object.entries(textes.fr)) assert.doesNotMatch(v, /\b(vous|votre|vos)\b/i, `${k} : le Grimoire tutoie`);
  // chaque clé est lue par l'écran ou la carte (pas de texte orphelin)
  const code = lire('web/src/views/carte-joueurs.js') + lire('web/src/views/carte.js');
  for (const k of Object.keys(textes.fr)) {
    const prefixe = k.replace(/\.[^.]+$/, '.');
    assert.ok(code.includes(`'${k}'`) || code.includes(`\`${prefixe}`) || code.includes(`'${prefixe}'`), `${k} : clé inutilisée`);
  }
});

test('feuille de style : chaque règle vise une classe cj- (la feuille part avec l’écran)', () => {
  const css = lire('web/src/styles/cartographes.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const selecteurs = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'));
  assert.ok(selecteurs.length > 20);
  for (const sel of selecteurs) for (const partie of sel.split(',')) assert.match(partie, /\.cj-[\w-]+/, partie.trim());
});
