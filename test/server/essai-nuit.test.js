// SV6 (3.2) : deploy/essai-nuit.sh joué sur un faux hôte (faux docker qui lance le vrai scripts/pseudonymiser.mjs) :
// coupé par défaut, refusé sans essai pseudonymisé, rafraîchit les données de l'essai avec une copie pseudonymisée de la
// dernière sauvegarde (jamais le secret de la production), garde les anciennes données en cas d'échec, s'éteint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = process.platform === 'win32' ? 'bash et faux outils POSIX' : (typeof process.getuid === 'function' && process.getuid() !== 0 ? 'need_root : à lancer en root (conteneur)' : false);
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function baseAvecNom(fichier, nom) {
  const db = new Database(fichier);
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, email TEXT, pass_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0)');
  db.prepare("INSERT INTO users VALUES ('u1', ?, ?, ?, 'scrypt$x', 1)").run(nom.toLowerCase(), `${nom} Brisefer`, `${nom.toLowerCase()}@courriel-test.invalid`);
  db.close();
}

test('essai-nuit.sh : coupé par défaut, copie pseudonymisée chaque nuit, secret de la production jamais copié, échec sans dégât', { skip: SKIP, timeout: 60_000 }, () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-essai-nuit-'));
  try {
    const R = path.join(t, 'racine'), E = path.join(t, 'essai'), B = path.join(t, 'sauvegardes'), bin = path.join(t, 'bin');
    const cron = path.join(t, 'cron'), locks = path.join(t, 'locks'), trace = path.join(t, 'trace'), K = path.join(t, 'cle');
    for (const d of [path.join(R, 'deploy'), path.join(B, 'quotidienne'), bin, cron, locks]) fs.mkdirSync(d, { recursive: true });
    for (const f of ['lib.sh', 'essai-nuit.sh']) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(R, 'deploy', f));
    fs.writeFileSync(path.join(R, 'deploy', '.env'), `DOMAIN=grimoire.exemple.fr\nBACKUP_DIR=${B}\nAPP_UID=0\nAPP_GID=0\n`);
    fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/bash
echo "docker $*" >>${shq(trace)}
if [[ $1 == run ]]; then
  data='' cle=''
  while (($#)); do
    case $1 in -v) case $2 in *:/data) data=\${2%:/data} ;; *:/cle:ro) cle=\${2%:/cle:ro} ;; esac; shift 2 ;; *) shift ;; esac
  done
  exec node ${shq(path.join(ROOT, 'scripts', 'pseudonymiser.mjs'))} --base "$data/grimoire.db" --cle "$cle" --fichiers "$data/uploads"
