// Répétition réelle de la sauvegarde continue et de la reprise (3.2, SV2 + SV9), avec le vrai Docker, le vrai Caddy et
// les vrais scripts de deploy/, dans un dossier à part (jamais /opt/grimoire). À la main, en root :
//   sudo node test/forge/lib/repetition-sauvegarde.mjs [--garder] [--dossier /tmp/grimoire-repetition-sauvegarde]
//
// 1. « Production » : code de ce dépôt (HEAD), Dockerfile de répétition (node_modules du dépôt copiés : ni apt ni npm),
//    données de démonstration, Caddy sur grimoire.localhost (autorité locale).
// 2. Sauvegarde continue : continu.sh --appliquer, des notes écrites par l'API, un relevé (ce que fait la tâche de chaque
//    minute), la minute suivante d'autres notes et un relevé ; restore.sh --a « la minute entre les deux » : la base
//    revient exactement à l'état d'entre les deux (chronométré).
// 3. Reprise : backup.sh --manual, la production disparaît (conteneurs, volumes, image et cache de construction
//    effacés), puis sur un « serveur neuf » (autre dossier, code seul) reprise.sh ARCHIVE --sans-systeme : chronométrée,
//    contenu comparé, rapport daté relu.
// Tout est retiré à la fin (sauf --garder). Résultat : JSON sur la sortie (et dans DOSSIER/../repetition-sauvegarde.json).
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DOMAINE = 'grimoire.localhost';
export const DOCKERFILE = `# Dockerfile de répétition (test/forge/lib/repetition-sauvegarde.mjs) : node_modules du dépôt copiés, rien de téléchargé
FROM node:22-trixie-slim
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 TRUST_PROXY=1
WORKDIR /app
COPY . .
RUN node scripts/build.mjs >/dev/null && mkdir -p /data && chown node:node /data
USER node
LABEL org.grimoire.repetition="1"
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s --retries=3 \\
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.js"]
`;
const DOCKERIGNORE = '.git\ndeploy/data\ndeploy/.env\n**/*.db\n**/*.db-wal\n**/*.db-shm\n';

export const sh = (cmd, args, o = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...o });
  if (r.status !== 0 && !o.tolere) throw new Error(`${cmd} ${args.join(' ')} (code ${r.status}) :\n${(r.stdout || '').slice(-3000)}\n${(r.stderr || '').slice(-3000)}`);
  return r;
};
export const portLibre = (port) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(port, '0.0.0.0', () => s.close(() => ok(true))); });
export const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
export const chrono = () => { const t = Date.now(); return () => Math.round((Date.now() - t) / 100) / 10; };

export function requete(methode, chemin, { corps, cookie, domaine = DOMAINE } = {}) {
  return new Promise((ok, ko) => {
    const donnees = corps ? JSON.stringify(corps) : null;
    const req = https.request({
      host: '127.0.0.1', port: 443, servername: domaine, method: methode, path: chemin, rejectUnauthorized: false, timeout: 8000,
      headers: { host: domaine, ...(cookie ? { cookie } : {}), ...(donnees ? { 'content-type': 'application/json', 'x-grimoire': '1' } : {}) },
    }, (res) => {
      let t = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { t += d; });
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch { /* pas du JSON */ } ok({ status: res.statusCode, json: j, cookies: res.headers['set-cookie'] || [] }); });
    });
    req.on('timeout', () => req.destroy(new Error('délai')));
    req.on('error', ko);
    if (donnees) req.write(donnees);
    req.end();
  });
}
export async function enLigne(maxS = 240, domaine = DOMAINE) {
  for (let i = 0; i < maxS * 2; i++) {
    try { const r = await requete('GET', '/api/health', { domaine }); if (r.status === 200) return r.json; } catch { /* pas encore */ }
    await attendre(500);
  }
  throw new Error('le site ne répond pas par Caddy');
}

