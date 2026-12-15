// La Forge : logique du lanceur (scripts/forge.mjs), sans effet de bord sauf la lecture du dépôt et de git.
// Niveaux, étapes intégrées (UNIT, LINT, BUILD, E2E), découverte des couches, choix de ce qui tourne, tests des fichiers
// touchés, lecture des sorties de node --test et des scénarios, régressions et porte de version.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ATTENDUES, COUCHES_PREVUES, codeDeFichier } from './couches-prevues.mjs';

export const NIVEAUX = ['eclair', 'chantier', 'version', 'nuit'];
export const NOMS_NIVEAUX = { eclair: 'Éclair', chantier: 'Chantier', version: 'Version', nuit: 'Nuit' };
export const DUREES_VISEES = { eclair: 2 * 60, chantier: 12 * 60, version: 60 * 60, nuit: 3 * 3600 }; // secondes
/** Délai au-delà duquel une couche est arrêtée (secondes). */
export const DELAIS = { eclair: 10 * 60, chantier: 30 * 60, version: 2 * 3600, nuit: 6 * 3600 };

/** Étapes existantes du dépôt, lancées par le lanceur lui-même. */
export const ETAPES = {
  UNIT: { code: 'UNIT', nom: { fr: 'Tests unitaires (npm test)', en: 'Unit tests' }, niveaux: ['eclair', 'chantier', 'version', 'nuit'], ordre: 20 },
  LINT: { code: 'LINT', nom: { fr: 'Lint (npm run lint)', en: 'Lint' }, niveaux: ['version', 'nuit'], ordre: 15, inclusDans: 'QA2' },
  BUILD: { code: 'BUILD', nom: { fr: 'Assemblage du client (npm run build)', en: 'Client build' }, niveaux: ['chantier', 'version', 'nuit'], ordre: 30 },
  E2E: { code: 'E2E', nom: { fr: 'Scénarios de navigateur (test/e2e)', en: 'Browser scenarios' }, niveaux: ['chantier', 'version', 'nuit'], ordre: 70 },
};

/** Arguments de la ligne de commande → options. Lève une erreur lisible sur une option inconnue. */
export function lireArguments(argv) {
  const o = { niveau: null, couches: null, rapport: null, e2e: null, base: 'main', exigerPorte: false, liste: false, dossierCouches: null, aide: false, coeurs: null };
  for (const a of argv) {
    const [k, ...rest] = a.split('=');
    const v = rest.join('=');
    if (k === '--niveau') o.niveau = v;
    else if (k === '--couches') o.couches = v.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    else if (k === '--rapport') o.rapport = v;
    else if (k === '--e2e') o.e2e = v;
    else if (k === '--base') o.base = v;
    else if (k === '--exiger-porte') o.exigerPorte = true;
    else if (k === '--liste') o.liste = true;
    else if (k === '--dossier-couches') o.dossierCouches = v;
    else if (k === '--coeurs') { if (!/^\d+$/.test(v) || Number(v) < 1) throw new Error(`--coeurs attend un entier positif : ${a}`); o.coeurs = Number(v); }
    else if (k === '--aide' || k === '--help' || k === '-h') o.aide = true;
    else throw new Error(`option inconnue : ${a}`);
  }
  if (o.niveau && !NIVEAUX.includes(o.niveau)) throw new Error(`niveau inconnu : ${o.niveau} (${NIVEAUX.join(', ')})`);
  if (!o.niveau) o.niveau = 'eclair';
  return o;
}

/** Couches de test/forge/couches : [{ code, nom, niveaux, ordre, fichier }] et les fichiers illisibles. */
export async function decouvrirCouches(dossier) {
  const couches = [], erreurs = [];
  if (!fs.existsSync(dossier)) return { couches, erreurs };
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.mjs')).sort()) {
    const fichier = path.join(dossier, f);
    const attendu = codeDeFichier(f);
    try {
      const m = await import(pathToFileURL(fichier).href);
      const c = m.couche;
      if (!c || typeof c.code !== 'string' || !Array.isArray(c.niveaux) || typeof m.lancer !== 'function') throw new Error('« export const couche = { code, nom, niveaux } » et « export async function lancer » attendus');
      if (attendu && attendu !== c.code) throw new Error(`le fichier annonce ${attendu} mais la couche dit ${c.code}`);
      // 4.3 (Forge express) : parties de la couche et celles qui ne tournent que seules (calme), pour le lanceur parallèle
      const parties = Array.isArray(c.parties) ? c.parties : Array.isArray(m.PARTIES) ? m.PARTIES : null;
      const calme = c.calme === true || (Array.isArray(c.calme) && parties && c.calme.every((x) => parties.includes(x))) ? c.calme : null;
      couches.push({ code: c.code, nom: c.nom || { fr: c.code }, niveaux: c.niveaux, ordre: Number.isFinite(c.ordre) ? c.ordre : 50, fichier, ...(parties ? { parties } : {}), ...(calme ? { calme } : {}) });
    } catch (e) { erreurs.push({ fichier, message: e.message }); }
  }
  return { couches, erreurs };
}

