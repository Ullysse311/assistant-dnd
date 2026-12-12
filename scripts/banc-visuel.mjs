// Banc visuel (4.0, chantier banc-visuel) : une commande pour mesurer et comparer l'apparence du site.
//   npm run banc:visuel -- [--sortie=<dossier>] [--themes=registre,registre-nuit,grimoire,forge] [--largeurs=390,1366,1920]
//                          [--langues=fr] [--roles=remy,noah] [--ecrans=cles|tout|<expression>] [--galerie] [--graines=a,b,c]
//                          [--sans-axe] [--dist=<client déjà assemblé>] [--rapport-seul] [--sources=<dossier>,<dossier>]
// Donne, dans <sortie> (par défaut /tmp/banc-visuel/<date-heure>) : captures de chaque écran pour chaque thème × largeur
// × langue × rôle (captures/), une planche par écran (planches/ : une ligne par thème, une colonne par largeur),
// l'inventaire de style calculé dans la page et l'analyse statique des feuilles et du JS, le contraste APCA, axe-core et
// les règles d'accessibilité maison, la galerie des cartes (--galerie), et le rapport (rapport.md, rapport.json).
// Les futures apparences s'ajoutent comme des thèmes (core/theme.js) : les passer dans --themes suffit.
// --rapport-seul refait le rapport depuis des passages déjà faits (--sources, plusieurs dossiers réunis).
// Rien n'est écrit dans le dépôt ; le client est assemblé dans <sortie>/dist (web/dist n'est pas touché).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inventaireStatique, syntheseBanc, rapportMarkdown, chiffresDe, PROPRIETES } from '../test/forge/lib/banc-visuel.mjs';
import { chiffresCharte } from '../test/forge/lib/banc-page.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
const drapeau = (n) => process.argv.includes(`--${n}`);
const horodatage = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
const sortie = path.resolve(arg('sortie', path.join('/tmp/banc-visuel', horodatage)));
const themes = arg('themes', 'registre,registre-nuit,grimoire,forge');
const largeurs = arg('largeurs', '390,1366,1920');
const langues = arg('langues', 'fr');
const roles = arg('roles', 'remy,noah');
const ecrans = arg('ecrans', 'cles');
const t0 = Date.now();
fs.mkdirSync(sortie, { recursive: true });

if (!drapeau('rapport-seul')) {
  let dist = arg('dist');
  if (!dist) {
    dist = path.join(sortie, 'dist');
    console.log(`banc visuel : assemblage du client dans ${dist}`);
    const b = spawnSync('node', ['scripts/build.mjs'], { cwd: racine, env: { ...process.env, GDG_DIST: dist }, stdio: 'inherit' });
    if (b.status !== 0) process.exit(b.status || 1);
  }
  const parties = ['captures', 'acces', 'style', ...(drapeau('sans-axe') ? [] : ['axe']), 'planches', ...(drapeau('galerie') ? ['galerie'] : [])];
  const args = [path.join(racine, 'test/forge/lib/affichage.py'), `--sortie=${sortie}`, `--dist=${path.resolve(dist)}`, `--parties=${parties.join(',')}`,
    `--themes=${themes}`, `--largeurs=${largeurs}`, `--langues=${langues}`, `--roles=${roles}`, `--graines=${arg('graines', 'grimoire,lanterne,ossuaire')}`];
  if (ecrans !== 'tout') args.push(`--ecrans=${ecrans}`);
  console.log(`banc visuel : python3 ${args.map((a) => a.replace(racine + '/', '')).join(' ')}`);
  const r = spawnSync('python3', args, { cwd: racine, stdio: 'inherit', env: { ...process.env, LOG_LEVEL: 'warn' } });
  if (!fs.existsSync(path.join(sortie, 'qa9.json'))) { console.error(`banc visuel : partie navigateur sans résultat (code ${r.status})`); process.exit(1); }
}

// ---- rapport
const sources = (arg('sources') || sortie).split(',').map((d) => path.resolve(d));
const lire = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const bancs = sources.map((d) => lire(path.join(d, 'banc.json'))).filter(Boolean);
const qa9 = sources.map((d) => lire(path.join(d, 'qa9.json'))).filter(Boolean);
const galeries = sources.map((d) => lire(path.join(d, 'galerie.json'))).filter(Boolean);
const synthese = syntheseBanc(bancs, arg('theme-ref') || themes.split(',')[0]);
const statique = inventaireStatique(racine);
const maison = {};
for (const b of bancs) for (const [cle, l] of Object.entries(b.maison || {})) for (const c of l) (maison[c] ||= []).push(cle);
const secondes = Math.round((Date.now() - t0) / 1000);
const dureeNav = qa9.reduce((s, q) => s + (q.chiffres?.secondes || 0), 0);
const md = rapportMarkdown({
  titre: 'Banc visuel', date: new Date().toISOString().slice(0, 16).replace('T', ' '), duree: drapeau('rapport-seul') ? dureeNav : secondes,
  commande: `npm run banc:visuel -- ${process.argv.slice(2).join(' ')}`.trim(), statique, ecrans: synthese.ecrans, themes: synthese.themes,
  apca: synthese.apca, apcaTheme: synthese.apcaTheme, axe: synthese.axe, axeTheme: synthese.axeTheme, maison, captures: synthese.captures,
  planches: sources.reduce((s, d) => s + (fs.existsSync(path.join(d, 'planches')) ? fs.readdirSync(path.join(d, 'planches')).length : 0), 0),
});
const galerie = galeries.length ? `\n## Galerie des cartes\n\n${galeries.map((g) => `${g.captures.length} captures (graines ${g.graines.join(', ')} ; thèmes ${g.themes.join(', ')} ; ${g.secondes} s) :\n\n${g.captures.map((c) => `- \`${c.fichier}\` : ${c.quoi}`).join('\n')}`).join('\n\n')}\n` : '';
fs.writeFileSync(path.join(sortie, 'rapport.md'), md + galerie);
// chiffres de départ (cumul du site, thème de référence) : de quoi comparer après la refonte
const site = synthese.themes[synthese.themeRef];
const cumul = site ? Object.fromEntries(PROPRIETES.map(([p]) => [p, { distinctes: site.proprietes[p]?.distinctes || 0, hors: (site.proprietes[p]?.hors || []).length }])) : null;
fs.writeFileSync(path.join(sortie, 'rapport.json'), JSON.stringify({
  sortie, sources, secondes, themeRef: synthese.themeRef, captures: synthese.captures, cumul,
  // premium-composants : part d'éléments bordés, textes hors échelle, ombres hors élévations, par thème
  charte: Object.fromEntries(Object.entries(synthese.themes).filter(([, c]) => c.charte).map(([t, c]) => [t, chiffresCharte(c.charte)])),
  statique: { horsThemes: chiffresDe(statique.cumul.horsThemes), js: chiffresDe(statique.cumul.js), themes: chiffresDe(statique.cumul.themes) },
  problemes: qa9.flatMap((q) => q.problemes || []).length, avertissements: qa9.flatMap((q) => q.avertissements || []).length,
}, null, 1));
console.log(`banc visuel : ${synthese.captures} captures, rapport ${path.join(sortie, 'rapport.md')} (${Math.floor(secondes / 60)} min ${secondes % 60} s)`);
