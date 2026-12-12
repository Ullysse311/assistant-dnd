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
