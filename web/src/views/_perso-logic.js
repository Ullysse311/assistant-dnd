/* Chantier G2 « Personnage : sorts, création, montée de niveau, XP » : logique pure (sans DOM), testée sous Node
   (test/web/perso.test.js). Les vues sont dans sorts.js, _perso-creation.js et _perso-niveau.js.
   Règle d'or : rien n'est inventé. Les effets des sorts restent du texte ; les « conseils pour débuter » sont des textes
   d'aide (ou les recommandations que le SRD fait lui-même), jamais des règles ; tout passe par le moteur (shared/rules). */
import {
  normSpells, normalizeSheet, derive, spellStatus, alwaysPrepared, castOptions, spellEntry, classSpellList, speciesSpells,
  SPELLCASTING, XP_THRESHOLDS, srdWeapon, srdArmor, buildCharacter, STANDARD_ARRAY, POINT_BUY, pointBuyCost, BONUS_CANTRIPS,
  getClass, apply as applyRule, sheetSkillId, SKILLS, FEATS, spellcastingOf, subclassDef, withMaison, isMaisonId,
} from '../../../shared/rules/index.js';

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, "'").trim();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ------------------------------------------------------------ progression : XP ou jalons (réglage de campagne posé par H)
/** Mode de progression de la campagne : 'xp' (par défaut) ou 'milestones' (settings.progression). */
export const progressionMode = (campaign) => (campaign?.settings?.progression === 'milestones' ? 'milestones' : 'xp');
/**
 * Affichage de l'XP d'une fiche (derive().xp) : { total, level, from (seuil du niveau actuel), next (seuil suivant ou null),
 * toNext, pct (0-100, vers le prochain seuil), available (montée de niveau disponible par l'XP), max (niveau 20) }.
 * En jalons, `available` est toujours faux : c'est le MJ qui annonce les niveaux.
 */
export function xpView(d, mode = 'xp') {
  const x = d?.xp || {};
  const level = clamp(Number(d?.level) || 1, 1, 20);
  const total = Math.max(0, Number(x.total) || 0);
  const from = XP_THRESHOLDS[level];
  const next = level >= 20 ? null : XP_THRESHOLDS[level + 1];
  const pct = next === null ? 100 : clamp(Math.floor((100 * (total - from)) / Math.max(1, next - from)), 0, 100);
  return { total, level, from, next, toNext: next === null ? 0 : Math.max(0, next - total), pct, available: mode === 'xp' && level < 20 && total >= (next ?? Infinity), max: level >= 20, mode };
}

