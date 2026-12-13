/* 4.0 (chantier lieux-batiments) : dessin d'un bâtiment généré (taverne, boutique, maison, temple ; cave et étages)
   dans l'encre de la carte. Remplace, pour ces cartes seulement, les couches de cases et le plan simple : rue et cour
   (pavés, herbe, terre battue), sols par pièce (planches, dalles, carreaux, paille…), murs épais et ombre portée selon
   l'encre (trait net, gravé, fusain, craie, crayon creux hachuré, plume), portes et fenêtres dessinées, mobilier à sa
   taille (matière, ombre, rotation), lueur chaude des foyers, noms des pièces dans la police de titre de l'encre.
   Couleurs : uniquement les variables --ct-* de l'encre (mélanges color-mix) ; tailles : en fraction de case.
   Cache par carte ET par encre. Donnée : shared/lieux.js (génération), shared/plan.js (format du plan). */
import { MOBILIER, itemBox, effectiveEdges } from '../../../shared/plan.js';
import { UNKNOWN } from '../../../shared/mapdata.js';
import { h01, graine } from '../../../shared/cartographie.js';
import { esc } from '../core/util.js';
import { meuble } from './_carte-meubles.js';
import { rocheAutour, mursStyle } from './_carte-dessin.js';
import { chateauCouches, CHATEAU_RULES } from './_carte-chateau.js'; // 4.0 (lieux-chateau) : couches du château

const f = (v) => String(Math.round(v * 10) / 10);

/** Carte dessinée comme un bâtiment : plan d'un bâtiment généré (le joueur reçoit plan.etage.bat, pas data.gen). */
export const estBatiment = (m) => !!m && m.kind === 'square' && !m.image && !!m.plan && (!!m.plan.etage?.bat || m.gen?.type === 'building');

/** Règles des classes du dessin (ajoutées à SVG_RULES : écran, écran de table, export). */
export const BAT_RULES = `
.bt-papier{fill:var(--ct-paper)}
.bt-sol{fill:var(--ct-floor)}
.bt-bois{fill:color-mix(in oklch,var(--ct-grain) 34%,var(--ct-floor))}
.bt-pierre{fill:color-mix(in oklch,var(--ct-rock) 45%,color-mix(in oklch,var(--ct-grain) 14%,var(--ct-floor)))}
.bt-paves{fill:color-mix(in oklch,var(--ct-grain) 26%,var(--ct-rock))}
.bt-terre{fill:color-mix(in oklch,var(--ct-grain) 30%,var(--ct-paper))}
.bt-herbe{fill:color-mix(in oklch,var(--ct-t-p) 70%,var(--ct-paper))}
.bt-sable{fill:color-mix(in oklch,var(--ct-t-s) 40%,var(--ct-paper))}
.bt-paille{fill:color-mix(in oklch,var(--ct-gold) 22%,color-mix(in oklch,var(--ct-t-h) 40%,var(--ct-floor)))}
.bt-carreau{fill:color-mix(in oklch,var(--ct-ink) 12%,var(--ct-floor))}
.bt-marbre{fill:color-mix(in oklch,var(--ct-paper) 65%,var(--ct-floor))}
.bt-tapis{fill:color-mix(in oklch,var(--ct-accent) 20%,color-mix(in oklch,var(--ct-grain) 25%,var(--ct-floor)))}
.bt-eau{fill:var(--ct-water)}
.bt-tx{fill:none;stroke:var(--ct-ink);stroke-linecap:round;stroke-linejoin:round}
.bt-txg{fill:none;stroke:var(--ct-g-p);stroke-linecap:round}
.bt-txd{fill:var(--ct-ink)}
.bt-veine{fill:none;stroke:var(--ct-grain);stroke-linecap:round}
.bt-vague{fill:none;stroke:var(--ct-wave);stroke-linecap:round}
.bt-lavis{fill:var(--ct-wash);stroke:none}
.bt-lavis-bord{fill:none;stroke:var(--ct-wash);stroke-linejoin:round;stroke-linecap:round}
.bt-ombre{fill:var(--ct-ink)}
.bt-hach{fill:none;stroke:var(--ct-ink);stroke-linecap:round}
.bt-grille{fill:none;stroke:var(--ct-grid)}
.bt-gpt{fill:var(--ct-grid)}
.bt-mur{fill:none;stroke:var(--ct-ink);stroke-linecap:butt}
.bt-mur-in{fill:none;stroke:var(--ct-paper)}
.bt-mur-or{fill:none;stroke:var(--ct-gold);stroke-linecap:butt}
.bt-seuil{fill:color-mix(in oklch,var(--ct-rock) 50%,var(--ct-floor));stroke:var(--ct-ink);stroke-linejoin:round}
.bt-porte{fill:color-mix(in oklch,var(--ct-grain) 48%,var(--ct-floor));stroke:var(--ct-ink);stroke-linejoin:round}
.bt-porte.lk{stroke:var(--ct-lock)}
.bt-cle{fill:var(--ct-lock)}
.bt-arc{fill:none;stroke:var(--ct-ink);stroke-linecap:round}
.bt-sec{fill:none;stroke:var(--ct-secret)}
.bt-sect{fill:var(--ct-secret);stroke:var(--ct-symbg);paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font-title);font-weight:800;text-anchor:middle;dominant-baseline:central}
.bt-vitre{fill:color-mix(in oklch,var(--ct-water) 70%,var(--ct-paper));stroke:var(--ct-ink);stroke-linejoin:round}
.bt-m{stroke:var(--ct-ink);stroke-linejoin:round;stroke-linecap:round}
.bt-m.bois{fill:color-mix(in oklch,var(--ct-grain) 52%,var(--ct-floor))}
.bt-m.pierre{fill:color-mix(in oklch,var(--ct-rock) 40%,color-mix(in oklch,var(--ct-ink) 14%,var(--ct-floor)))}
.bt-m.metal{fill:color-mix(in oklch,var(--ct-ink) 46%,var(--ct-floor))}
.bt-m.tissu{fill:color-mix(in oklch,var(--ct-accent) 24%,color-mix(in oklch,var(--ct-grain) 25%,var(--ct-floor)))}
.bt-m.vert{fill:color-mix(in oklch,var(--ct-tree) 45%,var(--ct-floor))}
.bt-m.paille{fill:color-mix(in oklch,var(--ct-gold) 30%,var(--ct-floor))}
.bt-m.plat{fill:none}
.bt-m.gm{stroke:var(--ct-gm);stroke-dasharray:5 3}
.bt-md{fill:none;stroke:var(--ct-ink);stroke-linejoin:round;stroke-linecap:round}
.bt-drap{fill:color-mix(in oklch,var(--ct-accent) 28%,color-mix(in oklch,var(--ct-grain) 20%,var(--ct-floor)));stroke:var(--ct-ink);stroke-linejoin:round}
.bt-linge{fill:var(--ct-paper);stroke:var(--ct-ink);stroke-linejoin:round}
.bt-livres{fill:none;stroke-linecap:butt}
.bt-livres.a{stroke:var(--ct-accent)}
.bt-livres.b{stroke:var(--ct-gold)}
.bt-livres.c{stroke:color-mix(in oklch,var(--ct-ink) 60%,var(--ct-floor))}
.bt-pot{stroke:var(--ct-ink)}
.bt-pot.a{fill:color-mix(in oklch,var(--ct-accent) 55%,var(--ct-floor))}
.bt-pot.b{fill:color-mix(in oklch,var(--ct-gold) 60%,var(--ct-floor))}
.bt-pot.c{fill:color-mix(in oklch,var(--ct-ink) 30%,var(--ct-floor))}
.bt-braise{fill:var(--ct-gold)}
.bt-feu{fill:color-mix(in oklch,var(--ct-gold) 70%,var(--ct-paper));stroke:var(--ct-gold);stroke-linejoin:round}
.bt-lueur0{stop-color:var(--ct-gold)}
.bt-lueur1{stop-color:var(--ct-gold);stop-opacity:0}
.bt-portee{fill:none;stroke:var(--ct-gold);stroke-linecap:round}
.bt-nom{fill:var(--ct-label,var(--ct-ink));stroke:var(--ct-halo,var(--ct-paper));paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font-title);text-anchor:middle;dominant-baseline:central}
.bt-nom.gm{fill:var(--ct-gm);font-style:italic}
` + CHATEAU_RULES;

/** Réglages du dessin propres à l'encre (dérivés de son dessin : aucune couleur ici). */
function reglages(e) {
  const D = e.dessin || {};
  const mur = D.mur || 'net';
  const id = e.id || 'topo';
  return {
    id, mur,
    // teinte des matières (planches, dalles…) : relevé blanc (topo), gravure presque blanche, frotté, lavis, vélin
    teinte: id === 'topo' ? 0.5 : id === 'taille-douce' ? 0.1 : D.sol === 'lavis' ? 0.55 : D.sol === 'velin' ? 0.85 : 1,
    // force du trait des textures (joints, planches, pavés)
    trait: id === 'taille-douce' ? 0.6 : id === 'topo' ? 0.32 : id === 'carnet' ? 0.42 : 0.38,
    ombre: e.trait?.ombre ? 'douce' : mur === 'grave' || mur === 'crayon' || mur === 'plume' ? 'hachee' : 'estompe',
    creux: mur === 'crayon',
    double: mur === 'grave',
    dore: mur === 'plume',
    grille: D.grille || 'lignes',
    lavis: D.sol === 'lavis',
    nuit: e.mode === 'nuit',
    // lueur des foyers : pas sur le relevé (portée en tireté) ni sur la gravure (noir et blanc)
    lueur: id !== 'topo' && id !== 'taille-douce',
    gravure: id === 'taille-douce',
    // noms des pièces : capitales espacées (relevé), italique (gravure, plume), écriture (craie, carnet)
    nom: id === 'topo' ? 'caps' : id === 'taille-douce' || id === 'codex' ? 'italique' : 'simple',
  };
}

