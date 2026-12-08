// 3.0 (UX3) : grille libre de l'écran du MJ (shared/grille-libre.js) — conversion des anciennes vues (grille, colonnes)
// sans perte, places sans chevauchement, déplacement et redimensionnement au clavier bornés, ordre de lecture pour le
// téléphone et la tablette ; positions gardées par le modèle des vues (shared/layouts.js) et nettoyées par le serveur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toFree, settle, moveBy, moveTo, resizeBy, resizeTo, flowOrder, freeRows, collide, cleanPos, FREE_COLS } from '../../shared/grille-libre.js';
import { normalizeLayout, exportView, parseView, sanitizeLayoutPrefs, LAYOUTS, mkWidgets } from '../../shared/layouts.js';

const W = (id, size = 'm', extra = {}) => ({ id, type: id, size, ...extra });
const pos = (w) => ({ x: w.x, y: w.y, w: w.w, h: w.h });
const noOverlap = (list) => {
  const shown = list.filter((w) => !w.hidden);
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
    assert.ok(!collide(shown[i], shown[j]), `${shown[i].id} et ${shown[j].id} se chevauchent`);
  }
  for (const w of shown) assert.ok(w.x >= 0 && w.x + w.w <= FREE_COLS, `${w.id} dépasse la grille`);
};

test('place propre : nombres arrondis, bornée à la grille, null si elle manque', () => {
  assert.equal(cleanPos(null), null);
  assert.equal(cleanPos({ x: 1, y: 2, w: 3 }), null, 'hauteur manquante');
  assert.equal(cleanPos({ x: '1', y: 2, w: 3, h: 4 }), null, 'texte refusé');
  assert.deepEqual(cleanPos({ x: 1.4, y: 2.6, w: 3, h: 4 }), { x: 1, y: 3, w: 3, h: 4 });
  assert.deepEqual(cleanPos({ x: 11, y: -5, w: 6, h: 99 }), { x: 6, y: 0, w: 6, h: 30 }, 'ramenée dans la grille');
  assert.deepEqual(cleanPos({ x: 0, y: 0, w: 1, h: 0 }), { x: 0, y: 0, w: 2, h: 1 }, 'tailles minimales');
  assert.deepEqual(cleanPos({ x: 0, y: 9999, w: 40, h: 2 }), { x: 0, y: 400, w: 12, h: 2 });
});

test('conversion d’une ancienne vue « grille » : même ordre, mêmes tailles, rangées de gauche à droite', () => {
  const page = { layout: 'grid', widgets: [W('init', 's'), W('party', 's'), W('scene', 's'), W('rolls', 'l'), W('tools', 'm'), W('time', 'm')] };
  const out = toFree(page);
  assert.deepEqual(out.map((w) => w.id), ['init', 'party', 'scene', 'rolls', 'tools', 'time'], 'ordre des panneaux gardé');
  assert.deepEqual(pos(out[0]), { x: 0, y: 0, w: 4, h: 4 });
  assert.deepEqual(pos(out[1]), { x: 4, y: 0, w: 4, h: 4 });
  assert.deepEqual(pos(out[2]), { x: 8, y: 0, w: 4, h: 4 });
  assert.deepEqual(pos(out[3]), { x: 0, y: 4, w: 12, h: 6 }, 'large : toute la largeur, à la ligne');
  assert.deepEqual(pos(out[4]), { x: 0, y: 10, w: 6, h: 5 });
  assert.deepEqual(pos(out[5]), { x: 6, y: 10, w: 6, h: 5 });
  noOverlap(out);
  assert.equal(page.widgets[0].x, undefined, 'la vue d’origine n’est pas modifiée');
  // l'ordre de lecture des places converties est celui de l'ancienne vue : rien ne bouge au téléphone
  assert.deepEqual(flowOrder(out).map((w) => w.id), page.widgets.map((w) => w.id));
});

