/* Carte vivante (3.1 : VP8, VP29, VP31, VP32, VP33) : logique pure, sans DOM ni réseau (testée sous Node,
   test/web/carte-fx.test.js). Le lecteur (core/carte-fx/index.js) et le dessin (views/_carte-*.js) s'en servent.
   - effets de sorts : un effet par type de dégâts et par forme (rayon, cône, sphère, ligne, cube), lu dans le sort
     (texte du SRD de n'importe quelle version de règles) ou dans le gabarit (forme + type suffisent : contenu maison) ;
   - qualité adaptée à l'appareil (images par seconde mesurées : moins de particules sous 50, version fixe si trop lent) ;
   - ombres et lumière à partir des SEULS murs connus du lecteur (une case « ? » ne fait jamais d'ombre : un mur caché ne
     se trahit pas) ; cases où un effet peut se jouer (révélées, connues, vues par le groupe quand la vision est active) ;
   - déplacement case par case, états animés d'un jeton, teinte du moment du monde (lecture tolérante), relief (matrices). */
import { findDamageType } from '../../../../shared/i18n-terms.js';
import { UNKNOWN, cellAt, cellCenter, cellCorners } from '../../../../shared/mapdata.js';

// ------------------------------------------------------------ effets de sorts
/** Types de dégâts qui ont un effet propre (les dégâts physiques prennent l'effet neutre). */
export const FX_TYPES = Object.freeze(['fire', 'cold', 'lightning', 'acid', 'necrotic', 'radiant', 'psychic', 'thunder', 'force', 'poison']);
/** Formes d'effet : rayon (fléchettes, rayons), cône, sphère (et cylindre, émanation), ligne, cube. */
export const FX_FORMES = Object.freeze(['rayon', 'cone', 'sphere', 'ligne', 'cube']);
/**
 * Recette d'un type : teinte de base (mêlée à l'accent du thème au dessin), cœur clair, grain des particules, mouvement,
 * secousse possible (explosion). Dessins et réglages originaux.
 */
export const RECETTES = Object.freeze({
  fire: { teinte: '#ff7a1a', coeur: '#ffd27a', grain: 'braise', mouvement: 'monte', vie: 1, secousse: true },
  cold: { teinte: '#6cc8ff', coeur: '#eefaff', grain: 'cristal', mouvement: 'derive', vie: 1.15, secousse: false },
  lightning: { teinte: '#9fb2ff', coeur: '#ffffff', grain: 'arc', mouvement: 'zigzag', vie: 0.7, secousse: true },
  acid: { teinte: '#86cf3f', coeur: '#e4ff9c', grain: 'goutte', mouvement: 'tombe', vie: 1.1, secousse: false },
  necrotic: { teinte: '#6e4b8f', coeur: '#bda4d8', grain: 'fumee', mouvement: 'rampe', vie: 1.3, secousse: false },
  radiant: { teinte: '#ffd75a', coeur: '#fffbe2', grain: 'rai', mouvement: 'eclate', vie: 0.9, secousse: false },
  psychic: { teinte: '#df6fd0', coeur: '#ffd6f6', grain: 'onde', mouvement: 'anneau', vie: 1.1, secousse: false },
  thunder: { teinte: '#93aac6', coeur: '#f0f5ff', grain: 'onde', mouvement: 'anneau', vie: 0.8, secousse: true },
  force: { teinte: '#8c88ff', coeur: '#e8e6ff', grain: 'eclat', mouvement: 'droit', vie: 0.85, secousse: true },
  poison: { teinte: '#77c066', coeur: '#d8f6bb', grain: 'nuage', mouvement: 'derive', vie: 1.35, secousse: false },
});
export const NEUTRE = Object.freeze({ teinte: '#c9b48c', coeur: '#fff4dc', grain: 'eclat', mouvement: 'droit', vie: 0.9, secousse: false });
/** Type de dégâts d'effet (id du moteur, nom FR ou EN) ; null si inconnu ou sans effet propre. */
export function typeFx(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (FX_TYPES.includes(s)) return s;
  const d = findDamageType(String(v).trim());
  return d && FX_TYPES.includes(d.id) ? d.id : null;
}
const FORME_DU_GABARIT = { sphere: 'sphere', cone: 'cone', line: 'ligne', cube: 'cube' };
/** Forme d'effet d'un gabarit du plateau ({ shape, ray }). */
export const formeDuGabarit = (tpl) => (tpl?.ray ? 'rayon' : FORME_DU_GABARIT[tpl?.shape] || null);
/** Forme du plateau (gabarit) d'une forme d'effet. */
export const gabaritDeForme = (forme) => ({ sphere: 'sphere', cone: 'cone', ligne: 'line', cube: 'cube', rayon: 'line' })[forme] || null;

