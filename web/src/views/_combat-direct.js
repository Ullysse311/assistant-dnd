/* Combat en direct (3.0, lot 4, chantier combat-direct) : outils communs du tour de monstre en un geste (MJ2) et des
   réactions proposées hors tour (JO3). Ce module n'importe pas _soiree.js (qui importe le bandeau des réactions). */
import { t } from '../core/i18n.js';

const combatKey = (ctx) => ctx.path('/combat');

/** Opération sur le combat en cours (comme combatOp de _soiree.js : version, deux nouvelles tentatives sur 409). */
export async function directOp(ctx, action, args) {
  const key = combatKey(ctx);
  for (let attempt = 0; ; attempt++) {
    let cur = ctx.store.get(key)?.current;
    if (!cur) cur = (await ctx.store.fetch(key, { force: true }))?.current;
    if (!cur) throw new Error(t('soiree.combat.none'));
    try {
      const res = await ctx.api.post(ctx.path(`/combats/${cur.id}/ops`), { action, args, ifVersion: cur.version }, { queue: false });
      ctx.store.set(key, { current: res?.status === 'active' ? res : null });
      return res;
    } catch (e) {
      if (!(e.status === 409 && attempt < 2 && e.current)) throw e;
      ctx.store.set(key, { current: e.current });
    }
  }
}
/** Combat en cours tel que le store le tient (vue projetée pour ce lecteur), ou null. */
export const currentCombat = (ctx) => ctx.store.get(combatKey(ctx))?.current || null;

/**
 * Chiffre flottant au-dessus d'une cible (chantier des-3d-moments, VP30 : afficherFlottant de web/src/core/flottants.js).
 * Appelé derrière un test d'existence : tant que ce module n'est pas là, rien ne s'affiche (le toast suffit).
 * À l'intégration des deux chantiers, l'orchestrateur peut l'importer ici directement.
 * @param {{ cible: Element|string|null, valeur: number, type?: string, critique?: boolean }} o
 */
export function flottant(o) {
  const f = /** @type {any} */ (globalThis).grimoireFlottants?.afficherFlottant;
  if (typeof f !== 'function') return false;
  try { f(o); return true; } catch (e) { return false; }
}
