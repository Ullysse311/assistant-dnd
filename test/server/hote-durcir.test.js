// SV4 (3.2) : deploy/durcir.sh sur un faux hôte (faux ufw, fail2ban, systemctl, dpkg, apt-get, sshd, docker) : la
// vérification ne modifie rien ; --appliquer autorise SSH avant d'activer le pare-feu et ne touche jamais à sshd ;
// --retirer défait exactement ce qui a été fait. Plus le repère du bilan de santé (services/hote.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanHote, writeHote, readHote, hostChecks } from '../../server/services/hote.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASH = process.platform === 'win32' ? null : 'bash';
const SKIP = !BASH && 'bash indisponible';

const FAUX = {
  id: '#!/bin/bash\nif [[ $1 == -u ]]; then echo 0; else exec /usr/bin/id "$@"; fi\n',
  dpkg: '#!/bin/bash\n[[ $1 == -s ]] && grep -qx "$2" "$F/paquets" 2>/dev/null\n',
  'apt-get': '#!/bin/bash\necho "apt-get $*" >>"$F/journal"\nfor x in "$@"; do case $x in -*|install) ;; *) echo "$x" >>"$F/paquets" ;; esac; done\n',
  systemctl: [
    '#!/bin/bash', 'echo "systemctl $*" >>"$F/journal"',
    'case $1 in is-enabled) grep -qx "${@: -1}" "$F/services" 2>/dev/null ;; enable) for x in "$@"; do case $x in -*|enable) ;; *) echo "$x" >>"$F/services" ;; esac; done ;; esac', '',
  ].join('\n'),
  'fail2ban-client': '#!/bin/bash\n[[ $1 == -t ]] && exit 0\n[[ $1 == status ]] && grep -qx fail2ban "$F/paquets" 2>/dev/null && [[ -f $GRIMOIRE_SYSTEME/etc/fail2ban/jail.d/grimoire.local || -f $F/f2b_actif ]]\n',
  sshd: '#!/bin/bash\n[[ -f $F/sshd ]] || exit 1\ncat "$F/sshd"\n',
  docker: [
    '#!/bin/bash',
    'if [[ $1 == image && $2 == inspect ]]; then [[ -f $F/image ]] && cat "$F/image" || exit 1; exit 0; fi',
    'if [[ $1 == run ]]; then printf "v24.11.0\\n13.2\\n"; exit 0; fi', 'exit 1', '',
  ].join('\n'),
  // ufw : actif = fichier ufw_actif ; règles « 22/tcp LIMIT » dans ufw_regles ; défaut d'entrée dans ufw_defaut
  ufw: [
    '#!/bin/bash', 'echo "ufw $*" >>"$F/journal"', '[[ $1 == status ]] || touch "$F/ufw_regles"',
    'args=(); for x in "$@"; do [[ $x == --force ]] || args+=("$x"); done; set -- "${args[@]}"',
    'case $1 in',
    '  status) if [[ -f $F/ufw_actif ]]; then echo "Status: active"; [[ $2 == verbose ]] && echo "Default: $(cat "$F/ufw_defaut" 2>/dev/null || echo allow) (incoming), allow (outgoing)"; echo; echo "To Action From"; echo "-- ------ ----"; while read -r p a; do [[ -n $p ]] && echo "$p $a Anywhere" && echo "$p (v6) $a Anywhere (v6)"; done <"$F/ufw_regles"; else echo "Status: inactive"; fi ;;',
    '  limit|allow) a=$(tr a-z A-Z <<<"$1"); grep -qx "$2 $a" "$F/ufw_regles" || echo "$2 $a" >>"$F/ufw_regles" ;;',
    '  delete) a=$(tr a-z A-Z <<<"$2"); grep -vx "$3 $a" "$F/ufw_regles" >"$F/r.tmp" || true; mv "$F/r.tmp" "$F/ufw_regles" ;;',
    '  default) if [[ $3 == incoming ]]; then echo "$2" >"$F/ufw_defaut"; fi ;;',
    '  enable) touch "$F/ufw_actif" ;;', '  disable) rm -f "$F/ufw_actif" ;;',
    'esac', '',
  ].join('\n'),
};

