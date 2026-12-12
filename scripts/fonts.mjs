#!/usr/bin/env node
// Polices des apparences hébergées par le Grimoire lui-même (pas d'appel à Google Fonts : vie privée, CSP stricte, hors ligne).
// Source : paquets npm @fontsource/* et @fontsource-variable/* (licence SIL OFL 1.1). Sous-ensembles « latin » et « latin-ext » (français complet, Ÿ).
// Usage : npm i -D @fontsource/<famille>… puis node scripts/fonts.mjs  → web/fonts/*.woff2 + web/fonts/fonts.css
// FONTSOURCE_EXTRA (facultatif) : dossiers supplémentaires (séparés par « : ») où chercher un paquet @fontsource absent de
// node_modules (paquet téléchargé à part avec « npm pack », le temps de l'ajouter aux devDependencies).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { APPARENCE_DEFAUT, POLICE_OUTIL, apparence, apparencesActives } from '../shared/apparences.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'fonts');
const NM = process.env.FONTSOURCE_DIR || path.join(ROOT, 'node_modules', '@fontsource');
const EXTRA = String(process.env.FONTSOURCE_EXTRA || '').split(':').filter(Boolean);
/** Dossier du paquet @fontsource/<slug> : node_modules d'abord, puis FONTSOURCE_EXTRA. */
const pkgDir = (s) => [NM, ...EXTRA].map((d) => path.join(d, s)).find((d) => fs.existsSync(path.join(d, 'files'))) || path.join(NM, s);

// famille : [graisses normales], [graisses italiques] (paquet @fontsource/<slug>), ou { variable: '<axe>', graisses,
// italique } (paquet @fontsource-variable/<slug>, un fichier par sous-ensemble et par style).
// 4.0 premium (chantier premium-socle, design/premium/contrat.md § 2) : une sans pour l'outil (Instrument Sans, toutes
// apparences) et une serif de lecture par apparence (shared/apparences.js, champ « serif »), en coupe variable « wght »
// seule (pas l'axe de taille optique). Instrument Sans et la serif de l'apparence par défaut vont dans fonts.css (lié par
// web/index.html) ; la serif d'une autre apparence dans fonts-<id>.css, posé par core/theme.js quand l'apparence est
// choisie (chargement à la demande). Le navigateur ne télécharge d'un @font-face que ce qu'une page affiche.
// Polices de la 4.0 retirées (plus aucune apparence ne les lit) : Source Sans 3, Pathway Extreme, Commissioner, Spectral,
// Texturina, Alegreya statique, Bitter, Holtwood One SC, Shantell Sans, Ysabeau Office.
export const COUPES = {
  'Instrument Sans': { variable: 'wght', graisses: '400 700', italique: true },
  Literata: { variable: 'wght', graisses: '200 900', italique: true },
  Piazzolla: { variable: 'wght', graisses: '100 900', italique: true },
  Alegreya: { variable: 'wght', graisses: '400 900', italique: true },
  'Brygada 1918': { variable: 'wght', graisses: '400 700', italique: true },
  'Libre Caslon Text': [[400, 700], [400]],
};
const coupe = (f) => { if (!COUPES[f]) throw new Error(`Police sans coupe déclarée : ${f} (scripts/fonts.mjs, COUPES)`); return COUPES[f]; };
/** Polices rangées par apparence : l'apparence par défaut d'abord (fonts.css), avec la police de l'outil. */
export const POLICES = Object.fromEntries([
  apparence(APPARENCE_DEFAUT), ...apparencesActives().filter((a) => a.id !== APPARENCE_DEFAUT),
].map((a) => [a.id, a.id === APPARENCE_DEFAUT ? { [POLICE_OUTIL]: coupe(POLICE_OUTIL), [a.serif]: coupe(a.serif) } : { [a.serif]: coupe(a.serif) }]));
export const FONTS = Object.assign({}, ...Object.values(POLICES));
const SOUS_ENSEMBLES = {
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext': 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
};
const slug = (f) => f.toLowerCase().replace(/\s+/g, '-');

// Tables d'un fichier WOFF2 rangées par numéro (spécification W3C, « Known Table Tags »), jusqu'à « name » (le reste
// n'est pas lu : la table des noms est toujours parmi les premières dans les fichiers de Fontsource).
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/**
 * Mention de droits d'auteur écrite dans la police elle-même (table « name », entrée 0, Windows/Unicode), lue dans un
 * fichier WOFF2 sans dépendance (zlib de Node pour Brotli). Chaîne vide si le fichier ne se lit pas.
 * @param {Buffer} b
 */
export function droitsWoff2(b) {
  try {
    if (b.toString('latin1', 0, 4) !== 'wOF2') return '';
    const nb = b.readUInt16BE(12);
    let p = 48;
    const base128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const x = b[p++]; v = v * 128 + (x & 127); if (!(x & 128)) return v; } return v; };
    const tables = [];
    for (let i = 0; i < nb; i++) {
      const f = b[p++];
      let tag = WOFF2_TAGS[f & 63];
      if ((f & 63) === 63) { tag = b.toString('latin1', p, p + 4); p += 4; }
      const longueur = base128();
      const version = (f >> 6) & 3;
      const transformee = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
      tables.push({ tag, longueur: transformee ? base128() : longueur });
    }
    const donnees = zlib.brotliDecompressSync(b.subarray(p));
    let o = 0;
    for (const t of tables) {
      if (t.tag === 'name') {
        const nm = donnees.subarray(o, o + t.longueur);
        const n = nm.readUInt16BE(2), debut = nm.readUInt16BE(4);
        for (let i = 0; i < n; i++) {
          const r = 6 + i * 12;
          if (nm.readUInt16BE(r) !== 3 || nm.readUInt16BE(r + 6) !== 0) continue;
          const l = nm.readUInt16BE(r + 8), at = debut + nm.readUInt16BE(r + 10);
          let txt = '';
          for (let k = 0; k + 1 < l; k += 2) txt += String.fromCharCode(nm.readUInt16BE(at + k));
          return txt.trim();
        }
        return '';
      }
      o += t.longueur;
    }
  } catch { /* fichier illisible : pas de mention */ }
  return '';
}

