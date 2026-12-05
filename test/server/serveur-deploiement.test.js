// Déploiement depuis l'ordinateur (scripts/serveur.mjs et scripts/serveur-distant.sh) : configuration, API OVH,
// lecture de l'archive, plan, déroulement complet avec un faux serveur et un faux OVH, partie serveur en bash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Arret, lireConfig, identifiantsOvh, signatureOvh, clientOvh, comparerVersions, lireArchive, planDeploiement,
  creerContexte, deployer, copierSauvegarde, commandeDistante, horodatage, sha256, lireEtat, afficherEtat,
} from '../../scripts/serveur.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VPS = 'vps-test.vps.ovh.net';
const CONFIG = { hote: '203.0.113.10', utilisateur: 'claude', cle: '~/.ssh/claude_admin', domaine: 'grimoire.exemple.fr', ovh: { vps: VPS } };
const BK = '/var/backups/grimoire/manuelle/grimoire-20261205-120000.tar.gz';

// ---------------------------------------------------------------- archives .tar.gz fabriquées à la main (format ustar)
function entete(nom, taille, type = '0') {
  const h = Buffer.alloc(512);
  h.write(nom.slice(0, 100), 0, 'utf8');
  h.write('0000644\0', 100, 'latin1');
  h.write('0000000\0', 108, 'latin1');
  h.write('0000000\0', 116, 'latin1');
  h.write(`${taille.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
  h.write('00000000000\0', 136, 'latin1');
  h.write('        ', 148, 'latin1');
  h.write(type, 156, 'latin1');
  h.write('ustar\0', 257, 'latin1');
  h.write('00', 263, 'latin1');
  let somme = 0;
  for (const b of h) somme += b;
  h.write(`${somme.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}
function enregistrementPax(cle, valeur) {
  const corps = ` ${cle}=${valeur}\n`;
  let n = corps.length + 1;
  while (String(n).length + corps.length !== n) n = String(n).length + corps.length;
  return `${n}${corps}`;
}
function tarGz(entrees) {
  const blocs = [];
  for (const { nom, contenu = '', type = '0' } of entrees) {
    const d = Buffer.from(contenu);
    blocs.push(entete(nom, d.length, type), d, Buffer.alloc((512 - (d.length % 512)) % 512));
  }
  blocs.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocs));
}
const archiveGrimoire = (version = '2.0.2', racine = `grimoire-v${version}`) => tarGz([
  { nom: '', contenu: enregistrementPax('comment', 'commit factice'), type: 'g' },
  { nom: `${racine}/`, type: '5' },
  { nom: `${racine}/package.json`, contenu: JSON.stringify({ name: 'grimoire-de-la-guilde', version }) },
  { nom: `${racine}/deploy/update.sh`, contenu: '#!/usr/bin/env bash\n' },
  { nom: `${racine}/deploy/docker-compose.yml`, contenu: 'name: grimoire\n' },
  { nom: `${racine}/node_modules/x/package.json`, contenu: '{"version":"9.9.9"}' },
]);

// ---------------------------------------------------------------- faux serveur, faux OVH
const ETAT = (o = {}) => ['@@ETAT', ...Object.entries({
  hote: 'vps-test', racine_ok: '1', version_code: '2.0.1', mode: 'docker', sante: 'healthy', version_service: '2.0.1',
  domaine: 'grimoire.exemple.fr', sauvegardes: '/var/backups/grimoire',
  derniere_sauvegarde: '/var/backups/grimoire/quotidienne/grimoire-20261205-033002.tar.gz', derniere_sauvegarde_date: '2026-12-05T02:30:02Z',
  hors_serveur: '0', disque_libre: String(60 * 1024 ** 3), maj_en_cours: '0', redemarrage_requis: '0', ...o,
}).map(([k, v]) => `${k}=${v}`)].join('\n');

