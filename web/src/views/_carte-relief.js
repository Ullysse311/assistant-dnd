/* 4.0 (chantier cartes-montagnes) : le relief des régions et du monde, à la manière de chaque encre. La géométrie (champ
   d'altitude, pics sur les crêtes, croupes, occultation de l'arrière vers l'avant) vient de shared/relief.js ; ici, le
   dessin : un sol qui porte le relief (ombrage, courbes, hachures, lavis) et des formes peintes ou gravées avec le reste de
   la carte, éclairées par la même lumière (nord-ouest : versant ouest clair, versant est à l'ombre), sans contour épais.
   - topo (ombree) : relief ombré et courbes de niveau ; pics discrets (cotes de sommets), aucune silhouette ;
   - taille-douce (hachures) : pics gravés, versant à l'ombre en hachures qui suivent la pente ; hachures au sol ;
   - enseigne (craie) : peinture chaude au fusain le jour, craie sur ardoise la nuit ; lavis d'ombre au sol ;
   - carnet (lavis) : crayon graphite et lavis pâle ;
   - codex (enluminure) : trait fin à la plume, couleurs posées, rehauts clairs (or la nuit), neige sur les cimes.
   Couleurs tirées de l'encre (shared/encres.js), mêlées ici : rien de plus à déclarer par encre. */
import { melange } from '../../../shared/encres.js';
import { ombrage, bande, traitVisible, ordonnee, sommetsDuChamp, profilForme, echantillon, LUMIERE } from '../../../shared/relief.js';
import { isolignes, chaikin, cheminD, pngRGBA, fbm } from '../../../shared/cartographie.js';

const f = (v) => String(Math.round(v * 10) / 10);
const hexRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
// dixièmes entiers → texte (rapide, comme cheminD) ; chemins en coordonnées relatives (plus courts sur une grande carte,
// sans dérive : chaque écart est pris entre points déjà arrondis)
const t1p = (n) => (n % 10 === 0 ? String(n / 10) : `${(n - (n % 10)) / 10}.${n % 10}`);
const t1 = (n) => (n < 0 ? '-' + t1p(-n) : t1p(n));
function rel(pts, ferme) {
  let px = Math.round(pts[0][0] * 10), py = Math.round(pts[0][1] * 10);
  let d = `M${t1(px)} ${t1(py)}`;
  for (let k = 1; k < pts.length; k++) {
    const x = Math.round(pts[k][0] * 10), y = Math.round(pts[k][1] * 10);
    if (x === px && y === py) continue;
    d += `l${t1(x - px)} ${t1(y - py)}`;
    px = x; py = y;
  }
  return ferme ? d + 'z' : d;
}
const poly = (pts) => rel(pts, true);
const ligne = (pts) => rel(pts, false);
const trait2 = (x, y, dx, dy) => { const a = Math.round(x * 10), b = Math.round(y * 10); return `M${t1(a)} ${t1(b)}l${t1(Math.round((x + dx) * 10) - a)} ${t1(Math.round((y + dy) * 10) - b)}`; };

