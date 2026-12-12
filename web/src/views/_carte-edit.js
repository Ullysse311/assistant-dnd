/* Cartes (chantier D) : éditeur de la carte quadrillée (MJ ou auteur) — pinceaux, pièces, étiquettes, symboles, gomme,
   brouillard (révéler, cacher, toute une salle), annuler / refaire, enregistrement automatique (avec fusion sur conflit),
   2.2 : sélection d'un élément (étiquette, symbole, salle, zone peinte) pour le déplacer, le modifier ou le supprimer
   seul, gomme des éléments ou des cases, historique unique (dessin et repères), générer à nouveau en gardant les ajouts,
   conversion cases carrées ↔ hexagones, deux palettes (souterrain, extérieur) pour toute forme de case,
   image masquée pour les joueurs quand le brouillard couvre une image importée, export PNG, générateur et calage de la
   grille sur une image. Tout le dessin vient de _carte-render.js ; la donnée de shared/mapdata.js. */
import { decodeMap, encodeMap, cellAt, cellCenter, cellCorners, cellDistance, neighbors, gridInfo, gridCover, SQ, HEX, FEAT, featChar, featMask, isWalk, isTerrain, LIMITS, rleEncode, rleDecode, UNKNOWN,
  PALS, palOf, blankCode, roomAt, roomCells, floodSame, fillAround, cellsBox, shiftCell, convertModel } from '../../../shared/mapdata.js';
import { generate, randomSeed, GEN_SIZES, regenMerge, defaultGrid } from '../../../shared/mapgen.js';
import { TAILLES_VILLE, EAUX_VILLE, ENCEINTES_VILLE } from '../../../shared/ville.js'; // 4.0 (lieux-ville)
import { getLang } from '../core/i18n.js';
import { newRoomId } from '../../../shared/rooms.js';
// 4.0 (plans-lieux) : plan d'un bâtiment (murs fins, portes, mobilier, sols)
import { emptyPlan, edgeNear, edgesAlong, vertexNear, hIndex, vIndex, itemAt, itemBox, itemCells, MOBILIER, PLAN_LIMITS, isDoorCode, solCode } from '../../../shared/plan.js';
import { mapSvg, SVG_RULES, CT_VARS } from './_carte-render.js';
import { encreActive } from './_carte-encre.js';
import { bandeauExport } from './_carte-habillage.js';
import { varsEncre } from '../../../shared/encres.js';
import { esc } from '../core/util.js';

// ------------------------------------------------------------ outils
// Palettes : souterrain (sol, murs…) et extérieur (terrains, routes, villages), proposées pour toute forme de case (2.2).
export const DUNGEON_TOOLS = [
  { id: 'floor', code: SQ.floor, kind: 'paint' }, { id: 'wall', code: SQ.rock, kind: 'paint' }, { id: 'door', code: SQ.door, kind: 'paint' },
  { id: 'water', code: SQ.water, kind: 'paint' }, { id: 'rough', code: SQ.rough, kind: 'paint' }, { id: 'stairs', code: SQ.stairs, kind: 'paint' },
  { id: 'room', kind: 'drag' },
];
export const TERRAIN_TOOLS = [
  ...['plain', 'forest', 'hills', 'mountain', 'water', 'swamp'].map((t) => ({ id: `t-${HEX[t]}`, code: HEX[t], kind: 'paint', terrain: t })),
  { id: 'road', kind: 'paint' }, { id: 'village', kind: 'tap' },
];
export const SELECT_TOOL = { id: 'select', kind: 'select' };
/**
 * 4.0 (plans-lieux) : palette « Bâtiment » (cases carrées) — mur fin (trait de coin en coin ; toucher une arête la
 * bascule), porte ou fenêtre (toucher une arête), pièce (rectangle de murs fins, sol et pièce nommée), mobilier (toucher
 * une case), sol (pinceau), gomme du plan.
 */
export const PLAN_TOOLS = [
  { id: 'p-wall', kind: 'paint', plan: 'wall' }, { id: 'p-door', kind: 'tap', plan: 'door' }, { id: 'p-room', kind: 'drag', plan: 'room' },
  { id: 'p-item', kind: 'tap', plan: 'item' }, { id: 'p-sol', kind: 'paint', plan: 'sol' }, { id: 'p-erase', kind: 'paint', plan: 'erase' },
];
/** Ouvertures proposées par l'outil « porte » (lettres de shared/plan.js). */
export const OPENINGS = ['d', 'o', 'l', 's', 'n'];
export const UI_PALS = ['dungeon', 'terrain', 'plan'];
const COMMON_TOOLS = [{ id: 'label', kind: 'tap' }, { id: 'symbol', kind: 'tap' }, { id: 'erase', kind: 'paint' }];
// anciens noms (2.0 – 2.1) : les deux listes de la forme de case
export const SQ_TOOLS = [SELECT_TOOL, ...DUNGEON_TOOLS, ...COMMON_TOOLS];
export const HEX_TOOLS = [SELECT_TOOL, ...TERRAIN_TOOLS, ...COMMON_TOOLS];
export const FOG_TOOLS = [{ id: 'reveal', kind: 'paint' }, { id: 'hide', kind: 'paint' }, { id: 'area', kind: 'tap' }];
/** Palette affichée : choix de la personne (pal), sinon celle de la carte (grid.pal), sinon selon la forme des cases. Le
    bâtiment (4.0) n'est proposé que pour les cases carrées. */
export const palette = (m, pal) => (pal === 'plan' && m?.kind === 'square' ? 'plan' : PALS.includes(pal) ? pal : palOf(m));
export const toolsFor = (m, mode, pal) => {
  if (mode === 'fog') return FOG_TOOLS;
  const p = palette(m, pal);
  return p === 'plan' ? [SELECT_TOOL, ...PLAN_TOOLS, ...COMMON_TOOLS] : [SELECT_TOOL, ...(p === 'terrain' ? TERRAIN_TOOLS : DUNGEON_TOOLS), ...COMMON_TOOLS];
};
/** Outil par son identifiant (toutes palettes : un outil choisi reste valable si la palette change). */
export const toolDef = (m, mode, id) => (mode === 'fog' ? FOG_TOOLS : [SELECT_TOOL, ...DUNGEON_TOOLS, ...TERRAIN_TOOLS, ...COMMON_TOOLS, ...(m?.kind === 'square' ? PLAN_TOOLS : [])]).find((t) => t.id === id) || null;
/** Outil de départ : « Sélectionner » (un doigt déplace la carte et choisit un élément : rien n'est peint par mégarde). */
export const defaultTool = (m, mode) => (mode === 'fog' ? 'reveal' : 'select');

// ------------------------------------------------------------ état de l'éditeur (par carte)
const EDS = new Map();
const newEd = (map, m, extra = {}) => ({ id: map.id, m, version: map.version, data: map.data, undo: [], redo: [], dirty: false, saving: false, timer: null, err: '', revealedSince: 0, maskDirty: false, announce: false, oldMask: null, st: null, savedAt: null, sel: null, ...extra });
/** Éditeur d'une carte (créé depuis sa data complète). */
export function editorOf(map) {
  let ed = EDS.get(map.id);
  if (!ed) {
    const m = decodeMap(map.data);
    ed = newEd(map, m, { ann: annOf(map.data, m) });
    EDS.set(map.id, ed);
  }
  return ed;
}
/**
 * La carte a changé sur le serveur (autre MJ, autre appareil) pendant que l'éditeur dormait sans modification en
 * attente : il reprend la version du serveur, en gardant son historique (annuler reste possible).
 */
export function syncEditor(ed, map) {
  if (!ed || !map || ed.dirty || ed.saving || ed.st || !(map.version > ed.version) || !map.data?.grid) return false;
  try { const m = decodeMap(map.data); Object.assign(ed.m, m); } catch (e) { return false; }
  ed.version = map.version; ed.data = map.data; ed.ann = annOf(map.data, ed.m);
  if (ed.sel && !selection(ed)) ed.sel = null;
  return true;
}
/**
 * Cases révélées au moment de la dernière annonce à la table (data.fog.ann, RLE de « r »/« h », réservé à l'auteur et au
 * MJ : jamais transmis aux joueurs), ou null si la table n'a jamais été prévenue (QA MJ-14).
 */
function annOf(data, m) {
  const a = data?.fog?.ann;
  if (!a || !m?.n) return null;
  try { const s = rleDecode(a, m.n, 'rh'); return s.length === m.n ? s : null; } catch (e) { return null; }
}
/**
 * Cases révélées que la table n'a pas encore été prévenue de voir : depuis la dernière annonce, ou toutes celles qui
 * sont révélées si elle n'a jamais été prévenue (carte publiée après coup, QA MJ-14).
 */
