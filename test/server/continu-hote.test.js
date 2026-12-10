// SV2 (3.2) : la sauvegarde continue jouée de bout en bout sur un faux hôte « natif » (sans Docker) : deploy/continu.sh
// (--verifier, --appliquer, --passage, --retirer) sur une vraie base SQLite en mode WAL, puis la copie vers le PC de
// l'administrateur par scripts/serveur.mjs (serveur-distant.sh joué pour de vrai, par lots, chiffrée) et la
// restauration à une date depuis cette copie. Faux outils : runuser, getent, systemctl.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { creerContexte, lireConfig, copierContinu, continu as commandeContinu, durcir as commandeDurcir, deposer, creerCle, DOSSIER_CONTINU, Arret } from '../../scripts/serveur.mjs';
import { writeTarGz } from '../../server/lib/tar.js';
import * as maj from '../../server/services/maj.js';
import { restaurer, chaines, horodatageUtc } from '../../scripts/continu.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = process.platform === 'win32' ? 'bash et faux outils POSIX' : (typeof process.getuid === 'function' && process.getuid() !== 0 ? 'need_root : à lancer en root (conteneur)' : false);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Faux hôte natif : R (deploy/ copié, scripts/ server/ node_modules liés), données, sauvegardes, base de l'appli ouverte. */
function hote() {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-continu-hote-'));
  const R = path.join(t, 'grimoire');
  const bin = path.join(t, 'bin');
  const data = path.join(t, 'data');
  const backups = path.join(t, 'sauvegardes');
  const cron = path.join(t, 'cron.d');
  const locks = path.join(t, 'verrous');
  const F = path.join(t, 'etat');
  for (const d of [path.join(R, 'deploy'), bin, data, backups, cron, locks, F]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['continu.sh', 'lib.sh']) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(R, 'deploy', f));
  fs.chmodSync(path.join(R, 'deploy', 'continu.sh'), 0o755);
  for (const d of ['scripts', 'server', 'node_modules', 'package.json']) fs.symlinkSync(path.join(ROOT, d), path.join(R, d));
  fs.writeFileSync(path.join(R, 'deploy', '.env'), `DOMAIN=grimoire.exemple.fr\nDATA_DIR=${data}\nBACKUP_DIR=${backups}\nSECRET=ne-doit-pas-sortir\n`);
  fs.writeFileSync(path.join(bin, 'runuser'), '#!/bin/bash\nwhile [[ $# -gt 0 && $1 != -- ]]; do shift; done\nshift\nexec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'getent'), `#!/bin/bash\necho "grimoire:x:0:0::${t}:/bin/bash"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/bash\ncase $1 in is-active) [[ -f $F/actif ]] ;; cat) exit 0 ;; *) exit 0 ;; esac\n', { mode: 0o755 });
  fs.writeFileSync(path.join(F, 'actif'), '');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, F, GRIMOIRE_MODE: 'native', GRIMOIRE_CRON_DIR: cron, GRIMOIRE_LOCK_DIR: locks, NO_COLOR: '1' };
  delete env.DATA_DIR;
  const dbFile = path.join(data, 'grimoire.db');
  const db = new Database(dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('wal_autocheckpoint = 0');
  db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, texte TEXT)');
  const ajouter = (n, mot) => { const st = db.prepare('INSERT INTO notes (texte) VALUES (?)'); db.transaction(() => { for (let i = 0; i < n; i++) st.run(`${mot} ${i}`); })(); };
  const compter = () => db.prepare('SELECT count(*) AS n FROM notes').get().n;
  const jouer = (...args) => {
    const r = spawnSync('bash', [path.join(R, 'deploy', 'continu.sh'), ...args], { encoding: 'utf8', env, timeout: 60_000 });
    const kv = Object.fromEntries(r.stdout.split('\n').filter((l) => /^[a-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return { status: r.status, out: `${r.stdout}\n${r.stderr}`, kv };
  };
  const CONT = path.join(backups, 'continu');
  const maison = path.join(t, 'maison');
  fs.mkdirSync(maison);
  return {
    t, R, env, F, db, dbFile, CONT, cron, ajouter, compter, jouer, maison, data, backups, bin,
    fin: () => { try { db.close(); } catch { /* fermée */ } fs.rmSync(t, { recursive: true, force: true }); },
  };
}

/** SSH « local » : la commande distante est jouée par bash sur cette machine (serveur-distant.sh sur l'entrée standard). */
function sshLocal(env, cwd = os.tmpdir()) {
  const commandes = [];
  return {
    commandes,
    async lancer(commande, { entree, versFichier, surLigne } = {}) {
      commandes.push(commande);
      if (entree && typeof entree !== 'string' && !Buffer.isBuffer(entree)) { const m = []; for await (const x of entree) m.push(x); entree = Buffer.concat(m); }
      const r = spawnSync('bash', ['-c', commande], { input: entree, env, cwd, maxBuffer: 1 << 28, timeout: 60_000 });
      if (versFichier) {
        fs.writeFileSync(versFichier, r.stdout);
        return { code: r.status, stdout: '', stderr: String(r.stderr), sha256: sha(r.stdout), octets: r.stdout.length };
      }
      const s = r.stdout.toString('utf8');
      if (surLigne) for (const l of s.split('\n')) if (l) surLigne(l);
      return { code: r.status, stdout: s, stderr: String(r.stderr) };
    },
  };
}

function pc(h, o = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-pc-'));
  const journal = [];
  const conf = lireConfig(JSON.stringify({ hote: '203.0.113.10', utilisateur: 'root', cle: '~/.ssh/cle', domaine: 'grimoire.exemple.fr', racine: h.R, ...(o.chiffrement ? { chiffrement: o.chiffrement } : {}) }));
  const ssh = sshLocal(h.env, h.maison);
  const ctx = creerContexte({ ...conf, sauvegardes: path.join(dossier, 'sauvegardes') }, {
    log: { info: (m) => journal.push(`==> ${m}`), ok: (m) => journal.push(`OK ${m}`), warn: (m) => journal.push(`ATTENTION ${m}`), brut: (m) => journal.push(m) },
    ssh, ovh: null, maintenant: () => Date.now(), confirmer: o.confirmer ?? (async () => false),
    script: () => fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8'),
  });
  return { ctx, ssh, journal, dossier, fin: () => fs.rmSync(dossier, { recursive: true, force: true }) };
}

test('continu.sh (hôte natif) : éteinte par défaut ; --appliquer (copie de départ + tâche par minute) ; relevés ; rupture ; --retirer', { skip: SKIP, timeout: 120_000 }, async () => {
  const h = hote();
  try {
    h.ajouter(10, 'avant');
    let v = h.jouer('--verifier');
    assert.equal(v.status, 0, v.out);
    assert.equal(v.kv.actif, '0');
    assert.equal(v.kv.chaines, '0');
    assert.match(v.out, /éteinte \(réglage par défaut\)/);
    assert.ok(!fs.existsSync(path.join(h.cron, 'grimoire-continu')));
    // un relevé sans --appliquer ne fait rien tant que l'appli ne tourne pas
    fs.rmSync(path.join(h.F, 'actif'));
    assert.equal(h.jouer('--appliquer').status, 1, 'appli arrêtée : refus');
    assert.equal(h.jouer('--passage').status, 0);
    assert.ok(!fs.existsSync(path.join(h.CONT, 'etat')), 'appli arrêtée : aucun relevé');
    fs.writeFileSync(path.join(h.F, 'actif'), '');

    const a = h.jouer('--appliquer');
    assert.equal(a.status, 0, a.out);
    const tache = fs.readFileSync(path.join(h.cron, 'grimoire-continu'), 'utf8');
    assert.match(tache, /^\* \* \* \* \* root .*\/deploy\/continu\.sh --passage --quiet/m);
    let ch = chaines(h.CONT);
    assert.equal(ch.length, 1);
    assert.ok(fs.existsSync(path.join(h.CONT, ch[0].nom, 'base.db.gz')));
    assert.equal((fs.statSync(h.CONT).mode & 0o777).toString(8), '700', 'journal réservé à root');
    assert.deepEqual(fs.readdirSync(path.join(path.dirname(h.dbFile), 'backups')).filter((n) => n.endsWith('.db')), [], 'copie intermédiaire retirée des données');

    // relevés : rien à relever → aucun segment ; puis deux lots d'écritures → deux segments
    assert.equal(h.jouer('--passage').status, 0);
    assert.equal(chaines(h.CONT)[0].segments.length, 0, 'aucune écriture : aucun segment');
    h.ajouter(5, 'un');
    assert.equal(h.jouer('--passage').status, 0);
    h.ajouter(7, 'deux');
    const p = h.jouer('--passage');
    assert.equal(p.status, 0, p.out);
    ch = chaines(h.CONT);
    assert.equal(ch[0].segments.length, 2, JSON.stringify(ch[0].segments.map((s) => s.nom)));
    assert.equal(h.compter(), 22);

    // restauration à la fin de la chaîne : identique à la base vivante
    const vers = path.join(h.t, 'restauree.db');
    const r = await restaurer({ dossier: h.CONT, a: Date.now() + 1000, vers });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.integrity, 'ok');
    const d = new Database(vers, { readonly: true });
    assert.equal(d.prepare('SELECT count(*) AS n FROM notes').get().n, 22);
    assert.equal(d.prepare("SELECT count(*) AS n FROM notes WHERE texte LIKE 'deux %'").get().n, 7);
    d.close();

    // point de contrôle complet (SQLite recommence son journal) : rupture → nouvelle chaîne, sans perte
    h.db.pragma('wal_checkpoint(TRUNCATE)');
    h.ajouter(3, 'trois');
    h.db.pragma('wal_checkpoint(TRUNCATE)');
    h.ajouter(4, 'quatre');
    const q = h.jouer('--passage');
    assert.equal(q.status, 0, q.out);
    ch = chaines(h.CONT);
    assert.equal(ch.length, 2, 'rupture (SQLite a recommencé son journal) : nouvelle chaîne');
    assert.ok(fs.existsSync(path.join(h.CONT, ch[1].nom, 'base.db.gz')));
    const vers2 = path.join(h.t, 'restauree2.db');
    const r2 = await restaurer({ dossier: h.CONT, a: Date.now() + 1000, vers: vers2 });
    assert.ok(r2.ok, JSON.stringify(r2));
    const d2 = new Database(vers2, { readonly: true });
    assert.equal(d2.prepare('SELECT count(*) AS n FROM notes').get().n, 29);
    d2.close();

    v = h.jouer('--verifier');
    assert.equal(v.kv.actif, '1');
    assert.ok(Number(v.kv.segments) >= 2);
    assert.match(v.out, /ALLUMÉE/);
    assert.match(v.out, /restore\.sh --a/);

    // --retirer : tâche retirée, journal gardé ; --retirer --effacer : journal effacé
    assert.equal(h.jouer('--retirer').status, 0);
    assert.ok(!fs.existsSync(path.join(h.cron, 'grimoire-continu')));
    assert.ok(fs.existsSync(h.CONT));
    assert.equal(h.jouer('--retirer', '--effacer').status, 0);
    assert.ok(!fs.existsSync(h.CONT));
    assert.equal(h.compter(), 29, 'la base de l’appli n’est jamais touchée');
  } finally { h.fin(); }
});

test('copie vers le PC (serveur.mjs) : journal continu par lots (une connexion par lot), chiffré, puis restauré à une date avec la clé', { skip: SKIP, timeout: 120_000 }, async () => {
  const h = hote();
  const cleDossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-cle-'));
  try {
    h.ajouter(4, 'base');
    assert.equal(h.jouer('--appliquer').status, 0);
    h.ajouter(6, 'premier');
    assert.equal(h.jouer('--passage').status, 0);
    // les segments sont nommés à la seconde : le second relevé tombe au moins deux secondes pleines plus tard
    const avantDeuxieme = Date.now();
    await new Promise((r) => setTimeout(r, Math.floor(avantDeuxieme / 1000) * 1000 + 2000 - avantDeuxieme));
    h.ajouter(9, 'second');
    assert.equal(h.jouer('--passage').status, 0);
    const ch = chaines(h.CONT);
    assert.equal(ch[0].segments.length, 2);

    // la clé : créée sur le PC, jamais remplacée, jamais affichée
    const fcle = path.join(cleDossier, 'grimoire.cle');
    const k = pc(h);
    const c = creerCle(k.ctx, fcle);
    assert.match(c.empreinte, /^[0-9a-f]{16}$/);
    const texteCle = fs.readFileSync(fcle, 'utf8').trim();
    assert.ok(!k.journal.join('\n').includes(texteCle), 'la clé n’est jamais affichée');
    assert.throws(() => creerCle(k.ctx, fcle), (e) => e instanceof Arret && /jamais remplacée/.test(e.message));
    k.fin();

    const p = pc(h, { chiffrement: fcle });
    try {
      const r = await copierContinu(p.ctx);
      assert.equal(r.fichiers, 3);
      assert.equal(r.copies, 3);
      const lots = p.ssh.commandes.filter((x) => / lire-continu-lot /.test(x));
      assert.equal(lots.length, 1, 'une seule connexion pour tout le lot');
      assert.ok(!p.ssh.commandes.some((x) => / lire-continu /.test(x)), 'plus de connexion par fichier');
      const ici = path.join(p.ctx.config.sauvegardes, DOSSIER_CONTINU, ch[0].nom);
      const noms = fs.readdirSync(ici).sort();
      assert.ok(noms.every((n) => n.endsWith('.chiffre')), noms.join(' '));
      assert.ok(!noms.some((n) => n.endsWith('.part')));
      // deuxième passage : rien n'est recopié
      const r2 = await copierContinu(p.ctx);
      assert.equal(r2.copies, 0);
      assert.equal(r2.deja, 3);
      // restauration depuis la copie du PC : sans clé refusée ; avec la clé, à une date entre les deux relevés
      await assert.rejects(restaurer({ dossier: path.join(p.ctx.config.sauvegardes, DOSSIER_CONTINU), a: Date.now() + 1000, vers: path.join(h.t, 'x.db') }), /clé|chiffr/i);
      const vers = path.join(h.t, 'pc.db');
      const res = await restaurer({ dossier: path.join(p.ctx.config.sauvegardes, DOSSIER_CONTINU), a: avantDeuxieme, vers, cle: texteCle });
      assert.ok(res.ok, JSON.stringify(res));
      const d = new Database(vers, { readonly: true });
      assert.equal(d.prepare('SELECT count(*) AS n FROM notes').get().n, 10, 'état d’avant le second relevé');
      d.close();
      const tout = await restaurer({ dossier: path.join(p.ctx.config.sauvegardes, DOSSIER_CONTINU), a: Date.now() + 1000, vers: path.join(h.t, 'pc2.db'), cle: texteCle });
      assert.equal(tout.counts?.notes ?? new Database(path.join(h.t, 'pc2.db'), { readonly: true }).prepare('SELECT count(*) AS n FROM notes').get().n, 19);
      assert.equal(horodatageUtc(Date.parse('2026-12-09T03:04:05Z')), '20261209-030405');
    } finally { p.fin(); }

    // un fichier demandé hors du journal est refusé par le serveur (rien d'autre n'est lisible)
    const s = sshLocal(h.env);
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
    const refus = await s.lancer(`bash -s -- lire-continu-lot '${h.R}' '../../deploy/.env'`, { entree: script });
    assert.equal(refus.code, 2);
    assert.match(refus.stderr, /refusé/);
  } finally { h.fin(); fs.rmSync(cleDossier, { recursive: true, force: true }); }
});

test('serveur.mjs continu : --verifier sans question ; --appliquer et --retirer seulement après OUI (ou --oui) ; --effacer transmis', { skip: SKIP, timeout: 120_000 }, async () => {
  const h = hote();
  try {
    const p = pc(h);
    const v = await commandeContinu(p.ctx, {});
    assert.equal(v.etat.actif, '0');
    await assert.rejects(commandeContinu(p.ctx, { appliquer: true }), (e) => e instanceof Arret && e.code === 3);
    assert.ok(!fs.existsSync(path.join(h.cron, 'grimoire-continu')), 'sans OUI : rien n’a changé');
    await assert.rejects(commandeContinu(p.ctx, { appliquer: true, retirer: true }), /un seul à la fois/);
    const a = await commandeContinu(p.ctx, { appliquer: true, oui: true });
    assert.ok(a.lignes.some((l) => /allumée/.test(l)), a.lignes.join('\n'));
    assert.ok(fs.existsSync(path.join(h.cron, 'grimoire-continu')));
    const e = await commandeContinu(p.ctx, { retirer: true, effacer: true, oui: true });
    assert.ok(e.lignes.some((l) => /journal effacé/.test(l)), e.lignes.join('\n'));
    assert.ok(!fs.existsSync(h.CONT));
    assert.ok(p.ssh.commandes.some((x) => /continu '.*' '--retirer' '--effacer'$/.test(x)), p.ssh.commandes.join('\n'));
    p.fin();
  } finally { h.fin(); }
});

test('serveur.mjs durcir : rapport en lecture seule + analyse des dépendances (injectée) ; --appliquer après OUI, --image-hebdo transmis', { skip: SKIP, timeout: 60_000 }, async () => {
  const h = hote();
  try {
    // faux deploy/durcir.sh (le vrai est joué dans hote-durcir.test.js) : note ses arguments
    fs.writeFileSync(path.join(h.R, 'deploy', 'durcir.sh'), `#!/bin/bash\necho "$*" >>"${h.t}/durcir.args"\necho @@DURCIR\necho maj_auto=1\necho pare_feu=0\necho a_corriger=1\necho "ATTENTION pare-feu inactif"\n`, { mode: 0o755 });
    const p = pc(h);
    p.ctx.audit = async () => ({ ok: true, vulnerabilites: { critical: 0, high: 1, moderate: 2, low: 0 } });
    const v = await commandeDurcir(p.ctx, {});
    assert.equal(v.etat.a_corriger, '1');
    assert.equal(v.audit.vulnerabilites.high, 1);
    assert.ok(p.journal.some((l) => /^ATTENTION Dépendances .*1 élevée/.test(l)), p.journal.join('\n'));
    assert.ok(p.journal.some((l) => /pare-feu inactif/.test(l)));
    assert.ok(!p.journal.some((l) => /^a_corriger=/.test(l.trim())), 'lignes clé=valeur non affichées');
    await assert.rejects(commandeDurcir(p.ctx, { appliquer: true, 'image-hebdo': true }), (e) => e instanceof Arret && e.code === 3);
    assert.equal(fs.readFileSync(path.join(h.t, 'durcir.args'), 'utf8'), '--verifier\n', 'sans OUI : rien lancé');
    await commandeDurcir(p.ctx, { appliquer: true, 'image-hebdo': true, oui: true });
    await commandeDurcir(p.ctx, { retirer: true, oui: true });
    assert.equal(fs.readFileSync(path.join(h.t, 'durcir.args'), 'utf8'), '--verifier\n--appliquer --image-hebdo\n--retirer\n');
    // hors ligne : l'analyse échoue sans bloquer le rapport
    p.ctx.audit = async () => ({ ok: false, erreur: 'hors ligne' });
    await commandeDurcir(p.ctx, { verifier: true });
    assert.ok(p.journal.some((l) => /analyse impossible \(hors ligne\)/.test(l)));
    p.fin();
  } finally { h.fin(); }
});

test('3.2.1 : serveur en 3.2.0 (continu.sh et durcir.sh livrés sans droit d’exécution) : serveur.mjs les rend exécutables, puis les lance', { skip: SKIP, timeout: 120_000 }, async () => {
  const h = hote();
  try {
    // comme l'archive de la 3.2.0 : rw-rw-r--, que « [[ -x ]] » refusait (« deploy/continu.sh absent »)
    fs.chmodSync(path.join(h.R, 'deploy', 'continu.sh'), 0o664);
    fs.writeFileSync(path.join(h.R, 'deploy', 'durcir.sh'), '#!/bin/bash\necho @@DURCIR\necho a_corriger=0\n', { mode: 0o664 });
    fs.chmodSync(path.join(h.R, 'deploy', 'durcir.sh'), 0o664);
    const p = pc(h);
    p.ctx.audit = async () => ({ ok: false, erreur: 'hors ligne' });
    const v = await commandeContinu(p.ctx, {});
    assert.equal(v.etat.actif, '0');
    assert.ok(fs.statSync(path.join(h.R, 'deploy', 'continu.sh')).mode & 0o100, 'continu.sh rendu exécutable');
    const a = await commandeContinu(p.ctx, { appliquer: true, oui: true });
    assert.ok(a.lignes.some((l) => /allumée/.test(l)), a.lignes.join('\n'));
    // la tâche de chaque minute lance le script directement : il doit être exécutable
    assert.match(fs.readFileSync(path.join(h.cron, 'grimoire-continu'), 'utf8'), /continu\.sh --passage/);
    const r = spawnSync(path.join(h.R, 'deploy', 'continu.sh'), ['--passage', '--quiet'], { encoding: 'utf8', env: h.env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    const d = await commandeDurcir(p.ctx, {});
    assert.equal(d.etat.a_corriger, '0');
    assert.ok(fs.statSync(path.join(h.R, 'deploy', 'durcir.sh')).mode & 0o100, 'durcir.sh rendu exécutable');
    // un script vraiment absent reste signalé comme tel
    fs.rmSync(path.join(h.R, 'deploy', 'durcir.sh'));
    await assert.rejects(commandeDurcir(p.ctx, {}), /durcir\.sh absent/);
    p.fin();
  } finally { h.fin(); }
});

test('deposer (AD2) : archive envoyée, rangée dans les données (maj/, 3 gardées), vue par la page Mise à jour avec ses notes et la commande', { skip: SKIP, timeout: 60_000 }, async () => {
  const h = hote();
  try {
    // faux install : comme le vrai, sans changer le propriétaire (pas d'utilisateur grimoire ici)
    fs.writeFileSync(path.join(h.bin, 'install'), '#!/bin/bash\na=()\nwhile (($#)); do case $1 in -o|-g) shift ;; *) a+=("$1") ;; esac; shift; done\nexec /usr/bin/install "${a[@]}"\n', { mode: 0o755 });
    const archive = async (version, fr, en) => {
      const f = path.join(h.t, `grimoire-v${version}.tar.gz`);
      const r = `grimoire-v${version}`;
      await writeTarGz(f, [
        { name: `${r}/package.json`, data: JSON.stringify({ name: 'grimoire-de-la-guilde', version }) },
        { name: `${r}/deploy/update.sh`, data: '#!/usr/bin/env bash\n' },
        { name: `${r}/deploy/docker-compose.yml`, data: 'name: grimoire\n' },
        { name: `${r}/docs/CHANGELOG.md`, data: `# Journal\n\n## ${version} — 2026-12-09\n\n${fr}\n\n## 3.1.0\n\nAncien.\n` },
        { name: `${r}/docs/CHANGELOG.en.md`, data: `# Changelog\n\n## ${version} — 2026-12-09\n\n${en}\n` },
      ]);
      return f;
    };
    const p = pc(h);
    const a1 = await archive('3.2.0', '- Sauvegarde continue <b>chaque minute</b>.', '- Continuous backup every minute.');
    const r = await deposer(p.ctx, a1);
    assert.equal(r.archive.version, '3.2.0');
    const depot = path.join(h.data, 'maj');
    assert.equal(r.chemin, path.join(depot, 'grimoire-v3.2.0.tar.gz'));
    assert.equal((fs.statSync(r.chemin).mode & 0o777).toString(8), '640');
    assert.ok(fs.existsSync(path.join(h.maison, 'grimoire-maj', 'grimoire-v3.2.0.tar.gz')), 'envoi dans ~/grimoire-maj du compte SSH');
    for (const v of ['3.2.1', '3.2.2', '3.2.3']) {
      await new Promise((ok) => setTimeout(ok, 20));
      await deposer(p.ctx, await archive(v, `- Version ${v}.`, `- Version ${v}.`));
    }
    assert.deepEqual(fs.readdirSync(depot).sort(), ['grimoire-v3.2.1.tar.gz', 'grimoire-v3.2.2.tar.gz', 'grimoire-v3.2.3.tar.gz'], 'trois gardées');
    fs.writeFileSync(path.join(depot, 'grimoire-v9.9.9.tar.gz'), 'pas une archive');
    // ce que voit la page d'administration (même dossier de données)
    const ctx = { config: { dataDir: h.data, backupsDir: path.join(h.data, 'backups') }, version: '3.2.1' };
    const o = maj.overview(ctx, { lang: 'fr' });
    assert.deepEqual(o.archives.map((x) => x.version).filter(Boolean), ['3.2.3', '3.2.2', '3.2.1'], 'les plus récentes d’abord');
    assert.equal(o.archives.length, 4);
    const a3 = o.archives.find((x) => x.version === '3.2.3');
    assert.equal(a3.sens, 1, 'plus récente que la version en service');
    assert.equal(o.archives.find((x) => x.version === '3.2.1').sens, 0);
    assert.match(a3.notes, /Version 3\.2\.3/);
    assert.equal(a3.commande, `sudo /opt/grimoire/deploy/update.sh --archive ${depot}/grimoire-v3.2.3.tar.gz`);
    assert.equal(a3.commandePc, 'node scripts/serveur.mjs deployer grimoire-v3.2.3.tar.gz');
    assert.ok(o.archives.find((x) => x.name === 'grimoire-v9.9.9.tar.gz').error, 'archive illisible signalée, sans planter');
    assert.equal(o.etat, null);
    assert.match(maj.overview(ctx, { lang: 'en' }).archives.find((x) => x.version === '3.2.3').notes, /^## 3\.2\.3 — 2026-12-09\n\n- Version 3\.2\.3\.$/);
    // un nom inattendu est refusé par le serveur
    const s = sshLocal(h.env, h.maison);
    const refus = await s.lancer(`bash -s -- deposer '${h.R}' '/etc/passwd'`, { entree: fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8') });
    assert.equal(refus.code, 2);
    p.fin();
  } finally { h.fin(); }
});