/**
 * Ce qui tourne : { plan: [{ code, type: 'couche'|'etape', … }], absentes: [codes], inconnues: [codes] }.
 * `demandees` : liste explicite (--couches) ; sinon tout ce qui est marqué pour le niveau.
 */
export function choisir({ niveau, demandees = null, couches = [], e2e = null }) {
  const parCode = new Map(couches.map((c) => [c.code, c]));
  const plan = [];
  const absentes = [], inconnues = [];
  const ajouterEtape = (code, extra = {}) => plan.push({ ...ETAPES[code], type: 'etape', ...extra });
  if (demandees) {
    for (const code of demandees) {
      if (parCode.has(code)) plan.push({ ...parCode.get(code), type: 'couche' });
      // --couches=…,E2E garde le filtre --e2e (sans lui, toute la suite : 3.1, vu au lot 6)
      else if (ETAPES[code]) ajouterEtape(code, code === 'UNIT' ? { mode: 'complet' } : code === 'E2E' ? { filtre: e2e || null } : {});
      else if (COUCHES_PREVUES[code]) absentes.push(code);
      else inconnues.push(code);
    }
  } else {
    for (const c of couches) if (c.niveaux.includes(niveau)) plan.push({ ...c, type: 'couche' });
    for (const code of ATTENDUES[niveau] || []) if (!parCode.has(code)) absentes.push(code);
    const codes = new Set(plan.map((p) => p.code));
    for (const e of Object.values(ETAPES)) {
      if (!e.niveaux.includes(niveau)) continue;
      if (e.inclusDans && codes.has(e.inclusDans)) continue; // le lint est lancé par QA2
      if (e.code === 'UNIT') ajouterEtape('UNIT', { mode: niveau === 'eclair' ? 'touches' : 'complet' });
      else if (e.code === 'E2E') ajouterEtape('E2E', { filtre: e2e || null, saute: niveau === 'chantier' && !e2e ? 'aucun filtre --e2e : scénarios du domaine non lancés' : null });
      else ajouterEtape(e.code);
    }
    // les scénarios demandent un client assemblé
  }
  if (plan.some((p) => p.code === 'E2E' && !p.saute) && !plan.some((p) => p.code === 'BUILD')) ajouterEtape('BUILD');
  plan.sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code, 'fr', { numeric: true }));
  return { plan, absentes, inconnues };
}

