/* Sorts (SRD 5.2.1) : listes de classe, sorts mineurs et sorts préparés selon les tables de classe, lancement
   (emplacement de niveau ≥ au sort, magie de pacte, rituel sans emplacement, lancement gratuit d'une aptitude),
   concentration, DD et attaque de sort, moment où la liste peut changer.
   Règle d'or : les EFFETS des sorts restent du texte ; le moteur ne compte que les emplacements, la concentration
   et les listes. Module pur (sans DOM ni Node) ; les données des sorts (web/data/srd-sorts.json) sont passées en
   argument quand une fonction en a besoin.

   Modèle (champ additif, rétrocompatible) : sheet.spells = [entrée], où une entrée vaut
     { id, name (FR), nameEn, level (0 = sort mineur), school?, conc, ritual, ct?, range?, cmp?, dur?,
       classId?   : classe à laquelle le sort est rattaché (DD, liste, décompte) ; absent = sort libre (liste 1.x),
       prepared?  : préparé (sorts de niveau 1+ d'une classe) ;
       always?    : toujours préparé (aptitude, sous-classe) : ne compte pas dans le maximum ;
       book?      : dans le grimoire (magicien) ;
       source?    : 'class' | 'subclass' | 'species' | 'feat' | 'item' | 'other' ;
       ability?   : caractéristique d'incantation propre (sorts d'espèce ou de don) ;
       free?      : identifiant de la ressource qui permet un lancement sans emplacement (sheet.resources) ;
       feature?   : aptitude qui a donné ce sort hors des règles ordinaires (FEATURE_SPELLS : Découvertes magiques,
                    Arcanum mystique, Maîtrise des sorts, Sorts de prédilection, Évocateur érudit) ;
       note? }
   Une ancienne liste libre (chaînes ou { name, level }) reste lisible : normSpells() la convertit. */
import { fail, norm, clamp, mod as abilityMod } from './util.js';
import { getClass, casterType, spellAbility, profBonus, FULL_CASTER_SLOTS, PACT_SLOTS } from './classes.js';
import { maisonSubclass } from './maison.js'; // 4.0 (atelier-import) : sorts toujours préparés d'une sous-classe maison
import { incapacitated, hasEffect } from './effects.js';

// ------------------------------------------------------------ tables de classe (SRD 5.2.1, tables « … Features »)
const T = (s) => Object.freeze(s.split(' ').map(Number)); // niveaux 1 à 20
/**
 * Incantation par classe : liste SRD, sorts mineurs et sorts préparés par niveau de classe (index 0 = niveau 1),
 * changement des sorts préparés (table « Spell Preparation by Class » : quand, combien), remplacement d'un sort mineur,
 * rituels, grimoire, et choix « recommandés » cités par le SRD (aide pour débuter, jamais une règle).
 */
export const SPELLCASTING = Object.freeze({
  bard: { list: 'Bard', cantrips: T('2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4'), prepared: T('4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22'),
    change: { when: 'level', count: 'one' }, cantripSwap: 'level',
    recommended: { cantrips: ['dancing-lights', 'vicious-mockery'], spells: ['charm-person', 'color-spray', 'dissonant-whispers', 'healing-word'] } },
  cleric: { list: 'Cleric', cantrips: T('3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 5 5 5 5 5'), prepared: T('4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22'),
    change: { when: 'long', count: 'any' }, cantripSwap: 'level',
    recommended: { cantrips: ['guidance', 'sacred-flame', 'thaumaturgy'], spells: ['bless', 'cure-wounds', 'guiding-bolt', 'shield-of-faith'] } },
  druid: { list: 'Druid', cantrips: T('2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4'), prepared: T('4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22'),
    change: { when: 'long', count: 'any' }, cantripSwap: 'level',
    recommended: { cantrips: ['druidcraft', 'produce-flame'], spells: ['animal-friendship', 'cure-wounds', 'faerie-fire', 'thunderwave'] } },
  paladin: { list: 'Paladin', cantrips: null, prepared: T('2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15'),
    change: { when: 'long', count: 'one' }, cantripSwap: null,
    recommended: { cantrips: [], spells: ['heroism', 'searing-smite'] } },
  ranger: { list: 'Ranger', cantrips: null, prepared: T('2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15'),
    change: { when: 'long', count: 'one' }, cantripSwap: null,
    recommended: { cantrips: [], spells: ['cure-wounds', 'ensnaring-strike'] } },
  sorcerer: { list: 'Sorcerer', cantrips: T('4 4 4 5 5 5 5 5 5 6 6 6 6 6 6 6 6 6 6 6'), prepared: T('2 4 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22'),
    change: { when: 'level', count: 'one' }, cantripSwap: 'level',
    recommended: { cantrips: ['light', 'prestidigitation', 'shocking-grasp', 'sorcerous-burst'], spells: ['burning-hands', 'detect-magic'] } },
  warlock: { list: 'Warlock', cantrips: T('2 2 2 3 3 3 3 3 3 4 4 4 4 4 4 4 4 4 4 4'), prepared: T('2 3 4 5 6 7 8 9 10 10 11 11 12 12 13 13 14 14 15 15'),
    change: { when: 'level', count: 'one' }, cantripSwap: 'level',
    recommended: { cantrips: ['eldritch-blast', 'prestidigitation'], spells: ['charm-person', 'hex'] } },
  wizard: { list: 'Wizard', cantrips: T('3 3 3 4 4 4 4 4 4 5 5 5 5 5 5 5 5 5 5 5'), prepared: T('4 5 6 7 9 10 11 12 14 15 16 16 17 18 19 21 22 23 24 25'),
    change: { when: 'long', count: 'any' }, cantripSwap: 'long', ritual: 'book', spellbook: { start: 6, perLevel: 2 },
    recommended: { cantrips: ['light', 'mage-hand', 'ray-of-frost'], spells: ['detect-magic', 'feather-fall', 'mage-armor', 'magic-missile', 'sleep', 'thunderwave'] } },
});
/** Classes qui ont l'aptitude Spellcasting ou Pact Magic dans le SRD. */
export const CASTER_CLASSES = Object.freeze(Object.keys(SPELLCASTING));

/**
 * Sorts toujours préparés (ne comptent pas dans le maximum), par classe, sous-classe ou option choisie :
 * [niveau de classe, [identifiants de sorts], ressource de lancement gratuit ?].
 * Cercle de la Terre : le type de terrain est choisi à chaque repos long (sheet.build.options.land).
 */
