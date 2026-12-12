/* 4.0 (chantier cartes-v4) : algorithmes de cartographe, écrits à la main (aucune bibliothèque ; principes publiés
   seulement : Bridson 2007, Chaikin 1974, « marching squares », inondation par priorité de Barnes et al., placement
   d'étiquettes à positions candidates). Logique pure, sans DOM, déterministe : même entrée, même sortie, sur tout moteur.
   Testé par test/shared/cartographie.test.js. Utilisé par le rendu des cartes (views/_carte-dessin.js). */
import { rng, hashSeed } from './mapgen-base.js';

// ------------------------------------------------------------ hasard et bruit
/** Hachage entier → [0, 1) (reproductible, rapide). */
export function h01(a) {
  a = Math.imul(a ^ (a >>> 16), 0x45d9f3b); a = Math.imul(a ^ (a >>> 16), 0x45d9f3b);
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}
/** Bruit de valeur 2D lissé (graine entière) : (x, y) → [0, 1). Échelle 1 = une maille du réseau. */
export function bruit2(seed) {
  const s = (seed | 0) * 374761393;
  const v = (i, j) => h01((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ s) | 0);
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = sm(x - x0), ty = sm(y - y0);
    const a = v(x0, y0), b = v(x0 + 1, y0), c = v(x0, y0 + 1), d = v(x0 + 1, y0 + 1);
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };
}
/** Bruit fractal (somme d'octaves) : (x, y) → environ [0, 1). */
export function fbm(seed, octaves = 3) {
  const ns = Array.from({ length: octaves }, (_, k) => bruit2(seed + k * 1013));
  return (x, y) => {
    let s = 0, a = 1, t = 0, f = 1;
    for (let k = 0; k < octaves; k++) { s += ns[k](x * f, y * f) * a; t += a; a *= 0.5; f *= 2; }
    return s / t;
  };
}
export const graine = (txt) => hashSeed(String(txt ?? ''));

// ------------------------------------------------------------ Poisson (Bridson)
/**
 * Points jamais plus proches que r dans [0, w) × [0, h) (échantillonnage de Poisson, Bridson 2007). accept(x, y) :
 * filtre facultatif (zone permise) ; rayon(x, y) : rayon local facultatif (≥ r/2 et ≤ 2r) pour une densité variable.
 */
export function poisson(w, h, r, seed, { accept = null, k = 24, max = 60000, rayon = null } = {}) {
  const R = rng(typeof seed === 'number' ? seed : graine(seed));
  const cs = r / Math.SQRT2, gw = Math.ceil(w / cs) + 1, gh = Math.ceil(h / cs) + 1;
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts = [], act = [];
  const rr = (x, y) => (rayon ? Math.max(r * 0.5, Math.min(r * 2, rayon(x, y))) : r);
  const ok = (x, y, rad) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    if (accept && !accept(x, y)) return false;
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs), span = Math.ceil((rad * 2) / cs);
    for (let j = Math.max(0, gy - span); j <= Math.min(gh - 1, gy + span); j++) for (let i = Math.max(0, gx - span); i <= Math.min(gw - 1, gx + span); i++) {
      const p = grid[j * gw + i];
      if (p >= 0) { const dx = pts[p][0] - x, dy = pts[p][1] - y; if (dx * dx + dy * dy < rad * rad) return false; }
    }
    return true;
  };
  const add = (x, y) => { const id = pts.length; pts.push([x, y]); act.push(id); grid[Math.floor(y / cs) * gw + Math.floor(x / cs)] = id; };
  // amorces : une tentative par maille large (couvre les zones permises disjointes)
  const step = r * 4;
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) {
    const px = x + (R() - 0.5) * step, py = y + (R() - 0.5) * step;
    if (ok(px, py, rr(px, py))) add(px, py);
  }
  while (act.length && pts.length < max) {
    const ai = Math.floor(R() * act.length), [x, y] = pts[act[ai]];
    const rad = rr(x, y);
    let found = false;
    for (let t = 0; t < k; t++) {
      const a = R() * Math.PI * 2, d = rad * (1 + R());
      const nx = x + Math.cos(a) * d, ny = y + Math.sin(a) * d;
      if (ok(nx, ny, rr(nx, ny))) { add(nx, ny); found = true; break; }
    }
    if (!found) { act[ai] = act[act.length - 1]; act.pop(); }
  }
  return pts;
}

