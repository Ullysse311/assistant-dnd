/* Dés 3D (3.0, VP4) : petite physique de corps rigides, pure et déterministe (aucun DOM). Le serveur tire le résultat et
   une graine ; la simulation part de la graine (mulberry32, entiers 32 bits) et ne fait que des + − × ÷ et des √ en
   nombres flottants 64 bits, toujours dans le même ordre : la même graine donne la même trajectoire au bit près sur tous
   les navigateurs et sur l'écran de table. La face qui finit en haut est ensuite renumérotée par une rotation de symétrie
   du dé (geometrie.js, guider) : le dé montre la valeur du serveur sans que sa trajectoire change.
   Modèle : plateau carré (sol y = 0, quatre murs), gravité, rebonds (restitution) et frottement par sommet de contact
   (impulsions séquentielles), inertie isotrope, chocs entre dés par sphères, mise au repos (sommeil) sur une face à plat.
   Aucun résultat n'est jamais calculé ici. */
import { solide, haut } from './geometrie.js';

/** Demi-côté du plateau (murs à ±TRAY sur x et z). */
export const TRAY = 3.4;
/** Pas de simulation (s) et un état enregistré tous les REC pas (60 images par seconde). */
export const DT = 1 / 240;
export const REC = 4;
/** Durée maximale simulée (s). */
export const MAX_T = 5;
const G = -42;          // gravité (unités par s²) : un dé fait environ une unité ; lancer de 1,5 à 3 s
const E_FLOOR = 0.42, MU_FLOOR = 0.45, E_WALL = 0.55, MU_WALL = 0.2, E_DICE = 0.35;
const LIN_DAMP = 0.12, ANG_DAMP = 0.25, ROLL_DAMP = 2.2;
const SLEEP_V2 = 0.012, SLEEP_W2 = 0.05, SLEEP_STEPS = 24, FLAT = 0.996;

/** Générateur à graine (mulberry32) : nombres dans [0, 1), exacts (entiers 32 bits divisés par 2³²). */
export function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Matrice de rotation (3×3 en lignes) d'un quaternion [x, y, z, w] unitaire. */
export function quatMat(q) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy), 2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx), 2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)];
}
const qNorm = (q) => { const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
/** Produit de quaternions a ⊗ b. */
export const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** Quaternion qui tourne le vecteur unitaire a sur le vecteur unitaire b (a ≠ −b). */
function qFromTo(a, b) {
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return qNorm([c[0], c[1], c[2], 1 + d]);
}

/** Conditions de départ : côté du lancer, positions en rangées, vitesses et rotations tirées de la graine. */
function launch(types, rnd) {
  const side = Math.floor(rnd() * 4);
  // rotations d'un quart de tour, exactes : (x, z) → côté du lancer
  const turn = (x, z) => (side === 0 ? [x, z] : side === 1 ? [-z, x] : side === 2 ? [-x, -z] : [z, -x]);
  const n = types.length;
  const perRow = n <= 4 ? n : n <= 8 ? 4 : 5;
  return types.map((type, i) => {
    const s = solide(type);
    const col = i % perRow, row = Math.floor(i / perRow);
    const cols = Math.min(perRow, n - row * perRow);
    const lx = -TRAY + 0.9 + row * 1.15 + rnd() * 0.25;
    const lz = (col - (cols - 1) / 2) * 1.2 + (rnd() - 0.5) * 0.3;
    const [x, z] = turn(lx, lz);
    const speed = 7.5 + rnd() * 4.5;
    const [vx, vz] = turn(speed, (rnd() - 0.5) * 5 - lz * 0.6);
    let q;
    do { q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]; } while (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3] < 0.04);
    return {
      type, s, I: 0.4 * s.r * s.r, // inertie d'une sphère pleine de masse 1
      x: [x, 2.4 + rnd() * 1.4 + row * 0.35, z], v: [vx, (rnd() - 0.4) * 2.5, vz],
      q: qNorm(q), w: [(rnd() - 0.5) * 34, (rnd() - 0.5) * 34, (rnd() - 0.5) * 34],
      still: 0, asleep: false, restAt: -1,
    };
  });
}

