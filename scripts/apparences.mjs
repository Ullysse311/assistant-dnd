#!/usr/bin/env node
// Écrit les couleurs par rôles de chaque apparence active (shared/apparences.js) dans son fichier de jetons
// web/src/styles/apparences/<id>.css, entre « /* <couleurs générées> */ » et « /* </couleurs générées> */ ».
// Usage : node scripts/apparences.mjs [--verifier]  (--verifier : rend 1 si un fichier n'est pas à jour, sans rien écrire)
// test/shared/apparences.test.js vérifie que les fichiers sont à jour et que chaque couple utile passe le contraste.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPARENCE_DEFAUT, apparencesActives, rolesDe } from '../shared/apparences.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOSSIER = path.join(ROOT, 'web', 'src', 'styles', 'apparences');
const DEBUT = '/* <couleurs générées> */', FIN = '/* </couleurs générées> */';

const bloc = (sel, r) => `${sel} {\n${Object.entries(r).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`;

/** Bloc des couleurs d'une apparence : jour (sans attribut de mode), nuit, puis chaque autre accent par mode. Seule l'apparence
 *  par défaut pose aussi ses couleurs de jour sur `:where(:root)` (avant que le thème ne pose `data-apparence`) : un paquet
 *  d'apparence chargé plus tard ne doit pas remplacer ce repli. */
export function couleursCss(app) {
  const sel = `[data-apparence="${app.id}"]`;
  const out = [];
  for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
    const base = rolesDe(app.id, mode, app.accents[0].id);
    out.push(bloc(mode === 'nuit' ? `${sel}[data-mode="nuit"]` : app.id === APPARENCE_DEFAUT ? `:where(:root), ${sel}` : sel, base));
    for (const ac of app.accents.slice(1)) {
      const r = rolesDe(app.id, mode, ac.id);
      const diff = Object.fromEntries(Object.entries(r).filter(([k, v]) => base[k] !== v));
      const m = mode === 'jour' ? `:not([data-mode="nuit"])` : `[data-mode="nuit"]`;
      out.push(bloc(`${sel}${m}[data-accent="${ac.id}"]`, diff));
    }
  }
  // 4.0 (apparences-b) : sélecteurs qui gardent les couleurs de nuit en mode jour (cadre de bois, ardoises de L'Enseigne)
  if (app.scopesNuit?.length) {
    const sc = `:is(${app.scopesNuit.join(', ')})`;
    const base = rolesDe(app.id, 'nuit', app.accents[0].id);
    out.push(bloc(`${sel}:not([data-mode="nuit"]) ${sc}`, base));
    for (const ac of app.accents.slice(1)) {
      const r = rolesDe(app.id, 'nuit', ac.id);
      const diff = Object.fromEntries(Object.entries(r).filter(([k, v]) => base[k] !== v));
      out.push(bloc(`${sel}:not([data-mode="nuit"])[data-accent="${ac.id}"] ${sc}`, diff));
    }
  }
  return out.join('\n');
}
/** Contenu attendu du fichier de jetons (bloc des couleurs remplacé). */
export function fichierAJour(app, texte) {
  const i = texte.indexOf(DEBUT), j = texte.indexOf(FIN);
  if (i < 0 || j < i) throw new Error(`${app.id}.css : marques ${DEBUT} … ${FIN} introuvables`);
  return `${texte.slice(0, i + DEBUT.length)}\n${couleursCss(app)}\n${texte.slice(j)}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const verifier = process.argv.includes('--verifier');
  let faux = 0;
  for (const app of apparencesActives()) {
    const f = path.join(DOSSIER, `${app.id}.css`);
    const avant = fs.readFileSync(f, 'utf8');
    const apres = fichierAJour(app, avant);
    if (avant === apres) continue;
    if (verifier) { console.error(`${path.relative(ROOT, f)} n'est pas à jour (node scripts/apparences.mjs)`); faux++; }
    else { fs.writeFileSync(f, apres); console.log(`${path.relative(ROOT, f)} : couleurs écrites`); }
  }
  process.exit(faux ? 1 : 0);
}
