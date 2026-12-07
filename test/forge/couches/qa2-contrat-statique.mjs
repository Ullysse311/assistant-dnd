// La Forge, couche QA2 : contrat statique du dépôt. Sous-contrôles : aucune dépendance dans le client (imports), parité
// FR/EN (tests de parité existants), aucun nom de la gamme de l'éditeur, migrations additives, insertions HTML sans
// échappement (heuristique), aucun secret, lint, et types si `npm run typecheck` existe (ignoré proprement sinon).
// Exceptions justifiées : test/forge/donnees/exceptions-qa2.json ; liste noire : test/forge/donnees/noms-interdits.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { verifierImportsClient, verifierNomsInterdits, verifierMigrations, verifierSecrets } from '../lib/statique.mjs';
import { analyserSource, fichiersClient } from '../lib/statique-html.mjs';
import { verifierDomaines } from '../lib/domaines.mjs';

export const couche = { code: 'QA2', nom: { fr: 'Contrat statique', en: 'Static contract' }, niveaux: ['eclair', 'chantier', 'version', 'nuit'], ordre: 10 };

/** Tests existants qui tiennent la parité FR/EN (dictionnaires, guides et clés d'aide, messages du serveur, termes, clés orphelines). */
export const TESTS_PARITE = ['test/web/i18n.test.js', 'test/shared/help.test.js', 'test/server/i18n.test.js', 'test/shared/i18n-en.test.js', 'test/web/revue-interface.test.js'];

/** Lance une commande, rend { code, sortie } (sortie tronquée au début). */
/** @param {string} cmd @param {string[]} args @param {{ cwd?: string, env?: Record<string, string> }} [opts] */
export function executer(cmd, args, { cwd, env } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortie = '';
    const garder = (d) => { sortie += d; if (sortie.length > 400_000) sortie = sortie.slice(-200_000); };
    p.stdout.on('data', garder); p.stderr.on('data', garder);
    p.on('error', (e) => resolve({ code: 127, sortie: String(e.message) }));
    p.on('close', (code) => resolve({ code: code ?? 1, sortie }));
  });
}
const nombre = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : 0; };

export function verifierHtml(racine, exceptions = []) {
  const problemes = [];
  let suspects = 0, retenus = 0, fichiers = 0;
  for (const f of fichiersClient(racine)) {
    if (/\/views\/index\.js$|\/widgets\/index\.js$/.test(f)) continue; // index générés
    fichiers++;
    for (const s of analyserSource(fs.readFileSync(path.join(racine, f), 'utf8'), racine, f)) {
      suspects++;
      const ex = exceptions.find((x) => x.fichier === f && x.extrait === s.extrait);
      if (ex) { retenus++; continue; }
      problemes.push({ message: s.regle === 'analyse' ? s.message : `insertion HTML sans échappement visible (${s.regle}) : \${${s.extrait}} — esc()/md()/th(), ou exception justifiée`, ou: `${f}:${s.ligne}` });
    }
  }
  for (const x of exceptions) if (!String(x.raison || '').trim()) problemes.push({ message: `exception HTML sans raison : ${x.extrait}`, ou: x.fichier });
  return { ok: problemes.length === 0, chiffres: { fichiers, suspects, exceptions: retenus }, problemes };
}

