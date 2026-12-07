// 2.4 (lot 3, J1) : intermèdes entre les sorties. Un joueur déclare une activité pour un de ses personnages (fabriquer,
// apprendre un outil ou une langue, travailler, chercher des rumeurs, faire des achats chez un marchand du MJ, autre) et
// une durée en jours de jeu ; un MJ valide en ajustant durée, coût et gain, ou refuse. À la validation, les effets
// passent par les actions habituelles du moteur, sur la fiche du joueur : argent payé ou gagné (money), objet fabriqué
// (itemAdd), outil ou langue appris (learn), achats (services/shops.js), rumeurs écrites par le MJ (entrées rumor du
// joueur), puis une ligne « Intermède » dans l'historique (downtime). Fabriquer et apprendre avancent par étapes
// (data.done sur data.need jours) : le joueur « continue » un projet en cours, l'effet arrive à la dernière étape.
// L'entrée « downtime » (visibilité gm : le joueur et les MJ) ne s'écrit que par ce service (services/entries.js).
import { now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { actorFor, canReadEntry } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import { notifyUser } from './notifications.js';
import * as entries from './entries.js';
import * as characters from './characters.js';
import * as shops from './shops.js';
import { DT_ACTIVITIES, DT_LIMITS, DT_RECIPES, dtRules, craftPlan, stepMoney, hasProgress, dtTitle } from '../../shared/downtime.js';
import { currentDay, settingsCal, settingsDate } from '../../shared/gametime.js';

const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const str = (v, max = 200) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
const L = (actor, fr, en) => (actor?.user?.lang === 'en' ? en : fr);
/** Champs d'objet acceptés pour l'objet fabriqué (ceux du sac ; le moteur les normalise). */
const ITEM_KEYS = ['name', 'nameEn', 'cat', 'value', 'desc', 'weight', 'rarity', 'attunement', 'charges', 'weapon', 'armor'];
const ITEM_CATS = ['magic', 'weapon', 'armor', 'consumable', 'gear', 'tool', 'treasure', 'quest', 'misc', 'ammo'];
/** Intermèdes en cours de validation (le serveur est un seul processus : deux MJ ne valident pas deux fois). */
const busy = new Set();

const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings) || {};
const dayOf = (settings) => (settings?.clock || settingsDate(settings) ? currentDay(settings?.clock, settingsDate(settings), settingsCal(settings)) : null);
const gmsOf = (ctx, cid) => ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(cid).map((m) => m.user_id);

