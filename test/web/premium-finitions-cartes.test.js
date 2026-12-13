// 4.0 premium (chantier premium-finitions) : noms des cartes, sans navigateur ni document simulé.
// - plus d'attribut en double dans le SVG (routes en pointillés de l'encre de Sylve : deux stroke-width) ;
// - noms de lieux en graisse 600 (700 pesait) ;
// - vue des joueurs sous brouillard : un nom révélé est dessiné après le brouillard (son bord doux et le « non levé »
//   de l'encre topo ne le couvrent jamais) ; un nom non révélé n'en sort jamais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap, cellAt, cellCenter } from '../../shared/mapdata.js';
import { toutesEncres, encreDe } from '../../shared/encres.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';

const lire = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('cartes : aucun attribut en double (routes en pointillés de Sylve), noms en 600', () => {
  for (const type of ['hex', 'world']) {
    const m = decodeMap(modelToData(generate({ type, cols: 20, rows: 14, seed: 'finitions' }), { fog: false }));
    for (const { encre: e } of toutesEncres()) {
      const svg = mapSvg(m, { key: 'k', view: 'full', encre: e });
      for (const balise of svg.match(/<[a-zA-Z][^>]*>/g) || []) {
        const noms = [...balise.matchAll(/\s([a-zA-Z:-]+)="/g)].map((x) => x[1]);
        assert.equal(new Set(noms).size, noms.length, `${type} ${e.cle} : ${balise.slice(0, 120)}`);
      }
    }
  }
  const regles = lire('web/src/views/_carte-region-dessin.js');
  assert.match(regles, /\.c4-et\{[^}]*font-weight:600/);
  assert.doesNotMatch(regles, /\.c4-et[^{]*\{[^}]*font-weight:700/);
});

test('cartes : sous brouillard, un nom révélé passe par-dessus le brouillard (son bord, le « non levé »), un nom caché reste dessous', () => {
  const m = decodeMap(modelToData(generate({ type: 'hex', cols: 24, rows: 18, seed: 'finitions' }), { fog: true }));
  // révèle une bande au centre ; un nom au bord de la bande (révélé) et un nom dans le brouillard (gardé par le MJ)
  const rev = m.rev.split('');
  const centre = cellAt(m, m.width / 2, m.height / 2);
  for (let i = 0; i < m.n; i++) { const [x] = cellCenter(m, i); if (Math.abs(x - m.width / 2) < m.width * 0.12) rev[i] = 'r'; }
  m.rev = rev.join('');
  const [cx, cy] = cellCenter(m, centre);
  const cache = rev.findIndex((r, i) => r !== 'r' && m.cells[i] !== '?');
  const [hx, hy] = cellCenter(m, cache);
  m.labels = [{ id: 'vu', x: cx, y: cy, text: 'Vuval', size: 2 }, { id: 'cache', x: hx, y: hy, text: 'Cachenard', size: 2 }];
  const svg = mapSvg(m, { key: 'b', view: 'player', showGm: false, encre: encreDe('topo', 'jour'), lang: 'fr' });
  const fog = svg.indexOf('class="ct-fog"');
  assert.ok(fog > 0, 'brouillard dessiné');
  assert.ok(svg.indexOf('>Vuval<') > fog, 'le nom révélé est dessiné après le brouillard');
  const ic = svg.indexOf('>Cachenard<');
  assert.ok(ic === -1 || ic < fog, 'un nom non révélé ne passe jamais par-dessus le brouillard');
  // vue du MJ : rien ne change d'ordre (pas de brouillard des joueurs)
  const mj = mapSvg(m, { key: 'b', view: 'full', showGm: true, encre: encreDe('topo', 'jour'), lang: 'fr' });
  assert.ok(mj.indexOf('>Vuval<') > 0 && mj.indexOf('>Cachenard<') > 0);
});

test('cartes : brouillard « non levé » sans les mots quand on le demande (carte héroïque, encart : un cadrage les couperait)', () => {
  const m = decodeMap(modelToData(generate({ type: 'hex', cols: 12, rows: 9, seed: 'sans-mots' }), { fog: true }));
  const e = encreDe('topo', 'jour');
  assert.equal(e.brouillard?.style, 'non-leve', 'Atlas : le brouillard « non levé »');
  const avec = mapSvg(m, { key: 'a', view: 'player', showGm: false, encre: e, lang: 'fr' });
  assert.match(avec, /class="c42-fogtx"[^>]*>non levé</);
  const sans = mapSvg(m, { key: 'a', view: 'player', showGm: false, encre: e, lang: 'fr', fogTexte: false });
  assert.doesNotMatch(sans, /c42-fogtx/);
  assert.match(sans, /<pattern id="a-c42-fog"[^>]*><path class="c42-fogpt"/, 'les points de nivellement restent');
});

test('brouillard : la zone levée se découpe d’un seul contour sur toutes les cartes (pas de fil clair entre deux rangées)', () => {
  // 4.0 (finitions-3) : le trou du brouillard était fait de bandes de cases (une par rangée) ; deux bandes voisines
  // laissaient voir un fil de brouillard à leur jointure (lissage du navigateur), sur un donjon, une grotte, une région…
  for (const type of ['dungeon', 'cave', 'wilderness']) {
    const m = decodeMap(modelToData(generate({ type, cols: 40, rows: 30, seed: 'couture' })));
    m.fogOn = true;
    m.rev = Array.from({ length: m.n }, (_, i) => ((i % m.cols) < 24 && Math.floor(i / m.cols) < 22 ? 'r' : '.')).join('');
    for (const view of ['player', 'full']) {
      const svg = mapSvg(m, { key: `couture-${type}-${view}`, view, encre: encreDe('topo', 'jour') });
      const d = view === 'player' ? /<path class="ct-fog" fill-rule="evenodd" stroke="none" d="([^"]+)"/.exec(svg)?.[1] : /<path class="ct-fog-gm" fill-rule="evenodd" d="([^"]+)"/.exec(svg)?.[1];
      assert.ok(d, `${type} ${view} : brouillard dessiné`);
      // bandes : « M x y h… v… h… z » ; contour : « M x yL…Z »
      assert.ok(!/h[\d.-]+v[\d.-]+h[\d.-]+z/.test(d), `${type} ${view} : pas de bandes de cases`);
      const boucles = d.split('M').length - 1;
      assert.ok(boucles <= (view === 'player' ? 2 : 1) + 2, `${type} ${view} : ${boucles} boucles (un rectangle levé : un contour)`);
    }
  }
});

test('brouillard : sur une carte d’hexagones aussi, un contour et la même surface', async () => {
  const { cellsContour, cellsPath } = await import('../../web/src/views/_carte-modele.js');
  const m = decodeMap(modelToData(generate({ type: 'hex', cols: 24, rows: 18, seed: 'couture' })));
  assert.equal(m.kind, 'hex');
  const dans = (i) => (i % m.cols) < 14 && Math.floor(i / m.cols) < 10 && (i % 7) !== 3;
  const d = cellsContour(m, dans);
  const boucles = d.split('M').length - 1, cases = cellsPath(m, dans).split('M').length - 1;
  assert.ok(boucles >= 1 && boucles < cases / 4, `${boucles} boucles pour ${cases} hexagones`);
  // même surface : aire des boucles (règle evenodd, les trous tournent à l'envers) = somme des aires des hexagones
  const aire = (dd) => dd.split('M').filter(Boolean).reduce((s, b) => {
    const nums = b.replace(/[zZ]/g, '').split(/[L ]|(?=l)/).filter(Boolean);
    let pts = [];
    if (b.includes('l')) { const [x0, y0, ...r] = b.replace(/z/, '').split(/[ l]/).filter(Boolean).map(Number); pts = [[x0, y0]]; for (let k = 0; k + 1 < r.length; k += 2) pts.push([pts.at(-1)[0] + r[k], pts.at(-1)[1] + r[k + 1]]); }
    else { const v = nums.map(Number); for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]); }
    let a = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return s + a / 2;
  }, 0);
  const a1 = Math.abs(aire(d)), a2 = Math.abs(aire(cellsPath(m, dans)));
  assert.ok(Math.abs(a1 - a2) / a2 < 0.002, `aire du contour ${a1.toFixed(0)} ≈ somme des hexagones ${a2.toFixed(0)}`);
});

test('cartouche : un sous-titre long (« Dungeon, 160 × 120 squares ») tient sous un titre court, sur toutes les cartes', async () => {
  // 4.0 (finitions-3) : seul le cartouche d'une ville s'élargissait pour son sous-titre ; ailleurs il débordait du cadre
  // de 150 sous un titre court. Chasse du sous-titre mesurée dans Chrome : 0,50 em au plus (serif de texte, 400).
  const { habillageHtml } = await import('../../web/src/views/_carte-habillage.js');
  const parts = await Promise.all(['cartes-v4', 'cartes-v4-2'].map((n) => import(`../../web/src/i18n/parts/${n}.js`)));
  for (const lang of ['fr', 'en']) {
    const D = Object.assign({}, ...parts.map((p) => p.default[lang]));
    const t = (k, v = {}) => String(D[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
    for (const [type, cols, rows] of [['dungeon', 160, 120], ['cave', 160, 120], ['hex', 60, 45], ['world', 120, 90]]) {
      const m = decodeMap(modelToData(generate({ type, cols, rows, seed: 'cartouche' })));
      for (const id of ['topo', 'taille-douce', 'enseigne', 'carnet', 'codex']) {
        const h = habillageHtml(m, encreDe(id, 'jour'), { titre: 'Cave', t, lang });
        const W = Number(/class="c4-hab-cart" viewBox="0 0 ([\d.]+)/.exec(h)[1]);
        const [, x, fs, sous] = /class="c4-csous" x="([\d.]+)" y="[\d.]+" font-size="([\d.]+)"[^>]*>([^<]+)</.exec(h);
        assert.ok(!sous.startsWith('c4.') && !sous.startsWith('c42.'), `texte du sous-titre : ${sous}`);
        const besoin = Number(x) + sous.length * Number(fs) * 0.5 + 4;
        assert.ok(W >= besoin, `${lang} ${type} ${id} : cadre ${W} < ${besoin.toFixed(0)} pour « ${sous} »`);
      }
    }
  }
});
