/* Rencontres : calculs purs (sans DOM), testés par test/web/mj.test.js.
   - total d'XP d'une composition (créature × nombre) à partir des fiches SRD (champ xp) ;
   - budget d'XP 2024 par niveau et taille du groupe : lu dans les données de règles SRD SEULEMENT si la table
     « XP Budget per Character » y figure (sinon null : on n'invente pas de valeurs) ;
   - liste des combattants à envoyer au combat partagé (PV, CA, initiative tirée). */
import { monsterInitMod } from '../../../shared/rules/monsters.js';

/** Index des créatures SRD par identifiant. */
export function indexMonsters(list) { return new Map((Array.isArray(list) ? list : []).map((m) => [m.id, m])); }

/** XP d'une ligne de composition (créature SRD ou PNJ maison avec xp saisi). */
export function lineXp(line, byId) {
  const m = line?.srd ? byId?.get(line.srd) : null;
  const xp = Number(m?.xp ?? line?.xp ?? 0) || 0;
  return xp * Math.max(0, Number(line?.count) || 0);
}
export function totalXp(lines, byId) { return (lines || []).reduce((a, l) => a + lineXp(l, byId), 0); }
export function creatureCount(lines) { return (lines || []).reduce((a, l) => a + Math.max(0, Number(l?.count) || 0), 0); }

/**
 * Table de budget (SRD 5.2.1, « Encounter Building ») si elle existe dans les règles locales.
 * Formats acceptés : une entrée { xpBudget: { [niveau]: { low, moderate, high } } }, ou une entrée dont le nom
 * contient « XP Budget » et dont le texte a des lignes « 1 | 50 | 75 | 100 ». Renvoie null si absente.
 */
export function budgetTable(rules) {
  for (const r of Array.isArray(rules) ? rules : []) {
    if (r && r.xpBudget && typeof r.xpBudget === 'object') return r.xpBudget;
    if (!r || !/xp budget/i.test(`${r.n || ''} ${r.id || ''}`)) continue;
    const table = {};
    for (const line of String(r.d || '').split('\n')) {
      const m = /^\|?\s*(\d{1,2})(?:st|nd|rd|th)?\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)/.exec(line.trim());
      if (m) table[Number(m[1])] = { low: Number(m[2].replace(/,/g, '')), moderate: Number(m[3].replace(/,/g, '')), high: Number(m[4].replace(/,/g, '')) };
    }
    if (Object.keys(table).length >= 10) return table;
  }
  return null;
}
/** Budget du groupe (somme par personnage) : { low, moderate, high } ou null. */
export function partyBudget(table, levels) {
  if (!table || !Array.isArray(levels) || !levels.length) return null;
  const out = { low: 0, moderate: 0, high: 0 };
  for (const lv of levels) {
    const row = table[Math.min(20, Math.max(1, Number(lv) || 1))];
    if (!row) return null;
    out.low += row.low; out.moderate += row.moderate; out.high += row.high;
  }
  return out;
}
/**
 * Difficulté indicative : 'low' | 'moderate' | 'high' | 'beyond', ou null sans table. Le SRD 5.2.1 (p. 201) n'a que
 * trois difficultés (Low, Moderate, High) : une rencontre qui tient dans le budget « Low » est de difficulté faible
 * (plus de catégorie « anodine » inventée, audit B7) ; au-delà du budget « High », on le dit simplement.
 */
export function difficulty(xp, budget) {
  if (!budget) return null;
  if (xp > budget.high) return 'beyond';
  if (xp > budget.moderate) return 'high';
  if (xp > budget.low) return 'moderate';
  return 'low';
}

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
/** Valeur de FP lisible (1/8, 1/4, 1/2). */
export function crLabel(cr) {
  const x = Number(cr);
  if (x === 0.125) return '1/8';
  if (x === 0.25) return '1/4';
  if (x === 0.5) return '1/2';
  return String(cr ?? '?');
}
