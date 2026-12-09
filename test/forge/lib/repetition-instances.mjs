// Répétition réelle de plusieurs instances sur un même serveur (3.2, SV7), avec le vrai Docker, le vrai Caddy et le vrai
// deploy/instance.sh, dans un dossier à part (jamais /opt/grimoire ni /var/lib/grimoire-instances). À la main, en root :
//   sudo node test/forge/lib/repetition-instances.mjs [--garder] [--dossier /tmp/grimoire-repetition-instances]
//
// 1. Installation principale : code de ce dépôt (HEAD), Dockerfile de répétition, données de démonstration, Caddy sur
//    grimoire.localhost (autorité locale).
// 2. Deux instances : instance.sh --appliquer jeudi (jeudi.localhost) et samedi (samedi.localhost) ; chacune répond en
//    HTTPS par le Caddy commun ; un compte créé dans l'une n'existe ni dans l'autre ni dans l'installation principale.
// 3. Nouvelle version de l'installation principale (image reconstruite), puis instance.sh --mettre-a-jour jeudi : jeudi
//    passe à la nouvelle version (données gardées, sauvegarde faite avant), samedi reste sur l'ancienne.
// Tout est retiré à la fin (sauf --garder). Résultat : JSON sur la sortie (et dans DOSSIER/../repetition-instances.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMAINE, sh, portLibre, chrono, requete, enLigne, copieCode } from './repetition-sauvegarde.mjs';

const INSTANCES = [['jeudi', 'jeudi.localhost'], ['samedi', 'samedi.localhost']];

