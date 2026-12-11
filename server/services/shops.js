// Marchand : acheter dans une boutique du MJ (entrée « shop »). La boutique appartient à un MJ de la campagne ; un joueur
// qui la lit achète une ligne pour un de ses personnages : le stock baisse (data.lines[i].sold = [{ id, characterId,
// name, qty, cp, by, at, itemId }]) et l'achat passe par l'action « buy » du moteur (bourse débitée avec rendu de
// monnaie, objet dans le sac), sinon rien n'est vendu. Le prix est celui de la boutique, jamais celui du client. « Annuler » (refund)
// rend l'objet et l'argent puis remet le stock, par l'acheteur seulement.
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, tenueDe } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import { present, notify } from './entries.js';
import * as characters from './characters.js';

const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : NaN);
/** Quantité vendue d'une ligne. */
export const soldQty = (line) => (Array.isArray(line?.sold) ? line.sold : []).reduce((t, x) => t + (Number(x?.qty) || 0), 0);
/** Stock restant (null : illimité). */
export const remainingQty = (line) => (line?.qty == null ? null : Math.max(0, int(line.qty) - soldQty(line)));
/** Champs d'objet acceptés depuis une ligne de boutique vers l'action « buy » (pas de bonus déclarés). */
const ARG_KEYS = ['name', 'nameEn', 'cat', 'weight', 'value', 'rarity', 'attunement', 'desc', 'weapon', 'armor', 'charges'];
/** Prix en pc → { cost, unit } dans la plus grande pièce qui tombe juste. */
export function costOf(cp) {
  if (cp % 100 === 0) return { cost: cp / 100, unit: 'gp' };
  if (cp % 10 === 0) return { cost: cp / 10, unit: 'sp' };
  return { cost: cp, unit: 'cp' };
}

function loadShop(ctx, actor, id, i) {
  assertModule(ctx, actor, 'marchand'); // 2.6 (A14)
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.type !== 'shop' || row.deleted_at || row.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, row)) throw notFound('Boutique introuvable.');
  // seule une boutique tenue par un MJ de la campagne vend (un joueur ne fabrique pas de marchand pour les autres)
  const owner = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(row.campaign_id, row.owner_id);
  // 4.0 (table-joueurs) : dans une campagne tenue par les joueurs, une boutique notée par un joueur vend aussi
  if (owner?.role !== 'gm' && !(owner?.role === 'player' && tenueDe(ctx, row.campaign_id))) throw forbidden('Cette boutique n’est pas tenue par le MJ.');
  const data = parseJson(row.data) || {};
  const lines = Array.isArray(data.lines) ? data.lines : [];
  const k = int(i);
  if (!Number.isInteger(k) || k < 0 || k >= lines.length || !lines[k] || !String(lines[k].args?.name || lines[k].n || '').trim()) throw notFound('Article introuvable.');
  return { row, data, lines, k };
}
function save(ctx, actor, row, data) {
  const t = now();
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  return ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
}
const withLine = (data, lines, k, line) => ({ ...data, lines: lines.map((x, j) => (j === k ? line : x)) });
/** Arguments de l'action « buy » pour qty exemplaires de la ligne. */
export function buyArgs(line, qty) {
  const a = {};
  for (const key of ARG_KEYS) if (line.args?.[key] !== undefined && line.args[key] !== null && line.args[key] !== '') a[key] = line.args[key];
  if (!a.name) a.name = String(line.fr || line.n || '').slice(0, 120);
  if (!a.nameEn && line.n) a.nameEn = String(line.n).slice(0, 120);
  const cp = Math.max(0, int(line.cp) || 0) * qty;
  const { cost, unit } = costOf(cp);
  return { ...a, qty, cost, unit, value: (Math.max(0, int(line.cp) || 0)) / 100 };
}

/**
 * Achète qty exemplaires de la ligne i de la boutique id pour le personnage characterId (à moi).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ i?: number, qty?: number, characterId?: string }} [options]
 */
