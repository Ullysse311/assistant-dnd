// Bilan de la soirée (récapitulatif) et statistiques de la compagnie.
//
// Le bilan est calculé côté serveur pour le GROUPE, jamais pour le lecteur : c'est ce qui s'affiche sur l'écran de table
// et se publie dans le journal. Il ne contient donc que ce que tous les membres peuvent voir :
//   - jets : ceux des joueurs publiés au groupe (jamais un jet privé ni un jet « au MJ », jamais un jet du MJ) ; le détail
//     par joueur (20 et 1 naturels, plus haut total, dégâts de ses jets) seulement pour qui partage ses statistiques de
//     dés (préférence diceStats, comme GET …/dice/stats) ; les totaux de la table comptent tous les jets publics ;
//   - combats : projection d'un non-MJ (aucune créature cachée, aucune ligne secrète du meneur) ;
//   - compagnie : dégâts subis et jets contre la mort des personnages partagés « en entier » avec le groupe, chutes à 0 PV
//     des personnages dont l'état de santé est partagé ; rien pour un personnage partagé « nom seul » ;
//   - butins, quêtes et citations publiés au groupe ; XP attribuée par le MJ (personnages dont le groupe voit plus que le nom).
// Le MJ ouvre le bilan, retire des lignes (session.data.recapCard.hidden), l'affiche sur l'écran de table (recapCard.tv)
// et le publie d'un geste : une note du MJ publiée au groupe (data.kind « session-recap », data.snapshot = le bilan sans
// les lignes retirées), modifiable ensuite comme toute note. Les joueurs ne lisent le bilan qu'une fois publié.
// 4.2 (bilan-fiche) : dans une campagne tenue par les joueurs (shared/tenue.js, geste `bilan`), tout membre `player` tient
// le bilan comme le MJ (brouillon, lignes retirées, écran de table, publication) ; jamais un invité, l'écran de table ni
// un MJ invité d'expédition au rôle `guest` (perms.peutCommeMj). Rien de secret ne s'ouvre : le bilan est déjà calculé
// pour le groupe. La note publiée y est une page commune (collab) : un autre joueur la met à jour en republiant.
// Seul ce service écrit recapCard (entries.update le garde intact, services/sessions.js le recopie).
import { parseJson, toJson } from '../db/index.js';
import { now, sha256 } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { int } from '../lib/validate.js';
import { canReadEntry, canWriteEntry, peutCommeMj } from '../lib/perms.js';
import { project as projectCombat } from './combat.js';
import { worldNow } from './sessions.js';
import { hpState } from './characters.js';
import * as entries from './entries.js';
import { notifyMembers } from './notifications.js';
import { totalCp } from '../../shared/loot.js';
import { RECAP_V, KEY_RE, MAX_HIDDEN, applyHidden, distinctionsOf, recapMarkdown, tr } from '../../shared/recap.js';
import { estJoueurs } from '../../shared/tenue.js';

/**
 * Qui tient le bilan (brouillon, lignes retirées, écran de table, publication) : le MJ de la campagne ; 4.2, dans une
 * campagne tenue par les joueurs, tout membre `player` (geste `bilan` de shared/tenue.js). Personne d'autre.
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor
 */
export const tientBilan = (ctx, actor) => (actor.isGm && actor.role === 'gm') || peutCommeMj(ctx, actor, 'bilan');
const mustHold = (ctx, actor) => { if (!tientBilan(ctx, actor)) throw forbidden('Réservé au MJ.'); };
const minutes = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000)) || 0;
const contentLang = (settings) => (settings?.lang === 'en' ? 'en' : 'fr');
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);

// ------------------------------------------------------------ données de la campagne
/** Membres : id → { id, name, role, consent (statistiques de dés partagées) }. */
function memberMap(ctx, cid) {
  const out = new Map();
  for (const m of ctx.db.prepare('SELECT u.id, u.display_name, u.username, u.prefs, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?').all(cid)) {
    out.set(m.id, { id: m.id, name: m.display_name || m.username, role: m.role, consent: parseJson(m.prefs).diceStats === true });
  }
  return out;
}
/** Personnages : id → { id, ownerId, name, share (partage avec le groupe), status }. */
function charMap(ctx, cid) {
  return new Map(ctx.db.prepare('SELECT id, owner_id, name, share_group, status FROM characters WHERE campaign_id = ?').all(cid)
    .map((c) => [c.id, { id: c.id, ownerId: c.owner_id, name: c.name, share: c.share_group || 'full', status: c.status }]));
}

/** Nom affiché d'un joueur dans le bilan : son personnage de la soirée (un seul), sinon son nom. */
function personName(members, chars, uid, sessChars) {
  const mine = [...chars.values()].filter((c) => c.ownerId === uid && c.share !== 'name');
  const tonight = mine.filter((c) => sessChars.has(c.id));
  const pick = tonight.length === 1 ? tonight[0] : (!tonight.length && mine.filter((c) => c.status === 'active').length === 1 ? mine.find((c) => c.status === 'active') : null);
  return pick ? pick.name : members.get(uid)?.name || '?';
}

// ------------------------------------------------------------ jets publics des joueurs
const DAMAGE_LABEL = /d[ée]g[âa]ts|damage|\bdmg\b/i;
const SAVAGE = /^(.*?)\s*·\s*(?:Savage Attacker|Sauvagerie martiale)(?: \([^)]*\))?\s*([12])\s*$/;
/** Jet de dégâts : marqué comme tel par le moteur, ou sans d20 et libellé « Dégâts… » / « Damage… ». */
export function isDamageRoll(result, label) {
  if (!result) return false;
  if (result.kind === 'damage') return true;
  return result.nat == null && DAMAGE_LABEL.test(String(label || result.label || ''));
}

