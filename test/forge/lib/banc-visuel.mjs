// Banc visuel (4.0, chantier banc-visuel) : fonctions pures du banc (sans navigateur), testées par
// test/server/banc-visuel.test.js.
// - analyserCss(texte) / analyserJs(texte) : analyse statique des feuilles (web/src/styles/**, web/src/themes/**) et des
//   styles en ligne du JS (style="…", .style.x = …, setProperty, cssText) : valeurs écrites en dur au lieu d'une
//   variable CSS (couleurs, tailles de police, rayons, ombres, espacements, bordures, durées, familles, graisses,
//   hauteurs de ligne) ;
// - inventaireStatique(racine) : l'analyse de tout le client, fichier par fichier, avec le cumul ;
// - syntheseEcrans(ecrans) et rapportMarkdown(…) : tableau par écran, cumul du site, APCA, axe-core, pour le rapport du
//   banc (scripts/banc-visuel.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { cumulerInventaires, chiffresCharte } from './banc-page.mjs';

/** Catégories relevées, dans l'ordre du rapport. */
export const CATEGORIES = ['couleurs', 'tailles', 'familles', 'graisses', 'hauteurs', 'rayons', 'ombres', 'espacements', 'bordures', 'durees'];
export const NOMS_CATEGORIES = {
  couleurs: 'couleurs en dur', tailles: 'tailles de police en dur', familles: 'familles de police en dur', graisses: 'graisses',
  hauteurs: 'hauteurs de ligne', rayons: "rayons d'arrondi en dur", ombres: 'ombres en dur', espacements: 'espacements en dur',
  bordures: 'épaisseurs de bordure en dur', durees: 'durées de transition ou d’animation en dur',
};

const NOMMEES = 'white|black|red|blue|green|gray|grey|silver|gold|orange|yellow|purple|pink|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|crimson|ivory|beige|tan|khaki|indigo|violet|salmon|coral|tomato|wheat|linen|snow|azure|cyan|magenta|darkred|darkgreen|darkblue|lightgray|lightgrey|darkgray|darkgrey|whitesmoke|gainsboro|goldenrod|firebrick|chocolate|sienna|peru|plum|orchid|lavender|turquoise';
const RE_COULEUR = new RegExp(`#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\\([^()]*\\)|\\b(?:${NOMMEES})\\b`, 'g');
const RE_LONGUEUR = /(?<![\w-])-?\d*\.?\d+(?:px|rem|em|%|vw|vh|vmin|vmax|pt|ch|ex|cqi|cqw|svh|dvh)\b/g;
const RE_DUREE = /(?<![\w-])\d*\.?\d+m?s\b/g;
const PROPS_COULEUR = /^(color|background|background-color|border|border-(top|right|bottom|left|block|inline)(-(start|end))?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?-color|outline|outline-color|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|column-rule|text-decoration|text-decoration-color|scrollbar-color|filter|stop-color|flood-color|lighting-color|-webkit-text-stroke|-webkit-text-stroke-color|-webkit-text-fill-color|text-emphasis-color)$/;
const PROPS_ESPACE = /^(margin|padding)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^(gap|row-gap|column-gap|grid-gap)$/;
const PROPS_BORDURE = /^(border|border-(top|right|bottom|left|block|inline)(-(start|end))?|border(-(top|right|bottom|left))?-width|outline|outline-width)$/;

/** Retire chaque `var(…)` (parenthèses équilibrées), son repli compris : ce qui reste est écrit en dur. */
export function sansVar(v) {
  let s = String(v);
  for (let i = s.indexOf('var('); i >= 0; i = s.indexOf('var(')) {
    let n = 0, j = i + 3;
    for (; j < s.length; j++) { if (s[j] === '(') n++; else if (s[j] === ')') { n--; if (n === 0) break; } }
    s = s.slice(0, i) + ' ' + s.slice(j + 1);
  }
  return s;
}

const vide = () => Object.fromEntries(CATEGORIES.map((c) => [c, {}]));
const ajoute = (acc, cat, v) => { const k = String(v).trim().replace(/\s+/g, ' '); if (k) acc[cat][k] = (acc[cat][k] || 0) + 1; };

