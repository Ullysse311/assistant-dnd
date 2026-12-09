/* Brouillon de session assisté (3.2, lot 10, MJ3) : ce que Claude lit pour proposer le plan de la prochaine session,
   et la vérification de ce qu'il rend. Réservé au MJ de la campagne.
   - contexte() : la matière, lue par le SERVEUR avec les droits du MJ (jamais envoyée par le client) : le résumé de la
     dernière session terminée, les quêtes ouvertes, les indices pas encore trouvés, les lieux et PNJ connus, les marques
     ouvertes du carnet de bord (services/carnetbord.js) et les joueurs restés dans l'ombre (services/projecteurs.js).
     Ce qu'un joueur garde privé (note, quête personnelle privée) n'y est jamais : le MJ ne le lit pas.
   - resume() : ce que le MJ voit avant de demander (« Claude lira… »), sans les textes.
   - valider() : la réponse de Claude (JSON) ramenée à un plan sûr : scènes bornées (shared/scenes.js LIMITS), liens
     gardés seulement vers les lieux, PNJ et indices donnés dans le contexte (jamais un identifiant inventé).
   Rien n'est créé ici : le plan n'existe qu'au geste « Garder » du MJ (POST /campaigns/:cid/scenes, services/scenes.js).
   L'appel à Claude passe par services/ai.js (mode « plan » : clé, quotas, suivi des coûts communs). */
import { forbidden } from '../lib/errors.js';
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { parseJson } from '../db/index.js';
import * as entries from './entries.js';
import * as scenes from './scenes.js';
import * as carnetbord from './carnetbord.js';
import * as projecteurs from './projecteurs.js';
import { LIMITS } from '../../shared/scenes.js';

/** Bornes du brouillon : ce que Claude lit et ce qu'il peut rendre. */
export const DRAFT = Object.freeze({ quests: 20, clues: 20, places: 30, npcs: 30, marks: 20, recapChars: 3000, textChars: 400, scenes: 8, briefChars: 600 });
const DONE_QUEST = new Set(['done', 'abandoned', 'failed', 'closed']);

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const gmOnly = (actor) => { if (!actor?.isGm || actor.display) throw forbidden('Réservé au MJ.'); };
const tryOr = (fn, dflt) => { try { return fn(); } catch { return dflt; } };

/** Dernière session terminée qui a un résumé (data.recap, sinon son texte), lue avec les droits du MJ. */
function lastRecap(ctx, actor) {
  const rows = ctx.db.prepare(`SELECT e.* FROM entries e WHERE e.campaign_id = @cid AND e.type = 'session' AND e.deleted_at IS NULL
    AND json_extract(e.data, '$.status') = 'ended' AND ${entryReadableSql('e')}
    ORDER BY COALESCE(json_extract(e.data, '$.endedAt'), e.created_at) DESC LIMIT 6`).all({ cid: actor.campaignId, ...sqlParams(actor) });
  for (const r of rows) {
    const d = parseJson(r.data);
    const text = String(typeof d.recap === 'string' && d.recap.trim() ? d.recap : r.body || '').trim();
    if (text) return { id: r.id, title: r.title, number: d.number ?? null, text: text.slice(0, DRAFT.recapChars) };
  }
  const r = rows[0];
  return r ? { id: r.id, title: r.title, number: parseJson(r.data).number ?? null, text: '' } : null;
}

/**
 * La matière du brouillon, lue avec les droits du MJ.
 * @param {any} ctx @param {any} actor
 */
