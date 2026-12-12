/* 4.0 (chantier cartes-montagnes) : le relief DESSINÉ des cartes de terrain (régions, monde), commun à toutes les encres.
   1. Un champ d'altitude continu tiré des seules masses de terrain (jamais des cases : aucun bord d'hexagone dans
      l'ombrage) : distance au bord des massifs (le cœur d'une chaîne est le plus haut), crêtes d'un bruit « en arête »,
      collines en croupes douces, pente vers les plaines, fonds des lacs et vallées creusées par les rivières.
   2. Des formes vues de profil, posées sur leur base : sommets sur les crêtes (Poisson à rayon variable : grands pics
      espacés au cœur, contreforts serrés au bord), croupes dans les collines ; jamais sur l'eau, un nom, un symbole, une
      rivière ou une route (elles passent entre les pics).
   3. L'occultation de l'avant vers l'arrière (« horizon flottant ») : chaque forme n'est gardée que là où une forme plus
      proche ne la cache pas. Les parties visibles ne se recouvrent plus : une poignée de chemins suffit, quel que soit le
      nombre de pics, et le chevauchement de l'arrière vers l'avant reste juste.
   Logique pure, sans DOM, déterministe (aucun tirage du générateur : un hasard haché à part). Testé par
   test/shared/relief.test.js ; dessiné à l'encre par web/src/views/_carte-relief.js. */
import { poisson, fbm, h01 } from './cartographie.js';

const INF = 1e20;

// ------------------------------------------------------------ distances (transformée exacte)
function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
/**
 * Distance euclidienne (en mailles) de chaque point d'un masque (nx × ny, vrai = dedans) au plus proche point du
 * dehors ; 0 dehors. Transformée exacte en deux passes (Felzenszwalb et Huttenlocher, 2012). Le bord du réseau n'est
 * pas une limite (un massif coupé par le bord de la carte continue au-delà) ; plafonnée à `max`.
 */
export function distanceInterieure(masque, nx, ny, max = 1e4) {
  const N = Math.max(nx, ny);
  const g = new Float64Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) g[k] = masque[k] ? INF : 0;
  const f = new Float64Array(N), d = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) f[j] = g[j * nx + i];
    edt1(f, ny, d, v, z);
    for (let j = 0; j < ny; j++) g[j * nx + i] = d[j];
  }
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) f[i] = g[j * nx + i];
    edt1(f, nx, d, v, z);
    for (let i = 0; i < nx; i++) out[j * nx + i] = Math.min(max, Math.sqrt(d[i]));
  }
  return out;
}

/** Valeur d'un champ du réseau (pas `pas`) en un point quelconque (bilinéaire, bord prolongé). */
export function echantillon(G, champ, x, y) {
  const fx = Math.max(0, Math.min(G.nx - 1.001, x / G.pas)), fy = Math.max(0, Math.min(G.ny - 1.001, y / G.pas));
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * G.nx + i;
  return (champ[k] * (1 - tx) + champ[k + 1] * tx) * (1 - ty) + (champ[k + G.nx] * (1 - tx) + champ[k + G.nx + 1] * tx) * ty;
}

/** Flou de boîte 3 × 3 (deux passes séparables), n fois : adoucit les marches d'un champ échantillonné. */
function adoucir(H, nx, ny, n = 2) {
  const t = new Float32Array(nx * ny);
  for (let p = 0; p < n; p++) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      t[k] = (H[k - (i > 0 ? 1 : 0)] + H[k] + H[k + (i < nx - 1 ? 1 : 0)]) / 3;
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      H[k] = (t[k - (j > 0 ? nx : 0)] + t[k] + t[k + (j < ny - 1 ? nx : 0)]) / 3;
    }
  }
}

// ------------------------------------------------------------ champ d'altitude
/** Seuil des masses de terrain (le même que celui des contours dessinés : l'ombrage épouse les masses peintes). */
export const SEUIL_MASSE = 0.45;

/**
 * Champ d'altitude d'une carte de terrain. F : réseau des terrains lissés ({ nx, ny, pas, S, ch: { m, h, w … } }, la
 * fraction de chaque terrain autour de chaque point) ; sd : graine du dessin ; o.rivieres : lignes des rivières
 * ([[x, y]…], en unités de carte), qui creusent leur vallée. Renvoie { nx, ny, pas, S, H (altitude ≈ 0..1), coeur (0 hors
 * des montagnes → 1 au cœur de la chaîne), colline (0..1), pente (norme du gradient, par case), pres (1 dans les montagnes,
 * décroît à leur pied), axe (0 au bord d'un massif → 1 sur sa ligne de crête) }.
 */
