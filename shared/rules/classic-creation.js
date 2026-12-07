/* Création guidée d'un personnage dans une version de règles « classique » (2.10, chantier T4 : SRD 5.1, Level Up A5E,
   Black Flag BFRD et leur contenu maison). Même partage que creation.js pour le 2024 :
   - classicNeeds(catalog, choices) : ce qu'il reste à choisir (nombres et listes), lu dans les données de la version ;
   - validateClassicCreation(catalog, choices, opts) : erreurs et avertissements FR/EN (un choix impossible est refusé) ;
   - buildClassicCharacter(catalog, choices, opts) : fiche complète (newSheet) avec sheet.ruleset, sheet.rules (instantané),
     sheet.spells et sheet.build.
   Règles de 2014 : augmentations d'espèce lues dans ses traits (sinon +2/+1 au choix), historique sans don d'origine (ses
   augmentations seulement si ses traits en donnent, comme en A5E), maîtrises de classe lues dans son texte, PV du niveau 1 =
   dé de vie + Con. catalog : classicCatalog() de la version (classes, species, backgrounds, feats) ; opts.spells : fiches
   des sorts de la version (contrôle des listes). Rien n'est inventé : ce qui ne se lit pas reste à appliquer à la main. */
import { RuleError, norm } from './util.js';
import { newSheet } from './character.js';
import { STANDARD_ARRAY, POINT_BUY, pointBuyCost, PACKS, ITEMS, LANGUAGES } from './creation.js';
import { sheetSkillId } from './progression.js';
import { srdWeapon, srdArmor } from './items.js';
import { TOOLS, toolEntry } from './tools.js';
import { spellEntry } from './spells.js';
import { ABS, CLASSIC_SKILLS, toolChoices, equipmentItems, tableCantrips, tableSpells, tableMaxSpellLevel, rulesSnapshot } from './classic.js';

const AB = { str: ['Strength', 'Force'], dex: ['Dexterity', 'Dextérité'], con: ['Constitution', 'Constitution'], int: ['Intelligence', 'Intelligence'], wis: ['Wisdom', 'Sagesse'], cha: ['Charisma', 'Charisme'] };
const E = (list, code, fr, en, params) => list.push({ code, fr, en, ...(params ? { params } : {}) });
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const uniq = (a) => [...new Set(a)];
const arr = (v) => (Array.isArray(v) ? v : []);
/** Toutes les langues proposables (standard et rares de la table du moteur), noms anglais. */
export const CLASSIC_LANGUAGES = Object.freeze([...LANGUAGES.standard, ...LANGUAGES.rare].map((l) => l.en));

/** Définitions choisies dans le catalogue : { c, sp, bg }. */
export function classicPick(catalog, ch = {}) {
  const c = (catalog?.classes || []).find((x) => x.id === ch.classId) || null;
  const sp = (catalog?.species || []).find((x) => x.id === ch.species) || null;
  const bg = (catalog?.backgrounds || []).find((x) => x.id === ch.background) || null;
  return { c, sp, bg };
}

/**
 * Ce qu'il faut choisir pour une classe, une espèce et un historique classiques : { skills: { class: { n, from }, background,
 * species }, tools: { class: { n, from }, background }, languages: { n }, asi: { species: { fixed, choose } | { guided: true },
 * background }, equipment: { lines, gold }, subclass: options | null, spells: { cantrips, spells, spellbook, maxLevel, list } | null }.
 */
