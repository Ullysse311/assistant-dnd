// Chronique du personnage (2.8, J7) : la frise de sa vie d'aventurier, construite à partir de ce que la base sait déjà,
// enrichie à la main par son joueur (sheet.chronicle, écrit seulement par l'action « chronicle » du moteur).
//
// Droits (tout est décidé ici, jamais par le client) :
//   - le lecteur voit la chronique selon le partage de la fiche (perms.characterLevelFor) : le joueur tout, un membre à
//     qui la fiche est partagée « en entier » les lignes de la fiche (objets, dons, XP, intermèdes, lignes à la main,
//     exploits), « état » seulement ce que la table sait déjà (sorties, soirées, combats, niveaux, chutes, mort),
//     « nom seul » rien (403) ;
//   - les entrées lues pour la construire sont celles publiées au GROUPE (soirées, expéditions, butins, bilans
//     publiés), comme pour un lecteur fictif « la table » : rien du MJ, aucune note privée de qui que ce soit, même
//     quand c'est le MJ qui lit ; les combats sont projetés comme pour un non-MJ (services/recap.js combatSummary) ;
//   - modules éteints (A14) : la chronique elle-même (`chronique`, 403 module_off), et les lignes des modules
//     expéditions, butin, intermèdes, trophées (succès, exploits du Panthéon).
import { parseJson } from '../db/index.js';
import { AppError, notFound } from '../lib/errors.js';
import { characterLevelFor } from '../lib/perms.js';
import { assertModule, campaignOff } from '../lib/modules.js';
import { combatSummary } from './recap.js';
import { compute as achievementsOf } from './achievements.js';
import { AFTER_MS, buildChronicle, factsFromActivity, factsFromLoot, factsFromSheet, gameOfSession, highlights } from '../../shared/chronicle.js';