// ------------------------------------------------------------ lecture du plan
const INTERIEUR = 'pkcmya';
/** Cases intérieures (pièces), dehors praticable, vide ; régions de même sol entre murs (orientation des planches). */
function analyser(m, pl, eff) {
  const N = m.cols * m.rows, cols = m.cols;
  const n = Number(pl.etage?.n) || 0;
  const dedans = new Uint8Array(N);
  const vu = (i) => m.cells[i] !== UNKNOWN;
  if (m.rooms?.length) for (const r of m.rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (x >= 0 && y >= 0 && x < cols && y < m.rows) dedans[y * cols + x] = 1;
  for (let i = 0; i < N; i++) {
    if (m.cells[i] === '#') { dedans[i] = 0; continue; }
    if (INTERIEUR.includes(pl.sol[i])) dedans[i] = 1;
    else if (n !== 0 && m.cells[i] !== '#') dedans[i] = 1;
  }
  const libre = (i) => m.cells[i] !== '#' && vu(i);
  // arête opaque entre deux cases voisines (mur, fenêtre, porte : les régions de sol s'arrêtent aux murs)
  const coupe = (a, b) => {
    const ca = a % cols, ra = (a - ca) / cols, cb = b % cols, rb = (b - cb) / cols;
    const ch = ra === rb ? eff.ev[ra * (cols + 1) + Math.max(ca, cb)] : eff.eh[Math.max(ra, rb) * cols + ca];
    return ch && ch !== '_';
  };
  const region = new Int32Array(N).fill(-1);
  const regions = [];
  for (let i = 0; i < N; i++) {
    if (region[i] >= 0 || !libre(i)) continue;
    const s = pl.sol[i] || '_';
    const k = regions.length;
    const R = { k, sol: s, dedans: dedans[i], cases: [], x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    regions.push(R);
    region[i] = k;
    const q = [i];
    while (q.length) {
      const a = q.pop();
      const c = a % cols, r = (a - c) / cols;
      R.cases.push(a);
      R.x0 = Math.min(R.x0, c); R.x1 = Math.max(R.x1, c); R.y0 = Math.min(R.y0, r); R.y1 = Math.max(R.y1, r);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (c2 < 0 || r2 < 0 || c2 >= cols || r2 >= m.rows) continue;
        const b = r2 * cols + c2;
        if (region[b] >= 0 || !libre(b) || (pl.sol[b] || '_') !== s || dedans[b] !== dedans[a] || coupe(a, b)) continue;
        region[b] = k; q.push(b);
      }
    }
    R.horiz = R.x1 - R.x0 >= R.y1 - R.y0;
  }
  return { n, dedans, libre, region, regions, vu };
}

/** Bandes de cases (un rectangle par suite de cases d'une ligne) : chemin d'un ensemble. */
function casesD(m, ok) {
  const S = m.cell;
  let d = '';
  for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols;) {
    if (!ok(r * m.cols + c)) { c++; continue; }
    let e = c; while (e < m.cols && ok(r * m.cols + e)) e++;
    d += `M${f(m.ox + c * S)} ${f(m.oy + r * S)}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`;
    c = e;
  }
  return d;
}

/** Contour d'un ensemble de cases (arêtes entre une case de l'ensemble et une autre), en segments. */
function bordD(m, ok) {
  const S = m.cell, cols = m.cols, rows = m.rows;
  const at = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && ok(r * cols + c);
  let d = '';
  for (let r = 0; r <= rows; r++) for (let c = 0; c < cols;) {
    if (at(c, r) === at(c, r - 1)) { c++; continue; }
    let e = c; while (e < cols && at(e, r) !== at(e, r - 1)) e++;
    d += `M${f(m.ox + c * S)} ${f(m.oy + r * S)}H${f(m.ox + e * S)}`;
    c = e;
  }
  for (let c = 0; c <= cols; c++) for (let r = 0; r < rows;) {
    if (at(c, r) === at(c - 1, r)) { r++; continue; }
    let e = r; while (e < rows && at(c, e) !== at(c - 1, e)) e++;
    d += `M${f(m.ox + c * S)} ${f(m.oy + r * S)}V${f(m.oy + e * S)}`;
    r = e;
  }
  return d;
}

