// Mise à jour vue depuis l'appli (3.2, AD2 réduit : pas d'agent sur l'hôte, décision 6 du plan). Réglages →
// Administration → Mise à jour montre :
//   - les archives de version DÉPOSÉES sur le serveur dans DATA_DIR/maj/ (node scripts/serveur.mjs deposer, ou à la main),
//     avec leur version et leurs notes (section de docs/CHANGELOG.md ou .en.md lue dans l'archive) ;
//   - la commande EXACTE à lancer (l'appli ne lance rien elle-même : elle n'a aucun droit sur l'hôte) ;
//   - où en est la mise à jour en cours (repère écrit par deploy/update.sh via scripts/backup.mjs --mark-maj, sous le
//     compte de l'application : DATA_DIR/backups/maj-etat.json) et la commande de retour pendant la fenêtre de retour.
// Rien de secret : noms de fichiers, versions, phases, chemins de l'installation.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const MAJ_ETAT_FILE = 'maj-etat.json';
export const DEPOT_DIR = 'maj';
export const ARCHIVE_MAJ_RE = /^grimoire-v?\d+\.\d+\.\d+[\w.+-]*\.tar\.gz$/;
export const PHASES = ['debut', 'sauvegarde', 'construction', 'bascule', 'fenetre', 'redemarrage', 'termine', 'retour', 'echec'];
const MAX_ARCHIVE = 512 * 1024 * 1024;
const MAX_NOTES = 12_000;

const isDate = (d) => typeof d === 'string' && d.length <= 40 && !Number.isNaN(Date.parse(d));
const ver = (v) => (typeof v === 'string' && /^\d+\.\d+\.\d+[\w.+-]{0,20}$/.test(v) ? v : null);
const chemin = (p) => (typeof p === 'string' && /^\/[\w./+-]{1,300}$/.test(p) && !p.includes('..') ? p : null);

