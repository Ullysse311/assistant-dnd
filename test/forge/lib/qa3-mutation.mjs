// Forge, QA3 : test par mutation maison (sans dépendance) du moteur de règles (shared/rules).
// Un mutant change un seul endroit du code, sur une COPIE du dépôt (jamais le dossier de travail) :
//   - opérateurs : === ↔ !==, == ↔ !=, < → <= et >=, <= → < et >, > → >= et <=, >= → > et <, + ↔ -, * ↔ /, % → *,
//     += ↔ -=, ++ ↔ --, && ↔ ||, ?? → && ;
//   - conditions : ! retiré, true ↔ false ; Math.max ↔ Math.min, Math.floor ↔ Math.ceil ;
//   - constantes : un entier n devient n + 1 (les numéros de page des données ne sont pas des règles : laissés).
// Les chaînes, gabarits, commentaires et expressions régulières ne sont jamais touchés.
// Puis les tests qui passent réellement sur cet endroit (carte de couverture V8, fichier par fichier) sont lancés, les plus
// tueurs d'abord ; un mutant est « tué » si un test échoue (ou s'il tourne sans fin), « survivant » sinon, « non couvert »
// si aucun test n'y passe. Les tests : test/shared (node --test) et un contrôle QA3 rapide (propriétés sur des fiches au
// hasard, lib/qa3-controle.mjs). Score = tués / (tués + survivants + non couverts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// ------------------------------------------------------------ découpage du code (jetons)
const PONCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const AVANT_REGEX = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '=>', '==', '===', '!=', '!==', '<=', '>=', '&&', '||', '??', '+=', '-=', '*=', '/=', '%=', '...', 'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const MOTS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await', 'if', 'for', 'while', 'switch', 'const', 'let', 'var', 'function', 'export', 'import', 'from', 'default', 'class', 'extends']);
const estIdDebut = (c) => /[A-Za-z_$À-￿]/.test(c);
const estId = (c) => /[\w$À-￿]/.test(c);

/**
 * Jetons du code d'un fichier JS (hors chaînes, gabarits, commentaires et expressions régulières, qui sont sautés).
 * @param {string} src
 * @returns {{ t: 'id'|'num'|'p', v: string, debut: number, fin: number }[]}
 */
export function jetons(src) {
  const out = [];
  let prec = null; // dernier jeton significatif (pour distinguer division et expression régulière)
  const n = src.length;
  // saute un gabarit `…${…}…` (i sur l'accent grave) ; rend la position après la fin
  const gabarit = (j) => {
    j++;
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') return j + 1;
      if (c === '$' && src[j + 1] === '{') { j = code(j + 2, true); continue; }
      j++;
    }
    return j;
  };
  const chaine = (j) => { const q = src[j]; j++; while (j < n && src[j] !== q) { if (src[j] === '\\') j++; j++; } return j + 1; };
  const regex = (j) => { j++; let classe = false; while (j < n) { const c = src[j]; if (c === '\\') { j += 2; continue; } if (c === '[') classe = true; else if (c === ']') classe = false; else if (c === '/' && !classe) break; else if (c === '\n') break; j++; } j++; while (j < n && /[a-z]/i.test(src[j])) j++; return j; };
  // parcourt du code ; dans un gabarit (imbrique) : s'arrête à l'accolade fermante et n'émet rien
  function code(j, imbrique) {
    let prof = 0, p = null;
    const emettre = !imbrique;
    while (j < n) {
      const c = src[j];
      if (c === '/' && src[j + 1] === '/') { while (j < n && src[j] !== '\n') j++; continue; }
      if (c === '/' && src[j + 1] === '*') { const k = src.indexOf('*/', j + 2); j = k < 0 ? n : k + 2; continue; }
      if (/\s/.test(c)) { j++; continue; }
      if (c === '"' || c === "'") { j = chaine(j); p = { t: 's', v: 'str' }; if (emettre) prec = p; continue; }
      if (c === '`') { j = gabarit(j); p = { t: 's', v: 'tpl' }; if (emettre) prec = p; continue; }
      const pr = emettre ? prec : p;
      if (c === '/' && (!pr || (pr.t === 'p' && AVANT_REGEX.has(pr.v)) || (pr.t === 'id' && AVANT_REGEX.has(pr.v)))) { j = regex(j); p = { t: 's', v: 're' }; if (emettre) prec = p; continue; }
      let tok;
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[j + 1] || ''))) {
        let k = j;
        if (c === '0' && /[xob]/i.test(src[j + 1] || '')) { k += 2; while (k < n && /[0-9a-f_]/i.test(src[k])) k++; }
        else { while (k < n && /[0-9_.]/.test(src[k])) k++; if (/[eE]/.test(src[k] || '')) { k++; if (/[+-]/.test(src[k])) k++; while (k < n && /[0-9]/.test(src[k])) k++; } }
        if (src[k] === 'n') k++;
        tok = { t: 'num', v: src.slice(j, k), debut: j, fin: k };
      } else if (estIdDebut(c)) {
        let k = j + 1; while (k < n && estId(src[k])) k++;
        tok = { t: 'id', v: src.slice(j, k), debut: j, fin: k };
      } else {
        const v = PONCT.find((x) => src.startsWith(x, j)) || c;
        tok = { t: 'p', v, debut: j, fin: j + v.length };
        if (imbrique) {
          if (v === '{') prof++;
          else if (v === '}') { if (prof === 0) return j + 1; prof--; }
        }
      }
      j = tok.fin;
      p = tok;
      if (emettre) { out.push(tok); prec = tok; }
    }
    return j;
  }
  code(0, false);
  return out;
}