export function classicNeeds(catalog, ch = {}) {
  const { c, sp, bg } = classicPick(catalog, ch);
  const out = { skills: {}, tools: {}, languages: { n: 0, fixed: [] }, asi: {}, equipment: null, subclass: null, spells: null };
  if (c) {
    out.skills.class = { n: c.skills?.n || 0, from: c.skills?.from || [] };
    out.tools.class = { n: c.tools?.choose || 0, from: c.tools?.choose ? toolChoices(c.tools.kind) : [], fixed: c.tools?.fixed || [] };
    out.equipment = c.equipment || { lines: [], gold: null };
    if (c.subclassLevel === 1) out.subclass = Object.entries(c.subclasses || {}).map(([id, x]) => ({ id, en: x.en, fr: x.fr }));
  }
  if (bg) {
    out.skills.background = { fixed: bg.skills?.fixed || [], n: bg.skills?.choose || 0, from: bg.skills?.from || [] };
    out.tools.background = { n: bg.tools?.choose || 0, from: bg.tools?.choose ? toolChoices(bg.tools.kind) : [], fixed: bg.tools?.fixed || [] };
    if (bg.asi) out.asi.background = bg.asi;
  }
  if (sp) {
    out.skills.species = { fixed: sp.skills?.fixed || [], n: sp.skills?.choose || 0, from: [...CLASSIC_SKILLS] };
    out.asi.species = sp.asi || { guided: true };
  }
  out.languages = { fixed: uniq([...(sp?.languages?.fixed || []), ...(bg?.languages?.fixed || [])]), n: (sp?.languages?.choose || 0) + (bg?.languages?.choose || 0) };
  if (c?.caster) {
    const maxLevel = tableMaxSpellLevel(c, 1);
    if (maxLevel > 0 || tableCantrips(c, 1) > 0) {
      out.spells = { cantrips: tableCantrips(c, 1), maxLevel, list: c.list || '*', known: !!c.known,
        spells: c.known ? tableSpells(c, 1) : c.spellbook ? 0 : null, spellbook: c.spellbook ? c.spellbook.start : 0, prepared: c.prepared || null };
    }
  }
  return out;
}

/** Caractéristiques finales : base + espèce + historique (20 au plus). */
export function classicAbilities(catalog, ch = {}) {
  const base = ch.abilities?.base || {};
  const inc = ch.increases || {};
  return Object.fromEntries(ABS.map((ab) => [ab, Math.min(20, (Number(base[ab]) || 10) + (Number(inc.species?.[ab]) || 0) + (Number(inc.background?.[ab]) || 0))]));
}

// augmentation choisie contre une règle { fixed, choose: { n, amount, exclude } } (ou guidée : +2 et +1 à deux autres)
function checkIncrease(rule, chosen, label, errors) {
  const want = Object.fromEntries(Object.entries(chosen || {}).map(([k, v]) => /** @type {[string, number]} */ ([k, Math.trunc(Number(v) || 0)])).filter(([, v]) => v));
  if (Object.keys(want).some((k) => !ABS.includes(k))) { E(errors, 'asi-ability', `${label.fr} : caractéristique inconnue.`, `${label.en}: unknown ability.`); return; }
  if (rule?.guided) {
    const v = Object.values(want).sort((a, b) => b - a);
    if (v.join() !== '2,1') E(errors, 'asi-guided', `${label.fr} : +2 à une caractéristique et +1 à une autre.`, `${label.en}: +2 to one ability score and +1 to another.`);
    return;
  }
  const fixed = rule?.fixed || {}, ch = rule?.choose || { n: 0 };
  for (const [ab, n] of Object.entries(fixed)) if ((want[ab] || 0) < n) E(errors, 'asi-fixed', `${label.fr} : ${AB[ab][1]} +${n} (donné par ses traits).`, `${label.en}: ${AB[ab][0]} +${n} (from its traits).`);
  const extra = ABS.map((ab) => /** @type {[string, number]} */ ([ab, (want[ab] || 0) - (fixed[ab] || 0)])).filter(([, n]) => n > 0);
  const ok = extra.length === (ch.n || 0) && extra.every(([ab, n]) => n === (ch.amount || 1) && !(ch.exclude || []).includes(ab));
  if (!ok) E(errors, 'asi-choose', `${label.fr} : ${ch.n || 0} autre(s) caractéristique(s) au choix, +${ch.amount || 1} chacune.`, `${label.en}: ${ch.n || 0} other ability score(s) of your choice, +${ch.amount || 1} each.`, { n: ch.n || 0 });
}

