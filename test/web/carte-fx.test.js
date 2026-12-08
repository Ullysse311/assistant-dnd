// 3.1 (lot 6, carte vivante : VP8, VP29, VP31, VP32, VP33) : logique pure des effets, de la lumière et du relief, et
// non-fuite (rien d'une zone non révélée dans ce qui part au dessin), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FX_TYPES, FX_FORMES, RECETTES, choisirEffet, effetDuSort, effetDuGabarit, typeFx, formeDuGabarit, gabaritDeForme,
  fpsDe, ajusterQualite, particulesA, SEUILS, masqueVisible, cellulesVisibles, mursConnus, polygoneVisibilite, ombreJeton,
  cheminCases, dureePas, etatsAnimes, lumiereNormalisee, matriceRelief, inverser, appliquer, composer, decalageMur, borneRelief, reliefOmbre,
} from '../../web/src/core/carte-fx/logique.js';
import { decodeMap, projectMapData, UNKNOWN, cellAt } from '../../shared/mapdata.js';
import { projectBoard, normalizeTemplate, applyBoardOp, templateCells } from '../../shared/board.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { templatesSvg, tokenFace, tokensSvg } from '../../web/src/views/_carte-tokens.js';
import { veilSvg, cellulesVuesD, clearVeil } from '../../web/src/views/_carte-veil.js';

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const spell = (id) => SPELLS.find((s) => s.id === id);
const rle = (s) => s.replace(/(.)\1*/g, (m, c) => c + (m.length > 1 ? m.length : ''));

// crypte : salle de gauche révélée, salle de droite cachée (un mur intérieur et une colonne « secrète » au milieu)
const GRID = [
  '##########',
  '#....#...#',
  '#....#.#.#',
  '#....+...#',
  '##########',
];
const COLS = 10, ROWS = 5, S = 40;
function crypt() {
  const rev = GRID.map((row) => [...row].map((ch, c) => (c <= 5 ? 'r' : 'h')).join('')).join('');
  return { grid: { kind: 'square', cols: COLS, rows: ROWS, cell: S, ox: 0, oy: 0, cells: rle(GRID.join('')) }, width: COLS * S, height: ROWS * S, fog: { on: true, rev: rle(rev) } };
}
const center = (c, r) => [c * S + S / 2, r * S + S / 2];

test('effet choisi par type de dégâts et par forme ; type inconnu ou physique : effet neutre ; forme inconnue : rien', () => {
  for (const t of FX_TYPES) for (const f of FX_FORMES) {
    const e = choisirEffet({ type: t, forme: f });
    assert.equal(e.type, t);
    assert.equal(e.forme, f);
    assert.equal(e.recette, RECETTES[t]);
    assert.ok(e.duree > 300 && e.duree < 3000, `${t}/${f} : ${e.duree} ms`);
    assert.ok(e.nombre >= 20);
  }
  assert.equal(choisirEffet({ type: 'slashing', forme: 'cone' }).type, 'neutre');
  assert.equal(choisirEffet({ type: null, forme: 'sphere' }).type, 'neutre');
  assert.equal(choisirEffet({ type: 'fire', forme: 'blob' }), null);
  // secousse : explosions (sphère, cube) des types qui secouent ; jamais pour un rayon
  assert.equal(choisirEffet({ type: 'fire', forme: 'sphere' }).secousse, true);
  assert.equal(choisirEffet({ type: 'cold', forme: 'sphere' }).secousse, false);
  assert.equal(choisirEffet({ type: 'force', forme: 'rayon', projectiles: 3 }).secousse, false);
  assert.equal(choisirEffet({ type: 'thunder', forme: 'cone' }).secousse, true);
  // noms FR / EN
  assert.equal(typeFx('Feu'), 'fire');
  assert.equal(typeFx('Radiant'), 'radiant');
  assert.equal(typeFx('Contondant'), null);
  // gabarit du plateau → effet
  assert.equal(formeDuGabarit({ shape: 'line', ray: 3 }), 'rayon');
  assert.equal(formeDuGabarit({ shape: 'cube' }), 'cube');
  assert.equal(gabaritDeForme('rayon'), 'line');
  const g = effetDuGabarit({ shape: 'line', fx: 'force', ray: 3 });
  assert.equal(g.forme, 'rayon');
  assert.equal(g.projectiles, 3);
});

