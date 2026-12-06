/* Rencontres : calculs purs (sans DOM), testés par test/web/mj.test.js.
   - total d'XP d'une composition (créature × nombre) à partir des fiches SRD (champ xp) ;
   - budget d'XP 2024 par niveau et taille du groupe : lu dans les données de règles SRD SEULEMENT si la table
     « XP Budget per Character » y figure (sinon null : on n'invente pas de valeurs) ;
   - liste des combattants à envoyer au combat partagé (PV, CA, initiative tirée). */
import { monsterInitMod } from '../../../shared/rules/monsters.js';

export { indexMonsters, lineXp, totalXp, creatureCount, budgetTable, partyBudget, difficulty, crLabel } from '../../../shared/encounters.js';

const mod = (s) => Math.floor(((Number(s) || 10) - 10) / 2);
/**
 * Combattants pour POST …/combats : une entrée par créature (numérotées si plusieurs), initiative tirée
 * (d20 + modificateur d'initiative du SRD, sinon DEX) avec roll(20), PV et CA de la fiche SRD ou saisis.
 */
export function combatants(lines, byId, roll, { hidden = false } = {}) {
  const out = [];
  for (const l of lines || []) {
    const m = l.srd ? byId?.get(l.srd) : null;
    const n = Math.min(30, Math.max(0, Number(l.count) || 0));
    const base = String(l.name || m?.n || '?').slice(0, 60);
    for (let i = 1; i <= n; i++) {
      const hp = Number(l.hp ?? m?.hp) || 1;
      // initiative du bloc du SRD 5.2.1 (p. 254, audit A2), sinon Dextérité saisie
      const c = { kind: 'npc', name: n > 1 ? `${base} ${i}` : base, init: roll(20) + (m ? monsterInitMod(m) : mod(l.dex)), hp: { current: hp, max: hp }, hidden: !!(l.hidden ?? hidden) };
      const ac = Number(l.ac ?? m?.ac);
      if (ac) c.ac = ac;
      if (m) c.srd = { kind: 'monstre', id: m.id };
      out.push(c);
    }
  }
  return out;
}
