// La Forge (docs/FORGE.md), couche QA2 « contrat statique » : chaque vérification trouve un faux fichier fautif dans un
// dépôt d'essai, laisse passer le même fichier corrigé, et le dépôt lui-même la respecte.
// Les faux secrets sont assemblés à l'exécution : ce fichier ne doit pas lui-même ressembler à un secret.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifierImportsClient, verifierNomsInterdits, analyserMigration, verifierMigrations, verifierSecrets } from '../forge/lib/statique.mjs';
import { analyserSource } from '../forge/lib/statique-html.mjs';
import { verifierHtml, verifierTypes } from '../forge/couches/qa2-contrat-statique.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DONNEES = path.join(ROOT, 'test', 'forge', 'donnees');
const EXC = JSON.parse(fs.readFileSync(path.join(DONNEES, 'exceptions-qa2.json'), 'utf8'));
let D;
const ecrire = (f, s) => { fs.mkdirSync(path.dirname(path.join(D, f)), { recursive: true }); fs.writeFileSync(path.join(D, f), s); };
const lieux = (r) => r.problemes.map((p) => p.ou);

before(() => {
  D = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa2-'));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(D, 'node_modules'), 'dir'); // analyseur d'eslint (espree)
});
after(() => fs.rmSync(D, { recursive: true, force: true }));

test('QA2 imports : un paquet ou un fichier du serveur importé par le client est relevé, un import relatif du client passe', () => {
  ecrire('web/src/ok.js', "import { esc } from './core/util.js';\nimport { MODULES } from '../../shared/modules.js';\nexport const v = () => import('./views/x.js');\n");
  assert.deepEqual(verifierImportsClient(D).problemes, []);
  ecrire('web/src/fautif.js', "import _ from 'lodash';\nimport { db } from '../../server/db.js';\nexport { x } from 'https://cdn.exemple.org/x.js';\nconst y = await import('left-pad');\n");
  ecrire('web/index.html', '<!doctype html><script src="https://cdn.exemple.org/lib.js"></script>');
  const r = verifierImportsClient(D);
  assert.equal(r.ok, false);
  assert.deepEqual(lieux(r), ['web/src/fautif.js:1', 'web/src/fautif.js:2', 'web/src/fautif.js:3', 'web/src/fautif.js:4', 'web/index.html:1']);
  fs.rmSync(path.join(D, 'web'), { recursive: true });
});

test('QA2 noms interdits : un nom de la liste est relevé, sauf dans la liste elle-même, les dossiers exclus, les exceptions et les attributions', async () => {
  const donnees = path.join(D, 'test', 'forge', 'donnees', 'noms-interdits.json');
  ecrire('test/forge/donnees/noms-interdits.json', JSON.stringify({ noms: ['Gamme Fictive', "L'Ouvrage d'Essai"], exclus: ['web/data/'], exceptions: [{ fichier: 'docs/permis.md', nom: 'Gamme Fictive', raison: 'essai' }] }));
  ecrire('docs/fautif.md', 'Voir la gamme fictive, chapitre 2.\nPuis l’Ouvrage d’Essai.\n');
  ecrire('docs/permis.md', 'Gamme Fictive\n');
  ecrire('docs/mot-voisin.md', 'GammeFictiveX et Gamme Fictives ne sont pas le nom.\n');
  ecrire('web/data/srd.json', '{"x":"Gamme Fictive"}');
  ecrire('shared/licence.js', 'export const A = `Texte de licence de la Gamme Fictive.`;\n');
  const r = await verifierNomsInterdits(D, { donnees, attributions: ['Texte de licence de la Gamme Fictive.'] });
  assert.deepEqual(lieux(r), ['docs/fautif.md:1', 'docs/fautif.md:2']);
  assert.equal(r.chiffres.exceptions, 1);
  // la vraie liste : un de ses noms écrit dans un guide est relevé (le nom n'est jamais écrit dans ce fichier)
  const vrai = JSON.parse(fs.readFileSync(path.join(DONNEES, 'noms-interdits.json'), 'utf8')).noms[0];
  ecrire('docs/guide.md', `Comme dans ${vrai}.\n`);
  const r2 = await verifierNomsInterdits(D, { donnees: path.join(DONNEES, 'noms-interdits.json'), attributions: [] });
  assert.ok(lieux(r2).includes('docs/guide.md:1'), lieux(r2).join(', '));
  fs.rmSync(path.join(D, 'docs'), { recursive: true });
  fs.rmSync(path.join(D, 'web'), { recursive: true });
  fs.rmSync(path.join(D, 'shared'), { recursive: true });
});

test('QA2 migrations : DROP, RENAME, CREATE sans IF NOT EXISTS, colonne NOT NULL sans DEFAULT ; commentaires et chaînes ignorés', () => {
  assert.deepEqual(analyserMigration("-- DROP TABLE x (commentaire)\nCREATE TABLE IF NOT EXISTS t (id INTEGER, note TEXT DEFAULT 'DROP TABLE');\nALTER TABLE t ADD COLUMN n INTEGER NOT NULL DEFAULT 0;\nCREATE UNIQUE INDEX IF NOT EXISTS i ON t(id);\n"), []);
  const r = analyserMigration('DROP TABLE vieux;\nALTER TABLE t RENAME TO u;\nCREATE INDEX i ON t(a);\nALTER TABLE t ADD COLUMN c TEXT NOT NULL;\nALTER TABLE t DROP COLUMN d;\n');
  assert.deepEqual(r.map((x) => `${x.regle}:${x.ligne}`).sort(), ['drop:1', 'drop:5', 'if-not-exists:3', 'not-null:4', 'rename:2']);
  ecrire('server/db/migrations/001_init.sql', 'CREATE TABLE t (id INTEGER);\n');
  ecrire('server/db/migrations/002_x.sql', 'DROP INDEX i;\n');
  const sans = verifierMigrations(D);
  assert.deepEqual(lieux(sans), ['server/db/migrations/001_init.sql:1', 'server/db/migrations/002_x.sql:1']);
  const avec = verifierMigrations(D, { exceptions: [{ fichier: '001_init.sql', regle: 'if-not-exists', raison: 'déjà publiée' }] });
  assert.deepEqual(lieux(avec), ['server/db/migrations/002_x.sql:1']);
  fs.rmSync(path.join(D, 'server'), { recursive: true });
});

