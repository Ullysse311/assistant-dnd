// Répétition réelle de la mise à jour sans coupure (2.13, SV1), avec le vrai Docker, le vrai Caddy et le vrai
// deploy/update.sh, dans un dossier à part (jamais /opt/grimoire). Lancée par la couche QA10 au niveau nuit quand
// GRIMOIRE_REPETITION_DOCKER=1, ou à la main : sudo node test/forge/lib/repetition-docker.mjs [--garder]
//
// Un dépôt git local tient les versions jouées (mode « git pull » d'update.sh ; le mode archive demande rsync et il est
// couvert par test/server/maj-bascule.test.js) : A = v2.12.0, B = ce dépôt (2.13), C = B + un numéro de version,
// D = une version cassée (le serveur ne démarre pas), E = de nouveau saine. Chaque version porte un Dockerfile de
// répétition (node_modules du dépôt copiés : ni apt ni npm dans la construction) ; Caddy sert grimoire.localhost avec
// son autorité locale. Pendant chaque étape, une sonde interroge /api/health par Caddy toutes les 100 ms, un client
// garde un flux temps réel ouvert (et le rouvre quand il se ferme), et une note est écrite chaque seconde.
// Étapes : 2.12 → B par l'update.sh de la 2.12 (redémarrage), B → C par bascule, retour, C de nouveau puis --terminer,
// D (cassée : repli puis retour à l'image précédente), E avec une fenêtre d'une minute fermée toute seule.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import https from 'node:https';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const DOMAINE = 'grimoire.localhost';
const DOCKERFILE = `# Dockerfile de répétition (test/forge/lib/repetition-docker.mjs) : node_modules du dépôt copiés, rien de téléchargé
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

const sh = (cmd, args, o = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...o });
  if (r.status !== 0 && !o.toleré) throw new Error(`${cmd} ${args.join(' ')} : ${r.stderr || r.stdout}`.slice(0, 2000));
  return r;
};
const portLibre = (port) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(port, '0.0.0.0', () => s.close(() => ok(true))); });
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/** Requête HTTPS vers Caddy (127.0.0.1:443, nom grimoire.localhost, certificat local accepté). */
function requete(methode, chemin, { corps, cookie, flux = false } = {}) {
  return new Promise((ok, ko) => {
    const donnees = corps ? JSON.stringify(corps) : null;
    const req = https.request({
      host: '127.0.0.1', port: 443, servername: DOMAINE, method: methode, path: chemin, rejectUnauthorized: false, timeout: 5000,
      headers: { host: DOMAINE, ...(cookie ? { cookie } : {}), ...(donnees ? { 'content-type': 'application/json', 'x-grimoire': '1' } : {}), ...(flux ? { accept: 'text/event-stream' } : {}) },
    }, (res) => {
      if (flux) { ok(res); return; }
      let t = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { t += d; });
      res.on('end', () => ok({ status: res.statusCode, texte: t, cookies: res.headers['set-cookie'] || [] }));
    });
    req.on('timeout', () => req.destroy(new Error('délai')));
    req.on('error', ko);
    if (donnees) req.write(donnees);
    req.end();
  });
}

/** Sonde, flux temps réel et écritures pendant une étape ; rend les chiffres de l'étape. */
function observer({ cookie, cid }) {
  const o = { sante: 0, echecs: 0, plusLongTrou: 0, versions: new Set(), flux: { fermetures: 0, hello: 0, plusLongTrou: 0 }, ecritures: { ok: 0, echecs: 0, ids: [] } };
  let actif = true;
  let dernierOk = Date.now();
  const sonde = (async () => {
    while (actif) {
      const t = Date.now();
      try {
        const r = await requete('GET', '/api/health');
        const j = JSON.parse(r.texte);
        if (r.status === 200 && j.ok) { o.sante++; o.versions.add(j.version); o.plusLongTrou = Math.max(o.plusLongTrou, t - dernierOk); dernierOk = t; } else o.echecs++;
      } catch { o.echecs++; }
      await attendre(100);
    }
  })();
  let fluxCourant = null;
  let fermeA = null;
  const ouvrir = async () => {
    while (actif) {
      try {
        const res = await requete('GET', `/api/campaigns/${cid}/events`, { cookie, flux: true });
        if (res.statusCode !== 200) throw new Error(`flux ${res.statusCode}`);
        fluxCourant = res;
        await new Promise((fini) => {
          res.setEncoding('utf8');
          res.on('data', (d) => { if (d.includes('event: hello')) { o.flux.hello++; if (fermeA) { o.flux.plusLongTrou = Math.max(o.flux.plusLongTrou, Date.now() - fermeA); fermeA = null; } } });
          res.on('end', fini); res.on('error', fini); res.on('close', fini);
        });
        if (actif) { o.flux.fermetures++; fermeA = fermeA ?? Date.now(); }
      } catch { fermeA = fermeA ?? Date.now(); }
      if (actif) await attendre(500);
    }
  };
  const flux = ouvrir();
  let n = 0;
  const ecrire = (async () => {
    while (actif) {
      try {
        const r = await requete('POST', `/api/campaigns/${cid}/entries`, { cookie, corps: { type: 'note', title: `Répétition ${Date.now()} ${n++}` } });
        if (r.status === 201) { o.ecritures.ok++; o.ecritures.ids.push(JSON.parse(r.texte).id); } else o.ecritures.echecs++;
      } catch { o.ecritures.echecs++; }
      await attendre(1000);
    }
  })();
  return async () => {
    actif = false;
    fluxCourant?.destroy();
    await Promise.all([sonde, flux, ecrire]);
    return { ...o, versions: [...o.versions] };
  };
}

/**
 * @param {{ racine: string, dossier?: string, journal?: (m: string) => void, garder?: boolean }} o
 * @returns {Promise<{ ok: boolean, etapes: any[], problemes: string[], sautee?: string }>}
 */
export async function repeter({ racine, dossier = '/tmp/grimoire-repetition', journal = (m) => console.log(m), garder = false }) {
  const problemes = [];
  if (process.getuid?.() !== 0) return { ok: true, etapes: [], problemes, sautee: 'il faut être root (update.sh)' };
  if (sh('docker', ['info'], { toleré: true }).status !== 0) return { ok: true, etapes: [], problemes, sautee: 'pas de démon Docker' };
  if (!(await portLibre(80)) || !(await portLibre(443))) return { ok: true, etapes: [], problemes, sautee: 'ports 80/443 occupés' };
  const etrangers = sh('docker', ['ps', '-a', '--filter', 'label=com.docker.compose.project=grimoire', '--format', '{{.Label "com.docker.compose.project.working_dir"}}']).stdout.split('\n').filter((d) => d && !d.startsWith(dossier));
  if (etrangers.length) return { ok: true, etapes: [], problemes, sautee: `un projet Docker « grimoire » existe déjà (${etrangers[0]})` };
  if (sh('git', ['-C', racine, 'rev-parse', '-q', '--verify', 'v2.12.0^{commit}'], { toleré: true }).status !== 0) return { ok: true, etapes: [], problemes, sautee: 'étiquette v2.12.0 absente' };

  fs.rmSync(dossier, { recursive: true, force: true });
  fs.mkdirSync(dossier, { recursive: true });
  // docker-compose.yml monte /var/lib/grimoire-essai/caddy (Docker crée le dossier s'il manque) : retiré à la fin s'il a été créé ici
  const essaiCree = !fs.existsSync('/var/lib/grimoire-essai');
  const travail = path.join(dossier, 'travail');
  const depot = path.join(dossier, 'depot.git');
  const R = path.join(dossier, 'opt', 'grimoire');
  const D = path.join(R, 'deploy');
  const bascule = path.join(dossier, 'bascule');
  const g = (...a) => sh('git', ['-C', travail, ...a]).stdout.trim();
  const tete = sh('git', ['-C', racine, 'rev-parse', 'HEAD']).stdout.trim();
  const modifie = sh('git', ['-C', racine, 'status', '--porcelain']).stdout.trim() !== '';
  journal(`Répétition dans ${dossier} : versions préparées depuis v2.12.0 et ${tete.slice(0, 8)}${modifie ? ' (avec les modifications non validées)' : ''}…`);
  sh('git', ['clone', '-q', '--no-checkout', racine, travail]);
  g('config', 'user.name', 'Répétition'); g('config', 'user.email', 'repetition@grimoire.local');
  g('checkout', '-q', '-b', 'repetition', 'v2.12.0');
  const versionner = (v, titre, modifier = () => {}) => {
    fs.writeFileSync(path.join(travail, 'deploy', 'Dockerfile'), DOCKERFILE);
    fs.writeFileSync(path.join(travail, '.dockerignore'), DOCKERIGNORE);
    const pj = path.join(travail, 'package.json');
    if (v) fs.writeFileSync(pj, fs.readFileSync(pj, 'utf8').replace(/"version": "[^"]+"/, `"version": "${v}"`));
    modifier();
    g('add', '-A'); g('commit', '-q', '-m', titre);
    return g('rev-parse', 'HEAD');
  };
  const A = versionner(null, 'A : v2.12.0');
  g('checkout', '-q', tete, '--', '.');
  // l'arbre de travail tel qu'il est (modifications non validées comprises) : c'est lui qu'on répète
  const lister = (...o) => sh('git', ['-C', racine, 'ls-files', '-z', ...o]).stdout.split('\0').filter(Boolean);
  for (const f of lister('-d')) fs.rmSync(path.join(travail, f), { force: true });
  for (const f of new Set([...lister('-m'), ...lister('-o', '--exclude-standard')])) {
    if (!fs.existsSync(path.join(racine, f))) continue;
    fs.mkdirSync(path.dirname(path.join(travail, f)), { recursive: true });
    fs.copyFileSync(path.join(racine, f), path.join(travail, f));
  }
  const B = versionner('2.13.0-repetition', 'B : ce dépôt');
  const C = versionner('2.13.1-repetition', 'C');
  const index = path.join(travail, 'server', 'index.js');
  const sain = fs.readFileSync(index, 'utf8');
  const Dc = versionner('2.13.2-cassee', 'D : cassée', () => fs.writeFileSync(index, `throw new Error('version cassée (répétition)');\n${sain}`));
  const E = versionner('2.13.3-repetition', 'E', () => fs.writeFileSync(index, sain));
  sh('git', ['init', '-q', '--bare', depot]);
  const publier = (sha) => g('push', '-q', '--force', depot, `${sha}:refs/heads/repetition`);
  publier(A);
  sh('git', ['clone', '-q', '-b', 'repetition', depot, R]);
  journal('Copie de node_modules et données de démo (code 2.12.0)…');
  sh('cp', ['-a', path.join(racine, 'node_modules'), path.join(R, 'node_modules')]);
  fs.mkdirSync(path.join(D, 'data'), { recursive: true });
  sh(process.execPath, ['scripts/dev-seed.mjs', '--reset'], { cwd: R, env: { ...process.env, DATA_DIR: path.join(D, 'data'), LOG_LEVEL: 'warn' } });
  sh('chown', ['-R', '1000:1000', path.join(D, 'data')]);
  fs.writeFileSync(path.join(D, '.env'), [
    `DOMAIN=${DOMAINE}`, `BASE_URL=https://${DOMAINE}`, `ACME_EMAIL=admin@${DOMAINE}`, 'APP_UID=1000', 'APP_GID=1000',
    `BACKUP_DIR=${path.join(dossier, 'sauvegardes')}`, 'VAPID_AUTO=0', 'ALERTS=0', 'UPDATE_RETURN_MINUTES=5', '',
  ].join('\n'));
  const compose = (...a) => sh('docker', ['compose', '--project-directory', D, '-f', path.join(D, 'docker-compose.yml'), '--env-file', path.join(D, '.env'), ...a]);
  const nettoyer = () => {
    journal('Nettoyage (conteneurs, images, volumes, minuterie de la répétition)…');
    sh('pkill', ['-f', path.join(bascule, 'terminer.sh')], { toleré: true });
    sh('pkill', ['-f', `${D}/update.sh`], { toleré: true });
    sh('docker', ['compose', '--project-directory', D, '-f', path.join(D, 'docker-compose.yml'), '--env-file', path.join(D, '.env'), '--profile', 'bascule', 'down', '-v', '--remove-orphans', '-t', '5'], { toleré: true });
    for (const t of ['latest', 'precedente']) sh('docker', ['image', 'rm', '-f', `grimoire-app:${t}`], { toleré: true });
    sh('docker', ['image', 'prune', '-f', '--filter', 'label=org.grimoire.repetition=1'], { toleré: true });
    fs.rmSync(dossier, { recursive: true, force: true });
    if (essaiCree) fs.rmSync('/var/lib/grimoire-essai', { recursive: true, force: true });
  };
  // interrompue (Ctrl-C, arrêt de la Forge) : on range quand même
  const interrompre = () => { if (!garder) nettoyer(); process.exit(130); };
  process.once('SIGINT', interrompre); process.once('SIGTERM', interrompre);
  const etapes = [];
  let obs = null;
  try {
    journal('Installation de la 2.12.0 (docker compose up -d --build)…');
    compose('up', '-d', '--build');
    let pret = false;
    for (let i = 0; i < 120 && !pret; i++) { try { pret = (await requete('GET', '/api/health')).status === 200; } catch { /* démarrage */ } if (!pret) await attendre(1000); }
    if (!pret) throw new Error('la 2.12.0 ne répond pas par Caddy');
    const login = await requete('POST', '/api/auth/login', { corps: { username: 'julien', password: 'grimoire-demo' } });
    const cookie = login.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('gdg_session='));
    if (!cookie) throw new Error(`connexion refusée (${login.status})`);
    const cid = JSON.parse((await requete('GET', '/api/campaigns', { cookie })).texte).items[0].id;

    const env = { ...process.env, GRIMOIRE_MODE: 'docker', GRIMOIRE_BASCULE_DIR: bascule };
    const update = (args, envPlus = {}) => new Promise((ok) => {
      const p = spawn('bash', [path.join(D, 'update.sh'), ...args], { env: { ...env, ...envPlus }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
      p.on('close', (code) => ok({ code, out }));
    });
    const versionApp = () => { try { return compose('exec', '-T', 'app', 'node', '-e', "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>console.log(j.version))").stdout.trim(); } catch { return null; } };
    const relais = () => compose('--profile', 'bascule', 'ps', '-q', 'relais').stdout.trim();
    /** Joue une étape avec la sonde, le flux et les écritures. */
    const etape = async (nom, faire, attendu) => {
      journal(`▶ ${nom}`);
      const t0 = Date.now();
      obs = observer({ cookie, cid });
      const r = await faire();
      await attendre(attendu.apres ?? 3000);
      const m = await obs();
      obs = null;
      const e = { nom, code: r.code, secondes: Math.round((Date.now() - t0) / 1000), echecsSante: m.echecs, reponsesSante: m.sante, plusLongTrouMs: m.plusLongTrou, versions: m.versions,
        flux: m.flux, ecritures: { ok: m.ecritures.ok, echecs: m.ecritures.echecs }, versionApp: versionApp(), relais: !!relais(), ids: m.ecritures.ids };
      etapes.push(e);
      journal(`  code ${e.code}, ${e.secondes} s ; santé : ${e.reponsesSante} réponses, ${e.echecsSante} échecs, plus long trou ${e.plusLongTrouMs} ms ; versions vues ${e.versions.join(', ')} ; flux : ${e.flux.fermetures} fermeture(s), reconnecté en ${e.flux.plusLongTrou} ms au plus ; écritures ${e.ecritures.ok} ok / ${e.ecritures.echecs} échecs ; app = ${e.versionApp}${e.relais ? ' ; relais en marche' : ''}`);
      if (attendu.code != null && e.code !== attendu.code) problemes.push(`${nom} : code ${e.code} au lieu de ${attendu.code}\n${r.out.slice(-1500)}`);
      if (attendu.sansCoupure && (e.echecsSante || e.ecritures.echecs)) problemes.push(`${nom} : ${e.echecsSante} échec(s) de santé et ${e.ecritures.echecs} écriture(s) refusée(s) pendant une bascule sans coupure`);
      if (attendu.app && e.versionApp !== attendu.app) problemes.push(`${nom} : app en ${e.versionApp} au lieu de ${attendu.app}`);
      if (attendu.relais != null && e.relais !== attendu.relais) problemes.push(`${nom} : relais ${e.relais ? 'présent' : 'absent'}`);
      if (attendu.motif && !attendu.motif.test(r.out)) problemes.push(`${nom} : sortie inattendue\n${r.out.slice(-1500)}`);
      return { ...e, out: r.out };
    };
    await etape('2.12.0 → 2.13.0 par l’update.sh de la 2.12 (redémarrage)', () => { publier(B); return update(['--yes', '--no-backup']); }, { code: 0, app: '2.13.0-repetition', relais: false, motif: /Redémarrage…/ });
    await etape('2.13.0 → 2.13.1 : bascule sans coupure, fenêtre de retour', () => { publier(C); return update(['--yes', '--no-backup']); }, { code: 0, sansCoupure: true, app: '2.13.0-repetition', relais: true, motif: /Retour instantané possible pendant 5 min/ });
    await etape('retour instantané (--retour)', () => update(['--retour']), { code: 0, sansCoupure: true, app: '2.13.0-repetition', relais: false });
    await etape('2.13.0 → 2.13.1 de nouveau, puis --terminer', async () => {
      const a = await update(['--yes', '--no-backup']);
      if (a.code !== 0) return a;
      const b = await update(['--terminer']);
      return { code: b.code, out: a.out + b.out };
    }, { code: 0, sansCoupure: true, app: '2.13.1-repetition', relais: false, motif: /Fenêtre de retour fermée/ });
    await etape('version cassée : repli sur la méthode habituelle, puis retour à l’image précédente', () => { publier(Dc); return update(['--yes', '--no-backup'], { HEALTH_TIMEOUT: '45' }); }, { code: 1, app: '2.13.1-repetition', relais: false, motif: /Bascule sans coupure impossible[\s\S]*Retour à l'image précédente/ });
    fs.appendFileSync(path.join(D, '.env'), 'UPDATE_RETURN_MINUTES=1\n');
    await etape('2.13.1 → 2.13.3, fenêtre d’une minute fermée toute seule', async () => {
      publier(E);
      const a = await update(['--yes', '--no-backup']);
      // fin automatique (minuterie systemd, sinon processus détaché) : on attend qu'elle passe
      for (let i = 0; i < 150 && relais(); i++) await attendre(1000);
      return a;
    }, { code: 0, sansCoupure: true, app: '2.13.3-repetition', relais: false, apres: 5000 });
    // aucune écriture acceptée n'est perdue (base partagée par les deux versions)
    const require = createRequire(path.join(racine, 'package.json'));
    const Database = require('better-sqlite3');
    const db = new Database(path.join(D, 'data', 'grimoire.db'), { readonly: true });
    const ids = etapes.flatMap((e) => e.ids);
    const trouves = ids.filter((id) => db.prepare('SELECT 1 FROM entries WHERE id = ?').get(id)).length;
    db.close();
    journal(`Écritures acceptées pendant la répétition : ${ids.length}, retrouvées dans la base : ${trouves}.`);
    if (trouves !== ids.length) problemes.push(`${ids.length - trouves} écriture(s) acceptée(s) introuvable(s) dans la base`);
    for (const e of etapes) delete e.ids;
    etapes.push({ nom: 'écritures retrouvées', acceptees: ids.length, retrouvees: trouves });
  } catch (e) {
    if (obs) await obs();
    problemes.push(`répétition interrompue : ${e.message}`);
  } finally {
    process.off('SIGINT', interrompre); process.off('SIGTERM', interrompre);
    if (!garder) nettoyer();
  }
  return { ok: problemes.length === 0, etapes, problemes };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const r = await repeter({ racine, garder: process.argv.includes('--garder') });
  if (r.sautee) console.log(`Répétition sautée : ${r.sautee}`);
  for (const p of r.problemes) console.log(`PROBLÈME ${p}`);
  console.log(JSON.stringify(r.etapes, null, 1));
  process.exit(r.ok ? 0 : 1);
}
