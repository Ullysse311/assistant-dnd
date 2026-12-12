/* 4.0 (chantier cartes-v4) : le dessin « de cartographe » des souterrains, à l'encre de l'apparence (shared/encres.js).
   Hachures autour des murs (Dyson : paquets de traits orientés selon le mur, variés ; courbes de niveau en « topo » ;
   craie ; lavis ; plume), grottes organiques (champ lissé + marching squares + Chaikin + bruit, sol de roche), salles
   et couloirs (sols par matière), symboles à 72 % d'une case au trait de l'encre, portes distinctes (simple,
   verrouillée, secrète « S »), escaliers, numéros de salle encadrés, relevé spéléologique (stations et cotes, « topo »).
   Tout est calculé une fois par carte et par encre (cache), déterministe (même carte, même dessin). Dessins originaux. */
import { SQ, UNKNOWN, isWalk, cellAt, cellCenter, cellCorners, neighbors } from '../../../shared/mapdata.js';
import { isolignes, chaikin, bruiter, cheminD, poisson, bruit2, h01, graine, aire } from '../../../shared/cartographie.js';
import { esc } from '../core/util.js';
import partsV42 from '../i18n/parts/cartes-v4-2.js';

const f = (v) => String(Math.round(v * 10) / 10);
const isW = (ch) => ch != null && isWalk(ch);

/** La carte est-elle une grotte (dessin organique) ? Générée comme grotte. */
export const estGrotte = (m) => m?.gen?.type === 'cave' && !m.image;

// ------------------------------------------------------------ champ de distance au sol praticable
/**
 * Champ du souterrain : réseau de pas q (un quart de case) sur toute la carte ; `dedans` (sol praticable, grotte
 * lissée comprise) et `dist` (distance au sol, unités de carte, chanfrein 3-4). Calculé une fois par carte.
 */
function champ(m, dedansPt) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  // un quart de case ; un tiers sur une grande carte (plus de 6 000 cases) : le trait reste lissé par Chaikin
  const q = S / (m.n > 6000 ? 3 : 4);
  const nx = Math.ceil(m.width / q) + 1, ny = Math.ceil(m.height / q) + 1;
  const n = nx * ny, INF = 1e9;
  const dist = new Float32Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) dist[j * nx + i] = dedansPt(i * q, j * q) ? 0 : INF;
  const a = q, b = q * Math.SQRT2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; let d = dist[k];
    if (!d) continue;
    if (i > 0) d = Math.min(d, dist[k - 1] + a);
    if (j > 0) { d = Math.min(d, dist[k - nx] + a); if (i > 0) d = Math.min(d, dist[k - nx - 1] + b); if (i < nx - 1) d = Math.min(d, dist[k - nx + 1] + b); }
    dist[k] = d;
  }
  for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const k = j * nx + i; let d = dist[k];
    if (!d) continue;
    if (i < nx - 1) d = Math.min(d, dist[k + 1] + a);
    if (j < ny - 1) { d = Math.min(d, dist[k + nx] + a); if (i < nx - 1) d = Math.min(d, dist[k + nx + 1] + b); if (i > 0) d = Math.min(d, dist[k + nx - 1] + b); }
    dist[k] = d;
  }
  const at = (x, y) => {
    const fx = Math.max(0, Math.min(nx - 1.001, x / q)), fy = Math.max(0, Math.min(ny - 1.001, y / q));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * nx + i;
    return (dist[k] * (1 - tx) + dist[k + 1] * tx) * (1 - ty) + (dist[k + nx] * (1 - tx) + dist[k + nx + 1] * tx) * ty;
  };
  return { q, nx, ny, dist, at, S };
}

// ------------------------------------------------------------ grotte organique
/**
 * Contour organique d'une grotte : indicatrice du sol lissée (7 échantillons par point) + bruit, isoligne 0,5,
 * Chaikin. Renvoie { anneaux (sol), eau (anneaux des mares), dedans(x, y) }.
 */
function grotte(m) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  const h = S / 2;
  const nx = Math.ceil(m.width / h) + 1, ny = Math.ceil(m.height / h) + 1;
  const sd = graine(`${m.gen?.seed || ''}|grotte`);
  const nz = bruit2(sd), nz2 = bruit2(sd + 7);
  const OFF = [[0, 0], [0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3]];
  const echant = (test) => {
    const v = new Float32Array(nx * ny);
    const oui = new Uint8Array(m.n);
    for (let c = 0; c < m.n; c++) oui[c] = test(m.cells[c]) ? 1 : 0;
    // cases carrées : la case se calcule directement (même résultat que cellAt, bien plus vite)
    const ou = m.kind === 'square'
      ? (x, y) => { const c = Math.floor((x - m.ox) / m.cell), r = Math.floor((y - m.oy) / m.cell); return c < 0 || r < 0 || c >= m.cols || r >= m.rows ? 0 : oui[r * m.cols + c]; }
      : (x, y) => { const c = cellAt(m, x, y); return c >= 0 ? oui[c] : 0; };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = i * h, y = j * h;
      let s = 0;
      for (const [dx, dy] of OFF) s += ou(x + dx * S, y + dy * S);
      v[j * nx + i] = s / OFF.length + (nz(x / (S * 1.3), y / (S * 1.3)) - 0.5) * 0.34 + (nz2(x / (S * 0.45), y / (S * 0.45)) - 0.5) * 0.12;
    }
    return v;
  };
  const sol = echant((ch) => isW(ch) && ch !== UNKNOWN);
  const eauV = echant((ch) => ch === SQ.water);
  const lisser = (list, amp) => list.filter((c) => c.ferme && c.pts.length > 5 && Math.abs(aire(c.pts)) > S * S * 0.6)
    .map((c) => chaikin(bruiter(c.pts, amp, sd + 3, S * 0.55, true), 2, true));
  const anneaux = lisser(isolignes(sol, nx, ny, 0.5, { pas: h, bord: 0 }), S * 0.06);
  const eau = lisser(isolignes(eauV, nx, ny, 0.55, { pas: h, bord: 0 }), S * 0.03);
  const dedans = (x, y) => {
    const fx = Math.max(0, Math.min(nx - 1.001, x / h)), fy = Math.max(0, Math.min(ny - 1.001, y / h));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * nx + i;
    return (sol[k] * (1 - tx) + sol[k + 1] * tx) * (1 - ty) + (sol[k + nx] * (1 - tx) + sol[k + nx + 1] * tx) * ty >= 0.5;
  };
  return { anneaux, eau, dedans };
}