fi
[[ $1 == inspect ]] && echo healthy
exit 0
`, { mode: 0o755 });
    const env = { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_ESSAI_DIR: E, GRIMOIRE_PSEUDO_CLE: K, GRIMOIRE_LOCK_DIR: locks, GRIMOIRE_CRON_DIR: cron, GRIMOIRE_ESSAI_ATTENTE: '2' };
    const jouer = (...args) => { fs.writeFileSync(trace, ''); return spawnSync('bash', [path.join(R, 'deploy', 'essai-nuit.sh'), ...args], { encoding: 'utf8', env, timeout: 30_000 }); };
    const tache = path.join(cron, 'grimoire-essai-nuit');

    // coupé par défaut ; pas d'essai pseudonymisé : refus d'allumer, rien d'écrit
    let r = jouer('--verifier');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^allume=0$/m);
    assert.match(r.stdout, /^essai_pseudo=0$/m);
    r = jouer('--appliquer');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /essai pseudonymisé/);
    assert.equal(fs.existsSync(tache), false);

    // un essai pseudonymisé en place (serveur.mjs essai --pseudonymiser)
    fs.mkdirSync(path.join(E, 'data'), { recursive: true });
    fs.writeFileSync(path.join(E, 'essai.env'), 'GRIMOIRE_ESSAI_COPIE=2026-12-01T03:30:00Z\nGRIMOIRE_ESSAI_VERSION=3.2.0\nGRIMOIRE_ESSAI_SAUVEGARDE=ancienne.tar.gz\nGRIMOIRE_ESSAI_PSEUDO=1\n');
    fs.writeFileSync(path.join(E, 'docker-compose.yml'), 'services: {}\n');
    fs.writeFileSync(path.join(E, 'data', 'grimoire.db'), 'ANCIENNES DONNEES');
    fs.writeFileSync(path.join(E, 'data', 'secret'), 'secret-de-l-essai');
    fs.writeFileSync(K, `${crypto.randomBytes(32).toString('base64')}\n`, { mode: 0o600 });
    r = jouer('--appliquer');
    assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(tache, 'utf8'), /^45 4 \* \* \* root .*\/deploy\/essai-nuit\.sh --passage --quiet >> \/var\/log\/grimoire-essai-nuit\.log 2>&1$/m);
    assert.match(jouer('--verifier').stdout, /^allume=1$/m);

    // la sauvegarde de la nuit : vraie base avec un nom, et le secret de la production
    const s = path.join(t, 's');
    fs.mkdirSync(s);
    baseAvecNom(path.join(s, 'grimoire.db'), 'Gwendoline');
    fs.writeFileSync(path.join(s, 'secret'), 'secret-de-la-production');
    const sauvegarde = path.join(B, 'quotidienne', 'grimoire-20261209-033000.tar.gz');
    assert.equal(spawnSync('tar', ['-czf', sauvegarde, '-C', s, 'grimoire.db', 'secret']).status, 0);
    fs.utimesSync(sauvegarde, new Date('2026-12-09T03:30:00Z'), new Date('2026-12-09T03:30:00Z'));

    r = jouer('--passage');
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const copie = fs.readFileSync(path.join(E, 'data', 'grimoire.db')).toString('latin1').toLowerCase();
    assert.ok(copie.startsWith('sqlite format 3'));
    for (const o of ['gwendoline', 'brisefer', 'courriel-test']) assert.ok(!copie.includes(o), o);
    assert.equal(fs.readFileSync(path.join(E, 'data', 'secret'), 'utf8'), 'secret-de-l-essai', 'le secret de la production n’est jamais copié');
    assert.equal(fs.existsSync(path.join(E, 'data.ancien')), false);
    const essaiEnv = fs.readFileSync(path.join(E, 'essai.env'), 'utf8');
    assert.match(essaiEnv, /^GRIMOIRE_ESSAI_COPIE=2026-12-09T03:30:00Z$/m);
    assert.match(essaiEnv, /^GRIMOIRE_ESSAI_SAUVEGARDE=grimoire-20261209-033000\.tar\.gz$/m);
    assert.match(fs.readFileSync(path.join(E, 'nuit.etat'), 'utf8'), /^resultat=ok$/m);
    const appels = fs.readFileSync(trace, 'utf8').trim().split('\n');
    const iRun = appels.findIndex((l) => l.startsWith('docker run --rm --network none'));
    const iStop = appels.findIndex((l) => l.endsWith(' stop'));
    const iUp = appels.findIndex((l) => l.endsWith('up -d --force-recreate'));
    assert.ok(iRun >= 0 && iStop > iRun && iUp > iStop, `pseudonymiser, puis arrêter, échanger, redémarrer :\n${appels.join('\n')}`);
    assert.ok(appels[iRun].includes('--fichiers /data/uploads'), 'fichiers privés retirés de la copie');
    const avant = fs.readFileSync(path.join(E, 'data', 'grimoire.db'));

    // une sauvegarde illisible : l'essai garde ses données, le passage est noté en échec
    fs.writeFileSync(path.join(s, 'grimoire.db'), 'PAS UNE BASE SQLITE');
    assert.equal(spawnSync('tar', ['-czf', sauvegarde, '-C', s, 'grimoire.db']).status, 0);
    r = jouer('--passage');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /garde ses données/);
    assert.deepEqual(fs.readFileSync(path.join(E, 'data', 'grimoire.db')), avant);
    assert.match(fs.readFileSync(path.join(E, 'nuit.etat'), 'utf8'), /^resultat=echec$/m);
    assert.ok(!fs.readFileSync(trace, 'utf8').includes(' stop'), 'essai jamais arrêté pour rien');

    // essai fait sans --pseudonymiser : jamais de vraies données la nuit
    fs.writeFileSync(path.join(E, 'essai.env'), 'GRIMOIRE_ESSAI_COPIE=2026-12-01T03:30:00Z\nGRIMOIRE_ESSAI_PSEUDO=0\n');
    r = jouer('--passage');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /pas été fait pseudonymisé/);

    r = jouer('--retirer');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.existsSync(tache), false);
    assert.ok(fs.existsSync(path.join(E, 'data', 'grimoire.db')), 'l’essai et ses données restent');
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