export async function verifierParite(racine) {
  const fichiers = TESTS_PARITE.filter((f) => fs.existsSync(path.join(racine, f)));
  const r = await executer(process.execPath, ['--test', '--test-concurrency=1', ...fichiers], { cwd: racine });
  const pass = nombre(/^# pass (\d+)/m, r.sortie), fail = nombre(/^# fail (\d+)/m, r.sortie);
  const problemes = [];
  if (r.code !== 0) {
    for (const m of r.sortie.matchAll(/^not ok \d+ - (.+)$/gm)) problemes.push({ message: `parité FR/EN : ${m[1]}`, ou: 'tests de parité' });
    if (!problemes.length) problemes.push({ message: `tests de parité en échec (code ${r.code})`, ou: fichiers.join(', ') });
  }
  return { ok: r.code === 0, chiffres: { fichiers: fichiers.length, tests: pass + fail, echecs: fail }, problemes };
}

export async function verifierLint(racine) {
  const r = await executer('npm', ['run', '-s', 'lint'], { cwd: racine });
  const m = /✖ (\d+) problems? \((\d+) errors?, (\d+) warnings?\)/.exec(r.sortie);
  const erreurs = m ? Number(m[2]) : r.code === 0 ? 0 : 1, avertissements = m ? Number(m[3]) : 0;
  const problemes = [];
  if (r.code !== 0) {
    let fichier = '';
    for (const l of r.sortie.split('\n')) {
      if (/^\//.test(l)) fichier = path.relative(racine, l.trim());
      const e = /^\s+(\d+):(\d+)\s+error\s+(.+)$/.exec(l);
      if (e) problemes.push({ message: `lint : ${e[3].trim()}`, ou: `${fichier}:${e[1]}` });
    }
    if (!problemes.length) problemes.push({ message: `npm run lint en échec (code ${r.code}) : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: 'npm run lint' });
  }
  return { ok: r.code === 0, chiffres: { erreurs, avertissements }, problemes };
}

export async function verifierTypes(racine) {
  const pkg = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8'));
  if (!pkg.scripts?.typecheck) return { ok: true, ignore: 'pas de script « typecheck » dans package.json', chiffres: { ignore: 1 }, problemes: [] };
  const r = await executer('npm', ['run', '-s', 'typecheck'], { cwd: racine });
  const problemes = [];
  for (const m of r.sortie.matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+: .+)$/gm)) problemes.push({ message: `types : ${m[3]}`, ou: `${m[1]}:${m[2]}` });
  if (r.code !== 0 && !problemes.length) problemes.push({ message: `npm run typecheck en échec (code ${r.code}) : ${r.sortie.trim().split('\n').slice(-3).join(' ')}`, ou: 'npm run typecheck' });
  return { ok: r.code === 0, chiffres: { erreurs: problemes.length }, problemes };
}

/** @param {{ racine: string, journal?: (t: string) => unknown, donnees?: string, niveau?: string }} opts */
export async function lancer({ racine, journal = () => {}, donnees = path.join(racine, 'test', 'forge', 'donnees') }) {
  const exc = JSON.parse(fs.readFileSync(path.join(donnees, 'exceptions-qa2.json'), 'utf8'));
  /** @type {[string, string, () => any][]} */
  const etapes = [
    ['imports', 'aucune dépendance dans le client', () => verifierImportsClient(racine)],
    ['parite', 'parité FR/EN', () => verifierParite(racine)],
    ['noms', 'noms de la gamme de l’éditeur', () => verifierNomsInterdits(racine, { donnees: path.join(donnees, 'noms-interdits.json') })],
    ['migrations', 'migrations additives', () => verifierMigrations(racine, { exceptions: exc.migrations || [] })],
    ['html', 'insertions HTML échappées', () => verifierHtml(racine, exc.html || [])],
    ['secrets', 'aucun secret', () => verifierSecrets(racine, { exceptions: exc.secrets || [] })],
    ['lint', 'lint', () => verifierLint(racine)],
    ['types', 'types', () => verifierTypes(racine)],
    // 2.13 (BK5) : frontières des modules de domaine (server/domaines.js)
    ['domaines', 'frontières des domaines', () => verifierDomaines(racine)],
  ];
  const chiffres = {};
  const problemes = [];
  const sous = [];
  for (const [id, nom, f] of etapes) {
    const t0 = Date.now();
    let r;
    try { r = await f(); } catch (e) { r = { ok: false, chiffres: {}, problemes: [{ message: `${nom} : erreur de la vérification : ${e.message}`, ou: id }] }; }
    for (const [k, v] of Object.entries(r.chiffres || {})) chiffres[`${id}.${k}`] = v;
    chiffres[`${id}.problemes`] = r.problemes.length;
    for (const p of r.problemes) problemes.push({ ...p, message: `[${id}] ${p.message}` });
    sous.push({ id, nom, ok: r.ok, ignore: r.ignore || null, problemes: r.problemes.length, duree: Date.now() - t0 });
    journal(`${r.ok ? (r.ignore ? '–' : '✓') : '✗'} ${nom}${r.ignore ? ` (ignoré : ${r.ignore})` : ''} (${r.problemes.length} problème(s), ${Date.now() - t0} ms)`);
  }
  Object.assign(chiffres, { controles: sous.length, controles_ok: sous.filter((s) => s.ok && !s.ignore).length, problemes: problemes.length });
  return { ok: sous.every((s) => s.ok), chiffres, problemes, couvre: [], details: { sousControles: sous } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await lancer({ racine: process.cwd(), journal: (t) => console.log(`[QA2] ${t}`) });
  for (const p of r.problemes) console.log(`✗ ${p.message} (${p.ou})`);
  process.exit(r.ok ? 0 : 1);
}