export const ALWAYS_PREPARED = Object.freeze({
  druid: [[1, ['speak-with-animals']]],
  paladin: [[2, ['divine-smite'], 'paladins-smite'], [5, ['find-steed'], 'faithful-steed']],
  ranger: [[1, ['hunters-mark'], 'favored-enemy']],
  warlock: [[9, ['contact-other-plane'], 'contact-patron']],
  'cleric:life-domain': [[3, ['aid', 'bless', 'cure-wounds', 'lesser-restoration']], [5, ['mass-healing-word', 'revivify']], [7, ['aura-of-life', 'death-ward']], [9, ['greater-restoration', 'mass-cure-wounds']]],
  'paladin:oath-of-devotion': [[3, ['protection-from-evil-and-good', 'shield-of-faith']], [5, ['aid', 'zone-of-truth']], [9, ['beacon-of-hope', 'dispel-magic']], [13, ['freedom-of-movement', 'guardian-of-faith']], [17, ['commune', 'flame-strike']]],
  'sorcerer:draconic-sorcery': [[3, ['alter-self', 'chromatic-orb', 'command', 'dragons-breath']], [5, ['fear', 'fly']], [7, ['arcane-eye', 'charm-monster']], [9, ['legend-lore', 'summon-dragon']]],
  'warlock:fiend-patron': [[3, ['burning-hands', 'command', 'scorching-ray', 'suggestion']], [5, ['fireball', 'stinking-cloud']], [7, ['fire-shield', 'wall-of-fire']], [9, ['geas', 'insect-plague']]],
  'druid:circle-of-the-land:arid': [[3, ['blur', 'burning-hands', 'fire-bolt']], [5, ['fireball']], [7, ['blight']], [9, ['wall-of-stone']]],
  'druid:circle-of-the-land:polar': [[3, ['fog-cloud', 'hold-person', 'ray-of-frost']], [5, ['sleet-storm']], [7, ['ice-storm']], [9, ['cone-of-cold']]],
  'druid:circle-of-the-land:temperate': [[3, ['misty-step', 'shocking-grasp', 'sleep']], [5, ['lightning-bolt']], [7, ['freedom-of-movement']], [9, ['tree-stride']]],
  'druid:circle-of-the-land:tropical': [[3, ['acid-splash', 'ray-of-sickness', 'web']], [5, ['stinking-cloud']], [7, ['polymorph']], [9, ['insect-plague']]],
});
/** Types de terrain du Cercle de la Terre (choisis à chaque repos long). */
export const LAND_TYPES = Object.freeze([
  { id: 'arid', en: 'Arid Land', fr: 'Terre aride' }, { id: 'polar', en: 'Polar Land', fr: 'Terre polaire' },
  { id: 'temperate', en: 'Temperate Land', fr: 'Terre tempérée' }, { id: 'tropical', en: 'Tropical Land', fr: 'Terre tropicale' },
]);
/** Sorts lançables sans emplacement grâce à une ressource de la fiche (aptitudes du SRD). */
export const FREE_CASTS = Object.freeze({
  'divine-smite': ['paladins-smite'], 'find-steed': ['faithful-steed'], 'hunters-mark': ['favored-enemy'], 'contact-other-plane': ['contact-patron'],
});
/** Options de classe qui donnent des sorts mineurs en plus (SRD) : clé de sheet.build.options → { classe, nombre, liste }. */
export const BONUS_CANTRIPS = Object.freeze({
  'divine-order:thaumaturge': { classId: 'cleric', n: 1, list: 'Cleric' },
  'primal-order:magician': { classId: 'druid', n: 1, list: 'Druid' },
  'fighting-style:blessed-warrior': { classId: 'paladin', n: 2, list: 'Cleric' },
  'fighting-style:druidic-warrior': { classId: 'ranger', n: 2, list: 'Druid' },
});
const MAGICAL_SECRETS_LISTS = ['Bard', 'Cleric', 'Druid', 'Wizard'];
/**
 * Sorts choisis grâce à une aptitude, hors des règles ordinaires de la classe (SRD 5.2.1) : spellAdd avec `feature`.
 * { classId, subclass?, from (niveau de classe), lists, n? (nombre de sorts), levels? (niveaux de sort permis),
 *   arcanum? ({ niveau de sort: niveau d'occultiste }), school?, ct? (temps d'incantation), inBook? (sort déjà dans le grimoire),
 *   always? (toujours préparé), book? (écrit dans le grimoire), free? (ressource de lancement gratuit), atWill?, page, en, fr }.
 */
export const FEATURE_SPELLS = Object.freeze({
  // Collège du Savoir 6 (p. 35) : deux sorts des listes de clerc, druide ou magicien, sort mineur ou niveau d'emplacement de barde
  'magical-discoveries': { classId: 'bard', subclass: 'college-of-lore', from: 6, n: 2, lists: ['Cleric', 'Druid', 'Wizard'], always: true, page: 35, en: 'Magical Discoveries', fr: 'Découvertes magiques' },
  // Évocateur 3 (p. 82) : deux sorts d'évocation de niveau 2 au plus, puis un à chaque nouveau niveau d'emplacement, gratuits dans le grimoire
  'evocation-savant': { classId: 'wizard', subclass: 'evoker', from: 3, lists: ['Wizard'], school: 'Evocation', book: true, page: 82, en: 'Evocation Savant', fr: 'Évocateur érudit' },
  // Occultiste 11, 13, 15, 17 (p. 72) : un sort d'occultiste de niveau 6, 7, 8, 9, lancé une fois sans emplacement par repos long
  'mystic-arcanum': { classId: 'warlock', from: 11, lists: ['Warlock'], arcanum: Object.freeze({ 6: 11, 7: 13, 8: 15, 9: 17 }), page: 72, en: 'Mystic Arcanum', fr: 'Arcanum mystique' },
  // Magicien 18 (p. 79) : un sort de niveau 1 et un de niveau 2 du grimoire, temps d'incantation d'une action, à volonté au plus bas niveau
  'spell-mastery': { classId: 'wizard', from: 18, lists: ['Wizard'], levels: [1, 2], inBook: true, ct: 'Action', always: true, atWill: true, page: 79, en: 'Spell Mastery', fr: 'Maîtrise des sorts' },
  // Magicien 20 (p. 79) : deux sorts de niveau 3 du grimoire, toujours préparés, chacun une fois au niveau 3 sans emplacement (repos court ou long)
  'signature-spells': { classId: 'wizard', from: 20, lists: ['Wizard'], levels: [3], n: 2, inBook: true, always: true, free: 'signature-spells', page: 79, en: 'Signature Spells', fr: 'Sorts de prédilection' },
});

// ------------------------------------------------------------ petits outils
const M = (t, m, code, params) => ({ t, m, ...(code ? { code } : {}), ...(params ? { params } : {}) });
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const tr = (lang) => (lang === 'en' ? (fr, en) => en : (fr) => fr);
const bi = (en, fr) => (en && fr && norm(en) !== norm(fr) ? `${en} (${fr})` : fr || en || '');
const entryOf = (sheet, id) => (sheet?.classes || []).find((e) => e && e.id === id) || null;
const options = (sheet) => (sheet?.build && typeof sheet.build.options === 'object' && sheet.build.options) || {};
/** Libellé d'un sort : « Fireball (Boule de feu) » en français, nom anglais en anglais. */
export const spellLabel = (sp, lang = 'fr') => (lang === 'en' ? sp.nameEn || sp.name : bi(sp.nameEn, sp.name));

// ------------------------------------------------------------ entrées de la fiche
/**
 * Entrée de fiche depuis une fiche SRD (srd-sorts.json : { id, n, fr, lvl, sch, schfr, ct, rng, cmp, dur, conc, rit, cls })
 * ou depuis une entrée déjà formée. extra : { classId, prepared, always, book, source, ability, free, note }.
 */
export function spellEntry(rec, extra = {}) {
  if (!rec) return null;
  if (typeof rec === 'string') rec = { name: rec };
  const name = str(rec.fr ?? rec.name ?? rec.nom ?? rec.n);
  const nameEn = str(rec.nameEn ?? rec.en ?? (rec.fr !== undefined ? rec.n : ''));
  const id = str(rec.id) || slug(nameEn || name);
  if (!id || !(name || nameEn)) return null;
  const lvl = rec.level ?? rec.lvl;
  const o = { id, name: name || nameEn, nameEn: nameEn || name, level: clamp(Number.isFinite(Number(lvl)) && lvl !== '' && lvl !== null ? Math.trunc(Number(lvl)) : 1, 0, 9),
    conc: !!(rec.conc ?? rec.concentration), ritual: !!(rec.ritual ?? rec.rit) };
  for (const [k, src] of [['school', rec.school ?? rec.sch], ['schoolFr', rec.schoolFr ?? rec.schfr], ['ct', rec.ct], ['range', rec.range ?? rec.rng], ['cmp', rec.cmp], ['dur', rec.dur]]) if (str(src)) o[k] = str(src);
  if (Array.isArray(rec.cls) && rec.cls.length) o.lists = rec.cls.map(String);
  else if (Array.isArray(rec.lists) && rec.lists.length) o.lists = rec.lists.map(String);
  const x = { ...rec, ...extra };
  const cls = getClass(x.classId)?.id;
  if (cls) o.classId = cls;
  if (o.level > 0 && x.prepared) o.prepared = true;
  if (x.always) o.always = true;
  if (x.book) o.book = true;
  if (['class', 'subclass', 'species', 'feat', 'item', 'other'].includes(x.source)) o.source = x.source;
  if (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(x.ability)) o.ability = x.ability;
  if (str(x.free)) o.free = str(x.free);
  if (FEATURE_SPELLS[str(x.feature)]) o.feature = str(x.feature);
  if (str(x.note)) o.note = str(x.note);
  if (x.auto) o.auto = true; // ajouté par spellSync (toujours préparé) : retiré par spellSync s'il ne l'est plus
  return o;
}
/** Liste de sorts de la fiche, normalisée (tolère l'ancienne liste libre et la forme { known, prepared }). */
export function normSpells(list) {
  let raw = list;
  if (raw && !Array.isArray(raw) && typeof raw === 'object') raw = [...(raw.known || []), ...(raw.prepared || []).map((x) => (typeof x === 'string' ? { name: x, prepared: true } : { ...x, prepared: true }))];
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const e = spellEntry(x, x && typeof x === 'object' ? x : {});
    if (!e) continue;
    // un même sort peut être rattaché à deux classes (multiclassage) : on dédoublonne par (id, classe)
    if (out.some((y) => y.id === e.id && (y.classId || '') === (e.classId || ''))) continue;
    out.push(e);
  }
  return out;
}
/** Sort de la fiche par id, nom FR/EN (exact puis partiel) ; classId départage un sort présent pour deux classes. */
export function findSpell(sheet, q, classId) {
  return findIn(normSpells(sheet?.spells), q, classId);
}
/** Même recherche dans une liste déjà normalisée (renvoie l'objet de la liste lui-même). */
function findIn(list, q, classId) {
  const pool = classId ? list.filter((e) => (e.classId || '') === classId) : list;
  const n = norm(q).replace(/-/g, ' ');
  if (!n) return null;
  const exact = pool.filter((e) => [e.id.replace(/-/g, ' '), norm(e.name), norm(e.nameEn)].includes(n));
  if (exact.length) return exact.find((e) => e.prepared || e.always || e.level === 0) || exact[0];
  const part = pool.filter((e) => norm(e.name).includes(n) || norm(e.nameEn).includes(n));
  return part.length === 1 ? part[0] : null;
}

