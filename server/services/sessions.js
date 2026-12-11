// Soirée de jeu : session en cours (présence, fil commun), fin de session et résumé
import { bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import { str } from '../lib/validate.js';
import * as entries from './entries.js';
import { notifyMembers, notifyUser } from './notifications.js';
import { canReadEntry, leadsExpedition, peutCommeMj } from '../lib/perms.js';
import { project as projectCombat } from './combat.js';
import { listActivity } from './activity.js';
import { closeForSession as closePolls } from './polls.js';
import { finSoiree as finChuchotements } from './chuchotements.js';
import { DEFAULT as CAL_DEFAULT, yearLength } from '../../shared/calendar.js';

const FEED_KINDS = ['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest', 'other'];

export function live(ctx, actor) {
  return entries.list(ctx, actor, { type: 'session', status: 'live', limit: 10, full: true }).items;
}

/**
 * Instant absolu du monde (minutes) d'après les réglages de la campagne : jour de la date en jeu (sinon compteur de
 * jours de l'horloge) × 1440 + minute de l'horloge, comme le client (_temps-logic.js, nowAbs). null sans horloge ni date.
 * Relevé au début et à la fin d'une soirée (data.world0 / world1) : le bilan dit le temps passé dans le monde.
 */
export function worldNow(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const c = s.clock && typeof s.clock === 'object' ? s.clock : null;
  const g = s.gameDate && typeof s.gameDate === 'object' ? s.gameDate : null;
  if (!c && !g) return null;
  const n = (v, d) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
  const cal = s.calendar && Array.isArray(s.calendar.months) && s.calendar.months.length ? { ...CAL_DEFAULT, ...s.calendar } : CAL_DEFAULT;
  const day = g ? n(g.year, 1) * yearLength(cal) + n(g.dayOfYear, 1) : n(c?.day, 0);
  const minute = c ? ((n(c.minute, 480) % 1440) + 1440) % 1440 : 0;
  return day * 1440 + minute;
}
const campaignSettings = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
/**
 * 2.6 (M13) : soirée d'une sortie (data.expeditionId) menée par le MJ invité de cette expédition : il la met en pause,
 * la reprend et la termine comme un MJ, et y entre même avec le rôle « invité ». Rien d'autre (les lignes « au MJ »
 * du fil restent aux MJ de la campagne).
 */
const leadsSession = (actor, row) => leadsExpedition(actor, parseJson(row?.data).expeditionId);

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ title?: string, number?: any, gameDate?: any, present?: any, characterIds?: string[], expeditionId?: string }} [options]
 */
export function start(ctx, actor, { title, number, gameDate, present, characterIds, expeditionId } = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne lance pas de session.');
  // 2.6 (M13) : soirée reliée à une expédition, par un MJ de la campagne ou le MJ invité de cette expédition
  let expId = null;
  if (expeditionId) {
    const x = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(expeditionId));
    if (!x || x.type !== 'expedition' || x.deleted_at || !canReadEntry(ctx, actor, x)) throw notFound('Expédition introuvable.');
    if (!actor.isGm && !leadsExpedition(actor, x.id)) throw forbidden('Réservé aux MJ de l’expédition.');
    expId = x.id;
  }
  const n = number ?? (ctx.db.prepare("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL").get(actor.campaignId).n + 1);
  const e = entries.create(ctx, actor, {
    type: 'session', visibility: 'group', collab: true,
    title: str(title || `Session ${n}`, { max: 200 }),
    data: { status: 'live', number: n, date: now().slice(0, 10), startedAt: now(), gameDate: gameDate || null, present: Array.isArray(present) && present.length ? present.slice(0, 30) : [actor.userId], characters: Array.isArray(characterIds) ? characterIds.slice(0, 30) : [],
      world0: worldNow(campaignSettings(ctx, actor.campaignId)), ...(expId ? { expeditionId: expId } : {}) },
  }, { trusted: !!expId });
  notifyMembers(ctx, actor.campaignId, 'session', { entryId: e.id, title: e.title, action: 'started' }, { except: [actor.userId] });
  return e;
}