/**
 * Vérifie une création classique. choices : { name, classId, species, background, subclass, abilities: { method, base },
 *   increases: { species: { car: n }, background: { car: n } }, skills: { class: [], background: [], species: [] },
 *   tools: { class: [], background: [] }, languages: [], equipment: { lines: [index par ligne], gold: bool },
 *   cantrips: [], spells: [], spellbook: [] }. Renvoie { ok, errors, warnings }.
 */
export function validateClassicCreation(catalog, choices = {}, opts = {}) {
  const errors = [], warnings = [];
  const ch = choices || {};
  const { c, sp, bg } = classicPick(catalog, ch);
  if (!str(ch.name)) E(errors, 'name-missing', 'Donne un nom au personnage.', 'Give the character a name.');
  if (!c) E(errors, 'class-missing', 'Choisis une classe de cette version de règles.', 'Choose a class from this rules version.');
  if (!sp) E(errors, 'species-missing', 'Choisis une espèce de cette version de règles.', 'Choose a species from this rules version.');
  if (!bg) {
    if (str(ch.backgroundName)) E(warnings, 'background-custom', 'Historique hors données : saisis toi-même ses maîtrises avec le MJ.', 'Background not in the data: enter its proficiencies yourself with the GM.');
    else E(errors, 'background-missing', 'Choisis un historique.', 'Choose a background.');
  }
  // caractéristiques : mêmes méthodes que la création 2024
  const base = ch.abilities?.base || {};
  const method = ch.abilities?.method || 'standard';
  if (!ABS.every((ab) => Number.isInteger(Number(base[ab])) && base[ab] !== '' && base[ab] !== null && base[ab] !== undefined)) E(errors, 'abilities-missing', 'Indique les six valeurs de caractéristique.', 'Enter all six ability scores.');
  else if (method === 'standard') {
    if (ABS.map((ab) => Number(base[ab])).sort((x, y) => y - x).join() !== STANDARD_ARRAY.join()) E(errors, 'standard-array', 'Tableau standard : utilise une fois chacune des valeurs 15, 14, 13, 12, 10 et 8.', 'Standard Array: use each of 15, 14, 13, 12, 10 and 8 once.');
  } else if (method === 'pointbuy') {
    const cost = pointBuyCost(base);
    if (cost === null) E(errors, 'point-buy-range', 'Achat de points : chaque valeur va de 8 à 15.', 'Point Cost: each score must be between 8 and 15.');
    else if (cost > POINT_BUY.budget) E(errors, 'point-buy-budget', `Achat de points : ${cost} points dépensés sur 27.`, `Point Cost: ${cost} of 27 points spent.`, { cost });
    else if (cost < POINT_BUY.budget) E(warnings, 'point-buy-left', `Achat de points : il te reste ${POINT_BUY.budget - cost} points.`, `Point Cost: ${POINT_BUY.budget - cost} points left.`, { left: POINT_BUY.budget - cost });
  } else if (method === 'random' || method === 'manual') {
    if (!ABS.every((ab) => Number(base[ab]) >= 3 && Number(base[ab]) <= 18)) E(errors, 'random-range', 'Tirage (4d6, on garde les trois meilleurs) : chaque valeur va de 3 à 18.', 'Random Generation (4d6, keep the highest three): each score must be between 3 and 18.');
    if (method === 'manual') E(warnings, 'abilities-manual', 'Valeurs saisies librement : vérifie la méthode avec le MJ.', 'Scores entered freely: check the method with the GM.');
  } else E(errors, 'abilities-method', 'Méthode de caractéristiques inconnue.', 'Unknown ability score method.');
  const need = classicNeeds(catalog, ch);
  if (sp) checkIncrease(need.asi.species, ch.increases?.species, { fr: `Espèce ${sp.fr || sp.en}`, en: `${sp.en} species` }, errors);
  if (bg?.asi) checkIncrease(bg.asi, ch.increases?.background, { fr: `Historique ${bg.fr || bg.en}`, en: `${bg.en} background` }, errors);
  else if (Object.keys(ch.increases?.background || {}).length) E(errors, 'background-asi', 'Cet historique ne donne pas d’augmentation de caractéristique dans cette version.', 'This background gives no ability score increase in this rules version.');
  // compétences
  const skills = ch.skills || {};
  const pickN = (list, rule, code, label) => {
    const v = arr(list).map(slug);
    if (v.length !== (rule?.n || 0) || new Set(v).size !== v.length || !v.every((x) => (rule?.from || []).includes(x))) E(errors, code, `${label.fr} : choisis ${rule?.n || 0} compétence(s) différente(s) dans sa liste.`, `${label.en}: choose ${rule?.n || 0} different skill(s) from its list.`, { n: rule?.n || 0 });
    return v;
  };
  const taken = [];
  if (c) taken.push(...pickN(skills.class, need.skills.class, 'class-skills', { fr: c.fr || c.en, en: c.en }));
  if (bg) taken.push(...(bg.skills?.fixed || []), ...pickN(skills.background, need.skills.background, 'background-skills', { fr: `Historique ${bg.fr || bg.en}`, en: `${bg.en} background` }));
  if (sp) taken.push(...(sp.skills?.fixed || []), ...pickN(skills.species, need.skills.species, 'species-skills', { fr: `Espèce ${sp.fr || sp.en}`, en: `${sp.en} species` }));
  const dup = taken.filter((x, i) => taken.indexOf(x) !== i);
  if (dup.length) E(warnings, 'skill-duplicate', `Compétence donnée deux fois : ${uniq(dup).join(', ')} (choisis-en une autre).`, `Skill granted twice: ${uniq(dup).join(', ')} (choose another one).`);
  // outils
  for (const [k, label] of /** @type {[string, { fr: string, en: string }][]} */ ([['class', { fr: c?.fr || c?.en, en: c?.en }], ['background', { fr: `Historique ${bg?.fr || bg?.en}`, en: `${bg?.en} background` }]])) {
    const rule = need.tools[k];
    if (!rule) continue;
    const v = arr(ch.tools?.[k]).map(slug);
    if (v.length !== rule.n || new Set(v).size !== v.length || !v.every((x) => rule.from.includes(x))) E(errors, `${k}-tools`, `${label.fr} : choisis ${rule.n} outil(s) dans sa liste.`, `${label.en}: choose ${rule.n} tool(s) from its list.`, { n: rule.n });
  }
  // langues
  const langs = arr(ch.languages).map(str).filter(Boolean);
  if (langs.length > need.languages.n || new Set(langs).size !== langs.length || !langs.every((l) => CLASSIC_LANGUAGES.includes(l)) || langs.some((l) => need.languages.fixed.includes(l))) {
    E(errors, 'languages', `Langues : ${need.languages.n} au choix, différentes de celles déjà connues.`, `Languages: ${need.languages.n} of your choice, different from those already known.`, { n: need.languages.n });
  } else if (langs.length < need.languages.n) E(warnings, 'languages-left', `Langues : il en reste ${need.languages.n - langs.length} à choisir.`, `Languages: ${need.languages.n - langs.length} left to choose.`);
  // équipement : une option par ligne, ou l'or du texte
  if (c) {
    const eq = ch.equipment || {};
    if (eq.gold) { if (!need.equipment.gold) E(errors, 'equipment-gold', 'Cette classe ne propose pas d’or à la place de son équipement.', 'This class offers no gold instead of its equipment.'); }
    else need.equipment.lines.forEach((line, i) => { const k = Number(arr(eq.lines)[i] ?? 0); if (!Number.isInteger(k) || k < 0 || k >= line.options.length) E(errors, 'equipment-option', `Équipement : option inconnue (ligne ${i + 1}).`, `Equipment: unknown option (line ${i + 1}).`); });
  }
  // sous-classe au niveau 1 (domaine du clerc, origine de l'ensorceleur, patron de l'occultiste en 2014)
  if (need.subclass) { if (!need.subclass.some((x) => x.id === ch.subclass)) E(errors, 'subclass-missing', `${c.fr || c.en} : choisis ${c.subclassName ? c.subclassName.en : 'une sous-classe'} dès le niveau 1.`, `${c.en}: choose a ${c.subclassName ? c.subclassName.en : 'subclass'} at level 1.`); }
  else if (ch.subclass) E(errors, 'subclass-not-now', 'Pas de sous-classe au niveau 1 pour cette classe.', 'No subclass at level 1 for this class.');
  // sorts : liste de la version, niveau, nombres de la table
  const sp1 = need.spells;
  const lib = new Map(arr(opts.spells).map((r) => [r.id, r]));
  const onList = (r) => !!r && (sp1.list === '*' || (Array.isArray(r.cls) && r.cls.includes(sp1.list)));
  const checkSpells = (ids, lvl0, max, code, fr, en) => {
    const v = arr(ids).map(str);
    if (new Set(v).size !== v.length || v.length > max) { E(errors, code, `${fr} : ${max} au plus, sans doublon.`, `${en}: ${max} at most, no duplicates.`, { max }); return; }
    for (const id of v) {
      const r = lib.get(id);
      if (!r || !onList(r) || (lvl0 ? r.lvl !== 0 : r.lvl < 1 || r.lvl > sp1.maxLevel)) { E(errors, `${code}-list`, `${fr} : « ${id} » n’est pas sur la liste de la classe à ce niveau.`, `${en}: "${id}" isn't on the class list at this level.`); return; }
    }
    if (v.length < max) E(warnings, `${code}-left`, `${fr} : il en reste ${max - v.length} à choisir.`, `${en}: ${max - v.length} left to choose.`);
  };
  if (sp1) {
    if (lib.size) {
      checkSpells(ch.cantrips, true, sp1.cantrips, 'cantrips', 'Sorts mineurs', 'Cantrips');
      if (c.spellbook) {
        checkSpells(ch.spellbook, false, sp1.spellbook, 'spellbook', 'Grimoire', 'Spellbook');
        const prepMax = tableSpells(c, 1, classicAbilities(catalog, ch));
        const pv = arr(ch.spells).map(str);
        if (pv.length > prepMax || pv.some((id) => !arr(ch.spellbook).includes(id))) E(errors, 'spells', `Sorts préparés : ${prepMax} au plus, pris dans le grimoire.`, `Prepared spells: ${prepMax} at most, from the spellbook.`, { max: prepMax });
      } else checkSpells(ch.spells, false, c.known ? sp1.spells : tableSpells(c, 1, classicAbilities(catalog, ch)), 'spells', 'Sorts', 'Spells');
    } else if (arr(ch.cantrips).length || arr(ch.spells).length || arr(ch.spellbook).length) E(errors, 'spells-unchecked', 'Sorts : liste de la version indisponible.', 'Spells: rules version list unavailable.');
    if (sp1.list === '*') E(warnings, 'spell-list-free', 'Cette classe n’a pas de liste de sorts dans les données de la version : choix libre, à vérifier avec le MJ.', "This class has no spell list in the rules version's data: free choice, check with the GM.");
  } else if (arr(ch.cantrips).length || arr(ch.spells).length || arr(ch.spellbook).length) E(errors, 'spells-not-now', 'Pas de sorts au niveau 1 pour cette classe.', 'No spells at level 1 for this class.');
  return { ok: !errors.length, errors, warnings };
}