export async function buy(ctx, actor, id, { i, qty = 1, characterId } = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne peut rien acheter.');
  const ch = ctx.db.prepare('SELECT id, name, owner_id FROM characters WHERE id = ? AND campaign_id = ?').get(String(characterId || ''), actor.campaignId);
  if (!ch || ch.owner_id !== actor.userId) throw bad('Choisis un de tes personnages.');
  const n = int(qty);
  if (!Number.isInteger(n) || n < 1 || n > 999) throw bad('Quantité invalide.');
  // réservation du stock (lecture et écriture dans la même transaction : deux joueurs n'achètent pas la dernière potion)
  const sale = { id: newId(), characterId: ch.id, name: ch.name, qty: n, cp: 0, by: actor.userId, at: now() };
  let line;
  ctx.db.transaction(() => {
    const s = loadShop(ctx, actor, id, i);
    line = s.lines[s.k];
    const left = remainingQty(line);
    if (left !== null && left < n) throw conflict(left ? `Il ne reste que ${left} « ${line.fr || line.n} ».` : `« ${line.fr || line.n} » est épuisé.`, { remaining: left });
    sale.cp = Math.max(0, int(line.cp) || 0) * n;
    save(ctx, actor, s.row, withLine(s.data, s.lines, s.k, { ...line, sold: [...(Array.isArray(line.sold) ? line.sold : []), sale] }));
  })();
  const release = () => ctx.db.transaction(() => {
    const s = loadShop(ctx, actor, id, i);
    const l = s.lines[s.k];
    save(ctx, actor, s.row, withLine(s.data, s.lines, s.k, { ...l, sold: (l.sold || []).filter((x) => x.id !== sale.id) }));
  })();
  let res;
  try {
    res = await characters.applyAction(ctx, actor, ch.id, 'buy', buyArgs(line, n));
  } catch (e) {
    release(); // pas assez d'argent, fiche verrouillée… : rien n'est vendu
    throw e;
  }
  // ligne du sac qui a reçu l'objet : « Annuler » la vise elle, pas un autre objet du même nom
  if (res.data?.id) {
    sale.itemId = res.data.id;
    ctx.db.transaction(() => {
      const s = loadShop(ctx, actor, id, i);
      const l = s.lines[s.k];
      save(ctx, actor, s.row, withLine(s.data, s.lines, s.k, { ...l, sold: (l.sold || []).map((x) => (x.id === sale.id ? { ...x, itemId: sale.itemId } : x)) }));
    })();
  }
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id));
  notify(ctx, after, 'updated');
  return { shop: present(ctx, actor, after), sale, character: res.character, q: res.q, d: res.d, msgs: res.msgs };
}

/**
 * Annule un achat (par l'acheteur) : l'objet quitte le sac, l'argent revient, le stock est remis.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ i?: number, saleId?: string }} [options]
 */
export async function refund(ctx, actor, id, { i, saleId } = {}) {
  const { lines, k } = loadShop(ctx, actor, id, i);
  const line = lines[k];
  const sale = (Array.isArray(line.sold) ? line.sold : []).find((x) => x.id === saleId);
  if (!sale) throw notFound('Achat introuvable.');
  if (sale.by !== actor.userId) throw forbidden('Seul l’acheteur peut annuler son achat.');
  const a = buyArgs(line, sale.qty);
  // l'objet d'abord (refus s'il n'est plus dans le sac), puis l'argent
  await characters.applyAction(ctx, actor, sale.characterId, 'itemUse', { ...(sale.itemId ? { id: sale.itemId } : { query: a.name }), n: sale.qty, reason: actor.user?.lang === 'en' ? 'returned' : 'rendu' });
  const back = costOf(Number(sale.cp) || 0);
  const res = sale.cp > 0 ? await characters.applyAction(ctx, actor, sale.characterId, 'money', { amount: back.cost, unit: back.unit, reason: actor.user?.lang === 'en' ? 'refund' : 'remboursement' }) : null;
  const after = ctx.db.transaction(() => {
    const s = loadShop(ctx, actor, id, i);
    const l = s.lines[s.k];
    return save(ctx, actor, s.row, withLine(s.data, s.lines, s.k, { ...l, sold: (l.sold || []).filter((x) => x.id !== saleId) }));
  })();
  notify(ctx, after, 'updated');
  return { shop: present(ctx, actor, after), character: res?.character || characters.get(ctx, actor, sale.characterId) };
}
