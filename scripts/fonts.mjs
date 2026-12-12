#!/usr/bin/env node
// Polices des thèmes hébergées par le Grimoire lui-même (pas d'appel à Google Fonts : vie privée, CSP stricte, hors ligne).
// Source : paquets npm @fontsource/* (licence SIL OFL 1.1). Sous-ensembles « latin » et « latin-ext » (français complet, Ÿ).
// Usage : npm i -D @fontsource/<famille>… puis node scripts/fonts.mjs  → web/fonts/*.woff2 + web/fonts/fonts.css
// FONTSOURCE_EXTRA (facultatif) : dossiers supplémentaires (séparés par « : ») où chercher un paquet @fontsource absent de
// node_modules (paquet téléchargé à part avec « npm pack », le temps de l'ajouter aux devDependencies).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'fonts');
const NM = process.env.FONTSOURCE_DIR || path.join(ROOT, 'node_modules', '@fontsource');
const EXTRA = String(process.env.FONTSOURCE_EXTRA || '').split(':').filter(Boolean);
/** Dossier du paquet @fontsource/<slug> : node_modules d'abord, puis FONTSOURCE_EXTRA. */
const pkgDir = (s) => [NM, ...EXTRA].map((d) => path.join(d, s)).find((d) => fs.existsSync(path.join(d, 'files'))) || path.join(NM, s);

