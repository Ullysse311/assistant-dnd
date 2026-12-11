// Expérience (2.0, chantier H « MJ et Marches ») : attribution d'XP par le MJ, sur le modèle des bonus du MJ
// (services/bonuses.js). Le SRD 5.2.1 (p. 181, « Experience Points ») dit que l'XP est « awarded by the Game Master » :
// le montant est TOUJOURS saisi par le MJ (le total SRD des créatures vaincues n'est qu'une proposition affichée par
// l'interface) ; aucune règle de partage n'est appliquée ici.
//
// C'est, avec les bonus du MJ, le seul cas où le MJ écrit dans la fiche d'un joueur de sa campagne. L'écriture passe par
// l'action « xp » du moteur (shared/rules/xp.js, chantier B1) : sheet.xp (total) et sheet.xpLog (registre). Chaque
// attribution :
//   - garde une révision de la fiche (le joueur voit l'historique et peut annuler comme toute modification) ;
//   - écrit une ligne d'activité bilingue (mêmes règles de lecture que les actions de personnage) ;
//   - notifie le joueur (kind « xp_award ») dans sa langue ;
//   - est journalisée côté campagne (table xp_awards, migration 006), lue par le MJ seulement.
// Réglage de campagne settings.progression : 'xp' (défaut) | 'milestones' (aux jalons : pas d'attribution d'XP ; le MJ
// annonce une montée de niveau, ce qui n'écrit rien dans les fiches : simple notification).
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, int } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { canReadEntry, peutCommeMj } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import { loadRules, saveSheetAs } from './characters.js';
import { notifyUser } from './notifications.js';
import { isGmXp } from './gmmarks.js';

export const PROGRESSIONS = ['xp', 'milestones'];
const MAX_AWARD = 100000;
const MAX_TARGETS = 30;

/** Réglage de progression de la campagne : 'xp' sauf 'milestones' explicite (lecture tolérante). */
export function progressionOf(ctx, campaignId) {
  const s = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(campaignId)?.settings);
  return s?.progression === 'milestones' ? 'milestones' : 'xp';
}
// l'acteur « affichage » de l'écran de table (rôle invité, isGm false) et tout non-MJ sont refusés ici
const gmOnly = (actor) => { if (!actor?.isGm || actor.role !== 'gm') throw forbidden('Réservé au MJ.'); };
/**
 * 4.0 (table-joueurs) : XP de groupe d'une campagne tenue par les joueurs : déclarée par un joueur (geste `xp` ou
 * `xp.journal` de shared/tenue.js). Renvoie true pour un MJ, false pour un joueur qui déclare (jamais signé « MJ »).
 * @param {any} ctx
 * @param {any} actor
 * @param {string} geste
 */
const gmOrDeclare = (ctx, actor, geste = 'xp') => {
  if (actor?.isGm && actor.role === 'gm') return true;
  if (!peutCommeMj(ctx, actor, geste)) throw forbidden('Réservé au MJ.');
  return false;
};

function rowOf(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT c.*, u.display_name AS owner_name, u.lang AS owner_lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}
const langOf = (row) => (row.owner_lang === 'en' ? 'en' : 'fr');
const sign = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
/** Ce que le MJ peut savoir du total d'un personnage : seulement si le joueur lui montre sa fiche entière. */
const gmSeesSheet = (actor, row) => row.owner_id === actor.userId || row.share_gm === 'full';

/** Session liée (facultative) : une entrée « session » lisible de la campagne. */
function sessionOf(ctx, actor, id) {
  if (!id) return null;
  const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id));
  if (!canReadEntry(ctx, actor, s) || s.type !== 'session' || s.deleted_at) throw bad('Session introuvable.');
  const d = parseJson(s.data);
  return { id: s.id, title: s.title, number: d.number ?? null };
}
function expeditionOf(ctx, actor, id) {
  if (!id) return null;
  const e = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id));
  if (!canReadEntry(ctx, actor, e) || e.type !== 'expedition' || e.deleted_at) throw bad('Expédition introuvable.');
  assertModule(ctx, actor, 'expeditions'); // 2.6 (A14)
  return { id: e.id, title: e.title };
}

