#!/usr/bin/env node
// Préproduction pseudonymisée (3.2, SV6) : transforme une COPIE de la base de production pour l'environnement d'essai,
// en remplaçant les noms, les adresses, les textes privés et les secrets. Sans dépendance (node:crypto), à part
// better-sqlite3.
//
//   - déterministe : avec la même clé, une même base donne le même résultat (mêmes pseudonymes d'une nuit à l'autre) ;
//   - irréversible : les pseudonymes et les textes de remplacement viennent d'un HMAC-SHA256 avec une clé gardée hors
//     de la copie (jamais écrite dans la base) ; aucune table de correspondance n'est gardée ; un texte privé remplacé ne
//     garde que sa forme (longueur des mots, ponctuation, mise en forme Markdown) ;
//   - complet : comptes (identifiant, nom affiché, adresse, mot de passe), noms des joueurs partout où ils apparaissent
//     (textes, JSON, journaux), textes privés (notes privées et leurs versions, messages chuchotés, limites et retours de
//     sécurité, mots des cadeaux et des demandes de jet), sessions, jetons, clés, codes, abonnements push, journaux
//     d'erreurs et d'administration ; fichiers privés envoyés (images, PDF d'une note privée) retirés de la copie ;
//     index de recherche reconstruits ; fichier réécrit (VACUUM) sans pages libres.
//
// Utilisation (lancé par l'environnement d'essai sur sa copie, jamais sur la base en service) :
//   node scripts/pseudonymiser.mjs --base grimoire.db --cle FICHIER [--creer-cle] [--fichiers DOSSIER]
//        --cle        fichier de la clé (32 octets, base64) ; --creer-cle la crée (600) si elle manque
//        --fichiers   dossier des fichiers envoyés de la copie (uploads) : les fichiers privés y sont effacés
//   Sortie : une ligne JSON { ok, comptes, administrateurs: [identifiants pseudonymes], textesPrives, fichiersPrives, ... }
//   Personne ne peut plus se connecter avec son mot de passe : un lien de réinitialisation se crée dans l'essai pour un
//   identifiant pseudonyme (scripts/admin.mjs reset-link).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

/** Tables vidées : secrets, jetons, sessions, journaux qui peuvent citer des adresses ou des textes. */
export const TABLES_VIDEES = [
  'auth_sessions', 'api_tokens', 'display_tokens', 'email_verifications', 'invites', 'oauth_clients', 'oauth_codes',
  'oauth_tokens', 'password_resets', 'push_subscriptions', 'secrets', 'user_backup_codes', 'user_passkeys', 'user_totp',
  'idempotency', 'error_log', 'admin_audit', 'notifications', 'coedit_docs', 'durable_state', 'app_feedback',
];
/** Mot de passe inutilisable (verifyPassword le refuse toujours). */
export const MOT_DE_PASSE_INUTILISABLE = '!pseudonymise';
const PRENOMS = [
  'Alaric', 'Brune', 'Cassien', 'Dalia', 'Edmé', 'Faustine', 'Gaspard', 'Hermine', 'Isaure', 'Jodoc', 'Kenelm', 'Léonce',
  'Maëlys', 'Nestor', 'Ombeline', 'Prosper', 'Quirin', 'Roseline', 'Sixtine', 'Tancrède', 'Ursule', 'Valère', 'Wilfrid',
  'Yolande', 'Zéphyr', 'Aubin', 'Bertille', 'Clovis', 'Diane', 'Eudes', 'Flore', 'Gontran',
];
const CONSONNES = 'bcdfglmnprstv';
const VOYELLES = 'aeiou';

