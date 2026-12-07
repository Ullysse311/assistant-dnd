// 3.0 (chantier mouvement-gestes) : moteur de mouvement (ressorts, FLIP, échelonnement, compteur mécanique, barre qui
// saigne), lumière, tableaux d'en-tête, lettrines et sons ; jetons du mouvement dans styles/mouvement.css ; textes FR/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SPRINGS, springStep, springSettled, springSamples, springEasing, animateSpring, flipDelta, flipIdle, flipKeyframes, stagger,
  odometerHtml, bleedHtml, hpAttrs, digitsOf, BUZZ, buzz, setVibrate,
} from '../../web/src/core/motion.js';
import { lightFromPointer, lightFromTilt, tiltOf } from '../../web/src/core/motion-lumiere.js';
import { tableauSvg, tableauHtml, ridge, TABLEAU_SPACES } from '../../web/src/core/motion-tableau.js';
import { lettrineHtml, lettrineSvg, rng, svgUrl } from '../../web/src/core/motion-encre.js';
import { SOUNDS, NOISES, play } from '../../web/src/core/sound.js';
import { SPACE_IDS } from '../../web/src/core/spaces.js';
import texts from '../../web/src/i18n/parts/mouvement-gestes.js';

const CSS = fs.readFileSync(new URL('../../web/src/styles/mouvement.css', import.meta.url), 'utf8');
const strip = (html) => html.replace(/<[^>]*>/g, '');

test('ressort : converge vers la cible, sans exploser même à 30 images par seconde', () => {
  for (const name of Object.keys(SPRINGS)) {
    let s = { x: 0, v: 0 };
    let max = 0;
    for (let i = 0; i < 90; i++) { s = springStep(s, 1, name, 1 / 30); max = Math.max(max, s.x); }
    assert.ok(Math.abs(s.x - 1) < 0.01, `${name} : ${s.x}`);
    assert.ok(springSettled(s, 1, 1, 0.01), name);
    assert.ok(max < 1.3, `${name} : dépassement ${max}`);
  }
  // pas de temps nul ou négatif : rien ne bouge
  assert.deepEqual(springStep({ x: 0.5, v: 0 }, 1, 'doux', 0), { x: 0.5, v: 0 });
  assert.deepEqual(springStep({ x: 0.5, v: 0 }, 1, 'doux', -1), { x: 0.5, v: 0 });
  // réglage partiel : complété par « doux »
  const s = springStep({ x: 0, v: 0 }, 1, { stiffness: 500 }, 1 / 60);
  assert.ok(s.x > 0 && s.x < 1);
});

test('ressort : doux sans dépassement visible, vif avec un léger dépassement, rebond plus marqué', () => {
  const peak = (name) => Math.max(...springSamples(name).values);
  assert.ok(peak('doux') <= 1.005, String(peak('doux')));
  assert.ok(peak('vif') > 1.02 && peak('vif') < 1.1, String(peak('vif')));
  assert.ok(peak('rebond') > peak('vif'), String(peak('rebond')));
  const { values, duration } = springSamples('vif');
  assert.equal(values[0], 0); assert.equal(values.at(-1), 1);
  assert.ok(duration > 200 && duration < 1500, String(duration));
  // une vitesse de départ (geste lancé) fait partir plus vite
  assert.ok(springSamples('doux', { velocity: 6 }).values[2] > springSamples('doux').values[2]);
});

test('ressort : courbe CSS linear() identique au jeton --mvt-courbe-ressort de mouvement.css', () => {
  const { easing } = springEasing('vif');
  assert.match(easing, /^linear\(0, [\d., ]+, 1\)$/);
  assert.ok(CSS.includes(`--mvt-courbe-ressort: ${easing};`), 'jeton recalculé : mettre à jour styles/mouvement.css');
});

