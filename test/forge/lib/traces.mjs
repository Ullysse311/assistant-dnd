// La Forge (QA1) : ce que chaque fichier de test vérifie réellement, relevé dans les tests eux-mêmes.
// Une « trace » relie un fichier de test (référence `unit:test/…/x.test.js` ou `e2e:test_x.py`) à une clé d'élément.
// Deux sources, sans jamais rattacher un élément à un test qui ne le touche pas :
//   - exécution : routes de l'API servies pendant `npm test` (test/forge/lib/traces-routes.mjs, fichier
//     forge-rapport/traces-unitaires.json écrit par le lanceur) ;
//   - lecture du test : noms d'outils et de prompts dans un test du connecteur, écrans ouverts par un scénario
//     (adresse « #/c/…/<vue> »), actions du moteur (« action: 'x' », « apply(s, 'x' », « do('x' »), types d'entrée
//     (« type: 'x' », « ?type=x »), modules éteints (« off: [...] », « setModules([...]) »), routes écrites en entier
//     (« /api/… » avec sa méthode). Règles générales, justifiées par le code du test : un scénario qui parcourt le
//     registre des vues (`__GDG.app.views`, test_visite.py) ouvre chaque écran ; un test qui compare les clés d'aide des
//     vrais guides en français et en anglais (`parseGuide` + `GUIDES`) vérifie chaque clé d'aide.
import fs from 'node:fs';
import path from 'node:path';

const echap = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lire = (racine, rel) => fs.readFileSync(path.join(racine, rel), 'utf8');

/** Fichiers de test : { unit: ['test/server/a.test.js', …], e2e: ['test_a.py', …] } (références sans préfixe). */
export function fichiersDeTest(racine) {
  const unit = [];
  for (const d of ['server', 'shared', 'web']) {
    const dir = path.join(racine, 'test', d);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.js')).sort()) unit.push(`test/${d}/${f}`);
  }
  const sc = path.join(racine, 'test', 'e2e', 'scenarios');
  const e2e = fs.existsSync(sc) ? fs.readdirSync(sc).filter((x) => /^test_.*\.py$/.test(x)).sort() : [];
  return { unit, e2e };
}

/** Une référence `unit:…` / `e2e:…` désigne-t-elle un fichier qui existe ? */
export function referenceExiste(racine, ref) {
  const m = /^(unit|e2e):(.+)$/.exec(ref);
  if (!m) return false;
  if (m[1] === 'unit') return /^test\/(server|shared|web|forge)\/[^/]+\.test\.m?js$/.test(m[2]) && fs.existsSync(path.join(racine, m[2]));
  return /^test_[\w-]+\.py$/.test(m[2]) && fs.existsSync(path.join(racine, 'test', 'e2e', 'scenarios', m[2]));
}

/** Gabarit d'une route (« /campaigns/:cid/entries/:id ») → expression qui reconnaît « /api/campaigns/{}/entries/{} ». */
function routeRe(chemin) {
  const segs = chemin.split('/').slice(1).map((s) => (s.startsWith(':') ? '[^/?#\\s]+' : echap(s)));
  return new RegExp(`^/api/${segs.join('/')}(?:[?#].*)?$`);
}

