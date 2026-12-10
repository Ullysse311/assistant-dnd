#!/usr/bin/env node
// Base d'icônes des fiches de règles (4.0, chantier visuels) : copie depuis un dépôt game-icons.net (CC BY 3.0) les seules
// icônes citées par shared/visuels.js, prêtes à être teintées par le thème (fond noir retiré, aucune couleur : la forme
// prend `currentColor` via <use href="/icones/<nom>.svg#i">), et écrit web/icones/credits.json (icône → dossier de
// l'auteur). Outil de développement : le résultat est versionné, le serveur ne lit jamais le dépôt d'origine.
//   node scripts/icones.mjs [--source=/chemin/game-icons] [--verifier]
// --verifier : ne copie rien, sort en erreur si une icône citée manque dans web/icones/ ou dans credits.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconesCitees, AUTEURS } from '../shared/visuels.js';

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

const noms = iconesCitees();
if (verifier) {
  const credits = JSON.parse(fs.readFileSync(path.join(OUT, 'credits.json'), 'utf8'));
  const manque = noms.filter((n) => !fs.existsSync(path.join(OUT, `${n}.svg`)) || !credits[n]);
  if (manque.length) { console.error(`icônes manquantes : ${manque.join(', ')}`); process.exit(1); }
  console.log(`${noms.length} icônes présentes`);
  process.exit(0);
}
if (!fs.existsSync(SOURCE)) { console.error(`dépôt game-icons introuvable : ${SOURCE} (--source=…)`); process.exit(1); }
const auteurs = fs.readdirSync(SOURCE, { withFileTypes: true }).filter((d) => d.isDirectory() && AUTEURS[d.name]).map((d) => d.name).sort((a, b) => (a === 'lorc' ? -1 : b === 'lorc' ? 1 : a === 'delapouite' ? -1 : b === 'delapouite' ? 1 : a.localeCompare(b)));
fs.mkdirSync(OUT, { recursive: true });
const credits = {};
const manque = [];
for (const n of noms) {
  const a = auteurs.find((x) => fs.existsSync(path.join(SOURCE, x, `${n}.svg`)));
  if (!a) { manque.push(n); continue; }
  fs.writeFileSync(path.join(OUT, `${n}.svg`), teintable(fs.readFileSync(path.join(SOURCE, a, `${n}.svg`), 'utf8')));
  credits[n] = a;
}
// icônes qui ne sont plus citées : retirées (seules les icônes utiles sont livrées)
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.svg') && !credits[f.slice(0, -4)]) fs.unlinkSync(path.join(OUT, f));
fs.writeFileSync(path.join(OUT, 'credits.json'), `${JSON.stringify(Object.fromEntries(Object.entries(credits).sort()), null, 0)}\n`);
if (manque.length) { console.error(`introuvables dans ${SOURCE} : ${manque.join(', ')}`); process.exit(1); }
console.log(`${noms.length} icônes copiées dans web/icones/`);
