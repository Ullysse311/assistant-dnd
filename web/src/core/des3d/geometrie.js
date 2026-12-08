/* Dés 3D (3.0, VP4) : géométrie des polyèdres (d4, d6, d8, d10, d12, d20). Module pur (aucun DOM), partagé par la
   physique (sommets), le guidage (symétries, faces lues) et le rendu (maillage, étiquettes).
   Déterminisme : les sommets sont calculés avec + − × ÷ et √ seulement (opérations exactes au bit près en IEEE 754, sur
   tous les navigateurs) ; aucune fonction trigonométrique n'entre dans ce que lit la physique. Les tris d'affichage
   (ordre des sommets d'une face) peuvent utiliser atan2 : ils ne touchent ni la trajectoire ni la face lue.
   Numérotation des vrais dés : faces opposées dont la somme vaut n + 1 (d6, d8, d10, d12, d20) ; le d4 se lit au sommet
   du haut (chaque face porte trois chiffres, un par coin). */

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.sqrt(dot(a, a));
export const unit = (a) => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
/** Matrice 3×3 (lignes) appliquée à un vecteur. */
export const mulMV = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

const S5 = Math.sqrt(5);
const PHI = (1 + S5) / 2;
const IPHI = 1 / PHI;

/** Sommets bruts de chaque solide (avant mise à l'échelle). */
function rawVertices(type) {
  const out = [];
  const signs = (fn) => { for (const a of [1, -1]) for (const b of [1, -1]) fn(a, b); };
  switch (type) {
    case 4: return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    case 6: for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) out.push([x, y, z]); return out;
    case 8: return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    case 12:
      for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) out.push([x, y, z]);
      signs((a, b) => out.push([0, a * IPHI, b * PHI]));
      signs((a, b) => out.push([a * IPHI, b * PHI, 0]));
      signs((a, b) => out.push([a * PHI, 0, b * IPHI]));
      return out;
    case 20:
      signs((a, b) => out.push([0, a, b * PHI]));
      signs((a, b) => out.push([a, b * PHI, 0]));
      signs((a, b) => out.push([a * PHI, 0, b]));
      return out;
    case 10: {
      // trapézoèdre pentagonal : deux sommets (0, ±h, 0), deux couronnes décalées de 36° à y = ±a ; faces planes (cerfs-volants)
      // quand a = h (1 − cos 36°) / (1 + cos 36°). cos 36° = φ/2 ; cos 72° = 2 cos² 36° − 1 ; sinus par √(1 − cos²).
      const c36 = PHI / 2, s36 = Math.sqrt(1 - c36 * c36);
      const c72 = 2 * c36 * c36 - 1, s72 = 2 * s36 * c36;
      const h = 1.06, a = h * (1 - c36) / (1 + c36);
      // angles 0, 72, 144, 216, 288 (couronne du haut) et 36, 108, 180, 252, 324 (couronne du bas)
      const cs = [[1, 0], [c72, s72], [-c36, s36], [-c36, -s36], [c72, -s72]];
      const csB = [[c36, s36], [-c72, s72], [-1, 0], [-c72, -s72], [c36, -s36]];
      out.push([0, h, 0], [0, -h, 0]);
      for (const [c, s] of cs) out.push([c, a, s]);
      for (const [c, s] of csB) out.push([c, -a, s]);
      return out;
    }
    default: throw new Error(`dé inconnu : d${type}`);
  }
}

/** Rayon circonscrit de chaque dé dans le monde (unités de la physique : un dé fait environ une unité). */
export const RAYON = Object.freeze({ 4: 0.78, 6: 0.74, 8: 0.74, 10: 0.7, 12: 0.74, 20: 0.78 });

/** Faces d'un polyèdre convexe (enveloppe par triplets) : [{ n (normale sortante), m (indices des sommets, ordre direct) }]. */
function hull(V) {
  const faces = [];
  const seen = new Set();
  const N = V.length;
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) for (let k = j + 1; k < N; k++) {
    const c = cross(sub(V[j], V[i]), sub(V[k], V[i]));
    if (len(c) < 1e-9) continue;
    let n = unit(c);
    let d = dot(n, V[i]);
    let pos = 0, neg = 0;
    for (const p of V) { const s = dot(n, p) - d; if (s > 1e-7) pos++; else if (s < -1e-7) neg++; }
    if (pos && neg) continue;
    if (pos) { n = scale(n, -1); d = -d; }
    const m = [];
    for (let q = 0; q < N; q++) if (Math.abs(dot(n, V[q]) - d) < 1e-7) m.push(q);
    const key = m.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    faces.push({ n, m });
  }
  // sommets d'une face dans l'ordre direct vu de l'extérieur (affichage seulement)
  for (const f of faces) {
    const c = scale(f.m.reduce((s, q) => add(s, V[q]), [0, 0, 0]), 1 / f.m.length);
    const u = unit(sub(V[f.m[0]], c));
    const w = cross(f.n, u);
    f.m.sort((a, b) => {
      const pa = sub(V[a], c), pb = sub(V[b], c);
      return Math.atan2(dot(pa, w), dot(pa, u)) - Math.atan2(dot(pb, w), dot(pb, u));
    });
  }
  return faces;
}

