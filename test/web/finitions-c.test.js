// 4.0 (finitions-c) : défauts relevés après les apparences et les cartes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { POLICES, titulaire, droitsWoff2 } from '../../scripts/fonts.mjs';
import { suiviDecouvertes } from '../../web/src/views/_wikilib.js';
import { APPARENCES } from '../../shared/apparences.js';
import { integrerRessources } from '../../web/src/views/_carte-edit.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { decodeMap, rleEncode } from '../../shared/mapdata.js';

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
  // premium-socle : Instrument Sans et les cinq serifs (Source Sans 3 et Shantell Sans, retirées, ne sont plus vérifiées)
  assert.match(lic, /- Instrument Sans \(variable\) — OFL-1\.1 — Copyright 2022 The Instrument Sans Project Authors/);
  assert.match(lic, /- Libre Caslon Text — OFL-1\.1 — Copyright 2012 The Libre Caslon Text Project Authors/);
});

test('polices : titulaire() prend les métadonnées Fontsource, sinon la mention écrite dans la police', () => {
  // premium-socle : la mention lue dans la police est celle d'Instrument Sans (Source Sans 3, qui portait celle d'Adobe, est retirée)
  const fichier = new URL('../../web/fonts/instrument-sans-latin-wght-normal.woff2', import.meta.url).pathname;
  assert.match(droitsWoff2(fs.readFileSync(fichier)), /^Copyright 2022 The Instrument Sans Project Authors/);
  assert.equal(droitsWoff2(Buffer.from('pas une police')), '');
  const pkg = { author: 'Google Inc.' };
  const meta = { license: { attribution: 'Copyright 2011 The X Project Authors (https://x) X-Italic.ttf: Copyright 2011 The X Project Authors (https://x)' } };
  assert.equal(titulaire({ pkg, meta, fichier: '' }), 'Copyright 2011 The X Project Authors (https://x)');
  assert.match(titulaire({ pkg, meta: { license: { attribution: 'Google Inc.' } }, fichier }), /Instrument Sans Project Authors/);
  assert.match(titulaire({ pkg, meta: null, fichier }), /Instrument Sans Project Authors/);
});

test('polices : une famille commune à deux apparences n\'est copiée qu\'une fois, mais chaque apparence la déclare', () => {
  const partagees = Object.entries(Object.values(POLICES).flatMap((f) => Object.keys(f)).reduce((m, f) => ({ ...m, [f]: (m[f] || 0) + 1 }), /** @type {Record<string, number>} */ ({}))).filter(([, k]) => k > 1).map(([f]) => f);
  // premium-socle : plus de famille partagée (Instrument Sans est dans fonts.css, commun à toutes ; une serif par apparence)
  assert.deepEqual(partagees, []);
  assert.deepEqual(Object.values(POLICES).map((f) => Object.keys(f)), [['Instrument Sans', 'Literata'], ['Piazzolla'], ['Alegreya'], ['Brygada 1918'], ['Libre Caslon Text']]);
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

test('export PNG : le mobilier du plan est dessiné dans l’image même (aucune ressource citée par adresse)', () => {
  const m = decodeMap({ grid: { kind: 'square', cols: 8, rows: 6, cell: 40, ox: 0, oy: 0, cells: rleEncode('.'.repeat(48)) }, width: 320, height: 240,
    plan: { v: 1, items: [{ id: 'o1', t: 'table', c: 1, r: 1 }, { id: 'o2', t: 'tonneau', c: 5, r: 3 }, { id: 'o3', t: 'cheminee', c: 3, r: 0 }] } });
  const svg = mapSvg(m, { key: 'png', view: 'full', showGm: true, attrs: 'xmlns="http://www.w3.org/2000/svg" width="640" height="480"' });
  for (const id of ['o1', 'o2', 'o3']) assert.match(svg, new RegExp(`data-pl-item="${id}"[^>]*>\\s*<path class="pl-mc"[^>]* d="M`), `meuble ${id} dessiné au trait`);
  assert.doesNotMatch(svg, /\shref="(?!#|data:)/, 'aucune ressource externe dans le SVG exporté');
});

test('export PNG : portraits et symboles cités par adresse intégrés à l’image (data:, symbole recopié) ; illisible retiré', async () => {
  const lus = [];
  const lire = async (u) => {
    lus.push(u);
    if (u === '/api/campaigns/c1/assets/a1?v=2&w=1') return { url: 'data:image/png;base64,AAAA' };
    if (u === '/icones/table.svg') return { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="i"><path d="M1 1h2"/></g></svg>' };
    return null;
  };
  const src = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="/api/campaigns/c1/assets/a1?v=2&amp;w=1" width="5"/>'
    + '<use href="/icones/table.svg#i"/><use href="/icones/table.svg#i" x="3"/><image href="/api/absent.png"/><use href="#local"/><image href="data:image/png;base64,BBBB"/></svg>';
  const out = await integrerRessources(src, lire);
  assert.deepEqual(lus.sort(), ['/api/absent.png', '/api/campaigns/c1/assets/a1?v=2&w=1', '/icones/table.svg'], 'chaque adresse lue une fois, entités décodées');
  assert.match(out, /<image href="data:image\/png;base64,AAAA" width="5"\/>/);
  assert.match(out, /^<svg[^>]*><defs><g id="gdg-ext-1"><path d="M1 1h2"\/><\/g><\/defs>/);
  assert.equal(out.match(/<use href="#gdg-ext-1"/g).length, 2);
  assert.match(out, /<image\/>/, 'ressource illisible retirée');
  assert.match(out, /<use href="#local"\/>/);
  assert.match(out, /href="data:image\/png;base64,BBBB"/);
  assert.doesNotMatch(out, /href="\/(api|icones)\//);
  assert.equal(await integrerRessources('<svg><path d="M0 0"/></svg>', lire), '<svg><path d="M0 0"/></svg>');
});