// ------------------------------------------------------------ hachures (selon l'encre)
/** Paquets de traits façon Dyson (ou craie) dans la bande autour du sol : orientés selon le mur, variés. */
function hachuresDyson(m, C, e, sd) {
  const S = C.S, bande = S * e.hachures.bande, craie = e.hachures.style === 'craie';
  const r = S * (craie ? 0.46 : 0.27) / Math.max(0.5, e.hachures.densite);
  const pts = poisson(m.width, m.height, r, sd, { accept: (x, y) => { const d = C.at(x, y); return d > S * 0.06 && d < bande; } });
  const R = (k, n) => h01((sd ^ Math.imul(k + 1, 2654435761) ^ Math.imul(n + 7, 40503)) | 0);
  let d = '';
  pts.forEach(([x, y], k) => {
    // normale au mur : gradient de la distance
    const e1 = S * 0.12;
    let gx = C.at(x + e1, y) - C.at(x - e1, y), gy = C.at(x, y + e1) - C.at(x, y - e1);
    const gl = Math.hypot(gx, gy) || 1; gx /= gl; gy /= gl;
    let ang;
    if (!craie && R(k, 1) < 0.62) ang = Math.atan2(gx, -gy) + (R(k, 2) - 0.5) * 0.5; // parallèle au mur (± 14°)
    else ang = R(k, 3) * Math.PI;
    const ux = Math.cos(ang), uy = Math.sin(ang), px = -uy, py = ux;
    const dw = C.at(x, y);
    const nl = craie ? 2 + Math.floor(R(k, 4) * 2) : 3 + Math.floor(R(k, 4) * 3);
    const sp = S * (craie ? 0.13 : 0.072);
    const L = S * (craie ? 0.62 : 0.4 + R(k, 5) * 0.22) * (1 - 0.3 * (dw / bande));
    for (let l = 0; l < nl; l++) {
      const off = (l - (nl - 1) / 2) * sp;
      const cx = x + px * off, cy = y + py * off;
      const ll = L * (0.75 + 0.25 * R(k, 10 + l));
      // découpe : la plus longue suite de points hors du sol et dans la bande
      const N = 6; let best = null, cur = null;
      for (let t = 0; t <= N; t++) {
        const s = -ll / 2 + (ll * t) / N, qx = cx + ux * s, qy = cy + uy * s, dd = C.at(qx, qy);
        if (dd > S * 0.03 && dd < bande * 1.08) { if (!cur) cur = [s, s]; else cur[1] = s; } else if (cur) { if (!best || cur[1] - cur[0] > best[1] - best[0]) best = cur; cur = null; }
      }
      if (cur && (!best || cur[1] - cur[0] > best[1] - best[0])) best = cur;
      if (!best || best[1] - best[0] < S * 0.08) continue;
      d += `M${f(cx + ux * best[0])} ${f(cy + uy * best[0])}L${f(cx + ux * best[1])} ${f(cy + uy * best[1])}`;
    }
  });
  return d;
}
/** Hachures parallèles à 45° (plume), bord extérieur irrégulier. */
function hachuresPlume(m, C, e, sd) {
  const S = C.S, bande = S * e.hachures.bande, sp = S * 0.13 / Math.max(0.5, e.hachures.densite);
  const nz = bruit2(sd);
  const W = m.width, H = m.height;
  let d = '';
  const step = S * 0.08;
  for (let c = -H; c < W; c += sp) {
    let on = null;
    for (let t = 0; ; t += step) {
      const x = c + t * 0.7071, y = t * 0.7071;
      if (x > W || y > H) { if (on) d += `L${f(on[0])} ${f(on[1])}`; break; }
      if (x < 0) continue;
      const dd = C.at(x, y), lim = bande * (0.65 + 0.45 * nz(x / (S * 1.2), y / (S * 1.2)));
      const inBand = dd > S * 0.03 && dd < lim;
      if (inBand && !on) { d += `M${f(x)} ${f(y)}`; on = [x, y]; } else if (inBand) on = [x, y]; else if (on) { d += `L${f(on[0])} ${f(on[1])}`; on = null; }
    }
  }
  return d;
}
/**
 * 4.0 (cartes-v4-2) : griffonnages de craie ou de fusain (zigzags rapides dans la bande autour des murs, en tous sens),
 * comme on hachure vite une ardoise. Jamais sur le sol.
 */
function griffonnes(m, C, e, sd) {
  const S = C.S, bande = S * e.hachures.bande;
  const r = (S * 0.52) / Math.max(0.5, e.hachures.densite);
  const pts = poisson(m.width, m.height, r, sd + 17, { accept: (x, y) => { const d = C.at(x, y); return d > S * 0.18 && d < bande * 0.92; } });
  const R = (k, n) => h01((sd ^ Math.imul(k + 1, 2654435761) ^ Math.imul(n + 7, 40503)) | 0);
  let d = '';
  pts.forEach(([x, y], k) => {
    const ang = R(k, 3) * Math.PI, ux = Math.cos(ang), uy = Math.sin(ang), px = -uy, py = ux;
    const n = 4 + Math.floor(R(k, 4) * 3), step = S * 0.085;
    for (let essai = 0; essai < 2; essai++) {
      const amp = S * (0.2 + 0.12 * R(k, 5)) * (essai ? 0.5 : 1);
      let seg = '', ok = true;
      for (let i = 0; i <= n; i++) {
        const off = (i - n / 2) * step, cote = i % 2 ? 1 : -1;
        const qx = x + px * off + ux * amp * cote * (0.75 + 0.5 * R(k, 10 + i)), qy = y + py * off + uy * amp * cote * (0.75 + 0.5 * R(k, 10 + i));
        if (C.at(qx, qy) < S * 0.07) { ok = false; break; }
        seg += `${i ? 'L' : 'M'}${f(qx)} ${f(qy)}`;
      }
      if (ok) { d += seg; break; }
    }
  });
  return d;
}
/** 4.0 (cartes-v4-2) : peigne de relevé (petits traits perpendiculaires au mur, côté roche, longs et courts alternés). */
function peigne(C, e, sd) {
  const S = C.S;
  const anneaux = niveauDistance(C, S * 0.08, sd + 23, 0);
  const pas = S * 0.19, e1 = S * 0.1;
  let d = '';
  for (const c of anneaux) {
    const P = c.pts, n = P.length;
    let reste = 0, k = 0;
    for (let i = 0; i < (c.ferme ? n : n - 1); i++) {
      const a = P[i], b = P[(i + 1) % n];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t = reste;
      while (t < L) {
        const x = a[0] + ((b[0] - a[0]) * t) / L, y = a[1] + ((b[1] - a[1]) * t) / L;
        let gx = C.at(x + e1, y) - C.at(x - e1, y), gy = C.at(x, y + e1) - C.at(x, y - e1);
        const gl = Math.hypot(gx, gy);
        if (gl > 1e-6) {
          gx /= gl; gy /= gl;
          const l = S * (k % 2 ? 0.16 : 0.3) * (0.85 + 0.3 * h01(sd + k * 7));
          d += `M${f(x)} ${f(y)}l${f(gx * l)} ${f(gy * l)}`;
        }
        k++; t += pas;
      }
      reste = t - L;
    }
  }
  return d;
}
/** Anneaux du champ de distance à un niveau (région « distance ≤ niveau »), lissés. */
function niveauDistance(C, niveau, sd, amp = 0) {
  if (!C.neg) { C.neg = new Float32Array(C.dist.length); for (let k = 0; k < C.neg.length; k++) C.neg[k] = -C.dist[k]; }
  const neg = C.neg;
  return isolignes(neg, C.nx, C.ny, -niveau, { pas: C.q, bord: -1e9 })
    .filter((c) => c.pts.length > 3)
    .map((c) => ({ ferme: c.ferme, pts: chaikin(amp ? bruiter(c.pts, amp, sd, C.S * 0.8, c.ferme) : c.pts, 2, c.ferme) }));
}
const anneauxD = (list) => list.map((c) => cheminD(c.pts, c.ferme)).join('');

