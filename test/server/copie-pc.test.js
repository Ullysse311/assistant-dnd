// 2.2.1 (lot « Serveur serein ») : copie quotidienne des sauvegardes vers l'ordinateur de l'administrateur
// (scripts/serveur.mjs copie), test de restauration, repère sur le serveur, bilan de santé et alertes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import {
  aRetirer, extraireTarGz, testerRestauration, copieQuotidienne, scriptTache, scriptRetraitTache, lireConfig, creerContexte, sha256,
  ETAT_COPIE, JOURNAL_COPIE, TACHE, cadencerSsh, repereServeur, SSH_CADENCE, SSH_FENETRE_MS, SSH_RAFALE, CONTINU_LOT,
} from '../../scripts/serveur.mjs';
import { migrate } from '../../server/db/index.js';
import { cleanOffsite, readOffsite, writeOffsite } from '../../server/services/offsite.js';
import { healthReport } from '../../server/services/health.js';
import { runAlerts } from '../../server/services/alerts.js';
import { startServer, party } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

// ---------------------------------------------------------------- archives .tar.gz (format GNU de deploy/backup.sh)
function entete(nom, taille, type = '0') {
  const h = Buffer.alloc(512);
  h.write(nom.slice(0, 100), 0, 'utf8');
  h.write('0000600\0', 100, 'latin1');
  h.write('0000000\0', 108, 'latin1');
  h.write('0000000\0', 116, 'latin1');
  h.write(`${taille.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
  h.write('00000000000\0', 136, 'latin1');
  h.write('        ', 148, 'latin1');
  h.write(type, 156, 'latin1');
  h.write('ustar  \0', 257, 'latin1'); // GNU
  let somme = 0;
  for (const b of h) somme += b;
  h.write(`${somme.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}
function tarGz(entrees) {
  const blocs = [];
  for (const { nom, contenu = '', type = '0' } of entrees) {
    const d = Buffer.isBuffer(contenu) ? contenu : Buffer.from(contenu);
    if (nom.length > 100) { const l = Buffer.from(`${nom}\0`); blocs.push(entete('././@LongLink', l.length, 'L'), l, Buffer.alloc((512 - (l.length % 512)) % 512)); }
    blocs.push(entete(nom, d.length, type), d, Buffer.alloc((512 - (d.length % 512)) % 512));
  }
  blocs.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocs));
}
/** Vraie base du Grimoire (schéma complet), avec un compte et une campagne. */
function baseGrimoire() {
  const d = tmp('grimoire-base-');
  const f = path.join(d, 'grimoire.db');
  const db = new Database(f);
  migrate(db);
  const t = new Date().toISOString();
  db.prepare("INSERT INTO users (id, username, display_name, pass_hash, is_admin, created_at) VALUES ('u1', 'admin', 'Admin', 'x', 1, ?)").run(t);
  db.prepare("INSERT INTO campaigns (id, name, created_at) VALUES ('c1', 'Campagne', ?)").run(t);
  db.pragma('journal_mode = DELETE');
  db.close();
  const buf = fs.readFileSync(f);
  fs.rmSync(d, { recursive: true, force: true });
  return buf;
}
const sauvegarde = (db = baseGrimoire()) => tarGz([
  { nom: 'MANIFEST.txt', contenu: 'Grimoire de la Guilde : sauvegarde\ndate=2026-12-06T03:30:02+01:00\ntype=quotidienne\nversion=2.2.1\n' },
  { nom: 'grimoire.db', contenu: db },
  { nom: '.env', contenu: 'DOMAIN=grimoire.exemple.fr\nSECRET=ne-doit-jamais-etre-lu\n' },
  { nom: 'uploads/', type: '5' },
  { nom: 'uploads/ab/', type: '5' },
  { nom: 'uploads/ab/abcdef', contenu: 'image' },
  { nom: 'secret', contenu: 'secret-du-serveur' },
  { nom: 'vapid.json', contenu: '{"publicKey":"x","privateKey":"y"}' },
]);