/**
 * Résumé des jets publics (rows : lignes de dice_rolls). Seuls les jets des joueurs comptent (pas ceux du MJ).
 * Savage Attacker (deux jets de dégâts, un seul gardé) : le meilleur des deux compte, une seule fois.
 * → { total, d20, sum, nat20, nat1, dealt, dealtRolls, people: Map(uid → …), byChar: Map(clé → …) }
 */
export function summarizeRolls(rows, members) {
  const S = { total: 0, d20: 0, sum: 0, nat20: 0, nat1: 0, dealt: 0, dealtRolls: 0, people: new Map(), byChar: new Map() };
  const savage = new Map();
  for (const r of rows) {
    const m = members.get(r.user_id);
    if (!m || m.role !== 'player') continue;
    let x; try { x = typeof r.result === 'string' ? JSON.parse(r.result) : r.result; } catch { continue; }
    if (!x || typeof x !== 'object') continue;
    const label = String(r.label || x.label || '');
    const p = S.people.get(m.id) || { userId: m.id, rolls: 0, d20: 0, sum: 0, nat20: 0, nat1: 0, best: null };
    S.people.set(m.id, p);
    S.total++; p.rolls++;
    const nat = Number(x.nat);
    if (x.nat != null && Number.isFinite(nat)) {
      S.d20++; S.sum += nat; p.d20++; p.sum += nat;
      if (nat === 20) { S.nat20++; p.nat20++; }
      if (nat === 1) { S.nat1++; p.nat1++; }
      const tot = Number(x.total);
      if (Number.isFinite(tot) && (!p.best || tot > p.best.total)) p.best = { total: tot, label: label.slice(0, 80) };
    } else if (isDamageRoll(x, label)) {
      let v = Math.max(0, Number(x.total) || 0);
      const ck = r.character_id || `u:${m.id}`;
      const c = S.byChar.get(ck) || { characterId: r.character_id || null, userId: m.id, dealt: 0, dealtRolls: 0, bigHit: null };
      S.byChar.set(ck, c);
      const sv = SAVAGE.exec(label);
      let counted = true;
      if (sv && sv[2] === '2' && savage.get(ck)?.base === sv[1]) {
        // second jet de Savage Attacker : seul le meilleur des deux est gardé
        const first = savage.get(ck).v;
        savage.delete(ck);
        v = Math.max(0, v - first);
        counted = false;
        const kept = first + v;
        if (!c.bigHit || kept > c.bigHit.total) c.bigHit = { total: kept, label: sv[1].slice(0, 80) };
      } else {
        if (sv && sv[2] === '1') savage.set(ck, { base: sv[1], v }); else savage.delete(ck);
        if (!c.bigHit || v > c.bigHit.total) c.bigHit = { total: v, label: (sv ? sv[1] : label).slice(0, 80) };
      }
      S.dealt += v; c.dealt += v;
      if (counted) { S.dealtRolls++; c.dealtRolls++; }
    }
  }
  return S;
}
const avgOf = (sum, n) => (n ? Math.round((sum / n) * 10) / 10 : null);

// ------------------------------------------------------------ actions des personnages (dégâts subis, chutes, jets contre la mort)
const DMG = /^[−-]\s?(\d+)\s*(?:PV|HP)$/;
const UNDO_DMG = /^(?:Annulé\s*:\s*|Undone:\s*)[−-]\s?(\d+)\s*(?:PV|HP)$/;
const DROP = /(?:PV|HP) (\d+) → 0(?!\d)/;
const HEAL = /^\+\s?(\d+)\s*(?:PV|HP)$/;
const UNDO_HEAL = /^(?:Annulé\s*:\s*|Undone:\s*)\+\s?(\d+)\s*(?:PV|HP)$/;
const HP_MOVE = /(?:PV|HP) (\d+) → (\d+)/;
const DEATH = /^(?:Jet contre la mort|Death Saving Throw)\s*:\s*(.*)$/i;
/**
 * Résumé des actions de personnage (rows : lignes de activity). Dégâts subis, soins reçus (PV vraiment rendus, sans
 * dépasser le maximum) et jets contre la mort : seulement pour un personnage partagé « en entier » avec le groupe ;
 * chutes à 0 PV : aussi pour un partage « état » (l'état de santé est alors visible de tous).
 * → Map(characterId → { taken, healed, falls, death: { success, failure, nat20, stable } })
 */
