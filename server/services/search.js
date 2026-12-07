// Recherche globale : entrées lisibles (plein texte) + personnages visibles
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { ftsQuery, present } from './entries.js';
import { list as listChars } from './characters.js';
import { str } from '../lib/validate.js';
import { offTypesSql } from '../lib/modules.js';

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} q
 * @param {{ limit?: number|string, types?: any }} [options]
 */
export function search(ctx, actor, q, { limit = 30, types } = {}) {
  const text = str(q, { name: 'recherche', min: 1, max: 200 });
  const p = { cid: actor.campaignId, ...sqlParams(actor), q: ftsQuery(text), like: `%${text.replace(/[%_]/g, '')}%` };
  // 2.6 (A14) : les entrées des modules éteints par le MJ n'apparaissent pas (elles restent dans la base)
  let typeSql = offTypesSql(ctx, actor.campaignId);
  if (types) { const ts = String(types).split(',').filter(Boolean).slice(0, 20); typeSql += ` AND e.type IN (${ts.map((_, i) => '@ty' + i).join(',')})`; ts.forEach((t, i) => { p['ty' + i] = t; }); }
  const n = Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 30));
  const rows = ctx.db.prepare(`
    SELECT e.*, u.display_name AS owner_name, bm25(entries_fts, 5.0, 1.0) AS score
    FROM entries_fts JOIN entries e ON e.rowid = entries_fts.rowid JOIN users u ON u.id = e.owner_id
    WHERE entries_fts MATCH @q AND e.campaign_id = @cid AND ${entryReadableSql('e')} ${typeSql}
    ORDER BY score LIMIT ${n}`).all(p);
  // aucun résultat avec tous les mots : on cherche n'importe lequel (questions en langage courant)
  if (rows.length < Math.min(3, n)) {
    const anyRows = ctx.db.prepare(`
      SELECT e.*, u.display_name AS owner_name, bm25(entries_fts, 5.0, 1.0) AS score
      FROM entries_fts JOIN entries e ON e.rowid = entries_fts.rowid JOIN users u ON u.id = e.owner_id
      WHERE entries_fts MATCH @qa AND e.campaign_id = @cid AND ${entryReadableSql('e')} ${typeSql}
      ORDER BY score LIMIT ${n}`).all({ ...p, qa: ftsQuery(text, { any: true }) });
    const have = new Set(rows.map((r) => r.id));
    for (const r of anyRows) if (!have.has(r.id) && rows.length < n) { rows.push(r); have.add(r.id); }
  }
  const seen = new Set(rows.map((r) => r.id));
  // complément : correspondance simple sur le titre (mots très courts ou caractères spéciaux)
  if (rows.length < n) {
    const more = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id
      WHERE e.campaign_id = @cid AND ${entryReadableSql('e')} ${typeSql} AND e.title LIKE @like LIMIT ${n}`).all(p);
    for (const r of more) if (!seen.has(r.id) && rows.length < n) { rows.push(r); seen.add(r.id); }
  }
  const needle = text.toLowerCase();
  const characters = listChars(ctx, actor).filter((c) => c.name.toLowerCase().includes(needle)).slice(0, 10);
  return { entries: rows.map((r) => present(ctx, actor, r, { full: false })), characters };
}