// ------------------------------------------------------------ courbes de niveau (marching squares)
/**
 * Isolignes d'un champ échantillonné sur un réseau régulier (nx × ny valeurs, pas `pas`, origine ox, oy). Le bord est
 * prolongé par `bord` (valeur sous le niveau : les contours se ferment). Renvoie [{ pts: [[x, y]…], ferme }].
 */
export function isolignes(champ, nx, ny, niveau, { pas = 1, ox = 0, oy = 0, bord = -1e9 } = {}) {
  // réseau élargi d'une maille de chaque côté (le bord) ; tableaux typés : une grande carte en produit des milliers
  const W = nx + 2, H = ny + 2;
  const val = new Float64Array(W * H).fill(bord);
  const haut = new Uint8Array(W * H);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[(j + 1) * W + i + 1] = champ[j * nx + i];
  for (let k = 0; k < W * H; k++) haut[k] = val[k] >= niveau ? 1 : 0;
  // arêtes : id unique ; position calculée une fois (NaN tant qu'elle ne l'est pas)
  const px = new Float64Array(W * H * 2).fill(NaN), py = new Float64Array(W * H * 2);
  const ptH = (i, j) => { const k = ((j + 1) * W + (i + 1)) * 2; if (px[k] !== px[k]) { const a = val[(j + 1) * W + i + 1], b = val[(j + 1) * W + i + 2]; const t = clampT((niveau - a) / (b - a)); px[k] = ox + i * pas + t * pas; py[k] = oy + j * pas; } return k; };
  const ptV = (i, j) => { const k = ((j + 1) * W + (i + 1)) * 2 + 1; if (px[k] !== px[k]) { const a = val[(j + 1) * W + i + 1], b = val[(j + 2) * W + i + 1]; const t = clampT((niveau - a) / (b - a)); px[k] = ox + i * pas; py[k] = oy + j * pas + t * pas; } return k; };
  const sa = [], sb = [];
  const seg = (a, b) => { sa.push(a); sb.push(b); };
  for (let j = -1; j < ny; j++) {
    const r0 = (j + 1) * W, r1_ = (j + 2) * W;
    for (let i = -1; i < nx; i++) {
      const cas = haut[r0 + i + 1] * 8 + haut[r0 + i + 2] * 4 + haut[r1_ + i + 2] * 2 + haut[r1_ + i + 1];
      if (cas === 0 || cas === 15) continue;
      // segments orientés : l'intérieur (≥ niveau) à gauche
      switch (cas) {
        case 1: seg(ptH(i, j + 1), ptV(i, j)); break;
        case 2: seg(ptV(i + 1, j), ptH(i, j + 1)); break;
        case 3: seg(ptV(i + 1, j), ptV(i, j)); break;
        case 4: seg(ptH(i, j), ptV(i + 1, j)); break;
        case 5: { const mid = (val[r0 + i + 1] + val[r0 + i + 2] + val[r1_ + i + 2] + val[r1_ + i + 1]) / 4 >= niveau; if (mid) { seg(ptH(i, j), ptV(i, j)); seg(ptH(i, j + 1), ptV(i + 1, j)); } else { seg(ptH(i, j), ptV(i + 1, j)); seg(ptH(i, j + 1), ptV(i, j)); } break; }
        case 6: seg(ptH(i, j), ptH(i, j + 1)); break;
        case 7: seg(ptH(i, j), ptV(i, j)); break;
        case 8: seg(ptV(i, j), ptH(i, j)); break;
        case 9: seg(ptH(i, j + 1), ptH(i, j)); break;
        case 10: { const mid = (val[r0 + i + 1] + val[r0 + i + 2] + val[r1_ + i + 2] + val[r1_ + i + 1]) / 4 >= niveau; if (mid) { seg(ptV(i, j), ptH(i, j + 1)); seg(ptV(i + 1, j), ptH(i, j)); } else { seg(ptV(i, j), ptH(i, j)); seg(ptV(i + 1, j), ptH(i, j + 1)); } break; }
        case 11: seg(ptV(i + 1, j), ptH(i, j)); break;
        case 12: seg(ptV(i, j), ptV(i + 1, j)); break;
        case 13: seg(ptH(i, j + 1), ptV(i + 1, j)); break;
        case 14: seg(ptV(i, j), ptH(i, j + 1)); break;
        default:
      }
    }
  }
  // chaînage : chaque arête est le départ d'au plus un segment
  const from = new Int32Array(W * H * 2).fill(-1);
  for (let k = 0; k < sa.length; k++) from[sa[k]] = k;
  const used = new Uint8Array(sa.length);
  const out = [];
  for (let k = 0; k < sa.length; k++) {
    if (used[k]) continue;
    const chain = [sa[k]];
    let cur = k;
    while (cur >= 0 && !used[cur]) { used[cur] = 1; chain.push(sb[cur]); cur = from[sb[cur]]; }
    const ferme = chain[0] === chain[chain.length - 1];
    const pts = chain.map((e) => [px[e], py[e]]);
    if (ferme) pts.pop();
    out.push({ pts, ferme });
  }
  // relier les morceaux ouverts qui se suivent (ordre de parcours)
  return joindre(out);
}
const clampT = (t) => (Number.isFinite(t) ? Math.max(0.02, Math.min(0.98, t)) : 0.5);
function joindre(list) {
  const ouverts = list.filter((c) => !c.ferme), fermes = list.filter((c) => c.ferme);
  const key = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
  let change = true;
  while (change) {
    change = false;
    for (let a = 0; a < ouverts.length && !change; a++) for (let b = 0; b < ouverts.length; b++) {
      if (a === b) continue;
      const A = ouverts[a], B = ouverts[b];
      if (key(A.pts[A.pts.length - 1]) === key(B.pts[0])) { A.pts = A.pts.concat(B.pts.slice(1)); ouverts.splice(b, 1); change = true; break; }
    }
  }
  for (const c of ouverts) if (c.pts.length > 2 && key(c.pts[0]) === key(c.pts[c.pts.length - 1])) { c.pts.pop(); c.ferme = true; }
  return [...fermes, ...ouverts];
}