// ------------------------------------------------------------ mutants
const ECHANGES = { '===': ['!=='], '!==': ['==='], '==': ['!='], '!=': ['=='], '<': ['<=', '>='], '<=': ['<', '>'], '>': ['>=', '<='], '>=': ['>', '<'], '&&': ['||'], '||': ['&&'], '??': ['&&'], '+=': ['-='], '-=': ['+='], '++': ['--'], '--': ['++'] };
const ARITH = { '+': '-', '-': '+', '*': '/', '/': '*', '%': '*' };
const GENRE = { '===': 'condition', '!==': 'condition', '==': 'condition', '!=': 'condition', '<': 'limite', '<=': 'limite', '>': 'limite', '>=': 'limite', '&&': 'logique', '||': 'logique', '??': 'logique', '+=': 'calcul', '-=': 'calcul', '++': 'calcul', '--': 'calcul' };
const binaireApres = (j) => j && ((j.t === 'id' && !MOTS.has(j.v)) || j.t === 'num' || j.t === 's' || (j.t === 'p' && (j.v === ')' || j.v === ']')));

/** Vrai si le jeton k est un élément d'une liste faite seulement de littéraux ([3, 13], ['javelin', 6]) : des données. */
function dansTableDeDonnees(tk, k) {
  let j = k - 1;
  while (j >= 0 && (tk[j].t === 'num' || tk[j].t === 's' || (tk[j].t === 'p' && [',', '-'].includes(tk[j].v)))) j--;
  if (j < 0 || tk[j].v !== '[' || tk[j].t !== 'p') return false;
  const avant = tk[j - 1];
  if (avant && (avant.t === 'id' && !MOTS.has(avant.v) || (avant.t === 'p' && [')', ']'].includes(avant.v)))) return false; // x[1] : un indice
  let f = k + 1;
  while (f < tk.length && (tk[f].t === 'num' || tk[f].t === 's' || (tk[f].t === 'p' && [',', '-'].includes(tk[f].v)))) f++;
  return f < tk.length && tk[f].t === 'p' && tk[f].v === ']' && f - j > 2;
}

