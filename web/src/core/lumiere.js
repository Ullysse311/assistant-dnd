/* Lumière et météo du monde (3.1, lot 6, VP12, chantier monde-atlas) et fond vivant (VP19). Installé par le noyau de
   campagne (src/noyau.js), branché après chaque rendu (chaîné à app.onRendered, comme core/portes.js) :
   - teinte très légère de l'interface d'après l'heure de jeu de la campagne affichée (classe lm-on et data-lumiere sur
     <html>) : les fonds (--bg, --surface, --surface2, --texture) reçoivent sur <body> la teinte mêlée à clarté égale
     (color-mix en OKLab avec la même couleur à sa propre clarté) : le contraste ne bouge pas ; posé en propriétés par le
     script (aucune feuille : la même chose vaut pour les écrans de campagne et pour l'écran de table, chargé sans noyau) ;
   - pluie, neige ou brume sur l'accueil quand le MJ a réglé la météo du jour ; fond vivant de la famille du thème sur
     l'accueil sinon (core/fond-vivant.js, chargé à la demande seulement s'il sert) ;
   - événement « gdg:lumiere » sur window à chaque changement (detail = lumiereDuMonde, ou null hors campagne).
   Point de contact du lot 6 : lumiereDuMonde(settings) (shared/lumiere.js, forme stable) et lumiereCourante() ici,
   lues par le chantier carte-vivante pour teinter la carte. L'écran de table (views/tv.js) applique la lumière reçue du
   serveur avec appliquerLumiere(s.monde, 'tv'). Réglages de l'appareil (Réglages → Apparence) : « Lumière du monde »
   (gdg.lumiere = 'off' pour la couper) et « Fond animé » (gdg.fond : auto | on | off). */
import { app } from './app.js';
import { store } from './store.js';
import { route } from './router.js';
import { motionLevel, onTheme } from './theme.js';
import { lumiereDuMonde as calculer, cleLumiere, TEINTES } from '../../../shared/lumiere.js';
import { valeursTeintees, styleFixe, economieEnergie, TOKENS } from './lumiere-logique.js';
import { teinteEffet } from './fond-vivant-logique.js';

let derniere = null; // dernière lumière appliquée (campagne affichée ou écran de table)
/**
 * Point de contact du lot 6 (lu par carte-vivante) : sans argument, la lumière de l'écran affiché (campagne ou écran
 * de table ; valeur neutre, actif: false, hors campagne) ; avec les réglages d'une campagne, la sienne.
 * @param {any} [settings]
 */
export function lumiereDuMonde(settings) { return settings === undefined ? lumiereVue(derniere || calculer(null)) : calculer(settings); }
/**
 * La lumière telle que cet appareil la montre : « Lumière du monde » coupée (Réglages → Apparence) la rend inactive
 * (actif: false), pour que l'interface et la carte (carte-vivante) s'accordent ; la météo (effet) reste.
 * @param {any} l
 */
export function lumiereVue(l) { return l && l.actif && !teinteVoulue() ? { ...l, actif: false } : l; }
if (typeof globalThis !== 'undefined') /** @type {any} */ (globalThis).grimoireMonde = { lumiereDuMonde, lumiereCourante, etatFond: () => fond?.etat() || null };
const CLE_TEINTE = 'gdg.lumiere';
const CLE_FOND = 'gdg.fond';
const CLE_LENT = 'gdg.fond.lent';
const LENT_JOURS = 30;
let echec = false; // le fond n'a pas pu s'animer pendant cette visite (pas de WebGL utilisable, contexte perdu, trop lent)
let batterieFaible = false; // économie d'énergie : batterie faible et pas en charge (relevé par surveillerBatterie)
const lire = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const ecrire = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* stockage refusé */ } };

