// La Forge (docs/FORGE.md), couche QA1 : le catalogue des cas d'usage couvre chaque élément du code, ses références
// existent, la couverture est honnête (un test ne compte que s'il touche l'élément), les questions ouvertes restent en
// attente sans faire échouer ; dimensions de la matrice et générateur par paires.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventaire } from '../forge/lib/inventaire.mjs';
import { chargerCatalogue, verifierCatalogue, ACTEURS_CAS } from '../forge/lib/catalogue.mjs';
import { referenceExiste } from '../forge/lib/traces.mjs';
import { paires, pairesManquantes } from '../forge/lib/paires.mjs';
import { ACTEUR_IDS, dimensions, admis, themes, contraste } from '../forge/catalogue/dimensions.mjs';
import { lancer } from '../forge/couches/qa1-catalogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let inv, catalogue;
before(async () => { inv = await inventaire(ROOT); catalogue = await chargerCatalogue(ROOT); });

const verifier = (o = {}) => verifierCatalogue({
  catalogue, inventaire: inv, existe: (ref) => referenceExiste(ROOT, ref), couchesPresentes: new Set(['QA1', 'QA2']), traces: new Map(), ...o,
});
const messages = (r) => r.problemes.map((p) => p.message);

test('QA1 sur le dépôt : chaque élément du code a son cas, aucune référence cassée, la couche est verte', async () => {
  const r = verifier();
  assert.deepEqual(r.problemes, []);
  const rapport = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa1-'));
  try {
    const res = await lancer({ racine: ROOT, rapport });
    assert.equal(res.ok, true, messages(res).join('\n'));
    assert.equal(res.chiffres.elements, inv.elements.length);
    assert.equal(res.chiffres.couverts + res.chiffres.non_couverts, res.chiffres.elements);
    assert.ok(res.chiffres.cas >= 100, `${res.chiffres.cas} cas`);
  } finally { fs.rmSync(rapport, { recursive: true, force: true }); }
});

test('QA1 : un élément ajouté au code sans cas d’usage fait échouer', () => {
  const nouveau = { cle: 'route:POST /forge/nouvelle-route', genre: 'route', id: 'POST /forge/nouvelle-route', source: 'server/routes/x.js' };
  const r = verifier({ inventaire: { elements: [...inv.elements, nouveau] } });
  assert.deepEqual(messages(r), ['élément du code sans cas d’usage : route:POST /forge/nouvelle-route']);
  // retirer le seul cas d'un élément le laisse sans cas
  const casDe = new Map();
  for (const c of catalogue.cas) for (const k of c.elements) casDe.set(k, [...(casDe.get(k) || []), c.id]);
  const [cle, [seul]] = [...casDe].find(([, ids]) => ids.length === 1);
  const r2 = verifier({ catalogue: { cas: catalogue.cas.filter((c) => c.id !== seul) } });
  assert.ok(messages(r2).includes(`élément du code sans cas d’usage : ${cle}`), messages(r2).join('\n'));
});

const cas = (x = {}) => ({ id: 'essai.cas', titre: { fr: 'Essai' }, acteur: 'joueur', etapes: ['ouvre'], attendu: 'ça marche', elements: ['route:GET /a'], verifie_par: ['unit:test/server/forge-catalogue.test.js'], fichier: 'essai.mjs', ...x });
const mini = { elements: [{ cle: 'route:GET /a', genre: 'route', id: 'GET /a' }, { cle: 'outil:b', genre: 'outil', id: 'b' }] };
const verifierMini = (lesCas, o = {}) => verifierCatalogue({ catalogue: { cas: lesCas }, inventaire: mini, existe: (ref) => referenceExiste(ROOT, ref), couchesPresentes: new Set(['QA1']), traces: new Map(), ...o });

test('QA1 : références cassées, éléments inconnus et cas mal formés sont des problèmes', () => {
  const r = verifierMini([
    cas({ elements: ['route:GET /a', 'route:GET /inconnue'], verifie_par: ['unit:test/server/nexiste-pas.test.js', 'e2e:test_nexiste_pas.py', 'QA77', 'pytest:x'] }),
    cas({ id: 'essai.autre', acteur: 'pirate', etapes: [], attendu: '', elements: ['outil:b'], verifie_par: ['QA4'], etat: 'en-attente' }),
    cas({ id: 'essai.cas', elements: ['outil:b'], verifie_par: [] }),
    cas({ id: 'MAUVAIS', titre: {}, elements: ['outil:b'], verifie_par: [], etat: 'plus-tard' }),
  ]);
  const m = messages(r);
  for (const attendu of ['élément inconnu du code : route:GET /inconnue', 'référence cassée : unit:test/server/nexiste-pas.test.js n’existe pas',
    'référence cassée : e2e:test_nexiste_pas.py n’existe pas', 'couche inconnue : QA77', 'référence illisible : pytest:x (QA…, unit:<fichier>, e2e:<scénario>)',
    'cas en attente sans sa question', 'cas en double : essai.cas', 'titre.fr manquant', 'attendu manquant', 'etat inconnu : plus-tard (seul « en-attente » existe)',
    'identifiant de cas invalide (« domaine.nom » attendu) : MAUVAIS', 'etapes : liste de phrases non vide attendue']) assert.ok(m.includes(attendu), `${attendu} — reçu :\n${m.join('\n')}`);
  assert.ok(m.some((x) => x.startsWith('acteur inconnu : pirate')));
  assert.ok(r.avertissements.some((a) => /couche citée mais absente : QA4/.test(a.message)), 'une couche prévue mais absente est un avertissement');
});

