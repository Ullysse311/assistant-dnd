// 4.0 (finitions-c) : défauts relevés après les apparences et les cartes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { POLICES, titulaire, droitsWoff2 } from '../../scripts/fonts.mjs';
import { suiviDecouvertes } from '../../web/src/views/_wikilib.js';
import { APPARENCES } from '../../shared/apparences.js';

const lire = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

test('polices : une ligne de licence par famille, avec le titulaire des droits (jamais l\'auteur du paquet)', () => {
  const lic = lire('web/fonts/LICENCES.md');
  const lignes = lic.split('\n').filter((l) => l.startsWith('- '));
  const familles = [...new Set(Object.values(POLICES).flatMap((f) => Object.keys(f)))];
  assert.equal(lignes.length, familles.length, 'autant de lignes que de familles distinctes');
  for (const f of familles) {
    const les = lignes.filter((l) => l.startsWith(`- ${f} — `) || l.startsWith(`- ${f} (variable) — `));
    assert.equal(les.length, 1, `${f} : une seule ligne`);
    const titu = les[0].split(' — ').pop();
    assert.ok(/copyright|©/i.test(titu), `${f} : mention de droits (${titu})`);
    assert.notEqual(titu, 'Google Inc.', `${f} : l'auteur du paquet n'est pas le titulaire`);
  }
  // Source Sans 3 : Fontsource n'a que « Google Inc. » ; la police elle-même dit Adobe
  assert.match(lic, /- Source Sans 3 — OFL-1\.1 — © \d{4} Adobe/);
  assert.match(lic, /- Shantell Sans \(variable\) — OFL-1\.1 — Copyright 2022 The Shantell Sans Project Authors/);
});

test('polices : titulaire() prend les métadonnées Fontsource, sinon la mention écrite dans la police', () => {
  const fichier = new URL('../../web/fonts/source-sans-3-latin-400-normal.woff2', import.meta.url).pathname;
  assert.match(droitsWoff2(fs.readFileSync(fichier)), /^© \d{4} Adobe/);
  assert.equal(droitsWoff2(Buffer.from('pas une police')), '');
  const pkg = { author: 'Google Inc.' };
  const meta = { license: { attribution: 'Copyright 2011 The X Project Authors (https://x) X-Italic.ttf: Copyright 2011 The X Project Authors (https://x)' } };
  assert.equal(titulaire({ pkg, meta, fichier: '' }), 'Copyright 2011 The X Project Authors (https://x)');
  assert.match(titulaire({ pkg, meta: { license: { attribution: 'Google Inc.' } }, fichier }), /Adobe/);
  assert.match(titulaire({ pkg, meta: null, fichier }), /Adobe/);
});

test('polices : une famille commune à deux apparences n\'est copiée qu\'une fois, mais chaque apparence la déclare', () => {
  const partagees = Object.entries(Object.values(POLICES).flatMap((f) => Object.keys(f)).reduce((m, f) => ({ ...m, [f]: (m[f] || 0) + 1 }), /** @type {Record<string, number>} */ ({}))).filter(([, k]) => k > 1).map(([f]) => f);
  assert.ok(partagees.includes('Shantell Sans'));
  for (const f of partagees) {
    for (const [app, familles] of Object.entries(POLICES)) {
      if (!familles[f]) continue;
      const css = lire(`web/fonts/${app === 'topo' ? 'fonts.css' : `fonts-${app}.css`}`);
      assert.ok(css.includes(`font-family:'${f}'`), `${app} déclare ${f}`);
    }
  }
  const src = lire('scripts/fonts.mjs');
  assert.match(src, /faites\.has\(family\)/, 'la seconde apparence reprend les règles sans recopier les fichiers');
});