export function unannounced(ed) {
  const m = ed?.m;
  if (!m?.fogOn || !m.rev) return 0;
  const ann = ed.ann && ed.ann.length === m.n ? ed.ann : null;
  let n = 0;
  for (let i = 0; i < m.n; i++) if (m.rev[i] === 'r' && (!ann || ann[i] !== 'r')) n++;
  return n;
}
export const peekEditor = (id) => EDS.get(id) || null;
/** Éditeur créé à partir d'un modèle neuf (première grille posée sur une carte). */
export function editorFromModel(map, m) {
  dropEditor(map.id);
  const ed = newEd(map, m, { dirty: true, maskDirty: !!(m.image && m.fogOn) });
  EDS.set(map.id, ed);
  return ed;
}
export function dropEditor(id) { const ed = EDS.get(id); if (ed) clearTimeout(ed.timer); EDS.delete(id); }
const snap = (m) => ({ kind: m.kind, cols: m.cols, rows: m.rows, n: m.n, cell: m.cell, orient: m.orient, ox: m.ox, oy: m.oy, pal: m.pal, width: m.width, height: m.height, cells: m.cells, feat: m.feat, rev: m.rev, fogOn: m.fogOn, labels: m.labels, symbols: m.symbols, rooms: m.rooms, notes: m.notes, gen: m.gen, plan: m.plan });

// ------------------------------------------------------------ historique : annuler / rétablir
// Une seule pile par carte pour TOUT ce qu'on y fait : états du dessin (instantanés du modèle) et opérations sur le
// serveur (repères, plus tard jetons) qui portent leurs propres fonctions undo() / redo() (asynchrones).
const HMAX = 80;
const pushUndo = (ed, item) => { ed.undo.push(item); if (ed.undo.length > HMAX) ed.undo.shift(); ed.redo = []; };
/** Enregistre l'état actuel dans la pile « annuler » (avant une modification du dessin). */
export function checkpoint(ed) { pushUndo(ed, snap(ed.m)); }
/** Opération faite hors du dessin (repère déplacé, supprimé…) : annulable comme le reste. op : { label, undo(), redo() }. */
export function pushOp(ed, op) { pushUndo(ed, { op: true, ...op }); }
const restore = (ed, s) => { const rev0 = ed.m.rev; Object.assign(ed.m, s); if (ed.m.rev !== rev0) ed.maskDirty = true; else ed.maskDirty = ed.maskDirty || false; if (ed.sel && !selection(ed)) ed.sel = null; };
/**
 * Annule la dernière action. Renvoie true (dessin : à enregistrer), 'op' (opération du serveur lancée : ed.pending
 * est sa promesse) ou false (rien à annuler).
 */
export function undo(ed) {
  const it = ed.undo.pop();
  if (!it) return false;
  if (it.op) { ed.redo.push(it); ed.pending = Promise.resolve().then(() => it.undo()); return 'op'; }
  ed.redo.push(snap(ed.m)); restore(ed, it); ed.maskDirty = true; return true;
}
export function redo(ed) {
  const it = ed.redo.pop();
  if (!it) return false;
  if (it.op) { ed.undo.push(it); ed.pending = Promise.resolve().then(() => it.redo()); return 'op'; }
  ed.undo.push(snap(ed.m)); restore(ed, it); ed.maskDirty = true; return true;
}
/** Libellés des prochaines actions annulable et rétablissable (bulles des boutons). */
export const historyLabels = (ed) => ({ undo: ed?.undo.at(-1)?.label || '', redo: ed?.redo.at(-1)?.label || '' });

// ------------------------------------------------------------ géométrie de l'outil
/** Case sous un point relatif (0..1). */
export const cellOfPoint = (m, pt) => cellAt(m, pt.x * m.width, pt.y * m.height);
/** Cases couvertes par le pinceau (rayon brush - 1). */
export function brushCells(m, i, brush = 1) {
  const r = Math.max(0, Math.min(3, (brush | 0) - 1));
  if (!r) return [i];
  const out = [i], seen = new Set(out);
  for (let k = 0; k < out.length; k++) for (const j of neighbors(m, out[k], true)) if (!seen.has(j) && cellDistance(m, i, j) <= r) { seen.add(j); out.push(j); }
  return out;
}
/** Cases traversées entre deux points relatifs (le trait ne saute pas de case). */
function cellsAlong(m, a, b) {
  const ax = a.x * m.width, ay = a.y * m.height, bx = b.x * m.width, by = b.y * m.height;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (m.cell * 0.35)));
  const out = [];
  for (let k = 0; k <= steps; k++) { const i = cellAt(m, ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps); if (i >= 0 && out[out.length - 1] !== i) out.push(i); }
  return out;
}
const inRooms = (m, j) => roomAt(m, j) >= 0;
/**
 * Zone « toute la salle » autour d'une case : la salle enregistrée, sinon le passage jusqu'aux portes (et sa bordure) ;
 * un terrain d'extérieur : la case et ses voisines (ce que la compagnie voit autour d'elle).
 */
export function areaCells(m, i) {
  const ch = m.cells[i];
  if (isTerrain(ch) || (palOf(m) === 'terrain' && !isWalk(ch))) return [i, ...neighbors(m, i, true)];
  const out = new Set();
  const k = roomAt(m, i);
  if (k >= 0) {
    const room = m.rooms[k];
    for (const j of roomCells(m, room)) { out.add(j); for (const n2 of neighbors(m, j, true)) out.add(n2); }
    return [...out];
  }
  if (!isWalk(ch)) return brushCells(m, i, 3);
  const q = [i]; const seen = new Set(q);
  for (let k2 = 0; k2 < q.length && q.length < 600; k2++) {
    const cur = q[k2];
    if (m.cells[cur] === SQ.door && cur !== i) continue; // une porte ferme la zone
    for (const j of neighbors(m, cur)) {
      if (seen.has(j) || !isWalk(m.cells[j])) continue;
      if (inRooms(m, j)) continue; // s'arrête au seuil d'une salle
      seen.add(j); q.push(j);
    }
  }
  for (const c of q) { out.add(c); for (const j of neighbors(m, c, true)) out.add(j); }
  return [...out];
}

// ------------------------------------------------------------ application d'un outil
function setAt(arr, i, ch) { if (arr[i] === ch) return false; arr[i] = ch; return true; }
const labelCell = (m, l) => cellAt(m, Number(l.x), Number(l.y));

/** Début d'un trait (outil « pinceau » ou « glisser »). o : { brush, erase: 'items'|'cells' }. */
export function strokeStart(ed, tool, pt, o = {}) {
  const m = ed.m;
  const i = cellOfPoint(m, pt);
  if (tool.plan) return planStrokeStart(ed, tool, pt, o, i);
  ed.st = { before: snap(m), cells: m.cells.split(''), feat: m.feat ? m.feat.split('') : null, rev: m.rev.split(''), last: pt, from: i, to: i, changed: false, road: null, labels: m.labels, symbols: m.symbols, erase: o.erase === 'cells' ? 'cells' : 'items' };
  if (tool.id === 'road' && i >= 0) {
    if (!ed.st.feat || ed.st.feat.length !== m.n) ed.st.feat = 'a'.repeat(m.n).split('');
    ed.st.road = !(featMask(ed.st.feat[i]) & FEAT.road);
  }
  if (tool.kind === 'paint' && i >= 0) paintCells(ed, tool, brushCells(m, i, o.brush));
  return i;
}
export function strokeMove(ed, tool, pt, o = {}) {
  const st = ed.st;
  if (!st) return;
  const m = ed.m;
  if (tool.kind === 'drag') { const i = cellOfPoint(m, pt); if (i >= 0) st.to = i; st.last = pt; return; }
  if (tool.plan) { planStrokeMove(ed, tool, pt, o); return; }
  const along = cellsAlong(m, st.last, pt);
  st.last = pt;
  const all = new Set();
  for (const i of along) for (const j of brushCells(m, i, o.brush)) all.add(j);
  if (all.size) paintCells(ed, tool, [...all]);
}
/** Fin du trait : vrai si la carte a changé (une étape d'annulation est alors posée). */
export function strokeEnd(ed, tool) {
  const st = ed.st;
  if (!st) return false;
  if (tool.kind === 'drag' && tool.id === 'room' && st.from >= 0 && st.to >= 0) carveRoom(ed, st.from, st.to);
  if (tool.plan) planStrokeEnd(ed, tool);
  ed.st = null;
  if (!st.changed) return false;
  pushUndo(ed, st.before);
  return true;
}
export function strokeCancel(ed) { if (!ed.st) return; Object.assign(ed.m, ed.st.before); ed.st = null; }