/** Couche de roche autour du sol (fond, hachures) selon le style de l'encre. */
function rocheEtHachures(m, C, e, sd, S) {
  const st = e.hachures.style, bande = S * e.hachures.bande;
  const out = [];
  const fond = anneauxD(niveauDistance(C, bande * 0.98, sd + 1, S * 0.12));
  if (st === 'courbes') {
    // relevé : roche teintée, puis courbes qui épousent les parois (de plus en plus pâles)
    out.push(`<path class="c4-roche" fill-rule="evenodd" d="${fond}"/>`);
    [[0.2, 1], [0.42, 0.8], [0.68, 0.6], [0.95, 0.4]].forEach(([k, op], n) => {
      const d = anneauxD(niveauDistance(C, S * k, sd + 5 + n, S * 0.03));
      if (d) out.push(`<path class="c4-courbe" stroke-opacity="${op}" stroke-width="${f(S * (n ? 0.025 : 0.035))}" d="${d}"/>`);
    });
  } else if (st === 'lavis') {
    out.push(`<path class="c4-lavis" fill-rule="evenodd" fill-opacity=".28" d="${fond}"/>`);
    const d2 = anneauxD(niveauDistance(C, bande * 0.5, sd + 2, S * 0.08));
    if (d2) out.push(`<path class="c4-lavis" fill-rule="evenodd" fill-opacity=".32" d="${d2}"/>`);
    const d3 = anneauxD(niveauDistance(C, bande * 0.22, sd + 3, S * 0.04));
    if (d3) out.push(`<path class="c4-lavis" fill-rule="evenodd" fill-opacity=".3" d="${d3}"/>`);
    const h = hachuresDyson(m, C, { hachures: { ...e.hachures, densite: 0.45, style: 'dyson' } }, sd + 4);
    if (h) out.push(`<path class="c4-hach" stroke-opacity=".55" stroke-width="${f(S * 0.022)}" d="${h}"/>`);
  } else if (st === 'plume') {
    // codex : lavis de sépia léger, hachures parallèles à la plume
    out.push(`<path class="c4-lavis" fill-rule="evenodd" fill-opacity=".16" d="${fond}"/>`);
    out.push(`<path class="c4-hach" stroke-width="${f(S * 0.03)}" d="${hachuresPlume(m, C, e, sd)}"/>`);
  } else if (st === 'craie') {
    // 4.0 (cartes-v4-2) : craie (nuit) ou fusain (jour) : estompe le long des murs, puis griffonnages
    const fusain = e.dessin?.mur === 'fusain';
    const est = anneauxD(niveauDistance(C, bande * 0.62, sd + 6, S * 0.16));
    if (est) out.push(`<path class="c4-lavis c42-estompe" fill-rule="evenodd" fill-opacity="${fusain ? '.2' : '.09'}" d="${est}"/>`);
    out.push(`<path class="c4-hach${fusain ? '' : ' c4-craie'}" stroke-opacity="${fusain ? '.8' : '.72'}" stroke-width="${f(S * (fusain ? 0.04 : 0.042))}" d="${griffonnes(m, C, e, sd)}"/>`);
  } else if (st === 'peigne') {
    // carnet : relevé au crayon, petits traits perpendiculaires au mur côté roche (hachures de talus)
    out.push(`<path class="c4-hach" stroke-width="${f(S * 0.026)}" d="${peigne(C, e, sd)}"/>`);
  } else {
    out.push(`<path class="c4-roche" fill-rule="evenodd" d="${fond}"/>`);
    out.push(`<path class="c4-hach" stroke-width="${f(S * 0.034)}" d="${hachuresDyson(m, C, e, sd)}"/>`);
  }
  return out.join('');
}

/**
 * 4.0 (lieux-batiments) : roche et hachures de l'encre autour d'un sol quelconque (cave d'un bâtiment généré) ;
 * dedansPt(x, y) : point sur le sol. Même dessin que la roche des souterrains (aucun autre rendu ne change).
 */
export function rocheAutour(m, e, dedansPt, sd = 1) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  return rocheEtHachures(m, champ(m, dedansPt), e, sd, S);
}

// ------------------------------------------------------------ sols par matière
/** Motifs des sols (tuile) à l'encre : dalles, roche (grotte), quadrillage de relevé. */
function motifs(key, e, S, sd = 1, o = {}) {
  const id = (n) => `${key}-c4-${n}`;
  const lw = f(S * 0.03);
  // dalles irrégulières (2 × 2 cases) au trait fin
  const T = S * 2;
  const dalles = `M0 0H${f(T)}M0 ${f(S * 0.66)}H${f(T)}M0 ${f(S * 1.34)}H${f(T)}M${f(S * 0.55)} 0V${f(S * 0.66)}M${f(S * 1.38)} 0V${f(S * 0.66)}M${f(S * 0.2)} ${f(S * 0.66)}V${f(S * 1.34)}M${f(S * 0.98)} ${f(S * 0.66)}V${f(S * 1.34)}M${f(S * 1.7)} ${f(S * 0.66)}V${f(S * 1.34)}M${f(S * 0.62)} ${f(S * 1.34)}V${f(T)}M${f(S * 1.46)} ${f(S * 1.34)}V${f(T)}`;
  // roche de grotte : grains et cailloux (Poisson dans la tuile)
  const U = S * 3;
  const g = poisson(U, U, S * 0.32, sd ^ 0x5bd1e995);
  let grains = '', cailloux = '';
  g.forEach(([x, y], k) => {
    const r = S * (0.018 + 0.03 * h01(k * 7 + 3));
    if (h01(k * 13 + 1) < 0.16) {
      const rr = S * (0.06 + 0.05 * h01(k * 5 + 9));
      let d = '';
      for (let a = 0; a < 6; a++) { const t = (a / 6) * Math.PI * 2, q = rr * (0.75 + 0.35 * h01(k * 31 + a)); d += `${a ? 'L' : 'M'}${f(x + Math.cos(t) * q)} ${f(y + Math.sin(t) * q * 0.8)}`; }
      cailloux += d + 'Z';
    } else grains += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
  });
  // 4.0 (cartes-v4-2) : quadrillage discret en points (codex) ou en petites croix (craie, fusain) aux intersections
  const ox = o.ox || 0, oy = o.oy || 0, h = S / 2;
  const rp = S * 0.045, cx = S * 0.09;
  const grilleP = `<pattern id="${id('gpts')}" x="${f(ox - h)}" y="${f(oy - h)}" width="${f(S)}" height="${f(S)}" patternUnits="userSpaceOnUse"><path class="c42-gpt" d="M${f(h - rp)} ${f(h)}a${f(rp)} ${f(rp)} 0 1 0 ${f(2 * rp)} 0a${f(rp)} ${f(rp)} 0 1 0 ${f(-2 * rp)} 0"/></pattern>`
    + `<pattern id="${id('gcroix')}" x="${f(ox - h)}" y="${f(oy - h)}" width="${f(S)}" height="${f(S)}" patternUnits="userSpaceOnUse"><path class="c42-gcx" stroke-width="${f(S * 0.035)}" d="M${f(h - cx)} ${f(h)}h${f(2 * cx)}M${f(h)} ${f(h - cx)}v${f(2 * cx)}"/></pattern>`;
  return grilleP + `<pattern id="${id('dalles')}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="c4-salle" width="${f(T)}" height="${f(T)}"/><path class="c4-joint" stroke-width="${lw}" d="${dalles}"/></pattern>`
    + `<pattern id="${id('roche')}" width="${f(U)}" height="${f(U)}" patternUnits="userSpaceOnUse"><rect class="c4-grotte" width="${f(U)}" height="${f(U)}"/><path class="c4-grain" d="${grains}"/><path class="c4-caillou" stroke-width="${f(S * 0.022)}" d="${cailloux}"/></pattern>`;
}

