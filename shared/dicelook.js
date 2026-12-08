/* Apparence des dés et lecture d'un jet pour l'affichage (module pur, sans DOM ni Node : serveur ET client).
   - Apparence d'un joueur (user.prefs.diceLook = { color, style, ink, sig }) : couleur (par défaut « Ma couleur »,
     user.prefs.color, sinon une couleur de la palette libre dans la campagne), matière (styles originaux dessinés en
     SVG par le client) et couleur des chiffres (auto = la plus lisible sur la couleur) ; 3.0 : signature du critique
     (flammes, givre, foudre, pétales, ombres), montrée à tous quand ce joueur fait un coup critique.
   - Réglages de l'écran de table pour les dés (settings.tvDice de la campagne, écrits par le MJ).
   - Nature d'un jet (attaque, dégâts, sauvegarde…) et liste des dés tirés (faces), y compris pour les jets anciens
     enregistrés avant que le moteur ne donne ses faces (lecture du détail « d20(12|7→12) + 2d6(3+4) »).
   3.1 (VP38, atelier de dés) : seconde couleur (veines, reflets, nébuleuse), gravure des chiffres, symbole personnel sur
   la face 20 (dessins originaux de shared/des-symboles.js), traînée au lancer ; plusieurs jeux rangés dans une boîte à
   dés (user.prefs.diceBox = { sets: [{ id, name, look }], active }), le jeu actif recopié dans user.prefs.diceLook : tout
   ce qui lit diceLook (écran de table, historique, dés des autres) continue de marcher sans rien savoir de la boîte.
   Toute apparence d'avant la 3.1 reste valable et se dessine à l'identique (champs nouveaux absents = comme avant).
   3.1 (VP39) : signatures du critique gagnées par les succès de la campagne (EARNED_SIGNATURES), jamais achetées ; le
   serveur ne les montre que dans une campagne où elles sont débloquées (services/prestige.js). */
import { SYMBOLE_IDS } from './des-symboles.js';

/** Palette des dés : les couleurs de « Ma couleur » (Réglages → Profil), dans l'ordre où on les attribue par défaut. */
export const DICE_PALETTE = [
  ['blue', '#3565a8'], ['red', '#b5473a'], ['green', '#3f7f35'], ['amber', '#b8731f'], ['violet', '#6a4fb0'],
  ['teal', '#257a70'], ['rose', '#a8467e'], ['gold', '#9c8424'], ['slate', '#5f6672'],
];
const PALETTE_HEX = DICE_PALETTE.map(([, h]) => h);
/** Matières (dessins originaux du client) : uni, marbre, nacre, métal, verre, ciel étoilé. */
export const DICE_STYLES = ['solid', 'marble', 'pearl', 'metal', 'glass', 'starry'];
/** Couleur des chiffres : auto (la plus lisible), clair, sombre, or. */
export const DICE_INKS = { auto: null, light: '#ffffff', dark: '#1b1b1f', gold: '#f4d35e' };
export const DICE_INK_IDS = Object.keys(DICE_INKS);
/** 3.0 (VP23) : signature du critique de chaque joueur (vue par tous : chez lui, chez les autres, sur l'écran de table). */
export const DICE_SIGNATURES = ['flames', 'frost', 'lightning', 'petals', 'shadows'];
/** 3.1 (VP39) : signatures gagnées par les succès de la campagne (étoiles filantes, pluie d'or). */
export const EARNED_SIGNATURES = ['stars', 'gold'];
export const ALL_SIGNATURES = [...DICE_SIGNATURES, ...EARNED_SIGNATURES];
/** 3.1 (VP38) : gravure des chiffres (classique, gravés en creux, en contour, en relief). */
export const DICE_ENGRAVINGS = ['classic', 'deep', 'hollow', 'raised'];
/** 3.1 (VP38) : symbole personnel sur la face 20 (« none » : le chiffre 20). */
export const DICE_SYMBOLS = ['none', ...SYMBOLE_IDS];
/** 3.1 (VP38) : traînée derrière les dés 3D pendant qu'ils roulent. */
export const DICE_TRAILS = ['none', 'sparks', 'stars', 'smoke', 'embers', 'petals'];