export function contexte(ctx, actor) {
  gmOnly(actor);
  const list = (type, limit, full = false) => tryOr(() => entries.list(ctx, actor, { type, limit, full }).items, []);
  const quests = list('quest', 60, true).filter((q) => !DONE_QUEST.has(q.data?.status)).slice(0, DRAFT.quests)
    .map((q) => ({ id: q.id, title: q.title, text: clip(q.body || q.excerpt, DRAFT.textChars), personal: !!q.data?.personal }));
  const clues = tryOr(() => scenes.clues(ctx, actor).items, []).filter((c) => !c.found).slice(0, DRAFT.clues)
    .map((c) => ({ id: c.id, title: c.title, text: clip(c.excerpt, DRAFT.textChars) }));
  const places = list('place', DRAFT.places).map((x) => ({ id: x.id, title: x.title, text: clip(x.excerpt, 200) }));
  const npcs = list('npc', DRAFT.npcs).map((x) => ({ id: x.id, title: x.title, text: clip(x.excerpt, 200) }));
  const marks = tryOr(() => carnetbord.carried(ctx, actor, { limit: DRAFT.marks }), [])
    .map((m) => ({ kind: m.kind, text: clip(m.text, DRAFT.textChars), who: m.characterName || m.userName || null, session: m.sessionTitle || null }));
  const alerts = tryOr(() => projecteurs.view(ctx, actor, {}).alerts, []).map((a) => ({ name: a.name, streak: a.streak }));
  return { recap: lastRecap(ctx, actor), quests, clues, places, npcs, marks, alerts };
}

/**
 * « Claude lira… » : ce que le MJ voit avant de demander un brouillon (titres et nombres, sans les textes).
 * @param {any} ctx @param {any} actor
 */
export function resume(ctx, actor) {
  const c = contexte(ctx, actor);
  const titles = (xs) => xs.slice(0, 6).map((x) => x.title);
  return {
    recap: c.recap ? { id: c.recap.id, title: c.recap.title, number: c.recap.number, hasText: !!c.recap.text } : null,
    quests: { n: c.quests.length, titles: titles(c.quests) },
    clues: { n: c.clues.length, titles: titles(c.clues) },
    places: c.places.length, npcs: c.npcs.length,
    marks: { n: c.marks.length, promises: c.marks.filter((m) => m.kind === 'promise').length },
    alerts: c.alerts.map((a) => a.name),
  };
}

const line = (v, n) => clip(typeof v === 'string' ? v : '', n);
const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/**
 * Réponse de Claude → brouillon sûr, ou null s'il n'y a aucune scène lisible.
 * { title, scenes: [{ title, hook, notes, minutes, place, npcs, clues }], clues, refs: { id: { type, title } } }
 * Les liens ne gardent que les fiches du contexte, du bon genre (un lieu pour place, un PNJ pour npcs…).
 * @param {any} json réponse analysée (parseJsonLoose)
 * @param {{ places: {id: string, title: string}[], npcs: {id: string, title: string}[], clues: {id: string, title: string}[] }} c
 */
export function valider(json, c) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.scenes)) return null;
  const known = { place: new Map(c.places.map((x) => [x.id, x.title])), npc: new Map(c.npcs.map((x) => [x.id, x.title])), clue: new Map(c.clues.map((x) => [x.id, x.title])) };
  /** @type {Record<string, { type: string, title: string }>} */
  const refs = {};
  const keep = (type, id) => {
    if (typeof id !== 'string' || !known[type].has(id)) return null;
    refs[id] = { type, title: known[type].get(id) };
    return id;
  };
  const ids = (type, xs, max) => [...new Set((Array.isArray(xs) ? xs : []).map((id) => keep(type, id)).filter(Boolean))].slice(0, max);
  const out = [];
  for (const s of json.scenes) {
    if (!s || typeof s !== 'object') continue;
    const title = line(s.title, LIMITS.title);
    if (!title) continue;
    const minutes = Math.round(Number(s.minutes));
    out.push({
      title, hook: text(s.hook, LIMITS.hook), notes: text(s.notes, 1500),
      minutes: Number.isFinite(minutes) ? Math.max(0, Math.min(LIMITS.minutes, minutes)) : 0,
      place: keep('place', s.place), npcs: ids('npc', s.npcs, LIMITS.npcs), clues: ids('clue', s.clues, LIMITS.clues),
    });
    if (out.length >= DRAFT.scenes) break;
  }
  if (!out.length) return null;
  return { title: line(json.title, LIMITS.title) || null, scenes: out, clues: ids('clue', json.clues, LIMITS.planClues), refs };
}
