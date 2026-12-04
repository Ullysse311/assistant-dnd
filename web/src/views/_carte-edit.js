/* Cartes (chantier D) : éditeur de la carte quadrillée (MJ ou auteur) — pinceaux, pièces, étiquettes, symboles, gomme,
   brouillard (révéler, cacher, toute une salle), annuler / refaire, enregistrement automatique (avec fusion sur conflit),
   image masquée pour les joueurs quand le brouillard couvre une image importée, export PNG, générateur et calage de la
   grille sur une image. Tout le dessin vient de _carte-render.js ; la donnée de shared/mapdata.js. */
import { decodeMap, encodeMap, cellAt, cellCorners, cellDistance, neighbors, gridInfo, gridCover, SQ, HEX, FEAT, featChar, featMask, isWalk, LIMITS, rleEncode, rleDecode } from '../../../shared/mapdata.js';
import { generate, randomSeed, GEN_SIZES } from '../../../shared/mapgen.js';
import { mapSvg, SVG_RULES, CT_VARS } from './_carte-render.js';
import { esc } from '../core/util.js';

// ------------------------------------------------------------ outils
export const SQ_TOOLS = [
  { id: 'floor', code: SQ.floor, kind: 'paint' }, { id: 'wall', code: SQ.rock, kind: 'paint' }, { id: 'door', code: SQ.door, kind: 'paint' },
  { id: 'water', code: SQ.water, kind: 'paint' }, { id: 'rough', code: SQ.rough, kind: 'paint' }, { id: 'stairs', code: SQ.stairs, kind: 'paint' },
  { id: 'room', kind: 'drag' }, { id: 'label', kind: 'tap' }, { id: 'symbol', kind: 'tap' }, { id: 'erase', kind: 'paint' },
];
export const HEX_TOOLS = [
  ...['plain', 'forest', 'hills', 'mountain', 'water', 'swamp'].map((t) => ({ id: `t-${HEX[t]}`, code: HEX[t], kind: 'paint', terrain: t })),
  { id: 'road', kind: 'paint' }, { id: 'village', kind: 'tap' }, { id: 'label', kind: 'tap' }, { id: 'symbol', kind: 'tap' }, { id: 'erase', kind: 'paint' },
];
export const FOG_TOOLS = [{ id: 'reveal', kind: 'paint' }, { id: 'hide', kind: 'paint' }, { id: 'area', kind: 'tap' }];
export const toolsFor = (m, mode) => (mode === 'fog' ? FOG_TOOLS : m.kind === 'hex' ? HEX_TOOLS : SQ_TOOLS);
export const toolDef = (m, mode, id) => toolsFor(m, mode).find((t) => t.id === id) || null;
export const defaultTool = (m, mode) => (mode === 'fog' ? 'reveal' : m.kind === 'hex' ? 't-f' : 'floor');