// ------------------------------------------------------------ lissage et tracé
/** Lissage de Chaikin (coupe des coins), n passes ; une ligne ouverte garde ses extrémités. */
export function chaikin(pts, n = 2, ferme = true) {
  let p = pts;
  for (let it = 0; it < n; it++) {
    if (p.length < 3) return p;
    const q = [];
    const L = p.length;
    if (!ferme) q.push(p[0]);
    for (let k = 0; k < (ferme ? L : L - 1); k++) {
      const a = p[k], b = p[(k + 1) % L];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!ferme) q.push(p[L - 1]);
    p = q;
  }
  return p;
}
/** Décalage d'une ligne par un bruit le long de sa normale (bords irréguliers). amp en unités de carte. */
export function bruiter(pts, amp, seed, echelle = 1, ferme = true) {
  if (!amp) return pts;
  const n = bruit2(seed);
  const L = pts.length;
  return pts.map((p, k) => {
    const a = pts[(k - 1 + L) % L], b = pts[(k + 1) % L];
    if (!ferme && (k === 0 || k === L - 1)) return p;
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const d = Math.hypot(nx, ny) || 1; nx /= d; ny /= d;
    const v = (n(p[0] / echelle, p[1] / echelle) - 0.5) * 2 * amp;
    return [p[0] + nx * v, p[1] + ny * v];
  });
}
/** Simplifie une ligne : retire les points à moins de `tol` du précédent gardé. */
export function alleger(pts, tol) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) { const q = out[out.length - 1]; if (Math.hypot(pts[k][0] - q[0], pts[k][1] - q[1]) >= tol) out.push(pts[k]); }
  return out;
}
// une décimale ; entiers seulement (conversion rapide), même texte que String(Math.round(v * 10) / 10)
const r1p = (n) => (n % 10 === 0 ? String(n / 10) : `${(n - (n % 10)) / 10}.${n % 10}`);
const r1 = (v) => { const n = Math.round(v * 10); return n < 0 ? '-' + r1p(-n) : r1p(n); };
/** Chemin SVG d'une ligne (absolu, une décimale). */
export function cheminD(pts, ferme = true) {
  if (!pts.length) return '';
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let k = 1; k < pts.length; k++) d += `L${r1(pts[k][0])} ${r1(pts[k][1])}`;
  return ferme ? d + 'Z' : d;
}
/** Aire signée d'un anneau (positive : sens horaire en coordonnées écran). */
export function aire(pts) {
  let s = 0;
  for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
/** Longueur d'une ligne. */
export function longueur(pts, ferme = false) {
  let s = 0;
  for (let k = 1; k < pts.length; k++) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  if (ferme && pts.length > 2) s += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return s;
}

// ------------------------------------------------------------ écoulement (rivières)
/**
 * Écoulement sur un graphe de cases : inondation par priorité depuis les exutoires (eau, bord), donc chaque case
 * s'écoule vers la mer, un lac ou le bord de la carte (les cuvettes sont comblées). alt : altitudes ; voisins(i) ;
 * exutoire(i) : vrai pour la mer, les lacs et le bord. Renvoie { vers (Int32Array, -1 aux exutoires), flux }.
 */
export function ecoulement(n, alt, voisins, exutoire) {
  const vers = new Int32Array(n).fill(-1), vu = new Uint8Array(n), h = Float64Array.from(alt), ordre = [];
  // tas binaire (altitude, puis indice : ordre reproductible)
  const P = [], I = [];
  const less = (a, b) => P[a] < P[b] || (P[a] === P[b] && I[a] < I[b]);
  const sw = (a, b) => { [P[a], P[b]] = [P[b], P[a]]; [I[a], I[b]] = [I[b], I[a]]; };
  const push = (p, i) => { P.push(p); I.push(i); for (let k = I.length - 1; k > 0;) { const u = (k - 1) >> 1; if (!less(k, u)) break; sw(k, u); k = u; } };
  const pop = () => { const top = I[0], last = I.length - 1; sw(0, last); P.pop(); I.pop(); for (let k = 0; ;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < I.length && less(l, m)) m = l; if (r < I.length && less(r, m)) m = r; if (m === k) break; sw(k, m); k = m; } return top; };
  for (let i = 0; i < n; i++) if (exutoire(i)) { vu[i] = 1; push(h[i], i); }
  while (I.length) {
    const c = pop();
    ordre.push(c);
    for (const j of voisins(c)) {
      if (vu[j]) continue;
      vu[j] = 1; vers[j] = c;
      if (h[j] <= h[c]) h[j] = h[c] + 1e-4;
      push(h[j], j);
    }
  }
  const flux = new Float64Array(n).fill(1);
  for (let k = ordre.length - 1; k >= 0; k--) { const i = ordre[k]; if (vers[i] >= 0) flux[vers[i]] += flux[i]; }
  return { vers, flux, alt: h };
}

