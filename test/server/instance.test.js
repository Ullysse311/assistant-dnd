// SV7 (3.2) : deploy/instance.sh joué sur un faux hôte (faux docker qui tient l'état des images et des conteneurs) :
// rien sans commande (instance unique = mode normal), création isolée (domaine, données, sauvegardes, conteneur, image ;
// deploy/.env de l'installation principale jamais lu par l'instance), refus des noms et domaines en conflit, mise à jour
// en série avec sauvegarde avant, retour à l'image précédente et arrêt au premier échec, retrait qui garde les données.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = process.platform === 'win32' ? 'bash et faux outils POSIX' : (typeof process.getuid === 'function' && process.getuid() !== 0 ? 'need_root : à lancer en root (conteneur)' : false);
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * Faux docker : images = fichiers <etat>/images/<tag> (contenu : identifiant) ; conteneurs = <etat>/conteneurs/<nom>
 * (contenu : identifiant de l'image) ; une image dont l'identifiant est dans <etat>/casse ne devient jamais « healthy ».
 */
function fauxDocker(bin, etat, trace) {
  fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/bash
E=${shq(etat)}
echo "docker $*" >>${shq(trace)}
tagf() { local t=$1; [[ $t == *:* ]] || t="$t:latest"; printf '%s/images/%s' "$E" "\${t//\\//_}"; }
case $1 in
  version) exit 0 ;;
  network) [[ -f $E/reseau ]]; exit ;;
  image)
    case $2 in
      inspect) f=$(tagf "\${@: -1}"); [[ -f $f ]] && cat "$f"; [[ -f $f ]]; exit ;;
      tag) s=$(tagf "$3"); [[ -f $s ]] || exit 1; cp "$s" "$(tagf "$4")"; exit 0 ;;
      rm) shift 2; for t in "$@"; do rm -f "$(tagf "$t")"; done; exit 0 ;;
    esac ;;
  inspect)
    c=$E/conteneurs/\${@: -1}
    [[ -f $c ]] || exit 1
    if grep -qxF "$(cat "$c")" "$E/casse" 2>/dev/null; then echo unhealthy; else echo healthy; fi
    exit 0 ;;
  exec)
    c=$2
    d=$(cat "$E/conteneurs/$c.dossier")
    n=$(ls "$d/data/backups" | wc -l)
    f=$d/data/backups/grimoire-20261209-0$(printf '%05d' "$n").db
    echo base >"$f"
    echo "{\\"ok\\":true,\\"file\\":\\"$f\\"}"
    exit 0 ;;
  compose)
    shift
    proj='' dir=''
    while (($#)); do
      case $1 in --project-name) proj=$2; shift 2 ;; --project-directory) dir=$2; shift 2 ;; -f|--env-file|--profile) shift 2 ;; *) break ;; esac
    done
    if [[ -z $proj ]]; then exit 0; fi # installation principale : caddy exec (test -d, reload)
    nom=\${proj#grimoire-i-}
    case $1 in
      up) cp "$(tagf "grimoire-app:i-$nom")" "$E/conteneurs/$proj"; echo "$dir" >"$E/conteneurs/$proj.dossier" ;;
      down) rm -f "$E/conteneurs/$proj" "$E/conteneurs/$proj.dossier" ;;
    esac
    exit 0 ;;