const HEX_RE = /^#[0-9a-f]{6}$/i;
export const validColor = (v) => (typeof v === 'string' && HEX_RE.test(v.trim()) ? v.trim().toLowerCase() : null);

// ------------------------------------------------------------ couleurs
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
/** Mélange deux couleurs (#rrggbb) : t = 0 → a, t = 1 → b. */
export function mix(a, b, t) { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); }
/** Luminance relative (WCAG). */
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Rapport de contraste (WCAG) entre deux couleurs. */
export function contrast(a, b) { const la = luminance(a), lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); }
/** Le plus lisible des deux tons (clair ou sombre) sur un fond. */
export const readableOn = (bg) => (contrast(DICE_INKS.light, bg) >= contrast(DICE_INKS.dark, bg) ? DICE_INKS.light : DICE_INKS.dark);
/** Fond réel d'un dé selon sa matière (le ciel étoilé assombrit, la nacre éclaircit). */
export function faceColor(color, style) {
  if (style === 'starry') return mix(color, '#000000', 0.55);
  if (style === 'pearl') return mix(color, '#ffffff', 0.22);
  return color;
}

/** Petit hachage stable (FNV-1a) d'une chaîne. */
export function hashOf(s) { let h = 2166136261; for (const ch of String(s || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
const paletteFor = (seed) => PALETTE_HEX[hashOf(seed) % PALETTE_HEX.length];

/**
 * Apparence complète d'un joueur : { color, style, ink, inkHex, face }. raw : user.prefs.diceLook (ou rien) ;
 * o.color : couleur de repli (« Ma couleur » ou couleur attribuée dans la campagne) ; o.seed : identifiant (repli
 * stable) ; o.gm : le MJ a par défaut le ciel étoilé.
 * @param {any} raw
 * @param {{ color?: string, seed?: string, gm?: boolean }} [options]
 */
export function normalizeLook(raw, { color, seed = '', gm = false } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const c = validColor(r.color) || validColor(color) || paletteFor(seed);
  const style = DICE_STYLES.includes(r.style) ? r.style : gm ? 'starry' : 'solid';
  const ink = DICE_INK_IDS.includes(r.ink) ? r.ink : 'auto';
  const face = faceColor(c, style);
  // signature du critique (3.0, VP23) : celle choisie, sinon les ombres pour le MJ et les flammes pour les joueurs
  const sig = ALL_SIGNATURES.includes(r.sig) ? r.sig : gm ? 'shadows' : 'flames';
  // 3.1 (VP38) : seconde couleur (null : les reflets d'avant), gravure, symbole de la face 20, traînée
  const color2 = validColor(r.color2);
  const engrave = DICE_ENGRAVINGS.includes(r.engrave) ? r.engrave : 'classic';
  const symbol = DICE_SYMBOLS.includes(r.symbol) ? r.symbol : 'none';
  const trail = DICE_TRAILS.includes(r.trail) ? r.trail : 'none';
  return { color: c, style, ink, inkHex: DICE_INKS[ink] || readableOn(face), face, sig, color2, engrave, symbol, trail };
}

/** Valeur à enregistrer (PATCH /api/me { prefs: { diceLook } }) : seulement les champs valables ; null efface. */
export function cleanLook(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const c = validColor(raw.color); if (c) out.color = c;
  if (DICE_STYLES.includes(raw.style)) out.style = raw.style;
  if (DICE_INK_IDS.includes(raw.ink)) out.ink = raw.ink;
  if (ALL_SIGNATURES.includes(raw.sig)) out.sig = raw.sig;
  // 3.1 (VP38) : champs de l'atelier ; une valeur par défaut (« classic », « none ») n'est pas gardée
  const c2 = validColor(raw.color2); if (c2) out.color2 = c2;
  if (DICE_ENGRAVINGS.includes(raw.engrave) && raw.engrave !== 'classic') out.engrave = raw.engrave;
  if (DICE_SYMBOLS.includes(raw.symbol) && raw.symbol !== 'none') out.symbol = raw.symbol;
  if (DICE_TRAILS.includes(raw.trail) && raw.trail !== 'none') out.trail = raw.trail;
  return Object.keys(out).length ? out : null;
}

// ------------------------------------------------------------ boîte à dés (3.1, VP38)
/** Nombre de jeux rangés au plus dans la boîte à dés. */
export const BOX_MAX = 12;
const SET_ID_RE = /^[a-z0-9]{4,12}$/;
/** Nom d'un jeu : texte d'une ligne, 40 caractères au plus (caractères de contrôle retirés). */
export function cleanSetName(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}
/**
 * Boîte à dés à enregistrer (PATCH /api/me { prefs: { diceBox } }) : au plus BOX_MAX jeux { id, name, look } (look
 * nettoyé par cleanLook, {} = apparence par défaut), identifiants uniques, jeu actif présent (sinon le premier).
 * null efface la boîte (rien d'autre ne change : diceLook reste).
 * @param {any} raw
 * @returns {{ sets: { id: string, name: string, look: object }[], active: string } | null}
 */
export function cleanBox(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.sets)) return null;
  const seen = new Set();
  const sets = [];
  for (const x of raw.sets) {
    if (sets.length >= BOX_MAX) break;
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !SET_ID_RE.test(x.id) || seen.has(x.id)) continue;
    seen.add(x.id);
    sets.push({ id: x.id, name: cleanSetName(x.name), look: cleanLook(x.look) || {} });
  }
  if (!sets.length) return null;
  const active = sets.some((x) => x.id === raw.active) ? raw.active : sets[0].id;
  return { sets, active };
}
/** Apparence du jeu actif de la boîte (null sans boîte). */
export function activeSet(box) {
  const b = cleanBox(box);
  return b ? b.sets.find((x) => x.id === b.active) || null : null;
}

