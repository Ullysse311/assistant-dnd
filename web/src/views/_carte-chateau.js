/* 4.0 (chantier lieux-chateau) : couches propres au dessin d'un CHÂTEAU (bâtiment généré de genre « chateau »,
   shared/lieux-chateau.js), ajoutées par views/_carte-batiment.js à son dessin commun ; les autres bâtiments ne passent
   jamais par ici. Lecture des conventions du générateur :
   - maçonnerie : case « # » de sol « k » (pierre de taille : courtines, tours, donjon, châtelet) ou « v » (mur bas du
     manoir) au rez-de-chaussée ; aux étages, « # » de sol « k » est la maçonnerie qui monte ; au sous-sol, la roche ;
   - aux étages, une autre case « # » est le VIDE, et son sol dit ce qu'on voit en contrebas : cour, herbe, douves,
     approche (vue plongeante, voilée), toit de tuiles « c » ou de chaume « y » (toit à quatre pans, faîtage, ombre) ;
   - créneaux : sur la face extérieure de la maçonnerie haute (rez-de-chaussée), sur le parapet d'un sol à l'air libre
     au bord du vide extérieur (chemin de ronde, plates-formes) ; tout autour au sommet (niveau 2 et plus) ;
   - meurtrière : fenêtre entre une pièce et la maçonnerie, dessinée en embrasure qui s'évase vers la pièce ;
   - herse : porte au bord d'un objet « herse » : grille de fer quand elle est fermée, rien (levée) quand elle est ouverte.
   Couleurs : uniquement les variables --ct-* de l'encre ; tailles : en fraction de case. */
import { MOBILIER, itemBox } from '../../../shared/plan.js';

const f = (v) => String(Math.round(v * 10) / 10);

/** Règles des classes du château (ajoutées à BAT_RULES). */
export const CHATEAU_RULES = `
.bt-macon{fill:color-mix(in srgb,var(--ct-mountsh) 62%,var(--ct-floor))}
.bt-macon.bas{fill:color-mix(in srgb,var(--ct-mountsh) 40%,color-mix(in srgb,var(--ct-grain) 25%,var(--ct-floor)))}
.bt-joint{fill:none;stroke:var(--ct-ink);stroke-linecap:butt}
.bt-cerne{fill:none;stroke:var(--ct-ink);stroke-linejoin:miter;stroke-linecap:square}
.bt-merlon{fill:color-mix(in srgb,var(--ct-mountsh) 32%,var(--ct-floor));stroke:var(--ct-ink);stroke-linejoin:miter}
.bt-toit{fill:color-mix(in srgb,var(--ct-accent) 26%,color-mix(in srgb,var(--ct-grain) 50%,var(--ct-floor)))}
.bt-toit.chaume{fill:color-mix(in srgb,var(--ct-gold) 30%,color-mix(in srgb,var(--ct-grain) 45%,var(--ct-floor)))}
.bt-toit.ardoise{fill:color-mix(in srgb,var(--ct-mountsh) 78%,var(--ct-ink))}
[data-encre$="-nuit"] .bt-toit.ardoise{fill:color-mix(in srgb,var(--ct-mountsh) 70%,var(--ct-paper))}
.bt-toit-o{fill:var(--ct-ink)}
.bt-toit-l{fill:none;stroke:var(--ct-ink);stroke-linecap:butt}
.bt-voile{fill:var(--ct-paper)}
.bt-fer{fill:none;stroke:color-mix(in oklch,var(--ct-ink) 80%,var(--ct-rock));stroke-linecap:butt}
.bt-fente{fill:var(--ct-floor);stroke:var(--ct-ink);stroke-linejoin:round}
.bt-meurtr{fill:var(--ct-ink)}
.bt-berge{fill:none;stroke:var(--ct-ink);stroke-linejoin:round;stroke-linecap:round}
`;

const TOITS = 'cym';
const MATIERE_BAS = { v: 'paves', h: 'herbe', e: 'eau', t: 'terre', p: 'bois', s: 'sable', k: 'pierre' };