// ---------------------------------------------------------------- outils purs
test('rangement des copies : 14 dernières, puis la plus récente de chacun des 12 derniers mois ; rien d’autre n’est touché', () => {
  const noms = [];
  for (let m = 1; m <= 12; m++) for (const j of ['05', '15', '25']) noms.push(`grimoire-2026${String(m).padStart(2, '0')}${j}-033002.tar.gz`);
  noms.push('grimoire-20251231-033002.tar.gz', 'notes.txt', ETAT_COPIE, JOURNAL_COPIE, 'grimoire-v2.2.0.tar.gz', 'grimoire-20261225-033002.tar.gz.part');
  const retirer = aRetirer(noms, { jours: 14, mois: 12 });
  const gardes = noms.filter((n) => /^grimoire-\d{8}-\d{6}\.tar\.gz$/.test(n) && !retirer.includes(n));
  assert.equal(gardes.length, 14 + 7, '14 dernières (de décembre au 15 août) + la plus récente de chaque mois, de juillet à janvier');
  assert.ok(gardes.includes('grimoire-20261225-033002.tar.gz'));
  assert.ok(gardes.includes('grimoire-20260125-033002.tar.gz'), 'la plus récente de janvier');
  assert.ok(retirer.includes('grimoire-20260105-033002.tar.gz'));
  assert.ok(retirer.includes('grimoire-20251231-033002.tar.gz'), 'au-delà de 12 mois');
  for (const n of ['notes.txt', ETAT_COPIE, JOURNAL_COPIE, 'grimoire-v2.2.0.tar.gz', 'grimoire-20261225-033002.tar.gz.part']) assert.ok(!retirer.includes(n), n);
  assert.deepEqual(aRetirer(['grimoire-20261205-033002.tar.gz'], { jours: 0, mois: 0 }), [], 'la plus récente reste toujours');
});

test('tâche planifiée Windows : chaque jour, rattrapée au démarrage, sans fenêtre ; chemins protégés', () => {
  const s = scriptTache({ node: 'C:\\Program Files\\nodejs\\node.exe', script: "C:\\Users\\Jul'ien\\grimoire\\scripts\\serveur.mjs", dossier: "C:\\Users\\Jul'ien\\grimoire" });
  assert.match(s, /Register-ScheduledTask -TaskName 'Grimoire - copie des sauvegardes'/);
  assert.match(s, /-StartWhenAvailable/);
  assert.match(s, /-RunOnlyIfNetworkAvailable/);
  assert.match(s, /New-ScheduledTaskTrigger -Daily -At '12:30'/);
  assert.match(s, /-Execute 'conhost\.exe' -Argument '--headless "C:\\Program Files\\nodejs\\node\.exe" "C:\\Users\\Jul''ien\\grimoire\\scripts\\serveur\.mjs" copie'/);
  assert.match(s, /-WorkingDirectory 'C:\\Users\\Jul''ien\\grimoire'/, 'apostrophe doublée');
  const v = scriptTache({ node: 'node.exe', script: 's.mjs', dossier: 'd', heure: '19:05', visible: true, config: 'C:\\conf.json' });
  assert.match(v, /-Execute 'node\.exe' -Argument '"s\.mjs" copie --config "C:\\conf\.json"'/);
  assert.match(v, /-At '19:05'/);
  assert.throws(() => scriptTache({ node: 'n', script: 's', dossier: 'd', heure: '25:00' }), /HH:MM/);
  assert.match(scriptRetraitTache(), new RegExp(`Unregister-ScheduledTask -TaskName '${TACHE}'`));
});

test('extraction : fichiers, dossiers, noms longs GNU ; chemins dangereux refusés', () => {
  const d = tmp('grimoire-extraction-');
  const long = `uploads/${'x'.repeat(120)}`;
  const r = extraireTarGz(tarGz([{ nom: './', type: '5' }, { nom: 'a.txt', contenu: 'A' }, { nom: 'dir/', type: '5' }, { nom: long, contenu: 'L' }, { nom: 'lien', type: '2' }]), d);
  assert.equal(r.fichiers, 2);
  assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'A');
  assert.equal(fs.readFileSync(path.join(d, ...long.split('/')), 'utf8'), 'L');
  assert.ok(!fs.existsSync(path.join(d, 'lien')), 'liens ignorés');
  for (const mauvais of ['../evil', '/etc/passwd', 'a/../../b', 'C:/x']) {
    assert.throws(() => extraireTarGz(tarGz([{ nom: mauvais, contenu: 'x' }]), tmp('grimoire-extraction-')), /chemin inattendu/, mauvais);
  }
  assert.throws(() => extraireTarGz(Buffer.from('pas un gzip'), d), /illisible/);
  fs.rmSync(d, { recursive: true, force: true });
});

// ---------------------------------------------------------------- test de restauration (vraie base, vrai Grimoire démarré)
const ctxLocal = () => ({ fetch: globalThis.fetch, maintenant: () => Date.now(), attendre: (ms) => new Promise((r) => setTimeout(r, ms)) });