function loadRow(ctx, actor, id) {
  assertModule(ctx, actor, 'intermedes'); // 2.6 (A14)
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'downtime' || row.deleted_at || row.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, row)) throw notFound('Intermède introuvable.');
  return row;
}
function save(ctx, actor, row, data) {
  const t = now();
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  entries.notify(ctx, after, 'updated');
  return after;
}
/** Personnage actif du joueur dans la campagne. */
function ownChar(ctx, actor, id) {
  const ch = ctx.db.prepare('SELECT id, name, owner_id, status, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(String(id || ''), actor.campaignId);
  if (!ch || ch.owner_id !== actor.userId) throw bad('Choisis un de tes personnages.');
  return ch;
}
function cleanItem(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('Objet à fabriquer manquant.');
  const out = {};
  for (const k of ITEM_KEYS) if (v[k] !== undefined && v[k] !== null && v[k] !== '') out[k] = v[k];
  out.name = str(out.name, 120);
  if (!out.name) throw bad('Objet à fabriquer manquant.');
  if (out.nameEn !== undefined) out.nameEn = str(out.nameEn, 120);
  if (out.desc !== undefined) out.desc = str(out.desc, 1500);
  if (out.cat !== undefined && !ITEM_CATS.includes(out.cat)) delete out.cat;
  if (JSON.stringify(out).length > 4000) throw bad('Objet à fabriquer trop long.');
  return out;
}
/**
 * @type {(v: any, o?: { min?: number, max?: number }) => number}
 */
const days = (v, { min = 1, max = DT_LIMITS.days } = {}) => {
  const n = int(v);
  if (n === null || n < min || n > max) throw bad(`Durée invalide : de ${min} à ${max} jours.`);
  return n;
};
const cp = (v, name) => {
  const n = int(v);
  if (n === null || n < 0 || n > DT_LIMITS.maxCp) throw bad(`Montant invalide : ${name}.`);
  return n;
};
const titles = (d) => ({ fr: dtTitle(d, 'fr'), en: dtTitle(d, 'en') });

/** Données propres à l'activité, contrôlées par le serveur. */
function activityData(ctx, actor, b, rules) {
  switch (b.activity) {
    case 'craft': {
      const recipe = DT_RECIPES.includes(b.recipe) ? b.recipe : 'item';
      if (recipe !== 'item' && !rules.recipes) throw bad('Cette recette n’existe pas dans la version de règles de la campagne.');
      const item = cleanItem(b.item);
      const priceCp = recipe === 'item' ? cp(b.priceCp, 'prix de l’objet') : null;
      const helpers = Math.max(0, Math.min(rules.maxHelpers, int(b.helpers) || 0));
      const spellLevel = recipe === 'scroll' ? Math.max(0, Math.min(9, int(b.spellLevel) ?? 1)) : null;
      const plan = craftPlan({ recipe, priceCp, helpers, spellLevel }, rules);
      const tool = b.tool && typeof b.tool === 'object' ? { id: str(b.tool.id, 60) || null, name: str(b.tool.name, 80), nameEn: str(b.tool.nameEn, 80) } : null;
      return { recipe, item, priceCp, helpers, spellLevel, spell: recipe === 'scroll' ? str(b.spell, 80) : null, tool: tool?.name ? tool : null, qty: Math.max(1, Math.min(999, int(b.qty) || 1)), need: plan.needDays, materialsCp: plan.materialsCp };
    }
    case 'learn': {
      const kind = b.learn?.kind === 'language' ? 'language' : b.learn?.kind === 'tool' ? 'tool' : null;
      if (!kind) throw bad('Choisis un outil ou une langue à apprendre.');
      const learn = { kind, id: str(b.learn.id, 60) || null, name: str(b.learn.name, 80), nameEn: str(b.learn.nameEn, 80) };
      if (!learn.name) throw bad('Choisis un outil ou une langue à apprendre.');
      return { learn, need: rules.learnDays };
    }
    case 'work': return { skilled: b.skilled === true, job: str(b.job, DT_LIMITS.topic) };
    case 'rumors': return { topic: str(b.topic, DT_LIMITS.topic) };
    case 'shop': {
      const shop = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(b.shopId || ''));
      if (!shop || shop.type !== 'shop' || shop.deleted_at || shop.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, shop)) throw notFound('Boutique introuvable.');
      const lines = parseJson(shop.data)?.lines || [];
      const list = (Array.isArray(b.buy) ? b.buy : []).slice(0, DT_LIMITS.shopLines).map((x) => {
        const i = int(x?.i), qty = int(x?.qty);
        if (i === null || i < 0 || i >= lines.length || !lines[i]) throw notFound('Article introuvable.');
        if (qty === null || qty < 1 || qty > 999) throw bad('Quantité invalide.');
        return { i, qty, name: str(lines[i].fr || lines[i].args?.name || lines[i].n, 120), nameEn: str(lines[i].n || lines[i].args?.nameEn, 120), cp: Math.max(0, int(lines[i].cp) || 0) };
      });
      if (!list.length) throw bad('Choisis au moins un article.');
      return { shopId: shop.id, shopName: str(shop.title, 120), buy: list };
    }
    default: {
      const text = str(b.text, DT_LIMITS.text);
      if (!text) throw bad('Décris l’activité.');
      return { text };
    }
  }
}

/** Déclarer un intermède (joueur, pour un de ses personnages). */
export function declare(ctx, actor, b = {}) {
  assertModule(ctx, actor, 'intermedes');
  if (actor.role === 'guest') throw forbidden('Un invité ne déclare pas d’intermède.');
  const ch = ownChar(ctx, actor, b.characterId);
  if (!DT_ACTIVITIES.includes(b.activity)) throw bad('Activité inconnue.');
  const settings = settingsOf(ctx, actor.campaignId);
  const rules = dtRules(settings);
  const ask = days(b.days);
  const data = { characterId: ch.id, characterName: ch.name, activity: b.activity, ...activityData(ctx, actor, b, rules), ask, done: 0, status: 'pending', declaredDay: dayOf(settings), log: [] };
  Object.assign(data, stepMoney(data, rules, ask));
  const row = entries.create(ctx, actor, { type: 'downtime', title: dtTitle(data, L(actor, 'fr', 'en')), body: str(b.note, DT_LIMITS.note), data, visibility: 'gm', characterId: ch.id }, { trusted: true });
  for (const uid of gmsOf(ctx, actor.campaignId)) if (uid !== actor.userId) notifyUser(ctx, uid, actor.campaignId, 'downtime', { entryId: row.id, action: 'declared', by: ch.name, title: titles(data), days: ask }, { push: true });
  return row;
}

