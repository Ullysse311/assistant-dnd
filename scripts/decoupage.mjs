// Découpage des textes et des feuilles de style par écran (3.0, chantier qa9-vitesse, UX13 « client trois fois plus
// léger ») : outils de scripts/build.mjs, sans dépendance, testés par test/web/decoupage.test.js.
//
// Le JavaScript est déjà découpé par esbuild (scripts/paquets.mjs) : le socle (coquille et écrans publics), le noyau de
// campagne (écrans ordinaires, chargé après la connexion) et un morceau par vue à la demande. Ici, on range dans les
// mêmes « zones » ce qui suivait jusque-là en un seul bloc :
// - les textes d'interface : chaque clé va dans la zone des fichiers qui la lisent (en toutes lettres, par un préfixe
//   `wiki.type.${t}` / 'pr.opt.' + n, ou par une base complétée par une aide, comme le test des clés orphelines) ; une
//   clé lue par le socle, ou que l'on ne retrouve nulle part, reste dans le socle (prudence : jamais de clé brute) ; une
//   clé lue par plusieurs vues à la demande va au noyau ;
// - les feuilles de style de src/styles : une feuille ne quitte la feuille commune (app.css) que si CHACUNE de ses
//   règles vise une classe qui lui est propre (absente de base.css et des autres feuilles restées communes) et que ces
//   classes ne sont écrites que par du code du noyau (→ feuille du noyau) ou d'une seule vue à la demande (→ feuille de
//   la vue). Le reste (règles globales, variables, classes du socle, classes introuvables) reste dans app.css. Ainsi une
//   feuille ajoutée par un autre chantier est rangée sans qu'on la connaisse, et au pire reste commune ;
// - les thèmes : un fichier par thème (ou par famille de thèmes : chaque fichier de src/themes déclare ses classes
//   .theme-<id>), chargé selon le thème actif ; le thème de web/index.html (le premier affiché) reste dans app.css.
import path from 'node:path';
import { ANCIENS_THEMES } from '../shared/apparences.js';

/** Zone d'un fichier source : 'socle', 'noyau' ou l'identifiant d'une vue à la demande. */
export const SOCLE = 'socle';
export const NOYAU = 'noyau';

/**
 * Zones des fichiers sources d'après la carte d'esbuild et l'analyse des paquets (analyser() de paquets.mjs).
 * Rend Map(fichier source relatif à root, séparateur « / ») → Set de zones. Un morceau chargé par import() depuis le
 * code (montée de niveau, création guidée…) compte pour le noyau : c'est le noyau qui le demande.
 */
export function zonesDesFichiers(metafile, { dist, root = process.cwd(), pk }) {
  const rel = (k) => path.relative(dist, path.resolve(root, k)).split(path.sep).join('/');
  const src = (k) => path.relative(root, path.resolve(root, k)).split(path.sep).join('/');
  const socle = new Set([pk.entry, ...pk.preload]);
  const noyau = new Set(pk.noyau?.files || []);
  const parVue = new Map(); // morceau → vues
  for (const l of pk.lazy || []) for (const f of [l.file, ...(l.files || [])]) {
    if (!parVue.has(f)) parVue.set(f, new Set());
    parVue.get(f).add(l.id);
  }
  // 4.0 (finitions-b) : un morceau chargé par import() (création guidée, montée de niveau ouvertes depuis la fiche) compte
  // aussi pour le noyau, même quand une vue l'importe directement (Mes sorts) ; ses imports directs aussi. Sinon ses textes
  // n'arrivaient qu'avec cette vue, et la feuille ouverte avant gardait une clé brute (titre « g2.cr.title » sur téléphone).
  const vues = new Set((pk.lazy || []).map((l) => l.file));
  const charges = new Set();
  const pile = [];
  for (const v of Object.values(metafile.outputs)) {
    for (const im of v.imports || []) if (im.kind === 'dynamic-import' && !im.external && !vues.has(rel(im.path))) pile.push(rel(im.path));
  }
  const parRel = new Map(Object.entries(metafile.outputs).map(([k, v]) => [rel(k), v]));
  while (pile.length) {
    const r = pile.pop();
    if (charges.has(r) || vues.has(r)) continue;
    charges.add(r);
    for (const im of parRel.get(r)?.imports || []) if (im.kind === 'import-statement' && !im.external) pile.push(rel(im.path));
  }
  const zones = new Map();
  const add = (f, z) => { if (!zones.has(f)) zones.set(f, new Set()); zones.get(f).add(z); };
  for (const [k, v] of Object.entries(metafile.outputs)) {
    if (k.endsWith('.map')) continue;
    const r = rel(k);
    const z = socle.has(r) ? [SOCLE] : noyau.has(r) ? [NOYAU] : parVue.has(r) ? [...parVue.get(r), ...(charges.has(r) ? [NOYAU] : [])] : [NOYAU];
    for (const input of Object.keys(v.inputs || {})) for (const x of z) add(src(input), x);
  }
  return zones;
}