test('effet lu dans le sort (SRD, toute version) : Boule de feu, Projectile magique, Mains brûlantes, Éclair, Vague tonnante, Brume mortelle ; maison : forme + type', () => {
  assert.deepEqual(effetDuSort(spell('fireball')), { nom: 'Fireball', type: 'fire', forme: 'sphere', taille: 20, projectiles: 1 });
  const mm = effetDuSort(spell('magic-missile'));
  assert.equal(mm.forme, 'rayon');
  assert.equal(mm.type, 'force');
  assert.equal(mm.projectiles, 3);
  assert.deepEqual(effetDuSort(spell('burning-hands')), { nom: 'Burning Hands', type: 'fire', forme: 'cone', taille: 15, projectiles: 1 });
  const lb = effetDuSort(spell('lightning-bolt'));
  assert.equal(lb.forme, 'ligne');
  assert.equal(lb.taille, 100);
  assert.equal(lb.type, 'lightning');
  assert.equal(effetDuSort(spell('thunderwave')).forme, 'cube');
  assert.equal(effetDuSort(spell('thunderwave')).type, 'thunder');
  assert.equal(effetDuSort(spell('cloudkill')).type, 'poison');
  assert.equal(effetDuSort(spell('cone-of-cold')).type, 'cold');
  const sr = effetDuSort(spell('scorching-ray'));
  assert.equal(sr.forme, 'rayon');
  assert.equal(sr.projectiles, 3);
  assert.equal(sr.type, 'fire');
  // texte français (autre version de règles) et sort maison
  assert.deepEqual(effetDuSort({ n: 'Souffle glacé', d: 'Chaque créature dans un cône de 9 mètres subit 4d6 dégâts de froid.' }), { nom: 'Souffle glacé', type: 'cold', forme: 'cone', taille: 30, projectiles: 1 });
  assert.deepEqual(effetDuSort({ name: 'Pluie acide', shape: 'cube', damageType: 'acid', size: 20 }), { nom: 'Pluie acide', type: 'acid', forme: 'cube', taille: 20, projectiles: 1 });
  assert.equal(effetDuSort({ n: 'Lumière', d: 'You touch one object.' }), null);
  // tout le SRD : jamais d'erreur ; chaque sort à zone ou à projectiles reconnu a une forme connue
  let zones = 0;
  for (const s of SPELLS) { const e = effetDuSort(s); if (e?.forme) { zones++; assert.ok(FX_FORMES.includes(e.forme), s.id); } }
  assert.ok(zones >= 40, `${zones} sorts à effet`);
  // versions de règles dont le texte ne donne pas la zone : le type seul (le MJ choisit la forme) ; « a trio of darts »
  assert.deepEqual(effetDuSort({ n: 'Cone of Cold', d: 'Frigid cold blasts from your hands. Each creature in the area takes 8d8 cold damage.' }), { nom: 'Cone of Cold', type: 'cold', forme: null, taille: null, projectiles: 1 });
  const trio = effetDuSort({ n: 'Magic Missile', d: 'A trio of glowing darts of magical force unerringly strike the targets, each dealing 1d4+1 force damage.' });
  assert.equal(trio.forme, 'rayon'); assert.equal(trio.projectiles, 3); assert.equal(trio.type, 'force');
  for (const rs of ['srd51', 'a5e', 'bfrd']) {
    const L = JSON.parse(fs.readFileSync(new URL(`../../web/data/rulesets/${rs}/srd-sorts.json`, import.meta.url), 'utf8'));
    let n = 0;
    for (const s of L) { const e = effetDuSort(s); if (e) { n++; assert.ok(e.forme === null || FX_FORMES.includes(e.forme), `${rs} ${s.id}`); } }
    assert.ok(n >= 20, `${rs} : ${n} sorts à effet`);
  }
});