const BASE = { rayon: { n: 26, ms: 700 }, cone: { n: 120, ms: 1150 }, sphere: { n: 150, ms: 1450 }, ligne: { n: 100, ms: 1050 }, cube: { n: 130, ms: 1350 } };
/**
 * Effet à jouer : { type ('neutre' si inconnu), forme, recette, duree (ms), nombre (particules en pleine qualité),
 * projectiles (rayon), secousse (explosion d'un type qui secoue, jamais pour un rayon) }. null sans forme connue.
 */
export function choisirEffet({ type = null, forme = null, projectiles = 1 } = {}) {
  if (!FX_FORMES.includes(forme)) return null;
  const t = typeFx(type);
  const recette = t ? RECETTES[t] : NEUTRE;
  const b = BASE[forme];
  const n = forme === 'rayon' ? Math.max(1, Math.min(10, Math.round(Number(projectiles) || 1))) : 1;
  return {
    type: t || 'neutre', forme, recette, projectiles: n,
    duree: Math.round((forme === 'rayon' ? b.ms + 150 * (n - 1) : b.ms) * recette.vie),
    nombre: forme === 'rayon' ? b.n * n : b.n,
    secousse: forme !== 'rayon' && !!recette.secousse && (forme === 'sphere' || forme === 'cube' || t === 'thunder'),
  };
}
/** Effet d'un gabarit du plateau ({ shape, fx, ray }). */
export const effetDuGabarit = (tpl) => choisirEffet({ type: tpl?.fx || null, forme: formeDuGabarit(tpl), projectiles: tpl?.ray || 1 });

const NOMBRES = { pair: 2, trio: 3, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10 };
const FORME_EN = { sphere: 'sphere', cylinder: 'sphere', emanation: 'sphere', cone: 'cone', line: 'ligne', cube: 'cube' };
const FORME_FR = { 'sphère': 'sphere', sphere: 'sphere', cylindre: 'sphere', 'émanation': 'sphere', emanation: 'sphere', 'cône': 'cone', cone: 'cone', ligne: 'ligne', cube: 'cube' };
/**
 * Effet d'un sort : { nom, type, forme, taille (pieds, zone), projectiles } lu dans son texte (anglais ou français,
 * toute version de règles), ou ses champs pour un sort maison ({ forme|shape, type|damageType, taille|size }).
 * Projectile magique → rayon de 3 fléchettes de force ; Boule de feu → sphère de 20 pieds de feu. Rien de reconnu → null.
 */