export function champRelief(F, sd, o = {}) {
  const { nx, ny, pas, S, ch } = F;
  const n = nx * ny;
  const mM = new Uint8Array(n), mHM = new Uint8Array(n), mOut = new Uint8Array(n), mW = new Uint8Array(n), mR = new Uint8Array(n).fill(1);
  for (let k = 0; k < n; k++) {
    mM[k] = ch.m[k] >= SEUIL_MASSE ? 1 : 0;
    mHM[k] = ch.m[k] + ch.h[k] >= SEUIL_MASSE ? 1 : 0;
    mOut[k] = 1 - mHM[k];
    mW[k] = ch.w[k] >= SEUIL_MASSE ? 1 : 0;
  }
  // rivières tracées sur le réseau (un point tous les demi-pas) : la distance à la rivière creuse la vallée
  let riv = false;
  for (const l of o.rivieres || []) for (let q = 1; q < l.length; q++) {
    const [ax, ay] = l[q - 1], [bx, by] = l[q];
    const nb = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (pas * 0.5)));
    for (let s = 0; s <= nb; s++) {
      const x = ax + ((bx - ax) * s) / nb, y = ay + ((by - ay) * s) / nb;
      const i = Math.round(x / pas), j = Math.round(y / pas);
      if (i >= 0 && j >= 0 && i < nx && j < ny) { mR[j * nx + i] = 0; riv = true; }
    }
  }
  const dM = distanceInterieure(mM, nx, ny), dHM = distanceInterieure(mHM, nx, ny), dOut = distanceInterieure(mOut, nx, ny);
  const dW = distanceInterieure(mW, nx, ny), dR = riv ? distanceInterieure(mR, nx, ny) : null;
  const horsM = new Uint8Array(n); for (let k = 0; k < n; k++) horsM[k] = 1 - mM[k];
  const dHorsM = distanceInterieure(horsM, nx, ny);
  // axe de chaque chaîne : la distance au bord rapportée à la plus grande de son massif (1 sur la ligne de crête,
  // quelle que soit la largeur de la chaîne)
  const comp = new Int32Array(n).fill(-1), maxComp = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (!mM[k0] || comp[k0] >= 0) continue;
    const id = maxComp.length, pile = [k0];
    comp[k0] = id; let mx = 0;
    while (pile.length) {
      const k = pile.pop(), i = k % nx, j = (k - i) / nx;
      if (dM[k] > mx) mx = dM[k];
      if (i > 0 && mM[k - 1] && comp[k - 1] < 0) { comp[k - 1] = id; pile.push(k - 1); }
      if (i < nx - 1 && mM[k + 1] && comp[k + 1] < 0) { comp[k + 1] = id; pile.push(k + 1); }
      if (j > 0 && mM[k - nx] && comp[k - nx] < 0) { comp[k - nx] = id; pile.push(k - nx); }
      if (j < ny - 1 && mM[k + nx] && comp[k + nx] < 0) { comp[k + nx] = id; pile.push(k + nx); }
    }
    maxComp.push(mx);
  }
  const k2 = pas / S; // mailles → cases
  const a1 = fbm(sd + 31, 2), a2 = fbm(sd + 33, 2), douce = fbm(sd + 37, 3);
  // bruit « en arête » : 1 sur la crête, 0 au fond des vallons (valeurs étirées : le bruit fractal reste près de 0,5)
  const crete = (x, y, b) => { const v = Math.max(0, Math.min(1, (b(x, y) - 0.5) * 2.4 + 0.5)); return 1 - Math.abs(2 * v - 1); };
  const H = new Float32Array(n), coeur = new Float32Array(n), colline = new Float32Array(n), pres = new Float32Array(n), axe = new Float32Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = i * pas, y = j * pas;
    // distances en cases ; le bord d'une masse passe entre deux points du réseau (− une demi-maille)
    const dm = Math.max(0, dM[k] - 0.5) * k2, dh = Math.max(0, dHM[k] - 0.5) * k2, dho = Math.max(0, dOut[k] - 0.5) * k2;
    const dw = Math.max(0, dW[k] - 0.5) * k2;
    const c = 1 - Math.exp(-dm / 0.8);
    const hi = mHM[k] ? 1 - Math.exp(-dh / 0.7) : 0;
    const ar = 0.62 * crete(x / (S * 0.95), y / (S * 0.95), a1) + 0.38 * crete(x / (S * 0.45), y / (S * 0.45), a2);
    const s = douce(x / (S * 1.4), y / (S * 1.4));
    let h = 0.3 + 0.03 * (s - 0.5);
    // hautes terres (collines et montagnes) : le sol monte doucement depuis la plaine, sans marche au bord
    h += mHM[k] ? 0.05 + 0.1 * hi : 0.05 * Math.exp(-dho / 0.45);
    // croupes des collines
    h += 0.09 * hi * (1 - c) * (s - 0.42);
    // chaîne : le cœur le plus haut, crêtes et vallons du bruit en arête
    h += c * (0.2 + 0.1 * c + 0.34 * ar * ar);
    // lacs et mer : le fond descend depuis la rive
    if (mW[k]) h -= 0.2 * (1 - Math.exp(-dw / 0.6));
    // vallée de la rivière (surtout dans les hauteurs)
    if (dR) { const dr = dR[k] * k2; if (dr < 1.2) h -= 0.07 * Math.exp(-((dr / 0.32) ** 2)) * (0.3 + c + 0.6 * hi); }
    H[k] = h; coeur[k] = c; colline[k] = hi * (1 - c); pres[k] = mM[k] ? 1 : Math.exp(-Math.max(0, dHorsM[k] - 0.5) * k2 / 0.7);
    axe[k] = mM[k] ? Math.max(0, dM[k] - 0.5) / Math.max(0.5, maxComp[comp[k]] - 0.5) : 0;
  }
  adoucir(H, nx, ny, 2);
  const pente = new Float32Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = (ii, jj) => H[Math.max(0, Math.min(ny - 1, jj)) * nx + Math.max(0, Math.min(nx - 1, ii))];
    pente[j * nx + i] = Math.hypot(a(i + 1, j) - a(i - 1, j), a(i, j + 1) - a(i, j - 1)) * (S / (2 * pas));
  }
  return { nx, ny, pas, S, sd, H, coeur, colline, pente, pres, axe };
}

