// 4.0 (cartes-montagnes) : le relief dessiné des régions et du monde. Pics posés sur les chaînes (les plus hauts au cœur),
// de l'arrière vers l'avant, jamais sur l'eau, un nom, un symbole, une rivière ou une route ; même graine → même dessin ;
// chaque encre a sa manière (ombrage en topo, profils ailleurs), sans contour noir ; légende ; temps de calcul.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap } from '../../shared/mapdata.js';
import { encreDe, toutesEncres } from '../../shared/encres.js';
import { graine } from '../../shared/cartographie.js';
import { champRelief, formesRelief, echantillon, horizon, distanceInterieure, ordonnee, LUMIERE } from '../../shared/relief.js';
import { champsTerrains, regionSvg } from '../../web/src/views/_carte-region-dessin.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { legende, habillageHtml } from '../../web/src/views/_carte-habillage.js';
import { maniereRelief } from '../../web/src/views/_carte-relief.js';

const modele = (p) => { const m = decodeMap(modelToData(generate(p), { fog: false })); m.fogOn = false; return m; };
const REGION = { type: 'hex', cols: 24, rows: 18, seed: 'grimoire' };
const MONDE = { type: 'world', cols: 40, rows: 28, seed: 'grimoire' };

/** Relief d'une carte, calculé comme le dessin (mêmes graines, rivières en couloirs). */
function relief(m, o = {}) {
  const sd = graine(`${m.gen?.seed}|region`);
  const F = champsTerrains(m, sd);
  const R = champRelief(F, sd, {});
  const formes = formesRelief(F, R, { sd, W: m.width, H: m.height, ...o });
  return { sd, F, R, formes };
}

test('distance intérieure exacte ; le bord de la carte n’est pas une limite', () => {
  const n = 9, masque = new Uint8Array(n * n).fill(1);
  for (let i = 0; i < n; i++) { masque[i] = 0; masque[(n - 1) * n + i] = 0; masque[i * n] = 0; masque[i * n + n - 1] = 0; }
  const d = distanceInterieure(masque, n, n);
  assert.equal(d[4 * n + 4], 4);
  assert.equal(d[0], 0);
  assert.ok(Math.abs(d[2 * n + 3] - 2) < 1e-6);
  // dehors seulement sur la première ligne : la distance croît jusqu'au bord opposé
  const m2 = new Uint8Array(n * n).fill(1); for (let i = 0; i < n; i++) m2[i] = 0;
  assert.equal(distanceInterieure(m2, n, n)[(n - 1) * n + 4], n - 1);
});

test('pics sur les chaînes : dans les montagnes, plus hauts au cœur qu’aux contreforts', () => {
  for (const p of [REGION, { type: 'hex', cols: 48, rows: 36, seed: 'sommets' }]) {
    const m = modele(p);
    const { F, R, formes } = relief(m);
    const pics = formes.filter((f) => f.t === 'm');
    assert.ok(pics.length >= 10, `${p.seed} : ${pics.length} pics`);
    for (const f of pics) assert.ok(echantillon(F, F.ch.m, f.x, f.yb) >= 0.45, `pic hors des montagnes en ${f.x},${f.yb}`);
    // pas une grille de triangles identiques : des tailles graduées
    const hs = pics.map((f) => f.h).sort((a, b) => a - b);
    assert.ok(hs[hs.length - 1] > hs[0] * 1.8, 'tailles graduées');
    // les plus hauts sur l'axe de la chaîne
    const cœur = pics.filter((f) => echantillon(R, R.coeur, f.x, f.yb) > 0.55), bord = pics.filter((f) => echantillon(R, R.coeur, f.x, f.yb) < 0.3);
    if (cœur.length && bord.length) {
      const moy = (l) => l.reduce((s, f) => s + f.h, 0) / l.length;
      assert.ok(moy(cœur) > moy(bord) * 1.2, `cœur ${moy(cœur).toFixed(1)} contre bord ${moy(bord).toFixed(1)}`);
    }
    // l'altitude suit : plus haute sous les pics du cœur que dans la plaine
    const plaine = [];
    for (let k = 0; k < R.nx * R.ny; k += 7) if (F.ch.p[k] > 0.9) plaine.push(R.H[k]);
    const hPlaine = plaine.reduce((s, v) => s + v, 0) / Math.max(1, plaine.length);
    for (const f of cœur) assert.ok(echantillon(R, R.H, f.x, f.yb) > hPlaine, 'altitude du cœur au-dessus de la plaine');
  }
});

