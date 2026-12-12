/* 4.0 (chantier cartes-v4) : le dessin géographique des régions (cartes à terrains), à l'encre de l'apparence. Masses de
   terrain fondues (indicatrice lissée de chaque terrain + bruit → marching squares → Chaikin), côtes soulignées,
   rivières qui descendent jusqu'à la mer, un lac ou le bord (écoulement par inondation de priorité), forêts et marais en
   tampons variés répartis par Poisson (Bridson), étiquettes hiérarchisées sans collision. Les cases restent la règle du
   jeu (grille fine par-dessus). Calculé une fois par carte et par encre.
   4.0 (cartes-montagnes) : le relief n'est plus tamponné case à case. Un champ d'altitude continu (shared/relief.js)
   suit les chaînes (cœur haut, contreforts plus bas vers la plaine) ; le sol est ombré à la lumière nord-ouest de la
   carte, puis les sommets et les croupes sont dessinés de profil, de l'arrière vers l'avant, à la manière de l'encre
   (_carte-relief.js). Les rivières passent entre les sommets ; noms, symboles et villages restent dégagés. */
import { cellAt, cellCenter, neighbors, UNKNOWN, FEAT, featMask } from '../../../shared/mapdata.js';
import { isolignes, chaikin, bruiter, cheminD, poisson, fbm, h01, graine, aire, ecoulement, placerEtiquettes, largeurTexte } from '../../../shared/cartographie.js';
import { champRelief, formesRelief, derriereRelief } from '../../../shared/relief.js';
import { maniereRelief, solRelief, formesSvg, cotesSommets } from './_carte-relief.js';
import { esc } from '../core/util.js';
import { COINS_HABILLAGE } from '../../../shared/mapgen-base.js';

const f = (v) => String(Math.round(v * 10) / 10);
const TER = ['p', 'f', 'h', 'm', 'w', 's'];
/** Altitude relative de chaque terrain (eau au plus bas, montagne au plus haut). */
const ALT = { w: 0, s: 0.18, p: 0.3, f: 0.38, h: 0.62, m: 1 };

/** Champs lissés des terrains sur un réseau de pas `pas` : { nx, ny, pas, S, ch: { code: Float32Array } }
 * (exporté pour les essais du relief). */
export function champsTerrains(m, sd) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.6;
  const pas = S / 3;
  const nx = Math.ceil(m.width / pas) + 1, ny = Math.ceil(m.height / pas) + 1;
  const ch = {}; for (const c of TER) ch[c] = new Float32Array(nx * ny);
  const OFF = [[0, 0], [0.38, 0], [-0.38, 0], [0, 0.38], [0, -0.38], [0.27, 0.27], [-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.62, 0.1], [-0.62, -0.1], [0.1, -0.62], [-0.1, 0.62]];
  const nz = fbm(sd, 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * pas, y = j * pas, k = j * nx + i;
    const wob = (nz(x / (S * 1.1), y / (S * 1.1)) - 0.5) * S * 0.7;
    let tot = 0;
    for (const [dx, dy] of OFF) {
      const c = cellAt(m, x + dx * S + wob, y + dy * S - wob);
      const code = c >= 0 ? m.cells[c] : null;
      if (code && ch[code]) { ch[code][k]++; tot++; }
    }
    if (tot) for (const c of TER) ch[c][k] /= OFF.length;
  }
  return { nx, ny, pas, ch, S };
}
const anneaux = (F, champ, niveau, sd, S) => isolignes(champ, F.nx, F.ny, niveau, { pas: F.pas, bord: 0 })
  .filter((c) => c.ferme && c.pts.length > 4 && Math.abs(aire(c.pts)) > S * S * 0.25)
  .map((c) => chaikin(bruiter(c.pts, S * 0.05, sd, S * 0.5, true), 2, true));
const echant = (F, champ, x, y) => {
  const fx = Math.max(0, Math.min(F.nx - 1.001, x / F.pas)), fy = Math.max(0, Math.min(F.ny - 1.001, y / F.pas));
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * F.nx + i;
  return (champ[k] * (1 - tx) + champ[k + 1] * tx) * (1 - ty) + (champ[k + F.nx] * (1 - tx) + champ[k + F.nx + 1] * tx) * ty;
};

