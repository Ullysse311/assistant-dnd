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
  creerContexte, deployer, copierSauvegarde, commandeDistante, horodatage, sha256, shq, lireEtat, afficherEtat,
  ESSAI, adresseEssai, composeEssai, caddyEssai, scriptEssai, scriptEffacerEssai, planEssai, commandeTunnel, essai, effacerEssai, etatEssai, main,
  retour, texteCaddy,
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
const archiveGrimoire = (version = '2.0.2', racine = `grimoire-v${version}`, { essai: avecEssai = false } = {}) => tarGz([
  { nom: '', contenu: enregistrementPax('comment', 'commit factice'), type: 'g' },
  { nom: `${racine}/`, type: '5' },
  { nom: `${racine}/package.json`, contenu: JSON.stringify({ name: 'grimoire-de-la-guilde', version }) },
  { nom: `${racine}/deploy/update.sh`, contenu: '#!/usr/bin/env bash\n' },
  { nom: `${racine}/deploy/docker-compose.yml`, contenu: 'name: grimoire\n' },
  ...(avecEssai ? [{ nom: `${racine}/server/lib/essai.js`, contenu: 'export {};\n' }] : []),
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
        if (Buffer.isBuffer(opts.entree)) morceaux.push(opts.entree);
        else for await (const m of opts.entree) morceaux.push(m);
        scenario.recu = Buffer.concat(morceaux);
        const nom = /grimoire-maj\/([\w.+-]+)\.part &&/.exec(commande)[1];
        (scenario.envois ||= []).push({ nom, contenu: scenario.recu });
        return { code: 0, stdout: `${scenario.empreinteRecue ?? sha256(scenario.recu)}  grimoire-maj/${nom}\n/home/claude/grimoire-maj/${nom}\n`, stderr: '' };
      }
      const mode = /bash -s -- ([\w-]+)/.exec(commande)?.[1];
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
  assert.deepEqual(lireArchive(archiveGrimoire('2.0.2')), { racine: 'grimoire-v2.0.2', version: '2.0.2', fichiers: 4, essai: false });
  const long = `grimoire-${'x'.repeat(120)}`;
  const avecPax = tarGz([
    { nom: 'PaxHeaders/package.json', contenu: enregistrementPax('path', `${long}/package.json`), type: 'x' },
    { nom: 'tronque/package.json', contenu: '{"version":"3.1.4"}' },
    { nom: 'PaxHeaders/update.sh', contenu: enregistrementPax('path', `${long}/deploy/update.sh`), type: 'x' },
    { nom: 'tronque/update.sh', contenu: '#!' },
    { nom: 'PaxHeaders/docker-compose.yml', contenu: enregistrementPax('path', `${long}/deploy/docker-compose.yml`), type: 'x' },
    { nom: 'tronque/docker-compose.yml', contenu: '' },
  ]);
  assert.deepEqual(lireArchive(avecPax), { racine: long, version: '3.1.4', fichiers: 3, essai: false });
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

// ---------------------------------------------------------------- environnement d'essai (2.7, A5)
const BASH_OK = BASH && spawnSync(BASH, ['-c', 'true']).status === 0;
const syntaxeBash = (texte) => spawnSync(BASH, ['-n'], { input: texte, encoding: 'utf8' });
/** Lignes du script qui appellent la production (fonction compose de deploy/lib.sh) : seulement « exec -T caddy ». */
const appelsProduction = (texte) => texte.split('\n').filter((l) => !l.trim().startsWith('#'))
  .flatMap((l) => [...l.matchAll(/(^|[\s;&|(])compose (.*)/g)].filter((m) => !l.slice(0, m.index + m[1].length).endsWith('docker ')).map((m) => m[2]));
const archiveEssai = (dossier, version = '2.7.0', o = { essai: true }) => {
  const f = path.join(dossier, `grimoire-v${version}.tar.gz`);
  fs.writeFileSync(f, archiveGrimoire(version, undefined, o));
  return f;
};

test('essai : adresse, docker-compose.yml (service « essai », aucune sortie, port local) et site Caddy', () => {
  const c = lireConfig(JSON.stringify(CONFIG));
  assert.equal(adresseEssai(c), 'essai.grimoire.exemple.fr');
  assert.equal(adresseEssai(c, 'Essai-Grimoire.Exemple.fr.'), 'essai-grimoire.exemple.fr');
  assert.throws(() => adresseEssai(c, 'grimoire.exemple.fr'), /différente/);
  for (const a of ['https://essai.exemple.fr', 'essai', 'a b.fr', 'x;rm -rf /.fr']) assert.throws(() => adresseEssai(c, a), /invalide/, a);
  const y = composeEssai({ racine: '/opt/grimoire', adresse: 'essai.grimoire.exemple.fr' });
  assert.match(y, /^name: grimoire-essai$/m);
  assert.match(y, /^ {2}essai:$/m);
  assert.doesNotMatch(y, /^ {2}app:$/m, 'jamais le nom de service de la production (alias « app » sur le réseau de Caddy)');
  assert.match(y, /container_name: grimoire-essai/);
  assert.match(y, /image: grimoire-app:essai/);
  for (const l of ['GRIMOIRE_ESSAI: "1"', 'ANTHROPIC_API_KEY: ""', 'VAPID_PRIVATE_KEY: ""', 'VAPID_AUTO: "0"', 'ALERTS: "0"', 'HEALTHCHECK_PING_URL: ""', 'BASE_URL: https://essai.grimoire.exemple.fr']) assert.ok(y.includes(l), l);
  assert.match(y, /- \/opt\/grimoire\/deploy\/\.env\n {6}- \/var\/lib\/grimoire-essai\/essai\.env/, 'réglages de la production lus, puis ceux de l’essai');
  assert.match(y, /- \/var\/lib\/grimoire-essai\/data:\/data/);
  assert.doesNotMatch(y, /deploy\/data/, 'jamais les données de la production');
  assert.match(y, /- "127\.0\.0\.1:3100:3000"/);
  assert.match(y, /name: grimoire_default\n {4}external: true/);
  const k = caddyEssai({ adresse: 'essai.grimoire.exemple.fr' });
  assert.match(k, /^essai\.grimoire\.exemple\.fr \{$/m);
  assert.match(k, /reverse_proxy grimoire-essai:3000/);
  assert.match(k, /X-Robots-Tag "noindex, nofollow"/);
  assert.doesNotMatch(k, /\bapp:3000/);
  assert.equal(commandeTunnel(c), `ssh -i ${c.cle} -p 22 -N -L 3100:127.0.0.1:3100 claude@203.0.113.10`);
});

test('essai : scripts du serveur — bash valide, la production seulement lue (sauf « caddy reload »), en-tête contrôlé', { skip: !BASH_OK && 'bash indisponible' }, () => {
  const base = { racine: '/opt/grimoire', archive: '/home/claude/grimoire-maj/grimoire-v2.7.0.tar.gz', profondeur: 1, adresse: 'essai.grimoire.exemple.fr', version: '2.7.0' };
  const s = scriptEssai(base);
  assert.equal(s.split('\n')[1].startsWith('# grimoire-essai'), true);
  const syn = syntaxeBash(s);
  assert.equal(syn.status, 0, syn.stderr);
  assert.deepEqual([...new Set(appelsProduction(s).map((a) => a.split(' ').slice(0, 3).join(' ')))], ['exec -T caddy'], 'production : seulement Caddy, et sans le redémarrer');
  for (const interdit of ['deploy/data', 'restore.sh', 'update.sh', 'compose down', 'compose up', 'compose build', 'compose stop', 'compose restart', 'createSnapshot']) {
    assert.ok(!s.split('\n').some((l) => !/^\s*#/.test(l) && new RegExp(`(^|[\\s;&|(])${interdit.replace('.', '\\.')}`).test(l)), interdit);
  }
  assert.ok(!s.includes('$W/vapid.json'), 'clés push de la production pas copiées');
  assert.match(s, /essai_compose down --remove-orphans/);
  assert.match(s, /essai_compose up -d --force-recreate/);
  assert.match(s, /--strip-components=1 /);
  assert.match(s, /-t grimoire-app:essai "\$E\/code"/);
  assert.ok(s.includes(composeEssai(base)), 'docker-compose.yml de l’essai écrit tel quel');
  assert.ok(s.includes(caddyEssai(base)));
  assert.match(s, /<<'GRIMOIRE_ESSAI_FIN'/, 'heredoc entre apostrophes : rien n’est développé par bash');
  assert.match(s, /server\/lib\/essai\.js/, 'refus d’une version qui ne coupe pas ses sorties, aussi sur le serveur');
  assert.doesNotMatch(s, /backup\.sh --manual/);
  assert.match(scriptEssai({ ...base, nouvelle: true }), /"\$R\/deploy\/backup\.sh" --manual --no-offsite --quiet/);
  assert.match(s, /^A='\/home\/claude\/grimoire-maj\/grimoire-v2\.7\.0\.tar\.gz'$/m);
  for (const a of ['relatif.tar.gz', "/home/o'k/a.tar.gz", '/tmp/$(reboot).tar.gz']) assert.throws(() => scriptEssai({ ...base, archive: a }), /Chemin inattendu/, a);
  assert.throws(() => scriptEssai({ ...base, version: '2.7.0; rm -rf /' }), /Version inattendue/);
  assert.throws(() => scriptEssai({ ...base, profondeur: -1 }), /profondeur/);
  const e = scriptEffacerEssai({ racine: '/opt/grimoire' });
  assert.equal(syntaxeBash(e).status, 0, syntaxeBash(e).stderr);
  assert.equal(e.split('\n')[1].startsWith('# grimoire-essai'), true);
  assert.deepEqual([...new Set(appelsProduction(e).map((a) => a.split(' ').slice(0, 3).join(' ')))], ['exec -T caddy']);
  assert.match(e, /docker image rm grimoire-app:essai/);
  assert.match(e, /rm -rf -- "\$E\/code" "\$E\/data" "\$E\/essai\.env" "\$E\/docker-compose\.yml"/);
  assert.ok(!/deploy\/data|grimoire-app:latest|docker rm -f (?!grimoire-essai)/.test(e));
});

test('essai : plan — version sans coupure des sorties, sans Docker, disque, sauvegarde, Caddy, DNS', () => {
  const config = lireConfig(JSON.stringify(CONFIG));
  const archive = { version: '2.7.0', fichier: 'grimoire-v2.7.0.tar.gz', essai: true };
  const adresse = 'essai.grimoire.exemple.fr';
  const e = (o) => lireEtat(ETAT({ version_service: '2.6.0', essai_caddy: '1', ...o }));
  const okDns = { essai: ['203.0.113.10'], domaine: ['203.0.113.10'] };
  const ok = planEssai({ config, etat: e(), archive, adresse, dns: okDns });
  assert.deepEqual([ok.erreurs, ok.avertissements.filter((a) => !/sauvegarde du/.test(a))], [[], []]);
  assert.match(ok.etapes.at(-1), /https:\/\/essai\.grimoire\.exemple\.fr servie par le Caddy en service/);
  assert.match(planEssai({ config, etat: e(), archive: { ...archive, essai: false, version: '2.6.0' }, adresse }).erreurs[0], /ne sait pas couper ses sorties.*rien n’est lancé/);
  assert.match(planEssai({ config, etat: e({ mode: 'natif' }), archive, adresse }).erreurs.join(), /Docker/);
  assert.match(planEssai({ config, etat: e({ maj_en_cours: '1' }), archive, adresse }).erreurs.join(), /mise à jour est en cours/);
  assert.match(planEssai({ config, etat: e({ essai_en_cours: '1' }), archive, adresse }).erreurs.join(), /déjà en préparation/);
  assert.match(planEssai({ config, etat: e({ disque_libre: String(2 * 1024 ** 3) }), archive, adresse }).erreurs.join(), /Moins de 3 Go/);
  const sansBk = e({ derniere_sauvegarde: '', derniere_sauvegarde_date: '' });
  assert.match(planEssai({ config, etat: sansBk, archive, adresse }).erreurs.join(), /--nouvelle/);
  assert.deepEqual(planEssai({ config, etat: sansBk, archive, adresse, options: { nouvelle: true } }).erreurs, []);
  assert.match(planEssai({ config, etat: sansBk, archive, adresse, options: { nouvelle: true } }).etapes[0], /Sauvegarde neuve/);
  const tunnel = planEssai({ config, etat: e({ essai_caddy: '0' }), archive, adresse, dns: { essai: [], domaine: [] } });
  assert.match(tunnel.avertissements.join(), /tunnel SSH \(127\.0\.0\.1:3100\)/);
  assert.ok(!tunnel.avertissements.some((a) => /DNS/.test(a)), 'DNS sans objet tant que Caddy ne sert pas l’essai');
  assert.match(tunnel.etapes.at(-1), /tunnel SSH/);
  assert.match(planEssai({ config, etat: e(), archive, adresse, dns: { essai: [], domaine: ['203.0.113.10'] } }).avertissements.join(), /pas d’enregistrement DNS.*CNAME vers grimoire\.exemple\.fr/);
  assert.match(planEssai({ config, etat: e(), archive, adresse, dns: { essai: ['198.51.100.7'], domaine: ['203.0.113.10'] } }).avertissements.join(), /pointe vers 198\.51\.100\.7/);
  assert.match(planEssai({ config, etat: e({ essai: '1', essai_version: '2.6.9' }), archive, adresse, dns: okDns }).avertissements.join(), /L’essai en place \(Grimoire 2\.6\.9\) sera remplacé/);
  assert.match(planEssai({ config, etat: e({ version_service: '2.8.0' }), archive, adresse, dns: okDns }).avertissements.join(), /plus ancienne/);
  // à blanc : serveur pas joint, pas d'erreur de serveur
  const blanc = planEssai({ config, etat: null, archive, adresse });
  assert.deepEqual([blanc.erreurs, blanc.avertissements], [[], []]);
  assert.match(blanc.etapes.at(-1), /sinon tunnel SSH/);
});

const scenarioEssai = (o = {}) => ({
  etat: () => ({ stdout: ETAT({ version_service: '2.6.0', essai_caddy: '1' }) }),
  'essai-tache': () => ({ lignes: ['@@JOURNAL /var/log/grimoire-essai-20261205-110000.log', '==> Construction de l’image…', 'OK   Grimoire 2.7.0 en service dans l’essai', '@@ESSAI_ADRESSE https://essai.grimoire.exemple.fr', '@@ESSAI_TUNNEL 3100', '@@ESSAI_COPIE 2026-12-05T02:30:02Z', '@@FIN 0'] }),
  ...o,
});
const dnsOk = async () => ['203.0.113.10'];

test('essai : à blanc sans connexion ; puis copie, envoi vérifié, script lancé et suivi ; refus hors terminal', async () => {
  const blanc = banc({ scenario: scenarioEssai() });
  const f = archiveEssai(blanc.dossier);
  const r = await essai(blanc.ctx, f, { 'dry-run': true });
  assert.equal(r.aBlanc, true);
  assert.deepEqual(blanc.ordre, [], 'à blanc : aucune connexion');
  assert.ok(blanc.journal.some((l) => l.includes('#!/bin/bash')), 'le script est affiché');
  assert.ok(blanc.journal.some((l) => /Ni la base, ni le conteneur, ni deploy\/\.env du vrai Grimoire/.test(l)));

  const b = banc({ scenario: scenarioEssai() });
  b.ctx.resoudre = dnsOk;
  const fichier = archiveEssai(b.dossier);
  const fait = await essai(b.ctx, fichier, { oui: true });
  assert.deepEqual(b.ordre, ['ssh etat', 'ssh envoi', 'ssh envoi', 'ssh essai-tache']);
  assert.equal(fait.adresse, 'https://essai.grimoire.exemple.fr');
  const [envArchive, envScript] = b.scenario.envois;
  assert.equal(envArchive.nom, 'grimoire-v2.7.0.tar.gz');
  assert.deepEqual(envArchive.contenu, fs.readFileSync(fichier));
  assert.match(envScript.nom, /^essai-\d{8}-\d{6}\.sh$/);
  const script = envScript.contenu.toString('utf8');
  assert.match(script, /^A='\/home\/claude\/grimoire-maj\/grimoire-v2\.7\.0\.tar\.gz'$/m, 'chemin réel de l’archive reçue');
  const tache = b.ssh.commandes.at(-1);
  assert.match(tache, new RegExp(`^sudo -n bash -s -- essai-tache '/opt/grimoire' '/home/claude/grimoire-maj/${envScript.nom}' '${sha256(envScript.contenu)}' '\\d{8}-\\d{6}'$`));
  assert.ok(b.journal.some((l) => l.includes('Adresse : https://essai.grimoire.exemple.fr')));
  assert.ok(b.journal.some((l) => l.includes('ssh -i') && l.includes('-L 3100:127.0.0.1:3100')));
  assert.ok(b.journal.some((l) => l.includes('essai --effacer')));
  assert.ok(!b.ordre.some((o) => /POST|DELETE|lancer/.test(o)), 'ni instantané OVH ni update.sh');

  const refus = banc({ scenario: scenarioEssai() });
  refus.ctx.resoudre = dnsOk;
  await assert.rejects(essai(refus.ctx, archiveEssai(refus.dossier), {}), /hors terminal/);
  assert.deepEqual(refus.ordre, ['ssh etat'], 'rien n’est envoyé sans OUI');
  const vieille = banc({ scenario: scenarioEssai() });
  vieille.ctx.resoudre = dnsOk;
  await assert.rejects(essai(vieille.ctx, archiveEssai(vieille.dossier, '2.6.0', { essai: false }), { oui: true }), /Essai impossible/);
  assert.deepEqual(vieille.ordre, ['ssh etat']);
  assert.ok(vieille.journal.some((l) => /ne sait pas couper ses sorties/.test(l)));
  const ko = banc({ scenario: scenarioEssai({ 'essai-tache': () => ({ lignes: ['@@JOURNAL /var/log/x.log', 'ERREUR La construction a échoué', '@@FIN 1'] }) }) });
  ko.ctx.resoudre = dnsOk;
  await assert.rejects(essai(ko.ctx, archiveEssai(ko.dossier), { oui: true }), /L’essai a échoué \(code 1\)/);
});

test('essai --effacer et --etat ; la ligne de commande à blanc se passe de la clé SSH', async () => {
  const blanc = banc();
  const r = await effacerEssai(blanc.ctx, { 'dry-run': true });
  assert.deepEqual(blanc.ordre, []);
  assert.match(r.script, /docker image rm grimoire-app:essai/);
  const b = banc({ scenario: scenarioEssai({ etat: () => ({ stdout: ETAT({ essai: '1', essai_version: '2.7.0', essai_sante: 'healthy' }) }), 'essai-tache': () => ({ lignes: ['@@JOURNAL /var/log/grimoire-essai-1.log', 'OK   Environnement d’essai effacé', '@@FIN 0'] }) }) });
  await effacerEssai(b.ctx, { oui: true });
  assert.deepEqual(b.ordre, ['ssh etat', 'ssh envoi', 'ssh essai-tache']);
  assert.match(b.scenario.envois[0].contenu.toString(), /effacement de l'environnement d'essai/);
  const n = banc({ scenario: scenarioEssai() });
  await assert.rejects(effacerEssai(n.ctx, {}), /hors terminal/);
  assert.deepEqual(n.ordre, ['ssh etat']);

  const e = banc({ scenario: { 'essai-etat': () => ({ stdout: '@@ESSAI_ETAT\npresent=1\nen_cours=0\nversion=2.7.0\nadresse=essai.grimoire.exemple.fr\ncopie=2026-12-05T02:30:02Z\nsauvegarde=grimoire-20261205-033002.tar.gz\ndepuis=2026-12-05T11:05:00Z\nsante=healthy\ncaddy=1\njournal=/var/log/grimoire-essai-1.log\n@@LIGNE OK   prêt\n' }) } });
  const etat = await etatEssai(e.ctx);
  assert.equal(etat.version, '2.7.0');
  assert.ok(e.journal.some((l) => l === 'Environnement d’essai : Grimoire 2.7.0 (healthy)'), e.journal.join('\n'));
  assert.ok(e.journal.some((l) => l.includes('https://essai.grimoire.exemple.fr')));
  assert.ok(e.journal.some((l) => l.includes('│ OK   prêt')));
  assert.equal(etat.present, '1');

  // ligne de commande : essai --dry-run sans clé SSH sur cet ordinateur, aucune connexion
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-essai-cli-'));
  const conf = path.join(d, 'deploy.json');
  fs.writeFileSync(conf, JSON.stringify({ ...CONFIG, cle: path.join(d, 'absente'), ovh: undefined }));
  const lignes = [];
  const ssh = { async lancer() { throw new Error('aucune connexion attendue'); } };
  const log = { info: (m) => lignes.push(m), ok: (m) => lignes.push(m), warn: (m) => lignes.push(m), brut: (m) => lignes.push(m) };
  assert.equal(await main(['essai', archiveEssai(d), '--dry-run', '--config', conf], { ssh, log }), 0);
  assert.ok(lignes.some((l) => /À blanc terminé/.test(l)));
  await assert.rejects(main(['essai', archiveEssai(d), '--config', conf], { ssh, log }), /Clé SSH introuvable/);
  await assert.rejects(main(['essai', '--etat', '--effacer', '--config', conf], { ssh, log }), /pas les deux/);
  assert.equal(ESSAI.port, 3100);
});

test('serveur-distant.sh : essai-tache (empreinte et en-tête contrôlés, tâche détachée suivie) et essai-etat',
  { skip: !BASH_OK && 'bash indisponible', timeout: 60_000 }, () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-essai-distant-'));
    const R = path.join(t, 'racine');
    const bin = path.join(t, 'bin');
    const journaux = path.join(t, 'journaux');
    const E = path.join(t, 'essai');
    for (const d of [path.join(R, 'deploy'), bin, journaux, E]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(R, 'deploy', 'lib.sh'), '# faux lib.sh\n');
    fs.writeFileSync(path.join(R, 'deploy', '.env'), 'DOMAIN=grimoire.exemple.fr\nSECRET=ne-doit-pas-sortir\n');
    fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/bash\nwhile [[ $1 == --* ]]; do shift; done\nnohup "$@" </dev/null >/dev/null 2>&1 &\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'pgrep'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'docker'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    const distant = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
    const run = (args) => spawnSync(BASH, ['-s', '--', ...args], {
      input: distant, encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_JOURNAUX: journaux, GRIMOIRE_ESSAI_DIR: E },
    });
    const depose = (texte) => { const f = path.join(t, 'essai-20261205-110000.sh'); fs.writeFileSync(f, texte); return f; };
    const bon = '#!/bin/bash\n# grimoire-essai : test\necho "OK   prêt"\necho "@@ESSAI_TUNNEL 3100"\n';
    let f = depose(bon);
    const ok = run(['essai-tache', R, f, sha256(Buffer.from(bon)), '20261205-110000']);
    assert.equal(ok.status, 0, ok.stderr);
    const lignes = ok.stdout.trim().split('\n');
    assert.match(lignes[0], /^@@JOURNAL .*grimoire-essai-20261205-110000\.log$/);
    assert.ok(lignes.includes('@@ESSAI_TUNNEL 3100'), ok.stdout);
    assert.equal(lignes.at(-1), '@@FIN 0');
    assert.equal(fs.existsSync(f), false, 'script déposé retiré une fois copié');
    f = depose(bon);
    assert.equal(run(['essai-tache', R, f, '0'.repeat(64), '20261205-110001']).status, 2, 'empreinte différente');
    const etranger = '#!/bin/bash\necho pas un script de l’essai\n';
    f = depose(etranger);
    const refus = run(['essai-tache', R, f, sha256(Buffer.from(etranger)), '20261205-110002']);
    assert.equal(refus.status, 2);
    assert.match(refus.stderr, /refusé/);
    assert.equal(run(['essai-tache', R, f, sha256(Buffer.from(etranger)), '2026; reboot']).status, 2);

    fs.writeFileSync(path.join(E, 'docker-compose.yml'), 'name: grimoire-essai\n');
    fs.writeFileSync(path.join(E, 'essai.env'), 'GRIMOIRE_ESSAI_COPIE=2026-12-05T02:30:02Z\nGRIMOIRE_ESSAI_VERSION=2.7.0\nGRIMOIRE_ESSAI_ADRESSE=essai.grimoire.exemple.fr\n');
    const etat = run(['essai-etat', R]);
    assert.equal(etat.status, 0, etat.stderr);
    const v = lireEtat(etat.stdout.replace('@@ESSAI_ETAT', '@@ETAT'));
    assert.deepEqual([v.present, v.version, v.adresse, v.copie, v.caddy], ['1', '2.7.0', 'essai.grimoire.exemple.fr', '2026-12-05T02:30:02Z', '0']);
    assert.match(etat.stdout, /^@@LIGNE OK {3}prêt$/m, 'fin du dernier journal de l’essai');
    assert.ok(!etat.stdout.includes('ne-doit-pas-sortir'));
    const general = lireEtat(run(['etat', R]).stdout);
    assert.deepEqual([general.essai, general.essai_version, general.essai_caddy, general.essai_en_cours], ['1', '2.7.0', '0', '0']);
  });

test('essai : scripts du serveur joués dans un bac à sable (faux docker) — copie sans clés push, production intacte, effacement',
  { skip: (!BASH_OK || process.platform === 'win32') && 'bash (Linux) indisponible', timeout: 60_000 }, () => {
    // les fonctions de deploy/lib.sh appelées par les scripts existent bien
    const lib = fs.readFileSync(path.join(ROOT, 'deploy', 'lib.sh'), 'utf8');
    for (const f of ['detect_mode', 'take_lock', 'env_get', 'compose', 'info', 'ok', 'warn', 'die']) assert.match(lib, new RegExp(`^${f}\\(\\) \\{`, 'm'), f);
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-essai-bac-'));
    const R = path.join(t, 'racine');
    const E = path.join(t, 'essai');
    const B = path.join(t, 'sauvegardes');
    const bin = path.join(t, 'bin');
    const trace = path.join(t, 'trace');
    for (const d of [path.join(R, 'deploy', 'data'), path.join(B, 'quotidienne'), bin]) fs.mkdirSync(d, { recursive: true });
    const uid = process.getuid?.() ?? 1000;
    const gid = process.getgid?.() ?? 1000;
    fs.writeFileSync(path.join(R, 'deploy', '.env'), `DOMAIN=grimoire.exemple.fr\nBACKUP_DIR=${B}\nAPP_UID=${uid}\nAPP_GID=${gid}\nNODE_VERSION=24\n`);
    fs.writeFileSync(path.join(R, 'deploy', 'data', 'grimoire.db'), 'BASE DE LA PRODUCTION');
    const caddyfile = (avec) => fs.writeFileSync(path.join(R, 'deploy', 'Caddyfile'), avec ? 'import /etc/caddy/essai.d/*.caddy\n' : '{$DOMAIN} {\n}\n');
    caddyfile(true);
    // faux deploy/lib.sh (mêmes noms que le vrai) et faux docker : chaque appel est noté
    fs.writeFileSync(path.join(R, 'deploy', 'lib.sh'), [
      'info() { echo "==> $*"; }', 'ok() { echo "OK   $*"; }', 'warn() { echo "ATTENTION $*" >&2; }', 'die() { echo "ERREUR $*" >&2; exit 1; }',
      'detect_mode() { MODE=docker; }', 'take_lock() { :; }',
      'env_get() { local v; v=$(sed -n "s/^$1=//p" "$R/deploy/.env" | tail -n 1); printf \'%s\' "${v:-${2-}}"; }',
      `compose() { echo "compose $*" >>${shq(trace)}; return 0; }`, '',
    ].join('\n'));
    fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/bash\necho "docker $*" >>${shq(trace)}\n[[ $1 == inspect ]] && echo healthy\nexit 0\n`, { mode: 0o755 });
    const archive = path.join(t, 'grimoire-v2.7.0.tar.gz');
    fs.writeFileSync(archive, tarGz([
      { nom: 'grimoire-v2.7.0/', type: '5' }, { nom: 'grimoire-v2.7.0/deploy/', type: '5' }, { nom: 'grimoire-v2.7.0/server/', type: '5' }, { nom: 'grimoire-v2.7.0/server/lib/', type: '5' },
      { nom: 'grimoire-v2.7.0/deploy/Dockerfile', contenu: 'FROM node\n' }, { nom: 'grimoire-v2.7.0/server/lib/essai.js', contenu: 'export {};\n' },
    ]));
    const sauvegarde = path.join(B, 'quotidienne', 'grimoire-20261205-033002.tar.gz');
    fs.writeFileSync(sauvegarde, tarGz([
      { nom: 'grimoire.db', contenu: 'COPIE DE LA BASE' }, { nom: 'uploads/', type: '5' }, { nom: 'uploads/carte.png', contenu: 'PNG' },
      { nom: 'secret', contenu: 'cle-de-chiffrement' }, { nom: 'vapid.json', contenu: '{"privateKey":"x"}' }, { nom: '.env', contenu: 'SECRET=x\n' },
    ]));
    fs.utimesSync(sauvegarde, new Date('2026-12-05T02:30:02Z'), new Date('2026-12-05T02:30:02Z'));
    const opts = { racine: R, archive, profondeur: 1, adresse: 'essai.grimoire.exemple.fr', version: '2.7.0', dossier: E };
    const jouer = (texte) => { fs.writeFileSync(trace, ''); return spawnSync(BASH, ['-s'], { input: texte, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter) } }); };
    const appels = () => fs.readFileSync(trace, 'utf8').trim().split('\n');

    const r = jouer(scriptEssai(opts));
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /^@@ESSAI_ADRESSE https:\/\/essai\.grimoire\.exemple\.fr$/m);
    assert.match(r.stdout, /^@@ESSAI_TUNNEL 3100$/m);
    assert.match(r.stdout, /^@@ESSAI_COPIE 2026-12-05T02:30:02Z$/m);
    assert.equal(fs.readFileSync(path.join(E, 'data', 'grimoire.db'), 'utf8'), 'COPIE DE LA BASE');
    assert.equal(fs.readFileSync(path.join(E, 'data', 'uploads', 'carte.png'), 'utf8'), 'PNG');
    assert.equal(fs.readFileSync(path.join(E, 'data', 'secret'), 'utf8'), 'cle-de-chiffrement');
    assert.equal(fs.existsSync(path.join(E, 'data', 'vapid.json')), false, 'pas de clés push');
    assert.equal(fs.existsSync(path.join(E, 'data', '.env')), false);
    assert.equal(fs.statSync(path.join(E, 'data', 'grimoire.db')).mode & 0o777, 0o600);
    assert.ok(fs.existsSync(path.join(E, 'code', 'server', 'lib', 'essai.js')), 'code déballé sans son dossier racine');
    assert.equal(fs.readFileSync(path.join(E, 'docker-compose.yml'), 'utf8'), composeEssai(opts));
    assert.equal(fs.readFileSync(path.join(E, 'caddy', 'essai.caddy'), 'utf8'), caddyEssai(opts));
    assert.match(fs.readFileSync(path.join(E, 'essai.env'), 'utf8'), /^GRIMOIRE_ESSAI_COPIE=2026-12-05T02:30:02Z\nGRIMOIRE_ESSAI_VERSION=2\.7\.0\nGRIMOIRE_ESSAI_ADRESSE=essai\.grimoire\.exemple\.fr\nGRIMOIRE_ESSAI_SAUVEGARDE=grimoire-20261205-033002\.tar\.gz\n/);
    const a = appels();
    assert.ok(a.includes(`docker build --pull --build-arg NODE_VERSION=24 -f ${E}/code/deploy/Dockerfile -t grimoire-app:essai ${E}/code`), a.join('\n'));
    assert.ok(a.some((l) => l.startsWith('docker compose --project-name grimoire-essai') && l.endsWith('up -d --force-recreate')));
    // 2.13 (SV1) : le rechargement garde l'amont de Caddy (UPSTREAM_HOST : app, ou relais pendant une bascule)
    assert.ok(a.includes('compose exec -T caddy env UPSTREAM_HOST=app caddy reload --config /etc/caddy/Caddyfile'), a.join('\n'));
    assert.deepEqual([...new Set(a.filter((l) => l.startsWith('compose ')).map((l) => l.split(' ').slice(1, 4).join(' ')))], ['exec -T caddy'], 'production : Caddy seulement');
    assert.equal(fs.readFileSync(path.join(R, 'deploy', 'data', 'grimoire.db'), 'utf8'), 'BASE DE LA PRODUCTION');

    // un Caddy d'avant la 2.7 : pas d'adresse publique, tunnel SSH ; et le premier essai remplacé proprement
    caddyfile(false);
    const sansCaddy = jouer(scriptEssai(opts));
    assert.equal(sansCaddy.status, 0, sansCaddy.stderr);
    assert.doesNotMatch(sansCaddy.stdout, /@@ESSAI_ADRESSE/);
    assert.match(sansCaddy.stderr, /tunnel SSH/);
    assert.ok(appels().some((l) => l.startsWith('docker compose --project-name grimoire-essai') && l.endsWith('down --remove-orphans')), 'essai précédent arrêté');
    assert.ok(!appels().some((l) => /caddy reload/.test(l)));

    caddyfile(true);
    const efface = jouer(scriptEffacerEssai({ racine: R, dossier: E }));
    assert.equal(efface.status, 0, efface.stderr);
    for (const x of ['code', 'data', 'essai.env', 'docker-compose.yml', path.join('caddy', 'essai.caddy')]) assert.equal(fs.existsSync(path.join(E, x)), false, x);
    assert.ok(appels().includes('docker image rm grimoire-app:essai'));
    assert.ok(appels().includes('compose exec -T caddy env UPSTREAM_HOST=app caddy reload --config /etc/caddy/Caddyfile'));
    // pendant la fenêtre de retour d'une mise à jour (deploy/lib.sh 2.13 : caddy_amont), Caddy reste sur le relais
    fs.appendFileSync(path.join(R, 'deploy', 'lib.sh'), 'caddy_amont() { printf relais; }\n');
    fs.writeFileSync(path.join(E, 'caddy', 'essai.caddy'), caddyEssai(opts));
    assert.equal(jouer(scriptEffacerEssai({ racine: R, dossier: E })).status, 0);
    assert.ok(appels().includes('compose exec -T caddy env UPSTREAM_HOST=relais caddy reload --config /etc/caddy/Caddyfile'), appels().join('\n'));
    assert.equal(fs.readFileSync(path.join(R, 'deploy', 'data', 'grimoire.db'), 'utf8'), 'BASE DE LA PRODUCTION');

    fs.rmSync(sauvegarde);
    const vide = jouer(scriptEssai(opts));
    assert.equal(vide.status, 1);
    assert.match(vide.stderr, /Aucune sauvegarde .*--nouvelle/);
    fs.rmSync(t, { recursive: true, force: true });
  });

// ---------------------------------------------------------------- mise à jour sans coupure (2.13, SV1)
test('plan : bascule sans coupure annoncée si l’update.sh du serveur la connaît ; fenêtre de retour encore ouverte signalée', () => {
  const config = lireConfig(JSON.stringify(CONFIG));
  const archive = { version: '2.0.2', fichier: 'grimoire-v2.0.2.tar.gz' };
  const avant = planDeploiement({ config, etat: lireEtat(ETAT()), archive, ovh: null, options: { 'sans-instantane': true } });
  assert.ok(avant.etapes.some((e) => e.includes('redémarrage (5 à 10 s de coupure)')), 'update.sh d’avant la 2.13 : redémarrage');
  const apres = planDeploiement({ config, etat: lireEtat(ETAT({ bascule_ok: '1' })), archive, ovh: null, options: { 'sans-instantane': true } });
  assert.ok(apres.etapes.some((e) => /bascule sans coupure .*repli automatique : redémarrage de 5 à 10 s.*node scripts\/serveur\.mjs retour/.test(e)), apres.etapes.join('\n'));
  const ouverte = planDeploiement({ config, etat: lireEtat(ETAT({ bascule_ok: '1', bascule: '1', bascule_phase: 'fenetre', bascule_ancienne: '2.0.0', bascule_nouvelle: '2.0.1' })), archive, ovh: null, options: { 'sans-instantane': true } });
  assert.ok(ouverte.avertissements.some((a) => a.includes('2.0.0 → 2.0.1') && a.includes('fermera d’abord')));
  assert.deepEqual(ouverte.erreurs, []);
});

test('deployer : fenêtre de retour annoncée par update.sh → retour instantané proposé dans le bilan', async () => {
  const b = banc({
    scenario: scenarioReussi({
      etat: () => ({ stdout: ETAT({ bascule_ok: '1' }) }),
      lancer: () => ({ lignes: ['@@JOURNAL /var/log/grimoire-maj-20261205-110000.log', 'OK   Grimoire de la Guilde 2.0.2 en service, sans coupure.', 'Retour instantané possible pendant 10 min : sudo /opt/grimoire/deploy/update.sh --retour', `Sauvegarde d'avant mise à jour : ${BK}`, '@@FIN 0'] }),
    }),
    ovh: null, config: { ovh: null },
  });
  try {
    await deployer(b.ctx, b.archive, { oui: true });
    assert.ok(b.journal.includes('    tout de suite, sans redémarrage (pendant 10 min) : node scripts/serveur.mjs retour'), b.journal.join('\n'));
  } finally { fs.rmSync(b.dossier, { recursive: true, force: true }); }
});