/** Impulsion de contact au point p (monde) de normale n, restitution e, frottement mu. */
function contact(b, p, n, e, mu) {
  const r = [p[0] - b.x[0], p[1] - b.x[1], p[2] - b.x[2]];
  const w = b.w, v = b.v;
  let vc = [v[0] + w[1] * r[2] - w[2] * r[1], v[1] + w[2] * r[0] - w[0] * r[2], v[2] + w[0] * r[1] - w[1] * r[0]];
  const vn = vc[0] * n[0] + vc[1] * n[1] + vc[2] * n[2];
  if (vn >= 0) return false;
  const invI = 1 / b.I;
  const rn = [r[1] * n[2] - r[2] * n[1], r[2] * n[0] - r[0] * n[2], r[0] * n[1] - r[1] * n[0]];
  const kN = 1 + invI * (rn[0] * rn[0] + rn[1] * rn[1] + rn[2] * rn[2]);
  const ee = vn < -1.6 ? e : 0;
  const jn = (-(1 + ee) * vn) / kN;
  v[0] += n[0] * jn; v[1] += n[1] * jn; v[2] += n[2] * jn;
  w[0] += invI * rn[0] * jn; w[1] += invI * rn[1] * jn; w[2] += invI * rn[2] * jn;
  // frottement (cône de Coulomb)
  vc = [v[0] + w[1] * r[2] - w[2] * r[1], v[1] + w[2] * r[0] - w[0] * r[2], v[2] + w[0] * r[1] - w[1] * r[0]];
  const vn2 = vc[0] * n[0] + vc[1] * n[1] + vc[2] * n[2];
  const vt = [vc[0] - n[0] * vn2, vc[1] - n[1] * vn2, vc[2] - n[2] * vn2];
  const st = Math.sqrt(vt[0] * vt[0] + vt[1] * vt[1] + vt[2] * vt[2]);
  if (st > 1e-9) {
    const t = [vt[0] / st, vt[1] / st, vt[2] / st];
    const rt = [r[1] * t[2] - r[2] * t[1], r[2] * t[0] - r[0] * t[2], r[0] * t[1] - r[1] * t[0]];
    const kT = 1 + invI * (rt[0] * rt[0] + rt[1] * rt[1] + rt[2] * rt[2]);
    let jt = st / kT;
    if (jt > mu * jn) jt = mu * jn;
    v[0] -= t[0] * jt; v[1] -= t[1] * jt; v[2] -= t[2] * jt;
    w[0] -= invI * rt[0] * jt; w[1] -= invI * rt[1] * jt; w[2] -= invI * rt[2] * jt;
  }
  return true;
}

const PLANES = [
  { n: [0, 1, 0], d: 0, e: E_FLOOR, mu: MU_FLOOR },
  { n: [1, 0, 0], d: -TRAY, e: E_WALL, mu: MU_WALL }, { n: [-1, 0, 0], d: -TRAY, e: E_WALL, mu: MU_WALL },
  { n: [0, 0, 1], d: -TRAY, e: E_WALL, mu: MU_WALL }, { n: [0, 0, -1], d: -TRAY, e: E_WALL, mu: MU_WALL },
];

/** Sommets d'un corps dans le monde. */
function worldVerts(b) {
  const R = quatMat(b.q);
  return b.s.V.map((p) => [b.x[0] + R[0] * p[0] + R[1] * p[1] + R[2] * p[2], b.x[1] + R[3] * p[0] + R[4] * p[1] + R[5] * p[2], b.x[2] + R[6] * p[0] + R[7] * p[1] + R[8] * p[2]]);
}

