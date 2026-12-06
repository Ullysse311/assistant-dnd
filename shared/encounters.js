/* Rencontres : calculs purs (sans DOM) partagés par l'appli (rencontres, lancement du combat) et le connecteur Claude
   (server/mcp/v3.js). Testés par test/web/mj.test.js et test/web/soiree.test.js.
   - total d'XP d'une composition (créature × nombre) à partir des fiches (champ xp) ;
   - budget d'XP 2024 par niveau et taille du groupe : lu dans les données de règles SEULEMENT si la table
     « XP Budget per Character » y figure (sinon null : on n'invente pas de valeurs) ;
   - combattants d'une rencontre préparée pour le combat partagé (PV, CA, initiative par groupe). */
import { monsterInitMod } from './rules/monsters.js';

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

/** Valeur de FP lisible (1/8, 1/4, 1/2). */
export function crLabel(cr) {
  const x = Number(cr);
  if (x === 0.125) return '1/8';
  if (x === 0.25) return '1/4';
  if (x === 0.5) return '1/2';
  return String(cr ?? '?');
}

/** Nom d'un monstre SRD dans la langue de la table (paramètre lang de la campagne). */
export const monsterName = (rec, lang = 'en') => (lang === 'fr' ? rec?.fr || rec?.n : rec?.n || rec?.fr) || '';

/**
 * Combattants d'une rencontre préparée (entrée « encounter » : data.monsters = [{ srd, name, count, hp, ac, init, hidden }]).
 * o : { srd: Map|obj id → fiche monstre, lang, rng(n) → 1..n }. Une initiative par groupe (règle 2024 : les monstres
 * identiques agissent ensemble) ; les PV et la CA viennent de la fiche si la rencontre ne les donne pas.
 */
export function encounterCombatants(monsters = [], { srd = {}, lang = 'en', rng = (n) => 1 + Math.floor(Math.random() * n) } = {}) {
  const get = (id) => (srd instanceof Map ? srd.get(id) : srd[id]) || null;
  const out = [];
  for (const m of Array.isArray(monsters) ? monsters : []) {
    const srdId = typeof m?.srd === 'object' ? m.srd?.id : m?.srd;
    const rec = srdId ? get(srdId) : null;
    const name = String(m?.name || monsterName(rec, lang) || '').trim().slice(0, 70);
    if (!name) continue;
    const count = Math.max(1, Math.min(20, Math.trunc(Number(m.count) || 1)));
    const hp = Number.isFinite(Number(m.hp)) && m.hp !== '' && m.hp != null ? Math.trunc(Number(m.hp)) : rec?.hp != null ? Number(rec.hp) : null;
    const ac = Number.isFinite(Number(m.ac)) && m.ac !== '' && m.ac != null ? Math.trunc(Number(m.ac)) : rec?.ac != null ? Number(rec.ac) : null;
    const init = Number.isFinite(Number(m.init)) && m.init !== '' && m.init != null ? Math.trunc(Number(m.init)) : rng(20) + monsterInitMod(rec);
    for (let i = 1; i <= count; i++) {
      const c = { kind: 'npc', name: count > 1 ? `${name} ${i}` : name, init: Math.max(-20, Math.min(60, init)), hidden: !!m.hidden };
      if (hp != null) c.hp = { current: Math.max(0, hp), max: Math.max(0, hp) };
      if (ac != null) c.ac = Math.max(0, Math.min(40, ac));
      if (srdId) c.srd = { kind: 'monstre', id: String(srdId) };
      out.push(c);
    }
  }
  return out.slice(0, 60);
}