test('test de restauration : contenu, intégrité, Grimoire démarré sur la copie ; dossier temporaire effacé', { timeout: 90_000 }, async () => {
  const d = tmp('grimoire-copie-');
  const f = path.join(d, 'grimoire-20261206-033002.tar.gz');
  fs.writeFileSync(f, sauvegarde());
  const avant = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('grimoire-test-restauration-')));
  const r = await testerRestauration(ctxLocal(), f);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.version, '2.2.1');
  assert.equal(r.counts.users, 1);
  assert.equal(r.counts.campaigns, 1);
  assert.ok(r.migrations >= 9);
  assert.equal(r.uploads, 1);
  assert.equal(r.secret, true);
  assert.equal(r.env, true);
  assert.match(r.app, /^ok/, 'le Grimoire a démarré sur les données restaurées');
  const apres = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('grimoire-test-restauration-') && !avant.has(n));
  assert.deepEqual(apres, [], 'rien ne reste dans le dossier temporaire');
  // base abîmée, archive sans base : échec lisible, sans exception
  const abimee = baseGrimoire();
  abimee.fill(0x42, 4096, 8192);
  fs.writeFileSync(f, sauvegarde(abimee));
  const k = await testerRestauration(ctxLocal(), f, { demarrer: false });
  assert.equal(k.ok, false);
  assert.ok(k.error);
  fs.writeFileSync(f, tarGz([{ nom: 'MANIFEST.txt', contenu: 'x' }]));
  assert.match((await testerRestauration(ctxLocal(), f, { demarrer: false })).error, /grimoire\.db absent/);
  fs.rmSync(d, { recursive: true, force: true });
});

// ---------------------------------------------------------------- copie quotidienne (faux serveur SSH)
function banc({ etatInitial = null, test: resultatTest, copieFaite = () => ({ stdout: '@@COPIE ok\n' }), config = {} } = {}) {
  const dossier = tmp('grimoire-copie-pc-');
  const sauvegardes = path.join(dossier, 'sauvegardes');
  const contenu = Buffer.from('sauvegarde de la nuit');
  const BK = '/var/backups/grimoire/quotidienne/grimoire-20261206-033002.tar.gz';
  const appels = [];
  let horloge = Date.parse('2026-12-06T12:30:00Z');
  const ssh = {
    async lancer(commande, opts = {}) {
      const mode = /bash -s -- ([\w-]+)/.exec(commande)?.[1];
      appels.push({ mode, commande });
      if (mode === 'sauvegarde') return { code: 0, stdout: `@@SAUVEGARDE ${contenu.length} ${sha256(contenu)} ${BK}\n`, stderr: '' };
      if (mode === 'lire') { fs.writeFileSync(opts.versFichier, contenu); return { code: 0, stdout: '', stderr: '', sha256: sha256(contenu), octets: contenu.length }; }
      if (mode === 'copie-faite') return { code: 0, stderr: '', ...copieFaite(commande) };
      return { code: 2, stdout: '', stderr: `mode ${mode}` };
    },
  };
  const journal = [];
  const conf = { ...lireConfig(JSON.stringify({ hote: '203.0.113.10', utilisateur: 'claude', cle: '~/.ssh/claude_admin', domaine: 'grimoire.exemple.fr' })), sauvegardes, ...config };
  if (etatInitial) { fs.mkdirSync(sauvegardes, { recursive: true }); fs.writeFileSync(path.join(sauvegardes, ETAT_COPIE), JSON.stringify(etatInitial)); }
  const tests = [];
  const ctx = creerContexte(conf, {
    log: { info: (m) => journal.push(`==> ${m}`), ok: (m) => journal.push(`OK ${m}`), warn: (m) => journal.push(`ATTENTION ${m}`), brut: (m) => journal.push(m) },
    ssh, ovh: null, maintenant: () => horloge, attendre: async (ms) => { horloge += ms; }, script: () => 'SCRIPT',
    testerRestauration: async (_c, f) => { tests.push(f); return resultatTest ?? { date: new Date(horloge).toISOString(), ok: true, archive: path.basename(f), version: '2.2.1', counts: { users: 5, campaigns: 2 }, uploads: 3, secret: true, env: true, app: 'ok (2.2.1)' }; },
  });
  return { ctx, appels, journal, tests, sauvegardes, avancer: (ms) => { horloge += ms; } };
}