/**
 * Apparences des membres d'une campagne, dans l'ordre d'arrivée : une couleur choisie (« Mes dés » ou « Ma couleur »)
 * est gardée ; les autres reçoivent une couleur de la palette que personne n'a encore (deux joueurs sans réglage
 * n'ont donc pas la même couleur tant que la palette suffit). members : [{ id, role, prefs }].
 * Renvoie Map id → { look, custom } (custom : le joueur a réglé ses dés).
 */
export function assignLooks(members = []) {
  const chosen = (m) => validColor(m?.prefs?.diceLook?.color) || validColor(m?.prefs?.color);
  const used = new Set(members.map(chosen).filter(Boolean));
  const out = new Map();
  for (const m of members) {
    let c = chosen(m);
    if (!c) {
      c = PALETTE_HEX.find((p) => !used.has(p)) || paletteFor(m.id);
      used.add(c);
    }
    out.set(m.id, { look: normalizeLook(m?.prefs?.diceLook, { color: c, seed: m.id, gm: m.role === 'gm' }), custom: !!cleanLook(m?.prefs?.diceLook) });
  }
  return out;
}

// ------------------------------------------------------------ écran de table
export const TV_SIZES = ['s', 'm', 'l'];
/** Durées proposées au MJ (secondes) ; le serveur accepte tout entier de 3 à 15. */
export const TV_DURATIONS = [4, 6, 8, 10, 15];
export const TV_DICE_DEFAULTS = Object.freeze({ show: true, combatOnly: false, duration: 6, size: 'm' });
/** Réglages lus (tolérant) : valeurs par défaut pour ce qui manque ou ne va pas. */
export function tvDiceSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = Number(r.duration);
  return {
    show: r.show === undefined ? TV_DICE_DEFAULTS.show : r.show === true,
    combatOnly: r.combatOnly === true,
    duration: Number.isInteger(d) && d >= 3 && d <= 15 ? d : TV_DICE_DEFAULTS.duration,
    size: TV_SIZES.includes(r.size) ? r.size : TV_DICE_DEFAULTS.size,
  };
}