test('retour : seulement pendant une fenêtre ouverte, après OUI ; update.sh --retour lancé et suivi, version publique contrôlée', async () => {
  const fenetre = { bascule_ok: '1', bascule: '1', bascule_phase: 'fenetre', bascule_fin: String(Date.parse('2026-12-05T11:07:00Z') / 1000), bascule_ancienne: '2.0.1', bascule_nouvelle: '2.0.2' };
  // pas de fenêtre, ou serveur d'avant la 2.13 : refus, rien de lancé
  for (const e of [{ bascule_ok: '1' }, { bascule_ok: '0', bascule: '1', bascule_phase: 'fenetre' }, { ...fenetre, bascule_phase: 'fin' }]) {
    const b = banc({ scenario: { etat: () => ({ stdout: ETAT(e) }) }, ovh: null, confirmer: async () => true });
    await assert.rejects(retour(b.ctx, {}), (err) => err instanceof Arret && /deployer <archive précédente> --version-anterieure/.test(err.message));
    assert.deepEqual(b.ordre, ['ssh etat']);
    fs.rmSync(b.dossier, { recursive: true, force: true });
  }
  // refus de la question : rien de lancé
  const non = banc({ scenario: { etat: () => ({ stdout: ETAT(fenetre) }) }, ovh: null, confirmer: async () => false });
  await assert.rejects(retour(non.ctx, {}), /Annulé/);
  assert.deepEqual(non.ordre, ['ssh etat']);
  assert.ok(non.journal.some((l) => l.includes('2.0.2 en service, 2.0.1 prête pour un retour instantané encore 7 min')), non.journal.join('\n'));
  fs.rmSync(non.dossier, { recursive: true, force: true });
  // retour fait
  const b = banc({
    scenario: { etat: () => ({ stdout: ETAT(fenetre) }), retour: (c) => { assert.match(c, /bash -s -- retour '\/opt\/grimoire' '\d{8}-\d{6}'$/); return { lignes: ['@@JOURNAL /var/log/grimoire-maj-20261205-110500.log', 'OK   Retour fait : Grimoire de la Guilde 2.0.1 de nouveau en service.', '@@FIN 0'] }; } },
    ovh: null, versionPublique: '2.0.1', confirmer: async () => true,
  });
  try {
    await retour(b.ctx, {});
    assert.deepEqual(b.ordre, ['ssh etat', 'ssh retour', 'https health']);
    assert.ok(b.journal.includes('OK Retour fait : https://grimoire.exemple.fr répond en 2.0.1.'), b.journal.join('\n'));
  } finally { fs.rmSync(b.dossier, { recursive: true, force: true }); }
  // échec côté serveur : signalé, la nouvelle version reste en service
  const ko = banc({ scenario: { etat: () => ({ stdout: ETAT(fenetre) }), retour: () => ({ lignes: ['@@FIN 1'] }) }, ovh: null, confirmer: async () => true });
  await assert.rejects(retour(ko.ctx, { oui: true }), /Le retour a échoué \(code 1\).*la nouvelle version reste en service/);
  fs.rmSync(ko.dossier, { recursive: true, force: true });
});