// ------------------------------------------------------------ tampons (vus de profil, à l'encre)
function arbre(st, x, y, r, k) {
  const v = h01(k * 7 + 1);
  if (st === 'points') return { c: `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`, d: '' };
  if (st === 'gravure' || st === 'boule') {
    const t = r * (st === 'boule' ? 0.7 : 0.55);
    const c = `M${f(x - r)} ${f(y - t)}a${f(r)} ${f(r * 0.95)} 0 1 1 ${f(2 * r)} 0a${f(r)} ${f(r * 0.95)} 0 1 1 ${f(-2 * r)} 0z`;
    let d = `M${f(x)} ${f(y - t + r * 0.9)}V${f(y + r * 0.6)}`;
    if (st === 'gravure') for (let q = 0; q < 3; q++) d += `M${f(x + r * (0.15 + q * 0.22))} ${f(y - t - r * 0.55 + q * 0.12)}l${f(r * 0.1)} ${f(r * 0.9)}`;
    return { c, d };
  }
  if (st === 'craie') return { c: '', d: `M${f(x - r)} ${f(y)}q${f(r * 0.2)} ${f(-r * 1.6)} ${f(r)} ${f(-r * 1.4)}q${f(r * 0.9)} ${f(-0.1 * r)} ${f(r)} ${f(r * 1.4)}M${f(x)} ${f(y)}v${f(r * 0.5)}` };
  // lavis : houppier irrégulier
  let c = '';
  for (let a = 0; a < 7; a++) { const t = (a / 7) * Math.PI * 2, q = r * (0.8 + 0.3 * h01(k * 13 + a + v)); c += `${a ? 'L' : 'M'}${f(x + Math.cos(t) * q)} ${f(y - r * 0.5 + Math.sin(t) * q * 0.9)}`; }
  return { c: c + 'Z', d: `M${f(x)} ${f(y + r * 0.35)}v${f(r * 0.4)}` };
}
// ------------------------------------------------------------ rivières
/** Rivières (lignes en unités de carte, flux) : l'eau descend de case en case jusqu'à l'eau ou au bord. */
export function rivieres(m, sd) {
  const n = m.n;
  const alt = new Float64Array(n);
  for (let i = 0; i < n; i++) alt[i] = (ALT[m.cells[i]] ?? 0.3) + h01(sd + i * 31) * 0.05;
  const isBord = (i) => { const c = i % m.cols, r = (i - c) / m.cols; return c === 0 || r === 0 || c === m.cols - 1 || r === m.rows - 1; };
  const out = (i) => m.cells[i] === 'w' || m.cells[i] === UNKNOWN || isBord(i);
  const { vers, flux } = ecoulement(n, alt, (i) => neighbors(m, i), out);
  // pluie : les hauteurs donnent plus d'eau (sources dans les montagnes et les collines)
  const T = Math.max(4, Math.round(Math.sqrt(n) * 0.42));
  const est = (i) => flux[i] >= T && m.cells[i] !== 'w';
  let heads = [];
  // 4.0 (cartes-v4-2) : les rivières naissent dans les montagnes et les collines (sources espacées, les plus hautes
  // d'abord) et descendent jusqu'à l'eau ou au bord ; sans relief, elles naissent où le flux devient une rivière
  const hautes = [];
  for (let i = 0; i < n; i++) if ((m.cells[i] === 'm' || m.cells[i] === 'h') && !isBord(i)) hautes.push(i);
  if (hautes.length) {
    hautes.sort((a, b) => alt[b] - alt[a] || a - b);
    const K = Math.max(2, Math.round(Math.sqrt(n) / 4)), ecart = m.cell * 3.2;
    const pris = [];
    for (const i of hautes) {
      if (pris.length >= K) break;
      const [x, y] = cellCenter(m, i);
      if (pris.some(([, px, py]) => Math.hypot(px - x, py - y) < ecart)) continue;
      // une source qui ne descend pas d'au moins quatre cases avant l'eau ou une autre rivière ne fait qu'un ruisseau
      let l = 0, j = i; while (j >= 0 && l < 5 && m.cells[j] !== 'w') { j = vers[j]; l++; }
      if (l < 4) continue;
      pris.push([i, x, y]);
    }
    heads = pris.map(([i]) => i);
  }
  if (!heads.length) for (let i = 0; i < n; i++) if (est(i)) {
    let amont = false;
    for (const j of neighbors(m, i)) if (vers[j] === i && est(j)) { amont = true; break; }
    if (!amont) heads.push(i);
  }
  const vu = new Uint8Array(n);
  const lignes = [];
  heads.sort((a, b) => alt[b] - alt[a] || flux[a] - flux[b] || a - b);
  for (const h of heads) {
    const pts = []; let i = h, fmax = 0;
    while (i >= 0) {
      pts.push(cellCenter(m, i)); fmax = Math.max(fmax, flux[i]);
      if (vu[i] || m.cells[i] === 'w') break;
      vu[i] = 1;
      const nx = vers[i];
      if (nx < 0) { const [x, y] = cellCenter(m, i); const c = i % m.cols, r = (i - c) / m.cols; pts.push([c === 0 ? 0 : c === m.cols - 1 ? m.width : x, r === 0 ? 0 : r === m.rows - 1 ? m.height : y]); break; }
      i = nx;
    }
    if (pts.length >= 3) lignes.push({ pts, flux: fmax });
  }
  return { lignes, T };
}

