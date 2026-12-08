/* Difficulté en direct (3.0, lot 4, MJ9) : calcul pur, partagé par le serveur (services/difficulte.js) et les tests.
   Pendant le combat, l'estimation de la version de règles de la campagne (budget d'XP par personnage du SRD 5.2.1,
   shared/encounters.js : rien n'est inventé pour une version qui n'a pas de table) est refaite avec ce qui reste :
   - côté monstres : l'XP de chaque monstre encore debout, pondérée par la part de PV qui lui reste ;
   - côté groupe : le budget de départ multiplié par l'état du groupe (PV restants et ressources : emplacements de sorts
     pondérés par leur niveau, ressources de classe ; un personnage à terre compte pour zéro).
   Elle SUGGÈRE un ajustement (renfort, retraite, monstre affaibli) ; rien n'est jamais appliqué seul. */
import { partyBudget, difficulty } from './encounters.js';

export const RANG = Object.freeze({ low: 0, moderate: 1, high: 2, beyond: 3 });
const clamp01 = (x) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
const fracPv = (hp) => (hp && Number(hp.max) > 0 ? clamp01((Number(hp.current) || 0) / Number(hp.max)) : 1);

/**
 * Part des ressources qui reste à un personnage (0 à 1), d'après sa fiche calculée (R.derive) ; null s'il n'en a pas.
 * Emplacements de sorts et de pacte pondérés par leur niveau, ressources de classe à parts égales ; moyenne des deux.
 * @param {any} d  fiche calculée
 */
export function ressourcesRestantes(d) {
  const parts = [];
  let tot = 0, dispo = 0;
  for (const s of Array.isArray(d?.slots) ? d.slots : []) { const lv = Number(s.level) || 1; tot += (Number(s.max) || 0) * lv; dispo += Math.max(0, Number(s.available) || 0) * lv; }
  if (d?.pact && Number(d.pact.max) > 0) { const lv = Number(d.pact.level) || 1; tot += Number(d.pact.max) * lv; dispo += Math.max(0, Number(d.pact.available) || 0) * lv; }
  if (tot > 0) parts.push(clamp01(dispo / tot));
  const res = (Array.isArray(d?.resources) ? d.resources : []).filter((r) => Number(r.max) > 0 && !r.pool);
  if (res.length) parts.push(res.reduce((a, r) => a + clamp01((Number(r.max) - (Number(r.used) || 0)) / Number(r.max)), 0) / res.length);
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
}

/**
 * État d'un personnage (0 à 1) : 65 % ses PV (temporaires compris), 35 % ses ressources (sans ressources : ses PV) ;
 * à terre (0 PV, mort) : 0.
 * @param {{ hp?: { current: number, max: number, temp?: number }, ressources?: number|null, down?: boolean }} pj
 */
export function etatPj(pj) {
  if (pj.down || (pj.hp && Number(pj.hp.max) > 0 && (Number(pj.hp.current) || 0) <= 0)) return 0;
  const pv = pj.hp && Number(pj.hp.max) > 0 ? clamp01(((Number(pj.hp.current) || 0) + (Number(pj.hp.temp) || 0)) / Number(pj.hp.max)) : 1;
  const res = pj.ressources == null ? pv : clamp01(pj.ressources);
  return 0.65 * pv + 0.35 * res;
}

const arrondi = (b, f) => (b ? { low: Math.round(b.low * f), moderate: Math.round(b.moderate * f), high: Math.round(b.high * f) } : null);

/**
 * Estimation en direct.
 * @param {{
 *   monstres: { id: string, name: string, srd?: string|null, xp: number|null, hp?: { current: number, max: number } | null, out?: boolean }[],
 *   pjs: { id: string, name: string, level: number, hp?: { current: number, max: number, temp?: number }, ressources?: number|null, down?: boolean }[],
 *   table: Record<string, { low: number, moderate: number, high: number }> | null,
 *   round?: number,
 * }} o
 */