// ------------------------------------------------------------ symboles au trait (vus de dessus, 24 × 24)
/** Symboles des souterrains redessinés au trait de l'encre (vus de dessus). Dessins originaux. */
export const SYM4 = {
  star: 'M12 2.5l2.6 6.2 6.6.5-5 4.4 1.6 6.5L12 16.6l-5.8 3.5 1.6-6.5-5-4.4 6.6-.5z',
  chest: 'M3.5 7.5h17v10h-17zM3.5 11h17M10 9.5h4v3h-4zM6 7.5v10M18 7.5v10',
  altar: 'M3 7h18v10H3zM5.5 9.5h13v5h-13zM9 12h6',
  statue: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  trap: 'M4 4h16v16H4zM4 4l16 16M20 4L4 20M8 12h8M12 8v8',
  pillar: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  fire: 'M12 4.5c2 3 5 4 5 8.5a5 5 0 0 1-10 0c0-2.6 1.6-3.6 2-5.6 1 .9 1.6 1.9 1.6 3.1 0-2.6.6-4.2 1.4-6zM4 20l16-3M4 17l16 3',
  skull: 'M12 3.5a7.5 7.5 0 0 0-7.5 7.5c0 2.8 1.4 4.6 3.6 5.6V20h7.8v-3.4c2.2-1 3.6-2.8 3.6-5.6A7.5 7.5 0 0 0 12 3.5zM8.6 10.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM15.4 10.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM10.5 20v-2.2M13.5 20v-2.2',
  well: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM3 12h3.5M17.5 12H21',
  tree: 'M12 3.5c-2.6 0-3.6 1.6-3.8 2.8-1.8.2-3.7 1.6-3.7 4 0 2 1.3 3.3 2.6 3.7-.2 1.9 1.2 3.9 3.6 3.9 1 0 1.6-.3 2.1-.7l-.3 3.3h3l-.3-3.3c.5.4 1.1.7 2.1.7 2.4 0 3.8-2 3.6-3.9 1.3-.4 2.6-1.7 2.6-3.7 0-2.4-1.9-3.8-3.7-4-.2-1.2-1.2-2.8-3.8-2.8z',
  tower: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21',
  ruin: 'M3.5 4.5h7v4h-3v11h-4zM20.5 19.5h-7v-4h3v-11h4zM10 13l2 2M13 9l1.5 1',
  cave: 'M3 18c1-7 4.5-12 9-12s8 5 9 12M7.5 18c.5-3.5 2.2-6 4.5-6s4 2.5 4.5 6M2.5 18h19',
  camp: 'M4 19L12 5l8 14zM12 5v14M9 19l3-5 3 5',
  castle: 'M4 6h4v3h3V6h2v3h3V6h4v14H4zM10 20v-4.5a2 2 0 0 1 4 0V20',
  boat: 'M3 13.5h18l-3.5 5h-11zM12 13.5V4l6 8.5',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9.5H5zM12 14.5v2.5',
  secret: 'M16.5 7.2C15.6 5.9 14 5 12 5 9.4 5 7.5 6.5 7.5 8.6c0 4.6 9 2.6 9 7.4 0 2.1-2 3.5-4.6 3.5-2.1 0-3.9-.9-4.9-2.4',
};
/**
 * 4.0 (cartes-v4-2) : escalier vu de dessus, dessiné comme sur un plan : volée en perspective (les côtés se resserrent
 * vers le bas), six marches, flèche de descente. Renvoie { fond, marches, fleche }.
 */
function escalier(x, y, S, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => `${f(x + u * c - v * s)} ${f(y + u * s + v * c)}`;
  const h = S * 0.47, w = S * 0.44, k2 = 0.5;
  const fond = `M${P(-w, -h)}L${P(w, -h)}L${P(w * k2, h)}L${P(-w * k2, h)}Z`;
  let marches = '';
  for (let k = 1; k < 7; k++) { const v = -h + (2 * h * k) / 7, ww = w * (1 - ((1 - k2) * k) / 7); marches += `M${P(-ww, v)}L${P(ww, v)}`; }
  const fleche = `M${P(0, -h * 0.55)}L${P(0, h * 0.45)}M${P(-w * 0.22, h * 0.2)}L${P(0, h * 0.45)}L${P(w * 0.22, h * 0.2)}`;
  return { fond, marches, fleche };
}

// ------------------------------------------------------------ portes
/** Porte d'une case de passage : orientation (axe du passage), sorte (simple, verrouillée). */
function portes(m, e, S, view, syms) {
  const out = { simple: [], verrou: [], cle: [], secret: [] };
  const sq = m.kind === 'square';
  const cell = sq ? m.cell : m.cell * 1.55;
  for (let i = 0; i < m.n; i++) {
    const ch = m.cells[i];
    const sym = syms.get(i);
    const secret = sym === 'secret';
    if (ch !== SQ.door && !(secret && ch === SQ.rock)) continue;
    const [x, y] = cellCenter(m, i);
    // axe : vers les deux voisins praticables les plus opposés
    const nb = neighbors(m, i).filter((j) => isW(m.cells[j]) && m.cells[j] !== UNKNOWN).map((j) => cellCenter(m, j));
    let ang = 0;
    if (nb.length >= 2) { let best = -1; for (let a = 0; a < nb.length; a++) for (let b = a + 1; b < nb.length; b++) { const d = Math.hypot(nb[a][0] - nb[b][0], nb[a][1] - nb[b][1]); if (d > best) { best = d; ang = Math.atan2(nb[b][1] - nb[a][1], nb[b][0] - nb[a][0]); } } } else if (nb.length === 1) ang = Math.atan2(nb[0][1] - y, nb[0][0] - x);
    if (secret && ch === SQ.rock && nb.length < 2) continue;
    const c = Math.cos(ang), s = Math.sin(ang);
    const P = (u, v) => `${f(x + u * c - v * s)} ${f(y + u * s + v * c)}`;
    const w = cell * 0.2, h = cell * 0.52; // u : le long du passage, v : en travers (4.0 cartes-v4-2 : plus grandes)
    const rect = `M${P(-w, -h)}L${P(w, -h)}L${P(w, h)}L${P(-w, h)}Z`;
    if (secret) {
      if (view === 'player') continue;
      out.secret.push({ x, y, d: `M${P(0, -h * 1.25)}L${P(0, h * 1.25)}` });
    } else if (sym === 'lock') { out.verrou.push(rect); out.cle.push(`M${P(-w * 0.9, 0)}L${P(w * 0.9, 0)}M${P(0, -h * 0.28)}L${P(0, h * 0.28)}`); } else out.simple.push(rect);
  }
  return out;
}

// ------------------------------------------------------------ assemblage (cache par carte et par encre)
const CACHE = new Map();
/**
 * Couches « cartographe » d'un souterrain (sous les murs, puis par-dessus) : { dessous, dessus, defs, grotte }.
 * o : { key, view, showGm }.
 */
