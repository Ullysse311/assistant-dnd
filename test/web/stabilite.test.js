// 4.0 (stabilité) : un rechargement ne fait pas sauter la page. L'attente du démarrage (#amorce) est à côté de la coquille,
// cachée jusqu'à son premier dessin ; le premier écran attend ses données (store.enAttente) au plus PREMIER_PLAFOND.
// Mesure dans le navigateur : test/e2e/scenarios/test_stabilite.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.document ??= { documentElement: { lang: '' } };
const { store } = await import('../../web/src/core/store.js');
const { amorceCode } = await import('../../scripts/decoupage.mjs');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const lire = (f) => fs.readFileSync(ROOT + f, 'utf8');

test('store.enAttente : la promesse d’une clé qui se charge sans valeur encore, sinon null', async () => {
  assert.equal(store.enAttente('/stab/inconnue'), null);
  let fin;
  const loader = () => new Promise((ok) => { fin = ok; });
  store.use('/stab/a', { loader });
  const p = store.enAttente('/stab/a');
  assert.ok(p && typeof p.then === 'function', 'chargement en cours : sa promesse');
  await new Promise((ok) => setImmediate(ok)); // le chargeur part au tour suivant (store.fetch)
  fin({ ok: 1 });
  await p;
  assert.equal(store.enAttente('/stab/a'), null, 'valeur arrivée : plus rien à attendre');
  // rechargement d'une clé qui a déjà une valeur : l'écran peut se dessiner avec elle, rien à attendre
  store.invalidate('/stab/a', { exact: true });
  store.use('/stab/a', { loader: () => new Promise(() => {}) });
  assert.equal(store.enAttente('/stab/a'), null);
});

test('index.html : l’attente du démarrage est hors de la coquille, la coquille cachée jusqu’à son premier dessin', () => {
  const html = lire('web/index.html');
  const amorce = html.indexOf('<div id="amorce" class="booting"');
  const app = html.indexOf('<div id="app" class="app bare" data-amorce>');
  assert.ok(amorce > 0 && app > amorce, 'attente avant la coquille, à côté');
  assert.match(html, /<main id="view" tabindex="-1" aria-live="off"><\/main>/, 'zone principale vide au départ');
  const css = lire('web/src/styles/coquille.css');
  assert.match(css, /#app\[data-amorce\] \{ display: none !important; \}/);
  // la marge du squelette ne fuit pas sur le corps de la page (qui remonterait d'un tiers d'écran au premier dessin)
  assert.match(css, /#amorce \{ display: flow-root; \}/);
});

test('amorce : les runes et la citation d’un chargement lent se posent dans l’attente du démarrage (#amorce)', () => {
  const code = amorceCode({ fr: 'textes-fr.json' });
  assert.match(code, /querySelector\('#amorce'\)/);
});

test('core/app.js : la coquille est révélée avant d’être dessinée (son en-tête se mesure), et le premier écran attend ses données', () => {
  const src = lire('web/src/core/app.js');
  const commit = src.slice(src.indexOf('const commit = () => {'));
  const rev = commit.indexOf('reveler();'), coq = commit.indexOf('shell.render(ctx)'), vue = commit.indexOf('morph(main');
  assert.ok(rev > 0 && rev < coq && coq < vue, 'reveler() puis la coquille puis l’écran, dans la même tâche');
  assert.match(src, /const PREMIER_PLAFOND = 1500;/);
  assert.match(src, /if \(lastHash === null && premier !== true\)/);
  // écrans intermédiaires montrés au démarrage (hors ligne, noyau en attente) : la coquille est révélée aussi
  for (const k of ['view-offline', 'v-noyau']) {
    const i = src.indexOf(k);
    assert.ok(i > 0 && src.lastIndexOf('reveler();', i) > src.lastIndexOf('function renderNow', i), k);
  }
});