/**
 * Couches du château. m : modèle décodé ; pl : plan ; A : analyse du dessin commun (n, dedans, libre, vu) ; eff : arêtes
 * en jeu ; G : réglages de l'encre ; o : { S, id (identifiants de motifs), casesD, bordD, hach (motif d'ombre hachée) }.
 * Renvoie { defs, dessous (vue plongeante des étages), ombre (ombre portée de la maçonnerie), macon (maçonnerie,
 * créneaux, berges), classe (arête : 0 = tracée ici, 1 = trait léger, sinon la classe commune), fente (fenêtre en
 * meurtrière), herse (porte sous une herse), dessus (meurtrières et herses, à tracer après les murs) }.
 */
export function chateauCouches(m, pl, A, eff, G, o) {
  const { S, id, casesD, bordD } = o;
  const cols = m.cols, rows = m.rows, N = cols * rows, ox = m.ox, oy = m.oy;
  const n = A.n, sol = pl.sol || '';
  const defs = [], dessous = [], ombre = [], macon = [];
  const cel = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c);
  const diese = (i) => i >= 0 && m.cells[i] === '#' && A.vu(i);
  const estMacon = (i) => n >= 0 && diese(i) && (n === 0 ? sol[i] === 'k' || sol[i] === 'v' : sol[i] === 'k');
  const haut = (i) => estMacon(i) && sol[i] === 'k';
  const bas = (i) => n === 0 && estMacon(i) && sol[i] === 'v';
  const vide = (i) => n > 0 && diese(i) && sol[i] !== 'k';
  const sur = (i) => i >= 0 && m.cells[i] !== '#' && A.vu(i);
  const hache = G.ombre === 'hachee';
  // enceinte (plan.etage.enc = [x, y, largeur, hauteur]) : dehors = hors de son rectangle (créneaux de ce côté-là)
  const E = Array.isArray(pl.etage?.enc) && pl.etage.enc.length === 4 && pl.etage.enc.every(Number.isInteger) ? pl.etage.enc : null;
  const ext = (i) => { if (!E || i < 0) return true; const c = i % cols, r = (i - c) / cols; return c < E[0] || r < E[1] || c >= E[0] + E[2] || r >= E[1] + E[3]; };
  const nuit = G.nuit;
  // cases des deux côtés d'une arête (h : k = r × cols + c, au-dessus / en dessous ; v : à gauche / à droite)
  const cotes = (or, k) => {
    if (or === 'h') { const c = k % cols, r = (k - c) / cols; return [cel(c, r - 1), cel(c, r)]; }
    const W = cols + 1, c = k % W, r = (k - c) / W;
    return [cel(c - 1, r), cel(c, r)];
  };
  // arête crénelée : renvoie la case qui porte les créneaux, ou -1
  const creneauDe = (or, k) => {
    const ch = (or === 'h' ? eff.eh : eff.ev)[k];
    if (ch !== 'w') return -1;
    const [a, b] = cotes(or, k);
    if (n === 0) {
      for (const [x, y] of [[a, b], [b, a]]) if (haut(x) && sur(y) && !A.dedans[y] && ext(y)) return x;
      return -1;
    }
    for (const [x, y] of [[a, b], [b, a]]) if (sur(x) && sol[x] === 'k' && vide(y) && (n >= 2 || ext(y))) return x;
    return -1;
  };
  // garde-corps (étages) : côté cour d'un sol à l'air libre
  const gardeCorps = (or, k) => {
    if (n < 1 || (or === 'h' ? eff.eh : eff.ev)[k] !== 'w') return false;
    const [a, b] = cotes(or, k);
    return (sur(a) && sol[a] === 'k' && vide(b)) || (sur(b) && sol[b] === 'k' && vide(a));
  };

  // 1. étages : ce qu'on voit en contrebas (sol voilé), toits à quatre pans, ombre portée des murs et du chemin de ronde
  if (n > 0) {
    const codes = new Set();
    for (let i = 0; i < N; i++) if (vide(i) && !TOITS.includes(sol[i])) codes.add(sol[i]);
    for (const k of codes) {
      const mat = MATIERE_BAS[k];
      if (!mat) continue;
      const d = casesD(m, (i) => vide(i) && sol[i] === k);
      if (d) dessous.push(`<path class="bt-${mat}"${k === 'e' ? '' : ' fill-opacity=".75"'} d="${d}"/>`);
    }
    const dv = casesD(m, vide);
    if (dv) dessous.push(`<path class="bt-voile" fill-opacity="${nuit ? '.3' : '.42'}" d="${dv}"/>`);
    dessous.push(toits(m, sol, vide, S, id, defs, hache, o.hach, G));
    // ombre de tout ce qui monte (pièces, chemin de ronde, maçonnerie) sur le contrebas
    const dh = casesD(m, (i) => A.vu(i) && !vide(i));
    if (dh && dv) {
      defs.push(`<clipPath id="${id('vide')}"><path d="${dv}"/></clipPath>`);
      dessous.push(`<g clip-path="url(#${id('vide')})"><path ${hache ? `fill="url(#${o.hach})"` : `class="bt-ombre" fill-opacity="${nuit ? '.42' : '.26'}"`} transform="translate(${f(S * 0.42)} ${f(S * 0.56)})" d="${dh}"/></g>`);
    }
  }

  // 2. rez-de-chaussée : ombre portée des courtines, tours et donjon (haute) et du mur bas (courte), sur le dehors
  if (n === 0) {
    const dehorsD = casesD(m, (i) => A.libre(i) && !A.dedans[i]);
    const dh = casesD(m, haut), db = casesD(m, bas);
    if (dehorsD && (dh || db)) {
      defs.push(`<clipPath id="${id('dehors')}"><path d="${dehorsD}"/></clipPath>`);
      const attr = hache ? `fill="url(#${o.hach})"` : `class="bt-ombre" fill-opacity="${nuit ? '.4' : '.24'}"`;
      ombre.push(`<g clip-path="url(#${id('dehors')})">${dh ? `<path ${attr} transform="translate(${f(S * 0.3)} ${f(S * 0.4)})" d="${dh}"/>` : ''}${db ? `<path ${attr} transform="translate(${f(S * 0.1)} ${f(S * 0.14)})" d="${db}"/>` : ''}</g>`);
    }
    // berges des douves
    const be = bordD(m, (i) => A.libre(i) && sol[i] === 'e');
    if (be) macon.push(`<path class="bt-berge" stroke-opacity=".55" stroke-width="${f(S * 0.04)}" d="${be}"/>`);
  }

  // 3. maçonnerie : pierre, appareil (assises et joints), ombre hachée des encres au trait, cerne
  const dh = casesD(m, haut), db = casesD(m, bas);
  if (dh || db) {
    const t3 = S / 3;
    defs.push(`<pattern id="${id('appareil')}" x="${f(ox)}" y="${f(oy)}" width="${f(S)}" height="${f(2 * t3)}" patternUnits="userSpaceOnUse"><path class="bt-joint" stroke-opacity="${f(G.trait * 90) / 100}" stroke-width="${f(S * 0.022)}" d="M0 0H${f(S)}M0 ${f(t3)}H${f(S)}M${f(S / 2)} 0V${f(t3)}M0 ${f(t3)}V${f(2 * t3)}M${f(S)} ${f(t3)}V${f(2 * t3)}"/></pattern>`);
    const p = S / 2;
    defs.push(`<pattern id="${id('moellons')}" x="${f(ox)}" y="${f(oy)}" width="${f(p)}" height="${f(p)}" patternUnits="userSpaceOnUse"><path class="bt-joint" stroke-opacity="${f(G.trait * 80) / 100}" stroke-width="${f(S * 0.02)}" d="M0 0H${f(p)}M0 ${f(p * 0.52)}H${f(p)}M${f(p * 0.3)} 0V${f(p * 0.52)}M${f(p * 0.74)} ${f(p * 0.52)}V${f(p)}"/></pattern>`);
    for (const [d, cl, motif] of [[dh, 'bt-macon', 'appareil'], [db, 'bt-macon bas', 'moellons']]) {
      if (!d) continue;
      if (G.gravure) macon.push(`<path class="bt-papier" d="${d}"/><path fill="url(#${o.hach})" d="${d}"/>`);
      else {
        macon.push(`<path class="${cl}" d="${d}"/>`);
        if (hache) macon.push(`<path fill="url(#${o.hach})" fill-opacity=".55" d="${d}"/>`);
      }
      macon.push(`<path fill="url(#${id(motif)})" d="${d}"/>`);
    }
    const bh = bordD(m, haut), bb = bordD(m, bas);
    if (bb) macon.push(`<path class="bt-cerne" stroke-width="${f(S * 0.045)}" d="${bb}"/>`);
    if (bh) {
      if (G.mur === 'craie') macon.push(`<path class="bt-cerne" stroke-opacity=".12" stroke-width="${f(S * 0.16)}" d="${bh}"/>`);
      macon.push(`<path class="bt-cerne" stroke-width="${f(S * (G.creux ? 0.05 : 0.07))}" d="${bh}"/>`);
      if (G.creux) macon.push(`<path class="bt-cerne" stroke-opacity=".35" transform="translate(${f(S * 0.03)} ${f(S * 0.025)})" stroke-width="${f(S * 0.03)}" d="${bh}"/>`);
    }
  }

  // 4. créneaux : parapet continu et merlons réguliers (une case : deux merlons, deux créneaux), côté maçonnerie ou sol
  let parapet = '', merl = '', rail = '';
  const prof = n === 0 ? S * 0.28 : S * 0.26, ep = S * 0.09;
  for (const [or, str] of [['h', eff.eh], ['v', eff.ev]]) for (let k = 0; k < str.length; k++) {
    const x = creneauDe(or, k);
    if (x < 0) {
      if (gardeCorps(or, k)) {
        if (or === 'h') { const c = k % cols, r = (k - c) / cols; rail += `M${f(ox + c * S)} ${f(oy + r * S)}h${f(S)}`; } else { const W = cols + 1, c = k % W, r = (k - c) / W; rail += `M${f(ox + c * S)} ${f(oy + r * S)}v${f(S)}`; }
      }
      continue;
    }
    const [a] = cotes(or, k);
    let x0, y0, ux, uy;
    if (or === 'h') { const c = k % cols, r = (k - c) / cols; x0 = ox + c * S; y0 = oy + r * S; ux = 1; uy = 0; } else { const W = cols + 1, c = k % W, r = (k - c) / W; x0 = ox + c * S; y0 = oy + r * S; ux = 0; uy = 1; }
    // normale vers la case crénelée
    const s = x === a ? -1 : 1;
    const nx = or === 'h' ? 0 : s, ny = or === 'h' ? s : 0;
    const rect = (t0, t1, d) => `M${f(x0 + ux * t0 * S)} ${f(y0 + uy * t0 * S)}l${f(ux * (t1 - t0) * S)} ${f(uy * (t1 - t0) * S)}l${f(nx * d)} ${f(ny * d)}l${f(-ux * (t1 - t0) * S)} ${f(-uy * (t1 - t0) * S)}z`;
    parapet += rect(0, 1, ep);
    merl += rect(0.1, 0.4, prof) + rect(0.6, 0.9, prof);
  }
  if (rail) macon.push(`<path class="bt-cerne" stroke-width="${f(S * 0.06)}" d="${rail}"/>`);
  if (parapet) macon.push(`<path class="bt-merlon" stroke-width="${f(S * 0.022)}" d="${parapet}"/><path class="bt-merlon" stroke-width="${f(S * 0.028)}" d="${merl}"/>`);

  // 5. arêtes : celles de la maçonnerie et des parapets sont tracées ici ; garde-corps léger côté cour (étages)
  const classe = (or, k, cl) => {
    const [a, b] = cotes(or, k);
    if (estMacon(a) || estMacon(b)) return 0;
    if (creneauDe(or, k) >= 0) return 0;
    if (gardeCorps(or, k)) return 0;
    return cl;
  };
  // fenêtre en meurtrière : d'un côté, la maçonnerie
  const fente = (w) => { const [a, b] = cotes(w.o, w.k); return estMacon(a) || estMacon(b); };
  // porte sous une herse : un objet « herse » couvre une des deux cases
  const herses = new Set();
  for (const it of pl.items || []) if (it.t === 'herse' && MOBILIER.herse) { const bx = itemBox(it); for (let r = bx.r; r < bx.r + bx.h; r++) for (let c = bx.c; c < bx.c + bx.w; c++) herses.add(cel(c, r)); }
  const herse = (p) => { const [a, b] = cotes(p.o, p.k); return herses.has(a) || herses.has(b); };

  /** Meurtrières et herses, tracées après les murs (fenêtres en meurtrière, portes sous une herse). */
  const dessus = (fentes, portesHerse) => {
    let emb = '', jour = '', fer = '';
    for (const w of fentes) {
      // embrasure : large côté pièce (normale vers la pièce), étroite au fond du mur ; fente sombre jusqu'au parement
      const nx = -(w.nx || 0), ny = -(w.ny || 0);
      const P = (t, d) => `${f(w.x0 + w.ux * t * S + nx * d * S)} ${f(w.y0 + w.uy * t * S + ny * d * S)}`;
      emb += `M${P(0.2, -0.02)}L${P(0.8, -0.02)}L${P(0.56, 0.8)}L${P(0.44, 0.8)}Z`;
      jour += `M${P(0.46, 0.78)}L${P(0.54, 0.78)}L${P(0.54, 1.02)}L${P(0.46, 1.02)}Z`;
    }
    for (const p of portesHerse) {
      if (p.ch === 'o') continue; // herse levée
      fer += `M${f(p.x0)} ${f(p.y0)}l${f(p.ux * S)} ${f(p.uy * S)}`;
    }
    let s = '';
    if (emb) s += `<path class="bt-fente" stroke-width="${f(S * 0.022)}" d="${emb}"/><path class="bt-meurtr" d="${jour}"/>`;
    if (fer) s += `<path class="bt-fer" stroke-width="${f(S * 0.24)}" stroke-dasharray="${f(S * 0.07)} ${f(S * 0.055)}" d="${fer}"/><path class="bt-fer" stroke-width="${f(S * 0.07)}" d="${fer}"/>`;
    return s;
  };
  return { defs: defs.join(''), dessous: dessous.join(''), ombre: ombre.join(''), macon: macon.join(''), classe, fente, herse, dessus };
}

