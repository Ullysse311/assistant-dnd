// Cartes (chantier D) : rendu SVG (léger, reproductible, sans fuite) et logique de l'éditeur, sans navigateur
import { VARS_ENCRE } from '../../shared/encres.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap, projectMapData, cellCenter, rleDecode, SQ, HEX, FEAT, featMask, UNKNOWN } from '../../shared/mapdata.js';
import { mapSvg, SVG_RULES, CT_VARS, SYM_PATHS, mapStats } from '../../web/src/views/_carte-render.js';
import * as ED from '../../web/src/views/_carte-edit.js';
import fs from 'node:fs';

const elements = (svg) => (svg.match(/<(path|rect|text|circle|polyline|ellipse)\b/g) || []).length;
const pt = (m, i) => { const [x, y] = cellCenter(m, i); return { x: x / m.width, y: y / m.height }; };

// Durée robuste (finitions-c) : le meilleur de plusieurs passages (un pic de charge passager ne compte pas), comparé à un
// budget de 600 ms rapporté à une référence mesurée dans le même processus (la petite carte) quand la machine entière est
// ralentie. Un rendu qui suivrait le nombre de cases au carré (25 fois plus de cases : plus de 600 fois plus long) échoue toujours.
const meilleur = (n, f) => {
  let m = Infinity;
  for (let i = 0; i < n; i++) { const t0 = performance.now(); f(); m = Math.min(m, performance.now() - t0); }
  return m;
};