// ------------------------------------------------------------ sols
const MATIERE = { p: 'bois', k: 'pierre', v: 'paves', t: 'terre', a: 'tapis', e: 'eau', h: 'herbe', s: 'sable', m: 'marbre', c: 'carreau', y: 'paille' };
/** Textures d'une région de sol (au trait de l'encre). Renvoie { tx (traits), pts (points), g (herbe), v (veines) }. */
function texture(m, R, sd, out) {
  const S = m.cell, ox = m.ox, oy = m.oy, cols = m.cols;
  const dans = new Set(R.cases);
  const at = (c, r) => dans.has(r * cols + c);
  const hk = (a, b) => h01(sd * 31 + a * 7919 + b * 104729);
  const run = (fixe, a0, a1, horiz, pas, lg, k0) => {
    // lignes parallèles (pas) le long de [a0, a1[ (en cases) et joints décalés tous les lg (en cases)
    for (let y = 0; y < S - 0.01; y += pas) {
      const ligne = fixe * S + y;
      if (y > 0) out.tx += horiz ? `M${f(ox + a0 * S)} ${f(oy + ligne)}H${f(ox + a1 * S)}` : `M${f(ox + ligne)} ${f(oy + a0 * S)}V${f(oy + a1 * S)}`;
      let x = a0 * S + hk(k0 + y, fixe) * lg * S;
      while (x < a1 * S - S * 0.2) {
        if (x > a0 * S + S * 0.15) out.tx += horiz ? `M${f(ox + x)} ${f(oy + ligne)}v${f(pas)}` : `M${f(ox + ligne)} ${f(oy + x)}h${f(pas)}`;
        x += lg * S * (0.75 + 0.5 * hk(x, y + fixe * 3));
      }
    }
  };
  // suites de cases de la région, par ligne (horizontales) ou par colonne
  const suites = (horiz, fn) => {
    if (horiz) for (let r = R.y0; r <= R.y1; r++) for (let c = R.x0; c <= R.x1;) { if (!at(c, r)) { c++; continue; } let e = c; while (e <= R.x1 && at(e, r)) e++; fn(r, c, e); c = e; }
    else for (let c = R.x0; c <= R.x1; c++) for (let r = R.y0; r <= R.y1;) { if (!at(c, r)) { r++; continue; } let e = r; while (e <= R.y1 && at(c, e)) e++; fn(c, r, e); r = e; }
  };
  const s = R.sol;
  if (s === 'p') suites(R.horiz, (fixe, a0, a1) => run(fixe, a0, a1, R.horiz, S / 3, 2.4, R.k * 13));
  else if (s === 'k') suites(true, (fixe, a0, a1) => run(fixe, a0, a1, true, S / 2, 0.85, R.k * 17 + 5));
  else if (s === 'c') {
    // carreaux en damier (un demi-côté de case), joints fins
    suites(true, (r, a0, a1) => {
      for (let c = a0; c < a1; c++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if ((c * 2 + i + r * 2 + j) % 2) out.pl += `M${f(ox + c * S + (i * S) / 2)} ${f(oy + r * S + (j * S) / 2)}h${f(S / 2)}v${f(S / 2)}h${f(-S / 2)}z`;
      out.tx += `M${f(ox + a0 * S)} ${f(oy + r * S + S / 2)}H${f(ox + a1 * S)}`;
      for (let c = a0; c < a1; c++) out.tx += `M${f(ox + c * S + S / 2)} ${f(oy + r * S)}v${f(S)}`;
    });
  } else if (s === 'm') {
    // dalles de marbre d'une case, veines
    suites(true, (r, a0, a1) => {
      out.tx += `M${f(ox + a0 * S)} ${f(oy + r * S)}H${f(ox + a1 * S)}`;
      for (let c = a0; c < a1; c++) {
        out.tx += `M${f(ox + c * S)} ${f(oy + r * S)}v${f(S)}`;
        if (hk(c, r) < 0.45) { const x = ox + c * S, y = oy + r * S; out.v += `M${f(x + S * 0.15)} ${f(y + S * (0.2 + 0.5 * hk(r, c)))}q${f(S * 0.3)} ${f(-S * 0.15)} ${f(S * 0.45)} ${f(S * 0.1)}t${f(S * 0.25)} ${f(S * 0.2)}`; }
      }
    });
  } else if (s === 'v') {
    // pavés arrondis en quinconce (trois rangs par case)
    for (const i of R.cases) {
      const c = i % cols, r = (i - c) / cols, x0 = ox + c * S, y0 = oy + r * S;
      for (let j = 0; j < 3; j++) {
        const dec = (r * 3 + j) % 2 ? S / 6 : 0;
        for (let k = -1; k < 3; k++) {
          const w = S / 3 - S * 0.05, h = S / 3 - S * 0.06;
          let x = x0 + dec + k * (S / 3) + S * 0.025, y = y0 + j * (S / 3) + S * 0.03;
          const xa = Math.max(x, x0 + S * 0.02), xb = Math.min(x + w, x0 + S - S * 0.02);
          if (xb - xa < S * 0.08) continue;
          x = xa;
          const ww = xb - xa, rr = Math.min(ww, h) * 0.3, jx = (hk(c * 9 + k, r * 9 + j) - 0.5) * S * 0.03;
          y += jx;
          out.pv += `M${f(x + rr)} ${f(y)}h${f(ww - 2 * rr)}q${f(rr)} 0 ${f(rr)} ${f(rr)}v${f(h - 2 * rr)}q0 ${f(rr)} ${f(-rr)} ${f(rr)}h${f(-(ww - 2 * rr))}q${f(-rr)} 0 ${f(-rr)} ${f(-rr)}v${f(-(h - 2 * rr))}q0 ${f(-rr)} ${f(rr)} ${f(-rr)}z`;
        }
      }
    }
  } else if (s === 'h') {
    // touffes d'herbe clairsemées
    for (const i of R.cases) {
      const c = i % cols, r = (i - c) / cols;
      for (let k = 0; k < 2; k++) {
        if (hk(i, k) < 0.35) continue;
        const x = ox + (c + 0.15 + 0.7 * hk(k, i)) * S, y = oy + (r + 0.25 + 0.6 * hk(i + 3, k)) * S, h = S * 0.16;
        out.g += `M${f(x - h * 0.5)} ${f(y)}l${f(-h * 0.25)} ${f(-h)}M${f(x)} ${f(y)}v${f(-h * 1.2)}M${f(x + h * 0.5)} ${f(y)}l${f(h * 0.25)} ${f(-h)}`;
      }
    }
  } else if (s === 't' || s === 's') {
    // terre battue ou sable : grains et quelques cailloux
    for (const i of R.cases) {
      const c = i % cols, r = (i - c) / cols;
      const n = s === 's' ? 7 : 5;
      for (let k = 0; k < n; k++) {
        const x = ox + (c + hk(i, k * 3 + 1)) * S, y = oy + (r + hk(i, k * 3 + 2)) * S, rr = S * (0.015 + 0.02 * hk(k, i));
        out.pts += `M${f(x - rr)} ${f(y)}a${f(rr)} ${f(rr)} 0 1 0 ${f(2 * rr)} 0a${f(rr)} ${f(rr)} 0 1 0 ${f(-2 * rr)} 0`;
      }
      if (s === 't' && hk(i, 99) < 0.25) { const x = ox + (c + 0.3 + 0.4 * hk(i, 7)) * S, y = oy + (r + 0.3 + 0.4 * hk(i, 8)) * S, rr = S * 0.06; out.tx += `M${f(x - rr)} ${f(y)}q${f(rr)} ${f(-rr * 1.3)} ${f(rr * 2)} 0q${f(-rr)} ${f(rr)} ${f(-rr * 2)} 0z`; }
    }
  } else if (s === 'y') {
    // paille : brins courts en tous sens
    for (const i of R.cases) {
      const c = i % cols, r = (i - c) / cols;
      for (let k = 0; k < 7; k++) {
        const x = ox + (c + 0.1 + 0.8 * hk(i, k * 5)) * S, y = oy + (r + 0.1 + 0.8 * hk(i, k * 5 + 1)) * S, a = hk(k, i) * Math.PI, l = S * 0.18;
        out.tx += `M${f(x - Math.cos(a) * l)} ${f(y - Math.sin(a) * l)}L${f(x + Math.cos(a) * l)} ${f(y + Math.sin(a) * l)}`;
      }
    }
  } else if (s === 'e') {
    for (const i of R.cases) { if (hk(i, 5) < 0.5) continue; const c = i % cols, r = (i - c) / cols, x = ox + (c + 0.2) * S, y = oy + (r + 0.5) * S; out.w += `M${f(x)} ${f(y)}q${f(S * 0.15)} ${f(-S * 0.12)} ${f(S * 0.3)} 0t${f(S * 0.3)} 0`; }
  } else if (s === '_' && R.dedans) suites(R.horiz, (fixe, a0, a1) => run(fixe, a0, a1, R.horiz, S / 2, 1, R.k * 7));
}

// ------------------------------------------------------------ murs, portes, fenêtres
const OUVERT = 'dol';
/**
 * Murs par suites d'arêtes (un trait par suite, épaisseur selon la classe : façade ou cloison) et ouvertures.
 * Renvoie { ext, int (chemins), extIn, intIn (traits intérieurs des murs creux), portes, fenetres, secretes }.
 */
function murs(m, A, eh, ev, showGm, T, X = null) {
  const S = m.cell, cols = m.cols, rows = m.rows, ox = m.ox, oy = m.oy;
  const cel = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c);
  const din = (i) => (i < 0 ? 0 : A.dedans[i]);
  const estMur = (ch) => ch === 'w' || ch === 's';
  // classe d'une arête : 2 façade (dedans d'un côté seulement), 1 cloison
  const classeH = (k) => { const c = k % cols, r = (k - c) / cols; return din(cel(c, r - 1)) !== din(cel(c, r)) ? 2 : 1; };
  const classeV = (k) => { const W = cols + 1, c = k % W, r = (k - c) / W; return din(cel(c - 1, r)) !== din(cel(c, r)) ? 2 : 1; };
  // château : les arêtes de la maçonnerie et des parapets se dessinent avec elles (classe 0 : pas de trait ici)
  const clH = X ? (k) => X.classe('h', k, classeH(k)) : classeH, clV = X ? (k) => X.classe('v', k, classeV(k)) : classeV;
  const ep = (cl) => (cl === 2 ? T.ext : T.int);
  // épaisseur des murs perpendiculaires à un sommet (cx, cy) : prolongement d'une suite pour fermer l'angle
  const perpH = (cx, cy) => { let t = 0; for (const r of [cy - 1, cy]) { if (r < 0 || r >= rows || cx < 0 || cx > cols) continue; const k = r * (cols + 1) + cx; if (estMur(ev[k]) && clV(k)) t = Math.max(t, ep(clV(k))); } return t; };
  const perpV = (cx, cy) => { let t = 0; for (const c of [cx - 1, cx]) { if (c < 0 || c >= cols || cy < 0 || cy > rows) continue; const k = cy * cols + c; if (estMur(eh[k]) && clH(k)) t = Math.max(t, ep(clH(k))); } return t; };
  const out = { ext: '', int: '', extIn: '', intIn: '', portes: [], fenetres: [], secretes: [] };
  const ajoute = (cl, d, dIn) => { if (cl === 2) { out.ext += d; out.extIn += dIn; } else { out.int += d; out.intIn += dIn; } };
  // horizontales
  for (let r = 0; r <= rows; r++) for (let c = 0; c < cols;) {
    const k = r * cols + c;
    if (!estMur(eh[k]) || !clH(k)) { c++; continue; }
    const cl = clH(k);
    let e = c; while (e + 1 < cols && estMur(eh[r * cols + e + 1]) && clH(r * cols + e + 1) === cl) e++;
    const t = ep(cl), lw = T.lw;
    const avant = c > 0 && clH(r * cols + c - 1) ? eh[r * cols + c - 1] : '_', apres = e + 1 < cols && clH(r * cols + e + 1) ? eh[r * cols + e + 1] : '_';
    const pa = perpH(c, r), pb = perpH(e + 1, r);
    const xa = OUVERT.includes(avant) || avant === 'n' ? 0 : pa ? pa / 2 : estMur(avant) ? 0 : t / 2;
    const xb = OUVERT.includes(apres) || apres === 'n' ? 0 : pb ? pb / 2 : estMur(apres) ? 0 : t / 2;
    const y = oy + r * S, x0 = ox + c * S, x1 = ox + (e + 1) * S;
    ajoute(cl, `M${f(x0 - xa)} ${f(y)}H${f(x1 + xb)}`, `M${f(x0 - Math.max(0, xa - lw))} ${f(y)}H${f(x1 + Math.max(0, xb - lw))}`);
    c = e + 1;
  }
  // verticales
  for (let c = 0; c <= cols; c++) for (let r = 0; r < rows;) {
    const k = r * (cols + 1) + c;
    if (!estMur(ev[k]) || !clV(k)) { r++; continue; }
    const cl = clV(k);
    let e = r; while (e + 1 < rows && estMur(ev[(e + 1) * (cols + 1) + c]) && clV((e + 1) * (cols + 1) + c) === cl) e++;
    const t = ep(cl), lw = T.lw;
    const avant = r > 0 && clV((r - 1) * (cols + 1) + c) ? ev[(r - 1) * (cols + 1) + c] : '_', apres = e + 1 < rows && clV((e + 1) * (cols + 1) + c) ? ev[(e + 1) * (cols + 1) + c] : '_';
    const pa = perpV(c, r), pb = perpV(c, e + 1);
    const ya = OUVERT.includes(avant) || avant === 'n' ? 0 : pa ? pa / 2 : estMur(avant) ? 0 : t / 2;
    const yb = OUVERT.includes(apres) || apres === 'n' ? 0 : pb ? pb / 2 : estMur(apres) ? 0 : t / 2;
    const x = ox + c * S, y0 = oy + r * S, y1 = oy + (e + 1) * S;
    ajoute(cl, `M${f(x)} ${f(y0 - ya)}V${f(y1 + yb)}`, `M${f(x)} ${f(y0 - Math.max(0, ya - lw))}V${f(y1 + Math.max(0, yb - lw))}`);
    r = e + 1;
  }
  // ouvertures : portes (fermée, ouverte, verrouillée), fenêtres, portes secrètes (MJ)
  for (const [o, str] of [['h', eh], ['v', ev]]) for (let k = 0; k < str.length; k++) {
    const ch = str[k];
    if (!OUVERT.includes(ch) && ch !== 'n' && !(ch === 's' && showGm)) continue;
    let x0, y0, ux, uy, cl, nx, ny;
    if (o === 'h') { const c = k % cols, r = (k - c) / cols; x0 = ox + c * S; y0 = oy + r * S; ux = 1; uy = 0; cl = classeH(k); nx = 0; ny = din(cel(c, r)) >= din(cel(c, r - 1)) ? 1 : -1; } else { const W = cols + 1, c = k % W, r = (k - c) / W; x0 = ox + c * S; y0 = oy + r * S; ux = 0; uy = 1; cl = classeV(k); nx = din(cel(c, r)) >= din(cel(c - 1, r)) ? 1 : -1; ny = 0; }
    const it = { o, k, ch, x0, y0, ux, uy, nx, ny, t: ep(cl), cl };
    if (ch === 'n') out.fenetres.push(it); else if (ch === 's') out.secretes.push(it); else out.portes.push(it);
  }
  return out;
}
/** Rectangle le long d'une arête (départ a le long de u, longueur L, épaisseur e centrée sur l'arête, décalage d côté n). */
function bande(it, a, L, e, d = 0) {
  const { x0, y0, ux, uy } = it, nx = -uy, ny = ux;
  const x = x0 + ux * a + nx * (d - e / 2), y = y0 + uy * a + ny * (d - e / 2);
  return `M${f(x)} ${f(y)}l${f(ux * L)} ${f(uy * L)}l${f(nx * e)} ${f(ny * e)}l${f(-ux * L)} ${f(-uy * L)}z`;
}

