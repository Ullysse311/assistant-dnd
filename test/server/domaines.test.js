// Modules de domaine (2.13, BK5) : le manifeste server/domaines.js range chaque service dans un domaine, et un service
// n'utilise d'un autre domaine que son interface publique. Le dépôt respecte ses frontières ; chaque faute (service non
// rangé, import hors interface, espace de noms opaque, import dynamique, interface périmée) est relevée sur un faux dépôt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { verifierDomaines, analyserService } from '../forge/lib/domaines.mjs';
import { DOMAINES, domaineDe } from '../../server/domaines.js';
import { lancer as lancerQa2 } from '../forge/couches/qa2-contrat-statique.mjs';
import * as fuseau from '../../server/lib/fuseau.js';
import * as reminders from '../../server/services/reminders.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let D;
const ecrire = (f, s) => { fs.mkdirSync(path.dirname(path.join(D, f)), { recursive: true }); fs.writeFileSync(path.join(D, f), s); };
const espreeDe = () => createRequire(path.join(ROOT, 'package.json'))('espree');
const messages = (r) => r.problemes.map((p) => `${p.ou} ${p.message}`);

before(() => {
  D = fs.mkdtempSync(path.join(os.tmpdir(), 'domaines-'));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(D, 'node_modules'), 'dir'); // espree (analyseur d'ESLint)
});
after(() => fs.rmSync(D, { recursive: true, force: true }));

test('le dépôt : six domaines, chaque service rangé une fois, aucune traversée hors interface', async () => {
  assert.deepEqual(Object.keys(DOMAINES), ['compte', 'campagne', 'personnage', 'table', 'monde', 'mj']);
  const r = await verifierDomaines(ROOT);
  assert.deepEqual(r.problemes, []);
  const services = fs.readdirSync(path.join(ROOT, 'server', 'services')).filter((f) => f.endsWith('.js'));
  assert.equal(r.chiffres.services, services.length);
  assert.equal(r.chiffres.ranges, services.length);
  assert.ok(r.chiffres.traversees > 100, 'les traversées sont bien vues (espaces de noms compris)');
  for (const d of Object.values(DOMAINES)) {
    assert.ok(d.nom.fr && d.nom.en && d.role.length > 40, 'chaque domaine se présente en FR et en EN');
    for (const noms of Object.values(d.interface)) assert.deepEqual(noms, [...noms].sort(), 'interface triée (relecture et fusions plus simples)');
  }
  assert.equal(domaineDe('entries'), 'campagne');
  assert.equal(domaineDe('combat'), 'table');
  assert.equal(domaineDe('inconnu'), null);
});

test('les fuseaux horaires ont quitté le domaine « monde » : quotas (campagne) ne dépend plus des rappels', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server', 'services', 'quotas.js'), 'utf8');
  assert.ok(!/from '\.\/reminders\.js'/.test(src));
  assert.ok(!DOMAINES.monde.interface.reminders.includes('campaignTz'));
  // mêmes fonctions, réexportées par reminders.js pour les appelants existants
  for (const f of ['campaignTz', 'zonedToUtc', 'localDate']) assert.equal(reminders[f], fuseau[f], f);
  assert.equal(fuseau.campaignTz({ timezone: 'America/New_York' }), 'America/New_York');
  assert.equal(fuseau.campaignTz({ timezone: 'Pas/Un fuseau' }), 'Europe/Paris');
  assert.equal(fuseau.localDate(Date.UTC(2026, 0, 1, 23, 30), 'Europe/Paris'), '2026-01-02');
  assert.equal(fuseau.zonedToUtc('2026-07-01', '19:00', 'Europe/Paris'), Date.UTC(2026, 6, 1, 17, 0));
  assert.equal(fuseau.zonedToUtc('2026-02-31', '19:00', 'Europe/Paris'), null);
});