/** Zone retenue pour un ensemble de zones d'usage : le socle l'emporte, puis le noyau, puis une seule vue. */
export function zoneRetenue(usages) {
  if (!usages || !usages.size) return SOCLE;
  if (usages.has(SOCLE)) return SOCLE;
  if (usages.has(NOYAU) || usages.size > 1) return NOYAU;
  return [...usages][0];
}

/** Lectures de clés dans un source : clés en toutes lettres, préfixes de clés construites, comme test/web/revue-interface. */
export function lecturesDeCles(source) {
  const literal = new Set([...source.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)+)['"`]/g)].map((m) => m[1]));
  const prefixes = [
    ...[...source.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]*)+)['"`]\s*\+/g)].map((m) => m[1]),
    ...[...source.matchAll(/`([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)*[._-]?)\$\{/g)].map((m) => m[1]),
  ].filter((p) => p.includes('.'));
  return { literal, prefixes };
}

/** La clé est-elle lue par ces lectures ? (en toutes lettres, base complétée par une aide, préfixe ; variante « .touch ») */
export function lit(lectures, cle) {
  const k = cle.endsWith('.touch') ? cle.slice(0, -'.touch'.length) : cle;
  if (lectures.literal.has(k)) return true;
  const i = k.lastIndexOf('.');
  if (i > 0 && lectures.literal.has(k.slice(0, i))) return true;
  return lectures.prefixes.some((p) => k.startsWith(p));
}

/**
 * Range les clés d'un dictionnaire par zone. sources : Map(fichier → texte) ; zones : Map(fichier → Set). Rend
 * { zoneDe: Map(clé → zone), parZone: Map(zone → [clés]) }.
 */
export function rangerTextes(cles, sources, zones) {
  // index global : clé écrite en toutes lettres → zones ; préfixe → zones (9 000 clés × 500 fichiers : on n'itère
  // qu'une fois sur les fichiers)
  const litterales = new Map();
  const prefixes = new Map();
  const ajouter = (m, k, z) => { if (!m.has(k)) m.set(k, new Set()); for (const x of z) m.get(k).add(x); };
  for (const [f, txt] of sources) {
    const z = zones.get(f) || new Set([SOCLE]);
    const l = lecturesDeCles(txt);
    for (const k of l.literal) ajouter(litterales, k, z);
    for (const p of l.prefixes) ajouter(prefixes, p, z);
  }
  const listePrefixes = [...prefixes];
  const zoneDe = new Map();
  const parZone = new Map();
  for (const cle of cles) {
    const k = cle.endsWith('.touch') ? cle.slice(0, -'.touch'.length) : cle;
    const usages = new Set();
    const i = k.lastIndexOf('.');
    for (const x of litterales.get(k) || []) usages.add(x);
    if (i > 0) for (const x of litterales.get(k.slice(0, i)) || []) usages.add(x);
    for (const [p, z] of listePrefixes) if (k.startsWith(p)) for (const x of z) usages.add(x);
    const zone = zoneRetenue(usages);
    zoneDe.set(cle, zone);
    if (!parZone.has(zone)) parZone.set(zone, []);
    parZone.get(zone).push(cle);
  }
  return { zoneDe, parZone };
}

// ---------------------------------------------------------------------------------------------------- feuilles de style

/** Retire les commentaires d'une feuille. */
const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Classes citées par une feuille (sélecteurs et contenu). */
export function classesDe(css) {
  return new Set([...sansCommentaires(css).replace(/url\([^)]*\)/g, '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
}

/**
 * Sélecteurs des règles de style d'une feuille (les blocs @media/@supports/@container sont parcourus ; @keyframes,
 * @font-face, @property, @page ne portent pas de sélecteur de page). Rend [{ selecteur }] ; un bloc @ inconnu rend
 * { global: true } (on ne sait pas ce qu'il touche : la feuille reste commune).
 */
export function reglesDe(css) {
  const s = sansCommentaires(css);
  const out = [];
  let i = 0;
  const lireBloc = (debut) => { // rend l'indice après l'accolade fermante correspondante
    let n = 0;
    for (let j = debut; j < s.length; j++) {
      if (s[j] === '{') n++;
      else if (s[j] === '}') { n--; if (n === 0) return j + 1; }
    }
    return s.length;
  };
  const parcourir = (fin) => {
    while (i < fin) {
      const o = s.indexOf('{', i);
      const c = s.indexOf('}', i);
      if (o < 0 || o >= fin || (c >= 0 && c < o)) { i = c >= 0 && c < fin ? c + 1 : fin; continue; }
      const tete = s.slice(i, o).trim();
      if (tete.startsWith('@')) {
        const nom = /^@([\w-]+)/.exec(tete)?.[1] || '';
        if (['media', 'supports', 'container', 'layer', 'scope'].includes(nom)) {
          const finBloc = lireBloc(o);
          i = o + 1;
          parcourir(finBloc - 1);
          i = finBloc;
          continue;
        }
        if (!['keyframes', 'font-face', 'property', 'page', 'counter-style'].includes(nom)) out.push({ global: true, selecteur: tete });
        i = lireBloc(o);
        continue;
      }
      // @import ou @charset sur une ligne (sans bloc) : rien à ranger
      out.push({ selecteur: tete.replace(/^@[\w-]+[^;]*;\s*/g, '') });
      i = lireBloc(o);
    }
  };
  parcourir(s.length);
  return out;
}

/** Découpe une liste de sélecteurs à la virgule (hors parenthèses : :is(a, b)). */
export function partiesDuSelecteur(sel) {
  const out = [];
  let n = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') n++;
    if (ch === ')') n--;
    if (ch === ',' && n === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Range les feuilles de src/styles par zone. feuilles : [{ nom, css }] ; base : texte de base.css ; sources :
 * Map(fichier → texte) ; zones : Map(fichier → Set). Rend Map(nom → zone) (socle = reste dans app.css).
 */
export function rangerStyles(feuilles, base, sources, zones, vues = new Map()) {
  const classesBase = classesDe(base);
  const index = [...sources].map(([f, txt]) => ({ z: zones.get(f) || new Set([SOCLE]), txt }));
  const esc = (x) => x.replace(/[-]/g, '\\-');
  const usagesDe = (cls) => {
    const re = new RegExp(`(^|[^\\w-])${esc(cls)}($|[^\\w-])`);
    const u = new Set();
    for (const { z, txt } of index) if (re.test(txt)) for (const x of z) u.add(x);
    if (u.size) return u;
    // classe construite (`dj-st-${statut}`, 'rg-d' + n) : le plus long préfixe écrit avant une substitution ou un « + »
    const morceaux = cls.split('-');
    for (let i = morceaux.length - 1; i >= 1; i--) {
      const pre = morceaux.slice(0, i).join('-');
      for (const p of [`${pre}-`, pre]) {
        const rp = new RegExp(`(^|[^\\w-])${esc(p)}(\\$\\{|['"]\\s*\\+)`);
        for (const { z, txt } of index) if (rp.test(txt)) for (const x of z) u.add(x);
        if (u.size) return u;
      }
    }
    return u;
  };
  const cacheUsages = new Map();
  // .view-<id> : posée par core/app.js autour de chaque écran (« view-${id} ») ; sa zone est celle de la vue
  const usages = (cls) => {
    if (!cacheUsages.has(cls)) {
      const v = /^view-(.+)$/.exec(cls);
      cacheUsages.set(cls, v && vues.has(v[1]) ? new Set([vues.get(v[1])]) : usagesDe(cls));
    }
    return cacheUsages.get(cls);
  };
  const res = new Map();
  for (const { nom, css } of feuilles) {
    const regles = reglesDe(css);
    let zone = null;
    if (!regles.length || regles.some((r) => r.global)) { res.set(nom, SOCLE); continue; }
    let commune = false;
    for (const r of regles) {
      for (const partie of partiesDuSelecteur(r.selecteur)) {
        // classes exigées : celles du sélecteur hors :not()/:is()/:where()/:has() (qui n'exigent pas leur présence)
        let exige = partie;
        for (let prev = ''; prev !== exige;) { prev = exige; exige = exige.replace(/:(?:not|is|where|has|matches|-webkit-any)\([^()]*\)/g, ''); }
        const cls = [...classesDe(exige)].filter((c) => !classesBase.has(c));
        // une partie sans classe propre (balise, attribut, :root, classe de base.css) peut toucher tout écran
        if (!cls.length) { commune = true; break; }
        // la partie ne s'applique que si TOUTES ses classes sont là : il suffit qu'une d'elles soit propre à une zone
        const zonesPartie = cls.map((c) => zoneRetenue(usages(c)));
        const meilleure = zonesPartie.find((z) => z !== SOCLE && z !== NOYAU) || zonesPartie.find((z) => z === NOYAU) || SOCLE;
        if (meilleure === SOCLE) { commune = true; break; }
        zone = zone === null ? meilleure : zone === meilleure ? zone : NOYAU;
      }
      if (commune) break;
    }
    res.set(nom, commune || zone === null ? SOCLE : zone);
  }
  return res;
}

/**
 * Thèmes déclarés par un fichier de src/themes : identifiants des classes .theme-<id> qu'il définit (un fichier par
 * thème, ou par famille). Les classes d'un autre thème seulement citées (« :not(.theme-x) ») comptent aussi : le
 * fichier sera chargé pour chacun d'eux, ce qui ne coûte que quelques kilo-octets.
 */
export function themesDe(css) {
  return [...new Set([...sansCommentaires(css).matchAll(/\.theme-([a-z0-9][\w-]*)/g)].map((m) => m[1]))].sort();
}

/**
 * Vrai si un fichier de src/themes porte des règles qui valent sans classe de thème : un sélecteur sans « .theme- »
 * (« :where(:root), .theme-clair { … } » de clair.css donne les valeurs par défaut de tous les thèmes). Un tel fichier
 * reste dans app.css, à sa place après base.css, quel que soit le thème choisi : chargé avec son seul thème, les autres
 * perdraient ces valeurs (bande sous l'en-tête de 1 px devenue 6 px dans Atlas, vu aux captures avant/après).
 * Les blocs @media / @supports / @layer sont parcourus ; @font-face, @keyframes et @property ne comptent pas.
 */
export function aDesReglesCommunes(css) {
  const s = sansCommentaires(css);
  let i = 0;
  const bloc = () => { // parcourt des règles jusqu'à « } » (ou la fin) ; vrai dès qu'un sélecteur se passe de thème
    while (i < s.length) {
      const o = s.indexOf('{', i), f = s.indexOf('}', i);
      if (f !== -1 && (o === -1 || f < o)) { i = f + 1; return false; }
      if (o === -1) return false;
      const tete = s.slice(i, o).split(';').pop().trim(); // « @import …; » avant la règle ne compte pas
      i = o + 1;
      if (/^@(media|supports|layer|container|document)\b/i.test(tete)) { if (bloc()) return true; continue; }
      if (tete.startsWith('@')) { sauter(); continue; }
      if (tete && tete.split(',').some((sel) => !/\.theme-[a-z0-9]/.test(sel))) return true;
      sauter();
    }
    return false;
  };
  const sauter = () => { let n = 1; while (i < s.length && n) { const c = s[i++]; if (c === '{') n++; else if (c === '}') n--; } };
  return bloc();
}

/** Thème affiché avant tout réglage : la classe theme-<id> de <html> dans web/index.html. */
export function themeParDefaut(html) {
  return /<html[^>]*class="[^"]*\btheme-([\w-]+)/.exec(html)?.[1] || null;
}

/** Manifeste des paquets glissé dans dist/index.html (lu par web/src/core/paquets.js, sans requête de plus). */
export function manifesteHtml(html, manifeste) {
  const json = JSON.stringify(manifeste).replace(/</g, '\\u003c');
  const tag = '<script type="application/json" id="gdg-paquets">';
  const sans = html.replace(/\n?<script type="application\/json" id="gdg-paquets">[\s\S]*?<\/script>/, '');
  return sans.replace('</head>', `${tag}${json}</script>\n</head>`);
}

/**
 * Amorce (3.0, UX13) : petit script classique (async) placé en tête de index.html. Il arrive bien avant le socle et lance
 * tout de suite GET /api/me et les textes du socle dans la langue de l'appareil (même règle que core/app.js : gdg.lang,
 * sinon la langue du navigateur) ; quand une session est probable (même règle que core/app.js : dernière visite
 * connectée, ou adresse d'un écran non public), il précharge aussi le noyau de campagne (modules, feuille, textes).
 * L'appli reprend ces réponses au démarrage (window.__gdgAmorce, lu par core/api.js et core/i18n.js) : un aller-retour
 * de moins avant l'écran de connexion, et le noyau qui arrive avec le socle au lieu de l'attendre.
 * Rien n'est lancé dans la démo (?mock : faux serveur) ni si l'appli a déjà démarré (module venu du cache avant lui).
 * VP11 (« plus aucun écran blanc ») : elle pose aussi le thème que l'appli va prendre (celui de l'appareil, gdg.device,
 * quand une session est probable ; sinon, comme pour « Automatique », celui du mode clair/sombre du système : même règle
 * que core/theme.js et core/prefs.js) avant le premier affichage de l'appli : sa feuille est
 * demandée tout de suite et la classe theme-<id> posée dès qu'elle est appliquée (jamais de page aux couleurs d'aucun
 * thème) ; un appareil en thème sombre ne voit plus le Registre clair en attendant l'appli. Ceci, même en démo.
 * @param {Record<string, string>} textesSocle { langue: fichier des textes du socle sous dist/ }
 * @param {{ js?: string[], css?: string[], textes?: Record<string, string>, publics?: string[] }} [noyau]
 * @param {{ fichiers?: Record<string, string[]>, rangs?: Record<string, number>, auto?: { light: string, dark: string } | null }} [themes]
 *   fichiers : thème → ses feuilles (vide : dans app.css) ; rangs : rang de chaque feuille (core/paquets.js) ; auto : thèmes
 *   du mode « Automatique »
 */
/* 3.2 (lot 9, VP44) : runes du chargement lent, dessinées dans le dépôt (traits de l'alphabet runique ancien, domaine
   public) ; tracées trois fois (moins de 5 s) puis fixes ; fixes d'emblée avec les animations réduites ou coupées. */
const RUNES = ['M12 2v28M12 9l8-6M12 16l8-6', 'M6 2v28M18 2v28M6 9l12 9', 'M12 2v28M4 9l8 8 8-8', 'M4 3l16 26M20 3L4 29', 'M12 2v28M12 9l7 6-7 6'];
const RUNES_CSS = '.booting[data-runes] .skel{display:none}'
  + '.gdg-runes{display:flex;justify-content:center;gap:14px;margin:28vh auto 14px;color:var(--brand,#2f4a6d)}'
  + '.gdg-runes svg{width:24px;height:32px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
  + '[data-runes=anime] .gdg-runes path{stroke-dasharray:64;stroke-dashoffset:64;animation:gdg-rune 1.2s ease-in-out 3 alternate forwards}'
  + '[data-runes=anime] .gdg-runes svg:nth-child(2) path{animation-delay:.15s}[data-runes=anime] .gdg-runes svg:nth-child(3) path{animation-delay:.3s}'
  + '[data-runes=anime] .gdg-runes svg:nth-child(4) path{animation-delay:.45s}[data-runes=anime] .gdg-runes svg:nth-child(5) path{animation-delay:.6s}'
  + '@keyframes gdg-rune{to{stroke-dashoffset:0}}'
  + '.gdg-cit{max-width:30rem;margin:0 auto;padding:0 16px;text-align:center;font-style:italic;line-height:1.4;color:var(--ink,#222)}'
  + '.gdg-cit small{display:block;font-style:normal;margin-top:4px}'
  + '@media (prefers-reduced-motion:reduce){.gdg-runes path{animation:none!important;stroke-dashoffset:0!important}}';

/** Anciens thèmes sombres (3.x) : l'amorce les pose en mode nuit avant que l'appli ne traduise le thème. */
const SOMBRES = Object.entries(ANCIENS_THEMES).filter(([, t]) => t.sombre).map(([id]) => id);
export function amorceCode(textesSocle, noyau = {}, themes = {}) {
  const N = { js: noyau.js || [], css: noyau.css || [], textes: noyau.textes || {} };
  const publics = (noyau.publics || []).map((id) => id.replace(/[^\w-]/g, '')).filter(Boolean);
  const fichiers = themes.fichiers || {};
  const TH = {
    m: fichiers,
    r: Object.fromEntries(Object.entries(themes.rangs || {}).filter(([f]) => Object.values(fichiers).some((l) => l.includes(f)))),
    a: themes.auto && fichiers[themes.auto.light] && fichiers[themes.auto.dark] ? themes.auto : null,
  };
  return `/* Grimoire de la Guilde : amorce (scripts/decoupage.mjs) */
(function () {
  var RUNES = ${JSON.stringify(RUNES)};
  var w = window, d = document, T = ${JSON.stringify(textesSocle)}, N = ${JSON.stringify(N)}, TH = ${JSON.stringify(TH)}, l = null, i, s, ls, h, sess = false;
  if (w.__gdgBoot || w.__gdgAmorce) return;
  try { theme(); } catch (e) { /* l'appli posera le thème */ }
  try { apparence(); } catch (e) { /* l'appli posera l'apparence */ }
  // 4.0 (socle-v4) : mode jour ou nuit, accent, matière, densité et contraste de l'appareil posés avant le premier affichage
  // (core/theme.js les reprend ensuite d'après les préférences du compte) ; anciens thèmes sombres : nuit
  function apparence() {
    var dv = null, lk, root = d.documentElement, m, sombre = !!(w.matchMedia && w.matchMedia('(prefers-color-scheme: dark)').matches), h = new Date().getHours();
    try { dv = JSON.parse(localStorage.getItem('gdg.device')); } catch (x) { /* stockage indisponible */ }
    if (w.__gdgTheme) return;
    lk = dv && dv.look && typeof dv.look === 'object' ? dv.look : null;
    m = lk ? lk.mode : (dv && dv.theme && dv.theme !== 'auto' ? (${JSON.stringify(SOMBRES)}.indexOf(dv.theme) >= 0 ? 'nuit' : 'jour') : 'systeme');
    if (m === 'horaire') m = lk && lk.heures && (lk.heures[0] > lk.heures[1] ? (h >= lk.heures[0] || h < lk.heures[1]) : (h >= lk.heures[0] && h < lk.heures[1])) ? 'nuit' : 'jour';
    if (m !== 'jour' && m !== 'nuit') m = sombre ? 'nuit' : 'jour';
    try { if (localStorage.getItem('gdg.ambient') === 'night') m = 'nuit'; } catch (x) { /* ambiance de nuit : le mode nuit */ }
    root.setAttribute('data-mode', m);
    if (lk && /^[a-z-]+$/.test(lk.accent || '')) root.setAttribute('data-accent', lk.accent);
    if (lk && lk.matiere >= 0 && lk.matiere <= 3) root.setAttribute('data-matiere', String(lk.matiere));
    if (lk && /^(compacte|normale|aeree)$/.test(lk.densite || '')) root.setAttribute('data-densite', lk.densite);
    if (lk && lk.contraste === 'fort') root.setAttribute('data-contraste', 'fort');
  }
  function theme() {
    var dv = null, id, fs, reste, root = d.documentElement, ancre, k, e, connu = false;
    try { dv = JSON.parse(localStorage.getItem('gdg.device')); connu = !!JSON.parse(localStorage.getItem('gdg.session')); } catch (x) { /* stockage indisponible */ }
    // sans session probable, l'écran de connexion suit le mode « Automatique » (préférences par défaut de core/prefs.js)
    id = connu && dv && dv.theme;
    if ((!id || id === 'auto' || !TH.m[id]) && TH.a) id = w.matchMedia && w.matchMedia('(prefers-color-scheme: dark)').matches ? TH.a.dark : TH.a.light;
    if (!id || !TH.m[id] || root.classList.contains('theme-' + id)) return;
    fs = TH.m[id]; reste = fs.length;
    function poser() {
      if (w.__gdgTheme) return; // l'appli a déjà choisi
      for (k = root.classList.length - 1; k >= 0; k--) if (/^theme-/.test(root.classList[k])) root.classList.remove(root.classList[k]);
      root.classList.add('theme-' + id);
    }
    if (!reste) { poser(); return; }
    for (i = 0; i < fs.length; i++) {
      if (d.querySelector('link[data-paquet="' + fs[i] + '"]')) { reste--; continue; }
      e = d.createElement('link'); e.rel = 'stylesheet'; e.href = 'dist/' + fs[i];
      e.setAttribute('data-paquet', fs[i]); e.setAttribute('data-rang', String(TH.r[fs[i]] || 0));
      e.onload = function () { if (--reste === 0) poser(); };
      e.onerror = function () { if (this.parentNode) this.parentNode.removeChild(this); }; // l'appli réessaiera
      // après app.css (thèmes en dernier, comme core/paquets.js) ; app.css pas encore lue : en fin de tête
      ancre = d.querySelectorAll('link[data-paquet]'); ancre = ancre.length ? ancre[ancre.length - 1] : d.querySelector('link[rel="stylesheet"][href$="app.css"]');
      if (ancre && ancre.parentNode) ancre.parentNode.insertBefore(e, ancre.nextSibling); else d.head.appendChild(e);
    }
    if (!reste) poser();
  }
  // 3.2 (lot 9, VP44) : chargement qui traîne (plus de 0,4 s) : runes qui se tracent et citation de la campagne (gardée
  // par la couverture, seulement si une session est probable) ; rien si l'appli a déjà dessiné son premier écran
  if (w.setTimeout) w.setTimeout(runes, 400);
  function runes() {
    try {
      var b = d.querySelector('#view > .booting'), c = null, dv = null, fixe, st, p, q, sm, k, svg = '';
      if (!b || b.getAttribute('data-runes')) return;
      try { if (JSON.parse(localStorage.getItem('gdg.session'))) c = JSON.parse(localStorage.getItem('gdg.citation')); dv = JSON.parse(localStorage.getItem('gdg.device')); } catch (x) { /* stockage indisponible */ }
      fixe = !!(dv && (dv.motion === 'none' || dv.motion === 'reduced')) || !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
      b.setAttribute('data-runes', fixe ? 'fixe' : 'anime');
      st = d.createElement('style');
      st.textContent = ${JSON.stringify(RUNES_CSS)};
      b.appendChild(st);
      for (k = 0; k < RUNES.length; k++) svg += '<svg viewBox="0 0 24 32"><path d="' + RUNES[k] + '"/></svg>';
      p = d.createElement('div'); p.className = 'gdg-runes'; p.setAttribute('aria-hidden', 'true'); p.innerHTML = svg;
      b.appendChild(p);
      if (c && c.q) {
        q = d.createElement('p'); q.className = 'gdg-cit'; q.textContent = String(c.q).slice(0, 240);
        if (c.author) { sm = d.createElement('small'); sm.textContent = String(c.author).slice(0, 80); q.appendChild(sm); }
        b.appendChild(q);
      }
      w.__gdgRunes = { at: Date.now(), fixe: fixe, citation: !!(c && c.q) };
    } catch (e) { /* l'appli arrive de toute façon */ }
  }
  if (/[?&]mock(=|&|$)/.test(location.search) || typeof fetch !== 'function') return;
  try { l = JSON.parse(localStorage.getItem('gdg.lang')); sess = !!JSON.parse(localStorage.getItem('gdg.session')); } catch (e) { /* stockage indisponible */ }
  if (!T[l]) {
    l = 'fr'; ls = navigator.languages || [navigator.language || 'fr'];
    for (i = 0; i < ls.length; i++) { s = String(ls[i]).slice(0, 2).toLowerCase(); if (T[s]) { l = s; break; } }
  }
  var a = { lang: l, pret: {}, me: fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }) };
  a.me.catch(function () {});
  function texte(f) { if (f) { a.pret['dist/' + f] = fetch('dist/' + f); a.pret['dist/' + f].catch(function () {}); } }
  function lien(rel, f, as) { var e = d.createElement('link'); e.rel = rel; e.href = 'dist/' + f; if (as) e.as = as; d.head.appendChild(e); }
  texte(T[l]);
  h = String(location.hash || '').replace(/^#\\/?/, '').split(/[/?]/)[0];
  if (sess || (h && !/^(${publics.join('|') || '-'})$/.test(h))) {
    for (i = 0; i < N.js.length; i++) lien('modulepreload', N.js[i]);
    for (i = 0; i < N.css.length; i++) lien('preload', N.css[i], 'style');
    texte(N.textes[l]);
  }
  w.__gdgAmorce = a;
})();
`;
}

/**
 * Place la balise de l'amorce en tête de page, juste après le titre : demandée avant les polices et les feuilles (en
 * HTTP/1.1, six connexions par serveur : elle ne doit pas attendre derrière elles) ; async, elle ne bloque rien.
 * Remplace celle d'un assemblage précédent.
 */
export function amorceHtml(html, fichier, prefix = 'dist/') {
  const sans = html.replace(/<script src="[^"]*amorce-[^"]*" async><\/script>\n?/, '');
  const ancre = sans.match(/<\/title>\n?/);
  if (!ancre) throw new Error('index.html : balise <title> introuvable.');
  const at = ancre.index + ancre[0].length;
  return `${sans.slice(0, at)}<script src="${prefix}${fichier}" async></script>\n${sans.slice(at)}`;
}
