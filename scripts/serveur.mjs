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
//   node scripts/serveur.mjs retour [--oui]              (2.13) pendant la fenêtre de retour d'une mise à jour sans coupure :
//        revient tout de suite à la version d'avant, toujours en marche (sans redémarrage)
//   node scripts/serveur.mjs copie                       copie quotidienne : rapatrie ici la dernière sauvegarde, range les
//        anciennes (14 dernières + 1 par mois sur 12 mois), teste la restauration tous les 30 jours, le note sur le serveur
//        --tester                 teste la restauration maintenant
//        --installer [--heure HH:MM] [--visible]   tâche planifiée Windows (chaque jour, rattrapée quand l'ordinateur s'allume)
//        --desinstaller           retire la tâche planifiée
//   node scripts/serveur.mjs essai <archive.tar.gz>      environnement d'essai : cette version sur une COPIE des données, à
//        une adresse à part (https://essai.<domaine>, ou tunnel SSH), sans rien envoyer (GRIMOIRE_ESSAI=1) ; la production
//        (base, conteneur, deploy/.env, instantané OVH) n'est pas touchée
//        --dry-run                à blanc : plan et fichiers qui seraient écrits sur le serveur, sans s'y connecter
//        --nouvelle               copie une sauvegarde neuve (backup.sh) plutôt que la dernière sauvegarde du serveur
//        --pseudonymiser          (3.2) copie pseudonymisée : noms, adresses, textes privés et secrets remplacés
//        --adresse <nom>          autre adresse que essai.<domaine> (enregistrement DNS vers ce serveur)
//        --oui                    lance sans poser la question
//   node scripts/serveur.mjs essai --etat                où en est l'environnement d'essai ; ne modifie rien
//   node scripts/serveur.mjs essai --effacer [--oui]     arrête l'essai et efface sa copie des données, son image et son adresse
//   node scripts/serveur.mjs continu --verifier          (3.2) sauvegarde continue de la base (un relevé du journal par minute) :
//        --appliquer [--oui]      l'allume (coupée par défaut) ; --retirer [--effacer] [--oui] l'éteint (et efface le journal)
//   node scripts/serveur.mjs cle --creer [--fichier F]   (3.2) crée la clé qui chiffre les copies arrivées sur cet ordinateur
//        (AES-256-GCM ; à déclarer dans « chiffrement » de la configuration ; elle ne quitte jamais cet ordinateur)
//   node scripts/serveur.mjs deposer <archive.tar.gz>    (3.2) dépose l'archive sur le serveur : Réglages → Administration → Mise à
//        jour montre ses notes et la commande exacte à lancer (rien n'est lancé)
//   node scripts/serveur.mjs durcir --verifier           (3.2) durcissement du serveur : mises à jour de sécurité, pare-feu,
//        protection SSH, image à jour, dépendances ; ne modifie rien. --appliquer [--image-hebdo] [--oui] / --retirer [--oui]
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
import dns from 'node:dns';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chargerCle, chiffrerFichier, dechiffrerFichier, empreinteTexte, nouvelleCle, SUFFIXE as SUFFIXE_CHIFFRE, ErreurChiffre } from './chiffre.mjs';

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
    // 3.2 (SV2) : fichier de la clé qui chiffre les copies arrivées sur cet ordinateur (null : copies en clair)
    chiffrement: typeof c.chiffrement === 'string' && c.chiffrement.trim() ? developperChemin(c.chiffrement) : null,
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
  // 2.7 (A5) : la version sait-elle tourner en environnement d'essai (GRIMOIRE_ESSAI : aucune sortie) ?
  return { racine: racine.replace(/\/$/, ''), version: pkg.version, fichiers: noms.size, essai: noms.has(`${racine}server/lib/essai.js`) };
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
  /**
   * @param {any} commande
   * @param {{ entree?: any, versFichier?: any, surLigne?: any }} [options] entree : texte ou flux lisible
   */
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
/*
 * 4.3 (copie hors serveur) : le pare-feu du serveur (deploy/install.sh et deploy/durcir.sh : « ufw limit » sur le port
 * SSH) refuse toute nouvelle connexion d'une adresse qui en a ouvert 6 dans les 30 dernières secondes. La copie du jour
 * en ouvre une à la suite pour chaque étape (sauvegarde, lire, continu-liste, un lot de 250 fichiers du journal
 * continu, copie-faite) : dès que le journal continu dépasse 250 fichiers (deux lots), la sixième, celle qui note la
 * copie sur le serveur, était refusée chaque jour (« repère non noté sur le serveur »). Les connexions d'un même
 * contexte sont donc cadencées : au plus SSH_RAFALE départs par fenêtre de SSH_FENETRE_MS (une place reste libre pour
 * une session ouverte à la main au même moment), sinon on attend que le plus ancien sorte de la fenêtre.
 */
export const SSH_FENETRE_MS = 30_000;
export const SSH_RAFALE = 4;
export const SSH_CADENCE = Symbol('ssh cadencé');
/** Client SSH cadencé (idempotent) ; horloge : { maintenant(), attendre(ms) }, lues à chaque appel. */
export function cadencerSsh(ssh, horloge) {
  if (!ssh || ssh[SSH_CADENCE]) return ssh;
  const departs = [];
  async function lancer(commande, options) {
    for (;;) {
      const t = horloge.maintenant();
      while (departs.length && t - departs[0] >= SSH_FENETRE_MS) departs.shift();
      if (departs.length < SSH_RAFALE) break;
      await horloge.attendre(departs[0] + SSH_FENETRE_MS + 1000 - t);
    }
    departs.push(horloge.maintenant());
    return ssh.lancer(commande, options);
  }
  return { ...ssh, lancer, [SSH_CADENCE]: true };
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
    resoudre: async (nom) => (await dns.promises.lookup(nom, { all: true })).map((a) => a.address),
    ...surcharges,
  };
  if (!('ovh' in surcharges) && config.ovh && fs.existsSync(config.ovh.conf)) {
    ctx.ovh = clientOvh(identifiantsOvh(fs.readFileSync(config.ovh.conf, 'utf8'), config.ovh.conf), { fetch: ctx.fetch });
  }
  // 4.3 : le vrai client SSH est cadencé (pare-feu du serveur : 6 connexions en 30 s au plus, voir cadencerSsh)
  if (!('ssh' in surcharges)) ctx.ssh = cadencerSsh(ctx.ssh, ctx);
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
  if (etat.caddy_admin === '') a.push('L’API d’administration de Caddy ne répond pas dans son conteneur : les mises à jour se feront par redémarrage (5 à 10 s de coupure) au lieu de la bascule sans coupure.');
  if (etat.redemarrage_requis === '1') a.push('Le système du serveur attend un redémarrage (mises à jour de sécurité) : à faire à un moment calme.');
  if (etat.essai === '1') a.push(`Un environnement d’essai est en place (Grimoire ${etat.essai_version || '?'}, ${etat.essai_sante || '?'}) : node scripts/serveur.mjs essai --effacer une fois l’essai fini.`);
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
  if (etat.bascule === '1') log.brut(`  ${texteBascule(ctx, etat)}`);
  if (etat.relais_version || etat.relais_sante) log.brut(`  Conteneur relais (bascule) : Grimoire ${etat.relais_version || '?'} (${etat.relais_sante || '?'})`);
  if (etat.caddy_admin != null) log.brut(`  ${texteCaddy(etat)}`);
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
  const interrompue = etat.bascule === '1' && ['demarrage', 'bascule'].includes(etat.bascule_phase);
  if (interrompue && etat.caddy_amont_reel === 'app') avertissements.push(`La mise à jour précédente (${etat.bascule_ancienne || '?'} → ${etat.bascule_nouvelle || '?'}) s’est arrêtée pendant la bascule et Caddy sert toujours la ${etat.bascule_ancienne || 'version d’avant'} : update.sh la refermera d’abord (relais arrêté), puis fera cette mise à jour.`);
  else if (interrompue && etat.caddy_amont_reel !== 'relais') erreurs.push(`La mise à jour précédente (${etat.bascule_ancienne || '?'} → ${etat.bascule_nouvelle || '?'}) s’est arrêtée pendant la bascule, et la configuration active de Caddy est illisible (API d’administration : ${etat.caddy_admin || 'aucune réponse'}) : impossible de savoir quelle version il sert. Rien n’est lancé ; voir sudo ${config.racine}/deploy/update.sh --etat sur le serveur.`);
  else if (etat.bascule === '1') avertissements.push(`La fenêtre de retour de la mise à jour précédente (${etat.bascule_ancienne || '?'} → ${etat.bascule_nouvelle || '?'}) est encore ouverte : update.sh la fermera d’abord (la ${etat.bascule_nouvelle || 'nouvelle version'} reste en service).`);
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
  // 2.13 (SV1) : un update.sh qui connaît la bascule sans coupure (celui du serveur, d'avant cette mise à jour, est celui qui tourne)
  etapes.push(etat.bascule_ok === '1'
    ? 'deploy/update.sh : sauvegarde, construction (3 à 5 min, le site reste en ligne), bascule sans coupure vers la nouvelle version (repli automatique : redémarrage de 5 à 10 s), contrôle de santé, retour automatique à l’image précédente en cas d’échec ; ensuite, retour instantané possible pendant la fenêtre de retour (node scripts/serveur.mjs retour)'
    : 'deploy/update.sh : sauvegarde, construction (3 à 5 min, le site reste en ligne), redémarrage (5 à 10 s de coupure), contrôle de santé, retour automatique à l’image précédente en cas d’échec');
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
  ctx.log.info(`Envoi de ${archive.fichier} (${formatOctets(archive.octets)})…`);
  const distant = await envoyerFichier(ctx, { nom: archive.fichier, entree: fs.createReadStream(fichier), sha256: archive.sha256, quoi: 'l’archive' });
  ctx.log.ok(`Archive reçue par le serveur, empreinte vérifiée : ${distant}`);
  return distant;
}
/** Dépose un fichier dans ~/grimoire-maj du compte SSH ; empreinte SHA-256 contrôlée ; renvoie son chemin sur le serveur. */
export async function envoyerFichier(ctx, { nom, entree, sha256: attendue, quoi = 'le fichier' }) {
  if (!/^[\w.+-]+$/.test(nom) || nom.startsWith('.')) throw new Arret(`Nom de fichier inattendu : ${nom}`);
  const cmd = `mkdir -p grimoire-maj && cat > grimoire-maj/${nom}.part && mv -f grimoire-maj/${nom}.part grimoire-maj/${nom} && sha256sum grimoire-maj/${nom} && readlink -f grimoire-maj/${nom}`;
  const r = await ctx.ssh.lancer(cmd, { entree });
  const [ligneHash, distant] = r.stdout.trim().split(/\r?\n/);
  const empreinte = /^([0-9a-f]{64})\s/.exec(ligneHash || '')?.[1];
  if (r.code !== 0 || !empreinte) throw new Arret(`Envoi de ${quoi} impossible : ${erreurSsh(r)}`);
  if (empreinte !== attendue) throw new Arret(`Envoi de ${quoi} : ce que le serveur a reçu ne correspond pas à ce qui a été envoyé (empreinte différente) : rien n’a été lancé. Relance la commande.`);
  if (!CHEMIN_DISTANT.test(distant || '')) throw new Arret(`Chemin inattendu sur le serveur : ${distant}`);
  return distant;
}