/** Repère nettoyé de deploy/update.sh (lève si la date ou la phase manquent). */
export function cleanMajEtat(m) {
  if (!m || typeof m !== 'object' || !isDate(m.date) || !PHASES.includes(m.phase)) throw new Error('Repère de mise à jour illisible (date et phase attendues).');
  const fin = Number(m.fin);
  return {
    date: m.date,
    phase: m.phase,
    racine: chemin(m.racine),
    versionAvant: ver(m.versionAvant),
    versionNouvelle: ver(m.versionNouvelle),
    // fin de la fenêtre de retour : secondes depuis 1970 (update.sh) ou date ISO (repère déjà nettoyé, relu)
    fin: Number.isInteger(fin) && fin > 0 ? new Date(fin * 1000).toISOString() : (isDate(m.fin) ? new Date(m.fin).toISOString() : null),
    sauvegarde: chemin(m.sauvegarde),
    archive: typeof m.archive === 'string' && ARCHIVE_MAJ_RE.test(path.posix.basename(m.archive)) ? path.posix.basename(m.archive) : null,
  };
}
export function readMajEtat(cfg) {
  try { return cleanMajEtat(JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, MAJ_ETAT_FILE), 'utf8'))); } catch { return null; }
}
export function writeMajEtat(cfg, m) {
  fs.mkdirSync(cfg.backupsDir, { recursive: true });
  const safe = cleanMajEtat(m);
  const file = path.join(cfg.backupsDir, MAJ_ETAT_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(safe)}\n`, { mode: 0o644, flag: 'wx' });
  fs.renameSync(tmp, file);
  return { file, marker: safe };
}

export function comparerVersions(a, b) {
  const p = (v) => String(v || '').replace(/^v/, '').split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}

/** Section d'une version dans un journal des versions (« ## 3.2.0 (…) — … » jusqu'à la section suivante). */
export function sectionVersion(texte, version) {
  if (!texte || !version) return null;
  const lignes = String(texte).split(/\r?\n/);
  const debut = lignes.findIndex((l) => new RegExp(`^## ${version.replace(/[.+]/g, '\\$&')}(\\s|$)`).test(l));
  if (debut < 0) return null;
  let fin = lignes.findIndex((l, i) => i > debut && /^## /.test(l));
  if (fin < 0) fin = lignes.length;
  const s = lignes.slice(debut, fin).join('\n').trim();
  return s.length > MAX_NOTES ? `${s.slice(0, MAX_NOTES)}…` : s;
}

/** Lit une archive de version (.tar.gz) : version (package.json le moins profond) et notes FR/EN. Lève si illisible. */
export function lireArchiveMaj(tampon) {
  const tar = zlib.gunzipSync(tampon, { maxOutputLength: 4 * MAX_ARCHIVE });
  const cstr = (b, d, n) => { const x = b.subarray(d, d + n); const z = x.indexOf(0); return (z < 0 ? x : x.subarray(0, z)).toString('utf8'); };
  const voulus = new Map();
  let pos = 0, pax = null, long = null;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((o) => o === 0)) break;
    const taille = Number.parseInt(cstr(h, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(taille) || taille < 0) throw new Error('en-tête tar invalide');
    const type = String.fromCharCode(h[156] || 48);
    const d = tar.subarray(pos + 512, pos + 512 + taille);
    pos += 512 + Math.ceil(taille / 512) * 512;
    if (type === 'x') { pax = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(d.toString('utf8'))?.[1] ?? null; continue; }
    if (type === 'g') continue;
    if (type === 'L') { long = cstr(d, 0, d.length); continue; }
    const prefixe = h.subarray(257, 263).toString('latin1') === 'ustar\0' ? cstr(h, 345, 155) : '';
    const nom = (pax || long || (prefixe ? `${prefixe}/${cstr(h, 0, 100)}` : cstr(h, 0, 100))).replace(/^\.\//, '');
    pax = long = null;
    if ((type === '0' || type === '7') && !nom.includes('node_modules/') && /(^|\/)(package\.json|docs\/CHANGELOG(\.en)?\.md)$/.test(nom)) voulus.set(nom, Buffer.from(d));
  }
  const pj = [...voulus.keys()].filter((n) => n.endsWith('package.json')).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (!pj) throw new Error('package.json introuvable');
  const racine = pj.slice(0, -'package.json'.length);
  const version = ver(JSON.parse(voulus.get(pj).toString('utf8')).version);
  if (!version) throw new Error('version absente');
  const notes = (f) => sectionVersion(voulus.get(`${racine}docs/${f}`)?.toString('utf8'), version);
  return { version, notes: { fr: notes('CHANGELOG.md'), en: notes('CHANGELOG.en.md') } };
}

const cache = new Map();
/** Archives déposées dans DATA_DIR/maj (les plus récentes d'abord), lues une fois par (nom, taille, date). */
export function archivesDeposees(cfg) {
  const dir = path.join(cfg.dataDir, DEPOT_DIR);
  let noms = [];
  try { noms = fs.readdirSync(dir).filter((n) => ARCHIVE_MAJ_RE.test(n)); } catch { return []; }
  const out = [];
  for (const name of noms) {
    let st;
    try { st = fs.lstatSync(path.join(dir, name)); } catch { continue; }
    if (!st.isFile()) continue;
    const cle = `${name}:${st.size}:${st.mtimeMs}`;
    if (!cache.has(cle)) {
      let info;
      try {
        if (st.size > MAX_ARCHIVE) throw new Error('archive trop grande');
        info = { ...lireArchiveMaj(fs.readFileSync(path.join(dir, name))), error: null };
      } catch (e) { info = { version: null, notes: { fr: null, en: null }, error: String(e?.message || e).slice(0, 200) }; }
      cache.set(cle, info);
      if (cache.size > 20) cache.delete(cache.keys().next().value);
    }
    out.push({ name, bytes: st.size, date: st.mtime.toISOString(), ...cache.get(cle) });
  }
  return out.sort((a, b) => comparerVersions(b.version, a.version) || b.date.localeCompare(a.date));
}

/** Où sont les données vues de l'hôte : deploy/data avec Docker (DATA_DIR=/data dans le conteneur), sinon DATA_DIR. */
const donneesHote = (cfg, racine) => (path.resolve(cfg.dataDir) === '/data' ? `${racine}/deploy/data` : path.resolve(cfg.dataDir));

/** Ce que montre l'écran : version en service, archives déposées, commandes exactes, mise à jour en cours. */
export function overview(ctx, { lang = 'fr' } = {}) {
  const cfg = ctx.config;
  const etat = readMajEtat(cfg);
  const racine = etat?.racine || '/opt/grimoire';
  const enService = ctx.version || null;
  const archives = archivesDeposees(cfg).map((a) => ({
    name: a.name, bytes: a.bytes, date: a.date, version: a.version, error: a.error,
    sens: a.version && enService ? comparerVersions(a.version, enService) : null,
    notes: (lang === 'en' ? a.notes.en : a.notes.fr) || a.notes.fr || a.notes.en || null,
    commande: `sudo ${racine}/deploy/update.sh --archive ${donneesHote(cfg, racine)}/${DEPOT_DIR}/${a.name}`,
    commandePc: `node scripts/serveur.mjs deployer ${a.name}`,
  }));
  // une mise à jour finie depuis plus d'une journée n'est plus « en cours » : seulement rappelée
  const enCours = etat && !['termine', 'retour', 'echec'].includes(etat.phase) && Date.now() - Date.parse(etat.date) < 6 * 3_600_000;
  const fenetre = etat?.phase === 'fenetre' && etat.fin && Date.parse(etat.fin) > Date.now();
  return {
    enService,
    archives,
    depot: `${donneesHote(cfg, racine)}/${DEPOT_DIR}`,
    etat: etat ? { ...etat, enCours: Boolean(enCours), fenetre: Boolean(fenetre) } : null,
    commandes: {
      deposer: 'node scripts/serveur.mjs deposer grimoire-vX.Y.Z.tar.gz',
      etat: `sudo ${racine}/deploy/update.sh --etat`,
      retour: `sudo ${racine}/deploy/update.sh --retour`,
      retourPc: 'node scripts/serveur.mjs retour',
      terminer: `sudo ${racine}/deploy/update.sh --terminer`,
      restaurer: etat?.sauvegarde ? `sudo ${racine}/deploy/restore.sh ${etat.sauvegarde}` : null,
    },
  };
}
