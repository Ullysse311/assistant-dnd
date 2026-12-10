// La Forge (QA2) : vérifications du contrat statique, chacune une fonction pure de (racine, options) → { ok, chiffres, problemes }.
// Lues dans les fichiers du dépôt, sans rien lancer : imports du client, noms interdits, migrations additives, secrets.
// (Insertions HTML : statique-html.mjs ; parité, lint et types : lancés par la couche qa2-contrat-statique.mjs.)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const TEXTE = /\.(m?js|cjs|json|md|html|css|sql|sh|ya?ml|txt|webmanifest|py|example|service|conf)$|(^|\/)(Dockerfile|Caddyfile|\.env\.example)$/;
const JAMAIS = /(^|\/)(node_modules|\.git|web\/dist|data|data-demo|forge-rapport|\.mesure|test\/e2e\/shots)(\/|$)/;

/** Fichiers du dépôt (suivis et nouveaux non ignorés), chemins relatifs avec « / ». Sans git : parcours du dossier. */
export function fichiersDuDepot(racine) {
  const g = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: racine, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let out;
  if (g.status === 0 && fs.existsSync(path.join(racine, '.git'))) out = g.stdout.split('\0').filter(Boolean);
  else {
    out = [];
    const marcher = (d) => {
      for (const e of fs.readdirSync(path.join(racine, d), { withFileTypes: true })) {
        const rel = d ? `${d}/${e.name}` : e.name;
        if (JAMAIS.test(rel)) continue;
        if (e.isDirectory()) marcher(rel); else out.push(rel);
      }
    };
    marcher('');
  }
  return out.filter((f) => !JAMAIS.test(f) && fs.existsSync(path.join(racine, f))).sort();
}
export const estTexte = (f) => TEXTE.test(f);
const lire = (racine, f) => fs.readFileSync(path.join(racine, f), 'utf8');
const ligneDe = (src, i) => src.slice(0, i).split('\n').length;
const echap = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- aucune dépendance dans le client
/** Imports de web/src : seulement des chemins relatifs qui restent dans le dépôt (web/ ou shared/), jamais un paquet. */
export function verifierImportsClient(racine) {
  const espree = createRequire(path.join(racine, 'node_modules', 'eslint', 'package.json'))('espree');
  const problemes = [];
  let fichiers = 0, imports = 0;
  const fs2 = fichiersDuDepot(racine).filter((f) => f.startsWith('web/src/') && /\.m?js$/.test(f));
  for (const f of fs2) {
    fichiers++;
    const src = lire(racine, f);
    let ast;
    try { ast = espree.parse(src, { ecmaVersion: 'latest', sourceType: 'module', loc: true }); } catch (e) { problemes.push({ message: `analyse impossible : ${e.message}`, ou: f }); continue; }
    const voir = (spec, loc) => {
      imports++;
      if (typeof spec !== 'string') return; // import(variable) : vues à la demande, chemins construits par l'index
      if (!spec.startsWith('./') && !spec.startsWith('../')) { problemes.push({ message: `import d’un paquet ou d’un chemin absolu dans le client : « ${spec} »`, ou: `${f}:${loc.start.line}` }); return; }
      const cible = path.relative(racine, path.resolve(path.dirname(path.join(racine, f)), spec)).split(path.sep).join('/');
      if (!/^(web|shared)\//.test(cible)) problemes.push({ message: `import hors du client et de shared/ : « ${spec} » → ${cible}`, ou: `${f}:${loc.start.line}` });
    };
    const visiter = (n) => {
      if (!n || typeof n.type !== 'string') return;
      if ((n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ExportNamedDeclaration') && n.source) voir(n.source.value, n.loc);
      if (n.type === 'ImportExpression' && n.source.type === 'Literal') voir(n.source.value, n.loc);
      for (const [k, v] of Object.entries(n)) { if (k === 'loc') continue; if (Array.isArray(v)) v.forEach(visiter); else if (v && typeof v.type === 'string') visiter(v); }
    };
    visiter(ast);
  }
  // page d'accueil et service worker : aucun script, style ou police servis par un autre site
  for (const f of ['web/index.html', 'web/sw.js', 'web/manifest.webmanifest']) {
    if (!fs.existsSync(path.join(racine, f))) continue;
    const src = lire(racine, f);
    for (const m of src.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["'](https?:)?\/\/[^"']+["']|importScripts\(\s*["']https?:/g)) problemes.push({ message: `ressource tirée d’un autre site : ${m[0].slice(0, 120)}`, ou: `${f}:${ligneDe(src, m.index)}` });
  }
  return { ok: problemes.length === 0, chiffres: { fichiers, imports }, problemes };
}

// ---------------------------------------------------------------- noms de la gamme de l'éditeur
/**
 * Aucun nom de la liste noire (test/forge/donnees/noms-interdits.json) hors des exceptions justifiées. Les attributions
 * officielles des versions de règles (shared/rulesets.js, et leur version française), exigées par leur licence, sont retirées du texte avant la recherche.
 */
/** @param {string} racine @param {{ donnees?: string, attributions?: string[] }} [opts] */
export async function verifierNomsInterdits(racine, { donnees = path.join(racine, 'test', 'forge', 'donnees', 'noms-interdits.json'), attributions } = {}) {
  const liste = JSON.parse(fs.readFileSync(donnees, 'utf8'));
  const soi = path.relative(racine, donnees).split(path.sep).join('/');
  if (!attributions) {
    try {
      const { RULESETS } = await import(pathToFileURL(path.join(racine, 'shared', 'rulesets.js')).href);
      attributions = (Array.isArray(RULESETS) ? RULESETS : Object.values(RULESETS)).flatMap((r) => [r.attribution, r.attributionFr].flatMap((a) => String(a || '').split(/\n\s*\n/))).map((s) => s.trim()).filter(Boolean);
    } catch { attributions = []; }
  }
  const motifs = liste.noms.map((n) => ({ nom: n, re: new RegExp(`(^|[^\\p{L}\\p{N}])${echap(n).replace(/'/g, "['’]")}(?=$|[^\\p{L}\\p{N}])`, 'giu') }));
  const exclus = liste.exclus || [];
  const problemes = [];
  let fichiers = 0, retenus = 0;
  for (const f of fichiersDuDepot(racine)) {
    if (f === soi || !estTexte(f) || exclus.some((x) => f === x || f.startsWith(x))) continue;
    fichiers++;
    let src = lire(racine, f);
    for (const a of attributions) src = src.split(a).join(' ');
    for (const { nom, re } of motifs) {
      re.lastIndex = 0;
      for (const m of src.matchAll(re)) {
        const extrait = src.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ');
        if ((liste.exceptions || []).some((x) => x.fichier === f && x.nom.toLowerCase() === nom.toLowerCase())) { retenus++; continue; }
        problemes.push({ message: `nom de la gamme de l’éditeur : « ${nom} » (… ${extrait.trim()} …)`, ou: `${f}:${ligneDe(src, m.index)}` });
      }
    }
  }
  return { ok: problemes.length === 0, chiffres: { fichiers, noms: liste.noms.length, exceptions: retenus }, problemes };
}

// ---------------------------------------------------------------- migrations additives
/** SQL sans commentaires ni chaînes (les mots qu'ils contiennent ne comptent pas). */
function sqlNu(sql) {
  return sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""');
}
/**
 * Analyse le SQL d'une migration : ni DROP, ni RENAME, ni ALTER … DROP, ni colonne ajoutée NOT NULL sans DEFAULT,
 * IF NOT EXISTS sur chaque CREATE (table, index, vue, déclencheur). Rend [{ regle, message, ligne }].
 */
export function analyserMigration(sql) {
  const nu = sqlNu(sql);
  const out = [];
  const noter = (regle, message, i) => out.push({ regle, message, ligne: ligneDe(nu, i) });
  for (const m of nu.matchAll(/\bDROP\s+(TABLE|INDEX|VIEW|TRIGGER|COLUMN)\b/gi)) noter('drop', `suppression : ${m[0]}`, m.index);
  for (const m of nu.matchAll(/\bALTER\s+TABLE\s+[\w"]+\s+DROP\b(?!\s+COLUMN\b)/gi)) noter('drop', `suppression : ${m[0]}`, m.index); // DROP COLUMN : relevé ci-dessus
  for (const m of nu.matchAll(/\bRENAME\b/gi)) noter('rename', 'renommage (RENAME)', m.index);
  for (const m of nu.matchAll(/\bCREATE\s+(?:UNIQUE\s+)?(?:TEMP(?:ORARY)?\s+)?(TABLE|INDEX|VIEW|TRIGGER)\s+(?!IF\s+NOT\s+EXISTS\b)/gi)) noter('if-not-exists', `${m[0].trim()} sans IF NOT EXISTS`, m.index);
  for (const m of nu.matchAll(/\bALTER\s+TABLE\s+[\w"]+\s+ADD\s+(?:COLUMN\s+)?([^;]*)/gi)) {
    const def = m[1];
    if (/\bNOT\s+NULL\b/i.test(def) && !/\bDEFAULT\b/i.test(def)) noter('not-null', `colonne ajoutée NOT NULL sans DEFAULT : ${def.trim().split(/\s+/)[0]}`, m.index);
  }
  return out;
}
/** Toutes les migrations de server/db/migrations, moins les exceptions justifiées ({ fichier, regle, raison }). */
export function verifierMigrations(racine, { exceptions = [] } = {}) {
  const dir = path.join(racine, 'server', 'db', 'migrations');
  const problemes = [];
  let fichiers = 0, retenues = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort() : []) {
    fichiers++;
    for (const p of analyserMigration(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      if (exceptions.some((x) => x.fichier === f && x.regle === p.regle)) { retenues++; continue; }
      problemes.push({ message: `migration non additive : ${p.message}`, ou: `server/db/migrations/${f}:${p.ligne}` });
    }
  }
  return { ok: problemes.length === 0, chiffres: { fichiers, exceptions: retenues }, problemes };
}

// ---------------------------------------------------------------- secrets
/** Motifs de vrais secrets (formats des fournisseurs : longueurs réelles, pour ne pas prendre les faux des tests). */
export const MOTIFS_SECRETS = [
  { nom: 'clé Anthropic', re: /sk-ant-[a-z]+\d*-[A-Za-z0-9_-]{80,}/g },
  { nom: 'clé AWS', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { nom: 'clé privée', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g },
  { nom: 'jeton GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { nom: 'jeton Slack', re: /\bxox[abposr]-\d{6,}-[A-Za-z0-9-]{20,}/g },
  { nom: 'webhook Slack', re: /hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{24}/g },
  { nom: 'clé Google', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  // l'exemple des guides (« smtp://grimoire%40exemple.fr:MOT_DE_PASSE@smtp.exemple.fr ») n'en est pas un
  { nom: 'mot de passe dans une adresse', re: /\b(?:smtps?|postgres(?:ql)?|mysql|mongodb|redis|amqp):\/\/[^\s:@/'"`]+:([^\s@/'"`]{12,})@[^\s'"`]*/g, ignorer: (m) => /^[A-Z_%0-9]+$/.test(m[1]) || /exemple|example|localhost|127\.0\.0\.1/.test(m[0]) },
];
/** Variables de deploy/.env.example qui doivent rester vides (un exemple ne porte jamais de secret). */
export const VARIABLES_SECRETES = ['SECRET', 'ANTHROPIC_API_KEY', 'VAPID_PRIVATE_KEY', 'SMTP_URL'];

export function verifierSecrets(racine, { exceptions = [] } = {}) {
  const problemes = [];
  let fichiers = 0, retenus = 0;
  // code de l'appli : affectation d'une valeur qui ressemble à une clé à un nom de secret
  const affectation = /\b(password|passwd|secret|api_?key|client_secret|private_?key|access_token|refresh_token)\b['"]?\s*[:=]\s*['"]([A-Za-z0-9+/_\-.=]{20,})['"]/gi;
  for (const f of fichiersDuDepot(racine)) {
    if (!estTexte(f) || f.startsWith('test/forge/donnees/') || f.startsWith('web/data/')) continue;
    fichiers++;
    const src = lire(racine, f);
    const trouves = [];
    for (const { nom, re, ignorer } of MOTIFS_SECRETS) { re.lastIndex = 0; for (const m of src.matchAll(re)) if (!ignorer?.(m)) trouves.push({ nom, i: m.index, texte: m[0] }); }
    if (!f.startsWith('test/') && /\.(m?js|cjs|sh|py|ya?ml)$/.test(f)) {
      affectation.lastIndex = 0;
      for (const m of src.matchAll(affectation)) if (/\d/.test(m[2]) && /[A-Za-z]/.test(m[2])) trouves.push({ nom: `valeur de ${m[1]}`, i: m.index, texte: m[0] });
    }
    for (const t of trouves) {
      if (exceptions.some((x) => x.fichier === f && t.texte.includes(x.contient))) { retenus++; continue; }
      problemes.push({ message: `secret possible (${t.nom}) : ${t.texte.slice(0, 24)}…`, ou: `${f}:${ligneDe(src, t.i)}` });
    }
  }
  const env = path.join(racine, 'deploy', '.env.example');
  if (fs.existsSync(env)) {
    const src = fs.readFileSync(env, 'utf8');
    for (const v of VARIABLES_SECRETES) {
      const m = new RegExp(`^${v}=(.*)$`, 'm').exec(src);
      if (m && m[1].trim()) problemes.push({ message: `deploy/.env.example donne une valeur à ${v} (un exemple reste vide)`, ou: `deploy/.env.example:${ligneDe(src, m.index)}` });
    }
  }
  return { ok: problemes.length === 0, chiffres: { fichiers, exceptions: retenus }, problemes };
}