/** Vrai si un autre ?? se trouve dans la même expression (même niveau de parenthèses, sans virgule ni point-virgule). */
function autreNullish(tk, k) {
  const FIN = new Set([',', ';', '?', ':', '=', '=>', '+=', '-=', '||=', '&&=', '??=']);
  for (const dir of [-1, 1]) {
    let prof = 0;
    for (let j = k + dir; j >= 0 && j < tk.length; j += dir) {
      const v = tk[j].t === 'p' ? tk[j].v : null;
      if (!v) continue;
      if ('([{'.includes(v) && v.length === 1) { if (dir < 0) { if (prof === 0) break; prof--; } else prof++; continue; }
      if (')]}'.includes(v) && v.length === 1) { if (dir > 0) { if (prof === 0) break; prof--; } else prof++; continue; }
      if (prof === 0 && FIN.has(v)) break;
      if (prof === 0 && v === '??') return true;
    }
  }
  return false;
}

/**
 * Mutants d'un fichier : [{ id, fichier, debut, fin, avant, apres, ligne, genre }].
 * @param {string} src @param {string} fichier chemin relatif à la racine du dépôt
 */
export function mutantsDe(src, fichier) {
  const tk = jetons(src);
  const out = [];
  const lignes = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') lignes.push(i + 1);
  const ligneDe = (o) => { let a = 0, b = lignes.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (lignes[m] <= o) a = m; else b = m - 1; } return a + 1; };
  const ajouter = (t, apres, genre) => out.push({ id: `${fichier}:${t.debut}:${out.length}`, fichier, debut: t.debut, fin: t.fin, avant: t.v, apres, ligne: ligneDe(t.debut), genre });
  for (let k = 0; k < tk.length; k++) {
    const t = tk[k], av = tk[k - 1], ap = tk[k + 1];
    if (t.t === 'p') {
      if (t.v === '??' && autreNullish(tk, k)) continue; // a ?? b ?? c → a && b ?? c : du code invalide, pas un mutant
      for (const x of ECHANGES[t.v] || []) ajouter(t, x, GENRE[t.v]);
      if (ARITH[t.v] && binaireApres(av) && !(t.v === '-' && ap?.t === 'num' && av?.t === 'p')) ajouter(t, ARITH[t.v], 'calcul');
      if (t.v === '!' && ap && !(ap.t === 'p' && ap.v === '=')) ajouter(t, '', 'condition');
    } else if (t.t === 'id') {
      if (t.v === 'true') ajouter(t, 'false', 'condition');
      else if (t.v === 'false') ajouter(t, 'true', 'condition');
      else if (av?.v === '.' && tk[k - 2]?.v === 'Math' && ['max', 'min', 'floor', 'ceil'].includes(t.v)) ajouter(t, { max: 'min', min: 'max', floor: 'ceil', ceil: 'floor' }[t.v], 'calcul');
    } else if (t.t === 'num') {
      if (!/^\d+$/.test(t.v)) continue;
      if (av?.v === ':' && tk[k - 2]?.v === 'page') continue; // numéro de page du SRD : une référence, pas une règle
      if (dansTableDeDonnees(tk, k)) continue; // ['javelin', 6], [3, 13] : une ligne de données, pas le moteur
      ajouter(t, String(Number(t.v) + 1), 'constante');
    }
  }
  return out;
}

/** Applique un mutant au texte. */
export const muter = (src, m) => src.slice(0, m.debut) + m.apres + src.slice(m.fin);

