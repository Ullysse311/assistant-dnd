/* 2.4 (lot 4, M6) : salles de donjon. Module pur, partagé par le serveur (services/dungeon.js, services/display.js) et
   le client (views/_carte-donjon.js).

   Une salle est un rectangle de cases de la carte (map.data.rooms, clé réservée au MJ : jamais projetée aux joueurs).
   Depuis la 2.4, chaque salle porte en plus, toutes facultatives (bornes : shared/mapdata.js LIMITS, vérifiées par
   validateMapData) :
     id    identifiant stable (posé par l'éditeur à la première fiche remplie) : les pièges posés et l'écran de table
           désignent une salle par lui, pas par sa place dans la liste
     name  nom (« Crypte des gardiens »)
     note  description pour le MJ
     read  texte à lire à la table (montré sur l'écran de table si le MJ le choisit)
     enc   rencontre préparée liée (identifiant d'une entrée « encounter »)
     loot  trésor (texte libre)
   Les pièges posés dans une salle vivent à part (map.data.dungeon.traps, services/dungeon.js). */
import { roomCells, cellCorners, cellCenter, cellDistance, isWalk, SQ, UNKNOWN } from './mapdata.js';

export const ROOM_KEYS = Object.freeze(['id', 'name', 'note', 'read', 'enc', 'loot']);
const TEXT_KEYS = ['name', 'note', 'read', 'enc', 'loot'];

/** La salle a-t-elle une fiche (nom, textes, rencontre ou trésor) ? */
export const hasDetails = (r) => !!r && TEXT_KEYS.some((k) => typeof r[k] === 'string' && r[k].trim() !== '');
/** Détails d'une salle (sans la géométrie). */
export const detailsOf = (r) => Object.fromEntries(ROOM_KEYS.filter((k) => r && r[k] !== undefined && r[k] !== '').map((k) => [k, r[k]]));
/** Salle par identifiant : { room, k } ou null. */
export function roomById(rooms, id) {
  if (!id) return null;
  const k = (rooms || []).findIndex((r) => r && r.id === id);
  return k < 0 ? null : { room: rooms[k], k };
}
/** Nouvel identifiant de salle, absent de la liste. */
export function newRoomId(rooms, rnd = Math.random) {
  const used = new Set((rooms || []).map((r) => r?.id).filter(Boolean));
  for (;;) {
    const id = `r${Math.floor(rnd() * 36 ** 6).toString(36).padStart(6, '0')}`;
    if (!used.has(id)) return id;
  }
}
/** Libellé d'une salle : son nom, sinon « Salle n » (n à partir de 1, fourni par l'appelant traduit). */
export const roomName = (r, k, fallback) => (r?.name && String(r.name).trim()) || fallback(k + 1);

/**
 * Détails gardés quand les salles changent de forme ou sont recalculées (conversion de grille, déplacement, nouvelle
 * génération) : chaque nouvelle salle reprend les détails de l'ancienne salle de même indice (same: true, liste
 * recalculée dans le même ordre) ou de même géométrie.
 */
export function carryDetails(before, after, { sameOrder = false } = {}) {
  const old = Array.isArray(before) ? before : [];
  const geo = (r) => `${r.x},${r.y},${r.w},${r.h}`;
  const byGeo = new Map(old.filter(hasDetailsOrId).map((r) => [geo(r), r]));
  const used = new Set();
  return (after || []).map((r, k) => {
    const src = sameOrder ? old[k] : byGeo.get(geo(r));
    if (!src || used.has(src) || !hasDetailsOrId(src)) return r;
    used.add(src);
    return { ...detailsOf(src), ...r, ...(src.id ? { id: src.id } : {}) };
  });
}
function hasDetailsOrId(r) { return !!r && (hasDetails(r) || !!r.id); }

/** Boîte (unités de carte) des cases d'une salle : { x, y, w, h }, ou null hors de la grille. */
export function roomBox(g, room) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of roomCells(g, room)) for (const [x, y] of cellCorners(g, i)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
/** Case au centre de la salle (la plus proche du centre de son rectangle). */
export function roomCenterCell(g, room) {
  const cells = roomCells(g, room);
  if (!cells.length) return -1;
  const cx = room.x + (room.w - 1) / 2, cy = room.y + (room.h - 1) / 2;
  let best = cells[0], bd = Infinity;
  for (const i of cells) { const c = i % g.cols, r = (i - c) / g.cols; const d = (c - cx) ** 2 + (r - cy) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
/** Case où l'on peut poser un jeton : sol praticable, ou case « vide » d'une grille posée sur une image. */
export const standable = (ch) => isWalk(ch) || ch === SQ.empty;

/**
 * Cases libres pour poser des jetons dans une salle : cases praticables de la salle non occupées (occupied : Set
 * d'indices), de la plus proche du centre à la plus lointaine ; puis, si la salle est pleine, les cases praticables
 * libres les plus proches de son centre (hors de la salle). cells : lettres de la grille (chaîne).
 */
export function roomSpots(g, cells, room, occupied = new Set(), count = 1) {
  const center = roomCenterCell(g, room);
  if (center < 0 || count <= 0) return [];
  const ok = (i) => !occupied.has(i) && standable(cells[i]) && cells[i] !== UNKNOWN;
  const inside = roomCells(g, room).filter(ok);
  const byDist = (a, b) => cellDistance(g, center, a) - cellDistance(g, center, b) || a - b;
  inside.sort(byDist);
  if (inside.length >= count) return inside.slice(0, count);
  const set = new Set(inside);
  const outside = [];
  for (let i = 0; i < g.n; i++) if (!set.has(i) && ok(i)) outside.push(i);
  outside.sort(byDist);
  return [...inside, ...outside].slice(0, count);
}
/** Centre (unités de carte) d'une case. */
export const spotXY = (g, i) => cellCenter(g, i);