test('qualité adaptée : sous 50 i/s deux fenêtres → basse ; sous 28 deux fenêtres → fixe (gardée) ; ≥ 57 six fenêtres → haute', () => {
  assert.equal(fpsDe([0, 16.7, 33.4, 50.1, 66.8]), 59.9);
  assert.equal(fpsDe([0, 10]), null);
  let q = { niveau: 'haute', bas: 0, haut: 0 };
  q = ajusterQualite(q, 58); assert.equal(q.niveau, 'haute');
  q = ajusterQualite(q, 45); assert.equal(q.niveau, 'haute', 'une fenêtre lente ne suffit pas');
  q = ajusterQualite(q, 44); assert.equal(q.niveau, 'basse');
  for (let k = 0; k < SEUILS.fenetresHaut - 1; k++) { q = ajusterQualite(q, 60); assert.equal(q.niveau, 'basse', 'hystérésis'); }
  q = ajusterQualite(q, 60); assert.equal(q.niveau, 'haute');
  q = ajusterQualite(ajusterQualite(q, 40), 40); assert.equal(q.niveau, 'basse');
  q = ajusterQualite(ajusterQualite(q, 20), 22); assert.equal(q.niveau, 'fixe');
  q = ajusterQualite(ajusterQualite(q, 60), 60); assert.equal(q.niveau, 'fixe', 'version fixe gardée pour la séance');
  const e = choisirEffet({ type: 'fire', forme: 'sphere' });
  assert.equal(particulesA(e, 'haute'), e.nombre);
  assert.ok(particulesA(e, 'basse') < e.nombre / 2 + 1);
  assert.equal(particulesA(e, 'fixe'), 0);
});

test('ombres et lumière : seulement les murs connus du joueur (une case « ? » ne fait jamais d’ombre)', () => {
  const full = decodeMap(crypt());
  const player = decodeMap(projectMapData(crypt()));
  // la colonne secrète (7, 2) est un mur dans la salle cachée : connue du MJ, « ? » pour le joueur
  assert.equal(full.cells[2 * COLS + 7], '#');
  assert.equal(player.cells[2 * COLS + 7], UNKNOWN);
  const segFull = mursConnus(full), segPl = mursConnus(player);
  assert.ok(segFull.length > segPl.length);
  const pillar = (segs) => segs.some(([x0, y0, x1, y1]) => (x0 === x1 && (x0 === 7 * S || x0 === 8 * S) && Math.min(y0, y1) < 3 * S && Math.max(y0, y1) > 2 * S) || (y0 === y1 && (y0 === 2 * S || y0 === 3 * S) && Math.min(x0, x1) < 8 * S && Math.max(x0, x1) > 7 * S));
  assert.ok(pillar(segFull), 'le MJ voit l’ombre de la colonne');
  assert.ok(!pillar(segPl), 'le joueur : aucune arête de la colonne cachée');
  for (const [x0, y0, x1, y1] of segPl) for (const [x, y] of [[x0, y0], [x1, y1]]) assert.ok(x <= 6 * S + 0.01 || y === 0 || y === ROWS * S, `segment du joueur dans la salle cachée : ${x0},${y0}→${x1},${y1}`);
  // polygone éclairé : un mur coupe la lumière (la lumière de la salle de gauche ne passe pas le mur du x = 5)
  const [lx, ly] = center(2, 2);
  const poly = polygoneVisibilite(lx, ly, S * 6, segPl);
  assert.ok(poly.length >= 48);
  const dedans = (pts, [px, py]) => { let v = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) v = !v; } return v; };
  assert.ok(dedans(poly, center(3, 2)), 'la salle de la torche est éclairée');
  assert.ok(!dedans(poly, center(6, 1)) && !dedans(poly, [6 * S + 4, 2 * S + 4]), 'la lumière s’arrête au mur (x = 5)');
  assert.ok(dedans(poly, center(5, 3)), 'elle passe la porte');
  // ombre d'un jeton : à l'opposé de la lumière, rien si la lumière est dans le jeton
  const sh = ombreJeton(0, 0, 100, 0, 10, 50);
  assert.equal(sh.length, 4);
  assert.ok(sh.every(([x]) => x > 90));
  assert.equal(ombreJeton(100, 0, 100, 0, 10, 50), null);
});

