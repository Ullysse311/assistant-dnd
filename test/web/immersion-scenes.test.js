// 4.0 (lot E, chantier immersion-scenes) : scène illustrée de l'écran de table, documents en grand, « Scène en cours » et
// mode immersion du joueur, côté client. Textes FR/EN (chaque clé employée existe des deux côtés), feuilles de style du
// système 4.0 (jetons seulement, aucune couleur en dur ; seuls transform et opacity s'animent ; animations réduites
// toujours respectées), écran du mode immersion (sans menus, gestes communs : rien de plus que ce que voit le joueur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import parts from '../../web/src/i18n/parts/immersion-scenes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const VUES = ['_scene-tv.js', '_document-grand.js', '_scene-joueur.js', 'immersion.js', '_scene-regie.js', '_scene-illustration.js', '_immersion-reglages.js']
  .map((f) => `web/src/views/${f}`);
const AUSSI = ['web/src/views/scenes.js']; // « l’image est encore en cours d’envoi » (éditeur de la scène)
const STYLES = ['scene-tv.css', 'scene-camera.css', 'document-grand.css', 'immersion.css', 'scene-illustration.css'].map((f) => `web/src/styles/${f}`);

test('textes : mêmes clés en français et en anglais, chaque clé imm.* employée existe, anglais sans mot français', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  const employees = new Set();
  for (const f of [...VUES, ...AUSSI]) for (const m of lire(f).matchAll(/'(imm\.[\w.]+)'/g)) employees.add(m[1]);
  // clés construites (kicker d'un document selon sa forme)
  for (const k of ['lettre', 'carte', 'affiche', 'portrait', 'vue']) employees.add(`imm.doc.${k}`);
  const manquent = [...employees].filter((k) => parts.fr[k] == null);
  assert.deepEqual(manquent, []);
  const inutiles = Object.keys(parts.fr).filter((k) => !employees.has(k));
  assert.deepEqual(inutiles, [], 'clé sans emploi');
  for (const [k, v] of Object.entries(parts.en)) assert.ok(!/[éèêàùçôîœ]|\b(le|la|les|des|une|scène)\b/i.test(v), `${k} : « ${v} »`);
  // variables identiques des deux côtés
  for (const k of Object.keys(parts.fr)) {
    const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(vars(parts.fr[k]), vars(parts.en[k]), k);
  }
});

test('styles : jetons du système seulement (aucune couleur en dur), seuls transform et opacity s’animent', () => {
  for (const f of STYLES) {
    const css = lire(f).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(css), `${f} : couleur en dur`);
    assert.ok(!/\b(rgb|rgba|hsl|hsla|oklch)\(/i.test(css), `${f} : couleur en dur`);
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
      const props = new Set([...m[2].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]));
      for (const p of props) assert.ok(['transform', 'opacity'].includes(p), `${f} @keyframes ${m[1]} anime ${p}`);
    }
    // transitions : jamais une propriété de mise en page
    for (const m of css.matchAll(/transition:\s*([^;}]+)/g)) {
      if (/^none\b/.test(m[1].trim())) continue;
      for (const part of m[1].split(',')) assert.ok(/^\s*(opacity|transform|background-color|border-color|color)\b/.test(part), `${f} : transition « ${part.trim()} »`);
    }
  }
});

test('animations réduites : chaque feuille qui anime les coupe (réglage de l’appli et réglage de l’appareil)', () => {
  for (const f of STYLES) {
    const css = lire(f);
    if (!/animation:|animation-name:|transition:/.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) continue;
    assert.ok(css.includes('html[data-motion="reduced"]'), `${f} : animations réduites de l’appli`);
    assert.ok(css.includes('prefers-reduced-motion: reduce'), `${f} : réglage de l’appareil`);
  }
  // caméra lente : image fixe dans les deux cas
  const cam = lire('web/src/styles/scene-camera.css');
  assert.match(cam, /html\[data-motion="reduced"\] \.scn-kb, html\[data-motion="none"\] \.scn-kb \{ animation: none; transform: none;/);
  assert.match(cam, /@media \(prefers-reduced-motion: reduce\) \{ \.scn-kb \{ animation: none; transform: none;/);
});

test('mode immersion : écran sans menus, chargé à la demande, mêmes gestes que le mode Soirée et l’espace', () => {
  const src = lire('web/src/views/immersion.js');
  assert.match(src, /export const lazy = \{ id: 'immersion', scope: 'campaign', layout: 'bare', title: 'imm\.title', icon: 'eye', nav: false \}/);
  for (const a of ['sv-box', 'tb-end', 'ew-hp']) assert.ok(src.includes(`data-a="${a}"`), a);
  // aucune route propre : il lit ce que le joueur lit déjà (session, combat, personnage, demandes de jet, scène)
  assert.ok(!/api\.(post|put|patch|del)\(/.test(src), 'aucune écriture directe');
  assert.ok(src.includes('holdWake(true)') && src.includes('holdWake(false)'), 'écran allumé, puis rendu');
  assert.ok(src.includes("setPreview(null)"), 'l’apparence du compte revient à la sortie');
  // l'entrée ne s'offre pas au MJ
  assert.match(lire('web/src/views/_scene-joueur.js'), /immersionButton = \(ctx, \{ cls = 'btn sm' \} = \{\}\) => \(ctx\.role === 'gm' \? ''/);
});

test('écran de table : la scène montrée ne s’affiche qu’à partir de l’état de l’écran, le titre en vrai texte', () => {
  const tv = lire('web/src/views/tv.js');
  assert.ok(tv.includes("if (s.scene && !s.poll && !s.session?.paused) return sceneTvHtml(ctx, s, { tools });"));
  assert.ok(tv.includes("board || (c ? '' : docGrandHtml(ctx, s.revealed, s)) || revealedHtml(ctx, s.revealed, s)"), 'en combat : la fiche compacte');
  const scn = lire('web/src/views/_scene-tv.js');
  assert.match(scn, /<h1 id="scn-tv-t" class="scn-tv-titre">/);
  assert.match(scn, /aria-live="polite"/);
});
