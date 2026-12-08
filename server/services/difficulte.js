// Difficulté en direct (3.0, lot 4, MJ9) : l'estimation de la rencontre refaite pendant le combat avec ce qui reste
// (PV des monstres et du groupe, ressources des personnages), et des suggestions (renfort, retraite, monstre affaibli)
// que le MJ applique lui-même s'il le veut : rien n'est jamais appliqué ici. Calcul pur : shared/difficulte-direct.js.
// Droits : le MJ seulement (elle lit les PV des monstres cachés et les ressources des fiches) ; 403 pour tout autre.
// Méthode : celle de la version de règles de la campagne (budget d'XP par personnage du SRD 5.2.1, lu dans ses
// données) ; une version sans table ne reçoit aucune catégorie inventée (methode: null), seulement l'état du groupe.
import { forbidden, notFound } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { getRef } from './homebrew.js';
import * as srd from './srd.js';
import * as R from '../../shared/rules/index.js';
import { budgetTable } from '../../shared/encounters.js';
import { estimerEnDirect, ressourcesRestantes } from '../../shared/difficulte-direct.js';

/** Combat de la campagne (celui donné, sinon le combat en cours), ou null. */
function combatRow(ctx, actor, id) {
  if (id) {
    const r = ctx.db.prepare('SELECT * FROM combats WHERE id = ?').get(String(id));
    if (!r || r.campaign_id !== actor.campaignId) throw notFound('Combat introuvable.');
    return r;
  }
  return ctx.db.prepare("SELECT * FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(actor.campaignId) || null;
}
const niveauDe = (sheet) => Math.max(1, Math.min(20, (sheet?.classes || []).reduce((a, c) => a + (Number(c.level) || 0), 0) || Number(sheet?.level) || 1));

/**
 * Estimation en direct d'un combat (MJ seulement).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} [combatId]
 */
export function estimer(ctx, actor, combatId) {
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const row = combatRow(ctx, actor, combatId);
  if (!row) return { combatId: null, estimation: null };
  const s = parseJson(row.state, {});
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const blocs = new Map();
  const bloc = (id) => {
    if (!blocs.has(id)) { let b = null; try { b = getRef(ctx, { ...actor, isGm: true }, 'monstre', id)?.item || null; } catch { b = null; } blocs.set(id, b); }
    return blocs.get(id);
  };
  const monstres = [];
  const pjs = [];
  const sheets = new Map(ctx.db.prepare('SELECT id, sheet, status FROM characters WHERE campaign_id = ?').all(actor.campaignId).map((c) => [c.id, c]));
  for (const c of s.order || []) {
    if (c.kind === 'npc' && !c.creature && !c.follower) {
      const b = c.srd?.id ? bloc(c.srd.id) : null;
      const xp = b && Number.isFinite(Number(b.xp)) ? Number(b.xp) : (Number.isFinite(Number(c.xp)) ? Number(c.xp) : null);
      monstres.push({ id: c.id, name: c.name, srd: c.srd?.id || null, xp, hp: c.hp && Number(c.hp.max) > 0 ? { current: Number(c.hp.current) || 0, max: Number(c.hp.max) } : null });
    } else if (c.kind === 'pc' && c.characterId) {
      const ch = sheets.get(c.characterId);
      const sheet = ch ? parseJson(ch.sheet) : null;
      if (!sheet) continue;
      let d = null;
      try { d = R.derive(sheet); } catch { d = null; }
      const hp = d?.hp || sheet.hp || null;
      pjs.push({ id: c.id, name: c.name, level: niveauDe(sheet), hp, ressources: d ? ressourcesRestantes(d) : null, down: ch.status === 'dead' || !!d?.dead });
    }
  }
  const table = budgetTable(srd.all(ctx, 'outil', { ruleset })) || budgetTable(srd.all(ctx, 'regle', { ruleset }));
  return { combatId: row.id, ruleset, estimation: estimerEnDirect({ monstres, pjs, table, round: Number(s.round) || 1 }) };
}
