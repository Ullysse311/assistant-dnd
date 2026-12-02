#!/usr/bin/env node
// Polices des thèmes hébergées par le Grimoire lui-même (pas d'appel à Google Fonts : vie privée, CSP stricte, hors ligne).
// Source : paquets npm @fontsource/* (licence SIL OFL 1.1). Sous-ensemble « latin » (couvre tout le français, œ et €).
// Usage : npm i -D @fontsource/<famille>… puis node scripts/fonts.mjs  → web/fonts/*.woff2 + web/fonts/fonts.css
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'fonts');
const NM = process.env.FONTSOURCE_DIR || path.join(ROOT, 'node_modules', '@fontsource');

// famille : [graisses normales], [graisses italiques]
export const FONTS = {
  'Alegreya SC': [[500, 700]], 'Alegreya Sans': [[400, 500, 700, 800], [400]], 'Almendra SC': [[400]], 'Atkinson Hyperlegible': [[400, 700], [400]],
  Bitter: [[400, 600], [400]], Cinzel: [[500, 700]], 'Cormorant SC': [[500, 700]], 'Crimson Pro': [[400, 600], [400]], 'EB Garamond': [[400, 600], [400]],
  Fondamento: [[400]], 'Fredericka the Great': [[400]], 'IBM Plex Sans': [[400, 600], [400]], 'IM Fell English SC': [[400]], Lato: [[400, 700], [400]],
  Lexend: [[400, 600]], 'Lilita One': [[400]], Marcellus: [[400]], 'Marcellus SC': [[400]], Metamorphous: [[400]], Mulish: [[400, 700], [400]],
  Nunito: [[400, 700], [400]], Pacifico: [[400]], 'Patrick Hand': [[400]], Quicksand: [[500, 700]], Rye: [[400]], Shojumaru: [[400]],
  'Source Sans 3': [[400, 600], [400]], Spectral: [[400, 600], [400]], 'Spectral SC': [[500]], Syne: [[600, 800]],
};
const RANGE = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const slug = (f) => f.toLowerCase().replace(/\s+/g, '-');

fs.mkdirSync(OUT, { recursive: true });
let css = '/* Généré par scripts/fonts.mjs — polices SIL OFL 1.1 (voir LICENCES.md) */\n';
const lic = ['# Polices', '', 'Toutes les polices de ce dossier sont sous licence SIL Open Font License 1.1 (https://openfontlicense.org), distribuées par Fontsource (https://fontsource.org).', ''];
let n = 0, bytes = 0;
for (const [family, [normal = [], italic = []]] of Object.entries(FONTS)) {
  const s = slug(family);
  const dir = path.join(NM, s, 'files');
  if (!fs.existsSync(dir)) throw new Error(`Paquet manquant : @fontsource/${s} (npm i -D @fontsource/${s})`);
  for (const [style, weights] of [['normal', normal], ['italic', italic]]) {
    for (const w of weights) {
      const file = `${s}-latin-${w}-${style}.woff2`;
      const src = path.join(dir, file);
      if (!fs.existsSync(src)) throw new Error(`Fichier absent : ${src}`);
      fs.copyFileSync(src, path.join(OUT, file));
      bytes += fs.statSync(src).size; n++;
      css += `@font-face{font-family:'${family}';font-style:${style};font-weight:${w};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${RANGE}}\n`;
    }
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(NM, s, 'package.json'), 'utf8'));
  lic.push(`- ${family} — ${pkg.license || 'OFL-1.1'} — ${pkg.author?.name || pkg.author || ''}`.trim());
}
fs.writeFileSync(path.join(OUT, 'fonts.css'), css);
fs.writeFileSync(path.join(OUT, 'LICENCES.md'), lic.join('\n') + '\n');
console.log(`${n} fichiers de police (${Math.round(bytes / 1024)} Ko) et fonts.css écrits dans web/fonts/`);