/** Clé du HMAC : 32 octets en base64 (fichier). */
export function lireCle(fichier) {
  let texte;
  try { texte = fs.readFileSync(fichier, 'utf8'); } catch { throw new Error(`Clé de pseudonymisation introuvable : ${fichier} (--creer-cle la crée).`); }
  const cle = Buffer.from(texte.trim(), 'base64');
  if (cle.length !== 32) throw new Error(`Clé de pseudonymisation illisible : ${fichier} (32 octets en base64 attendus).`);
  return cle;
}
export function creerCle(fichier) {
  fs.mkdirSync(path.dirname(path.resolve(fichier)), { recursive: true });
  fs.writeFileSync(fichier, `${crypto.randomBytes(32).toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
}

/** Flux pseudo-aléatoire déterministe : HMAC(clé, graine || compteur). */
function flux(cle, graine) {
  let bloc = Buffer.alloc(0), i = 0, n = 0;
  return () => {
    if (i >= bloc.length) { bloc = crypto.createHmac('sha256', cle).update(`${graine}\u0000${n++}`).digest(); i = 0; }
    return bloc[i++];
  };
}
const hex = (cle, graine, n) => crypto.createHmac('sha256', cle).update(graine).digest('hex').slice(0, n);

/** Mot factice de la même longueur, casse du premier caractère gardée. */
function motFactice(o, mot) {
  const lettres = [...mot];
  let s = '';
  for (let k = 0; k < lettres.length; k++) s += k % 2 ? VOYELLES[o() % VOYELLES.length] : CONSONNES[o() % CONSONNES.length];
  return lettres[0] !== lettres[0].toLowerCase() ? s[0].toUpperCase() + s.slice(1) : s;
}

/**
 * Texte de remplacement : chaque mot devient un mot factice de même longueur, chaque chiffre un chiffre factice ;
 * espaces, ponctuation et Markdown gardés. Dépend seulement de la clé, de la graine et de la forme du texte.
 */
export function texteFactice(cle, graine, texte) {
  if (typeof texte !== 'string' || !texte) return texte;
  const o = flux(cle, `texte\u0000${graine}`);
  return texte.replace(/\p{L}+|\p{N}/gu, (m) => (/\p{N}/u.test(m) ? String(o() % 10) : motFactice(o, m)));
}

/** JSON : toutes les chaînes remplacées (clés et autres valeurs gardées) ; texte non JSON : texteFactice. */
export function jsonFactice(cle, graine, texte) {
  if (typeof texte !== 'string' || !texte) return texte;
  let v;
  try { v = JSON.parse(texte); } catch { return texteFactice(cle, graine, texte); }
  let n = 0;
  const marcher = (x) => {
    if (typeof x === 'string') return texteFactice(cle, `${graine}\u0000${n++}`, x);
    if (Array.isArray(x)) return x.map(marcher);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, marcher(y)]));
    return x;
  };
  return JSON.stringify(marcher(v));
}

/** Pseudonymes d'un compte, d'après son identifiant interne (stable) et la clé. */
export function pseudonymes(cle, userId) {
  const h = hex(cle, `compte\u0000${userId}`, 12);
  const prenom = PRENOMS[parseInt(h.slice(0, 4), 16) % PRENOMS.length];
  const username = `joueur-${h.slice(4, 12)}`;
  return { username, display_name: `${prenom} ${h.slice(0, 3).toUpperCase()}`, prenom, email: `${username}@essai.invalid` };
}

const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Remplaceur des noms d'origine (identifiant, nom affiché et ses mots, adresse et sa partie locale) → pseudonymes. */
export function remplaceurNoms(correspondances) {
  const table = new Map();
  for (const [origine, pseudo] of correspondances) {
    const k = String(origine ?? '').normalize('NFC').toLowerCase();
    if (k.length >= 3 && !table.has(k)) table.set(k, pseudo);
  }
  if (!table.size) return { contient: () => false, remplacer: (t) => t };
  const motifs = [...table.keys()].sort((a, b) => b.length - a.length).map(echapper);
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${motifs.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  return {
    contient: (t) => typeof t === 'string' && (re.lastIndex = 0, re.test(t.normalize('NFC'))),
    remplacer: (t) => (typeof t === 'string' ? t.normalize('NFC').replace(re, (m) => table.get(m.toLowerCase()) ?? m) : t),
  };
}

const existe = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const colonnes = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all();
const ignoree = (t) => t.startsWith('sqlite_') || t === '_migrations' || /(^|_)fts($|_)/.test(t);

/**
 * Pseudonymise la base (fichier, sur place). Rend le bilan.
 * @param {string} fichier base SQLite (une copie, jamais la base en service)
 * @param {Buffer} cle clé du HMAC (32 octets)
 * @param {{ fichiers?: string }} [options] fichiers : dossier des fichiers envoyés de la copie (les fichiers privés y
 *   sont effacés : image ou PDF d'une note privée, fichier gardé pour soi)
 */
export function pseudonymiser(fichier, cle, { fichiers } = {}) {
  const db = new Database(fichier);
  const bilan = { ok: false, comptes: 0, administrateurs: [], textesPrives: 0, fichiersPrives: 0, tablesVidees: 0, colonnesRevues: 0, valeursNoms: 0 };
  /** fichiers privés à effacer de la copie une fois la base écrite */
  const aEffacer = [];
  try {
    db.pragma('journal_mode = DELETE');
    db.pragma('secure_delete = ON');
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      // 1. secrets, jetons, sessions, journaux : vidés
      for (const t of TABLES_VIDEES) if (existe(db, t)) { db.prepare(`DELETE FROM "${t}"`).run(); bilan.tablesVidees++; }
      if (existe(db, 'tasks')) db.prepare('DELETE FROM tasks WHERE every_sec IS NULL').run(); // courriels en attente…

      // 2. comptes
      const users = existe(db, 'users') ? db.prepare('SELECT id, username, display_name, email, is_admin FROM users').all() : [];
      const corr = [];
      const maj = db.prepare('UPDATE users SET username = ?, display_name = ?, email = CASE WHEN email IS NULL THEN NULL ELSE ? END, pass_hash = ? WHERE id = ?');
      for (const u of users) {
        const p = pseudonymes(cle, u.id);
        corr.push([u.username, p.username], [u.display_name, p.display_name]);
        for (const mot of String(u.display_name ?? '').split(/[\s'’.,()-]+/u)) corr.push([mot, p.prenom]);
        if (u.email) { corr.push([u.email, p.email]); corr.push([String(u.email).split('@')[0], p.username]); }
        maj.run(p.username, p.display_name, p.email, MOT_DE_PASSE_INUTILISABLE, u.id);
        if (u.is_admin) bilan.administrateurs.push(p.username);
        bilan.comptes++;
      }
      // les identifiants pseudonymes eux-mêmes ne doivent pas être repris
      const noms = remplaceurNoms(corr.filter(([o]) => !/^joueur-[0-9a-f]{8}$/.test(String(o))));

      // 3. textes privés : remplacés par un texte factice de même forme
      // (lignes repérées par leur clé primaire : certaines tables sont WITHOUT ROWID)
      const prive = (table, where, cols, json = []) => {
        if (!existe(db, table)) return;
        const pk = colonnes(db, table).filter((c) => c.pk > 0).sort((x, y) => x.pk - y.pk).map((c) => c.name);
        const cles = pk.length ? pk : ['rowid'];
        const lignes = db.prepare(`SELECT ${cles.map((k, i) => `t."${k}" AS k${i}`).join(', ')}, ${cols.map((c) => `t."${c}"`).join(', ')} FROM "${table}" t ${where}`).all();
        const up = db.prepare(`UPDATE "${table}" SET ${cols.map((c) => `"${c}" = ?`).join(', ')} WHERE ${cles.map((k) => `"${k}" = ?`).join(' AND ')}`);
        for (const l of lignes) {
          const ks = cles.map((_, i) => l[`k${i}`]);
          const graine = `${table}\u0000${ks.join('\u0000')}`;
          up.run(...cols.map((c) => (json.includes(c) ? jsonFactice : texteFactice)(cle, `${graine}\u0000${c}`, l[c])), ...ks);
          bilan.textesPrives++;
        }
      };
      prive('entries', "WHERE t.visibility = 'private'", ['title', 'body', 'data'], ['data']);
      prive('entry_revisions', "LEFT JOIN entries e ON e.id = t.entry_id WHERE e.visibility = 'private' OR t.visibility = 'private'", ['title', 'body', 'data'], ['data']);
      prive('comments', "LEFT JOIN entries e ON e.id = t.entry_id WHERE e.visibility = 'private' OR t.vis IS NOT NULL", ['body']);
      prive('whisper_messages', '', ['body']);
      prive('safety_limits', '', ['lines', 'veils'], ['lines', 'veils']);
      prive('safety_feedback', 'WHERE t.note IS NOT NULL', ['note']);
      prive('gifts', 'WHERE t.note IS NOT NULL', ['note']);
      prive('roll_requests', 'WHERE t.note IS NOT NULL', ['note']);
      // fichiers privés (gardés pour soi : image d'une note privée, document personnel) : nom remplacé, contenu retiré de
      // la copie (le Grimoire répond 404 pour un fichier absent). Un fichier « privé » encore cité par ce qui reste
      // partagé après l'étape 3 (image des joueurs d'une carte sous brouillard, portrait d'une fiche…) n'est pas un
      // texte privé : il reste, comme les fichiers partagés (volumes réels).
      if (existe(db, 'assets')) {
        const privees = new Set(db.prepare("SELECT id FROM assets WHERE visibility = 'private'").all().map((a) => String(a.id)));
        const citees = new Set();
        if (privees.size) {
          db.function('gdg_cite', { deterministic: true }, (v) => {
            if (typeof v === 'string' && v.length >= 8) for (const id of privees) if (!citees.has(id) && v.includes(id)) citees.add(id);
            return 0;
          });
          for (const { name: t } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'").all()) {
            if (ignoree(t) || t === 'assets' || TABLES_VIDEES.includes(t)) continue;
            for (const c of colonnes(db, t)) {
              if (/TEXT|^$/i.test(c.type)) db.prepare(`SELECT COUNT(gdg_cite("${c.name}")) FROM "${t}"`).get();
            }
          }
        }
        const retires = [...privees].filter((id) => !citees.has(id));
        aEffacer.push(...retires);
        bilan.fichiersPrives = retires.length;
        if (retires.length) {
          db.exec('CREATE TEMP TABLE gdg_retires (id TEXT PRIMARY KEY)');
          const ins = db.prepare('INSERT INTO gdg_retires (id) VALUES (?)');
          for (const id of retires) ins.run(id);
          prive('assets', 'WHERE t.name IS NOT NULL AND t.id IN (SELECT id FROM gdg_retires)', ['name']);
          db.exec('DROP TABLE gdg_retires');
        }
      }

      // 4. noms des joueurs partout ailleurs (textes partagés, JSON, journaux, noms recopiés)
      db.function('gdg_contient_nom', { deterministic: true }, (v) => (noms.contient(v) ? 1 : 0));
      db.function('gdg_sans_nom', { deterministic: true }, (v) => noms.remplacer(v));
      // (tables virtuelles exclues : index de recherche et vocabulaire, reconstruits à l'étape 5)
      for (const { name: t } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'").all()) {
        if (ignoree(t)) continue;
        for (const c of colonnes(db, t)) {
          if (!/TEXT|^$/i.test(c.type)) continue;
          bilan.colonnesRevues++;
          // (PRAGMA table_info ne liste pas les colonnes générées : elles suivent leur source)
          bilan.valeursNoms += db.prepare(`UPDATE "${t}" SET "${c.name}" = gdg_sans_nom("${c.name}") WHERE typeof("${c.name}") = 'text' AND gdg_contient_nom("${c.name}")`).run().changes;
        }
      }
    })();

    // 4 bis. contenu des fichiers privés retiré de la copie (et leur image floue de remplacement)
    if (fichiers) {
      for (const id of aEffacer) {
        if (!/^[\w-]+$/.test(id)) continue; // (identifiants internes : jamais de chemin)
        for (const f of [id, `${id}.flou`]) fs.rmSync(path.join(fichiers, f), { force: true });
      }
    }
    // 5. index de recherche reconstruits et compactés (aucun mot d'origine ne reste dans leurs segments)
    if (existe(db, 'entries_fts')) { db.exec("INSERT INTO entries_fts(entries_fts) VALUES('rebuild')"); db.exec("INSERT INTO entries_fts(entries_fts) VALUES('optimize')"); }
    if (existe(db, 'search_fts')) {
      db.exec("INSERT INTO search_fts(search_fts) VALUES('optimize')");
    }
    // 6. fichier réécrit : plus aucune page libre qui garderait d'anciennes valeurs
    db.exec('VACUUM');
    const ic = db.pragma('integrity_check', { simple: true });
    if (ic !== 'ok') throw new Error(`Base pseudonymisée abîmée : ${ic}`);
    bilan.ok = true;
    return bilan;
  } finally { db.close(); }
}

export function main(argv = process.argv.slice(2), sortie = console) {
  let v;
  try {
    v = parseArgs({ args: argv, options: { base: { type: 'string' }, cle: { type: 'string' }, 'creer-cle': { type: 'boolean' }, fichiers: { type: 'string' } } }).values;
  } catch (e) { sortie.error(e.message); return 2; }
  if (!v.base || !v.cle) { sortie.error('Utilisation : node scripts/pseudonymiser.mjs --base grimoire.db --cle FICHIER [--creer-cle] [--fichiers DOSSIER]'); return 2; }
  try {
    if (!fs.existsSync(v.base)) throw new Error(`Base introuvable : ${v.base}`);
    if (v['creer-cle'] && !fs.existsSync(v.cle)) creerCle(v.cle);
    const bilan = pseudonymiser(v.base, lireCle(v.cle), { fichiers: v.fichiers });
    sortie.log(JSON.stringify(bilan));
    return 0;
  } catch (e) {
    sortie.log(JSON.stringify({ ok: false, erreur: e.message }));
    return 1;
  }
}

const estPrincipal = () => {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href; } catch { return false; }
};
if (estPrincipal()) process.exitCode = main();