/** Libellé de la concentration en cours (« Bless (Bénédiction) » en français si le sort est sur la fiche), ou ''. */
export function concentrationLabel(sheet, lang = 'fr') {
  const c = sheet?.concentration;
  if (!c || !c.spell) return '';
  const e = findSpell(sheet, c.spell);
  return e ? spellLabel(e, lang) : String(c.spell);
}

// ------------------------------------------------------------ tables et listes
/** Données d'incantation d'une classe du SRD, ou null. */
export const spellcastingOf = (classId) => { const c = getClass(classId); return c?.classic ? classicSc(c) : SPELLCASTING[c?.id] || null; };
// 2.10 (T4) : incantation d'une classe classique (2014) lue dans sa table : sorts mineurs et sorts connus par colonne, sorts
// préparés par formule (mod. + niveau ou moitié du niveau), liste `list` ('*' : aucune liste dans les données, choix libre)
const CLASSIC_SC = new WeakMap();
function classicSc(c) {
  if (!c.caster) return null;
  if (CLASSIC_SC.has(c)) return CLASSIC_SC.get(c);
  const col = (t) => (t ? Array.from({ length: 20 }, (_, i) => Number(stepOf(t, i + 1)) || 0) : null);
  const cantrips = col(c.cantrips && Object.keys(c.cantrips).length ? c.cantrips : null);
  const sc = { list: c.list || '*', cantrips, prepared: col(c.known), formula: c.known ? null : c.prepared || null, classic: true,
    change: c.known ? { when: 'level', count: 'one' } : { when: 'long', count: 'any' }, cantripSwap: null,
    ...(c.spellbook ? { ritual: 'book', spellbook: { ...c.spellbook } } : {}), recommended: { cantrips: [], spells: [] } };
  CLASSIC_SC.set(c, sc);
  return sc;
}
const stepOf = (table, lvl) => { let v = 0, best = -1; for (const k in table) { const n = Number(k); if (n <= lvl && n > best) { best = n; v = table[k]; } } return v; };
/** Sorts mineurs connus d'une classe à un niveau (table de classe + options : Thaumaturge, Magicien, Guerrier béni…). */
export function cantripsMax(classId, level, opts = {}) {
  const sc = spellcastingOf(classId);
  const l = clamp(Math.trunc(Number(level) || 0), 0, 20);
  let n = sc?.cantrips && l ? sc.cantrips[l - 1] : 0;
  const id = getClass(classId)?.id;
  for (const [k, v] of Object.entries(opts || {})) {
    const b = BONUS_CANTRIPS[`${k}:${v}`];
    if (b && b.classId === id && l >= 1) n += b.n;
  }
  return n;
}
/** Nombre de sorts préparés (niveau 1+) d'une classe à un niveau (table de classe). */
export function preparedMax(classId, level, abilities = null) {
  const sc = spellcastingOf(classId);
  const l = clamp(Math.trunc(Number(level) || 0), 0, 20);
  if (sc?.formula) return l ? Math.max(1, abilityMod(Number(abilities?.[sc.formula.ability]) || 10) + (sc.formula.half ? Math.floor(l / 2) : l)) : 0; // 2014 : minimum 1
  return sc && l && sc.prepared ? sc.prepared[l - 1] : 0;
}
/**
 * Niveau de sort le plus haut qu'une classe peut préparer, « comme une classe seule » (règle du multiclassage) :
 * lanceur complet, demi-lanceur 2024, tiers de lanceur (sous-classe hors SRD) ou magie de pacte.
 */
export function maxSpellLevel(classId, level, subclass, caster) {
  const l = clamp(Math.trunc(Number(level) || 0), 0, 20);
  const t = casterType({ id: classId, subclass, caster });
  if (t === 'full') return FULL_CASTER_SLOTS[l].length;
  if (t === 'half') return FULL_CASTER_SLOTS[Math.ceil(l / 2)].length;
  if (t === 'third') return l >= 3 ? FULL_CASTER_SLOTS[Math.ceil(l / 3)].length : 0;
  if (t === 'pact') return PACT_SLOTS[l][1];
  if (t === 'table') { const c = getClass(classId); return Math.max(c?.slots?.[l]?.length || 0, c?.pact?.[l]?.[1] || 0); }
  return 0;
}
/** Listes de sorts SRD utilisables pour préparer les sorts d'une classe (Secrets magiques du barde dès le niveau 10). */
export function spellListsFor(classId, level) {
  const sc = spellcastingOf(classId);
  if (!sc) return [];
  if (sc.classic) return [sc.list];
  return getClass(classId).id === 'bard' && Number(level) >= 10 ? MAGICAL_SECRETS_LISTS : [sc.list];
}
/**
 * Sorts SRD d'une classe (srd-sorts.json filtré) : opts { level (de classe : limite au niveau préparable), maxLevel,
 * cantrips: bool (seulement les sorts mineurs), lists (listes à la place de celle de la classe) }. Triés par niveau puis nom.
 */
export function classSpellList(classId, spells, opts = {}) {
  const lists = opts.lists || spellListsFor(classId, opts.level ?? 1);
  if (!lists.length) return [];
  const max = opts.maxLevel ?? (opts.level !== undefined ? maxSpellLevel(classId, opts.level) : 9);
  return (spells || []).filter((r) => r && (lists.includes('*') || (Array.isArray(r.cls) && r.cls.some((c) => lists.includes(c)))))
    .filter((r) => (opts.cantrips === true ? r.lvl === 0 : opts.cantrips === false ? r.lvl > 0 && r.lvl <= max : r.lvl <= max))
    .sort((a, b) => a.lvl - b.lvl || String(a.n).localeCompare(String(b.n)));
}
/** Vrai si une fiche SRD de sort figure sur la liste d'une classe (en tenant compte des Secrets magiques). */
export function onClassList(rec, classId, level = 1) {
  const lists = spellListsFor(classId, level);
  const cls = rec?.cls || rec?.lists;
  if (lists.includes('*')) return true;
  return Array.isArray(cls) && cls.some((c) => lists.includes(c));
}

/**
 * Sorts toujours préparés d'une fiche : aptitudes de classe, sous-classe (et terrain du Cercle de la Terre),
 * plus les entrées marquées `always`. Renvoie [{ id, classId, from, source, free? }].
 */