/** Met à jour data de la session en fusionnant (sans conflit de version pour les petits gestes : présence). */
function mergeData(ctx, actor, id, fn) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!canReadEntry(ctx, actor, row) || row.type !== 'session') throw notFound('Session introuvable.');
  if (actor.role === 'guest' && !leadsSession(actor, row)) throw forbidden('Un invité ne modifie pas la session.');
  const d = parseJson(row.data);
  const next = fn(d, row) || d;
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(next), now(), id);
  entries.notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id), 'updated');
  return entries.get(ctx, actor, id, { withContext: false });
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ characterId?: string }} [options]
 */
export function join(ctx, actor, id, { characterId } = {}) {
  return mergeData(ctx, actor, id, (d) => {
    d.present = [...new Set([...(d.present || []), actor.userId])];
    if (characterId) d.characters = [...new Set([...(d.characters || []), characterId])];
    return d;
  });
}
export function leave(ctx, actor, id) {
  return mergeData(ctx, actor, id, (d) => { d.present = (d.present || []).filter((u) => u !== actor.userId); return d; });
}

/** Publie une ligne dans le fil commun de la session. */
export function post(ctx, actor, sessionId, { body, kind = 'note', visibility = 'group', data = {} }) {
  const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(sessionId);
  if (!canReadEntry(ctx, actor, s) || s.type !== 'session') throw notFound('Session introuvable.');
  const text = str(body, { name: 'texte', min: 1, max: 5000 });
  return entries.create(ctx, actor, { type: 'event', title: text.split('\n')[0].slice(0, 120), body: text, sessionId, visibility, data: { ...data, kind: FEED_KINDS.includes(kind) ? kind : 'other', at: now() } });
}

export function feed(ctx, actor, sessionId) {
  return entries.list(ctx, actor, { session: sessionId, withChildren: true, limit: 500, sort: 'created', full: true }).items.reverse();
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ summary?: any }} [options]
 */
export function end(ctx, actor, id, { summary } = {}) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!canReadEntry(ctx, actor, row) || row.type !== 'session') throw notFound('Session introuvable.');
  if (!actor.isGm && !leadsSession(actor, row) && row.owner_id !== actor.userId && !parseJson(row.data).present?.includes(actor.userId)) throw forbidden('Seuls les présents ou le MJ terminent la session.');
  const out = mergeData(ctx, actor, id, (d) => { if (d.status !== 'live') throw bad('Cette session n’est pas en cours.'); d.status = 'ended'; d.endedAt = now(); d.world1 = worldNow(campaignSettings(ctx, actor.campaignId)); return d; });
  closePolls(ctx, id); // 2.8 (J8) : les sondages encore ouverts de la soirée se ferment avec elle
  finChuchotements(ctx, id); // 3.0 (JO4) : les chuchotements de la soirée sont effacés (tâche durable)
  if (summary !== undefined) {
    const text = str(summary, { max: 100000, trim: false });
    mergeData(ctx, actor, id, (d) => { d.recap = text; return d; });
    const r = ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(id);
    return entries.update(ctx, actor, id, { body: text }, { ifVersion: r.version });
  }
  return out;
}

/**
 * Geste du MJ (2.0, chantier F) : « Pause » / « Reprise » de la soirée. MJ seulement (il mène la table) ; la pause est
 * posée dans data.pause = { at, by } (null à la reprise) et l'historique dans data.pauses (20 au plus). Les présents
 * reçoivent un avis en temps réel (non stocké) : les notifications non urgentes retenues pendant le jeu sont alors
 * montrées (client) et les avis push retenus reprennent (services/notifications.js).
 */
export function pause(ctx, actor, id, { on = true } = {}) {
  const prow = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!actor.isGm && !peutCommeMj(ctx, actor, 'session.pause') && !(prow && prow.campaign_id === actor.campaignId && leadsSession(actor, prow))) throw forbidden('Seul le MJ met la session en pause.');
  let paused = null;
  const out = mergeData(ctx, actor, id, (d) => {
    if (d.status !== 'live') throw bad('Cette session n’est pas en cours.');
    const t = now();
    if (on && !d.pause) d.pause = { at: t, by: actor.userId };
    if (!on && d.pause) { d.pauses = [...(Array.isArray(d.pauses) ? d.pauses : []), { from: d.pause.at, to: t }].slice(-20); d.pause = null; }
    paused = !!d.pause;
    return d;
  });
  const row = ctx.db.prepare('SELECT data, title FROM entries WHERE id = ?').get(id);
  const present = (parseJson(row.data).present || []).filter((u) => u !== actor.userId);
  for (const u of present) notifyUser(ctx, u, actor.campaignId, 'pause', { entryId: id, title: row.title, action: paused ? 'paused' : 'resumed' }, { push: false, store: false });
  return out;
}