/** Chaînes du fichier qui commencent par /api/ (gabarits : « ${…} » remplacé par « {} »), avec la méthode écrite juste avant. */
function cheminsEcrits(src) {
  const out = [];
  const re = /(['"`])(\/api\/(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|(?!\1)[^\n\\])*?)\1/g;
  for (const m of src.matchAll(re)) {
    const avant = src.slice(Math.max(0, m.index - 40), m.index);
    const meth = /\.(get|post|put|patch|del|delete)\(\s*$/i.exec(avant)?.[1]?.toUpperCase();
    out.push({ chemin: m[2].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}'), methode: meth === 'DEL' ? 'DELETE' : meth || null });
  }
  return out;
}

/**
 * Traces lues dans les tests : Map<référence, Set<clé>>.
 * `inv` : résultat de inventaire() ; `fichiers` : fichiersDeTest() (par défaut ceux du dépôt).
 */
export function tracesStatiques(racine, inv, fichiers = fichiersDeTest(racine)) {
  const noms = (g) => inv.elements.filter((e) => e.genre === g).map((e) => e.id);
  const outils = noms('outil'), prompts = noms('prompt'), vues = noms('ecran'), actions = noms('action'), types = noms('type'), modules = noms('module'), aides = noms('aide');
  const wm = inv.elements.filter((e) => e.genre === 'module' && e.info?.wm).map((e) => e.id);
  const routes = inv.elements.filter((e) => e.genre === 'route').map((e) => { const [methode, chemin] = e.id.split(' '); return { cle: e.cle, methode, re: routeRe(chemin) }; });
  const out = new Map();
  const noter = (ref, cle) => { if (!out.has(ref)) out.set(ref, new Set()); out.get(ref).add(cle); };
  const cite = (src, nom) => new RegExp(`['"\`]${echap(nom)}['"\`]`).test(src);

  const commun = (ref, src) => {
    // outils et prompts : seulement dans un test qui parle au connecteur
    if (/callTool|mcpClient|buildServer|tools\/call|listTools/.test(src)) for (const n of outils) if (cite(src, n)) noter(ref, `outil:${n}`);
    if (/getPrompt|listPrompts|prompts\/get/.test(src)) for (const n of prompts) if (cite(src, n)) noter(ref, `prompt:${n}`);
    for (const n of types) if (new RegExp(`\\btype['"]?\\s*[:=]\\s*['"]${echap(n)}['"]|[?&]type=${echap(n)}\\b`).test(src)) noter(ref, `type:${n}`);
    // modules éteints dans le test
    const eteints = new Set();
    for (const m of src.matchAll(/\boff['"]?\s*[:=]\s*\[([^\]]*)\]|setModules\(\s*\[([^\]]*)\]/g)) for (const q of (m[1] ?? m[2]).matchAll(/['"]([\w-]+)['"]/g)) eteints.add(q[1]);
    if (/setModules\(\s*WM_MODULES|off['"]?\s*:\s*WM_MODULES/.test(src)) for (const n of wm) eteints.add(n);
    for (const n of modules) if (eteints.has(n)) noter(ref, `module:${n}`);
    if (/\bparseGuide\b/.test(src) && /\bGUIDES\b/.test(src) && /keys/.test(src)) for (const k of aides) noter(ref, `aide:${k}`);
  };

  for (const f of fichiers.unit) {
    const ref = `unit:${f}`;
    const src = lire(racine, f);
    commun(ref, src);
    for (const n of actions) {
      const q = `['"]${echap(n)}['"]`;
      if (new RegExp(`\\baction['"]?\\s*:\\s*${q}|\\bapply\\(\\s*[\\w.[\\]]+\\s*,\\s*${q}|\\bdo\\(\\s*${q}|\\bact\\([^,()]+,\\s*[^,()]+,\\s*${q}`).test(src)) noter(ref, `action:${n}`);
    }
    for (const c of cheminsEcrits(src)) {
      const cands = routes.filter((r) => r.re.test(c.chemin));
      const meths = new Set(cands.map((r) => r.methode));
      for (const r of cands) if ((c.methode && r.methode === c.methode) || (!c.methode && meths.size === 1)) noter(ref, r.cle);
    }
  }
  for (const f of fichiers.e2e) {
    const ref = `e2e:${f}`;
    const src = lire(racine, path.join('test', 'e2e', 'scenarios', f));
    commun(ref, src);
    if (/__GDG\.app\.views/.test(src)) for (const v of vues) noter(ref, `ecran:${v}`);
    for (const v of vues) {
      const id = echap(v);
      if (new RegExp(`#/(?:c/(?:\\{[^}]*\\}|[^/'"\\s{]+)/)?${id}(?=[/'"?\\s{}]|$)`, 'm').test(src) || new RegExp(`\\bgoto\\(\\s*\\w+\\s*,\\s*['"]${id}['"]`).test(src)) noter(ref, `ecran:${v}`);
    }
    for (const k of aides) if (new RegExp(`aide/(?:joueur|mj|connecteur|deploiement)/${echap(k)}(?=[/'"?\\s{}]|$)`, 'm').test(src)) noter(ref, `aide:${k}`);
  }
  return out;
}

/** Traces d'exécution gardées par le lanceur : { date, commit, fichiers: { 'test/server/x.test.js': ['GET /…'] } } → Map. */
export function tracesExecution(fichierJson) {
  const out = new Map();
  if (!fichierJson || !fs.existsSync(fichierJson)) return { traces: out, info: null };
  const j = JSON.parse(fs.readFileSync(fichierJson, 'utf8'));
  for (const [f, routes] of Object.entries(j.fichiers || {})) out.set(`unit:${f}`, new Set(routes.map((r) => `route:${r}`)));
  return { traces: out, info: { date: j.date || null, commit: j.commit || null, maj: j.maj || null, fichiers: Object.keys(j.fichiers || {}).length } };
}

/** Réunit les relevés bruts d'un passage (routes-<pid>.json) dans le fichier gardé, fichier de test par fichier de test. */
export function consignerTracesExecution(dossierBrut, fichierJson, { date = new Date().toISOString(), commit = null, complet = false } = {}) {
  // passage complet (npm test) : les relevés remplacent tout ; partiel (fichiers touchés) : ils remplacent ceux de ces fichiers
  const prec = !complet && fs.existsSync(fichierJson) ? JSON.parse(fs.readFileSync(fichierJson, 'utf8')) : { fichiers: {} };
  const neuf = {};
  if (fs.existsSync(dossierBrut)) {
    for (const f of fs.readdirSync(dossierBrut).filter((x) => /^routes-\d+\.json$/.test(x))) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dossierBrut, f), 'utf8'));
        neuf[j.fichier] = [...new Set([...(neuf[j.fichier] || []), ...j.routes])].sort();
      } catch { /* relevé illisible : ignoré */ }
    }
  }
  const fichiers = { ...prec.fichiers, ...neuf };
  fs.mkdirSync(path.dirname(fichierJson), { recursive: true });
  const entete = complet ? { date, commit } : { date: prec.date || null, commit: prec.commit || null, maj: date };
  fs.writeFileSync(fichierJson, JSON.stringify({ ...entete, fichiers }, null, 1));
  return Object.keys(neuf).length;
}

/** Réunion de plusieurs Map<référence, Set<clé>>. */
export function reunir(...cartes) {
  const out = new Map();
  for (const c of cartes) for (const [ref, cles] of c) { if (!out.has(ref)) out.set(ref, new Set()); for (const k of cles) out.get(ref).add(k); }
  return out;
}