/** Teintes du relief d'une encre (versant clair, versant à l'ombre, trait, neige, lavis du sol). */
export function teintesRelief(e) {
  const b = e.biomes, P = e.papier.fond, nuit = e.mode === 'nuit', st = e.montagne;
  if (nuit) {
    const t = {
      clair: melange(b.m, b.montagne, 0.36), ombre: melange(b.m, '#000000', 0.4), trait: melange(b.montagne, b.m, 0.15),
      neige: melange(b.montagne, b.m, 0.1), sol: '#000000', lumiere: b.montagne, rehaut: b.montagne, coll: b.h,
    };
    if (st === 'enluminure') { t.rehaut = e.dessin.dore; t.clair = melange(b.m, b.montagne, 0.3); }
    if (st === 'craie') { t.clair = melange(b.m, b.montagne, 0.3); t.trait = b.montagne; }
    if (st === 'hachures') { t.clair = b.m; t.ombre = b.m; t.trait = b.montagne; }
    return t;
  }
  const t = {
    clair: melange(b.m, '#FFFFFF', 0.42), ombre: melange(b.m, b.montagneOmbre, 0.62), trait: b.montagne,
    neige: melange(P, '#FFFFFF', 0.7), sol: melange(b.montagneOmbre, '#000000', 0.55), lumiere: '#FFFFFF', rehaut: '#FFFFFF', coll: b.h,
  };
  if (st === 'hachures') { t.clair = P; t.ombre = P; }
  if (st === 'lavis') { t.clair = melange(b.m, P, 0.55); t.ombre = melange(b.m, b.montagneOmbre, 0.45); t.trait = melange(b.montagne, P, 0.15); }
  if (st === 'enluminure') { t.clair = melange(b.m, b.colline, 0.2); t.ombre = melange(b.m, b.colline, 0.55); t.trait = melange(b.montagne, b.colline, 0.2); }
  if (st === 'craie') { t.clair = melange(b.m, '#FFF6E0', 0.45); t.ombre = melange(b.m, b.montagneOmbre, 0.72); t.trait = melange(b.montagne, b.montagneOmbre, 0.2); }
  return t;
}

/** Manière de chaque style de montagne de l'encre (épaisseurs en fractions de case). */
const MANIERES = {
  ombree: { formes: false, sol: 'imhof', courbes: true, sommets: true },
  hachures: { formes: true, sol: 'hachures', trait: 0.025, hach: 0.042, hachTrait: 0.013, arete: 0.013, neige: true },
  craie: { formes: true, sol: 'lavis', lavis: 0.5, trait: 0.022, double: true, hach: 0.11, hachTrait: 0.014, neige: true },
  lavis: { formes: true, sol: 'lavis', lavis: 0.55, trait: 0.02, double: true, hach: 0.07, hachTrait: 0.011, neige: false },
  enluminure: { formes: true, sol: 'lavis', lavis: 0.32, trait: 0.016, hach: 0.06, hachTrait: 0.009, rehaut: 0.02, neige: true },
};
export const maniereRelief = (e) => MANIERES[e.montagne] || MANIERES.ombree;

// ------------------------------------------------------------ sol
/** Ombrage du sol en une image (ombre et lumière mêlées, opacité par pixel) ; force : opacité de l'ensemble. */
function solOmbre(R, e, force = 1, o = {}) {
  // l'ombrage ne dépend que du champ et des réglages : gardé avec le champ (partagé par les encres d'une carte)
  const memo = R.ombrages || (R.ombrages = new Map()), cle = JSON.stringify(o);
  if (!memo.has(cle)) memo.set(cle, ombrage(R, o));
  const O = memo.get(cle);
  const nuit = e.mode === 'nuit';
  const T = teintesRelief(e);
  const so = nuit ? [0, 0, 0] : hexRgb(T.sol), li = nuit ? hexRgb(e.biomes.montagne) : [255, 255, 255];
  const kl = nuit ? 0.6 : 0.75;
  const rgba = new Uint8Array(O.w * O.h * 4);
  for (let k = 0; k < O.w * O.h; k++) {
    const p = k * 4;
    if (O.ombre[k]) { rgba[p] = so[0]; rgba[p + 1] = so[1]; rgba[p + 2] = so[2]; rgba[p + 3] = Math.round(O.ombre[k] * force); } else if (O.lum[k]) { rgba[p] = li[0]; rgba[p + 1] = li[1]; rgba[p + 2] = li[2]; rgba[p + 3] = Math.round(O.lum[k] * force * kl); }
  }
  // le réseau commence au coin de la carte : une demi-maille de plus de chaque côté (l'image couvre toute la feuille)
  const x = -O.pas / 2, y = -O.pas / 2;
  return `<image class="c4-imhof cv-ombre cv-clair" href="${pngRGBA(O.w, O.h, rgba)}" x="${f(x)}" y="${f(y)}" width="${f(O.pas * O.w)}" height="${f(O.pas * O.h)}" preserveAspectRatio="none"/>`;
}
/** Courbes de niveau du champ (maîtresse toutes les 4) ; quelques-unes seulement en plaine. */
function courbes(R) {
  let d = '', dm = '';
  for (let k = 1; k < 16; k++) {
    const lv = 0.31 + k * 0.05;
    const list = isolignes(R.H, R.nx, R.ny, lv, { pas: R.pas, bord: 0 }).filter((c) => c.pts.length > 6).map((c) => cheminD(chaikin(c.pts, 2, c.ferme), c.ferme)).join('');
    if (k % 4 === 0) dm += list; else d += list;
  }
  const S = R.S;
  return `<path class="c4-niv" stroke-width="${f(S * 0.016)}" d="${d}"/><path class="c4-niv m" stroke-width="${f(S * 0.03)}" d="${dm}"/>`;
}
/**
 * Hachures du relief (gravure de Lehmann) : rangées de traits posées sur les courbes de niveau, chacun dans le sens de
 * la pente jusqu'à la courbe suivante ; plus épais et plus longs au versant à l'ombre. garder(x, y) : où en poser.
 * Renvoie { ombre, clair } (deux chemins).
 */
