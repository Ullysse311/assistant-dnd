/* 4.0 (chantier lieux-ville) : le DESSIN d'une carte de ville (hameau, village, bourg, ville murée), à l'encre de
   l'apparence. Vue d'en haut, comme une belle carte de ville de jeu : campagne en soles de champs (sillons, prés, vignes,
   vergers, potagers), bois, eau lissée (rivière, mer) et quais, rues hiérarchisées (routes, grandes rues, rues,
   ruelles : largeur, cerne et pavé), places, ponts et jetées, enceinte (courtines, tours, portes) ou palissade,
   maisons en parcelles jointives aux toits à quatre pans ombrés selon la manière de l'encre (aplats et ombre portée en
   topo, hachures gravées en taille-douce, bois et cuivre en enseigne, lavis en carnet, enluminure discrète en codex),
   temple, château, halle ; étiquettes sans collision (quartiers, places, eaux, portes, routes ; noms des rues le long
   de leur tracé). Couleurs : variables --ct-* (encre commune) et --vl-* (shared/ville-encres.js), jamais en dur.

   Les cases restent la règle du jeu : une maison n'est dessinée que si ses cases sont encore des « # » (le MJ peut en
   abattre une au pinceau), une case « # » peinte à la main reçoit un toit, l'eau suit les cases « ~ », les bois les
   cases « % ». Calculé une fois par carte ET par encre (cache), comme les régions. Dessin écrit à la main. */
import { cellAt, UNKNOWN } from '../../../shared/mapdata.js';
import { isolignes, chaikin, cheminD, poisson, h01, graine, largeurTexte } from '../../../shared/cartographie.js';
import { encreVille } from '../../../shared/ville-encres.js';
import { esc } from '../core/util.js';
import { COINS_HABILLAGE } from '../../../shared/mapgen-base.js';

const f = (v) => String(Math.round(v * 10) / 10);
const pts = (flat) => { const o = []; for (let k = 0; k + 1 < (flat?.length || 0); k += 2) o.push([flat[k], flat[k + 1]]); return o; };
const mil = (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const lg = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const centre = (p) => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };
const dPoly = (p) => cheminD(p, true);
const dLigne = (p) => cheminD(p, false);
/** Lumière du nord-ouest : direction (unitaire) vers la source. */
const LUM = [-0.7071, -0.7071];

/** Segments parallèles à `u`, espacés de `sp`, coupés à un polygone convexe → chemin SVG. */
function hachurer(poly, u, sp, decal = 0.5) {
  const n = [-u[1], u[0]];
  let a = Infinity, b = -Infinity;
  for (const p of poly) { const t = p[0] * n[0] + p[1] * n[1]; a = Math.min(a, t); b = Math.max(b, t); }
  let d = '';
  for (let t = a + sp * decal; t < b; t += sp) {
    let s0 = Infinity, s1 = -Infinity;
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      const tp = p[0] * n[0] + p[1] * n[1], tq = q[0] * n[0] + q[1] * n[1];
      if ((tp - t) * (tq - t) > 0 || tp === tq) continue;
      const r = (t - tp) / (tq - tp), x = p[0] + (q[0] - p[0]) * r, y = p[1] + (q[1] - p[1]) * r;
      const s = x * u[0] + y * u[1];
      s0 = Math.min(s0, s); s1 = Math.max(s1, s);
    }
    if (s1 - s0 > sp * 0.15) d += `M${f(n[0] * t + u[0] * s0)} ${f(n[1] * t + u[1] * s0)}L${f(n[0] * t + u[0] * s1)} ${f(n[1] * t + u[1] * s1)}`;
  }
  return d;
}

/**
 * Toit à quatre pans d'un quadrilatère [a, b, c, d] (façade a-b sur la rue) : faîtage selon la plus grande dimension,
 * croupes aux deux bouts. Renvoie { pans: [{ p, ombre (0 clair, 1 mi-ombre, 2 ombre), u (sens des tuiles) }], faite }.
 */
function toit4(q) {
  const [a, b, c, d] = q;
  const lf = (lg(a, b) + lg(d, c)) / 2, lp = (lg(a, d) + lg(b, c)) / 2;
  let r0, r1, pans;
  if (lp >= lf) {
    const m0 = mil(a, b), m1 = mil(d, c), h = Math.min(lf * 0.5, lp * 0.42) / lp;
    r0 = mil(m0, m1, h); r1 = mil(m1, m0, h);
    pans = [[a, r0, r1, d], [b, c, r1, r0], [a, b, r0], [c, d, r1]];
  } else {
    const m0 = mil(a, d), m1 = mil(b, c), h = Math.min(lp * 0.5, lf * 0.42) / lf;
    r0 = mil(m0, m1, h); r1 = mil(m1, m0, h);
    pans = [[a, b, r1, r0], [d, r0, r1, c], [a, r0, d], [b, c, r1]];
  }
  const g = centre(q);
  const out = pans.map((p) => {
    const cp = centre(p), v = [cp[0] - g[0], cp[1] - g[1]], l = Math.hypot(v[0], v[1]) || 1;
    const dot = (v[0] * LUM[0] + v[1] * LUM[1]) / l;
    // sens des tuiles : de l'égout vers le faîtage (perpendiculaire au bord extérieur du pan)
    const e0 = p[0], e1 = p[1], t = [e1[0] - e0[0], e1[1] - e0[1]], tl = Math.hypot(t[0], t[1]) || 1;
    return { p, ombre: dot > 0.35 ? 0 : dot < -0.35 ? 2 : 1, u: [-t[1] / tl, t[0] / tl], bord: [e0, e1] };
  });
  return { pans: out, faite: [r0, r1] };
}

/** Le bâtiment est-il encore là (ses cases sont des « # » ; une halle ouverte : du sol) ? */
function batVisible(m, poly, t) {
  const c = centre(poly);
  if (t === 'halle') { const i = cellAt(m, c[0], c[1]); return i >= 0 && m.cells[i] === '.'; }
  let n = 0, ok = 0;
  for (const p of [c, ...poly.map((q) => mil(c, q, 0.55))]) {
    const i = cellAt(m, p[0], p[1]);
    if (i < 0) continue;
    n++;
    if (m.cells[i] === '#') ok++;
  }
  return n > 0 && ok / n >= 0.5;
}