// ------------------------------------------------------------ espace de travail (copie du dépôt)
const COPIES = ['shared', 'server', 'scripts', 'web/src', 'test/shared', 'test/forge/lib'];
/** Copie de travail : le code copié, le reste (données, docs, dépendances) relié par des liens. */
export function preparerEspace(racine, dossier) {
  fs.mkdirSync(dossier, { recursive: true });
  const lier = (rel) => { const src = path.join(racine, rel), dst = path.join(dossier, rel); if (!fs.existsSync(dst)) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.symlinkSync(src, dst); } };
  const copier = (rel) => fs.existsSync(path.join(racine, rel)) && fs.cpSync(path.join(racine, rel), path.join(dossier, rel), { recursive: true, filter: (s) => !s.includes(`${path.sep}__pycache__`) });
  for (const rel of COPIES) copier(rel);
  // le reste : lié (racine, web/, test/, test/forge/)
  const parents = new Set(COPIES.flatMap((c) => c.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  const lierSauf = (rel) => {
    for (const e of fs.readdirSync(path.join(racine, rel))) {
      const r = rel ? `${rel}/${e}` : e;
      if (['.git', 'forge-rapport'].includes(r) || COPIES.includes(r)) continue;
      if (parents.has(r)) { if (fs.statSync(path.join(racine, r)).isDirectory()) { fs.mkdirSync(path.join(dossier, r), { recursive: true }); lierSauf(r); } continue; }
      lier(r);
    }
  };
  lierSauf('');
  return dossier;
}

// ------------------------------------------------------------ exécution des tests
/** Lance une commande node dans l'espace ; rend { code, ms, delai }. */
function lancerNode(espace, args, { delaiMs = 60000, env = {} } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    // NODE_TEST_CONTEXT retiré : lancé depuis npm test, le lanceur de tests enfant se croirait sous-processus du parent
    const { NODE_TEST_CONTEXT: _ctx, NODE_V8_COVERAGE: _couv, ...propre } = process.env;
    const p = spawn(process.execPath, args, { cwd: espace, env: { ...propre, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (b) => { if (err.length < 4000) err += b; });
    let delai = false;
    const t = setTimeout(() => { delai = true; p.kill('SIGKILL'); }, delaiMs);
    p.on('close', (code) => { clearTimeout(t); resolve({ code: delai ? -1 : code ?? 1, ms: Date.now() - t0, delai, err }); });
  });
}
/** Commande d'un test : un fichier de test/shared, ou le contrôle QA3. */
const commande = (test) => (test === 'QA3' ? ['test/forge/lib/qa3-controle.mjs'] : ['--test', '--test-reporter=dot', '--test-concurrency=1', test]);
const commandeLot = (tests) => {
  const fichiers = tests.filter((t) => t !== 'QA3');
  return fichiers.length ? ['--test', '--test-reporter=dot', '--experimental-test-isolation=none', ...fichiers] : null;
};

/**
 * Couverture d'un test : pour chaque fichier visé (chemin relatif), les plages [début, fin, compte] des blocs V8.
 * @returns {Promise<{ ok: boolean, ms: number, plages: Map<string, number[][]> }>}
 */
async function couverture(espace, test, cibles, dossierCouv) {
  fs.rmSync(dossierCouv, { recursive: true, force: true });
  fs.mkdirSync(dossierCouv, { recursive: true });
  const r = await lancerNode(espace, commande(test), { delaiMs: 120000, env: { NODE_V8_COVERAGE: dossierCouv } });
  const plages = new Map();
  const url2rel = new Map(cibles.map((c) => [pathToFileURL(path.join(fs.realpathSync(espace), c)).href, c]));
  for (const f of fs.readdirSync(dossierCouv)) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dossierCouv, f), 'utf8')); } catch { continue; }
    for (const sc of j.result || []) {
      const rel = url2rel.get(sc.url);
      if (!rel) continue;
      const l = plages.get(rel) || [];
      for (const fn of sc.functions || []) for (const rg of fn.ranges || []) l.push([rg.startOffset, rg.endOffset, rg.count]);
      plages.set(rel, l);
    }
  }
  return { ok: r.code === 0, ms: r.ms, plages };
}
/** Vrai si l'endroit `o` a été exécuté dans l'une des exécutions (bloc le plus intérieur qui le contient, compte > 0). */
export function execute(plages, o) {
  // plusieurs processus (lanceur, fichier de test) : l'endroit est couvert si l'un d'eux l'a exécuté
  let meilleur = null;
  for (const [a, b, c] of plages || []) {
    if (a <= o && o < b) {
      if (!meilleur || b - a < meilleur[1] - meilleur[0]) meilleur = [a, b, c];
      else if (b - a === meilleur[1] - meilleur[0] && c > meilleur[2]) meilleur = [a, b, c];
    }
  }
  return !!meilleur && meilleur[2] > 0;
}
/** Plages exécutées, par processus fusionnées : un endroit est couvert si une plage intérieure qui le contient a compté. */
function fusionner(plages) {
  // les processus sont mêlés : on garde, pour chaque plage identique, le plus grand compte
  const m = new Map();
  for (const [a, b, c] of plages) { const k = `${a}:${b}`; if (!m.has(k) || m.get(k) < c) m.set(k, c); }
  return [...m].map(([k, c]) => { const [a, b] = k.split(':').map(Number); return [a, b, c]; });
}