/** Toits vus d'en haut (vide des étages, sol « c » tuiles ou « y » chaume) : un toit à quatre pans par bloc. */
function toits(m, sol, vide, S, id, defs, hache, hach, G) {
  const cols = m.cols, rows = m.rows, N = cols * rows;
  const vu = new Uint8Array(N);
  let out = '', k = 0;
  for (let i0 = 0; i0 < N; i0++) {
    if (vu[i0] || !vide(i0) || !TOITS.includes(sol[i0])) continue;
    const s = sol[i0];
    const comp = [i0];
    vu[i0] = 1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], c = i % cols, r = (i - c) / cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (c2 < 0 || r2 < 0 || c2 >= cols || r2 >= rows) continue;
        const j = r2 * cols + c2;
        if (vu[j] || !vide(j) || sol[j] !== s) continue;
        vu[j] = 1; comp.push(j);
      }
    }
    // un bloc en L ou en U : un toit par rectangle (le plus grand d'abord), comme des corps de bâtiment accolés
    for (const q of rectangles(comp, cols)) { out += toit4(m, q, s, S, id(`toit${k}`), defs, hache, hach, G); k++; }
  }
  return out;
}

/** Découpe un ensemble de cases en rectangles (le plus grand d'abord). */
function rectangles(comp, cols) {
  const reste = new Set(comp);
  const out = [];
  while (reste.size) {
    let best = null;
    for (const i of reste) {
      const c = i % cols, r = (i - c) / cols;
      let wmax = Infinity;
      for (let h = 1; reste.has((r + h - 1) * cols + c); h++) {
        let w = 0;
        while (w < wmax && reste.has((r + h - 1) * cols + c + w)) w++;
        wmax = w;
        if (!best || w * h > best.w * best.h) best = { c, r, w, h };
      }
    }
    out.push(best);
    for (let r = best.r; r < best.r + best.h; r++) for (let c = best.c; c < best.c + best.w; c++) reste.delete(r * cols + c);
  }
  return out;
}