// ------------------------------------------------------------ arbres (vus d'en haut, à l'encre)
function arbre(st, x, y, r, k) {
  const v = h01(k * 7 + 3);
  if (st === 'aplat' || st === 'enlumine') return { c: `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`, o: `M${f(x - r * 0.2)} ${f(y + r * 0.95)}a${f(r * 0.9)} ${f(r * 0.6)} 0 0 0 ${f(r * 1.15)} ${f(-r * 0.8)}` };
  // houppier festonné (gravure, craie, lavis)
  let c = '';
  const n = 7;
  for (let a = 0; a <= n; a++) {
    const t = (a / n) * Math.PI * 2, q = r * (0.82 + 0.28 * h01(k * 13 + a + Math.floor(v * 9)));
    const x1 = x + Math.cos(t) * q, y1 = y + Math.sin(t) * q;
    c += a ? `Q${f(x + Math.cos(t - Math.PI / n) * q * 1.25)} ${f(y + Math.sin(t - Math.PI / n) * q * 1.25)} ${f(x1)} ${f(y1)}` : `M${f(x1)} ${f(y1)}`;
  }
  return { c: c + 'Z', o: `M${f(x + r * 0.1)} ${f(y + r * 0.2)}l${f(r * 0.35)} ${f(r * 0.3)}` };
}

// ------------------------------------------------------------ eau
const d2Seg = (x, y, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2;
};
const dansPoly = (x, y, P) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
};
/**
 * Champ de l'eau, case par case (1 : de l'eau à dessiner) : les cases « ~ », et sous un pont ou une jetée les cases dont
 * deux voisins opposés sont de l'eau (le pont enjambe la rivière, il ne la coupe pas). 4.0 (finitions-3) : « sous » =
 * sous le tablier (segment du pont élargi de sa demi-largeur, polygone de la jetée) à une demi-case près, et plus tout le
 * rectangle englobant élargi de deux cases, qui noyait les cases de terre au pied des jetées (une flaque derrière le quai).
 */
export function champEau(m, V) {
  const S = m.cell;
  const sousPont = new Uint8Array(m.n);
  const tabliers = [...(V.ponts || []).map((b) => ({ p: pts(b.p), w: Number(b.w) || S })), ...(V.jetees || []).map((j) => ({ p: pts(j.p), w: 0 }))];
  for (const b of tabliers) {
    const p = b.p;
    if (p.length < 2) continue;
    const ferme = p.length > 2, marge = b.w / 2 + S * 0.5, m2 = marge * marge;
    const x0 = Math.min(...p.map((q) => q[0])) - marge, x1 = Math.max(...p.map((q) => q[0])) + marge;
    const y0 = Math.min(...p.map((q) => q[1])) - marge, y1 = Math.max(...p.map((q) => q[1])) + marge;
    for (let r = Math.max(0, Math.floor(y0 / S)); r <= Math.min(m.rows - 1, Math.floor(y1 / S)); r++) {
      for (let c = Math.max(0, Math.floor(x0 / S)); c <= Math.min(m.cols - 1, Math.floor(x1 / S)); c++) {
        const i = r * m.cols + c, x = (c + 0.5) * S, y = (r + 0.5) * S;
        if (m.cells[i] === '#') continue;
        let pres = ferme && dansPoly(x, y, p);
        for (let k = 0; !pres && k < p.length - (ferme ? 0 : 1); k++) pres = d2Seg(x, y, p[k], p[(k + 1) % p.length]) <= m2;
        if (pres) sousPont[i] = 1;
      }
    }
  }
  const champ = new Float32Array(m.n);
  for (let i = 0; i < m.n; i++) {
    if (m.cells[i] === '~') champ[i] = 1;
    else if (sousPont[i]) {
      const c = i % m.cols, r = (i - c) / m.cols;
      const w = (dc, dr) => { const cc = c + dc, rr = r + dr; return cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows && (m.cells[rr * m.cols + cc] === '~' || sousPont[rr * m.cols + cc]); };
      if ((w(-1, 0) && w(1, 0)) || (w(0, -1) && w(0, 1))) champ[i] = 1;
    }
  }
  return champ;
}

// ------------------------------------------------------------ assemblage
const CACHE = new Map();
/**
 * Couches d'une ville : { fond (campagne, eau, rues, champs), dessus (bâtiments, enceinte, ponts), etiquettes, defs,
 * ids (étiquettes déjà dessinées) }. o : { key, showGm, lang }.
 */
