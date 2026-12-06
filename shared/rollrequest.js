/* « Demander un jet » (2.3, lot « Soirée de jeu », M1) : logique pure partagée par le serveur et le client.
   Le MJ demande à des personnages un test de compétence, une sauvegarde ou un test de caractéristique, avec un DD
   montré ou caché, l'avantage ou le désavantage, et un résultat public ou secret. Le joueur lance avec les dés de
   l'appli ou ses vrais dés ; la fiche ajoute ses bonus (mêmes calculs que les boutons de la fiche). */
import { ABILITIES, SKILLS } from './i18n-terms.js';

export const CHECK_TYPES = Object.freeze(['skill', 'save', 'ability']);
export const MODES = Object.freeze(['adv', 'dis']);
export const REQ_LIMITS = Object.freeze({ targets: 20, note: 120, open: 12, dcMin: 1, dcMax: 40, keepH: 12 });

/** Le test demandé existe-t-il ? { type: skill|save|ability, id } */
export function validCheck(c) {
  if (!c || typeof c !== 'object' || !CHECK_TYPES.includes(c.type)) return false;
  return c.type === 'skill' ? SKILLS.some((s) => s.id === c.id) : ABILITIES.some((a) => a.id === c.id);
}
/** Libellé d'un test : { en, fr } (termes de jeu ; le client les compose avec term()). */
export function checkTerm(c) {
  if (c?.type === 'skill') { const s = SKILLS.find((x) => x.id === c.id); return s ? { en: s.en, fr: s.fr } : null; }
  const a = ABILITIES.find((x) => x.id === c?.id);
  if (!a) return null;
  return c.type === 'save' ? { en: `${a.en} Saving Throw`, fr: `Sauvegarde de ${a.fr}`, ab: { en: a.en, fr: a.fr } } : { en: `${a.en} Check`, fr: `Test de ${a.fr}`, ab: { en: a.en, fr: a.fr } };
}
/**
 * Jet d'un personnage pour ce test, d'après ses valeurs dérivées (shared/rules derive()) : bonus (malus d'épuisement
 * compris), nature du jet et ce qu'il faut au moteur pour les effets de la fiche (avantage, désavantage, échec auto).
 * Mêmes calculs que les boutons de la fiche (web/src/views/fiche.js, « f-roll »).
 */
export function checkRoll(d, c) {
  if (!d || !validCheck(c)) return null;
  const malus = Number(d.d20malus) || 0;
  if (c.type === 'skill') {
    const s = d.skills?.[c.id];
    if (!s) return null;
    return { bonus: s.bonus - malus, kind: 'check', ability: s.ab, skill: c.id, proficient: !!s.prof, nature: 'skill' };
  }
  if (c.type === 'save') return { bonus: (d.saves?.[c.id]?.bonus ?? 0) - malus, kind: 'save', ability: c.id, nature: 'save' };
  return { bonus: (d.mods?.[c.id] ?? 0) - malus, kind: 'check', ability: c.id, nature: 'check' };
}
/** Expression de dés d'un bonus : 1d20+5, 1d20-1, 1d20. */
export const d20Expr = (bonus) => `1d20${bonus > 0 ? `+${bonus}` : bonus < 0 ? `-${-bonus}` : ''}`;
/**
 * Réussite d'une réponse : null sans DD ; un échec automatique (état de la fiche) échoue ; sinon total ≥ DD.
 * Aux tests et sauvegardes, un 20 ou un 1 naturel n'a pas d'effet propre (SRD 5.2.1 : seulement aux attaques).
 */
export function successOf(total, dc, { autoFail = false } = {}) {
  if (dc == null || !Number.isFinite(Number(dc))) return null;
  if (autoFail) return false;
  return Number(total) >= Number(dc);
}
/** Résumé des réponses : { asked, answered, success, failure } (success/failure comptés seulement avec un DD). */
export function tally(req) {
  const answers = Array.isArray(req?.answers) ? req.answers : [];
  return {
    asked: Array.isArray(req?.targets) ? req.targets.length : 0,
    answered: answers.length,
    success: answers.filter((a) => a.success === true).length,
    failure: answers.filter((a) => a.success === false).length,
  };
}