/** Un toit à quatre pans sur un rectangle de cases q ({ c, r, w, h }) : ombre, pans clair et sombre, rangs, faîtage. */
function toit4(m, q, s, S, ck, defs, hache, hach, G) {
  const ox = m.ox, oy = m.oy;
  let out = '';
  const d = `M${f(ox + q.c * S)} ${f(oy + q.r * S)}h${f(q.w * S)}v${f(q.h * S)}h${f(-q.w * S)}z`;
  const x = ox + q.c * S, y = oy + q.r * S, w = q.w * S, h = q.h * S;
  // pans : clair (nord, ouest), ombre (sud, est) ; faîtage selon la plus grande longueur
  let pN, pS, pW, pE, faite;
  if (w >= h) {
    const a = h / 2;
    pN = `M${f(x)} ${f(y)}H${f(x + w)}L${f(x + w - a)} ${f(y + a)}H${f(x + a)}Z`;
    pS = `M${f(x)} ${f(y + h)}H${f(x + w)}L${f(x + w - a)} ${f(y + a)}H${f(x + a)}Z`;
    pW = `M${f(x)} ${f(y)}L${f(x + a)} ${f(y + a)}L${f(x)} ${f(y + h)}Z`;
    pE = `M${f(x + w)} ${f(y)}L${f(x + w - a)} ${f(y + a)}L${f(x + w)} ${f(y + h)}Z`;
    faite = `M${f(x + a)} ${f(y + a)}H${f(x + w - a)}M${f(x)} ${f(y)}L${f(x + a)} ${f(y + a)}L${f(x)} ${f(y + h)}M${f(x + w)} ${f(y)}L${f(x + w - a)} ${f(y + a)}L${f(x + w)} ${f(y + h)}`;
  } else {
    const a = w / 2;
    pW = `M${f(x)} ${f(y)}V${f(y + h)}L${f(x + a)} ${f(y + h - a)}V${f(y + a)}Z`;
    pE = `M${f(x + w)} ${f(y)}V${f(y + h)}L${f(x + a)} ${f(y + h - a)}V${f(y + a)}Z`;
    pN = `M${f(x)} ${f(y)}L${f(x + a)} ${f(y + a)}L${f(x + w)} ${f(y)}Z`;
    pS = `M${f(x)} ${f(y + h)}L${f(x + a)} ${f(y + h - a)}L${f(x + w)} ${f(y + h)}Z`;
    faite = `M${f(x + a)} ${f(y + a)}V${f(y + h - a)}M${f(x)} ${f(y)}L${f(x + a)} ${f(y + a)}L${f(x + w)} ${f(y)}M${f(x)} ${f(y + h)}L${f(x + a)} ${f(y + h - a)}L${f(x + w)} ${f(y + h)}`;
  }
  // rangs de tuiles (ou de chaume) parallèles à l'égout de chaque pan
  const pas = s === 'y' ? S * 0.3 : s === 'm' ? S * 0.18 : S * 0.22;
  let lh = '', lv = '';
  for (let yy = y + pas; yy < y + h; yy += pas) lh += `M${f(x)} ${f(yy)}H${f(x + w)}`;
  for (let xx = x + pas; xx < x + w; xx += pas) lv += `M${f(xx)} ${f(y)}V${f(y + h)}`;
  const cns = `${ck}ns`, cwe = `${ck}we`;
  defs.push(`<clipPath id="${ck}"><path d="${d}"/></clipPath><clipPath id="${cns}"><path d="${pN}${pS}"/></clipPath><clipPath id="${cwe}"><path d="${pW}${pE}"/></clipPath>`);
  const ombreP = hache ? `fill="url(#${hach})"` : `class="bt-toit-o" fill-opacity=".2"`;
  const tr = f(G.trait * 100) / 100;
  out += `<path class="bt-ombre" fill-opacity="${G.nuit ? '.35' : '.2'}" transform="translate(${f(S * 0.16)} ${f(S * 0.22)})" d="${d}"/>`;
  out += `<g clip-path="url(#${ck})"><path class="bt-toit${s === 'y' ? ' chaume' : s === 'm' ? ' ardoise' : ''}" d="${d}"/><path ${ombreP} d="${pS}${pE}"/><path class="bt-toit-o" fill-opacity=".07" d="${pW}"/>`;
  out += `<path class="bt-toit-l" clip-path="url(#${cns})" stroke-opacity="${tr}" stroke-width="${f(S * 0.02)}" d="${lh}"/><path class="bt-toit-l" clip-path="url(#${cwe})" stroke-opacity="${tr}" stroke-width="${f(S * 0.02)}" d="${lv}"/>`;
  out += `<path class="bt-toit-l" stroke-width="${f(S * 0.04)}" d="${faite}"/></g>`;
  out += `<path class="bt-cerne" stroke-width="${f(S * 0.045)}" d="${d}"/>`;
  return out;
}
