/* Traductions et termes de jeu.
   - t('clé', {vars}) : texte d'interface (dictionnaires plats src/i18n/fr.js et en.js, mêmes clés). {nom} est
     remplacé ; une valeur { one, other } est un pluriel choisi avec vars.n (Intl.PluralRules). Renvoie du TEXTE ;
     dans du HTML, utiliser th() (résultat échappé).
   - term(en, fr) : terme de jeu (règles, sorts, états, classes…). Interface en anglais : l'anglais seul.
     Interface en français : selon la préférence termsStyle — 'bilingual' (défaut) « <b>Cunning Action</b> (Ruse) »,
     'french' « Ruse », 'english' « Cunning Action ». Renvoie du HTML échappé ; termText() la version texte.
     srdTerm(obj) pour une donnée SRD ({ n | name | en, fr }).
   - fmtDate / fmtNum / fmtRel : formats fr-FR ou en-GB. setLang() met à jour <html lang> et redessine. */
import { esc } from './util.js';
import { manifeste, texteDe } from './paquets.js';

/* global __BUILD__ */
// Dictionnaires chargés à la demande : seule la langue utilisée est téléchargée (/lang/<langue>.json, copie de
// dist/i18n-<langue>.json assemblé par scripts/build.mjs à partir de src/i18n/fr.js, en.js et des morceaux src/i18n/parts/*.js).
// Chemin hors de /dist : les service workers des versions précédentes (1.x, 2.0.0) ne l'interceptent pas et ne peuvent pas
// servir à cette appli le dictionnaire d'une autre version.
const fr = {};
const en = {};
export const DICTS = { fr, en };
const loading = {};
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
/** Version de l'appli qui a produit chaque dictionnaire chargé (clé __build du fichier). */
const dictBuilds = {};
/** Vrai si un dictionnaire chargé vient d'une autre version que ce programme (mise à jour en cours) : main.js recharge alors la page une fois. */
export const staleDict = () => BUILD !== 'dev' && Object.values(dictBuilds).some((b) => b && b !== BUILD);
/** Réponse déjà demandée par l'amorce (scripts/decoupage.mjs) pour ce fichier, une seule fois ; sinon une vraie requête. */
function fetchAmorce(url) {
  const a = typeof window !== 'undefined' ? window.__gdgAmorce : null;
  const p = a?.pret?.[url];
  if (p) { delete a.pret[url]; return p.catch(() => fetch(url)); }
  return fetch(url);
}
const get = (url) => fetchAmorce(url).then((r) => {
  if (!r.ok) throw new Error(String(r.status));
  // aussi dans le cache de la coquille (celui du service worker de cette version) : l'appli redémarre hors ligne
  // dans la bonne langue, même si le service worker ne contrôlait pas encore la page
  try { if (typeof caches !== 'undefined') { const copy = r.clone(); caches.open(`gdg-shell-${BUILD}`).then((c) => c.put(url, copy)).catch(() => {}); } } catch (e) { /* navigation privée */ }
  return r.json();
});
/* 3.0 (UX13) : textes par zone. Le manifeste des paquets (core/paquets.js) donne, pour chaque langue, un fichier par zone :
   « socle » (connexion, coquille), « noyau » (écrans de campagne ordinaires) et une par vue à la demande. L'appli ne
   charge que les zones demandées (wantTexts : le noyau à la connexion, une vue à sa première ouverture), dans la langue
   affichée ; changer de langue charge les mêmes zones dans l'autre. Une clé introuvable alors que tout n'est pas chargé
   (ce qui ne devrait pas arriver : scripts/decoupage.mjs range les clés d'après le code) fait venir le dictionnaire
   complet (/lang/<langue>.json), puis l'écran se redessine : jamais de clé brute qui reste. */
const wanted = new Set(['socle']);
const partsOf = { fr: new Set(), en: new Set() };
const partLoading = {};
const split = () => !!manifeste()?.textes;
function loadPart(L, z) {
  const url = texteDe(L, z);
  if (!url || partsOf[L].has(z)) return Promise.resolve();
  const k = `${L}:${z}`;
  if (!partLoading[k]) {
    partLoading[k] = get(url).then((d) => { Object.assign(DICTS[L], d || {}); partsOf[L].add(z); })
      .catch((e) => { partLoading[k] = null; throw e; });
  }
  return partLoading[k];
}
/** Toutes les zones demandées sont-elles là dans cette langue ? */
const ready = (L) => (split() ? [...wanted].every((z) => partsOf[L].has(z) || !texteDe(L, z)) || full[L] : Object.keys(DICTS[L]).length > 0);
/** 4.0 (poids-3) : zone demandée avant le choix de la langue (écran public à la demande ouvert d'un lien, core/app.js
 *  boot) : loadLang la charge avec les textes du socle, dans la langue choisie, sans requête dans une autre. */