export function estimerEnDirect({ monstres = [], pjs = [], table = null, round = 0 }) {
  const vivants = monstres.filter((m) => !m.out && (!m.hp || !(Number(m.hp.max) > 0) || (Number(m.hp.current) || 0) > 0));
  const xpConnue = (m) => (Number.isFinite(Number(m.xp)) && m.xp != null ? Number(m.xp) : 0);
  const xpDepart = monstres.reduce((a, m) => a + xpConnue(m), 0);
  const parMonstre = vivants.map((m) => ({ id: m.id, name: m.name, srd: m.srd || null, xp: xpConnue(m), frac: fracPv(m.hp), hp: m.hp || null, reste: Math.round(xpConnue(m) * fracPv(m.hp)) }));
  const xpRestant = parMonstre.reduce((a, m) => a + m.reste, 0);
  const inconnus = monstres.filter((m) => m.xp == null).length;
  const etats = pjs.map((p) => ({ id: p.id, name: p.name, etat: etatPj(p), down: etatPj(p) === 0, pv: fracPv(p.hp), ressources: p.ressources ?? null }));
  const etatGroupe = etats.length ? etats.reduce((a, p) => a + p.etat, 0) / etats.length : 0;
  const base = table ? partyBudget(table, pjs.map((p) => p.level)) : null;
  const effectif = arrondi(base, etatGroupe);
  const avant = difficulty(xpDepart, base);
  let maintenant = difficulty(xpRestant, effectif);
  if (base && vivants.length && etatGroupe === 0) maintenant = 'beyond';
  if (base && !vivants.length) maintenant = 'low';
  const tendance = avant && maintenant ? (RANG[maintenant] > RANG[avant] ? 'harder' : RANG[maintenant] < RANG[avant] ? 'easier' : 'same') : null;

  /** @type {{ kind: 'renfort'|'retraite'|'affaiblir', xp?: number, n?: number, srd?: string|null, name?: string, id?: string, pv?: number, why: string }[]} */
  const suggestions = [];
  const aTerre = etats.filter((p) => p.down).length;
  const fort = parMonstre.slice().sort((a, b) => b.reste - a.reste)[0] || null;
  // PV à retirer au plus fort pour revenir à un niveau donné (jamais plus que ses PV moins un)
  /** @param {number} cible @returns {{ kind: 'affaiblir', id: string, name: string, pv: number, why: string } | null} */
  const affaiblir = (cible) => {
    if (!fort || !fort.hp || !(fort.xp > 0) || !(Number(fort.hp.max) > 0)) return null;
    const trop = xpRestant - cible;
    if (trop <= 0) return null;
    const pv = Math.min(Math.max(0, (Number(fort.hp.current) || 0) - 1), Math.ceil((trop / fort.xp) * Number(fort.hp.max)));
    return pv > 0 ? { kind: 'affaiblir', id: fort.id, name: fort.name, pv, why: 'weaken' } : null;
  };
  if (vivants.length) {
    if (base && effectif) {
      if (maintenant === 'beyond') {
        suggestions.push({ kind: 'retraite', why: aTerre ? 'down' : 'beyond' });
        const a = affaiblir(effectif.high); if (a) suggestions.push(a);
      } else if (maintenant === 'high' && etatGroupe < 0.4) {
        const a = affaiblir(effectif.moderate); if (a) suggestions.push(a);
      } else if (maintenant === 'low' && (round >= 2 || xpRestant < effectif.low / 2) && etatGroupe >= 0.5) {
        const xp = Math.max(0, effectif.moderate - xpRestant);
        const modele = parMonstre.filter((m) => m.xp > 0 && m.xp <= xp).sort((a, b) => b.xp - a.xp)[0] || null;
        if (xp > 0) suggestions.push({ kind: 'renfort', xp, n: modele ? Math.max(1, Math.floor(xp / modele.xp)) : undefined, srd: modele?.srd ?? null, name: modele?.name, why: 'easy' });
      }
    } else if (pjs.length) {
      // version de règles sans méthode d'estimation : seulement ce que disent les PV
      if (etatGroupe < 0.25 || aTerre >= Math.ceil(pjs.length / 2)) suggestions.push({ kind: 'retraite', why: aTerre ? 'down' : 'worn' });
    }
  }
  return {
    methode: base ? 'xp-budget' : null,
    round,
    avant, maintenant, tendance,
    xp: { depart: xpDepart, restant: xpRestant, inconnus },
    budget: { base, effectif },
    groupe: { etat: Math.round(etatGroupe * 100) / 100, aTerre, pjs: etats.map((p) => ({ ...p, etat: Math.round(p.etat * 100) / 100, pv: Math.round(p.pv * 100) / 100, ressources: p.ressources == null ? null : Math.round(p.ressources * 100) / 100 })) },
    monstres: parMonstre.map(({ hp, ...m }) => ({ ...m, frac: Math.round(m.frac * 100) / 100 })),
    vaincus: monstres.length - vivants.length,
    suggestions,
  };
}