/** Lumière unique de la carte : du nord-ouest, haute de 32° (celle de l'ombrage ; le versant ouest des pics est clair). */
export const LUMIERE = Object.freeze((() => { const v = [-0.6, -0.62, 0.55], n = Math.hypot(...v); return v.map((c) => c / n); })());

/**
 * Ombrage du champ (une seule lumière, LUMIERE), sur un réseau plus fin que celui du champ (q fois, selon la taille de
 * la carte : budget de pixels) où s'ajoutent les crêtes et ravines fines des montagnes et les croupes des collines.
 * Renvoie { w, h, pas, ombre, lum } : deux opacités (0..255) par pixel, l'ombre et la lumière.
 * z : exagération du relief ; plat : éclairement d'un plat (au-dessous : ombre ; au-dessus : lumière).
 */
export function ombrage(R, { z = 5.5, plat = 0.6, ombreMax = 120, lumMax = 95, budget = 140000, detail = 1 } = {}) {
  const { nx, ny, S, pas } = R;
  const q = Math.max(1, Math.min(3, Math.sqrt(budget / (nx * ny))));
  const fp = pas / q, w = Math.max(2, Math.round(((nx - 1) * pas) / fp) + 1), h = Math.max(2, Math.round(((ny - 1) * pas) / fp) + 1);
  const Hf = new Float32Array(w * h);
  const b1 = fbm((R.sd | 0) + 51, 2), b2 = fbm((R.sd | 0) + 53, 2);
  const crete = (x, y, b) => { const v = Math.max(0, Math.min(1, (b(x, y) - 0.5) * 2.4 + 0.5)); return 1 - Math.abs(2 * v - 1); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i * fp, y = j * fp;
    let v = echantillon(R, R.H, x, y);
    if (detail) {
      const c = echantillon(R, R.coeur, x, y), co = echantillon(R, R.colline, x, y);
      if (c > 0.02) v += c * 0.07 * (crete(x / (S * 0.42), y / (S * 0.42), b1) - 0.55);
      if (co > 0.02) v += co * 0.035 * (b2(x / (S * 0.55), y / (S * 0.55)) - 0.5);
    }
    Hf[j * w + i] = v;
  }
  const ombre = new Uint8Array(w * h), lum = new Uint8Array(w * h);
  const g = (z * S) / (2 * fp);
  const [lx, ly, lz] = LUMIERE;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = (ii, jj) => Hf[Math.max(0, Math.min(h - 1, jj)) * w + Math.max(0, Math.min(w - 1, ii))];
    const dx = (a(i + 1, j) - a(i - 1, j)) * g, dy = (a(i, j + 1) - a(i, j - 1)) * g;
    const nn = Math.hypot(dx, dy, 1);
    const s = (-dx * lx - dy * ly + lz) / nn;
    const k = j * w + i, alt = Hf[k];
    if (s < plat) ombre[k] = Math.min(ombreMax, Math.round((plat - s) * 230 * (0.45 + alt)));
    else lum[k] = Math.min(lumMax, Math.round((s - plat) * 240));
  }
  return { w, h, pas: fp, ombre, lum };
}