test('copie quotidienne : copie vérifiée, premier test de restauration, repère noté sur le serveur, journal ; puis pas de test avant 30 jours', async () => {
  const b = banc();
  const r = await copieQuotidienne(b.ctx);
  assert.equal(r.note, true);
  assert.ok(fs.existsSync(path.join(b.sauvegardes, 'grimoire-20261206-033002.tar.gz')));
  assert.equal(b.tests.length, 1, 'premier passage : test de restauration');
  const faite = b.appels.find((a) => a.mode === 'copie-faite');
  assert.ok(faite, 'repère envoyé au serveur');
  const repere = JSON.parse(/copie-faite '[^']*' '(.*)'$/.exec(faite.commande)[1]);
  assert.equal(repere.archive, 'grimoire-20261206-033002.tar.gz');
  assert.equal(repere.dest, 'ordinateur');
  assert.equal(repere.restoreTest.ok, true);
  assert.match(repere.sha256, /^[0-9a-f]{64}$/);
  const etat = JSON.parse(fs.readFileSync(path.join(b.sauvegardes, ETAT_COPIE), 'utf8'));
  assert.equal(etat.dernierTest.ok, true);
  assert.equal(etat.derniereCopie.archive, 'grimoire-20261206-033002.tar.gz');
  assert.match(fs.readFileSync(path.join(b.sauvegardes, JOURNAL_COPIE), 'utf8'), /copie grimoire-20261206-033002\.tar\.gz ; test de restauration réussi/);
  // le lendemain : copie (déjà là), pas de nouveau test ; 31 jours plus tard : nouveau test
  b.avancer(86_400_000);
  const r2 = await copieQuotidienne(b.ctx);
  assert.equal(r2.copie.deja, true);
  assert.equal(r2.test, null);
  assert.equal(JSON.parse(/copie-faite '[^']*' '(.*)'$/.exec(b.appels.filter((a) => a.mode === 'copie-faite').at(-1).commande)[1]).restoreTest, null, 'sans test : le serveur garde le précédent');
  b.avancer(31 * 86_400_000);
  assert.ok((await copieQuotidienne(b.ctx)).test, 'tous les 30 jours');
  assert.ok((await copieQuotidienne(b.ctx, { tester: true })).test, '--tester');
});

test('copie quotidienne : anciennes copies rangées, test en échec signalé (code d’erreur), serveur injoignable sans gravité', async () => {
  const b = banc({ test: { date: '2026-12-06T12:30:00.000Z', ok: false, archive: 'x', error: 'Base abîmée' }, copieFaite: () => ({ code: 255, stdout: '', stderr: 'Connection timed out' }) });
  fs.mkdirSync(b.sauvegardes, { recursive: true });
  for (let j = 1; j <= 20; j++) fs.writeFileSync(path.join(b.sauvegardes, `grimoire-202611${String(j).padStart(2, '0')}-033002.tar.gz`), 'x');
  fs.writeFileSync(path.join(b.sauvegardes, 'a-garder.txt'), 'x');
  await assert.rejects(copieQuotidienne(b.ctx), /Test de restauration en échec : Base abîmée/);
  const restants = fs.readdirSync(b.sauvegardes).filter((n) => /^grimoire-\d{8}-\d{6}\.tar\.gz$/.test(n));
  assert.equal(restants.length, 14, '14 copies gardées (la plus récente de novembre en fait partie)');
  assert.ok(fs.existsSync(path.join(b.sauvegardes, 'a-garder.txt')));
  assert.ok(b.journal.some((l) => /ATTENTION Copie faite, mais le serveur n’a pas pu la noter/.test(l)));
  assert.match(fs.readFileSync(path.join(b.sauvegardes, JOURNAL_COPIE), 'utf8'), /ÉCHEC : Base abîmée ; repère non noté/);
  // un test en échec est refait au passage suivant
  const c = banc({ etatInitial: { dernierTest: { date: '2026-12-05T12:30:00.000Z', ok: false, error: 'x' } } });
  assert.ok((await copieQuotidienne(c.ctx)).test);
  // rangement désactivé
  const d = banc({ config: { garder: false } });
  fs.mkdirSync(d.sauvegardes, { recursive: true });
  for (let j = 1; j <= 20; j++) fs.writeFileSync(path.join(d.sauvegardes, `grimoire-202611${String(j).padStart(2, '0')}-033002.tar.gz`), 'x');
  await copieQuotidienne(d.ctx);
  assert.equal(fs.readdirSync(d.sauvegardes).filter((n) => n.endsWith('.tar.gz')).length, 21);
  assert.throws(() => lireConfig(JSON.stringify({ hote: 'h', utilisateur: 'u', cle: 'k', domaine: 'd', garder: { jours: 0 } })), /garder/);
});

// ---------------------------------------------------------------- 4.3 : pare-feu du serveur (« ufw limit » sur SSH)
/**
 * Faux serveur derrière le pare-feu de deploy/install.sh et deploy/durcir.sh (« ufw limit 22/tcp ») : une connexion est
 * refusée si l'adresse en a déjà ouvert 5 dans les 30 dernières secondes (la 6e). Chaque connexion dure une seconde
 * (deux pour l'archive). Journal continu de 300 fichiers sur le serveur : deux lots.
 */
function bancPareFeu({ cadence = true, refuserCopieFaite = false } = {}) {
  const dossier = tmp('grimoire-copie-parefeu-');
  const sauvegardes = path.join(dossier, 'sauvegardes');
  const contenu = Buffer.from('sauvegarde de la nuit');
  const BK = '/var/backups/grimoire/quotidienne/grimoire-20261212-033002.tar.gz';
  const continu = Array.from({ length: CONTINU_LOT + 50 }, (_, i) => {
    const rel = `20261211-120000/seg-20261211-${String(12 + Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00.gdgw`;
    const d = Buffer.from(`segment ${i}`);
    return { rel, d, sha: sha256(d) };
  });
  let horloge = Date.parse('2026-12-12T12:30:00Z');
  const departs = [];
  const appels = [];
  const ssh = {
    async lancer(commande, opts = {}) {
      const mode = /bash -s -- ([\w-]+)/.exec(commande)?.[1];
      const recentes = departs.filter((t) => horloge - t < 30_000).length;
      departs.push(horloge);
      if (recentes >= 5 || (refuserCopieFaite && mode === 'copie-faite')) {
        appels.push({ mode, at: horloge, refusee: true, commande });
        horloge += 50;
        return { code: 255, stdout: '', stderr: 'ssh: connect to host 203.0.113.10 port 22: Connection refused\r\n' };
      }
      appels.push({ mode, at: horloge, refusee: false, commande });
      horloge += mode === 'lire' ? 2000 : 1000;
      if (mode === 'sauvegarde') return { code: 0, stdout: `@@SAUVEGARDE ${contenu.length} ${sha256(contenu)} ${BK}\n`, stderr: '' };
      if (mode === 'lire') { fs.writeFileSync(opts.versFichier, contenu); return { code: 0, stdout: '', stderr: '', sha256: sha256(contenu), octets: contenu.length }; }
      if (mode === 'continu-liste') return { code: 0, stdout: continu.map((f) => `@@CONTINU ${f.d.length} ${f.sha} ${f.rel}`).join('\n') + '\n', stderr: '' };
      if (mode === 'lire-continu-lot') {
        const voulus = [...commande.matchAll(/'([^']*)'/g)].slice(1).map((m) => m[1]);
        fs.writeFileSync(opts.versFichier, tarGz(voulus.map((rel) => ({ nom: rel, contenu: continu.find((f) => f.rel === rel).d }))));
        return { code: 0, stdout: '', stderr: '' };
      }
      if (mode === 'copie-faite') return { code: 0, stdout: '@@COPIE ok\n', stderr: '' };
      return { code: 2, stdout: '', stderr: `mode ${mode}` };
    },
  };
  if (!cadence) ssh[SSH_CADENCE] = true; // comme avant la 4.3 : aucune attente entre deux connexions
  const conf = { ...lireConfig(JSON.stringify({ hote: '203.0.113.10', utilisateur: 'claude', cle: '~/.ssh/claude_admin', domaine: 'grimoire.exemple.fr' })), sauvegardes };
  fs.mkdirSync(sauvegardes, { recursive: true });
  // test de restauration fait il y a 5 jours (réussi) : pas de test aujourd'hui, comme la plupart des jours
  fs.writeFileSync(path.join(sauvegardes, ETAT_COPIE), JSON.stringify({ dernierTest: { date: '2026-12-07T12:30:00.000Z', ok: true } }));
  const journal = [];
  const ctx = creerContexte(conf, {
    log: { info: (m) => journal.push(`==> ${m}`), ok: (m) => journal.push(`OK ${m}`), warn: (m) => journal.push(`ATTENTION ${m}`), brut: (m) => journal.push(m) },
    ssh, ovh: null, maintenant: () => horloge, attendre: async (ms) => { horloge += ms; }, script: () => 'SCRIPT',
  });
  return { ctx, appels, journal, sauvegardes, dossier, journalCopie: () => fs.readFileSync(path.join(sauvegardes, JOURNAL_COPIE), 'utf8') };
}
/** Plus grand nombre de connexions ouvertes dans une même fenêtre de 30 s. */
const rafale = (appels) => Math.max(...appels.map((a) => appels.filter((b) => b.at >= a.at && b.at - a.at < 30_000).length));

test('copie quotidienne (4.3) : pare-feu du serveur et journal continu en deux lots — sans cadence, copie-faite était la 6e connexion en 30 s, refusée chaque jour', async () => {
  const b = bancPareFeu({ cadence: false });
  const r = await copieQuotidienne(b.ctx);
  const modes = b.appels.map((a) => a.mode);
  assert.deepEqual(modes.slice(0, 6), ['sauvegarde', 'lire', 'continu-liste', 'lire-continu-lot', 'lire-continu-lot', 'copie-faite']);
  assert.equal(b.appels[5].refusee, true, 'la 6e connexion en moins de 30 s (copie-faite) est refusée par le pare-feu');
  assert.ok(b.appels[5].at - b.appels[0].at < 30_000);
  assert.equal(r.continu.copies, CONTINU_LOT + 50, 'journal continu copié (deux lots)');
  // second essai, une fenêtre du pare-feu plus tard : noté
  assert.equal(b.appels.length, 7);
  assert.equal(b.appels[6].mode, 'copie-faite');
  assert.equal(b.appels[6].refusee, false);
  assert.ok(b.appels[6].at - b.appels[5].at > SSH_FENETRE_MS);
  assert.equal(r.note, true);
  assert.doesNotMatch(b.journalCopie(), /non noté/);
  fs.rmSync(b.dossier, { recursive: true, force: true });
});

test('copie quotidienne (4.3) : connexions SSH cadencées (au plus 4 par 30 s), aucune refusée, repère noté du premier coup', async () => {
  const b = bancPareFeu();
  const r = await copieQuotidienne(b.ctx);
  assert.equal(r.note, true);
  assert.ok(b.appels.every((a) => !a.refusee), JSON.stringify(b.appels.map((a) => [a.mode, a.at])));
  assert.deepEqual(b.appels.map((a) => a.mode), ['sauvegarde', 'lire', 'continu-liste', 'lire-continu-lot', 'lire-continu-lot', 'copie-faite']);
  assert.ok(rafale(b.appels) <= SSH_RAFALE, `au plus ${SSH_RAFALE} connexions par 30 s`);
  assert.match(b.journalCopie(), /copie grimoire-20261212-033002\.tar\.gz ; journal continu 300\n$/);
  // le repère envoyé : JSON en ASCII seul, sans test (le serveur garde le précédent)
  const json = /copie-faite '[^']*' '(.*)'$/.exec(b.appels.at(-1).commande)[1];
  assert.match(json, /^[\x20-\x7e]+$/);
  assert.equal(JSON.parse(json).restoreTest, null);
  fs.rmSync(b.dossier, { recursive: true, force: true });
});