/** Copie « serveur » du code : HEAD de ce dépôt, node_modules, Dockerfile de répétition. */
export function copieCode(racine, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const tar = sh('git', ['-C', racine, 'archive', '--format=tar', 'HEAD'], { encoding: 'buffer' }).stdout;
  sh('tar', ['-x', '-C', dest], { input: tar, encoding: 'buffer' });
  sh('cp', ['-a', path.join(racine, 'node_modules'), path.join(dest, 'node_modules')]);
  fs.writeFileSync(path.join(dest, 'deploy', 'Dockerfile'), DOCKERFILE);
  fs.writeFileSync(path.join(dest, '.dockerignore'), DOCKERIGNORE);
}

export async function repeter({ racine, dossier = '/tmp/grimoire-repetition-sauvegarde', journal = (m) => console.error(m), garder = false }) {
  const res = { ok: false, etapes: {}, problemes: [] };
  if (sh('docker', ['info'], { tolere: true }).status !== 0) return { ...res, ok: true, sautee: 'Docker absent' };
  if (!(await portLibre(80)) || !(await portLibre(443))) return { ...res, ok: true, sautee: 'ports 80/443 occupés' };
  const autres = sh('docker', ['ps', '-aq', '--filter', 'label=com.docker.compose.project=grimoire']).stdout.trim();
  if (autres) return { ...res, sautee: 'un projet Docker « grimoire » existe déjà sur cette machine : rien n’est touché' };
  const essaiCree = !fs.existsSync('/var/lib/grimoire-essai');
  fs.rmSync(dossier, { recursive: true, force: true });
  const prod = path.join(dossier, 'prod');
  const neuf = path.join(dossier, 'neuf');
  const sauvegardes = path.join(dossier, 'sauvegardes');
  const env = {
    ...process.env, GRIMOIRE_MODE: 'docker', GRIMOIRE_CRON_DIR: path.join(dossier, 'cron.d'), GRIMOIRE_LOCK_DIR: path.join(dossier, 'verrous'),
    GRIMOIRE_BASCULE_DIR: path.join(dossier, 'bascule'), NO_COLOR: '1',
  };
  for (const d of [env.GRIMOIRE_CRON_DIR, env.GRIMOIRE_LOCK_DIR, sauvegardes]) fs.mkdirSync(d, { recursive: true });
  const composeDe = (R) => (...a) => sh('docker', ['compose', '--project-directory', path.join(R, 'deploy'), '-f', path.join(R, 'deploy', 'docker-compose.yml'), '--env-file', path.join(R, 'deploy', '.env'), ...a], { env });
  const nettoyer = () => {
    journal('Nettoyage (conteneurs, volumes, images, dossier)…');
    for (const R of [prod, neuf]) if (fs.existsSync(path.join(R, 'deploy', '.env'))) composeDe(R)('down', '-v', '--remove-orphans', '-t', '5');
    for (const t of ['latest', 'precedente']) sh('docker', ['image', 'rm', '-f', `grimoire-app:${t}`], { tolere: true });
    sh('docker', ['image', 'prune', '-f', '--filter', 'label=org.grimoire.repetition=1'], { tolere: true });
    sh('docker', ['builder', 'prune', '-f', '--filter', 'label=org.grimoire.repetition=1'], { tolere: true });
    if (!garder) fs.rmSync(dossier, { recursive: true, force: true });
    if (essaiCree) fs.rmSync('/var/lib/grimoire-essai', { recursive: true, force: true });
  };
  const interrompre = () => { nettoyer(); process.exit(130); };
  process.once('SIGINT', interrompre); process.once('SIGTERM', interrompre);
  const deploy = (R, script, ...a) => sh('bash', [path.join(R, 'deploy', script), ...a], { env });
  /** Notes dans la base de l'appli (compte en lecture seule, dans le conteneur). */
  const compter = (R) => Number(composeDe(R)('exec', '-T', 'app', 'node', '-e',
    "const D=require('better-sqlite3');const d=new D('/data/grimoire.db',{readonly:true});console.log(d.prepare('SELECT count(*) n FROM entries').get().n)").stdout.trim().split('\n').pop());
  try {
    // ------------------------------------------------------------ 1. production
    let t = chrono();
    journal(`Production dans ${prod} (code ${sh('git', ['-C', racine, 'rev-parse', '--short', 'HEAD']).stdout.trim()})…`);
    copieCode(racine, prod);
    const D = path.join(prod, 'deploy');
    fs.mkdirSync(path.join(D, 'data'), { recursive: true });
    sh(process.execPath, ['scripts/dev-seed.mjs', '--reset'], { cwd: prod, env: { ...process.env, DATA_DIR: path.join(D, 'data'), LOG_LEVEL: 'warn' } });
    sh('chown', ['-R', '1000:1000', path.join(D, 'data')]);
    fs.writeFileSync(path.join(D, '.env'), [
      `DOMAIN=${DOMAINE}`, `BASE_URL=https://${DOMAINE}`, `ACME_EMAIL=admin@${DOMAINE}`, 'APP_UID=1000', 'APP_GID=1000',
      `BACKUP_DIR=${sauvegardes}`, 'VAPID_AUTO=0', 'ALERTS=0', '',
    ].join('\n'), { mode: 0o600 });
    const cp = composeDe(prod);
    cp('build', 'app');
    cp('up', '-d', '--no-build');
    const h0 = await enLigne();
    res.etapes.production = { s: t(), version: h0.version };
    journal(`  en ligne : ${h0.version} (${res.etapes.production.s} s)`);

    // ------------------------------------------------------------ 2. sauvegarde continue + restauration à la minute
    t = chrono();
    deploy(prod, 'continu.sh', '--appliquer');
    res.etapes.continuAppliquer = { s: t() };
    const login = await requete('POST', '/api/auth/login', { corps: { username: 'julien', password: 'grimoire-demo' } });
    if (login.status !== 200) throw new Error(`connexion : ${login.status}`);
    const cookie = login.cookies.map((c) => c.split(';')[0]).join('; ');
    const cid = (await requete('GET', '/api/campaigns', { cookie })).json.items[0].id;
    const noter = async (n, mot) => {
      for (let i = 0; i < n; i++) {
        const r = await requete('POST', `/api/campaigns/${cid}/entries`, { cookie, corps: { type: 'note', title: `${mot} ${i + 1}`, body: `Répétition de la sauvegarde continue (${mot}).` } });
        if (r.status !== 201) throw new Error(`note : ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
      }
    };
    const n0 = compter(prod);
    await noter(3, 'Avant');
    t = chrono();
    deploy(prod, 'continu.sh', '--passage');
    res.etapes.releve1 = { s: t() };
    const n1 = compter(prod);
    // la minute suivante : d'autres écritures, un autre relevé
    const minute = new Date(Math.ceil((Date.now() + 1000) / 60000) * 60000);
    journal(`  relevé 1 fait (${n1} notes) ; attente de ${minute.toISOString().slice(11, 16)} UTC pour le relevé suivant…`);
    await attendre(minute.getTime() - Date.now() + 3000);
    await noter(4, 'Après');
    deploy(prod, 'continu.sh', '--passage');
    const n2 = compter(prod);
    const v = deploy(prod, 'continu.sh', '--verifier').stdout;
    res.etapes.journal = { segments: Number(/^segments=(\d+)/m.exec(v)?.[1]), taille: Number(/^taille=(\d+)/m.exec(v)?.[1]) };
    const cible = sh('date', ['-d', `@${Math.floor(minute.getTime() / 1000)}`, '+%Y-%m-%d %H:%M']).stdout.trim();
    t = chrono();
    const ra = deploy(prod, 'restore.sh', '--a', cible, '--yes');
    res.etapes.restaurationMinute = { s: t(), a: cible, sortie: ra.stdout.split('\n').filter((l) => /Base|segments|jusqu|OK|ATTENTION/.test(l)).slice(-6) };
    await enLigne();
    const nR = compter(prod);
    res.etapes.restaurationMinute.notes = { avant: n0, releve1: n1, releve2: n2, restauree: nR };
    if (nR !== n1) res.problemes.push(`restauration à ${cible} : ${nR} notes au lieu de ${n1}`);
    journal(`  restore.sh --a « ${cible} » : ${nR} notes (attendu ${n1}, avant restauration ${n2}) en ${res.etapes.restaurationMinute.s} s`);

    // ------------------------------------------------------------ 3. reprise sur un serveur neuf
    deploy(prod, 'backup.sh', '--manual');
    const manuelles = fs.readdirSync(path.join(sauvegardes, 'manuelle')).filter((n) => /^grimoire-.*\.tar\.gz$/.test(n)).sort();
    const archive = path.join(dossier, manuelles.at(-1));
    fs.copyFileSync(path.join(sauvegardes, 'manuelle', manuelles.at(-1)), archive);
    const usersAvant = JSON.parse(cp('exec', '-T', 'app', 'node', 'scripts/admin.mjs', 'stats', '--json').stdout.trim().split('\n').pop()).users.total;
    journal(`  archive ${path.basename(archive)} ; la production disparaît (conteneurs, volumes, image, cache)…`);
    cp('down', '-v', '--remove-orphans', '-t', '5');
    sh('docker', ['image', 'rm', '-f', 'grimoire-app:latest'], { tolere: true });
    sh('docker', ['builder', 'prune', '-af'], { tolere: true });
    fs.rmSync(prod, { recursive: true, force: true });
    copieCode(racine, neuf);
    const rapports = path.join(dossier, 'rapports');
    t = chrono();
    const rp = sh('bash', [path.join(neuf, 'deploy', 'reprise.sh'), archive, '--sans-systeme', '--yes', '--rapport', rapports], { env });
    const duree = t();
    const m = /^@@REPRISE (\d+) (\S+)$/m.exec(rp.stdout);
    const h1 = await enLigne(60);
    const nN = compter(neuf);
    const usersApres = JSON.parse(composeDe(neuf)('exec', '-T', 'app', 'node', 'scripts/admin.mjs', 'stats', '--json').stdout.trim().split('\n').pop()).users.total;
    const rapport = m ? fs.readFileSync(m[2], 'utf8') : '';
    res.etapes.reprise = { s: duree, rapportS: m ? Number(m[1]) : null, version: h1.version, notes: nN, comptes: { avant: usersAvant, apres: usersApres }, rapport: m?.[2] ? path.basename(m[2]) : null };
    res.rapportReprise = rapport;
    if (nN !== nR) res.problemes.push(`reprise : ${nN} notes au lieu de ${nR}`);
    if (usersApres !== usersAvant) res.problemes.push(`reprise : ${usersApres} comptes au lieu de ${usersAvant}`);
    if (!m) res.problemes.push('reprise : pas de ligne @@REPRISE');
    if (duree > 1800) res.problemes.push(`reprise : ${duree} s (> 30 min)`);
    const login2 = await requete('POST', '/api/auth/login', { corps: { username: 'julien', password: 'grimoire-demo' } });
    if (login2.status !== 200) res.problemes.push(`reprise : connexion ${login2.status}`);
    journal(`  reprise.sh : ${duree} s, ${nN} notes, ${usersApres} comptes, connexion ${login2.status}`);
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
  try { fs.writeFileSync(path.join(path.dirname(dossier || '/tmp/grimoire-repetition-sauvegarde'), 'repetition-sauvegarde.json'), sortie); } catch { /* facultatif */ }
  process.exit(r.ok ? 0 : 1);
}