test('ressort animé : sans animations (still), saute à la cible ; interruptible (retarget garde la vitesse)', async () => {
  const seen = [];
  let done = null;
  animateSpring({ from: 0, to: 10, still: true, onUpdate: (x) => seen.push(x), onDone: (x) => { done = x; } });
  assert.deepEqual(seen, [10]); assert.equal(done, 10);
  // en vrai (setTimeout en guise d'images) : retarget en cours de route
  const h = animateSpring({ from: 0, to: 100, still: false, spring: 'vif', onDone: (x) => { done = x; } });
  await new Promise((r) => setTimeout(r, 60));
  const v = h.velocity;
  assert.ok(h.value > 0 && v > 0, `${h.value} ${v}`);
  h.retarget(-20);
  assert.equal(h.velocity, v, 'vitesse gardée');
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(done, -20);
  h.stop();
});

test('FLIP : écart entre deux rectangles, images clés, élément immobile ignoré', () => {
  const d = flipDelta({ left: 10, top: 20, width: 100, height: 50 }, { left: 30, top: 0, width: 200, height: 50 });
  assert.deepEqual(d, { dx: -20, dy: 20, sx: 0.5, sy: 1 });
  const k = flipKeyframes(d);
  assert.equal(k[0].transform, 'translate(-20px, 20px) scale(0.5, 1)');
  assert.equal(k[1].transform, 'none');
  assert.equal(flipKeyframes(d, { scale: false })[0].transform, 'translate(-20px, 20px)');
  assert.ok(flipIdle(flipDelta({ left: 1, top: 1, width: 10, height: 10 }, { left: 1.2, top: 1, width: 10, height: 10 })));
  assert.ok(!flipIdle(d));
  // rectangle d'arrivée vide : échelle neutre, jamais d'infini
  assert.deepEqual(flipDelta({ left: 0, top: 0, width: 10, height: 10 }, { left: 0, top: 0, width: 0, height: 0 }), { dx: 0, dy: 0, sx: 1, sy: 1 });
});

test('échelonnement : régulier, plafonné, depuis la fin ou le centre', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => stagger(i, 4)), [0, 30, 60, 90]);
  assert.equal(stagger(99, 100), 240, 'une longue liste ne traîne pas');
  assert.deepEqual([0, 1, 2].map((i) => stagger(i, 3, { from: 'end' })), [60, 30, 0]);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => stagger(i, 5, { from: 'center' })), [60, 30, 0, 30, 60]);
  assert.equal(stagger(0, 0), 0);
});

