// 4.0 (chantier plans-lieux) : plans de bâtiments (shared/plan.js) — arêtes, mobilier, sols, codage, validation,
// projection pour les joueurs, rétrocompatibilité des anciennes cartes, vision et lumière arrêtées par les murs fins et
// les portes fermées, portes ouvertes en jeu (plateau), temps de calcul sur une grande carte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridInfo, cellCenter, decodeMap, encodeMap, projectMapData, validateMapData, rleEncode } from '../../shared/mapdata.js';
import {
  edgeBetween, edgeCells, edgeSegment, edgeNear, edgesAlong, hIndex, vIndex, edgeCounts, decodePlan, encodePlan, emptyPlan,
  validatePlan, projectPlan, sightBlocking, planLights, effectiveEdges, doorsOf, itemCells, itemBox, itemAt, MOBILIER,
  MOBILIER_IDS, ICONES_PLAN, SOL_CODES, normalizeDoors,
} from '../../shared/plan.js';
import { computeSight, fov, blockOf } from '../../shared/vision.js';
import { applyBoardOp, projectBoard, normalizeBoard, BoardError } from '../../shared/board.js';
import { iconesCitees } from '../../shared/visuels.js';

const G = gridInfo({ kind: 'square', cols: 10, rows: 6, cell: 10 });
const idx = (c, r, g = G) => r * g.cols + c;
const setEdge = (pl, o, k, ch) => { const key = o === 'h' ? 'eh' : 'ev'; const a = pl[key].split(''); a[k] = ch; pl[key] = a.join(''); };

/** Deux pièces côte à côte (colonnes 0–4 et 5–9) séparées par un mur fin vertical en x = 5, avec une porte en ligne 2. */
function twoRooms(door = 'd') {
  const pl = emptyPlan(G);
  for (let r = 0; r < G.rows; r++) setEdge(pl, 'v', vIndex(G, 5, r), r === 2 ? door : 'w');
  return pl;
}
const FLOOR = '.'.repeat(G.n);
const eyeAt = (c, r, extra = {}) => { const [x, y] = cellCenter(G, idx(c, r)); return { id: 'pc1', k: 'pc', name: 'A', x, y, size: 'M', ...extra }; };

test('arêtes : indices, cases de part et d’autre, segments, arête visée au doigt, trait de sommet en sommet', () => {
  const { nh, nv } = edgeCounts(G);
  assert.equal(nh, 7 * 10); assert.equal(nv, 6 * 11);
  // entre deux voisines : l'arête rend les deux mêmes cases
  for (const [a, b] of [[idx(2, 2), idx(3, 2)], [idx(4, 1), idx(4, 2)], [idx(0, 0), idx(1, 0)], [idx(9, 5), idx(9, 4)]]) {
    const e = edgeBetween(G, a, b);
    assert.deepEqual(edgeCells(G, e.o, e.k).sort((x, y) => x - y), [a, b].sort((x, y) => x - y));
  }
  assert.equal(edgeBetween(G, idx(0, 0), idx(1, 1)), null);
  // bords de la grille : une seule case
  assert.deepEqual(edgeCells(G, 'h', hIndex(G, 3, 0)), [-1, idx(3, 0)]);
  assert.deepEqual(edgeCells(G, 'v', vIndex(G, 10, 2)), [idx(9, 2), -1]);
  assert.deepEqual(edgeSegment(G, 'v', vIndex(G, 5, 2)), [50, 20, 50, 30]);
  assert.deepEqual(edgeSegment(G, 'h', hIndex(G, 1, 3)), [10, 30, 20, 30]);
  // au doigt : à un tiers de case de la ligne
  assert.deepEqual(edgeNear(G, 51, 25), { o: 'v', k: vIndex(G, 5, 2) });
  assert.deepEqual(edgeNear(G, 14, 29), { o: 'h', k: hIndex(G, 1, 3) });
  assert.equal(edgeNear(G, 15, 25), null);
  // trait horizontal, vertical, en biais (escalier)
  assert.deepEqual(edgesAlong(G, 1, 2, 4, 2).map((e) => e.o + e.k), [1, 2, 3].map((c) => 'h' + hIndex(G, c, 2)));
  assert.deepEqual(edgesAlong(G, 5, 0, 5, 3).map((e) => e.o + e.k), [0, 1, 2].map((r) => 'v' + vIndex(G, 5, r)));
  const diag = edgesAlong(G, 0, 0, 3, 3);
  assert.equal(diag.length, 6);
  assert.equal(diag.filter((e) => e.o === 'h').length, 3);
});