test('QA1 : couverture honnête (trace du test ou couche qui vérifie l’élément), cas en attente montré sans échouer', () => {
  const ref = 'unit:test/server/forge-catalogue.test.js';
  const lesCas = [cas(), cas({ id: 'essai.question', elements: ['outil:b'], verifie_par: ['QA6'], etat: 'en-attente', question: 'Faut-il ?' })];
  const sans = verifierMini(lesCas);
  assert.deepEqual(sans.problemes, []);
  assert.deepEqual(sans.nonCouverts.map((x) => x.cle), ['route:GET /a', 'outil:b'], 'citer un test qui ne touche pas l’élément ne le couvre pas');
  assert.ok(sans.avertissements.some((a) => a.message === `${ref} ne touche aucun élément de ce cas`));
  assert.deepEqual(sans.enAttente.map((c) => c.id), ['essai.question']);
  const avec = verifierMini(lesCas, { traces: new Map([[ref, new Set(['route:GET /a'])]]), couvertures: { QA6: ['outil:b'] }, couchesPresentes: new Set(['QA1', 'QA6']) });
  assert.deepEqual(avec.nonCouverts.map((x) => x.cle), ['outil:b'], 'un cas en attente ne couvre rien');
  assert.deepEqual(avec.parGenre.route, { elements: 1, cas: 1, couverts: 1, nonCouverts: 0 });
  assert.deepEqual([...avec.preuves.get('route:GET /a')], [ref]);
});

test('catalogue : les 11 questions ouvertes de la revue 2.10 sont en attente avec leur question, acteurs de la matrice', () => {
  const attente = catalogue.cas.filter((c) => c.etat === 'en-attente');
  assert.equal(attente.length, 11);
  for (const c of attente) assert.ok(c.question?.trim().endsWith('?'), `${c.id} : question`);
  assert.deepEqual(ACTEURS_CAS, ACTEUR_IDS, 'acteurs des cas = acteurs de la matrice');
  assert.ok(referenceExiste(ROOT, 'unit:test/server/forge-catalogue.test.js'));
  assert.ok(referenceExiste(ROOT, 'e2e:test_visite.py'));
  assert.ok(!referenceExiste(ROOT, 'unit:../../etc/passwd'));
});

test('paires : chaque paire de valeurs est couverte, résultat déterministe, dimensions complètes croisées en entier, contraintes tenues', () => {
  const dims = { a: [1, 2, 3], b: ['x', 'y'], c: ['p', 'q', 'r', 's'], d: [true, false] };
  const l1 = paires(dims, { graine: 7 });
  assert.deepEqual(pairesManquantes(l1, dims), []);
  assert.deepEqual(paires(dims, { graine: 7 }), l1);
  assert.ok(l1.length < 3 * 2 * 4 * 2, `${l1.length} lignes au lieu du produit complet`);
  const l2 = paires(dims, { completes: ['a', 'c'] });
  const combinaisons = new Set(l2.map((l) => `${l.a}|${l.c}`));
  assert.equal(combinaisons.size, 12);
  const sauf = (l) => !(l.a === 1 && l.b === 'x');
  const l3 = paires(dims, { admis: sauf });
  assert.ok(l3.every(sauf));
  assert.deepEqual(pairesManquantes(l3, dims, { admis: sauf }), []);
});

test('dimensions : matrice du niveau chantier et du niveau version, thèmes lus dans le client', () => {
  const ch = dimensions('chantier');
  const ve = dimensions('version');
  assert.equal(ch.theme.length, 2);
  assert.ok(ve.theme.length > 2 && ve.theme.length === themes().length);
  assert.deepEqual(ch.navigateur, ['chromium']);
  assert.equal(ve.navigateur.length, 3);
  assert.equal(Math.round(contraste('#000000', '#ffffff')), 21);
  const lignes = paires(ch, { completes: ['acteur', 'statut'], admis });
  assert.ok(lignes.every(admis));
  assert.deepEqual(pairesManquantes(lignes, ch, { admis }), []);
});
