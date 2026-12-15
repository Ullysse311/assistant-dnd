// La Forge express (4.3, docs/FORGE.md « Forge express ») : tâches lancées en même temps dans un budget de cœurs
// (test/forge/lib/ordonnanceur.mjs), parties « calmes » seules à la fin, passages réunis au rapport, scénarios pris au
// fil de l'eau (test/e2e/run.py --jobs), captures de QA9 par unités réparties sur des ouvriers, avec l'état laissé par
// les unités précédentes rejoué (test/forge/lib/affichage.py).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { POIDS, DUREES, dureeEstimee, parallelisme, construireTaches, prochaines, simuler, executer, reunirPassages } from '../forge/lib/ordonnanceur.mjs';
import { decouvrirCouches } from '../forge/lib/lanceur.mjs';
import { rapportMarkdown, rapportHtml } from '../forge/lib/rapport.mjs';
import { ouvriersQa9, PARTIES as PARTIES_QA9 } from '../forge/couches/qa9-affichage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const python = spawnSync('python3', ['-c', 'import PIL, playwright'], { encoding: 'utf8' }).status === 0;
let D;
before(() => { D = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-express-')); });
after(() => fs.rmSync(D, { recursive: true, force: true }));

// un plan comme celui du niveau version (choisir() de lanceur.mjs), durées de la porte 4.2.1
const PLAN = [
  { code: 'QA2', type: 'couche', ordre: 50 },
  { code: 'UNIT', type: 'etape', ordre: 15 },
  { code: 'BUILD', type: 'etape', ordre: 20 },
  { code: 'QA3', type: 'couche', ordre: 50 },
  { code: 'QA9', type: 'couche', ordre: 50, parties: PARTIES_QA9, calme: ['perf'] },
  { code: 'QA10', type: 'couche', ordre: 60, parties: ['montees', 'charge', 'banc'], calme: ['charge', 'banc'] },
  { code: 'E2E', type: 'etape', ordre: 80 },
  { code: 'QA1', type: 'couche', ordre: 95 },
];

test('parallélisme : un cœur comme avant (3 navigateurs, 1 ouvrier) ; sinon selon les cœurs, bornés ; variables d’environnement', () => {
  assert.deepEqual(parallelisme(1, {}), { navigateurs: 3, ouvriers: 1 });
  assert.deepEqual(parallelisme(4, {}), { navigateurs: 4, ouvriers: 2 });
  assert.deepEqual(parallelisme(2, {}), { navigateurs: 2, ouvriers: 1 });
  assert.deepEqual(parallelisme(32, {}), { navigateurs: 8, ouvriers: 4 });
  assert.deepEqual(parallelisme(4, { FORGE_E2E_NAVIGATEURS: '2', QA9_OUVRIERS: '5' }), { navigateurs: 2, ouvriers: 5 });
  assert.deepEqual(parallelisme(4, { FORGE_E2E_NAVIGATEURS: 'zéro', QA9_OUVRIERS: '0' }), { navigateurs: 4, ouvriers: 2 });
  // durées de repli ramenées au parallélisme : scénarios (3 navigateurs en 4.2.1), captures (un ouvrier)
  assert.equal(dureeEstimee('E2E', { navigateurs: 3, ouvriers: 1 }), DUREES.E2E);
  assert.equal(dureeEstimee('E2E', { navigateurs: 6, ouvriers: 1 }), Math.round(DUREES.E2E / 2));
  assert.equal(dureeEstimee('E2E', { navigateurs: 64, ouvriers: 1 }), 603, 'jamais moins que le plus long fichier');
  assert.equal(dureeEstimee('QA9', { navigateurs: 3, ouvriers: 1 }), DUREES.QA9);
  assert.ok(dureeEstimee('QA9', { navigateurs: 3, ouvriers: 2 }) < DUREES.QA9 * 0.6);
  assert.equal(dureeEstimee('QA3', { navigateurs: 8, ouvriers: 4 }), DUREES.QA3);
  assert.equal(ouvriersQa9({ QA9_OUVRIERS: '2' }, 8), 2);
  assert.equal(ouvriersQa9({}, 8), 4);
  assert.equal(ouvriersQa9({}, 1), 1);
});

test('tâches : scénarios et captures après l’assemblage, parties calmes à part, catalogue en dernier ; un cœur : rien de coupé', () => {
  const t = construireTaches(PLAN, { coeurs: 4, niveau: 'version', parallele: { navigateurs: 6, ouvriers: 3 } });
  const par = Object.fromEntries(t.map((x) => [x.id, x]));
  assert.deepEqual(t.map((x) => x.id), ['QA2', 'UNIT', 'BUILD', 'QA3', 'QA9', 'QA9:calme', 'QA10', 'QA10:calme', 'E2E', 'QA1']);
  assert.deepEqual(par.E2E.apres, ['BUILD']);
  assert.deepEqual(par.QA9.apres, ['BUILD']);
  assert.deepEqual(par.QA9.parties, ['captures', 'acces', 'impression', 'horsligne', 'moteurs']);
  assert.deepEqual(par['QA9:calme'], { ...par['QA9:calme'], passe: 'calme', calme: true, suite: true, parties: ['perf'], apres: ['QA9'] });
  assert.deepEqual(par.QA10.parties, ['montees']);
  assert.deepEqual(par['QA10:calme'].parties, ['charge', 'banc']);
  assert.deepEqual(par.QA1.apres.sort(), t.filter((x) => x.id !== 'QA1').map((x) => x.id).sort());
  assert.equal(par.E2E.poids, 6 * POIDS.E2E_NAVIGATEUR);
  assert.equal(par.QA9.poids, POIDS.QA9 + 3 * POIDS.QA9_OUVRIER);
  assert.ok(par.BUILD.priorite > par.QA3.priorite, 'l’assemblage passe avant : les scénarios l’attendent');
  // durées : celles du passage précédent du même niveau l'emportent
  const avec = construireTaches(PLAN, { coeurs: 4, niveau: 'version', precedent: { niveau: 'version', etapes: [{ code: 'QA3', duree: 12 }] } });
  assert.equal(avec.find((x) => x.id === 'QA3').duree, 12);
  assert.equal(construireTaches(PLAN, { coeurs: 4, niveau: 'version', precedent: { niveau: 'chantier', etapes: [{ code: 'QA3', duree: 12 }] } }).find((x) => x.id === 'QA3').duree, DUREES.QA3);
  // un cœur : une tâche par élément du plan, aucune partie mise à part
  const seul = construireTaches(PLAN, { coeurs: 1, niveau: 'version' });
  assert.deepEqual(seul.map((x) => x.id), PLAN.map((x) => x.code));
  assert.ok(seul.every((x) => !x.calme && !x.parties));
});

test('ordonnancement : budget de cœurs tenu, tâches calmes seules après le travail lourd, catalogue à la fin ; un cœur : dans l’ordre', () => {
  const taches = construireTaches(PLAN, { coeurs: 4, niveau: 'version', parallele: parallelisme(4, {}) });
  const { duree, chronologie, bloquees } = simuler(taches, 4);
  assert.deepEqual(bloquees, []);
  const de = (id) => chronologie.find((c) => c.id === id);
  assert.equal(de('BUILD').debut, 0);
  for (const id of ['E2E', 'QA9']) assert.equal(de(id).debut, de('BUILD').fin, `${id} part dès la fin de l’assemblage (place gardée)`);
  const lourdes = chronologie.filter((c) => !c.id.endsWith(':calme') && c.id !== 'QA1');
  const finLourd = Math.max(...lourdes.map((c) => c.fin));
  for (const id of ['QA9:calme', 'QA10:calme']) {
    assert.ok(de(id).debut >= finLourd, `${id} après tout le travail lourd`);
    for (const c of chronologie) if (c.id !== id) assert.ok(c.fin <= de(id).debut || c.debut >= de(id).fin, `${id} seule (${c.id} en même temps)`);
  }
  assert.equal(de('QA1').debut, Math.max(...chronologie.filter((c) => c.id !== 'QA1').map((c) => c.fin)));
  // à chaque instant, la somme des poids tient dans le budget (une tâche plus lourde que le budget part seule)
  for (const c of chronologie) {
    const ensemble = chronologie.filter((x) => x.debut <= c.debut && x.fin > c.debut);
    const charge = ensemble.reduce((s, x) => s + x.poids, 0);
    assert.ok(charge <= 4 + 1e-9 || ensemble.length === 1, `${c.id} à ${c.debut} s : ${charge} cœurs`);
  }
  // un cœur : l'ordre du plan, l'une après l'autre (la durée est la somme)
  const seul = construireTaches(PLAN, { coeurs: 1, niveau: 'version' });
  const s1 = simuler(seul, 1);
  assert.deepEqual(s1.chronologie.map((c) => c.id), PLAN.map((x) => x.code));
  assert.equal(s1.duree, seul.reduce((s, x) => s + x.duree, 0));
  assert.ok(duree < s1.duree * 0.6, `en parallèle : ${duree} s contre ${s1.duree} s`);
  // une tâche plus lourde que le budget part seule ; rien ne part pendant une tâche calme
  const lourde = [{ id: 'A', code: 'A', poids: 9, apres: [], duree: 5, calme: false }, { id: 'B', code: 'B', poids: 1, apres: [], duree: 5, calme: false }];
  assert.deepEqual(prochaines({ taches: lourde, finies: new Set(), enCours: new Set(), coeurs: 4 }).map((x) => x.id), ['A']);
  const calme = [{ id: 'C', code: 'C', poids: 1, apres: [], duree: 5, calme: true }, { id: 'D', code: 'D', poids: 1, apres: [], duree: 5, calme: false }];
  assert.deepEqual(prochaines({ taches: calme, finies: new Set(['D']), enCours: new Set(['C']), coeurs: 4 }), []);
  assert.deepEqual(prochaines({ taches: calme, finies: new Set(), enCours: new Set(), coeurs: 4 }).map((x) => x.id), ['D']);
  assert.deepEqual(prochaines({ taches: calme, finies: new Set(), enCours: new Set(['D']), coeurs: 4 }), [], 'la tâche calme attend la fin du travail lourd');
});

test('exécution : tâches réelles (promesses) dans le budget, chaque fin signalée, erreur d’une tâche gardée comme échec', async () => {
  const taches = [
    { id: 'A', code: 'A', poids: 2, apres: [], duree: 1, calme: false, priorite: 3 },
    { id: 'B', code: 'B', poids: 2, apres: [], duree: 1, calme: false, priorite: 2 },
    { id: 'C', code: 'C', poids: 2, apres: ['A'], duree: 1, calme: false, priorite: 1 },
    { id: 'Z', code: 'Z', poids: 1, apres: [], duree: 1, calme: true, priorite: 0 },
  ];
  let actives = 0, pic = 0;
  const fins = [];
  const chronologie = await executer(taches, {
    coeurs: 4,
    lancer: async (t) => {
      actives += t.poids; pic = Math.max(pic, actives);
      await new Promise((r) => setTimeout(r, 30));
      actives -= t.poids;
      if (t.id === 'B') throw new Error('panne');
      return { etat: 'ok', id: t.id };
    },
    surFin: (t, r) => fins.push([t.id, r.etat]),
  });
  assert.equal(pic, 4);
  assert.deepEqual(fins.map((x) => x[0]).slice(-1), ['Z'], 'la tâche calme en dernier');
  assert.deepEqual(Object.fromEntries(fins), { A: 'ok', B: 'echec', C: 'ok', Z: 'ok' });
  assert.equal(chronologie.length, 4);
  assert.ok(chronologie.find((c) => c.id === 'C').debut >= chronologie.find((c) => c.id === 'A').fin);
});

test('passages réunis : le pire état, problèmes et avertissements mis bout à bout, chiffres et détails réunis', () => {
  const a = { etat: 'ok', chiffres: { captures: 10, problemes: 1, secondes: 100 }, problemes: [{ message: 'x' }], avertissements: [], couvre: ['ecran:a'], details: { captures: [{ nom: 'a' }], secondes: { montees: 3 } } };
  const b = { etat: 'echec', chiffres: { fps_median: 58, problemes: 2 }, problemes: [{ message: 'y' }, { message: 'z' }], avertissements: [{ message: 'w' }], couvre: ['ecran:a', 'ecran:b'], details: { captures: [{ nom: 'b' }], secondes: { charge: 9 } } };
  const r = reunirPassages(a, b);
  assert.equal(r.etat, 'echec');
  assert.deepEqual(r.chiffres, { captures: 10, problemes: 3, secondes: 100, fps_median: 58 });
  assert.deepEqual(r.problemes.map((x) => x.message), ['x', 'y', 'z']);
  assert.deepEqual(r.avertissements.map((x) => x.message), ['w']);
  assert.deepEqual(r.couvre, ['ecran:a', 'ecran:b']);
  assert.deepEqual(r.details, { captures: [{ nom: 'a' }, { nom: 'b' }], secondes: { montees: 3, charge: 9 } });
  assert.equal(reunirPassages(null, b), b);
  assert.equal(reunirPassages({ ...a, etat: 'ok' }, { ...b, etat: 'ignoree' }).etat, 'ok');
});

test('lanceur en parallèle : une couche à parties calmes passe en deux temps, réunis en une étape ; --coeurs=1 : un seul passage', async () => {
  const dossier = path.join(D, 'couches');
  fs.mkdirSync(dossier, { recursive: true });
  // QA4 : deux parties, « lente » calme ; QA5 : sans parties
  fs.writeFileSync(path.join(dossier, 'qa4-parties.mjs'), `export const PARTIES = ['vite', 'lente'];
export const couche = { code: 'QA4', nom: { fr: 'Essai parties' }, niveaux: ['nuit'], parties: PARTIES, calme: ['lente'] };
export async function lancer({ journal, parties = PARTIES, suite = false }) {
  journal('parties ' + parties.join('+') + (suite ? ' (suite)' : ''));
  const chiffres = {};
  for (const p of parties) chiffres[p] = 1;
  chiffres.problemes = parties.includes('lente') ? 1 : 0;
  return { ok: !parties.includes('lente'), chiffres, problemes: parties.includes('lente') ? [{ message: 'lente en défaut' }] : [], couvre: parties.map((p) => 'partie:' + p) };
}
`);
  fs.writeFileSync(path.join(dossier, 'qa5-simple.mjs'), "export const couche = { code: 'QA5', nom: { fr: 'Essai simple' }, niveaux: ['nuit'] };\nexport async function lancer() { return { ok: true, chiffres: { n: 1 }, problemes: [], couvre: [] }; }\n");
  const { couches } = await decouvrirCouches(dossier);
  assert.deepEqual(couches.find((c) => c.code === 'QA4').calme, ['lente']);
  assert.deepEqual(couches.find((c) => c.code === 'QA4').parties, ['vite', 'lente']);
  assert.equal(couches.find((c) => c.code === 'QA5').calme, undefined);
  const forge = (coeurs) => {
    const rapport = path.join(D, `rapport-${coeurs}`);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/forge.mjs'), `--dossier-couches=${dossier}`, `--rapport=${rapport}`, '--couches=QA4,QA5', `--coeurs=${coeurs}`], { cwd: ROOT, encoding: 'utf8' });
    return { code: r.status, sortie: r.stdout + r.stderr, rapport: JSON.parse(fs.readFileSync(path.join(rapport, 'rapport.json'), 'utf8')), md: fs.readFileSync(path.join(rapport, 'rapport.md'), 'utf8') };
  };
  const p = forge(2);
  assert.equal(p.code, 1, p.sortie);
  assert.match(p.sortie, /\[QA4\] parties vite\n/);
  assert.match(p.sortie, /\[QA4·calme\] parties lente \(suite\)/);
  assert.match(p.sortie, /En parallèle sur 2 cœur\(s\).*seules à la fin : QA4 \(lente\)/);
  const e = p.rapport.etapes.find((x) => x.code === 'QA4');
  assert.equal(p.rapport.etapes.filter((x) => x.code === 'QA4').length, 1, 'une étape au rapport');
  assert.equal(e.etat, 'echec');
  assert.deepEqual(e.chiffres, { vite: 1, lente: 1, problemes: 1 });
  assert.deepEqual(e.problemes.map((x) => x.message), ['lente en défaut']);
  assert.equal(p.rapport.parallele.coeurs, 2);
  assert.deepEqual(p.rapport.parallele.chronologie.map((c) => c.id).sort(), ['QA4', 'QA4:calme', 'QA5']);
  const calme = p.rapport.parallele.chronologie.find((c) => c.id === 'QA4:calme');
  assert.ok(p.rapport.parallele.chronologie.every((c) => c.id === 'QA4:calme' || c.fin <= calme.debut), 'la partie calme passe seule, après');
  assert.match(p.md, /## Déroulé/);
  const s = forge(1);
  assert.match(s.sortie, /\[QA4\] parties vite\+lente\n/);
  assert.doesNotMatch(s.sortie, /calme/);
  assert.deepEqual(s.rapport.parallele.chronologie.map((c) => c.id), ['QA4', 'QA5']);
  assert.doesNotMatch(s.md, /## Déroulé/, 'un cœur : pas de déroulé');
  // le déroulé échappe les identifiants dans la page autonome
  const html = rapportHtml({ ...p.rapport, parallele: { ...p.rapport.parallele, chronologie: [{ id: '<b>x</b>', debut: 0, fin: 1, poids: 1 }] } });
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>'));
  assert.match(rapportMarkdown(p.rapport), /\| QA4 \(seule\) \| \d+ s \| \d+ s \| 1 \|/);
});

test('scénarios au fil de l’eau : un fichier n’est pris qu’une fois, chaque processus ne joue que ceux qu’il a pris', { skip: !python && 'python3, Playwright ou Pillow absent' }, () => {
  const code = [
    'import json, os, sys, tempfile',
    "sys.argv = ['run.py', '--no-build']",
    'import run, lib',
    'd = tempfile.mkdtemp()',
    "r = [run.claim_file(d, 'test_a'), run.claim_file(d, 'test_a'), run.claim_file(d, 'test_b')]",
    'vus = []',
    'lib.TESTS[:] = []',
    "for mod, nom in [('m1', 'a'), ('m1', 'b'), ('m2', 'c'), ('m3', 'd')]:",
    "    lib.TESTS.append({'name': nom, 'fn': (lambda n: (lambda b: vus.append(n)))(nom), 'real': False, 'mod': mod})",
    "pris = {'m2'}",
    'demandes = []',
    "lib.CFG['claim'] = lambda m: demandes.append(m) or (m not in pris and not pris.add(m))",
    'class B: contexts = []',
    'lib.run_all(B())',
    'print(json.dumps({"r": r, "vus": vus, "demandes": demandes}))',
  ].join('\n');
  const r = spawnSync('python3', ['-c', code], { cwd: path.join(ROOT, 'test/e2e'), encoding: 'utf8', env: { ...process.env, GDG_DIST: D } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o.r, [true, false, true]);
  assert.deepEqual(o.vus, ['a', 'b', 'd'], 'm2 était pris par un autre processus');
  assert.deepEqual(o.demandes, ['m1', 'm2', 'm3'], 'une demande par fichier, au moment de le commencer');
});

test('captures QA9 par unités : ordre du plan, réservation unique, écritures connues, état rejoué par l’API, résultats d’ouvriers réunis', { skip: !python && 'python3, Playwright ou Pillow absent' }, () => {
  const code = String.raw`
import json, os, tempfile, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import affichage as a
out = {}
combos = [('fr', 390, 'saz', None), ('en', 1920, 'atlas@nuit', None), ('fr', 390, 'clair', a.ECRANS_CLES)]
out['unites'] = [a.nom_unite(u) for u in a.unites_du_plan(combos, ['remy', 'noah'])]
d = tempfile.mkdtemp()
out['prise'] = [a.prendre_unite(d, 3), a.prendre_unite(d, 3), a.prendre_unite(d, 4)]
out['genres'] = [a.genre_ecriture('GET', 'http://h/api/me'), a.genre_ecriture('PATCH', 'http://h/api/campaigns/XzZCvhFPUzsh/prefs?x=1'),
                 a.genre_ecriture('POST', 'http://h/api/campaigns/XzZCvhFPUzsh/entries'), a.genre_ecriture('POST', 'http://h/assets/x')]
out['connues'] = [g in a.ECRITURES_CONNUES for g in [('PATCH', 'campaigns/:id/prefs'), ('POST', 'campaigns/:id/entries'), ('POST', 'auth/login')]]
out['activite'] = [a.visite_activite(None), a.visite_activite(a.ECRANS_CLES), a.visite_activite('^(activite|aide)$')]
a.FIGE['navigateur'] = '2026-12-14T14:18:00Z'
out['heure'] = a.iso_navigateur()
out['version'] = a.version_des_references()
requetes = []
class H(BaseHTTPRequestHandler):
    def log_message(self, *x): pass
    def _r(self):
        n = int(self.headers.get('content-length') or 0)
        requetes.append([self.command, self.path, json.loads(self.rfile.read(n) or b'null'), self.headers.get('user-agent'), self.headers.get('x-grimoire'), self.headers.get('cookie')])
        self.send_response(200)
        if self.path == '/api/auth/login':
            self.send_header('set-cookie', 'gdg_s=jeton; Path=/; HttpOnly')
        self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b'{"ok":true}')
    do_POST = do_PATCH = _r
srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = 'http://127.0.0.1:%d' % srv.server_address[1]
a.rejouer_unite(base, 'Navigateur/1.0', ('noah', ('en', 1920, 'atlas@nuit', None)), 'CAMPAGNE123')
a.rejouer_unite(base, 'Navigateur/1.0', ('remy', ('fr', 390, 'clair', a.ECRANS_CLES)), 'CAMPAGNE123')
srv.shutdown()
out['requetes'] = requetes
acc = a.nouvel_accumulateur()
acc['n'], acc['rejouees'], acc['unites'] = 3, 2, [0]
acc['vues'].add('fiche'); acc['inconnues']['POST /api/x'] = {'remy-fr-390-saz'}
autre = json.loads(json.dumps(a.acc_en_json(acc)))
tout = a.nouvel_accumulateur()
a.reunir(tout, autre); a.reunir(tout, autre)
out['reuni'] = [tout['n'], tout['rejouees'], tout['unites'], sorted(tout['vues']), {k: sorted(v) for k, v in tout['inconnues'].items()}]
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-c', code], { cwd: path.join(ROOT, 'test/forge/lib'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o.unites, ['remy-fr-390-saz', 'remy-en-1920-atlas@nuit', 'remy-fr-390-clair', 'noah-fr-390-saz', 'noah-en-1920-atlas@nuit', 'noah-fr-390-clair'], 'chaque rôle, chaque combinaison : l’ordre de la visite en série');
  assert.deepEqual(o.prise, [true, false, true]);
  assert.deepEqual(o.genres, [null, ['PATCH', 'campaigns/:id/prefs'], ['POST', 'campaigns/:id/entries'], null]);
  assert.deepEqual(o.connues, [true, false, true]);
  assert.deepEqual(o.activite, [true, false, true]);
  assert.deepEqual(o.heure, ['2026-12-14T14:18:00.000Z', Date.parse('2026-12-14T14:18:00Z')]);
  assert.match(o.version, /^\d+\.\d+\.\d+$/, 'version des références notée au manifeste');
  const ms = Date.parse('2026-12-14T14:18:00Z');
  const sans = o.requetes.map(([m, p, corps]) => [m, p, corps]);
  assert.deepEqual(sans, [
    ['POST', '/api/auth/login', { username: 'noah', password: 'grimoire-demo' }],
    ['PATCH', '/api/me', { lang: 'en' }],
    ['PATCH', '/api/me', { prefs: { look: { jour: 'atlas', nuit: 'atlas', mode: 'nuit' }, _at: ms } }],
    ['PATCH', '/api/campaigns/CAMPAGNE123/prefs', { lastActivityVisit: '2026-12-14T14:18:00.000Z', _at: ms }],
    ['POST', '/api/auth/login', { username: 'remy', password: 'grimoire-demo' }],
    ['PATCH', '/api/me', { lang: 'fr' }],
    ['PATCH', '/api/me', { prefs: { theme: 'clair', _at: ms } }],
  ], 'connexion, langue, thème ; date de l’activité seulement si l’unité y passe');
  for (const [, p, , ua, x, cookie] of o.requetes) {
    assert.equal(ua, 'Navigateur/1.0', 'même appareil que le navigateur (liste des sessions)');
    assert.equal(x, '1', 'en-tête anti-CSRF');
    assert.equal(cookie, p === '/api/auth/login' ? null : 'gdg_s=jeton');
  }
  assert.deepEqual(o.reuni, [6, 4, [0, 0], ['fiche'], { 'POST /api/x': ['remy-fr-390-saz'] }]);
});