export const annoncerTextes = (z) => { wanted.add(z); };
/** Demande les textes d'une zone (noyau, vue) : chargés dans la langue affichée (et dans les autres déjà ouvertes). */
export function wantTexts(z) {
  wanted.add(z);
  if (!split()) return Promise.resolve();
  // seule la langue affichée est exigée (hors ligne, l'autre langue peut manquer : elle viendra au besoin)
  const enLigne = typeof navigator === 'undefined' || navigator.onLine !== false;
  return Promise.all(LANGS.filter((L) => L === lang || (partsOf[L].size && enLigne)).map((L) => (L === lang ? loadPart(L, z) : loadPart(L, z).catch(() => {}))));
}
/** 4.0 (poids-3) : zone de textes d'un morceau chargé au geste (chemin sous web/src : « views/_g1-flows.js »), comme
 *  zoneAuGeste de scripts/decoupage.mjs. Sans texte propre (zone absente du manifeste), rien à charger. */
export const zoneAuGeste = (chemin) => `geste:${chemin}`;
/**
 * Charge un morceau au geste (parcours de la fiche, module du tableau de bord…) avec ses textes : le module, une fois les
 * deux arrivés. À écrire sur une ligne, « chargerAuGeste('views/_x.js', () => import('./_x.js')) » : l'assemblage
 * (scripts/decoupage.mjs morceauxAuGeste) y lit le morceau et range ses textes avec lui ; tout autre import() du même
 * module est refusé. Échec (hors ligne sans copie) : promesse rejetée, comme le morceau lui-même.
 */
export function chargerAuGeste(chemin, charger) {
  return Promise.all([charger(), wantTexts(zoneAuGeste(chemin))]).then(([m]) => m);
}
/** Note la langue pour le service worker (il met de côté les textes de cette langue à son installation, web/sw.js). */
function noteLang(l) {
  try { if (typeof caches !== 'undefined') caches.open('gdg-data-v1').then((c) => c.put('/__gdg-lang', new Response(l, { headers: { 'Content-Type': 'text/plain' } }))).catch(() => {}); } catch (e) { /* navigation privée */ }
}
/** Précharge au calme les textes de toutes les zones de la langue affichée (hors ligne : un écran jamais ouvert garde ses
 *  textes ; le service worker garde les fichiers à empreinte au passage). */
export function prefetchTexts() {
  const m = manifeste();
  if (!m?.textes?.[lang]) return Promise.resolve();
  return Promise.all(Object.keys(m.textes[lang]).map((z) => fetch(texteDe(lang, z)).catch(() => null)));
}
/** Dictionnaires complets (tests de bout en bout : parité, mots français en anglais ; repli d'une clé introuvable). */
export const FULL = { fr: {}, en: {} };
const full = { fr: false, en: false };
const fullLoading = {};
function fetchFull(L) {
  if (!fullLoading[L]) {
    const v = `?v=${encodeURIComponent(BUILD)}`;
    fullLoading[L] = get(`/lang/${L}.json${v}`).catch(() => get(`/dist/i18n-${L}.json${v}`)).then((d) => {
      const { __build: b, ...dict } = d || {};
      Object.assign(FULL[L], dict);
      // d'une autre version (fichiers à empreinte de cette version déjà retirés du serveur, repli) : main.js recharge une fois
      dictBuilds[L] = typeof b === 'string' ? b : null;
      return { b, dict };
    }).catch((e) => { fullLoading[L] = null; throw e; });
  }
  return fullLoading[L];
}
/** Attend les dictionnaires complets en cours de chargement (repli, tests) : main.js vérifie ensuite leur version. */
export const fullSettled = () => Promise.allSettled(Object.values(fullLoading).filter(Boolean));
/** Les deux dictionnaires complets dans FULL (tests), sans toucher à ce que l'appli a chargé. */
export function loadFull() { return Promise.all(LANGS.map(fetchFull)); }
/** Clés trouvées seulement dans le dictionnaire complet (découpage à revoir ; vérifié par les tests). */
export const tardives = new Set();
let rescue = null;
function rescueMissing(L) {
  if (rescue || full[L]) return;
  rescue = fetchFull(L).then(({ dict }) => {
    for (const [k, v] of Object.entries(dict)) if (!(k in DICTS[L])) DICTS[L][k] = v;
    full[L] = true;
    for (const fn of listeners) fn(lang);
  }).catch(() => {}).finally(() => { rescue = null; });
}