export function summarizeActions(rows, chars) {
  const out = new Map();
  for (const a of rows) {
    const c = chars.get(a.character_id);
    if (!c || c.share === 'name') continue;
    let det; try { det = typeof a.detail === 'string' ? JSON.parse(a.detail) : a.detail; } catch { continue; }
    if (!det) continue;
    const v = det.i18n?.fr || det.i18n?.en || det;
    const q = String(v.q ?? det.q ?? '').trim(), d = String(v.d ?? det.d ?? '');
    const cur = out.get(c.id) || { taken: 0, healed: 0, falls: 0, death: { success: 0, failure: 0, nat20: 0, stable: 0 } };
    const full = c.share === 'full';
    let m;
    if (full && (m = DMG.exec(q))) cur.taken += Number(m[1]);
    else if (full && (m = UNDO_DMG.exec(q))) cur.taken = Math.max(0, cur.taken - Number(m[1]));
    else if (full && (m = HEAL.exec(q))) { const mv = HP_MOVE.exec(d); cur.healed += mv ? Math.max(0, Number(mv[2]) - Number(mv[1])) : Number(m[1]); }
    else if (full && (m = UNDO_HEAL.exec(q))) cur.healed = Math.max(0, cur.healed - Number(m[1]));
    if ((m = DROP.exec(d)) && Number(m[1]) > 0 && (DMG.test(q) || /^(?:PV|HP) = 0$/.test(q))) cur.falls++;
    if (full && (m = DEATH.exec(q))) {
      const w = m[1].trim().toLowerCase();
      if (/^(?:20 naturel|natural 20)/.test(w)) cur.death.nat20++;
      else if (/^(?:1 naturel|natural 1)\b/.test(w)) cur.death.failure += 2;
      else if (/^(?:succès|success)/.test(w)) cur.death.success++;
      else if (/^(?:échec|failure)/.test(w)) cur.death.failure++;
    } else if (full && /^(?:Stabilisé|Stabilized)$/.test(q)) cur.death.stable++;
    out.set(c.id, cur);
  }
  return out;
}

// ------------------------------------------------------------ combats vus par le groupe
/** Lecteur fictif « le groupe » : ni MJ, propriétaire de rien, partage de chaque personnage = partage avec le groupe. */
const groupViewer = (cid, lang) => ({ user: { id: '\u0000group', lang }, userId: '\u0000group', campaignId: cid, role: 'player', isGm: false });
const baseName = (n) => String(n || '').replace(/\s+\d+$/, '').trim() || String(n || '');
/** Un combat vu par le groupe : rounds, créatures visibles, vaincues (par nom de base, sur l'effectif). */
export function combatSummary(ctx, cid, row, lang) {
  const v = projectCombat(ctx, groupViewer(cid, lang), row);
  const foes = v.order.filter((c) => c.kind === 'npc');
  const totals = new Map(), down = new Map();
  for (const c of foes) totals.set(baseName(c.name), (totals.get(baseName(c.name)) || 0) + 1);
  for (const c of foes.filter((x) => x.hpState === 'down' || x.hpState === 'dead')) down.set(baseName(c.name), (down.get(baseName(c.name)) || 0) + 1);
  const defeated = [...down].map(([name, n]) => ({ name, n, of: totals.get(name) || n }));
  return { key: `combat:${row.id}`, id: row.id, name: v.name || '', rounds: v.round, status: v.status, foes: foes.length, defeated, defeatedTotal: defeated.reduce((n, x) => n + x.n, 0) };
}

// ------------------------------------------------------------ fenêtre d'une soirée
function windowOf(row) {
  const d = parseJson(row.data);
  return { d, from: d.startedAt || row.created_at, to: d.endedAt || now(), live: d.status === 'live' };
}
/** Durée de pause dans la fenêtre (historique data.pauses et pause en cours), en minutes. */
export function pausedMinutes(d, from, to) {
  let n = 0;
  const clip = (a, b) => { const x = a > from ? a : from, y = b < to ? b : to; if (y > x) n += minutes(x, y); };
  for (const p of Array.isArray(d.pauses) ? d.pauses : []) if (p?.from && p?.to) clip(p.from, p.to);
  if (d.pause?.at) clip(d.pause.at, to);
  return n;
}

/** Quêtes publiées touchées pendant la soirée : nouvelles, statut changé, ou avancées (fiche modifiée). */
function questsIn(ctx, cid, from, to) {
  const rows = ctx.db.prepare(`SELECT id, title, data, created_at, updated_at, revealed_at FROM entries WHERE campaign_id = @cid AND type = 'quest' AND visibility = 'group' AND deleted_at IS NULL
      AND ((updated_at >= @from AND updated_at <= @to) OR (created_at >= @from AND created_at <= @to) OR (revealed_at >= @from AND revealed_at <= @to)) ORDER BY updated_at DESC LIMIT 30`).all({ cid, from, to });
  const out = [];
  for (const q of rows) {
    const status = parseJson(q.data).status || 'open';
    // état au début de la soirée : la première révision enregistrée après le début (elle garde la version d'avant)
    const rev = ctx.db.prepare('SELECT data, visibility FROM entry_revisions WHERE entry_id = ? AND created_at >= ? ORDER BY id LIMIT 1').get(q.id, from);
    const isNew = (q.created_at >= from && q.created_at <= to) || (rev && rev.visibility !== 'group') || (q.revealed_at && q.revealed_at >= from && q.revealed_at <= to && !rev);
    const before = rev ? parseJson(rev.data).status || 'open' : status;
    const change = isNew ? 'new' : before !== status ? 'status' : (rev ? 'updated' : null);
    if (!change) continue;
    out.push({ key: `quest:${q.id}`, id: q.id, title: q.title, status, before: change === 'status' ? before : null, change });
  }
  return out.slice(0, 12);
}

