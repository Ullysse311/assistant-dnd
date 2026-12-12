// 4.0 (poids-2) : morceaux chargés à la demande (moteur et éditeur des cartes, parcours de la fiche, modules du tableau de
// bord) : la partie légère reste juste, les relais du noyau couvrent toutes les actions des parcours, chaque module déclare
// ce que le catalogue lit avant son chargement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../web/src/views/_carte-render.js';
import * as M from '../../web/src/views/_carte-modele.js';
import { generate } from '../../shared/mapgen.js';
import { modelToData } from '../../shared/mapgen.js';
import { lazyMeta, registryCode } from '../../scripts/paquets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('cartes : la partie légère (_carte-modele.js) est celle que le moteur réexporte', () => {
  for (const k of ['modelOf', 'mapStats', 'SYM_PATHS', 'SOLS', 'cellsContour', 'cellsPath', 'cellsBorder']) assert.equal(R[k], M[k], k);
  const m = generate({ type: 'dungeon', size: 's', seed: 'poids-2', density: 0.5 });
  const entry = { id: 'c1', version: 1, updatedAt: 'x', data: modelToData(m) };
  const a = M.modelOf(entry);
  assert.ok(a && a.n > 0);
  assert.equal(M.modelOf(entry), a, 'modèle mis en cache');
  assert.equal(M.modelOf({ id: 'c2', data: {} }), null, 'carte sans grille');
  const st = M.mapStats(a, 'full');
  assert.equal(st.total, a.n);
  const sol = (i) => a.cells[i] !== '#';
  assert.match(M.cellsPath(a, sol), /^M[\d.]+ [\d.]+h/);
  assert.match(M.cellsContour(a, sol), /^M[\d. L]+Z/);
  assert.ok(M.cellsBorder(a, sol).length > 0);
  // le dessin passe toujours par les mêmes chemins
  assert.match(R.mapSvg(a, { key: 't', view: 'full' }), /^<svg class="ct-svg/);
});

test('cartes : le noyau et la vue n’importent plus le moteur ni l’éditeur en direct', () => {
  for (const f of ['web/src/widgets/carte.js', 'web/src/views/_soir-heros.js', 'web/src/views/_apparence-reglages.js', 'web/src/views/carte.js',
    'web/src/views/_carte-board.js', 'web/src/views/_carte-veil.js', 'web/src/views/_carte-tokens.js', 'web/src/views/_carte-vie.js', 'web/src/views/_carte-vie-anim.js',
    'web/src/views/_carte-donjon.js', 'web/src/views/_carte-plan-ed.js', 'web/src/views/_carte-region.js']) {
    const s = lire(f);
    assert.doesNotMatch(s, /^import [^;]*from '\.\/(?:\.\.\/views\/)?_carte-(?:render|edit|lieu)\.js'/m, f);
    assert.doesNotMatch(s, /^import [^;]*from '[./]*shared\/mapgen\.js'/m, f);
  }
  assert.doesNotMatch(lire('web/src/views/_carte-region.js'), /^import [^;]*'\.\/rencontres\.js'/m, 'Rencontres chargé au tirage');
  // la vue demande le moteur dès son arrivée ; chaque geste d'édition attend l'éditeur
  const vue = lire('web/src/views/carte.js');
  assert.match(vue, /^chargerMoteurCarte\(\);$/m);
  for (const a of ['map-new', 'lieu-new', 'lieu-pin', 'ct-cell-rev', 'ct-png']) assert.match(vue, new RegExp(`'${a}': avecEditeur\\(`), a);
});

/** Clés de « export const ACTIONS = { … } » d'un parcours. */
function cles(source) {
  const i = source.indexOf('export const ACTIONS = {');
  assert.ok(i >= 0);
  const bloc = source.slice(i, source.indexOf('\n};', i));
  return [...bloc.matchAll(/^ {2}'([a-z0-9-]+)':/gm)].map((m) => m[1]).sort();
}
test('parcours de la fiche : le noyau relaie toutes les actions des morceaux chargés au geste', () => {
  const pont = lire('web/src/views/_fiche-parcours.js');
  const liste = (nom) => [...new RegExp(`export const ${nom} = \\[([^\\]]*)\\]`).exec(pont)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(liste('ACTIONS_OBJETS'), cles(lire('web/src/views/_g1-flows.js')));
  assert.deepEqual(liste('ACTIONS_ESPACE'), cles(lire('web/src/views/_espace-flows.js')));
  for (const f of ['web/src/views/_g1-flows.js', 'web/src/views/_espace-flows.js']) assert.doesNotMatch(lire(f), /registerGlobalActions\(/, f);
  // personne n'importe les parcours en direct (sauf l'un l'autre)
  for (const d of ['web/src/views', 'web/src/widgets']) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith('.js') && !['_g1-flows.js', '_espace-flows.js'].includes(x))) {
      assert.doesNotMatch(lire(`${d}/${f}`), /^import [^;]*from '(?:\.\.\/views\/|\.\/)_(?:g1|espace)-flows\.js'/m, `${d}/${f}`);
    }
  }
});

test('modules du tableau de bord : chacun déclare « export const lazy » (catalogue, cadre) et l’index les charge à la demande', () => {
  const dir = path.join(ROOT, 'web/src/widgets');
  const fichiers = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'index.js' && !f.startsWith('_'));
  assert.ok(fichiers.length >= 30);
  for (const f of fichiers) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = lazyMeta(s, f);
    assert.ok(m, f);
    for (const k of ['id', 'title', 'icon', 'sizes', 'size']) assert.ok(m.meta[k] !== undefined, `${f} : ${k}`);
    assert.match(s, /^export default \{\n {2}\.\.\.lazy,$/m, f);
  }
  const code = registryCode('widgets', [{ path: './w.js', lazy: "{ id: 'w', title: 't', sizes: ['s'], size: 's' }" }]);
  assert.match(code, /load: \(\) => import\('\.\/w\.js'\)/);
  assert.match(code, /1 module\(s\) chargé\(s\) à la demande/);
  assert.match(lire('web/src/widgets/index.js'), new RegExp(`${fichiers.length} module\\(s\\) chargé\\(s\\) à la demande`));
});