/** Charge un dictionnaire (une seule fois) ; 3.0 : les zones demandées de cette langue. */
export function loadLang(l) {
  const L = l === 'en' ? 'en' : 'fr';
  if (split()) return Promise.all([...wanted].map((z) => loadPart(L, z)));
  if (Object.keys(DICTS[L]).length) return Promise.resolve();
  if (!loading[L]) {
    const v = `?v=${encodeURIComponent(BUILD)}`;
    // repli sur le fichier lui-même : hors ligne avant que le service worker de cette version ne contrôle la page,
    // ou client servi par un simple serveur de fichiers (sans la route /lang)
    loading[L] = get(`/lang/${L}.json${v}`)
      .catch(() => get(`/dist/i18n-${L}.json${v}`))
      .then((d) => {
        const { __build: b, ...dict } = d || {};
        dictBuilds[L] = typeof b === 'string' ? b : null;
        Object.assign(DICTS[L], dict);
      })
      .catch((e) => { loading[L] = null; throw e; });
  }
  return loading[L];
}
/** Injecte des dictionnaires déjà connus (tests unitaires sous Node). */
export function provideDicts(d) { for (const k of Object.keys(d || {})) Object.assign(DICTS[k] || (DICTS[k] = {}), d[k]); }
export const LANGS = ['fr', 'en'];
const LOCALES = { fr: 'fr-FR', en: 'en-GB' };
let lang = 'fr';
const listeners = new Set();
/** Clés demandées mais absentes (vérifiées par les tests). */
export const missing = new Set();

export const getLang = () => lang;
export const locale = () => LOCALES[lang] || lang;

/** Langue du navigateur si elle est prise en charge, sinon le français. */
export function detectLang() {
  for (const l of navigator.languages || [navigator.language || 'fr']) {
    const s = String(l).slice(0, 2).toLowerCase();
    if (LANGS.includes(s)) return s;
  }
  return 'fr';
}

export function setLang(l) {
  const next = LANGS.includes(l) ? l : 'fr';
  // dictionnaire pas encore là : on le charge, puis on bascule (l'écran se redessine alors)
  if (!ready(next)) { loadLang(next).then(() => { if (ready(next)) setLang(next); }).catch(() => {}); return; }
  if (next === lang && document.documentElement.lang === next) return;
  lang = next;
  document.documentElement.lang = next;
  noteLang(next);
  for (const fn of listeners) fn(next);
}
export const onLang = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/**
 * Écran tactile sans souris ni clavier (téléphone) : un texte qui cite des raccourcis clavier (« / », Ctrl+K) a une
 * variante « <clé>.touch » sans eux (QA joueur J-27). Évalué à la demande (pas de fenêtre sous Node).
 */
let touchOnly = null;
export const isTouchOnly = () => {
  if (touchOnly === null) {
    try { touchOnly = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch (e) { touchOnly = false; }
  }
  return touchOnly;
};
/**
 * Vocabulaire de la campagne affichée (2.6, A14 ; branché par core/modules.js) : key(clé, langue) → texte qui remplace la
 * traduction (titre des expéditions, nom de l'espace « Marches »), vars(langue) → variables par défaut des textes
 * ({guild}, {tithe}, {Tithe}). null hors campagne.
 */
let vocab = null;
export function setVocab(v) { vocab = v && typeof v === 'object' ? v : null; }
function lookup(key) {
  const o = vocab?.key?.(key, lang);
  if (o != null) return o;
  const d = DICTS[lang];
  if (d && isTouchOnly() && `${key}.touch` in d) return d[`${key}.touch`];
  if (d && key in d) return d[key];
  if (key in fr) return fr[key];
  missing.add(key);
  if (split() && !full[lang]) { tardives.add(key); rescueMissing(lang); }
  return null;
}

/** Commence par une voyelle (élision française : « d’Elowen », « d’Épée courte » ; pas devant un h). */
const VOWEL = /^[aeiouyàâäéèêëîïôöùûüœæ]/i;
/**
 * Élision française devant une variable (QA joueur J-23, J-24, J-34 ; B-22) : « de {name} » → « d’Elowen »,
 * « que {name} » → « qu’Elowen », quand la valeur commence par une voyelle. Seulement pour un texte français.
 */
export function elide(text, vars) {
  return String(text).replace(/(^|[^\p{L}])([Dd]e|[Qq]ue) \{(\w+)\}/gu, (m, pre, w, k) => {
    const val = vars && k in vars ? String(vars[k] ?? '').trim() : '';
    return VOWEL.test(val) ? `${pre}${w.slice(0, -1)}’{${k}}` : m;
  });
}
/** Traduit une clé. vars : { nom: valeur } remplace {nom} ; vars.n choisit le pluriel. */
export function t(key, vars) {
  let v = lookup(key);
  if (v == null) return key;
  if (typeof v === 'object') {
    const n = Number(vars?.n ?? 0);
    const cat = new Intl.PluralRules(locale()).select(n);
    v = v[cat] ?? v.other ?? '';
  }
  // variables du vocabulaire de la campagne ({tithe}…), sous celles passées par l'appelant
  const extra = vocab && v.includes('{') ? vocab.vars?.(lang) : null;
  if (extra) vars = { ...extra, ...vars };
  if (vars && lang === 'fr') v = elide(v, vars);
  if (vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (k === 'n' && typeof vars.n === 'number' ? fmtNum(vars.n) : String(vars[k] ?? '')) : m));
  return v;
}
/** Version HTML de t() : le texte traduit ET les variables sont échappés. */
export const th = (key, vars) => esc(t(key, vars));
/** La clé existe-t-elle (pour des libellés facultatifs, propres à un thème par exemple) ? */
export const has = (key) => key in (DICTS[lang] || {}) || key in fr;