test('copie quotidienne (4.3) : serveur qui refuse toujours — deux essais, raison écrite dans copie.log (pas seulement à la console)', async () => {
  const b = bancPareFeu({ refuserCopieFaite: true });
  const r = await copieQuotidienne(b.ctx);
  assert.equal(r.note, false);
  assert.equal(b.appels.filter((a) => a.mode === 'copie-faite').length, 2);
  assert.match(b.journalCopie(), /repère non noté sur le serveur \(ssh: connect to host 203\.0\.113\.10 port 22: Connection refused\)\n$/);
  assert.ok(b.journal.some((l) => /ATTENTION Copie faite, mais le serveur n’a pas pu la noter : ssh: connect/.test(l)));
  fs.rmSync(b.dossier, { recursive: true, force: true });
});

test('cadencerSsh (4.3) : au plus SSH_RAFALE départs par fenêtre de 30 s, attente sinon ; idempotent ; vrai client cadencé', async () => {
  let t = 0;
  const departs = [];
  const brut = { lancer: async () => { departs.push(t); t += 100; return { code: 0, stdout: '', stderr: '' }; } };
  const horloge = { maintenant: () => t, attendre: async (ms) => { t += ms; } };
  const s = cadencerSsh(brut, horloge);
  assert.equal(cadencerSsh(s, horloge), s, 'déjà cadencé : le même');
  for (let i = 0; i < 10; i++) await s.lancer('x');
  assert.equal(departs.length, 10);
  for (const d of departs) assert.ok(departs.filter((e) => e >= d && e - d < SSH_FENETRE_MS).length <= SSH_RAFALE, departs.join(','));
  assert.ok(departs[SSH_RAFALE] - departs[0] >= SSH_FENETRE_MS, 'la 5e attend que la 1re sorte de la fenêtre');
  // le client SSH d'un contexte réel est cadencé ; un client fourni (tests) ne l'est pas d'office
  const conf = lireConfig(JSON.stringify({ hote: '203.0.113.10', utilisateur: 'claude', cle: '~/.ssh/claude_admin', domaine: 'grimoire.exemple.fr' }));
  assert.equal(creerContexte(conf, { ovh: null }).ssh[SSH_CADENCE], true);
  assert.equal(creerContexte(conf, { ovh: null, ssh: brut }).ssh, brut);
});