function fauxSsh(ordre, scenario = {}) {
  const commandes = [];
  return {
    commandes,
    async lancer(commande, opts = {}) {
      commandes.push(commande);
      if (commande.startsWith('mkdir -p grimoire-maj')) {
        ordre.push('ssh envoi');
        const morceaux = [];
        for await (const m of opts.entree) morceaux.push(m);
        scenario.recu = Buffer.concat(morceaux);
        const nom = /grimoire-maj\/([\w.+-]+\.tar\.gz) &&/.exec(commande)[1];
        return { code: 0, stdout: `${scenario.empreinteRecue ?? sha256(scenario.recu)}  grimoire-maj/${nom}\n/home/claude/grimoire-maj/${nom}\n`, stderr: '' };
      }
      const mode = /bash -s -- (\w+)/.exec(commande)?.[1];
      ordre.push(`ssh ${mode}`);
      assert.equal(opts.entree, 'SCRIPT', 'la partie serveur est envoyée sur l’entrée standard');
      const r = (scenario[mode] ?? (() => ({ code: 2, stderr: `mode ${mode} non prévu` })))(commande);
      if (opts.surLigne) for (const l of r.lignes ?? []) opts.surLigne(l);
      if (opts.versFichier) {
        fs.writeFileSync(opts.versFichier, r.contenu);
        return { code: 0, stdout: '', stderr: '', sha256: sha256(r.contenuAnnonce ?? r.contenu), octets: r.contenu.length };
      }
      return { code: 0, stdout: '', stderr: '', ...r };
    },
  };
}
function fauxOvh(ordre, { instantane = null, etatsTache = ['doing', 'done'] } = {}) {
  let snap = instantane;
  const etats = [...etatsTache];
  return {
    async get(c) {
      ordre.push(`GET ${c}`);
      if (c === '/auth/currentCredential') return { status: 200, data: { expiration: '2027-01-04T11:20:34+01:00' } };
      if (c === `/vps/${VPS}`) return { status: 200, data: { displayName: 'Grimoire', state: 'running' } };
      if (c === `/vps/${VPS}/option`) return { status: 200, data: ['automatedBackup', 'snapshot'] };
      if (c === `/vps/${VPS}/snapshot`) return snap ? { status: 200, data: snap } : { status: 404, data: { message: 'The requested object (snapshot) does not exist' } };
      if (c.startsWith(`/vps/${VPS}/tasks/`)) return { status: 200, data: { state: etats.shift() ?? 'done' } };
      return { status: 404, data: null };
    },
    async post(c, corps) {
      ordre.push(`POST ${c}`);
      snap = { creationDate: '2026-12-05T12:05:00+01:00', description: corps.description };
      return { status: 200, data: { id: 42, state: 'todo' } };
    },
    async del(c) {
      ordre.push(`DELETE ${c}`);
      snap = null;
      return { status: 200, data: { id: 41, state: 'todo' } };
    },
  };
}
function banc({ scenario = {}, ovh = {}, config = {}, versionPublique = '2.0.2', confirmer } = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-deploiement-'));
  const ordre = [];
  const journal = [];
  let horloge = Date.parse('2026-12-05T11:00:00Z');
  const ssh = fauxSsh(ordre, scenario);
  const conf = { ...lireConfig(JSON.stringify(CONFIG)), sauvegardes: path.join(dossier, 'sauvegardes'), ...config };
  const ctx = creerContexte(conf, {
    log: { info: (m) => journal.push(`==> ${m}`), ok: (m) => journal.push(`OK ${m}`), warn: (m) => journal.push(`ATTENTION ${m}`), brut: (m) => journal.push(m) },
    ssh,
    ovh: ovh === null ? null : fauxOvh(ordre, ovh),
    fetch: async () => { ordre.push('https health'); return { ok: true, status: 200, json: async () => ({ ok: true, version: versionPublique }) }; },
    maintenant: () => horloge,
    attendre: async (ms) => { horloge += ms; },
    confirmer: confirmer ?? (async () => { throw new Arret('hors terminal', 3); }),
    script: () => 'SCRIPT',
  });
  const archive = path.join(dossier, 'grimoire-v2.0.2.tar.gz');
  fs.writeFileSync(archive, archiveGrimoire());
  return { ctx, ordre, journal, ssh, scenario, archive, dossier };
}
const contenuBk = Buffer.from('sauvegarde factice du serveur');
const scenarioReussi = (o = {}) => ({
  etat: () => ({ stdout: ETAT() }),
  lancer: () => ({ lignes: ['@@JOURNAL /var/log/grimoire-maj-20261205-110000.log', '==> Sauvegarde avant mise à jour…', 'OK   Grimoire de la Guilde 2.0.2 en service.', `Sauvegarde d'avant mise à jour : ${BK}`, '@@FIN 0'] }),
  sauvegarde: () => ({ stdout: `@@SAUVEGARDE ${contenuBk.length} ${sha256(contenuBk)} ${BK}\n` }),
  lire: () => ({ contenu: contenuBk }),
  ...o,
});
const modifiants = (ordre) => ordre.filter((e) => /^(POST|DELETE) |^ssh (envoi|lancer)$/.test(e));