test('aucune fuite : cases d’effet, gabarits, voile et lumière ne touchent jamais une case non révélée', () => {
  const data = crypt();
  const player = decodeMap(projectMapData(data));
  const mask = masqueVisible(player, { gm: false });
  for (let i = 0; i < player.n; i++) if (mask[i]) assert.notEqual(player.cells[i], UNKNOWN);
  assert.equal(mask[2 * COLS + 7], 0);
  const gm = masqueVisible(decodeMap(data), { gm: true });
  assert.equal(gm[2 * COLS + 7], 1);
  // vision active : seules les cases vues
  const sight = new Uint8Array(player.n); sight[COLS + 1] = 2;
  const ms = masqueVisible(player, { sight });
  assert.equal(ms.reduce((a, b) => a + b, 0), 1);
  // un gabarit posé dans la salle cachée n'est pas envoyé au joueur ; un gabarit à cheval l'est (découpé au dessin)
  const [hx, hy] = center(7, 2);
  const [lx, ly] = center(2, 2);
  const board = { tokens: [], templates: [
    { id: 'cache', shape: 'sphere', x: hx, y: hy, size: 5, fx: 'fire', sp: 'Canari secret' },
    { id: 'vu', shape: 'sphere', x: lx, y: ly, size: 10, fx: 'cold' },
  ] };
  const pb = projectBoard(board, { full: false, mapData: data });
  assert.deepEqual(pb.templates.map((t) => t.id), ['vu']);
  assert.ok(!JSON.stringify(pb).includes('Canari'));
  const gb = projectBoard(board, { full: true, mapData: data });
  assert.equal(gb.templates.length, 2);
  // cases d'effet du joueur : seulement celles qu'il voit
  const cells = templateCells(player, pb.templates[0], pb);
  assert.deepEqual(cellulesVisibles(cells, mask), cells.filter((i) => player.cells[i] !== UNKNOWN));
  // dessin des gabarits du joueur : découpé aux cases vues ; le chemin de découpe ne couvre aucune case cachée
  const clip = cellulesVuesD(player, pb, false);
  const svg = templatesSvg(player, pb.templates, { board: pb, clip, clipId: 'k' });
  assert.match(svg, /clip-path="url\(#k\)"/);
  const xs = [...clip.matchAll(/M([\d.]+) /g)].map((m) => Number(m[1]));
  assert.ok(xs.every((x) => x < 6 * S), 'aucune bande de découpe dans la salle cachée');
  // le SVG du joueur ne contient ni le nom du gabarit caché ni rien de la colonne secrète
  const map = mapSvg(player, { key: 'p', view: 'player' });
  assert.ok(!map.includes('Canari'));
  // voile et lueurs : une torche du joueur ne s'étend pas dans la salle cachée (lueur découpée aux cases vues)
  clearVeil();
  const vb = { tokens: [{ id: 't', k: 'pc', name: 'Tobin', x: lx, y: ly, size: 'M' }], templates: [], ft: 5, vision: { on: true, amb: 'dark', lights: [{ id: 'l', kind: 'torch', bright: 20, dim: 20, tok: 't' }] }, sight: null };
  const v = veilSvg(player, vb, { key: 'z' });
  assert.match(v, /cv-lumiere/);
  assert.match(v, /clip-path="url\(#cv-vu-z\)"/);
});