test('mobilier : ≈ 45 objets nommés en deux langues, icônes citées et crédités, emprise et rotation', () => {
  assert.ok(MOBILIER_IDS.length >= 40, `${MOBILIER_IDS.length} objets`);
  for (const [id, o] of Object.entries(MOBILIER)) {
    assert.ok(o.en && o.fr && o.icone && o.w >= 1 && o.h >= 1 && ['rect', 'round', 'flat'].includes(o.forme), id);
    assert.doesNotMatch(o.en, /[àâçéèêëîïôûùüÿœ’]/i, `${id} : anglais sans mot français`);
  }
  const cited = new Set(iconesCitees());
  for (const ic of ICONES_PLAN) assert.ok(cited.has(ic), `icône ${ic} citée`);
  const it = { id: 't1', t: 'table', c: 2, r: 1 };
  assert.deepEqual(itemBox(it), { c: 2, r: 1, w: 2, h: 1 });
  assert.deepEqual(itemBox({ ...it, rot: 90 }), { c: 2, r: 1, w: 1, h: 2 });
  assert.deepEqual(itemCells(G, it), [idx(2, 1), idx(3, 1)]);
  assert.equal(itemAt([it], 3, 1), 0);
  assert.equal(itemAt([it], 4, 1), -1);
});

test('codage : aller-retour exact ; une carte sans plan reste identique (ouverte, enregistrée, projetée)', () => {
  const pl = twoRooms();
  pl.sol = 'p'.repeat(G.n);
  pl.items = [{ id: 'a1', t: 'table', c: 1, r: 1 }, { id: 'a2', t: 'coffre', c: 7, r: 3, gm: true }];
  pl.etage = { b: 'bat1', n: 0, nom: 'Rez' };
  const enc = encodePlan(pl);
  assert.equal(enc.v, 1);
  assert.deepEqual(decodePlan(enc, G), { ...pl, lights: [] });
  assert.equal(encodePlan(emptyPlan(G)), undefined);
  // ancienne carte : même data après décodage et encodage, aucune clé « plan »
  const old = { grid: { kind: 'square', cols: 10, rows: 6, cell: 10, ox: 0, oy: 0, cells: rleEncode(FLOOR) }, fog: { on: false }, labels: [], symbols: [], rooms: [], notes: {} };
  assert.deepEqual(encodeMap(decodeMap(old)), old);
  const { notes: _n, rooms: _r, ...pub } = old;
  assert.deepEqual(projectMapData(old), pub);
  // hexagones : aucun plan lu ni écrit
  const hex = { grid: { kind: 'hex', cols: 4, rows: 4, cell: 10, cells: 'p16' } };
  assert.equal('plan' in encodeMap(decodeMap(hex)), false);
  // un plan entièrement effacé est retiré (null) d'une carte qui en avait un
  const m = decodeMap({ ...old, plan: enc });
  m.plan = emptyPlan(G);
  assert.equal(encodeMap(m).plan, null);
});