export async function repeter({ racine, dossier = '/tmp/grimoire-repetition-instances', journal = (m) => console.error(m), garder = false }) {
  const res = { ok: false, etapes: {}, problemes: [] };
  if (sh('docker', ['info'], { tolere: true }).status !== 0) return { ...res, ok: true, sautee: 'Docker absent' };
  if (!(await portLibre(80)) || !(await portLibre(443))) return { ...res, ok: true, sautee: 'ports 80/443 occupés' };
  const autres = sh('docker', ['ps', '-aq', '--filter', 'label=com.docker.compose.project=grimoire']).stdout.trim();
  if (autres) return { ...res, sautee: 'un projet Docker « grimoire » existe déjà sur cette machine : rien n’est touché' };
  const essaiCree = !fs.existsSync('/var/lib/grimoire-essai');
  fs.rmSync(dossier, { recursive: true, force: true });
  const prod = path.join(dossier, 'prod');
  const env = {
    ...process.env, GRIMOIRE_MODE: 'docker', GRIMOIRE_CRON_DIR: path.join(dossier, 'cron.d'), GRIMOIRE_LOCK_DIR: path.join(dossier, 'verrous'),
    GRIMOIRE_BASCULE_DIR: path.join(dossier, 'bascule'), GRIMOIRE_INSTANCES_DIR: path.join(dossier, 'instances'), NO_COLOR: '1',
  };
  for (const d of [env.GRIMOIRE_CRON_DIR, env.GRIMOIRE_LOCK_DIR]) fs.mkdirSync(d, { recursive: true });
  const cp = (...a) => sh('docker', ['compose', '--project-directory', path.join(prod, 'deploy'), '-f', path.join(prod, 'deploy', 'docker-compose.yml'), '--env-file', path.join(prod, 'deploy', '.env'), ...a], { env });
  const instance = (...a) => sh('bash', [path.join(prod, 'deploy', 'instance.sh'), ...a], { env });
  const nettoyer = () => {
    journal('Nettoyage (instances, conteneurs, volumes, images, dossier)…');
    for (const [nom] of INSTANCES) if (fs.existsSync(path.join(env.GRIMOIRE_INSTANCES_DIR, nom))) instance('--retirer', nom);
    for (const [nom] of INSTANCES) sh('docker', ['rm', '-f', `grimoire-i-${nom}`], { tolere: true });
    if (fs.existsSync(path.join(prod, 'deploy', '.env'))) cp('down', '-v', '--remove-orphans', '-t', '5');
    for (const t of ['latest', 'precedente', ...INSTANCES.flatMap(([n]) => [`i-${n}`, `i-${n}-precedente`])]) sh('docker', ['image', 'rm', '-f', `grimoire-app:${t}`], { tolere: true });
    sh('docker', ['image', 'prune', '-f', '--filter', 'label=org.grimoire.repetition=1'], { tolere: true });
    sh('docker', ['builder', 'prune', '-f', '--filter', 'label=org.grimoire.repetition=1'], { tolere: true });
    if (!garder) fs.rmSync(dossier, { recursive: true, force: true });
    if (essaiCree) fs.rmSync('/var/lib/grimoire-essai', { recursive: true, force: true });
  };
  const interrompre = () => { nettoyer(); process.exit(130); };
  process.once('SIGINT', interrompre); process.once('SIGTERM', interrompre);
  const connexion = async (domaine, username, password) => (await requete('POST', '/api/auth/login', { domaine, corps: { username, password } })).status;
  try {
    // ------------------------------------------------------------ 1. installation principale
    let t = chrono();
    journal(`Installation principale dans ${prod} (code ${sh('git', ['-C', racine, 'rev-parse', '--short', 'HEAD']).stdout.trim()})…`);
    copieCode(racine, prod);
    const D = path.join(prod, 'deploy');
    fs.mkdirSync(path.join(D, 'data'), { recursive: true });
    sh(process.execPath, ['scripts/dev-seed.mjs', '--reset'], { cwd: prod, env: { ...process.env, DATA_DIR: path.join(D, 'data'), LOG_LEVEL: 'warn' } });
    sh('chown', ['-R', '1000:1000', path.join(D, 'data')]);
    fs.writeFileSync(path.join(D, '.env'), [
      `DOMAIN=${DOMAINE}`, `BASE_URL=https://${DOMAINE}`, `ACME_EMAIL=admin@${DOMAINE}`, 'APP_UID=1000', 'APP_GID=1000',
      'VAPID_AUTO=0', 'ALERTS=0', 'ANTHROPIC_API_KEY=cle-de-repetition-du-serveur', '',
    ].join('\n'), { mode: 0o600 });
    cp('build', 'app');
    cp('up', '-d', '--no-build');
    const h0 = await enLigne();
    res.etapes.production = { s: t(), version: h0.version };
    journal(`  en ligne : ${h0.version} (${res.etapes.production.s} s)`);

    // ------------------------------------------------------------ 2. deux instances isolées
    for (const [nom, domaine] of INSTANCES) {
      t = chrono();
      const r = instance('--appliquer', nom, '--domaine', domaine);
      if (!new RegExp(`^@@INSTANCE ${nom} `, 'm').test(r.stdout)) res.problemes.push(`${nom} : pas de ligne @@INSTANCE`);
      const h = await enLigne(60, domaine);
      res.etapes[`creation_${nom}`] = { s: t(), version: h.version };
      journal(`  instance ${nom} : https://${domaine} en ${res.etapes[`creation_${nom}`].s} s`);
    }
    const env1 = fs.readFileSync(path.join(env.GRIMOIRE_INSTANCES_DIR, 'jeudi', 'instance.env'), 'utf8');
    if (env1.includes('cle-de-repetition-du-serveur')) res.problemes.push('instance.env reprend un réglage de l’installation principale');
    const motDePasse = 'chef-de-jeudi-solide';
    sh('docker', ['exec', '-i', 'grimoire-i-jeudi', 'node', 'scripts/admin.mjs', 'create-admin', 'chef', '--password-stdin'], { input: `${motDePasse}\n` });
    const isolation = {
      jeudi: await connexion('jeudi.localhost', 'chef', motDePasse),
      samedi: await connexion('samedi.localhost', 'chef', motDePasse),
      principale: await connexion(DOMAINE, 'chef', motDePasse),
      demoSurJeudi: await connexion('jeudi.localhost', 'julien', 'grimoire-demo'),
      demoSurPrincipale: await connexion(DOMAINE, 'julien', 'grimoire-demo'),
    };
    res.etapes.isolation = isolation;
    if (isolation.jeudi !== 200 || isolation.demoSurPrincipale !== 200) res.problemes.push(`connexions attendues refusées : ${JSON.stringify(isolation)}`);
    if ([isolation.samedi, isolation.principale, isolation.demoSurJeudi].includes(200)) res.problemes.push(`un compte passe d’une instance à l’autre : ${JSON.stringify(isolation)}`);
    journal(`  isolation : ${JSON.stringify(isolation)}`);

    // ------------------------------------------------------------ 3. nouvelle version, une instance mise à jour sur deux
    t = chrono();
    const pkg = JSON.parse(fs.readFileSync(path.join(prod, 'package.json'), 'utf8'));
    const nouvelle = `${pkg.version}-repetition`;
    fs.writeFileSync(path.join(prod, 'package.json'), JSON.stringify({ ...pkg, version: nouvelle }, null, 2));
    cp('build', 'app');
    res.etapes.nouvelleImage = { s: t(), version: nouvelle };
    t = chrono();
    const m = instance('--mettre-a-jour', 'jeudi');
    res.etapes.miseAJourJeudi = { s: t(), sortie: m.stdout.split('\n').filter((l) => /Instance|OK/.test(l)).slice(-4) };
    const vJeudi = (await enLigne(60, 'jeudi.localhost')).version;
    const vSamedi = (await enLigne(60, 'samedi.localhost')).version;
    const v = instance('--verifier').stdout;
    res.etapes.apres = {
      jeudi: vJeudi, samedi: vSamedi,
      verifier: v.split('\n').filter((l) => l.startsWith('instance=')),
      connexionJeudi: await connexion('jeudi.localhost', 'chef', motDePasse),
      sauvegardesJeudi: fs.readdirSync(path.join(env.GRIMOIRE_INSTANCES_DIR, 'jeudi', 'data', 'backups')).filter((n) => /^grimoire-.*\.db$/.test(n)).length,
    };
    if (vJeudi !== nouvelle) res.problemes.push(`jeudi : version ${vJeudi} au lieu de ${nouvelle}`);
    if (vSamedi !== h0.version) res.problemes.push(`samedi : version ${vSamedi} au lieu de ${h0.version} (ne devait pas bouger)`);
    if (res.etapes.apres.connexionJeudi !== 200) res.problemes.push('jeudi : le compte créé avant la mise à jour ne se connecte plus');
    if (res.etapes.apres.sauvegardesJeudi < 1) res.problemes.push('jeudi : pas de sauvegarde avant la mise à jour');
    if (!/^instance=jeudi .* a_jour=1 /m.test(v) || !/^instance=samedi .* a_jour=0 /m.test(v)) res.problemes.push(`--verifier : ${v}`);
    journal(`  mise à jour de jeudi : ${res.etapes.miseAJourJeudi.s} s ; jeudi ${vJeudi}, samedi ${vSamedi}`);
    res.ok = res.problemes.length === 0;
  } catch (e) {
    res.problemes.push(String(e?.message || e).slice(0, 4000));
  } finally {
    nettoyer();
    process.off('SIGINT', interrompre); process.off('SIGTERM', interrompre);
  }
  return res;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const i = process.argv.indexOf('--dossier');
  const dossier = i > 0 ? process.argv[i + 1] : undefined;
  const r = await repeter({ racine, dossier, garder: process.argv.includes('--garder') });
  const sortie = JSON.stringify(r, null, 2);
  console.log(sortie);
  try { fs.writeFileSync(path.join(path.dirname(dossier || '/tmp/grimoire-repetition-instances'), 'repetition-instances.json'), sortie); } catch { /* facultatif */ }
  process.exit(r.ok ? 0 : 1);
}
