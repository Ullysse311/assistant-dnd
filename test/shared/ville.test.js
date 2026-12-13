// 4.0 (chantier lieux-ville) : générateur de hameaux, villages, bourgs et villes (shared/ville.js, type « town » de
// shared/mapgen.js) : reproductible, rues reliées, chaque porte reliée au marché, aucun bâtiment sur une rue ni dans
// l'eau, lieux notables selon la taille, durée, autres générateurs inchangés, données validées et projetées, encres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData, hashSeed, GEN_TYPES, regenMerge } from '../../shared/mapgen.js';
import { decodeMap, encodeMap, validateMapData, projectMapData, gridInfo, cellAt, PROTECTED_KEYS } from '../../shared/mapdata.js';
import { genererVille, TAILLES_VILLE, DIM_VILLE, TYPES_LIEU, VARIANTES_LIEU, TAILLES_LIEU } from '../../shared/ville.js';
import { validerVille, projeterVille, VILLE_LIMITES } from '../../shared/ville-donnees.js';
import { ENCRES_VILLE, VARS_VILLE, MANIERES_TOIT, varsVille, encreVille, toutesEncresVille } from '../../shared/ville-encres.js';
import { toutesEncres } from '../../shared/encres.js';
import { niveauDe } from '../../shared/atlas.js';
import { SCHEMAS_DONNEES } from '../../server/schemas/index.js';

const U = 32;
const EAUX = ['aucune', 'riviere', 'cote'];
const ville = (taille, seed, eau = 'auto', enceinte = 'auto') => generate({ type: 'town', taille, seed, eau, enceinte, density: 0.5 });
/** Toutes les combinaisons essayées (taille × eau × 3 graines). */
const ESSAIS = TAILLES_VILLE.flatMap((t) => ['auto', ...EAUX].flatMap((e) => [1, 2, 3].map((s) => [t, `essai-${s}`, e])));

/** Cases atteignables à pied (4-voisinage) depuis le centre du marché, par le sol, les portes et les bois. */
function aPied(m) {
  const W = m.cols, H = m.rows, c = m.cells;
  const mk = m.ville.places[0].p;
  let x = 0, y = 0;
  for (let k = 0; k < mk.length; k += 2) { x += mk[k]; y += mk[k + 1]; }
  const n = mk.length / 2;
  const depart = Math.floor(y / n / U) * W + Math.floor(x / n / U);
  assert.equal(c[depart], '.', 'le centre du marché est une case de sol');
  const vu = new Uint8Array(W * H);
  const pile = [depart];
  vu[depart] = 1;
  while (pile.length) {
    const i = pile.pop(), cx = i % W, cy = (i - cx) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = cx + dx, Y = cy + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X;
      if (!vu[j] && '.+%'.includes(c[j])) { vu[j] = 1; pile.push(j); }
    }
  }
  return vu;
}
/** Points le long d'une ligne plate (unités de carte), tous les `pas`. */
function echantillons(p, pas = U / 3) {
  const out = [];
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / pas));
    for (let t = 0; t <= n; t++) out.push([ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n]);
  }
  return out;
}
const dedans = (x, y, p) => {
  let o = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
};
const centre = (p) => { let x = 0, y = 0; for (let k = 0; k < p.length; k += 2) { x += p[k]; y += p[k + 1]; } return [(2 * x) / p.length, (2 * y) / p.length]; };
function separes(A, B) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], n = [b[1] - a[1], a[0] - b[0]];
    const pa = A.map((p) => p[0] * n[0] + p[1] * n[1]), pb = B.map((p) => p[0] * n[0] + p[1] * n[1]);
    if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return true;
  }
  return false;
}
/** Polygone rentré vers son centre (facteur f). */
const rentre = (p, f) => { const [cx, cy] = centre(p); return p.map((v, k) => (k % 2 ? cy + (v - cy) * f : cx + (v - cx) * f)); };