export function effetDuSort(sort) {
  if (!sort || typeof sort !== 'object') return null;
  const nom = String(sort.n || sort.name || sort.fr || '').slice(0, 80);
  // sort maison (ou choix à la main) : forme + type suffisent
  const fMain = sort.forme || ({ sphere: 'sphere', cone: 'cone', line: 'ligne', cube: 'cube', ray: 'rayon' })[sort.shape];
  if (FX_FORMES.includes(fMain)) {
    return { nom, type: typeFx(sort.type ?? sort.damageType), forme: fMain, taille: Number(sort.taille ?? sort.size) || null, projectiles: Math.max(1, Math.min(10, Number(sort.projectiles) || 1)) };
  }
  const txt = `${sort.d || ''} ${sort.desc || ''} ${sort.text || ''}`.replace(/\s+/g, ' ');
  if (!txt.trim()) return null;
  // type : le premier « X damage » / « dégâts de X » qui a un effet propre
  let type = null;
  for (const m of txt.matchAll(/\b([A-Za-z]+) damage\b|dégâts (?:de |d')?([a-zéèêàç]+)/gi)) { type = typeFx(m[1] || m[2]); if (type) break; }
  // fléchettes, rayons : un rayon par projectile
  const pr = txt.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|pair|trio|\d+)\s+(?:of\s+)?(?:glowing\s+|fiery\s+|beams? of\s+)?(darts?|rays?|beams?)\b/i)
    || txt.match(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|\d+)\s+(fléchettes?|rayons?)\b/i);
  // zone : « 20-foot-radius Sphere », « 15-foot Cone », « 100-foot-long, 5-foot-wide Line », « sphère de 6 mètres »
  let forme = null, taille = null;
  const z = txt.match(/\b(\d+)-foot(?:-radius|-long|-tall)?(?:,? \d+-foot-(?:wide|tall|radius))?,? (Sphere|Cylinder|Emanation|Cone|Line|Cube)\b/i);
  if (z) { forme = FORME_EN[z[2].toLowerCase()]; taille = Number(z[1]); } else {
    const zf = txt.match(/\b(sphère|cylindre|émanation|cône|ligne|cube) de (\d+(?:[.,]\d+)?) (mètres|m|pieds)\b/i);
    if (zf) { forme = FORME_FR[zf[1].toLowerCase()]; const v = Number(zf[2].replace(',', '.')); taille = /^p/i.test(zf[3]) ? v : Math.round(v / 0.3); }
  }
  if (!forme && pr) {
    const n = NOMBRES[pr[1].toLowerCase()] ?? Number(pr[1]);
    return { nom, type: type || (/\bdarts?\b|fléchettes?/i.test(pr[2]) ? 'force' : null), forme: 'rayon', taille: null, projectiles: Math.max(1, Math.min(10, n || 1)) };
  }
  // aucune zone dans le texte (certaines versions de règles la donnent ailleurs) : le type seul, le MJ choisit la forme
  if (!forme) return type ? { nom, type, forme: null, taille: null, projectiles: 1 } : null;
  return { nom, type, forme, taille, projectiles: 1 };
}

// ------------------------------------------------------------ qualité adaptée à l'appareil
export const SEUILS = Object.freeze({ bas: 50, haut: 57, tresBas: 28, fenetresBas: 2, fenetresHaut: 6 });
/** Part des particules gardées selon la qualité. */
export const PART = Object.freeze({ haute: 1, basse: 0.45, fixe: 0 });
/** Images par seconde d'une suite d'instants (ms) : médiane des écarts (un à-coup isolé ne compte pas). */
export function fpsDe(instants) {
  if (!instants || instants.length < 3) return null;
  const d = [];
  for (let i = 1; i < instants.length; i++) d.push(instants[i] - instants[i - 1]);
  d.sort((a, b) => a - b);
  const med = d[Math.floor(d.length / 2)];
  return med > 0 ? Math.round(10000 / med) / 10 : null;
}
/**
 * Qualité suivante après une fenêtre de mesure. etat : { niveau: 'haute'|'basse'|'fixe', bas, haut }.
 * Sous 50 i/s deux fenêtres de suite : qualité basse ; sous 28 deux fenêtres de suite en basse : version fixe (gardée
 * pour la séance) ; 57 et plus six fenêtres de suite en basse : retour à la haute (hystérésis, pas de va-et-vient).
 */
export function ajusterQualite(etat, fps) {
  const e = { niveau: 'haute', bas: 0, haut: 0, ...(etat || {}) };
  if (fps == null || e.niveau === 'fixe') return e;
  if (e.niveau === 'haute') {
    e.bas = fps < SEUILS.bas ? e.bas + 1 : 0;
    if (e.bas >= SEUILS.fenetresBas) return { niveau: 'basse', bas: 0, haut: 0 };
    return e;
  }
  // basse
  e.bas = fps < SEUILS.tresBas ? e.bas + 1 : 0;
  e.haut = fps >= SEUILS.haut ? e.haut + 1 : 0;
  if (e.bas >= SEUILS.fenetresBas) return { niveau: 'fixe', bas: 0, haut: 0 };
  if (e.haut >= SEUILS.fenetresHaut) return { niveau: 'haute', bas: 0, haut: 0 };
  return e;
}
/** Nombre de particules d'un effet à une qualité donnée (au moins 8 hors version fixe). */
export const particulesA = (effet, niveau) => (niveau === 'fixe' || !effet ? 0 : Math.max(8, Math.round(effet.nombre * (PART[niveau] ?? 1))));