/** Continuer un projet en cours (fabriquer, apprendre) : nouvelle étape de `days` jours à valider. */
export function resume(ctx, actor, id, b = {}) {
  const row = loadRow(ctx, actor, id);
  if (row.owner_id !== actor.userId) throw forbidden('Seul le joueur qui l’a déclaré continue cet intermède.');
  const d = parseJson(row.data) || {};
  if (d.status !== 'progress') throw conflict('Cet intermède n’est pas en cours.');
  const rules = dtRules(settingsOf(ctx, actor.campaignId));
  const ask = days(b.days);
  const next = { ...d, ask, status: 'pending', ...stepMoney({ ...d, ask }, rules, ask) };
  const after = save(ctx, actor, row, next);
  for (const uid of gmsOf(ctx, actor.campaignId)) if (uid !== actor.userId) notifyUser(ctx, uid, actor.campaignId, 'downtime', { entryId: row.id, action: 'resumed', by: d.characterName, title: titles(d), days: ask }, { push: true });
  return entries.present(ctx, actor, after);
}

/** Retirer sa demande (joueur) : un projet déjà commencé revient « en cours », sinon l'intermède est annulé. */
export function cancel(ctx, actor, id) {
  const row = loadRow(ctx, actor, id);
  if (row.owner_id !== actor.userId) throw forbidden('Seul le joueur qui l’a déclaré retire cette demande.');
  const d = parseJson(row.data) || {};
  if (d.status !== 'pending' || busy.has(row.id)) throw conflict('Cet intermède a déjà reçu une réponse.');
  const after = save(ctx, actor, row, { ...d, ask: 0, costCp: 0, earnedCp: 0, status: (d.done || 0) > 0 && hasProgress(d.activity) ? 'progress' : 'cancelled' });
  return entries.present(ctx, actor, after);
}