// ------------------------------------------------------------ mobilier
const MAT = {
  bois: ['table', 'table-ronde', 'chaise', 'tabouret', 'banc', 'comptoir', 'bureau', 'tonneau', 'caisse', 'coffre', 'etagere', 'bibliotheque', 'armoire', 'lit', 'lits-superposes', 'pupitre', 'cercueil', 'trone', 'orgue', 'etal', 'piano', 'trappe', 'echelle', 'escalier', 'miroir', 'ratelier', 'baliste', 'treuil', 'pont-levis'],
  pierre: ['cheminee', 'four', 'forge', 'autel', 'statue', 'colonne', 'puits', 'fontaine', 'sarcophage', 'pierre-tombale'],
  metal: ['enclume', 'chaudron', 'brasero', 'chandelier', 'cage', 'baignoire', 'herse', 'chaines'],
  tissu: ['fauteuil', 'tapis', 'sac', 'banniere', 'mannequin', 'cercle-rituel'],
  vert: ['arbre', 'plante'],
  paille: ['botte-de-foin', 'feu-de-camp', 'cible'],
};
const MAT_DE = Object.fromEntries(Object.entries(MAT).flatMap(([k, l]) => l.map((t) => [t, k])));
const FLAMME = (x, y, h) => `M${f(x)} ${f(y - h)}c${f(h * 0.35)} ${f(h * 0.45)} ${f(h * 0.5)} ${f(h * 0.6)} ${f(h * 0.4)} ${f(h * 0.95)}a${f(h * 0.42)} ${f(h * 0.42)} 0 0 1 ${f(-h * 0.8)} 0c${f(-h * 0.1)} ${f(-h * 0.35)} ${f(h * 0.1)} ${f(-h * 0.55)} ${f(h * 0.4)} ${f(-h * 0.95)}z`;
/** Dessins propres au bâtiment pour quelques meubles (plus fins que le pictogramme commun), sinon celui de _carte-meubles. */
function dessinMeuble(t, W, H, S) {
  const p = S * 0.1, x = -W / 2 + p, y = -H / 2 + p, w = W - 2 * p, h = H - 2 * p, r = Math.min(w, h) / 2;
  const rr = (x0, y0, ww, hh, q) => { q = Math.min(q, ww / 2, hh / 2); return `M${f(x0 + q)} ${f(y0)}h${f(ww - 2 * q)}q${f(q)} 0 ${f(q)} ${f(q)}v${f(hh - 2 * q)}q0 ${f(q)} ${f(-q)} ${f(q)}h${f(-(ww - 2 * q))}q${f(-q)} 0 ${f(-q)} ${f(-q)}v${f(-(hh - 2 * q))}q0 ${f(-q)} ${f(q)} ${f(-q)}z`; };
  const ci = (cx, cy, q) => `M${f(cx - q)} ${f(cy)}a${f(q)} ${f(q)} 0 1 0 ${f(2 * q)} 0a${f(q)} ${f(q)} 0 1 0 ${f(-2 * q)} 0z`;
  const ln = (a, b, c, d) => `M${f(a)} ${f(b)}L${f(c)} ${f(d)}`;
  switch (t) {
    case 'chaise': return { c: rr(x + w * 0.16, y + h * 0.3, w * 0.68, h * 0.62, S * 0.08) + rr(x + w * 0.1, y + h * 0.04, w * 0.8, h * 0.2, S * 0.06), d: '', plat: false };
    case 'tabouret': return { c: ci(0, 0, r * 0.58), d: ci(0, 0, r * 0.32), plat: false };
    case 'table': {
      const long = w >= h;
      let d = '';
      for (const k of [1 / 3, 2 / 3]) d += long ? ln(x + w * 0.03, y + h * k, x + w * 0.97, y + h * k) : ln(x + w * k, y + h * 0.03, x + w * k, y + h * 0.97);
      return { c: rr(x, y, w, h, S * 0.06), d, plat: false };
    }
    case 'table-ronde': return { c: ci(0, 0, r), d: ci(0, 0, r * 0.84) + ln(-r * 0.84, 0, r * 0.84, 0), plat: false };
    case 'banc': return { c: rr(x, -h * 0.2, w, h * 0.4, S * 0.05), d: ln(x + w * 0.04, 0, x + w * 0.96, 0), plat: false };
    case 'banniere': {
      // enseigne pendue à une potence, vue de dessus (planche peinte au bout du bras)
      return { c: rr(-w * 0.36, -h * 0.02, w * 0.72, h * 0.42, S * 0.05), d: ln(0, -H / 2, 0, -h * 0.02) + ci(0, h * 0.19, Math.min(w, h) * 0.1), plat: false };
    }
    case 'arbre': case 'plante': {
      // houppier en lobes (déborde de sa case, comme un arbre vu d'avion) ; buisson plus petit
      const R0 = t === 'arbre' ? S * 0.78 : S * 0.4, n = t === 'arbre' ? 11 : 7;
      let c = '';
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2, q = R0 * (k % 2 ? 0.86 : 1);
        if (!k) c += `M${f(Math.cos(a) * q * 0.9)} ${f(Math.sin(a) * q * 0.9)}`;
        else { const am = ((k - 0.5) / n) * Math.PI * 2; c += `Q${f(Math.cos(am) * q * 1.12)} ${f(Math.sin(am) * q * 1.12)} ${f(Math.cos(a) * q * 0.9)} ${f(Math.sin(a) * q * 0.9)}`; }
      }
      const d = t === 'arbre' ? `M${f(-R0 * 0.35)} ${f(-R0 * 0.2)}q${f(R0 * 0.2)} ${f(-R0 * 0.2)} ${f(R0 * 0.4)} ${f(-R0 * 0.1)}M${f(R0 * 0.05)} ${f(R0 * 0.3)}q${f(R0 * 0.2)} ${f(-R0 * 0.15)} ${f(R0 * 0.35)} 0` + ci(0, 0, R0 * 0.08) : ci(0, 0, R0 * 0.18);
      return { c: c + 'Z', d, plat: false };
    }
    default: return meuble(t, W, H, S);
  }
}
/** Détails en plus d'un meuble (dans son repère local, avant rotation) : draps, livres, braises… */
function extras(t, W, H, S, sd) {
  const p = S * 0.1, x = -W / 2 + p, y = -H / 2 + p, w = W - 2 * p, h = H - 2 * p;
  if (t === 'lit') return `<path class="bt-linge" stroke-width="${f(S * 0.025)}" d="M${f(x + w * 0.12)} ${f(y + h * 0.04)}h${f(w * 0.76)}v${f(h * 0.16)}h${f(-w * 0.76)}z"/><path class="bt-drap" stroke-width="${f(S * 0.03)}" d="M${f(x)} ${f(y + h * 0.36)}H${f(x + w)}V${f(y + h)}H${f(x)}z"/><path class="bt-md" stroke-width="${f(S * 0.02)}" d="M${f(x)} ${f(y + h * 0.36)}L${f(x + w * 0.5)} ${f(y + h * 0.46)}L${f(x + w)} ${f(y + h * 0.36)}"/>`;
  if (t === 'lits-superposes') return `<path class="bt-drap" stroke-width="${f(S * 0.03)}" d="M${f(x)} ${f(y + h * 0.3)}H${f(x + w * 0.85)}V${f(y + h)}H${f(x)}z"/>`;
  if (t === 'etagere') {
    // étagère de marchandises : pots, fioles et boîtes (la bibliothèque garde ses dos de livres)
    const n = Math.max(3, Math.round(w / (S * 0.22)));
    const r = Math.min(h * 0.32, (w / n) * 0.38);
    let out = '';
    for (let k = 0; k < n; k++) {
      const cx = x + (w * (k + 0.5)) / n, cy = y + h * 0.5;
      const c = ['a', 'b', 'c'][Math.floor(h01(sd + k * 7) * 3) % 3];
      out += h01(sd + k * 5) < 0.3 ? `<rect class="bt-pot ${c}" x="${f(cx - r)}" y="${f(cy - r * 0.85)}" width="${f(2 * r)}" height="${f(1.7 * r)}"/>` : `<circle class="bt-pot ${c}" cx="${f(cx)}" cy="${f(cy)}" r="${f(r * (0.75 + 0.25 * h01(sd + k * 11)))}"/>`;
    }
    return `<g stroke-width="${f(S * 0.014)}">${out}</g>`;
  }
  if (t === 'bibliotheque') {
    const n = Math.max(4, Math.round(w / (S * 0.12)));
    const cl = ['a', 'b', 'c'];
    return cl.map((c, j) => {
      let d = '';
      for (let k = 0; k < n; k++) if ((k + j + Math.floor(h01(sd + k) * 3)) % 3 === 0) d += `M${f(x + (w * (k + 0.5)) / n)} ${f(y + h * 0.2)}V${f(y + h * (0.5 + 0.25 * h01(sd + k * 3)))}`;
      return d ? `<path class="bt-livres ${c}" stroke-width="${f((w / n) * 0.7)}" d="${d}"/>` : '';
    }).join('');
  }
  if (t === 'cheminee') return `<path class="bt-braise" d="M${f(x + w * 0.24)} ${f(y + h * 0.66)}h${f(w * 0.52)}v${f(-h * 0.3)}h${f(-w * 0.52)}z" fill-opacity=".55"/><path class="bt-feu" stroke-width="${f(S * 0.02)}" d="${FLAMME(-w * 0.12, y + h * 0.6, h * 0.28)}${FLAMME(w * 0.1, y + h * 0.62, h * 0.22)}"/>`;
  if (t === 'four' || t === 'forge') return `<circle class="bt-braise" cx="0" cy="${f(t === 'forge' ? y + h * 0.42 : 0)}" r="${f(Math.min(w, h) * 0.16)}" fill-opacity=".8"/>`;
  if (t === 'brasero' || t === 'feu-de-camp') return `<path class="bt-feu" stroke-width="${f(S * 0.02)}" d="${FLAMME(0, Math.min(w, h) * 0.12, Math.min(w, h) * 0.34)}"/>`;
  if (t === 'chandelier') { const r = Math.min(w, h) / 2; return `<path class="bt-feu" stroke-width="${f(S * 0.012)}" d="${FLAMME(0, -r * 0.22, r * 0.2)}${FLAMME(-r * 0.2, r * 0.12, r * 0.2)}${FLAMME(r * 0.2, r * 0.12, r * 0.2)}"/>`; }
  if (t === 'autel') return `<path class="bt-drap" stroke-width="${f(S * 0.025)}" d="M${f(-w * 0.14)} ${f(y + h * 0.1)}h${f(w * 0.28)}v${f(h * 0.8)}h${f(-w * 0.28)}z"/>`;
  // château : terre du carré potager, pousses vertes ; plancher du pont-levis
  if (t === 'potager') return `<path class="bt-terre" d="M${f(x)} ${f(y + h * 0.08)}h${f(w)}v${f(h * 0.84)}h${f(-w)}z"/>`;
  if (t === 'pont-levis') return `<path class="bt-bois" d="M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z"/>`;
  if (t === 'baignoire') return `<path class="bt-eau" d="M${f(x + w * 0.2)} ${f(y + h * 0.15)}h${f(w * 0.6)}v${f(h * 0.7)}h${f(-w * 0.6)}z" fill-opacity=".8"/>`;
  return '';
}

