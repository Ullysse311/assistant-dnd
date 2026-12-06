/* « Demander un jet » (2.3, lot « Soirée de jeu », M1) : logique pure de l'interface (testée sans navigateur).
   Le calcul du jet lui-même (bonus de la fiche, réussite) est dans shared/rollrequest.js, partagé avec le serveur. */
import { SKILLS, ABILITIES } from '../../../shared/i18n-terms.js';
import { validCheck } from '../../../shared/rollrequest.js';

/** Jets proposés d'un geste au MJ (les plus courants à la table). */
export const QUICK_CHECKS = Object.freeze([
  { type: 'skill', id: 'perception' }, { type: 'skill', id: 'stealth' }, { type: 'skill', id: 'insight' },
  { type: 'skill', id: 'investigation' }, { type: 'save', id: 'dex' }, { type: 'save', id: 'con' }, { type: 'save', id: 'wis' },
]);

/** Valeur d'option d'un jet (« skill:perception ») et retour. */
export const checkValue = (c) => (c ? `${c.type}:${c.id}` : '');
export function parseCheckValue(v) {
  const [type, id] = String(v || '').split(':');
  const c = { type, id };
  return validCheck(c) ? c : null;
}

/** Options du choix du jet, par groupe : compétences (ordre alphabétique de la langue), sauvegardes, caractéristiques. */
export function checkOptions(lang = 'fr') {
  const name = (x) => (lang === 'en' ? x.en : x.fr);
  const skills = [...SKILLS].sort((a, b) => name(a).localeCompare(name(b), lang)).map((s) => ({ value: `skill:${s.id}`, en: s.en, fr: s.fr }));
  const saves = ABILITIES.map((a) => ({ value: `save:${a.id}`, en: `${a.en} Saving Throw`, fr: `Sauvegarde de ${a.fr}` }));
  const checks = ABILITIES.map((a) => ({ value: `ability:${a.id}`, en: `${a.en} Check`, fr: `Test de ${a.fr}` }));
  return { skills, saves, checks };
}

/** Mes personnages visés par une demande et qui n'ont pas encore répondu. */
export function pendingFor(req, myIds) {
  if (!req || !req.open) return [];
  const mine = new Set(myIds || []);
  const answered = new Set((req.answers || []).map((a) => a.characterId));
  return (req.targets || []).filter((t) => mine.has(t.characterId) && !answered.has(t.characterId));
}

/**
 * « Qui remarque ? » : Perception passive des personnages contre un DD, avec ce que le MJ voit de leur fiche.
 * Fiche masquée ou suivi léger : pas de valeur inventée (QA B-18), le MJ peut demander un jet à la place.
 * passiveOf(c) → nombre ou null. Renvoie [{ id, name, passive, ok }] (ok : null si inconnu), ceux qui remarquent d'abord.
 */
export function noticeList(chars, dc, passiveOf) {
  const n = dc === '' || dc == null ? NaN : Number(dc);
  const rows = (chars || []).map((c) => {
    const p = passiveOf(c);
    const passive = Number.isFinite(p) ? p : null;
    return { id: c.id, name: c.name, passive, ok: passive == null || !Number.isFinite(n) ? null : passive >= n };
  });
  const rank = (r) => (r.ok === true ? 0 : r.ok === false ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || (b.passive ?? -99) - (a.passive ?? -99) || String(a.name).localeCompare(String(b.name)));
}
