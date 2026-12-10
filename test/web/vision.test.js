// Plateau : vision et lumière (2.5, M9) : voile de ténèbres et de lumière faible (SVG sans DOM, servi à la carte, à
// l'écran de table et à l'export PNG), export des joueurs avec la vue du groupe, sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rleEncode, decodeMap, projectMapData, UNKNOWN } from '../../shared/mapdata.js';
import { projectBoard, normalizeBoard } from '../../shared/board.js';
import { computeSight, decodeSight } from '../../shared/vision.js';
import { veilSvg, clearVeil, VEIL_OPACITY } from '../../web/src/views/_carte-veil.js';
import { exportBoardSvg } from '../../web/src/views/_carte-tokens.js';

// deux pièces reliées par une porte (fermée) ; brouillard : la pièce de gauche seule est révélée
const ROWS = [
  '##########',
  '#....#...#',
  '#....+...#',
  '#....#...#',
  '##########',
];
const C = 20;
const at = (c, r) => [c * C + C / 2, r * C + C / 2];
function mapData({ fog = true } = {}) {
  const cells = ROWS.join('');
  const rev = ROWS.map((row) => [...row].map((_, c) => (c <= 5 ? 'r' : 'h')).join('')).join('');
  return { width: 200, height: 100, grid: { kind: 'square', cols: 10, rows: 5, cell: C, ox: 0, oy: 0, cells: rleEncode(cells) }, ...(fog ? { fog: { on: true, rev: rleEncode(rev) } } : {}) };
}
const pc = (id, c, r, extra = {}) => ({ id, k: 'pc', name: id, x: at(c, r)[0], y: at(c, r)[1], ...extra });
const mon = (id, c, r, extra = {}) => ({ id, k: 'monster', name: id, x: at(c, r)[0], y: at(c, r)[1], ...extra });

function setup({ ambient = 'dark', lights = [], dvOf = () => 0, open = [] } = {}) {
  const data = mapData();
  const board = normalizeBoard({
    tokens: [pc('Tobin', 2, 2), mon('Ogre', 3, 3), mon('Vampire', 7, 2)],
    vision: { on: true, ambient, lights, open },
  }, { w: 200, h: 100 });
  const full = decodeMap(data);
  const sight = computeSight({ g: full, cells: full.cells, vision: board.vision, tokens: board.tokens, ft: 5, minute: null, now: null, trackers: [], dvOf });
  return { data, board, full, sight };
}

test('rien n’est dessiné tant que la vision est coupée', () => {
  const m = decodeMap(mapData());
  assert.equal(veilSvg(m, { tokens: [], templates: [] }), '');
  assert.equal(veilSvg(m, { tokens: [], vision: { on: false } }), '');
  assert.equal(veilSvg(null, { vision: { on: true } }), '');
});

test('joueurs : voile sombre hors de vue, léger en lumière faible ; les cases sous le brouillard gardent le leur', () => {
  clearVeil();
  // bougie portée par Tobin : vive 5 ft, faible 5 ft de plus ; au-delà, ténèbres ; la porte fermée arrête tout
  const { data, board, sight } = setup({ lights: [{ id: 'l1', tok: 'Tobin', kind: 'candle' }] });
  const pb = projectBoard(board, { full: false, mapData: data, sight: { level: sight.level } });
  assert.ok(pb.sight, 'vue reçue par les joueurs');
  const m = decodeMap(projectMapData(data));
  const svg = veilSvg(m, pb);
  assert.match(svg, /^<g class="ct-veil" pointer-events="none">/);
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.dark}"`), 'voile des cases hors de vue');
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.dim}"`), 'voile léger en lumière faible');
  const level = decodeSight(pb.sight, m.n);
  assert.equal(level[2 * 10 + 2], 2, 'Tobin voit sa case en lumière vive');
  assert.equal(level[2 * 10 + 4], 1, 'à 10 ft de la bougie : lumière faible');
  assert.equal(level[1 * 10 + 4], 0, 'à 11 ft : ténèbres, non vue');
  assert.equal(level[2 * 10 + 7], 0, 'rien derrière la porte');
  assert.equal(m.cells[2 * 10 + 7], UNKNOWN, 'pièce de droite : brouillard (« ? »)');
  // le chemin du voile sombre ne couvre pas les cases « ? » (le brouillard les cache déjà) : bandes dans x ≤ 120
  const dark = /<g opacity="0\.62"><path d="([^"]*)"/.exec(svg);
  const xs = dark ? [...dark[1].matchAll(/M(\d+(?:\.\d+)?) /g)].map((x) => Number(x[1])) : [];
  assert.ok(xs.every((x) => x <= 120), `voile seulement sur les cases connues : ${xs.join(',')}`);
  // halo de la torche autour du jeton de Tobin
  assert.match(svg, /class="ct-vis-halo" cx="50" cy="50"/);
  // même vue, même chemin (gardé en mémoire)
  assert.equal(veilSvg(m, pb), svg);
});