// ------------------------------------------------------------ ce que le lecteur voit
/**
 * Cases où un effet ou une lumière peut se montrer : MJ (vue complète) → toutes ; sinon cases connues (pas « ? »),
 * révélées si le brouillard est actif, et vues par le groupe (lumière faible comprise) quand la vision est active.
 * m : modèle décodé (decodeMap) ; o : { gm, sight (niveaux de vue décodés, Uint8Array ou null) }.
 */
export function masqueVisible(m, { gm = false, sight = null } = {}) {
  const out = new Uint8Array(m.n);
  for (let i = 0; i < m.n; i++) {
    if (gm) { out[i] = 1; continue; }
    if (m.cells[i] === UNKNOWN) continue;
    if (m.fogOn && m.rev && m.rev[i] !== 'r') continue;
    if (sight && !(sight[i] > 0)) continue;
    out[i] = 1;
  }
  return out;
}
/** Cases d'une liste qui sont visibles (masqueVisible). */
export const cellulesVisibles = (cells, masque) => (cells || []).filter((i) => i >= 0 && i < masque.length && masque[i]);

// ------------------------------------------------------------ murs connus, lumière, ombres
const MUR = '#';
/**
 * Segments de murs CONNUS du lecteur (unités de carte) : arêtes entre une case de mur « # » connue et une case connue
 * qui n'en est pas un (passage, eau, porte…), et bord de la carte le long d'un passage. Une case « ? » (non révélée au
 * joueur) ne donne jamais de segment : ni le mur qu'elle cache, ni une ombre qui la dessinerait. Carrés : arêtes
 * alignées regroupées. → [[x0, y0, x1, y1], …]
 */
export function mursConnus(m) {
  const segs = [];
  const at = (c, r) => (c < 0 || r < 0 || c >= m.cols || r >= m.rows ? null : m.cells[r * m.cols + c]);
  const known = (ch) => ch != null && ch !== UNKNOWN;
  const bord = (a, b) => {
    // a et b : lettres de part et d'autre (null hors de la carte) ; mur si l'un est un mur connu et l'autre une case connue non murale
    if (a === UNKNOWN || b === UNKNOWN) return false;
    if (a == null) return known(b) && b !== MUR && isFloor(b);
    if (b == null) return known(a) && a !== MUR && isFloor(a);
    return (a === MUR) !== (b === MUR) && known(a) && known(b) && isFloor(a === MUR ? b : a);
  };
  if (m.kind === 'square') {
    const S = m.cell, X = (c) => m.ox + c * S, Y = (r) => m.oy + r * S;
    for (let r = 0; r <= m.rows; r++) for (let c = 0; c < m.cols;) {
      if (!bord(at(c, r - 1), at(c, r))) { c++; continue; }
      let e = c; while (e < m.cols && bord(at(e, r - 1), at(e, r))) e++;
      segs.push([X(c), Y(r), X(e), Y(r)]); c = e;
    }
    for (let c = 0; c <= m.cols; c++) for (let r = 0; r < m.rows;) {
      if (!bord(at(c - 1, r), at(c, r))) { r++; continue; }
      let e = r; while (e < m.rows && bord(at(c - 1, e), at(c, e))) e++;
      segs.push([X(c), Y(r), X(c), Y(e)]); r = e;
    }
    return segs;
  }
  for (let i = 0; i < m.n; i++) {
    const pts = cellCorners(m, i);
    const [x, y] = cellCenter(m, i);
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const j = cellAt(m, 2 * mx - x, 2 * my - y);
      if (j >= 0 && j < i) continue;
      if (bord(m.cells[i], j >= 0 ? m.cells[j] : null)) segs.push([a[0], a[1], b[0], b[1]]);
    }
  }
  return segs;
}
// cases « de sol » d'un souterrain (passage, porte, eau, éboulis, escalier) : les terrains de l'extérieur n'ont pas de murs
const isFloor = (ch) => '.+~%>'.includes(ch);