// ---------------------------------------------------------------- configuration et outils
test('configuration : champs obligatoires, valeurs par défaut, ~ développé, caractères refusés', () => {
  const c = lireConfig(JSON.stringify(CONFIG), 'conf.json');
  assert.equal(c.port, 22);
  assert.equal(c.racine, '/opt/grimoire');
  assert.equal(c.ssh, 'ssh');
  assert.equal(c.sauvegardes, null);
  assert.equal(c.cle, path.join(os.homedir(), '.ssh/claude_admin'));
  assert.equal(c.ovh.conf, path.join(os.homedir(), '.ovh.conf'));
  assert.equal(lireConfig(JSON.stringify({ ...CONFIG, ovh: undefined })).ovh, null);
  assert.throws(() => lireConfig('{"hote":"x"}', 'conf.json'), (e) => e instanceof Arret && e.code === 2 && /utilisateur, cle, domaine/.test(e.message));
  assert.throws(() => lireConfig(JSON.stringify({ ...CONFIG, hote: '-oProxyCommand=x' })), /hote/);
  assert.throws(() => lireConfig(JSON.stringify({ ...CONFIG, utilisateur: 'claude; rm' })), /utilisateur/);
  assert.throws(() => lireConfig(JSON.stringify({ ...CONFIG, racine: '/opt/../etc' })), /racine/);
  assert.throws(() => lireConfig(JSON.stringify({ ...CONFIG, ovh: { vps: 'a b' } })), /ovh\.vps/);
  assert.throws(() => lireConfig('pas du json'), /JSON illisible/);
});

test('.ovh.conf : format de python-ovh (BOM, CRLF, commentaires) ; les erreurs ne citent jamais les secrets', () => {
  const texte = '\uFEFF; jeton Claude\r\n[default]\r\nendpoint=ovh-eu\r\n\r\n[ovh-eu]\r\napplication_key = AK-123\r\napplication_secret=TRES-SECRET\r\nconsumer_key=CK-456\r\n';
  assert.deepEqual(identifiantsOvh(texte), { base: 'https://eu.api.ovh.com/1.0', ak: 'AK-123', as: 'TRES-SECRET', ck: 'CK-456' });
  assert.throws(() => identifiantsOvh('[default]\nendpoint=ovh-eu\n[ovh-eu]\napplication_secret=TRES-SECRET\n'), (e) => /application_key, consumer_key/.test(e.message) && !e.message.includes('TRES-SECRET'));
  assert.throws(() => identifiantsOvh('[default]\nendpoint=ovh-mars\n'), /endpoint inconnu/);
});

test('API OVH : signature $1$ (vecteur connu), heure du serveur demandée une fois, corps JSON signé', async () => {
  assert.equal(signatureOvh({
    secret: 'SECRET-APP', consommateur: 'CONSO-KEY', methode: 'POST', url: 'https://eu.api.ovh.com/1.0/vps/vps-test.vps.ovh.net/createSnapshot',
    corps: '{"description":"essai"}', horodatage: '1764932400',
  }), '$1$6ef14357017d17ca986a864bde19989747c46d86');
  const requetes = [];
  const fetch = async (url, opts = {}) => {
    requetes.push({ url, ...opts });
    if (url.endsWith('/auth/time')) return { ok: true, status: 200, text: async () => '1764932410' };
    return { ok: true, status: 200, text: async () => '{"id":7}' };
  };
  const ovh = clientOvh({ base: 'https://eu.api.ovh.com/1.0', ak: 'AK', as: 'SECRET-APP', ck: 'CONSO-KEY' }, { fetch, maintenant: () => 1764932400_000 });
  assert.deepEqual(await ovh.post(`/vps/${VPS}/createSnapshot`, { description: 'essai' }), { status: 200, data: { id: 7 } });
  await ovh.get('/me');
  assert.equal(requetes.filter((r) => r.url.endsWith('/auth/time')).length, 1);
  const post = requetes.find((r) => r.method === 'POST');
  assert.equal(post.headers['X-Ovh-Timestamp'], '1764932410', 'décalage avec l’heure d’OVH appliqué');
  assert.equal(post.body, '{"description":"essai"}');
  assert.equal(post.headers['Content-Type'], 'application/json');
  assert.equal(post.headers['X-Ovh-Signature'], signatureOvh({ secret: 'SECRET-APP', consommateur: 'CONSO-KEY', methode: 'POST', url: post.url, corps: post.body, horodatage: '1764932410' }));
  assert.ok(!Object.values(post.headers).includes('SECRET-APP'), 'le secret ne part jamais en clair');
});

