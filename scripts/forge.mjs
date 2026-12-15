#!/usr/bin/env node
// La Forge de qualité : lanceur unique (docs/FORGE.md).
//   node scripts/forge.mjs --niveau=eclair|chantier|version|nuit [--couches=QA2,QA4,UNIT] [--rapport=<dossier>]
//                          [--e2e=<filtre>] [--base=main] [--exiger-porte] [--liste] [--coeurs=N]
//   npm run forge -- --niveau=chantier --e2e=wiki
// Découvre les couches de test/forge/couches (une couche = un module), y ajoute les étapes existantes (UNIT = npm test,
// LINT, BUILD, E2E), lance ce que le niveau demande, puis écrit forge-rapport/rapport.{json,md,html} (régressions par
// rapport à forge-rapport/precedent.json, porte de version). 4.3 (Forge express) : les couches et étapes indépendantes
// tournent en même temps dans un budget de cœurs (test/forge/lib/ordonnanceur.mjs ; --coeurs=1 : l'une après l'autre),
// les mesures de temps (QA10 charge, endurance, banc ; QA9 images par seconde) seules à la fin. Code de sortie : 1 si une couche ou une étape échoue,
// 2 si la commande est mal écrite, 3 avec --exiger-porte quand la porte n'est pas verte ; une couche absente est
// signalée, jamais fatale. La Forge ne tourne jamais en production.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { NIVEAUX, NOMS_NIVEAUX, ETAPES, DELAIS, lireArguments, decouvrirCouches, choisir, fichiersTouches, testsPourFichiers, lireSortieNodeTest, lireSortieE2e, regressions, evolutions, porte } from '../test/forge/lib/lanceur.mjs';
import { COUCHES_PREVUES } from '../test/forge/lib/couches-prevues.mjs';
import { consignerTracesExecution, tracesExecution } from '../test/forge/lib/traces.mjs';
import { rapportMarkdown, rapportHtml } from '../test/forge/lib/rapport.mjs';
import { construireTaches, executer, parallelisme, coeursMachine, reunirPassages } from '../test/forge/lib/ordonnanceur.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(RACINE, 'test', 'forge', 'lib');
const AIDE = `La Forge de qualité (docs/FORGE.md)
  node scripts/forge.mjs [--niveau=eclair|chantier|version|nuit] [--couches=QA2,QA4,UNIT,LINT,BUILD,E2E]
                         [--rapport=<dossier>] [--e2e=<filtre>] [--base=<branche>] [--exiger-porte] [--liste] [--coeurs=N]
  Sans --niveau : éclair. --couches lance exactement ces couches ou étapes. --e2e filtre les scénarios (niveau chantier).
  --coeurs : budget de cœurs des couches lancées en même temps (par défaut ceux de la machine ; 1 : l'une après l'autre).
  Rapport : forge-rapport/rapport.html (et .md, .json).`;

let o;
try { o = lireArguments(process.argv.slice(2)); } catch (e) { console.error(`forge : ${e.message}\n\n${AIDE}`); process.exit(2); }
if (o.aide) { console.log(AIDE); process.exit(0); }
const RAPPORT = path.resolve(RACINE, o.rapport || 'forge-rapport');
const COUCHES = path.resolve(RACINE, o.dossierCouches || path.join('test', 'forge', 'couches'));
const { couches, erreurs: erreursCouches } = await decouvrirCouches(COUCHES);

if (o.liste) {
  console.log('Couches trouvées :');
  for (const c of couches) console.log(`  ${c.code.padEnd(5)} ${c.nom.fr} — niveaux : ${c.niveaux.join(', ')}`);
  for (const e of erreursCouches) console.log(`  ✗ ${path.relative(RACINE, e.fichier)} : ${e.message}`);
  console.log('Étapes intégrées :');
  for (const e of Object.values(ETAPES)) console.log(`  ${e.code.padEnd(5)} ${e.nom.fr} — niveaux : ${e.niveaux.join(', ')}${e.inclusDans ? ` (lancée par ${e.inclusDans} quand elle est là)` : ''}`);
  for (const n of NIVEAUX) { const c = choisir({ niveau: n, couches }); console.log(`${NOMS_NIVEAUX[n]} : ${c.plan.map((p) => p.code).join(', ')}${c.absentes.length ? ` (absentes : ${c.absentes.join(', ')})` : ''}`); }
  process.exit(0);
}