// ------------------------------------------------------------ dessin complet
// abréviations d'une pièce numérotée trop étroite, comme sur un plan de jeu (autres mots : deux lettres et un point)
const ABREGE = { chambre: 'Ch.', bedroom: 'Rm.', cachot: 'Cach.' };
// 4.0 (finitions-3) : chasse des noms de pièces mesurée dans Chrome sur la serif de chaque apparence (shared/encres.js),
// au style du nom (topo : capitales espacées de 0,08 em, graisse 600 ; taille-douce et codex : italique 600 ; sinon 700),
// par classe de caractères : e étroites (i l j . ’ espace), s demi-étroites (t f r), m autres minuscules, c capitales,
// n chiffres, l larges (m w Œ). Écart au rendu réel ≤ 11 % sur tous les noms du générateur (FR, EN) : MARGE_CHASSE le couvre.
const CHASSE_NOM = {
  topo: { e: 0.384, s: 0.529, m: 0.659, c: 0.783, n: 0.622, l: 1.059 },
  'taille-douce': { e: 0.281, s: 0.373, m: 0.546, c: 0.711, n: 0.567, l: 0.952 },
  enseigne: { e: 0.263, s: 0.385, m: 0.528, c: 0.703, n: 0.566, l: 0.928 },
  carnet: { e: 0.243, s: 0.361, m: 0.482, c: 0.604, n: 0.451, l: 0.828 },
  codex: { e: 0.224, s: 0.352, m: 0.521, c: 0.657, n: 0.58, l: 0.886 },
};
const MARGE_CHASSE = 1.12;
const ETROITES = "iljı'’.,:;!| ", DEMI_ETROITES = 'tfr', LARGES = 'mwMWŒœÆæ';
/** Largeur d'un nom de pièce écrit dans l'encre `encre`, en em de sa police (estimation prudente : jamais plus étroite). */
export function chasseNom(encre, texte) {
  const C = CHASSE_NOM[encre] || CHASSE_NOM.topo;
  let w = 0;
  for (const ch of String(texte)) {
    w += ETROITES.includes(ch) ? C.e : DEMI_ETROITES.includes(ch) ? C.s : LARGES.includes(ch) ? C.l : ch >= '0' && ch <= '9' ? C.n : ch !== ch.toLocaleLowerCase() ? C.c : C.m;
  }
  return w * MARGE_CHASSE;
}
const CACHE = new Map();
/**
 * Dessin d'un bâtiment généré. m : modèle décodé (plan en clair) ; e : encre ; o : { key, view, showGm, doors, lang }.
 * Renvoie { defs, dessous, sols, dessus, brume (murs et portes à redessiner sur le brouillard des joueurs), ids (étiquettes
 * déjà dessinées : noms des pièces) }.
 */
export function batimentSvg(m, e, o = {}) {
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const pl = m.plan;
  const showGm = o.showGm !== false && o.view !== 'player';
  const sig = `${e.cle}|${m.cols}|${m.rows}|${m.cell}|${pl.eh}|${pl.ev}|${pl.sol}|${JSON.stringify(pl.items)}|${JSON.stringify(pl.lights)}|${JSON.stringify(pl.etage)}|${JSON.stringify(m.labels || [])}|${JSON.stringify(m.rooms || [])}|${showGm}|${JSON.stringify(o.doors || null)}`;
  const ck = `${key}|${e.cle}`;
  const hit = CACHE.get(ck);
  if (hit && hit.sig === sig && hit.cells === m.cells) return hit.res;
  const res = dessiner(m, e, { ...o, key, showGm });
  CACHE.delete(ck);
  CACHE.set(ck, { sig, cells: m.cells, res });
  if (CACHE.size > 24) CACHE.delete(CACHE.keys().next().value);
  return res;
}