test('de l’arrière vers l’avant : formes triées par base, horizon des formes de devant', () => {
  const { formes } = relief(modele(REGION));
  for (let i = 1; i < formes.length; i++) assert.ok(formes[i].yb >= formes[i - 1].yb, 'ordre de dessin');
  // horizon flottant : en chaque échantillon, le plus haut profil des formes posées devant (après elle)
  let vus = 0;
  formes.forEach((f, k) => {
    if (!f.masque || vus > 60) return;
    vus++;
    const { i0, dx, E } = f.masque;
    for (let j = 0; j < E.length; j += 3) {
      const x = (i0 + j) * dx;
      let h = Infinity;
      for (let q = k + 1; q < formes.length; q++) { const g = formes[q]; if (x >= g.x0 && x <= g.x1) h = Math.min(h, ordonnee(g.top, x)); }
      const e = horizon(f, x);
      assert.ok(h === Infinity ? e === Infinity : Math.abs(e - h) < 1e-3, `horizon en ${x.toFixed(1)} : ${e} contre ${h}`);
    }
  });
  assert.ok(vus > 0, 'des formes se cachent les unes les autres');
});

test('jamais sur l’eau, un nom, un symbole, une rivière ou une route', () => {
  const m = modele(REGION);
  const sd = graine(`${m.gen?.seed}|region`);
  const F = champsTerrains(m, sd);
  const R = champRelief(F, sd, {});
  const S = F.S;
  // un nom au milieu du plus grand massif, une rivière qui le traverse
  let best = -1, bx = 0, by = 0;
  for (let j = 0; j < F.ny; j++) for (let i = 0; i < F.nx; i++) if (R.coeur[j * F.nx + i] > best) { best = R.coeur[j * F.nx + i]; bx = i * F.pas; by = j * F.pas; }
  const nom = { x: bx - S, y: by - S * 0.3, w: S * 2, h: S * 0.6 };
  const riviere = []; for (let t = 0; t <= 40; t++) riviere.push([bx + S * 1.5, by - S * 3 + (t * S * 6) / 40]);
  const formes = formesRelief(F, R, { sd, W: m.width, H: m.height, obstacles: [nom], couloirs: riviere });
  assert.ok(formes.length > 0);
  for (const f of formes) {
    assert.ok(!(f.x0 < nom.x + nom.w && f.x1 > nom.x && f.ya < nom.y + nom.h && f.yb > nom.y), 'aucune forme sur le nom');
    // la rivière passe à côté ou devant : jamais un de ses points dans la silhouette d'un pic
    for (const [x, y] of riviere) if (x >= f.x0 && x <= f.x1 && y <= f.yb) assert.ok(y < ordonnee(f.top, x), 'rivière jamais sous une silhouette');
    assert.ok(echantillon(F, F.ch.w, f.ax, f.ya) < 0.3 && echantillon(F, F.ch.w, f.x0, f.yb) < 0.3 && echantillon(F, F.ch.w, f.x1, f.yb) < 0.3, 'jamais sur l’eau');
  }
});