test('QA2 secrets : clé de fournisseur, clé privée, mot de passe en dur et .env.example rempli sont relevés ; les exemples des guides passent', () => {
  const cle = ['AK', 'IA', 'Q7RT2MZ4XW8NB3KD'].join('');
  ecrire('server/config.js', `export const K = '${cle}';\nexport const o = { password: '${'s3cr3t'.repeat(4)}' };\n`);
  ecrire('docs/guide.md', `SMTP_URL=smtp://grimoire%40exemple.fr:MOT_DE_PASSE@smtp.exemple.fr\n${['-----BEGIN', 'PRIVATE KEY-----'].join(' ')}\n`);
  ecrire('deploy/.env.example', 'SECRET=\nANTHROPIC_API_KEY=une-valeur\n');
  const r = verifierSecrets(D);
  assert.deepEqual(lieux(r), ['docs/guide.md:2', 'server/config.js:1', 'server/config.js:2', 'deploy/.env.example:2']);
  const avec = verifierSecrets(D, { exceptions: [{ fichier: 'docs/guide.md', contient: 'BEGIN', raison: 'essai' }] });
  assert.equal(avec.chiffres.exceptions, 1);
  for (const d of ['server', 'docs', 'deploy']) fs.rmSync(path.join(D, d), { recursive: true });
});

test('QA2 HTML : une donnée de membre insérée sans esc() est relevée, avec ou sans exception justifiée', () => {
  const sus = (src) => analyserSource(src, ROOT).map((s) => `${s.regle}:${s.extrait}`);
  assert.deepEqual(sus('el.innerHTML = `<p>${u.name}</p>`;'), ['gabarit:u.name']);
  assert.deepEqual(sus('el.innerHTML = `<p>${esc(u.name)}</p><i>${md(e.body)}</i>`;'), []);
  assert.deepEqual(sus('el.innerHTML = html;'), ['innerHTML:html']);
  assert.deepEqual(sus("const h = `<p>${t('x.y', { n: c.title })}</p>`;"), ['gabarit:c.title']);
  assert.deepEqual(sus('const h = `<p>${LIMITS.name} ${n.length}</p>`;'), []);
  assert.deepEqual(sus("el.insertAdjacentHTML('beforeend', x);"), ['insertAdjacentHTML:x']);
  assert.deepEqual(sus('UI.sheet({ title: e.title, body: `<b>${esc(e.body)}</b>` });'), ['sheet:e.title']);
  ecrire('web/src/views/x.js', 'export const rendre = (el, e) => { el.innerHTML = `<h2>${e.title}</h2>`; };\n');
  assert.deepEqual(lieux(verifierHtml(D)), ['web/src/views/x.js:1']);
  assert.deepEqual(verifierHtml(D, [{ fichier: 'web/src/views/x.js', extrait: 'e.title', raison: 'titre déjà échappé par le serveur' }]).problemes, []);
  assert.equal(verifierHtml(D, [{ fichier: 'web/src/views/x.js', extrait: 'e.title', raison: '' }]).problemes.length, 1, 'une exception sans raison est refusée');
  fs.rmSync(path.join(D, 'web'), { recursive: true });
});

test('QA2 types : ignoré proprement sans script « typecheck », erreurs relevées quand il existe', async () => {
  ecrire('package.json', JSON.stringify({ name: 'essai', scripts: {} }));
  const sans = await verifierTypes(D);
  assert.equal(sans.ok, true);
  assert.match(sans.ignore, /typecheck/);
  ecrire('package.json', JSON.stringify({ name: 'essai', scripts: { typecheck: "node -e \"console.log('web/src/a.js(3,5): error TS2322: Type mauvais.'); process.exit(2)\"" } }));
  const avec = await verifierTypes(D);
  assert.equal(avec.ok, false);
  assert.deepEqual(avec.problemes, [{ message: 'types : TS2322: Type mauvais.', ou: 'web/src/a.js:3' }]);
  fs.rmSync(path.join(D, 'package.json'));
});

test('QA2 sur le dépôt : client sans paquet, aucun nom de l’éditeur, migrations additives, insertions échappées, aucun secret', async () => {
  for (const [nom, r] of [
    ['imports', verifierImportsClient(ROOT)],
    ['noms', await verifierNomsInterdits(ROOT)],
    ['migrations', verifierMigrations(ROOT, { exceptions: EXC.migrations })],
    ['html', verifierHtml(ROOT, EXC.html)],
    ['secrets', verifierSecrets(ROOT, { exceptions: EXC.secrets })],
  ]) assert.deepEqual(r.problemes, [], `${nom} :\n${r.problemes.map((p) => `${p.message} (${p.ou})`).join('\n')}`);
});
