// Atlas à plusieurs niveaux (3.1, lot 6, MJ5) : graphe des cartes lisibles et des repères qui mènent de l'une à l'autre,
// tel que le lecteur le voit (logique pure dans shared/atlas.js). Aucune table neuve : le niveau d'une carte est dans sa
// data (data.level), le lien « cette carte en contient une autre » est un repère (entrée « pin » enfant de la carte) dont
// data.entryId mène à l'autre carte.
//
// Droits : seulement les cartes et les repères que le lecteur lit (même règle SQL que les listes d'entrées) ; un repère
// vers une carte qu'il ne lit pas ne fait aucun lien (ni l'identifiant ni le titre de la carte cachée ne partent).
// Écran de table et lecture seule : comme un joueur (rien de plus que ce qui est publié).
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { offTypesSql } from '../lib/modules.js';
import { parseJson } from '../db/index.js';
import { construireAtlas, chemin } from '../../shared/atlas.js';

/**
 * Graphe de l'atlas de la campagne de l'acteur.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ carte?: string }} [o] carte affichée : ajoute son fil d'Ariane (chemin depuis une racine)
 */
export function graphe(ctx, actor, { carte = '' } = {}) {
  const p = { cid: actor.campaignId, ...sqlParams(actor) };
  const off = offTypesSql(ctx, actor.campaignId);
  const cartes = ctx.db.prepare(`SELECT e.id, e.title, e.data FROM entries e WHERE e.campaign_id = @cid AND e.type = 'map' AND e.parent_id IS NULL AND ${entryReadableSql('e')}${off}`).all(p)
    .map((r) => ({ id: r.id, title: r.title, data: lecture(r.data) }));
  const ids = new Set(cartes.map((c) => c.id));
  // repères lisibles qui mènent à une carte lisible (la cible est vérifiée par ids : rien d'autre ne sort)
  const reperes = ctx.db.prepare(`SELECT e.id, e.parent_id, e.title, json_extract(e.data, '$.entryId') AS cible, json_extract(e.data, '$.x') AS x, json_extract(e.data, '$.y') AS y
      FROM entries e WHERE e.campaign_id = @cid AND e.type = 'pin' AND json_extract(e.data, '$.entryId') IS NOT NULL AND ${entryReadableSql('e')}`).all(p)
    .filter((r) => ids.has(r.parent_id) && ids.has(String(r.cible)))
    .map((r) => ({ id: r.id, parentId: r.parent_id, title: r.title, data: { entryId: String(r.cible), x: r.x, y: r.y } }));
  const atlas = construireAtlas(cartes, reperes);
  return carte ? { ...atlas, chemin: chemin(atlas, String(carte)) } : atlas;
}

/** Seules les clés qui décident du niveau sont lues (la data d'une carte peut être lourde ; rien d'autre ne sort). */
function lecture(raw) {
  const d = parseJson(raw) || {};
  return { level: d.level, gen: d.gen ? { type: d.gen.type } : undefined, grid: d.grid ? { kind: d.grid.kind } : undefined };
}
