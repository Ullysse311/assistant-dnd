/* Cartes 2.2 (chantier « combat ») : dessin du plateau en SVG, dans les unités de la carte (même repère que mapSvg) —
   visage d'un jeton (cercle de couleur, initiales ou pictogramme, anneau de PV, états, tour en cours, caché), gabarits de
   zone (cases touchées et contour), règle de mesure. Sans état ni contexte de vue : servi à la carte (jetons en boutons,
   gabarits et règle dans le SVG), à l'écran de table et à l'export PNG (couleurs écrites en attributs : aucun CSS requis).
   Dessins originaux. */
import { tokenColor, initials, tokenDiameter, templateCells, stepOf, ftOf, SIZES, projectBoard } from '../../../shared/board.js';
import { cellCorners, cellCenter } from '../../../shared/mapdata.js';
import { SYM_PATHS } from './_carte-render.js';

const f = (v) => String(Math.round(v * 10) / 10);
const escX = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cellsD = (m, cells) => cells.map((i) => `M${cellCorners(m, i).map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('');
/** Pictogramme des jetons qui ne sont pas des créatures (trésor, piège ; marqueur sans nom). */
const GLYPH = { treasure: 'chest', trap: 'trap' };
const TONE = { ok: '#2e9e4f', warn: '#e0a100', hurt: '#e0a100', bad: '#d0342c' };
/** Part de PV restante et teinte : chiffres connus (MJ, personnage partagé), sinon l'état en mots (sain, blessé…). */
export function hpRing(c) {
  if (!c) return null;
  if (c.hpState === 'dead' || c.hpState === 'down') return { pct: 0, tone: 'bad', down: true, dead: c.hpState === 'dead' };
  const max = Number(c.hp?.max), cur = Number(c.hp?.current);
  if (max > 0 && Number.isFinite(cur)) {
    const pct = Math.max(0, Math.min(1, cur / max));
    return { pct, tone: pct <= 0 ? 'bad' : pct <= 0.5 ? 'warn' : 'ok', down: pct <= 0 };
  }
  const by = { healthy: [1, 'ok'], hurt: [0.75, 'hurt'], bloodied: [0.4, 'warn'] }[c.hpState];
  return by ? { pct: by[0], tone: by[1] } : null;
}

/**
 * Nom court sous un jeton (lisible sans chevaucher ses voisins) : « Tobin « Lefty » Sinistrel » → « Tobin »,
 * « Goblin Warrior 2 » → « Goblin 2 » ; au plus 12 signes.
 */
export function shortName(name, max = 12) {
  const s = String(name || '').trim();
  if (s.length <= max) return s;
  const n = s.match(/\s(\d+)\s*$/);
  const first = s.split(/\s+/)[0] || s;
  const out = n ? `${first} ${n[1]}` : first;
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/**
 * Visage d'un jeton, pour un SVG de viewBox 0 0 100 100 (overflow visible : nom et anneau débordent).
 * o : { hp (hpRing), conds (nombre d'états), condPath (pictogramme 24 × 24 du premier état), turn, hidden, sel, name (afficher
 * le nom dessous), nameSize }.
 */
export function tokenFace(t, o = {}) {
  const col = tokenColor(t);
  const out = [];
  if (o.turn) out.push('<circle class="ct-tok-turn" cx="50" cy="50" r="58" fill="none" stroke="#f5b400" stroke-width="9"/>');
  if (o.sel) out.push('<circle cx="50" cy="50" r="58" fill="none" stroke="#1a73e8" stroke-width="7" stroke-dasharray="14 7"/>');
  out.push(`<circle cx="50" cy="50" r="48" fill="#111" opacity="${o.hidden ? 0.25 : 0.55}"/>`);
  out.push(`<circle cx="50" cy="50" r="44" fill="${col}" stroke="#fff" stroke-width="5"${o.hidden ? ' stroke-dasharray="9 6" fill-opacity=".55"' : ''}/>`);
  const glyph = GLYPH[t.k] || (!t.name && t.k === 'marker' ? 'star' : '');
  if (glyph && SYM_PATHS[glyph]) out.push(`<path d="${SYM_PATHS[glyph]}" transform="translate(22 22) scale(2.33)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
  else {
    const ini = initials(t.name);
    out.push(`<text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-weight="800" font-size="${ini.length > 2 ? 30 : 38}" fill="#fff">${escX(ini)}</text>`);
  }
  const hp = o.hp;
  if (hp && !hp.down) {
    const C = 2 * Math.PI * 44;
    out.push(`<circle cx="50" cy="50" r="44" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="7"/><circle cx="50" cy="50" r="44" fill="none" stroke="${TONE[hp.tone] || TONE.ok}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${f(C * hp.pct)} ${f(C)}" transform="rotate(-90 50 50)"/>`);
  }
  if (hp?.down) out.push(`<path d="M24 24L76 76M76 24L24 76" stroke="#fff" stroke-width="13" stroke-linecap="round"/><path d="M24 24L76 76M76 24L24 76" stroke="${hp.dead ? '#222' : TONE.bad}" stroke-width="7" stroke-linecap="round"/>`);
  if (o.conds) {
    out.push('<circle cx="86" cy="14" r="17" fill="#2b2b2b" stroke="#fff" stroke-width="3"/>');
    if (o.conds === 1 && o.condPath) out.push(`<path d="${o.condPath}" transform="translate(76 4) scale(.84)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
    else out.push(`<text x="86" y="15" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-weight="800" font-size="20" fill="#fff">${o.conds > 9 ? '9+' : o.conds}</text>`);
  }
  if (o.hidden) out.push('<circle cx="14" cy="86" r="15" fill="#2b2b2b" stroke="#fff" stroke-width="3"/><path d="M5 86q9-9 18 0q-9 9-18 0zM6 78l16 16" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>');
  if (o.name && t.name) {
    // taille du nom constante d'une taille de jeton à l'autre (un Grand n'a pas un nom deux fois plus gros)
    const fs = (o.nameSize || 24) / Math.max(0.5, SIZES[t.size] || 1);
    const txt = shortName(t.name);
    out.push(`<text x="50" y="${f(108 + fs * 0.75)}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="${fs}" fill="#fff" stroke="#000" stroke-width="${f(fs * 0.28)}" stroke-linejoin="round" paint-order="stroke">${escX(txt)}</text>`);
  }
  return out.join('');
}

/** Jetons en SVG (écran de table, export PNG) : un SVG imbriqué par jeton, au centre de sa case, à sa taille. */
export function tokensSvg(m, tokens, faceOf = () => ({})) {
  return (tokens || []).map((t) => {
    const d = tokenDiameter(m, t);
    return `<svg x="${f(t.x - d / 2)}" y="${f(t.y - d / 2)}" width="${f(d)}" height="${f(d)}" viewBox="0 0 100 100" overflow="visible">${tokenFace(t, faceOf(t))}</svg>`;
  }).join('');
}

/** Ordre de dessin : objets et marqueurs dessous, créatures ensuite, personnages des joueurs dessus. */
const DRAW_ORDER = { marker: 0, trap: 1, treasure: 1, object: 1, npc: 2, monster: 2, pc: 3 };
/**
 * Plateau pour l'export PNG (unités de carte : à poser dans le SVG de mapSvg) : gabarits puis jetons.
 * o.full : export du MJ (ou de l'auteur) sur sa vue complète → tous les jetons, les cachés marqués comme à l'écran, et
 *   o.face(t) (PV, états, tour en cours). Sinon export destiné aux joueurs → plateau projeté comme pour le groupe
 *   (shared/board.js projectBoard : jamais un jeton caché, d'un combattant caché ou, sauf personnage, sous le
 *   brouillard), sans PV ni états, noms des personnages seulement. o.mapData : data complète de la carte (brouillard) ;
 *   o.hiddenCombatants : identifiants des combattants cachés ; o.label(tpl) : étiquette d'un gabarit ; o.sight : vue du
 *   groupe (vision et lumière, lot 4 : { level, clock }).
 */
export function exportBoardSvg(m, board, o = {}) {
  if (!m || !board) return '';
  const b = o.full ? board : projectBoard(board, { full: false, mapData: o.mapData || null, hiddenCombatants: o.hiddenCombatants || null, sight: o.sight || null });
  const toks = [...(b.tokens || [])].sort((x, y) => (DRAW_ORDER[x.k] ?? 2) - (DRAW_ORDER[y.k] ?? 2));
  const face = o.full ? (t) => ({ name: t.k === 'pc', ...(o.face ? o.face(t) : {}), hidden: !!t.hidden, sel: false }) : (t) => ({ name: t.k === 'pc' });
  return `${templatesSvg(m, b.templates || [], { board: b, label: o.label })}${tokensSvg(m, toks, face)}`;
}

/** Contour d'un gabarit (unités de carte) : { circle: [x, y, r] } ou { d } (chemin). */
export function templateShape(m, tpl, board) {
  const k = stepOf(m) / ftOf(board);
  const L = Math.max(1, Number(tpl.size) || 0) * k;
  const a = ((Number(tpl.dir) || 0) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const P = (al, ac) => [tpl.x + ux * al - uy * ac, tpl.y + uy * al + ux * ac];
  const poly = (pts) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
  if (tpl.shape === 'sphere') return { circle: [tpl.x, tpl.y, L], tip: [tpl.x, tpl.y - L] };
  if (tpl.shape === 'cube') return { d: poly([P(0, -L / 2), P(L, -L / 2), P(L, L / 2), P(0, L / 2)]), tip: P(L, 0) };
  if (tpl.shape === 'line') { const w = (5 * k) / 2; return { d: poly([P(0, -w), P(L, -w), P(L, w), P(0, w)]), tip: P(L, 0) }; }
  return { d: poly([P(0, 0), P(L, -L / 2), P(L, L / 2)]), tip: P(L, 0) };
}
const TPL_COLOR = '#d9480f';
/**
 * Gabarits : cases touchées (teintées), contour, point d'origine et étiquette (taille). list : gabarits ; o : { board,
 * label(tpl) → texte, draft (gabarit en cours, en pointillés) }.
 */
export function templatesSvg(m, list, o = {}) {
  const S = m.cell;
  const one = (tpl, draft) => {
    const col = (tpl.color && /^#/.test(tpl.color)) ? tpl.color : TPL_COLOR;
    const cells = templateCells(m, tpl, o.board);
    const sh = templateShape(m, tpl, o.board);
    const outline = sh.circle ? `<circle cx="${f(sh.circle[0])}" cy="${f(sh.circle[1])}" r="${f(sh.circle[2])}"` : `<path d="${sh.d}"`;
    const lab = o.label ? o.label(tpl, cells.length) : '';
    const fs = S * 0.42;
    const [lx, ly] = sh.tip;
    return `<g class="ct-tpl${draft ? ' draft' : ''}" pointer-events="none">${cells.length ? `<path d="${cellsD(m, cells)}" fill="${col}" fill-opacity=".28" stroke="none"/>` : ''}
      ${outline} fill="none" stroke="${col}" stroke-width="${f(S * 0.07)}"${draft ? ` stroke-dasharray="${f(S * 0.2)} ${f(S * 0.12)}"` : ''}/>
      <circle cx="${f(tpl.x)}" cy="${f(tpl.y)}" r="${f(S * 0.12)}" fill="${col}" stroke="#fff" stroke-width="${f(S * 0.04)}"/>
      ${lab ? `<text x="${f(lx)}" y="${f(ly - S * 0.2)}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="${f(fs)}" fill="#fff" stroke="${col}" stroke-width="${f(fs * 0.3)}" stroke-linejoin="round" paint-order="stroke">${escX(lab)}</text>` : ''}</g>`;
  };
  return [...(list || []).map((t) => one(t, false)), ...(o.draft ? [one(o.draft, true)] : [])].join('');
}

/** Règle de mesure : de la case a à la case b (centres), cases d'arrivée et de départ marquées, texte au bout. */
export function rulerSvg(m, a, b, text) {
  if (a == null || b == null || a < 0 || b < 0) return '';
  const S = m.cell;
  const [x0, y0] = cellCenter(m, a), [x1, y1] = cellCenter(m, b);
  const fs = S * 0.46;
  const up = y1 <= y0 ? -1 : 1;
  const tx = x1, ty = y1 + up * S * 0.85;
  const w = Math.max(S * 1.2, String(text).length * fs * 0.56 + S * 0.4);
  return `<g class="ct-ruler" pointer-events="none"><path d="${cellsD(m, a === b ? [a] : [a, b])}" fill="#1a73e8" fill-opacity=".22" stroke="#1a73e8" stroke-width="${f(S * 0.05)}"/>
    <path d="M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}" stroke="#fff" stroke-width="${f(S * 0.16)}" stroke-linecap="round"/><path d="M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}" stroke="#1a73e8" stroke-width="${f(S * 0.08)}" stroke-linecap="round" stroke-dasharray="${f(S * 0.25)} ${f(S * 0.12)}"/>
    <circle cx="${f(x0)}" cy="${f(y0)}" r="${f(S * 0.13)}" fill="#1a73e8" stroke="#fff" stroke-width="${f(S * 0.04)}"/><circle cx="${f(x1)}" cy="${f(y1)}" r="${f(S * 0.13)}" fill="#1a73e8" stroke="#fff" stroke-width="${f(S * 0.04)}"/>
    ${text ? `<rect x="${f(tx - w / 2)}" y="${f(ty - fs * 0.8)}" width="${f(w)}" height="${f(fs * 1.6)}" rx="${f(fs * 0.4)}" fill="#1a73e8" stroke="#fff" stroke-width="${f(S * 0.04)}"/><text x="${f(tx)}" y="${f(ty)}" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-weight="800" font-size="${f(fs)}" fill="#fff">${escX(text)}</text>` : ''}</g>`;
}

/** Boîte englobante (unités de carte) des jetons, avec une marge d'une case ; null sans jeton. */
export function tokensBox(m, tokens) {
  if (!tokens?.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of tokens) { const r = tokenDiameter(m, t) / 2; x0 = Math.min(x0, t.x - r); y0 = Math.min(y0, t.y - r); x1 = Math.max(x1, t.x + r); y1 = Math.max(y1, t.y + r); }
  return { x0, y0, x1, y1 };
}