test('repereServeur (4.3) : test de restauration réduit à ce que garde le serveur, JSON en ASCII seul et court', () => {
  const erreur = `Le Grimoire ne démarre pas sur la copie : l’erreur « ${'é'.repeat(20)} » 'citée' "entre guillemets" \\ ${'x'.repeat(5000)}`;
  const repere = {
    date: '2026-12-12T12:30:00.000Z', archive: 'grimoire-20261212-033002.tar.gz', bytes: 1234, sha256: 'a'.repeat(64), dest: 'ordinateur',
    restoreTest: { date: '2026-12-12T12:31:00.000Z', ok: false, archive: 'grimoire-20261212-033002.tar.gz', version: '3.2.1', counts: { users: 3, pirate: 9 }, migrations: 31, uploads: 4, secret: true, env: true, app: null, error: erreur, dureeMs: 61234 },
  };
  assert.ok(JSON.stringify(repere).length > 4000, 'le repère complet dépassait la limite de serveur-distant.sh');
  const json = repereServeur(repere);
  assert.match(json, /^[\x20-\x7e]+$/, 'ASCII seul');
  assert.ok(!json.includes("'"), 'aucune apostrophe droite (rien à échapper pour bash)');
  assert.ok(json.length < 4000, String(json.length));
  const m = JSON.parse(json);
  assert.equal(m.restoreTest.error, erreur.slice(0, 300));
  assert.deepEqual(m.restoreTest.counts, { users: 3 });
  assert.equal(m.restoreTest.secret, undefined);
  // le serveur en tire le même repère que du repère complet
  assert.deepEqual(cleanOffsite(m), cleanOffsite(repere));
  assert.equal(JSON.parse(repereServeur({ ...repere, restoreTest: null })).restoreTest, null);
});

