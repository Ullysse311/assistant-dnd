// Lot 4 (M9) « Plateau : vision et lumière », côté serveur (logique pure dans shared/vision.js). La vue du groupe se
// calcule ici, avec toute la carte (murs, portes, lumières, brouillard) : un joueur ou l'écran de table ne reçoivent que
// la projection (services/board.js boardFor → shared/board.js projectBoard), jamais de quoi la recalculer. Entrées :
// plateau de la carte, réglages de la campagne (horloge, suivis du temps qui passe), fiches des personnages reliés (vision
// dans le noir) et blocs des monstres de la version de règles. Vue mise en cache par état du plateau et de l'horloge
// (une écriture du plateau, puis chacun relit la sienne : un seul calcul). Brouillard levé au passage : revealAfter,
// appelé par services/board.js op avant d'écrire (version de la carte suivante seulement si une case s'ouvre).
import { parseJson } from '../db/index.js';
import { gridInfo, rleDecode, rleEncode, alphabetOf, UNKNOWN, REV_CODES, isFogged } from '../../shared/mapdata.js';
import { computeSight, clockInfo, darkvisionFromText, isEye } from '../../shared/vision.js';
import { normalizeBoard, ftDefautCarte } from '../../shared/board.js';
import { decodePlan } from '../../shared/plan.js';
import { speciesDarkvision } from '../../shared/rules/species.js';
import * as srd from './srd.js';

/**
 * Grille décodée (lettres en clair), brouillard (r/h, null sans brouillard) et plan du bâtiment (4.0 : murs fins, portes,
 * mobilier ; null sans plan ou illisible) de la carte, ou null sans grille lisible.
 */
export function gridOf(data) {
  if (!data?.grid) return null;
  try {
    const g = gridInfo(data.grid);
    const cells = rleDecode(data.grid.cells ?? '_' + g.n, g.n, alphabetOf(g) + UNKNOWN);
    const rev = isFogged(data) ? (data.fog.rev ? rleDecode(data.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n)) : null;
    let plan = null;
    if (data.plan && g.kind === 'square') { try { plan = decodePlan(data.plan, g); } catch { plan = null; } }
    return { g, cells, rev, plan };
  } catch { return null; }
}

/** Vision dans le noir d'une fiche : son champ « vision » (texte), sinon celle de son espèce et de son lignage. */
export function sheetDarkvision(sheet) {
  if (!sheet || typeof sheet !== 'object') return 0;
  let sp = 0;
  try { sp = speciesDarkvision(sheet.species, sheet.build?.origin || {}) || 0; } catch { sp = 0; }
  return Math.max(darkvisionFromText(sheet.vision), sp);
}

/**
 * Vision dans le noir des jetons d'un plateau, d'après la fiche du personnage relié (charId, même campagne) ou le bloc
 * du monstre du SRD (srd) : (t) → { dv (pieds), src: 'sheet'|'monster'|null }.
 */
export function darkvisionResolver(ctx, campaignId, tokens) {
  const ids = [...new Set((tokens || []).filter((t) => t.charId).map((t) => t.charId))].slice(0, 300);
  const byChar = new Map();
  if (ids.length) {
    const rows = ctx.db.prepare(`SELECT id, sheet FROM characters WHERE campaign_id = ? AND id IN (${ids.map(() => '?').join(',')})`).all(campaignId, ...ids);
    for (const r of rows) byChar.set(r.id, sheetDarkvision(parseJson(r.sheet)));
  }
  const ruleset = (tokens || []).some((t) => t.srd) ? srd.rulesetFor(ctx, campaignId) : null;
  return (t) => {
    if (t.charId && byChar.has(t.charId)) return { dv: byChar.get(t.charId), src: 'sheet' };
    if (t.srd) {
      const m = srd.get(ctx, 'monstre', t.srd, { ruleset }) || (ruleset !== 'srd52' ? srd.get(ctx, 'monstre', t.srd) : null);
      if (m) return { dv: darkvisionFromText(m.sen), src: 'monster' };
    }
    return { dv: 0, src: null };
  };
}

function settingsOf(ctx, campaignId) {
  const row = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(campaignId);
  return parseJson(row?.settings) || {};
}

