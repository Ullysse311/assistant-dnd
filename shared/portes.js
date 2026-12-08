/* Aux portes de la mort (3.1, VP24) : décisions pures, partagées par le client (core/portes.js) et les tests.
   L'état se lit sur la fiche calculée par le moteur (derive : dead, dying, stable) et le statut du personnage ; il ne se
   calcule que pour qui voit la fiche complète (le joueur du personnage, ou un partage « complet ») : ailleurs, rien ne
   trahit l'état (PV cachés par le MJ, partage « état » ou « nom »). */

/** États : 'ok' (debout), 'dying' (à 0 PV, jets contre la mort), 'stable' (à 0 PV, stabilisé), 'dead' (mort). */
export const ETATS_PORTES = /** @type {const} */ (['ok', 'dying', 'stable', 'dead']);
/** Battements par salve (une salve à l'arrivée à 0 PV, puis à chaque jet contre la mort) : la salve s'arrête seule. */
export const BATTEMENTS = 3;

/**
 * État d'un personnage d'après la fiche calculée par le moteur.
 * @param {{ dead?: boolean, dying?: boolean, stable?: boolean, hp?: { current?: number } } | null | undefined} d
 * @param {{ status?: string }} [o] statut du personnage ('dead' : au Panthéon)
 * @returns {'ok' | 'dying' | 'stable' | 'dead'}
 */
export function etatPortes(d, { status } = {}) {
  if (status === 'dead' || d?.dead) return 'dead';
  if (!d || Number(d.hp?.current) > 0) return 'ok';
  if (d.stable) return 'stable';
  return d.dying ? 'dying' : 'ok';
}

/**
 * Intervalle entre deux battements (millisecondes) : plus d'échecs, plus le cœur s'emballe ; des succès l'apaisent.
 * @param {{ success?: number, failure?: number } | null | undefined} ds
 */
export function rythme(ds) {
  const f = Math.max(0, Math.min(3, Number(ds?.failure) || 0));
  const s = Math.max(0, Math.min(3, Number(ds?.success) || 0));
  return Math.max(520, 1200 - f * 260 + s * 120);
}

/**
 * Cases qui viennent de s'allumer entre deux lectures des jets contre la mort (pour les faire briller), et salve :
 * vraie quand le personnage arrive à 0 PV ou qu'un jet vient d'être noté. Première lecture (avant = null) : rien ne
 * brille, la salve ne part que si le personnage est déjà à 0 PV et en train de mourir (fiche ouverte à cet instant).
 * @param {{ etat: string, success?: number, failure?: number } | null} avant
 * @param {{ etat: string, success?: number, failure?: number }} apres
 * @returns {{ ok: number[], bad: number[], salve: boolean, change: boolean }}
 */
export function nouveauxJets(avant, apres) {
  const n = (x) => Math.max(0, Math.min(3, Number(x) || 0));
  const plus = (a, b) => { const out = []; for (let i = n(a); i < n(b); i++) out.push(i); return out; };
  if (!avant) return { ok: [], bad: [], salve: apres.etat === 'dying', change: false };
  const meme = avant.etat === apres.etat;
  const ok = meme && apres.etat === 'dying' ? plus(avant.success, apres.success) : [];
  const bad = meme && apres.etat === 'dying' ? plus(avant.failure, apres.failure) : [];
  return { ok, bad, salve: apres.etat === 'dying' && (!meme || ok.length > 0 || bad.length > 0), change: !meme };
}