// ------------------------------------------------------------ état de l'éditeur (par carte)
const EDS = new Map();
/** Éditeur d'une carte (créé depuis sa data complète). */
export function editorOf(map) {
  let ed = EDS.get(map.id);
  if (!ed) {
    const m = decodeMap(map.data);
    ed = { id: map.id, m, version: map.version, data: map.data, undo: [], redo: [], dirty: false, saving: false, timer: null, err: '', revealedSince: 0, maskDirty: false, announce: false, oldMask: null, st: null, savedAt: null, ann: annOf(map.data, m) };
    EDS.set(map.id, ed);
  }
  return ed;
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
  const ed = { id: map.id, m, version: map.version, data: map.data, undo: [], redo: [], dirty: true, saving: false, timer: null, err: '', revealedSince: 0, maskDirty: !!(m.image && m.fogOn), announce: false, st: null, savedAt: null };
  EDS.set(map.id, ed);
  return ed;
}
export function dropEditor(id) { const ed = EDS.get(id); if (ed) clearTimeout(ed.timer); EDS.delete(id); }
const snap = (m) => ({ kind: m.kind, cols: m.cols, rows: m.rows, n: m.n, cell: m.cell, orient: m.orient, ox: m.ox, oy: m.oy, width: m.width, height: m.height, cells: m.cells, feat: m.feat, rev: m.rev, fogOn: m.fogOn, labels: m.labels, symbols: m.symbols, rooms: m.rooms, notes: m.notes, gen: m.gen });
/** Enregistre l'état actuel dans la pile « annuler » (avant une modification). */
export function checkpoint(ed) { ed.undo.push(snap(ed.m)); if (ed.undo.length > 60) ed.undo.shift(); ed.redo = []; }
export function undo(ed) { if (!ed.undo.length) return false; ed.redo.push(snap(ed.m)); Object.assign(ed.m, ed.undo.pop()); ed.maskDirty = true; return true; }
export function redo(ed) { if (!ed.redo.length) return false; ed.undo.push(snap(ed.m)); Object.assign(ed.m, ed.redo.pop()); ed.maskDirty = true; return true; }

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
/** Zone « salle » autour d'une case : la salle enregistrée, sinon le passage jusqu'aux portes (et sa bordure). */
export function areaCells(m, i) {
  if (m.kind === 'hex') return [i, ...neighbors(m, i)];
  const c = i % m.cols, r = (i - c) / m.cols;
  const room = (m.rooms || []).find((o) => c >= o.x && c < o.x + o.w && r >= o.y && r < o.y + o.h);
  const out = new Set();
  if (room) {
    for (let y = room.y - 1; y <= room.y + room.h; y++) for (let x = room.x - 1; x <= room.x + room.w; x++) if (x >= 0 && y >= 0 && x < m.cols && y < m.rows) out.add(y * m.cols + x);
    return [...out];
  }
  if (!isWalk(m.cells[i])) return brushCells(m, i, 3);
  const q = [i]; const seen = new Set(q);
  for (let k = 0; k < q.length && q.length < 600; k++) {
    const cur = q[k];
    if (m.cells[cur] === SQ.door && cur !== i) continue; // une porte ferme la zone
    for (const j of neighbors(m, cur)) {
      if (seen.has(j) || !isWalk(m.cells[j])) continue;
      const jc = j % m.cols, jr = (j - jc) / m.cols;
      if ((m.rooms || []).some((o) => jc >= o.x && jc < o.x + o.w && jr >= o.y && jr < o.y + o.h)) continue; // s'arrête au seuil d'une salle
      seen.add(j); q.push(j);
    }
  }
  for (const k of q) { out.add(k); for (const j of neighbors(m, k, true)) out.add(j); }
  return [...out];
}

// ------------------------------------------------------------ application d'un outil
const blankCode = (m) => (m.kind === 'hex' || m.image ? (m.kind === 'hex' ? HEX.none : SQ.empty) : SQ.rock);
function setAt(arr, i, ch) { if (arr[i] === ch) return false; arr[i] = ch; return true; }

/** Début d'un trait (outil « pinceau » ou « glisser »). */
export function strokeStart(ed, tool, pt, o = {}) {
  const m = ed.m;
  const i = cellOfPoint(m, pt);
  ed.st = { before: snap(m), cells: m.cells.split(''), feat: m.feat ? m.feat.split('') : null, rev: m.rev.split(''), last: pt, from: i, to: i, changed: false, road: null, labels: m.labels, symbols: m.symbols };
  if (tool.id === 'road' && i >= 0) ed.st.road = !(featMask(m.feat[i]) & FEAT.road);
  if (tool.kind === 'paint' && i >= 0) paintCells(ed, tool, brushCells(m, i, o.brush));
  return i;
}
export function strokeMove(ed, tool, pt, o = {}) {
  const st = ed.st;
  if (!st) return;
  const m = ed.m;
  if (tool.kind === 'drag') { const i = cellOfPoint(m, pt); if (i >= 0) st.to = i; st.last = pt; return; }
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
  ed.st = null;
  if (!st.changed) return false;
  ed.undo.push(st.before); if (ed.undo.length > 60) ed.undo.shift(); ed.redo = [];
  return true;
}
export function strokeCancel(ed) { if (!ed.st) return; Object.assign(ed.m, ed.st.before); ed.st = null; }