test('faux dépôt : service non rangé, import hors interface, interface périmée, rangé deux fois', async () => {
  ecrire('server/services/a.js', "import { notifyUser, secret } from './b.js';\nimport { aide } from './c.js';\nexport const f = () => notifyUser() + secret() + aide();\n");
  ecrire('server/services/b.js', 'export const notifyUser = () => 1;\nexport function secret() { return 2; }\n');
  ecrire('server/services/c.js', 'export const aide = () => 3;\n');
  ecrire('server/services/d.js', 'export const rien = 0;\n');
  const manifeste = {
    x: { nom: { fr: 'X', en: 'X' }, role: '', services: ['a', 'c'], interface: {} },
    y: { nom: { fr: 'Y', en: 'Y' }, role: '', services: ['b', 'fantome'], interface: { b: ['notifyUser', 'disparu'] } },
  };
  const r = await verifierDomaines(D, { manifeste });
  assert.equal(r.ok, false);
  const m = messages(r);
  assert.ok(m.some((l) => /^server\/services\/a\.js:1 a \(domaine x\) utilise b\.secret \(domaine y\) hors de l’interface/.test(l)), m.join('\n'));
  assert.ok(!m.some((l) => /b\.notifyUser/.test(l)), 'ce que l’interface déclare passe');
  assert.ok(!m.some((l) => /c\.aide/.test(l)), 'un import dans le même domaine est libre');
  assert.ok(m.some((l) => /d\.js n’est rangé dans aucun domaine/.test(l)));
  assert.ok(m.some((l) => /« fantome ».*n’existe pas/.test(l)));
  assert.ok(m.some((l) => /cite b\.disparu, que server\/services\/b\.js n’exporte pas/.test(l)));
  // rangé deux fois
  manifeste.x.services.push('b');
  assert.ok(messages(await verifierDomaines(D, { manifeste })).some((l) => /« b » est rangé dans deux domaines/.test(l)));
});

test('faux dépôt : espace de noms (noms vus, accès calculé et usage opaque refusés), réexportation, import dynamique', async () => {
  fs.rmSync(path.join(D, 'server'), { recursive: true, force: true });
  ecrire('server/services/b.js', 'export const permis = 1;\nexport const interdit = 2;\nexport default 3;\n');
  ecrire('server/services/c.js', 'export const libre = 1;\n');
  ecrire('server/services/a.js', [
    "import * as b from './b.js';",
    "import * as c from './c.js';",
    "import def from './b.js';",
    'const o = { b: 1 };',
    'export const f = () => b.permis + b.interdit + o.b + def;',
    "export const g = (k) => b[k];",
    'export const h = () => [b];',
    "export const i = () => import('./b.js');",
    "export { interdit as encore } from './b.js';",
    "export const j = () => c[0] + [c].length;",
    '',
  ].join('\n'));
  const manifeste = {
    x: { nom: { fr: 'X', en: 'X' }, role: '', services: ['a', 'c'], interface: {} },
    y: { nom: { fr: 'Y', en: 'Y' }, role: '', services: ['b'], interface: { b: ['permis'] } },
  };
  const m = messages(await verifierDomaines(D, { manifeste }));
  assert.ok(m.some((l) => /a\.js:5 .*b\.interdit/.test(l)), m.join('\n'));
  assert.ok(!m.some((l) => /b\.permis /.test(l)));
  assert.ok(m.some((l) => /a\.js:3 .*b\.default/.test(l)), 'import par défaut');
  assert.ok(m.some((l) => /a\.js:6 .*accès calculé b\[…\]/.test(l)));
  assert.ok(m.some((l) => /a\.js:7 .*« b » est utilisé tel quel/.test(l)));
  assert.ok(m.some((l) => /a\.js:8 .*import dynamique/.test(l)));
  assert.ok(analyserService(fs.readFileSync(path.join(D, 'server/services/a.js'), 'utf8'), espreeDe()).utilise.b.lignes.get('interdit') === 5, 'première ligne');
  const reexport = messages(await verifierDomaines(D, { manifeste: { ...manifeste, y: { ...manifeste.y, interface: { b: ['interdit', 'permis'] } } } }));
  assert.ok(!reexport.some((l) => /b\.interdit/.test(l)), 'déclaré : passe, réexportation comprise');
  assert.ok(!m.some((l) => /a\.js:10/.test(l)), 'même domaine : usage libre de l’espace de noms');
  assert.ok(!m.some((l) => /o\.b|a\.js:4/.test(l)), 'une propriété nommée comme l’espace de noms n’est pas un usage');
});

test('analyse : exports relevés (fonctions, constantes, liste, défaut)', async () => {
  const espree = espreeDe();
  const a = analyserService('export function f() {}\nexport const g = 1, h = 2;\nconst k = 3;\nexport { k as kk };\nexport default 4;\n', espree);
  assert.deepEqual([...a.exports].sort(), ['default', 'f', 'g', 'h', 'kk']);
});

test('QA2 lance le contrôle des domaines (sous-contrôle « domaines »)', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'forge', 'couches', 'qa2-contrat-statique.mjs'), 'utf8');
  assert.match(src, /\['domaines', 'frontières des domaines', \(\) => verifierDomaines\(racine\)\]/);
  assert.equal(typeof lancerQa2, 'function');
});