// ------------------------------------------------------------ assemblage
const CACHE = new Map();
/** Points des routes d'une carte de terrain (centres des cases routières et de leurs liaisons) : les pics s'en écartent. */
function pointsRoutes(m, S) {
  const out = [];
  if (!m.feat) return out;
  const route = (i) => (featMask(m.feat[i]) & FEAT.road) !== 0;
  for (let i = 0; i < m.n; i++) {
    if (!route(i) || m.cells[i] === UNKNOWN) continue;
    const [x, y] = cellCenter(m, i);
    out.push([x, y]);
    for (const j of neighbors(m, i)) {
      if (j < i || !route(j)) continue;
      const [x2, y2] = cellCenter(m, j);
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x, y2 - y) / (S * 0.15)));
      for (let q = 1; q < n; q++) out.push([x + ((x2 - x) * q) / n, y + ((y2 - y) * q) / n]);
    }
  }
  return out;
}
/** Boîtes des symboles et des villages (les pics ne s'y posent pas). */
function boitesSymboles(m, S, showGm) {
  const out = [], r = S * 0.4;
  for (const s of m.symbols || []) {
    if (!(s.i >= 0 && s.i < m.n) || m.cells[s.i] === UNKNOWN || (s.gm && !showGm)) continue;
    const [x, y] = cellCenter(m, s.i);
    out.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });
  }
  if (m.feat) for (let i = 0; i < m.n; i++) if (m.cells[i] !== UNKNOWN && (featMask(m.feat[i]) & FEAT.village)) { const [x, y] = cellCenter(m, i); out.push({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }); }
  return out;
}
const GEO = new Map();
/** Géométrie d'une région, commune à toutes les encres : { sd, F, masses (chemins du fond), riv, RF, obstacles, formes }. */
function geometrie(m, key, sig, noms, showGm) {
  const hit = GEO.get(key);
  if (hit && hit.sig === sig && hit.cells === m.cells && hit.feat === m.feat && hit.symbols === m.symbols) return hit.g;
  const sd = graine(`${m.gen?.seed || key}|region`);
  const F = champsTerrains(m, sd);
  const S = F.S;
  const masses = [];
  for (const c of ['h', 'f', 's', 'm', 'w']) {
    // 4.0 (cartes-v4-2) : rivage organique (anses et pointes : deux échelles de bruit), jamais un disque
    const r = c === 'w' ? anneaux(F, F.ch[c], 0.45, sd + c.charCodeAt(0), S).map((p) => chaikin(bruiter(bruiter(p, S * 0.16, sd + 61, S * 1.1, true), S * 0.05, sd + 62, S * 0.3, true), 1, true))
      : anneaux(F, F.ch[c], 0.45, sd + c.charCodeAt(0), S);
    if (!r.length) continue;
    const d = r.map((p) => cheminD(p, true)).join('');
    if (c === 'w') {
      // côte : lignes d'eau qui s'éloignent du rivage, puis l'eau, puis le trait de côte
      masses.push(`<path class="c4-cote-h" stroke-width="${f(S * 0.42)}" stroke-opacity=".12" d="${d}"/><path class="c4-cote-h" stroke-width="${f(S * 0.2)}" stroke-opacity=".22" d="${d}"/>`);
      masses.push(`<path class="c4-t c4-t-w" fill-rule="evenodd" d="${d}"/><path class="c4-cote" stroke-width="${f(S * 0.045)}" d="${d}"/>`);
    } else if (c === 'h' || c === 'm') {
      // 4.0 (cartes-montagnes) : collines et montagnes fondues dans la plaine (trois seuils, de plus en plus couvrants),
      // jamais une pièce découpée posée sur la carte
      const bord = anneaux(F, F.ch[c], 0.28, sd + c.charCodeAt(0), S), coeur = anneaux(F, F.ch[c], 0.62, sd + c.charCodeAt(0), S);
      if (bord.length) masses.push(`<path class="c4-t c4-t-${c}" fill-opacity=".35" fill-rule="evenodd" d="${bord.map((p) => cheminD(p, true)).join('')}"/>`);
      masses.push(`<path class="c4-t c4-t-${c}" fill-opacity=".5" fill-rule="evenodd" d="${d}"/>`);
      if (coeur.length) masses.push(`<path class="c4-t c4-t-${c}" fill-opacity=".8" fill-rule="evenodd" d="${coeur.map((p) => cheminD(p, true)).join('')}"/>`);
    } else masses.push(`<path class="c4-t c4-t-${c}" fill-rule="evenodd" d="${d}"/>`);
  }
  // rivières d'abord (lignes lissées) : elles creusent leur vallée et les pics s'en écartent
  // trois largeurs (ruisseau, rivière, fleuve) : un chemin par largeur, quel que soit le nombre de cours d'eau
  const R = rivieres(m, sd);
  const riv = R.lignes.map((l) => {
    // 4.0 (cartes-v4-2) : méandres plus amples (une rivière ne suit jamais une colonne de cases)
    // (points intermédiaires d'abord : un cours d'eau de quelques cases alignées doit pouvoir se courber)
    const dense = l.pts.flatMap((a, k) => (k === l.pts.length - 1 ? [a] : [0, 1, 2].map((j) => [a[0] + ((l.pts[k + 1][0] - a[0]) * j) / 3, a[1] + ((l.pts[k + 1][1] - a[1]) * j) / 3])));
    return { pts: chaikin(bruiter(bruiter(dense, S * 0.5, sd + 11, S * 1.6, false), S * 0.08, sd + 12, S * 0.4, false), 3, false), q: Math.min(2, Math.floor(Math.sqrt(l.flux / R.T) * 0.9)) };
  });
  // 4.0 (cartes-montagnes) : relief dessiné (shared/relief.js) : champ d'altitude continu, puis pics et croupes de profil
  const RF = champRelief(F, sd, { rivieres: riv.map((l) => l.pts) });
  const g = { sd, F, masses, riv, RF, obstacles: noms.concat(boitesSymboles(m, S, showGm)), formes: null };
  GEO.delete(key);
  GEO.set(key, { sig, cells: m.cells, feat: m.feat, symbols: m.symbols, g });
  if (GEO.size > 6) GEO.delete(GEO.keys().next().value);
  return g;
}

