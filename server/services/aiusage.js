// Suivi de l'IA dans l'appli et de son coût (2.8, lot 7, A9) — tables ai_calls, ai_prices, ai_caps et colonne
// campaign_quotas.ai_cost_cents (migration 016).
//  - record() : chaque appel réussi (services/ai.js) laisse une ligne : membre, campagne, jour local, mode, modèle, clé
//    qui a payé (user / campaign / server, jamais la clé elle-même), jetons lus dans la réponse de l'API. Ni question
//    ni réponse. 13 mois gardés.
//  - coût ESTIMÉ = jetons × table de prix (shared/aicost.js : estimations par défaut, réglables par l'administrateur ;
//    aucune requête réseau). Les estimations suivent toujours la table de prix en vigueur (rien n'est figé par ligne).
//  - plafond mensuel d'une campagne sur la clé de la campagne ou du serveur : coût estimé réglé par l'administrateur
//    (campaign_quotas.ai_cost_cents), requêtes et / ou coût réglés par le MJ (ai_caps) ; le plus strict s'applique,
//    en plus du quota de requêtes de la 2.6 (quotas.aiReserve). La clé personnelle d'un joueur n'y compte jamais.
//  - vues : le membre voit sa consommation (toutes clés) ; le MJ celle de sa campagne sur les clés partagées, par
//    membre et par mois ; l'administrateur tout le serveur sur les clés partagées, par campagne et par mois. Ce qu'un
//    joueur paie avec sa propre clé ne regarde que lui : ni le MJ ni l'administrateur ne le voient.
import { now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { int } from '../lib/validate.js';
import { logAdmin } from '../lib/audit.js';
import { campaignDay, quotaOf } from './quotas.js';
import { FORMER_NAME } from '../../shared/compte.js';
import {
  DEFAULT_PRICES, PRICES_AS_OF, PRICE_MAX, CAP_LIMITS, MODEL_RE, KEEP_MONTHS, KEY_SOURCES, defaultPrice, priceFor, tokensOf,
  costUsd, centsOf, monthOf, lastMonths, capReached, costCapOf,
} from '../../shared/aicost.js';

const SHARED_SQL = "key_source IN ('campaign', 'server')";
/** Montant à la française pour les messages du serveur (« 5,02 $ »), traduit à la sortie (lib/i18n.js). */
const frUsd = (cents) => `${(Math.max(0, Number(cents) || 0) / 100).toFixed(2).replace('.', ',')} $`;
const round4 = (x) => Math.round(x * 10000) / 10000;

// ------------------------------------------------------------ prix

/** Prix réglés par l'administrateur : { [modèle]: { input, output, updatedAt, updatedBy } }. */
export function customPrices(ctx) {
  const out = {};
  for (const r of ctx.db.prepare('SELECT * FROM ai_prices').all()) out[r.model] = { input: r.input_usd, output: r.output_usd, updatedAt: r.updated_at, updatedBy: r.updated_by };
  return out;
}
/**
 * Table des prix (Administration) : modèles de la table par défaut, modèles réglés sur ce serveur (AI_MODEL,
 * AI_MODEL_FAST), modèles vus dans le journal et prix réglés, chacun avec son prix retenu et l'estimation par défaut.
 */
export function prices(ctx) {
  const custom = customPrices(ctx);
  const configured = new Set([ctx.config.aiModel, ctx.config.aiModelFast].filter(Boolean));
  const seen = new Set(ctx.db.prepare('SELECT DISTINCT model FROM ai_calls').all().map((r) => r.model));
  const models = [...new Set([...configured, ...seen, ...Object.keys(custom), ...Object.keys(DEFAULT_PRICES)])];
  const items = models.map((model) => {
    const p = priceFor(model, custom);
    const d = defaultPrice(model);
    return { model, input: p.input, output: p.output, custom: p.custom, defaultInput: d.input, defaultOutput: d.output, known: d.known, configured: configured.has(model), seen: seen.has(model), updatedAt: custom[model]?.updatedAt || null };
  });
  // modèles du serveur d'abord, puis ceux qui ont servi, puis les autres
  const rank = (x) => (x.configured ? 0 : x.seen || x.custom ? 1 : 2);
  items.sort((a, b) => rank(a) - rank(b) || a.model.localeCompare(b.model));
  return { asOf: PRICES_AS_OF, currency: 'USD', items };
}
function priceValue(v, name) {
  const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || n < 0 || n > PRICE_MAX) throw bad(`Champ « ${name} » : nombre entre 0 et ${PRICE_MAX} attendu.`, 'bad_number', { field: name });
  return Math.round(n * 10000) / 10000;
}
function modelId(model) {
  const m = String(model ?? '').trim();
  if (!MODEL_RE.test(m)) throw bad('Identifiant de modèle invalide.', 'bad_model');
  return m;
}
/**
 * Prix d'un modèle réglé par l'administrateur (dollars par million de jetons), journalisé.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {any} model
 * @param {{ input?: number, output?: number }} [options]
 */