test('serveur-distant.sh : état de la bascule (version du relais en service) et mode retour (update.sh --retour détaché)',
  { skip: !BASH && 'bash indisponible', timeout: 60_000 }, () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-distant-bascule-'));
    const R = path.join(t, 'racine');
    const bin = path.join(t, 'bin');
    const journaux = path.join(t, 'journaux');
    const B = path.join(t, 'bascule');
    for (const d of [path.join(R, 'deploy'), bin, journaux, B]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(R, 'deploy', 'update.sh'), '#!/bin/bash\n# options : --retour\necho "args: $*"\nexit 0\n', { mode: 0o755 });
    fs.writeFileSync(path.join(R, 'deploy', '.env'), 'DOMAIN=grimoire.exemple.fr\n');
    fs.writeFileSync(path.join(B, 'etat'), 'phase=fenetre\namont=relais\nfin=1765000000\nversion_ancienne=2.13.0\nversion_nouvelle=2.14.0\n');
    fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/bash\nwhile [[ $1 == --* ]]; do shift; done\nnohup "$@" </dev/null >/dev/null 2>&1 &\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'pgrep'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    // faux docker : un conteneur app (2.13.0) et un relais (2.14.0)
    fs.writeFileSync(path.join(bin, 'docker'), [
      '#!/bin/bash',
      'if [[ $1 == ps ]]; then [[ "$*" == *service=relais* ]] && echo relais-1 || echo app-1; exit 0; fi',
      'if [[ $1 == inspect ]]; then echo healthy; exit 0; fi',
      'if [[ $1 == exec ]]; then [[ $2 == relais-1 ]] && echo 2.14.0 || echo 2.13.0; exit 0; fi',
      'exit 0', '',
    ].join('\n'), { mode: 0o755 });
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
    const run = (args) => spawnSync(BASH, ['-s', '--', ...args], { input: script, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_JOURNAUX: journaux, GRIMOIRE_BASCULE_DIR: B } });
    try {
      const e = lireEtat(run(['etat', R]).stdout);
      assert.equal(e.version_service, '2.14.0', 'pendant la fenêtre : la version servie est celle du relais');
      assert.equal(e.bascule_ok, '1');
      assert.equal(e.bascule, '1');
      assert.equal(e.bascule_phase, 'fenetre');
      assert.equal(e.bascule_ancienne, '2.13.0');
      assert.equal(e.bascule_nouvelle, '2.14.0');
      assert.equal(e.bascule_fin, '1765000000');
      const r = run(['retour', R, '20261205-110500']);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(r.stdout.includes('args: --retour --yes'), r.stdout);
      assert.equal(r.stdout.trim().split('\n').at(-1), '@@FIN 0');
      assert.equal(run(['retour', R, 'x; rm -rf /']).status, 2, 'horodatage contrôlé');
      fs.writeFileSync(path.join(R, 'deploy', 'update.sh'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
      const ancien = run(['retour', R, '20261205-110501']);
      assert.equal(ancien.status, 2);
      assert.match(ancien.stderr, /pas la bascule sans coupure/);
      assert.equal(lireEtat(run(['etat', R]).stdout).bascule_ok, '0');
    } finally { fs.rmSync(t, { recursive: true, force: true }); }
  });

