// Journal d'événements de la fiche et du combat (3.1, lot 5, BK4 ; frise JO5) : chaque geste sur une fiche ou dans un
// combat devient un événement rangé (qui, quand, quoi, changements exacts, valeurs utiles avant/après, lien vers la
// révision existante), en plus des révisions (character_revisions), avec des instantanés réguliers pour relire vite un
// état passé. Migration 021 (journal_events, journal_snapshots).
// - Écriture : characters.js (save, undo, réglages, création) appelle noterFiche ; combat.js passe chaque opération par
//   autourCombat (état d'avant et d'après, lignes ajoutées au journal du combat, combattant dont c'est le tour). Un geste
//   de fiche fait pendant un combat où figure le personnage porte ce combat (in_combat) : le bilan est exact.
// - Lecture : frise d'une fiche (son joueur ; le MJ selon le partage), état à une date, comparaison de deux moments,
//   bilan d'un combat (chacun selon ses droits : lignes secrètes au MJ et à leur auteur, PV d'un personnage selon son
//   partage), journal complet d'un combat (MJ).
// - Taille : diff exact gardé 90 jours, puis compacté (un instantané par jour joué) ; gestes ordinaires effacés après
//   365 jours (les jalons restent) ; combats : 365 jours. Tâche durable « journal.compacter », chaque nuit.
// - Jamais au journal : les chuchotements (tables à part, 020), le contenu d'un objet non identifié (JO11 : la fiche ne
//   porte que l'objet générique, le vrai reste dans unidentified_items).
import { AsyncLocalStorage } from 'node:async_hooks';
import { parseJson, toJson } from '../db/index.js';
import { newId as newIdInconnu, now } from '../lib/ids.js';
import { forbidden, notFound } from '../lib/errors.js';
import { characterLevelFor } from '../lib/perms.js';
import { definirTache, recurrente, planifier } from '../lib/taches.js';
import { logText } from './combat.js'; // cycle sans risque : utilisé seulement à l'appel
import { diffFiche, appliquer, defaire, faitsFiche, estJalon, empreinte, lignesNouvelles, bilanCombat, comparerFiches } from '../../shared/journal.js';

/** Un instantané tous les N gestes d'une fiche : relire un état passé ne rejoue jamais plus de N gestes. */
export const PAS_INSTANTANE = 25;
/** Rétention (jours) : diff exact ; gestes ordinaires (hors jalons) ; événements de combat ; instantanés quotidiens. */
export const RETENTION = Object.freeze({ diff: 90, gestes: 365, combats: 365, instantanes: 365 });
const JOUR = 86400_000;

const contexte = new AsyncLocalStorage();
/** Contexte du geste en cours (combat qui l'entoure : son identifiant, l'opération, l'attaquant d'un coup subi). */
export const contexteJournal = () => contexte.getStore() || null;

/** Le journal est-il coupé (banc de mesure seulement : `ctx.journalCoupe`) ? */
const coupe = (ctx) => !!ctx?.journalCoupe;