/** Faux hôte : racine du système (SYS), état des faux outils (F), deploy/ du dépôt. */
function hote(o = {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-durcir-'));
  const bin = path.join(t, 'bin');
  const F = path.join(t, 'etat');
  const SYS = path.join(t, 'sys');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(F, { recursive: true });
  fs.mkdirSync(path.join(SYS, 'etc', 'ssh'), { recursive: true });
  fs.writeFileSync(path.join(SYS, 'etc', 'ssh', 'sshd_config'), 'Port 22\nPasswordAuthentication yes\n');
  for (const [n, s] of Object.entries(FAUX)) fs.writeFileSync(path.join(bin, n), s, { mode: 0o755 });
  const R = path.join(t, 'grimoire');
  fs.mkdirSync(path.join(R, 'deploy'), { recursive: true });
  for (const f of ['durcir.sh', 'lib.sh']) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(R, 'deploy', f));
  if (o.paquets) fs.writeFileSync(path.join(F, 'paquets'), o.paquets.join('\n') + '\n');
  if (o.services) fs.writeFileSync(path.join(F, 'services'), o.services.join('\n') + '\n');
  if (o.sshd !== false) fs.writeFileSync(path.join(F, 'sshd'), o.sshd || 'port 22\npasswordauthentication no\n');
  fs.writeFileSync(path.join(F, 'image'), new Date(Date.now() - (o.ageImage ?? 3) * 86_400_000).toISOString());
  if (o.ufw) { fs.writeFileSync(path.join(F, 'ufw_actif'), ''); fs.writeFileSync(path.join(F, 'ufw_regles'), o.ufw.join('\n') + '\n'); fs.writeFileSync(path.join(F, 'ufw_defaut'), 'deny'); }
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, F, GRIMOIRE_SYSTEME: SYS, GRIMOIRE_SANS_REPERE: '1', GRIMOIRE_MODE: 'docker', SSH_CONNECTION: o.ssh ?? '' };
  const jouer = (...args) => {
    const r = spawnSync(BASH, [path.join(R, 'deploy', 'durcir.sh'), ...args], { encoding: 'utf8', env, timeout: 30_000 });
    const out = `${r.stdout}\n${r.stderr}`;
    const kv = Object.fromEntries(r.stdout.split('\n').filter((l) => /^[a-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return { status: r.status, out, kv };
  };
  const lire = (f) => { try { return fs.readFileSync(path.join(F, f), 'utf8'); } catch { return ''; } };
  /** Empreinte de tout ce que le script pourrait toucher (système et faux outils), journal des appels mis à part. */
  const empreinte = () => {
    const h = crypto.createHash('sha256');
    const parcourir = (d) => { for (const n of fs.readdirSync(d).sort()) { const p = path.join(d, n); if (n === 'journal') continue; const st = fs.statSync(p); if (st.isDirectory()) { h.update(`d:${p}`); parcourir(p); } else h.update(`f:${p}:${fs.readFileSync(p)}`); } };
    parcourir(SYS); parcourir(F);
    return h.digest('hex');
  };
  return { t, SYS, F, jouer, lire, empreinte, fin: () => fs.rmSync(t, { recursive: true, force: true }) };
}

test('durcir --verifier sur un hôte nu : tout est signalé, et rien n’est modifié', { skip: SKIP }, () => {
  const h = hote({ sshd: 'port 22\npasswordauthentication yes\n' });
  try {
    const avant = h.empreinte();
    const r = h.jouer('--verifier');
    assert.equal(r.status, 0, r.out);
    assert.equal(r.kv.maj_auto, '0');
    assert.equal(r.kv.pare_feu, '0');
    assert.equal(r.kv.ssh_protection, '0');
    assert.equal(r.kv.ssh_mot_de_passe, 'yes');
    assert.equal(r.kv.a_corriger, '3');
    assert.match(r.out, /connexion par mot de passe autorisée \(ce script ne la change pas/);
    assert.equal(h.empreinte(), avant, 'lecture seule');
    assert.doesNotMatch(h.lire('journal'), /ufw (limit|allow|enable|default)|apt-get|systemctl (enable|restart)/);
  } finally { h.fin(); }
});

test('durcir --appliquer : SSH (sshd -T et connexion en cours) autorisé AVANT l’activation, sshd jamais touché ; puis --verifier vert ; --retirer défait tout', { skip: SKIP }, () => {
  const h = hote({ ssh: '203.0.113.5 50000 198.51.100.1 2222' });
  try {
    const sshd = fs.readFileSync(path.join(h.SYS, 'etc', 'ssh', 'sshd_config'), 'utf8');
    const avant = h.empreinte();
    const r = h.jouer('--appliquer', '--image-hebdo');
    assert.equal(r.status, 0, r.out);
    const regles = h.lire('ufw_regles');
    for (const l of ['22/tcp LIMIT', '2222/tcp LIMIT', '80/tcp ALLOW', '443/tcp ALLOW', '443/udp ALLOW']) assert.ok(regles.includes(l), `${l}\n${regles}`);
    const j = h.lire('journal').split('\n');
    const i = (m) => j.findIndex((l) => l.includes(m));
    assert.ok(i('ufw limit 22/tcp') >= 0 && i('ufw limit 2222/tcp') < i('ufw --force enable') && i('ufw limit 22/tcp') < i('ufw --force enable'), j.join('\n'));
    assert.equal(fs.readFileSync(path.join(h.SYS, 'etc', 'ssh', 'sshd_config'), 'utf8'), sshd, 'sshd_config intact');
    assert.match(fs.readFileSync(path.join(h.SYS, 'etc', 'cron.d', 'grimoire-image'), 'utf8'), /^30 5 \* \* 0 root .*update\.sh --reconstruire --yes/m);
    assert.ok(fs.existsSync(path.join(h.SYS, 'etc', 'apt', 'apt.conf.d', '20auto-upgrades')));
    assert.ok(fs.existsSync(path.join(h.SYS, 'etc', 'fail2ban', 'jail.d', 'grimoire.local')));
    assert.match(r.out, /La configuration de SSH n'a pas été modifiée/);
    const v = h.jouer('--verifier');
    assert.equal(v.kv.a_corriger, '0', v.out);
    assert.equal(v.kv.pare_feu, '1');
    assert.equal(v.kv.image_hebdo, '1');
    // une deuxième fois : rien en double
    assert.equal(h.jouer('--appliquer').status, 0);
    assert.equal(h.lire('ufw_regles').split('\n').filter((l) => l === '22/tcp LIMIT').length, 1);
    const x = h.jouer('--retirer');
    assert.equal(x.status, 0, x.out);
    assert.equal(h.lire('ufw_regles').trim(), '', 'règles ajoutées retirées');
    assert.ok(!fs.existsSync(path.join(h.F, 'ufw_actif')), 'pare-feu remis inactif, comme avant');
    assert.ok(!fs.existsSync(path.join(h.SYS, 'etc', 'cron.d', 'grimoire-image')));
    assert.ok(!fs.existsSync(path.join(h.SYS, 'etc', 'fail2ban', 'jail.d', 'grimoire.local')));
    assert.match(x.out, /Paquets installés par --appliquer \(gardés/);
    // seuls restent les paquets installés, les services activés et le dossier d'état vide (plus le journal des appels)
    fs.rmSync(path.join(h.F, 'paquets'), { force: true });
    fs.rmSync(path.join(h.F, 'services'), { force: true });
    fs.rmSync(path.join(h.F, 'ufw_regles'), { force: true });
    fs.rmSync(path.join(h.F, 'ufw_defaut'), { force: true });
    for (const d of [['var', 'lib', 'grimoire-durcir'], ['etc', 'cron.d'], ['etc', 'fail2ban', 'jail.d'], ['etc', 'fail2ban'], ['etc', 'apt', 'apt.conf.d'], ['etc', 'apt'], ['var', 'lib'], ['var']]) {
      const p = path.join(h.SYS, ...d);
      if (fs.existsSync(p) && fs.readdirSync(p).length === 0) fs.rmdirSync(p);
    }
    assert.equal(h.empreinte(), avant, 'hôte revenu à l’état d’avant (hors paquets installés)');
  } finally { h.fin(); }
});

test('pare-feu déjà réglé avec un port en trop : signalé ; --appliquer et --retirer gardent les règles d’avant et l’état actif', { skip: SKIP }, () => {
  const h = hote({ ufw: ['22/tcp LIMIT', '8080/tcp ALLOW'], paquets: ['ufw', 'fail2ban', 'unattended-upgrades'], services: ['unattended-upgrades'] });
  try {
    fs.mkdirSync(path.join(h.SYS, 'etc', 'apt', 'apt.conf.d'), { recursive: true });
    fs.writeFileSync(path.join(h.SYS, 'etc', 'apt', 'apt.conf.d', '20auto-upgrades'), 'APT::Periodic::Unattended-Upgrade "1";\n');
    fs.writeFileSync(path.join(h.F, 'f2b_actif'), '');
    const v = h.jouer('--verifier');
    assert.equal(v.kv.pare_feu, '0');
    assert.equal(v.kv.pare_feu_en_trop, '8080/tcp');
    assert.equal(v.kv.maj_auto, '1');
    assert.equal(v.kv.ssh_protection, '1');
    assert.match(v.out, /ports ouverts en trop : 8080\/tcp/);
    assert.equal(h.jouer('--appliquer').status, 0);
    assert.equal(h.lire('ufw_regles').split('\n').filter((l) => l === '22/tcp LIMIT').length, 1);
    assert.doesNotMatch(h.lire('journal'), /apt-get/, 'paquets déjà là : rien installé');
    assert.equal(h.jouer('--retirer').status, 0);
    const reste = h.lire('ufw_regles');
    assert.ok(reste.includes('22/tcp LIMIT') && reste.includes('8080/tcp ALLOW'), reste);
    assert.ok(!reste.split('\n').includes('80/tcp ALLOW'), reste);
    assert.ok(fs.existsSync(path.join(h.F, 'ufw_actif')), 'le pare-feu était actif avant : il le reste');
    assert.equal(fs.readFileSync(path.join(h.SYS, 'etc', 'apt', 'apt.conf.d', '20auto-upgrades'), 'utf8'), 'APT::Periodic::Unattended-Upgrade "1";\n', 'fichier d’avant gardé');
  } finally { h.fin(); }
});

test('port SSH inconnu : le pare-feu n’est pas touché (jamais de coupure de l’accès) ; image ancienne signalée', { skip: SKIP }, () => {
  const h = hote({ sshd: false, ageImage: 60 });
  try {
    const r = h.jouer('--appliquer');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /Port SSH inconnu .*le pare-feu n'est PAS touché/);
    assert.doesNotMatch(h.lire('journal'), /ufw (limit|allow|--force enable|default)/);
    assert.ok(!fs.existsSync(path.join(h.F, 'ufw_actif')));
    const v = h.jouer('--verifier');
    assert.equal(v.kv.image_age_jours, '60');
    assert.match(v.out, /Image construite il y a 60 jours .*update\.sh --reconstruire/);
  } finally { h.fin(); }
});

test('repère de l’hôte : nettoyé (aucun texte libre), points du bilan de santé en français et en anglais', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-hote-'));
  try {
    const cfg = { backupsDir: dir };
    assert.deepEqual(hostChecks(cfg), [], 'sans vérification : aucun point (facultatif)');
    assert.throws(() => cleanHote({ majAuto: 1 }), /date/);
    const now = Date.parse('2026-12-09T12:00:00Z');
    writeHote(cfg, { date: '2026-12-09T10:00:00Z', majAuto: 1, pareFeu: 1, pareFeuEnTrop: '', sshProtection: 1, motDePasseSsh: 'no', imageAgeJours: 4, redemarrageRequis: 0, imageHebdo: 1, injecte: '<script>' });
    assert.equal(readHote(cfg).injecte, undefined);
    let [p] = hostChecks(cfg, { now });
    assert.equal(p.level, 'ok');
    assert.match(p.text, /Hôte durci .*image de 4 jours/);
    writeHote(cfg, { date: '2026-12-09T10:00:00Z', majAuto: 0, pareFeu: 0, pareFeuEnTrop: '8080/tcp <b>', sshProtection: 0, imageAgeJours: 50, redemarrageRequis: 1 });
    [p] = hostChecks(cfg, { now, lang: 'en' });
    assert.equal(p.level, 'warn');
    assert.match(p.text, /no automatic security updates, extra open ports \(8080\/tcp\), no SSH protection, image 50 days old, reboot pending/);
    assert.doesNotMatch(p.text, /<b>/);
    assert.match(p.fix, /durcir --verifier/);
    [p] = hostChecks(cfg, { now: now + 40 * 86_400_000 });
    assert.match(p.text, /vérifié il y a 40 jours/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('droit d’exécution : les scripts de deploy/ lancés directement (sudo, cron) sont exécutables dans git, donc dans l’archive (3.2.1)', () => {
  const directs = fs.readdirSync(path.join(ROOT, 'deploy')).filter((n) => n.endsWith('.sh') && n !== 'lib.sh');
  for (const n of ['continu.sh', 'durcir.sh', 'update.sh', 'backup.sh', 'restore.sh']) assert.ok(directs.includes(n), n);
  // l'archive de version vient de « git archive » : c'est le mode noté dans git qui compte
  const g = spawnSync('git', ['ls-files', '-s', '--', 'deploy'], { cwd: ROOT, encoding: 'utf8' });
  if (g.status === 0 && g.stdout.trim()) {
    const modes = Object.fromEntries(g.stdout.trim().split('\n').map((l) => { const [m, , , f] = l.split(/\s+/); return [path.basename(f), m]; }));
    for (const n of directs) assert.equal(modes[n], '100755', `deploy/${n} doit être noté exécutable dans git (git update-index --chmod=+x)`);
    assert.equal(modes['lib.sh'], '100644', 'lib.sh est lu par les autres (source), pas lancé');
  } else if (process.platform !== 'win32') {
    for (const n of directs) assert.ok(fs.statSync(path.join(ROOT, 'deploy', n)).mode & 0o100, `deploy/${n} exécutable`);
  }
});

test('bash -n : tous les scripts shell de deploy/ et scripts/ sont syntaxiquement valides', { skip: SKIP }, () => {
  const scripts = ['deploy', 'scripts'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((n) => n.endsWith('.sh')).map((n) => path.join(d, n)));
  for (const s of ['deploy/continu.sh', 'deploy/durcir.sh', 'deploy/restore.sh', 'scripts/serveur-distant.sh']) assert.ok(scripts.includes(s), s);
  for (const s of scripts) {
    const r = spawnSync(BASH, ['-n', path.join(ROOT, s)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${s}\n${r.stderr}`);
  }
});