/**
 * Couches géographiques d'une région : { fond (sous la grille), dessus (rivières, relief, forêts) }. o.noms : boîtes des
 * noms posés (placementNoms) : aucun pic dessous.
 */
export function regionSvg(m, e, o = {}) {
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const noms = o.noms || [];
  // 4.0 (cartes-montagnes) : les noms posés comptent (le relief s'écarte d'eux)
  const sigNoms = noms.map((b) => `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)}`).join(';');
  const sig = `${e.cle}|${m.kind}|${m.cols}|${m.rows}|${m.cell}|${m.orient}|${m.gen?.seed || ''}|${o.showGm}|${sigNoms}`;
  // 4.0 (cartes-v4-2) : une entrée par carte ET par encre (revenir à une encre déjà dessinée ne recalcule rien)
  const ck = `${key}|${e.cle}`;
  const hit = CACHE.get(ck);
  if (hit && hit.sig === sig && hit.cells === m.cells && hit.feat === m.feat && hit.symbols === m.symbols) return hit.res;
  // 4.0 (cartes-montagnes) : la géométrie (terrains, masses, rivières, altitude, pics) ne dépend pas de l'encre : calculée
  // une fois par carte, partagée par toutes les encres (changer d'encre ne fait que redessiner)
  const G = geometrie(m, key, sig.slice(sig.indexOf('|') + 1), noms, o.showGm !== false);
  const { sd, F, riv, RF, obstacles } = G;
  const S = F.S, W = m.width, H = m.height;
  const fond = [`<rect class="c4-t c4-t-p" x="0" y="0" width="${f(W)}" height="${f(H)}"/>`, ...G.masses];
  const M = maniereRelief(e);
  const monde = m.gen?.type === 'world';
  if (M.formes && !G.formes) G.formes = formesRelief(F, RF, { sd, W, H, obstacles, couloirs: riv.flatMap((l) => l.pts).concat(pointsRoutes(m, S)), echelle: monde ? 0.82 : 1 });
  const formes = M.formes ? G.formes : [];
  fond.push(solRelief(RF, F, e));
  const dessus = [];
  const dans = (c, s) => (x, y) => echant(F, F.ch[c], x, y) >= s;
  const marais = poisson(W, H, S * 0.42, sd + 5, { accept: dans('s', 0.5) });
  let dm = '';
  marais.forEach(([x, y], k) => { const r = S * 0.16; dm += `M${f(x - r)} ${f(y)}h${f(2 * r)}M${f(x - r * 0.5)} ${f(y)}l${f(-r * 0.2)} ${f(-r * 0.8)}M${f(x)} ${f(y)}v${f(-r * (0.9 + 0.3 * h01(k)))}M${f(x + r * 0.5)} ${f(y)}l${f(r * 0.2)} ${f(-r * 0.8)}`; });
  if (dm) dessus.push(`<path class="c4-marais" stroke-width="${f(S * 0.03)}" d="${dm}"/>`);
  const herbe = poisson(W, H, S * 0.95, sd + 6, { accept: dans('p', 0.75) });
  let dh = '';
  herbe.forEach(([x, y]) => { const r = S * 0.08; dh += `M${f(x - r)} ${f(y)}l${f(r * 0.5)} ${f(-r)}M${f(x + r * 0.2)} ${f(y)}l${f(r * 0.5)} ${f(-r * 0.9)}`; });
  if (dh) dessus.push(`<path class="c4-herbe" stroke-width="${f(S * 0.022)}" d="${dh}"/>`);
  const vagues = poisson(W, H, S * 1.1, sd + 7, { accept: dans('w', 0.9) });
  let dv = '';
  vagues.forEach(([x, y]) => { const r = S * 0.14; dv += `M${f(x - r)} ${f(y)}q${f(r * 0.5)} ${f(-r * 0.6)} ${f(r)} 0t${f(r)} 0`; });
  if (dv) dessus.push(`<path class="c4-vague" stroke-width="${f(S * 0.022)}" d="${dv}"/>`);
  // rivières (sous le relief : elles passent entre les pics, jamais par-dessus)
  const parLargeur = new Map();
  for (const l of riv) parLargeur.set(l.q, (parLargeur.get(l.q) || '') + cheminD(l.pts, false));
  for (const [q, d] of [...parLargeur].sort((a, b) => a[0] - b[0])) dessus.push(`<path class="c4-riv" stroke-width="${f(S * [0.05, 0.085, 0.13][q])}" d="${d}"/>`);
  // relief : pics et croupes (topo : cotes des sommets seulement), de l'arrière vers l'avant
  if (M.formes) dessus.push(formesSvg(formes, e, S, key));
  else if (M.sommets) dessus.push(cotesSommets(RF, obstacles));
  // forêts (4.0 cartes-v4-2 : topographique clairsemée) ; un arbre caché par un pic devant lui n'est pas dessiné
  const cache = formes.length ? derriereRelief(formes, S) : null;
  const arb = poisson(W, H, S * (e.arbre === 'points' ? 0.46 : 0.3), sd + 10, { accept: dans('f', 0.5) });
  let tc = '', td = '';
  arb.forEach(([x, y], k) => {
    if (cache && cache(x, y, S * 0.05)) return;
    const g = arbre(e.arbre, x, y, S * (e.arbre === 'points' ? 0.085 : 0.17) * (0.8 + 0.4 * h01(k * 5)), k);
    tc += g.c; td += g.d;
  });
  if (tc || td) dessus.push(`<path class="c4-arbre${e.arbre === 'craie' ? ' craie' : ''}" stroke-width="${f(S * 0.03)}" d="${tc}"/><path class="c4-arbre-d" stroke-width="${f(S * (e.arbre === 'points' ? 0.07 : 0.03))}" d="${td}"/>`);
  const res = { fond: fond.join(''), dessus: dessus.join(''), formes };
  CACHE.delete(ck);
  CACHE.set(ck, { sig, cells: m.cells, feat: m.feat, symbols: m.symbols, res });
  if (CACHE.size > 16) CACHE.delete(CACHE.keys().next().value);
  return res;
}