export function alwaysPrepared(sheet) {
  const out = [];
  const opt = options(sheet);
  const push = (key, e, source) => {
    for (const [from, ids, free] of ALWAYS_PREPARED[key] || []) {
      if (e.level < from) continue;
      for (const id of ids) if (!out.some((x) => x.id === id && x.classId === e.id)) out.push({ id, classId: e.id, from, source, ...(free ? { free } : {}) });
    }
  };
  for (const e of sheet?.classes || []) {
    if (!e || !getClass(e.id)) continue;
    push(e.id, e, 'class');
    if (e.subclass) push(`${e.id}:${e.subclass}`, e, 'subclass');
    // 4.0 (atelier-import) : sous-classe maison inscrite par la fiche : sa table de sorts par niveau de classe
    const hb = maisonSubclass(e.subclass);
    if (hb && hb.cls === e.id) for (const [from, ids] of hb.spells) if (e.level >= from) for (const id of ids) if (!out.some((x) => x.id === id && x.classId === e.id)) out.push({ id, classId: e.id, from, source: 'subclass' });
    if (e.id === 'druid' && e.subclass === 'circle-of-the-land' && opt.land) push(`druid:circle-of-the-land:${opt.land}`, e, 'subclass');
  }
  for (const s of normSpells(sheet?.spells)) if (s.always && !out.some((x) => x.id === s.id && x.classId === (s.classId || null))) out.push({ id: s.id, classId: s.classId || null, from: 1, source: s.source || 'other', ...(s.free ? { free: s.free } : {}) });
  return out;
}

const PB = (sheet) => profBonus(clamp((sheet?.classes || []).reduce((t, e) => t + (Number(e?.level) || 0), 0) || Number(sheet?.level) || 1, 1, 20));
/**
 * État de l'incantation d'une fiche, classe par classe, pour « Mes sorts » :
 * [{ classId, en, fr, level, ability, dc, attack, maxSpellLevel, lists, cantrips: { count, max }, prepared: { count, max },
 *    always: [ids], spellbook: { count, min } | null, change, cantripSwap, ritual: 'prepared' | 'book', over: bool }]
 * opts.derived : derive(sheet) (DD et attaque avec les bonus de la fiche) ; sinon 8 + mod. + maîtrise.
 */
export function spellStatus(sheet, opts = {}) {
  const list = normSpells(sheet?.spells);
  const always = alwaysPrepared(sheet);
  const pb = PB(sheet);
  const opt = options(sheet);
  const out = [];
  for (const e of sheet?.classes || []) {
    const c = getClass(e?.id);
    if (!c) continue;
    const sc = spellcastingOf(c.id);
    const ab = spellAbility(e);
    if (!sc && !(ab && casterType(e))) continue;
    const fromDerive = opts.derived?.spellcasting?.find((x) => x.classId === c.id);
    const score = Number(sheet?.abilities?.[ab]) || 10;
    const dc = fromDerive?.dc ?? (ab ? 8 + abilityMod(score) + pb : null);
    const attack = fromDerive?.attack ?? (ab ? abilityMod(score) + pb : null);
    const mine = list.filter((s) => s.classId === c.id);
    const alw = new Set(always.filter((x) => x.classId === c.id).map((x) => x.id));
    const cantrips = mine.filter((s) => s.level === 0 && !alw.has(s.id) && !s.always);
    const prepared = mine.filter((s) => s.level > 0 && s.prepared && !alw.has(s.id) && !s.always);
    const book = sc?.spellbook ? mine.filter((s) => s.level > 0 && (s.book || s.prepared) && !s.always) : null;
    const cmax = sc ? cantripsMax(c.id, e.level, opt) : 0;
    const pmax = sc ? preparedMax(c.id, e.level, sheet?.abilities) : null;
    out.push({
      classId: c.id, en: c.en, fr: c.fr, level: e.level, ability: ab, dc, attack, maxSpellLevel: maxSpellLevel(c.id, e.level, e.subclass, e.caster),
      lists: spellListsFor(c.id, e.level), cantrips: { count: cantrips.length, max: cmax }, prepared: { count: prepared.length, max: pmax },
      always: [...alw], spellbook: book ? { count: book.length, min: sc.spellbook.start + sc.spellbook.perLevel * (e.level - 1) } : null,
      change: sc?.change || null, cantripSwap: sc?.cantripSwap || null, ritual: sc?.ritual || 'prepared',
      over: cantrips.length > cmax || (pmax !== null && prepared.length > pmax),
    });
  }
  return out;
}

/** Phrase « quand la liste peut changer » d'une classe (table Spell Preparation by Class), FR ou EN. */
export function changeRuleText(classId, lang = 'fr') {
  const sc = spellcastingOf(classId);
  if (!sc) return '';
  const t = tr(lang);
  const c = getClass(classId);
  const when = sc.change.when === 'long' ? t('après un repos long', 'when you finish a Long Rest') : t(`à chaque niveau de ${c.fr.toLowerCase()}`, `when you gain a ${c.en} level`);
  const what = sc.change.count === 'any' ? t('tu peux changer autant de sorts préparés que tu veux', 'you can change any of your prepared spells')
    : t('tu peux remplacer un sort préparé', 'you can replace one prepared spell');
  const book = sc.spellbook ? t(' (choisis-les dans ton grimoire)', ' (chosen from your spellbook)') : '';
  const same = sc.cantripSwap === sc.change.when;
  const cantrip = !sc.cantripSwap ? '' : same ? t(' ; tu peux aussi remplacer un sort mineur', '; you can also replace one cantrip')
    : sc.cantripSwap === 'level' ? t(' ; à chaque niveau, tu peux aussi remplacer un sort mineur', '; whenever you gain a level, you can also replace one cantrip')
      : t(' ; après un repos long, tu peux aussi remplacer un sort mineur', '; when you finish a Long Rest, you can also replace one cantrip');
  return t(`${when[0].toUpperCase()}${when.slice(1)}, ${what}${book}${cantrip}.`, `${when[0].toUpperCase()}${when.slice(1)}, ${what}${book}${cantrip}.`);
}
/**
 * Rappels après un événement ('long' : repos long ; 'level' : montée de niveau) : quelles classes peuvent changer
 * leurs sorts. Renvoie des messages { t: 'info', m, code: 'spells-can-change', params: { classId } }.
 */
export function spellChangeHints(sheet, event, lang = 'fr') {
  const out = [];
  for (const st of spellStatus(sheet)) {
    const sc = spellcastingOf(st.classId);
    if (!sc) continue;
    const prep = sc.change.when === event;
    const cantrip = sc.cantripSwap === event;
    const land = event === 'long' && st.classId === 'druid' && entryOf(sheet, 'druid')?.subclass === 'circle-of-the-land';
    if (prep || cantrip || land) {
      const c = getClass(st.classId);
      out.push(M('info', tr(lang)(`${bi(c.en, c.fr)} : ${changeRuleText(st.classId, 'fr')}${land ? ' Choisis aussi ton type de terrain (Cercle de la Terre).' : ''}`,
        `${c.en}: ${changeRuleText(st.classId, 'en')}${land ? ' Also choose your land type (Circle of the Land).' : ''}`), 'spells-can-change', { classId: st.classId }));
    }
  }
  return out;
}

// ------------------------------------------------------------ lancer un sort
/**
 * Façons de lancer un sort de la fiche (sans rien dépenser) : { ok, reason?, levels: [niveaux d'emplacement disponibles ≥ sort],
 *   pact: niveau de pacte si un emplacement de pacte convient, ritual: bool, free: [ressources disponibles], cantrip: bool }.
 * sheet : fiche normalisée (sync) ; entry : entrée de normSpells() ; o.always : alwaysPrepared(sheet) déjà calculé (facultatif).
 */
