// Lot 4 (M9) : vision et lumière (shared/vision.js) — rayons des sources tirés des données du dépôt, vision dans le noir,
// ligne de vue (murs, portes, cases carrées et hexagones), lumière ambiante et horloge, ténèbres magiques, suivis du
// temps qui passe, opérations, projection du plateau, et temps de calcul sur une grande carte (200 × 200).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gridInfo, cellCenter, cellAt, cellDistance, rleEncode } from '../../shared/mapdata.js';
import {
  LIGHT_PRESETS, LIGHT_KINDS, darkvisionFromText, computeSight, fov, blockOf, normalizeVision, ambientNow, lightLit, lightLeft,
  clockInfo, sightRle, decodeSight, litRle, decodeLit, seenCount, isEye,
} from '../../shared/vision.js';
import { projectBoard, applyBoardOp, normalizeBoard, BoardError } from '../../shared/board.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));

test('rayons des sources : ceux des textes du SRD 5.2.1 du dépôt (équipement et sorts)', () => {
  const byId = { equipement: new Map(read('srd-equipement.json').map((x) => [x.id, x])), sort: new Map(read('srd-sorts.json').map((x) => [x.id, x])) };
  for (const [kind, p] of Object.entries(LIGHT_PRESETS)) {
    const rec = byId[p.src[0]].get(p.src[1]);
    assert.ok(rec, `${kind} : fiche ${p.src.join(':')} absente`);
    const d = rec.d;
    let bright = 0, dim = 0;
    let m;
    if (kind === 'lanternLow') { m = /reducing the light to Dim Light in a (\d+)-foot radius/.exec(d); dim = Number(m[1]); } else if (kind === 'darkness') { m = /fills a (\d+)-foot-radius Sphere/.exec(d); bright = Number(m[1]); assert.match(d, /Darkvision can't see through it, and nonmagical light can't illuminate it/); } else if ((m = /fills a (\d+)-foot-radius Sphere\. The sunlight's area is Bright Light and sheds Dim Light for an additional (\d+) feet/.exec(d))) { bright = Number(m[1]); dim = Number(m[2]); } else if ((m = /Bright Light in a (\d+)-foot radius and Dim Light for an additional (\d+) feet/.exec(d))) { bright = Number(m[1]); dim = Number(m[2]); } else if ((m = /sheds Dim Light in a (\d+)-foot radius/.exec(d))) dim = Number(m[1]);
    else assert.fail(`${kind} : rayon introuvable dans « ${d.slice(0, 80)} »`);
    assert.deepEqual([p.bright, p.dim], [bright, dim], `${kind} (${p.src[1]})`);
  }
  assert.ok(LIGHT_KINDS.includes('custom'));
});

test('vision dans le noir : fiche (anglais, français, mètres), sens des monstres', () => {
  assert.equal(darkvisionFromText('Darkvision 60 ft.'), 60);
  assert.equal(darkvisionFromText('Vision dans le noir 18 m'), 60);
  assert.equal(darkvisionFromText('vision dans le noir : 36 m'), 120);
  assert.equal(darkvisionFromText('Blindsight 10 ft., Darkvision 120 ft.; Passive Perception 14'), 120);
  assert.equal(darkvisionFromText('Passive Perception 10'), 0);
  assert.equal(darkvisionFromText(''), 0);
  // tous les monstres du SRD : la valeur lue est un multiple de 5 pieds plausible
  for (const m of read('srd-monstres.json')) { const dv = darkvisionFromText(m.sen); assert.ok(dv === 0 || (dv % 5 === 0 && dv <= 300), `${m.n} : ${dv}`); }
});

// salle carrée avec un pilier, une porte et un couloir (cases de 10, 5 pieds par case)
const ROOM = [
  '###########',
  '#.........#',
  '#...#.....#',
  '#...#.....#',
  '#...#..+..#',
  '#.........#',
  '#######+###',
  '###.......#',
];
const sq = gridInfo({ kind: 'square', cols: 11, rows: 8, cell: 10 });
const CELLS = ROOM.join('');
const at = (g, i) => { const [x, y] = cellCenter(g, i); return { x, y }; };
const idx = (c, r, g = sq) => r * g.cols + c;

test('ligne de vue : un pilier cache ce qui est derrière lui, les murs se voient, une porte fermée arrête la vue', () => {
  const block = blockOf(sq, CELLS);
  const seen = new Set();
  fov(sq, 25, 35, Infinity, block, (i) => seen.add(i));
  assert.ok(seen.has(idx(2, 3)), 'sa propre case');
  assert.ok(seen.has(idx(4, 3)), 'le pilier se voit');
  assert.ok(!seen.has(idx(6, 3)) && !seen.has(idx(8, 3)), 'derrière le pilier : rien');
  assert.ok(seen.has(idx(4, 1)) && seen.has(idx(4, 5)) && seen.has(idx(3, 1)), 'autour du pilier : vu');
  assert.ok(seen.has(idx(0, 0)) && seen.has(idx(3, 0)) && seen.has(idx(1, 6)), 'les murs de la salle se voient');
  assert.ok(!seen.has(idx(5, 7)), 'derrière la porte fermée du bas : rien');
  const open = new Set();
  fov(sq, 75, 55, Infinity, blockOf(sq, CELLS, [idx(7, 6)]), (i) => open.add(i));
  assert.ok(open.has(idx(7, 7)), 'porte ouverte : le couloir se voit');
  // portée : rien au-delà du rayon
  const near = new Set();
  fov(sq, 25, 35, 15, block, (i) => near.add(i));
  assert.ok([...near].every((i) => Math.hypot(cellCenter(sq, i)[0] - 25, cellCenter(sq, i)[1] - 35) <= 15.0001));
  // symétrie : si A voit B (deux cases de sol), B voit A, sur toute la salle
  const floors = [...CELLS].map((c, i) => (c === '.' ? i : -1)).filter((i) => i >= 0);
  const vis = new Map(floors.map((i) => { const s = new Set(); fov(sq, ...cellCenter(sq, i), Infinity, block, (j) => s.add(j)); return [i, s]; }));
  let asym = 0;
  for (const a of floors) for (const b of floors) if (vis.get(a).has(b) !== vis.get(b).has(a)) asym++;
  assert.ok(asym / (floors.length * floors.length) < 0.05, `vue proche de la symétrie (${asym} paires sur ${floors.length ** 2})`);
});

test('ligne de vue en hexagones (à plats et à pointes) : une rangée de murs coupe la vue', () => {
  for (const orient of ['flat', 'pointy']) {
    const hx = gridInfo({ kind: 'hex', cols: 15, rows: 15, cell: 10, orient });
    const cells = Array.from({ length: hx.n }, (_, i) => (i % hx.cols === 8 ? '#' : '.')).join('');
    const block = blockOf(hx, cells);
    const o = idx(4, 7, hx);
    const seen = new Set();
    fov(hx, ...cellCenter(hx, o), Infinity, block, (i) => seen.add(i));
    assert.ok(seen.has(idx(8, 7, hx)), `${orient} : le mur en face se voit`);
    assert.ok(!seen.has(idx(10, 7, hx)) && !seen.has(idx(13, 3, hx)), `${orient} : derrière le mur, rien`);
    assert.ok(seen.has(idx(0, 0, hx)) && seen.has(idx(7, 14, hx)), `${orient} : de son côté, tout`);
    // ouverture : une case du mur retirée laisse passer la vue en face
    const holed = blockOf(hx, cells.slice(0, idx(8, 7, hx)) + '.' + cells.slice(idx(8, 7, hx) + 1));
    const s2 = new Set(); fov(hx, ...cellCenter(hx, o), Infinity, holed, (i) => s2.add(i));
    assert.ok(s2.has(idx(11, 7, hx)), `${orient} : par l'ouverture`);
    // distance : pas de case vue au-delà du rayon (hexagones : rayon en unités de carte)
    const r = new Set(); fov(hx, ...cellCenter(hx, o), 3 * 10 * Math.sqrt(3), block, (i) => r.add(i));
    assert.ok([...r].every((i) => cellDistance(hx, o, i) <= 3));
  }
});

const pc = (i, extra = {}) => ({ id: 'p', k: 'pc', name: 'Tobin', ...at(sq, i), size: 'M', ...extra });
const sight = (o) => computeSight({ g: sq, cells: CELLS, ft: 5, ...o });

test('lumière : ténèbres sans vision dans le noir, torche (vive puis faible), vision dans le noir, lumière ambiante', () => {
  const tokens = [pc(idx(2, 3))];
  const dark = sight({ vision: normalizeVision({ on: true, ambient: 'dark' }, {}, tokens), tokens });
  assert.equal(seenCount(dark.level), 0, 'nuit noire, ni torche ni vision dans le noir : rien');
  const dv = sight({ vision: normalizeVision({ on: true, ambient: 'dark' }, {}, tokens), tokens, dvOf: () => 10 });
  assert.equal(dv.level[idx(3, 3)], 1, 'vision dans le noir : les ténèbres comme de la lumière faible');
  assert.equal(dv.level[idx(2, 1)], 1);
  assert.equal(dv.level[idx(1, 5)], 0, 'au-delà de 10 pieds : rien');
  assert.deepEqual(dv.eyes, [{ id: 'p', dv: 10 }]);
  // torche portée par le personnage : 20 pieds de lumière vive (4 cases), 20 de faible
  const vision = normalizeVision({ on: true, ambient: 'dark', lights: [{ id: 'l', tok: 'p', kind: 'torch' }] }, {}, tokens);
  const t = sight({ vision, tokens });
  assert.equal(t.lit[idx(2, 3)], 2); assert.equal(t.level[idx(1, 5)], 2, 'à 2,2 cases : vive');
  assert.equal(t.lit[idx(9, 1)], 0, 'derrière le pilier, la torche n’éclaire pas');
  // dans un long couloir : vive jusqu'à 4 cases, faible jusqu'à 8, ténèbres ensuite
  const hall = gridInfo({ kind: 'square', cols: 17, rows: 3, cell: 10 });
  const hc = '#'.repeat(17) + '#' + '.'.repeat(15) + '#' + '#'.repeat(17);
  const ht = [{ id: 'p', k: 'pc', x: 15, y: 15 }];
  const h = computeSight({ g: hall, cells: hc, ft: 5, tokens: ht, vision: normalizeVision({ on: true, ambient: 'dark', lights: [{ id: 'l', tok: 'p', kind: 'torch' }] }, {}, ht) });
  assert.deepEqual([...h.level.slice(17, 34)], [2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], 'mur, vive (4 cases), faible (4 cases), rien');
  // lumière faible ambiante : vue partout en ligne de vue ; vision dans le noir : faible → vive
  const dim = sight({ vision: normalizeVision({ on: true, ambient: 'dim' }, {}, tokens), tokens, dvOf: () => 5 });
  assert.equal(dim.level[idx(1, 5)], 1, 'lumière faible au-delà de la vision dans le noir');
  assert.equal(dim.level[idx(3, 3)], 2, 'faible → vive dans la vision dans le noir (5 pieds)');
  assert.equal(dim.level[idx(8, 3)], 0, 'derrière le pilier, jamais');
  // un jeton caché ne voit pas pour le groupe ; un jeton contrôlé par un joueur, si
  assert.equal(isEye({ k: 'pc', hidden: true }), false); assert.equal(isEye({ k: 'npc', ctrl: 'u1' }), true); assert.equal(isEye({ k: 'monster' }), false);
});

test('ténèbres magiques : ni lumière ni vision dans le noir dedans, et la vue ne passe pas au travers', () => {
  const tokens = [pc(idx(1, 1))];
  const vision = normalizeVision({ on: true, ambient: 'bright', lights: [{ id: 'd', kind: 'darkness', ...at(sq, idx(5, 1)) }] }, {}, tokens);
  const s = sight({ vision, tokens, dvOf: () => 120 });
  assert.equal(s.lit[idx(5, 1)], 3, 'case dans les ténèbres magiques (15 pieds de rayon)');
  assert.equal(s.lit[idx(1, 1)], 2, 'le personnage, à 20 pieds, est dehors');
  assert.equal(s.level[idx(5, 1)], 0, 'non vue, même avec la vision dans le noir');
  assert.equal(s.level[idx(9, 1)], 0, 'au-delà, dans l’axe : caché par les ténèbres');
  assert.equal(s.level[idx(1, 5)], 2, 'ailleurs, lumière vive');
  // le personnage dans les ténèbres ne voit rien
  const inside = sight({ vision: normalizeVision({ on: true, ambient: 'bright', lights: [{ id: 'd', kind: 'darkness', ...at(sq, idx(1, 1)) }] }, {}, tokens), tokens });
  assert.equal(seenCount(inside.level), 0);
});

test('temps qui passe : lumière du dehors selon l’heure, torche éteinte quand son suivi est fini', () => {
  assert.equal(ambientNow({ ambient: 'clock' }, 23 * 60), 'dark');
  assert.equal(ambientNow({ ambient: 'clock' }, 6 * 60), 'dim');
  assert.equal(ambientNow({ ambient: 'clock' }, 12 * 60), 'bright');
  assert.equal(ambientNow({ ambient: 'clock' }, null), 'bright', 'sans horloge : jour');
  assert.equal(ambientNow({ ambient: 'dim' }), 'dim');
  const trk = [{ id: 'a', end: 100 }];
  assert.equal(lightLit({ track: 'a' }, trk, 99), true);
  assert.equal(lightLit({ track: 'a' }, trk, 100), false, 'fini');
  assert.equal(lightLit({ track: 'b' }, trk, 50), false, 'suivi retiré');
  assert.equal(lightLit({ track: 'a' }, trk, null), true, 'sans temps de jeu : tant que le suivi existe');
  assert.equal(lightLit({ off: true }), false);
  assert.equal(lightLit({}), true);
  assert.equal(lightLeft({ track: 'a' }, trk, 40), 60);
  assert.equal(lightLeft({}, trk, 40), null);
  const c = clockInfo({ clock: { day: 2, minute: 600, trackers: trk } });
  assert.deepEqual(c, { now: 2 * 1440 + 600, minute: 600, trackers: trk });
  assert.deepEqual(clockInfo({}), { now: null, minute: null, trackers: [] });
});

test('données et opérations : normalisation, lumières d’un jeton retiré, portes, vision réglée, droits', () => {
  const ext = { w: 110, h: 80 };
  let b = normalizeBoard({ tokens: [pc(idx(2, 3)), { id: 'g', k: 'monster', name: 'G', ...at(sq, idx(7, 2)) }] }, ext);
  const gm = { full: true, userId: 'gm', canWrite: true };
  b = applyBoardOp(b, { op: 'vision', on: true, reveal: true, ambient: 'clock' }, gm, ext);
  assert.deepEqual(b.vision, { on: true, reveal: true, ambient: 'clock', lights: [] });
  b = applyBoardOp(b, { op: 'light', light: { id: 'l1', tok: 'g', kind: 'lantern', track: 'trk_1', name: 'Lanterne du garde' } }, gm, ext);
  assert.deepEqual(b.vision.lights[0], { id: 'l1', kind: 'lantern', bright: 30, dim: 30, tok: 'g', track: 'trk_1', name: 'Lanterne du garde' });
  b = applyBoardOp(b, { op: 'light', light: { id: 'l1', tok: 'g', kind: 'lanternLow' } }, gm, ext);
  assert.equal(b.vision.lights.length, 1, 'même id : remplacée');
  assert.deepEqual([b.vision.lights[0].bright, b.vision.lights[0].dim], [0, 5], 'capote baissée');
  b = applyBoardOp(b, { op: 'light', light: { id: 'l2', kind: 'custom', bright: 10, dim: 15, x: 50, y: 50 } }, gm, ext);
  b = applyBoardOp(b, { op: 'door', cells: [idx(7, 4), idx(7, 6)], open: true }, gm, ext);
  assert.deepEqual(b.vision.open, [idx(7, 4), idx(7, 6)]);
  b = applyBoardOp(b, { op: 'door', cell: idx(7, 4), open: false }, gm, ext);
  assert.deepEqual(b.vision.open, [idx(7, 6)]);
  b = applyBoardOp(b, { op: 'eye', id: 'p', dv: 60 }, gm, ext);
  assert.deepEqual(b.vision.dv, { p: 60 });
  // le jeton qui portait la lanterne s'en va : la lanterne aussi (la lumière posée reste)
  b = normalizeBoard(applyBoardOp(b, { op: 'remove', ids: ['g'] }, gm, ext), ext);
  assert.deepEqual(b.vision.lights.map((l) => l.id), ['l2']);
  b = applyBoardOp(b, { op: 'unlight', ids: ['l2'] }, gm, ext);
  assert.deepEqual(b.vision.lights, []);
  // un joueur ne règle rien (même avec le droit de déplacer son jeton)
  const pl = { full: false, userId: 'u1', canWrite: true };
  for (const op of [{ op: 'vision', on: false }, { op: 'light', light: { id: 'x', kind: 'torch', x: 5, y: 5 } }, { op: 'door', cell: 1, open: true }, { op: 'eye', id: 'p', dv: 0 }, { op: 'unlight', ids: [] }]) {
    assert.throws(() => applyBoardOp(b, op, pl, ext), (e) => e instanceof BoardError && e.code === 'forbidden', op.op);
  }
  assert.throws(() => applyBoardOp(b, { op: 'vision', ambient: 'noon' }, gm, ext), (e) => e.code === 'bad_board');
  assert.throws(() => applyBoardOp(b, { op: 'light', light: { id: 'x', kind: 'custom', bright: 2000, x: 5, y: 5 } }, gm, ext), (e) => e.code === 'bad_board');
  assert.throws(() => applyBoardOp(b, { op: 'eye', id: 'nobody', dv: 5 }, gm, ext), (e) => e.code === 'bad_board');
  // trop de lumières
  let many = b;
  for (let k = 0; k < 60; k++) many = applyBoardOp(many, { op: 'light', light: { id: `m${k}`, kind: 'candle', x: 5, y: 5 } }, gm, ext);
  assert.throws(() => applyBoardOp(many, { op: 'light', light: { id: 'm60', kind: 'candle', x: 5, y: 5 } }, gm, ext), (e) => e.code === 'bad_board');
  // plateau sans vision : aucun champ ajouté (cartes existantes inchangées)
  assert.equal(normalizeBoard({ tokens: [] }).vision, undefined);
});

test('transport : vue et lumière en RLE, aller-retour ; cases sous le brouillard rendues non vues', () => {
  const level = new Uint8Array([0, 0, 1, 2, 2, 2, 0]);
  assert.equal(sightRle(level), 'n2db3n');
  assert.deepEqual([...decodeSight('n2db3n', 7)], [...level]);
  assert.equal(sightRle(level, 'rrrhrrr'), 'n2dnb2n');
  assert.equal(decodeSight('n2db3n', 8), null, 'longueur fausse');
  assert.equal(decodeSight('x3', 3), null);
  const lit = new Uint8Array([3, 0, 1, 2]);
  assert.deepEqual([...decodeLit(litRle(lit), 4)], [...lit]);
});

test('projection : jetons hors de la vue du groupe retirés, lumières et vue seulement là où le groupe voit', () => {
  const tokens = [pc(idx(2, 3), { ctrl: 'u1' }), { id: 'near', k: 'monster', name: 'Proche', ...at(sq, idx(3, 2)) }, { id: 'far', k: 'monster', name: 'Loin', ...at(sq, idx(8, 3)) },
    { id: 'lit', k: 'npc', name: 'Porteur', ...at(sq, idx(3, 5)) }, { id: 'hid', k: 'pc', name: 'Caché', hidden: true, ...at(sq, idx(1, 1)) }];
  const board = normalizeBoard({ tokens, vision: { on: true, ambient: 'dark', dv: { p: 10 }, open: [idx(7, 4)], lights: [
    { id: 'l1', tok: 'lit', kind: 'torch' }, { id: 'l2', kind: 'candle', ...at(sq, idx(9, 7)), track: 'gone' }, { id: 'l3', kind: 'candle', ...at(sq, idx(8, 3)) }] } });
  const s = computeSight({ g: sq, cells: CELLS, ft: 5, vision: board.vision, tokens: board.tokens, trackers: [] });
  const mapData = { grid: { kind: 'square', cols: 11, rows: 8, cell: 10, cells: rleEncode(CELLS) } };
  const out = projectBoard(board, { full: false, mapData, sight: { level: s.level, clock: { trackers: [] } } });
  assert.deepEqual(out.tokens.map((t) => t.id).sort(), ['lit', 'near', 'p'], 'le porteur de la torche est vu, pas celui derrière le pilier');
  assert.deepEqual(out.vision, { on: true, amb: 'dark', lights: [{ id: 'l1', kind: 'torch', bright: 20, dim: 20, tok: 'lit' }] }, 'ni la bougie éteinte, ni celle derrière le pilier');
  assert.ok(!JSON.stringify(out).includes('"dv"') && !JSON.stringify(out).includes('"open"'));
  assert.deepEqual([...decodeSight(out.sight, sq.n)], [...s.level]);
  // brouillard : seule la partie révélée de la vue part, et les jetons dessous restent cachés
  const rev = [...CELLS].map((_, i) => (i % 11 < 3 ? 'r' : 'h')).join('');
  const fogged = projectBoard(board, { full: false, mapData: { ...mapData, fog: { on: true, rev: rleEncode(rev) } }, sight: { level: s.level } });
  assert.deepEqual(fogged.tokens.map((t) => t.id), ['p']);
  assert.ok([...decodeSight(fogged.sight, sq.n)].every((v, i) => !v || i % 11 < 3));
  // vision activée sans vue calculable : on n'envoie jamais plus que les personnages
  assert.deepEqual(projectBoard(board, { full: false, mapData }).tokens.map((t) => t.id), ['p']);
  // MJ : tout, avec la vue et la lumière
  const gm = projectBoard(board, { full: true, mapData, sight: { level: s.level, lit: s.lit, eyes: s.eyes, ambient: s.ambient } });
  assert.equal(gm.tokens.length, 5);
  assert.equal(gm.vision.lights.length, 3);
  assert.ok(gm.sight && gm.lit && gm.amb === 'dark');
});

// ------------------------------------------------------------ temps de calcul
function bigMap(kind, orient, cols, rows, seed) {
  const g = { kind, cols, rows, n: cols * rows, cell: 10, orient, ox: 0, oy: 0 };
  let x = seed; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const a = new Array(g.n).fill('.');
  for (let i = 0; i < g.n; i++) { const c = i % cols, r = (i - c) / cols; if (c % 12 === 0 || r % 12 === 0) a[i] = rnd() < 0.15 ? '+' : '#'; else if (rnd() < 0.03) a[i] = '#'; }
  return { g, cells: a.join('') };
}
test('temps de calcul : grande carte (200 × 200), cases carrées et hexagones, six personnages et seize lumières', () => {
  const times = [];
  for (const [kind, orient] of [['square', 'flat'], ['hex', 'flat'], ['hex', 'pointy']]) {
    const { g, cells } = bigMap(kind, orient, 200, 200, 3);
    const tokens = [];
    for (let k = 0; k < 6; k++) { let i = (30 + k * 27) * g.cols + 25 + k * 26; while (cells[i] !== '.') i++; tokens.push({ id: `p${k}`, k: 'pc', name: `P${k}`, ...at(g, i), size: 'M' }); }
    const lights = tokens.map((t, k) => ({ id: `l${k}`, tok: t.id, kind: k % 2 ? 'torch' : 'lantern' }));
    for (let k = 0; k < 10; k++) lights.push({ id: `d${k}`, kind: 'daylight', ...at(g, (10 + k * 18) * g.cols + 100) });
    for (const ambient of ['dark', 'bright']) {
      const vision = normalizeVision({ on: true, ambient, lights }, {}, tokens);
      const t0 = performance.now();
      const s = computeSight({ g, cells, ft: 5, vision, tokens, dvOf: () => 60 });
      const ms = performance.now() - t0;
      times.push(`${kind}/${orient}/${ambient} ${ms.toFixed(1)} ms`);
      assert.ok(seenCount(s.level) > 50, 'le groupe voit quelque chose');
      assert.ok(ms < 1500, `${kind} ${ambient} : ${ms.toFixed(0)} ms`);
    }
  }
  // pire cas : plaine semée de piliers (la vue ne se ferme jamais) en lumière vive, 200 × 200
  for (const kind of ['square', 'hex']) {
    const g = { kind, cols: 200, rows: 200, n: 40000, cell: 10, orient: 'flat', ox: 0, oy: 0 };
    let x = 11; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    const cells = Array.from({ length: g.n }, () => (rnd() < 0.03 ? '#' : '.')).join('');
    const tokens = [0, 1, 2, 3, 4, 5].map((k) => ({ id: `p${k}`, k: 'pc', ...at(g, (20 + k * 30) * 200 + 20 + k * 30) }));
    const t0 = performance.now();
    const s = computeSight({ g, cells, ft: 5, vision: { on: true, ambient: 'bright', lights: [] }, tokens });
    const ms = performance.now() - t0;
    times.push(`piliers ${kind} ${ms.toFixed(1)} ms (${seenCount(s.level)} cases vues)`);
    assert.ok(ms < 3000, `piliers ${kind} : ${ms.toFixed(0)} ms`);
  }
  console.log(`# vision 200 × 200 : ${times.join(' · ')}`);
});

test('cohérence : la case d’un jeton et son centre (cellAt) suivent la grille de la carte', () => {
  const hx = gridInfo({ kind: 'hex', cols: 6, rows: 6, cell: 12, orient: 'pointy' });
  for (let i = 0; i < hx.n; i++) { const [x, y] = cellCenter(hx, i); assert.equal(cellAt(hx, x, y), i); }
});
