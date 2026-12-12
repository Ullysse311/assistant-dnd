/* 4.0 (chantier plans-lieux) : rendu SVG d'un plan de bâtiment posé sur une carte en cases carrées (sols par case,
   mobilier, murs fins, portes et fenêtres sur les arêtes, lumières du plan), et portes ouvertes ou fermées en direct
   par le MJ depuis la case choisie. Donnée et projection : shared/plan.js ; le serveur n'envoie aux joueurs que le plan
   projeté (porte secrète en mur, mobilier du MJ retiré, cases sous le brouillard vidées) et les portes en jeu projetées.
   Couleurs : variables --ct-* de la carte (styles/cartes.css), justes dans tous les thèmes ; pictogrammes du mobilier :
   game-icons.net (CC BY 3.0, web/icones, crédits dans l'aide). */
import { MOBILIER, SOLS_PLAN, itemBox, effectiveEdges, edgeCells, isDoorCode, edgeBetween } from '../../../shared/plan.js';
import { esc } from '../core/util.js';
import { meuble } from './_carte-meubles.js';

const f = (v) => String(Math.round(v * 10) / 10);

/** Règles des classes du plan (ajoutées à SVG_RULES : écran et export PNG). */
export const PLAN_RULES = `
.pl-wall{fill:none;stroke:var(--ct-ink);stroke-linecap:square}
.pl-wall-sh{fill:none;stroke:#000;stroke-opacity:.12;stroke-linecap:square}
.pl-door{fill:var(--ct-symbg,var(--ct-floor));stroke:var(--ct-door,var(--ct-ink))}
.pl-door.lk{fill:var(--ct-symbg,var(--ct-floor));stroke:var(--ct-lock,var(--ct-ink))}
.pl-key{fill:var(--ct-lock,var(--ct-ink))}
.pl-sec{fill:var(--ct-secret,var(--ct-gm));font-family:var(--ct-font-title,serif);font-weight:800;text-anchor:middle;dominant-baseline:central;stroke:var(--ct-symbg,var(--ct-floor));paint-order:stroke}
.pl-door.sec{fill:none;stroke:var(--ct-secret,var(--ct-gm));stroke-dasharray:3 2}
.pl-leaf{fill:none;stroke:var(--ct-ink);stroke-linecap:round}
.pl-arc{fill:none;stroke:var(--ct-ink);stroke-opacity:.45;stroke-dasharray:2 2}
.pl-win{fill:var(--ct-water);stroke:var(--ct-ink)}
.pl-obj{fill:color-mix(in oklch,var(--ct-floor) 78%,var(--ct-ink));stroke:var(--ct-ink);stroke-linejoin:round}
.pl-flat{fill:color-mix(in oklch,var(--ct-gm) 18%,var(--ct-floor));stroke:var(--ct-ink);stroke-opacity:.55;stroke-dasharray:4 3}
.pl-obj.gm,.pl-flat.gm{stroke:var(--ct-gm);stroke-dasharray:5 3}
.pl-ico{fill:var(--ct-ink);fill-opacity:.82}
.pl-mc{fill:var(--ct-symbg,var(--ct-floor));stroke:var(--ct-sym,var(--ct-ink));stroke-linejoin:round;stroke-linecap:round}
.pl-md{fill:none;stroke:var(--ct-sym,var(--ct-ink));stroke-linejoin:round;stroke-linecap:round}
.pl-m.plat .pl-mc{fill:none}
.pl-m .pl-mc,.pl-m .pl-md{stroke-dasharray:none;stroke-opacity:1}
.pl-m.gm .pl-mc,.pl-m.gm .pl-md{stroke:var(--ct-gm);stroke-dasharray:5 3}
.pl-lum{fill:var(--ct-sel);fill-opacity:.85;stroke:var(--ct-ink);stroke-linejoin:round}
.pl-s-tapis{fill:color-mix(in oklch,var(--ct-accent,var(--ct-gm)) 14%,var(--ct-floor))}
.pl-s-eau{fill:var(--ct-water)}
.pl-s-marbre{fill:color-mix(in oklch,var(--ct-paper) 70%,var(--ct-floor))}
.pl-s-paille{fill:color-mix(in oklch,var(--ct-t-h) 55%,var(--ct-floor))}
`;