export function souterrainSvg(m, e, o = {}) {
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const sig = `${e.cle}|${m.kind}|${m.cols}|${m.rows}|${m.cell}|${m.orient}|${o.view}|${o.showGm}|${o.lang || ''}|${m.gen?.seed || ''}|${m.gen?.type || ''}|${JSON.stringify(m.symbols || [])}|${JSON.stringify(m.labels || [])}|${JSON.stringify(m.rooms || [])}`;
  // 4.0 (cartes-v4-2) : une entrée par carte ET par encre (revenir à une encre déjà dessinée ne recalcule rien)
  const ck = `${key}|${e.cle}`;
  const hit = CACHE.get(ck);
  if (hit && hit.sig === sig && hit.cells === m.cells) return hit.res;
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  const sd = graine(`${m.gen?.seed || key}|${m.cols}x${m.rows}`);
  const G = estGrotte(m) ? grotte(m) : null;
  const solPt = G ? G.dedans : (x, y) => { const c = cellAt(m, x, y); return c >= 0 && isW(m.cells[c]) && m.cells[c] !== UNKNOWN; };
  const C = champ(m, solPt);
  const dessous = [], dessus = [];
  dessous.push(rocheEtHachures(m, C, e, sd, S));
  // 4.0 (cartes-v4-2) : sol, lavis et quadrillage selon l'encre
  const D = e.dessin || {};
  const solOp = D.sol === 'lavis' ? 0 : D.sol === 'frotte' ? 0.55 : D.sol === 'velin' ? 0.7 : 1;
  const lavis = D.sol === 'lavis' ? lavisSol(C, sd, S) : '';
  if (G) {
    const solD = G.anneaux.map((p) => cheminD(p, true)).join('');
    dessous.push(`<path class="c4-solg" fill-rule="evenodd" style="fill:url(#${key}-c4-roche)"${solOp < 1 ? ` fill-opacity="${solOp}"` : ''} d="${solD}"/>`);
    if (lavis) dessous.push(lavis);
    if (G.eau.length) dessous.push(`<path class="c4-eau" fill-rule="evenodd" stroke-width="${f(S * 0.035)}" d="${G.eau.map((p) => cheminD(p, true)).join('')}"/>`);
    dessus.push(...mursStyle(D.mur, `fill-rule="evenodd" d="${solD}"`, S * e.trait.mur, S, 'c4-paroi'));
  }
  // symboles posés sur les portes (verrou, secret) : lus pour le dessin des portes, pas dessinés à part
  const syms = new Map();
  const showGm = o.showGm !== false && o.view !== 'player';
  for (const s of m.symbols || []) if ((s.s === 'lock' || s.s === 'secret') && (showGm || !s.gm)) syms.set(s.i, s.s);
  const P = portes(m, e, S, showGm ? 'full' : 'player', syms);
  const sw = f(S * 0.07);
  if (P.simple.length) dessus.push(`<path class="c4-porte" stroke-width="${sw}" d="${P.simple.join('')}"/>`);
  if (P.verrou.length) dessus.push(`<path class="c4-porte c4-verrou" stroke-width="${sw}" d="${P.verrou.join('')}"/><path class="c4-cle" stroke-width="${f(S * 0.05)}" d="${P.cle.join('')}"/>`);
  for (const s of P.secret) dessus.push(`<path class="c4-secret-l" stroke-width="${f(S * 0.05)}" stroke-dasharray="${f(S * 0.08)} ${f(S * 0.06)}" d="${s.d}"/><text class="c4-secret" x="${f(s.x)}" y="${f(s.y)}" font-size="${f(S * 0.62)}" stroke-width="${f(S * 0.12)}">S</text>`);
  // escaliers
  let escF = '', escM = '', escA = '';
  for (let i = 0; i < m.n; i++) if (m.cells[i] === SQ.stairs) {
    const [x, y] = cellCenter(m, i);
    // la volée descend vers la roche (cul-de-sac) ; sinon le long de l'axe du passage
    const nb = neighbors(m, i).filter((j) => m.cells[j] === SQ.rock);
    const ws = neighbors(m, i).filter((j) => isW(m.cells[j]) && m.cells[j] !== UNKNOWN);
    let ang = Math.PI / 2;
    if (ws.length === 1) { const [bx, by] = cellCenter(m, ws[0]); ang = Math.atan2(y - by, x - bx) - Math.PI / 2; } else if (nb.length) { const [bx, by] = cellCenter(m, nb[0]); ang = Math.atan2(by - y, bx - x) - Math.PI / 2; }
    const E = escalier(x, y, S, ang);
    escF += E.fond; escM += E.marches; escA += E.fleche;
  }
  if (escF) dessus.push(`<path class="c4-esc" stroke-width="${f(S * 0.05)}" d="${escF}"/><path class="c4-escm" stroke-width="${f(S * 0.035)}" d="${escM}"/><path class="c4-escf" stroke-width="${f(S * 0.04)}" d="${escA}"/>`);
  // relevé spéléologique (topo, grotte) : cheminement de stations reliées, cotes de profondeur
  if (G && e.id === 'topo') dessus.push(releve(m, S, sd));
  // cotes (relevé technique, topo) ; annotations en marge (carnet)
  if (!G && m.kind === 'square' && D.cotes === 'oui') dessus.push(cotesSalles(m, S, o.lang));
  if (m.kind === 'square' && D.marge === 'oui') dessus.push(annotations(m, C, S, sd, { lang: o.lang, t: o.t, showGm }));
  // quadrillage en points ou en croix : motif posé sur le sol (cases praticables ; grotte : son contour lissé)
  let grille = '';
  if (D.grille === 'points' || D.grille === 'croix') {
    const pat = `url(#${key}-c4-${D.grille === 'points' ? 'gpts' : 'gcroix'})`;
    const dSol = G ? G.anneaux.map((p) => cheminD(p, true)).join('') : solCases(m);
    if (dSol && m.kind === 'square') grille = `<path class="c42-grille" fill-rule="evenodd" fill="${pat}" d="${dSol}"/>`;
  }
  const res = { dessous: dessous.join(''), dessus: dessus.join(''), defs: motifs(key, e, S, sd, { ox: m.ox, oy: m.oy }), grotte: !!G, clip: G ? G.anneaux.map((p) => cheminD(p, true)).join('') : '', lavis: G ? '' : lavis + bassins(m, S, sd), grille, solOp };
  CACHE.delete(ck);
  CACHE.set(ck, { sig, cells: m.cells, res });
  if (CACHE.size > 20) CACHE.delete(CACHE.keys().next().value);
  return res;
}

/**
 * 4.0 (cartes-v4-2) : bassins d'un donjon aux bords arrondis (indicatrice des cases d'eau lissée, isoligne, Chaikin) et
 * quelques rides ; à la place des cases bleues. Renvoie '' sans eau.
 */
function bassins(m, S, sd) {
  if (!m.cells.includes(SQ.water)) return '';
  const h = S / 2, nx = Math.ceil(m.width / h) + 1, ny = Math.ceil(m.height / h) + 1;
  const oui = new Uint8Array(m.n);
  for (let c = 0; c < m.n; c++) oui[c] = m.cells[c] === SQ.water ? 1 : 0;
  const ou = m.kind === 'square'
    ? (x, y) => { const c = Math.floor((x - m.ox) / m.cell), r = Math.floor((y - m.oy) / m.cell); return c < 0 || r < 0 || c >= m.cols || r >= m.rows ? 0 : oui[r * m.cols + c]; }
    : (x, y) => { const c = cellAt(m, x, y); return c >= 0 ? oui[c] : 0; };
  const OFF = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4], [0.28, 0.28], [-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28]];
  // échantillonnage limité au rectangle des cases d'eau (plus une case) : le reste vaut 0
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let c = 0; c < m.n; c++) if (oui[c]) { const [x, y] = cellCenter(m, c); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const i0 = Math.max(0, Math.floor((x0 - 2 * S) / h)), i1 = Math.min(nx - 1, Math.ceil((x1 + 2 * S) / h));
  const j0 = Math.max(0, Math.floor((y0 - 2 * S) / h)), j1 = Math.min(ny - 1, Math.ceil((y1 + 2 * S) / h));
  const v = new Float32Array(nx * ny);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { let s = 0; for (const [dx, dy] of OFF) s += ou(i * h + dx * S, j * h + dy * S); v[j * nx + i] = s / OFF.length; }
  const anneaux = isolignes(v, nx, ny, 0.45, { pas: h, bord: 0 }).filter((c) => c.ferme && c.pts.length > 4).map((c) => chaikin(bruiter(c.pts, S * 0.035, sd + 41, S * 0.6, true), 3, true));
  if (!anneaux.length) return '';
  const d = anneaux.map((p) => cheminD(p, true)).join('');
  // rides : deux ou trois petites vagues au milieu de chaque bassin
  let rides = '';
  anneaux.forEach((p, k) => {
    let sx = 0, sy = 0; for (const [x, y] of p) { sx += x; sy += y; }
    sx /= p.length; sy /= p.length;
    for (const [dx, dy] of [[-0.5, -0.3], [0.35, 0.25], [-0.2, 0.6]].slice(0, 2 + (k % 2))) rides += `M${f(sx + dx * S - S * 0.3)} ${f(sy + dy * S)}q${f(S * 0.15)} ${f(-S * 0.14)} ${f(S * 0.3)} 0t${f(S * 0.3)} 0`;
  });
  return `<path class="c4-eau" fill-rule="evenodd" stroke-width="${f(S * 0.04)}" d="${d}"/><path class="c4-eau c42-rive" fill="none" stroke-width="${f(S * 0.025)}" transform="translate(0 ${f(S * 0.06)})" d="${d}"/><path class="ct-wave cv-houle" style="--cv-houle:${f(S * 0.12)}px" stroke-width="${f(S * 0.035)}" d="${rides}"/>`;
}
/** 4.0 (cartes-v4-2) : lavis d'aquarelle sur le sol (bord humide : le pigment se concentre au bord, qui déborde un peu). */
function lavisSol(C, sd, S) {
  const d = anneauxD(niveauDistance(C, S * 0.05, sd + 31, S * 0.09));
  if (!d) return '';
  return `<path class="c42-lavis" fill-rule="evenodd" d="${d}"/><path class="c42-lavis-bord" fill-rule="evenodd" stroke-width="${f(S * 0.07)}" d="${d}"/>`;
}
/**
 * 4.0 (cartes-v4-2) : passes d'un mur selon l'encre (attrs : géométrie déjà écrite ; w : épaisseur ; cls : classe du
 * trait). Fusain : estompe large sous le trait ; craie : poussière, trait cassé, seconde passe décalée ; crayon :
 * seconde passe légère décalée ; plume, gravure, trait net : une passe.
 */