// ---------------------------------------------------------------- fichiers touchés → tests unitaires
const git = (racine, args) => { const r = spawnSync('git', args, { cwd: racine, encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };

/** Fichiers touchés depuis `base` (commits de la branche, modifications en cours, nouveaux fichiers). null si git ne répond pas. */
export function fichiersTouches(racine, base = 'main') {
  const parts = [git(racine, ['diff', '--name-only', `${base}...HEAD`]), git(racine, ['diff', '--name-only', 'HEAD']), git(racine, ['ls-files', '--others', '--exclude-standard'])];
  if (parts.every((p) => p === null)) return null;
  return [...new Set(parts.filter(Boolean).join('\n').split('\n').map((s) => s.trim()).filter(Boolean))].sort();
}

/** Fichiers de documentation et les tests qui les tiennent. */
const TESTS_DOCS = ['test/server/api-doc.test.js', 'test/server/docs.test.js', 'test/server/env-doc.test.js', 'test/server/architecture-doc.test.js', 'test/shared/help.test.js', 'test/server/help.test.js', 'test/server/mcp.test.js'];

/**
 * Tests unitaires à lancer pour des fichiers touchés : { tests, tout, raison }.
 * Règles simples : un fichier de test se lance lui-même ; un fichier de code lance les tests qui l'importent, ceux qui
 * portent son nom, et (traces d'exécution) ceux qui appellent les routes de son fichier de routes ; un guide lance les
 * tests de la documentation ; la Forge lance ses propres tests. Un fichier de l'appli (server, shared, web/src) sans test
 * trouvé, un outil commun des tests ou plus de 25 fichiers de test : repli sur npm test (tout).
 */
export function testsPourFichiers(racine, fichiers, { tracesRoutes = null, routesParFichier = null } = {}) {
  const tous = [];
  for (const d of ['server', 'shared', 'web']) {
    const dir = path.join(racine, 'test', d);
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.js'))) tous.push(`test/${d}/${f}`);
  }
  const sources = new Map(tous.map((t) => [t, fs.readFileSync(path.join(racine, t), 'utf8')]));
  const importeurs = (cible) => tous.filter((t) => {
    for (const m of sources.get(t).matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      if (path.relative(racine, path.resolve(path.dirname(path.join(racine, t)), m[1])).split(path.sep).join('/') === cible) return true;
    }
    return false;
  });
  const choisis = new Set();
  const sansTest = [];
  for (const f of fichiers) {
    if (/^test\/(server|shared|web)\/[^/]+\.test\.js$/.test(f)) { if (sources.has(f)) choisis.add(f); continue; }
    if (/^test\/(server|shared|web)\/[^/]+\.js$/.test(f) || /^test\/(shared\/fixtures|fixtures)\//.test(f)) return { tests: tous.sort(), tout: true, raison: `outil commun des tests touché : ${f}` };
    if (f.startsWith('test/forge/') || f === 'scripts/forge.mjs') { for (const t of tous) if (/\/forge-[^/]+\.test\.js$/.test(t)) choisis.add(t); continue; }
    if (/^docs\/.+\.md$/.test(f) || /^README/.test(f) || f === 'deploy/.env.example') { for (const t of TESTS_DOCS) if (sources.has(t)) choisis.add(t); continue; }
    if (!/^(server|shared|web\/src|scripts)\/.+\.m?js$/.test(f)) continue; // ni code ni test (styles, données, notes…)
    const nom = path.basename(f).replace(/\.m?js$/, '').replace(/^_/, '');
    const trouves = new Set([...importeurs(f), ...tous.filter((t) => path.basename(t, '.test.js') === nom)]);
    if (tracesRoutes && routesParFichier && f.startsWith('server/routes/')) {
      const routes = new Set(routesParFichier.get(f) || []);
      for (const [t, rs] of tracesRoutes) if ([...rs].some((r) => routes.has(r))) trouves.add(t);
    }
    if (!trouves.size && !f.startsWith('scripts/')) sansTest.push(f); // un script sans test (outil en ligne de commande) ne force pas tout
    for (const t of trouves) if (sources.has(t)) choisis.add(t);
  }
  if (sansTest.length) return { tests: tous.sort(), tout: true, raison: `aucun test trouvé pour : ${sansTest.slice(0, 5).join(', ')}${sansTest.length > 5 ? '…' : ''}` };
  if (choisis.size > 25) return { tests: tous.sort(), tout: true, raison: `${choisis.size} fichiers de test concernés` };
  return { tests: [...choisis].sort(), tout: false, raison: null };
}

// ---------------------------------------------------------------- lecture des sorties
/** Sortie de node --test (une ou plusieurs suites) → { tests, pass, fail, skipped, echecs: [noms] }. */
export function lireSortieNodeTest(sortie) {
  const somme = (k) => [...sortie.matchAll(new RegExp(`^# ${k} (\\d+)`, 'gm'))].reduce((s, m) => s + Number(m[1]), 0);
  const echecs = [...sortie.matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
  return { tests: somme('tests'), pass: somme('pass'), fail: somme('fail'), skipped: somme('skipped'), echecs };
}
/** Sortie de test/e2e/run.py → { reussis, echecs, ignores, noms: [scénarios en échec] }. */
export function lireSortieE2e(sortie) {
  const m = [...sortie.matchAll(/^(\d+) réussi\(s\), (\d+) échec\(s\), (\d+) ignoré\(s\)/gm)].pop();
  return { reussis: m ? Number(m[1]) : 0, echecs: m ? Number(m[2]) : 0, ignores: m ? Number(m[3]) : 0, noms: [...sortie.matchAll(/^--- ÉCHEC : (.+)$/gm)].map((x) => x[1].trim()), resume: !!m };
}

// ---------------------------------------------------------------- régressions et porte
const MIEUX_HAUT = /(^|\.)(couverts|pass|tests|reussis)$/;
const MIEUX_BAS = /(^|\.)(non_couverts|fail|echecs|problemes|erreurs|suspects|avertissements)$/;

/**
 * Les chiffres de deux passages d'une étape ne se comparent que s'ils portent sur la même chose : même niveau et même
 * portée (`portee` : fichiers de test touchés, filtre des scénarios…). L'état et les problèmes se comparent toujours.
 */
const comparables = (actuel, precedent, e, p) => actuel.niveau === precedent.niveau && (e.portee ?? null) === (p.portee ?? null);

/** Régressions d'un rapport par rapport au précédent : [{ code, genre, message }]. */
export function regressions(actuel, precedent) {
  if (!precedent?.etapes) return [];
  const out = [];
  const avant = new Map(precedent.etapes.map((e) => [e.code, e]));
  for (const e of actuel.etapes || []) {
    const p = avant.get(e.code);
    if (!p || !['ok', 'echec', 'delai'].includes(e.etat) || !['ok', 'echec', 'delai'].includes(p.etat)) continue;
    if (p.etat === 'ok' && e.etat !== 'ok') out.push({ code: e.code, genre: 'etat', message: `${e.code} : verte au rapport précédent, en échec maintenant` });
    const vus = new Set((p.problemes || []).map((x) => `${x.message}|${x.ou || ''}`));
    for (const x of e.problemes || []) if (!vus.has(`${x.message}|${x.ou || ''}`)) out.push({ code: e.code, genre: 'probleme', message: `${e.code} : nouveau problème : ${x.message}${x.ou ? ` (${x.ou})` : ''}` });
    if (!comparables(actuel, precedent, e, p)) continue;
    for (const [k, v] of Object.entries(e.chiffres || {})) {
      const w = p.chiffres?.[k];
      if (typeof w !== 'number' || typeof v !== 'number' || v === w) continue;
      if ((MIEUX_HAUT.test(k) && v < w) || (MIEUX_BAS.test(k) && v > w)) out.push({ code: e.code, genre: 'chiffre', message: `${e.code} : ${k} ${w} → ${v}` });
    }
  }
  return out;
}

/** Évolution des chiffres (tous sens confondus) : [{ code, cle, avant, apres }]. */
export function evolutions(actuel, precedent) {
  if (!precedent?.etapes) return [];
  const avant = new Map(precedent.etapes.map((e) => [e.code, e]));
  const out = [];
  for (const e of actuel.etapes || []) {
    const p = avant.get(e.code);
    if (!p || !comparables(actuel, precedent, e, p)) continue;
    for (const [k, v] of Object.entries(e.chiffres || {})) if (typeof p.chiffres?.[k] === 'number' && p.chiffres[k] !== v) out.push({ code: e.code, cle: k, avant: p.chiffres[k], apres: v });
  }
  return out;
}

/** Porte de version : évaluée aux niveaux version et nuit (passage complet) ; verte si tout est vert et rien d'attendu ne manque. */
export function porte({ niveau, partiel, etapes, absentes }) {
  if (partiel) return { evaluee: false, verte: false, raisons: ['passage partiel (--couches)'] };
  if (!['version', 'nuit'].includes(niveau)) return { evaluee: false, verte: false, raisons: [`niveau ${NOMS_NIVEAUX[niveau]} : la porte se juge au niveau Version`] };
  const raisons = [];
  for (const e of etapes) {
    if (e.etat === 'echec') raisons.push(`${e.code} en échec`);
    if (e.etat === 'delai') raisons.push(`${e.code} arrêtée (délai dépassé)`);
    if (e.etat === 'ignoree' && e.code === 'E2E') raisons.push('scénarios de navigateur non lancés');
  }
  for (const a of absentes) raisons.push(`${a} absente`);
  return { evaluee: true, verte: raisons.length === 0, raisons };
}