/**
 * Place des noms d'une région, hiérarchisés et sans collision (voir etiquettesRegion) : { placed, items, src, garde,
 * boites } ; boites : les boîtes des noms gardés (le relief s'en écarte, 4.0 cartes-montagnes).
 */
export function placementNoms(m, { showGm = true, villages = [] } = {}) {
  const S = m.kind === 'square' ? m.cell : m.cell * 1.6;
  const items = [], src = [];
  for (const l of m.labels || []) {
    if (l.gm && !showGm) continue;
    const ci = cellAt(m, l.x, l.y);
    if (ci >= 0 && m.cells[ci] === UNKNOWN) continue;
    const k = l.k || 'x';
    // 4.0 (cartes-v4-2) : continent d'une carte du monde (k = 'c') : le plus grand nom, en capitales espacées
    const zone = ('fmsw'.includes(k) && k !== 'x') || k === 'c';
    const fs = S * (k === 'c' ? 0.8 : zone ? 0.5 : k === 'v' ? 0.42 : 0.4 * (l.size === 3 ? 1.5 : l.size === 1 ? 0.8 : 1));
    // capitales espacées des zones : plus larges que le texte courant (4.0 cartes-v4-2 : 1,6, sinon coupées au bord)
    const w = largeurTexte(l.text, fs, zone ? 1.6 : 1), h = fs * 1.2;
    const ax = Math.max(w / 2 + S * 0.2, Math.min(m.width - w / 2 - S * 0.2, l.x));
    items.push({ id: l.id, x: zone ? ax : l.x, y: l.y, w, h, prio: k === 'c' ? 5 : zone ? 2 : k === 'v' ? 3 : 4, libre: k === 'x', pos: zone ? [[0, 0], [0, -h], [0, h]] : k === 'v' ? [[0, -S * 0.62], [w / 2 + S * 0.35, 0], [-w / 2 - S * 0.35, 0], [0, S * 0.62]] : [[0, 0]] });
    src.push({ l, fs, zone, k });
  }
  const obs = villages.map(([x, y]) => ({ x: x - S * 0.3, y: y - S * 0.3, w: S * 0.6, h: S * 0.6 }));
  // la plaque de l'échelle (en bas à gauche, voir echelleSvg) : aucun nom dessous
  const fe = Math.max(m.cell * 0.42, m.width * 0.011), he = Math.max(m.cell * 0.22, m.width * 0.006);
  const ye = m.height - m.cell * 0.9 - he - fe * 1.9;
  // 4.0 (cartes-v4-2) : coins de l'habillage (cartouche, rose, légende) : aucun nom dessous non plus
  for (const [a0, b0, a1, b1] of COINS_HABILLAGE) obs.push({ x: a0 * m.width, y: b0 * m.height, w: (a1 - a0) * m.width, h: (b1 - b0) * m.height });
  obs.push({ x: 0, y: ye, w: Math.min(m.width * 0.5, fe * 0.55 * 40 + fe * 2.5), h: m.height - ye });
  const placed = placerEtiquettes(items, obs, { x: 0, y: 0, w: m.width, h: m.height });
  const poses = [];
  const ordre = placed.map((p, k) => k).sort((a, b) => items[b].prio - items[a].prio || a - b);
  const garde = new Set();
  for (const k of ordre) {
    const p = placed[k];
    if (p.cache) continue;
    p.x = Math.max(p.w / 2 + S * 0.2, Math.min(m.width - p.w / 2 - S * 0.2, p.x));
    p.y = Math.max(p.h / 2 + S * 0.1, Math.min(m.height - p.h / 2 - S * 0.1, p.y));
    const b = { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h };
    if (!items[k].libre && [...poses, obs[obs.length - 1]].some((q) => b.x < q.x + q.w && b.x + b.w > q.x && b.y < q.y + q.h && b.y + b.h > q.y)) continue;
    poses.push(b); garde.add(k);
  }
  return { placed, src, garde, boites: poses };
}