esac
exit 0
`, { mode: 0o755 });
}

test('instance.sh : instance unique par défaut, instances isolées, mise à jour en série avec retour arrière, retrait sans perte', { skip: SKIP, timeout: 60_000 }, () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-instances-'));
  try {
    const R = path.join(t, 'racine'), I = path.join(t, 'instances'), sites = path.join(t, 'caddy'), bin = path.join(t, 'bin');
    const etat = path.join(t, 'etat'), cron = path.join(t, 'cron'), locks = path.join(t, 'locks'), trace = path.join(t, 'trace');
    for (const d of [path.join(R, 'deploy'), bin, path.join(etat, 'images'), path.join(etat, 'conteneurs'), cron, locks]) fs.mkdirSync(d, { recursive: true });
    for (const f of ['lib.sh', 'instance.sh', 'Caddyfile']) fs.copyFileSync(path.join(ROOT, 'deploy', f), path.join(R, 'deploy', f));
    fs.writeFileSync(path.join(R, 'deploy', '.env'), 'DOMAIN=grimoire.exemple.fr\nANTHROPIC_API_KEY=cle-du-serveur\nVAPID_PRIVATE_KEY=cle-push\nAPP_UID=0\nAPP_GID=0\n');
    fauxDocker(bin, etat, trace);
    const image = (tag, id) => fs.writeFileSync(path.join(etat, 'images', tag), id);
    const lireImage = (tag) => { try { return fs.readFileSync(path.join(etat, 'images', tag), 'utf8').trim(); } catch { return null; } };
    const env = {
      ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_MODE: 'docker', GRIMOIRE_INSTANCES_DIR: I,
      GRIMOIRE_CADDY_SITES: sites, GRIMOIRE_LOCK_DIR: locks, GRIMOIRE_CRON_DIR: cron, GRIMOIRE_BASCULE_DIR: path.join(t, 'bascule'),
      GRIMOIRE_INSTANCE_ATTENTE: '2', GRIMOIRE_INSTANCE_PAUSE: '0',
    };
    const jouer = (...args) => { fs.writeFileSync(trace, ''); return spawnSync('bash', [path.join(R, 'deploy', 'instance.sh'), ...args], { encoding: 'utf8', env, timeout: 30_000 }); };
    const appels = () => fs.readFileSync(trace, 'utf8').trim().split('\n');

    // 1. instance unique (mode normal) : --verifier ne crée rien
    let r = jouer('--verifier');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^instances=0$/m);
    assert.match(r.stdout, /^sauvegarde_quotidienne=0$/m);
    assert.equal(fs.existsSync(I), false);
    assert.equal(fs.existsSync(sites), false);

    // 2. refus : sans installation principale en service, noms réservés ou invalides, domaine de la production
    r = jouer('--appliquer', 'jeudi', '--domaine', 'jeudi.exemple.fr');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /grimoire-app:latest introuvable/);
    image('grimoire-app:latest', 'sha256:v1');
    fs.writeFileSync(path.join(etat, 'reseau'), '');
    for (const [nom, domaine, motif] of [['app', 'a.exemple.fr', /réservé/], ['Jeudi!', 'a.exemple.fr', /refusé/], ['jeudi', 'grimoire.exemple.fr', /installation principale/], ['jeudi', 'https://x/', /invalide/], ['jeudi', '', /--domaine est obligatoire/]]) {
      r = domaine ? jouer('--appliquer', nom, '--domaine', domaine) : jouer('--appliquer', nom);
      assert.equal(r.status, 1, `${nom} ${domaine}`);
      assert.match(r.stderr, motif, `${nom} ${domaine}`);
    }
    assert.equal(fs.existsSync(path.join(I, 'jeudi')), false);

    // 3. deux instances isolées
    r = jouer('--appliquer', 'jeudi', '--domaine', 'jeudi.exemple.fr');
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /^@@INSTANCE jeudi jeudi\.exemple\.fr$/m);
    assert.match(r.stdout, /create-admin/);
    const compose = fs.readFileSync(path.join(I, 'jeudi', 'docker-compose.yml'), 'utf8');
    assert.match(compose, /^name: grimoire-i-jeudi$/m);
    assert.match(compose, /container_name: grimoire-i-jeudi/);
    assert.match(compose, /image: grimoire-app:i-jeudi/);
    assert.ok(compose.includes(`${path.join(I, 'jeudi', 'data')}:/data`), 'données à part');
    assert.ok(!compose.includes(path.join(R, 'deploy', '.env')) && !/^\s+app:/m.test(compose), 'ni le .env de la production, ni le service « app »');
    assert.match(compose, /name: grimoire_default\n\s+external: true/);
    assert.ok(!/ports:/.test(compose), 'aucun port publié');
    const ienv = fs.readFileSync(path.join(I, 'jeudi', 'instance.env'), 'utf8');
    assert.match(ienv, /^DOMAIN=jeudi\.exemple\.fr$/m);
    assert.match(ienv, /^BASE_URL=https:\/\/jeudi\.exemple\.fr$/m);
    assert.ok(!/cle-du-serveur|cle-push/.test(ienv), 'aucun réglage secret de la production repris');
    assert.equal(fs.statSync(path.join(I, 'jeudi', 'instance.env')).mode & 0o077, 0, 'instance.env lisible par root seulement');
    const site = fs.readFileSync(path.join(sites, 'instance-jeudi.caddy'), 'utf8');
    assert.match(site, /^jeudi\.exemple\.fr \{$/m);
    assert.match(site, /reverse_proxy grimoire-i-jeudi:3000/);
    assert.equal(lireImage('grimoire-app:i-jeudi'), 'sha256:v1');
    const a = appels();
    const iUp = a.findIndex((l) => l.includes('--project-name grimoire-i-jeudi') && l.endsWith('up -d --force-recreate'));
    const iReload = a.findIndex((l) => l.includes('caddy reload'));
    assert.ok(iUp >= 0 && iReload > iUp, `adresse publiée après le démarrage en bonne santé :\n${a.join('\n')}`);
    assert.ok(fs.readFileSync(path.join(cron, 'grimoire-instances'), 'utf8').includes('instance.sh --sauvegarder --quiet'));

    r = jouer('--appliquer', 'samedi', '--domaine', 'jeudi.exemple.fr');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /déjà celui de l'instance jeudi/);
    r = jouer('--appliquer', 'samedi', '--domaine', 'samedi.exemple.fr');
    assert.equal(r.status, 0, r.stderr);
    r = jouer('--appliquer', 'jeudi', '--domaine', 'autre.exemple.fr');
    assert.equal(r.status, 1, 'changer de domaine passe par instance.env');
    r = jouer('--verifier');
    assert.match(r.stdout, /^instances=2$/m);
    assert.match(r.stdout, /^instance=jeudi domaine=jeudi\.exemple\.fr etat=healthy a_jour=1 site=1 derniere_sauvegarde=aucune$/m);

    // 4. sauvegarde : chacune dans son dossier
    r = jouer('--sauvegarder');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readdirSync(path.join(I, 'jeudi', 'data', 'backups')).length, 1);
    assert.equal(fs.readdirSync(path.join(I, 'samedi', 'data', 'backups')).length, 1);

    // 5. nouvelle version de l'installation principale : les instances ne bougent pas toutes seules…
    image('grimoire-app:latest', 'sha256:v2');
    r = jouer('--verifier');
    assert.match(r.stdout, /^instance=jeudi .* a_jour=0 /m);
    // … puis --mettre-a-jour, en série : sauvegarde avant, chaque instance sur la nouvelle image
    r = jouer('--mettre-a-jour');
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(lireImage('grimoire-app:i-jeudi'), 'sha256:v2');
    assert.equal(lireImage('grimoire-app:i-samedi'), 'sha256:v2');
    assert.equal(lireImage('grimoire-app:i-jeudi-precedente'), 'sha256:v1');
    const m = appels();
    const ordre = ['docker exec grimoire-i-jeudi', 'grimoire-i-jeudi --project-directory', 'docker exec grimoire-i-samedi', 'grimoire-i-samedi --project-directory'].map((s) => m.findIndex((l) => l.includes(s)));
    assert.ok(ordre.every((x, i) => x >= 0 && (i === 0 || x > ordre[i - 1])), `en série, sauvegarde avant chaque redémarrage :\n${m.join('\n')}`);
    assert.equal(fs.readdirSync(path.join(I, 'jeudi', 'data', 'backups')).length, 2);
    r = jouer('--mettre-a-jour');
    assert.match(r.stdout, /jeudi déjà à jour/);
    r = jouer('--mettre-a-jour', 'inconnue');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Instance inconnue : inconnue/);

    // 6. une version qui ne démarre pas : retour à l'image précédente pour la première, arrêt, la suivante intacte
    image('grimoire-app:latest', 'sha256:v3');
    fs.writeFileSync(path.join(etat, 'casse'), 'sha256:v3\n');
    r = jouer('--mettre-a-jour');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /arrêtée à l'instance jeudi .*non mises à jour : samedi/);
    assert.equal(lireImage('grimoire-app:i-jeudi'), 'sha256:v2', 'jeudi revenue à sa version précédente');
    assert.equal(fs.readFileSync(path.join(etat, 'conteneurs', 'grimoire-i-jeudi'), 'utf8').trim(), 'sha256:v2');
    assert.equal(lireImage('grimoire-app:i-samedi'), 'sha256:v2', 'samedi pas touchée');
    assert.ok(!appels().some((l) => l.includes('grimoire-i-samedi')), 'rien lancé pour samedi');

    // 7. retrait : adresse retirée, conteneur arrêté, données gardées ; la tâche part avec la dernière instance
    r = jouer('--retirer', 'jeudi');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.existsSync(path.join(sites, 'instance-jeudi.caddy')), false);
    assert.equal(fs.existsSync(path.join(etat, 'conteneurs', 'grimoire-i-jeudi')), false);
    const gardee = fs.readdirSync(I).find((n) => n.startsWith('jeudi.retiree-'));
    assert.ok(gardee && fs.readdirSync(path.join(I, gardee, 'data', 'backups')).length >= 2, 'données et sauvegardes gardées');
    assert.ok(fs.existsSync(path.join(cron, 'grimoire-instances')), 'samedi reste : tâche gardée');
    assert.equal(jouer('--retirer', 'samedi').status, 0);
    assert.equal(fs.existsSync(path.join(cron, 'grimoire-instances')), false);
    assert.match(jouer('--verifier').stdout, /^instances=0$/m);
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