// ------------------------------------------------------------ formes de profil
const lerp = (a, b, t) => a + (b - a) * t;
/** Ordonnée d'une polyligne de x croissant en x (hors de son étendue : son extrémité la plus proche). */
export function ordonnee(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  const L = pts.length;
  if (x >= pts[L - 1][0]) return pts[L - 1][1];
  let lo = 0, hi = L - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] <= x) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi], d = b[0] - a[0];
  return d > 0 ? a[1] + ((b[1] - a[1]) * (x - a[0])) / d : Math.min(a[1], b[1]);
}

/** Profil d'un pic : base (x, yb), demi-largeur w, hauteur h ; v(q) : hasard propre au pic. */
function profilPic(x, yb, w, h, v, neige) {
  const ax = x + (v(1) - 0.5) * 0.45 * w, ya = yb - h;
  const x0 = x - w * (0.9 + 0.2 * v(2)), x1 = x + w * (0.9 + 0.2 * v(3));
  const p = 1.25 + 0.35 * v(4), p2 = 1.2 + 0.4 * v(5);
  const haut = (t, pp) => h * Math.pow(t, pp);
  // flanc ouest (éclairé) : concave, parfois un épaulement
  const top = [[x0, yb]];
  const t1 = 0.3 + 0.12 * v(6), t2 = 0.62 + 0.12 * v(7), ep = v(8) < 0.35 ? 0.1 * h : 0;
  top.push([lerp(x0, ax, t1), yb - haut(t1, p) - ep * 0.6], [lerp(x0, ax, t2), yb - haut(t2, p) - ep], [ax, ya]);
  // flanc est (à l'ombre) : parfois un sommet secondaire
  if (v(9) < 0.4) {
    const s1 = 0.22 + 0.06 * v(10), s2 = 0.42 + 0.08 * v(11), hs = 0.7 + 0.12 * v(12);
    top.push([lerp(ax, x1, s1), yb - h * (hs - 0.1)], [lerp(ax, x1, s2), yb - h * hs], [lerp(ax, x1, 0.72), yb - h * 0.3 * hs]);
  } else {
    const s1 = 0.3 + 0.1 * v(10), s2 = 0.66 + 0.1 * v(11);
    top.push([lerp(ax, x1, s1), yb - haut(1 - s1, p2)], [lerp(ax, x1, s2), yb - haut(1 - s2, p2)]);
  }
  top.push([x1, yb]);
  // arête qui sépare les deux versants : de la pointe vers la base, penchée à l'est
  const e = x1 - ax;
  const arete = [[ax, ya], [ax + e * (0.04 + 0.05 * v(13)), lerp(ya, yb, 0.38)], [ax + e * (0.1 + 0.07 * v(14)), lerp(ya, yb, 0.72)], [ax + e * (0.14 + 0.08 * v(15)), yb]];
  // neige : une ligne en dents de scie sous la pointe des plus hauts sommets
  let ligneNeige = null;
  if (neige) {
    const yn = ya + h * (0.22 + 0.1 * v(16));
    const xl = croisement(top, yn, 0, ax), xr = croisement(top, yn, ax, x1);
    if (xl !== null && xr !== null && xr - xl > w * 0.12) {
      ligneNeige = [[xl, yn]];
      const nb = 4;
      for (let q = 1; q < nb; q++) ligneNeige.push([lerp(xl, xr, q / nb), yn + (q % 2 ? 0.09 : -0.03) * h * (0.6 + 0.8 * v(17 + q))]);
      ligneNeige.push([xr, yn]);
    }
  }
  return { x0, x1, ax, ya, top, arete, neige: ligneNeige };
}
/** Abscisse où une polyligne (x croissant) atteint l'ordonnée y entre xa et xb (première rencontre), sinon null. */
function croisement(pts, y, xa, xb) {
  for (let q = 1; q < pts.length; q++) {
    const a = pts[q - 1], b = pts[q];
    if (b[0] < xa || a[0] > xb) continue;
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  }
  return null;
}
/** Profil d'une croupe (colline) : un dos bas et doux, dissymétrique, parfois à deux bosses. */
function profilCroupe(x, yb, w, h, v) {
  const d = (v(1) - 0.5) * 0.5, deux = v(2) < 0.35;
  const top = [];
  const N = 10;
  for (let q = 0; q <= N; q++) {
    const t = -1 + (2 * q) / N;
    const u = Math.max(0, 1 - t * t);
    // une bosse (dos dissymétrique) ou deux (la seconde plus basse)
    let y = Math.pow(u, 0.9) * (1 + d * t);
    if (deux) y = Math.max(Math.pow(Math.max(0, 1 - ((t + 0.35) / 0.65) ** 2), 0.9), 0.72 * Math.pow(Math.max(0, 1 - ((t - 0.45) / 0.55) ** 2), 0.9));
    top.push([x + t * w, yb - h * y]);
  }
  let ax = top[0][0], ya = yb;
  for (const p of top) if (p[1] < ya) { ya = p[1]; ax = p[0]; }
  const arete = [[ax + w * 0.04, ya + h * 0.06], [ax + w * 0.16, lerp(ya, yb, 0.55)], [ax + w * 0.22, yb]];
  return { x0: x - w, x1: x + w, ax, ya, top, arete, neige: null };
}
/** Profil d'une forme seule (légende, essais) : t 'm' (pic) ou 'h' (croupe), base (x, yb), demi-largeur w, hauteur h. */
export function profilForme(t, x, yb, w, h, k = 1, neige = false) {
  const v = (q) => h01((k * 131 + q * 977) | 0);
  const fo = t === 'm' ? profilPic(x, yb, w, h, v, neige) : profilCroupe(x, yb, w, h, v);
  return Object.assign(fo, { t, x, yb, w, h, c: 1, k, masque: null, cachee: false });
}