test('validation : lettres, bornes, cases carrées seulement, mobilier dans la grille', () => {
  const grid = { kind: 'square', cols: 10, rows: 6, cell: 10, cells: rleEncode(FLOOR) };
  const ok = encodePlan(twoRooms());
  assert.doesNotThrow(() => validateMapData({ grid, plan: ok }));
  assert.throws(() => validatePlan({ eh: 'x70' }, grid));
  assert.throws(() => validatePlan({ eh: '_69' }, grid), /cases/);
  assert.throws(() => validatePlan({ items: [{ id: 'a', t: 'licorne', c: 0, r: 0 }] }, grid), /objet/);
  assert.throws(() => validatePlan({ items: [{ id: 'a', t: 'table', c: 10, r: 0 }] }, grid), /hors/);
  assert.throws(() => validatePlan({ items: [{ id: 'a', t: 'table', c: 0, r: 0 }, { id: 'a', t: 'lit', c: 1, r: 1 }] }, grid), /double/);
  assert.throws(() => validatePlan({ items: Array.from({ length: 801 }, (_, k) => ({ id: 'i' + k, t: 'chaise', c: 0, r: 0 })) }, grid), /trop/);
  assert.throws(() => validatePlan({ items: [{ id: 'a', t: 'table', c: 0, r: 0, rot: 45 }] }, grid));
  assert.throws(() => validatePlan({ sol: 'z60' }, grid));
  assert.doesNotThrow(() => validatePlan({ sol: rleEncode(SOL_CODES.slice(1).repeat(6).slice(0, 60)) }, grid));
  assert.throws(() => validatePlan({ lights: [{ id: 'l', x: 5, y: 5, bright: 0, dim: 0 }] }, grid));
  assert.throws(() => validatePlan({ etage: { b: 'x', n: 200 } }, grid), /étage/);
  assert.throws(() => validatePlan({ eh: '_70' }, { kind: 'hex', cols: 10, rows: 6, cell: 10 }), /carrées/);
  assert.throws(() => validateMapData({ plan: ok }), /grille/);
});

test('projection : porte secrète en mur, verrouillée en fermée, mobilier du MJ et lien d’escalier retirés, brouillard', () => {
  const pl = twoRooms('s');
  setEdge(pl, 'h', hIndex(G, 1, 3), 'l');
  pl.items = [{ id: 'a1', t: 'table', c: 1, r: 1 }, { id: 'a2', t: 'coffre', c: 7, r: 3, gm: true }, { id: 'a3', t: 'escalier', c: 8, r: 0, to: 'carte-etage-1' }];
  pl.sol = 'k'.repeat(G.n);
  const grid = { kind: 'square', cols: 10, rows: 6, cell: 10, cells: rleEncode(FLOOR) };
  const p = decodePlan(projectPlan(encodePlan(pl), grid), G);
  assert.equal(p.ev[vIndex(G, 5, 2)], 'w');
  assert.equal(p.eh[hIndex(G, 1, 3)], 'd');
  assert.deepEqual(p.items.map((i) => i.id), ['a1', 'a3']);
  assert.equal(p.items[1].to, undefined);
  // brouillard : seule la pièce de gauche est révélée
  const rev = Array.from({ length: G.n }, (_, i) => (i % 10 < 5 ? 'r' : 'h')).join('');
  const data = { grid, fog: { on: true, rev: rleEncode(rev) }, plan: encodePlan(pl) };
  const q = decodePlan(projectMapData(data).plan, G);
  assert.equal(q.ev[vIndex(G, 5, 2)], 'w', 'arête qui touche une case révélée : gardée');
  assert.equal(q.sol[idx(7, 0)], '_');
  assert.equal(q.sol[idx(1, 0)], 'k');
  assert.deepEqual(q.items.map((i) => i.id), ['a1']);
  // rien de révélé : plus de plan du tout
  assert.equal(projectMapData({ ...data, fog: { on: true, rev: rleEncode('h'.repeat(G.n)) } }).plan, undefined);
});