test('déplacement case par case : chemin borné, sous 0,6 s ; carrés et hexagones', () => {
  const m = decodeMap(crypt());
  const a = { x: center(1, 1)[0], y: center(1, 1)[1] }, b = { x: center(4, 3)[0], y: center(4, 3)[1] };
  const p = cheminCases(m, a, b);
  assert.deepEqual(p[p.length - 1], b);
  assert.ok(p.length >= 3 && p.length <= 10);
  for (let k = 1; k < p.length; k++) assert.ok(Math.hypot(p[k].x - p[k - 1].x, p[k].y - p[k - 1].y) <= S * 1.5, 'pas d’une case au plus');
  assert.ok(dureePas(p.length) * p.length < 600);
  assert.ok(dureePas(40) * Math.min(40, 10) < 600);
  assert.deepEqual(cheminCases(m, a, { x: a.x + 3, y: a.y }), [{ x: a.x + 3, y: a.y }]);
  const hex = decodeMap({ grid: { kind: 'hex', orient: 'flat', cols: 8, rows: 6, cell: 20, ox: 0, oy: 0, cells: 'p48' }, width: 260, height: 220 });
  const h0 = { x: 20, y: 20 }, h1 = { x: 200, y: 150 };
  const ph = cheminCases(hex, h0, h1);
  assert.ok(ph.length >= 3);
  assert.ok(ph.every((q) => cellAt(hex, q.x, q.y) >= 0));
});

test('jetons vivants : états animés seulement ceux reçus (un état caché n’est pas dans la projection) ; dessin et version fixe', () => {
  assert.deepEqual(etatsAnimes({ conditions: ['poisoned', 'invisible'], conc: true }), ['poison', 'invisible', 'concentration']);
  assert.deepEqual(etatsAnimes({ conditions: ['prone'] }), []);
  assert.deepEqual(etatsAnimes({ conditions: [], mon: { conc: { spell: 'Hold Person' } } }), ['concentration']);
  assert.deepEqual(etatsAnimes(null), []);
  const face = tokenFace({ k: 'pc', name: 'Tobin' }, { etats: ['poison', 'concentration'], turn: true, portrait: { svg: '<svg class="pt-svg" viewBox="0 0 64 64"><rect/></svg>' }, uid: 'x1' });
  assert.match(face, /cv-et-poison/);
  assert.match(face, /cv-orbite/);
  assert.match(face, /cv-tour/);
  assert.match(face, /<clipPath id="cv-pc-x1">/);
  assert.match(face, /<svg x="9" y="9" width="82" height="82" class="pt-svg"/);
  assert.ok(!tokenFace({ k: 'pc', name: 'X' }, { portrait: { img: '"><script>' }, uid: 'u' }).includes('<script>'), 'adresse échappée');
  const tv = tokensSvg(decodeMap(crypt()), [{ id: 'a', k: 'monster', name: 'Ogre', x: 60, y: 60, size: 'M', combatantId: 'c1' }], () => ({}), { debout: 1.35 });
  assert.match(tv, /cv-debout/);
  assert.match(tv, /data-sel="combattant:c1"/);
});

test('teinte du monde : lecture tolérante (absente, illisible, forme v1 de monde-atlas)', () => {
  assert.deepEqual(lumiereNormalisee(undefined), { moment: null, meteo: null, teinte: null });
  assert.deepEqual(lumiereNormalisee('nuit'), { moment: null, meteo: null, teinte: null });
  assert.deepEqual(lumiereNormalisee({ v: 1, actif: false, moment: 'nuit' }).teinte, null);
  assert.equal(lumiereNormalisee({ moment: 'jour' }).teinte, null);
  const n = lumiereNormalisee({ moment: 'night' });
  assert.equal(n.moment, 'nuit');
  assert.ok(n.teinte.opacite <= 0.18);
  const v1 = lumiereNormalisee({ v: 1, actif: true, moment: 'crepuscule', voile: { r: 200, g: 90, b: 50, a: 0.3 }, effet: { genre: 'pluie', force: 0.5 } });
  assert.equal(v1.meteo, 'pluie');
  assert.deepEqual(v1.teinte, { couleur: 'rgb(200 90 50)', opacite: 0.18 });
  assert.equal(lumiereNormalisee({ meteo: { precip: { kind: 'snow' } } }).meteo, 'neige');
});