/**
 * Sommets et croupes d'une carte de terrain. F : réseau des terrains (champs()), R : champRelief(F, …).
 * o : { sd (graine du dessin), W, H (taille de la carte), obstacles ([{ x, y, w, h }] : noms, symboles, villages),
 * couloirs ([[x, y]…] : points des rivières et des routes, à garder dégagés), echelle (taille des formes : 1 en région,
 * plus petite au monde), collines (true : croupes dans les collines) }.
 * Renvoie les formes triées de l'arrière vers l'avant : [{ t: 'm'|'h', x, yb, w, h, c (cœur), x0, x1, ax, ya, top,
 * arete, neige, k }] (en unités de carte), puis occultées (occulter) : chaque forme porte son horizon (masque).
 */
export function formesRelief(F, R, o = {}) {
  const { S, ch } = F;
  const W = o.W ?? (F.nx - 1) * F.pas, Ht = o.H ?? (F.ny - 1) * F.pas;
  const ech = o.echelle ?? 1, sd = o.sd ?? 1;
  const ech2 = (c, x, y) => echantillon(F, ch[c], x, y);
  const coeur = (x, y) => echantillon(R, R.coeur, x, y);
  const obstacles = o.obstacles || [];
  // couloirs : seau de points par case (recherche rapide)
  const B = S, cols = Math.ceil(W / B) + 1, seaux = new Map();
  for (const [x, y] of o.couloirs || []) {
    const kk = Math.floor(y / B) * cols + Math.floor(x / B);
    if (!seaux.has(kk)) seaux.set(kk, []);
    seaux.get(kk).push(x, y);
  }
  const touche = (f, marge) => {
    for (const b of obstacles) if (f.x0 - marge < b.x + b.w && f.x1 + marge > b.x && f.ya - marge < b.y + b.h && f.yb + marge * 0.5 > b.y) return true;
    const c0 = Math.floor((f.x0 - marge) / B), c1 = Math.floor((f.x1 + marge) / B), r0 = Math.floor((f.ya - marge) / B), r1 = Math.floor((f.yb + marge) / B);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const l = seaux.get(r * cols + c);
      if (!l) continue;
      for (let q = 0; q < l.length; q += 2) {
        const px = l[q], py = l[q + 1];
        if (px < f.x0 - marge || px > f.x1 + marge || py > f.yb + marge) continue;
        if (py >= ordonnee(f.top, px) - marge) return true;
      }
    }
    return false;
  };
  // eau sous la silhouette (pointe, flancs, pieds)
  const mouille = (f) => [[f.ax, f.ya], [lerp(f.x0, f.ax, 0.5), lerp(f.yb, f.ya, 0.5)], [lerp(f.ax, f.x1, 0.5), lerp(f.ya, f.yb, 0.5)], [f.x0, f.yb], [f.x1, f.yb]]
    .some(([x, y]) => ech2('w', x, y) >= 0.3);
  /** Étendue libre depuis (x, y) dans une direction, tant que `dedans` reste vrai (au plus `max`). */
  const etendue = (x, y, dx, dy, dedans, max) => { const pas = F.pas * 0.5; let d = 0; while (d < max && dedans(x + dx * (d + pas), y + dy * (d + pas))) d += pas; return d; };
  const formes = [];
  const poser = (t, x, yb, w, h, k, c) => {
    const v = (q) => h01((k * 131 + q * 977 + sd * 7) | 0);
    for (let essai = 0; essai < 2; essai++) {
      const f = t === 'm' ? profilPic(x, yb, w, h, v, c > 0.55 && h > S * 0.6 * ech) : profilCroupe(x, yb, w, h, v);
      Object.assign(f, { t, x, yb, w, h, c, k });
      if (!touche(f, S * 0.05) && !mouille(f)) { formes.push(f); return true; }
      w *= 0.7; h *= 0.7;
      if (h < S * 0.16 * ech) return false;
    }
    return false;
  };
  // sommets : rayon de Poisson variable (grands pics espacés au cœur, contreforts serrés au bord)
  const haute = (x, y) => ech2('m', x, y) + 0.5 * ech2('h', x, y) >= 0.4;
  const pics = poisson(W, Ht, S * 0.38 * ech, sd + 21, {
    accept: (x, y) => ech2('m', x, y) >= 0.5 && ech2('w', x, y) < 0.2,
    rayon: (x, y) => S * ech * (0.24 + 0.34 * (0.55 * echantillon(R, R.axe, x, y) + 0.45 * coeur(x, y))),
  });
  pics.forEach(([x, y], k) => {
    const c = coeur(x, y), u = h01((k * 31 + sd) | 0), u2 = h01((k * 57 + sd + 3) | 0);
    // les plus hauts sur l'axe de la chaîne, les contreforts bas à ses bords ; un massif large porte de plus grands pics
    const a = echantillon(R, R.axe, x, y), g = 0.55 * a + 0.45 * c;
    let w = S * ech * (0.2 + 0.4 * g) * (0.85 + 0.3 * u);
    let h = w * (0.9 + 0.75 * g + 0.2 * u2);
    // le pic reste dans son massif : pas plus haut que le massif ne s'étend au nord, pas plus large qu'à ses côtés
    h = Math.min(h, etendue(x, y, 0, -1, haute, S * 2) + S * 0.18 * ech);
    w = Math.min(w, Math.min(etendue(x, y, -1, 0, haute, S), etendue(x, y, 1, 0, haute, S)) + S * 0.22 * ech);
    if (h < S * 0.2 * ech || w < S * 0.12 * ech) return;
    poser('m', x, y, w, h, k, g);
  });
  // croupes des collines (plus grandes près des montagnes : les contreforts)
  if (o.collines !== false) {
    const hautes = (x, y) => ech2('h', x, y) + ech2('m', x, y) >= 0.4;
    const coll = poisson(W, Ht, S * 0.62 * ech, sd + 22, { accept: (x, y) => ech2('h', x, y) >= 0.5 && ech2('m', x, y) < 0.3 && ech2('w', x, y) < 0.2 });
    coll.forEach(([x, y], k) => {
      const pres = Math.max(0, Math.min(1, ech2('m', x, y) * 2.5 + echantillon(R, R.H, x, y) - 0.45));
      const u = h01((k * 43 + sd + 5) | 0), u2 = h01((k * 71 + sd + 9) | 0);
      let w = S * ech * (0.3 + 0.14 * pres) * (0.8 + 0.45 * u);
      let h = w * (0.26 + 0.12 * u2 + 0.16 * pres);
      h = Math.min(h, etendue(x, y, 0, -1, hautes, S) + S * 0.12 * ech);
      w = Math.min(w, Math.min(etendue(x, y, -1, 0, hautes, S), etendue(x, y, 1, 0, hautes, S)) + S * 0.2 * ech);
      if (h < S * 0.07 * ech || w < S * 0.14 * ech) return;
      poser('h', x, y, w, h, 100000 + k, 0);
    });
  }
  // de l'arrière (haut de la carte) vers l'avant ; à base égale, de gauche à droite
  formes.sort((a, b) => a.yb - b.yb || a.x - b.x);
  occulter(formes, W, S);
  return formes;
}

