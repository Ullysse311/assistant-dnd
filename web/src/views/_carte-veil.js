/* Lot 4 (M9) « Plateau : vision et lumière » : voile de ténèbres et de lumière faible dessiné sur la carte, sans DOM
   (testé sous Node ; servi à la vue Carte, à l'écran de table et à l'export PNG). Rien n'est dessiné tant que la vision
   du plateau n'est pas activée.
   - Joueurs (et MJ qui « voit comme les joueurs ») : la vue du groupe reçue du serveur (board.sight, déjà masquée par
     le brouillard) ; case explorée mais hors de vue : voile sombre (la carte reste devinable, comme un souvenir) ; case
     vue en lumière faible : voile léger ; case vue en lumière vive : rien. Les cases « ? » ont déjà leur brouillard.
   - MJ : la lumière par case (board.lit) en ombre légère (ténèbres, lumière faible, ténèbres magiques) et le contour de
     ce que voit le groupe en pointillés ; il voit tout le reste.
   - Lumières : halo autour du jeton qui porte une lumière (sous le jeton), flamme sur une lumière posée ; côté MJ, une
     lumière éteinte ou dont le suivi est fini est grisée.
   Couleurs fixes, choisies exprès : les ténèbres sont le même noir sous les 18 thèmes, en sombre comme en clair, et
   dans l'export PNG comme sur l'écran de table (où les variables de thème ne suivent pas). Un voile = UN chemin dans un
   groupe translucide (les bords communs des cases ne se doublent pas) ; chemins gardés en mémoire selon la vue reçue. */
import { decodeSight, decodeLit, lightLit } from '../../../shared/vision.js';
import { UNKNOWN } from '../../../shared/mapdata.js';
import { tokenDiameter, stepOf, ftOf } from '../../../shared/board.js';
import { cellsPath, cellsBorder } from './_carte-modele.js';
// 3.1 (VP31) : lumière qui s'arrête aux murs CONNUS du lecteur, ombres douces des jetons
import { mursConnus, polygoneVisibilite, ombreJeton } from '../core/carte-fx/logique.js';
import { sightBlocking } from '../../../shared/plan.js';

const NIGHT = '#05060c'; // ténèbres
const MAGIC = '#2a0f45'; // ténèbres magiques (sort Darkness)
const GLOW = '#ffc94d'; // flamme, halo d'une lumière
const EDGE = '#ffd166'; // contour de la vue du groupe (MJ)
const INK = '#3a2600';
/** Opacités : joueurs (la carte explorée reste lisible au téléphone comme à 3 m de la télé) ; MJ (ombre légère). */
export const VEIL_OPACITY = Object.freeze({ dark: 0.62, dim: 0.3, gmDark: 0.32, gmDim: 0.15, gmMagic: 0.55 });
const FLAME = 'M12 2.5c1.2 3.4 4.8 5.6 4.8 10a4.8 4.8 0 0 1-9.6 0c0-2.3 1.1-3.7 2.3-4.8.1 2 1 3.3 2.3 3.6-.4-3.2-.9-5.7.2-8.8z';
const f = (v) => String(Math.round(v * 10) / 10);

const MEMO = new Map();
function memo(key, make) {
  if (MEMO.has(key)) { const v = MEMO.get(key); MEMO.delete(key); MEMO.set(key, v); return v; }
  const v = make();
  MEMO.set(key, v);
  if (MEMO.size > 24) MEMO.delete(MEMO.keys().next().value);
  return v;
}
const mkey = (m) => `${m.kind}|${m.cols}|${m.rows}|${m.cell}|${m.ox}|${m.oy}`;
/** Un voile : chemin plein dans un groupe translucide ; le trait de la même couleur referme les joints entre cases. */
const layer = (m, d, color, op, eo = false) => (d ? `<g opacity="${op}"><path d="${d}"${eo ? ' fill-rule="evenodd"' : ''} fill="${color}" stroke="${color}" stroke-width="${f(m.cell * 0.05)}" stroke-linejoin="round"/></g>` : '');
/**
 * Voile des cases test(i) : quand elles sont la majorité (une grande carte dans le noir), toute la carte moins les autres
 * cases (règle evenodd) — un chemin bien plus court, surtout en hexagones (un polygone par case).
 */