function hachuresCourbes(R, { ecart, pasNiv = 0.03, garder, min = 0.035, max = 0.2, clairMax = 1 }) {
  const S = R.S, e = R.pas * 0.5;
  const H = (x, y) => echantillon(R, R.H, x, y);
  const L0 = Math.hypot(LUMIERE[0], LUMIERE[1]), lx = LUMIERE[0] / L0, ly = LUMIERE[1] / L0;
  let dO = '', dC = '';
  for (let lv = 0.33; lv < 1.05; lv += pasNiv) {
    for (const c of isolignes(R.H, R.nx, R.ny, lv, { pas: R.pas, bord: 0 })) {
      const pts = c.ferme ? c.pts.concat([c.pts[0]]) : c.pts;
      let reste = ecart * 0.5;
      for (let q = 1; q < pts.length; q++) {
        const a = pts[q - 1], b = pts[q], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let t = reste;
        while (t <= len) {
          const x = a[0] + ((b[0] - a[0]) * t) / len, y = a[1] + ((b[1] - a[1]) * t) / len;
          t += ecart;
          if (!garder(x, y)) continue;
          const gx = (H(x + e, y) - H(x - e, y)) / (2 * e), gy = (H(x, y + e) - H(x, y - e)) / (2 * e);
          const g = Math.hypot(gx, gy);
          if (g < 1e-6) continue;
          const ux = -gx / g, uy = -gy / g; // vers le bas de la pente
          const face = ux * lx + uy * ly; // > 0 : le versant regarde la lumière
          const L = Math.max(S * min, Math.min(S * max, pasNiv / g)) * (face > 0 ? 0.7 : 1);
          if (face > clairMax) continue;
          const d = trait2(x, y, ux * L, uy * L);
          if (face > 0.2) dC += d; else dO += d;
        }
        reste = t - len;
      }
    }
  }
  return { ombre: dO, clair: dC };
}