/**
 * Pause demandée par la carte X d'un membre (2.3, M4, services/safety.js) : même pause que le geste du MJ, mais sans
 * auteur (data.pause = { at, by: null, x: true }), pour que personne ne sache qui l'a demandée. Le MJ reprend comme
 * d'habitude. Tous les présents reçoivent l'avis, demandeur compris. Renvoie true si la soirée est (déjà) en pause.
 */
export function pauseAnonymous(ctx, actor, id) {
  let changed = false;
  mergeData(ctx, actor, id, (d) => {
    if (d.status !== 'live') throw bad('Cette session n’est pas en cours.');
    if (!d.pause) { d.pause = { at: now(), by: null, x: true }; changed = true; }
    return d;
  });
  if (changed) {
    const row = ctx.db.prepare('SELECT data, title FROM entries WHERE id = ?').get(id);
    for (const u of parseJson(row.data).present || []) notifyUser(ctx, u, actor.campaignId, 'pause', { entryId: id, title: row.title, action: 'paused' }, { push: false, store: false });
  }
  return true;
}

/** Marque la session comme annoncée sur Slack (après envoi réussi). */
export function markSlackPosted(ctx, actor, id) {
  return mergeData(ctx, actor, id, (d) => { d.slackPostedAt = now(); return d; });
}

// ------------------------------------------------------------ bilan de la soirée (pour le résumé sans IA)
const DAMAGE = /^[−-]\s?(\d+)\s*(?:PV|HP)$/;
const UNDO_DAMAGE = /^(?:Annulé\s*:\s*|Undone:\s*)[−-]\s?(\d+)\s*(?:PV|HP)$/;

/**
 * Ce qui s'est passé pendant la session, filtré par les droits du lecteur : combats lancés pendant la soirée
 * (monstres vaincus visibles, dégâts infligés visibles dans le journal), dégâts subis par les personnages dont
 * le lecteur voit la fiche complète (actions de personnage), butins liés à la session, documents révélés.
 * Renvoie { from, to, combats: [{ id, name, rounds, defeated: [{ name, n, of }], foes, dealt (annoncés), dealtReal (PV perdus) }],
 *           damage: [{ characterId, name, taken }], loot: [{ id, title, coins, items, visibility }], revealed: [{ id, title, type }] }.
 */
/**
 * Matière du résumé de soirée. audience 'group' : ce que le GROUPE peut lire (le résumé est publié au groupe et
 * peut partir sur Slack) — jamais un monstre resté caché, jamais une ligne secrète du meneur, et les dégâts subis
 * seulement pour les personnages partagés « en entier » avec le groupe (ou ceux de l'auteur, libre de publier les siens).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ audience?: any }} [options]
 */