export function mursStyle(st, attrs, w, S, cls = 'ct-wall') {
  const out = [];
  if (st === 'fusain') out.push(`<path class="${cls} c42-fusain" fill="none" stroke-width="${f(w * 2.8)}" ${attrs}/>`);
  if (st === 'craie') out.push(`<path class="${cls} c42-poussiere" fill="none" stroke-width="${f(w * 2.4)}" ${attrs}/>`);
  out.push(`<path class="${cls}${st === 'craie' ? ' c4-craie' : ''}" fill="none" stroke-width="${f(w)}" ${attrs}/>`);
  if (st === 'craie' || st === 'fusain') out.push(`<path class="${cls}${st === 'craie' ? ' c4-craie' : ''}" fill="none" stroke-opacity=".45" transform="translate(${f(S * 0.04)} ${f(-S * 0.03)})" stroke-width="${f(w * 0.45)}" ${attrs}/>`);
  if (st === 'crayon') out.push(`<path class="${cls}" fill="none" stroke-opacity=".4" transform="translate(${f(S * 0.03)} ${f(S * 0.025)})" stroke-width="${f(w * 0.55)}" ${attrs}/>`);
  return out;
}
/** 4.0 (cartes-v4-2) : cotes d'un relevé technique (longueur des salles, au-dessus de leur mur nord, dans la roche). */
function cotesSalles(m, S, lang) {
  const at = (c, r) => (c < 0 || r < 0 || c >= m.cols || r >= m.rows ? SQ.rock : m.cells[r * m.cols + c]);
  let d = '', txt = '';
  const fs = S * 0.4;
  for (const r of m.rooms || []) {
    if (!r || r.w < 4 || r.y < 2) continue;
    let libre = true;
    for (let c = r.x - 1; c <= r.x + r.w && libre; c++) if (at(c, r.y - 1) !== SQ.rock || at(c, r.y - 2) !== SQ.rock) libre = false;
    if (!libre) continue;
    const y = m.oy + (r.y - 0.55) * S, x0 = m.ox + r.x * S, x1 = m.ox + (r.x + r.w) * S, t = S * 0.14;
    d += `M${f(x0)} ${f(y)}H${f(x1)}M${f(x0 - t)} ${f(y + t)}L${f(x0 + t)} ${f(y - t)}M${f(x1 - t)} ${f(y + t)}L${f(x1 + t)} ${f(y - t)}M${f(x0)} ${f(y - S * 0.2)}V${f(y + S * 0.42)}M${f(x1)} ${f(y - S * 0.2)}V${f(y + S * 0.42)}`;
    const val = lang === 'en' ? `${r.w * 5} ft` : `${String(Math.round(r.w * 15) / 10).replace('.', ',')} m`;
    txt += `<text class="c42-cote" x="${f((x0 + x1) / 2)}" y="${f(y - S * 0.06)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.3)}">${esc(val)}</text>`;
  }
  return d ? `<g class="c42-cotes"><path class="c42-cotel" stroke-width="${f(S * 0.025)}" d="${d}"/>${txt}</g>` : '';
}
/** Textes des annotations en marge (carnet), par langue. */
const trNote = (o, k) => (o.t ? o.t('c42.note.' + k) : partsV42[o.lang === 'en' ? 'en' : 'fr']['c42.note.' + k]);
/**
 * 4.0 (cartes-v4-2) : annotations au crayon dans la roche, reliées à ce qu'elles décrivent par un trait (carnet de relevé).
 * Une par sorte de chose, posées là où il y a de la place (jamais sur le sol), au plus six.
 */
function annotations(m, C, S, sd, { lang = 'fr', t = null, showGm = true } = {}) {
  const T = new Proxy({}, { get: (_, k) => trNote({ lang, t }, String(k)) });
  const cibles = [];
  const vu = new Set();
  const ajoute = (k, i) => { if (vu.has(k) || i < 0) return; vu.add(k); cibles.push([k, i]); };
  for (let i = 0; i < m.n && cibles.length < 6; i++) {
    const ch = m.cells[i];
    if (ch === SQ.stairs) ajoute('esc', i);
    else if (ch === SQ.water) ajoute('eau', i);
    else if (ch === SQ.rough) ajoute('eboulis', i);
  }
  for (const s of m.symbols || []) {
    if (cibles.length >= 6) break;
    if (s.s === 'trap' && s.gm && showGm) ajoute('trap', s.i);
    else if (s.s === 'lock' && (showGm || !s.gm)) ajoute('lock', s.i);
    else if (s.s === 'chest' && (showGm || !s.gm)) ajoute('chest', s.i);
  }
  const fs = S * 0.42;
  const pris = [];
  let traits = '', txt = '';
  cibles.forEach(([k, i], n) => {
    const [cx, cy] = cellCenter(m, i);
    const texte = T[k];
    const w = texte.length * fs * 0.5, h = fs * 1.1;
    let best = null;
    for (const rr of [2.2, 3, 3.8, 4.8]) {
      for (let a = 0; a < 16 && !best; a++) {
        const g = ((a + (sd % 16) + n * 5) / 16) * Math.PI * 2;
        const x = cx + Math.cos(g) * rr * S, y = cy + Math.sin(g) * rr * S;
        const bx = x - w / 2, by = y - h / 2;
        if (bx < S * 0.6 || by < S * 0.6 || bx + w > m.width - S * 0.6 || by + h > m.height - S * 0.6) continue;
        let ok = true;
        for (const [px, py] of [[bx, by], [bx + w, by], [bx, by + h], [bx + w, by + h], [x, y], [bx + w / 2, by], [bx + w / 2, by + h], [bx + w / 4, y], [bx + (3 * w) / 4, y]]) if (C.at(px, py) < S * 0.45) { ok = false; break; }
        if (ok && pris.some((b) => bx < b.x + b.w + S * 0.3 && bx + w + S * 0.3 > b.x && by < b.y + b.h + S * 0.3 && by + h + S * 0.3 > b.y)) ok = false;
        if (ok) best = { x, y, bx, by };
      }
      if (best) break;
    }
    if (!best) return;
    pris.push({ x: best.bx, y: best.by, w, h });
    // trait de rappel : du bord du texte vers la chose, arrêté juste avant, petit point au bout
    const ax = best.x + Math.sign(cx - best.x) * Math.min(w / 2, Math.abs(cx - best.x)), ay = best.y + (cy > best.y ? h / 2 : -h / 2) * 0.6;
    const dx = cx - ax, dy = cy - ay, L = Math.hypot(dx, dy) || 1;
    const ex = cx - (dx / L) * S * 0.42, ey = cy - (dy / L) * S * 0.42;
    traits += `M${f(ax)} ${f(ay)}Q${f((ax + ex) / 2 + dy * 0.12)} ${f((ay + ey) / 2 - dx * 0.12)} ${f(ex)} ${f(ey)}`;
    traits += `M${f(ex - S * 0.05)} ${f(ey)}a${f(S * 0.05)} ${f(S * 0.05)} 0 1 0 ${f(S * 0.1)} 0a${f(S * 0.05)} ${f(S * 0.05)} 0 1 0 ${f(-S * 0.1)} 0`;
    txt += `<text class="c42-note${k === 'trap' ? ' gm' : ''}" x="${f(best.x)}" y="${f(best.y)}" font-size="${f(fs)}" transform="rotate(${f(-3 + 6 * h01(sd + n))} ${f(best.x)} ${f(best.y)})">${esc(texte)}</text>`;
  });
  return traits ? `<g class="c42-notes"><path class="c42-rappel" stroke-width="${f(S * 0.03)}" d="${traits}"/>${txt}</g>` : '';
}

