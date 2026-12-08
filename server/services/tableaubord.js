// Tableau de bord personnel (3.1, JO7, chantier heros-prestige) : GET /campaigns/:cid/me/stats. Seulement MES données
// dans CETTE campagne : mes jets (tous, secrets compris : ils sont à moi ; jamais ceux des autres, même publics) et
// l'historique de MES personnages (dégâts et soins reçus, sorts lancés). Le journal de BK4 n'étant pas encore là, on lit
// les jets (dice_rolls) et l'historique existant (character_revisions : les 200 derniers gestes de chaque fiche).
// Calculs purs dans shared/tableau-bord.js.
import { parseJson } from '../db/index.js';
import { int } from '../lib/validate.js';
import { statsJets, pvRecus, sortsFavoris } from '../../shared/tableau-bord.js';

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ days?: any, character?: any }} [q]
 */
export function mesStats(ctx, actor, { days, character } = {}) {
  const d = int(days ?? 365, { name: 'jours', min: 1, max: 3650 });
  const since = new Date(Date.now() - d * 86400000).toISOString();
  const persos = ctx.db.prepare('SELECT id, name, sheet, status FROM characters WHERE campaign_id = ? AND owner_id = ? ORDER BY status, name COLLATE NOCASE').all(actor.campaignId, actor.userId);
  const filtre = character ? persos.filter((c) => c.id === String(character)) : persos;
  const ids = new Set(filtre.map((c) => c.id));
  const rows = ctx.db.prepare('SELECT character_id, result FROM dice_rolls WHERE campaign_id = ? AND user_id = ? AND created_at >= ? ORDER BY created_at').all(actor.campaignId, actor.userId, since);
  const jets = statsJets(rows.filter((r) => !character || ids.has(r.character_id)).map((r) => parseJson(r.result)));
  let recus = 0, soins = 0, chutes = 0;
  const labels = [];
  for (const c of filtre) {
    const revs = ctx.db.prepare('SELECT sheet, label FROM character_revisions WHERE character_id = ? AND created_at >= ? ORDER BY id').all(c.id, since);
    const pv = pvRecus([...revs.map((r) => parseJson(r.sheet)), parseJson(c.sheet)]);
    recus += pv.recus; soins += pv.soins; chutes += pv.chutes;
    for (const r of revs) if (r.label) labels.push(r.label);
  }
  return {
    days: d,
    characters: persos.map((c) => ({ id: c.id, name: c.name, status: c.status })),
    character: character && ids.size ? String(character) : null,
    jets: jets.jets, des: jets.des, crits: jets.crits, maudit: jets.maudit,
    degats: { ...jets.degats, recus, soins, chutes },
    sorts: sortsFavoris(labels),
  };
}