test('vision : un mur fin arrête la vue, une porte fermée aussi ; ouverte, on voit la pièce d’à côté', () => {
  const vision = { on: true, ambient: 'bright', lights: [] };
  const see = (pl, doors = null, eye = eyeAt(1, 2)) => computeSight({ g: G, cells: FLOOR, vision, tokens: [eye], ft: 5, plan: pl, doors }).level;
  const closed = see(twoRooms('d'));
  assert.ok(closed[idx(4, 2)] > 0 && closed[idx(0, 5)] > 0, 'sa pièce est vue');
  for (let r = 0; r < G.rows; r++) for (let c = 5; c < 10; c++) assert.equal(closed[idx(c, r)], 0, `case ${c},${r} derrière le mur`);
  const open = see(twoRooms('o'));
  assert.ok(open[idx(5, 2)] > 0 && open[idx(8, 2)] > 0, 'par la porte ouverte');
  assert.equal(open[idx(9, 0)], 0, 'le coin caché par le mur reste invisible');
  // fenêtre : arrête le passage, pas la vue
  assert.ok(see(twoRooms('n'))[idx(8, 2)] > 0);
  // verrouillée et secrète : fermées
  assert.equal(see(twoRooms('l'))[idx(6, 2)], 0);
  assert.equal(see(twoRooms('s'))[idx(6, 2)], 0);
  // porte ouverte en jeu (plateau) par-dessus une porte fermée dans le plan, et l'inverse
  const key = 'v' + vIndex(G, 5, 2);
  assert.ok(see(twoRooms('d'), { [key]: 'o' })[idx(7, 2)] > 0);
  assert.equal(see(twoRooms('o'), { [key]: 'd' })[idx(7, 2)], 0);
  // un état en jeu sur un simple mur ne l'ouvre pas
  assert.equal(see(twoRooms('d'), { ['v' + vIndex(G, 5, 0)]: 'o' })[idx(6, 0)], 0);
  // œil collé au mur (case voisine de la porte) : rien de l'autre côté non plus
  assert.equal(see(twoRooms('d'), null, eyeAt(4, 2))[idx(5, 2)], 0);
  // sans plan : tout est vu (cartes existantes inchangées)
  assert.ok(see(null)[idx(9, 5)] > 0);
});

test('vision : un objet qui bloque la vue cache ce qui est derrière lui ; une table non', () => {
  const vision = { on: true, ambient: 'bright', lights: [] };
  const pl = emptyPlan(G);
  pl.items = [{ id: 'b', t: 'bibliotheque', c: 4, r: 1, rot: 90 }, { id: 't', t: 'table', c: 2, r: 4 }]; // colonne 4, lignes 1 à 3
  const lv = computeSight({ g: G, cells: FLOOR, vision, tokens: [eyeAt(1, 2)], ft: 5, plan: pl }).level;
  assert.ok(lv[idx(4, 2)] > 0, 'l’étagère se voit');
  assert.equal(lv[idx(7, 2)], 0, 'derrière l’étagère');
  assert.ok(lv[idx(5, 5)] > 0 && lv[idx(3, 5)] > 0, 'la table ne cache rien');
  assert.ok(sightBlocking(G, pl).cells.length === 3);
});

