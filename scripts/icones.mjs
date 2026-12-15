#!/usr/bin/env node
// Base d'icônes des fiches de règles (4.0, chantier visuels) : copie depuis un dépôt game-icons.net (CC BY 3.0) les seules
// icônes citées par shared/visuels.js, prêtes à être teintées par le thème (fond noir retiré, aucune couleur : la forme
// prend `currentColor` via <use href="/icones/<nom>.svg#i">), et écrit web/icones/credits.json (icône → dossier de
// l'auteur). Outil de développement : le résultat est versionné, le serveur ne lit jamais le dépôt d'origine.
// 4.0.2 (visuels-fideles) : les icônes « croquis/<nom> » sont des croquis originaux du Grimoire, déjà dans
// web/icones/croquis/ (tracés par scripts/croquis.py) : rien à copier, seulement vérifiés et crédités au Grimoire.
//   node scripts/icones.mjs [--source=/chemin/game-icons] [--verifier] [--lucide]
// --verifier : ne copie rien, sort en erreur si une icône citée manque dans web/icones/ ou dans credits.json, ou si le
// sprite Lucide n'est pas à jour ; --lucide : écrit seulement le sprite des icônes d'outil (web/icons/lucide.svg).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconesCitees, AUTEURS, AUTEUR_CROQUIS, estCroquis } from '../shared/visuels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'icones');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const SOURCE = arg('source') || process.env.GAME_ICONS_DIR || '/tmp/game-icons';
const verifier = process.argv.includes('--verifier');

/** SVG game-icons → SVG teintable : chemins sans fond ni couleur, réunis dans <g id="i">. */
export function teintable(svg) {
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1] || '0 0 512 512';
  const paths = [...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"[^>]*\/?>/g)].map((m) => m[1]).filter((d) => !/^M0 0h512v512H0z$/i.test(d.trim()));
  if (!paths.length) throw new Error('aucun tracé');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"><g id="i">${paths.map((d) => `<path d="${d}"/>`).join('')}</g></svg>\n`;
}

// ------------------------------------------------------------ icônes d'outil : Lucide (4.0 premium, chantier premium-socle)
// Les icônes d'interface du prototype premium (design/premium/prototype) viennent de Lucide (licence ISC, paquet de
// développement lucide-static, jamais livré au client) : réunies dans un seul sprite web/icons/lucide.svg, un <symbol
// id="i-<nom>"> par icône, au trait de 1,75 (contrat § 2), teinté par currentColor ; core/icons.js lucide() pose
// <use href="/icons/lucide.svg#i-<nom>">. Ajouter une icône : son nom ici, puis node scripts/icones.mjs --lucide.
// 4.0 premium (premium-coquille) : treize de plus pour la coquille (espace MJ, barre latérale, menu « … », bandeau).
// 4.3 (rail) : message-square-warning, « Signaler un souci » du menu « … ».
export const LUCIDE = ['bell', 'book-open', 'castle', 'check', 'chevron-down', 'chevron-right', 'chevrons-up-down',
  'circle-help', 'coffee', 'compass', 'database', 'dices', 'drama', 'ellipsis', 'eye-off', 'feather', 'flame',
  'footprints', 'gem', 'heart', 'history', 'info', 'key-round', 'layout-grid', 'lock', 'log-out', 'map',
  'message-square-warning', 'minus',
  'moon', 'moon-star', 'music', 'palette', 'panel-left', 'pin', 'plus', 'quote', 'redo-2', 'search', 'settings',
  'shield', 'skull', 'sparkles', 'star', 'sun', 'sun-moon', 'terminal', 'trash-2', 'undo-2', 'user', 'user-round',
  'users', 'vote', 'wand-sparkles', 'zap'];