/**
 * Applique une action du moteur à une fiche (version vérifiée dans la transaction, nouvelle tentative si elle a changé),
 * avec ses libellés dans les deux langues (le joueur lit l'historique dans la sienne, l'activité suit le lecteur).
 */
async function applyXp(ctx, actor, characterId, args, attempt = 0) {
  const R = await loadRules();
  const row = rowOf(ctx, actor, characterId);
  const sheet0 = parseJson(row.sheet);
  const at = now();
  let res, alt;
  const lang = langOf(row);
  try {
    res = R.apply(sheet0, 'xp', args, { lang, now: at });
    alt = R.apply(sheet0, 'xp', args, { lang: lang === 'en' ? 'fr' : 'en', now: at });
  } catch (e) {
    if (e && e.name === 'RuleError') throw bad(e.message, 'rule');
    throw e;
  }
  const i18n = { [lang]: { q: res.q, d: res.d }, [lang === 'en' ? 'fr' : 'en']: { q: alt.q, d: alt.d } };
  const done = ctx.db.transaction(() => {
    const cur = ctx.db.prepare('SELECT version FROM characters WHERE id = ?').get(row.id);
    if (!cur || cur.version !== row.version) return false;
    saveSheetAs(ctx, actor, row, res.sheet, { q: res.q, d: res.d, i18n });
    return true;
  })();
  if (!done) {
    if (attempt >= 3) throw conflict('La fiche change trop vite : réessaie.');
    return applyXp(ctx, actor, characterId, args, attempt + 1);
  }
  return { row, res };
}

/**
 * Lignes de notification « XP du MJ », dans la langue du joueur.
 * @param {string} lang
 * @param {{ name: string, amount: number, reason?: string, removed?: boolean, by?: string }} o
 */
function awardTitle(lang, { name, amount, reason, removed, by = '' }) {
  // 4.0 (table-joueurs) : by = nom du joueur qui a déclaré l'XP de groupe (jamais « le MJ »)
  if (lang === 'en') return removed ? (by ? `XP removed by ${by}: ${sign(-amount)} XP for ${name}` : `XP removed by the GM: ${sign(-amount)} XP for ${name}`) : `${sign(amount)} XP for ${name}${reason ? ` (${reason})` : ''}${by ? `, declared by ${by}` : ''}`;
  return removed ? (by ? `XP retirée par ${by} : ${sign(-amount)} XP pour ${name}` : `XP retirée par le MJ : ${sign(-amount)} XP pour ${name}`) : `${sign(amount)} XP pour ${name}${reason ? ` (${reason})` : ''}${by ? `, déclarée par ${by}` : ''}`;
}

/**
 * Attribution d'XP par le MJ à un ou plusieurs personnages de sa campagne.
 * input : { awards: [{ characterId, amount }], reason?, sessionId?, expeditionId? } ; amount entier non nul
 * (négatif pour corriger). Renvoie { batchId, items: [{ id, characterId, name, amount, total?, levelUpAvailable? }] } :
 * le total n'est renvoyé que pour une fiche que le joueur montre en entier au MJ (partage « état » respecté).
 */
