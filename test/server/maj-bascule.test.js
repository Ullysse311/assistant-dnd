// SV1 (2.13) : deploy/update.sh — bascule sans coupure, fenêtre de retour, fin, retour, et repli automatique sur la
// méthode habituelle à chaque échec possible. Joué avec un faux Docker / Caddy / curl (test/server/faux-docker.js) qui
// compte les « coupures » (Caddy envoie vers un conteneur absent, arrêté ou malade) après chaque commande.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installerFauxDocker, lireFauxDocker, changerFauxDocker } from './faux-docker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASH = process.env.GRIMOIRE_TEST_BASH || (process.platform === 'win32' ? null : 'bash');
const TAR = spawnSync('tar', ['--version']).status === 0;
const SKIP = (!BASH || !TAR) && 'bash ou tar indisponible';
const DEPLOY = ['update.sh', 'lib.sh', 'admin.sh', 'restore.sh', 'docker-compose.yml', 'Caddyfile'];

/** État d’un processus d’après /proc (Linux) : vivant sauf absent ou zombie. @param {string} pid */
function vivant(pid) {
  try { return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; }
}
/** Processus vivants du groupe `pid` (chef de groupe après setsid). @param {string} pid */
function groupe(pid) {
  const r = spawnSync('ps', ['-o', 'pid=,stat=', '-g', pid], { encoding: 'utf8' });
  return (r.stdout || '').split('\n').map((l) => l.trim().split(/\s+/)).filter((c) => c[0] && !c[1]?.startsWith('Z')).map((c) => c[0]);
}