/** Teinte de l'interface voulue sur cet appareil (par défaut oui). */
export const teinteVoulue = () => lire(CLE_TEINTE) !== 'off';
export function setTeinteVoulue(on) { ecrire(CLE_TEINTE, on ? null : 'off'); synchroniser(); }
/** Réglage « Fond animé » : 'auto' (si l'appareil tient la cadence), 'on', 'off'. */
export const FONDS = ['auto', 'on', 'off'];
export const fondReglage = () => { const v = lire(CLE_FOND); return FONDS.includes(v) ? v : 'auto'; };
export function setFondReglage(v) { ecrire(CLE_FOND, FONDS.includes(v) && v !== 'auto' ? v : null); if (v !== 'off') { ecrire(CLE_LENT, null); echec = false; } synchroniser(); }
/** Appareil mesuré trop lent pour le fond animé (moins de 50 images par seconde même en qualité réduite), pour 30 jours. */
export function fondLent() { const at = Number(lire(CLE_LENT)); return !!at && Date.now() - at < LENT_JOURS * 86400000; }
export const marquerLent = () => ecrire(CLE_LENT, String(Date.now()));
/** WebGL 2 disponible ? (un petit canvas d'essai, une fois) */
let gl2 = null;
export function webgl2() {
  if (gl2 !== null) return gl2;
  try { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); gl2 = !!g; g?.getExtension('WEBGL_lose_context')?.loseContext(); } catch (e) { gl2 = false; }
  return gl2;
}
/** Le fond peut-il s'animer maintenant ? (animations complètes, réglage, appareil, économie d'énergie, WebGL 2) */
export function fondAnime() {
  if (typeof document === 'undefined' || motionLevel() !== 'normal') return false;
  const r = fondReglage();
  if (r === 'off') return false;
  if (r === 'auto' && fondLent()) return false;
  if (echec) return false;
  const c = /** @type {any} */ (navigator).connection;
  if (c?.saveData) return false; // économie de données demandée par l'appareil
  if (batterieFaible) return false; // économie d'énergie : batterie faible, appareil pas en charge
  if (/[?&](e2e|mock)\b/.test(location.search) && !/[?&]fond\b/.test(location.search)) return false; // tests : seulement sur demande
  return webgl2();
}

/** Lumière de la campagne affichée (null hors d'une campagne ou avant sa lecture). */
export function lumiereCourante() {
  const r = route();
  if (r?.name !== 'campaign' || !r.cid) return null;
  const c = store.get(`/api/campaigns/${r.cid}`);
  return c?.settings ? lumiereVue(calculer(c.settings)) : null;
}

let source = '';
let cle = '';
let teinteActive = '';
/** Teinte posée en propriétés sur <body> (au-dessus des jetons du thème et de l'ambiance de nuit), ou retirée. */
function teinter(phase) {
  const body = document.body;
  if (!body) return;
  const root = document.documentElement;
  const k = phase ? `${phase}|${root.dataset.famille || ''}|${root.dataset.ambient || ''}|${[...root.classList].find((c) => c.startsWith('theme-')) || ''}` : '';
  if (k === teinteActive) return;
  teinteActive = k;
  for (const n of [...TOKENS, 'texture']) body.style.removeProperty(`--${n}`);
  root.style.removeProperty('background-color');
  if (!phase || !CSS.supports?.('color', 'oklch(from red l c h)')) return;
  const cs = getComputedStyle(root);
  const vals = valeursTeintees((n) => cs.getPropertyValue(n).trim(), TEINTES[phase], root.dataset.ambient === 'night');
  for (const [n, v] of Object.entries(vals || {})) body.style.setProperty(n, v);
  // le fond de <html> (sous la matière du thème, et celui que mesurent les outils de contraste) suit la même teinte
  if (vals?.['--bg']) root.style.setProperty('background-color', vals['--bg']);
}
/**
 * Applique une lumière : teinte des fonds (lm-on et data-lumiere sur <html>, valeurs sur <body>), et prévient
 * (« gdg:lumiere »). null : rien. src : 'campagne' (écrans d'une campagne) ou 'tv' (écran de table, lumière du serveur).
 * @param {any} l @param {string} [src]
 */
export function appliquerLumiere(l, src = 'campagne') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  l = lumiereVue(l);
  source = l ? src : '';
  derniere = l || null;
  const teinte = !!l && l.actif && teinteVoulue();
  root.classList.toggle('lm-on', teinte);
  if (teinte) root.dataset.lumiere = l.phase; else delete root.dataset.lumiere;
  teinter(teinte ? l.phase : '');
  const k = l ? cleLumiere(l) : '';
  if (k !== cle) { cle = k; try { window.dispatchEvent(new CustomEvent('gdg:lumiere', { detail: l || null })); } catch (e) { /* ancien navigateur */ } }
}

// ------------------------------------------------------------ fond vivant (VP19) et météo de l'accueil (VP12)
let fond = null; // module core/fond-vivant.js, une fois chargé
let chargement = null;
const repli = () => { echec = true; setTimeout(synchroniser, 0); }; // le fond n'a pas pu s'animer : version fixe
/** Ce que le fond doit montrer sur l'écran affiché : null, { meteo } ou { famille }. */
function voulu(l) {
  const r = route();
  if (r?.name !== 'campaign' || (r.view && r.view !== 'dashboard')) return null;
  if (l?.effet?.genre) return { meteo: l.effet };
  const d = document.documentElement.dataset;
  return { famille: (d.famille || 'registre') + (d.apparence && d.mode === 'nuit' ? '@nuit' : '') };
}
/**
 * Pose (ou retire) le fond : animé (WebGL, à la demande) quand c'est permis, sinon la version fixe de la météo (calque
 * #fv-fixe) ; rien pour le fond d'une famille en version fixe (la matière du thème suffit).
 * @param {null | { meteo?: any, famille?: string }} v
 */