/**
 * Titulaire des droits d'une famille, pour LICENCES.md : l'attribution des métadonnées Fontsource (première phrase, sans
 * la répétition par fichier « Famille-Style.ttf: … ») ; quand Fontsource n'en a pas, ou n'y a mis que l'auteur du paquet
 * (« Google Inc. », qui publie le paquet mais ne détient pas les droits), la mention écrite dans la police elle-même.
 * L'auteur du paquet n'est jamais pris pour le titulaire.
 * @param {{ pkg: any, meta: any, fichier: string }} o pkg : package.json, meta : metadata.json (ou null), fichier : un .woff2 copié
 */
export function titulaire({ pkg, meta, fichier }) {
  const auteur = String(pkg?.author?.name || pkg?.author || '').trim();
  const attrib = String(meta?.license?.attribution || '').split(/\s+\S+\.ttf:/)[0].trim();
  if (attrib && attrib !== auteur) return attrib;
  const dansLaPolice = fichier && fs.existsSync(fichier) ? droitsWoff2(fs.readFileSync(fichier)) : '';
  return dansLaPolice || attrib || '';
}

/** Lit le package.json et le metadata.json (facultatif) d'un paquet Fontsource. */
function lirePaquet(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf8')); } catch { meta = null; }
  return { pkg, meta };
}

/** Écrit web/fonts : fichiers woff2 (une copie par famille, même partagée par deux apparences), fonts*.css, LICENCES.md. */
export function generer() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.woff2') || /^fonts(-[\w-]+)?\.css$/.test(f)) fs.rmSync(path.join(OUT, f));
  const tete = '/* Généré par scripts/fonts.mjs — polices SIL OFL 1.1 (voir LICENCES.md) */\n';
  const lic = ['# Polices', '', 'Toutes les polices de ce dossier sont sous licence SIL Open Font License 1.1 (https://openfontlicense.org), distribuées par Fontsource (https://fontsource.org).', ''];
  /** familles déjà traitées : leurs règles @font-face (reprises telles quelles par une autre apparence) */
  const faites = new Map();
  let n = 0, bytes = 0;
  const PREMIERE = Object.keys(POLICES)[0];
  const copier = (src, file) => {
    if (!fs.existsSync(src)) throw new Error(`Fichier absent : ${src}`);
    fs.copyFileSync(src, path.join(OUT, file));
    bytes += fs.statSync(src).size; n++;
  };
  for (const [app, familles] of Object.entries(POLICES)) {
    let css = tete;
    for (const [family, def] of Object.entries(familles)) {
      if (faites.has(family)) { css += faites.get(family); continue; } // famille commune : déjà copiée et citée
      const s = slug(family);
      let regles = '';
      let dir, premier = '', variable = false;
      if (!Array.isArray(def)) {
        // police variable : un fichier par sous-ensemble et par style (romain, italique), paquet @fontsource-variable/<slug>
        variable = true;
        dir = path.join(path.dirname(NM), '@fontsource-variable', s);
        for (const style of def.italique ? ['normal', 'italic'] : ['normal']) {
          for (const [sub, range] of Object.entries(SOUS_ENSEMBLES)) {
            const file = `${s}-${sub}-${def.variable}-${style}.woff2`;
            const src = path.join(dir, 'files', file);
            if (!fs.existsSync(src)) throw new Error(`Fichier absent : ${src} (npm i -D @fontsource-variable/${s})`);
            copier(src, file);
            premier ||= path.join(OUT, file);
            regles += `@font-face{font-family:'${family}';font-style:${style};font-weight:${def.graisses};font-display:swap;src:url(/fonts/${file}) format('woff2-variations'),url(/fonts/${file}) format('woff2');unicode-range:${range}}\n`;
          }
        }
      } else {
        const [normal = [], italic = []] = def;
        dir = pkgDir(s);
        if (!fs.existsSync(path.join(dir, 'files'))) throw new Error(`Paquet manquant : @fontsource/${s} (npm i -D @fontsource/${s})`);
        for (const [style, weights] of [['normal', normal], ['italic', italic]]) {
          for (const w of weights) {
            for (const [sub, range] of Object.entries(SOUS_ENSEMBLES)) {
              const file = `${s}-${sub}-${w}-${style}.woff2`;
              copier(path.join(dir, 'files', file), file);
              premier ||= path.join(OUT, file);
              regles += `@font-face{font-family:'${family}';font-style:${style};font-weight:${w};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${range}}\n`;
            }
          }
        }
      }
      const { pkg, meta } = lirePaquet(dir);
      lic.push(`- ${family}${variable ? ' (variable)' : ''} — ${meta?.license?.type || pkg.license || 'OFL-1.1'} — ${titulaire({ pkg, meta, fichier: premier })}`.trim());
      faites.set(family, regles);
      css += regles;
    }
    fs.writeFileSync(path.join(OUT, app === PREMIERE ? 'fonts.css' : `fonts-${app}.css`), css);
  }
  fs.writeFileSync(path.join(OUT, 'LICENCES.md'), lic.join('\n') + '\n');
  return { n, bytes, familles: faites.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { n, bytes, familles } = generer();
  console.log(`${n} fichiers de police (${familles} familles, ${Math.round(bytes / 1024)} Ko) et fonts.css écrits dans web/fonts/`);
}