// ------------------------------------------------------------ combat en cours d'un personnage (mémoire par version)
/** @type {WeakMap<object, Map<string, { cle: string, persos: Set<string>, tour: any, round: number }>>} */
const CACHE_COMBATS = new WeakMap();
/** Combat en cours de la campagne où figure ce personnage (ou une de ses créatures) : { id, tour } ou null. */
function combatDe(ctx, campaignId, characterId) {
  const r = ctx.db.prepare("SELECT id, version FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(campaignId);
  if (!r) return null;
  let parCampagne = CACHE_COMBATS.get(ctx);
  if (!parCampagne) { parCampagne = new Map(); CACHE_COMBATS.set(ctx, parCampagne); }
  const cle = `${r.id}:${r.version}`;
  let c = parCampagne.get(campaignId);
  if (!c || c.cle !== cle) {
    const s = parseJson(ctx.db.prepare('SELECT state FROM combats WHERE id = ?').get(r.id)?.state, {});
    const order = Array.isArray(s.order) ? s.order : [];
    const cur = order[s.turn || 0];
    c = { cle, persos: new Set(order.flatMap((x) => [x?.characterId, x?.creature?.charId]).filter(Boolean)), tour: tourDe(cur), round: s.round || 1 };
    parCampagne.set(campaignId, c);
  }
  return c.persos.has(characterId) ? { id: r.id, tour: c.tour } : null;
}
/** Combattant dont c'est le tour, en court : { id, name, characterId?, hidden? }. */
function tourDe(c) {
  if (!c) return null;
  return { id: c.id, name: String(c.name || '').slice(0, 80), ...(c.characterId ? { characterId: c.characterId } : {}), ...(c.hidden ? { hidden: true } : {}) };
}

// ------------------------------------------------------------ écriture : fiches
const ins = (ctx) => ctx.db.prepare(`INSERT INTO journal_events (campaign_id, character_id, combat_id, in_combat, actor_id, kind, label, detail, i18n, diff, facts,
  revision_id, turn, secret, milestone, hash_before, hash_after, created_at) VALUES (@campaign_id, @character_id, @combat_id, @in_combat, @actor_id, @kind, @label,
  @detail, @i18n, @diff, @facts, @revision_id, @turn, @secret, @milestone, @hash_before, @hash_after, @created_at)`);

/**
 * Note un geste sur une fiche. `avantTexte` : la fiche enregistrée avant (texte de la base) ; `apres` : la fiche écrite
 * (objet) et `apresTexte` son texte s'il est déjà calculé. Rend l'identifiant de l'événement (null si rien n'a changé).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ campaignId: string, characterId: string, actorId?: string|null, kind: string, label?: string|null, detail?: string|null,
 *   i18n?: any, avantTexte: string, apres?: any, apresTexte?: string, revisionId?: number|null, at?: string, toujours?: boolean,
 *   faits?: Record<string, any>, jalon?: boolean }} o
 */
export function noterFiche(ctx, o) {
  if (coupe(ctx)) return null;
  const avantTexte = String(o.avantTexte ?? '{}');
  const apresTexte = o.apresTexte ?? toJson(o.apres);
  const avant = parseJson(avantTexte), apres = o.apres ?? parseJson(apresTexte);
  const diff = diffFiche(avant, apres);
  if (!diff.length && !o.toujours) return null;
  return ctx.db.transaction(() => {
    reprise(ctx, o.characterId, o.campaignId, o.revisionId ?? null, avantTexte);
    const faits = { ...faitsFiche(avant, apres), ...(o.faits || {}) };
    const autour = contexteJournal();
    const combat = combatDe(ctx, o.campaignId, o.characterId);
    const tour = combat ? { ...(combat.tour || {}), ...(autour?.source && autour.combatId === combat.id ? { source: autour.source } : {}) } : null;
    const at = o.at || now();
    const id = Number(ins(ctx).run({
      campaign_id: o.campaignId, character_id: o.characterId, combat_id: null, in_combat: combat?.id || null, actor_id: o.actorId ?? null, kind: String(o.kind || 'edit').slice(0, 40),
      label: o.label ? String(o.label).slice(0, 300) : null, detail: o.detail ? String(o.detail).slice(0, 600) : null, i18n: o.i18n ? toJson(o.i18n) : null,
      diff: JSON.stringify(diff), facts: Object.keys(faits).length ? JSON.stringify(faits) : null, revision_id: o.revisionId ?? null, turn: tour ? JSON.stringify(tour) : null,
      secret: 0, milestone: o.jalon || estJalon(faits, o.kind) ? 1 : 0, hash_before: empreinte(avantTexte), hash_after: empreinte(apresTexte), created_at: at,
    }).lastInsertRowid);
    instantaneSiBesoin(ctx, o.characterId, id, avantTexte, at);
    return id;
  })();
}

/**
 * Instantané « juste avant » l'événement `id` : au premier événement de la fiche, après une écriture qui n'est pas passée
 * par le journal (empreinte d'avant différente de l'empreinte d'après du geste précédent) et tous les PAS_INSTANTANE gestes.
 */
function instantaneSiBesoin(ctx, characterId, id, avantTexte, at) {
  const prec = ctx.db.prepare('SELECT id, hash_after FROM journal_events WHERE character_id = ? AND id < ? ORDER BY id DESC LIMIT 1').get(characterId, id);
  const dernier = ctx.db.prepare('SELECT before_event FROM journal_snapshots WHERE character_id = ? ORDER BY before_event DESC LIMIT 1').get(characterId);
  let poser = !prec || !dernier || prec.hash_after !== empreinte(avantTexte);
  if (!poser) poser = ctx.db.prepare('SELECT COUNT(*) AS n FROM journal_events WHERE character_id = ? AND id >= ? AND id < ?').get(characterId, dernier.before_event, id).n >= PAS_INSTANTANE;
  if (poser) ctx.db.prepare('INSERT INTO journal_snapshots (character_id, before_event, sheet, created_at) VALUES (?, ?, ?, ?)').run(characterId, id, avantTexte, at);
}

/**
 * Reprise des révisions d'avant la 3.1 : une fiche qui n'a encore aucun événement reçoit, avant son premier, un événement
 * par révision gardée (« backfill » : la révision garde la fiche d'avant le geste, la suivante celle d'après), et un
 * instantané de la plus ancienne. Rien si la fiche a déjà un événement. `saufRevision` : la révision du geste en cours.
 */
function reprise(ctx, characterId, campaignId, saufRevision, avantTexte) {
  if (ctx.db.prepare('SELECT 1 FROM journal_events WHERE character_id = ? LIMIT 1').get(characterId)) return 0;
  const revs = ctx.db.prepare(`SELECT id, sheet, label, detail, actor_id, created_at FROM character_revisions WHERE character_id = ? ${saufRevision != null ? 'AND id < ?' : ''} ORDER BY id ASC`)
    .all(...(saufRevision != null ? [characterId, saufRevision] : [characterId]));
  if (!revs.length) return 0;
  let premier = null;
  for (let i = 0; i < revs.length; i++) {
    const a = revs[i].sheet, b = i + 1 < revs.length ? revs[i + 1].sheet : avantTexte;
    const A = parseJson(a), B = parseJson(b);
    const diff = diffFiche(A, B);
    const faits = faitsFiche(A, B);
    const id = Number(ins(ctx).run({
      campaign_id: campaignId, character_id: characterId, combat_id: null, in_combat: null, actor_id: revs[i].actor_id ?? null, kind: 'backfill',
      label: revs[i].label, detail: revs[i].detail, i18n: null, diff: JSON.stringify(diff), facts: Object.keys(faits).length ? JSON.stringify(faits) : null,
      revision_id: revs[i].id, turn: null, secret: 0, milestone: estJalon(faits, '') ? 1 : 0, hash_before: empreinte(a), hash_after: empreinte(b), created_at: revs[i].created_at,
    }).lastInsertRowid);
    if (premier === null) {
      premier = id;
      ctx.db.prepare('INSERT INTO journal_snapshots (character_id, before_event, sheet, created_at) VALUES (?, ?, ?, ?)').run(characterId, id, a, revs[i].created_at);
    }
  }
  return revs.length;
}
/** Reprise des révisions pour toutes les fiches qui n'ont pas encore d'événement (tâche durable, par lots). */
export function repriseLot(ctx, { lot = 50 } = {}) {
  const rows = ctx.db.prepare(`SELECT c.id, c.campaign_id, c.sheet FROM characters c WHERE NOT EXISTS (SELECT 1 FROM journal_events j WHERE j.character_id = c.id)
    AND EXISTS (SELECT 1 FROM character_revisions r WHERE r.character_id = c.id) LIMIT ?`).all(lot);
  let n = 0;
  for (const r of rows) n += ctx.db.transaction(() => reprise(ctx, r.id, r.campaign_id, null, r.sheet))();
  return { fiches: rows.length, evenements: n, reste: rows.length === lot };
}

/** Lien d'un événement « undo » avec celui qu'il défait (par la révision restaurée). */
export function marquerAnnule(ctx, characterId, revisionId, undoEventId) {
  if (coupe(ctx) || revisionId == null || undoEventId == null) return;
  ctx.db.prepare('UPDATE journal_events SET undone_by = ? WHERE character_id = ? AND revision_id = ? AND undone_by IS NULL').run(undoEventId, characterId, revisionId);
}

/**
 * Ce que « rétablir » rejouerait : la dernière annulation pas encore rétablie, si la fiche n'a pas changé depuis (seuls
 * des « rétablir » et d'autres annulations l'ont suivie). Rend { undo, fiche } (fiche d'avant l'annulation) ou null.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} characterId
 * @param {string} texteActuel texte de la fiche enregistrée
 */
export function aRetablir(ctx, characterId, texteActuel) {
  const evs = ctx.db.prepare("SELECT id, kind, diff, hash_after FROM journal_events WHERE character_id = ? ORDER BY id DESC LIMIT 60").all(characterId);
  if (!evs.length || evs[0].hash_after !== empreinte(texteActuel)) return null;
  let rendus = 0;
  for (const ev of evs) {
    if (ev.kind === 'redo') { rendus++; continue; }
    if (ev.kind !== 'undo' || ev.diff == null) return null;
    if (rendus > 0) { rendus--; continue; }
    // l'état actuel est celui d'après cette annulation (les paires annulation/rétablir qui suivent s'annulent)
    return { undo: ev.id, fiche: defaire(parseJson(texteActuel), JSON.parse(ev.diff)) };
  }
  return null;
}

// ------------------------------------------------------------ écriture : combats
/**
 * Entoure une opération du combat : état avant, opération, état après ; note l'événement (lignes ajoutées au journal du
 * combat, PV changés, combattant dont c'était le tour). Les gestes de fiche faits pendant l'opération (dégâts subis,
 * états) portent le contexte (`source` : l'attaquant d'un coup subi). Une opération imbriquée n'est notée qu'une fois.
 * @template T
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} combatId
 * @param {string} action
 * @param {any} args
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function autourCombat(ctx, actor, combatId, action, args, fn) {
  const deja = contexteJournal();
  if (coupe(ctx) || (deja && deja.combatId === combatId)) return fn();
  const avant = ctx.db.prepare('SELECT id, campaign_id, state, version FROM combats WHERE id = ?').get(combatId);
  if (!avant || avant.campaign_id !== actor.campaignId) return fn();
  const sAvant = parseJson(avant.state, {});
  const source = sourceDe(sAvant, action, args);
  const res = await contexte.run({ combatId, action, ...(source ? { source } : {}) }, fn);
  try {
    const apres = ctx.db.prepare('SELECT state, version, status FROM combats WHERE id = ?').get(combatId);
    if (apres && apres.version !== avant.version) noterCombat(ctx, actor, combatId, avant.campaign_id, action, sAvant, parseJson(apres.state, {}));
  } catch (e) { ctx.log?.warn?.('journal du combat', e?.message); }
  return res;
}
/** Attaquant d'un coup que le joueur subit (op « hitTake » : le coup en attente dit qui frappe). */
function sourceDe(s, action, args) {
  if (action === 'hitTake') { const h = (s.hits || []).find((x) => x && x.id === args?.hit); return h?.from ? String(h.from).slice(0, 80) : null; }
  return null;
}
/** Note le début d'un combat (start) : l'ordre de départ. */
export function noterDebutCombat(ctx, actor, row) {
  if (coupe(ctx) || !row) return;
  noterCombat(ctx, actor, row.id, row.campaign_id, 'start', { order: [], log: [] }, parseJson(row.state, {}));
}
function pvDe(c) { return c?.hp ? { current: Number(c.hp.current) || 0, max: Number(c.hp.max) || 0, ...(Number(c.hp.temp) ? { temp: Number(c.hp.temp) } : {}) } : null; }
function noterCombat(ctx, actor, combatId, campaignId, action, sA, sB) {
  const lignes = lignesNouvelles(sA.log, sB.log).map((l) => ({ t: l.t, code: l.code, p: l.p || {}, by: l.by ?? null, ...(l.secret ? { secret: true } : {}) }));
  // PV des créatures du meneur (les personnages et leurs créatures sont sur leur fiche, notés par leur propre événement)
  const avant = new Map((sA.order || []).map((c) => [c.id, c]));
  const pv = [];
  for (const c of sB.order || []) {
    if (!c || c.kind === 'pc' || c.creature || c.follower) continue;
    const a = pvDe(avant.get(c.id)), b = pvDe(c);
    if (JSON.stringify(a) !== JSON.stringify(b)) pv.push({ id: c.id, name: String(c.name || '').slice(0, 80), a, b, ...(c.hidden || !c.showHp ? { secret: true } : {}) });
  }
  const ordre = (s) => (s.order || []).map((c) => c?.id).join(',');
  const change = lignes.length || pv.length || ordre(sA) !== ordre(sB) || (sA.round || 1) !== (sB.round || 1) || (sA.turn || 0) !== (sB.turn || 0);
  if (!change) return;
  const tour = tourDe((sA.order || [])[sA.turn || 0]);
  const diff = { lignes, ...(pv.length ? { pv } : {}), round: sB.round || 1, ...(tour ? { tour } : {}) };
  const toutSecret = (lignes.length > 0 && lignes.every((l) => l.secret)) || (!lignes.length && pv.length > 0 && pv.every((x) => x.secret));
  ins(ctx).run({
    campaign_id: campaignId, character_id: null, combat_id: combatId, in_combat: null, actor_id: actor.userId ?? null, kind: String(action).slice(0, 40),
    label: null, detail: null, i18n: null, diff: JSON.stringify(diff), facts: null, revision_id: null, turn: tour ? JSON.stringify(tour) : null,
    secret: toutSecret ? 1 : 0, milestone: action === 'start' || action === 'end' ? 1 : 0, hash_before: null, hash_after: null, created_at: now(),
  });
}

// ------------------------------------------------------------ lecture : états passés d'une fiche
/** Événements d'une fiche (ordre chronologique), avec leur diff. */
const evenementsDe = (ctx, characterId, de, a) => ctx.db.prepare('SELECT id, diff, compacted FROM journal_events WHERE character_id = ? AND id >= ? AND id <= ? ORDER BY id ASC').all(characterId, de, a);
/**
 * Fiche juste après l'événement `eventId` (0 ou absent : la fiche actuelle) : le dernier instantané d'avant, puis les
 * gestes rejoués un à un. Un geste compacté (diff effacé) : l'instantané de fin de journée qui suit (approx: true).
 * @returns {{ sheet: any, approx: boolean } | null}
 */
export function etatApres(ctx, characterId, eventId) {
  const snap = ctx.db.prepare('SELECT before_event, sheet FROM journal_snapshots WHERE character_id = ? AND before_event <= ? ORDER BY before_event DESC LIMIT 1').get(characterId, eventId + 1);
  if (!snap) return null;
  let s = parseJson(snap.sheet);
  for (const ev of evenementsDe(ctx, characterId, snap.before_event, eventId)) {
    if (ev.diff == null) {
      const suite = ctx.db.prepare('SELECT sheet FROM journal_snapshots WHERE character_id = ? AND before_event > ? ORDER BY before_event ASC LIMIT 1').get(characterId, eventId);
      return suite ? { sheet: parseJson(suite.sheet), approx: true } : null;
    }
    s = appliquer(s, JSON.parse(ev.diff));
  }
  return { sheet: s, approx: false };
}
/** Dernier événement d'une fiche à un instant donné (null : avant le premier). */
export function evenementA(ctx, characterId, iso) {
  return ctx.db.prepare('SELECT id, created_at FROM journal_events WHERE character_id = ? AND created_at <= ? ORDER BY created_at DESC, id DESC LIMIT 1').get(characterId, String(iso)) || null;
}

// ------------------------------------------------------------ lecture : frise (JO5) et audit
function ligneFiche(ctx, id) {
  return ctx.db.prepare('SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
}
/**
 * Ce que l'acteur voit de la frise d'un personnage : « owner » (son joueur), « full » (MJ à qui la fiche est montrée),
 * « status » (MJ à qui seul l'état est montré : les niveaux, sans détail). Les autres : refusé.
 */
export function niveauFrise(actor, row) {
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  const lv = characterLevelFor(actor, row);
  if (lv === 'owner') return 'owner';
  if (actor.isGm && (lv === 'full' || lv === 'status')) return lv;
  throw forbidden('Seuls le joueur de ce personnage et le MJ voient sa frise.');
}
const langDe = (actor) => (actor?.user?.lang === 'en' ? 'en' : 'fr');
/** Un événement pour la frise, dans la langue du lecteur. */
function presenterEvenement(ev, lang, noms) {
  const i18n = parseJson(ev.i18n, null);
  const tr = i18n?.[lang] || null;
  return {
    id: ev.id, at: ev.created_at, kind: ev.kind, q: tr?.q ?? ev.label ?? null, d: tr?.d ?? ev.detail ?? null,
    by: ev.actor_id || null, byName: ev.actor_id ? noms.get(ev.actor_id) || null : null,
    faits: parseJson(ev.facts, {}), jalon: !!ev.milestone, annule: ev.undone_by != null, compacte: !!ev.compacted,
    ...(ev.in_combat ? { combat: ev.in_combat } : {}),
  };
}
/**
 * Frise d'un personnage : événements du plus récent au plus ancien (jalons seulement, sauf `tout`), `avant` (identifiant)
 * pour la page suivante. MJ à qui seul l'état est montré : les changements de niveau, sans libellé.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} characterId
 * @param {{ tout?: any, avant?: any, limit?: any }} [q]
 */
export function frise(ctx, actor, characterId, q = {}) {
  const row = ligneFiche(ctx, characterId);
  const niveau = niveauFrise(actor, row);
  // une fiche d'avant la 3.1 : ses révisions sont reprises au journal à la première lecture
  if (!coupe(ctx)) ctx.db.transaction(() => reprise(ctx, row.id, row.campaign_id, null, row.sheet))();
  const limit = Math.min(200, Math.max(1, Number.parseInt(String(q.limit ?? 60), 10) || 60));
  const avant = Number.parseInt(String(q.avant ?? ''), 10);
  const tout = (q.tout === true || q.tout === '1' || q.tout === 'true') && niveau !== 'status';
  const where = ['character_id = ?']; const p = [row.id];
  if (Number.isFinite(avant)) { where.push('id < ?'); p.push(avant); }
  if (!tout) where.push('milestone = 1');
  const rows = ctx.db.prepare(`SELECT * FROM journal_events WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...p, limit + 1);
  const plus = rows.length > limit;
  const lang = langDe(actor);
  const noms = new Map(ctx.db.prepare('SELECT id, display_name FROM users WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify([...new Set(rows.map((r) => r.actor_id).filter(Boolean))])).map((u) => [u.id, u.display_name]));
  let items = rows.slice(0, limit).map((ev) => presenterEvenement(ev, lang, noms));
  if (niveau === 'status') items = items.filter((x) => x.faits?.niv).map((x) => ({ id: x.id, at: x.at, kind: 'level', faits: { niv: x.faits.niv }, jalon: true }));
  const premier = ctx.db.prepare('SELECT MIN(created_at) AS t, COUNT(*) AS n FROM journal_events WHERE character_id = ?').get(row.id);
  return { characterId: row.id, name: row.name, access: niveau, createdAt: row.created_at, depuis: premier?.t || null, total: premier?.n || 0, items, suite: plus ? items[items.length - 1]?.id ?? null : null, peutRevenir: niveau === 'owner' };
}
/**
 * Le moment demandé : `event` (identifiant) ou `at` (date ISO) ; null pour « maintenant ».
 * @param {any} ctx @param {string} characterId @param {{ event?: any, at?: any }} [q]
 */
function momentDe(ctx, characterId, { event, at } = {}) {
  if (event !== undefined && event !== null && event !== '' && event !== 'now') {
    const id = Number.parseInt(String(event), 10);
    const ev = Number.isFinite(id) ? ctx.db.prepare('SELECT id, created_at FROM journal_events WHERE id = ? AND character_id = ?').get(id, characterId) : null;
    if (!ev) throw notFound('Moment introuvable dans la frise.');
    return ev;
  }
  if (at) {
    const t = Date.parse(String(at));
    if (!Number.isFinite(t)) throw notFound('Moment introuvable dans la frise.');
    const ev = evenementA(ctx, characterId, new Date(t).toISOString());
    if (!ev) throw notFound('La fiche n’a pas encore d’histoire à cette date.');
    return ev;
  }
  return null;
}
/**
 * Fiche d'un personnage à un moment (lecture seule) : son joueur et le MJ à qui elle est montrée en entier.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} characterId
 * @param {{ event?: any, at?: any }} q
 */
export function etat(ctx, actor, characterId, q = {}) {
  const row = ligneFiche(ctx, characterId);
  const niveau = niveauFrise(actor, row);
  if (niveau === 'status') throw forbidden('Le joueur ne te montre que l’état de ce personnage.');
  if (!coupe(ctx)) ctx.db.transaction(() => reprise(ctx, row.id, row.campaign_id, null, row.sheet))();
  const m = momentDe(ctx, row.id, q);
  if (!m) return { characterId: row.id, at: row.updated_at, eventId: null, approx: false, sheet: parseJson(row.sheet) };
  const r = etatApres(ctx, row.id, m.id);
  if (!r) throw notFound('Cet état n’est plus gardé.');
  return { characterId: row.id, at: m.created_at, eventId: m.id, approx: r.approx, sheet: r.sheet };
}
/**
 * Comparer deux moments : { de, a } (identifiants d'événement, « now » pour la fiche actuelle). Rend les deux dates et
 * les changements structurés (shared/journal.js comparerFiches, valeurs calculées par le moteur).
 */
export async function comparer(ctx, actor, characterId, q = {}) {
  const x = etat(ctx, actor, characterId, { event: q.de, at: q.deAt });
  const y = etat(ctx, actor, characterId, { event: q.a ?? 'now', at: q.aAt });
  const R = await import('../../shared/rules/index.js');
  const calc = (s) => R.derive(s);
  return { characterId, de: { eventId: x.eventId, at: x.at, approx: x.approx }, a: { eventId: y.eventId, at: y.at, approx: y.approx }, changes: comparerFiches(x.sheet, y.sheet, calc) };
}

// ------------------------------------------------------------ bilan et journal d'un combat
function ligneCombat(ctx, actor, id) {
  const r = ctx.db.prepare('SELECT id, campaign_id, state, status, created_at, updated_at FROM combats WHERE id = ?').get(String(id || ''));
  if (!r || r.campaign_id !== actor.campaignId) throw notFound('Combat introuvable.');
  return r;
}
/**
 * Bilan exact d'un combat (dégâts reçus, infligés, soins par combattant), lu dans le journal : chacun selon ses droits
 * (lignes secrètes au MJ et à leur auteur ; PV d'un personnage selon son partage).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} combatId
 */
export function bilan(ctx, actor, combatId) {
  const row = ligneCombat(ctx, actor, combatId);
  const s = parseJson(row.state, {});
  const combat = ctx.db.prepare('SELECT id, diff FROM journal_events WHERE combat_id = ? ORDER BY id ASC').all(row.id).map((e) => ({ id: e.id, diff: parseJson(e.diff, {}) }));
  const fichesEv = ctx.db.prepare(`SELECT j.id, j.kind, j.character_id, j.facts, j.turn, j.undone_by, c.name, c.owner_id, c.share_gm, c.share_group FROM journal_events j
    JOIN characters c ON c.id = j.character_id WHERE j.in_combat = ? ORDER BY j.id ASC`).all(row.id);
  // un geste annulé et son annulation ne comptent pas
  const annules = new Set(fichesEv.filter((e) => e.undone_by != null).flatMap((e) => [e.id, e.undone_by]));
  const voitPerso = new Map();
  for (const e of fichesEv) if (!voitPerso.has(e.character_id)) voitPerso.set(e.character_id, ['owner', 'full'].includes(characterLevelFor(actor, e)));
  const fiches = fichesEv.map((e) => {
    const tour = parseJson(e.turn, null);
    return { id: e.id, characterId: e.character_id, nom: e.name, faits: parseJson(e.facts, {}), tour, source: tour?.source || null, annule: annules.has(e.id) || e.kind === 'undo' || e.kind === 'redo' };
  });
  const voit = (l) => !l.secret || !!actor.isGm || (l.by && l.by === actor.userId);
  const b = bilanCombat({ combat, fiches, voit, voitFiche: (id) => !!voitPerso.get(id) });
  return { combatId: row.id, name: s.name || '', status: row.status, rounds: s.round || 1, createdAt: row.created_at, updatedAt: row.updated_at, evenements: combat.length + fiches.length, ...b };
}
/**
 * Journal complet d'un combat (audit) : chaque opération, qui, quand, les lignes qu'elle a ajoutées (rédigées dans la
 * langue du lecteur). Le MJ voit tout ; un membre, les lignes qu'il peut lire (comme le journal affiché du combat).
 * @param {import('../lib/types.js').Ctx} ctx @param {import('../lib/types.js').Actor} actor @param {string} combatId
 * @param {{ avant?: any, limit?: any }} [q]
 */
export function journalCombat(ctx, actor, combatId, { avant, limit } = {}) {
  const row = ligneCombat(ctx, actor, combatId);
  const lim = Math.min(500, Math.max(1, Number.parseInt(String(limit ?? 200), 10) || 200));
  const av = Number.parseInt(String(avant ?? ''), 10);
  const rows = ctx.db.prepare(`SELECT j.*, u.display_name AS actor_name FROM journal_events j LEFT JOIN users u ON u.id = j.actor_id WHERE j.combat_id = ? ${Number.isFinite(av) ? 'AND j.id < ?' : ''} ORDER BY j.id DESC LIMIT ?`)
    .all(...(Number.isFinite(av) ? [row.id, av, lim] : [row.id, lim]));
  const lang = langDe(actor);
  const voit = (l) => !l.secret || !!actor.isGm || (l.by && l.by === actor.userId);
  const items = [];
  for (const e of rows) {
    const d = parseJson(e.diff, {});
    const lignes = (d.lignes || []).filter(voit).map((l) => ({ t: l.t, code: l.code, q: logText(l.code, l.p || {}, lang) }));
    if (!lignes.length && !actor.isGm) continue;
    items.push({ id: e.id, at: e.created_at, op: e.kind, by: e.actor_id, byName: e.actor_name || null, round: d.round || null, lignes, ...(actor.isGm && d.pv ? { pv: d.pv } : {}) });
  }
  return { combatId: row.id, items, suite: rows.length === lim ? rows[rows.length - 1].id : null };
}

// ------------------------------------------------------------ taille : compactage et rétention
/** Jour UTC d'une date ISO. */
const jourDe = (iso) => String(iso).slice(0, 10);
/**
 * Compactage (tâche de nuit) : au-delà de RETENTION.diff jours, les diffs exacts d'une fiche sont effacés et remplacés
 * par un instantané à la fin de chaque journée jouée (relire une date compactée rend l'état du soir) ; au-delà de
 * RETENTION.gestes jours, les gestes ordinaires sont effacés (les jalons restent, avec leurs faits) ; les événements de
 * combat après RETENTION.combats jours ; les instantanés de plus de RETENTION.instantanes jours ne gardent que le dernier
 * de chaque mois. Rend les nombres.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ at?: number }} [o] instant de référence (millisecondes ; tests)
 */
export function compacter(ctx, { at = Date.now() } = {}) {
  const limite = (j) => new Date(at - j * JOUR).toISOString();
  const out = { compactes: 0, instantanes: 0, effaces: 0, combats: 0, mensuels: 0 };
  const fiches = ctx.db.prepare('SELECT DISTINCT character_id AS id FROM journal_events WHERE character_id IS NOT NULL AND compacted = 0 AND created_at < ?').all(limite(RETENTION.diff));
  for (const { id } of fiches) {
    ctx.db.transaction(() => {
      const evs = ctx.db.prepare('SELECT id, created_at FROM journal_events WHERE character_id = ? AND compacted = 0 AND created_at < ? ORDER BY id ASC').all(id, limite(RETENTION.diff));
      // fin de chaque journée : l'état après son dernier geste, gardé avant d'effacer les diffs
      const fins = [];
      for (let i = 0; i < evs.length; i++) if (i === evs.length - 1 || jourDe(evs[i + 1].created_at) !== jourDe(evs[i].created_at)) fins.push(evs[i]);
      for (const ev of fins) {
        if (ctx.db.prepare('SELECT 1 FROM journal_snapshots WHERE character_id = ? AND before_event = ?').get(id, ev.id + 1)) continue;
        const r = etatApres(ctx, id, ev.id);
        if (!r || r.approx) continue;
        ctx.db.prepare('INSERT INTO journal_snapshots (character_id, before_event, sheet, created_at) VALUES (?, ?, ?, ?)').run(id, ev.id + 1, toJson(r.sheet), ev.created_at);
        out.instantanes++;
      }
      const ids = JSON.stringify(evs.map((e) => e.id));
      out.compactes += ctx.db.prepare('UPDATE journal_events SET diff = NULL, compacted = 1 WHERE id IN (SELECT value FROM json_each(?))').run(ids).changes;
      // instantanés du milieu d'une journée compactée : inutiles (on ne rejoue plus rien dedans)
      const garder = new Set([...fins.map((e) => e.id + 1), evs[0]?.id].filter(Boolean));
      const premier = evs[0]?.id ?? 0, dernier = evs[evs.length - 1]?.id ?? 0;
      for (const sn of ctx.db.prepare('SELECT id, before_event FROM journal_snapshots WHERE character_id = ? AND before_event > ? AND before_event <= ?').all(id, premier, dernier)) {
        if (!garder.has(sn.before_event)) ctx.db.prepare('DELETE FROM journal_snapshots WHERE id = ?').run(sn.id);
      }
    })();
  }
  out.effaces = ctx.db.prepare('DELETE FROM journal_events WHERE character_id IS NOT NULL AND milestone = 0 AND compacted = 1 AND created_at < ?').run(limite(RETENTION.gestes)).changes;
  out.combats = ctx.db.prepare('DELETE FROM journal_events WHERE combat_id IS NOT NULL AND created_at < ?').run(limite(RETENTION.combats)).changes;
  // instantanés anciens : le dernier de chaque mois par fiche (et toujours le plus ancien, point de départ)
  const vieux = ctx.db.prepare('SELECT id, character_id, before_event, created_at FROM journal_snapshots WHERE created_at < ? ORDER BY character_id, before_event').all(limite(RETENTION.instantanes));
  const garderMois = new Map();
  for (const sn of vieux) garderMois.set(`${sn.character_id}:${String(sn.created_at).slice(0, 7)}`, sn.id);
  const plusAncien = new Set(ctx.db.prepare('SELECT MIN(id) AS id FROM journal_snapshots GROUP BY character_id').all().map((r) => r.id));
  for (const sn of vieux) {
    if (plusAncien.has(sn.id) || garderMois.get(`${sn.character_id}:${String(sn.created_at).slice(0, 7)}`) === sn.id) continue;
    out.mensuels += ctx.db.prepare('DELETE FROM journal_snapshots WHERE id = ?').run(sn.id).changes;
  }
  if (out.compactes || out.effaces || out.combats || out.mensuels) ctx.log?.info?.('journal', `compactage : ${out.compactes} gestes compactés, ${out.instantanes} instantanés, ${out.effaces} gestes et ${out.combats} événements de combat effacés`);
  return out;
}

/** Taille du journal (bilan de santé, administration : nombres seulement, jamais de contenu). */
export function taille(ctx) {
  const e = ctx.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(diff)), 0) AS o FROM journal_events').get();
  const s = ctx.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(sheet)), 0) AS o FROM journal_snapshots').get();
  return { evenements: e.n, instantanes: s.n, octets: Number(e.o) + Number(s.o) };
}

// ------------------------------------------------------------ export et import d'une campagne
const COLS_EV = ['id', 'character_id', 'combat_id', 'in_combat', 'actor_id', 'kind', 'label', 'detail', 'i18n', 'diff', 'facts', 'revision_id', 'turn', 'secret', 'undone_by', 'milestone', 'compacted', 'hash_before', 'hash_after', 'created_at'];
/**
 * Journal d'une campagne pour son archive (services/campaignarchive.js) : événements et instantanés des personnages
 * exportés (`persos`) et des combats ; rien d'un personnage dont le joueur n'a pas donné son accord.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} campaignId
 * @param {Set<string>} persos
 */
export function pourArchive(ctx, campaignId, persos) {
  const ids = JSON.stringify([...persos]);
  const evenements = ctx.db.prepare(`SELECT * FROM journal_events WHERE campaign_id = ? AND (combat_id IS NOT NULL OR character_id IN (SELECT value FROM json_each(?))) ORDER BY id`).all(campaignId, ids)
    .map((r) => Object.fromEntries(COLS_EV.map((k) => [k, r[k] ?? null])));
  const instantanes = ctx.db.prepare('SELECT character_id, before_event, sheet, created_at FROM journal_snapshots WHERE character_id IN (SELECT value FROM json_each(?)) ORDER BY id').all(ids);
  // 3.1 (JO11) : objets non identifiés des personnages exportés (secret compris : l'archive est réservée au MJ)
  const inconnus = ctx.db.prepare(`SELECT id, character_id, item_id, secret, effects, allow, given_by, given_at, revealed_at, revealed_by, revealed_how FROM unidentified_items
    WHERE campaign_id = ? AND character_id IN (SELECT value FROM json_each(?)) ORDER BY given_at`).all(campaignId, ids);
  return { evenements, instantanes, inconnus };
}
/**
 * Import du journal d'une archive (dans la transaction de l'import) : identifiants de personnages, combats et comptes
 * remplacés (`map`, `compte`) ; identifiants d'événements renumérotés en gardant l'ordre ; ce qui ne pointe vers rien
 * d'importé est laissé de côté.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} campaignId
 * @param {{ evenements?: any[], instantanes?: any[], inconnus?: any[] } | undefined} data
 * @param {(id: string) => string | undefined} map
 * @param {(id: string) => string | null} compte
 * @param {(texte: string) => string} [remap0] identifiants cités dans un texte JSON (fiches, diffs), comme les fiches importées
 */
export function depuisArchive(ctx, campaignId, data, map, compte, remap0 = (x) => x) {
  // objets non identifiés d'abord : nouveaux identifiants, repris dans les fiches importées et dans le journal
  const inconnus = new Map();
  for (const u of Array.isArray(data?.inconnus) ? data.inconnus : []) {
    const ch = u.character_id ? map(String(u.character_id)) : null;
    if (!ch || typeof u.id !== 'string' || !/^[\w-]{1,40}$/.test(u.id) || typeof u.secret !== 'string') continue;
    const id = `u${newIdInconnu()}`;
    ctx.db.prepare('INSERT INTO unidentified_items (id, campaign_id, character_id, item_id, secret, effects, allow, given_by, given_at, revealed_at, revealed_by, revealed_how) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, campaignId, ch, String(u.item_id || '').slice(0, 80), remap0(String(u.secret).slice(0, 200000)), u.effects === 'hidden' ? 'hidden' : 'off', String(u.allow || '[]').slice(0, 200),
      u.given_by ? compte(String(u.given_by)) : null, String(u.given_at || now()).slice(0, 40), u.revealed_at ? String(u.revealed_at).slice(0, 40) : null,
      u.revealed_by ? compte(String(u.revealed_by)) : null, u.revealed_how ? String(u.revealed_how).slice(0, 10) : null);
    inconnus.set(u.id, id);
  }
  const remplacer = (t) => { let x = t; for (const [a, b] of inconnus) x = x.split(`"unknownId":"${a}"`).join(`"unknownId":"${b}"`); return x; };
  if (inconnus.size) {
    for (const c of ctx.db.prepare("SELECT id, sheet FROM characters WHERE campaign_id = ? AND instr(sheet, '\"unknownId\"') > 0").all(campaignId)) {
      const t = remplacer(c.sheet);
      if (t !== c.sheet) ctx.db.prepare('UPDATE characters SET sheet = ? WHERE id = ?').run(t, c.id);
    }
  }
  const remap = inconnus.size ? (t) => remplacer(remap0(t)) : remap0;
  const evs = Array.isArray(data?.evenements) ? data.evenements : [];
  const neuf = new Map();
  let n = 0;
  const txt = (v, max) => (v == null ? null : String(v).slice(0, max));
  const json = (v, max) => (v == null ? null : remap(String(v).slice(0, max)));
  for (const e of [...evs].sort((a, b) => Number(a.id) - Number(b.id))) {
    const ch = e.character_id ? map(String(e.character_id)) : null, co = e.combat_id ? map(String(e.combat_id)) : null;
    if ((e.character_id && !ch) || (e.combat_id && !co) || (!ch && !co)) continue;
    const id = Number(ins(ctx).run({
      campaign_id: campaignId, character_id: ch || null, combat_id: co || null, in_combat: e.in_combat ? map(String(e.in_combat)) || null : null, actor_id: e.actor_id ? compte(String(e.actor_id)) : null,
      kind: txt(e.kind, 40) || 'edit', label: txt(e.label, 300), detail: txt(e.detail, 600), i18n: txt(e.i18n, 4000), diff: json(e.diff, 2_000_000), facts: json(e.facts, 20000),
      revision_id: null, turn: json(e.turn, 2000), secret: e.secret ? 1 : 0, milestone: e.milestone ? 1 : 0, hash_before: txt(e.hash_before, 40), hash_after: txt(e.hash_after, 40), created_at: txt(e.created_at, 40) || now(),
    }).lastInsertRowid);
    if (e.compacted) ctx.db.prepare('UPDATE journal_events SET compacted = 1 WHERE id = ?').run(id);
    neuf.set(Number(e.id), id);
    n++;
  }
  for (const e of evs) if (e.undone_by != null && neuf.has(Number(e.id)) && neuf.has(Number(e.undone_by))) ctx.db.prepare('UPDATE journal_events SET undone_by = ? WHERE id = ?').run(neuf.get(Number(e.undone_by)), neuf.get(Number(e.id)));
  // un instantané « avant l'événement N » suit la renumérotation (avant le premier événement importé qui suit)
  const anciens = [...neuf.keys()].sort((a, b) => a - b);
  for (const sn of Array.isArray(data?.instantanes) ? data.instantanes : []) {
    const ch = sn.character_id ? map(String(sn.character_id)) : null;
    if (!ch || typeof sn.sheet !== 'string') continue;
    const suivant = anciens.find((x) => x >= Number(sn.before_event));
    const be = suivant != null ? neuf.get(suivant) : (Math.max(0, ...neuf.values()) + 1);
    ctx.db.prepare('INSERT INTO journal_snapshots (character_id, before_event, sheet, created_at) VALUES (?, ?, ?, ?)').run(ch, be, remap(sn.sheet), String(sn.created_at || now()).slice(0, 40));
  }
  return n;
}

// ------------------------------------------------------------ tâches durables
definirTache('journal.compacter', { horsTransaction: true, run(ctx) { compacter(ctx, { at: Date.now() }); } });
definirTache('journal.reprise', {
  horsTransaction: true,
  run(ctx) { const r = repriseLot(ctx); if (r.reste) planifier(ctx, 'journal.reprise', {}, { delaiSec: 30, cle: 'journal.reprise' }); },
});
/**
 * Met en place le compactage de nuit (1 h, heure du serveur) et la reprise des révisions d'avant la 3.1 (une minute après
 * le démarrage, par lots). Idempotent (server/index.js).
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function planifierJournal(ctx) {
  recurrente(ctx, 'journal.compacter', 24 * 3600, { heure: 1 });
  planifier(ctx, 'journal.reprise', {}, { delaiSec: 60, cle: 'journal.reprise' });
}
/** Lancement direct du compactage (tests et ligne de commande). */
export const compacterMaintenant = (ctx, at) => compacter(ctx, { at: at ?? Date.now() });