test('versions, horodatage, commande distante (sudo, guillemets)', () => {
  assert.equal(comparerVersions('2.0.2', '2.0.1'), 1);
  assert.equal(comparerVersions('v2.0.1', '2.0.1'), 0);
  assert.equal(comparerVersions('1.10.0', '1.9.9'), 1);
  assert.equal(comparerVersions('2.0.0', '2.0.1-rc1'), -1);
  assert.equal(horodatage(Date.parse('2026-12-05T09:08:07Z')), '20261205-090807');
  const c = lireConfig(JSON.stringify(CONFIG));
  assert.equal(commandeDistante(c, 'lancer', "/home/claude/a'b.tar.gz"), `sudo -n bash -s -- lancer '/opt/grimoire' '/home/claude/a'\\''b.tar.gz'`);
  assert.equal(commandeDistante({ ...c, utilisateur: 'root' }, 'etat'), `bash -s -- etat '/opt/grimoire'`);
  assert.deepEqual(lireEtat('bruit\n@@ETAT\nsante=healthy\nversion_service=2.0.1\n'), { sante: 'healthy', version_service: '2.0.1' });
  assert.equal(lireEtat('rien'), null);
});

test('archive : version lue sans dépendance (en-têtes pax, nom long), archive tronquée ou étrangère refusée', () => {
  assert.deepEqual(lireArchive(archiveGrimoire('2.0.2')), { racine: 'grimoire-v2.0.2', version: '2.0.2', fichiers: 4 });
  const long = `grimoire-${'x'.repeat(120)}`;
  const avecPax = tarGz([
    { nom: 'PaxHeaders/package.json', contenu: enregistrementPax('path', `${long}/package.json`), type: 'x' },
    { nom: 'tronque/package.json', contenu: '{"version":"3.1.4"}' },
    { nom: 'PaxHeaders/update.sh', contenu: enregistrementPax('path', `${long}/deploy/update.sh`), type: 'x' },
    { nom: 'tronque/update.sh', contenu: '#!' },
    { nom: 'PaxHeaders/docker-compose.yml', contenu: enregistrementPax('path', `${long}/deploy/docker-compose.yml`), type: 'x' },
    { nom: 'tronque/docker-compose.yml', contenu: '' },
  ]);
  assert.deepEqual(lireArchive(avecPax), { racine: long, version: '3.1.4', fichiers: 3 });
  const complete = archiveGrimoire();
  assert.throws(() => lireArchive(complete.subarray(0, complete.length - 40)), /illisible ou incomplète/);
  assert.throws(() => lireArchive(Buffer.from('PK\u0003\u0004 un zip')), /illisible ou incomplète/);
  assert.throws(() => lireArchive(tarGz([{ nom: 'autre/package.json', contenu: '{"version":"1.0.0"}' }])), /deploy\/update\.sh introuvable/);
  assert.throws(() => lireArchive(tarGz([{ nom: 'README.md', contenu: 'x' }])), /package\.json introuvable/);
});