function paintCells(ed, tool, list) {
  const m = ed.m, st = ed.st;
  let ch = false;
  const set = new Set(list.filter((i) => i >= 0 && i < m.n));
  if (tool.id === 'erase' && st.erase === 'items') {
    // gomme des éléments : symboles et étiquettes sous le pinceau ; le dessin (sol, terrain) n'est jamais touché
    const syms = m.symbols.filter((s) => !set.has(s.i));
    if (syms.length !== m.symbols.length) { m.symbols = syms; ch = true; }
    const labs = m.labels.filter((l) => !set.has(labelCell(m, l)));
    if (labs.length !== m.labels.length) { m.labels = labs; ch = true; }
    if (ch) st.changed = true;
    return;
  }
  for (const i of set) {
    if (tool.id === 'reveal') { if (setAt(st.rev, i, 'r')) { ch = true; ed.revealedSince++; } } else if (tool.id === 'hide') ch = setAt(st.rev, i, 'h') || ch;
    else if (tool.id === 'road') { const cur = featMask(st.feat[i]); const nx = st.road ? cur | FEAT.road : cur & ~FEAT.road; ch = setAt(st.feat, i, featChar(nx)) || ch; } else if (tool.id === 'erase') {
      // gomme des cases : le dessin redevient vide (roche d'un souterrain, sans terrain dehors), routes et villages compris
      ch = setAt(st.cells, i, blankCode(m)) || ch;
      if (st.feat) ch = setAt(st.feat, i, 'a') || ch;
    } else if (tool.code) ch = setAt(st.cells, i, tool.code) || ch;
  }
  if (ch) {
    st.changed = true;
    m.cells = st.cells.join('');
    if (st.feat) m.feat = st.feat.join('');
    m.rev = st.rev.join('');
    if (tool.id === 'reveal' || tool.id === 'hide') ed.maskDirty = true;
  }
}
function carveRoom(ed, a, b) {
  const m = ed.m, st = ed.st;
  const c0 = a % m.cols, r0 = (a - c0) / m.cols, c1 = b % m.cols, r1 = (b - c1) / m.cols;
  const x = Math.min(c0, c1), y = Math.min(r0, r1), w = Math.abs(c1 - c0) + 1, h = Math.abs(r1 - r0) + 1;
  const inside = new Set(roomCells(m, { x, y, w, h }));
  for (const i of inside) if (!isWalk(st.cells[i])) st.cells[i] = SQ.floor;
  // bordure : la roche autour (les passages qui y arrivent restent ouverts)
  for (const i of inside) for (const j of neighbors(m, i, true)) if (!inside.has(j) && !isWalk(st.cells[j])) st.cells[j] = SQ.rock;
  m.cells = st.cells.join('');
  if ((m.rooms || []).length < LIMITS.rooms) m.rooms = [...(m.rooms || []), { x, y, w, h }];
  st.changed = true;
}
/** Outil « toucher » sur une case : village (bascule), salle à révéler. Renvoie vrai si la carte a changé. */
export function tapCell(ed, toolId, i) {
  const m = ed.m;
  if (i < 0 || i >= m.n) return false;
  checkpoint(ed);
  if (toolId === 'village') {
    const f = (m.feat && m.feat.length === m.n ? m.feat : 'a'.repeat(m.n)).split('');
    f[i] = featChar(featMask(f[i]) ^ FEAT.village);
    m.feat = f.join('');
    return true;
  }
  if (toolId === 'area') {
    const rev = m.rev.split('');
    let n = 0;
    for (const j of areaCells(m, i)) if (rev[j] !== 'r') { rev[j] = 'r'; n++; }
    if (!n) { ed.undo.pop(); return false; }
    m.rev = rev.join('');
    ed.revealedSince += n;
    ed.maskDirty = true;
    return true;
  }
  ed.undo.pop();
  return false;
}
/** Toute la carte révélée (true) ou cachée (false). */
export function revealAll(ed, on) {
  checkpoint(ed);
  const m = ed.m;
  if (on) ed.revealedSince += [...m.rev].filter((c) => c !== 'r').length;
  m.rev = (on ? 'r' : 'h').repeat(m.n);
  ed.maskDirty = true;
}
/** Bascule le brouillard (activé : tout caché au départ). */
export function setFog(ed, on) {
  checkpoint(ed);
  ed.m.fogOn = !!on;
  ed.m.rev = (on ? 'h' : 'r').repeat(ed.m.n);
  ed.maskDirty = true;
}
let seq = 0;
export const newSmallId = (p) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`.slice(0, 20);
/** Étiquette la plus proche d'un point (unités de carte), à moins d'une case. */
export function labelNear(m, x, y) {
  let best = null, bd = m.cell * 0.9;
  for (const l of m.labels) { const d = Math.hypot(l.x - x, l.y - y); if (d < bd) { bd = d; best = l; } }
  return best;
}
export function putLabel(ed, label) {
  checkpoint(ed);
  const m = ed.m;
  // une étiquette modifiée est remplacée entière (une étiquette rendue publique perd sa marque « secret »)
  m.labels = label.remove ? m.labels.filter((l) => l.id !== label.id) : m.labels.some((l) => l.id === label.id) ? m.labels.map((l) => (l.id === label.id ? { ...label } : l)) : [...m.labels, label].slice(0, LIMITS.labels);
  if (label.remove && ed.sel?.t === 'label' && ed.sel.id === label.id) ed.sel = null;
}
export function toggleSymbol(ed, i, s, gm) {
  checkpoint(ed);
  const m = ed.m;
  const had = m.symbols.find((x) => x.i === i && x.s === s);
  m.symbols = had ? m.symbols.filter((x) => x !== had) : [...m.symbols, { id: newSmallId('s'), i, s, ...(gm ? { gm: true } : {}) }].slice(0, LIMITS.symbols);
  return !had;
}
export function setNote(ed, i, text) {
  checkpoint(ed);
  const notes = { ...(ed.m.notes || {}) };
  if (text && text.trim()) notes[i] = text.slice(0, LIMITS.noteLen); else delete notes[i];
  ed.m.notes = notes;
}
/**
 * Fiche d'une salle (2.5, M6) : nom, description, texte à lire, rencontre liée, trésor (shared/rooms.js), bornés comme
 * le vérifie le serveur. Un identifiant stable est posé à la première fiche (pièges et écran de table le désignent).
 * Annulable comme le reste. Renvoie l'identifiant de la salle (null si elle n'existe pas).
 */
export function setRoom(ed, k, patch = {}) {
  const r = (ed.m.rooms || [])[k];
  if (!r) return null;
  roomIdOf(ed, k); // avant l'instantané : « annuler » la fiche garde l'identifiant (les pièges posés y restent)
  checkpoint(ed);
  const max = { name: LIMITS.roomName, note: LIMITS.roomText, read: LIMITS.roomText, loot: LIMITS.roomLoot, enc: LIMITS.idLen };
  const next = { ...r };
  for (const key of Object.keys(max)) {
    if (!(key in patch)) continue;
    const v = String(patch[key] ?? '').replace(/\r\n/g, '\n').slice(0, max[key]);
    if (v.trim()) next[key] = key === 'name' ? v.trim() : v; else delete next[key];
  }
  ed.m.rooms = ed.m.rooms.map((x, j) => (j === k ? next : x));
  return next.id;
}
/** Identifiant stable d'une salle, posé au besoin (sans entrée d'historique : un piège ou l'écran la désigne par lui). */
export function roomIdOf(ed, k) {
  const r = (ed.m.rooms || [])[k];
  if (!r) return null;
  if (!r.id) r.id = newRoomId(ed.m.rooms); // en place : les instantanés « annuler » gardent le même identifiant
  return r.id;
}
/** Révèle une salle (ses cases et leur bordure, comme l'outil « toute la salle »). Annulable. Renvoie le nombre de cases. */
export function revealRoom(ed, k) {
  const m = ed.m;
  const room = (m.rooms || [])[k];
  if (!room || !m.fogOn) return 0;
  const rev = m.rev.split('');
  let n = 0;
  for (const j of roomCells(m, room)) for (const c of [j, ...neighbors(m, j, true)]) if (rev[c] !== 'r') { rev[c] = 'r'; n++; }
  if (!n) return 0;
  checkpoint(ed);
  m.rev = rev.join('');
  ed.revealedSince += n;
  ed.maskDirty = true;
  return n;
}
export function setRevealed(ed, i, on) {
  checkpoint(ed);
  const rev = ed.m.rev.split(''); rev[i] = on ? 'r' : 'h'; ed.m.rev = rev.join('');
  if (on) ed.revealedSince++;
  ed.maskDirty = true;
}

// ------------------------------------------------------------ sélection d'un élément (2.2)
// ed.sel : { t: 'label'|'symbol', id } | { t: 'room', k } | { t: 'zone', i (une case de la zone), code }.
const LABEL_SIZE = { 1: 0.55, 2: 0.85, 3: 1.25 };
/** Boîte d'une étiquette (unités de carte), pour la toucher et l'encadrer. */
export function labelBox(m, l) {
  const fs = m.cell * (LABEL_SIZE[l.size] || LABEL_SIZE[2]);
  const w = Math.max(fs, fs * 0.56 * String(l.text || '').length) + m.cell * 0.3, h = fs * 1.15 + m.cell * 0.2;
  return { x: l.x - w / 2, y: l.y - h / 2, w, h };
}
/** Élément sous un point (unités de carte) : étiquette, symbole, salle (son sol), puis zone peinte ; null sur du vide. */
export function pickAt(m, x, y, { gm = true } = {}) {
  const i = cellAt(m, x, y);
  const syms = i >= 0 ? m.symbols.filter((s) => s.i === i && (gm || !s.gm)) : [];
  for (let k = m.labels.length - 1; k >= 0; k--) {
    const l = m.labels[k];
    if (l.gm && !gm) continue;
    const b = labelBox(m, l);
    // un texte long déborde sur les cases voisines : un symbole posé là reste choisissable
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && !(syms.length && labelCell(m, l) !== i)) return { t: 'label', id: l.id };
  }
  if (i < 0) return null;
  if (syms.length) return { t: 'symbol', id: syms[syms.length - 1].id };
  // 4.0 (plans-lieux) : un objet du plan (le dernier posé)
  if (m.plan?.items?.length) { const c = i % m.cols; const q = itemAt(m.plan.items.filter((x) => gm || !x.gm), c, (i - c) / m.cols); if (q >= 0) return { t: 'pitem', id: m.plan.items.filter((x) => gm || !x.gm)[q].id }; }
  const k = roomAt(m, i);
  const ch = m.cells[i];
  const blank = ch === blankCode(m) || ch === SQ.empty || ch === UNKNOWN;
  // dans une salle : son sol choisit la salle ; ce qui y est peint (eau, éboulis…) choisit cette zone
  if (k >= 0 && (ch === SQ.floor || blank)) return { t: 'room', k };
  if (blank) return null;
  return { t: 'zone', i, code: ch };
}
/** Cases d'une zone peinte : même lettre, reliées ; un sol de souterrain s'arrête au seuil des salles (un couloir). */
export function zoneCells(m, i) {
  if (i < 0 || i >= m.n) return [];
  const ch = m.cells[i];
  if (ch !== SQ.floor || !(m.rooms || []).length) return floodSame(m, i);
  const out = [i]; const seen = new Set(out);
  for (let k = 0; k < out.length && out.length < 6000; k++) for (const j of neighbors(m, out[k])) if (!seen.has(j) && m.cells[j] === ch && !inRooms(m, j)) { seen.add(j); out.push(j); }
  return out;
}
/** La sélection encore valable, décrite : { t, item?, cells, cell (case de référence) } ; null si elle a disparu. */
export function selection(ed) {
  const m = ed?.m, s = ed?.sel;
  if (!m || !s) return null;
  if (s.t === 'label') { const l = m.labels.find((x) => x.id === s.id); return l ? { t: 'label', item: l, cells: [], cell: labelCell(m, l) } : null; }
  if (s.t === 'symbol') { const x = m.symbols.find((y) => y.id === s.id); return x ? { t: 'symbol', item: x, cells: [x.i], cell: x.i } : null; }
  if (s.t === 'room') { const r = (m.rooms || [])[s.k]; if (!r) return null; const cells = roomCells(m, r); return { t: 'room', item: r, cells, cell: cells[0] }; }
  if (s.t === 'zone') { if (m.cells[s.i] !== s.code) return null; const cells = zoneCells(m, s.i); return { t: 'zone', code: s.code, cells, cell: s.i }; }
  if (s.t === 'pitem') { const it = (m.plan?.items || []).find((x) => x.id === s.id); if (!it) return null; const cells = itemCells(m, it); return { t: 'pitem', item: it, cells, cell: cells[0] ?? -1 }; }
  return null;
}
export function select(ed, sel) { ed.sel = sel || null; return selection(ed); }

/** Déplace des cases (et ce qu'elles portent) du vecteur a → b ; les cases quittées prennent la lettre fill. */
function moveCells(m, cells, a, b, fill) {
  const dest = new Map();
  for (const i of cells) { const j = shiftCell(m, i, a, b); if (j < 0) return null; dest.set(i, j); }
  const C = m.cells.split(''), R = m.rev.split(''), F = m.feat && m.feat.length === m.n ? m.feat.split('') : null;
  const from = cells.map((i) => [i, C[i], R[i], F ? F[i] : 'a']);
  for (const i of cells) { C[i] = fill; if (F) F[i] = 'a'; }
  for (const [i, ch, rv, ft] of from) { const j = dest.get(i); C[j] = ch; R[j] = rv; if (F) F[j] = ft; }
  m.cells = C.join(''); m.rev = R.join(''); if (F) m.feat = F.join('');
  const src = new Set(cells);
  m.symbols = m.symbols.map((s) => (src.has(s.i) ? { ...s, i: dest.get(s.i) } : s));
  m.labels = m.labels.map((l) => {
    const i = labelCell(m, l);
    if (!src.has(i)) return l;
    const [x0, y0] = cellCenter(m, i), [x1, y1] = cellCenter(m, dest.get(i));
    return { ...l, x: Math.round((l.x + x1 - x0) * 10) / 10, y: Math.round((l.y + y1 - y0) * 10) / 10 };
  });
  const notes = {};
  for (const [k, v] of Object.entries(m.notes || {})) { const i = Number(k); notes[src.has(i) ? dest.get(i) : i] = v; }
  m.notes = notes;
  return dest;
}
/** Déplacement sans historique (le geste en cours pose une seule étape à la fin, voir beginDrag / endDrag). */
function moveSel(ed, { a, b, dx = 0, dy = 0 } = {}) {
  const sel = selection(ed);
  if (!sel) return false;
  const m = ed.m;
  if (sel.t === 'label') {
    if (!dx && !dy) return false;
    const x = Math.max(0, Math.min(m.width, sel.item.x + dx)), y = Math.max(0, Math.min(m.height, sel.item.y + dy));
    m.labels = m.labels.map((l) => (l.id === sel.item.id ? { ...l, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } : l));
    return true;
  }
  if (a == null || b == null || a === b || a < 0 || b < 0) return false;
  if (sel.t === 'symbol') {
    const j = shiftCell(m, sel.item.i, a, b);
    if (j < 0 || j === sel.item.i) return false;
    m.symbols = m.symbols.map((s) => (s.id === sel.item.id ? { ...s, i: j } : s));
    return true;
  }
  if (sel.t === 'pitem') {
    const ca = a % m.cols, cb = b % m.cols, dc = cb - ca, dr = (b - cb) / m.cols - (a - ca) / m.cols;
    const bx = itemBox(sel.item);
    const c = Math.max(0, Math.min(m.cols - bx.w, sel.item.c + dc)), r = Math.max(0, Math.min(m.rows - bx.h, sel.item.r + dr));
    if (c === sel.item.c && r === sel.item.r) return false;
    setPlan(m, { items: m.plan.items.map((x) => (x.id === sel.item.id ? { ...x, c, r } : x)) });
    return true;
  }
  const fill = sel.t === 'room' ? blankCode(m) : fillAround(m, sel.cells);
  const dest = moveCells(m, sel.cells, a, b, fill);
  if (!dest) return false;
  ed.maskDirty = true;
  if (sel.t === 'room') {
    const moved = cellsBox(m, [...dest.values()]);
    m.rooms = m.rooms.map((r, k) => (k === ed.sel.k ? { ...r, ...moved } : r)); // la fiche de la salle suit (2.5, M6)
    // la bordure de roche suit la salle (sinon le sol touche le vide)
    const C = m.cells.split(''); const inside = new Set(dest.values());
    for (const i of inside) for (const j of neighbors(m, i, true)) if (!inside.has(j) && C[j] === SQ.empty && !m.image) C[j] = SQ.rock;
    m.cells = C.join('');
  } else ed.sel = { ...ed.sel, i: dest.get(ed.sel.i) ?? ed.sel.i };
  return true;
}
/**
 * Déplace l'élément sélectionné. Étiquette : de (dx, dy) unités de carte ; symbole, salle, zone : de la case a à la
 * case b (forme gardée). Une étape d'annulation est posée ; renvoie vrai si quelque chose a bougé.
 */
export function moveSelection(ed, args) {
  const before = snap(ed.m);
  if (!moveSel(ed, args)) return false;
  pushUndo(ed, before);
  return true;
}
/** Geste de déplacement (doigt, souris) : une seule étape d'annulation pour tout le glissé. */
export function beginDrag(ed) { ed.drag = { before: snap(ed.m), moved: false }; }
export function dragTo(ed, args) { if (!ed.drag) beginDrag(ed); const ok = moveSel(ed, args); if (ok) ed.drag.moved = true; return ok; }
export function endDrag(ed) { const d = ed.drag; ed.drag = null; if (!d?.moved) return false; pushUndo(ed, d.before); return true; }
export function cancelDrag(ed) { const d = ed.drag; ed.drag = null; if (d?.moved) restore(ed, d.before); }
/** Le point (unités de carte) est-il sur l'élément sélectionné ? */
export function onSelection(ed, x, y) {
  const sel = selection(ed);
  if (!sel) return false;
  if (sel.t === 'label') { const b = labelBox(ed.m, sel.item); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }
  const i = cellAt(ed.m, x, y);
  return i >= 0 && sel.cells.includes(i);
}
/** Supprime l'élément sélectionné (une étape d'annulation). Salle : sol rendu à la roche ; zone : à ce qui l'entoure. */
export function deleteSelection(ed) {
  const sel = selection(ed);
  if (!sel) return false;
  const m = ed.m;
  checkpoint(ed);
  if (sel.t === 'label') m.labels = m.labels.filter((l) => l.id !== sel.item.id);
  else if (sel.t === 'symbol') m.symbols = m.symbols.filter((s) => s.id !== sel.item.id);
  else if (sel.t === 'pitem') setPlan(m, { items: m.plan.items.filter((x) => x.id !== sel.item.id) });
  else {
    const set = new Set(sel.cells);
    const fill = sel.t === 'room' ? blankCode(m) : fillAround(m, sel.cells);
    const C = m.cells.split('');
    const F = m.feat && m.feat.length === m.n ? m.feat.split('') : null;
    for (const i of set) { C[i] = fill; if (F && sel.t === 'room') F[i] = 'a'; }
    m.cells = C.join(''); if (F) m.feat = F.join('');
    m.symbols = m.symbols.filter((s) => !set.has(s.i));
    if (sel.t === 'room') {
      m.rooms = m.rooms.filter((r, k) => k !== ed.sel.k);
      m.labels = m.labels.filter((l) => !(l.gm && set.has(labelCell(m, l)))); // numéro de la salle
    }
  }
  ed.sel = null;
  return true;
}
/** Modifie un champ d'un symbole ou d'une étiquette (secret, type de symbole…) : une étape d'annulation. */
export function patchItem(ed, t, id, patch) {
  const m = ed.m;
  if (t === 'pitem') {
    if (!(m.plan?.items || []).some((x) => x.id === id)) return false;
    checkpoint(ed);
    setPlan(m, { items: m.plan.items.map((x) => { if (x.id !== id) return x; const y = { ...x, ...patch }; for (const k of ['gm', 'off', 'nom', 'to', 'rot']) if (!y[k]) delete y[k]; return fitItem(m, y); }) });
    return true;
  }
  const key = t === 'label' ? 'labels' : t === 'symbol' ? 'symbols' : null;
  if (!key || !m[key].some((x) => x.id === id)) return false;
  checkpoint(ed);
  m[key] = m[key].map((x) => { if (x.id !== id) return x; const y = { ...x, ...patch }; if (!y.gm) delete y.gm; return y; });
  return true;
}
/** Change la palette proposée (et retenue avec la carte). */
export function setPalette(ed, pal) {
  if (!PALS.includes(pal) || palOf(ed.m) === pal) return false;
  ed.m.pal = pal;
  return true;
}

// ------------------------------------------------------------ générer à nouveau, convertir
/** Nouvelle génération qui garde (ou non) les ajouts à la main (voir regenMerge). Une étape d'annulation. */
export function regenerate(ed, params, keep = 'items') {
  const next = generate(params);
  const { m, kept } = regenMerge(ed.m, next, keep);
  checkpoint(ed);
  Object.assign(ed.m, m);
  ed.sel = null;
  ed.maskDirty = true;
  return kept;
}
/** Aperçu d'une conversion (rien n'est modifié). */
export const convertPreview = (m, kind, orient = 'flat') => convertModel(m, kind, orient);
/** Convertit la carte en cases carrées ou en hexagones (voir convertModel). Une étape d'annulation. */
export function convert(ed, kind, orient = 'flat') {
  if (kind === ed.m.kind && (kind !== 'hex' || orient === ed.m.orient)) return false;
  const m = convertModel(ed.m, kind, orient);
  checkpoint(ed);
  Object.assign(ed.m, m);
  ed.sel = null;
  ed.maskDirty = true;
  return true;
}

// ------------------------------------------------------------ enregistrement
/** Data (champs de carte) d'un modèle hors éditeur. */
export const dataOfModel = (m) => ({ ...encodeMap(m), width: m.width, height: m.height, ...(m.gen ? { gen: m.gen } : {}) });
/** Data à enregistrer : la data complète du serveur + le modèle de l'éditeur. */
export function dataOf(ed) {
  const m = ed.m;
  const out = { ...(ed.data || {}), ...encodeMap(m), width: m.width, height: m.height };
  if (m.gen) out.gen = m.gen; else delete out.gen;
  // dernière annonce à la table (même grille seulement : une nouvelle grille repart de zéro)
  if (m.fogOn && out.fog && ed.ann && ed.ann.length === m.n) out.fog = { ...out.fog, ann: rleEncode(ed.ann) };
  return out;
}
/**
 * Enregistre (PATCH, fusion sur conflit : l'auteur garde sa carte), image masquée d'abord si besoin.
 * hooks : { patch(url, body), upload(file, vis), del(url), mapsKeyPatch(entry), assetUrl(id) }. Renvoie l'entrée.
 */
export async function saveEditor(ed, entry, hooks) {
  if (ed.saving) { ed.again = true; return null; }
  ed.saving = true; ed.err = '';
  const announce = ed.announce;
  const annRev = announce ? ed.m.rev : null;
  try {
    let data = dataOf(ed);
    if (announce && data.fog && ed.m.fogOn) data = { ...data, fog: { ...data.fog, ann: rleEncode(annRev) } };
    let newMask = null;
    if (ed.m.image && ed.m.fogOn && ed.maskDirty) {
      ed.maskDirty = false;
      const blob = await maskedImage(hooks.assetUrl(ed.m.image), ed.m);
      if (blob) { const a = await hooks.upload(blob, entry.visibility === 'group' ? 'group' : 'private'); newMask = a.id; }
      data = { ...data, playerImage: newMask };
    }
    let version = ed.version, res = null;
    for (let k = 0; k < 3 && !res; k++) {
      try { res = await hooks.patch({ data, ifVersion: version, ...(announce ? { announce: true } : {}) }); } catch (e) {
        if (e.status === 409 && e.current) { version = e.current.version; ed.data = { ...e.current.data, ...encodeMap(ed.m) }; data = { ...e.current.data, ...data }; continue; }
        throw e;
      }
    }
    if (!res) throw new Error('conflict');
    const old = ed.data?.playerImage;
    if (newMask && old && old !== newMask) hooks.del(old).catch(() => {});
    ed.version = res.version; ed.data = res.data; ed.dirty = false; ed.savedAt = Date.now();
    if (announce) { ed.announce = false; ed.revealedSince = 0; ed.ann = annRev; }
    hooks.mapsKeyPatch(res);
    return res;
  } catch (e) {
    ed.err = e.message || String(e);
    ed.dirty = true;
    throw e;
  } finally {
    ed.saving = false;
    if (ed.again) { ed.again = false; ed.dirty = true; }
  }
}

// ------------------------------------------------------------ images (canvas)
const loadImage = (src) => new Promise((res, rej) => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => rej(new Error('image')); im.src = src; });
const toBlob = (cv, type, q) => new Promise((res) => cv.toBlob((b) => res(b), type, q));
/**
 * Image masquée pour les joueurs : seules les cases révélées gardent l'image d'origine (le reste est uni). Calculée
 * dans le navigateur de l'auteur ; c'est la seule image que le serveur transmet aux joueurs. null : rien de révélé.
 */
export async function maskedImage(src, m) {
  if (!m.rev.includes('r')) return null;
  const im = await loadImage(src);
  const W = im.naturalWidth, H = im.naturalHeight;
  const k = Math.min(1, 3072 / Math.max(W, H));
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * k); cv.height = Math.round(H * k);
  const c2 = cv.getContext('2d');
  c2.fillStyle = '#8c8577';
  c2.fillRect(0, 0, cv.width, cv.height);
  const sx = cv.width / m.width, sy = cv.height / m.height;
  c2.save();
  c2.beginPath();
  for (let i = 0; i < m.n; i++) {
    if (m.rev[i] !== 'r') continue;
    const pts = cellCorners(m, i);
    c2.moveTo(pts[0][0] * sx, pts[0][1] * sy);
    for (let j = 1; j < pts.length; j++) c2.lineTo(pts[j][0] * sx, pts[j][1] * sy);
    c2.closePath();
  }
  c2.clip();
  c2.drawImage(im, 0, 0, cv.width, cv.height);
  c2.restore();
  let blob = await toBlob(cv, 'image/webp', 0.86);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(cv, 'image/jpeg', 0.86);
  return blob ? new File([blob], 'carte-joueurs.' + (blob.type === 'image/webp' ? 'webp' : 'jpg'), { type: blob.type }) : null;
}

/** Couleurs du thème résolues (pour un SVG autonome) : règles prêtes à embarquer. */
export function resolvedStyle(scope = document.body) {
  const probe = document.createElement('div');
  probe.className = 'ct-probe';
  scope.appendChild(probe);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const c2 = cv.getContext('2d', { willReadFrequently: true });
  const vars = [];
  for (const v of CT_VARS) {
    probe.style.color = `var(--ct-${v})`;
    const col = getComputedStyle(probe).color;
    c2.clearRect(0, 0, 1, 1); c2.fillStyle = '#000'; c2.fillStyle = col; c2.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c2.getImageData(0, 0, 1, 1).data;
    vars.push(`--ct-${v}:rgba(${r},${g},${b},${(a / 255).toFixed(3)})`);
  }
  const font = getComputedStyle(probe).getPropertyValue('--font-title') || 'Georgia, serif';
  probe.remove();
  return `svg{${vars.join(';')};--font-title:${font.trim() || 'Georgia, serif'}}${SVG_RULES}`;
}

// ------------------------------------------------------------ ressources intégrées à l'image exportée (finitions-c)
/* Une image SVG dessinée dans un canevas ne charge aucune ressource externe : un portrait de jeton (<image href>), le
   visuel d'un monstre ou un symbole d'un fichier (<use href="/icones/x.svg#i">) y restaient vides. Chacun est intégré à
   l'image avant le dessin : une image devient une adresse data:, un symbole est recopié dans l'image. */
const HREF_RE = /\s(?:xlink:)?href="([^"]+)"/g;
const deEntites = (u) => u.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** Élément d'identifiant id d'un document SVG (texte), sérialisé ; '' s'il n'y est pas. */
function elementParId(text, id) {
  if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const el = doc.querySelector(`[id="${id.replace(/["\\]/g, '')}"]`);
    return el ? new XMLSerializer().serializeToString(el) : '';
  }
  const re = new RegExp(`<(\\w+)\\b[^>]*\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?<\\/\\1>`);
  return re.exec(text)?.[0] || '';
}
/** Ressource de la même origine que la page : { text (SVG), url (adresse data:) }, ou null (autre origine, illisible). */
async function lireRessource(u) {
  try {
    const abs = new URL(u, location.href);
    if (abs.origin !== location.origin) return null;
    const r = await fetch(abs.href, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const b = await r.blob();
    const text = /svg/.test(b.type) ? await b.text() : null;
    const url = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => ok(null); fr.readAsDataURL(b); });
    return { text, url: /^data:image\//.test(url || '') ? url : null };
  } catch { return null; }
}
/**
 * Intègre à un SVG les ressources externes qu'il cite (href) : image → adresse data:, « fichier.svg#id » → élément
 * recopié dans les <defs> de l'image. Une ressource illisible est retirée (elle ne se dessinait pas). lire : lecteur
 * (u) → { text?, url? } | null (remplacé dans les tests).
 */