test('créature découverte : le geste se joue une fois, quand un monstre vu caché devient visible ou que le MJ le révèle', () => {
  const d = suiviDecouvertes({ duree: 3000 });
  // jamais vu caché : visible d'emblée, pas de découverte
  d.vu('c:ogre', true); assert.equal(d.joue('c:ogre', 1000), false);
  // vu caché avant que le réglage et les révélations ne soient chargés : ne compte pas
  d.vu('c:ogre', false, false); assert.equal(d.joue('c:ogre', 1000), false);
  // vu caché (chargé), puis visible : le geste dure 3 s, que les nouveaux rendus gardent, puis plus jamais
  d.vu('c:ogre', false); assert.equal(d.joue('c:ogre', 5000), true);
  assert.equal(d.joue('c:ogre', 7000), true, 'un rendu pendant le geste le garde');
  assert.equal(d.joue('c:ogre', 8100), false, 'passé son temps, plus de geste');
  assert.equal(d.joue('c:ogre', 8200), false);
  // le MJ coche « Révéler » : sa fiche ouverte joue le geste
  d.revele('c:ours', 100); assert.equal(d.joue('c:ours', 200), true); assert.equal(d.joue('c:ours', 3200), false);
  // caché de nouveau (le MJ décoche), puis révélé : nouvelle découverte
  d.vu('c:ogre', false); assert.equal(d.joue('c:ogre', 9000), true);
});

test('créature découverte : chaque apparence a son geste, les animations réduites coupent aussi les pseudo-éléments', () => {
  const ids = APPARENCES.filter((a) => a.etat === 'active').map((a) => a.id);
  for (const id of ['topo', 'taille-douce', 'codex', 'enseigne', 'carnet']) assert.ok(ids.includes(id), id);
  for (const id of ids) {
    const css = lire(`web/src/styles/apparences/${id}-perso.css`);
    const re = new RegExp(`\\[data-apparence="${id}"\\] \\[data-geste="decouverte"\\]\\.geste-joue \\{ animation: ([a-z-]+) `);
    const m = css.match(re);
    assert.ok(m, `${id} : un geste « créature découverte »`);
    assert.ok(css.includes(`@keyframes ${m[1]} `), `${id} : images clés ${m[1]}`);
  }
  assert.match(lire('web/src/styles/apparences/carnet-perso.css'), /\[data-geste="decouverte"\]\.geste-joue::after \{ animation: carnet-ruban/);
  const t = lire('web/src/styles/apparences/traitements.css');
  assert.ok(t.includes('data-geste="decouverte"'), 'contrat des gestes : créature découverte');
  assert.ok(t.includes(':root:is([data-motion="reduced"], [data-motion="none"]) :is(.geste-joue, .geste-joue *)::after'), 'réglage « Animations » : pseudo-éléments coupés');
  assert.ok(t.includes('.geste-joue *::after'), 'appareil : pseudo-éléments des descendants coupés');
  assert.ok(!/:is\([^)]*::(before|after)/.test(t.replace(/\/\*[\s\S]*?\*\//g, '')), 'aucun pseudo-élément dans :is() (ignoré par le navigateur)');
  // les deux fiches portent le crochet
  assert.match(lire('web/src/views/regles.js'), /data-geste="decouverte"/);
  assert.match(lire('web/src/views/wiki.js'), /wk-srd-stats\$\{rule\.decouverte\(id\) \? ' geste-joue' : ''\}" data-key="srd-stats" data-geste="decouverte"/);
});

test('hors ligne : l\'accueil d\'un espace est gardé (sa dernière copie sert quel que soit ?seen=), rien n\'est préparé sans réseau', () => {
  const sw = lire('web/sw.js');
  const lectures = sw.slice(sw.indexOf('const LECTURES = ['), sw.indexOf('];', sw.indexOf('const LECTURES = [')));
  assert.ok(lectures.includes('hubs'), 'accueil d\'un espace parmi les lectures gardées');
  const re = new RegExp(sw.match(/const SANS_RECHERCHE = \/(.+)\/;/)[1]);
  assert.ok(re.test('/api/campaigns/abc123/hubs/compagnie'));
  assert.ok(!re.test('/api/campaigns/abc123/entries'), 'les autres lectures restent exactes');
  assert.match(sw, /matchAll\(req, \{ ignoreVary: true, ignoreSearch: true \}\)/);
  assert.match(lire('web/src/core/prelecture.js'), /navigator\.onLine === false\) return true/);
});