export async function award(ctx, actor, input = {}) {
  const gm = gmOrDeclare(ctx, actor);
  if (progressionOf(ctx, actor.campaignId) === 'milestones') throw bad('Cette campagne progresse aux jalons : pas d’attribution d’XP.', 'progression_milestones');
  const list = Array.isArray(input.awards) ? input.awards : null;
  if (!list || !list.length) throw bad('Choisis au moins un personnage.', 'no_target');
  if (list.length > MAX_TARGETS) throw bad('Trop de personnages à la fois.', 'too_many');
  const reason = str(input.reason ?? '', { name: 'motif', max: 200 });
  const session = sessionOf(ctx, actor, input.sessionId);
  const expedition = expeditionOf(ctx, actor, input.expeditionId);
  const seen = new Set();
  const targets = list.map((a) => {
    const row = rowOf(ctx, actor, a?.characterId);
    if (seen.has(row.id)) throw bad('Un personnage apparaît deux fois.', 'duplicate');
    seen.add(row.id);
    const amount = int(a?.amount, { name: 'XP', min: -MAX_AWARD, max: MAX_AWARD });
    if (!amount) throw bad('Un montant d’XP de 0 ne change rien.', 'bad_value');
    return { row, amount };
  });
  const gmName = actor.user?.displayName || '';
  const batchId = newId();
  const items = [];
  for (const { row, amount } of targets) {
    // 4.0 (table-joueurs) : XP déclarée par un joueur : ligne ordinaire (id « x… », sans « by ») que le joueur du
    // personnage garde la main de retirer ; « déclarée par X » est dans le journal (actor_name) et l'avis
    const logId = gm ? `gm${newId(10)}` : `x${newId(10)}`;
    const args = { amount, reason, ...(gm ? { by: gmName || 'MJ' } : {}), id: logId, ...(session ? { session: String(session.number ?? session.title).slice(0, 40) } : {}) };
    const { res } = await applyXp(ctx, actor, row.id, args);
    const xp = (await loadRules()).derive(res.sheet).xp;
    const id = newId();
    ctx.db.prepare(`INSERT INTO xp_awards (id, campaign_id, batch_id, character_id, character_name, owner_id, actor_id, actor_name, amount, reason, session_id, expedition_id, log_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, actor.campaignId, batchId, row.id, row.name, row.owner_id, actor.userId, gmName, amount, reason, session?.id || null, expedition?.id || null, logId, now());
    if (row.owner_id !== actor.userId) {
      const lang = langOf(row);
      notifyUser(ctx, row.owner_id, actor.campaignId, 'xp_award', {
        characterId: row.id, name: row.name, action: 'added', amount, reason, by: gmName, total: xp.total, level: xp.level, ...(gm ? {} : { declared: true }),
        levelUpAvailable: !!xp.levelUpAvailable, nextLevel: xp.levelUpAvailable ? xp.xpLevel : null, title: awardTitle(lang, { name: row.name, amount, reason, by: gm ? '' : gmName }),
      });
    }
    const out = { id, characterId: row.id, name: row.name, amount };
    if (gm ? gmSeesSheet(actor, row) : row.owner_id === actor.userId) Object.assign(out, { total: xp.total, levelUpAvailable: !!xp.levelUpAvailable });
    items.push(out);
  }
  return { batchId, reason, session, expedition, items, ...(gm ? {} : { declaredBy: gmName }) };
}

/**
 * Journal des attributions (MJ seulement), les plus récentes d'abord.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ limit?: number|string, characterId?: string }} [options]
 */
export function journal(ctx, actor, { limit = 50, characterId } = {}) {
  gmOrDeclare(ctx, actor, 'xp.journal');
  const n = int(limit ?? 50, { name: 'limite', min: 1, max: 200 });
  const where = ['a.campaign_id = ?']; const p = [actor.campaignId];
  if (characterId) { where.push('a.character_id = ?'); p.push(String(characterId)); }
  return ctx.db.prepare(`SELECT a.id, a.batch_id AS batchId, a.character_id AS characterId, COALESCE(c.name, a.character_name) AS characterName, a.owner_id AS ownerId,
      a.actor_id AS actorId, a.actor_name AS actorName, a.amount, a.reason, a.session_id AS sessionId, a.expedition_id AS expeditionId, a.created_at AS createdAt,
      a.removed_at AS removedAt FROM xp_awards a LEFT JOIN characters c ON c.id = a.character_id WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id LIMIT ?`).all(...p, n);
}

/**
 * XP inscrite par les JOUEURS eux-mêmes (action « xp » : ajout, total fixé), visible du MJ dans son journal (audit 2.0,
 * M-4 / QA MJ-02) : les lignes non signées « MJ » des fiches que leur joueur lui montre en entier, les plus récentes
 * d'abord. Les lignes du MJ restent dans le journal des attributions.
 */
export function playerChanges(ctx, actor, { limit = 30 } = {}) {
  gmOnly(actor);
  const out = [];
  for (const r of ctx.db.prepare("SELECT id, name, owner_id, share_gm, sheet FROM characters WHERE campaign_id = ? AND status = 'active'").all(actor.campaignId)) {
    if (r.owner_id === actor.userId || r.share_gm !== 'full') continue;
    const log = parseJson(r.sheet)?.xpLog;
    for (const e of Array.isArray(log) ? log : []) {
      if (e && !isGmXp(e) && Number(e.amount)) out.push({ characterId: r.id, characterName: r.name, amount: Math.trunc(Number(e.amount)), reason: String(e.reason || '').slice(0, 200), at: e.at || null });
    }
  }
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, Math.max(1, Math.min(200, Number(limit) || 30)));
}

/**
 * Retrait d'une attribution par le MJ (erreur de saisie) : la ligne du registre de la fiche est retirée si elle y est
 * encore (sinon rien n'est touché dans la fiche : le joueur l'a déjà corrigée), le journal la marque retirée, le joueur
 * est prévenu.
 */
export async function removeAward(ctx, actor, awardId) {
  const gm = gmOrDeclare(ctx, actor);
  const a = ctx.db.prepare('SELECT * FROM xp_awards WHERE id = ? AND campaign_id = ?').get(String(awardId || ''), actor.campaignId);
  if (!a || a.removed_at) throw notFound('Attribution introuvable.');
  // 4.0 (table-joueurs) : un joueur ne retire que l'XP qu'il a déclarée (un organisateur : toute XP déclarée)
  if (!gm && a.actor_id !== actor.userId && !actor.tenue?.organise) throw forbidden('Seul celui qui a déclaré cette XP (ou un organisateur) la retire.');
  let touched = false;
  if (a.character_id) {
    const row = ctx.db.prepare('SELECT sheet FROM characters WHERE id = ? AND campaign_id = ?').get(a.character_id, actor.campaignId);
    const log = Array.isArray(parseJson(row?.sheet)?.xpLog) ? parseJson(row.sheet).xpLog : [];
    if (row && a.log_id && log.some((x) => x && x.id === a.log_id)) {
      await applyXp(ctx, actor, a.character_id, { remove: a.log_id });
      touched = true;
    }
  }
  ctx.db.prepare('UPDATE xp_awards SET removed_at = ?, removed_by = ? WHERE id = ?').run(now(), actor.userId, a.id);
  const owner = a.character_id ? ctx.db.prepare('SELECT c.owner_id, c.name, u.lang FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(a.character_id) : null;
  if (touched && owner && owner.owner_id !== actor.userId) {
    notifyUser(ctx, owner.owner_id, actor.campaignId, 'xp_award', { characterId: a.character_id, name: owner.name, action: 'removed', amount: a.amount, reason: a.reason, by: actor.user?.displayName || '', ...(gm ? {} : { declared: true }), title: awardTitle(owner.lang === 'en' ? 'en' : 'fr', { name: owner.name, amount: a.amount, removed: true, by: gm ? '' : actor.user?.displayName || '' }) });
  }
  return { ok: true, sheetChanged: touched };
}

/**
 * Montée de niveau « aux jalons » annoncée par le MJ : une notification à chaque joueur concerné, rien n'est écrit
 * dans les fiches (le joueur fait sa montée de niveau lui-même). input : { characterIds, note? }.
 */
export function milestone(ctx, actor, input = {}) {
  const gm = gmOrDeclare(ctx, actor);
  const ids = Array.isArray(input.characterIds) ? [...new Set(input.characterIds.map(String))] : [];
  if (!ids.length) throw bad('Choisis au moins un personnage.', 'no_target');
  if (ids.length > MAX_TARGETS) throw bad('Trop de personnages à la fois.', 'too_many');
  const note = str(input.note ?? '', { name: 'note', max: 200 });
  const rows = ids.map((id) => rowOf(ctx, actor, id));
  const gmName = actor.user?.displayName || '';
  for (const row of rows) {
    if (row.owner_id === actor.userId) continue;
    const lang = langOf(row);
    // 4.0 (table-joueurs) : annoncée par un joueur, elle porte son nom (jamais « le MJ »)
    const who = gm ? (lang === 'en' ? 'the GM' : 'le MJ') : gmName;
    const title = lang === 'en' ? `${row.name}: ${who} announces a level up${note ? ` (${note})` : ''}` : `${row.name} : ${who} annonce une montée de niveau${note ? ` (${note})` : ''}`;
    notifyUser(ctx, row.owner_id, actor.campaignId, 'milestone', { characterId: row.id, name: row.name, note, by: gmName, title, ...(gm ? {} : { declared: true }) });
  }
  return { ok: true, items: rows.map((r) => ({ characterId: r.id, name: r.name })) };
}