/** Un serveur factice : /opt/grimoire (racine), deploy/.env, faux outils, archive de la nouvelle version. */
function serveur(o = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-bascule-'));
  const R = path.join(t, 'opt', 'grimoire');
  fs.mkdirSync(path.join(R, 'deploy', 'data'), { recursive: true });
  for (const f of DEPLOY) fs.copyFileSync(path.join(o.deployInitial || path.join(ROOT, 'deploy'), f), path.join(R, 'deploy', f));
  fs.writeFileSync(path.join(R, 'deploy', 'backup.sh'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(R, 'package.json'), `{ "version": "${o.docker?.versionAncienne ?? '2.13.0'}" }\n`);
  fs.writeFileSync(path.join(R, 'deploy', '.env'), ['DOMAIN=jeu.exemple.org', 'BASE_URL=https://jeu.exemple.org', 'ACME_EMAIL=mj@exemple.fr', ...(o.env || [])].join('\n') + '\n');
  // archive de la nouvelle version : même dossier deploy/ (celui de ce dépôt)
  const nouvelle = o.docker?.versionNouvelle ?? '2.14.0';
  const src = path.join(t, 'src', 'grimoire-v2.14.0');
  fs.mkdirSync(path.join(src, 'deploy'), { recursive: true });
  for (const f of [...DEPLOY, 'backup.sh']) fs.copyFileSync(path.join(f === 'backup.sh' ? path.join(R, 'deploy') : path.join(ROOT, 'deploy'), f), path.join(src, 'deploy', f));
  fs.writeFileSync(path.join(src, 'package.json'), `{ "version": "${nouvelle}" }\n`);
  if (o.caddyfileNouveau) fs.appendFileSync(path.join(src, 'deploy', 'Caddyfile'), o.caddyfileNouveau);
  if (o.archiveDeploy) o.archiveDeploy(path.join(src, 'deploy'));
  const archive = path.join(t, 'grimoire-v2.14.0.tar.gz');
  assert.equal(spawnSync('tar', ['-czf', archive, '-C', path.join(t, 'src'), 'grimoire-v2.14.0']).status, 0);
  const bin = path.join(t, 'bin');
  const etat = path.join(t, 'faux-docker.json');
  installerFauxDocker(bin, etat, { caddyfile: path.join(R, 'deploy', 'Caddyfile'), ...o.docker });
  const env = {
    ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), FAUX_ETAT: etat, GRIMOIRE_MODE: 'docker',
    GRIMOIRE_BASCULE_DIR: path.join(t, 'bascule'), BASCULE_DRAIN: '0', GRIMOIRE_LOCK_DIR: path.join(t, 'verrous'), ...(o.envProcess || {}),
  };
  const jouer = (...args) => {
    const r = spawnSync(BASH, [path.join(R, 'deploy', 'update.sh'), ...args], { encoding: 'utf8', env, timeout: 60_000 });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}`, e: lireFauxDocker(etat) };
  };
  const maj = () => jouer('--archive', archive, '--yes', '--no-backup');
  const systemd = () => (fs.existsSync(`${etat}.systemd`) ? fs.readFileSync(`${etat}.systemd`, 'utf8') : '');
  const etatBascule = () => { try { return fs.readFileSync(path.join(t, 'bascule', 'etat'), 'utf8'); } catch { return ''; } };
  return { t, R, etat, env, jouer, maj, systemd, etatBascule, fin: () => fs.rmSync(t, { recursive: true, force: true }) };
}
const version = (e, svc) => e.conteneurs[svc] && e.infos[e.conteneurs[svc].image].version;

test('bascule réussie : nouvelle version à côté, Caddy bascule, ancienne en retrait pour un retour, aucune coupure ; puis fin sans coupure',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur();
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.deepEqual(r.e.coupures, [], r.out);
      assert.deepEqual(r.e.sansService, [], 'à aucun moment Caddy n’envoie vers une version absente ou malade');
      assert.equal(r.e.caddy.amont, 'relais');
      assert.equal(version(r.e, 'relais'), '2.14.0');
      assert.equal(version(r.e, 'app'), '2.13.0', 'l’ancienne version tourne toujours');
      assert.deepEqual(r.e.conteneurs.app.signaux, ['USR2'], 'ancienne version en retrait');
      assert.equal(r.e.caddyRedemarrages, 0, 'Caddy jamais redémarré');
      assert.match(r.out, /Retour instantané possible pendant 10 min : sudo .*update\.sh --retour/);
      assert.match(s.systemd(), /systemd-run .*--unit=grimoire-bascule-\d+ --on-active=10min .*terminer\.sh/);
      assert.match(s.etatBascule(), /^phase=fenetre$/m);
      assert.match(s.etatBascule(), /^version_nouvelle=2\.14\.0$/m);
      assert.match(fs.readFileSync(path.join(s.t, 'bascule', 'terminer.sh'), 'utf8'), /update\.sh --terminer --yes >>.*journal\.log/);
      // l'ordre : relais sain, Caddy vérifié, puis retrait de l'ancienne
      const j = r.e.journal;
      const i = (motif) => j.findIndex((l) => l.includes(motif));
      assert.ok(i('création relais 2.14.0') < i('caddy → relais') && i('caddy → relais') < i('signal USR2 → app'), j.join('\n'));
      assert.match(r.out, /Bilan de santé : rien à signaler \(relais, 2\.14\.0\)/, 'admin.sh parle à la version en service');

      const etat = s.jouer('--etat');
      assert.equal(etat.status, 0);
      assert.match(etat.out, /phase fenetre, Caddy → relais/);
      assert.match(etat.out, /encore (9|10) min/);

      // la minuterie lance terminer.sh comme systemd le fait : sans l'environnement d'update.sh
      const { GRIMOIRE_BASCULE_DIR: _d, GRIMOIRE_MODE: _m, ...reduit } = s.env;
      const x = spawnSync(BASH, [path.join(s.t, 'bascule', 'terminer.sh')], { encoding: 'utf8', env: reduit, timeout: 60_000 });
      const f = { status: x.status, out: fs.readFileSync(path.join(s.t, 'bascule', 'journal.log'), 'utf8'), e: lireFauxDocker(s.etat) };
      assert.equal(f.status, 0, f.out);
      assert.deepEqual(f.e.coupures, [], f.out);
      assert.deepEqual(f.e.sansService, []);
      assert.equal(f.e.caddy.amont, 'app');
      assert.equal(version(f.e, 'app'), '2.14.0', 'la nouvelle version a repris le service app');
      assert.equal(f.e.conteneurs.relais, undefined, 'relais arrêté et retiré');
      assert.equal(s.etatBascule(), '', 'état effacé');
      assert.match(s.systemd(), /systemctl stop grimoire-bascule-\d+\.timer/, 'minuterie annulée');
      const k = f.e.journal;
      const ki = (motif) => k.findIndex((l) => l.includes(motif));
      assert.ok(ki('création app 2.14.0') < ki('caddy → app') && ki('caddy → app') < ki('signal USR2 → relais') && ki('signal USR2 → relais') < ki('retrait relais'), k.join('\n'));
      assert.match(f.out, /Fenêtre de retour fermée : Grimoire de la Guilde 2\.14\.0 en service/);
      assert.equal(f.e.caddyRedemarrages, 0, 'Caddyfile inchangé : Caddy jamais redémarré');
      // de nouveau : rien à faire
      assert.match(s.jouer('--terminer').out, /Aucune bascule en cours/);
    } finally { s.fin(); }
  });

test('retour instantané pendant la fenêtre : Caddy revient à l’ancienne (reprise), le relais s’arrête, « latest » = l’ancienne image',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur();
    try {
      assert.equal(s.maj().status, 0);
      const r = s.jouer('--retour');
      assert.equal(r.status, 0, r.out);
      assert.deepEqual(r.e.coupures, [], r.out);
      assert.deepEqual(r.e.sansService, []);
      assert.equal(r.e.caddy.amont, 'app');
      assert.equal(version(r.e, 'app'), '2.13.0');
      assert.deepEqual(r.e.conteneurs.app.signaux, ['USR2', 'HUP'], 'ancienne version reprise (minuteries)');
      assert.equal(r.e.conteneurs.relais, undefined);
      assert.equal(r.e.images['grimoire-app:latest'], r.e.conteneurs.app.image, 'un redémarrage garde l’ancienne version');
      assert.match(r.out, /Retour fait : Grimoire de la Guilde 2\.13\.0 de nouveau en service/);
      assert.equal(s.etatBascule(), '');
      // plus de fenêtre : un second retour est refusé, sans rien toucher
      const deux = s.jouer('--retour');
      assert.equal(deux.status, 1);
      assert.match(deux.out, /Aucune fenêtre de retour ouverte/);
    } finally { s.fin(); }
  });

test('fenêtre à 0 minute, ou ancienne version qui ne sait pas se retirer : la nouvelle reprend app tout de suite, sans coupure',
  { skip: SKIP, timeout: 120_000 }, () => {
    for (const o of [{ env: ['UPDATE_RETURN_MINUTES=0'] }, { docker: { versionAncienne: '2.12.0', retraitAncienne: false } }]) {
      const s = serveur(o);
      try {
        const r = s.maj();
        assert.equal(r.status, 0, r.out);
        assert.deepEqual(r.e.coupures, [], r.out);
        assert.deepEqual(r.e.sansService, []);
        assert.equal(r.e.caddy.amont, 'app');
        assert.equal(version(r.e, 'app'), '2.14.0');
        assert.equal(r.e.conteneurs.relais, undefined);
        assert.equal(s.etatBascule(), '');
        assert.doesNotMatch(r.out, /Retour instantané possible/);
        assert.equal(s.systemd().includes('--on-active'), false, 'aucune minuterie');
      } finally { s.fin(); }
    }
  });

test('repli automatique : chaque échec de la bascule ramène la situation d’avant, puis la méthode habituelle (et son retour arrière)',
  { skip: SKIP, timeout: 300_000 }, () => {
    const cas = [
      // nouvelle version malade : relais jamais servi ; la méthode habituelle échoue aussi et revient à l'image précédente
      { nom: 'nouvelle malade', o: { docker: { scenario: { nouvelleMalade: true } }, envProcess: { HEALTH_TIMEOUT: '3' } }, code: 1, version: '2.13.0', motif: /La nouvelle version ne répond pas.*\n[\s\S]*Retour à l'image précédente/ },
      { nom: 'Caddy refuse la configuration', o: { docker: { scenario: { caddyReloadEchoue: true } } }, code: 0, version: '2.14.0', motif: /Caddy a refusé la nouvelle configuration/ },
      { nom: 'configuration active inchangée', o: { docker: { scenario: { caddyConfigFigee: true } } }, code: 0, version: '2.14.0', motif: /n'envoie pas au relais/ },
      { nom: 'Caddy ne joint pas le relais', o: { docker: { scenario: { reseauCoupe: true } } }, code: 0, version: '2.14.0', motif: /ne joint pas le relais/ },
      { nom: 'accès HTTPS local figé', o: { docker: { scenario: { sondeFigee: true } } }, code: 0, version: '2.14.0', motif: /l'accès HTTPS local ne sert pas la nouvelle version/ },
    ];
    for (const c of cas) {
      const s = serveur(c.o);
      try {
        const r = s.maj();
        assert.equal(r.status, c.code, `${c.nom}\n${r.out}`);
        assert.match(r.out, c.motif, c.nom);
        assert.match(r.out, /Bascule sans coupure impossible \(.+\) : retour à la situation d'avant, puis méthode habituelle/, c.nom);
        assert.equal(r.e.conteneurs.relais, undefined, `${c.nom} : relais retiré`);
        assert.equal(r.e.caddy.amont, 'app', `${c.nom} : Caddy sur app`);
        assert.equal(version(r.e, 'app'), c.version, c.nom);
        assert.equal(r.e.conteneurs.app.health, 'healthy', `${c.nom} : une version répond à la fin`);
        assert.equal(r.e.conteneurs.app.signaux.includes('USR2'), false, `${c.nom} : jamais mise en retrait`);
        assert.equal(s.etatBascule(), '', `${c.nom} : état effacé`);
        assert.match(r.out, /Redémarrage…/, `${c.nom} : méthode habituelle`);
      } finally { s.fin(); }
    }
  });

test('méthode habituelle choisie d’emblée : UPDATE_MODE=classique, --classique, mémoire insuffisante, Caddy d’avant, compose sans relais',
  { skip: SKIP, timeout: 300_000 }, () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-meminfo-'));
    const meminfo = path.join(t, 'meminfo');
    fs.writeFileSync(meminfo, 'MemTotal: 1000000 kB\nMemAvailable: 150000 kB\n');
    const cas = [
      { nom: 'UPDATE_MODE', o: { env: ['UPDATE_MODE=classique'] }, motif: /UPDATE_MODE=classique/ },
      { nom: '--classique', o: {}, args: ['--classique'], motif: /option --classique/ },
      { nom: 'mémoire', o: { envProcess: { GRIMOIRE_MEMINFO: meminfo } }, motif: /mémoire disponible insuffisante .*146 Mo/ },
      { nom: 'Caddyfile', o: { docker: { scenario: { caddyfileAncien: true } } }, motif: /Caddyfile ne lit pas UPSTREAM_HOST/ },
      { nom: 'compose', o: { docker: { composeRelais: false } }, motif: /sans service relais/ },
    ];
    try {
      for (const c of cas) {
        const s = serveur(c.o);
        try {
          const r = s.jouer('--archive', path.join(s.t, 'grimoire-v2.14.0.tar.gz'), '--yes', '--no-backup', ...(c.args || []));
          assert.equal(r.status, 0, `${c.nom}\n${r.out}`);
          assert.match(r.out, c.motif, c.nom);
          assert.match(r.out, /Mise à jour par redémarrage/, c.nom);
          assert.equal(r.e.journal.some((l) => l.includes('création relais')), false, `${c.nom} : aucun relais`);
          assert.equal(version(r.e, 'app'), '2.14.0', c.nom);
          assert.ok(r.e.coupures.length >= 1, `${c.nom} : le redémarrage coupe (comme avant)`);
        } finally { s.fin(); }
      }
    } finally { fs.rmSync(t, { recursive: true, force: true }); }
  });

test('fenêtre encore ouverte à la mise à jour suivante, ou relais disparu (serveur redémarré) : la bascule est d’abord terminée, sans coupure',
  { skip: SKIP, timeout: 180_000 }, () => {
    const s = serveur();
    try {
      assert.equal(s.maj().status, 0);
      // mise à jour suivante pendant la fenêtre : fin de la précédente, puis nouvelle bascule
      changerFauxDocker(s.etat, (e) => { e.versionNouvelle = '2.15.0'; });
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /Une fenêtre de retour est encore ouverte : elle est fermée d'abord/);
      assert.deepEqual(r.e.coupures, [], r.out);
      assert.deepEqual(r.e.sansService, []);
      assert.equal(version(r.e, 'app'), '2.14.0', 'la 2.14 a repris app, et se retire à son tour');
      assert.equal(version(r.e, 'relais'), '2.15.0');
      assert.equal(r.e.caddy.amont, 'relais');
      assert.match(s.etatBascule(), /^version_ancienne=2\.14\.0$/m);
      // serveur redémarré pendant la fenêtre : le relais (restart: "no") a disparu, l'ancienne repart neuve dans app et
      // Caddy revient à son amont par défaut ; la fin programmée refait une bascule complète vers la 2.15
      changerFauxDocker(s.etat, (e) => { delete e.conteneurs.relais; e.caddy.amont = 'app'; e.conteneurs.app.retire = false; e.conteneurs.app.signaux = []; });
      const f = s.jouer('--terminer');
      assert.equal(f.status, 0, f.out);
      assert.match(f.out, /Le relais ne tourne plus : nouvelle bascule vers 2\.15\.0/);
      assert.deepEqual(f.e.coupures, [], f.out);
      assert.deepEqual(f.e.sansService, []);
      assert.equal(version(f.e, 'app'), '2.15.0');
      assert.equal(f.e.caddy.amont, 'app');
      assert.equal(f.e.conteneurs.relais, undefined);
      assert.equal(s.etatBascule(), '');
    } finally { s.fin(); }
  });

test('restore.sh pendant une fenêtre : la bascule est interrompue (Caddy sur app, relais arrêté) avant l’arrêt de l’application',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur();
    try {
      assert.equal(s.maj().status, 0);
      const lib = path.join(s.R, 'deploy', 'lib.sh');
      const r = spawnSync(BASH, ['-c', `set -euo pipefail; . ${JSON.stringify(lib)}; MODE=docker; bascule_interrompre; echo "amont=$(caddy_amont)"`], { encoding: 'utf8', env: s.env });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /Bascule en cours interrompue/);
      const e = lireFauxDocker(s.etat);
      assert.equal(e.caddy.amont, 'app');
      assert.equal(e.conteneurs.relais, undefined);
      assert.equal(s.etatBascule(), '');
      assert.match(fs.readFileSync(path.join(ROOT, 'deploy', 'restore.sh'), 'utf8'), /\nbascule_interrompre\ninfo "Arrêt de l'application…"\nstop_app\n/);
    } finally { s.fin(); }
  });

test('Caddyfile modifié par la nouvelle version : Caddy redémarre une fois, à la fin de la fenêtre seulement (sur app)',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur({ caddyfileNouveau: '\n# réglage de la nouvelle version\n' });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.equal(r.e.caddyRedemarrages, 0, 'pas pendant la bascule');
      const f = s.jouer('--terminer');
      assert.equal(f.status, 0, f.out);
      assert.match(f.out, /Le Caddyfile a changé : Caddy redémarre/);
      assert.equal(f.e.caddyRedemarrages, 1);
      assert.equal(f.e.caddy.amont, 'app');
      assert.equal(version(f.e, 'app'), '2.14.0');
      assert.deepEqual(f.e.coupures, []);
    } finally { s.fin(); }
  });

// La première mise à jour d'un serveur en 2.12.0 est faite par SON update.sh (bash lit le script déjà ouvert, que rsync
// remplace par un nouveau fichier) : méthode habituelle, redémarrage de Caddy compris (docker-compose.yml a changé).
// La suivante est faite par l'update.sh de la 2.13 : bascule sans coupure.
const V212 = spawnSync('git', ['-C', ROOT, 'cat-file', '-e', 'v2.12.0:deploy/update.sh']).status === 0;
test('première mise à jour depuis un serveur en 2.12.0 (update.sh de la 2.12) : redémarrage habituel ; la suivante bascule sans coupure',
  { skip: SKIP || (!V212 && 'étiquette v2.12.0 absente'), timeout: 180_000 }, () => {
    const v212 = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-v212-'));
    for (const f of DEPLOY) fs.writeFileSync(path.join(v212, f), spawnSync('git', ['-C', ROOT, 'show', `v2.12.0:deploy/${f}`]).stdout, { mode: 0o755 });
    const s = serveur({ deployInitial: v212, docker: { versionAncienne: '2.12.0', retraitAncienne: false, versionNouvelle: '2.13.0' } });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /==> Redémarrage…/);
      assert.doesNotMatch(r.out, /conteneur relais|Bascule de Caddy/, 'l’update.sh de la 2.12 ne connaît pas la bascule');
      assert.equal(version(r.e, 'app'), '2.13.0');
      assert.equal(r.e.conteneurs.relais, undefined, 'profil « bascule » : le relais n’est pas démarré par compose up');
      assert.equal(r.e.caddyRedemarrages, 1, 'docker-compose.yml a changé : Caddy recréé par l’update.sh de la 2.12 (comme à chaque changement)');
      assert.equal(r.e.caddy.amont, 'app');
      assert.ok(r.e.coupures.length >= 1, 'quelques secondes de coupure, comme avant');
      assert.equal(fs.readFileSync(path.join(s.R, 'deploy', 'update.sh'), 'utf8'), fs.readFileSync(path.join(ROOT, 'deploy', 'update.sh'), 'utf8'), 'update.sh de la 2.13 installé');
      // mise à jour suivante (2.13 → 2.14) : faite par l'update.sh de la 2.13, sans coupure
      changerFauxDocker(s.etat, (e) => { e.versionNouvelle = '2.14.0'; e.coupures = []; e.sansService = []; });
      const r2 = s.maj();
      assert.equal(r2.status, 0, r2.out);
      assert.deepEqual(r2.e.coupures, [], r2.out);
      assert.deepEqual(r2.e.sansService, []);
      assert.equal(r2.e.caddy.amont, 'relais');
      assert.equal(version(r2.e, 'relais'), '2.14.0');
      assert.deepEqual(r2.e.conteneurs.app.signaux, ['USR2'], 'la 2.13 sait se mettre en retrait');
      assert.match(r2.out, /Retour instantané possible pendant 10 min/);
    } finally { s.fin(); fs.rmSync(v212, { recursive: true, force: true }); }
  });

test('sans systemd : fin programmée par un processus détaché, qui ne garde pas le verrou d’update.sh (--retour possible aussitôt)',
  { skip: SKIP || (process.platform !== 'linux' && '/proc : Linux seulement'), timeout: 120_000 }, () => {
    const s = serveur({ env: ['UPDATE_RETURN_MINUTES=1'] });
    // systemd-run qui échoue (conteneur sans systemd, comme lors de la répétition réelle)
    fs.writeFileSync(path.join(s.t, 'bin', 'systemd-run'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      const pid = /^minuterie=pid:(\d+)$/m.exec(s.etatBascule())?.[1];
      assert.ok(pid, s.etatBascule());
      assert.equal(vivant(pid), true, 'processus détaché en attente');
      assert.ok(groupe(pid).length >= 1);
      const retour = s.jouer('--retour');
      assert.equal(retour.status, 0, retour.out);
      assert.doesNotMatch(retour.out, /déjà en cours/);
      assert.match(retour.out, /Retour fait/);
      // arrêté (absent, ou zombie en attente d’être ramassé par le processus 1) avec son « sleep » (même groupe)
      assert.equal(vivant(pid), false, 'minuterie annulée par le retour');
      assert.deepEqual(groupe(pid), [], 'plus aucun processus du groupe détaché');
    } finally { s.fin(); }
  });

// ---------------------------------------------------------------- 3.0.1 : API d'administration de Caddy (8 décembre 2026)
// Passage réel : sur le serveur (IPv6), « localhost » mène d'abord à ::1 dans le conteneur de Caddy, où son API
// d'administration n'écoute pas (127.0.0.1 seulement) ; le wget de busybox n'essaie pas l'autre adresse. La bascule se
// faisait (caddy reload, en Go, essaie les deux) mais ne pouvait ni se confirmer ni se défaire : update.sh s'arrêtait en
// phase « bascule », l'ancienne version toujours servie, le relais en marche.
const DEPLOY_300 = (() => {
  const r = spawnSync('git', ['-C', ROOT, 'cat-file', '-e', 'v3.0.0:deploy/lib.sh']);
  return r.status === 0 ? 'v3.0.0' : null;
})();

test('3.0.1 : API d’administration de Caddy joignable seulement par 127.0.0.1 — la bascule se confirme, se lit et se termine sans coupure',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur({ docker: { scenario: { adminLocalhostMuet: true } } });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.deepEqual(r.e.coupures, [], r.out);
      assert.equal(r.e.caddy.amont, 'relais');
      assert.match(r.out, /Caddy sert la nouvelle version/);
      assert.match(s.etatBascule(), /^phase=fenetre$/m);
      assert.match(s.jouer('--etat').out, /phase fenetre, Caddy → relais \(configuration active : relais\)/);
      const f = s.jouer('--terminer');
      assert.equal(f.status, 0, f.out);
      assert.deepEqual(f.e.coupures, [], f.out);
      assert.equal(f.e.caddy.amont, 'app');
      assert.equal(version(f.e, 'app'), '2.14.0');
      assert.equal(s.etatBascule(), '');
    } finally { s.fin(); }
  });

test('3.0.1 : API d’administration de Caddy illisible — méthode habituelle d’emblée (une bascule ne pourrait ni se confirmer ni se défaire)',
  { skip: SKIP, timeout: 120_000 }, () => {
    const s = serveur({ docker: { scenario: { adminMuet: true } } });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /configuration active de Caddy illisible par son API d'administration/);
      assert.match(r.out, /Mise à jour par redémarrage/);
      assert.equal(r.e.journal.some((l) => l.includes('création relais')), false, 'aucun relais');
      assert.equal(version(r.e, 'app'), '2.14.0');
      assert.equal(s.etatBascule(), '');
    } finally { s.fin(); }
  });

test('3.0.1 : bascule restée en phase « bascule » par les scripts de la 3.0.0 (passage du 8 décembre) — refermée d’abord, puis nouvelle bascule sans coupure',
  { skip: (SKIP || (!DEPLOY_300 && 'étiquette v3.0.0 absente du dépôt')), timeout: 180_000 }, () => {
    // scripts installés : ceux de la 3.0.0 (update.sh, lib.sh), le reste de ce dépôt
    const ancien = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-deploy-300-'));
    for (const f of DEPLOY) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(ancien, f));
    for (const f of ['update.sh', 'lib.sh']) {
      fs.writeFileSync(path.join(ancien, f), spawnSync('git', ['-C', ROOT, 'show', `${DEPLOY_300}:deploy/${f}`], { encoding: 'utf8' }).stdout, { mode: 0o755 });
    }
    const s = serveur({ deployInitial: ancien, docker: { scenario: { adminLocalhostMuet: true } } });
    try {
      // 1. la 3.0.0 reproduit le passage réel : arrêt en phase « bascule », ancienne version servie, relais en marche
      const a = s.maj();
      assert.equal(a.status, 1, a.out);
      assert.match(a.out, /n'envoie pas au relais/);
      assert.match(a.out, /Caddy n'a pas pu revenir à l'ancienne version/);
      assert.deepEqual(a.e.coupures, [], a.out);
      assert.equal(a.e.caddy.amont, 'app');
      assert.equal(version(a.e, 'app'), '2.13.0');
      assert.equal(version(a.e, 'relais'), '2.14.0', 'relais laissé en marche');
      assert.match(s.etatBascule(), /^phase=bascule$/m);
      // 2. scripts de la 3.0.1 en place (comme serveur-distant.sh le fait avant update.sh), nouvelle mise à jour
      for (const f of ['update.sh', 'lib.sh']) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(s.R, 'deploy', f));
      changerFauxDocker(s.etat, (e) => { e.versionNouvelle = '2.14.1'; });
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /Bascule précédente interrompue avant le passage de Caddy à la nouvelle version : l'ancienne reste en service/);
      assert.match(r.out, /Bascule précédente refermée : Grimoire de la Guilde 2\.13\.0 en service/);
      assert.deepEqual(r.e.coupures, [], r.out);
      assert.deepEqual(r.e.sansService, []);
      assert.equal(r.e.caddy.amont, 'relais');
      assert.equal(version(r.e, 'relais'), '2.14.1');
      assert.equal(version(r.e, 'app'), '2.13.0', 'l’ancienne version, jamais arrêtée, attend en retrait');
      assert.match(s.etatBascule(), /^phase=fenetre$/m);
      assert.match(s.etatBascule(), /^version_ancienne=2\.13\.0$/m);
    } finally { s.fin(); fs.rmSync(ancien, { recursive: true, force: true }); }
  });

test('3.0.1 : update.sh installe d’abord update.sh et lib.sh de l’archive, puis repart avec eux (une fois) ; scripts illisibles écartés',
  { skip: SKIP, timeout: 180_000 }, () => {
    const marque = (d) => {
      const f = path.join(d, 'update.sh');
      const t = fs.readFileSync(f, 'utf8');
      const ancre = '\ntake_lock update\n';
      assert.ok(t.includes(ancre));
      fs.writeFileSync(f, t.replace(ancre, '\ninfo "Scripts de l\'archive en marche."' + ancre));
    };
    const s = serveur({ archiveDeploy: marque });
    try {
      const r = s.maj();
      assert.equal(r.status, 0, r.out);
      assert.equal(r.out.split("Scripts de mise à jour de la nouvelle version installés d'abord").length - 1, 1, r.out);
      assert.match(r.out, /Scripts de l'archive en marche\./);
      assert.match(fs.readFileSync(path.join(s.R, 'deploy', 'update.sh'), 'utf8'), /Scripts de l'archive en marche/);
      assert.equal(fs.statSync(path.join(s.R, 'deploy', 'update.sh')).mode & 0o777, fs.statSync(path.join(ROOT, 'deploy', 'update.sh')).mode & 0o777, 'droits gardés');
      assert.deepEqual(fs.readdirSync(path.join(s.R, 'deploy')).filter((f) => f.endsWith('.nouveau')), []);
      assert.deepEqual(r.e.coupures, [], r.out);
    } finally { s.fin(); }
    const casse = serveur({ archiveDeploy: (d) => fs.appendFileSync(path.join(d, 'lib.sh'), '\nif then fi (\n') });
    try {
      const r = casse.maj();
      assert.doesNotMatch(r.out, /installés d'abord/, 'script illisible : jamais installé d’avance');
    } finally { casse.fin(); }
  });