test('compteur mécanique : le texte reste le nombre exact, un rouleau par chiffre, rouleaux vides à gauche', () => {
  assert.equal(strip(odometerHtml(35)), '35');
  assert.equal(strip(odometerHtml(7, { places: 2 })), '7');
  assert.equal(strip(odometerHtml(0)), '0');
  assert.equal(strip(odometerHtml(-3)), '-3');
  const h = odometerHtml(7, { places: 3 });
  assert.equal((h.match(/class="mvt-w"/g) || []).length, 3, 'nombre de rouleaux constant pour un personnage');
  assert.match(h, /--d:-1;--i:2"><\/span>/, 'rouleau vide');
  assert.match(h, /--d:7;--i:0">7<\/span>/, 'les unités partent les premières');
  assert.equal((odometerHtml(1234567, { places: 9 }).match(/mvt-w/g) || []).length, 7, 'jamais plus de rouleaux que nécessaire au-delà de 6');
  assert.equal(digitsOf(120), 3); assert.equal(digitsOf(0), 1); assert.equal(digitsOf('x'), 1);
  // aucun espace entre les rouleaux : innerText = le nombre (tests et lecteurs d'écran)
  assert.ok(!/>\s+</.test(odometerHtml(42, { places: 3 })));
});

test('barre qui saigne et suivi des PV : bornés, sans injection', () => {
  assert.match(bleedHtml(45.4), /width:45%/);
  assert.match(bleedHtml(140), /width:100%/);
  assert.match(bleedHtml(-3), /width:0%/);
  assert.match(bleedHtml('x'), /width:0%/);
  assert.match(bleedHtml(10), /aria-hidden="true"/);
  assert.equal(hpAttrs('ab"c<d', '12.7'), ' data-mvt-hp="abcd" data-mvt-v="12"');
});

test('vibrations : coupées par défaut, motifs courts (moins de 0,6 s)', () => {
  const calls = [];
  globalThis.navigator ??= {};
  const old = globalThis.navigator.vibrate;
  Object.defineProperty(globalThis.navigator, 'vibrate', { value: (p) => { calls.push(p); return true; }, configurable: true, writable: true });
  try {
    assert.equal(buzz('damage'), false, 'coupées par défaut');
    setVibrate(true);
    assert.equal(buzz('damage'), true);
    assert.equal(buzz('inconnu'), false);
    setVibrate(false);
    assert.equal(buzz('heal'), false);
    assert.deepEqual(calls, [BUZZ.damage]);
    for (const [k, p] of Object.entries(BUZZ)) assert.ok(p.reduce((a, b) => a + b, 0) < 600, k);
  } finally { Object.defineProperty(globalThis.navigator, 'vibrate', { value: old, configurable: true, writable: true }); }
});

test('sons : papier, plume et sceau synthétisés (aucun fichier), courts et doux ; coupés par défaut', () => {
  for (const k of ['paper', 'quill', 'seal']) assert.ok(SOUNDS.includes(k), k);
  for (const [k, parts] of Object.entries(NOISES)) {
    for (const [at, dur, type, , , peak] of parts) {
      assert.ok(at + dur < 0.3, `${k} : moins de 300 ms`);
      assert.ok(peak <= 0.12, `${k} : gain ≤ 0,12`);
      assert.ok(['bandpass', 'highpass', 'lowpass'].includes(type));
    }
  }
  assert.equal(play('paper'), false, 'sons coupés par défaut : rien ne part');
  assert.equal(play('inconnu', { force: true }), false);
  assert.ok(!/\.(mp3|ogg|wav)/.test(fs.readFileSync(new URL('../../web/src/core/sound.js', import.meta.url), 'utf8')));
});

test('lumière : position bornée, inclinaison de repos au centre, inclinaison de carte', () => {
  assert.deepEqual(lightFromPointer(0, 0, 1000, 500), { x: 0, y: 0 });
  assert.deepEqual(lightFromPointer(500, 250, 1000, 500), { x: 0.5, y: 0.5 });
  assert.deepEqual(lightFromPointer(5000, -10, 1000, 500), { x: 1, y: 0 });
  assert.deepEqual(lightFromPointer(5, 5, 0, 0), { x: 0.5, y: 0.5 }, 'fenêtre inconnue : au centre');
  assert.deepEqual(lightFromTilt(45, 0), { x: 0.5, y: 0.35 });
  assert.deepEqual(lightFromTilt(180, 90), { x: 1, y: 1 });
  assert.deepEqual(lightFromTilt(null, null), { x: 0.5, y: 0.35 });
  assert.deepEqual(tiltOf(150, 50, { left: 100, top: 0, width: 100, height: 100 }), { x: 0, y: 0 });
  assert.deepEqual(tiltOf(200, 100, { left: 100, top: 0, width: 100, height: 100 }), { x: 1, y: 1 });
  assert.deepEqual(tiltOf(0, 0, { left: 100, top: 0, width: 0, height: 0 }), { x: 0, y: 0 });
});

test('tableaux d’en-tête : un par espace, même dessin à chaque fois, décoratifs, sans couleur en dur', () => {
  assert.deepEqual([...TABLEAU_SPACES].sort(), [...SPACE_IDS].sort(), 'chaque espace a son tableau');
  for (const sp of TABLEAU_SPACES) {
    const svg = tableauSvg(sp);
    assert.match(svg, /class="mvt-t-ciel"/); assert.match(svg, /class="mvt-t-relief"/);
    assert.equal(svg, tableauSvg(sp), 'reproductible');
    assert.ok(!/#[0-9a-f]{3,6}\b|rgb\(/i.test(svg), `${sp} : couleurs du thème seulement (CSS)`);
    assert.ok(svg.length < 6000, `${sp} : ${svg.length} octets`);
  }
  assert.equal(tableauSvg('inconnu'), '');
  assert.match(tableauHtml('soir', 'dashboard'), /aria-hidden="true"/);
  assert.equal(tableauHtml('soir', 'imprimer'), '', 'pas à l’impression');
  assert.equal(tableauHtml('', 'campaigns'), '', 'hors espace');
  const d = ridge('x', 100, 20);
  assert.match(d, /^M0 200L0 \d+/); assert.match(d, /L1200 200Z$/);
});

test('lettrine : ornement décoratif en tête, texte inchangé (lettre gardée), reproductible et sûr', () => {
  const long = '<p>Hamlin tient le bac du gué depuis trente ans. ' + 'x'.repeat(260) + '</p><p>Suite.</p>';
  const out = lettrineHtml(long, 'e1');
  assert.equal(strip(out), strip(long), 'même texte');
  assert.match(out, /^<p class="mvt-lettre"><span class="mvt-lettrine" aria-hidden="true" data-l="H" style="--mvt-orn:url\(&quot;data:image\/svg\+xml,[^"]+&quot;\)"><\/span>Hamlin/);
  assert.equal(lettrineHtml(long, 'e1'), out, 'même graine, même ornement');
  assert.equal(lettrineHtml('<p>Court.</p>', 'e1'), '<p>Court.</p>', 'texte court : rien');
  assert.equal(lettrineHtml('<h2>Titre</h2>' + long, 'e1'), '<h2>Titre</h2>' + long, 'ne commence pas par un paragraphe');
  assert.equal(lettrineHtml('<p>« Citation » ' + 'x'.repeat(300) + '</p>', 'e1').includes('mvt-lettrine'), false, 'ponctuation d’abord : rien');
  assert.match(lettrineHtml('<p>Élise ' + 'x'.repeat(300) + '</p>', 'e'), /data-l="É".*<\/span>Élise/, 'lettre accentuée');
  assert.match(lettrineHtml('<p>L’auberge ' + 'x'.repeat(300) + '</p>', 'e'), /data-l="L’".*<\/span>L’auberge/, 'apostrophe dessinée avec la lettre');
  assert.match(lettrineHtml('<p>L&#39;auberge ' + 'x'.repeat(300) + '</p>', 'e'), /data-l="L'".*<\/span>L&#39;auberge/, 'apostrophe droite');
  const svg = lettrineSvg('A');
  assert.equal(svg, lettrineSvg('A')); assert.notEqual(svg, lettrineSvg('B'));
  assert.ok(!/<script|on\w+=/i.test(svg));
  assert.ok(!/["'()]/.test(svgUrl(svg).slice(5, -2)), 'aucun guillemet ni parenthèse dans l’URL encodée');
  const r = rng('s'); const a = [r(), r(), r()];
  assert.ok(a.every((x) => x >= 0 && x < 1)); assert.deepEqual(a, ((g) => [g(), g(), g()])(rng('s')));
});

test('jetons du mouvement (charte § 8) : durées < 0,6 s, multipliées par --motion-scale ; versions fixes', () => {
  for (const [k, ms] of [['court', 120], ['moyen', 240], ['long', 480]]) {
    assert.ok(CSS.includes(`--mvt-duree-${k}: calc(${ms}ms * var(--motion-scale, 1));`), k);
    assert.ok(ms < 600);
  }
  for (const k of ['sortie', 'entree', 'ressort', 'rebond', 'liquide']) assert.ok(CSS.includes(`--mvt-courbe-${k}:`), k);
  assert.match(CSS, /:root\[data-motion="reduced"\] \.mvt-w::before, :root\[data-motion="none"\] \.mvt-w::before \{ transition: none; \}/);
  assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\)/);
  // aucune couleur en dur dans les règles (seulement les variables du thème), hors dessins de masque et reflet holographique
  const rules = CSS.replace(/url\("data:[^"]+"\)/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const hard = (rules.match(/#[0-9a-f]{3,8}\b/gi) || []).filter((c) => !['#000', '#ff8a8a', '#ffd36e', '#8affc1', '#7fc8ff', '#d79bff', '#ffb347'].includes(c.toLowerCase()));
  assert.deepEqual(hard, []);
});

test('textes du chantier : mêmes clés en français et en anglais, anglais sans mot français', () => {
  assert.deepEqual(Object.keys(texts.fr).sort(), Object.keys(texts.en).sort());
  for (const [k, v] of Object.entries(texts.en)) assert.ok(!/[àâçéèêëîïôûùüœ]/i.test(v), `${k} : ${v}`);
});