/**
 * Étiquettes d'une région, hiérarchisées et sans collision : villages (texte droit), zones (capitales espacées,
 * plus grandes), eaux (italique, couleur de l'eau) ; une étiquette du MJ n'est jamais cachée. o.place : placement déjà
 * calculé (placementNoms) pour les mêmes noms ; o.garder(l) : ne dessiner que ces noms (les noms révélés passent
 * par-dessus le brouillard, voir mapSvg). Graisse 600 et halo de 0,24 corps (premium-finitions : 700 et 0,3 pesaient).
 */
export function etiquettesRegion(m, e, { showGm = true, villages = [], place = null, garder = null } = {}) {
  const { placed, src, garde } = place || placementNoms(m, { showGm, villages });
  let out = '';
  placed.forEach((p, k) => {
    if (!garde.has(k) || (garder && !garder(src[k].l))) return;
    const { l, fs, zone, k: kind } = src[k];
    const cls = kind === 'w' ? 'c4-et eau' : kind === 'c' ? 'c4-et zone royaume' : zone ? 'c4-et zone' : 'c4-et';
    out += `<text class="${cls}${l.gm ? ' gm' : ''}" x="${f(p.x)}" y="${f(p.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.24)}"${zone ? ` letter-spacing="${f(fs * (kind === 'c' ? 0.32 : 0.18))}"` : ''}>${esc(zone && kind !== 'w' ? String(l.text).toUpperCase() : l.text)}</text>`;
  });
  return out;
}

