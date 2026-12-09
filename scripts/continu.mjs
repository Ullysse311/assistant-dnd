#!/usr/bin/env node
// Sauvegarde continue de la base (3.2, SV2) : le journal de SQLite (WAL) est relevé chaque minute et ses transactions
// validées sont rangées hors des données, pour revenir à la minute près. Sans dépendance (node:fs, node:zlib), à part
// better-sqlite3 pour la copie de départ et la vérification.
//
// Principe : une « chaîne » = une copie cohérente de la base (base.db.gz, faite par l'API de sauvegarde de SQLite) puis
// des segments (seg-AAAAMMJJ-HHMMSS.gdgw, heure UTC du relevé), chacun portant les pages des transactions validées
// depuis le relevé précédent, lues dans grimoire.db-wal (en-têtes et sommes de contrôle de SQLite vérifiés, jamais au-delà
// de la dernière trame de validation). Quand le journal recommence (point de contrôle de SQLite : nouveaux « sels ») ou
// est vidé, les trames non relevées sont déjà dans la base : une nouvelle chaîne commence (nouvelle copie). Rejouer une
// chaîne jusqu'à une date redonne la base telle qu'elle était au relevé de cette minute.
//
// Utilisation (lancé par deploy/continu.sh, sous le compte de l'application, avec sa configuration) :
//   node scripts/continu.mjs base                      copie cohérente de départ dans DATA_DIR/backups ; une ligne JSON
//   node scripts/continu.mjs trames --etat '<json>'    segment des transactions validées depuis l'état donné, sur la sortie
//                                                       standard (code 3 : rupture, il faut une nouvelle chaîne)
//   node scripts/continu.mjs restaurer --dossier D --a DATE --vers F [--cle FICHIER]
//                                                       reconstruit la base à cette date (D : dossier des chaînes ou une
//                                                       chaîne ; --cle : copies chiffrées sur l'ordinateur) ; une ligne JSON
//   node scripts/continu.mjs liste --dossier D          chaînes et plage de dates couverte ; une ligne JSON
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export const MAGIE_SEGMENT = 'GDGW1\n';
export const NOM_CHAINE = /^\d{8}-\d{6}$/;
export const NOM_SEGMENT = /^seg-(\d{8}-\d{6})(?:-(\d{1,3}))?\.gdgw$/;
const MAGIE_WAL = [0x377f0682, 0x377f0683];

/** Horodatage UTC compact d'un instant : AAAAMMJJ-HHMMSS (noms des chaînes et des segments). */
export const horodatageUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
/** Instant (ms) d'un horodatage AAAAMMJJ-HHMMSS (UTC). */
export function instantDe(h) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(h);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

/**
 * Date demandée (« 2026-12-09 14:32 », « 2026-12-09T14:32 », ISO avec fuseau, ou AAAAMMJJ-HHMMSS en UTC) → ms.
 * Sans fuseau, l'heure est celle du serveur (TZ). Une date sans heure est refusée (ambiguë).
 */