// ------------------------------------------------------------ étiquettes sans collision
/** Boîtes qui se chevauchent (marge m). */
export const chevauche = (a, b, m = 0) => a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
/**
 * Place des étiquettes sans collision. items : [{ id, x, y, w, h, prio, pos?: [[dx, dy]…] (centre de l'étiquette par
 * rapport à l'ancre ; défaut : en haut à droite, en bas à droite, en haut à gauche, en bas à gauche, centre), libre?:
 * bool (garder même en collision) }]. obstacles : boîtes à éviter (symboles). cadre : { x, y, w, h }.
 * Ordre : priorité décroissante, puis l'ordre donné. Renvoie [{ id, x, y, w, h, cache }] (x, y : centre retenu).
 */
export function placerEtiquettes(items, obstacles = [], cadre = null) {
  const ordre = items.map((it, k) => [it, k]).sort((a, b) => (b[0].prio || 0) - (a[0].prio || 0) || a[1] - b[1]);
  const poses = [], out = new Array(items.length);
  for (const [it, k] of ordre) {
    const cands = it.pos || [[it.w / 2 + it.h * 0.35, -it.h * 0.75], [it.w / 2 + it.h * 0.35, it.h * 0.75], [-it.w / 2 - it.h * 0.35, -it.h * 0.75], [-it.w / 2 - it.h * 0.35, it.h * 0.75], [0, -it.h * 1.1], [0, it.h * 1.1], [0, 0]];
    let best = null;
    cands.forEach(([dx, dy], c) => {
      const b = { x: it.x + dx - it.w / 2, y: it.y + dy - it.h / 2, w: it.w, h: it.h };
      let pen = c * 0.1;
      for (const p of poses) if (chevauche(b, p, it.h * 0.15)) pen += 10;
      for (const o of obstacles) if (chevauche(b, o)) pen += 3;
      if (cadre && (b.x < cadre.x || b.y < cadre.y || b.x + b.w > cadre.x + cadre.w || b.y + b.h > cadre.y + cadre.h)) pen += 6;
      if (!best || pen < best.pen) best = { pen, b, dx, dy };
    });
    const cache = best.pen >= 10 && !it.libre;
    if (!cache) poses.push(best.b);
    out[k] = { id: it.id, x: it.x + best.dx, y: it.y + best.dy, w: it.w, h: it.h, cache };
  }
  return out;
}
/** Largeur approchée d'un texte (police proportionnelle) : assez juste pour éviter les collisions. */
export const largeurTexte = (txt, taille, serre = 1) => String(txt).length * taille * 0.56 * serre + taille * 0.2;