export const REGION_RULES = `
.c4-t{stroke:none}
.c4-t-p{fill:var(--ct-t-p)}.c4-t-f{fill:var(--ct-t-f)}.c4-t-h{fill:var(--ct-t-h)}.c4-t-m{fill:var(--ct-t-m)}.c4-t-w{fill:var(--ct-t-w)}.c4-t-s{fill:var(--ct-t-s)}
.c4-cote{fill:none;stroke:var(--ct-coast);stroke-linejoin:round}
.c4-cote-h{fill:none;stroke:var(--ct-coast);stroke-linejoin:round}
.c4-niv{fill:none;stroke:var(--ct-mountsh);stroke-opacity:.55;stroke-linejoin:round}
.c4-niv.m{stroke-opacity:.8}
.c4-imhof{pointer-events:none;image-rendering:auto}
.c4-marais{fill:none;stroke:var(--ct-g-s);stroke-linecap:round}
.c4-herbe{fill:none;stroke:var(--ct-g-p);stroke-opacity:.6;stroke-linecap:round}
.c4-vague{fill:none;stroke:var(--ct-wave);stroke-opacity:.7;stroke-linecap:round}
.c4-riv{fill:none;stroke:var(--ct-river);stroke-linecap:round;stroke-linejoin:round}
.c4-rel-f,.c4-rel-fc,.c4-rel-n,.c4-rel-o,.c4-rel-oc{stroke:none}
.c4-rel-t,.c4-rel-t2,.c4-rel-h,.c4-rel-a,.c4-rel-r,.c4-rel-hs{fill:none;stroke-linecap:round;stroke-linejoin:round}
.c4-rel-hs{stroke:var(--ct-mount);stroke-opacity:.75}
.c4-rel-roc{fill:none;stroke:var(--ct-mount);stroke-opacity:.5;stroke-linecap:round}
.c4-rel-roc.c{stroke-opacity:.3}
.c4-cote-s{fill:var(--ct-mount);fill-opacity:.85;stroke:none}
.c4-arbre{fill:var(--ct-treebg);stroke:var(--ct-tree);stroke-linejoin:round}
.c4-arbre.craie{fill:none;stroke-dasharray:5 1.5}
.c4-arbre-d{fill:none;stroke:var(--ct-tree);stroke-linecap:round}
.c4-hexg{fill:none;stroke:var(--ct-ink);stroke-opacity:.16}
.c4-et{fill:var(--ct-label);stroke:var(--ct-halo);paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font-title);font-weight:600;text-anchor:middle;dominant-baseline:central}
.c4-et.zone{fill-opacity:.82;font-family:var(--ct-font);font-weight:600}
.c4-et.royaume{fill-opacity:.62;font-family:var(--ct-font-title,var(--ct-font));font-weight:600}
.c4-et.eau{fill:var(--ct-wlabel);font-family:var(--ct-font);font-style:italic;font-weight:600}
.c4-et.gm{fill:var(--ct-gm);font-style:italic}
.c4-roads{fill:none;stroke-linecap:round;stroke-linejoin:round}
.c4-road-ink{stroke:var(--ct-road)}
.c4-road-in{stroke:var(--ct-paper)}
.c4-house{fill:var(--ct-symbg);stroke:var(--ct-village);stroke-linejoin:round}
`;