export function poserFond(v) {
  const anime = !!v && fondAnime();
  fixe(v?.meteo && !anime ? v.meteo : null);
  if (!anime) { fond?.arreter(); return; }
  if (fond) { fond.montrer(v, { repli }); return; }
  if (!chargement) {
    chargement = import('./fond-vivant.js').then((m) => { fond = m; return m; }).catch((e) => { console.error(e); chargement = null; return null; });
  }
  chargement.then((m) => { if (m && fondAnime()) m.montrer(voulu(lumiereCourante()) || v, { repli }); });
}
// couleurs réelles du thème (sRGB 0..255), lues sur <body> (là où la teinte est posée) par une sonde et un canvas d'un pixel
let sonde = null, c2d = null;
function rgbDe(prop) {
  if (!document.body) return null;
  sonde ||= document.createElement('i');
  sonde.style.cssText = `position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;color:var(${prop})`;
  document.body.appendChild(sonde);
  const css = getComputedStyle(sonde).color;
  sonde.remove();
  c2d ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!c2d) return null;
  c2d.fillStyle = '#010203';
  c2d.fillStyle = css;
  if (c2d.fillStyle === '#010203') return null; // couleur que le canvas ne sait pas lire
  c2d.clearRect(0, 0, 1, 1);
  c2d.fillRect(0, 0, 1, 1);
  const d = c2d.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}
/**
 * Couleurs d'un effet du fond (mode de fond-vivant-logique.js) et son opacité la plus forte sur le thème affiché : le
 * texte posé sur le fond de page (--bg-ink, --bg-muted) garde son contraste (jamais sous AA, au plus 20 % de perte).
 * @param {string} mode
 */
export function couleursEffet(mode) {
  const fond = rgbDe('--bg');
  return teinteEffet(mode, fond, [rgbDe('--bg-ink'), rgbDe('--bg-muted')].filter(Boolean), document.documentElement.dataset.dark === 'true');
}
function fixe(effet) {
  let el = document.getElementById('fv-fixe');
  if (!effet) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'fv-fixe';
    el.setAttribute('aria-hidden', 'true');
    document.body.prepend(el);
  }
  const k = `${effet.genre}|${effet.force}|${effet.vent}|${teinteActive}|${document.documentElement.className}|${source}`;
  if (el.dataset.k === k) return;
  el.dataset.k = k;
  el.dataset.meteo = effet.genre;
  const t = couleursEffet(effet.genre);
  el.style.cssText = `position:fixed;inset:0;z-index:-1;pointer-events:none;${styleFixe(effet, t.c.map((x) => x * 255), t.a, source === 'tv')}`;
}

/** Une passe après chaque rendu : lumière de la campagne affichée et fond de l'écran. */
export function synchroniser() {
  if (typeof document === 'undefined') return;
  const r = route();
  if (r?.name === 'campaign') {
    const l = lumiereCourante();
    appliquerLumiere(l, 'campagne');
    poserFond(voulu(l));
  } else if (source === 'campagne') { appliquerLumiere(null); poserFond(null); }
}

/** Économie d'énergie (charte du lot 6) : batterie à 20 % ou moins et pas en charge → fond fixe, suivi en direct. */
function surveillerBatterie() {
  try {
    /** @type {any} */ (navigator).getBattery?.().then((b) => {
      const maj = () => { const f = economieEnergie(b); if (f !== batterieFaible) { batterieFaible = f; synchroniser(); } };
      maj();
      b.addEventListener?.('chargingchange', maj);
      b.addEventListener?.('levelchange', maj);
    }).catch(() => {});
  } catch (e) { /* API absente (Firefox, Safari) : la mesure des images par seconde reste le garde-fou */ }
}

let installe = false;
export function installerLumiere() {
  if (installe || typeof document === 'undefined') return;
  installe = true;
  surveillerBatterie();
  const prev = app.onRendered;
  app.onRendered = (main) => { try { prev?.(main); } finally { try { synchroniser(); } catch (e) { console.error(e); } } };
  // thème ou ambiance de nuit changés : la teinte se recalcule sur les nouveaux jetons
  onTheme(() => { teinteActive = '-'; const r = document.documentElement; teinter(r.classList.contains('lm-on') ? r.dataset.lumiere || '' : ''); synchroniser(); });
}