/** Sol du relief (sous la grille et les formes) selon la manière de l'encre. */
export function solRelief(R, F, e) {
  const M = maniereRelief(e);
  if (M.sol === 'imhof') {
    // topo : relief ombré, courbes, et le rocher des montagnes en hachures fines (dessin du rocher des cartes suisses)
    const h = hachuresCourbes(R, { ecart: R.S * 0.06, pasNiv: 0.028, min: 0.03, max: 0.12, garder: (x, y) => echantillon(R, R.coeur, x, y) > 0.35 && echantillon(R, R.pente, x, y) > 0.12 });
    return solOmbre(R, e, 1) + (M.courbes ? courbes(R) : '') + (h.ombre || h.clair ? `<path class="c4-rel-roc" stroke-width="${f(R.S * 0.012)}" d="${h.ombre}"/><path class="c4-rel-roc c" stroke-width="${f(R.S * 0.008)}" d="${h.clair}"/>` : '');
  }
  if (M.sol === 'lavis') return solOmbre(R, e, M.lavis, { z: 4.5, ombreMax: 110, lumMax: 80 });
  if (M.sol === 'hachures') {
    // gravure : rangées de hachures sur les pentes des collines et autour des massifs (le cœur porte les pics)
    // par plages (un bruit lent) : des éperons gravés, pas des anneaux réguliers autour des massifs ; les pentes raides
    // gardent toujours leurs hachures
    const ch = (c, x, y) => echantillon(F, c, x, y);
    const plage = fbm((R.sd | 0) + 57, 2), k = 1 / (R.S * 0.9);
    const h = hachuresCourbes(R, { ecart: R.S * 0.075, pasNiv: 0.04, max: 0.16, clairMax: 0.45, garder: (x, y) => {
      if (ch(F.ch.w, x, y) >= 0.3 || echantillon(R, R.coeur, x, y) >= 0.6 || echantillon(R, R.pres, x, y) <= 0.25) return false;
      const p = echantillon(R, R.pente, x, y);
      return p > 0.06 && (p > 0.2 || plage(x * k, y * k) > 0.5 - p);
    } });
    return (h.clair ? `<path class="c4-rel-hs" stroke-width="${f(R.S * 0.009)}" d="${h.clair}"/>` : '') + (h.ombre ? `<path class="c4-rel-hs" stroke-width="${f(R.S * 0.015)}" d="${h.ombre}"/>` : '');
  }
  return '';
}

/** Cotes de sommets (topo) : un petit triangle plein sur les plus hauts sommets, loin des noms et des symboles. */
export function cotesSommets(R, obstacles) {
  const S = R.S;
  const libre = (x, y) => obstacles.every((b) => x < b.x - S * 0.2 || x > b.x + b.w + S * 0.2 || y < b.y - S * 0.2 || y > b.y + b.h + S * 0.2);
  const pts = sommetsDuChamp(R, S * 1.5).filter(([x, y]) => libre(x, y));
  if (!pts.length) return '';
  const r = S * 0.085;
  let d = '';
  for (const [x, y] of pts) d += `M${f(x)} ${f(y - r)}l${f(r * 0.95)} ${f(r * 1.6)}h${f(-r * 1.9)}z`;
  return `<path class="c4-cote-s" d="${d}"/>`;
}

// ------------------------------------------------------------ formes (pics et croupes)
/** Hachures du versant à l'ombre d'une forme : parallèles au flanc est, nées sur l'arête, coupées à la forme visible. */
function hachuresForme(f, pas, neigeBas) {
  const d0 = [f.x1 - f.ax, f.yb - f.ya], L0 = Math.hypot(...d0) || 1, ux = d0[0] / L0, uy = d0[1] / L0;
  // espacement le long de l'arête pour un écart perpendiculaire « pas »
  const a = f.arete, out = [];
  const longA = a.reduce((s, p, q) => (q ? s + Math.hypot(p[0] - a[q - 1][0], p[1] - a[q - 1][1]) : 0), 0);
  const sinA = Math.abs((a[a.length - 1][0] - a[0][0]) * uy - (a[a.length - 1][1] - a[0][1]) * ux) / (longA || 1) || 0.5;
  const n = Math.max(2, Math.floor((longA * Math.max(0.35, sinA)) / pas));
  for (let q = 1; q <= n; q++) {
    // point sur l'arête
    let s = (q / (n + 1)) * longA, k = 1;
    while (k < a.length - 1 && s > Math.hypot(a[k][0] - a[k - 1][0], a[k][1] - a[k - 1][1])) { s -= Math.hypot(a[k][0] - a[k - 1][0], a[k][1] - a[k - 1][1]); k++; }
    const seg = Math.hypot(a[k][0] - a[k - 1][0], a[k][1] - a[k - 1][1]) || 1, t = Math.min(1, s / seg);
    const x0 = a[k - 1][0] + (a[k][0] - a[k - 1][0]) * t, y0 = a[k - 1][1] + (a[k][1] - a[k - 1][1]) * t;
    // jusqu'à la base, en suivant la pente du flanc
    const len = (f.yb - y0) / (uy || 1);
    const nb = Math.max(2, Math.ceil(len / (f.w * 0.06)));
    let cur = null;
    for (let s2 = 0; s2 <= nb; s2++) {
      const x = x0 + ux * len * (s2 / nb), y = y0 + uy * len * (s2 / nb);
      const dedans = x <= f.x1 && y >= ordonnee(f.top, x) + f.w * 0.02 && y <= f.yb && y < (f.masque ? horizonDe(f, x) : Infinity) && !(neigeBas && x >= neigeBas[0][0] && x <= neigeBas[neigeBas.length - 1][0] && y < ordonnee(neigeBas, x) + f.h * 0.03);
      if (dedans) { if (!cur) cur = []; cur.push([x, y]); } else if (cur) { if (cur.length > 1) out.push(cur); cur = null; }
    }
    if (cur && cur.length > 1) out.push(cur);
  }
  return out.map((l) => [l[0], l[l.length - 1]]);
}
const horizonDe = (f, x) => { const { i0, dx, E } = f.masque; const t = x / dx - i0; if (t < 0 || t > E.length - 1) return Infinity; const a = Math.floor(t), b = Math.min(E.length - 1, a + 1); return Math.min(E[a], E[b]) === Infinity ? Infinity : E[a] + (E[b] - E[a]) * (t - a); };