/**
 * Horizon flottant : de l'avant vers l'arrière, chaque forme reçoit le profil le plus haut des formes devant elle sur
 * son étendue (masque : { i0, dx, E }), ou null si rien ne la cache ; cachee : vrai si rien d'elle ne se voit.
 */
export function occulter(formes, W, S) {
  const dx = S * 0.03, N = Math.ceil(W / dx) + 2;
  const E = new Float32Array(N).fill(Infinity);
  for (let k = formes.length - 1; k >= 0; k--) {
    const f = formes[k];
    const i0 = Math.max(0, Math.floor(f.x0 / dx)), i1 = Math.min(N - 1, Math.ceil(f.x1 / dx));
    let devant = false;
    for (let i = i0; i <= i1; i++) if (E[i] < f.yb) { devant = true; break; }
    f.masque = devant ? { i0, dx, E: E.slice(i0, i1 + 1) } : null;
    f.cachee = false;
    if (devant) {
      let vu = false;
      for (let i = i0; i <= i1 && !vu; i++) { const x = i * dx; if (x >= f.x0 && x <= f.x1 && ordonnee(f.top, x) < E[i] - S * 0.01) vu = true; }
      if (!vu && ordonnee(f.top, f.ax) >= horizon(f, f.ax) - S * 0.01) f.cachee = true;
    }
    for (let i = i0; i <= i1; i++) { const x = i * dx; if (x < f.x0 || x > f.x1) continue; const t = ordonnee(f.top, x); if (t < E[i]) E[i] = t; }
  }
  return formes;
}
/** Horizon d'une forme en x : l'ordonnée au-dessous de laquelle elle est cachée (Infinity : rien devant). */
export function horizon(f, x) {
  if (!f.masque) return Infinity;
  const { i0, dx, E } = f.masque;
  const t = x / dx - i0;
  if (t < 0 || t > E.length - 1) return Infinity;
  const a = Math.floor(t), b = Math.min(E.length - 1, a + 1), u = t - a;
  const ea = E[a], eb = E[b];
  if (ea === Infinity || eb === Infinity) return Math.min(ea, eb) === Infinity ? Infinity : (u < 0.5 ? ea : eb);
  return ea + (eb - ea) * u;
}
/** Le point (x, y) d'une forme se voit-il ? */
export const visible = (f, x, y, eps = 0) => y < horizon(f, x) - eps;