test('conversion d’une ancienne vue « colonnes » : chaque colonne remplie de haut en bas, un large sur toute la largeur', () => {
  const page = { layout: 'columns', cols: 2, widgets: [W('init'), W('party', 's'), W('scene'), W('srd', 'l'), W('tv')] };
  const out = toFree(page);
  const by = Object.fromEntries(out.map((w) => [w.id, pos(w)]));
  assert.deepEqual(by.init, { x: 0, y: 0, w: 6, h: 5 });
  assert.deepEqual(by.party, { x: 6, y: 0, w: 6, h: 4 });
  assert.deepEqual(by.scene, { x: 6, y: 4, w: 6, h: 5 }, 'va dans la colonne la moins haute');
  assert.deepEqual(by.srd, { x: 0, y: 9, w: 12, h: 6 }, 'large : sous le plus bas des deux colonnes');
  assert.deepEqual(by.tv, { x: 0, y: 15, w: 6, h: 5 });
  noOverlap(out);
  const three = toFree({ layout: 'columns', cols: 3, widgets: [W('a'), W('b'), W('c'), W('d')] });
  assert.deepEqual(three.map((w) => w.x), [0, 4, 8, 0]);
  assert.ok(three.every((w) => w.w === 4));
  const one = toFree({ layout: 'columns', cols: 1, widgets: [W('a', 's'), W('b')] });
  assert.deepEqual(one.map(pos), [{ x: 0, y: 0, w: 12, h: 4 }, { x: 0, y: 4, w: 12, h: 5 }]);
});

test('conversion : un panneau masqué ne prend pas de place, un panneau déjà placé garde la sienne', () => {
  const out = toFree({ layout: 'grid', widgets: [W('a', 's'), W('b', 's', { hidden: true }), W('c', 's')] });
  assert.deepEqual(pos(out[2]), { x: 4, y: 0, w: 4, h: 4 }, 'c prend la place libre à côté de a');
  assert.equal(out[1].x, undefined, 'masqué sans place : reste sans place');
  const placed = toFree({ layout: 'grid', widgets: [W('a', 'm', { x: 6, y: 2, w: 6, h: 3 }), W('b', 'm', { x: 0, y: 0, w: 6, h: 3 })] });
  assert.deepEqual(placed.map(pos), [{ x: 6, y: 2, w: 6, h: 3 }, { x: 0, y: 0, w: 6, h: 3 }]);
});

test('places résolues : un panneau qui en chevauche un autre descend juste dessous, un panneau sans place va au premier trou', () => {
  const out = settle([W('a', 'm', { x: 0, y: 0, w: 6, h: 4 }), W('b', 'm', { x: 3, y: 2, w: 6, h: 2 }), W('c', 's')]);
  assert.deepEqual(pos(out[1]), { x: 3, y: 4, w: 6, h: 2 });
  assert.deepEqual(pos(out[2]), { x: 6, y: 0, w: 4, h: 4 }, 'premier trou de 4 × 4');
  noOverlap(out);
  // le panneau qu'on vient de bouger garde sa place, c'est l'autre qui descend
  const fixed = settle([W('a', 'm', { x: 0, y: 0, w: 6, h: 4 }), W('b', 'm', { x: 3, y: 2, w: 6, h: 2 })], 'b');
  assert.deepEqual(pos(fixed[1]), { x: 3, y: 2, w: 6, h: 2 });
  assert.deepEqual(pos(fixed[0]), { x: 0, y: 4, w: 6, h: 4 });
  assert.equal(freeRows(fixed), 8);
  assert.equal(freeRows([]), 0);
});

test('clavier : déplacer d’une case, borné à la grille ; les voisins se poussent', () => {
  let list = toFree({ layout: 'grid', widgets: [W('a', 's'), W('b', 's'), W('c', 's')] });
  list = moveBy(list, 'a', -1, 0);
  assert.deepEqual(pos(list[0]), { x: 0, y: 0, w: 4, h: 4 }, 'déjà au bord gauche');
  list = moveBy(list, 'c', 1, 0);
  assert.deepEqual(pos(list[2]), { x: 8, y: 0, w: 4, h: 4 }, 'déjà au bord droit');
  list = moveBy(list, 'a', 0, -1);
  assert.equal(list[0].y, 0, 'pas au-dessus de la première ligne');
  list = moveBy(list, 'b', -2, 0);
  assert.deepEqual(pos(list[1]), { x: 2, y: 0, w: 4, h: 4 }, 'b garde sa nouvelle place');
  assert.deepEqual(pos(list[0]), { x: 0, y: 4, w: 4, h: 4 }, 'a, chevauché, descend sous b');
  noOverlap(list);
  list = moveBy(list, 'b', 0, 3);
  assert.equal(list[1].y, 3);
  noOverlap(list);
  assert.deepEqual(moveBy(list, 'inconnu', 1, 1).map(pos), settle(list).map(pos), 'panneau inconnu : rien ne bouge');
  const moved = moveTo(list, 'c', 0, 0);
  assert.deepEqual(pos(moved[2]), { x: 0, y: 0, w: 4, h: 4 });
  noOverlap(moved);
});