export async function integrerRessources(svg, lire = lireRessource) {
  const refs = [...new Set([...String(svg).matchAll(HREF_RE)].map((x) => x[1]).filter((u) => !u.startsWith('#') && !u.startsWith('data:')))];
  if (!refs.length) return svg;
  const defs = [], vers = new Map();
  for (const [k, u] of refs.entries()) {
    const [fichier, frag] = deEntites(u).split('#');
    let r = null;
    try { r = await lire(fichier); } catch { r = null; }
    if (frag) {
      const el = r?.text ? elementParId(r.text, frag) : '';
      const id = `gdg-ext-${k}`;
      if (el) { defs.push(el.replace(/\sid="[^"]*"/, ` id="${id}"`)); vers.set(u, `#${id}`); } else vers.set(u, null);
    } else vers.set(u, r?.url || null);
  }
  let out = String(svg).replace(HREF_RE, (all, u) => (!vers.has(u) ? all : vers.get(u) ? ` href="${vers.get(u)}"` : ''));
  if (defs.length) out = out.replace(/(<svg\b[^>]*>)/, `$1<defs>${defs.join('')}</defs>`);
  return out;
}

/**
 * Export PNG de ce que la personne voit (le MJ : sa vue ; un joueur : sa projection), repères visibles compris.
 * o : { title, imageUrl, pins: [{ x, y, title }], view, layer (SVG en unités de carte : jetons et gabarits du plateau) }.
 * Renvoie le Blob.
 */
export async function exportPng(m, o = {}) {
  const longest = Math.max(m.width, m.height);
  const k = Math.min(4096 / longest, Math.max(1, 2400 / longest));
  const W = Math.round(m.width * k), H = Math.round(m.height * k);
  // 4.0 (cartes-v4) : encre de l'apparence ; bandeau sous la carte (cartouche, légende, rose) : l'image se suffit
  const e = o.encre || encreActive();
  const bande = o.imageUrl ? null : bandeauExport(m, e, W, { titre: o.title || '', t: o.t, lang: o.lang, showGm: o.view !== 'player' });
  const HB = bande ? Math.round(bande.h) : 0;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H + HB;
  const c2 = cv.getContext('2d');
  if (o.imageUrl) { try { c2.drawImage(await loadImage(o.imageUrl), 0, 0, W, H); } catch (e2) { /* image absente : la grille seule */ } }
  const style = resolvedStyle();
  const pinMarks = (o.pins || []).map((p) => {
    const x = p.x * m.width, y = p.y * m.height, r = Math.max(m.cell * 0.32, longest / 160);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--ct-gm)" stroke="var(--ct-paper)" stroke-width="${r * 0.35}"/><text class="ct-label" x="${x}" y="${y - r * 2.1}" font-size="${r * 1.6}" stroke-width="${r * 0.35}">${esc(p.title)}</text>`;
  }).join('');
  // le bandeau d'abord (sous la carte) ; la carte en dernier
  if (bande) {
    const sb = await integrerRessources(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${HB}" viewBox="0 0 ${W} ${HB}" style="${varsEncre(e)}"><style>${style}</style>${bande.svg}</svg>`);
    const u2 = URL.createObjectURL(new Blob([sb], { type: 'image/svg+xml' }));
    try { c2.drawImage(await loadImage(u2), 0, H, W, HB); } catch { /* bandeau illisible : la carte seule */ } finally { URL.revokeObjectURL(u2); }
  }
  let svg = mapSvg(m, { key: 'png', view: o.view || 'full', overlay: !!o.imageUrl, style, encre: e, t: o.t, lang: o.lang, attrs: `xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"`, showGm: o.view !== 'player' });
  svg = svg.replace(/<\/svg>\s*$/, `${o.layer || ''}${pinMarks}</svg>`);
  // portraits des jetons, visuels, symboles cités par adresse : intégrés, sinon l'image les laisse vides (finitions-c)
  svg = await integrerRessources(svg);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try { c2.drawImage(await loadImage(url), 0, 0, W, H); } finally { URL.revokeObjectURL(url); }
  return toBlob(cv, 'image/png');
}

// ------------------------------------------------------------ feuilles : générateur, calage, étiquette
const DENSITY = [['0.25', 'low'], ['0.5', 'mid'], ['0.8', 'high']];
/**
 * Paramètres du générateur (formulaire) : HTML des champs. kinds : types proposés. v.grid : forme des cases ('square' ou
 * 'hex', défaut selon le type) : tous les types se génèrent dans les deux formes (2.2).
 */
export function genFieldsHtml(ctx, v, kinds) {
  const th = ctx.th;
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([val, label]) => `<label><input type="radio" name="${name}" value="${esc(val)}"${String(val) === String(cur) ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
  const grid = v.grid === 'hex' || v.grid === 'square' ? v.grid : defaultGrid(v.type);
  // 4.0 (lieux-ville) : une ville se choisit par sa taille, son eau et son enceinte (cases carrées de 3 m)
  if (v.type === 'town') {
    const typeSeg = kinds.length > 1 ? `<fieldset class="field full"><legend>${th('cartes.gen.type')}</legend>${seg('gtype', kinds.map((k) => [k, th('cartes.gen.' + k)]), v.type)}</fieldset>` : '<input type="hidden" name="gtype" value="town">';
    return `${typeSeg}
    <fieldset class="field full"><legend>${th('lv.gen.taille')}</legend>${seg('gtaille', TAILLES_VILLE.map((k) => [k, th('lv.taille.' + k)]), TAILLES_VILLE.includes(v.taille) ? v.taille : 'village')}</fieldset>
    <fieldset class="field"><legend>${th('lv.gen.eau')}</legend>${seg('geau', EAUX_VILLE.map((k) => [k, th('lv.eau.' + k)]), EAUX_VILLE.includes(v.eau) ? v.eau : 'auto')}</fieldset>
    <fieldset class="field"><legend>${th('lv.gen.enceinte')}</legend>${seg('gmur', ENCEINTES_VILLE.map((k) => [k, th('lv.enceinte.' + k)]), ENCEINTES_VILLE.includes(v.enceinte) ? v.enceinte : 'auto')}</fieldset>
    <fieldset class="field"><legend>${th('cartes.gen.density')}</legend>${seg('gdens', DENSITY.map(([val, k]) => [val, th('cartes.dens.' + k)]), v.density)}</fieldset>
    <div class="ct-seedrow full"><div class="field"><label for="ct-seed">${th('cartes.gen.seed')}</label><input id="ct-seed" name="gseed" maxlength="40" value="${esc(v.seed)}" autocomplete="off" spellcheck="false"><span class="hint">${th('cartes.gen.seedHint')}</span></div>
      <button type="button" class="btn" data-ct-reseed>${ctx.icon('dice')}<span>${th('cartes.gen.reseed')}</span></button></div>
    <p class="hint full">${th('lv.gen.lieuxHint')}</p>
    <div class="field full"><div class="ct-gen-prev" data-ct-prev aria-hidden="true"></div><p class="hint" data-ct-prevtxt aria-live="polite"></p></div>`;
  }
  return `${kinds.length > 1 ? `<fieldset class="field full"><legend>${th('cartes.gen.type')}</legend>${seg('gtype', kinds.map((k) => [k, th('cartes.gen.' + k)]), v.type)}</fieldset>` : `<input type="hidden" name="gtype" value="${esc(v.type)}">`}
    <fieldset class="field"><legend>${th('cartes.gen.grid')}</legend>${seg('ggrid', [['square', th('cartes.grid.square')], ['hex', th('cartes.grid.hex')]], grid)}</fieldset>
    <fieldset class="field" data-orient${grid === 'hex' ? '' : ' hidden'}><legend>${th('cartes.gen.orient')}</legend>${seg('gorient', [['flat', th('cartes.orient.flat')], ['pointy', th('cartes.orient.pointy')]], v.orient)}</fieldset>
    <fieldset class="field"><legend>${th('cartes.gen.size')}</legend>${seg('gsize', [['s', th('cartes.size.s')], ['m', th('cartes.size.m')], ['l', th('cartes.size.l')]], v.size)}</fieldset>
    <fieldset class="field"><legend>${th('cartes.gen.density')}</legend>${seg('gdens', DENSITY.map(([val, k]) => [val, th('cartes.dens.' + k)]), v.density)}</fieldset>
    <div class="ct-seedrow full"><div class="field"><label for="ct-seed">${th('cartes.gen.seed')}</label><input id="ct-seed" name="gseed" maxlength="40" value="${esc(v.seed)}" autocomplete="off" spellcheck="false"><span class="hint">${th('cartes.gen.seedHint')}</span></div>
      <button type="button" class="btn" data-ct-reseed>${ctx.icon('dice')}<span>${th('cartes.gen.reseed')}</span></button></div>
    <div class="field full"><div class="ct-gen-prev" data-ct-prev aria-hidden="true"></div><p class="hint" data-ct-prevtxt aria-live="polite"></p></div>`;
}
/** Lit les paramètres du générateur dans un formulaire. */
export function readGen(form) {
  const val = (n) => form.querySelector(`[name="${n}"]:checked`)?.value ?? form.querySelector(`[name="${n}"]`)?.value;
  const type = val('gtype') || 'dungeon';
  // 4.0 (lieux-ville) : ville — taille, eau, enceinte ; noms dans la langue du MJ (gardée dans gen.lang)
  if (type === 'town') return { type, taille: val('gtaille') || 'village', eau: val('geau') || 'auto', enceinte: val('gmur') || 'auto', density: Number(val('gdens') || 0.5), seed: String(val('gseed') || '').trim() || randomSeed(), lang: getLang() === 'en' ? 'en' : 'fr' };
  const size = val('gsize') || 'm';
  const [cols, rows] = GEN_SIZES[type]?.[size] || GEN_SIZES.dungeon.m;
  const g = val('ggrid');
  const grid = g === 'hex' || g === 'square' ? g : defaultGrid(type);
  return { type, size, grid, density: Number(val('gdens') || 0.5), seed: String(val('gseed') || '').trim() || randomSeed(), orient: val('gorient') || 'flat', cols, rows };
}
/** Aperçu en direct dans la feuille (rendu réduit, sans brouillard). */
export function bindGenPreview(ctx, root, onType, onDraw = null) {
  const form = root.querySelector('form') || root;
  let timer = null;
  const draw = () => {
    const p = readGen(form);
    const box = root.querySelector('[data-ct-prev]');
    if (!box) return;
    const o = root.querySelector('[data-orient]');
    if (o) o.hidden = p.grid !== 'hex';
    const m = generate(p);
    m.fogOn = false;
    box.style.aspectRatio = `${m.width} / ${m.height}`;
    box.innerHTML = mapSvg(m, { key: 'gen-prev', view: 'full', showGm: false, echelle: false });
    const txt = root.querySelector('[data-ct-prevtxt]');
    if (txt) txt.textContent = p.type === 'town' ? ctx.t('lv.gen.previewTxt', { nom: m.nom || '', cols: m.cols, rows: m.rows, lieux: (m.lieux || []).length, seed: p.seed }) : ctx.t(p.grid === 'hex' ? 'cartes.gen.previewHex' : 'cartes.gen.previewTxt', { cols: m.cols, rows: m.rows, seed: p.seed });
    if (onDraw) onDraw(m, p);
  };
  form.addEventListener('change', (e) => { if (e.target.name === 'gtype' && onType) onType(e.target.value); clearTimeout(timer); timer = setTimeout(draw, 60); });
  form.addEventListener('input', (e) => { if (e.target.name === 'gseed') { clearTimeout(timer); timer = setTimeout(draw, 250); } });
  root.addEventListener('click', (e) => { if (e.target.closest('[data-ct-reseed]')) { const s = form.querySelector('[name="gseed"]'); if (s) s.value = randomSeed(); draw(); } });
  draw();
  return draw;
}

/** Grille par défaut sur une image (une trentaine de colonnes). */
export function defaultCalib(kind, w, h, noImage = false) {
  const cell = kind === 'hex' ? Math.max(8, Math.round(w / 40)) : Math.max(8, Math.round(w / 30));
  return { kind, orient: 'flat', cell, ox: 0, oy: 0, w, h, ...(noImage ? { noImage: true } : {}) };
}
/** Modèle d'une grille vide calée sur une image (aperçu du calage ou nouvelle grille). c.pal : palette choisie. */
export function calibModel(c, base = null) {
  const { cols, rows } = gridCover(c.kind, c.orient, c.cell, c.ox, c.oy, c.w, c.h);
  const pal = PALS.includes(c.pal) ? c.pal : base?.pal && PALS.includes(base.pal) ? base.pal : null;
  const g = gridInfo({ kind: c.kind, cols, rows, cell: c.cell, orient: c.orient, ox: c.ox, oy: c.oy, pal });
  const same = base && base.kind === g.kind && base.cols === g.cols && base.rows === g.rows;
  // parchemin (sans image) d'un souterrain : de la roche à creuser ; sur une image ou dehors : des cases vides
  const blank = c.noImage && palOf(g) === 'dungeon' ? SQ.rock : SQ.empty;
  return {
    ...g, width: c.w, height: c.h, image: base?.image || null,
    cells: same ? base.cells : blank.repeat(g.n), feat: same && base.feat && base.feat.length === g.n ? base.feat : 'a'.repeat(g.n),
    rev: same ? base.rev : 'h'.repeat(g.n), fogOn: base ? base.fogOn : true,
    labels: base?.labels || [], symbols: same ? base.symbols : [], rooms: same ? base.rooms || [] : [], notes: same ? base.notes : {}, gen: null,
    // 4.0 (plans-lieux) : le plan suit une grille de même taille ; sinon il repart vide (l'ancien est effacé)
    plan: same && g.kind === 'square' ? base.plan : undefined, planWas: !!base?.planWas || !!base?.plan,
  };
}

/** Graine au hasard (aléa du navigateur si disponible). */
export function randomSeedSafe() {
  const c = globalThis.crypto;
  if (c?.getRandomValues) { const a = new Uint32Array(6); c.getRandomValues(a); let k = 0; return randomSeed(() => a[k++] / 4294967296); }
  return randomSeed();
}
export { GEN_SIZES };


// ------------------------------------------------------------ 4.0 (plans-lieux) : plan d'un bâtiment
/** Plan du modèle (créé vide au premier usage : une carte sans plan n'en reçoit un qu'au premier trait). */
export function planOf(m) {
  if (!m.plan || m.plan.eh?.length !== (m.rows + 1) * m.cols || m.plan.ev?.length !== m.rows * (m.cols + 1) || m.plan.sol?.length !== m.n) m.plan = { ...emptyPlan(m), ...(m.plan?.items ? { items: m.plan.items, lights: m.plan.lights || [], etage: m.plan.etage || null } : {}) };
  return m.plan;
}
/** Nouveau plan (jamais modifié en place : les instantanés d'annulation le gardent tel quel). */
function setPlan(m, patch) { m.plan = { ...planOf(m), ...patch }; }
/** Objet ramené dans la grille (son emprise, rotation comprise). */
function fitItem(m, it) {
  const b = itemBox(it);
  return { ...it, c: Math.max(0, Math.min(m.cols - Math.min(b.w, m.cols), it.c)), r: Math.max(0, Math.min(m.rows - Math.min(b.h, m.rows), it.r)) };
}
const setEdgeIn = (arr, e, ch) => { if (arr[e.k] === ch) return false; arr[e.k] = ch; return true; };
function planStrokeStart(ed, tool, pt, o, i) {
  const m = ed.m;
  const pl = planOf(m);
  const x = pt.x * m.width, y = pt.y * m.height;
  ed.st = { before: snap(m), base: pl, last: pt, from: i, to: i, changed: false, pt0: { x, y }, v0: vertexNear(m, x, y), v1: null, sol: o.sol, moved: false };
  if (tool.plan === 'sol' || tool.plan === 'erase') { if (i >= 0) planPaint(ed, tool, brushCells(m, i, o.brush)); }
  return i;
}
function planStrokeMove(ed, tool, pt, o) {
  const st = ed.st, m = ed.m;
  if (tool.plan === 'wall') {
    const v = vertexNear(m, pt.x * m.width, pt.y * m.height);
    if (st.v1 && v[0] === st.v1[0] && v[1] === st.v1[1]) return;
    st.v1 = v;
    st.moved = true;
    // aperçu en direct : le trait repart de l'état du début du geste
    m.plan = st.base;
    wallsAlong(ed, st.v0, v);
    return;
  }
  const along = cellsAlong(m, st.last, pt);
  st.last = pt;
  const all = new Set();
  for (const i of along) for (const j of brushCells(m, i, o.brush)) all.add(j);
  if (all.size) planPaint(ed, tool, [...all]);
}
function planStrokeEnd(ed, tool) {
  const st = ed.st, m = ed.m;
  if (tool.plan === 'wall') {
    if (!st.v1 || (st.v1[0] === st.v0[0] && st.v1[1] === st.v0[1])) {
      // un toucher : l'arête visée devient un mur, ou redevient libre
      m.plan = st.base;
      const e = edgeNear(m, st.pt0.x, st.pt0.y, 0.45);
      if (!e) { st.changed = false; return; }
      const key = e.o === 'h' ? 'eh' : 'ev';
      const arr = m.plan[key].split('');
      arr[e.k] = arr[e.k] === 'w' ? '_' : 'w';
      setPlan(m, { [key]: arr.join('') });
      st.changed = true;
    }
    return;
  }
  if (tool.plan === 'room' && st.from >= 0 && st.to >= 0) planRoom(ed, st.from, st.to);
}
/** Murs le long d'un trait de sommet en sommet ; un trait déjà entièrement mur l'efface. Portes et fenêtres gardées. */
function wallsAlong(ed, v0, v1) {
  const m = ed.m, st = ed.st;
  const list = edgesAlong(m, v0[0], v0[1], v1[0], v1[1]);
  if (!list.length) return;
  const eh = m.plan.eh.split(''), ev = m.plan.ev.split('');
  const allWall = list.every((e) => (e.o === 'h' ? eh : ev)[e.k] === 'w');
  let ch = false;
  for (const e of list) { const arr = e.o === 'h' ? eh : ev; if (isDoorCode(arr[e.k]) || arr[e.k] === 'n') continue; ch = setEdgeIn(arr, e, allWall ? '_' : 'w') || ch; }
  if (ch) { setPlan(m, { eh: eh.join(''), ev: ev.join('') }); if (st) st.changed = true; }
}
/** Sol peint ou gomme du plan sur des cases (gomme : objets, sol et arêtes de ces cases). */
function planPaint(ed, tool, list) {
  const m = ed.m, st = ed.st;
  const cells = list.filter((i) => i >= 0 && i < m.n);
  if (!cells.length) return;
  const pl = planOf(m);
  if (tool.plan === 'sol') {
    const code = solCode(st.sol || 'parquet');
    const sol = pl.sol.split('');
    let ch = false;
    for (const i of cells) if (sol[i] !== code) { sol[i] = code; ch = true; }
    if (ch) { setPlan(m, { sol: sol.join('') }); st.changed = true; }
    return;
  }
  // gomme
  const set = new Set(cells);
  const sol = pl.sol.split(''), eh = pl.eh.split(''), ev = pl.ev.split('');
  let ch = false;
  for (const i of set) {
    if (sol[i] !== '_') { sol[i] = '_'; ch = true; }
    const c = i % m.cols, r = (i - c) / m.cols;
    for (const [arr, k] of [[eh, hIndex(m, c, r)], [eh, hIndex(m, c, r + 1)], [ev, vIndex(m, c, r)], [ev, vIndex(m, c + 1, r)]]) if (arr[k] !== '_') { arr[k] = '_'; ch = true; }
  }
  const items = pl.items.filter((it) => !itemCells(m, it).some((i) => set.has(i)));
  if (items.length !== pl.items.length) ch = true;
  if (ch) { setPlan(m, { sol: sol.join(''), eh: eh.join(''), ev: ev.join(''), items }); st.changed = true; }
}
/** Pièce : murs fins autour du rectangle (ouvertures gardées), sol dégagé dedans, pièce ajoutée (nommée ensuite). */
function planRoom(ed, a, b) {
  const m = ed.m, st = ed.st;
  const c0 = Math.min(a % m.cols, b % m.cols), c1 = Math.max(a % m.cols, b % m.cols);
  const r0 = Math.min(Math.floor(a / m.cols), Math.floor(b / m.cols)), r1 = Math.max(Math.floor(a / m.cols), Math.floor(b / m.cols));
  const pl = planOf(m);
  const eh = pl.eh.split(''), ev = pl.ev.split('');
  const wall = (arr, k) => { if (!isDoorCode(arr[k]) && arr[k] !== 'n') arr[k] = 'w'; };
  for (let c = c0; c <= c1; c++) { wall(eh, hIndex(m, c, r0)); wall(eh, hIndex(m, c, r1 + 1)); }
  for (let r = r0; r <= r1; r++) { wall(ev, vIndex(m, c0, r)); wall(ev, vIndex(m, c1 + 1, r)); }
  // l'intérieur de la pièce n'a plus de murs fins
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { if (r > r0 && !isDoorCode(eh[hIndex(m, c, r)])) eh[hIndex(m, c, r)] = '_'; if (c > c0 && !isDoorCode(ev[vIndex(m, c, r)])) ev[vIndex(m, c, r)] = '_'; }
  setPlan(m, { eh: eh.join(''), ev: ev.join('') });
  const C = m.cells.split('');
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * m.cols + c; if (!isWalk(C[i])) C[i] = SQ.floor; }
  m.cells = C.join('');
  if ((m.rooms || []).length < LIMITS.rooms) m.rooms = [...(m.rooms || []), { x: c0, y: r0, w: c1 - c0 + 1, h: r1 - r0 + 1 }];
  st.changed = true;
}
/** Porte ou fenêtre sur l'arête visée (x, y : unités de carte) ; la même ouverture une seconde fois la retire. */
export function placeOpening(ed, x, y, code) {
  const m = ed.m;
  if (m.kind !== 'square' || !OPENINGS.includes(code)) return false;
  const e = edgeNear(m, x, y, 0.45);
  if (!e) return false;
  const pl = planOf(m);
  const key = e.o === 'h' ? 'eh' : 'ev';
  const arr = pl[key].split('');
  checkpoint(ed);
  arr[e.k] = arr[e.k] === code ? '_' : code;
  setPlan(m, { [key]: arr.join('') });
  return true;
}
/** Objet posé sur une case (coin haut-gauche ; ramené dans la grille) ; sur un objet déjà là : il est choisi. */
export function placeItem(ed, i, t) {
  const m = ed.m;
  if (m.kind !== 'square' || !(i >= 0 && i < m.n) || !MOBILIER[t]) return null;
  const pl = planOf(m);
  const c = i % m.cols, r = (i - c) / m.cols;
  const k = itemAt(pl.items, c, r);
  if (k >= 0) { ed.sel = { t: 'pitem', id: pl.items[k].id }; return 'picked'; }
  if (pl.items.length >= PLAN_LIMITS.items) return null;
  checkpoint(ed);
  const it = fitItem(m, { id: newSmallId('o'), t, c, r });
  setPlan(m, { items: [...pl.items, it] });
  ed.sel = { t: 'pitem', id: it.id };
  return 'placed';
}
/** Tourne l'objet choisi d'un quart de tour (une étape d'annulation). */
export function rotateItem(ed, id) {
  const it = (ed.m.plan?.items || []).find((x) => x.id === id);
  if (!it) return false;
  return patchItem(ed, 'pitem', id, { rot: ((it.rot || 0) + 90) % 360 });
}
/** Étage du bâtiment (nom, niveau, identifiant commun) : une étape d'annulation. */
export function setEtage(ed, etage) {
  checkpoint(ed);
  setPlan(ed.m, { etage: etage || null });
}