export function castOptions(sheet, entry, o = {}) {
  if (!entry) return { ok: false, reason: 'spell-not-found', levels: [], pact: null, ritual: false, free: [], cantrip: false };
  if (entry.level === 0) return { ok: true, levels: [], pact: null, ritual: false, free: [], cantrip: true };
  // Arcanum mystique (p. 72) : le sort se lance seulement « sans emplacement », une fois par repos long
  const arcanum = entry.feature === 'mystic-arcanum';
  const levels = arcanum ? [] : Object.entries(sheet?.slots || {}).map(([l, v]) => [Number(l), (v.max || 0) + (v.extra || 0) - (v.used || 0)])
    .filter(([l, n]) => l >= entry.level && n > 0).map(([l]) => l).sort((a, b) => a - b);
  const P = sheet?.pactSlots || {};
  const pact = !arcanum && P.max > P.used && P.level >= entry.level ? P.level : null;
  // P1 (audit perf.) : alwaysPrepared() relit toute la liste ; « Mes sorts » le calcule une fois et le passe (o.always)
  const ap = o.always || alwaysPrepared(sheet);
  const st = castable(sheet, entry, ap);
  const ritual = entry.ritual && (st.prepared || st.book);
  const res = sheet?.resources || {};
  const freeIds = [...new Set([entry.free, ...(FREE_CASTS[entry.id] || []), ...ap.filter((x) => x.id === entry.id && x.free).map((x) => x.free)].filter(Boolean))];
  const free = freeIds.filter((id) => res[id] && res[id].max - res[id].used > 0);
  // Maîtrise des sorts (magicien 18, p. 79) : au plus bas niveau sans emplacement, à volonté
  const atWill = !!FEATURE_SPELLS[entry.feature]?.atWill && st.prepared;
  const ok = st.prepared && (levels.length > 0 || pact !== null || free.length > 0 || atWill);
  return { ok: ok || ritual, ...(st.prepared ? {} : { reason: 'not-prepared' }), ...(!ok && st.prepared && !ritual ? { reason: 'no-slot' } : {}), levels, pact, ritual: !!ritual, free, cantrip: false, ...(atWill ? { atWill: true } : {}) };
}
/** Le sort est-il préparé (ou utilisable sans préparation) ? { prepared, book }. */
function castable(sheet, entry, ap = null) {
  if (!entry.classId) return { prepared: true, book: false }; // sort libre (liste 1.x, objet, don…) : pas de contrôle
  if (entry.level === 0 || entry.prepared || entry.always || entry.feature === 'mystic-arcanum') return { prepared: true, book: !!entry.book };
  if ((ap || alwaysPrepared(sheet)).some((x) => x.id === entry.id && x.classId === entry.classId)) return { prepared: true, book: !!entry.book };
  return { prepared: false, book: !!entry.book && spellcastingOf(entry.classId)?.ritual === 'book' };
}

// ------------------------------------------------------------ actions (enregistrées dans apply() par character.js)
const levelArg = (api, ctx, v) => (v === undefined || v === null || v === '' ? null : api.num(ctx, v, 'niveau d’emplacement', 'spell slot level'));
/** Entrée visée par une action : id/nom dans la fiche, ou fiche de sort fournie (parchemin, objet…). */
function targetSpell(s, a, ctx) {
  const q = a.id ?? a.name ?? a.query;
  let e = q !== undefined ? findIn(s.spells, q, a.classId) : null;
  if (!e && a.spell) {
    // sort toujours préparé (aptitude, sous-classe) pas encore recopié sur la fiche, ou sort d'un parchemin/objet
    const id = str(a.spell.id) || slug(a.spell.n || a.spell.nameEn || a.spell.name);
    const alw = alwaysPrepared(s).find((x) => x.id === id && (!a.classId || x.classId === a.classId));
    e = spellEntry(a.spell, alw ? { classId: alw.classId, always: true, source: alw.source, free: alw.free } : { source: a.spell.source || 'other' });
  }
  if (!e) fail(ctx.t(`Sort introuvable sur la fiche : « ${q ?? ''} ».`, `Spell not found on this sheet: "${q ?? ''}".`), 'spell-not-found');
  return e;
}
/** Statut et entrée de la classe visée, ou RuleError. */
function classFor(s, classId, ctx) {
  const c = getClass(classId);
  if (!c || !entryOf(s, c.id)) fail(ctx.t(`Classe absente de la fiche : « ${classId} ».`, `Class not on this sheet: "${classId}".`), 'unknown-class');
  return { c, e: entryOf(s, c.id), sc: spellcastingOf(c.id) };
}

/**
 * États qui empêchent de lancer un sort (N5, N6) : Incapable d'agir (p. 184 : ni action, ni action bonus, ni réaction),
 * Rage (p. 29), Forme sauvage (p. 43, sauf Incantation animale du druide 18), armure portée sans formation (p. 92).
 * Lève RuleError ; renvoie les rappels à afficher (Incantation animale).
 */
export function castBlocked(s, derived) {
  const druid = (s.classes || []).filter((e) => e.id === 'druid').reduce((n, e) => n + (Number(e.level) || 0), 0);
  if (incapacitated(s)) return { code: 'cast-incapacitated', page: 184 };
  if (hasEffect(s, 'rage')) return { code: 'cast-raging', page: 29 };
  if (hasEffect(s, 'wild-shape') && druid < 18) return { code: 'cast-wild-shape', page: 43 };
  if (derived?.armor?.trained === false) return { code: 'cast-armor-untrained', page: 92 };
  return null;
}
const BLOCK_TEXT = {
  'cast-incapacitated': ['Incapable d’agir : ni action, ni action bonus, ni réaction, donc pas de sort (SRD p. 184).', "Incapacitated: you can't take any action, Bonus Action or Reaction, so you can't cast a spell (SRD p. 184)."],
  'cast-raging': ['En Rage, tu ne peux pas lancer de sort ni maintenir de concentration (SRD p. 29).', "While your Rage is active, you can't cast spells or maintain Concentration (SRD p. 29)."],
  'cast-wild-shape': ['En Forme sauvage, tu ne peux pas lancer de sort (SRD p. 43) ; Incantation animale (druide 18) le permettra.', "In Wild Shape you can't cast spells (SRD p. 43); Beast Spells (Druid level 18) allows it."],
  'cast-armor-untrained': ['Tu portes une armure sans en avoir la formation : tu ne peux pas lancer de sort (SRD p. 92).', "You're wearing armor you lack training with: you can't cast spells (SRD p. 92)."],
};