function interRayon(ox, oy, dx, dy, s) {
  // intersection du rayon (o + t·d, t ≥ 0) et du segment s ; renvoie t ou Infinity
  const [x1, y1, x2, y2] = s;
  const ex = x2 - x1, ey = y2 - y1;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((x1 - ox) * ey - (y1 - oy) * ex) / den;
  const u = ((x1 - ox) * dy - (y1 - oy) * dx) / den;
  return t >= 0 && u >= -1e-6 && u <= 1 + 1e-6 ? t : Infinity;
}
/**
 * Polygone éclairé par une lumière en (ox, oy) de portée R, arrêté par les segments (murs connus) : lancer de rayons
 * vers les extrémités des segments proches (± un souffle) et 48 rayons réguliers sur le cercle. → [[x, y], …] (sens trigo)
 */
export function polygoneVisibilite(ox, oy, R, segments) {
  const near = (segments || []).filter(([x1, y1, x2, y2]) => Math.min(x1, x2) <= ox + R && Math.max(x1, x2) >= ox - R && Math.min(y1, y2) <= oy + R && Math.max(y1, y2) >= oy - R);
  const angles = [];
  for (let k = 0; k < 48; k++) angles.push((k / 48) * Math.PI * 2);
  for (const [x1, y1, x2, y2] of near) for (const [px, py] of [[x1, y1], [x2, y2]]) {
    if (Math.hypot(px - ox, py - oy) > R * 1.5) continue;
    const a = Math.atan2(py - oy, px - ox);
    angles.push(a - 1e-4, a, a + 1e-4);
  }
  const pts = angles.map((a) => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let t = R;
    for (const s of near) t = Math.min(t, interRayon(ox, oy, dx, dy, s));
    return [Math.atan2(dy, dx), ox + dx * t, oy + dy * t];
  });
  pts.sort((p, q) => p[0] - q[0]);
  return pts.map(([, x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
/**
 * Ombre portée d'un jeton (cercle de centre t, rayon r) par une lumière l, longue de L : quadrilatère qui part des deux
 * points de tangence et s'éloigne de la lumière. null si la lumière est dans le jeton.
 */
export function ombreJeton(lx, ly, tx, ty, r, L) {
  const dx = tx - lx, dy = ty - ly, d = Math.hypot(dx, dy);
  if (d <= r * 1.02) return null;
  const a = Math.atan2(dy, dx), b = Math.asin(Math.min(1, r / d));
  const t = Math.sqrt(Math.max(0, d * d - r * r));
  const p1 = [lx + Math.cos(a - b) * t, ly + Math.sin(a - b) * t];
  const p2 = [lx + Math.cos(a + b) * t, ly + Math.sin(a + b) * t];
  const far = (p) => { const ux = p[0] - lx, uy = p[1] - ly, n = Math.hypot(ux, uy) || 1; return [p[0] + (ux / n) * L, p[1] + (uy / n) * L]; };
  return [p1, p2, far(p2), far(p1)].map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

// ------------------------------------------------------------ déplacement case par case
/**
 * Chemin d'un jeton de a vers b (unités de carte) : centres des cases traversées (la case de départ exclue), le point
 * d'arrivée exact en dernier ; au plus `max` étapes (échantillonnées). Même code en carrés et en hexagones.
 */
export function cheminCases(m, a, b, max = 10) {
  const i0 = cellAt(m, a.x, a.y), i1 = cellAt(m, b.x, b.y);
  if (i0 < 0 || i1 < 0 || i0 === i1) return [{ x: b.x, y: b.y }];
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(2, Math.ceil(d / (m.cell * 0.34)));
  const cells = [];
  for (let k = 1; k <= n; k++) {
    const i = cellAt(m, a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n);
    if (i >= 0 && i !== i0 && i !== cells[cells.length - 1]) cells.push(i);
  }
  let pts = cells.slice(0, -1).map((i) => { const [x, y] = cellCenter(m, i); return { x, y }; });
  if (pts.length > max - 1) { const keep = []; for (let k = 1; k < max; k++) keep.push(pts[Math.round((k * pts.length) / max)]); pts = keep.filter(Boolean); }
  pts.push({ x: b.x, y: b.y });
  return pts;
}
/** Durée d'un pas (ms) pour que le geste entier reste sous 0,6 s (charte). */
export const dureePas = (etapes) => Math.max(45, Math.min(110, Math.floor(560 / Math.max(1, etapes))));

// ------------------------------------------------------------ jetons vivants
const ETATS = { poisoned: 'poison', invisible: 'invisible', burning: 'flammes', ablaze: 'flammes', onfire: 'flammes', 'en-feu': 'flammes', enflamme: 'flammes' };
/**
 * États animés d'un combattant tel que le lecteur le reçoit (projeté par le serveur : un état ou une concentration
 * cachés n'y sont pas) : poison (bulles), invisible (miroitement), flammes, concentration (orbe). Au plus 3.
 */
export function etatsAnimes(c) {
  if (!c) return [];
  const out = new Set();
  for (const k of c.conditions || []) { const id = String(k).toLowerCase().replace(/[\s_]+/g, '-').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); if (ETATS[id]) out.add(ETATS[id]); }
  if (c.conc === true || c.concentration === true || (c.mon && c.mon.conc)) out.add('concentration');
  return [...out].slice(0, 3);
}

// ------------------------------------------------------------ moment du monde (chantier monde-atlas)
const MOMENTS = { aube: 'aube', dawn: 'aube', matin: 'jour', jour: 'jour', day: 'jour', midi: 'jour', noon: 'jour', apres: 'jour', crepuscule: 'crepuscule', 'crépuscule': 'crepuscule', dusk: 'crepuscule', soir: 'crepuscule', evening: 'crepuscule', nuit: 'nuit', night: 'nuit', minuit: 'nuit', midnight: 'nuit' };
const TEINTES = { aube: ['#e9a47a', 0.1], crepuscule: ['#c2603a', 0.12], nuit: ['#1d2b5c', 0.16] };
const METEOS = { pluie: 'pluie', rain: 'pluie', orage: 'orage', storm: 'orage', neige: 'neige', snow: 'neige', 'neige-fondue': 'neige', sleet: 'neige', brume: 'brume', overcast: 'nuageux', brouillard: 'brume', fog: 'brume', mist: 'brume', clair: 'clair', clear: 'clair', nuageux: 'nuageux', cloudy: 'nuageux', vent: 'vent', wind: 'vent' };
const TEINTES_METEO = { pluie: ['#4b5d78', 0.08], orage: ['#3a4256', 0.12], neige: ['#dfe8f5', 0.08], brume: ['#c9ced6', 0.1] };
/**
 * Lecture tolérante de lumiereDuMonde() (chantier monde-atlas) : n'importe quelle valeur → { moment, meteo, teinte }
 * (teinte : { couleur, opacite ≤ 0,18 } ou null = neutre). Absente, illisible ou inconnue : neutre, sans erreur.
 */
export function lumiereNormalisee(v) {
  const neutre = { moment: null, meteo: null, teinte: null };
  if (!v || typeof v !== 'object' || v.actif === false) return neutre;
  const clean = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const mo = MOMENTS[clean(v.moment ?? v.phase ?? v.momentDuJour ?? v.time)] || null;
  // météo : effet visible (forme v1 de monde-atlas : effet.genre), sinon averse du jour (meteo.precip.kind), sinon un mot
  const me = METEOS[clean(v.effet?.genre)] || METEOS[clean(v.meteo?.precip?.kind)] || METEOS[clean(v.meteo?.ciel)]
    || METEOS[clean(typeof v.meteo === 'object' ? v.meteo?.id ?? v.meteo?.type : v.meteo ?? v.weather)] || null;
  // voile proposé pour une carte par monde-atlas ({ r, g, b, a }) : pris tel quel (opacité bornée)
  const vo = v.voile;
  if (vo && [vo.r, vo.g, vo.b, vo.a].every((x) => Number.isFinite(Number(x))) && Number(vo.a) > 0) {
    const c = [vo.r, vo.g, vo.b].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))));
    return { moment: mo, meteo: me, teinte: { couleur: `rgb(${c.join(' ')})`, opacite: Math.min(0.18, Number(vo.a)) } };
  }
  let t = mo ? TEINTES[mo] : null;
  const tm = me ? TEINTES_METEO[me] : null;
  if (tm && (!t || tm[1] > t[1])) t = tm;
  return { moment: mo, meteo: me, teinte: t ? { couleur: t[0], opacite: Math.min(0.18, t[1]) } : null };
}