// ------------------------------------------------------------ image en niveaux de gris (relief ombré)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (bytes) => { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Base 64 d'octets (sans dépendance au navigateur ni à Node). */
export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] + (b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c === undefined ? '=' : B64[c & 63]);
  }
  return s;
}
/**
 * PNG d'une couleur unique dont seule l'opacité varie (relief ombré : une image d'ombre, une de lumière), en adresse
 * « data: ». rgb : [r, g, b] ; alpha : Uint8Array w × h. Blocs zlib non compressés (aucune bibliothèque).
 */
export function pngAlpha(w, h, rgb, alpha) {
  const rgba = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) { rgba[k * 4] = rgb[0]; rgba[k * 4 + 1] = rgb[1]; rgba[k * 4 + 2] = rgb[2]; rgba[k * 4 + 3] = alpha[k]; }
  return pngRGBA(w, h, rgba);
}
/** 4.0 (cartes-montagnes) : PNG en couleurs et opacité par pixel (rgba : Uint8Array w × h × 4), en adresse « data: ». */
export function pngRGBA(w, h, rgba) {
  const raw = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const o = y * (1 + w * 4);
    raw[o] = 0;
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), o + 1);
  }
  // zlib : en-tête, blocs « stockés » de 65 535 octets au plus, Adler-32
  const nb = Math.ceil(raw.length / 65535) || 1;
  const z = new Uint8Array(2 + raw.length + nb * 5 + 4);
  z[0] = 0x78; z[1] = 0x01;
  let p = 2;
  for (let b = 0; b < nb; b++) {
    const s = b * 65535, len = Math.min(65535, raw.length - s);
    z[p++] = b === nb - 1 ? 1 : 0; z[p++] = len & 255; z[p++] = len >> 8; z[p++] = ~len & 255; z[p++] = (~len >> 8) & 255;
    z.set(raw.subarray(s, s + len), p); p += len;
  }
  let a = 1, bb = 0;
  for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; bb = (bb + a) % 65521; }
  const ad = ((bb << 16) | a) >>> 0;
  z[p++] = ad >>> 24; z[p++] = (ad >>> 16) & 255; z[p++] = (ad >>> 8) & 255; z[p++] = ad & 255;
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z.subarray(0, p)), chunk('IEND', new Uint8Array(0))];
  const all = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let q = 0; for (const x of parts) { all.set(x, q); q += x.length; }
  return 'data:image/png;base64,' + base64(all);
}

// ------------------------------------------------------------ noms de lieux
const DEBUTS = ['Bra', 'Cor', 'Val', 'Mor', 'Bel', 'Ros', 'Gal', 'Ker', 'Lan', 'Fon', 'Sau', 'Tor', 'Ver', 'Aub', 'Dur', 'Esc', 'Mar', 'Pel', 'Rav', 'Sil', 'Ost', 'Hal', 'Bru', 'Cal', 'Fal', 'Gor', 'Mal', 'Arn', 'Bri', 'Lor'];
const MILIEUX = ['', '', '', 'e', 'i', 'a', 'o', 'en', 'an', 'ou', 'er', 'ar'];
const FINS = {
  village: ['bourg', 'mont', 'val', 'ac', 'ignac', 'ville', 'court', 'lieu', 'ec', 'ais', 'ange', 'oux', 'enne'],
  foret: ['sylve', 'bois', 'feuille', 'ombre', 'brune', 'fane', 'mousse'],
  montagne: ['croc', 'roc', 'pic', 'crête', 'dent', 'cime', 'serre'],
  eau: ['lac', 'mer', 'onde', 'eau', 'flots', 'rive'],
  marais: ['fange', 'brume', 'vase', 'jonc', 'mare'],
  // 4.0 (cartes-v4-2) : continents et royaumes d'une carte du monde
  royaume: ['ance', 'onie', 'garde', 'marche', 'orie', 'ande', 'terre'],
};
/** Nom de lieu inventé (syllabes), reproductible : genre ∈ village, foret, montagne, eau, marais, royaume. */
export function nomLieu(seed, genre = 'village') {
  const R = rng(typeof seed === 'number' ? seed : graine(seed));
  const d = DEBUTS[Math.floor(R() * DEBUTS.length)], m = MILIEUX[Math.floor(R() * MILIEUX.length)];
  const fins = FINS[genre] || FINS.village;
  const fin = fins[Math.floor(R() * fins.length)];
  let nom = d + m + fin;
  const tete = d + m;
  if (genre !== 'village' && genre !== 'royaume' && R() < 0.45 && tete.length >= 4) nom = fin.charAt(0).toUpperCase() + fin.slice(1) + '-' + tete;
  nom = nom.replace(/([aeiouyê])\1+/g, '$1');
  return nom.charAt(0).toUpperCase() + nom.slice(1);
}