// ------------------------------------------------------------ fiches de sort : champs en français
// Les données SRD sont en anglais (temps d'incantation, portée, durée) ; le texte des sorts reste en anglais (lang="en")
// tant que le SRD français officiel n'est pas intégré. Les termes de jeu passent par tt(en, fr) (réglage du joueur).
const CT_LONG = {
  'Reaction, which you take when you see a creature within 60 feet of yourself casting a spell with Verbal, Somatic, or Material components': ['Reaction', 'Réaction', 'quand tu vois une créature à 18 m ou moins lancer un sort à composantes verbales, somatiques ou matérielles'],
  'Bonus Action, which you take immediately after hitting a target with a Melee weapon or an Unarmed Strike': ['Bonus Action', 'Action bonus', 'juste après avoir touché une cible avec une arme de corps à corps ou une frappe à mains nues'],
  'Bonus Action, which you take immediately after hitting a creature with a weapon': ['Bonus Action', 'Action bonus', 'juste après avoir touché une créature avec une arme'],
  'Bonus Action, which you take immediately after hitting a creature with a Melee weapon or an Unarmed Strike': ['Bonus Action', 'Action bonus', 'juste après avoir touché une créature avec une arme de corps à corps ou une frappe à mains nues'],
  'Reaction, which you take when you or a creature you can see within 60 feet of you falls': ['Reaction', 'Réaction', 'quand toi ou une créature que tu vois à 18 m ou moins tombe'],
  'Reaction, which you take in response to taking damage from a creature that you can see within 60 feet of yourself': ['Reaction', 'Réaction', 'quand une créature que tu vois à 18 m ou moins t’inflige des dégâts'],
  'Reaction, which you take when you are hit by an attack roll or targeted by the Magic Missile spell': ['Reaction', 'Réaction', 'quand un jet d’attaque te touche ou que le sort Magic Missile (Projectile magique) te cible'],
};
const UNITS_FR = { minute: ['minute', 'minutes'], hour: ['heure', 'heures'], day: ['jour', 'jours'], round: ['round', 'rounds'] };
const unitFr = (n, u) => { const k = u.replace(/s$/, '').toLowerCase(); const w = UNITS_FR[k]; return w ? `${n} ${Number(n) > 1 ? w[1] : w[0]}` : `${n} ${u}`; };
/** « 90 feet » → « 27 m » ; « 1 mile » → « 1,5 km » (1 pied = 0,3 m comme ailleurs dans l'appli ; 1 mile = 1,5 km). */
export function distanceFr(s) {
  const m = /^(\d+(?:\.\d+)?)\s*(feet|foot|ft\.?|miles?)$/i.exec(String(s || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (/^mile/i.test(m[2])) return `${String(Math.round(n * 1.5 * 10) / 10).replace('.', ',')} km`;
  return `${String(Math.round(n * 0.3 * 10) / 10).replace('.', ',')} m`;
}
/** Temps d'incantation. tt(en, fr) : terme de jeu au format du joueur. */
export function castTimeText(ct, lang = 'fr', tt = (en, fr) => fr) {
  const s = String(ct || '').trim();
  if (!s) return '';
  if (lang === 'en') return s;
  if (CT_LONG[s]) { const [en, fr, rest] = CT_LONG[s]; return `${tt(en, fr)}, ${rest}`; }
  if (s === 'Action') return tt('Action', 'Action');
  if (s === 'Bonus Action') return tt('Bonus Action', 'Action bonus');
  if (s === 'Reaction') return tt('Reaction', 'Réaction');
  if (s === 'Action (Overgrowth) or 8 hours (Enrichment)') return `${tt('Action', 'Action')} (Surcroissance) ou 8 heures (Enrichissement)`;
  const m = /^(\d+)\s+(minutes?|hours?)$/i.exec(s);
  return m ? unitFr(m[1], m[2]) : s;
}
/** Portée. */
export function rangeText(r, lang = 'fr', tt = (en, fr) => fr) {
  const s = String(r || '').trim();
  if (!s || lang === 'en') return s;
  const fixed = { Self: ['Self', 'Personnelle'], Touch: ['Touch', 'Contact'], Sight: ['Sight', 'Vue'], Special: ['Special', 'Spéciale'], Unlimited: ['Unlimited', 'Illimitée'] }[s];
  if (fixed) return tt(fixed[0], fixed[1]);
  return distanceFr(s) || s;
}
/** Durée (« up to 1 minute » → « jusqu’à 1 minute »). */
export function durationText(du, lang = 'fr') {
  const s = String(du || '').trim();
  if (!s || lang === 'en') return s;
  const fixed = { Instantaneous: 'Instantanée', 'Until dispelled': 'Jusqu’à dissipation', 'Until dispelled or triggered': 'Jusqu’à dissipation ou déclenchement', Special: 'Spéciale' }[s];
  if (fixed) return fixed;
  const m = /^(up to\s+)?(\d+)\s+(minutes?|hours?|days?|rounds?)$/i.exec(s);
  if (m) return `${m[1] ? 'jusqu’à ' : ''}${unitFr(m[2], m[3])}`;
  return s;
}
/** Composantes « V S M » → « V, S, M ». */
export const componentsText = (c) => String(c || '').trim().split(/[\s,]+/).filter(Boolean).join(', ');

// ------------------------------------------------------------ sorts : modèle d'affichage, recherche, filtres
/**
 * Modèle d'affichage d'un sort, depuis une fiche SRD (srd-sorts.json) et/ou une entrée de la fiche :
 * { id, en, fr, level, conc, ritual, school, schoolFr, ct, rng, cmp, mat, dur, d, hl, lists, entry? }.
 */
export function spellVm(rec, entry = null) {
  const r = rec || {};
  const e = entry || {};
  return {
    id: e.id || r.id, en: r.n || e.nameEn || e.name || r.id, fr: r.fr || e.name || e.nameEn || r.n || '',
    level: Number(r.lvl ?? e.level ?? 0), conc: !!(r.conc ?? e.conc), ritual: !!(r.rit ?? e.ritual),
    school: r.sch || e.school || '', schoolFr: r.schfr || e.schoolFr || '', ct: r.ct || e.ct || '', rng: r.rng || e.range || '', cmp: r.cmp || e.cmp || '',
    mat: r.mat || '', dur: r.dur || e.dur || '', d: r.d || '', hl: r.hl || '', lists: r.cls || e.lists || [], ...(entry ? { entry } : {}), srd: !!rec,
    ...(r.vf ? { vf: r.vf } : {}), // 4.0 : textes officiels du SRD français (lecteur en français)
    ...(r.ven ? { ven: r.ven } : {}), // 4.2 : traduction anglaise d'un sort maison écrit en français
  };
}
/** Filtre une liste de modèles : { q (nom FR ou EN, sans accents), level ('all' | 'cantrip' | 1…9), conc, ritual }. */
export function filterSpells(list, f = {}) {
  const q = fold(f.q);
  const lv = f.level === undefined || f.level === null || f.level === '' || f.level === 'all' ? null : f.level === 'cantrip' ? 0 : Number(f.level);
  return (list || []).filter((s) => (!q || fold(s.en).includes(q) || fold(s.fr).includes(q) || fold(s.id).replace(/-/g, ' ').includes(q))
    && (lv === null || s.level === lv) && (!f.conc || s.conc) && (!f.ritual || s.ritual));
}
/** Tri : niveau puis nom dans la langue affichée. */
export const sortSpells = (list, lang = 'fr') => [...(list || [])].sort((a, b) => a.level - b.level || String(lang === 'en' ? a.en : a.fr || a.en).localeCompare(String(lang === 'en' ? b.en : b.fr || b.en), lang));

/**
 * Tout ce que « Mes sorts » affiche pour une fiche, à partir des données SRD (srd-sorts.json, facultatives) :
 * { d (derive), classes: [{ status (spellStatus), cantrips, prepared, always, book, known }], other: [sorts hors classe],
 *   missing: [fiches SRD des sorts toujours préparés ou d'espèce absents de la fiche (pour spellSync)],
 *   caster: bool (au moins une classe lanceuse ou un sort sur la fiche) }.
 * Chaque sort : spellVm + { cast: castOptions } ; un sort toujours préparé absent de la fiche est marqué `ghost` (lançable :
 * `cast` reçoit sa fiche SRD).
 */
export function spellBookModel(sheet, srd = []) {
  const n = normalizeSheet(sheet);
  const d = derive(sheet);
  const lib = new Map((srd || []).map((r) => [r.id, r]));
  const entries = normSpells(n.spells);
  const status = spellStatus(n, { derived: d });
  const always = alwaysPrepared(n); // P1 (audit perf.) : une fois par rendu, passé à castOptions pour chaque sort
  const origin = n.build?.origin || {};
  const species = speciesSpells(n.species, origin, n.level).filter((x) => !entries.some((e) => e.id === x.id && !e.classId));
  const vm = (e) => { const v = spellVm(lib.get(e.id), e); v.cast = castOptions(n, e, { always }); return v; };
  const missing = [];
  const ghost = (id, classId, extra) => {
    const rec = lib.get(id);
    if (!rec) return null;
    missing.push(rec);
    const e = spellEntry(rec, { classId, always: true, ...extra });
    const v = spellVm(rec, e);
    v.cast = castOptions(n, e, { always });
    v.ghost = true;
    return v;
  };
  const classes = status.map((st) => {
    const mine = entries.filter((e) => e.classId === st.classId);
    const alw = new Set(st.always);
    const cantrips = mine.filter((e) => e.level === 0).map(vm);
    // Arcanum mystique (N7) : prêt à lancer (une fois sans emplacement), sans être « préparé »
    const ready = (e) => e.prepared || e.always || alw.has(e.id) || e.feature === 'mystic-arcanum';
    const prepared = mine.filter((e) => e.level > 0 && ready(e)).map(vm);
    const ghosts = always.filter((a) => a.classId === st.classId && !mine.some((e) => e.id === a.id)).map((a) => ghost(a.id, st.classId, { source: a.source, free: a.free })).filter(Boolean);
    const book = mine.filter((e) => e.level > 0 && !ready(e) && e.book).map(vm);
    const known = mine.filter((e) => e.level > 0 && !ready(e) && !e.book).map(vm);
    return { status: st, cantrips: [...cantrips, ...ghosts.filter((g) => g.level === 0)], prepared: [...prepared, ...ghosts.filter((g) => g.level > 0)], always: ghosts, book, known };
  });
  const other = entries.filter((e) => !e.classId || !status.some((st) => st.classId === e.classId)).map(vm);
  for (const x of species) { const g = ghost(x.id, null, { source: 'species' }); if (g) other.push(g); }
  return { d, n, classes, other, missing, caster: classes.length > 0 || other.length > 0 };
}
/** Fiches SRD à passer à spellSync (seulement celles qui manquent : la requête reste petite). */
export function syncExtract(sheet, srd = []) {
  const n = normalizeSheet(sheet);
  const lib = new Map((srd || []).map((r) => [r.id, r]));
  const ids = new Set([...alwaysPrepared({ ...n, spells: normSpells(n.spells).filter((x) => !x.auto) }).map((x) => x.id),
    ...speciesSpells(n.species, n.build?.origin || {}, n.level).map((x) => x.id)]);
  return [...ids].map((id) => lib.get(id)).filter(Boolean);
}
/**
 * 4.0.2 : fiches SRD des seuls sorts toujours préparés ou d'espèce ABSENTS de la fiche (syncExtract rend aussi ceux qui y
 * sont déjà, ce qui sert à retirer ceux qui ne sont plus dus). Vide : rien à recopier, aucune action à envoyer.
 */
export function syncMissing(sheet, srd = []) {
  const n = normalizeSheet(sheet);
  const mine = normSpells(n.spells);
  const has = (id, classId) => mine.some((e) => e.id === id && (e.classId || '') === (classId || ''));
  const want = [...alwaysPrepared({ ...n, spells: mine.filter((x) => !x.auto) }), ...speciesSpells(n.species, n.build?.origin || {}, n.level).map((x) => ({ id: x.id, classId: null }))];
  const lib = new Map((srd || []).map((r) => [r.id, r]));
  return [...new Set(want.filter((w) => !has(w.id, w.classId)).map((w) => w.id))].map((id) => lib.get(id)).filter(Boolean);
}
/** Le sort de la liste SRD est-il déjà sur la fiche pour cette classe ? */
export const onSheet = (sheet, id, classId) => normSpells(sheet?.spells).some((e) => e.id === id && (e.classId || '') === (classId || ''));
/**
 * Liste de classe pour « Ajouter » : fiches SRD de la classe jusqu'au niveau préparable (et les sorts mineurs des options
 * de classe : Thaumaturge, Guerrier béni…), en modèles d'affichage marqués `owned` s'ils sont déjà sur la fiche.
 */
export function classAddList(sheet, classId, srd = []) {
  const n = normalizeSheet(sheet);
  const e = (n.classes || []).find((x) => x.id === classId);
  if (!e || !spellcastingOf(classId)) return []; // 2.10 (T4) : classe classique comprise (liste de sa version)
  const base = classSpellList(classId, srd, { level: e.level });
  const extra = Object.entries(n.build?.options || {}).map(([k, v]) => BONUS_CANTRIPS[`${k}:${v}`]).filter((b) => b && b.classId === classId).map((b) => b.list);
  const more = extra.length ? (srd || []).filter((r) => r.lvl === 0 && r.cls?.some((c) => extra.includes(c)) && !base.includes(r)) : [];
  const mine = normSpells(n.spells);
  return [...base, ...more].map((r) => ({ ...spellVm(r), owned: mine.some((x) => x.id === r.id && x.classId === classId) }));
}
/**
 * Façons de lancer un sort (pour la feuille « Lancer ») : [{ key, args, level, kind: 'slot'|'pact'|'ritual'|'free', left?, resource? }].
 * key est stable (« slot-3 », « pact », « ritual », « free-<ressource> »).
 */
export function castWays(sheet, v) {
  if (!v?.cast) return [];
  const n = normalizeSheet(sheet);
  const out = [];
  // sort pas préparé (grimoire du magicien) : seulement en rituel, jamais avec un emplacement
  if (v.cast.reason === 'not-prepared') return v.cast.ritual ? [{ key: 'ritual', kind: 'ritual', level: v.level, args: { ritual: true } }] : [];
  // Maîtrise des sorts (magicien 18) : à volonté au plus bas niveau
  if (v.cast.atWill) out.push({ key: 'atwill', kind: 'atwill', level: v.level, args: { atWill: true } });
  for (const id of v.cast.free || []) out.push({ key: `free-${id}`, kind: 'free', resource: id, left: (n.resources[id]?.max || 0) - (n.resources[id]?.used || 0), args: { free: id } });
  for (const l of v.cast.levels || []) {
    const s = n.slots?.[l] || {};
    out.push({ key: `slot-${l}`, kind: 'slot', level: l, left: (s.max || 0) + (s.extra || 0) - (s.used || 0), args: { level: l } });
  }
  if (v.cast.pact !== null && v.cast.pact !== undefined) out.push({ key: 'pact', kind: 'pact', level: v.cast.pact, left: (n.pactSlots?.max || 0) - (n.pactSlots?.used || 0), args: { pact: true } });
  if (v.cast.ritual) out.push({ key: 'ritual', kind: 'ritual', level: v.level, args: { ritual: true } });
  return out;
}

// ------------------------------------------------------------ création guidée
/** Étapes de la création guidée (les sorts seulement pour un lanceur ou un don d'Initié à la magie). */
export function creationSteps(st) {
  const feat = needsMagicInitiate(st);
  return ['species', 'background', 'class', 'abilities', 'equipment', ...(SPELLCASTING[st?.classId] || feat.length ? ['spells'] : []), 'finish'];
}
/** Initié à la magie à choisir : [{ where: 'background' | 'versatile', list }]. */
export function needsMagicInitiate(st) {
  const out = [];
  const bgFeat = { acolyte: 'cleric', sage: 'wizard' }[st?.background];
  if (bgFeat) out.push({ where: 'background', list: bgFeat });
  if (st?.species === 'human' && st?.origin?.versatileFeat === 'magic-initiate') out.push({ where: 'versatile', list: st?.versatile?.list || '' });
  return out;
}
/** Étape où se corrige une erreur de validateCreation (code + where). */
export function stepOfError(e) {
  const c = e?.code || '';
  if (c === 'name-missing' || c === 'languages' || c === 'class-language') return 'finish';
  if (c.startsWith('species') || (c === 'skilled-choices' && e?.params?.where === 'versatile')) return 'species';
  if (c.startsWith('magic-initiate')) return 'spells';
  if (c === 'background-tool' || c === 'background-missing' || c === 'background-custom' || c === 'skilled-choices') return 'background';
  if (['standard-array', 'point-buy-range', 'point-buy-budget', 'point-buy-left', 'random-range', 'abilities-missing', 'abilities-method', 'abilities-manual', 'background-bonus', 'ability-over-20'].includes(c)) return 'abilities';
  if (c.startsWith('equipment') || c === 'class-equipment') return 'equipment';
  if (['cantrips-count', 'prepared-count', 'spellbook-count', 'spell-unknown', 'spell-not-allowed', 'prepared-not-in-book'].includes(c)) return 'spells';
  return 'class';
}
/** Choix de création (forme de validateCreation/buildCharacter) depuis l'état de l'assistant. */
export function choicesFromState(st) {
  const s = st || {};
  const bg = s.background === '__custom' ? String(s.customBackground || '').trim() : s.background;
  return {
    name: String(s.name || '').trim(), species: s.species, origin: { ...(s.origin || {}) }, background: bg,
    backgroundBonus: Object.fromEntries(Object.entries(s.bonus || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])),
    ...(s.backgroundTool ? { backgroundTool: s.backgroundTool } : {}),
    classId: s.classId, skills: [...(s.skills || [])], ...(s.tools?.length ? { tools: [...s.tools] } : {}),
    abilities: { method: s.method || 'standard', base: { ...(s.base || {}) } },
    equipment: { class: s.eqClass || 'A', background: s.eqBg || 'A', ...(s.instrument ? { instrument: s.instrument } : {}), ...(s.holySymbol ? { holySymbol: s.holySymbol } : {}), ...(s.monkTool ? { tool: s.monkTool } : {}) },
    cantrips: [...(s.cantrips || [])], spells: [...(s.spells || [])], ...(SPELLCASTING[s.classId]?.spellbook ? { spellbook: [...(s.spellbook || [])] } : {}),
    ...(s.feat ? { feat: { ...s.feat } } : {}), ...(s.versatile ? { versatile: { ...s.versatile } } : {}),
    ...(s.options && Object.keys(s.options).length ? { options: { ...s.options } } : {}), ...(s.fightingStyle ? { fightingStyle: s.fightingStyle } : {}),
    languages: [...(s.languages || [])], ...(s.alignment ? { alignment: s.alignment } : {}),
    // choix du niveau 1 des aptitudes de classe (N3) : Expertise et langue du roublard, bottes d'arme, invocation
    ...(s.expertise?.length ? { expertise: [...s.expertise] } : {}), ...(s.classLanguages?.length ? { classLanguages: [...s.classLanguages] } : {}),
    ...(s.masteries?.length ? { masteries: [...s.masteries] } : {}), ...(String(s.invocation || '').trim() ? { invocations: [String(s.invocation).trim()] } : {}),
    // notes de la fiche (passé du personnage mis en forme, texte libre)
    ...(String(s.notes || '').trim() ? { notes: String(s.notes).trim() } : {}),
  };
}
/** Achat de points : coût actuel (null si une valeur sort de 8 à 15), points restants, et si l'on peut monter/descendre une valeur. */
export function pointBuyState(base) {
  const cost = pointBuyCost(base);
  const left = cost === null ? null : POINT_BUY.budget - cost;
  const can = Object.fromEntries(ABS.map((ab) => {
    const v = Number(base?.[ab]) || 8;
    const up = v < POINT_BUY.max && left !== null && POINT_BUY.cost[v + 1] - POINT_BUY.cost[v] <= left;
    return [ab, { up, down: v > POINT_BUY.min }];
  }));
  return { cost, left, can };
}
/** Tableau standard : affecte une valeur à une caractéristique en échangeant avec celle qui l'avait (pas de doublon). */
export function assignStandard(base, ab, value) {
  const next = { ...base };
  const v = Number(value);
  const other = ABS.find((k) => k !== ab && Number(next[k]) === v);
  if (other) next[other] = next[ab];
  next[ab] = v;
  return next;
}
/**
 * Six valeurs (un tirage 4d6) réparties comme un modèle, par exemple le tableau standard conseillé pour la classe :
 * la plus haute va à la caractéristique la plus haute du modèle, et ainsi de suite (à égalité, dans l'ordre FOR → CHA).
 */
export function arrangeLike(values, template = {}) {
  const vals = [...(values || [])].map(Number).sort((a, b) => b - a);
  const order = [...ABS].sort((a, b) => (Number(template[b]) || 0) - (Number(template[a]) || 0) || ABS.indexOf(a) - ABS.indexOf(b));
  return Object.fromEntries(order.map((ab, i) => [ab, vals[i]]));
}
/** Valeurs de départ selon la méthode. */
export const startBase = (method) => {
  if (method === 'pointbuy') return Object.fromEntries(ABS.map((ab) => [ab, 8]));
  if (method === 'standard') return Object.fromEntries(ABS.map((ab, i) => [ab, STANDARD_ARRAY[i]]));
  return Object.fromEntries(ABS.map((ab) => [ab, 10]));
};
/** Un tirage de caractéristique : 4d6, on garde les trois meilleurs (SRD). rng(6) → 1…6. Renvoie { value, dice }. */
export function roll4d6(rng) {
  const dice = [rng(6), rng(6), rng(6), rng(6)];
  const kept = [...dice].sort((a, b) => b - a).slice(0, 3);
  return { value: kept.reduce((a, b) => a + b, 0), dice };
}
/**
 * Équipement de départ en objets v2 du sac : armes du SRD avec leur profil (dé, propriétés, botte), armure et bouclier
 * reconnus, tous équipés (l'arme équipée crée son attaque : pas de ligne d'attaque en double), poids des tables du SRD
 * (srd-equipement.json, facultatif). Modifie la fiche reçue (une copie neuve de buildCharacter).
 */
export function equipStartingGear(sheet, equipData = []) {
  const byName = new Map((equipData || []).map((x) => [fold(x.n), x]));
  for (const it of sheet.inventory || []) {
    const base = String(it.nameEn || '').replace(/\s*\(.*\)$/, '');
    const rec = byName.get(fold(base));
    if (rec && Number.isFinite(Number(rec.w)) && rec.w !== null && it.weight === undefined) {
      const per = /(\d+)\s+per purchase/i.exec(rec.d || '');
      it.weight = Math.round((Number(rec.w) / (per ? Number(per[1]) : 1)) * 100) / 100;
    }
    if (it.cat === 'weapon') {
      const w = srdWeapon(base);
      if (w) { it.weapon = { srd: w.id, die: w.die, ...(w.versatile ? { versatile: w.versatile } : {}), dmgType: w.type, props: [...w.props], category: w.cat, kind: w.kind, ...(w.range ? { range: w.range } : {}), mastery: w.mastery }; it.equipped = true; }
    } else if (it.cat === 'armor') {
      const a = srdArmor(base);
      if (a) { it.armor = { srd: a.id, type: a.type, base: a.base, ...(a.str ? { str: a.str } : {}), ...(a.stealth ? { stealth: true } : {}) }; it.equipped = true; }
    }
  }
  // l'armure et le bouclier sont maintenant des objets équipés du sac (un objet équipé l'emporte sur les champs 1.x)
  if ((sheet.inventory || []).some((x) => x.armor && x.armor.type !== 'shield' && x.equipped)) sheet.armor = null;
  if ((sheet.inventory || []).some((x) => x.armor && x.armor.type === 'shield' && x.equipped)) sheet.shield = 0;
  sheet.weapons = (sheet.weapons || []).filter((w) => !(sheet.inventory || []).some((x) => x.weapon && x.equipped && fold(x.nameEn) === fold(w.nameEn)));
  return sheet;
}
/**
 * Fiche finale de la création guidée : buildCharacter (sans lignes d'attaque : les armes sont des objets v2 équipés),
 * équipement converti, sorts toujours préparés et d'espèce recopiés (spellSync). Lève RuleError si les choix sont invalides.
 */
export function finalSheet(choices, { spells = [], equipment = [], lang = 'fr', now } = {}) {
  const { sheet, warnings } = buildCharacter(choices, { spells, lang, attacks: false, now });
  equipStartingGear(sheet, equipment);
  const extract = syncExtract(sheet, spells);
  let out = sheet;
  if (extract.length) { try { out = applyRule(sheet, 'spellSync', { spells: extract }, { lang, now }).sheet; } catch (e) { /* sans données : la fiche reste valable */ } }
  return { sheet: out, warnings };
}

// ------------------------------------------------------------ montée de niveau
/**
 * Contrôle des PV choisis (B-09) : { key, vars } d'un message à afficher, ou null si la saisie est valable.
 * method 'fixed' | 'roll' (résultat du dé saisi) | 'manual' (PV gagnés saisis).
 */
export function hpChoiceError(method, value, die) {
  if (method === 'fixed') return null;
  if (value === '' || value === null || value === undefined) return { key: method === 'roll' ? 'g2.lvl.err.rollEmpty' : 'g2.lvl.err.hpEmpty', vars: { die } };
  const v = Number(value);
  if (!Number.isInteger(v)) return { key: 'g2.lvl.err.integer', vars: {} };
  if (method === 'roll' && (v < 1 || v > die)) return { key: 'g2.lvl.err.rollRange', vars: { die } };
  if (method === 'manual' && (v < 0 || v > 99)) return { key: 'g2.lvl.err.hpRange', vars: {} };
  return null;
}
/** Augmentation de caractéristique (« +2 à une » ou « +1 à deux ») → { car: points } ; null si incomplète. */
export function asiFromChoice(mode, a, b) {
  if (mode === 'two' && a && b && a !== b) return { [a]: 1, [b]: 1 };
  if (mode === 'one' && a) return { [a]: 2 };
  return null;
}
/**
 * Arguments de l'action « advance » depuis l'état de la feuille de montée de niveau. st :
 * { classId, subclass, subFree, method, roll, hp, feat ('asi' | id de don | 'later'), asiMode, asiA, asiB, featAbility,
 *   skills, expertise, languages, options, cantrips, spells, spellbook, replaceFrom, replaceTo, note }.
 * Renvoie { args } ou { error: { key, vars } } (choix de PV invalide).
 */
export function advanceArgs(st, { light = false, die = 8 } = {}) {
  if (light) {
    const err = hpChoiceError('manual', st.hp, die);
    return err ? { error: err } : { args: { hp: Number(st.hp) } };
  }
  const err = hpChoiceError(st.method || 'fixed', st.method === 'roll' ? st.roll : st.hp, die);
  if (err) return { error: err };
  const a = { classId: st.classId };
  const free = String(st.subFree || '').trim();
  if (free) a.subclass = free; else if (st.subclass) a.subclass = st.subclass;
  if (st.method === 'roll') { a.hp = 'roll'; a.roll = Number(st.roll); } else if (st.method === 'manual') a.hp = Number(st.hp); else a.hp = 'fixed';
  if (st.feat === 'asi') { const asi = asiFromChoice(st.asiMode, st.asiA, st.asiB); if (asi) { a.feat = 'ability-score-improvement'; a.asi = asi; } } else if (st.feat && st.feat !== 'later' && !String(st.feat).startsWith('__')) {
    a.feat = st.feat;
    if (st.featAsi) a.asi = { [st.featAsi]: 1 };
    // N21/N27 : dons d'origine pris à la montée de niveau (Doué : compétences ou outils ; Initié à la magie : liste et sorts)
    if (st.feat === 'skilled' && st.featSkills?.length) a.featSkills = [...st.featSkills];
    if (st.feat === 'magic-initiate') {
      if (st.featList) a.featList = st.featList;
      if (st.featAbility) a.featAbility = st.featAbility;
      if (st.featCantrips?.length || st.featSpell) a.featSpells = { cantrips: [...(st.featCantrips || [])], spell: st.featSpell || null };
    }
  }
  if (st.skills?.length) a.skills = [...st.skills];
  if (st.expertise?.length) a.expertise = [...st.expertise];
  if (st.languages?.length) a.languages = st.languages.map((x) => String(x).trim()).filter(Boolean);
  if (st.tools?.length) a.tools = [...st.tools];
  if (st.masteries?.length) a.masteries = [...st.masteries];
  const opts = Object.fromEntries(Object.entries(st.options || {}).filter(([, v]) => v));
  if (Object.keys(opts).length) a.options = opts;
  const add = [...(st.cantrips || []).map((id) => ({ id, rec: true })), ...(st.spells || []).map((id) => ({ id, prepared: true })), ...(st.spellbook || []).map((id) => ({ id, book: true }))];
  // sorts d'aptitude (Découvertes magiques, Arcanum mystique, Évocateur érudit, Maîtrise des sorts, Sorts de prédilection) : après le grimoire
  for (const [feature, ids] of Object.entries(st.fspells || {})) for (const id of ids || []) add.push({ id, feature });
  const remove = st.replaceFrom && st.replaceTo ? [st.replaceFrom] : [];
  // J-21 : le type de remplacement suit la classe (un clerc ne remplace qu'un sort mineur à chaque niveau)
  const rk = replaceKinds(st.classId);
  const kind = !rk.length || rk.includes(st.replaceKind) ? st.replaceKind : rk[0];
  if (st.replaceFrom && st.replaceTo) add.push({ id: st.replaceTo, prepared: kind !== 'cantrip' });
  // 4.0.2 : sorts déjà dans le grimoire à préparer à ce niveau (magicien) : dans la même action (une seule révision)
  // (comme avant : pas ceux que la montée ajoute elle-même)
  const adding = new Set(add.map((x) => x.id));
  const prepare = (st.prepare || []).filter((id) => !adding.has(id));
  if (add.length || remove.length || prepare.length) a.spells = { add, remove, ...(prepare.length ? { prepare: [...prepare] } : {}) };
  if (String(st.note || '').trim()) a.note = String(st.note).trim().slice(0, 300);
  return { args: a };
}
/**
 * Choix obligatoires de l'étape « Choix » encore incomplets : [{ key, vars }] (messages à afficher). opts = levelUpOptions().
 * Une amélioration de caractéristique ou un don peut être reporté (« plus tard ») ; les sorts peuvent se choisir ensuite
 * dans « Mes sorts » : ils ne bloquent pas.
 */
export function choicesErrors(st, opts, o = {}) {
  const out = [];
  const step = o.step || 'choices';
  for (const ch of opts?.choices || []) {
    // étape « Sorts » : sorts d'aptitude (seulement s'il y en a assez dans les données chargées)
    if (step === 'spells') {
      if (ch.kind === 'feature-spells' && (st.fspells?.[ch.feature] || []).length !== ch.n && (!o.pool || o.pool(ch) >= ch.n)) out.push({ key: 'g2.lvl.err.fspells', vars: { n: ch.n } });
      continue;
    }
    if ((ch.kind === 'feat' || ch.kind === 'epic-boon')) {
      if (!st.feat || String(st.feat).startsWith('__')) out.push({ key: ch.kind === 'feat' ? 'g2.lvl.err.feat' : 'g2.lvl.err.boon', vars: {} });
      else if (st.feat === 'asi' && !asiFromChoice(st.asiMode, st.asiA, st.asiB)) out.push({ key: 'g2.lvl.err.asi', vars: {} });
      else if (st.feat === 'skilled' && (st.featSkills || []).length !== 3) out.push({ key: 'g2.lvl.err.skilled', vars: {} });
      else if (st.feat === 'magic-initiate' && (!st.featList || !st.featAbility || (st.featCantrips || []).length !== 2 || !st.featSpell)) out.push({ key: 'g2.lvl.err.mi', vars: {} });
    }
    if (ch.kind === 'skill' && (st.skills || []).length !== ch.n) out.push({ key: 'g2.lvl.err.skills', vars: { n: ch.n } });
    if (ch.kind === 'expertise' && (st.expertise || []).length !== ch.n && !st.noProf) out.push({ key: 'g2.lvl.err.expertise', vars: { n: ch.n } });
    if (ch.kind === 'language' && (st.languages || []).length !== ch.n) out.push({ key: 'g2.lvl.err.languages', vars: { n: ch.n } });
    if (ch.kind === 'option' && !ch.optional && !st.options?.[ch.detail]) out.push({ key: 'g2.lvl.err.option', vars: {} });
    if (ch.kind === 'tool' && (st.tools || []).length !== ch.n) out.push({ key: 'g2.lvl.err.tools', vars: { n: ch.n } });
    if (ch.kind === 'weapon-mastery' && (st.masteries || []).length !== ch.n && (ch.options || []).filter((x) => !x.owned).length >= ch.n) out.push({ key: 'g2.lvl.err.masteries', vars: { n: ch.n } });
    if (ch.kind === 'fighting-style' && !st.options?.['fighting-style'] && !(st.feat && !String(st.feat).startsWith('__') && st.feat !== 'asi' && st.feat !== 'later' && st.styleFeat !== false)) out.push({ key: 'g2.lvl.err.style', vars: {} });
  }
  return out;
}
/**
 * Améliorations de caractéristique ou dons reportés (« plus tard ») : niveaux gagnés dans l'appli (sheet.build.levels) où la
 * classe en donnait un, moins les dons généraux et faveurs épiques pris (sheet.build.feats : une ligne par prise, montée de
 * niveau ou featTake). Renvoie un nombre ≥ 0.
 */
export function pendingFeats(sheet) {
  const levels = Array.isArray(sheet?.build?.levels) ? sheet.build.levels : [];
  const gen = (id) => ['general', 'epic-boon'].includes(FEATS[id]?.cat);
  // N21 : un niveau d'amélioration peut prendre un don de toute catégorie (enregistré dans build.levels[].feat) ;
  // une prise reportée (featTake) laisse une ligne dans build.feats : ligne d'un don général ou faveur (fiches 2.0), ou { slot: true }
  let due = 0, filledGeneral = 0;
  for (const e of levels) {
    const c = getClass(e.classId);
    if (!c || e.created || !(c.asi.includes(e.classLevel) || e.classLevel === 19)) continue;
    if (!e.feat) due += 1;
    else if (gen(e.feat)) filledGeneral += 1;
  }
  let taken = 0;
  for (const [id, list] of Object.entries(sheet?.build?.feats || {})) {
    if (!Array.isArray(list)) continue;
    const slots = list.filter((x) => x?.slot).length;
    taken += slots + (gen(id) ? list.length - slots : 0);
  }
  return Math.max(0, due - Math.max(0, taken - filledGeneral));
}
/**
 * Sorts proposés pour un choix « feature-spells » (Découvertes magiques, Arcanum mystique, Évocateur érudit, Maîtrise des sorts,
 * Sorts de prédilection) : fiches SRD des listes et niveaux permis, pas déjà sur la fiche ; pour un sort « du grimoire »,
 * seulement ceux du grimoire (y compris ceux écrits à cette montée de niveau).
 */
export function featureSpellPool(fc, sheet, srd = [], st = {}) {
  const mine = normSpells(sheet?.spells);
  const book = new Set([...mine.filter((e) => e.classId === 'wizard' && e.book).map((e) => e.id), ...(st.spellbook || [])]);
  return (srd || []).filter((r) => Array.isArray(r.cls) && r.cls.some((x) => fc.lists.includes(x)) && fc.levels.includes(r.lvl)
    && (!fc.school || r.sch === fc.school) && (!fc.ct || r.ct === fc.ct)
    && (fc.inBook ? book.has(r.id) && !mine.some((e) => e.id === r.id && e.feature === fc.feature)
      : !mine.some((e) => e.id === r.id && e.classId === fc.classId) && ![...(st.spellbook || []), ...(st.spells || []), ...(st.cantrips || [])].includes(r.id)))
    .sort((a, b) => a.lvl - b.lvl || String(a.n).localeCompare(String(b.n)));
}
/** Remplace les identifiants de sorts de advance.spells.add par leurs fiches SRD (le moteur vérifie liste et niveau). */
export function withSpellRecords(args, srd = [], classId) {
  const lib = new Map((srd || []).map((r) => [r.id, r]));
  const out = { ...args };
  if (args?.featSpells) out.featSpells = { cantrips: (args.featSpells.cantrips || []).map((id) => lib.get(id)).filter(Boolean), spell: lib.get(args.featSpells.spell) || null };
  if (!args?.spells) return out;
  const add = args.spells.add.map((x) => {
    const rec = lib.get(x.id);
    const o = { ...(rec ? { spell: rec } : { id: x.id, name: x.id }), classId };
    if (x.prepared && (rec?.lvl ?? 1) > 0) o.prepared = true;
    if (x.book) { o.book = true; o.prepared = false; }
    if (x.feature) o.feature = x.feature;
    return o;
  });
  return { ...out, spells: { add, remove: args.spells.remove } };
}
/** Propriétés de botte d'arme (noms anglais gardés en français, comme les autres termes de jeu). */
const MASTERY_NAMES = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'];
/**
 * Libellé d'une attaque dans le récapitulatif (J-06) : sans parenthèses imbriquées. « Dagger (Nick) » / « Dague (2e attaque) »
 * → « Dague (2e attaque, Nick) » en français, « Dagger (Nick) » en anglais ; un nom sans précision garde le format du joueur
 * (tt(en, fr)) ; une précision anglaise autre qu'une botte (« thrown ») est supposée traduite dans le nom français.
 */
export function attackLabel(en, fr, lang = 'fr', tt = (a, b) => (a && b && a !== b ? `${a} (${b})` : b || a || '')) {
  const split = (s) => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(String(s || '').trim()); return m ? [m[1].trim(), m[2].split(/\s*,\s*/).filter(Boolean)] : [String(s || '').trim(), []]; };
  const [eb, eq] = split(en), [fb, fq] = split(fr);
  if (lang === 'en') return en || fr || '';
  if (!eq.length && !fq.length) return tt(en, fr);
  const extra = eq.filter((q) => MASTERY_NAMES.includes(q.toLowerCase()) && !fq.some((x) => x.toLowerCase() === q.toLowerCase()));
  const quals = [...fq, ...extra];
  return `${fb || eb}${quals.length ? ` (${quals.join(', ')})` : ''}`;
}
/** Remplacement d'un sort à la montée de niveau (J-21) : 'spell' si la classe change un sort préparé à chaque niveau, 'cantrip' si elle remplace un sort mineur. */
export function replaceKinds(classId) {
  const sc = SPELLCASTING[classId];
  if (!sc) return [];
  return [...(sc.change.when === 'level' ? ['spell'] : []), ...(sc.cantripSwap === 'level' ? ['cantrip'] : [])];
}
/** Libellé d'une compétence (identifiant long du SRD ou de la fiche) : { en, fr }. */
export function skillTerm(id) {
  const k = sheetSkillId(id);
  const s = SKILLS.find((x) => x.id === k);
  return s ? { en: s.en, fr: s.fr } : { en: id, fr: id };
}
/** Classe affichée : { en, fr } ou null. */
export const classTerm = (id) => { const c = getClass(id); return c ? { en: c.en, fr: c.fr } : null; };

