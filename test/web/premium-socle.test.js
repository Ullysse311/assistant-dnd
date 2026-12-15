// 4.0 premium (chantier premium-socle) : polices de la charte servies, icônes d'outil Lucide, crédits dans « À propos »,
// réglages sans matière ni repères décoratifs, couche de correspondance à la fin d'app.css.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LUCIDE, TRAIT_LUCIDE, spriteLucide } from '../../scripts/icones.mjs';
import { lucide } from '../../web/src/core/icons.js';
import { apparencesActives, APPARENCE_DEFAUT } from '../../shared/apparences.js';
import parts from '../../web/src/i18n/parts/premium-socle.js';

const lire = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

test('polices : Instrument Sans (romain et italique, latin et latin-ext) et la serif d’Atlas dans fonts.css, chaque autre serif à part', () => {
  const css = lire('web/fonts/fonts.css');
  for (const style of ['normal', 'italic']) {
    for (const sub of ['latin', 'latin-ext']) {
      assert.match(css, new RegExp(`font-family:'Instrument Sans';font-style:${style};font-weight:400 700;[^}]*instrument-sans-${sub}-wght-${style}\\.woff2`), `${style} ${sub}`);
    }
  }
  assert.match(css, /font-family:'Literata'/);
  for (const a of apparencesActives().filter((x) => x.id !== APPARENCE_DEFAUT)) {
    const f = lire(`web/fonts/fonts-${a.id}.css`);
    assert.match(f, new RegExp(`font-family:'${a.serif}'`), a.id);
    assert.doesNotMatch(f, /Instrument Sans/, `${a.id} : la sans est déjà dans fonts.css`);
  }
  // chaque fichier cité existe, et plus aucune police de costume n'est servie
  for (const m of [...css.matchAll(/url\(\/fonts\/([^)]+)\)/g)]) assert.ok(fs.existsSync(new URL(`../../web/fonts/${m[1]}`, import.meta.url)), m[1]);
  const fichiers = fs.readdirSync(new URL('../../web/fonts/', import.meta.url));
  for (const ancienne of ['source-sans-3', 'pathway-extreme', 'commissioner', 'spectral', 'texturina', 'bitter', 'holtwood', 'shantell', 'ysabeau']) {
    assert.ok(!fichiers.some((f) => f.startsWith(ancienne)), `${ancienne} retirée`);
  }
  // le préchargement de la page vise un fichier qui existe
  const pre = /<link rel="preload" as="font"[^>]*href="\/fonts\/([^"]+)"/.exec(lire('web/index.html'))?.[1];
  assert.equal(pre, 'instrument-sans-latin-wght-normal.woff2');
  assert.ok(fichiers.includes(pre));
});

test('icônes d’outil : sprite Lucide à jour, toutes les icônes du prototype, trait de 1,75 posé sur chaque symbole', () => {
  const sprite = lire('web/icons/lucide.svg');
  assert.equal(sprite, spriteLucide(), 'web/icons/lucide.svg : node scripts/icones.mjs --lucide');
  assert.equal(TRAIT_LUCIDE, 1.75);
  // les 41 icônes du prototype (design/premium/prototype/index.html), et les 13 de la coquille (premium-coquille :
  // espace MJ, barre latérale, menu « … », fil d'Ariane ; test/web/premium-coquille.test.js), et celle de
  // « Signaler un souci » (retours de la table, message-square-warning)
  assert.equal(LUCIDE.length, 41 + 13 + 1);
  assert.ok(LUCIDE.includes('message-square-warning'));
  for (const n of ['flame', 'dices', 'wand-sparkles', 'sun-moon', 'undo-2', 'chevrons-up-down']) assert.ok(LUCIDE.includes(n), n);
  const symboles = [...sprite.matchAll(/<symbol id="i-([a-z0-9-]+)"([^>]*)>/g)];
  assert.deepEqual(symboles.map((m) => m[1]), LUCIDE);
  for (const [, n, attrs] of symboles) assert.match(attrs, /stroke-width="1\.75"/, n);
  assert.match(sprite, /licence ISC/);
  // côté client : une référence au sprite, décorative
  assert.equal(lucide('flame', 'i-s'), '<svg class="ic ic-l i-s" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/icons/lucide.svg#i-flame"/></svg>');
});

test('crédits : icônes (game-icons, Lucide) et polices sous OFL dans « À propos », en français et en anglais', () => {
  assert.deepEqual(Object.keys(parts.fr), Object.keys(parts.en));
  for (const l of ['fr', 'en']) {
    const t = parts[l]['premium.credits'];
    for (const m of ['game-icons.net', 'Lucide', 'ISC', 'OFL', 'Instrument Sans', 'Literata', 'Piazzolla', 'Alegreya', 'Brygada 1918', 'Libre Caslon Text']) assert.ok(t.includes(m), `${l} : ${m}`);
  }
  assert.match(lire('web/src/views/settings.js'), /th\('premium\.credits'\)/);
});

test('réglages : plus de matière ni de repères décoratifs ; l’aperçu et la table de jeu posent matière 0 et écritures sobres', () => {
  const r = lire('web/src/views/_apparence-reglages.js');
  assert.doesNotMatch(r, /'a-matiere'|'a-ecritures'|socle\.ap\.matiere|socle\.ap\.ecritures/);
  assert.match(r, /data-matiere="0"/);
  assert.match(r, /data-ecritures="sobres"/);
  assert.match(r, /'a-density'/);
  assert.match(r, /'a-contraste'/);
  assert.match(lire('web/src/views/_scene-tv.js'), /data-matiere="0"/);
  assert.match(lire('web/index.html'), /data-accent="prusse" data-matiere="0"/);
  assert.doesNotMatch(lire('scripts/decoupage.mjs'), /setAttribute\('data-matiere'/);
});

test('assemblage : la couche de correspondance ferme app.css (après traitements.css)', () => {
  const b = lire('scripts/build.mjs');
  assert.match(b, /const finApp = \['composants\.css', 'ecrans\.css', 'traitements\.css', 'correspondance\.css'\]/);
});

test('titres de page : la chasse de chaque serif est posée par les jetons générés, aucune feuille de costume ne la change', () => {
  for (const a of apparencesActives()) {
    assert.ok(a.chasse > 5 && a.chasse < 9, `${a.id} : chasse ${a.chasse}`);
    assert.match(lire(`web/src/styles/apparences/${a.id}.css`), new RegExp(`--titre-chasse: ${String(a.chasse).replace('.', '\\.')};`), a.id);
    const perso = `web/src/styles/apparences/${a.id}-perso.css`;
    if (fs.existsSync(new URL('../../' + perso, import.meta.url))) assert.doesNotMatch(lire(perso), /--titre-chasse:/, perso);
  }
});
