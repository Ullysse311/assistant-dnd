/* 4.0 (chantier plans-lieux) : import d'une carte au format Universal VTT (fichiers .dd2vtt, .uvtt, .df2vtt : JSON avec
   l'image en base64, la grille, les murs, les portes et les lumières). Module pur et strict, partagé par le client (qui
   lit le fichier, envoie l'image par le service des fichiers puis crée la carte) et les tests ; le serveur revérifie la
   carte créée (shared/mapdata.js validateMapData, bornes du plan) et l'image (services/assets.js).

   Lu : resolution { map_origin {x, y}, map_size {x, y} (cases), pixels_per_grid } ; line_of_sight et
   objects_line_of_sight (lignes brisées en cases : murs) ; portals ({ bounds [2 points], closed } : portes) ; lights
   ({ position, range (cases), intensity }) ; image (PNG, JPEG ou WebP en base64, préfixe data: accepté). Le reste est
   ignoré. Murs et portes sont posés sur la grille : une arête reçoit un mur quand le trait qui relie les centres des deux
   cases qu'elle sépare croise un mur du fichier (un mur en biais devient un escalier d'arêtes) ; même règle pour les
   portes, qui l'emportent sur un mur. Lumières : rayon du fichier (cases × pieds par case) partagé en lumière vive puis
   faible, moitié-moitié (choix du Grimoire). */
import { LIMITS } from './mapdata.js';
import { hIndex, vIndex, edgeCounts, PLAN_LIMITS } from './plan.js';

export const UVTT_EXT = ['.dd2vtt', '.uvtt', '.df2vtt'];
export const UVTT_LIMITS = Object.freeze({ fileBytes: 60 * 1024 * 1024, imageBytes: 40 * 1024 * 1024, lines: 20000, points: 2000, segments: 40000, portals: 2000, lights: PLAN_LIMITS.lights, ppg: [8, 1024] });

/** Erreur d'import lisible : code (et précision : walls, segments, portals, lights, outside, origin, version, base64, format), traduits par le client. */
export class UvttError extends Error { constructor(code, detail = '') { super(detail ? `${code}: ${detail}` : code); this.code = code; this.detail = detail; } }
const fail = (code, detail) => { throw new UvttError(code, detail); };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Point { x, y } vérifié, en cases relatives à l'origine, borné autour de la carte. */
function point(p, o, W, H) {
  if (!isObj(p) || !isNum(p.x) || !isNum(p.y)) fail('point');
  const x = p.x - o.x, y = p.y - o.y;
  if (x < -1 || y < -1 || x > W + 1 || y > H + 1) fail('point', 'outside');
  return [x, y];
}
/** Les segments [a, b] (cases) se croisent-ils (contact compris) ? */
function cross(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const e = 1e-9;
  const d1 = o(cx, cy, dx, dy, ax, ay), d2 = o(cx, cy, dx, dy, bx, by), d3 = o(ax, ay, bx, by, cx, cy), d4 = o(ax, ay, bx, by, dx, dy);
  if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) return true;
  const on = (px, py, qx, qy, rx, ry) => Math.min(px, qx) - e <= rx && rx <= Math.max(px, qx) + e && Math.min(py, qy) - e <= ry && ry <= Math.max(py, qy) + e;
  return (Math.abs(d1) <= e && on(cx, cy, dx, dy, ax, ay)) || (Math.abs(d2) <= e && on(cx, cy, dx, dy, bx, by)) || (Math.abs(d3) <= e && on(ax, ay, bx, by, cx, cy)) || (Math.abs(d4) <= e && on(ax, ay, bx, by, dx, dy));
}
/**
 * Arêtes de la grille qu'un segment (en cases) ferme : celles dont le trait entre les centres des deux cases voisines
 * croise le segment. Appelle put(o, k) pour chacune.
 */
export function rasterSegment(g, x0, y0, x1, y1, put) {
  const cA = Math.max(0, Math.floor(Math.min(x0, x1) - 1)), cB = Math.min(g.cols - 1, Math.ceil(Math.max(x0, x1) + 1));
  const rA = Math.max(0, Math.floor(Math.min(y0, y1) - 1)), rB = Math.min(g.rows - 1, Math.ceil(Math.max(y0, y1) + 1));
  for (let r = rA; r <= rB; r++) {
    for (let c = cA; c <= cB; c++) {
      const cx = c + 0.5, cy = r + 0.5;
      if (c + 1 < g.cols && cross(cx, cy, cx + 1, cy, x0, y0, x1, y1)) put('v', vIndex(g, c + 1, r));
      if (r + 1 < g.rows && cross(cx, cy, cx, cy + 1, x0, y0, x1, y1)) put('h', hIndex(g, c, r + 1));
    }
  }
}

/** Image base64 → { mime, base64, bytes } (PNG, JPEG ou WebP reconnus à leurs premiers octets). */
function readImage(s) {
  if (typeof s !== 'string' || !s.length) fail('image');
  let b64 = s.trim();
  const m = /^data:([a-z/+.-]+);base64,/i.exec(b64);
  if (m) b64 = b64.slice(m[0].length);
  b64 = b64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) fail('image', 'base64');
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (bytes > UVTT_LIMITS.imageBytes) fail('imageSize');
  const head = b64.slice(0, 16);
  const mime = head.startsWith('iVBORw0KGgo') ? 'image/png' : head.startsWith('/9j/') ? 'image/jpeg' : /^UklGR/.test(head) ? 'image/webp' : null;
  if (!mime) fail('image', 'format');
  return { mime, base64: b64, bytes };
}