// ---------------------------------------------------------------- repère sur le serveur, bilan de santé, alertes
test('repère de copie : nettoyé (pas de chemin, pas de texte arbitraire), test précédent gardé', () => {
  const m = cleanOffsite({ date: '2026-12-06T12:30:00Z', archive: '/x/y/grimoire-1.tar.gz', bytes: '12', sha256: 'zz', dest: 'ordinateur', autre: 'ignoré', restoreTest: { date: '2026-12-06T12:31:00Z', ok: true, counts: { users: 3, pirate: 1 }, error: 'ignoré si ok' } });
  assert.equal(m.archive, 'grimoire-1.tar.gz');
  assert.equal(m.bytes, 12);
  assert.equal(m.sha256, null);
  assert.equal(m.autre, undefined);
  assert.deepEqual(m.restoreTest.counts, { users: 3 });
  assert.equal(m.restoreTest.error, null);
  const suite = cleanOffsite({ date: '2026-12-07T12:30:00Z' }, m);
  assert.equal(suite.restoreTest.date, '2026-12-06T12:31:00Z');
  assert.throws(() => cleanOffsite({}), /date/);
});

test('backup.mjs --mark-offsite : écrit le repère dans DATA_DIR/backups (compte de l’appli)', () => {
  const data = tmp('grimoire-mark-');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'backup.mjs'), '--mark-offsite', JSON.stringify({ date: '2026-12-06T12:30:00Z', archive: 'grimoire-x.tar.gz', restoreTest: { date: '2026-12-06T12:31:00Z', ok: true } })], { env: { ...process.env, DATA_DIR: data, LOG_LEVEL: 'silent' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const m = readOffsite({ backupsDir: path.join(data, 'backups') });
  assert.equal(m.archive, 'grimoire-x.tar.gz');
  assert.equal(m.restoreTest.ok, true);
  const bad = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'backup.mjs'), '--mark-offsite', 'pas du json'], { env: { ...process.env, DATA_DIR: data }, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  fs.rmSync(data, { recursive: true, force: true });
});

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });
const check = (id, lang = 'fr') => healthReport(srv.ctx, { lang }).checks.find((c) => c.id === id);