/** Retire d'une ligne les points alignés (écart < tol) : les chemins restent courts. */
function alignes(pts, tol) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let q = 1; q < pts.length - 1; q++) {
    const a = out[out.length - 1], b = pts[q], c = pts[q + 1];
    const dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1;
    if (Math.abs((b[0] - a[0]) * dy - (b[1] - a[1]) * dx) / L > tol) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Parties visibles d'une bande verticale d'une forme : entre `haut` et `bas` (polylignes de x croissant), de xa à xb,
 * au-dessus de l'horizon de la forme. Renvoie des polygones [[x, y]…] (haut de gauche à droite, puis bas de droite à
 * gauche). Sans rien devant, le polygone exact (les sommets des deux lignes).
 */
export function bande(f, haut, bas, xa = haut[0][0], xb = haut[haut.length - 1][0]) {
  // rien devant, toute l'étendue : le polygone exact
  if (!f.masque && xa <= haut[0][0] && xb >= haut[haut.length - 1][0] && xa <= bas[0][0] && xb >= bas[bas.length - 1][0]) return [haut.concat(bas.slice().reverse())];
  const xs = [xa, xb];
  for (const p of haut) if (p[0] > xa && p[0] < xb) xs.push(p[0]);
  for (const p of bas) if (p[0] > xa && p[0] < xb) xs.push(p[0]);
  if (f.masque) {
    // les abscisses de l'horizon, seulement là où il passe au-dessus de la base (et leurs voisines)
    const { i0, dx, E } = f.masque, yb = f.yb;
    for (let q = 0; q < E.length; q++) {
      if (!(E[q] < yb || (q > 0 && E[q - 1] < yb) || (q < E.length - 1 && E[q + 1] < yb))) continue;
      const x = (i0 + q) * dx;
      if (x > xa && x < xb) xs.push(x);
    }
  }
  xs.sort((a, b) => a - b);
  const n = xs.length, X = new Float64Array(n), HI = new Float64Array(n), LO = new Float64Array(n);
  let m = 0, prev = -Infinity;
  for (let q = 0; q < n; q++) {
    const x = xs[q];
    if (x - prev < 1e-6) continue;
    prev = x; X[m] = x; HI[m] = ordonnee(haut, x); LO[m] = Math.min(ordonnee(bas, x), horizon(f, x)); m++;
  }
  const eps = (f.w || 1) * 0.004, tol = (f.w || 1) * 0.006;
  const ok = (i) => LO[i] - HI[i] > eps;
  const coupe = (i, j) => { const di = LO[i] - HI[i], dj = LO[j] - HI[j], t = (eps - di) / (dj - di || 1); return [lerp(X[i], X[j], t), lerp(HI[i], HI[j], t)]; };
  const out = [];
  let k = 0;
  while (k < m) {
    while (k < m && !ok(k)) k++;
    if (k >= m) break;
    const a = k;
    while (k < m && ok(k)) k++;
    const b = k - 1;
    const up = [], dn = [];
    if (a > 0) up.push(coupe(a - 1, a));
    for (let i = a; i <= b; i++) up.push([X[i], HI[i]]);
    if (b < m - 1) up.push(coupe(b + 1, b));
    for (let i = b; i >= a; i--) dn.push([X[i], LO[i]]);
    if (up.length + dn.length >= 3) out.push(alignes(up, tol).concat(alignes(dn, tol)));
  }
  return out;
}