/** Citations publiées pendant la soirée (mur des citations ou ligne « Citation » du fil). */
function quotesIn(ctx, cid, sid, from, to) {
  return ctx.db.prepare(`SELECT id, title, body, data, created_at FROM entries WHERE campaign_id = @cid AND visibility = 'group' AND deleted_at IS NULL AND created_at >= @from AND created_at <= @to
      AND (type = 'quote' OR (type = 'event' AND session_id = @sid AND data_kind = 'quote')) ORDER BY created_at LIMIT 20`).all({ cid, sid, from, to })
    .map((r) => { const d = parseJson(r.data); return { key: `quote:${r.id}`, id: r.id, text: String(r.body || r.title || '').trim().slice(0, 300), author: typeof d.author === 'string' ? d.author.trim().slice(0, 80) : '' }; })
    .filter((q) => q.text);
}

const lootOf = (row) => {
  const d = parseJson(row.data);
  const items = (Array.isArray(d.items) ? d.items : []).filter((i) => i && i.name).map((i) => ({ name: String(i.name).slice(0, 80), qty: Math.max(1, Number(i.qty ?? 1) || 1) }));
  return { key: `loot:${row.id}`, id: row.id, title: row.title, gp: Math.round(totalCp({ coins: d.coins || {} })) / 100, items: items.slice(0, 12), itemCount: items.reduce((n, i) => n + i.qty, 0) };
};