export function villeSvg(m, e, o = {}) {
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const V = m.ville || {};
  const sig = `${e.cle}|${m.cols}|${m.rows}|${m.cell}|${o.showGm !== false}`;
  const ck = `${key}|${e.cle}`;
  const hit = CACHE.get(ck);
  if (hit && hit.sig === sig && hit.cells === m.cells && hit.ville === V && hit.labels === m.labels) return hit.res;
  const S = m.cell, W = m.width, H = m.height;
  const ve = encreVille(e);
  const man = ve.toit;
  const sd = graine(`${m.gen?.seed || key}|ville`);
  const fond = [], dessus = [], defs = [];
  const kf = Math.max(0.8, Math.min(2, m.cols / 80));

  // ---------------------------------------------------- campagne et sol de la ville
  fond.push(`<rect class="vl-campagne" x="0" y="0" width="${f(W)}" height="${f(H)}"/>`);
  // champs (soles en lanières) : à-plat par culture, sillons, haie
  const CH = { ble: '', pre: '', vigne: '', verger: '', potager: '' };
  let sillons = '', rangs = '', haies = '', vergers = '';
  (V.champs || []).forEach((c, k) => {
    const p = pts(c.p);
    if (p.length < 3) return;
    const g = centre(p), i = cellAt(m, g[0], g[1]);
    if (i < 0 || m.cells[i] === '#' || m.cells[i] === '~' || m.cells[i] === UNKNOWN) return;
    const kind = CH[c.k] !== undefined ? c.k : 'pre';
    const d = dPoly(p);
    CH[kind] += d;
    haies += d;
    const u0 = c.s && (c.s[0] || c.s[1]) ? [c.s[0] / 100, c.s[1] / 100] : [1, 0];
    const ul = Math.hypot(u0[0], u0[1]) || 1, u = [u0[0] / ul, u0[1] / ul];
    if (kind === 'ble') sillons += hachurer(p, u, S * 0.42);
    else if (kind === 'potager') sillons += hachurer(p, u, S * 0.3);
    else if (kind === 'vigne') rangs += hachurer(p, u, S * 0.55);
    else if (kind === 'verger') {
      const n = [-u[1], u[0]];
      for (const [x, y] of grilleDans(p, u, n, S * 0.95)) { const r = S * 0.3 * (0.85 + 0.3 * h01(k * 31 + Math.round(x))); vergers += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`; }
    } else if (kind === 'pre') {
      // touffes d'herbe clairsemées
      for (const [x, y] of grilleDans(p, u, [-u[1], u[0]], S * 1.3)) { const r = S * 0.12; sillons += `M${f(x - r)} ${f(y)}l${f(r * 0.5)} ${f(-r)}M${f(x + r * 0.1)} ${f(y)}l${f(r * 0.5)} ${f(-r * 0.9)}`; }
    }
  });
  for (const [k, d] of Object.entries(CH)) if (d) fond.push(`<path class="vl-champ vl-${k}" d="${d}"/>`);
  if (sillons) fond.push(`<path class="vl-sillon" stroke-width="${f(S * 0.05)}" d="${sillons}"/>`);
  if (rangs) fond.push(`<path class="vl-sillon vl-rang" stroke-width="${f(S * 0.12)}" stroke-dasharray="${f(S * 0.08)} ${f(S * 0.22)}" d="${rangs}"/>`);
  if (vergers) fond.push(`<path class="vl-arbre-v" stroke-width="${f(S * 0.04)}" d="${vergers}"/>`);
  if (haies) fond.push(`<path class="vl-haie" stroke-width="${f(S * (man === 'hachure' ? 0.05 : 0.08))}" d="${haies}"/>`);

  // ---------------------------------------------------- eau (cases « ~ », ponts et jetées compris) : rivage lissé
  const champ = champEau(m, V);
  const lignesEau = isolignes(champ, m.cols, m.rows, 0.5, { pas: S, ox: S / 2, oy: S / 2, bord: -1 })
    .filter((c) => c.pts.length > 3)
    .map((c) => chaikin(c.pts, 3, c.ferme));
  if (lignesEau.length) {
    const d = lignesEau.map((p) => cheminD(p, true)).join('');
    defs.push(`<clipPath id="${key}-vl-eau"><path d="${d}"/></clipPath>`);
    fond.push(`<path class="vl-rive-h" stroke-width="${f(S * 0.9)}" d="${d}"/><path class="vl-eau" d="${d}"/>`);
    // matière de l'eau selon l'encre : lignes de rivage (topo, codex), hachures horizontales (taille-douce), craie, lavis
    let dv = '';
    if (man === 'hachure') dv = hachurer([[0, 0], [W, 0], [W, H], [0, H]], [1, 0], S * 0.32);
    else {
      const vagues = poisson(W, H, S * 1.6, sd + 7, { accept: (x, y) => { const i = cellAt(m, x, y); return i >= 0 && champ[i] === 1; } });
      vagues.forEach(([x, y], k) => { const r = S * (0.28 + 0.12 * h01(k)); dv += `M${f(x - r)} ${f(y)}q${f(r * 0.5)} ${f(-r * 0.5)} ${f(r)} 0t${f(r)} 0`; });
    }
    if (dv) fond.push(`<path class="vl-vague${man === 'hachure' ? ' grave' : ''}" clip-path="url(#${key}-vl-eau)" stroke-width="${f(S * (man === 'hachure' ? 0.035 : 0.05))}" d="${dv}"/>`);
    fond.push(`<path class="vl-rive" stroke-width="${f(S * 0.07)}" d="${d}"/>`);
  }

  // ---------------------------------------------------- bois (cases « % ») : houppiers
  const bois = poisson(W, H, S * 0.62, sd + 3, { accept: (x, y) => { const i = cellAt(m, x, y); return i >= 0 && m.cells[i] === '%'; } });
  let bc = '', bo = '';
  bois.forEach(([x, y], k) => { const t = arbre(man, x, y, S * (0.42 + 0.2 * h01(k * 3 + 1)), k); bc += t.c; bo += t.o; });
  if (bc) fond.push(`<path class="vl-bois" stroke-width="${f(S * 0.045)}" d="${bc}"/><path class="vl-bois-o" stroke-width="${f(S * 0.05)}" d="${bo}"/>`);

  // ---------------------------------------------------- rues et places : cerne puis pavé (les croisements se fondent)
  const rues = (V.rues || []).map((r) => ({ ...r, P: chaikin(pts(r.p), 2, false) })).filter((r) => r.P.length > 1);
  const places = (V.places || []).map((x) => ({ ...x, P: pts(x.p) })).filter((x) => x.P.length > 2);
  const cerne = { 1: '', 2: '', 3: '', 4: '' }, pave = { 1: '', 2: '', 3: '', 4: '' };
  const largeur = {};
  for (const r of rues) { const k = r.k >= 1 && r.k <= 4 ? r.k : 3; cerne[k] += dLigne(r.P); largeur[k] = Math.max(largeur[k] || 0, r.w); }
  for (const k of [1, 2, 3, 4]) pave[k] = cerne[k];
  // sol de la ville (terre battue, cours) : sous les parcelles, le long des rues et des places, et dans l'enceinte
  const anneau = [];
  for (const w of V.murs || []) if (w.k === 'muraille' || w.k === 'palissade') anneau.push(...pts(w.p));
  const solD = (cerne[2] || '') + (cerne[3] || '') + (cerne[4] || '');
  fond.splice(1, 0, `${anneau.length > 8 ? `<path class="vl-sol" d="${dPoly(trierAnneau(anneau))}"/>` : ''}<path class="vl-sol-l" stroke-width="${f(S * 9)}" d="${solD}"/>`);
  const bordW = S * (man === 'hachure' ? 0.07 : man === 'lavis' ? 0.05 : 0.1);
  let dPl = '';
  for (const x of places) dPl += dPoly(x.P);
  // cernes : routes, ruelles, rues, grandes rues, places
  for (const k of [1, 4, 3, 2]) if (cerne[k]) fond.push(`<path class="vl-rue-b${k === 1 ? ' route' : ''}" stroke-width="${f((largeur[k] || S) + bordW * 2)}" d="${cerne[k]}"/>`);
  if (dPl) fond.push(`<path class="vl-place-b" stroke-width="${f(bordW * 2)}" d="${dPl}"/>`);
  for (const k of [1, 4, 3, 2]) if (pave[k]) fond.push(`<path class="vl-rue${k === 2 ? ' grande' : k === 1 ? ' route' : ''}" stroke-width="${f(largeur[k] || S)}" d="${pave[k]}"/>`);
  if (dPl) fond.push(`<path class="vl-place" d="${dPl}"/>`);
  // pavés de la grand-place (topo et codex : semis discret ; gravure : pointillé)
  const marche = places.find((x) => x.k === 'marche');
  if (marche && (man === 'hachure' || man === 'enlumine' || man === 'aplat')) {
    let dp = '';
    for (const [x, y] of grilleDans(marche.P, [1, 0], [0, 1], S * 0.7)) dp += `M${f(x)} ${f(y)}h${f(S * 0.02)}`;
    if (dp) fond.push(`<path class="vl-pave" stroke-width="${f(S * 0.07)}" d="${dp}"/>`);
  }

  // ---------------------------------------------------- quais, jetées, ponts
  const quais = (V.quais || []).map((q) => chaikin(pts(q.p), 2, false)).filter((p) => p.length > 1);
  if (quais.length) dessus.push(`<path class="vl-quai" stroke-width="${f(S * 0.32)}" d="${quais.map(dLigne).join('')}"/><path class="vl-quai-l" stroke-width="${f(S * 0.06)}" d="${quais.map(dLigne).join('')}"/>`);
  let dj = '';
  for (const j of V.jetees || []) { const p = pts(j.p); if (p.length > 2) dj += dPoly(p); }
  if (dj) dessus.push(`<path class="vl-jetee" stroke-width="${f(S * 0.06)}" d="${dj}"/>`);
  let dpo = '', dpa = '';
  for (const b of V.ponts || []) {
    const [a, z] = pts(b.p);
    if (!a || !z) continue;
    const L = lg(a, z) || 1, u = [(z[0] - a[0]) / L, (z[1] - a[1]) / L], n = [-u[1], u[0]];
    const hw = (b.w || S * 2) / 2, ext = S * 0.6;
    const A = [a[0] - u[0] * ext, a[1] - u[1] * ext], Z = [z[0] + u[0] * ext, z[1] + u[1] * ext];
    const q = [[A[0] + n[0] * hw, A[1] + n[1] * hw], [Z[0] + n[0] * hw, Z[1] + n[1] * hw], [Z[0] - n[0] * hw, Z[1] - n[1] * hw], [A[0] - n[0] * hw, A[1] - n[1] * hw]];
    dpo += dPoly(q);
    dpa += dLigne([q[0], q[1]]) + dLigne([q[3], q[2]]);
  }
  if (dpo) dessus.push(`<path class="vl-pont-o" transform="translate(${f(S * 0.12)} ${f(S * 0.16)})" d="${dpo}"/><path class="vl-pont" stroke-width="${f(S * 0.05)}" d="${dpo}"/><path class="vl-parapet" stroke-width="${f(S * 0.22)}" d="${dpa}"/>`);

  // ---------------------------------------------------- bâtiments
  const bats = (V.bat || []).map((b) => ({ ...b, P: pts(b.p) })).filter((b) => b.P.length > 2 && batVisible(m, b.P, b.t));
  // ombre portée (une seule passe : les recouvrements ne s'assombrissent pas)
  if (ve.ombreForce > 0) {
    let dO = '';
    for (const b of bats) if (b.t !== 'halle') dO += dPoly(b.P);
    if (dO) dessus.push(`<path class="vl-ombre" transform="translate(${f(S * 0.2)} ${f(S * 0.26)})" d="${dO}"/>`);
  }
  // toits des maisons : trois tons par pan (clair, mi-ombre, ombre), faîtages, cerne
  const T = ['', '', ''];
  let faites = '', cerneB = '', hach = '', tuiles = '';
  const nobles = [];
  for (const b of bats) {
    if (b.t === 'temple' || b.t === 'donjon' || b.t === 'halle' || b.P.length !== 4) { nobles.push(b); continue; }
    const r = toit4(b.P);
    for (const pan of r.pans) {
      T[pan.ombre] += dPoly(pan.p);
      if (man === 'hachure' && pan.ombre > 0) hach += hachurer(pan.p, pan.u, S * (pan.ombre === 2 ? 0.13 : 0.24));
      if (man === 'bois' && pan.ombre < 2) tuiles += hachurer(pan.p, [pan.u[1], -pan.u[0]], S * 0.26);
    }
    faites += dLigne(r.faite) + r.pans.slice(2).map((pan) => dLigne([pan.p[0], pan.p[2]]) + dLigne([pan.p[1], pan.p[2]])).join('');
    cerneB += dPoly(b.P);
  }
  const twB = S * (man === 'hachure' ? 0.07 : man === 'bois' ? 0.08 : man === 'lavis' ? 0.045 : 0.05);
  if (T[0]) dessus.push(`<path class="vl-toit" d="${T[0]}"/>`);
  if (T[1]) dessus.push(`<path class="vl-toit mi" d="${T[1]}"/>`);
  if (T[2]) dessus.push(`<path class="vl-toit o" d="${T[2]}"/>`);
  if (hach) dessus.push(`<path class="vl-hach" stroke-width="${f(S * 0.045)}" d="${hach}"/>`);
  if (tuiles) dessus.push(`<path class="vl-tuile" stroke-width="${f(S * 0.03)}" d="${tuiles}"/>`);
  if (faites) dessus.push(`<path class="vl-faite" stroke-width="${f(S * (man === 'hachure' ? 0.04 : 0.035))}" d="${faites}"/>`);
  if (cerneB && man === 'lavis') {
    // lavis : le pigment s'accumule au bord de la tache (liseré plus sombre, à l'intérieur)
    dessus.push(`<path class="vl-lavis-bord" stroke-width="${f(S * 0.16)}" d="${cerneB}"/>`);
  }
  if (cerneB) {
    if (man === 'lavis') dessus.push(`<path class="vl-cerne" stroke-width="${f(twB)}" transform="translate(${f(S * 0.06)} ${f(-S * 0.04)})" stroke-opacity=".55" d="${cerneB}"/>`);
    dessus.push(`<path class="vl-cerne" stroke-width="${f(twB)}" d="${cerneB}"/>`);
  }
  // toits peints à la main (cases « # » sans maison générée ni mur) : un bloc de toit par case
  const couvert = new Uint8Array(m.n);
  const marquer = (poly, marge) => {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    for (let y = Math.min(...ys) - marge; y <= Math.max(...ys) + marge; y += S / 2) for (let x = Math.min(...xs) - marge; x <= Math.max(...xs) + marge; x += S / 2) { const i = cellAt(m, x, y); if (i >= 0) couvert[i] = 1; }
  };
  for (const b of V.bat || []) { const p = pts(b.p); if (p.length > 2) marquer(p, S * 0.5); }
  for (const w of V.murs || []) { const p = pts(w.p); for (let k = 1; k < p.length; k++) marquer([p[k - 1], p[k]], S * 0.9); }
  for (const t of V.tours || []) marquer([[t.x, t.y]], t.r + S * 0.5);
  let mains = '';
  for (let i = 0; i < m.n; i++) {
    if (m.cells[i] !== '#' || couvert[i]) continue;
    const c = i % m.cols, r = (i - c) / m.cols;
    mains += `M${f(m.ox + c * S + S * 0.06)} ${f(m.oy + r * S + S * 0.06)}h${f(S * 0.88)}v${f(S * 0.88)}h${f(-S * 0.88)}z`;
  }
  if (mains) dessus.push(`<path class="vl-toit mi vl-main" stroke-width="${f(twB)}" d="${mains}"/>`);
  // temple, donjon, halle, logis
  for (const b of nobles) dessus.push(noble(b, man, S));

  // ---------------------------------------------------- enceinte : courtines, palissade, tours, portes
  const murs = (V.murs || []).map((w) => ({ k: w.k, P: pts(w.p) })).filter((w) => w.P.length > 1);
  const runs = (P) => {
    // morceaux encore debout : points dont la case est un mur, une tour ou une porte
    const out = []; let cur = [];
    const dense = [];
    for (let k = 1; k < P.length; k++) { const n = Math.max(1, Math.ceil(lg(P[k - 1], P[k]) / (S * 0.5))); for (let j = k === 1 ? 0 : 1; j <= n; j++) dense.push(mil(P[k - 1], P[k], j / n)); }
    for (const p of dense) { const i = cellAt(m, p[0], p[1]); const ok = i < 0 || m.cells[i] === '#' || m.cells[i] === '+'; if (ok) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  let dM = '', dPal = '', dCh = '';
  for (const w of murs) for (const r of runs(w.P)) { if (w.k === 'palissade') dPal += dLigne(r); else if (w.k === 'chateau') dCh += dLigne(r); else dM += dLigne(r); }
  const wM = S * 1.25, wC = S * 0.9;
  if (dM || dCh) {
    dessus.push(`<path class="vl-mur-o" transform="translate(${f(S * 0.2)} ${f(S * 0.26)})" stroke-width="${f(wM)}" d="${dM}"/>`);
    dessus.push(`<path class="vl-mur-b" stroke-width="${f(wM + S * 0.16)}" d="${dM}"/><path class="vl-mur-b" stroke-width="${f(wC + S * 0.16)}" d="${dCh}"/>`);
    dessus.push(`<path class="vl-mur" stroke-width="${f(wM)}" d="${dM}"/><path class="vl-mur" stroke-width="${f(wC)}" d="${dCh}"/>`);
    // chemin de ronde crénelé
    dessus.push(`<path class="vl-creneau" stroke-width="${f(S * 0.16)}" stroke-dasharray="${f(S * 0.3)} ${f(S * 0.24)}" d="${dM}${dCh}"/>`);
  }
  if (dPal) dessus.push(`<path class="vl-pal-b" stroke-width="${f(S * 0.62)}" d="${dPal}"/><path class="vl-pal" stroke-width="${f(S * 0.46)}" stroke-dasharray="${f(S * 0.2)} ${f(S * 0.08)}" d="${dPal}"/>`);
  let dT = '', dTo = '';
  for (const t of V.tours || []) {
    const i = cellAt(m, t.x, t.y);
    if (i >= 0 && m.cells[i] !== '#' && m.cells[i] !== '+') continue;
    if (V.m === 'palissade' && !t.g) { const r = t.r * 1.1; dT += `M${f(t.x - r)} ${f(t.y - r)}h${f(2 * r)}v${f(2 * r)}h${f(-2 * r)}z`; continue; }
    dT += `M${f(t.x - t.r)} ${f(t.y)}a${f(t.r)} ${f(t.r)} 0 1 0 ${f(2 * t.r)} 0a${f(t.r)} ${f(t.r)} 0 1 0 ${f(-2 * t.r)} 0z`;
    dTo += `M${f(t.x - t.r * 0.55)} ${f(t.y)}a${f(t.r * 0.55)} ${f(t.r * 0.55)} 0 1 0 ${f(t.r * 1.1)} 0a${f(t.r * 0.55)} ${f(t.r * 0.55)} 0 1 0 ${f(-t.r * 1.1)} 0z`;
  }
  if (dT) dessus.push(`<path class="vl-tour-o" transform="translate(${f(S * 0.2)} ${f(S * 0.26)})" d="${dT}"/><path class="vl-tour" stroke-width="${f(S * 0.09)}" d="${dT}"/>`);
  if (dTo) dessus.push(`<path class="vl-tour-i" stroke-width="${f(S * 0.05)}" d="${dTo}"/>`);
  let dG = '';
  for (const g of V.portes || []) {
    const i = cellAt(m, g.x, g.y);
    if (i >= 0 && m.cells[i] !== '+' && m.cells[i] !== '#') continue;
    const L = Math.hypot(g.dx, g.dy) || 1, u = [g.dx / L, g.dy / L], n = [-u[1], u[0]];
    const hw = (g.w || S * 2) / 2, hd = S * 0.75;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [g.x + u[0] * a * hd + n[0] * b * hw, g.y + u[1] * a * hd + n[1] * b * hw]);
    dG += dPoly(q) + dLigne([mil(q[0], q[3], 0.5), mil(q[1], q[2], 0.5)]);
  }
  if (dG) dessus.push(`<path class="vl-porte" stroke-width="${f(S * 0.08)}" d="${dG}"/>`);

  // ---------------------------------------------------- quadrillage de jeu (léger : la carte reste lisible)
  let dq = '';
  for (let c = 1; c < m.cols; c++) dq += `M${f(m.ox + c * S)} ${f(m.oy)}V${f(m.oy + m.rows * S)}`;
  for (let r = 1; r < m.rows; r++) dq += `M${f(m.ox)} ${f(m.oy + r * S)}H${f(m.ox + m.cols * S)}`;
  dessus.push(`<path class="vl-grille" stroke-width="${f(S * 0.018)}" d="${dq}"/>`);

  const et = etiquettesVille(m, e, { key, showGm: o.showGm !== false, rues, kf });
  defs.push(et.defs);
  const res = { fond: fond.join(''), dessus: dessus.join(''), etiquettes: et.svg, defs: defs.join(''), ids: et.ids };
  CACHE.delete(ck);
  CACHE.set(ck, { sig, cells: m.cells, ville: V, labels: m.labels, res });
  if (CACHE.size > 12) CACHE.delete(CACHE.keys().next().value);
  return res;
}

/** Points d'une enceinte (morceaux mis bout à bout) rangés autour de leur centre : le contour de la ville. */
function trierAnneau(p) {
  const c = centre(p);
  return p.map((q) => [Math.atan2(q[1] - c[1], q[0] - c[0]), q]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
/** Points d'une grille (axes u, n, pas sp) à l'intérieur d'un polygone convexe. */
function grilleDans(poly, u, n, sp) {
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of poly) { const s = p[0] * u[0] + p[1] * u[1], t = p[0] * n[0] + p[1] * n[1]; a0 = Math.min(a0, s); a1 = Math.max(a1, s); b0 = Math.min(b0, t); b1 = Math.max(b1, t); }
  const out = [];
  for (let s = a0 + sp * 0.5; s < a1; s += sp) for (let t = b0 + sp * 0.5; t < b1; t += sp) {
    const x = u[0] * s + n[0] * t, y = u[1] * s + n[1] * t;
    if (dansConvexe(x, y, poly)) out.push([x, y]);
    if (out.length > 400) return out;
  }
  return out;
}
function dansConvexe(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Temple (nef, abside, clocher), donjon (crénelé), halle (ouverte), logis noble. */
function noble(b, man, S) {
  const P = b.P, d = dPoly(P);
  const tw = S * (man === 'hachure' ? 0.08 : 0.07);
  if (b.t === 'halle') {
    // halle ouverte : grand toit clair et piliers
    const r = toit4(P);
    let pil = '';
    for (const p of P) { const c = mil(p, centre(P), 0.12); pil += `M${f(c[0] - S * 0.12)} ${f(c[1] - S * 0.12)}h${f(S * 0.24)}v${f(S * 0.24)}h${f(-S * 0.24)}z`; }
    return `<path class="vl-ombre" transform="translate(${f(S * 0.2)} ${f(S * 0.26)})" d="${d}"/><path class="vl-toit halle" stroke-width="${f(tw)}" d="${d}"/><path class="vl-faite" stroke-width="${f(S * 0.05)}" d="${dLigne(r.faite)}${r.pans.slice(2).map((pan) => dLigne([pan.p[0], pan.p[2]]) + dLigne([pan.p[1], pan.p[2]])).join('')}"/><path class="vl-cerne" stroke-width="${f(S * 0.04)}" d="${pil}"/>`;
  }
  if (b.t === 'donjon') {
    const c = centre(P), inner = P.map((p) => mil(c, p, 0.72));
    const h = man === 'hachure' ? `<path class="vl-hach" stroke-width="${f(S * 0.035)}" d="${hachurer(P, [0.7071, -0.7071], S * 0.16)}"/>` : '';
    return `<path class="vl-ombre" transform="translate(${f(S * 0.35)} ${f(S * 0.45)})" d="${d}"/><path class="vl-donjon" stroke-width="${f(tw * 1.6)}" d="${d}"/>${h}<path class="vl-toit noble" stroke-width="${f(tw)}" d="${dPoly(inner)}"/><path class="vl-creneau" stroke-width="${f(S * 0.22)}" stroke-dasharray="${f(S * 0.3)} ${f(S * 0.26)}" d="${dPoly(P.map((p) => mil(c, p, 0.9)))}"/>`;
  }
  if (b.t === 'temple' && P.length > 5) {
    // nef : P[0] P[1] (façade), P[2]… abside …, P[n-1] ; faîtage de la façade au chevet ; clocher sur la façade
    const f0 = mil(P[0], P[1]), fond = centre(P.slice(2, P.length - 1));
    const t = [P[1][0] - P[0][0], P[1][1] - P[0][1]], tl = Math.hypot(t[0], t[1]) || 1, ut = [t[0] / tl, t[1] / tl];
    const nn = [fond[0] - f0[0], fond[1] - f0[1]], nl = Math.hypot(nn[0], nn[1]) || 1, un = [nn[0] / nl, nn[1] / nl];
    const ct = [f0[0] + un[0] * tl * 0.55, f0[1] + un[1] * tl * 0.55], r = tl * 0.38;
    const clocher = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, bb]) => [ct[0] + ut[0] * a * r + un[0] * bb * r, ct[1] + ut[1] * a * r + un[1] * bb * r]);
    const moitie = [P[0], f0, fond, ...P.slice(Math.ceil(P.length / 2) + 1)];
    const ombre = man === 'hachure' ? `<path class="vl-hach" stroke-width="${f(S * 0.035)}" d="${hachurer([P[0], f0, mil(f0, fond, 1), P[P.length - 1]], un, S * 0.14)}"/>` : `<path class="vl-toit noble o" d="${dPoly(moitie)}"/>`;
    return `<path class="vl-ombre" transform="translate(${f(S * 0.3)} ${f(S * 0.38)})" d="${d}"/><path class="vl-toit noble" stroke-width="${f(tw)}" d="${d}"/>${ombre}<path class="vl-faite" stroke-width="${f(S * 0.05)}" d="${dLigne([f0, fond])}"/><path class="vl-cerne noble" stroke-width="${f(tw)}" d="${d}"/><path class="vl-clocher" stroke-width="${f(tw)}" d="${dPoly(clocher)}${dLigne([clocher[0], clocher[2]])}${dLigne([clocher[1], clocher[3]])}"/>`;
  }
  // logis (château) ou forme libre : toit noble
  if (P.length === 4) {
    const r = toit4(P);
    const o = r.pans.filter((pan) => pan.ombre === 2).map((pan) => dPoly(pan.p)).join('');
    return `<path class="vl-ombre" transform="translate(${f(S * 0.2)} ${f(S * 0.26)})" d="${d}"/><path class="vl-toit noble" d="${d}"/>${o ? `<path class="vl-toit noble o" d="${o}"/>` : ''}<path class="vl-faite" stroke-width="${f(S * 0.04)}" d="${dLigne(r.faite)}"/><path class="vl-cerne noble" stroke-width="${f(tw)}" d="${d}"/>`;
  }
  return `<path class="vl-toit noble" stroke-width="${f(tw)}" d="${d}"/><path class="vl-cerne noble" stroke-width="${f(tw)}" d="${d}"/>`;
}

// ------------------------------------------------------------ étiquettes
const chevauche = (a, b, m = 0) => a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
/** Sous-ligne de longueur L centrée en s sur une polyligne ; null si trop courbe. */
function sousLigne(P, s, L) {
  const cum = [0];
  for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + lg(P[k - 1], P[k]));
  const tot = cum[cum.length - 1];
  if (tot < L) return null;
  const a = Math.max(0, Math.min(tot - L, s - L / 2)), b = a + L;
  const at = (x) => { let k = 1; while (k < P.length - 1 && cum[k] < x) k++; const t = (x - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); return mil(P[k - 1], P[k], Math.max(0, Math.min(1, t))); };
  const out = [at(a)];
  for (let k = 1; k < P.length - 1; k++) if (cum[k] > a && cum[k] < b) out.push(P[k]);
  out.push(at(b));
  // trop courbe : direction qui tourne de plus de 45° entre les deux bouts
  const d0 = [out[1][0] - out[0][0], out[1][1] - out[0][1]], d1 = [out[out.length - 1][0] - out[out.length - 2][0], out[out.length - 1][1] - out[out.length - 2][1]];
  const cos = (d0[0] * d1[0] + d0[1] * d1[1]) / ((Math.hypot(...d0) * Math.hypot(...d1)) || 1);
  if (cos < 0.7) return null;
  // lue de gauche à droite
  if (out[out.length - 1][0] < out[0][0]) out.reverse();
  return out;
}
/** Boîtes approchées d'un texte posé le long d'une ligne. */
function boitesLigne(L, fs) {
  const out = [];
  for (let k = 1; k < L.length; k++) {
    const l = lg(L[k - 1], L[k]);
    for (let s = 0; s < l; s += fs * 0.8) { const p = mil(L[k - 1], L[k], s / l); out.push({ x: p[0] - fs * 0.5, y: p[1] - fs * 0.55, w: fs, h: fs * 1.1 }); }
  }
  return out;
}

/**
 * Étiquettes d'une ville, hiérarchisées et sans collision : quartiers (capitales espacées, comme les zones d'une
 * région), places, eaux (italique), portes, destinations des routes au bord, noms de rues le long de leur tracé (textPath),
 * étiquettes du MJ ; une étiquette ajoutée à la main (sans genre) est toujours dessinée.
 */
function etiquettesVille(m, e, { key, showGm, rues, kf }) {
  const S = m.cell;
  const ids = new Set();
  const poses = [], zones = [];
  // coins de l'habillage et plaque de l'échelle : aucun nom dessous
  const obs = COINS_HABILLAGE.map(([a0, b0, a1, b1]) => ({ x: a0 * m.width, y: b0 * m.height, w: (a1 - a0) * m.width, h: (b1 - b0) * m.height }));
  const fe = Math.max(m.cell * 0.42, m.width * 0.011);
  obs.push({ x: 0, y: m.height - m.cell * 0.9 - fe * 2.6, w: Math.min(m.width * 0.5, fe * 0.55 * 40 + fe * 2.5), h: m.height });
  const libre = (b) => !poses.some((p) => chevauche(b, p, S * 0.15)) && !obs.some((p) => chevauche(b, p)) && b.x >= 0 && b.y >= 0 && b.x + b.w <= m.width && b.y + b.h <= m.height;
  let svg = '', defs = '';
  const items = [];
  for (const l of m.labels || []) {
    if (l.gm && !showGm) continue;
    const ci = cellAt(m, l.x, l.y);
    if (ci >= 0 && m.cells[ci] === UNKNOWN) continue;
    items.push(l);
  }
  const PRIO = { w: 6, q: 5, pl: 4, r: 3, pt: 2, dest: 2 };
  items.sort((a, b) => (PRIO[b.k] || 7) - (PRIO[a.k] || 7));
  let n = 0;
  for (const l of items) {
    const k = l.k || '';
    if (k === 'r') {
      const r = rues.find((x) => x.id === l.r);
      if (!r) { ids.add(l.id); continue; }
      const fs = S * (r.k === 2 ? 0.95 : 0.78) * Math.min(1.25, kf);
      const L = largeurTexte(l.text, fs) * 1.08;
      const tot = r.P.reduce((a, p, i) => (i ? a + lg(r.P[i - 1], p) : 0), 0);
      let pose = null;
      for (const t of [0.5, 0.38, 0.62, 0.27, 0.73, 0.18, 0.82]) {
        const sl = sousLigne(r.P, tot * t, L);
        if (!sl) continue;
        const bx = boitesLigne(sl, fs);
        if (bx.every(libre)) { pose = { sl, bx }; break; }
      }
      ids.add(l.id);
      if (!pose) continue;
      poses.push(...pose.bx);
      const pid = `${key}-vlr${++n}`;
      defs += `<path id="${pid}" d="${dLigne(pose.sl)}"/>`;
      svg += `<text class="vl-et rue${r.k === 2 ? ' grande' : ''}" font-size="${f(fs)}" stroke-width="${f(fs * 0.28)}" dy="${f(fs * 0.34)}"><textPath href="#${pid}" startOffset="50%">${esc(l.text)}</textPath></text>`;
      continue;
    }
    const zone = k === 'q';
    const fs = S * (k === 'q' ? 0.95 + 0.42 * kf : k === 'w' ? 0.9 + 0.35 * kf : k === 'pl' ? 0.72 + 0.2 * kf : k === 'pt' ? 0.6 + 0.12 * kf : k === 'dest' ? 0.68 + 0.14 * kf : 0.55 * (l.size === 3 ? 2.3 : l.size === 1 ? 1 : 1.55));
    const txt = zone ? String(l.text).toUpperCase() : String(l.text);
    const w = largeurTexte(txt, fs, zone ? 1.55 : 1), h = fs * 1.25;
    const cands = k === 'pt' ? [[0, -h * 1.3], [0, h * 1.3], [w * 0.6, 0], [-w * 0.6, 0]] : k ? [[0, 0], [0, -h * 0.9], [0, h * 0.9], [w * 0.35, 0], [-w * 0.35, 0], [0, -h * 1.8], [0, h * 1.8], ...(zone ? [[w * 0.6, 0], [-w * 0.6, 0], [0, -h * 2.7], [0, h * 2.7]] : [])] : [[0, 0]];
    let pose = null;
    for (const [dx, dy] of cands) {
      const x = Math.max(w / 2 + S * 0.3, Math.min(m.width - w / 2 - S * 0.3, l.x + dx)), y = Math.max(h / 2, Math.min(m.height - h / 2, l.y + dy));
      const b = { x: x - w / 2, y: y - h / 2, w, h };
      // deux noms de quartier jamais collés : sinon ils se lisent comme un seul nom sur deux lignes
      if (!k || (libre(b) && !(zone && zones.some((z) => chevauche(b, z, h * 1.6))))) { pose = { x, y, b }; break; }
    }
    ids.add(l.id);
    if (!pose) continue;
    poses.push(pose.b);
    if (zone) zones.push(pose.b);
    const cls = k === 'q' ? 'vl-et quartier' : k === 'w' ? 'vl-et eau' : k === 'pl' ? 'vl-et place' : k === 'pt' ? 'vl-et porte' : k === 'dest' ? 'vl-et dest' : 'vl-et libre';
    svg += `<text class="${cls}${l.gm ? ' gm' : ''}" x="${f(pose.x)}" y="${f(pose.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.3)}"${zone ? ` letter-spacing="${f(fs * 0.16)}"` : ''}>${esc(txt)}</text>`;
  }
  return { svg, defs, ids };
}

export const VILLE_RULES = `
.vl-campagne{fill:var(--ct-t-p)}
.vl-sol{fill:var(--vl-sol);stroke:none}
.vl-sol-l{fill:none;stroke:var(--vl-sol);stroke-linecap:round;stroke-linejoin:round}
.vl-champ{stroke:none}.vl-ble{fill:var(--vl-ble)}.vl-pre{fill:var(--vl-pre)}.vl-vigne{fill:var(--vl-vigne)}.vl-verger{fill:var(--vl-verger)}.vl-potager{fill:var(--vl-potager)}
.vl-sillon{fill:none;stroke:var(--vl-sillon);stroke-opacity:.55;stroke-linecap:round}
.vl-rang{stroke:var(--vl-champ-t);stroke-opacity:.7}
.vl-arbre-v{fill:var(--ct-treebg);stroke:var(--ct-tree);stroke-opacity:.8}
.vl-haie{fill:none;stroke:var(--vl-champ-t);stroke-opacity:.7;stroke-linejoin:round}
.vl-eau{fill:var(--ct-water);stroke:none}
.vl-rive-h{fill:none;stroke:var(--ct-wave);stroke-opacity:.12;stroke-linejoin:round}
.vl-rive{fill:none;stroke:var(--ct-coast);stroke-linejoin:round}
.vl-vague{fill:none;stroke:var(--ct-wave);stroke-opacity:.55;stroke-linecap:round}
.vl-vague.grave{stroke-opacity:.7}
.vl-bois{fill:var(--ct-treebg);stroke:var(--ct-tree);stroke-linejoin:round}
.vl-bois-o{fill:none;stroke:var(--ct-tree);stroke-opacity:.5;stroke-linecap:round}
.vl-rue-b{fill:none;stroke:var(--vl-rue-b);stroke-linecap:round;stroke-linejoin:round}
.vl-rue-b.route{stroke:var(--vl-route-b)}
.vl-rue{fill:none;stroke:var(--vl-rue);stroke-linecap:round;stroke-linejoin:round}
.vl-rue.grande{stroke:var(--vl-rue-g)}.vl-rue.route{stroke:var(--vl-route)}
.vl-place-b{fill:none;stroke:var(--vl-rue-b);stroke-linejoin:round}
.vl-place{fill:var(--vl-place);stroke:none}
.vl-pave{fill:none;stroke:var(--vl-rue-b);stroke-opacity:.35;stroke-linecap:round}
.vl-quai{fill:none;stroke:var(--vl-mur);stroke-linecap:round;stroke-linejoin:round}
.vl-quai-l{fill:none;stroke:var(--vl-mur-t);stroke-opacity:.8;stroke-linecap:round;stroke-linejoin:round}
.vl-jetee{fill:var(--vl-mur);stroke:var(--vl-mur-t);stroke-linejoin:round}
.vl-pont{fill:var(--vl-rue);stroke:var(--vl-mur-t);stroke-linejoin:round}
.vl-pont-o{fill:var(--vl-ombre);fill-opacity:var(--vl-ombre-f)}
.vl-parapet{fill:none;stroke:var(--vl-mur);stroke-linecap:butt}
.vl-ombre{fill:var(--vl-ombre);fill-opacity:var(--vl-ombre-f);stroke:none}
.vl-toit{fill:var(--vl-toit);stroke:none}
.vl-toit.mi{fill:var(--vl-toit);fill-opacity:1}
.vl-toit.o{fill:var(--vl-toit-o)}
.vl-toit.mi:not(.vl-main){fill:var(--vl-toit-o);fill-opacity:.55}
.vl-toit.vl-main{fill:var(--vl-toit);stroke:var(--vl-toit-t)}
.vl-toit.noble{fill:var(--vl-noble)}
.vl-toit.noble.o{fill:var(--vl-ombre);fill-opacity:.22}
.vl-toit.halle{fill:var(--vl-toit);fill-opacity:.55;stroke:var(--vl-toit-t);stroke-dasharray:4 3}
.vl-hach{fill:none;stroke:var(--vl-toit-t);stroke-linecap:round}
.vl-tuile{fill:none;stroke:var(--vl-faite);stroke-opacity:.35}
.vl-faite{fill:none;stroke:var(--vl-faite);stroke-opacity:.75;stroke-linecap:round}
.vl-cerne{fill:none;stroke:var(--vl-toit-t);stroke-linejoin:round}
.vl-lavis-bord{fill:none;stroke:var(--vl-toit-o);stroke-opacity:.55;stroke-linejoin:round}
.vl-cerne.noble{stroke:var(--vl-noble-t)}
.vl-clocher{fill:var(--vl-mur);stroke:var(--vl-noble-t);stroke-linejoin:round}
.vl-donjon{fill:var(--vl-mur);stroke:var(--vl-mur-t);stroke-linejoin:round}
.vl-mur-o{fill:none;stroke:var(--vl-ombre);stroke-opacity:var(--vl-ombre-f);stroke-linejoin:round}
.vl-tour-o{fill:var(--vl-ombre);fill-opacity:var(--vl-ombre-f);stroke:none}
.vl-mur-b{fill:none;stroke:var(--vl-mur-t);stroke-linejoin:round}
.vl-mur{fill:none;stroke:var(--vl-mur);stroke-linejoin:round}
.vl-creneau{fill:none;stroke:var(--vl-mur-t);stroke-opacity:.6}
.vl-pal-b{fill:none;stroke:var(--vl-mur-t);stroke-linejoin:round;stroke-linecap:round}
.vl-pal{fill:none;stroke:var(--vl-mur);stroke-linejoin:round}
.vl-tour{fill:var(--vl-mur);stroke:var(--vl-mur-t)}
.vl-tour-i{fill:none;stroke:var(--vl-mur-t);stroke-opacity:.6}
.vl-porte{fill:var(--vl-rue);stroke:var(--vl-mur-t);stroke-linejoin:round}
.vl-grille{fill:none;stroke:var(--ct-ink);stroke-opacity:.07}
.vl-et{fill:var(--ct-label);stroke:var(--ct-halo);paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font);font-weight:600;text-anchor:middle;dominant-baseline:central}
.vl-et.quartier{font-weight:700;fill-opacity:.78}
.vl-et.eau{fill:var(--ct-wlabel);font-style:italic}
.vl-et.place{font-family:var(--ct-font-title);font-weight:700}
.vl-et.rue{font-weight:500;dominant-baseline:auto}
.vl-et.rue.grande{font-weight:700}
.vl-et.porte{font-style:italic;font-weight:600}
.vl-et.dest{font-style:italic;font-weight:500}
.vl-et.gm{fill:var(--ct-gm);font-style:italic}
`;
