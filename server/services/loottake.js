// Butin : « Prendre » une ligne d'objet (QA joueur J-36). Le butin (entrée « loot ») appartient à celui qui l'a saisi, le
// plus souvent le MJ ; un joueur qui le lit peut y PRENDRE un objet pour un de ses personnages : la prise est notée sur la
// ligne (data.items[i].taken = [{ id, characterId, name, qty, by, at }]) et la quantité restante baisse d'autant, sans
// changer la quantité ni la valeur de la ligne (le partage des pièces reste juste). Une ligne prise en entier par un seul
// personnage le prend pour porteur (carrier), l'ancien porteur est gardé pour « Rendre ». L'objet lui-même arrive dans le
// sac par l'action itemAdd du moteur (client : act, annulable) ; l'annulation rend la prise (untake).
import { newId, now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, peutCommeMj } from '../lib/perms.js';
import { present, notify } from './entries.js';
import { estHors } from './characters.js';
import { assertModule } from '../lib/modules.js';

const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : NaN);
/** Quantité déjà prise d'une ligne de butin. */
export const takenQty = (row) => (Array.isArray(row?.taken) ? row.taken : []).reduce((t, x) => t + (Number(x?.qty) || 0), 0);
/** Quantité encore à prendre d'une ligne de butin (jamais négative). */
export const remainingQty = (row) => Math.max(0, Math.max(1, int(row?.qty ?? 1) || 1) - takenQty(row));

function loadLoot(ctx, actor, id, i) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!row || row.type !== 'loot' || row.deleted_at || !canReadEntry(ctx, actor, row)) throw notFound('Butin introuvable.');
  if (actor.role === 'guest') throw forbidden('Un invité ne peut rien prendre.');
  const data = parseJson(row.data) || {};
  const items = Array.isArray(data.items) ? data.items : [];
  const k = int(i);
  if (!Number.isInteger(k) || k < 0 || k >= items.length || !items[k] || !String(items[k].name || '').trim()) throw notFound('Objet du butin introuvable.');
  return { row, data, items, k };
}

function save(ctx, actor, row, data) {
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
    ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  })();
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  notify(ctx, after, 'updated', row);
  return present(ctx, actor, after);
}

/**
 * Prend qty exemplaires de la ligne i du butin id pour le personnage characterId (à moi). Renvoie { loot, take }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ i?: number, qty?: number, characterId?: string }} [options]
 */
export function take(ctx, actor, id, { i, qty = 1, characterId } = {}) {
  assertModule(ctx, actor, 'butin'); // 2.6 (A14) : butin éteint par le MJ
  if (actor.role === 'guest') throw forbidden('Un invité ne peut rien prendre.');
  const ch = ctx.db.prepare('SELECT id, name, owner_id, sheet FROM characters WHERE id = ? AND campaign_id = ?').get(String(characterId || ''), actor.campaignId);
  // 4.0 (table-joueurs) : un personnage hors Grimoire (tenu par la table) prend sa part par tout joueur ; la prise garde son auteur
  if (!ch || (ch.owner_id !== actor.userId && !estHors(ch))) throw bad('Choisis un de tes personnages.');
  const n = int(qty);
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw bad('Quantité invalide.');
  // lecture et écriture dans la même transaction : deux joueurs ne prennent pas le même lingot
  return ctx.db.transaction(() => {
    const { row, data, items, k } = loadLoot(ctx, actor, id, i);
    const it = items[k];
    const left = remainingQty(it);
    if (left < n) {
      const who = [...new Set((it.taken || []).map((x) => x.name).filter(Boolean))].join(', ');
      throw conflict(left ? `Il ne reste que ${left} « ${it.name} » dans ce butin.` : `« ${it.name} » a déjà été pris${who ? ` par ${who}` : ''}.`, { remaining: left });
    }
    const tk = { id: newId(), characterId: ch.id, name: ch.name, qty: n, by: actor.userId, at: now() };
    const nextItem = { ...it, taken: [...(Array.isArray(it.taken) ? it.taken : []), tk] };
    // porteur : le personnage qui a tout pris (l'ancien porteur est gardé pour « Rendre »)
    if (remainingQty(nextItem) === 0 && nextItem.taken.every((x) => x.characterId === ch.id)) {
      if (nextItem.carrier !== ch.id && nextItem.prevCarrier === undefined) nextItem.prevCarrier = nextItem.carrier ?? null;
      nextItem.carrier = ch.id;
    }
    const next = { ...data, items: items.map((x, j) => (j === k ? nextItem : x)) };
    return { loot: save(ctx, actor, row, next), take: tk };
  })();
}

/**
 * Rend une prise (annulation de « Prendre ») : par celui qui l'a faite, ou par le MJ. Renvoie { loot }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ i?: number, takeId?: string }} [options]
 */
export function untake(ctx, actor, id, { i, takeId } = {}) {
  assertModule(ctx, actor, 'butin');
  return ctx.db.transaction(() => {
    const { row, data, items, k } = loadLoot(ctx, actor, id, i);
    const it = items[k];
    const tk = (Array.isArray(it.taken) ? it.taken : []).find((x) => x.id === takeId);
    if (!tk) throw notFound('Prise introuvable.');
    if (tk.by !== actor.userId && !actor.isGm && !peutCommeMj(ctx, actor, 'butin')) throw forbidden('Seul celui qui l’a pris (ou le MJ) peut le rendre.');
    const nextItem = { ...it, taken: it.taken.filter((x) => x.id !== takeId) };
    if (!nextItem.taken.length) delete nextItem.taken;
    if (nextItem.prevCarrier !== undefined && nextItem.carrier === tk.characterId) {
      if (nextItem.prevCarrier === null) delete nextItem.carrier; else nextItem.carrier = nextItem.prevCarrier;
      delete nextItem.prevCarrier;
    }
    const next = { ...data, items: items.map((x, j) => (j === k ? nextItem : x)) };
    return { loot: save(ctx, actor, row, next) };
  })();
}