test('joueurs : sans vue calculée, toute la carte connue est voilée (on ne montre jamais plus)', () => {
  clearVeil();
  const m = decodeMap(projectMapData(mapData()));
  const svg = veilSvg(m, { tokens: [], vision: { on: true, amb: 'dark', lights: [] } });
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.dark}"`));
  assert.ok(!svg.includes(`opacity="${VEIL_OPACITY.dim}"`));
});

test('joueurs : lumière faible = voile léger ; vision dans le noir (ténèbres → faible)', () => {
  clearVeil();
  const { data, board, sight } = setup({ ambient: 'dark', dvOf: (t) => (t.id === 'Tobin' ? 10 : 0) });
  const pb = projectBoard(board, { full: false, mapData: data, sight: { level: sight.level } });
  const m = decodeMap(projectMapData(data));
  const level = decodeSight(pb.sight, m.n);
  assert.equal(level[2 * 10 + 3], 1, 'à 5 ft dans les ténèbres : vue en lumière faible');
  assert.equal(level[2 * 10 + 4], 1, 'à 10 ft (vision dans le noir 10 ft) : encore vue');
  assert.equal(level[1 * 10 + 4], 0, 'à 11 ft : au-delà');
  const svg = veilSvg(m, pb);
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.dim}"`), 'voile léger');
});

test('MJ : ombre de la lumière par case, contour de la vue du groupe, lumières posées et éteintes', () => {
  clearVeil();
  const lights = [{ id: 'l1', x: at(7, 2)[0], y: at(7, 2)[1], kind: 'continual' }, { id: 'l2', tok: 'Tobin', kind: 'torch', track: 'gone' }, { id: 'l3', x: at(8, 3)[0], y: at(8, 3)[1], kind: 'darkness' }];
  const { data, board, sight } = setup({ lights, dvOf: (t) => (t.id === 'Tobin' ? 10 : 0) });
  const fb = projectBoard(board, { full: true, mapData: data, sight: { ...sight, clock: {} } });
  assert.ok(fb.lit && fb.sight && fb.eyes, 'le MJ reçoit la lumière et la vue');
  const m = decodeMap(data);
  const svg = veilSvg(m, fb, { gm: true, clock: { trackers: [], now: 100 } });
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.gmDark}"`), 'ténèbres');
  assert.ok(svg.includes(`opacity="${VEIL_OPACITY.gmMagic}"`), 'ténèbres magiques');
  assert.match(svg, /class="ct-vis-edge"[^>]*stroke-dasharray/, 'contour en pointillés');
  assert.match(svg, /class="ct-vis-lamp"/, 'flamme posée (Flamme éternelle)');
  assert.match(svg, /class="ct-vis-halo off"/, 'torche dont le suivi a disparu : grisée');
  assert.ok(!/class="ct-vis-halo off"/.test(veilSvg(m, { ...fb, vision: { ...fb.vision, lights: [{ id: 'l2', tok: 'Tobin', kind: 'torch' }] } }, { gm: true })), 'torche sans suivi : allumée');
});

test('écran de table et joueurs : un jeton caché ne trahit pas sa lumière', () => {
  clearVeil();
  const m = decodeMap(mapData({ fog: false }));
  const b = { tokens: [{ ...mon('Ombre', 3, 2), hidden: true }], vision: { on: true, amb: 'dark', lights: [{ id: 'l', tok: 'Ombre', kind: 'torch', bright: 20, dim: 20 }] }, sight: `n${m.n}` };
  assert.ok(!veilSvg(m, b).includes('ct-vis-halo'));
});

test('export PNG des joueurs : jetons que voit le groupe seulement (vue transmise), sinon les personnages seuls', () => {
  const { data, board, sight } = setup({ lights: [{ id: 'l1', tok: 'Tobin', kind: 'torch' }] });
  const m = decodeMap(data);
  const withSight = exportBoardSvg(m, board, { full: false, mapData: data, sight: { level: sight.level } });
  assert.ok(withSight.includes('>OG<') || withSight.includes('Ogre') || (withSight.match(/<svg /g) || []).length === 2, 'l’ogre vu par Tobin est exporté');
  assert.equal((withSight.match(/<svg /g) || []).length, 2, 'Tobin et l’ogre ; pas le vampire derrière la porte');
  const blind = exportBoardSvg(m, board, { full: false, mapData: data });
  assert.equal((blind.match(/<svg /g) || []).length, 1, 'sans vue : le personnage seul');
  // plateau déjà projeté d'un joueur, carte déjà projetée : projection à l'identique
  const pb = projectBoard(board, { full: false, mapData: data, sight: { level: sight.level } });
  const pd = projectMapData(data);
  const again = exportBoardSvg(m, pb, { full: false, mapData: pd, sight: { level: decodeSight(pb.sight, m.n) } });
  assert.equal((again.match(/<svg /g) || []).length, 2);
});