/** Cheminement topographique d'une grotte : stations tous les 6 pas le long du plus long chemin, cotes en mètres. */
function releve(m, S, sd) {
  const walk = (i) => isW(m.cells[i]) && m.cells[i] !== UNKNOWN;
  let start = -1;
  for (let i = 0; i < m.n; i++) if (m.cells[i] === SQ.stairs) { start = i; break; }
  if (start < 0) for (let i = 0; i < m.n; i++) if (walk(i)) { start = i; break; }
  if (start < 0) return '';
  const bfs = (a) => {
    const d = new Int32Array(m.n).fill(-1), prev = new Int32Array(m.n).fill(-1); d[a] = 0; const q = [a]; let far = a;
    for (let k = 0; k < q.length; k++) for (const j of neighbors(m, q[k], m.kind === 'square')) if (d[j] < 0 && walk(j)) { d[j] = d[q[k]] + 1; prev[j] = q[k]; q.push(j); if (d[j] > d[far]) far = j; }
    return { far, prev, d };
  };
  const a = bfs(start), b = bfs(a.far);
  const path = [];
  for (let k = b.far; k >= 0; k = b.prev[k]) path.push(k);
  const st = path.filter((_, k) => k % 6 === 0 || k === path.length - 1).map((i) => cellCenter(m, i));
  if (st.length < 2) return '';
  let d = '', tri = '', txt = '';
  st.forEach(([x, y], k) => {
    d += `${k ? 'L' : 'M'}${f(x)} ${f(y)}`;
    const r = S * 0.17;
    tri += `M${f(x)} ${f(y - r)}L${f(x + r * 0.87)} ${f(y + r * 0.5)}L${f(x - r * 0.87)} ${f(y + r * 0.5)}Z`;
    const prof = -Math.round(2 + k * 1.5 + h01(sd + k) * 3);
    if (k % 2 === 0 || k === st.length - 1) txt += `<text class="c4-prof" x="${f(x + S * 0.3)}" y="${f(y - S * 0.25)}" font-size="${f(S * 0.36)}" stroke-width="${f(S * 0.09)}">${prof} m</text>`;
  });
  return `<g class="c4-releve"><path class="c4-chem" stroke-width="${f(S * 0.03)}" stroke-dasharray="${f(S * 0.16)} ${f(S * 0.1)}" d="${d}"/><path class="c4-station" stroke-width="${f(S * 0.03)}" d="${tri}"/>${txt}</g>`;
}

/** Règles des classes de ce dessin (ajoutées aux règles du SVG : écran et export PNG). */
export const DESSIN_RULES = `
.c4-roche{fill:var(--ct-rock)}
.c4-lavis{fill:var(--ct-hatch)}
.c4-hach{fill:none;stroke:var(--ct-hatch);stroke-linecap:round}
.c4-craie{stroke-dasharray:6 1.5 9 2}
.c4-courbe{fill:none;stroke:var(--ct-hatch);stroke-linejoin:round}
.c4-salle{fill:var(--ct-floor)}
.c4-couloir{fill:var(--ct-corridor)}
.c4-grotte{fill:var(--ct-cave)}
.c4-joint{fill:none;stroke:var(--ct-ink);stroke-opacity:.16}
.c4-grain{fill:var(--ct-grain);fill-opacity:.55}
.c4-caillou{fill:none;stroke:var(--ct-grain);stroke-opacity:.85;stroke-linejoin:round}
.c4-solg{stroke:none}
.c4-eau{fill:var(--ct-water);stroke:var(--ct-wave);stroke-linejoin:round}
.c4-paroi{fill:none;stroke:var(--ct-ink);stroke-linejoin:round;stroke-linecap:round}
.c4-porte{fill:var(--ct-symbg);stroke:var(--ct-door);stroke-linejoin:round}
.c4-verrou{stroke:var(--ct-lock)}
.c4-cle{fill:none;stroke:var(--ct-lock);stroke-linecap:round}
.c4-secret-l{fill:none;stroke:var(--ct-secret)}
.c4-secret,.c4-prof{fill:var(--ct-secret);stroke:var(--ct-symbg);paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font-title);font-weight:800;text-anchor:middle;dominant-baseline:central}
.c4-prof{fill:var(--ct-label);stroke:var(--ct-halo);font-family:var(--ct-font);font-weight:600;text-anchor:start;font-variant-numeric:tabular-nums}
.c4-esc{fill:var(--ct-symbg);stroke:var(--ct-ink);stroke-linejoin:round}
.c4-escm{fill:none;stroke:var(--ct-ink);stroke-linecap:round}
.c4-escf{fill:none;stroke:var(--ct-accent);stroke-linecap:round;stroke-linejoin:round}
.c42-estompe{stroke:none}
.c42-rive{stroke-opacity:.35}
.c42-fusain{stroke-opacity:.16}
.c42-poussiere{stroke-opacity:.1}
.c42-lavis{fill:var(--ct-wash);fill-opacity:.3;stroke:none}
.c42-lavis-bord{fill:none;stroke:var(--ct-wash);stroke-opacity:.55;stroke-linejoin:round}
.c42-gpt{fill:var(--ct-grid)}
.c42-gcx{fill:none;stroke:var(--ct-grid);stroke-linecap:round}
.c42-grille{stroke:none}
.c42-cotel{fill:none;stroke:var(--ct-ink);stroke-linecap:square}
.c42-cote{fill:var(--ct-ink);stroke:var(--ct-paper);paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font);font-weight:600;text-anchor:middle;font-variant-numeric:tabular-nums}
.c42-rappel{fill:none;stroke:var(--ct-ink);stroke-opacity:.7;stroke-linecap:round}
.c42-note{fill:var(--ct-ink);font-family:var(--ct-font-title);font-weight:500;text-anchor:middle;dominant-baseline:central}
.c42-note.gm{fill:var(--ct-gm)}
.c42-rub{stroke:var(--ct-numbg);paint-order:stroke;stroke-linejoin:round;font-weight:800}
.c42-rubl{fill:none;stroke:var(--ct-num);stroke-linecap:round}
.c42-numc{fill:none;stroke:var(--ct-num);stroke-linecap:round;stroke-linejoin:round}
.c42-numct{fill:var(--ct-num)}
.c4-sym.c42-tresor{stroke:var(--ct-treasure)}
.c4-chem{fill:none;stroke:var(--ct-accent)}
.c4-station{fill:var(--ct-symbg);stroke:var(--ct-accent);stroke-linejoin:round}
.c4-sym{fill:none;stroke:var(--ct-sym);stroke-linecap:round;stroke-linejoin:round}
.c4-sym-h{fill:var(--ct-symbg);stroke:var(--ct-symbg);stroke-linecap:round;stroke-linejoin:round}
.c4-sym.gm{stroke:var(--ct-gm)}
.c4-num{fill:var(--ct-numbg);stroke:var(--ct-num)}
.c4-numt,.ct-label.c4-numt,.ct-label.gm.c4-numt{fill:var(--ct-num);stroke:none;font-style:normal;font-family:var(--ct-font-title);font-weight:700;text-anchor:middle;dominant-baseline:central;font-variant-numeric:tabular-nums}
.c4-grille{fill:none;stroke:var(--ct-grid)}
.c4-grille5{fill:none;stroke:var(--ct-gridb)}
`;

/**
 * Symboles (hors portes) au trait de l'encre : 72 % d'une case, halo du sol derrière. Renvoie une chaîne SVG.
 */