/** Lance (ou rejoint, avec mode « suivre ») la mise à jour sur le serveur et affiche son journal en direct. */
export async function executerMiseAJour(ctx, mode, ...args) {
  const { log } = ctx;
  let fin = null;
  let journal = null;
  let sauvegarde = null;
  let fenetre = null; // 2.13 : minutes de la fenêtre de retour annoncée par update.sh
  const reperes = {};
  const r = await ctx.ssh.lancer(commandeDistante(ctx.config, mode, ...args), {
    entree: ctx.script(),
    surLigne: (brute) => {
      const l = brute.replace(ANSI, '');
      if (l.startsWith('@@FIN ')) { fin = l.slice(6).trim(); return; }
      if (l.startsWith('@@JOURNAL ')) { journal = l.slice(10).trim(); log.info(`Journal sur le serveur : ${journal}`); return; }
      // repères de l'environnement d'essai (@@ESSAI_ADRESSE https://…, @@ESSAI_TUNNEL 3100)
      const m2 = /^@@(ESSAI_[A-Z_]+) (.*)$/.exec(l);
      if (m2) { reperes[m2[1]] = m2[2].trim(); return; }
      const m = /Sauvegarde d'avant mise à jour : (\S+\.tar\.gz)/.exec(l) || /restore\.sh (\S+\.tar\.gz)/.exec(l);
      if (m) sauvegarde = m[1];
      const f = /Retour instantané possible pendant (\d+) min/.exec(l);
      if (f) fenetre = Number(f[1]);
      log.brut(`   │ ${l}`);
    },
  });
  return { fin, journal, sauvegarde, fenetre, reperes, code: r.code, stderr: r.stderr };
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
  const cle = cleCopies(ctx);
  // copie chiffrée déjà là (écrite d'un coup, par renommage : présente = complète)
  if (cle && fs.existsSync(dest + SUFFIXE_CHIFFRE)) {
    log.ok(`Sauvegarde déjà copiée (chiffrée) : ${dest + SUFFIXE_CHIFFRE}`);
    return { chemin, local: dest + SUFFIXE_CHIFFRE, deja: true, octets: Number(taille), sha256: empreinte, chiffree: true };
  }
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
  if (cle) {
    // 3.2 (SV2) : la copie reste chiffrée sur cet ordinateur (AES-256-GCM) ; le fichier en clair est effacé
    try { await chiffrerFichier(part, dest + SUFFIXE_CHIFFRE, cle); } finally { fs.rmSync(part, { force: true }); }
    log.ok(`Sauvegarde copiée, empreinte vérifiée, chiffrée : ${dest + SUFFIXE_CHIFFRE} (${formatOctets(d.octets)})`);
    return { chemin, local: dest + SUFFIXE_CHIFFRE, deja: false, octets: d.octets, sha256: empreinte, chiffree: true };
  }
  fs.renameSync(part, dest);
  log.ok(`Sauvegarde copiée, empreinte vérifiée : ${dest} (${formatOctets(d.octets)})`);
  return { chemin, local: dest, deja: false, octets: d.octets, sha256: empreinte };
}

/** Clé de chiffrement des copies (3.2, SV2), lue une fois ; null sans « chiffrement » dans la configuration. */
export function cleCopies(ctx) {
  if (ctx.cle !== undefined) return ctx.cle;
  if (!ctx.config.chiffrement) { ctx.cle = null; return null; }
  try { ctx.cle = chargerCle(ctx.config.chiffrement); } catch (e) { throw new Arret(e.message, 2); }
  return ctx.cle;
}

// ---------------------------------------------------------------- journal continu (3.2, SV2)
export const DOSSIER_CONTINU = 'continu';
/** Fichiers du journal continu demandés par connexion SSH (une archive tar.gz par lot). */
export const CONTINU_LOT = 250;
const FICHIER_CONTINU = /^(\d{8}-\d{6})\/(base\.db\.gz|seg-\d{8}-\d{6}(?:-\d{1,3})?\.gdgw)$/;
export const CONTINU_JOURS_ICI = 7;

/**
 * Rapatrie ici les fichiers du journal continu qui manquent (empreinte vérifiée ; chiffrés si une clé est configurée),
 * puis retire les chaînes de plus de 7 jours. Rend { copies, deja, retirees }. Sans journal sur le serveur : rien.
 */