test('lumière : une torche derrière une porte fermée n’éclaire pas l’autre pièce ; les objets allumés éclairent', () => {
  const [lx, ly] = cellCenter(G, idx(7, 2));
  const vision = { on: true, ambient: 'dark', lights: [{ id: 'l1', kind: 'torch', bright: 20, dim: 20, x: lx, y: ly }] };
  const r = computeSight({ g: G, cells: FLOOR, vision, tokens: [eyeAt(1, 2)], ft: 5, plan: twoRooms('d') });
  assert.equal(r.lit[idx(4, 2)], 0, 'pas de lumière de ce côté');
  assert.ok(r.lit[idx(6, 2)] === 2);
  const r2 = computeSight({ g: G, cells: FLOOR, vision, tokens: [eyeAt(1, 2)], ft: 5, plan: twoRooms('o') });
  assert.ok(r2.lit[idx(4, 2)] > 0, 'porte ouverte : la lumière passe');
  // une cheminée allumée éclaire sa pièce ; éteinte, non
  const pl = twoRooms('d');
  pl.items = [{ id: 'f', t: 'cheminee', c: 1, r: 0 }];
  assert.equal(planLights(G, pl).length, 1);
  const r3 = computeSight({ g: G, cells: FLOOR, vision: { on: true, ambient: 'dark', lights: [] }, tokens: [eyeAt(1, 4)], ft: 5, plan: pl });
  assert.ok(r3.level[idx(2, 1)] > 0 && r3.level[idx(7, 1)] === 0);
  pl.items[0].off = true;
  assert.equal(planLights(G, pl).length, 0);
});

test('ligne de vue sans plan : identique à avant (même résultat avec ou sans le paramètre edges vide)', () => {
  const cells = FLOOR.split(''); cells[idx(4, 2)] = '#'; cells[idx(4, 3)] = '#';
  const block = blockOf(G, cells.join(''));
  const a = [], b = [];
  const [x, y] = cellCenter(G, idx(1, 2));
  fov(G, x, y, Infinity, block, (i) => a.push(i));
  fov(G, x, y, Infinity, block, (i) => b.push(i), { h: new Uint8Array(70), v: new Uint8Array(66), any: false });
  assert.deepEqual(a.sort((p, q) => p - q), b.sort((p, q) => p - q));
});

test('plateau : le MJ ouvre, ferme, verrouille une porte en direct ; le joueur ne reçoit ni secret ni verrou', () => {
  const key = 'v' + vIndex(G, 5, 2);
  const full = { full: true, userId: 'gm' }, player = { full: false, userId: 'p1', canWrite: true };
  let b = applyBoardOp(null, { op: 'door', edges: [key], state: 'o' }, full);
  assert.deepEqual(b.doors, { [key]: 'o' });
  assert.throws(() => applyBoardOp(b, { op: 'door', edges: [key], state: 'd' }, player), (e) => e instanceof BoardError && e.code === 'forbidden');
  assert.throws(() => applyBoardOp(b, { op: 'door', edges: ['x1'], state: 'd' }, full), BoardError);
  assert.throws(() => applyBoardOp(b, { op: 'door', edges: [key], state: 'w' }, full), BoardError);
  b = applyBoardOp(b, { op: 'door', edges: [key], open: false }, full);
  assert.equal(b.doors[key], 'd');
  b = applyBoardOp(b, { op: 'door', edges: [key], state: 'l' }, full);
  const mapData = { grid: { kind: 'square', cols: 10, rows: 6, cell: 10, cells: rleEncode(FLOOR) } };
  assert.deepEqual(projectBoard(b, { full: false, mapData }).doors, { [key]: 'd' });
  assert.deepEqual(projectBoard(b, { full: true, mapData }).doors, { [key]: 'l' });
  // sous le brouillard : rien pour une porte entre deux cases cachées
  const fogged = { ...mapData, fog: { on: true, rev: rleEncode('h'.repeat(G.n)) } };
  assert.equal(projectBoard(b, { full: false, mapData: fogged }).doors, undefined);
  // null : retour à l'état préparé
  b = applyBoardOp(b, { op: 'door', edges: [key], state: null }, full);
  assert.equal(b.doors, undefined);
  // l'ancienne porte « + » (cases) passe toujours par la vision
  b = applyBoardOp(b, { op: 'door', cells: [3], open: true }, full);
  assert.deepEqual(b.vision.open, [3]);
  assert.equal(normalizeDoors({ h1: 'o', bad: 'o', v2: 'w' }).h1, 'o');
  assert.deepEqual(Object.keys(normalizeBoard({ doors: { h1: 'o', v2: 'zz' } }).doors), ['h1']);
});

