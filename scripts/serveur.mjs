#!/usr/bin/env node
// Pilote le serveur de production depuis ton ordinateur, par SSH (et par l'API OVH pour l'instantané du VPS).
//   node scripts/serveur.mjs etat                        état du serveur, des sauvegardes et d'OVH ; ne modifie rien
//   node scripts/serveur.mjs deployer <archive.tar.gz>   met le serveur à jour avec cette archive (déroulement ci-dessous)
//        --essai                  vérifie tout et affiche le plan, sans rien modifier
//        --oui                    lance sans poser la question (obligatoire hors d'un terminal)
//        --sans-instantane        pas d'instantané OVH avant la mise à jour
//        --remplacer-instantane   supprime l'instantané OVH existant (irréversible) pour en prendre un neuf
//        --version-anterieure     accepte une archive plus ancienne que la version en service
//   node scripts/serveur.mjs sauvegarde [--nouvelle]     copie ici la dernière sauvegarde du serveur (--nouvelle : en fait une avant)
//   node scripts/serveur.mjs suivre                      réaffiche le journal de la dernière mise à jour (après une coupure)
//   node scripts/serveur.mjs copie                       copie quotidienne : rapatrie ici la dernière sauvegarde, range les
//        anciennes (14 dernières + 1 par mois sur 12 mois), teste la restauration tous les 30 jours, le note sur le serveur
//        --tester                 teste la restauration maintenant
//        --installer [--heure HH:MM] [--visible]   tâche planifiée Windows (chaque jour, rattrapée quand l'ordinateur s'allume)
//        --desinstaller           retire la tâche planifiée
//   option commune : --config <fichier>  (défaut : ~/.grimoire-deploy.json ; modèle : docs/GUIDE_DEPLOIEMENT.md § 10.6)
//
// Déroulement de « deployer » : vérifications (archive, serveur, OVH) → instantané du VPS → envoi de l'archive (empreinte
// SHA-256 contrôlée) → deploy/update.sh --archive, lancé en tâche détachée sur le serveur (une coupure de la connexion ne
// l'interrompt pas : « suivre » reprend l'affichage) → contrôle de https://<domaine>/api/health → copie sur cet ordinateur
// de la sauvegarde faite par update.sh. Rien n'est modifié avant la question finale ; aucun secret n'est affiché.
// Sans dépendance : Node ≥ 22 et le client OpenSSH (ssh) suffisent. La partie serveur est scripts/serveur-distant.sh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CONFIG_DEFAUT = path.join(os.homedir(), '.grimoire-deploy.json');
const ICI = path.dirname(fileURLToPath(import.meta.url));
const OVH_API = { 'ovh-eu': 'https://eu.api.ovh.com/1.0', 'ovh-ca': 'https://ca.api.ovh.com/1.0', 'ovh-us': 'https://api.us.ovhcloud.com/1.0' };
const NOM_SUR = /^[\w.-]+$/;
const ARCHIVE_SURE = /^[\w.+-]+\.tar\.gz$/;
const CHEMIN_DISTANT = /^\/[\w./+-]+$/;
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const DELAI_PUBLIC_MS = 90_000;
const DELAI_TACHE_OVH_MS = 30 * 60_000;