export function setPrice(ctx, admin, model, { input, output } = {}) {
  const m = modelId(model);
  const p = { input: priceValue(input, 'prix d’entrée'), output: priceValue(output, 'prix de sortie') };
  const before = priceFor(m, customPrices(ctx));
  ctx.db.prepare(`INSERT INTO ai_prices (model, input_usd, output_usd, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(model) DO UPDATE SET input_usd = excluded.input_usd, output_usd = excluded.output_usd, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(m, p.input, p.output, admin?.id || null, now());
  logAdmin(ctx, admin?.id, 'ai_price', { detail: { model: m, before: { input: before.input, output: before.output }, after: p } });
  return prices(ctx);
}
/** Retour à l'estimation par défaut pour un modèle. */
export function resetPrice(ctx, admin, model) {
  const m = modelId(model);
  const n = ctx.db.prepare('DELETE FROM ai_prices WHERE model = ?').run(m).changes;
  if (n) logAdmin(ctx, admin?.id, 'ai_price_reset', { detail: { model: m } });
  return prices(ctx);
}

// ------------------------------------------------------------ journal

/** Premier jour gardé : le premier du mois, KEEP_MONTHS mois en arrière (mois en cours compris). */
const keepFrom = (month) => `${lastMonths(month, KEEP_MONTHS).at(-1) || month}-01`;

/**
 * Enregistre un appel réussi. source : 'user' | 'campaign' | 'server' ; usage : objet usage de la réponse de l'API.
 * Ne lève jamais (le suivi ne doit pas faire échouer la réponse de l'IA).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ source?: string, model?: string, usage?: any, mode?: any, ms?: number }} [options]
 */
export function record(ctx, actor, { source, model, usage, mode = null, ms = Date.now() } = {}) {
  try {
    if (!KEY_SOURCES.includes(source) || !actor?.campaignId) return false;
    const t = tokensOf(usage);
    const day = campaignDay(ctx, actor.campaignId, ms);
    ctx.db.prepare(`INSERT INTO ai_calls (campaign_id, user_id, day, mode, model, key_source, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(actor.campaignId, actor.userId || null, day, mode ? String(mode).slice(0, 20) : null, String(model || 'inconnu').slice(0, 80), source, t.input, t.output, t.cacheWrite, t.cacheRead, now());
    ctx.db.prepare('DELETE FROM ai_calls WHERE campaign_id = ? AND day < ?').run(actor.campaignId, keepFrom(monthOf(day)));
    return true;
  } catch (e) { ctx.log?.warn?.('suivi de l’IA', e?.message); return false; }
}

/** Lignes regroupées (requête SQL) → { calls, input, output, usd } avec le coût estimé aux prix en vigueur. */
function total(rows, custom) {
  const out = { calls: 0, input: 0, output: 0, usd: 0 };
  for (const r of rows) {
    out.calls += r.calls; out.input += r.input + r.cacheWrite + r.cacheRead; out.output += r.output;
    out.usd += costUsd(r, priceFor(r.model, custom));
  }
  out.usd = round4(out.usd);
  return out;
}
const SUMS = 'COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cache_write_tokens) AS cacheWrite, SUM(cache_read_tokens) AS cacheRead';
/** Regroupe des lignes déjà sommées par (clé…, modèle) en { [clé]: total }. */
function groupBy(rows, keyOf, custom) {
  const m = new Map();
  for (const r of rows) { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  const out = {};
  for (const [k, l] of m) out[k] = total(l, custom);
  return out;
}

/** Consommation du mois en cours d'une campagne sur les clés partagées : { month, calls, cents, usd }. */
export function monthShared(ctx, cid, { ms = Date.now(), custom = customPrices(ctx) } = {}) {
  const month = monthOf(campaignDay(ctx, cid, ms));
  const rows = ctx.db.prepare(`SELECT model, ${SUMS} FROM ai_calls WHERE campaign_id = ? AND substr(day, 1, 7) = ? AND ${SHARED_SQL} GROUP BY model`).all(cid, month);
  const t = total(rows, custom);
  return { month, calls: t.calls, usd: t.usd, cents: centsOf(t.usd), input: t.input, output: t.output };
}

// ------------------------------------------------------------ plafonds

/** Plafonds mensuels d'une campagne : { adminCents, gmCalls, gmCents, updatedAt } (null : aucun). */
export function capsOf(ctx, cid) {
  const g = ctx.db.prepare('SELECT * FROM ai_caps WHERE campaign_id = ?').get(String(cid || ''));
  return { adminCents: quotaOf(ctx, cid).aiCostCents ?? null, gmCalls: g?.calls ?? null, gmCents: g?.cost_cents ?? null, updatedAt: g?.updated_at || null };
}
/**
 * Refuse un appel payé par la clé de la campagne ou du serveur quand un plafond mensuel est atteint (429, message
 * clair avec les chiffres). Appelé par ai.js avant toute requête réseau.
 */
export function assertCaps(ctx, cid, ms = Date.now()) {
  const caps = capsOf(ctx, cid);
  if (caps.adminCents == null && caps.gmCalls == null && caps.gmCents == null) return;
  const used = monthShared(ctx, cid, { ms });
  const hit = capReached(used, caps);
  if (!hit) return;
  const who = hit.by === 'gm' ? 'demande au MJ' : 'demande à l’administrateur';
  if (hit.max === 0) throw new AppError(429, hit.kind === 'cost' ? 'quota_ai_cost' : 'quota_ai', 'L’IA payée par la campagne ou le serveur est fermée ce mois-ci : ajoute ta propre clé Anthropic dans tes réglages.', { ...hit });
  if (hit.kind === 'calls') {
    throw new AppError(429, 'quota_ai', `Plafond mensuel d’IA de la campagne atteint : ${hit.used} requêtes sur ${hit.max} ce mois-ci. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou ${who}.`, { ...hit });
  }
  throw new AppError(429, 'quota_ai_cost', `Plafond mensuel d’IA de la campagne atteint : environ ${frUsd(hit.used)} sur ${frUsd(hit.max)} ce mois-ci (coût estimé). Réessaie le mois prochain, ajoute ta propre clé Anthropic ou ${who}.`, { ...hit });
}
const optCap = (v, name, max) => (v === null || v === undefined || v === '' ? null : int(v, { name, min: 0, max }));
/**
 * Plafond mensuel du MJ (requêtes, coût en centièmes de dollar ; vide : aucun).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ calls?: number, costCents?: number }} [options]
 */
export function setGmCap(ctx, actor, { calls, costCents } = {}) {
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const c = { calls: optCap(calls, 'plafond de requêtes', CAP_LIMITS.calls), costCents: optCap(costCents, 'plafond de coût', CAP_LIMITS.costCents) };
  if (c.calls == null && c.costCents == null) ctx.db.prepare('DELETE FROM ai_caps WHERE campaign_id = ?').run(actor.campaignId);
  else {
    ctx.db.prepare(`INSERT INTO ai_caps (campaign_id, calls, cost_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(campaign_id) DO UPDATE SET calls = excluded.calls, cost_cents = excluded.cost_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(actor.campaignId, c.calls, c.costCents, actor.userId, now());
  }
  ctx.hub?.publish(actor.campaignId, { kind: 'campaign', id: actor.campaignId, action: 'updated' }, (a) => a.isGm);
  return campaignView(ctx, actor);
}

// ------------------------------------------------------------ vues

const monthsParam = (n) => Math.max(1, Math.min(KEEP_MONTHS, Number(n) || 6));
const nameOf = (r) => (r.deleted_at ? FORMER_NAME.fr : r.display_name || r.username || '?');

/**
 * Ma consommation, toutes campagnes et toutes clés : par mois (ma clé / clés partagées) et par campagne.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ months?: number }} [options]
 */
export function mine(ctx, user, { months } = {}) {
  const custom = customPrices(ctx);
  const ms = Date.now();
  const list = lastMonths(monthOf(new Date(ms).toISOString()), monthsParam(months));
  const from = `${list.at(-1)}-01`;
  const rows = ctx.db.prepare(`SELECT substr(day, 1, 7) AS month, campaign_id AS cid, key_source AS src, model, ${SUMS} FROM ai_calls
    WHERE user_id = ? AND day >= ? GROUP BY month, cid, src, model`).all(user.id, from);
  const own = groupBy(rows.filter((r) => r.src === 'user'), (r) => r.month, custom);
  const shared = groupBy(rows.filter((r) => r.src !== 'user'), (r) => r.month, custom);
  const all = groupBy(rows, (r) => r.month, custom);
  const zero = { calls: 0, input: 0, output: 0, usd: 0 };
  const byCamp = groupBy(rows, (r) => r.cid, custom);
  const names = new Map(ctx.db.prepare(`SELECT id, name FROM campaigns WHERE id IN (${Object.keys(byCamp).map(() => '?').join(',') || "''"})`).all(...Object.keys(byCamp)).map((c) => [c.id, c.name]));
  return {
    asOf: PRICES_AS_OF, currency: 'USD',
    months: list.map((m) => ({ month: m, ...(all[m] || zero), own: own[m] || zero, shared: shared[m] || zero })),
    campaigns: Object.entries(byCamp).map(([id, t]) => ({ id, name: names.get(id) || '?', ...t })).sort((a, b) => b.usd - a.usd || b.calls - a.calls),
  };
}

/**
 * Une campagne (MJ, ou administrateur) : clés partagées seulement, par mois et par membre ; plafonds et mois en cours.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ months?: number }} [options]
 */
export function campaignView(ctx, actor, { months } = {}) {
  if (!actor.isGm && !actor.user?.isAdmin) throw forbidden('Réservé au MJ.');
  const cid = actor.campaignId;
  const custom = customPrices(ctx);
  const cur = monthShared(ctx, cid, { custom });
  const list = lastMonths(cur.month, monthsParam(months));
  const rows = ctx.db.prepare(`SELECT substr(day, 1, 7) AS month, user_id AS uid, model, ${SUMS} FROM ai_calls
    WHERE campaign_id = ? AND day >= ? AND ${SHARED_SQL} GROUP BY month, uid, model`).all(cid, `${list.at(-1)}-01`);
  const byMonth = groupBy(rows, (r) => r.month, custom);
  const byUserMonth = groupBy(rows, (r) => `${r.uid}|${r.month}`, custom);
  const byUser = groupBy(rows, (r) => r.uid, custom);
  const uids = Object.keys(byUser).filter((x) => x && x !== 'null');
  const users = new Map(uids.length ? ctx.db.prepare(`SELECT id, username, display_name, deleted_at FROM users WHERE id IN (${uids.map(() => '?').join(',')})`).all(...uids).map((u) => [u.id, u]) : []);
  const members = Object.entries(byUser).map(([uid, t]) => {
    const u = users.get(uid);
    const perMonth = {};
    for (const m of list) if (byUserMonth[`${uid}|${m}`]) perMonth[m] = byUserMonth[`${uid}|${m}`];
    return { userId: u && !u.deleted_at ? uid : null, name: u ? nameOf(u) : FORMER_NAME.fr, former: !u || !!u.deleted_at, total: t, months: perMonth };
  }).sort((a, b) => b.total.usd - a.total.usd || b.total.calls - a.total.calls);
  const caps = capsOf(ctx, cid);
  const q = quotaOf(ctx, cid);
  const hasCampKey = !!ctx.db.prepare("SELECT 1 FROM secrets WHERE scope = 'campaign' AND scope_id = ? AND kind = 'anthropic'").get(cid);
  return {
    asOf: PRICES_AS_OF, currency: 'USD', month: cur.month,
    current: { calls: cur.calls, usd: cur.usd, cents: cur.cents, input: cur.input, output: cur.output },
    caps: { ...caps, costCap: costCapOf(caps), quotaCalls: q.aiCalls, quotaPeriod: q.aiPeriod },
    paidBy: hasCampKey ? 'campaign' : ctx.config.anthropicKey ? 'server' : null,
    months: list.map((m) => ({ month: m, ...(byMonth[m] || { calls: 0, input: 0, output: 0, usd: 0 }) })),
    members,
  };
}

/**
 * Tout le serveur (administrateur) : clés partagées, par mois (clé de campagne / du serveur) et par campagne.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ months?: number }} [options]
 */
export function serverView(ctx, { months } = {}) {
  const custom = customPrices(ctx);
  const list = lastMonths(monthOf(new Date().toISOString()), monthsParam(months));
  const rows = ctx.db.prepare(`SELECT substr(day, 1, 7) AS month, campaign_id AS cid, key_source AS src, model, ${SUMS} FROM ai_calls
    WHERE day >= ? AND ${SHARED_SQL} GROUP BY month, cid, src, model`).all(`${list.at(-1)}-01`);
  const zero = { calls: 0, input: 0, output: 0, usd: 0 };
  const byMonth = groupBy(rows, (r) => r.month, custom);
  const bySrcMonth = groupBy(rows, (r) => `${r.src}|${r.month}`, custom);
  const byCamp = groupBy(rows, (r) => r.cid, custom);
  const byCampMonth = groupBy(rows, (r) => `${r.cid}|${r.month}`, custom);
  const camps = ctx.db.prepare('SELECT id, name, archived_at FROM campaigns').all();
  const campaigns = camps.filter((c) => byCamp[c.id]).map((c) => {
    const perMonth = {};
    for (const m of list) if (byCampMonth[`${c.id}|${m}`]) perMonth[m] = byCampMonth[`${c.id}|${m}`];
    return { id: c.id, name: c.name, archived: !!c.archived_at, total: byCamp[c.id], months: perMonth, current: monthShared(ctx, c.id, { custom }), caps: capsOf(ctx, c.id) };
  }).sort((a, b) => b.total.usd - a.total.usd || b.total.calls - a.total.calls);
  return {
    asOf: PRICES_AS_OF, currency: 'USD',
    months: list.map((m) => ({ month: m, ...(byMonth[m] || zero), campaign: bySrcMonth[`campaign|${m}`] || zero, server: bySrcMonth[`server|${m}`] || zero })),
    campaigns,
  };
}

/** Résumé du mois en cours d'une campagne pour les listes d'administration (requêtes et coût estimé sur clés partagées). */
export function campaignMonth(ctx, cid, custom) {
  const m = monthShared(ctx, cid, { custom: custom || customPrices(ctx) });
  const caps = capsOf(ctx, cid);
  return { month: m.month, calls: m.calls, usd: m.usd, cents: m.cents, costCap: costCapOf(caps), adminCents: caps.adminCents, gmCalls: caps.gmCalls, gmCents: caps.gmCents };
}

/** Campagne existante (routes d'administration). */
export function assertCampaign(ctx, cid) {
  if (!ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(String(cid || ''))) throw notFound('Campagne introuvable.');
}
