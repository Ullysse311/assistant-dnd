/* Immersion autour de la table (4.0, lot E, chantier immersion-scenes) : logique pure partagée par le serveur
   (services/regie.js, campaigns.js, users.js) et le client (écran de table views/_scene-tv.js, documents en grand
   views/_document-grand.js, « Scène en cours » et mode immersion du joueur). Aucun DOM, aucun accès à Node.

   - Scène illustrée : une image (fichier de la campagne) et un titre montré à la table, attachés à une scène du plan de
     séance (shared/scenes.js, champs `image` et `caption`) ; l'écran de table la montre plein écran avec un lent
     mouvement de caméra (kenBurns) et un voile calculé sous le titre (voileRequis : contraste AA garanti sur l'image).
   - Réglages : du joueur (prefs.immersion : mouvements de caméra, entrées animées), de la campagne (settings.immersion :
     scènes illustrées montrées dès qu'elles commencent, mouvements à l'écran de table). Les animations réduites du
     système et de l'appli coupent toujours tout mouvement, quels que soient ces réglages.
   - Documents en grand : forme d'un document montré (lettre, carte, affiche, portrait, vue) et bords déchirés
     déterministes (même document, mêmes bords). */

/** Titre montré à la table : 80 caractères au plus. */
export const CAPTION_MAX = 80;
/** Réglages du joueur, par défaut : tout est permis (les animations réduites coupent quand même). */
export const PREFS_DEFAUT = Object.freeze({ camera: true, entrees: true });
/** Réglages de la campagne, par défaut : scènes illustrées montrées dès leur début, mouvements à l'écran de table. */
export const REGLAGES_DEFAUT = Object.freeze({ autoScene: true, tvMouvement: true });
/** Types d'entrée montrés « en grand » comme un document (régie, plan de séance, document révélé). */
export const DOC_TYPES = Object.freeze(['handout', 'place', 'npc']);
/** Formes d'un document montré. */
export const FORMES = Object.freeze(['lettre', 'carte', 'affiche', 'portrait', 'vue']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** prefs.immersion d'un compte, normalisé : { camera, entrees } (booléens ; une valeur illisible vaut « oui »). @param {any} v */
export function cleanImmersionPrefs(v) {
  const s = isObj(v) ? v : {};
  return { camera: s.camera !== false, entrees: s.entrees !== false };
}
/**
 * settings.immersion d'une campagne, normalisé : { autoScene, tvMouvement } ; null si la valeur n'est pas un objet (le
 * serveur refuse alors l'écriture).
 * @param {any} v
 */
export function cleanImmersionSettings(v) {
  if (!isObj(v)) return null;
  return { autoScene: v.autoScene !== false, tvMouvement: v.tvMouvement !== false };
}
/** Réglages de la campagne lus (valeur absente ou abîmée : par défaut). @param {any} settings réglages de la campagne */
export const immersionDe = (settings) => cleanImmersionSettings(isObj(settings) ? settings.immersion : null) || { ...REGLAGES_DEFAUT };

/**
 * Mouvements permis sur cet appareil : `camera` (Ken Burns d'une scène), `entrees` (document qui se pose, sceau qui se
 * brise). motion : niveau des animations de l'appli et du système ('normal' | 'reduced' | 'none') ; prefs : réglages du
 * joueur (absent : écran de table) ; campagne : réglages de la campagne (écran de table : tvMouvement).
 * @param {{ motion?: string, prefs?: any, campagne?: any, tv?: boolean }} o
 */
export function mouvementsPermis({ motion = 'normal', prefs = null, campagne = null, tv = false } = {}) {
  if (motion !== 'normal') return { camera: false, entrees: false };
  const p = cleanImmersionPrefs(prefs);
  const c = isObj(campagne) ? { ...REGLAGES_DEFAUT, ...campagne } : REGLAGES_DEFAUT;
  if (tv) return { camera: c.tvMouvement !== false, entrees: c.tvMouvement !== false };
  return { camera: p.camera, entrees: p.entrees };
}

// ------------------------------------------------------------ hasard déterministe
/** Générateur reproductible (FNV-1a puis mulberry32) : même graine, même suite. @param {any} seed */
export function alea(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Mouvement de caméra lent sur une image (Ken Burns), choisi d'après la graine (même scène, même mouvement) :
 * { from: { s, x, y }, to: { s, x, y }, ms }, pour `transform: translate(x%, y%) scale(s)` autour du centre. Le
 * déplacement reste dans la marge que donne l'agrandissement : l'image couvre toujours le cadre.
 * @param {any} seed @param {{ ms?: number }} [o]
 */
export function kenBurns(seed, { ms = 26000 } = {}) {
  const r = alea(`kb:${seed}`);
  const entre = r() < 0.6; // on s'approche plus souvent qu'on ne recule
  const sA = 1.04, sB = 1.14;
  const [s0, s1] = entre ? [sA, sB] : [sB, sA];
  // marge d'un côté : (s − 1) / 2 de la taille ; on n'en prend que 80 % (jamais de bord visible)
  const pan = (s, k) => r2((r() * 2 - 1) * ((s - 1) / 2) * 100 * 0.8 * k);
  return { from: { s: s0, x: pan(s0, 1), y: pan(s0, 0.6) }, to: { s: s1, x: pan(s1, 1), y: pan(s1, 0.6) }, ms: Math.max(8000, Math.min(60000, Math.round(Number(ms) || 26000))) };
}

// ------------------------------------------------------------ contraste du titre sur l'image
/** Luminance relative WCAG 2 d'une couleur sRGB [r, g, b] (0 à 255). @param {number[]} c */
export function luminance(c) {
  const lin = (v) => { const x = Math.max(0, Math.min(255, Number(v) || 0)) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}
/** Rapport de contraste WCAG 2 entre deux luminances. @param {number} a @param {number} b */
export function contraste(a, b) {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}
/** Couleur d'un pixel sous un voile de couleur `v` et d'opacité `a` (mélange dans l'espace sRGB, comme le navigateur). */
const sous = (p, v, a) => [p[0] * (1 - a) + v[0] * a, p[1] * (1 - a) + v[1] * a, p[2] * (1 - a) + v[2] * a];
/**
 * Opacité minimale d'un voile (couleur `voile`) posé sur l'image pour que le titre (couleur `texte`) garde au moins
 * `ratio` de contraste (WCAG 2) avec chaque pixel échantillonné sous lui ; seuls les `tolerance` (2 %) pixels les plus
 * défavorables peuvent l'ignorer (un reflet isolé). Rend une opacité de `min` à 1, arrondie au centième supérieur.
 * Sans pixel (image illisible) : `repli`.
 * @param {number[][]} pixels [[r, g, b], …] (0 à 255)
 * @param {{ texte: number[], voile: number[], ratio?: number, tolerance?: number, min?: number, repli?: number }} o
 */
export function voileRequis(pixels, { texte, voile, ratio = 4.5, tolerance = 0.02, min = 0.2, repli = 0.72 }) {
  const list = Array.isArray(pixels) ? pixels.filter((p) => Array.isArray(p) && p.length >= 3) : [];
  if (!list.length) return repli;
  const lt = luminance(texte);
  const ok = (p, a) => contraste(lt, luminance(sous(p, voile, a))) >= ratio;
  const need = list.map((p) => {
    if (ok(p, 0)) return 0;
    if (!ok(p, 1)) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(p, m)) hi = m; else lo = m; }
    return hi;
  }).sort((a, b) => a - b);
  const k = Math.min(need.length - 1, Math.max(0, Math.ceil(need.length * (1 - tolerance)) - 1));
  return Math.min(1, Math.max(min, Math.ceil(need[k] * 100) / 100));
}

// ------------------------------------------------------------ documents en grand
/**
 * Forme d'un document montré à la table, d'après ce que l'écran en reçoit ({ type, image, body, morceaux? }) :
 * - PNJ avec portrait : « portrait » ; lieu avec image : « vue » ;
 * - document avec image et peu de texte (≤ 140 caractères) : « carte » (plan, carte au trésor) ; avec un texte court
 *   (≤ 600) : « affiche » (avis de recherche) ;
 * - le reste (texte seul, long texte, fiche sans image, lettre en morceaux) : « lettre », scellée.
 * null pour un autre type (carte de combat, etc.).
 * @param {any} r
 */
export function docForme(r) {
  if (!r || !DOC_TYPES.includes(r.type)) return null;
  const n = String(r.body || '').trim().length;
  if (r.morceaux?.n > 1) return 'lettre';
  if (r.type === 'npc') return r.image ? 'portrait' : 'lettre';
  if (r.type === 'place') return r.image ? 'vue' : 'lettre';
  if (r.image && n <= 140) return 'carte';
  if (r.image && n <= 600) return 'affiche';
  return 'lettre';
}
/** La forme porte-t-elle un sceau de cire (qui se brise à la première ouverture) ? @param {string|null} forme */
export const scellee = (forme) => forme === 'lettre';

/**
 * Bord déchiré d'une feuille, en `clip-path: polygon(…)` (pourcentages), reproductible : `cotes` dit quels bords sont
 * déchirés (t haut, r droite, b bas, l gauche), `amp` l'amplitude en pour cent de la taille, `k` le nombre de dents par
 * bord. Les coins restent dans la feuille.
 * @param {any} seed @param {{ cotes?: string, amp?: number, k?: number }} [o]
 */
export function clipDechire(seed, { cotes = 'tb', amp = 1.2, k = 18 } = {}) {
  const r = alea(`dch:${seed}`);
  const d = () => r2(amp * (0.35 + 0.65 * r()));
  const pts = [];
  const bord = (on, fn) => { for (let i = 0; i <= k; i++) pts.push(fn(i / k, on ? d() : 0)); };
  bord(cotes.includes('t'), (f, o) => `${r2(f * 100)}% ${o}%`);
  bord(cotes.includes('r'), (f, o) => `${r2(100 - o)}% ${r2(f * 100)}%`);
  bord(cotes.includes('b'), (f, o) => `${r2(100 - f * 100)}% ${r2(100 - o)}%`);
  bord(cotes.includes('l'), (f, o) => `${o}% ${r2(100 - f * 100)}%`);
  return `polygon(${pts.join(', ')})`;
}
/**
 * Inclinaison et décalage d'un document qui « se pose » (reproductibles) : { rot (degrés, −2,2 à 2,2), x, y (px) }.
 * @param {any} seed
 */
export function pose(seed) {
  const r = alea(`pose:${seed}`);
  return { rot: r2((r() * 2 - 1) * 1.4), x: Math.round((r() * 2 - 1) * 12), y: Math.round(-8 - r() * 16) };
}
/** Clé d'une scène montrée (change à chaque nouvelle montée à l'écran). @param {any} s */
export const sceneCle = (s) => (s && s.plan && s.id ? `${s.plan}:${s.id}:${s.at || ''}` : '');