/** Parties visibles d'une ligne (n'importe quelle direction) d'une forme : polylignes. */
export function traitVisible(f, pts, eps = 0) {
  if (!f.masque) return [pts];
  const out = [];
  let cur = null;
  const pas = f.masque.dx;
  const { i0, E } = f.masque;
  const minE = (x0, x1) => { let v = Infinity; for (let q = Math.max(0, Math.floor(x0 / pas) - i0); q <= Math.min(E.length - 1, Math.ceil(x1 / pas) - i0); q++) if (E[q] < v) v = E[q]; return v; };
  for (let q = 0; q < pts.length; q++) {
    const a = pts[q];
    const b = q ? pts[q - 1] : null;
    const libre = b && Math.max(a[1], b[1]) < minE(Math.min(a[0], b[0]), Math.max(a[0], b[0])) - eps;
    const segs = q === 0 || libre ? [a] : (() => { const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / pas)); const l = []; for (let s = 1; s <= n; s++) l.push([lerp(b[0], a[0], s / n), lerp(b[1], a[1], s / n)]); return l; })();
    for (const p of segs) {
      if (visible(f, p[0], p[1], eps)) { if (!cur) cur = []; cur.push(p); } else if (cur) { if (cur.length > 1) out.push(cur); cur = null; }
    }
  }
  if (cur && cur.length > 1) out.push(cur);
  return out.map((l) => alignes(l, (f.w || 1) * 0.004));
}

/** Le point (x, y) est-il caché par une forme posée devant lui (base plus basse sur la carte) ? (arbres, symboles) */
export function derriereRelief(formes, S) {
  const B = S, seaux = new Map();
  formes.forEach((f, q) => {
    if (f.cachee) return;
    for (let r = Math.floor(f.ya / B); r <= Math.floor(f.yb / B); r++) for (let c = Math.floor(f.x0 / B); c <= Math.floor(f.x1 / B); c++) {
      const k = r * 100003 + c;
      if (!seaux.has(k)) seaux.set(k, []);
      seaux.get(k).push(q);
    }
  });
  return (x, y, marge = 0) => {
    const l = seaux.get(Math.floor(y / B) * 100003 + Math.floor(x / B));
    if (!l) return false;
    for (const q of l) {
      const f = formes[q];
      if (x < f.x0 || x > f.x1 || f.yb <= y) continue;
      if (y >= ordonnee(f.top, x) - marge) return true;
    }
    return false;
  };
}

/** Sommets d'un champ (maxima locaux au cœur des chaînes, espacés d'au moins `ecart`) : [[x, y, altitude]…]. */
export function sommetsDuChamp(R, ecart, seuil = 0.35) {
  const { nx, ny, pas, H, coeur } = R;
  const cand = [];
  for (let j = 2; j < ny - 2; j++) for (let i = 2; i < nx - 2; i++) {
    const k = j * nx + i;
    if (coeur[k] < seuil) continue;
    let max = true;
    for (let dj = -2; dj <= 2 && max; dj++) for (let di = -2; di <= 2; di++) if ((di || dj) && H[k + dj * nx + di] >= H[k]) { max = false; break; }
    if (max) cand.push([i * pas, j * pas, H[k]]);
  }
  cand.sort((a, b) => b[2] - a[2] || a[1] - b[1] || a[0] - b[0]);
  const pris = [];
  for (const c of cand) if (pris.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) >= ecart)) pris.push(c);
  return pris;
}