// famille : [graisses normales], [graisses italiques]
// 4.0 (socle-v4, docs/DIRECTION_ARTISTIQUE.md § Typographie) : deux familles par apparence, rangées par apparence
// (shared/apparences.js). Celles de l'apparence par défaut vont dans fonts.css (lié par web/index.html) ; celles d'une
// autre apparence dans fonts-<id>.css, posé par core/theme.js quand l'apparence est choisie (chargement à la demande).
// Le navigateur ne télécharge d'un @font-face que ce qu'une page affiche. Sous-ensembles latin + latin-ext (Ÿ, ŒœŸ…).
export const POLICES = {
  topo: {
    'Source Sans 3': [[400, 600, 700], [400]], // texte, chiffres (égaux par défaut)
    'Pathway Extreme': [[600, 700]], // titres : signalétique de refuge
  },
  // 4.0 (apparences-a) : Taille-douce : capitales lapidaires gravées (Commissioner variable : évasement FLAR et volume
  // VOLM, paquet @fontsource-variable) et texte de livre gravé (Spectral, chiffres égaux)
  'taille-douce': {
    Commissioner: { variable: 'full', graisses: '100 900' },
    Spectral: [[400, 600, 700], [400]],
  },
  // Codex : titres et rubriques en textura dessinée pour l'écran (Texturina), texte de manuscrit (Alegreya, tnum)
  codex: {
    Texturina: [[500, 600, 700]],
    Alegreya: [[400, 600, 700], [400]],
  },
  // 4.0 (apparences-b) : L'Enseigne (taverne) et Carnet de rôdeur (forêt) ; Shantell Sans variable (paquet
  // @fontsource-variable, « full » : l'informalité INFM et le rebond BNCE, réglés par font-variation-settings)
  enseigne: {
    Bitter: [[400, 600, 700], [400]], // texte et chiffres (tnum) : slab d'écran, robuste dans la pénombre
    'Holtwood One SC': [[400]], // affiche en bois : titres de page et noms seulement
    'Shantell Sans': { variable: 'full', graisses: '300 800' }, // craie : seulement sur les ardoises
  },
  carnet: {
    'Ysabeau Office': [[400, 600, 700], [400]], // texte et chiffres (égaux par défaut)
    'Shantell Sans': { variable: 'full', graisses: '300 800' }, // titres manuscrits du carnet
  },
};
export const FONTS = Object.assign({}, ...Object.values(POLICES));
const SOUS_ENSEMBLES = {
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext': 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
};
const slug = (f) => f.toLowerCase().replace(/\s+/g, '-');

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.woff2') || /^fonts(-[\w-]+)?\.css$/.test(f)) fs.rmSync(path.join(OUT, f));
const tete = '/* Généré par scripts/fonts.mjs — polices SIL OFL 1.1 (voir LICENCES.md) */\n';
const lic = ['# Polices', '', 'Toutes les polices de ce dossier sont sous licence SIL Open Font License 1.1 (https://openfontlicense.org), distribuées par Fontsource (https://fontsource.org).', ''];
let n = 0, bytes = 0;
const PREMIERE = Object.keys(POLICES)[0];
for (const [app, familles] of Object.entries(POLICES)) {
  let css = tete;
  for (const [family, def] of Object.entries(familles)) {
    const s = slug(family);
    // police variable (axes au-delà de la graisse) : un fichier par sous-ensemble, paquet @fontsource-variable/<slug>
    if (!Array.isArray(def)) {
      const vdir = path.join(path.dirname(NM), '@fontsource-variable', s);
      for (const [sub, range] of Object.entries(SOUS_ENSEMBLES)) {
        const file = `${s}-${sub}-${def.variable}-normal.woff2`;
        const src = path.join(vdir, 'files', file);
        if (!fs.existsSync(src)) throw new Error(`Fichier absent : ${src} (npm i -D @fontsource-variable/${s})`);
        fs.copyFileSync(src, path.join(OUT, file));
        bytes += fs.statSync(src).size; n++;
        css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${def.graisses};font-display:swap;src:url(/fonts/${file}) format('woff2-variations'),url(/fonts/${file}) format('woff2');unicode-range:${range}}\n`;
      }
      const vpkg = JSON.parse(fs.readFileSync(path.join(vdir, 'package.json'), 'utf8'));
      lic.push(`- ${family} (variable) — ${vpkg.license || 'OFL-1.1'} — ${vpkg.author?.name || vpkg.author || ''}`.trim());
      continue;
    }
    const [normal = [], italic = []] = def;
    const dir = path.join(pkgDir(s), 'files');
    if (!fs.existsSync(dir)) throw new Error(`Paquet manquant : @fontsource/${s} (npm i -D @fontsource/${s})`);
    for (const [style, weights] of [['normal', normal], ['italic', italic]]) {
      for (const w of weights) {
        for (const [sub, range] of Object.entries(SOUS_ENSEMBLES)) {
          const file = `${s}-${sub}-${w}-${style}.woff2`;
          const src = path.join(dir, file);
          if (!fs.existsSync(src)) throw new Error(`Fichier absent : ${src}`);
          fs.copyFileSync(src, path.join(OUT, file));
          bytes += fs.statSync(src).size; n++;
          css += `@font-face{font-family:'${family}';font-style:${style};font-weight:${w};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${range}}\n`;
        }
      }
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir(s), 'package.json'), 'utf8'));
    // titulaire des droits : métadonnées Fontsource (attribution de la licence) quand elles existent, sinon l'auteur du paquet
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(path.join(pkgDir(s), 'metadata.json'), 'utf8')); } catch (e) { meta = null; }
    const holder = String(meta?.license?.attribution || '').split(/\s+\S+\.ttf:/)[0].trim() || pkg.author?.name || pkg.author || '';
    lic.push(`- ${family} — ${meta?.license?.type || pkg.license || 'OFL-1.1'} — ${holder}`.trim());
  }
  fs.writeFileSync(path.join(OUT, app === PREMIERE ? 'fonts.css' : `fonts-${app}.css`), css);
}

// une famille commune à deux apparences (Shantell Sans) : une seule ligne
fs.writeFileSync(path.join(OUT, 'LICENCES.md'), lic.filter((l, i) => !l.startsWith('- ') || lic.indexOf(l) === i).join('\n') + '\n');
console.log(`${n} fichiers de police (${Math.round(bytes / 1024)} Ko) et fonts.css écrits dans web/fonts/`);