/** Un pas de simulation pour tous les corps. */
function step(bodies) {
  for (const b of bodies) {
    if (b.asleep) continue;
    b.v[1] += G * DT;
    const ld = 1 - LIN_DAMP * DT, ad = 1 - ANG_DAMP * DT;
    b.v[0] *= ld; b.v[1] *= ld; b.v[2] *= ld;
    b.w[0] *= ad; b.w[1] *= ad; b.w[2] *= ad;
    // contacts : sommets sous un plan (ou sur le point de passer dessous)
    let touching = false;
    for (let it = 0; it < 3; it++) {
      const P = worldVerts(b);
      for (const pl of PLANES) {
        for (const p of P) {
          const dist = pl.n[0] * p[0] + pl.n[1] * p[1] + pl.n[2] * p[2] - pl.d;
          if (dist < 0.002) { if (contact(b, p, pl.n, pl.e, pl.mu) && pl.n[1] === 1) touching = true; else if (pl.n[1] === 1) touching = true; }
        }
      }
    }
    if (touching) { const rd = 1 - ROLL_DAMP * DT; b.w[0] *= rd; b.w[1] *= rd; b.w[2] *= rd; b.v[0] *= 1 - 0.6 * DT; b.v[2] *= 1 - 0.6 * DT; }
    b.touching = touching;
  }
  // chocs entre dés (sphères)
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], c = bodies[j];
    const d = [c.x[0] - a.x[0], c.x[1] - a.x[1], c.x[2] - a.x[2]];
    const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const rr = a.s.r + c.s.r;
    if (dd >= rr * rr || dd < 1e-12) continue;
    const dist = Math.sqrt(dd);
    const n = [d[0] / dist, d[1] / dist, d[2] / dist];
    const vn = (c.v[0] - a.v[0]) * n[0] + (c.v[1] - a.v[1]) * n[1] + (c.v[2] - a.v[2]) * n[2];
    if (a.asleep && c.asleep) continue;
    if (vn < -0.3) {
      const j2 = (-(1 + E_DICE) * vn) / 2;
      a.v[0] -= n[0] * j2; a.v[1] -= n[1] * j2; a.v[2] -= n[2] * j2;
      c.v[0] += n[0] * j2; c.v[1] += n[1] * j2; c.v[2] += n[2] * j2;
      a.asleep = false; c.asleep = false; a.still = 0; c.still = 0;
    }
    // séparation à l'horizontale (un dé posé n'est jamais soulevé par son voisin ; un dé au repos ne bouge pas)
    const hz = Math.sqrt(d[0] * d[0] + d[2] * d[2]);
    if (hz > 1e-6) {
      const over = rr - dist;
      const ka = a.asleep ? 0 : c.asleep ? 1 : 0.5, kc = 1 - ka;
      a.x[0] -= (d[0] / hz) * over * ka; a.x[2] -= (d[2] / hz) * over * ka;
      c.x[0] += (d[0] / hz) * over * kc; c.x[2] += (d[2] / hz) * over * kc;
    }
  }
  for (const b of bodies) {
    if (b.asleep) continue;
    b.x[0] += b.v[0] * DT; b.x[1] += b.v[1] * DT; b.x[2] += b.v[2] * DT;
    // dq/dt = ½ ω ⊗ q (ω dans le monde)
    const q = b.q, w = b.w, h = 0.5 * DT;
    b.q = qNorm([
      q[0] + h * (w[0] * q[3] + w[1] * q[2] - w[2] * q[1]),
      q[1] + h * (w[1] * q[3] + w[2] * q[0] - w[0] * q[2]),
      q[2] + h * (w[2] * q[3] + w[0] * q[1] - w[1] * q[0]),
      q[3] - h * (w[0] * q[0] + w[1] * q[1] + w[2] * q[2]),
    ]);
    // correction de position : aucun sommet sous le sol ni derrière un mur
    const P = worldVerts(b);
    for (const pl of PLANES) {
      let worst = 0;
      for (const p of P) { const dist = pl.n[0] * p[0] + pl.n[1] * p[1] + pl.n[2] * p[2] - pl.d; if (dist < worst) worst = dist; }
      if (worst < 0) { b.x[0] -= pl.n[0] * worst; b.x[1] -= pl.n[1] * worst; b.x[2] -= pl.n[2] * worst; }
    }
    // repos : lent, posé, et à plat sur une face
    const v2 = b.v[0] * b.v[0] + b.v[1] * b.v[1] + b.v[2] * b.v[2];
    const w2 = b.w[0] * b.w[0] + b.w[1] * b.w[1] + b.w[2] * b.w[2];
    const flat = flatness(b);
    if (v2 < SLEEP_V2 && w2 < SLEEP_W2 && b.touching && flat > FLAT) b.still++; else b.still = 0;
    if (b.still >= SLEEP_STEPS) { b.asleep = true; b.v = [0, 0, 0]; b.w = [0, 0, 0]; }
    // dé « cassé » (posé sur une arête contre un mur ou sur un autre dé) : petite poussée qui le couche sur sa face la plus
    // basse et l'écarte du mur, comme une main qui effleure le plateau (déterministe elle aussi)
    if (!b.asleep && v2 < SLEEP_V2 * 6 && w2 < SLEEP_W2 * 6 && flat <= FLAT) b.cocked = (b.cocked || 0) + 1; else b.cocked = 0;
    if (b.cocked > 30) { nudge(b); b.cocked = 0; }
  }
}

/** À plat : la face la plus basse est-elle horizontale ? (1 = parfaitement) */
function flatness(b) {
  const R = quatMat(b.q);
  let best = -2;
  for (const f of b.s.faces) { const y = -(R[3] * f.n[0] + R[4] * f.n[1] + R[5] * f.n[2]); if (y > best) best = y; }
  return best;
}