test('rendu : les noms de la région, symboles et rivières restent dégagés dans le dessin réel', () => {
  const m = modele(REGION);
  const e = encreDe('enseigne', 'jour');
  const svg = mapSvg(m, { key: 'mont-noms', view: 'full', encre: e });
  assert.match(svg, /class="c4-rel-f"/);
  // le relief se dessine au-dessus des rivières (elles passent entre les pics), sous les noms
  const iRiv = svg.indexOf('class="c4-riv"'), iRel = svg.indexOf('class="c4-rel-f"'), iNom = svg.search(/class="c4-et/);
  assert.ok(iRiv >= 0 && iRiv < iRel, 'rivières sous le relief');
  assert.ok(iNom > iRel, 'noms au-dessus du relief');
});

test('même graine → même relief ; graine du dessin séparée (le générateur ne change pas)', () => {
  const a = modele(REGION), b = modele(REGION);
  assert.deepEqual(Array.from(a.cells), Array.from(b.cells));
  const fa = relief(a).formes.map((f) => [f.t, f.x, f.yb, f.w, f.h]), fb = relief(b).formes.map((f) => [f.t, f.x, f.yb, f.w, f.h]);
  assert.deepEqual(fa, fb);
  for (const { encre: e } of toutesEncres()) {
    // (deux clés de cache : le second dessin est recalculé ; la clé ne nomme que les identifiants des traits doublés)
    const ra = regionSvg(a, e, { key: 'rep-a' }), rb = regionSvg(b, e, { key: 'rep-b' });
    assert.equal(ra.fond, rb.fond, `${e.cle} : fond identique`);
    assert.equal(ra.dessus.replaceAll('rep-a', 'rep-b'), rb.dessus, `${e.cle} : dessus identique`);
  }
  // une autre graine donne un autre relief
  const c = modele({ ...REGION, seed: 'autre' });
  assert.notDeepEqual(relief(c).formes.map((f) => [f.x, f.yb]), fa.map((f) => [f[1], f[2]]));
});

test('chaque encre a sa manière, jour et nuit, sans contour noir ni tampon', () => {
  const m = modele(REGION);
  for (const { encre: e } of toutesEncres()) {
    const M = maniereRelief(e);
    const { fond, dessus } = regionSvg(m, e, { key: 'man' });
    assert.ok(!/NaN|undefined/.test(fond + dessus), `${e.cle} : pas de NaN`);
    // aucun noir pur ni ancien tampon de montagne
    assert.ok(!/(fill|stroke):\s*#000(000)?\b|(fill|stroke)="#000(000)?"/i.test(dessus), `${e.cle} : pas de noir pur`);
    assert.ok(!/c4-mont-o|c4-coll\b|taupin/.test(fond + dessus), `${e.cle} : plus de tampon`);
    if (M.formes) {
      assert.match(dessus, /class="c4-rel-f"/, `${e.cle} : sommets dessinés`);
      // versant à l'ombre : lavis (peinture, carnet, codex) ou hachures qui suivent la pente (taille-douce)
      assert.match(dessus, M.sol === 'hachures' ? /class="c4-mont-d c4-rel-h"/ : /class="c4-rel-o cv-ombre"/, `${e.cle} : versant à l'ombre`);
    } else {
      assert.match(fond, /class="c4-imhof cv-ombre cv-clair"/, `${e.cle} : relief ombré`);
      assert.match(fond, /class="c4-niv"/, `${e.cle} : quelques courbes`);
    }
  }
  // une seule lumière, au nord-ouest (le haut à gauche de la carte)
  assert.ok(LUMIERE[0] < 0 && LUMIERE[1] < 0 && LUMIERE[2] > 0);
});

test('monde : même famille, plus petit et plus dense', () => {
  const m = modele(MONDE);
  const r = relief(m, { echelle: 0.82 });
  const g = relief(modele(REGION));
  assert.ok(r.formes.some((f) => f.t === 'm'), 'des pics au monde');
  const moy = (l) => l.reduce((s, f) => s + f.w / g.F.S, 0) / l.length;
  assert.ok(moy(r.formes.filter((f) => f.t === 'm')) <= moy(g.formes.filter((f) => f.t === 'm')) * 1.05, 'pics du monde pas plus larges');
  const svg = mapSvg(m, { key: 'mont-monde', view: 'full', encre: encreDe('carnet', 'nuit') });
  assert.match(svg, /class="c4-rel-f"/);
});

test('légende : la pastille des montagnes et des collines montre le relief de l’encre', () => {
  const m = modele(REGION);
  for (const [a, md] of [['taille-douce', 'jour'], ['enseigne', 'nuit'], ['codex', 'jour'], ['carnet', 'nuit']]) {
    const e = encreDe(a, md);
    assert.ok(legende(m, { showGm: true }).some((x) => x.k === 't-m'), 'montagnes en légende');
    const html = habillageHtml(m, e, { titre: 'Marches' });
    assert.match(html, /c4-rel-f/, `${a} : pastille dessinée`);
    assert.ok(!/NaN|undefined/.test(html));
  }
});

test('temps : relief d’une grande région et d’un grand monde', () => {
  for (const p of [{ type: 'hex', cols: 200, rows: 100, seed: 'perf' }, { type: 'world', cols: 120, rows: 84, seed: 'perf' }]) {
    const m = modele(p);
    const t0 = performance.now();
    const { formes } = relief(m, { echelle: p.type === 'world' ? 0.82 : 1 });
    const t = performance.now() - t0;
    assert.ok(formes.length > 0);
    assert.ok(t < 2500, `${p.type} : relief en ${Math.round(t)} ms`);
  }
});