const FLAME = 'M12 3c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-3 1.8-4.2 2.2-6.4 1 1 1.8 2.1 1.8 3.4 0-3 .5-5.3 1-7.5z';

/** Bandes horizontales d'un ensemble de cases (même lettre de sol) : un chemin par matériau. */
function solPaths(m, sol) {
  const by = {};
  for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols;) {
    const ch = sol[r * m.cols + c];
    if (ch === '_' || !ch) { c++; continue; }
    let e = c; while (e < m.cols && sol[r * m.cols + e] === ch) e++;
    (by[ch] || (by[ch] = [])).push(`M${f(m.ox + c * m.cell)} ${f(m.oy + r * m.cell)}h${f((e - c) * m.cell)}v${f(m.cell)}h${f(-(e - c) * m.cell)}z`);
    c = e;
  }
  return by;
}

/**
 * Motifs des sols du plan (un par matériau utilisé). motif(id, sol, S, base) : fabrique de motifs du rendu de la carte
 * (bois, pierre, terre, herbe, sable), reprise pour les sols qui en ont un.
 */
const MOTIF_OF = { parquet: 'bois', pierre: 'pierre', paves: 'pierre', terre: 'terre', herbe: 'herbe', sable: 'sable' };
function carrelage(id, S) {
  const T = S / 2;
  return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="ct-floor" width="${f(T)}" height="${f(T)}"/><path class="cv-tx" stroke-width="${f(S * 0.03)}" d="M0 0H${f(T)}M0 0V${f(T)}"/></pattern>`;
}

const CACHE = new Map();
/**
 * SVG du plan d'une carte (chaîne vide sans plan). m : modèle décodé (m.plan en clair) ; o : { key, view ('player' :
 * cases « ? » non dessinées), showGm, doors (états en jeu du plateau), overlay, motif (fabrique de motifs du rendu) }.
 */
export function planSvg(m, o = {}) {
  const pl = m?.plan;
  if (!pl || m.kind !== 'square' || (!/[^_]/.test(pl.eh) && !/[^_]/.test(pl.ev) && !/[^_]/.test(pl.sol) && !pl.items?.length && !pl.lights?.length)) return '';
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const showGm = o.showGm !== false && o.view !== 'player';
  const sig = `${o.encre?.cle || ''}|${pl.eh}|${pl.ev}|${pl.sol}|${JSON.stringify(pl.items)}|${JSON.stringify(pl.lights)}|${JSON.stringify(o.doors || null)}|${showGm}|${o.overlay ? 1 : 0}|${m.cells.length}|${m.cell}|${m.ox}|${m.oy}`;
  const hit = CACHE.get(key);
  if (hit && hit.sig === sig && hit.cells === m.cells) return hit.html;
  const S = m.cell;
  const parts = [];
  // sols
  const by = solPaths(m, pl.sol);
  const defs = [];
  for (const [ch, list] of Object.entries(by)) {
    const name = SOLS_PLAN[ch];
    if (!name) continue;
    const pid = `${key}-pl-${name}`;
    let attr = `class="pl-s-${name}"`;
    if (MOTIF_OF[name] && o.motif) { defs.push(o.motif(pid, MOTIF_OF[name], name === 'paves' ? S * 0.55 : S, name === 'herbe' ? 'ct-t-p' : 'ct-floor')); attr = `class="ct-floor" style="fill:url(#${pid})"`; } else if (name === 'carrelage') { defs.push(carrelage(pid, S)); attr = `class="ct-floor" style="fill:url(#${pid})"`; } else if (name === 'eau') attr = 'class="pl-s-eau cv-houle"';
    parts.push(`<path data-key="pls-${name}" ${attr} d="${list.join('')}"/>`);
  }
  if (defs.length) parts.unshift(`<defs>${defs.join('')}</defs>`);
  // mobilier : à plat d'abord (tapis, cercle, escalier), puis le reste
  const items = [...(pl.items || [])].filter((it) => MOBILIER[it.t] && (showGm || !it.gm)).sort((a, b) => (MOBILIER[a.t].forme === 'flat' ? 0 : 1) - (MOBILIER[b.t].forme === 'flat' ? 0 : 1));
  // 4.0 (cartes-v4) : vus de dessus, au trait de l'encre (contour plein du sol, détails au trait fin)
  for (const it of items) {
    const d = MOBILIER[it.t];
    const b = itemBox(it);
    const cx = m.ox + (b.c + b.w / 2) * S, cy = m.oy + (b.r + b.h / 2) * S;
    const g = meuble(it.t, d.w * S, d.h * S, S);
    const rot = it.rot ? ` rotate(${it.rot})` : '';
    parts.push(`<g data-key="pli-${esc(it.id)}" data-pl-item="${esc(it.id)}" class="pl-m ${g.plat ? 'plat pl-flat' : 'pl-obj'}${it.gm ? ' gm' : ''}" transform="translate(${f(cx)} ${f(cy)})${rot}"><path class="pl-mc" stroke-width="${f(S * 0.05)}" d="${g.c}"/><path class="pl-md" stroke-width="${f(S * 0.028)}" d="${g.d}"/></g>`);
  }
  // arêtes en vigueur (portes en jeu appliquées)
  // vue d'un joueur (ou « comme les joueurs ») : une porte secrète y est un mur ; ouverte ou montrée en jeu, elle apparaît
  const { eh, ev } = effectiveEdges(pl, o.doors || null, !showGm);
  const walls = [], doors = [], leaves = [], arcs = [], wins = [], locks = [], secrets = [], keys = [], secretS = [];
  const isW = (ch) => ch === 'w' || (ch === 's' && !showGm);
  // murs consécutifs sur une même ligne (horizontales) ou une même colonne (verticales) : un seul trait
  for (let r = 0; r <= m.rows; r++) for (let c = 0; c < m.cols;) {
    if (!isW(eh[r * m.cols + c])) { c++; continue; }
    let e = c; while (e + 1 < m.cols && isW(eh[r * m.cols + e + 1])) e++;
    walls.push(`M${f(m.ox + c * S)} ${f(m.oy + r * S)}H${f(m.ox + (e + 1) * S)}`);
    c = e + 1;
  }
  for (let c = 0; c <= m.cols; c++) for (let r = 0; r < m.rows;) {
    if (!isW(ev[r * (m.cols + 1) + c])) { r++; continue; }
    let e = r; while (e + 1 < m.rows && isW(ev[(e + 1) * (m.cols + 1) + c])) e++;
    walls.push(`M${f(m.ox + c * S)} ${f(m.oy + r * S)}V${f(m.oy + (e + 1) * S)}`);
    r = e + 1;
  }
  for (const [o2, str] of [['h', eh], ['v', ev]]) {
    for (let k = 0; k < str.length; k++) {
      const ch = str[k];
      if (ch === '_' || ch === 'w' || (ch === 's' && !showGm)) continue;
      const [x0, y0, x1, y1] = segOf(m, o2, k);
      const ux = (x1 - x0) / S, uy = (y1 - y0) / S;
      const stub = S * 0.14;
      // montants de chaque côté de l'ouverture
      walls.push(`M${f(x0)} ${f(y0)}L${f(x0 + ux * stub)} ${f(y0 + uy * stub)}M${f(x1 - ux * stub)} ${f(y1 - uy * stub)}L${f(x1)} ${f(y1)}`);
      const L = S - 2 * stub, T = S * 0.2;
      const ax = x0 + ux * stub, ay = y0 + uy * stub;
      if (ch === 'n') { wins.push(rectAlong(ax, ay, ux, uy, L, S * 0.12)); continue; }
      if (ch === 'o') {
        // battant ouvert à angle droit, du côté « après » (bas ou droite), et son arc
        const nx = -uy, ny = ux;
        leaves.push(`M${f(ax)} ${f(ay)}l${f(nx * L)} ${f(ny * L)}`);
        arcs.push(`M${f(ax + nx * L)} ${f(ay + ny * L)}A${f(L)} ${f(L)} 0 0 0 ${f(ax + ux * L)} ${f(ay + uy * L)}`);
        continue;
      }
      const r = rectAlong(ax, ay, ux, uy, L, T);
      if (ch === 's') { walls.push(`M${f(ax)} ${f(ay)}l${f(ux * L)} ${f(uy * L)}`); secrets.push(r); secretS.push([ax + (ux * L) / 2, ay + (uy * L) / 2]); } else if (ch === 'l' && showGm) { locks.push(r); keys.push(circleD(ax + (ux * L) / 2, ay + (uy * L) / 2, S * 0.06)); } else doors.push(r);
    }
  }
  const ww = f(S * (o.overlay ? 0.12 : 0.16));
  if (walls.length) {
    const d = walls.join('');
    if (!o.overlay) parts.push(`<path class="pl-wall-sh" transform="translate(${f(S * 0.05)} ${f(S * 0.07)})" stroke-width="${ww}" d="${d}"/>`);
    parts.push(`<path class="pl-wall" data-key="plw" stroke-width="${ww}" d="${d}"/>`);
  }
  if (wins.length) parts.push(`<path class="pl-win" stroke-width="${f(S * 0.035)}" d="${wins.join('')}"/>`);
  if (doors.length) parts.push(`<path class="pl-door" data-key="pld" stroke-width="${f(S * 0.05)}" d="${doors.join('')}"/>`);
  if (locks.length) parts.push(`<path class="pl-door lk" stroke-width="${f(S * 0.05)}" d="${locks.join('')}"/>`);
  if (keys.length) parts.push(`<path class="pl-key" d="${keys.join('')}"/>`);
  if (secrets.length) parts.push(`<path class="pl-door sec" stroke-width="${f(S * 0.05)}" d="${secrets.join('')}"/>`);
  for (const [sx, sy] of secretS) parts.push(`<text class="pl-sec" x="${f(sx)}" y="${f(sy)}" font-size="${f(S * 0.5)}" stroke-width="${f(S * 0.1)}">S</text>`);
  if (leaves.length) parts.push(`<path class="pl-leaf" data-key="plo" stroke-width="${f(S * 0.07)}" d="${leaves.join('')}"/><path class="pl-arc" stroke-width="${f(S * 0.03)}" d="${arcs.join('')}"/>`);
  // lumières du plan (import) : petite flamme
  const fz = S * 0.5, sc = Math.round((fz / 24) * 1000) / 1000;
  for (const l of pl.lights || []) parts.push(`<path class="pl-lum" stroke-width="1.5" transform="translate(${f(l.x - fz / 2)} ${f(l.y - fz / 2)}) scale(${sc})" d="${FLAME}"/>`);
  const html = `<g class="pl-plan" data-key="plan">${parts.join('')}</g>`;
  CACHE.delete(key);
  CACHE.set(key, { sig, cells: m.cells, html });
  if (CACHE.size > 12) CACHE.delete(CACHE.keys().next().value);
  return html;
}
const circleD = (x, y, r) => `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;
/** Segment d'une arête (unités de carte). */
function segOf(m, o, k) {
  const S = m.cell;
  if (o === 'h') { const c = k % m.cols, r = (k - c) / m.cols; return [m.ox + c * S, m.oy + r * S, m.ox + (c + 1) * S, m.oy + r * S]; }
  const W = m.cols + 1, c = k % W, r = (k - c) / W;
  return [m.ox + c * S, m.oy + r * S, m.ox + c * S, m.oy + (r + 1) * S];
}
/** Rectangle posé le long d'une arête (départ ax, ay ; direction ux, uy ; longueur L ; épaisseur T, centré sur l'arête). */
function rectAlong(ax, ay, ux, uy, L, T) {
  const nx = -uy * (T / 2), ny = ux * (T / 2);
  return `M${f(ax + nx)} ${f(ay + ny)}l${f(ux * L)} ${f(uy * L)}l${f(-2 * nx)} ${f(-2 * ny)}l${f(-ux * L)} ${f(-uy * L)}z`;
}

// ------------------------------------------------------------ portes en direct (MJ, case choisie)
const SIDES = [['n', 0, -1], ['e', 1, 0], ['s', 0, 1], ['w', -1, 0]];
/** Portes autour d'une case (en vigueur) : [{ key, code, side }]. */
export function doorsAround(m, i, doors = null) {
  const pl = m?.plan;
  if (!pl || m.kind !== 'square' || !(i >= 0 && i < m.n)) return [];
  const { eh, ev } = effectiveEdges(pl, doors);
  const c = i % m.cols, r = (i - c) / m.cols;
  const out = [];
  for (const [side, dc, dr] of SIDES) {
    let e = null;
    const cc = c + dc, rr = r + dr;
    if (cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows) e = edgeBetween(m, i, rr * m.cols + cc);
    else if (side === 'n') e = { o: 'h', k: r * m.cols + c };
    else if (side === 's') e = { o: 'h', k: (r + 1) * m.cols + c };
    else if (side === 'w') e = { o: 'v', k: r * (m.cols + 1) + c };
    else e = { o: 'v', k: r * (m.cols + 1) + c + 1 };
    const code = (e.o === 'h' ? eh : ev)[e.k];
    if (isDoorCode(code)) out.push({ key: e.o + e.k, code, side });
  }
  return out;
}
/** Boutons des portes de la case choisie (MJ ou auteur, mode « Voir ») : ouvrir, fermer, montrer une porte secrète. */
export function cellDoorsHtml(ctx, map, m, bd, i) {
  if (!bd?.canEdit || ctx.ui.asPlayers) return '';
  const list = doorsAround(m, i, bd.b?.doors || null);
  if (!list.length) return '';
  const { th, icon } = ctx;
  return `<div class="row wrap pl-doors" data-key="pl-doors-${i}">${list.map((d) => {
    const open = d.code === 'o';
    const next = open ? 'd' : 'o';
    const label = th(open ? 'plan.door.close' : d.code === 's' ? 'plan.door.reveal' : 'plan.door.open', { side: th('plan.side.' + d.side) });
    return `<button type="button" class="btn sm" data-a="pl-door" data-k="${esc(d.key)}" data-s="${d.code === 's' ? 'd' : next}" aria-pressed="${open}">${icon(open ? 'lock' : 'unlock')}<span>${label}</span></button><span class="pill line">${th('plan.door.state.' + d.code)}</span>`;
  }).join('')}</div>`;
}
/** Action « pl-door » : état en jeu de la porte (plateau), sans toucher la carte. */
export function doorActions(env) {
  return {
    'pl-door': async (el, ctx) => {
      const c = env.cur(ctx);
      if (!c?.bd?.canEdit) return;
      const key = String(el.dataset.k || ''), state = String(el.dataset.s || '');
      if (!/^[hv]\d+$/.test(key) || !isDoorCode(state)) return;
      await env.send(ctx, c.map, { op: 'door', edges: [key], state });
      ctx.announce?.(ctx.t(state === 'o' ? 'plan.door.opened' : 'plan.door.closed'));
    },
  };
}
/** Cases de part et d'autre d'une porte (pour les tests et l'aperçu). */
export const doorCells = (m, key) => { const o = key[0], k = Number(key.slice(1)); return edgeCells(m, o, k); };
