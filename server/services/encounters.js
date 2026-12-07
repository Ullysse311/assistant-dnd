// Lancer une rencontre préparée (2.5) : extrait de l'outil start_encounter du connecteur Claude (server/mcp/v3.js)
// pour servir aussi « Lancer la rencontre » d'une salle de donjon (services/dungeon.js). Les créatures de la rencontre
// (blocs de stats de la référence de la campagne ou contenu maison, initiative tirée par le serveur) entrent dans un
// nouveau combat, ou dans le combat en cours si merge ; des personnages joueurs peuvent y être inscrits. La rencontre
// est marquée « utilisée » (status, launchedAt, combatId), comme depuis l'appli.
import { randomInt } from 'node:crypto';
import { bad, conflict, forbidden } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { encounterCombatants } from '../../shared/encounters.js';
import * as entries from './entries.js';
import * as combatSvc from './combat.js';
import * as homebrew from './homebrew.js';
import { playerChars } from './rollrequests.js';

const d = (n) => randomInt(1, Math.max(1, Math.trunc(n)) + 1);
const srdOf = (l) => (typeof l?.srd === 'object' ? l.srd?.id : l?.srd) || null;

/** Langue de la table (réglage de la campagne) : noms des créatures d'une rencontre, comme dans l'appli. */
export function tableLang(ctx, campaignId) {
  const row = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(campaignId);
  return parseJson(row?.settings)?.lang === 'fr' ? 'fr' : 'en';
}
/** Bloc de stats d'un monstre de la référence de la campagne (version de règles ou contenu maison), ou null. */
export function monsterRec(ctx, actor, id) {
  try { return homebrew.getRef(ctx, actor, 'monstre', String(id))?.item || null; } catch { return null; }
}
/** Blocs de stats des lignes d'une rencontre : Map id → bloc. */
export function recsOf(ctx, actor, lines) {
  const m = new Map();
  for (const l of lines || []) { const id = srdOf(l); if (id && !m.has(id)) { const rec = monsterRec(ctx, actor, id); if (rec) m.set(id, rec); } }
  return m;
}

/**
 * Lance la rencontre `encounterId` (MJ). o : { hidden (toutes les créatures cachées ; sinon le réglage de chaque
 * ligne), merge (ajouter au combat en cours plutôt que refuser), characterIds (personnages joueurs à inscrire) }.
 * Renvoie { combat, created, added: [ids des combattants ajoutés], encounter: { id, title, before } (before : statut,
 * date et combat de la rencontre avant le lancement, pour annuler), recs }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} encounterId
 * @param {{ hidden?: boolean, merge?: boolean, characterIds?: any[] }} [options]
 */
export async function launch(ctx, actor, encounterId, { hidden, merge = false, characterIds = [] } = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ lance une rencontre.');
  const e = entries.get(ctx, actor, encounterId, { withContext: false });
  if (e.type !== 'encounter') throw bad('Cette entrée n’est pas une rencontre.');
  const lines = (Array.isArray(e.data?.monsters) ? e.data.monsters : []).map((l) => ({ ...l, hidden: hidden === undefined ? !!l.hidden : !!hidden }));
  const recs = recsOf(ctx, actor, lines);
  const list = encounterCombatants(lines, { srd: recs, lang: tableLang(ctx, actor.campaignId), rng: d });
  if (!list.length) throw bad('Cette rencontre n’a aucune créature.');
  const chars = playerChars(ctx, actor.campaignId);
  const pcIds = [...new Set((characterIds || []).map(String))];
  if (pcIds.some((id) => !chars.has(id))) throw bad('Liste de personnages invalide.', 'bad_targets');
  const cur = combatSvc.current(ctx, actor);
  let combat;
  const before = new Set((cur?.order || []).map((c) => c.id));
  if (cur) {
    if (!merge) throw conflict('Un combat est déjà en cours.', { combat: { id: cur.id, name: cur.name || '', round: cur.round || 1 } });
    const have = new Set((cur.order || []).map((c) => c.characterId).filter(Boolean));
    combat = await combatSvc.op(ctx, actor, cur.id, 'add', { combatants: [...list, ...pcIds.filter((id) => !have.has(id)).map((id) => ({ kind: 'pc', characterId: id, init: null }))] });
  } else {
    combat = combatSvc.start(ctx, actor, { name: String(e.title || '').slice(0, 120), combatants: [...list, ...pcIds.map((id) => ({ kind: 'pc', characterId: id, init: null }))] });
  }
  const prev = { status: e.data?.status ?? null, launchedAt: e.data?.launchedAt ?? null, combatId: e.data?.combatId ?? null };
  try { entries.update(ctx, actor, e.id, { data: { ...(e.data || {}), status: 'used', launchedAt: new Date().toISOString(), combatId: combat?.id || null } }); } catch { /* la rencontre reste « prête » : le combat est lancé */ }
  const added = (combat.order || []).filter((c) => !before.has(c.id)).map((c) => c.id);
  return { combat, created: !cur, added, encounter: { id: e.id, title: e.title, before: prev }, recs };
}

/** Remet une rencontre dans l'état d'avant son lancement (annulation d'un lancement). */
export function restore(ctx, actor, encounterId, before) {
  try {
    const e = entries.get(ctx, actor, encounterId, { withContext: false });
    const data = { ...(e.data || {}) };
    for (const k of ['status', 'launchedAt', 'combatId']) { if (before?.[k] == null) delete data[k]; else data[k] = before[k]; }
    if (!data.status) data.status = 'ready';
    entries.update(ctx, actor, e.id, { data });
  } catch { /* rencontre supprimée entre-temps : rien à remettre */ }
}