function veilLayer(m, test, color, op) {
  let k = 0;
  for (let i = 0; i < m.n; i++) if (test(i)) k++;
  if (!k) return '';
  if (k * 2 <= m.n) return layer(m, cellsPath(m, test), color, op);
  return layer(m, `M0 0H${f(m.width)}V${f(m.height)}H0Z${cellsPath(m, (i) => !test(i))}`, color, op, true);
}

/** Voile des joueurs : level (Uint8Array, 0 non vue, 1 faible, 2 vive) ; null = rien de vu (on ne montre jamais plus). */
function playerPaths(m, sight) {
  const cellsKey = typeof m.cells === 'string' ? m.cells.length + ':' + hashStr(m.cells) : m.n;
  return memo(`p|${mkey(m)}|${sight || ''}|${cellsKey}`, () => {
    const level = (sight && decodeSight(sight, m.n)) || new Uint8Array(m.n);
    const known = (i) => m.cells?.[i] !== UNKNOWN;
    // cases « ? » : leur brouillard les couvre déjà, il garde son aspect (parchemin hachuré)
    return veilLayer(m, (i) => level[i] === 0 && known(i), NIGHT, VEIL_OPACITY.dark)
      + layer(m, cellsPath(m, (i) => level[i] === 1 && known(i)), NIGHT, VEIL_OPACITY.dim);
  });
}
/** Ombre du MJ : lumière par case et contour de la vue du groupe. */
function gmPaths(m, lit, sight) {
  return memo(`g|${mkey(m)}|${lit || ''}|${sight || ''}`, () => {
    const L = lit && decodeLit(lit, m.n);
    const level = sight && decodeSight(sight, m.n);
    let out = '';
    if (L) {
      out += veilLayer(m, (i) => L[i] === 0, NIGHT, VEIL_OPACITY.gmDark);
      out += layer(m, cellsPath(m, (i) => L[i] === 1), NIGHT, VEIL_OPACITY.gmDim);
      out += layer(m, cellsPath(m, (i) => L[i] === 3), MAGIC, VEIL_OPACITY.gmMagic);
    }
    if (level) {
      const d = cellsBorder(m, (i) => level[i] > 0);
      if (d) out += `<path class="ct-vis-edge" d="${d}" fill="none" stroke="${EDGE}" stroke-width="${f(m.cell * 0.07)}" stroke-dasharray="${f(m.cell * 0.22)} ${f(m.cell * 0.14)}" stroke-linecap="round"/>`;
    }
    return out;
  });
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/** Halo d'un jeton qui porte une lumière (sous le jeton : il dépasse tout autour) et flamme d'une lumière posée. */
function lightMarks(m, board, { gm = false, clock = {}, at = null } = {}) {
  const v = board?.vision;
  if (!v?.lights?.length) return '';
  const byId = new Map((board.tokens || []).map((t) => [t.id, t]));
  const S = m.cell;
  const out = [];
  for (const l of v.lights) {
    const on = gm ? lightLit(l, clock.trackers, clock.now) : true;
    const col = l.dark ? MAGIC : GLOW;
    if (l.tok) {
      const t = byId.get(l.tok);
      if (!t || (!gm && t.hidden)) continue;
      const p = at ? at(t) : t;
      const r = tokenDiameter(m, t) / 2 + S * 0.07;
      out.push(`<circle class="ct-vis-halo${on ? '' : ' off'}" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r)}" fill="none" stroke="${on ? col : '#8a8f98'}" stroke-width="${f(S * 0.1)}"${on ? ` stroke-opacity=".9"` : ` stroke-dasharray="${f(S * 0.12)} ${f(S * 0.1)}" stroke-opacity=".8"`}/>`);
    } else if (Number.isFinite(l.x) && Number.isFinite(l.y)) {
      const r = S * 0.26, sc = (r * 1.5) / 24;
      out.push(`<g class="ct-vis-lamp${on ? '' : ' off'}${on && FEU.has(l.kind) ? ' cv-vacille' : ''}"${on ? '' : ' opacity=".55"'}><circle cx="${f(l.x)}" cy="${f(l.y)}" r="${f(r)}" fill="${on ? col : '#8a8f98'}" stroke="${l.dark ? '#d9c8f0' : INK}" stroke-width="${f(S * 0.04)}"/><path transform="translate(${f(l.x - 12 * sc)} ${f(l.y - 12 * sc)}) scale(${Math.round(sc * 1000) / 1000})" d="${FLAME}" fill="${l.dark ? '#d9c8f0' : INK}"/></g>`);
    }
  }
  return out.join('');
}

/**
 * Segments opaques du plan (4.0, plans-lieux), dans les unités de la carte : bords qui arrêtent la vue (mur fin, porte
 * fermée, verrouillée, secrète ; état en jeu des portes du plateau), mis bout à bout par ligne et par colonne, et
 * pourtour des cases des meubles qui arrêtent la vue. Le joueur reçoit un plan déjà projeté (brouillard, porte secrète
 * vue comme un mur) : rien de ce qu'il ne connaît pas ne fait d'ombre.
 */
export function mursPlan(m, doors = null, onWall = false) {
  const b = m?.plan ? sightBlocking(m, m.plan, doors || null, onWall) : null;
  if (!b) return [];
  const segs = [], S = m.cell, X = (c) => m.ox + c * S, Y = (r) => m.oy + r * S;
  for (let r = 0; r <= m.rows; r++) for (let c = 0; c < m.cols;) {
    if (!b.h[r * m.cols + c]) { c++; continue; }
    let e = c; while (e < m.cols && b.h[r * m.cols + e]) e++;
    segs.push([X(c), Y(r), X(e), Y(r)]); c = e;
  }
  const W = m.cols + 1;
  for (let c = 0; c <= m.cols; c++) for (let r = 0; r < m.rows;) {
    if (!b.v[r * W + c]) { r++; continue; }
    let e = r; while (e < m.rows && b.v[e * W + c]) e++;
    segs.push([X(c), Y(r), X(c), Y(e)]); r = e;
  }
  for (const i of new Set(b.cells)) {
    const c = i % m.cols, r = (i - c) / m.cols;
    segs.push([X(c), Y(r), X(c + 1), Y(r)], [X(c + 1), Y(r), X(c + 1), Y(r + 1)], [X(c), Y(r + 1), X(c + 1), Y(r + 1)], [X(c), Y(r), X(c), Y(r + 1)]);
  }
  return segs;
}

const FEU = new Set(['torch', 'candle', 'lamp', 'lantern', 'lanternLow', 'produce', 'continual']);
/** Cases que ce lecteur voit (chemin, mis en mémoire) : MJ → '' (rien à découper) ; joueur → connues et vues. */
export function cellulesVuesD(m, board, gm) {
  if (gm || !m) return '';
  const cellsKey = typeof m.cells === 'string' ? m.cells.length + ':' + hashStr(m.cells) : m.n;
  return memo(`v|${mkey(m)}|${board?.vision?.on ? board?.sight || '' : '-'}|${m.rev ? hashStr(m.rev) : ''}|${cellsKey}`, () => {
    const level = board?.vision?.on ? (board.sight && decodeSight(board.sight, m.n)) || new Uint8Array(m.n) : null;
    return cellsPath(m, (i) => m.cells[i] !== UNKNOWN && (!m.fogOn || !m.rev || m.rev[i] === 'r') && (!level || level[i] > 0)) || 'M0 0';
  });
}
/**
 * 3.1 (VP31) : lueur des lumières (dégradé chaud arrêté par les murs connus : un mur que le joueur n'a pas découvert ne
 * fait pas d'ombre, il ne se trahit donc pas), ombres douces des jetons portées à l'opposé de chaque lumière, halo de
 * vision autour des personnages ; le tout découpé aux cases que le lecteur voit. Lumières : celles que le serveur envoie
 * (un joueur ne reçoit que celles qui éclairent une case vue). Torches, lampes, bougies : la lueur vacille doucement.
 */
function lueurs(m, board, { gm = false, clock = {}, at = null, key = 'v' } = {}) {
  const v = board?.vision;
  const lights = (v?.lights || []).filter((l) => !l.dark && (gm ? lightLit(l, clock.trackers, clock.now) : true));
  const byId = new Map((board.tokens || []).map((t) => [t.id, t]));
  const posOf = (t) => (at ? at(t) : t);
  const u = stepOf(m) / ftOf(board);
  const k = String(key).replace(/[^\w-]/g, '');
  // 4.0 (plans-lieux) : murs fins, portes fermées (état en jeu du plateau) et grands meubles du plan arrêtent aussi la lueur
  const planKey = m.plan ? hashStr(`${m.plan.eh}|${m.plan.ev}|${(m.plan.items || []).length}|${JSON.stringify(board?.doors || null)}`) : '';
  const murs = memo(`w|${mkey(m)}|${typeof m.cells === 'string' ? hashStr(m.cells) : ''}|${planKey}|${gm ? 1 : 0}`, () => mursConnus(m).concat(mursPlan(m, board?.doors, !gm)));
  const defs = [], glow = [], shade = [];
  const toks = (board.tokens || []).filter((t) => (gm || !t.hidden) && t.k !== 'marker' && t.k !== 'trap');
  lights.slice(0, 12).forEach((l, n) => {
    const t = l.tok ? byId.get(l.tok) : null;
    if (l.tok && (!t || (!gm && t.hidden))) return;
    const p = t ? posOf(t) : { x: l.x, y: l.y };
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const R = Math.max(m.cell, ((Number(l.bright) || 0) + (Number(l.dim) || 0)) * u);
    if (!(R > 0)) return;
    const poly = polygoneVisibilite(p.x, p.y, R, murs);
    const d = `M${poly.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
    const id = `cv-lux-${k}-${n}`;
    const share = Math.max(0.05, Math.min(0.95, (Number(l.bright) || 0) * u / R));
    defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(R)}"><stop offset="0" stop-color="${GLOW}" stop-opacity=".34"/><stop offset="${share.toFixed(2)}" stop-color="${GLOW}" stop-opacity=".16"/><stop offset="1" stop-color="${GLOW}" stop-opacity="0"/></radialGradient><clipPath id="${id}-c"><path d="${d}"/></clipPath>`);
    glow.push(`<path class="cv-lux${FEU.has(l.kind) ? ' cv-feu' : ''}" d="${d}" fill="url(#${id})"/>`);
    // ombres des jetons proches (hors celui qui porte la lumière), dans la zone éclairée seulement
    const sh = [];
    for (const o of toks) {
      if (o.id === l.tok) continue;
      const q = posOf(o);
      const r = tokenDiameter(m, o) * 0.36;
      if (Math.hypot(q.x - p.x, q.y - p.y) > R) continue;
      const pts = ombreJeton(p.x, p.y, q.x, q.y, r, R * 0.6);
      if (pts) sh.push(`M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`);
      if (sh.length >= 16) break;
    }
    if (sh.length) shade.push(`<path clip-path="url(#${id}-c)" d="${sh.join('')}" fill="#000" fill-opacity=".24"/>`);
  });
  // halo de vision : autour des personnages des joueurs (et des jetons qu'un joueur dirige)
  const halos = toks.filter((t) => t.k === 'pc' || t.ctrl).slice(0, 12).map((t) => { const q = posOf(t); return `<circle class="cv-halo-vue" cx="${f(q.x)}" cy="${f(q.y)}" r="${f(tokenDiameter(m, t) * 1.15)}" fill="url(#cv-vue-${k})"/>`; });
  if (!glow.length && !halos.length) return '';
  defs.push(`<radialGradient id="cv-vue-${k}"><stop offset=".45" stop-color="#fff6dc" stop-opacity=".22"/><stop offset="1" stop-color="#fff6dc" stop-opacity="0"/></radialGradient><filter id="cv-flou-${k}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${f(m.cell * 0.14)}"/></filter>`);
  const clip = cellulesVuesD(m, board, gm);
  const inner = `<g class="cv-ombres" filter="url(#cv-flou-${k})">${shade.join('')}</g><g class="cv-lueurs">${glow.join('')}</g>${halos.join('')}`;
  return `<defs>${defs.join('')}${clip ? `<clipPath id="cv-vu-${k}"><path d="${clip}"/></clipPath>` : ''}</defs><g class="cv-lumiere"${clip ? ` clip-path="url(#cv-vu-${k})"` : ''}>${inner}</g>`;
}

/**
 * Voile de vision à poser dans le SVG de la carte (unités de carte). m : modèle affiché ; board : plateau reçu (vision,
 * sight, lit) ; o : { gm (vue complète du MJ), clock (clockInfo : suivis, instant ; lumières éteintes du MJ), at(t) →
 * { x, y } (position affichée d'un jeton : glisser en cours) }. '' quand la vision est coupée.
 */
export function veilSvg(m, board, o = {}) {
  if (!m || !board?.vision?.on || !(m.n > 0)) return '';
  const paths = o.gm ? gmPaths(m, board.lit, board.sight) : playerPaths(m, board.sight);
  return `<g class="ct-veil" pointer-events="none">${o.lueurs === false ? '' : lueurs(m, board, o)}${paths}${lightMarks(m, board, o)}</g>`;
}
/** Vide la mémoire des chemins (tests). */
export const clearVeil = () => MEMO.clear();