// ------------------------------------------------------------ relief (VP33)
export const RELIEF = Object.freeze({ inclinaison: 42, min: 22, max: 60, hauteurMur: 0.55 });
const rad = (d) => (d * Math.PI) / 180;
/**
 * Partie « relief » de la vue (repère local du calque, autour de son centre c) : écrasement vertical cos(t) après une
 * rotation r. Matrice affine [a, b, c, d, e, f] (comme DOMMatrix 2D) : x' = a x + c y + e, y' = b x + d y + f.
 */
export function matriceRelief(t, r, cx = 0, cy = 0) {
  const k = Math.cos(rad(t)), co = Math.cos(rad(r)), si = Math.sin(rad(r));
  // T(c) · Sy(k) · R(r) · T(-c)
  const a = co, b = k * si, c = -si, d = k * co;
  return [a, b, c, d, cx - (a * cx + c * cy), cy - (b * cx + d * cy)];
}
export const appliquer = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
/** Inverse d'une matrice affine (null si dégénérée). */
export function inverser(M) {
  const det = M[0] * M[3] - M[1] * M[2];
  if (Math.abs(det) < 1e-12) return null;
  const a = M[3] / det, b = -M[1] / det, c = -M[2] / det, d = M[0] / det;
  return [a, b, c, d, -(a * M[4] + c * M[5]), -(b * M[4] + d * M[5])];
}
export const composer = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
/** Décalage (unités du calque) du haut d'un mur de hauteur 1 vu sous l'inclinaison t et la rotation r : il « monte » à l'écran. */
export function decalageMur(t, r) {
  const k = Math.tan(rad(Math.max(0, Math.min(80, t))));
  const z = (v) => Math.round(v * 1000) / 1000 || 0; // jamais -0
  return { dx: z(-Math.sin(rad(r)) * k), dy: z(-Math.cos(rad(r)) * k) };
}
/** Bornes de l'inclinaison et rotation ramenée dans ]-180, 180]. */
export const borneRelief = (t, r) => ({ t: Math.max(RELIEF.min, Math.min(RELIEF.max, Number(t) || RELIEF.inclinaison)), r: ((((Number(r) || 0) + 180) % 360) + 360) % 360 - 180 });

// ------------------------------------------------------------ relief ombré des hexagones (VP8)
const ALT = { w: 0, s: 0.3, p: 1, f: 1.3, h: 2.3, m: 3.8 };
/**
 * Relief ombré d'une région : chaque terrain a une altitude ; une case plus haute que sa voisine du côté de la lumière
 * (en haut à gauche) est éclairée, plus basse : dans l'ombre. → { clair: [i], ombre: [i] } (cases connues seulement).
 */
export function reliefOmbre(m) {
  const clair = [], ombre = [];
  for (let i = 0; i < m.n; i++) {
    const h = ALT[m.cells[i]];
    if (h == null) continue;
    const [x, y] = cellCenter(m, i);
    const j = cellAt(m, x - m.cell * 0.75, y - m.cell * 0.75);
    const hj = j >= 0 ? ALT[m.cells[j]] : null;
    if (hj == null) continue;
    if (h - hj >= 0.8) clair.push(i); else if (hj - h >= 0.8) ombre.push(i);
  }
  return { clair, ombre };
}