test('rendu : une poignée d’éléments quelle que soit la taille, reproductible', () => {
  for (const type of ['dungeon', 'cave', 'hex']) {
    const small = generate({ type, cols: type === 'hex' ? 12 : 30, rows: type === 'hex' ? 9 : 24, seed: 'r' });
    const big = generate({ type, cols: type === 'hex' ? 60 : 150, rows: type === 'hex' ? 45 : 110, seed: 'r' });
    const a = mapSvg(small, { key: 't', view: 'full' });
    assert.equal(a, mapSvg(small, { key: 't', view: 'full' }), 'même entrée, même SVG');
    const ref = meilleur(5, () => mapSvg(small, { key: 't', view: 'full' }));
    let b = '';
    const ms = meilleur(3, () => { b = mapSvg(big, { key: 't', view: 'full' }); });
    const budget = Math.max(600, 40 * ref);
    assert.ok(ms < budget, `${type} : rendu en ${ms.toFixed(0)} ms (budget ${budget.toFixed(0)} ms, petite carte en ${ref.toFixed(1)} ms)`);
    // un chemin par couche et par bande de 6 lignes : le nombre d'éléments ne suit pas le nombre de cases
    const bound = 30 + 18 * Math.ceil(big.rows / 6) + big.symbols.length + big.labels.length;
    assert.ok(elements(b) < bound && elements(b) < big.n / 12, `${type} : ${elements(b)} éléments pour ${big.n} cases`);
    assert.match(b, /^<svg class="ct-svg/);
    assert.ok(b.includes('ct-fog-gm'), 'brouillard du MJ (translucide)');
  }
});

test('rendu joueur : aucune trace des cases cachées, des étiquettes ni des symboles secrets', () => {
  const m = generate({ type: 'dungeon', cols: 40, rows: 30, seed: 'fuite', density: 0.7 });
  const room = m.rooms[0];
  const rev = m.rev.split('');
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) rev[y * m.cols + x] = 'r';
  m.rev = rev.join('');
  m.labels.push({ id: 'zz', x: 10, y: 10, text: 'Trésor caché', size: 2 });
  const data = modelToData(m, { fog: true });
  const pm = decodeMap(projectMapData(data));
  const svg = mapSvg(pm, { key: 'p', view: 'player' });
  assert.ok(!svg.includes('Trésor caché'));
  assert.ok(!/class="ct-label gm/.test(svg), 'pas de numéro de salle du MJ');
  assert.ok(!svg.includes('ct-sym gm'));
  assert.ok(svg.includes('class="ct-fog"'), 'brouillard opaque des joueurs');
  const st = mapStats(pm, 'player');
  assert.equal(st.shown, room.w * room.h);
  // le MJ voit ses secrets
  const gm = mapSvg(m, { key: 'g', view: 'full' });
  assert.ok(gm.includes('Trésor caché') && gm.includes('ct-label gm'));
});

test('rendu : règles de style et variables de couleur cohérentes avec styles/cartes.css', () => {
  const css = fs.readFileSync(new URL('../../web/src/styles/cartes.css', import.meta.url), 'utf8');
  for (const v of CT_VARS) assert.ok(css.includes(`--ct-${v}:`), `--ct-${v} déclarée`);
  // 4.0 (cartes-v4) : les variables des encres (shared/encres.js) sont posées sur le SVG lui-même (attribut style), à
  // l'écran comme dans l'export : elles n'ont pas à venir du thème
  const parSvg = new Set([...VARS_ENCRE, 'font', 'font-title']);
  for (const v of SVG_RULES.match(/var\(--ct-[\w-]+\)/g)) assert.ok(CT_VARS.includes(v.slice(9, -1)) || parSvg.has(v.slice(9, -1)), `${v} listée pour l’export`);
  for (const [k, d] of Object.entries(SYM_PATHS)) assert.match(d, /^M[\d.\s,a-zA-Z-]+$/, k);
});

test('éditeur : pinceaux, pièce, gomme, annuler / refaire', () => {
  const m0 = generate({ type: 'dungeon', cols: 30, rows: 20, seed: 'ed' });
  const map = { id: 'm1', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('m1');
  const ed = ED.editorOf(map);
  const wall = ED.toolDef(ed.m, 'draw', 'wall');
  const i = ed.m.cells.indexOf(SQ.floor);
  ED.strokeStart(ed, wall, pt(ed.m, i), { brush: 1 });
  assert.ok(ED.strokeEnd(ed, wall));
  assert.equal(ed.m.cells[i], SQ.rock);
  // trait : toutes les cases traversées sont peintes, au pinceau large aussi
  const water = ED.toolDef(ed.m, 'draw', 'water');
  ED.strokeStart(ed, water, pt(ed.m, 2 * 30 + 2), { brush: 2 });
  ED.strokeMove(ed, water, pt(ed.m, 2 * 30 + 12), { brush: 2 });
  ED.strokeEnd(ed, water);
  for (let c = 2; c <= 12; c++) for (const r of [1, 2, 3]) assert.equal(ed.m.cells[r * 30 + c], SQ.water, `case ${c},${r}`);
  assert.equal(ed.undo.length, 2);
  // pièce glissée : sol dedans, murs autour, salle enregistrée
  const room = ED.toolDef(ed.m, 'draw', 'room');
  const rooms0 = ed.m.rooms.length;
  ED.strokeStart(ed, room, pt(ed.m, 12 * 30 + 3));
  ED.strokeMove(ed, room, pt(ed.m, 15 * 30 + 7));
  ED.strokeEnd(ed, room);
  assert.equal(ed.m.rooms.length, rooms0 + 1);
  assert.deepEqual(ed.m.rooms.at(-1), { x: 3, y: 12, w: 5, h: 4 });
  assert.equal(ed.m.cells[13 * 30 + 5], SQ.floor);
  // gomme des éléments (par défaut) : le symbole part, le sol de la salle reste (2.2 : plus de trou dans la salle)
  ED.toggleSymbol(ed, 13 * 30 + 5, 'chest', false);
  assert.ok(ed.m.symbols.some((s) => s.i === 13 * 30 + 5));
  const erase = ED.toolDef(ed.m, 'draw', 'erase');
  ED.strokeStart(ed, erase, pt(ed.m, 13 * 30 + 5)); ED.strokeEnd(ed, erase);
  assert.ok(!ed.m.symbols.some((s) => s.i === 13 * 30 + 5));
  assert.equal(ed.m.cells[13 * 30 + 5], SQ.floor);
  // gomme des cases : la case redevient de la roche
  ED.strokeStart(ed, erase, pt(ed.m, 13 * 30 + 5), { erase: 'cells' }); ED.strokeEnd(ed, erase);
  assert.equal(ed.m.cells[13 * 30 + 5], SQ.rock);
  // annuler jusqu'au début, puis refaire
  const before = ed.m.cells;
  while (ED.undo(ed));
  assert.equal(ed.m.cells, m0.cells);
  ED.redo(ed);
  assert.equal(ed.m.cells[i], SQ.rock);
  assert.notEqual(ed.m.cells, before);
  // un trait annulé (deux doigts) ne laisse rien
  const c0 = ed.m.cells;
  ED.strokeStart(ed, ED.toolDef(ed.m, 'draw', 'floor'), pt(ed.m, 0)); ED.strokeCancel(ed);
  assert.equal(ed.m.cells, c0);
  ED.dropEditor('m1');
});

test('éditeur : brouillard — révéler au pinceau, toute la salle, compteur d’annonce ; data enregistrée valide', () => {
  const m0 = generate({ type: 'dungeon', cols: 40, rows: 30, seed: 'fog' });
  const map = { id: 'm2', version: 3, data: { ...modelToData(m0, { fog: true }), width: m0.width, height: m0.height } };
  ED.dropEditor('m2');
  const ed = ED.editorOf(map);
  const r = m0.rooms[1];
  assert.ok(ED.tapCell(ed, 'area', (r.y + 1) * 40 + r.x + 1));
  // la salle et sa bordure (murs) sont révélées, rien d'autre
  const shown = [...ed.m.rev].filter((c) => c === 'r').length;
  assert.equal(shown, (r.w + 2) * (r.h + 2));
  assert.equal(ed.revealedSince, shown);
  const reveal = ED.toolDef(ed.m, 'fog', 'reveal');
  ED.strokeStart(ed, reveal, pt(ed.m, 0)); ED.strokeEnd(ed, reveal);
  assert.equal(ed.m.rev[0], 'r');
  const hide = ED.toolDef(ed.m, 'fog', 'hide');
  ED.strokeStart(ed, hide, pt(ed.m, 0)); ED.strokeEnd(ed, hide);
  assert.equal(ed.m.rev[0], 'h');
  const data = ED.dataOf(ed);
  assert.equal(data.gen.seed, 'fog', 'les paramètres du générateur restent (MJ)');
  assert.equal(rleDecode(data.fog.rev, ed.m.n), ed.m.rev);
  // la projection de ce qui sera enregistré ne montre que la salle
  const p = decodeMap(projectMapData(data));
  assert.equal([...p.cells].filter((c) => c !== UNKNOWN).length, shown);
  ED.revealAll(ed, true);
  assert.ok(!ed.m.rev.includes('h'));
  ED.setFog(ed, false);
  assert.equal(ED.dataOf(ed).fog.on, false);
  ED.dropEditor('m2');
});

test('éditeur : hexagones — terrain, route (bascule selon la 1re case), village, étiquette, notes', () => {
  const m0 = generate({ type: 'hex', cols: 12, rows: 10, seed: 'hx' });
  const map = { id: 'm3', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('m3');
  const ed = ED.editorOf(map);
  const forest = ED.toolDef(ed.m, 'draw', 't-f');
  ED.strokeStart(ed, forest, pt(ed.m, 5)); ED.strokeEnd(ed, forest);
  assert.equal(ed.m.cells[5], HEX.forest);
  const road = ED.toolDef(ed.m, 'draw', 'road');
  const i = [...ed.m.feat].findIndex((c) => !(featMask(c) & FEAT.road));
  ED.strokeStart(ed, road, pt(ed.m, i)); ED.strokeEnd(ed, road);
  assert.ok(featMask(ed.m.feat[i]) & FEAT.road, 'route posée');
  ED.strokeStart(ed, road, pt(ed.m, i)); ED.strokeEnd(ed, road);
  assert.ok(!(featMask(ed.m.feat[i]) & FEAT.road), 'route retirée');
  assert.ok(ED.tapCell(ed, 'village', 7));
  assert.ok(featMask(ed.m.feat[7]) & FEAT.village);
  assert.equal(ED.areaCells(ed.m, 30).length, 7, 'hexagone et ses six voisins');
  const [x, y] = cellCenter(ed.m, 30);
  const n0 = ed.m.labels.length; // 4.0 : la génération 2 nomme déjà villages et grandes zones
  ED.putLabel(ed, { id: 'lab1', x, y, text: 'Gué du Saule', size: 2 });
  assert.equal(ED.labelNear(ed.m, x + 2, y + 2).id, 'lab1');
  ED.putLabel(ed, { id: 'lab1', remove: true });
  assert.equal(ed.m.labels.length, n0);
  ED.setNote(ed, 30, 'Un ogre dort sous le pont');
  assert.equal(ED.dataOf(ed).notes[30], 'Un ogre dort sous le pont');
  ED.setNote(ed, 30, '');
  assert.equal(ED.dataOf(ed).notes[30], undefined);
  ED.dropEditor('m3');
});

test('calage sur image : la grille couvre l’image ; changer la taille repart de zéro, garder la taille conserve', () => {
  const c = ED.defaultCalib('hex', 1600, 1000);
  const m = ED.calibModel(c);
  assert.ok(m.cols * m.cell * 1.5 >= 1600 - m.cell);
  assert.equal(m.cells, HEX.none.repeat(m.n));
  const rev = m.rev.split(''); rev[3] = 'r'; m.rev = rev.join('');
  assert.equal(ED.calibModel({ ...c, ox: 0 }, m).rev[3], 'r', 'même grille : révélations gardées');
  assert.equal(ED.calibModel({ ...c, cell: c.cell * 2 }, m).rev[3], 'h', 'autre grille : tout est caché');
  const sq = ED.calibModel(ED.defaultCalib('square', 900, 600));
  assert.equal(sq.kind, 'square');
  assert.equal(sq.cells[0], SQ.empty);
  const data = ED.dataOfModel({ ...sq, fogOn: true });
  assert.equal(data.fog.on, true);
});

// ------------------------------------------------------------ 2.2 : sélection, déplacement, suppression, historique
const lab = (m, i, text, extra = {}) => { const [x, y] = cellCenter(m, i); return { id: `l${i}`, x, y, text, size: 2, ...extra }; };

test('2.2 éditeur : choisir un élément (étiquette, symbole, salle, zone peinte), le déplacer, le supprimer seul', () => {
  const m0 = generate({ type: 'dungeon', cols: 30, rows: 22, seed: 'sel' });
  const map = { id: 's1', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('s1');
  const ed = ED.editorOf(map);
  assert.equal(ED.defaultTool(ed.m, 'draw'), 'select', 'outil de départ : rien n’est peint par mégarde');
  const m = ed.m;
  const room = m.rooms[0];
  const ri = (room.y + 1) * m.cols + room.x + 1;
  ED.putLabel(ed, lab(m, ri, 'A'));
  ED.toggleSymbol(ed, ri + 1, 'chest', false);
  const at = (i) => cellCenter(m, i);
  // étiquette d'abord, puis symbole, puis salle
  assert.equal(ED.pickAt(m, ...at(ri)).t, 'label');
  const sym = ED.pickAt(m, ...at(ri + 1));
  assert.equal(sym.t, 'symbol');
  const corner = (room.y + room.h - 1) * m.cols + room.x + room.w - 1;
  assert.deepEqual(ED.pickAt(m, ...at(corner)), { t: 'room', k: 0 });
  // secret ignoré pour la vue des joueurs
  ED.patchItem(ed, 'symbol', sym.id, { gm: true });
  assert.notEqual(ED.pickAt(m, ...at(ri + 1), { gm: false })?.t, 'symbol');
  ED.patchItem(ed, 'symbol', sym.id, { gm: false });
  assert.ok(!('gm' in m.symbols.find((s) => s.id === sym.id)), 'gm: false retiré de la donnée');
  // déplacer le symbole d'une case vers la droite, puis annuler
  ED.select(ed, sym);
  const n0 = ed.undo.length;
  assert.ok(ED.moveSelection(ed, { a: ri + 1, b: ri + 2 }));
  assert.equal(m.symbols.find((s) => s.id === sym.id).i, ri + 2);
  assert.equal(ed.undo.length, n0 + 1);
  ED.undo(ed);
  assert.equal(ed.m.symbols.find((s) => s.id === sym.id).i, ri + 1);
  ED.redo(ed);
  // étiquette : glissé continu = une seule étape d'annulation
  ED.select(ed, { t: 'label', id: `l${ri}` });
  const x0 = ed.m.labels.find((l) => l.id === `l${ri}`).x;
  const u0 = ed.undo.length;
  ED.beginDrag(ed);
  for (let k = 0; k < 5; k++) ED.dragTo(ed, { dx: 4, dy: 0 });
  assert.ok(ED.endDrag(ed));
  assert.equal(ed.undo.length, u0 + 1);
  assert.equal(ed.m.labels.find((l) => l.id === `l${ri}`).x, Math.round((x0 + 20) * 10) / 10);
  // supprimer UNE étiquette : le reste ne bouge pas
  const cells0 = ed.m.cells, syms0 = ed.m.symbols.length;
  assert.ok(ED.deleteSelection(ed));
  assert.ok(!ed.m.labels.some((l) => l.id === `l${ri}`));
  assert.equal(ed.m.cells, cells0); assert.equal(ed.m.symbols.length, syms0);
  assert.equal(ed.sel, null);
  ED.undo(ed);
  assert.ok(ed.m.labels.some((l) => l.id === `l${ri}`), 'annuler rend l’étiquette');
  // déplacer toute la salle de deux cases vers le bas : sol, symboles et étiquettes suivent, la salle aussi
  ED.select(ed, { t: 'room', k: 0 });
  const before = ED.selection(ed).cells.length;
  const dest = ri + 2 * m.cols;
  assert.ok(ED.moveSelection(ed, { a: ri, b: dest }));
  assert.deepEqual(ed.m.rooms[0], { ...room, y: room.y + 2 });
  assert.equal(ED.selection(ed).cells.length, before);
  assert.equal(ed.m.labels.find((l) => l.id === `l${ri}`).y, Math.round((cellCenter(m, dest)[1]) * 10) / 10);
  for (const i of ED.selection(ed).cells) assert.ok(isWalkable(ed.m.cells[i]), 'sol de la salle déplacé');
  ED.undo(ed);
  assert.deepEqual(ed.m.rooms[0], room);
  // supprimer la salle : sol rendu à la roche, numéro de salle et symboles de la salle partis
  ED.select(ed, { t: 'room', k: 0 });
  const rc = ED.selection(ed).cells;
  assert.ok(ED.deleteSelection(ed));
  assert.equal(ed.m.rooms.length, m0.rooms.length - 1);
  for (const i of rc) assert.equal(ed.m.cells[i], SQ.rock);
  ED.undo(ed);
  assert.equal(ed.m.rooms.length, m0.rooms.length);
  // zone peinte : une mare d'eau sélectionnée et supprimée prend la lettre qui l'entoure
  const water = ED.toolDef(ed.m, 'draw', 'water');
  ED.strokeStart(ed, water, pt(ed.m, ri)); ED.strokeMove(ed, water, pt(ed.m, ri + 1)); ED.strokeEnd(ed, water);
  ED.putLabel(ed, { id: `l${ri}`, remove: true });
  assert.equal(ED.pickAt(ed.m, ...cellCenter(ed.m, ri + 2)).t, 'symbol', 'le symbole passe avant la salle');
  // dans une salle : l'eau peinte se choisit comme une zone (le sol, lui, choisit la salle)
  assert.deepEqual(ED.pickAt(ed.m, ...cellCenter(ed.m, ri)), { t: 'zone', i: ri, code: SQ.water });
  ED.select(ed, { t: 'zone', i: ri, code: SQ.water });
  assert.equal(ED.selection(ed).cells.length, 2);
  ED.deleteSelection(ed);
  assert.equal(ed.m.cells[ri], SQ.floor);
  ED.dropEditor('s1');
});
const isWalkable = (ch) => '.+~%>'.includes(ch);

test('2.2 éditeur : historique unique — opérations du serveur (repères) annulables avec le dessin', async () => {
  const m0 = generate({ type: 'cave', cols: 20, rows: 16, seed: 'hist' });
  const map = { id: 's2', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('s2');
  const ed = ED.editorOf(map);
  const log = [];
  ED.pushOp(ed, { label: 'repère déplacé', undo: async () => log.push('undo'), redo: async () => log.push('redo') });
  assert.deepEqual(ED.historyLabels(ed), { undo: 'repère déplacé', redo: '' });
  const wall = ED.toolDef(ed.m, 'draw', 'floor');
  ED.strokeStart(ed, wall, pt(ed.m, 0)); ED.strokeEnd(ed, wall);
  assert.equal(ED.undo(ed), true, 'le dessin d’abord');
  assert.equal(ED.undo(ed), 'op', 'puis le repère');
  await ed.pending;
  assert.deepEqual(log, ['undo']);
  assert.equal(ED.redo(ed), 'op');
  await ed.pending;
  assert.deepEqual(log, ['undo', 'redo']);
  assert.equal(ED.redo(ed), true);
  assert.equal(ed.m.cells[0], SQ.floor);
  // un nouveau geste vide « rétablir »
  ED.undo(ed); ED.strokeStart(ed, wall, pt(ed.m, 1)); ED.strokeEnd(ed, wall);
  assert.equal(ed.redo.length, 0);
  // l'éditeur reprend la version du serveur s'il n'a rien en attente, sans perdre son historique
  const n = ed.undo.length;
  ed.dirty = false;
  const m2 = { ...m0, cells: SQ.floor.repeat(m0.n) };
  assert.ok(ED.syncEditor(ed, { id: 's2', version: 9, data: modelToData(m2, { fog: true }) }));
  assert.equal(ed.m.cells, m2.cells);
  assert.equal(ed.undo.length, n);
  assert.ok(!ED.syncEditor(ed, { id: 's2', version: 5, data: modelToData(m0, { fog: true }) }), 'version plus ancienne ignorée');
  ed.dirty = true;
  assert.ok(!ED.syncEditor(ed, { id: 's2', version: 12, data: modelToData(m0, { fog: true }) }), 'modifications en attente : rien n’est écrasé');
  ED.dropEditor('s2');
});

test('2.2 éditeur : générer à nouveau (ajouts gardés, annulable), convertir, palettes ; outils au clavier', () => {
  const m0 = generate({ type: 'dungeon', cols: 30, rows: 22, seed: 'rg1' });
  const map = { id: 's3', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('s3');
  const ed = ED.editorOf(map);
  ED.putLabel(ed, lab(ed.m, 40, 'Entrée'));
  const cells0 = ed.m.cells;
  const kept = ED.regenerate(ed, { type: 'dungeon', cols: 30, rows: 22, seed: 'rg2' }, 'items');
  assert.equal(kept.labels, 1);
  assert.ok(ed.m.labels.some((l) => l.text === 'Entrée'));
  assert.notEqual(ed.m.cells, cells0);
  assert.equal(ed.m.gen.seed, 'rg2');
  ED.undo(ed);
  assert.equal(ed.m.cells, cells0, '« Annuler » rend l’ancien plan');
  assert.equal(ed.m.gen.seed, 'rg1');
  // conversion en hexagones puis annulation
  assert.ok(ED.convert(ed, 'hex', 'pointy'));
  assert.equal(ed.m.kind, 'hex'); assert.equal(ed.m.orient, 'pointy');
  assert.ok(ed.m.labels.some((l) => l.text === 'Entrée'));
  const data = ED.dataOf(ed);
  assert.equal(data.grid.kind, 'hex');
  assert.equal(data.grid.pal, 'dungeon', 'un donjon en hexagones garde la palette « souterrain »');
  assert.ok(!ED.convert(ed, 'hex', 'pointy'), 'même forme : rien à faire');
  ED.undo(ed);
  assert.equal(ed.m.kind, 'square'); assert.equal(ed.m.cells, cells0);
  // palettes : souterrain par défaut pour un donjon, extérieur au choix (retenue avec la carte)
  assert.equal(ED.palette(ed.m), 'dungeon');
  assert.ok(ED.toolsFor(ed.m, 'draw').some((t) => t.id === 'door'));
  assert.ok(ED.setPalette(ed, 'terrain'));
  assert.ok(ED.toolsFor(ed.m, 'draw').some((t) => t.id === 't-f') && ED.toolsFor(ed.m, 'draw').some((t) => t.id === 'road'));
  assert.equal(ED.dataOf(ed).grid.pal, 'terrain');
  assert.ok(ED.toolDef(ed.m, 'draw', 'door'), 'un outil de l’autre palette reste valable');
  // forêt peinte dans le donjon : rendue (terrain) et nommée
  const forest = ED.toolDef(ed.m, 'draw', 't-f');
  ED.strokeStart(ed, forest, pt(ed.m, 0)); ED.strokeEnd(ed, forest);
  assert.equal(ed.m.cells[0], HEX.forest);
  assert.ok(mapSvg(ed.m, { key: 'mix', view: 'full' }).includes('ct-t-f'), 'terrain dessiné en cases carrées');
  // route en cases carrées
  const road = ED.toolDef(ed.m, 'draw', 'road');
  ED.strokeStart(ed, road, pt(ed.m, 1)); ED.strokeMove(ed, road, pt(ed.m, 3)); ED.strokeEnd(ed, road);
  assert.ok(featMask(ed.m.feat[2]) & FEAT.road);
  assert.ok(ED.dataOf(ed).grid.feat, 'routes enregistrées pour une grille carrée');
  assert.ok(mapSvg(ed.m, { key: 'mix2', view: 'full' }).includes('ct-road'));
  ED.dropEditor('s3');
});

test('2.2 rendu : donjon en hexagones (murs, portes) et région en cases carrées, sans fuite pour les joueurs', () => {
  const hx = generate({ type: 'dungeon', grid: 'hex', cols: 24, rows: 18, seed: 'rh' });
  const svg = mapSvg(hx, { key: 'rh', view: 'full' });
  assert.ok(svg.includes('ct-wall') && svg.includes('ct-floor') && svg.includes('ct-door'), 'murs, sol et portes en hexagones');
  const sq = generate({ type: 'hex', grid: 'square', cols: 20, rows: 15, seed: 'rs' });
  const s2 = mapSvg(sq, { key: 'rs', view: 'full' });
  assert.ok(s2.includes('ct-t-p') || s2.includes('ct-t-f'), 'terrains en cases carrées');
  // vue joueur d'une région carrée sous brouillard : rien de caché
  const rev = sq.rev.split(''); rev[0] = 'r'; sq.rev = rev.join('');
  const pm = decodeMap(projectMapData(modelToData(sq, { fog: true })));
  const ps = mapSvg(pm, { key: 'rsp', view: 'player' });
  assert.equal(mapStats(pm, 'player').shown, 1);
  // 4.0 : « --ct-road » figure désormais dans les couleurs de l'encre posées sur le SVG : on cherche un tracé de route
  assert.ok(!/class="[^"]*ct-road/.test(ps) || featMask(sq.feat[0]) & FEAT.road, 'pas de route cachée dessinée');
  // élément sélectionné encadré
  const pick = mapSvg(hx, { key: 'rh2', view: 'full', pick: { cells: [0, 1, 2] } });
  assert.ok(pick.includes('ct-pick') && pick.includes('ct-pickf'));
});