/** Repère orthonormé (colonnes e1, e2, e3) tiré de deux vecteurs. */
function frame(p, q) {
  const e1 = unit(p);
  const e2 = unit(sub(q, scale(e1, dot(q, e1))));
  const e3 = cross(e1, e2);
  return [e1, e2, e3];
}

/** Rotations qui laissent le solide invariant (matrices 3×3 en lignes), trouvées en envoyant une arête sur chaque autre. */
function symmetries(V, faces) {
  const edges = [];
  for (const f of faces) for (let i = 0; i < f.m.length; i++) edges.push([f.m[i], f.m[(i + 1) % f.m.length]]);
  const [a0, b0] = edges[0];
  const F0 = frame(V[a0], V[b0]);
  const la = len(V[a0]), lb = len(V[b0]), le = len(sub(V[a0], V[b0]));
  const out = [];
  for (const [a, b] of edges) {
    if (Math.abs(len(V[a]) - la) > 1e-6 || Math.abs(len(V[b]) - lb) > 1e-6 || Math.abs(len(sub(V[a], V[b])) - le) > 1e-6) continue;
    const F1 = frame(V[a], V[b]);
    // R = F1 · F0ᵀ
    const R = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R.push(F1[0][r] * F0[0][c] + F1[1][r] * F0[1][c] + F1[2][r] * F0[2][c]);
    const ok = V.every((p) => { const q = mulMV(R, p); return V.some((s) => len(sub(s, q)) < 1e-5); });
    if (!ok) continue;
    if (out.some((S) => S.every((x, i) => Math.abs(x - R[i]) < 1e-6))) continue;
    out.push(R);
  }
  return out;
}

/** Étiquettes des faces opposées (somme n + 1), dans un ordre fixe des faces. */
function oppositeLabels(dirs) {
  const n = dirs.length;
  const order = dirs.map((d, i) => i).sort((i, j) => (dirs[j][1] - dirs[i][1]) || (dirs[i][0] - dirs[j][0]) || (dirs[i][2] - dirs[j][2]));
  const labels = new Array(n).fill(0);
  let next = 1;
  for (const i of order) {
    if (labels[i]) continue;
    const o = dirs.findIndex((d) => dot(d, dirs[i]) < -0.999);
    labels[i] = next;
    if (o >= 0) labels[o] = n + 1 - next;
    next++;
  }
  return labels;
}

const CACHE = new Map();
/**
 * Solide d'un dé (calculé une fois) : { type, V (sommets dans le monde), faces, dirs (directions lues : faces, ou sommets
 * pour le d4), labels (valeur de chaque direction lue, 1 à n), sym (rotations), perm[s][i] (direction lue où la rotation s
 * envoie la direction i), r (rayon des collisions entre dés) }.
 */
export function solide(type) {
  const t = Number(type);
  if (CACHE.has(t)) return CACHE.get(t);
  const raw = rawVertices(t);
  const rmax = Math.sqrt(Math.max(...raw.map((p) => dot(p, p))));
  const k = RAYON[t] / rmax;
  const V = raw.map((p) => scale(p, k));
  const faces = hull(V);
  const dirs = t === 4 ? V.map(unit) : faces.map((f) => f.n);
  const labels = t === 4 ? [1, 2, 3, 4] : oppositeLabels(dirs);
  const sym = symmetries(V, faces);
  const perm = sym.map((R) => dirs.map((d) => { const q = mulMV(R, d); let best = 0, bv = -2; dirs.forEach((e, j) => { const v = dot(q, e); if (v > bv) { bv = v; best = j; } }); return best; }));
  // rayon des chocs entre dés : entre la sphère inscrite et la circonscrite
  const rin = Math.min(...faces.map((f) => dot(f.n, V[f.m[0]])));
  const s = { type: t, V, faces, dirs, labels, sym, perm, r: (rin + RAYON[t]) / 2, rin };
  CACHE.set(t, s);
  return s;
}

/** Index de la direction lue la plus haute pour une rotation (matrice 3×3 en lignes) : la face (ou le sommet du d4) en haut. */
export function haut(type, R) {
  const s = solide(type);
  let best = 0, bv = -2;
  s.dirs.forEach((d, i) => { const y = R[3] * d[0] + R[4] * d[1] + R[5] * d[2]; if (y > bv) { bv = y; best = i; } });
  return { index: best, y: bv };
}

/**
 * Guidage vers la bonne face : rotation de symétrie s telle que la direction qui porte la valeur `label` vienne à la place
 * de la direction `landed` (celle qui a fini en haut dans la simulation). Le solide est invariant par s : la trajectoire
 * reste exactement celle de la physique, seule la numérotation suit le résultat du serveur. Renvoie l'index de s (0 =
 * identité possible) ou -1 si la valeur n'existe pas sur ce dé.
 */