function paintCells(ed, tool, list) {
  const m = ed.m, st = ed.st;
  let ch = false;
  for (const i of list) {
    if (i < 0 || i >= m.n) continue;
    if (tool.id === 'reveal') { if (setAt(st.rev, i, 'r')) { ch = true; ed.revealedSince++; } } else if (tool.id === 'hide') ch = setAt(st.rev, i, 'h') || ch;
    else if (tool.id === 'road') { const cur = featMask(st.feat[i]); const nx = st.road ? cur | FEAT.road : cur & ~FEAT.road; ch = setAt(st.feat, i, featChar(nx)) || ch; } else if (tool.id === 'erase') {
      ch = setAt(st.cells, i, blankCode(m)) || ch;
      if (st.feat) ch = setAt(st.feat, i, 'a') || ch;
      const syms = m.symbols.filter((s) => s.i !== i);
      if (syms.length !== m.symbols.length) { m.symbols = syms; ch = true; }
      const labs = m.labels.filter((l) => cellAt(m, l.x, l.y) !== i);
      if (labs.length !== m.labels.length) { m.labels = labs; ch = true; }
      if (m.notes && m.notes[i] !== undefined) { const nn = { ...m.notes }; delete nn[i]; m.notes = nn; ch = true; }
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
  for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
    if (xx < 0 || yy < 0 || xx >= m.cols || yy >= m.rows) continue;
    const i = yy * m.cols + xx;
    const inside = xx >= x && xx < x + w && yy >= y && yy < y + h;
    if (inside) { if (!isWalk(st.cells[i]) || st.cells[i] === SQ.rock) st.cells[i] = SQ.floor; } else if (!isWalk(st.cells[i])) st.cells[i] = SQ.rock;
  }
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
    const f = m.feat.split('');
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
  m.labels = label.remove ? m.labels.filter((l) => l.id !== label.id) : m.labels.some((l) => l.id === label.id) ? m.labels.map((l) => (l.id === label.id ? { ...l, ...label } : l)) : [...m.labels, label].slice(0, LIMITS.labels);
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
export function setRevealed(ed, i, on) {
  checkpoint(ed);
  const rev = ed.m.rev.split(''); rev[i] = on ? 'r' : 'h'; ed.m.rev = rev.join('');
  if (on) ed.revealedSince++;
  ed.maskDirty = true;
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

/**
 * Export PNG de ce que la personne voit (le MJ : sa vue ; un joueur : sa projection), repères visibles compris.
 * o : { title, imageUrl, pins: [{ x, y, title }], view } . Renvoie le Blob.
 */
export async function exportPng(m, o = {}) {
  const longest = Math.max(m.width, m.height);
  const k = Math.min(4096 / longest, Math.max(1, 2400 / longest));
  const W = Math.round(m.width * k), H = Math.round(m.height * k);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c2 = cv.getContext('2d');
  if (o.imageUrl) { try { c2.drawImage(await loadImage(o.imageUrl), 0, 0, W, H); } catch (e) { /* image absente : la grille seule */ } }
  const style = resolvedStyle();
  const pinMarks = (o.pins || []).map((p) => {
    const x = p.x * m.width, y = p.y * m.height, r = Math.max(m.cell * 0.32, longest / 160);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--ct-gm)" stroke="var(--ct-paper)" stroke-width="${r * 0.35}"/><text class="ct-label" x="${x}" y="${y - r * 2.1}" font-size="${r * 1.6}" stroke-width="${r * 0.35}">${esc(p.title)}</text>`;
  }).join('');
  let svg = mapSvg(m, { key: 'png', view: o.view || 'full', overlay: !!o.imageUrl, style, attrs: `xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"`, showGm: o.view !== 'player' });
  svg = svg.replace(/<\/svg>$/, `${pinMarks}</svg>`);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try { c2.drawImage(await loadImage(url), 0, 0, W, H); } finally { URL.revokeObjectURL(url); }
  return toBlob(cv, 'image/png');
}

// ------------------------------------------------------------ feuilles : générateur, calage, étiquette
const DENSITY = [['0.25', 'low'], ['0.5', 'mid'], ['0.8', 'high']];
/** Paramètres du générateur (formulaire) : HTML des champs. kinds : types proposés. */
export function genFieldsHtml(ctx, v, kinds) {
  const th = ctx.th;
  const seg = (name, opts, cur) => `<div class="seg">${opts.map(([val, label]) => `<label><input type="radio" name="${name}" value="${esc(val)}"${String(val) === String(cur) ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
  return `${kinds.length > 1 ? `<fieldset class="field full"><legend>${th('cartes.gen.type')}</legend>${seg('gtype', kinds.map((k) => [k, th('cartes.gen.' + k)]), v.type)}</fieldset>` : `<input type="hidden" name="gtype" value="${esc(v.type)}">`}
    <fieldset class="field"><legend>${th('cartes.gen.size')}</legend>${seg('gsize', [['s', th('cartes.size.s')], ['m', th('cartes.size.m')], ['l', th('cartes.size.l')]], v.size)}</fieldset>
    <fieldset class="field"><legend>${th('cartes.gen.density')}</legend>${seg('gdens', DENSITY.map(([val, k]) => [val, th('cartes.dens.' + k)]), v.density)}</fieldset>
    ${v.type === 'hex' ? `<fieldset class="field"><legend>${th('cartes.gen.orient')}</legend>${seg('gorient', [['flat', th('cartes.orient.flat')], ['pointy', th('cartes.orient.pointy')]], v.orient)}</fieldset>` : ''}
    <div class="ct-seedrow full"><div class="field"><label for="ct-seed">${th('cartes.gen.seed')}</label><input id="ct-seed" name="gseed" maxlength="40" value="${esc(v.seed)}" autocomplete="off" spellcheck="false"><span class="hint">${th('cartes.gen.seedHint')}</span></div>
      <button type="button" class="btn" data-ct-reseed>${ctx.icon('dice')}<span>${th('cartes.gen.reseed')}</span></button></div>
    <div class="field full"><div class="ct-gen-prev" data-ct-prev aria-hidden="true"></div><p class="hint" data-ct-prevtxt aria-live="polite"></p></div>`;
}
/** Lit les paramètres du générateur dans un formulaire. */
export function readGen(form) {
  const val = (n) => form.querySelector(`[name="${n}"]:checked`)?.value ?? form.querySelector(`[name="${n}"]`)?.value;
  const type = val('gtype') || 'dungeon';
  const size = val('gsize') || 'm';
  const [cols, rows] = GEN_SIZES[type]?.[size] || GEN_SIZES.dungeon.m;
  return { type, size, density: Number(val('gdens') || 0.5), seed: String(val('gseed') || '').trim() || randomSeed(), orient: val('gorient') || 'flat', cols, rows };
}
/** Aperçu en direct dans la feuille (rendu réduit, sans brouillard). */
export function bindGenPreview(ctx, root, onType) {
  const form = root.querySelector('form') || root;
  let timer = null;
  const draw = () => {
    const p = readGen(form);
    const box = root.querySelector('[data-ct-prev]');
    if (!box) return;
    const m = generate(p);
    m.fogOn = false;
    box.style.aspectRatio = `${m.width} / ${m.height}`;
    box.innerHTML = mapSvg(m, { key: 'gen-prev', view: 'full', showGm: false });
    const txt = root.querySelector('[data-ct-prevtxt]');
    if (txt) txt.textContent = ctx.t('cartes.gen.previewTxt', { cols: m.cols, rows: m.rows, seed: p.seed });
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
/** Modèle d'une grille vide calée sur une image (aperçu du calage ou nouvelle grille). */
export function calibModel(c, base = null) {
  const { cols, rows } = gridCover(c.kind, c.orient, c.cell, c.ox, c.oy, c.w, c.h);
  const g = gridInfo({ kind: c.kind, cols, rows, cell: c.cell, orient: c.orient, ox: c.ox, oy: c.oy });
  const same = base && base.kind === g.kind && base.cols === g.cols && base.rows === g.rows;
  // grille carrée sur un parchemin (sans image) : de la roche à creuser ; sur une image : des cases transparentes
  const blank = c.kind === 'hex' ? HEX.none : c.noImage ? SQ.rock : SQ.empty;
  return {
    ...g, width: c.w, height: c.h, image: base?.image || null,
    cells: same ? base.cells : blank.repeat(g.n), feat: c.kind === 'hex' ? (same && base.feat ? base.feat : 'a'.repeat(g.n)) : '',
    rev: same ? base.rev : 'h'.repeat(g.n), fogOn: base ? base.fogOn : true,
    labels: base?.labels || [], symbols: same ? base.symbols : [], rooms: [], notes: same ? base.notes : {}, gen: null,
  };
}

/** Graine au hasard (aléa du navigateur si disponible). */
export function randomSeedSafe() {
  const c = globalThis.crypto;
  if (c?.getRandomValues) { const a = new Uint32Array(6); c.getRandomValues(a); let k = 0; return randomSeed(() => a[k++] / 4294967296); }
  return randomSeed();
}
export { GEN_SIZES };