/**
 * Formes du relief (pics, croupes) dessinées à la manière de l'encre : une poignée de chemins (silhouettes, versants à
 * l'ombre, neige, traits, hachures, rehauts), justes parce que les formes occultées ne se recouvrent plus.
 */
export function formesSvg(formes, e, S, cle = 'r', { double = true } = {}) {
  const M0 = maniereRelief(e), T = teintesRelief(e);
  const M = double ? M0 : { ...M0, double: false };
  if (!M.formes) return '';
  let dFond = '', dColl = '', dOmbre = '', dOmbreC = '', dNeige = '', dTrait = '', dTraitC = '', dArete = '', dHach = '', dReh = '';
  for (const fo of formes) {
    if (fo.cachee) continue;
    const pic = fo.t === 'm';
    const base = [[fo.x0, fo.yb], [fo.x1, fo.yb]];
    // silhouette
    for (const p of bande(fo, fo.top, base)) { if (pic) dFond += poly(p); else dColl += poly(p); }
    // versant à l'ombre : à droite de l'arête
    const basOmbre = fo.arete.concat([[fo.x1, fo.yb]]);
    for (const p of bande(fo, fo.top, basOmbre, fo.arete[0][0], fo.x1)) { if (pic) dOmbre += poly(p); else dOmbreC += poly(p); }
    // neige des plus hauts sommets
    if (M.neige && fo.neige) for (const p of bande(fo, fo.top, fo.neige, fo.neige[0][0], fo.neige[fo.neige.length - 1][0])) dNeige += poly(p);
    // trait de la silhouette (jamais à la base), arête
    for (const l of traitVisible(fo, fo.top.slice(1, -1).length ? fo.top : fo.top)) { if (pic) dTrait += ligne(l); else dTraitC += ligne(l); }
    if (M.arete && pic) for (const l of traitVisible(fo, fo.arete.slice(0, 3))) dArete += ligne(l);
    // hachures du versant à l'ombre
    if (M.hach) {
      const pas = S * M.hach * (pic ? 1 : 1.3) * (e.mode === 'nuit' && e.montagne === 'craie' ? 0.9 : 1);
      for (const l of hachuresForme(fo, pas, M.neige ? fo.neige : null)) dHach += ligne(l);
    }
    // rehauts (codex) : un filet clair le long du flanc éclairé, juste à l'intérieur
    if (M.rehaut && pic) {
      const flanc = fo.top.filter((p) => p[0] <= fo.ax).map(([x, y]) => [x + fo.w * 0.05, y + fo.h * 0.05]).filter(([x, y]) => y < fo.yb - fo.h * 0.12 && x < fo.ax);
      if (flanc.length > 1) for (const l of traitVisible(fo, flanc)) dReh += ligne(l);
    }
  }
  const w = (k) => f(S * k);
  const st = e.montagne, nuit = e.mode === 'nuit';
  // couleurs en style (elles l'emportent sur les règles des classes, cv-ombre comprise)
  const plein = (cls, c, op, d) => (d ? `<path class="${cls}" style="fill:${c}${op < 1 ? `;fill-opacity:${op}` : ''}" d="${d}"/>` : '');
  const trait = (cls, c, op, sw, d, plus = '') => (d ? `<path class="${cls}" style="stroke:${c}${op < 1 ? `;stroke-opacity:${op}` : ''}" stroke-width="${sw}"${plus} d="${d}"/>` : '');
  const out = [];
  out.push(plein('c4-rel-fc', T.coll, 1, dColl), plein('c4-rel-f', T.clair, 1, dFond));
  if (st !== 'hachures') {
    out.push(plein('c4-rel-n', T.neige, 1, dNeige));
    out.push(plein('c4-rel-oc cv-ombre', T.ombre, st === 'lavis' ? 0.55 : 0.6, dOmbreC));
    out.push(plein('c4-rel-o cv-ombre', T.ombre, st === 'lavis' ? 0.7 : st === 'craie' && nuit ? 0.75 : 0.88, dOmbre));
  }
  out.push(trait('c4-mont-d c4-rel-h', T.trait, st === 'hachures' ? 0.9 : st === 'enluminure' ? 0.5 : 0.55, w(M.hachTrait), dHach, st === 'craie' && nuit ? ` stroke-dasharray="${w(0.05)} ${w(0.02)}"` : ''));
  out.push(trait('c4-rel-a', T.trait, 1, w(M.arete || 0.01), dArete));
  out.push(trait('c4-rel-r', T.rehaut, nuit ? 0.85 : 0.9, w(M.rehaut || 0.01), dReh));
  const tr = (d, k, coll) => {
    if (!d) return '';
    const sw = S * M.trait * k, c = coll ? melange(T.trait, e.biomes.colline, 0.5) : T.trait;
    if (!M.double) return trait(`c4-rel-t${coll ? ' c' : ''}`, c, 1, f(sw), d, st === 'craie' && nuit ? ` stroke-dasharray="${w(0.14)} ${w(0.025)}"` : '');
    // double passe (fusain, crayon) : un second trait léger, un peu décalé, qui reprend le même chemin (<use>)
    const id = `${cle}-rt${coll ? 'c' : 'm'}`;
    return `<path id="${id}" class="c4-rel-t${coll ? ' c' : ''}" style="stroke:${c}" stroke-width="${f(sw)}" d="${d}"/><use href="#${id}" class="c4-rel-t2" style="stroke-opacity:.35" stroke-width="${f(sw * 0.7)}" transform="translate(${w(0.012)} ${w(0.01)})"/>`;
  };
  out.push(tr(dTraitC, 0.85, true), tr(dTrait, 1, false));
  return out.join('');
}

/** Pastille de légende (24 × 24) : deux pics et une croupe (montagnes) ou deux croupes (collines), à la manière de l'encre. */
export function pastilleRelief(e, t) {
  const S = 20;
  const formes = t === 'm'
    ? [profilForme('m', 10, 17, 5, 9.5, 3, true), profilForme('m', 15.2, 18.5, 5.1, 11, 7, true), profilForme('h', 7.2, 19.5, 3.8, 2.6, 11, false)]
    : [profilForme('h', 8.5, 15, 5, 3.4, 2, false), profilForme('h', 15, 18, 5.2, 4, 5, false)];
  // de l'arrière vers l'avant, sans horizon (la légende reste petite : chaque forme recouvre la précédente)
  return formes.map((fo, k) => formesSvg([fo], e, S, `leg-${t}${k}`, { double: false })).join('');
}