function runCast(s, a, ctx, api) {
  const { t, lang } = ctx;
  s.spells = normSpells(s.spells);
  const e = targetSpell(s, a, ctx);
  const lab = spellLabel(e, lang);
  const st = castable(s, e);
  const msgs = [];
  const blocked = castBlocked(s, api.derive ? api.derive(s) : null);
  if (blocked) fail(t(...BLOCK_TEXT[blocked.code]), blocked.code);
  if (hasEffect(s, 'wild-shape')) {
    msgs.push(M('info', t('Incantation animale : pas de sort dont la composante matérielle a un coût indiqué ou est consommée (SRD p. 43).',
      'Beast Spells: no spell whose Material component has a cost specified or is consumed (SRD p. 43).'), 'beast-spells'));
  }
  let how, castLevel = e.level, detail = '';
  if (e.level === 0) {
    if (a.ritual) fail(t('Un sort mineur ne se lance pas en rituel.', "A cantrip can't be cast as a Ritual."), 'ritual-cantrip');
    how = 'cantrip';
  } else if (a.ritual) {
    if (!e.ritual) fail(t(`${lab} n’a pas l’étiquette Rituel.`, `${lab} doesn't have the Ritual tag.`), 'not-ritual');
    if (!st.prepared && !st.book) fail(t(`Pour lancer ${lab} en rituel, il doit être préparé${e.classId === 'wizard' ? ' ou dans ton grimoire' : ''}.`, `To cast ${lab} as a Ritual, you must have it prepared${e.classId === 'wizard' ? ' or in your spellbook' : ''}.`), 'not-prepared');
    how = 'ritual';
    detail = t('rituel : sans emplacement, +10 minutes d’incantation', 'Ritual: no spell slot, casting time +10 minutes');
  } else {
    if (!st.prepared) fail(t(`${lab} n’est pas préparé : prépare-le (après un repos long ou un niveau, selon ta classe) avant de le lancer.`, `${lab} isn't prepared: prepare it (after a Long Rest or on gaining a level, depending on your class) before casting it.`), 'not-prepared');
    const co = castOptions(s, e);
    const free = a.free === true || (e.feature === 'mystic-arcanum' && !a.free) ? co.free[0] : str(a.free) === 'spell-mastery' ? '' : str(a.free);
    // Maîtrise des sorts : sans niveau ni pacte demandés, le lancement à volonté (au plus bas niveau) est la façon gratuite
    const atWill = co.atWill && (a.atWill || a.free === 'spell-mastery' || (!free && (a.level === undefined || a.level === null || a.level === '' || Number(a.level) === e.level) && !a.pact));
    if (atWill) {
      how = 'at-will';
      detail = t('Maîtrise des sorts : sans emplacement, au plus bas niveau', 'Spell Mastery: no spell slot, at its lowest level');
    } else if (e.feature === 'mystic-arcanum' && !free) {
      fail(t(`${lab} est un arcanum mystique : il se lance une fois sans emplacement, puis il faut un repos long (SRD p. 72).`,
        `${lab} is a Mystic Arcanum: you cast it once without a spell slot, then you need a Long Rest (SRD p. 72).`), 'no-slot-left');
    } else if (free) {
      if (!s.resources[free]) fail(t(`Ressource inconnue sur cette fiche : « ${free} ».`, `Unknown resource on this sheet: "${free}".`), 'resource-not-found');
      const r = api.H.useResource(s, { id: free }, ctx);
      msgs.push(...r.msgs);
      how = 'free';
      detail = t(`sans emplacement · ${r.q.replace(/ −1$/, '')} ${r.d}`, `without a spell slot · ${r.q.replace(/ −1$/, '')} ${r.d}`);
    } else {
      let lvl = levelArg(api, ctx, a.level);
      if (lvl !== null && lvl < e.level) fail(t(`${lab} est de niveau ${e.level} : il faut un emplacement de niveau ${e.level} ou plus.`, `${lab} is level ${e.level}: you need a spell slot of level ${e.level} or higher.`), 'slot-too-low');
      const o = castOptions(s, e);
      if (a.pact) { if (o.pact === null) fail(t('Pas d’emplacement de pacte disponible pour ce sort.', 'No Pact Magic slot available for this spell.'), 'no-slot-left'); lvl = o.pact; } else if (lvl === null) lvl = o.levels[0] ?? o.pact;
      if (lvl === null || lvl === undefined) {
        fail(t(`Plus d’emplacement de niveau ${e.level} ou plus pour ${lab}.`, `No spell slot of level ${e.level} or higher left for ${lab}.`), 'no-slot-left');
      }
      const pactBefore = s.pactSlots.used;
      const r = api.H.useSlot(s, { level: lvl, pact: !!a.pact || (!o.levels.includes(lvl) && o.pact === lvl) }, ctx);
      msgs.push(...r.msgs);
      const usedPact = s.pactSlots.used > pactBefore; // useSlot peut basculer sur un emplacement de pacte
      castLevel = usedPact ? s.pactSlots.level : lvl;
      how = usedPact ? 'pact' : 'slot';
      detail = `${r.q} · ${r.d}`;
    }
  }
  if (e.conc) {
    // nom anglais stocké (fiche identique quelle que soit la langue) ; concentrationLabel() le traduit à l'affichage
    const r = api.H.concentration(s, { spell: e.nameEn || e.name, on: true }, ctx);
    msgs.push(...r.msgs);
    msgs.push(M('info', t(`Concentration sur ${lab} : un sort à concentration à la fois.`, `Concentrating on ${lab}: only one Concentration spell at a time.`), 'concentration-start', { spell: e.id }));
  }
  if (castLevel > e.level) msgs.push(M('info', t(`Lancé au niveau ${castLevel} : vois « Utilisation d’un emplacement de niveau supérieur » dans la description.`, `Cast at level ${castLevel}: see "Using a Higher-Level Spell Slot" in its description.`), 'upcast', { level: castLevel }));
  api.log(s, `${e.nameEn || e.name}${castLevel > 0 ? ` [${castLevel}]` : ''}`);
  const q = e.level === 0 ? t(`Sort mineur : ${lab}`, `Cantrip: ${lab}`) : t(`Sort : ${lab} · niveau ${castLevel}`, `Spell: ${lab} · level ${castLevel}`);
  return { q, d: detail, msgs, data: { spell: e.id, level: castLevel, how, conc: e.conc } };
}

/** Vérifie qu'un sort peut être rattaché à une classe (liste SRD, niveau préparable). Lève RuleError sinon. */
function checkClassSpell(s, e, c, ctx, rec) {
  const { t, lang } = ctx;
  const ce = entryOf(s, c.id);
  const lab = spellLabel(e, lang);
  const max = maxSpellLevel(c.id, ce.level, ce.subclass, ce.caster);
  if (e.level > max) fail(t(`${lab} est de niveau ${e.level} : un ${c.fr.toLowerCase()} de niveau ${ce.level} prépare des sorts de niveau ${max} au plus.`,
    `${lab} is level ${e.level}: a level ${ce.level} ${c.en} prepares spells of level ${max} or lower.`), 'spell-level-too-high');
  const lists = rec?.cls || e.lists;
  const extra = Object.entries(options(s)).map(([k, v]) => BONUS_CANTRIPS[`${k}:${v}`]).filter((b) => b && b.classId === c.id).map((b) => b.list);
  const own = spellListsFor(c.id, ce.level);
  const ok = own.includes('*') || !Array.isArray(lists) || !lists.length || lists.some((x) => own.includes(x) || (e.level === 0 && extra.includes(x)));
  if (!ok) fail(t(`${lab} n’est pas sur la liste de sorts ${c.fr === 'Occultiste' ? 'd’occultiste' : `de ${c.fr.toLowerCase()}`}.`, `${lab} isn't on the ${c.en} spell list.`), 'spell-not-on-list');
}
function countWarn(s, classId, ctx) {
  const st = spellStatus(s).find((x) => x.classId === classId);
  if (!st) return [];
  const { t } = ctx;
  const out = [];
  if (st.cantrips.count > st.cantrips.max) out.push(M('warn', t(`Sorts mineurs : ${st.cantrips.count} pour ${st.cantrips.max} prévus par la table de classe.`, `Cantrips: ${st.cantrips.count} known, the class table allows ${st.cantrips.max}.`), 'too-many-cantrips', { classId }));
  if (st.prepared.max !== null && st.prepared.count > st.prepared.max) out.push(M('warn', t(`Sorts préparés : ${st.prepared.count} pour ${st.prepared.max} prévus par la table de classe.`, `Prepared spells: ${st.prepared.count}, the class table allows ${st.prepared.max}.`), 'too-many-prepared', { classId }));
  return out;
}

/**
 * Sorts permis par une aptitude (FEATURE_SPELLS) pour une fiche : { ok, def, level (de classe), maxLevel, levels, n, taken,
 * reason? } ; `rec` (fiche SRD) facultatif : contrôle aussi la liste, le niveau, l'école, le temps d'incantation.
 */