export function symbolesSvg(m, e, { showGm = true } = {}) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  const sz = S * 0.72, sc = Math.round((sz / 24) * 1000) / 1000;
  const sw = Math.round(((S * 0.05) / sc) * 100) / 100;
  let out = '';
  for (const s of m.symbols || []) {
    if (!SYM4[s.s] || !(s.i >= 0 && s.i < m.n) || m.cells[s.i] === UNKNOWN || (s.gm && !showGm)) continue;
    if ((s.s === 'lock' || s.s === 'secret') && (m.cells[s.i] === SQ.door || m.cells[s.i] === SQ.rock)) continue;
    const [x, y] = cellCenter(m, s.i);
    const tr = `translate(${f(x - sz / 2)} ${f(y - sz / 2)}) scale(${sc})`;
    const tres = s.s === 'chest' || s.s === 'star' ? ' c42-tresor' : '';
    out += `<g transform="${tr}"><path class="c4-sym-h" stroke-width="${f(sw * 2.6)}" d="${SYM4[s.s]}"/><path class="c4-sym${s.gm ? ' gm' : tres}" stroke-width="${f(sw)}" d="${SYM4[s.s]}"/></g>`;
  }
  return out;
}

/**
 * 4.0 (cartes-v4-2) : place d'un numéro de salle qui ne tombe ni sur un meuble ni sur un escalier, une porte ou l'eau :
 * la case libre la plus proche (même salle si possible), sinon la place d'origine.
 */
export function placeNumero(m, l, occupe) {
  if (m.kind !== 'square') return [l.x, l.y];
  const ci = cellAt(m, l.x, l.y);
  const libre = (i) => i >= 0 && m.cells[i] === SQ.floor && !occupe.has(i);
  if (ci < 0 || libre(ci)) return [l.x, l.y];
  const c0 = ci % m.cols, r0 = (ci - c0) / m.cols;
  const salle = (m.rooms || []).find((r) => r && c0 >= r.x && c0 < r.x + r.w && r0 >= r.y && r0 < r.y + r.h);
  let best = -1, bd = Infinity;
  for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
    const c = c0 + dc, r = r0 + dr;
    if (c < 0 || r < 0 || c >= m.cols || r >= m.rows) continue;
    if (salle && (c < salle.x || c >= salle.x + salle.w || r < salle.y || r >= salle.y + salle.h)) continue;
    const i = r * m.cols + c, d = dc * dc + dr * dr;
    if (libre(i) && d < bd) { bd = d; best = i; }
  }
  if (best < 0) return [l.x, l.y];
  const [x, y] = cellCenter(m, best);
  return [x, y + m.cell * 0.04];
}

/** Numéros de salle (étiquettes numériques du MJ) au style de l'encre, jamais sur un meuble. Renvoie { svg, ids }. */
export function numerosSvg(m, e, { showGm = true } = {}) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  const st = e.dessin?.numero || 'cadre';
  const ids = new Set();
  const occupe = new Set((m.symbols || []).filter((s) => showGm || !s.gm).map((s) => s.i));
  let out = '';
  for (const l of m.labels || []) {
    if (!/^\d{1,3}$/.test(String(l.text)) || (l.gm && !showGm)) continue;
    const ci = cellAt(m, l.x, l.y);
    if (ci >= 0 && m.cells[ci] === UNKNOWN) continue;
    ids.add(l.id);
    const [x, y] = placeNumero(m, l, occupe);
    const n = String(l.text), gm = l.gm ? ' gm' : '';
    if (st === 'rubrique') {
      // codex : numéro rubriqué au vermillon, sans cadre, petit trait de plume dessous
      const fs = S * 0.66;
      out += `<text class="ct-label${gm} c4-numt c42-rub" x="${f(x)}" y="${f(y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.28)}">${esc(n)}</text><path class="c42-rubl" stroke-width="${f(S * 0.035)}" d="M${f(x - fs * 0.32 * n.length)} ${f(y + fs * 0.5)}q${f(fs * 0.32 * n.length)} ${f(fs * 0.12)} ${f(fs * 0.64 * n.length)} 0"/>`;
    } else if (st === 'craie' || st === 'cercle') {
      // craie : cercle griffonné de couleur ; carnet : numéro cerclé au crayon
      const fs = S * 0.5, r = fs * (0.62 + 0.18 * (n.length - 1));
      const k = Number(n) || 1, a = (k * 1.7) % 6.283;
      const P = (g, rr) => `${f(x + Math.cos(g) * rr)} ${f(y + Math.sin(g) * rr * 0.92)}`;
      let d = `M${P(a, r)}`;
      for (let t = 1; t <= 14; t++) d += `L${P(a + (t / 12) * 6.283, r * (1 + 0.06 * Math.sin(t * 1.9 + k)))}`;
      out += `<path class="c42-numc${st === 'craie' ? ' c4-craie' : ''}" stroke-width="${f(S * (st === 'craie' ? 0.06 : 0.035))}" d="${d}"/><text class="ct-label${gm} c4-numt c42-numct" x="${f(x)}" y="${f(y + fs * 0.04)}" font-size="${f(fs)}">${esc(n)}</text>`;
    } else {
      const fs = S * 0.5, w = fs * (0.62 * n.length + 0.7), h = fs * 1.3;
      out += `<rect class="c4-num" x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" stroke-width="${f(S * 0.04)}"/><text class="ct-label${gm} c4-numt" x="${f(x)}" y="${f(y + fs * 0.04)}" font-size="${f(fs)}">${esc(n)}</text>`;
    }
  }
  return { svg: out, ids };
}

/** Quadrillage des souterrains : fin sur le sol, une ligne plus marquée toutes les 5 cases (carrés). */
export function grilleSvg(m, S, clipId) {
  if (m.kind !== 'square') return '';
  let d = '', d5 = '';
  for (let c = 1; c < m.cols; c++) (c % 5 ? (x) => { d += x; } : (x) => { d5 += x; })(`M${f(m.ox + c * S)} ${f(m.oy)}V${f(m.oy + m.rows * S)}`);
  for (let r = 1; r < m.rows; r++) (r % 5 ? (x) => { d += x; } : (x) => { d5 += x; })(`M${f(m.ox)} ${f(m.oy + r * S)}H${f(m.ox + m.cols * S)}`);
  const clip = clipId ? ` clip-path="url(#${clipId})"` : '';
  return `<g${clip}><path class="c4-grille" stroke-width="${f(S * 0.022)}" d="${d}"/><path class="c4-grille5" stroke-width="${f(S * 0.03)}" d="${d5}"/></g>`;
}

/** Sol des salles (rectangles du générateur) et des couloirs, pour le chemin de découpe de la grille. */
export function solCases(m) {
  const S = m.cell;
  let d = '';
  for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols;) {
    const ok = (cc) => { const ch = m.cells[r * m.cols + cc]; return isW(ch) && ch !== UNKNOWN; };
    if (!ok(c)) { c++; continue; }
    let e = c; while (e < m.cols && ok(e)) e++;
    d += `M${f(m.ox + c * S)} ${f(m.oy + r * S)}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`;
    c = e;
  }
  return d;
}
/** Salles du générateur (rectangles entiers praticables), en chemin. */
export function sallesD(m) {
  if (m.kind !== 'square') return '';
  const S = m.cell;
  // 4.0 (cartes-v4-2) : seulement les cases praticables du rectangle (salle ronde, octogonale, à piliers…)
  const ok = (c, r) => { const ch = m.cells[r * m.cols + c]; return isW(ch) && ch !== UNKNOWN; };
  let d = '';
  for (const o of m.rooms || []) {
    if (!o || !(o.w > 0 && o.h > 0)) continue;
    for (let r = Math.max(0, o.y); r < Math.min(m.rows, o.y + o.h); r++) for (let c = Math.max(0, o.x); c < Math.min(m.cols, o.x + o.w);) {
      if (!ok(c, r)) { c++; continue; }
      let e = c; while (e < Math.min(m.cols, o.x + o.w) && ok(e, r)) e++;
      d += `M${f(m.ox + c * S)} ${f(m.oy + r * S)}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`;
      c = e;
    }
  }
  return d;
}
export { cellCorners };