/**
 * Fichier Universal VTT (objet JSON déjà lu) → { grid, width, height, plan: { eh, ev, lights }, image, stats } ou
 * UvttError. o : { ft (pieds par case, 5), image (false : l'image n'est pas exigée, pour un essai) }.
 * grid : cases carrées de pixels_per_grid unités de carte (= pixels de l'image), sans décalage.
 */
export function parseUvtt(json, o = {}) {
  if (!isObj(json)) fail('format');
  if (json.format !== undefined && !(isNum(json.format) && json.format > 0 && json.format < 10)) fail('format', 'version');
  const res = json.resolution;
  if (!isObj(res) || !isObj(res.map_size)) fail('resolution');
  const W = res.map_size.x, H = res.map_size.y;
  if (!isNum(W) || !isNum(H) || W < 1 || H < 1 || Math.round(W) > LIMITS.maxSide || Math.round(H) > LIMITS.maxSide || Math.round(W) * Math.round(H) > LIMITS.maxCells) fail('size');
  const ppg = res.pixels_per_grid;
  if (!isNum(ppg) || ppg < UVTT_LIMITS.ppg[0] || ppg > UVTT_LIMITS.ppg[1]) fail('ppg');
  const org = res.map_origin === undefined ? { x: 0, y: 0 } : res.map_origin;
  if (!isObj(org) || !isNum(org.x) || !isNum(org.y) || Math.abs(org.x) > 1e5 || Math.abs(org.y) > 1e5) fail('resolution', 'origin');
  const cols = Math.round(W), rows = Math.round(H);
  const g = { kind: 'square', cols, rows, n: cols * rows, cell: ppg, ox: 0, oy: 0 };
  const { nh, nv } = edgeCounts(g);
  const eh = new Array(nh).fill('_'), ev = new Array(nv).fill('_');
  let segments = 0;
  // murs (lignes brisées)
  const lines = [];
  for (const key of ['line_of_sight', 'objects_line_of_sight']) {
    const v = json[key];
    if (v === undefined || v === null) continue;
    if (!Array.isArray(v)) fail('walls');
    lines.push(...v);
  }
  if (lines.length > UVTT_LIMITS.lines) fail('tooMany', 'walls');
  let walls = 0;
  for (const line of lines) {
    if (!Array.isArray(line) || line.length < 2 || line.length > UVTT_LIMITS.points) fail('walls');
    const pts = line.map((p) => point(p, org, W, H));
    for (let k = 1; k < pts.length; k++) {
      if (++segments > UVTT_LIMITS.segments) fail('tooMany', 'segments');
      rasterSegment(g, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], (or, i) => { const a = or === 'h' ? eh : ev; if (a[i] === '_') { a[i] = 'w'; walls++; } });
    }
  }
  // portes
  const portals = json.portals === undefined || json.portals === null ? [] : json.portals;
  if (!Array.isArray(portals)) fail('portals');
  if (portals.length > UVTT_LIMITS.portals) fail('tooMany', 'portals');
  let doors = 0;
  for (const p of portals) {
    if (!isObj(p) || !Array.isArray(p.bounds) || p.bounds.length !== 2) fail('portals');
    if (p.closed !== undefined && typeof p.closed !== 'boolean') fail('portals');
    const [a, b] = p.bounds.map((q) => point(q, org, W, H));
    const code = p.closed === false ? 'o' : 'd';
    rasterSegment(g, a[0], a[1], b[0], b[1], (or, i) => { const arr = or === 'h' ? eh : ev; if (arr[i] !== 'd' && arr[i] !== 'o') doors++; if (arr[i] === 'w') walls--; arr[i] = code; });
  }
  // lumières
  const ft = isNum(o.ft) && o.ft > 0 ? o.ft : 5;
  const ls = json.lights === undefined || json.lights === null ? [] : json.lights;
  if (!Array.isArray(ls)) fail('lights');
  if (ls.length > UVTT_LIMITS.lights) fail('tooMany', 'lights');
  const lights = ls.map((l, k) => {
    if (!isObj(l) || !isNum(l.range) || l.range <= 0 || l.range > 200) fail('lights');
    if (l.intensity !== undefined && !isNum(l.intensity)) fail('lights');
    const [x, y] = point(l.position, org, W, H);
    const feet = Math.min(PLAN_LIMITS.ft, Math.max(5, Math.round((l.range * ft) / 5) * 5));
    const bright = Math.round(feet / 2 / 5) * 5;
    return { id: `u${k + 1}`, x: Math.round(x * ppg * 10) / 10, y: Math.round(y * ppg * 10) / 10, bright, dim: Math.max(feet - bright, bright ? 0 : 5) };
  });
  const image = o.image === false && json.image === undefined ? null : readImage(json.image);
  return {
    grid: { kind: 'square', cols, rows, cell: ppg, ox: 0, oy: 0 },
    width: cols * ppg, height: rows * ppg,
    plan: { eh: eh.join(''), ev: ev.join(''), lights },
    image,
    stats: { walls, doors, lights: lights.length, segments },
  };
}

/** Texte d'un fichier → objet JSON (taille bornée avant toute lecture), ou UvttError. */
export function readUvttText(text) {
  if (typeof text !== 'string') fail('format');
  if (text.length > UVTT_LIMITS.fileBytes * 1.05) fail('fileSize');
  try { return JSON.parse(text); } catch { return fail('json'); }
}