export function digest(ctx, actor, id, { audience } = {}) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!canReadEntry(ctx, actor, row) || row.type !== 'session') throw notFound('Session introuvable.');
  const d = parseJson(row.data);
  const from = d.startedAt || row.created_at;
  const to = d.endedAt || now();
  const inWindow = (x) => x && x >= from && x <= to;

  const group = audience === 'group';
  // fenêtres de combat (QA B-17) : du lancement (ou d'une réouverture) à la fin ; un dégât hors de ces fenêtres n'est
  // pas un dégât de combat
  const windows = [];
  // lecteur fictif « le groupe » : ni MJ, propriétaire de rien, partage de chaque personnage = partage avec le groupe
  const viewer = group ? { ...actor, userId: '\u0000group', isGm: false, role: 'player' } : actor;
  const combats = ctx.db.prepare('SELECT * FROM combats WHERE campaign_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at LIMIT 20').all(actor.campaignId, from, to).map((r) => {
    const v = projectCombat(ctx, viewer, r);
    const state = parseJson(r.state, {});
    const foes = v.order.filter((c) => c.kind === 'npc');
    const counts = new Map();
    for (const c of foes.filter((x) => x.hpState === 'down' || x.hpState === 'dead')) {
      const base = String(c.name).replace(/\s+\d+$/, '').trim() || c.name;
      counts.set(base, (counts.get(base) || 0) + 1);
    }
    // dégâts infligés : lignes du journal que le lecteur a le droit de lire (les secrets du meneur restent cachés)
    const hpLines = (state.log || []).filter((l) => l.code === 'hp' && (!l.secret || (!group && (actor.isGm || l.by === actor.userId))));
    // dégâts annoncés par le meneur (p.asked : demande d'origine quand les PV ont été plafonnés, QA B-25)
    const dealt = hpLines.reduce((n, l) => { const v = Number(l.p?.asked ?? l.p?.delta); return n + (v < 0 ? -v : 0); }, 0);
    // PV réellement perdus (plafonnés aux PV restants : 30 annoncés sur 21 PV comptent 21, QA MJ-11)
    const dealtReal = hpLines.reduce((n, l) => { const v = Number(l.p?.delta); return n + (v < 0 ? -v : 0); }, 0);
    // effectif par nom de base (« Goblin Boss » 1 vaincu sur 3) : le résumé ne laisse pas croire que tous le sont
    const totals = new Map();
    for (const c of foes) { const base = String(c.name).replace(/\s+\d+$/, '').trim() || c.name; totals.set(base, (totals.get(base) || 0) + 1); }
    windows.push(...combatWindows(r, state));
    return { id: v.id, name: v.name || '', rounds: v.round, status: v.status, foes: foes.length, defeated: [...counts].map(([name, n]) => ({ name, n, of: totals.get(name) || n })), dealt, dealtReal };
  });
  const inCombat = (x) => windows.some(([a, b]) => x >= a && x <= b);

  // dégâts subis : actions de personnage de la soirée (détail visible seulement pour une fiche partagée en entier)
  const taken = new Map();
  const takenOut = new Map();
  const shareOf = new Map(ctx.db.prepare('SELECT id, owner_id, share_group FROM characters WHERE campaign_id = ?').all(actor.campaignId).map((c) => [c.id, c]));
  const publicDamage = (cid) => { const c = shareOf.get(cid); return !!c && (c.share_group === 'full' || c.owner_id === actor.userId); };
  let before;
  for (let page = 0; page < 5; page++) {
    const items = listActivity(ctx, actor, { limit: 200, before });
    for (const a of items) {
      if (a.verb !== 'character_action' || !a.characterId || !inWindow(a.createdAt) || !a.detail?.q) continue;
      if (group && !publicDamage(a.characterId)) continue;
      const q = String(a.detail.q).trim();
      let m = DAMAGE.exec(q), n = m ? Number(m[1]) : 0;
      if (!m && (m = UNDO_DAMAGE.exec(q))) n = -Number(m[1]);
      if (!n) continue;
      const bucket = inCombat(a.createdAt) ? taken : takenOut;
      const cur = bucket.get(a.characterId) || { characterId: a.characterId, name: a.characterName, taken: 0 };
      cur.taken += n;
      bucket.set(a.characterId, cur);
    }
    if (items.length < 200 || !items.length || items[items.length - 1].createdAt < from) break;
    before = items[items.length - 1].id;
  }

  const loot = entries.list(ctx, actor, { type: 'loot', session: id, limit: 100, full: true }).items
    .filter((e) => !group || e.visibility === 'group')
    .map((e) => ({ id: e.id, title: e.title, coins: e.data?.coins || {}, items: (e.data?.items || []).map((x) => ({ name: x.name, qty: x.qty ?? 1 })), visibility: e.visibility }));
  const revealed = entries.list(ctx, actor, { type: 'handout', since: from, limit: 100 }).items
    .filter((e) => e.visibility === 'group' && inWindow(e.revealedAt))
    .map((e) => ({ id: e.id, title: e.title, type: e.type }));
  return { from, to, combats, damage: [...taken.values()].filter((x) => x.taken > 0), damageOut: [...takenOut.values()].filter((x) => x.taken > 0), loot, revealed };
}

/**
 * Fenêtres [début, fin] d'un combat, d'après son journal (start/reopen → end) ; le lancement vaut un début même si
 * la ligne est sortie du journal (200 lignes au plus). Un combat actif court jusqu'à maintenant.
 */
export function combatWindows(row, state) {
  const out = [];
  let open = row.created_at;
  for (const l of state?.log || []) {
    if ((l.code === 'start' || l.code === 'reopen') && !open) open = l.t;
    else if (l.code === 'end' && open) { out.push([open, l.t]); open = null; }
  }
  if (open) out.push([open, row.status === 'active' ? now() : row.updated_at || now()]);
  return out;
}