/** Arrêt prévu, avec un message pour l'utilisateur (code de sortie : 1 échec, 2 utilisation, 3 non confirmé). */
export class Arret extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------- outils
export function developperChemin(p, home = os.homedir()) {
  if (typeof p !== 'string') return p;
  if (p === '~') return home;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(home, p.slice(2));
  return p;
}
export const sha256 = (tampon) => crypto.createHash('sha256').update(tampon).digest('hex');
export const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
export function formatOctets(n) {
  if (!Number.isFinite(n)) return '?';
  const u = ['o', 'ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i === 0 ? n : n.toFixed(n < 10 ? 1 : 0).replace('.', ',')} ${u[i]}`;
}
export function horodatage(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}
export function comparerVersions(a, b) {
  const p = (v) => String(v).replace(/^v/, '').split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

// ---------------------------------------------------------------- configuration
export function lireConfig(texte, source = 'configuration') {
  let c;
  try { c = JSON.parse(texte.replace(/^\uFEFF/, '')); } catch (e) { throw new Arret(`${source} : JSON illisible (${e.message}).`, 2); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Arret(`${source} : un objet JSON est attendu.`, 2);
  const manque = ['hote', 'utilisateur', 'cle', 'domaine'].filter((k) => typeof c[k] !== 'string' || !c[k].trim());
  if (manque.length) throw new Arret(`${source} : champ(s) manquant(s) : ${manque.join(', ')}.`, 2);
  for (const k of ['hote', 'utilisateur', 'domaine']) {
    if (!NOM_SUR.test(c[k]) || c[k].startsWith('-')) throw new Arret(`${source} : « ${k} » contient des caractères inattendus.`, 2);
  }
  const port = c.port == null ? 22 : Number(c.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Arret(`${source} : « port » invalide.`, 2);
  const racine = c.racine ?? '/opt/grimoire';
  if (typeof racine !== 'string' || !CHEMIN_DISTANT.test(racine) || racine.includes('..')) throw new Arret(`${source} : « racine » doit être un chemin absolu du serveur.`, 2);
  let ovh = null;
  if (c.ovh != null) {
    if (typeof c.ovh !== 'object' || typeof c.ovh.vps !== 'string' || !NOM_SUR.test(c.ovh.vps)) {
      throw new Arret(`${source} : « ovh.vps » attendu (nom du VPS, par exemple vps-1a2b3c4d.vps.ovh.net).`, 2);
    }
    ovh = { vps: c.ovh.vps, conf: developperChemin(c.ovh.conf || '~/.ovh.conf') };
  }
  return {
    hote: c.hote,
    utilisateur: c.utilisateur,
    cle: developperChemin(c.cle),
    domaine: c.domaine,
    port,
    racine,
    sauvegardes: typeof c.sauvegardes === 'string' && c.sauvegardes.trim() ? developperChemin(c.sauvegardes) : null,
    garder: lireGarder(c.garder, source),
    ssh: typeof c.ssh === 'string' && c.ssh.trim() ? c.ssh : 'ssh',
    ovh,
  };
}

/** Rangement des copies : { jours, mois } (défaut 14 et 12), false pour tout garder. */
function lireGarder(g, source) {
  if (g === false) return false;
  if (g == null) return { jours: 14, mois: 12 };
  const ok = (n, min) => Number.isInteger(n) && n >= min && n <= 1000;
  if (typeof g !== 'object' || (g.jours != null && !ok(g.jours, 1)) || (g.mois != null && !ok(g.mois, 0))) {
    throw new Arret(`${source} : « garder » attend { "jours": 14, "mois": 12 } ou false.`, 2);
  }
  return { jours: g.jours ?? 14, mois: g.mois ?? 12 };
}

// ---------------------------------------------------------------- API OVH (signature maison, sans dépendance)
export function lireIni(texte) {
  const out = {};
  let sec = null;
  for (const brut of texte.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const l = brut.trim();
    if (!l || l.startsWith('#') || l.startsWith(';')) continue;
    const m = /^\[(.+)\]$/.exec(l);
    if (m) { sec = m[1].trim(); out[sec] ??= {}; continue; }
    const i = l.indexOf('=');
    if (i > 0 && sec != null) out[sec][l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return out;
}

/** Lit un fichier .ovh.conf (format de python-ovh). Les messages d'erreur ne citent jamais les valeurs. */
export function identifiantsOvh(texte, source = '.ovh.conf') {
  const ini = lireIni(texte);
  const endpoint = ini.default?.endpoint || 'ovh-eu';
  const base = OVH_API[endpoint];
  if (!base) throw new Arret(`${source} : endpoint inconnu « ${endpoint} » (ovh-eu, ovh-ca ou ovh-us).`, 2);
  const s = ini[endpoint] || {};
  const manque = ['application_key', 'application_secret', 'consumer_key'].filter((k) => !s[k]);
  if (manque.length) throw new Arret(`${source} : clé(s) manquante(s) dans la section [${endpoint}] : ${manque.join(', ')}.`, 2);
  return { base, ak: s.application_key, as: s.application_secret, ck: s.consumer_key };
}

export function signatureOvh({ secret, consommateur, methode, url, corps = '', horodatage: ts }) {
  return `$1$${crypto.createHash('sha1').update([secret, consommateur, methode, url, corps, ts].join('+')).digest('hex')}`;
}

export function clientOvh(id, { fetch: f = globalThis.fetch, maintenant = () => Date.now() } = {}) {
  let decalage = null;
  async function appel(methode, chemin, corps) {
    if (decalage == null) {
      const r = await f(`${id.base}/auth/time`, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Arret(`API OVH injoignable (/auth/time : HTTP ${r.status}).`);
      decalage = Number(await r.text()) - Math.floor(maintenant() / 1000);
    }
    const url = id.base + chemin;
    const texte = corps === undefined ? '' : JSON.stringify(corps);
    const ts = String(Math.floor(maintenant() / 1000) + decalage);
    const headers = {
      'X-Ovh-Application': id.ak,
      'X-Ovh-Consumer': id.ck,
      'X-Ovh-Timestamp': ts,
      'X-Ovh-Signature': signatureOvh({ secret: id.as, consommateur: id.ck, methode, url, corps: texte, horodatage: ts }),
      Accept: 'application/json',
    };
    if (texte) headers['Content-Type'] = 'application/json';
    const r = await f(url, { method: methode, headers, body: texte || undefined, signal: AbortSignal.timeout(30_000) });
    const brut = await r.text();
    let data = null;
    try { data = brut ? JSON.parse(brut) : null; } catch { data = brut; }
    return { status: r.status, data };
  }
  return { get: (c) => appel('GET', c), post: (c, b) => appel('POST', c, b ?? {}), del: (c) => appel('DELETE', c) };
}
const messageOvh = (r) => `HTTP ${r.status}${r.data && typeof r.data === 'object' && r.data.message ? ` : ${r.data.message}` : ''}`;

// ---------------------------------------------------------------- archive de version (.tar.gz, lue sans dépendance)
/** Vérifie qu'une archive .tar.gz contient bien le Grimoire et renvoie sa version (gzip tronqué ou abîmé : erreur). */
export function lireArchive(tampon) {
  let tar;
  try { tar = zlib.gunzipSync(tampon); } catch { throw new Arret('Archive illisible ou incomplète : ce n’est pas un fichier .tar.gz valide.'); }
  const cstr = (b, d, n) => {
    const s = b.subarray(d, d + n);
    const z = s.indexOf(0);
    return (z < 0 ? s : s.subarray(0, z)).toString('utf8');
  };
  const noms = new Set();
  const paquets = new Map();
  let pos = 0;
  let nomPax = null;
  let nomLong = null;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((o) => o === 0)) break;
    const taille = Number.parseInt(cstr(h, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(taille) || taille < 0) throw new Arret('Archive abîmée (en-tête tar invalide).');
    const type = String.fromCharCode(h[156] || 48);
    const donnees = tar.subarray(pos + 512, pos + 512 + taille);
    pos += 512 + Math.ceil(taille / 512) * 512;
    if (type === 'x') { nomPax = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(donnees.toString('utf8'))?.[1] ?? null; continue; }
    if (type === 'g') continue;
    if (type === 'L') { nomLong = cstr(donnees, 0, donnees.length); continue; }
    // préfixe de chemin : format POSIX seulement (le format GNU range autre chose à cet endroit)
    const prefixe = h.subarray(257, 263).toString('latin1') === 'ustar\0' ? cstr(h, 345, 155) : '';
    const nom = (nomPax || nomLong || (prefixe ? `${prefixe}/${cstr(h, 0, 100)}` : cstr(h, 0, 100))).replace(/^\.\//, '');
    nomPax = nomLong = null;
    if (type !== '0' && type !== '7') continue;
    noms.add(nom);
    if (/(^|\/)package\.json$/.test(nom) && !nom.includes('node_modules/')) paquets.set(nom, Buffer.from(donnees));
  }
  if (pos > tar.length) throw new Arret('Archive incomplète (fichier tronqué).');
  const pj = [...paquets.keys()].sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0];
  if (!pj) throw new Arret('Cette archive ne contient pas le Grimoire (package.json introuvable).');
  const racine = pj.slice(0, -'package.json'.length);
  for (const f of ['deploy/update.sh', 'deploy/docker-compose.yml']) {
    if (!noms.has(racine + f)) throw new Arret(`Cette archive ne contient pas le Grimoire (${f} introuvable).`);
  }
  let pkg;
  try { pkg = JSON.parse(paquets.get(pj).toString('utf8')); } catch { throw new Arret('package.json illisible dans l’archive.'); }
  if (typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+/.test(pkg.version)) throw new Arret('Version absente ou invalide dans le package.json de l’archive.');
  return { racine: racine.replace(/\/$/, ''), version: pkg.version, fichiers: noms.size };
}

// ---------------------------------------------------------------- SSH
export function argsSsh(config, commande) {
  return [
    '-i', config.cle, '-p', String(config.port),
    '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15',
    '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=6',
    `${config.utilisateur}@${config.hote}`, commande,
  ];
}
/** Commande distante qui lance scripts/serveur-distant.sh (lu sur l'entrée standard) en root. */
export function commandeDistante(config, mode, ...args) {
  const bash = config.utilisateur === 'root' ? 'bash -s --' : 'sudo -n bash -s --';
  return [bash, mode, shq(config.racine), ...args.map(shq)].join(' ');
}

export function clientSsh(config) {
  function lancer(commande, { entree, versFichier, surLigne } = {}) {
    return new Promise((resolve, reject) => {
      let p;
      try { p = spawn(config.ssh, argsSsh(config, commande), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { reject(new Arret(`ssh : ${e.message}`)); return; }
      const out = [];
      const err = [];
      const dec = new StringDecoder('utf8');
      let reste = '';
      let flux = null;
      let hash = null;
      let octets = 0;
      if (versFichier) { flux = fs.createWriteStream(versFichier, { mode: 0o600 }); hash = crypto.createHash('sha256'); }
      p.on('error', (e) => reject(new Arret(e.code === 'ENOENT' ? `Commande « ${config.ssh} » introuvable : installe le client OpenSSH.` : `ssh : ${e.message}`)));
      p.stdout.on('data', (b) => {
        if (flux) { flux.write(b); hash.update(b); octets += b.length; return; }
        out.push(b);
        if (surLigne) {
          reste += dec.write(b);
          const lignes = reste.split(/\r?\n/);
          reste = lignes.pop();
          for (const l of lignes) surLigne(l);
        }
      });
      p.stderr.on('data', (b) => err.push(b));
      p.on('close', (code) => {
        if (surLigne) { reste += dec.end(); if (reste) surLigne(reste); }
        const fini = () => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), sha256: hash ? hash.digest('hex') : null, octets });
        if (flux) flux.end(fini); else fini();
      });
      p.stdin.on('error', () => {});
      if (entree && typeof entree.pipe === 'function') entree.pipe(p.stdin);
      else p.stdin.end(entree ?? '');
    });
  }
  return { lancer };
}
const erreurSsh = (r) => {
  const e = r.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' / ');
  if (/a password is required|sudo:/.test(e)) return `${e} (le compte doit pouvoir utiliser sudo sans mot de passe)`;
  if (/Host key verification failed/.test(e)) return `${e} (connecte-toi une fois à la main avec ssh pour accepter la clé du serveur)`;
  return e || `code ${r.code}`;
};

// ---------------------------------------------------------------- contexte
let scriptDistant = null;
export function lireScriptDistant() {
  scriptDistant ??= fs.readFileSync(path.join(ICI, 'serveur-distant.sh'), 'utf8').replace(/\r\n/g, '\n');
  return scriptDistant;
}
export function journalConsole() {
  return {
    info: (m) => console.log(`==> ${m}`),
    ok: (m) => console.log(`OK   ${m}`),
    warn: (m) => console.error(`ATTENTION ${m}`),
    brut: (m) => console.log(m),
  };
}
async function confirmerTerminal(question) {
  if (!process.stdin.isTTY) {
    throw new Arret('Hors d’un terminal, ajoute --oui pour lancer, après avoir relu le plan ci-dessus. Rien n’a été modifié.', 3);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim().toUpperCase() === 'OUI'; } finally { rl.close(); }
}
export function creerContexte(config, surcharges = {}) {
  const ctx = {
    config,
    log: journalConsole(),
    ssh: clientSsh(config),
    ovh: null,
    fetch: globalThis.fetch,
    maintenant: () => Date.now(),
    attendre: (ms) => new Promise((r) => setTimeout(r, ms)),
    confirmer: confirmerTerminal,
    script: lireScriptDistant,
    ...surcharges,
  };
  if (!('ovh' in surcharges) && config.ovh && fs.existsSync(config.ovh.conf)) {
    ctx.ovh = clientOvh(identifiantsOvh(fs.readFileSync(config.ovh.conf, 'utf8'), config.ovh.conf), { fetch: ctx.fetch });
  }
  return ctx;
}

// ---------------------------------------------------------------- lectures (rien n'est modifié)
export function lireEtat(texte) {
  const i = texte.indexOf('@@ETAT');
  if (i < 0) return null;
  const etat = {};
  for (const l of texte.slice(i).split(/\r?\n/).slice(1)) {
    const j = l.indexOf('=');
    if (j > 0) etat[l.slice(0, j)] = l.slice(j + 1).trim();
  }
  return etat;
}
export async function etatServeur(ctx) {
  const r = await ctx.ssh.lancer(commandeDistante(ctx.config, 'etat'), { entree: ctx.script() });
  const etat = lireEtat(r.stdout);
  if (r.code !== 0 || !etat) throw new Arret(`Connexion au serveur impossible (${ctx.config.utilisateur}@${ctx.config.hote}) : ${erreurSsh(r)}`);
  return etat;
}
export async function santePublique(ctx) {
  try {
    const r = await ctx.fetch(`https://${ctx.config.domaine}/api/health`, { signal: AbortSignal.timeout(15_000) });
    const j = await r.json().catch(() => null);
    return { ok: r.ok && j?.ok === true, version: j?.version ?? null, status: r.status };
  } catch (e) {
    return { ok: false, version: null, erreur: e.cause?.code || e.message };
  }
}
export async function etatOvh(ctx) {
  const { config } = ctx;
  if (!config.ovh) return null;
  if (!ctx.ovh) throw new Arret(`Identifiants OVH introuvables : ${config.ovh.conf}.`, 2);
  const vps = config.ovh.vps;
  const cred = await ctx.ovh.get('/auth/currentCredential');
  if (cred.status !== 200) throw new Arret(`API OVH : identifiants refusés (${messageOvh(cred)}). Vérifie ${config.ovh.conf} ou crée un nouveau jeton.`);
  const v = await ctx.ovh.get(`/vps/${vps}`);
  if (v.status !== 200) throw new Arret(`API OVH : VPS ${vps} introuvable (${messageOvh(v)}).`);
  const opt = await ctx.ovh.get(`/vps/${vps}/option`);
  const s = await ctx.ovh.get(`/vps/${vps}/snapshot`);
  let instantane = { existe: false };
  if (s.status === 200) instantane = { existe: true, date: s.data?.creationDate ?? '?', description: s.data?.description || '' };
  else if (s.status !== 404) throw new Arret(`API OVH : lecture de l’instantané impossible (${messageOvh(s)}).`);
  const exp = cred.data?.expiration ? Date.parse(cred.data.expiration) : NaN;
  return {
    jeton: { expiration: cred.data?.expiration ?? null, jours: Number.isFinite(exp) ? Math.floor((exp - ctx.maintenant()) / 86_400_000) : null },
    vps: { nom: v.data?.displayName || vps, etat: v.data?.state ?? '?' },
    optionInstantane: Array.isArray(opt.data) ? opt.data.includes('snapshot') : null,
    instantane,
  };
}
function avertissementsGeneraux(ctx, etat, ovh) {
  const a = [];
  if (ovh?.jeton.jours != null && ovh.jeton.jours < 7) a.push(`Le jeton de l’API OVH expire dans ${Math.max(0, ovh.jeton.jours)} jour(s) (${ovh.jeton.expiration}) : renouvelle-le sur eu.api.ovh.com/createToken.`);
  if (etat.redemarrage_requis === '1') a.push('Le système du serveur attend un redémarrage (mises à jour de sécurité) : à faire à un moment calme.');
  if (etat.derniere_sauvegarde_date) {
    const h = (ctx.maintenant() - Date.parse(etat.derniere_sauvegarde_date)) / 3_600_000;
    if (h > 36) a.push(`Dernière sauvegarde du serveur il y a ${Math.round(h)} h : la sauvegarde nocturne ne tourne plus ?`);
  } else a.push('Aucune sauvegarde sur le serveur.');
  if (etat.hors_serveur !== '1' && !ctx.config.sauvegardes) a.push('Aucune copie des sauvegardes hors du serveur : renseigne « sauvegardes » dans la configuration, puis installe la copie quotidienne (node scripts/serveur.mjs copie --installer).');
  if (ctx.config.sauvegardes) {
    const c = lireJson(path.join(ctx.config.sauvegardes, ETAT_COPIE));
    if (!c?.derniereCopie) a.push('Aucune copie quotidienne faite sur cet ordinateur : node scripts/serveur.mjs copie (puis --installer pour la planifier).');
    else if (ctx.maintenant() - Date.parse(c.derniereCopie.date) > 3 * JOUR_MS) a.push(`Dernière copie quotidienne sur cet ordinateur le ${c.derniereCopie.date.slice(0, 10)} : la tâche planifiée tourne-t-elle ?`);
    if (c?.dernierTest && !c.dernierTest.ok) a.push(`Dernier test de restauration en échec : ${c.dernierTest.error}`);
  }
  return a;
}

export async function afficherEtat(ctx) {
  const { log, config } = ctx;
  const etat = await etatServeur(ctx);
  const pub = await santePublique(ctx);
  let ovh = null;
  let erreurOvh = null;
  // l'état du serveur reste utile même si OVH ne répond pas (jeton expiré, fichier absent)
  if (config.ovh) { try { ovh = await etatOvh(ctx); } catch (e) { if (!(e instanceof Arret)) throw e; erreurOvh = e.message; } }
  const versionVue = etat.version_service || etat.version_code || '?';
  log.brut(`Serveur ${config.utilisateur}@${config.hote} (${etat.hote || '?'})`);
  log.brut(`  Grimoire ${versionVue} : ${etat.sante === 'healthy' ? 'en service (healthy)' : `état « ${etat.sante || '?'} »`}${etat.version_code && etat.version_service && etat.version_code !== etat.version_service ? ` ; code sur le disque : ${etat.version_code}` : ''}`);
  log.brut(`  https://${config.domaine} : ${pub.ok ? `répond (${pub.version})` : `ne répond pas (${pub.erreur || `HTTP ${pub.status}`})`}`);
  log.brut(`  Disque libre : ${formatOctets(Number(etat.disque_libre))} ; redémarrage du système en attente : ${etat.redemarrage_requis === '1' ? 'oui' : 'non'}${etat.maj_en_cours === '1' ? ' ; MISE À JOUR EN COURS' : ''}`);
  log.brut(`  Dernière sauvegarde : ${etat.derniere_sauvegarde ? `${etat.derniere_sauvegarde} (${etat.derniere_sauvegarde_date})` : 'aucune'} ; copie hors serveur (rclone) : ${etat.hors_serveur === '1' ? 'oui' : 'non'}`);
  if (ovh) {
    log.brut(`OVH : VPS « ${ovh.vps.nom} » (${ovh.vps.etat})`);
    log.brut(`  Instantané : ${ovh.instantane.existe ? `${ovh.instantane.date}${ovh.instantane.description ? ` (« ${ovh.instantane.description} »)` : ''}` : 'aucun'}${ovh.optionInstantane === false ? ' ; option « instantané » non souscrite' : ''}`);
    log.brut(`  Jeton API valable jusqu’au ${ovh.jeton.expiration ?? '?'}${ovh.jeton.jours != null ? ` (${ovh.jeton.jours} jours)` : ''}`);
  }
  if (erreurOvh) log.warn(erreurOvh);
  for (const a of avertissementsGeneraux(ctx, etat, ovh)) log.warn(a);
  return { etat, publique: pub, ovh };
}

// ---------------------------------------------------------------- plan
export function planDeploiement({ config, etat, archive, ovh, options = {} }) {
  const erreurs = [];
  const avertissements = [];
  if (etat.racine_ok !== '1') erreurs.push(`deploy/update.sh introuvable dans ${config.racine} sur le serveur.`);
  if (etat.maj_en_cours === '1') erreurs.push('Une mise à jour est déjà en cours sur le serveur (« node scripts/serveur.mjs suivre » pour la regarder).');
  const libre = Number(etat.disque_libre);
  if (etat.disque_libre && Number.isFinite(libre) && libre < 2 * 1024 ** 3) erreurs.push(`Moins de 2 Go libres sur le serveur (${formatOctets(libre)}) : la construction échouerait (docker system prune -f libère de la place).`);
  const enService = etat.version_service || etat.version_code || '';
  const sens = enService ? comparerVersions(archive.version, enService) : 1;
  if (sens < 0 && !options['version-anterieure']) {
    erreurs.push(`L’archive (${archive.version}) est plus ancienne que la version en service (${enService}). Pour revenir en arrière exprès : --version-anterieure (les données ne reviennent pas à leur état d’avant : voir restore.sh).`);
  }
  if (sens === 0) avertissements.push(`Même version que celle en service (${enService}) : l’image sera reconstruite avec les derniers correctifs de Node.js et de Debian.`);
  if (etat.sante && etat.sante !== 'healthy') avertissements.push(`L’application n’est pas « healthy » avant la mise à jour (état : ${etat.sante}).`);
  const instantane = Boolean(config.ovh) && !options['sans-instantane'];
  if (instantane) {
    if (ovh?.optionInstantane === false) erreurs.push(`L’option « instantané » n’est pas souscrite pour ${config.ovh.vps} : souscris-la dans l’espace client OVH, ou lance avec --sans-instantane.`);
    if (ovh?.instantane.existe && !options['remplacer-instantane']) {
      erreurs.push(`Un instantané OVH existe déjà (${ovh.instantane.date}${ovh.instantane.description ? `, « ${ovh.instantane.description} »` : ''}). OVH n’en garde qu’un : --remplacer-instantane le supprime (irréversible) pour en prendre un neuf ; --sans-instantane s’en passe.`);
    }
  } else if (!config.ovh) avertissements.push('Pas de section « ovh » dans la configuration : pas d’instantané du VPS avant la mise à jour.');
  if (!config.sauvegardes) avertissements.push('Pas de dossier « sauvegardes » dans la configuration : la sauvegarde d’avant mise à jour restera seulement sur le serveur.');
  const etapes = [];
  if (instantane) {
    etapes.push(ovh?.instantane.existe
      ? `Instantané OVH du VPS ${config.ovh.vps}, à la place de celui du ${ovh.instantane.date} (supprimé : irréversible)`
      : `Instantané OVH du VPS ${config.ovh.vps} (aucun instantané existant)`);
  }
  etapes.push(`Envoi de ${archive.fichier} sur le serveur (empreinte SHA-256 vérifiée)`);
  etapes.push('deploy/update.sh : sauvegarde, construction (3 à 5 min, le site reste en ligne), redémarrage (5 à 10 s de coupure), contrôle de santé, retour automatique à l’image précédente en cas d’échec');
  etapes.push(`Contrôle de https://${config.domaine}/api/health (version ${archive.version} attendue)`);
  if (config.sauvegardes) etapes.push(`Copie de la sauvegarde d’avant mise à jour dans ${config.sauvegardes}`);
  return { erreurs, avertissements, etapes, enService, instantane };
}

// ---------------------------------------------------------------- actions
async function attendreTacheOvh(ctx, tache, quoi) {
  const vps = ctx.config.ovh.vps;
  if (!tache || tache.id == null) throw new Arret(`API OVH : tâche « ${quoi} » sans identifiant.`);
  const limite = ctx.maintenant() + DELAI_TACHE_OVH_MS;
  for (;;) {
    const r = await ctx.ovh.get(`/vps/${vps}/tasks/${tache.id}`);
    if (r.status === 404) return 'disparue';
    if (r.status !== 200) throw new Arret(`API OVH : suivi de la tâche « ${quoi} » impossible (${messageOvh(r)}).`);
    if (r.data?.state === 'done') return 'faite';
    if (['error', 'cancelled'].includes(r.data?.state)) throw new Arret(`OVH : la tâche « ${quoi} » a échoué (état : ${r.data.state}).`);
    if (ctx.maintenant() > limite) throw new Arret(`OVH : la tâche « ${quoi} » n’est pas finie après 30 minutes (état : ${r.data?.state}). Regarde l’espace client OVH.`);
    await ctx.attendre(10_000);
  }
}
export async function prendreInstantane(ctx, version, existant) {
  const { log } = ctx;
  const vps = ctx.config.ovh.vps;
  if (existant?.existe) {
    log.info(`Suppression de l’instantané du ${existant.date}…`);
    const d = await ctx.ovh.del(`/vps/${vps}/snapshot`);
    if (d.status !== 200) throw new Arret(`OVH : suppression de l’instantané refusée (${messageOvh(d)}).`);
    await attendreTacheOvh(ctx, d.data, 'suppression de l’instantané');
  }
  const description = `Avant Grimoire ${version} (${new Date(ctx.maintenant()).toISOString().slice(0, 16).replace('T', ' ')} UTC)`;
  log.info('Instantané du VPS (quelques minutes)…');
  const c = await ctx.ovh.post(`/vps/${vps}/createSnapshot`, { description });
  if (c.status !== 200) throw new Arret(`OVH : instantané refusé (${messageOvh(c)}).`);
  await attendreTacheOvh(ctx, c.data, 'instantané');
  const s = await ctx.ovh.get(`/vps/${vps}/snapshot`);
  if (s.status !== 200) throw new Arret('OVH : l’instantané n’apparaît pas une fois la tâche finie.');
  log.ok(`Instantané pris : ${s.data?.creationDate ?? '?'} (« ${s.data?.description ?? description} »).`);
  return s.data;
}

export async function envoyerArchive(ctx, fichier, archive) {
  const nom = archive.fichier;
  const cmd = `mkdir -p grimoire-maj && cat > grimoire-maj/${nom}.part && mv -f grimoire-maj/${nom}.part grimoire-maj/${nom} && sha256sum grimoire-maj/${nom} && readlink -f grimoire-maj/${nom}`;
  ctx.log.info(`Envoi de ${nom} (${formatOctets(archive.octets)})…`);
  const r = await ctx.ssh.lancer(cmd, { entree: fs.createReadStream(fichier) });
  const [ligneHash, distant] = r.stdout.trim().split(/\r?\n/);
  const empreinte = /^([0-9a-f]{64})\s/.exec(ligneHash || '')?.[1];
  if (r.code !== 0 || !empreinte) throw new Arret(`Envoi de l’archive impossible : ${erreurSsh(r)}`);
  if (empreinte !== archive.sha256) throw new Arret('L’archive reçue par le serveur ne correspond pas à celle envoyée (empreinte différente) : rien n’a été lancé. Relance la commande.');
  if (!CHEMIN_DISTANT.test(distant || '')) throw new Arret(`Chemin inattendu sur le serveur : ${distant}`);
  ctx.log.ok(`Archive reçue par le serveur, empreinte vérifiée : ${distant}`);
  return distant;
}

/** Lance (ou rejoint, avec mode « suivre ») la mise à jour sur le serveur et affiche son journal en direct. */
export async function executerMiseAJour(ctx, mode, ...args) {
  const { log } = ctx;
  let fin = null;
  let journal = null;
  let sauvegarde = null;
  const r = await ctx.ssh.lancer(commandeDistante(ctx.config, mode, ...args), {
    entree: ctx.script(),
    surLigne: (brute) => {
      const l = brute.replace(ANSI, '');
      if (l.startsWith('@@FIN ')) { fin = l.slice(6).trim(); return; }
      if (l.startsWith('@@JOURNAL ')) { journal = l.slice(10).trim(); log.info(`Journal sur le serveur : ${journal}`); return; }
      const m = /Sauvegarde d'avant mise à jour : (\S+\.tar\.gz)/.exec(l) || /restore\.sh (\S+\.tar\.gz)/.exec(l);
      if (m) sauvegarde = m[1];
      log.brut(`   │ ${l}`);
    },
  });
  return { fin, journal, sauvegarde, code: r.code, stderr: r.stderr };
}

export async function copierSauvegarde(ctx, quoi = 'derniere') {
  const { log, config } = ctx;
  if (!config.sauvegardes) throw new Arret('Indique le dossier « sauvegardes » dans la configuration.', 2);
  if (!['derniere', 'nouvelle'].includes(quoi) && (!CHEMIN_DISTANT.test(quoi) || quoi.includes('..'))) throw new Arret(`Chemin de sauvegarde inattendu : ${quoi}`);
  if (quoi === 'nouvelle') log.info('Sauvegarde sur le serveur…');
  const r = await ctx.ssh.lancer(commandeDistante(config, 'sauvegarde', quoi), { entree: ctx.script() });
  const m = /@@SAUVEGARDE (\d+) ([0-9a-f]{64}) (\/\S+\.tar\.gz)/.exec(r.stdout);
  if (r.code !== 0 || !m) throw new Arret(`Sauvegarde introuvable sur le serveur : ${erreurSsh(r)}`);
  const [, taille, empreinte, chemin] = m;
  const dest = path.join(config.sauvegardes, path.posix.basename(chemin));
  if (fs.existsSync(dest) && sha256(fs.readFileSync(dest)) === empreinte) {
    log.ok(`Sauvegarde déjà copiée : ${dest}`);
    return { chemin, local: dest, deja: true, octets: Number(taille), sha256: empreinte };
  }
  fs.mkdirSync(config.sauvegardes, { recursive: true });
  const part = `${dest}.part`;
  log.info(`Copie de ${chemin} (${formatOctets(Number(taille))})…`);
  const d = await ctx.ssh.lancer(commandeDistante(config, 'lire', chemin), { entree: ctx.script(), versFichier: part });
  if (d.code !== 0 || d.sha256 !== empreinte || d.octets !== Number(taille)) {
    fs.rmSync(part, { force: true });
    throw new Arret(`Copie de la sauvegarde incomplète (empreinte différente${d.code ? ` ; ${erreurSsh(d)}` : ''}) : rien n’a été gardé. Relance la commande.`);
  }
  fs.renameSync(part, dest);
  log.ok(`Sauvegarde copiée, empreinte vérifiée : ${dest} (${formatOctets(d.octets)})`);
  return { chemin, local: dest, deja: false, octets: d.octets, sha256: empreinte };
}

// ---------------------------------------------------------------- copie quotidienne vers cet ordinateur (2.2.1)
export const ETAT_COPIE = '.grimoire-copie.json';
export const JOURNAL_COPIE = 'copie.log';
export const TACHE = 'Grimoire - copie des sauvegardes';
const NOM_COPIE = /^grimoire-(\d{8})-(\d{6})(?:-\d{1,3})?\.tar\.gz$/;
const JOUR_MS = 86_400_000;
export const TEST_TOUS_LES_JOURS = 30;

/**
 * Copies à retirer du dossier : on garde les `jours` plus récentes, et la plus récente de chacun des `mois` derniers
 * mois qui en ont une. Seuls les noms des sauvegardes du Grimoire sont considérés (rien d'autre n'est jamais retiré).
 */
export function aRetirer(noms, { jours = 14, mois = 12 } = {}) {
  const arch = noms.filter((n) => NOM_COPIE.test(n)).sort().reverse(); // le nom porte l'horodatage : plus récentes d'abord
  const garder = new Set(arch.slice(0, Math.max(1, jours)));
  const vus = new Set();
  for (const n of arch) {
    const m = NOM_COPIE.exec(n)[1].slice(0, 6);
    if (vus.has(m)) continue;
    vus.add(m);
    if (vus.size <= mois) garder.add(n);
  }
  return arch.filter((n) => !garder.has(n));
}

/** Nom d'entrée d'archive sûr (relatif, sans « .. » ni lecteur), ou null. */
function nomSur(nom) {
  const n = String(nom).replace(/^\.\//, '').replace(/\/+$/, '');
  if (!n || n.startsWith('/') || n.includes('\\') || /^[A-Za-z]:/.test(n) || n.split('/').some((p) => p === '..' || p === '')) return null;
  return n;
}
/** Extrait une archive .tar.gz (format de deploy/backup.sh : GNU ou POSIX) dans un dossier : fichiers et dossiers seulement. */
export function extraireTarGz(tampon, dossier) {
  let tar;
  try { tar = zlib.gunzipSync(tampon); } catch { throw new Arret('Archive illisible ou incomplète (gzip).'); }
  const cstr = (b, d, n) => { const x = b.subarray(d, d + n); const z = x.indexOf(0); return (z < 0 ? x : x.subarray(0, z)).toString('utf8'); };
  let pos = 0, nomPax = null, nomLong = null, fichiers = 0, octets = 0;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((o) => o === 0)) break;
    const taille = Number.parseInt(cstr(h, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(taille) || taille < 0) throw new Arret('Archive abîmée (en-tête tar invalide).');
    const type = String.fromCharCode(h[156] || 48);
    const donnees = tar.subarray(pos + 512, pos + 512 + taille);
    pos += 512 + Math.ceil(taille / 512) * 512;
    if (type === 'x') { nomPax = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(donnees.toString('utf8'))?.[1] ?? null; continue; }
    if (type === 'g') continue;
    if (type === 'L') { nomLong = cstr(donnees, 0, donnees.length); continue; }
    const prefixe = h.subarray(257, 263).toString('latin1') === 'ustar\0' ? cstr(h, 345, 155) : '';
    const brut = nomPax || nomLong || (prefixe ? `${prefixe}/${cstr(h, 0, 100)}` : cstr(h, 0, 100));
    nomPax = nomLong = null;
    const nom = nomSur(brut);
    if (!nom) { if (brut.replace(/^\.\/?/, '')) throw new Arret(`Archive refusée (chemin inattendu : ${brut.slice(0, 80)}).`); continue; }
    const cible = path.join(dossier, ...nom.split('/'));
    if (type === '5') { fs.mkdirSync(cible, { recursive: true }); continue; }
    if (type !== '0' && type !== '7') continue; // liens et fichiers spéciaux : ignorés
    if (donnees.length !== taille) throw new Arret('Archive incomplète (fichier tronqué).');
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible, donnees, { mode: 0o600 });
    fichiers++; octets += taille;
  }
  return { fichiers, octets };
}

function compterFichiers(d) {
  if (!fs.existsSync(d)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? compterFichiers(path.join(d, e.name)) : e.isFile() ? 1 : 0;
  return n;
}
function portLibre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/**
 * Démarre le Grimoire de cet ordinateur sur les données restaurées (dossier temporaire, port local au hasard) et
 * attend /api/health. Rien ne peut partir vers les joueurs : ni clés de notification (vapid.json n'est pas recopié,
 * VAPID_AUTO=0), ni clé IA, ni alertes ; le processus est arrêté dès la réponse. Rend { version }.
 */
export async function demarrerCopie(ctx, donnees, { delaiMs = 60_000 } = {}) {
  const port = await portLibre();
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SECRET|VAPID_|ANTHROPIC_|SLACK|DB_FILE|WEB_DIST|SRD_DIR|BASE_URL|PORT|DATA_DIR)/.test(k)) delete env[k];
  Object.assign(env, { DATA_DIR: donnees, PORT: String(port), BASE_URL: `http://127.0.0.1:${port}`, ALERTS: '0', VAPID_AUTO: '0', LOG_LEVEL: 'error', TRUST_PROXY: '0' });
  const p = spawn(process.execPath, [path.join(ICI, '..', 'server', 'index.js')], { env, cwd: path.join(ICI, '..'), stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const err = [];
  p.stderr.on('data', (b) => { if (err.length < 50) err.push(b); });
  let fin = false;
  p.on('exit', () => { fin = true; });
  try {
    const limite = Date.now() + delaiMs;
    while (Date.now() < limite) {
      if (fin) throw new Arret(`Le Grimoire ne démarre pas sur la copie : ${Buffer.concat(err).toString('utf8').trim().split(/\r?\n/).slice(-2).join(' / ') || 'arrêt immédiat'}`);
      try {
        const r = await ctx.fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) { const j = await r.json(); if (j?.ok) return { version: j.version || null }; }
      } catch { /* pas encore prêt */ }
      await ctx.attendre(300);
    }
    throw new Arret('Le Grimoire démarré sur la copie ne répond pas (délai dépassé).');
  } finally {
    if (!fin) {
      const parti = new Promise((r) => p.once('exit', r));
      p.kill();
      await Promise.race([parti, new Promise((r) => setTimeout(r, 5000))]);
    }
  }
}

/**
 * Test de restauration d'une copie, sur cet ordinateur, sans toucher au serveur : extraction dans un dossier temporaire,
 * contenu attendu (MANIFEST, base, secret, configuration), intégrité de la base (scripts/backup.mjs --verify), puis le
 * Grimoire démarré sur ces données (demarrer : true). Le dossier temporaire est toujours effacé. Ne lève pas : rend
 * { date, ok, archive, version, counts, migrations, uploads, secret, env, app, error, dureeMs }.
 */
export async function testerRestauration(ctx, fichier, { demarrer = true } = {}) {
  const debut = Date.now();
  const res = { date: new Date(ctx.maintenant()).toISOString(), ok: false, archive: path.basename(fichier), version: null, counts: {}, migrations: null, uploads: null, secret: false, env: false, app: null, error: null };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-test-restauration-'));
  try {
    extraireTarGz(fs.readFileSync(fichier), tmp);
    const manifeste = fs.existsSync(path.join(tmp, 'MANIFEST.txt')) ? fs.readFileSync(path.join(tmp, 'MANIFEST.txt'), 'utf8') : '';
    res.version = /^version=(.*)$/m.exec(manifeste)?.[1]?.trim() || null;
    const db = path.join(tmp, 'grimoire.db');
    if (!fs.existsSync(db)) throw new Arret('grimoire.db absent : ce n’est pas une sauvegarde du Grimoire.');
    res.secret = fs.existsSync(path.join(tmp, 'secret'));
    res.env = fs.existsSync(path.join(tmp, '.env')); // présence seulement : son contenu n'est jamais lu
    res.uploads = compterFichiers(path.join(tmp, 'uploads'));
    const { verify } = await import(pathToFileURL(path.join(ICI, 'backup.mjs')).href);
    const v = verify(db);
    if (v.integrity !== 'ok') throw new Arret(`Base abîmée (integrity_check : ${v.integrity}).`);
    res.counts = v.counts;
    res.migrations = v.migrations.length;
    if (demarrer) {
      // données de l'appli seules : la base, les fichiers envoyés, le secret (pas les clés de notification)
      const donnees = path.join(tmp, 'donnees');
      fs.mkdirSync(donnees);
      fs.renameSync(db, path.join(donnees, 'grimoire.db'));
      if (fs.existsSync(path.join(tmp, 'uploads'))) fs.renameSync(path.join(tmp, 'uploads'), path.join(donnees, 'uploads'));
      if (res.secret) fs.copyFileSync(path.join(tmp, 'secret'), path.join(donnees, 'secret'));
      const app = await demarrerCopie(ctx, donnees);
      res.app = `ok${app.version ? ` (${app.version})` : ''}`;
    }
    res.ok = true;
  } catch (e) {
    res.error = e instanceof Arret ? e.message : `${e?.code === 'ERR_MODULE_NOT_FOUND' ? 'dépendances absentes (lance npm ci dans le dossier du Grimoire) : ' : ''}${e?.message || e}`;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* fichier encore ouvert : effacé au prochain nettoyage du système */ }
    res.dureeMs = Date.now() - debut;
  }
  return res;
}

const lireJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const resumeTest = (t) => (t.ok
  ? `réussi : base intègre (${Object.entries(t.counts || {}).filter(([, n]) => n != null).map(([k, n]) => `${k} ${n}`).join(', ')}), fichiers envoyés ${t.uploads ?? 0}, secret ${t.secret ? 'présent' : 'absent'}${t.app ? `, Grimoire démarré ${t.app}` : ''}`
  : `ÉCHEC : ${t.error}`);

/**
 * Copie quotidienne (tâche planifiée) : rapatrie la dernière sauvegarde du serveur (empreinte vérifiée), range les
 * anciennes copies, teste la restauration au premier passage puis tous les 30 jours (ou avec tester), et note le
 * tout sur le serveur (repère lu par le bilan de santé et les alertes). Une ligne par passage dans copie.log.
 */
export async function copieQuotidienne(ctx, { tester = false } = {}) {
  const { log, config } = ctx;
  if (!config.sauvegardes) throw new Arret('Indique le dossier « sauvegardes » dans la configuration (là où les copies arrivent).', 2);
  const journal = (m) => { try { fs.appendFileSync(path.join(config.sauvegardes, JOURNAL_COPIE), `${new Date(ctx.maintenant()).toISOString()} ${m}\n`); } catch { /* dossier absent */ } };
  let copie;
  try { copie = await copierSauvegarde(ctx, 'derniere'); } catch (e) { journal(`ÉCHEC copie : ${e.message}`); throw e; }
  const fichierEtat = path.join(config.sauvegardes, ETAT_COPIE);
  const etat = lireJson(fichierEtat) || {};
  // rangement
  const retirees = [];
  if (config.garder !== false) {
    for (const n of aRetirer(fs.readdirSync(config.sauvegardes), config.garder || {})) {
      if (n === path.basename(copie.local)) continue;
      try { fs.rmSync(path.join(config.sauvegardes, n)); retirees.push(n); } catch (e) { log.warn(`Ancienne copie non retirée (${n}) : ${e.message}`); }
    }
    if (retirees.length) log.ok(`Anciennes copies retirées : ${retirees.length}`);
  }
  // test de restauration
  let test = null;
  const dernier = etat.dernierTest;
  if (tester || !dernier?.ok || ctx.maintenant() - Date.parse(dernier.date) > TEST_TOUS_LES_JOURS * JOUR_MS) {
    log.info('Test de restauration de la copie (sur cet ordinateur, le serveur n’est pas touché)…');
    test = await (ctx.testerRestauration || testerRestauration)(ctx, copie.local);
    if (test.ok) log.ok(`Test de restauration ${resumeTest(test)}`); else log.warn(`Test de restauration ${resumeTest(test)}`);
    etat.dernierTest = test;
  }
  const date = new Date(ctx.maintenant()).toISOString();
  etat.derniereCopie = { date, archive: path.basename(copie.local), octets: copie.octets, sha256: copie.sha256 };
  try { fs.writeFileSync(fichierEtat, `${JSON.stringify(etat, null, 2)}\n`); } catch (e) { log.warn(`État de la copie non enregistré : ${e.message}`); }
  // repère sur le serveur (sans gravité s'il échoue : la copie, elle, est faite)
  const repere = { date, archive: path.basename(copie.local), bytes: copie.octets, sha256: copie.sha256, dest: 'ordinateur', restoreTest: test };
  let note = false;
  try {
    const r = await ctx.ssh.lancer(commandeDistante(config, 'copie-faite', JSON.stringify(repere)), { entree: ctx.script() });
    note = r.code === 0 && /@@COPIE ok/.test(r.stdout);
    if (!note) log.warn(`Copie faite, mais le serveur n’a pas pu la noter : ${erreurSsh(r)}`);
  } catch (e) { log.warn(`Copie faite, mais le serveur n’a pas pu la noter : ${e.message}`); }
  journal(`copie ${path.basename(copie.local)}${copie.deja ? ' (déjà là)' : ''}${retirees.length ? ` ; retirées ${retirees.length}` : ''}${test ? ` ; test de restauration ${resumeTest(test)}` : ''}${note ? '' : ' ; repère non noté sur le serveur'}`);
  if (test && !test.ok) throw new Arret(`Test de restauration en échec : ${test.error}`);
  return { copie, retirees, test, note };
}

/** Texte PowerShell qui (ré)installe la tâche planifiée Windows de la copie quotidienne (pur : testé). */
export function scriptTache({ node, script, dossier, config = null, heure = '12:30', visible = false }) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) throw new Arret('--heure attend HH:MM (par exemple 12:30).', 2);
  const q = (x) => `'${String(x).replace(/'/g, "''")}'`;
  const args = [`"${script}"`, 'copie', ...(config ? ['--config', `"${config}"`] : [])].join(' ');
  // conhost --headless : pas de fenêtre à chaque passage (Windows 10 1903 et plus) ; --visible pour la voir
  const action = visible
    ? `New-ScheduledTaskAction -Execute ${q(node)} -Argument ${q(args)} -WorkingDirectory ${q(dossier)}`
    : `New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ${q(`--headless "${node}" ${args}`)} -WorkingDirectory ${q(dossier)}`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$a = ${action}`,
    `$t = New-ScheduledTaskTrigger -Daily -At ${q(heure)}`,
    // rattrapée dès que l'ordinateur est allumé s'il était éteint à l'heure prévue ; seulement avec le réseau
    '$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)',
    `Register-ScheduledTask -TaskName ${q(TACHE)} -Description ${q('Copie quotidienne des sauvegardes du Grimoire de la Guilde sur cet ordinateur (node scripts/serveur.mjs copie).')} -Action $a -Trigger $t -Settings $s -Force | Out-Null`,
    `Write-Output ${q(`Tâche « ${TACHE} » installée : chaque jour à ${heure}, rattrapée au démarrage de l'ordinateur.`)}`,
  ].join('\n');
}
export const scriptRetraitTache = () => `Unregister-ScheduledTask -TaskName '${TACHE.replace(/'/g, "''")}' -Confirm:$false\nWrite-Output 'Tâche retirée.'`;