export function guider(type, label, landed) {
  const s = solide(type);
  const target = s.labels.indexOf(Number(label));
  if (target < 0) return -1;
  return s.perm.findIndex((p) => p[target] === landed);
}

/** Étiquette affichée d'une direction lue après la rotation de symétrie sym : la valeur qui se trouve maintenant en dir. */
export function labelAt(type, symIndex, dir) {
  const s = solide(type);
  const p = s.perm[symIndex] || s.perm[0];
  const i = p.indexOf(dir);
  return s.labels[i];
}

// ------------------------------------------------------------ maillage (rendu)
/** Centre de surface d'un polygone plan (moyenne des triangles de l'éventail pondérée par leur aire). */
function centroid(P) {
  const o = P[0];
  let A = 0, c = [0, 0, 0];
  for (let i = 1; i + 1 < P.length; i++) {
    const a = len(cross(sub(P[i], o), sub(P[i + 1], o))) / 2;
    A += a;
    c = add(c, scale(add(add(o, P[i]), P[i + 1]), a / 3));
  }
  return scale(c, 1 / A);
}
/** Distance d'un point au segment [a, b]. */
function distSeg(p, a, b) {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return len(sub(p, add(a, scale(ab, t))));
}

/**
 * Maillage d'un dé pour le rendu : triangles du corps (éventail depuis le centre de chaque face, avec la distance au bord
 * pour les arêtes arrondies) et petits carrés des chiffres posés sur les faces. textOf(i) : texte de la valeur i (1 à n),
 * cellOf(texte) : rectangle [u0, v0, u1, v1] du texte dans l'atlas. Renvoie { data: Float32Array, count } ; un sommet =
 * position (3), normale (3), uv (2 ; u < 0 pour le corps), arête (4 : distance au bord 0..1, direction du bord).
 */
export function maillage(type, { textOf = (i) => String(i), cellOf = () => [0, 0, 1, 1], underline = () => false } = {}) {
  const s = solide(type);
  const V = s.V;
  const out = [];
  const push = (p, n, uv, e) => out.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], e[0], e[1], e[2], e[3]);
  for (const f of s.faces) {
    const P = f.m.map((q) => V[q]);
    const c = centroid(P);
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const mid = scale(add(a, b), 0.5);
      const dir = unit(sub(mid, c));
      push(c, f.n, [-1, -1], [1, dir[0], dir[1], dir[2]]);
      push(a, f.n, [-1, -1], [0, dir[0], dir[1], dir[2]]);
      push(b, f.n, [-1, -1], [0, dir[0], dir[1], dir[2]]);
    }
  }
  // chiffres : carrés posés juste au-dessus de la face
  const quad = (center, up, n, half, text) => {
    const u = unit(up), r = cross(u, n);
    const lift = scale(n, 0.004);
    const [u0, v0, u1, v1] = cellOf(text);
    const P = (dx, dy) => add(add(add(center, lift), scale(r, dx * half)), scale(u, dy * half));
    const e = [1, 0, 0, 0];
    const A = P(-1, -1), B = P(1, -1), C = P(1, 1), D = P(-1, 1);
    push(A, n, [u0, v1], e); push(B, n, [u1, v1], e); push(C, n, [u1, v0], e);
    push(A, n, [u0, v1], e); push(C, n, [u1, v0], e); push(D, n, [u0, v0], e);
  };
  const txt = (i) => { const t = textOf(i); return underline(t) ? `${t}_` : t; };
  s.faces.forEach((f, fi) => {
    const P = f.m.map((q) => V[q]);
    const c = centroid(P);
    let rin = Infinity;
    for (let i = 0; i < P.length; i++) rin = Math.min(rin, distSeg(c, P[i], P[(i + 1) % P.length]));
    if (type === 4) {
      // une face du d4 porte trois chiffres : celui de chaque coin, tourné vers lui
      for (const q of f.m) {
        const toward = sub(V[q], c);
        quad(add(c, scale(toward, 0.52)), toward, f.n, rin * 0.62, txt(s.labels[q]));
      }
      return;
    }
    // haut du chiffre : vers le sommet le plus loin (cerf-volant du d10 : la pointe), vers le milieu d'un côté pour un carré
    const dists = P.map((p) => len(sub(p, c)));
    let up;
    if (P.length === 4 && Math.max(...dists) - Math.min(...dists) < 1e-6) up = sub(scale(add(P[0], P[1]), 0.5), c);
    else { const j = dists.indexOf(Math.max(...dists)); up = sub(P[j], c); }
    const k = type === 10 ? 0.9 : type === 6 ? 0.78 : type === 8 ? 0.82 : 0.86;
    const center = type === 10 ? add(c, scale(unit(up), rin * 0.12)) : c;
    quad(center, up, f.n, rin * k, txt(s.labels[fi]));
  });
  return { data: new Float32Array(out), count: out.length / 12 };
}