/** Réponse du MJ : { decision: approve|reject, days?, need?, costCp?, earnedCp?, note?, rumors?: [texte], finish? }. */
export async function review(ctx, actor, id, b = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ valide un intermède.');
  const row = loadRow(ctx, actor, id);
  const d = parseJson(row.data) || {};
  if (d.status !== 'pending' || busy.has(row.id)) throw conflict('Cet intermède a déjà reçu une réponse.');
  const note = str(b.note, DT_LIMITS.note);
  const owner = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(row.owner_id);
  if (!owner) throw notFound('Membre introuvable.');
  const entryTitles = titles(d);
  const logLine = (extra) => [...(Array.isArray(d.log) ? d.log : []), { at: now(), by: actor.userId, gameDay: dayOf(settingsOf(ctx, actor.campaignId)), note, ...extra }].slice(-DT_LIMITS.log);
  if (b.decision === 'reject') {
    const after = save(ctx, actor, row, { ...d, ask: 0, costCp: 0, earnedCp: 0, status: (d.done || 0) > 0 && hasProgress(d.activity) ? 'progress' : 'rejected', gmNote: note, log: logLine({ decision: 'rejected' }) });
    notifyUser(ctx, row.owner_id, actor.campaignId, 'downtime', { entryId: row.id, action: 'rejected', title: entryTitles, note }, { push: true });
    return { entry: entries.present(ctx, actor, after) };
  }
  if (b.decision !== 'approve') throw bad('Décision inconnue.');
  const rules = dtRules(settingsOf(ctx, actor.campaignId));
  const step = days(b.days ?? d.ask, { min: 0 });
  const need = hasProgress(d.activity) ? days(b.need ?? d.need, { max: DT_LIMITS.need }) : null;
  const est = stepMoney({ ...d, need }, rules, step);
  const costCp = b.costCp === undefined || b.costCp === null ? est.costCp : cp(b.costCp, 'coût');
  const earnedCp = b.earnedCp === undefined || b.earnedCp === null ? est.earnedCp : cp(b.earnedCp, 'gain');
  const rumors = d.activity === 'rumors' ? (Array.isArray(b.rumors) ? b.rumors : []).map((x) => str(x, DT_LIMITS.rumor)).filter(Boolean).slice(0, DT_LIMITS.rumors) : [];
  const done = (Number(d.done) || 0) + step;
  const complete = hasProgress(d.activity) ? b.finish === true || done >= need : true;
  const ch = ctx.db.prepare('SELECT id, owner_id FROM characters WHERE id = ? AND campaign_id = ?').get(d.characterId, actor.campaignId);
  if (!ch || ch.owner_id !== row.owner_id) throw conflict('Le personnage de cet intermède n’appartient plus à ce joueur.');
  const who = actorFor(ctx, owner, actor.campaignId);
  const lang = owner.lang === 'en' ? 'en' : 'fr';
  const reason = lang === 'en' ? `Downtime: ${entryTitles.en}` : `Intermède : ${entryTitles.fr}`;
  const apply = (action, args) => characters.applyAction(ctx, who, ch.id, action, args);
  busy.add(row.id);
  const sales = [];
  try {
    // 1. achats chez le marchand (stock, prix de la boutique, rendu de monnaie) : un échec rend les achats déjà faits
    if (d.activity === 'shop') {
      try {
        for (const x of d.buy || []) {
          const r = await shops.buy(ctx, who, d.shopId, { i: x.i, qty: x.qty, characterId: ch.id });
          sales.push({ i: x.i, saleId: r.sale.id, qty: x.qty, cp: r.sale.cp });
        }
      } catch (e) {
        for (const s of sales.reverse()) await shops.refund(ctx, who, d.shopId, { i: s.i, saleId: s.saleId }).catch(() => {});
        sales.length = 0;
        throw e;
      }
    }
    // 2. l'argent : le coût d'abord (refus si la bourse ne suffit pas : rien d'autre ne se passe), puis le gain
    if (costCp > 0) {
      try {
        const c = shops.costOf(costCp);
        await apply('money', { amount: -c.cost, unit: c.unit, reason });
      } catch (e) {
        for (const s of sales.reverse()) await shops.refund(ctx, who, d.shopId, { i: s.i, saleId: s.saleId }).catch(() => {});
        throw e;
      }
    }
    if (earnedCp > 0) { const g = shops.costOf(earnedCp); await apply('money', { amount: g.cost, unit: g.unit, reason }); }
    // 3. l'effet de la dernière étape
    let itemId = null;
    if (complete && d.activity === 'craft') {
      const r = await apply('itemAdd', { ...d.item, qty: d.qty || 1, note: reason.slice(0, 200) });
      itemId = r.data?.id || null;
    }
    if (complete && d.activity === 'learn') {
      try { await apply('learn', { ...d.learn }); } catch (e) { if (!/already-known|déjà|already/.test(String(e?.message))) throw e; }
    }
    const rumorIds = [];
    for (const text of rumors) {
      const r = entries.create(ctx, who, { type: 'rumor', title: text.split(/[.!?\n]/)[0].slice(0, 120) || text.slice(0, 120), body: text, data: { status: 'open', source: reason.slice(0, 200) }, visibility: 'gm', characterId: ch.id });
      rumorIds.push(r.id);
    }
    // 4. la ligne d'historique de la fiche
    await apply('downtime', { title: entryTitles, days: step, status: complete ? 'done' : 'progress', note: note.slice(0, 200) });
    const after = save(ctx, actor, row, {
      ...d, need, done, ask: 0, costCp: 0, earnedCp: 0, status: complete ? 'done' : 'progress', gmNote: note,
      log: logLine({ decision: 'approved', days: step, costCp, earnedCp, complete, ...(itemId ? { itemId } : {}), ...(rumorIds.length ? { rumorIds } : {}), ...(sales.length ? { sales } : {}) }),
    });
    notifyUser(ctx, row.owner_id, actor.campaignId, 'downtime', { entryId: row.id, action: complete ? 'done' : 'progress', title: entryTitles, note, days: step }, { push: true });
    return { entry: entries.present(ctx, actor, after), character: characters.get(ctx, who, ch.id), rumorIds };
  } finally {
    busy.delete(row.id);
  }
}

/** Réglages de l'intermède pour la campagne (lecture par tous les membres : les joueurs voient les coûts). */
export function rules(ctx, actor) {
  assertModule(ctx, actor, 'intermedes');
  return dtRules(settingsOf(ctx, actor.campaignId));
}