test('ville : même graine et mêmes réglages → même ville ; autre graine → autre ville ; dimensions par taille', () => {
  assert.ok(GEN_TYPES.includes('town'));
  for (const t of TAILLES_VILLE) {
    const a = ville(t, 'graine-a'), b = ville(t, 'graine-a');
    assert.deepEqual(a, b, `${t} : reproductible`);
    assert.notEqual(hashSeed(ville(t, 'graine-b').cells), hashSeed(a.cells), `${t} : une autre graine change la ville`);
    assert.deepEqual([a.cols, a.rows], DIM_VILLE[t]);
    assert.equal(a.cells.length, a.cols * a.rows);
    assert.match(a.cells, /^[.#+~%]+$/, 'cases des souterrains seulement');
    assert.equal(a.gen.type, 'town');
    assert.equal(a.gen.taille, t);
    assert.ok(a.nom && a.ville.nom === a.nom, 'la ville a un nom');
  }
  // l'appel direct au générateur donne la même chose que mapgen
  const d = genererVille({ taille: 'bourg', cols: 112, rows: 84, density: 0.5, seed: 'graine-a', eau: 'auto', enceinte: 'auto', lang: 'fr' });
  assert.equal(d.cells, ville('bourg', 'graine-a').cells);
  // une taille inconnue retombe sur le village ; la langue change les noms, pas le plan
  assert.deepEqual([ville('cite', 'x').cols, ville('cite', 'x').rows], DIM_VILLE.village);
  const en = generate({ type: 'town', taille: 'ville', seed: 'graine-a', density: 0.5, lang: 'en' });
  assert.equal(en.cells, ville('ville', 'graine-a').cells, 'même plan en anglais');
  assert.notEqual(en.nom, ville('ville', 'graine-a').nom);
});

test('ville : rues reliées au marché, chaque porte reliée au marché et au dehors, aucune rue sur une case bâtie', () => {
  for (const [t, s, e] of ESSAIS) {
    const m = ville(t, s, e);
    const W = m.cols, H = m.rows;
    const vu = aPied(m);
    const at = (x, y) => { const cx = Math.floor(x / U), cy = Math.floor(y / U); return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx; };
    let n = 0, bati = 0;
    for (const r of m.ville.rues) {
      for (const [x, y] of echantillons(r.p)) {
        const i = at(x, y);
        if (i < 0 || m.cells[i] === '~') continue; // hors carte, ou gué sous un pont dessiné à part
        n++;
        if (m.cells[i] === '#') bati++;
        else assert.ok(vu[i], `${t}/${s}/${e} : la rue ${r.id} (k ${r.k}) est reliée au marché`);
      }
    }
    // un tracé qui frôle l'angle d'une case bâtie reste permis, jamais plus d'une rue sur cinq cents points
    assert.ok(bati <= n / 500, `${t}/${s}/${e} : ${bati} points de rue sur une case bâtie (sur ${n})`);
    for (const g of m.ville.portes) {
      const i = at(g.x, g.y);
      assert.ok(vu[i], `${t}/${s}/${e} : porte reliée au marché`);
      assert.ok('+.'.includes(m.cells[i]), 'une porte est une case ouverte');
    }
    if (m.ville.m === 'muraille' || m.ville.m === 'palissade') assert.ok(m.ville.portes.length >= 2, `${t}/${s}/${e} : au moins deux portes`);
    // le bord de la carte (les routes qui en viennent) est atteignable : on entre en ville
    let bord = false;
    for (let x = 0; x < W && !bord; x++) bord = vu[x] || vu[(H - 1) * W + x];
    for (let y = 0; y < H && !bord; y++) bord = vu[y * W] || vu[y * W + W - 1];
    assert.ok(bord, `${t}/${s}/${e} : une route mène au bord de la carte`);
  }
});

test('ville : aucun bâtiment sur une rue ni dans l’eau ; les places restent ouvertes', () => {
  for (const [t, s, e] of ESSAIS) {
    const m = ville(t, s, e);
    const W = m.cols;
    const bats = m.ville.bat.filter((b) => b.t !== 'halle').map((b) => {
      const xs = b.p.filter((_, k) => k % 2 === 0), ys = b.p.filter((_, k) => k % 2 === 1);
      return { p: rentre(b.p, 0.85), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
    for (const r of m.ville.rues) {
      for (const [x, y] of echantillons(r.p, 8)) {
        const b = bats.find((B) => x >= B.box[0] && y >= B.box[1] && x <= B.box[2] && y <= B.box[3] && dedans(x, y, B.p));
        assert.ok(!b, `${t}/${s}/${e} : la rue ${r.id} traverse un bâtiment (${Math.round(x / U)}, ${Math.round(y / U)})`);
      }
    }
    // aucun bâtiment n'en recouvre un autre (polygones convexes rentrés de 10 %, axes séparateurs)
    const conv = m.ville.bat.filter((b) => !b.t || b.t === 'logis').map((b) => { const q = rentre(b.p, 0.9); const P = []; for (let k = 0; k < q.length; k += 2) P.push([q[k], q[k + 1]]); return P; });
    for (let i = 0; i < conv.length; i++) for (let j = i + 1; j < conv.length; j++) assert.ok(separes(conv[i], conv[j]), `${t}/${s}/${e} : deux maisons l’une sur l’autre`);
    for (const b of m.ville.bat) {
      const [x, y] = centre(b.p);
      assert.ok(x > 0 && y > 0 && x < m.cols * U && y < m.rows * U, `${t}/${s}/${e} : bâtiment hors de la carte`);
      assert.notEqual(m.cells[Math.floor(y / U) * W + Math.floor(x / U)], '~', `${t}/${s}/${e} : bâtiment dans l’eau`);
    }
    const [mx, my] = centre(m.ville.places[0].p);
    assert.equal(m.ville.places[0].k, 'marche');
    assert.equal(m.cells[Math.floor(my / U) * W + Math.floor(mx / U)], '.', 'la place du marché est ouverte');
    // eau demandée → eau présente ; aucune → pas d'eau
    if (e === 'riviere') assert.ok(m.ville.ponts.length >= 1 && m.cells.includes('~'), `${t}/${s} : rivière et pont`);
    if (e === 'cote') assert.ok(m.cells.includes('~') && m.ville.e === 'cote', `${t}/${s} : côte`);
    if (e === 'aucune') assert.ok(!m.cells.includes('~'), `${t}/${s} : pas d’eau`);
  }
  // enceinte : muraille d'une ville, palissade possible d'un bourg, rien au hameau
  assert.equal(ville('ville', 'm1').ville.m, 'muraille');
  assert.ok(ville('ville', 'm1').ville.tours.length >= 4);
  assert.equal(ville('bourg', 'm1', 'auto', 'palissade').ville.m, 'palissade');
  assert.equal(ville('hameau', 'm1').ville.m, 'aucune');
  assert.equal(ville('village', 'm1', 'auto', 'aucune').ville.murs.length, 0);
  // champs autour des villages
  for (const t of ['hameau', 'village', 'bourg']) assert.ok(ville(t, 'm1').ville.champs.length >= 10, `${t} : des champs autour`);
});

test('ville : lieux notables selon la taille (repères prêts pour les intérieurs)', () => {
  const ATTENDU = { hameau: [3, ['taverne', 'maison']], village: [4, ['taverne', 'maison', 'boutique']], bourg: [9, ['taverne', 'maison', 'boutique', 'temple']], ville: [13, ['taverne', 'maison', 'boutique', 'temple']] };
  for (const [t, s, e] of ESSAIS) {
    const m = ville(t, s, e);
    const [min, types] = ATTENDU[t];
    assert.ok(m.lieux.length >= min, `${t}/${s}/${e} : ${m.lieux.length} lieux`);
    for (const ty of types) assert.ok(m.lieux.some((l) => l.lieu.type === ty), `${t}/${s}/${e} : un lieu « ${ty} »`);
    const ids = new Set();
    const graines = new Set();
    for (const l of m.lieux) {
      assert.ok(!ids.has(l.id)); ids.add(l.id);
      assert.ok(l.x > 0 && l.x < 1 && l.y > 0 && l.y < 1, 'position en fraction de la carte');
      const { type, variante, taille, graine, nom } = l.lieu;
      assert.ok(TYPES_LIEU.includes(type));
      assert.ok(VARIANTES_LIEU[type].includes(variante), `${type}/${variante}`);
      assert.ok(TAILLES_LIEU.includes(taille));
      assert.ok(typeof graine === 'string' && graine.length > 0 && !graines.has(graine)); graines.add(graine);
      assert.ok(!graine.includes(s), 'la graine d’un lieu ne trahit pas celle de la carte (repère révélé aux joueurs)');
      assert.ok(typeof nom === 'string' && nom.length > 1 && nom.length <= 160);
      // le repère est sur un bâtiment ou contre lui (jamais au milieu de l'eau)
      const i = Math.floor(l.y * m.rows) * m.cols + Math.floor(l.x * m.cols);
      assert.notEqual(m.cells[i], '~', `${t}/${s}/${e} : lieu « ${nom} » dans l’eau`);
    }
  }
  // château dans une ville murée
  assert.ok(ville('ville', 'essai-1').lieux.some((l) => l.lieu.type === 'chateau'));
});

// Sous la couverture V8 (NODE_V8_COVERAGE, passage de mutation QA3 de la Forge), le code instrumenté est plus lent :
// une mesure de temps n'y veut rien dire (le 13 déc. 2026, meilleur temps 115 ms au lieu de ~60, fichier écarté de QA3).
const SOUS_COUVERTURE = process.env.NODE_V8_COVERAGE ? 'mesure de temps sans objet sous la couverture V8' : false;

test('ville : moins de 100 ms pour une ville murée (meilleur temps à chaud ; médiane bornée même sous charge)', { skip: SOUS_COUVERTURE }, () => {
  // la suite tourne en parallèle sur une machine partagée : le meilleur des 7 essais mesure le coût du générateur, la
  // médiane (marge pour la charge des autres fichiers) attrape une régression grossière
  ville('ville', 'chauffe');
  const ts = [];
  for (let k = 0; k < 7; k++) { const t0 = performance.now(); ville('ville', `duree-${k}`, 'riviere', 'muraille'); ts.push(performance.now() - t0); }
  ts.sort((a, b) => a - b);
  assert.ok(ts[0] < 100, `meilleur ${ts[0].toFixed(1)} ms`);
  assert.ok(ts[3] < 250, `médiane ${ts[3].toFixed(1)} ms`);
});

test('ville : les autres générateurs restent identiques à graine égale (régions, mondes, donjons, grottes)', () => {
  // empreintes relevées sur integration/v4 (e575cc1) avant ce chantier
  const ATTENDU = { dungeon: 123816316, cave: 994373529, hex: 1117570566, world: 312002257 };
  for (const [type, h] of Object.entries(ATTENDU)) {
    const m = generate({ type, seed: 'lieux-ville', density: 0.5 });
    assert.equal(hashSeed(JSON.stringify({ c: m.cells, f: m.feat, l: m.labels, s: m.symbols, r: m.rooms, g: m.gen })), h, `${type} inchangé`);
  }
});

test('ville : données de carte validées, protégées, projetées pour les joueurs (seules les cases révélées)', () => {
  const m = ville('bourg', 'projection', 'riviere');
  assert.ok(PROTECTED_KEYS.includes('ville'));
  const data = modelToData(m, { fog: true });
  assert.ok(data.ville && !('lieux' in data), 'le dessin part dans la carte, les lieux deviennent des repères');
  validateMapData(data);
  assert.doesNotThrow(() => validerVille(data.ville));
  // aller-retour
  const back = decodeMap(data);
  assert.deepEqual(back.ville, m.ville);
  assert.deepEqual(encodeMap(back).ville, data.ville);
  // brouillard total : rien du dessin ; marché révélé : seulement ce qui y est
  const p0 = projectMapData(data);
  assert.ok(!p0.gen, 'la graine ne part jamais');
  const vide = p0.ville;
  assert.ok(!vide || (vide.bat.length === 0 && vide.rues.length === 0), 'tout caché : aucun bâtiment, aucune rue');
  const g = gridInfo({ kind: 'square', cols: m.cols, rows: m.rows, cell: m.cell });
  const [mx, my] = centre(m.ville.places[0].p);
  const rev = m.rev.split('');
  const c0 = cellAt(g, mx, my), cx = c0 % m.cols, cy = (c0 - cx) / m.cols;
  for (let y = cy - 8; y <= cy + 8; y++) for (let x = cx - 8; x <= cx + 8; x++) rev[y * m.cols + x] = 'r';
  const vue = projectMapData(modelToData({ ...m, rev: rev.join('') }, { fog: true }));
  assert.ok(vue.ville.bat.length > 0 && vue.ville.bat.length < m.ville.bat.length, 'quelques maisons, pas toutes');
  for (const b of vue.ville.bat) { const [x, y] = centre(b.p); assert.equal(rev[cellAt(g, x, y)], 'r', 'maison sur case révélée'); }
  for (const r of vue.ville.rues) for (let k = 0; k < r.p.length; k += 2) assert.equal(rev[cellAt(g, r.p[k], r.p[k + 1])], 'r', 'rue coupée au brouillard');
  // refus lisibles
  for (const bad of [{ t: 'cite' }, { rues: [{ id: 1, k: 9, w: 3, p: [0, 0, 1, 1] }] }, { bat: [{ p: [0, 0, 1] }] }, { champs: [{ k: 'riz', p: [0, 0, 1, 0, 1, 1] }] }, { bat: Array(VILLE_LIMITES.bat + 1).fill({ p: [0, 0, 1, 0, 1, 1] }) }]) {
    assert.throws(() => validerVille(bad), /ville/);
    assert.throws(() => validateMapData({ ...data, ville: bad }), /ville/);
  }
  assert.equal(projeterVille('n’importe quoi', () => true), null);
  assert.equal(projeterVille({ t: 'cite' }, () => true), null, 'une donnée illisible ne part pas');
});

test('ville : niveau « ville » dans l’atlas ; repère de lieu validé par le schéma', () => {
  const data = modelToData(ville('village', 'atlas'));
  assert.equal(niveauDe(data), 'city');
  assert.equal(niveauDe(modelToData(generate({ type: 'hex', seed: 'atlas', density: 0.5 }))), 'region', 'une région reste une région');
  const pin = SCHEMAS_DONNEES.pin;
  const lieu = { type: 'taverne', variante: 'auberge', taille: 'moyenne', graine: 'g-1', nom: 'Le Pot d’Étain', auto: true, ref: 'vl3' };
  assert.equal(pin.safeParse({ x: 0.4, y: 0.6, lieu }).success, true);
  assert.equal(pin.safeParse({ x: 0.4, y: 0.6 }).success, true, 'un repère ordinaire reste valable');
  assert.equal(pin.safeParse({ x: 0.4, y: 0.6, lieu: { ...lieu, type: 'donjon' } }).success, false, 'type de lieu inconnu refusé');
  assert.equal(pin.safeParse({ x: 0.4, y: 0.6, lieu: { ...lieu, taille: 'immense' } }).success, false, 'taille inconnue refusée');
  // chaque lieu généré passe le schéma
  for (const l of ville('ville', 'atlas').lieux) assert.equal(pin.safeParse({ x: l.x, y: l.y, lieu: { ...l.lieu, auto: true, ref: l.id } }).success, true, l.lieu.nom);
});

test('ville : une encre de ville par apparence, de jour et de nuit, complète et distincte', () => {
  const app = toutesEncres();
  const ev = toutesEncresVille();
  assert.equal(ev.length, app.length, 'autant d’encres de ville que d’encres de carte');
  const toits = new Set();
  const cles = Object.keys(ENCRES_VILLE.topo.jour);
  for (const { encre: e } of app) {
    const v = encreVille(e);
    assert.deepEqual(Object.keys(v).sort(), cles.slice().sort(), `${e.cle} : toutes les couleurs`);
    assert.ok(MANIERES_TOIT.includes(v.toit), `${e.cle} : manière de toit`);
    for (const k of cles) if (k !== 'toit' && k !== 'ombreForce') assert.match(v[k], /^#[0-9A-F]{6}$/i, `${e.cle} : ${k}`);
    const s = varsVille(e);
    for (const k of VARS_VILLE) assert.ok(s.includes(`--vl-${k}:`), `${e.cle} : --vl-${k}`);
    assert.ok(!/undefined|NaN/.test(s));
    toits.add(v.toitClair + v.toitOmbre + v.rue);
  }
  assert.equal(toits.size, app.length, 'chaque encre a ses toits (jamais une inversion)');
  assert.ok(Object.keys(ENCRES_VILLE).length >= 5);
});

test('ville : régénérer garde les retouches du MJ (étiquettes, cases repeintes) et donne le nouveau dessin', () => {
  const a = ville('village', 'regen-a');
  const cur = decodeMap(modelToData(a));
  cur.labels = [...cur.labels, { id: 'mj1', x: 64, y: 64, text: 'Planque des contrebandiers', size: 1 }];
  const i = cur.cells.indexOf('.');
  cur.cells = cur.cells.slice(0, i) + '#' + cur.cells.slice(i + 1);
  const next = ville('village', 'regen-b');
  const { m, kept } = regenMerge(cur, next, 'cells');
  assert.equal(kept.labels, 1);
  assert.ok(m.labels.some((l) => l.id === 'mj1'), 'étiquette du MJ gardée');
  assert.ok(!m.labels.some((l) => a.labels.some((x) => x.id === l.id && x.text === l.text) && !next.labels.some((x) => x.id === l.id)), 'les noms de l’ancienne ville partent');
  assert.equal(m.cells[i], '#', 'case repeinte gardée');
  assert.equal(m.ville.nom, next.ville.nom, 'nouveau dessin');
  assert.equal(m.gen.seed, 'regen-b');
  assert.equal(m.rev, 'h'.repeat(m.n), 'tout redevient caché aux joueurs');
});