export function featureSpellCheck(sheet, featureId, rec = null) {
  const def = FEATURE_SPELLS[featureId];
  if (!def) return { ok: false, reason: 'feature-unknown' };
  const ce = entryOf(sheet, def.classId);
  const lvl = Number(ce?.level) || 0;
  const out = { def, level: lvl, ok: true };
  if (!ce || lvl < def.from || (def.subclass && ce.subclass !== def.subclass)) return { ...out, ok: false, reason: 'feature-missing' };
  out.maxLevel = maxSpellLevel(def.classId, lvl, ce.subclass, ce.caster);
  out.levels = def.arcanum ? Object.entries(def.arcanum).filter(([, from]) => lvl >= from).map(([l]) => Number(l))
    : def.levels ? [...def.levels] : def.classId === 'bard' ? [0, ...Array.from({ length: out.maxLevel }, (_, i) => i + 1)] : Array.from({ length: out.maxLevel }, (_, i) => i + 1);
  if (def.subclass === 'evoker' && lvl === 3) out.levels = [1, 2]; // « each of which must be no higher than level 2 »
  const mine = normSpells(sheet?.spells).filter((x) => x.feature === featureId);
  out.taken = mine.map((x) => ({ id: x.id, level: x.level }));
  out.n = def.arcanum ? out.levels.length : def.n || null;
  if (!rec) return out;
  const L = Number(rec.lvl ?? rec.level);
  const lists = rec.cls || rec.lists || [];
  if (!lists.some((x) => def.lists.includes(x))) return { ...out, ok: false, reason: 'spell-not-on-list' };
  if (!out.levels.includes(L)) return { ...out, ok: false, reason: 'spell-level' };
  if (def.school && rec.sch && rec.sch !== def.school && rec.school !== def.school) return { ...out, ok: false, reason: 'spell-school' };
  if (def.ct && (rec.ct || '') !== def.ct) return { ...out, ok: false, reason: 'spell-casting-time' };
  return out;
}
const FEATURE_ERR = {
  'feature-unknown': ['Aptitude inconnue pour ce sort.', 'Unknown feature for this spell.'],
  'feature-missing': ['Cette fiche n’a pas (encore) cette aptitude.', "This sheet doesn't have this feature (yet)."],
  'spell-not-on-list': ['Ce sort n’est pas sur une liste permise par l’aptitude.', "This spell isn't on a list the feature allows."],
  'spell-level': ['Ce niveau de sort n’est pas permis par l’aptitude.', "The feature doesn't allow a spell of this level."],
  'spell-school': ['L’aptitude demande un sort de cette école.', 'The feature requires a spell of that school.'],
  'spell-casting-time': ['L’aptitude demande un sort dont le temps d’incantation est une action.', 'The feature requires a spell with a casting time of an action.'],
};
/** spellAdd avec `feature` : contrôle (FEATURE_SPELLS) puis ajout, ou marque d'un sort déjà dans le grimoire. */
function addFeatureSpell(s, a, ctx, rec) {
  const { t } = ctx;
  const fid = str(a.feature);
  const r0 = featureSpellCheck(s, fid);
  const def = r0.def;
  const name = def ? `${def.en} (${def.fr})` : fid;
  if (!r0.ok) fail(t(`${name} : ${FEATURE_ERR[r0.reason][0]}`, `${def?.en || fid}: ${FEATURE_ERR[r0.reason][1]}`), r0.reason);
  // sort déjà dans le grimoire (Maîtrise des sorts, Sorts de prédilection) : l'entrée de la fiche suffit sans fiche SRD
  const own = !rec && def.inBook ? findIn(s.spells.filter((x) => x.classId === def.classId && x.book), a.id ?? a.name ?? '', def.classId) : null;
  const e0 = own || spellEntry(rec || { id: a.id, name: a.name, nameEn: a.nameEn, level: a.level, conc: a.conc, ritual: a.ritual }, {});
  if (!e0) fail(t('Quel sort ajouter ?', 'Which spell should be added?'), 'spell-missing');
  const r = featureSpellCheck(s, fid, rec || { lvl: e0.level, cls: e0.lists || def.lists, sch: e0.school || a.school, ct: e0.ct || def.ct });
  if (!r.ok) fail(t(`${name} : ${spellLabel(e0, 'fr')} — ${FEATURE_ERR[r.reason][0]}`, `${def.en}: ${spellLabel(e0, 'en')} — ${FEATURE_ERR[r.reason][1]}`), r.reason);
  // remplacement (« whenever you gain a level / finish a Long Rest, you can replace one of those spells »)
  let old = null;
  if (a.replace) {
    old = s.spells.find((x) => x.feature === fid && (x.id === slug(a.replace) || norm(x.name) === norm(a.replace) || norm(x.nameEn) === norm(a.replace)));
    if (!old) fail(t(`Sort à remplacer introuvable : « ${a.replace} ».`, `Spell to replace not found: "${a.replace}".`), 'spell-not-found');
    if (def.arcanum && old.level !== e0.level) fail(t('Un arcanum se remplace par un sort de même niveau.', 'An arcanum spell is replaced by a spell of the same level.'), 'spell-level');
  }
  const taken = r.taken.filter((x) => !old || x.id !== old.id);
  if (def.arcanum && taken.some((x) => x.level === e0.level)) fail(t(`Tu as déjà un arcanum de niveau ${e0.level}.`, `You already have a level ${e0.level} arcanum.`), 'feature-spells-full');
  if (def.levels && def.inBook && def.levels.length > 1 && taken.some((x) => x.level === e0.level)) fail(t(`${name} : déjà un sort de niveau ${e0.level}.`, `${def.en}: you already have a level ${e0.level} spell.`), 'feature-spells-full');
  if (def.n && !def.arcanum && taken.length >= def.n) fail(t(`${name} : déjà ${def.n} sorts.`, `${def.en}: already ${def.n} spells.`), 'feature-spells-full');
  const label = (x) => t(`Sort ajouté : ${spellLabel(x, 'fr')} (${def.fr})`, `Spell added: ${spellLabel(x, 'en')} (${def.en})`);
  if (def.inBook) {
    const inBook = s.spells.find((x) => x.id === e0.id && x.classId === def.classId && x.book);
    if (!inBook) fail(t(`${spellLabel(e0, 'fr')} doit d’abord être dans ton grimoire.`, `${spellLabel(e0, 'en')} must be in your spellbook first.`), 'spell-not-in-book');
    if (old) { delete old.feature; delete old.always; if (old.free === def.free) delete old.free; }
    inBook.feature = fid;
    if (def.always) inBook.always = true;
    if (def.free) inBook.free = def.free;
    return { q: label(inBook), d: def.atWill ? t('toujours préparé, à volonté au plus bas niveau', 'always prepared, at will at its lowest level') : t('toujours préparé, une fois sans emplacement (repos court ou long)', 'always prepared, once without a spell slot (Short or Long Rest)'), msgs: [], data: { id: inBook.id } };
  }
  if (old) s.spells = s.spells.filter((x) => x !== old);
  const e = spellEntry(rec || e0, {
    classId: def.classId, source: def.subclass ? 'subclass' : 'class', feature: fid, ...(def.always ? { always: true } : {}), ...(def.book ? { book: true } : {}),
    ...(def.arcanum ? { free: `mystic-arcanum-${e0.level}` } : {}),
  });
  if (s.spells.some((x) => x.id === e.id && (x.classId || '') === (e.classId || ''))) fail(t(`${spellLabel(e, 'fr')} est déjà sur la fiche.`, `${spellLabel(e, 'en')} is already on this sheet.`), 'spell-duplicate');
  s.spells.push(e);
  const d = def.arcanum ? t('une fois sans emplacement par repos long', 'once without a spell slot per Long Rest') : def.book ? t('grimoire (gratuit)', 'spellbook (free)') : t('toujours préparé', 'always prepared');
  return { q: label(e) + (old ? t(` (remplace ${spellLabel(old, 'fr')})`, ` (replaces ${spellLabel(old, 'en')})`) : ''), d, msgs: [], data: { id: e.id } };
}

function runSpellAdd(s, a, ctx) {
  const { t } = ctx;
  s.spells = normSpells(s.spells);
  const rec = a.spell && typeof a.spell === 'object' ? a.spell : null;
  if (str(a.feature)) return addFeatureSpell(s, a, ctx, rec);
  const e = spellEntry(rec || { id: a.id, name: a.name, nameEn: a.nameEn, level: a.level, conc: a.conc, ritual: a.ritual }, {
    classId: a.classId, prepared: a.prepared, always: a.always, book: a.book, source: a.source || (a.classId ? 'class' : 'other'), ability: a.ability, free: a.free, note: a.note,
  });
  if (!e) fail(t('Quel sort ajouter ?', 'Which spell should be added?'), 'spell-missing');
  if (a.classId) {
    const { c, sc } = classFor(s, a.classId, ctx);
    if (!sc && !spellAbility(entryOf(s, c.id))) fail(t(`${c.fr} n’a pas l’aptitude Sorts.`, `${c.en} doesn't have the Spellcasting feature.`), 'no-spellcasting');
    if (!e.always && a.source !== 'other') checkClassSpell(s, e, c, ctx, rec);
    if (e.book && !sc?.spellbook) delete e.book;
    if (sc?.spellbook && e.level > 0 && a.book === undefined) e.book = true; // un sort de magicien de niveau 1+ s'écrit dans le grimoire
  }
  // remplacement (changement de sort préparé, de sort mineur…)
  if (a.replace) {
    const old = findIn(s.spells, a.replace, e.classId);
    if (!old) fail(t(`Sort à remplacer introuvable : « ${a.replace} ».`, `Spell to replace not found: "${a.replace}".`), 'spell-not-found');
    s.spells = s.spells.filter((x) => x !== old);
  }
  const dup = s.spells.find((x) => x.id === e.id && (x.classId || '') === (e.classId || ''));
  if (dup) fail(t(`${spellLabel(e, 'fr')} est déjà sur la fiche.`, `${spellLabel(e, 'en')} is already on this sheet.`), 'spell-duplicate');
  s.spells.push(e);
  const msgs = e.classId ? countWarn(s, e.classId, ctx) : [];
  const what = e.level === 0 ? t('sort mineur', 'cantrip') : e.prepared ? t('préparé', 'prepared') : e.book ? t('grimoire', 'spellbook') : e.always ? t('toujours préparé', 'always prepared') : t('connu', 'known');
  return { q: t(`Sort ajouté : ${spellLabel(e, 'fr')}`, `Spell added: ${spellLabel(e, 'en')}`) + (a.replace ? t(` (remplace ${a.replace})`, ` (replaces ${a.replace})`) : ''), d: what, msgs, data: { id: e.id } };
}