test('clavier : redimensionner d’une case, borné (deux colonnes au moins, jamais hors de la grille, 30 lignes au plus)', () => {
  let list = [W('a', 'm', { x: 8, y: 0, w: 4, h: 2 }), W('b', 'm', { x: 0, y: 2, w: 12, h: 2 })];
  list = resizeBy(list, 'a', 1, 0);
  assert.equal(list[0].w, 4, 'collé au bord droit : ne s’élargit pas');
  list = resizeBy(list, 'a', -5, 0);
  assert.equal(list[0].w, 2, 'deux colonnes au moins');
  list = resizeBy(list, 'a', 0, 1);
  assert.equal(list[0].h, 3);
  assert.deepEqual(pos(list[1]), { x: 0, y: 3, w: 12, h: 2 }, 'le panneau en dessous descend');
  list = resizeBy(list, 'a', 0, -10);
  assert.equal(list[0].h, 1);
  list = resizeBy(list, 'a', 0, 99);
  assert.equal(list[0].h, 30);
  list = resizeTo(list, 'a', 3, 5);
  assert.deepEqual(pos(list[0]), { x: 8, y: 0, w: 3, h: 5 });
  noOverlap(list);
  const hidden = resizeBy([W('a', 'm', { x: 0, y: 0, w: 4, h: 2, hidden: true })], 'a', 2, 2);
  assert.deepEqual(pos(hidden[0]), { x: 0, y: 0, w: 4, h: 2 }, 'un panneau masqué ne change pas');
});

test('ordre de lecture (téléphone, tablette) : de haut en bas puis de gauche à droite, masqués à la fin', () => {
  const list = [W('c', 'm', { x: 6, y: 4, w: 6, h: 2 }), W('h', 'm', { hidden: true }), W('a', 'm', { x: 0, y: 0, w: 6, h: 2 }), W('b', 'm', { x: 6, y: 0, w: 6, h: 2 }), W('d', 'm', { x: 0, y: 4, w: 6, h: 2 })];
  assert.deepEqual(flowOrder(list).map((w) => w.id), ['a', 'b', 'd', 'c', 'h']);
});

test('modèle des vues : disposition « free » et places gardées, exportées, relues et nettoyées par le serveur', () => {
  assert.ok(LAYOUTS.includes('free'));
  const d = normalizeLayout({ v: 2, pages: [{ id: 'p1', def: true, layout: 'free', widgets: [{ id: 'w1', type: 'init', size: 's', x: 2, y: 1, w: 5, h: 3 }, { id: 'w2', type: 'party', x: 'a', y: 0, w: 1, h: 1 }] }] });
  assert.equal(d.pages[0].layout, 'free');
  assert.deepEqual(d.pages[0].widgets[0], { id: 'w1', type: 'init', size: 's', x: 2, y: 1, w: 5, h: 3 });
  assert.deepEqual(d.pages[0].widgets[1], { id: 'w2', type: 'party', size: 'm' }, 'place mal formée : retirée');
  const exp = exportView(d.pages[0], 'ecranMj');
  assert.equal(exp.layout, 'free');
  assert.deepEqual(exp.widgets[0], { type: 'init', size: 's', x: 2, y: 1, w: 5, h: 3 });
  const back = parseView(JSON.stringify(exp), { surface: 'ecranMj' });
  assert.equal(back.view.layout, 'free');
  assert.deepEqual(back.view.widgets[0], { type: 'init', size: 's', x: 2, y: 1, w: 5, h: 3 });
  // une vue en grille ne publie pas ses places (export inchangé depuis la 2.2)
  assert.deepEqual(exportView({ ...d.pages[0], layout: 'grid' }).widgets[0], { type: 'init', size: 's' });
  assert.deepEqual(mkWidgets([{ type: 'scene', size: 's', x: 0, y: 0, w: 4, h: 4 }]).map(({ id, ...w }) => w), [{ type: 'scene', size: 's', x: 0, y: 0, w: 4, h: 4 }]);
  const clean = sanitizeLayoutPrefs({ ecranMj: d, layoutOffers: ['scene', 'scene', 'BAD id', 3], other: 1 });
  assert.deepEqual(clean.layoutOffers, ['scene']);
  assert.equal(clean.other, 1);
  assert.deepEqual(clean.ecranMj.pages[0].widgets[0], { id: 'w1', type: 'init', size: 's', x: 2, y: 1, w: 5, h: 3 });
  assert.equal(sanitizeLayoutPrefs({ layoutOffers: null }).layoutOffers, null);
  assert.deepEqual(sanitizeLayoutPrefs({ layoutOffers: 'scene' }).layoutOffers, []);
});