const { plan, absentes, inconnues } = choisir({ niveau: o.niveau, demandees: o.couches, couches, e2e: o.e2e });
if (inconnues.length) { console.error(`forge : couche ou étape inconnue : ${inconnues.join(', ')} (couches QA1 à QA13, étapes ${Object.keys(ETAPES).join(', ')})`); process.exit(2); }

fs.mkdirSync(path.join(RAPPORT, 'journaux'), { recursive: true });
fs.mkdirSync(path.join(RAPPORT, 'tmp'), { recursive: true });
const FICHIER = (n) => path.join(RAPPORT, n);
if (fs.existsSync(FICHIER('rapport.json'))) fs.copyFileSync(FICHIER('rapport.json'), FICHIER('precedent.json'));
const precedent = fs.existsSync(FICHIER('precedent.json')) ? JSON.parse(fs.readFileSync(FICHIER('precedent.json'), 'utf8')) : null;
const gitTexte = (args) => { const r = spawnSync('git', args, { cwd: RACINE, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const branche = gitTexte(['rev-parse', '--abbrev-ref', 'HEAD']);
const commit = gitTexte(['rev-parse', '--short', 'HEAD']);
const debut = Date.now();
const delai = DELAIS[o.niveau] * 1000;
const log = (t) => console.log(t);
// 4.3 (Forge express) : budget de cœurs, navigateurs des scénarios, ouvriers des captures de QA9, tâches
const coeurs = o.coeurs ?? coeursMachine();
const parallele = parallelisme(coeurs);
const taches = construireTaches(plan, { coeurs, niveau: o.niveau, precedent, parallele });

log(`La Forge — niveau ${NOMS_NIVEAUX[o.niveau]}${o.couches ? ` (partiel : ${o.couches.join(', ')})` : ''} : ${plan.map((p) => p.code).join(', ') || 'rien à lancer'}`);
if (coeurs > 1 && taches.length > 1) log(`En parallèle sur ${coeurs} cœur(s) : ${parallele.navigateurs} navigateurs pour les scénarios, ${parallele.ouvriers} ouvrier(s) de captures QA9${taches.some((t) => t.calme) ? ` ; seules à la fin : ${taches.filter((t) => t.calme).map((t) => (t.parties ? `${t.code} (${t.parties.join(', ')})` : t.code)).join(', ')}` : ''}`);
if (absentes.length) log(`Couches absentes (signalées, pas fatales) : ${absentes.join(', ')}`);
for (const e of erreursCouches) log(`✗ couche illisible ${path.relative(RACINE, e.fichier)} : ${e.message}`);

/** Lance une commande ; sortie gardée dans journaux/<nom>.log ; `ligne` reçoit chaque ligne. */
/**
 * @param {string} nom @param {string} cmd @param {string[]} args
 * @param {{ env?: Record<string, string>, ligne?: (l: string) => unknown }} [opts]
 */
function commande(nom, cmd, args, { env = {}, ligne = () => {} } = {}) {
  return new Promise((resolve) => {
    const journal = fs.createWriteStream(path.join(RAPPORT, 'journaux', `${nom}.log`));
    const p = spawn(cmd, args, { cwd: RACINE, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortie = '', reste = '', fini = false;
    const t = setTimeout(() => { if (!fini) { p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 5000).unref(); } }, delai);
    const lire = (d) => {
      const s = String(d); journal.write(s); sortie += s; if (sortie.length > 4_000_000) sortie = sortie.slice(-2_000_000);
      const lignes = (reste + s).split('\n'); reste = lignes.pop(); for (const l of lignes) ligne(l);
    };
    p.stdout.on('data', lire); p.stderr.on('data', lire);
    p.on('error', (e) => { fini = true; clearTimeout(t); journal.end(); resolve({ code: 127, sortie: String(e.message), delai: false }); });
    p.on('close', (code, signal) => { fini = true; clearTimeout(t); if (reste) ligne(reste); journal.end(); resolve({ code: code ?? 1, sortie, delai: !!signal }); });
  });
}

const couvertures = {};
/** @param {any} c élément du plan @param {any} [t] tâche (passage, parties) */
async function executerCouche(c, t = { id: c.code }) {
  const nom = t.id.replace(/:/g, '-');
  const args = path.join(RAPPORT, 'tmp', `args-${nom}.json`), sortie = path.join(RAPPORT, 'tmp', `resultat-${nom}.json`);
  fs.rmSync(sortie, { force: true });
  // 4.3 : parties du passage (principal ou calme), client de l'étape BUILD et ouvriers des captures pour QA9
  const extra = {};
  if (t.parties) extra.parties = t.parties;
  if (t.suite) extra.suite = true;
  if (c.code === 'QA9') {
    extra.ouvriers = parallele.ouvriers;
    if (resultats.get('BUILD')?.etat === 'ok') extra.dist = path.join(RAPPORT, 'dist');
  }
  fs.writeFileSync(args, JSON.stringify({ racine: RACINE, niveau: o.niveau, rapport: RAPPORT, couvertures, dossierCouches: COUCHES, ...extra }));
  const etiquette = t.passe === 'calme' ? `${c.code}·calme` : c.code;
  const r = await commande(nom, process.execPath, [path.join(LIB, 'executer-couche.mjs'), c.fichier, args, sortie], { ligne: (l) => l && log(`  [${etiquette}] ${l}`) });
  if (r.delai) return { etat: 'delai', chiffres: {}, problemes: [{ message: `arrêtée après ${DELAIS[o.niveau] / 60} min (niveau ${NOMS_NIVEAUX[o.niveau]})`, ou: path.relative(RACINE, c.fichier) }] };
  if (!fs.existsSync(sortie)) return { etat: 'echec', chiffres: {}, problemes: [{ message: `la couche s’est arrêtée sans résultat (code ${r.code}) : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: path.relative(RACINE, c.fichier) }] };
  const res = JSON.parse(fs.readFileSync(sortie, 'utf8'));
  if (res.couvre?.length) couvertures[c.code] = res.couvre;
  return { etat: res.ok ? 'ok' : 'echec', chiffres: res.chiffres, problemes: res.problemes, avertissements: res.avertissements, details: res.details, couvre: res.couvre };
}

const resultats = new Map();
async function executerEtape(e) {
  if (e.code === 'UNIT') {
    let fichiers = null, note = null;
    if (e.mode === 'touches') {
      const touches = fichiersTouches(RACINE, o.base);
      if (touches && !touches.length) return { etat: 'ignoree', note: `aucun fichier touché depuis ${o.base}`, chiffres: {}, problemes: [] };
      if (touches) {
        const { traces } = tracesExecution(FICHIER('traces-unitaires.json'));
        const tracesRoutes = new Map([...traces].map(([ref, s]) => [ref.replace(/^unit:/, ''), new Set([...s].map((k) => k.replace(/^route:/, '')))]));
        let routesParFichier = null;
        if (touches.some((f) => f.startsWith('server/routes/'))) {
          const { inventaire } = await import('../test/forge/lib/inventaire.mjs');
          routesParFichier = new Map();
          for (const x of (await inventaire(RACINE)).elements.filter((y) => y.genre === 'route')) { if (!routesParFichier.has(x.source)) routesParFichier.set(x.source, []); routesParFichier.get(x.source).push(x.id); }
        }
        const t = testsPourFichiers(RACINE, touches, { tracesRoutes, routesParFichier });
        if (!t.tout && !t.tests.length) return { etat: 'ignoree', note: `${touches.length} fichier(s) touché(s), aucun test unitaire concerné`, chiffres: { touches: touches.length }, problemes: [] };
        if (!t.tout) { fichiers = t.tests; note = `${touches.length} fichier(s) touché(s) → ${t.tests.length} fichier(s) de test`; } else note = `repli sur npm test : ${t.raison}`;
      } else note = 'git indisponible : repli sur npm test';
    }
    const brut = path.join(RAPPORT, 'traces-brutes');
    fs.rmSync(brut, { recursive: true, force: true });
    const env = { FORGE_TRACES: brut, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${path.join(LIB, 'traces-routes.mjs')}`.trim() };
    if (note) log(`  [UNIT] ${note}`);
    const r = fichiers ? await commande('UNIT', process.execPath, ['--test', '--test-concurrency=1', ...fichiers], { env, ligne: (l) => /^not ok /.test(l) && log(`  [UNIT] ${l}`) })
      : await commande('UNIT', 'npm', ['test'], { env, ligne: (l) => /^not ok /.test(l) && log(`  [UNIT] ${l}`) });
    const n = consignerTracesExecution(brut, FICHIER('traces-unitaires.json'), { commit, complet: !fichiers });
    fs.rmSync(brut, { recursive: true, force: true });
    const s = lireSortieNodeTest(r.sortie);
    const portee = fichiers ? `fichiers touchés ${createHash('sha1').update(fichiers.join('\n')).digest('hex').slice(0, 8)}` : 'complet';
    const chiffres = { fichiers: fichiers ? fichiers.length : null, tests: s.tests, pass: s.pass, fail: s.fail, skipped: s.skipped, traces: n };
    if (chiffres.fichiers === null) delete chiffres.fichiers;
    if (r.delai) return { etat: 'delai', note, portee, chiffres, problemes: [{ message: 'tests arrêtés : délai dépassé', ou: 'UNIT' }] };
    const problemes = s.echecs.map((x) => ({ message: `test en échec : ${x}`, ou: 'journaux/UNIT.log' }));
    if (r.code !== 0 && !problemes.length) problemes.push({ message: `tests en échec (code ${r.code}) : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: 'journaux/UNIT.log' });
    return { etat: r.code === 0 ? 'ok' : 'echec', note, portee, chiffres, problemes };
  }
  if (e.code === 'LINT') {
    const { verifierLint } = await import('../test/forge/couches/qa2-contrat-statique.mjs');
    const r = await verifierLint(RACINE);
    return { etat: r.ok ? 'ok' : 'echec', chiffres: r.chiffres, problemes: r.problemes };
  }
  if (e.code === 'BUILD') {
    const r = await commande('BUILD', 'npm', ['run', '-s', 'build'], { env: { GDG_DIST: path.join(RAPPORT, 'dist') } });
    if (r.delai) return { etat: 'delai', chiffres: {}, problemes: [{ message: 'assemblage arrêté : délai dépassé', ou: 'BUILD' }] };
    return { etat: r.code === 0 ? 'ok' : 'echec', chiffres: {}, problemes: r.code === 0 ? [] : [{ message: `assemblage en échec : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: 'journaux/BUILD.log' }] };
  }
  if (e.code === 'E2E') {
    if (e.saute) return { etat: 'ignoree', note: e.saute, chiffres: {}, problemes: [] };
    if (resultats.get('BUILD') && resultats.get('BUILD').etat !== 'ok') return { etat: 'ignoree', note: 'assemblage du client en échec', chiffres: {}, problemes: [] };
    const args = ['test/e2e/run.py', ...(e.filtre ? [e.filtre] : []), '--real', '--no-build', `--jobs=${parallele.navigateurs}`];
    const r = await commande('E2E', 'python3', args, { env: { GDG_DIST: path.join(RAPPORT, 'dist') }, ligne: (l) => /ÉCHEC|réussi\(s\)|navigateurs en parallèle/.test(l) && log(`  [E2E] ${l}`) });
    const s = lireSortieE2e(r.sortie);
    const chiffres = { reussis: s.reussis, echecs: s.echecs, ignores: s.ignores };
    const portee = e.filtre ? `filtre ${e.filtre}` : 'complet';
    if (r.delai) return { etat: 'delai', portee, chiffres, problemes: [{ message: 'scénarios arrêtés : délai dépassé', ou: 'E2E' }] };
    const problemes = s.noms.map((x) => ({ message: `scénario en échec : ${x}`, ou: 'journaux/E2E.log' }));
    if (r.code !== 0 && !problemes.length) problemes.push({ message: `scénarios en échec (code ${r.code}) : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: 'journaux/E2E.log' });
    return { etat: r.code === 0 ? 'ok' : 'echec', note: e.filtre ? `filtre « ${e.filtre} »` : null, portee, chiffres, problemes };
  }
  return { etat: 'echec', chiffres: {}, problemes: [{ message: `étape inconnue ${e.code}`, ou: 'forge' }] };
}

// 4.3 (Forge express) : les tâches partent dès que ce qu'elles attendent est fini et que le budget de cœurs le permet
const parTache = new Map();
const chronologie = await executer(taches, {
  coeurs,
  lancer: async (t) => {
    const p = t.item;
    log(`▶ ${t.passe === 'calme' ? `${p.code} (seule : ${t.parties.join(', ')})` : p.code} — ${p.nom.fr}`);
    const t0 = Date.now();
    let r;
    try { r = p.type === 'couche' ? await executerCouche(p, t) : await executerEtape(p); } catch (e) { r = { etat: 'echec', chiffres: {}, problemes: [{ message: `erreur du lanceur : ${e.stack || e}`, ou: p.code }] }; }
    return { ...r, duree: (Date.now() - t0) / 1000 };
  },
  surFin: (t, r) => {
    parTache.set(t.id, r);
    if (t.passe !== 'calme') resultats.set(t.code, r);
    const nomT = t.passe === 'calme' ? `${t.code} (seule)` : t.code;
    log(`${r.etat === 'ok' ? '✓' : r.etat === 'ignoree' ? '–' : '✗'} ${nomT} ${r.etat === 'ok' ? 'vert' : r.etat === 'ignoree' ? `non lancé${r.note ? ` (${r.note})` : ''}` : `${r.etat} (${(r.problemes || []).length} problème(s))`} en ${Math.round(r.duree)} s`);
  },
});
// une étape par élément du plan (dans l'ordre du plan) ; les deux passages d'une couche réunis
const etapes = [];
for (const p of plan) {
  const passages = taches.filter((t) => t.code === p.code).map((t) => parTache.get(t.id)).filter(Boolean);
  if (!passages.length) continue;
  const r = passages.reduce((a, b) => reunirPassages(a, b));
  const d = passages.reduce((somme, x) => somme + (x.duree || 0), 0);
  etapes.push({ code: p.code, type: p.type, nom: p.nom, etat: r.etat, duree: d, note: r.note || null, portee: r.portee ?? null, chiffres: r.chiffres || {}, problemes: r.problemes || [], avertissements: r.avertissements || [], details: r.details || null });
}

const rapport = {
  format: 1, date: new Date(debut).toISOString(), duree: (Date.now() - debut) / 1000, niveau: o.niveau, demandees: o.couches, branche, commit, base: o.base,
  etapes, absentes: absentes.map((c) => ({ code: c, nom: COUCHES_PREVUES[c]?.fr || c })), erreursCouches: erreursCouches.map((e) => ({ fichier: path.relative(RACINE, e.fichier), message: e.message })),
  // 4.3 : comment le passage s'est déroulé (budget, navigateurs, ouvriers ; début et fin de chaque tâche, en secondes)
  parallele: { coeurs, navigateurs: parallele.navigateurs, ouvriers: parallele.ouvriers, chronologie: chronologie.map((c) => ({ ...c, debut: Math.round(c.debut), fin: c.fin == null ? null : Math.round(c.fin) })) },
};
rapport.porte = porte({ niveau: o.niveau, partiel: !!o.couches, etapes, absentes });
rapport.precedent = precedent ? { date: precedent.date, commit: precedent.commit, niveau: precedent.niveau } : null;
rapport.regressions = regressions(rapport, precedent);
rapport.evolutions = evolutions(rapport, precedent);
fs.writeFileSync(FICHIER('rapport.json'), JSON.stringify(rapport, null, 1));
fs.writeFileSync(FICHIER('rapport.md'), rapportMarkdown(rapport));
fs.writeFileSync(FICHIER('rapport.html'), rapportHtml(rapport));
// couvertures gardées pour les passages où la couche ne tourne pas (le catalogue s'en sert)
const gardees = fs.existsSync(FICHIER('couvertures.json')) ? JSON.parse(fs.readFileSync(FICHIER('couvertures.json'), 'utf8')) : { couches: {} };
for (const [code, couvre] of Object.entries(couvertures)) gardees.couches[code] = { date: rapport.date, commit, couvre };
fs.writeFileSync(FICHIER('couvertures.json'), JSON.stringify(gardees));
fs.rmSync(path.join(RAPPORT, 'tmp'), { recursive: true, force: true });

const echecs = etapes.filter((e) => e.etat === 'echec' || e.etat === 'delai');
log('');
log(`Forge ${NOMS_NIVEAUX[o.niveau]} : ${etapes.filter((e) => e.etat === 'ok').length} vert(s), ${echecs.length} en échec, ${etapes.filter((e) => e.etat === 'ignoree').length} non lancé(s), ${absentes.length} absente(s) — ${Math.round(rapport.duree)} s`);
if (rapport.regressions.length) log(`Régressions : ${rapport.regressions.length} (voir le rapport)`);
log(`Porte de version : ${rapport.porte.evaluee ? (rapport.porte.verte ? 'VERTE' : `ROUGE (${rapport.porte.raisons.join(' ; ')})`) : 'non évaluée'}`);
log(`Rapport : ${path.relative(process.cwd(), FICHIER('rapport.html')) || FICHIER('rapport.html')}`);
process.exit(echecs.length || erreursCouches.length ? 1 : o.exigerPorte && !rapport.porte.verte ? 3 : 0);