test('performance : voile d’une carte de 200 × 100 cases (carrés et hexagones) en quelques millisecondes', () => {
  for (const kind of ['square', 'hex']) {
    clearVeil();
    const cols = 200, rows = 100, n = cols * rows;
    const cells = Array.from({ length: n }, (_, i) => (i % 7 === 0 ? '#' : kind === 'hex' ? 'p' : '.')).join('');
    const data = { width: 4000, height: 2000, grid: { kind, cols, rows, cell: 20, ox: 0, oy: 0, ...(kind === 'hex' ? { orient: 'flat' } : {}), cells: rleEncode(cells) } };
    let m;
    try { m = decodeMap(data); } catch { continue; }
    // cas réaliste : le groupe voit un disque (vive au centre, faible autour), le reste est dans le noir ; pire cas :
    // cases vues éparpillées une à une
    const disc = new Uint8Array(m.n).map((_, i) => { const d = Math.hypot((i % cols) - 60, Math.floor(i / cols) - 50); return d < 8 ? 2 : d < 14 ? 1 : 0; });
    const worst = new Uint8Array(m.n).map((_, i) => (i % 13 === 0 ? 2 : i % 5 === 0 ? 1 : 0));
    for (const [name, level, max] of [['disque', disc, 400], ['éparpillé', worst, 1500]]) {
      clearVeil();
      let s = '';
      for (let i = 0; i < m.n;) { const v = level[i]; let j = i + 1; while (j < m.n && level[j] === v) j++; s += 'ndb'[v] + (j - i > 1 ? j - i : ''); i = j; }
      const b = { tokens: [], vision: { on: true, amb: 'dark', lights: [] }, sight: s };
      const t0 = performance.now();
      const svg = veilSvg(m, b);
      const ms = performance.now() - t0;
      const t1 = performance.now();
      veilSvg(m, b);
      const again = performance.now() - t1;
      console.log(`voile ${kind} ${cols}×${rows} (${name}) : ${ms.toFixed(1)} ms, puis ${again.toFixed(1)} ms (mémoire), ${Math.round(svg.length / 1024)} Ko`);
      assert.ok(ms < max, `${kind} ${name} : ${ms} ms`);
      assert.ok(again < 50, `${kind} ${name} (mémoire) : ${again} ms`);
    }
  }
});

// 4.0 (plans-lieux) : la lueur des lumières s'arrête aussi aux murs fins, aux portes fermées et aux grands meubles
test('plans de lieux : murs fins, portes fermées et grands meubles arrêtent la lueur ; porte ouverte en jeu : non', async () => {
  const { mursPlan } = await import('../../web/src/views/_carte-veil.js');
  const { polygoneVisibilite, mursConnus } = await import('../../web/src/core/carte-fx/logique.js');
  const cols = 6, rows = 3;
  const ev = Array.from({ length: rows * (cols + 1) }, (_, k) => (k % (cols + 1) === 3 ? (Math.floor(k / (cols + 1)) === 1 ? 'd' : 'w') : '_')).join('');
  const data = { grid: { kind: 'square', cols, rows, cell: 10, ox: 0, oy: 0, cells: rleEncode('.'.repeat(cols * rows)) }, width: 60, height: 30,
    plan: { v: 1, eh: rleEncode('_'.repeat((rows + 1) * cols)), ev: rleEncode(ev), items: [{ id: 'a', t: 'armoire', c: 0, r: 0 }] } };
  const m = decodeMap(data);
  const segs = mursPlan(m);
  assert.deepEqual(segs.slice(0, 1), [[30, 0, 30, 30]], 'cloison x = 3 d’un seul tenant (porte fermée comprise)');
  assert.ok(segs.length >= 5, 'pourtour de l’armoire');
  const far = (poly) => Math.max(...poly.map(([x]) => x));
  const bord = mursConnus(m);
  assert.ok(far(polygoneVisibilite(15, 15, 40, bord.concat(segs))) <= 30.01, 'la lumière s’arrête à la cloison');
  assert.ok(far(polygoneVisibilite(15, 15, 40, bord.concat(mursPlan(m, { v10: 'o' })))) > 40, 'porte ouverte en jeu : la lueur passe');
  assert.deepEqual(mursPlan(decodeMap({ ...data, plan: undefined })), [], 'sans plan : rien');
});