export async function copierContinu(ctx) {
  const { config, log } = ctx;
  const r = await ctx.ssh.lancer(commandeDistante(config, 'continu-liste'), { entree: ctx.script() });
  if (r.code !== 0) throw new Arret(`Liste du journal continu impossible : ${erreurSsh(r)}`);
  const fichiers = [...r.stdout.matchAll(/^@@CONTINU (\d+) ([0-9a-f]{64}) (\S+)$/gm)].map((m) => ({ octets: Number(m[1]), sha256: m[2], rel: m[3] })).filter((f) => FICHIER_CONTINU.test(f.rel));
  const cle = cleCopies(ctx);
  const racine = path.join(config.sauvegardes, DOSSIER_CONTINU);
  let copies = 0;
  // une seule connexion SSH par lot (tar.gz) : le pare-feu de SV4 limite les connexions SSH (6 par 30 s)
  const manquants = fichiers.filter((f) => {
    const dest = path.join(racine, ...f.rel.split('/'));
    return !(fs.existsSync(dest) || fs.existsSync(dest + SUFFIXE_CHIFFRE));
  });
  const deja = fichiers.length - manquants.length;
  for (let i = 0; i < manquants.length; i += CONTINU_LOT) {
    const lot = manquants.slice(i, i + CONTINU_LOT);
    fs.mkdirSync(racine, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(racine, '.lot-'));
    try {
      const tgz = path.join(tmp, 'lot.tar.gz');
      const d = await ctx.ssh.lancer(commandeDistante(config, 'lire-continu-lot', ...lot.map((f) => f.rel)), { entree: ctx.script(), versFichier: tgz });
      if (d.code !== 0) throw new Arret(`Copie du journal continu impossible : ${erreurSsh(d)}`);
      const x = path.join(tmp, 'x');
      extraireTarGz(fs.readFileSync(tgz), x);
      for (const f of lot) {
        const recu = path.join(x, ...f.rel.split('/'));
        let tampon;
        try { tampon = fs.readFileSync(recu); } catch { tampon = null; }
        if (!tampon || tampon.length !== f.octets || crypto.createHash('sha256').update(tampon).digest('hex') !== f.sha256) {
          throw new Arret(`Copie du journal continu incomplète (${f.rel}) : relance la copie.`);
        }
        const dest = path.join(racine, ...f.rel.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (cle) await chiffrerFichier(recu, dest + SUFFIXE_CHIFFRE, cle);
        else { fs.copyFileSync(recu, `${dest}.part`); fs.renameSync(`${dest}.part`, dest); }
        copies++;
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  const limite = ctx.maintenant() - CONTINU_JOURS_ICI * JOUR_MS;
  const retirees = [];
  if (fs.existsSync(racine)) {
    for (const n of fs.readdirSync(racine)) {
      if (n.startsWith('.lot-')) { fs.rmSync(path.join(racine, n), { recursive: true, force: true }); continue; } // lot interrompu
      const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(n);
      if (!m || Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) >= limite) continue;
      fs.rmSync(path.join(racine, n), { recursive: true, force: true });
      retirees.push(n);
    }
  }
  if (copies) log.ok(`Journal continu : ${copies} fichier(s) copié(s)${cle ? ', chiffrés' : ''} dans ${racine}.`);
  return { copies, deja, retirees, fichiers: fichiers.length };
}

// ---------------------------------------------------------------- copie quotidienne vers cet ordinateur (2.2.1)
export const ETAT_COPIE = '.grimoire-copie.json';
export const JOURNAL_COPIE = 'copie.log';
export const TACHE = 'Grimoire - copie des sauvegardes';
const NOM_COPIE = /^grimoire-(\d{8})-(\d{6})(?:-\d{1,3})?\.tar\.gz(?:\.chiffre)?$/;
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
    s.listen(0, '127.0.0.1', () => { const { port } = /** @type {import('node:net').AddressInfo} */ (s.address()); s.close(() => resolve(port)); });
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
  const res = { date: new Date(ctx.maintenant()).toISOString(), ok: false, archive: path.basename(fichier).replace(/\.chiffre$/, ''), version: null, counts: {}, migrations: null, uploads: null, secret: false, env: false, app: null, error: null };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-test-restauration-'));
  try {
    if (fichier.endsWith(SUFFIXE_CHIFFRE)) {
      // 3.2 (SV2) : copie chiffrée, déchiffrée dans le dossier temporaire (effacé ensuite) avec la clé de cet ordinateur
      const cle = cleCopies(ctx);
      if (!cle) throw new Arret('Copie chiffrée, mais aucune clé dans la configuration (« chiffrement »).');
      const clair = path.join(tmp, 'archive.tar.gz');
      try { await dechiffrerFichier(fichier, clair, cle); } catch (e) { throw e instanceof ErreurChiffre ? new Arret(e.message) : e; }
      fichier = clair;
    }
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

/**
 * 4.3 : repère envoyé au serveur (argument de « copie-faite », 4 000 caractères au plus) : le test de restauration est
 * réduit à ce que le serveur garde (server/services/offsite.js cleanRestore : message d'erreur de 300 caractères), et le
 * texte est en ASCII seul (lettres accentuées, apostrophes droites ou typographiques, guillemets « » en \uXXXX : JSON
 * valide, rien à interpréter par la ligne de commande de Windows, SSH, sudo ou bash, longueur identique en octets et en
 * caractères).
 */
export function repereServeur(repere) {
  const t = repere.restoreTest;
  const num = (n) => (n == null || !Number.isFinite(Number(n)) ? null : Number(n));
  const court = (x, n) => (x == null ? null : String(x).replace(/[\u0000-\u001f]/g, ' ').slice(0, n)); // eslint-disable-line no-control-regex
  const test = t && typeof t === 'object' ? {
    date: t.date, ok: t.ok === true, archive: court(t.archive, 120), version: court(t.version, 40),
    counts: Object.fromEntries(['users', 'campaigns', 'characters', 'entries', 'assets'].filter((k) => num(t.counts?.[k]) != null).map((k) => [k, num(t.counts[k])])),
    migrations: num(t.migrations), uploads: num(t.uploads), app: court(t.app, 40), error: t.ok === true ? null : court(t.error, 300),
  } : null;
  const m = { date: repere.date, archive: court(repere.archive, 120), bytes: num(repere.bytes), sha256: repere.sha256 || null, dest: repere.dest, restoreTest: test };
  return JSON.stringify(m).replace(/[\u007f-\uffff']/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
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
  // 4.3 : connexions SSH cadencées (pare-feu du serveur : au plus 6 en 30 s ; voir cadencerSsh)
  const c = { ...ctx, ssh: cadencerSsh(ctx.ssh, ctx) };
  let copie;
  try { copie = await copierSauvegarde(c, 'derniere'); } catch (e) { journal(`ÉCHEC copie : ${e.message}`); throw e; }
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
  // 3.2 (SV2) : journal continu (s'il est allumé sur le serveur) ; un échec n'empêche pas la copie de la nuit
  let continu = null;
  try { continu = await copierContinu(c); } catch (e) { log.warn(`Journal continu non copié : ${e.message}`); }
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
  let raison = '';
  // 4.3 : connexion refusée (code 255 de ssh : pare-feu, réseau) : un second essai, une fenêtre du pare-feu plus tard
  for (let essai = 0; essai < 2 && !note; essai++) {
    if (essai) await ctx.attendre(SSH_FENETRE_MS + 1000);
    try {
      const r = await c.ssh.lancer(commandeDistante(config, 'copie-faite', repereServeur(repere)), { entree: ctx.script() });
      note = r.code === 0 && /@@COPIE ok/.test(r.stdout);
      raison = note ? '' : erreurSsh(r);
      if (!note && r.code !== 255) break;
    } catch (e) { raison = e.message; }
  }
  if (!note) log.warn(`Copie faite, mais le serveur n’a pas pu la noter : ${raison}`);
  // la raison va aussi au journal (copie.log) : la tâche planifiée n'a pas de console
  journal(`copie ${path.basename(copie.local)}${copie.deja ? ' (déjà là)' : ''}${continu?.copies ? ` ; journal continu ${continu.copies}` : ''}${retirees.length ? ` ; retirées ${retirees.length}` : ''}${test ? ` ; test de restauration ${resumeTest(test)}` : ''}${note ? '' : ` ; repère non noté sur le serveur (${raison.replace(/\s+/g, ' ').slice(0, 300)})`}`);
  if (test && !test.ok) throw new Arret(`Test de restauration en échec : ${test.error}`);
  return { copie, retirees, test, note, continu };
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
/**
 * @param {any} ctx
 * @param {{ heure?: string, visible?: boolean, fichierConfig?: string, desinstaller?: boolean }} [options]
 */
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
  const archive = lireFichierArchive(fichier, 'deployer');
  log.ok(`Archive ${archive.fichier} : Grimoire ${archive.version} (${formatOctets(archive.octets)}, ${archive.fichiers} fichiers).`);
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
  if (maj.fenetre) log.brut(`    tout de suite, sans redémarrage (pendant ${maj.fenetre} min) : node scripts/serveur.mjs retour`);
  log.brut(`    code : node scripts/serveur.mjs deployer <archive de la ${plan.enService || 'version précédente'}> --version-anterieure`);
  if (maj.sauvegarde) log.brut(`    données (efface ce qui a été écrit depuis) : sudo ${config.racine}/deploy/restore.sh ${maj.sauvegarde}`);
  if (instantane) log.brut('    tout le VPS, en dernier recours : restaurer l’instantané dans l’espace client OVH (VPS → Instantané)');
  if (echec) throw new Arret(echec);
  log.ok(`Grimoire ${archive.version} en service.`);
  return { archive, plan, instantane, publique: pub, sauvegarde: maj.sauvegarde, copie };
}

/** Caddy vu de l'intérieur de son conteneur (3.0.1), en une ligne : amont servi, API d'administration, versions. */
export function texteCaddy(etat) {
  const amont = { app: '« app »', relais: '« relais » (nouvelle version)', autre: 'un autre amont' }[etat.caddy_amont_reel] || 'amont inconnu';
  const admin = etat.caddy_admin ? `lue par ${etat.caddy_admin.split(' ').join(', ')}` : 'muette';
  return `Caddy ${etat.caddy_version || '?'} : sert ${amont} ; API d’administration ${admin}${etat.caddy_localhost_ipv6 === '1' ? ' (« localhost » y désigne d’abord ::1)' : ''} ; Docker ${etat.docker_version || '?'}`;
}

/** Bascule en cours sur le serveur (2.13), en une ligne. */
function texteBascule(ctx, etat) {
  const fin = Number(etat.bascule_fin);
  const reste = Number.isFinite(fin) && fin > 0 ? Math.max(0, Math.ceil((fin * 1000 - ctx.maintenant()) / 60_000)) : null;
  return etat.bascule_phase === 'fenetre'
    ? `Bascule sans coupure : ${etat.bascule_nouvelle || '?'} en service, ${etat.bascule_ancienne || '?'} prête pour un retour instantané${reste != null ? ` encore ${reste} min` : ''} (node scripts/serveur.mjs retour)`
    : `Bascule sans coupure inachevée (phase « ${etat.bascule_phase || '?'} ») : la prochaine mise à jour la terminera d’abord (ou sudo ${ctx.config.racine}/deploy/update.sh --terminer)`;
}

/** Retour instantané à la version d'avant, pendant la fenêtre de retour d'une mise à jour sans coupure (2.13, SV1). */
export async function retour(ctx, options = {}) {
  const { log, config } = ctx;
  const etat = await etatServeur(ctx);
  if (etat.bascule_ok !== '1') throw new Arret('Ce serveur n’a pas encore la mise à jour sans coupure (update.sh d’avant la 2.13) : pour revenir en arrière, « deployer <archive précédente> --version-anterieure ».', 2);
  if (etat.bascule !== '1' || etat.bascule_phase !== 'fenetre') throw new Arret('Aucune fenêtre de retour ouverte sur le serveur (la dernière mise à jour est terminée) : pour revenir en arrière, « deployer <archive précédente> --version-anterieure ».', 2);
  if (etat.maj_en_cours === '1') throw new Arret('Une mise à jour est en cours sur le serveur (« node scripts/serveur.mjs suivre » pour la regarder).', 3);
  log.brut(texteBascule(ctx, etat));
  log.brut(`Retour : Caddy renvoie vers la ${etat.bascule_ancienne || 'version d’avant'} (toujours en marche, sans redémarrage), la ${etat.bascule_nouvelle || 'nouvelle version'} s’arrête. La base garde ce que la nouvelle version a écrit (comme un retour arrière classique).`);
  if (!options.oui && !(await ctx.confirmer('Tape OUI pour revenir à la version d’avant : '))) throw new Arret('Annulé : rien n’a été modifié.', 3);
  const maj = await executerMiseAJour(ctx, 'retour', horodatage(ctx.maintenant()));
  if (maj.fin == null) throw new Arret(maj.journal ? 'Connexion interrompue pendant le retour, qui continue sur le serveur : « node scripts/serveur.mjs suivre » affiche la suite.' : `Le retour n’a pas pu être lancé : ${erreurSsh(maj)}`);
  if (maj.fin !== '0') throw new Arret(`Le retour a échoué (code ${maj.fin}) : voir son journal ci-dessus (la nouvelle version reste en service).`);
  const pub = await santePublique(ctx);
  if (pub.ok) log.ok(`Retour fait : https://${config.domaine} répond en ${pub.version}.`);
  else log.warn(`Retour fait, mais https://${config.domaine}/api/health ne répond pas d’ici (${pub.erreur || `HTTP ${pub.status}`}).`);
  return { maj, publique: pub };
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

// ---------------------------------------------------------------- environnement d'essai (2.7, chantier A5)
/* Une version tourne sur une COPIE des données, à côté de la production, avant le vrai déploiement :
   - même machine (rien à louer) : projet Docker Compose à part « grimoire-essai », image grimoire-app:essai, conteneur
     grimoire-essai, données dans /var/lib/grimoire-essai/data (copie d'une sauvegarde : la base en service n'est jamais
     ouverte) ; GRIMOIRE_ESSAI=1 : aucune sortie (push, Slack, courriels, Claude payé par d'autres, alertes, rappels) ;
   - adresse : un sous-domaine (essai.<domaine>) servi par le Caddy en service (fichier importé par deploy/Caddyfile, Caddy
     rechargé sans coupure ; certificat HTTPS automatique) ; à défaut (Caddy d'une version d'avant la 2.7), tunnel SSH vers
     127.0.0.1:3100. Un sous-domaine plutôt qu'un autre port : les cookies ne distinguent pas les ports (la session de
     l'essai écraserait celle du vrai Grimoire dans le navigateur) et aucun port de plus à ouvrir dans le pare-feu.
   Le travail sur le serveur est un script bash écrit ici (scriptEssai, scriptEffacerEssai : fonctions pures, testées),
   déposé avec son empreinte et lancé en tâche détachée par serveur-distant.sh (essai-tache). */
export const ESSAI = Object.freeze({
  dossier: '/var/lib/grimoire-essai', projet: 'grimoire-essai', service: 'essai', conteneur: 'grimoire-essai',
  image: 'grimoire-app:essai', reseau: 'grimoire_default', port: 3100,
});
const NOM_HOTE = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const DISQUE_ESSAI = 3 * 1024 ** 3;

/** Adresse de l'essai : essai.<domaine> par défaut ; jamais celle de la production. */
export function adresseEssai(config, adresse) {
  const a = String(adresse || `essai.${config.domaine}`).trim().toLowerCase().replace(/\.$/, '');
  if (!NOM_HOTE.test(a)) throw new Arret(`Adresse d’essai invalide : « ${a} » (un nom de domaine, sans https:// ni /).`, 2);
  if (a === config.domaine.toLowerCase()) throw new Arret('L’adresse de l’essai doit être différente de celle du vrai Grimoire.', 2);
  return a;
}

/** docker-compose.yml de l'essai (projet à part ; service « essai », jamais « app »). */
export function composeEssai({ racine, adresse, dossier = ESSAI.dossier }) {
  return `# Environnement d'essai du Grimoire (écrit par scripts/serveur.mjs essai ; « essai --effacer » le retire).
# Projet séparé de la production (« grimoire ») : son conteneur, son image, sa copie des données. Le service s'appelle
# « essai » et pas « app » : sur le réseau partagé avec Caddy, « app » désigne la production, et le réutiliser enverrait
# une partie du vrai trafic vers l'essai. Réglages : ceux de la production (lus seulement), puis ceux de l'essai.
name: ${ESSAI.projet}

services:
  ${ESSAI.service}:
    image: ${ESSAI.image}
    container_name: ${ESSAI.conteneur}
    restart: "no"
    env_file:
      - ${racine}/deploy/.env
      - ${dossier}/essai.env
    environment:
      NODE_ENV: production
      DATA_DIR: /data
      PORT: "3000"
      TRUST_PROXY: "1"
      # aucune sortie : push, Slack, courriels, Claude avec la clé du serveur ou d'une campagne, alertes, rappels
      GRIMOIRE_ESSAI: "1"
      BASE_URL: https://${adresse}
      ANTHROPIC_API_KEY: ""
      VAPID_PUBLIC_KEY: ""
      VAPID_PRIVATE_KEY: ""
      VAPID_AUTO: "0"
      ALERTS: "0"
      HEALTHCHECK_PING_URL: ""
      RCLONE_REMOTE: ""
    user: "\${APP_UID:-1000}:\${APP_GID:-1000}"
    volumes:
      - ${dossier}/data:/data
    # joignable seulement depuis le serveur lui-même (tunnel SSH) ; Caddy passe par le réseau partagé
    ports:
      - "127.0.0.1:${ESSAI.port}:3000"
    stop_grace_period: 20s
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "2"
    networks:
      - caddy

networks:
  caddy:
    name: ${ESSAI.reseau}
    external: true
`;
}

/** Site Caddy de l'essai (importé par deploy/Caddyfile depuis /etc/caddy/essai.d/). */
export function caddyEssai({ adresse }) {
  return `# Environnement d'essai du Grimoire (écrit par scripts/serveur.mjs essai ; importé par deploy/Caddyfile).
${adresse} {
	request_body {
		max_size {$MAX_REQUEST_BODY:25MB}
	}
	header {
		-Server
		X-Robots-Tag "noindex, nofollow"
	}
	reverse_proxy ${ESSAI.conteneur}:3000 {
		flush_interval -1
	}
}
`;
}

const ENTETE_ESSAI = '# grimoire-essai';
// commun aux deux scripts : réglages de la production lus par deploy/lib.sh (jamais écrits), projet Compose de l'essai,
// Caddy en service prêt à servir l'essai (deploy/Caddyfile l'importe et le dossier est monté) ?
const debutScript = ({ racine, dossier, titre }) => `#!/bin/bash
${ENTETE_ESSAI} : ${titre} (écrit par scripts/serveur.mjs ; lancé en root par serveur-distant.sh essai-tache).
# Ne modifie rien de la production : deploy/.env et deploy/lib.sh sont seulement lus, son conteneur n'est ni arrêté ni
# reconstruit, sa base n'est jamais ouverte (copie depuis une sauvegarde). Seul geste vers elle : « caddy reload ».
set -euo pipefail
R=${shq(racine)}
E=${shq(dossier)}
# shellcheck source=/dev/null
. "$R/deploy/lib.sh"
detect_mode
[[ $MODE == docker ]] || die "L'environnement d'essai demande l'installation Docker (deploy/docker-compose.yml)."
take_lock essai
essai_compose() { docker compose --project-name ${ESSAI.projet} --project-directory "$E" -f "$E/docker-compose.yml" --env-file "$R/deploy/.env" "$@"; }
caddy_pret() { grep -q '/etc/caddy/essai.d/' "$R/deploy/Caddyfile" 2>/dev/null && compose exec -T caddy test -d /etc/caddy/essai.d >/dev/null 2>&1; }
# 2.13 : pendant la fenêtre de retour d'une mise à jour, Caddy sert le conteneur relais : le rechargement le garde
caddy_recharger() { compose exec -T caddy env "UPSTREAM_HOST=$(declare -F caddy_amont >/dev/null && caddy_amont || echo app)" caddy reload --config /etc/caddy/Caddyfile >/dev/null; }
`;

/** Script qui prépare l'essai sur le serveur (copie des données, image, conteneur, adresse). */
export function scriptEssai({ racine, archive, profondeur, adresse, version, nouvelle = false, pseudo = false, dossier = ESSAI.dossier }) {
  if (!CHEMIN_DISTANT.test(archive)) throw new Arret(`Chemin inattendu sur le serveur : ${archive}`);
  if (!Number.isInteger(profondeur) || profondeur < 0 || profondeur > 5) throw new Arret('Archive : profondeur de dossier inattendue.');
  if (!/^\d+\.\d+\.\d+[\w.+-]*$/.test(version)) throw new Arret(`Version inattendue : ${version}`);
  return `${debutScript({ racine, dossier, titre: `environnement d'essai du Grimoire ${version}` })}A=${shq(archive)}
ADRESSE=${shq(adresse)}
VERSION=${shq(version)}
PSEUDO=${pseudo ? 1 : 0}

# 1. données : une sauvegarde de la production (${nouvelle ? 'neuve' : 'la plus récente'}), jamais la base en service
B=$(env_get BACKUP_DIR /var/backups/grimoire)
${nouvelle ? `info "Sauvegarde neuve de la production (backup.sh --manual : la base est seulement lue)…"
"$R/deploy/backup.sh" --manual --no-offsite --quiet </dev/null || die "La sauvegarde a échoué : rien n'a été lancé."
` : ''}# (find échoue sur un dossier absent, hebdomadaire par exemple : sans « || true », pipefail arrêterait le script)
S=$({ find "$B/quotidienne" "$B/hebdomadaire" "$B/manuelle" -maxdepth 1 -name 'grimoire-*.tar.gz' -printf '%T@ %p\\n' 2>/dev/null || true; } | sort -n | tail -n 1 | cut -d' ' -f2-)
[[ -n $S ]] || die "Aucune sauvegarde dans $B : relance avec --nouvelle."
COPIE=$(date -u -r "$S" +%Y-%m-%dT%H:%M:%SZ)
ok "Données de l'essai : copie de $S ($COPIE)"
[[ -f $A ]] || die "Archive introuvable sur le serveur : $A"

# 2. essai précédent arrêté (le conteneur de la production n'est pas concerné : autre projet)
if [[ -f $E/docker-compose.yml ]]; then
  info "Arrêt de l'essai précédent…"
  essai_compose down --remove-orphans || true
fi
mkdir -p "$E" "$E/caddy"
chmod 755 "$E"

# 3. code de la version essayée
info "Déballage de $(basename "$A")…"
rm -rf -- "$E/code"
mkdir -p "$E/code"
tar --extract --gzip --file "$A" --directory "$E/code" --strip-components=${profondeur} --no-same-owner || die "Archive illisible."
[[ -f $E/code/deploy/Dockerfile && -f $E/code/server/lib/essai.js ]] || die "Cette version ne sait pas couper ses sorties (server/lib/essai.js absent) : rien n'a été lancé."
[[ $PSEUDO == 0 || -f $E/code/scripts/pseudonymiser.mjs ]] || die "Cette version ne sait pas pseudonymiser (scripts/pseudonymiser.mjs absent, 3.2) : rien n'a été lancé."

# 4. copie des données (base, fichiers, clé de chiffrement ; ni vapid.json ni .env : pas de push depuis l'essai)
info "Copie des données…"
rm -rf -- "$E/data"
W=$(mktemp -d /var/tmp/grimoire-essai.XXXXXX)
tar --extract --gzip --file "$S" --directory "$W" --no-same-owner || { rm -rf -- "$W"; die "Sauvegarde illisible : $S"; }
[[ -f $W/grimoire.db ]] || { rm -rf -- "$W"; die "La sauvegarde ne contient pas grimoire.db : $S"; }
mkdir -p "$E/data/backups"
mv -- "$W/grimoire.db" "$E/data/grimoire.db"
if [[ -d $W/uploads ]]; then mv -- "$W/uploads" "$E/data/uploads"; else mkdir -p "$E/data/uploads"; fi
# 3.2 (SV6) : copie pseudonymisée : ni le secret de la production (l'essai crée le sien), ni ce qu'il chiffre
if [[ -f $W/secret && $PSEUDO == 0 ]]; then mv -- "$W/secret" "$E/data/secret"; fi
rm -rf -- "$W"
chown -R "$(env_get APP_UID 1000):$(env_get APP_GID 1000)" "$E/data"
chmod 750 "$E/data"
chmod 600 "$E/data/grimoire.db"
if [[ -f $E/data/secret ]]; then chmod 600 "$E/data/secret"; fi

# 5. image de l'essai (la production continue de tourner pendant la construction)
info "Construction de l'image ${ESSAI.image} (3 à 5 min ; le vrai Grimoire reste en ligne)…"
docker build --pull --build-arg NODE_VERSION="$(env_get NODE_VERSION 24)" -f "$E/code/deploy/Dockerfile" -t ${ESSAI.image} "$E/code" ||
  die "La construction a échoué : l'essai n'a pas été démarré."

# 5 bis. (3.2, SV6) pseudonymisation de la copie, avant tout démarrage : noms, adresses, textes privés, secrets.
# Clé du HMAC (déterministe d'une fois sur l'autre, irréversible sans elle) : sur l'hôte, root seulement, jamais copiée.
if [[ $PSEUDO == 1 ]]; then
  K=\${GRIMOIRE_PSEUDO_CLE:-/var/lib/grimoire-pseudonymes/cle} # (réglable seulement pour les tests)
  install -d -m 700 "$(dirname "$K")"
  if [[ ! -s $K ]]; then (umask 077 && head -c 32 /dev/urandom | base64 >"$K"); fi
  info "Pseudonymisation de la copie (noms, adresses, textes privés, secrets)…"
  if ! res=$(docker run --rm --network none --user 0 --entrypoint node -v "$E/data:/data" -v "$K:/cle:ro" ${ESSAI.image} scripts/pseudonymiser.mjs --base /data/grimoire.db --cle /cle --fichiers /data/uploads); then
    rm -rf -- "$E/data"
    die "La pseudonymisation a échoué : la copie des données a été effacée, l'essai n'a pas été démarré."
  fi
  chown -R "$(env_get APP_UID 1000):$(env_get APP_GID 1000)" "$E/data"
  chmod 600 "$E/data/grimoire.db"
  ok "Copie pseudonymisée : $res"
  echo "@@ESSAI_PSEUDO $res"
fi

# 6. réglages et docker-compose.yml de l'essai
{
  echo "GRIMOIRE_ESSAI_COPIE=$COPIE"
  echo "GRIMOIRE_ESSAI_VERSION=$VERSION"
  echo "GRIMOIRE_ESSAI_ADRESSE=$ADRESSE"
  echo "GRIMOIRE_ESSAI_SAUVEGARDE=$(basename "$S")"
  echo "GRIMOIRE_ESSAI_DEPUIS=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "GRIMOIRE_ESSAI_PSEUDO=$PSEUDO"
} >"$E/essai.env"
chmod 644 "$E/essai.env"
cat >"$E/docker-compose.yml" <<'GRIMOIRE_ESSAI_FIN'
${composeEssai({ racine, adresse, dossier })}GRIMOIRE_ESSAI_FIN

# 7. démarrage et contrôle de santé
info "Démarrage de l'essai…"
essai_compose up -d --force-recreate || die "L'essai n'a pas démarré."
etat=''
for _ in $(seq 1 60); do
  etat=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' ${ESSAI.conteneur} 2>/dev/null || true)
  [[ $etat == healthy ]] && break
  sleep 3
done
if [[ $etat != healthy ]]; then
  essai_compose logs --tail 30 || true
  die "L'essai ne répond pas (état : \${etat:-absent}) : « node scripts/serveur.mjs essai --effacer » le retire."
fi
ok "Grimoire $VERSION en service dans l'essai (GRIMOIRE_ESSAI=1 : rien ne part)."

# 8. adresse publique par le Caddy en service (rechargé sans coupure), sinon tunnel SSH
cat >"$E/caddy/essai.caddy" <<'GRIMOIRE_ESSAI_FIN'
${caddyEssai({ adresse })}GRIMOIRE_ESSAI_FIN
if caddy_pret; then
  if caddy_recharger; then
    ok "Adresse de l'essai : https://$ADRESSE (certificat HTTPS demandé par Caddy si le DNS pointe ici)"
    echo "@@ESSAI_ADRESSE https://$ADRESSE"
  else
    warn "Caddy a refusé la configuration de l'essai (le vrai Grimoire garde la sienne) : passe par le tunnel SSH."
  fi
else
  warn "Le Caddy en service ne sert pas encore d'adresse d'essai (prévu par deploy/Caddyfile à partir de la 2.7) : passe par le tunnel SSH."
fi
echo "@@ESSAI_TUNNEL ${ESSAI.port}"
echo "@@ESSAI_COPIE $COPIE"
`;
}

/** Script qui efface l'essai (conteneur, image, copie des données, adresse) sans toucher à la production. */
export function scriptEffacerEssai({ racine, dossier = ESSAI.dossier }) {
  return `${debutScript({ racine, dossier, titre: 'effacement de l\'environnement d\'essai' })}
if [[ -f $E/docker-compose.yml ]]; then
  info "Arrêt de l'essai…"
  essai_compose down --remove-orphans || true
fi
docker rm -f ${ESSAI.conteneur} >/dev/null 2>&1 || true
docker image rm ${ESSAI.image} >/dev/null 2>&1 || true
if [[ -f $E/caddy/essai.caddy ]]; then
  rm -f -- "$E/caddy/essai.caddy"
  if caddy_pret; then caddy_recharger || warn "Caddy n'a pas pu être rechargé : l'adresse de l'essai répondra en erreur jusqu'au prochain rechargement."; fi
fi
rm -rf -- "$E/code" "$E/data" "$E/essai.env" "$E/docker-compose.yml"
# 3.2 (SV6) : plus d'essai, plus de rafraîchissement de nuit (deploy/essai-nuit.sh)
rm -rf -- "$E/data.ancien" "$E/nuit.etat"
rm -f -- /etc/cron.d/grimoire-essai-nuit
ok "Environnement d'essai effacé (copie des données comprise). Le vrai Grimoire n'a pas été touché."
`;
}

/**
 * Plan de l'essai : erreurs (rien n'est lancé), avertissements, étapes. etat = null : à blanc (serveur pas joint).
 * @param {{ config: any, etat: any, archive: any, adresse?: string, dns?: any, options?: { nouvelle?: boolean } }} o
 */
export function planEssai({ config, etat, archive, adresse, dns: d = null, options = {} }) {
  const erreurs = [];
  const avertissements = [];
  if (!archive.essai) {
    erreurs.push(`Grimoire ${archive.version} ne sait pas couper ses sorties (server/lib/essai.js absent : il faut la 2.7 ou plus). Un essai enverrait de vraies notifications aux joueurs : rien n’est lancé.`);
  }
  const caddy = etat ? etat.essai_caddy === '1' : null;
  if (etat) {
    if (etat.mode && etat.mode !== 'docker') erreurs.push('L’environnement d’essai demande l’installation Docker ; le serveur tourne sans Docker (grimoire.service).');
    if (etat.racine_ok !== '1') erreurs.push(`deploy/ introuvable dans ${config.racine} sur le serveur.`);
    if (etat.maj_en_cours === '1') erreurs.push('Une mise à jour est en cours sur le serveur : relance l’essai une fois finie.');
    if (etat.essai_en_cours === '1') erreurs.push('Un essai est déjà en préparation sur le serveur (node scripts/serveur.mjs essai --etat).');
    const libre = Number(etat.disque_libre);
    if (etat.disque_libre && Number.isFinite(libre) && libre < DISQUE_ESSAI) erreurs.push(`Moins de 3 Go libres sur le serveur (${formatOctets(libre)}) : pas assez pour une deuxième image et une copie des données.`);
    if (!options.nouvelle && !etat.derniere_sauvegarde) erreurs.push('Aucune sauvegarde sur le serveur : --nouvelle en fait une avant la copie.');
    if (!options.nouvelle && etat.derniere_sauvegarde_date && Date.parse(etat.derniere_sauvegarde_date) < Date.now() - 36 * 3_600_000) {
      avertissements.push(`La copie partira de la sauvegarde du ${etat.derniere_sauvegarde_date} : --nouvelle en fait une neuve d’abord.`);
    }
    const enService = etat.version_service || etat.version_code || '';
    if (enService && comparerVersions(archive.version, enService) < 0) avertissements.push(`L’archive (${archive.version}) est plus ancienne que la version en service (${enService}) : la copie des données vient d’une version plus récente.`);
    if (etat.essai === '1') avertissements.push(`L’essai en place (Grimoire ${etat.essai_version || '?'}) sera remplacé, avec sa copie des données.`);
    if (!caddy) avertissements.push(`Le Caddy en service ne sert pas encore d’adresse d’essai (deploy/Caddyfile de la 2.7 ou plus) : l’essai sera joignable par un tunnel SSH (127.0.0.1:${ESSAI.port}).`);
  }
  if (d && caddy !== false) {
    if (!d.essai?.length) avertissements.push(`${adresse} n’a pas d’enregistrement DNS : ajoute-le chez ton registraire (A/AAAA vers le serveur, ou CNAME vers ${config.domaine}) ; en attendant, tunnel SSH.`);
    else if (d.domaine?.length && !d.essai.some((ip) => d.domaine.includes(ip))) avertissements.push(`${adresse} pointe vers ${d.essai.join(', ')}, pas vers le serveur du Grimoire (${d.domaine.join(', ')}).`);
  }
  const etapes = [
    options.nouvelle
      ? 'Sauvegarde neuve de la production (backup.sh --manual : la base est seulement lue), copiée pour l’essai'
      : `Copie de la dernière sauvegarde du serveur${etat?.derniere_sauvegarde ? ` (${etat.derniere_sauvegarde})` : ''} pour l’essai`,
    `Envoi de ${archive.fichier} et du script de l’essai (empreintes SHA-256 vérifiées)`,
    `Construction de l’image ${ESSAI.image} (3 à 5 min, le vrai Grimoire reste en ligne)`,
    `Démarrage du conteneur ${ESSAI.conteneur} (projet ${ESSAI.projet}, GRIMOIRE_ESSAI=1 : rien ne part), contrôle de santé`,
    caddy === false
      ? `Accès par tunnel SSH vers 127.0.0.1:${ESSAI.port} sur le serveur`
      : `Adresse https://${adresse} servie par le Caddy en service (rechargé sans coupure)${caddy == null ? ', sinon tunnel SSH' : ''}`,
  ];
  return { erreurs, avertissements, etapes };
}

/** Commande du tunnel SSH vers l'essai (127.0.0.1:3100 du serveur → http://localhost:3100). */
export function commandeTunnel(config) {
  const cle = /\s/.test(config.cle) ? `"${config.cle}"` : config.cle;
  return `ssh -i ${cle} -p ${config.port} -N -L ${ESSAI.port}:127.0.0.1:${ESSAI.port} ${config.utilisateur}@${config.hote}`;
}

function lireFichierArchive(fichier, commande) {
  if (!fichier) throw new Arret(`Indique l’archive : node scripts/serveur.mjs ${commande} chemin/grimoire-vX.Y.Z.tar.gz`, 2);
  if (!fs.existsSync(fichier)) throw new Arret(`Archive introuvable : ${fichier}`, 2);
  const nom = path.basename(fichier);
  if (!ARCHIVE_SURE.test(nom)) throw new Arret(`Nom d’archive inattendu : ${nom} (lettres, chiffres, « . », « - », « _ », se terminant par .tar.gz).`, 2);
  const tampon = fs.readFileSync(fichier);
  return { ...lireArchive(tampon), fichier: nom, octets: tampon.length, sha256: sha256(tampon) };
}

async function resoudreDns(ctx, adresse) {
  const un = async (nom) => { try { return await ctx.resoudre(nom); } catch { return []; } };
  const [essai, domaine] = await Promise.all([un(adresse), un(ctx.config.domaine)]);
  return { essai, domaine };
}

/** Dépose un script de l'essai et le lance en tâche détachée (journal suivi en direct). */
async function lancerScriptEssai(ctx, texte) {
  const t = horodatage(ctx.maintenant());
  const tampon = Buffer.from(texte, 'utf8');
  const empreinte = sha256(tampon);
  const distant = await envoyerFichier(ctx, { nom: `essai-${t}.sh`, entree: tampon, sha256: empreinte, quoi: 'le script de l’essai' });
  return executerMiseAJour(ctx, 'essai-tache', distant, empreinte, t);
}

function echecTache(maj, quoi) {
  if (maj.fin == null) return maj.journal ? `La connexion s’est interrompue ; ${quoi} continue sur le serveur : « node scripts/serveur.mjs essai --etat » pour voir où il en est.` : `${quoi} n’a pas pu être lancé : ${erreurSsh(maj)}`;
  if (maj.fin === 'perdu') return `${quoi} s’est arrêté sans code de sortie (serveur redémarré ?).`;
  if (maj.fin !== '0') return `${quoi} a échoué (code ${maj.fin}) : voir son journal ci-dessus.`;
  return null;
}

/** État de l'essai sur le serveur (lecture seule). */
export async function etatEssai(ctx) {
  const r = await ctx.ssh.lancer(commandeDistante(ctx.config, 'essai-etat'), { entree: ctx.script() });
  const etat = lireEtat(r.stdout.replace('@@ESSAI_ETAT', '@@ETAT'));
  if (r.code !== 0 || !etat) throw new Arret(`Connexion au serveur impossible (${ctx.config.utilisateur}@${ctx.config.hote}) : ${erreurSsh(r)}`);
  const { log } = ctx;
  if (etat.present !== '1') {
    log.brut(etat.en_cours === '1' ? 'Environnement d’essai : en préparation.' : 'Aucun environnement d’essai sur le serveur.');
  } else {
    log.brut(`Environnement d’essai : Grimoire ${etat.version || '?'} (${etat.sante || 'arrêté'})${etat.en_cours === '1' ? ' ; préparation en cours' : ''}`);
    log.brut(`  Données : copie du ${etat.copie || '?'} (${etat.sauvegarde || '?'}) ; en place depuis le ${etat.depuis || '?'}`);
    log.brut(`  Adresse : ${etat.caddy === '1' && etat.adresse ? `https://${etat.adresse}` : 'pas d’adresse publique'} ; tunnel : ${commandeTunnel(ctx.config)} puis http://localhost:${ESSAI.port}`);
  }
  const journal = r.stdout.split(/\r?\n/).filter((l) => l.startsWith('@@LIGNE ')).map((l) => l.slice(8));
  if (journal.length) { log.brut(`  Fin du journal (${etat.journal || '?'}) :`); for (const l of journal) log.brut(`   │ ${l.replace(ANSI, '')}`); }
  return etat;
}

export async function effacerEssai(ctx, options = {}) {
  const { log, config } = ctx;
  const texte = scriptEffacerEssai({ racine: config.racine });
  if (options['dry-run']) {
    log.brut(`À blanc : script qui serait lancé en root sur ${config.utilisateur}@${config.hote} (rien n’est envoyé) :`);
    log.brut(texte);
    return { aBlanc: true, script: texte };
  }
  const etat = await etatServeur(ctx);
  if (etat.essai !== '1' && etat.essai_en_cours !== '1') log.warn('Aucun environnement d’essai en place : le nettoyage passe quand même (image, adresse, restes).');
  log.brut(`Effacement de l’environnement d’essai sur ${config.utilisateur}@${config.hote} : conteneur ${ESSAI.conteneur}, image ${ESSAI.image}, ${ESSAI.dossier} (copie des données), adresse de l’essai. Le vrai Grimoire n’est pas touché.`);
  if (!options.oui && !(await ctx.confirmer('Tape OUI pour effacer l’essai : '))) throw new Arret('Annulé : rien n’a été modifié.', 3);
  const maj = await lancerScriptEssai(ctx, texte);
  const echec = echecTache(maj, 'L’effacement');
  if (echec) throw new Arret(echec);
  log.ok('Environnement d’essai effacé.');
  return maj;
}

export async function essai(ctx, fichier, options = {}) {
  const { log, config } = ctx;
  const archive = lireFichierArchive(fichier, 'essai');
  const adresse = adresseEssai(config, options.adresse);
  log.ok(`Archive ${archive.fichier} : Grimoire ${archive.version} (${formatOctets(archive.octets)}, ${archive.fichiers} fichiers).`);
  const aBlanc = Boolean(options['dry-run']);
  const etat = aBlanc ? null : await etatServeur(ctx);
  if (etat) log.ok(`Serveur joint : ${etat.hote || config.hote}, Grimoire ${etat.version_service || etat.version_code || '?'} (${etat.sante || '?'}).`);
  const d = aBlanc ? null : await resoudreDns(ctx, adresse);
  const plan = planEssai({ config, etat, archive, adresse, dns: d, options });
  const fabriquer = (chemin) => scriptEssai({ racine: config.racine, archive: chemin, profondeur: archive.racine ? archive.racine.split('/').length : 0, adresse, version: archive.version, nouvelle: !!options.nouvelle, pseudo: !!options.pseudonymiser });
  const texte = fabriquer(`${config.utilisateur === 'root' ? '/root' : `/home/${config.utilisateur}`}/grimoire-maj/${archive.fichier}`);

  log.brut('');
  log.brut(`Environnement d’essai prévu sur ${config.utilisateur}@${config.hote} : Grimoire ${archive.version} sur une copie des données`);
  plan.etapes.forEach((e, i) => log.brut(`  ${i + 1}. ${e}`));
  log.brut('  Ni la base, ni le conteneur, ni deploy/.env du vrai Grimoire ne sont modifiés ; pas d’instantané OVH.');
  log.brut('');
  for (const a of plan.avertissements) log.warn(a);
  if (plan.erreurs.length) {
    for (const e of plan.erreurs) log.warn(e);
    throw new Arret('Essai impossible en l’état : rien n’a été modifié.');
  }
  if (aBlanc) {
    log.brut(`À blanc : script qui serait lancé en root sur le serveur (chemin de l’archive à titre d’exemple ; état du serveur, DNS et Caddy vérifiés au vrai lancement) :`);
    log.brut(texte);
    log.ok('À blanc terminé : rien n’a été envoyé ni modifié.');
    return { aBlanc: true, plan, archive, script: texte };
  }
  if (!options.oui && !(await ctx.confirmer('Tape OUI pour préparer l’essai : '))) throw new Arret('Annulé : rien n’a été modifié.', 3);
  const distant = await envoyerArchive(ctx, fichier, archive);
  log.info('Préparation de l’essai sur le serveur…');
  const maj = await lancerScriptEssai(ctx, fabriquer(distant));
  const echec = echecTache(maj, 'L’essai');
  log.brut('');
  log.brut('Bilan');
  if (!echec) {
    log.brut(`  Grimoire ${archive.version} en essai, données copiées le ${maj.reperes.ESSAI_COPIE || '?'} ; rien ne part (notifications, Slack, courriels).`);
    if (maj.reperes.ESSAI_ADRESSE) log.brut(`  Adresse : ${maj.reperes.ESSAI_ADRESSE}`);
    log.brut(`  ${maj.reperes.ESSAI_ADRESSE ? 'Sinon, tunnel' : 'Tunnel'} SSH : ${commandeTunnel(config)}  puis http://localhost:${ESSAI.port}`);
    log.brut('  Une fois l’essai fini : node scripts/serveur.mjs essai --effacer');
  }
  if (echec) throw new Arret(echec);
  log.ok('Environnement d’essai prêt.');
  return { archive, plan, adresse: maj.reperes.ESSAI_ADRESSE || null, tunnel: commandeTunnel(config), journal: maj.journal };
}

// ---------------------------------------------------------------- 3.2 : commandes de l'hôte (--verifier, puis --appliquer / --retirer)
/** Action d'hôte : --verifier (lecture seule) par défaut ; --appliquer et --retirer seulement après OUI (ou --oui). */
export function actionHote(o) {
  const n = ['verifier', 'appliquer', 'retirer'].filter((k) => o[k]);
  if (n.length > 1) throw new Arret('--verifier, --appliquer ou --retirer : un seul à la fois.', 2);
  return n[0] || 'verifier';
}

/** Lance une commande d'hôte (deploy/continu.sh, deploy/durcir.sh) par serveur-distant.sh et affiche sa sortie. */
async function commandeHote(ctx, mode, action, extra, { question, oui }) {
  const { log, config } = ctx;
  if (action !== 'verifier') {
    log.brut(question);
    if (!oui && !(await ctx.confirmer(`Tape OUI pour lancer « ${mode} --${action} » sur ${config.utilisateur}@${config.hote} : `))) throw new Arret('Annulé : rien n’a été modifié.', 3);
  }
  const lignes = [];
  const r = await ctx.ssh.lancer(commandeDistante(config, mode, `--${action}`, ...(extra ? [extra] : [])), {
    entree: ctx.script(),
    surLigne: (l) => { const x = l.replace(ANSI, ''); lignes.push(x); if (!x.startsWith('@@') && !/^[a-z_]+=/.test(x)) log.brut(`   │ ${x}`); },
  });
  if (r.code !== 0) throw new Arret(`« ${mode} --${action} » a échoué sur le serveur : ${erreurSsh(r)}`);
  return { lignes, etat: lireEtat(lignes.join('\n').replace(/@@(CONTINU|DURCIR)\b/, '@@ETAT')) };
}

/** Sauvegarde continue (SV2) : état, allumer, éteindre (deploy/continu.sh sur le serveur). */
export async function continu(ctx, o = {}) {
  const action = actionHote(o);
  const q = action === 'appliquer'
    ? 'Allumer la sauvegarde continue : première copie de la base, puis un relevé du journal par minute (tâche /etc/cron.d/grimoire-continu). Le site n’est pas interrompu.'
    : `Éteindre la sauvegarde continue (tâche retirée)${o.effacer ? ' ET effacer le journal déjà fait' : ' ; le journal déjà fait est gardé'}.`;
  return commandeHote(ctx, 'continu', action, action === 'retirer' && o.effacer ? '--effacer' : null, { question: q, oui: o.oui });
}

/**
 * Dépendances analysées (SV4) : npm audit du verrou de CE dépôt (la version qu'on déploie), sur cet ordinateur ; rend
 * { ok, vulnerabilites: { critical, high, moderate, low }, erreur }. Hors ligne : erreur, sans bloquer.
 */
export async function auditDependances(racine = path.resolve(ICI, '..')) {
  return new Promise((resolve) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    let p;
    try { p = spawn(npm, ['audit', '--omit=dev', '--json', '--package-lock-only'], { cwd: racine, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: process.platform === 'win32' }); } catch (e) { resolve({ ok: false, erreur: e.message }); return; }
    const out = [];
    p.stdout.on('data', (b) => out.push(b));
    p.on('error', (e) => resolve({ ok: false, erreur: e.message }));
    p.on('close', () => {
      try {
        const j = JSON.parse(Buffer.concat(out).toString('utf8'));
        if (j.error) { resolve({ ok: false, erreur: j.error.summary || j.error.code || 'npm audit' }); return; }
        const v = j.metadata?.vulnerabilities || {};
        resolve({ ok: true, vulnerabilites: { critical: v.critical || 0, high: v.high || 0, moderate: v.moderate || 0, low: v.low || 0 } });
      } catch { resolve({ ok: false, erreur: 'réponse de npm audit illisible (hors ligne ?)' }); }
    });
  });
}

/** Durcissement de l'hôte (SV4) : rapport (lecture seule) ; --appliquer / --retirer après OUI. */
export async function durcir(ctx, o = {}) {
  const action = actionHote(o);
  const q = action === 'appliquer'
    ? `Durcir le serveur : mises à jour de sécurité automatiques, fail2ban pour SSH, pare-feu (ports SSH, 80 et 443 ; SSH autorisé AVANT l’activation)${o['image-hebdo'] ? ', reconstruction de l’image chaque dimanche à 5 h 30 (retour automatique si la santé échoue)' : ''}. La configuration de SSH n’est jamais modifiée ; tout se défait par durcir --retirer.`
    : 'Défaire exactement ce que durcir --appliquer a fait (règles du pare-feu ajoutées, fichiers créés ; pare-feu remis dans son état d’avant).';
  const r = await commandeHote(ctx, 'durcir', action, action === 'appliquer' && o['image-hebdo'] ? '--image-hebdo' : null, { question: q, oui: o.oui });
  if (action === 'verifier') {
    const a = await (ctx.audit || auditDependances)();
    if (!a.ok) ctx.log.warn(`Dépendances : analyse impossible (${a.erreur}) ; relance avec le réseau.`);
    else {
      const v = a.vulnerabilites;
      const n = v.critical + v.high;
      (n ? ctx.log.warn : ctx.log.ok)(`Dépendances de cette version (npm audit, production) : ${v.critical} critique(s), ${v.high} élevée(s), ${v.moderate} moyenne(s), ${v.low} faible(s).`);
    }
    r.audit = a;
  }
  return r;
}

/** Dépose une archive de version sur le serveur, là où Réglages → Administration → Mise à jour la voit (3.2, AD2). */
export async function deposer(ctx, fichier) {
  const archive = lireFichierArchive(fichier, 'deposer');
  ctx.log.ok(`Archive ${archive.fichier} : Grimoire ${archive.version}.`);
  const distant = await envoyerArchive(ctx, fichier, archive);
  const r = await ctx.ssh.lancer(commandeDistante(ctx.config, 'deposer', distant), { entree: ctx.script() });
  const m = /@@DEPOSEE (\S+)/.exec(r.stdout);
  if (r.code !== 0 || !m) throw new Arret(`Dépôt impossible : ${erreurSsh(r)}`);
  ctx.log.ok(`Déposée : ${m[1]}. Réglages → Administration → Mise à jour montre ses notes et la commande à lancer.`);
  return { archive, chemin: m[1] };
}

/** Crée la clé de chiffrement des copies sur cet ordinateur (jamais affichée, jamais envoyée). */
export function creerCle(ctx, fichier) {
  const f = path.resolve(developperChemin(fichier));
  if (fs.existsSync(f)) {
    let e = '?';
    try { e = empreinteTexte(chargerCle(f)); } catch { /* illisible */ }
    throw new Arret(`Une clé existe déjà : ${f} (empreinte ${e}). Elle n’est jamais remplacée : sans elle, les copies déjà chiffrées seraient perdues.`, 2);
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const cle = nouvelleCle();
  fs.writeFileSync(f, `${cle}\n`, { mode: 0o600, flag: 'wx' });
  const empreinte = empreinteTexte(chargerCle(f));
  ctx.log.ok(`Clé créée : ${f} (empreinte ${empreinte}).`);
  ctx.log.brut(`  Ajoute « "chiffrement": "${fichier}" » à ta configuration (${CONFIG_DEFAUT}) : les copies suivantes arriveront chiffrées.`);
  ctx.log.brut('  Garde une copie de ce fichier ailleurs (gestionnaire de mots de passe, clé USB) : sans lui, les copies chiffrées sont illisibles.');
  return { fichier: f, empreinte };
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
        pseudonymiser: { type: 'boolean' },
        tester: { type: 'boolean' },
        installer: { type: 'boolean' },
        desinstaller: { type: 'boolean' },
        heure: { type: 'string' },
        visible: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        etat: { type: 'boolean' },
        effacer: { type: 'boolean' },
        adresse: { type: 'string' },
        verifier: { type: 'boolean' },
        appliquer: { type: 'boolean' },
        retirer: { type: 'boolean' },
        'image-hebdo': { type: 'boolean' },
        creer: { type: 'boolean' },
        fichier: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    throw new Arret(`${e.message}\n\n${aide()}`, 2);
  }
  const { values: o, positionals } = parsed;
  const [commande, ...reste] = positionals;
  if (o.help || !commande) { console.log(aide()); return o.help ? 0 : 2; }
  if (!['etat', 'deployer', 'sauvegarde', 'suivre', 'copie', 'essai', 'retour', 'continu', 'cle', 'durcir', 'deposer'].includes(commande)) throw new Arret(`Commande inconnue : ${commande}\n\n${aide()}`, 2);
  const fichierConfig = o.config ? path.resolve(o.config) : CONFIG_DEFAUT;
  if (commande === 'cle') {
    // la clé se crée sans configuration ni serveur (aucune connexion)
    if (!o.creer) throw new Arret('cle --creer [--fichier chemin] : crée la clé de chiffrement des copies.', 2);
    const conf = fs.existsSync(fichierConfig) ? lireConfig(fs.readFileSync(fichierConfig, 'utf8'), fichierConfig) : null;
    creerCle({ log: journalConsole() }, o.fichier || conf?.chiffrement || '~/.grimoire-cle-sauvegardes');
    return 0;
  }
  if (!fs.existsSync(fichierConfig)) throw new Arret(`Configuration introuvable : ${fichierConfig} (modèle : docs/GUIDE_DEPLOIEMENT.md § 10.6).`, 2);
  const config = lireConfig(fs.readFileSync(fichierConfig, 'utf8'), fichierConfig);
  if (commande === 'copie' && (o.installer || o.desinstaller)) {
    await installerTache(creerContexte(config, surcharges), { heure: o.heure || '12:30', visible: !!o.visible, fichierConfig: o.config ? fichierConfig : null, desinstaller: !!o.desinstaller });
    return 0;
  }
  if (commande === 'essai' && o.etat && o.effacer) throw new Arret('--etat ou --effacer, pas les deux.', 2);
  // essai à blanc : rien n'est envoyé, le serveur n'est pas joint (pas besoin de la clé SSH)
  const aBlanc = commande === 'essai' && o['dry-run'];
  if (!aBlanc && !fs.existsSync(config.cle)) throw new Arret(`Clé SSH introuvable : ${config.cle}`, 2);
  const ctx = creerContexte(config, surcharges);
  if (commande === 'essai') {
    if (o.etat) await etatEssai(ctx);
    else if (o.effacer) await effacerEssai(ctx, o);
    else await essai(ctx, reste[0] && path.resolve(reste[0]), o);
  } else if (commande === 'etat') await afficherEtat(ctx);
  else if (commande === 'deployer') await deployer(ctx, reste[0] && path.resolve(reste[0]), o);
  else if (commande === 'sauvegarde') await copierSauvegarde(ctx, o.nouvelle ? 'nouvelle' : 'derniere');
  else if (commande === 'copie') await copieQuotidienne(ctx, { tester: !!o.tester });
  else if (commande === 'retour') await retour(ctx, o);
  else if (commande === 'continu') await continu(ctx, o);
  else if (commande === 'durcir') await durcir(ctx, o);
  else if (commande === 'deposer') await deposer(ctx, reste[0] && path.resolve(reste[0]));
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