// ------------------------------------------------------------ le bilan d'une soirée
/** Bilan complet d'une soirée pour le groupe (sans les retraits du MJ). */
export function build(ctx, cid, row) {
  const { d, from, to, live } = windowOf(row);
  const settings = settingsOf(ctx, cid);
  const lang = contentLang(settings);
  const members = memberMap(ctx, cid);
  const chars = charMap(ctx, cid);
  const sessChars = new Set(Array.isArray(d.characters) ? d.characters : []);
  const nameOf = (uid) => personName(members, chars, uid, sessChars);

  // jets publics
  const R = summarizeRolls(ctx.db.prepare("SELECT user_id, character_id, label, result FROM dice_rolls WHERE campaign_id = ? AND visibility = 'group' AND created_at >= ? AND created_at <= ? ORDER BY created_at, rowid").all(cid, from, to), members);
  const consenting = (uid) => members.get(uid)?.consent === true;
  const people = [...R.people.values()].filter((p) => consenting(p.userId))
    .map((p) => ({ key: `roll:${p.userId}`, userId: p.userId, name: nameOf(p.userId), player: members.get(p.userId)?.name || '', rolls: p.rolls, d20: p.d20, avg: avgOf(p.sum, p.d20), nat20: p.nat20, nat1: p.nat1, best: p.best }))
    .sort((a, b) => b.rolls - a.rolls || a.name.localeCompare(b.name));
  const withheld = [...R.people.values()].filter((p) => !consenting(p.userId)).length;

  // combats lancés pendant la soirée
  const combats = ctx.db.prepare('SELECT * FROM combats WHERE campaign_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at LIMIT 20').all(cid, from, to).map((r) => combatSummary(ctx, cid, r, lang));

  // la compagnie : actions des personnages et dégâts de leurs jets publics
  const acts = summarizeActions(ctx.db.prepare("SELECT character_id, detail FROM activity WHERE campaign_id = ? AND verb = 'character_action' AND character_id IS NOT NULL AND created_at >= ? AND created_at <= ? ORDER BY id").all(cid, from, to), chars);
  const partyMap = new Map();
  const ensure = (id) => {
    if (!partyMap.has(id)) {
      const c = chars.get(id);
      partyMap.set(id, { key: `pc:${id}`, characterId: id, name: c?.name || '?', player: members.get(c?.ownerId)?.name || '', taken: 0, healed: 0, falls: 0, death: null, dealt: 0, dealtRolls: 0, bigHit: null, alive: true });
    }
    return partyMap.get(id);
  };
  for (const [id, a] of acts) {
    if (!a.taken && !a.healed && !a.falls && !a.death.success && !a.death.failure && !a.death.nat20 && !a.death.stable) continue;
    const p = ensure(id);
    p.taken = a.taken; p.healed = a.healed; p.falls = a.falls;
    if (a.death.success || a.death.failure || a.death.nat20 || a.death.stable) p.death = a.death;
  }
  const rollers = [];
  for (const c of R.byChar.values()) {
    if (!consenting(c.userId)) continue;
    const ch = c.characterId ? chars.get(c.characterId) : null;
    if (ch && ch.share !== 'name' && ch.ownerId === c.userId) {
      const p = ensure(ch.id);
      p.dealt = c.dealt; p.dealtRolls = c.dealtRolls; p.bigHit = c.bigHit;
    } else rollers.push({ characterId: null, userId: c.userId, name: nameOf(c.userId), dealt: c.dealt, dealtRolls: c.dealtRolls, bigHit: c.bigHit, taken: 0, healed: 0, falls: 0, alive: true });
  }
  for (const p of partyMap.values()) {
    if (!p.falls) continue;
    const c = ctx.db.prepare('SELECT sheet, status FROM characters WHERE id = ?').get(p.characterId);
    p.alive = !!c && hpState(parseJson(c.sheet), c.status) !== 'dead';
  }
  const party = [...partyMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  // butins publiés liés à la soirée
  const loot = ctx.db.prepare("SELECT id, title, data FROM entries WHERE campaign_id = ? AND type = 'loot' AND visibility = 'group' AND deleted_at IS NULL AND (session_id = ? OR json_extract(data, '$.sessionId') = ?) ORDER BY created_at LIMIT 30")
    .all(cid, row.id, row.id).map(lootOf);

  // XP du MJ pour la soirée (liée à la soirée, ou attribuée pendant)
  const xpRows = ctx.db.prepare(`SELECT character_id, character_name, SUM(amount) AS amount FROM xp_awards WHERE campaign_id = ? AND removed_at IS NULL
      AND (session_id = ? OR (session_id IS NULL AND created_at >= ? AND created_at <= ?)) GROUP BY character_id`).all(cid, row.id, from, to);
  const xp = xpRows.filter((x) => x.amount && chars.get(x.character_id)?.share !== 'name')
    .map((x) => ({ key: `xp:${x.character_id}`, characterId: x.character_id, name: chars.get(x.character_id)?.name || x.character_name || '?', amount: x.amount }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

  const quests = questsIn(ctx, cid, from, to);
  const quotes = quotesIn(ctx, cid, row.id, from, to);

  // temps : de jeu (pauses retirées) et passé dans le monde (horloge et date en jeu, relevées au début et à la fin)
  const paused = pausedMinutes(d, from, to);
  const w0 = Number.isFinite(d.world0) ? d.world0 : null;
  const w1 = Number.isFinite(d.world1) ? d.world1 : live ? worldNow(settings) : null;
  const world = w0 != null && w1 != null && w1 > w0 ? w1 - w0 : null;

  const distinctions = distinctionsOf({
    people: people.map((p) => ({ userId: p.userId, name: p.name, rolls: p.rolls, d20: p.d20, avg: p.avg, nat20: p.nat20, nat1: p.nat1, best: p.best })),
    chars: [...party.map((p) => ({ characterId: p.characterId, name: p.name, dealt: p.dealt, dealtRolls: p.dealtRolls, bigHit: p.bigHit, taken: p.taken, healed: p.healed, falls: p.falls, alive: p.alive })), ...rollers],
    quotes,
  });

  return {
    v: RECAP_V,
    session: { id: row.id, title: row.title, number: d.number ?? null, status: d.status || 'ended', startedAt: from, endedAt: d.endedAt || null, date: d.date || String(from).slice(0, 10), gameDate: d.gameDate || null },
    lang,
    time: { played: Math.max(0, minutes(from, to) - paused), paused, world },
    rolls: { key: 'dice', total: R.total, d20: R.d20, avg: avgOf(R.sum, R.d20), nat20: R.nat20, nat1: R.nat1, dealt: R.dealt, people, withheld },
    combats,
    party: party.map(({ dealtRolls: _d, alive: _a, ...p }) => p),
    loot,
    xp,
    quests,
    quotes,
    distinctions,
    at: now(),
  };
}

// ------------------------------------------------------------ état du MJ (lignes retirées, écran de table, publication)
function sessionRow(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'session' || !canReadEntry(ctx, actor, row) || row.deleted_at) throw notFound('Session introuvable.');
  return row;
}
export function cardOf(d) {
  const c = d?.recapCard && typeof d.recapCard === 'object' ? d.recapCard : {};
  return { hidden: Array.isArray(c.hidden) ? c.hidden.filter((k) => typeof k === 'string' && KEY_RE.test(k)).slice(0, MAX_HIDDEN) : [], tv: c.tv === true, tvAt: c.tvAt || null, entryId: c.entryId || null, publishedAt: c.publishedAt || null, by: c.by || null };
}
/** Écrit recapCard dans la session (le seul chemin d'écriture) ; le temps réel prévient les lecteurs de la session. */
function writeCard(ctx, id, fn) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  const d = parseJson(row.data);
  d.recapCard = fn(cardOf(d));
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(d), now(), id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  entries.notify(ctx, after, 'updated');
  return d.recapCard;
}
/** La note publiée, si elle existe encore et que l'acteur peut la lire. */
function publishedOf(ctx, actor, card) {
  if (!card.entryId) return null;
  const e = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(card.entryId);
  if (!e || e.deleted_at || e.type !== 'note' || !canReadEntry(ctx, actor, e)) return null;
  const d = parseJson(e.data);
  if (d.kind !== 'session-recap' || !d.snapshot) return null;
  return { row: e, data: d, info: { entryId: e.id, at: card.publishedAt || e.created_at, visibility: e.visibility, edited: !!d.bodyHash && sha256(e.body || '') !== d.bodyHash } };
}
function assertStarted(row) {
  const d = parseJson(row.data);
  if (!['live', 'ended'].includes(d.status) || !(d.startedAt || row.created_at)) throw bad('Cette session n’a pas encore commencé.', 'recap_not_started');
}
const displayCount = (ctx, cid) => ctx.db.prepare('SELECT COUNT(*) n FROM display_tokens WHERE campaign_id = ? AND revoked_at IS NULL').get(cid).n;

/**
 * Bilan d'une soirée pour un membre. MJ (ou joueur d'une campagne tenue par les joueurs) : le bilan calculé à l'instant
 * (pour le groupe), avec ses lignes retirées (hidden), l'état de l'écran de table et de la publication. Joueur ou
 * invité : le bilan publié (sans les lignes retirées), sinon 404 recap_unpublished.
 */
export function get(ctx, actor, sessionId) {
  const row = sessionRow(ctx, actor, sessionId);
  const card = cardOf(parseJson(row.data));
  const pub = publishedOf(ctx, actor, card);
  if (tientBilan(ctx, actor)) {
    assertStarted(row);
    return { ...build(ctx, actor.campaignId, row), hidden: card.hidden, tv: card.tv, tvAt: card.tvAt, published: pub?.info || null, displays: displayCount(ctx, actor.campaignId), canEdit: true };
  }
  if (!pub || pub.row.visibility !== 'group') throw new AppError(404, 'recap_unpublished', 'Le bilan de cette session n’est pas encore publié.');
  return { ...pub.data.snapshot, hidden: [], published: pub.info, canEdit: false };
}

/** MJ : lignes retirées (hidden) et affichage sur l'écran de table (tv). Une seule soirée à la fois sur l'écran. */
export function setCard(ctx, actor, sessionId, input = {}) {
  mustHold(ctx, actor);
  const row = sessionRow(ctx, actor, sessionId);
  assertStarted(row);
  let hidden;
  if (input.hidden !== undefined) {
    if (!Array.isArray(input.hidden) || input.hidden.length > MAX_HIDDEN) throw bad('Liste de lignes invalide.', 'bad_hidden');
    hidden = [...new Set(input.hidden.map(String))];
    if (hidden.some((k) => !KEY_RE.test(k))) throw bad('Liste de lignes invalide.', 'bad_hidden');
  }
  const tv = input.tv === undefined ? undefined : input.tv === true;
  if (tv) {
    // une seule soirée affichée : les autres quittent l'écran
    const others = ctx.db.prepare("SELECT id FROM entries WHERE campaign_id = ? AND type = 'session' AND id <> ? AND json_extract(data, '$.recapCard.tv') = 1").all(actor.campaignId, row.id);
    for (const o of others) writeCard(ctx, o.id, (c) => ({ ...c, tv: false }));
  }
  const card = writeCard(ctx, row.id, (c) => ({ ...c, ...(hidden ? { hidden } : {}), ...(tv !== undefined ? { tv, tvAt: tv ? now() : c.tvAt } : {}) }));
  // déjà publié : la note suit (lignes retirées ou remises)
  if (hidden && card.entryId) publishInto(ctx, actor, row.id, { notify: false, onlyIfPublished: true });
  return get(ctx, actor, row.id);
}

/**
 * Publie le bilan dans le journal (MJ) : une note publiée au groupe, liée aux quêtes et aux butins cités. Republier
 * met la note à jour (le texte n'est remplacé que s'il n'a pas été modifié à la main). Les membres sont prévenus à la
 * première publication.
 */
export function publish(ctx, actor, sessionId) {
  mustHold(ctx, actor);
  const row = sessionRow(ctx, actor, sessionId);
  assertStarted(row);
  return { ...publishInto(ctx, actor, row.id, { notify: true }), recap: get(ctx, actor, row.id) };
}

function publishInto(ctx, actor, sessionId, { notify = true, onlyIfPublished = false } = {}) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(sessionId);
  const card = cardOf(parseJson(row.data));
  const recap = build(ctx, actor.campaignId, row);
  const snapshot = applyHidden(recap, card.hidden);
  const lang = recap.lang;
  let date = '';
  try { date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${recap.session.date}T12:00:00Z`)); } catch { date = recap.session.date; }
  const body = entries.autoLink(ctx, actor, recapMarkdown(snapshot, lang, { date }), { groupOnly: true });
  const title = tr(lang, 'recap.md.title', { title: row.title }).slice(0, 200);
  const prev = card.entryId ? ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(card.entryId) : null;
  const joueurs = estJoueurs(settingsOf(ctx, actor.campaignId));
  // 4.2 : entre joueurs, une note qu'il ne peut plus modifier (rendue privée par son auteur, ou publiée par le MJ d'avant
  // la bascule) n'est pas reprise : une nouvelle note est publiée à sa place (le mode normal ne change pas)
  const alive = prev && !prev.deleted_at && prev.type === 'note' && parseJson(prev.data).kind === 'session-recap'
    && (!joueurs || (canReadEntry(ctx, actor, prev) && canWriteEntry(actor, prev)));
  if (onlyIfPublished && !alive) return { entry: null, bodyKept: false };
  let entry, bodyKept = false;
  const data = { kind: 'session-recap', sessionId: row.id, tags: [lang === 'en' ? 'recap' : 'bilan'], snapshot, bodyHash: sha256(body) };
  if (alive) {
    const pd = parseJson(prev.data);
    bodyKept = !!pd.bodyHash && sha256(prev.body || '') !== pd.bodyHash;
    const patch = { data: { ...pd, ...data, bodyHash: bodyKept ? pd.bodyHash : data.bodyHash } };
    if (!bodyKept) { patch.body = body; patch.title = title; }
    if (prev.visibility !== 'group' && prev.owner_id === actor.userId && !onlyIfPublished) patch.visibility = 'group';
    entry = entries.update(ctx, actor, prev.id, patch);
  } else {
    // 4.2 : entre joueurs, page commune (tout joueur la met à jour en republiant) ; sinon la note du MJ
    entry = entries.create(ctx, actor, { type: 'note', title, body, visibility: 'group', collab: joueurs, data });
  }
  const first = !card.publishedAt || !alive;
  writeCard(ctx, row.id, (c) => ({ ...c, entryId: entry.id, publishedAt: first ? now() : c.publishedAt || now(), by: actor.userId }));
  if (notify && first) notifyMembers(ctx, actor.campaignId, 'recap', { entryId: entry.id, sessionId: row.id, title: row.title }, { except: [actor.userId] });
  return { entry: { id: entry.id, title: entry.title, visibility: entry.visibility }, bodyKept };
}

/**
 * Soirées et leurs bilans : MJ (ou joueur d'une campagne tenue par les joueurs), toutes les soirées commencées ; joueur
 * ou invité, seulement les bilans publiés.
 */
export function list(ctx, actor, { limit = 40 } = {}) {
  const n = int(limit ?? 40, { name: 'limite', min: 1, max: 200 });
  const rows = ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL
      AND data_status IN ('live', 'ended') ORDER BY COALESCE(json_extract(data, '$.startedAt'), created_at) DESC LIMIT ?`).all(actor.campaignId, n);
  const gm = tientBilan(ctx, actor);
  const out = [];
  for (const r of rows) {
    const d = parseJson(r.data);
    const card = cardOf(d);
    const pub = publishedOf(ctx, actor, card);
    if (!gm && (!pub || pub.row.visibility !== 'group')) continue;
    out.push({ sessionId: r.id, title: r.title, number: d.number ?? null, status: d.status, startedAt: d.startedAt || r.created_at, endedAt: d.endedAt || null, published: pub?.info || null, ...(gm ? { tv: card.tv, hidden: card.hidden.length } : {}) });
  }
  return out;
}