// ------------------------------------------------------------ termes de jeu
export const TERMS_STYLES = ['bilingual', 'french', 'english'];
let termsStyle = 'bilingual';
export const getTermsStyle = () => termsStyle;
export function setTermsStyle(s) { termsStyle = TERMS_STYLES.includes(s) ? s : 'bilingual'; }
/** Parties à afficher d'un terme : [principal, secondaire|null]. */
function termParts(en, fr) {
  // apostrophe typographique en français (QA joueur J-24 : « Poussée d'adrénaline » des données SRD = « Poussée d’adrénaline »)
  const E = String(en ?? '').trim(), F = String(fr ?? '').trim().replace(/'/g, '’');
  if (!F || F.toLowerCase() === E.toLowerCase()) return [E || F, null];
  if (!E) return [F, null];
  if (lang === 'en' || termsStyle === 'english') return [E, null];
  if (termsStyle === 'french') return [F, null];
  return [E, F];
}
/** Terme de jeu en HTML (échappé). o.bold : terme anglais en gras dans le style bilingue (vrai par défaut). */
export function term(en, fr, { bold = true } = {}) {
  const [a, b] = termParts(en, fr);
  if (b == null) {
    // langue du terme montré (revue de l'interface, 2.10) : « Concentration », « Initiative » s'écrivent pareil dans
    // les deux langues → langue de l'interface (plus de mot « français » dans une page anglaise) ; sinon celle du terme
    const E = String(en ?? '').trim(), F = String(fr ?? '').trim();
    const l = E && F && E.toLowerCase() === F.toLowerCase() ? lang : a === E ? 'en' : 'fr';
    return `<span class="term" lang="${l}">${esc(a)}</span>`;
  }
  return `<span class="term"><${bold ? 'b' : 'span'} lang="en">${esc(a)}</${bold ? 'b' : 'span'}> <span class="term-fr" lang="fr">(${esc(b)})</span></span>`;
}
/** Terme de jeu en texte (titres, attributs, toasts) : « Cunning Action (Ruse) ». */
export function termText(en, fr) { const [a, b] = termParts(en, fr); return b == null ? a : `${a} (${b})`; }
/** Terme d'une donnée SRD (anglais d'origine + champ fr). */
export const srdTerm = (o, opts) => term(o?.n ?? o?.name ?? o?.en, o?.fr, opts);
export const srdTermText = (o) => termText(o?.n ?? o?.name ?? o?.en, o?.fr);

const toDate = (d) => (d instanceof Date ? d : new Date(d));
const DATE_STYLES = {
  short: { day: 'numeric', month: 'short' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  long: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  time: { hour: '2-digit', minute: '2-digit' },
  datetime: { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
};
/** Date localisée. style : short | medium | long | time | datetime, ou options Intl. */
export function fmtDate(d, style = 'medium') {
  if (d == null || d === '') return '';
  const x = toDate(d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat(locale(), typeof style === 'string' ? DATE_STYLES[style] || DATE_STYLES.medium : style).format(x);
}
/** Nombre localisé (espaces insécables en français). */
export const fmtNum = (n, opts) => new Intl.NumberFormat(locale(), opts).format(Number(n) || 0);
/** Durée relative (« il y a 3 min », « dans 2 jours »). */
export function fmtRel(d, now = Date.now()) {
  const x = toDate(d).getTime();
  if (Number.isNaN(x)) return '';
  const s = Math.round((x - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const a = Math.abs(s);
  if (a < 45) return rtf.format(0, 'second');
  if (a < 2700) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 64800) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 2160000) return rtf.format(Math.round(s / 86400), 'day');
  if (a < 26e6) return rtf.format(Math.round(s / 2592000), 'month');
  return rtf.format(Math.round(s / 31536000), 'year');
}
