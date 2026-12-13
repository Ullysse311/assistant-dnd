// 4.0.2 : une seule échelle pour l'échelle dessinée dans la carte et la règle du plateau (shared/echelle.js). Sur une
// région, la règle comptait 5 pieds par case (« 2 hex. · 3 m ») sous une échelle de « 5 cases (45 km) ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { echelleCase, distanceCases, millesParCase, piedsParCase, estRegion, estVille, joursAuSingulier, MILLES_PAR_JOUR } from '../../shared/echelle.js';
import { ftDefautCarte, projectBoard, normalizeBoard, applyBoardOp, measure } from '../../shared/board.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap } from '../../shared/mapdata.js';
import { encreDe } from '../../shared/encres.js';
import { echelleSvg } from '../../web/src/views/_carte-habillage.js';

const modele = (p) => { const m = decodeMap(modelToData(generate(p))); m.fogOn = false; return m; };
const region = modele({ type: 'hex', cols: 24, rows: 18, seed: 'grimoire' });
const donjon = modele({ type: 'dungeon', cols: 40, rows: 30, seed: 'grimoire' });
const e = encreDe('topo', 'jour');
const texte = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((x) => x[1]);

test('échelle : région en milles (réglage de la carte de région, sinon 6 ; monde × 10 tant que la région est coupée)', () => {
  assert.ok(estRegion(region) && !estRegion(donjon));
  assert.equal(millesParCase(region), 6);
  assert.equal(millesParCase(region, { miles: 3, on: false }), 3, 'réglage gardé même coupé hors carte du monde');
  const monde = { ...region, gen: { type: 'world' } };
  assert.equal(millesParCase(monde), 60);
  assert.equal(millesParCase(monde, { miles: 3, on: false }), 60, 'monde : réglage ignoré tant que la région est coupée');
  assert.equal(millesParCase(monde, { miles: 3, on: true }), 3);
  assert.deepEqual(echelleCase(region), { milles: 6 });
  assert.deepEqual(echelleCase(donjon, { region: { miles: 3 } }), { ft: 5 }, 'un donjon ne se compte jamais en milles');
});

test('échelle : distances (km, milles, jours de marche ; pieds et mètres)', () => {
  assert.equal(MILLES_PAR_JOUR, 24);
  assert.deepEqual(distanceCases(2, { milles: 6 }), { n: 2, mi: 12, km: 18, jours: 0.5 });
  assert.deepEqual(distanceCases(5, { milles: 6 }), { n: 5, mi: 30, km: 45, jours: 1.3 });
  assert.deepEqual(distanceCases(3, { ft: 5 }), { n: 3, ft: 15, m: 4.5 });
  assert.deepEqual(distanceCases(3, { ft: 10 }), { n: 3, ft: 30, m: 9 });
  assert.ok(joursAuSingulier(0.5, 'fr') && joursAuSingulier(1, 'fr') && !joursAuSingulier(1.3, 'fr'));
  assert.ok(joursAuSingulier(1, 'en') && !joursAuSingulier(0.5, 'en'));
});

test('échelle : pieds par case (plateau, sinon 10 sur un plan de ville, 5 ailleurs)', () => {
  const ville = { kind: 'square', ville: { rues: [] } };
  assert.ok(estVille(ville) && !estVille(donjon) && !estVille({ kind: 'hex', ville: {} }));
  assert.equal(piedsParCase(donjon), 5);
  assert.equal(piedsParCase(ville), 10);
  assert.equal(piedsParCase(ville, { ft: 5 }), 5, 'le réglage du plateau passe avant');
  assert.equal(piedsParCase(donjon, { ft: 10 }), 10);
  // plateau neuf : 10 pieds sur un plan de ville (données enregistrées), 5 ailleurs ; un réglage enregistré est gardé
  const dVille = { grid: { kind: 'square', cols: 4, rows: 4 }, ville: { rues: [] } };
  assert.equal(ftDefautCarte(dVille), 10);
  assert.equal(ftDefautCarte({ grid: { kind: 'hex' }, ville: {} }), 5);
  assert.equal(ftDefautCarte({ grid: { kind: 'square' } }), 5);
  assert.equal(ftDefautCarte(null), 5);
  assert.equal(projectBoard(null, { full: true, mapData: dVille }).ft, 10);
  assert.equal(projectBoard({ ft: 5 }, { full: true, mapData: dVille }).ft, 5);
  assert.equal(projectBoard(null, { full: true, mapData: { grid: { kind: 'square' } } }).ft, 5);
  assert.equal(normalizeBoard(null, { ftDefaut: 10 }).ft, 10);
  assert.equal(applyBoardOp(null, { op: 'settings', playersMove: true }, { full: true }, { ftDefaut: 10 }).ft, 10, 'premier geste sur un plateau de ville');
  assert.equal(measure(donjon, 0, 3, { ft: 10 }).ft, 30);
});

test('échelle dessinée = règle : région (km, jours), donjon et ville (pieds du plateau)', () => {
  // région : 5 cases de 6 milles = 45 km, 1,3 jours de marche ; avec un réglage de 3 milles, 22,5 km
  const r = texte(echelleSvg(region, e, { lang: 'fr' }));
  const n = Number(/^(\d+) cases/.exec(r[0])[1]);
  const d = distanceCases(n, echelleCase(region));
  assert.ok(r[0].includes(`(${String(d.km).replace('.', ',')} km)`), r[0]);
  assert.ok(r[1].includes('jours de marche') || r[1].includes('jour de marche'), r[1]);
  const r3 = texte(echelleSvg(region, e, { lang: 'fr', region: { miles: 3, on: true } }));
  assert.ok(r3[0].includes(`(${String(distanceCases(n, { milles: 3 }).km).replace('.', ',')} km)`), r3[0]);
  assert.ok(texte(echelleSvg(region, e, { lang: 'en', region: { miles: 3, on: true } }))[0].includes(`(${n * 3} miles)`));
  // ancien paramètre (planches, export) toujours accepté
  assert.ok(texte(echelleSvg(region, e, { lang: 'fr', milles: 3 }))[0].includes(`(${String(distanceCases(n, { milles: 3 }).km).replace('.', ',')} km)`));
  // donjon : pieds du plateau
  assert.match(echelleSvg(donjon, e, { lang: 'fr' }), /10 cases \(soit 15 m\)/);
  assert.match(echelleSvg(donjon, e, { lang: 'fr', board: { ft: 10 } }), /10 cases \(soit 30 m\)/);
  assert.match(echelleSvg(donjon, e, { lang: 'en', board: { ft: 10 } }), /10 squares \(100 ft\)/);
  // ville : 3 m par case sans plateau, sinon les pieds du plateau
  const ville = { ...donjon, ville: { rues: [] } };
  assert.match(echelleSvg(ville, e, { lang: 'fr' }), /10 cases \(soit 30 m\)/);
  assert.match(echelleSvg(ville, e, { lang: 'fr', board: { ft: 5 } }), /10 cases \(soit 15 m\)/);
});