// ------------------------------------------------------------ écran de table
/**
 * Bilan affiché sur l'écran de table : celui de la soirée que le MJ y a envoyé (recapCard.tv), tant qu'une nouvelle
 * soirée n'a pas commencé depuis ; toujours sans les lignes retirées, et déjà réduit à ce que voit le groupe.
 */
export function forDisplay(ctx, cid) {
  const row = ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL
      AND json_extract(data, '$.recapCard.tv') = 1 ORDER BY json_extract(data, '$.recapCard.tvAt') DESC LIMIT 1`).get(cid);
  if (!row) return null;
  const card = cardOf(parseJson(row.data));
  const newer = ctx.db.prepare(`SELECT 1 FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL AND id <> ?
      AND data_status = 'live' AND COALESCE(json_extract(data, '$.startedAt'), created_at) > ?`).get(cid, row.id, card.tvAt || '');
  if (newer) return null;
  const e = card.entryId ? ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(card.entryId) : null;
  const snap = e && !e.deleted_at && e.visibility === 'group' ? parseJson(e.data).snapshot : null;
  return snap || applyHidden(build(ctx, cid, row), card.hidden);
}

// ------------------------------------------------------------ statistiques de la compagnie
/**
 * Statistiques sur toutes les soirées (commencées) de la campagne, calculées comme le bilan (ce que voit le groupe) :
 * par soirée (série des graphiques), par joueur et pour la compagnie. Le détail des dés d'un joueur (jets, moyenne du
 * d20, 20 et 1 naturels, dégâts de ses jets) n'est montré qu'à lui-même, ou à tous s'il partage ses statistiques de dés.
 * year (3.2) : seulement les soirées commencées cette année-là (rétrospective « La saison », services/saison.js).
 */
export function partyStats(ctx, actor, { year = null } = {}) {
  const cid = actor.campaignId;
  // 3.2 (VP14, rétrospective « La saison ») : une année seulement (soirées commencées cette année-là)
  const inYear = (from) => !year || String(from || '').slice(0, 4) === String(year);
  const lang = contentLang(settingsOf(ctx, cid));
  const members = memberMap(ctx, cid);
  const chars = charMap(ctx, cid);
  const sessions = ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND visibility = 'group' AND deleted_at IS NULL
      AND data_status IN ('live', 'ended') ORDER BY COALESCE(json_extract(data, '$.startedAt'), created_at) DESC LIMIT 300`).all(cid).reverse()
    .map((r) => { const w = windowOf(r); return { row: r, ...w }; }).filter((s) => inYear(s.from));
  const me = members.get(actor.userId);
  const empty = { sessions: [], players: [], totals: { sessions: 0, minutes: 0, rolls: 0, d20: 0, avg: null, nat20: 0, nat1: 0, dealt: 0, taken: 0, healed: 0, defeated: 0, gold: 0, xp: 0, quotes: 0, falls: 0 }, me: { consent: !!me?.consent }, lang };
  if (!sessions.length) return empty;
  const since = sessions[0].from;
  /** Soirée d'un instant (fenêtres triées par début) : la dernière commencée avant, si elle n'était pas finie. */
  const starts = sessions.map((s) => s.from);
  const sessionAt = (t) => {
    let lo = 0, hi = starts.length - 1, k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (starts[m] <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    for (let i = k; i >= 0 && i >= k - 2; i--) if (t >= sessions[i].from && t <= sessions[i].to) return i;
    return -1;
  };
  const bucket = (rows, at) => { const b = sessions.map(() => []); for (const r of rows) { const i = sessionAt(at(r)); if (i >= 0) b[i].push(r); } return b; };
  const rollsB = bucket(ctx.db.prepare("SELECT user_id, character_id, label, result, created_at FROM dice_rolls WHERE campaign_id = ? AND visibility = 'group' AND created_at >= ? ORDER BY created_at, rowid").all(cid, since), (r) => r.created_at);
  const combatsB = bucket(ctx.db.prepare('SELECT * FROM combats WHERE campaign_id = ? AND created_at >= ? ORDER BY created_at').all(cid, since), (r) => r.created_at);
  const actsB = bucket(ctx.db.prepare("SELECT character_id, detail, created_at FROM activity WHERE campaign_id = ? AND verb = 'character_action' AND character_id IS NOT NULL AND created_at >= ? ORDER BY id").all(cid, since), (r) => r.created_at);
  const quotesB = bucket(ctx.db.prepare(`SELECT created_at FROM entries WHERE campaign_id = ? AND visibility = 'group' AND deleted_at IS NULL AND created_at >= ?
      AND (type = 'quote' OR (type = 'event' AND data_kind = 'quote'))`).all(cid, since), (r) => r.created_at);
  const lootRows = ctx.db.prepare("SELECT id, title, data, session_id FROM entries WHERE campaign_id = ? AND type = 'loot' AND visibility = 'group' AND deleted_at IS NULL").all(cid);
  const xpRows = ctx.db.prepare('SELECT character_id, amount, session_id, created_at FROM xp_awards WHERE campaign_id = ? AND removed_at IS NULL').all(cid);

  const T = { sessions: sessions.length, minutes: 0, rolls: 0, d20: 0, sum: 0, nat20: 0, nat1: 0, dealt: 0, taken: 0, healed: 0, defeated: 0, gold: 0, xp: 0, quotes: 0, falls: 0 };
  const P = new Map(); // joueur → cumul
  const player = (uid) => {
    if (!P.has(uid)) P.set(uid, { userId: uid, sessions: 0, rolls: 0, d20: 0, sum: 0, nat20: 0, nat1: 0, dealt: 0, bigHit: 0, taken: 0, healed: 0, falls: 0, xp: 0 });
    return P.get(uid);
  };
  for (const m of members.values()) if (m.role === 'player') player(m.id);
  const series = sessions.map((s, i) => {
    const R = summarizeRolls(rollsB[i], members);
    const defeated = combatsB[i].reduce((n, r) => n + combatSummary(ctx, cid, r, lang).defeatedTotal, 0);
    const acts = summarizeActions(actsB[i], chars);
    const gold = lootRows.filter((l) => l.session_id === s.row.id || parseJson(l.data).sessionId === s.row.id).reduce((n, l) => n + lootOf(l).gp, 0);
    const xp = xpRows.filter((x) => (x.session_id ? x.session_id === s.row.id : sessionAt(x.created_at) === i)).reduce((n, x) => n + (Number(x.amount) || 0), 0);
    const played = Math.max(0, minutes(s.from, s.to) - pausedMinutes(s.d, s.from, s.to));
    const present = new Set((Array.isArray(s.d.present) ? s.d.present : []).filter((u) => members.get(u)?.role === 'player'));
    for (const u of present) player(u).sessions++;
    for (const p of R.people.values()) { const x = player(p.userId); x.rolls += p.rolls; x.d20 += p.d20; x.sum += p.sum; x.nat20 += p.nat20; x.nat1 += p.nat1; }
    for (const c of R.byChar.values()) { const x = player(c.userId); x.dealt += c.dealt; x.bigHit = Math.max(x.bigHit, c.bigHit?.total || 0); }
    let falls = 0, taken = 0, healed = 0;
    for (const [id, a] of acts) {
      const owner = chars.get(id)?.ownerId;
      falls += a.falls; taken += a.taken; healed += a.healed;
      if (owner && members.get(owner)?.role === 'player') { const x = player(owner); x.taken += a.taken; x.healed += a.healed; x.falls += a.falls; }
    }
    for (const xr of xpRows) if ((xr.session_id ? xr.session_id === s.row.id : sessionAt(xr.created_at) === i) && chars.get(xr.character_id)?.share !== 'name') { const owner = chars.get(xr.character_id)?.ownerId; if (owner && members.get(owner)?.role === 'player') player(owner).xp += Number(xr.amount) || 0; }
    Object.assign(T, { minutes: T.minutes + played, rolls: T.rolls + R.total, d20: T.d20 + R.d20, sum: T.sum + R.sum, nat20: T.nat20 + R.nat20, nat1: T.nat1 + R.nat1, dealt: T.dealt + R.dealt, taken: T.taken + taken, healed: T.healed + healed, defeated: T.defeated + defeated, gold: T.gold + gold, xp: T.xp + xp, quotes: T.quotes + quotesB[i].length, falls: T.falls + falls });
    return { sessionId: s.row.id, number: s.d.number ?? i + 1, title: s.row.title, date: s.d.date || String(s.from).slice(0, 10), status: s.d.status, minutes: played, players: present.size,
      rolls: R.total, d20: R.d20, avg: avgOf(R.sum, R.d20), nat20: R.nat20, nat1: R.nat1, dealt: R.dealt, taken, healed, defeated, gold: Math.round(gold * 100) / 100, xp };
  });
  const players = [...P.values()].filter((p) => members.has(p.userId)).map((p) => {
    const m = members.get(p.userId);
    const showDice = p.userId === actor.userId || m.consent;
    return { userId: p.userId, name: m.name, me: p.userId === actor.userId, characters: [...chars.values()].filter((c) => c.ownerId === p.userId && c.share !== 'name').map((c) => c.name).slice(0, 6), sessions: p.sessions,
      dice: showDice ? { rolls: p.rolls, d20: p.d20, avg: avgOf(p.sum, p.d20), nat20: p.nat20, nat1: p.nat1, dealt: p.dealt, bigHit: p.bigHit || null } : null,
      taken: p.taken, healed: p.healed, falls: p.falls, xp: p.xp };
  }).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
  const { sum, ...rest } = T;
  return { sessions: series, players, totals: { ...rest, avg: avgOf(sum, T.d20), gold: Math.round(T.gold * 100) / 100 }, me: { consent: !!me?.consent }, lang };
}