// ---------------------------------------------------------------- 3.0.1 : bascule arrêtée le 8 décembre 2026
test('3.0.1 : plan — bascule arrêtée en phase « bascule » : refermée d’abord si Caddy sert l’ancienne, refus si sa configuration est illisible', () => {
  const config = lireConfig(JSON.stringify(CONFIG));
  const archive = { version: '3.0.1', fichier: 'grimoire-v3.0.1.tar.gz' };
  const ovh = { instantane: { existe: false }, optionInstantane: true };
  const base = { version_service: '2.13.0', version_code: '3.0.0', bascule: '1', bascule_phase: 'bascule', bascule_ancienne: '2.13.0', bascule_nouvelle: '3.0.0' };
  const app = planDeploiement({ config, etat: lireEtat(ETAT({ ...base, caddy_admin: '127.0.0.1', caddy_amont_reel: 'app' })), archive, ovh, options: { 'sans-instantane': true } });
  assert.deepEqual(app.erreurs, []);
  assert.match(app.avertissements.join(), /s’est arrêtée pendant la bascule et Caddy sert toujours la 2\.13\.0 : update\.sh la refermera d’abord/);
  const muet = planDeploiement({ config, etat: lireEtat(ETAT({ ...base, caddy_admin: '', caddy_amont_reel: '' })), archive, ovh, options: { 'sans-instantane': true } });
  assert.match(muet.erreurs.join(), /configuration active de Caddy est illisible \(API d’administration : aucune réponse\)/);
  const relais = planDeploiement({ config, etat: lireEtat(ETAT({ ...base, caddy_admin: '127.0.0.1', caddy_amont_reel: 'relais' })), archive, ovh, options: { 'sans-instantane': true } });
  assert.deepEqual(relais.erreurs, []);
  assert.match(relais.avertissements.join(), /fermera d’abord/);
  assert.equal(texteCaddy({ caddy_admin: '127.0.0.1', caddy_amont_reel: 'app', caddy_localhost_ipv6: '1', caddy_version: 'v2.10.2', docker_version: '29.1.3' }),
    'Caddy v2.10.2 : sert « app » ; API d’administration lue par 127.0.0.1 (« localhost » y désigne d’abord ::1) ; Docker 29.1.3');
  assert.match(texteCaddy({ caddy_admin: '' }), /amont inconnu ; API d’administration muette ; Docker \?/);
});

