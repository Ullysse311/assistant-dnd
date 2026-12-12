#!/usr/bin/env node
// Écrit les jetons de la charte (shared/apparences.js, seule source des valeurs) dans les feuilles des apparences :
//   - web/src/styles/apparences/<id>.css : rôles du contrat (design/premium/contrat.md § 3), jour, nuit, chaque accent,
//     puis les couleurs calculées des anciens écrans, entre « /* <couleurs générées> */ » et « /* </couleurs générées> */ » ;
//   - web/src/styles/apparences/socle.css : échelles communes (espaces, rayons, tailles, durées, courbes, police de
//     l'outil), entre « /* <échelles générées> */ » et « /* </échelles générées> */ » ;
//   - web/src/styles/apparences/correspondance.css : couche de correspondance (anciens noms → rôles), entre
//     « /* <correspondance générée> */ » et « /* </correspondance générée> */ ».
// Usage : node scripts/apparences.mjs [--check | --verifier]  (rend 1 si une feuille n'est pas à jour, sans rien écrire)
// test/shared/apparences.test.js vérifie que les feuilles sont à jour et que chaque couple utile passe le contraste.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPARENCE_DEFAUT, apparencesActives, jetonsCss, accentCss, echellesCss, CORRESPONDANCE } from '../shared/apparences.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOSSIER = path.join(ROOT, 'web', 'src', 'styles', 'apparences');
/** @type {Record<string, [string, string]>} */
const MARQUES = {
  couleurs: ['/* <couleurs générées> */', '/* </couleurs générées> */'],
  echelles: ['/* <échelles générées> */', '/* </échelles générées> */'],
  correspondance: ['/* <correspondance générée> */', '/* </correspondance générée> */'],
};

const bloc = (sel, r) => `${sel} {\n${Object.entries(r).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`;

/** Bloc des couleurs d'une apparence : jour (sans attribut de mode), nuit, puis chaque autre accent par mode. Seule l'apparence
 *  par défaut pose aussi ses couleurs de jour sur `:where(:root)` (avant que le thème ne pose `data-apparence`) : un paquet
 *  d'apparence chargé plus tard ne doit pas remplacer ce repli. */
export function couleursCss(app) {
  const sel = `[data-apparence="${app.id}"]`;
  const out = [];
  for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
    const base = { ...jetonsCss(app.id, mode, app.accents[0].id), 'color-scheme': mode === 'nuit' ? 'dark' : 'light' };
    out.push(bloc(mode === 'nuit' ? `${sel}[data-mode="nuit"]` : app.id === APPARENCE_DEFAUT ? `:where(:root), ${sel}` : sel, base));
    const m = mode === 'jour' ? ':not([data-mode="nuit"])' : '[data-mode="nuit"]';
    for (const ac of app.accents.slice(1)) out.push(bloc(`${sel}${m}[data-accent="${ac.id}"]`, accentCss(app.id, mode, ac.id)));
  }
  return out.join('\n');
}
/** Échelles communes (socle.css). */
export const echellesBloc = () => bloc(':root', echellesCss());
/** Couche de correspondance : posée sur tout porteur d'apparence (la page, un aperçu des Réglages). */
export const correspondanceBloc = () => bloc(':root, [data-apparence]', CORRESPONDANCE);

/** Remplace le bloc généré (entre les marques) d'une feuille. */
function remplacer(nom, texte, [debut, fin], contenu) {
  const i = texte.indexOf(debut), j = texte.indexOf(fin);
  if (i < 0 || j < i) throw new Error(`${nom} : marques ${debut} … ${fin} introuvables`);
  return `${texte.slice(0, i + debut.length)}\n${contenu}\n${texte.slice(j)}`;
}
/** Contenu attendu du fichier de jetons d'une apparence (bloc des couleurs remplacé). */
export const fichierAJour = (app, texte) => remplacer(`${app.id}.css`, texte, MARQUES.couleurs, couleursCss(app));

/** Toutes les feuilles écrites par ce script : [fichier, contenu attendu à partir du contenu actuel]. */
export function feuilles() {
  return /** @type {[string, (t: string) => string][]} */ ([
    ...apparencesActives().map((app) => [`${app.id}.css`, (t) => fichierAJour(app, t)]),
    ['socle.css', (t) => remplacer('socle.css', t, MARQUES.echelles, echellesBloc())],
    ['correspondance.css', (t) => remplacer('correspondance.css', t, MARQUES.correspondance, correspondanceBloc())],
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const verifier = process.argv.includes('--verifier') || process.argv.includes('--check');
  let faux = 0;
  for (const [nom, attendu] of feuilles()) {
    const f = path.join(DOSSIER, nom);
    const avant = fs.readFileSync(f, 'utf8');
    const apres = attendu(avant);
    if (avant === apres) continue;
    if (verifier) { console.error(`${path.relative(ROOT, f)} n'est pas à jour (node scripts/apparences.mjs)`); faux++; }
    else { fs.writeFileSync(f, apres); console.log(`${path.relative(ROOT, f)} : jetons écrits`); }
  }
  if (verifier && !faux) console.log('apparences : feuilles à jour');
  process.exit(faux ? 1 : 0);
}