export const TRAIT_LUCIDE = 1.75;
const LUCIDE_SRC = path.join(ROOT, 'node_modules', 'lucide-static');
/** Sprite des icônes Lucide (texte du fichier web/icons/lucide.svg). */
export function spriteLucide(src = LUCIDE_SRC) {
  const version = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).version;
  const symboles = LUCIDE.map((n) => {
    const svg = fs.readFileSync(path.join(src, 'icons', `${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const corps = /<svg\b[^>]*>([\s\S]*)<\/svg>/.exec(svg)?.[1];
    if (!corps) throw new Error(`lucide : ${n} illisible`);
    // le trait est posé sur chaque symbole : <use> ne reprend pas les attributs de la racine du fichier
    return `<symbol id="i-${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${TRAIT_LUCIDE}" stroke-linecap="round" stroke-linejoin="round">${corps.replace(/\s*\n\s*/g, '').replace(/\s*\/>/g, '/>')}</symbol>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg"><!-- Lucide ${version} (https://lucide.dev), licence ISC : écrit par scripts/icones.mjs -->${symboles.join('')}</svg>\n`;
}
const SPRITE = path.join(ROOT, 'web', 'icons', 'lucide.svg');
const principal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (principal && (process.argv.includes('--lucide') || verifier)) {
  const attendu = spriteLucide();
  const actuel = fs.existsSync(SPRITE) ? fs.readFileSync(SPRITE, 'utf8') : '';
  if (verifier && actuel !== attendu) { console.error('web/icons/lucide.svg n\'est pas à jour (node scripts/icones.mjs --lucide)'); process.exit(1); }
  if (!verifier) { fs.writeFileSync(SPRITE, attendu); console.log(`${LUCIDE.length} icônes Lucide dans web/icons/lucide.svg`); process.exit(0); }
}

const noms = iconesCitees();
if (!principal) { /* importé (tests) : rien à faire */ } else if (verifier) {
  const credits = JSON.parse(fs.readFileSync(path.join(OUT, 'credits.json'), 'utf8'));
  const manque = noms.filter((n) => !fs.existsSync(path.join(OUT, `${n}.svg`)) || !credits[n] || (estCroquis(n) && credits[n] !== AUTEUR_CROQUIS));
  if (manque.length) { console.error(`icônes manquantes : ${manque.join(', ')}`); process.exit(1); }
  console.log(`${noms.length} icônes présentes`);
  process.exit(0);
}
if (principal) copierGameIcons();
/** Copie les icônes de game-icons citées par shared/visuels.js depuis le dépôt d'origine. */
function copierGameIcons() {
  if (!fs.existsSync(SOURCE)) { console.error(`dépôt game-icons introuvable : ${SOURCE} (--source=…)`); process.exit(1); }
  const auteurs = fs.readdirSync(SOURCE, { withFileTypes: true }).filter((d) => d.isDirectory() && AUTEURS[d.name]).map((d) => d.name).sort((a, b) => (a === 'lorc' ? -1 : b === 'lorc' ? 1 : a === 'delapouite' ? -1 : b === 'delapouite' ? 1 : a.localeCompare(b)));
  fs.mkdirSync(OUT, { recursive: true });
  const credits = {};
  const manque = [];
  for (const n of noms) {
    if (estCroquis(n)) { if (fs.existsSync(path.join(OUT, `${n}.svg`))) credits[n] = AUTEUR_CROQUIS; else manque.push(n); continue; }
    const a = auteurs.find((x) => fs.existsSync(path.join(SOURCE, x, `${n}.svg`)));
    if (!a) { manque.push(n); continue; }
    fs.writeFileSync(path.join(OUT, `${n}.svg`), teintable(fs.readFileSync(path.join(SOURCE, a, `${n}.svg`), 'utf8')));
    credits[n] = a;
}
  // icônes qui ne sont plus citées : retirées (seules les icônes utiles sont livrées ; le sprite Lucide est dans web/icons/)
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.svg') && !credits[f.slice(0, -4)]) fs.unlinkSync(path.join(OUT, f));
  fs.writeFileSync(path.join(OUT, 'credits.json'), `${JSON.stringify(Object.fromEntries(Object.entries(credits).sort()), null, 0)}\n`);
  if (manque.length) { console.error(`introuvables dans ${SOURCE} : ${manque.join(', ')}`); process.exit(1); }
  console.log(`${noms.length} icônes dans web/icones/ (dont ${noms.filter(estCroquis).length} croquis originaux)`);
}
