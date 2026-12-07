/* Création guidée et montée de niveau des fiches des versions de règles de 2014 (2.10, chantier T4 : SRD 5.1, A5E, BFRD) :
   logique pure de l'interface (état des feuilles → choix du moteur classique, étapes, erreurs par étape, arguments de
   l'action advance). Le moteur (shared/rules/classic*.js) décide ; ce fichier ne fait que traduire l'état des écrans.
   Testé dans test/web/perso-classique.test.js. */
import { hpChoiceError, asiFromChoice } from './_perso-logic.js';

export const CLASSIC_ABS = Object.freeze(['str', 'dex', 'con', 'int', 'wis', 'cha']);
export const CLASSIC_STEPS = Object.freeze(['species', 'background', 'class', 'abilities', 'equipment', 'spells', 'finish']);

/** Étapes de la création : l'étape des sorts n'existe que si la classe en lance au niveau 1. */
export const classicSteps = (need) => CLASSIC_STEPS.filter((s) => s !== 'spells' || !!need?.spells);

// code d'erreur ou d'avertissement du moteur (validateClassicCreation) → étape où le corriger
const STEP_OF = {
  'name-missing': 'finish', languages: 'finish', 'languages-left': 'finish',
  'species-missing': 'species', 'species-skills': 'species',
  'background-missing': 'background', 'background-custom': 'background', 'background-skills': 'background', 'background-tools': 'background',
  'class-missing': 'class', 'class-skills': 'class', 'class-tools': 'class', 'subclass-missing': 'class', 'subclass-not-now': 'class', 'skill-duplicate': 'class',
  'equipment-gold': 'equipment', 'equipment-option': 'equipment',
};
/** Étape d'une erreur du moteur (caractéristiques et augmentations par défaut ; sorts pour les codes de sorts). */
export function classicStepOf(e) {
  const code = String(e?.code || '');
  if (STEP_OF[code]) return STEP_OF[code];
  if (/^(cantrips|spellbook|spells|spell-list)/.test(code)) return 'spells';
  return 'abilities';
}

/**
 * Augmentation de caractéristique choisie à l'écran contre la règle du moteur ({ guided: true } : +2 et +1 au choix ;
 * { fixed, choose: { n, amount, exclude } } : celles des traits plus n au choix). sel : { plus2, plus1, picks }.
 */
export function increaseFrom(rule, sel = {}) {
  if (!rule) return {};
  if (rule.guided) {
    const out = {};
    if (sel.plus2) out[sel.plus2] = 2;
    if (sel.plus1 && sel.plus1 !== sel.plus2) out[sel.plus1] = 1;
    return out;
  }
  const out = { ...(rule.fixed || {}) };
  const amount = rule.choose?.amount || 1;
  for (const ab of (sel.picks || []).slice(0, rule.choose?.n || 0)) if (CLASSIC_ABS.includes(ab) && !(rule.choose?.exclude || []).includes(ab)) out[ab] = (out[ab] || 0) + amount;
  return out;
}

/**
 * Choix pour validateClassicCreation / POST …/characters { classic } depuis l'état de la feuille. need : classicNeeds().
 * st : { name, classId, species, background ('__custom' : backgroundName), subclass, method, base, inc: { species, background }, skills: { class,
 *   background, species }, tools: { class, background }, languages, eqLines, eqGold, cantrips, spellbook, spells, alignment, notes }.
 */
export function classicChoicesFromState(st, need = {}) {
  const lines = (need.equipment?.lines || []).map((line, i) => { const k = Number(st.eqLines?.[i] ?? 0); return Number.isInteger(k) && k >= 0 && k < line.options.length ? k : 0; });
  const out = {
    name: String(st.name || '').trim(), classId: st.classId || '', species: st.species || '', background: st.background === '__custom' ? '' : st.background || '',
    abilities: { method: st.method || 'standard', base: { ...(st.base || {}) } },
    increases: { species: increaseFrom(need.asi?.species, st.inc?.species), background: need.asi?.background ? increaseFrom(need.asi.background, st.inc?.background) : {} },
    skills: { class: [...(st.skills?.class || [])], background: [...(st.skills?.background || [])], species: [...(st.skills?.species || [])] },
    tools: { class: [...(st.tools?.class || [])], background: [...(st.tools?.background || [])] },
    languages: [...(st.languages || [])],
    equipment: st.eqGold && need.equipment?.gold ? { gold: true } : { lines },
  };
  // historique hors données (une seule fiche d'historique en SRD 5.1 et en BFRD) : son nom seulement, maîtrises avec le MJ
  if (st.background === '__custom' && String(st.backgroundName || '').trim()) out.backgroundName = String(st.backgroundName).trim().slice(0, 60);
  if (need.subclass && st.subclass) out.subclass = st.subclass;
  if (need.spells) {
    out.cantrips = [...(st.cantrips || [])];
    out.spells = [...(st.spells || [])];
    if (need.spells.spellbook) out.spellbook = [...(st.spellbook || [])];
  }
  if (st.alignment) out.alignment = st.alignment;
  if (String(st.notes || '').trim()) out.notes = String(st.notes).trim();
  return out;
}