const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
const rowOf = (ctx, id) => ctx.db.prepare('SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
const groupRows = (ctx, cid, type) => ctx.db.prepare("SELECT id, title, data, created_at, session_id FROM entries WHERE campaign_id = ? AND type = ? AND visibility = 'group' AND deleted_at IS NULL ORDER BY created_at")
  .all(cid, type).map((r) => ({ ...r, data: parseJson(r.data) }));

/** Genres de lignes écartés par les modules éteints de la campagne. */
function offKinds(off) {
  const out = new Set();
  if (off.has('expeditions')) out.add('expedition');
  if (off.has('intermedes')) out.add('downtime');
  if (off.has('trophees')) { out.add('achievement'); out.add('deed'); }
  return out;
}

/** Le personnage est-il celui que son joueur joue habituellement (pour une soirée où il était présent sans le dire) ? */
function isMain(ctx, row) {
  // 4.0 (table-joueurs-2) : un personnage hors Grimoire n'est jamais « le personnage habituel » de celui qui l'a ajouté
  if (parseJson(row.sheet)?.hors) return false;
  const pref = parseJson(ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(row.campaign_id, row.owner_id)?.prefs)?.activeCharacter;
  if (pref) return pref === row.id;
  return ctx.db.prepare("SELECT COUNT(*) AS n FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_extract(sheet, '$.hors') IS NULL").get(row.campaign_id, row.owner_id).n === 1;
}

/** Tous les faits d'un personnage (toutes visibilités ; buildChronicle trie selon le lecteur). */
export function gather(ctx, row, { lang = 'fr', off = campaignOff(ctx, row.campaign_id) } = {}) {
  const cid = row.campaign_id;
  const settings = settingsOf(ctx, cid);
  const sheet = parseJson(row.sheet);
  const facts = [];
  const ownerChars = new Set(ctx.db.prepare("SELECT id FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_extract(sheet, '$.hors') IS NULL").all(cid, row.owner_id).map((c) => c.id));
  const hors = !!sheet?.hors; // table-joueurs-2 : ni la présence ni les distinctions de celui qui l'a ajouté
  const main = isMain(ctx, row);

  // soirées publiées où le personnage était (inscrit, ou son joueur présent avec son personnage habituel)
  const windows = [];
  for (const s of groupRows(ctx, cid, 'session')) {
    const d = s.data || {};
    if (d.status === 'planned') continue;
    const chars = Array.isArray(d.characters) ? d.characters : [];
    const present = Array.isArray(d.present) ? d.present : [];
    const here = chars.includes(row.id) || (main && present.includes(row.owner_id) && !chars.some((c) => ownerChars.has(c)));
    if (!here) continue;
    const at = d.startedAt || s.created_at;
    const end = d.endedAt || (d.status === 'live' ? new Date().toISOString() : new Date((ms(at) || 0) + 4 * 3600 * 1000).toISOString());
    facts.push({ key: `session:${s.id}`, kind: 'session', id: s.id, title: String(s.title || '').slice(0, 160), number: Number.isFinite(Number(d.number)) ? Number(d.number) : null, at, end, game: gameOfSession(d, settings), vis: 'public', ...(d.status === 'live' ? { live: true } : {}) });
    windows.push({ id: s.id, from: ms(at), to: ms(end) });
  }

  // expéditions publiées menées à bien (ou lancées) où le personnage était inscrit
  if (!off.has('expeditions')) {
    const reports = new Set(groupRows(ctx, cid, 'note').filter((n) => n.data?.kind === 'expedition-report').map((n) => n.id));
    for (const e of groupRows(ctx, cid, 'expedition')) {
      const d = e.data || {};
      if (!(Array.isArray(d.signups) && d.signups.some((x) => x && x.characterId === row.id))) continue;
      if (d.status !== 'done' && !d.sessionId) continue;
      const at = d.date && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? `${d.date}T12:00:00.000Z` : d.doneAt || e.created_at;
      facts.push({ key: `exp:${e.id}`, kind: 'expedition', id: e.id, title: String(e.title || '').slice(0, 160), goal: String(d.goal || '').slice(0, 200), at, vis: 'public',
        ...(d.sessionId ? { sessionId: String(d.sessionId) } : {}), ...(d.reportId && reports.has(d.reportId) ? { reportId: d.reportId } : {}), ...(d.status === 'done' ? {} : { open: true }) });
    }
  }

  // combats où le personnage a combattu : créatures vaincues, vues comme les voit la table
  const needle = `"characterId":"${row.id}"`;
  for (const c of ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'ended' AND instr(state, ?) > 0 ORDER BY created_at LIMIT 300").all(cid, needle)) {
    const state = parseJson(c.state);
    if (!(state.order || []).some((x) => x.kind === 'pc' && x.characterId === row.id)) continue;
    const sum = combatSummary(ctx, cid, c, lang);
    if (!sum.defeatedTotal) continue;
    facts.push({ key: `combat:${c.id}`, kind: 'combat', id: c.id, name: sum.name, rounds: sum.rounds, defeated: sum.defeated.slice(0, 12), at: c.created_at, vis: 'public' });
  }

  // activité de la fiche : chutes, niveaux, objets magiques, dons reçus, intermèdes, mort, retraite (lignes filtrées en SQL)
  const acts = ctx.db.prepare(`SELECT id, verb, detail, created_at FROM activity WHERE campaign_id = ? AND character_id = ? AND entry_id IS NULL
      AND (verb IN ('character_died', 'character_status') OR (verb = 'character_action' AND (detail LIKE '%→ 0%' OR detail LIKE '%Niveau %' OR detail LIKE '%Level %'
        OR detail LIKE '%Ajouté :%' OR detail LIKE '%Added:%' OR detail LIKE '%Reçu de %' OR detail LIKE '%Received from %' OR detail LIKE '%Intermède :%' OR detail LIKE '%Downtime:%'
        OR detail LIKE '%Annulé :%' OR detail LIKE '%Undone:%'))) ORDER BY id`).all(cid, row.id);
  facts.push(...factsFromActivity(acts));

  // la fiche : création, niveaux de la montée guidée, XP, exploits du Panthéon
  const fromSheet = factsFromSheet(sheet);
  facts.push(...fromSheet);
  if (!fromSheet.some((f) => f.kind === 'created')) facts.push({ key: 'created:row', kind: 'created', at: row.created_at, vis: 'public' });

  // objets magiques du butin publié
  if (!off.has('butin')) facts.push(...factsFromLoot(groupRows(ctx, cid, 'loot'), row.id));

  // distinctions des bilans de soirée publiés (2.2) : celles du personnage, ou de son joueur un soir où il le jouait
  const attended = new Set(windows.map((w) => w.id));
  for (const n of groupRows(ctx, cid, 'note').filter((x) => x.data?.kind === 'session-recap')) {
    const snap = n.data.snapshot || {};
    const sid = String(n.data.sessionId || snap.session?.id || '');
    for (const d of Array.isArray(snap.distinctions) ? snap.distinctions : []) {
      const who = Array.isArray(d.who) ? d.who : [];
      const mine = who.some((w) => w.characterId === row.id) || (!hors && attended.has(sid) && who.some((w) => !w.characterId && w.userId === row.owner_id))
        || (d.id === 'voice' && attended.has(sid) && who.some((w) => w.name === row.name));
      if (!mine) continue;
      facts.push({ key: `dist:${n.id}:${String(d.id).slice(0, 20)}`, kind: 'distinction', id: String(d.id), n: d.n ?? null, ...(d.avg != null ? { avg: d.avg } : {}), who: who.map((w) => String(w.name || '').slice(0, 80)),
        icon: d.icon || 'star', at: snap.session?.startedAt || n.created_at, sessionId: sid, vis: 'public' });
    }
  }

  // succès du groupe obtenus pendant une soirée du personnage
  if (!off.has('trophees') && windows.length) {
    for (const a of achievementsOf(ctx, { campaignId: cid, user: { lang } }, { lang })) {
      const t = ms(a.earnedAt);
      if (!a.earned || t === null || !windows.some((w) => t >= w.from && t <= w.to + AFTER_MS)) continue;
      facts.push({ key: `ach:${a.id}`, kind: 'achievement', id: a.id, title: a.title, detail: a.detail, icon: a.icon, at: a.earnedAt, vis: 'public' });
    }
  }
  return facts;
}

/** Résumé du personnage pour l'en-tête de la chronique, selon ce que le lecteur voit de la fiche. */
function head(row, access) {
  const s = parseJson(row.sheet);
  const out = { id: row.id, name: row.name, status: row.status, ownerId: row.owner_id, ownerName: row.owner_name, access, portrait: s.portrait || null };
  if (s.hors) out.hors = true; // 4.0 (table-joueurs-2) : en-tête « hors Grimoire »
  if (access !== 'name') {
    const classes = (Array.isArray(s.classes) ? s.classes : []).map((c) => ({ id: c.id, level: c.level, subclass: c.subclass || null }));
    Object.assign(out, { species: s.species || null, classes, level: s.level ?? classes.reduce((n, c) => n + (Number(c.level) || 0), 0) });
  }
  if (row.status === 'dead' && s.epitaph) out.epitaph = String(s.epitaph).slice(0, 500);
  return out;
}

/** Niveau d'accès d'un lecteur à la chronique (403 pour un personnage partagé « nom seul »). */
function readable(ctx, actor, id) {
  assertModule(ctx, actor, 'chronique');
  const row = rowOf(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  const access = characterLevelFor(actor, row);
  if (access === 'name') throw new AppError(403, 'chronicle_private', 'Le joueur de ce personnage ne partage pas sa chronique.');
  return { row, access };
}

/**
 * Chronique d'un personnage pour l'acteur : { character, items, hidden, counts, editable }.
 * `hidden` (lignes masquées, pour les rendre) et `editable` seulement pour le joueur du personnage.
 */
export function get(ctx, actor, id) {
  const { row, access } = readable(ctx, actor, id);
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  const off = campaignOff(ctx, row.campaign_id);
  const r = buildChronicle(gather(ctx, row, { lang, off }), { access, manual: parseJson(row.sheet).chronicle, off: offKinds(off) });
  const editable = access === 'owner' && actor.role !== 'guest';
  return { character: head(row, access), items: r.items, hidden: editable ? r.hidden : [], counts: r.counts, editable };
}

/**
 * Chroniques pour le livre de campagne : les personnages dont l'acteur voit au moins l'état, lignes marquantes
 * seulement (sans l'XP, 40 lignes au plus chacun) ; rien quand le module est éteint.
 */
export function forBook(ctx, actor) {
  const off = campaignOff(ctx, actor.campaignId);
  if (off.has('chronique')) return [];
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  const rows = ctx.db.prepare("SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.campaign_id = ? ORDER BY CASE c.status WHEN 'active' THEN 0 WHEN 'retired' THEN 1 ELSE 2 END, c.name COLLATE NOCASE LIMIT 60").all(actor.campaignId);
  const out = [];
  for (const row of rows) {
    const access = characterLevelFor(actor, row);
    if (access === 'name') continue;
    const r = buildChronicle(gather(ctx, row, { lang, off }), { access, manual: parseJson(row.sheet).chronicle, off: offKinds(off) });
    const items = highlights(r.items, 40);
    // une chronique qui n'a encore que sa première ligne (« Début de l'aventure ») n'a pas sa place dans l'annexe
    if (!items.some((f) => f.kind !== 'created' || (f.children || []).length)) continue;
    out.push({ character: head(row, access), items, counts: r.counts });
  }
  return out;
}