test('portes du plan en vigueur : liste et état en jeu appliqué', () => {
  const pl = twoRooms('d');
  const key = 'v' + vIndex(G, 5, 2);
  assert.deepEqual(doorsOf(G, pl).map((d) => [d.key, d.code]), [[key, 'd']]);
  assert.deepEqual(doorsOf(G, pl, { [key]: 'o' }).map((d) => d.code), ['o']);
  assert.equal(effectiveEdges(pl, { [key]: 'l' }).ev[vIndex(G, 5, 2)], 'l');
});

test('temps de calcul : grande carte (200 × 100) quadrillée de murs fins et de portes, 6 personnages', () => {
  const g = gridInfo({ kind: 'square', cols: 200, rows: 100, cell: 10 });
  const pl = emptyPlan(g);
  const eh = pl.eh.split(''), ev = pl.ev.split('');
  // une pièce de 8 × 8 toutes les 8 cases, une porte au milieu de chaque mur
  for (let r = 0; r <= 100; r += 8) for (let c = 0; c < 200; c++) eh[hIndex(g, c, r)] = c % 8 === 4 ? 'd' : 'w';
  for (let c = 0; c <= 200; c += 8) for (let r = 0; r < 100; r++) ev[vIndex(g, c, r)] = r % 8 === 4 ? 'o' : 'w';
  pl.eh = eh.join(''); pl.ev = ev.join('');
  const tokens = Array.from({ length: 6 }, (_, k) => { const [x, y] = cellCenter(g, (10 + k * 12) * 200 + 20 + k * 25); return { id: 't' + k, k: 'pc', name: 'x', x, y, size: 'M' }; });
  const t0 = performance.now();
  const r = computeSight({ g, cells: '.'.repeat(g.n), vision: { on: true, ambient: 'bright', lights: [] }, tokens, ft: 5, plan: pl });
  const ms = performance.now() - t0;
  assert.ok(r.level.some((x) => x > 0));
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
});

test('porte secrète : ouverte en jeu, le joueur la voit ; remise en secret, ou bord redessiné en mur : rien ne part', () => {
  const key = 'v' + vIndex(G, 5, 2), k = vIndex(G, 5, 2);
  const full = { full: true, userId: 'gm' };
  const mapData = { grid: { kind: 'square', cols: 10, rows: 6, cell: 10, cells: rleEncode(FLOOR) }, plan: encodePlan(twoRooms('s')) };
  let b = applyBoardOp(null, { op: 'door', edges: [key], state: 'o' }, full);
  assert.deepEqual(projectBoard(b, { full: false, mapData }).doors, { [key]: 'o' });
  // plan projeté du joueur : la porte secrète y est un mur ; l'état reçu l'ouvre (dessin et lueur côté joueur)
  const seen = decodePlan(projectMapData(mapData).plan, G);
  assert.equal(seen.ev[k], 'w');
  assert.equal(effectiveEdges(seen, { [key]: 'o' }, true).ev[k], 'o');
  assert.equal(effectiveEdges(seen, { [key]: 'o' }).ev[k], 'w', 'sans onWall (serveur, plan complet) : un mur reste un mur');
  assert.equal(sightBlocking(G, seen, { [key]: 'o' }, true).v[k], 0);
  b = applyBoardOp(b, { op: 'door', edges: [key], state: 's' }, full);
  assert.equal(projectBoard(b, { full: false, mapData }).doors, undefined, 'remise en secret : rien');
  assert.deepEqual(projectBoard(b, { full: true, mapData }).doors, { [key]: 's' });
  b = applyBoardOp(b, { op: 'door', edges: [key], state: 'o' }, full);
  const walled = { ...mapData, plan: encodePlan(twoRooms('w')) };
  assert.equal(projectBoard(b, { full: false, mapData: walled }).doors, undefined, 'état resté sur un bord redessiné en mur');
});