/** Compétences déjà données par l'historique et l'espèce (grisées dans le choix de la classe). */
export function grantedClassicSkills(need = {}, st = {}) {
  return new Set([...(need.skills?.background?.fixed || []), ...(st.skills?.background || []), ...(need.skills?.species?.fixed || []), ...(st.skills?.species || [])]);
}

/** Sorts d'une liste de la version : niveau 0 (sorts mineurs) ou de 1 à maxLevel ; list '*' : toutes les listes. */
export function classicSpellPool(spells, list, { cantrips = false, maxLevel = 1 } = {}) {
  return (spells || []).filter((r) => (list === '*' || !list || (Array.isArray(r.cls) && r.cls.includes(list)))
    && (cantrips ? Number(r.lvl) === 0 : Number(r.lvl) >= 1 && Number(r.lvl) <= maxLevel));
}

/**
 * Arguments de l'action « advance » d'une fiche classique. st : { classId, method ('fixed' | 'roll'), roll, subclass,
 * feat ('asi' | id de don de la version | 'later' | ''), asiMode, asiA, asiB, cantrips, spells, spellbook, replaceFrom,
 * replaceTo, note } ; spells : fiches de la version (les sorts ajoutés partent avec leur fiche). { args } ou { error }.
 */
export function classicAdvanceArgs(st, { die = 8, spells = [] } = {}) {
  const method = st.method === 'roll' ? 'roll' : 'fixed';
  const err = hpChoiceError(method, st.roll, die);
  if (err) return { error: err };
  const a = { classId: st.classId };
  if (method === 'roll') { a.hp = 'roll'; a.roll = Number(st.roll); } else a.hp = 'fixed';
  if (st.subclass) a.subclass = st.subclass;
  if (st.feat === 'asi') { const asi = asiFromChoice(st.asiMode, st.asiA, st.asiB); if (asi) { a.feat = 'ability-score-improvement'; a.asi = asi; } }
  else if (st.feat && st.feat !== 'later' && !String(st.feat).startsWith('__')) a.feat = st.feat;
  const lib = new Map((spells || []).map((r) => [r.id, r]));
  const rec = (id, extra = {}) => { const r = lib.get(id); return { ...(r ? { id, spell: r } : { id, name: id }), classId: st.classId, ...extra }; };
  const add = [...(st.cantrips || []).map((id) => rec(id)), ...(st.spells || []).map((id) => rec(id)), ...(st.spellbook || []).map((id) => rec(id, { book: true, prepared: false }))];
  const remove = st.replaceFrom && st.replaceTo ? [st.replaceFrom] : [];
  if (remove.length) add.push(rec(st.replaceTo));
  if (add.length || remove.length) a.spells = { add, remove };
  if (String(st.note || '').trim()) a.note = String(st.note).trim().slice(0, 300);
  return { args: a };
}

/** Erreurs d'étape de la montée de niveau classique (avant le récapitulatif) : [{ key, vars }]. */
export function classicLevelErrors(st, opts, step) {
  const out = [];
  if (!opts) return out;
  const ch = (kind) => opts.choices.find((x) => x.kind === kind);
  if (step === 'choices') {
    if (ch('subclass') && !st.subclass) out.push({ key: 'cl.err.subclass', vars: {} });
    if (ch('feat')) {
      if (!st.feat) out.push({ key: 'cl.err.feat', vars: {} });
      else if (st.feat === 'asi' && !asiFromChoice(st.asiMode, st.asiA, st.asiB)) out.push({ key: 'cl.err.asi', vars: {} });
      else if (st.feat === '__pick') out.push({ key: 'cl.err.featPick', vars: {} });
    }
  }
  if (step === 'spells') {
    for (const [kind, key] of [['cantrips', 'cantrips'], ['spells', 'spells'], ['spellbook', 'spellbook']]) {
      const c = ch(kind);
      if (c && (st[key] || []).length > c.n) out.push({ key: 'cl.err.tooMany', vars: { n: c.n } });
    }
    if (st.replaceFrom && !st.replaceTo) out.push({ key: 'cl.err.replace', vars: {} });
  }
  return out;
}

/** Fichier des sorts d'une version (même chemin que les autres données : /data/rulesets/<id>/srd-sorts.json). */
export const versionFile = (dataUrl, ruleset, file) => String(dataUrl(ruleset, file)).replace(/^\/data\//, '');