test('bilan de santé : copie hors serveur et test de restauration ; alerte quand la copie n’arrive plus', async () => {
  const cfg = srv.ctx.config;
  fs.rmSync(path.join(cfg.backupsDir, 'offsite-copy.json'), { force: true });
  assert.equal(check('offsite'), undefined, 'pas encore mise en place : pas de point surveillé');
  assert.equal(check('offsite-none').level, 'warn');
  assert.ok(check('offsite-none').fix.includes('serveur.mjs copie --installer'));
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  writeOffsite(cfg, { date: h(2), archive: 'grimoire-20261206-033002.tar.gz', restoreTest: { date: h(2), ok: true, version: '2.2.1', counts: { users: 5 } } });
  assert.equal(check('offsite').level, 'ok');
  assert.match(check('offsite').text, /ordinateur/);
  assert.equal(check('restore-test').level, 'ok');
  assert.match(check('restore-test').text, /v2\.2\.1, users 5/);
  assert.equal(check('offsite-none'), undefined);
  assert.match(check('offsite', 'en').text, /^Off-site copy/);
  // copie en retard : alerte aux administrateurs
  writeOffsite(cfg, { date: h(80) });
  assert.equal(check('offsite').level, 'warn');
  assert.equal(check('restore-test').level, 'ok', 'le test précédent est gardé');
  const r = runAlerts(srv.ctx);
  assert.ok(r.sent.some((s) => s.check === 'offsite' && s.action === 'raised'));
  const n = ((await P.gm.get('/api/notifications?limit=50')).body.items || []).find((x) => x.kind === 'admin_alert' && x.payload.check === 'offsite');
  assert.match(n.payload.label, /Copie des sauvegardes hors serveur/);
  // test de restauration en échec : à corriger ; trop ancien : à regarder
  writeOffsite(cfg, { date: h(1), restoreTest: { date: h(1), ok: false, error: 'Base abîmée' } });
  assert.equal(check('restore-test').level, 'error');
  assert.match(check('restore-test').text, /Base abîmée/);
  writeOffsite(cfg, { date: h(1), restoreTest: { date: h(24 * 50), ok: true } });
  assert.equal(check('restore-test').level, 'warn');
  // écran Sauvegardes : la copie et le test sont montrés
  const ov = await P.gm.get('/api/admin/backups');
  assert.equal(ov.body.offsite.restoreTest.ok, true);
  fs.rmSync(path.join(cfg.backupsDir, 'offsite-copy.json'), { force: true });
  runAlerts(srv.ctx);
});

// ---------------------------------------------------------------- partie serveur (bash) : copie-faite
const BASH = process.env.GRIMOIRE_TEST_BASH || (process.platform === 'win32' ? null : 'bash');
test('serveur-distant.sh copie-faite : repère écrit par le compte de l’appli, entrée contrôlée', { skip: !BASH && 'bash indisponible', timeout: 30_000 }, () => {
  const t = tmp('grimoire-distant-copie-');
  const R = path.join(t, 'racine');
  const bin = path.join(t, 'bin');
  for (const d of [path.join(R, 'deploy'), bin]) fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'deploy', 'lib.sh'), path.join(R, 'deploy', 'lib.sh'));
  fs.writeFileSync(path.join(R, 'deploy', '.env'), `DATA_DIR=${t}/donnees\nBASE_URL=https://grimoire.exemple.fr\n`);
  const sortie = path.join(t, 'node-args');
  // faux runuser (exécute la commande) et faux node (note ses arguments et DATA_DIR)
  fs.writeFileSync(path.join(bin, 'runuser'), '#!/bin/bash\nwhile [[ $1 != -- ]]; do shift; done\nshift\nexec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'node'), `#!/bin/bash\n{ echo "DATA_DIR=$DATA_DIR"; printf '%s\\n' "$@"; } > ${JSON.stringify(sortie)}\n`, { mode: 0o755 });
  const script = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
  const run = (args) => spawnSync(BASH, ['-s', '--', ...args], { input: script, encoding: 'utf8', env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_MODE: 'native' } });
  const json = JSON.stringify({ date: '2026-12-06T12:30:00Z', archive: 'grimoire-x.tar.gz' });
  const ok = run(['copie-faite', R, json]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /@@COPIE ok/);
  const args = fs.readFileSync(sortie, 'utf8').split('\n');
  assert.equal(args[0], `DATA_DIR=${t}/donnees`);
  assert.ok(args.includes('--mark-offsite') && args.includes(json), args.join(' | '));
  assert.ok(args.some((a) => a.endsWith('/scripts/backup.mjs')));
  assert.equal(run(['copie-faite', R, 'rm -rf /']).status, 2, 'seul un objet JSON est accepté');
  // 4.3 : test de restauration en échec au long message accentué : le repère complet dépassait la limite (refusé),
  // le repère envoyé par repereServeur passe et arrive intact (accents rendus par JSON.parse)
  const repere = { date: '2026-12-12T12:30:00Z', archive: 'grimoire-y.tar.gz', restoreTest: { date: '2026-12-12T12:31:00Z', ok: false, error: `Base abîmée : l’index « personnages » ${'é'.repeat(4000)}` } };
  const trop = run(['copie-faite', R, JSON.stringify(repere)]);
  assert.equal(trop.status, 2);
  assert.match(trop.stderr, /Repère de copie invalide/);
  const court = repereServeur(repere);
  const passe = run(['copie-faite', R, court]);
  assert.equal(passe.status, 0, passe.stderr);
  assert.match(passe.stdout, /@@COPIE ok/);
  const recu = fs.readFileSync(sortie, 'utf8').split('\n');
  assert.ok(recu.includes(court));
  assert.match(JSON.parse(court).restoreTest.error, /^Base abîmée : l’index « personnages » é+$/);
  fs.rmSync(t, { recursive: true, force: true });
});
