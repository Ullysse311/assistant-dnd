#!/usr/bin/env node
// 3.1 (lot 7, IA1) : vues MCP Apps du connecteur Claude. Chaque web/src/mcp-apps/<vue>.js (sans « _ » au début)
// devient une page autonome web/dist/mcp-apps/<vue>.html : script et styles EN LIGNE, aucune ressource extérieure
// (le cadre de l'hôte n'a pas de réseau : politique de sécurité par défaut de MCP Apps). server/mcp/apps.js la sert
// comme ressource ui://grimoire/<vue> (text/html;profile=mcp-app).
// Styles : la charte de l'appli (themes/base.css et tous les thèmes : la vue prend le thème du membre), les feuilles
// d'écran dont la vue reprend les composants (STYLES), puis web/src/mcp-apps/vues.css.
// Appelé par scripts/build.mjs ; seul : node scripts/mcp-apps.mjs [--dev]. Le serveur assemble en mémoire (même
// fonction) si le fichier manque (tests, développement sans assemblage).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'web', 'src');
export const DOSSIER = path.join(SRC, 'mcp-apps');
/** Feuilles d'écran (web/src/styles) reprises par une vue, en plus de la charte. */
export const STYLES = Object.freeze({ carte: ['cartes.css'], 'bloc-stats': ['outils.css'] });
const CIBLES = ['chrome100', 'safari15.4', 'firefox110'];

/** Vues présentes (nom de fichier sans .js). */
export function vuesSources() {
  if (!fs.existsSync(DOSSIER)) return [];
  return fs.readdirSync(DOSSIER).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.slice(0, -3)).sort();
}

/** Une ressource extérieure ne passerait pas la politique de sécurité de l'hôte : seules les url(data:…) restent. */
export function sansReseau(css) {
  return css.replace(/url\(\s*(['"]?)(?!data:|#|%23)[^)'"]*\1\s*\)/gi, 'none').replace(/@import[^;]+;/gi, '');
}

/** Texte posé dans un <script> ou un <style> : aucune balise fermante ne peut s'y glisser. */
export const enLigne = (s, balise) => s.replace(new RegExp(`</(${balise})`, 'gi'), '<\\/$1');

/**
 * Assemble les vues demandées (toutes par défaut).
 * @param {{ minify?: boolean, vues?: string[], version?: string }} [o]
 * @returns {Promise<Map<string, string>>} nom de vue → page HTML
 */
export async function assembler({ minify = true, vues = vuesSources(), version = 'dev' } = {}) {
  const lire = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
  const themes = fs.readdirSync(path.join(SRC, 'themes')).filter((f) => f.endsWith('.css') && f !== 'base.css').sort();
  const charte = [lire('themes', 'base.css'), ...themes.map((f) => lire('themes', f))].join('\n');
  const propre = lire('mcp-apps', 'vues.css');
  const out = new Map();
  for (const vue of vues) {
    const entree = path.join(DOSSIER, `${vue}.js`);
    if (!fs.existsSync(entree)) throw new Error(`vue MCP Apps introuvable : ${vue}`);
    const js = await esbuild.build({
      entryPoints: [entree], bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2022', 'safari15.4'],
      minify, legalComments: 'none', charset: 'utf8', logLevel: 'silent', define: { __BUILD__: JSON.stringify(version) },
    });
    const css = [charte, ...(STYLES[vue] || []).map((f) => lire('styles', f)), propre].join('\n');
    const cssMin = minify ? (await esbuild.transform(css, { loader: 'css', minify: true, target: CIBLES })).code : css;
    out.set(vue, page(vue, js.outputFiles[0].text, sansReseau(cssMin)));
  }
  return out;
}

/** Page autonome d'une vue. Le thème est posé par la vue (classe theme-<id> sur <html>) dès l'arrivée du contexte de l'hôte. */
function page(vue, js, css) {
  return `<!DOCTYPE html>
<html lang="fr" class="theme-registre mcp-app" data-vue="${vue}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Grimoire de la Guilde</title>
<style>${enLigne(css, 'style')}</style>
</head>
<body>
<main id="vue" class="mcp-vue" aria-live="polite"></main>
<script>${enLigne(js, 'script')}</script>
</body>
</html>
`;
}

/**
 * Écrit les vues dans <dist>/mcp-apps/ (seulement celles qui ont changé) et retire celles qui n'existent plus.
 * @param {string} dist @param {{ minify?: boolean, version?: string }} [o]
 */
export async function ecrire(dist, o = {}) {
  const dir = path.join(dist, 'mcp-apps');
  fs.mkdirSync(dir, { recursive: true });
  const pages = await assembler(o);
  let octets = 0;
  for (const [vue, html] of pages) {
    const f = path.join(dir, `${vue}.html`);
    octets += Buffer.byteLength(html);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== html) fs.writeFileSync(f, html);
  }
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.html') && !pages.has(f.slice(0, -5))) fs.rmSync(path.join(dir, f));
  return { vues: pages.size, octets };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const dist = process.env.GDG_DIST ? path.resolve(process.env.GDG_DIST) : path.join(ROOT, 'web', 'dist');
  const r = await ecrire(dist, { minify: !process.argv.includes('--dev') });
  console.log(`[mcp-apps] ${r.vues} vue(s), ${(r.octets / 1024).toFixed(0)} Ko`);
}