test('archive : une vraie archive git du dépôt est reconnue', { skip: !fs.existsSync(path.join(ROOT, '.git')) && 'pas de dépôt git' }, () => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-archive-')), 'a.tar.gz');
  const r = spawnSync('git', ['archive', '--format=tar.gz', '--prefix=grimoire-essai/', '-o', tmp, 'HEAD'], { cwd: ROOT });
  if (r.status !== 0) return;
  const pkg = JSON.parse(spawnSync('git', ['show', 'HEAD:package.json'], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const info = lireArchive(fs.readFileSync(tmp));
  assert.equal(info.racine, 'grimoire-essai');
  assert.equal(info.version, pkg.version);
});

test('plan : version plus ancienne, mise à jour en cours, disque plein, instantané existant, option absente', () => {
  const config = lireConfig(JSON.stringify(CONFIG));
  const archive = { version: '2.0.2', fichier: 'grimoire-v2.0.2.tar.gz' };
  const ovh = { instantane: { existe: false }, optionInstantane: true };
  const etat = lireEtat(ETAT());
  const ok = planDeploiement({ config, etat, archive, ovh });
  assert.deepEqual(ok.erreurs, []);
  assert.equal(ok.etapes.length, 4);
  assert.match(ok.etapes[0], /Instantané OVH/);
  assert.match(planDeploiement({ config, etat, archive: { ...archive, version: '2.0.0' }, ovh }).erreurs.join(), /--version-anterieure/);
  assert.deepEqual(planDeploiement({ config, etat, archive: { ...archive, version: '2.0.0' }, ovh, options: { 'version-anterieure': true } }).erreurs, []);
  assert.match(planDeploiement({ config, etat, archive: { ...archive, version: '2.0.1' }, ovh }).avertissements.join(), /reconstruite/);
  assert.match(planDeploiement({ config, etat: lireEtat(ETAT({ maj_en_cours: '1' })), archive, ovh }).erreurs.join(), /déjà en cours/);
  assert.match(planDeploiement({ config, etat: lireEtat(ETAT({ disque_libre: String(1024 ** 3) })), archive, ovh }).erreurs.join(), /2 Go/);
  const existant = { ...ovh, instantane: { existe: true, date: '2026-11-30T10:00:00+01:00', description: 'ancien' } };
  assert.match(planDeploiement({ config, etat, archive, ovh: existant }).erreurs.join(), /--remplacer-instantane/);
  const remplace = planDeploiement({ config, etat, archive, ovh: existant, options: { 'remplacer-instantane': true } });
  assert.deepEqual(remplace.erreurs, []);
  assert.match(remplace.etapes[0], /irréversible/);
  assert.deepEqual(planDeploiement({ config, etat, archive, ovh: existant, options: { 'sans-instantane': true } }).erreurs, []);
  assert.match(planDeploiement({ config, etat, archive, ovh: { ...ovh, optionInstantane: false } }).erreurs.join(), /option « instantané »/);
  const sansOvh = planDeploiement({ config: { ...config, ovh: null }, etat, archive, ovh: null });
  assert.equal(sansOvh.instantane, false);
  assert.match(sansOvh.avertissements.join(), /pas d’instantané/);
});

// ---------------------------------------------------------------- déroulement complet (faux serveur, faux OVH)
test('deployer : instantané, envoi vérifié, update.sh suivi en direct, contrôle public, copie de la sauvegarde, dans cet ordre', async () => {
  const b = banc({ scenario: scenarioReussi() });
  const r = await deployer(b.ctx, b.archive, { oui: true });
  const etapes = b.ordre.filter((e) => !e.startsWith('GET /vps/vps-test.vps.ovh.net/tasks'));
  assert.deepEqual(etapes, [
    'ssh etat', 'GET /auth/currentCredential', `GET /vps/${VPS}`, `GET /vps/${VPS}/option`, `GET /vps/${VPS}/snapshot`,
    `POST /vps/${VPS}/createSnapshot`, `GET /vps/${VPS}/snapshot`,
    'ssh envoi', 'ssh lancer', 'https health', 'ssh sauvegarde', 'ssh lire',
  ]);
  assert.ok(b.ordre.includes(`GET /vps/${VPS}/tasks/42`), 'la fin de la tâche OVH est attendue');
  assert.deepEqual(b.scenario.recu, fs.readFileSync(b.archive), 'l’archive envoyée est celle du disque');
  assert.match(b.ssh.commandes.find((c) => c.includes(' lancer ')), /lancer '\/opt\/grimoire' '\/home\/claude\/grimoire-maj\/grimoire-v2\.0\.2\.tar\.gz' '\d{8}-\d{6}'$/);
  assert.equal(r.instantane.description, 'Avant Grimoire 2.0.2 (2026-12-05 11:00 UTC)');
  assert.equal(r.sauvegarde, BK);
  assert.deepEqual(fs.readFileSync(path.join(b.dossier, 'sauvegardes', 'grimoire-20261205-120000.tar.gz')), contenuBk);
  assert.ok(b.journal.includes('   │ OK   Grimoire de la Guilde 2.0.2 en service.'), 'le journal d’update.sh est affiché');
  assert.ok(b.journal.some((l) => l.includes('restore.sh') && l.includes(BK)), 'le bilan donne la commande de retour arrière des données');
  assert.ok(!b.journal.some((l) => l.includes('@@')), 'les lignes repères ne sont pas affichées');
});

test('deployer --essai, refus hors terminal et réponse autre que OUI : rien n’est modifié', async () => {
  const e = banc({ scenario: scenarioReussi() });
  const r = await deployer(e.ctx, e.archive, { essai: true });
  assert.equal(r.essai, true);
  assert.deepEqual(modifiants(e.ordre), []);
  const t = banc({ scenario: scenarioReussi() });
  await assert.rejects(deployer(t.ctx, t.archive, {}), (err) => err.code === 3);
  assert.deepEqual(modifiants(t.ordre), []);
  const n = banc({ scenario: scenarioReussi(), confirmer: async () => false });
  await assert.rejects(deployer(n.ctx, n.archive, {}), (err) => err.code === 3 && /Annulé/.test(err.message));
  assert.deepEqual(modifiants(n.ordre), []);
  const o = banc({ scenario: scenarioReussi(), confirmer: async (q) => /OUI/.test(q) });
  await deployer(o.ctx, o.archive, {});
  assert.ok(o.ordre.includes('ssh lancer'));
});

test('deployer : instantané existant (supprimé seulement avec --remplacer-instantane), tâche OVH en échec', async () => {
  const instantane = { creationDate: '2026-11-30T10:00:00+01:00', description: 'ancien' };
  const a = banc({ scenario: scenarioReussi(), ovh: { instantane } });
  await assert.rejects(deployer(a.ctx, a.archive, { oui: true }), /rien n’a été modifié/);
  assert.deepEqual(modifiants(a.ordre), []);
  const b = banc({ scenario: scenarioReussi(), ovh: { instantane, etatsTache: ['done', 'doing', 'done'] } });
  await deployer(b.ctx, b.archive, { oui: true, 'remplacer-instantane': true });
  assert.deepEqual(modifiants(b.ordre), [`DELETE /vps/${VPS}/snapshot`, `POST /vps/${VPS}/createSnapshot`, 'ssh envoi', 'ssh lancer']);
  const c = banc({ scenario: scenarioReussi(), ovh: { etatsTache: ['doing', 'error'] } });
  await assert.rejects(deployer(c.ctx, c.archive, { oui: true }), /instantané » a échoué/);
  assert.ok(!c.ordre.includes('ssh envoi'), 'rien n’est envoyé au serveur si l’instantané échoue');
  const d = banc({ scenario: scenarioReussi(), ovh: null, config: { ovh: null } });
  await deployer(d.ctx, d.archive, { oui: true });
  assert.deepEqual(modifiants(d.ordre), ['ssh envoi', 'ssh lancer']);
});

test('deployer : archive mal reçue, update.sh en échec, connexion coupée, version publique inattendue', async () => {
  const a = banc({ scenario: scenarioReussi({}), ovh: null, config: { ovh: null } });
  a.scenario.empreinteRecue = '0'.repeat(64);
  await assert.rejects(deployer(a.ctx, a.archive, { oui: true }), /empreinte différente/);
  assert.ok(!a.ordre.includes('ssh lancer'));

  const echec = scenarioReussi({ lancer: () => ({ lignes: ['@@JOURNAL /var/log/grimoire-maj-x.log', 'ATTENTION La nouvelle version ne répond pas.', `ATTENTION Si des données semblent abîmées : sudo /opt/grimoire/deploy/restore.sh ${BK}`, '@@FIN 1'] }) });
  const b = banc({ scenario: echec, ovh: null, config: { ovh: null }, versionPublique: '2.0.1' });
  await assert.rejects(deployer(b.ctx, b.archive, { oui: true }), /update\.sh a échoué \(code 1\)/);
  assert.ok(b.ordre.includes('ssh lire'), 'la sauvegarde d’avant mise à jour est copiée même en cas d’échec');
  assert.ok(b.journal.some((l) => /Version : 2\.0\.1 → 2\.0\.1/.test(l)), 'le bilan dit quelle version tourne');

  const coupe = scenarioReussi({ lancer: () => ({ code: 255, stderr: 'Connection reset', lignes: ['@@JOURNAL /var/log/grimoire-maj-x.log', '==> Construction…'] }) });
  const c = banc({ scenario: coupe, ovh: null, config: { ovh: null } });
  await assert.rejects(deployer(c.ctx, c.archive, { oui: true }), /continue sur le serveur.*suivre/);

  const d = banc({ scenario: scenarioReussi(), ovh: null, config: { ovh: null }, versionPublique: '2.0.1' });
  await assert.rejects(deployer(d.ctx, d.archive, { oui: true }), /ne donne pas la 2\.0\.2/);
  assert.ok(d.ordre.filter((e) => e === 'https health').length > 3, 'le contrôle public insiste avant de conclure');
  assert.ok(d.ordre.includes('ssh lire'));
});

test('sauvegarde : déjà copiée (rien n’est retéléchargé), copie abîmée jetée', async () => {
  const a = banc({ scenario: scenarioReussi() });
  fs.mkdirSync(a.ctx.config.sauvegardes, { recursive: true });
  fs.writeFileSync(path.join(a.ctx.config.sauvegardes, 'grimoire-20261205-120000.tar.gz'), contenuBk);
  assert.equal((await copierSauvegarde(a.ctx)).deja, true);
  assert.ok(!a.ordre.includes('ssh lire'));
  const b = banc({ scenario: scenarioReussi({ lire: () => ({ contenu: Buffer.from('tronqué'), contenuAnnonce: Buffer.from('tronqué') }) }) });
  await assert.rejects(copierSauvegarde(b.ctx), /incomplète/);
  assert.deepEqual(fs.existsSync(b.ctx.config.sauvegardes) ? fs.readdirSync(b.ctx.config.sauvegardes) : [], []);
  await assert.rejects(copierSauvegarde(b.ctx, '/etc/../shadow.tar.gz'), /inattendu/);
  await assert.rejects(copierSauvegarde({ ...b.ctx, config: { ...b.ctx.config, sauvegardes: null } }), /sauvegardes/);
});

test('etat : résumé lisible, sans rien modifier ; OVH injoignable signalé sans masquer l’état du serveur', async () => {
  const a = banc({ scenario: scenarioReussi({ etat: () => ({ stdout: ETAT({ redemarrage_requis: '1' }) }) }), versionPublique: '2.0.1' });
  const r = await afficherEtat(a.ctx);
  assert.equal(r.ovh.instantane.existe, false);
  assert.deepEqual(modifiants(a.ordre), []);
  assert.ok(a.journal.some((l) => /Grimoire 2\.0\.1 : en service \(healthy\)/.test(l)));
  assert.ok(a.journal.some((l) => /Jeton API valable jusqu’au 2027-01-04/.test(l)));
  assert.ok(a.journal.some((l) => /ATTENTION .*redémarrage/.test(l)));
  const b = banc({ scenario: scenarioReussi(), ovh: null });
  const rb = await afficherEtat(b.ctx);
  assert.equal(rb.ovh, null);
  assert.ok(b.journal.some((l) => /ATTENTION Identifiants OVH introuvables/.test(l)));
  assert.ok(b.journal.some((l) => /répond \(2\.0\.2\)/.test(l)));
  const c = banc({ scenario: { etat: () => ({ code: 255, stdout: '', stderr: 'sudo: a password is required' }) } });
  await assert.rejects(afficherEtat(c.ctx), /sudo sans mot de passe/);
});

// ---------------------------------------------------------------- partie serveur (bash)
const BASH = process.env.GRIMOIRE_TEST_BASH || (process.platform === 'win32' ? null : 'bash');
test('serveur-distant.sh : update.sh détaché, journal suivi jusqu’à son code, reprise ; seules les sauvegardes sont lisibles',
  { skip: !BASH && 'bash indisponible (GRIMOIRE_TEST_BASH=<chemin de bash> pour le lancer sous Windows)', timeout: 60_000 }, () => {
    const p = (x) => x.replace(/\\/g, '/');
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-distant-'));
    const R = path.join(t, 'racine');
    const bin = path.join(t, 'bin');
    const journaux = path.join(t, 'journaux');
    const sauvegardes = path.join(t, 'sauvegardes');
    for (const d of [path.join(R, 'deploy'), bin, journaux, path.join(sauvegardes, 'manuelle')]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(R, 'deploy', 'update.sh'), '#!/bin/bash\necho "==> Sauvegarde avant mise à jour…"\necho "args: $*"\nsleep "${FAUX_DUREE:-1}"\necho "Sauvegarde d\'avant mise à jour : /x/grimoire-1.tar.gz"\nexit "${FAUX_CODE:-0}"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(R, 'deploy', '.env'), `DOMAIN=grimoire.exemple.fr\nBACKUP_DIR="${p(sauvegardes)}"\nSECRET=ne-doit-pas-sortir\n`);
    // faux systemd-run : lance la commande détachée (sans systemd), en imitant systemd qui remplace « $$ » par « $ »
    // dans la ligne de commande d'un service ; faux pgrep : aucune mise à jour en cours
    fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/bash\nwhile [[ $1 == --* ]]; do shift; done\nargs=()\nfor a in "$@"; do args+=("${a//\\$\\$/\\$}"); done\nnohup "${args[@]}" </dev/null >/dev/null 2>&1 &\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'pgrep'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(path.join(sauvegardes, 'manuelle', 'grimoire-20261205-120000.tar.gz'), 'abc');
    fs.writeFileSync(path.join(t, 'secret.tar.gz'), 'interdit');
    const archive = path.join(t, 'grimoire-v2.0.2.tar.gz');
    fs.writeFileSync(archive, 'archive');
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
    const chemins = [bin, ...(process.env.GRIMOIRE_TEST_BASH ? [path.dirname(BASH)] : []), process.env.PATH].join(path.delimiter);
    const run = (args, env = {}) => spawnSync(BASH, ['-s', '--', ...args], {
      input: script, encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, PATH: chemins, GRIMOIRE_JOURNAUX: p(journaux), ...env },
    });

    const ok = run(['lancer', p(R), p(archive), '20261205-110000']);
    assert.equal(ok.status, 0, ok.stderr);
    const lignes = ok.stdout.trim().split('\n');
    assert.match(lignes[0], /^@@JOURNAL .*grimoire-maj-20261205-110000\.log$/);
    assert.ok(lignes.includes(`args: --archive ${p(archive)} --yes`), ok.stdout);
    assert.ok(lignes.includes("Sauvegarde d'avant mise à jour : /x/grimoire-1.tar.gz"), 'tout le journal est rendu, jusqu’à la dernière ligne');
    assert.equal(lignes.at(-1), '@@FIN 0');
    assert.match(fs.readFileSync(path.join(journaux, 'grimoire-maj-20261205-110000.log.pid'), 'utf8').trim(), /^\d+$/, 'numéro de processus réel');
    // une mise à jour plus longue que le délai de garde n'est pas déclarée perdue (passage réel du 5 décembre)
    const longue = run(['lancer', p(R), p(archive), '20261205-100000'], { FAUX_DUREE: '9' });
    assert.equal(longue.stdout.trim().split('\n').at(-1), '@@FIN 0', longue.stdout);

    const ko = run(['lancer', p(R), p(archive), '20261205-110001'], { FAUX_CODE: '3' });
    assert.equal(ko.stdout.trim().split('\n').at(-1), '@@FIN 3');
    const reprise = run(['suivre', p(R)]);
    assert.match(reprise.stdout, /grimoire-maj-20261205-110001\.log/);
    assert.equal(reprise.stdout.trim().split('\n').at(-1), '@@FIN 3');
    assert.equal(run(['lancer', p(R), p(archive), '2026; rm -rf /']).status, 2, 'horodatage contrôlé');
    assert.equal(run(['lancer', p(R), p(path.join(t, 'absente.tar.gz')), '20261205-110002']).status, 2);

    const info = run(['sauvegarde', p(R), 'derniere']);
    assert.match(info.stdout, /^@@SAUVEGARDE 3 ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad \S*grimoire-20261205-120000\.tar\.gz$/m);
    assert.ok(!info.stdout.includes('ne-doit-pas-sortir'));
    assert.equal(run(['lire', p(R), p(path.join(sauvegardes, 'manuelle', 'grimoire-20261205-120000.tar.gz'))]).stdout, 'abc');
    const interdit = run(['lire', p(R), `${p(sauvegardes)}/../secret.tar.gz`]);
    assert.equal(interdit.status, 2);
    assert.equal(interdit.stdout, '');
    assert.equal(run(['lire', p(R), p(path.join(R, 'deploy', '.env'))]).status, 2);
    assert.equal(run(['inconnu', p(R)]).status, 2);
  });