async function powershell(texte) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', texte], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    p.stdout.on('data', (b) => out.push(b));
    p.stderr.on('data', (b) => err.push(b));
    p.on('error', (e) => reject(new Arret(`PowerShell : ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out).toString('utf8').trim()) : reject(new Arret(`PowerShell (code ${code}) : ${Buffer.concat(err).toString('utf8').trim().split(/\r?\n/).slice(-3).join(' / ')}`))));
  });
}
export async function installerTache(ctx, { heure, visible, fichierConfig, desinstaller = false } = {}) {
  if (process.platform !== 'win32') {
    const ligne = `30 12 * * * cd ${shq(path.resolve(ICI, '..'))} && ${shq(process.execPath)} scripts/serveur.mjs copie${fichierConfig ? ` --config ${shq(fichierConfig)}` : ''} >/dev/null 2>&1`;
    ctx.log.brut(`Hors de Windows, ajoute cette ligne à ta table cron (crontab -e) :\n  ${ligne}`);
    return { cron: ligne };
  }
  const texte = desinstaller ? scriptRetraitTache() : scriptTache({ node: process.execPath, script: path.join(ICI, 'serveur.mjs'), dossier: path.resolve(ICI, '..'), config: fichierConfig, heure, visible });
  const out = await powershell(texte);
  ctx.log.ok(out);
  return { ok: true };
}

async function attendreVersionPublique(ctx, version) {
  const limite = ctx.maintenant() + DELAI_PUBLIC_MS;
  let pub;
  for (;;) {
    pub = await santePublique(ctx);
    if (pub.ok && pub.version === version) return pub;
    if (ctx.maintenant() > limite) return pub;
    await ctx.attendre(5_000);
  }
}

export async function deployer(ctx, fichier, options = {}) {
  const { log, config } = ctx;
  // 1. vérifications, sans rien modifier
  if (!fichier) throw new Arret('Indique l’archive à déployer : node scripts/serveur.mjs deployer chemin/grimoire-vX.Y.Z.tar.gz', 2);
  if (!fs.existsSync(fichier)) throw new Arret(`Archive introuvable : ${fichier}`, 2);
  const nom = path.basename(fichier);
  if (!ARCHIVE_SURE.test(nom)) throw new Arret(`Nom d’archive inattendu : ${nom} (lettres, chiffres, « . », « - », « _ », se terminant par .tar.gz).`, 2);
  const tampon = fs.readFileSync(fichier);
  const archive = { ...lireArchive(tampon), fichier: nom, octets: tampon.length, sha256: sha256(tampon) };
  log.ok(`Archive ${nom} : Grimoire ${archive.version} (${formatOctets(archive.octets)}, ${archive.fichiers} fichiers).`);
  const etat = await etatServeur(ctx);
  log.ok(`Serveur joint : ${etat.hote || config.hote}, Grimoire ${etat.version_service || etat.version_code || '?'} (${etat.sante || '?'}).`);
  const avecInstantane = Boolean(config.ovh) && !options['sans-instantane'];
  const ovh = avecInstantane ? await etatOvh(ctx) : null;
  if (ovh) log.ok(`OVH joint : VPS « ${ovh.vps.nom} » (${ovh.vps.etat}), instantané : ${ovh.instantane.existe ? ovh.instantane.date : 'aucun'}.`);
  const plan = planDeploiement({ config, etat, archive, ovh, options });

  log.brut('');
  log.brut(`Déploiement prévu sur ${config.utilisateur}@${config.hote} : ${plan.enService || '?'} → ${archive.version}`);
  plan.etapes.forEach((e, i) => log.brut(`  ${i + 1}. ${e}`));
  log.brut('');
  for (const a of [...plan.avertissements, ...avertissementsGeneraux(ctx, etat, ovh)]) log.warn(a);
  if (plan.erreurs.length) {
    for (const e of plan.erreurs) log.warn(e);
    throw new Arret('Déploiement impossible en l’état : rien n’a été modifié.');
  }
  if (options.essai) {
    log.ok('Essai terminé : tout est prêt, rien n’a été modifié.');
    return { essai: true, plan, archive };
  }
  if (!options.oui && !(await ctx.confirmer('Tape OUI pour lancer la mise à jour : '))) throw new Arret('Annulé : rien n’a été modifié.', 3);

  // 2. instantané du VPS
  let instantane = null;
  if (plan.instantane) instantane = await prendreInstantane(ctx, archive.version, ovh.instantane);
  // 3. envoi
  const distant = await envoyerArchive(ctx, fichier, archive);
  // 4. mise à jour (update.sh, détachée)
  log.info('Mise à jour sur le serveur (update.sh)…');
  const maj = await executerMiseAJour(ctx, 'lancer', distant, horodatage(ctx.maintenant()));
  let echec = null;
  if (maj.fin == null) {
    echec = maj.journal
      ? 'La connexion s’est interrompue pendant la mise à jour, qui continue sur le serveur : « node scripts/serveur.mjs suivre » affiche la suite.'
      : `La mise à jour n’a pas pu être lancée : ${erreurSsh(maj)}`;
  } else if (maj.fin === 'perdu') {
    echec = 'La mise à jour s’est arrêtée sans code de sortie (serveur redémarré ?) : vérifie avec « node scripts/serveur.mjs etat ».';
  } else if (maj.fin !== '0') {
    echec = `update.sh a échoué (code ${maj.fin}) : voir son journal ci-dessus (le retour à l’image précédente est automatique quand la nouvelle ne répond pas).`;
  }
  // 5. contrôle public
  let pub = null;
  if (!echec) {
    log.info(`Contrôle de https://${config.domaine}/api/health…`);
    pub = await attendreVersionPublique(ctx, archive.version);
    if (pub.ok && pub.version === archive.version) log.ok(`https://${config.domaine} répond en ${pub.version}.`);
    else echec = `update.sh a réussi mais https://${config.domaine}/api/health ne donne pas la ${archive.version} (${pub.version ? `version ${pub.version}` : pub.erreur || `HTTP ${pub.status}`}).`;
  } else if (maj.fin != null) {
    pub = await santePublique(ctx);
  }
  // 6. copie de la sauvegarde d'avant mise à jour (même en cas d'échec : c'est là qu'elle sert)
  let copie = null;
  if (config.sauvegardes && maj.sauvegarde) {
    try { copie = await copierSauvegarde(ctx, maj.sauvegarde); } catch (e) { log.warn(`${e.message} (la mise à jour, elle, n’est pas concernée)`); }
  }
  // 7. bilan
  log.brut('');
  log.brut('Bilan');
  log.brut(`  Version : ${plan.enService || '?'} → ${pub?.version ?? '?'} (attendue : ${archive.version})`);
  if (instantane) log.brut(`  Instantané OVH : ${instantane.creationDate ?? '?'} (« ${instantane.description ?? ''} »)`);
  if (maj.sauvegarde) log.brut(`  Sauvegarde d’avant mise à jour : ${maj.sauvegarde}${copie ? ` ; copie ici : ${copie.local}` : ''}`);
  log.brut('  Retour arrière, si besoin :');
  log.brut(`    code : node scripts/serveur.mjs deployer <archive de la ${plan.enService || 'version précédente'}> --version-anterieure`);
  if (maj.sauvegarde) log.brut(`    données (efface ce qui a été écrit depuis) : sudo ${config.racine}/deploy/restore.sh ${maj.sauvegarde}`);
  if (instantane) log.brut('    tout le VPS, en dernier recours : restaurer l’instantané dans l’espace client OVH (VPS → Instantané)');
  if (echec) throw new Arret(echec);
  log.ok(`Grimoire ${archive.version} en service.`);
  return { archive, plan, instantane, publique: pub, sauvegarde: maj.sauvegarde, copie };
}

export async function suivre(ctx) {
  const maj = await executerMiseAJour(ctx, 'suivre');
  if (maj.fin == null) throw new Arret(maj.journal ? 'Connexion interrompue : relance « suivre ».' : `Lecture du journal impossible : ${erreurSsh(maj)}`);
  if (maj.fin === 'perdu') throw new Arret('La dernière mise à jour s’est arrêtée sans code de sortie (serveur redémarré ?).');
  if (maj.fin !== '0') throw new Arret(`La dernière mise à jour a échoué (code ${maj.fin}).`);
  const pub = await santePublique(ctx);
  ctx.log.ok(`Dernière mise à jour réussie ; https://${ctx.config.domaine} répond en ${pub.version ?? '?'}.`);
  return maj;
}

// ---------------------------------------------------------------- ligne de commande
function aide() {
  const lignes = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split(/\r?\n/).slice(1);
  const fin = lignes.findIndex((l) => !l.startsWith('//'));
  return lignes.slice(0, fin).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
}

export async function main(argv = process.argv.slice(2), surcharges = {}) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        config: { type: 'string' },
        essai: { type: 'boolean' },
        oui: { type: 'boolean' },
        'sans-instantane': { type: 'boolean' },
        'remplacer-instantane': { type: 'boolean' },
        'version-anterieure': { type: 'boolean' },
        nouvelle: { type: 'boolean' },
        tester: { type: 'boolean' },
        installer: { type: 'boolean' },
        desinstaller: { type: 'boolean' },
        heure: { type: 'string' },
        visible: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    throw new Arret(`${e.message}\n\n${aide()}`, 2);
  }
  const { values: o, positionals } = parsed;
  const [commande, ...reste] = positionals;
  if (o.help || !commande) { console.log(aide()); return o.help ? 0 : 2; }
  if (!['etat', 'deployer', 'sauvegarde', 'suivre', 'copie'].includes(commande)) throw new Arret(`Commande inconnue : ${commande}\n\n${aide()}`, 2);
  const fichierConfig = o.config ? path.resolve(o.config) : CONFIG_DEFAUT;
  if (!fs.existsSync(fichierConfig)) throw new Arret(`Configuration introuvable : ${fichierConfig} (modèle : docs/GUIDE_DEPLOIEMENT.md § 10.6).`, 2);
  const config = lireConfig(fs.readFileSync(fichierConfig, 'utf8'), fichierConfig);
  if (commande === 'copie' && (o.installer || o.desinstaller)) {
    await installerTache(creerContexte(config, surcharges), { heure: o.heure || '12:30', visible: !!o.visible, fichierConfig: o.config ? fichierConfig : null, desinstaller: !!o.desinstaller });
    return 0;
  }
  if (!fs.existsSync(config.cle)) throw new Arret(`Clé SSH introuvable : ${config.cle}`, 2);
  const ctx = creerContexte(config, surcharges);
  if (commande === 'etat') await afficherEtat(ctx);
  else if (commande === 'deployer') await deployer(ctx, reste[0] && path.resolve(reste[0]), o);
  else if (commande === 'sauvegarde') await copierSauvegarde(ctx, o.nouvelle ? 'nouvelle' : 'derniere');
  else if (commande === 'copie') await copieQuotidienne(ctx, { tester: !!o.tester });
  else await suivre(ctx);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      if (e instanceof Arret) { console.error(`ERREUR ${e.message}`); process.exit(e.code); }
      console.error(e);
      process.exit(1);
    },
  );
}