// objets d'un texte d'équipement → inventaire en objets v2 du sac (comme la création 2024) : armes du moteur avec leur profil
// (sans botte d'arme : règle de 2024), armure et bouclier reconnus, équipés (la première armure seulement) ; sacs détaillés
function addEquipment(inv, gear, text) {
  for (const { qty, name } of equipmentItems(text)) {
    const n = norm(name);
    const pack = Object.values(PACKS).find((p) => norm(p.en) === n || norm(p.en).replace(/'s /, 's ') === n.replace(/'s /, 's '));
    if (pack) { for (const [id, k] of pack.items) put(inv, id, k * qty); continue; }
    const w = srdWeapon(name) || (qty > 1 ? srdWeapon(name.replace(/s$/, '')) : null);
    if (w) {
      put(inv, null, qty, { name: w.fr, nameEn: w.en, cat: 'weapon', equipped: true,
        weapon: { srd: w.id, die: w.die, ...(w.versatile ? { versatile: w.versatile } : {}), dmgType: w.type, props: [...w.props], category: w.cat, kind: w.kind, ...(w.range ? { range: w.range } : {}) } });
      continue;
    }
    const a = srdArmor(name) || srdArmor(name.replace(/ armor$/i, ''));
    if (a && a.type === 'shield') { put(inv, null, qty, { name: a.fr, nameEn: a.en, cat: 'armor', armor: { srd: a.id, type: 'shield', base: a.base }, equipped: !gear.shield }); gear.shield = true; continue; }
    if (a && a.type) {
      put(inv, null, qty, { name: a.fr, nameEn: a.en, cat: 'armor', armor: { srd: a.id, type: a.type, base: a.base, ...(a.str ? { str: a.str } : {}), ...(a.stealth ? { stealth: true } : {}) }, equipped: !gear.armor });
      gear.armor = true;
      continue;
    }
    const tool = Object.keys(TOOLS).find((id) => norm(TOOLS[id].en) === n);
    if (tool) { put(inv, tool, qty); continue; }
    const item = Object.keys(ITEMS).find((id) => norm(ITEMS[id].en) === n || norm(ITEMS[id].en) === n.replace(/s$/, ''));
    if (item) { put(inv, item, qty); continue; }
    put(inv, null, qty, { name, nameEn: name, cat: 'misc' }); // objet du texte sans fiche dans le moteur (« deux armes courantes ») : gardé tel quel, à préciser avec le MJ
  }
}
function put(inv, id, qty, raw = null) {
  const it = id ? ITEMS[id] : null;
  const o = it ? { name: it.fr, nameEn: it.en, cat: it.cat, ...(it.tracked ? { tracked: true } : {}), ...(it.gp !== undefined ? { value: it.gp } : {}) } : raw;
  if (!o) return;
  const ex = inv.find((x) => x.nameEn === o.nameEn);
  if (ex) { ex.qty += qty; return; }
  inv.push({ ...o, qty });
}