export function lireDate(texte) {
  const t = String(texte ?? '').trim();
  if (NOM_CHAINE.test(t)) return instantDe(t);
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (!m) throw new Error(`Date illisible : « ${t} » (attendu : AAAA-MM-JJ HH:MM, heure du serveur).`);
  const ms = m[7] ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}${m[7].length === 5 ? `${m[7].slice(0, 3)}:${m[7].slice(3)}` : m[7]}`)
    : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
  if (!Number.isFinite(ms)) throw new Error(`Date invalide : « ${t} ».`);
  return ms;
}

// ---------------------------------------------------------------- lecture du journal de SQLite (format WAL)
/** Sommes de contrôle du WAL (mots de 32 bits, gros- ou petit-boutiste selon la magie). */
export function sommeWal(grosBoutiste, tampon, debut, fin, s) {
  let [s0, s1] = s;
  for (let i = debut; i < fin; i += 8) {
    const x0 = grosBoutiste ? tampon.readUInt32BE(i) : tampon.readUInt32LE(i);
    const x1 = grosBoutiste ? tampon.readUInt32BE(i + 4) : tampon.readUInt32LE(i + 4);
    s0 = (s0 + x0 + s1) >>> 0;
    s1 = (s1 + x1 + s0) >>> 0;
  }
  return [s0, s1];
}

/** En-tête du WAL (32 octets) vérifié, ou null (absent, vide, en cours d'écriture). */
export function enteteWal(t) {
  if (!t || t.length < 32) return null;
  const magie = t.readUInt32BE(0);
  if (!MAGIE_WAL.includes(magie) || t.readUInt32BE(4) !== 3007000) return null;
  const gros = (magie & 1) === 1;
  const page = t.readUInt32BE(8);
  if (page < 512 || page > 65536 || (page & (page - 1)) !== 0) return null;
  const s = sommeWal(gros, t, 0, 24, [0, 0]);
  if (s[0] !== t.readUInt32BE(24) || s[1] !== t.readUInt32BE(28)) return null;
  return { gros, page, ckpt: t.readUInt32BE(12), sel: [t.readUInt32BE(16), t.readUInt32BE(20)], somme: s };
}

const memeSel = (a, b) => Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1];

/**
 * Trames des transactions validées d'un WAL à partir de l'octet `depuis` (32 : début), jusqu'à la dernière trame de
 * validation dont les sels et les sommes de contrôle sont bons. Rend { entete, trames: [{ pgno, commit, page }], fin }
 * ou { rupture: raison } (sels différents de `sel`, journal plus court que `depuis`, position impossible).
 */
export function tramesValidees(t, { sel = null, depuis = 32 } = {}) {
  const e = enteteWal(t);
  if (!e) return { entete: null, trames: [], fin: 0 };
  if (sel && !memeSel(sel, e.sel)) return { rupture: 'le journal a recommencé (nouveaux sels)', entete: e };
  const taille = 24 + e.page;
  if (depuis < 32 || (depuis - 32) % taille !== 0) return { rupture: `position ${depuis} impossible`, entete: e };
  if (depuis > t.length) return { rupture: 'journal plus court que la dernière position relevée', entete: e };
  let s = e.somme;
  if (depuis > 32) {
    const p = depuis - taille;
    if (t.readUInt32BE(p + 8) !== e.sel[0] || t.readUInt32BE(p + 12) !== e.sel[1]) return { rupture: 'trame précédente d’une autre génération', entete: e };
    s = [t.readUInt32BE(p + 16), t.readUInt32BE(p + 20)];
  }
  const trames = [];
  let attente = [];
  let fin = depuis;
  for (let off = depuis; off + taille <= t.length; off += taille) {
    if (t.readUInt32BE(off + 8) !== e.sel[0] || t.readUInt32BE(off + 12) !== e.sel[1]) break;
    s = sommeWal(e.gros, t, off, off + 8, s);
    s = sommeWal(e.gros, t, off + 24, off + taille, s);
    if (s[0] !== t.readUInt32BE(off + 16) || s[1] !== t.readUInt32BE(off + 20)) break;
    const commit = t.readUInt32BE(off + 4);
    attente.push({ pgno: t.readUInt32BE(off), commit, page: Buffer.from(t.subarray(off + 24, off + taille)) });
    if (commit) { trames.push(...attente); attente = []; fin = off + taille; }
  }
  return { entete: e, trames, fin };
}

// ---------------------------------------------------------------- segments
/** Segment binaire : magie, une ligne JSON (méta), puis les trames (n° de page, taille validée, page). */
export function encoderSegment(meta, trames) {
  const tete = Buffer.from(`${MAGIE_SEGMENT}${JSON.stringify({ ...meta, n: trames.length })}\n`, 'utf8');
  const corps = [];
  for (const f of trames) {
    const h = Buffer.alloc(8);
    h.writeUInt32BE(f.pgno, 0);
    h.writeUInt32BE(f.commit, 4);
    corps.push(h, f.page);
  }
  return Buffer.concat([tete, ...corps]);
}

export function decoderSegment(t) {
  if (t.subarray(0, MAGIE_SEGMENT.length).toString('latin1') !== MAGIE_SEGMENT) throw new Error('Segment illisible (magie).');
  const nl = t.indexOf(0x0a, MAGIE_SEGMENT.length);
  if (nl < 0) throw new Error('Segment illisible (en-tête).');
  const meta = JSON.parse(t.subarray(MAGIE_SEGMENT.length, nl).toString('utf8'));
  const page = Number(meta.page);
  const trames = [];
  let off = nl + 1;
  for (let i = 0; i < meta.n; i++) {
    if (off + 8 + page > t.length) throw new Error('Segment tronqué.');
    trames.push({ pgno: t.readUInt32BE(off), commit: t.readUInt32BE(off + 4), page: t.subarray(off + 8, off + 8 + page) });
    off += 8 + page;
  }
  return { meta, trames };
}

// ---------------------------------------------------------------- relevé (dans le conteneur de l'application)
const lireSiExiste = (f) => { try { return fs.readFileSync(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const mtimeDe = (f) => { try { return Math.floor(fs.statSync(f).mtimeMs); } catch { return 0; } };

/**
 * Relevé d'une minute : état précédent { sel, fin, mtime } (sel null : pas de journal au relevé précédent) → segment
 * à garder (n > 0), nouvel état, ou rupture. La base n'est jamais ouverte : seul le fichier -wal est lu.
 * La date de la base (mtime) ne change qu'à un point de contrôle : journal vide ou recommencé ET base modifiée depuis
 * le relevé précédent = des trames ont pu être reportées sans être relevées → rupture (nouvelle chaîne).
 */
export function releve({ dbFile, etat, maintenant = Date.now(), chaine = null }) {
  const wal = lireSiExiste(`${dbFile}-wal`);
  const mtime = mtimeDe(dbFile);
  const r = tramesValidees(wal, etat.sel ? { sel: etat.sel, depuis: etat.fin } : { depuis: 32 });
  if (r.rupture) return { rupture: r.rupture };
  if (!r.entete) {
    // journal absent ou vide : rien de perdu seulement si la base n'a pas bougé depuis le relevé précédent
    if (etat.sel && mtime !== etat.mtime) return { rupture: 'journal vidé par un point de contrôle' };
    if (!etat.sel && etat.mtime && mtime !== etat.mtime) return { rupture: 'base modifiée sans journal relevé' };
    return { meta: { v: 1, date: new Date(maintenant).toISOString(), chaine, sel: null, depuis: 0, fin: 0, mtime, page: 0 }, trames: [] };
  }
  if (!etat.sel && etat.mtime && mtime !== etat.mtime) return { rupture: 'journal recréé après un point de contrôle' };
  const depuis = etat.sel ? etat.fin : 32;
  return {
    meta: { v: 1, date: new Date(maintenant).toISOString(), chaine, sel: r.entete.sel, depuis, fin: r.fin, mtime, page: r.entete.page },
    trames: r.trames,
  };
}

/** Position du journal maintenant (sels, fin des transactions validées), ou null sans journal. */
function positionWal(dbFile) {
  const r = tramesValidees(lireSiExiste(`${dbFile}-wal`));
  return r.entete ? { sel: r.entete.sel, fin: r.fin, page: r.entete.page } : null;
}

/**
 * Copie de départ d'une chaîne : position du journal AVANT la copie (les trames rejouées ensuite recouvrent au plus
 * ce que la copie contient déjà, sans effet : chaque trame est une page entière), copie cohérente par l'API de
 * sauvegarde, position APRÈS ; si le journal a recommencé pendant la copie, on recommence (3 essais).
 */
export async function faireBase({ dbFile, destDir }) {
  const { backup } = await import('./backup.mjs');
  for (let essai = 1; essai <= 3; essai++) {
    const avant = positionWal(dbFile);
    const mtime = mtimeDe(dbFile);
    const copie = await backup({ dbFile, destDir });
    const apres = positionWal(dbFile);
    const stable = avant ? Boolean(apres) && memeSel(avant.sel, apres.sel) : !apres && mtimeDe(dbFile) === mtime;
    if (stable) return { ok: true, file: copie.file, bytes: copie.bytes, sel: avant?.sel ?? null, fin: avant?.fin ?? 0, mtime: avant ? mtimeDe(dbFile) : mtime, integrity: copie.integrity };
    for (const f of [copie.file, `${copie.file}-wal`, `${copie.file}-shm`]) fs.rmSync(f, { force: true });
  }
  throw new Error('Le journal de la base recommence sans cesse pendant la copie : réessaie dans une minute.');
}

// ---------------------------------------------------------------- restauration à une date
function lireFichier(f, cle) {
  const t = fs.readFileSync(f);
  return cle ? CHIFFRE.dechiffrerTampon(t, cle) : t;
}
let CHIFFRE = null;

/** Chaînes d'un dossier (le dossier lui-même s'il en est une) : [{ nom, dossier, base, segments: [{ nom, ms }] }]. */
export function chaines(dossier) {
  const estChaine = (d) => fs.existsSync(path.join(d, 'base.db.gz')) || fs.existsSync(path.join(d, 'base.db.gz.chiffre'));
  const dirs = estChaine(dossier) ? [dossier]
    : (fs.existsSync(dossier) ? fs.readdirSync(dossier).filter((n) => NOM_CHAINE.test(n)).map((n) => path.join(dossier, n)).filter(estChaine) : []);
  return dirs.map((d) => {
    const nom = path.basename(d);
    const base = ['base.db.gz', 'base.db.gz.chiffre'].map((b) => path.join(d, b)).find((f) => fs.existsSync(f));
    const segments = fs.readdirSync(d).map((n) => ({ n, m: NOM_SEGMENT.exec(n.replace(/\.chiffre$/, '')) })).filter((x) => x.m)
      .map((x) => ({ nom: x.n, fichier: path.join(d, x.n), ms: instantDe(x.m[1]), rang: Number(x.m[2] || 0) }))
      .sort((a, b) => a.ms - b.ms || a.rang - b.rang); // « seg-…-1 » : deuxième relevé de la même seconde
    return { nom, dossier: d, ms: instantDe(nom), base, segments };
  }).filter((c) => Number.isFinite(c.ms)).sort((a, b) => a.ms - b.ms);
}

/** Plage couverte : { chaines, debut, fin } (dates ISO), pour l'état et les messages. */
export function couverture(dossier) {
  const cs = chaines(dossier);
  if (!cs.length) return { chaines: 0, debut: null, fin: null, segments: 0 };
  const der = cs[cs.length - 1];
  const finMs = der.segments.length ? der.segments[der.segments.length - 1].ms : der.ms;
  return { chaines: cs.length, debut: new Date(cs[0].ms).toISOString(), fin: new Date(finMs).toISOString(), segments: cs.reduce((n, c) => n + c.segments.length, 0) };
}

/**
 * Reconstruit la base telle qu'elle était au relevé le plus proche avant `a` (ms) : dernière chaîne commencée avant
 * cette date, copie de départ, puis segments dans l'ordre tant qu'ils se suivent (position de départ = fin du
 * précédent). Écrit `vers` (journal classique, intégrité vérifiée). cle : Buffer ou texte base64/hex (copies .chiffre de l'ordinateur).
 */
export async function restaurer({ dossier, a, vers, cle = null }) {
  if (cle && !CHIFFRE) CHIFFRE = await import('./chiffre.mjs');
  if (typeof cle === 'string') cle = CHIFFRE.lireCle(cle); // texte de la clé (base64 ou hex)
  const cs = chaines(dossier).filter((c) => c.ms <= a);
  if (!cs.length) throw new Error(`Aucun journal continu ne commence avant le ${new Date(a).toISOString()} dans ${dossier}.`);
  const c = cs[cs.length - 1];
  if (c.base.endsWith('.chiffre') && !cle) throw new Error('Copies chiffrées : indique la clé (--cle).');
  const base = zlib.gunzipSync(lireFichier(c.base, c.base.endsWith('.chiffre') ? cle : null));
  const page = base.readUInt16BE(16) === 1 ? 65536 : base.readUInt16BE(16);
  const part = `${vers}.part`;
  for (const f of [part, `${part}-wal`, `${part}-shm`]) fs.rmSync(f, { force: true });
  fs.writeFileSync(part, base, { mode: 0o600 });
  const fd = fs.openSync(part, 'r+');
  let appliques = 0;
  let jusqua = c.ms;
  let position = null;
  let arret = null;
  let pages = base.length / page;
  try {
    for (const s of c.segments) {
      if (s.ms > a) break;
      const { meta, trames } = decoderSegment(lireFichier(s.fichier, s.nom.endsWith('.chiffre') ? cle : null));
      if (meta.chaine && meta.chaine !== c.nom) { arret = `segment ${s.nom} d’une autre chaîne`; break; }
      if (position != null && meta.depuis !== position) { arret = `segment manquant avant ${s.nom}`; break; }
      if (meta.page && meta.page !== page) { arret = `taille de page différente dans ${s.nom}`; break; }
      for (const f of trames) {
        fs.writeSync(fd, f.page, 0, page, (f.pgno - 1) * page);
        if (f.commit) pages = f.commit;
      }
      position = meta.fin;
      appliques++;
      jusqua = s.ms;
    }
    fs.ftruncateSync(fd, pages * page);
  } finally { fs.closeSync(fd); }
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(part);
  try { db.pragma('journal_mode = DELETE'); } finally { db.close(); }
  const { verify } = await import('./backup.mjs');
  const v = verify(part);
  if (v.integrity !== 'ok') { fs.rmSync(part, { force: true }); throw new Error(`Base reconstruite abîmée (integrity_check : ${v.integrity}).`); }
  fs.renameSync(part, vers);
  return { ok: true, file: vers, chaine: c.nom, segments: appliques, jusqua: new Date(jusqua).toISOString(), arret, integrity: v.integrity, counts: v.counts };
}

// ---------------------------------------------------------------- ligne de commande
async function main() {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: { etat: { type: 'string' }, dossier: { type: 'string' }, a: { type: 'string' }, vers: { type: 'string' }, cle: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  const cmd = positionals[0];
  if (o.help || !cmd) {
    const l = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1);
    process.stdout.write(`${l.slice(0, l.findIndex((x) => !x.startsWith('//'))).map((x) => x.replace(/^\/\/ ?/, '')).join('\n')}\n`);
    return;
  }
  if (cmd === 'restaurer' || cmd === 'liste') {
    if (!o.dossier) throw new Error('--dossier attendu.');
    if (cmd === 'liste') { process.stdout.write(`${JSON.stringify({ ok: true, ...couverture(path.resolve(o.dossier)) })}\n`); return; }
    if (!o.a || !o.vers) throw new Error('--a et --vers attendus.');
    let cle = null;
    if (o.cle) { const { chargerCle } = await import('./chiffre.mjs'); cle = chargerCle(o.cle); }
    const r = await restaurer({ dossier: path.resolve(o.dossier), a: lireDate(o.a), vers: path.resolve(o.vers), cle });
    process.stdout.write(`${JSON.stringify(r)}\n`);
    return;
  }
  const { loadConfig } = await import('../server/config.js');
  const config = loadConfig();
  if (cmd === 'base') {
    const r = await faireBase({ dbFile: config.dbFile, destDir: config.backupsDir });
    process.stdout.write(`${JSON.stringify(r)}\n`);
    return;
  }
  if (cmd === 'trames') {
    let etat;
    try { etat = JSON.parse(o.etat || '{}'); } catch { throw new Error('--etat : JSON illisible.'); }
    const e = { sel: Array.isArray(etat.sel) && etat.sel.length === 2 ? etat.sel.map(Number) : null, fin: Number(etat.fin) || 0, mtime: Number(etat.mtime) || 0 };
    const r = releve({ dbFile: config.dbFile, etat: e, chaine: typeof etat.chaine === 'string' && NOM_CHAINE.test(etat.chaine) ? etat.chaine : null });
    if (r.rupture) { process.stdout.write(`${JSON.stringify({ ok: false, rupture: r.rupture })}\n`); process.exitCode = 3; return; }
    process.stdout.write(encoderSegment(r.meta, r.trames));
    return;
  }
  throw new Error(`Commande inconnue : ${cmd} (base, trames, restaurer, liste).`);
}

const reel = (f) => { try { return fs.realpathSync(f); } catch { return path.resolve(f); } }; // lancé par un lien : même script
const estPrincipal = !!process.argv[1] && import.meta.url === pathToFileURL(reel(process.argv[1])).href;
if (estPrincipal) {
  main().catch((e) => {
    process.stderr.write(`Sauvegarde continue : ${e?.message || e}\n`);
    process.stdout.write(`${JSON.stringify({ ok: false, error: e?.message || String(e) })}\n`);
    process.exitCode = 1;
  });
}