// ------------------------------------------------------------ vue du groupe (en cache)
/** Empreinte rapide d'un texte (FNV-1a) : quelques dixièmes de milliseconde pour une grande carte. */
function hashOf(s) {
  const str = typeof s === 'string' ? s : '';
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${str.length}:${(h >>> 0).toString(36)}`;
}
const CACHE = new Map();
const CACHE_MAX = 40, CACHE_MS = 60000;

/**
 * Vue du groupe sur le plateau d'une carte : { level, lit, eyes: [{ id, dv, src }], ambient, clock } ; null si la vision
 * n'est pas activée. Sans grille lisible : { level: null } (la projection n'envoie alors aucun jeton hors personnages).
 * o.only : yeux limités à ces jetons (brouillard levé au passage, jamais mis en cache) ; o.board : plateau déjà
 * normalisé (après une opération, avant l'écriture).
 */
export function sightOf(ctx, row, data = parseJson(row.data), o = {}) {
  let board = o.board || null;
  if (!board) { if (!data?.board?.vision?.on) return null; try { board = normalizeBoard(data.board, { ftDefaut: ftDefautCarte(data) }); } catch { return { level: null }; } }
  if (!board.vision?.on) return null;
  const grid = gridOf(data);
  if (!grid) return { level: null };
  const clock = clockInfo(o.settings || settingsOf(ctx, row.campaign_id));
  // clé : la carte telle qu'écrite (deux écritures dans la même milliseconde ne se confondent pas) et l'horloge
  const key = o.only || o.board ? null : `${row.id}|${row.version}|${row.updated_at}|${hashOf(row.data)}|${clock.now}|${clock.minute}|${clock.trackers.map((t) => `${t?.id}:${t?.end}`).join(',')}`;
  const hit = key && CACHE.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.sight;
  const dvOf = darkvisionResolver(ctx, row.campaign_id, board.tokens);
  const r = computeSight({ g: grid.g, cells: grid.cells, vision: board.vision, tokens: board.tokens, ft: board.ft, ...clock, dvOf: (t) => dvOf(t).dv, only: o.only || null, plan: grid.plan, doors: board.doors || null });
  const eyes = r.eyes.map((e) => ({ ...e, src: board.vision.dv?.[e.id] !== undefined ? 'token' : dvOf(board.tokens.find((t) => t.id === e.id) || {}).src }));
  const sight = { level: r.level, lit: r.lit, ambient: r.ambient, eyes, clock, rev: grid.rev };
  if (key) {
    if (CACHE.size >= CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(key, { at: Date.now(), sight });
  }
  return sight;
}

/**
 * Brouillard levé au passage (réglage reveal du plateau, carte sous brouillard) : après une opération, les cases que
 * voient les jetons concernés se dégagent (fog.rev). Jeton déplacé ou ajouté : ses seuls yeux ; réglage de la vision,
 * lumière, porte, vision d'un jeton, jeton modifié ou montré : tous les yeux du groupe. → { fog, opened } ou null si
 * aucune case ne s'ouvre.
 */
export function revealAfter(ctx, row, data, next, body = {}) {
  const v = next?.vision;
  if (!v?.on || !v.reveal || !isFogged(data)) return null;
  let only = null;
  if (body.op === 'move') only = new Set([body.id]);
  else if (body.op === 'add') only = new Set((Array.isArray(body.tokens) ? body.tokens : [body.token]).map((t) => t?.id).filter(Boolean));
  else if (!['vision', 'light', 'unlight', 'door', 'eye', 'update', 'reveal'].includes(body.op)) return null;
  if (!next.tokens.some((t) => isEye(t) && (!only || only.has(t.id)))) return null;
  const s = sightOf(ctx, row, data, { board: next, only });
  if (!s?.level || !s.rev) return null;
  const rev = s.rev.split('');
  let opened = 0;
  for (let i = 0; i < rev.length; i++) if (s.level[i] && rev[i] !== 'r') { rev[i] = 'r'; opened++; }
  return opened ? { fog: { ...data.fog, rev: rleEncode(rev.join('')) }, opened } : null;
}