/** Une déclaration (propriété, valeur) : ce qu'elle écrit en dur, ajouté à `acc` (catégorie → valeur → occurrences). */
export function analyserDeclaration(prop, valeur, acc = vide()) {
  const p = String(prop).trim().toLowerCase();
  if (!p || p.startsWith('--')) return acc;
  const brut = String(valeur).replace(/!important/g, '').trim();
  if (/\$\{/.test(brut)) return acc; // valeur calculée par le JS : ni jeton ni dur
  const v = sansVar(brut);
  // calc(var(--r) - 2px) : un décalage autour d'un jeton, pas une longueur en dur (les couleurs restent comptées)
  const derive = /calc\([^;]*var\(/.test(brut);
  if (derive) {
    if (PROPS_COULEUR.test(p)) for (const m of v.match(RE_COULEUR) || []) ajoute(acc, 'couleurs', m.toLowerCase());
    return acc;
  }
  if (PROPS_COULEUR.test(p)) for (const m of v.match(RE_COULEUR) || []) ajoute(acc, 'couleurs', m.toLowerCase());
  if (p === 'font-size') { const l = v.match(RE_LONGUEUR) || v.match(/\b(x?x-small|small|medium|large|x?x-large|smaller|larger)\b/g); if (l) ajoute(acc, 'tailles', v); }
  if (p === 'font') { const l = v.match(RE_LONGUEUR); if (l) ajoute(acc, 'tailles', l[0]); }
  if (p === 'font-family' && /[A-Za-z]/.test(v) && !/^\s*(inherit|initial|unset)\s*$/.test(v)) ajoute(acc, 'familles', v.split(',')[0].replace(/["']/g, ''));
  if (p === 'font-weight' && /\d|bold|light|normal/.test(v)) ajoute(acc, 'graisses', v);
  if (p === 'line-height' && /\d/.test(v)) ajoute(acc, 'hauteurs', v);
  if (/^border(-(top|bottom)-(left|right)|-(start|end)-(start|end))?-radius$/.test(p)) {
    const l = (v.match(RE_LONGUEUR) || []).filter((x) => parseFloat(x) !== 0);
    if (l.length) ajoute(acc, 'rayons', v);
  }
  if ((p === 'box-shadow' || p === 'text-shadow') && !/^\s*(none|inherit|initial|unset)?\s*$/.test(v) && (v.match(RE_LONGUEUR) || []).length) ajoute(acc, 'ombres', v.length > 90 ? v.slice(0, 87) + '…' : v);
  if (PROPS_ESPACE.test(p)) for (const m of v.match(RE_LONGUEUR) || []) if (parseFloat(m) !== 0) ajoute(acc, 'espacements', m);
  if (PROPS_BORDURE.test(p)) for (const m of v.match(/(?<![\w.-])\d*\.?\d+px\b/g) || []) if (parseFloat(m) !== 0) ajoute(acc, 'bordures', m);
  if (/^(transition|transition-duration|transition-delay|animation|animation-duration|animation-delay)$/.test(p)) for (const m of v.match(RE_DUREE) || []) if (parseFloat(m) !== 0) ajoute(acc, 'durees', m);
  return acc;
}

/** Déclarations d'une feuille de style (commentaires retirés) : [[propriété, valeur], …]. */
export function declarationsCss(texte) {
  const t = String(texte).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const re = /([-\w]+)\s*:\s*([^;{}]+?)\s*(?=;|\})/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    // un sélecteur (« a:hover », « ::before ») est suivi d'une accolade ouvrante : jamais pris (garde de l'expression)
    out.push([m[1], m[2]]);
  }
  return out;
}

/** Analyse d'une feuille : { declarations, jetonsDefinis, valeurs: { catégorie: { valeur: n } } }. */
export function analyserCss(texte) {
  const acc = vide();
  let declarations = 0, jetonsDefinis = 0, viaVar = 0;
  for (const [p, v] of declarationsCss(texte)) {
    declarations++;
    if (p.startsWith('--')) { jetonsDefinis++; continue; }
    if (/var\(/.test(v)) viaVar++;
    analyserDeclaration(p, v, acc);
  }
  return { declarations, jetonsDefinis, viaVar, valeurs: acc };
}

const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

/** Styles en ligne d'un fichier JS : style="…" et style='…' des gabarits, .style.prop = '…', setProperty('p', '…'),
    cssText = '…'. Les valeurs calculées (`${…}`) sont comptées à part. */
export function analyserJs(texte) {
  const t = String(texte);
  const acc = vide();
  let declarations = 0, dynamiques = 0, attributs = 0;
  const decls = (s) => {
    for (const d of s.split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const p = d.slice(0, i).trim(), v = d.slice(i + 1).trim();
      if (!/^-?-?[a-z][\w-]*$/i.test(p) || !v) continue;
      declarations++;
      if (/\$\{/.test(v)) { dynamiques++; continue; }
      analyserDeclaration(p, v, acc);
    }
  };
  for (const m of t.matchAll(/\bstyle=(?:\\?"([^"\\]*(?:\\.[^"\\]*)*)\\?"|'([^']*)')/g)) { attributs++; decls(m[1] ?? m[2] ?? ''); }
  for (const m of t.matchAll(/\.style\.cssText\s*[+]?=\s*(['"`])([\s\S]*?)\1/g)) decls(m[2]);
  for (const m of t.matchAll(/\.style\.([a-zA-Z]+)\s*=\s*(['"`])([^'"`]*)\2/g)) {
    if (m[1] === 'cssText') continue;
    declarations++;
    if (/\$\{/.test(m[3])) { dynamiques++; continue; }
    analyserDeclaration(kebab(m[1]), m[3], acc);
  }
  for (const m of t.matchAll(/\.style\.setProperty\(\s*(['"])([-\w]+)\1\s*,\s*(['"`])([^'"`]*)\3/g)) {
    declarations++;
    if (/\$\{/.test(m[4])) { dynamiques++; continue; }
    analyserDeclaration(m[2], m[4], acc);
  }
  return { declarations, dynamiques, attributs, valeurs: acc };
}

const fusion = (a, b) => { for (const c of CATEGORIES) for (const [v, n] of Object.entries(b[c] || {})) a[c][v] = (a[c][v] || 0) + n; return a; };
const occ = (m) => Object.values(m).reduce((s, n) => s + n, 0);

function fichiers(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...fichiers(p, ext));
    else if (ext.test(e.name)) out.push(p);
  }
  return out.sort();
}

/**
 * Analyse statique du client : feuilles des écrans et composants (web/src/styles), feuilles des thèmes (web/src/themes :
 * là, une couleur en dur dans une variable est la définition d'un jeton, comptée à part) et styles en ligne du JS
 * (web/src). Rend { feuilles: [{ fichier, … }], js: [{ fichier, … }], cumul: { css, themes, js, total } }.
 */
export function inventaireStatique(racine) {
  const rel = (f) => path.relative(racine, f).split(path.sep).join('/');
  const feuilles = [];
  const themes = [];
  // 4.0 (socle-v4) : les fichiers de jetons des apparences (styles/apparences/socle.css et <apparence>.css, ceux qui
  // portent le bloc de couleurs généré) sont des définitions de jetons, comptées avec les thèmes
  const jetons = (f, texte) => /[\\/]apparences[\\/]/.test(f) && (/socle\.css$/.test(f) || texte.includes('/* <couleurs générées> */'));
  for (const f of fichiers(path.join(racine, 'web/src/styles'), /\.css$/)) {
    const texte = fs.readFileSync(f, 'utf8');
    (jetons(f, texte) ? themes : feuilles).push({ fichier: rel(f), ...analyserCss(texte) });
  }
  for (const f of fichiers(path.join(racine, 'web/src/themes'), /\.css$/)) themes.push({ fichier: rel(f), ...analyserCss(fs.readFileSync(f, 'utf8')) });
  const js = [];
  for (const f of fichiers(path.join(racine, 'web/src'), /\.js$/)) {
    const r = analyserJs(fs.readFileSync(f, 'utf8'));
    if (r.declarations) js.push({ fichier: rel(f), ...r });
  }
  const somme = (l) => l.reduce((a, x) => fusion(a, x.valeurs), vide());
  const cumul = { css: somme(feuilles), themes: somme(themes), js: somme(js) };
  cumul.total = fusion(fusion(fusion(vide(), cumul.css), cumul.themes), cumul.js);
  cumul.horsThemes = fusion(fusion(vide(), cumul.css), cumul.js);
  return { feuilles, themes, js, cumul };
}

/** Chiffres d'une analyse : { catégorie: { distinctes, occurrences } }. */
export function chiffresDe(valeurs) {
  return Object.fromEntries(CATEGORIES.map((c) => [c, { distinctes: Object.keys(valeurs[c] || {}).length, occurrences: occ(valeurs[c] || {}) }]));
}

// ------------------------------------------------------------------------------------------------ inventaire calculé
/** Propriétés relevées dans la page, dans l'ordre du rapport, avec leur nom. */
export const PROPRIETES = [
  ['font-size', 'tailles de police'], ['font-family', 'familles'], ['font-weight', 'graisses'], ['line-height', 'hauteurs de ligne'],
  ['letter-spacing', 'approches'], ['color', 'couleurs de texte'], ['background-color', 'couleurs de fond'], ['border-color', 'couleurs de bordure'],
  ['border-width', 'épaisseurs de bordure'], ['border-radius', "rayons d'arrondi"], ['box-shadow', 'ombres'], ['margin', 'marges'],
  ['padding', 'rembourrages'], ['gap', 'gouttières (gap)'], ['transition-duration', 'durées de transition'],
];

/** Synthèse des écrans : { lignes: [{ ecran, elements, prop: distinctes, hors }], cumul }. ecrans : { clé: inventaire }. */
export function syntheseEcrans(ecrans) {
  const lignes = Object.entries(ecrans).filter(([, inv]) => inv && inv.proprietes).map(([ecran, inv]) => {
    const l = { ecran, elements: inv.elements };
    let hors = 0;
    for (const [p] of PROPRIETES) {
      l[p] = inv.proprietes[p]?.distinctes || 0;
      hors += (inv.proprietes[p]?.hors || []).length;
    }
    l.hors = hors;
    return l;
  });
  const cumul = cumulerInventaires(Object.values(ecrans));
  const couleurs = new Set();
  for (const p of ['color', 'background-color', 'border-color']) for (const v of Object.keys(cumul.proprietes[p]?.valeurs || {})) couleurs.add(v);
  cumul.couleursDistinctes = couleurs.size;
  const horsCouleurs = new Set();
  for (const p of ['color', 'background-color', 'border-color']) for (const v of cumul.proprietes[p]?.hors || []) horsCouleurs.add(v);
  cumul.couleursHorsJetons = horsCouleurs.size;
  return { lignes, cumul };
}

const cellule = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const top = (m, n = 12) => Object.entries(m || {}).sort((a, b) => b[1] - a[1]).slice(0, n);

/**
 * Rapport du banc en Markdown. o : { titre, date, commande, duree, statique, ecrans (inventaires par clé), apca (par clé),
 * axe (par clé : [{ id, impact, aide, noeuds, cible }]), maison (constats maison par clé), captures, planches }.
 */
export function rapportMarkdown(o) {
  const L = [];
  const st = o.statique;
  L.push(`# ${o.titre || 'Banc visuel'}`, '');
  if (o.date) L.push(`Passage du ${o.date}${o.duree != null ? `, ${Math.round(o.duree / 60)} min ${o.duree % 60} s` : ''}${o.commande ? ` : \`${o.commande}\`` : ''}.`, '');
  if (o.captures != null) L.push(`${o.captures} captures${o.planches ? `, ${o.planches} planches` : ''}.`, '');
  // ---- inventaire calculé
  const ecrans = o.ecrans || {};
  if (Object.keys(ecrans).length) {
    const { lignes, cumul } = syntheseEcrans(ecrans);
    L.push('## Inventaire de style : cumul du site (valeurs calculées des éléments visibles)', '');
    L.push(`${Object.keys(ecrans).length} écrans relevés (${cumul.elements} éléments visibles, toutes captures réunies). ${cumul.couleursDistinctes} couleurs différentes (texte, fond, bordure), dont ${cumul.couleursHorsJetons} ne correspondent à aucune variable du thème, même rendue translucide.`, '');
    L.push('| Propriété | valeurs différentes | hors jetons (valeurs) | occurrences hors jetons | les plus fréquentes |', '|---|---:|---:|---:|---|');
    for (const [p, nom] of PROPRIETES) {
      const q = cumul.proprietes[p];
      if (!q) continue;
      const verif = Object.values(ecrans).some((inv) => inv?.proprietes?.[p]?.verifiable);
      L.push(`| ${nom} (\`${p}\`) | ${q.distinctes} | ${verif ? q.hors.length : 'n. d.'} | ${verif ? q.occurrencesHors : 'n. d.'} | ${cellule(top(q.valeurs, 6).map(([v, n]) => `${v} ×${n}`).join(', '))} |`);
    }
    L.push('', '« hors jetons » : la valeur calculée ne correspond à la valeur d’aucune variable CSS déclarée sur la page (n. d. : pas de jeton de ce genre à comparer). Les aperçus d’un autre thème (Atelier, choix du thème) ne sont pas relevés.', '');
    L.push('## Inventaire de style : par écran (nombre de valeurs différentes)', '');
    const cols = ['font-size', 'font-family', 'font-weight', 'line-height', 'color', 'background-color', 'border-color', 'border-radius', 'box-shadow', 'margin', 'padding', 'gap'];
    L.push(`| Écran | éléments | ${cols.join(' | ')} | hors jetons |`, `|---|---:|${cols.map(() => '---:').join('|')}|---:|`);
    for (const l of lignes.sort((a, b) => a.ecran.localeCompare(b.ecran))) L.push(`| ${cellule(l.ecran)} | ${l.elements} | ${cols.map((c) => l[c]).join(' | ')} | ${l.hors} |`);
    L.push('');
  }
  // ---- comparaison des thèmes (matrice d'apparences)
  const th = o.themes || {};
  if (Object.keys(th).length > 1) {
    L.push('## Inventaire de style : par thème (cumul des écrans capturés dans chaque thème)', '');
    const cols = [['font-size', 'tailles'], ['font-family', 'familles'], ['color', 'couleurs de texte'], ['background-color', 'fonds'], ['border-color', 'bordures'], ['border-radius', 'rayons'], ['box-shadow', 'ombres'], ['padding', 'rembourrages']];
    L.push(`| Thème | captures | ${cols.map((c) => c[1]).join(' | ')} | couleurs hors jetons |`, `|---|---:|${cols.map(() => '---:').join('|')}|---:|`);
    for (const [t, c] of Object.entries(th)) {
      const hors = new Set(['color', 'background-color', 'border-color'].flatMap((p) => c.proprietes[p]?.hors || []));
      L.push(`| ${t} | ${c.ecrans} | ${cols.map(([p]) => c.proprietes[p]?.distinctes ?? 0).join(' | ')} | ${hors.size} |`);
    }
    L.push('');
  }
  // ---- charte haut de gamme (premium-composants) : bordures, échelle de texte, élévations, par thème et par écran
  const avecCharte = Object.entries(th).filter(([, c]) => c?.charte);
  const ecransCharte = Object.entries(ecrans).filter(([, c]) => c?.charte);
  if (avecCharte.length || ecransCharte.length) {
    L.push('## Charte haut de gamme : bordures, échelle de texte, élévations', '');
    L.push('Cible du contrat (design/premium/contrat.md) : moins de 8 % d’éléments visibles bordés ; aucune taille de texte hors de l’échelle 12 13 14 15 (16 au téléphone) 17 20 24 32 40 56 ; ombres prises parmi `--e-1`, `--e-2`, `--e-3`, reconnues à leur géométrie, quelle que soit leur teinte (les « anneaux », couches sans décalage ni flou, sont des filets : anneau de champ, puce au trait).', '');
    const ligne = (nom, c) => { const x = chiffresCharte(c); return `| ${cellule(nom)} | ${x.elements} | ${x.bordes} (${x.partBordes} %) | ${x.horsEchelle} / ${x.textes} (${x.partHorsEchelle} %) | ${x.ombresHors} / ${x.ombres} (${x.partOmbresHors} %)${x.anneaux ? `, dont ${x.anneaux} anneaux` : ''} | ${cellule(top(c.taillesHors, 5).map(([v, n]) => `${v} ×${n}`).join(', '))} |`; };
    const tete = (q) => [`| ${q} | éléments | bordés | textes hors échelle | ombres hors élévations | tailles hors échelle les plus fréquentes |`, '|---|---:|---:|---:|---:|---|'];
    if (avecCharte.length) { L.push(...tete('Thème')); for (const [t, c] of avecCharte) L.push(ligne(t, c.charte)); L.push(''); }
    if (ecransCharte.length) {
      L.push(...tete('Écran (thème de référence)'));
      for (const [e, c] of ecransCharte.sort((a, b) => a[0].localeCompare(b[0]))) L.push(ligne(e, c.charte));
      L.push('');
      const sources = (cle) => {
        const o = {};
        for (const [, c] of ecransCharte) for (const [k, n] of Object.entries(c.charte[cle] || {})) o[k] = (o[k] || 0) + n;
        return top(o, 20).map(([k, n]) => `\`${k}\` ×${n}`).join(', ') || 'aucun';
      };
      L.push(`Éléments bordés les plus fréquents (thème de référence) : ${sources('bordesPar')}.`, '');
      L.push(`Textes hors échelle les plus fréquents : ${sources('horsEchellePar')}.`, '');
      L.push(`Ombres hors élévations les plus fréquentes : ${sources('ombresHorsPar')}.`, '');
    }
  }
  // ---- inventaire statique
  if (st) {
    const c = chiffresDe(st.cumul.horsThemes);
    const ct = chiffresDe(st.cumul.themes);
    L.push('## Analyse statique des feuilles et des styles en ligne', '');
    L.push(`${st.feuilles.length} feuilles d’écrans et de composants (\`web/src/styles\`), ${st.themes.length} feuilles de thèmes (\`web/src/themes\`), ${st.js.length} fichiers JS avec des styles en ligne.`, '');
    L.push('| Catégorie | écrans + JS : valeurs différentes | occurrences | dont JS en ligne | thèmes : occurrences |', '|---|---:|---:|---:|---:|');
    const cj = chiffresDe(st.cumul.js);
    for (const k of CATEGORIES) L.push(`| ${NOMS_CATEGORIES[k]} | ${c[k].distinctes} | ${c[k].occurrences} | ${cj[k].occurrences} | ${ct[k].occurrences} |`);
    L.push('', 'Hors des thèmes, une valeur en dur est une valeur qui ne passe pas par une variable CSS (les replis de `var(--x, repli)` ne comptent pas). Dans les feuilles de thèmes, les définitions de variables (`--x: #…`) sont les jetons eux-mêmes et ne sont pas comptées.', '');
    const parFichier = [...st.feuilles, ...st.js].map((f) => ({ f: f.fichier, n: occ(f.valeurs.couleurs) + occ(f.valeurs.tailles) + occ(f.valeurs.rayons) + occ(f.valeurs.ombres) + occ(f.valeurs.espacements) }))
      .sort((a, b) => b.n - a.n).slice(0, 15);
    L.push('Fichiers qui écrivent le plus de valeurs en dur (couleurs, tailles, rayons, ombres, espacements) :', '');
    for (const x of parFichier) L.push(`- \`${x.f}\` : ${x.n}`);
    L.push('');
    for (const k of ['tailles', 'couleurs', 'rayons']) {
      L.push(`${NOMS_CATEGORIES[k]}, les plus fréquentes : ${top(st.cumul.horsThemes[k], 15).map(([v, n]) => `\`${v}\` ×${n}`).join(', ')}`, '');
    }
  }
  // ---- APCA
  const apca = o.apca || {};
  if (Object.keys(apca).length) {
    let mesures = 0, insuff = 0, aa = 0;
    const sous = { 75: 0, 60: 0, 45: 0, 30: 0 };
    const pires = [];
    for (const [k, r] of Object.entries(apca)) {
      if (!r) continue;
      mesures += r.mesures; insuff += r.insuffisants; aa += r.aaMaisApcaFaible;
      for (const s of [75, 60, 45, 30]) sous[s] += r.sous[s];
      for (const x of r.pires || []) pires.push({ ...x, ecran: k });
    }
    L.push('## Contraste APCA (avertissement ; la porte reste WCAG AA)', '');
    L.push(`${mesures} textes mesurés sur fond uni. Sous le seuil de leur rôle (75 courant, 60 secondaire, 45 gros titres) : **${insuff}** (${mesures ? Math.round((insuff / mesures) * 100) : 0} %), dont ${aa} qui passent pourtant AA. Sous Lc 75 : ${sous[75]} ; sous 60 : ${sous[60]} ; sous 45 : ${sous[45]} ; sous 30 : ${sous[30]}.`, '');
    if (o.apcaTheme && Object.keys(o.apcaTheme).length > 1) {
      L.push('Par thème (toutes les captures du thème) :', '', '| Thème | textes | sous le seuil du rôle | dont AA | sous Lc 75 | sous Lc 60 | le plus faible |', '|---|---:|---:|---:|---:|---:|---|');
      for (const [t, q] of Object.entries(o.apcaTheme)) L.push(`| ${t} | ${q.mesures} | ${q.insuffisants} | ${q.aaMaisApcaFaible} | ${q.sous75} | ${q.sous60} | ${q.pire ? cellule(`Lc ${q.pire.lc} « ${q.pire.texte} » (${q.pire.ecran}, ${q.pire.ou})`) : ''} |`);
      L.push('', `Détail du thème de référence :`, '');
    }
    L.push('| Écran | élément | texte | taille | Lc | seuil | WCAG | où |', '|---|---|---|---:|---:|---:|---:|---|');
    const vus = new Set();
    for (const x of pires.sort((a, b) => Math.abs(a.lc) - Math.abs(b.lc))) {
      const cle = `${x.el}|${x.texte}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      L.push(`| ${cellule(x.ecran)} | \`${cellule(x.el)}\` | ${cellule(x.texte)} | ${x.px} | ${x.lc} | ${x.seuil} | ${x.wcag} | ${cellule(x.ou || '')} |`);
      if (vus.size >= 25) break;
    }
    L.push('');
  }
  // ---- axe-core
  const axe = o.axe || {};
  if (Object.keys(axe).length) {
    const parRegle = {};
    for (const [k, l] of Object.entries(axe)) {
      for (const v of l || []) {
        const r = parRegle[v.id] || (parRegle[v.id] = { id: v.id, impact: v.impact, aide: v.aide, ecrans: new Set(), noeuds: 0, cible: v.cible, maison: v.maison });
        r.ecrans.add(k); r.noeuds += v.noeuds;
        if (v.impact === 'critical') r.impact = 'critical';
      }
    }
    const regles = Object.values(parRegle).sort((a, b) => (a.impact === b.impact ? b.ecrans.size - a.ecrans.size : a.impact === 'critical' ? -1 : 1));
    L.push('## axe-core (WCAG 2.0, 2.1, 2.2 A et AA) : constats « serious » et « critical »', '');
    L.push(`${Object.keys(axe).length} écrans analysés ; ${regles.length} règles en défaut.`, '');
    L.push('| Règle | impact | écrans | nœuds | aussi vu par les règles maison | exemple |', '|---|---|---:|---:|---|---|');
    for (const r of regles) L.push(`| \`${r.id}\` ${cellule(r.aide || '')} | ${r.impact} | ${r.ecrans.size} | ${r.noeuds} | ${r.maison ? 'oui (' + r.maison + ')' : 'non'} | \`${cellule((r.cible || '').slice(0, 70))}\` |`);
    L.push('');
    if (o.axeTheme && Object.keys(o.axeTheme).length > 1) {
      L.push('Par thème (nombre de captures où la règle est en défaut) :', '');
      for (const [t, m] of Object.entries(o.axeTheme)) L.push(`- ${t} : ${Object.entries(m).map(([id, n]) => `${id} ×${n}`).join(', ') || 'aucune'}`);
      L.push('');
    }
    L.push('### Par écran (thème de référence)', '');
    for (const [k, l] of Object.entries(axe).sort()) if (l && l.length) L.push(`- ${k} : ${l.map((v) => `${v.id} (${v.impact[0]}, ${v.noeuds})`).join(', ')}`);
    L.push('');
  }
  if (o.maison && Object.keys(o.maison).length) {
    L.push('## Règles maison (QA9)', '');
    for (const [c, ou] of Object.entries(o.maison).slice(0, 60)) L.push(`- ${cellule(c)} (${ou.slice(0, 4).join(' ; ')}${ou.length > 4 ? '…' : ''})`);
    L.push('');
  }
  return L.join('\n');
}

/** Règle maison (QA9, affichage.py AUDIT) qui voit déjà le même défaut qu'une règle axe-core : fragment du constat
    maison (dédoublonnage), ou absent. */
export const MAISON_POUR_AXE = Object.freeze({
  'color-contrast': 'contraste :', 'button-name': 'sans nom accessible', 'link-name': 'sans nom accessible', label: 'champ sans étiquette',
  'select-name': 'champ sans étiquette', 'image-alt': 'image sans alt', 'duplicate-id': 'id en double', 'duplicate-id-aria': 'id en double',
  'duplicate-id-active': 'id en double', 'aria-roles': 'rôle ARIA inconnu', 'aria-valid-attr-value': 'vers un id absent',
  'target-size': 'cible de moins de 44 px', 'html-has-lang': 'html lang=', 'html-lang-valid': 'html lang=', 'landmark-one-main': 'repère main',
  'landmark-no-duplicate-main': 'repère main', 'page-has-heading-one': 'aucun titre h1', 'heading-order': 'saut de niveau de titre',
  tabindex: 'tabindex positif', 'aria-hidden-focus': 'focalisable sous aria-hidden',
});

/** Constat maison de la même capture qui couvre cette règle axe-core, ou ''. */
export function maisonPour(regle, constats = []) {
  const frag = MAISON_POUR_AXE[regle];
  return (frag && constats.find((c) => c.includes(frag))) ? frag.replace(/\s*:$/, '') : '';
}

/** Clé d'écran d'une capture « role-lang-largeur-theme/ecran » : { combo, role, lang, w, theme, ecran }. */
export function decouperCle(cle) {
  const [combo, ecran] = String(cle).split('/');
  const m = /^([^-]+)-([a-z]{2})-(\d+)-(.+)$/.exec(combo || '');
  return m ? { combo, role: m[1], lang: m[2], w: Number(m[3]), theme: m[4], ecran } : { combo, ecran };
}

/**
 * Synthèse d'un ou plusieurs passages du banc (banc.json d'affichage.py) : inventaires par écran (thème de référence,
 * toutes largeurs et tous rôles réunis), cumul par thème, APCA et axe-core par écran (axe : nœuds au plus fort, règle
 * dédoublonnée avec les constats maison de la même capture). themeRef : thème de référence (défaut : le premier vu).
 */
export function syntheseBanc(bancs, themeRef) {
  const caps = bancs.flatMap((b) => b.captures || []);
  const ref = themeRef || caps[0]?.theme;
  const style = Object.assign({}, ...bancs.map((b) => b.style || {}));
  const apca = Object.assign({}, ...bancs.map((b) => b.apca || {}));
  const axe = Object.assign({}, ...bancs.map((b) => b.axe || {}));
  const maison = Object.assign({}, ...bancs.map((b) => b.maison || {}));
  const parEcran = {};
  const parTheme = {};
  for (const [cle, inv] of Object.entries(style)) {
    const d = decouperCle(cle);
    (parTheme[d.theme] ||= []).push(inv);
    if (d.theme === ref) (parEcran[d.ecran] ||= []).push(inv);
  }
  const ecrans = Object.fromEntries(Object.entries(parEcran).map(([k, l]) => [k, cumulerInventaires(l)]));
  const themes = Object.fromEntries(Object.entries(parTheme).map(([k, l]) => [k, cumulerInventaires(l)]));
  const apcaEcran = {};
  const apcaTheme = {};
  for (const [cle, r] of Object.entries(apca)) {
    const d = decouperCle(cle);
    if (!r) continue;
    const qt = apcaTheme[d.theme] ||= { mesures: 0, insuffisants: 0, aaMaisApcaFaible: 0, sous75: 0, sous60: 0, pire: null };
    qt.mesures += r.mesures; qt.insuffisants += r.insuffisants; qt.aaMaisApcaFaible += r.aaMaisApcaFaible; qt.sous75 += r.sous[75]; qt.sous60 += r.sous[60];
    for (const x of r.pires || []) if (!qt.pire || Math.abs(x.lc) < Math.abs(qt.pire.lc)) qt.pire = { ...x, ecran: d.ecran, ou: `${d.w} px, ${d.role}` };
    if (d.theme !== ref) continue;
    const q = apcaEcran[d.ecran] ||= { mesures: 0, sansFond: 0, sous: { 75: 0, 60: 0, 45: 0, 30: 0 }, insuffisants: 0, aaMaisApcaFaible: 0, pires: [] };
    q.mesures += r.mesures; q.sansFond += r.sansFond; q.insuffisants += r.insuffisants; q.aaMaisApcaFaible += r.aaMaisApcaFaible;
    for (const s of [75, 60, 45, 30]) q.sous[s] += r.sous[s];
    q.pires.push(...(r.pires || []).map((x) => ({ ...x, ou: `${d.w} px, ${d.role}` })));
  }
  const axeEcran = {};
  const axeTheme = {};
  for (const [cle, l] of Object.entries(axe)) {
    const d = decouperCle(cle);
    for (const v of l || []) {
      const t = axeTheme[d.theme] ||= {};
      t[v.id] = (t[v.id] || 0) + 1;
    }
    if (d.theme !== ref) continue;
    const parRegle = axeEcran[d.ecran] ||= {};
    for (const v of l || []) {
      const r = parRegle[v.id] ||= { ...v, noeuds: 0, ou: [], maison: '' };
      r.noeuds = Math.max(r.noeuds, v.noeuds);
      r.ou.push(`${d.w} px, ${d.role}`);
      r.maison = r.maison || maisonPour(v.id, maison[cle] || []);
    }
  }
  return {
    themeRef: ref, captures: caps.length, ecrans, themes, apca: apcaEcran, apcaTheme,
    axe: Object.fromEntries(Object.entries(axeEcran).map(([k, m]) => [k, Object.values(m)])), axeTheme,
  };
}