// ------------------------------------------------------------ 4.0 (atelier-import) : sous-classes maison de la campagne
const nameKey = (s) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * Sous-classes maison publiées de la campagne (GET …/homebrew : items) → définitions du moteur (shared/rules/maison.js), sorts
 * cités résolus dans les sorts maison puis dans `srd` (fiches de sorts de la version). Même calcul que le serveur
 * (services/maison-fiche.js), qui reste seul à écrire l'instantané de la fiche ; ici, pour proposer et prévisualiser.
 */
export function homebrewSubclasses(items, srd = []) {
  const list = Array.isArray(items) ? items : [];
  const idx = new Map();
  const add = (r) => { for (const n of [r?.n, r?.fr, String(r?.id || '').replace(/-/g, ' ')]) { const k = nameKey(n); if (k && !idx.has(k)) idx.set(k, r.id); } };
  for (const x of list) if (x?.kind === 'sort' && x.published !== false) add(x.data);
  for (const r of srd || []) add(r);
  return list.filter((x) => x?.kind === 'sousclasse' && x.published !== false && isMaisonId(x.ref))
    .map((x) => subclassDef(x.ref, x.data, { classId: getClass(x.data?.cls)?.id || null, spellId: (n) => idx.get(nameKey(n)) || null })).filter(Boolean);
}
/** Fiche à calculer pour une montée de niveau : avec l'instantané de la sous-classe maison choisie (aperçu, options). */
export function sheetWithSubclass(sheet, defs, subclass) {
  const def = isMaisonId(subclass) ? (defs || []).find((x) => x.id === subclass) : null;
  return def ? withMaison(sheet, def) : sheet;
}