// ------------------------------------------------------------ hasard reproductible
function hasard(graine) {
  let a = (Number(graine) >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Passage de mutation. `echantillon` : nombre de mutants tirés au hasard (graine) ; 0 = tous. `budgetMs` : au-delà, les
 * mutants restants ne sont pas lancés (comptés « pas lancés », hors score). `travailleurs` : copies en parallèle.
 * @param {{ racine: string, fichiers?: string[], echantillon?: number, graine?: number, budgetMs?: number, travailleurs?: number, journal?: (t: string) => void, dossier?: string }} o
 */
export async function passageMutation({ racine, fichiers, echantillon = 0, graine = 20261208, budgetMs = 30 * 60000, travailleurs = 1, journal = () => {}, dossier, avecControle = true } = {}) {
  const t0 = Date.now();
  const base = dossier || fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa3-mutation-'));
  const cibles = fichiers || fs.readdirSync(path.join(racine, 'shared', 'rules')).filter((f) => f.endsWith('.js') && !['index.js', 'types.js'].includes(f)).map((f) => `shared/rules/${f}`);
  try {
    // 1. une copie par travailleur
    const espaces = [];
    for (let w = 0; w < travailleurs; w++) espaces.push(preparerEspace(racine, path.join(base, `copie-${w}`)));
    // 2. les tests, et leur couverture (sur la copie 0, non mutée) ; un test déjà rouge n'est pas utilisé
    const tests = [...fs.readdirSync(path.join(racine, 'test', 'shared')).filter((f) => f.endsWith('.test.js')).sort().map((f) => `test/shared/${f}`), ...(avecControle ? ['QA3'] : [])];
    const couv = new Map(), duree = new Map(), rouges = [];
    for (const t of tests) {
      const c = await couverture(espaces[0], t, cibles, path.join(base, 'couverture'));
      if (!c.ok) { rouges.push(t); continue; }
      const p = new Map(); for (const [f, l] of c.plages) p.set(f, fusionner(l));
      couv.set(t, p); duree.set(t, c.ms);
    }
    journal(`QA3 mutation : couverture de ${couv.size} test(s) en ${Math.round((Date.now() - t0) / 1000)} s${rouges.length ? ` (déjà rouges, écartés : ${rouges.join(', ')})` : ''}`);
    // 3. les mutants
    const sources = new Map(cibles.map((f) => [f, fs.readFileSync(path.join(racine, f), 'utf8')]));
    let tous = cibles.flatMap((f) => mutantsDe(sources.get(f), f));
    const total = tous.length;
    // ordre tiré au hasard (graine) : un passage arrêté par le budget reste un échantillon honnête
    {
      const r = hasard(graine);
      const a = [...tous]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      tous = echantillon > 0 ? a.slice(0, echantillon) : a;
    }
    // 4. chaque mutant : les tests qui passent par là, les plus tueurs d'abord (appris en route), puis le reste
    const tueurs = new Map(tests.map((t) => [t, 0]));
    const ordre = (l) => [...l].sort((a, b) => (tueurs.get(b) - tueurs.get(a)) || (duree.get(a) - duree.get(b)));
    const resultats = [];
    let suivant = 0;
    const travailleur = async (espace) => {
      while (suivant < tous.length) {
        const m = tous[suivant++];
        if (Date.now() - t0 > budgetMs) { resultats.push({ ...m, etat: 'pas-lance' }); continue; }
        const couvrants = tests.filter((t) => couv.has(t) && execute(couv.get(t).get(m.fichier), m.debut));
        if (!couvrants.length) { resultats.push({ ...m, etat: 'non-couvert' }); continue; }
        const fichier = path.join(espace, m.fichier);
        fs.writeFileSync(fichier, muter(sources.get(m.fichier), m));
        let etat = 'survivant', par = null;
        try {
          // un mutant qui n'est pas du JavaScript valide ne compte pas (ni tué, ni survivant)
          if ((await lancerNode(espace, ['--check', m.fichier], { delaiMs: 15000 })).code !== 0) { resultats.push({ ...m, etat: 'invalide' }); continue; }
          const l = ordre(couvrants);
          const premiers = l.filter((t) => t !== 'QA3').slice(0, 3);
          const lots = [premiers, l.filter((t) => t !== 'QA3' && !premiers.includes(t)), l.includes('QA3') ? ['QA3'] : []].filter((x) => x.length);
          for (const lot of lots) {
            const args = lot[0] === 'QA3' ? commande('QA3') : commandeLot(lot);
            const attendu = lot.reduce((s, t) => s + (duree.get(t) || 1000), 0);
            const r = await lancerNode(espace, args, { delaiMs: Math.max(15000, attendu * 4) });
            if (r.code !== 0) {
              etat = r.delai ? 'tue-delai' : 'tue';
              // le tueur : seul dans le lot, ou le premier du lot (ordre appris)
              par = lot.length === 1 ? lot[0] : lot[0];
              tueurs.set(par, (tueurs.get(par) || 0) + 1);
              break;
            }
          }
        } finally { fs.writeFileSync(fichier, sources.get(m.fichier)); }
        resultats.push({ ...m, etat, ...(par ? { par } : {}), tests: couvrants.length });
        if (resultats.length % 25 === 0) journal(`QA3 mutation : ${resultats.length} / ${tous.length} mutants (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
    };
    await Promise.all(espaces.map((e) => travailleur(e)));
    const compte = (e) => resultats.filter((x) => x.etat === e).length;
    const tues = compte('tue') + compte('tue-delai');
    const lances = resultats.filter((x) => !['pas-lance', 'invalide'].includes(x.etat)).length;
    const survivants = resultats.filter((x) => x.etat === 'survivant' || x.etat === 'non-couvert').sort((a, b) => a.fichier.localeCompare(b.fichier) || a.debut - b.debut);
    const ligneSrc = (m) => sources.get(m.fichier).split('\n')[m.ligne - 1]?.trim().slice(0, 160) || '';
    return {
      total, tires: tous.length, lances, tues, tuesDelai: compte('tue-delai'), survivants: compte('survivant'), nonCouverts: compte('non-couvert'), pasLances: compte('pas-lance'), invalides: compte('invalide'),
      score: lances ? Math.round((tues / lances) * 1000) / 10 : 0, ms: Date.now() - t0, testsRouges: rouges,
      parFichier: Object.fromEntries(cibles.map((f) => { const l = resultats.filter((x) => x.fichier === f && !['pas-lance', 'invalide'].includes(x.etat)); const k = l.filter((x) => x.etat.startsWith('tue')).length; return [f, { lances: l.length, tues: k, score: l.length ? Math.round((k / l.length) * 1000) / 10 : null }]; })),
      tueurs: Object.fromEntries([...tueurs].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])),
      rescapes: survivants.map((m) => ({ fichier: m.fichier, ligne: m.ligne, genre: m.genre, avant: m.avant, apres: m.apres || '(retiré)', etat: m.etat, code: ligneSrc(m) })),
    };
  } finally {
    if (!dossier) fs.rmSync(base, { recursive: true, force: true });
  }
}