/** Fiche complète d'une création classique validée : { sheet, warnings }. opts : { lang, spells, now, force }. */
export function buildClassicCharacter(catalog, choices = {}, opts = {}) {
  const v = validateClassicCreation(catalog, choices, opts);
  if (!v.ok && !opts.force) {
    const e = /** @type {RuleError & { errors?: any[] }} */ (new RuleError(v.errors.map((x) => (opts.lang === 'en' ? x.en : x.fr)).join(' '), 'creation-invalid'));
    e.errors = v.errors;
    throw e;
  }
  const ch = choices;
  const { c, sp, bg } = classicPick(catalog, ch);
  const ruleset = catalog.ruleset;
  const abilities = classicAbilities(catalog, ch);
  const skills = {};
  const prof = (k) => { if (CLASSIC_SKILLS.includes(k)) skills[sheetSkillId(k)] = 1; };
  [...arr(ch.skills?.class), ...(bg?.skills?.fixed || []), ...arr(ch.skills?.background), ...(sp?.skills?.fixed || []), ...arr(ch.skills?.species)].map(slug).forEach(prof);
  const tools = [];
  const addTool = (id) => { const t = toolEntry(id); if (t && !tools.some((x) => x.id === id)) tools.push(t); };
  [...(c?.tools?.fixed || []), ...arr(ch.tools?.class), ...(bg?.tools?.fixed || []), ...arr(ch.tools?.background)].map(slug).forEach(addTool);
  const languages = uniq([...(sp?.languages?.fixed || []), ...(bg?.languages?.fixed || []), ...arr(ch.languages).map(str).filter(Boolean)]);
  // équipement : options choisies de la classe (ou son or), puis celui de l'historique
  const inventory = [], gear = {};
  let gp = bg?.gp || 0;
  const eq = ch.equipment || {};
  if (c) {
    if (eq.gold && c.equipment?.gold) gp += c.equipment.gold;
    else c.equipment?.lines?.forEach((line, i) => { const k = Number(arr(eq.lines)[i] ?? 0); addEquipment(inventory, gear, line.options[k] ?? line.options[0]); });
  }
  for (const { qty, name } of bg?.equipment || []) addEquipment(inventory, gear, `${qty} ${name}`);
  const rules = rulesSnapshot(ruleset, [c], sp);
  const sheet = newSheet({
    name: str(ch.name) || (opts.lang === 'en' ? 'Unnamed' : 'Sans nom'), player: ch.player, ruleset, rules, species: sp?.id || '', size: sp?.size || 'Medium', speed: sp?.speed || 30,
    vision: sp?.darkvision ? `Darkvision ${sp.darkvision} ft.` : '', background: bg ? bg.en : str(ch.backgroundName), alignment: ch.alignment, notes: ch.notes,
    classes: c ? [{ id: c.id, level: 1, subclass: c.subclassLevel === 1 ? ch.subclass || '' : '' }] : [], abilities, skills, tools, languages, inventory, weapons: [],
    money: { gp },
  }, { lang: opts.lang });
  // sorts du niveau 1 (fiches de la version) : après newSheet, qui inscrit les définitions de la fiche
  const lib = new Map(arr(opts.spells).map((r) => [r.id, r]));
  const rec = (id, lvl) => lib.get(id) || { id, name: id, nameEn: id, level: lvl };
  const spells = [];
  if (c?.caster) {
    for (const id of arr(ch.cantrips)) spells.push(spellEntry(rec(id, 0), { classId: c.id, source: 'class' }));
    if (c.spellbook) for (const id of arr(ch.spellbook)) spells.push(spellEntry(rec(id, 1), { classId: c.id, book: true, prepared: arr(ch.spells).includes(id), source: 'class' }));
    else for (const id of arr(ch.spells)) spells.push(spellEntry(rec(id, 1), { classId: c.id, prepared: true, source: 'class' }));
  }
  sheet.spells = spells.filter(Boolean);
  sheet.build = {
    origin: { ruleset, species: sp?.id || null, background: bg?.id || null, increases: { species: { ...(ch.increases?.species || {}) }, background: { ...(ch.increases?.background || {}) } },
      method: ch.abilities?.method || 'standard', base: { ...(ch.abilities?.base || {}) }, equipment: eq.gold ? { gold: true } : { lines: arr(eq.lines).map(Number) } },
    options: {}, feats: {},
    proficiencies: { weapons: c?.training?.weapons || [], armor: c?.training?.armor || [] },
    // ce que les données décrivent sans chiffre exploitable : listé « à appliquer à la main » sur la fiche
    classicManual: [...(bg?.features || []), ...(bg?.unknownSkills?.length ? [[`Skills: ${bg.unknownSkills.join(', ')}`, `Compétences : ${bg.unknownSkills.join(', ')}`]] : []),
      ...(c?.tools?.choose === 0 && c?.tools?.text && !c.tools.fixed.length && !/^none/i.test(c.tools.text) ? [[`Tools: ${c.tools.text}`, `Outils : ${c.tools.text}`]] : [])],
    levels: [{ level: 1, classId: c?.id || null, classLevel: 1, hp: sheet.hp.max, created: true, at: opts.now || new Date().toISOString() }],
  };
  return { sheet, warnings: v.warnings };
}