// ------------------------------------------------------------ lecture d'un jet
/** Natures d'un jet, pour l'affichage. */
export const NATURES = ['attack', 'damage', 'save', 'check', 'skill', 'init', 'death', 'heal', 'roll'];
const KIND_NATURE = { attack: 'attack', damage: 'damage', save: 'save', check: 'check', init: 'init', death: 'death' };
/** Nature d'un jet ({ label, result }) : celle donnée au lancer, sinon le type du moteur, sinon le libellé (FR/EN). */
export function natureOf(roll = {}) {
  const res = roll.result && typeof roll.result === 'object' ? roll.result : roll;
  const n = res.nature || roll.nature;
  if (NATURES.includes(n)) return n;
  const k = KIND_NATURE[res.kind || roll.kind];
  if (k) return k;
  const l = String(roll.label || res.label || '').toLowerCase();
  if (/contre la mort|death sav/.test(l)) return 'death';
  if (/initiative/.test(l)) return 'init';
  if (/d[ée]g[âa]ts|damage/.test(l)) return 'damage';
  if (/sauvegarde|saving throw|\bsave\b/.test(l)) return 'save';
  if (/attaque|attack|toucher|\bto hit\b/.test(l)) return 'attack';
  if (/\bsoins?\b|gu[ée]ri|healing|\bheal\b/.test(l)) return 'heal';
  return 'roll';
}

/**
 * Coup critique et échec automatique : jets d'attaque seulement (SRD 5.2.1 p. 7). Ailleurs (compétence, sauvegarde,
 * initiative…), le 20 ou le 1 naturel reste signalé comme tel (`nat20`, `nat1`). Nature inconnue : ce que dit le moteur.
 */
export function critOf(nature, res = {}) {
  const attackish = !nature || nature === 'attack' || nature === 'roll';
  return { crit: attackish && !!res.crit, fumble: attackish && !!res.fumble };
}

/**
 * Mentions d'un jet tel que l'écran Dés le montre ({ label, result } de l'historique, ou résultat à plat du moteur) :
 * `crit` / `fumble` selon critOf (attaques seulement, comme l'écran de table), sinon `nat20` / `nat1`.
 */
export function rollMarks(roll = {}) {
  const r = roll || {};
  const res = r.result && typeof r.result === 'object' ? r.result : r;
  const { crit, fumble } = critOf(natureOf(r), res);
  return { crit, fumble, nat20: !crit && !!res.nat20, nat1: !fumble && !!res.nat1 };
}

/** Lit le détail d'un ancien jet (« d20(12|7→12) + 2d6(3+4) + 4d6kh3(5+3+2+6 → 14) + 3 ») en faces. */
function facesFromDetail(detail) {
  const out = [];
  const re = /(−|-)?(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?)\(([^)]*)\)/g;
  for (const m of String(detail || '').matchAll(re)) {
    const f = Number(m[3]);
    const neg = !!m[1];
    const inside = m[6];
    if (!m[2] && f === 20 && /^\d+(\|\d+→\d+)?$/.test(inside.trim())) {
      const [pair, kept] = inside.split('→');
      const vals = pair.split('|').map(Number);
      if (vals.length === 2) {
        const keep = Number(kept);
        const ix = vals[0] === keep ? 1 : 0;
        vals.forEach((v, i) => out.push({ f: 20, v, ...(i === ix ? { x: true } : {}) }));
      } else out.push({ f: 20, v: vals[0] });
      continue;
    }
    const vals = inside.split('→')[0].split('+').map((s) => Number(s.trim())).filter((v) => Number.isFinite(v));
    let kept = null;
    if (m[4]) {
      const n = Number(m[5]);
      const order = vals.map((v, i) => [v, i]).sort((a, b) => (m[4] === 'kh' ? b[0] - a[0] : a[0] - b[0]));
      kept = new Set(order.slice(0, n).map(([, i]) => i));
    }
    vals.forEach((v, i) => out.push({ f, v, ...(kept && !kept.has(i) ? { x: true } : {}), ...(neg ? { n: true } : {}) }));
  }
  return out;
}
/**
 * Dés tirés d'un résultat du moteur : { list: [{ f (faces), v (valeur), x? (écarté : avantage, désavantage, Chance,
 * dés gardés), n? (soustrait) }], more (dés non montrés au-delà de max) }.
 */
export function facesOf(result = {}, max = 12) {
  const all = Array.isArray(result.faces) ? result.faces.filter((d) => d && Number.isFinite(Number(d.f)) && Number.isFinite(Number(d.v))).map((d) => ({ f: Number(d.f), v: Number(d.v), ...(d.x ? { x: true } : {}), ...(d.n ? { n: true } : {}) }))
    : facesFromDetail(result.detail);
  return { list: all.slice(0, max), more: Math.max(0, all.length - max) };
}
