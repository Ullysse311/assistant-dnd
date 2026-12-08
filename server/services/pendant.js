// « Pendant ce temps… » (3.1, lot 6, MJ4, chantier monde-atlas) : entre deux sessions, l'appli propose au MJ ce que le
// monde a fait (horloges qui avancent selon leur rythme, reliées à des factions et à des quêtes ; événements datés
// atteints ; fêtes du calendrier), assemblé ici à partir des données de la campagne (shared/pendant.js : déterministe,
// aucun service extérieur). La proposition est un brouillon du MJ (entrée « note » visible des seuls MJ, data.pendant) ;
// elle n'est publiée (visibilité « group ») et les horloges n'avancent que quand le MJ la valide.
import { parseJson, toJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import { forbidden, bad, notFound } from '../lib/errors.js';
import { gameNow, hasGameTime } from '../../shared/gametime.js';
import { proposer, texte, titre, PENDANT_LIMITS } from '../../shared/pendant.js';
import { stepClock, clockState } from '../../shared/clocks.js';
import * as entries from './entries.js';
import { notifyMembers } from './notifications.js';

const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};
const rows = (ctx, cid, type) => ctx.db.prepare('SELECT id, title, visibility, data, owner_id FROM entries WHERE campaign_id = ? AND type = ? AND deleted_at IS NULL')
  .all(cid, type).map((r) => ({ id: r.id, title: r.title, visibility: r.visibility, data: parseJson(r.data, {}) }));
const langOf = (actor, lang) => (lang === 'en' || lang === 'fr' ? lang : actor.user?.lang === 'en' ? 'en' : 'fr');
function assertGm(actor) { if (!actor.isGm) throw forbidden('Seul le MJ prépare « Pendant ce temps… ».'); }

/** Brouillons et publications de la campagne (les plus récents d'abord). */
function pendants(ctx, cid) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'note' AND deleted_at IS NULL AND json_extract(data, '$.pendant.v') IS NOT NULL ORDER BY created_at DESC, id DESC")
    .all(cid).map((r) => ({ row: r, p: parseJson(r.data, {}).pendant }));
}
/** Fin de la fenêtre du dernier « pendant ce temps… » publié (instant de jeu), ou null. */
function dernierePublication(ctx, cid) {
  const x = pendants(ctx, cid).find((y) => y.p?.publishedAt);
  return x ? Number(x.p.to) : null;
}

/** Calcule la proposition (sans rien écrire). */
export function calculer(ctx, actor) {
  assertGm(actor);
  const cid = actor.campaignId;
  const settings = settingsOf(ctx, cid);
  if (!hasGameTime(settings)) throw bad('Règle d’abord le temps de jeu (Temps et voyage) : « Pendant ce temps… » compte les jours écoulés.');
  const to = gameNow(settings);
  const from = dernierePublication(ctx, cid);
  return { settings, proposition: proposer({ clocks: rows(ctx, cid, 'clock'), factions: rows(ctx, cid, 'faction'), quests: rows(ctx, cid, 'quest'), events: rows(ctx, cid, 'reminder'), settings, from, to }) };
}

/**
 * Propose (ou recalcule) le brouillon du MJ : une entrée « note » visible des seuls MJ. Un brouillon non publié du même MJ
 * est remplacé (même entrée) ; renvoie l'entrée et la proposition.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {{ lang?: string }} [opts]
 */
export function proposerBrouillon(ctx, actor, { lang } = {}) {
  const { settings, proposition } = calculer(ctx, actor);
  const lg = langOf(actor, lang);
  const data = { pendant: { ...proposition, lang: lg, proposedAt: now(), publishedAt: null } };
  const input = { type: 'note', title: titre(proposition, settings, lg), body: texte(proposition, settings, lg), data, visibility: 'gm' };
  const brouillon = pendants(ctx, actor.campaignId).find((x) => !x.p?.publishedAt && x.row.owner_id === actor.userId);
  const entry = brouillon ? entries.update(ctx, actor, brouillon.row.id, { title: input.title, body: input.body, data }) : entries.create(ctx, actor, input);
  return { entry, proposition };
}

/** Brouillon (MJ) ou dernière publication (tous) : { brouillon, publie }. */
export function etat(ctx, actor) {
  const list = pendants(ctx, actor.campaignId);
  const lisible = (x) => { try { return entries.get(ctx, actor, x.row.id, { withContext: false }); } catch (e) { return null; } };
  const b = actor.isGm ? list.find((x) => !x.p?.publishedAt && x.row.owner_id === actor.userId) : null;
  const pub = list.filter((x) => x.p?.publishedAt).map(lisible).find(Boolean) || null;
  return { brouillon: b ? lisible(b) : null, publie: pub };
}

/**
 * Valide et publie le brouillon : les horloges avancent (de ce que la proposition a compté, bornées, même si le MJ les
 * a bougées depuis), le texte (corrigé par le MJ) est publié à la table, qui est prévenue.
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {string} id
 * @param {{ body?: string, title?: string, sans?: string[] }} input sans : horloges à ne pas avancer
 */
export function publier(ctx, actor, id, input = {}) {
  assertGm(actor);
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'note' AND deleted_at IS NULL").get(String(id), actor.campaignId);
  const d = parseJson(row?.data, {});
  if (!row || !d.pendant) throw notFound('Ce « pendant ce temps… » n’existe plus.');
  if (row.owner_id !== actor.userId) throw forbidden('Seul le MJ qui a préparé ce « pendant ce temps… » le publie.');
  if (d.pendant.publishedAt) throw bad('Ce « pendant ce temps… » est déjà publié.');
  const sans = new Set(Array.isArray(input.sans) ? input.sans.map(String) : []);
  const body = input.body != null ? String(input.body).slice(0, PENDANT_LIMITS.body) : row.body;
  const title = input.title != null && String(input.title).trim() ? String(input.title).trim().slice(0, 200) : row.title;
  const t = now();
  const avancees = [];
  ctx.db.transaction(() => {
    for (const a of d.pendant.avances || []) {
      if (sans.has(a.id)) continue;
      const c = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'clock' AND deleted_at IS NULL").get(String(a.id), actor.campaignId);
      if (!c) continue;
      const cd = parseJson(c.data, {});
      const next = stepClock(cd, Math.max(0, Number(a.a) - Number(a.de)));
      if (clockState(next).filled === clockState(cd).filled) continue;
      ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(next), t, c.id);
      avancees.push(c.id);
    }
  })();
  for (const cid of avancees) entries.notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(cid), 'updated');
  // publiée, l'entrée est lue par la table : ses données ne gardent rien du détail (horloges cachées, conséquences,
  // événements du MJ), seulement la fenêtre de temps (le point de départ du suivant) et le nombre d'horloges avancées
  const { v, from, to, jours, lang } = d.pendant;
  const data = { ...d, pendant: { v, from, to, jours, lang, publishedAt: t, avancees: avancees.length } };
  const entry = entries.update(ctx, actor, row.id, { title, body, data, visibility: 'group' });
  notifyMembers(ctx, actor.campaignId, 'revealed', { entryId: row.id, title, type: 'note' }, { except: [actor.userId] });
  return { entry, avancees };
}