function runSpellRemove(s, a, ctx) {
  const { t, lang } = ctx;
  s.spells = normSpells(s.spells);
  const e = findIn(s.spells, a.id ?? a.name, a.classId);
  if (!e) fail(t(`Sort introuvable sur la fiche : « ${a.id ?? a.name ?? ''} ».`, `Spell not found on this sheet: "${a.id ?? a.name ?? ''}".`), 'spell-not-found');
  s.spells = s.spells.filter((x) => x !== e);
  const msgs = [];
  if (s.concentration && [norm(spellLabel(e, 'fr')), norm(spellLabel(e, 'en')), norm(e.name), norm(e.nameEn)].includes(norm(s.concentration.spell))) {
    msgs.push(M('info', t(`Tu te concentres encore sur ${spellLabel(e, lang)} : la concentration continue.`, `You're still concentrating on ${spellLabel(e, lang)}: Concentration continues.`), 'concentration-kept'));
  }
  return { q: t(`Sort retiré : ${spellLabel(e, 'fr')}`, `Spell removed: ${spellLabel(e, 'en')}`), d: '', msgs };
}

function runSpellPrepare(s, a, ctx) {
  const { t, lang } = ctx;
  s.spells = normSpells(s.spells);
  const e = findIn(s.spells, a.id ?? a.name, a.classId);
  if (!e) fail(t(`Sort introuvable sur la fiche : « ${a.id ?? a.name ?? ''} ».`, `Spell not found on this sheet: "${a.id ?? a.name ?? ''}".`), 'spell-not-found');
  const lab = spellLabel(e, lang);
  if (e.level === 0) fail(t('Un sort mineur est toujours disponible : rien à préparer.', 'A cantrip is always available: nothing to prepare.'), 'cantrip-always');
  if (e.always) fail(t(`${lab} est toujours préparé.`, `${lab} is always prepared.`), 'always-prepared');
  const on = a.on === undefined ? !e.prepared : !!a.on;
  if (on && e.classId) {
    const st = spellStatus(s).find((x) => x.classId === e.classId);
    if (st && st.prepared.max !== null && st.prepared.count >= st.prepared.max) {
      fail(t(`Déjà ${st.prepared.count} sorts préparés sur ${st.prepared.max} : retire-en un d’abord.`, `Already ${st.prepared.count} of ${st.prepared.max} spells prepared: unprepare one first.`), 'prepared-full');
    }
    const ce = entryOf(s, e.classId);
    const max = maxSpellLevel(e.classId, ce.level, ce.subclass, ce.caster);
    if (e.level > max) fail(t(`${lab} est de niveau ${e.level} : tu prépares des sorts de niveau ${max} au plus dans cette classe.`, `${lab} is level ${e.level}: you prepare spells of level ${max} or lower in this class.`), 'spell-level-too-high');
  }
  if (on) e.prepared = true; else delete e.prepared;
  const st = e.classId ? spellStatus(s).find((x) => x.classId === e.classId) : null;
  return {
    q: on ? t(`Préparé : ${spellLabel(e, 'fr')}`, `Prepared: ${spellLabel(e, 'en')}`) : t(`Plus préparé : ${spellLabel(e, 'fr')}`, `Unprepared: ${spellLabel(e, 'en')}`),
    d: st && st.prepared.max !== null ? `${st.prepared.count}/${st.prepared.max}` : '', msgs: [],
  };
}

/**
 * Recopie sur la fiche les sorts toujours préparés (aptitudes, sous-classe, terrain, espèce) à partir des fiches SRD fournies
 * (a.spells = srd-sorts.json ou un extrait), et retire ceux qu'elle avait ajoutés et qui ne le sont plus (changement de terrain…).
 * Les sorts d'espèce lançables une fois par repos long reçoivent leur ressource (`species-<sort>`).
 */
function runSpellSync(s, a, ctx, api) {
  const { t } = ctx;
  s.spells = normSpells(s.spells);
  const lib = new Map((Array.isArray(a.spells) ? a.spells : []).filter((r) => r && r.id).map((r) => [r.id, r]));
  const want = alwaysPrepared({ ...s, spells: s.spells.filter((x) => !x.auto) }).map((x) => ({ ...x, ability: null }));
  const origin = (s.build && s.build.origin) || {};
  for (const x of api.speciesSpells ? api.speciesSpells(s.species, origin, s.level) : []) {
    want.push({ id: x.id, classId: null, from: x.from, source: 'species', ability: origin.spellAbility || null, speciesFree: x.free || null });
  }
  const added = [], removed = [];
  const keep = (e) => !e.auto || want.some((w) => w.id === e.id && (w.classId || '') === (e.classId || ''));
  for (const e of s.spells) if (!keep(e)) removed.push(e);
  s.spells = s.spells.filter(keep);
  for (const w of want) {
    if (s.spells.some((e) => e.id === w.id && (e.classId || '') === (w.classId || ''))) continue;
    const rec = lib.get(w.id);
    if (!rec) continue;
    let free = w.free;
    if (w.speciesFree === 'long' && rec.lvl > 0) {
      free = `species-${w.id}`;
      if (!s.resources[free]) s.resources[free] = { max: 1, used: 0, recover: 'long', name: rec.fr || rec.n, nameEn: rec.n, auto: false };
    }
    const e = spellEntry(rec, { classId: w.classId, always: true, source: w.source, ability: w.ability, free, auto: true });
    s.spells.push(e);
    added.push(e);
  }
  const names = (l, lang) => l.map((e) => spellLabel(e, lang)).join(', ');
  return {
    q: t('Sorts toujours préparés mis à jour', 'Always-prepared spells updated'),
    d: [added.length ? t(`ajoutés : ${names(added, 'fr')}`, `added: ${names(added, 'en')}`) : '', removed.length ? t(`retirés : ${names(removed, 'fr')}`, `removed: ${names(removed, 'en')}`) : ''].filter(Boolean).join(' · '),
    msgs: [], undoable: added.length + removed.length > 0, data: { added: added.map((e) => e.id), removed: removed.map((e) => e.id) },
  };
}

/**
 * Actions du module, ajoutées à apply() : { name, fr, en, args, run(sheet, args, ctx, api) }.
 * @type {ReadonlyArray<import('./types.js').RuleAction>}
 */
export const SPELL_ACTIONS = Object.freeze([
  { name: 'cast', fr: 'Lancer un sort (emplacement ≥ niveau, pacte, rituel ou aptitude ; concentration)', en: 'Cast a spell (slot ≥ spell level, Pact Magic, Ritual or feature; Concentration)', args: 'id|name|spell, level?, pact?, ritual?, free?, classId?', run: runCast },
  { name: 'spellAdd', fr: 'Ajouter un sort à la fiche (classe, préparé, grimoire, toujours préparé)', en: 'Add a spell to the sheet (class, prepared, spellbook, always prepared)', args: 'spell|id+name+level, classId?, prepared?, book?, always?, source?, ability?, free?, replace?, feature?', run: runSpellAdd },
  { name: 'spellRemove', fr: 'Retirer un sort de la fiche', en: 'Remove a spell from the sheet', args: 'id|name, classId?', run: runSpellRemove },
  { name: 'spellPrepare', fr: 'Préparer un sort (ou ne plus le préparer)', en: 'Prepare a spell (or unprepare it)', args: 'id|name, on?, classId?', run: runSpellPrepare },
  { name: 'spellSync', fr: 'Recopier les sorts toujours préparés (classe, sous-classe, espèce)', en: 'Copy always-prepared spells (class, subclass, species)', args: 'spells: fiches SRD', run: runSpellSync },
].map((x) => Object.freeze(x)));