function dessiner(m, e, o) {
  const { key, showGm } = o;
  const S = m.cell, pl = m.plan;
  const G = reglages(e);
  const sd = graine(`${pl.etage?.b || key}|${pl.etage?.n || 0}|${m.cols}x${m.rows}`);
  const eff = effectiveEdges(pl, o.doors || null, !showGm);
  const A = analyser(m, pl, eff);
  const T = { ext: S * 0.3, int: S * 0.15, lw: S * (G.creux ? 0.035 : 0.03) };
  const defs = [], dessous = [], sols = [], dessus = [];
  const id = (n) => `${key}-bt-${n}`;
  // château (hors sous-sol) : maçonnerie, créneaux, vue plongeante et toits des étages, meurtrières, herse
  const X = pl.etage?.bat === 'chateau' && A.n >= 0 ? chateauCouches(m, pl, A, eff, G, { S, id, casesD, bordD, hach: id('hach') }) : null;
  if (X?.defs) defs.push(X.defs);
  // motifs : hachures d'ombre (gravure, crayon, plume), quadrillage en points ou en croix
  const hp = S * 0.16;
  defs.push(`<pattern id="${id('hach')}" width="${f(hp)}" height="${f(hp)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="bt-hach" stroke-width="${f(S * 0.03)}" d="M0 0V${f(hp)}"/></pattern>`);
  defs.push(`<pattern id="${id('hachm')}" width="${f(S * 0.09)}" height="${f(S * 0.09)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="bt-papier" width="${f(S * 0.09)}" height="${f(S * 0.09)}"/><path class="bt-hach" stroke-width="${f(S * 0.026)}" d="M0 0V${f(S * 0.09)}"/></pattern>`);
  if (G.grille === 'points' || G.grille === 'croix') {
    const h = S / 2, rp = S * 0.04, cx = S * 0.08;
    defs.push(`<pattern id="${id('g')}" x="${f(m.ox - h)}" y="${f(m.oy - h)}" width="${f(S)}" height="${f(S)}" patternUnits="userSpaceOnUse">${G.grille === 'points' ? `<path class="bt-gpt" d="M${f(h - rp)} ${f(h)}a${f(rp)} ${f(rp)} 0 1 0 ${f(2 * rp)} 0a${f(rp)} ${f(rp)} 0 1 0 ${f(-2 * rp)} 0"/>` : `<path class="bt-grille" stroke-width="${f(S * 0.03)}" d="M${f(h - cx)} ${f(h)}h${f(2 * cx)}M${f(h)} ${f(h - cx)}v${f(2 * cx)}"/>`}</pattern>`);
  }
  const libreD = casesD(m, (i) => A.libre(i));
  const dedansD = casesD(m, (i) => A.dedans[i] && A.vu(i));
  // 1. dehors : vide (étage), roche hachée (cave), rue et cour (rez-de-chaussée)
  if (A.n < 0) dessous.push(rocheAutour(m, e, (x, y) => { const c = Math.floor((x - m.ox) / S), r = Math.floor((y - m.oy) / S); return c >= 0 && r >= 0 && c < m.cols && r < m.rows && m.cells[r * m.cols + c] !== '#'; }, sd));
  if (X?.dessous) dessous.push(X.dessous);
  // ombre portée du bâtiment (rez-de-chaussée et étages) : douce, estompée ou hachurée selon l'encre
  if (A.n >= 0 && dedansD) {
    const dx = S * 0.16, dy = S * 0.22;
    if (G.ombre === 'hachee') dessous.push(`<path fill="url(#${id('hach')})" transform="translate(${f(dx)} ${f(dy)})" d="${dedansD}"/>`);
    else dessous.push(`<path class="bt-ombre" fill-opacity="${G.nuit ? '.4' : G.ombre === 'douce' ? '.16' : '.22'}" transform="translate(${f(dx)} ${f(dy)})" d="${dedansD}"/>`);
  }
  // 2. sols par région (matière teintée, puis texture au trait)
  const tx = { tx: '', pts: '', g: '', v: '', pv: '', pl: '', w: '' };
  const parMat = {};
  for (const R of A.regions) {
    const mat = R.sol === '_' ? (R.dedans ? 'sol' : '') : MATIERE[R.sol] || 'sol';
    const d = casesD(m, (i) => A.region[i] === R.k);
    if (mat) (parMat[mat] ||= []).push(d);
    texture(m, R, sd + R.k, tx);
  }
  // fond clair sous toutes les pièces (la teinte de la matière se pose dessus, plus ou moins couvrante)
  if (dedansD) sols.push(`<path class="bt-sol" d="${dedansD}"/>`);
  for (const [mat, list] of Object.entries(parMat)) {
    if (mat === 'sol') continue;
    const dehors = mat === 'paves' || mat === 'herbe' || mat === 'terre' || mat === 'sable';
    const op = mat === 'eau' ? 1 : dehors ? Math.min(1, G.teinte + 0.2) : G.teinte;
    if (op > 0.02) sols.push(`<path class="bt-${mat}"${op < 1 ? ` fill-opacity="${f(op * 100) / 100}"` : ''} d="${list.join('')}"/>`);
  }
  if (tx.pl) sols.push(`<path class="bt-carreau" fill-opacity="${f(Math.min(1, G.teinte + 0.3) * 100) / 100}" d="${tx.pl}"/>`);
  if (tx.pv) sols.push(`<path class="bt-paves" fill-opacity="${f(Math.min(1, G.teinte + 0.25) * 100) / 100}" stroke="var(--ct-ink)" stroke-opacity="${f(G.trait * 100) / 100}" stroke-width="${f(S * 0.025)}" d="${tx.pv}"/>`);
  if (tx.tx) sols.push(`<path class="bt-tx" stroke-opacity="${f(G.trait * 100) / 100}" stroke-width="${f(S * 0.022)}" d="${tx.tx}"/>`);
  if (tx.v) sols.push(`<path class="bt-veine" stroke-opacity=".7" stroke-width="${f(S * 0.02)}" d="${tx.v}"/>`);
  if (tx.pts) sols.push(`<path class="bt-txd" fill-opacity="${f(G.trait * 60) / 100}" d="${tx.pts}"/>`);
  if (tx.g) sols.push(`<path class="bt-txg" stroke-opacity=".8" stroke-width="${f(S * 0.025)}" d="${tx.g}"/>`);
  if (tx.w) sols.push(`<path class="bt-vague" stroke-width="${f(S * 0.03)}" d="${tx.w}"/>`);
  // lavis d'aquarelle par pièce (carnet) : voile léger, bord humide plus soutenu
  if (G.lavis && dedansD) {
    sols.push(`<path class="bt-lavis" fill-opacity=".2" d="${dedansD}"/>`);
    for (const R of A.regions) if (R.dedans) { const b = bordD(m, (i) => A.region[i] === R.k); if (b) sols.push(`<path class="bt-lavis-bord" stroke-opacity=".45" stroke-width="${f(S * 0.08)}" d="${b}"/>`); }
  }
  if (X?.ombre) sols.push(X.ombre);
  // 3. quadrillage sur ce qui se parcourt
  if (libreD) {
    if (G.grille === 'points' || G.grille === 'croix') sols.push(`<path fill="url(#${id('g')})" d="${libreD}"/>`);
    else if (G.grille !== 'papier') {
      defs.push(`<clipPath id="${id('clip')}"><path d="${libreD}"/></clipPath>`);
      let d = '';
      for (let c = 1; c < m.cols; c++) d += `M${f(m.ox + c * S)} ${f(m.oy)}V${f(m.oy + m.rows * S)}`;
      for (let r = 1; r < m.rows; r++) d += `M${f(m.ox)} ${f(m.oy + r * S)}H${f(m.ox + m.cols * S)}`;
      sols.push(`<path class="bt-grille" clip-path="url(#${id('clip')})" stroke-opacity="${G.gravure ? '.75' : '1'}" stroke-width="${f(S * 0.03)}" d="${d}"/>`);
    }
  }
  if (X?.macon) sols.push(X.macon);
  // 4. mobilier : à plat d'abord (tapis, escaliers, trappes), ombres, puis le reste ; lueurs des foyers
  const items = (pl.items || []).filter((it) => MOBILIER[it.t] && (showGm || !it.gm) && boxVue(m, A, it)).sort((a, b) => (MOBILIER[a.t].forme === 'flat' ? 0 : 1) - (MOBILIER[b.t].forme === 'flat' ? 0 : 1));
  const ombres = [], meubles = [], lueurs = [];
  const roomOf = (c, r) => (m.rooms || []).findIndex((q) => c >= q.x && c < q.x + q.w && r >= q.y && r < q.y + q.h);
  items.forEach((it, n) => {
    const d = MOBILIER[it.t];
    const b = itemBox(it);
    const W = (Number.isInteger(it.w) ? it.w : d.w) * S, H = (Number.isInteger(it.h) ? it.h : d.h) * S;
    const cx = m.ox + (b.c + b.w / 2) * S, cy = m.oy + (b.r + b.h / 2) * S;
    const g = dessinMeuble(it.t, W, H, S);
    const tr = `translate(${f(cx)} ${f(cy)})${it.rot ? ` rotate(${it.rot})` : ''}`;
    const mat = MAT_DE[it.t] || 'bois';
    if (!g.plat && it.t !== 'banniere') ombres.push(`<path transform="translate(${f(cx + S * 0.05)} ${f(cy + S * 0.07)})${it.rot ? ` rotate(${it.rot})` : ''}" d="${g.c}"/>`);
    const plat = g.plat && it.t !== 'tapis' && it.t !== 'escalier' && it.t !== 'trappe';
    const m2 = plat ? 'plat' : it.t === 'tapis' ? 'tissu' : mat;
    const cls = `bt-m ${m2}${it.gm ? ' gm' : ''}`;
    // gravure : meubles en blanc, étoffes hachurées
    const sur = G.gravure && !plat ? (m2 === 'tissu' ? ` style="fill:url(#${id('hach')})"` : ' style="fill:var(--ct-paper)"') : '';
    let ex = extras(it.t, W, H, S, sd + n);
    if (G.gravure) ex = ex.replace(/class="bt-drap"/g, `class="bt-drap" style="fill:url(#${id('hach')})"`);
    meubles.push(`<g data-key="bti-${esc(it.id)}" transform="${tr}"><path class="${cls}"${sur} stroke-width="${f(S * 0.045)}" d="${g.c}"/>${ex}<path class="bt-md" stroke-width="${f(S * 0.024)}" d="${g.d}"/></g>`);
    if (d.lum && !it.off) lueurs.push({ x: cx, y: cy, r: S * (0.9 + d.lum[0] / 10), k: roomOf(b.c, b.r) });
  });
  for (const l of pl.lights || []) {
    const c = Math.floor((l.x - m.ox) / S), r = Math.floor((l.y - m.oy) / S);
    if (c < 0 || r < 0 || c >= m.cols || r >= m.rows || !A.vu(r * m.cols + c)) continue;
    lueurs.push({ x: l.x, y: l.y, r: S * (0.8 + (l.bright || 0) / 12), k: roomOf(c, r), lampe: true });
  }
  // lampes suspendues et lanternes (lumières du plan) : petite flamme dans un cercle
  const lampes = lueurs.filter((L) => L.lampe).map((L) => { const r = S * 0.13; return `M${f(L.x - r)} ${f(L.y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`; }).join('');
  const flammes = lueurs.filter((L) => L.lampe).map((L) => FLAMME(L.x, L.y + S * 0.05, S * 0.14)).join('');
  if (ombres.length) dessus.push(`<g class="bt-ombre" fill-opacity="${G.nuit ? '.38' : '.2'}">${ombres.join('')}</g>`);
  dessus.push(...meubles);
  const visibles = lueurs.filter((L) => L.k >= 0 || G.nuit);
  if (G.lueur && visibles.length) {
    defs.push(`<radialGradient id="${id('lueur')}"><stop class="bt-lueur0" offset="0" stop-opacity="${G.nuit ? '.55' : '.32'}"/><stop class="bt-lueur0" offset=".45" stop-opacity="${G.nuit ? '.22' : '.12'}"/><stop class="bt-lueur1" offset="1"/></radialGradient>`);
    const clips = new Set();
    for (const L of visibles) if (L.k >= 0 && !clips.has(L.k)) { clips.add(L.k); const q = m.rooms[L.k]; defs.push(`<clipPath id="${id('p' + L.k)}"><rect x="${f(m.ox + q.x * S)}" y="${f(m.oy + q.y * S)}" width="${f(q.w * S)}" height="${f(q.h * S)}"/></clipPath>`); }
    dessus.push(visibles.map((L) => `<circle fill="url(#${id('lueur')})"${L.k >= 0 ? ` clip-path="url(#${id('p' + L.k)})"` : ''} cx="${f(L.x)}" cy="${f(L.y)}" r="${f(L.r)}"/>`).join(''));
  }
  if (lampes) dessus.push(`<path class="bt-linge" stroke-width="${f(S * 0.025)}" d="${lampes}"/><path class="bt-feu" stroke-width="${f(S * 0.012)}" d="${flammes}"/>`);
  if (lueurs.length) {
    // relevé (topo) : portée de la lumière en tireté fin
    if (G.id === 'topo') dessus.push(`<path class="bt-portee" stroke-opacity=".5" stroke-width="${f(S * 0.02)}" stroke-dasharray="${f(S * 0.1)} ${f(S * 0.08)}" d="${lueurs.filter((L) => !L.lampe).map((L) => `M${f(L.x - L.r * 0.8)} ${f(L.y)}a${f(L.r * 0.8)} ${f(L.r * 0.8)} 0 1 0 ${f(L.r * 1.6)} 0a${f(L.r * 0.8)} ${f(L.r * 0.8)} 0 1 0 ${f(-L.r * 1.6)} 0`).join('')}"/>`);
  }
  // 5. murs (façades épaisses, cloisons), selon l'encre ; ombre des murs (trait net)
  const M = murs(m, A, eff.eh, eff.ev, showGm, T, X);
  // château : meurtrières (fenêtres dans la maçonnerie) et portes sous une herse, dessinées à part
  const fentes = X ? M.fenetres.filter(X.fente) : [], portesHerse = X ? M.portes.filter(X.herse) : [];
  if (X) { M.fenetres = M.fenetres.filter((w) => !fentes.includes(w)); M.portes = M.portes.filter((p) => !portesHerse.includes(p)); }
  const tous = M.ext + M.int;
  let debutMurs = dessus.length;
  if (tous) {
    if (G.ombre === 'douce') {
      if (M.ext) dessus.push(`<path class="bt-mur" stroke-opacity=".22" transform="translate(${f(S * 0.06)} ${f(S * 0.08)})" stroke-width="${f(T.ext)}" d="${M.ext}"/>`);
      if (M.int) dessus.push(`<path class="bt-mur" stroke-opacity=".22" transform="translate(${f(S * 0.06)} ${f(S * 0.08)})" stroke-width="${f(T.int)}" d="${M.int}"/>`);
      debutMurs = dessus.length;
    }
    // craie : poussière large, trait plein un peu transparent, seconde passe fine et cassée (tirets à l'échelle de la case)
    const passe = (d, w) => (G.mur === 'craie'
      ? `<path class="bt-mur" stroke-opacity=".1" stroke-width="${f(w * 2.2)}" d="${d}"/><path class="bt-mur" stroke-opacity=".88" stroke-width="${f(w)}" d="${d}"/><path class="bt-mur" stroke-opacity=".5" stroke-dasharray="${f(S * 0.5)} ${f(S * 0.12)} ${f(S * 0.8)} ${f(S * 0.18)}" transform="translate(${f(S * 0.04)} ${f(-S * 0.03)})" stroke-width="${f(w * 0.35)}" d="${d}"/>`
      : mursStyle(G.mur === 'fusain' ? 'fusain' : '', `d="${d}"`, w, S, 'bt-mur').join(''));
    if (G.creux) {
      // crayon : mur creux (deux traits) rempli de hachures, angles ouverts
      if (M.ext) dessus.push(`<path class="bt-mur" stroke-width="${f(T.ext)}" d="${M.ext}"/>`);
      if (M.int) dessus.push(`<path class="bt-mur" stroke-width="${f(T.int)}" d="${M.int}"/>`);
      if (M.extIn) dessus.push(`<path stroke="url(#${id('hachm')})" fill="none" stroke-width="${f(T.ext - 2 * T.lw)}" d="${M.extIn}"/>`);
      if (M.intIn) dessus.push(`<path stroke="url(#${id('hachm')})" fill="none" stroke-width="${f(T.int - 2 * T.lw)}" d="${M.intIn}"/>`);
      // seconde passe légère, décalée (crayon repassé)
      dessus.push(`<path class="bt-mur" stroke-opacity=".3" transform="translate(${f(S * 0.03)} ${f(S * 0.025)})" stroke-width="${f(T.lw)}" fill="none" d="${M.extIn}"/>`);
    } else {
      if (M.ext) dessus.push(passe(M.ext, T.ext));
      if (M.int) dessus.push(passe(M.int, T.int));
      // gravure : filet clair au cœur des façades (double trait) ; plume : filet doré
      if (G.double && M.extIn) dessus.push(`<path class="bt-mur-in" stroke-width="${f(T.ext * 0.28)}" d="${M.extIn}"/>`);
      if (G.dore && M.extIn) dessus.push(`<path class="bt-mur-or" stroke-opacity=".8" stroke-width="${f(T.ext * 0.18)}" d="${M.extIn}"/>`);
    }
  }
  // 6. fenêtres : vitre entre deux appuis ; portes : seuil, battant fermé ou ouvert, verrou (MJ), porte secrète (MJ)
  let vitres = '', meneaux = '', seuils = '', battants = '', battantsLk = '', arcs = '', cles = '', sec = '', secT = '';
  for (const w of M.fenetres) {
    const ep = w.t * 0.42;
    vitres += bande(w, S * 0.08, S * 0.84, ep);
    meneaux += `M${f(w.x0 + w.ux * S * 0.5 - w.uy * ep / 2)} ${f(w.y0 + w.uy * S * 0.5 - w.ux * ep / 2)}l${f(w.uy * ep)} ${f(w.ux * ep)}`;
  }
  for (const p of M.portes) {
    if (p.cl === 2) seuils += bande(p, 0, S, p.t);
    if (p.ch === 'o') {
      // battant ouvert vers l'intérieur, à angle droit, et son arc
      const L = S * 0.86, ax = p.x0 + p.ux * S * 0.07, ay = p.y0 + p.uy * S * 0.07;
      const nx = p.nx || 0, ny = p.ny || 0;
      const ex = ax + nx * L, ey = ay + ny * L;
      battants += `M${f(ax - p.ux * S * 0.05)} ${f(ay - p.uy * S * 0.05)}l${f(p.ux * S * 0.1)} ${f(p.uy * S * 0.1)}l${f(nx * L)} ${f(ny * L)}l${f(-p.ux * S * 0.1)} ${f(-p.uy * S * 0.1)}z`;
      const bx = ax + p.ux * L, by = ay + p.uy * L;
      const sweep = (p.ux * ny - p.uy * nx) > 0 ? 1 : 0;
      arcs += `M${f(ex)} ${f(ey)}A${f(L)} ${f(L)} 0 0 ${sweep ? 0 : 1} ${f(bx)} ${f(by)}`;
    } else {
      const r = bande(p, S * 0.07, S * 0.86, S * 0.13);
      if (p.ch === 'l' && showGm) { battantsLk += r; const cx = p.x0 + p.ux * S * 0.5, cy = p.y0 + p.uy * S * 0.5; cles += `M${f(cx - S * 0.07)} ${f(cy - S * 0.05)}h${f(S * 0.14)}v${f(S * 0.12)}h${f(-S * 0.14)}z`; } else battants += r;
    }
  }
  for (const s of M.secretes) {
    sec += bande(s, S * 0.1, S * 0.8, s.t + S * 0.08);
    secT += `<text class="bt-sect" x="${f(s.x0 + s.ux * S * 0.5 + (s.nx || 0) * S * 0.45)}" y="${f(s.y0 + s.uy * S * 0.5 + (s.ny || 0) * S * 0.45)}" font-size="${f(S * 0.5)}" stroke-width="${f(S * 0.1)}">S</text>`;
  }
  if (seuils) dessus.push(`<path class="bt-seuil" stroke-width="${f(S * 0.02)}" d="${seuils}"/>`);
  if (vitres) dessus.push(`<path class="bt-vitre" stroke-width="${f(S * 0.025)}" d="${vitres}"/><path class="bt-md" stroke-width="${f(S * 0.025)}" d="${meneaux}"/>`);
  if (arcs) dessus.push(`<path class="bt-arc" stroke-opacity=".5" stroke-width="${f(S * 0.022)}" stroke-dasharray="${f(S * 0.06)} ${f(S * 0.06)}" d="${arcs}"/>`);
  if (battants) dessus.push(`<path class="bt-porte" data-key="btd" stroke-width="${f(S * 0.035)}" d="${battants}"/>`);
  if (battantsLk) dessus.push(`<path class="bt-porte lk" stroke-width="${f(S * 0.05)}" d="${battantsLk}"/><path class="bt-cle" d="${cles}"/>`);
  if (X) { const s = X.dessus(fentes, portesHerse); if (s) dessus.push(s); }
  // vue des joueurs : murs, portes et fenêtres redessinés par-dessus le brouillard (son bord doux les couvrirait : la
  // porte fermée devant laquelle se tient un personnage doit se voir) ; ce sont les arêtes d'une case levée seulement
  const brume = showGm ? '' : `<g class="bt-brume">${dessus.slice(debutMurs).join('').replaceAll(' data-key="btd"', '')}</g>`;
  if (sec) dessus.push(`<path class="bt-sec" stroke-width="${f(S * 0.04)}" stroke-dasharray="${f(S * 0.08)} ${f(S * 0.06)}" d="${sec}"/>${secT}`);
  // 7. noms des pièces (étiquettes du générateur, k = 'p') : police de titre de l'encre, dans la place libre gardée
  // étendue entre les murs autour d'un point (unités de carte), le long d'une rangée (horiz) ou d'une colonne de cases : la
  // plus étroite des deux rangées (colonnes) touchées par un nom posé à cheval sur deux cases
  const murEntre = (c, r, horiz) => { const ch = horiz ? eff.ev[r * (m.cols + 1) + c] : eff.eh[r * m.cols + c]; return !!ch && ch !== '_'; };
  const plein = (c, r) => c < 0 || r < 0 || c >= m.cols || r >= m.rows || m.cells[r * m.cols + c] === '#';
  const entreMurs = (px, py, horiz) => {
    let a = -Infinity, b = Infinity;
    for (const d of [-0.25, 0.25]) {
      const c = Math.floor((px + (horiz ? 0 : d * S) - m.ox) / S), r = Math.floor((py + (horiz ? d * S : 0) - m.oy) / S);
      if (plein(c, r)) continue;
      if (horiz) {
        let g = c; while (!plein(g - 1, r) && !murEntre(g, r, true)) g--;
        let e = c; while (!plein(e + 1, r) && !murEntre(e + 1, r, true)) e++;
        a = Math.max(a, m.ox + g * S); b = Math.min(b, m.ox + (e + 1) * S);
      } else {
        let g = r; while (!plein(c, g - 1) && !murEntre(c, g, false)) g--;
        let e = r; while (!plein(c, e + 1) && !murEntre(c, e + 1, false)) e++;
        a = Math.max(a, m.oy + g * S); b = Math.min(b, m.oy + (e + 1) * S);
      }
    }
    return Number.isFinite(a) && Number.isFinite(b) && b > a ? [a, b] : horiz ? [px - S / 2, px + S / 2] : [py - S / 2, py + S / 2];
  };
  const ids = new Set();
  let noms = '';
  for (const l of m.labels || []) {
    if (l.k !== 'p') continue;
    ids.add(l.id);
    if (l.gm && !showGm) continue;
    const c = Math.floor((l.x - m.ox) / S), r = Math.floor((l.y - m.oy) / S);
    if (c >= 0 && r >= 0 && c < m.cols && r < m.rows && !A.vu(r * m.cols + c)) continue;
    const txt = G.nom === 'caps' ? String(l.text).toLocaleUpperCase(o.lang === 'en' ? 'en' : 'fr') : String(l.text);
    // taille : la place libre (l.lw × l.lh cases) et la largeur du texte dans la police de l'encre ; sur deux lignes s'il le
    // faut, quand c'est plus grand (une case de haut suffit à deux lignes serrées : « Chambre 4 » d'une petite chambre
    // d'auberge) ; jamais plus grand que le gabarit de la taille
    const chasse = (t) => chasseNom(G.id, t);
    const max = S * (l.size === 2 ? 0.56 : 0.42), min = S * 0.27;
    const place = (Number(l.lw) || 99) * S * 0.94;
    const taille = (t) => Math.min(max, place / Math.max(0.5, chasse(t)));
    let lignes = [txt];
    const mots = txt.split(' ');
    const deuxMax = ((Number(l.lh) || 1) * S * 0.95) / 2.1; // deux lignes dans la hauteur libre
    if (taille(txt) < S * 0.34 && mots.length > 1) {
      // coupe au mot qui équilibre le mieux les deux lignes
      let best = null;
      for (let k = 1; k < mots.length; k++) { const a = mots.slice(0, k).join(' '), b = mots.slice(k).join(' '); const lg = Math.max(chasse(a), chasse(b)); if (!best || lg < best[2]) best = [a, b, lg]; }
      if (Math.min(taille(best[0]), taille(best[1]), deuxMax) > taille(txt)) lignes = [best[0], best[1]];
    }
    let fs = Math.min(...lignes.map(taille), lignes.length > 1 ? deuxMax : max);
    // pièce numérotée trop étroite (« Chambre 4 ») : abrégée (« Ch. 4 »), comme sur un plan de jeu
    const num = /^(\p{L}{3,})\s+(\d+)$/u.exec(txt);
    const abrege = num && (([a, n]) => (G.nom === 'caps' ? `${a.toLocaleUpperCase(o.lang === 'en' ? 'en' : 'fr')} ${n}` : `${a} ${n}`))([ABREGE[num[1].toLowerCase()] || `${num[1].slice(0, 2)}.`, num[2]]);
    if (abrege && fs < S * 0.34 && taille(abrege) > fs) { lignes = [abrege]; fs = taille(abrege); }
    fs = Math.max(min, fs);
    // trop long pour la place libre même au plus petit : le nom peut passer sur les meubles (son halo le garde lisible),
    // jamais sur les murs. Au milieu de la pièce s'il le faut ; dans une pièce plus haute que large (couloir, tour), le
    // long de la pièce, de bas en haut ; en dernier recours, serré à la largeur entre les murs.
    let x = l.x, y = l.y, tourne = false, serre = 0;
    if (Math.max(...lignes.map(chasse)) * fs > place) {
      const H = entreMurs(l.x, l.y, true), V = entreMurs(l.x, l.y, false);
      const jeu = S * 0.16; // demi-épaisseur d'un mur (extérieur : 0,15 case) et un peu d'air
      const larg = H[1] - H[0] - 2 * jeu, haut = V[1] - V[0] - 2 * jeu;
      const besoin = (ls, t) => Math.max(...ls.map(chasse)) * t;
      if (besoin(lignes, fs) > 2 * (Math.min(l.x - H[0], H[1] - l.x) - jeu)) x = (H[0] + H[1]) / 2;
      if (besoin(lignes, fs) > larg && haut > larg * 1.4 && besoin([txt], min) * 0.8 < haut) {
        tourne = true; lignes = [txt]; y = (V[0] + V[1]) / 2; x = l.x;
        fs = Math.max(min, Math.min(max, haut / Math.max(0.5, chasse(txt)), (H[1] - H[0]) * 0.7));
        if (chasse(txt) * fs > haut) serre = haut;
      } else if (besoin(lignes, fs) > larg) serre = Math.max(S * 0.5, larg);
    }
    // jamais collé aux murs du haut et du bas : deux lignes dans une place libre d'une case de haut, le long d'un mur, se
    // décalent vers le milieu de la pièce (sur les meubles s'il le faut), et rapetissent si la pièce est trop basse
    // (de même à gauche et à droite : une place libre contre un mur perd l'épaisseur du mur)
    const largeur = (t) => (serre ? Math.min(serre, chasse(t) * fs) : chasse(t) * fs);
    if (!tourne) {
      const V = entreMurs(x, y, false), H = entreMurs(x, y, true), jeu = S * 0.16;
      const larg = H[1] - H[0] - 2 * jeu, plusLarge = () => Math.max(...lignes.map(largeur));
      if (plusLarge() > larg && abrege && lignes[0] !== abrege) { lignes = [abrege]; fs = Math.max(min, Math.min(max, larg / Math.max(0.5, chasse(abrege)))); }
      if (plusLarge() > larg) { fs = Math.max(min, (fs * larg) / plusLarge()); if (plusLarge() > larg) serre = Math.max(S * 0.5, larg); }
      const bloc = () => ((lignes.length - 1) * fs * 1.05) / 2 + fs * 0.42;
      if (2 * bloc() > V[1] - V[0] - 2 * jeu) fs = Math.max(min, fs * ((V[1] - V[0] - 2 * jeu) / (2 * bloc())));
      if (y - bloc() < V[0] + jeu) y = Math.min(V[0] + jeu + bloc(), (V[0] + V[1]) / 2);
      else if (y + bloc() > V[1] - jeu) y = Math.max(V[1] - jeu - bloc(), (V[0] + V[1]) / 2);
      const demiL = plusLarge() / 2;
      if (x - demiL < H[0] + jeu) x = Math.min(H[0] + jeu + demiL, (H[0] + H[1]) / 2);
      else if (x + demiL > H[1] - jeu) x = Math.max(H[1] - jeu - demiL, (H[0] + H[1]) / 2);
    }
    // vue des joueurs : un nom ne s'écrit que si toute sa place est levée (jamais coupé par le brouillard)
    const long = Math.max(...lignes.map(largeur)) / 2, epais = (lignes.length * fs * 1.05) / 2;
    const demi = tourne ? epais : long, hautD = tourne ? long : epais;
    let cache = false;
    for (let rr = Math.floor((y - hautD - m.oy) / S); rr <= Math.floor((y + hautD - m.oy) / S) && !cache; rr++) {
      for (let cc = Math.floor((x - demi - m.ox) / S); cc <= Math.floor((x + demi - m.ox) / S); cc++) {
        if (cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows && !A.vu(rr * m.cols + cc)) { cache = true; break; }
      }
    }
    if (cache) continue;
    const style = G.nom === 'caps' ? ` letter-spacing="${f(fs * 0.08)}" font-weight="600"` : G.nom === 'italique' ? ' font-style="italic" font-weight="600"' : ' font-weight="700"';
    const rot = tourne ? ` transform="rotate(-90 ${f(x)} ${f(y)})"` : '';
    const y0 = y - ((lignes.length - 1) * fs * 1.05) / 2;
    noms += lignes.map((t, k) => {
      const tl = serre && chasse(t) * fs > serre ? ` textLength="${f(serre)}" lengthAdjust="spacingAndGlyphs"` : '';
      return `<text class="bt-nom${l.gm ? ' gm' : ''}" data-key="btn-${esc(l.id)}${k ? '-' + k : ''}" x="${f(x)}" y="${f(y0 + k * fs * 1.05)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.28)}"${style}${tl}${rot}>${esc(t)}</text>`;
    }).join('');
  }
  if (noms) dessus.push(`<g class="bt-noms">${noms}</g>`);
  return { defs: defs.join(''), dessous: dessous.join(''), sols: sols.join(''), dessus: dessus.join(''), brume, ids };
}
/** Un objet est-il sur une case que la vue montre (joueur : cases révélées seulement) ? */
function boxVue(m, A, it) {
  const b = itemBox(it);
  for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) if (c >= 0 && r >= 0 && c < m.cols && r < m.rows && A.vu(r * m.cols + c)) return true;
  return false;
}