test('relief : matrice inversible (les outils restent exacts), murs qui montent à l’écran, bornes, relief ombré des régions', () => {
  for (const [t, r] of [[42, 0], [30, 35], [55, -120]]) {
    const M = composer([2, 0, 0, 2, 15, -7], matriceRelief(t, r, 200, 120));
    const I = inverser(M);
    for (const [x, y] of [[0, 0], [123.4, 56.7], [400, 240]]) {
      const [sx, sy] = appliquer(M, x, y);
      const [bx, by] = appliquer(I, sx, sy);
      assert.ok(Math.abs(bx - x) < 1e-6 && Math.abs(by - y) < 1e-6);
    }
  }
  const d = decalageMur(42, 0);
  assert.equal(d.dx, 0);
  assert.ok(d.dy < -0.8 && d.dy > -1);
  const d2 = decalageMur(42, 90);
  assert.ok(d2.dx < -0.8 && Math.abs(d2.dy) < 1e-3);
  assert.deepEqual(borneRelief(10, 190), { t: 22, r: -170 });
  assert.equal(inverser([0, 0, 0, 0, 0, 0]), null);
  const reg = decodeMap({ grid: { kind: 'hex', orient: 'flat', cols: 6, rows: 4, cell: 20, ox: 0, oy: 0, cells: 'wwppmmwwppmmwwhhmmwwhhmm' }, width: 200, height: 160 });
  const o = reliefOmbre(reg);
  assert.ok(o.clair.length + o.ombre.length > 0);
  assert.ok(o.clair.every((i) => 'phm'.includes(reg.cells[i])));
  // en relief, la carte gagne ses murs en volume (variables posées par la scène) ; sans relief, rien
  const m = decodeMap(crypt());
  assert.match(mapSvg(m, { key: 'r', view: 'full', relief: true }), /cv-murs3d[\s\S]*var\(--cv-dy/);
  assert.ok(!mapSvg(m, { key: 'r2', view: 'full' }).includes('cv-murs3d'));
});

test('gabarit de sort : type, nom (texte nettoyé) et rayon gardés par le serveur ; sol du plateau', () => {
  const t = normalizeTemplate({ id: 'abc', shape: 'line', x: 10, y: 10, size: 60, fx: 'force', sp: 'Magic\u0000 Missile', ray: 3 });
  assert.equal(t.fx, 'force');
  assert.equal(t.sp, 'Magic Missile');
  assert.ok(!t.sp.includes(String.fromCharCode(0)));
  assert.equal(t.ray, 3);
  assert.equal(normalizeTemplate({ id: 'abd', shape: 'sphere', x: 1, y: 1, size: 20, fx: 'banane', ray: 4 }).fx, undefined);
  assert.equal(normalizeTemplate({ id: 'abe', shape: 'sphere', x: 1, y: 1, size: 20, ray: 4 }).ray, undefined, 'rayon : ligne seulement');
  const b = applyBoardOp({ tokens: [], templates: [] }, { op: 'settings', sol: 'bois' }, { full: true });
  assert.equal(b.sol, 'bois');
  assert.throws(() => applyBoardOp({ tokens: [], templates: [] }, { op: 'settings', sol: 'lave' }, { full: true }));
  assert.equal(projectBoard(b, { full: false }).sol, 'bois');
  // le motif choisi arrive au dessin
  const m = decodeMap(crypt());
  assert.match(mapSvg(m, { key: 's', view: 'full', sol: 'bois' }), /id="s-sol"/);
});