/** Couche un dé resté sur une arête : rotation vers sa face la plus basse, et léger écart des murs vers le centre. */
function nudge(b) {
  const R = quatMat(b.q);
  let best = null, bv = -2;
  for (const f of b.s.faces) { const n = [R[0] * f.n[0] + R[1] * f.n[1] + R[2] * f.n[2], R[3] * f.n[0] + R[4] * f.n[1] + R[5] * f.n[2], R[6] * f.n[0] + R[7] * f.n[1] + R[8] * f.n[2]]; if (-n[1] > bv) { bv = -n[1]; best = n; } }
  // axe = n × (0, −1, 0) = (n.z, 0, −n.x)
  const ax = [best[2], 0, -best[0]];
  const l = Math.sqrt(ax[0] * ax[0] + ax[2] * ax[2]);
  if (l > 1e-6) { b.w[0] += (ax[0] / l) * 4; b.w[2] += (ax[2] / l) * 4; }
  b.v[0] += b.x[0] > 0 ? -0.6 : 0.6; b.v[2] += b.x[2] > 0 ? -0.6 : 0.6; b.v[1] += 0.8;
}

/** Pose un corps exactement à plat sur sa face la plus basse (fin de simulation sans repos : rare). */
function settle(b) {
  const R = quatMat(b.q);
  let best = null, bv = -2;
  for (const f of b.s.faces) { const n = [R[0] * f.n[0] + R[1] * f.n[1] + R[2] * f.n[2], R[3] * f.n[0] + R[4] * f.n[1] + R[5] * f.n[2], R[6] * f.n[0] + R[7] * f.n[1] + R[8] * f.n[2]]; if (-n[1] > bv) { bv = -n[1]; best = n; } }
  b.q = qNorm(qMul(qFromTo(best, [0, -1, 0]), b.q));
  const P = worldVerts(b);
  let low = Infinity; for (const p of P) low = Math.min(low, p[1]);
  b.x[1] -= low;
  b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.asleep = true;
}

/**
 * Simule un lancer. types : types des dés (4, 6, 8, 10, 12 ou 20), dans l'ordre du plan ; seed : graine du serveur.
 * Renvoie { n (images), frames: [Float32Array(n × 7)] par dé (x, y, z, qx, qy, qz, qw), rest: [image du repos] par dé,
 * landed: [direction lue en haut] par dé, duration (s) }.
 */
export function simuler(types, seed) {
  const rnd = mulberry32(seed);
  const bodies = launch(types.map(Number), rnd);
  const frames = bodies.map(() => []);
  const rec = (k) => bodies.forEach((b, i) => { frames[i].push(b.x[0], b.x[1], b.x[2], b.q[0], b.q[1], b.q[2], b.q[3]); if (b.asleep && b.restAt < 0) b.restAt = k; });
  const maxSteps = Math.round(MAX_T / DT);
  let k = 0;
  rec(0);
  for (let i = 1; i <= maxSteps; i++) {
    step(bodies);
    if (i % REC === 0) { k++; rec(k); if (bodies.every((b) => b.asleep)) break; }
  }
  // sans repos à la fin (rare : beaucoup de dés serrés) : couché à plat sur sa face la plus basse en un quart de seconde
  // (interpolation linéaire normalisée, sans trigonométrie)
  const awake = bodies.filter((b) => !b.asleep);
  if (awake.length) {
    const from = awake.map((b) => ({ x: [...b.x], q: [...b.q] }));
    for (const b of awake) settle(b);
    const to = awake.map((b) => ({ x: [...b.x], q: [...b.q] }));
    const STEPS = 15;
    for (let j = 1; j <= STEPS; j++) {
      const t = j / STEPS, u = t * t * (3 - 2 * t);
      awake.forEach((b, i) => {
        const a = from[i], z = to[i];
        const dotq = a.q[0] * z.q[0] + a.q[1] * z.q[1] + a.q[2] * z.q[2] + a.q[3] * z.q[3];
        const sg = dotq < 0 ? -1 : 1;
        b.x = [0, 1, 2].map((c) => a.x[c] + (z.x[c] - a.x[c]) * u);
        b.q = qNorm([0, 1, 2, 3].map((c) => a.q[c] + (sg * z.q[c] - a.q[c]) * u));
      });
      k++; rec(k);
    }
  }
  const n = k + 1;
  return {
    n, frames: frames.map((f) => new Float32Array(f)), rest: bodies.map((b) => b.restAt),
    landed: bodies.map((b) => haut(b.type, quatMat(b.q)).index), duration: (n - 1) * DT * REC,
    flat: bodies.map((b) => flatness(b)),
  };
}