test('3.0.1 : serveur-distant.sh — update.sh et lib.sh de l’archive installés avant un update.sh qui ne le fait pas ; Caddy vu de l’intérieur dans l’état',
  { skip: !BASH && 'bash indisponible', timeout: 60_000 }, () => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-distant-scripts-'));
    const R = path.join(t, 'racine');
    const bin = path.join(t, 'bin');
    const journaux = path.join(t, 'journaux');
    const src = path.join(t, 'src', 'grimoire-v3.0.1', 'deploy');
    for (const d of [path.join(R, 'deploy'), bin, journaux, src]) fs.mkdirSync(d, { recursive: true });
    // update.sh du serveur : d'avant la 3.0.1 (ne remplace pas ses scripts) ; celui de l'archive le fait
    fs.writeFileSync(path.join(R, 'deploy', 'update.sh'), '#!/bin/bash\necho "ancien: $*"\nexit 0\n', { mode: 0o750 });
    fs.writeFileSync(path.join(R, 'deploy', 'lib.sh'), '# ancien\n', { mode: 0o640 });
    fs.writeFileSync(path.join(R, 'deploy', '.env'), 'DOMAIN=grimoire.exemple.fr\n');
    fs.writeFileSync(path.join(src, 'update.sh'), '#!/bin/bash\n# GRIMOIRE_SCRIPTS_ARCHIVE\necho "nouveau: $*"\nexit 0\n');
    fs.writeFileSync(path.join(src, 'lib.sh'), '# nouveau\n');
    const archive = path.join(t, 'grimoire-v3.0.1.tar.gz');
    assert.equal(spawnSync('tar', ['-czf', archive, '-C', path.join(t, 'src'), 'grimoire-v3.0.1']).status, 0);
    fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/bash\nwhile [[ $1 == --* ]]; do shift; done\nnohup "$@" </dev/null >/dev/null 2>&1 &\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'pgrep'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    // faux docker : Caddy dont l'API d'administration ne répond que par 127.0.0.1 (localhost → ::1)
    fs.writeFileSync(path.join(bin, 'docker'), [
      '#!/bin/bash',
      'if [[ $1 == ps ]]; then [[ "$*" == *service=caddy* ]] && echo caddy-1; [[ "$*" == *service=app* ]] && echo app-1; exit 0; fi',
      'if [[ $1 == inspect ]]; then echo healthy; exit 0; fi',
      'if [[ $1 == version ]]; then echo 29.1.3; exit 0; fi',
      'if [[ $1 == exec && $2 == caddy-1 ]]; then',
      '  [[ $3 == wget && "$*" == *http://127.0.0.1:2019/config/* ]] && { echo \'{"apps":{"http":{"servers":{"srv0":{"routes":[{"handle":[{"handler":"reverse_proxy","upstreams":[{"dial":"app:3000"}]}]}]}}}}}\'; exit 0; }',
      '  [[ $3 == wget ]] && exit 1',
      '  [[ $3 == grep ]] && exit 0',
      '  [[ $3 == caddy ]] && { echo "v2.10.2 h1:abc"; exit 0; }',
      '  exit 1',
      'fi',
      'if [[ $1 == exec ]]; then echo 2.13.0; exit 0; fi',
      'exit 0', '',
    ].join('\n'), { mode: 0o755 });
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'serveur-distant.sh'), 'utf8');
    const run = (args) => spawnSync(BASH, ['-s', '--', ...args], { input: script, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: [bin, process.env.PATH].join(path.delimiter), GRIMOIRE_JOURNAUX: journaux, GRIMOIRE_BASCULE_DIR: path.join(t, 'bascule') } });
    try {
      const e = lireEtat(run(['etat', R]).stdout);
      assert.equal(e.caddy_admin, '127.0.0.1');
      assert.equal(e.caddy_amont_reel, 'app');
      assert.equal(e.caddy_localhost_ipv6, '1');
      assert.equal(e.caddy_version, 'v2.10.2');
      assert.equal(e.docker_version, '29.1.3');
      const r = run(['lancer', R, archive, '20261208-190000']);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^Scripts de mise à jour de la nouvelle version installés d'abord/m);
      assert.match(r.stdout, new RegExp(`^nouveau: --archive ${archive.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} --yes$`, 'm'), 'update.sh de l’archive lancé');
      assert.equal(fs.readFileSync(path.join(R, 'deploy', 'lib.sh'), 'utf8'), '# nouveau\n');
      assert.equal(fs.statSync(path.join(R, 'deploy', 'update.sh')).mode & 0o777, 0o750, 'droits du script du serveur gardés');
      assert.equal(fs.statSync(path.join(R, 'deploy', 'lib.sh')).mode & 0o777, 0o640);
      // ensuite : update.sh le fait lui-même, serveur-distant.sh n'y touche plus
      const r2 = run(['lancer', R, archive, '20261208-190001']);
      assert.doesNotMatch(r2.stdout, /installés d'abord/);
      assert.equal(r2.stdout.trim().split('\n').at(-1), '@@FIN 0');
    } finally { fs.rmSync(t, { recursive: true, force: true }); }
  });
